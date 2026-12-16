"use strict";

// Full weekday and month names in the header of the Events pane. Thunderbird
// writes abbreviations there in TodayPane.setDay, so that method is wrapped.
// remove() restores it. Loaded by implementation.js (loadSubScript).

this.createTodayHeader = function (win, locale) {
  const pane = win.TodayPane;
  const doc = win.document;
  if (!pane?.setDay || !doc.getElementById("weekdayNameLabel")) {
    return null;
  }
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long" });
  const monthYear = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const capitalize = text => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

  const decorate = () => {
    const day = pane.start;
    if (!day) {
      return;
    }
    const date = new Date(day.year, day.month, day.day);
    doc.getElementById("weekdayNameLabel").setAttribute("value", capitalize(weekday.format(date)));
    doc.getElementById("monthNameContainer").value = monthYear.format(date);
  };

  const original = pane.setDay;
  pane.setDay = function (...args) {
    original.apply(this, args);
    decorate();
  };
  decorate();

  return {
    remove() {
      pane.setDay = original;
      if (pane.start) {
        pane.setDay(pane.start, true);
      }
    },
  };
};
