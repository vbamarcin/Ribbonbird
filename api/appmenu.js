/* global PanelUI, PanelMultiView */
// Runs inside the main window (loadSubScript), where PanelUI is visible.
// Opens Thunderbird's application menu under the ribbon's File tab.
"use strict";

(async () => {
  const anchor = document.getElementById("om-file");
  PanelUI._ensureShortcutsShown();
  PanelUI._ensureEventListenersAdded();
  if (PanelUI.panel.state === "open") {
    PanelUI.hide();
    return;
  }
  await PanelUI.ensureReady();
  await PanelMultiView.openPopup(PanelUI.panel, anchor, {
    position: "bottomleft topleft",
  });
})().catch(console.error);
