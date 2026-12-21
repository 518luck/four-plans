"""Publish one verified amd64 release to the private Docker engine on jd."""

import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile
from time import monotonic

SSH = ["ssh", "-T", "-o", "BatchMode=yes", "jd"]
ROOT = "/opt/four-plans-skills"
ENGINE = f"""
set -euo pipefail
cd {ROOT}
export PATH="$PWD/docker:$PATH" DOCKER_HOST=unix:///run/four-plans-engine/docker.sock
export CONTAINERD_ADDRESS=/run/four-plans-engine/exec/containerd/containerd.sock CONTAINERD_NAMESPACE=moby
"""
FILES = {
    "aio/runner.py": "sandbox/runner.py",
    "aio/web.py": "sandbox/web.py",
    "run.sh": "sandbox/run.sh",
    "deploy/activate.sh": "sandbox/activate.sh",
    "deploy/check.py": "sandbox/check.py",
    "deploy/vendor.json": "cloudflare/office/vendor.json",
}
MIB = 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checksums(files):
    return "".join(f"{value}  {name}\n" for name, value in files.items())


def snapshot(tmp):
    # This directory is the entire build context. New COPY inputs must be listed here.
    context = tmp / "context"
    context.mkdir()
    inputs = {}
    for name in (".dockerignore", "Dockerfile"):
        path = context / name
        shutil.copyfile(Path("cloudflare") / name, path)
        inputs[name] = digest(path.read_bytes())
    files = {}
    for name, source in FILES.items():
        path = tmp / name
        path.parent.mkdir(exist_ok=True)
        shutil.copyfile(source, path)
        files[name] = digest(path.read_bytes())
    return digest(checksums(inputs).encode()), files


def remote(script):
    return SSH + ["bash -c " + shlex.quote(ENGINE + script)]


def inspect(tag):
    script = """
for service in four-plans-engine four-plans-skills; do systemctl is-active --quiet "$service"; done
if [[ -f /etc/four-plans-skills/image ]]; then cat /etc/four-plans-skills/image; else echo none; fi
docker image inspect -f '{{.Id}} {{index .Config.Labels "io.four-plans.image"}}' TAG 2>/dev/null || echo none
for file in FILES; do if [[ -f $file ]]; then sha256sum "$file"; fi; done
ctr content ls -q
""".replace("TAG", tag).replace("FILES", " ".join(FILES))
    current, cached, *lines = subprocess.check_output(remote(script), text=True).splitlines()
    if current != "none" and not re.fullmatch("sha256:[a-f0-9]{64}", current):
        raise SystemExit("线上镜像 ID 无效")
    files = {}
    for line in lines:
        if "  " in line:
            sha, name = line.split("  ", 1)
            files[name] = sha
    return current, cached, files, {line for line in lines if line.startswith("sha256:")}


def build(tmp, key, tag):
    args = [
        "docker", "buildx", "build", "--platform", "linux/amd64", "--provenance=false",
        "--progress=plain", "--label", f"io.four-plans.image={key}",
        "--label", "io.four-plans.keep=production", "-t", tag,
        "--output", f"type=oci,tar=false,dest={tmp}/oci", str(tmp / "context"),
    ]
    start = monotonic()
    export = None
    with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as proc:
        for line in proc.stdout:
            if "exporting to oci image format" in line and export is None:
                export = monotonic()
            print(line, end="")
        if proc.wait():
            raise SystemExit("BuildKit 构建失败")
    end = monotonic()
    if export is None:
        print(f"构建含压缩导出 {end-start:.2f}s")
    else:
        print(f"构建 {export-start:.2f}s，BuildKit 分层压缩及导出 {end-export:.2f}s，跳过整包压缩")


def missing_blobs(tmp, existing):
    oci = tmp / "oci"
    manifest, = json.loads((oci / "index.json").read_bytes())["manifests"]
    image = manifest["digest"]
    if not re.fullmatch("sha256:[0-9a-f]{64}", image):
        raise SystemExit("无效的 OCI 清单摘要")
    config = json.loads((oci / "blobs" / image.replace(":", "/")).read_bytes())
    layers = config["layers"]
    reused = [layer for layer in layers if layer["digest"] in existing]
    print(f"镜像层命中 {len(reused)}/{len(layers)}，复用 {sum(i['size'] for i in reused)/MIB:.2f} MiB")
    upload = {f"oci/{name}": digest((oci / name).read_bytes()) for name in ("index.json", "oci-layout")}
    for item in [manifest, config["config"], *layers]:
        sha = item["digest"]
        if sha not in existing:
            upload["oci/blobs/" + sha.replace(":", "/")] = sha.removeprefix("sha256:")
    return image, upload


