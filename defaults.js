"use strict";

// Wspólne dla tła i strony ustawień.
const DEFAULTS = {
  accent: "#479ef5",
  mode: "dark",
  tone: "graphite",
  lightTone: "snow",
  textSize: "medium",
  avatars: true,
  preview: true,
  rounded: true,
  commandBar: true,
  contextMenu: true,
  storageWidget: true,
  lite: false,
  bodyLight: false,
  ribbon: true,
  density: "compact",
  threadSingle: true,
  threadExpand: true,
  avatarShape: "circle",
  threePane: true,
  icons: true,
  snippets: [],
  quickSteps: [],
  storageAlert: true,
  meetServer: "https://meet.jit.si/",
  aiEnabled: false,
  aiProvider: "openai",
  aiModels: {},
  aiOllamaUrl: "http://localhost:11434/v1",
  aiStyles: [],
};

const ACCENTS = {
  blue: "#479ef5",
  teal: "#2aa9b8",
  green: "#54b054",
  lime: "#a4cc44",
  amber: "#eaa300",
  orange: "#f7894a",
  red: "#e5626a",
  pink: "#e870c0",
  violet: "#a78bfa",
  indigo: "#7b83eb",
};

// Kolory tekstu zależą od trybu, tła od wybranego wariantu.
const MODE_COLORS = {
  dark: {
    text: "#f3f3f3", textStrong: "#ffffff", text2: "#c8c8c8", textRead: "#c4c4c4", textDim: "#949494",
    textMuted: "#a8a8a8", textPreview: "#8f8f8f", textPreviewNew: "#e4e4e4", iconFg: "#b8b8b8",
    tagL: 0.72, tagNewL: 0.87, tagIconFillL: 0.45, tagIconStrokeL: 0.78, shadow: "rgb(0 0 0 / 0.45)",
    ribbonIcon: "#e0e0e0", green: "#6ccb6c", blue: "#62abf5", purple: "#c59bf5", orange: "#f7a35c", red: "#f27d82",
  },
  light: {
    text: "#1b1b1f", textStrong: "#000000", text2: "#45474d", textRead: "#3d3f45", textDim: "#63666d",
    textMuted: "#6b6e75", textPreview: "#73767d", textPreviewNew: "#26272b", iconFg: "#55585f",
    tagL: 0.52, tagNewL: 0.42, tagIconFillL: 0.85, tagIconStrokeL: 0.52, shadow: "rgb(0 0 0 / 0.14)",
    ribbonIcon: "#3c3f45", green: "#1e7d2c", blue: "#1565c0", purple: "#7438bd", orange: "#b85a00", red: "#c02f3a",
  },
};

const TONES = {
  graphite: { mode: "dark", deep: "#141414", base: "#1f1f1f", raised: "#292929", hover: "#333333", border: "#383838", strong: "#525252" },
  midnight: { mode: "dark", deep: "#0c111b", base: "#121927", raised: "#1a2335", hover: "#232e45", border: "#2a3650", strong: "#43547a" },
  black: { mode: "dark", deep: "#000000", base: "#0a0a0a", raised: "#141414", hover: "#1f1f1f", border: "#262626", strong: "#404040" },
  snow: { mode: "light", deep: "#eceef2", base: "#ffffff", raised: "#f3f4f7", hover: "#e8ebf0", border: "#dfe2e8", strong: "#c2c7d0" },
  paper: { mode: "light", deep: "#e9e4da", base: "#fbf8f2", raised: "#f2eee5", hover: "#e9e3d7", border: "#ded7c9", strong: "#c3baa7" },
  sky: { mode: "light", deep: "#dfe8f5", base: "#fafcff", raised: "#eef3fb", hover: "#e2ebf8", border: "#d3deef", strong: "#aebfdc" },
};

// Paleta wybranego trybu: tło wariantu i kolory tekstu.
function palette(s) {
  const tone = TONES[s.mode === "light" ? s.lightTone : s.tone];
  return { ...MODE_COLORS[tone.mode], ...tone };
}

// Skala względem czcionki interfejsu Thunderbirda (domyślnie 12 px),
// więc Ctrl + / Ctrl - nadal działa.
const TEXT_SIZES = {
  small: { scale: 1 },
  medium: { scale: 13 / 12 },
  large: { scale: 14 / 12 },
};

// "auto" podąża za ustawieniem jasny/ciemny systemu.
const MODES = ["auto", "light", "dark"];
const DENSITIES = ["comfortable", "compact", "dense"];

// Ustawienia z faktycznym trybem (jasny albo ciemny); wybór użytkownika
// zostaje w modeSetting.
function resolveMode(s, systemDark) {
  return { ...s, modeSetting: s.mode, mode: s.mode === "auto" ? (systemDark ? "dark" : "light") : s.mode };
}

