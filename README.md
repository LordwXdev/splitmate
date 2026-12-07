# SplitMate

A shared expense splitter for roommates, friends and trips.
Term project by group NDHUSurvivors.

SplitMate keeps track of shared costs, shows each person's balance, and finds the fewest payments needed to settle up.
There is one REST API (Node.js + Express + SQLite) and two clients that use it: the **browser** client and the **Electron desktop** app.

## How to run

You need Node.js 18 or newer (https://nodejs.org).

**Windows**

- Browser version: double-click `start.bat`, then use http://localhost:3000
- Desktop version: double-click `start-desktop.bat`

The first time, these install the packages (about a minute, Electron is around 100 MB).

**Any system, from a terminal in this folder**

```bash
npm install
npm start          # browser version: open http://localhost:3000
npm run desktop    # desktop version (Electron)
```

The desktop app uses the server if it is already running. If not, it starts the server by itself.
On the first start, demo data is added. Demo accounts (password `password123`):
alice@example.com, bob@example.com, carol@example.com, dave@example.com.
The login page has buttons that fill these in.

Other commands:

- `npm test` checks every API endpoint (39 checks, uses a separate test database)
- `npm run seed` resets the demo data

## What is done, by section of the spec

### 2. Browser client

| Function | Where in the app |
| --- | --- |
| Sign up, log in, log out | Login page, "Log out" at the bottom of the sidebar |
| Groups: create, rename, delete, list with my balance | "New" in the sidebar. Rename and delete are in a group's Members tab (owner only) |
| Members: invite by email, remove (owner only, balance must be 0) | Members tab |
| Add expense (description, amount, date, category, who paid, who shares) | "Add expense" button |
| Edit or delete an expense | Click any expense row |
| Expense list, newest first, filter by month, category or payer | Expenses tab |
| Balances: paid, share and net for each person | Balances tab |
| Settle up: suggested payments, record a payment | Balances tab ("I paid this", "Record a payment") |
| Payment history | Payments tab (you can delete your own payments) |
| Monthly summary by category and by member | Monthly summary tab |
| Profile: change name and password | Profile |

### 3. Electron client

The desktop app has every browser function, plus the items below. The web page never touches files.
It calls the main process through IPC, using `desktop/preload.js`, which exposes a small API with `contextBridge`
(`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).

| Function | IPC channel | In the app |
| --- | --- | --- |
| Action log file `splitmate-log.txt` in the user data folder | `log:write` | Automatic on every action and every API error |
| View and clear the log | `log:read`, `log:clear` | Sidebar, "Activity log" |
| Import a bank CSV with a native file picker, preview, pick rows | `csv:import` | Group page, "Import CSV" (try `samples/bank-statement-december.csv`) |
| Export monthly report as .csv, or .pdf with `webContents.printToPDF` | `report:export` | Group page, "Export report" |
| Backup of all groups to a .json file in a folder you pick, and automatically when the app closes | `backup:save` | Sidebar, "Backups" |
| Open a backup file read-only (works without internet) | `backup:open` | Sidebar, "Backups", "Open backup file" |
| Desktop notification when someone adds an expense, or when you owe more than a set amount | `notify:show` | Set the amount in Profile |

Log line format (tab separated), as in the spec:

```
2026-11-25T09:10:44+08:00	user=alice@example.com	action=ADD_EXPENSE	groupId=3	amount=900
```

Logged actions: LOGIN, LOGOUT, CREATE_GROUP, DELETE_GROUP, ADD_MEMBER, ADD_EXPENSE, EDIT_EXPENSE, DELETE_EXPENSE,
IMPORT_CSV, EXPORT_REPORT, BACKUP, RECORD_PAYMENT and every API error (API_ERROR). Also RENAME_GROUP, REMOVE_MEMBER, DELETE_PAYMENT and UPDATE_PROFILE.

CSV import format: `date,description,amount` with an optional `category` column. A header row is optional.
Dates like `2026/12/04` are accepted, and bank debits like `-642` become 642.

### 4. Android

Ideas only, as in the spec. The Android app would use the same REST API, so the server needs no changes.

### 6. REST API

Every endpoint in sections 6.2 to 6.6 is built, with the `{ ok, data }` and `{ ok, error: { code, message } }` format
and the status codes 200, 201, 400, 401, 403, 404 and 500. Amounts are whole TWD, dates are YYYY-MM-DD.
Two small extras: `GET /api/health` (the desktop app uses it to see if a server is running) and `GET /api/categories`.

## Demo plan (about 8 minutes)

1. `npm test`: every endpoint passes.
2. `npm start`, open http://localhost:3000, log in as **Alice**. Overview shows what others owe her and what she owes.
3. Open **Apartment 5F**. Filter the expenses (for example "Paid by Bob").
4. **Add expense**: "Bubble tea", 195, split by all three. Click it to edit the amount and watch the shares change. Delete it.
5. **Balances**: the bars show who is above and below zero. Settle up lists the fewest payments.
6. Log out, log in as **Bob**, click **I paid this**. His balance goes to 0 and the payment appears in Payments.
7. **Monthly summary**: use the arrows to go to November 2026.
8. **Members**: invite dave@example.com. Try removing someone who still owes money: the server refuses.
9. Close the browser and run `npm run desktop`. Log in as Alice.
10. **Import CSV** with `samples/bank-statement-december.csv`. One bad row is skipped, untick a row, import.
11. **Export report** for November as PDF, then as CSV. Open the files.
12. **Backups**: back up now, then open the file to see the read-only view.
13. **Profile**: send a test notification. In the browser, log in as Bob and add an expense: Alice's desktop app shows a notification within 15 seconds.
14. **Activity log**: every action above is in the file. Close the app, and an automatic backup is saved.

## Project layout

```
server.js               starts the server (npm start)
src/start.js            shared server start (used by server.js and the desktop app)
src/app.js              Express app: static files and /api
src/api.js              all REST endpoints, balances and settle-up logic
src/db.js               SQLite tables (sql.js, pure JavaScript, nothing to compile)
public/                 web client: index.html, app.js, style.css, fonts
desktop/main.js         Electron main process: IPC handlers, dialogs, PDF, backups, notifications
desktop/preload.js      the safe API the page can use (window.splitmate)
scripts/seed.js         demo data
scripts/api-test.js     endpoint checks
samples/                example bank CSV for the import
```

## How the math works

- Every expense is split equally. Leftover dollars go to the first people, so 100 split 3 ways is 34, 33, 33.
- Balance = paid − share + payments sent − payments received. All balances add up to 0.
- Settle up: the person who owes the most pays the person owed the most, then repeat. This gives the fewest payments in normal cases.

## Fonts

Bricolage Grotesque and Golos Text, both under the SIL Open Font License, are included in `public/fonts`.
