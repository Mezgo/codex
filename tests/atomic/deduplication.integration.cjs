const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');
const { handleDailySignalsRequest } = require('../../api/daily-signals');
const fixture = require('../../data/fixtures/daily-signals/2026-08-04.json');

const url = process.env.AI_RADAR_TEST_SUPABASE_URL;
const key = process.env.AI_RADAR_TEST_SUPABASE_KEY;
if (!url || !key || !['127.0.0.1', 'localhost', '::1'].includes(new URL(url).hostname)) {
  throw new Error('An explicitly configured local Supabase is required');
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const nonce = randomUUID();
function signal(id) {
  const value = structuredClone(fixture.signals[0]);
  value.id = `${id}-${nonce}`;
  value.title = id;
  value.source.url = `https://example.com/${value.id}`;
  value.corroboratingSources = [{ name: 'Fuente', url: 'https://example.com/source', type: 'primary' }];
  return value;
}
function payload(name, signals) {
  return { ...structuredClone(fixture), query: { ...fixture.query, prompt: `${name}-${nonce}` }, signals };
}
async function post(body) {
  const res = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
  await handleDailySignalsRequest({ method: 'POST', headers: { authorization: 'Bearer isolated' }, body }, res,
    { env: { AI_RADAR_API_TOKEN: 'isolated' }, supabaseClient: db });
  return res;
}
async function snapshot() {
  const result = {};
  for (const table of ['daily_runs', 'signals', 'signal_sources']) {
    const { data, error } = await db.from(table).select('*').order('id');
    assert.equal(error, null);
    result[table] = data.filter((row) =>
      table === 'daily_runs' ? row.prompt.includes(nonce) :
        table === 'signals' ? row.id.includes(nonce) : row.signal_id.includes(nonce)
    );
  }
  return result;
}

test('se omiten duplicados sin perder señales nuevas', async (t) => {
  const existing = signal('existing');
  assert.equal((await post(payload('seed', [existing]))).statusCode, 200);

  await t.test('mezcla duplicados existentes y del lote; conserva la primera coincidencia', async () => {
    const before = await snapshot();
    const fresh = signal('fresh');
    const sameId = { ...structuredClone(fresh), title: 'segunda por ID', source: { ...fresh.source, url: 'https://example.com/second-id' } };
    const sameUrl = { ...signal('other-id'), source: { ...fresh.source } };
    const existingUrl = { ...signal('existing-other-id'), source: { ...existing.source } };
    const result = await post(payload('mixed', [existing, fresh, sameId, sameUrl, existingUrl]));
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.signalsInserted, 1);
    assert.equal(result.body.signalsSkipped, 4);
    const after = await snapshot();
    assert.deepEqual(after.signals.find((s) => s.id === existing.id), before.signals.find((s) => s.id === existing.id));
    assert.deepEqual(after.signal_sources.filter((s) => s.signal_id === existing.id), before.signal_sources.filter((s) => s.signal_id === existing.id));
    assert.equal(after.signals.find((s) => s.id === fresh.id).title, 'fresh');
    assert.equal(after.daily_runs.length, before.daily_runs.length + 1);
  });

  await t.test('todo duplicado no crea ejecución ni cambia el último radar', async () => {
    const before = await snapshot();
    const result = await post(payload('all-duplicate', [existing, structuredClone(existing)]));
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.runId, null);
    assert.equal(result.body.signalsInserted, 0);
    assert.equal(result.body.signalsSkipped, 2);
    assert.deepEqual(await snapshot(), before);
  });

  await t.test('una señal omitida no bloquea otra señal nueva que comparte solo su URL', async () => {
    const first = signal('chain-first');
    const omitted = { ...structuredClone(first), source: { ...first.source, url: `https://example.com/chain-${nonce}` } };
    const later = { ...signal('chain-later'), source: { ...omitted.source } };
    const result = await post(payload('duplicate-chain', [first, omitted, later]));
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.signalsInserted, 2);
    assert.equal(result.body.signalsSkipped, 1);
  });

  await t.test('reintentar una ejecución no la modifica ni añade señales', async () => {
    const before = await snapshot();
    const result = await post(payload('seed', [signal('not-added-on-retry')]));
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.executionAlreadyExists, true);
    assert.equal(result.body.signalsInserted, 0);
    assert.equal(result.body.signalsSkipped, 1);
    assert.deepEqual(await snapshot(), before);
  });

  await t.test('dos lotes simultáneos comparten una señal y guardan sus señales propias', async () => {
    const shared = signal('shared');
    const a = payload('concurrent-a', [shared, signal('only-a')]);
    const b = payload('concurrent-b', [shared, signal('only-b')]);
    const before = await snapshot();
    const results = await Promise.all([post(a), post(b)]);
    assert.deepEqual(results.map((r) => r.statusCode), [200, 200]);
    assert.equal(results.reduce((n, r) => n + r.body.signalsInserted, 0), 3);
    assert.equal(results.reduce((n, r) => n + r.body.signalsSkipped, 0), 1);
    const after = await snapshot();
    assert.equal(after.daily_runs.length, before.daily_runs.length + 2);
    assert.equal(after.signals.length, before.signals.length + 3);
  });

  await t.test('error inesperado revierte incluso las señales únicas previas', async () => {
    const before = await snapshot();
    const bad = signal('bad-sources');
    bad.corroboratingSources.push(structuredClone(bad.corroboratingSources[0]));
    const result = await post(payload('unexpected', [signal('would-be-new'), bad]));
    assert.notEqual(result.statusCode, 200);
    assert.deepEqual(await snapshot(), before);
  });
});
