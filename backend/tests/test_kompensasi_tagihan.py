import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from kompensasi_tagihan import kelompokkan, norm_ket


def it(i, arah, nilai, ket="", tid=None):
    d = {"id": i, "arah": arah, "nilai": nilai, "keterangan": ket}
    if tid:
        d["tagihan_id"] = tid
    return d


def test_tagihan_baru_dan_rincian_lama_tidak_berubah():
    doc = {"tagihan": [{"id": "T1", "no_invoice": "INV-001"}, {"id": "T2", "no_invoice": "INV-002", "catatan": "x"}],
           "items": [it("a", "kita_ke_mereka", 100, tid="T1"), it("b", "mereka_ke_kita", 40, tid="T1"),
                     it("c", "kita_ke_mereka", 70, ket="PO/AAL/12/2026 "), it("d", "kita_ke_mereka", 30, ket="po/aal/12/2026"),
                     it("e", "mereka_ke_kita", 5, ket=""), it("f", "kita_ke_mereka", 9, tid="HILANG", ket="Sisa lama")]}
    g = kelompokkan(doc)
    ids = [x["id"] for x in g]
    assert ids[:2] == ["T1", "T2"]                          # tagihan baru dulu, sesuai urutan dibuat
    t1 = g[0]
    assert t1["total_kita"] == 100 and t1["total_mereka"] == 40 and t1["jumlah_unit"] == 2 and not t1["legacy"]
    assert g[1]["jumlah_unit"] == 0 and g[1]["catatan"] == "x"
    lama = {x["id"]: x for x in g if x["legacy"]}
    assert lama["lama:PO/AAL/12/2026"]["total_kita"] == 100 and lama["lama:PO/AAL/12/2026"]["jumlah_unit"] == 2   # teks sama = 1 grup
    assert lama["lama:-"]["no_invoice"] == "(tanpa nomor)" and lama["lama:-"]["total_mereka"] == 5
    assert "lama:SISA LAMA" in lama                         # item dengan tagihan_id yatim jatuh ke grup lama, tidak hilang
    # tidak ada rincian yang hilang / ganda
    assert sum(x["jumlah_unit"] for x in g) == len(doc["items"])
    assert norm_ket("  a   b ") == "A B"


def test_doc_tanpa_tagihan():
    assert kelompokkan({"items": []}) == []
    g = kelompokkan({"items": [it("a", "kita_ke_mereka", 1, ket="X")]})
    assert len(g) == 1 and g[0]["legacy"]
