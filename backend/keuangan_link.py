"""Link Keuangan: bagian keuangan mengisi lewat link pribadi tanpa login (/keuangan/{token}), Direktur menyetujui di Kas & Bank.
Alur: menunggu -> disetujui / ditolak -> ditransfer (keuangan mengirim bukti) -> bisa dibatalkan Direktur.
Uang baru tercatat keluar (Kas & Bank) saat ditransfer. Biaya kantor dan gaji sekaligus menjadi Biaya; HPP dan kasbon TIDAK, supaya Laba Rugi
tidak dobel (HPP dihitung dari menu Supplier) dan pengambilan pribadi tidak menjadi biaya.
Koleksi: keu_link {token}, keu_pengajuan, keu_saldo (laporan saldo nyata per rekening per hari)."""
import re
import uuid
from datetime import date, datetime, timedelta, timezone

import cashbank
import expenses

PENGAJUAN, SALDO, RUTIN = "keu_pengajuan", "keu_saldo", "keu_rutin"
JENIS = {"supplier": "Supplier / driver / kapal", "kantor": "Biaya kantor", "gaji": "Gaji", "kasbon": "Kasbon / keperluan pribadi"}
KATEGORI = {"kantor": "Biaya Kantor", "gaji": "Gaji & Honor Admin"}      # bawaan; Direktur bisa menggantinya saat menyetujui
# Akun biaya yang bisa dipilih di link -> (akun di Laba Rugi dan Buku Besar, tulisan tombol, nama penerima bawaan)
AKUN_BIAYA = {"gaji": [("Gaji Direksi", "Gaji Direktur", "Direktur"), ("Gaji Keuangan", "Gaji Keuangan", "Keuangan"), ("Gaji & Honor Admin", "Gaji admin / karyawan", "")],
              "kantor": [("Biaya Kantor", "Kantor (internet, ATK, alat)", ""), ("Jasa Profesional", "Konsultan pajak / notaris", ""), ("Biaya Bank & Pajak", "Biaya bank dan pajak", "")]}
ORANG = ("Direktur", "Keuangan")
MAKS_MENUNGGU = 40


def _now():
    return datetime.now(timezone.utc).isoformat()


def _s(v, n):
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip()[:n]


def _angka(v, nama="Nominal", nol=False):
    s = re.sub(r"[^\d]", "", str(v if v is not None else ""))
    n = int(s) if s else -1
    if n < 0 or (n == 0 and not nol):
        raise ValueError(f"{nama} belum diisi")
    if n > 100_000_000_000:
        raise ValueError(f"{nama} terlalu besar")
    return n


def publik(x):
    return {k: x.get(k) for k in ("id", "jenis", "kategori", "kepada", "nominal", "keterangan", "status", "alasan", "created_at", "akun_nama", "ditransfer_at", "gaji", "potong")}


async def ajukan(db, key, jenis, kepada, nominal, keterangan, foto_url, hari_ini, kategori=""):
    key = _s(key, 80)
    if len(key) < 8:
        raise ValueError("Muat ulang halaman lalu coba lagi")
    lama = await db[PENGAJUAN].find_one({"key": key}, {"_id": 0})
    if lama:
        return lama
    if jenis not in JENIS:
        raise ValueError("Pilih dulu untuk apa uangnya")
    kepada = _s(kepada, 100)
    if not kepada or (jenis == "kasbon" and kepada not in ORANG):
        raise ValueError("Pilih siapa yang mengambil" if jenis == "kasbon" else "Nama penerima belum diisi")
    kategori = _s(kategori, 60)
    if kategori and kategori not in [k for k, _, _ in AKUN_BIAYA.get(jenis, [])]:
        raise ValueError("Pilihan akun tidak dikenal. Muat ulang halaman")
    nominal = _angka(nominal)
    if nominal < 1000:
        raise ValueError("Nominal terlalu kecil. Tulis lengkap, contoh 350.000")
    if await db[PENGAJUAN].count_documents({"status": "menunggu"}) >= MAKS_MENUNGGU:
        raise ValueError("Masih banyak yang menunggu persetujuan. Hubungi Direktur dulu")
    x = {"id": uuid.uuid4().hex[:12], "key": key, "jenis": jenis, "kepada": kepada, "nominal": nominal, "keterangan": _s(keterangan, 200),
         "foto_url": foto_url, "status": "menunggu", "alasan": "", "tanggal": hari_ini, "created_at": _now(),
         "akun_id": None, "akun_nama": "", "kategori": kategori, "bukti_url": None, "txn_id": None, "expense_id": None, "ditransfer_at": None}
    await db[PENGAJUAN].update_one({"key": key}, {"$setOnInsert": x}, upsert=True)
    return await db[PENGAJUAN].find_one({"key": key}, {"_id": 0})


