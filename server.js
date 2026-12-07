// SplitMate server: Express + SQLite
const db = require('./src/db');
const app = require('./src/app');
const { seedDemo } = require('./scripts/seed');

const PORT = process.env.PORT || 3000;

db.ready.then(() => {
  const server = app.listen(PORT, async () => {
    // First run: fill the database with demo data automatically
    const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    if (count === 0) {
      process.env.QUIET = '1';
      await seedDemo(`http://localhost:${PORT}/api`);
      delete process.env.QUIET;
      console.log('Demo data added.');
    }
    console.log(`\nSplitMate is running. Open http://localhost:${PORT} in your browser.`);
    console.log('Demo login: alice@example.com / password123   (press Ctrl+C to stop)\n');
  });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already used. Close the other server or run: set PORT=3001 && npm start`);
    else console.error(e);
    process.exit(1);
  });
});
