// SplitMate REST API (all routes start with /api)
const express = require('express');
const crypto = require('crypto');
const db = require('./db');

const router = express.Router();
const CATEGORIES = ['Food', 'Rent', 'Utilities', 'Transport', 'Groceries', 'Fun', 'Other'];

// ---------- helpers ----------
const ok = (res, data, status = 200) => res.status(status).json({ ok: true, data });

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const bad = (msg) => new ApiError(400, 'BAD_REQUEST', msg);
const notFound = (msg) => new ApiError(404, 'NOT_FOUND', msg);
const forbidden = (msg) => new ApiError(403, 'FORBIDDEN', msg);

// "2026-11-25T09:10:44+08:00" style timestamp in local time
function nowISO() {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const local = new Date(d.getTime() + off * 60000).toISOString().slice(0, 19);
  return `${local}${sign}${pad(off / 60)}:${pad(off % 60)}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(test, 'hex'));
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isPosInt = (n) => Number.isInteger(n) && n > 0;
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email });

// Wrap a handler so thrown errors go to the error middleware
const h = (fn) => (req, res, next) => { try { fn(req, res, next); } catch (e) { next(e); } };

// ---------- auth middleware ----------
function auth(req, res, next) {
  const header = req.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new ApiError(401, 'UNAUTHORIZED', 'Missing token'));
  const row = db.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?'
  ).get(token);
  if (!row) return next(new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token'));
  req.user = row;
  req.token = token;
  next();
}

// Load group and check that the user is a member
function loadGroup(groupId, userId) {
  const group = db.prepare('SELECT * FROM groups_ WHERE id = ?').get(groupId);
  if (!group) throw notFound(`Group ${groupId} does not exist`);
  const member = db.prepare('SELECT 1 FROM members WHERE group_id = ? AND user_id = ?').get(groupId, userId);
  if (!member) throw forbidden('You are not a member of this group');
  return group;
}

function groupMembers(groupId) {
  return db.prepare(
    `SELECT u.id, u.name, u.email FROM members m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = ? ORDER BY u.name`
  ).all(groupId);
}

function expenseObject(row) {
  const payer = db.prepare('SELECT id, name FROM users WHERE id = ?').get(row.paid_by);
  const shares = db.prepare(
    `SELECT s.user_id AS userId, u.name, s.amount FROM shares s JOIN users u ON u.id = s.user_id
     WHERE s.expense_id = ? ORDER BY u.name`
  ).all(row.id);
  return {
    id: row.id, groupId: row.group_id, description: row.description, amount: row.amount,
    date: row.date, category: row.category, paidBy: payer, shares,
    createdBy: row.created_by, createdAt: row.created_at,
  };
}

// Split amount equally; leftover dollars go to the first people in the list
function splitEqually(amount, userIds) {
  const base = Math.floor(amount / userIds.length);
  let left = amount - base * userIds.length;
  return userIds.map((id) => ({ userId: id, amount: base + (left-- > 0 ? 1 : 0) }));
}

function validateExpense(body, groupId, partial = false) {
  const out = {};
  const memberIds = new Set(groupMembers(groupId).map((m) => m.id));
  if (!partial || body.description !== undefined) {
    if (typeof body.description !== 'string' || !body.description.trim()) throw bad('description is required');
    out.description = body.description.trim();
  }
  if (!partial || body.amount !== undefined) {
    if (!isPosInt(body.amount)) throw bad('amount must be a whole number above 0 (TWD)');
    out.amount = body.amount;
  }
  if (!partial || body.date !== undefined) {
    if (!isDate(body.date)) throw bad('date must be YYYY-MM-DD');
    out.date = body.date;
  }
  if (!partial || body.category !== undefined) {
    out.category = CATEGORIES.includes(body.category) ? body.category : 'Other';
  }
  if (!partial || body.paidBy !== undefined) {
    if (!memberIds.has(body.paidBy)) throw bad('paidBy must be a member of the group');
    out.paidBy = body.paidBy;
  }
  if (!partial || body.splitAmong !== undefined) {
    if (!Array.isArray(body.splitAmong) || body.splitAmong.length === 0) throw bad('splitAmong must be a non-empty array of user ids');
    const ids = [...new Set(body.splitAmong)];
    if (!ids.every((id) => memberIds.has(id))) throw bad('everyone in splitAmong must be a member of the group');
    out.splitAmong = ids;
  }
  return out;
}

const insertExpense = db.transaction((groupId, e, userId) => {
  const info = db.prepare(
    `INSERT INTO expenses (group_id, description, amount, date, category, paid_by, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(groupId, e.description, e.amount, e.date, e.category, e.paidBy, userId, nowISO());
  const ins = db.prepare('INSERT INTO shares (expense_id, user_id, amount) VALUES (?, ?, ?)');
  for (const s of splitEqually(e.amount, e.splitAmong)) ins.run(info.lastInsertRowid, s.userId, s.amount);
  return info.lastInsertRowid;
});

