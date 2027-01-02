"""Runs only inside the disposable container, with /workspace as the cwd."""

import base64
import codecs
import json
import os
from pathlib import Path
import shlex
import stat
import subprocess
import sys
import time
from urllib.request import Request, urlopen

MB = 1024 * 1024
PREVIEW_BYTES = 2000
CAPTURE_PATH = "/tmp/.four-plans-output"


def relative(name, nested=False):
    if (not nested and "/" in name) or "\\" in name or any(
        part in ("", ".", "..") for part in name.split("/")
    ):
        raise ValueError("文件路径无效")
    return Path(name)


def aio(endpoint, **body):
    request = Request(
        "http://127.0.0.1:18091/v1/" + endpoint,
        data=json.dumps(body, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urlopen(request, timeout=90) as response:
        result = json.load(response)
    if not result.get("success"):
        raise ValueError(result.get("message") or "AIO 请求失败")
    return result["data"]


def write(path, content, encoding="utf-8"):
    # All inputs are staged before the first command. Reject collisions rather
    # than allowing the file API to replace a skill resource.
    if path.exists():
        raise ValueError(f"文件重名：{path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    aio("file/write", file=str(path.absolute()), content=content, encoding=encoding)


def start_aio():
    # The daemon shares only this job's loopback interface and dies with PID 1.
    daemon = subprocess.Popen(
        ["/opt/aio/aiod", "start", "--host", "127.0.0.1"],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(100):
        if daemon.poll() is not None:
            break
        try:
            with urlopen("http://127.0.0.1:18091/health", timeout=1) as response:
                if json.load(response).get("status") == "healthy":
                    return
        except OSError:
            pass
        time.sleep(0.05)
    raise ValueError("AIO Sandbox 启动失败")


def spill_state(options):
    if not isinstance(options, dict):
        raise ValueError("spill 参数必须是对象")
    state = {}
    for name, limit in (("bytes", MB), ("files", 8)):
        value = options.get(name, limit)
        if type(value) is not int or value < 0:
            raise ValueError(f"spill.{name} 必须是非负整数")
        state[name] = min(value, limit)
    start = options.get("start", 1)
    if type(start) is not int or start < 1:
        raise ValueError("spill.start 必须是大于等于 1 的整数")
    state["start"] = start
    return state


def decode(data):
    # Drop a trailing sequence split by the 2000-byte cut instead of failing.
    return codecs.getincrementaldecoder("utf-8")(errors="replace").decode(
        data, final=False
    )


def complete(data):
    # Saved output must not end in the middle of a UTF-8 character.
    decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
    decoder.decode(data, final=False)
    pending, _ = decoder.getstate()
    return data[: len(data) - len(pending)]


def truncation(total, saved, name):
    prefix = f"[输出已截断：显示前 {PREVIEW_BYTES} 字节 / 共 {total} 字节；"
    if saved == total:
        return prefix + f"完整输出已保存为 {name}，可在后续 run_skill 中用 inputs 读取]"
    if saved:
        return prefix + (
            f"完整输出超过本次回复的保存上限，已保存前 {saved} 字节为 {name}，"
            "可在后续 run_skill 中用 inputs 读取]"
        )
    return prefix + "完整输出未保存（本次回复的输出保存额度已用完）]"


def command(argv, state=None, spills=None):
    # aiod accepts Bash, while run_skill takes literal argv, including empty strings.
    if state is None:
        data = aio(
            "bash/exec",
            command="exec -- " + shlex.join(argv),
            exec_dir="/workspace",
            session_id="job",
            max_output_length=65536,
        )
        if data["offset"] + data["stderr_offset"] > 65536:
            raise ValueError("命令输出超过 64 KB，请减少打印内容")
        message = (data.get("output") or "").strip()[:2000]
        code = data["exit_code"]
        if data["status"] != "completed" or code != 0:
            raise ValueError(f"退出码 {code}，{message}")
        return argv[0][:128] + ("\n" + message if message else " 执行成功")
    path = Path(CAPTURE_PATH)
    if spills is None:
        spills = []
    try:
        data = aio(
            "bash/exec",
            command=shlex.join(
                [
                    "bash", "-c", 'out=$1; shift; exec "$@" >"$out" 2>&1',
                    "_", str(path), *argv,
                ]
            ),
            exec_dir="/workspace",
            session_id="job",
        )
        try:
            with path.open("rb") as file:
                total = os.fstat(file.fileno()).st_size
                preview = decode(file.read(PREVIEW_BYTES)).strip()
                saved = b""
                if (
                    total > PREVIEW_BYTES
                    and state["files"] > 0
                    and state["bytes"] > 0
                ):
                    file.seek(0)
                    saved = complete(file.read(min(total, state["bytes"])))
        except FileNotFoundError:
            # The redirect never created a file, so fall back to aiod's output.
            content = (data.get("output") or "").encode()
            total = len(content)
            preview = decode(content[:PREVIEW_BYTES]).strip()
            saved = b""
            if total > PREVIEW_BYTES and state["files"] > 0 and state["bytes"] > 0:
                saved = complete(content[: min(total, state["bytes"])])
    finally:
        path.unlink(missing_ok=True)
    name = ""
    if total > PREVIEW_BYTES and saved:
        name = f"command-output-{state['start']}.log"
        state["start"] += 1
        state["files"] -= 1
        state["bytes"] -= len(saved)
        spills.append({"name": name, "base64": base64.b64encode(saved).decode()})
    annotation = truncation(total, len(saved), name) if total > PREVIEW_BYTES else ""
    code = data["exit_code"]
    if data["status"] != "completed" or code != 0:
        raise ValueError(
            f"退出码 {code}，{preview}" + ("\n" + annotation if annotation else "")
        )
    message = "\n".join(part for part in (preview, annotation) if part)
    return argv[0][:128] + ("\n" + message if message else " 执行成功")


def output(name):
    # Keep a bounded no-follow read of the same descriptor after running user code.
    fd = os.open(relative(name), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as file:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError(f"只能交付普通文件：{name}")
        data = file.read(MB + 1)
    if not data:
        raise ValueError(f"空文件：{name}")
    if len(data) > MB:
        raise ValueError(f"文件超过 1 MB：{name}")
    return data


def execute(request, log, spills):
    state = spill_state(request["spill"]) if "spill" in request else None
    pack = request.get("pack")
    job = request["job"]
    start_aio()
    if "webUrl" in job:
        page = json.loads(Path("/capture.json").read_bytes())
        for name in ("page.html", "page.png"):
            write(Path(name), page[name], "base64")
        log.append("网页已保存为 page.html 和 page.png，仅加载指定域名的资源")
    if pack:
        write(Path("SKILL.md"), pack["markdown"])
        for file in pack["files"]:
            write(
                relative(file["path"], nested=True),
                file["base64"], "base64",
            )
    # The Worker resolves these bytes from the current turn or session only.
    for file in request.get("inputs", []):
        write(relative(file["name"]), file["base64"], "base64")
    for file in job.get("files", []):
        if file["name"] == "SKILL.md":
            raise ValueError("文件重名：SKILL.md")
        write(relative(file["name"]), file["content"])
    for argv in job.get("commands", []):
        log.append(command(argv, state, spills))
    files = []
    total = 0
    for name in job["outputs"]:
        data = output(name)
        total += len(data)
        if total > 6 * MB:
            raise ValueError("每条回复最多交付 6 MB")
        files.append(base64.b64encode(data).decode())
    return files


def run(request):
    spill = isinstance(request, dict) and "spill" in request
    log, spills = [], []
    try:
        files = execute(request, log, spills)
        result = {"log": log, "files": files}
    except (OSError, ValueError, KeyError, TypeError) as error:
        result = {"log": log, "error": str(error)[:4000 if spill else 2000]}
    if not spill:
        return result
    if "error" in result:
        return {"log": log, "spills": spills, "error": result["error"]}
    return {"log": log, "files": result["files"], "spills": spills}


if __name__ == "__main__":
    result = {"log": []}
    try:
        result = run(json.load(sys.stdin))
    except (OSError, ValueError, KeyError, TypeError) as error:
        result["error"] = str(error)[:2000]
    print(json.dumps(result, ensure_ascii=False))
