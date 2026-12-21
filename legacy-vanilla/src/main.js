import { clamp } from "./core/utils.js";
import { parseEpubFile, revokeBlobUrls } from "./core/ePubParser.js";
import { paginateChapter } from "./core/paginator.js";
import { getBookKey, loadBookmark, saveBookmark } from "./services/storageService.js";
import {
  buildBookId,
  deleteLibraryBook,
  getLibraryBookFile,
  listLibraryBooks,
  saveBookToLibrary,
  updateBookProgress,
  updateBookSeries
} from "./services/libraryService.js";
import { createFlipRenderer, getPageDimensions } from "./ui/flipRenderer.js";
import { createTocDrawer } from "./ui/tocDrawer.js";
import { createAppearanceMenu } from "./ui/appearanceMenu.js";
import { createBookshelfView } from "./ui/bookshelfView.js";

const state = {
  view: "shelf",
  bookId: null,
  bookKey: null,
  title: "No book loaded",
  chapters: [],
  chapterIndexByHref: new Map(),
  chapterIdx: 0,
  pages: [],
  pageIdx: 0,
  fontSize: 19,
  fontFamily: "serif",
  theme: "paper",
  layout: "spread",
  blobUrls: [],
  resizeTimer: null,
  deferredInstall: null,
  isScrubbing: false,
  libraryBooks: []
};

const els = {
  shelfBtn: document.getElementById("shelfBtn"),
  bookshelfView: document.getElementById("bookshelfView"),
  epubInput: document.getElementById("epubInput"),
  tocBtn: document.getElementById("tocBtn"),
  tocDrawer: document.getElementById("tocDrawer"),
  tocBackdrop: document.getElementById("tocBackdrop"),
  tocCloseBtn: document.getElementById("tocCloseBtn"),
  tocBookTitle: document.getElementById("tocBookTitle"),
  tocSearch: document.getElementById("tocSearch"),
  tocList: document.getElementById("tocList"),
  headerChapter: document.getElementById("headerChapter"),
  aaBtn: document.getElementById("aaBtn"),
  aaPopover: document.getElementById("aaPopover"),
  fontDown: document.getElementById("fontDown"),
  fontUp: document.getElementById("fontUp"),
  fontSlider: document.getElementById("fontSlider"),
  fontSizeValue: document.getElementById("fontSizeValue"),
  fontGroup: document.getElementById("fontGroup"),
  themeGroup: document.getElementById("themeGroup"),
  layoutGroup: document.getElementById("layoutGroup"),
  prevBtn: document.getElementById("prevBtn"),
  nextBtn: document.getElementById("nextBtn"),
  installBtn: document.getElementById("installBtn"),
  bookHost: document.getElementById("bookHost"),
  bookTitle: document.getElementById("bookTitle"),
  pageInfo: document.getElementById("pageInfo"),
  progressScrubber: document.getElementById("progressScrubber"),
  progressFill: document.getElementById("progressFill"),
  progressThumb: document.getElementById("progressThumb"),
  progressTooltip: document.getElementById("progressTooltip"),
  measure: document.getElementById("measure"),
  measureContent: document.getElementById("measureContent")
};

async function refreshLibrary() {
  try {
    state.libraryBooks = await listLibraryBooks();
    bookshelf.setBooks(state.libraryBooks);
  } catch (err) {
    console.warn("Library load skipped:", err);
  }
}

function setView(nextView) {
  state.view = nextView === "reader" ? "reader" : "shelf";
  els.shelfBtn.classList.toggle("active-view", state.view === "shelf");
  if (state.view === "shelf") {
    refreshLibrary();
    bookshelf.show();
    els.headerChapter.textContent = "Bookshelf";
  } else {
    bookshelf.hide();
    if (state.chapters.length) {
      els.headerChapter.textContent = state.chapters[state.chapterIdx].title;
    }
  }
}

