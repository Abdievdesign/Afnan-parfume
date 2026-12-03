// Admin panel: /admin — mahsulotlarni qo'shish, tahrirlash, narxini o'zgartirish, «Tugadi / Bor», o'chirish.
// Faqat Supabase sozlangan bo'lsa ishlaydi (SUPABASE_URL, SUPABASE_SECRET_KEY; jadval: supabase/mahsulotlar.sql).
//
// Xavfsizlik:
//  • Kirish — ADMIN_PAROL muhit o'zgaruvchisi (kamida 10 belgi), vaqt bo'yicha xavfsiz solishtiriladi.
//  • Sessiya — ADMIN_PAROL bilan HMAC-imzolangan cookie (HttpOnly, Secure, SameSite=Strict, 30 kun).
//    Parol o'zgartirilsa, barcha eski sessiyalar avtomatik bekor bo'ladi.
//  • Bitta IP'dan 15 daqiqada 5 tadan ko'p noto'g'ri parol — «Biroz kuting».
//  • Barcha o'zgartirishlar faqat POST, CSRF tokeni va Origin tekshiruvi bilan.
//  • Barcha matnlar HTML'ga esc() orqali chiqariladi; qat'iy Content-Security-Policy.

import { createHmac, createHash, timingSafeEqual, randomBytes } from 'node:crypto';
import {
  hasDb, listProducts, getProduct, insertProduct, updateProduct, deleteProduct,
  publicImage, isDataImage, RASM_MAX,
} from '../lib/mahsulotlar.mjs';

const COOKIE = 'afnan_admin';
const SESSION_DAYS = 30;
const MIN_PASS = 10;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const FAIL_MAX = 5;
const BODY_MAX = RASM_MAX + 20_000;
const LIM = { nomi: 120, kategoriya: 60, tavsif: 500, belgi: 30, narx: 100_000_000 };
const fails = new Map(); // IP → noto'g'ri urinishlar vaqtlari (har bir funksiya nusxasi uchun alohida)

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n || 0).toLocaleString('ru-RU').replace(/\s/g, ' ');
const clean = v => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim() : '');
const cleanMultiline = v => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim() : '');

const password = () => (process.env.ADMIN_PAROL || '').trim();
const hmac = (data) => createHmac('sha256', password()).update(data).digest('hex');

function safeEqual(a, b) {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y) && String(a).length === String(b).length;
}

// ---------- Sessiya va CSRF ----------
function readCookie(req) {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return '';
}

function makeSession() {
  const exp = Date.now() + SESSION_DAYS * 86400000;
  const nonce = randomBytes(9).toString('base64url');
  const body = `${exp}.${nonce}`;
  return `${body}.${hmac(`sess.${body}`)}`;
}

function validSession(value) {
  const m = /^(\d{10,16})\.([A-Za-z0-9_-]{12})\.([a-f0-9]{64})$/.exec(value || '');
  if (!m || Number(m[1]) < Date.now()) return false;
  return safeEqual(m[3], hmac(`sess.${m[1]}.${m[2]}`));
}

const csrfFor = session => hmac(`csrf.${session}`);

const sessionCookie = value =>
  `${COOKIE}=${value}; Path=/admin; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
const clearCookie = `${COOKIE}=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

// ---------- Noto'g'ri parol cheklovi ----------
function recentFails(ip) {
  const now = Date.now();
  const list = (fails.get(ip) || []).filter(t => now - t < FAIL_WINDOW_MS);
  if (list.length) fails.set(ip, list); else fails.delete(ip);
  return list;
}
const addFail = ip => fails.set(ip, [...recentFails(ip), Date.now()]);

// ---------- Javoblar ----------
function page(title, body, { status = 200, nonce, cookie } = {}) {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': [
      "default-src 'none'", "img-src 'self' data: blob:", "style-src 'unsafe-inline'",
      nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
      "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
    ].join('; '),
  });
  if (cookie) headers.append('Set-Cookie', cookie);
  return new Response(`<!doctype html>
<html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} — Afnan parfume</title>
<style>${CSS}</style></head><body>${body}</body></html>`, { status, headers });
}

