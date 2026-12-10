"""Rekening koran BCA: unggah (PDF), simpan tanpa duplikat, riwayat impor, dan pencarian transaksi.

Port dari Felis-Alyssa (Rekonsiliasi Bank / Audit). Parser murni ada di `rekon_bank_parse.py`; modul ini = DB (Mongo).

Koleksi (sengaja terpisah dari `bank_payment_imports` milik rekon_sync):
  rekonbank_imports {id, entitas, no_rekening, berkas, format, periode, rentang, dibaca, baru, sudah_ada, dilunasi_pending,
                     perlu_diperiksa, waktu, oleh}
  rekonbank_txns    {id, import_id, entitas, no_rekening, tanggal|None(PEND), keterangan, debit, kredit, saldo, referensi,
                     masalah[], status_data, kembar_ke, sidik(UNIK), ...}

Aturan yang dibawa dari Felis (jangan dilonggarkan; gagalnya diam-diam, hanya angka yang salah):
  * Entitas (PT/CV) WAJIB disebut saat unggah, TIDAK ada nilai bawaan. Nilai tak dikenal saat menyaring ditolak, bukan jatuh ke "Semua".
  * Satu nomor rekening hanya milik satu entitas (409 bila berbeda).
  * Entitas ikut menyusun `sidik` dan kunci pembanding lintas cetakan.
  * Tiga langkah jalur unggah, SEBELUM satu baris pun disisipkan, urutannya tetap:
      1. pelunasan  : isi tanggal baris PEND yang tersimpan
      2. baca ulang : DB dibaca ulang (baris yang baru dilunasi sudah bertanggal)
      3. sudah_tersimpan: lewati transaksi yang sudah ada dari cetakan lain
    lalu 4. sisipkan sisanya (indeks unik `sidik` yang menahan terakhir).
  * Baris PEND ditarik TERPISAH dari pencarian (kriteria sama minus tanggal): filter tanggal selalu membuang NULL.
  * Hasil kosong tidak pernah dinyatakan "belum dibayar" — itu urusan tampilan, tapi data PEND wajib ikut dilaporkan.
"""
import hashlib
import re
import uuid
from datetime import datetime, timezone

import rekon_bank_parse as P

IMPORTS = "rekonbank_imports"
TXNS = "rekonbank_txns"
TAUTAN = "rekonbank_tautan"   # diisi modul rekon_tautan; dibaca di sini untuk filter "sudah/belum ditautkan"

ENTITAS = {
    "PT_ALYSSA_AUTO_LOGISTIK": "PT Alyssa Auto Logistik",
    "CV_ALYSSA_TRANS_UTAMA": "CV Alyssa Trans Utama",
}


class GalatInput(ValueError):
    """Masukan tidak sah (-> 400/422)."""


class KonflikRekening(Exception):
    """Nomor rekening sudah tercatat milik entitas lain (-> 409)."""


def _now():
    return datetime.now(timezone.utc).isoformat()


def kode_entitas(nilai):
    """Kode dari kode resmi ATAU label yang dibaca orang; None bila kosong/tidak dikenali. Tidak ada nilai bawaan."""
    teks = str(nilai or "").strip()
    if not teks:
        return None
    rapi = re.sub(r"^_+|_+$", "", re.sub(r"[^A-Z0-9]+", "_", teks.upper()))
    if rapi in ENTITAS:
        return rapi
    return next((k for k, v in ENTITAS.items() if re.sub(r"[^A-Z0-9]+", "_", v.upper()) == rapi), None)


def daftar_entitas():
    return [{"kode": k, "label": v} for k, v in ENTITAS.items()]


def norm_rek(no):
    """0072890271 dan 00072890271 = rekening yang sama: bandingkan tanpa nol di depan."""
    d = re.sub(r"\D", "", str(no or "")).lstrip("0")
    return d or None


# ───────────────────────────── pembanding lintas cetakan (pending.js) ─────────────────────────────

# Yang panjang diperiksa lebih dulu: "BI-FAST DB" sebelum "BIF".
AWALAN_JENIS = ["trsf e-banking db", "trsf e-banking cr", "trsf e-banking", "byr via e-banking",
                "bi-fast db", "bi-fast cr", "bi-fast", "bif"]


def _seragam(teks):
    return re.sub(r"\s+", " ", str(teks or "").lower()).strip()


