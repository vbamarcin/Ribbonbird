/* global ChromeUtils, MailServices, Ci */
"use strict";

// Video meetings through Jitsi Meet: a random room link, put into a new calendar
// event (Thunderbird then sends the invitation) or into a message. Nothing is
// sent to the server until somebody opens the link.
// Loaded by implementation.js (loadSubScript).

const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
const ROOM_CHARS = "abcdefghijkmnpqrstuvwxyz23456789";

this.meetTools = {
  // A room nobody can guess: 16 random characters in groups of four.
  link(win, server) {
    const bytes = win.crypto.getRandomValues(new win.Uint8Array(16));
    const chars = Array.from(bytes, byte => ROOM_CHARS[byte % ROOM_CHARS.length]).join("");
    return server + "Meet-" + chars.match(/.{4}/g).join("-");
  },

  // Calendars an event can be added to; the one selected in Thunderbird first.
  calendars(win) {
    const { cal } = ChromeUtils.importESModule("resource:///modules/calendar/calUtils.sys.mjs");
    const writable = cal.manager
      .getCalendars()
      .filter(c => cal.acl.isCalendarWritable(c) && cal.acl.userCanAddItemsToCalendar(c));
    const selected = win.getSelectedCalendar?.()?.id;
    return writable.sort((a, b) => (b.id === selected) - (a.id === selected));
  },

  // The form before the event, as in Teams: title, date, time, length, people.
  // "overlay" comes from the Tools tab module (the same window as its lists).
  // inMail: the form of the compose window, which puts the details into the text.
  form(win, server, t, { doc, html, overlay, box }, inMail = false) {
    const pad = n => String(n).padStart(2, "0");
    // The next full half hour.
    const next = new Date(Math.ceil((Date.now() + 60000) / 1800000) * 1800000);
    const close = () => overlay.remove();
    const field = (label, input) => {
      const wrap = html("label", "om-mt-field");
      wrap.append(html("span", "", label), input);
      return wrap;
    };
    const input = (type, value) => {
      const el = html("input");
      el.type = type;
      el.value = value;
      return el;
    };
    const select = (options, value) => {
      const el = html("select");
      for (const [id, label] of options) {
        const option = html("option", "", label);
        option.value = id;
        el.append(option);
      }
      el.value = value;
      return el;
    };
    const style = html("style");
    style.textContent = `
      .om-meet { width: min(520px, 94vw) !important; }
      .om-meet .om-review-body { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; padding-block: 6px 14px; }
      .om-mt-field { display: grid; gap: 4px; }
      .om-mt-wide { grid-column: 1 / -1; }
      .om-meet input, .om-meet select, .om-meet textarea { box-sizing: border-box; width: 100%; padding: 6px 8px; border-radius: 6px;
        border: 1px solid color-mix(in srgb, CanvasText 30%, transparent); background: Canvas; color: CanvasText; font: inherit; }
      .om-mt-status { margin: 0; color: #e5626a; }`;
    const title = input("text", t("meetTitle"));
    const date = input("date", `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`);
    const times = [];
    for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
      const value = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
      times.push([value, value]);
    }
    const time = select(times, `${pad(next.getHours())}:${pad(next.getMinutes())}`);
    const length = select([15, 30, 45, 60, 90, 120].map(n => [String(n), `${n} min`]), "30");
    const list = inMail ? [] : this.calendars(win);
    const calendar = select(list.map(c => [c.id, c.name]), list[0]?.id || "");
    const people = html("textarea");
    people.rows = 2;
    people.placeholder = t("meetPeopleHint");
    const notes = html("textarea");
    notes.rows = 3;
    const wide = el => {
      el.classList.add("om-mt-wide");
      return el;
    };
    const status = wide(html("p", "om-mt-status"));
    const head = html("div", "om-review-head");
    head.append(html("h2", "", t("btnMeet")), html("p", "", t(inMail ? "meetInsertHint" : "meetFormHint")));
    const body = html("div", "om-review-body");
    body.append(
      wide(field(t("meetName"), title)),
      field(t("meetDate"), date),
      field(t("meetTime"), time),
      field(t("meetLength"), length),
      ...(list.length > 1 ? [wide(field(t("meetCalendar"), calendar))] : []),
      ...(inMail ? [] : [wide(field(t("meetPeople"), people))]),
      wide(field(t("meetNotes"), notes)),
      status
    );
    const foot = html("div", "om-review-foot");
    const cancel = html("button", "", t("meetCancel"));
    cancel.type = "button";
    cancel.addEventListener("click", close);
    const create = html("button", "om-rv-primary om-mt-create", t(inMail ? "meetInsert" : "meetCreate"));
    create.type = "button";
    create.addEventListener("click", () => {
      try {
        this[inMail ? "insert" : "newEvent"](win, server, t, {
          title: title.value.trim() || t("meetTitle"),
          date: date.value,
          time: time.value,
          length: Number(length.value),
          people: people.value,
          calendarId: calendar.value,
          notes: notes.value.trim(),
        });
        close();
      } catch (e) {
        console.error("ribbonbird meeting:", e);
        status.textContent = e.message === "date" ? t("meetBadDate") : e.message === "calendar" ? t("meetNoCalendar") : String(e.message || e);
      }
    });
    const spacer = html("span", "om-rv-spacer");
    foot.append(spacer, cancel, create);
    box.classList.add("om-meet");
    box.append(style, head, body, foot);
    overlay.addEventListener("keydown", event => event.key === "Escape" && close());
    title.select();
  },

  // When the meeting is, in words; throws when the date is missing.
  when(data) {
    const [year, month, day] = String(data.date).split("-").map(Number);
    const [hour, minute] = String(data.time).split(":").map(Number);
    if (!year || !month || !day) {
      throw new Error("date");
    }
    const start = new Date(year, month - 1, day, hour, minute);
    const end = new Date(start.getTime() + data.length * 60000);
    const clock = date => date.toLocaleTimeString(undefined, { timeStyle: "short" });
    return {
      year, month, day, hour, minute,
      day_: start.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
      hours: `${clock(start)}–${clock(end)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`,
    };
  },

  rows(t, data) {
    const when = this.when(data);
    return [[t("meetDate"), when.day_], [t("meetTime"), when.hours], [t("meetLength"), `${data.length} min`]];
  },

  plain(t, data, link) {
    return [
      data.title,
      this.rows(t, data).map(([name, value]) => `${name}: ${value}`).join("\n"),
      data.notes,
      `${t("meetBody")}\n${link}`,
    ].filter(Boolean).join("\n\n");
  },

  // Inline styles only, so the card looks the same for the recipient.
  card(t, data, link) {
    const escape = text => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const rows = this.rows(t, data)
      .map(([name, value]) => `<tr><td style="padding:2px 14px 2px 0;opacity:0.7">${escape(name)}</td><td style="padding:2px 0"><b>${escape(value)}</b></td></tr>`)
      .join("");
    const notes = data.notes ? `<div style="margin:10px 0 0">${escape(data.notes).replace(/\n/g, "<br>")}</div>` : "";
    return (
      `<div style="max-width:520px;margin:8px 0;padding:14px 18px;border:1px solid #9aa0a6;border-left:4px solid #2e7d32;border-radius:6px;font-family:'Segoe UI',Arial,sans-serif;font-size:14px">` +
      `<div style="font-size:17px;font-weight:bold;margin:0 0 8px">${escape(data.title)}</div>` +
      `<table style="border-collapse:collapse;font-size:14px">${rows}</table>` +
      notes +
      `<div style="margin:14px 0 8px"><a href="${escape(link)}" style="display:inline-block;padding:9px 18px;background:#2e7d32;color:#ffffff;text-decoration:none;border-radius:4px;font-weight:bold">${escape(t("meetJoin"))}</a></div>` +
      `<div style="font-size:12px"><a href="${escape(link)}">${escape(link)}</a></div>` +
      `</div><p><br></p>`
    );
  },

  // Opens Thunderbird's event window with everything filled in; saving it there
  // adds the meeting and sends the invitations.
  newEvent(win, server, t, data) {
    const { cal } = ChromeUtils.importESModule("resource:///modules/calendar/calUtils.sys.mjs");
    const CalEvent =
      win.CalEvent || ChromeUtils.importESModule("resource:///modules/CalEvent.sys.mjs").CalEvent;
    const { year, month, day, hour, minute } = this.when(data);
    const writable = this.calendars(win);
    const calendar = writable.find(c => c.id === data.calendarId) || writable[0];
    if (!calendar) {
      throw new Error("calendar");
    }
    const startDate = cal.createDateTime();
    startDate.resetTo(year, month - 1, day, hour, minute, 0, cal.dtz.defaultTimezone);
    const endDate = startDate.clone();
    endDate.minute += data.length;
    const { CalAttendee } = ChromeUtils.importESModule("resource:///modules/CalAttendee.sys.mjs");
    const attendees = MailServices.headerParser
      .parseEncodedHeader(String(data.people || "").replace(/[;\n]+/g, ","))
      .filter(person => person.email?.includes("@"))
      .map(person => {
        const attendee = new CalAttendee();
        attendee.id = "mailto:" + person.email;
        attendee.commonName = person.name || null;
        attendee.role = "REQ-PARTICIPANT";
        attendee.participationStatus = "NEEDS-ACTION";
        attendee.rsvp = "TRUE";
        return attendee;
      });

    const link = this.link(win, server);
    const event = new CalEvent();
    win.setDefaultItemValues(event, calendar, startDate, endDate, null, false, attendees);
    event.title = data.title;
    event.setProperty("LOCATION", link);
    event.descriptionText = this.plain(t, data, link);
    // The classic event window: Thunderbird's newer one ignores filled-in fields.
    const dialog = win.openDialog("chrome://calendar/content/calendar-event-dialog.xhtml", "_blank", "centerscreen,chrome,titlebar,toolbar,resizable", {
      calendarEvent: event,
      calendar,
      mode: "new",
      inTab: false,
      initialStartDateValue: startDate,
      onOk: (item, target, originalItem, listener, response = null) =>
        win.doTransaction("add", item, target, null, listener, response),
      onNewEvent: target => win.createEventWithDialog(target, null, null),
      onNewTodo: target => win.createTodoWithDialog(target),
    });
    // Big enough for the description; Thunderbird remembers a smaller size.
    dialog?.addEventListener(
      "load",
      () => dialog.setTimeout(() => dialog.resizeTo(820, Math.min(900, dialog.screen.availHeight - 40)), 400),
      { once: true }
    );
    return link;
  },

  insert(win, server, t, data) {
    const editor = win.GetCurrentEditor?.();
    if (!editor) {
      return "";
    }
    const link = this.link(win, server);
    if (win.gMsgCompose?.composeHTML) {
      editor.QueryInterface(Ci.nsIHTMLEditor).insertHTML(this.card(t, data, link));
    } else {
      editor.insertText(this.plain(t, data, link) + "\n\n");
    }
    // An empty subject gets the meeting's name and day.
    const subject = win.document.getElementById("msgSubject");
    if (subject && !subject.value.trim()) {
      subject.value = `${data.title} – ${this.when(data).day_}`;
      subject.dispatchEvent(new win.Event("input", { bubbles: true }));
      win.gContentChanged = true;
    }
    win.content?.focus?.();
    return link;
  },
};
