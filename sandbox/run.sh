#!/bin/bash
# webhook writes a unique request file on /run and deletes it after this call.
set -eu
unset JOB_KEY
# activate.sh uses this lock to switch the image and scripts together.
# Hold it through both containers and cleanup, including the capture phase.
exec 9>run.lock
if ! flock -n 9; then
  echo '{"log":[],"error":"技能沙盒正在执行其他任务，请稍后重试"}'
  exit 0
fi

run_id=$(cat /proc/sys/kernel/random/uuid)
cidfile="$PWD/$run_id.cid"
socket="$PWD/$run_id.sock"
page="$PWD/$run_id.page"
image=$(cat /etc/four-plans-skills/image)
aio=/opt/four-plans-skills/aio
cleanup() {
  if [[ -n ${relay:-} ]]; then
    kill -- "-$relay" 2>/dev/null || true
    wait "$relay" 2>/dev/null || true
    unset relay
  fi
  if [[ -s "$cidfile" ]]; then
    cid=$(cat "$cidfile")
    if [[ "$cid" =~ ^[0-9a-f]{64}$ ]]; then
      # --rm handles normal exit. A timed out Docker client may leave the job running.
      docker rm -f "$cid" >/dev/null 2>&1 || true
      logger -t four-plans-skills "run=$run_id container=$cid image=$image"
    fi
  fi
  rm -f -- "$socket" "$cidfile"
}
trap 'cleanup; rm -f -- "$page"' EXIT

# Both phases share the deadline. Neither gets a network interface or host credentials.
container() {
  local script=$1
  shift
  (( SECONDS < 90 )) || return 124
  timeout -k 2s "$((90-SECONDS))s" docker run --rm --init -i --pull=never --cidfile "$cidfile" \
    --label "four-plans.run=$run_id" --network none --read-only --user 65534:65534 \
    --cap-drop ALL --security-opt no-new-privileges --pids-limit 128 \
    --cpus 2 --memory 1280m --memory-swap 1280m --ulimit nofile=512:512 \
    --tmpfs /workspace:rw,nosuid,nodev,size=96m,mode=1777 \
    --tmpfs /tmp:rw,nosuid,nodev,size=160m,mode=1777 \
    "$@" --mount "type=bind,src=$aio,dst=/opt/aio,readonly" \
    -e HOME=/tmp -e UserInstallation=file:///tmp/lo-profile \
    -e PYTHONDONTWRITEBYTECODE=1 -w /workspace \
    "$image" python3 -I "/opt/aio/$script" 2>/dev/null
}

# Only the fixed capture program can reach one DNS-pinned public IPv4 on port 443.
if ! target=$(timeout 5 python3 -I "$aio/web.py" resolve < "$SKILL_JOB" 2>/dev/null); then
  echo '{"log":[],"error":"网页地址无效或解析失败，仅允许公网 HTTPS 网站的 443 端口"}'
  exit 0
fi
inputs=()
if [[ -n "$target" ]]; then
  ip=${target%% *}
  setsid "$aio/socat" -T 35 "UNIX-LISTEN:$socket,mode=0666,fork,max-children=16" \
    "TCP4:$ip:443,connect-timeout=8" 9>&- </dev/null >/dev/null 2>&1 &
  relay=$!
  for i in {1..100}; do
    [[ -S "$socket" ]] && break
    sleep 0.01
  done
  set -o pipefail
  if ! container web.py --mount "type=bind,src=$socket,dst=/https.sock,readonly" \
      <<<"${target#* }" | head -c 8388608 > "$page"; then
    echo '{"log":[],"error":"网页抓取失败，请检查网址、证书或同域资源，稍后重试"}'
    exit 0
  fi
  cleanup
  chmod 0444 "$page"
  inputs=(--mount "type=bind,src=$page,dst=/capture.json,readonly")
fi

# Bound output before webhook buffers it. Matches SANDBOX_RESPONSE_MAX_BYTES
# in cloudflare/src/skillSandbox.ts (deliverables 6 MiB + spills 1 MiB).
set +e
container runner.py "${inputs[@]}" < "$SKILL_JOB" | head -c 10485760
status=${PIPESTATUS[0]}
if [[ $status == 124 || $status == 137 ]]; then
  echo '{"log":[],"error":"沙盒执行超时或内存不足，请精简命令或分批生成文件"}'
elif [[ $status != 0 ]]; then
  echo '{"log":[],"error":"技能沙盒启动或执行失败"}'
fi