function persistState() {
  const totalCh = state.chapters.length || 1;
  const totalPg = state.pages.length || 1;
  const pct = Math.round(((state.chapterIdx + (state.pageIdx + 1) / totalPg) / totalCh) * 100);

  if (state.bookKey) {
    saveBookmark(state.bookKey, {
      chapterIdx: state.chapterIdx,
      pageIdx: state.pageIdx,
      fontSize: state.fontSize,
      fontFamily: state.fontFamily,
      theme: state.theme,
      layout: state.layout
    });
  }

  if (state.bookId) {
    const nextProgress = {
      chapterIdx: state.chapterIdx,
      pageIdx: state.pageIdx,
      pct
    };
    const cached = state.libraryBooks.find((b) => b.id === state.bookId);
    if (cached) cached.progress = nextProgress;
    updateBookProgress(state.bookId, nextProgress).catch((err) => {
      console.warn("Progress sync skipped:", err);
    });
  }
}

function setProgressVisual(pct) {
  const clamped = clamp(pct, 0, 100);
  els.progressFill.style.width = `${clamped}%`;
  els.progressThumb.style.left = `${clamped}%`;
  els.progressScrubber.setAttribute("aria-valuenow", String(Math.round(clamped)));
}

function updateStatus() {
  const totalCh = state.chapters.length || 1;
  const totalPg = state.pages.length || 1;
  const pct = Math.round(((state.chapterIdx + (state.pageIdx + 1) / totalPg) / totalCh) * 100);
  if (!state.isScrubbing) setProgressVisual(pct);
  els.pageInfo.textContent = `Ch ${state.chapterIdx + 1}/${totalCh} · Pg ${state.pageIdx + 1}/${totalPg} · ${pct}%`;
}

const renderer = createFlipRenderer({
  bookHost: els.bookHost,
  onFlip: (newPageIdx) => {
    state.pageIdx = newPageIdx;
    updateStatus();
    persistState();
  },
  onBoundaryNav: (dir) => {
    if (dir === "next") goNextPage();
    else goPrevPage();
  }
});

const tocDrawer = createTocDrawer({
  tocBtn: els.tocBtn,
  tocDrawer: els.tocDrawer,
  tocBackdrop: els.tocBackdrop,
  tocCloseBtn: els.tocCloseBtn,
  tocBookTitle: els.tocBookTitle,
  tocSearch: els.tocSearch,
  tocList: els.tocList,
  onSelectChapter: (idx) => renderChapter(idx, 0)
});

const appearance = createAppearanceMenu({
  aaBtn: els.aaBtn,
  aaPopover: els.aaPopover,
  fontDown: els.fontDown,
  fontUp: els.fontUp,
  fontSlider: els.fontSlider,
  fontSizeValue: els.fontSizeValue,
  fontGroup: els.fontGroup,
  themeGroup: els.themeGroup,
  layoutGroup: els.layoutGroup,
  onFontSizeChange: (size) => {
    state.fontSize = size;
    if (state.chapters.length) renderChapter(state.chapterIdx, state.pageIdx);
    else persistState();
  },
  onFontFamilyChange: (family) => {
    state.fontFamily = family;
    if (state.chapters.length) renderChapter(state.chapterIdx, state.pageIdx);
    else persistState();
  },
  onThemeChange: (theme) => {
    state.theme = theme;
    persistState();
  },
  onLayoutChange: (layout) => {
    state.layout = layout;
    if (state.chapters.length) renderChapter(state.chapterIdx, state.pageIdx);
    else persistState();
  }
});

const bookshelf = createBookshelfView({
  hostEl: els.bookshelfView,
  onUploadClick: () => els.epubInput.click(),
  onOpenBook: async (bookId) => {
    const file = await getLibraryBookFile(bookId);
    if (!file) return;
    await openBookFile(file, { saveToLibrary: false, bookId, bookKey: getBookKey(file) });
  },
  onUpdateSeries: async (bookId, series, seriesOrder) => {
    await updateBookSeries(bookId, series, seriesOrder);
    await refreshLibrary();
  },
  onDeleteBook: async (bookId) => {
    await deleteLibraryBook(bookId);
    if (state.bookId === bookId) {
      state.bookId = null;
      state.bookKey = null;
    }
    await refreshLibrary();
  }
});

