require('dotenv').config();

const path = require('node:path');
const express = require('express');
const { initDb, resolveDbPath } = require('./db');
const catalogRouter = require('./routes/catalog');
const authRouter = require('./routes/auth');
const favoritesRouter = require('./routes/favorites');
const cartRouter = require('./routes/cart');
const { getJwtSecret } = require('./middleware/auth');
const { assertMailConfig } = require('./mail');

const PORT = Number(process.env.PORT) || 3000;

initDb();

const app = express();
// In productie, serverul sta in spatele unui proxy: fara asta, toti vizitatorii ar avea acelasi IP.
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use('/api/favorites', favoritesRouter);
app.use('/api/cart', cartRouter);
app.use('/api', catalogRouter);

// 404 pentru rute /api/* inexistente
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Ruta API nu a fost găsită.' });
});

// Fisiere statice pentru frontend (public/)
app.use(express.static(path.join(__dirname, '..', 'public')));

// Middleware simplu de tratare a erorilor
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Corpul cererii JSON este invalid.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'Datele trimise sunt prea mari. Încearcă o imagine mai mică.',
    });
  }
  console.error('Eroare neasteptata la server:', err);
  res.status(500).json({ error: 'A apărut o eroare internă la server.' });
});

if (require.main === module) {
  getJwtSecret();
  assertMailConfig();
  app.listen(PORT, () => {
    console.log(`Server MiniMall Reduceri pornit pe http://localhost:${PORT}`);
    console.log(`Baza de date SQLite: ${resolveDbPath()}`);
  });
}

module.exports = app;