// SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFileSession, requestWritePermission, writeFile } from '../sketch/js/file-session.js';

// The smallest IndexedDB that `file-session.js` uses: one store, three
// operations, and transactions that complete on the next macrotask. It is
// enough to prove the module's own contract -- what it asks for, what it does
// when the answer is missing, and what it swallows -- without pulling in a
// dependency for a browser API.
function fakeIndexedDB({ onOpen } = {}) {
  const data = new Map();
  const request = result => ({ result });
  const database = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const transaction = { error: null };
      const store = {
        get: key => request(data.get(key)),
        put: (value, key) => {
          data.set(key, value);
          return request(key);
        },
        delete: key => {
          data.delete(key);
          return request(undefined);
        },
      };
      transaction.objectStore = () => store;
      setTimeout(() => transaction.oncomplete?.(), 0);
      return transaction;
    },
  };
  const factory = {
    open() {
      const opened = { result: database };
      setTimeout(() => {
        if (onOpen) onOpen(opened);
        opened.onsuccess?.();
      }, 0);
      return opened;
    },
  };
  return { factory, data };
}

test('a file session answers null before anything is remembered', async () => {
  const { factory } = fakeIndexedDB();
  const session = createFileSession({ indexedDB: factory });
  assert.equal(await session.restore(), null);
});

test('a remembered handle comes back', async () => {
  const { factory } = fakeIndexedDB();
  const session = createFileSession({ indexedDB: factory });
  const handle = { name: 'setup.json', kind: 'file' };
  assert.equal(await session.remember(handle), true);
  assert.deepEqual(await session.restore(), handle);
});

test('forgetting the handle leaves nothing to restore', async () => {
  const { factory } = fakeIndexedDB();
  const session = createFileSession({ indexedDB: factory });
  await session.remember({ name: 'setup.json' });
  await session.forget();
  assert.equal(await session.restore(), null);
});

test('no IndexedDB at all is a "nothing remembered", not a failure', async () => {
  const session = createFileSession({ indexedDB: null });
  assert.equal(await session.restore(), null);
  assert.equal(await session.remember({ name: 'setup.json' }), false);
  await session.forget();
});

test('a factory that refuses to open degrades to "nothing remembered"', async () => {
  const factory = {
    open() {
      throw new Error('database is not available');
    },
  };
  const session = createFileSession({ indexedDB: factory });
  assert.equal(await session.restore(), null);
  assert.equal(await session.remember({ name: 'setup.json' }), false);
  await session.forget();
});

test('a handle that cannot be stored still reports failure without throwing', async () => {
  const { factory } = fakeIndexedDB();
  const session = createFileSession({ indexedDB: factory });
  assert.equal(await session.remember(null), false);
});

test('write permission is granted, asked for, or refused', async () => {
  assert.equal(await requestWritePermission(null), false);

  const granted = { queryPermission: async () => 'granted' };
  assert.equal(await requestWritePermission(granted), true);

  let asked = 0;
  const prompt = {
    queryPermission: async () => 'prompt',
    requestPermission: async () => {
      asked += 1;
      return 'granted';
    },
  };
  assert.equal(await requestWritePermission(prompt), true);
  assert.equal(asked, 1);

  const denied = {
    queryPermission: async () => 'prompt',
    requestPermission: async () => 'denied',
  };
  assert.equal(await requestWritePermission(denied), false);

  const broken = {
    queryPermission: async () => {
      throw new Error('no user gesture');
    },
  };
  assert.equal(await requestWritePermission(broken), false);
});

test('writing closes the stream, and a failed write is aborted', async () => {
  const written = [];
  const handle = {
    createWritable: async () => ({
      write: async text => written.push(text),
      close: async () => written.push('<closed>'),
      abort: async () => written.push('<aborted>'),
    }),
  };
  await writeFile(handle, '{"elements":[]}');
  assert.deepEqual(written, ['{"elements":[]}', '<closed>']);

  const failed = [];
  const failing = {
    createWritable: async () => ({
      write: async () => {
        throw new Error('disk full');
      },
      close: async () => failed.push('<closed>'),
      abort: async () => failed.push('<aborted>'),
    }),
  };
  await assert.rejects(() => writeFile(failing, 'text'), /disk full/);
  assert.deepEqual(failed, ['<aborted>']);
});