function redirect(to, cookie) {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  if (cookie) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f4f1e6;color:#132F18;padding-bottom:40px}
a{color:#2f6b3a}
.top{position:sticky;top:0;z-index:5;background:#132F18;color:#E5DA80;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px}
.top b{font-size:1.05rem}
.wrap{max-width:760px;margin:0 auto;padding:16px}
h1{font-size:1.35rem;margin:6px 0 14px}
h2{font-size:1rem;text-transform:uppercase;letter-spacing:.08em;color:#5b6b5e;margin:22px 0 10px}
.box{background:#fff;border:1px solid #e2ddc9;border-radius:16px;padding:16px;margin-bottom:12px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid #132F18;background:#132F18;color:#E5DA80;border-radius:10px;padding:10px 14px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;min-height:42px}
.btn.light{background:#fff;color:#132F18}
.btn.warn{background:#fff;color:#a3261b;border-color:#e3b3ad}
.btn.leaf{background:#E5DA80;color:#132F18;border-color:#E5DA80}
.btn.sm{padding:6px 10px;min-height:36px;font-size:.9rem}
.btn.full{width:100%}
label{display:block;font-weight:600;font-size:.88rem;margin:12px 0 4px}
input[type=text],input[type=number],input[type=password],textarea{width:100%;font:inherit;padding:10px 12px;border:1px solid #cfc9b2;border-radius:10px;background:#fff;color:inherit}
textarea{min-height:80px;resize:vertical}
input:focus,textarea:focus{outline:2px solid #E5DA80;border-color:#132F18}
.hint{font-size:.8rem;color:#6b756d;margin-top:3px}
.msg{padding:10px 14px;border-radius:12px;margin-bottom:12px;font-weight:600}
.msg.ok{background:#e4f2e1;color:#1f5a2a}
.msg.err{background:#fbe5e2;color:#8d2017}
.item{display:grid;grid-template-columns:64px 1fr;gap:12px;align-items:start}
.item img,.noimg{width:64px;height:72px;object-fit:cover;border-radius:10px;border:1px solid #e2ddc9;background:#f4f1e6}
.item.sold img{filter:grayscale(1);opacity:.6}
.name{font-weight:700;font-size:1.02rem}
.meta{font-size:.82rem;color:#6b756d}
.tag{display:inline-block;font-size:.7rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:#132F18;color:#E5DA80;margin-left:4px;vertical-align:middle}
.tag.sold{background:#8a8f8b;color:#fff}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}
.row form{display:flex;gap:6px;align-items:center}
.price-in{width:130px!important}
.check{display:flex;gap:8px;align-items:center;font-weight:600;margin-top:14px}
.check input{width:20px;height:20px}
.preview{margin-top:8px;max-width:160px;border-radius:12px;border:1px solid #e2ddc9;display:block}
.center{max-width:380px;margin:12vh auto 0;padding:0 16px}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
`;

const header = (csrf) => `<div class="top"><b>Afnan parfume · Admin</b>
<form method="post" action="/admin"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="amal" value="chiqish">
<button class="btn leaf sm">Chiqish</button></form></div>`;

const OK_MSG = {
  kirdi: 'Xush kelibsiz!', saqlandi: 'Mahsulot saqlandi.', qoshildi: 'Yangi mahsulot qo‘shildi.',
  ochirildi: 'Mahsulot o‘chirildi.', narx: 'Narx yangilandi.', holat: 'Holat o‘zgartirildi.',
};
const ERR_MSG = {
  topilmadi: 'Mahsulot topilmadi (balki o‘chirilgan).', narx: 'Narx 1 dan 100 000 000 gacha butun son bo‘lsin.',
  baza: 'Bazaga ulanib bo‘lmadi. Birozdan so‘ng qayta urinib ko‘ring.',
};
function flash(url) {
  const ok = OK_MSG[url.searchParams.get('ok')];
  const err = ERR_MSG[url.searchParams.get('xato')];
  return (ok ? `<div class="msg ok">${esc(ok)}</div>` : '') + (err ? `<div class="msg err">${esc(err)}</div>` : '');
}

// ---------- Sahifalar ----------
function closedPage(reason) {
  return page('Admin yopiq', `<div class="center"><div class="box"><h1>Admin panel yopiq</h1><p>${esc(reason)}</p></div></div>`, { status: 503 });
}

function loginPage(error = '', status = 200) {
  return page('Kirish', `<div class="center"><div class="box">
<h1>Admin panelga kirish</h1>
${error ? `<div class="msg err">${esc(error)}</div>` : ''}
<form method="post" action="/admin">
<input type="hidden" name="amal" value="kirish">
<label for="p">Parol</label>
<input id="p" type="password" name="parol" autocomplete="current-password" required autofocus>
<div class="actions"><button class="btn full">Kirish</button></div>
</form></div></div>`, { status });
}

function listPage(rows, csrf, url, nonce) {
  const groups = new Map();
  for (const p of rows) {
    const k = p.kategoriya || 'Kategoriyasiz';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const hidden = (amal, id) => `<input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="amal" value="${amal}"><input type="hidden" name="id" value="${esc(id)}">`;
  const item = p => {
    const img = publicImage(p);
    return `<div class="box item${p.mavjud ? '' : ' sold'}" id="m${esc(p.id)}">
${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '<div class="noimg"></div>'}
<div>
  <div class="name">${esc(p.nomi)}${p.belgi ? `<span class="tag">${esc(p.belgi)}</span>` : ''}${p.mavjud ? '' : '<span class="tag sold">Tugadi</span>'}</div>
  <div class="meta">${fmt(p.narx)} so‘m · tartib ${esc(p.tartib)}</div>
  <div class="row">
    <form method="post" action="/admin">${hidden('narx', p.id)}
      <input class="price-in" type="number" name="narx" min="1" max="${LIM.narx}" step="1" value="${esc(p.narx)}" aria-label="Narx (so‘m)" required>
      <button class="btn sm">Narxni saqlash</button></form>
  </div>
  <div class="row">
    <form method="post" action="/admin">${hidden('holat', p.id)}<input type="hidden" name="mavjud" value="${p.mavjud ? '0' : '1'}">
      <button class="btn sm light">${p.mavjud ? 'Tugadi deb belgilash' : 'Bor deb belgilash'}</button></form>
    <a class="btn sm light" href="/admin?tahrir=${esc(p.id)}">Tahrirlash</a>
    <form method="post" action="/admin" class="del" data-nomi="${esc(p.nomi)}">${hidden('ochir', p.id)}
      <button class="btn sm warn">O‘chirish</button></form>
  </div>
</div></div>`;
  };
  const body = [...groups].map(([k, list]) => `<h2>${esc(k)}</h2>${list.map(item).join('')}`).join('');
  return page('Mahsulotlar', `${header(csrf)}<div class="wrap">
${flash(url)}
<div class="actions" style="margin:0 0 6px"><a class="btn" href="/admin?yangi">+ Yangi mahsulot</a><a class="btn light" href="/" target="_blank" rel="noopener">Saytni ochish</a></div>
<p class="hint">O‘zgarishlar saytda 1 daqiqa ichida ko‘rinadi.</p>
${rows.length ? body : '<div class="box" style="margin-top:14px">Hozircha mahsulot yo‘q. «Yangi mahsulot» tugmasini bosing.</div>'}
</div>
<script nonce="${nonce}">
document.querySelectorAll('form.del').forEach(f=>f.addEventListener('submit',e=>{
  if(!confirm('«'+f.dataset.nomi+'» o‘chirilsinmi? Buni qaytarib bo‘lmaydi.')) e.preventDefault();
}));
</script>`, { nonce });
}

function formPage({ p = {}, isNew, csrf, error = '', categories = [], nonce, status = 200 }) {
  const v = k => esc(p[k] ?? '');
  const img = !isNew && p.id ? publicImage(p) : '';
  return page(isNew ? 'Yangi mahsulot' : 'Tahrirlash', `${header(csrf)}<div class="wrap">
<p><a href="/admin${p.id ? `#m${esc(p.id)}` : ''}">← Ro‘yxatga qaytish</a></p>
<h1>${isNew ? 'Yangi mahsulot' : `Tahrirlash: ${esc(p.nomi)}`}</h1>
${error ? `<div class="msg err">${esc(error)}</div>` : ''}
<form class="box" method="post" action="/admin" id="pform">
<input type="hidden" name="csrf" value="${esc(csrf)}">
<input type="hidden" name="amal" value="saqlash">
${isNew ? '' : `<input type="hidden" name="id" value="${v('id')}">`}
<input type="hidden" name="rasm" id="rasm" value="">
<label for="f-nomi">Nomi</label>
<input id="f-nomi" type="text" name="nomi" maxlength="${LIM.nomi}" required value="${v('nomi')}">
<label for="f-kat">Kategoriya</label>
<input id="f-kat" type="text" name="kategoriya" maxlength="${LIM.kategoriya}" list="kats" value="${v('kategoriya')}" placeholder="Masalan: Shampun · 400 ml">
<datalist id="kats">${categories.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
<label for="f-tavsif">Tavsif</label>
<textarea id="f-tavsif" name="tavsif" maxlength="${LIM.tavsif}">${v('tavsif')}</textarea>
<label for="f-narx">Narx (so‘m)</label>
<input id="f-narx" type="number" name="narx" min="1" max="${LIM.narx}" step="1" required value="${v('narx')}">
<label for="f-belgi">Belgi (ixtiyoriy)</label>
<input id="f-belgi" type="text" name="belgi" maxlength="${LIM.belgi}" value="${v('belgi')}" placeholder="Masalan: Ommabop, Yangi, 1000 ml">
<label for="f-tartib">Tartib raqami</label>
<input id="f-tartib" type="number" name="tartib" step="1" min="-100000" max="100000" value="${esc(p.tartib ?? 0)}">
<div class="hint">Kichik raqamli mahsulot saytda oldinroq chiqadi.</div>
<label class="check"><input type="checkbox" name="mavjud" value="1"${p.mavjud === false ? '' : ' checked'}> Sotuvda bor</label>
<label for="f-file">Rasm${isNew ? '' : ' (o‘zgartirish uchun yangisini tanlang)'}</label>
<input id="f-file" type="file" accept="image/*">
<div class="hint">Rasm avtomatik kichraytiriladi. Saytda 9:10 nisbatda ko‘rsatiladi.</div>
<img id="prev" class="preview" alt=""${img ? ` src="${esc(img)}"` : ' hidden'}>
<div class="actions"><button class="btn" id="save">${isNew ? 'Qo‘shish' : 'Saqlash'}</button>
<a class="btn light" href="/admin">Bekor qilish</a></div>
</form></div>
<script nonce="${nonce}">
(function(){
  const file=document.getElementById('f-file'), out=document.getElementById('rasm'), prev=document.getElementById('prev'), save=document.getElementById('save');
  file.addEventListener('change',()=>{
    const f=file.files[0]; if(!f) return;
    save.disabled=true; save.textContent='Rasm tayyorlanmoqda…';
    const img=new Image(), u=URL.createObjectURL(f);
    img.onload=()=>{
      const max=900, k=Math.min(1, max/img.width, (max*10/9)/img.height);
      const c=document.createElement('canvas'); c.width=Math.round(img.width*k); c.height=Math.round(img.height*k);
      const x=c.getContext('2d'); x.fillStyle='#fff'; x.fillRect(0,0,c.width,c.height); x.drawImage(img,0,0,c.width,c.height);
      let d=c.toDataURL('image/webp',0.82); if(!d.startsWith('data:image/webp')) d=c.toDataURL('image/jpeg',0.85);
      URL.revokeObjectURL(u);
      if(d.length>${RASM_MAX}){ alert('Rasm juda katta. Boshqa rasm tanlang.'); file.value=''; }
      else { out.value=d; prev.src=d; prev.hidden=false; }
      save.disabled=false; save.textContent=${JSON.stringify(isNew ? 'Qo‘shish' : 'Saqlash')};
    };
    img.onerror=()=>{ alert('Rasmni o‘qib bo‘lmadi. Boshqa fayl tanlang.'); file.value=''; save.disabled=false; save.textContent=${JSON.stringify(isNew ? 'Qo‘shish' : 'Saqlash')}; };
    img.src=u;
  });
})();
</script>`, { nonce, status });
}

// ---------- Ma'lumotni tekshirish ----------
const toInt = v => (/^-?\d{1,10}$/.test(String(v ?? '').trim()) ? Number(String(v).trim()) : NaN);
const validPrice = n => Number.isInteger(n) && n >= 1 && n <= LIM.narx;
const validId = v => /^\d{1,12}$/.test(String(v || ''));

function productFromForm(f, isNew) {
  const row = {
    nomi: clean(f.get('nomi')),
    kategoriya: clean(f.get('kategoriya')),
    tavsif: cleanMultiline(f.get('tavsif')),
    narx: toInt(f.get('narx')),
    belgi: clean(f.get('belgi')) || null,
    tartib: toInt(f.get('tartib') || '0'),
    mavjud: f.get('mavjud') === '1',
  };
  const rasm = f.get('rasm') || '';
  let error = '';
  if (row.nomi.length < 2 || row.nomi.length > LIM.nomi) error = `Nomi 2–${LIM.nomi} belgi bo‘lsin.`;
  else if (row.kategoriya.length > LIM.kategoriya) error = `Kategoriya ${LIM.kategoriya} belgidan oshmasin.`;
  else if (row.tavsif.length > LIM.tavsif) error = `Tavsif ${LIM.tavsif} belgidan oshmasin.`;
  else if (!validPrice(row.narx)) error = ERR_MSG.narx;
  else if ((row.belgi || '').length > LIM.belgi) error = `Belgi ${LIM.belgi} belgidan oshmasin.`;
  else if (!Number.isInteger(row.tartib) || Math.abs(row.tartib) > 100000) error = 'Tartib raqami butun son bo‘lsin.';
  else if (rasm && !isDataImage(rasm)) error = 'Rasm formati noto‘g‘ri yoki juda katta.';
  else if (isNew && !rasm) error = 'Mahsulot rasmini tanlang.';
  if (rasm && !error) row.rasm = rasm;
  return { row, error };
}

// ---------- Asosiy ishlovchi ----------
export default async (req, context) => {
  const url = new URL(req.url);
  if (!hasDb()) return closedPage('Supabase sozlanmagan: Netlify’da SUPABASE_URL va SUPABASE_SECRET_KEY muhit o‘zgaruvchilarini qo‘shing.');
  const pass = password();
  if (!pass) return closedPage('ADMIN_PAROL muhit o‘zgaruvchisi qo‘shilmagan. Netlify → Site configuration → Environment variables bo‘limida qo‘shing va saytni qayta deploy qiling.');
  if (pass.length < MIN_PASS) return closedPage(`ADMIN_PAROL juda qisqa — kamida ${MIN_PASS} belgi bo‘lishi kerak. Uzunroq parol qo‘yib, saytni qayta deploy qiling.`);

  const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
  const session = readCookie(req);
  const loggedIn = validSession(session);

  if (req.method === 'GET' || req.method === 'HEAD') {
    if (!loggedIn) return loginPage();
    const csrf = csrfFor(session);
    const nonce = randomBytes(16).toString('base64');
    try {
      if (url.searchParams.has('yangi')) {
        const rows = await listProducts('kategoriya');
        return formPage({ isNew: true, csrf, nonce, categories: [...new Set(rows.map(r => r.kategoriya).filter(Boolean))] });
      }
      const tid = url.searchParams.get('tahrir');
      if (tid !== null) {
        if (!validId(tid)) return redirect('/admin?xato=topilmadi');
        const [p, rows] = await Promise.all([getProduct(tid), listProducts('kategoriya')]);
        if (!p) return redirect('/admin?xato=topilmadi');
        return formPage({ p, isNew: false, csrf, nonce, categories: [...new Set(rows.map(r => r.kategoriya).filter(Boolean))] });
      }
      return listPage(await listProducts(), csrf, url, nonce);
    } catch (e) {
      console.error('Admin: bazadan o‘qishda xato', e);
      const hint = e.status === 404 ? ' «mahsulotlar» jadvali topilmadi — supabase/mahsulotlar.sql faylini Supabase SQL Editor’da ishga tushiring.' : '';
      return page('Xato', `${header(csrf)}<div class="wrap"><div class="msg err">${esc(ERR_MSG.baza + hint)}</div></div>`, { status: 502 });
    }
  }

  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, POST' } });

  // Boshqa saytdan yuborilgan formalarni rad etish
  const origin = req.headers.get('origin');
  if (origin && origin !== 'null') {
    let host = '';
    try { host = new URL(origin).host; } catch {}
    if (host !== url.host) return new Response('Forbidden', { status: 403 });
  }
  if (Number(req.headers.get('content-length') || 0) > BODY_MAX) return new Response('Juda katta so‘rov', { status: 413 });
  const raw = await req.text();
  if (raw.length > BODY_MAX) return new Response('Juda katta so‘rov', { status: 413 });
  const f = new URLSearchParams(raw);
  const amal = f.get('amal');

  if (amal === 'kirish') {
    if (recentFails(ip).length >= FAIL_MAX) return loginPage('Biroz kuting: noto‘g‘ri parol ko‘p marta kiritildi. 15 daqiqadan so‘ng qayta urinib ko‘ring.', 429);
    if (!safeEqual(f.get('parol') || '', pass)) {
      addFail(ip);
      return loginPage('Parol noto‘g‘ri.', 401);
    }
    fails.delete(ip);
    return redirect('/admin?ok=kirdi', sessionCookie(makeSession()));
  }

  if (!loggedIn) return loginPage('Sessiya tugagan. Qaytadan kiring.', 401);
  if (!safeEqual(f.get('csrf') || '', csrfFor(session)))
    return page('Rad etildi', `<div class="center"><div class="box"><h1>So‘rov rad etildi</h1><p>Xavfsizlik tokeni mos kelmadi. <a href="/admin">Sahifani yangilang</a> va qayta urinib ko‘ring.</p></div></div>`, { status: 403 });

  if (amal === 'chiqish') return redirect('/admin', clearCookie);

  const id = f.get('id');
  const back = (q, anchor) => redirect(`/admin?${q}${anchor ? `#m${anchor}` : ''}`);
  try {
    if (amal === 'narx') {
      if (!validId(id)) return back('xato=topilmadi');
      const narx = toInt(f.get('narx'));
      if (!validPrice(narx)) return back('xato=narx', id);
      await updateProduct(id, { narx });
      return back('ok=narx', id);
    }
    if (amal === 'holat') {
      if (!validId(id)) return back('xato=topilmadi');
      await updateProduct(id, { mavjud: f.get('mavjud') === '1' });
      return back('ok=holat', id);
    }
    if (amal === 'ochir') {
      if (!validId(id)) return back('xato=topilmadi');
      await deleteProduct(id);
      return back('ok=ochirildi');
    }
    if (amal === 'saqlash') {
      const isNew = !id;
      if (!isNew && !validId(id)) return back('xato=topilmadi');
      const { row, error } = productFromForm(f, isNew);
      const again = async msg => {
        const rows = await listProducts('kategoriya').catch(() => []);
        const keep = isNew ? row : { ...(await getProduct(id).catch(() => null) || {}), ...row, id };
        return formPage({ p: keep, isNew, csrf: csrfFor(session), error: msg, nonce: randomBytes(16).toString('base64'),
          categories: [...new Set(rows.map(r => r.kategoriya).filter(Boolean))], status: 400 });
      };
      if (error) return again(error);
      try {
        if (isNew) await insertProduct(row);
        else await updateProduct(id, row);
      } catch (e) {
        if (e.status === 409) return again('Bu nomdagi mahsulot allaqachon bor. Boshqa nom yozing.');
        throw e;
      }
      return isNew ? back('ok=qoshildi') : back('ok=saqlandi', id);
    }
  } catch (e) {
    console.error('Admin: bazaga yozishda xato', e);
    return back('xato=baza', validId(id) ? id : '');
  }
  return back('');
};

export const config = { path: ['/admin', '/admin/'] };
