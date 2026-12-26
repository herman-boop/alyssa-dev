import { useState } from "react";

// BASTK per leg: BASTK itu SATU dokumen per trip (checklist + TTD penyerah asal + TTD penerima tujuan), jadi leg tujuan
// cukup "menarik" (menampilkan) BASTK yang sudah ditandatangani di asal — tidak ada salinan data.
export default function Trip360LegBastk({ legIdx, legsCount, detail, bastk, tripId, apiBase }) {
  const [open, setOpen] = useState(false);
  const isAsal = legIdx === 0;
  const isTujuan = legIdx === legsCount - 1;
  if (!isAsal && !isTujuan) return null;
  const sigs = detail?.signatures || {};
  const marks = Array.isArray(detail?.damage_marks) ? detail.damage_marks : [];
  const mAsal = marks.filter((m) => m.fase !== "tujuan");
  const mBaru = marks.filter((m) => m.fase === "tujuan");
  const kodeRingkas = (arr) => { const c = {}; arr.forEach((m) => { c[m.code] = (c[m.code] || 0) + 1; }); return Object.entries(c).map(([k, n]) => `${k}×${n}`).join(" · ") || "tanpa kerusakan"; };
  const fmtTs = (t) => (t ? new Date(t).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
  const asalTTD = !!sigs.penyerah;
  const akhirTTD = !!sigs.customer;
  const digital = (bastk || []).find((b) => b.source === "digital");
  const buka = () => window.open(`/bastk/${encodeURIComponent(tripId)}`, "_blank", "noopener");
  const pdfUrl = `${apiBase || ""}/trips/${encodeURIComponent(tripId)}/bastk/pdf`;
  const gaTarik = isTujuan && legsCount > 1;
  return (
    <div className="t360-bastk" data-testid={`leg-bastk-${legIdx}`}>
      <div className="t360-bastk-hd">
        <span className="t360-bastk-ttl">📋 {isAsal && legsCount > 1 ? "BASTK Awal (asal)" : isTujuan && legsCount > 1 ? "BASTK dari asal → serah terima akhir" : "BASTK"}</span>
        {isAsal ? (
          <span className={`t360-chip ${asalTTD ? "ok" : "wait"}`}>{asalTTD ? "✓ TTD asal" : "Belum diisi"}</span>
        ) : (
          <span className={`t360-chip ${akhirTTD ? "ok" : asalTTD ? "info" : "wait"}`}>{akhirTTD ? "✓ Diterima" : asalTTD ? "Menunggu penerima" : "BASTK asal belum ada"}</span>
        )}
      </div>
      {isAsal && (
        <div className="t360-bastk-sub">{asalTTD ? `Checklist awal: ${kodeRingkas(mAsal)}${sigs.ts_penyerah ? ` · TTD ${fmtTs(sigs.ts_penyerah)}` : ""}` : "Driver asal belum menyimpan checklist awal dan TTD penyerah."}</div>
      )}
      {gaTarik && (
        <>
          <button className="adm-btn adm-btn-sm adm-btn-blue" onClick={() => setOpen((v) => !v)} data-testid={`leg-bastk-tarik-${legIdx}`}>
            {open ? "▾ Sembunyikan BASTK asal" : "⬇ Tarik BASTK dari asal"}
          </button>
          {open && (
            <div className="t360-bastk-box" data-testid={`leg-bastk-box-${legIdx}`}>
              {asalTTD ? (
                <>
                  <div>✓ <b>TTD penyerah (asal)</b>{sigs.ts_penyerah ? ` · ${fmtTs(sigs.ts_penyerah)}` : ""}</div>
                  <div>🔎 <b>Kondisi awal:</b> {kodeRingkas(mAsal)}</div>
                  {mBaru.length > 0 && <div>⚠️ <b>Kerusakan baru saat tiba:</b> {kodeRingkas(mBaru)}</div>}
                  <div>{akhirTTD ? `✓ Penerima sudah TTD${sigs.ts_customer ? ` · ${fmtTs(sigs.ts_customer)}` : ""}` : "⏳ Penerima di tujuan belum TTD"}</div>
                </>
              ) : (
                <div>BASTK dari asal belum ada. Minta driver asal mengisi checklist awal dan TTD penyerah di tab tugasnya.</div>
              )}
              <div className="t360-bastk-act">
                <button className="adm-btn adm-btn-sm" onClick={buka} data-testid={`leg-bastk-buka-${legIdx}`}>Buka BASTK</button>
                {digital && <a className="adm-btn adm-btn-sm" href={digital.url} target="_blank" rel="noreferrer">PDF serah terima digital</a>}
                <a className="adm-btn adm-btn-sm adm-btn-blue" href={pdfUrl} target="_blank" rel="noreferrer" data-testid={`leg-bastk-cetak-${legIdx}`}>🖨 Cetak BASTK (TTD asal sudah ada)</a>
              </div>
              <div className="t360-bastk-sub">Driver tujuan tidak bisa pakai link? Cetak BASTK ini, bawa ke lokasi, minta penerima tanda tangan di kertas, lalu foto atau scan lewat tab Dokumen driver.</div>
            </div>
          )}
        </>
      )}
      {!gaTarik && isAsal && (
        <div className="t360-bastk-act"><button className="adm-btn adm-btn-sm" onClick={buka} data-testid={`leg-bastk-buka-${legIdx}`}>Buka BASTK</button></div>
      )}
    </div>
  );
}
