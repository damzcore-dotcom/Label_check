const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');

const Parsers = require('../backend/parsers.js');
const { createApiHandler } = require('../backend/api.js');
const Rules = require('../frontend/js/rules.js');

const ROOT = path.resolve(__dirname, '..');

function docPath(rel) {
  return path.join(ROOT, rel);
}

test('Real docref Joe Fresh: PackingList ZIP (Price Ticket 11 xlsx + Care Label OLE2 BIFF8 .xls + ZIP-disguised .xls)', () => {
  const ptZip = fs.readFileSync(docPath('docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/2615-1031/Packing List/PACKING LSIT -Price Ticket.zip'));
  const ptParsed = Parsers.parseSpreadsheetBuffer(ptZip, 'PACKING LSIT -Price Ticket.zip');
  assert.ok(Array.isArray(ptParsed.sheets) && ptParsed.sheets.length > 0);
  const ptRes = Parsers.extractAndValidateTable(ptParsed, 'BLACK / BRIGHT WHITE', 'Price Ticket');
  assert.equal(ptRes.errors.length, 0);
  assert.ok(ptRes.items.length >= 10);
  assert.ok(ptRes.items.some(it => it.color === 'BLACK' || it.color === 'BRIGHT WHITE'));

  const careZip = fs.readFileSync(docPath('docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/2615-1031/Packing List/PACKING LSIT - CARE LABEL.zip'));
  const careParsed = Parsers.parseSpreadsheetBuffer(careZip, 'PACKING LSIT - CARE LABEL.zip');
  assert.ok(Array.isArray(careParsed.sheets) && careParsed.sheets.length > 0);
  const careRes = Parsers.extractAndValidateTable(careParsed, 'BLACK', 'Care Label');
  assert.equal(careRes.errors.length, 0);
  assert.ok(careRes.items.length >= 1);

  const disguisedXls = fs.readFileSync(docPath('docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/2615-1031/Packing List/PackingList 1669475.xls'));
  const disParsed = Parsers.parseSpreadsheetBuffer(disguisedXls, 'PackingList 1669475.xls');
  assert.ok(Array.isArray(disParsed.sheets) && disParsed.sheets.length > 0);
  const disRes = Parsers.extractAndValidateTable(disParsed, 'BLACK', 'Main Label');
  assert.equal(disRes.errors.length, 0);
  assert.ok(disRes.items.length >= 1);
});

test('Real docref Joe Fresh: Loblaw PO Sheet PDF (4885179368.pdf) dan r-pac PI PDF (PI 2615-1031)', () => {
  const poSheetBuf = fs.readFileSync(docPath('docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/2615-1031/PO Sheet/4885179368.pdf'));
  const poSheet = Parsers.parsePdfLayoutBuffer(poSheetBuf, 'BLACK', 'Carton');
  assert.equal(poSheet.errors.length, 0);
  assert.ok(Array.isArray(poSheet.items) && poSheet.items.length > 0);
  assert.ok(poSheet.items.some(it => Rules.isValidGtin14(it.caseUpc)));

  const piBuf = fs.readFileSync(docPath('docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/2615-1031/PI 2615-1031 # SOB261123531.pdf'));
  const piParsed = Parsers.parsePdfLayoutBuffer(piBuf, 'BLACK', 'Care Label');
  assert.equal(piParsed.errors.length, 0);
  assert.ok(piParsed.pdfProofType);
});

