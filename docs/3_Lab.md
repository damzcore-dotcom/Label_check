# Lab — Hasil Uji Test Sistem

Dokumen ini mencatat skenario uji, data uji, dan hasil pengujian yang **benar-benar sudah dijalankan**. Skenario yang belum dijalankan ditandai **BELUM DIUJI**.

Terakhir diperbarui: 10 November 2026

---

## 1. Data Uji

PO, style, dan warna diambil dari contoh di PRD (bagian 2, 7.14, 7.15). **Nomor UPC di bawah adalah buatan untuk uji** (check digit valid), bukan UPC asli buyer.

1. **Carter's — PO `19162854` (revisi aktif R2)**, style `1W923110`, warna `IVY`, supplier Avery Dennison
   - `PRE` → `195862914012` · `NB` → `195862914029` · `3M` → `195862914036` · `6M` → `195862914043` · `9M` → `195862914050`
2. **Joe Fresh — PO `JF-884920` (revisi aktif R1)**, style `S7WR079911`, warna `JF BLACK`, supplier Avery Dennison
   - `S` → `063938201116` · `M` → `063938201123` · `L` → `063938201130` · `XL` → `063938201147`
3. **Data uji negatif**
   - `063938209990` → style sama, warna `BRIGHT WHITE` (bukan `JF BLACK`)
   - `195862000012` → UPC dari revisi lama (R1) PO `19162854`
   - `063938201118` → check digit salah (seharusnya digit terakhir 6)
   - `999999999993` → check digit valid tetapi tidak terdaftar

---

## 2. Uji Unit & Integrasi Otomatis (sudah dijalankan)

- **Yang diuji:**
  - `tests/rules.test.js` (19 pengujian): fungsi mesin verifikasi di `frontend/js/rules.js` dan data di `frontend/js/data.js`.
  - `tests/backend.test.js` (6 pengujian): parser Excel `.xlsx`/`.csv` & PDF Layout Approval di `backend/parsers.js` (`M-08`, `M-09`, `M-13`, `M-14`, `L-01..L-05`) serta database SQLite, autentikasi kata sandi `scrypt`, pemblokiran perangkat dicabut, dan penyimpanan bukti sampel di `backend/db.js`.
- **Perintah:** `node --test tests/rules.test.js tests/backend.test.js`
- **Hasil terakhir:** 10 November 2026 — **25 lulus, 0 gagal**

```text
✔ Parser Excel (.xlsx) membaca baris item, menormalkan ukuran (L-03), dan mendeteksi sheet tersembunyi (M-14)
✔ Parser CSV mendeteksi formula gagal #N/A (M-13) dan check digit UPC salah (L-02)
✔ Parser PDF membaca teks Layout Approval dan mengekstrak UPC 12 digit (L-01, L-02)
✔ Validasi silang Excel vs PDF (L-05), diff revisi (M-09), dan hash SHA-256 (L-04)
✔ Database SQLite: init, autentikasi password scrypt (U-01), dan blokir perangkat dicabut (MB-09)
✔ Database SQLite: unggah PO baru (processPoUpload) dan simpan foto bukti sampel (saveEvidencePhoto)
✔ L-02/F-05: check digit UPC-A
✔ Semua UPC data contoh memiliki check digit valid kecuali yang sengaja salah
✔ L-03: normalisasi ukuran
✔ LAB-01: label valid sesuai PO lulus semua aturan
✔ LAB-02: V-04 salah warna (BRIGHT WHITE pada PO JF BLACK)
✔ LAB-03: V-07 isi boks campuran
✔ LAB-04: V-06 UPC dari style lain
✔ V-01: UPC tidak terdaftar
✔ F-05: check digit salah berhenti di pemeriksaan pertama
✔ LAB-06: M-06 UPC dari revisi lama ditandai
✔ LAB-05: V-09 cakupan ukuran
✔ V-10: toleransi jumlah
✔ D-02: saran keputusan
✔ LAB-09: P-02/P-03/P-06 pemeriksaan akhir sample
✔ LAB-08: S-04 urutan status Sample Request
✔ D-06: eskalasi TAHAN setelah 30 hari
✔ Akses menu per peran sesuai PRD 17.3
✔ U-01 & PRD 17.3: evaluasi dinamis matriks hak akses & kewenangan aksi per layar
✔ MB-06 & MB-09: pemeriksaan token perangkat terdaftar dan pemblokiran perangkat dicabut
```

