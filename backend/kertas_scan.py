"""Cari 4 sudut selembar kertas dokumen di sebuah foto (AI vision) untuk potong otomatis di Scan Dokumen.

Murni fungsi: prompt, pemanggilan API (post bisa disuntik utk tes), dan validasi hasil. Tidak menyentuh database dan tidak
menyimpan foto. Frontend mengirim salinan foto yang sudah diperkecil (sisi panjang <= 1024 px), lalu memakai 4 sudut
yang kembali untuk meluruskan foto ASLI beresolusi penuh (homografi). Bila AI gagal atau hasilnya tak masuk akal, frontend
jatuh ke deteksi lokal."""
import base64
import json

PROMPT = (
    "Foto ini memuat selembar kertas dokumen putih (biasanya A4 atau F4) yang difoto di atas meja, lantai, atau permukaan lain. "
    "Tugasmu: tentukan posisi EMPAT SUDUT lembar kertas itu. Balas HANYA dengan JSON valid, tanpa penjelasan, bentuk:\n"
    '{"kertas_ada":true,"top_left":[0.0,0.0],"top_right":[1.0,0.0],"bottom_right":[1.0,1.0],"bottom_left":[0.0,1.0]}\n'
    "Aturan:\n"
    "- Koordinat [x,y] berupa pecahan 0.0 sampai 1.0 terhadap LEBAR dan TINGGI foto (x ke kanan, y ke bawah), 3 sampai 4 angka desimal.\n"
    "- top_left = sudut kertas yang paling dekat ke pojok kiri-atas FOTO, top_right = dekat pojok kanan-atas foto, "
    "bottom_right = dekat pojok kanan-bawah foto, bottom_left = dekat pojok kiri-bawah foto. Urutan berdasarkan posisi di foto, bukan arah tulisan.\n"
    "- Titik harus tepat di tepi luar kertas putihnya. Abaikan meja kayu cokelat, lantai, kain, dan latar lain: jangan masukkan ke dalam kertas.\n"
    "- Bila satu sudut kertas terlipat, pakai sudut kertas yang sebenarnya, yaitu titik temu perpanjangan dua tepi lurus kertas, "
    "bukan ujung lipatannya.\n"
    "- Abaikan teks cap tanggal/lokasi GPS berwarna putih di pojok foto, stempel, dan tulisan lain: itu bukan tepi kertas.\n"
    "- Bila kertas terpotong bingkai foto, letakkan sudutnya di tepi foto (nilai 0.0 atau 1.0).\n"
    "- Bila tidak ada kertas dokumen di foto, balas {\"kertas_ada\":false}.\n"
    "- JANGAN menebak jauh dari yang terlihat; lebih baik pas di tepi kertas daripada longgar."
)

ALLOWED_MEDIA = {"image/jpeg", "image/png", "image/webp"}
MAX_BYTES = 4 * 1024 * 1024
KUNCI = ("top_left", "top_right", "bottom_right", "bottom_left")


def call_ai(data: bytes, media_type: str, key: str, model: str, post) -> dict:
    """Panggil API Anthropic (vision). `post` = requests.post (disuntik supaya bisa dites).
    Mengembalikan dict mentah dari AI; melempar ValueError(pesan) bila gagal."""
    b64 = base64.b64encode(data).decode()
    try:
        r = post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
            json={"model": model, "max_tokens": 400,
                  "messages": [{"role": "user", "content": [
                      {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": b64}},
                      {"type": "text", "text": PROMPT}]}]},
            timeout=45,
        )
    except Exception as e:  # jaringan
        raise ValueError(f"Gagal menghubungi layanan AI: {e}")
    if r.status_code != 200:
        raise ValueError(f"Layanan AI menolak permintaan (kode {r.status_code}). Cek ANTHROPIC_API_KEY / model.")
    txt = "".join(c.get("text", "") for c in (r.json().get("content") or []) if c.get("type") == "text").strip()
    a, b = txt.find("{"), txt.rfind("}")
    try:
        return json.loads(txt[a:b + 1])
    except Exception:
        raise ValueError("Jawaban AI tidak terbaca.")


def sudut_kertas(raw, luas_min: float = 0.30):
    """Validasi hasil AI -> [[x,y]x4] urut kiri-atas, kanan-atas, kanan-bawah, kiri-bawah (pecahan 0..1), atau None bila tak masuk akal.
    Dicek: kunci lengkap, angka dalam jangkauan foto, bentuk cembung (tidak menyilang), posisi sudut sesuai namanya, luas minimal 30% foto.
    Rasio sisi (A4 1,41 / F4 1,5) dicek di frontend dalam piksel karena pecahan tergantung rasio foto."""
    if not isinstance(raw, dict) or raw.get("kertas_ada") is False:
        return None
    try:
        pts = [(float(raw[k][0]), float(raw[k][1])) for k in KUNCI]
    except Exception:
        return None
    if any(not (-0.03 <= v <= 1.03) for p in pts for v in p):
        return None                                           # di luar foto (mis. AI memberi piksel, bukan pecahan)
    pts = [(min(1.0, max(0.0, x)), min(1.0, max(0.0, y))) for x, y in pts]
    cross = []
    for i in range(4):
        (x0, y0), (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]
        cross.append((x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1))
    if not (all(c > 0 for c in cross) or all(c < 0 for c in cross)):
        return None
    (tlx, tly), (trx, try_), (brx, bry), (blx, bly) = pts
    if not (tlx < trx and blx < brx and tly < bly and try_ < bry):
        return None                                           # kiri/kanan atau atas/bawah tertukar
    area = abs(sum(pts[i][0] * pts[(i + 1) % 4][1] - pts[(i + 1) % 4][0] * pts[i][1] for i in range(4))) / 2
    if area < luas_min:
        return None
    return [[round(x, 4), round(y, 4)] for x, y in pts]
