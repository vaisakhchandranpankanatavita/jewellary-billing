#!/usr/bin/env bash
# Gives the online store its own address. It is the same app and database as the live
# billing site. Backs up the database, updates the app, then adds an Apache site and HTTPS.
#   bash setup-store.sh          (optionally CERT_EMAIL=... for certificate expiry notices)
set -euo pipefail
DOMAIN="${DOMAIN:-jewelerryshopping.145.223.18.106.sslip.io}"   # sslip.io names resolve to the IP inside them
SERVER_IP="${SERVER_IP:-145.223.18.106}"
APP=/var/www/jewellery.serieux.in    # folder the live billing service runs from
REPO=https://github.com/vaisakhchandranpankanatavita/jewellary-billing.git
SERVICE=jewellery
PORT="${PORT:-4200}"
# The placeholder from the instructions is treated as no address.
if [ -n "${CERT_EMAIL:-}" ] && [ "${CERT_EMAIL##*@}" != example.com ]; then EMAIL=(-m "$CERT_EMAIL")
else EMAIL=(--register-unsafely-without-email); fi

OWNER=$(stat -c %U "$APP")
PID=$(systemctl show "$SERVICE" -p MainPID --value)
NODE=$(readlink "/proc/$PID/exe")

# Commands get </dev/null so this script can be piped into "bash -s".
if [ -f "$APP/data/shop.db" ]; then
  BACKUP="$APP/data/shop-before-update-$(date +%Y%m%d-%H%M%S).db"
  sudo -u "$OWNER" "$NODE" -e 'const { DatabaseSync } = require("node:sqlite"); new DatabaseSync(process.argv[1]).prepare("VACUUM INTO ?").run(process.argv[2])' "$APP/data/shop.db" "$BACKUP" </dev/null
  echo "Database backed up to $BACKUP"
fi
# The live folder is a plain copy, not a git checkout, so copy the new code over it.
NEW=$(mktemp -d)
trap 'rm -rf "$NEW"' EXIT
git clone --quiet --depth 1 "$REPO" "$NEW" </dev/null
[ -f "$NEW/src/server.js" ] && [ -f "$NEW/public/store/index.html" ]   # stop here if the download is incomplete
OLD="/root/jewellery-code-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -czf "$OLD" -C "$APP" --exclude=./data .
echo "Old code saved to $OLD"
rm -rf "$APP/src" "$APP/public"
cp -r "$NEW/src" "$NEW/public" "$NEW/package.json" "$APP/"
chown -R "$OWNER": "$APP/src" "$APP/public" "$APP/package.json"

# jewellery-billing is a second copy that cannot start: it wants the same port.
if systemctl cat jewellery-billing &>/dev/null; then systemctl disable --now jewellery-billing; fi

systemctl restart "$SERVICE"
UP=
for _ in $(seq 15); do
  sleep 1
  if curl -fs "http://127.0.0.1:$PORT/store/media/hero-poster.jpg" -o /dev/null; then UP=1; break; fi
done
if [ -z "$UP" ]; then
  journalctl -u "$SERVICE" -n 20 --no-pager
  rm -rf "$APP/src" "$APP/public"
  tar -xzf "$OLD" -C "$APP"
  systemctl restart "$SERVICE"
  echo "The new code did not answer on port $PORT, so the old code was put back." >&2
  exit 1
fi
echo "App updated and answering on port $PORT."

VHOST=/etc/httpd/conf.d/$DOMAIN.conf
if [ ! -f "$VHOST" ]; then
  cat >"$VHOST" <<EOF
<VirtualHost *:80>
    ServerName $DOMAIN
    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "http"
    ProxyPassMatch ^/\$ !
    RedirectMatch ^/\$ /store/
    ProxyPass / http://127.0.0.1:$PORT/
    ProxyPassReverse / http://127.0.0.1:$PORT/
</VirtualHost>
EOF
fi
apachectl configtest
systemctl reload httpd

if ! getent ahostsv4 "$DOMAIN" | grep -q "^$SERVER_IP "; then
  echo "$DOMAIN does not point to $SERVER_IP yet: add the A record, then run this again for HTTPS."
  exit 0
fi
certbot --apache -d "$DOMAIN" --redirect --non-interactive --agree-tos "${EMAIL[@]}" </dev/null
SSL=/etc/httpd/conf.d/$DOMAIN-le-ssl.conf
if [ -f "$SSL" ]; then
  sed -i 's|X-Forwarded-Proto "http"|X-Forwarded-Proto "https"|' "$SSL"
  apachectl configtest && systemctl reload httpd
fi
echo "Done: https://$DOMAIN"
