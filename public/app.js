// SplitMate browser client: talks to the REST API with fetch, hash-based pages.

// ---------- API helper ----------
const store = {
  get token() { return localStorage.getItem('sm_token'); },
  set token(v) { v ? localStorage.setItem('sm_token', v) : localStorage.removeItem('sm_token'); },
  user: null,
  categories: ['Food', 'Rent', 'Utilities', 'Transport', 'Groceries', 'Fun', 'Other'],
};

async function api(method, url, body) {
  const res = await fetch('/api' + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(store.token ? { Authorization: 'Bearer ' + store.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.ok) {
    if (res.status === 401 && store.token) { store.token = null; location.hash = '#/login'; }
    throw new Error(json.error.message);
  }
  return json.data;
}

// ---------- small helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => 'NT$ ' + Math.abs(n).toLocaleString('en-US');
const today = () => new Date().toLocaleDateString('en-CA');
const thisMonth = () => today().slice(0, 7);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toast(msg, isErr = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3200);
}

function balancePill(n) {
  if (n > 0) return `<span class="pill owed">you are owed ${money(n)}</span>`;
  if (n < 0) return `<span class="pill owe">you owe ${money(n)}</span>`;
  return `<span class="pill even">all settled</span>`;
}

const modal = $('#modal');
function openModal(html, onReady) {
  $('#modal-body').innerHTML = html;
  modal.showModal();
  if (onReady) onReady($('#modal-body'));
}
const closeModal = () => modal.close();
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

// Run a form handler, show errors as toasts
function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    if (btn) btn.disabled = true;
    try { await fn(new FormData(form)); }
    catch (err) { toast(err.message, true); }
    finally { if (btn) btn.disabled = false; }
  });
}

// ---------- router ----------
async function router() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const page = parts[0] || 'groups';

  if (!store.token && page !== 'login') { location.hash = '#/login'; return; }
  if (store.token && !store.user) {
    try { store.user = await api('GET', '/users/me'); } catch { return; }
  }

  $('#topbar').hidden = page === 'login';
  if (store.user) $('#who-name').textContent = store.user.name;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === page));

  try {
    if (page === 'login') return renderLogin();
    if (page === 'groups' && parts[1]) return await renderGroup(+parts[1], parts[2] || 'expenses');
    if (page === 'groups') return await renderGroups();
    if (page === 'profile') return renderProfile();
    location.hash = '#/groups';
  } catch (err) {
    app.innerHTML = `<div class="card empty">${esc(err.message)}<br><br><a href="#/groups">Back to groups</a></div>`;
  }
}
window.addEventListener('hashchange', router);

$('#logout-btn').addEventListener('click', async () => {
  try { await api('POST', '/auth/logout'); } catch {}
  store.token = null; store.user = null;
  location.hash = '#/login';
});

// ---------- login / register ----------
function renderLogin(mode = 'login') {
  if (store.token) { location.hash = '#/groups'; return; }
  app.innerHTML = `
  <div class="auth-wrap">
    <div class="card auth-card">
      <div class="logo"><span class="logo-mark">S</span>SplitMate</div>
      <p class="muted" style="text-align:center;margin:0">Share costs with roommates and friends. Know who owes who.</p>
      <div class="tabs-mini">
        <button data-mode="login" class="${mode === 'login' ? 'on' : ''}">Log in</button>
        <button data-mode="register" class="${mode === 'register' ? 'on' : ''}">Sign up</button>
      </div>
      <form id="auth-form">
        ${mode === 'register' ? `<div class="field"><label>Name</label><input name="name" required placeholder="Your name"></div>` : ''}
        <div class="field"><label>Email</label><input name="email" type="email" required placeholder="you@example.com"></div>
        <div class="field"><label>Password</label><input name="password" type="password" required minlength="6" placeholder="At least 6 characters"></div>
        <button class="btn" style="width:100%" type="submit">${mode === 'login' ? 'Log in' : 'Create account'}</button>
      </form>
      <div class="demo-box">
        Demo accounts (password <b>password123</b>):
        <button data-demo="alice@example.com">Alice</button>
        <button data-demo="bob@example.com">Bob</button>
        <button data-demo="carol@example.com">Carol</button>
        <button data-demo="dave@example.com">Dave</button>
      </div>
    </div>
  </div>`;

  app.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => renderLogin(b.dataset.mode));
  app.querySelectorAll('[data-demo]').forEach((b) => b.onclick = () => {
    if (mode !== 'login') renderLogin('login');
    $('[name=email]').value = b.dataset.demo;
    $('[name=password]').value = 'password123';
  });

  onSubmit($('#auth-form'), async (fd) => {
    const body = Object.fromEntries(fd);
    if (mode === 'register') {
      await api('POST', '/auth/register', body);
      toast('Account created. Welcome!');
    }
    const data = await api('POST', '/auth/login', { email: body.email, password: body.password });
    store.token = data.token;
    store.user = data.user;
    location.hash = '#/groups';
  });
}

