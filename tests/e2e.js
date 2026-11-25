/*
 * Uji end-to-end frontend di browser sungguhan (Chrome/Edge headless) lewat Chrome DevTools Protocol.
 * Tanpa paket tambahan: memakai WebSocket bawaan Node 22+.
 * Jalankan: node tests/e2e.js   (screenshot disimpan di tests/screenshots/)
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const server = require('../serve.js');

const PORT = 5179;
const DEBUG_PORT = 9333;
const BASE = 'http://localhost:' + PORT + '/frontend/';
const SHOTS = path.join(__dirname, 'screenshots');
const BROWSERS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const pageErrors = [];

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise((r) => server.listen(PORT, r));
  const exe = BROWSERS.find((b) => fs.existsSync(b));
  if (!exe) throw new Error('Chrome/Edge tidak ditemukan');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-e2e-'));
  const browser = spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + DEBUG_PORT, '--user-data-dir=' + profile, '--window-size=1366,900', 'about:blank'], { stdio: 'ignore' });

  let ws;
  try {
    let targets;
    for (let i = 0; i < 50; i++) {
      try { targets = await (await fetch('http://127.0.0.1:' + DEBUG_PORT + '/json/list')).json(); if (targets.length) break; } catch (e) { /* tunggu */ }
      await sleep(200);
    }
    const page = targets.find((t) => t.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      if (msg.method === 'Runtime.exceptionThrown') pageErrors.push(msg.params.exceptionDetails.exception ? msg.params.exceptionDetails.exception.description : msg.params.exceptionDetails.text);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') pageErrors.push(msg.params.args.map((a) => a.value || a.description).join(' '));
    };
    const send = (method, params) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
    const ev = async (expr) => {
      const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.result.exceptionDetails) throw new Error(res.result.exceptionDetails.exception ? res.result.exceptionDetails.exception.description : res.result.exceptionDetails.text);
      return res.result.result.value;
    };
    const shot = async (name) => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
    };
    const check = (name, cond, detail) => { results.push({ name, ok: !!cond, detail: detail || '' }); };

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: BASE });
    await sleep(1200);

    // Helper di halaman.
    await ev(`window.T = {
      q: (s) => document.querySelector(s),
      click: (s) => { const e = document.querySelector(s); if (!e) throw new Error('Tidak ada elemen ' + s); e.click(); },
      text: (s) => { const e = document.querySelector(s); return e ? e.innerText : ''; },
      setVal: (s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); },
      menu: () => Array.from(document.querySelectorAll('.sidebar .nav-btn')).map((b) => b.getAttribute('data-arg')),
      login: (u) => { const b = document.querySelector('[data-act=logout]'); if (b) b.click(); document.querySelector('[data-user=' + u + ']').click(); }
    }; true`);

    // UI-01 Login
    check('UI-01 Halaman login tampil', await ev(`!!T.q('#loginForm') && document.querySelectorAll('[data-user]').length === 6`));
    await shot('01-login');

    // ---------------- Petugas gudang
    await ev(`T.login('budi')`);
    check('UI-02 Beranda petugas gudang tampil', await ev(`T.text('.topbar h1') === 'Beranda'`));
    const menuGudang = await ev(`T.menu()`);
    check('17.3 Menu gudang tanpa Dashboard/Laporan/Pengaturan', !menuGudang.includes('dashboard') && !menuGudang.includes('reports') && !menuGudang.includes('settings'), menuGudang.join(','));
    await shot('02-beranda-gudang');

    await ev(`T.click('[data-act=go][data-arg=scan]')`);
    check('UI-03 Layar scan tampil', await ev(`!!T.q('#scForm') && !!T.q('#camBox')`));
    check('MB-11 Watermark nama pengguna di layar scan', await ev(`T.text('.camera .watermark').includes('Budi Santoso')`));
    await ev(`T.click('[data-act=simScan][data-arg="063938201147"]')`);
    check('LAB-01 UPC valid → OK', await ev(`T.q('.result-banner').classList.contains('ok')`));
    await ev(`T.click('[data-act=simScan][data-arg="063938201147"]')`);
    check('LAB-07 F-02 scan ganda diabaikan', await ev(`document.querySelectorAll('.card table tbody tr').length >= 1 && T.text('#toast').includes('F-02')`));
    await ev(`T.click('[data-act=simScan][data-arg="063938201123"]')`);
    check('LAB-03 Boks campuran → NG V-07', await ev(`T.q('.result-banner').classList.contains('ng') && T.text('.checks').includes('V-07')`));
    await ev(`T.click('[data-act=simScan][data-arg="063938209990"]')`);
    check('LAB-02 Salah warna → NG V-04', await ev(`T.text('.checks').includes('V-04') && T.text('.checks').includes('BRIGHT WHITE')`));
    await ev(`T.click('[data-act=simScan][data-arg="195862914036"]')`);
    check('LAB-04 Style lain → NG V-06', await ev(`T.text('.checks').includes('V-06')`));
    await ev(`T.click('[data-act=simScan][data-arg="195862000012"]')`);
    check('LAB-06 Revisi lama → ditolak', await ev(`T.q('.result-banner').classList.contains('ng')`));
    await ev(`T.click('[data-act=simScan][data-arg="063938201118"]')`);
    check('F-05 Check digit salah → NG', await ev(`T.text('.checks').includes('F-05')`));
    check('D-02 Saran TOLAK karena ada style lain', await ev(`T.text('.card:has([data-act=finishReceipt])').includes('TOLAK')`));
    check('TERIMA terkunci saat ada kegagalan', await ev(`T.q('[data-act=finishReceipt]').disabled`));
    await shot('03-scan-ng');
    await ev(`T.click('[data-act=proposeReceipt]')`);
    check('D-03 Usulan dikirim ke marketing', await ev(`T.text('#toast').includes('marketing')`));

    // Jalur TERIMA lengkap
    await ev(`T.click('[data-act=resetScan]')`);
    const sizes = [['1', '063938201116'], ['2', '063938201123'], ['3', '063938201130']];
    for (const [box, code] of sizes) {
      await ev(`T.setVal('#scBox', '${box}'); T.click('[data-act=simScan][data-arg="${code}"]')`);
    }
    check('LAB-05 V-09 TERIMA terkunci sebelum semua ukuran diperiksa', await ev(`T.q('[data-act=finishReceipt]').disabled && T.text('.card:has([data-act=finishReceipt])').includes('V-09')`));
    await ev(`T.setVal('#scBox', '4'); T.click('[data-act=simScan][data-arg="063938201147"]')`);
    await ev(`T.setVal('[data-count="S"]', '2000')`);
    await ev(`T.setVal('[data-count="M"]', '3100')`);
    check('V-10 Selisih jumlah di luar toleransi → TAHAN', await ev(`T.text('.card:has([data-act=finishReceipt])').includes('TAHAN')`));
    await ev(`T.setVal('[data-count="M"]', '3010')`);
    await ev(`T.setVal('[data-count="L"]', '3000')`);
    await ev(`T.setVal('[data-count="XL"]', '1500')`);
    check('Semua ukuran + jumlah sesuai → TERIMA aktif', await ev(`!T.q('[data-act=finishReceipt]').disabled`));
    await shot('04-scan-terima');
    await ev(`T.click('[data-act=finishReceipt]')`);
    check('Penerimaan TERIMA tersimpan', await ev(`T.text('#toast').includes('TERIMA')`));

    // Titik 2: keluarkan label
    await ev(`T.click('[data-act=go][data-arg=sr]')`);
    await ev(`T.click('tr[data-arg="SR-2026-0041"]')`);
    await ev(`T.click('[data-act=srRelease]')`);
    await ev(`document.querySelector('[data-rel]').value = '063938201147'; document.querySelectorAll('[data-rel]').forEach((i, k) => { if (k) i.value = '063938201123'; }); T.q('#relForm').requestSubmit()`);
    check('S-02 Pengeluaran label salah ukuran ditolak', await ev(`T.text('#relMsg').includes('Tidak sesuai')`));
    await ev(`T.click('#relFill'); T.q('#relForm').requestSubmit()`);
    check('S-02 Label dikeluarkan + kode kantong', await ev(`T.text('.card h2 + .badge, .card .row.between .badge').length >= 0 && document.body.innerText.includes('BAG-0041')`));
    await shot('05-sample-request-gudang');

    // ---------------- Petugas sample
    await ev(`T.login('sari')`);
    await ev(`T.click('[data-act=go][data-arg=sr]')`);
    await ev(`T.click('tr[data-arg="SR-2026-0041"]')`);
    await ev(`T.click('[data-act=srReceive]')`);
    await ev(`document.querySelectorAll('[data-rcv]').forEach((c) => c.checked = true); T.q('#rcvBag').value = 'BAG-0041'; T.q('#rcvForm').requestSubmit()`);
    check('S-06 Bagian sample menerima kantong', await ev(`document.body.innerText.includes('Diterima sample')`));
    await ev(`T.click('[data-act=srAdvance]')`);
    await ev(`T.click('[data-act=srToFinal]')`);
    check('UI-04 Pemeriksaan akhir tampil', await ev(`T.text('.topbar h1') === 'Periksa Akhir Sample'`));
    check('P-06 Siap kirim terkunci sebelum LULUS', await ev(`T.q('[data-act=finalReady]').disabled`));
    await ev(`T.click('[data-act=finalFill][data-arg="Hangtag|ok"]')`);
    await ev(`T.click('[data-act=finalFill][data-arg="Care Label|wrong"]')`);
    check('P-03 Ukuran salah → GAGAL', await ev(`T.q('.result-banner').classList.contains('ng')`));
    await ev(`T.click('[data-act=finalFill][data-arg="Care Label|ok"]')`);
    await ev(`const c = T.q('[data-final-manual="Price Ticket"]'); c.checked = true; c.dispatchEvent(new Event('change'))`);
    await ev(`T.click('[data-act=finalFill][data-arg="Price Ticket|ok"]')`);
    check('P-07 Pemeriksaan manual tercatat', await ev(`document.body.innerText.includes('pemeriksaan manual')`));
    check('P-06 Semua label sesuai → LULUS, Siap kirim aktif', await ev(`T.q('.result-banner').classList.contains('ok') && !T.q('[data-act=finalReady]').disabled`));
    await shot('06-periksa-akhir-lulus');
    await ev(`T.click('[data-act=finalReady]')`);

    // ---------------- Marketing
    await ev(`T.login('rina')`);
    const menuMkt = await ev(`T.menu()`);
    check('17.3 Marketing tanpa menu Scan', !menuMkt.includes('scan'), menuMkt.join(','));
    await ev(`T.click('[data-act=go][data-arg=sr]')`);
    await ev(`T.click('tr[data-arg="SR-2026-0041"]')`);
    check('D-03 Tombol keputusan tersedia untuk marketing', await ev(`!!T.q('[data-act=srDecide][data-arg="SR-2026-0041|TAHAN"]')`));
    await ev(`T.click('[data-act=srDecide][data-arg="SR-2026-0041|TAHAN"]')`);
    await ev(`T.q('#decForm').requestSubmit()`);
    check('D-03 TAHAN wajib catatan alasan', await ev(`!!T.q('#decForm')`));
    await ev(`T.q('#decNote').value = 'Uji alasan'; T.click('[data-act=closeModal]')`);
    await ev(`T.click('[data-act=srDecide][data-arg="SR-2026-0041|LULUS"]'); T.q('#decForm').requestSubmit()`);
    check('LAB-08 Status akhir Terkirim setelah LULUS marketing', await ev(`document.body.innerText.includes('Terkirim')`));
    await shot('07-sample-request-terkirim');
    await ev(`T.click('tr[data-arg="SR-2026-0029"]')`);
    check('D-06 Eskalasi TAHAN > 30 hari tampil', await ev(`document.body.innerText.includes('Eskalasi ke atasan')`));

    await ev(`T.click('[data-act=go][data-arg=dashboard]')`);
    check('UI-07 Dashboard tampil', await ev(`T.text('.topbar h1') === 'Dashboard'`));
    check('UI-07 Usulan gudang muncul di antrean marketing', await ev(`document.body.innerText.includes('MENUNGGU MARKETING')`));
    await ev(`T.click('[data-act=rcvDecide][data-arg$="|TOLAK"]'); T.q('#rdNote').value = 'Label style lain di boks'; T.q('#rdForm').requestSubmit()`);
    check('Marketing memutuskan penerimaan', await ev(`T.text('#toast').includes('Keputusan')`));
    await shot('08-dashboard');

    // ---------------- Purchasing → marketing aktivasi revisi
    await ev(`T.login('agus')`);
    await ev(`T.click('[data-act=poUpload]')`);
    await ev(`const dt = new DataTransfer(); dt.items.add(new File(['dummy'], 'order-form-JF.xlsx')); T.q('#upXls').files = dt.files; T.q('#upForm').requestSubmit()`);
    check('L-08 Unggah membuat revisi Menunggu aktivasi', await ev(`T.text('#upResult').includes('Menunggu aktivasi')`));
    await ev(`T.click('[data-act=poTab][data-arg=list]')`);
    check('L-09 Purchasing tidak dapat mengaktifkan', await ev(`!T.q('[data-act=poActivate]')`));
    await shot('09-po-revisi');
    await ev(`T.login('rina')`);
    await ev(`T.click('[data-act=go][data-arg=po]')`);
    await ev(`T.click('[data-act=poActivate][data-arg="JF-884920"]')`);
    check('L-09 Marketing mengaktifkan revisi R2', await ev(`document.body.innerText.includes('Revisi aktif R2')`));
    await ev(`T.click('[data-act=poTab][data-arg=tools]'); T.q('#upcIn').value = '063938201118'; T.q('#upcForm').requestSubmit()`);
    check('L-02 Alat cek UPC menunjukkan digit benar', await ev(`T.text('#upcOut').includes('seharusnya 6')`));

    // ---------------- Admin
    await ev(`T.login('admin')`);
    await ev(`T.click('[data-act=go][data-arg=settings]')`);
    check('UI-08 Pengaturan tampil (AQL, perangkat)', await ev(`document.body.innerText.includes('AQL per buyer') && document.body.innerText.includes('DEV-01')`));
    await ev(`T.click('[data-act=toggleUser][data-arg=budi]')`);
    await shot('10-pengaturan');
    await ev(`T.click('[data-act=go][data-arg=reports]')`);
    check('UI-09 Laporan dan log audit tampil', await ev(`document.body.innerText.includes('Log audit') && document.body.innerText.includes('Mencabut akses pengguna')`));
    await ev(`T.q('#rpQ').value = '19162854'; T.q('#rpForm').requestSubmit()`);
    check('R-02 Pencarian riwayat per PO', await ev(`Array.from(document.querySelectorAll('.card:first-child tbody tr')).every((r) => r.innerText.includes('19162854'))`));
    await shot('11-laporan');
    await ev(`T.click('[data-act=logout]'); T.q('#lgUser').value = 'budi'; T.q('#lgPass').value = 'x'; T.q('#loginForm').requestSubmit()`);
    check('MB-06 Pengguna dicabut tidak dapat login', await ev(`!!T.q('#loginForm') && T.text('#toast').includes('dicabut')`));

    // ---------------- Hub dokumentasi
    await ev(`T.login('dewi')`);
    await ev(`T.click('[data-act=go][data-arg=docs]')`);
    for (const [tab, title] of [['memory', 'Memory'], ['progress', 'Progress'], ['lab', 'Lab'], ['blueprint', 'Blueprint']]) {
      await ev(`T.click('[data-act=docTab][data-arg=${tab}]')`);
      await sleep(500);
      check('DOC ' + title + ' termuat', await ev(`!!T.q('#docBody h1') && T.text('#docBody h1').includes('${title}')`));
    }
    await shot('12-docs-blueprint');
    await ev(`T.click('[data-act=bpDoc][data-arg=prdFinal]')`);
    await sleep(500);
    check('DOC PRD Final termuat dari Blueprint', await ev(`T.text('#docBody h1').includes('PRD')`));

    // ---------------- Tampilan ponsel
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await ev(`T.login('budi')`);
    check('Ponsel: login budi ditolak (akses dicabut di uji admin)', await ev(`!!T.q('#loginForm')`));
    await ev(`T.login('sari')`);
    check('Ponsel: navigasi bawah tampil, sidebar tersembunyi', await ev(`getComputedStyle(T.q('.bottom-nav')).display === 'flex' && getComputedStyle(T.q('.sidebar')).display === 'none'`));
    await shot('13-ponsel-beranda');
    await ev(`T.click('.bottom-nav [data-arg=scan]')`);
    await shot('14-ponsel-scan');

    check('Tidak ada error JavaScript di halaman', pageErrors.length === 0, pageErrors.join(' | '));
  } finally {
    if (ws) ws.close();
    browser.kill();
    server.close();
  }

  const pass = results.filter((r) => r.ok).length;
  results.forEach((r) => console.log((r.ok ? '✔ ' : '✖ ') + r.name + (r.ok || !r.detail ? '' : '  → ' + r.detail)));
  console.log('\n' + pass + '/' + results.length + ' lulus');
  fs.writeFileSync(path.join(__dirname, 'e2e-result.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results, pageErrors }, null, 2));
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); server.close(); process.exit(1); });

