# PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample)

Versi 0.3 | Status: Draft | Pemilik produk: \[belum ditetapkan\] | Tanggal: 9 November 2026

## 1. Ringkasan

Sistem ini memverifikasi hangtag, price ticket, dan care label di seluruh alur sample, mulai dari kedatangan di gudang accessories, pengeluaran ke marketing, penerimaan di bagian sample, sampai pemeriksaan akhir sebelum sample dikirim ke buyer, menggunakan kamera yang otomatis mengambil dan membaca label. Hasil pembacaan dicocokkan dengan data PO dan layout yang sudah di-approve, lalu sistem memberi keputusan TERIMA, TAHAN, atau TOLAK beserta bukti foto. Sistem menggantikan Arrival Material Card tulisan tangan dan pengecekan visual manual.

## 2. Latar Belakang dan Masalah

- Pengecekan kedatangan dilakukan manual (centang tangan dan tanda tangan di Arrival Material Card), sehingga rawan salah, terlewat, dan sulit ditelusuri.
- Label salah (ukuran tertukar, warna tidak sesuai PO, layout berbeda dari yang di-approve, boks berisi campuran) sering baru ketahuan setelah masuk produksi atau bahkan setelah terjahit.
- Tidak ada bukti foto dan riwayat yang kuat untuk klaim ke supplier, padahal buyer mewajibkan laporan dan bukti.
- Alur sample melewati beberapa serah terima tanpa verifikasi (supplier ke gudang, gudang ke marketing, marketing ke bagian sample, lalu ke buyer), sehingga kesalahan di satu tahap terbawa sampai ke buyer.
- Sample yang sudah jadi tidak diperiksa sebelum dikirim ke buyer untuk approval.
- Permintaan label dari marketing ke gudang berupa tulisan atau chat, sehingga datanya tidak seragam dan mudah salah paham.
- Satu PO bisa memiliki banyak jenis label dan varian pasar, direvisi atau dipesan beberapa kali, dan berasal dari beberapa buyer (Joe Fresh, Carter's) dengan format dokumen berbeda.
- Setiap kombinasi ukuran dan warna memiliki UPC berbeda (contoh: style S7WR079911 Joe Fresh dan style 1W923110 Carter's). Satu UPC yang salah berarti satu ukuran atau warna yang salah.

## 3. Tujuan dan Metrik Keberhasilan

| Tujuan | Metrik | Target awal |
| --- | --- | --- |
| Mengurangi label salah yang lolos ke produksi | Jumlah kasus label salah yang terdeteksi setelah penerimaan | Turun minimal 80% dalam 3 bulan |
| Mempercepat pemeriksaan | Waktu per sampel (scan sampai hasil) | Kurang dari 5 detik |
| Ketelusuran | Persentase penerimaan yang memiliki foto bukti dan log | 100% |
| Akurasi pembacaan | Akurasi decode barcode pada sampel uji | Minimal 99% |
| Adopsi | Penerimaan label yang dicatat lewat sistem | 100% PO label setelah 1 bulan |
| Sample dengan label salah yang terkirim ke buyer | Jumlah per bulan | 0 |

Target di atas adalah usulan awal dan perlu disesuaikan dengan data kesalahan saat ini. Sebelum MVP, kumpulkan data baseline: jumlah kasus label salah (termasuk yang sampai ke buyer) selama 3 bulan terakhir dari catatan QC, marketing, dan klaim buyer, dengan purchasing sebagai penanggung jawab. Tanpa baseline, target penurunan tidak dapat diukur.

## 4. Di Luar Cakupan (Versi 1)

- Pemeriksaan di produksi massal (lini jahit atau per operator), yang akan dibahas setelah alur sample berjalan.
- Menghitung jumlah label secara akurat dengan kamera (jumlah dicatat lewat timbangan atau mesin hitung, lalu diinput).
- Pemeriksaan kualitas cetak tingkat lanjut (misalnya gradasi warna merah pada logo).
- Integrasi ke ERP (saat ini tidak diperlukan, versi 1 cukup impor dan ekspor Excel atau CSV).

## 5. Pengguna

| Peran | Kebutuhan |
| --- | --- |
| Petugas gudang | Layar sederhana, hasil jelas (hijau/merah), hampir tanpa input manual |
| Supervisor gudang | Melihat rekap harian dan menindaklanjuti kasus TAHAN di gudang |
| QC / Merchandiser | Mengelola master data dan layout approved, meninjau kasus tahan |
| Purchasing | Mengunggah Excel order form dan PDF Layout Approval, serta menerima notifikasi dan bukti untuk klaim ke supplier |
| Admin sistem | Mengelola pengguna, perangkat, dan konfigurasi |
| Marketing | Membuat Sample Request, menerima label dari gudang, menerima hasil pemeriksaan akhir dari bagian sample sebelum sample dikirim ke buyer, serta memutuskan TAHAN, TOLAK, atau LULUS |
| Bagian sample | Menerima label, mengonfirmasi kesesuaiannya dengan permintaan, dan menjalankan pemeriksaan akhir baju sample sebelum diserahkan ke marketing |

## 6. Alur Pengguna Utama (Penerimaan di Gudang)

1. Petugas login, lalu memilih PO atau memindai barcode surat jalan.
2. Sistem menampilkan daftar yang diharapkan: style, warna, ukuran, UPC, jenis label, dan jumlah per ukuran.
3. Petugas mengambil sampel dari tiap boks atau gulungan (beberapa titik) dan mendekatkan label ke kamera.
4. Kamera mendeteksi label yang stabil, mengambil gambar otomatis, lalu sistem membaca barcode dan teks.
5. Sistem membandingkan hasil dengan PO dan layout approved, lalu menampilkan hasil per sampel (hijau atau merah) beserta alasannya, disertai bunyi.
6. Rekap per ukuran diperbarui. Petugas mengulang sampai semua ukuran dan boks di PO diperiksa.
7. Petugas memasukkan hasil hitung atau timbang jumlah per ukuran.
8. Sistem menyarankan keputusan (TERIMA, TAHAN, atau TOLAK). Untuk TAHAN dan TOLAK, keputusan ada pada marketing (D-03). Petugas gudang mengonfirmasi TERIMA.
9. Sistem membuat laporan penerimaan (PDF dan Excel) dan mengirim notifikasi jika TAHAN atau TOLAK.

### Alur Sample dan Empat Titik Pemeriksaan

Alur sample melewati empat serah terima tanpa verifikasi. Sistem memasang pemeriksaan di tiap serah terima, dengan titik 4 sebagai pintu terakhir yang menangkap kesalahan dari tahap mana pun.

| Titik | Serah terima | Yang diperiksa | Prioritas |
| --- | --- | --- | --- |
| 1. Penerimaan | Supplier ke gudang accessories | Label sesuai PO (style, warna, ukuran, UPC) dan isi boks tidak campur. Alur lengkapnya di atas | P0 |
| 2. Pengeluaran | Gudang ke marketing | Label yang dikeluarkan sesuai Sample Request, dikemas dalam kantong berkode | P0 |
| 3. Penerimaan sample | Marketing ke bagian sample | Kantong label sesuai Sample Request, dikonfirmasi oleh bagian sample lewat checklist (scan kode kantong bila tersedia) | P0 |
| 4. Pemeriksaan akhir | Bagian sample ke marketing, sebelum dikirim ke buyer | Baju sample jadi: semua label terpasang, UPC dan ukuran sesuai order, teks sesuai layout approved | P0 |

Jumlah sample kecil, jadi titik 2 sampai 4 diperiksa 100% per potong. Titik 1 memakai sampling karena jumlah label besar (lihat 7.10).

Permintaan label dari marketing saat ini berupa tulisan atau chat, sehingga datanya tidak seragam. Sistem menggantikannya dengan Sample Request digital berisi style, warna, ukuran, jumlah sample, dan daftar label wajib. Titik 2, 3, dan 4 memakai data yang sama, jadi tidak ada lagi versi yang berbeda antar bagian.

## 7. Kebutuhan Fungsional

Prioritas: P0 = wajib untuk MVP, P1 = tahap berikutnya, P2 = opsional.

### 7.1 Pengambilan Gambar Otomatis

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| F-01 | Mendeteksi label yang masuk area kamera dan mengambil gambar otomatis saat gambar stabil dan fokus | P0 |
| F-02 | Mencegah pembacaan ganda untuk label yang sama (jeda atau deteksi perubahan) | P0 |
| F-03 | Menyediakan tombol ambil gambar manual sebagai cadangan | P0 |
| F-04 | Menolak gambar buram atau gelap dan meminta ulang | P1 |

### 7.2 Pembacaan Label

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| F-05 | Decode barcode (UPC/EAN-13) dan memvalidasi check digit | P0 |
| F-06 | Mendukung beberapa barcode dalam satu gambar (misalnya lembar hangtag berisi banyak label) | P1 |
| F-07 | OCR teks: ukuran (misalnya XL / TG), style number, harga, teks asal negara, kode warna | P1 |
| F-08 | Pembandingan visual dengan gambar layout approved (posisi, logo, warna dominan). Hasil di bawah ambang kemiripan yang disetel dari data uji ditandai Perlu tinjau manusia, bukan otomatis gagal | P1 |
| F-09 | Membaca barcode 2D atau QR bila supplier menyertakannya | P2 |
| F-10 | Validasi RFID (bandingkan isi chip dengan barcode tercetak) untuk hangtag bertipe RFID | P2 |

### 7.3 Aturan Verifikasi

Sistem menjalankan pemeriksaan berikut untuk setiap sampel dan mencatat hasil lulus atau gagal beserta alasannya:

| ID | Aturan | Prioritas |
| --- | --- | --- |
| V-01 | UPC valid dan terdaftar di master data | P0 |
| V-02 | UPC termasuk dalam PO yang dipilih (style, warna, ukuran) | P0 |
| V-03 | Ukuran pada teks sesuai ukuran pada UPC | P1 |
| V-04 | Warna sesuai PO (contoh: UPC milik BRIGHT WHITE padahal PO hanya JF BLACK harus gagal) | P0 |
| V-05 | Harga dan teks tetap sesuai layout approved | P1 |
| V-06 | Tidak ada UPC dari style lain dalam boks yang sama | P0 |
| V-07 | Satu boks tidak boleh berisi lebih dari satu UPC (deteksi isi campuran dari beberapa titik scan) | P0 |
| V-08 | Set UPC hangtag dan care label untuk satu style konsisten | P1 |
| V-09 | Semua ukuran di PO sudah diperiksa sebelum penerimaan dapat diselesaikan | P0 |
| V-10 | Selisih jumlah (hasil hitung terhadap PO) berada dalam toleransi yang diatur. Jumlah diinput manual dari mesin hitung atau hitung manual, penghubung ke mesin hitung menyusul | P1 |

### 7.4 Keputusan dan Alur Persetujuan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| D-01 | Status penerimaan: TERIMA, TAHAN, TOLAK | P0 |
| D-02 | Saran status otomatis berdasarkan aturan (misalnya ada kegagalan V-04 menghasilkan saran TAHAN) | P0 |
| D-03 | Status TAHAN dan TOLAK memerlukan keputusan marketing dan catatan alasan | P0 |
| D-04 | Cetak stiker PASS atau HOLD untuk ditempel di boks | P2 |
| D-05 | Mode sampling AQL: sistem menentukan jumlah sampel berdasarkan jumlah PO dan tingkat inspeksi yang dapat diatur per buyer (nilai awal usulan: General Inspection Level II, AQL 2.5). Nilai ditetapkan oleh QC bersama marketing | P1 |
| D-06 | Kasus TAHAN yang belum diputuskan marketing dalam batas waktu yang ditetapkan perusahaan dieskalasi: pengingat ke marketing, lalu notifikasi ke atasan. Batas waktu: 1 bulan (30 hari) sejak status TAHAN | P1 |

### 7.5 Master Data

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| M-01 | Impor master data dari Excel atau CSV: PO, style, warna, ukuran, UPC, jenis label, jumlah, supplier | P0 |
| M-02 | Mengelola layout approved (gambar dan teks acuan) per style dan jenis label, dengan versi dan tanggal approve | P1 |
| M-03 | Daftar supplier | P0 |
| M-04 | Riwayat perubahan master data (siapa mengubah apa dan kapan) | P1 |

### 7.6 Laporan, Notifikasi, dan Dashboard

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| R-01 | Laporan penerimaan PDF dan Excel: PO, supplier, hasil per sampel, foto bukti, keputusan, nama petugas, waktu. Buyer mewajibkan laporan dan bukti, format mengikuti permintaan buyer | P0 |
| R-02 | Pencarian riwayat penerimaan berdasarkan PO, style, supplier, tanggal | P0 |
| R-03 | Notifikasi (email atau WhatsApp) ke purchasing dan QC saat TAHAN atau TOLAK | P1 |
| R-04 | Dashboard: tingkat kesalahan per supplier, jenis kesalahan terbanyak, waktu pemeriksaan | P1 |
| R-05 | Ekspor data untuk klaim ke supplier | P1 |

### 7.7 Pengguna dan Keamanan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| U-01 | Login dengan peran (petugas, supervisor, QC, purchasing, admin) | P0 |
| U-02 | Log audit untuk setiap pemeriksaan, keputusan, dan perubahan master data | P0 |
| U-03 | Hasil dan foto tidak dapat diubah setelah penerimaan diselesaikan (koreksi dicatat sebagai revisi) | P0 |

### 7.8 Sample Request dan Serah Terima

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| S-01 | Marketing membuat Sample Request digital (style, warna, ukuran, jumlah, buyer, daftar label wajib, tanggal kirim) dengan data dari master data | P0 |
| S-02 | Gudang melihat permintaan dan mengeluarkan label. Setiap pengeluaran dicatat (siapa, kapan, UPC, jumlah) dan dicocokkan dengan permintaan | P0 |
| S-03 | Permintaan yang datang lewat chat dimasukkan lewat form singkat, dan perubahan permintaan tercatat | P0 |
| S-04 | Status Sample Request: Diminta, Label dikeluarkan, Diterima sample, Sample selesai, Lulus periksa, Terkirim | P0 |
| S-05 | Cetak kode (QR) untuk kantong label yang terhubung ke Sample Request. Penyempurnaan, karena di MVP konfirmasi memakai checklist (S-06) | P1 |
| S-06 | Bagian sample mengonfirmasi penerimaan label terhadap Sample Request lewat checklist di aplikasi, dengan scan kode kantong bila tersedia (S-05) | P0 |
| S-07 | Jejak serah terima: siapa menyerahkan dan siapa menerima di tiap titik | P1 |

### 7.9 Pemeriksaan Akhir Sebelum Kirim ke Buyer (dilakukan di bagian sample)

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| P-01 | Baju sample jadi difoto di meja pemeriksaan (alas rata, pencahayaan tetap), lalu sistem membaca semua barcode label | P0 |
| P-02 | Memastikan semua label wajib di Sample Request ada (hangtag, care label, price ticket) | P0 |
| P-03 | UPC dan ukuran tiap label sesuai style, warna, dan ukuran yang diminta | P0 |
| P-04 | Ukuran pada hangtag sama dengan care label | P1 |
| P-05 | Teks dan harga sesuai layout approved | P1 |
| P-06 | Hasil LULUS atau GAGAL. Sample tidak dapat ditandai siap kirim sebelum LULUS | P0 |
| P-07 | Jika label tidak terbaca (kusut atau tertutup lipatan), petugas meratakan lalu memotret ulang atau memakai scanner genggam, dan dicatat sebagai pemeriksaan manual | P0 |
| P-08 | Foto bukti disimpan dan dapat dilampirkan ke pengiriman buyer | P1 |
| P-09 | Nomor resi atau packing list sample hanya dapat dibuat setelah LULUS (bila terhubung ke sistem lain) | P2 |

### 7.10 Strategi Sampling untuk Jumlah Label Besar

Titik 1 tidak memindai setiap lembar. Petugas memindai beberapa titik per boks atau gulungan (atas, tengah, bawah), dengan jumlah sampel mengikuti tabel AQL (D-05). Satu UPC berlaku per ukuran dan warna, jadi pemeriksaan difokuskan pada isi campuran dan salah ukuran, bukan menghitung lembar. Jumlah dihitung dengan mesin hitung atau manual, lalu diinput ke sistem. Scan 100% hanya untuk kasus yang diwajibkan buyer.

### 7.11 Aplikasi Mobile (Ponsel)

Saat ini sistem dipakai di ponsel karyawan, dan perusahaan berencana mengajukan ponsel perusahaan. Karena ponsel pribadi belum dikelola perusahaan, data dan foto tidak boleh tersimpan di ponsel, dan akses hanya lewat login per pengguna.

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| MB-01 | Aplikasi web responsif (PWA) yang berjalan di browser ponsel dan komputer, tanpa instal dari app store | P0 |
| MB-02 | Kamera ponsel dipakai langsung dari halaman scan, dengan bingkai panduan dan penolakan otomatis untuk foto buram atau gelap | P0 |
| MB-03 | Barcode dibaca di ponsel. OCR, pembandingan layout, dan penyimpanan bukti diproses di server | P1 |
| MB-04 | Mode offline: hasil scan disimpan sementara dan disinkronkan saat jaringan kembali, ditandai belum diverifikasi server | P1 |
| MB-05 | Foto bukti langsung dikirim ke server dan tidak disimpan di galeri ponsel. Ponsel pribadi hanya boleh dipakai untuk scan, tanpa menyimpan gambar | P0 |
| MB-06 | Login per pengguna, sesi berakhir otomatis, akses dapat dicabut per pengguna dan per perangkat | P0 |
| MB-07 | Panduan posisi dan jarak, serta dukungan dudukan ponsel di meja pemeriksaan akhir | P1 |
| MB-08 | Daftar ponsel dan browser yang didukung, diuji pada ponsel yang benar-benar dipakai sebelum rilis | P0 |
| MB-09 | Akses tidak terikat ponsel tertentu, sehingga perpindahan ke ponsel perusahaan hanya perlu pendaftaran perangkat oleh admin | P1 |
| MB-10 | Akses lewat HTTPS dengan sertifikat valid (diperlukan agar kamera dapat dipakai di browser), termasuk untuk jaringan internal | P0 |
| MB-11 | Halaman sensitif tidak disimpan di cache browser, sesi pendek, dan nama pengguna ditampilkan sebagai watermark pada layar scan. Kontrol perangkat penuh (MDM) tersedia setelah ponsel perusahaan dipakai | P1 |

### 7.12 Master Data Berversi dan Revisi PO

Purchasing menyampaikan bahwa satu PO bisa direvisi dan dipesan beberapa kali, dan satu PO memiliki banyak jenis label serta varian (misalnya pasar US dan internasional, atau beberapa produk dalam satu style).

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| M-05 | Master data per PO memiliki nomor revisi dan tanggal. Impor Excel baru membuat revisi baru dan tidak menimpa revisi lama | P0 |
| M-06 | Pemeriksaan selalu memakai revisi aktif. Label dengan UPC dari revisi lama ditandai "revisi lama" | P0 |
| M-07 | Satu PO dapat memiliki banyak jenis label dan varian. Sistem mengelompokkannya per kode item, jenis label, dan pasar | P0 |
| M-08 | Hasil pemeriksaan menyimpan revisi master data yang dipakai | P0 |
| M-09 | Sistem membandingkan dua revisi (UPC, ukuran, warna, jumlah yang berubah) dan menampilkan perubahannya sebelum revisi baru diaktifkan | P1 |
| M-10 | File layout approved (PDF) dihubungkan ke kode item dan revisinya | P1 |

### 7.13 Laporan untuk Buyer

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| R-06 | Ekspor laporan dalam Excel dan PDF, siap diunggah oleh marketing ke portal buyer | P0 |
| R-07 | Format laporan dapat diatur per buyer | P1 |
| R-08 | Integrasi langsung ke portal buyer tidak diperlukan (unggah manual) | Di luar cakupan |

### 7.14 Temuan dari 13 File Excel Contoh (Order Form Label)

Contoh berasal dari order form Carter's yang dikirim ke supplier label (Avery Dennison), untuk style 1W923110, warna IVY, PO 19162854. Temuan dan dampaknya:

| Temuan | Dampak pada sistem |
| --- | --- |
| Struktur kolom berbeda untuk tiap jenis label, dan posisi baris judul juga berbeda | Perlu adapter impor per buyer dan jenis label, bukan satu template tunggal |
| Kolom yang sama muncul di banyak file: PO, style, warna, ukuran, musim, VIN, quarter, COO, jumlah | Disimpan sebagai data inti per baris. Kolom lain disimpan sebagai atribut tambahan per jenis label |
| File contoh tidak memuat UPC atau nomor barcode | Yang dicocokkan adalah data pada order form (style, warna, ukuran, PO, VIN, quarter, COO, komposisi serat, nomor lisensi). Sumber UPC harus ditentukan |
| Komposisi serat berbeda antar produk (Cardigan 100% Cotton, Bodysuit 60% Cotton 40% Polyester) | Pemeriksaan teks komposisi serat pada care label menangkap label yang tertukar antar produk |
| Jumlah per ukuran berbeda antar jenis label dan antar pasar (hangtag US total 15.010 pcs, care label international dipecah menjadi INB dan INH) | Rekap kedatangan dihitung per jenis label, ukuran, dan pasar |
| Sebagian sel berisi "#N/A" atau "Please select", dan sebagian sel komposisi kosong | Validasi impor menandai sel kosong atau error dan menahan aktivasi sampai dikoreksi |
| Ada lebih dari satu buyer (Joe Fresh dan Carter's) dengan format berbeda | Master data mengenal buyer, dan adapter dibuat per buyer |
| Ada sheet tersembunyi (Glossary, Sheet2) yang bukan data pesanan | Impor hanya membaca sheet yang terlihat |

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| M-11 | Adapter impor per buyer dan jenis label. Pengguna memilih buyer dan jenis label saat impor | P0 |
| M-12 | Dukungan impor Excel dan PDF awal untuk Hangtag US, Hangtag International, Care Label, dan Care Label International. Pembacaan care label lewat kamera menyusul bersama OCR (F-07) | P0 |
| M-13 | Dukungan berikutnya untuk Main Label, Fire Label, HTL Label, Sticker Ecom US, dan Sticker Ecom INB | P1 |
| M-14 | Judul kolom dicari otomatis, dan hanya sheet yang terlihat yang dibaca | P1 |
| M-15 | Pemeriksaan teks komposisi serat dan negara asal pada care label lewat OCR | P1 |

### 7.15 Layout Approval PDF sebagai Sumber Acuan

Tiga PDF contoh dari Avery Dennison diperiksa: Layout Approval hangtag international (CKT124058-RFID), MAP care label Bodysuit (GCL127359), dan proof HTL label (CXT127422-429C). Temuan dan dampaknya:

| Temuan | Dampak pada sistem |
| --- | --- |
| Layout Approval hangtag memuat nomor UPC per ukuran, jumlah per SKU, style, warna, musim, COO, dan nomor lisensi OEKO-TEX, dan teksnya dapat diekstrak otomatis dari PDF | File ini menjadi sumber acuan UPC. Impor tidak perlu mengetik ulang |
| Ketujuh UPC pada hangtag contoh lolos validasi check digit UPC-A, dan jumlah per SKU sesuai dengan Excel order form untuk ukuran yang dibandingkan | Impor dapat memvalidasi UPC dan mencocokkan PDF dengan Excel secara otomatis |
| PDF MAP care label tidak memiliki lapisan teks (hasil gambar atau outline). Pada proof ini nomor UPC hanya tercetak sebagai teks kecil, bukan barcode grafis | Perlu OCR saat impor, dan verifikasi manusia pada impor pertama. Pembacaan label nyata lewat kamera perlu resolusi tinggi atau jarak dekat |
| Proof HTL label tidak memuat barcode. Yang tertera adalah kode teks per ukuran (misalnya CXT127422-429C-ID-3m) dan teks Made in Indonesia dalam tiga bahasa | Pemeriksaan HTL berbasis pembacaan teks (OCR), bukan barcode |
| Penulisan ukuran berbeda antar dokumen (PRE, p, pre, NB, nb, 3M, 3m) | Perlu tabel normalisasi ukuran |
| Setiap PDF membawa tanggal dan versi (misalnya Date 16/07/2026, kode revisi R) | Simpan file asli, tanggal, versi, dan hash sebagai bagian dari revisi master data |

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| L-01 | Impor PDF Layout Approval: ekstrak UPC, ukuran, jumlah per SKU, style, warna, dan teks tetap dari lapisan teks | P0 |
| L-02 | Validasi check digit UPC-A saat impor, dan tandai UPC ganda | P0 |
| L-03 | Tabel normalisasi ukuran (PRE, p, pre dan seterusnya) | P0 |
| L-04 | Simpan file layout asli beserta tanggal, versi, dan hash, terhubung ke revisi master data | P0 |
| L-05 | Cocokkan Excel order form dengan Layout Approval (style, warna, ukuran, jumlah per SKU) sebelum label datang, dan tandai selisih | P1 |
| L-06 | OCR untuk PDF tanpa lapisan teks, dengan konfirmasi manusia pada impor pertama | P1 |
| L-07 | Aturan lintas label: UPC per ukuran pada hangtag dan care label untuk style yang sama harus konsisten, bila buyer memakai UPC yang sama (perlu diverifikasi dengan lebih banyak contoh) | P1 |
| L-08 | Purchasing mengunggah Excel order form dan PDF Layout Approval. Revisi baru berstatus Menunggu aktivasi | P0 |
| L-09 | Marketing mengonfirmasi dan mengaktifkan revisi sebelum dipakai untuk pemeriksaan (sudah dikonfirmasi) | P0 |

## 8. Kebutuhan Non-Fungsional

- **Kecepatan:** hasil per sampel tampil kurang dari 3 detik setelah gambar diambil, sehingga total dari label di depan kamera sampai hasil tampil di bawah 5 detik (bagian 3).
- **Kemudahan:** petugas gudang dapat memakai sistem setelah pelatihan singkat (maksimal 30 menit). Teks besar, warna kontras, bunyi berbeda untuk OK dan NG.
- **Keandalan:** jaringan tersedia di area gudang dan sample, jadi MVP membutuhkan koneksi. Mode offline (MB-04) hanya cadangan untuk gangguan singkat dan menyusul sebagai P1.
- **Keakuratan:** pembacaan barcode diuji pada kondisi pencahayaan gudang nyata sebelum peluncuran.
- **Keamanan data:** akses berdasarkan peran, cadangan harian, dan satu nilai masa simpan bukti untuk semua buyer: 5 tahun (sudah ditetapkan). Setelah masa simpan, data diarsipkan atau dihapus oleh admin dengan catatan audit.
- **Bahasa:** antarmuka Bahasa Indonesia. Istilah teknis label tetap dalam bahasa aslinya.

## 9. Perangkat Keras (Satu Stasiun)

| Komponen | Spesifikasi usulan |
| --- | --- |
| Kamera | USB 8 sampai 12 MP dengan autofocus, atau kamera industri bila diperlukan |
| Pencahayaan | Ring light LED dan alas matte abu-abu atau hitam, dengan penutup untuk memblokir cahaya luar |
| Dudukan | Tiang tetap yang menghadap ke bawah, tinggi dapat diatur |
| Komputer | PC atau laptop biasa (GPU tidak wajib untuk versi 1) |
| Layar dan speaker | Monitor besar yang terlihat dari jarak jauh dan speaker kecil |
| Cadangan | Scanner barcode genggam untuk boks besar yang sulit dipindahkan |
| Opsional | Timbangan digital atau mesin hitung label yang terhubung ke sistem, printer label |
| Ponsel | Ponsel karyawan (saat ini) dan ponsel perusahaan (rencana) dengan autofocus dan browser modern, dilengkapi dudukan ponsel di meja pemeriksaan akhir |

Pencahayaan yang konsisten lebih berpengaruh terhadap akurasi daripada resolusi kamera.

## 10. Arsitektur Teknis (Usulan)

- **Aplikasi:** Python dengan FastAPI untuk layanan, dan antarmuka web responsif (PWA) yang berjalan di ponsel dan komputer. Streamlit hanya cocok untuk prototipe internal.
- **Pengolahan gambar:** OpenCV untuk deteksi gambar stabil dan pembandingan visual, ZXing-cpp atau pyzbar untuk barcode, PaddleOCR untuk teks.
- **Database:** PostgreSQL sejak awal, karena sistem diakses banyak pengguna dari ponsel dan komputer, menyimpan revisi master data, dan menjadi arsip jangka panjang.
- **Penyimpanan foto:** folder lokal terstruktur per PO, dengan cadangan berkala.
- **Laporan:** pembuatan PDF dan Excel dari data pemeriksaan.

Tim pengembang bebas mengganti teknologi selama kebutuhan di atas terpenuhi.

Tabel berikut merangkum pilihan teknologi yang diperbarui sesuai kebutuhan ponsel, revisi master data, dan impor PDF dan Excel. Semuanya usulan, bukan keharusan.

| Lapisan | Pilihan | Alasan |
| --- | --- | --- |
| Bahasa backend | Python 3 | Ekosistem lengkap untuk gambar, OCR, PDF, dan Excel |
| Framework backend | FastAPI | API untuk aplikasi web di ponsel dan komputer |
| Frontend | Aplikasi web responsif (PWA) dengan React atau Vue | Berjalan di ponsel dan komputer tanpa app store |
| Barcode di ponsel | Pustaka JavaScript seperti ZXing-js atau html5-qrcode | Dukungan pembacaan barcode bawaan browser tidak seragam di semua ponsel |
| Gambar dan barcode di server | OpenCV, ZXing-cpp atau pyzbar | Verifikasi ulang dan pembandingan visual |
| OCR | PaddleOCR (alternatif Tesseract) | Membaca komposisi serat, COO, kode HTL, dan UPC yang tercetak sebagai teks |
| Pembaca PDF | PyMuPDF atau pdfplumber | Ekstrak UPC dan teks dari Layout Approval |
| Pembaca Excel | openpyxl dan pandas | Impor order form dan ekspor laporan |
| Database | PostgreSQL | Banyak pengguna, revisi, arsip jangka panjang |
| Penyimpanan file | Berkas terstruktur per PO atau object storage (misalnya MinIO), dengan cadangan | Foto bukti, PDF layout, dan laporan |
| Server dan keamanan | Docker, reverse proxy (Nginx atau Caddy) dengan HTTPS, login per pengguna | Kamera di browser mewajibkan HTTPS, akses per peran |

## 11. Model Data (Garis Besar)

| Entitas | Atribut utama |
| --- | --- |
| Supplier | id, nama |
| PO | nomor PO, supplier, tanggal, status |
| Item PO | PO, style, warna, ukuran, UPC, jenis label, jumlah |
| Layout approved | style, jenis label, gambar acuan, teks acuan, versi, tanggal approve |
| Penerimaan | id, PO, petugas, waktu mulai dan selesai, keputusan, catatan |
| Sampel | penerimaan, boks, foto, UPC terbaca, teks terbaca, hasil per aturan, waktu |
| Pengguna | id, nama, peran |
| Log audit | pengguna, aksi, objek, waktu |

## 12. Rencana Rilis

| Tahap | Cakupan | Perkiraan |
| --- | --- | --- |
| MVP | Dimulai di gudang dan bagian sample, untuk label berbarcode (hangtag). Care label dan HTL yang berbasis teks menyusul bersama OCR di Tahap 2: Sample Request digital, penerimaan gudang (V-01, V-02, V-04, V-06, V-07, V-09), pengeluaran label, konfirmasi penerimaan di bagian sample (S-06), pemeriksaan akhir baju sample (P-01, P-02, P-03, P-06, P-07), keputusan, laporan dasar dengan foto | 4 sampai 6 minggu |
| Tahap 2 | OCR, pembandingan layout approved, kantong berkode (QR), notifikasi, dashboard, AQL | 4 sampai 6 minggu |
| Tahap 3 | Perluasan ke produksi massal, RFID, QR, stasiun tambahan, penghubung mesin hitung | Menyesuaikan kebutuhan |
| Persiapan (sebelum MVP) | Purchasing mengumpulkan data baseline kasus label salah. Foto label asli untuk uji dikumpulkan, dan pemilik produk ditetapkan | 1 sampai 2 minggu |

Perkiraan waktu bersifat kasar dan bergantung pada ukuran tim serta ketersediaan master data.

## 13. Pengujian dan Penerimaan

- Kumpulkan minimal 200 sampel label nyata dari berbagai supplier, termasuk contoh salah (ukuran tertukar, warna salah, boks campuran, barcode rusak atau buram).
- Uji di area gudang sebenarnya pada beberapa kondisi pencahayaan.
- Kriteria lulus MVP: tidak ada label salah yang lolos pada set uji, tingkat alarm palsu di bawah 5%, dan waktu per sampel sesuai target. Untuk pembandingan visual (F-08), semua kesalahan yang sengaja dibuat pada set uji (teks bergeser, logo atau warna salah) harus ditandai Gagal atau Perlu tinjau manusia.
- Uji coba paralel 2 minggu: pengecekan manual dan sistem berjalan bersamaan, lalu hasilnya dibandingkan.

## 14. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Barcode kecil, buram, atau tercetak buruk | Gagal baca | Kamera autofocus, pencahayaan terkontrol, tombol manual dan scanner cadangan |
| Master data tidak lengkap atau salah | Hasil verifikasi keliru | Validasi saat impor, pemilik data yang jelas, riwayat perubahan |
| Petugas melewati sistem | Pemeriksaan tidak konsisten | Penerimaan tidak dapat diselesaikan tanpa melewati V-09, laporan wajib |
| Alarm palsu terlalu banyak | Petugas tidak percaya sistem | Ambang batas disetel dari data uji, jalur koreksi oleh supervisor |
| Supplier mengubah layout tanpa pemberitahuan | Pembandingan visual gagal | Versi layout approved, proses persetujuan perubahan |
| Kondisi gudang berdebu dan pencahayaan berubah | Akurasi turun | Kotak penutup cahaya, pembersihan lensa terjadwal |
| Ponsel pribadi karyawan tidak seragam dan tidak dikelola perusahaan | Pembacaan tidak konsisten, data berisiko bocor | Uji pada ponsel yang dipakai, tidak menyimpan data di ponsel, login per pengguna, lalu pindah ke ponsel perusahaan |
| Foto dari ponsel buram atau goyang | Gagal baca, pemeriksaan ulang | Bingkai panduan, penolakan foto buram, dudukan ponsel untuk pemeriksaan akhir |
| Wi-Fi di gudang atau marketing tidak stabil | Hasil scan hilang | Mode offline dengan sinkronisasi (MB-04) |
| Data atau foto bocor dari ponsel (screenshot, cache browser, ponsel hilang) | Layout dan data buyer yang belum rilis bocor | Foto langsung diunggah dan tidak disimpan di perangkat, cache dinonaktifkan, sesi pendek, logout jarak jauh, watermark nama pengguna (MB-05, MB-06, MB-11). Screenshot tidak dapat dicegah sepenuhnya di browser, jadi kontrol penuh baru tersedia lewat MDM pada ponsel perusahaan |

## 15. Pertanyaan Terbuka

1. Pemilik produk: pada jawaban sebelumnya disebut buyer. Mohon dipastikan siapa orang atau jabatan internal yang memutuskan prioritas dan perubahan PRD ini.
2. Berapa order sample per minggu (jumlah per order sudah diketahui: di atas 2 pcs).
3. Apakah semua label wajib (hangtag, care label, HTL) harus terpasang pada setiap sample, atau tergantung buyer.
4. Nilai AQL dan tingkat inspeksi spesifik per buyer (ditetapkan QC bersama marketing).
5. Apakah pengingat berkala sebelum eskalasi 1 bulan diperlukan, dan seberapa sering.

## 16. Keputusan dan Asumsi dari Diskusi

| Topik | Jawaban | Dampak pada PRD |
| --- | --- | --- |
| Master data | Sudah ada di Excel, dimiliki purchasing dan marketing | MVP mengimpor Excel. Kolom dibagi per pemilik, ada validasi saat impor, dan versi tiap impor dicatat |
| Volume label | Bervariasi | Dirancang untuk minggu tersibuk. Mulai dengan satu stasiun, tambah bila antrean menumpuk |
| Buyer | Mewajibkan laporan dan bukti | Laporan dan foto bukti menjadi P0 (R-01). Format dan masa simpan perlu dikonfirmasi per buyer |
| Jaringan dan komputer | Tersedia | Mode offline tetap sebagai cadangan (P1) |
| Keputusan TAHAN dan TOLAK | Marketing | D-03 diubah, marketing menjadi pemegang keputusan |
| Integrasi ERP | Tidak diperlukan | Dikeluarkan dari rencana, cukup impor dan ekspor Excel |
| Hitung jumlah | Mesin hitung atau manual | Jumlah diinput manual (V-10), penghubung mesin hitung menyusul |
| Stasiun awal | Gudang dan bagian sample | MVP dimulai di dua tempat ini |
| Perangkat | Ponsel karyawan sekarang, ponsel perusahaan nanti | Lihat 7.11 |
| Persetujuan LULUS | Marketing menyetujui sebelum sample dikirim | Status Lulus periksa membutuhkan persetujuan marketing sebelum Terkirim |
| Format laporan buyer | Excel dan PDF. Beberapa buyer punya portal resmi, cukup diunggah | Ekspor Excel dan PDF siap unggah (7.13), tanpa integrasi ke portal |
| Revisi PO | Satu PO bisa direvisi dan dipesan beberapa kali | Master data berversi (7.12) |
| Unggah Layout Approval | Purchasing | Purchasing mengunggah Excel dan PDF. Setiap unggahan membuat revisi baru (7.12, 7.15) |
| Lokasi pemeriksaan akhir | Di bagian sample, untuk baju sample yang akan dikirim | Titik 4 dijalankan oleh bagian sample, hasilnya diteruskan ke marketing |
| Volume PO | Bisa sangat banyak, tergantung buyer | Dirancang untuk volume tinggi. Beban kerja per stasiun dan jumlah stasiun ditinjau setelah masa uji |
| Masa simpan bukti | Panjang | Penyimpanan foto dan laporan dirancang untuk arsip jangka panjang. Jumlah tahun pasti dan kapasitas penyimpanan perlu ditetapkan |
| Cakupan MVP | Disetujui: hangtag berbarcode lebih dulu | Care label dan HTL berbasis teks menyusul bersama OCR di Tahap 2 |
| Masa simpan bukti (ditetapkan) | 5 tahun | Berlaku untuk semua buyer. Kapasitas penyimpanan dihitung untuk 5 tahun |
| Tingkat AQL | Ditetapkan QC bersama marketing | D-05: nilai dapat diatur per buyer |
| Batas eskalasi TAHAN | 1 bulan | D-06: eskalasi ke atasan setelah 30 hari. Pengingat berkala sebelum itu dapat diatur admin |
| Data baseline | Dikumpulkan purchasing | Tugas persiapan sebelum MVP (bagian 3 dan 12) |
| Sample per order | Di atas 2 pcs | Pemeriksaan 100% per potong tetap berlaku |
| Label pada sample | Dijahit | Label terjahit bisa kusut atau tertutup lipatan, jadi P-07 dan meja pemeriksaan penting |
| Layout approved | Diberikan buyer | Menjadi acuan pemeriksaan, diunggah purchasing (7.15) |
| Ponsel pribadi | Boleh untuk scan saja, tanpa menyimpan gambar di ponsel | MB-05: tidak ada unduh atau simpan foto di ponsel |

## 17. Antarmuka Pengguna

Mockup visual lengkap (layar desktop dan ponsel): https://claude.ai/artifact/S9ka9YCNV62Q9aWrDb1wLz. Bagian ini merangkum tiap layar, peran yang memakainya, dan kebutuhan yang dilayani. Data pada mockup hanya contoh.

### 17.1 Prinsip Antarmuka

- Hasil pemeriksaan ditampilkan besar dengan warna dan bunyi berbeda (hijau OK, merah NG), disertai alasan singkat.
- Satu tindakan utama per layar, dengan teks besar dan tombol yang mudah ditekan di ponsel.
- Menu mengikuti peran. Pengguna hanya melihat yang boleh ia lakukan.
- Di ponsel pribadi, aplikasi hanya untuk scan. Tidak ada unduh atau simpan foto di ponsel.
- Keputusan TAHAN dan TOLAK hanya tersedia bagi marketing. Petugas lain mengusulkan.

### 17.2 Daftar Layar

| ID | Layar | Pengguna | Isi utama | Kebutuhan terkait |
| --- | --- | --- | --- | --- |
| UI-01 | Login | Semua | Nama pengguna, kata sandi, tombol Masuk, catatan sesi berakhir otomatis | U-01, MB-06 |
| UI-02 | Beranda petugas (ponsel) | Petugas gudang dan sample | Tombol Scan label, daftar tugas (Sample Request menunggu) beserta statusnya | S-02, S-04, S-06 |
| UI-03 | Scan dan hasil | Petugas gudang dan sample | Bingkai kamera, hasil OK atau NG, daftar pemeriksaan, rekap per ukuran | F-01 sampai F-05, V-01 sampai V-09 |
| UI-04 | Pemeriksaan akhir sample (ponsel) | Petugas sample | Hasil per label (hangtag, care label, price ticket), tombol Foto ulang dan Siap kirim (aktif setelah LULUS) | P-01 sampai P-08 |
| UI-05 | Sample Request | Marketing, gudang, sample | Daftar permintaan, form pembuatan, alur status, keputusan LULUS, TAHAN, TOLAK oleh marketing | S-01 sampai S-07, D-03, D-06 |
| UI-06 | Impor master data dan revisi | Purchasing, marketing | Unggah Excel dan PDF Layout Approval, hasil validasi, perbandingan revisi, aktivasi oleh marketing | M-01, M-05 sampai M-15, L-01 sampai L-09 |
| UI-07 | Dashboard admin | Admin, marketing, QC | Ringkasan pemeriksaan, kesalahan per supplier, kasus TAHAN menunggu, ekspor laporan | R-01, R-04, D-06 |
| UI-08 | Pengguna, perangkat, dan pengaturan | Admin | Daftar pengguna dan peran, perangkat terdaftar, pengaturan AQL, masa simpan, eskalasi TAHAN | U-01, MB-06, MB-09, D-05 |
| UI-09 | Laporan dan log audit | Marketing, purchasing, QC, admin | Pencarian riwayat, ekspor Excel dan PDF, log perubahan. Belum dibuat mockup-nya | R-01, R-02, R-06, U-02 |

### 17.3 Akses Menu per Peran

| Menu | Petugas gudang | Petugas sample | Marketing | Purchasing | QC | Admin |
| --- | --- | --- | --- | --- | --- | --- |
| Beranda | Ya | Ya | Ya | Ya | Ya | Ya |
| Scan | Ya | Ya | Tidak | Tidak | Ya | Tidak |
| Sample Request | Keluarkan label | Terima dan periksa | Buat dan putuskan | Lihat | Lihat | Lihat |
| PO dan revisi | Lihat | Lihat | Aktifkan revisi | Unggah | Lihat | Lihat |
| Laporan | Tidak | Tidak | Ya | Ya | Ya | Ya |
| Dashboard | Tidak | Tidak | Ya | Tidak | Ya | Ya |
| Pengguna dan pengaturan | Tidak | Tidak | Tidak | Tidak | Tidak | Ya |

### 17.4 Alur Navigasi

Login, lalu Beranda sesuai peran. Dari Beranda petugas: Scan, lalu Hasil, lalu Rekap, lalu usulan keputusan ke marketing. Dari menu Sample Request: pembuatan oleh marketing, pengeluaran oleh gudang, penerimaan dan pemeriksaan akhir oleh bagian sample, lalu persetujuan LULUS oleh marketing. Purchasing memulai dari PO dan revisi: unggah Excel dan PDF, periksa hasil validasi, minta aktivasi. Admin memantau Dashboard dan mengatur pengguna serta parameter.

## 18. Riwayat Revisi Dokumen

| Versi | Tanggal | Perubahan |
| --- | --- | --- |
| 0.1 | 7 November 2026 | Draf awal: verifikasi label di penerimaan gudang |
| 0.2 | 9 November 2026 | Cakupan diperluas ke alur sample (empat titik), Sample Request digital, revisi PO, Layout Approval, aplikasi mobile, temuan dari file Excel dan PDF contoh. ID kebutuhan dirapikan (MB-xx untuk mobile, M-xx untuk master data). Pertanyaan terbuka dirangkum di bagian 15, keputusan di bagian 16 |
| 0.3 | 9 November 2026 | Jawaban pertanyaan terbuka dicatat (masa simpan 5 tahun, eskalasi TAHAN 1 bulan, MVP hangtag, ponsel pribadi hanya scan). Ditambah bagian 17 Antarmuka Pengguna |

Penulis draf: Claude. Peninjau dan pemilik produk: belum ditetapkan.
