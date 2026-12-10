"""Rekon-Audit Tahap 2: tautkan transaksi bank ke supplier sebagai BUKTI (port dari Felis `integrasi/tautan.js`).

Keputusan produk: opsi B = hanya BUKTI. Modul ini TIDAK menyentuh `supplier_profiles` sama sekali: tidak menambah
pembayaran, tidak mengubah sisa transfer, tidak mengubah tagihan. Tautan hanya menjawab "transfer bank ini untuk supplier
mana" dan "supplier ini punya bukti transfer apa saja". Mengaktifkan pencatatan otomatis = pekerjaan terpisah.

Koleksi:
  rekonbank_tautan          {transaksi_id(UNIK), supplier_id, supplier_nama, entitas, tanggal, arah 'keluar'|'masuk', nominal, status 'aktif'|'dibatalkan',
                             catatan, oleh, waktu, diubah_oleh, diubah_waktu}
  rekonbank_tautan_riwayat  hanya ditambah: {id, transaksi_id, aksi TAUTKAN|UBAH_SUPPLIER|LEPAS, supplier_id_lama/baru, alasan, oleh, waktu}

Aturan yang dibawa dari Felis (jangan dilonggarkan):
  * Nama tidak pernah menjadi identitas. Yang mengikat `supplier_id` (8 heksadesimal huruf kecil) yang DIPILIH manusia, dan
    id itu harus ada di master supplier. Nama supplier diambil dari master, bukan dari masukan.
  * Uang keluar (pembayaran) DAN uang masuk (mis. pengembalian dana dari supplier yang sama) boleh ditautkan, dicatat dengan
    `arah`. Total keduanya TIDAK dicampur: keluar, masuk, dan bersih ditampilkan terpisah. Baris PEND belum bertanggal: ditolak.
  * Satu transaksi hanya punya satu tautan (kunci unik). Tautan yang dilepas membebaskan transaksinya lagi.
  * Mengubah/melepas wajib beralasan dan selalu meninggalkan riwayat. Mengubah ke supplier yang sama bukan koreksi: ditolak.
  * Entitas (PT/CV) melekat pada transaksinya dan tidak pernah dicampur dalam satu total.
"""
import re
import uuid
from datetime import datetime, timezone

from rekon_bank import TXNS, TAUTAN, ENTITAS, GalatInput

RIWAYAT = "rekonbank_tautan_riwayat"
POLA_SUPPLIER_ID = re.compile(r"^[0-9a-f]{8}$")


class Konflik(Exception):
    """Keadaan data tidak mengizinkan aksi ini (-> 409)."""


class TidakDitemukan(Exception):
    """Transaksi / tautan / supplier tidak ada (-> 404)."""


def _now():
    return datetime.now(timezone.utc).isoformat()


def normal_supplier_id(nilai) -> str:
    """Huruf besar diseragamkan, bukan ditolak: bedanya tidak terlihat di layar dan perbandingan di master persis."""
    return str(nilai or "").strip().lower()


async def ensure_indexes(db):
    await db[TAUTAN].create_index("transaksi_id", unique=True)
    await db[TAUTAN].create_index([("supplier_id", 1), ("status", 1)])
    await db[RIWAYAT].create_index([("transaksi_id", 1), ("waktu", 1)])


async def _supplier(db, supplier_id):
    sid = normal_supplier_id(supplier_id)
    if not sid:
        raise GalatInput("Pilih supplier dulu.")
    if not POLA_SUPPLIER_ID.match(sid):
        raise GalatInput("supplier_id harus tepat 8 digit heksadesimal dari Master Supplier (mis. a3f91b2c). "
                         "Pilih dari daftar, jangan diketik atau dikarang sendiri.")
    sup = await db.supplier_profiles.find_one({"id": sid}, {"_id": 0, "id": 1, "nama": 1, "status": 1})
    if not sup:
        raise TidakDitemukan("Supplier dengan id itu tidak ada di Master Supplier.")
    if sup.get("status") == "archived":
        raise Konflik(f"Supplier {sup.get('nama')} sudah diarsipkan. Pulihkan dulu atau pilih supplier lain.")
    return sup


async def _transaksi(db, transaksi_id):
    t = await db[TXNS].find_one({"id": str(transaksi_id or "")}, {"_id": 0})
    if not t:
        raise TidakDitemukan("Transaksi bank tidak ditemukan.")
    return t


def arah_dan_nominal(t):
    """('keluar', debit) atau ('masuk', kredit); None bila keduanya nol (sisa kop yang lolos penguraian, bukan uang)."""
    if float(t.get("debit") or 0) > 0:
        return "keluar", float(t["debit"])
    if float(t.get("kredit") or 0) > 0:
        return "masuk", float(t["kredit"])
    return None


