const crypto = require('node:crypto');
const express = require('express');
const { getDb } = require('../db');
const mail = require('../mail');
const {
  AUTH_COOKIE_NAME,
  TOKEN_TTL_SECONDS,
  signToken,
  revokeToken,
  extractToken,
  requireAuth,
} = require('../middleware/auth');

const router = express.Router();

// fara separatori de liste sau ghilimele: o adresa inseamna un singur destinatar
const EMAIL_REGEX = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;
const MAX_EMAIL_LENGTH = 254;
const AVATAR_DATA_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_LENGTH = 350000;
const SCRYPT_KEYLEN = 64;

const FAIL_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_ACCOUNT = 5;
const MAX_FAILS_PER_IP = 30;
const MAIL_WINDOW_MS = 60 * 60 * 1000;
const MAX_MAILS_PER_ADDRESS = 5;
const MAX_MAILS_PER_IP = 30;
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;
// shortcut: tinut in memorie, se pierde la restart; muta-l in baza daca serverul ruleaza in mai multe procese
const failedAttempts = new Map(); // cheie -> { count, resetAt }; aici sunt numarate si emailurile cerute

function attemptKeys(req, account) {
  return [[`${req.ip}|${account}`, MAX_FAILS_PER_ACCOUNT], [req.ip, MAX_FAILS_PER_IP]];
}

function isOverLimit(keys) {
  return keys.some(([key, max]) => {
    const entry = failedAttempts.get(key);
    return entry && entry.resetAt > Date.now() && entry.count >= max;
  });
}

function countAttempt(keys, windowMs) {
  const now = Date.now();
  for (const [key, entry] of failedAttempts) {
    if (entry.resetAt <= now) failedAttempts.delete(key);
  }
  for (const [key] of keys) {
    const entry = failedAttempts.get(key) || { count: 0, resetAt: now + windowMs };
    entry.count += 1;
    failedAttempts.set(key, entry);
  }
}

function isBlocked(req, account) {
  return isOverLimit(attemptKeys(req, account));
}

function recordFailure(req, account) {
  countAttempt(attemptKeys(req, account), FAIL_WINDOW_MS);
}

function sendBlocked(res) {
  res.setHeader('Retry-After', String(FAIL_WINDOW_MS / 1000));
  return res.status(429).json({ error: 'Prea multe încercări greșite. Încearcă din nou peste 15 minute.' });
}

// Se numara fiecare cerere, chiar daca adresa nu are cont: altfel limita ar arata cine are cont.
function takeMailSlot(req, res, email) {
  const keys = [[`mail:${email}`, MAX_MAILS_PER_ADDRESS], [`mail-ip:${req.ip}`, MAX_MAILS_PER_IP]];
  if (isOverLimit(keys)) {
    res.setHeader('Retry-After', String(MAIL_WINDOW_MS / 1000));
    res.status(429).json({ error: 'Ai cerut prea multe emailuri. Încearcă din nou peste o oră.' });
    return false;
  }
  countAttempt(keys, MAIL_WINDOW_MS);
  return true;
}

function hashEmailToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createEmailToken(userId, purpose, ttlMs) {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM email_tokens WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)')
    .run(hashEmailToken(token), userId, purpose, Date.now() + ttlMs);
  return token;
}

// Intoarce id-ul utilizatorului. Linkul se consuma abia cand actiunea reuseste, prin deleteEmailTokens.
function findEmailToken(token, purpose) {
  if (typeof token !== 'string' || !token) return null;
  const row = getDb()
    .prepare('SELECT user_id FROM email_tokens WHERE token_hash = ? AND purpose = ? AND expires_at > ?')
    .get(hashEmailToken(token), purpose, Date.now());
  return row ? row.user_id : null;
}

function deleteEmailTokens(userId) {
  getDb().prepare('DELETE FROM email_tokens WHERE user_id = ?').run(userId);
}

// Tokenul sta dupa #, deci nu ajunge in jurnalele serverului sau in antetul Referer.
function sendVerifyMail(user) {
  const token = createEmailToken(user.id, 'verify', VERIFY_TTL_MS);
  return mail.sendMail(user.email, {
    subject: 'Confirmă adresa de email',
    text: 'Confirmă adresa de email ca să îți activezi contul. Linkul este valabil 24 de ore.\nDacă nu ai creat tu contul, ignoră acest mesaj.',
    link: `${mail.getAppUrl()}/#/confirma-email?token=${token}`,
    linkText: 'Confirmă adresa',
  });
}

function sendResetMail(user) {
  const token = createEmailToken(user.id, 'reset', RESET_TTL_MS);
  return mail.sendMail(user.email, {
    subject: 'Resetează parola',
    text: 'Ai cerut resetarea parolei. Linkul este valabil 30 de minute și poate fi folosit o singură dată.\nDacă nu ai cerut tu resetarea, ignoră acest mesaj: parola rămâne neschimbată.',
    link: `${mail.getAppUrl()}/#/resetare-parola?token=${token}`,
    linkText: 'Alege o parolă nouă',
  });
}

// Fara await: raspunsul nu trebuie sa dureze mai mult cand exista cont, iar o eroare de email nu il schimba.
function sendInBackground(promise) {
  promise.catch((err) => console.error('Emailul nu a putut fi trimis:', err.message));
}

