"use strict";

// Reorders Thunderbird's message context menu to match Outlook: the main
// actions on top, one per row. Only existing items are moved, so their
// commands and show/hide logic keep working. remove() puts everything back.
// Loaded by implementation.js into an object (loadSubScript).

// null = separator. [id, message key for items that only had a tooltip]
const LAYOUT = [
  ["navContext-delete", "ctxDelete"],
  ["navContext-archive", "ctxArchive"],
  ["mailContext-moveMenu"],
  ["mailContext-copyMenu"],
  null,
  ["navContext-markRead", "ctxMarkRead"],
  ["navContext-markUnread", "ctxMarkUnread"],
  ["mailContext-tags"],
  ["mailContext-mark"],
  null,
  ["mailContext-reply"],
  ["mailContext-forwardRedirect"],
  ["mailContext-editAsNew"],
  null,
  ["navContext-markAsJunk", "ctxJunk"],
  ["navContext-markAsNotJunk", "ctxNotJunk"],
  null,
];

this.createContextMenu = function (doc, t) {
  const menu = doc.getElementById("mailContext");
  const before = doc.getElementById("mailContext-open");
  const group = doc.getElementById("mailContext-navigation");
  if (!menu || !before || !group) {
    return null;
  }

  const moved = []; // [element, placeholder, original label, original l10n id]
  const added = [];
  for (const entry of LAYOUT) {
    if (!entry) {
      const separator = doc.createXULElement("menuseparator");
      separator.className = "om-separator";
      menu.insertBefore(separator, before);
      added.push(separator);
      continue;
    }
    const [id, key] = entry;
    const item = doc.getElementById(id);
    if (!item) {
      continue;
    }
    const placeholder = doc.createComment(id);
    item.before(placeholder);
    const l10nId = key ? item.getAttribute("data-l10n-id") : null;
    moved.push([item, placeholder, item.getAttribute("label"), l10nId]);
    if (key) {
      // Fluent would strip the label again: these items only have a tooltip.
      item.removeAttribute("data-l10n-id");
      item.setAttribute("label", t(key));
    }
    menu.insertBefore(item, before);
  }
  menu.classList.add("om-context");

  return {
    remove() {
      for (const [item, placeholder, label, l10nId] of moved.reverse()) {
        if (l10nId) {
          item.setAttribute("data-l10n-id", l10nId);
        }
        if (label === null) {
          item.removeAttribute("label");
        } else {
          item.setAttribute("label", label);
        }
        placeholder.replaceWith(item);
      }
      for (const separator of added) {
        separator.remove();
      }
      menu.classList.remove("om-context");
    },
  };
};
