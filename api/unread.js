/* global Services, ChromeUtils, Ci */
"use strict";

// "All unread": a saved search (virtual folder) over the mail folders of every
// account, opened in its own tab. Loaded by implementation.js (loadSubScript).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
const { VirtualFolderHelper } = ChromeUtils.importESModule(
  "resource:///modules/VirtualFolderWrapper.sys.mjs"
);

const PREF = "extensions.ribbonbird.unreadFolder";
const UNREAD_ONLY = "AND (status,isn't,read)";
// Skrzynka wybrana na liście nad wiadomościami; pusty napis to wszystkie.
const ACCOUNT_PREF = "extensions.ribbonbird.unreadAccount";

const searched = () => {
  const flags = Ci.nsMsgFolderFlags;
  const skip = flags.Virtual | flags.Trash | flags.Junk | flags.SentMail |
    flags.Drafts | flags.Templates | flags.Queue | flags.Archive;
  return MailServices.accounts.allFolders.filter(
    folder =>
      !folder.isServer &&
      ["imap", "pop3", "none", "ews"].includes(folder.server.type) &&
      // also skips everything inside Trash, Junk and so on
      !folder.isSpecialFolder(skip, true) &&
      // Gmail's "All Mail", "Important" and "Starred" repeat the same messages
      !/\/(\[|%5B)Gmail(\]|%5D)(\/|$)/i.test(folder.URI)
  );
};

// Nowsze wersje mają localizedName, ESR 140 tylko prettyName.
const folderName = folder => folder.localizedName || folder.prettyName || folder.name;

// Foldery, które przeszukuje zapisane wyszukiwanie przy wybranej skrzynce.
const scoped = () => {
  const all = searched();
  const key = Services.prefs.getStringPref(ACCOUNT_PREF, "");
  const only = key ? all.filter(folder => folder.server.key === key) : [];
  return only.length ? only : all;
};

// Skrzynki do listy wyboru, z liczbą nieprzeczytanych.
const mailboxes = () => {
  const found = new Map();
  for (const folder of searched()) {
    const { key, prettyName } = folder.server;
    const entry = found.get(key) || { key, name: prettyName, count: 0 };
    entry.count += Math.max(folder.getNumUnread(false), 0);
    found.set(key, entry);
  }
  return [...found.values()];
};

