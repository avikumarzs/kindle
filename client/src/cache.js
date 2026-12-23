import { openDB } from 'idb';

const dbPromise = openDB('folioflip-cache', 1, {
  upgrade(db) {
    db.createObjectStore('epubs');
  },
});

export async function getCachedEpub(bookId) {
  return (await dbPromise).get('epubs', bookId);
}

export async function setCachedEpub(bookId, arrayBuffer) {
  return (await dbPromise).put('epubs', arrayBuffer, bookId);
}