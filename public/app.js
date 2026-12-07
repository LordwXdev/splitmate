// SplitMate client. Runs in the browser and inside Electron.
// Inside Electron, window.splitmate (from preload.js) adds the desktop features.
// The page never touches files itself: it asks the main process through that small API.

const desk = window.splitmate || null;

// ================= state and API =================
const store = {
  get token() { return localStorage.getItem('sm_token'); },
  set token(v) { v ? localStorage.setItem('sm_token', v) : localStorage.removeItem('sm_token'); },
  user: null,
  groups: [],
  backup: null, // a backup file opened in the desktop app (read-only view)
  categories: ['Food', 'Rent', 'Utilities', 'Transport', 'Groceries', 'Fun', 'Other'],
};

// Which API calls go into the desktop log file, and under which action name
const LOG_ACTIONS = [
  ['POST', /^\/auth\/login$/, 'LOGIN', (b) => ({})],
  ['POST', /^\/groups$/, 'CREATE_GROUP', (b, d) => ({ groupId: d.id, name: d.name })],
  ['PUT', /^\/groups\/(\d+)$/, 'RENAME_GROUP', (b, d, m) => ({ groupId: m[1], name: b.name })],
  ['DELETE', /^\/groups\/(\d+)$/, 'DELETE_GROUP', (b, d, m) => ({ groupId: m[1] })],
  ['POST', /^\/groups\/(\d+)\/members$/, 'ADD_MEMBER', (b, d, m) => ({ groupId: m[1], member: b.email })],
  ['DELETE', /^\/groups\/(\d+)\/members\/(\d+)$/, 'REMOVE_MEMBER', (b, d, m) => ({ groupId: m[1], userId: m[2] })],
  ['POST', /^\/groups\/(\d+)\/expenses$/, 'ADD_EXPENSE', (b, d, m) => ({ groupId: m[1], amount: b.amount })],
  ['POST', /^\/groups\/(\d+)\/expenses\/import$/, 'IMPORT_CSV', (b, d, m) => ({ groupId: m[1], imported: d.imported, skipped: d.skipped })],
  ['PUT', /^\/expenses\/(\d+)$/, 'EDIT_EXPENSE', (b, d, m) => ({ expenseId: m[1], groupId: d.groupId, amount: d.amount })],
  ['DELETE', /^\/expenses\/(\d+)$/, 'DELETE_EXPENSE', (b, d, m) => ({ expenseId: m[1] })],
  ['POST', /^\/groups\/(\d+)\/payments$/, 'RECORD_PAYMENT', (b, d, m) => ({ groupId: m[1], to: b.toUserId, amount: b.amount })],
  ['DELETE', /^\/payments\/(\d+)$/, 'DELETE_PAYMENT', (b, d, m) => ({ paymentId: m[1] })],
  ['PUT', /^\/users\/me$/, 'UPDATE_PROFILE', (b) => ({ changed: Object.keys(b).join(',') })],
];

function deskLog(action, fields = {}, email) {
  if (!desk) return;
  desk.log.write({ user: email || store.user?.email || 'anonymous', action, ...fields });
}

