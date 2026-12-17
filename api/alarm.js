"use strict";

// The reminder window, closer to Outlook's: meetings with a link get a "Join"
// button next to Snooze and Dismiss. The look itself is in styles/event.css.
// Loaded by implementation.js (loadSubScript).

this.alarmTools = {
  attach(win, label) {
    const doc = win.document;
    const list = doc.getElementById("alarm-richlist");
    if (!list) {
      return null;
    }
    const decorate = () => {
      for (const item of list.querySelectorAll("richlistitem")) {
        // Thunderbird marks a web address found in the event's location.
        const url = item.querySelector(".alarm-location-description")?.getAttribute("link");
        const buttons = item.querySelector(".alarm-action-buttons");
        let join = item.querySelector(".om-join");
        if (!url || !/^https?:\/\//i.test(url) || !buttons) {
          join?.remove();
          continue;
        }
        if (!join) {
          join = doc.createXULElement("button");
          join.className = "om-join";
          join.setAttribute("label", label);
          join.addEventListener("command", () => win.launchBrowser(join.dataset.url));
          buttons.prepend(join);
        }
        join.dataset.url = url;
      }
    };
    const observer = new win.MutationObserver(decorate);
    observer.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["link"] });
    decorate();
    return {
      remove() {
        observer.disconnect();
        for (const join of list.querySelectorAll(".om-join")) {
          join.remove();
        }
      },
    };
  },
};
