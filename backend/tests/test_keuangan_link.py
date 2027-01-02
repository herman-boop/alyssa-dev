"""Link Keuangan: tidak ada uang tercatat keluar tanpa persetujuan, tidak dobel, dan HPP/kasbon tidak menjadi biaya."""
import asyncio, os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_keu")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
import cashbank as K, server
from test_pembelian import env  # noqa: F401

run = asyncio.run


@pytest.fixture()
def keu(env, monkeypatch):
    c, db, _ = env
    async def pw(p, r):
        if p != "ok": raise server.HTTPException(403, "salah")
    monkeypatch.setattr(server, "_dana_pw_cek", pw)
    akun = run(K.create_account(db, "BCA PT", "bank", 100_000_000))["id"]
    tok = c.post("/api/admin/kas/keuangan/link", json={}).json()["token"]
    def ajukan(jenis="kantor", kepada="Toko ATK", nominal="350.000", key="kunci-0001"):
        return c.post(f"/api/keuangan-link/{tok}/ajukan", data={"key": key, "jenis": jenis, "kepada": kepada, "nominal": nominal})
    def putus(i, aksi, **b): return c.post(f"/api/admin/kas/keuangan/{i}/{aksi}", json={"password": "ok", "akun_id": akun, **b})
    kirim = lambda i: c.post(f"/api/keuangan-link/{tok}/transfer/{i}")
    saldo = lambda: run(K.list_accounts(db))["items"][0]["saldo"]
    biaya = lambda: [(e["kategori"], e["nominal"]) for e in c.get("/api/admin/expenses", params={"status": "active"}).json()["items"]]
    return c, db, tok, akun, ajukan, putus, kirim, saldo, biaya


def test_alur_biaya_kantor(keu):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    i = ajukan().json()["pengajuan"]["id"]
    assert ajukan().json()["pengajuan"]["id"] == i                                   # tertekan dua kali = satu
    assert kirim(i).status_code == 400 and saldo() == 100_000_000                    # belum disetujui
    assert c.post(f"/api/admin/kas/keuangan/{i}/setujui", json={"akun_id": akun, "password": "x"}).status_code == 403
    assert putus(i, "setujui").json()["kategori"] == "Biaya Kantor" and saldo() == 100_000_000
    assert kirim(i).status_code == 200 and kirim(i).status_code == 200
    assert saldo() == 99_650_000 and biaya() == [("Biaya Kantor", 350_000)]
    assert putus(i, "tolak").status_code == 400
    assert putus(i, "batalkan", alasan="salah").json()["status"] == "dibatalkan" and saldo() == 100_000_000 and biaya() == []


def test_terputus_di_tengah_bisa_diulang(keu):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    i = ajukan("gaji", "Keuangan", "2000000").json()["pengajuan"]["id"]; putus(i, "setujui", kategori="Gaji Direksi"); kirim(i)
    run(db.keu_pengajuan.update_one({"id": i}, {"$set": {"txn_id": None, "expense_id": None}}))
    kirim(i)
    assert saldo() == 98_000_000 and biaya() == [("Gaji Direksi", 2_000_000)]


def test_hpp_dan_kasbon_bukan_biaya(keu):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    for n, (j, k) in enumerate((("supplier", "HAIR CAB"), ("kasbon", "Keuangan"))):
        i = ajukan(j, k, "1000000", f"kunci-{n:04d}").json()["pengajuan"]["id"]; putus(i, "setujui"); kirim(i)
    assert saldo() == 98_000_000 and biaya() == []
    assert c.get("/api/admin/kas/keuangan").json()["kasbon"] == {"Direktur": 0, "Keuangan": 1_000_000}


