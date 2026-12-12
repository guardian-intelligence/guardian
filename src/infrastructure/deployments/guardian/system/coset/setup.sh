#!/bin/sh
set -eu
mkdir -p /kit/release /kit/auth
cp /config/authorized_keys /kit/auth/authorized_keys
# Clear the setgid bit inherited from the fsGroup volume as well.
chmod 00700 /kit/auth
chmod 600 /kit/auth/authorized_keys
cd /kit/release
fetch() {
  curl --connect-timeout 15 --max-time 600 -fsSL --retry 4 -o download "$1"
  echo "$2  download" | sha256sum -c -
}
deb() {
  fetch "https://deb.debian.org/debian/pool/main/$1" "$2"
  dpkg-deb -x download .
}
deb 'd/dropbear/dropbear-bin_2025.89-1~deb13u1_amd64.deb' 1ddbd76749c7076097fb899eaf55f0a398d6f62799a6000501b32ed7b5d9257b
deb 'libt/libtomcrypt/libtomcrypt1_1.18.2+dfsg-7+b2_amd64.deb' 704174c153914d76b8924f35113042f437abddd7f281da9fca8861defb707a01
deb 'libt/libtommath/libtommath1_1.3.0-1_amd64.deb' 0e6025c5c3c07c7055993eb23fd1eb8e55ec037ef46eca2e7622825e85f56a60
LD_LIBRARY_PATH=/kit/release/usr/lib/x86_64-linux-gnu /kit/release/usr/sbin/dropbear -V
fetch https://github.com/leanprover/lean4/releases/download/v4.36.0/lean-4.36.0-linux.tar.zst 2b7ab1ed8b92d2e6abfaf41344823b510064dbc9c0260cac73eb496ab2dea6eb
python3 - <<'PY'
import tarfile
with tarfile.open('download', 'r|zst') as src:
    src.extractall(filter='data')
PY
rm download
ln -sfn /kit/release/lean-4.36.0-linux /kit/lean
/kit/lean/bin/lean --version
