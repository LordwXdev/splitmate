# SplitMate

A shared expense splitter for roommates, friends and trips.

## Project Overview

When people live together or travel together, one person often pays and the others pay back later. After a few weeks, nobody remembers who paid what, and it causes stress between friends.

SplitMate solves this. Members of a group add shared expenses, and the app works out each person's balance and the fewest payments needed to settle up.

SplitMate has three clients that all use the same server, so data stays in sync:

- **Browser client:** the main web app.
- **Electron client:** the same app on the desktop, plus local features through IPC: an action log file, bank CSV import, report export (CSV/PDF), backups and desktop notifications.
- **Android app (Kotlin):** use SplitMate on the phone, with the same data.

Full details of the functions and the API are in [docs/SPECIFICATIONS.md](docs/SPECIFICATIONS.md). The presentation slides are in [docs/SplitMate-slides.pdf](docs/SplitMate-slides.pdf).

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

## How to Build & Run

### 1. Get the code

```bash
git clone https://github.com/LordwXdev/splitmate.git
cd splitmate
```

### 2. Start the server and use the browser client

```bash
cd server_src/splitmate-server
npm install
npm start
```

Open **http://127.0.0.1:3000** in a browser. Keep this terminal open while you use the clients.

On the first run, the server fills the database with demo data. You can log in with any of these accounts:

| Email | Password |
| --- | --- |
| alice@example.com | password123 |
| bob@example.com | password123 |
| carol@example.com | password123 |
| dave@example.com | password123 |

### 3. Run the Electron client

Keep the server running. Open a second terminal in the project folder:

```bash
cd electron_src/splitmate-desktop
npm install
npm start
```

The desktop app connects to the server at `http://127.0.0.1:3000`. If the server is not running, it shows a message and closes.

> **Ubuntu 24.04 or newer:** if Electron stops with "The SUID sandbox helper binary was found, but is not configured correctly", run this once in `electron_src/splitmate-desktop`, then run `npm start` again:
>
> ```bash
> sudo chown root:root node_modules/electron/dist/chrome-sandbox
> sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
> ```

Things to try in the desktop app:

- Import a bank file: use `electron_src/splitmate-desktop/samples/bank-statement-december.csv`.
- Export a monthly report as CSV or PDF.
- Open **Activity log** in the sidebar to see every action you did (saved in `splitmate-log.txt` on your computer).

### 4. Run the Android app

1. Keep the server running.
2. In Android Studio, choose **Open** and select the folder `android_src/SplitMateAndroid`.
3. Wait for the Gradle sync to finish. The first sync can take a few minutes while Android Studio downloads Gradle and the Android SDK.
4. Start an emulator and press **Run**.
5. Log in with a demo account. The server field on the login screen should be `http://10.0.2.2:3000`.

The app connects to `http://10.0.2.2:3000`, which is the emulator's address for your PC. Cleartext HTTP is allowed in the app (`usesCleartextTraffic`).

### 5. Check that the clients stay in sync

1. Log in as Alice in the browser and add an expense to "Apartment 5F".
2. In the Electron app (logged in as Alice), open the same group: the new expense is there.
3. In the Android app, log in as Alice and open the group: the new expense is there too. The Android screens refresh by themselves every 10 seconds.

### 6. Run the API tests (optional)

```bash
cd server_src/splitmate-server
npm test
```

This calls every endpoint on a separate test database, so your demo data is not changed.

## Presentation Video

[![SplitMate presentation video](docs/screenshots/balances.png)](https://youtu.be/HV_7gxxXYGQ)

Click the image to watch the video.
