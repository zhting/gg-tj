'use strict';

const crypto = require('crypto');

const CAPTCHA_TTL_MS = 5 * 60 * 1000;
const CAPTCHA_MAX_ENTRIES = 5000;
const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_COOKIE_NAME = 'gg_admin_session';

const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;

const captchas = new Map();
const loginFails = new Map();

function pruneCaptchas() {
  const now = Date.now();
  for (const [id, entry] of captchas.entries()) {
    if (entry.expiresAt <= now) captchas.delete(id);
  }
  if (captchas.size > CAPTCHA_MAX_ENTRIES) {
    const excess = captchas.size - CAPTCHA_MAX_ENTRIES;
    let removed = 0;
    for (const id of captchas.keys()) {
      captchas.delete(id);
      if (++removed >= excess) break;
    }
  }
}

function randomInt(max) {
  return crypto.randomInt(0, max);
}

function buildCaptchaSvg(code) {
  const width = 128;
  const height = 42;
  const bgHue = 210 + randomInt(40);
  const bg = `hsl(${bgHue}, 38%, 96%)`;
  const palette = ['#1d4ed8', '#0f766e', '#6d28d9', '#be123c', '#0369a1', '#334155'];

  let lines = '';
  for (let i = 0; i < 4; i++) {
    const x1 = randomInt(20);
    const y1 = randomInt(height);
    const cx1 = 25 + randomInt(width - 50);
    const cy1 = randomInt(height);
    const x2 = width - randomInt(20);
    const y2 = randomInt(height);
    const stroke = palette[randomInt(palette.length)];
    lines += `<path d="M${x1} ${y1} Q${cx1} ${cy1} ${x2} ${y2}" stroke="${stroke}" stroke-opacity="0.28" stroke-width="1.3" fill="none"/>`;
  }

  let dots = '';
  for (let i = 0; i < 24; i++) {
    const cx = randomInt(width);
    const cy = randomInt(height);
    const r = 0.8 + (randomInt(12) / 10);
    const fill = palette[randomInt(palette.length)];
    dots += `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="${fill}" fill-opacity="0.32"/>`;
  }

  let chars = '';
  for (let i = 0; i < code.length; i++) {
    const x = 18 + i * 26 + randomInt(6);
    const y = 27 + (randomInt(9) - 4);
    const deg = randomInt(32) - 16;
    const fill = palette[randomInt(palette.length)];
    const size = 21 + randomInt(4);
    chars += `<text x="${x}" y="${y}" fill="${fill}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="${size}" font-weight="700" letter-spacing="1" transform="rotate(${deg} ${x} ${y})">${code[i]}</text>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="验证码"><rect width="100%" height="100%" rx="8" fill="${bg}"/>${lines}${dots}${chars}</svg>`;
}

function generateCaptcha() {
  pruneCaptchas();
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CAPTCHA_CHARS[randomInt(CAPTCHA_CHARS.length)];
  }
  const captchaId = crypto.randomUUID();
  captchas.set(captchaId, {
    code: code.toUpperCase(),
    expiresAt: Date.now() + CAPTCHA_TTL_MS
  });
  return {
    captchaId,
    svg: buildCaptchaSvg(code),
    expiresIn: Math.floor(CAPTCHA_TTL_MS / 1000)
  };
}

function verifyCaptcha(captchaId, inputCode) {
  if (!captchaId || typeof captchaId !== 'string') {
    return { ok: false, error: '验证码已失效，请刷新后重试' };
  }
  const entry = captchas.get(captchaId);
  captchas.delete(captchaId);
  if (!entry || entry.expiresAt <= Date.now()) {
    return { ok: false, error: '验证码已过期，请重新输入' };
  }
  const clean = String(inputCode || '').trim().toUpperCase();
  if (!clean || clean.length !== entry.code.length) {
    return { ok: false, error: '验证码错误，请重新输入' };
  }
  const a = Buffer.from(clean, 'utf8');
  const b = Buffer.from(entry.code, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: '验证码错误，请重新输入' };
  }
  return { ok: true };
}

function hashPassword(password, salt) {
  const realSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), realSalt, 64).toString('hex');
  return { salt: realSalt, hash };
}

function verifyPasswordHash(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  const computed = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function hashSessionToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
  }
  return out;
}

function isSecureRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket && req.socket.encrypted);
}

function buildSessionCookie(req, token, maxAgeSec) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function buildClearSessionCookie(req) {
  return buildSessionCookie(req, '', 0);
}

function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function checkLoginRateLimit(req) {
  const key = getClientIp(req);
  const now = Date.now();
  const entry = loginFails.get(key);
  if (!entry) return { allowed: true };
  if (entry.resetAt <= now) {
    loginFails.delete(key);
    return { allowed: true };
  }
  if (entry.count >= LOGIN_MAX_FAILS) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true };
}

function recordLoginFailure(req) {
  const key = getClientIp(req);
  const now = Date.now();
  const entry = loginFails.get(key);
  if (!entry || entry.resetAt <= now) {
    loginFails.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailures(req) {
  loginFails.delete(getClientIp(req));
}

module.exports = {
  SESSION_COOKIE_NAME,
  generateCaptcha,
  verifyCaptcha,
  hashPassword,
  verifyPasswordHash,
  hashSessionToken,
  parseCookies,
  buildSessionCookie,
  buildClearSessionCookie,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures
};
