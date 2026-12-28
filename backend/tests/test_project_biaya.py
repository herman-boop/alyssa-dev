"""Project: nilai kontrak, biaya per jenis, margin; soft delete; hak akses keuangan."""
import os
import sys

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_project")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import app_users  # noqa: E402
import project_biaya as pb  # noqa: E402
import server  # noqa: E402


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(server, "db", AsyncMongoMockClient()["t"])
    return TestClient(server.app)


def test_angka_format_indonesia():
    assert pb._int("1.500.000") == 1500000
    assert pb._int("1.500.000,75") == 1500000
    assert pb._int("-5") == 0 and pb._int(None) == 0 and pb._int("abc") == 0


def test_hitung_margin():
    p = {"nilai_kontrak": 100_000_000, "biaya": [{"amount": 60_000_000}, {"amount": 15_000_000}]}
    h = pb.hitung(p)
    assert (h["total_biaya"], h["margin"], h["margin_pct"]) == (75_000_000, 25_000_000, 25.0)
    assert pb.hitung({"nilai_kontrak": 0, "biaya": [{"amount": 5}]})["margin_pct"] is None
    assert pb.hitung({"nilai_kontrak": 10, "biaya": [{"amount": 30}]})["margin"] == -20


def test_biaya_jenis_per_kategori():
    rows = pb.bersihkan_biaya("alat_berat", [
        {"jenis": "lowbed", "amount": "5.000.000"}, {"jenis": "towing", "amount": 1},
        {"jenis": "lain", "label": "Uang jalan", "amount": 2_000_000}, {"jenis": "dolly"}])
    assert [r["jenis"] for r in rows] == ["lowbed", "lain", "lain"]   # towing bukan alat berat → lain
    assert rows[0]["label"] == "Lowbed" and rows[1]["label"] == "Biaya Lain-lain" and rows[2]["label"] == "Uang jalan"