// Balances: net = paid - share + payments sent - payments received
function computeBalances(groupId) {
  const members = groupMembers(groupId);
  const map = new Map(members.map((m) => [m.id, { userId: m.id, name: m.name, paid: 0, share: 0, net: 0 }]));
  for (const r of db.prepare('SELECT paid_by, SUM(amount) t FROM expenses WHERE group_id = ? GROUP BY paid_by').all(groupId)) {
    if (map.has(r.paid_by)) map.get(r.paid_by).paid = r.t;
  }
  for (const r of db.prepare(
    `SELECT s.user_id, SUM(s.amount) t FROM shares s JOIN expenses e ON e.id = s.expense_id
     WHERE e.group_id = ? GROUP BY s.user_id`
  ).all(groupId)) {
    if (map.has(r.user_id)) map.get(r.user_id).share = r.t;
  }
  const pays = db.prepare('SELECT from_user, to_user, amount FROM payments WHERE group_id = ?').all(groupId);
  for (const b of map.values()) b.net = b.paid - b.share;
  for (const p of pays) {
    if (map.has(p.from_user)) map.get(p.from_user).net += p.amount;
    if (map.has(p.to_user)) map.get(p.to_user).net -= p.amount;
  }
  const balances = [...map.values()];

  // Greedy settle up: biggest debtor pays biggest creditor until all are 0
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ id: b.userId, name: b.name, amt: -b.net }));
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ id: b.userId, name: b.name, amt: b.net }));
  debtors.sort((a, b) => b.amt - a.amt);
  creditors.sort((a, b) => b.amt - a.amt);
  const settlements = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    settlements.push({ from: { id: debtors[i].id, name: debtors[i].name }, to: { id: creditors[j].id, name: creditors[j].name }, amount: pay });
    debtors[i].amt -= pay; creditors[j].amt -= pay;
    if (debtors[i].amt === 0) i++;
    if (creditors[j].amt === 0) j++;
  }
  return { balances, settlements };
}

// ---------- 6.2 auth and users ----------
router.post('/auth/register', h((req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) throw bad('name, email and password are required');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw bad('email is not valid');
  if (String(password).length < 6) throw bad('password must be at least 6 characters');
  const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.toLowerCase());
  if (exists) throw bad('This email is already registered');
  const info = db.prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(name.trim(), email.toLowerCase(), hashPassword(password), nowISO());
  ok(res, { id: info.lastInsertRowid, name: name.trim(), email: email.toLowerCase() }, 201);
}));

router.post('/auth/login', h((req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw bad('email and password are required');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
  if (!user || !checkPassword(password, user.password_hash)) throw new ApiError(401, 'UNAUTHORIZED', 'Wrong email or password');
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, user.id, nowISO());
  ok(res, { token, user: publicUser(user) });
}));

