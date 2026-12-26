import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, getToken } from '../api';
import { deleteCachedCover, getCachedCover, setCachedCover, setCachedEpub } from '../cache';
import { sha256Hex } from '../hash';

const THEME_KEY = 'folioflip_theme';

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read cover image.'));
    reader.readAsDataURL(file);
  });
}

function renderCroppedCover(src, zoom, offsetX, offsetY, width = 480, height = 720) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas unavailable.'));

      const baseScale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const drawW = img.naturalWidth * baseScale * zoom;
      const drawH = img.naturalHeight * baseScale * zoom;
      const dx = (width - drawW) / 2 + (offsetX / 100) * (width * 0.5);
      const dy = (height - drawH) / 2 + (offsetY / 100) * (height * 0.5);

      ctx.fillStyle = '#0c0e12';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, dx, dy, drawW, drawH);
      resolve(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => reject(new Error('Could not load image for cropping.'));
    img.src = src;
  });
}

function uploadWithProgress(url, formData, token, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.min(92, Math.round((event.loaded / event.total) * 92)));
      }
    };

    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || `Upload failed (${xhr.status}).`));
    };

    xhr.onerror = () => reject(new Error('Network error during EPUB upload.'));
    xhr.send(formData);
  });
}

export default function Library({ onOpenBook, onLogout }) {
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || 'dark');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);

  const [books, setBooks] = useState([]);
  const [covers, setCovers] = useState({});
  const [seriesList, setSeriesList] = useState([]);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [seriesInput, setSeriesInput] = useState('');
  const [volumeInput, setVolumeInput] = useState('');
  const [uploadCover, setUploadCover] = useState(null); // { dataUrl, fileName }

  const [search, setSearch] = useState('');
  const [groupBySeries, setGroupBySeries] = useState(true);
  const [collapsedSeries, setCollapsedSeries] = useState({});
  const [menuBookId, setMenuBookId] = useState(null);

  const [status, setStatus] = useState('');
  const [uploadPct, setUploadPct] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  // Instagram-style cover editor modal state
  const [cropTarget, setCropTarget] = useState(null); // 'upload' | 'edit'
  const [cropDraft, setCropDraft] = useState({ src: '', fileName: '', zoom: 1, x: 0, y: 0 });
  const [draggingCrop, setDraggingCrop] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });

  const [editBook, setEditBook] = useState(null);
  const [editForm, setEditForm] = useState({
    title: '',
    author: '',
    seriesName: '',
    volumeNumber: '',
    cover: null,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const fileInputRef = useRef(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!menuBookId) return;
    const close = () => setMenuBookId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuBookId]);

  const seriesById = useMemo(() => {
    const map = new Map();
    for (const s of seriesList) {
      map.set(String(s._id), s.name);
    }
    return map;
  }, [seriesList]);

  function getSeriesName(book) {
    if (book.seriesName && String(book.seriesName).trim()) return String(book.seriesName).trim();
    if (book.seriesId) {
      const id = typeof book.seriesId === 'object' ? book.seriesId._id || book.seriesId.id : book.seriesId;
      if (book.seriesId?.name) return book.seriesId.name;
      return seriesById.get(String(id)) || '';
    }
    return '';
  }

  async function loadLibrary() {
    try {
      const [booksData, seriesData] = await Promise.all([
        apiFetch('/api/books'),
        apiFetch('/api/series').catch(() => []),
      ]);
      const list = Array.isArray(booksData) ? booksData : [];
      setBooks(list);
      setSeriesList(Array.isArray(seriesData) ? seriesData : []);

      const entries = await Promise.all(
        list.map(async (b) => [b._id, await getCachedCover(b._id)]),
      );
      const map = {};
      for (const [id, entry] of entries) {
        if (entry?.dataUrl) map[id] = entry;
      }
      setCovers(map);
    } catch (err) {
      setStatus(err.message);
    }
  }

  useEffect(() => {
    loadLibrary();
  }, []);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return books;
    return books.filter((b) => {
      const sName = getSeriesName(b);
      return (
        b.title?.toLowerCase().includes(q)
        || b.author?.toLowerCase().includes(q)
        || sName.toLowerCase().includes(q)
      );
    });
  }, [books, search, seriesById]);

  const groupedSeries = useMemo(() => {
    const groups = new Map();
    for (const book of filteredBooks) {
      const groupName = getSeriesName(book) || 'Standalone';
      if (!groups.has(groupName)) groups.set(groupName, []);
      groups.get(groupName).push(book);
    }
    return Array.from(groups.entries())
      .sort(([a], [b]) => (a === 'Standalone' ? 1 : b === 'Standalone' ? -1 : a.localeCompare(b)))
      .map(([name, items]) => ({
        name,
        items: items.sort((x, y) => {
          if (x.volumeNumber != null && y.volumeNumber != null) return x.volumeNumber - y.volumeNumber;
          if (x.volumeNumber != null) return -1;
          if (y.volumeNumber != null) return 1;
          return x.title.localeCompare(y.title);
        }),
      }));
  }, [filteredBooks, seriesById]);

  async function beginCrop(file, target) {
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    setCropTarget(target);
    setCropDraft({ src: dataUrl, fileName: file.name, zoom: 1, x: 0, y: 0 });
  }

  async function applyCrop() {
    const croppedUrl = await renderCroppedCover(
      cropDraft.src,
      cropDraft.zoom,
      cropDraft.x,
      cropDraft.y,
    );
    const entry = { dataUrl: croppedUrl, fileName: cropDraft.fileName || 'cover.jpg' };
    if (cropTarget === 'upload') setUploadCover(entry);
    if (cropTarget === 'edit') setEditForm((prev) => ({ ...prev, cover: entry }));
    setCropTarget(null);
  }

  function openEditModal(book) {
    setEditBook(book);
    setEditForm({
      title: book.title || '',
      author: book.author || '',
      seriesName: getSeriesName(book),
      volumeNumber: book.volumeNumber != null ? String(book.volumeNumber) : '',
      cover: covers[book._id] || null,
    });
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editBook) return;
    setSavingEdit(true);
    try {
      const parsedVol = editForm.volumeNumber.trim() === '' ? null : Number(editForm.volumeNumber);
      const res = await apiFetch(`/api/books/${editBook._id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editForm.title.trim(),
          author: editForm.author.trim(),
          seriesName: editForm.seriesName.trim(),
          volumeNumber: parsedVol,
        }),
      });

      if (editForm.cover?.dataUrl) await setCachedCover(editBook._id, editForm.cover);
      else await deleteCachedCover(editBook._id);

      if (res?.book?.seriesId && editForm.seriesName.trim()) {
        setSeriesList((prev) => {
          const exists = prev.some((s) => String(s._id) === String(res.book.seriesId));
          return exists ? prev : [...prev, { _id: res.book.seriesId, name: editForm.seriesName.trim() }];
        });
      }

      setEditBook(null);
      setStatus('Book details saved.');
      await loadLibrary();
    } catch (err) {
      setStatus(err.message);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(book) {
    if (!window.confirm(`Delete "${book.title}" from your library?`)) return;
    setDeletingId(book._id);
    setStatus(`Deleting "${book.title}"...`);
    try {
      await apiFetch(`/api/books/${book._id}`, { method: 'DELETE' });
      await deleteCachedCover(book._id);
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
    setUploadPct(5);
    setStatus('Computing SHA-256 checksum...');
    try {
      const buffer = await file.arrayBuffer();
      const contentHash = await sha256Hex(buffer);
      const resolvedTitle = title.trim() || file.name.replace(/\.epub$/i, '');
      const resolvedAuthor = author.trim() || 'Unknown';
      const parsedVol = volumeInput.trim() === '' ? null : Number(volumeInput);

      const formData = new FormData();
      formData.append('file', file);
      formData.append('contentHash', contentHash);
      formData.append('title', resolvedTitle);
      formData.append('author', resolvedAuthor);
      if (seriesInput.trim()) formData.append('seriesName', seriesInput.trim());
      if (parsedVol !== null && Number.isFinite(parsedVol)) formData.append('volumeNumber', String(parsedVol));

      const baseUrl = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || 'http://127.0.0.1:3000';
      const token = typeof getToken === 'function' ? getToken() : null;
      const data = await uploadWithProgress(`${baseUrl}/api/books/upload`, formData, token, (pct) => {
        setUploadPct(pct);
        setStatus(pct >= 90 ? 'Storing object in Backblaze B2...' : `Uploading EPUB... ${pct}%`);
      });

      const bookId = data.book?._id;
      if (bookId) {
        await setCachedEpub(bookId, buffer);
        if (uploadCover?.dataUrl) await setCachedCover(bookId, uploadCover);
      }

      setTitle('');
      setAuthor('');
      setSeriesInput('');
      setVolumeInput('');
      setUploadCover(null);
      setUploadOpen(false);
      await loadLibrary();
      setStatus(data.deduplicated ? 'Already in library (deduplicated).' : 'Upload complete.');
    } catch (err) {
      setStatus(err.message);
    } finally {
      setUploading(false);
      setUploadPct(null);
      e.target.value = '';
    }
  }

  function renderBookCard(book) {
    const isDeleting = deletingId === book._id;
    const isReady = book.uploadStatus === 'ready';
    const cover = covers[book._id];
    const seriesLabel = getSeriesName(book);
    const menuOpen = menuBookId === book._id;

    return (
      <li key={book._id} className="ff-book-card">
        <div
          className={`ff-book-open-area ${isReady && !isDeleting ? 'ff-book-openable' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setMenuBookId((prev) => (prev === book._id ? null : book._id));
          }}
        >
          <div className="ff-book-cover-box">
            {cover?.dataUrl ? (
              <img src={cover.dataUrl} alt={book.title} />
            ) : (
              <span>{book.volumeNumber != null ? `#${book.volumeNumber}` : (book.title || 'B')[0].toUpperCase()}</span>
            )}
          </div>
          <div className="ff-book-body">
            <div className="ff-book-title" title={book.title}>{book.title}</div>
            <div className="ff-book-author">{book.author}</div>
            <div className="ff-book-meta">
              <span className={`ff-badge ${isReady ? 'ff-badge-ready' : 'ff-badge-pending'}`}>
                {book.uploadStatus}
              </span>
              {seriesLabel && <span>{seriesLabel}</span>}
              {book.volumeNumber != null && <span>· V{book.volumeNumber}</span>}
            </div>
          </div>
        </div>

        {menuOpen && (
          <div className="ff-card-menu" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="ff-card-menu-item"
              disabled={!isReady || isDeleting}
              onClick={() => {
                setMenuBookId(null);
                onOpenBook(book);
              }}
            >
              Read book
            </button>
            <button
              type="button"
              className="ff-card-menu-item"
              disabled={isDeleting}
              onClick={() => {
                setMenuBookId(null);
                openEditModal(book);
              }}
            >
              Edit details
            </button>
            <button
              type="button"
              className="ff-card-menu-item ff-card-menu-danger"
              disabled={isDeleting || uploading}
              onClick={() => {
                setMenuBookId(null);
                handleDelete(book);
              }}
            >
              {isDeleting ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        )}
      </li>
    );
  }

  return (
    <div className="ff-page">
      <header className="ff-topbar">
        <div className="ff-brand">
          <img src="/icon.svg" alt="FolioFlip" className="ff-brand-icon" />
          <strong style={{ fontSize: 16 }}>FolioFlip</strong>
        </div>

        <div className="ff-topbar-actions">
          {installPrompt && (
            <button
              type="button"
              className="ff-icon-btn ff-icon-btn-accent"
              title="Install FolioFlip app"
              aria-label="Install FolioFlip app"
              onClick={async () => {
                installPrompt.prompt();
                await installPrompt.userChoice.catch(() => null);
                setInstallPrompt(null);
              }}
            >
              📲
            </button>
          )}
          <button
            type="button"
            className="ff-icon-btn ff-icon-btn-accent"
            title={uploadOpen ? 'Close upload drawer' : 'Upload EPUB'}
            aria-label={uploadOpen ? 'Close upload drawer' : 'Upload EPUB'}
            onClick={() => setUploadOpen((o) => !o)}
          >
            {uploadOpen ? '✕' : '⬆️'}
          </button>
          <button
            type="button"
            className="ff-icon-btn"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
          <button type="button" className="ff-logout-text" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>

      {uploadOpen && (
        <section className="ff-upload-drawer">
          <div className="ff-upload-drawer-inner">
            <div className="ff-upload-grid">
              <input className="ff-input" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} disabled={uploading} />
              <input className="ff-input" placeholder="Author (optional)" value={author} onChange={(e) => setAuthor(e.target.value)} disabled={uploading} />
              <input className="ff-input" list="ff-series-list" placeholder="Series name (optional)" value={seriesInput} onChange={(e) => setSeriesInput(e.target.value)} disabled={uploading} />
              <datalist id="ff-series-list">
                {seriesList.map((s) => <option key={s._id} value={s.name} />)}
              </datalist>
              <input className="ff-input" type="number" min="0" step="any" placeholder="Vol #" value={volumeInput} onChange={(e) => setVolumeInput(e.target.value)} disabled={uploading} />
              <button className="ff-btn ff-btn-primary" type="button" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                {uploading ? 'Uploading...' : 'Select EPUB'}
              </button>
              <input ref={fileInputRef} className="ff-file-input" type="file" accept=".epub,application/epub+zip" onChange={handleFileChange} disabled={uploading} />
            </div>

            <div style={{ marginTop: 10, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <label className="ff-btn" style={{ cursor: 'pointer' }}>
                {uploadCover ? `Cover: ${uploadCover.fileName}` : 'Upload & Crop Cover'}
                <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => beginCrop(e.target.files?.[0], 'upload')} />
              </label>
              {uploadCover && (
                <button className="ff-btn ff-btn-ghost" type="button" onClick={() => setUploadCover(null)}>
                  Clear Cover
                </button>
              )}
              {status && <span className="ff-book-meta">{status}</span>}
            </div>

            {uploadPct !== null && (
              <div className="ff-progress-track">
                <div className="ff-progress-fill" style={{ width: `${uploadPct}%` }} />
              </div>
            )}
          </div>
        </section>
      )}

      <main className="ff-container">
        {!uploadOpen && status && (
          <div className="ff-alert ff-alert-info" style={{ marginBottom: 16 }}>{status}</div>
        )}

        <div className="ff-toolbar">
          <div className="ff-search-wrap">
            <input className="ff-input" type="search" placeholder="Search title, author, or series..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="ff-toolbar-right">
            <div className="ff-view-tabs">
              <button type="button" className={`ff-tab ${groupBySeries ? 'ff-tab-active' : ''}`} onClick={() => setGroupBySeries(true)}>By Series</button>
              <button type="button" className={`ff-tab ${!groupBySeries ? 'ff-tab-active' : ''}`} onClick={() => setGroupBySeries(false)}>All Books</button>
            </div>
            <span className="ff-count">{filteredBooks.length} books</span>
          </div>
        </div>

        {filteredBooks.length === 0 ? (
          <div className="ff-empty">No books found. Click <strong>⬆️</strong> in the navbar to upload an EPUB.</div>
        ) : !groupBySeries ? (
          <ul className="ff-book-grid">{filteredBooks.map(renderBookCard)}</ul>
        ) : (
          groupedSeries.map((group) => {
            const collapsed = Boolean(collapsedSeries[group.name]);
            return (
              <section key={group.name} className="ff-series-group">
                <button type="button" className="ff-series-header" onClick={() => setCollapsedSeries((p) => ({ ...p, [group.name]: !p[group.name] }))}>
                  <strong>{collapsed ? '▸' : '▾'} {group.name}</strong>
                  <span className="ff-book-meta">{group.items.length} books</span>
                </button>
                {!collapsed && <ul className="ff-book-grid">{group.items.map(renderBookCard)}</ul>}
              </section>
            );
          })
        )}
      </main>

      {editBook && (
        <div className="ff-modal-backdrop" onClick={() => setEditBook(null)}>
          <div className="ff-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Edit Book</h3>
            <form onSubmit={handleSaveEdit} className="ff-form">
              <label className="ff-label">
                Title
                <input className="ff-input" value={editForm.title} onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))} required />
              </label>
              <label className="ff-label">
                Author
                <input className="ff-input" value={editForm.author} onChange={(e) => setEditForm((f) => ({ ...f, author: e.target.value }))} required />
              </label>
              <label className="ff-label">
                Series Name
                <input className="ff-input" list="ff-series-list" placeholder="Optional" value={editForm.seriesName} onChange={(e) => setEditForm((f) => ({ ...f, seriesName: e.target.value }))} />
              </label>
              <label className="ff-label">
                Chronological Number in Series
                <input className="ff-input" type="number" min="0" step="any" placeholder="Optional" value={editForm.volumeNumber} onChange={(e) => setEditForm((f) => ({ ...f, volumeNumber: e.target.value }))} />
              </label>
              <div className="ff-label">
                <span>Cover Image</span>
                <div className="ff-cover-status-row">
                  <span className="ff-book-meta">
                    {editForm.cover?.dataUrl
                      ? `Stored in IndexedDB (covers): ${editForm.cover.fileName || 'cover.jpg'}`
                      : 'No custom cover attached'}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <label className="ff-btn" style={{ cursor: 'pointer' }}>
                      {editForm.cover?.dataUrl ? 'Replace & Crop' : 'Choose & Crop'}
                      <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => beginCrop(e.target.files?.[0], 'edit')} />
                    </label>
                    {editForm.cover?.dataUrl && (
                      <button type="button" className="ff-btn ff-btn-ghost" onClick={() => setEditForm((f) => ({ ...f, cover: null }))}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="ff-modal-actions">
                <button type="button" className="ff-btn ff-btn-ghost" onClick={() => setEditBook(null)}>Cancel</button>
                <button type="submit" className="ff-btn ff-btn-primary" disabled={savingEdit}>
                  {savingEdit ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cropTarget && (
        <div className="ff-modal-backdrop" onClick={() => setCropTarget(null)}>
          <div className="ff-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Adjust Cover Framing</h3>
            <div
              className="ff-crop-viewport"
              onMouseDown={(e) => {
                setDraggingCrop(true);
                dragStartRef.current = { x: e.clientX, y: e.clientY, ox: cropDraft.x, oy: cropDraft.y };
              }}
              onMouseMove={(e) => {
                if (!draggingCrop) return;
                const dx = ((e.clientX - dragStartRef.current.x) / 220) * 100;
                const dy = ((e.clientY - dragStartRef.current.y) / 330) * 100;
                setCropDraft((d) => ({
                  ...d,
                  x: Math.max(-60, Math.min(60, dragStartRef.current.ox + dx)),
                  y: Math.max(-60, Math.min(60, dragStartRef.current.oy + dy)),
                }));
              }}
              onMouseUp={() => setDraggingCrop(false)}
              onMouseLeave={() => setDraggingCrop(false)}
            >
              <img
                src={cropDraft.src}
                alt="Crop preview"
                draggable={false}
                style={{
                  transform: `translate(${cropDraft.x}%, ${cropDraft.y}%) scale(${cropDraft.zoom})`,
                }}
              />
            </div>
            <label className="ff-label" style={{ marginTop: 12 }}>
              Zoom ({cropDraft.zoom.toFixed(2)}x)
              <input
                type="range"
                min="1"
                max="2.5"
                step="0.05"
                value={cropDraft.zoom}
                onChange={(e) => setCropDraft((d) => ({ ...d, zoom: Number(e.target.value) }))}
              />
            </label>
            <div className="ff-modal-actions">
              <button type="button" className="ff-btn ff-btn-ghost" onClick={() => setCropTarget(null)}>Cancel</button>
              <button type="button" className="ff-btn ff-btn-primary" onClick={applyCrop}>Use Cover</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}