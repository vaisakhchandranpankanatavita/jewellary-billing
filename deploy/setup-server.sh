#!/usr/bin/env bash
# One-shot deploy for CentOS 9 behind the server's existing Apache (httpd).
#   DOMAIN=jewellery.serieux.in CERT_EMAIL=you@example.com bash setup-server.sh
# Requires: the DNS A record for $DOMAIN already points at this server.
set -euo pipefail
: "${DOMAIN:?set DOMAIN}"
: "${CERT_EMAIL:?set CERT_EMAIL}"
REPO="${REPO:-https://github.com/vaisakhchandranpankanatavita/jewellary-billing.git}"
APP=/var/www/jewellery-billing
DATA=/var/lib/jewellery-billing
PORT="${PORT:-3100}"

if ss -ltn | grep -q ":$PORT "; then
  if ! systemctl is-active --quiet jewellery-billing; then echo "Port $PORT is in use; set PORT=" >&2; exit 1; fi
fi

# Node 24
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://rpm.nodesource.com/setup_24.x | bash -
  dnf install -y nodejs
fi
dnf install -y git certbot python3-certbot-apache mod_ssl
systemctl disable --now nginx 2>/dev/null || true   # Apache owns ports 80/443

id jewellery &>/dev/null || useradd --system --home-dir "$DATA" --shell /sbin/nologin jewellery
install -d -o jewellery -g jewellery "$DATA" "$APP"
if [ -d "$APP/.git" ]; then sudo -u jewellery git -C "$APP" pull --ff-only
else sudo -u jewellery git clone "$REPO" "$APP"; fi

cat >/etc/systemd/system/jewellery-billing.service <<EOF
[Unit]
Description=Jewellery Billing
After=network.target

[Service]
User=jewellery
Group=jewellery
WorkingDirectory=$APP
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=$PORT
Environment=DB_FILE=$DATA/shop.db
Environment=SECURE_COOKIES=true
ExecStart=$(command -v node) src/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now jewellery-billing
sleep 2; curl -fsS "http://127.0.0.1:$PORT/api/session" && echo

VHOST=/etc/httpd/conf.d/$DOMAIN.conf
[ -f "$VHOST" ] && cp "$VHOST" "$VHOST.bak.$(date +%s)"
mv -f /etc/httpd/conf.d/$DOMAIN.conf.bak.* /root/ 2>/dev/null || true
cat >"$VHOST" <<EOF
<VirtualHost *:80>
    ServerName $DOMAIN
    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "http"
    ProxyPass / http://127.0.0.1:$PORT/
    ProxyPassReverse / http://127.0.0.1:$PORT/
</VirtualHost>
EOF
setsebool -P httpd_can_network_connect 1 || true
apachectl configtest
systemctl reload httpd
certbot --apache -d "$DOMAIN" --redirect --non-interactive --agree-tos -m "$CERT_EMAIL"
SSL=/etc/httpd/conf.d/$DOMAIN-le-ssl.conf
if [ -f "$SSL" ]; then
  sed -i 's|X-Forwarded-Proto "http"|X-Forwarded-Proto "https"|' "$SSL"
  apachectl configtest && systemctl reload httpd
fi
echo "Done: https://$DOMAIN"
