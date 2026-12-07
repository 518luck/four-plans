(() => {
  let saved;
  try {
    saved = localStorage.getItem("four-plans-theme");
  } catch {
    // Theme switching still works when browser storage is unavailable.
  }
  const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme =
    saved === "light" || saved === "dark" ? saved : isDark ? "dark" : "light";
  let palette;
  try {
    palette = localStorage.getItem(`four-plans-palette-${theme}`);
  } catch {
    // Use the default palette when browser storage is unavailable.
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.themeMode =
    saved === "light" || saved === "dark" ? saved : "system";
  document.documentElement.dataset.palette =
    palette === "base-vega" || palette === "doom-64" ? palette : "four-plans";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#232628" : "#fafafa");
})();
