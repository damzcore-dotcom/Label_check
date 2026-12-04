const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function makeTempDb(t) {
  const tmpDb = path.join(os.tmpdir(), 'labelcheck_backend_test_' + Date.now() + '_' + Math.random().toString(16).slice(2) + '.db');
  t.after(() => {
    [tmpDb, tmpDb + '-wal', tmpDb + '-shm'].forEach((f) => {
      if (fs.existsSync(f)) { try { fs.unlinkSync(f); } catch (_) {} }
    });
  });
  return createDbInstance(tmpDb);
}

const parsers = require('../backend/parsers.js');
const { createDbInstance, verifyPassword } = require('../backend/db.js');

const samplePo = {
  poNumber: 'JF-884920',
  buyer: 'Joe Fresh',
  style: 'JF26-K104',
  color: 'Navy Stripe',
  labelType: 'Hangtag',
  items: [
    { size: 's', upc: '058703198203', qty: 1200 },
    { size: 'M', upc: '058703198210', qty: 1800 }
  ]
};

test('Parser Excel (.xlsx) membaca baris item, menormalkan ukuran (L-03), dan mendeteksi sheet tersembunyi (M-14)', () => {
  const validBuf = parsers.buildSampleXlsx(samplePo, false);
  const parsed = parsers.parseXlsxBuffer(validBuf);
  const res = parsers.extractAndValidateTable(parsed, samplePo.color, samplePo.labelType);

  assert.equal(res.errors.length, 0);
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].size, 'S');
  // buildSampleXlsx menambahkan +250 pada item terakhir untuk simulasi revisi R2
  assert.equal(res.items[1].qty, 2050);

  // Sheet tersembunyi (M-14)
  const hiddenBuf = parsers.buildSampleXlsx(samplePo, true);
  const parsedHidden = parsers.parseXlsxBuffer(hiddenBuf);
  const resHidden = parsers.extractAndValidateTable(parsedHidden, samplePo.color, samplePo.labelType);
  assert.equal(parsedHidden.hiddenSheets.includes('OldDraft_Hidden'), true);
  assert.equal(resHidden.warnings.some(w => w.includes('M-14')), true);
});

test('Parser CSV mendeteksi formula gagal #N/A (M-13) dan check digit UPC salah (L-02)', () => {
  const csvContent = 'Style;Color;Size;UPC;Qty\nJF26-K104;Navy Stripe;S;#N/A;1200\nJF26-K104;Navy Stripe;M;058703198219;1500';
  const parsed = parsers.parseCsvBuffer(Buffer.from(csvContent, 'utf8'));
  const res = parsers.extractAndValidateTable(parsed, 'Navy Stripe', 'Hangtag');

  assert.equal(res.errors.some(e => e.includes('M-13')), true);
  assert.equal(res.errors.some(e => e.includes('L-02')), true);
});

test('Parser PDF membaca teks Layout Approval dan mengekstrak UPC 12 digit (L-01, L-02)', () => {
  const pdfBuf = parsers.buildSamplePdf(samplePo);
  const res = parsers.parsePdfLayoutBuffer(pdfBuf, samplePo.color, samplePo.labelType);
  assert.equal(res.errors.length, 0);
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].upc, '058703198203');
  assert.equal(res.items[1].upc, '058703198210');
});

test('Validasi silang Excel vs PDF (L-05), diff revisi (M-09), dan hash SHA-256 (L-04)', () => {
  const xlsBuf = parsers.buildSampleXlsx(samplePo, false);
  const pdfBuf = parsers.buildSamplePdf(samplePo);

  const xlsRes = parsers.extractAndValidateTable(parsers.parseXlsxBuffer(xlsBuf), samplePo.color, samplePo.labelType);
  const pdfRes = parsers.parsePdfLayoutBuffer(pdfBuf, samplePo.color, samplePo.labelType);
  const comp = parsers.compareAndBuildDiff(samplePo, xlsRes, pdfRes);

  assert.equal(comp.valid, true);
  assert.equal(comp.errors.length, 0);
  assert.equal(comp.diff.some(d => d.includes('1800') && d.includes('2050')), true);
  assert.equal(parsers.sha256(xlsBuf).length, 64);
});