async def _ambil(db, pid):
    x = await db[PENGAJUAN].find_one({"id": pid}, {"_id": 0})
    if not x:
        raise KeyError("Pengajuan tidak ditemukan")
    return x


async def _ubah(db, pid, dari, isi, pesan):
    r = await db[PENGAJUAN].update_one({"id": pid, "status": dari}, {"$set": isi})
    if not r.matched_count:
        await _ambil(db, pid)
        raise ValueError(pesan)
    return await _ambil(db, pid)


async def setujui(db, pid, akun_id, kategori=""):
    a = await db[cashbank.ACCOUNTS].find_one({"id": akun_id})
    if not a:
        raise ValueError("Pilih rekening yang dipakai")
    x = await _ambil(db, pid)
    kat = (_s(kategori, 60) or x.get("kategori") or KATEGORI[x["jenis"]]) if x["jenis"] in KATEGORI else ""
    return await _ubah(db, pid, "menunggu", {"status": "disetujui", "akun_id": akun_id, "akun_nama": a.get("nama") or "", "kategori": kat, "diputus_at": _now()}, "Pengajuan ini sudah diproses")


async def tolak(db, pid, alasan):
    return await _ubah(db, pid, {"$in": ["menunggu", "disetujui"]}, {"status": "ditolak", "alasan": _s(alasan, 200), "diputus_at": _now()}, "Pengajuan ini sudah ditransfer atau ditolak")


async def ditransfer(db, pid, bukti_url, hari_ini, entitas="pt-alyssa"):
    """Catat uang keluar. Aman diulang: mutasi memakai kunci per pengajuan dan biaya dicari dulu dari referensinya."""
    x = await _ambil(db, pid)
    if x["status"] == "ditransfer" and x.get("ditransfer_at"):
        return x
    if x["status"] not in ("disetujui", "ditransfer"):
        raise ValueError("Belum disetujui Direktur. Jangan transfer dulu" if x["status"] == "menunggu" else "Pengajuan ini tidak berlaku")
    await _ubah(db, pid, {"$in": ["disetujui", "ditransfer"]}, {"status": "ditransfer", "tgl_transfer": x.get("tgl_transfer") or hari_ini, "bukti_url": bukti_url or x.get("bukti_url")}, "Pengajuan ini sudah berubah")
    tgl, ref = x.get("tgl_transfer") or hari_ini, f"KEU-{pid}"
    ket = f"{JENIS[x['jenis']]}: {x['kepada']}" + (f", {x['keterangan']}" if x["keterangan"] else "")
    t = {"id": None}                                   # gaji yang habis dipotong kasbon: tidak ada uang keluar
    if x["nominal"] > 0:
        t, _ = await cashbank.add_txn(db, x["akun_id"], "keluar", x["nominal"], tgl, ket, hari_ini, bukti_url, x["jenis"] if x["jenis"] == "kasbon" else "pengajuan",
                                      {"type": "pengajuan_keuangan", "id": pid}, f"keu:{pid}")
    eid = None
    if x["kategori"]:
        e = await db[expenses.EXPENSES].find_one({"referensi": ref, "status": "active"})
        if not e:
            e = await expenses.create_expense(db, {"entity_id": entitas, "nominal": x.get("gaji") or x["nominal"], "tanggal": tgl, "kategori": x["kategori"], "deskripsi": ket,
                                                   "metode": "Transfer", "referensi": ref}, created_by="keuangan")
            if e.get("error"):
                raise ValueError(e["error"])
        eid = e["id"]
    await db[PENGAJUAN].update_one({"id": pid}, {"$set": {"txn_id": t["id"], "expense_id": eid, "ditransfer_at": _now()}})
    return await _ambil(db, pid)


