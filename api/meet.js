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

  // The form before the event, laid out like Outlook's "New meeting": a command
  // bar with Send first, then one row per thing with an icon in front.
  // "overlay" comes from the Tools tab module (the same window as its lists).
  // inMail: the form of the compose window, which puts the details into the text.
  form(win, server, t, { html, overlay, box }, inMail = false, done = null) {
    const pad = n => String(n).padStart(2, "0");
    // The next full half hour.
    const next = new Date(Math.ceil((Date.now() + 60000) / 1800000) * 1800000);
    const close = () => overlay.remove();
    const input = (type, value, className, hint) => {
      const el = html("input", className);
      el.type = type;
      el.value = value;
      el.placeholder = hint || "";
      el.setAttribute("aria-label", hint || "");
      return el;
    };
    const select = (options, value, className, label) => {
      const el = html("select", className);
      for (const [id, text] of options) {
        const option = html("option", "", text);
        option.value = id;
        el.append(option);
      }
      el.value = value;
      el.setAttribute("aria-label", label);
      return el;
    };
    const mark = (icon, className) => {
      const el = html("span", className);
      el.style.setProperty("--om-mt-icon", `url("resource://ribbonbird/icons/r-${icon}.svg")`);
      return el;
    };
    const row = (icon, ...content) => {
      const el = html("div", "om-mt-row");
      const cell = html("div", "om-mt-cell");
      cell.append(...content);
      el.append(mark(icon, "om-mt-ico"), cell);
      return el;
    };

    const style = html("style");
    style.textContent = `
      .om-meet { width: min(760px, 95vw) !important; background: var(--om-base) !important; color: var(--om-text) !important;
        border-color: var(--om-strong) !important; font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; }
      .om-mt-top { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 16px; background: var(--om-deep); font-weight: 600; }
      .om-mt-top span { flex: 1; }
      .om-meet .om-mt-x { border: none; background: transparent; padding: 2px 10px; font-size: 1.3em; line-height: 1; }
      .om-mt-bar { display: flex; gap: 4px; margin: 8px 10px 4px; padding: 6px; border-radius: 8px; background: var(--om-raised);
        box-shadow: 0 1px 3px var(--om-shadow); }
      .om-meet .om-mt-bar button { display: flex; flex-direction: column; align-items: center; gap: 5px; min-width: 78px; padding: 7px 10px;
        border: none; border-radius: 6px; background: transparent; color: var(--om-text); }
      .om-meet .om-mt-bar button:hover { background: var(--om-hover); }
      .om-meet .om-mt-bar button.om-rv-primary { background: var(--om-accent); color: var(--om-accent-text); font-weight: 600; margin-inline-end: 10px; }
      .om-meet .om-mt-bar button:disabled { opacity: .5; }
      .om-mt-bico, .om-mt-ico { flex: none; background-color: currentColor; mask: var(--om-mt-icon) center / contain no-repeat; }
      .om-mt-bico { width: 22px; height: 22px; }
      .om-mt-ico { width: 20px; height: 20px; margin-top: 7px; opacity: .75; }
      .om-mt-body { overflow: auto; padding: 8px 22px 18px 18px; display: flex; flex-direction: column; gap: 4px; }
      .om-mt-row { display: flex; gap: 16px; align-items: flex-start; }
      .om-mt-cell { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 2px 0 6px;
        border-bottom: 1px solid var(--om-border); }
      .om-mt-row:last-of-type .om-mt-cell { border-bottom: none; }
      .om-meet input, .om-meet select, .om-meet textarea { box-sizing: border-box; padding: 6px 8px; border: 1px solid transparent;
        border-radius: 4px; background: transparent; color: var(--om-text); font: inherit; }
      .om-meet input:hover, .om-meet select:hover, .om-meet textarea:hover { border-color: var(--om-border); }
      .om-meet input:focus, .om-meet textarea:focus, .om-meet select:focus { border-color: var(--om-accent); outline: none; }
      .om-meet select option { background: var(--om-raised); color: var(--om-text); }
      .om-meet .om-mt-title, .om-meet .om-mt-people, .om-meet .om-mt-notes { flex: 1 1 100%; width: 100%; }
      .om-meet .om-mt-title { font-size: 21px; font-weight: 600; }
      .om-meet .om-mt-notes { min-height: 130px; resize: vertical; }
      .om-meet .om-mt-date, .om-meet .om-mt-time, .om-meet .om-mt-length, .om-meet .om-mt-calendar { border-color: var(--om-border); }
      .om-mt-end { opacity: .8; min-width: 6.5em; }
      .om-mt-chip { display: inline-flex; align-items: center; gap: 8px; margin: 2px 0; padding: 5px 12px; border-radius: 999px;
        background: color-mix(in srgb, var(--om-green) 18%, transparent); }
      .om-mt-chip .om-mt-bico { width: 16px; height: 16px; background-color: var(--om-green); }
      .om-mt-status { margin: 4px 22px 0 54px; color: var(--om-red); }
      .om-mt-status:empty { display: none; }`;

    const title = input("text", "", "om-mt-title", t("meetAddTitle"));
    const people = input("text", "", "om-mt-people", t("meetInvite"));
    const date = input("date", `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`, "om-mt-date", t("meetDate"));
    const times = [];
    for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
      const value = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
      times.push([value, value]);
    }
    const time = select(times, `${pad(next.getHours())}:${pad(next.getMinutes())}`, "om-mt-time", t("meetTime"));
    const length = select([15, 30, 45, 60, 90, 120].map(n => [String(n), `${n} min`]), "30", "om-mt-length", t("meetLength"));
    const end = html("span", "om-mt-end");
    const showEnd = () => {
      const [hour, minute] = time.value.split(":").map(Number);
      const total = hour * 60 + minute + Number(length.value);
      end.textContent = `→ ${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
    };
    time.addEventListener("change", showEnd);
    length.addEventListener("change", showEnd);
    showEnd();
    const list = inMail ? [] : this.calendars(win);
    const calendar = select(list.map(c => [c.id, c.name]), list[0]?.id || "", "om-mt-calendar", t("meetCalendar"));
    const notes = html("textarea", "om-mt-notes");
    notes.placeholder = t("meetDetails");
    notes.setAttribute("aria-label", t("meetDetails"));
    const chip = html("span", "om-mt-chip");
    chip.append(mark("video", "om-mt-bico"), html("span", "", `${t("meetChip")} · ${server.replace(/^https:\/\/|\/$/g, "")}`));

    const top = html("div", "om-mt-top");
    const x = html("button", "om-mt-x", "×");
    x.type = "button";
    x.title = t("meetCancel");
    x.addEventListener("click", close);
    top.append(html("span", "", t(inMail ? "btnMeet" : "meetNew")), x);

    const bar = html("div", "om-mt-bar");
    const command = (icon, text, className) => {
      const button = html("button", className);
      button.type = "button";
      button.append(mark(icon, "om-mt-bico"), html("span", "om-mt-label", text));
      bar.append(button);
      return button;
    };
    const create = command("send", t(inMail ? "meetInsert" : "meetSave"), "om-rv-primary om-mt-create");
    const more = inMail ? null : command("new-event", t("meetMore"), "om-mt-more");
    command("stop", t("meetCancel"), "om-mt-cancel").addEventListener("click", close);

    const status = html("p", "om-mt-status");
    const collect = () => ({
      title: title.value.trim() || t("meetTitle"),
      date: date.value,
      time: time.value,
      length: Number(length.value),
      people: people.value,
      calendarId: calendar.value,
      notes: notes.value.trim(),
    });
    const fail = e => {
      console.error("ribbonbird meeting:", e);
      const text = { date: "meetBadDate", calendar: "meetNoCalendar", organizer: "meetNoOrganizer", people: "meetBadPeople" }[e.message];
      status.textContent = text ? t(text) + (e.detail ? ` ${e.detail}` : "") : String(e.message || e);
    };
    create.addEventListener("click", async () => {
      create.disabled = true;
      try {
        if (inMail) {
          this.insert(win, server, t, collect());
        } else {
          const result = await this.save(win, server, t, collect());
          done?.(t("meetSaved"), result.invited ? `${t("meetSent")} ${result.invited}` : `${result.title}, ${result.day}`);
        }
        close();
      } catch (e) {
        create.disabled = false;
        fail(e);
      }
    });
    more?.addEventListener("click", () => {
      try {
        this.newEvent(win, server, t, collect());
        close();
      } catch (e) {
        fail(e);
      }
    });
    // The first button says what will happen: with attendees it sends mail.
    if (!inMail) {
      const label = () => (create.querySelector(".om-mt-label").textContent = t(people.value.trim() ? "meetSend" : "meetSave"));
      people.addEventListener("input", label);
      label();
    }

    const body = html("div", "om-mt-body");
    body.append(
      row("template", title),
      ...(inMail ? [] : [row("book", people)]),
      row("clock", date, time, end, length),
      row("video", chip),
      ...(list.length > 1 ? [row("new-event", calendar)] : []),
      row("snippet", notes)
    );
    box.classList.add("om-meet");
    box.append(style, top, bar, status, body);
    overlay.addEventListener("keydown", event => event.key === "Escape" && close());
    title.focus();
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

  // The event with everything filled in, and the calendar it belongs to.
  build(win, server, t, data) {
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
    const people = MailServices.headerParser.parseEncodedHeader(String(data.people || "").replace(/[;\n]+/g, ","));
    const invalid = people.filter(person => !person.email?.includes("@")).map(person => person.email || person.name);
    const attendees = people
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
    return { cal, event, calendar, startDate, link, attendees, invalid };
  },

  // Adds the meeting and sends the invitations, the same way Thunderbird's own
  // event window does on saving.
  async save(win, server, t, data) {
    const { cal, event, calendar, attendees, invalid } = this.build(win, server, t, data);
    if (invalid.length) {
      throw Object.assign(new Error("people"), { detail: invalid.join(", ") });
    }
    if (attendees.length) {
      const scheduling = calendar.getSchedulingSupport?.();
      const byServer = !!scheduling?.canNotify?.("REQUEST", event);
      const organizerId = calendar.getProperty("organizerId");
      if (!organizerId) {
        throw new Error("organizer");
      }
      const { CalAttendee } = ChromeUtils.importESModule("resource:///modules/CalAttendee.sys.mjs");
      const organizer = new CalAttendee();
      organizer.id = organizerId;
      organizer.commonName = calendar.getProperty("organizerCN");
      organizer.isOrganizer = true;
      organizer.role = "CHAIR";
      organizer.participationStatus = "ACCEPTED";
      event.organizer = organizer;
      // A server that does the scheduling sends the mail itself.
      if (byServer) {
        event.deleteProperty("X-MOZ-SEND-INVITATIONS");
      } else {
        event.setProperty("X-MOZ-SEND-INVITATIONS", "TRUE");
      }
    }
    // AUTO: "Send invitations" was the answer, so Thunderbird does not ask again.
    await win.doTransaction("add", event, calendar, null, null, { responseMode: Ci.calIItipItem.AUTO });
    return { title: event.title, day: this.when(data).day_, invited: attendees.map(a => a.id.replace(/^mailto:/i, "")).join(", ") };
  },

  // "More options": Thunderbird's event window with everything filled in.
  newEvent(win, server, t, data) {
    const { event, calendar, startDate, link } = this.build(win, server, t, data);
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