// ---------- groups list ----------
async function renderGroups() {
  const groups = await api('GET', '/groups');
  const total = groups.reduce((s, g) => s + g.myBalance, 0);
  app.innerHTML = `
  <div class="row spread" style="margin-bottom:1rem">
    <div>
      <h1>Your groups</h1>
      <div class="muted">Overall: ${balancePill(total)}</div>
    </div>
    <button class="btn" id="new-group">+ New group</button>
  </div>
  ${groups.length ? `<div class="group-grid">${groups.map((g) => `
    <a class="card group-card" href="#/groups/${g.id}">
      <h2>${esc(g.name)}</h2>
      <div class="muted small" style="margin-bottom:.8rem">${g.memberCount} member${g.memberCount === 1 ? '' : 's'}${g.ownerId === store.user.id ? ' · you own this' : ''}</div>
      ${balancePill(g.myBalance)}
    </a>`).join('')}</div>`
    : `<div class="card empty">No groups yet. Create one like "Apartment 5F" or "Tainan Trip".</div>`}`;

  $('#new-group').onclick = () => openModal(`
    <h2>New group</h2>
    <form id="f"><div class="field"><label>Group name</label><input name="name" required placeholder="e.g. Apartment 5F"></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn" type="submit">Create</button></div></form>`,
    (root) => onSubmit($('#f', root), async (fd) => {
      const g = await api('POST', '/groups', { name: fd.get('name') });
      closeModal(); toast('Group created');
      location.hash = `#/groups/${g.id}/members`;
    }));
}

// ---------- one group ----------
async function renderGroup(groupId, tab) {
  const group = await api('GET', `/groups/${groupId}`);
  const isOwner = group.ownerId === store.user.id;
  const tabs = [['expenses', 'Expenses'], ['balances', 'Balances & settle up'], ['payments', 'Payments'], ['summary', 'Monthly summary'], ['members', 'Members']];

  app.innerHTML = `
  <a href="#/groups" class="small">← All groups</a>
  <div class="row spread" style="margin-top:.4rem">
    <div><h1>${esc(group.name)}</h1><div class="muted small">${group.members.map((m) => esc(m.name)).join(', ')}</div></div>
    <div class="row">
      <button class="btn" id="add-exp">+ Add expense</button>
      ${isOwner ? `<button class="btn ghost" id="rename">Rename</button><button class="btn danger" id="del-group">Delete</button>` : ''}
    </div>
  </div>
  <div class="tabbar">${tabs.map(([k, l]) => `<a href="#/groups/${groupId}/${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}</div>
  <div id="tab"></div>`;

  const refresh = () => router();
  $('#add-exp').onclick = () => expenseForm(group, null, refresh);
  if (isOwner) {
    $('#rename').onclick = () => openModal(`
      <h2>Rename group</h2>
      <form id="f"><div class="field"><label>Name</label><input name="name" required value="${esc(group.name)}"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn" type="submit">Save</button></div></form>`,
      (root) => onSubmit($('#f', root), async (fd) => {
        await api('PUT', `/groups/${groupId}`, { name: fd.get('name') });
        closeModal(); toast('Group renamed'); refresh();
      }));
    $('#del-group').onclick = async () => {
      if (!confirm(`Delete "${group.name}" and all its expenses? This cannot be undone.`)) return;
      try { await api('DELETE', `/groups/${groupId}`); toast('Group deleted'); location.hash = '#/groups'; }
      catch (e) { toast(e.message, true); }
    };
  }

  const el = $('#tab');
  if (tab === 'expenses') return tabExpenses(el, group, refresh);
  if (tab === 'balances') return tabBalances(el, group, refresh);
  if (tab === 'payments') return tabPayments(el, group, refresh);
  if (tab === 'summary') return tabSummary(el, group);
  if (tab === 'members') return tabMembers(el, group, isOwner, refresh);
}

