"use strict";

async function apply() {
  const s = normalizeSettings(await browser.storage.local.get());
  const t = TONES[s.tone];
  const text = "#f3f3f3";

  await browser.theme.update({
    colors: {
      frame: t.deep,
      frame_inactive: t.deep,
      tab_background_text: "#d6d6d6",
      tab_selected: t.base,
      tab_text: text,
      tab_line: s.accent,
      toolbar: t.base,
      toolbar_text: text,
      toolbar_field: t.raised,
      toolbar_field_text: text,
      toolbar_field_border: t.border,
      toolbar_field_focus: t.raised,
      toolbar_field_border_focus: s.accent,
      toolbar_top_separator: t.border,
      toolbar_bottom_separator: t.border,
      popup: t.raised,
      popup_text: text,
      popup_border: t.strong,
      popup_highlight: t.hover,
      popup_highlight_text: text,
      sidebar: t.base,
      sidebar_text: text,
      sidebar_border: t.border,
      sidebar_highlight: s.accent,
      sidebar_highlight_text: textOn(s.accent),
      icons: "#d6d6d6",
      icons_attention: s.accent,
    },
    properties: { color_scheme: "dark", content_color_scheme: "dark" },
  });

  await browser.ribbonbird.apply({
    ...s,
    colors: t,
    textScale: TEXT_SIZES[s.textSize].scale,
    accentText: textOn(s.accent),
  });
}

// Kolejka: szybkie zmiany w ustawieniach nie mogą się na siebie nakładać.
let queue = Promise.resolve();
function schedule() {
  queue = queue.then(apply).catch(console.error);
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    schedule();
  }
});
schedule();
