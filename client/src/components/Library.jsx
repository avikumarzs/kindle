import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { setCachedEpub } from '../cache';
import { sha256Hex } from '../hash';

export default function Library({ onOpenBook, onLogout }) {
  const [books, setBooks] = useState([]);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [status, setStatus] = useState('');
  const [uploading, setUploading] = useState(false);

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

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setStatus('Hashing EPUB...');

    try {
      const buffer = await file.arrayBuffer();
      const contentHash = await sha256Hex(buffer);

      const fallbackTitle = file.name.replace(/\.epub$/i, '');
      const initRes = await apiFetch('/api/books/init-upload', {
        method: 'POST',
        body: JSON.stringify({
          contentHash,
          title: title.trim() || fallbackTitle,
          author: author.trim() || 'Unknown',
          fileSizeBytes: buffer.byteLength,
          seriesId: null,
          volumeNumber: null,
        }),
      });

      const bookId = initRes.book._id;

      if (initRes.deduplicated) {
        await setCachedEpub(bookId, buffer);
        setStatus('Book already exists in your library (deduplicated).');
      } else {
        setStatus('Uploading to Backblaze B2...');
        const uploadRes = await fetch(initRes.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/epub+zip' },
          body: buffer,
        });

        if (!uploadRes.ok) {
          throw new Error(`B2 upload failed (${uploadRes.status}). Check bucket CORS rules if blocked.`);
        }

        await apiFetch(`/api/books/${bookId}/complete-upload`, { method: 'POST' });
        await setCachedEpub(bookId, buffer);
        setStatus('Upload complete!');
      }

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
          {books.map((book) => (
            <li
              key={book._id}
              style={{
                border: '1px solid #ddd',
                borderRadius: 8,
                padding: 12,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <strong>{book.title}</strong>
                <div style={{ fontSize: 13, color: '#555' }}>
                  {book.author} · {book.uploadStatus}
                </div>
              </div>
              <button
                disabled={book.uploadStatus !== 'ready'}
                onClick={() => onOpenBook(book)}
              >
                Read
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}