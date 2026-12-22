const test = require('node:test');
const assert = require('node:assert');
const { createLicence } = require('../app/licence');

const KEY = 'ABCD1234-EFGH5678-IJKL9012-MNOP3456';
const ok = (over = {}) => ({ success: true, uses: 1, purchase: { refunded: false, chargebacked: false, disputed: false, dispute_won: false, ...over } });

function setup({ status = 200, body = ok(), throws = false, productId = 'PID==' } = {}) {
  let disk = null; const calls = [];
  const lic = createLicence({
    productId,
    fetch: async (url, init) => { calls.push({ url, init }); if (throws) throw new Error('offline'); return { status, json: async () => body }; },
    store: { read: () => disk, write: b => { disk = b; } },
    crypt: { encrypt: s => Buffer.from(s), decrypt: b => b.toString() }
  });
  return { lic, calls, disk: () => disk };
}

test('good key activates once, sends the right form, caches', async () => {
  const t = setup();
  const r = await t.lic.activate('  abcd1234-efgh5678-ijkl9012-mnop3456 \n');
  assert.equal(r.ok, true); assert.equal(r.last4, '3456');
  const form = new URLSearchParams(t.calls[0].init.body);
  assert.equal(t.calls[0].url, 'https://api.gumroad.com/v2/licenses/verify');
  assert.equal(form.get('product_id'), 'PID=='); assert.equal(form.get('license_key'), KEY);
  assert.equal(form.get('increment_uses_count'), 'true');
  assert.ok(t.disk());
  // a second click does not call Gumroad again
  await t.lic.activate(KEY); assert.equal(t.calls.length, 1);
});

test('cached licence is read on next start without internet', async () => {
  const a = setup(); await a.lic.activate(KEY);
  const saved = a.disk();
  const b = createLicence({ productId: 'PID==', fetch: async () => { throw new Error('must not call'); },
    store: { read: () => saved, write() {} }, crypt: { encrypt: s => Buffer.from(s), decrypt: x => x.toString() } });
  assert.deepEqual(b.status().pro, true);
});

test('cache from a different product does not unlock', async () => {
  const a = setup(); await a.lic.activate(KEY);
  const b = createLicence({ productId: 'OTHER', fetch: async () => {}, store: { read: () => a.disk(), write() {} }, crypt: { decrypt: x => x.toString() } });
  assert.equal(b.status().pro, false);
});

for (const [name, opts, reason] of [
  ['already used on 3 PCs (uses 4)', { body: { ...ok(), uses: 4 } }, 'used'],
  ['use count missing', { body: { ...ok(), uses: undefined } }, 'used'],
  ['Gumroad down (500 with JSON)', { status: 500, body: { success: false, message: 'Internal error' } }, 'server'],
  ['refunded', { body: ok({ refunded: true }) }, 'refunded'],
  ['chargebacked', { body: ok({ chargebacked: true }) }, 'refunded'],
  ['open dispute', { body: ok({ disputed: true }) }, 'refunded'],
  ['wrong key (404)', { status: 404, body: { success: false, message: 'That license does not exist for the provided product.' } }, 'badKey'],
  ['wrong product_id (500)', { status: 500, body: { success: false, message: 'The product_id parameter is required.' } }, 'config'],
  ['no internet', { throws: true }, 'offline'],
  ['garbage reply', { status: 502, body: null }, 'server'],
  ['product_id not filled in', { productId: '' }, 'config'],
]) {
  test(`rejects: ${name}`, async () => {
    const t = setup(opts);
    const r = await t.lic.activate(KEY);
    assert.equal(r.ok, false); assert.equal(r.reason, reason); assert.ok(r.message);
    assert.equal(t.disk(), null); assert.equal(t.lic.status().pro, false);
  });
}

test('dispute won is accepted', async () => {
  const r = await setup({ body: ok({ disputed: true, dispute_won: true }) }).lic.activate(KEY);
  assert.equal(r.ok, true);
});

test('404 shows Gumroad message', async () => {
  const r = await setup({ status: 404, body: { success: false, message: 'That license does not exist for the provided product.' } }).lic.activate(KEY);
  assert.match(r.message, /does not exist/);
});

for (const uses of [2, 3]) {
  test(`same key works on PC number ${uses}`, async () => {
    const r = await setup({ body: { ...ok(), uses } }).lic.activate(KEY);
    assert.equal(r.ok, true);
  });
}

test('the request has a time limit', async () => {
  const t = setup(); await t.lic.activate(KEY);
  assert.ok(t.calls[0].init.signal instanceof AbortSignal);
});