async function api(method, url, body) {
  let res, json;
  try {
    res = await fetch('/api' + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(store.token ? { Authorization: 'Bearer ' + store.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    json = await res.json();
  } catch {
    deskLog('API_ERROR', { method, path: url, status: 0, message: 'Server not reachable' });
    throw new Error('Cannot reach the SplitMate server. Check that it is running.');
  }
  if (!json.ok) {
    deskLog('API_ERROR', { method, path: url, status: res.status, code: json.error.code, message: json.error.message }, body?.email);
    if (res.status === 401 && store.token) { store.token = null; store.user = null; location.hash = '#/login'; }
    throw new Error(json.error.message);
  }
  if (desk) {
    for (const [m, re, action, fields] of LOG_ACTIONS) {
      const match = method === m && url.split('?')[0].match(re);
      if (match) { deskLog(action, fields(body || {}, json.data, match), body?.email); break; }
    }
  }
  return json.data;
}

// ================= helpers =================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nt = (n) => 'NT$ ' + Math.abs(n).toLocaleString('en-US');
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');
const today = () => new Date().toLocaleDateString('en-CA');
const thisMonth = () => today().slice(0, 7);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const shortMonth = (d) => MONTHS[+d.slice(5, 7) - 1].slice(0, 3);
const shiftMonth = (ym, by) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

// Each person keeps the same color everywhere
const PEOPLE_COLORS = ['#e39b2d', '#3f7cc4', '#c2557a', '#3e9a6a', '#8461c9', '#cf6a3a', '#2e9aa8', '#7d8a2e'];
const colorOf = (id) => PEOPLE_COLORS[(id - 1) % PEOPLE_COLORS.length];
const initial = (name) => esc(String(name).trim().charAt(0).toUpperCase());
const av = (p, size = '') => `<span class="av ${size}" style="--c:${colorOf(p.id ?? p.userId)}" title="${esc(p.name)}">${initial(p.name)}</span>`;
const listNames = (names) => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];

function toast(msg, isErr = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3400);
}

function balanceText(n) {
  if (n > 0) return `<span class="owed">you are owed ${nt(n)}</span>`;
  if (n < 0) return `<span class="owe">you owe ${nt(n)}</span>`;
  return `<span class="muted">settled up</span>`;
}

// ================= drawer (side panel for forms) =================
const drawer = $('#drawer');
function openDrawer({ title, sub = '', body, submit, danger, onSubmit, onReady }) {
  drawer.innerHTML = `
    <form novalidate>
      <div class="drawer-head">
        <div><h2>${title}</h2>${sub ? `<p class="muted small" style="margin-top:6px">${sub}</p>` : ''}</div>
        <button type="button" class="close-x" aria-label="Close" data-close>&times;</button>
      </div>
      <div class="drawer-body">${body}</div>
      <div class="drawer-foot">
        ${danger ? `<button type="button" class="btn danger" data-danger>${danger.label}</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn quiet" data-close>Cancel</button>
        ${submit ? `<button type="submit" class="btn">${submit}</button>` : ''}
      </div>
    </form>`;
  const form = $('form', drawer);
  $$('[data-close]', drawer).forEach((b) => (b.onclick = () => drawer.close()));
  if (danger) $('[data-danger]', drawer).onclick = async () => {
    try { await danger.run(); } catch (e) { toast(e.message, true); }
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const btn = $('[type=submit]', form);
    btn.disabled = true;
    try { await onSubmit(new FormData(form), form); }
    catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  });
  drawer.showModal();
  if (onReady) onReady(form);
  const first = $('input:not([type=checkbox]), select', form);
  if (first) first.focus();
}
drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.close(); });

// ================= router =================
const root = $('#root');

async function router() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const page = parts[0] || 'home';

  if (page === 'login') return renderAuth('login');
  if (page === 'signup') return renderAuth('signup');
  if (!store.token) { location.hash = '#/login'; return; }

  try {
    if (!store.user) { store.user = await api('GET', '/users/me'); startWatcher(); }
    store.groups = await api('GET', '/groups');
  } catch { return; }

  const groupId = page === 'groups' && parts[1] ? +parts[1] : null;
  renderShell(page, groupId);
  const el = $('#page');
  try {
    if (groupId) await renderGroup(el, groupId, parts[2] || 'expenses');
    else if (page === 'home' || page === 'groups') renderHome(el);
    else if (page === 'profile') renderProfile(el);
    else if (page === 'log' && desk) await renderLog(el);
    else if (page === 'backups' && desk) renderBackups(el);
    else if (page === 'backup' && desk) renderBackupView(el, +parts[1] || 0);
    else location.hash = '#/';
  } catch (err) {
    el.innerHTML = `<div class="empty"><b>${esc(err.message)}</b><a href="#/" style="color:var(--action)">Go to your groups</a></div>`;
  }
}
window.addEventListener('hashchange', () => { if (drawer.open) drawer.close(); router(); });

// ================= shell: sidebar + sheet =================
function renderShell(page, groupId) {
  const g = store.groups;
  root.innerHTML = `
  <div class="shell">
    <div class="mobile-bar">
      <span class="wordmark"><i></i>SplitMate</span>
      <select id="mnav" aria-label="Go to">
        <option value="#/">All groups</option>
        ${g.map((x) => `<option value="#/groups/${x.id}" ${x.id === groupId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
        <option value="#/profile" ${page === 'profile' ? 'selected' : ''}>Profile</option>
      </select>
    </div>
    <aside class="side">
      <a class="wordmark" href="#/"><i></i>SplitMate</a>
      <nav class="side-section" aria-label="Groups">
        <div class="side-title">Groups <button id="side-new" type="button">New</button></div>
        <a class="side-link ${page === 'home' ? 'active' : ''}" href="#/"><span class="grow">Overview</span></a>
        ${g.map((x) => `
          <a class="side-link ${x.id === groupId ? 'active' : ''}" href="#/groups/${x.id}">
            <span class="grow">${esc(x.name)}</span>
            <span class="num ${x.myBalance > 0 ? 'owed' : x.myBalance < 0 ? 'owe' : 'muted'}">${x.myBalance ? signed(x.myBalance) : '0'}</span>
          </a>`).join('')}
      </nav>
      ${desk ? `
      <nav class="side-section" aria-label="Desktop">
        <div class="side-title">This computer</div>
        <a class="side-link ${page === 'log' ? 'active' : ''}" href="#/log"><span class="grow">Activity log</span></a>
        <a class="side-link ${page === 'backups' || page === 'backup' ? 'active' : ''}" href="#/backups"><span class="grow">Backups</span></a>
      </nav>` : ''}
      <div class="side-foot">
        ${av(store.user)}
        <div class="grow"><b>${esc(store.user.name)}</b>
          <a class="link-btn" href="#/profile">Profile</a> &nbsp; <button class="link-btn" id="logout" type="button">Log out</button>
        </div>
      </div>
    </aside>
    <main class="sheet"><div class="page" id="page"></div></main>
  </div>`;
  $('#mnav').onchange = (e) => (location.hash = e.target.value);
  $('#side-new').onclick = newGroupDrawer;
  $('#logout').onclick = logout;
}

async function logout() {
  if (desk) deskLog('LOGOUT');
  try { await api('POST', '/auth/logout'); } catch {}
  store.token = null; store.user = null; stopWatcher();
  location.hash = '#/login';
}

function newGroupDrawer() {
  openDrawer({
    title: 'New group',
    sub: 'A flat, a trip, a team dinner. You can invite people next.',
    body: `<div class="field"><label for="gname">Group name</label><input id="gname" name="name" required maxlength="60" placeholder="Apartment 5F"></div>`,
    submit: 'Create group',
    onSubmit: async (fd) => {
      const g = await api('POST', '/groups', { name: fd.get('name').trim() });
      drawer.close(); toast('Group created');
      location.hash = `#/groups/${g.id}/members`;
    },
  });
}

// ================= sign in / sign up =================
function renderAuth(mode) {
  if (store.token) { location.hash = '#/'; return; }
  const sample = [
    { userId: 1, name: 'Alice', net: 500 }, { userId: 2, name: 'Bob', net: -100 }, { userId: 3, name: 'Carol', net: -400 },
  ];
  root.innerHTML = `
  <div class="auth">
    <section class="auth-story">
      <span class="wordmark"><i></i>SplitMate</span>
      <div>
        <h1>Who paid, who owes, and how to make it even.</h1>
        <p class="lede">Add what you spend with roommates, friends or on a trip. SplitMate keeps the balances and finds the fewest payments to settle up.</p>
      </div>
      <div class="auth-sample" aria-label="Example group">
        <p class="cap">Example: hot pot, taxi and groceries split three ways</p>
        ${stripHTML(sample, null)}
        <div class="transfers">
          ${transferHTML({ from: { id: 3, name: 'Carol' }, to: { id: 1, name: 'Alice' }, amount: 400 })}
          ${transferHTML({ from: { id: 2, name: 'Bob' }, to: { id: 1, name: 'Alice' }, amount: 100 })}
        </div>
      </div>
    </section>
    <section class="auth-form-wrap">
      <form class="auth-form" id="auth-form" novalidate>
        <h2>${mode === 'login' ? 'Log in' : 'Create your account'}</h2>
        <p class="muted" style="margin-bottom:26px">${mode === 'login' ? 'Welcome back.' : 'It takes a few seconds.'}</p>
        ${mode === 'signup' ? `<div class="field"><label for="n">Name</label><input id="n" name="name" required autocomplete="name"></div>` : ''}
        <div class="field"><label for="e">Email</label><input id="e" name="email" type="email" required autocomplete="email"></div>
        <div class="field"><label for="p">Password</label><input id="p" name="password" type="password" required minlength="6" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}">
          ${mode === 'signup' ? '<p class="hint">At least 6 characters.</p>' : ''}</div>
        <button class="btn" type="submit" style="width:100%;margin-top:22px;height:42px">${mode === 'login' ? 'Log in' : 'Create account'}</button>
        <p class="switch">${mode === 'login' ? 'New here? <button type="button" data-go="signup">Create an account</button>' : 'Already have an account? <button type="button" data-go="login">Log in</button>'}</p>
        <div class="demo">
          <p>Try it with a demo account (password123)</p>
          <div class="demo-people">
            ${['Alice', 'Bob', 'Carol', 'Dave'].map((n, i) => `<button type="button" data-demo="${n.toLowerCase()}@example.com">${av({ id: i + 1, name: n }, 'sm')}${n}</button>`).join('')}
          </div>
        </div>
      </form>
    </section>
  </div>`;

  $$('[data-go]').forEach((b) => (b.onclick = () => (location.hash = '#/' + b.dataset.go)));
  $$('[data-demo]').forEach((b) => (b.onclick = () => {
    if (mode !== 'login') { location.hash = '#/login'; setTimeout(() => fillDemo(b.dataset.demo), 30); }
    else fillDemo(b.dataset.demo);
  }));

  const form = $('#auth-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const body = Object.fromEntries(new FormData(form));
    const btn = $('[type=submit]', form); btn.disabled = true;
    try {
      if (mode === 'signup') await api('POST', '/auth/register', body);
      const data = await api('POST', '/auth/login', { email: body.email, password: body.password });
      store.token = data.token; store.user = data.user;
      startWatcher();
      if (mode === 'signup') toast('Account created');
      location.hash = '#/';
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  });
}
function fillDemo(email) {
  $('#e').value = email; $('#p').value = 'password123';
  $('#auth-form [type=submit]').focus();
}

// ================= overview =================
function renderHome(el) {
  const g = store.groups;
  const owedToMe = g.filter((x) => x.myBalance > 0).reduce((s, x) => s + x.myBalance, 0);
  const iOwe = g.filter((x) => x.myBalance < 0).reduce((s, x) => s - x.myBalance, 0);
  el.innerHTML = `
  <div class="page-head">
    <div><h1>Hi, ${esc(store.user.name.split(' ')[0])}</h1><p class="muted" style="margin-top:8px">Here is where you stand across ${g.length} group${g.length === 1 ? '' : 's'}.</p></div>
    <button class="btn" id="new-g"><span class="plus">+</span> New group</button>
  </div>
  <div class="totals" style="margin:36px 0 44px">
    <div><span class="muted">Others owe you</span><span class="num owed">${nt(owedToMe)}</span></div>
    <div><span class="muted">You owe</span><span class="num ${iOwe ? 'owe' : ''}">${nt(iOwe)}</span></div>
  </div>
  <div class="section-head"><h2>Groups</h2></div>
  ${g.length ? `<ul class="ledger groups-list">${g.map((x) => `
    <li><a class="row" href="#/groups/${x.id}" style="cursor:pointer">
      <div class="row-main"><div class="row-title"><span>${esc(x.name)}</span></div>
        <div class="row-meta">${x.memberCount} ${x.memberCount === 1 ? 'person' : 'people'}${x.ownerId === store.user.id ? ', you created it' : ''}</div></div>
      <div class="row-end small">${balanceText(x.myBalance)}</div>
      <span class="muted" aria-hidden="true">›</span>
    </a></li>`).join('')}</ul>`
    : `<div class="empty"><b>No groups yet</b>Create one for your flat or your next trip, then invite people by email.</div>`}`;
  $('#new-g').onclick = newGroupDrawer;
}

// ================= group page =================
async function renderGroup(el, groupId, tab) {
  const group = await api('GET', `/groups/${groupId}`);
  const isOwner = group.ownerId === store.user.id;
  const tabs = [['expenses', 'Expenses'], ['balances', 'Balances'], ['payments', 'Payments'], ['summary', 'Monthly summary'], ['members', 'Members']];
  el.innerHTML = `
  <div class="page-head">
    <div>
      <h1>${esc(group.name)}</h1>
      <div class="sub"><span class="av-stack">${group.members.slice(0, 6).map((m) => av(m, 'sm')).join('')}</span>
        <span>${esc(listNames(group.members.map((m) => m.id === store.user.id ? 'you' : m.name)))}</span></div>
    </div>
    <div class="actions">
      ${desk ? `<button class="btn quiet" id="imp">Import CSV</button><button class="btn quiet" id="exp">Export report</button>` : ''}
      <button class="btn" id="add"><span class="plus">+</span> Add expense</button>
    </div>
  </div>
  <nav class="tabs" aria-label="Group sections">${tabs.map(([k, l]) => `<a href="#/groups/${groupId}/${k}" class="${k === tab ? 'active' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
  <div id="tab"></div>`;

  const refresh = () => router();
  $('#add').onclick = () => expenseDrawer(group, null, refresh);
  if (desk) {
    $('#imp').onclick = () => importDrawer(group, refresh);
    $('#exp').onclick = () => exportDrawer(group);
  }
  const t = $('#tab');
  if (tab === 'expenses') return tabExpenses(t, group, refresh);
  if (tab === 'balances') return tabBalances(t, group, refresh);
  if (tab === 'payments') return tabPayments(t, group, refresh);
  if (tab === 'summary') return tabSummary(t, group);
  if (tab === 'members') return tabMembers(t, group, isOwner, refresh);
}

// ----- expenses -----
const filters = { groupId: null, month: '', category: '', paidBy: '' };

async function tabExpenses(el, group, refresh) {
  if (filters.groupId !== group.id) Object.assign(filters, { groupId: group.id, month: '', category: '', paidBy: '' });
  const q = new URLSearchParams(Object.entries({ month: filters.month, category: filters.category, paidBy: filters.paidBy }).filter(([, v]) => v)).toString();
  const filtered = filters.month || filters.category || filters.paidBy;
  const [list, all] = await Promise.all([
    api('GET', `/groups/${group.id}/expenses${q ? '?' + q : ''}`),
    filtered ? api('GET', `/groups/${group.id}/expenses`) : null,
  ]);
  const months = [...new Set((all || list).map((e) => e.date.slice(0, 7)))];

  // group rows by month
  const byMonth = [];
  for (const e of list) {
    const ym = e.date.slice(0, 7);
    let m = byMonth.find((x) => x.ym === ym);
    if (!m) byMonth.push((m = { ym, items: [], total: 0 }));
    m.items.push(e); m.total += e.amount;
  }

  el.innerHTML = `
  <div class="filters">
    <select id="f-month" aria-label="Month"><option value="">All months</option>${months.map((m) => `<option value="${m}" ${m === filters.month ? 'selected' : ''}>${monthName(m)}</option>`).join('')}</select>
    <select id="f-cat" aria-label="Category"><option value="">All categories</option>${store.categories.map((c) => `<option ${c === filters.category ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <select id="f-payer" aria-label="Paid by"><option value="">Paid by anyone</option>${group.members.map((m) => `<option value="${m.id}" ${String(m.id) === filters.paidBy ? 'selected' : ''}>Paid by ${esc(m.name)}</option>`).join('')}</select>
    ${filtered ? '<button class="link-btn" id="f-clear" type="button">Clear filters</button>' : ''}
    <span class="count">${list.length} expense${list.length === 1 ? '' : 's'}, ${nt(list.reduce((s, e) => s + e.amount, 0))}</span>
  </div>
  ${byMonth.length ? byMonth.map((m) => `
    <div class="month-head"><h3>${monthName(m.ym)}</h3><span class="num small muted">${nt(m.total)}</span></div>
    <ul class="ledger">${m.items.map((e) => expenseRow(e)).join('')}</ul>`).join('')
    : filtered ? `<div class="empty"><b>Nothing matches these filters</b>Try another month or clear the filters.</div>`
    : `<div class="empty"><b>No expenses yet</b>Add the first one, like rent or last night's dinner.</div>`}`;

  const set = (k, v) => { filters[k] = v; tabExpenses(el, group, refresh); };
  $('#f-month').onchange = (e) => set('month', e.target.value);
  $('#f-cat').onchange = (e) => set('category', e.target.value);
  $('#f-payer').onchange = (e) => set('paidBy', e.target.value);
  if ($('#f-clear')) $('#f-clear').onclick = () => { Object.assign(filters, { month: '', category: '', paidBy: '' }); tabExpenses(el, group, refresh); };
  $$('[data-exp]', el).forEach((b) => (b.onclick = () => expenseDrawer(group, list.find((e) => e.id === +b.dataset.exp), refresh)));
}

function expenseRow(e) {
  const myShare = e.shares.find((s) => s.userId === store.user.id)?.amount || 0;
  const mine = e.paidBy.id === store.user.id ? e.amount - myShare : -myShare;
  const payer = e.paidBy.id === store.user.id ? 'You' : esc(e.paidBy.name);
  return `<li><button class="row" data-exp="${e.id}" type="button" aria-label="Edit ${esc(e.description)}">
    <div class="day">${+e.date.slice(8)}<small>${shortMonth(e.date)}</small></div>
    <div class="row-main">
      <div class="row-title"><span>${esc(e.description)}</span><span class="cat">${esc(e.category)}</span></div>
      <div class="row-meta">${payer} paid, split ${e.shares.length === 1 ? 'with 1 person' : e.shares.length + ' ways'}</div>
    </div>
    <div class="row-end"><div class="num">${nt(e.amount)}</div>
      <div class="small ${mine > 0 ? 'owed' : mine < 0 ? 'owe' : 'muted'}">${mine > 0 ? 'you lent ' + nt(mine) : mine < 0 ? 'you owe ' + nt(mine) : 'not involved'}</div></div>
  </button></li>`;
}

function peoplePick(members, checkedIds, name = 'split') {
  return `<div class="people-pick">${members.map((m) => `
    <label><input type="checkbox" name="${name}" value="${m.id}" ${checkedIds.includes(m.id) ? 'checked' : ''}>${av(m, 'sm')}${esc(m.name)}</label>`).join('')}</div>`;
}

function expenseDrawer(group, exp, refresh) {
  const split = exp ? exp.shares.map((s) => s.userId) : group.members.map((m) => m.id);
  openDrawer({
    title: exp ? 'Edit expense' : 'Add expense',
    sub: exp ? `Added ${exp.createdAt.slice(0, 10)}. Changing it recalculates every share.` : 'Split equally between the people you pick.',
    body: `
      <div class="field"><label for="d">What was it?</label><input id="d" name="description" required maxlength="80" placeholder="Hot pot dinner" value="${exp ? esc(exp.description) : ''}"></div>
      <div class="pair">
        <div><label for="a">Amount (NT$)</label><input id="a" name="amount" type="number" inputmode="numeric" min="1" step="1" required value="${exp ? exp.amount : ''}"></div>
        <div><label for="dt">Date</label><input id="dt" name="date" type="date" required value="${exp ? exp.date : today()}"></div>
      </div>
      <div class="pair">
        <div><label for="c">Category</label><select id="c" name="category">${store.categories.map((c) => `<option ${exp?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div><label for="pb">Paid by</label><select id="pb" name="paidBy">${group.members.map((m) => `<option value="${m.id}" ${(exp ? exp.paidBy.id : store.user.id) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field" style="margin-top:22px"><label>Split between</label>${peoplePick(group.members, split)}<p class="hint" id="each"></p></div>`,
    submit: exp ? 'Save changes' : 'Add expense',
    danger: exp && {
      label: 'Delete',
      run: async () => {
        if (!confirm(`Delete "${exp.description}" (${nt(exp.amount)})?`)) return;
        await api('DELETE', `/expenses/${exp.id}`);
        drawer.close(); toast('Expense deleted'); refresh();
      },
    },
    onReady: (form) => {
      const show = () => {
        const n = $$('[name=split]:checked', form).length, amt = +form.amount.value || 0;
        $('#each', form).textContent = !n ? 'Pick at least one person.' : amt ? `${n} ${n === 1 ? 'person pays' : 'people pay'} about ${nt(Math.floor(amt / n))} each.` : '';
      };
      form.addEventListener('input', show); show();
    },
    onSubmit: async (fd) => {
      const body = {
        description: fd.get('description').trim(), amount: +fd.get('amount'), date: fd.get('date'),
        category: fd.get('category'), paidBy: +fd.get('paidBy'), splitAmong: fd.getAll('split').map(Number),
      };
      if (!body.splitAmong.length) throw new Error('Pick at least one person to split with');
      if (exp) await api('PUT', `/expenses/${exp.id}`, body);
      else await api('POST', `/groups/${group.id}/expenses`, body);
      drawer.close(); toast(exp ? 'Changes saved' : 'Expense added'); refresh();
    },
  });
}

// ----- balances -----
function stripHTML(balances, meId) {
  const max = Math.max(1, ...balances.map((b) => Math.abs(b.net)));
  return `<div class="strip" role="table" aria-label="Balances">
    ${balances.map((b) => {
      const w = (Math.abs(b.net) / max) * 100;
      const bar = `<span class="bar" style="width:${Math.max(w, b.net ? 2 : 0)}%;--c:${colorOf(b.userId)};--o:${b.net < 0 ? 'right' : 'left'}"></span>`;
      return `<div class="who" role="cell">${av({ id: b.userId, name: b.name }, 'sm')}<span>${esc(b.name)}${b.userId === meId ? ' <span class="muted">(you)</span>' : ''}</span></div>
        <div class="neg">${b.net < 0 ? bar : ''}</div><div class="pos">${b.net > 0 ? bar : ''}</div>
        <div class="amt num ${b.net > 0 ? 'owed' : b.net < 0 ? 'owe' : 'muted'}" role="cell">${b.net ? signed(b.net) : 'even'}</div>`;
    }).join('')}
    <div></div><div class="axis"><span>owes the group</span><span>is owed</span></div>
  </div>`;
}

function transferHTML(s, action = '') {
  return `<div class="transfer">
    <span class="lead">${av(s.from)}</span>
    <div class="path"><b>${esc(s.from.name)}</b><span class="line" aria-hidden="true"></span><span class="muted">pays</span><b>${esc(s.to.name)}</b></div>
    <span class="num">${nt(s.amount)}</span>${action}
  </div>`;
}

async function tabBalances(el, group, refresh) {
  const { balances, settlements } = await api('GET', `/groups/${group.id}/balances`);
  el.innerHTML = `
  <section class="section">
    <div class="section-head"><h2>Where everyone stands</h2></div>
    ${stripHTML(balances, store.user.id)}
  </section>
  <section class="section">
    <div class="section-head"><h2>Settle up</h2><button class="btn quiet sm" id="pay">Record a payment</button></div>
    <p class="muted" style="margin:-6px 0 16px">${settlements.length ? `${settlements.length} payment${settlements.length === 1 ? '' : 's'} will make everyone even.` : ''}</p>
    ${settlements.length ? `<div class="transfers">${settlements.map((s) => transferHTML(s,
      s.from.id === store.user.id ? `<button class="btn sm" data-to="${s.to.id}" data-amt="${s.amount}">I paid this</button>` : '<span></span>')).join('')}</div>`
      : `<div class="empty"><b>Everyone is even</b>New expenses will show up here as balances.</div>`}
  </section>
  <section class="section">
    <div class="section-head"><h2>How it adds up</h2></div>
    <table>
      <thead><tr><th>Person</th><th class="r">Paid for the group</th><th class="r">Their share</th><th class="r">Balance</th></tr></thead>
      <tbody>${balances.map((b) => `<tr><td>${esc(b.name)}</td><td class="r num">${nt(b.paid)}</td><td class="r num">${nt(b.share)}</td>
        <td class="r num ${b.net > 0 ? 'owed' : b.net < 0 ? 'owe' : 'muted'}">${b.net ? signed(b.net) : '0'}</td></tr>`).join('')}</tbody>
    </table>
    <p class="muted small" style="margin-top:12px">Balance is what you paid, minus your share, plus payments you sent, minus payments you received.</p>
  </section>`;

  $$('[data-to]', el).forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      await api('POST', `/groups/${group.id}/payments`, { toUserId: +b.dataset.to, amount: +b.dataset.amt, date: today() });
      toast('Payment recorded'); refresh();
    } catch (e) { toast(e.message, true); b.disabled = false; }
  }));
  $('#pay').onclick = () => paymentDrawer(group, refresh);
}

function paymentDrawer(group, refresh) {
  const others = group.members.filter((m) => m.id !== store.user.id);
  if (!others.length) return toast('Invite someone to this group first', true);
  openDrawer({
    title: 'Record a payment',
    sub: 'Use this when you pay someone back, in cash or by transfer.',
    body: `
      <div class="field"><label for="to">You paid</label><select id="to" name="to">${others.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></div>
      <div class="pair">
        <div><label for="pa">Amount (NT$)</label><input id="pa" name="amount" type="number" min="1" step="1" required></div>
        <div><label for="pd">Date</label><input id="pd" name="date" type="date" value="${today()}" required></div>
      </div>`,
    submit: 'Record payment',
    onSubmit: async (fd) => {
      await api('POST', `/groups/${group.id}/payments`, { toUserId: +fd.get('to'), amount: +fd.get('amount'), date: fd.get('date') });
      drawer.close(); toast('Payment recorded'); refresh();
    },
  });
}

// ----- payments -----
async function tabPayments(el, group, refresh) {
  const list = await api('GET', `/groups/${group.id}/payments`);
  el.innerHTML = `
  <div class="section-head"><h2>Payment history</h2><button class="btn quiet sm" id="pay">Record a payment</button></div>
  ${list.length ? `<ul class="ledger">${list.map((p) => `<li><div class="row">
      <div class="day">${+p.date.slice(8)}<small>${shortMonth(p.date)}</small></div>
      <div class="row-main"><div class="row-title"><span>${p.from.id === store.user.id ? 'You' : esc(p.from.name)} paid ${p.to.id === store.user.id ? 'you' : esc(p.to.name)}</span></div>
        <div class="row-meta">${p.date.slice(0, 4)}</div></div>
      <div class="row-end"><div class="num">${nt(p.amount)}</div>
        ${p.from.id === store.user.id ? `<button class="link-btn" data-del="${p.id}" style="color:var(--owe)">Delete</button>` : ''}</div>
    </div></li>`).join('')}</ul>`
    : `<div class="empty"><b>No payments yet</b>When someone pays back, record it here or use "I paid this" on the Balances tab.</div>`}`;
  $('#pay').onclick = () => paymentDrawer(group, refresh);
  $$('[data-del]', el).forEach((b) => (b.onclick = async () => {
    if (!confirm('Delete this payment? Balances will change back.')) return;
    try { await api('DELETE', `/payments/${b.dataset.del}`); toast('Payment deleted'); refresh(); }
    catch (e) { toast(e.message, true); }
  }));
}

// ----- monthly summary -----
let summaryMonth = thisMonth();
async function tabSummary(el, group) {
  const r = await api('GET', `/groups/${group.id}/report?month=${summaryMonth}`);
  const max = Math.max(1, ...r.byCategory.map((c) => c.total));
  el.innerHTML = `
  <div class="section-head">
    <div class="month-nav">
      <button class="icon-btn" id="prev" aria-label="Previous month">‹</button>
      <strong>${monthName(r.month)}</strong>
      <button class="icon-btn" id="next" aria-label="Next month">›</button>
    </div>
  </div>
  <div class="totals" style="margin:18px 0 40px">
    <div><span class="muted">Spent this month</span><span class="num">${nt(r.total)}</span></div>
    <div><span class="muted">Expenses</span><span class="num">${r.expenses.length}</span></div>
  </div>
  ${r.expenses.length ? `
  <div class="two-col">
    <section><h3 style="margin-bottom:16px">By category</h3><div class="cat-bars">${r.byCategory.map((c) => `
      <div class="cat-bar"><div class="top"><span>${esc(c.category)}</span><span class="num">${nt(c.total)} <span class="muted" style="font-weight:500">${Math.round((c.total / r.total) * 100)}%</span></span></div>
      <div class="track"><div class="fill" style="width:${(c.total / max) * 100}%"></div></div></div>`).join('')}</div></section>
    <section><h3 style="margin-bottom:6px">By person</h3>
      <table><thead><tr><th>Person</th><th class="r">Paid</th><th class="r">Share</th></tr></thead>
      <tbody>${r.byMember.map((m) => `<tr><td><span style="display:inline-flex;gap:8px;align-items:center">${av({ id: m.userId, name: m.name }, 'sm')}${esc(m.name)}</span></td><td class="r num">${nt(m.paid)}</td><td class="r num">${nt(m.share)}</td></tr>`).join('')}</tbody></table>
    </section>
  </div>` : `<div class="empty"><b>No expenses in ${monthName(r.month)}</b>Use the arrows to look at another month.</div>`}`;
  $('#prev').onclick = () => { summaryMonth = shiftMonth(summaryMonth, -1); tabSummary(el, group); };
  $('#next').onclick = () => { summaryMonth = shiftMonth(summaryMonth, 1); tabSummary(el, group); };
}

// ----- members -----
function tabMembers(el, group, isOwner, refresh) {
  el.innerHTML = `
  <div class="two-col">
    <section>
      <div class="section-head"><h2>${group.members.length} ${group.members.length === 1 ? 'person' : 'people'}</h2></div>
      <ul class="ledger">${group.members.map((m) => `<li><div class="row" style="grid-template-columns:36px 1fr auto">
        ${av(m, 'lg')}
        <div class="row-main"><div class="row-title"><span>${esc(m.name)}${m.id === store.user.id ? ' <span class="muted">(you)</span>' : ''}</span>${m.id === group.ownerId ? '<span class="cat">Owner</span>' : ''}</div>
          <div class="row-meta">${esc(m.email)}</div></div>
        ${isOwner && m.id !== group.ownerId ? `<button class="link-btn" data-rm="${m.id}" style="color:var(--owe)">Remove</button>` : '<span></span>'}
      </div></li>`).join('')}</ul>
    </section>
    <section>
      <form id="inv" novalidate>
        <h2 style="margin-bottom:6px">Invite someone</h2>
        <p class="muted small" style="margin-bottom:16px">They need a SplitMate account with this email.</p>
        <div class="field"><label for="ie">Email</label><input id="ie" name="email" type="email" required placeholder="friend@example.com"></div>
        <button class="btn" type="submit" style="margin-top:14px">Add to group</button>
      </form>
      ${isOwner ? `
      <div style="margin-top:44px;padding-top:24px;border-top:1px solid var(--line)">
        <h3 style="margin-bottom:6px">Group settings</h3>
        <p class="muted small" style="margin-bottom:14px">Only you can do this, because you created the group.</p>
        <div class="actions"><button class="btn quiet sm" id="rename">Rename group</button><button class="btn danger sm" id="delg">Delete group</button></div>
      </div>` : ''}
    </section>
  </div>`;

  const f = $('#inv');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!f.reportValidity()) return;
    try { const u = await api('POST', `/groups/${group.id}/members`, { email: f.email.value.trim() }); toast(`${u.name} added to the group`); refresh(); }
    catch (err) { toast(err.message, true); }
  });
  $$('[data-rm]', el).forEach((b) => (b.onclick = async () => {
    const m = group.members.find((x) => x.id === +b.dataset.rm);
    if (!confirm(`Remove ${m.name} from ${group.name}?`)) return;
    try { await api('DELETE', `/groups/${group.id}/members/${m.id}`); toast(`${m.name} removed`); refresh(); }
    catch (e) { toast(e.message, true); }
  }));
  if (isOwner) {
    $('#rename').onclick = () => openDrawer({
      title: 'Rename group',
      body: `<div class="field"><label for="rn">Group name</label><input id="rn" name="name" required maxlength="60" value="${esc(group.name)}"></div>`,
      submit: 'Save name',
      onSubmit: async (fd) => { await api('PUT', `/groups/${group.id}`, { name: fd.get('name').trim() }); drawer.close(); toast('Group renamed'); refresh(); },
    });
    $('#delg').onclick = async () => {
      if (!confirm(`Delete "${group.name}"? All its expenses and payments will be deleted too. This cannot be undone.`)) return;
      try { await api('DELETE', `/groups/${group.id}`); toast('Group deleted'); location.hash = '#/'; }
      catch (e) { toast(e.message, true); }
    };
  }
}

// ================= profile =================
function renderProfile(el) {
  const limit = localStorage.getItem('sm_owe_limit') || '1000';
  el.innerHTML = `
  <div class="page-head"><div><h1>Profile</h1><p class="muted" style="margin-top:8px">${esc(store.user.email)}</p></div></div>
  <div class="two-col" style="margin-top:36px">
    <form id="nf" novalidate>
      <h2 style="margin-bottom:16px">Your name</h2>
      <div class="field"><label for="pn">Name other people see</label><input id="pn" name="name" required maxlength="40" value="${esc(store.user.name)}"></div>
      <button class="btn" type="submit" style="margin-top:16px">Save name</button>
    </form>
    <form id="pf" novalidate>
      <h2 style="margin-bottom:16px">Password</h2>
      <div class="field"><label for="p1">New password</label><input id="p1" name="password" type="password" minlength="6" required autocomplete="new-password"></div>
      <div class="field"><label for="p2">Type it again</label><input id="p2" name="again" type="password" minlength="6" required autocomplete="new-password"></div>
      <button class="btn" type="submit" style="margin-top:16px">Change password</button>
    </form>
  </div>
  ${desk ? `
  <form id="lf" novalidate style="margin-top:48px;padding-top:28px;border-top:1px solid var(--line);max-width:420px">
    <h2 style="margin-bottom:6px">Desktop notifications</h2>
    <p class="muted small" style="margin-bottom:16px">You get a notification when someone adds an expense to your groups, and when what you owe goes above this amount.</p>
    <div class="field"><label for="lim">Warn me when I owe more than (NT$)</label><input id="lim" name="limit" type="number" min="0" step="1" required value="${esc(limit)}"></div>
    <div class="actions" style="margin-top:16px"><button class="btn" type="submit">Save</button><button class="btn quiet" type="button" id="test-n">Send a test notification</button></div>
  </form>` : ''}`;

  const bind = (id, fn) => {
    const f = $(id);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!f.reportValidity()) return;
      try { await fn(new FormData(f), f); } catch (err) { toast(err.message, true); }
    });
  };
  bind('#nf', async (fd) => { store.user = await api('PUT', '/users/me', { name: fd.get('name').trim() }); toast('Name saved'); router(); });
  bind('#pf', async (fd, f) => {
    if (fd.get('password') !== fd.get('again')) throw new Error('The two passwords are different');
    await api('PUT', '/users/me', { password: fd.get('password') }); f.reset(); toast('Password changed');
  });
  if (desk) {
    bind('#lf', async (fd) => { localStorage.setItem('sm_owe_limit', String(+fd.get('limit'))); watcher.warned = false; toast('Notification setting saved'); });
    $('#test-n').onclick = () => desk.notify('SplitMate', 'Notifications are working.');
  }
}

