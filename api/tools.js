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

  // Zapisuje wiadomości jako pliki .eml w katalogu dir (ścieżka). Zwraca
  // liczbę zapisanych plików.
  async exportMessages(hdrs, dir, msgWindow) {
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    const used = new Set();
    let saved = 0;
    for (const hdr of hdrs) {
      const date = new Date(hdr.date / 1000);
      const day = isNaN(date) ? "0000-00-00" : date.toISOString().slice(0, 10);
      const base = `${day} ${this.safeName(hdr.mime2DecodedSubject) || "(bez tematu)"}`;
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n++) {
        name = `${base} (${n})`;
      }
      used.add(name.toLowerCase());
      await this.saveTo(hdr, PathUtils.join(dir, name + ".eml"), msgWindow);
      saved++;
    }
    return saved;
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
  async review(win, found, t) {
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

  async run(name, win, t) {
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
      } else if (name === "exportSelected" || name === "exportFolder") {
        const pane = this.currentPane(win);
        let hdrs;
        let subdir = "";
        if (name === "exportSelected") {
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
        const saved = await this.exportMessages(hdrs, dir, win.msgWindow);
        await this.inform(win, title, fill(t("toolsExportDone"), { n: saved, dir }));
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
