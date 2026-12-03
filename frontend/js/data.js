/*
 * Data contoh (DUMMY) untuk prototipe frontend.
 * Nomor PO, style, dan warna diambil dari contoh di PRD (bagian 2, 7.14, 7.15).
 * Nomor UPC di bawah adalah buatan untuk uji (check digit valid), BUKAN UPC asli buyer.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MockData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ROLES = {
    gudang: 'Petugas Gudang',
    sample: 'Petugas Sample',
    marketing: 'Marketing',
    purchasing: 'Purchasing',
    produksi: 'Bagian Produksi',
    packing: 'Bagian Packing',
    qc: 'Petugas QC',
    admin: 'Admin'
  };

  // Akses menu dan tingkat kewenangan aksi per peran (PRD 17.3 + Ekspansi Produksi & QC).
  var MENU = [
    { id: 'home', label: 'Beranda', ui: 'UI-02', roles: ['gudang', 'sample', 'marketing', 'purchasing', 'produksi', 'packing', 'qc', 'admin'] },
    {
      id: 'scan', label: 'Scan Penerimaan', ui: 'UI-03',
      roles: ['gudang', 'sample', 'qc'],
      perms: { gudang: 'act', sample: 'act', qc: 'act' },
      permOptions: [
        { value: 'act', label: 'Scan & Catat' },
        { value: 'view', label: 'Lihat Saja' }
      ]
    },
  {
    id: 'final', label: 'Periksa Akhir Sample', ui: 'UI-04',
    roles: ['sample', 'marketing', 'qc'],
    perms: { sample: 'act', marketing: 'view', qc: 'act' },
    permOptions: [
      { value: 'act', label: 'Periksa (Penuh)' },
      { value: 'view', label: 'Lihat Saja' }
    ]
  },
  {
    id: 'sr', label: 'Sample Request', ui: 'UI-05',
    roles: ['gudang', 'sample', 'marketing', 'purchasing', 'produksi', 'qc', 'admin'],
    perms: { gudang: 'release', sample: 'sample', marketing: 'marketing', purchasing: 'view', produksi: 'view', qc: 'view', admin: 'view' },
    permOptions: [
      { value: 'view', label: 'Lihat' },
      { value: 'release', label: 'Keluarkan label' },
      { value: 'sample', label: 'Terima & periksa' },
      { value: 'marketing', label: 'Buat & putuskan' },
      { value: 'full', label: 'Semua aksi' }
    ]
  },
  {
    id: 'po', label: 'PO dan Revisi', ui: 'UI-06',
    roles: ['gudang', 'sample', 'marketing', 'purchasing', 'produksi', 'packing', 'qc', 'admin'],
    perms: { gudang: 'view', sample: 'view', marketing: 'activate', purchasing: 'upload', produksi: 'view', packing: 'view', qc: 'view', admin: 'view' },
    permOptions: [
      { value: 'view', label: 'Lihat' },
      { value: 'activate', label: 'Aktifkan revisi' },
      { value: 'upload', label: 'Unggah PO/PDF' },
      { value: 'full', label: 'Unggah & Aktifkan' }
    ]
  },
  {
    id: 'production', label: 'Produksi & Packing', ui: 'UI-10',
    roles: ['gudang', 'marketing', 'purchasing', 'produksi', 'packing', 'qc', 'admin'],
    perms: { gudang: 'issue', marketing: 'manage', purchasing: 'view', produksi: 'line', packing: 'packing', qc: 'view', admin: 'full' },
    permOptions: [
      { value: 'view', label: 'Lihat' },
      { value: 'line', label: 'Produksi (Jahit, Cutting, Ganti/Retur)' },
      { value: 'packing', label: 'Packing (Karton Ekspor & Ganti/Retur)' },
      { value: 'issue', label: 'Gudang (Keluarkan Label)' },
      { value: 'manage', label: 'Marketing (Target Ekspor & Override)' },
      { value: 'full', label: 'Semua aksi' }
    ]
  },
  {
    id: 'qc', label: 'Monitoring QC', ui: 'UI-11',
    roles: ['produksi', 'packing', 'qc', 'marketing', 'admin'],
    perms: { produksi: 'view', packing: 'view', qc: 'act', marketing: 'view', admin: 'full' },
    permOptions: [
      { value: 'view', label: 'Lihat' },
      { value: 'act', label: 'Scan & Catat QC' },
      { value: 'full', label: 'Semua aksi' }
    ]
  },
  {
    id: 'dashboard', label: 'Dashboard', ui: 'UI-07',
    roles: ['marketing', 'qc', 'admin'],
    perms: { marketing: 'decide', qc: 'view', admin: 'view' },
    permOptions: [
      { value: 'view', label: 'Lihat' },
      { value: 'decide', label: 'Lihat & Putuskan' }
    ]
  },
  { id: 'settings', label: 'Pengguna dan Pengaturan', ui: 'UI-08', roles: ['admin'] },
  { id: 'reports', label: 'Laporan dan Audit', ui: 'UI-09', roles: ['marketing', 'purchasing', 'produksi', 'packing', 'qc', 'admin'] }
  ];

var USERS = [
  { username: 'damzaja', name: 'Damzaja (Administrator)', role: 'admin', password: 'kaleng232432' }
];

var SUPPLIERS = [
  'Avery Dennison',
  'r-pac Hong Kong',
  'Nexgen Packaging / Trimco',
  'PT. Ceka Sukses Abadi',
  'Supplier Lokal A'
];

var CLAIM_WINDOWS = {
  'r-pac': 3,
  'nexgen': 5,
  'trimco': 5,
  'avery': 7,
  'ceka': 7
};

var BOM_PRESETS = {
  'Joe Fresh': [
    { code: '1A', name: 'Main Label (JF_PL)', articleCode: 'JF_PL1221', hasBarcode: false, isPackaging: false },
    { code: '2A', name: 'Care Label (JF_CC)', articleCode: 'JF_CC1109', hasBarcode: true, isPackaging: false },
    { code: '5A', name: 'Size/COO Loop (JF_PL)', articleCode: 'JF_PL1227', hasBarcode: false, isPackaging: false },
    { code: '1K', name: 'Price Ticket RFID (JF_PRT)', articleCode: 'JF_PRT3130-RFID', hasBarcode: true, isPackaging: false },
    { code: '2K', name: 'Hangtag Tambahan (JF_HGT)', articleCode: 'JF_HGT3096', hasBarcode: false, isPackaging: false },
    { code: '7L', name: 'Carton / Polybag Sticker (JF_PCS)', articleCode: 'JF_PCS34W', hasBarcode: true, isPackaging: true }
  ],
  "Carter's COM": [
    { code: '1A', name: 'Main Label (WAL/CAR)', articleCode: 'WAL114119', hasBarcode: false, isPackaging: false },
    { code: '2A', name: 'Care Label (GCL)', articleCode: 'GCL134419', hasBarcode: false, isPackaging: false },
    { code: '1K', name: 'Hangtag US (WKT/CKT)', articleCode: 'WKT137660', hasBarcode: true, isPackaging: false },
    { code: '4L', name: 'Ecom Sticker US (CS)', articleCode: 'CS37315', hasBarcode: true, isPackaging: true },
    { code: '7L', name: 'Hanger Sticker (WHS)', articleCode: 'WHS114337', hasBarcode: false, isPackaging: true },
    { code: '8L', name: 'Carton Sticker (WMG)', articleCode: 'WMG-NMS-002', hasBarcode: false, isPackaging: true }
  ],
  "Carter's Baby": [
    { code: '1A', name: 'Main Label (CAR/WAL)', articleCode: 'WAL114119', hasBarcode: false, isPackaging: false },
    { code: '2A', name: 'Care Label (GCL)', articleCode: 'GCL134419', hasBarcode: false, isPackaging: false },
    { code: '1K', name: 'Hangtag US (CKT/WKT)', articleCode: 'WKT137660', hasBarcode: true, isPackaging: false },
    { code: '3K', name: 'Hangtag Canada (CKT-CAN)', articleCode: 'WKT123085', hasBarcode: true, isPackaging: false },
    { code: '4L', name: 'Ecom Sticker (CS)', articleCode: 'CS37315', hasBarcode: true, isPackaging: true },
    { code: '5L', name: 'Retail Prepack MIX (GTIN-PSTK)', articleCode: 'GTIN-PSTK', hasBarcode: true, isPackaging: true },
    { code: '7L', name: 'Hanger / Carton Sticker (WHS/WMG)', articleCode: 'WHS114337 / WMG', hasBarcode: false, isPackaging: true }
  ],
  "Carter's JOY": [
    { code: '1A', name: 'Main Label', articleCode: 'WAL114119', hasBarcode: false, isPackaging: false },
    { code: '2A', name: 'Care Label (GCL)', articleCode: 'GCL134419', hasBarcode: false, isPackaging: false },
    { code: '4L', name: 'Amazon Ecom Sticker (CS)', articleCode: 'CS37315', hasBarcode: true, isPackaging: true },
    { code: '8L', name: 'Carton Sticker', hasBarcode: false }
  ]
};

var POS = [];
var MASTER = [];
var SAMPLE_CODES = [];
var SAMPLE_REQUESTS = [];
var RECEIPTS = [];
var AUDIT = [];
var DEVICES = [];

var SETTINGS = {
  adapters: [
    'Joe Fresh · Hangtag (Price Ticket RFID)',
    'Joe Fresh · Care Label (JF_CC)',
    'Joe Fresh · Main Label (Non-Barcode)',
    'Joe Fresh · Size Loop (Non-Barcode)',
    'Joe Fresh · Carton Sticker (GTIN-14)',
    'Joe Fresh · Hangtag',
    "Carter's · Hangtag US",
    "Carter's · Hangtag Canada / International",
    "Carter's · Hangtag International",
    "Carter's · Ecom Sticker (US / CA)",
    "Carter's · Retail Prepack Sticker (MIX)",
    "Carter's · Care Label (Non-Barcode)",
    "Carter's · Care Label",
    "Carter's · Care Label International",
    "Carter's · Main Label (Non-Barcode)",
    "Carter's · Hanger Sticker (Non-Barcode)",
    "Carter's · Carton Sticker (Non-Barcode)"
  ],
  aql: [
    { buyer: 'Joe Fresh', level: 'General Inspection Level II', aql: '2.5' },
    { buyer: "Carter's", level: 'General Inspection Level II', aql: '2.5' }
  ],
  retentionYears: 5,
  escalationDays: 30,
  qtyTolerancePct: 2,
  sessionMinutes: 30,
  qcEnableScanner: true,
  qcEnableCamera: true,
  qcRequirePhotoPass: false,
  qcRequirePhotoNg: true
};

return {
  ROLES: ROLES, MENU: MENU, USERS: USERS, SUPPLIERS: SUPPLIERS,
  CLAIM_WINDOWS: CLAIM_WINDOWS, BOM_PRESETS: BOM_PRESETS,
  POS: POS, MASTER: MASTER, SAMPLE_CODES: SAMPLE_CODES, SAMPLE_REQUESTS: SAMPLE_REQUESTS,
  RECEIPTS: RECEIPTS, AUDIT: AUDIT, DEVICES: DEVICES, SETTINGS: SETTINGS
};
});