// ================= desktop: activity log =================
async function renderLog(el) {
  const { text, file } = await desk.log.read();
  const lines = text.trim() ? text.trim().split('\n') : [];
  el.innerHTML = `
  <div class="page-head">
    <div><h1>Activity log</h1><p class="muted" style="margin-top:8px">Every action you take in the desktop app is added to a text file on this computer.</p></div>
    <div class="actions"><button class="btn quiet" id="reload">Refresh</button><button class="btn danger" id="clear" ${lines.length ? '' : 'disabled'}>Clear log</button></div>
  </div>
  <p class="muted small" style="margin:24px 0 10px">${lines.length} line${lines.length === 1 ? '' : 's'} in <span style="font-family:var(--mono)">${esc(file)}</span></p>
  ${lines.length ? `<pre class="log">${esc(lines.slice(-500).join('\n'))}</pre>` : `<div class="empty"><b>The log is empty</b>Add an expense or record a payment, then come back.</div>`}`;
  const pre = $('pre.log', el); if (pre) pre.scrollTop = pre.scrollHeight;
  $('#reload').onclick = () => renderLog(el);
  $('#clear').onclick = async () => {
    if (!confirm('Clear the whole activity log file?')) return;
    await desk.log.clear(); toast('Log cleared'); renderLog(el);
  };
}