def inti_keterangan(teks):
    """Keterangan tanpa awalan jenis transaksi. HANYA untuk membandingkan; yang tersimpan tetap kalimat asli bank."""
    rapi = _seragam(teks)
    for a in AWALAN_JENIS:
        if rapi == a:
            return rapi
        if rapi.startswith(a + " "):
            sisa = rapi[len(a) + 1:].strip()
            return rapi if sisa == "" else sisa
    return rapi


def hitung_sidik(entitas, no_rek, tanggal, keterangan, debit, kredit, referensi, kembar_ke):
    bahan = "|".join([str(entitas or ""), str(norm_rek(no_rek) or ""), str(tanggal or ""), _seragam(keterangan),
                      f"{float(debit or 0):.2f}", f"{float(kredit or 0):.2f}", _seragam(referensi), str(int(kembar_ke or 1))])
    return hashlib.sha1(bahan.encode("utf-8")).hexdigest()


def _kunci(t, no_rek, entitas):
    """Kunci pembanding TANPA tanggal. Saldo berjalan yang menahan: tak pernah berulang untuk dua transaksi berbeda."""
    return "|".join([str(t.get("entitas") or entitas or ""), str(t.get("no_rekening") or no_rek or ""),
                     inti_keterangan(t.get("keterangan")), f"{float(t.get('debit') or 0):.2f}",
                     f"{float(t.get('kredit') or 0):.2f}", f"{float(t['saldo']):.2f}"])


def _bisa_dibandingkan(t):
    """Tanpa saldo: penahan satu-satunya hilang. Tanpa nominal: bukan uang, melainkan sisa kop."""
    if t.get("saldo") is None or t.get("saldo") == "":
        return False
    return float(t.get("debit") or 0) > 0 or float(t.get("kredit") or 0) > 0


def _kelompokkan(daftar, no_rek, entitas, saring):
    peta = {}
    for t in daftar:
        if _bisa_dibandingkan(t) and saring(t):
            peta.setdefault(_kunci(t, no_rek, entitas), []).append(t)
    return peta


def cocokkan_pending(tersimpan, baru, no_rek=None, entitas=None):
    """Baris PEND tersimpan yang dilunasi transaksi baru bertanggal. Hanya yang cocok TEPAT SATU di kedua sisi
    dilunasi; yang meragukan dilaporkan, tidak pernah ditebak (tanggal salah tidak menimbulkan galat apa pun)."""
    pend = _kelompokkan(tersimpan, no_rek, entitas, lambda t: not t.get("tanggal"))
    bertgl = _kelompokkan(baru, no_rek, entitas, lambda t: bool(t.get("tanggal")))
    promosi, ragu = [], []
    for k, dp in pend.items():
        db_ = bertgl.get(k)
        if not db_:
            continue
        if len(dp) == 1 and len(db_) == 1:
            promosi.append({"id": dp[0]["id"], "tanggal": db_[0]["tanggal"]})
        else:
            ragu.append({"keterangan": dp[0]["keterangan"], "pending": len(dp), "bertanggal": len(db_)})
    return promosi, ragu


def sudah_tersimpan(tersimpan, baru, no_rek=None, entitas=None):
    """Transaksi baru yang sudah tersimpan dari cetakan lain (PEND dengan versi bertanggal tersimpan, atau baris
    bertanggal yang sama persis di tanggal SAMA). Hanya yang cocok dengan tepat SATU baris tersimpan dilewati:
    melewatkan transaksi sungguhan jauh lebih berbahaya daripada satu baris kembar yang bisa diperiksa mata."""
    lama = _kelompokkan(tersimpan, no_rek, entitas, lambda t: True)
    lewat = []
    for t in baru:
        if not _bisa_dibandingkan(t):
            continue
        kand = lama.get(_kunci(t, no_rek, entitas))
        if not kand or len(kand) != 1:
            continue
        satu = kand[0]
        if not t.get("tanggal"):
            if satu.get("tanggal"):
                lewat.append(t)
            continue
        if satu.get("tanggal") == t["tanggal"]:
            lewat.append(t)
    return lewat


# ───────────────────────────── DB ─────────────────────────────

async def ensure_indexes(db):
    await db[TXNS].create_index("sidik", unique=True)
    await db[TXNS].create_index([("entitas", 1), ("tanggal", -1)])
    await db[TXNS].create_index("import_id")
    await db[IMPORTS].create_index([("entitas", 1), ("waktu", -1)])


