# SplitMate: progress demo

Group NDHUSurvivors · Term project progress check

SplitMate keeps track of shared costs for roommates, friends and trips, and shows who owes who.
This build has the **server (REST API)** and the **browser client** working. Electron and Android come next.

## How to run

1. Install Node.js (version 18 or newer) from https://nodejs.org if you don't have it.
2. Unzip the folder.
3. **Windows:** double-click `start.bat`. It installs the packages the first time, starts the server and opens the browser.
   **Mac / Linux, or by hand:** open a terminal in the folder and run:

```bash
npm install
npm start
```

4. Open **http://localhost:3000** (do not open index.html directly).

The first start adds demo data by itself. Demo accounts (password `password123`):
alice@example.com, bob@example.com, carol@example.com, dave@example.com.
The login page has buttons that fill these in for you.

- Reset the demo data: `npm run seed`
- Check every API endpoint (38 checks, uses a separate test database): `npm test`
- Stop the server: press Ctrl+C in the terminal

## Progress

| Part | Status |
| --- | --- |
| REST API (all endpoints in section 6 of the spec) | Done |
| Common `{ ok, data }` / `{ ok, error }` format and status codes 200/201/400/401/403/404/500 | Done |
| SQLite database | Done |
| Browser: sign up, log in, log out | Done |
| Browser: groups (create, rename, delete, list with my balance) | Done |
| Browser: members (invite by email, owner removes member only if balance is 0) | Done |
| Browser: add, edit, delete expense, split equally | Done |
| Browser: expense list with filters (month, category, payer) | Done |
| Browser: balances and settle up (fewest payments) | Done |
| Browser: record payment, payment history, delete own payment | Done |
| Browser: monthly summary (by category, by member) | Done |
| Browser: profile (change name and password) | Done |
| Bulk import endpoint for CSV (`/expenses/import`) | Done (server side) |
| Electron client (log file, CSV import, export, backup, notifications) | Next |
| Android app | Later |

## Suggested demo (about 5 minutes)

1. Run `npm test` in the terminal to show every endpoint working.
2. Run `npm start`, log in as **Alice**. The groups page shows her balance in each group.
3. Open **Apartment 5F**. Show the expense list and use the filters (for example Category = Rent).
4. Click **+ Add expense**: "Bubble tea", 195, split by all 3. It shows up at the top.
5. Edit it (change the amount) and show the shares change. Then delete it.
6. Open **Balances & settle up**: who paid, each share, net, and the suggested payments.
7. Log out, log in as **Bob**, open the group and click **Mark as paid** on his settlement.
   His balance goes to 0 and the payment appears in **Payments**.
8. **Monthly summary**: pick November 2026 to see the totals by category and member.
9. **Members**: invite dave@example.com. Try removing someone who still owes money: the server refuses.
10. Watch the terminal while clicking: every API call is logged with its method and status code.

## Project layout

```
server.js            starts the server
src/app.js           Express app (static files + /api)
src/api.js           all REST endpoints, balance and settle-up logic
src/db.js            SQLite tables (sql.js, pure JavaScript, nothing to compile)
public/              browser client (index.html, app.js, style.css)
scripts/seed.js      demo data
scripts/api-test.js  endpoint checks
```

## How the math works

- Every expense is split equally. If it does not divide evenly, the leftover dollars go to the first people (so 100 / 3 = 34, 33, 33).
- Net balance = paid − share + payments sent − payments received. All nets add up to 0.
- Settle up: take the person who owes the most and the person owed the most, make one payment between them, repeat.
