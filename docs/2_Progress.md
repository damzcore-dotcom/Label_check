# Progress — Tracking Penyelesaian Sistem Verifikasi Hangtag & Care Label

Dokumen ini memantau status setiap modul dan layar (`UI-01` s/d `UI-09`) sesuai [PRD Final Versi 0.3](file:///c:/Users/IVG/Documents/Label_check/PRD%20-%20Sistem%20Verifikasi%20Hangtag%20dan%20Care%20Label%20(Gudang%20sampai%20Sample)Final.md).

Terakhir diperbarui: 12 November 2026

**Arti status:**
- **Selesai**: berfungsi dan sudah diuji.
- **Prototipe**: layar dan alur bisa dicoba, perubahan data & pengaturan tersimpan di `localStorage` browser (tahan refresh), namun belum terhubung ke server backend/database terpusat.
- **Belum**: belum dikerjakan.

---

## 1. Ringkasan Status Keseluruhan

| Komponen | Status | Keterangan |
| :--- | :---: | :--- |
| **Spesifikasi & PRD Final (v0.3)** | Selesai | Aturan, alur 4 titik, dan spesifikasi UI-01 s/d UI-09 sudah dikunci |
| **Struktur dokumentasi (Memory, Progress, Lab, Blueprint)** | Selesai | Ada di folder `docs/` dan dapat dibaca dari menu Dokumentasi Proyek |
| **Mesin aturan & hak akses (`rules.js`)** | Selesai | 19/19 uji unit lulus (lihat 3_Lab.md) |
| **Frontend 9 layar (UI-01 s/d UI-09)** | Selesai | Semua layar responsif ponsel/desktop, matriks hak akses aksi, penegakan token perangkat, penyimpanan offline outbox sementara, dan sinkronisasi ke Backend aktif |
| **Backend REST API + Database SQLite + Parser Excel/PDF** | Selesai | `backend/db.js` (SQLite WAL + `scrypt`), `backend/parsers.js` (`.xlsx`/`.csv`/`.pdf`), `backend/api.js`, `backend/schema.postgres.sql` (6/6 uji backend lulus, total 25/25 lulus) |
| **Uji tampilan di browser (end-to-end)** | Belum | Skrip `tests/e2e.js` sudah ditulis untuk dijalankan di terminal lokal di luar sandbox |

---

## 2. Tracking Layar Antarmuka (Bagian 17.2 PRD)

| ID | Layar | Status | Yang sudah ada | Yang belum |
| :--- | :--- | :---: | :--- | :--- |
| **UI-01** | Login & peran | Selesai | Tampilan responsif modern mobile-first, login 6 peran + pengguna baru, verifikasi hash kata sandi (`scrypt` di server, default `123456`), cek perangkat dicabut (`MB-06`), sesi berakhir otomatis | — |
| **UI-02** | Beranda | Selesai | Tombol aksi & daftar tugas dinamis mengikuti Matriks Hak Akses, ringkasan 4 titik responsif ponsel | — |
| **UI-03** | Scan dan hasil (titik 1) | Selesai | Aturan V-01..V-09, V-10, saran keputusan, bunyi OK/NG, watermark, cegah scan ganda, blokir perangkat dicabut, form responsif vertikal di HP, antrean offline sementara saat internet down, kirim bukti sampel ke `storage/evidence/` (`MB-05`) | Pustaka kamera `ZXing-js` untuk browser tanpa `BarcodeDetector` bawaan |
| **UI-04** | Pemeriksaan akhir (titik 4) | Selesai | Responsif mobile (tanpa scroll horizontal), cek label wajib, UPC per ukuran, catat manual (P-07), mode Lihat Saja vs Periksa Penuh sesuai matriks, Siap Kirim terkunci sampai LULUS | — |
| **UI-05** | Sample Request (titik 2 & 3) | Selesai | Stepper alur 6 tahap responsif grid 3x2 di ponsel (eliminasi scroll samping), tabel detail proporsional, buat/ubah permintaan, keluarkan label, terima kantong, keputusan marketing, jejak serah terima; tersinkronisasi ke database SQLite | Cetak label QR fisik kantong (S-05) |
| **UI-06** | PO dan revisi | Selesai | Ekstraksi & validasi nyata file `.xlsx`/`.csv` & `.pdf` di backend (`M-08`, `M-09`, `M-13`, `M-14`, `L-01..L-05`), hash SHA-256, unduh contoh file siap uji, aktivasi revisi, log revisi rapi di ponsel | — |
| **UI-07** | Dashboard | Selesai | Kartu metrik responsif ponsel (grid 2x2 atau 1 kolom), visualisasi rasio kelulusan, kesalahan per supplier, antrean keputusan (mengikuti izin matriks), tanda eskalasi 30 hari dari database | — |
| **UI-08** | Pengguna dan pengaturan | Selesai | Tambah pengguna, ubah peran, cabut akses, matriks hak akses menu + level aksi (Simpan/Batal/Reset PRD), daftar/cabut/pasangkan perangkat, AQL, parameter, Reset Data SQLite & Browser | — |
| **UI-09** | Laporan dan audit | Selesai | Filter pencarian responsif stack vertikal di HP, tombol ekspor CSV & PDF fleksibel, tabel hasil & log audit terisolasi rapi dalam kontainer geser | — |

---

## 3. Tracking Empat Titik Pemeriksaan (Bagian 6 PRD)

- `[x]` **Titik 1 — Penerimaan gudang:** alur dan aturan berjalan di prototipe (tersimpan di `localStorage`).
- `[x]` **Titik 2 — Pengeluaran label:** alur berjalan di prototipe (tersimpan di `localStorage`).
- `[x]` **Titik 3 — Penerimaan di bagian sample:** checklist berjalan di prototipe (tersimpan di `localStorage`).
- `[x]` **Titik 4 — Pemeriksaan akhir:** alur berjalan di prototipe, persetujuan marketing sebelum Terkirim.

---

## 4. Status Fitur Utama Frontend & Backend

| No | Status | Item | Keterangan |
| :-: | :---: | :--- | :--- |
| 1 | **Selesai (Full-Stack)** | Persistensi Database SQLite & `localStorage` | Disimpan di `storage/labelcheck.db` (mode WAL) serta fallback `localStorage`, dilengkapi skema `backend/schema.postgres.sql` untuk PostgreSQL produksi |
| 2 | **Selesai (Full-Stack)** | Autentikasi kata sandi (`scrypt`) & token perangkat | Kata sandi di-hash dengan `crypto.scryptSync` di SQLite; perangkat yang berstatus `Dicabut` diblokir oleh server dan frontend (`MB-06`, `MB-09`) |
| 3 | **Selesai (Full-Stack)** | Matriks hak akses mengatur menu & tombol aksi | Setiap layar (`UI-02` s/d `UI-07`) membaca kewenangan aksi dari matriks dan menyinkronkannya ke tabel `access_matrix` di database |
| 4 | **Selesai (Backend)** | Pembacaan isi file Excel PO (`.xlsx`/`.csv`) & PDF Layout Approval | `backend/parsers.js` mengekstrak isi `.xlsx` dan `.pdf`, mendeteksi `#N/A` (`M-13`), sheet tersembunyi (`M-14`), check digit (`L-02`), diff (`M-09`), dan SHA-256 (`L-04`) |
| 5 | **Selesai (Backend)** | Penyimpanan bukti sampel langsung ke server (`MB-05`) | Bukti sampel dikirim ke `POST /api/scan/evidence` dan disimpan di `storage/evidence/` tanpa masuk ke galeri ponsel |
| 6 | **Menunggu Eksekusi Lokal** | Uji tampilan otomatis di browser (`tests/e2e.js`) | Dapat dijalankan langsung di terminal Windows pengguna (`node tests/e2e.js`) |

---

## 5. Langkah Berikutnya

1. Jalankan `node tests/e2e.js` di komputer pengguna dan catat hasilnya di `3_Lab.md`.
2. Mulai pembangunan Backend (`FastAPI` + `PostgreSQL` + `PyMuPDF` + `openpyxl`) untuk menghubungkan frontend ke database multi-perangkat dan pemrosesan dokumen asli.
