// Pro licence: one-time online activation with a Gumroad licence key.
//
// - Activate sends product_id + license_key to Gumroad's public verify endpoint
//   with increment_uses_count=true. No API token is used or needed.
// - Accepted only if: success, not refunded, not chargebacked, no open/lost
//   dispute, and uses is 1 to 3 (one key = up to 3 of the buyer's PCs).
// - On success the result is cached on this PC (encrypted for the Windows user
//   with DPAPI via Electron safeStorage). After that the app never calls
//   Gumroad again, so Pro works offline.
// - The full key is never logged; only its last 4 characters are shown.

const VERIFY_URL = 'https://api.gumroad.com/v2/licenses/verify';

const MAX_PCS = 3; // one key works on up to 3 of the buyer's own PCs
const TIMEOUT_MS = 15000;

const MSG = {
  notSetUp: 'Pro activation is not set up in this copy of the app yet. Email wansan1226@gmail.com.',
  empty: 'Paste the licence key from your Gumroad receipt first.',
  offline: 'Activation needs internet once. Connect and try again.',
  used: "This key has already been activated on 3 PCs. Email wansan1226@gmail.com and we'll help.",
  refunded: 'This purchase was refunded or disputed, so the key cannot unlock Pro.',
  badKey: 'That key was not found. Check you copied all of it from your Gumroad receipt.',
  server: 'Gumroad could not check the key right now. Please try again in a few minutes.',
  saveFailed: 'Pro was activated, but this PC could not save it. Email wansan1226@gmail.com before trying again.'
};

const cleanKey = k => String(k || '').replace(/\s+/g, '').toUpperCase();
const last4 = k => cleanKey(k).slice(-4);

function judge(status, body) {
  // Returns { ok:true } or { ok:false, reason, message }
  if (!body || typeof body !== 'object') return { ok: false, reason: 'server', message: MSG.server };
  if (status === 404 || body.success === false) {
    if (/product_id/i.test(body.message || '')) return { ok: false, reason: 'config', message: MSG.notSetUp };
    if (status >= 500) return { ok: false, reason: 'server', message: MSG.server };
    return { ok: false, reason: 'badKey', message: body.message ? String(body.message) : MSG.badKey };
  }
  if (status !== 200 || body.success !== true) return { ok: false, reason: 'server', message: MSG.server };
  const p = body.purchase || {};
  if (p.refunded === true || p.chargebacked === true || (p.disputed === true && p.dispute_won !== true)) {
    return { ok: false, reason: 'refunded', message: MSG.refunded };
  }
  if (!Number.isInteger(body.uses) || body.uses < 1 || body.uses > MAX_PCS) return { ok: false, reason: 'used', message: MSG.used };
  return { ok: true };
}

// store: { read(): string|null, write(string), remove() }
// crypt: { available(): bool, encrypt(string): Buffer, decrypt(Buffer): string }
// fetch: (url, init) => Promise<Response-like>
function createLicence({ productId, fetch, store, crypt, now = () => new Date() }) {
  let cached = null;

  function load() {
    try {
      const raw = store.read();
      if (!raw) return null;
      const data = JSON.parse(crypt.decrypt(raw));
      if (data && data.v === 1 && data.key && data.productId === productId && productId) return data;
    } catch (e) { /* unreadable or copied from another user: treat as Free */ }
    return null;
  }

  function status() {
    if (cached === null) cached = load() || false;
    return cached
      ? { pro: true, last4: last4(cached.key), activatedAt: cached.activatedAt }
      : { pro: false };
  }

  async function activate(rawKey) {
    const key = cleanKey(rawKey);
    if (!productId) return { ok: false, reason: 'config', message: MSG.notSetUp };
    if (!key) return { ok: false, reason: 'empty', message: MSG.empty };
    if (status().pro) return { ok: true, ...status() }; // already active: never spend another use

    let res, body;
    try {
      res = await fetch(VERIFY_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ product_id: productId, license_key: key, increment_uses_count: 'true' }).toString()
      });
    } catch (e) {
      return { ok: false, reason: 'offline', message: MSG.offline };
    }
    try { body = await res.json(); } catch (e) { body = null; }

    const verdict = judge(res.status, body);
    if (!verdict.ok) return verdict;

    const t = now().toISOString();
    const data = { v: 1, key, productId, activatedAt: t, lastCheck: t };
    try {
      store.write(crypt.encrypt(JSON.stringify(data)));
    } catch (e) {
      return { ok: false, reason: 'saveFailed', message: MSG.saveFailed };
    }
    cached = data;
    return { ok: true, ...status() };
  }

  return { status, activate };
}

module.exports = { createLicence, judge, cleanKey, last4, MSG, VERIFY_URL };
