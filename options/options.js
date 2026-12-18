"use strict";

const msg = key => browser.i18n.getMessage(key) || key;

const size = bytes => {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) {
    bytes /= 1024;
    i++;
  }
  return `${bytes.toLocaleString(undefined, { maximumFractionDigits: i > 1 ? 1 : 0 })} ${units[i]}`;
};

async function diagnose() {
  const d = await browser.ribbonbird.diagnostics();
  document.getElementById("diagTotal").textContent = size(d.total);
  document.getElementById("diagReclaim").textContent = size(d.reclaimable);
  const list = document.getElementById("diagFolders");
  list.replaceChildren(
    ...d.biggest.map(f => {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = `${f.name} (${f.account})`;
      const value = document.createElement("b");
      value.textContent = size(f.size);
      item.append(name, value);
      return item;
    })
  );
  document.getElementById("diagAddons").textContent = d.addons.join(", ") || "-";
  for (const input of document.querySelectorAll("input[data-perf]")) {
    input.checked = d[input.dataset.perf];
  }
}

function buildPerformance() {
  for (const input of document.querySelectorAll("input[data-perf]")) {
    input.addEventListener("change", () =>
      browser.ribbonbird.setPerformanceOption(input.dataset.perf, input.checked)
    );
  }
  document.getElementById("refresh").addEventListener("click", diagnose);
  document.getElementById("compact").addEventListener("click", async () => {
    await browser.ribbonbird.compactFolders();
    document.getElementById("compactStatus").textContent = msg("compactStarted");
    setTimeout(diagnose, 4000);
  });
  diagnose();
}

function buildUpdates() {
  const status = document.getElementById("updateStatus");
  const install = document.getElementById("installUpdate");
  const version = browser.runtime.getManifest().version;
  status.textContent = browser.i18n.getMessage("installedVersion", version);
  document.getElementById("checkUpdate").addEventListener("click", async () => {
    install.hidden = true;
    status.textContent = msg("checking");
    const result = await browser.ribbonbird.checkUpdate();
    if (result.available) {
      status.textContent = browser.i18n.getMessage("updateAvailable", result.available);
      install.hidden = false;
    } else {
      status.textContent = result.failed
        ? msg("updateFailed")
        : browser.i18n.getMessage("upToDate", result.current);
    }
  });
  install.addEventListener("click", () => {
    status.textContent = msg("installing");
    browser.ribbonbird.installUpdate();
  });
}

function translatePage() {
  document.documentElement.lang = browser.i18n.getUILanguage();
  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = msg(el.dataset.i18n);
  }
}

let settings;
let systemDark = false;

function save(patch) {
  settings = { ...settings, ...patch };
  render();
  return browser.storage.local.set(patch);
}

function choice(container, value, label, onPick) {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("role", "radio");
  button.dataset.value = value;
  button.title = label;
  button.addEventListener("click", onPick);
  container.appendChild(button);
  return button;
}

