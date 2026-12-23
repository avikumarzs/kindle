import { useEffect, useRef, useState } from 'react';
import ePub from 'epubjs';
import { apiFetch } from '../api';
import { getCachedEpub, setCachedEpub } from '../cache';

export default function Reader({ book, onBack }) {
  const viewerRef = useRef(null);
  const renditionRef = useRef(null);
  const revRef = useRef(1);
  const latestAnchorRef = useRef(null);
  const dirtyRef = useRef(false);
  const [status, setStatus] = useState('Loading book...');

  async function flushProgress() {
    if (!dirtyRef.current || !latestAnchorRef.current) return;
    dirtyRef.current = false;

    const nextRev = revRef.current + 1;
    try {
      const res = await apiFetch(`/api/progress/${book._id}`, {
        method: 'PUT',
        body: JSON.stringify({
          anchor: latestAnchorRef.current,
          rev: nextRev,
          clientUpdatedAt: new Date().toISOString(),
          deviceId: navigator.userAgent.slice(0, 40),
        }),
      });
      revRef.current = res.progress.rev;
    } catch (err) {
      if (err.status === 409 && err.data?.serverRev) {
        revRef.current = err.data.serverRev;
      } else {
        dirtyRef.current = true;
      }
    }
  }

  useEffect(() => {
    let bookInstance;
    let timer;
    let cancelled = false;

    async function init() {
      let buffer = await getCachedEpub(book._id);
      if (!buffer) {
        const { downloadUrl } = await apiFetch(`/api/books/${book._id}/download-url`);
        const fileRes = await fetch(downloadUrl);
        buffer = await fileRes.arrayBuffer();
        await setCachedEpub(book._id, buffer);
      }

      const { progress } = await apiFetch(`/api/progress/${book._id}`);
      if (progress?.rev) revRef.current = progress.rev;

      if (cancelled || !viewerRef.current) return;

      bookInstance = ePub(buffer);
      const rendition = bookInstance.renderTo(viewerRef.current, {
        width: '100%',
        height: '80vh',
        spread: 'none',
      });
      renditionRef.current = rendition;

      await rendition.display(progress?.anchor?.cfi || undefined);
      setStatus('');

      rendition.on('relocated', (location) => {
        const start = location?.start;
        if (!start) return;
        latestAnchorRef.current = {
          chapterIdx: start.index ?? 0,
          fraction: 0,
          cfi: start.cfi,
          pct: Math.round((start.percentage || 0) * 1000) / 10,
        };
        dirtyRef.current = true;
      });

      timer = setInterval(flushProgress, 15000);
    }

    init().catch((err) => setStatus(err.message));

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushProgress();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      flushProgress();
      bookInstance?.destroy();
    };
  }, [book._id]);

  return (
    <div>
      <header style={{ display: 'flex', gap: 12, marginBottom: 8 }}>
        <button onClick={() => { flushProgress(); onBack(); }}>Back</button>
        <strong>{book.title}</strong>
        <button onClick={() => renditionRef.current?.prev()}>Prev</button>
        <button onClick={() => renditionRef.current?.next()}>Next</button>
      </header>
      {status && <p>{status}</p>}
      <div ref={viewerRef} />
    </div>
  );
}