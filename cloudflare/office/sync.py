"""Repack the four upstream skill directories verbatim. Run only when updating."""
import base64
import io
import json
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

REV = "c82f95bc9d46711013adb11f692bcd915f559ce0"
ROOT = Path(__file__).parent
url = f"https://codeload.github.com/anthropics/skills/zip/{REV}"
with urlopen(url, timeout=45) as response, ZipFile(io.BytesIO(response.read())) as repo:
    root = f"skills-{REV}/"
    market = json.loads(repo.read(root + ".claude-plugin/marketplace.json"))
    plugin = next(p for p in market["plugins"] if p["name"] == "document-skills")
    archives = {}
    for path in sorted(plugin["skills"]):
        prefix = root + path.removeprefix("./") + "/"
        name = path.split("/")[-1]
        license_text = repo.read(prefix + "LICENSE.txt")
        if b"Apache License" not in license_text:
            raise ValueError(f"Review license for {name}")
        buf = io.BytesIO()
        with ZipFile(buf, "w") as dest:
            for member in sorted(repo.namelist()):
                if member.startswith(prefix) and not member.endswith("/"):
                    dest.writestr(ZipInfo(member[len(prefix):]), repo.read(member), ZIP_DEFLATED)
        archives["office-" + name] = base64.b64encode(buf.getvalue()).decode()
    if set(archives) != {"office-docx", "office-pptx", "office-xlsx", "office-pdf"}:
        raise ValueError("Review changes to the upstream plugin")
    (ROOT / "vendor.json").write_text(json.dumps(archives, indent=2) + "\n")
