/* Komponen tampilan halaman Histori Dokumen: tab, menu aksi, dialog hapus, baris dokumen, navigasi halaman.
   Murni tampilan: semua aksi (cetak, WhatsApp, bayar, hapus, ...) dikirim dari HistoriDokumen di AdminDashboard. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import "./HistoriDokumen.css";

/* ── Tab jenis dokumen ── counts: { key: { n, lebih } } (lebih = jumlah minimal, data terpotong batas muat) */
export function HistTabs({ tabs, active, counts, onPick }) {
  const ref = useRef(null);
  useEffect(() => {
    const box = ref.current, el = box && box.querySelector('[aria-pressed="true"]');
    if (el) box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.clientWidth) / 2 });
  }, [active]);
  const [sisi, setSisi] = useState({ kiri: false, kanan: false });
  useEffect(() => {
    const box = ref.current;
    const cek = () => setSisi({ kiri: box.scrollLeft > 4, kanan: box.scrollLeft + box.clientWidth < box.scrollWidth - 4 });
    const ro = new ResizeObserver(cek); ro.observe(box);
    box.addEventListener("scroll", cek, { passive: true }); cek();
    return () => { ro.disconnect(); box.removeEventListener("scroll", cek); };
  }, [counts]);
  const geser = (n) => ref.current.scrollBy({ left: n * ref.current.clientWidth * 0.6, behavior: "smooth" });
  return (
    <div className="hd-tabs-wrap" data-kiri={sisi.kiri ? "1" : "0"} data-kanan={sisi.kanan ? "1" : "0"}>
    {sisi.kiri && <button type="button" tabIndex={-1} aria-hidden="true" className="hd-geser" onClick={() => geser(-1)}><ChevronLeft size={16} /></button>}
    <div className="hd-tabs" ref={ref} role="group" aria-label="Jenis dokumen">
      {tabs.map((t) => {
        const c = counts[t.key];
        return (
          <button key={t.key || "all"} type="button" className="hd-tab" aria-pressed={active === t.key} onClick={() => onPick(t.key)} data-testid={`dochist-filter-${t.key || "all"}`}>
            {t.label}{c ? <span className="hd-count">{c.n.toLocaleString("id-ID")}{c.lebih ? "+" : ""}</span> : null}
          </button>
        );
      })}
    </div>
    {sisi.kanan && <button type="button" tabIndex={-1} aria-hidden="true" className="hd-geser" data-testid="dochist-tab-geser" onClick={() => geser(1)}><ChevronRight size={16} /></button>}
    </div>
  );
}

/* ── Menu ── items: [{ key, label, note, icon, onClick, danger, tid }]. Di HP tampil sebagai lembar dari bawah. */
export function HistMenu({ label, items, className = "hd-btn", children, busy, tid }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null), box = useRef(null);
  const tutup = (fokus) => { setOpen(false); setPos(null); if (fokus && btn.current) btn.current.focus(); };
  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const b = btn.current.getBoundingClientRect(), m = box.current.getBoundingClientRect();
    const atas = b.bottom + 6 + m.height > window.innerHeight - 8 && b.top - 6 - m.height > 8;
    setPos({ top: atas ? b.top - 6 - m.height : b.bottom + 6, left: Math.max(8, Math.min(b.right - m.width, window.innerWidth - m.width - 8)) });
    const el = box.current.querySelector("button"); if (el) el.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    // Tutup hanya kalau tombolnya benar-benar ikut bergeser (sisa guliran sebelum ketukan tidak dihitung).
    const awal = btn.current.getBoundingClientRect().top;
    const geser = () => { if (btn.current && Math.abs(btn.current.getBoundingClientRect().top - awal) > 24) tutup(false); };
    const ubah = () => tutup(false);
    window.addEventListener("scroll", geser, true); window.addEventListener("resize", ubah);
    return () => { window.removeEventListener("scroll", geser, true); window.removeEventListener("resize", ubah); };
  }, [open]);
  const tombol = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); tutup(true); return; }
    if (e.key === "Tab") { tutup(true); return; }
    const arah = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!arah) return;
    e.preventDefault();
    const list = [...box.current.querySelectorAll("button")], i = list.indexOf(document.activeElement);
    list[(i + arah + list.length) % list.length].focus();
  };
  return (
    <>
      <button ref={btn} type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} disabled={busy} onClick={() => (open ? tutup(false) : setOpen(true))} data-testid={tid}>{children}</button>
      {open && createPortal((
        <div className="adm-vars hd-vars">
          <div className="hd-scrim" onClick={() => tutup(false)} />
          <div ref={box} className="hd-menu" role="menu" aria-label={label} onKeyDown={tombol} style={pos ? { top: pos.top, left: pos.left } : { opacity: 0, top: 0, left: 0 }}>
            {items.map((it) => (
              <button key={it.key} type="button" role="menuitem" className={`hd-item${it.danger ? " hd-danger" : ""}`} onClick={() => { tutup(true); it.onClick(); }} data-testid={it.tid}>
                {it.icon}<span>{it.label}{it.note ? <small>{it.note}</small> : null}</span>
              </button>
            ))}
          </div>
        </div>
      ), document.body)}
    </>
  );
}

