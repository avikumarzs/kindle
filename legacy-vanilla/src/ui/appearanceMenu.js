import { FONT_STACKS, clamp } from "../core/utils.js";

export function createAppearanceMenu({
  aaBtn,
  aaPopover,
  fontDown,
  fontUp,
  fontSlider,
  fontSizeValue,
  fontGroup,
  themeGroup,
  layoutGroup,
  onFontSizeChange,
  onFontFamilyChange,
  onThemeChange,
  onLayoutChange
}) {
  let currentSize = 19;

  function syncFontSize(size) {
    currentSize = clamp(Number(size) || 19, 13, 32);
    document.documentElement.style.setProperty("--font-size", `${currentSize}px`);
    fontSlider.value = String(currentSize);
    fontSizeValue.textContent = `${currentSize}px`;
    return currentSize;
  }

  function syncFontFamily(family) {
    const key = FONT_STACKS[family] ? family : "serif";
    document.documentElement.style.setProperty("--reading-font", FONT_STACKS[key]);
    fontGroup.querySelectorAll(".pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.font === key);
    });
    return key;
  }

  function syncTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeGroup.querySelectorAll(".swatch").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.theme === theme);
    });
    return theme;
  }

  function syncLayout(layout) {
    const mode = layout === "single" ? "single" : "spread";
    layoutGroup.querySelectorAll(".pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.layout === mode);
    });
    return mode;
  }

  function close() {
    aaPopover.hidden = true;
  }

  aaBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    aaPopover.hidden = !aaPopover.hidden;
  });

  document.addEventListener("click", (e) => {
    if (!aaPopover.hidden && !aaPopover.contains(e.target) && e.target !== aaBtn) {
      close();
    }
  });

  fontUp.addEventListener("click", () => onFontSizeChange(syncFontSize(currentSize + 2)));
  fontDown.addEventListener("click", () => onFontSizeChange(syncFontSize(currentSize - 2)));

  fontSlider.addEventListener("input", (e) => {
    const val = Number(e.target.value);
    fontSizeValue.textContent = `${val}px`;
    document.documentElement.style.setProperty("--font-size", `${val}px`);
  });
  fontSlider.addEventListener("change", (e) => onFontSizeChange(syncFontSize(Number(e.target.value))));

  fontGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-font]");
    if (btn) onFontFamilyChange(syncFontFamily(btn.dataset.font));
  });

  themeGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-theme]");
    if (btn) onThemeChange(syncTheme(btn.dataset.theme));
  });

  layoutGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-layout]");
    if (btn) onLayoutChange(syncLayout(btn.dataset.layout));
  });

  return { syncFontSize, syncFontFamily, syncTheme, syncLayout, close };
}