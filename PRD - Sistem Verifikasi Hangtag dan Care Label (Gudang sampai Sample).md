# PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample)

Versi 0.1 | Status: Draft | Pemilik produk: (belum ditentukan) | Tanggal: 7 November 2026

## 1. Ringkasan

Sistem ini memverifikasi hangtag, price ticket, dan care label di seluruh alur sample, mulai dari kedatangan di gudang accessories, pengeluaran ke marketing, penerimaan di bagian sample, sampai pemeriksaan akhir sebelum sample dikirim ke buyer, menggunakan kamera yang otomatis mengambil dan membaca label. Hasil pembacaan dicocokkan dengan data PO dan layout yang sudah di-approve, lalu sistem memberi keputusan TERIMA, TAHAN, atau TOLAK beserta bukti foto. Sistem menggantikan Arrival Material Card tulisan tangan dan pengecekan visual manual.

## 2. Latar Belakang dan Masalah

- Pengecekan kedatangan dilakukan manual (centang tangan dan tanda tangan di Arrival Material Card), sehingga rawan salah, terlewat, dan sulit ditelusuri.
- Label salah (ukuran tertukar, warna tidak sesuai PO, layout berbeda dari yang di-approve, boks berisi campuran) sering baru ketahuan setelah masuk produksi atau bahkan setelah terjahit.
- Tidak ada bukti foto dan riwayat yang kuat untuk klaim ke supplier.
- Contoh data nyata: style S7WR079911 (Joe Fresh) memiliki UPC berbeda untuk setiap kombinasi ukuran dan warna. Satu kesalahan UPC berarti satu ukuran atau warna salah.

- Alur sample melewati empat serah terima tanpa verifikasi (purchasing ke gudang, gudang ke marketing, marketing ke bagian sample, marketing ke buyer), sehingga kesalahan di satu tahap terbawa sampai ke buyer.
- Sample yang sudah jadi tidak diperiksa oleh marketing sebelum dikirim ke buyer untuk approval.
- Permintaan label dari marketing ke gudang berupa tulisan atau chat lisan, sehingga datanya tidak seragam dan mudah salah paham.

## 3. Tujuan dan Metrik Keberhasilan

| Tujuan | Metrik | Target awal |
| --- | --- | --- |
| Mengurangi label salah yang lolos ke produksi | Jumlah kasus label salah yang terdeteksi setelah penerimaan | Turun minimal 80% dalam 3 bulan |
| Mempercepat pemeriksaan | Waktu per sampel (gambar diambil sampai hasil tampil) | Kurang dari 3 detik |
| Ketelusuran | Persentase penerimaan yang memiliki foto bukti dan log | 100% |
| Akurasi pembacaan | Akurasi decode barcode pada sampel uji | Minimal 99% |
| Adopsi | Penerimaan label yang dicatat lewat sistem | 100% PO label setelah 1 bulan |
| Sample dengan label salah yang terkirim ke buyer | Jumlah per bulan | 0 |

Target di atas adalah usulan awal dan perlu disesuaikan dengan data kesalahan saat ini.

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

## 6. Alur Pengguna Utama

1. Petugas login, lalu memilih PO atau memindai barcode surat jalan.
2. Sistem menampilkan daftar yang diharapkan: style, warna, ukuran, UPC, jenis label, dan jumlah per ukuran.
3. Petugas mengambil sampel dari tiap boks atau gulungan (beberapa titik) dan mendekatkan label ke kamera.
4. Kamera mendeteksi label yang stabil, mengambil gambar otomatis, lalu sistem membaca barcode dan teks.
5. Sistem membandingkan hasil dengan PO dan layout approved, lalu menampilkan hasil per sampel (hijau atau merah) beserta alasannya, disertai bunyi.
6. Rekap per ukuran diperbarui. Petugas mengulang sampai semua ukuran dan boks di PO diperiksa.
7. Petugas memasukkan hasil hitung atau timbang jumlah per ukuran.
8. Sistem menyarankan keputusan (TERIMA, TAHAN, atau TOLAK). Supervisor gudang mengonfirmasi TERIMA. Keputusan TAHAN dan TOLAK diambil marketing (D-03).
9. Sistem membuat laporan penerimaan (PDF dan Excel) dan mengirim notifikasi jika TAHAN atau TOLAK.

