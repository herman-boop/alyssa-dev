import asyncio, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))
import cashbank
import dana
import invoice_pw
from test_felis_rekon import FakeDB


def run(c):
    return asyncio.run(c)


async def _akun(db):
    bri = await cashbank.create_account(db, "BRI PT (Induk)", "bank", 0)
    bca = await cashbank.create_account(db, "BCA PT", "bank", 0)
    her = await cashbank.create_account(db, "BCA Hermansyah", "bank", 0)
    return bri["id"], bca["id"], her["id"]


def test_alur_pengajuan_acc_transfer_dan_saldo():
    async def go():
        db = FakeDB()
        bri, bca, her = await _akun(db)
        await dana.investor_masuk(db, bri, "Investor A", "300000000", "2026-12-08", "modal kerja", None, "2026-12-08")
        accs = {a["id"]: a for a in (await cashbank.list_accounts(db))["items"]}
        assert accs[bri]["saldo"] == 300_000_000
        r = await dana.create_request(db, bri, bca, "100000000", "Bayar supplier HPP", "2026-12-08", "2026-12-08", 1)
        assert r["status"] == "diajukan" and r["no_dokumen"].startswith("PD/AAL/") and r["diajukan_oleh"] == "Ulpah"
        # belum ACC: tidak bisa ditransfer
        try:
            await dana.konfirmasi_transfer(db, r["id"], "2026-12-08", "0", None, "2026-12-08"); assert False
        except ValueError as e:
            assert "di-ACC" in str(e)
        r = await dana.acc(db, r["id"], "oke")
        assert r["status"] == "disetujui" and r["acc_oleh"] == "Hermansyah" and r["acc_at"]
        r = await dana.konfirmasi_transfer(db, r["id"], "2026-12-09", "2500", None, "2026-12-09")
        assert r["status"] == "ditransfer" and r["transfer"]["biaya_admin"] == 2500
        accs = {a["id"]: a for a in (await cashbank.list_accounts(db))["items"]}
        assert accs[bri]["saldo"] == 300_000_000 - 100_000_000 - 2500 and accs[bca]["saldo"] == 100_000_000
        # tidak bisa diulang
        try:
            await dana.konfirmasi_transfer(db, r["id"], "", "0", None, "2026-12-09"); assert False
        except ValueError:
            pass
        assert [x["aksi"] for x in r["riwayat"]] == ["diajukan", "disetujui (ACC)", "ditransfer"]

    run(go())


def test_validasi_tolak_batal_dan_saldo_kurang():
    async def go():
        db = FakeDB()
        bri, bca, her = await _akun(db)
        for kwargs in [dict(from_id=bri, to_id=bri), dict(from_id=bri, to_id="X")]:
            try:
                await dana.create_request(db, kwargs["from_id"], kwargs["to_id"], "1000", "x", "", "2026-12-08", 1); assert False
            except (ValueError, KeyError):
                pass
        try:
            await dana.create_request(db, bri, bca, "1000", "  ", "", "2026-12-08", 1); assert False
        except ValueError:
            pass
        r = await dana.create_request(db, bri, her, "5000000", "Biaya operasional", "", "2026-12-08", 2)
        r = await dana.acc(db, r["id"])
        try:
            await dana.konfirmasi_transfer(db, r["id"], "", "0", None, "2026-12-08"); assert False    # BRI masih Rp 0
        except ValueError as e:
            assert "tidak cukup" in str(e)
        r = await dana.batalkan(db, r["id"], "salah nominal")
        assert r["status"] == "dibatalkan"
        r2 = await dana.create_request(db, bri, her, "1000", "y", "", "2026-12-08", 3)
        try:
            await dana.tolak(db, r2["id"], ""); assert False
        except ValueError:
            pass
        r2 = await dana.tolak(db, r2["id"], "belum perlu")
        assert r2["status"] == "ditolak" and r2["ditolak_alasan"] == "belum perlu"
        try:
            await dana.acc(db, r2["id"]); assert False
        except ValueError:
            pass

    run(go())


