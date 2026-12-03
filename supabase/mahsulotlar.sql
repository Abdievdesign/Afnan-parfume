-- «mahsulotlar» jadvali — sayt katalogi va /admin panel shu jadvaldan ishlaydi.
-- Supabase → SQL Editor'da bir marta ishga tushiring. Qayta ishga tushirish xavfsiz:
-- jadval bor bo'lsa qayta yaratilmaydi, boshlang'ich mahsulotlar faqat jadval bo'sh bo'lsa qo'shiladi.
create table if not exists public.mahsulotlar (
  id          bigint generated always as identity primary key,
  nomi        text        not null unique,
  kategoriya  text        not null default '',      -- kartochkadagi kichik yozuv, masalan «Shampun · 400 ml»
  tavsif      text        not null default '',
  narx        integer     not null check (narx > 0), -- so'mda, butun son
  belgi       text,                                  -- ixtiyoriy yorliq: «Ommabop», «1000 ml» ...
  rasm        text,                                  -- /images/... manzil yoki admin yuklagan rasm (data:image/...)
  mavjud      boolean     not null default true,     -- false — saytda «Tugadi», savatga qo'shilmaydi
  tartib      integer     not null default 0,        -- kichigi oldinda chiqadi
  yangilangan timestamptz not null default now(),
  -- Avtomatik ustunlar: ro'yxatlarda og'ir rasm ma'lumotini tortmaslik uchun
  rasm_yuklangan boolean generated always as (coalesce(rasm like 'data:%', false)) stored,
  rasm_yol       text    generated always as (case when rasm like 'data:%' then null else rasm end) stored
);

-- RLS yoqiladi, siyosat qo'shilmaydi: brauzerdagi ochiq kalit bilan jadvalga kirib bo'lmaydi.
-- Netlify funksiyalaridagi maxfiy kalit (service_role) RLS'ni chetlab o'tadi.
alter table public.mahsulotlar enable row level security;
grant select, insert, update, delete on table public.mahsulotlar to service_role;

-- Boshlang'ich mahsulotlar (saytdagi hozirgi 4 ta) — faqat jadval bo'sh bo'lsa.
insert into public.mahsulotlar (nomi, kategoriya, tavsif, narx, belgi, rasm, tartib)
select * from (values
  ('Dr. Rashel Penka',  'Yuz parvarishi',    'Gialuron kislotali yuz tozalovchi ko‘pik, cho‘tkasi bilan. Makiyajni ham ketkazadi.', 35000, 'Ommabop', '/images/penka.webp',           10),
  ('Trichup qora xina', 'Soch parvarishi',   'Xina asosidagi soch bo‘yog‘i. Ammiaksiz, qo‘lqop va cho‘tka bilan.',                  15000, 'Tabiiy',  '/images/trichup-xina.webp',    20),
  ('Mixit Shampoo',     'Shampun · 1000 ml', 'Kollagen va aminokislotali shampun. Katta hajm — tejamkor tanlov.',                   75000, '1000 ml', '/images/mixit-shampoo.webp',   30),
  ('Trichup Shampoo',   'Shampun · 400 ml',  'O‘tlar asosidagi shampun, soch to‘kilishiga qarshi. Konditsioner bilan.',              34000, '400 ml',  '/images/trichup-shampoo.webp', 40)
) as v(nomi, kategoriya, tavsif, narx, belgi, rasm, tartib)
where not exists (select 1 from public.mahsulotlar);
