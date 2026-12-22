"""Potong otomatis AI: validasi 4 sudut kertas + endpoint (AI dimock, tanpa jaringan)."""
import os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_kertas")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
import kertas_scan as ks

OK = {"kertas_ada": True, "top_left": [0.14, 0.11], "top_right": [0.81, 0.14], "bottom_right": [0.89, 0.91], "bottom_left": [0.14, 0.91]}


class _R:
    def __init__(self, status=200, text=""):
        self.status_code = status
        self._t = text
    def json(self):
        return {"content": [{"type": "text", "text": self._t}]}


def test_sudut_valid_diurutkan_kiri_atas_searah_jarum_jam():
    assert ks.sudut_kertas(OK) == [[0.14, 0.11], [0.81, 0.14], [0.89, 0.91], [0.14, 0.91]]


def test_sudut_ditolak_bila_tak_masuk_akal():
    assert ks.sudut_kertas({"kertas_ada": False}) is None
    assert ks.sudut_kertas(None) is None and ks.sudut_kertas("x") is None
    assert ks.sudut_kertas({**OK, "top_left": [140, 110]}) is None                        # piksel, bukan pecahan
    assert ks.sudut_kertas({**OK, "top_left": OK["top_right"], "top_right": OK["top_left"]}) is None   # kiri-kanan tertukar
    assert ks.sudut_kertas({**OK, "bottom_right": [0.1, 0.1], "bottom_left": [0.9, 0.9]}) is None      # menyilang
    kecil = {"kertas_ada": True, "top_left": [0.4, 0.4], "top_right": [0.6, 0.4], "bottom_right": [0.6, 0.6], "bottom_left": [0.4, 0.6]}
    assert ks.sudut_kertas(kecil) is None                                                  # < 30% foto
    assert ks.sudut_kertas({"kertas_ada": True, "top_left": [0.1, 0.1]}) is None            # kunci kurang


def test_sudut_di_tepi_foto_diterima_dan_dijepit():
    n = ks.sudut_kertas({"kertas_ada": True, "top_left": [-0.01, 0.0], "top_right": [1.0, 0.02], "bottom_right": [1.01, 1.0], "bottom_left": [0.0, 1.0]})
    assert n == [[0.0, 0.0], [1.0, 0.02], [1.0, 1.0], [0.0, 1.0]]


def test_call_ai_baca_json_dalam_pagar_kode_dan_kirim_gambar():
    import json
    seen = {}
    def post(url, headers=None, json=None, timeout=None):
        seen.update(url=url, headers=headers, body=json)
        return _R(200, "```json\n" + __import__("json").dumps(OK) + "\n```")
    raw = ks.call_ai(b"abc", "image/jpeg", "k", "model-x", post)
    assert raw["top_left"] == [0.14, 0.11]
    assert seen["url"].endswith("/v1/messages") and seen["headers"]["x-api-key"] == "k"
    assert seen["body"]["model"] == "model-x"
    img = seen["body"]["messages"][0]["content"][0]
    assert img["type"] == "image" and img["source"]["media_type"] == "image/jpeg"
    assert "meja kayu" in seen["body"]["messages"][0]["content"][1]["text"]


def test_call_ai_gagal():
    with pytest.raises(ValueError):
        ks.call_ai(b"x", "image/jpeg", "k", "m", lambda *a, **k: _R(401))
    with pytest.raises(ValueError):
        ks.call_ai(b"x", "image/jpeg", "k", "m", lambda *a, **k: _R(200, "bukan json"))
    def boom(*a, **k): raise RuntimeError("putus")
    with pytest.raises(ValueError):
        ks.call_ai(b"x", "image/jpeg", "k", "m", boom)


# ── endpoint ──
pytest.importorskip("fastapi")
from fastapi.testclient import TestClient
import server


@pytest.fixture()
def client():
    return TestClient(server.app)


def _kirim(client, content=b"\xff\xd8\xff", ctype="image/jpeg"):
    return client.post("/api/admin/scan/sudut-kertas", files={"foto": ("a.jpg", content, ctype)})


def test_endpoint_tanpa_key_503(client, monkeypatch):
    monkeypatch.setattr(server, "ANTHROPIC_API_KEY", "")
    assert _kirim(client).status_code == 503


def test_endpoint_format_salah_400(client, monkeypatch):
    monkeypatch.setattr(server, "ANTHROPIC_API_KEY", "sk-ant-x")
    assert _kirim(client, ctype="application/pdf").status_code == 400


def test_endpoint_sukses_pakai_model_env_dan_tidak_menyimpan(client, monkeypatch):
    import json
    monkeypatch.setattr(server, "ANTHROPIC_API_KEY", "sk-ant-x")
    monkeypatch.setenv("SCAN_KERTAS_MODEL", "model-khusus")
    seen = {}
    def post(url, headers=None, json=None, timeout=None):
        seen["model"] = json["model"]
        return _R(200, __import__("json").dumps(OK))
    monkeypatch.setattr(server._requests, "post", post)
    r = _kirim(client)
    assert r.status_code == 200 and r.json()["sudut"] == [[0.14, 0.11], [0.81, 0.14], [0.89, 0.91], [0.14, 0.91]]
    assert seen["model"] == "model-khusus"


def test_endpoint_ai_ngawur_sudut_null_bukan_error(client, monkeypatch):
    monkeypatch.setattr(server, "ANTHROPIC_API_KEY", "sk-ant-x")
    monkeypatch.setattr(server._requests, "post", lambda *a, **k: _R(200, '{"kertas_ada": false}'))
    r = _kirim(client)
    assert r.status_code == 200 and r.json()["sudut"] is None


def test_endpoint_ai_error_502(client, monkeypatch):
    monkeypatch.setattr(server, "ANTHROPIC_API_KEY", "sk-ant-x")
    monkeypatch.setattr(server._requests, "post", lambda *a, **k: _R(500))
    assert _kirim(client).status_code == 502
