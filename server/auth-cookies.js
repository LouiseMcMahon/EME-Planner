'use strict';
/* Cookie helpers for the sign-in. All session cookies are HttpOnly, Secure, SameSite=Strict, Path=/ and named with the __Host- prefix (the browser then
 * refuses a Domain attribute, so no sibling subdomain can set or read them). Secret values (the refresh token, the sign-in state) are also encrypted with
 * AES-256-GCM so they are opaque in logs and browser tools; the cookie's name is bound in as additional data, so one cookie's value cannot be pasted into another. */
const crypto = require('crypto');

const NAMES = { access: '__Host-eme_at', refresh: '__Host-eme_rt', email: '__Host-eme_em', pre: '__Host-eme_pre' };
const b64u = buf => Buffer.from(buf).toString('base64url');

// key: 32 bytes. Returns base64url(iv | tag | ciphertext).
function seal(key, name, plain) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(name));
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return b64u(Buffer.concat([iv, c.getAuthTag(), ct]));
}
// The original text, or null when the value was changed, is for another cookie, or is not ours.
function open(key, name, sealed) {
  try {
    const buf = Buffer.from(String(sealed), 'base64url');
    if (buf.length < 29) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    d.setAAD(Buffer.from(name)); d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  } catch (e) { return null; }
}

// "a=1; b=2" -> { a: '1', b: '2' }
function parse(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
// samesite is 'Strict' for session cookies; only the short-lived sign-in cookie is Lax (the return from Cognito is a cross-site navigation).
const set = (name, value, maxAge, samesite = 'Strict') => name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=' + samesite + '; Max-Age=' + maxAge;
const clear = name => set(name, '', 0);
const clearAll = () => Object.values(NAMES).map(clear);
module.exports = { NAMES, seal, open, parse, set, clear, clearAll, b64u };
