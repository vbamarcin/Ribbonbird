/* global */
"use strict";

// The ribbon of the message composition window. Every button runs the same
// command or function as Thunderbird's own menu. remove() restores the window.
// Loaded by implementation.js (loadSubScript).

// [icon, label key, action, color]. Action: a command name, { call, args } for
// a function of the compose window, or { popup } for one of its menus.
const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

// Zmienne we fragmentach tekstu: {date}, {time}, {subject}, {to}, {firstname},
// {me}, {email} (także po polsku: {data}, {godzina}, {temat}, {do}, {imie}, {ja}).
const VARIABLES = /\{(date|data|time|godzina|subject|temat|to|do|firstname|imie|imię|me|ja|email)\}/gi;

const TABS = [
  ["tabMessage", [
    ["grpSend", [["send", "btnSend", "cmd_sendButton", "blue"]]],
    ["grpClipboard", [
      ["paste", "btnPaste", "cmd_paste", "orange"],
      ["cut", "btnCut", "cmd_cut"],
      ["copy", "btnCopy", "cmd_copy"],
      ["undo", "lblUndo", "cmd_undo"],
    ]],
    ["grpNames", [
      ["book", "btnAddressBook", { call: "toAddressBook" }],
      ["vcard", "btnContacts", { call: "toggleContactsSidebar" }],
    ]],
    ["grpInclude", [
      ["attach", "btnAttach", "cmd_attachFile", "blue"],
      ["image", "btnImage", "cmd_image", "green"],
      ["link", "btnLink", "cmd_link"],
      ["video", "btnMeetLink", { meetLink: true }, "green"],
    ]],
    ["grpSnippets", [["snippet", "btnSnippets", { snippets: true }, "purple"]]],
    ["grpAi", [
      ["sparkle", "btnAiRewrite", { ai: "rewrite" }, "purple"],
      ["translate", "btnAiTranslate", { ai: "translate" }, "green"],
      ["signature", "btnAiWrite", { ai: "write" }, "blue"],
      ["tag", "btnAiSubject", { ai: "subject" }, "orange"],
    ]],
    ["grpView", [["sun", "btnLightBody", { toggle: "bodyLight" }, "orange"]]],
    ["grpOptions", [
      ["spell", "btnSpelling", "cmd_spelling", "green"],
      ["save", "btnSaveDraft", "cmd_saveAsDraft", "purple"],
    ]],
  ]],
  ["tabInsert", [
    ["grpInclude", [
      ["attach", "btnAttach", "cmd_attachFile", "blue"],
      ["vcard", "btnVcard", "cmd_attachVCard"],
    ]],
    ["grpContent", [
      ["image", "btnImage", "cmd_image", "green"],
      ["link", "btnLink", "cmd_link", "blue"],
      ["grid", "btnTable", "cmd_InsertTable"],
      ["hline", "btnLine", "cmd_hline"],
      ["emoji", "btnEmoji", "cmd_smiley", "orange"],
      ["chars", "btnSymbols", "cmd_insertChars"],
    ]],
  ]],
  ["tabOptions", [
    ["grpView", [["sun", "btnLightBody", { toggle: "bodyLight" }, "orange"]]],
    ["grpSend", [
      ["send", "btnSend", "cmd_sendButton", "blue"],
      ["later", "btnSendLater", "cmd_sendLater"],
    ]],
    ["grpSecurity", [
      ["lock", "btnEncrypt", { call: "toggleEncryptMessage" }, "green"],
      ["receipt", "btnReceipt", "cmd_toggleReturnReceipt"],
    ]],
    ["grpSave", [
      ["save", "btnSaveDraft", "cmd_saveAsDraft", "purple"],
      ["template", "btnSaveTemplate", "cmd_saveAsTemplate"],
    ]],
    ["grpFind", [["search", "btnFindReplace", "cmd_findReplace", "blue"]]],
    ["lblPrint", [["print", "lblPrint", "cmd_print"]]],
  ]],
];

// Toolbar buttons the ribbon already offers. Buttons of other add-ons stay.
const DUPLICATES = [
  "button-send", "button-encryption", "button-encryption-options", "button-signing",
  "button-address", "spellingButton", "button-save", "button-contacts", "button-attach",
  "button-print", "button-returnReceipt",
];

