require('dotenv').config();

const path = require('node:path');
const express = require('express');
const { initDb, resolveDbPath } = require('./db');
const catalogRouter = require('./routes/catalog');
const authRouter = require('./routes/auth');
const favoritesRouter = require('./routes/favorites');
const cartRouter = require('./routes/cart');
const { getJwtSecret } = require('./middleware/auth');

const PORT = Number(process.env.PORT) || 3000;

initDb();

const app = express();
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
  res.status(404).json({ error: 'Ruta API nu a fost gasita.' });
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
      error: 'Datele trimise sunt prea mari. Incearca o imagine mai mica.',
    });
  }
  console.error('Eroare neasteptata la server:', err);
  res.status(500).json({ error: 'A aparut o eroare interna la server.' });
});

if (require.main === module) {
  getJwtSecret();
  app.listen(PORT, () => {
    console.log(`Server MiniMall Reduceri pornit pe http://localhost:${PORT}`);
    console.log(`Baza de date SQLite: ${resolveDbPath()}`);
  });
}

module.exports = app;