#!/bin/bash
# Run inside the verified private staging directory with deploy.lock already held.
set -euo pipefail
root=/opt/four-plans-skills
config=/etc/four-plans-skills
key=$1
id=$2
release=$3
current=$4
mode=$5
tag="four-plans-skills:office-${key:0:20}"
active=none
if [[ -f "$config/image" ]]; then active=$(cat "$config/image"); fi
[[ $current == "$active" ]] || { echo '在线版本已变化，请重新发布' >&2; exit 1; }

if [[ -d oci ]]; then
  start=$EPOCHREALTIME
  mkdir -p oci/blobs
  tar -C oci -cf - oci-layout index.json blobs | docker image load
  awk -v t="$start" -v end="$EPOCHREALTIME" 'BEGIN {printf "镜像加载 %.2fs\n", end-t}'
else
  echo '镜像命中，跳过加载'
fi
[[ $(docker image inspect -f '{{.Id}} {{.Os}}/{{.Architecture}} {{index .Config.Labels "io.four-plans.image"}}' "$tag") == "$id linux/amd64 $key" ]]
printf '%s\n' "$id" > image
runtime=(aio/runner.py aio/web.py run.sh)
support=(deploy/activate.sh deploy/check.py deploy/vendor.json)

# The launcher holds run.lock from before reading the image ID until cleanup.
switch_release() {
  local source=$1 file
  for file in "${runtime[@]}" "${support[@]}"; do
    if [[ -f "$source/$file" ]]; then
      cp -p "$source/$file" "$root/$file.next"
      mv -f "$root/$file.next" "$root/$file"
    else
      # Only possible on rollback to an installation without deployment metadata.
      if [[ -f "$root/$file" ]]; then rm -- "$root/$file"; fi
    fi
  done
  if [[ -f "$source/image" ]]; then
    cp -p "$source/image" "$config/image.next"
    mv -f "$config/image.next" "$config/image"
  elif [[ -f "$config/image" ]]; then
    rm -- "$config/image"
  fi
}

rollback() {
  echo "沙盒检查未通过，恢复 $previous" >&2
  flock 9
  switch_release "$previous"
  flock -u 9
  echo "已恢复 $active" >&2
}

if [[ $mode == update ]]; then
  start=$EPOCHREALTIME
  exec 9>/run/four-plans-skills/run.lock
  flock -w 110 9
  previous=$(mktemp -d "$root/rollback.XXXXXXXX")
  echo "Previous release: $previous ($active)"
  mkdir -p "$root/deploy" "$previous/aio"
  cp -p "$root"/aio/{runner.py,web.py} "$previous/aio/"
  cp -a "$root/run.sh" "$root/deploy" "$previous/"
  if [[ -f "$config/image" ]]; then cp -p "$config/image" "$previous/"; fi
  chmod 0644 aio/{runner.py,web.py}
  chmod 0755 run.sh
  trap rollback EXIT
  trap 'exit 130' HUP INT TERM
  switch_release "$PWD"
  flock -u 9
  awk -v t="$start" -v end="$EPOCHREALTIME" 'BEGIN {printf "等待任务和切换 %.2fs\n", end-t}'
else
  echo '版本一致，跳过备份和切换'
fi

start=$EPOCHREALTIME
python3 deploy/check.py --office deploy/vendor.json
curl -fsS --max-time 5 http://127.0.0.1:18380/ready >/dev/null
cmp image "$config/image"
for file in "${runtime[@]}" "${support[@]}"; do cmp "$file" "$root/$file"; done
trap - EXIT HUP INT TERM
awk -v t="$start" -v end="$EPOCHREALTIME" 'BEGIN {printf "完整自检 %.2fs\n", end-t}'
echo "Verified ${release:0:20} $tag $id"