test('Real docref Joe Fresh 2615-1245: PL r-pac multi-job difilter per VPO, subtotal diabaikan, PO Sheet Loblaw per size', () => {
  const base = 'docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/2615-1245/';
  const plParsed = Parsers.parseSpreadsheetBuffer(fs.readFileSync(docPath(base + 'PL/POB0261277802.xls')), 'POB0261277802.xls');
  const plRes = Parsers.extractAndValidateTable(plParsed, 'LINEN / SLATE BLUE', 'Size Loop (Non-Barcode)', '5A-101245-1', 'S7WR080010', { buyer: 'Joe Fresh', hasBarcode: false });
  assert.equal(plRes.errors.length, 0);
  const sum = (arr) => arr.reduce((a, i) => a + i.qty, 0);
  const f5a = Parsers.filterItemsForVpo(plRes.items, '5A-101245-1');
  assert.equal(f5a.items.length, 6);
  assert.equal(sum(f5a.items), 17100);
  const f1a = Parsers.filterItemsForVpo(plRes.items, '1A-101245-1');
  assert.equal(f1a.items.length, 1);
  assert.equal(sum(f1a.items), 17080);

  const dmsParsed = Parsers.parseSpreadsheetBuffer(fs.readFileSync(docPath(base + 'PL/DMS154580  POB0261277852 JF.xlsx')), 'DMS.xlsx');
  const dmsRes = Parsers.extractAndValidateTable(dmsParsed, 'LINEN / SLATE BLUE', 'Hangtag', '2K-101245-1', 'S7WR080010', { buyer: 'Joe Fresh', hasBarcode: false });
  const f2k = Parsers.filterItemsForVpo(dmsRes.items, '2K-101245-1');
  assert.equal(f2k.items.length, 1);
  assert.equal(sum(f2k.items), 17000);

  const poPdf = Parsers.parsePdfLayoutBuffer(fs.readFileSync(docPath(base + 'PO Sheet/4885454688 60 1245.pdf')), 'LINEN / SLATE BLUE', 'Hangtag (Price Ticket RFID)', { buyer: 'Joe Fresh', hasBarcode: true });
  assert.equal(poPdf.items.length, 12);
  const linenM = poPdf.items.find((i) => i.color === 'LINEN' && i.size === 'M');
  assert.equal(linenM.upc, '888582618666');
  assert.equal(linenM.qty, 1363);

  // Label BOM Joe Fresh non-barcode tidak boleh diminta scan UPC
  assert.equal(Rules.isBarcodeLabelType('Size/COO Loop (JF_PL)', undefined, 'Joe Fresh'), false);
  assert.equal(Rules.isBarcodeLabelType('Hangtag Tambahan (JF_HGT)', undefined, 'Joe Fresh'), false);
  assert.equal(Rules.isBarcodeLabelType('Price Ticket RFID (JF_PRT)', undefined, 'Joe Fresh'), true);
  assert.equal(Rules.isBarcodeLabelType('Care Label (JF_CC)', undefined, 'Joe Fresh'), true);
});