test('Database SQLite: init bersih tanpa data dummy, autentikasi password scrypt (U-01), dan blokir perangkat dicabut (MB-09)', (t) => {
  const store = makeTempDb(t);
  store.resetToDemo();
  const snap = store.getStateSnapshot();
  assert.equal(snap.users.length >= 1, true);
  assert.equal(snap.users.some(u => u.username === 'damzaja'), true);
  assert.equal(snap.pos.length, 0);
  assert.equal(snap.srs.length, 0);
  assert.equal(snap.receipts.length, 0);
  assert.equal(snap.devices.length, 0);

  // Login berhasil dengan akun admin damzaja & password kaleng232432
  const okLogin = store.loginUser({ username: 'damzaja', password: 'kaleng232432', deviceToken: 'a8f1-9c3b-7e21' });
  assert.equal(okLogin.ok, true);
  assert.equal(okLogin.user.username, 'damzaja');
  assert.equal(typeof okLogin.sessionToken, 'string');

  // Login gagal jika kata sandi salah
  const badPass = store.loginUser({ username: 'damzaja', password: 'salah123', deviceToken: 'a8f1-9c3b-7e21' });
  assert.equal(badPass.ok, false);

  // Simulasikan perangkat dicabut dan uji pemblokiran
  const testSnap = JSON.parse(JSON.stringify(snap));
  testSnap.users.push({ username: 'operator1', name: 'Operator Gudang', role: 'gudang', password: 'password123', disabled: false });
  testSnap.devices.push({ id: 'DEV-99', token: 'a8f1-9c3b-7e21', owner: 'Operator Gudang', type: 'Ponsel', active: false });
  store.syncFromClient(testSnap);

  const revokedLogin = store.loginUser({ username: 'operator1', password: 'password123', deviceToken: 'a8f1-9c3b-7e21' });
  assert.equal(revokedLogin.ok, false);
  assert.equal(revokedLogin.error.includes('dicabut'), true);

  // Kembalikan daftar user ke kondisi semula (hanya pertahankan user asli)
  snap.users = snap.users.filter(u => u.username !== 'operator1');
  store.syncFromClient(snap);
  store.resetToDemo();
});

test('Database SQLite: pendaftaran PO baru via unggah Excel/PDF (processPoUpload) dan simpan foto bukti sampel (saveEvidencePhoto)', (t) => {
  const store = makeTempDb(t);
  store.resetToDemo();
  const xlsBuf = parsers.buildSampleXlsx(samplePo, false);
  const pdfBuf = parsers.buildSamplePdf(samplePo);

  const upRes = store.processPoUpload({
    poNumber: 'PO-TEST-9001',
    buyer: 'Joe Fresh',
    supplier: 'Avery Dennison',
    style: 'JF26-K104',
    color: 'Navy Stripe',
    adapter: 'Joe Fresh · Hangtag',
    byUser: 'Damzaja (Administrator)',
    xlsName: 'OrderForm_9001.xlsx',
    xlsBase64: xlsBuf.toString('base64'),
    pdfName: 'LayoutApproval_9001.pdf',
    pdfBase64: pdfBuf.toString('base64')
  });

  assert.equal(upRes.ok, true);
  assert.equal(upRes.rev, 'R1');
  assert.equal(upRes.state.pos.length, 1);

  // Simpan foto bukti (MB-05)
  const fakePngBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const ev = store.saveEvidencePhoto({
    poNumber: 'PO-TEST-9001',
    box: 1,
    upc: '058703198203',
    userName: 'Damzaja (Administrator)',
    dataUrl: fakePngBase64
  });
  assert.equal(ev.ok, true);
  assert.equal(typeof ev.filePath, 'string');

  // Proteksi data: syncFromClient dengan array kosong dari tab browser lama TIDAK boleh menghapus PO/Job di server
  store.syncFromClient({ pos: [], jobs: [], packingLists: [], srs: [], receipts: [] });
  assert.equal(store.getStateSnapshot().pos.length, 1);

  // Bersihkan kembali database setelah pengujian agar tetap 0 data dummy
  store.resetToDemo();
});