def test_crud_dan_soft_delete(client):
    h = {}
    r = client.post("/api/admin/projects", json={"nama": "Excavator Kendari", "pelanggan": "PT ANDALAN",
        "kategori": "alat_berat", "nilai_kontrak": "200.000.000",
        "biaya": [{"jenis": "kapal", "amount": 90_000_000}, {"jenis": "lowbed", "amount": 30_000_000}]}, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["id"].startswith("PRJ-") and d["hitung"]["margin"] == 80_000_000 and d["hitung"]["margin_pct"] == 40.0
    d["biaya"].append({"jenis": "dolly", "amount": 10_000_000})
    u = client.put(f"/api/admin/projects/{d['id']}", json=d, headers=h).json()
    assert u["hitung"]["total_biaya"] == 130_000_000
    assert client.get("/api/admin/projects", headers=h).json()["count"] == 1
    assert client.delete(f"/api/admin/projects/{d['id']}", headers=h).json()["ok"]
    assert client.get("/api/admin/projects", headers=h).json()["count"] == 0
    assert client.put(f"/api/admin/projects/{d['id']}", json=d, headers=h).status_code == 404


def test_validasi(client):
    assert client.post("/api/admin/projects", json={"nama": ""}).status_code == 400
    assert client.post("/api/admin/projects", json={"nama": "x", "kategori": "salah"}).status_code == 400
    assert client.post("/api/admin/projects", json={"nama": "x", "tanggal": "1/2/2026"}).status_code == 400


def test_project_data_keuangan():
    assert app_users.is_finance("/admin/projects") and app_users.is_finance("/admin/projects/PRJ-1")


def _grup9(**flag):
    unit = [{"nama": f"PC200 #{i}", "keterangan": f"EXC-{i}", "harga": 20_000_000,
             "biaya": [{"jenis": "lowbed", "amount": 12_000_000}]} for i in range(1, 10)]
    return {"nama": "9 Excavator", "kategori": "alat_berat", "unit": unit,
            "biaya": [{"jenis": "kapal", "amount": 20_000_000}], **flag}


def test_grup_unit_tanpa_pajak():
    h = pb.hitung(pb.normalisasi(_grup9()))
    # tagihan 9 x 20 jt = 180 jt; HPP unit 9 x 12 jt = 108 jt + kapal bersama 20 jt = 128 jt
    assert (h["nilai_kontrak"], h["hpp_unit"], h["hpp_bersama"], h["total_biaya"]) == (180_000_000, 108_000_000, 20_000_000, 128_000_000)
    assert (h["dpp"], h["ppn"], h["pph23"], h["margin"], h["margin_pct"]) == (180_000_000, 0, 0, 52_000_000, 28.9)
    assert h["jumlah_unit"] == 9 and h["unit"][0]["margin"] == 8_000_000   # per unit: 20 jt - 12 jt


def test_pajak_harga_sudah_termasuk_ppn_dan_pph23():
    # DPP = 180.000.000 / 1,011 = 178.041.543 ; PPN = 1.958.457 ; PPh 23 = 2% x DPP = 3.560.831
    h = pb.hitung(pb.normalisasi(_grup9(ppn=True, ppn_termasuk=True, pph23=True)))
    assert (h["dpp"], h["ppn"], h["pph23"]) == (178_041_543, 1_958_457, 3_560_831)
    assert h["total_tagihan"] == 180_000_000 and h["diterima"] == 180_000_000 - 3_560_831
    assert h["margin"] == 178_041_543 - 128_000_000      # margin dari DPP, PPN bukan pendapatan


def test_pajak_ppn_belum_termasuk():
    h = pb.hitung(pb.normalisasi(_grup9(ppn=True, ppn_termasuk=False)))
    assert (h["dpp"], h["ppn"], h["total_tagihan"]) == (180_000_000, 1_980_000, 181_980_000)
    assert h["margin"] == 52_000_000


def test_unit_dibatasi_dan_kompatibel_tanpa_unit():
    banyak = pb.normalisasi({"nama": "x", "unit": [{"harga": 1}] * 500})
    assert len(banyak["unit"]) == pb.MAX_UNIT and banyak["unit"][0]["nama"] == "Unit 1"
    lama = pb.hitung(pb.normalisasi({"nama": "x", "nilai_kontrak": 100, "biaya": [{"jenis": "kapal", "amount": 40}]}))
    assert (lama["margin"], lama["jumlah_unit"], lama["unit"]) == (60, 0, [])


def test_simpan_grup_lewat_api(client):
    r = client.post("/api/admin/projects", json=_grup9(pelanggan="ANDALAN", ppn=True, pph23=True))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["hitung"]["jumlah_unit"] == 9 and d["hitung"]["pph23"] == 3_560_831 and d["pph23"] is True
    d["unit"].pop()
    u = client.put(f"/api/admin/projects/{d['id']}", json=d).json()
    assert u["hitung"]["jumlah_unit"] == 8 and u["hitung"]["nilai_kontrak"] == 160_000_000


def test_supplier_per_biaya_dan_rincian():
    p = pb.normalisasi({"nama": "x", "kategori": "alat_berat",
        "biaya": [{"jenis": "kapal", "amount": 20_000_000, "supplier": "PT SABAH", "supplier_id": "sup-1"}],
        "unit": [{"harga": 50, "biaya": [{"jenis": "lowbed", "amount": 12_000_000, "supplier": "PT LOWBED JAYA"},
                                          {"jenis": "dolly", "amount": 3_000_000}]},
                 {"harga": 50, "biaya": [{"jenis": "lowbed", "amount": 12_000_000, "supplier": "PT LOWBED JAYA"}]}]})
    assert p["biaya"][0]["supplier"] == "PT SABAH" and p["biaya"][0]["supplier_id"] == "sup-1"
    assert p["unit"][1]["biaya"][0]["supplier_id"] == ""          # tanpa id: ketik bebas, tetap tersimpan
    h = pb.hitung(p)
    assert h["per_supplier"] == {"PT SABAH": 20_000_000, "PT LOWBED JAYA": 24_000_000, "": 3_000_000}
    # supplier tanpa nominal tetap disimpan (baris belum lengkap tidak hilang diam-diam)
    assert pb.bersihkan_biaya("alat_berat", [{"jenis": "kapal", "supplier": "PT SABAH"}])[0]["supplier"] == "PT SABAH"
