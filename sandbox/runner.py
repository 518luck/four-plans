"""Runs only inside the disposable container, with /workspace as the cwd."""

import base64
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


def command(argv):
    # aiod accepts Bash, while run_skill takes literal argv, including empty strings.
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


def execute(request, log):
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
        log.append(command(argv))
    files = []
    total = 0
    for name in job["outputs"]:
        data = output(name)
        total += len(data)
        if total > 6 * MB:
            raise ValueError("每条回复最多交付 6 MB")
        files.append(base64.b64encode(data).decode())
    return files


if __name__ == "__main__":
    result = {"log": []}
    try:
        result["files"] = execute(json.load(sys.stdin), result["log"])
    except (OSError, ValueError, KeyError, TypeError) as error:
        result["error"] = str(error)[:2000]
    print(json.dumps(result, ensure_ascii=False))