async def batalkan(db, pid, alasan):
    """Koreksi setelah ditransfer: mutasi kas dan biaya ikut dibatalkan (void, tidak dihapus)."""
    x, alasan = await _ambil(db, pid), _s(alasan, 200)
    if x["status"] != "ditransfer":
        raise ValueError("Hanya yang sudah ditransfer yang bisa dibatalkan")
    if not alasan:
        raise ValueError("Alasan wajib diisi")
    t = await db[cashbank.TXNS].find_one({"key": f"keu:{pid}", "void": False})
    if t:
        await cashbank.void_txn(db, t["id"], alasan, allow_auto=True)
    e = await db[expenses.EXPENSES].find_one({"referensi": f"KEU-{pid}", "status": "active"})
    if e:
        await expenses.void_expense(db, e["id"], reason=alasan)
    return await _ubah(db, pid, "ditransfer", {"status": "dibatalkan", "alasan": alasan}, "Pengajuan ini sudah berubah")


async def lapor_saldo(db, akun_id, saldo, hari_ini):
    a = next((x for x in (await cashbank.list_accounts(db))["items"] if x["id"] == akun_id), None)
    if not a:
        raise ValueError("Pilih rekeningnya dulu")
    n = _angka(saldo, "Saldo", nol=True)
    await db[SALDO].update_one({"akun_id": akun_id, "tanggal": hari_ini}, {"$set": {"akun_nama": a["nama"], "saldo": n, "saldo_aplikasi": a["saldo"], "at": _now()}}, upsert=True)
    return {"ok": True}


async def daftar(db, status, n=30):
    return [x async for x in db[PENGAJUAN].find({"status": {"$in": status}}, {"_id": 0}).sort("created_at", -1).limit(n)]


async def catatan_lama(db, n=12):
    """Catatan yang pernah dipakai per akun (atau per jenis kalau tanpa akun): paling sering dulu, lalu terbaru. Yang ditolak tidak ikut."""
    hitung = {}
    async for x in db[PENGAJUAN].find({"status": {"$nin": ["ditolak", "dibatalkan"]}, "keterangan": {"$nin": ["", None]}}, {"_id": 0, "jenis": 1, "kategori": 1, "keterangan": 1, "created_at": 1}):
        d = hitung.setdefault(x.get("kategori") or x["jenis"], {}).setdefault(x["keterangan"].lower(), {"v": x["keterangan"], "n": 0, "t": ""})
        d["n"] += 1
        if str(x.get("created_at") or "") >= d["t"]:
            d.update(v=x["keterangan"], t=str(x.get("created_at") or ""))
    return {k: [x["v"] for x in sorted(sorted(v.values(), key=lambda x: x["t"], reverse=True), key=lambda x: -x["n"])[:n]] for k, v in hitung.items()}


async def kasbon(db):
    """Sisa kasbon per orang = yang sudah diambil dikurangi yang sudah (atau sedang) dipotong dari gaji."""
    out = {o: 0 for o in ORANG}
    async for x in db[PENGAJUAN].find({"jenis": "kasbon", "status": "ditransfer"}, {"_id": 0, "kepada": 1, "nominal": 1}):
        out[x["kepada"]] = out.get(x["kepada"], 0) + x["nominal"]
    async for x in db[PENGAJUAN].find({"potong": {"$gt": 0}, "status": {"$in": ["disetujui", "ditransfer"]}}, {"_id": 0, "orang": 1, "potong": 1}):
        out[x["orang"]] = out.get(x["orang"], 0) - x["potong"]
    return out


# ── Angsuran rutin (KPR, mobil, motor, online): diisi sekali, tiap bulan satu tekan menjadi pengajuan kasbon ──
async def simpan_rutin(db, nama, nominal, tgl, kepada, rid=None):
    nama, kepada, nominal = _s(nama, 60), _s(kepada, 20) or "Direktur", _angka(nominal)
    if len(nama) < 3:
        raise ValueError("Nama angsuran belum diisi")
    if kepada not in ORANG:
        raise ValueError("Pilih atas nama siapa")
    if nominal < 1000:
        raise ValueError("Nominal terlalu kecil. Tulis lengkap, contoh 2.500.000")
    t = _angka(tgl, "Tanggal jatuh tempo")
    if not 1 <= t <= 31:
        raise ValueError("Tanggal jatuh tempo harus 1 sampai 31")
    isi = {"nama": nama, "nominal": nominal, "tgl": t, "kepada": kepada}
    if rid:
        if not (await db[RUTIN].update_one({"id": rid, "aktif": True}, {"$set": isi})).matched_count:
            raise KeyError("Angsuran tidak ditemukan")
        return {"id": rid, **isi}
    async for x in db[RUTIN].find({"aktif": True}, {"_id": 0}):
        if x["nama"].lower() == nama.lower():
            raise ValueError(f"{nama} sudah ada. Ubah yang itu saja")
    if await db[RUTIN].count_documents({"aktif": True}) >= 30:
        raise ValueError("Angsuran rutin sudah terlalu banyak")
    x = {"id": uuid.uuid4().hex[:10], **isi, "aktif": True, "created_at": _now()}
    await db[RUTIN].insert_one(dict(x))
    return x


