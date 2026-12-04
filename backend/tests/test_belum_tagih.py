import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import belum_tagih as b


def po(oid, rk, st="NEW", cust="PT BRI Multifinance Indonesia"):
    return {"order_id": oid, "customer_nama": cust, "status": st, "created_at": "2026-10-01T00:00:00",
            "units": [{"no_rangka": rk, "nopol": "B1", "status_invoice": "Belum Ditagih"}]}


def test_hitung():
    orders = [po("O1", "MHKA1234567890"), po("O2", "MHKB9999999999"), po("O3", "MHKC1111111111", st="CANCELLED"),
              po("O4", "", ), po("O5", "XXX", cust="PT Lain"), po("O6", "MHKD2222222222")]
    inv = [{"jenis": "invoice", "customer": "BRI MULTIFINANCE INDONESIA", "order_ids": ["O4"],
            "lines": [{"ket": "Mobil rute A-B<br>No. Rangka: MHKA1234567890"}]},
           {"jenis": "invoice", "customer": "PT Lain", "order_ids": ["O6"], "lines": [{"ket": "No. Rangka: MHKD2222222222"}]}]
    rows, s = b.hitung(orders, inv, "BRI MULTIFINANCE")
    assert [r["order_id"] for r in rows] == ["O2", "O6"], rows
    assert s["unit_sudah_ditagih"] == 2 and s["invoice"] == 1
    x = b.ke_xlsx(rows, "t")
    assert x[:2] == b"PK"


def test_detail():
    orders = [po("O1", "MHKA1234567890", cust="BRI"), po("O2", "MHKB9999999999", cust="PT BRI Multifinance")]
    inv = [{"jenis": "invoice", "customer": "BRI", "no_dokumen": "INV0001", "order_ids": [], "lines": [{"ket": "No. Rangka: MHKA1234567890"}]}]
    rows, s = b.hitung(orders, inv, "BRI")
    assert [r["order_id"] for r in rows] == ["O2"]
    assert s["sudah"][0]["invoice"] == "INV0001" and len(s["nama"]) == 2
    assert b.ke_xlsx(rows, "t", s)[:2] == b"PK"


def po_flag(oid, rk, flag, st="NEW"):
    return {"order_id": oid, "customer_nama": "PT BRI", "status": st, "units": [{"no_rangka": rk, "status_invoice": flag}]}


def test_peta_status_berdasar_nomor_pesanan_bukan_rangka():
    # O1: rangka SAMA dengan unit di invoice lama, tapi PO ini belum pernah dicetak -> BUKAN selesai (kasus BRI baru)
    # O2: invoice tersimpan mencantumkan O2 (flag unit masih kosong) -> selesai
    # O3: flag unit "Sudah Diinvoice" (diset saat cetak) -> selesai
    # O4: dibatalkan manual ("Belum Ditagih") walau ada tautan invoice -> belum_tagih
    # O5: Cancelled -> tanpa status
    orders = [po_flag("O1", "MHKA1234567890", "Belum Ditagih"), po_flag("O2", "MHKB9999999999", ""),
              po_flag("O3", "MHKC1111111111", "Sudah Diinvoice"), po_flag("O4", "MHKD2222222222", "Belum Ditagih"),
              po_flag("O5", "MHKE3333333333", "", st="CANCELLED")]
    inv = [{"jenis": "invoice", "no_dokumen": "INV0001", "order_ids": ["O2", "O4", "OLD"], "lines": [{"ket": "No. Rangka: MHKA1234567890"}]}]
    assert b.peta_status(orders, inv) == {"O1": "belum_tagih", "O2": "selesai", "O3": "selesai", "O4": "belum_tagih"}


def test_detail_pernah_dicetak_dan_petunjuk():
    orders = [po_flag("O1", "MHKA1234567890", "Belum Ditagih"), po_flag("O2", "MHKB9999999999", ""), po_flag("O3", "MHKZ0000000000", "Belum Ditagih")]
    inv = [{"jenis": "invoice", "no_dokumen": "INV0001", "order_ids": ["O2"], "lines": [{"ket": "No. Rangka: MHKA1234567890"}]}]
    d = b.detail_status(orders, inv)
    assert d["O1"]["status"] == "belum_tagih" and not d["O1"]["pernah_dicetak"] and d["O1"]["petunjuk_rangka"]      # rangka ada di invoice lain: hanya petunjuk
    assert d["O2"]["status"] == "selesai" and d["O2"]["pernah_dicetak"] and d["O2"]["invoice"] == ["INV0001"] and not d["O2"]["petunjuk_rangka"]
    assert d["O3"]["status"] == "belum_tagih" and not d["O3"]["pernah_dicetak"] and not d["O3"]["petunjuk_rangka"]
