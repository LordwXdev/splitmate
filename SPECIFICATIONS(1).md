# SplitMate Specifications

## 1. Overview

**SplitMate** is a shared expense splitter for roommates, friends and trips.

When people live or travel together, one person often pays and the others pay back later. People forget who paid what. SplitMate keeps track of shared costs and shows who owes who.

**Objectives**

- Let users create a group and add members.
- Let members add shared expenses (what, how much, who paid, who shares it).
- Calculate each person's balance and the fewest payments needed to settle up.
- Let members record a payment when they pay someone back.
- Use one REST API so the browser, Electron and Android clients all share the same data on the server.

Amounts are whole numbers in TWD. Every expense is split equally among the people who share it.

## 2. Functional Requirements

### 2.1 Browser client

| Function | What the user can do |
| --- | --- |
| Sign up / log in / log out | Make an account with name, email and password; log in and get a token |
| Groups | Create, rename and delete a group; see all groups they belong to |
| Members | Add a member by email; remove a member (group owner only) |
| Add expense | Enter description, amount, date, category, who paid, and who shares it |
| Edit / delete expense | Fix a mistake or remove an expense |
| Expense list | See all expenses in a group, newest first; filter by month, category or payer |
| Balances | See how much each person paid, their share, and their net balance |
| Settle up | See the suggested payments and record a payment |
| Payment history | See all past payments in the group |
| Monthly summary | See total spent in a month, by category and by member |
| Profile | Change display name and password |

Categories: Food, Rent, Utilities, Transport, Groceries, Fun, Other.

### 2.2 Electron client

The Electron client connects to the server over HTTP, opens the same web client, and adds functions that use the local computer. The web page never touches files directly. It calls the main process through IPC, using `electron_src/splitmate-desktop/preload.js`, which exposes a small API (`window.splitmate`) with `contextBridge`.

| Function | Local resource used | IPC channel |
| --- | --- | --- |
| Action log file | Adds one line per user action to `splitmate-log.txt` in the app's user data folder | `log:write` |
| View / clear log | Reads or empties the log file and shows it on a Log page | `log:read`, `log:clear` |
| Import bank CSV | Opens a file picker, reads a `.csv` file and parses the rows for preview | `csv:import` |
| Export monthly report | Opens a Save dialog and writes the report as `.csv` or `.pdf` | `report:export` |
| Backup | Saves all group data as a `.json` file; also runs when the app closes | `backup:save`, `backup:auto` |
| Open backup | Opens a backup file and shows it read-only | `backup:open` |
| Desktop notification | Shows a system notification | `notify:show` |

Log line format (tab separated):

```
2026-11-25T09:10:44+08:00	user=alice@example.com	action=ADD_EXPENSE	groupId=3	amount=900
```

CSV import columns: `date,description,amount` (see `electron_src/splitmate-desktop/samples/bank-statement-december.csv`).

### 2.3 Android app

The Android app (Kotlin, in `android_src/SplitMateAndroid`) uses the same REST API. On the Android Studio emulator it connects to the server at `http://10.0.2.2:3000`. Cleartext HTTP is allowed with `android:usesCleartextTraffic="true"` and a network security config.

| Function | What the user can do |
| --- | --- |
| Log in / create account | Log in with email and password, or make a new account; the login is remembered |
| My groups | See all my groups and my balance in each one; create a new group |
| Group details | See each member's balance, the suggested payments, and the list of expenses |
| Add expense | Enter description, amount, date, category, who paid, and who shares it |
| Delete expense | Long-press an expense to delete it |
| Add member | Add a member to the group by email |
| Record payment | Tap a suggested payment that I need to make to record it |
| Log out | Log out from the menu |

**Synchronization:** all data is stored on the server, so a change made in one client shows up in the others. The Android screens also refresh themselves every 10 seconds.

## 3. API

All endpoints start with `/api`. Requests and responses use JSON (`Content-Type: application/json`). Every endpoint except register, login and health needs the header `Authorization: Bearer <token>`. Dates use `YYYY-MM-DD`. Amounts are whole numbers in TWD.

The server runs at `http://127.0.0.1:3000` (Android emulator: `http://10.0.2.2:3000`).

### 3.1 Response format

Success:

```json
{ "ok": true, "data": { } }
```

Error:

```json
{ "ok": false, "error": { "code": "NOT_FOUND", "message": "Expense 12 does not exist" } }
```

Status codes: 200 OK, 201 Created, 400 Bad Request, 401 Unauthorized, 403 Forbidden, 404 Not Found, 500 Server Error.

### 3.2 Auth and users

| Method | Path | Parameters | Function and response `data` |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | body: `name`, `email`, `password` (6+ chars) | Create an account. 201 → `{ id, name, email }` |
| POST | `/api/auth/login` | body: `email`, `password` | Log in. 200 → `{ token, user: { id, name, email } }` |
| POST | `/api/auth/logout` | none | End the session. 200 → `{ }` |
| GET | `/api/users/me` | none | Get the logged-in user. 200 → `{ id, name, email }` |
| PUT | `/api/users/me` | body: `name`?, `password`? | Update profile. 200 → `{ id, name, email }` |
| GET | `/api/health` | none | Check the server is running. 200 → `{ app: "splitmate" }` |
| GET | `/api/categories` | none | List expense categories. 200 → `[ "Food", "Rent", ... ]` |

