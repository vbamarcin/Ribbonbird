/* global ExtensionCommon, ChromeUtils, Services, Cc, Ci */
"use strict";

var ribbonbird = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    this.start();
    return {
      ribbonbird: {
        onSettingRequest: new ExtensionCommon.EventManager({
          context,
          name: "ribbonbird.onSettingRequest",
          register: fire => {
            this.listeners.add(fire);
            return () => this.listeners.delete(fire);
          },
        }).api(),
        onSystemThemeChanged: new ExtensionCommon.EventManager({
          context,
          name: "ribbonbird.onSystemThemeChanged",
          register: fire => {
            this.themeListeners.add(fire);
            return () => this.themeListeners.delete(fire);
          },
        }).api(),
        systemDark: async () => this.systemDark(),
        apply: async settings => this.apply(settings),
        checkUpdate: async () => this.checkUpdate(),
        installUpdate: async () => {
          this.pendingInstall?.install();
        },
        diagnostics: async () => this.performance().diagnostics(this.extension.id),
        compactFolders: async () => this.performance().compactAll(),
        listFolders: async () => this.toolsScript.toolsTools.listFolders(),
        listTags: async () => this.toolsScript.toolsTools.listTags(),
        aiProviders: async () =>
          Object.entries(this.aiScript.aiTools.providers).map(([id, p]) => ({ id, name: p.name, model: p.model, noKey: !!p.noKey })),
        aiHasKey: async provider => !!(await this.aiScript.aiTools.getKey(provider)),
        aiSetKey: async (provider, key) => this.aiScript.aiTools.setKey(provider, key.trim()),
        aiOldFound: async () => !!(await this.aiScript.aiTools.oldAssistant()),
        aiImport: async () => this.aiScript.aiTools.importOld(Services.wm.getMostRecentWindow("mail:3pane")),
        aiTest: async (provider, model, ollamaUrl) => {
          const message = key => this.extension.localeData.localizeMessage(key);
          try {
            await this.aiScript.aiTools.complete({
              win: Services.wm.getMostRecentWindow("mail:3pane"),
              provider, model, ollamaUrl,
              system: "Answer with the single word OK.",
              text: "OK?",
              noKeyText: message("aiNoKey"),
              emptyText: message("aiEmpty"),
            });
            return "";
          } catch (e) {
            return e.message || String(e);
          }
        },
        setPerformanceOption: async (name, value) => this.performance().setOption(name, value),
      },
    };
  }

  // To samo sprawdzenie, które Thunderbird robi sam raz dziennie, na żądanie.
  async checkUpdate() {
    const { AddonManager } = ChromeUtils.importESModule(
      "resource://gre/modules/AddonManager.sys.mjs"
    );
    const addon = await AddonManager.getAddonByID(this.extension.id);
    this.pendingInstall = null;
    return new Promise(resolve => {
      addon.findUpdates(
        {
          onUpdateAvailable: (_, install) => (this.pendingInstall = install),
          onUpdateFinished: (_, error) =>
            resolve({
              current: addon.version,
              available: this.pendingInstall?.version ?? null,
              failed: error !== AddonManager.UPDATE_STATUS_NO_ERROR,
            }),
        },
        AddonManager.UPDATE_WHEN_USER_REQUESTED
      );
    });
  }

  performance() {
    if (!this.performanceScript) {
      this.performanceScript = {};
      Services.scriptloader.loadSubScript(
        `resource://ribbonbird/api/performance.js?v=${this.extension.version}`,
        this.performanceScript
      );
    }
    return this.performanceScript.performanceTools;
  }

  start() {
    if (this.started) {
      return;
    }
    this.started = true;
    this.documents = new Map(); // Document -> funkcja sprzątająca
    this.sheets = [];
    this.settings = null;
    this.people = new Map();
    this.previewTried = new Set();
    this.previewQueue = new Map(); // folder -> klucze wiadomości bez podglądu
    this.rowPatches = new Map(); // Document -> przywrócenie wysokości wierszy
    this.rowQueues = new Map(); // Document -> kolejka przeliczeń wysokości
    this.ribbons = new Map(); // okno główne -> wstążka
    this.listeners = new Set();
    this.themeListeners = new Set();
    this.systemQueries = new Map(); // okno główne -> śledzenie trybu systemu
    this.alarmWindows = new Map(); // okno przypomnień -> przyciski „Dołącz”
    this.watchMenus = new Map(); // about:3pane -> pozycja menu folderów
    this.storageRows = new Map(); // about:3pane -> widget zajętości poczty
    this.composeRibbons = new Map(); // okno pisania -> wstążka
    this.messageRibbons = new Map(); // osobne okno wiadomości -> wstążka
    this.unreadRows = new Map(); // about:3pane -> wiersz nad drzewem folderów
    this.todayHeaders = new Map(); // okno główne -> nagłówek panelu Wydarzenia
    this.menus = new Map(); // Document -> przebudowane menu wiadomości

    const { MailServices } = ChromeUtils.importESModule(
      "resource:///modules/MailServices.sys.mjs"
    );
    this.MailServices = MailServices;
    this.sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(
      Ci.nsIStyleSheetService
    );

    // resource:// zamiast moz-extension://, żeby ikony SVG dostawały kolory
    // z interfejsu (context-fill / context-stroke).
    this.resources = Services.io
      .getProtocolHandler("resource")
      .QueryInterface(Ci.nsIResProtocolHandler);
    this.resources.setSubstitution("ribbonbird", this.extension.rootURI);

    this.menuScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/contextmenu.js?v=${this.extension.version}`,
      this.menuScript
    );

    this.todayScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/todaypane.js?v=${this.extension.version}`,
      this.todayScript
    );

    this.unreadScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/unread.js?v=${this.extension.version}`,
      this.unreadScript
    );

    this.storageScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/storage.js?v=${this.extension.version}`,
      this.storageScript
    );

    this.toolsScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/tools.js?v=${this.extension.version}`,
      this.toolsScript
    );
    // Własny obiekt: skrypty ładowane do tego samego obiektu współdzielą deklaracje const.
    this.moreScript = { toolsTools: this.toolsScript.toolsTools };
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/more.js?v=${this.extension.version}`,
      this.moreScript
    );

    this.composeScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/compose.js?v=${this.extension.version}`,
      this.composeScript
    );

    this.aiScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/ai.js?v=${this.extension.version}`,
      this.aiScript
    );

    this.meetScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/meet.js?v=${this.extension.version}`,
      this.meetScript
    );

    this.alarmScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/alarm.js?v=${this.extension.version}`,
      this.alarmScript
    );

    this.updateScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/updates.js?v=${this.extension.version}`,
      this.updateScript
    );

    this.watchScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/watch.js?v=${this.extension.version}`,
      this.watchScript
    );
    const message = key => this.extension.localeData.localizeMessage(key);
    this.watchScript.watchTools.start({
      title: message("notifyNewIn"),
      count: message("notifyCount"),
      testTitle: message("notifyTestTitle"),
      testText: message("notifyTestText"),
      close: message("notifyClose"),
    }, this.extension.version, () => this.settings);

    this.startStorageAlerts();
    this.startUpdateChecks();

    this.ribbonScript = {};
    Services.scriptloader.loadSubScript(
      `resource://ribbonbird/api/ribbon.js?v=${this.extension.version}`,
      this.ribbonScript
    );

    // Nowe dokumenty interfejsu (karty, okna, podgląd wiadomości).
    this.observer = { observe: doc => this.watch(doc) };
    Services.obs.addObserver(this.observer, "chrome-document-loaded");
  }

  apply(settings) {
    this.settings = settings;
    this.loadSheets();
    this.managedPrefs(settings);
    for (const win of Services.wm.getEnumerator(null)) {
      this.walk(win.document);
    }
    this.syncRibbons();
    for (const doc of this.documents.keys()) {
      this.refresh(doc);
    }
  }

  walk(doc) {
    if (!doc) {
      return;
    }
    this.watch(doc);
    for (const frame of doc.querySelectorAll("browser, iframe")) {
      try {
        this.walk(frame.contentDocument);
      } catch (e) {
        // Treści zdalne nas nie interesują.
      }
    }
  }

  // ---- arkusze stylów -----------------------------------------------------

  unloadSheets() {
    for (const uri of this.sheets) {
      if (this.sss.sheetRegistered(uri, this.sss.USER_SHEET)) {
        this.sss.unregisterSheet(uri, this.sss.USER_SHEET);
      }
    }
    this.sheets = [];
  }

  loadSheets() {
    this.unloadSheets();
    const s = this.settings;
    const c = s.colors;
    const vars = `@-moz-document regexp("(chrome://(messenger|calendar|chat|global|mozapps)/|about:(3pane|message|addressbook|accountsettings|preferences|addons)).*") {
      :root {
        --om-font: ${s.textScale.toFixed(4)}rem;
        --om-font-small: ${(s.textScale - 1 / 12).toFixed(4)}rem;
        --om-accent: ${s.accent};
        --om-accent-text: ${s.accentText};
        --om-deep: ${c.deep};
        --om-base: ${c.base};
        --om-raised: ${c.raised};
        --om-hover: ${c.hover};
        --om-border: ${c.border};
        --om-strong: ${c.strong};
        color-scheme: ${s.mode} !important;
        --om-text: ${c.text};
        --om-text-strong: ${c.textStrong};
        --om-text-2: ${c.text2};
        --om-text-read: ${c.textRead};
        --om-text-dim: ${c.textDim};
        --om-text-muted: ${c.textMuted};
        --om-text-preview: ${c.textPreview};
        --om-text-preview-new: ${c.textPreviewNew};
        --om-icon-fg: ${c.iconFg};
        --om-tag-l: ${c.tagL};
        --om-tag-new-l: ${c.tagNewL};
        --om-tag-icon-fill-l: ${c.tagIconFillL};
        --om-tag-icon-stroke-l: ${c.tagIconStrokeL};
        --om-shadow: ${c.shadow};
        --om-ribbon-icon: ${c.ribbonIcon};
        --om-green: ${c.green};
        --om-blue: ${c.blue};
        --om-purple: ${c.purple};
        --om-orange: ${c.orange};
        --om-red: ${c.red};
        --om-avatar-radius: ${s.avatarShape === "square" ? "22%" : "50%"};
      }
    }`;

    const urls = [
      "data:text/css," + encodeURIComponent(vars),
      `resource://ribbonbird/styles/outlook.css?v=${this.extension.version}`,
    ];
    if (s.rounded) {
      urls.push(`resource://ribbonbird/styles/modern.css?v=${this.extension.version}`);
      urls.push(`resource://ribbonbird/styles/addressbook.css?v=${this.extension.version}`);
    }
    if (s.ribbon) {
      urls.push(`resource://ribbonbird/styles/ribbon.css?v=${this.extension.version}`);
      urls.push(`resource://ribbonbird/styles/event.css?v=${this.extension.version}`);
    }
    if (s.commandBar || s.ribbon) {
      urls.push(`resource://ribbonbird/styles/commandbar.css?v=${this.extension.version}`);
    }
    if (s.dense) {
      urls.push(`resource://ribbonbird/styles/dense.css?v=${this.extension.version}`);
    }
    if (s.contextMenu) {
      urls.push(`resource://ribbonbird/styles/contextmenu.css?v=${this.extension.version}`);
    }
    if (s.icons) {
      urls.push(`resource://ribbonbird/styles/icons.css?v=${this.extension.version}`);
    }
    for (const url of urls) {
      const uri = Services.io.newURI(url);
      this.sss.loadAndRegisterSheet(uri, this.sss.USER_SHEET);
      this.sheets.push(uri);
    }
  }

  // ---- ustawienia Thunderbirda, z przywracaniem poprzednich wartości --------

  managedPrefs(settings) {
    this.commandBar(settings?.commandBar && !settings.ribbon);
    // Układ Outlooka: trzy kolumny i karty.
    this.override("savedLayout", settings?.threePane, {
      "mail.pane_config.dynamic": 2,
      "mail.threadpane.listview": 0,
    });
    // Kompaktowa lista to dwuwierszowe karty wbudowane w Thunderbirda.
    this.override("savedDensity", settings?.compact, {
      "mail.threadpane.cardsview.rowcount": 2,
    });
    // Przy jasnej treści wyłączamy przyciemnianie maili przez Thunderbirda.
    this.override("savedBody", settings?.bodyLight && settings.mode !== "light", {
      "mail.dark-reader.enabled": false,
    });
    // Kliknięcie zwiniętego wątku zaznacza jedną wiadomość, nie cały wątek.
    this.override("savedThreads", settings?.threadSingle, {
      "mail.operate_on_msgs_in_collapsed_threads": false,
    });
  }

  // Górny pasek Thunderbirda wypełniony poleceniami, jak w Outlooku.
  commandBar(enabled) {
    const key = "extensions.ribbonbird.savedToolbar";
    const saved = Services.prefs.getStringPref(key, "");
    if (!!enabled === !!saved) {
      return;
    }
    const { getState, storeState } = ChromeUtils.importESModule(
      "resource:///modules/CustomizationState.mjs"
    );
    const state = getState();
    if (enabled) {
      // Przyciski innych dodatków zostają na końcu paska.
      const extensions = (state.mail || []).filter(id => id.startsWith("ext-"));
      Services.prefs.setStringPref(key, JSON.stringify({ mail: state.mail ?? null }));
      state.mail = [
        "write-message", "delete", "archive", "junk", "move-to",
        "reply", "reply-all", "forward-inline", "tag-message", "mark-as",
        "spacer", "search-bar", "spacer", "get-messages", ...extensions,
      ];
    } else {
      const previous = JSON.parse(saved).mail;
      if (previous) {
        state.mail = previous;
      } else {
        delete state.mail;
      }
      Services.prefs.clearUserPref(key);
    }
    storeState(state);
  }

  override(name, enabled, prefs) {
    const key = `extensions.ribbonbird.${name}`;
    const saved = Services.prefs.getStringPref(key, "");
    const isBool = value => typeof value === "boolean";
    const set = (pref, value) =>
      isBool(value)
        ? Services.prefs.setBoolPref(pref, value)
        : Services.prefs.setIntPref(pref, value);
    if (enabled && !saved) {
      const previous = {};
      for (const [pref, value] of Object.entries(prefs)) {
        previous[pref] = isBool(value)
          ? Services.prefs.getBoolPref(pref, true)
          : Services.prefs.getIntPref(pref, pref.endsWith("rowcount") ? 3 : 0);
        set(pref, value);
      }
      Services.prefs.setStringPref(key, JSON.stringify(previous));
    } else if (!enabled && saved) {
      for (const [pref, value] of Object.entries(JSON.parse(saved))) {
        set(pref, value);
      }
      Services.prefs.clearUserPref(key);
    }
  }

  // ---- avatary --------------------------------------------------------------

  // Wstążka okna pisania; wspólny przełącznik z wstążką główną.
  syncCompose(win) {
    this.paintBody(win.document.getElementById("messageEditor"), this.settings);
    const existing = this.composeRibbons.get(win);
    if (!this.settings?.ribbon) {
      existing?.remove();
      this.composeRibbons.delete(win);
      return;
    }
    if (existing) {
      existing.update();
      return;
    }
    const ribbon = this.composeScript.createComposeRibbon(win, {
      ai: this.aiScript.aiTools,
      meet: () =>
        this.meetScript.meetTools.form(
          win,
          this.settings.meetServer,
          key => this.extension.localeData.localizeMessage(key),
          this.toolsScript.toolsTools.openOverlay(win),
          true
        ),
      openSettings: () => {
        const main = Services.wm.getMostRecentWindow("mail:3pane");
        if (main) {
          main.document.getElementById("tabmail").openTab("contentTab", {
            url: this.extension.baseURI.resolve(this.extension.manifest.options_ui.page) + "#aiSection",
          });
          main.focus();
        }
      },
      t: key => this.extension.localeData.localizeMessage(key),
      getSettings: () => this.settings,
      request: patch => this.listeners.forEach(fire => fire.async(patch)),
    });
    if (ribbon) {
      this.composeRibbons.set(win, ribbon);
      win.addEventListener("unload", () => this.composeRibbons.delete(win), { once: true });
    }
  }

  // Wiadomość otwarta w osobnym oknie ma własną wstążkę.
  syncMessageWindow(win) {
    const existing = this.messageRibbons.get(win);
    if (!this.settings?.ribbon) {
      existing?.remove();
      this.messageRibbons.delete(win);
      return;
    }
    if (existing) {
      existing.update();
      return;
    }
    if (!this.messageScript) {
      this.messageScript = {};
      Services.scriptloader.loadSubScript(
        `resource://ribbonbird/api/messagewindow.js?v=${this.extension.version}`,
        this.messageScript
      );
    }
    const ribbon = this.messageScript.createMessageRibbon(win, {
      t: key => this.extension.localeData.localizeMessage(key),
      getSettings: () => this.settings,
      request: patch => this.listeners.forEach(fire => fire.async(patch)),
    });
    if (ribbon) {
      this.messageRibbons.set(win, ribbon);
      win.addEventListener("unload", () => this.messageRibbons.delete(win), { once: true });
    }
  }

  syncRibbons() {
    for (const win of Services.wm.getEnumerator("mail:messageWindow")) {
      this.syncMessageWindow(win);
    }
    for (const win of Services.wm.getEnumerator("msgcompose")) {
      this.syncCompose(win);
    }
    for (const win of Services.wm.getEnumerator("mail:3pane")) {
      this.syncRibbon(win);
    }
  }

  syncTodayHeader(win) {
    if (this.todayHeaders.has(win)) {
      return;
    }
    const header = this.todayScript.createTodayHeader(win, Services.locale.appLocaleAsBCP47);
    if (header) {
      this.todayHeaders.set(win, header);
      win.addEventListener("unload", () => this.todayHeaders.delete(win), { once: true });
    }
  }

  // Czy system ma włączony ciemny tryb (ustawienie systemu, nie nasz motyw).
  systemDark() {
    const win = Services.wm.getMostRecentWindow("mail:3pane") || Services.appShell.hiddenDOMWindow;
    return !!win?.matchMedia("(-moz-system-dark-theme)").matches;
  }

  watchSystemTheme(win) {
    if (this.systemQueries.has(win)) {
      return;
    }
    const query = win.matchMedia("(-moz-system-dark-theme)");
    const onChange = () => this.themeListeners.forEach(fire => fire.async());
    query.addEventListener("change", onChange);
    this.systemQueries.set(win, { query, onChange });
    win.addEventListener("unload", () => this.systemQueries.delete(win), { once: true });
  }

  syncRibbon(win) {
    this.watchSystemTheme(win);
    this.syncTodayHeader(win);
    const existing = this.ribbons.get(win);
    if (!this.settings?.ribbon) {
      existing?.remove();
      this.ribbons.delete(win);
      return;
    }
    if (existing) {
      existing.update();
      return;
    }
    const ribbon = this.ribbonScript.createRibbon(win, {
      t: key => this.extension.localeData.localizeMessage(key),
      getSettings: () => this.settings,
      watch: this.watchScript.watchTools,
      tools: this.toolsScript.toolsTools,
      perf: {
        compact: () => this.performance().compactAll(),
        indexer: () => Services.prefs.getBoolPref("mailnews.database.global.indexer.enabled", false),
        toggleIndexer: () => {
          const on = !Services.prefs.getBoolPref("mailnews.database.global.indexer.enabled", false);
          this.performance().setOption("indexer", on);
          return on;
        },
      },
      meet: () =>
        this.meetScript.meetTools.form(
          win,
          this.settings.meetServer,
          key => this.extension.localeData.localizeMessage(key),
          this.toolsScript.toolsTools.openOverlay(win),
          false,
          (title, text) => this.watchScript.watchTools.alert(title, text)
        ),
      updates: {
        check: async () => {
          const result = await this.updateScript.updateTools.check();
          this.ribbons.forEach(ribbon => ribbon.syncUpdates?.());
          return result;
        },
        count: () => this.updateScript.updateTools.found.length,
        installAll: async () => {
          const tools = this.updateScript.updateTools;
          const result = await tools.installAll(this.extension.id);
          this.ribbons.forEach(ribbon => ribbon.syncUpdates?.());
          // Co zostało (np. czeka na zgodę na uprawnienia), zostaje na plakietce.
          tools.check().then(() => this.ribbons.forEach(ribbon => ribbon.syncUpdates?.()), () => {});
          return result;
        },
        openManager: w => w.openAddonsMgr("addons://list/extension"),
      },
      unread: {
        count: () => this.unreadScript.unreadTools.count(),
        open: w =>
          this.unreadScript.unreadTools.open(
            w,
            this.extension.localeData.localizeMessage("unreadFolderName")
          ),
      },
      openAppMenu: w =>
        Services.scriptloader.loadSubScript(
          `resource://ribbonbird/api/appmenu.js?v=${this.extension.version}`,
          w
        ),
      request: patch => this.listeners.forEach(fire => fire.async(patch)),
      openOptions: (w, section) =>
        w.document.getElementById("tabmail").openTab("contentTab", {
          // Uwaga: w tym zakresie nie ma obiektu URL. #sekcja przewija do wybranego miejsca.
          url:
            this.extension.baseURI.resolve(this.extension.manifest.options_ui.page) +
            (section ? "#" + section : ""),
        }),
    });
    if (ribbon) {
      this.ribbons.set(win, ribbon);
      win.addEventListener("unload", () => this.ribbons.delete(win), { once: true });
    }
  }

  watch(doc) {
    const url = doc?.documentURI;
    if (url === "chrome://calendar/content/calendar-alarm-dialog.xhtml" && this.settings) {
      const win = doc.defaultView;
      if (doc.readyState === "complete") {
        this.syncAlarm(win);
      } else {
        win.addEventListener("load", () => this.syncAlarm(win), { once: true });
      }
      return;
    }
    if (url === "chrome://messenger/content/messengercompose/messengercompose.xhtml" && this.settings) {
      const win = doc.defaultView;
      if (doc.readyState === "complete") {
        this.syncCompose(win);
      } else {
        win.addEventListener("load", () => this.syncCompose(win), { once: true });
      }
      return;
    }
    if (url === "chrome://messenger/content/messageWindow.xhtml" && this.settings) {
      const win = doc.defaultView;
      if (doc.readyState === "complete") {
        this.syncMessageWindow(win);
      } else {
        win.addEventListener("load", () => this.syncMessageWindow(win), { once: true });
      }
      return;
    }
    // Nowe okno główne też dostaje wstążkę.
    if (url === "chrome://messenger/content/messenger.xhtml" && this.settings) {
      const win = doc.defaultView;
      if (doc.readyState === "complete") {
        this.syncRibbon(win);
      } else {
        win.addEventListener("load", () => this.syncRibbon(win), { once: true });
      }
      return;
    }
    if (this.documents.has(doc) || (url !== "about:3pane" && url !== "about:message")) {
      return;
    }
    if (doc.readyState !== "complete") {
      doc.defaultView.addEventListener("load", () => this.watch(doc), { once: true });
      return;
    }
    const win = doc.defaultView;
    const is3pane = url === "about:3pane";
    const root = doc.getElementById(is3pane ? "threadTree" : "messageHeader");
    if (!root) {
      return;
    }

    // Bez timera: obserwator działa przed narysowaniem ekranu, więc wiersz
    // od razu pojawia się z avatarem. Kolejne wywołanie niczego już nie
    // zmienia, więc nie ma pętli.
    const schedule = () => this.refresh(doc);
    const selectionChanged = () => this.ribbons.forEach(ribbon => ribbon.update());
    const events = ["select", "folderURIChanged", "MsgLoaded"];
    for (const name of events) {
      win.addEventListener(name, selectionChanged, true);
    }
    // Wiersze listy są używane wielokrotnie, więc reagujemy na każdą zmianę
    // treści. Własne atrybuty (data-om-*, style) nie są obserwowane.
    const observer = new win.MutationObserver(schedule);
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-properties", "hidden"],
    });
    // Rozwinięty wątek ma być widoczny w całości, także gdy był na samym dole.
    // Przewijamy z opóźnieniem: przy dwukliku drugie kliknięcie musi jeszcze
    // trafić w tę samą wiadomość, więc wtedy przewijanie jest odwoływane.
    let reveal = 0;
    const cancelReveal = () => win.clearTimeout(reveal);
    // Pojedyncze kliknięcie wątku rozwija go albo zwija. Nie przewijamy listy,
    // żeby drugie kliknięcie (otwarcie maila) trafiło w tę samą wiadomość.
    const expandThread = event => {
      cancelReveal();
      if (
        !this.settings?.threadExpand || event.button !== 0 || event.detail !== 1 ||
        event.ctrlKey || event.shiftKey || event.metaKey || event.target.closest("button")
      ) {
        return;
      }
      const row = event.target.closest('tr[is^="thread-"]');
      if (
        row && root.view?.isContainer(row.index) &&
        !row.dataset.properties?.split(" ").includes("dummy")
      ) {
        if (root.view.isContainerOpen(row.index)) {
          root.collapseRowAtIndex(row.index);
        } else {
          const index = row.index;
          const added = root.expandRowAtIndex(index);
          reveal = win.setTimeout(() => root.scrollExpandedRowIntoView(index, added), 400);
        }
      }
    };
    if (is3pane) {
      root.addEventListener("click", expandThread);
    }
    const unload = () => {
      observer.disconnect();
      this.documents.delete(doc);
    };
    win.addEventListener("unload", unload, { once: true });
    this.documents.set(doc, () => {
      win.removeEventListener("unload", unload);
      this.syncContextMenu(doc, false);
      this.watchMenus.get(doc)?.remove();
      this.watchMenus.delete(doc);
      this.storageRows.get(doc)?.remove();
      this.storageRows.delete(doc);
      this.paintBody(doc.getElementById("messagepane"), null);
      this.unreadRows.get(doc)?.remove();
      this.unreadRows.delete(doc);
      cancelReveal();
      root.removeEventListener("click", expandThread);
      for (const name of events) {
        win.removeEventListener(name, selectionChanged, true);
      }
      observer.disconnect();
      for (const el of doc.querySelectorAll("[data-om-initials]")) {
        this.clearAvatar(el);
      }
      for (const el of doc.querySelectorAll(".om-mailbox")) {
        el.remove();
      }
      for (const el of doc.querySelectorAll("[data-om-preview]")) {
        el.removeAttribute("data-om-preview");
      }
      if (is3pane) {
        this.syncRowHeight(doc, null);
        // Przywraca pełne napisy nadawców.
        doc.getElementById("threadTree").reset?.();
      }
    });
    schedule();
  }

  // Menu pod prawym przyciskiem w układzie jak w Outlooku.
  syncContextMenu(doc, enabled) {
    const existing = this.menus.get(doc);
    if (enabled && !existing) {
      const menu = this.menuScript.createContextMenu(doc, key =>
        this.extension.localeData.localizeMessage(key)
      );
      if (menu) {
        this.menus.set(doc, menu);
        doc.defaultView.addEventListener("unload", () => this.menus.delete(doc), { once: true });
      }
    } else if (!enabled && existing) {
      existing.remove();
      this.menus.delete(doc);
    }
  }

  syncUnreadRow(doc) {
    if (doc.documentURI !== "about:3pane" || this.unreadRows.has(doc)) {
      return;
    }
    const message = key => this.extension.localeData.localizeMessage(key);
    const row = this.unreadScript.unreadTools.attach(doc, message("unreadFolderName"), {
      label: message("unreadMailbox"),
      all: message("unreadAllMailboxes"),
    });
    if (row) {
      this.unreadRows.set(doc, row);
      doc.defaultView.addEventListener("unload", () => this.unreadRows.delete(doc), { once: true });
    }
  }

  // Jasne lub ciemne tło samej treści (edytor, podgląd maila), niezależnie
  // od reszty okna. settings === null przywraca domyślne.
  paintBody(browser, settings) {
    const context = browser?.browsingContext;
    if (!context) {
      return;
    }
    const scheme = settings?.bodyLight && settings.mode !== "light" ? "light" : "none";
    if (context.prefersColorSchemeOverride !== scheme) {
      context.prefersColorSchemeOverride = scheme;
    }
  }

  // Widget zajętości poczty pod drzewem folderów (można go wyłączyć).
  // Dymek, gdy skrzynka przekroczy 90% kwoty. Pierwsze sprawdzenie po starcie
  // dopiero po chwili, bo kwoty IMAP docierają z serwera z opóźnieniem.
  startStorageAlerts() {
    const timers = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
    const check = () => {
      try {
        if (!this.settings?.storageAlert) {
          return;
        }
        const message = key => this.extension.localeData.localizeMessage(key);
        const tools = this.storageScript.storageTools;
        for (const item of tools.due()) {
          const text = message("storageAlertText")
            .replace("{account}", item.name)
            .replace("{p}", String(Math.round(item.ratio * 100)))
            .replace("{free}", tools.format(item.free));
          this.watchScript.watchTools.alert(message("storageAlertTitle"), text, () => {
            const win = Services.wm.getMostRecentWindow("mail:3pane");
            if (win) {
              this.toolsScript.toolsTools.run("largest", win, message);
            }
          });
        }
      } catch (e) {
        console.error("ribbonbird storage alert:", e);
      }
    };
    this.alertTimers = timers;
    this.alertFirst = timers.setTimeout(check, 25000);
    this.alertEvery = timers.setInterval(check, 300000);
  }

  // Co 30 minut sprawdza w tle, czy dodatki mają aktualizacje; liczba trafia
  // na plakietkę przy przycisku. Pierwsze sprawdzenie po starcie z opóźnieniem.
  startUpdateChecks() {
    const timers = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
    const check = async () => {
      try {
        await this.updateScript.updateTools.check();
        this.ribbons.forEach(ribbon => ribbon.syncUpdates?.());
      } catch (e) {
        console.warn("ribbonbird update check:", e);
      }
    };
    this.updateTimers = timers;
    this.updateFirst = timers.setTimeout(check, 45000);
    this.updateEvery = timers.setInterval(check, 30 * 60 * 1000);
  }

  syncAlarm(win) {
    if (this.alarmWindows.has(win)) {
      return;
    }
    const added = this.alarmScript.alarmTools.attach(win, this.extension.localeData.localizeMessage("meetJoinShort"));
    if (added) {
      this.alarmWindows.set(win, added);
      win.addEventListener("unload", () => this.alarmWindows.delete(win), { once: true });
    }
  }

  syncStorage(doc) {
    if (doc.documentURI !== "about:3pane") {
      return;
    }
    const existing = this.storageRows.get(doc);
    if (!this.settings?.storageWidget) {
      existing?.remove();
      this.storageRows.delete(doc);
      return;
    }
    if (existing) {
      return;
    }
    const widget = this.storageScript.storageTools.attach(doc, key =>
      this.extension.localeData.localizeMessage(key)
    );
    if (widget) {
      this.storageRows.set(doc, widget);
      doc.defaultView.addEventListener("unload", () => this.storageRows.delete(doc), { once: true });
    }
  }

  syncWatchMenu(doc) {
    if (doc.documentURI !== "about:3pane" || this.watchMenus.has(doc)) {
      return;
    }
    const menu = this.watchScript.watchTools.attachMenu(
      doc, this.extension.localeData.localizeMessage("ctxWatch")
    );
    const marks = this.watchScript.watchTools.decorate(doc);
    if (menu) {
      this.watchMenus.set(doc, {
        remove() {
          menu.remove();
          marks?.remove();
        },
      });
      doc.defaultView.addEventListener("unload", () => this.watchMenus.delete(doc), { once: true });
    }
  }

  refresh(doc) {
    try {
      this.syncWatchMenu(doc);
      if (doc.documentURI === "about:message") {
        this.paintBody(doc.getElementById("messagepane"), this.settings);
      }
      this.syncUnreadRow(doc);
      this.syncStorage(doc);
      this.syncContextMenu(doc, !!this.settings?.contextMenu);
      if (doc.documentURI === "about:3pane") {
        this.decorateList(doc);
      } else {
        this.decorateHeader(doc);
      }
    } catch (e) {
      console.error("ribbonbird:", e);
    }
  }

  // W widoku nieprzeczytanych karta mówi, z której skrzynki jest wiadomość.
  setMailbox(doc, row, hdr) {
    const tools = this.unreadScript.unreadTools;
    let chip = row.querySelector(".om-mailbox");
    if (!hdr || !tools.isUnreadFolder(doc.defaultView.gFolder?.URI)) {
      chip?.remove();
      return;
    }
    const date = row.querySelector(".thread-card-row .date");
    if (!date) {
      return;
    }
    if (!chip) {
      chip = doc.createElementNS("http://www.w3.org/1999/xhtml", "span");
      chip.className = "om-mailbox";
      date.before(chip);
    }
    const box = tools.mailbox(hdr.folder);
    if (chip.textContent !== box.text) {
      chip.textContent = box.text;
    }
    chip.title = box.title;
    chip.style.setProperty("--om-mailbox-color", box.color);
  }

  decorateList(doc) {
    this.syncRowHeight(doc, this.settings);
    const view = doc.defaultView.gDBView;
    const rows = doc.querySelectorAll('#threadTree tr[is="thread-card"], #threadTree tr[is="thread-row"]');
    for (const row of rows) {
      const isCard = row.getAttribute("is") === "thread-card";
      const target = isCard
        ? row.querySelector(".card-container")
        : row.querySelector(
            ":is(.sendercol-column, .correspondentcol-column, .recipientcol-column):not([hidden])"
          );
      for (const old of row.querySelectorAll("[data-om-initials]")) {
        if (old !== target) {
          this.clearAvatar(old);
        }
      }
      let hdr = null;
      if (view && !row.dataset.properties?.split(" ").includes("dummy")) {
        try {
          hdr = view.getMsgHdrAt(row.index);
        } catch (e) {
          // Wiersz bez wiadomości (np. trwające ładowanie).
        }
      }
      const people = hdr ? this.peopleFor(hdr) : [];
      if (target) {
        if (this.settings?.avatars && people.length) {
          this.setAvatar(target, people[0]);
        } else {
          this.clearAvatar(target);
        }
      }
      if (!isCard) {
        continue;
      }
      this.setMailbox(doc, row, hdr);
      // Na karcie sama nazwa, bez adresu w nawiasach.
      const sender = row.querySelector(".sender");
      const names = people.map(person => person.name).join(", ");
      if (sender && names && sender.textContent !== names) {
        sender.textContent = names;
      }
      const subject = row.querySelector(".thread-card-subject-container");
      const preview = hdr && this.settings?.preview ? this.previewFor(doc, hdr) : "";
      if (preview) {
        subject?.setAttribute("data-om-preview", preview);
      } else {
        subject?.removeAttribute("data-om-preview");
      }
    }
  }

  // Nadawca, a w folderach wychodzących wszyscy odbiorcy.
  peopleFor(hdr) {
    const flags = Ci.nsMsgFolderFlags;
    const outgoing = hdr.folder?.isSpecialFolder(
      flags.SentMail | flags.Drafts | flags.Queue | flags.Templates,
      true
    );
    const raw = outgoing ? hdr.recipients : hdr.author;
    const list = this.MailServices.headerParser.parseEncodedHeader(raw || "");
    return list.slice(0, outgoing ? 5 : 1).map(a => this.describe(a.name, a.email));
  }

  // ---- podgląd treści -------------------------------------------------------

  previewFor(doc, hdr) {
    const text = hdr.getStringProperty("preview");
    if (text) {
      return text.startsWith("-----BEGIN PGP")
        ? ""
        : text.replace(/\s+/g, " ").trim().slice(0, 200);
    }
    const folder = hdr.folder;
    // Tylko wiadomości, które są już na dysku. Pobieranie początku treści
    // z serwera IMAP blokowało połączenia i spowalniało cały program.
    const onDisk =
      folder?.server.type === "none" || hdr.flags & Ci.nsMsgMessageFlags.Offline;
    if (!onDisk) {
      return "";
    }
    const id = `${folder?.URI}#${hdr.messageKey}`;
    if (folder && !this.previewTried.has(id)) {
      if (this.previewTried.size > 5000) {
        this.previewTried.clear();
      }
      this.previewTried.add(id);
      if (!this.previewQueue.size) {
        doc.defaultView.setTimeout(() => this.fetchPreviews(doc), 30);
      }
      if (!this.previewQueue.has(folder)) {
        this.previewQueue.set(folder, []);
      }
      this.previewQueue.get(folder).push(hdr.messageKey);
    }
    return "";
  }

  // Ten sam mechanizm, którego Thunderbird używa w powiadomieniach o poczcie:
  // nie oznacza wiadomości jako przeczytanej.
  fetchPreviews(doc) {
    const queue = [...this.previewQueue];
    this.previewQueue.clear();
    const done = () => {
      if (this.documents.has(doc)) {
        this.refresh(doc);
      }
    };
    for (const [folder, keys] of queue) {
      try {
        const isAsync = folder.fetchMsgPreviewText(keys, {
          OnStartRunningUrl() {},
          OnStopRunningUrl: done,
        });
        if (!isAsync) {
          done();
        }
      } catch (e) {
        console.warn("ribbonbird: no preview for", folder.URI, e);
      }
    }
  }

  // Lista jest wirtualna i sama liczy wysokość karty, więc poprawiamy wynik
  // o większą czcionkę i linię podglądu. settings === null przywraca oryginał.
  syncRowHeight(doc, settings) {
    const win = doc.defaultView;
    const pane = win.threadPane;
    const card = win.customElements.get("thread-card");
    if (!pane?.densityChange || !card) {
      return;
    }
    const scale = settings?.textScale || 1;
    const preview = settings?.preview ? 1 : 0;
    // Odstęp między kafelkami; w trybie kompaktowym mniejszy i z ciaśniejszymi
    // marginesami wewnątrz karty.
    const trim = settings?.compact ? 4 : 0;
    const gap = settings?.rounded ? (trim ? 4 : 6) : 0;
    const dense = settings?.dense ? 1 : 0;
    const key = `${scale}|${preview}|${gap}|${trim}|${dense}`;
    const patch = this.rowPatches.get(doc);
    if (key === (patch?.key ?? "1|0|0|0|0")) {
      return;
    }
    patch?.restore();
    this.rowPatches.delete(doc);
    if (key !== "1|0|0|0|0") {
      const original = pane.densityChange;
      const queues = this.rowQueues;
      // Przeliczenia idą jedno po drugim: nakładające się dodawałyby swoje
      // poprawki do jednej wysokości (po zmianie gęstości wiersze rosły).
      pane.densityChange = function () {
        const run = (queues.get(doc) || Promise.resolve()).then(async () => {
          await original.call(this);
          const size = parseFloat(win.getComputedStyle(doc.documentElement).fontSize);
          const rows = this.rowCount;
          if (dense) {
            // Jedna linia tekstu; podgląd stoi obok tematu, nie pod nim.
            card.ROW_HEIGHT = Math.ceil(2.4 * size * scale) + gap;
            return;
          }
          card.ROW_HEIGHT += gap - trim + Math.ceil(1.5 * size * ((rows + preview) * scale - rows));
        });
        queues.set(doc, run.catch(() => {}));
        return run;
      };
      this.rowPatches.set(doc, { key, restore: () => (pane.densityChange = original) });
      win.addEventListener("unload", () => this.rowPatches.delete(doc), { once: true });
    }
    pane.updateThreadItemSize();
  }

  describe(name, email) {
    const key = `${name}|${email}`;
    let person = this.people.get(key);
    if (!person) {
      let card = null;
      try {
        card = email ? this.MailServices.ab.cardForEmailAddress(email) : null;
      } catch (e) {
        // Brak dostępu do książki adresowej nie może psuć listy.
      }
      const label = (card?.displayName || name || email || "").normalize();
      // "Kowalski, Jan" -> "Jan Kowalski"
      const ordered = label.replace(/^([^,@]+),\s*(.+)$/, "$2 $1");
      const words = ordered
        .split("@")[0]
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
      const letters = words.length > 1 ? [words[0], words.at(-1)] : words.slice(0, 1);
      const colors = [
        "#c4314b", "#ca5010", "#986f0b", "#498205", "#038387", "#0078d4",
        "#4f6bed", "#8764b8", "#c239b3", "#e3008c", "#00758f", "#7a7574",
      ];
      let hash = 0;
      for (const ch of `${label}|${email}`.toLowerCase()) {
        hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
      }
      let photo = "";
      try {
        photo = card?.photoURL || "";
      } catch (e) {}
      person = {
        name: label,
        initials: letters.map(w => Array.from(w)[0]).join("").toUpperCase() || "?",
        color: colors[hash % colors.length],
        photo: photo.replace(/["\\\n]/g, encodeURIComponent),
      };
      if (this.people.size > 2000) {
        this.people.clear();
      }
      this.people.set(key, person);
    }
    return person;
  }

  setAvatar(el, person) {
    el.setAttribute("data-om-initials", person.photo ? "" : person.initials);
    el.style.setProperty("--om-av-color", person.color);
    el.style.setProperty("--om-av-photo", person.photo ? `url("${person.photo}")` : "none");
  }

  clearAvatar(el) {
    el.removeAttribute("data-om-initials");
    el.style.removeProperty("--om-av-color");
    el.style.removeProperty("--om-av-photo");
  }

  decorateHeader(doc) {
    // Nagłówek ma własny avatar Thunderbirda; dodajemy kolor i dwa inicjały.
    const from = doc.querySelector('#messageHeader .header-recipient[data-header-name="from"]');
    const avatar = from?.querySelector(".recipient-avatar");
    if (!avatar) {
      return;
    }
    const letter = avatar.querySelector("span");
    if (!letter || !from.emailAddress) {
      this.clearAvatar(avatar);
      return;
    }
    const person = this.describe(from.displayName, from.emailAddress);
    if (letter.textContent !== person.initials) {
      letter.textContent = person.initials;
    }
    this.setAvatar(avatar, person);
  }

  // ---- wyłączanie -------------------------------------------------------------

  onShutdown(isAppShutdown) {
    if (isAppShutdown || !this.started) {
      return;
    }
    for (const added of this.alarmWindows.values()) {
      added.remove();
    }
    this.alarmWindows.clear();
    this.watchScript.watchTools.stop();
    this.alertTimers?.clearTimeout(this.alertFirst);
    this.alertTimers?.clearInterval(this.alertEvery);
    this.updateTimers?.clearTimeout(this.updateFirst);
    this.updateTimers?.clearInterval(this.updateEvery);
    Services.obs.removeObserver(this.observer, "chrome-document-loaded");
    for (const cleanup of this.documents.values()) {
      cleanup();
    }
    this.documents.clear();
    for (const win of Services.wm.getEnumerator("msgcompose")) {
      this.paintBody(win.document.getElementById("messageEditor"), null);
    }
    for (const ribbon of this.composeRibbons.values()) {
      ribbon.remove();
    }
    this.composeRibbons.clear();
    for (const ribbon of this.messageRibbons.values()) {
      ribbon.remove();
    }
    this.messageRibbons.clear();
    for (const header of this.todayHeaders.values()) {
      header.remove();
    }
    this.todayHeaders.clear();
    for (const ribbon of this.ribbons.values()) {
      ribbon.remove();
    }
    this.ribbons.clear();
    for (const { query, onChange } of this.systemQueries.values()) {
      query.removeEventListener("change", onChange);
    }
    this.systemQueries.clear();
    this.unloadSheets();
    this.managedPrefs(null);
    this.resources.setSubstitution("ribbonbird", null);
    this.started = false;
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }
};
