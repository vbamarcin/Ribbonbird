/* global ChromeUtils */
"use strict";

// The ribbon of the separate message window. Every button runs the same command
// as Thunderbird's own menu. remove() restores the window.
// Loaded by implementation.js (loadSubScript).

// [icon, label key, action, color]. Action: a command name, { popup, command }
// for a menu built below, or { toggle } for a setting.
const GROUPS = [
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
    ["move", "btnMoveTo", { popup: "move", command: "cmd_moveMessage" }, "blue"],
    ["copy", "btnCopyTo", { popup: "copy", command: "cmd_copyMessage" }],
  ]],
  ["grpTags", [
    ["read", "btnMarkUnread", "cmd_markAsUnread"],
    ["tag", "btnTag", { popup: "tag", command: "cmd_tag" }, "orange"],
    ["flag", "btnStar", "cmd_markAsFlagged", "red"],
  ]],
  ["grpNavigate", [
    ["previous", "btnPrevious", "cmd_previousMsg", "blue"],
    ["next", "btnNext", "cmd_nextMsg", "blue"],
  ]],
  ["lblPrint", [
    ["print", "lblPrint", "cmd_print"],
    ["save", "btnSaveAs", "cmd_saveAsFile", "purple"],
  ]],
  ["grpView", [["sun", "btnLightBody", { toggle: "bodyLight" }, "orange"]]],
];

// Toolbar buttons the ribbon replaces. Buttons of other add-ons stay.
const DUPLICATES = ["button-getmsg", "button-newmsg", "button-tag"];

this.createMessageRibbon = function (win, { t, getSettings, request }) {
  const doc = win.document;
  const toolbox = doc.getElementById("mail-toolbox");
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
      return action.command ? !!controllerFor(action.command) : true;
    }
    if (controllerFor(action)) {
      return true;
    }
    const element = doc.getElementById(action);
    return !!element?.hasAttribute("oncommand") && !element.hasAttribute("disabled");
  };
  // The menus of the menu bar cannot be opened from outside it, so the ribbon
  // has its own: the same folder list as the main window, and the tags.
  const popups = {};
  const folderPopup = command => {
    const popup = doc.createXULElement("menupopup", { is: "folder-menupopup" });
    popup.setAttribute("mode", "filing");
    popup.setAttribute("showFileHereLabel", "true");
    popup.setAttribute("showRecent", "true");
    popup.setAttribute("showFavorites", "true");
    popup.addEventListener("command", event => {
      event.stopPropagation();
      win.goDoCommand(command, event.target._folder);
    });
    return popup;
  };
  popups.move = folderPopup("cmd_moveMessage");
  popups.copy = folderPopup("cmd_copyMessage");
  popups.tag = doc.createXULElement("menupopup");
  popups.tag.addEventListener("popupshowing", () => {
    const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
    const message = doc.getElementById("messageBrowser").contentWindow.gMessage;
    if (!message) {
      return;
    }
    const current = new Set(message.getStringProperty("keywords").split(" "));
    const set = (keys, on) =>
      message.folder[on ? "addKeywordsToMessages" : "removeKeywordsFromMessages"]([message], keys);
    const items = MailServices.tags.getAllTags().map(tag => {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("type", "checkbox");
      item.setAttribute("label", tag.tag);
      if (current.has(tag.key)) {
        item.setAttribute("checked", "true");
      }
      item.style.color = tag.color;
      item.addEventListener("command", () => set(tag.key, !current.has(tag.key)));
      return item;
    });
    popups.tag.replaceChildren(...items);
  });
  for (const popup of Object.values(popups)) {
    popup.classList.add("om-popup");
    (doc.getElementById("mainPopupSet") || doc.documentElement).append(popup);
  }

  const run = (action, anchor, event) => {
    if (typeof action === "string") {
      const controller = controllerFor(action);
      if (controller) {
        (controller.wrappedJSObject ?? controller).doCommand(action, event);
      } else {
        doc.getElementById(action)?.doCommand();
      }
    } else if (action.popup) {
      popups[action.popup].openPopup(anchor, {
        position: "after_start",
        triggerEvent: event,
      });
    } else if (action.toggle) {
      request({ [action.toggle]: !getSettings()[action.toggle] });
    }
    schedule();
  };

  const ribbon = html("div", "om-ribbon");
  ribbon.id = "om-ribbon";
  const tabs = html("div", "om-tabs");
  const panels = html("div", "om-panels");
  const panel = html("div", "om-panel");
  ribbon.append(tabs, panels);
  panels.append(panel);
  const items = [];

  const file = button("om-file", t("tabFile"));
  file.addEventListener("click", () =>
    doc.getElementById("menu_FilePopup")?.openPopup(file, { position: "after_start" })
  );
  const tab = button("om-tab", t("tabMessage"));
  tab.setAttribute("aria-selected", "true");
  tab.addEventListener("click", () => {
    ribbon.classList.remove("collapsed");
    schedule();
  });
  tab.addEventListener("dblclick", () => ribbon.classList.add("collapsed"));
  tabs.append(file, tab);

  for (const [groupName, buttons] of GROUPS) {
    const group = html("div", "om-group");
    const row = html("div", "om-buttons");
    for (const [icon, label, action, color] of buttons) {
      const el = button("om-button");
      el.title = t(label);
      el.dataset.action = typeof action === "string" ? action : action.command || action.toggle;
      if (color) {
        el.dataset.color = color;
      }
      const img = html("img", "om-icon");
      img.src = `resource://ribbonbird/icons/r-${icon}.svg`;
      img.alt = "";
      el.append(img, html("span", "om-label", t(label)));
      el.addEventListener("click", event => run(action, el, event));
      items.push([el, action]);
      row.append(el);
    }
    group.append(row, html("div", "om-group-name", t(groupName)));
    panel.append(group);
  }
  toolbox.after(ribbon);

  // A narrow window keeps only the icons.
  const fit = () => {
    if (panel.clientWidth) {
      ribbon.classList.remove("narrow");
      ribbon.classList.toggle("narrow", panel.scrollWidth > panel.clientWidth + 1);
    }
  };
  let pending = 0;
  const update = () => {
    pending = 0;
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

  const hidden = DUPLICATES.map(id => doc.getElementById(id)).filter(el => el && !el.hidden);
  for (const el of hidden) {
    el.hidden = true;
  }
  // The classic menu bar is shown with Alt, as in Outlook.
  const menubar = doc.getElementById("toolbar-menubar");
  const autohide = menubar?.getAttribute("autohide");
  menubar?.setAttribute("autohide", "true");

  const events = ["focus", "keyup", "mouseup", "commandupdate", "resize", "MsgLoaded"];
  for (const name of events) {
    win.addEventListener(name, schedule, true);
  }
  schedule();

  return {
    update: schedule,
    remove() {
      win.clearTimeout(pending);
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
      for (const popup of Object.values(popups)) {
        popup.remove();
      }
      ribbon.remove();
    },
  };
};