/* ── Dialog hapus ── */
export function HistHapus({ rec, jenis, onBatal, onHapus }) {
  const batal = useRef(null);
  useEffect(() => {
    if (batal.current) batal.current.focus();
    const esc = (e) => { if (e.key === "Escape") onBatal(); };
    window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc);
  }, []); // eslint-disable-line
  return createPortal((
    <div className="adm-vars hd-vars"><div className="adm-modal-bg" onClick={onBatal}>
      <div className="hd-dialog" role="alertdialog" aria-modal="true" aria-labelledby="hd-hapus-judul" aria-describedby="hd-hapus-isi" onClick={(e) => e.stopPropagation()} data-testid="dochist-hapus-dialog">
        <h3 id="hd-hapus-judul">Hapus dokumen ini dari histori?</h3>
        <dl id="hd-hapus-isi">
          <dt>Dokumen</dt><dd>{jenis}, {rec.no_dokumen || "tanpa nomor"}</dd>
          <dt>Nama</dt><dd>{rec.customer || "-"}</dd>
          {(rec.payments || []).length ? <><dt>Pembayaran</dt><dd className="hd-warn">{rec.payments.length} pembayaran tercatat di dokumen ini ikut keluar dari histori.</dd></> : null}
          <dt>Setelah dihapus</dt><dd>Pindah ke arsip, bisa dikembalikan lewat Unit Dobel, tab Arsip.</dd>
        </dl>
        <div className="hd-dialog-foot">
          <button ref={batal} type="button" className="hd-btn" onClick={onBatal} data-testid="dochist-hapus-batal">Batal</button>
          <button type="button" className="hd-btn hd-btn-danger" onClick={onHapus} data-testid="dochist-hapus-ya">Hapus dokumen</button>
        </div>
      </div>
    </div></div>
  ), document.body);
}

/* ── Satu baris dokumen ── kiri: identitas, tengah: waktu dan isi, kanan: aksi (children) */
export function HistRow({ kind, badge, no, dobel, nama, status, waktu, isi, children }) {
  return (
    <article className="hd-row" data-kind={kind} data-testid="dochist-row">
      <div className="hd-id">
        <h3 className="hd-nama">{nama || "Tanpa nama"}</h3>
        <div className="hd-line">
          <span className="hd-badge">{badge}</span>
          <span className="hd-no">{no || "Tanpa nomor"}</span>
          {dobel > 1 ? <span className="hd-dobel" title="Nomor ini tersimpan lebih dari sekali untuk pelanggan yang sama" data-testid="dochist-dobel"><AlertTriangle size={12} aria-hidden="true" />dobel ×{dobel}</span> : null}
        </div>
        {status ? <span className="hd-status" data-tone={status.tone} data-testid="dochist-paystatus">{status.teks}</span> : null}
      </div>
      <div className="hd-meta"><time>{waktu}</time><span>{isi}</span></div>
      <div className="hd-aksi">{children}</div>
    </article>
  );
}

/* Tombol utama + panah pilihan lain */
export function HistSplit({ onClick, items, children, tid, menuLabel, menuTid }) {
  return (
    <span className="hd-split">
      <button type="button" className="hd-btn" onClick={onClick} data-testid={tid}>{children}</button>
      <HistMenu label={menuLabel} items={items} className="hd-btn hd-btn-icon" tid={menuTid}><ChevronDown size={16} aria-hidden="true" /></HistMenu>
    </span>
  );
}
export const HistLain = ({ items, nama }) => <HistMenu label={`Aksi lain untuk ${nama}`} items={items} className="hd-btn hd-btn-icon hd-btn-quiet" tid="dochist-more"><MoreHorizontal size={18} aria-hidden="true" /></HistMenu>;

/* ── Navigasi halaman ── */
export function HistPager({ page, total, dari, sampai, jumlah, onPage }) {
  const dekat = [...new Set([1, page - 1, page, page + 1, total])].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  return (
    <nav className="hd-pager" aria-label="Halaman" data-testid="dochist-pager">
      <span className="hd-pager-info">{dari}–{sampai} dari {jumlah.toLocaleString("id-ID")}</span>
      <div className="hd-pager-nav">
        <button type="button" className="hd-btn hd-btn-icon" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Halaman sebelumnya" data-testid="dochist-prev"><ChevronLeft size={18} aria-hidden="true" /></button>
        {dekat.map((n, i) => (
          <span key={n} className="hd-pager-n">{i && n - dekat[i - 1] > 1 ? <i>…</i> : null}
            <button type="button" className="hd-btn hd-btn-icon" aria-current={n === page ? "page" : undefined} aria-label={`Halaman ${n}`} onClick={() => onPage(n)}>{n}</button></span>
        ))}
        <button type="button" className="hd-btn hd-btn-icon" disabled={page >= total} onClick={() => onPage(page + 1)} aria-label="Halaman berikutnya" data-testid="dochist-next"><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
    </nav>
  );
}

export const HistKosong = ({ judul, teks, children, alert }) => (
  <div className="hd-kosong" role={alert ? "alert" : "status"} data-testid="dochist-kosong"><h3>{judul}</h3><p>{teks}</p>{children}</div>
);
export const HistMemuat = () => (
  <div className="hd-list" role="status" aria-label="Memuat dokumen">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="hd-row hd-skel"><div><b /><i /></div><div><i /></div><div><i /></div></div>)}</div>
);
