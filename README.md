# Afnan-parfume

## Admin panel — mahsulotlarni boshqarish

Manzil: **https://<sayt manzili>/admin** (telefonda ham qulay).

Admin paneldan:
- yangi mahsulot qo‘shish (nomi, kategoriya, tavsif, narx, belgi, rasm);
- narxni tez o‘zgartirish;
- «Tugadi / Bor» — tugagan mahsulot saytda kulrang, «Tugadi» yorlig‘i bilan chiqadi va savatga qo‘shilmaydi;
- tahrirlash va o‘chirish (tasdiq bilan).

O‘zgarishlar saytda 1 daqiqa ichida ko‘rinadi.

### Bir martalik sozlash

1. **Jadval.** Supabase → SQL Editor’da `supabase/mahsulotlar.sql` faylini ishga tushiring.
   U `mahsulotlar` jadvalini yaratadi va saytdagi hozirgi 4 ta mahsulotni qo‘shadi.
2. **Parol.** Netlify → Site configuration → Environment variables → **Add a variable**:
   - kalit: `ADMIN_PAROL`
   - qiymat: kamida 10 belgili parol (harf, raqam va belgilar aralash bo‘lsa yaxshi).
   - Scope’da **Functions** belgilangan bo‘lsin.
3. Saytni qayta deploy qiling (Deploys → Trigger deploy).

`SUPABASE_URL` va `SUPABASE_SECRET_KEY` buyurtmalar uchun allaqachon sozlangan bo‘lishi kerak —
admin panel ham shularni ishlatadi. Tekshirish: `https://<sayt manzili>/api/order?tekshir`
(javobda `mahsulotlar_jadvali: topildi` bo‘lishi kerak).

Qo‘shimcha NPM paket kerak emas.

### Xavfsizlik

- Parol kodda saqlanmaydi, faqat `ADMIN_PAROL` muhit o‘zgaruvchisida.
- Kirgandan so‘ng 30 kunlik xavfsiz cookie beriladi. Parolni o‘zgartirsangiz, barcha qurilmalardagi kirishlar bekor bo‘ladi.
- Bitta IP’dan 15 daqiqada 5 martadan ko‘p noto‘g‘ri parol kiritilsa — «Biroz kuting».
- `ADMIN_PAROL` yo‘q yoki 10 belgidan qisqa bo‘lsa, panel yopiq turadi va sababini ko‘rsatadi.

### Narxlar qanday tekshiriladi

Buyurtma kelganda server narxni brauzerdan emas, bazadagi `mahsulotlar` jadvalidan oladi.
Mahsulot topilmasa yoki «Tugadi» bo‘lsa — buyurtma rad etiladi.
Baza javob bermasa — buyurtma baribir Telegram’ga keladi, xabarda
«⚠️ Narxlar tekshirilmadi (baza javob bermadi)» qatori bo‘ladi.
Baza sozlanmagan bo‘lsa, sayt `index.html` ichidagi zaxira ro‘yxatni ko‘rsatadi.
