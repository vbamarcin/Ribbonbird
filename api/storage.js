/* global Services, ChromeUtils, Ci */
"use strict";

// Zajętość poczty: mały panel pod drzewem folderów. Dla każdego konta pokazuje
// kwotę z serwera (IMAP QUOTA), jeśli serwer ją podaje, a w przeciwnym razie
// rozmiar plików na dysku. Kliknięcie konta pokazuje największe foldery.
// Ładowany przez implementation.js (loadSubScript).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

const COLLAPSED = "extensions.ribbonbird.storageCollapsed";
const XHTML = "http://www.w3.org/1999/xhtml";
const UNITS = ["B", "KB", "MB", "GB", "TB"];
// Konta bez poczty do zmierzenia.
const SKIP_TYPES = ["rss", "nntp", "movemail"];
const TOP = 5;
const REFRESH_MS = 4000;
const DISK_MS = 120000;
// Ostrzeżenie o pełnej skrzynce: od 90% kwoty, ponownie dopiero po spadku poniżej 85%.
const ALERTED = "extensions.ribbonbird.storageAlerted";
const ALERT_AT = 0.9;
const ALERT_OFF = 0.85;

const fill = (text, values) =>
  String(text).replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));

const formatBytes = bytes => {
  let value = Math.max(0, Number(bytes) || 0);
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(value)} ${UNITS[unit]}`;
};

const folderName = folder => folder.localizedName || folder.prettyName || folder.name;

// Kwota STORAGE z serwera IMAP (w KB) albo null. Dane pojawiają się po
// pierwszym wejściu w folder konta, zwykle zaraz po starcie.
const quotaOf = server => {
  if (server.type !== "imap") {
    return null;
  }
  let inbox = null;
  try {
    inbox = server.rootFolder.getFolderWithFlags(Ci.nsMsgFolderFlags.Inbox);
  } catch (e) {
    return null;
  }
  let list = [];
  try {
    // Metody IMAP są widoczne dopiero po QueryInterface (tak jak w oknie
    // właściwości folderu); bez tego getQuota bywa niedostępne.
    list = inbox?.QueryInterface(Ci.nsIMsgImapMailFolder).getQuota() || [];
  } catch (e) {
    return null;
  }
  for (const quota of list) {
    if (/STORAGE/i.test(quota.name) && quota.limit > 0) {
      return { used: quota.usage * 1024, limit: quota.limit * 1024 };
    }
  }
  return null;
};

// Rozmiary plików folderów wszystkich kont, jednym przebiegiem.
const diskUsage = () => {
  const flags = Ci.nsMsgFolderFlags;
  const accounts = new Map();
  for (const folder of MailServices.accounts.allFolders) {
    const server = folder.server;
    if (!server || SKIP_TYPES.includes(server.type)) {
      continue;
    }
    let entry = accounts.get(server.key);
    if (!entry) {
      entry = { key: server.key, server, name: server.prettyName, disk: 0, folders: [] };
      accounts.set(server.key, entry);
    }
    if (folder.isServer || folder.getFlag(flags.Virtual)) {
      continue;
    }
    let size = 0;
    try {
      size = folder.sizeOnDisk;
    } catch (e) {
      continue;
    }
    if (size > 0) {
      entry.disk += size;
      entry.folders.push({ name: folderName(folder), size });
    }
  }
  for (const entry of accounts.values()) {
    entry.folders.sort((a, b) => b.size - a.size);
  }
  return [...accounts.values()].filter(entry => !entry.server.hidden);
};

this.storageTools = {
  format: formatBytes,

  // Konta z kwotą powyżej progu, o których jeszcze nie ostrzegaliśmy.
  due() {
    let seen = {};
    try {
      seen = JSON.parse(Services.prefs.getStringPref(ALERTED, "{}"));
    } catch (e) {
      seen = {};
    }
    const servers = new Map();
    for (const folder of MailServices.accounts.allFolders) {
      if (folder.server?.type === "imap") {
        servers.set(folder.server.key, folder.server);
      }
    }
    const out = [];
    for (const [key, server] of servers) {
      const quota = quotaOf(server);
      if (!quota) {
        continue;
      }
      const ratio = quota.used / quota.limit;
      if (ratio >= ALERT_AT && !seen[key]) {
        seen[key] = true;
        out.push({ name: server.prettyName, ratio, free: Math.max(0, quota.limit - quota.used) });
      } else if (ratio < ALERT_OFF && seen[key]) {
        delete seen[key];
      }
    }
    Services.prefs.setStringPref(ALERTED, JSON.stringify(seen));
    return out;
  },

  // Stan do wyświetlenia: [{key, name, used, limit, disk, imap, folders}].
  collect(cache) {
    return cache.map(entry => {
      const quota = quotaOf(entry.server);
      return {
        key: entry.key,
        name: entry.name,
        used: quota ? quota.used : entry.disk,
        limit: quota ? quota.limit : 0,
        disk: entry.disk,
        imap: entry.server.type === "imap",
        folders: entry.folders,
      };
    });
  },

  attach(doc, t) {
    const pane = doc.getElementById("folderPane");
    const tree = doc.getElementById("folderTree");
    if (!pane || !tree || doc.getElementById("om-storage")) {
      return null;
    }
    const win = doc.defaultView;
    const el = (tag, className, text) => {
      const node = doc.createElementNS(XHTML, tag);
      if (className) {
        node.className = className;
      }
      if (text !== undefined) {
        node.textContent = text;
      }
      return node;
    };

    const root = el("div");
    root.id = "om-storage";
    const head = el("button", "om-st-head");
    head.type = "button";
    head.append(el("span", "om-st-title", t("storageTitle")), el("span", "om-st-chevron"));
    const list = el("div", "om-st-list");
    root.append(head, list);
    // Panel stoi pod drzewem folderów.
    tree.after(root);

    let collapsed = Services.prefs.getBoolPref(COLLAPSED, false);
    const open = new Set();
    let cache = [];
    let cacheAt = 0;
    let shown = "";
    let accountCount = MailServices.accounts.accounts.length;

    const render = () => {
      const infos = this.collect(cache);
      // Bez zmian nie ruszamy wierszy, żeby nie gubić kliknięć.
      const signature = JSON.stringify([collapsed, [...open], infos.map(info => [
        info.key, info.name, info.used, info.limit, info.disk, info.folders.slice(0, TOP),
      ])]);
      if (signature === shown) {
        return;
      }
      shown = signature;
      root.toggleAttribute("data-collapsed", collapsed);
      head.setAttribute("aria-expanded", String(!collapsed));
      list.replaceChildren();
      for (const info of infos) {
        const row = el("div", "om-st-row");
        const line = el("button", "om-st-line");
        line.type = "button";
        const ring = el("span", "om-st-ring");
        const body = el("span", "om-st-body");
        body.append(el("span", "om-st-name", info.name));
        let state = "ok";
        if (info.limit) {
          const ratio = Math.min(1, info.used / info.limit);
          state = ratio >= 0.95 ? "full" : ratio >= 0.8 ? "warn" : "ok";
          ring.style.setProperty("--p", String(Math.max(1, Math.round(ratio * 100))));
          ring.append(el("span", "om-st-value", `${Math.round(ratio * 100)}%`));
          body.append(el("span", "om-st-note", fill(t("storageOf"), {
            used: formatBytes(info.used),
            limit: formatBytes(info.limit),
          })));
          row.title = info.name + "\n" + fill(t("storageTipQuota"), {
            free: formatBytes(Math.max(0, info.limit - info.used)),
            disk: formatBytes(info.disk),
          });
        } else {
          ring.dataset.kind = "disk";
          body.append(el("span", "om-st-note", fill(t(info.imap ? "storageDiskImap" : "storageDisk"), {
            size: formatBytes(info.disk),
          })));
          row.title = info.name + "\n" + t(info.imap ? "storageTipNoQuota" : "storageTipDisk");
        }
        line.append(ring, body);
        row.append(line);
        row.dataset.state = state;
        if (open.has(info.key) && info.folders.length) {
          const top = el("ul", "om-st-top");
          for (const folder of info.folders.slice(0, TOP)) {
            const item = el("li");
            item.append(el("span", "om-st-fname", folder.name), el("span", "om-st-fsize", formatBytes(folder.size)));
            top.append(item);
          }
          row.append(top);
        }
        line.addEventListener("click", () => {
          if (open.has(info.key)) {
            open.delete(info.key);
          } else {
            open.add(info.key);
          }
          render();
        });
        list.append(row);
      }
      root.hidden = cache.length === 0;
    };

    const update = force => {
      const now = Date.now();
      // Nowe lub usunięte konto widać od razu, rozmiary odświeżamy rzadziej.
      const count = MailServices.accounts.accounts.length;
      if (force || count !== accountCount || now - cacheAt > DISK_MS) {
        accountCount = count;
        try {
          cache = diskUsage();
        } catch (e) {
          console.error("ribbonbird storage:", e);
          cache = [];
        }
        cacheAt = now;
      }
      render();
    };

    head.addEventListener("click", () => {
      collapsed = !collapsed;
      Services.prefs.setBoolPref(COLLAPSED, collapsed);
      render();
    });

    // Kwoty IMAP pojawiają się z opóźnieniem, więc odczyt co jakiś czas.
    const timer = win.setInterval(() => update(false), REFRESH_MS);
    const first = win.setTimeout(() => update(true), 1500);
    update(true);

    return {
      refresh: () => update(true),
      remove() {
        win.clearInterval(timer);
        win.clearTimeout(first);
        root.remove();
      },
    };
  },
};
