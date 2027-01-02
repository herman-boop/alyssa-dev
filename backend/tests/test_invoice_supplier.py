"""Daftar invoice supplier: bayar sebagian atau lunas, edit, dan hapus dari satu tempat."""
import os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_inv_sup")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
import server
from test_pembelian import env  # noqa: F401
from test_lunas_cepat import siap


@pytest.fixture()
def x(env, monkeypatch):
    monkeypatch.setattr(server, "today_wib", lambda: "2027-01-05")
    c, db, sid, p, lunas, sisa, saldo = siap(env)
    bayar = lambda pid, **k: c.post("/api/admin/kas/lunas", json={"kapan": "hari_ini", "items": [{"supplier_id": sid, "project_id": pid}], **k})
    riwayat = lambda pid: c.get(f"/api/admin/kas/bayar-supplier/{sid}", params={"project_id": pid}).json()
    return c, sid, p, bayar, riwayat, sisa, saldo, f"/api/admin/suppliers/{sid}/pembelian/"


def test_bayar_sebagian_lalu_lunas_dan_hapus_bayar(x):
    c, sid, p, bayar, riwayat, sisa, saldo, u = x
    assert bayar(p[1], nominal="1.500.000", catatan="DP").json()["total"] == 1_500_000 and sisa()[p[1]] == 1_500_000 and saldo() == 8_500_000
    assert bayar(p[1], nominal="9000000").status_code == 400
    assert c.post("/api/admin/kas/lunas", json={"kapan": "hari_ini", "nominal": 5, "items": [{"supplier_id": sid, "project_id": i} for i in p]}).status_code == 400
    assert bayar(p[1], kapan="tanggal", tanggal="2099-01-01").status_code == 400
    assert bayar(p[1], kapan="tanggal", tanggal="2027-01-03").json()["tanggal"] == "2027-01-03" and sisa()[p[1]] == 0 and saldo() == 7_000_000
    r = riwayat(p[1])["bayar"]
    assert [(b["tanggal"], b["jumlah"], b["catatan"]) for b in r] == [("2027-01-05", 1_500_000, "DP"), ("2027-01-03", 1_500_000, "Lunas satu tombol")] and riwayat(p[0])["bayar"] == []
    assert c.delete(u + p[1]).status_code == 400                                             # masih ada pembayaran
    for b in r:
        assert c.delete(f"/api/admin/suppliers/{sid}/payments/{b['id']}").status_code == 200
    c.get("/api/admin/kas/buku-besar"); server.buku_besar._TERAKHIR["t"] = -99; c.get("/api/admin/kas/accounts")
    assert sisa()[p[1]] == 3_000_000
    assert c.delete(u + p[1]).json()["unit"] == 3 and set(sisa()) == {p[0]} and c.delete(u + p[1]).status_code == 404


def test_edit_isi_dan_pagar_harga(x):
    c, sid, p, bayar, riwayat, sisa, saldo, u = x
    d = c.get(u + p[0]).json()
    assert len(d["units"]) == 2 and d["units"][0]["harga"] == 1_000_000 and d["tanggal"] == "2026-12-29"
    d["units"][0].update(harga=1_250_000, nopol="b 99 zz")
    assert c.patch(u + p[0], json={"tanggal": "2027-01-02", "jatuh_tempo": "", "no_invoice_supplier": " DEAL-X ", "units": d["units"]}).json() == {"ok": True, "diubah": 2}
    g = c.get(u + p[0]).json()
    assert (g["tanggal"], g["no_invoice_supplier"], g["units"][0]["nopol"], g["units"][0]["harga"]) == ("2027-01-02", "DEAL-X", "B 99 ZZ", 1_250_000) and sisa() == {p[0]: 2_250_000, p[1]: 3_000_000}
    bayar(p[0])
    g["units"][1]["harga"] = 900_000
    assert c.patch(u + p[0], json={"units": g["units"]}).status_code == 400 and sisa()[p[0]] == 0
    assert c.patch(u + p[0], json={"units": [{**g["units"][0], "harga": 0}]}).status_code == 400
    assert c.patch(u + "tidakada", json={}).status_code == 404
