// Sayt katalogi: GET /api/mahsulotlar — «mahsulotlar» jadvalini JSON qilib beradi.
// Supabase sozlanmagan bo'lsa 404 — sayt index.html ichidagi yozilgan ro'yxatni ko'rsatadi.
// Qisqa kesh (60 soniya): admin panelda o'zgartirilgan narx saytda ko'pi bilan 1 daqiqada ko'rinadi.

import { hasDb, listProducts, publicImage } from '../lib/mahsulotlar.mjs';

const json = (status, data, cache) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cache ? 'public, max-age=60' : 'no-store',
  },
});

export default async req => {
  if (req.method !== 'GET') return json(405, { ok: false });
  if (!hasDb()) return json(404, { ok: false, error: 'Katalog bazasi sozlanmagan.' });
  try {
    const rows = await listProducts();
    const mahsulotlar = rows.map(p => ({
      id: p.id, nomi: p.nomi, kategoriya: p.kategoriya, tavsif: p.tavsif,
      narx: p.narx, belgi: p.belgi || '', rasm: publicImage(p), mavjud: p.mavjud,
    }));
    return json(200, { ok: true, mahsulotlar }, true);
  } catch (e) {
    console.error('Katalogni olib bo‘lmadi', e);
    return json(502, { ok: false, error: 'Katalogni olib bo‘lmadi.' });
  }
};

export const config = { path: '/api/mahsulotlar' };
