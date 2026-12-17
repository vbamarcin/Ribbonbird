"use strict";

async function apply() {
  const s = resolveMode(
    normalizeSettings(await browser.storage.local.get()),
    await browser.ribbonbird.systemDark()
  );
  const t = palette(s);
  const text = t.text;
  const accent = accentFor(s);

  await browser.theme.update({
    colors: {
      frame: t.deep,
      frame_inactive: t.deep,
      tab_background_text: t.text2,
      tab_selected: t.base,
      tab_text: text,
      tab_line: accent,
      toolbar: t.base,
      toolbar_text: text,
      toolbar_field: t.raised,
      toolbar_field_text: text,
      toolbar_field_border: t.border,
      toolbar_field_focus: t.raised,
      toolbar_field_border_focus: accent,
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
      sidebar_highlight: accent,
      sidebar_highlight_text: textOn(accent),
      icons: t.text2,
      icons_attention: accent,
    },
    properties: { color_scheme: s.mode, content_color_scheme: s.mode },
  });

  // Tryb lekki wyłącza to, co kosztuje przy każdym rysowaniu listy.
  const effective = s.lite ? { ...s, preview: false, avatars: false, rounded: false } : s;

  await browser.ribbonbird.apply({
    ...effective,
    accent,
    chosenAccent: s.accent,
    accents: ACCENTS,
    colors: t,
    textScale: TEXT_SIZES[s.textSize].scale,
    accentText: textOn(accent),
  });
}

// Kolejka: szybkie zmiany w ustawieniach nie mogą się na siebie nakładać.
let queue = Promise.resolve();
function schedule() {
  queue = queue.then(apply).catch(console.error);
}

browser.ribbonbird.onSettingRequest.addListener(patch => {
  browser.storage.local.set(patch);
});

// Tryb automatyczny: przy zmianie ustawienia systemu przeliczamy motyw.
browser.ribbonbird.onSystemThemeChanged.addListener(schedule);

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    schedule();
  }
});
schedule();
