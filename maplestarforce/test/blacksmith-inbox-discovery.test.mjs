import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { createManagedLookup } from '../../services/blacksmith-inbox/managed.mjs';
import { createInboxMetrics } from '../../services/blacksmith-inbox/metrics.mjs';

function fixture() {
  let time = 0, reads = 0, queries = 0;
  const db = {
    membershipVersion: 0,
    prepare() { return this; },
    bind() { return this; },
    async all() { reads++; return { results: [{ creator_ip_hash: 'owner', expires_at: 1000 }] }; },
  };
  const events = {};
  const lookup = createManagedLookup(db, k => { events[k] = (events[k] ?? 0) + 1; }, () => time);
  const load = async () => ++queries;
  return { db, lookup, load, events, reads: () => reads, advance: ms => { time += ms; } };
}

test('10,000 distinct visitors share one active set, with no individual DB queries', async () => {
  const { lookup, load, reads, advance, events } = fixture();
  const values = await Promise.all(Array.from({length: 10000}, (_, i) => lookup(String(i), load)));
  assert.ok(values.every(value => value === null));
  assert.equal(reads(), 1);
  assert.equal(events.filtered, 10000);
  assert.equal(events.lookup, undefined);
  const hits = await Promise.all(Array.from({length: 100}, () => lookup('owner', load)));
  assert.ok(hits.every(value => value === 1));
  assert.equal(events.joined, 99);
  assert.equal(await lookup('owner', load), 2);
  advance(1000);
  await lookup('owner', load);
  assert.equal(reads(), 2);
});

test('a failed refresh falls back to live queries and retries without caching visitors', async () => {
  const { db, lookup, load, advance, events } = fixture();
  const all = db.all;
  db.all = async () => { throw Error('busy'); };
  assert.deepEqual(await Promise.all(['a','a','b'].map(h => lookup(h, load))), [1,1,2]);
  assert.equal(await lookup('a', load), 3);
  assert.equal(events.refreshError, 1);
  advance(5000);
  db.all = async () => ({ results: [] });
  assert.equal(await lookup('a', load), null);
  db.all = all;
  advance(30000);
  assert.equal(events.refresh, 1);
  await lookup('owner', load);
  assert.equal(events.refresh, 2);
});

test('a membership change invalidates both outstanding scans and per-IP lookups', async () => {
  const { db, lookup, load } = fixture();
  const oldScan = Promise.withResolvers();
  const all = db.all;
  db.all = () => oldScan.promise;
  const first = lookup('owner', load);
  db.membershipVersion++;
  db.all = all;
  oldScan.resolve({ results: [] });
  assert.equal(await first, 1);
  const oldRoom = Promise.withResolvers();
  const before = lookup('owner', () => oldRoom.promise);
  db.membershipVersion++;
  assert.equal(await lookup('owner', load), 2);
  oldRoom.resolve(1);
  assert.equal(await before, 1);
  db.membershipVersion++;
  db.all = async () => ({ results: [] });
  assert.equal(await lookup('owner', load), null);
});

test('minute metrics retain only aggregate outcomes and time buckets', () => {
  const messages = [];
  let now = 0;
  const metrics = createInboxMetrics(line => messages.push(line), () => now);
  for (const code of [200,429,503,0]) {
    const res = Object.assign(new EventEmitter(), { statusCode: code, writableFinished: !!code });
    metrics.track('GET', new URL('https://example.org/api/blacksmith-inboxes/managed?includeCount=1&name=private'), res);
    now += 520;
    res.emit('close');
  }
  metrics.record('filtered');
  metrics.flush();
  metrics.flush();
  assert.equal(messages.length, 1);
  assert.deepEqual(JSON.parse(messages[0]), { event:'inbox_metrics', windowMs:2080, discovery:{filtered:1},
    routes:{initial:{requests:4,totalMs:2080,maxMs:520,over500ms:4,http4xx:1,limited:1,http5xx:1,aborted:1}} });
});
