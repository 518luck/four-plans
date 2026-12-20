"""Run on the sandbox host. Uses only synthetic inputs and the loopback endpoint."""

import base64
import io
import json
from pathlib import Path
import urllib.error
import urllib.request
import zipfile


def run(job, key, pack=None):
    request = urllib.request.Request(
        "http://127.0.0.1:18379/hooks/run",
        data=json.dumps({"pack": pack, "job": job}).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
    )
    with urllib.request.urlopen(request, timeout=100) as response:
        return json.load(response)


key = Path("/etc/four-plans-skills/job.env").read_text().strip().removeprefix("JOB_KEY=")
try:
    run({"outputs": []}, "invalid")
except urllib.error.HTTPError as error:
    assert error.code == 403
else:
    raise AssertionError("unauthorized request accepted")

script = """
import os
from pathlib import Path
from docx import Document
from pptx import Presentation
from openpyxl import Workbook
assert os.geteuid() != 0
assert os.statvfs('/').f_flag & os.ST_RDONLY
assert os.listdir('/sys/class/net') == ['lo']
assert not {'JOB_KEY', 'DOCKER_HOST', 'SKILL_JOB'} & os.environ.keys()
assert Path('SKILL.md').is_file()
assert Path('assets/input.txt').read_text() == '测试'
doc = Document()
doc.add_paragraph(Path('标题.txt').read_text())
doc.save('a.docx')
slides = Presentation()
slides.slides.add_slide(slides.slide_layouts[0])
slides.save('b.pptx')
book = Workbook()
book.active['A1'] = '=1+2'
book.save('c.xlsx')
"""
pack = {
    "markdown": "test",
    "files": [
        {"path": path, "base64": base64.b64encode(data.encode()).decode()}
        for path, data in [("scripts/test.py", script), ("assets/input.txt", "测试")]
    ],
}
result = run(
    {
        "files": [{"name": "标题.txt", "content": "四格计划"}],
        "commands": [
            ["python3", "scripts/test.py"],
            ["libreoffice", "--headless", "--convert-to", "pdf", "a.docx"],
            ["pdfinfo", "a.pdf"],
        ],
        "outputs": ["a.docx", "b.pptx", "c.xlsx", "a.pdf"],
    },
    key,
    pack,
)
assert "error" not in result, result.get("error")
doc, slides, sheet, pdf = (base64.b64decode(file) for file in result["files"])
for data, entry in [
    (doc, "word/document.xml"),
    (slides, "ppt/presentation.xml"),
    (sheet, "xl/workbook.xml"),
]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert entry in archive.namelist() and archive.testzip() is None
assert pdf.startswith(b"%PDF-")
missing = run({"outputs": ["a.docx"]}, key)
assert "No such file" in missing.get("error", ""), missing.get("error")
failed = run({"commands": [["bash", "-c", "exit 7"]], "outputs": []}, key)
assert "退出码 7" in failed.get("error", ""), failed.get("error")
print("PASS: authentication, isolation, package, Office, PDF, fresh workspace")
