"""Runs only inside the disposable container, with /workspace as the cwd."""

import base64
import json
import os
from pathlib import Path
import stat
import subprocess
import sys

MB = 1024 * 1024


def relative(name, nested=False):
    if (not nested and "/" in name) or "\\" in name or any(
        part in ("", ".", "..") for part in name.split("/")
    ):
        raise ValueError("文件路径无效")
    return Path(name)


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with path.open("xb") as file:
            file.write(data)
    except FileExistsError:
        raise ValueError(f"文件重名：{path}") from None


def command(argv):
    with subprocess.Popen(
        argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT
    ) as process:
        data = process.stdout.read(65537)
        if len(data) > 65536:
            process.kill()
            raise ValueError("命令输出超过 64 KB，请减少打印内容")
        code = process.wait()
    message = data.decode(errors="replace").strip()[:2000]
    if code:
        raise ValueError(f"退出码 {code}，{message}")
    return argv[0][:128] + ("\n" + message if message else " 执行成功")


def output(name):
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
    if pack:
        write(Path("SKILL.md"), pack["markdown"].encode())
        for file in pack["files"]:
            write(
                relative(file["path"], nested=True),
                base64.b64decode(file["base64"], validate=True),
            )
    for file in job.get("files", []):
        if file["name"] == "SKILL.md":
            raise ValueError("文件重名：SKILL.md")
        write(relative(file["name"]), file["content"].encode())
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