test('Database SQLite: pengiriman Sample Request ke buyer wajib RWBILL/AWB dan dokumen penunjang', (t) => {
  const store = makeTempDb(t);
  store.syncFromClient({
    srs: [{
      id: 'SR-TEST-9901',
      buyer: 'Joe Fresh',
      style: 'S7WR080010',
      color: 'SLATE BLUE',
      size: 'S',
      qty: 2,
      requiredLabels: ['Hangtag (Price Ticket RFID)'],
      shipDate: '2026-11-25',
      status: 'Lulus periksa',
      source: 'Form aplikasi',
      createdBy: 'Tiya',
      history: [{ status: 'Lulus periksa', by: 'Saenudin', at: '2026-11-19 14:00' }]
    }]
  });

  // Harus ditolak bila nomor RWBILL / file bukti kosong
  const missingAwb = store.saveSrShipment({ srId: 'SR-TEST-9901', courier: 'DHL Express', awbNumber: '', byUser: 'Tiya' });
  assert.equal(missingAwb.ok, false);
  const missingFile = store.saveSrShipment({ srId: 'SR-TEST-9901', courier: 'DHL Express', awbNumber: '774892013845', byUser: 'Tiya' });
  assert.equal(missingFile.ok, false);

  // Kirim lengkap dengan RWBILL + dokumen penunjang -> status menjadi Terkirim
  const okShip = store.saveSrShipment({
    srId: 'SR-TEST-9901',
    courier: 'DHL Express',
    awbNumber: '774892013845',
    shippedDate: '2026-11-19',
    note: 'Dikirim ke Toronto',
    byUser: 'Tiya',
    awbFile: { name: 'AWB_774892013845.pdf', base64: Buffer.from('%PDF-1.4 AWB').toString('base64') },
    extraDocs: [{ name: 'Commercial_Invoice.pdf', base64: Buffer.from('%PDF-1.4 INV').toString('base64') }]
  });
  assert.equal(okShip.ok, true);
  const srAfter = okShip.state.srs.find((x) => x.id === 'SR-TEST-9901');
  assert.equal(srAfter.status, 'Terkirim');
  assert.equal(srAfter.decision, 'LULUS');
  assert.equal(srAfter.shipment.awbNumber, '774892013845');
  assert.equal(srAfter.shipment.documents.length, 2);

  // Tambah dokumen susulan (POD)
  const addPod = store.saveSrShipment({
    srId: 'SR-TEST-9901',
    appendOnly: true,
    byUser: 'Tiya',
    extraDocs: [{ name: 'POD_Signed.pdf', kind: 'Proof of Delivery (POD)', base64: Buffer.from('%PDF-1.4 POD').toString('base64') }]
  });
  assert.equal(addPod.ok, true);
  assert.equal(addPod.shipment.documents.length, 3);

  // Simpan metadata SR (docref fields), dokumen acuan BOM, dan respon buyer (Appendix 1-3)
  store.syncFromClient({
    srs: [Object.assign({}, srAfter, {
      jobCode: '2615-1245',
      sampleType: 'Production / Shipment (TOP Sample)',
      submissionRound: 2,
      destination: 'Canada Retail (Loblaw / Joe Fresh)',
      packMethod: 'Folded (Lipat standar BOM)',
      season: 'Q1 2027 / Spring 3',
      attnBuyer: 'Naomi Soeandy',
      notes: 'Posisi care label kiri dalam'
    })]
  });
  const refRes = store.saveSrRefDoc({
    srId: 'SR-TEST-9901',
    byUser: 'Tiya',
    files: [{ name: 'S7WR080010_BOM.pdf', base64: Buffer.from('%PDF-1.4 BOM').toString('base64') }]
  });
  assert.equal(refRes.ok, true);
  assert.equal(refRes.refDocs.length, 1);

  const fbRes = store.saveSrBuyerFeedback({
    srId: 'SR-TEST-9901',
    status: 'Approved',
    reviewer: 'Naomi Soeandy',
    date: '2026-11-21',
    comment: 'Approved for bulk production',
    byUser: 'Tiya'
  });
  assert.equal(fbRes.ok, true);
  const srFinal = fbRes.state.srs.find((x) => x.id === 'SR-TEST-9901');
  assert.equal(srFinal.jobCode, '2615-1245');
  assert.equal(srFinal.submissionRound, 2);
  assert.equal(srFinal.refDocs.length, 1);
  assert.equal(srFinal.buyerFeedback.status, 'Approved');
  assert.equal(srFinal.buyerFeedback.reviewer, 'Naomi Soeandy');

  // Hapus dokumen acuan yang salah -> berhasil; hapus satu-satunya RWBILL -> ditolak
  const delRef = store.deleteSrDoc({ srId: 'SR-TEST-9901', section: 'ref', filePath: srFinal.refDocs[0].filePath, byUser: 'Tiya' });
  assert.equal(delRef.ok, true);
  assert.equal(delRef.state.srs.find((x) => x.id === 'SR-TEST-9901').refDocs.length, 0);
  const awbDoc = srFinal.shipment.documents.find((d) => d.kind === 'RWBILL / AWB');
  const delSoleAwb = store.deleteSrDoc({ srId: 'SR-TEST-9901', section: 'shipment', filePath: awbDoc.filePath, byUser: 'Tiya' });
  assert.equal(delSoleAwb.ok, false);

  // Bersihkan folder bukti test
  const shipFolder = path.join(__dirname, '..', 'storage', 'shipments', 'SR-TEST-9901');
  t.after(() => { try { fs.rmSync(shipFolder, { recursive: true, force: true }); } catch (e) {} });
});