def test_isian_salah_link_dan_saldo(keu):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    for j, k, n in (("ngawur", "x", "5000"), ("kantor", "", "5000"), ("kantor", "x", ""), ("kantor", "x", "350"), ("kasbon", "Orang lain", "50000")):
        assert ajukan(j, k, n, f"k-{j}-{k}-{n}-123").status_code == 400
    assert c.post(f"/api/keuangan-link/{tok}/saldo", json={"akun_id": akun, "saldo": "99.500.000"}).json()["ok"]
    d = c.get("/api/admin/kas/keuangan").json()["saldo"][0]
    assert (d["saldo"], d["saldo_aplikasi"]) == (99_500_000, 100_000_000)
    p = c.get(f"/api/keuangan-link/{tok}").json()
    assert p["akun"] == [{"id": akun, "nama": "BCA PT"}] and p["sudah_lapor"] == [akun]
    c.post("/api/admin/kas/keuangan/link", json={"ganti": True})
    assert c.get(f"/api/keuangan-link/{tok}").status_code == 404 and ajukan(key="kunci-baru").status_code == 404


def test_akun_gaji_dipilih_di_link_sampai_laporan(keu):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    kirim_isi = lambda key, jenis, kat, kepada: c.post(f"/api/keuangan-link/{tok}/ajukan", data={"key": key, "jenis": jenis, "kategori": kat, "kepada": kepada, "nominal": "1500000"})
    assert [x[0] for x in c.get(f"/api/keuangan-link/{tok}").json()["akun_biaya"]["gaji"]] == ["Gaji Direksi", "Gaji Keuangan", "Gaji & Honor Admin"]
    assert kirim_isi("salah-0001", "gaji", "Biaya Kantor", "Keuangan").status_code == 400          # akun milik jenis lain
    assert kirim_isi("salah-0002", "kasbon", "Gaji Direksi", "Direktur").status_code == 400        # kasbon tidak boleh jadi biaya
    for n, k in enumerate(("Gaji Direksi", "Gaji Keuangan")):
        i = kirim_isi(f"gaji-{n:05d}", "gaji", k, "Penerima").json()["pengajuan"]["id"]
        assert putus(i, "setujui").json()["kategori"] == k                                         # pilihan dari link tidak hilang
        kirim(i)
    assert saldo() == 97_000_000 and sorted(biaya()) == [("Gaji Direksi", 1_500_000), ("Gaji Keuangan", 1_500_000)]
    r = c.get("/api/admin/reports/laba-rugi").json()
    assert sorted(x["nama"] for x in r["biaya_akun"]) == ["Gaji Direksi", "Gaji Keuangan"] and sum(x["jumlah"] for x in r["biaya_akun"]) == r["grand_total"]["biaya"] == 3_000_000


def test_catatan_lama_diingat_per_akun(keu):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    def isi(key, ket, jenis="kasbon", kat="", kepada="Direktur"):
        return c.post(f"/api/keuangan-link/{tok}/ajukan", data={"key": key, "jenis": jenis, "kategori": kat, "kepada": kepada, "nominal": "50000", "keterangan": ket}).json()["pengajuan"]["id"]
    for n, k in enumerate(("Kado", "PayLater istri", "paylater ISTRI", "Salah ketik")):
        i = isi(f"catatan-{n:04d}", k)
    putus(i, "tolak")
    isi("catatan-9999", "Internet rumah kantor", "kantor", "Biaya Kantor", "Toko")
    r = c.get(f"/api/keuangan-link/{tok}").json()["catatan"]
    assert r == {"kasbon": ["paylater ISTRI", "Kado"], "Biaya Kantor": ["Internet rumah kantor"]}


