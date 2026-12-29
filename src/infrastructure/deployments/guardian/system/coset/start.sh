#!/bin/sh
set -eu
umask 077
test "$(stat -c %a /auth)" = 700
test -r /auth/authorized_keys
mkdir -p /tmp/home
# Only accept connections once Python can use the actual worker mounts.
HOME=/tmp/home python3 -I -B /config/smoke.py
rm -f /tmp/hostkey
export LD_LIBRARY_PATH=/kit/release/usr/lib/x86_64-linux-gnu
/kit/release/usr/bin/dropbearkey -t ed25519 -f /tmp/hostkey
exec /kit/release/usr/sbin/dropbear -F -E -W 1048576 -D /auth -s -w -j -k -T 3 -K 20 -r /tmp/hostkey -p 127.0.0.1:2222 -P /tmp/dropbear.pid
