import { useEffect, useRef, useState } from 'react';
import ePub from 'epubjs';
import { apiFetch } from '../api';
import { getCachedEpub, setCachedEpub } from '../cache';

const VIEW_MODES = {
  dark: { label: 'Dark', desc: 'Balanced slate dark mode', bg: '#12151c', fg: '#dce2ec', link: '#8ca9ff' },
  kindle: { label: 'Kindle', desc: 'Warm e-ink parchment tone', bg: '#e8e2d2', fg: '#23201b', link: '#5b462a' },
  sepia: { label: 'Sepia', desc: 'Soft amber reading surface', bg: '#f4edd9', fg: '#3b2f20', link: '#7c4d12' },
  paper: { label: 'Paper', desc: 'Crisp daylight editorial white', bg: '#ffffff', fg: '#181a1f', link: '#2b59c3' },
  oled: { label: 'OLED', desc: 'Pure pitch-black for night reading', bg: '#000000', fg: '#e2e6ee', link: '#7c9cff' },
};

function flattenToc(items = [], depth = 0) {
  const rows = [];
  for (const item of items) {
    rows.push({
      id: item.id || item.href,
      label: (item.label || '').trim() || 'Untitled Section',
      href: item.href,
      depth,
      hasChildren: Array.isArray(item.subitems) && item.subitems.length > 0,
    });
    if (Array.isArray(item.subitems) && item.subitems.length > 0) {
      rows.push(...flattenToc(item.subitems, depth + 1));
    }
  }
  return rows;
}

function clampRatio(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  const ratio = raw > 1 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, ratio));
}