// Ikony w stylu wstążki dla rozpoznanych dodatków; nieznane zachowują własne.
const ADDON_ICONS = [
  [/(^|[^a-z])(ai|gpt)([^a-z]|$)|assistant|asystent|copilot/i, "sparkle", "purple"],
  [/templat|szablon|snippet|quicktext/i, "template", "blue"],
  [/translat|tłumacz/i, "translate", "green"],
  [/signature|podpis/i, "signature", "blue"],
  [/encrypt|szyfr|pgp/i, "lock", "green"],
];

this.createComposeRibbon = function (win, { t, getSettings, request, ai, openSettings, meet }) {
  const restyle = el => {
    const name = `${el.getAttribute("label")} ${el.id}`;
    const match = getSettings().icons && ADDON_ICONS.find(([pattern]) => pattern.test(name));
    if (match) {
      el.dataset.omIcon = match[1];
      el.dataset.color = match[2];
    } else {
      delete el.dataset.omIcon;
      delete el.dataset.color;
    }
  };
  const doc = win.document;
  const toolbox = doc.getElementById("compose-toolbox");
  if (!toolbox) {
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
    // The focus has to stay in the message, or commands have no target.
    el.addEventListener("mousedown", event => event.preventDefault());
    return el;
  };

  const controllerFor = command => {
    try {
      return win.getEnabledControllerForCommand(command);
    } catch {
      return null;
    }
  };
  const isEnabled = action => {
    if (typeof action !== "string") {
      return true;
    }
    if (controllerFor(action)) {
      return true;
    }
    const element = doc.getElementById(action);
    return !!element?.hasAttribute("oncommand") && !element.hasAttribute("disabled");
  };
  // Gotowe fragmenty tekstu (ustawiane w ustawieniach Ribbonbird).
  // Wstawia do tekstu bieżące wartości zmiennych z okna pisania.
  const expand = text => {
    if (!VARIABLES.test(text)) {
      VARIABLES.lastIndex = 0;
      return text;
    }
    VARIABLES.lastIndex = 0;
    const now = new Date();
    let first = null;
    try {
      // Odczyt adresatów z pól okna (adres wpisany przed chwilą).
      win.Recipients2CompFields?.(win.gMsgCompose.compFields);
      first = MailServices.headerParser.parseEncodedHeader(win.gMsgCompose.compFields.to || "")[0] || null;
    } catch (e) {
      first = null;
    }
    const full = first?.name || "";
    let given = full.includes(",") ? full.split(",")[1].trim().split(/\s+/)[0] : full.split(/\s+/)[0];
    if (!given && first?.email) {
      given = first.email.split("@")[0].split(/[._-]/)[0];
      given = given.charAt(0).toUpperCase() + given.slice(1);
    }
    const identity = win.gCurrentIdentity || win.gMsgCompose?.identity || win.getCurrentIdentity?.();
    const values = {
      date: now.toLocaleDateString(undefined, { dateStyle: "long" }),
      time: now.toLocaleTimeString(undefined, { timeStyle: "short" }),
      subject: win.document.getElementById("msgSubject")?.value || "",
      to: full || first?.email || "",
      firstname: given || "",
      me: identity?.fullName || "",
      email: identity?.email || "",
    };
    const alias = { data: "date", godzina: "time", temat: "subject", do: "to", imie: "firstname", "imię": "firstname", ja: "me" };
    return text.replace(VARIABLES, (all, name) => {
      const key = name.toLowerCase();
      return values[alias[key] || key];
    });
  };

  const insert = rawText => {
    const text = expand(rawText);
    const editor = win.GetCurrentEditor?.();
    if (!editor) {
      return;
    }
    if (win.gMsgCompose?.composeHTML) {
      const escaped = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\r?\n/g, "<br>");
      editor.QueryInterface(Ci.nsIHTMLEditor).insertHTML(escaped);
    } else {
      editor.insertText(text);
    }
    win.content?.focus?.();
  };
  const showSnippets = anchor => {
    doc.getElementById("om-snippets")?.remove();
    const popup = doc.createXULElement("menupopup");
    popup.id = "om-snippets";
    const list = getSettings().snippets || [];
    for (const snippet of list) {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("label", snippet.name || snippet.text.slice(0, 40));
      item.addEventListener("command", () => insert(snippet.text));
      popup.append(item);
    }
    if (!list.length) {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("label", t("snippetsNone"));
      item.setAttribute("disabled", "true");
      popup.append(item);
    }
    (doc.getElementById("mainPopupSet") || doc.documentElement).append(popup);
    popup.openPopup(anchor, { position: "after_start" });
  };
  const run = (action, event, anchor) => {
    if (typeof action === "string") {
      const controller = controllerFor(action);
      if (controller) {
        (controller.wrappedJSObject ?? controller).doCommand(action, event);
      } else {
        doc.getElementById(action)?.doCommand();
      }
    } else if (action.call) {
      win[action.call](...(action.args || []));
    } else if (action.snippets) {
      showSnippets(anchor);
    } else if (action.meetLink) {
      meet();
    } else if (action.ai) {
      ai.show(win, anchor, action.ai, t, getSettings(), openSettings);
    } else if (action.toggle) {
      request({ [action.toggle]: !getSettings()[action.toggle] });
    }
    schedule();
  };

  // The AI actions also sit in the right-click menu of the message body.
  // Built on each opening, so they follow the setting and the user's styles.
  const bodyMenu = doc.getElementById("msgComposeContext");
  let menuPlace = null;
  const clearAiItems = () => doc.querySelectorAll("[data-om-ai-item]").forEach(el => el.remove());
  const onBodyMenuShowing = event => {
    if (event.target !== bodyMenu) {
      return;
    }
    clearAiItems();
    if (!getSettings().aiEnabled) {
      return;
    }
    const editor = doc.getElementById("messageEditor");
    // The popup opens at the pointer, so its position is where the panel should go.
    const open = (kind, extra) => {
      const place = menuPlace && editor ? { x: menuPlace.x - editor.screenX, y: menuPlace.y - editor.screenY } : null;
      const settings = getSettings();
      ai.panel(win, editor || doc.documentElement, { kind, ...extra }, t, settings, openSettings, place);
    };
    const { languages, entries } = ai.rewriteMenu(getSettings(), t, task => open(task.kind, task));
    const list = [
      null,
      [t("btnAiRewrite"), [...entries.slice(2), null, [t("aiSettings"), openSettings]]],
      [t("btnAiTranslate"), languages],
      [t("btnAiWrite"), () => open("write")],
      [t("btnAiSubject"), () => open("subject")],
    ];
    const holder = doc.createXULElement("menupopup");
    ai.fillMenu(doc, holder, list);
    for (const item of [...holder.children]) {
      item.dataset.omAiItem = "1";
      bodyMenu.append(item);
    }
  };
  const onBodyMenuShown = event => {
    if (event.target === bodyMenu) {
      menuPlace = { x: bodyMenu.screenX, y: bodyMenu.screenY };
    }
  };
  bodyMenu?.addEventListener("popupshowing", onBodyMenuShowing);
  bodyMenu?.addEventListener("popupshown", onBodyMenuShown);

  const ribbon = html("div", "om-ribbon");
  ribbon.id = "om-ribbon";
  const tabs = html("div", "om-tabs");
  const panels = html("div", "om-panels");
  ribbon.append(tabs, panels);
  const items = [];

  const file = button("om-file", t("tabFile"));
  file.addEventListener("click", () =>
    doc.getElementById("menu_FilePopup")?.openPopup(file, { position: "after_start" })
  );
  tabs.append(file);

  const select = index => {
    [...tabs.querySelectorAll(".om-tab")].forEach((tab, i) =>
      tab.setAttribute("aria-selected", i === index)
    );
    [...panels.children].forEach((panel, i) => (panel.hidden = i !== index));
    update();
  };

  // Okno pisania bywa wąskie: gdy przyciski się nie mieszczą, zostają ikony.
  const fit = () => {
    const panel = [...panels.children].find(p => !p.hidden);
    if (!panel || !panel.clientWidth) {
      return;
    }
    ribbon.classList.remove("narrow");
    ribbon.classList.toggle("narrow", panel.scrollWidth > panel.clientWidth + 1);
  };

  let aiGroup = null;
  let pending = 0;
  const update = () => {
    pending = 0;
    // Grupa AI jest widoczna tylko po włączeniu w ustawieniach.
    if (aiGroup) {
      aiGroup.hidden = !getSettings().aiEnabled;
    }
    fit();
    for (const [el, action] of items) {
      if (action.toggle) {
        el.setAttribute("aria-pressed", !!getSettings()[action.toggle]);
      }
      if (el.offsetParent) {
        el.disabled = !isEnabled(action);
      }
    }
  };
  function schedule() {
    win.clearTimeout(pending);
    pending = win.setTimeout(update, 150);
  }

  TABS.forEach(([title, groups], index) => {
    const tab = button("om-tab", t(title));
    tab.addEventListener("click", () => {
      ribbon.classList.remove("collapsed");
      select(index);
    });
    tab.addEventListener("dblclick", () => ribbon.classList.add("collapsed"));
    tabs.append(tab);

    const panel = html("div", "om-panel");
    for (const [groupName, buttons] of groups) {
      const group = html("div", "om-group");
      const row = html("div", "om-buttons");
      for (const [icon, label, action, color] of buttons) {
        const el = button("om-button");
        el.title = action.meetLink ? t(label) + "\n" + t("tip_btnMeetLink") : action.snippets ? t(label) + "\n" + t("tip_composeSnippets") : action.ai ? t(label) + "\n" + t("tip_" + label) : t(label);
        el.dataset.action = typeof action === "string" ? action : action.call || action.toggle || (action.ai ? "ai-" + action.ai : action.meetLink ? "meet" : "snippets");
        if (color) {
          el.dataset.color = color;
        }
        const img = html("img", "om-icon");
        img.src = `resource://ribbonbird/icons/r-${icon}.svg`;
        img.alt = "";
        el.append(img, html("span", "om-label", t(label)));
        el.addEventListener("click", event => run(action, event, el));
        items.push([el, action]);
        row.append(el);
      }
      group.append(row, html("div", "om-group-name", t(groupName)));
      if (groupName === "grpAi") {
        aiGroup = group;
        group.hidden = !getSettings().aiEnabled;
      }
      panel.append(group);
    }
    panels.append(panel);
  });

  toolbox.after(ribbon);

  // Przyciski innych dodatków trafiają na wstążkę, jak wtyczki w Outlooku.
  // Przenoszone są te same elementy, więc ich menu i okienka działają.
  const addons = html("div", "om-group om-addons");
  const addonRow = html("div", "om-buttons");
  addons.append(addonRow, html("div", "om-group-name", t("grpAddons")));
  addons.hidden = true;
  panels.firstElementChild.append(addons);
  const source = doc.getElementById("composeToolbar2");
  const adopted = new Map(); // przycisk -> miejsce, z którego pochodzi
  const adopt = () => {
    for (const el of source?.querySelectorAll(':scope > toolbarbutton[id$="-composeAction-toolbarbutton"]') || []) {
      const placeholder = doc.createComment(el.id);
      el.before(placeholder);
      adopted.set(el, placeholder);
      addonRow.append(el);
    }
    addons.hidden = !addonRow.querySelector("toolbarbutton");
    // Nazwę Thunderbird wpisuje chwilę po dodaniu przycisku.
    for (const el of adopted.keys()) {
      restyle(el);
    }
    schedule();
  };
  const observer = new win.MutationObserver(adopt);
  if (source) {
    observer.observe(source, { childList: true });
    observer.observe(addonRow, {
      childList: true,
      subtree: true,
      attributeFilter: ["label"],
    });
  }
  adopt();
  select(0);

  const hidden = DUPLICATES.map(id => doc.getElementById(id)).filter(el => el && !el.hidden);
  for (const el of hidden) {
    el.hidden = true;
  }
  // The classic menu bar is shown with Alt, as in Outlook.
  const menubar = doc.getElementById("compose-toolbar-menubar2");
  const autohide = menubar?.getAttribute("autohide");
  menubar?.setAttribute("autohide", "true");

  const events = ["focus", "keyup", "mouseup", "commandupdate", "resize"];
  for (const name of events) {
    win.addEventListener(name, schedule, true);
  }
  schedule();

  return {
    update() {
      for (const el of adopted.keys()) {
        restyle(el);
      }
      schedule();
    },
    remove() {
      win.clearTimeout(pending);
      observer.disconnect();
      for (const [el, placeholder] of adopted) {
        delete el.dataset.omIcon;
        delete el.dataset.color;
        if (el.isConnected) {
          placeholder.replaceWith(el);
        }
      }
      for (const name of events) {
        win.removeEventListener(name, schedule, true);
      }
      for (const el of hidden) {
        el.hidden = false;
      }
      if (menubar) {
        if (autohide === null) {
          menubar.removeAttribute("autohide");
        } else {
          menubar.setAttribute("autohide", autohide);
        }
      }
      bodyMenu?.removeEventListener("popupshowing", onBodyMenuShowing);
      bodyMenu?.removeEventListener("popupshown", onBodyMenuShown);
      clearAiItems();
      doc.getElementById("om-snippets")?.remove();
      doc.getElementById("om-ai")?.remove();
      doc.getElementById("om-ai-menu")?.remove();
      ribbon.remove();
    },
  };
};
