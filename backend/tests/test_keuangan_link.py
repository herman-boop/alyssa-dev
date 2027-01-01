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
