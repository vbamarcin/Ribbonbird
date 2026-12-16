"use strict";

// Wspólne dla tła i strony ustawień.
const DEFAULTS = {
  accent: "#479ef5",
  tone: "graphite",
  textSize: "medium",
  avatars: true,
  preview: true,
  rounded: true,
  commandBar: true,
  ribbon: true,
  compact: true,
  threadSingle: true,
  threadExpand: true,
  avatarShape: "circle",
  threePane: true,
  icons: true,
};

const TONES = {
  graphite: { deep: "#141414", base: "#1f1f1f", raised: "#292929", hover: "#333333", border: "#383838", strong: "#525252" },
  midnight: { deep: "#0c111b", base: "#121927", raised: "#1a2335", hover: "#232e45", border: "#2a3650", strong: "#43547a" },
  black: { deep: "#000000", base: "#0a0a0a", raised: "#141414", hover: "#1f1f1f", border: "#262626", strong: "#404040" },
};

// Skala względem czcionki interfejsu Thunderbirda (domyślnie 12 px),
// więc Ctrl + / Ctrl - nadal działa.
const TEXT_SIZES = {
  small: { scale: 1 },
  medium: { scale: 13 / 12 },
  large: { scale: 14 / 12 },
};

function normalizeSettings(stored) {
  const s = { ...DEFAULTS, ...stored };
  if (!/^#[0-9a-f]{6}$/i.test(s.accent)) {
    s.accent = DEFAULTS.accent;
  }
  if (!TONES[s.tone]) {
    s.tone = DEFAULTS.tone;
  }
  if (!TEXT_SIZES[s.textSize]) {
    s.textSize = DEFAULTS.textSize;
  }
  return s;
}

// Czarny albo biały tekst na tle w kolorze przewodnim (wg kontrastu WCAG).
function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.24 ? "#0b0b0b" : "#ffffff";
}
