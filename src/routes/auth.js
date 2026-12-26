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
const AVATAR_DATA_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_LENGTH = 350000;
const SCRYPT_KEYLEN = 64;

const FAIL_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_ACCOUNT = 5;
const MAX_FAILS_PER_IP = 30;
// shortcut: tinut in memorie, se pierde la restart; muta-l in baza daca serverul ruleaza in mai multe procese
const failedAttempts = new Map(); // cheie -> { count, resetAt }

function attemptKeys(req, account) {
  return [[`${req.ip}|${account}`, MAX_FAILS_PER_ACCOUNT], [req.ip, MAX_FAILS_PER_IP]];
}

function isBlocked(req, account) {
  return attemptKeys(req, account).some(([key, max]) => {
    const entry = failedAttempts.get(key);
    return entry && entry.resetAt > Date.now() && entry.count >= max;
  });
}

function recordFailure(req, account) {
  const now = Date.now();
  for (const [key, entry] of failedAttempts) {
    if (entry.resetAt <= now) failedAttempts.delete(key);
  }
  for (const [key] of attemptKeys(req, account)) {
    const entry = failedAttempts.get(key) || { count: 0, resetAt: now + FAIL_WINDOW_MS };
    entry.count += 1;
    failedAttempts.set(key, entry);
  }
}

function sendBlocked(res) {
  res.setHeader('Retry-After', String(FAIL_WINDOW_MS / 1000));
  return res.status(429).json({ error: 'Prea multe încercări greșite. Încearcă din nou peste 15 minute.' });
}

function normalizeEmail(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().toLowerCase();
}

function normalizeName(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().replace(/\s+/g, ' ');
}

function parseAvatarData(raw) {
  if (raw === null || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Formatul pozei de profil este invalid.' };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  if (trimmed.length > MAX_AVATAR_DATA_LENGTH) {
    return { ok: false, error: 'Poza de profil este prea mare. Alege o imagine mai mică.' };
  }
  if (!AVATAR_DATA_REGEX.test(trimmed)) {
    return { ok: false, error: 'Poza de profil trebuie să fie JPG, PNG sau WebP.' };
  }
  return { ok: true, value: trimmed };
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

function issueToken(res, user, version) {
  const token = signToken({ sub: user.id, email: user.email, username: user.username, ver: version });
  setAuthCookie(res, token);
  return token;
}

function formatPublicUser(row) {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    first_name: typeof row.first_name === 'string' ? row.first_name.trim() : '',
    last_name: typeof row.last_name === 'string' ? row.last_name.trim() : '',
    avatar_data: row.avatar_data || null,
    created_at: row.created_at,
  };
}

/**
 * POST /api/auth/register
 * Creeaza un cont nou cu prenume, nume, email, parola si optional poza de profil.
 */
router.post('/register', (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    let firstName = normalizeName(body.firstName ?? body.first_name);
    let lastName = normalizeName(body.lastName ?? body.last_name);
    const legacyUsername = normalizeName(body.username);

    let finalUsername = '';
    if (firstName || lastName) {
      if (firstName.length < 2 || firstName.length > 40) {
        return res.status(400).json({
          error: 'Prenumele trebuie să aibă între 2 și 40 de caractere.',
        });
      }
      if (lastName.length < 2 || lastName.length > 40) {
        return res.status(400).json({
          error: 'Numele trebuie să aibă între 2 și 40 de caractere.',
        });
      }
      finalUsername = `${firstName} ${lastName}`;
    } else if (legacyUsername.length >= 2 && legacyUsername.length <= 40) {
      finalUsername = legacyUsername;
    } else {
      return res.status(400).json({
        error: 'Te rugăm să introduci prenumele și numele.',
      });
    }

    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Te rugăm să introduci o adresă de email validă.' });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: 'Parola trebuie să aibă cel puțin 6 caractere.',
      });
    }

    let avatarData = null;
    if (Object.prototype.hasOwnProperty.call(body, 'avatarData')) {
      const parsedAvatar = parseAvatarData(body.avatarData);
      if (!parsedAvatar.ok) {
        return res.status(400).json({ error: parsedAvatar.error });
      }
      avatarData = parsedAvatar.value;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email);

    if (existing) {
      return res.status(409).json({ error: 'Există deja un cont cu acest email.' });
    }

    const passwordHash = hashPassword(password);

    let insertResult;
    try {
      insertResult = db
        .prepare(
          'INSERT INTO users (email, username, first_name, last_name, avatar_data, password_hash) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(email, finalUsername, firstName || null, lastName || null, avatarData, passwordHash);
    } catch (err) {
      if (err && typeof err.message === 'string' && err.message.includes('UNIQUE constraint failed')) {
        return res.status(409).json({ error: 'Există deja un cont cu acest email.' });
      }
      throw err;
    }

    const createdUserRow = db
      .prepare(
        'SELECT id, email, username, first_name, last_name, avatar_data, created_at FROM users WHERE id = ?',
      )
      .get(insertResult.lastInsertRowid);

    const user = formatPublicUser(createdUserRow);
    const token = issueToken(res, user, 0);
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
      return res.status(400).json({ error: 'Emailul și parola sunt obligatorii.' });
    }

    if (isBlocked(req, email)) return sendBlocked(res);

    const db = getDb();
    const userRow = db
      .prepare(
        'SELECT id, email, username, first_name, last_name, avatar_data, password_hash, token_version, created_at FROM users WHERE LOWER(email) = LOWER(?)',
      )
      .get(email);

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      recordFailure(req, email);
      return res.status(401).json({ error: 'Email sau parola greșită.' });
    }
    failedAttempts.delete(attemptKeys(req, email)[0][0]);

    const user = formatPublicUser(userRow);
    const token = issueToken(res, user, userRow.token_version);
    return res.status(200).json({ user, token });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/auth/profile
 * Actualizeaza prenumele, numele si optional poza de profil a utilizatorului logat.
 */
