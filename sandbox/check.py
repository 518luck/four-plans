"""Run on the sandbox host. Pass --web to also capture a public HTTPS page."""

import base64
import io
import json
import sys
from pathlib import Path
import urllib.error
import urllib.request
import zipfile


def run(job, key, pack=None, inputs=None, spill=None):
    if spill is None:
        spill = {"bytes": 1048576, "files": 8, "start": 1}
    request = urllib.request.Request(
        "http://127.0.0.1:18379/hooks/run",
        data=json.dumps(
            {"pack": pack, "job": job, "inputs": inputs or [], "spill": spill}
        ).encode(),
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
import json
import urllib.request
from pathlib import Path
from docx import Document
from docx.oxml.ns import qn
from pptx import Presentation
from openpyxl import Workbook
with urllib.request.urlopen("http://127.0.0.1:18091/health") as response:
    assert json.load(response)["status"] == "healthy"
cgroup = Path("/sys/fs/cgroup")
quota, period = map(int, (cgroup / "cpu.max").read_text().split())
assert quota == 2 * period, (quota, period)
assert int((cgroup / "memory.max").read_text()) == 1280 * 1024 * 1024
assert not Path("/https.sock").exists()
assert os.geteuid() != 0
assert os.statvfs('/').f_flag & os.ST_RDONLY
assert os.listdir('/sys/class/net') == ['lo']
assert not {'JOB_KEY', 'DOCKER_HOST', 'SKILL_JOB'} & os.environ.keys()
assert Path('SKILL.md').is_file()
assert Path('assets/input.txt').read_text() == '测试'
doc = Document()
# The stock python-docx template lacks the required zoom percentage.
doc.settings.element.find(qn("w:zoom")).set(qn("w:percent"), "100")
doc.add_paragraph(Path('标题.txt').read_text())
doc.save('a.docx')
slides = Presentation()
slides.slides.add_slide(slides.slide_layouts[0]).shapes.title.text = "Sandbox slides"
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
official_checks = []
workbook_pack = None
verify = []
if "--office" in sys.argv:
    archives = json.loads(Path(sys.argv[sys.argv.index("--office") + 1]).read_text())
    for kind in ("docx", "pptx", "pdf", "xlsx"):
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(archives["office-" + kind]))) as skill:
            prefix = "" if kind == "xlsx" else kind + "/"
            resources = [
                {"path": prefix + name, "base64": base64.b64encode(skill.read(name)).decode()}
                for name in skill.namelist() if name != "SKILL.md" and not name.endswith("/")
            ]
            if kind == "xlsx":
                workbook_pack = {"markdown": skill.read("SKILL.md").decode(), "files": resources}
            else:
                pack["files"].extend(resources)
    official_checks = [
        ["python3", "docx/scripts/office/validate.py", "a.docx"],
        ["python3", "pptx/scripts/slide_text.py", "b.pptx"],
        ["python3", "pdf/scripts/check_fillable_fields.py", "a.pdf"],
    ]
    verify = [
        ["python3", "scripts/recalc.py", "c.xlsx"],
        ["python3", "-c", "from openpyxl import load_workbook; "
         "assert load_workbook('c.xlsx',data_only=True).active['A1'].value == 5"],
    ]
result = run(
    {
        "files": [{"name": "标题.txt", "content": "四格计划"}],
        "commands": [
            ["node", "-e", "for(const n of ['docx','pptxgenjs','jszip','sharp']) require(n)"],
            ["python3", "-c", "import defusedxml, lxml, pdf2image, pypdf, pdfplumber, pandas, markitdown"],
            ["python3", "scripts/test.py"],
            ["libreoffice", "--headless", "--convert-to", "pdf", "a.docx"],
            ["pdfinfo", "a.pdf"],
            *official_checks,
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
if official_checks:
    assert "Sandbox slides" in result["log"][-2]
    assert "does not have fillable form fields" in result["log"][-1]
    print("PASS: official Word validation, PowerPoint text extraction and PDF field check")
edited = run(
    {
        "commands": [["python3", "-c",
            "from openpyxl import load_workbook; w=load_workbook('c.xlsx'); "
            "assert w.active['A1'].value == '=1+2'; "
            "w.active['A1']='=2+3'; w.save('c.xlsx')"], *verify],
        "outputs": ["c.xlsx"],
    },
    key,
    pack=workbook_pack,
    inputs=[{"name": "c.xlsx", "base64": result["files"][2]}],
)
assert "error" not in edited, edited.get("error")
with zipfile.ZipFile(io.BytesIO(base64.b64decode(edited["files"][0]))) as archive:
    assert b"<f>2+3</f>" in archive.read("xl/worksheets/sheet1.xml")
if workbook_pack:
    print("PASS: official Excel skill recalculated the edited workbook")
missing = run({"outputs": ["a.docx"]}, key)
assert "No such file" in missing.get("error", ""), missing.get("error")
failed = run({"commands": [["bash", "-c", "exit 7"]], "outputs": []}, key)
assert "退出码 7" in failed.get("error", ""), failed.get("error")
collision = run({"files": [{"name": "same", "content": "a"}] * 2, "outputs": ["same"]}, key)
assert "文件重名" in collision.get("error", "") and "files" not in collision
link = run({"commands": [["ln", "-s", "/etc/hosts", "link"]], "outputs": ["link"]}, key)
assert link.get("error") and "files" not in link
literal = "a 'b' $(echo expanded); c"
args = run({"commands": [["echo", literal]] * 12, "outputs": []}, key)
assert args["log"] == ["echo\n" + literal] * 12, args.get("error")
large = run({"commands": [["python3", "-c", "print('中'*2000)"]], "outputs": []}, key)
assert "error" not in large, large.get("error")
assert "显示前 2000 字节 / 共 6001 字节" in large["log"][0], large["log"]
assert large["log"][0].endswith(
    "[输出已截断：显示前 2000 字节 / 共 6001 字节；完整输出已保存为 "
    "command-output-1.log，可在后续 run_skill 中用 inputs 读取]"
), large["log"]
assert [spill["name"] for spill in large["spills"]] == ["command-output-1.log"], large["spills"]
assert base64.b64decode(large["spills"][0]["base64"]) == ("中" * 2000 + "\n").encode()
readback = run(
    {"commands": [["wc", "-c", "command-output-1.log"]], "outputs": []},
    key,
    inputs=[{"name": "command-output-1.log", "base64": large["spills"][0]["base64"]}],
)
assert "error" not in readback, readback.get("error")
assert readback["log"][0].split() == ["wc", "6001", "command-output-1.log"], readback["log"]
for url in ("http://example.org/", "https://127.0.0.1/", "https://169.254.169.254/"):
    bad = run({"webUrl": url, "outputs": ["page.png"]}, key)
    assert "公网 HTTPS" in bad.get("error", ""), bad.get("error")
print("PASS: authentication, aiod, isolation, package, Office, PDF, argv and limits")
if "--web" in sys.argv:
    page = run({
        "webUrl": "https://www.gov.cn/",
        "commands": [["python3", "-c",
            "from pathlib import Path; from PIL import Image; "
            "assert not Path('/https.sock').exists(); "
            "assert '中国政府网' in Path('page.html').read_text(); "
            "im=Image.open('page.png'); assert im.size==(1366,768); im.verify()"]],
        "outputs": ["page.png"],
    }, key)
    assert "error" not in page, page.get("error")
    assert base64.b64decode(page["files"][0]).startswith(b"\x89PNG")
    print("PASS: HTTPS capture, isolated offline processing, PNG")