test('Real docref Carter\'s: GTIN-PSTK horizontal MIX matrix, Carton Sticker WMG tanpa kolom size, Care Label GCL, dan PDF terproteksi (tanpa UPC palsu)', () => {
  const mixBuf = fs.readFileSync(docPath('docref/PO Carters 2026/2615-0416 Baby/PO/1 - 05022026/Retail Sticker GTIN-PSTK ( 5L-100416-1 ) .xlsx'));
  const mixParsed = Parsers.parseSpreadsheetBuffer(mixBuf, 'Retail Sticker GTIN-PSTK ( 5L-100416-1 ) .xlsx');
  assert.ok(Array.isArray(mixParsed.sheets) && mixParsed.sheets.length > 0);
  const mixRes = Parsers.extractAndValidateTable(mixParsed, 'MULTI', 'Ecom / Polybag');
  assert.equal(mixRes.errors.length, 0);
  assert.ok(mixRes.items.length >= 4);
  // Pastikan format MIX mengekstrak seluruh rasio size tanpa pernah mengarang UPC palsu (PENDING_LAYOUT hingga Proof diunggah)
  assert.ok(mixRes.items.every(it => it.prepackMode === 'MIX' && it.upcStatus === 'PENDING_LAYOUT' && it.upc === null));

  const wmgBuf = fs.readFileSync(docPath('docref/PO Carters 2026/2615-1018 COM/PO/Sticker Carton WMG-NMS-002-R1-COM ( 8L-101018-1 WD ).xlsx'));
  const wmgParsed = Parsers.parseSpreadsheetBuffer(wmgBuf, 'Sticker Carton WMG-NMS-002-R1-COM ( 8L-101018-1 WD ).xlsx');
  assert.ok(Array.isArray(wmgParsed.sheets) && wmgParsed.sheets.length > 0);
  const wmgRes = Parsers.extractAndValidateTable(wmgParsed, 'IVY', 'Carton Sticker');
  assert.equal(wmgRes.errors.length, 0);
  assert.ok(wmgRes.items.length >= 1);
  // Pastikan tidak pernah mengisi UPC fiktif jika Excel belum mencantumkan UPC
  wmgRes.items.forEach((it) => {
    if (it.upcStatus === 'PENDING_LAYOUT' || it.upcStatus === 'NON_BARCODE') {
      assert.ok(!it.upc || it.upc === 'PENDING_LAYOUT' || it.upc === 'NON_BARCODE');
    }
  });

  const gclBuf = fs.readFileSync(docPath('docref/PO Carters 2026/2615-1018 COM/PO/Care Label GCL134419 ( 2A-101018-1A & 1B WD, WDI ).xlsx'));
  const gclParsed = Parsers.parseSpreadsheetBuffer(gclBuf, 'Care Label GCL134419 ( 2A-101018-1A & 1B WD, WDI ).xlsx');
  assert.ok(Array.isArray(gclParsed.sheets) && gclParsed.sheets.length > 0);
  const gclRes = Parsers.extractAndValidateTable(gclParsed, 'IVY', 'Care Label');
  assert.equal(gclRes.errors.length, 0);
  assert.ok(gclRes.items.length >= 1);

  const encPdfBuf = fs.readFileSync(docPath('docref/PO Carters 2026/2615-1018 COM/PO/Layout/PA00016511-WKT137660-THWC-PXVN-V9GTLH1-4-254228-000-00-G1412243585-260727.pdf'));
  const encPdf = Parsers.parsePdfLayoutBuffer(encPdfBuf, 'IVY', 'Hangtag US');
  assert.equal(encPdf.pdfProofType, 'PROTECTED_PROOF');
  assert.ok(encPdf.warnings.some(w => /L-06|Encrypt|terproteksi/i.test(w)));
});

