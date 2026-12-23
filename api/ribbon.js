/* global Services, ChromeUtils, Ci */
"use strict";

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

// Wstążka jak w klasycznym Outlooku. Każdy przycisk wywołuje polecenie
// Thunderbirda tą samą drogą co przyciski na jego pasku narzędzi.
// Ładowany przez implementation.js do obiektu (loadSubScript).

// Pozycja: [ikona, podpis, akcja, kolor]. Akcja: nazwa polecenia albo
// { popup } / { click } / { options }. Przedrostek "~" = mały przycisk.
const TABS = [
  ["tabHome", [
    ["grpNew", [
      ["new-mail", "btnNewMessage", "cmd_newMessage", "green"],
      ["new-event", "btnNewEvent", "calendar_new_event_command", "blue"],
    ]],
    ["lblDelete", [
      ["delete", "lblDelete", "cmd_delete"],
      ["archive", "btnArchive", "cmd_archive", "green"],
      ["junk", "btnJunk", "cmd_markAsJunk", "orange"],
    ]],
    ["grpRespond", [
      ["reply", "btnReply", "cmd_reply", "purple"],
      ["reply-all", "btnReplyAll", "cmd_replyall", "purple"],
      ["forward", "btnForward", "cmd_forward", "blue"],
    ]],
    ["grpMove", [
      ["move", "btnMoveTo", { popup: "toolbarMoveToPopup", command: "cmd_moveMessage" }, "blue"],
      ["quick", "btnQuickSteps", { quick: true }, "orange"],
    ]],
    ["grpTags", [
      ["read", "btnMarkRead", "cmd_markAsRead"],
      ["read-all", "btnMarkAllRead", "cmd_markAllRead"],
      ["tag", "btnTag", { popup: "toolbarTagPopup", command: "cmd_tag" }, "orange"],
      ["flag", "btnStar", "cmd_markAsFlagged", "red"],
    ]],
    ["grpFind", [
      ["book", "btnAddressBook", { click: "addressBookButton" }],
    ]],
    ["lblPrint", [["print", "lblPrint", "cmd_print"]]],
    ["lblUndo", [["undo", "lblUndo", "cmd_undo"]]],
  ]],
  ["tabSendReceive", [
    ["grpSendReceive", [
      ["sync", "btnAllAccounts", "cmd_getMsgsForAuthAccounts", "blue"],
      ["download", "btnThisAccount", "cmd_getNewMessages", "blue"],
      ["send", "btnSendUnsent", "cmd_sendUnsentMsgs", "green"],
      ["stop", "btnStop", "cmd_stop", "red"],
    ]],
  ]],
  ["tabFolder", [
    ["grpNewFolder", [["folder-new", "btnNewFolder", "cmd_newFolder", "green"]]],
    ["grpCleanUp", [
      ["read-all", "btnMarkAllRead", "cmd_markAllRead"],
      ["compact", "btnCompact", "cmd_compactFolder"],
      ["trash-empty", "btnEmptyTrash", "cmd_emptyTrash", "red"],
    ]],
    ["grpFind", [["search", "btnSearch", { call: "searchAllMessages" }, "blue"]]],
  ]],
  ["tabTools", [
    ["grpCleanup", [
      ["dedupe", "btnDedupe", { tool: "dupFolder" }, "orange"],
      ["dedupe-all", "btnDedupeAll", { tool: "dupAll" }, "orange"],
      ["largest", "btnLargest", { tool: "largest" }, "blue"],
      ["cleanup", "btnCleanup", { cleanup: true }, "green"],
    ]],
    ["grpExport", [
      ["export", "btnExportSelected", { menu: "selected" }, "blue"],
      ["export-folder", "btnExportFolder", { menu: "folder" }, "blue"],
    ]],
    ["grpPerf", [
      ["compact", "btnCompactAll", { perf: "compact" }, "green"],
      ["search", "btnIndexer", { perf: "indexer" }, "blue"],
      ["grid", "btnPerfSettings", { options: "perfSection" }, "purple"],
    ]],
    ["grpSnippets", [["snippet", "btnSnippets", { options: "snippetsSection" }, "purple"]]],
    ["grpMeet", [["video", "btnMeet", { meet: true }, "green"]]],
    ["grpNotify", [["bell", "btnWatch", { watch: true }, "orange"]]],
    ["grpAddons", [["update", "btnUpdates", { updates: true }, "green"]]],
  ]],
  ["tabView", [
    ["grpLayout", [
      ["columns", "btnColumns", "cmd_viewVerticalMailLayout"],
      ["rows", "btnClassic", "cmd_viewClassicMailLayout"],
    ]],
    ["grpList", [
      ["cards", "btnCards", "cmd_threadPaneViewCards"],
      ["table", "btnTable", "cmd_threadPaneViewTable"],
    ]],
    ["grpThreads", [
      ["threads", "btnThreaded", { command: "cmd_sort", value: "threaded" }, "blue"],
      ["expand", "btnExpandAll", "cmd_expandAllThreads"],
      ["collapse", "btnCollapseAll", "cmd_collapseAllThreads"],
    ]],
    ["grpFilter", [["filter", "btnQuickFilter", "cmd_toggleQuickFilterBar"]]],
    ["grpLook", [
      ["sun", "btnLightBody", { toggle: "bodyLight" }, "orange"],
      ["theme", "btnSettings", { options: true }, "purple"],
    ]],
  ]],
];

