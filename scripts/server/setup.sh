#!/bin/bash
# One-time server setup for Yotta, same layout as Green Links. Safe to run again.
# Run from your Mac:  ssh yott4 'bash -s' < scripts/server/setup.sh
#
# How deploys work:
#   push to master -> GitHub Actions builds -> dist/ is force-pushed to the `build` branch
#   yott4-pull.timer (every minute, user `deploy`, read-only deploy key):
#     /usr/local/bin/yott4-pull      syncs /var/www/yott4 to origin/build   (the website)
#     /usr/local/bin/yott4-api-pull  syncs /opt/yott4-api/src to origin/master, backend/ only;
#                                    when backend/ changed it refreshes the venv and touches .deployed
#   yott4-api-restart.path watches .deployed and restarts yott4-api.service (uvicorn on 127.0.0.1:8787)
#   nginx serves the site and proxies /api, only to Cloudflare (origin certificate + authenticated origin pulls)
#   yott4-db-backup.timer copies the SQLite database every night, keeps 90 days
set -euo pipefail

REPO=git@github.com:H47R15/yott4.git

dnf -q -y install nginx git python3 openssl >/dev/null

# Users: deploy pulls code, yott4-api runs the API. Neither can log in with a password.
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
id yott4-api >/dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin yott4-api

# Read-only GitHub deploy key for `deploy`
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
if [ ! -f /home/deploy/.ssh/yott4_deploy ]; then
  sudo -u deploy ssh-keygen -q -t ed25519 -N '' -C 'yott4-server deploy key' -f /home/deploy/.ssh/yott4_deploy
fi
cat > /home/deploy/.ssh/config <<'EOF'
Host github.com
  IdentityFile /home/deploy/.ssh/yott4_deploy
  IdentitiesOnly yes
EOF
chown deploy:deploy /home/deploy/.ssh/config && chmod 600 /home/deploy/.ssh/config
if ! grep -q '^github.com ' /home/deploy/.ssh/known_hosts 2>/dev/null; then
  ssh-keyscan -t ed25519 github.com 2>/dev/null >> /home/deploy/.ssh/known_hosts
  chown deploy:deploy /home/deploy/.ssh/known_hosts && chmod 600 /home/deploy/.ssh/known_hosts
fi

# Folders
install -d -m 755 -o deploy -g deploy /var/www/yott4 /opt/yott4-api
install -d -m 700 -o yott4-api -g yott4-api /var/lib/yott4 /var/lib/yott4/backups
install -d -m 750 -o root -g yott4-api /etc/yott4

# API settings. Created once with a random session secret; the owner fills in the service keys.
if [ ! -f /etc/yott4/api.env ]; then
  umask 027
  cat > /etc/yott4/api.env <<EOF
# Yotta API settings. Readable by root and the yott4-api service only.
SESSION_SECRET=$(openssl rand -hex 32)
DB_PATH=/var/lib/yott4/yott4.db
STAFF_DOMAIN=yott4.com
ALLOWED_ORIGINS=https://yott4.com,https://www.yott4.com

# Cloudflare Turnstile (site key is public; secret added by the owner)
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET=
GOOGLE_CLIENT_ID=
RESEND_API_KEY=
EOF
  chown root:yott4-api /etc/yott4/api.env && chmod 640 /etc/yott4/api.env
fi

# Pull scripts
cat > /usr/local/bin/yott4-pull <<'EOF'
#!/bin/sh
# Sync /var/www/yott4 to the latest CI build (origin/build) using the read-only deploy key.
# The git data lives outside the web root, so nothing of it can ever be served.
set -e
export GIT_DIR=/home/deploy/yott4-site.git GIT_WORK_TREE=/var/www/yott4
cd /var/www/yott4
if [ -d /var/www/yott4/.git ] && [ ! -d "$GIT_DIR" ]; then mv /var/www/yott4/.git "$GIT_DIR"; fi
if [ ! -d "$GIT_DIR" ]; then
  git init -q -b build
  git remote add origin git@github.com:H47R15/yott4.git
  git fetch -q origin build
  git reset -q --hard origin/build
  echo "Deployed $(git log -1 --format=%s)"
  exit 0
fi
git fetch -q origin build
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/build)" ]; then
  git reset -q --hard origin/build
  git clean -qfd
  echo "Deployed $(git log -1 --format=%s)"
fi
EOF

cat > /usr/local/bin/yott4-api-pull <<'EOF'
#!/bin/sh
# Sync /opt/yott4-api/src (sparse: backend/ only) to origin/master with the read-only deploy key.
# When backend/ changes: refresh the venv, then touch .deployed so systemd restarts the API.
set -e
BASE=/opt/yott4-api
SRC=$BASE/src
if [ ! -d "$SRC/.git" ]; then
  git clone -q --no-checkout --filter=blob:none git@github.com:H47R15/yott4.git "$SRC"
  git -C "$SRC" sparse-checkout set backend
  git -C "$SRC" checkout -q master
  FORCE=1