function notifyPasswordChanged(email) {
  sendInBackground(mail.sendMail(email, {
    subject: 'Parola a fost schimbată',
    text: 'Parola contului tău a fost schimbată. Dacă nu ai fost tu, resetează parola de pe site, din pagina de autentificare.',
  }));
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
 * Creeaza un cont neconfirmat si trimite linkul de confirmare. Sesiunea incepe abia dupa confirmare.
 */
router.post('/register', async (req, res, next) => {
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

    if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email)) {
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

    if (!takeMailSlot(req, res, email)) return undefined;

    const db = getDb();
    const existing = db
      .prepare('SELECT id, email_verified FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email);

    if (existing?.email_verified) {
      return res.status(409).json({ error: 'Există deja un cont cu acest email.' });
    }
    // Un cont neconfirmat nu blocheaza adresa: poate a fost creat de altcineva sau emailul nu a ajuns.
    if (existing) db.prepare('DELETE FROM users WHERE id = ?').run(existing.id);

    const passwordHash = hashPassword(password);

    let insertResult;
    try {
      insertResult = db
        .prepare(
          'INSERT INTO users (email, username, first_name, last_name, avatar_data, password_hash, email_verified) VALUES (?, ?, ?, ?, ?, ?, 0)',
        )
        .run(email, finalUsername, firstName || null, lastName || null, avatarData, passwordHash);
    } catch (err) {
      if (err && typeof err.message === 'string' && err.message.includes('UNIQUE constraint failed')) {
        return res.status(409).json({ error: 'Există deja un cont cu acest email.' });
      }
      throw err;
    }

    try {
      await sendVerifyMail({ id: insertResult.lastInsertRowid, email });
    } catch (err) {
      console.error('Emailul de confirmare nu a putut fi trimis:', err.message);
      return res.status(502).json({ error: 'Nu am putut trimite emailul de confirmare. Încearcă din nou peste câteva minute.' });
    }
    return res.status(201).json({ message: 'Ți-am trimis un email de confirmare.' });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/verify-email
 * Confirma adresa si incepe sesiunea. Cere si parola: cine primeste linkul pentru un cont facut de
 * altcineva pe adresa lui nu il poate activa din greseala.
 */
router.post('/verify-email', (req, res, next) => {
  try {
    const { token, password } = req.body && typeof req.body === 'object' ? req.body : {};
    const userId = findEmailToken(token, 'verify');
    if (!userId) {
      return res.status(400).json({ error: 'Linkul de confirmare a expirat sau a fost deja folosit.' });
    }
    const row = confirmPassword(req, res, userId, password);
    if (!row) return undefined;

    getDb().prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);
    deleteEmailTokens(userId);
    const user = formatPublicUser(row);
    return res.json({ user, token: issueToken(res, user, row.token_version) });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/resend-verification si /api/auth/forgot-password
 * Raspunsul este acelasi indiferent daca exista sau nu un cont cu adresa primita.
 */
function mailRequestHandler(send, message) {
  return (req, res, next) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email)) {
        return res.status(400).json({ error: 'Te rugăm să introduci o adresă de email validă.' });
      }
      if (!takeMailSlot(req, res, email)) return undefined;

      const user = getDb()
        .prepare('SELECT id, email, email_verified FROM users WHERE LOWER(email) = LOWER(?)')
        .get(email);
      if (user) send(user);
      return res.json({ message });
    } catch (err) {
      return next(err);
    }
  };
}

router.post('/resend-verification', mailRequestHandler((user) => {
  if (!user.email_verified) sendInBackground(sendVerifyMail(user));
}, 'Dacă există un cont neconfirmat cu acest email, am trimis un link nou.'));

router.post('/forgot-password', mailRequestHandler((user) => {
  sendInBackground(sendResetMail(user));
}, 'Dacă există un cont cu acest email, am trimis un link de resetare.'));

/**
 * POST /api/auth/reset-password
 * Seteaza parola noua si inchide toate sesiunile. Linkul dovedeste si ca adresa apartine utilizatorului.
 */
router.post('/reset-password', (req, res, next) => {
  try {
    const { token, newPassword } = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'Parola nouă trebuie să aibă cel puțin 6 caractere.' });
    }
    const userId = findEmailToken(token, 'reset');
    if (!userId) {
      return res.status(400).json({ error: 'Linkul de resetare a expirat sau a fost deja folosit. Cere unul nou.' });
    }

    const { email } = getDb()
      .prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1, email_verified = 1 WHERE id = ? RETURNING email')
      .get(hashPassword(newPassword), userId);
    deleteEmailTokens(userId);
    clearAuthCookie(res);
    notifyPasswordChanged(email);
    return res.json({ message: 'Parola a fost schimbată. Te poți autentifica.' });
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
        'SELECT id, email, username, first_name, last_name, avatar_data, password_hash, token_version, email_verified, created_at FROM users WHERE LOWER(email) = LOWER(?)',
      )
      .get(email);

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      recordFailure(req, email);
      return res.status(401).json({ error: 'Email sau parola greșită.' });
    }
    failedAttempts.delete(attemptKeys(req, email)[0][0]);

    // Doar dupa parola corecta, ca raspunsul sa nu arate altcuiva ca exista contul.
    if (!userRow.email_verified) {
      return res.status(403).json({ error: 'Confirmă adresa de email înainte de autentificare.' });
    }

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
function confirmPassword(req, res, userId, password) {
  const account = `user:${userId}`;
  if (isBlocked(req, account)) {
    sendBlocked(res);
    return null;
  }
  const row = getDb().prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!verifyPassword(password, row.password_hash)) {
    recordFailure(req, account);
    // 403, nu 401: sesiunea e valida, doar parola introdusa e gresita
    res.status(403).json({ error: 'Parola introdusă este greșită.' });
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
    const user = confirmPassword(req, res, req.user.id, currentPassword);
    if (!user) return undefined;

    getDb()
      .prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?')
      .run(hashPassword(newPassword), user.id);
    deleteEmailTokens(user.id);
    issueToken(res, user, user.token_version + 1);
    notifyPasswordChanged(user.email);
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
    const user = confirmPassword(req, res, req.user.id, req.body?.password);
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