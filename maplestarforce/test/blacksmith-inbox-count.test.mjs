import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAvailableCountCache} from '../../services/blacksmith-inbox/available-count.mjs';
import {countSnapshot, nextCountDelay} from '../src/shared/blacksmith-inbox-badge.js';

test('동시 조회 1만 건을 한 번만 집계하고 10초가 지나면 다시 한 번만 집계한다', async () => {
  let time = 0, calls = 0;
  const read = createAvailableCountCache(() => time);
  const load = async () => ++calls;
  const burst = () => Promise.all(Array.from({length: 10_000}, () => read(load)));
  assert.ok((await burst()).every(r => r.availableCount === 1 && !r.stale));
  time = 9999;
  assert.deepEqual(await read(load), {availableCount: 1, ageMs: 9999, stale: false});
  time = 10000;
  assert.ok((await burst()).every(r => r.availableCount === 2 && !r.stale));
  assert.equal(calls, 2);
  assert.equal((await createAvailableCountCache(() => time)(async () => 0)).availableCount, 0);
});

test('장애 중 0명도 정상값으로 유지하고 재시도를 제한하며 최초 집계 2분 후에는 숨긴다', async () => {
  let time = 0, failures = 0;
  const read = createAvailableCountCache(() => time);
  const fail = async () => { failures++; throw new Error('busy'); };
  await read(async () => 0);
  time = 10000;
  const result = await Promise.all(Array.from({length: 100}, () => read(fail)));
  assert.ok(result.every(r => r.availableCount === 0 && r.stale && r.ageMs === 10000));
  time = 19999;
  assert.equal((await read(fail)).ageMs, 19999);
  assert.equal(failures, 1);
  time = 119999;
  assert.equal((await read(fail)).ageMs, 119999);
  time++;
  assert.equal(await read(fail), null);
  time += 10000;
  assert.deepEqual(await read(async () => 3), {availableCount: 3, ageMs: 0, stale: false});
  const cold = createAvailableCountCache(() => time);
  assert.equal(await cold(fail), null);
  time += 10000;
  assert.equal(await cold(async () => null), null);
});

test('브라우저는 서버 집계 시각부터 만료시키며 최신 공개 목록이 우선이다', () => {
  const current = countSnapshot(null, {availableCount: 0}, 1000, 1010);
  assert.deepEqual(current, {value: 0, stale: false, expiresAt: 121000});
  assert.equal(countSnapshot(current, {availableCount: 7, ageMs: 5000}, 5500, 5600), current);
  const failure = countSnapshot(current, null, 51000, 51010);
  assert.deepEqual(failure, {...current, stale: true});
  const retry = countSnapshot(failure, {availableCount: 0, ageMs: 115000, stale: true}, 116000, 116010);
  assert.deepEqual(retry, failure);
  assert.equal(countSnapshot(retry, null, 121000, 121000), null);
  assert.equal(countSnapshot(null, {availableCount: 9, ageMs: 119950, stale: true}, 0, 51), null);
  assert.equal(countSnapshot(null, null, 0, 0), null);
  assert.equal(countSnapshot(null, {availableCount: -1}, 0, 0), null);
  assert.equal(countSnapshot(failure, {availableCount: 4}, 61000, 61010).stale, false);
});

test('배지 갱신 간격은 매번 50~70초 사이에서 선택한다', t => {
  const random = t.mock.method(Math, 'random', () => 0);
  assert.equal(nextCountDelay(), 50000);
  random.mock.mockImplementation(() => 0.5);
  assert.equal(nextCountDelay(), 60000);
  random.mock.mockImplementation(() => 1 - Number.EPSILON);
  assert.equal(nextCountDelay(), 70000);
});