test('BUG-01 & BUG-03: verifyPassword menolak salt/hash kosong dan syncFromClient tidak merusak data user/revisi PO dari tab non-admin', (t) => {
  const store = makeTempDb(t);

  // BUG-03: verifyPassword harus menolak salt atau expectedHash kosong
  assert.equal(verifyPassword('1234', '', ''), false);
  assert.equal(verifyPassword('', '', ''), false);

  // Buat akun non-admin (gudang) dan PO dengan 2 revisi melalui admin/internal sync
  store.syncFromClient({
    users: [{ username: 'budi_gudang', name: 'Budi', role: 'gudang', password: 'password123', disabled: false }],
    pos: [{
      poNumber: 'JF-SYNC-01',
      buyer: 'Joe Fresh',
      supplier: 'r-pac',
      style: 'JF26-K104',
      color: 'Navy Stripe',
      labelType: 'Hangtag',
      market: 'CA',
      activeRevision: 'R2',
      items: [{ size: 'S', upc: '058703198203', qty: 1200 }],
      revisions: [
        { rev: 'R1', date: '2026-11-18', status: 'Lama', by: 'Admin' },
        { rev: 'R2', date: '2026-11-19', status: 'Aktif', by: 'Admin' }
      ]
    }]
  });

  const loginBudi = store.loginUser({ username: 'budi_gudang', password: 'password123' });
  assert.equal(loginBudi.ok, true);
  const budiToken = loginBudi.sessionToken;

  // Simulasikan tab lama milik non-admin (Budi) yang mengirim users terbatas dan PO dengan 1 revisi saja (stale)
  store.syncFromClient({
    users: [{ username: 'budi_gudang', name: 'Budi Saja', role: 'gudang' }],
    pos: [{
      poNumber: 'JF-SYNC-01',
      buyer: 'Joe Fresh',
      supplier: 'r-pac',
      style: 'JF26-K104',
      color: 'Navy Stripe',
      labelType: 'Hangtag',
      market: 'CA',
      activeRevision: 'R1',
      items: [{ size: 'S', upc: '058703198203', qty: 1200 }],
      revisions: [
        { rev: 'R1', date: '2026-11-18', status: 'Aktif', by: 'Admin' }
      ]
    }]
  }, budiToken);
  const afterStaleSync = store.getStateSnapshot();

  // Users tidak boleh terhapus (akun admin damzaja tetap ada) dan revisi PO tetap 2 (tidak tertimpa tab stale)
  assert.equal(afterStaleSync.users.some((u) => u.username === 'damzaja'), true);
  const poCheck = afterStaleSync.pos.find((p) => p.poNumber === 'JF-SYNC-01');
  assert.equal(poCheck.revisions.length, 2);
});