def test_laporan_periode():
    async def go():
        db = FakeDB()
        bri, bca, her = await _akun(db)
        await dana.investor_masuk(db, bri, "Investor A", "300000000", "2026-12-01", "", None, "2026-12-01")
        a = await dana.create_request(db, bri, bca, "100000000", "HPP", "2026-12-02", "2026-12-02", 1)
        a = await dana.acc(db, a["id"]); await dana.konfirmasi_transfer(db, a["id"], "2026-12-02", "0", None, "2026-12-02")
        b = await dana.create_request(db, bri, her, "50000000", "Biaya lain", "2026-12-03", "2026-12-03", 2)
        await dana.acc(db, b["id"])
        c = await dana.create_request(db, bri, her, "1000", "x", "2026-12-04", "2026-12-04", 3)
        lap = await dana.laporan(db, "2026-12-01", "2026-12-31")
        rg = lap["ringkas"]
        assert rg["investor_masuk"] == 300_000_000 and rg["ditransfer"] == 100_000_000
        assert rg["disetujui_belum_transfer"] == 50_000_000 and rg["menunggu_acc"] == 1000
        assert rg["per_tujuan"] == [{"dari": "BRI PT (Induk)", "ke": "BCA PT", "total": 100_000_000}]
        akun = {x["nama"]: x for x in lap["akun"]}
        assert akun["BRI PT (Induk)"]["saldo_awal"] == 0 and akun["BRI PT (Induk)"]["saldo_akhir"] == 200_000_000
        assert akun["BCA PT"]["saldo_akhir"] == 100_000_000
        assert lap["pengaju"] == "Ulpah" and lap["penyetuju"] == "Hermansyah"
        # periode lain: tidak ada
        kosong = await dana.laporan(db, "2027-01-01", "2027-01-31")
        assert kosong["ringkas"]["investor_masuk"] == 0 and kosong["pengajuan"] == []

    run(go())


def test_password_acc_terpisah_dari_password_invoice():
    async def go():
        db = FakeDB()
        ok, _ = await invoice_pw.set_password(db, "invoice123")
        assert ok and not await invoice_pw.is_set(db, dana.PW_SETTING_ID)
        ok, _ = await invoice_pw.set_password(db, "dana-acc-1", sid=dana.PW_SETTING_ID, tcoll=dana.PW_TOKENS)
        assert ok and await invoice_pw.is_set(db, dana.PW_SETTING_ID)
        kw = dict(sid=dana.PW_SETTING_ID, tcoll=dana.PW_TOKENS, acoll=dana.PW_ATTEMPTS)
        assert (await invoice_pw.verify(db, "invoice123", "c", **kw))[0] is False      # password invoice tidak bisa ACC
        assert (await invoice_pw.verify(db, "dana-acc-1", "c", **kw))[0] is True
        assert (await invoice_pw.verify(db, "dana-acc-1", "c"))[0] is False             # sebaliknya juga
        assert (await invoice_pw.verify(db, "invoice123", "c"))[0] is True

    run(go())


def test_pembayaran_pelanggan_masuk_rekening_dan_void():
    async def go():
        db = FakeDB()
        bri, bca, her = await _akun(db)
        doc = {"id": "D1", "no_dokumen": "INV/1", "customer": "PT X"}
        pay = {"id": "PAY-1", "amount": 5_000_000, "tanggal": "2026-12-08"}
        await cashbank.post_customer_payment(db, bri, doc, pay, "2026-12-08")
        await cashbank.post_customer_payment(db, bri, doc, pay, "2026-12-08")   # idempoten
        accs = {a["id"]: a for a in (await cashbank.list_accounts(db))["items"]}
        assert accs[bri]["saldo"] == 5_000_000
        t = (await cashbank.list_txns(db, bri))["items"][0]
        assert t["kategori"] == "pembayaran_pelanggan" and t["arah"] == "masuk"
        try:
            await cashbank.void_txn(db, t["id"], "x"); assert False       # otomatis: tidak boleh dibatalkan manual
        except ValueError:
            pass
        assert (await cashbank.void_customer_payment(db, "D1", "PAY-1"))["voided"] == 1
        accs = {a["id"]: a for a in (await cashbank.list_accounts(db))["items"]}
        assert accs[bri]["saldo"] == 0

    run(go())


