// Demo data, added through the real API.
// Run: npm run seed   (this deletes the old data first)
const fs = require('fs');
const path = require('path');

async function seedDemo(base) {
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!json.ok) throw new Error(`${method} ${url}: ${json.error.message}`);
    return json.data;
  };

  const people = [
    ['Alice', 'alice@example.com'], ['Bob', 'bob@example.com'],
    ['Carol', 'carol@example.com'], ['Dave', 'dave@example.com'],
  ];
  const u = {};
  for (const [name, email] of people) {
    const user = await call('POST', '/auth/register', { name, email, password: 'password123' });
    const { token } = await call('POST', '/auth/login', { email, password: 'password123' });
    u[name] = { ...user, token };
  }
  const A = u.Alice.token;

  // Group 1: apartment
  const apt = await call('POST', '/groups', { name: 'Apartment 5F' }, A);
  for (const n of ['Bob', 'Carol']) await call('POST', `/groups/${apt.id}/members`, { email: u[n].email }, A);
  const all3 = [u.Alice.id, u.Bob.id, u.Carol.id];
  const aptExpenses = [
    ['November rent', 18000, '2026-11-01', 'Rent', 'Alice', all3],
    ['Electricity bill', 1260, '2026-11-08', 'Utilities', 'Bob', all3],
    ['Hot pot dinner', 900, '2026-11-24', 'Food', 'Alice', all3],
    ['Costco groceries', 2340, '2026-11-16', 'Groceries', 'Carol', all3],
    ['Internet (Chunghwa)', 799, '2026-11-20', 'Utilities', 'Bob', all3],
    ['December rent', 18000, '2026-12-01', 'Rent', 'Alice', all3],
    ['7-Eleven snacks', 185, '2026-12-02', 'Food', 'Carol', [u.Bob.id, u.Carol.id]],
    ['Toilet paper & soap', 420, '2026-12-03', 'Groceries', 'Bob', all3],
  ];
  for (const [description, amount, date, category, payer, split] of aptExpenses) {
    await call('POST', `/groups/${apt.id}/expenses`, { description, amount, date, category, paidBy: u[payer].id, splitAmong: split }, A);
  }
  await call('POST', `/groups/${apt.id}/payments`, { toUserId: u.Alice.id, amount: 5000, date: '2026-11-10' }, u.Bob.token);
  await call('POST', `/groups/${apt.id}/payments`, { toUserId: u.Alice.id, amount: 6000, date: '2026-11-12' }, u.Carol.token);

  // Group 2: trip
  const trip = await call('POST', '/groups', { name: 'Tainan Trip' }, A);
  for (const n of ['Bob', 'Dave']) await call('POST', `/groups/${trip.id}/members`, { email: u[n].email }, A);
  const t3 = [u.Alice.id, u.Bob.id, u.Dave.id];
  const tripExpenses = [
    ['HSR tickets', 4050, '2026-11-28', 'Transport', 'Dave', t3],
    ['Hostel 2 nights', 5400, '2026-11-28', 'Rent', 'Alice', t3],
    ['Beef soup breakfast', 480, '2026-11-29', 'Food', 'Bob', t3],
    ['Scooter rental', 900, '2026-11-29', 'Transport', 'Dave', t3],
    ['Anping fort tickets', 210, '2026-11-29', 'Fun', 'Alice', t3],
    ['Night market', 1120, '2026-11-29', 'Food', 'Bob', t3],
  ];
  for (const [description, amount, date, category, payer, split] of tripExpenses) {
    await call('POST', `/groups/${trip.id}/expenses`, { description, amount, date, category, paidBy: u[payer].id, splitAmong: split }, A);
  }
}

module.exports = { seedDemo };

// When run directly (npm run seed): wipe the database and add the demo data
if (require.main === module) {
  const dbFile = path.join(__dirname, '..', 'splitmate.db');
  if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
  process.env.QUIET = '1';
  const db = require('../src/db');
  const app = require('../src/app');
  db.ready.then(() => {
    const server = app.listen(0, async () => {
      try {
        await seedDemo(`http://localhost:${server.address().port}/api`);
        console.log('Demo data ready. Log in with alice@example.com, bob@example.com, carol@example.com or dave@example.com (password: password123)');
      } catch (e) {
        console.error('Seed failed:', e.message);
        process.exitCode = 1;
      } finally {
        server.close();
      }
    });
  });
}
