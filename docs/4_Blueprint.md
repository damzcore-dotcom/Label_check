# Blueprint — Acuan Arsitektur & Kumpulan Dokumen Markdown

Dokumen ini menjadi **pusat acuan (Blueprint)** yang merangkum seluruh dokumen markdown yang telah dibuat dan diedit di dalam proyek ini, arsitektur sistem, struktur berkas frontend, alur 4 titik, dan panduan menjalankan aplikasi secara lokal.

---

## 1. Daftar Dokumen Markdown Proyek

| No | Nama Dokumen | Lokasi Berkas | Peran Dokumen |
| :-: | :--- | :--- | :--- |
| 1 | **PRD Final (v0.3)** | [PRD Final v0.3](file:///c:/Users/IVG/Documents/Label_check/PRD%20-%20Sistem%20Verifikasi%20Hangtag%20dan%20Care%20Label%20(Gudang%20sampai%20Sample)Final.md) | Dokumen spesifikasi utama (459 baris, mencakup Bagian 1 s/d 18 termasuk spesifikasi teknis dan rincian UI-01..UI-09) |
| 2 | **PRD Draf (v0.1)** | [PRD Draf Awal](file:///c:/Users/IVG/Documents/Label_check/PRD%20-%20Sistem%20Verifikasi%20Hangtag%20dan%20Care%20Label%20(Gudang%20sampai%20Sample).md) | Draf awal sistem verifikasi penerimaan gudang sebelum penambahan alur sample |
| 3 | **1. Memory** | [docs/1_Memory.md](file:///c:/Users/IVG/Documents/Label_check/docs/1_Memory.md) | Catatan pekerjaan lengkap: kode program, arsitektur, dan perbaikan |
| 4 | **2. Progress** | [docs/2_Progress.md](file:///c:/Users/IVG/Documents/Label_check/docs/2_Progress.md) | Peta pelacakan penyelesaian 9 layar antarmuka dan 4 titik verifikasi |
| 5 | **3. Lab** | [docs/3_Lab.md](file:///c:/Users/IVG/Documents/Label_check/docs/3_Lab.md) | Dokumentasi skenario uji coba, data pengujian Carter's & Joe Fresh, serta laporan 17 test unit otomatis |
| 6 | **4. Blueprint** | [docs/4_Blueprint.md](file:///c:/Users/IVG/Documents/Label_check/docs/4_Blueprint.md) | Dokumen ini — panduan arsitektur sistem, struktur kode, dan acuan memory |

---

## 2. Struktur Berkas Proyek (Frontend + Backend + Database)

```text
c:\Users\IVG\Documents\Label_check\
├── PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample)Final.md
├── PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample).md
├── serve.js                  # Server HTTP utama: melayani Frontend PWA + REST API (/api/*)
├── jalankan.bat              # Skrip satu klik Windows untuk menyalakan server & membuka browser
├── backend/                  # Modul Backend & Database
│   ├── api.js                # Router REST API (/api/bootstrap, /api/auth/login, /api/po/upload, dll.)
│   ├── db.js                 # Database SQLite (node:sqlite WAL) + hashing password scryptSync
│   ├── parsers.js            # Parser & validator nyata untuk Excel (.xlsx/.csv) & PDF Layout Approval
│   └── schema.postgres.sql   # Skema DDL PostgreSQL untuk deployment server produksi (PRD Bagian 10 & 11)
├── storage/                  # Penyimpanan Persisten Backend (otomatis dibuat)
│   ├── labelcheck.db         # Berkas database relasional SQLite (WAL mode)
│   ├── sample_files/         # Contoh file siap uji (OrderForm_JF-884920_R2.xlsx & LayoutApproval_JF-884920_R2.pdf)
│   ├── uploads/              # Arsip berkas Excel & PDF yang diunggah Purchasing
│   └── evidence/             # Penyimpanan foto bukti sampel per PO (MB-05, R-01)
├── docs/                     # Bagan Dokumentasi Proyek
│   ├── 1_Memory.md           # Riwayat pekerjaan kode program & dokumen
│   ├── 2_Progress.md         # Tracking kemajuan implementasi UI-01 s/d UI-09 & Backend
│   ├── 3_Lab.md              # Skenario pengujian & hasil 25 test sistem (unit + backend)
│   └── 4_Blueprint.md        # Indeks acuan dokumen, model data & arsitektur
├── frontend/                 # Kode Antarmuka Frontend (PWA)
│   ├── index.html            # Cangkang aplikasi (UI-01 s/d UI-09 + Hub Dokumen)
│   ├── manifest.json         # Manifest PWA (dapat diinstall di Android/iOS/Desktop)
│   ├── sw.js                 # Service worker cache cangkang aplikasi (tanpa cache foto bukti)
│   ├── icons/
│   │   └── icon.svg          # Ikon vektor aplikasi
│   ├── css/
│   │   └── style.css         # Desain responsif, mobile bottom nav, modal, alert kontras
│   └── js/
│       ├── rules.js          # Engine verifikasi UPC-A, V-01..V-09, V-10, P-01..P-07, D-02, RBAC & Device
│       ├── data.js           # Dataset awal PO Joe Fresh, Carter's, 6 akun peran, pengaturan
│       ├── markdown.js       # Renderer markdown mandiri untuk membuka dokumen proyek
│       └── app.js            # Router aplikasi, logika 9 layar, sinkronisasi REST API, kamera & audio
└── tests/
    ├── rules.test.js         # 19 pengujian unit mesin verifikasi & matriks hak akses (100% lulus)
    └── backend.test.js       # 6 pengujian integrasi SQLite, login scrypt, & parser .xlsx/.pdf (100% lulus)
```

---

## 3. Bagan Alur 4 Titik Pemeriksaan (Gudang sampai Sample)

```text
[Purchasing]
  │ Unggah Excel Order Form + PDF Layout Approval (L-01, L-08)
  ▼
[Marketing]
  │ Konfirmasi & Aktifkan Revisi Master Data (L-09) + Buat Sample Request Digital (S-01)
  ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ TITIK 1: PENERIMAAN GUDANG ACCESSORIES (Supplier -> Gudang) [P0]           │
│ - Sampling AQL (Level II, AQL 2.5) per boks/gulungan                       │
│ - Scan kamera: Cek UPC (V-01, V-02), Warna (V-04), Boks Campur (V-07)      │
│ - Semua ukuran wajib diperiksa (V-09) + Input jumlah hitung (V-10)         │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ TITIK 2: PENGELUARAN LABEL (Gudang -> Marketing) [P0]                      │
│ - Gudang mengeluarkan label sesuai Sample Request (S-02)                   │
│ - Dikemas dalam kantong berkode & dicatat siapa/kapan/UPC/jumlah           │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ TITIK 3: PENERIMAAN DI BAGIAN SAMPLE (Marketing -> Bagian Sample) [P0]     │
│ - Bagian sample mengonfirmasi isi kantong lewat checklist / scan (S-06)    │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ TITIK 4: PEMERIKSAAN AKHIR BAJU SAMPLE (Bagian Sample -> Marketing) [P0]   │
│ - Baju sample jadi difoto di meja pemeriksaan (100% per potong)            │
│ - Cek kelengkapan Hangtag, Care Label, Price Ticket & kesesuaian UPC       │
│ - Marketing menyetujui LULUS sebelum status menjadi Terkirim ke Buyer      │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Matriks Akses Menu per Peran (PRD Bagian 17.3)

| Menu / Layar | Petugas Gudang | Petugas Sample | Marketing | Purchasing | QC | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Beranda (`UI-02`)** | Ya | Ya | Ya | Ya | Ya | Ya |
| **Scan Gudang (`UI-03`)** | Ya | Ya | Tidak | Tidak | Ya | Tidak |
| **Periksa Akhir Sample (`UI-04`)** | Tidak | Ya | Lihat | Tidak | Ya | Tidak |
| **Sample Request (`UI-05`)** | Keluarkan label | Terima & periksa | Buat & putuskan | Lihat | Lihat | Lihat |
| **PO & Revisi (`UI-06`)** | Lihat | Lihat | Aktifkan revisi | Unggah | Lihat | Lihat |
| **Dashboard (`UI-07`)** | Tidak | Tidak | Ya | Tidak | Ya | Ya |
| **Pengguna & Pengaturan (`UI-08`)** | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |
| **Laporan & Audit (`UI-09`)** | Tidak | Tidak | Ya | Ya | Ya | Ya |
| **Dokumentasi Proyek (`DOC`)** | Ya | Ya | Ya | Ya | Ya | Ya |

---

## 5. Cara Menjalankan Aplikasi Frontend Secara Lokal

Buka Terminal PowerShell di folder proyek `c:\Users\IVG\Documents\Label_check` dan jalankan:

```powershell
node serve.js
```

Aplikasi dapat langsung diakses melalui browser di:
👉 **`http://localhost:5178/`** *(otomatis beralih ke `http://localhost:5180/` bila port 5178 sedang dipakai)*

### Uji Coba Cepat Fitur:
1. **Login:** Pilih akun cepat pada layar login (tersedia 6 peran: Budi Gudang, Sari Sample, Rina Marketing, Agus Purchasing, Dewi QC, Administrator).
2. **Scan Penerimaan Gudang (Titik 1):** Pilih PO `JF-884920`, gunakan tombol simulasi scan (misal coba `063938201147` untuk OK, coba `063938209990` untuk salah warna NG, atau coba ganti boks untuk deteksi boks campuran).
3. **Alur Sample Request (Titik 2, 3, 4):**
   - Login sebagai Budi (Gudang) → Buka Sample Request `SR-2026-0041` → Klik "Keluarkan label".
   - Login sebagai Sari (Sample) → Konfirmasi terima kantong → Tandai sample selesai → Lakukan Pemeriksaan Akhir di meja pemeriksaan.
   - Login sebagai Rina (Marketing) → Setujui status `LULUS` untuk kirim ke buyer.
4. **Dokumentasi Terintegrasi:** Klik menu **Dokumentasi Proyek** di sidebar untuk membaca langsung **Memory**, **Progress**, **Lab**, dan **Blueprint**.
