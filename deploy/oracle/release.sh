#!/usr/bin/env bash
# The releases of the panel on the self-hosted server (Oracle Cloud).
#
# Installed by setup-server.sh as /opt/radhe-admin/bin/release (owned by
# root, so that the account that deploys cannot change what it runs).
#
#   release activate <id>   Unpack /opt/radhe-admin/incoming/<id>.tar.gz, test
#                           it next to the live release, switch to it, and go
#                           back by itself when it does not answer.
#   release rollback [<id>] Switch to the release before the live one, or to
#                           the one named.
#   release list            The releases on the server; the live one is marked.
#
# A release is a folder under /opt/radhe-admin/releases; `current` is a link
# to the live one. Switching replaces the link in one step and restarts the
# service, which takes a few seconds.

set -euo pipefail

APP_DIR="${APP_DIR:-/opt/radhe-admin}"
SERVICE="${SERVICE:-radhe-admin.service}"
# The port the live service listens on (the unit file sets the same).
PORT_LIVE="${PORT_LIVE:-3002}"
# A spare port on the loopback, for the test before the switch.
PORT_TEST="${PORT_TEST:-3992}"
KEEP="${KEEP:-5}"
# A page that needs no session and no API: it answers when the server is up.
CHECK_PATH="/sign-in"

RELEASES="$APP_DIR/releases"
INCOMING="$APP_DIR/incoming"
CURRENT="$APP_DIR/current"

say() { printf '%s\n' "$*"; }
fail() {
  printf 'release: %s\n' "$*" >&2
  exit 1
}

# `20261129101500-023c97f`: a time and the commit. Nothing else names a release.
valid_id() { [[ "$1" =~ ^[0-9]{14}-[0-9a-f]{7}$ ]]; }

live_id() {
  [ -L "$CURRENT" ] || return 0
  basename "$(readlink -f "$CURRENT")"
}

answers() {
  # $1: port. Up to 30 seconds for the server to answer.
  local port="$1" attempt
  for attempt in $(seq 1 30); do
    if curl --silent --fail --max-time 3 --output /dev/null \
      "http://127.0.0.1:${port}${CHECK_PATH}"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

switch_to() {
  # Replaces the link in one step: there is no moment without a release.
  local id="$1"
  ln -sfn "$RELEASES/$id" "$CURRENT.new"
  mv -Tf "$CURRENT.new" "$CURRENT"
  sudo -n /usr/bin/systemctl restart "$SERVICE"
}

prune() {
  # Keeps the newest $KEEP releases, and always the live one.
  local live old
  live="$(live_id)"
  ls -1 "$RELEASES" | sort -r | tail -n "+$((KEEP + 1))" | while read -r old; do
    [ "$old" = "$live" ] && continue
    valid_id "$old" || continue
    rm -rf -- "${RELEASES:?}/$old"
    say "Removed the old release $old."
  done
}

activate() {
  local id="${1:-}" tarball dir previous pid
  valid_id "$id" || fail "'$id' is not the name of a release."
  tarball="$INCOMING/$id.tar.gz"
  dir="$RELEASES/$id"
  [ -f "$tarball" ] || fail "no upload $tarball."
  [ ! -e "$dir" ] || fail "the release $id exists already."

  mkdir -p "$dir"
  tar -xzf "$tarball" -C "$dir"
  rm -f -- "$tarball"
  [ -f "$dir/server.js" ] || {
    rm -rf -- "$dir"
    fail "the upload holds no server.js: it is not a standalone build."
  }

  # Test the new release on a spare port while the live one keeps serving.
  (
    cd "$dir"
    NODE_ENV=production PORT="$PORT_TEST" HOSTNAME=127.0.0.1 \
      exec node server.js >"$dir/.test.log" 2>&1
  ) &
  pid=$!
  if answers "$PORT_TEST"; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    rm -f -- "$dir/.test.log"
  else
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    say "The new release did not answer. Its output:"
    tail -n 40 "$dir/.test.log" 2>/dev/null || true
    rm -rf -- "$dir"
    fail "the release $id does not start. The live release was not touched."
  fi

  previous="$(live_id)"
  switch_to "$id"
  if answers "$PORT_LIVE"; then
    say "Live: $id (before: ${previous:-none})."
    prune
    return 0
  fi

  say "The service does not answer with $id."
  if [ -n "$previous" ] && [ -d "$RELEASES/$previous" ]; then
    switch_to "$previous"
    if answers "$PORT_LIVE"; then
      fail "went back to $previous, which answers. $id is kept for a look: journalctl -u $SERVICE"
    fi
    fail "went back to $previous, but the service still does not answer: journalctl -u $SERVICE"
  fi
  fail "there is no earlier release to go back to: journalctl -u $SERVICE"
}

rollback() {
  local target="${1:-}" live
  live="$(live_id)"
  if [ -z "$target" ]; then
    # The newest release older than the live one.
    target="$(ls -1 "$RELEASES" | sort -r | awk -v live="$live" '$0 < live' | head -n 1)"
    [ -n "$target" ] || fail "there is no release older than the live one ($live)."
  fi
  valid_id "$target" || fail "'$target' is not the name of a release."
  [ -d "$RELEASES/$target" ] || fail "no release $target on this server."
  [ "$target" != "$live" ] || fail "$target is the live release already."

  switch_to "$target"
  answers "$PORT_LIVE" || fail "switched to $target, but the service does not answer: journalctl -u $SERVICE"
  say "Live: $target (before: ${live:-none})."
}

list() {
  local live id
  live="$(live_id)"
  ls -1 "$RELEASES" 2>/dev/null | sort -r | while read -r id; do
    if [ "$id" = "$live" ]; then
      say "$id  live  $(cat "$RELEASES/$id/REVISION" 2>/dev/null || true)"
    else
      say "$id        $(cat "$RELEASES/$id/REVISION" 2>/dev/null || true)"
    fi
  done
}

case "${1:-}" in
  activate) activate "${2:-}" ;;
  rollback) rollback "${2:-}" ;;
  list) list ;;
  *) fail "usage: release activate <id> | rollback [<id>] | list" ;;
esac
