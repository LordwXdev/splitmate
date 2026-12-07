// Starts the SplitMate server. Used by server.js (browser) and desktop/main.js (Electron).
const db = require('./db');
const app = require('./app');
const { seedDemo } = require('../scripts/seed');

function startServer(port) {
  return db.ready.then(() => new Promise((resolve, reject) => {
    const server = app.listen(port, async () => {
      // First run: fill the database with demo data automatically
      if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) {
        const quiet = process.env.QUIET;
        process.env.QUIET = '1';
        await seedDemo(`http://localhost:${port}/api`);
        if (quiet === undefined) delete process.env.QUIET;
        console.log('Demo data added.');
      }
      resolve(server);
    });
    server.on('error', reject);
  }));
}

module.exports = { startServer };
