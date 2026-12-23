#!/usr/bin/env bash
# Adds a billing login, or sets a new password for one that exists. Run it on the
# server in an interactive shell (ssh -t), because it asks for the name and password.
set -euo pipefail
APP="${APP:-/var/www/jewellery.serieux.in}"
SERVICE="${SERVICE:-jewellery}"
if [ -z "${NODE:-}" ]; then
  PID=$(systemctl show "$SERVICE" -p MainPID --value)
  NODE=$(readlink "/proc/$PID/exe")
  DB="${DB:-$(tr '\0' '\n' <"/proc/$PID/environ" | sed -n 's/^DB_FILE=//p')}"
fi
DB="${DB:-$APP/data/shop.db}"
[ -f "$DB" ] || { echo "No database at $DB" >&2; exit 1; }
OWNER=$(stat -c %U "$DB")

CODE='
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const [app, file, action, name, role] = process.argv.slice(1);
const db = new DatabaseSync(file);
db.exec("PRAGMA busy_timeout = 5000");
if (action === "list") {
  for (const u of db.prepare("SELECT username, role, active FROM users ORDER BY id").all())
    console.log(`  ${u.username}  (${u.role}${u.active ? "" : ", off"})`);
} else if (action === "find") {
  process.exit(db.prepare("SELECT 1 FROM users WHERE username = ?").get(name) ? 0 : 3);
} else {
  const { hashPassword } = await import(pathToFileURL(`${app}/src/auth.js`));
  const hash = hashPassword(readFileSync(0, "utf8"));
  if (action === "reset") db.prepare("UPDATE users SET password_hash = ?, active = 1 WHERE username = ?").run(hash, name);
  else db.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)").run(name, hash, role);
}
'
db() { sudo -u "$OWNER" "$NODE" --no-warnings --input-type=module -e "$CODE" -- "$APP" "$DB" "$@"; }

echo "Logins now:"
db list </dev/null
read -r -p "Username (a new one, or one above to change its password): " NAME
[ -n "$NAME" ] && [ ${#NAME} -le 40 ] || { echo "Username must be 1 to 40 characters." >&2; exit 1; }
ACTION=reset ROLE=
FOUND=0; db find "$NAME" </dev/null || FOUND=$?
if [ "$FOUND" = 3 ]; then
  ACTION=add
  read -r -p "Role, staff or admin [staff]: " ROLE
  ROLE="${ROLE:-staff}"
  [ "$ROLE" = staff ] || [ "$ROLE" = admin ] || { echo "Role must be staff or admin." >&2; exit 1; }
elif [ "$FOUND" != 0 ]; then exit "$FOUND"
fi
read -r -s -p "Password (8 characters or more, not shown): " PASS; echo
[ ${#PASS} -ge 8 ] && [ ${#PASS} -le 200 ] || { echo "Password must be 8 to 200 characters. Nothing was changed." >&2; exit 1; }
read -r -s -p "Type it again: " AGAIN; echo
[ "$PASS" = "$AGAIN" ] || { echo "The two did not match. Nothing was changed." >&2; exit 1; }
printf '%s' "$PASS" | db "$ACTION" "$NAME" "$ROLE"
echo "Done. Sign in as $NAME."
