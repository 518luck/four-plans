#!/bin/sh
# Wrangler 4.147 uses "build --load -t TAG" and later lists containers by image.
set -eu
case "${1-}:${2-}:${3-}:${4-}" in
  build:--load:-t:cloudflare-dev/skillsandbox-sandbox-*:*)
    tag=$4
    shift
    exec docker build --label "io.four-plans.temporary=$FOUR_PLANS_TASK" \
      --label "io.four-plans.build-tag=$tag" "$@" ;;
  ps:-a:--filter:ancestor=*)
    exec docker "$@" --filter "name=^/workerd-$FOUR_PLANS_TASK-SkillSandbox-" ;;
esac
exec docker "$@"
