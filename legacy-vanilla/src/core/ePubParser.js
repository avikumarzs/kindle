import { resolvePath } from "./utils.js";

export function revokeBlobUrls(urls = []) {
  for (const url of urls) URL.revokeObjectURL(url);
}

async function sanitizeChapterDoc(doc, chapterHref, zip, blobUrls) {
  doc.querySelectorAll("script, style, link, iframe, object, embed").forEach((n) => n.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "style" || name === "class" || name === "width" || name === "height") {
        el.removeAttribute(attr.name);
      }
    }
  });

  doc.querySelectorAll("a[href]").forEach((a) => {
    const rawHref = (a.getAttribute("href") || "").trim();
    if (!rawHref || rawHref.startsWith("http://") || rawHref.startsWith("https://") || rawHref.startsWith("mailto:")) {
      if (rawHref.startsWith("http")) {
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
      }
      return;
    }
    const targetPath = rawHref.startsWith("#") ? chapterHref : resolvePath(chapterHref, rawHref);
    a.setAttribute("data-epub-target", targetPath.toLowerCase());
    a.setAttribute("href", "#");
  });

  const imgPromises = [...doc.querySelectorAll("img, image")].map(async (img) => {
    const src = img.getAttribute("src") || img.getAttribute("xlink:href") || img.getAttribute("href");
    if (!src) return;
    const resolved = resolvePath(chapterHref, src);
    const entry = zip.file(resolved);
    if (!entry) return;
    const blob = await entry.async("blob");
    const url = URL.createObjectURL(blob);
    blobUrls.push(url);

    if (img.tagName.toLowerCase() === "image") {
      const htmlImg = doc.createElement("img");
      htmlImg.src = url;
      img.closest("svg")?.replaceWith(htmlImg);
    } else {
      img.src = url;
      img.loading = "eager";
    }
  });

  await Promise.all(imgPromises);
}

export async function parseEpubFile(file) {
  const zip = await window.JSZip.loadAsync(file);
  const blobUrls = [];

  const containerEntry = zip.file("META-INF/container.xml");
  if (!containerEntry) throw new Error("Invalid EPUB: missing META-INF/container.xml");

  const containerXml = await containerEntry.async("text");
  const containerDoc = new DOMParser().parseFromString(containerXml, "text/xml");
  const opfPath = containerDoc.querySelector("rootfile")?.getAttribute("full-path");
  if (!opfPath || !zip.file(opfPath)) throw new Error("Invalid EPUB: missing OPF package");

  const opfXml = await zip.file(opfPath).async("text");
  const opfDoc = new DOMParser().parseFromString(opfXml, "text/xml");

  const dcTitle = opfDoc.querySelector("metadata title, dc\\:title")?.textContent?.trim();
  const title = dcTitle || file.name.replace(/\.epub$/i, "");

  const manifest = new Map();
  opfDoc.querySelectorAll("manifest > item").forEach((item) => {
    const id = item.getAttribute("id");
    const href = item.getAttribute("href");
    if (id && href) manifest.set(id, resolvePath(opfPath, href));
  });

  const spineRefs = [...opfDoc.querySelectorAll("spine > itemref")].map((ref) => ref.getAttribute("idref"));
  const chapters = [];
  const chapterIndexByHref = new Map();

  for (let i = 0; i < spineRefs.length; i++) {
    const href = manifest.get(spineRefs[i]);
    const fileEntry = href ? zip.file(href) : null;
    if (!fileEntry) continue;

    const rawHtml = await fileEntry.async("text");
    const doc = new DOMParser().parseFromString(rawHtml, "text/html");
    await sanitizeChapterDoc(doc, href, zip, blobUrls);

    const heading = doc.querySelector("h1, h2, h3, title")?.textContent?.trim();
    const bodyHtml = doc.body ? doc.body.innerHTML.trim() : "";
    if (!bodyHtml) continue;

    chapterIndexByHref.set(href.toLowerCase(), chapters.length);
    chapters.push({
      title: heading || `Section ${chapters.length + 1}`,
      href,
      html: bodyHtml
    });
  }

  if (!chapters.length) throw new Error("No readable XHTML chapters found in EPUB");

  return { title, chapters, chapterIndexByHref, blobUrls };
}
