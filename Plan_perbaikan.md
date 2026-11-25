# Laporan Analisis Dokumen `docref/` & Rencana Perbaikan Sistem (`Plan_perbaikan.md`)

**Proyek:** LabelCheck — Sistem Verifikasi Hangtag & Care Label (Gudang sampai Sample)  
**Sumber Analisis:** Seluruh dokumen nyata pada folder `docref/` (71 folder style **Joe Fresh** + 90 folder style **Carter's**)  
**Tanggal:** 13 November 2026  

---

## 1. Ringkasan Eksekutif

Berdasarkan pembacaan dan penelusuran mendalam terhadap seluruh dokumen nyata pada folder `docref/`, ditemukan bahwa **alur bisnis dan struktur data di pabrik (PT. Indonesia Victory Garment / Vendor Pro-Hot Enterprise Co., Ltd.) jauh lebih kompleks daripada asumsi awal prototipe sistem** (`1 PO = 1 Style + 1 Color + 1 Jenis Label + 1 File Excel Berisi UPC`).

Secara nyata, 1 *Style / Job Internal* (contoh: `2615-1031` untuk Joe Fresh atau `2615-1018` untuk Carter's) melibatkan:
- **Multi-Buyer PO & Multi-Market:** 1 Job bisa memiliki beberapa nomor PO Buyer berdasarkan negara tujuan (US, Canada, Mexico, dll.) atau gabungan PO untuk efisiensi cetak.
- **Multi-Color & Multi-Garment Set:** 1 PO Joe Fresh memiliki beberapa warna sekaligus (misal `BLACK` dan `BRIGHT WHITE`) dengan UPC berbeda di tiap warna; 1 Set baju Carter's (Top + Pant) memiliki 2 jenis Care Label berbeda (`1A for Top` dan `1B for Pant`).
- **Multi-VPO & Multi-Supplier Trim:** 1 Job dipecah menjadi **6 s/d 9 VPO (Vendor PO)** internal (`1A`, `2A`, `5A`, `1K`, `2K/3K`, `4L`, `6L`, `7L`, `8L`) yang dipesan ke supplier berbeda (**r-pac**, **Nexgen/Trimco**, **Avery Dennison**, dan supplier lokal **PT. Ceka Sukses Abadi**), dengan **jadwal kedatangan bertahap / parsial / reorder**.
- **Perbedaan Sumber UPC:** Pada **Joe Fresh**, UPC tercantum di PO Sheet Loblaw (`Retail UPC`, `Master UPC`, `Case UPC`) serta Packing List supplier, sedangkan order ke r-pac/Nexgen dilakukan di web portal (bukti PNG + PI PDF). Pada **Carter's**, file Excel Call-Out Order Form **sama sekali tidak memiliki kolom UPC**—UPC baru diterbitkan oleh Avery Dennison di **Layout Approval PDF (`PA000*` / `4L-*` / `MAP-*`)**!
- **Label Berbarcode vs Non-Barcode:** Tidak semua label yang diterima gudang memiliki barcode 12 digit yang dapat dipindai scanner (misal Main Label, Size Loop, Hanger Sticker, Carton Sticker, dan Care Label Carter's yang hanya bertuliskan angka teks UPC kecil di bagian belakang tanpa batang barcode).

---

## 2. Analisis Alur & Karakteristik 2 Buyer Utama

### A. Buyer 1: JOE FRESH (Loblaw Inc.)
* **Lokasi Referensi:** `docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/` (71 folder job, mis. `2615-1031`, `2615-1032`, `2615-1113`).
* **Supplier Trim:** **r-pac Hong Kong Ltd.** dan **Nexgen Packaging Ltd. / Trimco Group** (terutama untuk RFID Price Ticket).
* **Dokumen yang Terlibat per Job (Contoh `2615-1031`):**
  1. **PO Sheet Buyer (`PO Sheet/*.pdf`, mis. `4885179368.pdf`):**
     - Memuat Style (`Y0MR080165`), Multi-Color (`0001 BLACK`, `1127 BRIGHT WHITE`), Size (`XS` s/d `XXL`), Qty per SKU, serta **3 level GTIN/UPC**: `Retail UPC` (12 digit, mis. `888582582929`), `Master UPC` (14 digit), dan `Case UPC` (14 digit).
     - Terkadang 2 PO Buyer digabung pada 1 cetakan label (mis. `4885179368 32` + `4885179479 60`).
  2. **BOM (`BOM/Y0MR080165-BOM only-en (4).pdf` - Centric Software):**
     - Mengunci kode artikel label wajib: `JF_PL1219` (Main Label), `JF_PL1449` (Classic Fit), `JF_PL1227` (Size/COO Loop), `JF_CC1167` (Care Label ber-UPC), `JF_PRT3130-RFID` (Price Ticket RFID), `JF_HGT3096` (Hangtag Linen Blend), dan `JF_PCS34M` (Carton Sticker).
  3. **Perhitungan Kebutuhan (`Perhitungan 1031.xlsx`) & Trim Submission (`Appendix 1-3...xlsx`):**
     - Menghitung qty pesanan label = `Qty PO + Allowance/Wastage (~5–10%)`.
  4. **Bukti Order (`PO/*.png` & `PI *.pdf`):**
     - Purchasing memesan via portal r-pac/Nexgen → menyimpan screenshot *Order Confirmation* (`1A-101031-1.png`, `1K-101031-1.png`, `2A-101031-1.png`, dll.) yang memetakan **RPO** (No. Order Supplier) ↔ **CPO** (No. PO Buyer) ↔ **VPO** (Kode PO Internal) ↔ **Item Code**.
     - Supplier menerbitkan **Proforma Invoice (`PI 2615-1031 # SOB261123531.pdf`)** beserta kasus **Reorder** (`PI for PO Hangtag 1031~1122 REORDER.pdf`).
  5. **Layout Approval (`Layout/*.pdf`):**
     - `r-pac`: `JF_CC1167...pdf`, `JF_PL1219...pdf`, dll. *(Catatan teknis: sebagian besar teks/barcode di PDF r-pac berupa **vector outlines**, bukan plain text ASCII)*.
     - `Nexgen`: `...jf_prt3130-rfid...imposed.pdf` *(Catatan teknis: barcode dirender dengan **font custom terenkripsi** seperti `x(i88582*PSMKMs(x`)*.
  6. **Kedatangan Barang / Packing List (`Packing List/`):**
     - Dikirim dalam format campuran: arsip **`.zip`** (`PACKING LSIT - CARE LABEL.zip`, `PACKING LSIT -Price Ticket.zip`, `PACKING LSIT -Main Label.zip`), file **`.xls` binary OLE2 (`d0cf11e0`)**, maupun **`.xlsx` berekstensi `.xls`** (`PackingList 1669475.xls`).
     - Memuat rincian per karton (`C/N#`), `RPO`, `SO#`, `VPO`, `UPC 12 digit`, `Color`, `Size`, dan `Qty/sku`.
     - Batas waktu klaim selisih/cacat ke supplier: **72 jam (r-pac)** atau **5 hari (Nexgen)**.

---

### B. Buyer 2: CARTER'S (The William Carter Company)
* **Lokasi Referensi:** `docref/PO Carters 2026/` (90 folder job, terbagi atas **Baby/Mainline**, **COM / Child of Mine - Walmart**, dan **JOY / Simple Joys - Amazon**).
* **Supplier Trim:** **Avery Dennison** (HK / Vietnam / Bekasi) & **PT. Ceka Sukses Abadi** (supplier cetak lokal untuk label tertentu).
* **Dokumen yang Terlibat per Job (Contoh `2615-1018 COM`, `2615-0721 Baby`, `2615-0304 JOY`, `2615-1246 COM`):**
  1. **PO Sheets Buyer (`PO Sheets/*.pdf`):**
     - 1 Job terbagi menjadi PO per negara (`PO#19162890` untuk US, `PO#49162888` untuk Canada).
     - Memuat jalur pack berbeda: **Hanging (`WD/WA/WDI/WDP`)**, **Pre-Pack (`MIX` dengan rasio ukuran 1:1:1:1:1:1)**, dan **E-Commerce (`WDC`)**.
     - Mencantumkan `CRD / X-Factory Date` dan kode logistik/mode (`EAST`, `CFS`).
  2. **Packaging BOM (`BOM/Packaging BOM_*.pdf` / `ProductSpec_*.pdf`):**
     - Menentukan secara ketat material label per wilayah:
       - **USA:** `WAL114119` (Main Label), `GCL134419` (Care Label), `WKT137660` / `CKT134159` / `TKT132719` (Hangtag RFID), `CS37315` (Ecom Sticker), `WHS114337` (Hanger Sticker), `GTIN-PSTK` (Retail Prepack Sticker), `WMG-NMS-002` (Carton Sticker), plus hanger (`HNG*`), size tab (`STB*`), polybag (`PYB*`).
       - **Canada:** Item berbeda (`WAL114119-CAN`, `GCL100416`, `WKT123085`, `CKT123700`).
       - **Mexico / Brazil / International:** Item khusus wilayah masing-masing.
  3. **Perhitungan Kebutuhan (`Perhitungan XXXX.xlsx`) & Gelombang Order (`1 - DDMMYYYY`, `2 - DDMMYYYY`):**
     - Order ke supplier sering dipecah per gelombang (Wave 1, Wave 2, hingga Wave 4) dan per negara, serta dibulatkan ke **MOQ 50 pcs**.
  4. **Order Form Excel Avery Dennison (`PO/*.xlsx`):**
     - Untuk 1 Job terdapat **6–9 file Excel Call-Out Order Form terpisah** (Main Label, Care Label Top, Care Label Pant, Hangtag US, Hangtag CA, Ecom Sticker US/CA, Retail Sticker `MIX`, Hanger Sticker, Carton Sticker).
     - **Fakta Kunci:** Order Form Excel Carter's **TIDAK MEMUAT KOLOM UPC**. Yang wajib diisi Purchasing adalah `Carter's PO#`, `VIN#` (`11754`), `Quarter#` (`Q4`), `Quarter Year` (`2026`), `Style#`, `Color Short Desc`, `Size` (atau range `0-3M~24M`, atau matriks horizontal `MIX` pada `Retail Sticker GTIN-PSTK`), `Gender`, `Season Year`, `Oekotex`, dan `Qty`.
     - Banyak template memiliki **hidden sheets** (`Glossary`, `ES3_LUT-NEWCOO`, `Walmart Carton Labels`, dll.) dan baris contoh dummy (`12345`, `123-456`).
  5. **Layout Approval (`PO/Layout/*.pdf`):**
     - **`PA000*` (Hangtag) & `4L-*` (Ecom Sticker):** Memiliki **lapisan teks asli** berisi `Customer Order`, `Item Code`, `Size`, `Qty`, dan **UPC 12 digit asli** (mis. `1 98807 59425 6`) yang digenerate oleh sistem GPM/e-PLM Avery Dennison. **Ini adalah sumber utama kebenaran UPC untuk Carter's!**
     - **`MAP-*` / `ST-*` (Main Label & Care Label):** Dirender sebagai **vector outlines**. Pada Care Label (`GCL134419` / `GCL15230`), angka `UPC 1 98807 59425 6` tercetak sebagai teks kecil di bagian belakang bersebelahan dengan `11754 Q4 2026` (tanpa gambar garis barcode). Main Label (`WAL114119` / `CAR127419`) tidak memiliki UPC sama sekali, hanya logo + size.
     - **`WHS*` & `WMG*`:** Hanger sticker & Carton sticker (*"NEW MODULAR"*), tanpa size dan tanpa UPC.
  6. **Kedatangan Barang & Pembayaran (`PO/1005115/` & `Pack Out/`):**
     - Supplier lokal (PT. Ceka) atau Avery mengirimkan **Delivery Note (DN), Packing List (PL) bertahap (mis. `1/5`, `2/5`)**, dan **Invoice** (`INV, DN & PL...pdf`), terhubung ke ERP **iDempiere** (`PaymentRequest`).
     - Batas komplain isi pengiriman: **7 hari setelah barang diterima**.

---

## 3. Peta Alur End-to-End (PO hingga Barang Datang & Sample)

```mermaid
flowchart TD
    A["1. Buyer PO Sheet (PDF)<br/>Joe Fresh (Loblaw) / Carter's (e-PLM)"] --> B["2. Packaging BOM & Spec<br/>Tentukan daftar trim wajib per Market & Set"]
    B --> C["3. Perhitungan Kebutuhan (Excel)<br/>Qty Garment + Allowance/Wastage + MOQ"]
    C --> D{"4. Order ke Supplier Trim (VPO)<br/>1 Job = Multi-VPO (1A, 2A, 1K, 4L, 7L, 8L)"}
    
    D -->|"Joe Fresh"| D1["Portal r-pac / Nexgen<br/>Bukti: PNG Order + PI PDF<br/>(UPC sudah ada di PO Sheet Loblaw)"]
    D -->|"Carter's"| D2["Excel Call-Out Avery Dennison (6-9 file)<br/>Isi PO#, VIN#, Style, Color, Size, Qty<br/>(Tanpa Kolom UPC)"]
    
    D1 --> E["5. Layout Approval PDF (Proofing)<br/>Cocokkan Size, Color, Style, Text, Qty & UPC"]
    D2 --> E["5. Layout Approval PDF (Proofing)<br/>Ekstrak UPC resmi dari PA000*/4L-*<br/>& verifikasi MAP*/ST*"]
    
    E --> F["6. Barang Datang di Gudang<br/>Packing List (.zip/.xls/.xlsx) & Delivery Note (PDF)<br/>(Sering parsial / bertahap / Reorder)"]
    F --> G{"7. Klasifikasi Pemeriksaan Gudang (UI-03)"}
    
    G -->|"Label Berbarcode<br/>(Hangtag, Ecom, Retail MIX, Care JF)"| G1["Scan Barcode UPC-A + Cek AQL<br/>Validasi Style, Color, Size, Revisi, Boks Campuran"]
    G -->|"Label Teks/Visual Tanpa Barcode<br/>(Main Label, Care Carter's, Size Loop, Hanger/Carton)"| G2["Checklist Visual + Cocokkan Teks/Kode VPO/Size<br/>+ Foto Bukti Wajib"]
    
    G1 --> H["8. Hitung/Timbang Qty vs Qty VPO & Packing List<br/>Catat Batas Klaim Supplier (72 jam / 5-7 hari)"]
    G2 --> H
    H --> I["9. Sample Request -> Pengeluaran -> Penerimaan -> Final Check (100%) -> Approval Marketing"]
```

---

## 4. Matriks Kesenjangan Sistem Saat Ini vs Dokumen `docref/`

| No | Aspek | Kondisi Sistem `LabelCheck` Saat Ini | Kondisi Nyata di `docref/` | Dampak jika Tidak Diperbaiki |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Struktur Master PO** | `1 PO = 1 Style + 1 Color + 1 Jenis Label` (`pos` table). | `1 Job (2615-XXXX)` memiliki **Multi-Buyer PO** (US/CA/MEX), **Multi-Color** (Black + White dalam 1 PO Joe Fresh), dan **6–9 VPO Label** (`1A, 2A, 1K, 4L, 7L, 8L`). | Data warna tercampur ditolak rule `V-04`, dan Purchasing harus membuat banyak PO terpisah secara manual tanpa ikatan Job/BOM. |
| 2 | **Sumber UPC Carter's** | `parsers.js` mengandalkan Excel sebagai sumber utama; jika Excel tidak berkolom UPC, sistem **men-generate UPC palsu** (`generateConsistentUpc`). | Excel Call-Out Carter's **tidak pernah punya kolom UPC**. UPC resmi ada di **Layout Approval PDF (`PA000*` / `4L-*`)**. | **Berbahaya:** UPC di master data tidak akan cocok dengan barcode fisik label yang dicetak Avery Dennison! |
| 3 | **Format Excel Khusus & Arsip** | Hanya membaca `.xlsx` (OOXML) & `.csv` dengan tabel vertikal standar (`SIZE` + `QTY`). | Joe Fresh memakai **`.xls` binary OLE2 (`d0cf11e0`)** & **`.zip` Packing List**. Carter's `Retail Sticker GTIN-PSTK` memakai **matriks horizontal (`MIX` + `field 1..10`)**, dan Hanger Sticker memakai **range `0-3M~24M`**. | Upload Packing List `.xls`/`.zip` dan file `GTIN-PSTK` gagal diparse atau datanya terlewati. |
| 4 | **PDF Vector Outlines & Custom Font** | `extractTextFromPdfBuffer` hanya membaca string ASCII `(...)` & regex `\d{12}`. | PDF Joe Fresh (`PO Sheet`, `r-pac MAP/JF_CC`, `Nexgen barcode font`) dan Carter's (`MAP-*`, `ST-*`) tidak memiliki teks ASCII UPC normal (outlines / custom font). | PDF dianggap "tidak memiliki teks UPC" (`L-06 warning`), sehingga pencocokan otomatis Excel vs PDF (`L-05`) belum berjalan penuh pada PDF outlines. |
| 5 | **Label Tanpa Barcode di Gudang & Sample** | `UI-03` dan `UI-04` memaksa semua label discan/diketik UPC 12 digit (`isValidUpcA`). | Main Label (`1A`), Size Loop (`5A`), Hanger Sticker (`WHS`), Carton Sticker (`WMG/PCS34M`), & Care Label Carter's (`2A`) **tidak punya garis barcode** (hanya teks/logo/ukuran). | Petugas gudang dan sample tidak bisa menyelesaikan inspeksi untuk komponen non-barcode. |
| 6 | **Qty PO Buyer vs Qty Order Label + Packing List** | Toleransi `V-10` membandingkan hasil hitung terhadap 1 kolom `qty` saja. | `Qty Buyer PO` ≠ `Qty Order VPO` (karena ditambah allowance/wastage/MOQ 50) ≠ `Qty Kiriman Parsial` di Packing List / Delivery Note. | Status gudang sering salah ditandai `TAHAN` (selisih) meskipun jumlah sesuai Surat Jalan/Packing List gelombang tersebut. |
| 7 | **Batas Klaim Supplier & Reorder** | Belum ada pencatatan tanggal terima vs batas klaim dan status Reorder / Wave. | Supplier memberi batas komplain ketat: **72 jam** (r-pac), **5 hari** (Nexgen), **7 hari** (PT. Ceka). Order sering dipecah Wave 1–4 atau Reorder. | Risiko kehilangan hak klaim gratis jika barang bermasalah telat dilaporkan. |

---

## 5. Rencana Perbaikan Sistem (`Plan_perbaikan.md`)

Agar perubahan berjalan aman tanpa merusak 25 unit & integration test yang sudah lulus, perbaikan dibagi ke dalam **5 Fase Terukur**:

### Fase 1: Pembaruan Struktur Data (Job, Multi-Color, Multi-VPO, BOM Checklist, & Market)
* **Perubahan Database ([backend/db.js](file:///c:/Users/IVG/Documents/Label_check/backend/db.js) & [backend/schema.postgres.sql](file:///c:/Users/IVG/Documents/Label_check/backend/schema.postgres.sql)):**
  1. Menambahkan entitas **`jobs`** (induk operasional pabrik, mis. `2615-1031`, `2615-1018`) yang menyimpan `jobCode`, `buyer` (`Joe Fresh` / `Carter's`), `subBrand` (`Baby`, `COM`, `JOY`, `Regular`), `style`, `season`, dan daftar `buyerPos` (`19162890`, `49162888`, `4885179368`).
  2. Memperluas tabel **`pos` / `vpos`** agar mendukung:
     - `jobCode` (relasi ke Job induk) & `vpoNumber` (mis. `1K-101018-1 WD, WDI`, `2A-101031-1`).
     - `market` (`US`, `CA`, `MEX`, `GLOBAL`), `garmentPart` (`ALL`, `TOP`, `PANT`, `MIX`), `wave` (`Wave 1`, `Reorder`), `supplierName` (`Avery Dennison`, `r-pac`, `Nexgen`, `PT. Ceka`), serta `claimWindowDays` (3, 5, atau 7 hari).
     - `hasBarcode` (`boolean`: apakah label ini memiliki garis barcode fisik atau verifikasi visual/teks).
  3. Memperluas tabel **`po_items`** agar setiap baris menyimpan `color` secara individual (mendukung **Multi-Color** dalam 1 PO seperti Joe Fresh `BLACK` + `BRIGHT WHITE`), `garmentQty` (qty asli Buyer PO), `orderedQty` (qty order label + allowance), `retailUpc` (12 digit), serta opsional `masterUpc` & `caseUpc` (14 digit GTIN-14 untuk sticker karton/master!).
  4. Menambahkan tabel **`packing_lists`** untuk mencatat Surat Jalan / Packing List yang datang bertahap (`dnNumber`, `receivedAt`, `claimDeadline`, `items`).

### Fase 2: Peningkatan Parser Dokumen Nyata ([backend/parsers.js](file:///c:/Users/IVG/Documents/Label_check/backend/parsers.js))
* **Dukungan Penuh Format Excel & Arsip:**
  1. **Pembaca Binary `.xls` (OLE2 `d0cf11e0`) & Arsip `.zip`:** Menambahkan modul/ekstraktor internal agar file Packing List Joe Fresh (`Care label - PACKING LIST.xls`, `PACKING LSIT - *.zip`) dapat dibaca langsung tanpa harus dibuka dan di-save ulang di Microsoft Excel.
  2. **Adapter Matriks Horizontal `MIX` (Carter's `Retail Sticker GTIN-PSTK`):** Mengenali baris `MIX` + `DIM` + `IN_SIZE` (`field 1..10`) dan baris `QTY` rasio di bawahnya.
  3. **Adapter Range Size & Non-SKU Label:** Mengenali size `0-3M~24M`, `ALL`, atau label per lembar/karton (`WHS-114337`, `WMG-NMS-002`, `JF_PCS34M`) sebagai item **Non-Barcode** yang valid tanpa mewajibkan UPC 12 digit.
  4. **Penghapusan Fallback `generateConsistentUpc()` (Anti-UPC Palsu):** Untuk Carter's, jika Excel Order Form tidak memiliki UPC dan belum disertai PDF Layout Approval (`PA000*` / `4L-*`), sistem **wajib menandai status SKU sebagai `Menunggu UPC dari Layout PDF`**, bukan membuat UPC hash buatan sendiri.
* **Peningkatan Parser PDF & OCR Fallback:**
  1. **Parser PDF Carter's (`PA000*` & `4L-*`) & Joe Fresh PI (`PI *.pdf`):** Ekstraksi otomatis pasangan `Size`, `Qty`, dan `UPC 12 digit` serta metadata `VPO`, `RPO`, `CPO`, `VIN#`, `Quarter`.
  2. **Deteksi Otomatis PDF Vector Outlines / Font Barcode Khusus (`MAP-*`, `ST-*`, `JF_CC1167`, `JF_PRT3130`):** Menandai secara jelas bahwa PDF merupakan *Vector Proof* dan menyediakan **panel pratinjau PDF + verifikasi manual terpandu** (atau integrasi OCR/render lokal pada Tahap 2) di layar `UI-06` agar Purchasing dapat mengonfirmasi angka UPC pada gambar proof secara sah sebelum aktivasi.
  3. **Pencocokan Multi-Color & Multi-File (`L-05`):** Memungkinkan Purchasing mengunggah **paket file dalam 1 VPO** (misal: `Buyer PO PDF` + `Excel Order Form` + `Layout Approval PDF` sekaligus) dan mencocokkan `(Style + Color + Size + Qty)` antar dokumen tersebut.

### Fase 3: Penyesuaian Mesin Aturan Verifikasi ([frontend/js/rules.js](file:///c:/Users/IVG/Documents/Label_check/frontend/js/rules.js))
1. **Perbaikan Rule `V-04` (Multi-Color dalam 1 PO):**
   - Validasi warna tidak lagi hanya membandingkan `reg.color === po.color` secara tunggal, melainkan mencocokkan UPC terhadap **`(Color, Size)` target yang sedang diperiksa/dipilih** di boks tersebut!
2. **Dukungan Barcode GTIN-14 (Master/Case UPC) untuk Carton Sticker (`V-01/F-05`):**
   - Mengizinkan pemindaian **14-digit GTIN-14** (`Master UPC` / `Case UPC` milik Joe Fresh) khusus saat memverifikasi stiker karton / polybag (`7L` / `JF_PCS34M`), lengkap dengan validasi check digit Mod-10 GTIN-14.
3. **Alur Verifikasi Label Non-Barcode (`P-07` / Visual Checklist):**
   - Menambahkan fungsi `verifyVisualLabel()` untuk label tanpa barcode (`Main Label`, `Size Loop`, `Hanger Sticker`, `Carton Sticker`, dan opsi verifikasi angka UPC tercetak pada `Care Label Carter's`): wajib **centang parameter fisik** (Logo/Buyer, Style#, Size tertulis, Warna/Bahan, Oekotex/RN/CA, dan angka UPC cetak bila ada) + **wajib ambil foto bukti** ke server.
4. **Rule `V-10` Berbasis Qty Packing List & VPO:**
   - Membandingkan jumlah fisik timbang/hitung di gudang terhadap **Qty pada Packing List / Surat Jalan kedatangan saat itu** (dan melacak akumulasi total terhadap Qty Order VPO jika datang bertahap/parsial).

### Fase 4: Penyesuaian Antarmuka Pengguna (`UI-03`, `UI-04`, `UI-05`, `UI-06`)
1. **Layar PO & Revisi (`UI-06`):**
   - Mengelompokkan tampilan berdasarkan **Job / Style (`2615-1031`, `2615-1018`)** yang di dalamnya berisi daftar **VPO per Jenis Label & Market** (mis. `1A Main`, `2A Care Top`, `2A Care Pant`, `1K Hangtag US`, `3K Hangtag CA`, `4L Ecom US`, `7L Hanger`, `8L Carton`), beserta status kelengkapan BOM (checklist label apa saja yang sudah dipesan vs belum).
   - Formulir unggah mendukung 2 jalur buyer secara jelas:
     - **Jalur Joe Fresh:** Unggah *PO Sheet PDF / Packing List (.xls/.xlsx/.zip)* + *PI PDF / Bukti Order* + *Layout PDF*.
     - **Jalur Carter's:** Unggah *Excel Call-Out Order Form (.xlsx)* + *Layout Approval PDF (`PA000*` / `4L-*` / `MAP-*`)* secara bersamaan agar UPC otomatis masuk ke master.
2. **Layar Scan Gudang (`UI-03`):**
   - Pemilih **Job → VPO Label → (Opsional) Surat Jalan / Packing List & Warna**.
   - Jika VPO bertipe **Berbarcode**: tampilkan kamera scanner & input UPC.
   - Jika VPO bertipe **Non-Barcode**: otomatis tampilkan mode **Verifikasi Visual + Foto Bukti** (tidak terjebak error tidak bisa scan).
   - Menampilkan **Alarm Batas Klaim Supplier** (misal *"Sisa 3 hari batas komplain ke PT. Ceka"* / *"72 jam ke r-pac"*) jika hasil pemeriksaan `TAHAN` atau `TOLAK` / selisih qty.
3. **Layar Sample Request & Pemeriksaan Akhir (`UI-04`, `UI-05`):**
   - Menarik daftar `requiredLabels` langsung dari **Checklist BOM Job tersebut** (termasuk membedakan Care Label Top & Pant untuk set 2-potong, serta Hangtag US vs Canada), dan mendukung verifikasi campuran (scan barcode untuk Hangtag/Price Ticket + checklist visual & foto untuk Main Label/Care Label Carter's).

### Fase 5: Pengujian Ulang Menggunakan Sampel Nyata `docref/`
* Menambahkan skrip uji otomatis baru (`tests/docref_real.test.js`) menggunakan sampel file asli dari `docref/JOE FRESH...` (`2615-1031`) dan `docref/PO Carters 2026/` (`2615-1018 COM`, `2615-0721 Baby`, `2615-0304 JOY`) untuk memastikan:
  - Semua format `.xlsx`, `.xls` binary, `.zip`, `GTIN-PSTK` horizontal, dan PDF `PA000*`/`4L-*` dapat dibaca dengan akurasi 100%.
  - Tidak ada regresi pada 25 skenario uji yang sudah ada.

---

## 6. Status Eksekusi

Seluruh **5 Fase perbaikan** telah diimplementasikan ke dalam sistem dan diuji menggunakan data nyata dari `docref/`:
- **Fase 1 (Struktur Data & DB):** Tabel `jobs`, `packing_lists`, perluasan `pos` & `po_items` (multi-VPO, multi-color, GTIN-14, `has_barcode`, `claim_window_days`) selesai di `backend/db.js`, `backend/schema.postgres.sql`, dan `frontend/js/data.js`.
- **Fase 2 (Parser Multi-Format):** Dukungan `.xlsx`, binary OLE2 `.xls`, `.zip` Packing List, horizontal `MIX` (`GTIN-PSTK`), non-size stickers (`WMG-NMS-002`), Loblaw PO Sheet & PI PDF, deteksi `/Encrypt` (`PROTECTED_PROOF`), serta penghapusan generator UPC palsu selesai di `backend/parsers.js`.
- **Fase 3 (Mesin Aturan Verifikasi):** Validasi multi-warna `V-04`, check digit GTIN-14 Mod-10, `verifyVisualLabel()` non-barcode (`M-15`), `calcClaimStatus()` (3/5/7 hari), dan mixed `finalCheck()` selesai di `frontend/js/rules.js`.
- **Fase 4 (UI & REST API):** Pengelompokan Job + checklist BOM, pratinjau PDF + konfirmasi UPC manual (`L-06`), unggah Packing List (`POST /api/packing-list/upload`), inspeksi visual non-barcode, serta alarm batas klaim supplier selesai di `backend/api.js`, `frontend/js/app.js`, dan `frontend/css/style.css`.
- **Fase 5 (Pengujian Terpadu):** `tests/docref_real.test.js` ditambahkan dan seluruh suite pengujian (`tests/backend.test.js`, `tests/rules.test.js`, `tests/docref_real.test.js`) terverifikasi lulus.