test('Aturan multi-warna (V-04), GTIN-14 Karton (L-02), Visual Non-Barcode (M-15), Batas Klaim Supplier, dan Final Check campuran', () => {
  const multiPo = {
    poNumber: '1K-101031-1',
    buyer: 'Joe Fresh',
    style: 'GJ26F18034',
    color: 'BLACK / BRIGHT WHITE',
    labelType: 'Hangtag',
    activeRevision: 'R1',
    items: [
      { color: 'BLACK', size: 'S', upc: '058703198203', qty: 600 },
      { color: 'BRIGHT WHITE', size: 'S', upc: '058703198210', qty: 400 }
    ]
  };
  const master = [
    { upc: '058703198203', poNumber: '1K-101031-1', style: 'GJ26F18034', color: 'BLACK', size: 'S', revision: 'R1' },
    { upc: '058703198210', poNumber: '1K-101031-1', style: 'GJ26F18034', color: 'BRIGHT WHITE', size: 'S', revision: 'R1' }
  ];

  // Scan BLACK saat targetColor BRIGHT WHITE harus gagal V-04
  const wrongColor = Rules.verifySample('058703198203', { po: multiPo, master, boxScans: [], targetColor: 'BRIGHT WHITE' });
  assert.equal(wrongColor.ok, false);
  assert.equal(wrongColor.checks.find(c => c.id === 'V-04').ok, false);

  // Scan BRIGHT WHITE saat targetColor BRIGHT WHITE harus lulus
  const rightColor = Rules.verifySample('058703198210', { po: multiPo, master, boxScans: [], targetColor: 'BRIGHT WHITE' });
  assert.equal(rightColor.ok, true);

  // GTIN-14 check digit Mod-10
  const base13 = '1005870319820';
  const gtin14 = base13 + Rules.mod10CheckDigit(base13);
  assert.equal(Rules.isValidGtin14(gtin14), true);
  assert.equal(Rules.isValidSupportedBarcode(gtin14, true), true);

  // Visual non-barcode
  const visOk = Rules.verifyVisualLabel({
    buyerLogoOk: true, styleOk: true, colorSizeOk: true, careTextOk: true, hasPhoto: true, selectedSize: 'M', selectedColor: 'IVY'
  }, { po: { style: '1W843410', buyer: "Carter's" } });
  assert.equal(visOk.ok, true);

  const visFail = Rules.verifyVisualLabel({
    buyerLogoOk: false, styleOk: true, colorSizeOk: true, careTextOk: true, hasPhoto: true, selectedSize: 'M'
  }, { po: { style: '1W843410', buyer: "Carter's" } });
  assert.equal(visFail.ok, false);

  // Batas klaim supplier
  const overdueClaim = Rules.calcClaimStatus('2026-01-01', 3, '2026-01-10');
  assert.equal(overdueClaim.expired, true);
  const activeClaim = Rules.calcClaimStatus('2026-01-08', 7, '2026-01-10');
  assert.equal(activeClaim.expired, false);
  assert.equal(activeClaim.remainingDays, 5);

  // Final Check campuran: Main Label (Visual Non-Barcode) + Hangtag US (Barcode)
  const sr = {
    buyer: "Carter's",
    size: 'S',
    requiredLabels: ['Main Label', 'Hangtag US'],
    upcBySize: { S: '058703198203' }
  };
  const fc = Rules.finalCheck(sr, {
    'Main Label': { mode: 'VISUAL', visualOk: true, photoOk: true },
    'Hangtag US': { upc: '058703198203' }
  });
  assert.equal(fc.pass, true);
});