function build() {
  const swatches = document.getElementById("swatches");
  for (const [id, color] of Object.entries(ACCENTS)) {
    const name = msg(`color_${id}`);
    const b = choice(swatches, color, name, () => save({ accent: color }));
    b.className = "swatch";
    b.setAttribute("aria-label", name);
    b.style.setProperty("--c", color);
  }
  const picker = document.createElement("input");
  picker.type = "color";
  picker.id = "custom";
  picker.title = msg("customColor");
  picker.setAttribute("aria-label", msg("customColor"));
  picker.addEventListener("change", () => save({ accent: picker.value }));
  swatches.appendChild(picker);

  const modes = document.getElementById("modes");
  for (const key of MODES) {
    const name = msg(`mode_${key}`);
    choice(modes, key, name, () => save({ mode: key })).textContent = name;
  }

  const tones = document.getElementById("tones");
  for (const [key, tone] of Object.entries(TONES)) {
    const name = msg(`tone_${key}`);
    const setting = tone.mode === "light" ? "lightTone" : "tone";
    const button = choice(tones, key, name, () => save({ [setting]: key }));
    button.textContent = name;
    button.dataset.mode = tone.mode;
  }

  const densities = document.getElementById("densities");
  for (const key of DENSITIES) {
    const name = msg(`density_${key}`);
    choice(densities, key, name, () => save({ density: key })).textContent = name;
  }

  const sizes = document.getElementById("sizes");
  for (const key of Object.keys(TEXT_SIZES)) {
    const name = msg(`size_${key}`);
    choice(sizes, key, name, () => save({ textSize: key })).textContent = name;
  }

  for (const input of document.querySelectorAll("input[data-key]")) {
    const key = input.dataset.key;
    input.addEventListener("change", () => {
      const value =
        key === "avatarShape" ? (input.checked ? "circle" : "square") : input.checked;
      save({ [key]: value });
    });
  }

  document.getElementById("snippetAdd").addEventListener("click", () => {
    save({ snippets: [...settings.snippets, { name: "", text: "" }] });
    buildSnippets();
    document.querySelector("#snippetList .snippet:last-child input")?.focus();
  });

  setupTabs();
  const server = document.getElementById("meetServer");
  server.value = settings.meetServer;
  server.addEventListener("change", () => {
    save({ meetServer: server.value });
    // Pokazuje adres tak, jak będzie użyty (błędny wraca do domyślnego).
    server.value = normalizeSettings({ meetServer: server.value }).meetServer;
  });
  setupAi();

  document.getElementById("quickAdd").addEventListener("click", () => {
    save({ quickSteps: [...settings.quickSteps, { name: "", markRead: false, flag: false, tag: "", moveTo: "" }] });
    buildQuick();
  });

  document.getElementById("quickExamples").addEventListener("click", () => {
    const names = new Set(settings.quickSteps.map(step => step.name));
    save({ quickSteps: [...settings.quickSteps, ...exampleSteps().filter(step => !names.has(step.name))].slice(0, 12) });
    buildQuick();
  });

  document.getElementById("reset").addEventListener("click", () => {
    save({ ...DEFAULTS, quickSteps: exampleSteps() });
    buildQuick();
  });
}

// Asystent AI: dostawca, model, klucz (w menedżerze haseł) i style przepisywania.
// Built in, so the choice works even when the add-on does not answer. Keep in step with api/ai.js.
const AI_PROVIDERS_BUILTIN = [
  { id: "openai", name: "OpenAI", model: "gpt-6-luna" },
  { id: "anthropic", name: "Anthropic (Claude)", model: "claude-haiku-5-5" },
  { id: "gemini", name: "Google (Gemini)", model: "gemini-3.8-flash" },
  { id: "grok", name: "xAI (Grok)", model: "grok-4.3" },
  { id: "groq", name: "Groq", model: "openai/gpt-oss-120b" },
  { id: "openrouter", name: "OpenRouter", model: "openai/gpt-6-luna" },
  { id: "ollama", name: "Ollama (local)", model: "llama3.2", noKey: true },
];
let aiProviders = AI_PROVIDERS_BUILTIN;
// A call to the add-on that never throws: failure is shown on the page and a fallback is returned.
async function ribbonCall(name, args, fallback) {
  try {
    return await browser.ribbonbird[name](...args);
  } catch (e) {
    const note = document.getElementById("aiTestResult");
    if (note) {
      note.textContent = `${msg("aiError")} ${name}: ${e?.message || e}`;
    }
    return fallback;
  }
}
async function setupAi() {
  const $ = id => document.getElementById(id);
  // Buttons on the page, not a drop-down list: its pop-up does not open in every Thunderbird.
  for (const p of aiProviders) {
    const label = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "aiProvider";
    radio.value = p.id;
    label.append(radio, p.name);
    $("aiProvider").append(label);
  }
  $("aiProvider").addEventListener("change", event => {
    save({ aiProvider: event.target.value });
    showProvider();
  });
  $("aiModel").addEventListener("change", () =>
    save({ aiModels: { ...settings.aiModels, [settings.aiProvider]: $("aiModel").value } })
  );
  $("aiUrl").addEventListener("change", () => save({ aiOllamaUrl: $("aiUrl").value }));
  $("aiKeySave").addEventListener("click", async () => {
    if ($("aiKey").value.trim()) {
      await ribbonCall("aiSetKey", [settings.aiProvider, $("aiKey").value]);
      $("aiKey").value = "";
      showProvider();
    }
  });
  $("aiKeyRemove").addEventListener("click", async () => {
    await ribbonCall("aiSetKey", [settings.aiProvider, ""]);
    showProvider();
  });
  $("aiTest").addEventListener("click", async () => {
    $("aiTestResult").textContent = msg("aiWorking");
    const error = await ribbonCall("aiTest", [settings.aiProvider, $("aiModel").value, settings.aiOllamaUrl], null);
    if (error === null) {
      return;
    }
    $("aiTestResult").textContent = error ? `${msg("aiError")} ${error}` : msg("aiTestOk");
  });
  $("aiStyleAdd").addEventListener("click", () => {
    save({ aiStyles: [...aiStyles(), { name: "", prompt: "" }] });
    buildAiStyles();
  });
  showProvider();
  buildAiStyles();
  $("aiImportRow").hidden = !(await ribbonCall("aiOldFound", [], false));
  $("aiImport").addEventListener("click", async () => {
    $("aiImportState").textContent = msg("aiWorking");
    const old = await ribbonCall("aiImport", [], null);
    if (!old) {
      $("aiImportState").textContent = msg("aiImportFailed");
      return;
    }
    const names = new Set(settings.aiStyles.map(style => style.name));
    const added = old.styles.filter(style => !names.has(style.name));
    save({
      aiEnabled: true,
      aiProvider: old.provider || settings.aiProvider,
      aiModels: { ...settings.aiModels, ...old.models },
      aiOllamaUrl: old.ollamaUrl || settings.aiOllamaUrl,
      aiStyles: [...settings.aiStyles, ...added],
    });
    document.querySelector('[data-key="aiEnabled"]').checked = true;
    showProvider();
    buildAiStyles();
    $("aiImportState").textContent =
      `${msg("aiImportDone")} ${old.keys} / ${added.length}` + (old.unreadable ? ` ${msg("aiImportUnreadable")}` : "");
  });
}

