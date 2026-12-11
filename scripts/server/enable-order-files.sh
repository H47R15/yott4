#!/bin/bash
# Lets staff upload files for digital delivery of an order (up to 10 MB each) on ONE path only:
# POST /api/admin/orders/<id>/files. Every other API path keeps its small request limit.
# New servers get this from setup.sh; this is for a server set up before order files existed.
# Run once from your Mac:  ssh yott4 'bash -s' < scripts/server/enable-order-files.sh
# Safe to run again. Rolls back automatically if nginx rejects the change.
set -euo pipefail

CONF=/etc/nginx/conf.d/yott4.conf
if grep -q "api/admin/orders/\[0-9\]+/files" "$CONF"; then
  echo "Order file uploads already enabled."
  exit 0
fi

cp "$CONF" "$CONF.bak-order-files"
python3 - "$CONF" <<'PY'
import sys
path = sys.argv[1]
s = open(path).read()
anchor = "    location /api/auth/ {"
assert anchor in s, "API location not found"
block = """    # Staff uploads of order files for digital delivery: up to 10 MB each, this path only.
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

"""
open(path, "w").write(s.replace(anchor, block + anchor, 1))
PY

if nginx -t 2>/dev/null; then
  systemctl reload nginx
  rm -f "$CONF.bak-order-files"
  echo "Order file uploads enabled (up to 10 MB each, order files path only)."
else
  mv "$CONF.bak-order-files" "$CONF"
  nginx -t
  echo "nginx rejected the change, so it was rolled back. Nothing changed."
  exit 1
fi
