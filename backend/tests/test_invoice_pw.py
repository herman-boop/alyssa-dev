import asyncio, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))
import invoice_pw as P
from test_felis_rekon import FakeDB


def run(c):
    return asyncio.run(c)


class _Db(FakeDB):
    pass


def test_gerbang_mati_sebelum_password_diset():
    async def go():
        db = FakeDB()
        assert not await P.is_set(db)
        assert await P.token_valid(db, None)

    run(go())


def test_set_verify_token_dan_ganti():
    async def go():
        db = FakeDB()
        ok, _ = await P.set_password(db, "abc")                      # terlalu pendek
        assert not ok
        ok, _ = await P.set_password(db, "rahasia123", by="owner")
        assert ok and await P.is_set(db)
        stored = await db.app_settings.find_one({"_id": P.SETTING_ID})
        assert "rahasia123" not in str(stored)                       # hanya hash
        assert not await P.token_valid(db, None) and not await P.token_valid(db, "ngawur")
        ok, pesan, _ = await P.verify(db, "salah", "c1")
        assert not ok and pesan == "Password salah"
        ok, tok, _ = await P.verify(db, "rahasia123", "c1")
        assert ok and await P.token_valid(db, tok)
        ok, _ = await P.set_password(db, "baru12345", current_password="salah")
        assert not ok
        ok, _ = await P.set_password(db, "baru12345", current_password="rahasia123")
        assert ok and not await P.token_valid(db, tok)               # token lama dicabut saat password berubah
        assert (await P.verify(db, "rahasia123", "c1"))[0] is False
        assert (await P.verify(db, "baru12345", "c1"))[0] is True

    run(go())


def test_percobaan_salah_dibatasi():
    async def go():
        db = FakeDB()
        await P.set_password(db, "rahasia123")
        for _ in range(P.MAKS_SALAH):
            await P.verify(db, "salah", "c9")
        ok, pesan, _ = await P.verify(db, "rahasia123", "c9")        # walau benar, diblokir sementara
        assert not ok and "Terlalu banyak" in pesan
        assert (await P.verify(db, "rahasia123", "klien-lain"))[0] is True

    run(go())
