/*
 * Pembaca Barcode 1D murni JavaScript (tanpa dependensi eksternal / 100% offline).
 * Mendukung UPC-A (12 digit), EAN-13 (13 digit), dan ITF-14 / GTIN-14 (14 digit),
 * termasuk orientasi normal, terbalik 180°, dan vertikal 90°/270°.
 * Dipakai otomatis sebagai fallback pada browser yang belum memiliki BarcodeDetector
 * (seperti Chrome/Edge Windows Desktop, Firefox, dan Safari iOS).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BarcodeDecoder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var L_CODES = [
    [3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2],
    [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2]
  ];
  var G_CODES = L_CODES.map(function (c) { return [c[3], c[2], c[1], c[0]]; });
  var EAN13_PARITY = {
    'LLLLLL': '0', 'LLGLGG': '1', 'LLGGLG': '2', 'LLGGGL': '3', 'LGLLGG': '4',
    'LGGLLG': '5', 'LGGGLL': '6', 'LGLGLG': '7', 'LGLGGL': '8', 'LGGLGL': '9'
  };
  var ITF_PATTERNS = {
    '00110': '0', '10001': '1', '01001': '2', '11000': '3', '00101': '4',
    '10100': '5', '01100': '6', '00011': '7', '10010': '8', '01010': '9'
  };

  function isValidMod10(digits) {
    if (!/^\d{12,14}$/.test(digits)) return false;
    var sum = 0;
    var n = digits.length;
    for (var i = 0; i < n - 1; i++) {
      var d = digits.charCodeAt(i) - 48;
      // Dari kanan ke kiri (posisi tepat sebelum check digit berbobot 3)
      var fromRight = (n - 2) - i;
      sum += d * (fromRight % 2 === 0 ? 3 : 1);
    }
    var cd = (10 - (sum % 10)) % 10;
    return cd === (digits.charCodeAt(n - 1) - 48);
  }

  // Sub-pixel adaptive run-length extraction memakai titik tengah (localMin + localMax) / 2
  // agar tidak terdistorsi oleh quiet zone putih di samping guard bar 101, namun tetap tahan bayangan
  function toRunsAdaptiveSubpixel(luma, halfWin, bias) {
    var n = luma.length;
    if (n < 60) return [];
    var diff = new Float32Array(n);
    var b = bias || 0;
    for (var x = 0; x < n; x++) {
      var l = x - halfWin; if (l < 0) l = 0;
      var r = x + halfWin; if (r >= n) r = n - 1;
      var mn = 255, mx = 0;
      for (var j = l; j <= r; j++) {
        var v = luma[j];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      var thresh = (mx - mn) < 18 ? 128 : ((mn + mx) * 0.5 - b);
      // Positif = gelap (batang hitam), negatif = terang (spasi putih)
      diff[x] = thresh - luma[x];
    }
    var runs = [];
    var curColor = diff[0] > 0 ? 1 : 0;
    var startPos = 0;
    for (var k = 1; k < n; k++) {
      var c = diff[k] > 0 ? 1 : 0;
      if (c !== curColor) {
        var d0 = diff[k - 1], d1 = diff[k];
        var frac = (d0 !== d1) ? (d0 / (d0 - d1)) : 0.5;
        if (frac < 0) frac = 0;
        if (frac > 1) frac = 1;
        var crossPos = (k - 1) + frac;
        runs.push({ c: curColor, l: crossPos - startPos, pos: startPos });
        curColor = c;
        startPos = crossPos;
      }
    }
    runs.push({ c: curColor, l: n - startPos, pos: startPos });
    return runs;
  }

  function digitDist(a0, a1, a2, a3, pat) {
    // Edge-to-similar-edge (t1, t2, t3) kebal terhadap ink spread termal & pantulan cahaya glossy pada hangtag kertas
    var t1 = Math.abs((a0 + a1) - (pat[0] + pat[1]));
    var t2 = Math.abs((a1 + a2) - (pat[1] + pat[2]));
    var t3 = Math.abs((a2 + a3) - (pat[2] + pat[3]));
    var runErr = Math.abs(a0 - pat[0]) + Math.abs(a1 - pat[1]) + Math.abs(a2 - pat[2]) + Math.abs(a3 - pat[3]);
    return (t1 + t2 + t3) * 0.7 + runErr * 0.3;
  }

  function matchDigit4(r0, r1, r2, r3, allowG) {
    var s = r0 + r1 + r2 + r3;
    if (s <= 0) return null;
    var scale = 7 / s;
    var a0 = r0 * scale, a1 = r1 * scale, a2 = r2 * scale, a3 = r3 * scale;
    var bestD = -1, bestP = 'L', bestErr = 99, secondErr = 99;
    for (var d = 0; d < 10; d++) {
      var eL = digitDist(a0, a1, a2, a3, L_CODES[d]);
      if (eL < bestErr) { secondErr = bestErr; bestErr = eL; bestD = d; bestP = 'L'; }
      else if (eL < secondErr) { secondErr = eL; }
      if (allowG) {
        var eG = digitDist(a0, a1, a2, a3, G_CODES[d]);
        if (eG < bestErr) { secondErr = bestErr; bestErr = eG; bestD = d; bestP = 'G'; }
        else if (eG < secondErr) { secondErr = eG; }
      }
    }
    if (bestErr > 1.45 || (secondErr - bestErr) < 0.12) return null;
    return { d: bestD, p: bestP, err: bestErr };
  }

  function decodeEanUpcDir(runs, lineLen, reversed) {
    var found = [];
    var n = runs.length;
    for (var i = 0; i <= n - 59; i++) {
      if (runs[i].c !== 1) continue;
      var g0 = runs[i].l, g1 = runs[i + 1].l, g2 = runs[i + 2].l;
      var gMin = Math.min(g0, g1, g2), gMax = Math.max(g0, g1, g2);
      if (gMax > gMin * 3.2) continue;
      var unit = (g0 + g1 + g2) / 3;
      if (unit < 0.75) continue;

      // Periksa center guard (5 run: W-B-W-B-W)
      var cSum = runs[i + 27].l + runs[i + 28].l + runs[i + 29].l + runs[i + 30].l + runs[i + 31].l;
      if (cSum < unit * 2.5 || cSum > unit * 8.8) continue;
      var cMin = Math.min(runs[i + 27].l, runs[i + 28].l, runs[i + 29].l, runs[i + 30].l, runs[i + 31].l);
      var cMax = Math.max(runs[i + 27].l, runs[i + 28].l, runs[i + 29].l, runs[i + 30].l, runs[i + 31].l);
      if (cMax > cMin * 3.4) continue;

      // Periksa right guard (3 run: B-W-B)
      var rg0 = runs[i + 56].l, rg1 = runs[i + 57].l, rg2 = runs[i + 58].l;
      var rgSum = rg0 + rg1 + rg2;
      if (rgSum < unit * 1.4 || rgSum > unit * 5.6) continue;

      // Cocokkan 6 digit kiri (L/G)
      var leftDigits = '';
      var parity = '';
      var totalErr = 0;
      var ok = true;
      for (var d = 0; d < 6; d++) {
        var idx = i + 3 + d * 4;
        var m = matchDigit4(runs[idx].l, runs[idx + 1].l, runs[idx + 2].l, runs[idx + 3].l, true);
        if (!m) { ok = false; break; }
        leftDigits += String(m.d);
        parity += m.p;
        totalErr += m.err;
      }
      if (!ok) continue;
      var firstDigit = EAN13_PARITY[parity];
      if (!firstDigit) continue;

      // Cocokkan 6 digit kanan (R)
      var rightDigits = '';
      for (var rd = 0; rd < 6; rd++) {
        var rIdx = i + 32 + rd * 4;
        var rm = matchDigit4(runs[rIdx].l, runs[rIdx + 1].l, runs[rIdx + 2].l, runs[rIdx + 3].l, false);
        if (!rm) { ok = false; break; }
        rightDigits += String(rm.d);
        totalErr += rm.err;
      }
      if (!ok) continue;

      var ean13 = firstDigit + leftDigits + rightDigits;
      if (!isValidMod10(ean13)) continue;

      var rawCode = firstDigit === '0' ? ean13.slice(1) : ean13;
      var startPos = runs[i].pos;
      var endPos = runs[i + 58].pos + runs[i + 58].l;
      var mid = (startPos + endPos) / 2;
      if (reversed) mid = lineLen - mid;
      found.push({
        rawValue: rawCode,
        format: firstDigit === '0' ? 'upc_a' : 'ean_13',
        err: totalErr / 12,
        centerDist: Math.abs(mid - lineLen / 2) / (lineLen || 1)
      });
    }
    return found;
  }

  function decodeItf5(arr5) {
    var sorted = arr5.slice().sort(function (a, b) { return a - b; });
    if (sorted[2] <= 0 || (sorted[3] / sorted[2]) < 1.4) return null;
    var thresh = (sorted[2] + sorted[3]) / 2;
    var pat = '';
    for (var k = 0; k < 5; k++) pat += (arr5[k] > thresh ? '1' : '0');
    return ITF_PATTERNS[pat] || null;
  }

  function decodeItf14Dir(runs, lineLen, reversed) {
    var found = [];
    var n = runs.length;
    // Start (4) + 7 pairs * 10 (70) + Stop (3) = 77 runs
    for (var i = 0; i <= n - 77; i++) {
      if (runs[i].c !== 1) continue;
      // Start: 4 narrow runs (B-W-B-W)
      var sMin = Math.min(runs[i].l, runs[i + 1].l, runs[i + 2].l, runs[i + 3].l);
      var sMax = Math.max(runs[i].l, runs[i + 1].l, runs[i + 2].l, runs[i + 3].l);
      if (sMin < 0.8 || sMax > sMin * 1.8) continue;
      // Stop: B(wide)-W(narrow)-B(narrow)
      var st0 = runs[i + 74].l, st1 = runs[i + 75].l, st2 = runs[i + 76].l;
      if (st0 < st1 * 1.45 || st0 < st2 * 1.45) continue;

      var digits = '';
      var ok = true;
      for (var pair = 0; pair < 7; pair++) {
        var base = i + 4 + pair * 10;
        var bars = [runs[base].l, runs[base + 2].l, runs[base + 4].l, runs[base + 6].l, runs[base + 8].l];
        var spaces = [runs[base + 1].l, runs[base + 3].l, runs[base + 5].l, runs[base + 7].l, runs[base + 9].l];
        var d1 = decodeItf5(bars);
        var d2 = decodeItf5(spaces);
        if (!d1 || !d2) { ok = false; break; }
        digits += d1 + d2;
      }
      if (!ok || !isValidMod10(digits)) continue;

      var startPos = runs[i].pos;
      var endPos = runs[i + 76].pos + runs[i + 76].l;
      var mid = (startPos + endPos) / 2;
      if (reversed) mid = lineLen - mid;
      found.push({
        rawValue: digits,
        format: 'itf',
        err: 0.4,
        centerDist: Math.abs(mid - lineLen / 2) / (lineLen || 1)
      });
    }
    return found;
  }

  function decodeScanline(luma) {
    var results = [];
    var configs = [
      { win: 14, bias: 0 },
      { win: 20, bias: 14 },  // Kompensasi tinta termal hangtag kertas yg sedikit melebar
      { win: 26, bias: 2 },
      { win: 22, bias: -10 }, // Kompensasi cetakan tipis / pantulan cahaya
      { win: 42, bias: 0 }
    ];
    for (var wi = 0; wi < configs.length; wi++) {
      var runs = toRunsAdaptiveSubpixel(luma, configs[wi].win, configs[wi].bias);
      if (runs.length < 59) continue;
      var revRuns = runs.slice().reverse();
      var fwd = decodeEanUpcDir(runs, luma.length, false);
      var bwd = decodeEanUpcDir(revRuns, luma.length, true);
      for (var a = 0; a < fwd.length; a++) results.push(fwd[a]);
      for (var b = 0; b < bwd.length; b++) results.push(bwd[b]);
      if (runs.length >= 77) {
        var itfF = decodeItf14Dir(runs, luma.length, false);
        var itfB = decodeItf14Dir(revRuns, luma.length, true);
        for (var c = 0; c < itfF.length; c++) results.push(itfF[c]);
        for (var d = 0; d < itfB.length; d++) results.push(itfB[d]);
      }
      if (results.length) break;
    }
    return results;
  }

  function extractRowLuma(data, w, h, y) {
    var y0 = y > 0 ? y - 1 : y;
    var y2 = y < h - 1 ? y + 1 : y;
    var out = new Float32Array(w);
    for (var x = 0; x < w; x++) {
      var o0 = (y0 * w + x) * 4;
      var o1 = (y * w + x) * 4;
      var o2 = (y2 * w + x) * 4;
      var l0 = 0.299 * data[o0] + 0.587 * data[o0 + 1] + 0.114 * data[o0 + 2];
      var l1 = 0.299 * data[o1] + 0.587 * data[o1 + 1] + 0.114 * data[o1 + 2];
      var l2 = 0.299 * data[o2] + 0.587 * data[o2 + 1] + 0.114 * data[o2 + 2];
      out[x] = (l0 + l1 + l2) / 3;
    }
    return out;
  }

  function extractColLuma(data, w, h, x) {
    var x0 = x > 0 ? x - 1 : x;
    var x2 = x < w - 1 ? x + 1 : x;
    var out = new Float32Array(h);
    for (var y = 0; y < h; y++) {
      var o0 = (y * w + x0) * 4;
      var o1 = (y * w + x) * 4;
      var o2 = (y * w + x2) * 4;
      var l0 = 0.299 * data[o0] + 0.587 * data[o0 + 1] + 0.114 * data[o0 + 2];
      var l1 = 0.299 * data[o1] + 0.587 * data[o1 + 1] + 0.114 * data[o1 + 2];
      var l2 = 0.299 * data[o2] + 0.587 * data[o2 + 1] + 0.114 * data[o2 + 2];
      out[y] = (l0 + l1 + l2) / 3;
    }
    return out;
  }

  function extractTiltedColLuma(data, w, h, xCenter, dxTotal) {
    var out = new Float32Array(h);
    var halfDx = dxTotal * 0.5;
    for (var y = 0; y < h; y++) {
      var x = Math.round(xCenter + (y / (h - 1) - 0.5) * dxTotal);
      if (x < 0) x = 0;
      if (x >= w) x = w - 1;
      var x0 = x > 0 ? x - 1 : x;
      var x2 = x < w - 1 ? x + 1 : x;
      var o0 = (y * w + x0) * 4, o1 = (y * w + x) * 4, o2 = (y * w + x2) * 4;
      var l0 = 0.299 * data[o0] + 0.587 * data[o0 + 1] + 0.114 * data[o0 + 2];
      var l1 = 0.299 * data[o1] + 0.587 * data[o1 + 1] + 0.114 * data[o1 + 2];
      var l2 = 0.299 * data[o2] + 0.587 * data[o2 + 1] + 0.114 * data[o2 + 2];
      out[y] = (l0 + l1 + l2) / 3;
    }
    return out;
  }

  function decodeImageData(imageData) {
    if (!imageData || !imageData.data || !imageData.width || !imageData.height) return [];
    var data = imageData.data;
    var w = imageData.width;
    var h = imageData.height;
    var tally = {};

    function record(hits, axisWeight) {
      for (var i = 0; i < hits.length; i++) {
        var hit = hits[i];
        var k = hit.rawValue;
        if (!tally[k]) {
          tally[k] = { rawValue: k, format: hit.format, votes: 0, bestErr: hit.err, minDist: hit.centerDist };
        }
        tally[k].votes += axisWeight;
        if (hit.err < tally[k].bestErr) tally[k].bestErr = hit.err;
        if (hit.centerDist < tally[k].minDist) tally[k].minDist = hit.centerDist;
      }
    }

    // 25 garis horizontal di area bingkai tengah (15%..85% tinggi)
    var hLines = 25;
    for (var hi = 0; hi < hLines; hi++) {
      var y = Math.round(h * (0.15 + (0.70 * hi) / (hLines - 1)));
      var rowHits = decodeScanline(extractRowLuma(data, w, h, y));
      if (rowHits.length) record(rowHits, 1);
    }

    // Jika belum ditemukan secara horizontal, periksa 45 garis vertikal (agar barcode hangtag tidur yang sempit tetap terkena)
    if (!Object.keys(tally).length) {
      var vLines = 45;
      for (var vi = 0; vi < vLines; vi++) {
        var x = Math.round(w * (0.08 + (0.84 * vi) / (vLines - 1)));
        var colHits = decodeScanline(extractColLuma(data, w, h, x));
        if (colHits.length) record(colHits, 1);
      }
    }

    // Fallback miring ±7° untuk hangtag vertikal yang dipegang agak miring di tangan
    if (!Object.keys(tally).length) {
      var tiltDx = Math.round(h * 0.12);
      var tilts = [-tiltDx, tiltDx];
      for (var ti = 0; ti < tilts.length; ti++) {
        for (var vi2 = 0; vi2 < 25; vi2++) {
          var xc = Math.round(w * (0.12 + (0.76 * vi2) / 24));
          var tHits = decodeScanline(extractTiltedColLuma(data, w, h, xc, tilts[ti]));
          if (tHits.length) record(tHits, 1);
        }
        if (Object.keys(tally).length) break;
      }
    }

    var list = Object.keys(tally).map(function (k) { return tally[k]; });
    // Prioritaskan barcode yang paling dekat pusat bingkai & terbaca di banyak garis
    list.sort(function (a, b) {
      var scoreA = a.votes * 1.5 - a.minDist * 4 - a.bestErr;
      var scoreB = b.votes * 1.5 - b.minDist * 4 - b.bestErr;
      return scoreB - scoreA;
    });
    return list;
  }

  function detectFromVideo(video, workCanvas) {
    if (!video || !video.videoWidth || !video.videoHeight) return [];
    var vw = video.videoWidth;
    var vh = video.videoHeight;
    // Potong area bingkai tengah pada resolusi tajam 1:1 (maks 1280px) agar barcode hangtag sempit tidak mengecil
    var sx = Math.round(vw * 0.12);
    var sy = Math.round(vh * 0.14);
    var sw = Math.round(vw * 0.76);
    var sh = Math.round(vh * 0.72);
    var scale = sw > 1280 ? 1280 / sw : 1;
    var dw = Math.max(1, Math.round(sw * scale));
    var dh = Math.max(1, Math.round(sh * scale));

    var c = workCanvas || document.createElement('canvas');
    c.width = dw;
    c.height = dh;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
    return decodeImageData(ctx.getImageData(0, 0, dw, dh));
  }

  function detectFromImage(img, workCanvas) {
    if (!img || !(img.naturalWidth || img.width) || !(img.naturalHeight || img.height)) return [];
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    var c = workCanvas || document.createElement('canvas');
    var ctx = c.getContext('2d', { willReadFrequently: true });
    var scales = [1400, 900];
    for (var si = 0; si < scales.length; si++) {
      var maxSide = scales[si];
      var ratio = Math.max(iw, ih) > maxSide ? (maxSide / Math.max(iw, ih)) : 1;
      var dw = Math.max(1, Math.round(iw * ratio));
      var dh = Math.max(1, Math.round(ih * ratio));
      c.width = dw;
      c.height = dh;
      ctx.drawImage(img, 0, 0, dw, dh);
      var res = decodeImageData(ctx.getImageData(0, 0, dw, dh));
      if (res.length) return res;
    }
    return [];
  }

  // Helper pembentuk baris piksel UPC-A untuk pengujian otomatis
  function encodeUpcAPattern(upc12) {
    var d = String(upc12 || '');
    if (d.length !== 12 || !isValidMod10(d)) return '';
    var bits = '0000000000101';
    for (var i = 0; i < 6; i++) {
      var pat = L_CODES[d.charCodeAt(i) - 48];
      bits += '0'.repeat(pat[0]) + '1'.repeat(pat[1]) + '0'.repeat(pat[2]) + '1'.repeat(pat[3]);
    }
    bits += '01010';
    for (var j = 6; j < 12; j++) {
      var rpat = L_CODES[d.charCodeAt(j) - 48];
      bits += '1'.repeat(rpat[0]) + '0'.repeat(rpat[1]) + '1'.repeat(rpat[2]) + '0'.repeat(rpat[3]);
    }
    bits += '1010000000000';
    return bits;
  }

  return {
    isValidMod10: isValidMod10,
    decodeScanline: decodeScanline,
    decodeImageData: decodeImageData,
    detectFromVideo: detectFromVideo,
    detectFromImage: detectFromImage,
    encodeUpcAPattern: encodeUpcAPattern
  };
});