async function showProvider() {
  const $ = id => document.getElementById(id);
  const p = aiProviders.find(item => item.id === settings.aiProvider) || aiProviders[0];
  if (!p) {
    return;
  }
  document.querySelector(`#aiProvider input[value="${p.id}"]`).checked = true;
  $("aiModel").value = settings.aiModels[p.id] || "";
  $("aiModel").placeholder = p.model;
  $("aiUrl").value = settings.aiOllamaUrl;
  $("aiUrlRow").hidden = p.id !== "ollama";
  $("aiKeyRow").hidden = $("aiKeySave").hidden = $("aiKeyRemove").hidden = p.noKey;
  $("aiTestResult").textContent = "";
  const saved = !p.noKey && (await ribbonCall("aiHasKey", [p.id], false));
  $("aiKeyState").textContent = msg(saved ? "aiKeySaved" : "aiKeyMissing");
}

// Zakładki z boku, jak w ustawieniach Thunderbirda: [id, klucz nazwy, ikona].
const PAGES = [
  ["look", "tabLook", "sun"],
  ["list", "secList", "cards"],
  ["layout", "secLayout", "columns"],
  ["snippets", "secSnippets", "snippet"],
  ["ai", "secAi", "sparkle"],
  ["quick", "secQuick", "quick"],
  ["meet", "secMeet", "video"],
  ["perf", "secPerf", "largest"],
  ["about", "secUpdates", "update"],
];

function showPage(id) {
  for (const section of document.querySelectorAll("section[data-tab]")) {
    section.hidden = section.dataset.tab !== id;
  }
  for (const tab of document.querySelectorAll("#tabs button")) {
    tab.setAttribute("aria-selected", tab.dataset.page === id);
  }
}

// Adres z #sekcją (np. z przycisku „Fragmenty”) otwiera właściwą zakładkę.
function pageFromHash() {
  const target = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
  return target?.dataset?.tab;
}