def upload(tmp, paths, dest):
    # Stream a plain tar. BuildKit already gzip-compressed each layer.
    total = sum((tmp / name).stat().st_size for name in paths)
    print(f"待上传 {total:,} B，文件 " + ", ".join(n for n in paths if not n.startswith("oci/")))
    start = last = monotonic()
    sent = 0
    with subprocess.Popen(["tar", "--format=ustar", "-cf", "-", *paths], cwd=tmp, stdout=subprocess.PIPE,
                          env={**os.environ, "COPYFILE_DISABLE": "1"}) as tar:
        while chunk := tar.stdout.read(256 * 1024):
            dest.write(chunk)
            sent += len(chunk)
            now = monotonic()
            if now - last >= 3:
                print(f"上传 {min(99, sent*100//total)}%  {sent/MIB:.2f} MiB  {sent/MIB/(now-start):.2f} MiB/s")
                last = now
        if tar.wait():
            raise SystemExit("tar 归档失败")
    return sent


def deploy(tmp):
    key, files = snapshot(tmp)
    tag = f"four-plans-skills:office-{key[:20]}"
    current, cached, live, existing = inspect(tag)
    transfer = {name: sha for name, sha in files.items() if live.get(name) != sha}
    if re.fullmatch("sha256:[0-9a-f]{64} " + key, cached):
        image = cached.split()[0]
        print(f"镜像命中 {tag}，跳过构建、压缩和镜像传输")
    else:
        build(tmp, key, tag)
        image, blobs = missing_blobs(tmp, existing)
        transfer.update(blobs)
    release = digest((image + "\n" + checksums(files)).encode())
    print(f"版本 {release[:20]}  {image}")
    receive = ""
    if transfer:
        manifest = checksums(transfer).encode()
        (tmp / "upload.sha256").write_bytes(manifest)
        receive = f"""
tar -xf -
echo RECEIVED
echo '{digest(manifest)}  upload.sha256' | sha256sum --quiet -c -
sha256sum --quiet -c upload.sha256
"""
    # Keep the lock through staging and verification. Recheck the planned release
    # under that lock before executing any uploaded code.
    script = f"""
umask 077
exec 8>/run/four-plans-skills/deploy.lock
flock -n 8 || {{ echo '另一项沙盒发布正在运行' >&2; exit 1; }}
root=$PWD
stage=$(mktemp -d "$root/.upload.XXXXXXXX")
trap 'rm -r -- "$stage"' EXIT
cd "$stage"
mkdir -p aio deploy
{receive}
for file in {" ".join(files)}; do
    if [[ ! -f "$file" ]]; then cp "$root/$file" "$file"; fi
done
test "$( (echo {image}; sha256sum {" ".join(files)}) | sha256sum | cut -d' ' -f1)" = {release}
bash deploy/activate.sh {key} {image} {release} {current} {"update" if transfer or current != image else "verify"}
"""
    start = monotonic()
    with subprocess.Popen(remote(script), stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        if transfer:
            sent = upload(tmp, [*transfer, "upload.sha256"], proc.stdin)
        else:
            print("文件命中，跳过上传 0 B")
        proc.stdin.close()
        for line in proc.stdout:
            if transfer and line == b"RECEIVED\n":
                elapsed = monotonic() - start
                rate = sent / elapsed
                speed = f"{rate/MIB:.2f} MiB/s" if rate >= MIB else f"{rate/1024:.1f} KiB/s"
                print(f"上传 100%  SSH 输入 {sent:,} B  {speed}  {elapsed:.2f}s")
            else:
                print(line.decode(), end="")
        if proc.wait():
            raise SystemExit("沙盒发布未通过，请核实远端版本")


if __name__ == "__main__":
    start = monotonic()
    with tempfile.TemporaryDirectory(prefix="four-plans-release-") as directory:
        deploy(Path(directory))
    print(f"总耗时 {monotonic()-start:.2f}s")
