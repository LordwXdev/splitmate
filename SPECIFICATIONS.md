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

