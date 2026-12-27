# SplitMate

A shared expense splitter for roommates, friends and trips.

## Project Overview

When people live together or travel together, one person often pays and the others pay back later. After a few weeks, nobody remembers who paid what, and it causes stress between friends.

SplitMate solves this. Members of a group add shared expenses, and the app works out each person's balance and the fewest payments needed to settle up.

SplitMate has three clients that all use the same server, so data stays in sync:

- **Browser client:** the main web app.
- **Electron client:** the same app on the desktop, plus local features through IPC: an action log file, bank CSV import, report export (CSV/PDF), backups and desktop notifications.
- **Android app (Kotlin):** use SplitMate on the phone, with the same data.

Full details of the functions and the API are in [docs/SPECIFICATIONS.md](docs/SPECIFICATIONS.md).

## Prerequisites & Build Tools

- **Node.js v24** (includes npm)
- **Android Studio** (for the Android app)

No other build tools are needed. Android Studio downloads the Android SDK and Gradle parts by itself the first time you open the Android project. The npm packages are installed with `npm install`:

| Package | Why |
| --- | --- |
| `express` (server) | Web server and REST API |
| `sql.js` (server) | SQLite database in pure JavaScript, saved to `splitmate.db` (no native build needed) |
| `electron` (desktop client) | Desktop client |

## Project Structure

| Folder | What it holds |
| --- | --- |
| `server_src/splitmate-server/` | Server (Node.js + Express): REST API, database, and the browser client pages |
| `electron_src/splitmate-desktop/` | Electron desktop client |
| `android_src/SplitMateAndroid/` | Android app (Android Studio project, Kotlin) |
| `docs/` | Specifications, presentation slides, screenshots |
