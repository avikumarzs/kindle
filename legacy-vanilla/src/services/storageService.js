const STORAGE_PREFIX = "folioflip:v3:";

export function getBookKey(file) {
  return `${STORAGE_PREFIX}${encodeURIComponent(file.name)}:${file.size}`;
}

export function loadBookmark(bookId) {
  if (!bookId) return null;
  try {
    return JSON.parse(localStorage.getItem(bookId) || "null");
  } catch {
    return null;
  }
}

export function saveBookmark(bookId, data) {
  if (!bookId) return;
  try {
    localStorage.setItem(bookId, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}