fi
cd "$SRC"
git fetch -q origin master
OLD=$(git rev-parse HEAD)
NEW=$(git rev-parse origin/master)
if [ "$OLD" != "$NEW" ]; then git reset -q --hard origin/master; fi
CHANGED=$(git diff --name-only "$OLD" "$NEW" -- backend | head -1)
if [ -n "$FORCE" ] || [ -n "$CHANGED" ] || [ ! -x "$BASE/venv/bin/uvicorn" ]; then
  [ -x "$BASE/venv/bin/python" ] || python3 -m venv "$BASE/venv"
  "$BASE/venv/bin/pip" install -q --disable-pip-version-check -r backend/requirements.txt
  date -u +%FT%TZ > "$BASE/.deployed"
  echo "API deployed $(git log -1 --format=%h\ %s)"
fi
EOF

cat > /usr/local/bin/yott4-db-backup <<'EOF'
#!/usr/bin/python3
"""Consistent copy of the live database, checked and compressed. Keeps 90 days."""
import gzip, shutil, sqlite3, sys, time
from pathlib import Path

src = "/var/lib/yott4/yott4.db"
out = Path("/var/lib/yott4/backups")
stamp = time.strftime("%Y-%m-%d")
tmp = out / f".yott4-{stamp}.db"

if not Path(src).exists():
    print("no database yet, nothing to back up")
    sys.exit(0)
for leftover in out.glob(".yott4-*"):
    leftover.unlink()
s = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
d = sqlite3.connect(tmp)
s.backup(d)
s.close()
d.execute("PRAGMA journal_mode=DELETE")  # one self-contained file, no -wal/-shm beside it
ok = d.execute("PRAGMA integrity_check").fetchone()[0]
d.close()
if ok != "ok":
    tmp.unlink(missing_ok=True)
    sys.exit(f"integrity check failed: {ok}")
with open(tmp, "rb") as f, gzip.open(out / f"yott4-{stamp}.db.gz", "wb") as g:
    shutil.copyfileobj(f, g)
tmp.unlink()

cutoff = time.time() - 90 * 86400
for p in out.glob("yott4-*.db.gz"):
    if p.stat().st_mtime < cutoff:
        p.unlink()
print("backup ok", stamp)
EOF
chmod 755 /usr/local/bin/yott4-pull /usr/local/bin/yott4-api-pull /usr/local/bin/yott4-db-backup
# The database and its WAL files: the API's own user only (the service also runs with UMask=0077).
find /var/lib/yott4 -maxdepth 1 -name 'yott4.db*' -exec chmod 600 {} + 2>/dev/null || true

# systemd units
cat > /etc/systemd/system/yott4-pull.service <<'EOF'
[Unit]
Description=Pull latest Yotta site build and API from GitHub
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=deploy
ExecStart=/usr/local/bin/yott4-pull
ExecStart=/usr/local/bin/yott4-api-pull
# pip runs package build code here: keep it away from the rest of the system.
UMask=0022
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ReadWritePaths=/var/www/yott4 /opt/yott4-api /home/deploy
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
CapabilityBoundingSet=
EOF

cat > /etc/systemd/system/yott4-pull.timer <<'EOF'
[Unit]
Description=Pull Yotta site every minute

[Timer]
OnBootSec=30s
OnUnitActiveSec=60s
AccuracySec=5s

[Install]
WantedBy=timers.target
EOF

cat > /etc/systemd/system/yott4-api.service <<'EOF'
[Unit]
Description=Yotta API (FastAPI)
After=network-online.target
Wants=network-online.target
ConditionPathExists=/opt/yott4-api/venv/bin/uvicorn

[Service]
User=yott4-api
Group=yott4-api
EnvironmentFile=/etc/yott4/api.env
WorkingDirectory=/opt/yott4-api/src/backend
ExecStart=/opt/yott4-api/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8787 --workers 1 --no-server-header
Restart=always
RestartSec=3
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/yott4
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
LockPersonality=yes
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
# New files (the database, its WAL and backups) readable by this service only.
UMask=0077
PrivateDevices=yes
ProtectProc=invisible
ProcSubset=pid
ProtectClock=yes
ProtectHostname=yes
ProtectKernelLogs=yes
RestrictNamespaces=yes
RestrictRealtime=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/yott4-api-restart.path <<'EOF'
[Unit]
Description=Watch for Yotta API deploys