def test_pinjaman_investor_imbal_4persen_dan_pelunasan():
    import investor_loan as IL

    async def go():
        db = FakeDB()
        bri, bca, her = await _akun(db)
        await dana.investor_masuk(db, bri, "BIBI SRI", "100000000", "2026-12-07", "", None, "2026-12-07", jenis="pinjaman")
        await dana.investor_masuk(db, bri, "BIBI SRI", "200000000", "2026-12-08", "", None, "2026-12-08", jenis="pinjaman", rate_pct="4")
        await dana.investor_masuk(db, bri, "X", "1000", "2026-12-08", "", None, "2026-12-08")       # modal: tanpa jadwal
        loans = await IL.list_loans(db, "2026-12-08")
        assert len(loans) == 2
        l1 = next(x for x in loans if x["principal"] == 100_000_000)
        assert l1["imbal_bulanan"] == 4_000_000 and l1["jadwal"][0]["status"] == "akan_datang" and l1["n_terutang"] == 0 and l1["rate_pct"] == 4.0
        # sebelum jatuh tempo tidak bisa dibayar
        try:
            await IL.bayar_imbal(db, l1["id"], "2027-01", bri, "", "2026-12-08"); assert False
        except ValueError as e:
            assert "Belum jatuh tempo" in str(e)
        # 7 Jan 2027: jatuh tempo pertama
        j = (await IL.list_loans(db, "2027-01-07"))[0]["jadwal"]
        assert j[0]["due"] == "2027-01-07" and j[0]["status"] == "jatuh_tempo" and j[0]["amount"] == 4_000_000
        v = await IL.bayar_imbal(db, l1["id"], "2027-01", bri, "2027-01-07", "2027-01-07")
        assert v["imbal_dibayar"] == 4_000_000
        try:
            await IL.bayar_imbal(db, l1["id"], "2027-01", bri, "2027-01-07", "2027-01-07"); assert False
        except ValueError as e:
            assert "sudah dibayar" in str(e)
        accs = {a["id"]: a for a in (await cashbank.list_accounts(db))["items"]}
        assert accs[bri]["saldo"] == 300_001_000 - 4_000_000
        # biaya masuk Laba Rugi (expenses), satu kali
        exs = [e async for e in db["expenses"].find({})]
        assert len(exs) == 1 and exs[0]["kategori"] == "Bunga Investor" and exs[0]["nominal"] == 4_000_000
        # pelunasan: wajib pemberitahuan dulu, lalu 1 bulan
        try:
            await IL.lunasi(db, l1["id"], bri, "2027-02-10", "2027-02-10"); assert False
        except ValueError as e:
            assert "Beri tahu" in str(e)
        await IL.pemberitahuan(db, l1["id"], "2027-01-10", "2027-01-10")
        try:
            await IL.lunasi(db, l1["id"], bri, "2027-02-05", "2027-02-05"); assert False
        except ValueError as e:
            assert "2027-02-10" in str(e)
        try:
            await IL.lunasi(db, l1["id"], bri, "2027-02-10", "2027-02-10"); assert False      # imbal 7 Feb belum dibayar
        except ValueError as e:
            assert "2027-02" in str(e)
        await IL.bayar_imbal(db, l1["id"], "2027-02", bri, "2027-02-07", "2027-02-10")
        v = await IL.lunasi(db, l1["id"], bri, "2027-02-10", "2027-02-10")
        assert v["status"] == "lunas"
        accs = {a["id"]: a for a in (await cashbank.list_accounts(db))["items"]}
        assert accs[bri]["saldo"] == 300_001_000 - 8_000_000 - 100_000_000
        assert len([e async for e in db["expenses"].find({})]) == 2          # pokok bukan biaya

    run(go())


def test_tambah_bulan_akhir_bulan():
    import investor_loan as IL
    assert IL.add_months("2026-12-31", 2) == "2027-02-28"
    assert IL.add_months("2027-01-31", 1) == "2027-02-28"
    assert IL.add_months("2026-12-07", 1) == "2027-01-07"


def test_server_mengimpor_modul_pinjaman_dan_endpoint_jalan():
    """Pernah lolos: endpoint /admin/dana/pinjaman error NameError karena server.py lupa `import investor_loan`."""
    os.environ.setdefault("MONGO_URL", "mongodb://localhost:1")
    os.environ.setdefault("DB_NAME", "t")
    import server
    server.db = FakeDB()
    r = run(server.dana_pinjaman_list())
    assert r == {"items": []}
    assert run(server.dana_overview())["pengaju"]


def test_koreksi_saldo_awal():
    async def go():
        db = FakeDB()
        bri, bca, her = await _akun(db)
        a = await cashbank.create_account(db, "BRI Lama", "bank", "280000000")
        try:
            await cashbank.set_saldo_awal(db, a["id"], "0", "  "); assert False
        except ValueError as e:
            assert "Alasan" in str(e)
        r = await cashbank.set_saldo_awal(db, a["id"], "0", "sudah termasuk dana investor")
        assert r["saldo_awal_lama"] == 280_000_000 and r["saldo_awal"] == 0
        accs = {x["id"]: x for x in (await cashbank.list_accounts(db))["items"]}
        assert accs[a["id"]]["saldo"] == 0
        assert accs[a["id"]]["saldo_awal_log"][0]["dari"] == 280_000_000
        flip = await cashbank.ensure_system_account(db, "flip", "Saldo Flip")
        try:
            await cashbank.set_saldo_awal(db, flip["id"], "0", "x"); assert False
        except ValueError:
            pass

    run(go())