// ----- expenses tab -----
const filterState = { month: '', category: '', paidBy: '' };

let filterGroup = null;
async function tabExpenses(el, group, refresh) {
  if (filterGroup !== group.id) { Object.assign(filterState, { month: '', category: '', paidBy: '' }); filterGroup = group.id; }
  const q = new URLSearchParams(Object.entries(filterState).filter(([, v]) => v)).toString();
  const list = await api('GET', `/groups/${group.id}/expenses${q ? '?' + q : ''}`);
  const total = list.reduce((s, e) => s + e.amount, 0);

  el.innerHTML = `
  <div class="card" style="margin-bottom:1rem">
    <form class="filters" id="filters">
      <div><label>Month</label><input type="month" name="month" value="${filterState.month}"></div>
      <div><label>Category</label><select name="category"><option value="">All</option>${store.categories.map((c) => `<option ${c === filterState.category ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div><label>Paid by</label><select name="paidBy"><option value="">Anyone</option>${group.members.map((m) => `<option value="${m.id}" ${String(m.id) === filterState.paidBy ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <button type="button" class="btn ghost" id="clear">Clear</button>
    </form>
  </div>
  <div class="card">
    <div class="row spread" style="margin-bottom:.4rem"><h2>${list.length} expense${list.length === 1 ? '' : 's'}</h2><span class="muted">Total ${money(total)}</span></div>
    ${list.length ? `<ul class="list">${list.map((e) => {
      const myShare = e.shares.find((s) => s.userId === store.user.id)?.amount || 0;
      const iPaid = e.paidBy.id === store.user.id;
      const mine = iPaid ? e.amount - myShare : -myShare;
      return `<li>
        <div class="date-box"><div class="m">${MONTHS[+e.date.slice(5, 7) - 1]}</div><div class="d">${+e.date.slice(8)}</div></div>
        <div class="grow">
          <div style="font-weight:600">${esc(e.description)} <span class="cat">${esc(e.category)}</span></div>
          <div class="muted small">${esc(e.paidBy.name)} paid ${money(e.amount)} · split by ${e.shares.length}: ${e.shares.map((s) => esc(s.name)).join(', ')}</div>
        </div>
        <div style="text-align:right">
          <div class="amount">${money(e.amount)}</div>
          <div class="small ${mine > 0 ? 'pos' : mine < 0 ? 'neg' : 'muted'}">${mine > 0 ? 'you lent ' + money(mine) : mine < 0 ? 'you owe ' + money(mine) : 'not involved'}</div>
        </div>
        <div class="row" style="gap:.3rem">
          <button class="btn ghost small" data-edit="${e.id}">Edit</button>
          <button class="btn danger small" data-del="${e.id}">Delete</button>
        </div>
      </li>`;
    }).join('')}</ul>` : `<div class="empty">No expenses match. Add one with the button above.</div>`}
  </div>`;

  const f = $('#filters');
  f.onchange = () => { Object.assign(filterState, Object.fromEntries(new FormData(f))); tabExpenses(el, group, refresh); };
  $('#clear').onclick = () => { Object.assign(filterState, { month: '', category: '', paidBy: '' }); tabExpenses(el, group, refresh); };
  el.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => expenseForm(group, list.find((e) => e.id === +b.dataset.edit), refresh));
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    const e = list.find((x) => x.id === +b.dataset.del);
    if (!confirm(`Delete "${e.description}" (${money(e.amount)})?`)) return;
    try { await api('DELETE', `/expenses/${e.id}`); toast('Expense deleted'); refresh(); }
    catch (err) { toast(err.message, true); }
  });
}

