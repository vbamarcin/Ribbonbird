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

  open(win, name) {
    const folderURI = this.folder(name).URI;
    const tabmail = win.document.getElementById("tabmail");
    const existing = tabmail.tabInfo.find(
      tab => tab.mode.name === "mail3PaneTab" && tab.folder?.URI === folderURI
    );
    if (existing) {
      // Opening the folder again refreshes the list.
      tabmail.switchToTab(existing);
      existing.chromeBrowser.contentWindow.displayFolder(folderURI);
    } else {
      tabmail.openTab("mail3PaneTab", { folderURI });
    }
  },
};
