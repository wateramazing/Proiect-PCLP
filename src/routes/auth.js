const crypto = require('node:crypto');
const express = require('express');
const { getDb } = require('../db');
const {
  AUTH_COOKIE_NAME,
  TOKEN_TTL_SECONDS,
  signToken,
  revokeToken,
  extractToken,
  requireAuth,
} = require('../middleware/auth');

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SCRYPT_KEYLEN = 64;

function normalizeEmail(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().toLowerCase();
}

function normalizeUsername(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }

  let expectedBuffer;
  try {
    expectedBuffer = Buffer.from(hashHex, 'hex');
  } catch {
    return false;
  }

  if (expectedBuffer.length === 0) {
    return false;
  }

  const derivedBuffer = crypto.scryptSync(password, salt, expectedBuffer.length);
  if (derivedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(derivedBuffer, expectedBuffer);
}

function setAuthCookie(res, token) {
  const attributes = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${TOKEN_TTL_SECONDS}`,
  ];
  if (process.env.NODE_ENV === 'production') {
    attributes.push('Secure');
  }
  res.setHeader('Set-Cookie', attributes.join('; '));
}

function clearAuthCookie(res) {
  const attributes = [
    `${AUTH_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (process.env.NODE_ENV === 'production') {
    attributes.push('Secure');
  }
  res.setHeader('Set-Cookie', attributes.join('; '));
}

function formatPublicUser(row) {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    created_at: row.created_at,
  };
}

/**
 * POST /api/auth/register
 * Creeaza un cont nou, returneaza utilizatorul (fara parola/hash) si tokenul JWT.
 */
router.post('/register', (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = normalizeEmail(body.email);
    const username = normalizeUsername(body.username);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Te rugam sa introduci o adresa de email valida.' });
    }

    if (username.length < 2 || username.length > 40) {
      return res.status(400).json({
        error: 'Numele de utilizator trebuie sa aiba intre 2 si 40 de caractere.',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: 'Parola trebuie sa aiba cel putin 6 caractere.',
      });
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email);

    if (existing) {
      return res.status(409).json({ error: 'Exista deja un cont cu acest email.' });
    }

    const passwordHash = hashPassword(password);

    let insertResult;
    try {
      insertResult = db
        .prepare('INSERT INTO users (email, username, password_hash) VALUES (?, ?, ?)')
        .run(email, username, passwordHash);
    } catch (err) {
      if (err && typeof err.message === 'string' && err.message.includes('UNIQUE constraint failed')) {
        return res.status(409).json({ error: 'Exista deja un cont cu acest email.' });
      }
      throw err;
    }

    const createdUserRow = db
      .prepare('SELECT id, email, username, created_at FROM users WHERE id = ?')
      .get(insertResult.lastInsertRowid);

    const user = formatPublicUser(createdUserRow);
    const token = signToken({
      sub: user.id,
      email: user.email,
      username: user.username,
    });

    setAuthCookie(res, token);
    return res.status(201).json({ user, token });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/login
 * Autentifica utilizatorul pe baza de email si parola.
 */
router.post('/login', (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Emailul si parola sunt obligatorii.' });
    }

    const db = getDb();
    const userRow = db
      .prepare(
        'SELECT id, email, username, password_hash, created_at FROM users WHERE LOWER(email) = LOWER(?)',
      )
      .get(email);

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Email sau parola gresita.' });
    }

    const user = formatPublicUser(userRow);
    const token = signToken({
      sub: user.id,
      email: user.email,
      username: user.username,
    });

    setAuthCookie(res, token);
    return res.status(200).json({ user, token });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/logout
 * Revoca tokenul curent (daca exista) si sterge cookie-ul de autentificare.
 */
router.post('/logout', (req, res) => {
  const token = extractToken(req);
  if (token) {
    revokeToken(token);
  }

  clearAuthCookie(res);
  return res.status(200).json({ message: 'Delogare reusita.' });
});

/**
 * GET /api/auth/me
 * Returneaza datele utilizatorului autentificat, recitite din baza de date.
 */
router.get('/me', requireAuth, (req, res, next) => {
  try {
    const db = getDb();
    const userRow = db
      .prepare('SELECT id, email, username, created_at FROM users WHERE id = ?')
      .get(req.user.id);

    if (!userRow) {
      return res.status(401).json({ error: 'Trebuie sa fii autentificat.' });
    }

    return res.status(200).json({ user: formatPublicUser(userRow) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
