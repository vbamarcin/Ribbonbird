/* global Services, ChromeUtils, Components, Cc, Ci */
"use strict";

// Watched folders: a notification popup with a sound when new mail lands in a
// folder the user picked. Everything stays on this computer.
// Loaded by implementation.js (loadSubScript).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
const { setTimeout, clearTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

const LIST = "extensions.ribbonbird.watchedFolders";
const SOUND = "extensions.ribbonbird.watchSound";
const SUBFOLDERS = "extensions.ribbonbird.watchSubfolders";
const CHECK_NEW = "extensions.ribbonbird.watchCheckNew";

const readList = pref => {
  try {
    return JSON.parse(Services.prefs.getStringPref(pref, "[]"));
  } catch {
    return [];
  }
};
const writeList = (pref, list) => Services.prefs.setStringPref(pref, JSON.stringify([...new Set(list)]));

this.watchTools = {
  strings: null,
  version: "",
  theme: null, // () => ustawienia z kolorami motywu
  popups: new Map(), // okienko -> miejsce w stosie
  pending: new Map(), // folder URI -> wiadomości czekające na wspólny dymek
  seen: new Set(),
  timer: 0,

  get sound() {
    return Services.prefs.getBoolPref(SOUND, true);
  },
  set sound(value) {
    Services.prefs.setBoolPref(SOUND, value);
  },
  get subfolders() {
    return Services.prefs.getBoolPref(SUBFOLDERS, true);
  },
  set subfolders(value) {
    Services.prefs.setBoolPref(SUBFOLDERS, value);
    this.syncCheckNew();
  },

  isWatched(uri) {
    return readList(LIST).includes(uri);
  },

  set(uri, on) {
    const list = readList(LIST).filter(item => item !== uri);
    if (on) {
      list.push(uri);
    }
    writeList(LIST, list);
    this.syncCheckNew();
  },

  // Selected directly, or (optionally) inside a selected folder.
  covers(folder) {
    const list = new Set(readList(LIST));
    for (let f = folder; f && !f.isServer; f = f.parent) {
      if (list.has(f.URI)) {
        return true;
      }
      if (!this.subfolders) {
        break;
      }
    }
    return false;
  },

  // IMAP only checks the inbox for new mail by default. Watched folders need the
  // "check for new messages" flag; flags we set are removed again.
  syncCheckNew() {
    const ours = new Set(readList(CHECK_NEW));
    const flag = Ci.nsMsgFolderFlags.CheckNew;
    for (const folder of MailServices.accounts.allFolders) {
      try {
        if (folder.server.type !== "imap" || folder.isServer) {
          continue;
        }
        const wanted = this.covers(folder);
        if (wanted && !folder.getFlag(flag)) {
          folder.setFlag(flag);
          ours.add(folder.URI);
        } else if (!wanted && ours.has(folder.URI)) {
          folder.clearFlag(flag);
          ours.delete(folder.URI);
        }
      } catch (e) {
        // A folder that went away.
      }
    }
    writeList(CHECK_NEW, [...ours]);
  },

  // All mail folders as a flat tree, for the picker.
  tree() {
    const rows = [];
    const walk = (folder, depth) => {
      for (const child of folder.subFolders) {
        if (child.getFlag(Ci.nsMsgFolderFlags.Virtual)) {
          continue;
        }
        rows.push({
          uri: child.URI,
          name: child.localizedName || child.name,
          depth,
          watched: this.isWatched(child.URI),
          children: child.subFolders.some(f => !f.getFlag(Ci.nsMsgFolderFlags.Virtual)),
        });
        walk(child, depth + 1);
      }
    };
    for (const server of MailServices.accounts.allServers) {
      if (["imap", "pop3", "none", "ews", "rss"].includes(server.type)) {
        rows.push({ account: server.prettyName, local: server.type === "none" });
        walk(server.rootFolder, 0);
      }
    }
    return rows;
  },

  // ---- new mail ---------------------------------------------------------

  start(strings, version, theme) {
    this.strings = strings;
    this.version = version;
    this.theme = theme;
    const mfn = MailServices.mfn;
    mfn.addListener(this, mfn.msgAdded | mfn.msgsClassified | mfn.msgsMoveCopyCompleted);
    this.syncCheckNew();
  },

  stop() {
    MailServices.mfn.removeListener(this);
    clearTimeout(this.timer);
    this.timer = 0;
    this.pending.clear();
    for (const popup of this.popups.keys()) {
      popup.close();
    }
    this.popups.clear();
  },

  msgAdded(hdr) {
    this.consider(hdr);
  },
  msgsClassified(hdrs) {
    for (const hdr of hdrs) {
      this.consider(hdr);
    }
  },
  // Local message filters move new mail instead of adding it.
  msgsMoveCopyCompleted(isMove, sources, folder, hdrs) {
    for (const hdr of hdrs) {
      this.consider(hdr);
    }
  },

  consider(hdr) {
    const folder = hdr.folder;
    if (!folder || hdr.isRead || !this.covers(folder)) {
      return;
    }
    const flags = Ci.nsMsgFolderFlags;
    if (
      !this.isWatched(folder.URI) &&
      folder.isSpecialFolder(flags.Trash | flags.Junk | flags.SentMail | flags.Drafts | flags.Templates | flags.Queue, true)
    ) {
      return;
    }
    // Old mail downloaded while a folder is synchronized is not news.
    const received = Math.max(hdr.dateInSeconds, hdr.getUint32Property("dateReceived"));
    if (Date.now() / 1000 - received > 3600) {
      return;
    }
    const id = `${folder.URI}|${hdr.messageId}`;
    if (this.seen.has(id)) {
      return;
    }
    if (this.seen.size > 2000) {
      this.seen.clear();
    }
    this.seen.add(id);
    if (!this.pending.has(folder.URI)) {
      this.pending.set(folder.URI, []);
    }
    this.pending.get(folder.URI).push(hdr);
    // One notification per folder, after the junk filter had its say.
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), 1500);
    }
  },

  flush() {
    this.timer = 0;
    const batches = [...this.pending.values()];
    this.pending.clear();
    let shown = false;
    for (const batch of batches) {
      const hdrs = batch.filter(h => !h.isRead && h.getStringProperty("junkscore") !== "100");
      if (hdrs.length) {
        this.show(hdrs);
        shown = true;
      }
    }
    if (shown) {
      this.playSound();
    }
  },

  show(hdrs) {
    const hdr = hdrs[0];
    const folder = hdr.folder;
    const author = MailServices.headerParser.parseEncodedHeader(hdr.author)[0];
    const text =
      hdrs.length === 1
        ? `${author?.name || author?.email || ""}\n${hdr.mime2DecodedSubject}`
        : `${this.strings.count} ${hdrs.length}`;
    this.alert(`${this.strings.title} ${folder.localizedName || folder.name}`, text, () => {
      const { MailUtils } = ChromeUtils.importESModule("resource:///modules/MailUtils.sys.mjs");
      const main = Services.wm.getMostRecentWindow("mail:3pane");
      if (main && main.windowState === main.STATE_MINIMIZED) {
        main.restore();
      }
      MailUtils.displayMessageInFolderTab(hdr, true);
      main?.focus();
    });
  },

  // Własne okienko zamiast powiadomienia systemowego: Windows potrafi mieć je
  // wyłączone dla Thunderbirda i wtedy dymek znika bez śladu.
  alert(title, text, onClick) {
    const main = Services.wm.getMostRecentWindow("mail:3pane");
    const { availLeft, availTop, availWidth, availHeight } = main.screen;
    const width = 360;
    const height = 92;
    const gap = 10;
    // Najniższe wolne miejsce; gdy są cztery, najstarsze ustępuje.
    for (const old of [...this.popups.keys()]) {
      if (old.closed) {
        this.popups.delete(old);
      }
    }
    if (this.popups.size >= 4) {
      const [oldest] = this.popups.keys();
      this.popups.delete(oldest);
      oldest.close();
    }
    const taken = new Set(this.popups.values());
    let slot = 0;
    while (taken.has(slot)) {
      slot++;
    }
    const left = availLeft + availWidth - width - 16;
    const top = availTop + availHeight - (height + gap) * (slot + 1) - 6;
    const popup = Services.ww.openWindow(
      null,
      `resource://ribbonbird/popup/notify.html?v=${this.version}`,
      "_blank",
      `chrome,dialog=yes,titlebar=no,popup=yes,alwaysontop,width=${width},height=${height},left=${left},top=${top}`,
      null
    );
    this.popups.set(popup, slot);

    let timer = 0;
    const close = () => {
      clearTimeout(timer);
      this.popups.delete(popup);
      popup.close();
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(close, 8000);
    };
    // Nowe okno ma najpierw pusty dokument about:blank z własnym "load",
    // więc czekamy, aż pojawi się właściwa strona.
    const fill = (tries = 100) => {
      if (popup.closed) {
        return;
      }
      const doc = popup.document;
      if (!doc.documentURI.includes("popup/notify.html") || doc.readyState !== "complete") {
        if (tries) {
          timer = setTimeout(() => fill(tries - 1), 30);
        } else {
          close();
        }
        return;
      }
      const theme = this.theme?.();
      if (theme) {
        const style = doc.documentElement.style;
        for (const name of ["raised", "hover", "border", "text"]) {
          style.setProperty(`--om-${name}`, theme.colors[name]);
        }
        style.setProperty("--om-accent", theme.accent);
        style.setProperty("--om-accent-text", theme.accentText);
      }
      const [first, ...rest] = text.split("\n");
      doc.getElementById("title").textContent = title;
      doc.getElementById("line1").textContent = first;
      doc.getElementById("line2").textContent = rest.join(" ");
      doc.getElementById("close").setAttribute("aria-label", this.strings.close);
      doc.getElementById("close").addEventListener("click", close);
      doc.getElementById("card").addEventListener("click", () => {
        close();
        onClick?.();
      });
      // Dymek nie znika spod kursora.
      doc.documentElement.addEventListener("mouseenter", () => clearTimeout(timer));
      doc.documentElement.addEventListener("mouseleave", arm);
      popup.moveTo(left, top);
      arm();
    };
    fill();
  },

  playSound() {
    if (this.sound) {
      Cc["@mozilla.org/sound;1"].getService(Ci.nsISound).playEventSound(Ci.nsISound.EVENT_NEW_MAIL_RECEIVED);
    }
  },

  test() {
    this.alert(this.strings.testTitle, this.strings.testText);
    this.playSound();
  },

  // ---- "notify me" in the folder right-click menu -----------------------

  // Dzwoneczek przy obserwowanych folderach w drzewie folderów: pełny przy
  // folderze zaznaczonym wprost, przygaszony przy podfolderze objętym
  // zaznaczeniem folderu nadrzędnego.
  decorate(doc) {
    const tree = doc.getElementById("folderTree");
    if (!tree) {
      return null;
    }
    const win = doc.defaultView;
    const apply = () => {
      const direct = new Set(readList(LIST));
      for (const li of tree.querySelectorAll("li")) {
        const uri = li.uri;
        let state = "";
        if (uri && direct.has(uri)) {
          state = "direct";
        } else if (uri && this.subfolders) {
          const folder = MailServices.folderLookup.getFolderForURL(uri);
          if (folder && !folder.isServer && this.covers(folder)) {
            state = "inherited";
          }
        }
        if (state) {
          li.setAttribute("data-om-watched", state);
        } else {
          li.removeAttribute("data-om-watched");
        }
      }
    };
    let pending = 0;
    const schedule = () => {
      win.clearTimeout(pending);
      pending = win.setTimeout(apply, 100);
    };
    const observer = new win.MutationObserver(schedule);
    observer.observe(tree, { childList: true, subtree: true });
    const prefObserver = { observe: schedule };
    Services.prefs.addObserver(LIST, prefObserver);
    Services.prefs.addObserver(SUBFOLDERS, prefObserver);
    apply();
    return {
      remove() {
        win.clearTimeout(pending);
        observer.disconnect();
        Services.prefs.removeObserver(LIST, prefObserver);
        Services.prefs.removeObserver(SUBFOLDERS, prefObserver);
        for (const li of tree.querySelectorAll("li[data-om-watched]")) {
          li.removeAttribute("data-om-watched");
        }
      },
    };
  },

  attachMenu(doc, label) {
    const menu = doc.getElementById("folderPaneContext");
    if (!menu) {
      return null;
    }
    const item = doc.createXULElement("menuitem");
    item.id = "om-ctx-watch";
    item.setAttribute("type", "checkbox");
    item.setAttribute("label", label);
    const anchor = doc.getElementById("folderPaneContext-favoriteFolder");
    menu.insertBefore(item, anchor);
    let uri = "";
    const onShowing = event => {
      if (event.target !== menu) {
        return;
      }
      // Thunderbird zapamiętuje, na którym folderze otwarto menu.
      const folder = doc.defaultView.folderPaneContextMenu?.activeFolder;
      uri = folder?.URI || "";
      item.hidden = !folder || folder.isServer || folder.getFlag(Ci.nsMsgFolderFlags.Virtual);
      if (this.isWatched(uri)) {
        item.setAttribute("checked", "true");
      } else {
        item.removeAttribute("checked");
      }
    };
    const onCommand = event => {
      event.stopPropagation();
      this.set(uri, !this.isWatched(uri));
    };
    menu.addEventListener("popupshowing", onShowing);
    item.addEventListener("command", onCommand);
    return {
      remove() {
        menu.removeEventListener("popupshowing", onShowing);
        item.remove();
      },
    };
  },
};
