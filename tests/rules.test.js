/*
 * Uji unit mesin aturan verifikasi (frontend/js/rules.js) dengan data contoh (frontend/js/data.js).
 * Jalankan: node --test tests/
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../frontend/js/rules.js');
const D = require('../frontend/js/data.js');

const jf = {
  poNumber: 'JF-884920', buyer: 'Joe Fresh', supplier: 'Avery Dennison',
  style: 'S7WR079911', color: 'JF BLACK', labelType: 'Hangtag', market: 'CA',
  activeRevision: 'R1',
  items: [
    { upc: '063938201116', size: 'S', color: 'JF BLACK', labelType: 'Hangtag', qty: 2000 },
    { upc: '063938201123', size: 'M', color: 'JF BLACK', labelType: 'Hangtag', qty: 3000 },
    { upc: '063938201130', size: 'L', color: 'JF BLACK', labelType: 'Hangtag', qty: 3000 },
    { upc: '063938201147', size: 'XL', color: 'JF BLACK', labelType: 'Hangtag', qty: 1500 }
  ]
};
const carters = {
  poNumber: '19162854', buyer: "Carter's", supplier: 'Avery Dennison',
  style: '1W923110', color: 'IVY', labelType: 'Hangtag US', market: 'US',
  activeRevision: 'R2',
  items: [
    { upc: '195862914012', size: 'PRE', color: 'IVY', labelType: 'Hangtag US', qty: 1200 },
    { upc: '195862914029', size: 'NB', color: 'IVY', labelType: 'Hangtag US', qty: 2500 },
    { upc: '195862914036', size: '3M', color: 'IVY', labelType: 'Hangtag US', qty: 3800 },
    { upc: '195862914043', size: '6M', color: 'IVY', labelType: 'Hangtag US', qty: 4100 },
    { upc: '195862914050', size: '9M', color: 'IVY', labelType: 'Hangtag US', qty: 3410 }
  ]
};
const TEST_MASTER = [];
[jf, carters].forEach((po) => {
  po.items.forEach((i) => {
    TEST_MASTER.push({ upc: i.upc, style: po.style, color: po.color, size: i.size, poNumber: po.poNumber, revision: po.activeRevision });
  });
});
TEST_MASTER.push({ upc: '063938209990', style: 'S7WR079911', color: 'BRIGHT WHITE', size: 'XL', poNumber: 'JF-884921', revision: 'R1' });
TEST_MASTER.push({ upc: '195862000012', style: '1W923110', color: 'IVY', size: 'PRE', poNumber: '19162854', revision: 'R1' });

const ctx = (po, boxScans) => ({ po, master: TEST_MASTER, boxScans: boxScans || [] });
const failedId = (res) => (res.checks.find((c) => !c.ok) || {}).id;

test('L-02/F-05: check digit UPC-A', () => {
  assert.strictEqual(R.isValidUpcA('063938201147'), true);
  assert.strictEqual(R.isValidUpcA('195862914012'), true);
  assert.strictEqual(R.isValidUpcA('063938201118'), false);
  assert.strictEqual(R.isValidUpcA('12345'), false);
  assert.strictEqual(R.isValidUpcA('0063938201147'), true, 'EAN-13 diawali 0 diterima');
});

test('Data awal sistem bersih dari transaksi dummy namun tetap memiliki akun Admin', () => {
  assert.strictEqual(D.POS.length, 0);
  assert.strictEqual(D.SAMPLE_REQUESTS.length, 0);
  assert.strictEqual(D.RECEIPTS.length, 0);
  assert.strictEqual(D.DEVICES.length, 0);
  assert.strictEqual(D.USERS[0].username, 'damzaja');
});

test('L-03: normalisasi ukuran', () => {
  assert.strictEqual(R.normalizeSize('pre'), 'PRE');
  assert.strictEqual(R.normalizeSize('p'), 'PRE');
  assert.strictEqual(R.normalizeSize('nb'), 'NB');
  assert.strictEqual(R.normalizeSize('3m'), '3M');
  assert.strictEqual(R.normalizeSize('XL / TG'), 'XL');
});

test('LAB-01: label valid sesuai PO lulus semua aturan', () => {
  const res = R.verifySample('063938201147', ctx(jf));
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.item.size, 'XL');
  assert.deepStrictEqual(res.checks.map((c) => c.id), ['F-05', 'V-01', 'V-06', 'V-04', 'V-02', 'V-07']);
});

test('LAB-02: V-04 salah warna (BRIGHT WHITE pada PO JF BLACK)', () => {
  const res = R.verifySample('063938209990', ctx(jf));
  assert.strictEqual(res.ok, false);
  assert.strictEqual(failedId(res), 'V-04');
});

test('LAB-03: V-07 isi boks campuran', () => {
  const res = R.verifySample('063938201123', ctx(jf, ['063938201147']));
  assert.strictEqual(res.ok, false);
  assert.strictEqual(failedId(res), 'V-07');
});

test('LAB-04: V-06 UPC dari style lain', () => {
  const res = R.verifySample('195862914036', ctx(jf));
  assert.strictEqual(failedId(res), 'V-06');
});

test('V-01: UPC tidak terdaftar', () => {
  const res = R.verifySample('999999999993', ctx(jf));
  assert.strictEqual(failedId(res), 'V-01');
});

test('F-05: check digit salah berhenti di pemeriksaan pertama', () => {
  const res = R.verifySample('063938201118', ctx(jf));
  assert.strictEqual(res.checks.length, 1);
  assert.strictEqual(failedId(res), 'F-05');
});

test('LAB-06: M-06 UPC dari revisi lama ditandai', () => {
  const res = R.verifySample('195862000012', ctx(carters));
  assert.strictEqual(failedId(res), 'M-06');
});

test('LAB-05: V-09 cakupan ukuran', () => {
  const partial = R.sizeCoverage(jf, ['063938201116', '063938201123', '063938201147']);
  assert.strictEqual(partial.complete, false);
  const full = R.sizeCoverage(jf, jf.items.map((i) => i.upc));
  assert.strictEqual(full.complete, true);
});

test('V-10: toleransi jumlah', () => {
  assert.strictEqual(R.qtyWithinTolerance(1000, 1015, 2), true);
  assert.strictEqual(R.qtyWithinTolerance(1000, 1030, 2), false);
  assert.strictEqual(R.qtyWithinTolerance(1000, '', 2), null);
});

test('D-02: saran keputusan', () => {
  const ok = jf.items.map((i) => R.verifySample(i.upc, ctx(jf)));
  assert.strictEqual(R.suggestDecision(ok, true, true).status, 'TERIMA');
  assert.strictEqual(R.suggestDecision(ok, false, true).status, 'BELUM');
  assert.strictEqual(R.suggestDecision(ok, true, false).status, 'TAHAN');
  const color = ok.concat([R.verifySample('063938209990', ctx(jf))]);
  assert.strictEqual(R.suggestDecision(color, true, true).status, 'TAHAN');
  const style = ok.concat([R.verifySample('195862914036', ctx(jf))]);
  assert.strictEqual(R.suggestDecision(style, true, true).status, 'TOLAK');
});

test('LAB-09: P-02/P-03/P-06 pemeriksaan akhir sample', () => {
  const req = { size: 'M', requiredLabels: ['Hangtag', 'Care Label', 'Price Ticket'], upcBySize: { M: '063938201123', XL: '063938201147' } };
  const missing = R.finalCheck(req, { Hangtag: { upc: '063938201123' } });
  assert.strictEqual(missing.pass, false);
  const wrong = R.finalCheck(req, { Hangtag: { upc: '063938201123' }, 'Care Label': { upc: '063938201147' }, 'Price Ticket': { upc: '063938201123' } });
  assert.strictEqual(wrong.pass, false);
  assert.match(wrong.rows[1].msg, /P-03/);
  const pass = R.finalCheck(req, { Hangtag: { upc: '063938201123' }, 'Care Label': { upc: '063938201123', manual: true }, 'Price Ticket': { upc: '063938201123' } });
  assert.strictEqual(pass.pass, true);
  assert.match(pass.rows[1].msg, /P-07/);
});

test('LAB-08: S-04 urutan status Sample Request', () => {
  let s = 'Diminta';
  const seen = [s];
  while ((s = R.nextStatus(s))) seen.push(s);
  assert.deepStrictEqual(seen, ['Diminta', 'Label dikeluarkan', 'Diterima sample', 'Sample selesai', 'Lulus periksa', 'Terkirim']);
});

test('D-06: eskalasi TAHAN setelah 30 hari', () => {
  assert.deepStrictEqual(R.escalation('2026-10-05', '2026-11-09', 30), { days: 35, escalate: true });
  assert.deepStrictEqual(R.escalation('2026-11-01', '2026-11-09', 30), { days: 8, escalate: false });
});

test('Akses menu per peran sesuai PRD 17.3', () => {
  const menuFor = (r) => D.MENU.filter((m) => m.roles.includes(r)).map((m) => m.id);
  assert.ok(!menuFor('marketing').includes('scan'));
  assert.ok(!menuFor('purchasing').includes('scan'));
  assert.ok(!menuFor('gudang').includes('reports'));
  assert.ok(!menuFor('gudang').includes('dashboard'));
  assert.ok(!menuFor('purchasing').includes('dashboard'));
  D.MENU.filter((m) => m.id === 'settings').forEach((m) => assert.deepStrictEqual(m.roles, ['admin']));
});

test('U-01 & PRD 17.3: evaluasi dinamis matriks hak akses & kewenangan aksi per layar', () => {
  const menu = JSON.parse(JSON.stringify(D.MENU));

  // Standar awal PRD 17.3
  assert.strictEqual(R.canPerformAction(menu, 'gudang', 'sr', 'release'), true);
  assert.strictEqual(R.canPerformAction(menu, 'gudang', 'sr', 'marketing'), false);
  assert.strictEqual(R.canPerformAction(menu, 'sample', 'sr', 'sample'), true);
  assert.strictEqual(R.canPerformAction(menu, 'marketing', 'sr', 'marketing'), true);
  assert.strictEqual(R.canPerformAction(menu, 'purchasing', 'sr', 'release'), false, 'Purchasing hanya Lihat pada SR');

  assert.strictEqual(R.canPerformAction(menu, 'purchasing', 'po', 'upload'), true);
  assert.strictEqual(R.canPerformAction(menu, 'purchasing', 'po', 'activate'), false);
  assert.strictEqual(R.canPerformAction(menu, 'marketing', 'po', 'activate'), true);

  // Marketing memiliki akses Lihat Saja pada UI-04 (final) sesuai PRD 17.3
  assert.strictEqual(R.canAccessMenu(menu, 'marketing', 'final'), true);
  assert.strictEqual(R.getRolePerm(menu, 'marketing', 'final'), 'view');
  assert.strictEqual(R.canPerformAction(menu, 'marketing', 'final', 'act'), false);
  assert.strictEqual(R.canPerformAction(menu, 'sample', 'final', 'act'), true);

  // Simulasi perubahan matriks oleh Admin: beri QC kewenangan penuh pada SR
  const srMenu = menu.find((m) => m.id === 'sr');
  srMenu.perms.qc = 'full';
  assert.strictEqual(R.canPerformAction(menu, 'qc', 'sr', 'release'), true);
  assert.strictEqual(R.canPerformAction(menu, 'qc', 'sr', 'marketing'), true);
});

test('MB-06 & MB-09: pemeriksaan token perangkat terdaftar dan pemblokiran perangkat dicabut', () => {
  const devices = [
    { id: 'DEV-01', token: 'a8f1-9c3b-7e21', owner: 'Petugas Gudang', type: 'Ponsel', active: true }
  ];

  // Perangkat DEV-01 aktif
  const activeCheck = R.checkDeviceAccess(devices, 'a8f1-9c3b-7e21', 'gudang');
  assert.strictEqual(activeCheck.allowed, true);
  assert.strictEqual(activeCheck.scanAllowed, true);
  assert.strictEqual(activeCheck.revoked, false);

  // Cabut DEV-01
  devices[0].active = false;
  const revokedGudang = R.checkDeviceAccess(devices, 'a8f1-9c3b-7e21', 'gudang');
  assert.strictEqual(revokedGudang.allowed, false, 'Petugas operasional diblokir saat perangkat dicabut');
  assert.strictEqual(revokedGudang.scanAllowed, false);
  assert.strictEqual(revokedGudang.revoked, true);

  // Admin tetap diizinkan masuk untuk memulihkan perangkat, namun scan tetap diblokir
  const revokedAdmin = R.checkDeviceAccess(devices, 'a8f1-9c3b-7e21', 'admin');
  assert.strictEqual(revokedAdmin.allowed, true);
  assert.strictEqual(revokedAdmin.scanAllowed, false);
});

test('UI-06 matchPoQuery: pencarian multi-kata, UPC/GTIN-14, serta filter buyer/status/mode', () => {
  const po1k = {
    poNumber: '1K-101245-1',
    vpoNumber: '1K-101245-1',
    jobCode: '2615-1245',
    buyerPo: '4885454688',
    buyer: 'Joe Fresh',
    supplier: 'Nexgen Packaging',
    style: 'S7WR080010',
    color: 'LINEN / SLATE BLUE',
    labelType: 'Hangtag (Price Ticket RFID)',
    hasBarcode: true,
    activeRevision: 'R1',
    revisions: [{ rev: 'R1', status: 'Menunggu aktivasi' }],
    items: [
      { color: 'LINEN', size: 'M', upc: '888582618666', caseUpc: '10888582617079', qty: 1363 },
      { color: 'SLATE BLUE', size: 'L', upc: '888582617089', caseUpc: '30888582617066', qty: 1132 }
    ]
  };
  const po5a = {
    poNumber: '5A-101245-1',
    vpoNumber: '5A-101245-1',
    jobCode: '2615-1245',
    buyerPo: '4885454688',
    buyer: 'Joe Fresh',
    supplier: 'r-pac',
    style: 'S7WR080010',
    color: 'LINEN / SLATE BLUE',
    labelType: 'Size Loop (Non-Barcode)',
    hasBarcode: false,
    activeRevision: 'R1',
    revisions: [{ rev: 'R1', status: 'Aktif' }],
    items: [{ color: 'LINEN / SLATE BLUE', size: 'M', upc: '', qty: 4730 }]
  };

  // Cari UPC spesifik -> cocok dan mengembalikan hit warna+ukuran
  const upcRes = R.matchPoQuery(po1k, '888582618666', {}, 0);
  assert.strictEqual(upcRes.ok, true);
  assert.strictEqual(upcRes.hits.length, 1);
  assert.strictEqual(upcRes.hits[0].color, 'LINEN');
  assert.strictEqual(upcRes.hits[0].size, 'M');
  assert.strictEqual(R.matchPoQuery(po5a, '888582618666', {}, 1).ok, false);

  // Cari GTIN-14 karton
  const gtinRes = R.matchPoQuery(po1k, '30888582617066', {}, 0);
  assert.strictEqual(gtinRes.ok, true);
  assert.strictEqual(gtinRes.hits[0].size, 'L');

  // Pencarian multi-kata (AND)
  assert.strictEqual(R.matchPoQuery(po5a, '1245 size', {}, 1).ok, true);
  assert.strictEqual(R.matchPoQuery(po1k, '1245 size', {}, 0).ok, false);

  // Filter status (pending / active / hasPl / noPl)
  assert.strictEqual(R.matchPoQuery(po1k, '', { status: 'pending' }, 0).ok, true);
  assert.strictEqual(R.matchPoQuery(po5a, '', { status: 'pending' }, 1).ok, false);
  assert.strictEqual(R.matchPoQuery(po5a, '', { status: 'active' }, 1).ok, true);
  assert.strictEqual(R.matchPoQuery(po5a, '', { status: 'hasPl' }, 1).ok, true);
  assert.strictEqual(R.matchPoQuery(po1k, '', { status: 'noPl' }, 0).ok, true);

  // Filter mode (barcode / visual) & buyer
  assert.strictEqual(R.matchPoQuery(po1k, '', { mode: 'barcode', buyer: 'Joe Fresh' }, 0).ok, true);
  assert.strictEqual(R.matchPoQuery(po5a, '', { mode: 'visual' }, 1).ok, true);
  assert.strictEqual(R.matchPoQuery(po5a, '', { mode: 'barcode' }, 1).ok, false);
  assert.strictEqual(R.matchPoQuery(po1k, '', { buyer: "Carter's" }, 0).ok, false);
});

test('BarcodeDecoder JS lokal: baca UPC-A normal, terbalik 180°, dan sinyal buram sub-piksel', () => {
  const BD = require('../frontend/js/barcode-decoder.js');
  const samples = ['888582618666', '888582617072', '888582618628', '888582617089'];
  samples.forEach((upc) => {
    const pat = BD.encodeUpcAPattern(upc);
    assert.ok(pat.length > 95);
    // Simulasi lebar 2.4 px per modul + blur Gaussian 3-tap (mirip kamera laptop/HP)
    const scale = 2.4;
    const len = Math.floor(pat.length * scale);
    const raw = new Float32Array(len);
    for (let x = 0; x < len; x++) {
      const m = Math.min(pat.length - 1, Math.floor(x / scale));
      // Bayangan gradien ringan di latar belakang
      const bg = 215 - (x / len) * 40;
      raw[x] = pat[m] === '1' ? 35 : bg;
    }
    const blurred = new Float32Array(len);
    for (let x = 0; x < len; x++) {
      const a = raw[Math.max(0, x - 1)], b = raw[x], c = raw[Math.min(len - 1, x + 1)];
      blurred[x] = 0.25 * a + 0.5 * b + 0.25 * c;
    }
    const fwd = BD.decodeScanline(blurred);
    assert.strictEqual(fwd[0] && fwd[0].rawValue, upc, 'Harus terbaca normal untuk ' + upc);
    const rev = BD.decodeScanline(Float32Array.from(blurred).reverse());
    assert.strictEqual(rev[0] && rev[0].rawValue, upc, 'Harus terbaca terbalik 180° untuk ' + upc);
  });

  // Simulasi hangtag kertas termal sempit dengan tinta bar melebar (ink spread)
  const pat = BD.encodeUpcAPattern('888582618642');
  const scale = 2.0;
  const len = Math.floor(pat.length * scale);
  const spread = new Float32Array(len);
  for (let x = 0; x < len; x++) {
    const m = Math.min(pat.length - 1, Math.floor(x / scale));
    const leftM = Math.max(0, Math.floor((x - 0.5) / scale));
    const isInk = pat[m] === '1' || pat[leftM] === '1';
    spread[x] = isInk ? 30 : 225;
  }
  const spRes = BD.decodeScanline(spread);
  assert.strictEqual(spRes[0] && spRes[0].rawValue, '888582618642', 'Harus tetap terbaca meski tinta termal hangtag melebar');
});

test('UI-04 finalCheck wajib kamera: barcode & label visual sample tidak lulus tanpa foto kamera baju', () => {
  const req = {
    buyer: 'Joe Fresh',
    size: 'S',
    requiredLabels: ['Hangtag (Price Ticket RFID)', 'Main Label (Non-Barcode)'],
    upcBySize: { S: '888582618659', M: '888582618673' },
    requireCameraPhoto: true
  };

  // UPC benar tapi tanpa foto kamera -> harus gagal
  const noPhoto = R.finalCheck(req, {
    'Hangtag (Price Ticket RFID)': { upc: '888582618659', photoOk: false },
    'Main Label (Non-Barcode)': { mode: 'VISUAL', visualOk: true, photoOk: false }
  });
  assert.strictEqual(noPhoto.pass, false);
  assert.strictEqual(noPhoto.rows[0].ok, false);
  assert.match(noPhoto.rows[0].msg, /foto kamera/i);
  assert.strictEqual(noPhoto.rows[1].ok, false);

  // Foto kamera terlampir + UPC benar + visual dicentang -> lulus
  const withPhoto = R.finalCheck(req, {
    'Hangtag (Price Ticket RFID)': { upc: '888582618659', photoOk: true, source: 'kamera-live' },
    'Main Label (Non-Barcode)': { mode: 'VISUAL', visualOk: true, photoOk: true, source: 'kamera-foto' }
  });
  assert.strictEqual(withPhoto.pass, true);
  assert.strictEqual(withPhoto.rows[0].ok, true);
  assert.strictEqual(withPhoto.rows[1].ok, true);

  // Foto kamera terlampir tapi UPC salah ukuran -> tetap gagal (P-03)
  const wrongSize = R.finalCheck(req, {
    'Hangtag (Price Ticket RFID)': { upc: '888582618673', photoOk: true, source: 'kamera-foto' },
    'Main Label (Non-Barcode)': { mode: 'VISUAL', visualOk: true, photoOk: true, source: 'kamera-foto' }
  });
  assert.strictEqual(wrongSize.pass, false);
  assert.match(wrongSize.rows[0].msg, /P-03/);
});

test('Hak akses peran Bagian Produksi (produksi), Bagian Packing (packing), dan Petugas QC (qc) pada UI-10 & UI-11', () => {
  const menu = JSON.parse(JSON.stringify(D.MENU));
  assert.ok(D.ROLES.produksi, 'Peran produksi harus terdaftar di D.ROLES');
  assert.ok(D.ROLES.packing, 'Peran packing harus terdaftar di D.ROLES');
  assert.ok(D.ROLES.qc, 'Peran qc harus terdaftar di D.ROLES');

  // Bagian Produksi: bisa akses home, sr (view), po (view), production (line), qc (view), reports; tidak bisa scan atau settings
  assert.strictEqual(R.canAccessMenu(menu, 'produksi', 'home'), true);
  assert.strictEqual(R.canAccessMenu(menu, 'produksi', 'production'), true);
  assert.strictEqual(R.canPerformAction(menu, 'produksi', 'production', 'line'), true);
  assert.strictEqual(R.canPerformAction(menu, 'produksi', 'production', 'issue'), false);
  assert.strictEqual(R.canAccessMenu(menu, 'produksi', 'qc'), true);
  assert.strictEqual(R.canPerformAction(menu, 'produksi', 'qc', 'act'), false, 'Produksi hanya Lihat di Monitoring QC');
  assert.strictEqual(R.canAccessMenu(menu, 'produksi', 'scan'), false);
  assert.strictEqual(R.canAccessMenu(menu, 'produksi', 'settings'), false);

  // Bagian Packing: bisa akses home, po (view), production (packing), qc (view), reports; tidak bisa input output jahit (line), manage target, scan QC, atau settings
  assert.strictEqual(R.canAccessMenu(menu, 'packing', 'home'), true);
  assert.strictEqual(R.canAccessMenu(menu, 'packing', 'po'), true);
  assert.strictEqual(R.canAccessMenu(menu, 'packing', 'production'), true);
  assert.strictEqual(R.canPerformAction(menu, 'packing', 'production', 'packing'), true);
  assert.strictEqual(R.canPerformAction(menu, 'packing', 'production', 'line'), false);
  assert.strictEqual(R.canPerformAction(menu, 'packing', 'production', 'manage'), false);
  assert.strictEqual(R.canPerformAction(menu, 'packing', 'production', 'issue'), false);
  assert.strictEqual(R.canAccessMenu(menu, 'packing', 'qc'), true);
  assert.strictEqual(R.canPerformAction(menu, 'packing', 'qc', 'act'), false);
  assert.strictEqual(R.canAccessMenu(menu, 'packing', 'reports'), true);
  assert.strictEqual(R.canAccessMenu(menu, 'packing', 'scan'), false);
  assert.strictEqual(R.canAccessMenu(menu, 'packing', 'settings'), false);

  // Petugas QC: bisa scan & catat di Monitoring QC (act), hanya lihat di Produksi & Packing
  assert.strictEqual(R.canAccessMenu(menu, 'qc', 'qc'), true);
  assert.strictEqual(R.canPerformAction(menu, 'qc', 'qc', 'act'), true);
  assert.strictEqual(R.canPerformAction(menu, 'qc', 'production', 'issue'), false);
});




