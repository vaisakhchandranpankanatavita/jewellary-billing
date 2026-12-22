#!/usr/bin/env bash
# Read-only: shows which process holds the billing app's port and which database it uses.
PORT="${PORT:-4200}"
PIDS=$(ss -ltnpH "sport = :$PORT" | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u)
[ -n "$PIDS" ] || echo "Nothing is listening on port $PORT."
for p in $PIDS; do
  echo "--- process $p on port $PORT ---"
  ps -o pid,ppid,user,lstart,args -p "$p"
  echo "folder: $(readlink /proc/$p/cwd)"
  echo "started by: $(cut -d: -f3 /proc/$p/cgroup | head -1)"
  tr '\0' '\n' </proc/$p/environ | grep -E '^(PORT|HOST|DB_FILE|NODE_ENV|SECURE_COOKIES)=' || echo "no app settings in its environment"
  echo "open databases:"
  ls -l /proc/$p/fd 2>/dev/null | grep -o '/.*\.db$' || echo "  none seen"
done
