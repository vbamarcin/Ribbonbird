## What's new

- **Export mail in four formats.** On the Tools tab, "Save selected as…" and "Save folder as…" now open a menu:
  - **EML:** the whole messages, as before.
  - **HTML:** one readable page per message, with sender, recipients, date and the list of attachments. Scripts and remote content are switched off, so the file loads nothing from the internet.
  - **PDF:** one document per message (A4, no browser header and footer).
  - **CSV:** one list for Excel with folder, date, sender, recipients, subject, size, read, starred, tags and attachments. UTF-8, so Polish letters open correctly; cells that would be read as a formula are made safe.
  A progress box with a Cancel button shows while it saves.
- Images embedded in a message are not included in HTML and PDF, and the HTML/PDF body is the HTML (or plain text) part of the message.

## Install

1. Download the `.xpi` file below.
2. In Thunderbird open **Add-ons and Themes**, click the gear icon and choose **Install Add-on From File…**.
3. Restart Thunderbird.

Tested on Thunderbird 162, 153 ESR and 140 ESR on Windows 11. Ribbonbird uses an Experiment API, so it has full access to Thunderbird.
