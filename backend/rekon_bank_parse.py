"""Pembaca rekening koran BCA (PDF) -> transaksi tervalidasi.  MURNI: tanpa DB, tanpa jaringan.

Port dari Felis-Alyssa (src/rekonsiliasi: pdf.js, bca.js, bca-mutasi.js, nilai.js, parser.js).
Dua cetakan BCA didukung dan keduanya bertemu di `urai_tabel()` yang sama, supaya validasi,
penandaan duplikat, dan penomoran `kembar_ke` hanya ada satu tempat:

  * E-statement bulanan (myBCA/KlikBCA)  TANGGAL KETERANGAN CBG MUTASI SALDO  -> `tabel_dari_baris`
  * Mutasi Rekening (KlikBCA, rentang)   Tgl Keterangan Cabang Jumlah Saldo   -> `tabel_dari_mutasi`

Aturan yang TIDAK boleh dilonggarkan (semuanya gagal tanpa galat bila dilanggar, lihat CLAUDE.md Felis):
  * Kolom ditentukan dari tepi: teks dari tepi KIRI, angka dari tepi KANAN.
  * Diproses per halaman (kop dicetak ulang tiap halaman).
  * Tahun e-statement dari baris PERIODE, tidak pernah ditebak.
  * PEND (belum dibukukan) disimpan dengan tanggal KOSONG, nominalnya tetap dihitung.
  * `kembar_ke` membedakan dua transaksi sungguhan yang identik dari satu transaksi yang terunggah dua kali.
"""
import io
import math
import logging
import re
from datetime import date

logging.getLogger("pdfminer").setLevel(logging.ERROR)   # PDF BCA asli memicu ratusan peringatan FontBBox yang tak berbahaya

BATAS_UKURAN = 10 * 1024 * 1024
PENANDA_PENDING = "Belum dibukukan BCA (PEND)."
TOLERANSI_BARIS = 2.5   # selisih tegak sekecil ini = satu baris yang sama
CELAH_POTONGAN = 4.0    # celah datar (pt) antarkata yang masih dianggap satu potongan teks

BULAN_ID = ["januari", "februari", "maret", "april", "mei", "juni",
            "juli", "agustus", "september", "oktober", "november", "desember"]


class GalatFormat(Exception):
    """Berkas tidak bisa dibaca / tidak dikenali. Pesannya aman ditampilkan ke pengguna."""


# ───────────────────────────── PDF → baris berkoordinat ─────────────────────────────

def baca_baris_pdf(data: bytes):
    """PDF -> list halaman; halaman = list baris; baris = list potongan {x, y, lebar, teks}.

    Lapisan ini tidak tahu apa pun soal bank. pdfplumber memberi KATA; pdfjs (Felis) memberi potongan teks
    utuh. Kata yang berdekatan (celah <= CELAH_POTONGAN) digabung kembali jadi satu potongan supaya
    perilakunya sama: keterangan panjang dinilai dari tepi kiri potongan utuhnya, bukan kata demi kata.
    """
    try:
        import pdfplumber
    except Exception as e:  # pragma: no cover
        raise GalatFormat("Pembaca PDF belum terpasang di server (pdfplumber).") from e
    try:
        pdf = pdfplumber.open(io.BytesIO(data))
    except Exception:
        raise GalatFormat("PDF tidak bisa dibuka. Kalau berkasnya terkunci kata sandi, buka dulu proteksinya lalu unggah ulang.")

    halaman = []
    with pdf:
        for page in pdf.pages:
            kata = page.extract_words(keep_blank_chars=False, use_text_flow=False)
            per_y = {}   # y_kunci -> [kata]
            for w in kata:
                teks = str(w.get("text") or "")
                if teks.strip() == "":
                    continue
                y = float(page.height) - float(w["bottom"])   # y membesar ke ATAS, seperti pdfjs
                kunci = next((k for k in per_y if abs(k - y) <= TOLERANSI_BARIS), None)
                if kunci is None:
                    kunci = y
                    per_y[kunci] = []
                per_y[kunci].append(w)

            baris = []
            for y in sorted(per_y, reverse=True):          # urutan baca: atas ke bawah
                ws = sorted(per_y[y], key=lambda w: w["x0"])
                potongan = []
                for w in ws:
                    if potongan and (float(w["x0"]) - potongan[-1]["_x1"]) <= CELAH_POTONGAN:
                        p = potongan[-1]
                        p["teks"] += " " + str(w["text"])
                        p["_x1"] = float(w["x1"])
                        p["lebar"] = p["_x1"] - p["x"]
                    else:
                        potongan.append({"x": float(w["x0"]), "y": y, "_x1": float(w["x1"]),
                                         "lebar": float(w["x1"]) - float(w["x0"]), "teks": str(w["text"])})
                for p in potongan:
                    p.pop("_x1", None)
                baris.append(potongan)
            halaman.append(baris)

    if all(len(h) == 0 for h in halaman):
        raise GalatFormat("PDF tidak memuat teks yang bisa dibaca. Kalau ini hasil pindaian atau foto, unduh ulang "
                          "e-statement dari myBCA/KlikBCA — versi itu memuat teks.")
    return halaman