### Alur Sample dan Empat Titik Pemeriksaan

Alur sample melewati empat serah terima tanpa verifikasi. Sistem memasang pemeriksaan di tiap serah terima, dengan titik 4 sebagai pintu terakhir yang menangkap kesalahan dari tahap mana pun.

| Titik | Serah terima | Yang diperiksa | Prioritas |
| --- | --- | --- | --- |
| 1. Penerimaan | Supplier ke gudang accessories | Label sesuai PO (style, warna, ukuran, UPC) dan isi boks tidak campur. Alur lengkapnya di atas | P0 |
| 2. Pengeluaran | Gudang ke marketing | Label yang dikeluarkan sesuai Sample Request, dikemas dalam kantong berkode | P0 |
| 3. Penerimaan sample | Marketing ke bagian sample | Kantong label sesuai Sample Request, dikonfirmasi dengan scan kode kantong | P1 |
| 4. Pemeriksaan akhir | Bagian sample ke marketing, sebelum dikirim ke buyer | Baju sample jadi: semua label terpasang, UPC dan ukuran sesuai order, teks sesuai layout approved | P0 |

Jumlah sample kecil, jadi titik 2 sampai 4 diperiksa 100% per potong. Titik 1 memakai sampling karena jumlah label besar (lihat 7.10).

Permintaan label dari marketing saat ini berupa tulisan atau chat, sehingga datanya tidak seragam. Sistem menggantikannya dengan Sample Request digital berisi style, warna, ukuran, jumlah sample, dan daftar label wajib. Titik 2, 3, dan 4 memakai data yang sama, jadi tidak ada lagi versi yang berbeda antar bagian.

## 7. Kebutuhan Fungsional

Prioritas: P0 = wajib untuk MVP, P1 = tahap berikutnya, P2 = opsional.

> **Lingkup MVP (diputuskan):** MVP hanya memverifikasi label berbarcode (V-01 sampai V-07), yaitu hangtag Joe Fresh dan hangtag Carter's. Care label dan HTL Carter's yang tidak memiliki barcode (7.15) hanya dapat diverifikasi lewat OCR, sehingga masuk Tahap 2 bersama F-07 dan M-25.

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
| F-08 | Pembandingan visual dengan gambar layout approved (posisi, logo, warna dominan). Ambang kemiripan disetel dari data uji (bagian 13), dengan alarm palsu di bawah 5% | P1 |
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
| D-05 | Mode sampling AQL: sistem menentukan jumlah sampel berdasarkan jumlah PO | P1 |
| D-06 | Status TAHAN yang belum diputuskan marketing dalam batas waktu yang diatur (usulan awal 1 hari kerja) memicu pengingat dan eskalasi ke atasan | P1 |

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
| U-01 | Login dengan peran (petugas gudang, supervisor gudang, QC/merchandiser, purchasing, marketing, bagian sample, admin) | P0 |
| U-02 | Log audit untuk setiap pemeriksaan, keputusan, dan perubahan master data | P0 |
| U-03 | Hasil dan foto tidak dapat diubah setelah penerimaan diselesaikan (koreksi dicatat sebagai revisi) | P0 |

### 7.8 Sample Request dan Serah Terima

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| S-01 | Marketing membuat Sample Request digital (style, warna, ukuran, jumlah, buyer, daftar label wajib, tanggal kirim) dengan data dari master data | P0 |
| S-02 | Gudang melihat permintaan dan mengeluarkan label. Setiap pengeluaran dicatat (siapa, kapan, UPC, jumlah) dan dicocokkan dengan permintaan | P0 |
| S-03 | Permintaan yang datang lewat chat dimasukkan lewat form singkat, dan perubahan permintaan tercatat | P0 |
| S-04 | Status Sample Request: Diminta, Label dikeluarkan, Diterima sample, Sample selesai, Lulus periksa, Terkirim | P0 |
| S-05 | Cetak kode (QR) untuk kantong label yang terhubung ke Sample Request | P1 |
| S-06 | Bagian sample menerima kantong dengan scan kode dan mengonfirmasi isinya | P1 |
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

