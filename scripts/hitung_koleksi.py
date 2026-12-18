#!/usr/bin/env python3
"""Hitung dokumen per koleksi (HANYA nama koleksi dan jumlah; tidak membaca isi data).

Dipakai oleh backup_alyssa.sh / pulihkan_alyssa.sh untuk membuat 'manifest' dan membandingkan
database asli dengan hasil pulihan. Baca-saja: tidak menulis apa pun ke database.

Env:  MONGO_URL (wajib), DB_NAME (wajib).  Hasil: JSON ke stdout. Tidak pernah mencetak MONGO_URL.
"""
import json
import os
import sys


def hitung(db) -> dict:
    return {nama: db[nama].count_documents({}) for nama in sorted(db.list_collection_names())
            if not nama.startswith("system.")}


def main() -> int:
    url, nama_db = os.environ.get("MONGO_URL", "").strip(), os.environ.get("DB_NAME", "").strip()
    if not url or not nama_db:
        print("ERROR: set MONGO_URL dan DB_NAME di lingkungan (jangan ditulis di command line).", file=sys.stderr)
        return 2
    from pymongo import MongoClient  # diimpor di sini supaya hitung() bisa dites tanpa koneksi
    klien = MongoClient(url, serverSelectionTimeoutMS=15000)
    try:
        data = hitung(klien[nama_db])
    except Exception as e:  # pesan galat bisa memuat host; tampilkan jenisnya saja
        print(f"ERROR: gagal membaca database ({type(e).__name__}).", file=sys.stderr)
        return 1
    print(json.dumps({"db": nama_db, "total_koleksi": len(data), "total_dokumen": sum(data.values()), "koleksi": data},
                     indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
