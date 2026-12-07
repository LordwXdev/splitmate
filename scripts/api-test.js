// Calls every endpoint in the spec and prints a check list.
// Uses a separate test database, so your demo data is safe.
// Run: npm test
const fs = require('fs');
const os = require('os');
const path = require('path');

const testDb = path.join(os.tmpdir(), `splitmate-test-${Date.now()}.db`);
process.env.DB_FILE = testDb;
process.env.QUIET = '1';
const db = require('../src/db');
const app = require('../src/app');

let passed = 0, failed = 0;
function check(label, cond, extra = '') {
  if (cond) { passed++; console.log(`  \x1b[32m✓\x1b[0m ${label}`); }
  else { failed++; console.log(`  \x1b[31m✗\x1b[0m ${label} ${extra}`); }
}

db.ready.then(() => { const server = app.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/api`;
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, ...(await res.json()) };
  };

  try {
    console.log('\nAuth and users');
    let r = await call('POST', '/auth/register', { name: 'Alice', email: 'alice@example.com', password: 'secret1' });
    check('POST /auth/register → 201', r.status === 201 && r.data.name === 'Alice');
    await call('POST', '/auth/register', { name: 'Bob', email: 'bob@example.com', password: 'secret1' });
    await call('POST', '/auth/register', { name: 'Carol', email: 'carol@example.com', password: 'secret1' });
    r = await call('POST', '/auth/register', { name: 'X', email: 'alice@example.com', password: 'secret1' });
    check('duplicate email → 400', r.status === 400 && r.ok === false);
    r = await call('POST', '/auth/login', { email: 'alice@example.com', password: 'wrong' });
    check('wrong password → 401', r.status === 401);
    r = await call('POST', '/auth/login', { email: 'alice@example.com', password: 'secret1' });
    check('POST /auth/login → token', r.status === 200 && !!r.data.token);
    const A = r.data.token, aliceId = r.data.user.id;
    const B = (await call('POST', '/auth/login', { email: 'bob@example.com', password: 'secret1' })).data.token;
    const C = (await call('POST', '/auth/login', { email: 'carol@example.com', password: 'secret1' })).data.token;
    r = await call('GET', '/users/me');
    check('no token → 401', r.status === 401 && r.error.code === 'UNAUTHORIZED');
    r = await call('GET', '/users/me', null, A);
    check('GET /users/me', r.status === 200 && r.data.email === 'alice@example.com');
    r = await call('PUT', '/users/me', { name: 'Alice W' }, A);
    check('PUT /users/me changes name', r.data.name === 'Alice W');

    console.log('\nGroups and members');
    r = await call('POST', '/groups', { name: 'Apartment 5F' }, A);
    check('POST /groups → 201', r.status === 201 && r.data.ownerId === aliceId);
    const gid = r.data.id;
    r = await call('POST', `/groups/${gid}/members`, { email: 'bob@example.com' }, A);
    check('POST /groups/:id/members → 201', r.status === 201);
    const bobId = r.data.id;
    r = await call('POST', `/groups/${gid}/members`, { email: 'carol@example.com' }, A);
    const carolId = r.data.id;
    r = await call('POST', `/groups/${gid}/members`, { email: 'nobody@example.com' }, A);
    check('unknown email → 404', r.status === 404);
    r = await call('GET', `/groups/${gid}`, null, B);
    check('GET /groups/:id with 3 members', r.data.members.length === 3);
    r = await call('PUT', `/groups/${gid}`, { name: 'Apt 5F' }, B);
    check('rename by non-owner → 403', r.status === 403);
    r = await call('PUT', `/groups/${gid}`, { name: 'Apt 5F' }, A);
    check('PUT /groups/:id renames (owner)', r.data.name === 'Apt 5F');

    console.log('\nExpenses');
    r = await call('POST', `/groups/${gid}/expenses`, { description: 'Hot pot dinner', amount: 900, date: '2026-11-24', category: 'Food', paidBy: aliceId, splitAmong: [aliceId, bobId, carolId] }, A);
    check('POST expense → 201, split 300/300/300', r.status === 201 && r.data.shares.every((s) => s.amount === 300));
    const e1 = r.data.id;
    r = await call('POST', `/groups/${gid}/expenses`, { description: 'Taxi', amount: 100, date: '2026-12-01', category: 'Transport', paidBy: bobId, splitAmong: [aliceId, bobId, carolId] }, B);
    check('uneven split 100/3 adds up to 100', r.data.shares.reduce((s, x) => s + x.amount, 0) === 100);
    r = await call('POST', `/groups/${gid}/expenses`, { description: 'Bad', amount: -5, date: '2026-12-01', paidBy: aliceId, splitAmong: [aliceId] }, A);
    check('negative amount → 400', r.status === 400);
    r = await call('GET', `/groups/${gid}/expenses`, null, A);
    check('GET expenses newest first', r.data.length === 2 && r.data[0].description === 'Taxi');
    r = await call('GET', `/groups/${gid}/expenses?month=2026-11`, null, A);
    check('filter by month', r.data.length === 1);
    r = await call('GET', `/groups/${gid}/expenses?category=Transport`, null, A);
    check('filter by category', r.data.length === 1 && r.data[0].category === 'Transport');
    r = await call('GET', `/groups/${gid}/expenses?paidBy=${aliceId}`, null, A);
    check('filter by payer', r.data.length === 1);
    r = await call('GET', `/expenses/${e1}`, null, C);
    check('GET /expenses/:id', r.data.description === 'Hot pot dinner');
    r = await call('PUT', `/expenses/${e1}`, { amount: 1200 }, A);
    check('PUT expense recalculates shares', r.data.shares.every((s) => s.amount === 400));
    r = await call('GET', `/expenses/9999`, null, A);
    check('missing expense → 404 NOT_FOUND', r.status === 404 && r.error.code === 'NOT_FOUND');
    r = await call('POST', `/groups/${gid}/expenses/import`, { paidBy: aliceId, splitAmong: [aliceId, bobId], rows: [{ date: '2026-11-20', description: '7-Eleven snacks', amount: 185 }, { date: 'bad', description: 'x', amount: 1 }] }, A);
    check('import → 1 imported, 1 skipped', r.status === 201 && r.data.imported === 1 && r.data.skipped === 1);

    console.log('\nBalances and payments');
    r = await call('GET', `/groups/${gid}/balances`, null, A);
    const sum = r.data.balances.reduce((s, b) => s + b.net, 0);
    check('balances add up to 0', sum === 0);
    check('settlements suggested', r.data.settlements.length > 0);
    const owe = r.data.settlements.find((s) => s.from.id === carolId);
    r = await call('POST', `/groups/${gid}/payments`, { toUserId: owe.to.id, amount: owe.amount, date: '2026-12-02' }, C);
    check('POST payment → 201', r.status === 201);
    const pid = r.data.id;
    r = await call('GET', `/groups/${gid}/balances`, null, A);
    check("Carol's balance is 0 after paying", r.data.balances.find((b) => b.userId === carolId).net === 0);
    r = await call('GET', `/groups/${gid}/payments`, null, A);
    check('GET payments', r.data.length === 1);
    r = await call('DELETE', `/payments/${pid}`, null, A);
    check('delete payment by non-payer → 403', r.status === 403);
    r = await call('DELETE', `/payments/${pid}`, null, C);
    check('DELETE /payments/:id by payer', r.data.deleted === true);

    console.log('\nReports');
    r = await call('GET', `/groups/${gid}/report?month=2026-11`, null, A);
    check('GET report total', r.data.total === 1385 && r.data.byCategory.length === 2);
    r = await call('GET', '/groups', null, B);
    check('GET /groups shows myBalance', r.data.length === 1 && typeof r.data[0].myBalance === 'number');

    r = await call('GET', `/groups/${gid}/export`, null, A);
    check('GET /groups/:id/export (backup data)', r.status === 200 && r.data.members.length === 3 && Array.isArray(r.data.expenses) && !!r.data.exportedAt);

    console.log('\nCleanup');
    r = await call('DELETE', `/groups/${gid}/members/${carolId}`, null, A);
    check('remove member with balance → 400', r.status === 400);
    r = await call('DELETE', `/expenses/${e1}`, null, A);
    check('DELETE /expenses/:id', r.data.deleted === true);
    r = await call('DELETE', `/groups/${gid}`, null, B);
    check('delete group by non-owner → 403', r.status === 403);
    r = await call('DELETE', `/groups/${gid}`, null, A);
    check('DELETE /groups/:id (owner)', r.data.deleted === true);
    r = await call('POST', '/auth/logout', null, A);
    r = await call('GET', '/users/me', null, A);
    check('token stops working after logout', r.status === 401);
  } catch (e) {
    failed++;
    console.error(e);
  } finally {
    console.log(`\n${passed} passed, ${failed} failed\n`);
    server.close();
    for (const f of [testDb]) if (fs.existsSync(f)) fs.unlinkSync(f);
    process.exitCode = failed ? 1 : 0;
  }
}); });
