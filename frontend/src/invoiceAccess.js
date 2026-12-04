/* Gerbang password cetak invoice (milik pemilik).
   - ensureInvoiceAccess(): kalau backend menandai password sudah diset, minta password (dialog) lalu simpan token 30 menit di memori.
     Belum diset -> langsung lolos (perilaku lama). Dibatalkan / salah -> melempar Error (pemanggil tidak boleh lanjut menyimpan invoice).
   - Interceptor axios menambahkan header X-Invoice-Token ke simpan arsip invoice & penandaan "Sudah Diinvoice". */
import axios from "axios";

const API = (process.env.REACT_APP_BACKEND_URL || "") + "/api";
let token = "";
let tokenExp = 0;

const tokenValid = () => !!token && Date.now() < tokenExp;

axios.interceptors.request.use((cfg) => {
  try {
    const u = String(cfg.url || "");
    if (tokenValid() && (/\/admin\/doc-history$/.test(u) || /\/units\/mark-invoiced$/.test(u))) {
      cfg.headers = cfg.headers || {};
      cfg.headers["X-Invoice-Token"] = token;
    }
  } catch { /* abaikan */ }
  return cfg;
});

export function resetInvoiceToken() { token = ""; tokenExp = 0; }

let authHeaders = {};
/* Dipanggil AdminDashboard: header autentikasi admin (PIN) dipakai untuk memanggil endpoint password. */
export function setInvoiceAuthHeaders(h) { authHeaders = h || {}; }
const adminHeaders = () => authHeaders;

function dialog(headersFn) {
  return new Promise((resolve, reject) => {
    const ov = document.createElement("div");
    ov.setAttribute("data-testid", "inv-pw-overlay");
    ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,.72);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,system-ui,sans-serif";
    ov.innerHTML = `
      <form style="background:#0f172a;color:#e6edf3;border:1px solid #334155;border-radius:14px;padding:18px;width:100%;max-width:340px;box-shadow:0 20px 60px rgba(0,0,0,.5)">
        <div style="font-size:15px;font-weight:800;margin-bottom:4px">🔒 Password cetak invoice</div>
        <div style="font-size:12px;color:#94a3b8;margin-bottom:12px;line-height:1.4">Mencetak / menyimpan invoice hanya boleh dengan password pemilik.</div>
        <input type="password" autocomplete="off" data-testid="inv-pw-input" placeholder="Password" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:9px;border:1px solid #334155;background:#020617;color:#e6edf3;font-size:15px" />
        <div data-testid="inv-pw-err" style="min-height:18px;font-size:12px;color:#f87171;margin-top:6px"></div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button type="button" data-act="batal" style="flex:1;padding:11px;border-radius:9px;border:1px solid #334155;background:transparent;color:#cbd5e1;font-weight:700;cursor:pointer">Batal</button>
          <button type="submit" data-testid="inv-pw-ok" style="flex:1;padding:11px;border-radius:9px;border:0;background:#2563eb;color:#fff;font-weight:800;cursor:pointer">Lanjut</button>
        </div>
      </form>`;
    document.body.appendChild(ov);
    const form = ov.querySelector("form"), inp = ov.querySelector("input"), err = ov.querySelector("[data-testid=inv-pw-err]"), ok = ov.querySelector("[type=submit]");
    const tutup = () => { try { document.body.removeChild(ov); } catch { /* sudah dilepas */ } };
    ov.querySelector("[data-act=batal]").onclick = () => { tutup(); const e = new Error("Cetak invoice dibatalkan (password tidak dimasukkan)."); e.pwBatal = true; reject(e); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!inp.value) { err.textContent = "Isi password dulu."; return; }
      ok.disabled = true; err.textContent = "";
      try {
        const r = await axios.post(`${API}/admin/invoice-pw/verify`, { password: inp.value }, { headers: headersFn() });
        token = r.data.token; tokenExp = Date.now() + ((r.data.berlaku_menit || 30) - 1) * 60000;
        tutup(); resolve(true);
      } catch (ex) {
        err.textContent = (ex && ex.response && ex.response.data && ex.response.data.detail) || "Gagal memeriksa password.";
        inp.value = ""; ok.disabled = false; inp.focus();
      }
    };
    setTimeout(() => inp.focus(), 50);
  });
}

export async function ensureInvoiceAccess(headersFn = adminHeaders) {
  if (tokenValid()) return true;
  let set = false;
  try {
    const r = await axios.get(`${API}/admin/invoice-pw/status`, { headers: headersFn() });
    set = !!(r.data && r.data.set);
  } catch { set = false; }      // status tak terbaca: jangan mengunci pemilik; server tetap menolak arsip tanpa token bila password diset
  if (!set) return true;
  return dialog(headersFn);
}
