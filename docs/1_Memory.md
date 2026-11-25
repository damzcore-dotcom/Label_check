# Memory — Catatan Pekerjaan Sistem Verifikasi Hangtag & Care Label

Dokumen ini mencatat seluruh riwayat pekerjaan (kode program, dokumen, konfigurasi, dan perbaikan) yang telah dikerjakan pada proyek **Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample)**.

---

## Ringkasan Proyek
- **Acuan Utama:** [PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample)Final.md](file:///c:/Users/IVG/Documents/Label_check/PRD%20-%20Sistem%20Verifikasi%20Hangtag%20dan%20Care%20Label%20(Gudang%20sampai%20Sample)Final.md) (Versi 0.3)
- **Fokus Tahap Ini:** Pembangunan **Frontend PWA** (Desktop & Mobile) mencakup 9 layar utama (`UI-01` s/d `UI-09`) dan **Backend REST API + Database SQLite + Parser Excel/PDF** beserta struktur manajemen proyek (**Memory, Progress, Lab, Blueprint**).

---

## Log Pekerjaan

### 1. Review & Penyempurnaan Dokumen PRD (Selesai)
- **Waktu:** 9 November 2026
- **File yang dikerjakan:**
  - [PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample).md](file:///c:/Users/IVG/Documents/Label_check/PRD%20-%20Sistem%20Verifikasi%20Hangtag%20dan%20Care%20Label%20(Gudang%20sampai%20Sample).md) (Versi 0.1 → disempurnakan)
  - [PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample)Final.md](file:///c:/Users/IVG/Documents/Label_check/PRD%20-%20Sistem%20Verifikasi%20Hangtag%20dan%20Care%20Label%20(Gudang%20sampai%20Sample)Final.md) (Versi 0.3 Final)
- **Detail Pekerjaan:**
  - Merapikan penomoran ID kebutuhan (`MB-01` s/d `MB-11` untuk aplikasi mobile, `M-01` s/d `M-15` untuk master data, `L-01` s/d `L-09` untuk Layout Approval PDF).
  - Menyelaraskan target kecepatan (< 3 detik setelah gambar diambil, < 5 detik total dari label di depan kamera).
  - Menetapkan lingkup MVP (fokus hangtag berbarcode terlebih dahulu; care label & HTL menyusul dengan OCR di Tahap 2).
  - Menetapkan masa simpan bukti selama **5 tahun**, batas eskalasi status `TAHAN` selama **1 bulan (30 hari)**, dan tingkat inspeksi **AQL (General Inspection Level II, AQL 2.5)**.
  - Menambahkan **Bagian 17: Antarmuka Pengguna** yang merinci `UI-01` sampai `UI-09`, matriks akses menu per peran (6 peran), dan alur navigasi.

### 2. Pembuatan Struktur Dokumentasi Proyek (Bagan 1 - 4) (Selesai)
- **Waktu:** 9 November 2026
- **File yang dibuat:**
  1. [docs/1_Memory.md](file:///c:/Users/IVG/Documents/Label_check/docs/1_Memory.md) — Daftar pekerjaan yang telah dikerjakan (kode program, dokumentasi, arsitektur).
  2. [docs/2_Progress.md](file:///c:/Users/IVG/Documents/Label_check/docs/2_Progress.md) — Tracking modul, fitur, dan layar (`UI-01` s/d `UI-09`) yang telah maupun sedang diselesaikan.
  3. [docs/3_Lab.md](file:///c:/Users/IVG/Documents/Label_check/docs/3_Lab.md) — Hasil uji test sistem (skenario uji aturan `V-01` s/d `V-10`, pemeriksaan akhir `P-01` s/d `P-08`, uji peran, dan simulasi barcode).
  4. [docs/4_Blueprint.md](file:///c:/Users/IVG/Documents/Label_check/docs/4_Blueprint.md) — Kumpulan referensi markdown, arsitektur sistem, model data, dan spesifikasi teknis sebagai acuan memory.

### 3. Pembangunan Aplikasi Frontend Web Responsif / PWA (Selesai)
- **Waktu:** 9 November 2026
- **Lokasi Kode:** `frontend/`
- **File yang Dibuat & Diimplementasikan:**
  1. `frontend/index.html`: Cangkang aplikasi PWA responsif dengan viewport aman ponsel.
  2. `frontend/css/style.css`: Desain antarmuka fleksibel (grid desktop 250px sidebar & bottom navigation untuk ponsel), komponen card, kpi, badge, form, tabs, modal, dan status alert kontras tinggi.
  3. `frontend/js/rules.js`: Mesin verifikasi aturan:
     - Check digit UPC-A (`F-05`, `L-02`) dengan penanganan format EAN-13 diawali 0.
     - Normalisasi ukuran (`L-03`): `pre`/`p` → `PRE`, `nb` → `NB`, `3m` → `3M`, `XL / TG` → `XL`.
     - Validasi sampel penerimaan gudang (`V-01`, `V-02`, `V-04`, `V-06`, `V-07`, `M-06`).
     - Cakupan seluruh ukuran wajib per PO (`V-09`).
     - Toleransi selisih jumlah hitung/timbang (`V-10`).
     - Saran status otomatis TERIMA / TAHAN / TOLAK (`D-02`).
     - Pemeriksaan akhir baju sample 100% per potong (`P-01`..`P-07`).
     - Eskalasi TAHAN 30 hari (`D-06`).
  4. `frontend/js/data.js`: Dataset awal mencakup PO Joe Fresh (`JF-884920`) & Carter's (`19162854`), akun 6 peran, sampel barcode uji, antrean Sample Request, log audit, dan perangkat terdaftar.
  5. `frontend/js/markdown.js`: Parser markdown mandiri yang merender dokumen Memory, Progress, Lab, dan Blueprint secara langsung di dalam tab aplikasi tanpa ketergantungan eksternal.
  6. `frontend/js/app.js`: Logika interaktif 9 layar (`UI-01` s/d `UI-09`), penanganan kamera live / simulasi barcode, audio synthesize Web Audio API untuk bunyi OK/NG, pencegahan pembacaan ganda 2,5 detik (`F-02`), watermark dinamis nama pengguna (`MB-11`), pembatasan sesi otomatis 30 menit (`MB-06`), modal pendaftaran pengguna baru oleh Admin (`addUser`), konfigurasi Matriks Hak Akses per Peran dengan tombol Simpan Perubahan / Batal / Reset PRD, serta pairing perangkat via tautan otomatis (`showPairingSuccessModal`).
  7. `frontend/manifest.json`, `frontend/sw.js`, `frontend/icons/icon.svg`: Dukungan Progressive Web App (PWA) yang dapat di-install di ponsel dan desktop.
  8. `serve.js`: Server HTTP terpadu berbasis Node.js `http` untuk menjalankan aplikasi secara lokal langsung di `http://localhost:5178/` (fallback ke `5180`).

### 4. Pengujian Otomatis (Lab Test Suite) (Selesai)
- **Waktu:** 9–10 November 2026
- **File Uji:** `tests/rules.test.js`
- **Hasil:** 19 dari 19 pengujian unit lulus (100% pass) memverifikasi kalkulasi check digit UPC-A, normalisasi ukuran, skenario salah warna, boks campuran, style lain, revisi lama, penguncian status TERIMA sebelum semua ukuran diperiksa, pemeriksaan akhir sample, evaluasi dinamis Matriks Hak Akses per Peran (`canAccessMenu`, `getRolePerm`, `canPerformAction`), dan penegakan token perangkat terdaftar (`checkDeviceAccess`).

### 5. Integrasi Matriks Hak Akses ke Tombol Aksi, Penegakan Token Perangkat, & Persistensi Browser (Selesai)
- **Waktu:** 10 November 2026
- **File yang dikerjakan:**
  - [frontend/js/rules.js](file:///c:/Users/IVG/Documents/Label_check/frontend/js/rules.js)
  - [frontend/js/data.js](file:///c:/Users/IVG/Documents/Label_check/frontend/js/data.js)
  - [frontend/js/app.js](file:///c:/Users/IVG/Documents/Label_check/frontend/js/app.js)
  - [tests/rules.test.js](file:///c:/Users/IVG/Documents/Label_check/tests/rules.test.js)
- **Detail Pekerjaan:**
  - **Kewenangan Aksi Dinamis (`U-01`, PRD 17.3):** Menambahkan properti `perms` dan `permOptions` pada `MENU` di `data.js` serta fungsi `canAccessMenu`, `getRolePerm`, dan `canPerformAction` di `rules.js`. Kini Matriks Hak Akses di `UI-08` tidak hanya mengatur visibilitas menu navigasi, tetapi juga mengendalikan tombol aksi di dalam layar (`+ Buat Sample Request`, `Keluarkan label`, `Terima kantong`, `Pemeriksaan akhir`, `Keputusan LULUS/TAHAN/TOLAK`, `Unggah Excel + PDF`, `Aktifkan revisi`, serta mode `Lihat Saja` pada `UI-03` dan `UI-04`).
  - **Penegakan Token Perangkat Terdaftar (`MB-06`, `MB-09`):** Menambahkan fungsi `checkDeviceAccess` di `rules.js` dan mengintegrasikannya pada proses `login()`, `viewScan()`, `processScan()`, dan `viewFinal()`. Jika perangkat browser dipasangkan dan berstatus `Dicabut`, login petugas operasional serta aksi pemindaian langsung diblokir (sementara Admin tetap dapat masuk ke `UI-08` untuk memulihkan perangkat). Ditambahkan pula tombol cepat **Pasangkan ke DEV-03** di `UI-08` untuk memudahkan pengujian pencabutan perangkat pada browser aktif.
  - **Persistensi State di `localStorage` & Reset Demo:** Menambahkan `saveState()`, `loadState()`, dan tombol **Reset Semua Data ke Awal (Demo)** (`resetAllData`) di `UI-08`. Seluruh perubahan (pengguna baru beserta kata sandi awal, perubahan peran, matriks hak akses, status perangkat, revisi PO, Sample Request, dan log audit) kini tersimpan otomatis di `localStorage` browser (`labelcheck_state_v1`) dan tidak hilang saat halaman di-refresh (`F5`), dengan tetap menjaga agar foto bukti tidak disimpan di perangkat (`MB-05`).

### 6. Pembangunan Backend REST API, Database SQLite, Skema PostgreSQL, & Parser Excel/PDF (Selesai)
- **Waktu:** 10 November 2026
- **File yang dibuat & dikerjakan:**
  - [backend/parsers.js](file:///c:/Users/IVG/Documents/Label_check/backend/parsers.js) — Mesin pembaca dan validator file Excel (`.xlsx` via dekompresi ZIP `node:zlib` dan pembacaan `xl/workbook.xml`, `xl/sharedStrings.xml`, `xl/worksheets/sheet*.xml`), `.csv`, dan `.pdf` Layout Approval (`FlateDecode` stream decompression & ekstraksi teks). Mengimplementasikan deteksi formula gagal `#N/A` (`M-13`), sheet tersembunyi (`M-14`), sel kosong & UPC ganda (`M-08`), check digit UPC-A (`L-02`), normalisasi ukuran (`L-03`), hash SHA-256 (`L-04`), pencocokan silang Excel vs PDF (`L-05`), kalkulasi perubahan revisi (`M-09`), serta generator berkas sampel (`buildSampleXlsx`, `buildSamplePdf`).
  - [backend/db.js](file:///c:/Users/IVG/Documents/Label_check/backend/db.js) — Lapisan database relasional menggunakan modul bawaan Node.js v24 `node:sqlite` (`DatabaseSync` dengan mode `WAL` di `storage/labelcheck.db`) dan `node:crypto` (`scryptSync` + salt untuk kata sandi pengguna, default `123456`). Menyimpan pengguna, sesi token, perangkat terdaftar, matriks hak akses, pengaturan sistem, PO & revisi, Sample Request, penerimaan gudang, bukti foto sampel (`storage/evidence/`), dan log audit.
  - [backend/schema.postgres.sql](file:///c:/Users/IVG/Documents/Label_check/backend/schema.postgres.sql) — Skema DDL PostgreSQL lengkap untuk deployment server produksi sesuai PRD Bagian 10 & 11.
  - [backend/api.js](file:///c:/Users/IVG/Documents/Label_check/backend/api.js) — Router REST API yang melayani `/api/bootstrap`, `/api/auth/login`, `/api/auth/logout`, `/api/state/sync`, `/api/po/upload`, `/api/scan/evidence`, dan `/api/reset`.
  - [serve.js](file:///c:/Users/IVG/Documents/Label_check/serve.js) & [frontend/js/app.js](file:///c:/Users/IVG/Documents/Label_check/frontend/js/app.js) — Menghubungkan frontend secara langsung ke REST API backend, menampilkan indikator status `Server SQLite Aktif` di topbar, mengunggah dan memvalidasi berkas `.xlsx`/`.pdf` nyata di `UI-06`, serta mengirim foto bukti sampel ke server (`MB-05`).
  - [tests/backend.test.js](file:///c:/Users/IVG/Documents/Label_check/tests/backend.test.js) — 6 pengujian integrasi backend (total **25/25 pengujian lulus 100%** bersama `tests/rules.test.js`).

### 7. Penyimpanan File Offline Sementara (Store-and-Forward Outbox saat Jaringan Down) (Selesai)
- **Waktu:** 12 November 2026
- **File yang dikerjakan:** [frontend/js/app.js](file:///c:/Users/IVG/Documents/Label_check/frontend/js/app.js)
- **Detail Pekerjaan:**
  - Menambahkan sistem antrean offline lokal (`labelcheck_outbox_v1` di `localStorage`) untuk menjamin operasional gudang dan meja sample tidak terputus saat koneksi Wi-Fi/internet terputus.
  - Saat offline, foto bukti pemindaian (`evidence`) dan pendaftaran/unggah PO revisi (`po_upload`) otomatis disimpan sementara di IndexedDB/localStorage perangkat.
  - Begitu koneksi internet pulih (event `window.online` atau interval berkala), sistem memproses antrean `flushOutbox()` satu per satu ke backend dan langsung menghapus data sementara dari penyimpanan lokal setelah verifikasi berhasil, menjaga memori ponsel tetap bersih dan data aman.

### 8. Optimasi Antarmuka Mobile Responsif & Eliminasi Scroll Horizontal di Layar Ponsel (Selesai)
- **Waktu:** 12 November 2026
- **File yang dikerjakan:**
  - [frontend/css/style.css](file:///c:/Users/IVG/Documents/Label_check/frontend/css/style.css)
  - [frontend/js/app.js](file:///c:/Users/IVG/Documents/Label_check/frontend/js/app.js)
  - [frontend/index.html](file:///c:/Users/IVG/Documents/Label_check/frontend/index.html)
- **Detail Pekerjaan:**
  - **Eliminasi Scroll Kanan-Kiri di Layar Ponsel:**
    - Root viewport lock: `html, body { overflow-x: hidden; width: 100%; }` serta containment pada `.shell`, `.main`, `.card`, dan `.grid` (`min-width: 0; max-width: 100%; overflow: hidden;`).
    - Menghapus aturan global lama `.table-wrap table { min-width: 520px; }` yang sebelumnya memaksa semua tabel (bahkan tabel 2 kolom) melebihi lebar layar ponsel 360-390px.
    - Menambahkan kelas utilitas `.wide-table { min-width: 540px; }` khusus untuk tabel audit, matriks hak akses, dan log revisi agar scrolling horizontal hanya terjadi secara rapi di dalam pembungkus tabel (`.table-wrap`), bukan menggeser seluruh layar aplikasi.
  - **Menu Sample Request (`UI-05`):**
    - Desain ulang indikator alur 6 tahap (`.flow` stepper): Pada desktop berupa horizontal baris 6 kolom, sedangkan pada ponsel/tablet (<900px) bertransformasi otomatis menjadi kartu mini grid 3 kolom x 2 baris (dan 2 kolom pada layar sangat sempit <400px), sehingga tidak ada lagi komponen yang melar ke kanan.
    - Tabel detail sample request diberikan kelas `.sr-detail-table` dengan pembagian kolom proporsional (label 38% dan isi fleksibel dengan `word-break: break-word`).
    - Tombol tindakan serah terima dibungkus dengan jarak rapat fleksibel (`gap: 6px`).
  - **Pemeriksaan Akhir Sample (`UI-04`):**
    - Mengganti rigid style (`min-width: 240px; width: 150px`) dengan layout fleksibel responsif `.form-row-responsive` yang otomatis beralih dari horizontal ke vertikal (stack) pada ponsel (<640px).
  - **Menu Scan Gudang (`UI-03`), Laporan (`UI-09`), dan Pengaturan (`UI-08`):**
    - Input pencarian barcode dan filter laporan otomatis mengisi 100% lebar layar pada ponsel.
    - Tombol ekspor CSV dan PDF dikelompokkan dalam `.report-btn-group` yang rapi dan mudah ditekan ibu jari di ponsel.
    - Matriks hak akses per peran diberikan kontainer mandiri dengan scrolling sentuh halus (`-webkit-overflow-scrolling: touch;`).
