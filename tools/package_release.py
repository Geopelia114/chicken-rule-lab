"""Build the standalone HTML release from the same files used by index.html."""
import argparse
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]


def standalone_html():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    style = (ROOT / "styles.css").read_text(encoding="utf-8")
    page, styles = re.subn(r'<link rel="stylesheet" href="styles\.css">', lambda _: f"<style>\n{style}</style>", page)

    def inline_script(match):
        source = (ROOT / match[1]).read_text(encoding="utf-8")
        if "</script" in source.lower():
            raise ValueError(f"Script contains an HTML closing tag: {match[1]}")
        return f"<script>\n{source}</script>"

    page, scripts = re.subn(r'<script src="(src/[\w-]+\.js)"></script>', inline_script, page)
    if styles != 1 or not scripts or '<script src=' in page:
        raise ValueError("Unresolved dependencies in index.html")
    return page


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", help="Release tag, for example v1.0")
    version = parser.parse_args().version
    if not re.fullmatch(r"v\d+(?:\.\d+)+", version):
        parser.error("Expected a tag such as v1.0")

    destination = ROOT / "dist" / f"chicken-rule-lab-{version}.zip"
    destination.parent.mkdir(exist_ok=True)
    content = standalone_html().encode("utf-8")
    with NamedTemporaryFile(dir=destination.parent, delete=False) as temp:
        scratch = Path(temp.name)
    try:
        with ZipFile(scratch, "w") as package:
            entry = ZipInfo("chicken-rule-lab.html", (1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            package.writestr(entry, content, compress_type=ZIP_DEFLATED, compresslevel=9)
        scratch.replace(destination)
    finally:
        scratch.unlink(missing_ok=True)
    print(destination)


if __name__ == "__main__":
    main()
