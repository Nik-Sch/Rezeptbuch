#!/bin/sh
# Forced command of the CI deploy key. The ssh command is "<commit sha>" (deploy everything
# from main) or "<commit sha> beta" (only the ui-beta container, served on beta.* hosts).
# Wrapped in main() so the shell has parsed it all before `git reset` may rewrite this file.
set -eu

usage() { echo "usage: <commit sha> [beta]" >&2; exit 1; }

main() {
  # split the ssh command into words, without globbing
  set -f
  # shellcheck disable=SC2086
  set -- ${SSH_ORIGINAL_COMMAND:-}
  [ $# -eq 1 ] || { [ $# -eq 2 ] && [ "$2" = beta ]; } || usage
  SHA="$1"
  case "$SHA" in *[!0-9a-f]* | "") usage ;; esac

  cd "$(dirname "$0")/.."
  PREV="$(cat .deployed-tag 2>/dev/null || true)"
  PREV2="$(cat .deployed-prev-tag 2>/dev/null || true)"
  BETA_PREV="$(cat .deployed-beta-tag 2>/dev/null || true)"

  if [ $# -eq 2 ]; then
    export TAG="${PREV:-main}" BETA_TAG="$SHA"
    docker compose pull ui-beta
    docker compose up -d --no-deps --wait ui-beta
    echo "$SHA" > .deployed-beta-tag
    keep="$TAG|${PREV2:-none}|$BETA_TAG|${BETA_PREV:-none}"
  else
    git fetch -q origin main
    git reset -q --hard origin/main
    export TAG="$SHA" BETA_TAG="${BETA_PREV:-main}"
    docker compose pull api ui rezeptbuch
    docker compose up -d --remove-orphans --wait
    echo "$TAG" > .deployed-tag
    echo "${PREV:-}" > .deployed-prev-tag
    keep="$TAG|${PREV:-none}|$BETA_TAG"
  fi

  # Keep only the current and previous tag of each channel (previous = instant rollback).
  for svc in api ui proxy; do
    repo="ghcr.io/nik-sch/rezeptbuch-$svc"
    docker image ls "$repo" --format '{{.Tag}}' \
      | grep -vxE "$keep" \
      | xargs -r -I{} docker image rm "$repo:{}" || true
  done
  docker image prune -f
}

main
exit