export default function Reader({ book, onBack }) {
  const viewerRef = useRef(null);
  const bookRef = useRef(null);
  const renditionRef = useRef(null);
  const revRef = useRef(1);
  const latestAnchorRef = useRef(null);
  const currentCfiRef = useRef(null);
  const dirtyRef = useRef(false);
  const initializedRef = useRef(false);
  const flushTimeoutRef = useRef(null);

  const [viewMode, setViewMode] = useState('dark');
  const [spreadMode, setSpreadMode] = useState('none');
  const [fontSize, setFontSize] = useState(106);
  const [flipClass, setFlipClass] = useState('');

  const [statusText, setStatusText] = useState('Loading book...');
  const [syncState, setSyncState] = useState('idle');
  const [loadingOverlay, setLoadingOverlay] = useState(true);
  const [progressRatio, setProgressRatio] = useState(0);
  const [chapterLabel, setChapterLabel] = useState('');

  const [tocOpen, setTocOpen] = useState(false);
  const [tocSearch, setTocSearch] = useState('');
  const [tocItems, setTocItems] = useState([]);
  const [activeHref, setActiveHref] = useState('');
  const [themeModalOpen, setThemeModalOpen] = useState(false);

  function triggerFlip(direction) {
    setFlipClass('');
    requestAnimationFrame(() => {
      setFlipClass(direction === 'prev' ? 'ff-flip-prev' : 'ff-flip-next');
    });
  }

  function goPrev() {
    triggerFlip('prev');
    renditionRef.current?.prev();
  }

  function goNext() {
    triggerFlip('next');
    renditionRef.current?.next();
  }

  async function flushProgress() {
    if (flushTimeoutRef.current) {
      clearTimeout(flushTimeoutRef.current);
      flushTimeoutRef.current = null;
    }
    if (!dirtyRef.current || !latestAnchorRef.current) return;
    dirtyRef.current = false;
    setSyncState('syncing');
    setStatusText('Syncing...');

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
      revRef.current = res?.progress?.rev ?? nextRev;
      setSyncState('synced');
      setStatusText('Saved');
    } catch (err) {
      if (err?.status === 409 && err?.data?.serverRev) {
        revRef.current = err.data.serverRev;
        setSyncState('synced');
        setStatusText('Synced');
      } else {
        dirtyRef.current = true;
        setSyncState('idle');
        setStatusText('Pending sync');
      }
    }
  }

  function scheduleFlush() {
    if (flushTimeoutRef.current) clearTimeout(flushTimeoutRef.current);
    flushTimeoutRef.current = setTimeout(() => {
      flushProgress();
    }, 1200);
  }

  function applyThemeToRendition(rendition, mode, size) {
    if (!rendition?.themes) return;
    const palette = VIEW_MODES[mode] || VIEW_MODES.dark;
    rendition.themes.register(mode, {
      body: {
        background: `${palette.bg} !important`,
        color: `${palette.fg} !important`,
        'font-family': 'Georgia, "Times New Roman", serif !important',
        'line-height': '1.72 !important',
        padding: '24px 36px !important',
      },
      a: {
        color: `${palette.link} !important`,
      },
    });
    rendition.themes.select(mode);
    rendition.themes.fontSize(`${size}%`);
  }

  useEffect(() => {
    applyThemeToRendition(renditionRef.current, viewMode, fontSize);
  }, [viewMode, fontSize]);

  useEffect(() => {
    const rendition = renditionRef.current;
    const bookInstance = bookRef.current;
    if (!rendition || !bookInstance) return;

    const targetSpread = spreadMode === 'auto' ? 'auto' : 'none';
    rendition.spread(targetSpread, 900);
    const anchor = currentCfiRef.current || latestAnchorRef.current?.cfi;
    if (anchor) {
      rendition.display(anchor).catch(() => {});
    }
  }, [spreadMode]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'ArrowLeft') goPrev();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'Escape') {
        setTocOpen(false);
        setThemeModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    let bookInstance;
    let timer;
    let cancelled = false;
    initializedRef.current = false;

    async function init() {
      setLoadingOverlay(true);
      setStatusText('Fetching EPUB...');

      let buffer = await getCachedEpub(book._id);
      if (!buffer) {
        const { downloadUrl } = await apiFetch(`/api/books/${book._id}/download-url`);
        const fileRes = await fetch(downloadUrl);
        buffer = await fileRes.arrayBuffer();
        await setCachedEpub(book._id, buffer);
      }

      const progressRes = await apiFetch(`/api/progress/${book._id}`).catch(() => ({}));
      const progress = progressRes?.progress;
      if (progress?.rev) revRef.current = progress.rev;
      if (typeof progress?.anchor?.pct === 'number') {
        setProgressRatio(clampRatio(progress.anchor.pct));
      }
      if (progress?.anchor?.cfi) {
        currentCfiRef.current = progress.anchor.cfi;
      }

      if (cancelled || !viewerRef.current) return;

      bookInstance = ePub(buffer);
      bookRef.current = bookInstance;

      const nav = await bookInstance.loaded.navigation;
      const flatToc = flattenToc(nav?.toc || []);
      if (!cancelled) {
        setTocItems(flatToc);
        if (flatToc[0]?.label) setChapterLabel(flatToc[0].label);
      }

      const rendition = bookInstance.renderTo(viewerRef.current, {
        width: '100%',
        height: '100%',
        spread: spreadMode === 'auto' ? 'auto' : 'none',
        manager: 'default',
      });
      renditionRef.current = rendition;

      applyThemeToRendition(rendition, viewMode, fontSize);

      await rendition.display(progress?.anchor?.cfi || undefined);
      if (!cancelled) {
        initializedRef.current = true;
        dirtyRef.current = false;
        setLoadingOverlay(false);
        setSyncState('synced');
        setStatusText('Saved');
      }

      bookInstance.ready
        .then(() => bookInstance.locations.generate(1600))
        .then(() => {
          if (cancelled || !renditionRef.current?.currentLocation) return;
          const loc = renditionRef.current.currentLocation();
          const cfi = loc?.start?.cfi;
          if (cfi) {
            setProgressRatio(clampRatio(bookInstance.locations.percentageFromCfi(cfi)));
          }
        })
        .catch(() => {});

      rendition.on('relocated', (location) => {
        const start = location?.start;
        if (!start) return;

        if (start.cfi) currentCfiRef.current = start.cfi;

        const baseHref = (start.href || '').split('#')[0];
        if (baseHref) {
          setActiveHref(baseHref);
          const matched = flatToc.find((item) => (item.href || '').split('#')[0] === baseHref);
          if (matched) setChapterLabel(matched.label);
        }

        const ratio =
          start.cfi && bookInstance.locations?.length()
            ? clampRatio(bookInstance.locations.percentageFromCfi(start.cfi))
            : clampRatio(start.percentage);

        setProgressRatio(ratio);
        latestAnchorRef.current = {
          chapterIdx: start.index ?? 0,
          fraction: 0,
          cfi: start.cfi,
          pct: Math.round(ratio * 1000) / 10,
        };

        if (!initializedRef.current) return;
        dirtyRef.current = true;
        setSyncState('idle');
        setStatusText('Saving...');
        scheduleFlush();
      });

      timer = setInterval(flushProgress, 15000);
    }

    init().catch((err) => {
      if (!cancelled) {
        setLoadingOverlay(false);
        setStatusText(err.message);
      }
    });

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushProgress();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (flushTimeoutRef.current) clearTimeout(flushTimeoutRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      flushProgress();
      bookInstance?.destroy();
      bookRef.current = null;
      renditionRef.current = null;
    };
  }, [book._id]);

  const filteredToc = tocSearch.trim()
    ? tocItems.filter((item) => item.label.toLowerCase().includes(tocSearch.trim().toLowerCase()))
    : tocItems;

  return (
    <div className="ff-reader-shell" data-mode={viewMode}>
      <header className="ff-reader-bar ff-reader-bar-lg">
        <div className="ff-reader-left">
          <button
            type="button"
            className="ff-icon-btn"
            title="Back to Library"
            aria-label="Back to Library"
            onClick={() => {
              flushProgress();
              onBack();
            }}
          >
            ←
          </button>
          <button
            type="button"
            className={`ff-icon-btn ${tocOpen ? 'ff-icon-btn-accent' : ''}`}
            title="Index / Table of Contents"
            aria-label="Index / Table of Contents"
            aria-expanded={tocOpen}
            onClick={() => setTocOpen((o) => !o)}
          >
            📑
          </button>
        </div>

        <div className="ff-reader-heading">
          <div className="ff-reader-title-lg" title={book.title}>
            {book.title}
          </div>
          <div className="ff-reader-author-lg" title={book.author}>
            {book.author || 'Unknown Author'}
          </div>
        </div>

        <div className="ff-reader-right">
          <button
            type="button"
            className={`ff-icon-btn ${themeModalOpen ? 'ff-icon-btn-accent' : ''}`}
            title="Viewing modes"
            aria-label="Viewing modes"
            onClick={() => setThemeModalOpen(true)}
          >
            🎨
          </button>
          <button
            type="button"
            className={`ff-icon-btn ${spreadMode === 'auto' ? 'ff-icon-btn-accent' : ''}`}
            title={spreadMode === 'auto' ? 'Switch to 1-page view' : 'Switch to 2-page spread'}
            aria-label="Toggle 1-page or 2-page view"
            onClick={() => setSpreadMode((m) => (m === 'none' ? 'auto' : 'none'))}
          >
            📖
          </button>
          <button
            type="button"
            className="ff-icon-btn"
            title="Decrease font size"
            aria-label="Decrease font size"
            onClick={() => setFontSize((s) => Math.max(80, s - 10))}
          >
            ➖
          </button>
          <button
            type="button"
            className="ff-icon-btn"
            title="Increase font size"
            aria-label="Increase font size"
            onClick={() => setFontSize((s) => Math.min(160, s + 10))}
          >
            ➕
          </button>
        </div>
      </header>

      <div className="ff-reader-body">
        {tocOpen && (
          <aside className="ff-toc-index" aria-label="Book Index">
            <div className="ff-toc-index-header">
              <div>
                <div className="ff-toc-eyebrow">Index</div>
                <strong>Contents</strong>
              </div>
              <button
                type="button"
                className="ff-icon-btn"
                aria-label="Close Index"
                onClick={() => setTocOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="ff-toc-search">
              <input
                className="ff-input"
                type="search"
                placeholder="Jump to section..."
                value={tocSearch}
                onChange={(e) => setTocSearch(e.target.value)}
              />
            </div>
            {filteredToc.length === 0 ? (
              <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
                No matching sections in this book.
              </div>
            ) : (
              <div className="ff-toc-list">
                {filteredToc.map((item, idx) => {
                  const baseHref = (item.href || '').split('#')[0];
                  const isActive = Boolean(baseHref && activeHref && baseHref === activeHref);
                  const isTopLevel = item.depth === 0;
                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      className={[
                        'ff-toc-entry',
                        isTopLevel ? 'ff-toc-entry-root' : 'ff-toc-entry-sub',
                        isActive ? 'ff-toc-entry-active' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={{ '--toc-depth': item.depth }}
                      onClick={async () => {
                        await renditionRef.current?.display(item.href);
                        setActiveHref(baseHref);
                        setChapterLabel(item.label);
                        setTocOpen(false);
                      }}
                    >
                      <span className="ff-toc-entry-label">{item.label}</span>
                      <span className="ff-toc-entry-marker" aria-hidden="true">
                        {isActive ? '●' : item.hasChildren ? '›' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        <div className="ff-reader-column">
          <div className="ff-reader-stage">
            <div
              className={`ff-reader-frame ${flipClass}`}
              ref={viewerRef}
              onAnimationEnd={() => setFlipClass('')}
            />
            {loadingOverlay && <div className="ff-reader-status">{statusText}</div>}
          </div>

          <div className="ff-reader-progress-wrap" role="status" aria-label="Reading progress">
            <div className="ff-reader-progress-meta">
              <span className="ff-status-pill">
                <span className={`ff-status-dot ${syncState === 'syncing' ? 'ff-status-dot-syncing' : ''}`} />
                <span>{statusText}</span>
              </span>
              {chapterLabel && <span className="ff-reader-chapter-label">{chapterLabel}</span>}
            </div>
            <div className="ff-reader-line-track">
              <div
                className="ff-reader-line-fill"
                style={{ width: `${Math.round(progressRatio * 1000) / 10}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {themeModalOpen && (
        <div className="ff-modal-backdrop" onClick={() => setThemeModalOpen(false)}>
          <div className="ff-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ff-modal-header">
              <h3 style={{ margin: 0 }}>Viewing Modes</h3>
              <button
                type="button"
                className="ff-icon-btn"
                aria-label="Close viewing modes"
                onClick={() => setThemeModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="ff-mode-grid">
              {Object.entries(VIEW_MODES).map(([key, cfg]) => {
                const selected = viewMode === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`ff-mode-card ${selected ? 'ff-mode-card-active' : ''}`}
                    onClick={() => {
                      setViewMode(key);
                      setThemeModalOpen(false);
                    }}
                  >
                    <span className="ff-mode-swatch" style={{ background: cfg.bg, color: cfg.fg }}>
                      Aa
                    </span>
                    <div style={{ textAlign: 'left' }}>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{cfg.label}</div>
                      <div className="ff-book-meta">{cfg.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}