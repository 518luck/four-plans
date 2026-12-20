"""Resolve a requested public HTTPS destination once, outside the offline container."""

import base64
import ipaddress
import json
from pathlib import Path
import re
import socket
import subprocess
import sys
from urllib.parse import urlsplit


def destination(url):
    if not isinstance(url, str) or len(url) > 4096 or re.search(r"[\s\x00-\x1f\x7f\\]", url):
        raise ValueError
    parts = urlsplit(url)
    host = parts.hostname or ""
    if (
        parts.scheme != "https"
        or parts.port not in (None, 443)
        or parts.username is not None
        or not re.fullmatch(r"(?:[a-zA-Z0-9-]+\.)+[a-zA-Z][a-zA-Z0-9-]*", host)
    ):
        raise ValueError
    address = ipaddress.IPv4Address(socket.gethostbyname(host + "."))
    if not address.is_global or address.is_multicast or address.is_reserved:
        raise ValueError
    return address


def capture(url):
    # This container receives only the URL. Chromium still checks its certificate.
    host = urlsplit(url).hostname
    with subprocess.Popen(
        ["/opt/aio/socat", "TCP4-LISTEN:8443,bind=127.0.0.1,reuseaddr,fork",
         "UNIX-CONNECT:/https.sock"],
        env={"LD_LIBRARY_PATH": "/opt/aio"}, stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    ) as relay:
        try:
            with open("page.html", "xb") as html:
                result = subprocess.run(
                    ["chromium-headless-shell", "--no-sandbox", "--disable-dev-shm-usage",
                     "--disable-gpu", "--disable-quic", "--disable-background-networking",
                     "--window-size=1366,768", "--timeout=32000",
                     f"--host-resolver-rules=MAP {host} 127.0.0.1:8443, MAP * ~NOTFOUND",
                     "--dump-dom", "--screenshot=page.png", url],
                    stdin=subprocess.DEVNULL, stdout=html, stderr=subprocess.DEVNULL,
                    timeout=40,
                )
        finally:
            relay.terminate()
    if result.returncode or not Path("page.png").is_file() or Path("page.html").stat().st_size <= 40:
        raise ValueError("网页加载失败，请确认地址、证书和同域访问条件")
    files = {}
    for name in ("page.html", "page.png"):
        if Path(name).stat().st_size > 2 * 1024 * 1024:
            raise ValueError("页面过大")
        files[name] = base64.b64encode(Path(name).read_bytes()).decode()
    print(json.dumps(files))


if __name__ == "__main__":
    if sys.argv[1:] == ["resolve"]:
        job = json.load(sys.stdin)["job"]
        if "webUrl" in job:
            url = job["webUrl"]
            print(destination(url), url)
    else:
        capture(sys.stdin.read().strip())
