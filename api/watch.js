/* global Services, ChromeUtils, Components, Cc, Ci */
"use strict";

// Watched folders: a system notification with a sound when new mail lands in a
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

  start(strings) {
    this.strings = strings;
    const mfn = MailServices.mfn;
    mfn.addListener(this, mfn.msgAdded | mfn.msgsClassified | mfn.msgsMoveCopyCompleted);
    this.syncCheckNew();
  },

  stop() {
    MailServices.mfn.removeListener(this);
    clearTimeout(this.timer);
    this.timer = 0;
    this.pending.clear();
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
    this.alert(`${this.strings.title} ${folder.localizedName || folder.name}`, text, folder.generateMessageURI(hdr.messageKey), () => {
      const { MailUtils } = ChromeUtils.importESModule("resource:///modules/MailUtils.sys.mjs");
      MailUtils.displayMessageInFolderTab(hdr, true);
      Services.wm.getMostRecentWindow("mail:3pane")?.focus();
    });
  },

  alert(title, text, name, onClick) {
    const AlertNotification = Components.Constructor(
      "@mozilla.org/alert-notification;1", "nsIAlertNotification", "initWithObject"
    );
    Cc["@mozilla.org/system-alerts-service;1"].getService(Ci.nsIAlertsService).showAlertWithCallbacks(
      // silent: the sound is ours, so it can be switched off.
      new AlertNotification({ name, imageURL: "chrome://branding/content/icon48.png", title, text, textClickable: true, silent: true }),
      {
        QueryInterface: ChromeUtils.generateQI(["nsIAlertCallbacks"]),
        onAlertClick: () => onClick?.(),
        onAlertFinished() {},
      }
    );
  },

  playSound() {
    if (this.sound) {
      Cc["@mozilla.org/sound;1"].getService(Ci.nsISound).playEventSound(Ci.nsISound.EVENT_NEW_MAIL_RECEIVED);
    }
  },

  test() {
    this.alert(this.strings.testTitle, this.strings.testText, "ribbonbird-test");
    this.playSound();
  },

  // ---- "notify me" in the folder right-click menu -----------------------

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
