## What's new

- **A more modern storage widget.** Each account is now a card with a ring showing the percentage (orange from 80%, red from 95%), the used and total space, and a tooltip with the free space. Accounts without a quota show a disk icon and the size on disk.
- **Mailbox storage widget** (from 1.15.0). A small panel under the folder tree shows how full each account is. When the mail server reports a quota (IMAP QUOTA, as Gmail does) you see used and total space. Servers that report no quota show the size of the local copy on disk and say so, because that is not the size of the whole mailbox. Click an account to see its largest folders, click the header to collapse the panel. It can be switched off in the settings.

## Install

1. Download the `.xpi` file below.
2. In Thunderbird open **Add-ons and Themes**, click the gear icon and choose **Install Add-on From File…**.
3. Restart Thunderbird.

Tested on Thunderbird 162, 153 ESR and 140 ESR on Windows 11. Ribbonbird uses an Experiment API, so it has full access to Thunderbird.