async def periksa_berkas(data: bytes, nama: str):
    """Baca periodenya TANPA menyimpan apa pun (dipakai mengurutkan batch & memeriksa batas sebelum menyimpan).
    Menolak di tengah jalan meninggalkan sebagian bulan masuk, sebagian belum, dan pemakai tak tahu sampai mana."""
    import asyncio
    h = await asyncio.to_thread(P.baca_pdf, data, nama)
    trx = h["transaksi"]
    return {"berkas": nama, "format": h["format"], "periode": h["periode"], "rentang": h["rentang"],
            "no_rekening": h["no_rekening"], "dibaca": len(trx), "pending": h["pending"],
            "ringkas": P.ringkas_validasi(trx)}


async def _tersimpan(db, kode, no_rek, mn, mx):
    """Baris tersimpan yang perlu dibandingkan: semua PEND, plus yang bertanggal di jendela [mn, mx].
    mx None = tanpa batas atas (dipakai bila berkas memuat PEND: versi bertanggalnya bisa jatuh kapan saja sesudahnya)."""
    q = {"entitas": kode}
    if no_rek:
        q["no_rekening"] = no_rek
    cond = [{"tanggal": None}]
    if mn:
        cond.append({"tanggal": {"$gte": mn} if mx is None else {"$gte": mn, "$lte": mx}})
    q["$or"] = cond
    return [d async for d in db[TXNS].find(q, {"_id": 0})]


def _jendela(h, trx):
    """Jendela tanggal pembanding. Mencakup rentang yang TERCETAK di kop (periode / rentang), bukan hanya tanggal baris
    bertanggal: cetakan Mutasi yang isinya cuma baris PEND tidak punya satu pun baris bertanggal, padahal versi
    bertanggal transaksinya mungkin sudah tersimpan dari e-statement."""
    import calendar
    tgls = [t["tanggal"] for t in trx if t["tanggal"]]
    mn = min(tgls) if tgls else None
    mx = max(tgls) if tgls else None
    if h.get("rentang"):
        mn = min(mn, h["rentang"]["mulai"]) if mn else h["rentang"]["mulai"]
        mx = max(mx, h["rentang"]["selesai"]) if mx else h["rentang"]["selesai"]
    elif h.get("periode"):
        b, t = h["periode"]["bulan"], h["periode"]["tahun"]
        awal, akhir = f"{t:04d}-{b:02d}-01", f"{t:04d}-{b:02d}-{calendar.monthrange(t, b)[1]:02d}"
        mn = min(mn, awal) if mn else awal
        mx = max(mx, akhir) if mx else akhir
    if any(not t["tanggal"] for t in trx):
        mx = None
    return mn, mx


