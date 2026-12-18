#!/usr/bin/env bash
# Pulihkan backup Alyssa ke database TERPISAH untuk diuji/dibandingkan.
# Skrip ini SENGAJA TIDAK PERNAH menimpa database produksi: nama database tujuan harus berbeda dari DB_NAME.
#
# Pakai:
#   export MONGO_URL='...'   # server MongoDB tempat hasil pulihan ditaruh (boleh server produksi, DB lain, atau server lokal)
#   export DB_NAME='...'     # nama database ASAL pada saat backup (dipakai untuk memetakan nama)
#   ./scripts/pulihkan_alyssa.sh /path/alyssa_<db>_<waktu>.archive.gz [NAMA_DB_TUJUAN]
#   # default NAMA_DB_TUJUAN: <DB_NAME>_pulih_<waktu>
#
# Untuk benar-benar memulihkan produksi: lihat docs/BACKUP_PEMULIHAN.md (arahkan aplikasi ke database hasil pulihan; lebih aman daripada menimpa).
set -euo pipefail
umask 077

: "${MONGO_URL:?Set MONGO_URL lewat 'export' (jangan di command line)}"
: "${DB_NAME:?Set DB_NAME (nama database asal di dalam backup)}"
BERKAS="${1:?Beri path berkas .archive.gz}"
TUJUAN="${2:-${DB_NAME}_pulih_$(date +%Y%m%d_%H%M%S)}"

[ -f "$BERKAS" ] || { echo "Berkas tidak ditemukan: $BERKAS" >&2; exit 1; }
if [ "$TUJUAN" = "$DB_NAME" ]; then
  echo "DITOLAK: database tujuan sama dengan DB_NAME ($DB_NAME). Skrip ini tidak pernah menimpa produksi." >&2
  exit 3
fi
command -v mongorestore >/dev/null 2>&1 || { echo "mongorestore belum terpasang (paket: mongodb-database-tools)." >&2; exit 1; }

DIR_SKRIP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -f "$BERKAS.sha256" ]; then
  echo "[pulih] Memeriksa checksum ..."
  ( cd "$(dirname "$BERKAS")" && sha256sum -c "$(basename "$BERKAS").sha256" )
else
  echo "[pulih] PERINGATAN: berkas .sha256 tidak ada, integritas tidak diperiksa." >&2
fi

KONFIG="$(mktemp)"; trap 'rm -f "$KONFIG"' EXIT
printf 'uri: "%s"\n' "$MONGO_URL" > "$KONFIG"

echo "[pulih] Memulihkan ke database '${TUJUAN}' (bukan '${DB_NAME}') ..."
mongorestore --config="$KONFIG" --gzip --archive="$BERKAS" \
  --nsInclude="${DB_NAME}.*" --nsFrom="${DB_NAME}.*" --nsTo="${TUJUAN}.*"

echo "[pulih] Membandingkan jumlah dokumen dengan manifest ..."
HASIL="$(DB_NAME="$TUJUAN" python3 -I "$DIR_SKRIP/hitung_koleksi.py")"
if [ -f "$BERKAS.manifest.json" ]; then
  python3 -I - "$BERKAS.manifest.json" "$HASIL" <<'PY'
import json, sys
asal = json.load(open(sys.argv[1]))["koleksi"]
pulih = json.loads(sys.argv[2])["koleksi"]
beda = {k: (asal.get(k), pulih.get(k)) for k in sorted(set(asal) | set(pulih)) if asal.get(k) != pulih.get(k)}
print(f"  koleksi asal: {len(asal)}, hasil pulihan: {len(pulih)}")
if beda:
    print("  BEDA (asal, pulihan):")
    for k, v in beda.items():
        print(f"    {k}: {v}")
    sys.exit(4)
print("  SEMUA jumlah dokumen per koleksi SAMA dengan manifest.")
PY
else
  echo "$HASIL"
fi
echo "[pulih] Selesai. Database hasil pulihan: ${TUJUAN}"
