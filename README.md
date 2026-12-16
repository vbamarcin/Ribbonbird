<div align="center">

# Ribbonbird

**The ribbon you miss, in the mail client you trust.**

A modern light and dark look for Thunderbird, with a classic ribbon, one place for all unread mail and a friendlier compose window. Free and open source.

[![Latest release](https://img.shields.io/github/v/release/vbamarcin/Ribbonbird?label=release&color=479ef5)](https://github.com/vbamarcin/Ribbonbird/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/vbamarcin/Ribbonbird/total?color=54b054)](https://github.com/vbamarcin/Ribbonbird/releases)
[![Thunderbird](https://img.shields.io/badge/Thunderbird-tested%20on%20162-8764b8)](#compatibility)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

### [⬇ Download the latest version](https://github.com/vbamarcin/Ribbonbird/releases/latest)

![Ribbonbird: ribbon, message cards and folder tree](screenshots/ribbon.png)

</div>

*All names, addresses and messages in the screenshots are made up.*

## Why

Thunderbird is powerful, private and yours. But if you came from Outlook, you may miss the ribbon, the calm message list and the feeling that everything is one click away. Ribbonbird adds that, and you can switch the parts off one by one.

## Highlights

### All your unread mail, one click away

One row above your accounts shows unread mail from **all your accounts**, with a live count. No more clicking through folder after folder.

![All unread from every account](screenshots/unread.png)

### A compose window that helps

A ribbon with Message, Insert and Options tabs, buttons of your other add-ons on it, and a **light page** switch so signatures stay readable in the dark theme.

A message opened in its own window gets a ribbon too: delete, reply, move and copy, tags, previous and next.

![Compose window with ribbon and light page](screenshots/compose.png)

### Right-click menus that make sense

<img src="screenshots/menu.png" alt="Right-click menu with main actions on top and colored icons" width="220" align="right">

Delete, Archive and Move on top, one per line, each with a colored icon. Folder and compose menus match.

### And the rest

- **Threads:** one click opens or closes them, a double click opens the message.
- **Unread mail stands out**, including collapsed threads with new replies.
- **Tag colors** stay readable, even dark navy ones.
- **Avatars**, one-line previews and a compact list.
- **Watched folders:** a notification with a sound when mail lands in the folders you pick.
- **Add-on updates** from the ribbon, all add-ons at once.
- **Events pane** with a clear date header.
- **Performance section:** mail size, largest folders, one-click compacting and a lightweight mode.

<br clear="right">

### Make it yours

Light or dark, three backgrounds each, ten accent colors or your own, and three text sizes. Switch theme and color right from the ribbon.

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

Developed and tested on **Thunderbird 162 on Windows 11**. The manifest allows 140 and newer, but older versions, ESR, Linux and macOS have **not been tested**. [Reports are very welcome](https://github.com/vbamarcin/Ribbonbird/issues/new/choose).

## Read before installing

- **Full access.** Thunderbird's standard extension API cannot restyle the main window, so Ribbonbird uses an [Experiment API](https://developer.thunderbird.net/add-ons/mailextensions/experiments). This gives it the same access as Thunderbird itself. All source is here, so you can check it.
- **Thunderbird updates** can break parts of the look. Thunderbird also plans to restrict experiment add-ons outside its ESR channel, so a future release may stop running Ribbonbird.
- **It changes some preferences** (pane layout, card view, thread selection, top toolbar). Previous values are saved and restored when you turn an option off or disable the add-on. The indexing and compacting switches in the Performance section are ordinary Thunderbird settings and stay as you set them.
- **With the default "select one message" setting**, Delete on a collapsed thread removes only that message.

## Privacy

Ribbonbird sends no data about you or your mail: no analytics, no downloaded avatars. The only network request is Thunderbird asking GitHub whether a newer version exists (and downloading it). Message previews are read only from mail already stored on your computer.

## Help it grow

If Ribbonbird makes your mail nicer, **give the repository a ⭐** and tell someone who misses the ribbon. Ideas, bug reports and translations are welcome in [Issues](https://github.com/vbamarcin/Ribbonbird/issues).

## Build

```sh
python build.py        # creates dist/ribbonbird-<version>.xpi and updates.json
```

The icons are generated from the npm package `@fluentui/svg-icons` with [`tools/gen_icons.py`](tools/gen_icons.py).

| Path | What is inside |
| --- | --- |
| `api/` | the ribbon, compose window, menus, unread view, avatars, performance tools |
| `styles/` | the CSS, one file per optional part |
| `options/` | settings page |
| `_locales/` | translations |

Some code comments are still in Polish. Pull requests with translations (of comments or the interface) are welcome.

## License

[MIT](LICENSE). The icons come from [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons), © Microsoft, [MIT](LICENSE-fluent.txt).

Ribbonbird is an independent project. It is not affiliated with or endorsed by Microsoft, Mozilla or MZLA. Outlook is a trademark of Microsoft; Thunderbird is a trademark of the Mozilla Foundation.