test('Pilar A, B, C: Penggantian Label Sample (wajib foto), Multi-User Sample/Gudang/QC, & Produksi Massal (Override + Toggle Foto QC)', (t) => {
  const store = makeTempDb(t);
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  // Siapkan Job, VPO, dan SR (2 pcs)
  store.syncFromClient({
    jobs: [{ jobCode: '2615-TEST', buyer: 'Joe Fresh', style: 'S7TEST', season: 'Q1 2027', buyerPos: ['PO-999'], bomRequired: [] }],
    pos: [{
      poNumber: '1K-TEST-1',
      vpoNumber: '1K-TEST-1',
      jobCode: '2615-TEST',
      buyer: 'Joe Fresh',
      supplier: 'Nexgen Packaging',
      style: 'S7TEST',
      color: 'SLATE BLUE',
      labelType: 'Price Ticket RFID (JF_PRT)',
      market: 'CA',
      activeRevision: 'R1',
      items: [{ size: 'S', color: 'SLATE BLUE', upc: '888582618659', qty: 1000 }],
      revisions: [{ rev: 'R1', date: '2026-12-01', status: 'Aktif', by: 'Admin' }]
    }],
    srs: [{
      id: 'SR-MULTI-01',
      jobCode: '2615-TEST',
      buyer: 'Joe Fresh',
      style: 'S7TEST',
      color: 'SLATE BLUE',
      size: 'S',
      qty: 2,
      requiredLabels: ['Price Ticket RFID (JF_PRT)'],
      shipDate: '2026-12-10',
      status: 'Sample selesai',
      createdBy: 'Tiya',
      history: [{ status: 'Sample selesai', by: 'Saenudin', at: '2026-12-03 10:00' }]
    }]
  });

  // 1. PILAR B: Penggantian Label Sample WAJIB foto bukti cacat
  const noPhotoRpl = store.createSrReplacement({
    srId: 'SR-MULTI-01', qtyReplace: 2, labels: ['Price Ticket RFID (JF_PRT)'],
    reason: 'Salah Jahit', defectPhotoDataUrl: '', byUser: 'Saenudin'
  });
  assert.equal(noPhotoRpl.ok, false);
  assert.match(noPhotoRpl.error, /WAJIB/i);

  const okRpl = store.createSrReplacement({
    srId: 'SR-MULTI-01', qtyReplace: 2, labels: ['Price Ticket RFID (JF_PRT)'],
    reason: 'Salah Jahit', notes: '2 baju salah kerah', defectPhotoDataUrl: tinyPng, byUser: 'Saenudin'
  });
  assert.equal(okRpl.ok, true);
  assert.equal(store.issueSrReplacement({ replacementId: okRpl.id, verifiedScans: { 'Price Ticket RFID (JF_PRT)': '888582618659' }, byUser: 'Gudang 1' }).ok, true);
  const recvRpl = store.receiveSrReplacement({ replacementId: okRpl.id, byUser: 'Saenudin' });
  assert.equal(recvRpl.ok, true);
  assert.equal(recvRpl.state.srReplacements.find((r) => r.id === okRpl.id).status, 'Diterima Sample');

  // 2. PILAR A: Multi-User Sample (2 orang memeriksa Potong #1 dan Potong #2 bersamaan)
  const p1 = store.saveSrPieceCheck({
    srId: 'SR-MULTI-01', pieceNo: 1, labelName: 'Price Ticket RFID (JF_PRT)',
    mode: 'BARCODE', upc: '888582618659', photoOk: true, evidenceDataUrl: tinyPng, inspectorName: 'Saenudin'
  });
  const p2 = store.saveSrPieceCheck({
    srId: 'SR-MULTI-01', pieceNo: 2, labelName: 'Price Ticket RFID (JF_PRT)',
    mode: 'BARCODE', upc: '888582618659', photoOk: true, evidenceDataUrl: tinyPng, inspectorName: 'Sari'
  });
  assert.equal(p1.ok, true);
  assert.equal(p2.ok, true);
  const passAll = store.completeSrFinalCheck({ srId: 'SR-MULTI-01', byUser: 'Saenudin' });
  assert.equal(passAll.ok, true);
  assert.equal(passAll.state.srs.find((s) => s.id === 'SR-MULTI-01').status, 'Lulus periksa');

  // Multi-User Gudang pada PO yang sama
  store.recordWarehouseScan({ poNumber: '1K-TEST-1', boxNo: 1, upc: '888582618659', ok: true, officerName: 'Gudang A' });
  const wh2 = store.recordWarehouseScan({ poNumber: '1K-TEST-1', boxNo: 2, upc: '888582618659', ok: true, officerName: 'Gudang B' });
  assert.equal(wh2.state.warehouseScans.filter((w) => w.poNumber === '1K-TEST-1').length, 2);

  // 3. PILAR C: Produksi Massal (tanpa override ditolak, dengan override Marketing diizinkan)
  const blockedProd = store.startProductionOrder({ jobCode: '2615-TEST', byUser: 'Tiya', byRole: 'marketing' });
  assert.equal(blockedProd.ok, false);
  const ovrProd = store.startProductionOrder({ jobCode: '2615-TEST', overrideNote: 'Urgent shipment disetujui email buyer', byUser: 'Tiya', byRole: 'marketing' });
  assert.equal(ovrProd.ok, true);

  // Issuing Label ke Line & Penggantian Line
  const iss1 = store.recordLabelIssuance({ prodId: ovrProd.id, poNumber: '1K-TEST-1', lineName: 'Line 1', issueType: 'BULK_ISSUE', color: 'SLATE BLUE', size: 'S', qty: 500, scannedUpc: '888582618659', byUser: 'Gudang A' });
  assert.equal(iss1.ok, true);

  // Multi-User QC (2 petugas QC scan bersamaan; NG tanpa foto ditolak; NG dengan foto berhasil)
  const qcPass1 = store.recordQcScan({ prodId: ovrProd.id, station: 'ENDLINE_FINISHING', lineName: 'Line 1', scannedCode: '888582618659', matchedColor: 'SLATE BLUE', matchedSize: 'S', result: 'PASS', operatorName: 'QC Budi' });
  const qcNgNoPhoto = store.recordQcScan({ prodId: ovrProd.id, station: 'ENDLINE_FINISHING', lineName: 'Line 1', scannedCode: '888582618659', result: 'NG', failReason: 'Salah size', operatorName: 'QC Ani' });
  const qcNgWithPhoto = store.recordQcScan({ prodId: ovrProd.id, station: 'ENDLINE_FINISHING', lineName: 'Line 1', scannedCode: '888582618659', matchedColor: 'SLATE BLUE', matchedSize: 'S', result: 'NG', failReason: 'Salah size', photoDataUrl: tinyPng, operatorName: 'QC Ani' });
  assert.equal(qcPass1.ok, true);
  assert.equal(qcNgNoPhoto.ok, false);
  assert.equal(qcNgWithPhoto.ok, true);
  assert.equal(qcNgWithPhoto.state.qcScans.filter((q) => q.prodId === ovrProd.id).length, 2);

  // Bersihkan folder bukti test
  t.after(() => {
    ['SR-MULTI-01', 'replacements_SR-MULTI-01', 'qc_2615-TEST'].forEach((dir) => {
      try { fs.rmSync(path.join(__dirname, '..', 'storage', 'evidence', dir), { recursive: true, force: true }); } catch (e) {}
    });
  });
});