---

## 3. Status per Skenario

| ID | Skenario | Aturan | Hasil yang diharapkan | Status |
| :--- | :--- | :--- | :--- | :---: |
| **LAB-01** | Label valid sesuai PO dan ukuran | F-05, V-01, V-02 | OK | **LULUS (unit)** |
| **LAB-02** | Salah warna dalam style yang sama | V-04, D-02 | NG V-04, saran TAHAN | **LULUS (unit)** |
| **LAB-03** | Isi boks campuran | V-07 | NG V-07 | **LULUS (unit)** |
| **LAB-04** | Label dari style lain | V-06, D-02 | NG V-06, saran TOLAK | **LULUS (unit)** |
| **LAB-05** | Belum semua ukuran diperiksa | V-09 | Saran belum selesai, TERIMA tidak boleh | **LULUS (unit)** — penguncian tombol di layar belum diuji otomatis |
| **LAB-06** | UPC dari revisi lama | M-06 | NG, ditandai revisi lama | **LULUS (unit)** |
| **LAB-07a** | Scan ganda label sama dalam 2,5 detik | F-02 | Scan kedua diabaikan | **BELUM DIUJI** (logika ada di `app.js`, bukan di `rules.js`) |
| **LAB-07b** | Gambar gelap atau buram ditolak | F-04, MB-02 | Status meminta foto ulang | **BELUM DIUJI** (butuh kamera sungguhan; ambang belum disetel dengan data uji) |
| **LAB-08** | Urutan status Sample Request | S-04 | Diminta → … → Terkirim | **LULUS (unit)** — alur klik antar peran belum diuji otomatis |
| **LAB-09** | Pemeriksaan akhir sample | P-02, P-03, P-06, P-07 | GAGAL jika label kurang/salah ukuran, LULUS jika semua sesuai | **LULUS (unit)** |
| **LAB-10a** | Menu & kewenangan aksi dinamis per peran | U-01, 17.3 | Visibilitas menu & hak aksi (`release`, `sample`, `marketing`, `upload`, `activate`, `view`, `full`) berubah sesuai matriks | **LULUS (unit)** |
| **LAB-10b** | Pemblokiran perangkat yang dicabut | MB-06, MB-09 | Perangkat berstatus `Dicabut` ditolak saat login operasional & scan | **LULUS (unit)** |
| **LAB-11** | Watermark nama pengguna di layar scan | MB-11 | Nama dan tanggal tampil di bingkai kamera | **BELUM DIUJI** otomatis |
| **LAB-12** | Eskalasi TAHAN 30 hari | D-06 | Tanda eskalasi setelah 30 hari | **LULUS (unit)** |

---

## 4. Uji Tampilan di Browser (end-to-end)

- **Skrip:** `tests/e2e.js` — menjalankan Chrome/Edge headless dan mengklik alur lengkap: login 6 peran, scan, Sample Request, pemeriksaan akhir, keputusan marketing, revisi PO, pengaturan, laporan, dokumentasi, tampilan ponsel.
- **Status:** **BELUM BERHASIL DIJALANKAN.** Di lingkungan pengembangan, koneksi ke localhost diblokir, sehingga browser headless tidak bisa dihubungi.
- **Cara menjalankan di komputer pengguna:** buka PowerShell di folder proyek, lalu jalankan `node tests/e2e.js`. Hasilnya tersimpan di `tests/e2e-result.json`, dan screenshot di `tests/screenshots/`.

**Catatan:** skrip ini belum pernah dijalankan, jadi mungkin masih ada langkah yang perlu diperbaiki.

---

## 5. Belum Diuji Sama Sekali

- Pembacaan barcode lewat kamera ponsel sungguhan (PRD bagian 13: minimal 200 sampel label nyata).
- Kecepatan per sampel (target di bawah 3 detik setelah gambar diambil).
- Pengujian di ponsel karyawan yang benar-benar dipakai (MB-08).
- Uji coba paralel 2 minggu antara pengecekan manual dan sistem.
