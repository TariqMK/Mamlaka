// Checks that a file of the app is read again after a failure, and that a missing file is reported at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readPart } from '../mamlaka/web/js/load.js';

const good = { ok: true, status: 200, json: async () => 'the map' };
/** Give one answer after another. An error is thrown, as fetch does. */
function server(...answers) {
  const lines = [];
  let asked = 0;
  const get = async () => { const a = answers[Math.min(asked++, answers.length - 1)]; if (a instanceof Error) throw a; return a; };
  return { lines, asked: () => asked, read: () => readPart('data/map.json', 'json', { get, log: (...line) => lines.push(line.join(' ')), waits: [0, 0, 0] }) };
}

test('a good file is read once and logs nothing', async () => {
  const s = server(good);
  assert.equal(await s.read(), 'the map');
  assert.equal(s.asked(), 1);
  assert.deepEqual(s.lines, []);
});

test('a lost connection, a server error and a broken answer are tried again', async () => {
  const cut = { ok: true, status: 200, json: async () => { throw new TypeError('network error'); } };
  const s = server(new TypeError('Failed to fetch'), { ok: false, status: 500 }, cut, good);
  assert.equal(await s.read(), 'the map');
  assert.equal(s.lines.length, 3);
  assert.match(s.lines[0], /data\/map\.json.*TypeError: Failed to fetch.*Trying again/);
  assert.match(s.lines[1], /status 500/);
  assert.match(s.lines[2], /network error/);
});

test('a missing file is reported at once', async () => {
  const s = server({ ok: false, status: 404 }, good);
  await assert.rejects(s.read(), /A part of Mamlaka is missing: data\/map\.json\./);
  assert.equal(s.asked(), 1);
});

test('it stops after the last attempt', async () => {
  const s = server(new TypeError('Failed to fetch'));
  await assert.rejects(s.read(), /could not be read: data\/map\.json\./);
  assert.equal(s.asked(), 4);
  assert.match(s.lines.at(-1), /No more attempts/);
});