def biaya_admin(t) -> bool:
    """Biaya admin bank (mis. 'BIAYA TXN', 'BIAYA ADM') ditanggung perusahaan, bukan pembayaran ke supplier."""
    import rekon_sync
    return rekon_sync.is_bank_fee({"catatan": (t or {}).get("keterangan"), "rekon": {"referensi_bank": (t or {}).get("referensi")}})


def layak_ditautkan(t) -> None:
    if biaya_admin(t):
        raise GalatInput("Ini biaya admin bank. Biaya admin ditanggung perusahaan dan tidak dihubungkan ke supplier.")
    if arah_dan_nominal(t) is None:
        raise GalatInput("Transaksi tanpa nominal tidak bisa ditautkan ke supplier.")
    if not t.get("tanggal"):
        raise GalatInput("Transaksi ini belum dibukukan BCA (PEND) sehingga belum punya tanggal. "
                         "Unggah mutasi berikutnya dulu supaya tanggalnya terisi.")


async def _catat(db, transaksi_id, aksi, lama, baru, alasan, oleh):
    await db[RIWAYAT].insert_one({"id": uuid.uuid4().hex, "transaksi_id": transaksi_id, "aksi": aksi,
                                  "supplier_id_lama": lama, "supplier_id_baru": baru,
                                  "alasan": alasan or "", "oleh": oleh, "waktu": _now()})


def _publik(d):
    if not d:
        return None
    return {k: d.get(k) for k in ("transaksi_id", "supplier_id", "supplier_nama", "entitas", "tanggal", "arah", "nominal",
                                  "status", "catatan", "oleh", "waktu", "diubah_oleh", "diubah_waktu", "koreksi")}


async def tautkan(db, transaksi_id, supplier_id, oleh="admin", catatan=""):
    t = await _transaksi(db, transaksi_id)
    layak_ditautkan(t)
    sup = await _supplier(db, supplier_id)
    ada = await db[TAUTAN].find_one({"transaksi_id": t["id"]}, {"_id": 0})
    if ada and ada.get("status") == "aktif":
        raise Konflik(f"Transaksi ini sudah ditautkan ke {ada.get('supplier_nama')} ({ada.get('supplier_id')}). "
                      "Kalau keliru, pakai Ubah supplier.")
    arah, nominal = arah_dan_nominal(t)
    dok = {"transaksi_id": t["id"], "supplier_id": sup["id"], "supplier_nama": sup["nama"], "entitas": t.get("entitas"),
           "tanggal": t["tanggal"], "arah": arah, "nominal": nominal, "status": "aktif",
           "catatan": str(catatan or "").strip()[:300], "oleh": oleh, "waktu": _now()}
    if ada:   # bekas tautan yang dilepas: barisnya tetap memegang kunci unik, jadi dipakai ulang
        await db[TAUTAN].update_one({"transaksi_id": t["id"]}, {"$set": {**dok, "diubah_oleh": None, "diubah_waktu": None}})
    else:
        await db[TAUTAN].insert_one(dict(dok))
    await _catat(db, t["id"], "TAUTKAN", None, sup["id"], dok["catatan"], oleh)
    return _publik(dok)


async def ubah_supplier(db, transaksi_id, supplier_id, alasan, oleh="admin"):
    alasan = str(alasan or "").strip()
    if not alasan:
        raise GalatInput("Alasan wajib diisi untuk mengubah supplier.")
    ada = await db[TAUTAN].find_one({"transaksi_id": str(transaksi_id or ""), "status": "aktif"}, {"_id": 0})
    if not ada:
        raise TidakDitemukan("Transaksi ini belum ditautkan.")
    sup = await _supplier(db, supplier_id)
    if sup["id"] == ada["supplier_id"]:
        raise Konflik("Supplier-nya sama dengan yang sekarang. Itu bukan koreksi.")
    await db[TAUTAN].update_one({"transaksi_id": ada["transaksi_id"]},
                                {"$set": {"supplier_id": sup["id"], "supplier_nama": sup["nama"],
                                          "diubah_oleh": oleh, "diubah_waktu": _now()}})
    await _catat(db, ada["transaksi_id"], "UBAH_SUPPLIER", ada["supplier_id"], sup["id"], alasan, oleh)
    return _publik(await db[TAUTAN].find_one({"transaksi_id": ada["transaksi_id"]}, {"_id": 0}))


async def set_koreksi(db, transaksi_id, koreksi):
    """Catat (atau hapus, bila None) pembayaran yang dikoreksi oleh pengembalian dana ini, supaya bisa dibatalkan persis."""
    if koreksi:
        await db[TAUTAN].update_one({"transaksi_id": transaksi_id}, {"$set": {"koreksi": koreksi}})
    else:
        await db[TAUTAN].update_one({"transaksi_id": transaksi_id}, {"$unset": {"koreksi": ""}})