function renderChapter(chapterIdx, targetPageIdx = 0, pageFraction = null) {
  if (!state.chapters.length) return;
  state.chapterIdx = clamp(chapterIdx, 0, state.chapters.length - 1);
  const chapter = state.chapters[state.chapterIdx];
  els.headerChapter.textContent = chapter.title;

  const { pageW, pageH, isSpread } = getPageDimensions(state.layout);
  state.pages = paginateChapter(chapter.html, pageW, pageH, els.measure, els.measureContent);

  if (pageFraction !== null) {
    state.pageIdx = clamp(Math.round(pageFraction * (state.pages.length - 1)), 0, state.pages.length - 1);
  } else {
    state.pageIdx = clamp(targetPageIdx, 0, state.pages.length - 1);
  }

  renderer.mount({
    pages: state.pages,
    startPageIdx: state.pageIdx,
    pageW,
    pageH,
    isSpread
  });

  tocDrawer.setActive(state.chapterIdx);
  updateStatus();
  persistState();
}

function goNextPage() {
  if (!state.chapters.length) return;
  if (!renderer.next() && state.chapterIdx < state.chapters.length - 1) {
    renderChapter(state.chapterIdx + 1, 0);
  }
}

function goPrevPage() {
  if (!state.chapters.length) return;
  if (!renderer.prev() && state.chapterIdx > 0) {
    renderChapter(state.chapterIdx - 1, Number.MAX_SAFE_INTEGER);
  }
}

function fractionFromEvent(e) {
  const rect = els.progressScrubber.getBoundingClientRect();
  return clamp((e.clientX - rect.left) / rect.width, 0, 1);
}

function showScrubTooltip(fraction) {
  if (!state.chapters.length) return;
  const totalCh = state.chapters.length;
  const exact = fraction * totalCh;
  const chIdx = clamp(Math.floor(exact), 0, totalCh - 1);
  const pct = Math.round(fraction * 100);
  els.progressTooltip.textContent = `Ch ${chIdx + 1}: ${state.chapters[chIdx].title} (${pct}%)`;
  els.progressTooltip.style.left = `${clamp(fraction * 100, 6, 94)}%`;
  els.progressTooltip.hidden = false;
}

function jumpToFraction(fraction) {
  if (!state.chapters.length) return;
  const totalCh = state.chapters.length;
  const exact = clamp(fraction, 0, 0.9999) * totalCh;
  const targetChapter = clamp(Math.floor(exact), 0, totalCh - 1);
  const pageFraction = exact - targetChapter;
  renderChapter(targetChapter, 0, pageFraction);
}

async function openBookFile(file, { saveToLibrary = true, bookId = null, bookKey = null, openReader = true } = {}) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".epub")) {
    els.pageInfo.textContent = "Please choose a .epub file";
    return;
  }
  els.pageInfo.textContent = "Opening EPUB...";
  try {
    revokeBlobUrls(state.blobUrls);
    const parsed = await parseEpubFile(file);

    const resolvedId = bookId || buildBookId(file);
    const resolvedKey = bookKey || getBookKey(file);

    if (saveToLibrary) {
      await saveBookToLibrary(file, {
        title: parsed.title,
        chapterCount: parsed.chapters.length
      });
      await refreshLibrary();
    }

    state.bookId = resolvedId;
    state.bookKey = resolvedKey;
    state.title = parsed.title;
    state.chapters = parsed.chapters;
    state.chapterIndexByHref = parsed.chapterIndexByHref;
    state.blobUrls = parsed.blobUrls;

    bookshelf.setActiveBook(resolvedId);
    els.bookTitle.textContent = state.title;
    els.prevBtn.disabled = false;
    els.nextBtn.disabled = false;
    els.progressScrubber.classList.remove("disabled");
    tocDrawer.setBook(state.title, state.chapters);

    const savedMeta = state.libraryBooks.find((b) => b.id === resolvedId)?.progress;
    const savedPrefs = loadBookmark(resolvedKey);
    state.theme = appearance.syncTheme(savedPrefs?.theme || state.theme);
    state.fontFamily = appearance.syncFontFamily(savedPrefs?.fontFamily || state.fontFamily);
    state.layout = appearance.syncLayout(savedPrefs?.layout || state.layout);
    state.fontSize = appearance.syncFontSize(savedPrefs?.fontSize || state.fontSize);

    const startChapter = clamp(savedMeta?.chapterIdx ?? savedPrefs?.chapterIdx ?? 0, 0, state.chapters.length - 1);
    const startPage = savedMeta?.pageIdx ?? savedPrefs?.pageIdx ?? 0;

    if (openReader) {
      setView("reader");
      renderChapter(startChapter, startPage);
    }
  } catch (err) {
    console.error(err);
    els.pageInfo.textContent = `Error: ${err.message}`;
  }
}

