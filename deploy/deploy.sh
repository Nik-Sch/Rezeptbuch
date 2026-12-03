#!/bin/sh
# Forced command of the CI deploy key: deploys the image tag given as the ssh command.
# Wrapped in main() so the shell has parsed it all before `git reset` may rewrite this file.
set -eu

main() {
  TAG="${SSH_ORIGINAL_COMMAND:-}"
  case "$TAG" in *[!0-9a-f]* | "") echo "usage: <commit sha>" >&2; exit 1 ;; esac

  cd "$(dirname "$0")/.."
  PREV="$(cat .deployed-tag 2>/dev/null || true)"
  git fetch -q origin main
  git reset -q --hard origin/main

  export TAG
  docker compose pull api ui rezeptbuch
  docker compose up -d --remove-orphans --wait
  echo "$TAG" > .deployed-tag

  # Keep only the current and previous tag (previous = instant rollback).
  for svc in api ui proxy; do
    repo="ghcr.io/nik-sch/rezeptbuch-$svc"
    docker image ls "$repo" --format '{{.Tag}}' \
      | grep -vxE "$TAG|${PREV:-none}" \
      | xargs -r -I{} docker image rm "$repo:{}" || true
  done
  docker image prune -f
}

main
exit
