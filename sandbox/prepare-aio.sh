#!/bin/bash
# Stage the official Linux x86-64 daemon and the Debian Bookworm relay alongside
# runner.py. Never run downloaded code on the host before verifying it.
set -eu
cd "$(dirname "$0")"
mkdir -m 0755 aio
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
fetch() {
  curl -qfsSL --retry 2 --max-time 120 "$1" -o "$tmp/$2"
  echo "$3  $tmp/$2" | sha256sum -c -
}
fetch https://aio-static.tos-cn-beijing.volces.com/v1.1.0/linux-x86_64/aiod aiod \
  1fec4cded50fc1dd1178f1e9abbedace5f48105d02fa679abb2c3ca25d6af833
fetch https://deb.debian.org/debian/pool/main/s/socat/socat_1.7.4.4-2_amd64.deb socat.deb \
  2bf3094e16ce0aab245193eb6b7cb6b6e086f68d321b757e2090901b4cd7f826
fetch https://deb.debian.org/debian/pool/main/t/tcp-wrappers/libwrap0_7.6.q-32_amd64.deb wrap.deb \
  cbce2669a3ba4d74cfdc52b14f38014893e23d85a33d109a3422c342eefc55f8
dpkg-deb -x "$tmp/socat.deb" "$tmp/deb"
dpkg-deb -x "$tmp/wrap.deb" "$tmp/deb"
install -m 0755 "$tmp/aiod" "$tmp/deb/usr/bin/socat" aio/
install -m 0644 "$tmp/deb/usr/lib/x86_64-linux-gnu/libwrap.so.0" runner.py web.py aio/