async function handleFiles(fileList, { openFirst = true } = {}) {
  const files = [...(fileList || [])].filter((f) => f.name.toLowerCase().endsWith(".epub"));
  if (!files.length) return;
  for (let i = 0; i < files.length; i++) {
    await openBookFile(files[i], { saveToLibrary: true, openReader: openFirst && i === 0 });
  }
}

/* View Switcher */
els.shelfBtn.addEventListener("click", () => {
  setView(state.view === "shelf" ? "reader" : "shelf");
});

/* Scrubber */
els.progressScrubber.addEventListener("pointerdown", (e) => {
  if (!state.chapters.length) return;
  state.isScrubbing = true;
  els.progressScrubber.classList.add("dragging");
  els.progressScrubber.setPointerCapture(e.pointerId);
  const f = fractionFromEvent(e);
  setProgressVisual(f * 100);
  showScrubTooltip(f);
});

els.progressScrubber.addEventListener("pointermove", (e) => {
  if (!state.chapters.length) return;
  const f = fractionFromEvent(e);
  showScrubTooltip(f);
  if (state.isScrubbing) setProgressVisual(f * 100);
});

els.progressScrubber.addEventListener("pointerup", (e) => {
  if (!state.isScrubbing) return;
  state.isScrubbing = false;
  els.progressScrubber.classList.remove("dragging");
  els.progressScrubber.releasePointerCapture(e.pointerId);
  const f = fractionFromEvent(e);
  els.progressTooltip.hidden = true;
  jumpToFraction(f);
});

els.progressScrubber.addEventListener("pointerleave", () => {
  if (!state.isScrubbing) els.progressTooltip.hidden = true;
});

/* Internal EPUB links */
els.bookHost.addEventListener("mousedown", (e) => {
  if (e.target.closest("a[data-epub-target]")) e.stopPropagation();
}, true);

els.bookHost.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-epub-target]");
  if (!link) return;
  e.preventDefault();
  e.stopPropagation();
  const target = link.getAttribute("data-epub-target");
  if (target && state.chapterIndexByHref.has(target)) {
    renderChapter(state.chapterIndexByHref.get(target), 0);
  }
}, true);

/* Global Events */
els.epubInput.addEventListener("change", (e) => {
  const files = e.target.files;
  e.target.value = "";
  handleFiles(files, { openFirst: true });
});
els.prevBtn.addEventListener("click", goPrevPage);
els.nextBtn.addEventListener("click", goNextPage);

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    tocDrawer.close();
    appearance.close();
    return;
  }
  if (state.view !== "reader") return;
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
  if (e.key === "ArrowRight" || e.key === " ") {
    e.preventDefault();
    goNextPage();
  }
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    goPrevPage();
  }
});

window.addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("drag-over");
});

window.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) document.body.classList.remove("drag-over");
});

window.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("drag-over");
  handleFiles(e.dataTransfer?.files, { openFirst: true });
});

window.addEventListener("resize", () => {
  if (!state.chapters.length || state.view !== "reader") return;
  clearTimeout(state.resizeTimer);
  state.resizeTimer = setTimeout(() => {
    renderChapter(state.chapterIdx, state.pageIdx);
  }, 180);
});

/* PWA Install & Service Worker */
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  state.deferredInstall = e;
  if (els.installBtn) els.installBtn.hidden = false;
});

els.installBtn?.addEventListener("click", async () => {
  if (!state.deferredInstall) return;
  state.deferredInstall.prompt();
  await state.deferredInstall.userChoice;
  state.deferredInstall = null;
  els.installBtn.hidden = true;
});

if ("serviceWorker" in navigator && window.isSecureContext) {
  let reloadedForSw = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !reloadedForSw) {
      reloadedForSw = true;
      window.location.reload();
    }
  });
  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then((reg) => reg.update())
    .catch((err) => {
      console.warn("SW registration skipped:", err);
    });
}

refreshLibrary().then(() => setView("shelf"));