function expenseForm(group, exp, refresh) {
  const split = exp ? exp.shares.map((s) => s.userId) : group.members.map((m) => m.id);
  openModal(`
    <h2>${exp ? 'Edit expense' : 'Add expense'}</h2>
    <form id="f">
      <div class="field"><label>Description</label><input name="description" required placeholder="e.g. Hot pot dinner" value="${exp ? esc(exp.description) : ''}"></div>
      <div class="grid2">
        <div class="field"><label>Amount (TWD)</label><input name="amount" type="number" min="1" step="1" required value="${exp ? exp.amount : ''}"></div>
        <div class="field"><label>Date</label><input name="date" type="date" required value="${exp ? exp.date : today()}"></div>
        <div class="field"><label>Category</label><select name="category">${store.categories.map((c) => `<option ${exp && exp.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field"><label>Paid by</label><select name="paidBy">${group.members.map((m) => `<option value="${m.id}" ${(exp ? exp.paidBy.id : store.user.id) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Split equally between</label>
        <div class="checks">${group.members.map((m) => `<label><input type="checkbox" name="split" value="${m.id}" ${split.includes(m.id) ? 'checked' : ''}> ${esc(m.name)}</label>`).join('')}</div>
        <div class="muted small" id="each" style="margin-top:.4rem"></div>
      </div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn" type="submit">${exp ? 'Save changes' : 'Add expense'}</button></div>
    </form>`,
  (root) => {
    const f = $('#f', root);
    const preview = () => {
      const n = f.querySelectorAll('[name=split]:checked').length;
      const amt = +f.amount.value || 0;
      $('#each', root).textContent = n && amt ? `About ${money(Math.floor(amt / n))} each for ${n} people` : '';
    };
    f.oninput = preview; preview();
    onSubmit(f, async (fd) => {
      const body = {
        description: fd.get('description'), amount: +fd.get('amount'), date: fd.get('date'),
        category: fd.get('category'), paidBy: +fd.get('paidBy'), splitAmong: fd.getAll('split').map(Number),
      };
      if (!body.splitAmong.length) throw new Error('Pick at least one person to split with');
      if (exp) await api('PUT', `/expenses/${exp.id}`, body);
      else await api('POST', `/groups/${group.id}/expenses`, body);
      closeModal(); toast(exp ? 'Expense updated' : 'Expense added'); refresh();
    });
  });
}

// ----- balances tab -----
async function tabBalances(el, group, refresh) {
  const { balances, settlements } = await api('GET', `/groups/${group.id}/balances`);
  const maxAbs = Math.max(1, ...balances.map((b) => Math.abs(b.net)));
  el.innerHTML = `
  <div class="stack">
    <div class="card">
      <h2>Balances</h2>
      <table>
        <thead><tr><th>Member</th><th class="num">Paid</th><th class="num">Share</th><th class="num">Net</th><th style="width:30%"></th></tr></thead>
        <tbody>${balances.map((b) => `
          <tr>
            <td><b>${esc(b.name)}</b>${b.userId === store.user.id ? ' <span class="muted small">(you)</span>' : ''}</td>
            <td class="num">${money(b.paid)}</td>
            <td class="num">${money(b.share)}</td>
            <td class="num amount ${b.net > 0 ? 'pos' : b.net < 0 ? 'neg' : 'muted'}">${b.net > 0 ? '+' : b.net < 0 ? '−' : ''}${money(b.net)}</td>
            <td><div class="bar"><span style="width:${Math.abs(b.net) / maxAbs * 100}%;background:${b.net < 0 ? 'var(--red)' : 'var(--brand)'}"></span></div></td>
          </tr>`).join('')}</tbody>
      </table>
      <p class="muted small" style="margin-bottom:0">Net = paid − share + payments sent − payments received. Positive means the group owes you.</p>
    </div>
    <div class="card">
      <div class="row spread"><h2>Settle up</h2><button class="btn ghost small" id="manual">Record a payment</button></div>
      <p class="muted small">The fewest payments needed so everyone is even.</p>
      ${settlements.length ? settlements.map((s) => `
        <div class="settle">
          <b>${esc(s.from.name)}</b><span class="arrow">pays →</span><b>${esc(s.to.name)}</b>
          <span class="grow"></span><span class="amount">${money(s.amount)}</span>
          ${s.from.id === store.user.id ? `<button class="btn small" data-pay="${s.to.id}" data-amt="${s.amount}">Mark as paid</button>` : ''}
        </div>`).join('') : `<div class="empty">Everyone is settled up 🎉</div>`}
    </div>
  </div>`;

  el.querySelectorAll('[data-pay]').forEach((b) => b.onclick = async () => {
    try {
      await api('POST', `/groups/${group.id}/payments`, { toUserId: +b.dataset.pay, amount: +b.dataset.amt, date: today() });
      toast('Payment recorded'); refresh();
    } catch (e) { toast(e.message, true); }
  });
  $('#manual').onclick = () => paymentForm(group, refresh);
}

function paymentForm(group, refresh) {
  const others = group.members.filter((m) => m.id !== store.user.id);
  if (!others.length) return toast('Invite someone to the group first', true);
  openModal(`
    <h2>Record a payment</h2>
    <p class="muted small">You (${esc(store.user.name)}) paid someone back.</p>
    <form id="f">
      <div class="field"><label>Paid to</label><select name="to">${others.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></div>
      <div class="grid2">
        <div class="field"><label>Amount (TWD)</label><input name="amount" type="number" min="1" required></div>
        <div class="field"><label>Date</label><input name="date" type="date" value="${today()}" required></div>
      </div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn" type="submit">Save payment</button></div>
    </form>`,
  (root) => onSubmit($('#f', root), async (fd) => {
    await api('POST', `/groups/${group.id}/payments`, { toUserId: +fd.get('to'), amount: +fd.get('amount'), date: fd.get('date') });
    closeModal(); toast('Payment recorded'); refresh();
  }));
}

// ----- payments tab -----
async function tabPayments(el, group, refresh) {
  const list = await api('GET', `/groups/${group.id}/payments`);
  el.innerHTML = `
  <div class="card">
    <div class="row spread"><h2>Payment history</h2><button class="btn small" id="manual">Record a payment</button></div>
    ${list.length ? `<ul class="list">${list.map((p) => `
      <li>
        <div class="date-box"><div class="m">${MONTHS[+p.date.slice(5, 7) - 1]}</div><div class="d">${+p.date.slice(8)}</div></div>
        <div class="grow"><b>${esc(p.from.name)}</b> <span class="arrow">paid</span> <b>${esc(p.to.name)}</b></div>
        <div class="amount">${money(p.amount)}</div>
        ${p.from.id === store.user.id ? `<button class="btn danger small" data-del="${p.id}">Delete</button>` : ''}
      </li>`).join('')}</ul>` : `<div class="empty">No payments yet.</div>`}
  </div>`;
  $('#manual').onclick = () => paymentForm(group, refresh);
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!confirm('Delete this payment?')) return;
    try { await api('DELETE', `/payments/${b.dataset.del}`); toast('Payment deleted'); refresh(); }
    catch (e) { toast(e.message, true); }
  });
}

// ----- monthly summary tab -----
let summaryMonth = null;
async function tabSummary(el, group) {
  if (!summaryMonth) summaryMonth = thisMonth();
  const r = await api('GET', `/groups/${group.id}/report?month=${summaryMonth}`);
  const maxCat = Math.max(1, ...r.byCategory.map((c) => c.total));
  el.innerHTML = `
  <div class="stack">
    <div class="card row spread">
      <div><div class="muted small">Total spent in ${MONTHS[+r.month.slice(5) - 1]} ${r.month.slice(0, 4)}</div><div class="big">${money(r.total)}</div><div class="muted small">${r.expenses.length} expenses</div></div>
      <div style="width:200px"><label>Month</label><input type="month" id="m" value="${summaryMonth}"></div>
    </div>
    <div class="grid2">
      <div class="card">
        <h2>By category</h2>
        ${r.byCategory.length ? r.byCategory.map((c) => `
          <div style="margin:.7rem 0">
            <div class="row spread small"><b>${esc(c.category)}</b><span>${money(c.total)} · ${Math.round(c.total / r.total * 100)}%</span></div>
            <div class="bar"><span style="width:${c.total / maxCat * 100}%"></span></div>
          </div>`).join('') : '<div class="empty">Nothing this month</div>'}
      </div>
      <div class="card">
        <h2>By member</h2>
        <table><thead><tr><th>Member</th><th class="num">Paid</th><th class="num">Share</th></tr></thead>
        <tbody>${r.byMember.map((m) => `<tr><td>${esc(m.name)}</td><td class="num">${money(m.paid)}</td><td class="num">${money(m.share)}</td></tr>`).join('')}</tbody></table>
      </div>
    </div>
  </div>`;
  $('#m').onchange = (e) => { summaryMonth = e.target.value || thisMonth(); tabSummary(el, group); };
}

// ----- members tab -----
async function tabMembers(el, group, isOwner, refresh) {
  el.innerHTML = `
  <div class="grid2">
    <div class="card">
      <h2>Members (${group.members.length})</h2>
      <ul class="list">${group.members.map((m) => `
        <li>
          <div class="grow"><b>${esc(m.name)}</b>${m.id === group.ownerId ? ' <span class="cat">owner</span>' : ''}<div class="muted small">${esc(m.email)}</div></div>
          ${isOwner && m.id !== group.ownerId ? `<button class="btn danger small" data-rm="${m.id}">Remove</button>` : ''}
        </li>`).join('')}</ul>
    </div>
    <div class="card">
      <h2>Invite a friend</h2>
      <p class="muted small">They need a SplitMate account with this email.</p>
      <form id="inv"><div class="field"><label>Email</label><input name="email" type="email" required placeholder="friend@example.com"></div>
      <button class="btn" type="submit">Add to group</button></form>
    </div>
  </div>`;
  onSubmit($('#inv'), async (fd) => {
    const u = await api('POST', `/groups/${group.id}/members`, { email: fd.get('email') });
    toast(`${u.name} added`); refresh();
  });
  el.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
    const m = group.members.find((x) => x.id === +b.dataset.rm);
    if (!confirm(`Remove ${m.name} from the group?`)) return;
    try { await api('DELETE', `/groups/${group.id}/members/${m.id}`); toast(`${m.name} removed`); refresh(); }
    catch (e) { toast(e.message, true); }
  });
}

// ---------- profile ----------
function renderProfile() {
  app.innerHTML = `
  <h1>Profile</h1>
  <div class="grid2" style="margin-top:1rem">
    <div class="card">
      <h2>Display name</h2>
      <p class="muted small">${esc(store.user.email)}</p>
      <form id="nf"><div class="field"><label>Name</label><input name="name" required value="${esc(store.user.name)}"></div>
      <button class="btn" type="submit">Save name</button></form>
    </div>
    <div class="card">
      <h2>Change password</h2>
      <form id="pf">
        <div class="field"><label>New password</label><input name="password" type="password" minlength="6" required></div>
        <div class="field"><label>Repeat new password</label><input name="again" type="password" minlength="6" required></div>
        <button class="btn" type="submit">Change password</button>
      </form>
    </div>
  </div>`;
  onSubmit($('#nf'), async (fd) => {
    store.user = await api('PUT', '/users/me', { name: fd.get('name') });
    $('#who-name').textContent = store.user.name;
    toast('Name updated');
  });
  onSubmit($('#pf'), async (fd) => {
    if (fd.get('password') !== fd.get('again')) throw new Error('The two passwords do not match');
    await api('PUT', '/users/me', { password: fd.get('password') });
    $('#pf').reset(); toast('Password changed');
  });
}

window.closeModal = closeModal;
if (location.protocol === 'file:') {
  document.body.innerHTML = '<div style="max-width:520px;margin:15vh auto;font-family:system-ui;line-height:1.5"><h2>Start the server first</h2><p>Do not open index.html directly. Double-click <b>start.bat</b> (or run <code>npm start</code>) and open <b>http://localhost:3000</b>.</p></div>';
} else router();