// Przykładowe szybkie kroki (etykiety: standardowe etykiety Thunderbirda).
// Nic nie kasują na stałe: najdalej przenoszą do Kosza.
function exampleSteps() {
  const name = key => globalThis.browser?.i18n.getMessage(key) || key;
  const step = (key, changes) => ({ name: name(key), markRead: false, flag: false, tag: "", moveTo: "", ...changes });
  return [
    step("quickExDone", { markRead: true }),
    step("quickExTodo", { flag: true, tag: "$label4" }),
    step("quickExImportant", { flag: true, tag: "$label1" }),
    step("quickExLater", { markRead: true, tag: "$label5" }),
    step("quickExTrash", { markRead: true, moveTo: "trash" }),
  ];
}

function normalizeSettings(stored) {
  const s = { ...DEFAULTS, ...stored };
  if (!/^#[0-9a-f]{6}$/i.test(s.accent)) {
    s.accent = DEFAULTS.accent;
  }
  if (!MODES.includes(s.mode)) {
    s.mode = DEFAULTS.mode;
  }
  if (TONES[s.tone]?.mode !== "dark") {
    s.tone = DEFAULTS.tone;
  }
  if (TONES[s.lightTone]?.mode !== "light") {
    s.lightTone = DEFAULTS.lightTone;
  }
  // Gęstość listy: wygodna, kompaktowa (2 wiersze) albo jednowierszowa.
  // Starsze ustawienia miały tylko przełącznik "compact".
  if (stored?.density === undefined && stored?.compact === false) {
    s.density = "comfortable";
  }
  if (!DENSITIES.includes(s.density)) {
    s.density = DEFAULTS.density;
  }
  // Fragmenty tekstu do okna pisania: lista { name, text }.
  s.snippets = (Array.isArray(s.snippets) ? s.snippets : [])
    .filter(item => item && typeof item.name === "string" && typeof item.text === "string")
    .slice(0, 100)
    .map(item => ({ name: item.name.slice(0, 80), text: item.text.slice(0, 20000) }));
  // Szybkie kroki: kilka akcji jednym kliknięciem na zaznaczonych wiadomościach.
  // moveTo: "" (bez przenoszenia), "trash" albo adres folderu.
  // Kto nigdy ich nie zmieniał, dostaje przykłady.
  if (stored?.quickSteps === undefined) {
    s.quickSteps = exampleSteps();
  }
  s.quickSteps = (Array.isArray(s.quickSteps) ? s.quickSteps : [])
    .filter(item => item && typeof item.name === "string")
    .slice(0, 12)
    .map(item => ({
      name: item.name.slice(0, 60),
      markRead: !!item.markRead,
      flag: !!item.flag,
      tag: typeof item.tag === "string" ? item.tag.slice(0, 100) : "",
      moveTo: typeof item.moveTo === "string" ? item.moveTo.slice(0, 2000) : "",
    }));
  // Asystent AI: domyślnie wyłączony; klucze są w menedżerze haseł, nie tutaj.
  if (typeof s.aiProvider !== "string" || !/^[a-z]{2,20}$/.test(s.aiProvider)) {
    s.aiProvider = DEFAULTS.aiProvider;
  }
  s.aiModels = Object.fromEntries(
    Object.entries(s.aiModels && typeof s.aiModels === "object" ? s.aiModels : {})
      .filter(([, model]) => typeof model === "string")
      .map(([provider, model]) => [provider, model.trim().slice(0, 100)])
  );
  if (typeof s.aiOllamaUrl !== "string" || !/^https?:\/\//i.test(s.aiOllamaUrl)) {
    s.aiOllamaUrl = DEFAULTS.aiOllamaUrl;
  }
  s.aiStyles = (Array.isArray(s.aiStyles) ? s.aiStyles : [])
    .filter(item => item && typeof item.name === "string" && typeof item.prompt === "string")
    .slice(0, 20)
    .map(item => ({ name: item.name.slice(0, 60), prompt: item.prompt.slice(0, 2000) }));
  // Serwer spotkań: tylko https, z ukośnikiem na końcu.
  const server = typeof s.meetServer === "string" ? s.meetServer.trim() : "";
  s.meetServer = /^https:\/\/[^\s"<>?#]+$/i.test(server) ? server.replace(/\/*$/, "/") : DEFAULTS.meetServer;
  s.compact = s.density !== "comfortable";
  s.dense = s.density === "dense";
  if (!TEXT_SIZES[s.textSize]) {
    s.textSize = DEFAULTS.textSize;
  }
  return s;
}

// Na jasnym tle kolor przewodni jest przyciemniany, żeby napisy były czytelne.
function accentFor(s) {
  if (s.mode !== "light") {
    return s.accent;
  }
  return "#" + [1, 3, 5]
    .map(i => Math.round(parseInt(s.accent.slice(i, i + 2), 16) * 0.8).toString(16).padStart(2, "0"))
    .join("");
}

// Czarny albo biały tekst na tle w kolorze przewodnim (wg kontrastu WCAG).
function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.24 ? "#0b0b0b" : "#ffffff";
}