def test_gaji_potong_kasbon_sampai_jurnal(keu, monkeypatch):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    monkeypatch.setattr(server, "today_wib", lambda: "2027-01-08")
    run(K.buka_buku(db, [{"id": akun, "saldo": "100000000"}], "2027-01-01", "2027-01-08"))
    i = ajukan("kasbon", "Direktur", "2500000").json()["pengajuan"]["id"]; putus(i, "setujui"); kirim(i)
    bayar = lambda **k: c.post("/api/admin/kas/gaji", json={"password": "ok", "akun_id": akun, "orang": "Direktur", "gaji": "3.000.000", "potong": "625.000", **k})
    ring = lambda: {x["orang"]: x for x in c.get("/api/admin/kas/keuangan").json()["gaji"]["orang"]}
    assert bayar(password="x").status_code == 403
    for salah in ({"potong": "2600000"}, {"gaji": "500000", "potong": "600000"}, {"orang": "Lain"}, {"gaji": ""}):
        assert bayar(**salah).status_code == 400
    g = bayar().json()
    assert (g["nominal"], g["status"], g["keterangan"]) == (2_375_000, "disetujui", "4 Jan 10 Jan") and saldo() == 97_500_000
    assert bayar().status_code == 400 and ring()["Direktur"]["kasbon"] == 1_875_000          # satu kali per minggu; potongan langsung dipesan
    kirim(g["id"]); kirim(g["id"])
    assert saldo() == 95_125_000 and biaya() == [("Gaji Direksi", 3_000_000)]
    r = ring()
    assert r["Direktur"]["gaji"] == 3_000_000 and r["Direktur"]["saran_potong"] == 468_750 and r["Direktur"]["bulan"] == {"gaji": 3_000_000, "kasbon": 2_500_000, "potong": 625_000} and r["Keuangan"]["minggu_ini"] is None
    bb = c.get("/api/admin/kas/buku-besar").json(); a = {x["nama"]: x["akhir"] for x in bb["akun"]}
    assert bb["seimbang"] and a["Kasbon Direktur"] == 1_875_000 and a["Gaji Direksi"] == 3_000_000 and "Penampung Pembayaran" not in {n for n, v in a.items() if v}
    assert putus(g["id"], "batalkan", alasan="salah").status_code == 200 and saldo() == 97_500_000 and ring()["Direktur"]["kasbon"] == 2_500_000 and biaya() == []
    h = bayar(gaji="2500000", potong="2500000").json()                                       # habis dipotong: selesai tanpa transfer
    assert h["status"] == "ditransfer" and saldo() == 97_500_000 and ring()["Direktur"]["kasbon"] == 0 and biaya() == [("Gaji Direksi", 2_500_000)]
    assert putus(h["id"], "batalkan", alasan="salah").status_code == 200 and ring()["Direktur"]["kasbon"] == 2_500_000


def test_angsuran_rutin_sekali_sebulan(keu, monkeypatch):
    c, db, tok, akun, ajukan, putus, kirim, saldo, biaya = keu
    hari = ["2027-02-10"]; monkeypatch.setattr(server, "today_wib", lambda: hari[0])
    u = f"/api/keuangan-link/{tok}/rutin"; isi = {"nama": "Angsuran Agya (ACC)", "nominal": "2.750.000", "tgl": "31", "kepada": "Direktur"}
    for salah in ({"nama": ""}, {"nominal": "5"}, {"tgl": "32"}, {"kepada": "Lain"}):
        assert c.post(u, json={**isi, **salah}).status_code == 400
    r = c.post(u, json=isi).json()["id"]
    assert c.post(u, json={**isi, "nama": "angsuran agya (acc)"}).status_code == 400
    lihat = lambda: c.get(f"/api/keuangan-link/{tok}").json()["rutin"]
    assert (lihat()[0]["tempo"], lihat()[0]["sisa_hari"], lihat()[0]["status"]) == ("2027-02-28", 18, None)
    p = c.post(f"{u}/{r}/ajukan").json()["pengajuan"]
    assert (p["jenis"], p["kepada"], p["nominal"], p["keterangan"]) == ("kasbon", "Direktur", 2_750_000, "Angsuran Agya (ACC)") and lihat()[0]["status"] == "menunggu"
    assert c.post(f"{u}/{r}/ajukan").status_code == 400
    putus(p["id"], "tolak"); assert lihat()[0]["status"] is None
    q = c.post(f"{u}/{r}/ajukan").json()["pengajuan"]["id"]; putus(q, "setujui"); kirim(q)
    assert q != p["id"] and saldo() == 97_250_000 and biaya() == [] and lihat()[0]["status"] == "ditransfer"
    hari[0] = "2027-03-01"; assert lihat()[0]["status"] is None and lihat()[0]["tempo"] == "2027-03-31"
    assert c.post(u, json={**isi, "id": r, "nominal": "2800000"}).status_code == 200 and lihat()[0]["nominal"] == 2_800_000
    assert c.delete(f"{u}/{r}").status_code == 200 and lihat() == [] and c.post(f"{u}/{r}/ajukan").status_code == 404 and c.post("/api/keuangan-link/salah/rutin", json=isi).status_code == 404