// health check (used by the desktop app to see if a server is already running)
router.get('/health', (req, res) => ok(res, { app: 'splitmate' }));

router.use(auth); // everything below needs a token

router.post('/auth/logout', h((req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  ok(res, {});
}));

router.get('/users/me', h((req, res) => ok(res, publicUser(req.user))));

router.put('/users/me', h((req, res) => {
  const { name, password } = req.body || {};
  if (name !== undefined) {
    if (!String(name).trim()) throw bad('name cannot be empty');
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(name).trim(), req.user.id);
  }
  if (password !== undefined) {
    if (String(password).length < 6) throw bad('password must be at least 6 characters');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), req.user.id);
  }
  ok(res, publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)));
}));

// ---------- 6.3 groups and members ----------
router.get('/groups', h((req, res) => {
  const groups = db.prepare(
    `SELECT g.*, (SELECT COUNT(*) FROM members WHERE group_id = g.id) AS memberCount
     FROM groups_ g JOIN members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.created_at DESC`
  ).all(req.user.id);
  ok(res, groups.map((g) => {
    const mine = computeBalances(g.id).balances.find((b) => b.userId === req.user.id);
    return { id: g.id, name: g.name, ownerId: g.owner_id, memberCount: g.memberCount, myBalance: mine ? mine.net : 0 };
  }));
}));

router.post('/groups', h((req, res) => {
  const name = String((req.body || {}).name || '').trim();
  if (!name) throw bad('name is required');
  const created = nowISO();
  const id = db.transaction(() => {
    const info = db.prepare('INSERT INTO groups_ (name, owner_id, created_at) VALUES (?, ?, ?)').run(name, req.user.id, created);
    db.prepare('INSERT INTO members (group_id, user_id) VALUES (?, ?)').run(info.lastInsertRowid, req.user.id);
    return info.lastInsertRowid;
  })();
  ok(res, { id, name, ownerId: req.user.id, createdAt: created }, 201);
}));

router.get('/groups/:groupId', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  ok(res, { id: g.id, name: g.name, ownerId: g.owner_id, createdAt: g.created_at, members: groupMembers(g.id) });
}));

router.put('/groups/:groupId', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  if (g.owner_id !== req.user.id) throw forbidden('Only the owner can rename the group');
  const name = String((req.body || {}).name || '').trim();
  if (!name) throw bad('name is required');
  db.prepare('UPDATE groups_ SET name = ? WHERE id = ?').run(name, g.id);
  ok(res, { id: g.id, name, ownerId: g.owner_id, createdAt: g.created_at, members: groupMembers(g.id) });
}));

router.delete('/groups/:groupId', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  if (g.owner_id !== req.user.id) throw forbidden('Only the owner can delete the group');
  db.prepare('DELETE FROM groups_ WHERE id = ?').run(g.id);
  ok(res, { deleted: true });
}));

router.post('/groups/:groupId/members', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const email = String((req.body || {}).email || '').toLowerCase().trim();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) throw notFound(`No SplitMate account uses ${email || 'that email'}`);
  const already = db.prepare('SELECT 1 FROM members WHERE group_id = ? AND user_id = ?').get(g.id, user.id);
  if (already) throw bad(`${user.name} is already in this group`);
  db.prepare('INSERT INTO members (group_id, user_id) VALUES (?, ?)').run(g.id, user.id);
  ok(res, publicUser(user), 201);
}));

router.delete('/groups/:groupId/members/:userId', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const userId = +req.params.userId;
  if (g.owner_id !== req.user.id) throw forbidden('Only the owner can remove members');
  if (userId === g.owner_id) throw bad('The owner cannot be removed');
  const bal = computeBalances(g.id).balances.find((b) => b.userId === userId);
  if (!bal) throw notFound(`User ${userId} is not in this group`);
  if (bal.net !== 0) throw bad(`${bal.name} still has a balance of ${bal.net} TWD. Settle up first.`);
  db.prepare('DELETE FROM members WHERE group_id = ? AND user_id = ?').run(g.id, userId);
  ok(res, { removed: true });
}));