Titik 1 tidak memindai setiap lembar. Petugas memindai beberapa titik per boks atau gulungan (atas, tengah, bawah), dengan jumlah sampel mengikuti tabel AQL (D-05), memakai General Inspection Level II, AQL 2.5. Satu UPC berlaku per ukuran dan warna, jadi pemeriksaan difokuskan pada isi campuran dan salah ukuran, bukan menghitung lembar. Jumlah dihitung dengan mesin hitung atau manual, lalu diinput ke sistem. Scan 100% hanya untuk kasus yang diwajibkan buyer.

### 7.11 Aplikasi Mobile (Ponsel)

Saat ini sistem dipakai di ponsel karyawan, dan perusahaan berencana mengajukan ponsel perusahaan. Karena ponsel pribadi belum dikelola perusahaan, data dan foto tidak boleh tersimpan di ponsel, dan akses hanya lewat login per pengguna.

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| MB-05 | Aplikasi web responsif (PWA) yang berjalan di browser ponsel dan komputer, tanpa instal dari app store | P0 |
| MB-06 | Kamera ponsel dipakai langsung dari halaman scan, dengan bingkai panduan dan penolakan otomatis untuk foto buram atau gelap | P0 |
| MB-07 | Barcode dibaca di ponsel. OCR, pembandingan layout, dan penyimpanan bukti diproses di server | P1 |
| MB-08 | Mode offline: hasil scan disimpan sementara dan disinkronkan saat jaringan kembali, ditandai belum diverifikasi server | P1 |
| MB-09 | Foto bukti langsung dikirim ke server dan tidak disimpan di galeri ponsel | P0 |
| MB-10 | Login per pengguna, sesi berakhir otomatis, akses dapat dicabut per pengguna dan per perangkat | P0 |
| MB-11 | Panduan posisi dan jarak, serta dukungan dudukan ponsel di meja pemeriksaan akhir | P1 |
| MB-12 | Daftar ponsel dan browser yang didukung, diuji pada ponsel yang benar-benar dipakai sebelum rilis | P0 |
| MB-13 | Akses tidak terikat ponsel tertentu, sehingga perpindahan ke ponsel perusahaan hanya perlu pendaftaran perangkat oleh admin | P1 |
| MB-14 | Akses lewat HTTPS dengan sertifikat valid (diperlukan agar kamera dapat dipakai di browser), termasuk untuk jaringan internal | P0 |

### 7.12 Master Data Berversi dan Revisi PO

Purchasing menyampaikan bahwa satu PO bisa direvisi dan dipesan beberapa kali, dan satu PO memiliki banyak jenis label serta varian (misalnya pasar US dan internasional, atau beberapa produk dalam satu style).

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| M-15 | Master data per PO memiliki nomor revisi dan tanggal. Impor Excel baru membuat revisi baru dan tidak menimpa revisi lama | P0 |
| M-16 | Pemeriksaan selalu memakai revisi aktif. Label dengan UPC dari revisi lama ditandai "revisi lama" | P0 |
| M-17 | Satu PO dapat memiliki banyak jenis label dan varian. Sistem mengelompokkannya per kode item, jenis label, dan pasar | P0 |
| M-18 | Hasil pemeriksaan menyimpan revisi master data yang dipakai | P0 |
| M-19 | Sistem membandingkan dua revisi (UPC, ukuran, warna, jumlah yang berubah) dan menampilkan perubahannya sebelum revisi baru diaktifkan | P1 |
| M-20 | File layout approved (PDF) dihubungkan ke kode item dan revisinya | P1 |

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
| M-21 | Adapter impor per buyer dan jenis label. Pengguna memilih buyer dan jenis label saat impor | P0 |
| M-22 | Dukungan awal untuk Hangtag US, Hangtag International, Care Label, dan Care Label International | P0 |
| M-23 | Dukungan berikutnya untuk Main Label, Fire Label, HTL Label, Sticker Ecom US, dan Sticker Ecom INB | P1 |
| M-24 | Judul kolom dicari otomatis, dan hanya sheet yang terlihat yang dibaca | P1 |
| M-25 | Pemeriksaan teks komposisi serat dan negara asal pada care label lewat OCR | P1 |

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

