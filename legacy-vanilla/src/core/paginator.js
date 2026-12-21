import { escapeHtml } from "./utils.js";

const CONTAINER_TAGS = new Set([
  "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "FIGURE", "NAV"
]);

function isLinkListBlock(el) {
  const links = el.querySelectorAll("a");
  if (links.length < 2) return false;
  const clone = el.cloneNode(true);
  clone.querySelectorAll("a").forEach((a) => a.remove());
  const leftover = clone.textContent.replace(/[\s·•|,-]+/g, "");
  return leftover.length < 15;
}

function formatTocRow(linkEl) {
  const text = linkEl.textContent.trim();
  const isPart = /^(book|part|appendix|prologue|epilogue)\b/i.test(text);
  const cls = isPart ? "toc-link-row toc-part" : "toc-link-row";
  return `<p class="${cls}">${linkEl.outerHTML}</p>`;
}

export function extractReadableBlocks(html) {
  const root = document.createElement("div");
  root.innerHTML = html;
  const blocks = [];

  function walk(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent.trim();
        if (text) blocks.push(`<p>${escapeHtml(text)}</p>`);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === "A") {
          if (child.textContent.trim()) blocks.push(formatTocRow(child));
        } else if (child.tagName === "OL" || child.tagName === "UL") {
          const items = [...child.querySelectorAll(":scope > li")];
          const allLinks = items.length > 0 && items.every((li) => li.querySelector("a"));
          if (allLinks) {
            items.forEach((li) => {
              const a = li.querySelector("a");
              if (a && a.textContent.trim()) blocks.push(formatTocRow(a));
            });
          } else {
            blocks.push(child.outerHTML);
          }
        } else if (CONTAINER_TAGS.has(child.tagName)) {
          walk(child);
        } else if (isLinkListBlock(child)) {
          child.querySelectorAll("a").forEach((a) => {
            if (a.textContent.trim()) blocks.push(formatTocRow(a));
          });
        } else {
          const text = child.textContent.trim();
          if (text || child.querySelector("img") || child.tagName === "IMG" || child.tagName === "HR") {
            blocks.push(child.outerHTML);
          }
        }
      }
    }
  }

  walk(root);
  return blocks.length ? blocks : ["<p></p>"];
}

function splitOversizedBlock(htmlFragment, contentH, currentBucket, pages, measureContentEl) {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = htmlFragment;
  const node = wrapper.firstElementChild;
  if (!node || node.querySelector("img") || node.tagName === "IMG") {
    pages.push(htmlFragment);
    return;
  }

  const words = (node.textContent || "").trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    pages.push(htmlFragment);
    return;
  }

  const tag = ["p", "blockquote", "li", "h1", "h2", "h3", "h4"].includes(node.tagName.toLowerCase())
    ? node.tagName.toLowerCase()
    : "p";
  let chunk = [];

  for (const word of words) {
    chunk.push(word);
    const candidate = `<${tag}>${escapeHtml(chunk.join(" "))}</${tag}>`;
    measureContentEl.innerHTML = [...currentBucket, candidate].join("");
    if (measureContentEl.scrollHeight > contentH && chunk.length > 1) {
      chunk.pop();
      currentBucket.push(`<${tag}>${escapeHtml(chunk.join(" "))}</${tag}>`);
      pages.push(currentBucket.join(""));
      currentBucket.length = 0;
      chunk = [word];
    }
  }

  if (chunk.length) {
    currentBucket.push(`<${tag}>${escapeHtml(chunk.join(" "))}</${tag}>`);
  }
}

export function paginateChapter(html, pageW, pageH, measureEl, measureContentEl) {
  measureEl.style.width = `${pageW}px`;
  measureEl.style.height = `${pageH}px`;
  measureContentEl.innerHTML = "";

  const contentH = measureContentEl.clientHeight || (pageH - 82);
  const blocks = extractReadableBlocks(html);
  const pages = [];
  const bucket = [];

  for (const fragment of blocks) {
    bucket.push(fragment);
    measureContentEl.innerHTML = bucket.join("");

    if (measureContentEl.scrollHeight > contentH) {
      bucket.pop();
      if (bucket.length) {
        pages.push(bucket.join(""));
        bucket.length = 0;
      }

      measureContentEl.innerHTML = fragment;
      if (measureContentEl.scrollHeight > contentH) {
        splitOversizedBlock(fragment, contentH, bucket, pages, measureContentEl);
      } else {
        bucket.push(fragment);
      }
    }
  }

  if (bucket.length) pages.push(bucket.join(""));
  return pages.length ? pages : ["<p></p>"];
}