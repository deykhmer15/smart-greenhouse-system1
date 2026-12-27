'use strict';

const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'greenhouse_session';
const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Hash a plaintext password with a random salt using scrypt.
 * @param {string} password
 * @returns {string} salt:hash hex string
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verify a plaintext password against a stored salt:hash string.
 * @param {string} password
 * @param {string} storedHash
 * @returns {boolean}
 */
function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

/**
 * Parse Cookie header into a key-value map.
 * @param {string|undefined} cookieHeader
 * @returns {Record<string, string>}
 */
function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

/**
 * Create an in-memory session manager with expiration and cookie helpers.
 * @param {{ ttlMs?: number }} [options]
 */
function createSessionManager(options = {}) {
  const ttlMs = options.ttlMs || DEFAULT_SESSION_TTL_MS;
  const sessions = new Map();

  function createSession(username) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + ttlMs;
    sessions.set(token, { username, expiresAt });
    return { token, expiresAt };
  }

  function getSession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    const session = sessions.get(token);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      sessions.delete(token);
      return null;
    }
    return { token, username: session.username, expiresAt: session.expiresAt };
  }

  function destroySession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      sessions.delete(token);
    }
  }

  function buildSetCookieHeader(token) {
    const maxAgeSec = Math.floor(ttlMs / 1000);
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
  }

  function buildClearCookieHeader() {
    return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
  }

  return {
    createSession,
    getSession,
    destroySession,
    buildSetCookieHeader,
    buildClearCookieHeader,
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  hashPassword,
  verifyPassword,
  parseCookies,
  createSessionManager,
};