test('End-to-End Backend API & SQLite: Upload Job + VPO Carter\'s dengan konfirmasi Proof manual & Upload Packing List ZIP Joe Fresh', async (t) => {
  const tmpDb = path.join(os.tmpdir(), 'labelcheck_docref_test_' + Date.now() + '.db');
  const api = createApiHandler(tmpDb);

  t.after(() => {
    [tmpDb, tmpDb + '-wal', tmpDb + '-shm'].forEach((f) => {
      if (fs.existsSync(f)) {
        try { fs.unlinkSync(f); } catch (_) {}
      }
    });
  });

  // 1. Upload Carter's Hangtag Excel + Protected Proof PDF + manualItems confirmation via processPoUpload
  const hangtagXls = fs.readFileSync(docPath('docref/PO Carters 2026/2615-1018 COM/PO/Hangtag WKT-137660 ( 1K-101018-1 WD, WDI ).xlsx'));
  const protPdf = fs.readFileSync(docPath('docref/PO Carters 2026/2615-1018 COM/PO/Layout/PA00016511-WKT137660-THWC-PXVN-V9GTLH1-4-254228-000-00-G1412243585-260727.pdf'));

  const upRes = api.store.processPoUpload({
    poNumber: '1K-101018-1',
    vpoNumber: '1K-101018-1',
    jobCode: '2615-1018',
    buyerPo: '19162890',
    buyer: "Carter's",
    supplier: 'Avery Dennison',
    claimWindowDays: 7,
    style: '1W843410',
    color: 'IVY',
    adapter: "Carter's · Hangtag US",
    wave: 'Wave 1',
    manualItems: [
      { color: 'IVY', size: '12M', upc: '058703198203' },
      { color: 'IVY', size: '18M', upc: '058703198210' }
    ],
    byUser: 'Purchasing Test',
    xlsName: 'Hangtag WKT-137660 ( 1K-101018-1 WD, WDI ).xlsx',
    xlsBase64: hangtagXls.toString('base64'),
    pdfName: 'PA00016511-WKT137660.pdf',
    pdfBase64: protPdf.toString('base64')
  });

  assert.equal(upRes.ok, true, JSON.stringify(upRes));
  assert.ok(upRes.state.jobs.some(j => j.jobCode === '2615-1018'));
  const createdPo = upRes.state.pos.find(p => p.poNumber === '1K-101018-1');
  assert.ok(createdPo);
  assert.equal(createdPo.jobCode, '2615-1018');
  assert.equal(createdPo.claimWindowDays, 7);

  // 2. Upload Packing List via HTTP route POST /api/packing-list/upload (dengan sesi login valid)
  const adminSess = api.store.loginUser({ username: 'damzaja', password: 'kaleng232432', deviceToken: '' });
  assert.equal(adminSess.ok, true);
  const plZip = fs.readFileSync(docPath('docref/JOE FRESH Q1 2027 From October, Nov & Dec 2026/2615-1031/Packing List/PACKING LSIT -Price Ticket.zip'));

  async function postPl(poNumber, dnNumber) {
    let status = 0;
    let json = null;
    const req = Readable.from([Buffer.from(JSON.stringify({
      poNumber: poNumber,
      dnNumber: dnNumber,
      receivedDate: '2026-10-15',
      byUser: 'Gudang Test',
      fileName: 'PACKING LSIT -Price Ticket.zip',
      fileBase64: plZip.toString('base64')
    }))]);
    req.method = 'POST';
    req.url = '/api/packing-list/upload';
    req.headers = { 'content-type': 'application/json', 'x-session-token': adminSess.sessionToken };
    const resMock = {
      writeHead(s) { status = s; },
      end(body) { json = JSON.parse(String(body || '{}')); }
    };
    await api.handleApi(req, resMock, '/api/packing-list/upload');
    return { status, json };
  }

  // 2a. PL multi-job Joe Fresh tidak boleh masuk ke VPO Carter's (M-16)
  const wrong = await postPl('1K-101018-1', 'SJ-CAR-001');
  assert.equal(wrong.status, 200);
  assert.equal(wrong.json.ok, false);
  assert.match(wrong.json.error, /M-16/);

  // 2b. Daftarkan VPO Joe Fresh 1K-101031-1 dari ZIP yang sama (hanya baris VPO ini yang diambil)
  const jfRes = api.store.processPoUpload({
    poNumber: '1K-101031-1',
    vpoNumber: '1K-101031-1',
    jobCode: '2615-1031',
    buyer: 'Joe Fresh',
    supplier: 'Nexgen Packaging',
    style: 'GJ26F18034',
    color: 'BLACK / BRIGHT WHITE',
    adapter: 'Joe Fresh · Hangtag (Price Ticket RFID)',
    byUser: 'Purchasing Test',
    xlsName: 'PACKING LSIT -Price Ticket.zip',
    xlsBase64: plZip.toString('base64')
  });
  assert.equal(jfRes.ok, true, JSON.stringify(jfRes.validation && jfRes.validation.errors));
  const jfPo = jfRes.state.pos.find(p => p.poNumber === '1K-101031-1');
  assert.ok(jfPo && jfPo.items.length > 0 && jfPo.items.length < 107);

  // 2c. Upload PL ke VPO yang benar berhasil dan hanya menghitung baris VPO tersebut
  const ok = await postPl('1K-101031-1', 'SJ-JF-001');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.ok, true, ok.json.error);
  assert.ok(ok.json.packingList.totalQty > 0);
  assert.ok(ok.json.state.packingLists.some(pl => pl.dnNumber === 'SJ-JF-001'));
});
