#!/usr/bin/env bash
# Backup MongoDB Alyssa — BACA-SAJA (tidak mengubah/menghapus data di database).
#
# Pakai (di komputer pemilik, BUKAN di chat):
#   export MONGO_URL='...'      # dari Railway → service backend → Variables (jangan ditulis di command line)
#   export DB_NAME='...'
#   ./scripts/backup_alyssa.sh [FOLDER_TUJUAN]      # default: ~/backup-alyssa
#
# Hasil: <FOLDER>/alyssa_<db>_<waktu>.archive.gz  + .sha256 + .manifest.json (jumlah dokumen per koleksi)
# Berkas backup berisi data pelanggan, driver, dan keuangan -> RAHASIA. Simpan terenkripsi di luar Railway.
set -euo pipefail
umask 077

: "${MONGO_URL:?Set MONGO_URL lewat 'export' di sesi terminal (jangan di command line / riwayat)}"
: "${DB_NAME:?Set DB_NAME}"
command -v mongodump >/dev/null 2>&1 || { echo "mongodump belum terpasang (paket: mongodb-database-tools)." >&2; exit 1; }

DIR_SKRIP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TUJUAN="${1:-$HOME/backup-alyssa}"
WAKTU="$(date +%Y%m%d_%H%M%S)"
mkdir -p "$TUJUAN"; chmod 700 "$TUJUAN"
BERKAS="$TUJUAN/alyssa_${DB_NAME}_${WAKTU}.archive.gz"

# Connection string diberikan lewat berkas konfigurasi sementara (mode 600), bukan argumen,
# supaya tidak terlihat di daftar proses. Dihapus otomatis saat selesai/gagal.
KONFIG="$(mktemp)"; trap 'rm -f "$KONFIG"' EXIT
printf 'uri: "%s"\n' "$MONGO_URL" > "$KONFIG"

echo "[backup] Membuat dump database '${DB_NAME}' ..."
mongodump --config="$KONFIG" --nsInclude="${DB_NAME}.*" --gzip --archive="$BERKAS"

echo "[backup] Menghitung checksum dan manifest ..."
( cd "$TUJUAN" && sha256sum "$(basename "$BERKAS")" > "$(basename "$BERKAS").sha256" )
if ! python3 -I "$DIR_SKRIP/hitung_koleksi.py" > "$BERKAS.manifest.json.tmp"; then
  rm -f "$BERKAS.manifest.json.tmp"
  echo "PERINGATAN: dump TERSIMPAN ($BERKAS) tetapi manifest gagal dibuat; backup belum bisa diverifikasi jumlahnya." >&2
  exit 5
fi
mv "$BERKAS.manifest.json.tmp" "$BERKAS.manifest.json"

echo "[backup] Selesai."
echo "  Berkas   : $BERKAS ($(du -h "$BERKAS" | cut -f1))"
echo "  Checksum : $BERKAS.sha256"
echo "  Manifest : $BERKAS.manifest.json  (koleksi: $(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['total_koleksi'])" "$BERKAS.manifest.json"), dokumen: $(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['total_dokumen'])" "$BERKAS.manifest.json"))"
echo "Langkah berikut: salin ke penyimpanan aman di luar Railway, lalu UJI pemulihan (scripts/pulihkan_alyssa.sh)."
