<div align="center">

# Ribbonbird

**The ribbon you miss, in the mail client you trust.**

A modern light and dark look for Thunderbird, with a classic ribbon, one place for all unread mail and a friendlier compose window. Free and open source.

[![Latest release](https://img.shields.io/github/v/release/vbamarcin/Ribbonbird?label=release&color=479ef5)](https://github.com/vbamarcin/Ribbonbird/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/vbamarcin/Ribbonbird/total?color=54b054)](https://github.com/vbamarcin/Ribbonbird/releases)
[![Thunderbird](https://img.shields.io/badge/Thunderbird-tested%20on%20162-8764b8)](#compatibility)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

### [⬇ Download the latest version](https://github.com/vbamarcin/Ribbonbird/releases/latest)

![Ribbonbird in action: the ribbon, all unread mail, threads, themes, notification popup, the Tools tab, largest messages, the storage widget and the message window](screenshots/demo.gif)

</div>

*All names, addresses and messages in the screenshots are made up.*

## Why

Thunderbird is powerful, private and yours. But if you came from Outlook, you may miss the ribbon, the calm message list and the feeling that everything is one click away. Ribbonbird adds that, and you can switch the parts off one by one.

## What you get that Thunderbird doesn't have

| Thunderbird on its own | With Ribbonbird |
| --- | --- |
| A toolbar and a menu bar | 🎀 **A classic ribbon** in the main window, the compose window and a message opened in its own window |
| Unread mail is spread over folders, unless you build a saved search yourself | 📬 **All unread mail from every account** in one row above your accounts, with a live count, a mailbox label on each message and a filter by mailbox |
| No single list where you choose which folders may notify you | 🔔 **Watched folders:** tick the folders, get a popup with a sound, click it to open the message. It shows even if Windows notifications are off for Thunderbird |
| Message cards without avatars or a preview of the text | 👤 **Avatars and one-line previews** in the message list |
| Threads open with a small arrow | 🧵 **One click on the message** opens or closes its thread and scrolls it into view |
| Its own right-click menu order | 🖱️ **Outlook-style right-click menu:** Delete, Archive and Move on top, with colored icons |
| Other add-ons put their compose buttons on a toolbar | 🧩 Those buttons sit in an **Add-ins group on the ribbon** |
| No quick look at how full your mailbox is | 📏 **A storage widget** under the folder tree: used and free space per account, as a card with a ring that turns orange and red as it fills |
| No overview of what takes up space | 📊 **Performance section:** mail size, largest folders, compacting in one click |
| Duplicate cleanup, saving mail as files and text snippets need separate add-ons | 🧰 **A Tools tab:** remove duplicates after a side-by-side check (to Trash, never for good), save messages or a whole folder as EML, HTML, PDF or an Excel-ready CSV, insert your own snippets in the compose window |
| Moving, flagging and tagging mail takes several clicks every time | ⚡ **Quick steps:** one button runs a chain such as "mark as read, star, move to Archive"; **Largest messages** and **Clean up threads** help when a mailbox fills up |
| Light and dark themes | 🎨 **An automatic mode that follows your system,** ten accent colors or your own**, three backgrounds and three text sizes, switched from the ribbon |

<sub>Compared with a default Thunderbird 162. Some of this may be available through other add-ons.</sub>

## Highlights

### All your unread mail, one click away

One row above your accounts shows unread mail from **all your accounts**, with a live count. No more clicking through folder after folder. Each message is labelled with its mailbox (and folder, outside the inbox), and a drop-down above the list narrows the view to a single mailbox.

![All unread from every account](screenshots/unread.png)

### Tools: clean up, export, reuse

<img src="screenshots/tools-tab.png" alt="The Tools tab of the ribbon">

A **Tools** tab collects things Thunderbird has no button for. Hover any button that is not self-explanatory and the tooltip says what it does.

**Remove duplicates, and see why they are duplicates.** Run it on the current folder or on every account. Ribbonbird finds messages that share a Message-ID inside one folder, then shows every group in a list before anything moves:

![Duplicate review: each copy with its content match in percent](screenshots/duplicates.png)

- Every copy is compared with the one that stays, over the **whole text including attachments**. The **content match is shown in percent**: 100% means identical character for character, anything lower is shown with its real value (for example 90.9%) and is never rounded up.
- The **headers that differ** are named in their own column. A different `Received` line is normal for a copy that arrived by another route, and does not change the content.
- Copies at 100% are ticked for you; copies below 100% are not. Tick or untick any of them, or use "Select only identical" and "Select none".
- The first copy of each group stays (one with a star or a tag is preferred, then the oldest). The rest go to **Trash, never deleted for good**.
- Messages without a Message-ID, and the Trash, Junk, Outbox and search folders, are left alone.

**Save mail the way you need it.** "Save selected as…" and "Save folder as…" open a menu:

| Format | What you get |
| --- | --- |
| **EML** | the whole message, openable in any mail program |
| **HTML** | one readable page per message: sender, recipients, date, attachment names and the body. Scripts and remote content are switched off, so the file loads nothing from the internet |
| **PDF** | one A4 document per message, without a browser header or footer |
| **CSV** | one list for **Excel**: folder, date, sender, recipients, subject, size, read, starred, tags, attachments. UTF-8, so Polish letters open correctly; cells that Excel would read as a formula are made safe |

Files are named by date and subject. A progress box with a Cancel button shows while it works. Images embedded in a message are not included in HTML and PDF.

**Find what fills your mailbox.** "Largest messages" scans every account (without Trash and Junk) and lists the heaviest messages with size, sender, subject, date and folder:

![Largest messages: the heaviest mail of every account](screenshots/largest.png)

Tick the ones you no longer need. You can save them as EML files first; moving them to Trash takes two clicks (the button asks "Click again"), so nothing goes by accident. If the storage widget warns that a mailbox is almost full, click the popup to land here.

**Clean up threads.** Like Outlook's "Clean Up": a message is offered for removal only when its **whole text is quoted in a newer reply of the same thread**, so removing it loses no words. Run it on the selected thread or on a whole folder.

![Clean up threads: older messages that a newer reply already quotes in full](screenshots/cleanup.png)

The newest message always stays. Messages with a star or a tag are shown but not ticked, very short messages and ones with an attachment the newer reply lacks are never offered, and everything goes to **Trash**, never deleted for good.

**Quick steps.** One click on the **Quick steps** button (Home tab, next to Move to) runs several actions on the selected messages: mark as read, star, add a tag and move to a folder or to Trash. Five examples are there from the start (mark as done, to do, important, later, read and move to Trash); change them or build your own in the settings:

![Quick steps in the settings](screenshots/quick-steps.png)

**Snippets.** Keep your own ready-made texts (replies, signatures, a standard answer) in the settings (the **Snippets** button on the Tools tab takes you straight there) and insert them from the **Snippets** button in the compose window. Plain text and HTML messages both work. Snippets can contain **variables** that are filled in when you insert them: `{date}`, `{time}`, `{subject}`, `{to}` (first recipient), `{firstname}` (their first name), `{me}` (your name) and `{email}` (your address). Polish names work too (`{data}`, `{temat}`, `{imie}`...).

The **Watched folders** button (folder notifications) and **Add-on updates** live on this tab too. Add-on updates shows a red badge with the number of pending updates, checked in the background every 30 minutes.

### A compose window that helps

A ribbon with Message, Insert and Options tabs, buttons of your other add-ons on it, and a **light page** switch so signatures stay readable in the dark theme.

A message opened in its own window gets a ribbon too: delete, reply, move and copy, tags, previous and next.

![Message window with its own ribbon](screenshots/message-window.png)

![Compose window with ribbon and light page](screenshots/compose.png)

### AI assistant (optional, off by default)

Switch it on in the settings and the compose window gets an **AI** group: **Rewrite** the selected text with ready-made templates in categories (official business, casual business, private, proofreading, length and form, IT) or your own styles, **Translate** it into one of eight languages, **Write** a message from a few notes, or suggest a **Subject**.

**Only what you select is sent.** The box in the panel shows exactly the text that will leave your computer: no subject, no quoted thread, no addresses, nothing else from the message. Nothing is sent until you press Send.

Bring your own key for OpenAI, Anthropic, Google Gemini, xAI, Groq or OpenRouter, or run a local model with **Ollama**, in which case the text does not leave your computer. Keys are kept in Thunderbird's password manager. The provider may charge you and handles the text under its own terms; with work mail, check first that you are allowed to use it.

### Video meetings

**Video meeting** on the Tools tab is one window, as in Teams: title, date, start time, length and attendees, with suggestions from your address book as you type and a list of all contacts to pick from. **Send invitations** adds it to your calendar with a fresh [Jitsi Meet](https://meet.jit.si/) link and mails the attendees; **More options** opens Thunderbird's event window instead. **Meeting** in the compose window asks for the same details and puts a tidy card with date, time, length and a Join button into the message. The room name is long and random, and the link is created on your computer. You can point it at your own Jitsi server in the settings. On meet.jit.si the person who starts the meeting has to sign in; guests do not.

Reminders follow the same style, and a meeting with a link gets a **Join** button right in the reminder window.

### Right-click menus that make sense

<img src="screenshots/menu.png" alt="Right-click menu with main actions on top and colored icons" width="220" align="right">

Delete, Archive and Move on top, one per line, each with a colored icon. Folder and compose menus match.

### Know when the right mail arrives

<img src="screenshots/notification.png" alt="Notification popup: new mail in the Projects folder" width="360">

Pick the folders that matter. When mail lands there, you get a popup with a sound; click it to open the message. A small **bell** in the folder pane shows which folders are watched (dimmed for subfolders covered by a watched parent).

### How full is your mailbox?

<img src="screenshots/storage.png" alt="Storage widget under the folder tree: a card with a ring at 62% for 9.3 GB of 15 GB and the largest local folders" width="240">

A small panel under the folder tree shows the space each account uses, one card per account. If the mail server reports a **quota** (IMAP QUOTA, as Gmail and many others do), the card has a ring with the percentage, used and total space; the ring turns orange at 80% and red at 95%, and the tooltip shows the free space. Click a card to see the account's largest folders; click the header to collapse the panel. Servers that report no quota show the size of the local copy on disk instead and say so, because that is not the size of the whole mailbox. You can switch the widget off in the settings.

**Almost full?** When a mailbox passes 90% of its quota, a popup tells you how much space is left. Click it to open **Largest messages**. It warns once, again only after usage has dropped below 85% and risen again, and can be switched off in the settings.

### And the rest

- **Threads:** one click opens or closes them, a double click opens the message.
- **Unread mail stands out**, including collapsed threads with new replies.
- **Tag colors** stay readable, even dark navy ones.
- **Three list densities:** comfortable, compact (two lines) and single line, with the preview right after the subject.
- **Watched folders:** pick them from a list per account, or right-click a folder.
- **Tools tab:** duplicates in one folder or everywhere, with a review list that shows the content match of each copy in percent before anything moves, export to EML, HTML, PDF and CSV, text snippets for the compose window.
- **Add-on updates** from the ribbon, all add-ons at once, with a badge showing how many are waiting.
- **Warning for an almost full mailbox**, with a shortcut to the largest messages.
- **Tooltips with a short description** on the less obvious buttons.
- **Events pane** with a clear date header.
- **Performance section:** mail size, largest folders, one-click compacting and a lightweight mode.

<br clear="right">

### Make it yours

Light, dark or automatic (it follows your system and switches by itself), three backgrounds each, ten accent colors or your own, and three text sizes. Switch theme and color right from the ribbon.

| Light | Midnight with violet |
| --- | --- |
| ![Light theme](screenshots/light.png) | ![Midnight theme with violet accent](screenshots/midnight-violet.png) |

<details>
<summary><b>Settings page</b></summary>

![Settings](screenshots/settings.png)

</details>

## Install

1. Download the `.xpi` file from the [latest release](https://github.com/vbamarcin/Ribbonbird/releases/latest).
2. In Thunderbird open **Add-ons and Themes**.
3. Click the gear icon, choose **Install Add-on From File…** and pick the `.xpi`.
4. Restart Thunderbird.

**Updates arrive by themselves** (from version 1.6.0): Thunderbird checks the latest release about once a day. You can also use **Check for updates** in the settings, or turn automatic updates off in the add-on's details.

Settings are in **Add-ons and Themes → Ribbonbird → Options**, or **View → Settings** on the ribbon. The interface is in English and Polish.

## Compatibility

Developed on **Thunderbird 162 on Windows 11** and checked on **153 ESR and 140 ESR**. Linux and macOS have **not been tested**. [Reports are very welcome](https://github.com/vbamarcin/Ribbonbird/issues/new/choose).

## Read before installing

- **Full access.** Thunderbird's standard extension API cannot restyle the main window, so Ribbonbird uses an [Experiment API](https://developer.thunderbird.net/add-ons/mailextensions/experiments). This gives it the same access as Thunderbird itself. All source is here, so you can check it.
- **Thunderbird updates** can break parts of the look. Thunderbird also plans to restrict experiment add-ons outside its ESR channel, so a future release may stop running Ribbonbird.
- **It changes some preferences** (pane layout, card view, thread selection, top toolbar). Previous values are saved and restored when you turn an option off or disable the add-on. The indexing and compacting switches in the Performance section are ordinary Thunderbird settings and stay as you set them.
- **With the default "select one message" setting**, Delete on a collapsed thread removes only that message.

## Privacy

Ribbonbird collects nothing about you or your mail: no analytics, no downloaded avatars. Out of the box the only network request is Thunderbird asking GitHub whether a newer version exists (and downloading it). The one exception is the **AI assistant**, which you have to switch on yourself: when you press Send there, the text shown in its box goes to the provider you chose. Message previews are read only from mail already stored on your computer, and the storage widget only reads the quota the server already reports to Thunderbird. Duplicate checks and exports work locally: copies are compared on your computer, temporary files are removed right away, and exported files go only to the folder you choose.

## Help it grow

If Ribbonbird makes your mail nicer, **give the repository a ⭐** and tell someone who misses the ribbon. Ideas, bug reports and translations are welcome in [Issues](https://github.com/vbamarcin/Ribbonbird/issues).

## Build

```sh
python build.py        # creates dist/ribbonbird-<version>.xpi and updates.json
```

The icons are generated from the npm package `@fluentui/svg-icons` with [`tools/gen_icons.py`](tools/gen_icons.py).

| Path | What is inside |
| --- | --- |
| `api/` | the optional AI assistant, the ribbon, compose window, menus, unread view, avatars, performance tools, the Tools tab (duplicates, export, largest messages, thread cleanup, quick steps), the storage widget |
| `styles/` | the CSS, one file per optional part |
| `options/` | settings page |
| `_locales/` | translations |

Some code comments are still in Polish. Pull requests with translations (of comments or the interface) are welcome.

## License

[MIT](LICENSE). The icons come from [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons), © Microsoft, [MIT](LICENSE-fluent.txt).

Ribbonbird is an independent project. It is not affiliated with or endorsed by Microsoft, Mozilla or MZLA. Outlook is a trademark of Microsoft; Thunderbird is a trademark of the Mozilla Foundation.
