/* global Services, ChromeUtils, Ci, Cc */
"use strict";

// Dalsze narzędzia zakładki Narzędzia: największe wiadomości, czyszczenie
// wątków i szybkie kroki. Dopisuje się do this.toolsTools z tools.js (ładowany
// do tego samego obiektu przez implementation.js).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

const flags = Ci.nsMsgFolderFlags;
const SKIP = flags.Trash | flags.Junk | flags.Virtual | flags.Queue;
const TOP = 100; // tyle największych wiadomości pokazujemy
const FOLDER_CAP = 1500; // tyle wiadomości czyszczenie całego folderu czyta najwyżej
const MIN_BODY = 40; // krótszych treści nie uznajemy za zawarte w innych

const realFolders = () =>
  MailServices.accounts.allFolders.filter(
    folder => !folder.isServer && !folder.isSpecialFolder(SKIP, true)
  );

const fill = (text, values) =>
  String(text).replace(/\{(\w+)\}/g, (all, name) => (name in values ? String(values[name]) : all));

const sleep = win => new Promise(resolve => win.setTimeout(resolve, 0));

const fmtSize = bytes => {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1073741824) {
    return (n / 1073741824).toFixed(2) + " GB";
  }
  if (n >= 1048576) {
    return (n / 1048576).toFixed(1) + " MB";
  }
  return Math.max(1, Math.round(n / 1024)) + " KB";
};

const folderName = folder => folder.localizedName || folder.prettyName || folder.name;

// "Konto / Folder / Podfolder".
const folderPath = folder => {
  const parts = [];
  for (let f = folder; f && !f.isServer; f = f.parent) {
    parts.unshift(folderName(f));
  }
  return [folder.server.prettyName, ...parts].join(" / ");
};

const when = hdr => {
  const date = new Date(hdr.date / 1000);
  return isNaN(date) ? "" : date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
};

// ---- porównywanie treści wątku ---------------------------------------------

const decodeEntities = text =>
  text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (all, code) => String.fromCharCode(Number(code)));

const htmlToText = html =>
  decodeEntities(
    html
      .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|blockquote)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  );