def teks_baris(baris) -> str:
    return re.sub(r"\s+", " ", " ".join(p["teks"] for p in baris)).strip()


def _normal(teks) -> str:
    return re.sub(r"[^a-z0-9]", "", str(teks or "").lower())


# ───────────────────────────── nilai: tanggal & nominal ─────────────────────────────

def _dari_bagian(tahun, bulan, hari):
    try:
        return date(int(tahun), int(bulan), int(hari)).isoformat()
    except (ValueError, OverflowError):
        return None


def urai_tanggal(nilai) -> dict:
    """-> {ok, tanggal, ambigu} atau {ok: False, alasan}. Selalu teks YYYY-MM-DD, tidak pernah objek tanggal."""
    if nilai is None or str(nilai).strip() == "":
        return {"ok": False, "alasan": "Tanggal kosong."}
    teks = str(nilai).strip()
    m = re.match(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})", teks)
    if m:
        t = _dari_bagian(*m.groups())
        return {"ok": True, "tanggal": t, "ambigu": False} if t else {"ok": False, "alasan": f"Tanggal tidak valid: {teks}"}
    m = re.match(r"^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{2,4})$", teks)
    if m:
        idx = next((i for i, b in enumerate(BULAN_ID) if b.startswith(m.group(2).lower()[:3])), -1)
        if idx >= 0:
            th = int(m.group(3)); th = 2000 + th if len(m.group(3)) <= 2 else th
            t = _dari_bagian(th, idx + 1, m.group(1))
            if t:
                return {"ok": True, "tanggal": t, "ambigu": False}
        return {"ok": False, "alasan": f"Nama bulan tidak dikenali: {teks}"}
    m = re.match(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$", teks)
    if m:
        hari, bulan, th = int(m.group(1)), int(m.group(2)), int(m.group(3))
        th = 2000 + th if len(m.group(3)) <= 2 else th
        t = _dari_bagian(th, bulan, hari)
        if not t:
            return {"ok": False, "alasan": f"Tanggal tidak valid: {teks}"}
        return {"ok": True, "tanggal": t, "ambigu": hari <= 12}
    return {"ok": False, "alasan": f"Format tanggal tidak dikenali: {teks}"}


def _bulatkan(x: float) -> float:
    return math.floor(abs(x) * 100 + 0.5) / 100 * (-1 if x < 0 else 1)


def urai_nominal(nilai) -> dict:
    """Gaya Indonesia (1.234.567,89) maupun Inggris (1,234,567.89). Kosong / '-' = 0.

    Bila kedua pemisah muncul, yang TERAKHIR adalah desimal. Bila hanya satu jenis muncul sekali, tepat tiga
    digit di belakangnya berarti pemisah ribuan (desimal rupiah lazimnya dua digit)."""
    if nilai is None:
        return {"ok": True, "nilai": 0}
    if isinstance(nilai, (int, float)):
        return {"ok": True, "nilai": _bulatkan(float(nilai))} if math.isfinite(nilai) else {"ok": False, "alasan": "Nominal bukan angka terhingga."}
    teks = str(nilai).strip()
    if teks in ("", "-", "‑"):
        return {"ok": True, "nilai": 0}
    negatif = False
    if re.fullmatch(r"\(.*\)", teks):
        negatif, teks = True, teks[1:-1].strip()
    teks = re.sub(r"^(rp\.?|idr)\s*", "", teks, flags=re.I)
    teks = re.sub(r"\s", "", teks)
    if teks.startswith("-"):
        negatif, teks = True, teks[1:]
    teks = re.sub(r"(db|cr|d|k)$", "", teks, flags=re.I)
    if not re.fullmatch(r"[\d.,]+", teks or ""):
        return {"ok": False, "alasan": f"Nominal tidak dikenali: {nilai}"}
    titik, koma = teks.rfind("."), teks.rfind(",")
    desimal = -1
    if titik >= 0 and koma >= 0:
        desimal = max(titik, koma)
    elif titik >= 0 or koma >= 0:
        pos = max(titik, koma)
        simbol = "." if titik >= 0 else ","
        if teks.count(simbol) == 1 and (len(teks) - pos - 1) != 3:
            desimal = pos
    bulat = re.sub(r"[.,]", "", teks[:desimal] if desimal >= 0 else teks)
    pecahan = re.sub(r"[.,]", "", teks[desimal + 1:]) if desimal >= 0 else ""
    try:
        angka = float(f"{bulat or '0'}.{pecahan or '0'}")
    except ValueError:
        return {"ok": False, "alasan": f"Nominal tidak dikenali: {nilai}"}
    return {"ok": True, "nilai": _bulatkan(angka) * (-1 if negatif else 1)}


# ───────────────────────────── E-statement bulanan (bca.js) ─────────────────────────────

KOLOM = ["TANGGAL", "KETERANGAN", "CBG", "MUTASI", "SALDO"]
BARIS_KAKI = re.compile(r"^(saldo awal|saldo akhir|mutasi (debet|debit|kredit|cr|db)|bersambung|halaman)", re.I)
ANGKA = re.compile(r"^[\d.,]+(\s*(db|cr|dr))?$", re.I)


def cari_kolom(halaman):
    """Tepi KIRI judul tiap kolom (bukan titik tengah: KETERANGAN memanjang melewati lebar judulnya)."""
    for i in range(min(len(halaman), 60)):
        potong = halaman[i]
        teks = _normal(teks_baris(potong))
        if not ("tanggal" in teks and "keterangan" in teks and "mutasi" in teks):
            continue
        pusat = {}
        lebar_tanggal = 0.0
        for p in potong:
            nama = _normal(p["teks"])
            cocok = next((k for k in KOLOM if _normal(k) == nama), None)
            if cocok and cocok not in pusat:
                pusat[cocok] = p["x"]
                if cocok == "TANGGAL":
                    lebar_tanggal = p["lebar"]
        if all(k in pusat for k in ("TANGGAL", "KETERANGAN", "MUTASI")):
            # Di e-statement asli teks KETERANGAN dicetak JAUH di kiri judulnya (judul x=168, teks x=90), jadi
            # batas TANGGAL|KETERANGAN diambil dari tepi kanan judul TANGGAL, bukan tepi kiri judul KETERANGAN.
            pusat["KETERANGAN"] = min(pusat["KETERANGAN"], pusat["TANGGAL"] + lebar_tanggal + 1)
            return {"indeks": i, "tepi": pusat}
    return None


def cari_no_rekening(halaman):
    semua = [b for h in halaman for b in h][:60]
    for potong in semua:
        teks = teks_baris(potong)
        if not re.search(r"no\.?\s*rekening", teks, re.I):
            continue
        m = re.search(r"no\.?\s*rekening\s*:?\s*([0-9][0-9\s-]{5,})", teks, re.I)
        if m:
            return re.sub(r"[\s-]", "", m.group(1))
    return None


def cari_periode(halaman):
    """Periode menentukan tahun, yang tidak pernah dicetak di baris transaksi."""
    for potong in [b for h in halaman for b in h][:60]:
        teks = teks_baris(potong)
        if not re.search(r"periode", teks, re.I):
            continue
        nama_bulan = next((i for i, b in enumerate(BULAN_ID) if re.search(rf"\b{b}\b", teks, re.I)), -1)
        tahun = re.search(r"\b(20\d{2})\b", teks)
        if nama_bulan >= 0 and tahun:
            return {"bulan": nama_bulan + 1, "tahun": int(tahun.group(1))}
        ringkas = re.search(r"\b(0?[1-9]|1[0-2])\s*[/-]\s*(20\d{2})\b", teks)
        if ringkas:
            return {"bulan": int(ringkas.group(1)), "tahun": int(ringkas.group(2))}
    return None


def tanggal_penuh(hari, bulan, periode) -> str:
    """DD/MM + tahun periode. Pergantian tahun (Des di awal daftar Jan) digeser, bukan dibuang."""
    tahun = periode["tahun"]
    jarak = bulan - periode["bulan"]
    if jarak > 6:
        tahun -= 1
    elif jarak < -6:
        tahun += 1
    return f"{tahun:04d}-{bulan:02d}-{hari:02d}"


def referensi_dari(keterangan: str):
    m = re.search(r"\bWSID[:\s]*([A-Z0-9]+)", keterangan, re.I)
    if m:
        return f"WSID:{m.group(1)}"
    m = re.search(r"\b(?:TRX|REF|NO)[:\s]*([A-Z0-9]{5,})", keterangan, re.I)
    return m.group(1) if m else None


def _sel_dari(baris, urut, titik):
    """Teks dinilai dari tepi KIRInya, angka dari tepi KANANnya (MUTASI & SALDO dicetak rata kanan)."""
    sel = {}
    for p in baris:
        kanan = bool(ANGKA.match(p["teks"].strip()))
        acuan = p["x"] + p["lebar"] if kanan else p["x"]
        pilih = 0
        for i, t in enumerate(titik):
            if acuan >= t + (1 if kanan else 0):
                pilih = i
        k = urut[pilih]
        sel[k] = f"{sel[k]} {p['teks']}" if sel.get(k) else p["teks"]
    return sel


def _bertanggal(baris, kolom) -> bool:
    urut = [k for k in KOLOM if k in kolom["tepi"]]
    sel = _sel_dari(baris, urut, [kolom["tepi"][k] for k in urut])
    return bool(re.match(r"^\d{1,2}\s*/\s*\d{1,2}", (sel.get("TANGGAL") or "").strip()))


def tabel_dari_baris(halaman):
    """Halaman berkoordinat -> (tabel bersama header, periode, no_rekening)."""
    kolom_pertama = next((k for k in (cari_kolom(h) for h in halaman) if k), None)
    if not kolom_pertama:
        raise GalatFormat("PDF ini tidak dikenali sebagai rekening koran BCA — baris kolom TANGGAL / KETERANGAN / MUTASI "
                          "tidak ditemukan. Pastikan yang diunggah e-statement dari myBCA atau KlikBCA, bukan bukti transfer satuan.")
    periode = cari_periode(halaman)
    if not periode:
        # Menebak tahun menghasilkan data audit yang salah tanpa gejala, jadi berhenti dan sebut yang kurang.
        raise GalatFormat("Baris PERIODE tidak ditemukan, sehingga tahun transaksi tidak bisa dipastikan. "
                          "Unggah e-statement BCA yang lengkap dengan kop halamannya.")
    tabel = [[*KOLOM, "REFERENSI"]]
    kolom = kolom_pertama
    for baris in halaman:
        header = cari_kolom(baris)
        if header:
            kolom, mulai = header, header["indeks"] + 1
        else:
            # Halaman lanjutan tanpa baris kolom: lewati kop sampai baris pertama yang bertanggal.
            mulai = next((i for i, b in enumerate(baris) if _bertanggal(b, kolom)), -1)
            if mulai < 0:
                continue
        urut = [k for k in KOLOM if k in kolom["tepi"]]
        titik = [kolom["tepi"][k] for k in urut]
        for i in range(mulai, len(baris)):
            sel = _sel_dari(baris[i], urut, titik)
            keterangan = (sel.get("KETERANGAN") or "").strip()
            if BARIS_KAKI.match(keterangan):
                continue
            tgl = re.match(r"^(\d{1,2})\s*/\s*(\d{1,2})", (sel.get("TANGGAL") or "").strip())
            if not tgl:
                # Baris tanpa tanggal = sambungan keterangan transaksi sebelumnya (sering memuat nama lawan transaksi).
                if len(tabel) > 1 and keterangan:
                    tabel[-1][1] = f"{tabel[-1][1]} {keterangan}".strip()
                continue
            iso = tanggal_penuh(int(tgl.group(1)), int(tgl.group(2)), periode)
            tabel.append([iso, keterangan, (sel.get("CBG") or "").strip(),
                          (sel.get("MUTASI") or "").strip(), (sel.get("SALDO") or "").strip(), ""])
    if len(tabel) == 1:
        raise GalatFormat("Tabel rekening koran ditemukan, tetapi tidak ada baris transaksi di dalamnya.")
    for r in tabel[1:]:   # WSID hampir selalu di baris sambungan: ambil SETELAH sambungan tergabung
        r[5] = referensi_dari(r[1]) or ""
    return tabel, periode, cari_no_rekening(halaman)


# ───────────────────────────── Mutasi Rekening (bca-mutasi.js) ─────────────────────────────

KOLOM_M = ["TGL", "KETERANGAN", "CABANG", "JUMLAH", "SALDO"]
NOMINAL_BERARAH = re.compile(r"^[\d.,]+\s*(db|cr|dr)$", re.I)
BUKAN_TRANSAKSI = re.compile(
    r"^(saldo awal|saldo akhir|mutasi (debet|debit|kredit|cr|db)|format download|csv|html|sebelumnya|berikutnya|"
    r"cetak|download|kembali|©|informasi rekening|no\.? rekening|nama\b|periode|kode mata uang)", re.I)


def cari_kolom_mutasi(halaman):
    for i in range(min(len(halaman), 60)):
        potong = halaman[i]
        teks = _normal(teks_baris(potong))
        if not ("tgl" in teks and "keterangan" in teks and "jumlah" in teks):
            continue
        tepi = {}
        for p in potong:
            nama = _normal(p["teks"])
            cocok = next((k for k in KOLOM_M if _normal(k) == nama), None)
            if cocok and cocok not in tepi:
                # Kolom angka rata kanan: tepi KANAN judulnya yang sejajar dengan tepi kanan nilainya.
                tepi[cocok] = p["x"] + p["lebar"] if cocok in ("JUMLAH", "SALDO") else p["x"]
        if all(k in tepi for k in ("TGL", "KETERANGAN", "JUMLAH")):
            return {"indeks": i, "tepi": tepi}
    return None


def _tepi_kiri(x, kolom):
    pilih = KOLOM_M[0]
    for k in KOLOM_M:
        if k in kolom["tepi"] and x >= kolom["tepi"][k] - 3:
            pilih = k
    return "CABANG" if pilih in ("JUMLAH", "SALDO") else pilih


def _sel_dari_mutasi(baris, kolom):
    sel = {}
    for p in baris:
        teks = p["teks"].strip()
        kanan = bool(ANGKA.match(teks))
        if kanan:
            kanan_teks = p["x"] + p["lebar"]
            terdekat, pilih = math.inf, "KETERANGAN"
            for k in ("JUMLAH", "SALDO"):
                if k in kolom["tepi"]:
                    jarak = abs(kolom["tepi"][k] - kanan_teks)
                    if jarak < terdekat:
                        terdekat, pilih = jarak, k
            if terdekat > 12:   # nomor cabang & angka yang menempel di keterangan jatuh ke sini
                pilih = _tepi_kiri(p["x"], kolom)
        else:
            pilih = _tepi_kiri(p["x"], kolom)
        sel[pilih] = f"{sel[pilih]} {p['teks']}" if sel.get(pilih) else p["teks"]
    return sel


def _baris_nominal(baris, kolom):
    sel = _sel_dari_mutasi(baris, kolom)
    return sel if NOMINAL_BERARAH.match((sel.get("JUMLAH") or "").strip()) else None


def no_rekening_mutasi(halaman):
    ketemu = set()
    for h in halaman:
        for potong in h[:12]:
            m = re.search(r"no\.?\s*rekening\s*:?\s*([0-9][0-9\s-]{5,})", teks_baris(potong), re.I)
            if m:
                ketemu.add(re.sub(r"[\s-]", "", m.group(1)))
    if len(ketemu) > 1:
        raise GalatFormat(f"PDF ini memuat mutasi dari {len(ketemu)} nomor rekening berbeda ({', '.join(sorted(ketemu))}). "
                          "Unggah satu rekening per berkas.")
    return next(iter(ketemu)) if ketemu else None


def _iso(h, b, t):
    return f"{int(t):04d}-{int(b):02d}-{int(h):02d}"


def periode_mutasi(halaman):
    """Rentang terluar dari kop SELURUH halaman (satu PDF bisa gabungan beberapa cetakan)."""
    tgl = []
    for h in halaman:
        for potong in h[:12]:
            teks = teks_baris(potong)
            if not re.search(r"periode", teks, re.I):
                continue
            for m in re.finditer(r"\b(\d{1,2})/(\d{1,2})/(20\d{2})\b", teks):
                tgl.append(_iso(*m.groups()))
    if not tgl:
        return None
    tgl.sort()
    return {"mulai": tgl[0], "selesai": tgl[-1]}


def titik_potong(ys) -> int:
    """Jarak tegak TERBESAR memisahkan dua transaksi (baris dalam satu transaksi lebih rapat). Dihitung SEKALI."""
    potong, terjauh = 0, -math.inf
    for i in range(1, len(ys)):
        jarak = ys[i - 1] - ys[i]
        if jarak > terjauh:
            terjauh, potong = jarak, i
    return potong


def referensi_mutasi(keterangan: str):
    m = re.search(r"\bREF[:\s]*([A-Z0-9]{5,})", keterangan, re.I)
    if m:
        return m.group(1)
    m = re.search(r"\b(\d{4}/[A-Z]{4,6}/[A-Z]{2}\d{4,6})\b", keterangan)
    if m:
        return m.group(1)
    m = re.search(r"\bWSID[:\s]*([A-Z0-9]+)", keterangan, re.I)
    return f"WSID:{m.group(1)}" if m else None


def tabel_dari_mutasi(halaman):
    """-> (tabel, rentang, no_rekening, jumlah_pending)."""
    kolom_pertama = next((k for k in (cari_kolom_mutasi(h) for h in halaman) if k), None)
    if not kolom_pertama:
        raise GalatFormat("PDF ini tidak dikenali sebagai Mutasi Rekening BCA — baris kolom Tgl / Keterangan / Jumlah tidak ditemukan.")
    rentang = periode_mutasi(halaman)
    no_rek = no_rekening_mutasi(halaman)
    tabel = [["TANGGAL", "KETERANGAN", "CBG", "MUTASI", "SALDO", "REFERENSI"]]
    pending, kolom = 0, kolom_pertama

    for isi in halaman:
        header = cari_kolom_mutasi(isi)
        if header:
            kolom = header
        mulai = header["indeks"] + 1 if header else 0
        baris = [isi[i] for i in range(mulai, len(isi))
                 if teks_baris(isi[i]) != "" and not BUKAN_TRANSAKSI.match(teks_baris(isi[i]))]

        # Setiap baris berangka = TEPAT satu transaksi: jumlah uang tidak bergantung pada benar-salahnya pemotongan keterangan.
        jangkar = []
        for i, b in enumerate(baris):
            sel = _baris_nominal(b, kolom)
            if sel:
                jangkar.append({"i": i, "sel": sel, "kepala": [], "ekor": []})
        if not jangkar:
            continue
        jangkar[0]["kepala"] = baris[:jangkar[0]["i"]]
        jangkar[-1]["ekor"] = baris[jangkar[-1]["i"] + 1:]
        for n in range(len(jangkar) - 1):
            antara = baris[jangkar[n]["i"] + 1:jangkar[n + 1]["i"]]
            if not antara:
                continue
            deret = [baris[jangkar[n]["i"]], *antara, baris[jangkar[n + 1]["i"]]]
            potong = titik_potong([b[0]["y"] for b in deret])
            jangkar[n]["ekor"] = antara[:potong - 1]
            jangkar[n + 1]["kepala"] = antara[potong - 1:]

        for j in jangkar:
            sel = j["sel"]
            keterangan = " ".join(t.strip() for t in [
                *[_sel_dari_mutasi(b, kolom).get("KETERANGAN", "") for b in j["kepala"]],
                sel.get("KETERANGAN", ""),
                *[_sel_dari_mutasi(b, kolom).get("KETERANGAN", "") for b in j["ekor"]],
            ] if t.strip())
            tgl = re.match(r"^(\d{1,2})/(\d{1,2})/(20\d{2})", (sel.get("TGL") or "").strip())
            if not tgl:
                pending += 1
            tabel.append([_iso(*tgl.groups()) if tgl else "", keterangan, (sel.get("CABANG") or "").strip(),
                          (sel.get("JUMLAH") or "").strip(), (sel.get("SALDO") or "").strip(), ""])

    if len(tabel) == 1:
        raise GalatFormat("Tabel Mutasi Rekening ditemukan, tetapi tidak ada baris transaksi di dalamnya.")
    for r in tabel[1:]:
        r[5] = referensi_mutasi(r[1]) or ""
    return tabel, rentang, no_rek, pending


# ───────────────────────────── tabel → transaksi (parser.js) ─────────────────────────────

def _kunci_duplikat(t) -> str:
    ket = re.sub(r"\s+", " ", t["keterangan"].lower()).strip()
    return f"{t['tanggal'] or ''}|{ket}|{t['debit']:.2f}|{t['kredit']:.2f}"


def urai_tabel(tabel, berkas_sumber: str = ""):
    """Baris 0 = header tetap [TANGGAL, KETERANGAN, CBG, MUTASI, SALDO, REFERENSI]. -> list transaksi.

    Duplikat DITANDAI, bukan dibuang (dua transaksi identik pada hari yang sama itu wajar). `kembar_ke` mengikuti urutan
    baris di berkas, jadi berkas yang sama selalu menghasilkan nomor yang sama (unggah ulang tetap tertolak).
    Baris PEND (tanggal kosong) ikut dinomori; selisih dari Felis, yang melewatkannya: dua PEND identik sungguhan
    akan bertabrakan di indeks unik dan yang kedua hilang — kekurangan hitung lebih berbahaya di sini."""
    transaksi = []
    for i in range(1, len(tabel)):
        row = tabel[i]
        masalah = []
        ht = urai_tanggal(row[0])
        if not ht["ok"]:
            masalah.append(ht["alasan"])
        keterangan = str(row[1] or "").strip()
        if keterangan == "":
            masalah.append("Keterangan kosong.")
        debit = kredit = 0.0
        mentah = row[3]
        m = urai_nominal(mentah)
        if not m["ok"]:
            masalah.append(m["alasan"])
        else:
            keluar = bool(re.search(r"\b(DB|DR|D|DEBIT|DEBET)\b", str(mentah or "").upper())) or m["nilai"] < 0
            if keluar:
                debit = abs(m["nilai"])
            else:
                kredit = abs(m["nilai"])
        if debit > 0 and kredit > 0:
            masalah.append("Debit dan kredit terisi bersamaan.")
        if debit == 0 and kredit == 0:
            masalah.append("Tidak ada nominal debit maupun kredit.")
        s = urai_nominal(row[4])
        saldo = None if (row[4] in (None, "") or not s["ok"]) else s["nilai"]
        transaksi.append({
            "baris_sumber": i + 1, "berkas_sumber": berkas_sumber,
            "tanggal": ht["tanggal"] if ht["ok"] else None, "tanggal_ambigu": bool(ht.get("ambigu")),
            "keterangan": keterangan, "debit": debit, "kredit": kredit, "saldo": saldo,
            "referensi": str(row[5] or "").strip() or None,
            "masalah": masalah, "duplikat": False, "kembar_ke": 1,
            "status_data": "valid" if not masalah else "perlu_diperiksa",
        })
    if not transaksi:
        raise GalatFormat("Format rekening koran belum dikenali. Periksa kolom Tanggal, Keterangan, Debit/Kredit, dan Saldo.")

    terlihat = {}
    for t in transaksi:
        k = _kunci_duplikat(t)
        sebelumnya = terlihat.get(k, 0)
        t["kembar_ke"] = sebelumnya + 1
        terlihat[k] = t["kembar_ke"]
        if sebelumnya > 0 and t["tanggal"]:
            t["duplikat"] = True
            t["status_data"] = "perlu_diperiksa"
            if "Duplikat." not in t["masalah"]:
                t["masalah"].append("Duplikat.")
    return transaksi


def _tandai_pending(transaksi):
    for t in transaksi:
        if t["tanggal"] is not None:
            continue
        if PENANDA_PENDING not in t["masalah"]:
            t["masalah"].append(PENANDA_PENDING)
        t["status_data"] = "perlu_diperiksa"


def jenis_halaman(baris):
    """'estatement' / 'mutasi' bila halaman memuat baris kolomnya; None untuk halaman lanjutan tanpa judul kolom."""
    if cari_kolom(baris):
        return "estatement"
    if cari_kolom_mutasi(baris):
        return "mutasi"
    return None


def periksa_campuran(halaman):
    """Tolak PDF yang berisi e-statement DAN Mutasi sekaligus (mis. dua unduhan digabung jadi satu berkas).

    Tanpa pemeriksaan ini jalur e-statement menang dan membaca halaman Mutasi sebagai lanjutannya: hasilnya
    transaksi bernomor aneh yang tampak sah. Lebih aman berhenti dan menyebut halaman mana yang bercampur."""
    awal = []   # (nomor halaman 1-based, jenis) di tiap pergantian jenis
    for i, h in enumerate(halaman):
        j = jenis_halaman(h)
        if j and (not awal or awal[-1][1] != j):
            awal.append((i + 1, j))
    if len({j for _, j in awal}) < 2:
        return
    nama = {"estatement": "e-statement bulanan", "mutasi": "Mutasi Rekening"}
    bagian = []
    for n, (mulai, j) in enumerate(awal):
        selesai = awal[n + 1][0] - 1 if n + 1 < len(awal) else len(halaman)
        bagian.append(f"{nama[j]} (hal. {mulai}\u2013{selesai})")
    raise GalatFormat("PDF ini berisi beberapa dokumen sekaligus: " + " dan ".join(bagian) + ". "
                      "Pisahkan menjadi berkas sendiri-sendiri, lalu unggah satu per satu.")


def baca_pdf(data: bytes, nama_berkas: str = "") -> dict:
    """PDF rekening koran BCA -> {transaksi, format, sheet, periode, rentang, no_rekening, pending}.

    E-statement diperiksa lebih dulu: format itu sudah bertahun-tahun masuk; bila pengenalan bertabrakan,
    jalur lama yang menang."""
    if not data:
        raise GalatFormat("Berkas kosong.")
    if len(data) > BATAS_UKURAN:
        raise GalatFormat(f"Berkas melebihi {BATAS_UKURAN // 1024 // 1024} MB.")
    if data[:5] != b"%PDF-":
        raise GalatFormat("Hanya PDF rekening koran BCA (e-statement atau Mutasi Rekening) yang didukung di menu ini.")

    halaman = baca_baris_pdf(data)
    periksa_campuran(halaman)
    if any(cari_kolom(h) for h in halaman):
        tabel, periode, no_rek = tabel_dari_baris(halaman)
        trx = urai_tabel(tabel, nama_berkas)
        _tandai_pending(trx)
        return {"transaksi": trx, "format": "estatement", "sheet": f"BCA {periode['bulan']:02d}/{periode['tahun']}",
                "periode": periode, "rentang": None, "no_rekening": no_rek, "pending": sum(1 for t in trx if not t["tanggal"])}
    if any(cari_kolom_mutasi(h) for h in halaman):
        tabel, rentang, no_rek, pending = tabel_dari_mutasi(halaman)
        trx = urai_tabel(tabel, nama_berkas)
        _tandai_pending(trx)
        periode = {"bulan": int(rentang["mulai"][5:7]), "tahun": int(rentang["mulai"][:4])} if rentang else None
        return {"transaksi": trx, "format": "mutasi",
                "sheet": f"BCA Mutasi {rentang['mulai']} s/d {rentang['selesai']}" if rentang else "BCA Mutasi",
                "periode": periode, "rentang": rentang, "no_rekening": no_rek, "pending": pending}
    tabel_dari_baris(halaman)   # melempar pesan yang menjelaskan apa yang harus diunggah
    raise GalatFormat("PDF ini tidak dikenali sebagai rekening koran BCA.")


def ringkas_validasi(transaksi) -> dict:
    return {"total": len(transaksi),
            "valid": sum(1 for t in transaksi if t["status_data"] == "valid"),
            "perlu_diperiksa": sum(1 for t in transaksi if t["status_data"] == "perlu_diperiksa"),
            "duplikat": sum(1 for t in transaksi if t["duplikat"]),
            "tanggal_ambigu": sum(1 for t in transaksi if t["tanggal_ambigu"])}