// ---------- 6.4 expenses ----------
router.get('/groups/:groupId/expenses', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const where = ['group_id = ?'];
  const args = [g.id];
  if (req.query.month) { where.push("substr(date, 1, 7) = ?"); args.push(req.query.month); }
  if (req.query.category) { where.push('category = ?'); args.push(req.query.category); }
  if (req.query.paidBy) { where.push('paid_by = ?'); args.push(+req.query.paidBy); }
  const rows = db.prepare(`SELECT * FROM expenses WHERE ${where.join(' AND ')} ORDER BY date DESC, id DESC`).all(...args);
  ok(res, rows.map(expenseObject));
}));

router.post('/groups/:groupId/expenses', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const e = validateExpense(req.body || {}, g.id);
  const id = insertExpense(g.id, e, req.user.id);
  ok(res, expenseObject(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id)), 201);
}));

router.post('/groups/:groupId/expenses/import', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const { paidBy, splitAmong, rows } = req.body || {};
  if (!Array.isArray(rows)) throw bad('rows must be an array');
  const created = [];
  let skipped = 0;
  for (const r of rows) {
    try {
      const e = validateExpense({ ...r, amount: Math.round(Math.abs(Number(r.amount))), paidBy, splitAmong }, g.id);
      created.push(insertExpense(g.id, e, req.user.id));
    } catch { skipped++; }
  }
  const expenses = created.map((id) => expenseObject(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id)));
  ok(res, { imported: created.length, skipped, expenses }, 201);
}));

function loadExpense(expenseId, userId) {
  const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
  if (!row) throw notFound(`Expense ${expenseId} does not exist`);
  loadGroup(row.group_id, userId);
  return row;
}

router.get('/expenses/:expenseId', h((req, res) => {
  ok(res, expenseObject(loadExpense(+req.params.expenseId, req.user.id)));
}));

router.put('/expenses/:expenseId', h((req, res) => {
  const row = loadExpense(+req.params.expenseId, req.user.id);
  const e = validateExpense(req.body || {}, row.group_id, true);
  const current = expenseObject(row);
  const merged = {
    description: e.description ?? row.description,
    amount: e.amount ?? row.amount,
    date: e.date ?? row.date,
    category: e.category ?? row.category,
    paidBy: e.paidBy ?? row.paid_by,
    splitAmong: e.splitAmong ?? current.shares.map((s) => s.userId),
  };
  db.transaction(() => {
    db.prepare('UPDATE expenses SET description=?, amount=?, date=?, category=?, paid_by=? WHERE id=?')
      .run(merged.description, merged.amount, merged.date, merged.category, merged.paidBy, row.id);
    db.prepare('DELETE FROM shares WHERE expense_id = ?').run(row.id);
    const ins = db.prepare('INSERT INTO shares (expense_id, user_id, amount) VALUES (?, ?, ?)');
    for (const s of splitEqually(merged.amount, merged.splitAmong)) ins.run(row.id, s.userId, s.amount);
  })();
  ok(res, expenseObject(db.prepare('SELECT * FROM expenses WHERE id = ?').get(row.id)));
}));

router.delete('/expenses/:expenseId', h((req, res) => {
  const row = loadExpense(+req.params.expenseId, req.user.id);
  db.prepare('DELETE FROM expenses WHERE id = ?').run(row.id);
  ok(res, { deleted: true });
}));

// ---------- 6.5 balances and payments ----------
router.get('/groups/:groupId/balances', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  ok(res, computeBalances(g.id));
}));

const paymentObject = (p) => ({
  id: p.id,
  from: db.prepare('SELECT id, name FROM users WHERE id = ?').get(p.from_user),
  to: db.prepare('SELECT id, name FROM users WHERE id = ?').get(p.to_user),
  amount: p.amount, date: p.date, createdAt: p.created_at,
});