test('Target Jahit & Packing Ekspor (UI-10): Auto-seed target, update Marketing, output harian Produksi, & karton ekspor', (t) => {
  const store = makeTempDb(t);
  store.syncFromClient({
    jobs: [{ jobCode: '2615-EXP', buyer: 'Joe Fresh', style: 'S7EXP', season: 'Q2 2027', buyerPos: ['PO-EXP-01'], bomRequired: [] }],
    pos: [{
      poNumber: '1K-EXP-1',
      vpoNumber: '1K-EXP-1',
      buyerPo: 'PO-EXP-01',
      jobCode: '2615-EXP',
      buyer: 'Joe Fresh',
      supplier: 'r-pac',
      style: 'S7EXP',
      color: 'BLACK',
      labelType: 'Price Ticket RFID (JF_PRT)',
      market: 'Canada',
      activeRevision: 'R1',
      items: [
        { size: 'S', color: 'BLACK', upc: '888582618659', qty: 510, garmentQty: 500 },
        { size: 'M', color: 'BLACK', upc: '888582618666', qty: 1020, garmentQty: 1000 }
      ],
      revisions: [{ rev: 'R1', date: '2026-12-01', status: 'Aktif', by: 'Admin' }]
    }]
  });

  // 1. Start production order -> otomatis seed production_targets dari garmentQty (500 & 1000)
  const started = store.startProductionOrder({
    jobCode: '2615-EXP',
    overrideNote: 'Approved via email buyer',
    byUser: 'Tiya (Marketing)',
    byRole: 'marketing'
  });
  assert.equal(started.ok, true);
  const seededTargets = started.state.productionTargets.filter((x) => x.prodId === started.id);
  assert.equal(seededTargets.length, 2);
  assert.equal(seededTargets.find((x) => x.size === 'S').buyerPoQty, 500);
  assert.equal(seededTargets.find((x) => x.size === 'M').buyerPoQty, 1000);

  // 2. Marketing mengatur ulang target ekspor resmi, ETD, toleransi, dan target jahit
  const savedTgt = store.saveProductionTargets({
    prodId: started.id,
    buyerPo: 'PO-EXP-01 / REV-A',
    etdDate: '2027-02-15',
    destination: 'Toronto, Canada',
    tolerancePct: 3,
    sewingBufferPct: 2,
    packingMode: 'SOLID',
    pcsPerCarton: 25,
    planNote: '25 pcs/karton solid',
    targets: [
      { color: 'BLACK', size: 'S', buyerPoQty: 500, sewingTargetQty: 515, pcsPerCarton: 25 },
      { color: 'BLACK', size: 'M', buyerPoQty: 1000, sewingTargetQty: 1020, pcsPerCarton: 25 }
    ],
    byUser: 'Tiya (Marketing)'
  });
  assert.equal(savedTgt.ok, true);
  assert.equal(savedTgt.totalBuyerQty, 1500);
  assert.equal(savedTgt.totalSewQty, 1535);
  const prodObj = savedTgt.state.productionOrders.find((p) => p.id === started.id);
  assert.equal(prodObj.etdDate, '2027-02-15');
  assert.equal(prodObj.pcsPerCarton, 25);

  // 3. Bagian Produksi mencatat output Cutting & Sewing
  const outCut = store.recordProductionOutput({
    prodId: started.id, workDate: '2026-12-03', lineName: 'Cutting A', stage: 'CUTTING',
    color: 'BLACK', size: 'S', qtyGood: 515, qtyReject: 0, byUser: 'Bagian Produksi'
  });
  assert.equal(outCut.ok, true);
  const outSew = store.recordProductionOutput({
    prodId: started.id, workDate: '2026-12-03', lineName: 'Line 1', stage: 'SEWING',
    color: 'BLACK', size: 'S', qtyGood: 300, qtyReject: 5, note: 'Shift 1', byUser: 'Bagian Produksi'
  });
  assert.equal(outSew.ok, true);
  assert.equal(outSew.state.productionOutputs.filter((o) => o.prodId === started.id).length, 2);

  // 4. Catat Packing Karton Ekspor (batch 10 karton x 25 pcs = 250 pcs) + Assorted carton
  const ctn1 = store.recordExportCarton({
    prodId: started.id, cartonNo: 'CTN-001..010', cartonCount: 10, packingType: 'SOLID',
    items: [{ color: 'BLACK', size: 'S', qtyPerCarton: 25 }],
    netWeight: 5.5, grossWeight: 6.2, byUser: 'Bagian Produksi'
  });
  assert.equal(ctn1.ok, true);
  assert.equal(ctn1.totalPcs, 250);

  const ctn2 = store.recordExportCarton({
    prodId: started.id, cartonNo: 'CTN-011', cartonCount: 1, packingType: 'ASSORTED',
    items: [
      { color: 'BLACK', size: 'S', qtyPerCarton: 10 },
      { color: 'BLACK', size: 'M', qtyPerCarton: 15 }
    ],
    netWeight: 5.4, grossWeight: 6.1, byUser: 'Bagian Produksi'
  });
  assert.equal(ctn2.ok, true);
  assert.equal(ctn2.totalPcs, 25);

  // 5. QC verifikasi karton -> QC Lulus, lalu Marketing -> Siap Ekspor
  const verQc = store.updateExportCartonStatus({ cartonId: ctn1.id, status: 'QC Lulus', byUser: 'Petugas QC' });
  assert.equal(verQc.ok, true);
  assert.equal(verQc.state.exportCartons.find((c) => c.id === ctn1.id).status, 'QC Lulus');

  const verExp = store.updateExportCartonStatus({ cartonId: ctn1.id, status: 'Siap Ekspor', byUser: 'Tiya (Marketing)' });
  assert.equal(verExp.ok, true);
  assert.equal(verExp.state.exportCartons.find((c) => c.id === ctn1.id).status, 'Siap Ekspor');

  // 6. Hapus output & karton yang salah input
  assert.equal(store.deleteProductionOutput({ outputId: outCut.id, byUser: 'Bagian Produksi' }).ok, true);
  const afterDelCtn = store.deleteExportCarton({ cartonId: ctn2.id, byUser: 'Bagian Produksi' });
  assert.equal(afterDelCtn.ok, true);
  assert.equal(afterDelCtn.state.exportCartons.filter((c) => c.prodId === started.id).length, 1);

  // 7. Order produksi yang sudah Tutup / Ekspor menolak output, karton, & target baru
  assert.equal(store.updateProductionStatus({ prodId: started.id, status: 'Tutup / Ekspor', byUser: 'Tiya' }).ok, true);
  assert.equal(store.recordProductionOutput({ prodId: started.id, stage: 'SEWING', color: 'BLACK', size: 'S', qtyGood: 10 }).ok, false);
  assert.equal(store.recordExportCarton({ prodId: started.id, cartonNo: 'CTN-999', cartonCount: 1, items: [{ color: 'BLACK', size: 'S', qtyPerCarton: 10 }] }).ok, false);
});

