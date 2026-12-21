# VPS Deployment

This deploys the real shop server, not the sample-data demo. It assumes a CentOS 9 VPS, a domain you control, and Node.js 24 or newer. Do not put database files under the public web root.

## Before deployment

1. Pick the exact hostname, for example `billing.example.com`, and create an `A` record pointing it to the VPS. Wait for DNS to resolve before requesting a TLS certificate.
2. Rotate the VPS root password and the pgAdmin password if they have been shared in email, chat, or tickets. Use SSH keys for administration, disable root password SSH login, and do not reuse either password.
3. Install Node.js 24, Nginx, and Git from trusted package sources. Keep inbound firewall access limited to SSH, HTTP, and HTTPS; the app port must not be public.

## App service

Check the installed Node path with `command -v node`. Create a dedicated service account and persistent data directory:

```sh
sudo useradd --system --home-dir /var/lib/jewellery-billing --shell /sbin/nologin jewellery
sudo mkdir -p /var/lib/jewellery-billing
sudo chown jewellery:jewellery /var/lib/jewellery-billing
sudo install -d -o jewellery -g jewellery /var/www/jewellery-billing
sudo -u jewellery git clone <your-repository-url> /var/www/jewellery-billing
```

Create `/etc/systemd/system/jewellery-billing.service`, replacing `/usr/bin/node` with the path returned by `command -v node` if different:

```ini
[Unit]
Description=Jewellery Billing
After=network.target

[Service]
Type=simple
User=jewellery
Group=jewellery
WorkingDirectory=/var/www/jewellery-billing
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3000
Environment=DB_FILE=/var/lib/jewellery-billing/shop.db
Environment=SECURE_COOKIES=true
ExecStart=/usr/bin/node src/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/jewellery-billing

[Install]
WantedBy=multi-user.target
```

Start the app and confirm its health endpoint responds locally:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now jewellery-billing
curl -i http://127.0.0.1:3000/api/session
```

## Nginx and HTTPS

Configure Nginx for the chosen hostname and proxy requests to `http://127.0.0.1:3000`. Preserve the original `Host` header and set `X-Forwarded-For` and `X-Forwarded-Proto`; serve HTTP only long enough to obtain a certificate, then redirect HTTP to HTTPS. Use a trusted ACME client such as Certbot to install and renew the certificate. Do not expose port 3000 to the internet.

After HTTPS works, visit the hostname and create the shop's first admin login. Use a unique password. The app keeps sign-in sessions in memory, so service restarts sign users out.

## Backups and updates

Schedule encrypted off-server backups of `/var/lib/jewellery-billing/shop.db` and test restoring them. The in-app admin backup is also available, but contains sensitive customer and financial records; store it securely.

For an update, fetch the reviewed release in `/var/www/jewellery-billing`, then restart the service. Back up the database before updates and confirm `https://<hostname>/api/session` responds afterward. Keep the database directory writable only by the service account and authorized backup process.

The repository's `render.yaml` runs the demo with temporary storage; it is not the production shop deployment.