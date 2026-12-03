// Admin panelda yuklangan mahsulot rasmini beradi: GET /api/rasm?id=N
// Rasm bazada data:image/... ko'rinishida saqlanadi. Manzilda «v» (yangilangan vaqti) bor,
// shuning uchun uzoq keshlash xavfsiz.

import { hasDb, getProduct } from '../lib/mahsulotlar.mjs';

const notFound = () => new Response('Topilmadi', { status: 404, headers: { 'Cache-Control': 'no-store' } });

export default async req => {
  const id = new URL(req.url).searchParams.get('id') || '';
  if (!hasDb() || !/^\d{1,12}$/.test(id)) return notFound();
  try {
    const p = await getProduct(id, 'rasm');
    const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(p?.rasm || '');
    if (!m) return notFound();
    return new Response(Buffer.from(m[2], 'base64'), {
      headers: {
        'Content-Type': m[1],
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    console.error('Rasmni olib bo‘lmadi', e);
    return new Response('Xato', { status: 502 });
  }
};

export const config = { path: '/api/rasm' };