[Path]
PathChanged=/opt/yott4-api/.deployed

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/yott4-api-restart.service <<'EOF'
[Unit]
Description=Restart Yotta API after a deploy

[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl restart yott4-api.service
EOF

cat > /etc/systemd/system/yott4-db-backup.service <<'EOF'
[Unit]
Description=Back up the Yotta portal database

[Service]
Type=oneshot
User=yott4-api
ExecStart=/usr/local/bin/yott4-db-backup
EOF

cat > /etc/systemd/system/yott4-db-backup.timer <<'EOF'
[Unit]
Description=Nightly Yotta database backup

[Timer]
OnCalendar=*-*-* 02:30:00
Persistent=true
RandomizedDelaySec=10m

[Install]
WantedBy=timers.target
EOF

# Origin TLS. Until the Cloudflare origin certificate is installed, a self-signed placeholder keeps nginx up.
install -d -m 700 /etc/nginx/ssl
if [ ! -f /etc/nginx/ssl/yott4.key ]; then
  openssl ecparam -name prime256v1 -genkey -noout -out /etc/nginx/ssl/yott4.key
  chmod 600 /etc/nginx/ssl/yott4.key
  openssl req -new -key /etc/nginx/ssl/yott4.key -subj "/CN=yott4.com" -out /etc/nginx/ssl/yott4.csr
fi
if [ ! -f /etc/nginx/ssl/yott4.pem ]; then
  openssl req -x509 -key /etc/nginx/ssl/yott4.key -subj "/CN=yott4.com" -days 30 \
    -addext "subjectAltName=DNS:yott4.com,DNS:*.yott4.com" -out /etc/nginx/ssl/yott4.pem 2>/dev/null
fi
[ -f /etc/nginx/ssl/cloudflare-origin-pull-ca.pem ] || {
  echo "Missing /etc/nginx/ssl/cloudflare-origin-pull-ca.pem (Cloudflare's public origin-pull CA). Copy it first."; exit 1; }

install -d -m 755 /etc/nginx/snippets
cat > /etc/nginx/snippets/yott4-security.conf <<'EOF'
# Included in every location (nginx drops server-level add_header when a location sets its own).
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
add_header Cross-Origin-Opener-Policy "same-origin-allow-popups" always;
add_header Cross-Origin-Resource-Policy "same-site" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://*.googleusercontent.com; connect-src 'self' https://accounts.google.com/gsi/ https://cloudflareinsights.com; frame-src https://accounts.google.com/gsi/ https://challenges.cloudflare.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests" always;
EOF

cat > /etc/nginx/snippets/yott4-proxy.conf <<'EOF'
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-Proto https;
proxy_hide_header Server;
proxy_read_timeout 30s;
client_max_body_size 16k;
include snippets/yott4-security.conf;
EOF

cat > /etc/nginx/conf.d/yott4.conf <<'EOF'
# Real visitor IPs from Cloudflare
set_real_ip_from 173.245.48.0/20;
set_real_ip_from 103.21.244.0/22;
set_real_ip_from 103.22.200.0/22;
set_real_ip_from 103.31.4.0/22;
set_real_ip_from 141.101.64.0/18;
set_real_ip_from 108.162.192.0/18;
set_real_ip_from 190.93.240.0/20;
set_real_ip_from 188.114.96.0/20;
set_real_ip_from 197.234.240.0/22;
set_real_ip_from 198.41.128.0/17;
set_real_ip_from 162.158.0.0/15;
set_real_ip_from 104.16.0.0/13;
set_real_ip_from 104.24.0.0/14;
set_real_ip_from 172.64.0.0/13;
set_real_ip_from 131.0.72.0/22;
set_real_ip_from 2400:cb00::/32;
set_real_ip_from 2606:4700::/32;
set_real_ip_from 2803:f800::/32;
set_real_ip_from 2405:b500::/32;
set_real_ip_from 2405:8100::/32;
set_real_ip_from 2a06:98c0::/29;
set_real_ip_from 2c0f:f248::/32;
real_ip_header CF-Connecting-IP;

# Per-IP request limits (real visitor IP, restored from Cloudflare above)
limit_req_zone $binary_remote_addr zone=y4_auth:10m rate=10r/m;
limit_req_zone $binary_remote_addr zone=y4_api:10m rate=10r/s;
limit_req_status 429;

# One-time phone-signing links carry a secret in the path: log them without it.
map $request_uri $y4_loguri { ~^/api/sign/ /api/sign/REDACTED; default $request_uri; }
log_format y4_tls '$remote_addr [$time_local] "$request_method $y4_loguri $server_protocol" $status $ssl_protocol $ssl_cipher $ssl_curve cf_client=$ssl_client_verify';

server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name yott4_http;
    location ~ /\.git { return 404; }
    location / { return 301 https://$host$request_uri; }
}

server {
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    http2 on;
    server_name yott4.com www.yott4.com *.yott4.com;
    server_tokens off;
    access_log /var/log/nginx/access.log y4_tls;

    # Origin TLS (Cloudflare <-> server): TLS 1.3 only, 256-bit AEAD ciphers,
    # hybrid post-quantum key exchange (X25519 + ML-KEM-768) preferred. ECDSA P-256 origin key.
    ssl_certificate     /etc/nginx/ssl/yott4.pem;
    ssl_certificate_key /etc/nginx/ssl/yott4.key;
    ssl_protocols TLSv1.3;
    ssl_ecdh_curve X25519MLKEM768/X25519:secp384r1;
    ssl_conf_command Ciphersuites TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1h;
    ssl_session_tickets off;

    # Authenticated Origin Pulls: Cloudflare presents a client certificate on every request.
    ssl_client_certificate /etc/nginx/ssl/cloudflare-origin-pull-ca.pem;
    ssl_verify_client optional;

    # Only Cloudflare may talk to this server: no valid origin-pull certificate, no service.
    if ($ssl_client_verify != "SUCCESS") { return 403; }
    # Only our hostnames: anything else pointed at this IP gets the connection closed.
    if ($host !~* "^(www\.)?yott4\.com$") { return 444; }

    root /var/www/yott4;
    index index.html;
    client_max_body_size 64k;
    include snippets/yott4-security.conf;

    location ~ /\.(?!well-known) { deny all; return 404; }

    location = /site.webmanifest {
        default_type application/manifest+json;
        add_header Cache-Control "no-cache";
        include snippets/yott4-security.conf;
    }

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        include snippets/yott4-security.conf;
        try_files $uri =404;
    }

    # Homepage 3D models. Every link to them carries a content hash (?v=), so browsers may keep them a month;
    # the geometry (.bin, .glb) is sent gzipped, about 40% smaller.
    location /models/ {
        types {
            model/gltf+json gltf;
            model/gltf-binary glb;
            application/octet-stream bin;
            image/webp webp;
        }
        expires 30d;
        add_header Cache-Control "public";
        gzip_comp_level 6;
        include snippets/yott4-security.conf;
        try_files $uri =404;
    }

    # Document uploads for trade applications: the only path that accepts files.
    location = /api/application/documents {
        limit_except POST { deny all; }
        limit_req zone=y4_api burst=10 nodelay;
        client_max_body_size 11m;
        client_body_buffer_size 1m;
        proxy_read_timeout 60s;
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_hide_header Server;
        include snippets/yott4-security.conf;
    }

    # Staff uploads of order files for digital delivery: up to 10 MB each, this path only.
    location ~ ^/api/admin/orders/[0-9]+/files$ {
        limit_except POST { deny all; }
        limit_req zone=y4_api burst=20 nodelay;
        client_max_body_size 11m;
        client_body_buffer_size 1m;
        proxy_read_timeout 60s;
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_hide_header Server;
        include snippets/yott4-security.conf;
    }

    # Staff bulk product import (JSON rows from a CSV): too big for the 16k API limit.
    location = /api/admin/products/import {
        limit_except POST { deny all; }
        limit_req zone=y4_api burst=10 nodelay;
        client_max_body_size 2m;
        client_body_buffer_size 2m;
        proxy_read_timeout 60s;
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_hide_header Server;
        include snippets/yott4-security.conf;
    }

    location /api/auth/ {
        limit_except GET POST { deny all; }
        limit_req zone=y4_auth burst=10 nodelay;
        proxy_pass http://127.0.0.1:8787;
        include snippets/yott4-proxy.conf;
    }

    location /api/ {
        limit_except GET POST { deny all; }
        limit_req zone=y4_api burst=30 nodelay;
        proxy_pass http://127.0.0.1:8787;
        include snippets/yott4-proxy.conf;
    }

    location / {
        add_header Cache-Control "no-cache";
        include snippets/yott4-security.conf;
        try_files $uri /index.html;
    }

    gzip on;
    gzip_types text/css application/javascript image/svg+xml application/json model/gltf+json model/gltf-binary application/octet-stream;
}
EOF

nginx -t
systemctl daemon-reload
systemctl enable --now nginx
systemctl reload nginx
systemctl enable yott4-api.service yott4-api-restart.path >/dev/null 2>&1
systemctl start yott4-api-restart.path
systemctl enable --now yott4-db-backup.timer

echo
echo "Deploy key (add to GitHub as a read-only deploy key):"
cat /home/deploy/.ssh/yott4_deploy.pub
echo "Then: systemctl enable --now yott4-pull.timer"
