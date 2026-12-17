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
      for (const copies of groups.values()) {
        if (copies.length < 2) {
          continue;
        }
        copies.sort((a, b) => score(b) - score(a) || a.messageKey - b.messageKey);
        dupes.push(...copies.slice(1));
      }
      if (dupes.length) {
        found.push({ folder, dupes });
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
      const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      file.initWithPath(PathUtils.join(dir, name + ".eml"));
      const uri = hdr.folder.getUriForMsg(hdr);
      await new Promise((resolve, reject) => {
        const listener = {
          QueryInterface: ChromeUtils.generateQI(["nsIUrlListener"]),
          OnStartRunningUrl() {},
          OnStopRunningUrl(url, status) {
            Components.isSuccessCode(status) ? resolve() : reject(new Error("save:" + status));
          },
        };
        const service = MailServices.messageServiceFromURI(uri);
        try {
          // Thunderbird 162: bez parametru „dummy envelope”.
          service.saveMessageToDisk(uri, file, listener, true, msgWindow);
        } catch (e) {
          // Starsze wersje (ESR): z dodatkowym parametrem logicznym.
          service.saveMessageToDisk(uri, file, false, listener, true, msgWindow);
        }
      });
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
        const text = fill(t("toolsDupConfirm"), { n: total, f: found.length });
        if (await this.confirm(win, title, text)) {
          const moved = await this.trash(found, win.msgWindow);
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
