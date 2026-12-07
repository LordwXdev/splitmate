// Database: SQLite through sql.js (pure JavaScript, nothing to compile,
// works on Windows, macOS and Linux). The data is saved to splitmate.db.
// This file gives a small prepare().get/all/run API so the rest of the code stays simple.
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'splitmate.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS groups_ (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  group_id INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount INTEGER NOT NULL,
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  paid_by INTEGER NOT NULL REFERENCES users(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shares (
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL,
  PRIMARY KEY (expense_id, user_id)
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  from_user INTEGER NOT NULL REFERENCES users(id),
  to_user INTEGER NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

let raw = null;        // the sql.js database
let inTx = 0;          // are we inside a transaction?

function save() {
  if (inTx) return;
  fs.writeFileSync(DB_FILE, Buffer.from(raw.export()));
}

// Open (or create) the database. Must finish before the server takes requests.
const ready = initSqlJs().then((SQL) => {
  raw = fs.existsSync(DB_FILE) ? new SQL.Database(fs.readFileSync(DB_FILE)) : new SQL.Database();
  raw.run('PRAGMA foreign_keys = ON');
  raw.exec(SCHEMA);
  save();
});

function prepare(sql) {
  const runQuery = (args, mode) => {
    const stmt = raw.prepare(sql);
    try {
      stmt.bind(args.map((a) => (a === undefined ? null : a)));
      if (mode === 'get') return stmt.step() ? stmt.getAsObject() : undefined;
      if (mode === 'all') { const rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); return rows; }
      stmt.step();
    } finally { stmt.free(); }
  };
  return {
    get: (...args) => runQuery(args, 'get'),
    all: (...args) => runQuery(args, 'all'),
    run: (...args) => {
      runQuery(args, 'run');
      const changes = raw.getRowsModified();
      const lastInsertRowid = raw.exec('SELECT last_insert_rowid()')[0].values[0][0];
      save();
      return { changes, lastInsertRowid };
    },
  };
}

// db.transaction(fn) returns a function that runs fn inside BEGIN/COMMIT
function transaction(fn) {
  return (...args) => {
    raw.run('BEGIN');
    inTx++;
    try {
      const result = fn(...args);
      inTx--;
      raw.run('COMMIT');
      save();
      return result;
    } catch (e) {
      inTx--;
      raw.run('ROLLBACK');
      throw e;
    }
  };
}

module.exports = { ready, prepare, transaction, DB_FILE };
