const test = require('node:test');
const assert = require('node:assert');
const v8 = require('v8');

// Feed buildHostList fixture records instead of a real LevelDB directory.
const readerPath = require.resolve('@c0dingbear/chromium-idb-reader');
let records = [];
require.cache[readerPath] = { id: readerPath, filename: readerPath, loaded: true, exports: { readCurrentRecords: () => records } };
const { buildHostList } = require('../termius-model');

const key = (db, local) => {
  const k = Buffer.alloc(13);
  k.set([0, db, 1, 1, 3]); // one-byte databaseId, objectStoreId, indexId; Number key
  k.writeDoubleLE(local, 5);
  return k;
};
const enc = (db, local, obj) => ({ key: key(db, local), value: Buffer.from(JSON.stringify(obj)) });
const rel = (db, obj) => ({ key: key(db, obj.local_id), value: v8.serialize(obj) });
const decryptFirstJson = (v) => (v[0] === 0x7b ? JSON.parse(v.toString()) : null);

// Each store numbers local_id on its own: host 3 uses config 4, while link 3
// belongs to config 3 (host 2).
const fixture = () => [
  enc(15, 2, { address: 'a.test', label: 'A' }),
  enc(15, 3, { address: 'b.test', label: 'B' }),
  enc(3, 3, { port: 2203 }),
  enc(3, 4, { port: 2204 }),
  enc(11, 7, { username: 'root', password: 'pw-a' }),
  enc(11, 8, { username: 'root', password: 'pw-b' }),
  rel(7, { id: 903, local_id: 3, ssh_config: { local_id: 3 }, identity: { local_id: 7 } }),
  rel(7, { id: 904, local_id: 2, ssh_config: { local_id: 4 }, identity: { local_id: 8 } }),
  rel(15, { id: 102, local_id: 2, address: null, ssh_config: { local_id: 3 } }),
  rel(15, { id: 103, local_id: 3, address: null, ssh_config: { local_id: 4 } }),
];
const list = (sessionConns) => {
  records = fixture();
  return buildHostList({ dbPath: '', decryptFirstJson, sessionConns })
    .map(({ label, port, username, password }) => ({ label, port, username, password }));
};
const expected = [
  { label: 'A', port: 2203, username: 'root', password: 'pw-a' },
  { label: 'B', port: 2204, username: 'root', password: 'pw-b' },
];

test('joins host -> ssh_config -> identity when local_ids differ between stores', () => {
  assert.deepStrictEqual(list([]), expected);
});

test("a host's saved identity wins over a session password guessed by username", () => {
  const guess = (id, host) => ({ id, host, username: 'root', port: 22, password: 'pw-guess' });
  assert.deepStrictEqual(list([guess(102, 'a.test'), guess(103, 'b.test')]), expected);
});
