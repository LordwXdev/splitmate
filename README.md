# SplitMate

Split shared costs with roommates, friends and travel buddies, and settle up with the fewest payments.

SplitMate keeps a shared list of who paid for what, works out where everyone stands, and tells you exactly who should pay whom to make everyone even. It runs in the browser and as a desktop app, with both using the same server.

![Balances in a group](docs/screenshots/balances.png)

## Features

**Groups and expenses**
- Create a group for a flat, a trip or a dinner, and invite people by email
- Add expenses with a description, amount, date, category, who paid and who shares it
- Costs are split equally, and leftover dollars are handled so totals always match
- Filter expenses by month, category or who paid

**Balances and settling up**
- See what each person paid, their share, and whether they owe or are owed
- Get the shortest list of payments that makes everyone even
- Record payments with one click and keep a full payment history
- Monthly summary by category and by person

**Desktop app (Electron)**
- Import a bank statement CSV, preview it, and choose which rows to add
- Export a monthly report as PDF or CSV
- Back up every group to a JSON file, plus an automatic backup when the app closes
- Open old backups in a read-only view, even offline
- Desktop notifications when someone adds an expense or your debt passes a limit you set
- An activity log file of everything you do

| Expenses | Monthly summary |
| --- | --- |
| ![Expenses](docs/screenshots/expenses.png) | ![Monthly summary](docs/screenshots/summary.png) |

| Desktop: CSV import | Desktop: activity log |
| --- | --- |
| ![CSV import](docs/screenshots/desktop-import.png) | ![Activity log](docs/screenshots/desktop-log.png) |

## Getting started

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/LordwXdev/splitmate.git
cd splitmate
npm install
```

**Run in the browser**

```bash
npm start
```

Then open http://localhost:3000.

**Run the desktop app**

```bash
npm run desktop
```

The desktop app uses the server if one is already running. If not, it starts one by itself.
On Ubuntu, if the window does not open because of a sandbox error, run `npm run desktop -- --no-sandbox`.

On Windows you can also double-click `start.bat` (browser) or `start-desktop.bat` (desktop).

**Demo accounts**

The first start fills the database with sample groups. Log in with any of these, password `password123`:

`alice@example.com`, `bob@example.com`, `carol@example.com`, `dave@example.com`

To reset the sample data, run `npm run seed`.

## How it works

```
Browser  ──┐
           ├──>  REST API (Node.js + Express)  ──>  SQLite
Desktop  ──┘
   │
   ├─ renderer: the same web client as the browser
   ├─ preload.js: a small, safe API for the page
   └─ main.js: files, dialogs, PDF, backups, notifications
```

There is one REST API, and both clients talk to it. The desktop app loads the same web client and adds features that need the computer. The page never touches files directly. It asks the Electron main process through IPC, and `preload.js` only exposes a short list of functions (`contextIsolation` on, `nodeIntegration` off, `sandbox` on).

**The math**
- Every expense is split equally. If it does not divide evenly, the extra dollars go to the first people, so 100 split three ways is 34, 33, 33.
- A person's balance is what they paid, minus their share, plus payments they sent, minus payments they received. All balances add up to zero.
- To settle up, the person who owes the most pays the person owed the most, and this repeats until everyone is even.

## Tech stack

| Part | Built with |
| --- | --- |
| Server | Node.js, Express |
| Database | SQLite through sql.js (pure JavaScript, nothing to compile) |
| Web client | Plain HTML, CSS and JavaScript, no framework |
| Desktop | Electron |
| Auth | Token sessions, passwords hashed with scrypt and a random salt |

## API

All endpoints start with `/api`, use JSON, and need an `Authorization: Bearer <token>` header except register and login.
Responses look like `{ "ok": true, "data": ... }` or `{ "ok": false, "error": { "code": "...", "message": "..." } }`.
Amounts are whole numbers in TWD, and dates use `YYYY-MM-DD`.

| Method | Endpoint | What it does |
| --- | --- | --- |
| POST | `/auth/register` | Create an account |
| POST | `/auth/login` | Log in and get a token |
| POST | `/auth/logout` | End the session |
| GET, PUT | `/users/me` | Read or update your profile |
| GET, POST | `/groups` | List your groups, or create one |
| GET, PUT, DELETE | `/groups/:groupId` | Read, rename or delete a group |
| POST | `/groups/:groupId/members` | Add a member by email |
| DELETE | `/groups/:groupId/members/:userId` | Remove a member with a zero balance |
| GET, POST | `/groups/:groupId/expenses` | List (with `month`, `category`, `paidBy` filters) or add expenses |
| POST | `/groups/:groupId/expenses/import` | Add many expenses at once |
| GET, PUT, DELETE | `/expenses/:expenseId` | Read, edit or delete an expense |
| GET | `/groups/:groupId/balances` | Balances and suggested payments |
| GET, POST | `/groups/:groupId/payments` | Payment history, or record a payment |
| DELETE | `/payments/:paymentId` | Delete a payment you made |
| GET | `/groups/:groupId/report?month=YYYY-MM` | Monthly summary |
| GET | `/groups/:groupId/export` | All data for one group (used for backups) |

## Tests

```bash
npm test
```

This runs 39 checks against every endpoint, including error cases like a wrong password, a missing token, or a non-owner trying to delete a group. It uses its own temporary database, so your data is not touched.

## Project structure

```
server.js            start the server
src/                 Express app, REST API, database
public/              web client (HTML, CSS, JavaScript, fonts)
desktop/             Electron main process and preload bridge
scripts/             sample data and API tests
samples/             example bank CSV for the import feature
docs/screenshots/    images used in this README
```

## Roadmap

- Android app using the same REST API
- Uneven splits (by percentage or exact amounts)
- Multiple currencies
- Receipt photos on expenses

## Background

SplitMate started as the term project for our university Web Programming course, where the brief was to build one REST API with a browser client and an Electron desktop client. We built it as a group as if it were a real product, and kept going from there..

## Credits

Fonts: [Bricolage Grotesque](https://fonts.google.com/specimen/Bricolage+Grotesque) and [Golos Text](https://fonts.google.com/specimen/Golos+Text), both under the SIL Open Font License.