// Przyciski z dłuższym opisem w podpowiedzi (klucz tip_<etykieta> w tłumaczeniach).
const TIPPED = new Set(["btnMeet", "btnDedupe", "btnDedupeAll", "btnLargest", "btnCleanup", "btnExportSelected", "btnExportFolder", "btnSnippets", "btnWatch", "btnUpdates", "btnQuickSteps", "btnLightBody", "btnCompact", "btnCompactAll", "btnIndexer", "btnPerfSettings"]);

this.createRibbon = function (win, { openOptions, openAppMenu, t, getSettings, request, unread, updates, watch, tools, meet, perf }) {
  const doc = win.document;
  const body = doc.getElementById("tabmail-container");
  const tip = (title, key) => (title ? title + "\n" : "") + t("tip_" + key);
  const tabmail = doc.getElementById("tabmail");
  if (!body || !tabmail) {
    return null;
  }
  const html = (tag, className, text) => {
    const el = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    el.className = className || "";
    if (text) {
      el.textContent = text;
    }
    return el;
  };
  const button = (className, label) => {
    const el = html("button", className, label);
    el.type = "button";
    // Fokus zostaje w liście lub treści, inaczej polecenia nie mają celu.
    el.addEventListener("mousedown", event => event.preventDefault());
    return el;
  };

  const ribbon = html("div", "om-ribbon");
  ribbon.id = "om-ribbon";
  const tabs = html("div", "om-tabs");
  const panels = html("div", "om-panels");
  ribbon.append(tabs, panels);
  const items = []; // [przycisk, akcja]

  const controllerFor = command => {
    try {
      return win.getEnabledControllerForCommand(command);
    } catch {
      return null;
    }
  };
  const isEnabled = action => {
    if (typeof action === "string") {
      if (controllerFor(action)) {
        return true;
      }
      const element = doc.getElementById(action);
      return !!element?.hasAttribute("oncommand") && !element.hasAttribute("disabled");
    }
    return action.command ? !!controllerFor(action.command) : true;
  };
  const run = (action, anchor, event) => {
    if (typeof action === "string") {
      const controller = controllerFor(action);
      if (controller) {
        (controller.wrappedJSObject ?? controller).doCommand(action, event);
      } else {
        doc.getElementById(action)?.doCommand();
      }
    } else if (action.value) {
      const controller = controllerFor(action.command);
      (controller?.wrappedJSObject ?? controller)?.doCommand(action.command, {
        target: { value: action.value },
      });
    } else if (action.call) {
      win[action.call]();
    } else if (action.popup) {
      doc.getElementById(action.popup)?.openPopup(anchor, {
        position: "after_start",
        triggerEvent: event,
      });
    } else if (action.click) {
      doc.getElementById(action.click)?.click();
    } else if (action.meet) {
      meet();
    } else if (action.watch) {
      showWatch(anchor);
    } else if (action.quick) {
      tools.showQuickMenu(win, anchor, t, getSettings().quickSteps || [], () => openOptions(win, "quickSection"), (name, text) =>
        watch.alert(name, text)
      );
    } else if (action.cleanup) {
      tools.showCleanupMenu(win, anchor, t);
    } else if (action.menu) {
      tools.showFormatMenu(win, anchor, t, action.menu);
    } else if (action.perf) {
      if (action.perf === "compact") {
        perf.compact();
        watch.alert(t("grpPerf"), t("perfCompactStarted"));
      } else {
        const on = perf.toggleIndexer();
        watch.alert(t("btnIndexer"), t(on ? "perfIndexerOn" : "perfIndexerOff"));
      }
    } else if (action.tool) {
      tools.run(action.tool, win, t);
    } else if (action.updates) {
      showUpdates(anchor);
    } else if (action.toggle) {
      request({ [action.toggle]: !getSettings()[action.toggle] });
    } else if (action.options) {
      openOptions(win, action.options === true ? "" : action.options);
    }
    schedule();
  };

  // Gdy wstążka się nie mieści, kolejne grupy od prawej zostają z samymi
  // ikonami (nazwy są w podpowiedziach), jak w Outlooku.
  let fitted = "";
  const fit = () => {
    const panel = [...panels.children].find(p => !p.hidden);
    const key = panel && `${[...panels.children].indexOf(panel)}:${panel.clientWidth}`;
    if (!panel?.clientWidth || key === fitted) {
      return;
    }
    fitted = key;
    const groups = [...panel.children];
    for (const group of groups) {
      group.classList.remove("om-icons");
    }
    for (let i = groups.length - 1; i >= 0 && panel.scrollWidth > panel.clientWidth + 1; i--) {
      groups[i].classList.add("om-icons");
    }
  };

  let pending = 0;
  const update = () => {
    pending = 0;
    syncUnread();
    const mode = tabmail.currentTabInfo?.mode.name;
    ribbon.hidden = mode !== "mail3PaneTab" && mode !== "mailMessageTab";
    if (ribbon.hidden || ribbon.classList.contains("collapsed")) {
      return;
    }
    fit();
    for (const [el, action] of items) {
      if (action.toggle) {
        el.setAttribute("aria-pressed", !!getSettings()[action.toggle]);
      }
      if (action.perf === "indexer") {
        el.setAttribute("aria-pressed", perf.indexer());
      }
      if (el.offsetParent) {
        el.disabled = !isEnabled(action);
      }
    }
  };
  // Zmiany zaznaczenia przychodzą seriami, więc łączymy je w jedno odświeżenie.
  function schedule() {
    win.clearTimeout(pending);
    pending = win.setTimeout(update, 120);
  }

  const COLLAPSED = "extensions.ribbonbird.ribbonCollapsed";
  const select = index => {
    [...tabs.querySelectorAll(".om-tab")].forEach((t, i) =>
      t.setAttribute("aria-selected", i === index)
    );
    [...panels.children].forEach((p, i) => (p.hidden = i !== index));
    update();
  };
  const setCollapsed = collapsed => {
    ribbon.classList.toggle("collapsed", collapsed);
    Services.prefs.setBoolPref(COLLAPSED, collapsed);
    update();
  };

  const file = button("om-file", t("tabFile"));
  file.id = "om-file";
  file.addEventListener("click", () => openAppMenu(win));
  tabs.append(file);

  let updateBadge = null;
  TABS.forEach(([title, groups], index) => {
    const tab = button("om-tab", t(title));
    tab.addEventListener("click", () => {
      setCollapsed(false);
      select(index);
    });
    // Jak w Outlooku: dwuklik w zakładkę zwija wstążkę.
    tab.addEventListener("dblclick", () => setCollapsed(true));
    tabs.append(tab);

    const panel = html("div", "om-panel");
    for (const [groupName, buttons] of groups) {
      const group = html("div", "om-group");
      const row = html("div", "om-buttons");
      for (const [icon, label, action, color] of buttons) {
        const el = button("om-button");
        el.title = TIPPED.has(label) ? tip(t(label), label) : t(label);
        el.dataset.action =
          typeof action === "string"
            ? action
            : action.popup || action.click || action.call || action.value || action.toggle || action.tool || (action.menu ? "export-" + action.menu : "") || (action.quick ? "quick" : action.cleanup ? "cleanup" : "") || (action.updates ? "updates" : action.watch ? "watch" : action.meet ? "meet" : action.perf ? "perf-" + action.perf : "options");
        if (color) {
          el.dataset.color = color;
        }
        const img = html("img", "om-icon");
        img.src = `resource://ribbonbird/icons/r-${icon}.svg`;
        img.alt = "";
        el.append(img, html("span", "om-label", t(label)));
        if (action.updates) {
          updateBadge = html("span", "om-update-badge");
          updateBadge.hidden = true;
          el.append(updateBadge);
        }
        el.addEventListener("click", event => run(action, el, event));
        items.push([el, action]);
        row.append(el);
      }
      group.append(row, html("div", "om-group-name", t(groupName)));
      panel.append(group);
    }
    panels.append(panel);
  });

  // Wszystkie nieprzeczytane ze wszystkich kont, w osobnej karcie.
  const unreadTab = button("om-unread", t("tabUnread"));
  const unreadCount = html("span", "om-unread-count");
  unreadTab.append(unreadCount);
  unreadTab.addEventListener("click", () => unread.open(win));
  tabs.append(unreadTab);
  const syncUnread = () => {
    const count = unread.count();
    unreadCount.textContent = count > 999 ? "999+" : count;
    unreadCount.hidden = !count;
  };

  // Szybkie przełączniki wyglądu po prawej stronie zakładek.
  const icon = name => {
    const img = html("img", "om-icon");
    img.src = `resource://ribbonbird/icons/r-${name}.svg`;
    img.alt = "";
    return img;
  };
  const quick = html("div", "om-quick");
  const mode = button("om-quick-button");
  mode.id = "om-mode";
  // Automatycznie, jasny, ciemny, od nowa.
  mode.addEventListener("click", () => {
    const order = ["auto", "light", "dark"];
    const settings = getSettings();
    const step = from => order[(order.indexOf(from) + 1) % order.length];
    let next = step(settings.modeSetting);
    // "Auto" wygląda jak system; gdy wygląd byłby ten sam co teraz, pierwsze
    // kliknięcie wydawałoby się martwe, więc przeskakujemy do następnego.
    const systemLook = win.matchMedia("(-moz-system-dark-theme)").matches ? "dark" : "light";
    if (next === "auto" && systemLook === settings.mode) {
      next = step(next);
    }
    request({ mode: next });
  });
  // Gęstość listy: wygodna, kompaktowa, jeden wiersz.
  const density = button("om-quick-button");
  density.id = "om-density";
  density.addEventListener("click", () => {
    const order = ["comfortable", "compact", "dense"];
    request({ density: order[(order.indexOf(getSettings().density) + 1) % order.length] });
  });
  const palette = button("om-quick-button");
  palette.id = "om-palette";
  palette.title = t("secAccent");
  palette.append(icon("theme"));

  const panel = doc.createXULElement("panel");
  panel.id = "om-colors";
  panel.setAttribute("type", "arrow");
  const swatches = html("div", "om-swatches");
  for (const [id, color] of Object.entries(getSettings().accents)) {
    const swatch = button("om-swatch");
    swatch.dataset.color = color;
    swatch.title = t(`color_${id}`);
    swatch.style.setProperty("--swatch", color);
    swatch.addEventListener("click", () => {
      request({ accent: color });
      panel.hidePopup();
    });
    swatches.append(swatch);
  }
  const more = button("om-more", t("moreSettings"));
  more.addEventListener("click", () => {
    panel.hidePopup();
    openOptions(win);
  });
  panel.append(swatches, more);
  (doc.getElementById("mainPopupSet") || doc.documentElement).append(panel);
  palette.addEventListener("click", () => panel.openPopup(palette, { position: "after_end" }));
  quick.append(density, mode, palette);
  tabs.append(quick);

  // Obserwowane foldery: wybór w okienku pod przyciskiem.
  const watchPanel = doc.createXULElement("panel");
  watchPanel.id = "om-watch";
  watchPanel.setAttribute("type", "arrow");
  const watchBox = html("div", "om-watch-box");
  const watchList = html("div", "om-watch-list");
  const check = (className, label, checked, onChange) => {
    const row = html("label", className);
    const input = html("input", "");
    input.type = "checkbox";
    input.checked = checked;
    input.addEventListener("change", () => onChange(input.checked));
    row.append(input, html("span", "", label));
    return row;
  };
  const test = button("om-more", t("notifyTest"));
  test.addEventListener("click", () => watch.test());
  const search = html("input", "om-watch-search");
  search.type = "search";
  search.placeholder = t("watchSearch");
  search.setAttribute("aria-label", t("watchSearch"));

  // Na raz widać foldery jednego konta: kilka kont na jednej liście się zlewa.
  const account = doc.createXULElement("menulist");
  account.id = "om-watch-accounts";
  account.setAttribute("aria-label", t("watchAccount"));
  account.append(doc.createXULElement("menupopup"));
  let accounts = [];
  let current = "";
  const accountLabel = group => {
    const count = group.rows.filter(row => row.watched).length;
    return count ? `${group.name}  (✓ ${count})` : group.name;
  };

  // Drzewo jest domyślnie zwinięte: folderów bywają setki.
  let rows = [];
  const open = new Set();
  const fillList = () => {
    const query = search.value.trim().toLocaleLowerCase();
    // Przy szukaniu pokazujemy trafienia razem z folderami nadrzędnymi,
    // bez szukania tylko gałęzie rozwinięte przez użytkownika.
    const visible = new Set();
    const path = [];
    for (const row of rows) {
      path.length = row.depth;
      if (query) {
        if (row.name.toLocaleLowerCase().includes(query)) {
          visible.add(row);
          path.forEach(parent => visible.add(parent));
        }
      } else if (path.every(parent => open.has(parent.uri))) {
        visible.add(row);
      }
      path.push(row);
    }
    watchList.replaceChildren(
      ...rows.filter(row => visible.has(row)).map(row => {
        const line = html("div", "om-watch-line");
        line.style.paddingInlineStart = `${row.depth * 16}px`;
        const expanded = !!query || open.has(row.uri);
        const twisty = button("om-watch-twisty", row.children ? (expanded ? "⌄" : "›") : "");
        twisty.disabled = !row.children || !!query;
        twisty.setAttribute("aria-label", row.name);
        twisty.addEventListener("click", () => {
          if (!open.delete(row.uri)) {
            open.add(row.uri);
          }
          fillList();
        });
        const box = check("om-watch-row", row.name, row.watched, on => {
          row.watched = on;
          watch.set(row.uri, on);
          const group = accounts[account.selectedIndex];
          account.selectedItem.setAttribute("label", accountLabel(group));
          account.setAttribute("label", accountLabel(group));
        });
        box.title = row.name;
        line.append(twisty, box);
        return line;
      })
    );
  };
  search.addEventListener("input", fillList);

  const showAccount = index => {
    const group = accounts[index];
    current = group?.name || "";
    rows = group?.rows || [];
    search.value = "";
    // Zaznaczone foldery mają być widoczne od razu.
    open.clear();
    const path = [];
    for (const row of rows) {
      path.length = row.depth;
      if (row.watched) {
        path.forEach(parent => open.add(parent.uri));
      }
      path.push(row);
    }
    fillList();
    watchList.scrollTop = 0;
  };
  account.addEventListener("command", () => showAccount(account.selectedIndex));

  const showWatch = anchor => {
    accounts = [];
    for (const row of watch.tree()) {
      if (row.account) {
        accounts.push({ name: row.account, local: row.local, rows: [] });
      } else {
        accounts.at(-1).rows.push(row);
      }
    }
    // Ostatnio oglądane, potem z zaznaczonymi folderami, potem pocztowe.
    const index = [
      accounts.findIndex(group => group.name === current),
      accounts.findIndex(group => group.rows.some(row => row.watched)),
      accounts.findIndex(group => !group.local),
      0,
    ].find(i => i >= 0);
    account.menupopup.replaceChildren(
      ...accounts.map(group => {
        const item = doc.createXULElement("menuitem");
        item.setAttribute("label", accountLabel(group));
        return item;
      })
    );
    watchBox.replaceChildren(
      html("p", "om-watch-title", t("watchTitle")),
      account,
      search,
      watchList,
      check("om-watch-option", t("watchSubfolders"), watch.subfolders, on => (watch.subfolders = on)),
      check("om-watch-option", t("watchSound"), watch.sound, on => (watch.sound = on)),
      test
    );
    account.selectedIndex = index;
    showAccount(index);
    watchPanel.openPopup(anchor, { position: "after_start" });
  };
  watchPanel.append(watchBox);
  (doc.getElementById("mainPopupSet") || doc.documentElement).append(watchPanel);

  // Aktualizacje wszystkich dodatków: lista w okienku pod przyciskiem.
  const updatePanel = doc.createXULElement("panel");
  updatePanel.id = "om-updates";
  updatePanel.setAttribute("type", "arrow");
  const box = html("div", "om-updates-box");
  const status = html("p", "om-updates-status");
  const list = html("ul", "om-updates-list");
  const install = button("om-updates-install", t("updateAll"));
  const manager = button("om-more", t("openManager"));
  box.append(status, list, install, manager);
  updatePanel.append(box);
  (doc.getElementById("mainPopupSet") || doc.documentElement).append(updatePanel);
  manager.addEventListener("click", () => {
    updatePanel.hidePopup();
    updates.openManager(win);
  });
  install.addEventListener("click", async () => {
    install.hidden = true;
    status.textContent = t("installing");
    list.replaceChildren();
    const needConsent = await updates.installAll();
    status.textContent = needConsent.length ? t("needConsent") : t("updatesDone");
    list.replaceChildren(...needConsent.map(name => html("li", "", name)));
  });
  let checking = false;
  const showUpdates = async anchor => {
    updatePanel.openPopup(anchor, { position: "after_start" });
    if (checking) {
      return;
    }
    checking = true;
    install.hidden = true;
    list.replaceChildren();
    status.textContent = t("checking");
    const result = await updates.check();
    checking = false;
    if (result.list.length) {
      status.textContent = t("updatesFound");
      list.replaceChildren(
        ...result.list.map(item => html("li", "", `${item.name} → ${item.version}`))
      );
      install.hidden = false;
    } else {
      status.textContent = t(result.failed ? "updateFailed" : "allUpToDate");
    }
  };

  // Plakietka z liczbą dostępnych aktualizacji dodatków.
  const syncUpdates = () => {
    if (!updateBadge) {
      return;
    }
    const count = updates.count();
    updateBadge.textContent = count > 99 ? "99+" : count;
    updateBadge.hidden = !count;
    const button = updateBadge.parentElement;
    button.title = tip(count ? `${t("btnUpdates")}: ${count}` : t("btnUpdates"), "btnUpdates");
  };
  syncUpdates();

  // Ikona i zaznaczony kolor zależą od bieżących ustawień.
  const syncQuick = () => {
    const settings = getSettings();
    const chosen = settings.modeSetting || settings.mode;
    mode.replaceChildren(icon({ auto: "auto", light: "sun", dark: "moon" }[chosen]));
    mode.title = tip(`${t("secMode")}: ${t(`mode_${chosen}`)}`, "tipMode");
    mode.setAttribute("aria-label", mode.title);
    density.replaceChildren(icon(`density-${settings.density}`));
    density.title = tip(`${t("density")}: ${t(`density_${settings.density}`)}`, "tipDensity");
    density.setAttribute("aria-label", density.title);
    palette.title = tip(t("secAccent"), "tipAccent");
    palette.setAttribute("aria-label", palette.title);
    for (const swatch of swatches.children) {
      swatch.setAttribute("aria-checked", swatch.dataset.color === settings.chosenAccent);
    }
  };
  syncQuick();

  body.parentNode.insertBefore(ribbon, body);
  ribbon.classList.toggle("collapsed", Services.prefs.getBoolPref(COLLAPSED, false));
  select(0);

  // Licznik ma się zmieniać także wtedy, gdy poczta przychodzi sama.
  const folderListener = { onFolderIntPropertyChanged: () => schedule() };
  MailServices.mailSession.AddFolderListener(folderListener, Ci.nsIFolderListener.intPropertyChanged);
  const container = tabmail.tabContainer;
  container.addEventListener("select", schedule);
  win.addEventListener("commandstate", schedule);
  win.addEventListener("focus", schedule, true);
  win.addEventListener("click", schedule);
  win.addEventListener("keyup", schedule);
  win.addEventListener("resize", schedule);
  schedule();

  return {
    syncUpdates,
    update() {
      syncQuick();
      schedule();
    },
    remove() {
      panel.remove();
      updatePanel.remove();
      watchPanel.remove();
      MailServices.mailSession.RemoveFolderListener(folderListener);
      win.clearTimeout(pending);
      container.removeEventListener("select", schedule);
      win.removeEventListener("commandstate", schedule);
      win.removeEventListener("focus", schedule, true);
      win.removeEventListener("click", schedule);
      win.removeEventListener("keyup", schedule);
      win.removeEventListener("resize", schedule);
      ribbon.remove();
    },
  };
};
