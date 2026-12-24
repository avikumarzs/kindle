import { useEffect, useState } from 'react';
import { apiFetch, getToken } from '../api';
import { setCachedEpub } from '../cache';
import { sha256Hex } from '../hash';

export default function Library({ onOpenBook, onLogout }) {
  const [books, setBooks] = useState([]);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [status, setStatus] = useState('');
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  async function loadBooks() {
    try {
      const data = await apiFetch('/api/books');
      setBooks(Array.isArray(data) ? data : []);
    } catch (err) {
      setStatus(err.message);
    }
  }

  useEffect(() => {
    loadBooks();
  }, []);

  async function handleDelete(book) {
    if (!window.confirm(`Delete "${book.title}" from your library?`)) {
      return;
    }

    setDeletingId(book._id);
    setStatus(`Deleting "${book.title}"...`);

    try {
      await apiFetch(`/api/books/${book._id}`, { method: 'DELETE' });
      setBooks((prev) => prev.filter((item) => item._id !== book._id));
      setStatus('Book deleted.');
    } catch (err) {
      setStatus(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setStatus('Hashing EPUB...');

    try {
      const buffer = await file.arrayBuffer();
      const contentHash = await sha256Hex(buffer);

      const fallbackTitle = file.name.replace(/\.epub$/i, '');
      const resolvedTitle = title.trim() || fallbackTitle;
      const resolvedAuthor = author.trim() || 'Unknown';

      const formData = new FormData();
      formData.append('file', file);
      formData.append('contentHash', contentHash);
      formData.append('title', resolvedTitle);
      formData.append('author', resolvedAuthor);

      setStatus('Uploading EPUB...');

      const baseUrl = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || 'http://127.0.0.1:3000';
      const token = typeof getToken === 'function' ? getToken() : null;
      const res = await fetch(`${baseUrl}/api/books/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Upload failed (${res.status}).`);
      }

      const bookId = data.book?._id;
      if (bookId) {
        await setCachedEpub(bookId, buffer);
      }

      setStatus(
        data.deduplicated
          ? 'Book already exists in your library (deduplicated).'
          : 'Upload complete!',
      );

      setTitle('');
      setAuthor('');
      await loadBooks();
    } catch (err) {
      setStatus(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  return (
    <div style={{ maxWidth: 720, margin: '32px auto', fontFamily: 'sans-serif', padding: '0 16px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Your Library</h2>
        <button onClick={onLogout}>Log Out</button>
      </header>

      <section style={{ border: '1px solid #ddd', padding: 16, borderRadius: 8, marginBottom: 24 }}>
        <h3 style={{ marginTop: 0 }}>Add EPUB</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <input
            type="text"
            placeholder="Title (optional, defaults to filename)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={uploading}
          />
          <input
            type="text"
            placeholder="Author (optional)"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            disabled={uploading}
          />
        </div>
        <input
          type="file"
          accept=".epub,application/epub+zip"
          onChange={handleFileChange}
          disabled={uploading}
        />
        {status && <p style={{ marginBottom: 0 }}>{status}</p>}
      </section>

      {books.length === 0 ? (
        <p>No books yet.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 10 }}>
          {books.map((book) => {
            const isDeleting = deletingId === book._id;
            return (
              <li
                key={book._id}
                style={{
                  border: '1px solid #ddd',
                  borderRadius: 8,
                  padding: 12,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong>{book.title}</strong>
                  <div style={{ fontSize: 13, color: '#555' }}>
                    {book.author} · {book.uploadStatus}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                  <button
                    disabled={book.uploadStatus !== 'ready' || isDeleting}
                    onClick={() => onOpenBook(book)}
                  >
                    Read
                  </button>
                  <button
                    disabled={isDeleting || uploading}
                    onClick={() => handleDelete(book)}
                  >
                    {isDeleting ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}