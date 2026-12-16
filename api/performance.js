/* global Services, ChromeUtils, Ci, Cr */
"use strict";

// Diagnostics and maintenance for the Performance section of the settings.
// Nothing here deletes mail. Loaded by implementation.js (loadSubScript).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");

const INDEXER = "mailnews.database.global.indexer.enabled";

this.performanceTools = {
  async diagnostics(ownId) {
    let total = 0;
    let reclaimable = 0;
    const folders = [];
    for (const folder of MailServices.accounts.allFolders) {
      try {
        if (folder.getFlag(Ci.nsMsgFolderFlags.Virtual)) {
          continue;
        }
        const size = Math.max(folder.sizeOnDisk, 0);
        total += size;
        reclaimable += Math.max(folder.expungedBytes, 0);
        folders.push({ name: folder.localizedName || folder.name, account: folder.server.prettyName, size });
      } catch (e) {
        // A folder without a local store is not an error.
      }
    }
    folders.sort((a, b) => b.size - a.size);
    const addons = await AddonManager.getAddonsByTypes(["extension"]);
    return {
      total,
      reclaimable,
      biggest: folders.slice(0, 5),
      addons: addons
        .filter(a => a.isActive && !a.isSystem && !a.isBuiltin && a.id !== ownId)
        .map(a => a.name),
      indexer: Services.prefs.getBoolPref(INDEXER, false),
      autoCompact: !Services.prefs.getBoolPref("mail.purge.ask", true),
    };
  },

  // The same call Thunderbird's own automatic compaction makes: it reclaims
  // local space only and never expunges anything on an IMAP server.
  compactAll() {
    for (const server of MailServices.accounts.allServers) {
      try {
        server.rootFolder.compactAll(null, false, false);
      } catch (e) {
        if (e.result !== Cr.NS_ERROR_NOT_IMPLEMENTED) {
          console.error(e);
        }
      }
    }
  },

  setOption(name, value) {
    if (name === "indexer") {
      Services.prefs.setBoolPref(INDEXER, value);
    } else if (name === "autoCompact") {
      Services.prefs.setBoolPref("mail.prompt_purge_threshold", true);
      Services.prefs.setBoolPref("mail.purge.ask", !value);
    }
  },
};
