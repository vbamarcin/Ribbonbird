# Ribbonbird

**A light and dark theme with a classic ribbon for Thunderbird.**

Ribbonbird gives Thunderbird a modern look, light or dark, and the ribbon layout many people miss when they move away from Outlook: tabs, groups of large buttons, avatars, message cards and your own accent color.

![Ribbonbird with the classic ribbon](screenshots/ribbon.png)

*All names, addresses and messages in the screenshots are made up.*

## Features

- **Classic ribbon** with File, Home, Send / Receive, Folder and View tabs. Buttons run Thunderbird's own commands. Double-click a tab to collapse it.
- **Light and dark themes**, each with three backgrounds (Snow, Paper, Sky / Graphite, Midnight, OLED black), ten accent colors and a custom color picker.
- **Avatars** in the message list and header: address book photo, otherwise colored initials.
- **Message cards** with sender, subject and a one-line preview, in a compact or a roomier size.
- **Unread mail that stands out**, including collapsed threads with unread replies.
- **Tag colors** kept readable on dark backgrounds, even dark navy ones.
- **Threads:** one click expands or collapses, double click opens.
- **Quick switches** on the ribbon for light/dark and accent color.
- **Right-click menus** with colored icons; the message menu is arranged like Outlook's.
- **Performance section:** mail size, largest folders, one-click compacting, lightweight mode.
- **Compose window ribbon** with Message, Insert and Options tabs. Buttons of other add-ons move onto the ribbon.
- **Light message page** option in the dark theme, for reading and writing.
- **All unread** in one tab: unread mail from every account, one click on the ribbon.
- **Fluent icons**, rounded panels and a folder tree with indent guides.
- Every part can be switched off separately. English and Polish.

| Midnight with a violet accent | Without the ribbon: command bar |
| --- | --- |
| ![Midnight theme](screenshots/midnight-violet.png) | ![Command bar](screenshots/command-bar.png) |

![Light theme](screenshots/light.png)

![Settings](screenshots/settings.png)

## Install

1. Download the `.xpi` file from the [latest release](https://github.com/vbamarcin/Ribbonbird/releases/latest).
2. In Thunderbird open **Add-ons and Themes**.
3. Click the gear icon, choose **Install Add-on From File…** and pick the `.xpi`.
4. Restart Thunderbird.

From version 1.6.0 on, updates arrive by themselves: Thunderbird checks the latest GitHub release about once a day. You can also use **Check for updates** in the settings, or turn automatic updates off in the add-on's details.

Settings are in **Add-ons and Themes → Ribbonbird → Options**, or **View → Settings** on the ribbon.

## Compatibility

Developed and tested on **Thunderbird 162 on Windows 11**. The manifest allows 140 and newer, but older versions, Linux and macOS have **not been tested**. Reports are welcome.

## Read before installing

- **Full access.** Thunderbird's standard extension API cannot restyle the main window, so Ribbonbird uses an [Experiment API](https://developer.thunderbird.net/add-ons/mailextensions/experiments). This gives it the same access as Thunderbird itself. The source is all here, so you can check it.
- **Thunderbird updates** can break parts of the look. Thunderbird also has a setting that can block experiment add-ons (`extensions.experiments.suppressed`).
- **It changes some preferences** (pane layout, card view, thread selection, top toolbar). The previous values are saved and restored when you turn an option off or disable the add-on.
- **With the default "select one message" setting**, Delete on a collapsed thread removes only that message.

## Privacy

Ribbonbird sends no data about you or your mail: no analytics, no downloaded avatars. The only network request is Thunderbird asking GitHub whether a newer version exists (and downloading it). Message previews are read only from mail already stored on your computer.

## Build

```sh
python build.py        # creates dist/ribbonbird-<version>.xpi
```

The icons are generated from the npm package `@fluentui/svg-icons` with [`tools/gen_icons.py`](tools/gen_icons.py).

| Path | What is inside |
| --- | --- |
| `api/implementation.js` | styling, avatars, previews, preferences |
| `api/ribbon.js` | the ribbon |
| `styles/` | the CSS, one file per optional part |
| `options/` | settings page |
| `_locales/` | translations |

Some code comments are still in Polish. Pull requests with translations (of comments or the interface) are welcome.

## License

[MIT](LICENSE). The icons come from [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons), © Microsoft, [MIT](LICENSE-fluent.txt).

Ribbonbird is an independent project. It is not affiliated with or endorsed by Microsoft, Mozilla or MZLA. Outlook is a trademark of Microsoft; Thunderbird is a trademark of the Mozilla Foundation.
