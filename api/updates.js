/* global ChromeUtils */
"use strict";

// Checks every installed add-on for updates and installs them. An update that
// asks for new permissions is never installed silently: that consent belongs to
// the user, in the Add-ons Manager. Loaded by implementation.js (loadSubScript).

const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");

const permissions = addon =>
  new Set([...(addon.userPermissions?.permissions || []), ...(addon.userPermissions?.origins || [])]);

this.updateTools = {
  found: [],

  check() {
    this.pending ||= this.scan().finally(() => (this.pending = null));
    return this.pending;
  },

  async scan() {
    const addons = (
      await AddonManager.getAddonsByTypes(["extension", "theme", "dictionary", "locale"])
    ).filter(addon => !addon.isSystem && !addon.isBuiltin);
    const found = [];
    let failed = 0;
    await Promise.all(
      addons.map(
        addon =>
          new Promise(resolve => {
            addon.findUpdates(
              {
                onUpdateAvailable: (_, install) =>
                  found.push({ id: addon.id, name: addon.name, version: install.version, install }),
                onUpdateFinished: (_, error) => {
                  if (error !== AddonManager.UPDATE_STATUS_NO_ERROR) {
                    failed++;
                  }
                  resolve();
                },
              },
              AddonManager.UPDATE_WHEN_USER_REQUESTED
            );
          })
      )
    );
    this.found = found.sort((a, b) => a.name.localeCompare(b.name));
    return { list: this.found, failed };
  },

  // Returns the names of updates that need the user's consent.
  async installAll(ownId) {
    const needConsent = [];
    // Our own update restarts this code, so it goes last.
    const queue = [...this.found].sort((a, b) => (a.id === ownId) - (b.id === ownId));
    this.found = [];
    for (const item of queue) {
      let asked = false;
      item.install.promptHandler = async info => {
        const before = permissions(info.existingAddon);
        if ([...permissions(info.addon)].some(p => !before.has(p))) {
          asked = true;
          throw new Error("new permissions need the user's consent");
        }
      };
      try {
        await item.install.install();
      } catch (e) {
        if (!asked) {
          console.warn("ribbonbird: update failed for", item.id, e);
        }
      }
      if (asked) {
        needConsent.push(item.name);
      }
    }
    return needConsent;
  },
};
