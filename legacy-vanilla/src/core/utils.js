export const FONT_STACKS = {
  serif: 'Georgia, "Times New Roman", serif',
  book: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
};

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

export function resolvePath(basePath, relPath) {
  const cleanRel = relPath.split("#")[0].split("?")[0];
  const baseParts = basePath.split("/").slice(0, -1);
  for (const part of cleanRel.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join("/");
}