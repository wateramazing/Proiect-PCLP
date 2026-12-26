const crypto = require('node:crypto');
const { getDb } = require('../db');

const AUTH_COOKIE_NAME = 'minimall_token';
const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 zile

// Lista in-memory de tokenuri revocate la logout: token -> exp (epoch seconds)
const revokedTokens = new Map();

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (typeof secret !== 'string' || secret.trim() === '') {
    throw new Error(
      'Variabila de mediu JWT_SECRET lipseste. Configureaza JWT_SECRET in fisierul .env.',
    );
  }
  return secret;
}

function base64UrlEncode(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buffer.toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function cleanupRevokedTokens(nowSeconds = Math.floor(Date.now() / 1000)) {
  for (const [token, exp] of revokedTokens.entries()) {
    if (!Number.isFinite(exp) || exp <= nowSeconds) {
      revokedTokens.delete(token);
    }
  }
}

function isTokenRevoked(token, nowSeconds = Math.floor(Date.now() / 1000)) {
  cleanupRevokedTokens(nowSeconds);
  return revokedTokens.has(token);
}

function decodeTokenPayloadUnsafe(token) {
  if (typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  try {
    return JSON.parse(base64UrlDecode(parts[1]));
  } catch {
    return null;
  }
}

function revokeToken(token, expSeconds) {
  if (typeof token !== 'string' || token.trim() === '') {
    return;
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  cleanupRevokedTokens(nowSeconds);

  let exp = expSeconds;
  if (!Number.isFinite(exp)) {
    const payload = decodeTokenPayloadUnsafe(token);
    exp = payload && Number.isFinite(payload.exp) ? payload.exp : nowSeconds + TOKEN_TTL_SECONDS;
  }

  if (exp > nowSeconds) {
    revokedTokens.set(token, exp);
  }
}

function signToken(payload, ttlSeconds = TOKEN_TTL_SECONDS) {
  const secret = getJwtSecret();
  const nowSeconds = Math.floor(Date.now() / 1000);

  const header = { alg: 'HS256', typ: 'JWT' };
  const body = {
    ...payload,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(body));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

function verifyToken(token) {
  const secret = getJwtSecret();
  if (typeof token !== 'string' || token.trim() === '') {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSignature) {
    return null;
  }

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(encodedHeader));
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch {
    return null;
  }

  if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
    return null;
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest();

  let providedSig;
  try {
    providedSig = Buffer.from(encodedSignature, 'base64url');
  } catch {
    return null;
  }

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!payload || !Number.isFinite(payload.exp) || payload.exp <= nowSeconds) {
    return null;
  }

  if (isTokenRevoked(token, nowSeconds)) {
    return null;
  }

  return payload;
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (typeof cookieHeader !== 'string' || cookieHeader.trim() === '') {
    return cookies;
  }

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) {
      continue;
    }
    const key = pair.slice(0, eqIndex).trim();
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!key) {
      continue;
    }
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }

  return cookies;
}

function extractToken(req) {
  const authHeader = req.headers && req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken !== '') {
      return bearerToken;
    }
  }

  const cookies = parseCookies(req.headers && req.headers.cookie);
  if (typeof cookies[AUTH_COOKIE_NAME] === 'string' && cookies[AUTH_COOKIE_NAME].trim() !== '') {
    return cookies[AUTH_COOKIE_NAME].trim();
  }

  return null;
}

// Tokenul nu mai e valabil daca s-a sters contul sau s-a schimbat parola (token_version creste).
function buildUserFromPayload(payload) {
  const id = Number(payload.sub);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  const row = getDb().prepare('SELECT token_version FROM users WHERE id = ?').get(id);
  if (!row || row.token_version !== (payload.ver ?? 0)) {
    return null;
  }
  return {
    id,
    email: payload.email,
    username: payload.username,
  };
}

function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Trebuie să fii autentificat.' });
    }

    const payload = verifyToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Trebuie să fii autentificat.' });
    }

    const user = buildUserFromPayload(payload);
    if (!user) {
      return res.status(401).json({ error: 'Trebuie să fii autentificat.' });
    }

    req.user = user;
    req.token = token;
    req.tokenExp = payload.exp;
    return next();
  } catch (err) {
    return next(err);
  }
}

function optionalAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      req.user = null;
      return next();
    }

    const payload = verifyToken(token);
    if (!payload) {
      req.user = null;
      return next();
    }

    const user = buildUserFromPayload(payload);
    req.user = user || null;
    if (user) {
      req.token = token;
      req.tokenExp = payload.exp;
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  AUTH_COOKIE_NAME,
  TOKEN_TTL_SECONDS,
  getJwtSecret,
  signToken,
  verifyToken,
  revokeToken,
  isTokenRevoked,
  extractToken,
  parseCookies,
  requireAuth,
  optionalAuth,
};
