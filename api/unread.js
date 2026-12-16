/* global Services, ChromeUtils, Ci */
"use strict";

// "All unread": a saved search (virtual folder) over the mail folders of every
// account, opened in its own tab. Loaded by implementation.js (loadSubScript).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
const { VirtualFolderHelper } = ChromeUtils.importESModule(
  "resource:///modules/VirtualFolderWrapper.sys.mjs"
);

const PREF = "extensions.ribbonbird.unreadFolder";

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

this.unreadTools = {
  count() {
    return searched().reduce((sum, folder) => sum + Math.max(folder.getNumUnread(false), 0), 0);
  },

  // Creates the saved search on first use; later runs pick up new folders.
  folder(name) {
    const uri = Services.prefs.getStringPref(PREF, "");
    let folder = uri ? MailServices.folderLookup.getFolderForURL(uri) : null;
    if (folder?.parent && folder.getFlag(Ci.nsMsgFolderFlags.Virtual)) {
      const wrapped = VirtualFolderHelper.wrapVirtualFolder(folder);
      wrapped.searchFolders = searched();
      wrapped.cleanUpMessageDatabase();
      MailServices.accounts.saveVirtualFolders();
      return folder;
    }
    const parent = MailServices.accounts.localFoldersServer.rootFolder;
    folder = parent.getChildNamed(name);
    if (!folder) {
      folder = VirtualFolderHelper.createNewVirtualFolder(
        name, parent, searched(), "AND (status,isn't,read)", false
      ).virtualFolder;
    }
    Services.prefs.setStringPref(PREF, folder.URI);
    return folder;
  },

  // Shows the saved search in the given about:3pane, refreshing it when it is
  // already there.
  show(pane, folderURI) {
    if (pane.gFolder?.URI === folderURI) {
      pane.gViewWrapper?.refresh();
    } else {
      pane.displayFolder(folderURI);
    }
  },

  // A fixed "All unread" row above the accounts. It is not part of the folder
  // tree, so Thunderbird's selection and keyboard handling stay untouched.
  attach(doc, name, label) {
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
    text.textContent = label;
    const badge = html("span", "om-unread-badge");
    row.append(icon, text, badge);
    tree.before(row);

    const update = () => {
      const count = this.count();
      badge.textContent = count > 999 ? "999+" : count;
      badge.hidden = !count;
      const uri = Services.prefs.getStringPref(PREF, "");
      row.classList.toggle("current", !!uri && pane.gFolder?.URI === uri);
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
      observer.disconnect();
      pane.removeEventListener("folderURIChanged", schedule);
      pane.removeEventListener("unload", remove);
      for (const li of tree.querySelectorAll("li[data-om-duplicate]")) {
        li.removeAttribute("data-om-duplicate");
      }
      row.remove();
    };
    pane.addEventListener("unload", remove, { once: true });
    return { remove };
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
