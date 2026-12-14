#!/bin/bash
# Intended for a dedicated unprivileged user on the ASTI VPS. No secrets in command arguments.
set -euo pipefail
umask 077
: "${ASTI_MONITOR_STATE:?Set a private absolute state file path}"
case "$ASTI_MONITOR_STATE" in /*) ;; *) echo "Absolute state path required" >&2; exit 2;; esac
mode="${1:-check}"
case "$mode" in check|daily) ;; *) echo "Use check or daily" >&2; exit 2;; esac
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p -- "$(dirname -- "$ASTI_MONITOR_STATE")"
exec 9>"$ASTI_MONITOR_STATE.lock"
flock -n 9 || exit 0
if [[ "$mode" == daily ]]; then
  exec node "$root/scripts/asti-os-monitor.cjs" --daily --send
else
  exec node "$root/scripts/asti-os-monitor.cjs" --send
fi
