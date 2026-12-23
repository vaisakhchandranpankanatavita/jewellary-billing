#!/usr/bin/env bash
# Points jwbilling.serieux.in (billing) and jwstore.serieux.in (online store) at the
# live app, with HTTPS. Both use the same app and database. Does not touch either.
# Old Apache files for these two names are moved to a backup folder, not deleted.
#   bash setup-domains.sh          (optionally CERT_EMAIL=... for certificate expiry notices)
# Commands get </dev/null so this script can be piped into "bash -s".
set -euo pipefail
BILLING="${BILLING:-jwbilling.serieux.in}"
STORE="${STORE:-jwstore.serieux.in}"
SERVER_IP="${SERVER_IP:-145.223.18.106}"
PORT="${PORT:-4200}"
MARK="# Written by setup-domains.sh"
if [ -n "${CERT_EMAIL:-}" ]; then EMAIL=(-m "$CERT_EMAIL")
else EMAIL=(--register-unsafely-without-email); fi

curl -fs -o /dev/null "http://127.0.0.1:$PORT/store/" </dev/null ||
  { echo "The app is not answering on port $PORT. Nothing was changed." >&2; exit 1; }
command -v certbot >/dev/null || dnf install -y certbot python3-certbot-apache mod_ssl </dev/null
for d in "$BILLING" "$STORE"; do
  getent ahostsv4 "$d" | grep -q "^$SERVER_IP " ||
    { echo "$d does not point to $SERVER_IP. Nothing was changed." >&2; exit 1; }
done

# Apache files that already answer for either name (the placeholder pages).
BACKUP="/root/jw-apache-backup-$(date +%Y%m%d-%H%M%S)"
mapfile -t OLD < <(httpd -S 2>&1 </dev/null |
  grep -E "(namevhost|alias|default server) +($BILLING|$STORE)( |\$)|:(80|443) +($BILLING|$STORE) " |
  grep -o '(/[^:()]*:[0-9]*)' | tr -d '()' | cut -d: -f1 | sort -u)
# "alias" lines carry no file name, so also look for the names in the config itself.
mapfile -t OLD < <({ printf '%s\n' "${OLD[@]}"
  grep -lE "^[[:space:]]*Server(Name|Alias)[[:space:]].*($BILLING|$STORE)" \
    /etc/httpd/conf/httpd.conf /etc/httpd/conf.d/*.conf 2>/dev/null || true
} | sed '/^$/d' | sort -u)

MOVE=()
for f in "${OLD[@]}"; do
  [ -f "$f" ] || continue
  # Our own files, including the HTTPS copy certbot makes of them.
  base=${f%-le-ssl.conf}; base=${base%.conf}.conf
  if grep -qF "$MARK" "$f" || { [ -f "$base" ] && grep -qF "$MARK" "$base"; }; then continue; fi
  others=$(awk 'tolower($1) ~ /^server(name|alias)$/ { for (i = 2; i <= NF; i++) print $i }' "$f" |
    sed 's/:[0-9]*$//' | grep -vxE "$BILLING|$STORE" || true)
  if [ -n "$others" ] || [[ $f != /etc/httpd/conf.d/* ]]; then
    echo "$f also serves other sites, so it was left alone. Nothing was changed." >&2
    echo "Send this file's contents back: cat $f" >&2
    exit 1
  fi
  MOVE+=("$f")
done

NEW=()
restore() {
  [ ${#NEW[@]} -eq 0 ] || rm -f "${NEW[@]}"
  [ ${#MOVE[@]} -eq 0 ] || for f in "${MOVE[@]}"; do [ ! -f "$BACKUP/${f##*/}" ] || mv "$BACKUP/${f##*/}" "$f"; done
}
trap 'restore; echo "Apache settings were put back as they were." >&2' ERR

if [ ${#MOVE[@]} -gt 0 ]; then
  mkdir -p "$BACKUP"
  for f in "${MOVE[@]}"; do mv "$f" "$BACKUP/"; echo "Moved $f to $BACKUP"; done
fi

# write_site <name> <extra lines>
write_site() {
  local conf=/etc/httpd/conf.d/$1.conf
  [ -f "$conf" ] && grep -qF "$MARK" "$conf" && return 0
  cat >"$conf" <<EOF
$MARK
<VirtualHost *:80>
    ServerName $1
    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "http"
$2
    ProxyPass / http://127.0.0.1:$PORT/
    ProxyPassReverse / http://127.0.0.1:$PORT/
</VirtualHost>
EOF
  NEW+=("$conf")
}
write_site "$BILLING" ""
write_site "$STORE" '    ProxyPassMatch ^/$ !
    RedirectMatch ^/$ /store/'
apachectl configtest </dev/null
systemctl reload httpd </dev/null
trap - ERR

for d in "$BILLING" "$STORE"; do
  certbot --apache -d "$d" --redirect --keep-until-expiring --non-interactive --agree-tos "${EMAIL[@]}" </dev/null
  ssl=/etc/httpd/conf.d/$d-le-ssl.conf
  [ ! -f "$ssl" ] || sed -i 's|X-Forwarded-Proto "http"|X-Forwarded-Proto "https"|' "$ssl"
done
apachectl configtest </dev/null
systemctl reload httpd </dev/null

for url in "https://$BILLING/api/session" "https://$STORE/store/"; do
  curl -s -o /dev/null -w "$url -> %{http_code}\n" "$url" </dev/null
done
echo "Done: https://$BILLING (billing) and https://$STORE (store)"
