import { escapeHtml } from "../core/utils.js";

function groupBooksBySeries(books) {
  const seriesMap = new Map();
  const standalone = [];

  for (const book of books) {
    const seriesName = (book.series || "").trim();
    if (!seriesName) {
      standalone.push(book);
      continue;
    }
    if (!seriesMap.has(seriesName)) seriesMap.set(seriesName, []);
    seriesMap.get(seriesName).push(book);
  }

  const seriesGroups = [...seriesMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, items]) => ({
      name,
      items: items.sort((a, b) => {
        const ao = a.seriesOrder ?? Number.MAX_SAFE_INTEGER;
        const bo = b.seriesOrder ?? Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
        return a.title.localeCompare(b.title);
      })
    }));

  return { seriesGroups, standalone };
}

function formatSize(bytes = 0) {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function createBookshelfView({
  hostEl,
  onOpenBook,
  onUploadClick,
  onUpdateSeries,
  onDeleteBook
}) {
  let books = [];
  let searchQuery = "";
  let selectedSeries = "ALL";
  let activeBookId = null;

  function renderBookCard(book) {
    const pct = Math.max(0, Math.min(100, Number(book.progress?.pct || 0)));
    const orderBadge =
      book.series && book.seriesOrder != null
        ? `<span class="shelf-badge">#${book.seriesOrder}</span>`
        : "";

    return `
      <article class="shelf-card" data-book-id="${escapeHtml(book.id)}">
        <div class="shelf-card-top">
          <div class="shelf-cover-pill">EPUB</div>
          ${orderBadge}
        </div>
        <h3 class="shelf-title" title="${escapeHtml(book.title)}">${escapeHtml(book.title)}</h3>
        <div class="shelf-meta">
          <span>${book.chapterCount || 0} chapters</span>
          <span>${formatSize(book.size)}</span>
        </div>
        <div class="shelf-progress">
          <div class="shelf-progress-bar" style="width:${pct}%"></div>
        </div>
        <div class="shelf-progress-label">${pct > 0 ? `${pct}% read` : "Unread"}</div>
        <div class="shelf-actions">
          <button type="button" class="shelf-open-btn" data-action="open">Read</button>
          <button type="button" class="shelf-mini-btn" data-action="series" title="Set series">Series</button>
          <button type="button" class="shelf-mini-btn danger" data-action="delete" title="Remove from shelf">✕</button>
        </div>
      </article>
    `;
  }

  function render() {
    const seriesNames = [
      ...new Set(books.map((b) => (b.series || "").trim()).filter(Boolean))
    ].sort((a, b) => a.localeCompare(b));

    const filtered = books.filter((b) => {
      const matchesSeries =
        selectedSeries === "ALL" ||
        (selectedSeries === "__STANDALONE__" ? !(b.series || "").trim() : b.series === selectedSeries);
      if (!matchesSeries) return false;
      if (!searchQuery) return true;
      const hay = `${b.title} ${b.series || ""} ${b.fileName || ""}`.toLowerCase();
      return hay.includes(searchQuery);
    });

    const { seriesGroups, standalone } = groupBooksBySeries(filtered);

    const filterChips = [
      `<button type="button" class="shelf-chip${selectedSeries === "ALL" ? " active" : ""}" data-filter="ALL">All (${books.length})</button>`,
      ...seriesNames.map(
        (name) =>
          `<button type="button" class="shelf-chip${selectedSeries === name ? " active" : ""}" data-filter="${escapeHtml(name)}">${escapeHtml(name)}</button>`
      ),
      `<button type="button" class="shelf-chip${selectedSeries === "__STANDALONE__" ? " active" : ""}" data-filter="__STANDALONE__">Standalone</button>`
    ].join("");

    let sectionsHtml = "";
    if (!books.length) {
      sectionsHtml = `
        <div class="shelf-empty">
          <div class="empty-icon">📚</div>
          <h3>Your bookshelf is empty</h3>
          <p>Upload .epub files once and they will stay saved in this browser under series or standalone shelves.</p>
          <button type="button" class="icon-btn primary-btn" data-action="upload">Upload .epub</button>
        </div>
      `;
    } else if (!filtered.length) {
      sectionsHtml = `<div class="shelf-empty"><p>No books match your current filter.</p></div>`;
    } else {
      if (seriesGroups.length) {
        sectionsHtml += seriesGroups
          .map(
            (group) => `
              <section class="shelf-section">
                <div class="shelf-section-head">
                  <h2>${escapeHtml(group.name)}</h2>
                  <span>${group.items.length} ${group.items.length === 1 ? "book" : "books"}</span>
                </div>
                <div class="shelf-grid">${group.items.map(renderBookCard).join("")}</div>
              </section>
            `
          )
          .join("");
      }
      if (standalone.length) {
        sectionsHtml += `
          <section class="shelf-section">
            <div class="shelf-section-head">
              <h2>Standalone Books</h2>
              <span>${standalone.length} ${standalone.length === 1 ? "book" : "books"}</span>
            </div>
            <div class="shelf-grid">${standalone.map(renderBookCard).join("")}</div>
          </section>
        `;
      }
    }

    hostEl.innerHTML = `
      <div class="shelf-wrap">
        <div class="shelf-toolbar">
          <div class="shelf-heading">
            <h1>Bookshelf</h1>
            <p>Stored locally offline · Ready for cloud sync in MERN</p>
          </div>
          <div class="shelf-controls">
            <input id="shelfSearch" class="shelf-search" type="search" placeholder="Search title or series..." value="${escapeHtml(searchQuery)}" />
            <button type="button" class="icon-btn primary-btn" data-action="upload">+ Add .epub</button>
          </div>
        </div>
        <div class="shelf-chips">${filterChips}</div>
        <div class="shelf-sections">${sectionsHtml}</div>
      </div>
    `;
  }

  hostEl.addEventListener("input", (e) => {
    if (e.target.id === "shelfSearch") {
      searchQuery = e.target.value.trim().toLowerCase();
      render();
    }
  });

  hostEl.addEventListener("click", async (e) => {
    const chip = e.target.closest("[data-filter]");
    if (chip) {
      selectedSeries = chip.dataset.filter;
      render();
      return;
    }

    const uploadBtn = e.target.closest('[data-action="upload"]');
    if (uploadBtn) {
      onUploadClick?.();
      return;
    }

    const card = e.target.closest("[data-book-id]");
    const actionBtn = e.target.closest("[data-action]");
    if (!card || !actionBtn) return;

    const bookId = card.dataset.bookId;
    const book = books.find((b) => b.id === bookId);
    if (!book) return;

    const action = actionBtn.dataset.action;
    if (action === "open") {
      onOpenBook?.(bookId);
    } else if (action === "series") {
      const nextSeries = window.prompt("Series name (leave blank for standalone):", book.series || "");
      if (nextSeries === null) return;
      const nextOrder = nextSeries.trim()
        ? window.prompt("Book number in series (optional):", book.seriesOrder ?? "")
        : "";
      if (nextOrder === null) return;
      await onUpdateSeries?.(bookId, nextSeries.trim(), nextOrder.trim());
    } else if (action === "delete") {
      const ok = window.confirm(`Remove "${book.title}" from your bookshelf?`);
      if (ok) await onDeleteBook?.(bookId);
    }
  });

  return {
    setBooks(nextBooks) {
      books = Array.isArray(nextBooks) ? nextBooks : [];
      if (selectedSeries !== "ALL" && selectedSeries !== "__STANDALONE__") {
        if (!books.some((b) => b.series === selectedSeries)) selectedSeries = "ALL";
      }
      render();
    },
    setActiveBook(id) {
      activeBookId = id;
    },
    show() {
      hostEl.hidden = false;
      render();
    },
    hide() {
      hostEl.hidden = true;
    }
  };
}