async def simpan_unggahan(db, data: bytes, nama: str, entitas, oleh: str = "admin"):
    kode = kode_entitas(entitas)
    if not kode:
        raise GalatInput("Pilih dulu rekening milik siapa (PT atau CV). Tidak ada pilihan bawaan.")
    import asyncio
    h = await asyncio.to_thread(P.baca_pdf, data, nama)
    trx = h["transaksi"]
    no_rek = norm_rek(h["no_rekening"])

    # Satu nomor rekening hanya milik satu entitas.
    if no_rek:
        lain = await db[IMPORTS].find_one({"no_rekening": no_rek, "entitas": {"$ne": kode}}, {"_id": 0, "entitas": 1})
        if lain:
            raise KonflikRekening(f"Nomor rekening {h['no_rekening']} sudah tercatat milik {ENTITAS.get(lain['entitas'], lain['entitas'])}, "
                                  f"bukan {ENTITAS[kode]}. Periksa pilihan pemilik rekening.")

    tgls = sorted(t["tanggal"] for t in trx if t["tanggal"])
    jmn, jmx = _jendela(h, trx)

    # Irisan periode: transaksi tersimpan (dari unggahan lain) yang tanggalnya jatuh di rentang berkas ini.
    irisan = 0
    if tgls:
        mn, mx = tgls[0], tgls[-1]
        qi = {"entitas": kode, "tanggal": {"$gte": mn, "$lte": mx}}
        if no_rek:
            qi["no_rekening"] = no_rek
        irisan = await db[TXNS].count_documents(qi)

    # 1. PELUNASAN: isi tanggal baris PEND tersimpan yang dilunasi transaksi baru.
    tersimpan = await _tersimpan(db, kode, no_rek, jmn, jmx)
    promosi, ragu = cocokkan_pending(tersimpan, trx, no_rek, kode)
    dilunasi = 0
    by_id = {d["id"]: d for d in tersimpan}
    from pymongo.errors import DuplicateKeyError, BulkWriteError
    for p in promosi:
        d = by_id[p["id"]]
        masalah = [m for m in d.get("masalah", []) if m not in (P.PENANDA_PENDING, "Tanggal kosong.")]
        sidik_baru = hitung_sidik(kode, no_rek, p["tanggal"], d["keterangan"], d["debit"], d["kredit"], d.get("referensi"), d.get("kembar_ke", 1))
        try:
            await db[TXNS].update_one({"id": p["id"], "tanggal": None}, {"$set": {
                "tanggal": p["tanggal"], "sidik": sidik_baru, "masalah": masalah, "pending": False,
                "status_data": "valid" if not masalah else "perlu_diperiksa"}})
            dilunasi += 1
        except DuplicateKeyError:
            ragu.append({"keterangan": d["keterangan"], "pending": 1, "bertanggal": 1})

    # 2. BACA ULANG: baris yang baru dilunasi kini terbaca bertanggal.
    tersimpan = await _tersimpan(db, kode, no_rek, jmn, jmx)

    # 3. Lewati yang sudah tersimpan dari cetakan lain (objek aslinya, dikenali lewat identitas).
    lewat = {id(t) for t in sudah_tersimpan(tersimpan, trx, no_rek, kode)}
    kandidat = [t for t in trx if id(t) not in lewat]

    # 4. SISIPKAN sisanya. Indeks unik `sidik` yang menahan duplikat sebenarnya.
    imp_id = uuid.uuid4().hex[:12]
    docs = []
    for t in kandidat:
        docs.append({
            "id": uuid.uuid4().hex[:16], "import_id": imp_id, "entitas": kode, "no_rekening": no_rek,
            "berkas_sumber": nama, "baris_sumber": t["baris_sumber"], "tanggal": t["tanggal"],
            "tanggal_ambigu": t["tanggal_ambigu"], "keterangan": t["keterangan"], "debit": t["debit"], "kredit": t["kredit"],
            "saldo": t["saldo"], "referensi": t["referensi"], "masalah": t["masalah"], "status_data": t["status_data"],
            "duplikat": t["duplikat"], "kembar_ke": t["kembar_ke"], "pending": t["tanggal"] is None,
            "sidik": hitung_sidik(kode, no_rek, t["tanggal"], t["keterangan"], t["debit"], t["kredit"], t["referensi"], t["kembar_ke"]),
            "created_at": _now(),
        })
    ada = set()
    for i in range(0, len(docs), 500):
        ch = [d["sidik"] for d in docs[i:i + 500]]
        async for r in db[TXNS].find({"sidik": {"$in": ch}}, {"_id": 0, "sidik": 1}):
            ada.add(r["sidik"])
    baru_docs = [d for d in docs if d["sidik"] not in ada]
    tersisip = 0
    if baru_docs:
        try:
            res = await db[TXNS].insert_many([dict(d) for d in baru_docs], ordered=False)
            tersisip = len(res.inserted_ids)
        except BulkWriteError as e:   # balapan dua unggahan: yang menang indeks unik
            tersisip = int((e.details or {}).get("nInserted", 0))

    rekam = {
        "id": imp_id, "entitas": kode, "no_rekening": no_rek, "berkas": nama, "format": h["format"], "sheet": h["sheet"],
        "periode": h["periode"], "rentang": h["rentang"], "dibaca": len(trx), "baru": tersisip,
        "sudah_ada": len(trx) - tersisip, "dilunasi_pending": dilunasi, "ragu_pending": len(ragu),
        "pending_baru": sum(1 for d in baru_docs if d["pending"]),
        "perlu_diperiksa": sum(1 for d in baru_docs if d["status_data"] == "perlu_diperiksa"),
        "irisan": irisan, "waktu": _now(), "oleh": oleh,
    }
    await db[IMPORTS].insert_one(dict(rekam))
    rekam["lewat_cetakan_lain"] = len(lewat)
    return rekam


