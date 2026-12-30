"""Scan Berkas: baca dokumen AI (jumlah lembar + jenis/no. dok/nopol/tanggal). AI dimock, tanpa jaringan."""
import os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_baca_dok")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import baca_dokumen as bd


def Q(x0, y0, x1, y1):
    return {"top_left": [x0, y0], "top_right": [x1, y0], "bottom_right": [x1, y1], "bottom_left": [x0, y1]}


class _R:
    def __init__(self, status=200, text=""):
        self.status_code, self._t = status, text
    def json(self):
        return {"content": [{"type": "text", "text": self._t}]}


def test_bersih_nopol():
    assert bd.bersih_nopol("b 2751 khh") == "B2751KHH"
    assert bd.bersih_nopol("B-2751-KHH") == "B2751KHH"
    assert bd.bersih_nopol("AD 12 A") == "AD12A"
    for x in (None, 5, "", "TIDAK TERBACA", "2751", "BAST 123"):
        assert bd.bersih_nopol(x) is None


def test_bersih_no_dok():
    assert bd.bersih_no_dok("BAST/AAL/2026/12/0045") == "BAST-AAL-2026-12-0045"
    assert bd.bersih_no_dok("  INV01_21122026_2026 ") == "INV01_21122026_2026"
    assert bd.bersih_no_dok(130163) == "130163"
    for x in (None, True, "", "ab", "TIDAK ADA", "N/A", "???"):
        assert bd.bersih_no_dok(x) is None
    assert len(bd.bersih_no_dok("1" * 100)) == 40


def test_bersih_tanggal_dan_jenis():
    assert bd.bersih_tanggal("2026-12-21") == "2026-12-21"
    for x in (None, "21-12-2026", "2026-13-01", "2026-02-30", "1999-01-01", "2101-01-01", 20261221):
        assert bd.bersih_tanggal(x) is None
    assert bd.bersih_jenis("bast") == "BAST" and bd.bersih_jenis("Cek-List") == "CEKLIST" and bd.bersih_jenis("kuitansi") == "KWITANSI"
    assert bd.bersih_jenis("surat jalan") == "SURAT_JALAN" and bd.bersih_jenis("faktur pajak") == "FAKTUR_PAJAK"
    assert bd.bersih_jenis("kartu keluarga") is None and bd.bersih_jenis(None) is None


def test_normalisasi_dua_lembar_diurut_baca_dan_dibersihkan():
    raw = {"lembar": [
        {**Q(0.05, 0.52, 0.95, 0.97), "jenis": "Cek List", "no_dok": None, "nopol": "B 2751 KHH", "tanggal": "2026-12-20"},
        {**Q(0.05, 0.03, 0.95, 0.48), "jenis": "BAST", "no_dok": "BAST/AAL/0045", "nopol": "b2751khh", "tanggal": "20-12-2026"},
    ]}
    out = bd.normalisasi(raw)["lembar"]
    assert [l["jenis"] for l in out] == ["BAST", "CEKLIST"]      # "Cek List" (spasi) dipetakan lewat alias
    assert out[0]["no_dok"] == "BAST-AAL-0045" and out[0]["nopol"] == "B2751KHH" and out[0]["tanggal"] is None
    assert out[1]["nopol"] == "B2751KHH" and out[1]["tanggal"] == "2026-12-20"
    assert out[0]["sudut"] == [[0.05, 0.03], [0.95, 0.03], [0.95, 0.48], [0.05, 0.48]]


def test_normalisasi_buang_kembar_dan_batasi_jumlah():
    a = {**Q(0.05, 0.05, 0.95, 0.95), "jenis": "BAST"}
    out = bd.normalisasi({"lembar": [a, {**a, "jenis": "DO"}]})["lembar"]
    assert len(out) == 1                                           # kotak sama persis = kembar
    banyak = {"lembar": [{**Q(0.0, i * 0.1, 1.0, i * 0.1 + 0.09), "jenis": "DO"} for i in range(10)]}
    assert len(bd.normalisasi(banyak)["lembar"]) <= bd.MAKS_LEMBAR


