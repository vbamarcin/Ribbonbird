/* global Services, ChromeUtils, Cc, Ci, IOUtils, PathUtils */
"use strict";

// Narzędzia z zakładki "Narzędzia": usuwanie duplikatów i zapis wiadomości
// do plików EML. Nic nie jest kasowane na stałe: duplikaty trafiają do Kosza,
// a pliki powstają w wybranym katalogu.
// Ładowany przez implementation.js (loadSubScript).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

const flags = Ci.nsMsgFolderFlags;
// W tych folderach duplikaty nie są błędem albo nie warto ich ruszać.
const SKIP = flags.Trash | flags.Junk | flags.Virtual | flags.Queue;

const realFolders = () =>
  MailServices.accounts.allFolders.filter(
    folder => !folder.isServer && !folder.isSpecialFolder(SKIP, true)
  );

const fill = (text, values) =>
  text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));

// Z kilku kopii zostawiamy tę, która ma więcej "wartości": gwiazdka, etykieta,
// potem najstarsza.
const score = hdr => (hdr.isFlagged ? 2 : 0) + (hdr.getStringProperty("keywords") ? 1 : 0);

this.toolsTools = {
  // Duplikaty w obrębie jednego folderu, po nagłówku Message-ID. Ta sama
  // wiadomość w dwóch różnych folderach nie jest duplikatem.
  scan(folders) {
    const found = [];
    for (const folder of folders) {
      let db;
      try {
        db = folder.msgDatabase;
      } catch (e) {
        continue; // folder bez bazy (np. niepobrany)
      }
      if (!db) {
        continue;
      }
      const groups = new Map();
      for (const hdr of folder.messages) {
        const id = hdr.messageId;
        // Thunderbird nadaje wiadomościom bez nagłówka własny identyfikator "md5:...";
        // bez prawdziwego Message-ID nie ma pewności, że to ta sama wiadomość.
        if (!id || id.startsWith("md5:")) {
          continue;
        }
        if (!groups.has(id)) {
          groups.set(id, []);
        }
        groups.get(id).push(hdr);
      }
      const dupes = [];
      const sets = [];
      for (const copies of groups.values()) {
        if (copies.length < 2) {
          continue;
        }
        copies.sort((a, b) => score(b) - score(a) || a.messageKey - b.messageKey);
        sets.push(copies); // pierwsza kopia zostaje
        dupes.push(...copies.slice(1));
      }
      if (dupes.length) {
        found.push({ folder, dupes, sets });
      }
    }
    return found;
  },

  trashOf(folder) {
    return folder.server.rootFolder.getFolderWithFlags(flags.Trash);
  },

  // Przenosi duplikaty do Kosza ich konta. Zwraca liczbę przeniesionych.
  async trash(found, msgWindow) {
    let moved = 0;
    for (const { folder, dupes } of found) {
      const trash = this.trashOf(folder);
      if (!trash) {
        throw new Error("no-trash:" + folder.server.prettyName);
      }
      await new Promise(resolve => {
        const listener = {
          QueryInterface: ChromeUtils.generateQI(["nsIMsgCopyServiceListener"]),
          onStartCopy() {},
          onProgress() {},
          setMessageKey() {},
          getMessageId() {
            return null;
          },
          onStopCopy() {
            resolve();
          },
        };
        MailServices.copy.copyMessages(folder, dupes, trash, true, listener, msgWindow, false);
      });
      moved += dupes.length;
    }
    return moved;
  },

  safeName(text) {
    return (text || "")
      .normalize()
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/, "")
      .slice(0, 70);
  },

  // Zapisuje jedną wiadomość do pliku (ścieżka).
  saveTo(hdr, path, msgWindow) {
    const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    file.initWithPath(path);
    const uri = hdr.folder.getUriForMsg(hdr);
    return new Promise((resolve, reject) => {
      const listener = {
        QueryInterface: ChromeUtils.generateQI(["nsIUrlListener"]),
        OnStartRunningUrl() {},
        OnStopRunningUrl(url, status) {
          Components.isSuccessCode(status) ? resolve() : reject(new Error("save:" + status));
        },
      };
      const service = MailServices.messageServiceFromURI(uri);
      // Najpierw wersja z parametrem „dummy envelope” (ESR). Nowsze Thunderbirdy
      // go nie mają i odrzucają to wywołanie, zanim cokolwiek zapiszą. Odwrotna
      // kolejność nie działa: ESR przyjmuje krótsze wywołanie, ale gubi wtedy
      // pierwszą linię nagłówków.
      try {
        service.saveMessageToDisk(uri, file, false, listener, true, msgWindow);
      } catch (e) {
        service.saveMessageToDisk(uri, file, listener, true, msgWindow);
      }
    });
  },

  // Wczytuje wiadomość do porównania: nagłówki (bez X-Mozilla-*, które
  // Thunderbird dopisuje lokalnie) i treść razem z załącznikami.
  async analyze(hdr, msgWindow) {
    const dir = PathUtils.join(PathUtils.tempDir, "ribbonbird-compare");
    await IOUtils.makeDirectory(dir);
    const path = PathUtils.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2)}.eml`);
    try {
      await this.saveTo(hdr, path, msgWindow);
      const bytes = await IOUtils.read(path);
      let text = "";
      for (let i = 0; i < bytes.length; i += 32768) {
        text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      }
      const sep = text.indexOf("\r\n\r\n");
      const head = sep < 0 ? text : text.slice(0, sep);
      const body = sep < 0 ? "" : text.slice(sep + 4);
      const headers = new Map();
      for (const line of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
        const colon = line.indexOf(":");
        if (colon < 1) {
          continue;
        }
        const name = line.slice(0, colon).toLowerCase();
        if (name.startsWith("x-mozilla-")) {
          continue;
        }
        headers.set(name, (headers.get(name) ?? "") + "\n" + line.slice(colon + 1).trim());
      }
      return { headers, body };
    } finally {
      IOUtils.remove(path, { ignoreAbsent: true }).catch(() => {});
    }
  },

  // Porównuje kopię z tą, która zostaje. Zwraca zgodność treści w procentach
  // (100 tylko gdy treść jest identyczna co do znaku) i nazwy nagłówków,
  // które się różnią (np. Received, które każda kopia ma inne).
  compare(keep, copy) {
    let body = 100;
    if (keep.body !== copy.body) {
      const count = text => {
        const bag = new Map();
        const lines = text.split("\n");
        for (const line of lines) {
          bag.set(line, (bag.get(line) ?? 0) + 1);
        }
        return { bag, n: lines.length };
      };
      const x = count(keep.body);
      const y = count(copy.body);
      let common = 0;
      for (const [line, n] of x.bag) {
        common += Math.min(n, y.bag.get(line) ?? 0);
      }
      // Nigdy nie pokazujemy 100%, jeśli treść nie jest identyczna.
      body = Math.min(99.9, Math.floor((2000 * common) / (x.n + y.n)) / 10);
    }
    const names = new Set([...keep.headers.keys(), ...copy.headers.keys()]);
    const headers = [...names].filter(name => keep.headers.get(name) !== copy.headers.get(name)).sort();
    return { body, headers };
  },

  // Nazwa pliku: "data temat", z numerem przy powtórzeniach.
  fileBase(hdr, used) {
    const date = new Date(hdr.date / 1000);
    const day = isNaN(date) ? "0000-00-00" : date.toISOString().slice(0, 10);
    const base = `${day} ${this.safeName(hdr.mime2DecodedSubject) || "(bez tematu)"}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      name = `${base} (${n})`;
    }
    used.add(name.toLowerCase());
    return name;
  },

  // Zapisuje wiadomości jako pliki .eml w katalogu dir (ścieżka). Zwraca
  // liczbę zapisanych.
  async exportMessages(hdrs, dir, msgWindow) {
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    const used = new Set();
    let saved = 0;
    for (const hdr of hdrs) {
      await this.saveTo(hdr, PathUtils.join(dir, this.fileBase(hdr, used) + ".eml"), msgWindow);
      saved++;
    }
    return saved;
  },

  // ---- eksport do HTML, PDF i CSV --------------------------------------------

  escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  },

  mimeOf(hdr) {
    const { MsgHdrToMimeMessage } = ChromeUtils.importESModule(
      "resource:///modules/gloda/MimeMessage.sys.mjs"
    );
    return new Promise((resolve, reject) => {
      try {
        MsgHdrToMimeMessage(hdr, null, (h, mime) => (mime ? resolve(mime) : reject(new Error("mime"))), true, {
          saneBodySize: true,
        });
      } catch (e) {
        reject(e);
      }
    });
  },

  // Treść (HTML albo zwykły tekst) i nazwy załączników z drzewa MIME.
  bodyAndAttachments(mime) {
    let html = null;
    let text = null;
    const attachments = [];
    const walk = part => {
      const type = (part.contentType || "").toLowerCase();
      const disposition = part.headers?.["content-disposition"]?.[0] || "";
      const named = part.name || /filename\*?=/i.test(disposition);
      if (/^attachment/i.test(disposition) || (named && !part.parts?.length && !/^multipart/.test(type) && type !== "message/rfc822")) {
        attachments.push(part.name || (disposition.match(/filename\*?=\s*"?([^";]+)/i) || [])[1] || type);
        return;
      }
      if (type === "text/html" && html === null && part.body) {
        html = part.body;
      } else if (type === "text/plain" && text === null && part.body) {
        text = part.body;
      }
      for (const child of part.parts || []) {
        walk(child);
      }
    };
    walk(mime);
    return { html, text, attachments };
  },

  // Samodzielna strona HTML z jednej wiadomości. Skrypty i zdalna zawartość
  // są wyłączone (nagłówek CSP), więc plik nic nie ładuje z internetu.
  async buildHtml(hdr, t) {
    const mime = await this.mimeOf(hdr);
    const { html, text, attachments } = this.bodyAndAttachments(mime);
    const esc = v => this.escapeHtml(v);
    let body;
    if (html) {
      body = html
        .replace(/<(script|iframe|object|embed|base)\b[\s\S]*?(<\/\1\s*>|$)/gi, "")
        .replace(/<(script|iframe|object|embed|base)\b[^>]*>/gi, "")
        .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, "");
    } else {
      body = `<pre style="white-space:pre-wrap;font:inherit">${esc(text || "")}</pre>`;
    }
    const date = new Date(hdr.date / 1000);
    const row = (key, value) => (value ? `<div><span class="k">${esc(t(key))}</span>${esc(value)}</div>` : "");
    const cc = this.decoded(hdr.ccList);
    return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">