async def riwayat(db, entitas=None, limit=200):
    q = {}
    if entitas:
        k = kode_entitas(entitas)
        if not k:
            raise GalatInput("Entitas tidak dikenali.")
        q["entitas"] = k
    items = [dict(d, entitas_label=ENTITAS.get(d["entitas"], d["entitas"]))
             async for d in db[IMPORTS].find(q, {"_id": 0}).sort("waktu", -1).limit(max(1, min(int(limit), 500)))]
    return {"items": items, "jumlah_transaksi": await db[TXNS].count_documents(q)}


# ───────────────────────────── pencarian ─────────────────────────────

def _kriteria(kr: dict) -> dict:
    """Validasi & rapikan. Nilai yang tidak dikenali DITOLAK, bukan jatuh ke 'Semua' (salah ketik yang diam-diam berarti
    seluruh perusahaan akan memunculkan transaksi perusahaan lain tanpa gejala)."""
    out = {}
    ent = str(kr.get("entitas") or "").strip()
    if ent:
        k = kode_entitas(ent)
        if not k:
            raise GalatInput("Entitas tidak dikenali.")
        out["entitas"] = k
    cari = re.sub(r"\s+", " ", str(kr.get("cari") or "")).strip()   # spasi ganda dirapatkan
    if cari:
        out["cari"] = cari
    for nm, lo, hi in (("bulan", 1, 12), ("tahun", 1900, 2200)):
        v = kr.get(nm)
        if v in (None, ""):
            continue
        try:
            n = int(v)
        except (TypeError, ValueError):
            raise GalatInput(f"{nm.capitalize()} tidak valid.")
        if not lo <= n <= hi:
            raise GalatInput(f"{nm.capitalize()} di luar rentang.")
        out[nm] = n
    for nm in ("dari", "sampai"):
        v = str(kr.get(nm) or "").strip()
        if v:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
                raise GalatInput(f"Tanggal '{nm}' harus berbentuk YYYY-MM-DD.")
            out[nm] = v
    if out.get("dari") and out.get("sampai") and out["dari"] > out["sampai"]:
        # Database menganggapnya sah dan mengembalikan kosong; kosong di sini terbaca "belum dibayar".
        raise GalatInput("Rentang tanggal terbalik: 'Dari' lebih besar dari 'Sampai'.")
    arah = str(kr.get("arah") or "").strip().lower()
    if not arah and str(kr.get("hanya_debit") or "").lower() in ("1", "true", "ya", "on"):
        arah = "keluar"   # parameter lama (kotak centang "hanya uang keluar") tetap dipahami
    if arah:
        if arah not in ("keluar", "masuk"):
            raise GalatInput("Jenis transaksi hanya boleh 'keluar' atau 'masuk'.")
        out["arah"] = arah
    taut = str(kr.get("tautan") or "").strip().lower()
    if taut:
        if taut not in ("sudah", "belum"):
            raise GalatInput("Filter tautan hanya boleh 'sudah' atau 'belum'.")
        out["tautan"] = taut
    return out


def menyaring_tanggal(k: dict) -> bool:
    return bool(k.get("dari") or k.get("sampai") or k.get("bulan") is not None or k.get("tahun") is not None)


def _filter(k: dict, dengan_tanggal: bool) -> dict:
    f = {}
    if k.get("entitas"):
        f["entitas"] = k["entitas"]
    if k.get("cari"):
        pola = r"\s+".join(re.escape(w) for w in k["cari"].split(" "))
        f["$or"] = [{"keterangan": {"$regex": pola, "$options": "i"}}, {"referensi": {"$regex": pola, "$options": "i"}}]
    if k.get("arah") == "keluar":
        f["debit"] = {"$gt": 0}
    elif k.get("arah") == "masuk":
        f["kredit"] = {"$gt": 0}   # mis. pengembalian dana dari supplier
    if dengan_tanggal:
        cond = {}
        if k.get("tahun") is not None or k.get("bulan") is not None:
            th = f"{k['tahun']:04d}" if k.get("tahun") is not None else r"\d{4}"
            bl = f"{k['bulan']:02d}" if k.get("bulan") is not None else r"\d{2}"
            cond["$regex"] = rf"^{th}-{bl}-"
        if k.get("dari"):
            cond["$gte"] = k["dari"]
        if k.get("sampai"):
            cond["$lte"] = k["sampai"]
        f["tanggal"] = cond if cond else {"$ne": None}
    return f


