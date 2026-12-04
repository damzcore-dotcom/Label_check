/*
 * Server lokal terpadu (Frontend PWA + Backend REST API & Database SQLite) untuk LabelCheck.
 * Pemakaian: node serve.js  →  buka http://localhost:5178/ (atau fallback ke 5180)
 * Melayani:
 * - /           : Antarmuka Pengguna PWA (UI-01 s/d UI-09) langsung di root URL
 * - /api/*      : REST API Backend (Autentikasi, Database SQLite, Parser Excel .xlsx & PDF Layout Approval)
 * - /docs/*     : Dokumentasi Proyek (Memory, Progress, Lab, Blueprint)
 * - /storage/*  : File sampel Excel/PDF dan bukti foto pemeriksaan
 */
'use strict';
var http = require('http');
var fs = require('fs');
var path = require('path');
var createApiHandler = require('./backend/api.js').createApiHandler;

var ROOT = __dirname;
var FRONTEND_DIR = path.join(ROOT, 'frontend');
var PRIMARY_PORT = Number(process.env.PORT) || 5178;
var FALLBACK_PORT = 5180;
var api = createApiHandler();

var TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel', '.csv': 'text/csv; charset=utf-8',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

var server = http.createServer(function (req, res) {
  var parts = (req.url || '/').split('?');
  var urlPath;
  try {
    urlPath = decodeURIComponent(parts[0]);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Permintaan URL tidak valid (400 Bad Request).');
  }
  var query = parts[1] ? '?' + parts[1] : '';

  if (urlPath.indexOf('/api/') === 0) {
    return api.handleApi(req, res, urlPath);
  }

  // Halaman khusus pembersih total Service Worker & Cache lama agar browser dijamin 100% bersih dari data dummy lama
  if (urlPath === '/bersihkan' || urlPath === '/bersihkan/') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Clear-Site-Data': '"cache"'
    });
    return res.end(
      '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><title>Membersihkan Cache LabelCheck...</title></head>' +
      '<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#0f172a;color:#fff">' +
      '<div style="text-align:center"><h2 style="margin-bottom:8px">Membersihkan Data Dummy & Cache Lama...</h2><p>Mohon tunggu sebentar, mengarahkan ke sistem bersih...</p></div>' +
      '<script>' +
      '(async function(){' +
      '  try {' +
      '    ["labelcheck_state_v1","labelcheck_state_v2","labelcheck_state_v3","labelcheck_state_v4","labelcheck_state_v5","labelcheck_state_v6","labelcheck_state_v7"].forEach(function(k){ localStorage.removeItem(k); });' +
      '    if ("serviceWorker" in navigator) {' +
      '      var regs = await navigator.serviceWorker.getRegistrations();' +
      '      for (var i = 0; i < regs.length; i++) { await regs[i].unregister(); }' +
      '    }' +
      '    if ("caches" in window) {' +
      '      var keys = await caches.keys();' +
      '      for (var j = 0; j < keys.length; j++) { await caches.delete(keys[j]); }' +
      '    }' +
      '  } catch (e) {}' +
      '  location.replace("/?v=" + Date.now());' +
      '})();' +
      '</script></body></html>'
    );
  }

  // Redirect URL lama /frontend/ ke root / agar alamat di browser bersih
  if (urlPath === '/frontend' || urlPath === '/frontend/' || urlPath === '/frontend/index.html') {
    res.writeHead(301, { Location: '/' + query });
    return res.end();
  }

  if (urlPath.endsWith('/')) urlPath += 'index.html';

  // Blokir akses HTTP langsung ke file database SQLite (.db / -wal / -shm), folder backup, dan file sensitif
  if (/^\/storage\/(backups(\/|$)|[^/]*\.db(-wal|-shm)?$)/i.test(urlPath) || /\.(db|db-wal|db-shm|sqlite)$/i.test(urlPath)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Akses langsung ke berkas database ditolak (403 Forbidden).');
  }

  // Validasi ketat direktori yang diizinkan (cegah path traversal ke backend/, serve.js, dll.)
  var allowedRootDirs = [
    { prefix: '/docs/', dir: path.join(ROOT, 'docs') },
    { prefix: '/storage/evidence/', dir: path.join(ROOT, 'storage', 'evidence') },
    { prefix: '/storage/shipments/', dir: path.join(ROOT, 'storage', 'shipments') },
    { prefix: '/storage/samples/', dir: path.join(ROOT, 'storage', 'samples') },
    { prefix: '/frontend/', dir: FRONTEND_DIR }
  ];
  var matchedRoot = null;
  for (var ai = 0; ai < allowedRootDirs.length; ai++) {
    if (urlPath.indexOf(allowedRootDirs[ai].prefix) === 0) {
      matchedRoot = allowedRootDirs[ai];
      break;
    }
  }

  var file;
  var allowedBase;
  if (matchedRoot) {
    file = path.resolve(ROOT, urlPath.replace(/^\/+/, ''));
    allowedBase = path.resolve(matchedRoot.dir);
  } else {
    file = path.resolve(FRONTEND_DIR, urlPath.replace(/^\/+/, ''));
    allowedBase = path.resolve(FRONTEND_DIR);
  }

  var isInsideBase = file === allowedBase || file.indexOf(allowedBase + path.sep) === 0;
  if (!isInsideBase) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Tidak ditemukan: ' + urlPath); }
    var ext = path.extname(file).toLowerCase();
    var isVersionedAsset = query.indexOf('v=') !== -1 && (ext === '.js' || ext === '.css');
    var isImmutableMedia = (urlPath.indexOf('/storage/evidence/') === 0 || urlPath.indexOf('/storage/shipments/') === 0 || urlPath.indexOf('/icons/') === 0) &&
      (ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.webp' || ext === '.svg' || ext === '.ico');
    var headers = {
      'Content-Type': TYPES[ext] || 'application/octet-stream'
    };
    if (isVersionedAsset || isImmutableMedia) {
      // Cache ringan 24 jam di HP/Tablet untuk aset berversi (?v=xx) & foto bukti agar tidak unduh ulang terus-menerus
      headers['Cache-Control'] = 'private, max-age=86400';
    } else {
      headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0';
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
});

if (require.main === module) {
  var openBrowser = function (port) {
    if (process.env.LABELCHECK_OPEN_BROWSER !== '1' || process.platform !== 'win32') return;
    try {
      require('child_process').spawn('cmd', ['/c', 'start', '', 'http://localhost:' + port + '/'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      }).unref();
    } catch (e) { }
  };
  server.on('error', function (err) {
    if (err && err.code === 'EADDRINUSE' && PRIMARY_PORT !== FALLBACK_PORT) {
      console.log('Port ' + PRIMARY_PORT + ' sedang digunakan, beralih ke port ' + FALLBACK_PORT + '...');
      PRIMARY_PORT = FALLBACK_PORT;
      server.listen(FALLBACK_PORT, function () {
        console.log('LabelCheck (Frontend + Backend SQLite) berjalan di http://localhost:' + FALLBACK_PORT + '/');
        openBrowser(FALLBACK_PORT);
      });
    } else {
      console.error('Gagal menjalankan server:', err.message);
      process.exit(1);
    }
  });
  server.listen(PRIMARY_PORT, function () {
    console.log('LabelCheck (Frontend + Backend SQLite) berjalan di http://localhost:' + PRIMARY_PORT + '/');
    openBrowser(PRIMARY_PORT);
  });
}
module.exports = server;

