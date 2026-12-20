import { escapeHtml } from "../core/utils.js";

export function createTocDrawer({
  tocBtn,
  tocDrawer,
  tocBackdrop,
  tocCloseBtn,
  tocBookTitle,
  tocSearch,
  tocList,
  onSelectChapter
}) {
  let chapters = [];
  let activeIdx = 0;

  function open() {
    tocDrawer.classList.add("open");
    tocBackdrop.hidden = false;
    const activeItem = tocList.querySelector(".toc-item.active");
    activeItem?.scrollIntoView({ block: "center" });
  }

  function close() {
    tocDrawer.classList.remove("open");
    tocBackdrop.hidden = true;
  }

  function render(filter = tocSearch.value) {
    const q = filter.trim().toLowerCase();
    const frag = document.createDocumentFragment();

    chapters.forEach((ch, idx) => {
      if (q && !ch.title.toLowerCase().includes(q)) return;
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `toc-item${idx === activeIdx ? " active" : ""}`;
      btn.innerHTML = `<span class="toc-idx">${idx + 1}</span><span>${escapeHtml(ch.title)}</span>`;
      btn.addEventListener("click", () => {
        close();
        onSelectChapter(idx);
      });
      li.appendChild(btn);
      frag.appendChild(li);
    });

    tocList.innerHTML = "";
    tocList.appendChild(frag);
  }

  function setBook(title, chapterList) {
    chapters = chapterList;
    tocBookTitle.textContent = title;
    tocBtn.disabled = !chapters.length;
    tocSearch.value = "";
    render("");
  }

  function setActive(idx) {
    activeIdx = idx;
    render();
  }

  tocBtn.addEventListener("click", open);
  tocCloseBtn.addEventListener("click", close);
  tocBackdrop.addEventListener("click", close);
  tocSearch.addEventListener("input", (e) => render(e.target.value));

  return { open, close, setBook, setActive };
}