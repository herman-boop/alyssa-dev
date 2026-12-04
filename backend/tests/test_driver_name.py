import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from driver_name import resolve_nama_driver as R


def test_nama_di_trip_menang():
    assert R({"nama_driver": " Budi  Santoso "}, {"nama_driver": "X"}) == "Budi Santoso"


def test_rombongan_leg_cocok_unit():
    t = {"nopol": "B 1250 PDR", "legs": [{"drivers": [{"unit": "D 9 XX", "driver": "LAIN"}, {"unit": "B1250PDR", "driver": "Andi"}]}]}
    assert R(t) == "Andi"
    assert R({"no_rangka": "YS2P6X400J55044", "legs": [{"drivers": [{"unit": "S/N: YS2P6X400J55044", "driver": "Eko"}]}]}) == "Eko"


def test_unit_trip_dan_driver_leg():
    assert R({"nopol": "B 1 A", "units": [{"nopol": "B 1 A", "driver": "Rudi"}]}) == "Rudi"
    t = {"legs": [{"driver": "Pertama", "status": "Menunggu"}, {"driver": "Aktif", "status": "Berlangsung"}]}
    assert R(t) == "Aktif"


def test_order_master_dan_driver_id():
    assert R({}, {"nama_driver": "Dari Order"}) == "Dari Order"
    assert R({}, {"driver_id": "DRV-0001"}, master_nama="NAMA MASTER") == "NAMA MASTER"
    assert R({"driver_id": "Joko Widodo"}) == "Joko Widodo"          # driver_id berisi nama yang diketik
    assert R({"driver_id": "DRV-0001"}) == ""                        # kode master tanpa nama: jangan tampilkan kode
    assert R({}) == ""
