/*
 * Mesin aturan verifikasi (sisi frontend, untuk simulasi dan validasi awal).
 * Acuan: PRD Final v0.3 bagian 7.2, 7.3, 7.4, 7.9, 7.15.
 * Dapat dipakai di browser (window.Rules) dan di Node (require) untuk pengujian.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // L-02 / F-05: validasi check digit UPC-A (12 digit). EAN-13 diawali 0 diterima sebagai UPC-A.
  function normalizeBarcode(code) {
    var s = String(code || '').replace(/\D/g, '');
    if (s.length === 13 && s[0] === '0') s = s.slice(1);
    return s;
  }

  function upcCheckDigit(first11) {
    var sum = 0;
    for (var i = 0; i < 11; i++) sum += Number(first11[i]) * (i % 2 === 0 ? 3 : 1);
    return (10 - (sum % 10)) % 10;
  }

  function mod10CheckDigit(digitsWithoutCheck) {
    var sum = 0;
    var len = digitsWithoutCheck.length;
    for (var i = 0; i < len; i++) {
      var posFromRight = len - i; // 1 = rightmost before check digit -> weight 3
      var weight = posFromRight % 2 === 1 ? 3 : 1;
      sum += Number(digitsWithoutCheck[i]) * weight;
    }
    return (10 - (sum % 10)) % 10;
  }

  function isValidUpcA(code) {
    var s = normalizeBarcode(code);
    if (!/^\d{12}$/.test(s)) return false;
    return upcCheckDigit(s.slice(0, 11)) === Number(s[11]);
  }

  function isValidGtin14(code) {
    var s = String(code || '').replace(/\D/g, '');
    if (!/^\d{14}$/.test(s)) return false;
    return mod10CheckDigit(s.slice(0, 13)) === Number(s[13]);
  }

  function isValidSupportedBarcode(code, allowGtin14) {
    if (isValidUpcA(code)) return true;
    if (allowGtin14 && isValidGtin14(code)) return true;
    return false;
  }

  // L-03: normalisasi penulisan ukuran antar dokumen (termasuk format dwibahasa Joe Fresh & range Carter's).
  var SIZE_MAP = {
    pre: 'PRE', p: 'PRE', preemie: 'PRE',
    nb: 'NB', newborn: 'NB',
    '3m': '3M', '6m': '6M', '9m': '9M', '12m': '12M', '18m': '18M', '24m': '24M',
    '2t': '2T', '3t': '3T', '4t': '4T', '5t': '5T',
    xs: 'XS', 'xs/tp': 'XS', tp: 'XS',
    s: 'S', 's/p': 'S',
    m: 'M', 'm/m': 'M',
    l: 'L', 'l/g': 'L',
    xl: 'XL', 'xl/tg': 'XL', tg: 'XL',
    xxl: 'XXL', 'xxl/ttg': 'XXL', ttg: 'XXL',
    '0-3m~24m': '0-3M~24M', '0-3~24m': '0-3M~24M',
    all: 'ALL', osz: 'OSZ', mix: 'MIX'
  };
  function normalizeSize(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var k = s.toLowerCase().replace(/\s+/g, '');
    if (SIZE_MAP[k]) return SIZE_MAP[k];
    // Tangani bentuk "S / P" -> "s/p" sudah diatasi replace(/\s+/g,''), cek juga jika ada "0-3" -> "0-3M"
    if (/^\d{1,2}-\d{1,2}$/.test(k)) return k.toUpperCase();
    return s.toUpperCase();
  }

  function isBarcodeLabelType(labelType, hasBarcodeFlag, buyer) {
    if (hasBarcodeFlag === false || hasBarcodeFlag === 0) return false;
    var lt = String(labelType || '').toLowerCase();
    if (/non-?barcode|main\s*label|size\s*loop|size\s*\/\s*coo\s*loop|coo\s*loop|jf_pl|jf_hgt|hangtag\s*tambahan|brand\s*hangtag|hanger\s*sticker|whs|wmg|carton\s*sticker(?!.*gtin-14)/.test(lt)) {
      if (lt.indexOf('gtin-14') !== -1 || lt.indexOf('pcs34') !== -1) return true;
      return false;
    }
    if (buyer && /carter/i.test(String(buyer)) && /care\s*label|gcl/.test(lt) && hasBarcodeFlag !== true) {
      return false;
    }
    return true;
  }

  /*
   * Verifikasi satu sampel scan di titik 1 (penerimaan gudang).
   * ctx = { po, master, boxScans }
   *   po: { poNumber, style, color, activeRevision, items:[{upc,size,color,labelType,qty}] }
   *   master: daftar seluruh UPC terdaftar [{upc, style, color, size, poNumber, revision}]
   *   boxScans: daftar UPC yang sudah lulus di boks yang sama
   * Mengembalikan { ok, upc, checks:[{id, ok, msg}], item }
   */
  function verifySample(rawCode, ctx) {
    var upc = normalizeBarcode(rawCode);
    var checks = [];
    var add = function (id, ok, msg) { checks.push({ id: id, ok: ok, msg: msg }); };
    var ltLower = String(ctx.po.labelType || '').toLowerCase();
    var allowGtin14 = !!(ctx.po.allowGtin14 || ltLower.indexOf('gtin-14') !== -1 || ltLower.indexOf('carton') !== -1 || ltLower.indexOf('polybag') !== -1);

    // F-05 check digit (UPC-A 12 digit atau GTIN-14 jika carton/master)
    var validDigit = isValidSupportedBarcode(upc, allowGtin14);
    add('F-05', validDigit, validDigit
      ? (upc.length === 14 ? 'Check digit GTIN-14 valid' : 'Check digit UPC-A valid')
      : 'Barcode bukan ' + (allowGtin14 ? 'UPC-A/GTIN-14' : 'UPC-A') + ' valid (check digit salah atau panjang tidak sesuai)');
    if (!validDigit) return finish();

    // V-01 terdaftar di master data (cocokkan retail upc, masterUpc, atau caseUpc)
    var reg = ctx.master.filter(function (m) {
      return m.upc === upc || m.masterUpc === upc || m.caseUpc === upc;
    })[0];
    add('V-01', !!reg, reg ? 'UPC terdaftar di master data' : 'UPC tidak terdaftar di master data');
    if (!reg) return finish();

    // M-06 revisi lama
    if (reg.poNumber === ctx.po.poNumber && reg.revision !== ctx.po.activeRevision) {
      add('M-06', false, 'UPC dari revisi lama (' + reg.revision + '), revisi aktif ' + ctx.po.activeRevision);
      return finish();
    }

    // V-06 style lain
    var sameStyle = reg.style === ctx.po.style;
    add('V-06', sameStyle, sameStyle ? 'Style sesuai (' + reg.style + ')' : 'UPC milik style lain (' + reg.style + ')');
    if (!sameStyle) return finish();

    // V-04 warna (mendukung 1 PO Multi-Color seperti Joe Fresh BLACK + BRIGHT WHITE)
    var validColors = {};
    String(ctx.po.color || '').split(/[/,|]/).forEach(function (c) {
      var k = c.trim().toUpperCase();
      if (k && k !== '-') validColors[k] = true;
    });
    (ctx.po.items || []).forEach(function (i) {
      var k = String(i.color || '').trim().toUpperCase();
      if (k && k !== '-') validColors[k] = true;
    });
    var regColor = String(reg.color || '').trim().toUpperCase();
    var targetColor = ctx.targetColor ? String(ctx.targetColor).trim().toUpperCase() : '';
    var sameColor = targetColor ? (regColor === targetColor) : !!validColors[regColor];
    var expectedColorLabel = targetColor || ctx.po.color;
    add('V-04', sameColor, sameColor ? 'Warna sesuai PO (' + reg.color + ')' : 'Warna ' + reg.color + ' tidak sesuai PO (seharusnya ' + expectedColorLabel + ')');
    if (!sameColor) return finish();

    // V-02 termasuk dalam PO (retail UPC maupun Master/Case GTIN-14)
    var item = ctx.po.items.filter(function (i) {
      return i.upc === upc || i.masterUpc === upc || i.caseUpc === upc;
    })[0];
    add('V-02', !!item, item ? 'UPC termasuk PO ' + ctx.po.poNumber + ' ukuran ' + item.size : 'UPC tidak termasuk dalam PO ' + ctx.po.poNumber);
    if (!item) return finish();

    // V-07 isi boks campuran
    var others = (ctx.boxScans || []).filter(function (u) { return u !== upc; });
    var mixed = others.length > 0;
    add('V-07', !mixed, mixed ? 'Isi boks campuran: boks sudah berisi UPC lain (' + others[0] + ')' : 'Isi boks seragam');

    return finish(item);

    function finish(it) {
      return {
        upc: upc,
        ok: checks.length > 0 && checks.every(function (c) { return c.ok; }),
        checks: checks,
        item: it || null
      };
    }
  }

  // P-07 Visual: Verifikasi Label Non-Barcode (Main Label, Size Loop, Hanger/Carton Sticker, Care Label Carter's)
  function verifyVisualLabel(checklist, ctx) {
    var cl = checklist || {};
    var po = (ctx && ctx.po) || {};
    var checks = [
      { id: 'VIS-01', ok: !!cl.buyerLogoOk, msg: cl.buyerLogoOk ? 'Logo & nama buyer sesuai (' + (po.buyer || '-') + ')' : 'Logo / nama buyer belum dicentang' },
      { id: 'VIS-02', ok: !!cl.styleOk, msg: cl.styleOk ? 'Kode Style / Item sesuai (' + (po.style || '-') + ')' : 'Style / kode item belum dikonfirmasi' },
      { id: 'VIS-03', ok: !!cl.colorSizeOk, msg: cl.colorSizeOk ? 'Warna / Ukuran cetak sesuai (' + (cl.selectedSize || po.color || '-') + ')' : 'Ukuran / warna teks cetak belum dikonfirmasi' },
      { id: 'VIS-04', ok: !!cl.careTextOk, msg: cl.careTextOk ? 'Teks care / COO / Oekotex / RN sesuai layout' : 'Teks care / COO / regulasi belum diperiksa' }
    ];
    if (cl.requireUpcText) {
      checks.push({
        id: 'VIS-05',
        ok: !!cl.upcTextOk,
        msg: cl.upcTextOk ? 'Angka teks UPC cetak cocok dengan Proof PDF' : 'Angka teks UPC cetak pada care label belum dikonfirmasi'
      });
    }
    checks.push({
      id: 'MB-05',
      ok: !!cl.hasPhoto,
      msg: cl.hasPhoto ? 'Foto bukti fisik tersimpan ke server' : 'Wajib ambil foto bukti label non-barcode (MB-05)'
    });
    return {
      mode: 'VISUAL',
      upc: 'VISUAL-' + String(cl.selectedSize || 'ALL'),
      ok: checks.every(function (c) { return c.ok; }),
      checks: checks,
      item: { size: cl.selectedSize || 'ALL', color: cl.selectedColor || po.color || '-' }
    };
  }

  // V-09: semua ukuran (atau kombinasi warna+ukuran jika Multi-Color) di PO sudah punya minimal satu sampel lulus.
  function sizeCoverage(po, passedUpcs, targetColor) {
    var sizes = {};
    var items = (po && po.items) || [];
    var distinctColors = {};
    items.forEach(function (i) {
      if (i.color && i.color !== '-') distinctColors[String(i.color).trim().toUpperCase()] = true;
    });
    var isMultiColor = Object.keys(distinctColors).length > 1 && !targetColor;
    items.forEach(function (i) {
      if (targetColor && String(i.color || '').trim().toUpperCase() !== String(targetColor).trim().toUpperCase()) return;
      var key = isMultiColor ? (String(i.color || po.color || '').trim() + ' · ' + i.size) : i.size;
      sizes[key] = sizes[key] || {
        key: key,
        size: i.size,
        color: i.color || po.color,
        upc: i.upc || i.masterUpc || i.caseUpc || '-',
        expected: i.qty,
        scanned: 0
      };
    });
    (passedUpcs || []).forEach(function (u) {
      var matches = items.filter(function (i) {
        return i.upc === u || i.masterUpc === u || i.caseUpc === u || ('VISUAL-' + i.size) === u;
      });
      matches.forEach(function (it) {
        var key = isMultiColor ? (String(it.color || po.color || '').trim() + ' · ' + it.size) : it.size;
        if (sizes[key]) sizes[key].scanned++;
      });
    });
    var list = Object.keys(sizes).map(function (k) { return sizes[k]; });
    return { list: list, complete: list.length > 0 && list.every(function (s) { return s.scanned > 0; }) };
  }

  // Batas klaim supplier (r-pac 3 hari / 72 jam, Nexgen 5 hari, Avery / PT. Ceka 7 hari)
  function calcClaimStatus(receivedDate, claimWindowDays, nowDate) {
    if (!receivedDate) return null;
    var win = Number(claimWindowDays) || 7;
    var rec = new Date(receivedDate);
    var ref = nowDate ? new Date(nowDate) : new Date();
    if (isNaN(rec.getTime()) || isNaN(ref.getTime())) return null;
    var deadline = new Date(rec.getTime() + win * 86400000);
    var remainingDays = Math.ceil((deadline.getTime() - ref.getTime()) / 86400000);
    return {
      receivedDate: rec.toISOString().slice(0, 10),
      deadlineDate: deadline.toISOString().slice(0, 10),
      claimWindowDays: win,
      remainingDays: remainingDays,
      expired: remainingDays < 0,
      urgent: remainingDays >= 0 && remainingDays <= 2
    };
  }

  // V-10: selisih jumlah dalam toleransi (persen).
  function qtyWithinTolerance(expected, counted, tolerancePct) {
    if (counted === null || counted === undefined || counted === '') return null;
    var diff = Math.abs(Number(counted) - Number(expected));
    return diff <= Number(expected) * (Number(tolerancePct) / 100);
  }

  // D-02: saran keputusan otomatis.
  function suggestDecision(results, coverageComplete, qtyOk) {
    var failed = results.filter(function (r) { return !r.ok; });
    var hardFail = failed.some(function (r) {
      return r.checks.some(function (c) { return !c.ok && (c.id === 'V-06' || c.id === 'V-01'); });
    });
    if (hardFail) return { status: 'TOLAK', reason: 'Ada label dari style lain atau UPC tidak terdaftar' };
    if (failed.length > 0) return { status: 'TAHAN', reason: failed.length + ' sampel gagal verifikasi' };
    if (qtyOk === false) return { status: 'TAHAN', reason: 'Selisih jumlah di luar toleransi' };
    if (!coverageComplete) return { status: 'BELUM', reason: 'Belum semua ukuran diperiksa (V-09)' };
    return { status: 'TERIMA', reason: 'Semua sampel lulus dan semua ukuran diperiksa' };
  }

  /*
   * Titik 4 (P-02, P-03, P-06): pemeriksaan akhir baju sample.
   * req = { style, color, size, requiredLabels:['Hangtag','Care Label','Price Ticket'], upcBySize, requireCameraPhoto }
   * scans = { 'Hangtag': {upc, manual, photoOk, source}, ... }
   */
  function finalCheck(req, scans) {
    var expectedUpc = (req.upcBySize && req.upcBySize[req.size]) || '';
    var requireCameraPhoto = !!req.requireCameraPhoto;
    var rows = req.requiredLabels.map(function (label) {
      var s = scans[label];
      var isNonBarcode = !isBarcodeLabelType(label, undefined, req.buyer);
      if (isNonBarcode) {
        if (!s || (!s.visualOk && !s.photoOk)) {
          return { label: label, ok: false, msg: 'Wajib foto kamera baju + label & centang kesesuaian visual (P-07/MB-05)' };
        }
        if (!s.photoOk) return { label: label, ok: false, msg: 'Wajib ambil foto kamera baju + label sebagai bukti (MB-05)' };
        if (!s.visualOk) return { label: label, ok: false, msg: 'Foto kamera terlampir · centang kesesuaian visual label (P-07)' };
        return { label: label, ok: true, msg: 'Sesuai (foto kamera baju + label & checklist visual, P-07)' };
      }
      if (!s || (!s.upc && !s.photoOk)) {
        return { label: label, ok: false, msg: requireCameraPhoto ? 'Belum difoto & dipindai lewat kamera (P-02/MB-05)' : 'Belum dipindai (P-02)' };
      }
      if (requireCameraPhoto && !s.photoOk) {
        return { label: label, ok: false, msg: 'Wajib ambil foto kamera baju + label sebagai bukti kesesuaian (P-02/MB-05)' };
      }
      if (!s.upc) {
        return { label: label, ok: false, msg: 'Foto kamera terlampir · barcode belum terbaca (arahkan lebih jelas atau gunakan konfirmasi P-07 jika kusut)' };
      }
      var upc = normalizeBarcode(s.upc);
      if (!isValidSupportedBarcode(upc)) return { label: label, ok: false, msg: 'Barcode tidak valid' };
      if (expectedUpc && upc !== expectedUpc) return { label: label, ok: false, msg: 'UPC ' + upc + ' tidak sesuai ukuran ' + req.size + ' (P-03)' };
      return {
        label: label,
        ok: true,
        msg: s.manual
          ? (requireCameraPhoto ? 'Sesuai (foto kamera baju + konfirmasi manual P-07)' : 'Sesuai (pemeriksaan manual, P-07)')
          : (requireCameraPhoto ? 'Sesuai (scan & foto kamera baju + label)' : 'Sesuai')
      };
    });
    return { rows: rows, pass: rows.every(function (r) { return r.ok; }) };
  }

  // S-04: urutan status Sample Request.
  var SR_FLOW = ['Diminta', 'Label dikeluarkan', 'Diterima sample', 'Sample selesai', 'Lulus periksa', 'Terkirim'];
  function nextStatus(current) {
    var i = SR_FLOW.indexOf(current);
    return i >= 0 && i < SR_FLOW.length - 1 ? SR_FLOW[i + 1] : null;
  }

  // D-06: hari sejak TAHAN dan apakah perlu eskalasi (30 hari).
  function escalation(heldSinceIso, nowIso, limitDays) {
    var days = Math.floor((new Date(nowIso) - new Date(heldSinceIso)) / 86400000);
    return { days: days, escalate: days >= (limitDays || 30) };
  }

  // U-01 & PRD 17.3: evaluasi matriks hak akses menu dan aksi per peran.
  function defaultPermFor(viewId, role) {
    if (viewId === 'sr') {
      if (role === 'gudang') return 'release';
      if (role === 'sample') return 'sample';
      if (role === 'marketing') return 'marketing';
      return 'view';
    }
    if (viewId === 'po') {
      if (role === 'purchasing') return 'upload';
      if (role === 'marketing') return 'activate';
      return 'view';
    }
    if (viewId === 'dashboard') {
      return role === 'marketing' ? 'decide' : 'view';
    }
    if (viewId === 'production') {
      if (role === 'gudang') return 'issue';
      if (role === 'produksi') return 'line';
      if (role === 'packing') return 'packing';
      if (role === 'marketing') return 'manage';
      if (role === 'admin') return 'full';
      return 'view';
    }
    if (viewId === 'qc') {
      if (role === 'qc') return 'act';
      if (role === 'admin') return 'full';
      return 'view';
    }
    return 'act';
  }

  function canAccessMenu(menuList, role, viewId) {
    if (!role || !Array.isArray(menuList)) return false;
    var m = menuList.filter(function (x) { return x.id === viewId; })[0];
    return !!m && Array.isArray(m.roles) && m.roles.indexOf(role) !== -1;
  }

  function getRolePerm(menuList, role, viewId) {
    if (!canAccessMenu(menuList, role, viewId)) return 'none';
    var m = menuList.filter(function (x) { return x.id === viewId; })[0];
    return (m && m.perms && m.perms[role]) ? m.perms[role] : defaultPermFor(viewId, role);
  }

  function canPerformAction(menuList, role, viewId, action) {
    var perm = getRolePerm(menuList, role, viewId);
    if (perm === 'none' || perm === 'view') return false;
    if (perm === 'full' || perm === 'act') return true;
    return perm === action;
  }

  // MB-06 & MB-09: pemeriksaan status perangkat terdaftar berdasarkan token browser.
  function checkDeviceAccess(devices, token, role) {
    var list = Array.isArray(devices) ? devices : [];
    var dev = list.filter(function (d) { return d.token === token; })[0] || null;
    if (dev && dev.active === false) {
      return {
        allowed: role === 'admin',
        scanAllowed: false,
        revoked: true,
        registered: true,
        device: dev,
        reason: 'Akses perangkat ' + dev.id + ' telah dicabut oleh Admin (MB-06).'
      };
    }
    if (dev) {
      return {
        allowed: true,
        scanAllowed: true,
        revoked: false,
        registered: true,
        device: dev,
        reason: 'Perangkat terdaftar aktif (' + dev.id + ').'
      };
    }
    return {
      allowed: true,
      scanAllowed: true,
      revoked: false,
      registered: false,
      device: null,
      reason: 'Perangkat browser belum dipasangkan ke ID tertentu.'
    };
  }

  /*
   * Pencarian & filter daftar PO/VPO (UI-06).
   * filters = { buyer, status ('pending'|'active'|'hasPl'|'noPl'), mode ('barcode'|'visual') }
   * Mengembalikan { ok, hits: [{ color, size, upc }] } (hits berisi item yg cocok via UPC/GTIN-14).
   */
  function matchPoQuery(po, query, filters, plCountOrList) {
    if (!po) return { ok: false, hits: [] };
    var f = filters || {};

    if (f.buyer) {
      if (String(po.buyer || '').toLowerCase().indexOf(String(f.buyer).toLowerCase()) === -1) {
        return { ok: false, hits: [] };
      }
    }

    var isBarcode = isBarcodeLabelType(po.labelType, po.hasBarcode, po.buyer);
    if (f.mode === 'barcode' && !isBarcode) return { ok: false, hits: [] };
    if (f.mode === 'visual' && isBarcode) return { ok: false, hits: [] };

    var hasPending = (po.revisions || []).some(function (r) { return r.status === 'Menunggu aktivasi'; });
    var plCount = typeof plCountOrList === 'number'
      ? plCountOrList
      : Array.isArray(plCountOrList)
        ? plCountOrList.length
        : (Array.isArray(po.packingLists) ? po.packingLists.length : 0);

    if (f.status === 'pending' && !hasPending) return { ok: false, hits: [] };
    if (f.status === 'active' && hasPending) return { ok: false, hits: [] };
    if (f.status === 'hasPl' && plCount <= 0) return { ok: false, hits: [] };
    if (f.status === 'noPl' && plCount > 0) return { ok: false, hits: [] };

    var q = String(query || '').trim().toLowerCase();
    if (!q) return { ok: true, hits: [] };

    var tokens = q.split(/\s+/).filter(Boolean);
    var items = Array.isArray(po.items) ? po.items : [];
    var parts = [
      po.jobCode, po.vpoNumber, po.poNumber, po.buyerPo,
      po.buyer, po.style, po.color, po.supplier, po.labelType, po.wave
    ];
    items.forEach(function (it) {
      parts.push(it.color, it.size, it.upc, it.caseUpc, it.masterUpc, it.labelType);
    });
    var hay = parts.filter(Boolean).join(' ').toLowerCase();

    for (var ti = 0; ti < tokens.length; ti++) {
      if (hay.indexOf(tokens[ti]) === -1) return { ok: false, hits: [] };
    }

    var barcodeTokens = tokens.filter(function (t) { return /^\d{4,}$/.test(t); });
    var hits = [];
    if (barcodeTokens.length) {
      var seen = {};
      items.forEach(function (it) {
        var codes = [it.upc, it.caseUpc, it.masterUpc].filter(Boolean).map(function (c) { return String(c).toLowerCase(); });
        var matched = barcodeTokens.some(function (bt) {
          return codes.some(function (c) { return c.indexOf(bt) !== -1; });
        });
        if (matched) {
          var col = it.color || po.color || '';
          var sz = it.size || '';
          var code = it.upc || it.caseUpc || it.masterUpc || '';
          var k = col + '|' + sz + '|' + code;
          if (!seen[k]) {
            seen[k] = true;
            hits.push({ color: col, size: sz, upc: code });
          }
        }
      });
    }

    return { ok: true, hits: hits };
  }

  /*
   * Titik 6 (QC Produksi Multi-User): validasi barcode label pada baju/karton produksi.
   * ctx = { jobCode, style, buyer, jobPos, master, expectedColor, expectedSize, station }
   */
  function verifyQcScan(rawCode, ctx) {
    var upc = normalizeBarcode(rawCode);
    var checks = [];
    var add = function (id, ok, msg) { checks.push({ id: id, ok: ok, msg: msg }); };
    var allowGtin14 = !!(ctx && (ctx.station === 'PACKING_CARTON' || ctx.allowGtin14));

    var validDigit = isValidSupportedBarcode(upc, true);
    add('F-05', validDigit, validDigit
      ? (upc.length === 14 ? 'Check digit GTIN-14 valid' : 'Check digit UPC-A valid')
      : 'Barcode bukan UPC-A (12 digit) atau GTIN-14 (14 digit) valid');
    if (!validDigit) return finish();

    var reg = (ctx.master || []).filter(function (m) {
      return m.upc === upc || m.masterUpc === upc || m.caseUpc === upc;
    })[0];
    add('V-01', !!reg, reg ? 'Barcode terdaftar di master data' : 'Barcode tidak terdaftar di master data');
    if (!reg) return finish();

    var sameStyle = String(reg.style || '').trim().toUpperCase() === String(ctx.style || '').trim().toUpperCase();
    add('V-06', sameStyle, sameStyle ? 'Sesuai style ' + ctx.style : 'Salah style! Label milik style ' + reg.style + ' (PO ' + reg.poNumber + ')');

    var matchedPo = null;
    var matchedItem = null;
    (ctx.jobPos || []).forEach(function (p) {
      if (matchedItem) return;
      var found = (p.items || []).filter(function (i) {
        return i.upc === upc || i.masterUpc === upc || i.caseUpc === upc;
      })[0];
      if (found) { matchedPo = p; matchedItem = found; }
    });
    var inJob = !!matchedItem;
    add('V-02', inJob, inJob ? 'Sesuai Job ' + (ctx.jobCode || '') + ' (' + matchedPo.poNumber + ')' : 'Barcode tidak ditemukan pada VPO Job ' + (ctx.jobCode || ''));

    var actualColor = (matchedItem && matchedItem.color) || reg.color || '';
    var actualSize = (matchedItem && matchedItem.size) || reg.size || '';

    if (ctx.expectedColor) {
      var colorOk = String(actualColor).trim().toUpperCase() === String(ctx.expectedColor).trim().toUpperCase();
      add('V-04', colorOk, colorOk ? 'Warna sesuai (' + actualColor + ')' : 'SALAH WARNA! Target ' + ctx.expectedColor + ', terbaca ' + actualColor);
    } else {
      add('V-04', true, 'Warna terdeteksi: ' + (actualColor || '-'));
    }

    if (ctx.expectedSize) {
      var sizeOk = normalizeSize(actualSize) === normalizeSize(ctx.expectedSize);
      add('V-05', sizeOk, sizeOk ? 'Ukuran sesuai (' + actualSize + ')' : 'SALAH UKURAN! Target ' + ctx.expectedSize + ', terbaca ' + actualSize);
    } else {
      add('V-05', true, 'Ukuran terdeteksi: ' + (actualSize || '-'));
    }

    if (matchedPo) {
      var revOk = !reg.revision || reg.revision === matchedPo.activeRevision;
      add('M-06', revOk, revOk ? 'Revisi aktif (' + matchedPo.activeRevision + ')' : 'Label dari revisi lama (' + reg.revision + ')');
    }

    if (!allowGtin14 && upc.length === 14) {
      add('QC-ST', false, 'Kode GTIN-14 adalah barcode karton/polybag, bukan label garment di pos ' + (ctx.station || 'QC'));
    }

    return finish();
    function finish() {
      return {
        ok: checks.every(function (c) { return c.ok; }),
        upc: upc,
        checks: checks,
        poNumber: matchedPo ? matchedPo.poNumber : (reg ? reg.poNumber : ''),
        matchedColor: (matchedItem && matchedItem.color) || (reg && reg.color) || '',
        matchedSize: (matchedItem && matchedItem.size) || (reg && reg.size) || '',
        failReason: checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.id + ': ' + c.msg; }).join(' | ')
      };
    }
  }

  return {
    normalizeBarcode: normalizeBarcode,
    upcCheckDigit: upcCheckDigit,
    mod10CheckDigit: mod10CheckDigit,
    isValidUpcA: isValidUpcA,
    isValidGtin14: isValidGtin14,
    isValidSupportedBarcode: isValidSupportedBarcode,
    normalizeSize: normalizeSize,
    isBarcodeLabelType: isBarcodeLabelType,
    verifySample: verifySample,
    verifyVisualLabel: verifyVisualLabel,
    verifyQcScan: verifyQcScan,
    sizeCoverage: sizeCoverage,
    calcClaimStatus: calcClaimStatus,
    qtyWithinTolerance: qtyWithinTolerance,
    suggestDecision: suggestDecision,
    finalCheck: finalCheck,
    SR_FLOW: SR_FLOW,
    nextStatus: nextStatus,
    escalation: escalation,
    defaultPermFor: defaultPermFor,
    canAccessMenu: canAccessMenu,
    getRolePerm: getRolePerm,
    canPerformAction: canPerformAction,
    checkDeviceAccess: checkDeviceAccess,
    matchPoQuery: matchPoQuery
  };
});

