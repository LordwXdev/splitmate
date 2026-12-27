// Builds the Express app (used by server.js and the scripts)
const path = require('path');
const express = require('express');
const api = require('./api');

const app = express();
app.use(express.json());

// tiny request log in the terminal (nice to show during the demo)
app.use('/api', (req, res, next) => {
  if (!process.env.QUIET) res.on('finish', () => console.log(`${req.method.padEnd(6)} ${res.statusCode} ${req.originalUrl}`));
  next();
});

app.use('/api', api);
app.use(express.static(path.join(__dirname, '..', 'public')));

module.exports = app;