// ================= desktop: backups =================
async function collectBackup() {
  const groups = await api('GET', '/groups');
  const data = [];
  for (const g of groups) data.push(await api('GET', `/groups/${g.id}/export`));
  return { app: 'SplitMate', version: 1, user: store.user, createdAt: new Date().toISOString(), groups: data };
}

function renderBackups(el) {
  el.innerHTML = `
  <div class="page-head"><div><h1>Backups</h1><p class="muted" style="margin-top:8px">Save every group you are in to a .json file on this computer.</p></div></div>
  <div class="two-col" style="margin-top:36px">
    <section>
      <h2 style="margin-bottom:6px">Make a backup</h2>
      <p class="muted small" style="margin-bottom:16px">Pick a folder and SplitMate saves all your groups, expenses and payments there. A backup also runs by itself every time you close the app.</p>
      <button class="btn" id="save">Back up now</button>
    </section>
    <section>
      <h2 style="margin-bottom:6px">Open a backup</h2>
      <p class="muted small" style="margin-bottom:16px">Look through an old backup file. It opens read-only, and works without internet.</p>
      <button class="btn quiet" id="open">Open backup file</button>
    </section>
  </div>`;
  $('#save').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await collectBackup();
      const r = await desk.backup.save(data);
      if (r.saved) { deskLog('BACKUP', { groups: data.groups.length, file: r.path }); toast('Backup saved'); }
    } catch (err) { toast(err.message, true); }
    e.target.disabled = false;
  };
  $('#open').onclick = async () => {
    const r = await desk.backup.open();
    if (r.canceled) return;
    if (r.error) return toast(r.error, true);
    store.backup = { ...r.data, fileName: r.fileName };
    location.hash = '#/backup/0';
  };
}

