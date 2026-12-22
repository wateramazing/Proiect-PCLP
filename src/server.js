require('dotenv').config();

const express = require('express');
const { initDb, resolveDbPath } = require('./db');

const PORT = Number(process.env.PORT) || 3000;

initDb();

const app = express();
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server MiniMall Reduceri pornit pe http://localhost:${PORT}`);
    console.log(`Baza de date SQLite: ${resolveDbPath()}`);
  });
}

module.exports = app;
