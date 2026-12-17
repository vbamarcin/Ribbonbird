"""Fluent UI System Icons (MIT) -> icons/ and styles/icons.css.

Usage: python tools/gen_icons.py fluentui-svg-icons-<version>.tgz .
(get the tarball with: npm pack @fluentui/svg-icons)
"""
import re
import sys
import tarfile
from pathlib import Path

tarball, out = Path(sys.argv[1]), Path(sys.argv[2])
tar = tarfile.open(tarball)
names = set(tar.getnames())

# zmienna Thunderbirda (bez --icon-) -> ikona Fluent
ICONS = {
    "mail": "mail", "mail-secure": "mail_shield", "inbox": "mail_inbox", "draft": "drafts",
    "sent": "send", "archive": "archive", "spam": "folder_prohibited", "trash": "delete",
    "template": "document_text", "outbox": "mail_arrow_up", "folder": "folder",
    "folder-filter": "folder_search", "folder-rss": "folder", "rss": "rss", "newsletter": "news",
    "new-mail": "compose", "get-mail": "arrow_download", "reply": "arrow_reply",
    "reply-all": "arrow_reply_all", "reply-list": "arrow_reply_all", "forward": "arrow_forward",
    "redirect": "arrow_forward", "search": "search", "filter": "filter", "star": "star",
    "attachment": "attach", "print": "print", "more": "more_horizontal",
    "app-menu": "navigation", "tag": "tag", "add": "add", "address-book": "book_contacts",
    "calendar": "calendar_ltr", "new-event": "calendar_add", "tasks": "task_list_ltr",
    "chat": "chat", "settings": "settings", "user": "person", "contact": "contact_card",
    "new-contact": "person_add", "user-list": "people", "conversation": "chat_multiple",
    "unread": "mail_unread", "sync": "arrow_sync", "download": "arrow_download",
    "copy": "copy", "cut": "cut", "paste": "clipboard_paste", "clock": "clock",
    "pencil": "edit", "lock": "lock_closed", "globe": "globe", "info": "info",
    "warning": "warning", "shield": "shield", "extension": "puzzle_piece",
}
SPACES = {
    "mail": "mail", "address-book": "people", "calendar": "calendar_ltr",
    "tasks": "task_list_ltr", "chat": "chat", "settings": "settings",
}


def build(icon, size):
    for source in (20, 16, 24):
        member = f"package/icons/{icon}_{source}_regular.svg"
        if member in names:
            break
    else:
        raise SystemExit(f"brak ikony: {icon}")
    svg = tar.extractfile(member).read().decode()
    body = re.search(r"<svg[^>]*>(.*)</svg>", svg, re.S).group(1)
    body = re.sub(r'\sfill="[^"]*"', "", body)
    # Dwie warstwy: część kontrolek podaje tylko "fill", część "fill" i "stroke".
    layers = "".join(
        body.replace("<path ", f'<path fill="{paint}" ')
        for paint in ("context-fill", "context-stroke")
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" '
        f'viewBox="0 0 {source} {source}" fill-opacity="context-fill-opacity">{layers}</svg>\n'
    )


(out / "icons").mkdir(parents=True, exist_ok=True)
(out / "styles").mkdir(parents=True, exist_ok=True)
rules = []
folder_keys = {
    "mail": "mail", "mail-secure": "mail-secure", "inbox": "inbox", "draft": "draft",
    "sent": "sent", "archive": "archive", "spam": "spam", "trash": "trash",
    "template": "template", "rss": "rss", "newsletter": "newsletter", "outbox": "outbox",
    "folder": "folder", "folder-filter": "folder-filter", "folder-rss": "folder-rss",
}
for var, icon in ICONS.items():
    (out / "icons" / f"{var}.svg").write_text(build(icon, 16), encoding="utf-8")
    url = f'url("resource://ribbonbird/icons/{var}.svg")'
    rules.append(f"    --icon-{var}: {url} !important;")
    if var in folder_keys:
        rules.append(f"    --folder-pane-{folder_keys[var]}: {url} !important;")
for var, icon in SPACES.items():
    (out / "icons" / f"space-{var}.svg").write_text(build(icon, 20), encoding="utf-8")
    rules.append(
        f'    --spaces-icon-{var}: url("resource://ribbonbird/icons/space-{var}.svg") !important;'
    )

for var, icon in {'new-mail': 'mail_add', 'new-event': 'calendar_add', 'delete': 'delete', 'archive': 'archive', 'junk': 'mail_prohibited', 'reply': 'arrow_reply', 'reply-all': 'arrow_reply_all', 'forward': 'arrow_forward', 'move': 'folder_arrow_right', 'read': 'mail_read', 'read-all': 'mail_checkmark', 'tag': 'tag', 'flag': 'flag', 'book': 'book_contacts', 'search': 'search', 'print': 'print', 'undo': 'arrow_undo', 'sync': 'arrow_sync', 'download': 'mail_arrow_down', 'send': 'send', 'stop': 'dismiss_circle', 'folder-new': 'folder_add', 'trash-empty': 'delete_dismiss', 'compact': 'folder_zip', 'columns': 'layout_column_three', 'rows': 'layout_row_two', 'cards': 'card_ui', 'table': 'table', 'threads': 'chat_multiple', 'expand': 'arrow_expand', 'collapse': 'arrow_collapse_all', 'filter': 'filter', 'theme': 'color', 'bell': 'alert', 'update': 'arrow_sync_circle', 'sparkle': 'sparkle', 'signature': 'signature', 'translate': 'translate', 'attach': 'attach', 'paste': 'clipboard_paste', 'cut': 'cut', 'copy': 'copy', 'image': 'image', 'link': 'link', 'hline': 'line_horizontal_1', 'emoji': 'emoji', 'chars': 'math_symbols', 'vcard': 'contact_card', 'save': 'save', 'template': 'document_text', 'later': 'send_clock', 'spell': 'text_grammar_checkmark', 'lock': 'lock_closed', 'receipt': 'checkmark_circle', 'priority': 'important', 'grid': 'table_add', 'previous': 'arrow_up', 'next': 'arrow_down', 'sun': 'weather_sunny', 'moon': 'weather_moon', 'dedupe': 'copy_select', 'dedupe-all': 'document_copy', 'export': 'arrow_export', 'export-folder': 'folder_arrow_up', 'snippet': 'comment_note', 'largest': 'data_bar_vertical', 'cleanup': 'broom', 'quick': 'flash', 'video': 'video', 'clock': 'clock'}.items():
    (out / "icons" / f"r-{var}.svg").write_text(build(icon, 24), encoding="utf-8")
css = (
    "/* Generated file. Icons: Fluent UI System Icons, (c) Microsoft, MIT license. */\n"
    '@-moz-document regexp("(chrome://(messenger|calendar|chat)/|about:(3pane|message|addressbook)).*") {\n'
    "  :root {\n" + "\n".join(rules) + "\n  }\n}\n"
)
(out / "styles" / "icons.css").write_text(css, encoding="utf-8")
lic = next((n for n in names if n.lower().endswith("package.json")), None)
print(len(ICONS) + len(SPACES), "ikon;", re.search(r'"license":\s*"([^"]+)"', tar.extractfile(lic).read().decode()).group(1))