async def hapus_rutin(db, rid):
    """Hanya hilang dari daftar tombol; pengajuan yang sudah dibuat tidak berubah."""
    if not (await db[RUTIN].update_one({"id": rid, "aktif": True}, {"$set": {"aktif": False}})).matched_count:
        raise KeyError("Angsuran tidak ditemukan")
    return {"ok": True}


async def daftar_rutin(db, hari_ini):
    """Dengan status bulan ini. Jatuh tempo 31 di bulan pendek jatuh di hari terakhirnya."""
    y, m = int(hari_ini[:4]), int(hari_ini[5:7])
    akhir = (date(y + m // 12, m % 12 + 1, 1) - timedelta(days=1)).day
    ada = {x["rutin_id"]: x["status"] async for x in db[PENGAJUAN].find({"rutin_bulan": hari_ini[:7], "status": {"$in": ["menunggu", "disetujui", "ditransfer"]}}, {"_id": 0, "rutin_id": 1, "status": 1})}
    out = []
    async for x in db[RUTIN].find({"aktif": True}, {"_id": 0}):
        tempo = f"{hari_ini[:7]}-{min(x['tgl'], akhir):02d}"
        out.append({**{k: x[k] for k in ("id", "nama", "nominal", "tgl", "kepada")}, "tempo": tempo, "sisa_hari": (date.fromisoformat(tempo) - date.fromisoformat(hari_ini)).days, "status": ada.get(x["id"])})
    return sorted(out, key=lambda x: (x["status"] is not None, x["tempo"], x["nama"]))


async def ajukan_rutin(db, rid, hari_ini):
    """Satu angsuran satu kali per bulan. Kalau yang lama ditolak atau dibatalkan, boleh diajukan lagi."""
    x = await db[RUTIN].find_one({"id": rid, "aktif": True}, {"_id": 0})
    if not x:
        raise KeyError("Angsuran tidak ditemukan")
    bulan = hari_ini[:7]
    lama = [p async for p in db[PENGAJUAN].find({"rutin_id": rid, "rutin_bulan": bulan}, {"_id": 0, "status": 1})]
    if any(p["status"] in ("menunggu", "disetujui", "ditransfer") for p in lama):
        raise ValueError(f"{x['nama']} bulan ini sudah diajukan")
    p = await ajukan(db, f"rutin:{rid}:{bulan}:{len(lama)}", "kasbon", x["kepada"], x["nominal"], x["nama"], None, hari_ini)
    await db[PENGAJUAN].update_one({"id": p["id"]}, {"$set": {"rutin_id": rid, "rutin_bulan": bulan}})
    return p


# ── Gaji mingguan: gaji penuh menjadi biaya, kasbon dipotong, yang ditransfer hanya selisihnya ──
GAJI = {"Direktur": ("gaji_direktur", "Gaji Direksi"), "Keuangan": ("gaji_keuangan", "Gaji Keuangan")}
_BLN = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Ags", "Sep", "Okt", "Nov", "Des")


def minggu(hari_ini):
    """Senin sampai Minggu dari tanggal itu -> (awal, akhir, teks)."""
    d = date.fromisoformat(hari_ini)
    a = d - timedelta(days=d.weekday())
    b = a + timedelta(days=6)
    return a.isoformat(), b.isoformat(), f"{a.day} {_BLN[a.month - 1]} sampai {b.day} {_BLN[b.month - 1]}"


def saran_potong(gaji, sisa, kali):
    """Cicil kasbon sesuai SOP (bawaan 4 kali), paling banyak setengah gaji supaya tetap ada yang dibawa pulang."""
    return max(0, min(sisa, -(-sisa // (kali or 4)), gaji // 2)) if sisa > 0 else 0


async def _gaji_minggu(db, orang, awal, akhir):
    return await db[PENGAJUAN].find_one({"jenis": "gaji", "kategori": GAJI[orang][1], "status": {"$in": ["menunggu", "disetujui", "ditransfer"]}, "tanggal": {"$gte": awal, "$lte": akhir}}, {"_id": 0})


async def gaji_ringkas(db, sop, hari_ini):
    awal, akhir, teks = minggu(hari_ini)
    sisa, bulan, out = await kasbon(db), hari_ini[:7], []
    semua = [x async for x in db[PENGAJUAN].find({"status": "ditransfer", "jenis": {"$in": ["gaji", "kasbon"]}}, {"_id": 0})]
    for o, (kunci, kat) in GAJI.items():
        bln = [x for x in semua if str(x.get("tgl_transfer") or x.get("tanggal"))[:7] == bulan]
        g, x = sop.get(kunci) or 0, await _gaji_minggu(db, o, awal, akhir)
        out.append({"orang": o, "gaji": g, "kasbon": sisa.get(o, 0), "saran_potong": saran_potong(g, sisa.get(o, 0), sop.get("kali_potong")),
                    "minggu_ini": {"id": x["id"], "status": x["status"], "nominal": x["nominal"], "potong": x.get("potong") or 0} if x else None,
                    "bulan": {"gaji": sum(y.get("gaji") or y["nominal"] for y in bln if y["jenis"] == "gaji" and y.get("kategori") == kat), "kasbon": sum(y["nominal"] for y in bln if y["jenis"] == "kasbon" and y["kepada"] == o),
                              "potong": sum(y.get("potong") or 0 for y in bln if y.get("orang") == o)}})
    return {"minggu": teks, "orang": out}


async def bayar_gaji(db, orang, gaji, potong, akun_id, hari_ini, entitas="pt-alyssa"):
    """Direktur menyetujui gaji minggu ini. Satu orang satu kali per minggu. Kalau habis dipotong kasbon, langsung selesai tanpa transfer."""
    if orang not in GAJI:
        raise ValueError("Pilih gaji siapa")
    gaji, potong = _angka(gaji, "Gaji"), _angka(potong or 0, "Potongan", nol=True)
    a = await db[cashbank.ACCOUNTS].find_one({"id": akun_id})
    if not a:
        raise ValueError("Pilih rekening yang dipakai")
    awal, akhir, teks = minggu(hari_ini)
    if await _gaji_minggu(db, orang, awal, akhir):
        raise ValueError(f"Gaji {orang} minggu ini sudah ada. Batalkan yang itu dulu kalau mau diganti")
    if potong > max(0, (await kasbon(db)).get(orang, 0)):
        raise ValueError("Potongan lebih besar dari sisa kasbon")
    if potong > gaji:
        raise ValueError("Potongan lebih besar dari gajinya")
    n = await db[PENGAJUAN].count_documents({"kunci_gaji": f"{orang}:{awal}"})
    key = f"gaji:{orang}:{awal}:{n}"                   # dua kali tekan bersamaan memakai kunci yang sama -> satu catatan
    x = {"id": uuid.uuid4().hex[:12], "key": key, "kunci_gaji": f"{orang}:{awal}", "jenis": "gaji", "kepada": orang, "orang": orang, "nominal": gaji - potong, "gaji": gaji, "potong": potong, "keterangan": teks.replace(" sampai", ""),
         "foto_url": None, "status": "disetujui", "alasan": "", "tanggal": hari_ini, "created_at": _now(), "diputus_at": _now(), "akun_id": akun_id, "akun_nama": a.get("nama") or "", "kategori": GAJI[orang][1],
         "bukti_url": None, "txn_id": None, "expense_id": None, "ditransfer_at": None}
    await db[PENGAJUAN].update_one({"key": key}, {"$setOnInsert": x}, upsert=True)
    x = await db[PENGAJUAN].find_one({"key": key}, {"_id": 0})
    return await ditransfer(db, x["id"], None, hari_ini, entitas) if x["nominal"] == 0 else x