- **Kecepatan:** hasil per sampel tampil kurang dari 3 detik setelah gambar diambil (target awal, sama dengan metrik di bagian 3).
- **Kemudahan:** petugas gudang dapat memakai sistem setelah pelatihan singkat (maksimal 30 menit). Teks besar, warna kontras, bunyi berbeda untuk OK dan NG.
- **Keandalan:** jaringan tersedia di gudang, sehingga mode offline (MB-08, P1) hanya cadangan. Hasil scan ditahan sementara dalam antrean terenkripsi di aplikasi (bukan galeri), lalu disinkronkan dan dihapus dari ponsel setelah terhubung. Ini satu-satunya pengecualian dari MB-09.
- **Keakuratan:** pembacaan barcode diuji pada kondisi pencahayaan gudang nyata sebelum peluncuran.
- **Keamanan data:** akses berdasarkan peran, cadangan harian, dan penyimpanan foto dan laporan jangka panjang. Masa simpan 3 tahun (sesuaikan bila buyer mewajibkan lebih lama).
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
| MVP | Dimulai di gudang dan bagian sample: Sample Request digital, penerimaan gudang (V-01, V-02, V-04, V-06, V-07, V-09), pengeluaran label, pemeriksaan akhir baju sample (P-01, P-02, P-03, P-06, P-07), keputusan, laporan dasar dengan foto, serta impor master data berversi dan Layout Approval (M-15, M-16, L-01 sampai L-04, L-08, L-09) | 4 sampai 6 minggu |
| Tahap 2 | OCR (termasuk verifikasi care label dan HTL Carter's tanpa barcode, F-07 dan M-25), pembandingan layout approved, kantong berkode dan penerimaan di bagian sample, notifikasi, dashboard, AQL | 4 sampai 6 minggu |
| Tahap 3 | Perluasan ke produksi massal, RFID, QR, stasiun tambahan, penghubung mesin hitung | Menyesuaikan kebutuhan |

Perkiraan waktu bersifat kasar dan bergantung pada ukuran tim serta ketersediaan master data.

## 13. Pengujian dan Penerimaan

- Kumpulkan minimal 200 sampel label nyata dari berbagai supplier, termasuk contoh salah (ukuran tertukar, warna salah, boks campuran, barcode rusak atau buram).
- Uji di area gudang sebenarnya pada beberapa kondisi pencahayaan.
- Kriteria lulus MVP: tidak ada label salah yang lolos pada set uji, tingkat alarm palsu di bawah 5%, dan waktu per sampel sesuai target.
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
| Wi-Fi di gudang atau marketing tidak stabil | Hasil scan hilang | Mode offline dengan sinkronisasi (MB-08) |
| Foto bocor lewat screenshot, cache browser, atau ponsel hilang | Data buyer bocor | Larang penyimpanan lokal, bersihkan cache saat sesi berakhir, cabut akses per perangkat (MB-10), dan pertimbangkan MDM saat pindah ke ponsel perusahaan |

## 15. Pertanyaan Terbuka

Pertanyaan yang sudah terjawab ada di bagian 16.

1. Berapa PO label yang diterima per hari dan berapa boks per PO? (volume bervariasi, belum ada angka)
2. Format laporan dan masa simpan bukti apa yang diwajibkan tiap buyer (Joe Fresh, Carter's)?
3. Berapa sample per order dan berapa order sample per minggu?
4. Label pada sample dijahit atau digantung, dan apakah semua label wajib ada pada setiap sample?
5. Apakah buyer memberikan spesifikasi label (tech pack) yang dapat dijadikan layout approved?
6. Apakah ada Excel contoh tambahan untuk memetakan kolom dan membuat template impor, terutama sumber UPC untuk Carter's?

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
| Masa simpan bukti | Panjang | Penyimpanan foto dan laporan dirancang untuk arsip jangka panjang. Masa simpan ditetapkan 3 tahun, kapasitas penyimpanan perlu dihitung |

Pertanyaan yang masih terbuka:

- Terjawab: pemeriksaan akhir (titik 4) dilakukan di bagian sample, lalu hasilnya diteruskan ke marketing.
- Terjawab: volume PO bisa sangat banyak tergantung buyer, jadi sistem dirancang untuk volume tinggi.
- Terjawab: masa simpan bukti 3 tahun.
- Terjawab: ya, marketing mengonfirmasi dan mengaktifkan revisi (L-09).
- Apakah ada Excel contoh yang dapat dipakai untuk memetakan kolom dan membuat template impor?
