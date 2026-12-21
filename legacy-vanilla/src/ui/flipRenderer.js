import { clamp } from "../core/utils.js";

export function getPageDimensions(layout) {
  const isSpread = layout === "spread" && window.innerWidth >= 920;
  const availW = window.innerWidth - (window.innerWidth > 720 ? 150 : 28);
  const availH = window.innerHeight - 132;
  const pageH = clamp(availH, 460, 780);

  if (isSpread) {
    const idealW = Math.round(pageH * 0.72);
    const maxPerPageW = Math.floor(availW / 2);
    const pageW = clamp(Math.min(idealW, maxPerPageW), 300, 560);
    return { pageW, pageH, isSpread: true };
  }

  const idealSingleW = Math.round(pageH * 0.86);
  const pageW = clamp(Math.min(idealSingleW, availW), 300, 700);
  return { pageW, pageH, isSpread: false };
}

export function createFlipRenderer({ bookHost, onFlip, onBoundaryNav }) {
  let flip = null;
  let currentPages = [];
  let currentIdx = 0;
  let isSpreadMode = true;
  let singleStageEl = null;

  function destroy() {
    if (flip) {
      try {
        flip.destroy();
      } catch {
        // Ignore destroy errors
      }
      flip = null;
    }
    singleStageEl = null;
  }

  function renderSinglePage(direction = "") {
    if (!singleStageEl || !currentPages.length) return;
    const animClass = direction === "next" ? " anim-next" : direction === "prev" ? " anim-prev" : "";
    singleStageEl.innerHTML = `<div class="page single-page${animClass}"><div class="page-content">${currentPages[currentIdx]}</div><div class="page-num">${currentIdx + 1} / ${currentPages.length}</div></div>`;
  }

  function mountSingle({ pageW, pageH }) {
    bookHost.innerHTML = "";
    singleStageEl = document.createElement("div");
    singleStageEl.className = "flip-stage single-mode";
    singleStageEl.style.width = `${pageW}px`;
    singleStageEl.style.height = `${pageH}px`;

    // Click left/right edges of the page to flip (ignoring links and text selection)
    singleStageEl.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      if (window.getSelection && window.getSelection().toString().length > 0) return;
      const rect = singleStageEl.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX >= 0.72) {
        if (!next()) onBoundaryNav?.("next");
      } else if (relX <= 0.28) {
        if (!prev()) onBoundaryNav?.("prev");
      }
    });

    bookHost.appendChild(singleStageEl);
    renderSinglePage();
  }

  function mount({ pages, startPageIdx, pageW, pageH, isSpread }) {
    destroy();
    currentPages = pages;
    currentIdx = clamp(startPageIdx, 0, pages.length - 1);
    isSpreadMode = Boolean(isSpread);

    if (!isSpreadMode) {
      mountSingle({ pageW, pageH });
      return;
    }

    const PageFlipCtor = window.St?.PageFlip || window.StPageFlip?.PageFlip;
    if (!PageFlipCtor) {
      isSpreadMode = false;
      mountSingle({ pageW, pageH });
      return;
    }

    bookHost.innerHTML = "";
    const flipStage = document.createElement("div");
    flipStage.className = "flip-stage";
    flipStage.style.width = `${pageW * 2}px`;
    flipStage.style.height = `${pageH}px`;
    bookHost.appendChild(flipStage);

    const pageElements = pages.map((html, idx) => {
      const pageEl = document.createElement("div");
      pageEl.className = "page";
      pageEl.innerHTML = `<div class="page-content">${html}</div><div class="page-num">${idx + 1} / ${pages.length}</div>`;
      flipStage.appendChild(pageEl);
      return pageEl;
    });

    try {
      flip = new PageFlipCtor(flipStage, {
        width: pageW,
        height: pageH,
        size: "fixed",
        showCover: false,
        usePortrait: false,
        maxShadowOpacity: 0.4,
        flippingTime: 600,
        useMouseEvents: true,
        mobileScrollSupport: false
      });

      flip.loadFromHTML(pageElements);
      if (currentIdx > 0) {
        flip.turnToPage(currentIdx);
      }

      flip.on("flip", (e) => {
        currentIdx = clamp(Number(e.data) || 0, 0, currentPages.length - 1);
        onFlip(currentIdx);
      });
    } catch (err) {
      console.warn("PageFlip fallback engaged:", err);
      flip = null;
      isSpreadMode = false;
      mountSingle({ pageW, pageH });
    }
  }

  function next() {
    if (!currentPages.length) return false;
    if (flip && isSpreadMode) {
      if (currentIdx + 2 < currentPages.length) {
        flip.flipNext();
        return true;
      }
      return false;
    }
    if (currentIdx + 1 < currentPages.length) {
      currentIdx += 1;
      renderSinglePage("next");
      onFlip(currentIdx);
      return true;
    }
    return false;
  }

  function prev() {
    if (!currentPages.length) return false;
    if (flip && isSpreadMode) {
      if (currentIdx > 0) {
        flip.flipPrev();
        return true;
      }
      return false;
    }
    if (currentIdx > 0) {
      currentIdx -= 1;
      renderSinglePage("prev");
      onFlip(currentIdx);
      return true;
    }
    return false;
  }

  return { mount, destroy, next, prev };
}