async def tautan_aktif(db, transaksi_id):
    return await db[TAUTAN].find_one({"transaksi_id": str(transaksi_id or ""), "status": "aktif"}, {"_id": 0})


async def lepas(db, transaksi_id, alasan, oleh="admin"):
    alasan = str(alasan or "").strip()
    if not alasan:
        raise GalatInput("Alasan wajib diisi untuk melepas tautan.")
    ada = await db[TAUTAN].find_one({"transaksi_id": str(transaksi_id or ""), "status": "aktif"}, {"_id": 0})
    if not ada:
        raise TidakDitemukan("Transaksi ini belum ditautkan.")
    await db[TAUTAN].update_one({"transaksi_id": ada["transaksi_id"]},
                                {"$set": {"status": "dibatalkan", "diubah_oleh": oleh, "diubah_waktu": _now()}})
    await _catat(db, ada["transaksi_id"], "LEPAS", ada["supplier_id"], None, alasan, oleh)
    return {"ok": True}


async def tempel(db, hasil: dict) -> dict:
    """Beri tiap baris hasil pencarian (utama dan PEND) kunci `tautan` (None bila belum/sudah dilepas)."""
    baris = list(hasil.get("items") or []) + list((hasil.get("pending") or {}).get("items") or [])
    ids = [b["id"] for b in baris if b.get("id")]
    peta = {}
    if ids:
        async for d in db[TAUTAN].find({"transaksi_id": {"$in": ids}, "status": "aktif"}, {"_id": 0}):
            peta[d["transaksi_id"]] = _publik(d)
    for b in baris:
        b["tautan"] = peta.get(b.get("id"))
        b["biaya_admin"] = biaya_admin(b)
    return hasil


async def bukti_supplier(db, supplier_id):
    """Semua transfer bank yang ditautkan ke satu supplier. Total DIPISAH per entitas: PT dan CV membayar sebagian
    supplier yang sama dari rekening berbeda, dan menjumlahkannya membuat uang satu perusahaan tampak milik yang lain."""
    sid = normal_supplier_id(supplier_id)
    if not POLA_SUPPLIER_ID.match(sid):
        raise GalatInput("supplier_id tidak valid.")
    tauts = [d async for d in db[TAUTAN].find({"supplier_id": sid, "status": "aktif"}, {"_id": 0}).sort("tanggal", -1)]
    peta = {}
    if tauts:
        async for t in db[TXNS].find({"id": {"$in": [x["transaksi_id"] for x in tauts]}}, {"_id": 0}):
            peta[t["id"]] = t
    items, total = [], {}
    for x in tauts:
        t = peta.get(x["transaksi_id"], {})
        arah = x.get("arah") or "keluar"       # tautan lama (sebelum ada arah) selalu uang keluar
        items.append({**_publik(x), "arah": arah, "keterangan": t.get("keterangan"), "referensi": t.get("referensi")})
        tt = total.setdefault(x["entitas"], {"keluar": 0.0, "masuk": 0.0})
        tt[arah] = round(tt[arah] + float(x["nominal"]), 2)
    return {"supplier_id": sid, "jumlah": len(items), "items": items,
            "total_per_entitas": [{"entitas": k, "label": ENTITAS.get(k, k), "keluar": v["keluar"], "masuk": v["masuk"],
                                   "bersih": round(v["keluar"] - v["masuk"], 2), "total": v["keluar"]}   # `total` = keluar, untuk klien lama
                                  for k, v in sorted(total.items())]}


async def cari_supplier(db, q="", limit=20):
    """Daftar ringkas untuk pemilih supplier (tanpa jobs). Yang diarsipkan tidak ditawarkan."""
    filt = {"status": {"$ne": "archived"}}
    q = re.sub(r"\s+", " ", str(q or "")).strip()
    if q:
        sid = normal_supplier_id(q)
        nama = {"nama": re.compile(re.escape(q), re.IGNORECASE)}
        # ID supplier (8 heksadesimal, dari tombol "Salin ID" di halaman supplier) yang ditempel langsung dicari persis.
        filt.update({"$or": [{"id": sid}, nama]} if POLA_SUPPLIER_ID.match(sid) else nama)
    out = []
    async for s in db.supplier_profiles.find(filt, {"_id": 0, "id": 1, "nama": 1, "jenis": 1}).sort("nama", 1).limit(max(1, min(int(limit), 50))):
        out.append({"id": s.get("id"), "nama": s.get("nama"), "jenis": s.get("jenis") or ""})
    return {"items": out}


async def riwayat_tautan(db, transaksi_id):
    return {"items": [d async for d in db[RIWAYAT].find({"transaksi_id": str(transaksi_id or "")}, {"_id": 0}).sort("waktu", 1)]}
