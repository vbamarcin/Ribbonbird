"""Packs the add-on into dist/ribbonbird-<version>.xpi (python build.py)."""
import json
import zipfile
from pathlib import Path

root = Path(__file__).parent
files = ["manifest.json", "defaults.js", "background.js", "LICENSE", "LICENSE-fluent.txt",
         "_locales/en/messages.json", "_locales/pl/messages.json"]
for folder in ("api", "styles", "options", "icons"):
    files += sorted(p.relative_to(root).as_posix() for p in (root / folder).iterdir())

version = json.loads((root / "manifest.json").read_text(encoding="utf-8"))["version"]
(root / "dist").mkdir(exist_ok=True)
target = root / "dist" / f"ribbonbird-{version}.xpi"
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
    for name in files:
        if name in ("manifest.json", "options/options.html"):
            # Thunderbird trzyma strony dodatku w pamięci do restartu; numer
            # wersji w adresie wymusza wczytanie nowych po aktualizacji.
            text = (root / name).read_text(encoding="utf-8")
            for ref in ("options/options.html", "options.css", "options.js", "../defaults.js"):
                text = text.replace(f'{ref}"', f'{ref}?v={version}"')
            z.writestr(name, text)
        else:
            z.write(root / name, name)
print(target.name, len(files), "files")