// Treść do porównania: bez znaczników cytowania, wielkości liter i łamania linii.
const normalize = text =>
  text
    .split(/\r?\n/)
    .map(line => line.replace(/^[\s>|]+/, ""))
    .join(" ")
    .replace(/[​-‍﻿]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

// Nowe tablice dla funkcji folderów, które zależnie od wersji chcą nsIArray
// albo zwykłej tablicy.
const withList = (hdrs, call) => {
  try {
    return call(hdrs);
  } catch (e) {
    const list = Cc["@mozilla.org/array;1"].createInstance(Ci.nsIMutableArray);
    for (const hdr of hdrs) {
      list.appendElement(hdr);
    }
    return call(list);
  }
};

const more = {
  // ---- dla strony ustawień ----------------------------------------------------

  listFolders() {
    return MailServices.accounts.allFolders
      .filter(folder => !folder.isServer && !folder.getFlag(flags.Virtual))
      .map(folder => ({ uri: folder.URI, name: folderPath(folder) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  listTags() {
    return MailServices.tags.getAllTags().map(tag => ({ key: tag.key, name: tag.tag }));
  },

  // ---- wspólne ----------------------------------------------------------------

  move(hdrs, dest, msgWindow) {
    const folder = hdrs[0].folder;
    return new Promise(resolve => {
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
      MailServices.copy.copyMessages(folder, hdrs, dest, true, listener, msgWindow, false);
    });
  },

  menu(win, anchor, id) {
    const doc = win.document;
    doc.getElementById(id)?.remove();
    const popup = doc.createXULElement("menupopup");
    popup.id = id;
    (doc.getElementById("mainPopupSet") || doc.documentElement).append(popup);
    return popup;
  },

  // Tabela z nagłówkiem; kolumny to klucze tekstów (pusty = bez nazwy).
  table(html, t, keys) {
    const table = html("table");
    const row = html("tr");
    for (const key of keys) {
      row.append(html("th", "", key ? t(key) : ""));
    }
    table.append(row);
    return table;
  },

  cell(html, text, title) {
    const td = html("td", "", text);
    td.title = title ?? text;
    return td;
  },

  // ---- największe wiadomości --------------------------------------------------

  async largest(win, t) {
    const busy = this.progress(win, t("toolsLargestTitle"), t("toolsScanning"), t("toolsCancel"));
    let list = [];
    let checked = 0;
    try {
      scan: for (const folder of realFolders()) {
        let n = 0;
        try {
          for (const hdr of folder.messages) {
            checked++;
            list.push({ hdr, size: hdr.messageSize });
            if (list.length > 600) {
              list.sort((a, b) => b.size - a.size);
              list.length = 300;
            }
            if (++n % 400 === 0) {
              busy.update(fill(t("toolsScanningFolder"), { folder: folderPath(folder), n: checked }));
              await sleep(win);
              if (busy.state.cancelled) {
                break scan;
              }
            }
          }
        } catch (e) {
          // folder bez czytelnego indeksu: pomijamy
        }
        busy.update(fill(t("toolsScanningFolder"), { folder: folderPath(folder), n: checked }));
        await sleep(win);
        if (busy.state.cancelled) {
          break;
        }
      }
    } finally {
      busy.close();
    }
    if (busy.state.cancelled) {
      return;
    }
    list.sort((a, b) => b.size - a.size);
    list = list.slice(0, TOP);
    if (!list.length) {
      await this.inform(win, t("tabTools"), t("toolsNothingFound"));
      return;
    }
    this.showLargest(win, t, list, checked);
  },

  showLargest(win, t, list, checked) {
    const { html, overlay, box } = this.openOverlay(win);
    const rows = list.map(item => ({ ...item, cb: null, tr: null, gone: false }));

    const head = html("div", "om-review-head");
    const status = html("p", "");
    head.append(html("h2", "", t("toolsLargestTitle")), html("p", "", t("toolsLargestHint")), status);
    const body = html("div", "om-review-body");
    const group = html("div", "om-rv-group");
    const table = this.table(html, t, ["", "toolsColSize", "toolsColFrom", "toolsColSubject", "toolsColDate", "toolsColFolder", "toolsColAtt"]);
    for (const row of rows) {
      const { hdr } = row;
      const tr = html("tr");
      const first = html("td");
      const cb = html("input");
      cb.type = "checkbox";
      cb.addEventListener("change", () => {
        armed = false;
        sync();
      });
      first.append(cb);
      tr.append(
        first,
        this.cell(html, fmtSize(row.size)),
        this.cell(html, hdr.mime2DecodedAuthor),
        this.cell(html, hdr.mime2DecodedSubject || t("toolsNoSubject")),
        this.cell(html, when(hdr)),
        this.cell(html, folderPath(hdr.folder)),
        this.cell(html, hdr.flags & Ci.nsMsgMessageFlags.Attachment ? "📎" : "")
      );
      row.cb = cb;
      row.tr = tr;
      table.append(tr);
    }
    group.append(table);
    body.append(group);

    const foot = html("div", "om-review-foot");
    const all = html("button", "", t("toolsSelectAll"));
    const none = html("button", "", t("toolsSelectNone"));
    const save = html("button", "", t("toolsSaveEml"));
    const trash = html("button", "om-rv-primary");
    const close = html("button", "", t("toolsClose"));
    foot.append(all, none, html("span", "om-rv-spacer"), save, trash, close);
    box.append(head, body, foot);

    let armed = false;
    let busy = false;
    const live = () => rows.filter(row => !row.gone);
    const selected = () => live().filter(row => row.cb.checked);
    function sync() {
      const sel = selected();
      const size = fmtSize(sel.reduce((sum, row) => sum + row.size, 0));
      trash.textContent = fill(t(armed ? "toolsTrashConfirm" : "toolsTrashSelected"), { n: sel.length, size });
      trash.disabled = busy || !sel.length;
      save.disabled = busy || !sel.length;
    }
    const show = text => (status.textContent = text);
    show(fill(t("toolsLargestTotal"), {
      n: checked,
      size: fmtSize(rows.reduce((sum, row) => sum + row.size, 0)),
      top: rows.length,
    }));

    all.addEventListener("click", () => {
      live().forEach(row => (row.cb.checked = true));
      armed = false;
      sync();
    });
    none.addEventListener("click", () => {
      live().forEach(row => (row.cb.checked = false));
      armed = false;
      sync();
    });
    close.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        overlay.remove();
      }
    });

    save.addEventListener("click", async () => {
      const sel = selected();
      busy = true;
      sync();
      try {
        const dir = await this.pickFolder(win, fill(t("toolsExportPick"), { n: sel.length }));
        if (dir) {
          const saved = await this.exportAs("eml", sel.map(row => row.hdr), dir, { win, t });
          show(fill(t("toolsSavedDone"), { n: saved, dir }));
        }
      } catch (e) {
        show(fill(t("toolsError"), { error: String(e.message || e) }));
      }
      busy = false;
      sync();
    });

    trash.addEventListener("click", async () => {
      // Pierwsze kliknięcie tylko uzbraja przycisk, drugie przenosi.
      if (!armed) {
        armed = true;
        sync();
        return;
      }
      const sel = selected();
      const byFolder = new Map();
      for (const row of sel) {
        const folder = row.hdr.folder;
        if (!byFolder.has(folder)) {
          byFolder.set(folder, []);
        }
        byFolder.get(folder).push(row.hdr);
      }
      armed = false;
      busy = true;
      sync();
      try {
        const moved = await this.trash([...byFolder].map(([folder, dupes]) => ({ folder, dupes })), win.msgWindow);
        for (const row of sel) {
          row.gone = true;
          row.tr.remove();
        }
        show(fill(t("toolsMovedDone"), { n: moved }));
      } catch (e) {
        const text = String(e.message || e);
        show(text.startsWith("no-trash:")
          ? fill(t("toolsNoTrash"), { account: text.slice(9) })
          : fill(t("toolsError"), { error: text }));
      }
      busy = false;
      sync();
    });
    sync();
  },

  // ---- czyszczenie wątków ------------------------------------------------------

  showCleanupMenu(win, anchor, t) {
    const popup = this.menu(win, anchor, "om-cleanup-menu");
    for (const scope of ["thread", "folder"]) {
      const item = win.document.createXULElement("menuitem");
      item.setAttribute("label", t(scope === "thread" ? "toolsCleanupThread" : "toolsCleanupFolder"));
      item.addEventListener("command", () => this.run("cleanup", win, t, { scope }));
      popup.append(item);
    }
    popup.openPopup(anchor, { position: "after_start" });
  },

  threadOf(hdr) {
    const thread = hdr.folder.msgDatabase.getThreadContainingMsgHdr(hdr);
    const out = [];
    for (let i = 0; i < thread.numChildren; i++) {
      out.push(thread.getChildHdrAt(i));
    }
    return out;
  },

  // Treść wiadomości do porównania i nazwy załączników.
  async readForCompare(hdr) {
    const { html, text, attachments } = this.bodyAndAttachments(await this.mimeOf(hdr));
    const plain = text ?? (html ? htmlToText(html) : "");
    return { hdr, body: normalize(plain), attachments: attachments.map(name => String(name).toLowerCase()) };
  },

  // Z jednego wątku: wiadomości, których cała treść jest w nowszej odpowiedzi.
  redundantIn(items) {
    const sorted = [...items].sort((a, b) => a.hdr.date - b.hdr.date || a.hdr.messageKey - b.hdr.messageKey);
    const found = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const older = sorted[i];
      if (older.body.length < MIN_BODY) {
        continue;
      }
      for (let j = sorted.length - 1; j > i; j--) {
        const newer = sorted[j];
        if (
          newer.body.includes(older.body) &&
          older.attachments.every(name => newer.attachments.includes(name))
        ) {
          found.push({ hdr: older.hdr, by: newer.hdr });
          break;
        }
      }
    }
    return { keeper: sorted[sorted.length - 1]?.hdr, found };
  },

  async cleanup(win, t, scope) {
    const title = t("tabTools");
    const pane = this.currentPane(win);
    let threads = [];
    let capped = false;
    if (scope === "thread") {
      const hdr = pane?.gDBView?.getSelectedMsgHdrs?.()[0];
      if (!hdr) {
        await this.inform(win, title, t("toolsPickMessage"));
        return;
      }
      threads = [this.threadOf(hdr)];
    } else {
      const folder = pane?.gFolder;
      if (!folder || folder.isServer || folder.getFlag(flags.Virtual)) {
        await this.inform(win, title, t("toolsPickFolder"));
        return;
      }
      const byThread = new Map();
      for (const hdr of folder.messages) {
        if (!byThread.has(hdr.threadId)) {
          byThread.set(hdr.threadId, []);
        }
        byThread.get(hdr.threadId).push(hdr);
      }
      let used = 0;
      for (const group of [...byThread.values()].filter(group => group.length > 1)) {
        if (used + group.length > FOLDER_CAP) {
          capped = true;
          break;
        }
        used += group.length;
        threads.push(group);
      }
    }
    threads = threads.filter(group => group.length > 1);
    if (!threads.length) {
      await this.inform(win, title, t("toolsCleanupNone"));
      return;
    }

    const total = threads.reduce((sum, group) => sum + group.length, 0);
    const busy = this.progress(win, t("toolsCleanupTitle"), fill(t("toolsCleanupReading"), { done: 0, total }), t("toolsCancel"));
    const results = [];
    try {
      let done = 0;
      for (const group of threads) {
        const items = [];
        for (const hdr of group) {
          if (busy.state.cancelled) {
            return;
          }
          try {
            items.push(await this.readForCompare(hdr));
          } catch (e) {
            // wiadomości, której nie da się odczytać, nie ruszamy
          }
          busy.update(fill(t("toolsCleanupReading"), { done: ++done, total }));
          await sleep(win);
        }
        const { keeper, found } = this.redundantIn(items);
        if (found.length) {
          results.push({ keeper, found });
        }
      }
    } finally {
      busy.close();
    }
    if (!results.length) {
      await this.inform(win, title, t("toolsCleanupNone"));
      return;
    }
    const chosen = await this.reviewCleanup(win, t, results, capped);
    if (chosen?.length) {
      const byFolder = new Map();
      for (const hdr of chosen) {
        if (!byFolder.has(hdr.folder)) {
          byFolder.set(hdr.folder, []);
        }
        byFolder.get(hdr.folder).push(hdr);
      }
      try {
        const moved = await this.trash([...byFolder].map(([folder, dupes]) => ({ folder, dupes })), win.msgWindow);
        await this.inform(win, title, fill(t("toolsMovedDone"), { n: moved }));
      } catch (e) {
        const text = String(e.message || e);
        await this.inform(win, title, text.startsWith("no-trash:")
          ? fill(t("toolsNoTrash"), { account: text.slice(9) })
          : fill(t("toolsError"), { error: text }));
      }
    }
  },

  // Lista wątków do sprawdzenia; zwraca zaznaczone wiadomości albo null.
  reviewCleanup(win, t, results, capped) {
    const { html, overlay, box } = this.openOverlay(win);
    return new Promise(resolve => {
      const head = html("div", "om-review-head");
      head.append(html("h2", "", t("toolsCleanupTitle")), html("p", "", t("toolsCleanupHint")));
      if (capped) {
        head.append(html("p", "", fill(t("toolsCleanupCapped"), { n: FOLDER_CAP })));
      }
      const body = html("div", "om-review-body");
      const boxes = [];
      for (const { keeper, found } of results) {
        const group = html("div", "om-rv-group");
        const gh = html("div", "om-rv-head");
        gh.append(
          html("b", "", keeper.mime2DecodedSubject || t("toolsNoSubject")),
          html("span", "", folderPath(keeper.folder)),
          html("span", "om-rv-badge same", fill(t("toolsInThread"), { n: found.length + 1 }))
        );
        const table = this.table(html, t, ["", "toolsColFrom", "toolsColDate", "toolsColSize", "toolsColContained"]);
        const keep = html("tr", "keep");
        const keepCell = html("td");
        keepCell.append(html("span", "om-rv-keep", t("toolsKeep")));
        keep.append(
          keepCell,
          this.cell(html, keeper.mime2DecodedAuthor),
          this.cell(html, when(keeper)),
          this.cell(html, fmtSize(keeper.messageSize)),
          this.cell(html, "—")
        );
        table.append(keep);
        for (const { hdr, by } of found) {
          const tr = html("tr");
          const first = html("td");
          const cb = html("input");
          cb.type = "checkbox";
          // Oznaczone gwiazdką lub etykietą zostawiamy do decyzji użytkownika.
          cb.checked = !hdr.isFlagged && !hdr.getStringProperty("keywords");
          cb.addEventListener("change", sync);
          first.append(cb);
          boxes.push([cb, hdr]);
          tr.append(
            first,
            this.cell(html, hdr.mime2DecodedAuthor),
            this.cell(html, when(hdr)),
            this.cell(html, fmtSize(hdr.messageSize)),
            this.cell(html, fill(t("toolsCleanupContained"), { date: when(by) }))
          );
          table.append(tr);
        }
        group.append(gh, table);
        body.append(group);
      }
      const foot = html("div", "om-review-foot");
      const all = html("button", "", t("toolsSelectAll"));
      const none = html("button", "", t("toolsSelectNone"));
      const cancel = html("button", "", t("toolsCancel"));
      const go = html("button", "om-rv-primary");
      foot.append(all, none, html("span", "om-rv-spacer"), cancel, go);
      function sync() {
        const n = boxes.filter(([cb]) => cb.checked).length;
        go.textContent = fill(t("toolsMoveSelected"), { n });
        go.disabled = !n;
      }
      const finish = value => {
        overlay.remove();
        resolve(value);
      };
      all.addEventListener("click", () => {
        boxes.forEach(([cb]) => (cb.checked = true));
        sync();
      });
      none.addEventListener("click", () => {
        boxes.forEach(([cb]) => (cb.checked = false));
        sync();
      });
      cancel.addEventListener("click", () => finish(null));
      go.addEventListener("click", () => finish(boxes.filter(([cb]) => cb.checked).map(([, hdr]) => hdr)));
      overlay.addEventListener("keydown", event => {
        if (event.key === "Escape") {
          finish(null);
        }
      });
      sync();
      box.append(head, body, foot);
    });
  },

  // ---- szybkie kroki ----------------------------------------------------------

  showQuickMenu(win, anchor, t, steps, openSettings, onDone) {
    const doc = win.document;
    const popup = this.menu(win, anchor, "om-quick-menu");
    for (const step of steps) {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("label", step.name || "?");
      item.addEventListener("command", async () => {
        const n = await this.quickStep(win, t, step);
        if (n) {
          onDone?.(step.name, fill(t("quickDone"), { n }));
        }
      });
      popup.append(item);
    }
    if (!steps.length) {
      const empty = doc.createXULElement("menuitem");
      empty.setAttribute("label", t("quickEmpty"));
      empty.setAttribute("disabled", "true");
      popup.append(empty);
    }
    popup.append(doc.createXULElement("menuseparator"));
    const settings = doc.createXULElement("menuitem");
    settings.setAttribute("label", t("quickSettings"));
    settings.addEventListener("command", () => openSettings?.());
    popup.append(settings);
    popup.openPopup(anchor, { position: "after_start" });
  },

  // Wykonuje krok na zaznaczonych wiadomościach. Zwraca liczbę wiadomości.
  async quickStep(win, t, step) {
    const title = step.name || t("tabTools");
    try {
      const hdrs = this.currentPane(win)?.gDBView?.getSelectedMsgHdrs?.() || [];
      if (!hdrs.length) {
        await this.inform(win, title, t("quickNoSelection"));
        return 0;
      }
      let dest = null;
      if (step.moveTo && step.moveTo !== "trash") {
        dest = MailServices.folderLookup.getFolderForURL(step.moveTo);
        if (!dest) {
          await this.inform(win, title, t("quickNoFolder"));
          return 0;
        }
      }
      const byFolder = new Map();
      for (const hdr of hdrs) {
        if (!byFolder.has(hdr.folder)) {
          byFolder.set(hdr.folder, []);
        }
        byFolder.get(hdr.folder).push(hdr);
      }
      // Najpierw oznaczenia, potem przeniesienie (po nim nagłówki są nieaktualne).
      for (const [folder, list] of byFolder) {
        if (step.markRead) {
          withList(list, items => folder.markMessagesRead(items, true));
        }
        if (step.flag) {
          withList(list, items => folder.markMessagesFlagged(items, true));
        }
        if (step.tag) {
          withList(list, items => folder.addKeywordsToMessages(items, step.tag));
        }
      }
      if (step.moveTo === "trash") {
        await this.trash([...byFolder].map(([folder, dupes]) => ({ folder, dupes })), win.msgWindow);
      } else if (dest) {
        for (const list of byFolder.values()) {
          if (list[0].folder !== dest) {
            await this.move(list, dest, win.msgWindow);
          }
        }
      }
      return hdrs.length;
    } catch (e) {
      console.error("ribbonbird quick step:", e);
      const text = String(e.message || e);
      await this.inform(win, title, text.startsWith("no-trash:")
        ? fill(t("toolsNoTrash"), { account: text.slice(9) })
        : fill(t("toolsError"), { error: text }));
      return 0;
    }
  },
};

// Polecenia z wstążki: dodajemy nowe nazwy do istniejącego run().
const baseRun = this.toolsTools.run;
Object.assign(this.toolsTools, more, {
  async run(name, win, t, extra = {}) {
    if (name === "largest" || name === "cleanup") {
      try {
        if (name === "largest") {
          await this.largest(win, t);
        } else {
          await this.cleanup(win, t, extra.scope);
        }
      } catch (e) {
        console.error("ribbonbird tools:", e);
        await this.inform(win, t("tabTools"), fill(t("toolsError"), { error: String(e.message || e) }));
      }
      return;
    }
    await baseRun.call(this, name, win, t, extra);
  },
});