def test_normalisasi_sudut_ngawur_tetap_bawa_metadata_tanpa_sudut():
    out = bd.normalisasi({"lembar": [{"top_left": [5, 5], "jenis": "BAST", "no_dok": "BAST-001", "nopol": "B 1 A"}]})["lembar"]
    assert out == [{"sudut": None, "jenis": "BAST", "no_dok": "BAST-001", "nopol": "B1A", "tanggal": None}]


def test_normalisasi_input_sampah():
    for x in (None, "x", [], {}, {"lembar": "x"}, {"lembar": [1, None, "a"]}):
        assert bd.normalisasi(x) == {"lembar": []}


def test_call_ai_pagar_kode_dan_gagal():
    import json
    isi = {"lembar": [{**Q(0.1, 0.1, 0.9, 0.9), "jenis": "BAST"}]}
    got = {}
    def post(url, headers, json, timeout):
        got["img"] = json["messages"][0]["content"][0]["source"]["data"]; return _R(200, "```json\n" + __import__("json").dumps(isi) + "\n```")
    assert bd.call_ai(b"abc", "image/jpeg", "k", "m", post) == isi and got["img"]
    import pytest
    with pytest.raises(ValueError): bd.call_ai(b"a", "image/jpeg", "k", "m", lambda *a, **k: _R(401))
    with pytest.raises(ValueError): bd.call_ai(b"a", "image/jpeg", "k", "m", lambda *a, **k: _R(200, "bukan json"))
    def boom(*a, **k): raise RuntimeError("putus")
    with pytest.raises(ValueError): bd.call_ai(b"a", "image/jpeg", "k", "m", boom)


def test_endpoint_baca_dokumen(monkeypatch):
    from fastapi.testclient import TestClient
    import server
    c = TestClient(server.app)
    f = {"foto": ("a.jpg", b"\xff\xd8\xff", "image/jpeg")}
    monkeypatch.setattr(server, "ANTHROPIC_API_KEY", "")
    assert c.post("/api/admin/scan/baca-dokumen", files=f).status_code == 503
    monkeypatch.setattr(server, "ANTHROPIC_API_KEY", "k")
    assert c.post("/api/admin/scan/baca-dokumen", files={"foto": ("a.gif", b"x", "image/gif")}).status_code == 400
    assert c.post("/api/admin/scan/baca-dokumen", files={"foto": ("a.jpg", b"", "image/jpeg")}).status_code == 400
    monkeypatch.setattr(bd, "call_ai", lambda *a, **k: {"lembar": [{**Q(0.1, 0.1, 0.9, 0.9), "jenis": "DO", "no_dok": "DO-0012", "nopol": "B 9 ZZ"}]})
    r = c.post("/api/admin/scan/baca-dokumen", files=f)
    assert r.status_code == 200 and r.json()["lembar"][0]["no_dok"] == "DO-0012" and r.json()["lembar"][0]["nopol"] == "B9ZZ"
    def gagal(*a, **k): raise ValueError("Layanan AI menolak")
    monkeypatch.setattr(bd, "call_ai", gagal)
    assert c.post("/api/admin/scan/baca-dokumen", files=f).status_code == 502


def test_foto_kendaraan_bukan_dokumen():
    import baca_dokumen as b
    assert b.normalisasi({"bukan_dokumen": True, "lembar": []}) == {"lembar": [], "bukan_dokumen": True}
    assert b.normalisasi({"bukan_dokumen": "true", "lembar": []}) == {"lembar": []}                       # hanya true yang tegas
    r = b.normalisasi({"bukan_dokumen": True, "lembar": [{"jenis": "BAST"}]})                               # jawaban bertentangan: tetap dokumen
    assert "bukan_dokumen" not in r and len(r["lembar"]) == 1
    assert "bukan_dokumen" in b.PROMPT