router.patch('/profile', requireAuth, (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const firstName = normalizeName(body.firstName ?? body.first_name);
    const lastName = normalizeName(body.lastName ?? body.last_name);

    if (firstName.length < 2 || firstName.length > 40) {
      return res.status(400).json({
        error: 'Prenumele trebuie să aibă între 2 și 40 de caractere.',
      });
    }

    if (lastName.length < 2 || lastName.length > 40) {
      return res.status(400).json({
        error: 'Numele trebuie să aibă între 2 și 40 de caractere.',
      });
    }

    const db = getDb();
    const currentRow = db
      .prepare('SELECT id, avatar_data FROM users WHERE id = ?')
      .get(req.user.id);

    if (!currentRow) {
      return res.status(401).json({ error: 'Trebuie să fii autentificat.' });
    }

    const hasAvatarField = Object.prototype.hasOwnProperty.call(body, 'avatarData');
    let nextAvatar = currentRow.avatar_data || null;
    if (hasAvatarField) {
      const parsedAvatar = parseAvatarData(body.avatarData);
      if (!parsedAvatar.ok) {
        return res.status(400).json({ error: parsedAvatar.error });
      }
      nextAvatar = parsedAvatar.value;
    }

    const fullName = `${firstName} ${lastName}`;
    db.prepare(
      'UPDATE users SET first_name = ?, last_name = ?, username = ?, avatar_data = ? WHERE id = ?',
    ).run(firstName, lastName, fullName, nextAvatar, req.user.id);

    const updatedRow = db
      .prepare(
        'SELECT id, email, username, first_name, last_name, avatar_data, created_at FROM users WHERE id = ?',
      )
      .get(req.user.id);

    return res.status(200).json({ user: formatPublicUser(updatedRow) });
  } catch (err) {
    return next(err);
  }
});

// Cere din nou parola pentru actiunile sensibile. Trimite raspunsul si intoarce null daca nu e corecta.
function confirmPassword(req, res, password) {
  const account = `user:${req.user.id}`;
  if (isBlocked(req, account)) {
    sendBlocked(res);
    return null;
  }
  const row = getDb().prepare('SELECT id, email, username, password_hash, token_version FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(password, row.password_hash)) {
    recordFailure(req, account);
    // 403, nu 401: sesiunea e valida, doar parola introdusa e gresita
    res.status(403).json({ error: 'Parola actuală este greșită.' });
    return null;
  }
  failedAttempts.delete(attemptKeys(req, account)[0][0]);
  return row;
}

/**
 * PATCH /api/auth/password
 * Schimba parola si inchide celelalte sesiuni.
 */
router.patch('/password', requireAuth, (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'Parola nouă trebuie să aibă cel puțin 6 caractere.' });
    }
    const user = confirmPassword(req, res, currentPassword);
    if (!user) return undefined;

    getDb()
      .prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?')
      .run(hashPassword(newPassword), user.id);
    issueToken(res, user, user.token_version + 1);
    return res.json({ message: 'Parola a fost schimbată.' });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/auth/account
 * Sterge definitiv contul, cu favoritele si cosul lui (cascada).
 */
router.delete('/account', requireAuth, (req, res, next) => {
  try {
    const user = confirmPassword(req, res, req.body?.password);
    if (!user) return undefined;

    getDb().prepare('DELETE FROM users WHERE id = ?').run(user.id);
    clearAuthCookie(res);
    return res.json({ message: 'Contul a fost șters.' });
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
  return res.status(200).json({ message: 'Delogare reușită.' });
});

/**
 * GET /api/auth/me
 * Returneaza datele utilizatorului autentificat, recitite din baza de date.
 */
router.get('/me', requireAuth, (req, res, next) => {
  try {
    const db = getDb();
    const userRow = db
      .prepare(
        'SELECT id, email, username, first_name, last_name, avatar_data, created_at FROM users WHERE id = ?',
      )
      .get(req.user.id);

    if (!userRow) {
      return res.status(401).json({ error: 'Trebuie să fii autentificat.' });
    }

    return res.status(200).json({ user: formatPublicUser(userRow) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;