router.get('/groups/:groupId/payments', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const rows = db.prepare('SELECT * FROM payments WHERE group_id = ? ORDER BY date DESC, id DESC').all(g.id);
  ok(res, rows.map(paymentObject));
}));

router.post('/groups/:groupId/payments', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const { toUserId, amount, date } = req.body || {};
  const members = new Set(groupMembers(g.id).map((m) => m.id));
  if (!members.has(toUserId)) throw bad('toUserId must be a member of the group');
  if (toUserId === req.user.id) throw bad('You cannot pay yourself');
  if (!isPosInt(amount)) throw bad('amount must be a whole number above 0 (TWD)');
  if (!isDate(date)) throw bad('date must be YYYY-MM-DD');
  const info = db.prepare('INSERT INTO payments (group_id, from_user, to_user, amount, date, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(g.id, req.user.id, toUserId, amount, date, nowISO());
  ok(res, paymentObject(db.prepare('SELECT * FROM payments WHERE id = ?').get(info.lastInsertRowid)), 201);
}));

router.delete('/payments/:paymentId', h((req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(+req.params.paymentId);
  if (!p) throw notFound(`Payment ${req.params.paymentId} does not exist`);
  loadGroup(p.group_id, req.user.id);
  if (p.from_user !== req.user.id) throw forbidden('Only the payer can delete this payment');
  db.prepare('DELETE FROM payments WHERE id = ?').run(p.id);
  ok(res, { deleted: true });
}));

// ---------- 6.6 reports ----------
router.get('/groups/:groupId/report', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const month = req.query.month;
  if (!/^\d{4}-\d{2}$/.test(month || '')) throw bad('month must be YYYY-MM');
  const rows = db.prepare("SELECT * FROM expenses WHERE group_id = ? AND substr(date,1,7) = ? ORDER BY date DESC, id DESC").all(g.id, month);
  const expenses = rows.map(expenseObject);
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const cat = {};
  for (const e of expenses) cat[e.category] = (cat[e.category] || 0) + e.amount;
  const byCategory = Object.entries(cat).map(([category, t]) => ({ category, total: t })).sort((a, b) => b.total - a.total);
  const byMember = groupMembers(g.id).map((m) => ({
    userId: m.id, name: m.name,
    paid: expenses.filter((e) => e.paidBy.id === m.id).reduce((s, e) => s + e.amount, 0),
    share: expenses.reduce((s, e) => s + (e.shares.find((x) => x.userId === m.id)?.amount || 0), 0),
  }));
  ok(res, { month, total, byCategory, byMember, expenses });
}));

// All group data in one object (used by Electron backup)
router.get('/groups/:groupId/export', h((req, res) => {
  const g = loadGroup(+req.params.groupId, req.user.id);
  const expenses = db.prepare('SELECT * FROM expenses WHERE group_id = ? ORDER BY date DESC, id DESC').all(g.id).map(expenseObject);
  const payments = db.prepare('SELECT * FROM payments WHERE group_id = ? ORDER BY date DESC, id DESC').all(g.id).map(paymentObject);
  ok(res, {
    group: { id: g.id, name: g.name, ownerId: g.owner_id, createdAt: g.created_at },
    members: groupMembers(g.id), expenses, payments, exportedAt: nowISO(),
  });
}));

router.get('/categories', (req, res) => ok(res, CATEGORIES));

// unknown /api route
router.use((req, res, next) => next(notFound(`No endpoint ${req.method} ${req.originalUrl}`)));

// error middleware: always the common error format
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') err = bad('Body is not valid JSON');
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({
    ok: false,
    error: { code: err.code || 'SERVER_ERROR', message: status === 500 ? 'Something went wrong on the server' : err.message },
  });
});

module.exports = router;