test('Keamanan API & Integritas Sesi: 401 tanpa login, bootstrap aman, sesi kedaluwarsa, RBAC Siap Ekspor, & anti-spoofing', async (t) => {
  const { createApiHandler } = require('../backend/api.js');
  const { EventEmitter } = require('node:events');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-api-test-'));
  const dbPath = path.join(tmpDir, 'api.db');
  const api = createApiHandler(dbPath);
  t.after(() => {
    try { api.store.db.close(); } catch (e) {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  });

  function callApi(method, urlPath, body, headers) {
    return new Promise((resolve) => {
      const req = new EventEmitter();
      req.method = method;
      req.url = urlPath;
      req.headers = headers || {};
      req.destroy = () => {};
      const res = {
        statusCode: 200,
        headers: {},
        body: '',
        writeHead(st, h) { this.statusCode = st; this.headers = h || {}; },
        end(chunk) {
          this.body = chunk || '';
          let json = null;
          try { json = JSON.parse(this.body); } catch (e) {}
          resolve({ status: this.statusCode, json, body: this.body });
        }
      };
      api.handleApi(req, res, urlPath.split('?')[0]);
      setImmediate(() => {
        if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
        req.emit('end');
      });
    });
  }

  // 1. Tanpa sesi token -> POST /api/reset dan mutasi lain ditolak 401
  const unauthReset = await callApi('POST', '/api/reset', {});
  assert.equal(unauthReset.status, 401);
  const unauthSync = await callApi('POST', '/api/state/sync', { pos: [] });
  assert.equal(unauthSync.status, 401);

  // 2. GET /api/bootstrap tanpa sesi tidak membocorkan users/pos/srs/audit
  const anonBoot = await callApi('GET', '/api/bootstrap');
  assert.equal(anonBoot.status, 200);
  assert.equal(anonBoot.json.user, null);
  assert.equal(anonBoot.json.users, undefined);
  assert.equal(anonBoot.json.pos, undefined);

  // 3. Login sebagai Admin & buat user QC + Job + Order Produksi + Karton
  const adminLogin = await callApi('POST', '/api/auth/login', { username: 'damzaja', password: 'kaleng232432' });
  assert.equal(adminLogin.status, 200);
  const adminTok = adminLogin.json.sessionToken;

  api.store.syncFromClient({
    users: [
      { username: 'qc1', name: 'Petugas QC Satu', role: 'qc', password: 'secret', disabled: false }
    ],
    jobs: [{ jobCode: '2615-SEC', buyer: 'Joe Fresh', style: 'S7SEC', season: 'Q2', buyerPos: ['PO-S1'], bomRequired: [] }],
    pos: [{
      poNumber: '1K-SEC-1', vpoNumber: '1K-SEC-1', jobCode: '2615-SEC', buyer: 'Joe Fresh', supplier: 'r-pac',
      style: 'S7SEC', color: 'BLACK', labelType: 'Price Ticket RFID', market: 'CA', activeRevision: 'R1',
      items: [{ size: 'M', color: 'BLACK', upc: '888582618659', qty: 100 }],
      revisions: [{ rev: 'R1', date: '2026-12-01', status: 'Aktif', by: 'Admin' }]
    }],
    receipts: [{ id: 'RCV-SEC-1', poNumber: '1K-SEC-1', supplier: 'r-pac', style: 'S7SEC', date: '2026-12-03', decision: 'TERIMA', officer: 'Gudang', samples: 20, failed: 0 }]
  }, adminTok);

  const qcLogin = await callApi('POST', '/api/auth/login', { username: 'qc1', password: 'secret' });
  assert.equal(qcLogin.status, 200);
  const qcTok = qcLogin.json.sessionToken;

  // 4. QC tidak boleh reset DB (403) dan tidak boleh set karton ke Siap Ekspor (403), tapi boleh set QC Lulus (200)
  const qcReset = await callApi('POST', '/api/reset', {}, { 'x-session-token': qcTok });
  assert.equal(qcReset.status, 403);

  const startRes = await callApi('POST', '/api/production/start', { jobCode: '2615-SEC', overrideNote: 'Test' }, { 'x-session-token': adminTok });
  assert.equal(startRes.status, 200);
  const ctnRes = await callApi('POST', '/api/production/carton', {
    prodId: startRes.json.id, cartonNo: 'CTN-001', cartonCount: 1, packingType: 'SOLID',
    items: [{ color: 'BLACK', size: 'M', qtyPerCarton: 24 }], byUser: 'NAMA PALSU'
  }, { 'x-session-token': qcTok });
  assert.equal(ctnRes.status, 200);
  // Anti-spoofing: packedBy harus nama asli sesi QC, bukan "NAMA PALSU"
  assert.equal(ctnRes.json.state.exportCartons[0].packedBy, 'Petugas QC Satu');

  const qcToExport = await callApi('POST', '/api/production/carton/status', { cartonId: ctnRes.json.id, status: 'Siap Ekspor' }, { 'x-session-token': qcTok });
  assert.equal(qcToExport.status, 403);
  const qcToPass = await callApi('POST', '/api/production/carton/status', { cartonId: ctnRes.json.id, status: 'QC Lulus' }, { 'x-session-token': qcTok });
  assert.equal(qcToPass.status, 200);

  // 5. Proteksi receipts basi: tab lama tidak bisa mengembalikan TERIMA ke MENUNGGU MARKETING
  api.store.syncFromClient({
    receipts: [{ id: 'RCV-SEC-1', poNumber: '1K-SEC-1', supplier: 'r-pac', style: 'S7SEC', date: '2026-12-03', decision: 'MENUNGGU MARKETING', officer: 'Gudang', samples: 20, failed: 0 }]
  }, qcTok);
  assert.equal(api.store.getStateSnapshot().receipts.find((r) => r.id === 'RCV-SEC-1').decision, 'TERIMA');

  // 6. Sesi kedaluwarsa ditolak oleh getSessionUser -> 401
  api.store.db.prepare('UPDATE sessions SET last_active = ? WHERE token = ?').run(Date.now() - 120 * 60000, qcTok);
  const expiredCall = await callApi('POST', '/api/qc/scan', { prodId: startRes.json.id, result: 'PASS' }, { 'x-session-token': qcTok });
  assert.equal(expiredCall.status, 401);
});