// Ikony wstążki używają kolorów kontekstowych, których zwykła strona nie zna,
// więc do maski trafia ich kopia w jednym kolorze.
async function paintIcon(mark, icon) {
  const svg = (await (await fetch(`../icons/r-${icon}.svg`)).text())
    .replace(/context-fill-opacity|context-stroke-opacity/g, "1")
    .replace(/context-fill|context-stroke/g, "black");
  mark.style.setProperty("--icon", `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
}

function setupTabs() {
  const nav = document.getElementById("tabs");
  for (const [id, label, icon] of PAGES) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.role = "tab";
    tab.dataset.page = id;
    const mark = document.createElement("span");
    mark.className = "tab-icon";
    paintIcon(mark, icon);
    tab.append(mark, msg(label));
    tab.addEventListener("click", () => {
      showPage(id);
      history.replaceState(null, "", location.pathname + location.search);
      window.scrollTo(0, 0);
    });
    nav.append(tab);
  }
  showPage(pageFromHash() || "look");
  window.addEventListener("hashchange", () => showPage(pageFromHash() || "look"));
}

// Własne style: trafiają do menu „Przepisz” pod „Moje style”, obok wbudowanych.
const aiStyles = () => settings.aiStyles;

function buildAiStyles() {
  const list = document.getElementById("aiStyleList");
  list.replaceChildren();
  const collect = () =>
    save({
      aiStyles: [...list.querySelectorAll(".snippet")].map(row => ({
        name: row.querySelector("input").value,
        prompt: row.querySelector("textarea").value,
      })),
    });
  aiStyles().forEach((style, index) => {
    const row = document.createElement("div");
    row.className = "snippet";
    const name = document.createElement("input");
    name.type = "text";
    name.value = style.name;
    name.placeholder = msg("aiStyleName");
    name.setAttribute("aria-label", msg("aiStyleName"));
    const prompt = document.createElement("textarea");
    prompt.rows = 2;
    prompt.value = style.prompt;
    prompt.placeholder = msg("aiStylePrompt");
    prompt.setAttribute("aria-label", msg("aiStylePrompt"));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = msg("snippetRemove");
    remove.addEventListener("click", () => {
      save({ aiStyles: aiStyles().filter((_, i) => i !== index) });
      buildAiStyles();
    });
    name.addEventListener("change", collect);
    prompt.addEventListener("change", collect);
    row.append(name, prompt, remove);
    list.append(row);
  });
}

// Fragmenty tekstu: lista wierszy (nazwa + treść), zapisywana przy każdej zmianie.
let snippetsShown = "";
function buildSnippets() {
  const list = document.getElementById("snippetList");
  snippetsShown = JSON.stringify(settings.snippets);
  list.replaceChildren();
  const save_ = () => {
    const rows = [...list.querySelectorAll(".snippet")].map(row => ({
      name: row.querySelector("input").value,
      text: row.querySelector("textarea").value,
    }));
    snippetsShown = JSON.stringify(rows);
    save({ snippets: rows });
  };
  settings.snippets.forEach((snippet, index) => {
    const row = document.createElement("div");
    row.className = "snippet";
    const name = document.createElement("input");
    name.type = "text";
    name.value = snippet.name;
    name.placeholder = msg("snippetName");
    name.setAttribute("aria-label", msg("snippetName"));
    const text = document.createElement("textarea");
    text.value = snippet.text;
    text.rows = 3;
    text.placeholder = msg("snippetText");
    text.setAttribute("aria-label", msg("snippetText"));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = msg("snippetRemove");
    remove.addEventListener("click", () => {
      save({ snippets: settings.snippets.filter((_, i) => i !== index) });
      buildSnippets();
    });
    name.addEventListener("change", save_);
    text.addEventListener("change", save_);
    row.append(name, text, remove);
    list.append(row);
  });
}

// Szybkie kroki: nazwa, oznaczenia i folder docelowy. Listy folderów i etykiet
// pochodzą z Thunderbirda (API dodatku), bo strona ustawień ich nie widzi.
let quickShown = "";
async function buildQuick() {
  const list = document.getElementById("quickList");
  quickShown = JSON.stringify(settings.quickSteps);
  const [folders, tags] = await Promise.all([
    browser.ribbonbird.listFolders().catch(() => []),
    browser.ribbonbird.listTags().catch(() => []),
  ]);
  list.replaceChildren();
  const collect = () => {
    const rows = [...list.querySelectorAll(".quick")].map(row => ({
      name: row.querySelector(".q-name").value,
      markRead: row.querySelector(".q-read").checked,
      flag: row.querySelector(".q-flag").checked,
      tag: row.querySelector(".q-tag").value,
      moveTo: row.querySelector(".q-move").value,
    }));
    quickShown = JSON.stringify(rows);
    save({ quickSteps: rows });
  };
  const option = (select, value, label) => {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = label;
    select.append(o);
  };
  const check = (cls, label, value) => {
    const wrap = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = cls;
    box.checked = value;
    box.addEventListener("change", collect);
    wrap.append(box, " " + label);
    return wrap;
  };
  const pick = (cls, label, select) => {
    select.className = cls;
    select.addEventListener("change", collect);
    const wrap = document.createElement("label");
    wrap.append(label + " ", select);
    return wrap;
  };
  settings.quickSteps.forEach((step, index) => {
    const row = document.createElement("div");
    row.className = "quick";
    const name = document.createElement("input");
    name.type = "text";
    name.className = "q-name";
    name.value = step.name;
    name.placeholder = msg("quickName");
    name.setAttribute("aria-label", msg("quickName"));
    name.addEventListener("change", collect);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = msg("snippetRemove");
    remove.addEventListener("click", () => {
      save({ quickSteps: settings.quickSteps.filter((_, i) => i !== index) });
      buildQuick();
    });
    const tag = document.createElement("select");
    option(tag, "", msg("quickNone"));
    for (const item of tags) {
      option(tag, item.key, item.name);
    }
    if (step.tag && !tags.some(item => item.key === step.tag)) {
      option(tag, step.tag, step.tag);
    }
    tag.value = step.tag;
    const move = document.createElement("select");
    option(move, "", msg("quickNone"));
    option(move, "trash", msg("quickTrash"));
    for (const item of folders) {
      option(move, item.uri, item.name);
    }
    if (step.moveTo && step.moveTo !== "trash" && !folders.some(item => item.uri === step.moveTo)) {
      option(move, step.moveTo, "? " + step.moveTo);
    }
    move.value = step.moveTo;
    row.append(
      name,
      remove,
      check("q-read", msg("quickRead"), step.markRead),
      check("q-flag", msg("quickFlag"), step.flag),
      pick("q-tag", msg("quickTag"), tag),
      pick("q-move", msg("quickMove"), move)
    );
    list.append(row);
  });
}

function render() {
  // settings.mode to wybór użytkownika (także "auto"), view.mode to faktyczny.
  const view = resolveMode(settings, systemDark);
  const t = palette(view);
  document.documentElement.style.colorScheme = view.mode;
  const style = document.documentElement.style;
  style.setProperty("--accent", accentFor(view));
  style.setProperty("--accent-text", textOn(accentFor(view)));
  for (const key of ["deep", "base", "raised", "hover", "border"]) {
    style.setProperty(`--${key}`, t[key]);
  }
  style.setProperty("--text", t.text);
  style.setProperty("--text-strong", t.textStrong);
  style.setProperty("--text-muted", t.textMuted);
  style.setProperty("--text-2", t.text2);
  for (const b of document.querySelectorAll("#swatches button")) {
    b.setAttribute("aria-checked", b.dataset.value === settings.accent);
  }
  for (const b of document.querySelectorAll("#modes button")) {
    b.setAttribute("aria-checked", b.dataset.value === settings.mode);
  }
  const tone = view.mode === "light" ? settings.lightTone : settings.tone;
  for (const b of document.querySelectorAll("#tones button")) {
    b.hidden = b.dataset.mode !== view.mode;
    b.setAttribute("aria-checked", b.dataset.value === tone);
  }
  for (const b of document.querySelectorAll("#densities button")) {
    b.setAttribute("aria-checked", b.dataset.value === settings.density);
  }
  for (const b of document.querySelectorAll("#sizes button")) {
    b.setAttribute("aria-checked", b.dataset.value === settings.textSize);
  }
  document.getElementById("custom").value = settings.accent;
  for (const input of document.querySelectorAll("input[data-key]")) {
    const key = input.dataset.key;
    input.checked = key === "avatarShape" ? settings[key] === "circle" : settings[key];
  }
  document.body.classList.toggle("square", settings.avatarShape === "square");
  document.body.classList.toggle("no-avatars", !settings.avatars);
}

browser.storage.onChanged.addListener(async (changes, area) => {
  if (area === "local" && settings) {
    settings = normalizeSettings(await browser.storage.local.get());
    if (JSON.stringify(settings.snippets) !== snippetsShown) {
      buildSnippets();
    }
    if (JSON.stringify(settings.quickSteps) !== quickShown) {
      buildQuick();
    }
    render();
  }
});

browser.ribbonbird.onSystemThemeChanged.addListener(async () => {
  systemDark = await browser.ribbonbird.systemDark();
  if (settings) {
    render();
  }
});

Promise.all([browser.storage.local.get(), browser.ribbonbird.systemDark()]).then(([stored, dark]) => {
  systemDark = dark;
  settings = normalizeSettings(stored);
  translatePage();
  build();
  buildSnippets();
  buildQuick();
  render();
  buildPerformance();
  buildUpdates();
});