this.unreadTools = {
  count() {
    return searched().reduce((sum, folder) => sum + Math.max(folder.getNumUnread(false), 0), 0);
  },

  // Creates the saved search on first use; later runs pick up new folders.
  folder(name) {
    const uri = Services.prefs.getStringPref(PREF, "");
    let folder = uri ? MailServices.folderLookup.getFolderForURL(uri) : null;
    if (!(folder?.parent && folder.getFlag(Ci.nsMsgFolderFlags.Virtual))) {
      const parent = MailServices.accounts.localFoldersServer.rootFolder;
      folder = parent.getChildNamed(name) || VirtualFolderHelper.createNewVirtualFolder(
        name, parent, scoped(), UNREAD_ONLY, false
      ).virtualFolder;
      Services.prefs.setStringPref(PREF, folder.URI);
    }
    // Warunek zapisujemy zawsze jako napis: w 140 ESR funkcja tworząca folder
    // nie przyjmuje napisu i zapisywała "ALL", czyli wszystkie wiadomości.
    const wrapped = VirtualFolderHelper.wrapVirtualFolder(folder);
    wrapped.searchString = UNREAD_ONLY;
    wrapped.searchFolders = scoped();
    wrapped.cleanUpMessageDatabase();
    MailServices.accounts.saveVirtualFolders();
    return folder;
  },

  // Shows the saved search in the given about:3pane, refreshing it when it is
  // already there.
  show(pane, folderURI) {
    if (pane.gFolder?.URI === folderURI) {
      // open(), bo refresh() nie wczytuje na nowo listy folderów.
      pane.gViewWrapper?.open(pane.gFolder);
    } else {
      pane.displayFolder(folderURI);
    }
  },

  isUnreadFolder(uri) {
    return !!uri && uri === Services.prefs.getStringPref(PREF, "");
  },

  // Skąd jest wiadomość: skrzynka i (poza Odebranymi) folder.
  mailbox(folder) {
    const server = folder.server;
    const inbox = folder.getFlag(Ci.nsMsgFolderFlags.Inbox);
    const path = [];
    for (let f = folder; f && !f.isServer; f = f.parent) {
      path.unshift(folderName(f));
    }
    const color = Services.prefs.getStringPref(`mail.server.${server.key}.color`, "");
    // Stały kolor dla skrzynki, gdy użytkownik nie nadał własnego.
    const number = parseInt(server.key.replace(/\D/g, ""), 10) || 0;
    return {
      text: inbox ? server.prettyName : `${server.prettyName} · ${folderName(folder)}`,
      title: [server.prettyName, ...path].join(" / "),
      color: color || `hsl(${(number * 137 + 200) % 360} 65% 55%)`,
    };
  },

  // Zawęża widok do jednej skrzynki (key) albo do wszystkich (pusty napis).
  choose(pane, name, key) {
    Services.prefs.setStringPref(ACCOUNT_PREF, key);
    const folder = this.folder(name);
    // Ponowne otwarcie, żeby widok wczytał nową listę przeszukiwanych folderów.
    pane.gViewWrapper.open(folder);
  },

  // A fixed "All unread" row above the accounts. It is not part of the folder
  // tree, so Thunderbird's selection and keyboard handling stay untouched.
  attach(doc, name, strings) {
    const tree = doc.getElementById("folderTree");
    if (!tree) {
      return null;
    }
    const pane = doc.defaultView;
    const html = (tag, className) => {
      const el = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
      el.className = className;
      return el;
    };
    const row = html("button", "om-unread-row");
    row.id = "om-unread-row";
    row.type = "button";
    const icon = html("img", "om-unread-icon");
    icon.src = "resource://ribbonbird/icons/unread.svg";
    icon.alt = "";
    const text = html("span", "om-unread-name");
    text.textContent = name;
    const badge = html("span", "om-unread-badge");
    row.append(icon, text, badge);
    tree.before(row);

    // Wybór skrzynki nad listą wiadomości, widoczny tylko w tym widoku.
    const bar = html("div", "om-mailbox-bar");
    const barLabel = html("span", "om-mailbox-label");
    barLabel.textContent = strings.label;
    const list = doc.createXULElement("menulist");
    list.id = "om-mailbox-list";
    list.setAttribute("native", "false");
    const popup = doc.createXULElement("menupopup");
    list.append(popup);
    bar.append(barLabel, list);
    bar.hidden = true;
    doc.getElementById("threadPaneHeaderBar")?.after(bar);
    list.addEventListener("command", () => this.choose(pane, name, list.value));

    let filled = "";
    const updateBar = () => {
      const boxes = this.isUnreadFolder(pane.gFolder?.URI) ? mailboxes() : [];
      bar.hidden = boxes.length < 2;
      if (bar.hidden) {
        return;
      }
      const stored = Services.prefs.getStringPref(ACCOUNT_PREF, "");
      const selected = boxes.some(box => box.key === stored) ? stored : "";
      const total = boxes.reduce((sum, box) => sum + box.count, 0);
      const items = [{ key: "", name: strings.all, count: total }, ...boxes];
      // Przebudowa tylko po zmianie, żeby nie zamykać otwartej listy.
      const signature = JSON.stringify([selected, items]);
      if (signature === filled) {
        return;
      }
      filled = signature;
      popup.replaceChildren(...items.map(item => {
        const option = doc.createXULElement("menuitem");
        option.setAttribute("value", item.key);
        option.setAttribute("label", item.count ? `${item.name} (${item.count})` : item.name);
        return option;
      }));
      list.selectedIndex = items.findIndex(item => item.key === selected);
      list.setAttribute("label", list.selectedItem.getAttribute("label"));
    };

    const update = () => {
      const count = this.count();
      badge.textContent = count > 999 ? "999+" : count;
      badge.hidden = !count;
      const uri = Services.prefs.getStringPref(PREF, "");
      row.classList.toggle("current", this.isUnreadFolder(pane.gFolder?.URI));
      updateBar();
      // The same folder would otherwise be listed twice.
      for (const li of tree.querySelectorAll("li")) {
        li.toggleAttribute("data-om-duplicate", !!uri && li.uri === uri);
      }
    };
    let pending = 0;
    const schedule = () => {
      pane.clearTimeout(pending);
      pending = pane.setTimeout(update, 120);
    };

    // Po usunięciu lub przeniesieniu wiadomości (zwłaszcza na koncie IMAP) lista
    // potrafi zostawić pusty wiersz z datą 1970-01-01: nagłówek już nie istnieje,
    // a wiersz jeszcze tak. Wykrywamy to i wczytujemy widok od nowa.
    const hasDeadRow = () => {
      const view = pane.gDBView;
      if (!view || !this.isUnreadFolder(pane.gFolder?.URI)) {
        return false;
      }
      for (let i = 0; i < view.rowCount; i++) {
        let hdr = null;
        try {
          hdr = view.getMsgHdrAt(i);
        } catch (e) {
          return true;
        }
        if (!hdr || (!hdr.dateInSeconds && !hdr.messageId && !hdr.mime2DecodedSubject)) {
          return true;
        }
      }
      return false;
    };
    const timers = new Set();
    const sweep = () => {
      if (hasDeadRow()) {
        pane.gViewWrapper?.open(pane.gFolder);
        schedule();
      }
    };
    // Serwer IMAP odpowiada z opóźnieniem, więc sprawdzamy dwa razy.
    const sweepSoon = () => {
      if (!this.isUnreadFolder(pane.gFolder?.URI)) {
        return;
      }
      for (const delay of [700, 3000]) {
        const id = pane.setTimeout(() => {
          timers.delete(id);
          sweep();
        }, delay);
        timers.add(id);
      }
    };
    const notifier = { msgsDeleted: sweepSoon, msgsMoveCopyCompleted: sweepSoon };
    MailServices.mfn.addListener(
      notifier,
      Ci.nsIMsgFolderNotificationService.msgsDeleted |
        Ci.nsIMsgFolderNotificationService.msgsMoveCopyCompleted
    );

    row.addEventListener("click", () => {
      this.show(pane, this.folder(name).URI);
      schedule();
    });
    const listener = { onFolderIntPropertyChanged: schedule, onFolderAdded: schedule };
    MailServices.mailSession.AddFolderListener(
      listener,
      Ci.nsIFolderListener.intPropertyChanged | Ci.nsIFolderListener.added
    );
    const observer = new pane.MutationObserver(schedule);
    observer.observe(tree, { childList: true, subtree: true });
    pane.addEventListener("folderURIChanged", schedule);
    update();

    const remove = () => {
      pane.clearTimeout(pending);
      MailServices.mailSession.RemoveFolderListener(listener);
      MailServices.mfn.removeListener(notifier);
      for (const id of timers) {
        pane.clearTimeout(id);
      }
      observer.disconnect();
      pane.removeEventListener("folderURIChanged", schedule);
      pane.removeEventListener("unload", remove);
      for (const li of tree.querySelectorAll("li[data-om-duplicate]")) {
        li.removeAttribute("data-om-duplicate");
      }
      row.remove();
      bar.remove();
    };
    pane.addEventListener("unload", remove, { once: true });
    return { remove, sweep };
  },

  open(win, name) {
    const folderURI = this.folder(name).URI;
    const tabmail = win.document.getElementById("tabmail");
    const existing = tabmail.tabInfo.find(
      tab => tab.mode.name === "mail3PaneTab" && tab.folder?.URI === folderURI
    );
    if (existing) {
      // Opening the folder again refreshes the list.
      tabmail.switchToTab(existing);
      this.show(existing.chromeBrowser.contentWindow, folderURI);
    } else {
      tabmail.openTab("mail3PaneTab", { folderURI });
    }
  },
};