### 3.3 Groups and members

| Method | Path | Parameters | Function and response `data` |
| --- | --- | --- | --- |
| GET | `/api/groups` | none | List my groups. 200 → `[ { id, name, ownerId, memberCount, myBalance } ]` |
| POST | `/api/groups` | body: `name` | Create a group; I become the owner. 201 → `{ id, name, ownerId, createdAt }` |
| GET | `/api/groups/:groupId` | path: `groupId` | Get one group with its members. 200 → `{ id, name, ownerId, createdAt, members: [ { id, name, email } ] }` |
| PUT | `/api/groups/:groupId` | path: `groupId`; body: `name` | Rename a group (owner only). 200 → updated group |
| DELETE | `/api/groups/:groupId` | path: `groupId` | Delete a group and its data (owner only). 200 → `{ deleted: true }` |
| POST | `/api/groups/:groupId/members` | path: `groupId`; body: `email` | Add a member by email. 201 → `{ id, name, email }` |
| DELETE | `/api/groups/:groupId/members/:userId` | path: `groupId`, `userId` | Remove a member (owner only). 200 → `{ removed: true }` |

### 3.4 Expenses

| Method | Path | Parameters | Function and response `data` |
| --- | --- | --- | --- |
| GET | `/api/groups/:groupId/expenses` | path: `groupId`; query: `month`? (YYYY-MM), `category`?, `paidBy`? | List expenses, newest first. 200 → `[ expense ]` |
| POST | `/api/groups/:groupId/expenses` | path: `groupId`; body: `description`, `amount`, `date`, `category`, `paidBy`, `splitAmong` (array of user ids) | Add an expense, split equally. 201 → `expense` |
| POST | `/api/groups/:groupId/expenses/import` | path: `groupId`; body: `paidBy`, `splitAmong`, `rows: [ { date, description, amount, category? } ]` | Add many expenses at once (Electron CSV import). 201 → `{ imported, skipped, expenses }` |
| GET | `/api/expenses/:expenseId` | path: `expenseId` | Get one expense. 200 → `expense` |
| PUT | `/api/expenses/:expenseId` | path: `expenseId`; body: any expense field | Edit an expense; shares are recalculated. 200 → `expense` |
| DELETE | `/api/expenses/:expenseId` | path: `expenseId` | Delete an expense. 200 → `{ deleted: true }` |

An `expense` object:

```json
{
  "id": 12,
  "groupId": 3,
  "description": "Hot pot dinner",
  "amount": 900,
  "date": "2026-11-24",
  "category": "Food",
  "paidBy": { "id": 1, "name": "Alice" },
  "shares": [
    { "userId": 1, "name": "Alice", "amount": 300 },
    { "userId": 2, "name": "Bob", "amount": 300 },
    { "userId": 3, "name": "Carol", "amount": 300 }
  ],
  "createdBy": 1,
  "createdAt": "2026-11-24T20:15:00+08:00"
}
```

### 3.5 Balances and payments

| Method | Path | Parameters | Function and response `data` |
| --- | --- | --- | --- |
| GET | `/api/groups/:groupId/balances` | path: `groupId` | Each member's balance and the suggested payments. 200 → see example below |
| GET | `/api/groups/:groupId/payments` | path: `groupId` | List payments, newest first. 200 → `[ { id, from: { id, name }, to: { id, name }, amount, date, createdAt } ]` |
| POST | `/api/groups/:groupId/payments` | path: `groupId`; body: `toUserId`, `amount`, `date` | Record that I paid someone back. 201 → the new payment |
| DELETE | `/api/payments/:paymentId` | path: `paymentId` | Delete a payment (only the payer). 200 → `{ deleted: true }` |

Example `balances` response `data`:

```json
{
  "balances": [
    { "userId": 1, "name": "Alice", "paid": 900, "share": 400, "net": 500 },
    { "userId": 2, "name": "Bob", "paid": 300, "share": 400, "net": -100 },
    { "userId": 3, "name": "Carol", "paid": 0, "share": 400, "net": -400 }
  ],
  "settlements": [
    { "from": { "id": 3, "name": "Carol" }, "to": { "id": 1, "name": "Alice" }, "amount": 400 },
    { "from": { "id": 2, "name": "Bob" }, "to": { "id": 1, "name": "Alice" }, "amount": 100 }
  ]
}
```

### 3.6 Reports and backup

| Method | Path | Parameters | Function and response `data` |
| --- | --- | --- | --- |
| GET | `/api/groups/:groupId/report` | path: `groupId`; query: `month` (YYYY-MM) | Monthly summary. 200 → `{ month, total, byCategory: [ { category, total } ], byMember: [ { userId, name, paid, share } ], expenses }` |
| GET | `/api/groups/:groupId/export` | path: `groupId` | All group data (Electron backup). 200 → `{ group, members, expenses, payments, exportedAt }` |