async def _ringkas(db, f):
    n = d = kr = 0
    async for r in db[TXNS].aggregate([{"$match": f}, {"$group": {"_id": None, "n": {"$sum": 1}, "d": {"$sum": "$debit"}, "k": {"$sum": "$kredit"}}}]):
        n, d, kr = r["n"], r["d"], r["k"]
    return {"jumlah": n, "debit": round(d, 2), "kredit": round(kr, 2), "net": round(kr - d, 2)}


async def _saring(db, k: dict):
    """Filter Mongo untuk daftar utama (bertanggal) dan untuk blok PEND (kriteria sama minus tanggal)."""
    f = _filter(k, dengan_tanggal=True)
    fp = _filter(k, dengan_tanggal=False)
    if k.get("tautan"):
        ids = [d["transaksi_id"] async for d in db[TAUTAN].find({"status": "aktif"}, {"transaksi_id": 1, "_id": 0})]
        for flt in (f, fp):
            if k["tautan"] == "sudah":
                flt["id"] = {"$in": ids}
            else:
                flt["id"] = {"$nin": ids}
                # Tanpa pilihan jenis, "belum ditautkan" berarti uang keluar (kredit pelanggan dan setoran bukan urusan supplier);
                # pengembalian dana yang belum ditautkan dicari dengan memilih jenis "uang masuk".
                flt["kredit" if k.get("arah") == "masuk" else "debit"] = {"$gt": 0}
    fp["tanggal"] = None
    return f, fp


def _ringkas_kriteria(k: dict) -> dict:
    return {x: v for x, v in k.items() if v not in (None, "", False)}


async def cari_transaksi(db, kr: dict, limit: int = 200, skip: int = 0):
    """Daftar utama = transaksi BERTANGGAL yang cocok. Baris PEND (tanggal kosong) ditarik TERPISAH dengan kriteria sama
    minus tanggal, dan SELALU dikembalikan: filter tanggal membuangnya diam-diam padahal itu pergerakan paling baru."""
    k = _kriteria(kr)
    limit = max(1, min(int(limit or 200), 500))
    skip = max(0, int(skip or 0))
    f, fp = await _saring(db, k)
    ringkasan = await _ringkas(db, f)
    items = [d async for d in db[TXNS].find(f, {"_id": 0}).sort([("tanggal", -1), ("berkas_sumber", 1), ("baris_sumber", 1)])
             .skip(skip).limit(limit)]
    pend_items = [d async for d in db[TXNS].find(fp, {"_id": 0}).sort([("created_at", -1)]).limit(500)]
    pend = await _ringkas(db, fp)
    return {"kriteria": _ringkas_kriteria(k), "items": items, "ringkasan": ringkasan,
            "ada_lagi": skip + len(items) < ringkasan["jumlah"], "skip": skip,
            "pending": {"items": pend_items, **pend}, "menyaring_tanggal": menyaring_tanggal(k)}


BATAS_LAPORAN = 20000


async def semua_transaksi(db, kr: dict, batas: int = BATAS_LAPORAN):
    """SELURUH transaksi yang cocok (untuk laporan PDF), urut tanggal naik. Tidak pernah memotong diam-diam:
    laporan yang tampak lengkap padahal terpotong lebih berbahaya daripada tidak ada laporan."""
    k = _kriteria(kr)
    f, fp = await _saring(db, k)
    ringkasan = await _ringkas(db, f)
    if ringkasan["jumlah"] > batas:
        raise GalatInput(f"Terlalu banyak transaksi untuk satu laporan ({ringkasan['jumlah']:,}; batas {batas:,}). Persempit filternya "
                         "(kata kunci, bulan, atau rentang tanggal).".replace(",", "."))
    items = [d async for d in db[TXNS].find(f, {"_id": 0}).sort([("tanggal", 1), ("berkas_sumber", 1), ("baris_sumber", 1)])]
    pend_items = [d async for d in db[TXNS].find(fp, {"_id": 0}).sort([("created_at", -1)]).limit(500)]
    pend = await _ringkas(db, fp)
    return {"kriteria": _ringkas_kriteria(k), "items": items, "ringkasan": ringkasan, "pending": {"items": pend_items, **pend}}