<title>${esc(hdr.mime2DecodedSubject)}</title>
<style>body{font:14px/1.45 "Segoe UI",Arial,sans-serif;margin:24px;color:#111}
.hdr{border-bottom:1px solid #bbb;padding-bottom:10px;margin-bottom:16px}
.hdr h2{margin:0 0 8px;font-size:1.3em}.k{display:inline-block;min-width:90px;color:#666}
img{max-width:100%}</style></head><body>
<div class="hdr"><h2>${esc(hdr.mime2DecodedSubject)}</h2>
${row("toolsHdrFrom", hdr.mime2DecodedAuthor)}${row("toolsHdrTo", hdr.mime2DecodedRecipients)}${row("toolsHdrCc", cc)}${row("toolsHdrDate", isNaN(date) ? "" : date.toLocaleString())}${row("toolsHdrAttachments", attachments.join(", "))}
</div>
<div class="body">${body}</div>
</body></html>`;
  },

  decoded(value) {
    if (!value) {
      return "";
    }
    try {
      return MailServices.mimeConverter.decodeMimeHeader(value, null, false, true);
    } catch (e) {
      return value;
    }
  },

  tagNames(hdr) {
    const keys = hdr.getStringProperty("keywords").split(/\s+/).filter(Boolean);
    const all = new Map(MailServices.tags.getAllTags().map(tag => [tag.key, tag.tag]));
    return keys.map(key => all.get(key)).filter(Boolean).join(", ");
  },

  // CSV, który Excel otwiera od razu (UTF-8 z BOM, średnik w polskim Excelu).
  buildCsv(hdrs, t) {
    const english = Services.locale.appLocaleAsBCP47.startsWith("en");
    const sep = english ? "," : ";";
    const cell = value => {
      let text = String(value ?? "");
      // Komórka zaczynająca się od = + - @ byłaby w Excelu formułą.
      if (/^[=+\-@\t\r]/.test(text)) {
        text = "'" + text;
      }
      return /["\r\n;,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const yes = v => t(v ? "toolsYes" : "toolsNo");
    const stamp = d =>
      isNaN(d)
        ? ""
        : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ` +
          `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const lines = [
      ["toolsCsvFolder", "toolsCsvDate", "toolsCsvFrom", "toolsCsvTo", "toolsCsvCc", "toolsCsvSubject", "toolsCsvSize",
        "toolsCsvRead", "toolsCsvStarred", "toolsCsvTags", "toolsCsvAttachments"].map(key => cell(t(key))).join(sep),
    ];
    for (const hdr of hdrs) {
      lines.push(
        [
          hdr.folder.localizedName || hdr.folder.name,
          stamp(new Date(hdr.date / 1000)),
          hdr.mime2DecodedAuthor,
          hdr.mime2DecodedRecipients,
          this.decoded(hdr.ccList),
          hdr.mime2DecodedSubject,
          hdr.messageSize,
          yes(hdr.isRead),
          yes(hdr.isFlagged),
          this.tagNames(hdr),
          yes(hdr.flags & Ci.nsMsgMessageFlags.Attachment),
        ].map(cell).join(sep)
      );
    }
    return "﻿" + lines.join("\r\n") + "\r\n";
  },

  // Tło karty, z której drukujemy do PDF (Thunderbird nie ma innego sposobu
  // na wydruk do pliku bez okna dialogowego). Karta nie przejmuje fokusu.
  async openPrinter(win) {
    const tabmail = win.document.getElementById("tabmail");
    const tab = tabmail.openTab("contentTab", { url: "about:blank", background: true });
    await new Promise(resolve => win.setTimeout(resolve, 1200));
    return { win, tabmail, tab, browser: tab.browser };
  },

  async printPdf(printer, html, path) {
    const spec = "data:text/html;charset=utf-8," + encodeURIComponent(html);
    const { browser, win } = printer;
    // Czekamy, aż strona się naprawdę załaduje (z zabezpieczeniem na brak sygnału).
    await new Promise(resolve => {
      let timer = null;
      const listener = {
        QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
        onStateChange(progress, request, flags) {
          const done = Ci.nsIWebProgressListener.STATE_STOP | Ci.nsIWebProgressListener.STATE_IS_WINDOW;
          if ((flags & done) === done) {
            finish();
          }
        },
      };
      const finish = () => {
        win.clearTimeout(timer);
        try {
          browser.removeProgressListener(listener);
        } catch (e) {
          // już zdjęty
        }
        resolve();
      };
      browser.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_STATE_WINDOW);
      timer = win.setTimeout(finish, 20000);
      browser.fixupAndLoadURIString(spec, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    });
    await new Promise(resolve => win.setTimeout(resolve, 250));
    const settings = Cc["@mozilla.org/gfx/printsettings-service;1"]
      .getService(Ci.nsIPrintSettingsService)
      .createNewPrintSettings();
    const set = (key, value) => {
      try {
        settings[key] = value;
      } catch (e) {
        // ustawienie nieznane w tej wersji Thunderbirda
      }
    };
    set("outputDestination", Ci.nsIPrintSettings.kOutputDestinationFile);
    set("toFileName", path);
    set("outputFormat", Ci.nsIPrintSettings.kOutputFormatPDF);
    set("printSilent", true);
    set("paperSizeUnit", Ci.nsIPrintSettings.kPaperSizeInches);
    set("paperWidth", 8.27);
    set("paperHeight", 11.69);
    for (const key of ["headerStrLeft", "headerStrCenter", "headerStrRight", "footerStrLeft", "footerStrCenter", "footerStrRight"]) {
      set(key, ""); // bez adresu strony, daty i numerów w nagłówku i stopce
    }
    set("printBGColors", true);
    set("printBGImages", true);
    await browser.browsingContext.print(settings);
  },

  closePrinter(printer) {
    try {
      printer.tabmail.closeTab(printer.tab);
    } catch (e) {
      // karta już zamknięta
    }
  },

  // Pasek postępu z przyciskiem Anuluj. Zwraca { update(text), cancelled, close() }.
  progress(win, title, text, cancelLabel) {
    const doc = win.document;
    const html = (tag, className, content) => {
      const el = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
      el.className = className || "";
      if (content !== undefined) {
        el.textContent = content;
      }
      return el;
    };
    const overlay = html("div", "om-review");
    const style = html("style");
    style.textContent = `.om-review { position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center; background: rgb(0 0 0 / .55); font: message-box; }
      .om-review-box { width: min(520px, 92vw); border-radius: 10px; background: Canvas; color: CanvasText; padding: 16px 18px; box-shadow: 0 20px 60px rgb(0 0 0 / .5); border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); }
      .om-review-box h2 { margin: 0 0 6px; font-size: 1.2em; } .om-review-box p { margin: 0 0 12px; opacity: .8; overflow-wrap: anywhere; }
      .om-review-box button { padding: 6px 14px; border-radius: 6px; border: 1px solid color-mix(in srgb, CanvasText 30%, transparent); background: color-mix(in srgb, CanvasText 8%, Canvas); color: inherit; font: inherit; cursor: pointer; float: right; }`;
    const line = html("p", "", text);
    const box = html("div", "om-review-box");
    const stop = html("button", "", cancelLabel);
    const state = { cancelled: false };
    stop.addEventListener("click", () => (state.cancelled = true));
    box.append(html("h2", "", title), line, stop, html("div", "", ""));
    overlay.append(style, box);
    doc.documentElement.append(overlay);
    return {
      state,
      update: value => (line.textContent = value),
      close: () => overlay.remove(),
    };
  },

  // Zapisuje wiadomości w wybranym formacie. Zwraca liczbę zapisanych.
  async exportAs(format, hdrs, dir, ctx) {
    const { win, t } = ctx;
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    const bar = this.progress(
      win, t("tabTools"), fill(t("toolsExporting"), { done: 0, total: hdrs.length }), t("toolsCancel")
    );
    let printer = null;
    let saved = 0;
    try {
      if (format === "csv") {
        const folderName = this.safeName(hdrs[0].folder.localizedName || hdrs[0].folder.name) || "messages";
        const same = hdrs.every(h => h.folder === hdrs[0].folder);
        const name = same ? folderName : t("toolsCsvFileName");
        await IOUtils.writeUTF8(PathUtils.join(dir, name + ".csv"), this.buildCsv(hdrs, t));
        return hdrs.length;
      }
      if (format === "pdf") {
        printer = await this.openPrinter(win);
      }
      const used = new Set();
      for (const hdr of hdrs) {
        if (bar.state.cancelled) {
          break;
        }
        const base = this.fileBase(hdr, used);
        if (format === "eml") {
          await this.saveTo(hdr, PathUtils.join(dir, base + ".eml"), win.msgWindow);
        } else if (format === "html") {
          await IOUtils.writeUTF8(PathUtils.join(dir, base + ".html"), await this.buildHtml(hdr, t));
        } else if (format === "pdf") {
          await this.printPdf(printer, await this.buildHtml(hdr, t), PathUtils.join(dir, base + ".pdf"));
        }
        saved++;
        bar.update(fill(t("toolsExporting"), { done: saved, total: hdrs.length }));
      }
      return saved;
    } finally {
      if (printer) {
        this.closePrinter(printer);
      }
      bar.close();
    }
  },

  // Menu wyboru formatu pod przyciskiem na wstążce.
  showFormatMenu(win, anchor, t, scope) {
    const doc = win.document;
    doc.getElementById("om-export-menu")?.remove();
    const popup = doc.createXULElement("menupopup");
    popup.id = "om-export-menu";
    for (const format of ["eml", "html", "pdf", "csv"]) {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("label", t("toolsFmt_" + format));
      item.dataset.format = format;
      item.addEventListener("command", () => this.run("export", win, t, { scope, format }));
      popup.append(item);
    }
    (doc.getElementById("mainPopupSet") || doc.documentElement).append(popup);
    popup.openPopup(anchor, { position: "after_start" });
  },

  pickFolder(win, title) {
    return new Promise(resolve => {
      const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
      picker.init(win.browsingContext, title, Ci.nsIFilePicker.modeGetFolder);
      picker.open(result => resolve(result === Ci.nsIFilePicker.returnOK ? picker.file.path : null));
    });
  },


  // ---- okno kontrolne duplikatów --------------------------------------------

  // Pokazuje nakładkę z listą grup duplikatów do sprawdzenia. Zwraca to samo
  // co scan(), ale tylko z kopiami zaznaczonymi do przeniesienia, albo null.
  // Wspólna nakładka (okno z listą do sprawdzenia) dla duplikatów, największych
  // wiadomości i czyszczenia wątków.
  openOverlay(win) {
    const doc = win.document;
    const html = (tag, className, text) => {
      const el = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
      if (className) {
        el.className = className;
      }
      if (text !== undefined) {
        el.textContent = text;
      }
      return el;
    };
    const overlay = html("div", "om-review");
    const style = html("style");
    style.textContent = `
      .om-review { position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center;
        background: rgb(0 0 0 / .55); font: message-box; }
      .om-review-box { display: flex; flex-direction: column; width: min(1100px, 94vw); max-height: 88vh; border-radius: 10px;
        background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent);
        box-shadow: 0 20px 60px rgb(0 0 0 / .5); overflow: hidden; }
      .om-review-head { padding: 14px 18px 8px; }
      .om-review-head h2 { margin: 0 0 4px; font-size: 1.25em; }
      .om-review-head p { margin: 0; opacity: .75; }
      .om-review-body { overflow: auto; padding: 4px 18px 10px; flex: 1; }
      .om-review-foot { display: flex; gap: 8px; align-items: center; padding: 10px 18px; border-top: 1px solid color-mix(in srgb, CanvasText 18%, transparent); }
      .om-review-foot .om-rv-spacer { flex: 1; }
      .om-review button { padding: 6px 14px; border-radius: 6px; border: 1px solid color-mix(in srgb, CanvasText 30%, transparent);
        background: color-mix(in srgb, CanvasText 8%, Canvas); color: inherit; font: inherit; cursor: pointer; }
      .om-review button.om-rv-primary { background: var(--om-accent, #7c5cff); color: #fff; border-color: transparent; }
      .om-review button:disabled { opacity: .45; cursor: default; }
      .om-rv-group { margin: 10px 0; border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); border-radius: 8px; overflow: hidden; }
      .om-rv-head { display: flex; gap: 10px; align-items: baseline; padding: 6px 10px; background: color-mix(in srgb, CanvasText 7%, Canvas); }
      .om-rv-head b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .om-rv-badge { padding: 1px 8px; border-radius: 99px; font-size: .85em; white-space: nowrap; }
      .om-rv-badge.same { background: rgb(40 160 90 / .22); color: light-dark(#14663a, #7be0a8); }
      .om-rv-badge.diff { background: rgb(230 140 30 / .25); color: light-dark(#8a4a00, #ffc27a); }
      .om-rv-badge.unk { background: rgb(128 128 128 / .25); }
      .om-rv-group table { width: 100%; border-collapse: collapse; }
      .om-rv-group th, .om-rv-group td { padding: 4px 10px; text-align: start; white-space: nowrap; max-width: 280px; overflow: hidden; text-overflow: ellipsis; }
      .om-rv-group th { font-weight: 600; opacity: .65; font-size: .9em; }
      .om-rv-group tr + tr td { border-top: 1px solid color-mix(in srgb, CanvasText 10%, transparent); }
      .om-rv-group td.diff { background: rgb(230 140 30 / .22); }
      .om-rv-group tr.keep td { opacity: .75; }
      .om-rv-keep { font-size: .85em; font-weight: 600; color: light-dark(#14663a, #7be0a8); }
      .om-rv-group input[type=checkbox] { width: 16px; height: 16px; }
    `;
    const box = html("div", "om-review-box");
    overlay.append(style, box);
    (doc.getElementById("tabmail-container")?.closest("body, window") || doc.documentElement).append(overlay);
    return { doc, html, overlay, box };
  },

  async review(win, found, t) {
    const { doc, html, overlay, box } = this.openOverlay(win);

    const pct = p => (p === 100 ? "100%" : p.toFixed(1) + "%");
    const fmt = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
    const when = hdr => {
      const d = new Date(hdr.date / 1000);
      return isNaN(d) ? "" : d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
    };
    const marks = hdr => {
      const tags = hdr.getStringProperty("keywords").split(/\s+/).filter(Boolean).join(", ");
      return [hdr.isFlagged ? "★" : "", hdr.isRead ? "" : "●", tags].filter(Boolean).join(" ");
    };

    const total = found.reduce((n, item) => n + item.sets.reduce((m, c) => m + c.length, 0), 0);
    let cancelled = false;
    const info = new Map(); // kopia -> wynik porównania z kopią, która zostaje

    const close = result => {
      overlay.remove();
      return result;
    };

    // Etap 1: porównanie treści każdej kopii.
    box.replaceChildren();
    const head1 = html("div", "om-review-head");
    head1.append(html("h2", "", t("toolsReviewTitle")));
    const progress = html("p", "", fill(t("toolsComparing"), { done: 0, total }));
    head1.append(progress);
    const foot1 = html("div", "om-review-foot");
    foot1.append(html("span", "om-rv-spacer"));
    const stop = html("button", "", t("toolsCancel"));
    stop.addEventListener("click", () => (cancelled = true));
    foot1.append(stop);
    box.append(head1, foot1);

    let done = 0;
    for (const { sets } of found) {
      for (const copies of sets) {
        const loaded = [];
        for (const hdr of copies) {
          if (cancelled) {
            return close(null);
          }
          try {
            loaded.push(await this.analyze(hdr, win.msgWindow));
          } catch (e) {
            loaded.push(null);
          }
          progress.textContent = fill(t("toolsComparing"), { done: ++done, total });
        }
        copies.forEach((hdr, index) => {
          if (index === 0) {
            info.set(hdr, { keep: true });
          } else if (loaded[0] && loaded[index]) {
            info.set(hdr, this.compare(loaded[0], loaded[index]));
          } else {
            info.set(hdr, { error: true });
          }
        });
      }
    }
    if (cancelled) {
      return close(null);
    }

    // Etap 2: lista grup do sprawdzenia.
    return new Promise(resolve => {
      box.replaceChildren();
      const head = html("div", "om-review-head");
      head.append(html("h2", "", t("toolsReviewTitle")), html("p", "", t("toolsReviewHint")));
      const body = html("div", "om-review-body");
      const boxes = []; // [checkbox, hdr, folder, identical]

      const rows = [];
      for (const item of found) {
        for (const copies of item.sets) {
          rows.push({ folder: item.folder, copies });
        }
      }
      rows.sort((a, b) => (a.copies[0].mime2DecodedSubject || "").localeCompare(b.copies[0].mime2DecodedSubject || ""));

      for (const { folder, copies } of rows) {
        const others = copies.slice(1).map(hdr => info.get(hdr));
        const known = others.every(r => !r.error);
        const bodyOk = known && others.every(r => r.body === 100);
        const bytewise = bodyOk && others.every(r => !r.headers.length);
        const worst = known ? Math.min(...others.map(r => r.body)) : 0;
        const group = html("div", "om-rv-group");
        const gh = html("div", "om-rv-head");
        gh.append(
          html("b", "", copies[0].mime2DecodedSubject || t("toolsNoSubject")),
          html("span", "", `${folder.localizedName || folder.name} · ${fill(t("toolsCopies"), { n: copies.length })}`),
          html(
            "span",
            "om-rv-badge " + (bodyOk ? "same" : known ? "diff" : "unk"),
            !known
              ? t("toolsUnknown")
              : bytewise
                ? t("toolsIdentical")
                : bodyOk
                  ? t("toolsBodySame")
                  : fill(t("toolsBodyDiffers"), { p: pct(worst) })
          )
        );
        const table = html("table");
        const hr = html("tr");
        for (const key of ["", "toolsColFrom", "toolsColDate", "toolsColSize", "toolsColMarks", "toolsColMatch", "toolsColHeaders"]) {
          hr.append(html("th", "", key ? t(key) : ""));
        }
        table.append(hr);
        const same = get => copies.every(h => get(h) === get(copies[0]));
        copies.forEach((hdr, index) => {
          const result = info.get(hdr);
          const tr = html("tr", index === 0 ? "keep" : "");
          const first = html("td");
          if (index === 0) {
            first.append(html("span", "om-rv-keep", t("toolsKeep")));
          } else {
            const cb = html("input");
            cb.type = "checkbox";
            cb.checked = !result.error && result.body === 100; // inne zaznacza użytkownik
            cb.addEventListener("change", sync);
            first.append(cb);
            boxes.push([cb, hdr, folder, result]);
          }
          tr.append(first);
          const cell = (text, equal, title) => {
            const td = html("td", equal ? "" : "diff", text);
            td.title = title ?? text;
            return td;
          };
          const match = result.keep ? "—" : result.error ? "?" : pct(result.body);
          const headerText = result.keep
            ? "—"
            : result.error
              ? "?"
              : result.headers.length
                ? fill(t("toolsHeadersDiffer"), { names: result.headers.join(", ") })
                : t("toolsHeadersSame");
          tr.append(
            cell(hdr.mime2DecodedAuthor, same(h => h.mime2DecodedAuthor)),
            cell(when(hdr), same(when)),
            cell(fmt(hdr.messageSize), same(h => h.messageSize)),
            cell(marks(hdr), same(marks)),
            cell(match, result.keep || result.body === 100),
            cell(headerText, true, result.headers?.join(", "))
          );
          table.append(tr);
        });
        group.append(gh, table);
        body.append(group);
      }

      const foot = html("div", "om-review-foot");
      const all = html("button", "", t("toolsSelectIdentical"));
      const none = html("button", "", t("toolsSelectNone"));
      const cancel = html("button", "", t("toolsCancel"));
      const go = html("button", "om-rv-primary");
      foot.append(all, none, html("span", "om-rv-spacer"), cancel, go);
      function sync() {
        const n = boxes.filter(([cb]) => cb.checked).length;
        go.textContent = fill(t("toolsMoveSelected"), { n });
        go.disabled = !n;
      }
      all.addEventListener("click", () => {
        for (const [cb, , , result] of boxes) {
          cb.checked = !result.error && result.body === 100;
        }
        sync();
      });
      none.addEventListener("click", () => {
        boxes.forEach(([cb]) => (cb.checked = false));
        sync();
      });
      cancel.addEventListener("click", () => resolve(close(null)));
      go.addEventListener("click", () => {
        const chosen = new Map();
        for (const [cb, hdr, folder] of boxes) {
          if (cb.checked) {
            if (!chosen.has(folder)) {
              chosen.set(folder, []);
            }
            chosen.get(folder).push(hdr);
          }
        }
        resolve(close([...chosen].map(([folder, dupes]) => ({ folder, dupes }))));
      });
      overlay.addEventListener("keydown", event => {
        if (event.key === "Escape") {
          resolve(close(null));
        }
      });
      sync();
      box.append(head, body, foot);
    });
  },

  // ---- okna dialogowe (bez blokowania, żeby okno główne dalej działało) ------

  async confirm(win, title, text) {
    const result = await Services.prompt.asyncConfirm(
      win.browsingContext, Services.prompt.MODAL_TYPE_INTERNAL_WINDOW, title, text
    );
    return !!result.getProperty("ok");
  },

  async inform(win, title, text) {
    await Services.prompt.asyncAlert(
      win.browsingContext, Services.prompt.MODAL_TYPE_INTERNAL_WINDOW, title, text
    );
  },

  // ---- polecenia z wstążki ---------------------------------------------------

  currentPane(win) {
    return win.document.getElementById("tabmail").currentAbout3Pane;
  },

  async run(name, win, t, extra = {}) {
    const title = t("tabTools");
    try {
      if (name === "dupFolder" || name === "dupAll") {
        let folders;
        if (name === "dupAll") {
          folders = realFolders();
        } else {
          const folder = this.currentPane(win)?.gFolder;
          if (!folder || folder.isServer || folder.getFlag(flags.Virtual)) {
            await this.inform(win, title, t("toolsPickFolder"));
            return;
          }
          folders = [folder];
        }
        const found = this.scan(folders);
        const total = found.reduce((sum, item) => sum + item.dupes.length, 0);
        if (!total) {
          await this.inform(win, title, t("toolsNoDupes"));
          return;
        }
        const chosen = await this.review(win, found, t);
        if (chosen?.length) {
          const moved = await this.trash(chosen, win.msgWindow);
          await this.inform(win, title, fill(t("toolsDupDone"), { n: moved }));
        }
      } else if (name === "export") {
        const { scope, format } = extra;
        const pane = this.currentPane(win);
        let hdrs;
        let subdir = "";
        if (scope === "selected") {
          hdrs = pane?.gDBView?.getSelectedMsgHdrs?.() || [];
        } else {
          const folder = pane?.gFolder;
          if (!folder || folder.isServer) {
            await this.inform(win, title, t("toolsPickFolder"));
            return;
          }
          hdrs = [...folder.messages];
          subdir = this.safeName(folder.localizedName || folder.name);
        }
        if (!hdrs.length) {
          await this.inform(win, title, t("toolsNothingToExport"));
          return;
        }
        const chosen = await this.pickFolder(win, fill(t("toolsExportPick"), { n: hdrs.length }));
        if (!chosen) {
          return;
        }
        const dir = subdir ? PathUtils.join(chosen, subdir) : chosen;
        const saved = await this.exportAs(format, hdrs, dir, { win, t });
        await this.inform(win, title, fill(t("toolsExportDone"), { n: saved, dir, fmt: format.toUpperCase() }));
      }
    } catch (e) {
      console.error("ribbonbird tools:", e);
      const text = String(e.message || e);
      await this.inform(
        win, title, text.startsWith("no-trash:")
          ? fill(t("toolsNoTrash"), { account: text.slice(9) })
          : fill(t("toolsError"), { error: text })
      );
    }
  },
};
