const DB_NAME = "folioflip_library_db";
const DB_VERSION = 1;
const STORE_BOOKS = "books";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        const store = db.createObjectStore(STORE_BOOKS, { keyPath: "id" });
        store.createIndex("series", "series", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function withStore(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_BOOKS, mode);
        const store = tx.objectStore(STORE_BOOKS);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export function buildBookId(file) {
  return `${encodeURIComponent(file.name)}:${file.size}`;
}

export async function listLibraryBooks() {
  const rows = await withStore("readonly", (store) => store.getAll());
  return rows
    .map(({ blob, ...meta }) => meta)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getLibraryBookFile(id) {
  const record = await withStore("readonly", (store) => store.get(id));
  if (!record?.blob) return null;
  return new File([record.blob], record.fileName || "book.epub", {
    type: "application/epub+zip"
  });
}

export async function saveBookToLibrary(file, parsedMeta = {}) {
  const id = buildBookId(file);
  const existing = await withStore("readonly", (store) => store.get(id));
  const now = Date.now();

  const record = {
    id,
    title: parsedMeta.title || existing?.title || file.name.replace(/\.epub$/i, ""),
    fileName: file.name,
    size: file.size,
    chapterCount: parsedMeta.chapterCount ?? existing?.chapterCount ?? 0,
    series: existing?.series ?? "",
    seriesOrder: existing?.seriesOrder ?? null,
    progress: existing?.progress ?? {
      chapterIdx: 0,
      pageIdx: 0,
      pct: 0
    },
    addedAt: existing?.addedAt || now,
    updatedAt: now,
    blob: file
  };

  await withStore("readwrite", (store) => store.put(record));
  const { blob, ...meta } = record;
  return meta;
}

export async function updateBookSeries(id, series, seriesOrder = null) {
  const record = await withStore("readonly", (store) => store.get(id));
  if (!record) return null;

  record.series = (series || "").trim();
  record.seriesOrder =
    seriesOrder === "" || seriesOrder === null || Number.isNaN(Number(seriesOrder))
      ? null
      : Number(seriesOrder);
  record.updatedAt = Date.now();

  await withStore("readwrite", (store) => store.put(record));
  const { blob, ...meta } = record;
  return meta;
}

export async function updateBookProgress(id, progress) {
  const record = await withStore("readonly", (store) => store.get(id));
  if (!record) return;

  record.progress = {
    chapterIdx: progress.chapterIdx ?? 0,
    pageIdx: progress.pageIdx ?? 0,
    pct: progress.pct ?? 0
  };
  record.updatedAt = Date.now();
  await withStore("readwrite", (store) => store.put(record));
}

export async function deleteLibraryBook(id) {
  await withStore("readwrite", (store) => store.delete(id));
}