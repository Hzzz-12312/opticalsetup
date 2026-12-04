// SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The file the workbench is editing, remembered across a reload.
//
// A FileSystemFileHandle is structured-cloneable, so it can live in IndexedDB;
// the permission to write through it is not, and the browser asks again on the
// next Save, which runs from a user gesture. Everything here is best-effort:
// private browsing, a full quota or a browser without the File System Access
// API means the store answers "nothing remembered" and Save asks for the file
// again -- it never fails the workbench.
//
// Node-safe: with no `indexedDB` every answer is null, so the module can be
// imported by the test suite without a DOM.

const DB_NAME = 'opticalsetup-document';
const DB_VERSION = 1;
const STORE = 'handles';
const KEY = 'current';

function openDatabase(factory) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = factory.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('The document store is blocked'));
  });
}

function run(database, mode, action) {
  return new Promise((resolve, reject) => {
    let transaction;
    let request;
    try {
      transaction = database.transaction(STORE, mode);
      request = action(transaction.objectStore(STORE));
    } catch (err) {
      reject(err);
      return;
    }
    transaction.oncomplete = () => resolve(request ? request.result ?? null : null);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/**
 * Best-effort store for the handle of the document being edited.
 *
 * `indexedDB` can be injected for tests; omit it to use the global one.
 */
export function createFileSession({ indexedDB: factory } = {}) {
  const source = factory === undefined
    ? (typeof indexedDB === 'undefined' ? null : indexedDB)
    : factory;
  let opening = null;

  function connect() {
    if (!source) return Promise.resolve(null);
    if (!opening) opening = openDatabase(source).catch(() => null);
    return opening;
  }

  return {
    /** The file this origin last saved into, or null. */
    async restore() {
      const database = await connect();
      if (!database) return null;
      try {
        return await run(database, 'readonly', store => store.get(KEY));
      } catch (_) {
        return null;
      }
    },

    /** Remember `handle` as the file Save rewrites. */
    async remember(handle) {
      const database = await connect();
      if (!database || !handle) return false;
      try {
        await run(database, 'readwrite', store => store.put(handle, KEY));
        return true;
      } catch (_) {
        // A handle that cannot be stored still works for this session.
        return false;
      }
    },

    /** Forget the remembered file (New, an example, a shared link). */
    async forget() {
      const database = await connect();
      if (!database) return;
      try {
        await run(database, 'readwrite', store => store.delete(KEY));
      } catch (_) { /* nothing to forget */ }
    },
  };
}

/** Whether `handle` may be written now, asking once for permission if needed. */
export async function requestWritePermission(handle) {
  if (!handle) return false;
  const options = { mode: 'readwrite' };
  try {
    if (typeof handle.queryPermission === 'function'
      && await handle.queryPermission(options) === 'granted') return true;
    if (typeof handle.requestPermission === 'function'
      && await handle.requestPermission(options) === 'granted') return true;
  } catch (_) {
    // A browser may refuse to prompt outside a user gesture; that is a "no"
    // for this attempt, not a broken handle.
  }
  return false;
}

/** Write `text` through `handle`; a failed write is aborted, never left half done. */
export async function writeFile(handle, text) {
  const stream = await handle.createWritable();
  try {
    await stream.write(text);
    await stream.close();
  } catch (err) {
    try { await stream.abort(); } catch (_) { /* the write already failed */ }
    throw err;
  }
}
