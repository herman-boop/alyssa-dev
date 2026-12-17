import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_fakturbeli")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import re
import pytest
pytest.importorskip("mongomock_motor")
from mongomock_motor import AsyncMongoMockClient
import server

POLA = re.compile(r"^FP(\d{2})_(\d{2})(\d{2})(\d{4})_(\d{4})$")


def gen(db, sup, projects=None):
    return asyncio.run(server._gen_no_faktur(db, sup, projects))


def seq(no):
    m = POLA.match(no); assert m, no
    return int(m.group(1))


def test_format_dan_per_supplier():
    db = AsyncMongoMockClient()["t"]
    a = [seq(gen(db, "SUP_A")) for _ in range(3)]
    assert a == [1, 2, 3]
    assert seq(gen(db, "SUP_B")) == 1          # supplier lain mulai 01 sendiri
    assert seq(gen(db, "SUP_A")) == 4


def test_tidak_kembar_dengan_faktur_yang_sudah_ada():
    db = AsyncMongoMockClient()["t"]
    no = gen(db, "SUP_A")                       # FP01 bulan ini
    bulan = POLA.match(no)
    tahun = bulan.group(4)
    mm = bulan.group(3)
    ada = [{"no_faktur": f"FP05_01{mm}{tahun}_{tahun}"}, {"no_faktur": "FP-AAL-000123"},
           {"no_faktur": f"FP09_0101{int(tahun)-1}_{int(tahun)-1}"}]
    db2 = AsyncMongoMockClient()["t2"]
    assert seq(gen(db2, "SUP_A", ada)) == 6    # lanjut dari FP05; format lama & bulan lain diabaikan
