"""把 index.html 使用的样式和脚本打包成可离线打开的单个网页。"""
from pathlib import Path
import re
import sys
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
            raise ValueError(f"脚本 {match[1]} 中含有会提前结束脚本的 HTML 标签。")
        return f"<script>\n{source}</script>"

    page, scripts = re.subn(r'<script src="(src/[\w-]+\.js)"></script>', inline_script, page)
    if styles != 1 or not scripts or '<script src=' in page:
        raise ValueError("index.html 引用的样式或脚本未全部打包。")
    return page


def main():
    args = sys.argv[1:]
    usage = "用法\n  python tools/package_release.py <版本标签>\n示例\n  python tools/package_release.py v1.0"
    if args in (["-h"], ["--help"]):
        print(f"{__doc__}\n\n{usage}")
        return 0
    if len(args) != 1 or not re.fullmatch(r"v\d+(?:\.\d+)+", args[0]):
        print(f"请提供一个版本标签，例如 v1.0。\n\n{usage}", file=sys.stderr)
        return 2
    version = args[0]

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
    print(f"已生成离线包 {destination}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
