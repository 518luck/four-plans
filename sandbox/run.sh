#!/bin/bash
# webhook writes a unique request file on /run and deletes it after this call.
set -eu
unset JOB_KEY
exec 9>run.lock
if ! flock -n 9; then
  echo '{"log":[],"error":"技能沙盒正在执行其他任务，请稍后重试"}'
  exit 0
fi

run_id=$(cat /proc/sys/kernel/random/uuid)
cidfile="$PWD/$run_id.cid"
cleanup() {
  if [[ -s "$cidfile" ]]; then
    cid=$(cat "$cidfile")
    if [[ "$cid" =~ ^[0-9a-f]{64}$ ]]; then
      # --rm handles normal exit. A timed out Docker client may leave the job running.
      docker rm -f "$cid" >/dev/null 2>&1 || true
      logger -t four-plans-skills "run=$run_id container=$cid image=$image"
    fi
    rm -f -- "$cidfile"
  fi
}
trap cleanup EXIT
image=$(cat /etc/four-plans-skills/image)

# No part of the submitted job is a host command, flag, image or mount.
# Bound the output before webhook buffers it, even if a child writes to PID 1's stdout.
set +e
timeout -k 2s 90s docker run --rm -i --pull=never --cidfile "$cidfile" \
  --label "four-plans.run=$run_id" --network none --read-only --user 65532:65532 \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 128 \
  --cpus 1 --memory 768m --memory-swap 768m --ulimit nofile=512:512 \
  --tmpfs /workspace:rw,nosuid,nodev,size=96m,mode=1777 \
  --tmpfs /tmp:rw,nosuid,nodev,size=160m,mode=1777 \
  --mount type=bind,src=/opt/four-plans-skills/runner.py,dst=/runner.py,readonly \
  -e HOME=/tmp -e UserInstallation=file:///tmp/lo-profile \
  -e PYTHONDONTWRITEBYTECODE=1 -w /workspace \
  "$image" python3 -I /runner.py < "$SKILL_JOB" 2>/dev/null | head -c 8519680
status=${PIPESTATUS[0]}
if [[ $status == 124 || $status == 137 ]]; then
  echo '{"log":[],"error":"沙盒执行超时或内存不足，请精简命令或分批生成文件"}'
elif [[ $status != 0 ]]; then
  echo '{"log":[],"error":"技能沙盒启动或执行失败"}'
fi
