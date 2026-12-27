// SplitMate server: Express + SQLite. Run: npm start
const { startServer } = require('./src/start');

const PORT = process.env.PORT || 3000;

startServer(PORT).then(() => {
  console.log(`\nSplitMate is running. Open http://localhost:${PORT} in your browser.`);
  console.log('Demo login: alice@example.com / password123   (press Ctrl+C to stop)\n');
}).catch((e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use. Close the other SplitMate window, or run with another port (set PORT=3001).`);
  else console.error(e);
  process.exit(1);
});
