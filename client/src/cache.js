import { openDB } from 'idb';

const dbPromise = openDB('folioflip-cache', 2, {
  upgrade(db) {
    if (!db.objectStoreNames.contains('epubs')) {
      db.createObjectStore('epubs');
    }
    if (!db.objectStoreNames.contains('covers')) {
      db.createObjectStore('covers');
    }
  },
});

export async function getCachedEpub(bookId) {
  return (await dbPromise).get('epubs', bookId);
}

export async function setCachedEpub(bookId, arrayBuffer) {
  return (await dbPromise).put('epubs', arrayBuffer, bookId);
}

export async function deleteCachedEpub(bookId) {
  return (await dbPromise).delete('epubs', bookId);
}

export async function getCachedCover(bookId) {
  const entry = await (await dbPromise).get('covers', bookId);
  if (!entry) return null;
  if (typeof entry === 'string') {
    return { dataUrl: entry, fileName: 'cover-image.jpg' };
  }
  return entry;
}

export async function setCachedCover(bookId, entry) {
  const payload = typeof entry === 'string'
    ? { dataUrl: entry, fileName: 'cover-image.jpg' }
    : entry;
  return (await dbPromise).put('covers', payload, bookId);
}

export async function deleteCachedCover(bookId) {
  return (await dbPromise).delete('covers', bookId);
}