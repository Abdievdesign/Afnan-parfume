// «mahsulotlar» jadvali bilan ishlash (Supabase REST / PostgREST orqali).
// Jadvalni yaratish: supabase/mahsulotlar.sql. Kalitlar faqat muhit o'zgaruvchilaridan:
//   SUPABASE_URL, SUPABASE_SECRET_KEY
// Qiymatlar SQL matniga qo'shilmaydi: filtrlar URL parametrlari (encodeURIComponent), ma'lumot esa
// JSON tanasi orqali yuboriladi — PostgREST ularni parametr sifatida bog'laydi.

export const TABLE = 'mahsulotlar';
// «rasm» ustuni og'ir bo'lishi mumkin (data:image/...), shuning uchun ro'yxatlarda uning o'rniga
// avtomatik «rasm_yuklangan» va «rasm_yol» ustunlari olinadi.
export const COLS = 'id,nomi,kategoriya,tavsif,narx,belgi,rasm_yol,rasm_yuklangan,mavjud,tartib,yangilangan';

// Muhit o'zgaruvchilaridagi tez-tez uchraydigan xatolarni tuzatadi:
// bo'sh joy, qo'shtirnoq, oxiridagi "/" yoki "/rest/v1".
export function supabaseConfig() {
  const strip = v => (v || '').trim().replace(/^["']|["']$/g, '').trim();
  const url = strip(process.env.SUPABASE_URL).replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const key = strip(process.env.SUPABASE_SECRET_KEY);
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  // Eski JWT kalitlar Authorization sarlavhasini ham talab qiladi; yangi sb_secret_ kalitlar — yo'q.
  if (key && !key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;
  return { url, key, headers, ok: !!(url && key) };
}

export const hasDb = () => supabaseConfig().ok;

// PostgREST'ga so'rov. Xato bo'lsa Error tashlaydi.
export async function sb(path, { method = 'GET', body, prefer, timeout = 6000 } = {}) {
  const { url, headers, ok } = supabaseConfig();
  if (!ok) throw new Error('SUPABASE_URL yoki SUPABASE_SECRET_KEY sozlanmagan');
  const h = { ...headers };
  if (prefer) h.Prefer = prefer;
  const r = await fetch(`${url}/rest/v1/${path}`, {
    method, headers: h, body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`Supabase ${r.status}: ${text.slice(0, 300)}`), { status: r.status, body: text });
  return text ? JSON.parse(text) : null;
}

const eq = v => `eq.${encodeURIComponent(v)}`;

export const listProducts = (cols = COLS) =>
  sb(`${TABLE}?select=${cols}&order=tartib.asc,id.asc`);

export const getProduct = async (id, cols = COLS) =>
  (await sb(`${TABLE}?select=${cols}&id=${eq(id)}&limit=1`))[0] || null;

export const insertProduct = row =>
  sb(TABLE, { method: 'POST', body: { ...row, yangilangan: new Date().toISOString() }, prefer: 'return=minimal' });

export const updateProduct = (id, patch) =>
  sb(`${TABLE}?id=${eq(id)}`, { method: 'PATCH', body: { ...patch, yangilangan: new Date().toISOString() }, prefer: 'return=minimal' });

export const deleteProduct = id =>
  sb(`${TABLE}?id=${eq(id)}`, { method: 'DELETE', prefer: 'return=minimal' });

// Saytga beriladigan rasm manzili: admin yuklagan rasm (data:...) /api/rasm orqali alohida beriladi,
// shunda katalog JSON'i yengil qoladi; «v» — yangilanganda brauzer keshini yangilash uchun.
export function publicImage(p) {
  if (p.rasm_yuklangan) return `/api/rasm?id=${p.id}&v=${Date.parse(p.yangilangan) || 0}`;
  return p.rasm_yol || '';
}

// Admin yuklagan rasm: faqat webp/jpeg/png, base64, ~1 MB gacha.
export const RASM_MAX = 1_400_000;
export const isDataImage = v =>
  typeof v === 'string' && v.length <= RASM_MAX && /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(v);