function renderBackupView(el, index) {
  const b = store.backup;
  if (!b) { location.hash = '#/backups'; return; }
  const g = b.groups[index];
  const when = new Date(b.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  if (!g) { el.innerHTML = `<div class="empty"><b>This backup has no groups</b><a href="#/backups" style="color:var(--action)">Back to backups</a></div>`; return; }

  // work out balances from the backup itself (no server needed)
  const bal = new Map(g.members.map((m) => [m.id, { userId: m.id, name: m.name, net: 0 }]));
  for (const e of g.expenses) {
    if (bal.has(e.paidBy.id)) bal.get(e.paidBy.id).net += e.amount;
    for (const s of e.shares) if (bal.has(s.userId)) bal.get(s.userId).net -= s.amount;
  }
  for (const p of g.payments) {
    if (bal.has(p.from.id)) bal.get(p.from.id).net += p.amount;
    if (bal.has(p.to.id)) bal.get(p.to.id).net -= p.amount;
  }

  el.innerHTML = `
  <a class="back" href="#/backups">‹ Backups</a>
  <div class="notice" style="margin-bottom:28px">Read-only view of <b>${esc(b.fileName)}</b>, saved ${esc(when)} by ${esc(b.user?.name || 'unknown')}. Nothing here changes your live data.</div>
  <div class="page-head">
    <div><h1>${esc(g.group.name)}</h1>
      <div class="sub"><span class="av-stack">${g.members.map((m) => av(m, 'sm')).join('')}</span><span>${esc(listNames(g.members.map((m) => m.name)))}</span></div></div>
    ${b.groups.length > 1 ? `<select id="bg" style="width:auto" aria-label="Group in this backup">${b.groups.map((x, i) => `<option value="${i}" ${i === index ? 'selected' : ''}>${esc(x.group.name)}</option>`).join('')}</select>` : ''}
  </div>
  <section class="section" style="margin-top:36px"><div class="section-head"><h2>Balances at backup time</h2></div>${stripHTML([...bal.values()], store.user.id)}</section>
  <section class="section"><div class="section-head"><h2>${g.expenses.length} expenses</h2></div>
    ${g.expenses.length ? `<table><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Paid by</th><th class="r">Amount</th></tr></thead>
    <tbody>${g.expenses.map((e) => `<tr><td>${e.date}</td><td>${esc(e.description)}</td><td class="muted">${esc(e.category)}</td><td>${esc(e.paidBy.name)}</td><td class="r num">${nt(e.amount)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">None.</p>'}
  </section>
  <section class="section"><div class="section-head"><h2>${g.payments.length} payments</h2></div>
    ${g.payments.length ? `<table><thead><tr><th>Date</th><th>From</th><th>To</th><th class="r">Amount</th></tr></thead>
    <tbody>${g.payments.map((p) => `<tr><td>${p.date}</td><td>${esc(p.from.name)}</td><td>${esc(p.to.name)}</td><td class="r num">${nt(p.amount)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">None.</p>'}
  </section>`;
  if ($('#bg')) $('#bg').onchange = (e) => (location.hash = '#/backup/' + e.target.value);
}

// ================= desktop: CSV import =================
function importDrawer(group, refresh) {
  openDrawer({
    title: 'Import a bank CSV',
    sub: 'The file needs the columns date, description, amount. A category column is optional.',
    body: `<button type="button" class="btn quiet" id="pick">Choose CSV file</button><div id="imp-area" style="margin-top:20px"></div>`,
    submit: 'Import selected',
    onReady: (form) => {
      $('[type=submit]', form).disabled = true;
      $('#pick', form).onclick = async () => {
        const r = await desk.csv.import();
        if (r.canceled) return;
        if (r.error) return toast(r.error, true);
        if (!r.rows.length) return toast('No usable rows found in this file', true);
        $('#imp-area', form).innerHTML = `
          <p class="small" style="margin-bottom:10px"><b>${esc(r.fileName)}</b>: ${r.rows.length} row${r.rows.length === 1 ? '' : 's'} found${r.badLines ? `, ${r.badLines} skipped because they could not be read` : ''}. Untick any you do not want.</p>
          <div class="preview"><table>
            <thead><tr><th><input type="checkbox" id="all" checked aria-label="Select all"></th><th>Date</th><th>Description</th><th class="r">Amount</th></tr></thead>
            <tbody>${r.rows.map((x, i) => `<tr><td><input type="checkbox" name="row" value="${i}" checked aria-label="Import row ${i + 1}"></td><td>${esc(x.date)}</td><td>${esc(x.description)}</td><td class="r num">${nt(x.amount)}</td></tr>`).join('')}</tbody>
          </table></div>
          <div class="pair" style="margin-top:20px">
            <div><label for="ipb">Paid by</label><select id="ipb" name="paidBy">${group.members.map((m) => `<option value="${m.id}" ${m.id === store.user.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
            <div><label for="icat">Category for rows without one</label><select id="icat" name="category">${store.categories.map((c) => `<option ${c === 'Other' ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
          </div>
          <div class="field" style="margin-top:18px"><label>Split between</label>${peoplePick(group.members, group.members.map((m) => m.id))}</div>`;
        form._rows = r.rows;
        $('#all', form).onchange = (e) => $$('[name=row]', form).forEach((c) => (c.checked = e.target.checked));
        $('[type=submit]', form).disabled = false;
      };
    },
    onSubmit: async (fd, form) => {
      const picked = fd.getAll('row').map((i) => form._rows[+i]);
      if (!picked.length) throw new Error('Tick at least one row to import');
      const splitAmong = fd.getAll('split').map(Number);
      if (!splitAmong.length) throw new Error('Pick at least one person to split with');
      const cat = fd.get('category');
      const rows = picked.map((x) => ({ date: x.date, description: x.description, amount: x.amount, category: store.categories.includes(x.category) ? x.category : cat }));
      const r = await api('POST', `/groups/${group.id}/expenses/import`, { paidBy: +fd.get('paidBy'), splitAmong, rows });
      drawer.close();
      toast(`Imported ${r.imported} expense${r.imported === 1 ? '' : 's'}${r.skipped ? `, skipped ${r.skipped}` : ''}`);
      refresh();
    },
  });
}

// ================= desktop: export report =================
function exportDrawer(group) {
  openDrawer({
    title: 'Export monthly report',
    sub: `The month's expenses and balances for ${esc(group.name)}.`,
    body: `
      <div class="field"><label for="em">Month</label><input id="em" name="month" type="month" required value="${summaryMonth}"></div>
      <div class="field"><label>File type</label>
        <div class="people-pick">
          <label><input type="radio" name="format" value="pdf" checked> PDF, ready to print</label>
          <label><input type="radio" name="format" value="csv"> CSV, for Excel</label>
        </div></div>`,
    submit: 'Choose where to save',
    onSubmit: async (fd) => {
      const month = fd.get('month'), format = fd.get('format');
      const [report, bal] = await Promise.all([
        api('GET', `/groups/${group.id}/report?month=${month}`),
        api('GET', `/groups/${group.id}/balances`),
      ]);
      const r = await desk.report.export({ format, groupName: group.name, monthLabel: monthName(month), report, balances: bal, by: store.user.name });
      if (r.error) throw new Error(r.error);
      if (!r.saved) return;
      deskLog('EXPORT_REPORT', { groupId: group.id, month, format, file: r.path });
      drawer.close(); toast(`Report saved as ${r.path.split(/[\\/]/).pop()}`);
    },
  });
}

// ================= desktop: notifications watcher =================
const watcher = { timer: null, seen: null, warned: false };

async function checkActivity() {
  if (!store.token || !store.user) return;
  try {
    const groups = await fetch('/api/groups', { headers: { Authorization: 'Bearer ' + store.token } }).then((r) => r.json());
    if (!groups.ok) return;
    const first = watcher.seen === null;
    if (first) watcher.seen = new Set();
    for (const g of groups.data) {
      const res = await fetch(`/api/groups/${g.id}/expenses`, { headers: { Authorization: 'Bearer ' + store.token } }).then((r) => r.json());
      if (!res.ok) continue;
      for (const e of res.data) {
        if (watcher.seen.has(e.id)) continue;
        watcher.seen.add(e.id);
        if (!first && e.createdBy !== store.user.id) {
          const who = g.name;
          desk.notify(`New expense in ${who}`, `${e.paidBy.name} paid ${nt(e.amount)} for ${e.description}`);
        }
      }
    }
    const owe = groups.data.filter((g) => g.myBalance < 0).reduce((s, g) => s - g.myBalance, 0);
    const limit = +(localStorage.getItem('sm_owe_limit') || 1000);
    if (owe > limit && !watcher.warned) {
      desk.notify('You owe more than your limit', `You owe ${nt(owe)} in total. Your limit is ${nt(limit)}.`);
      watcher.warned = true;
    } else if (owe <= limit) watcher.warned = false;
  } catch {}
}
function startWatcher() {
  if (!desk || watcher.timer) return;
  watcher.seen = null; watcher.warned = false;
  checkActivity();
  watcher.timer = setInterval(checkActivity, 15000);
}
function stopWatcher() { clearInterval(watcher.timer); watcher.timer = null; }

// The main process asks for a backup when the window closes
if (desk) {
  desk.onBackupRequest(async () => {
    try { desk.backup.autoReply(store.token && store.user ? await collectBackup() : null); }
    catch { desk.backup.autoReply(null); }
  });
}

// ================= start =================
if (location.protocol === 'file:') {
  root.innerHTML = `<div class="file-msg"><h1>Start the server first</h1><p class="muted">Do not open index.html directly. Double-click start.bat (or run npm start), then open http://localhost:3000.</p></div>`;
} else {
  router();
}
