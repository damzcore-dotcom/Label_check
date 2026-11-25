/*
 * Modul pembaca dan validator file Excel (.xlsx / .xls binary OLE2 / .zip / .csv)
 * dan PDF (Layout Approval, PO Sheet Loblaw, Proforma Invoice) tanpa pustaka eksternal.
 *
 * Melayani kebutuhan PRD & Plan Perbaikan:
 * - M-08: Tolak baris dengan sel kosong wajib, rumus rusak (#N/A, #REF!, #VALUE!), atau UPC ganda
 * - M-09: Hitung rincian perubahan (diff) antara revisi baru dan revisi aktif
 * - M-11, M-12: Adapter kolom & format khusus per buyer (Joe Fresh, Carter's)
 * - M-13: Deteksi rumus #N/A pada sheet Excel (.xlsx maupun .xls binary)
 * - M-14: Deteksi dan abaikan sheet tersembunyi (hidden / veryHidden) di file Excel
 * - L-01..L-06: Ekstraksi teks & UPC/GTIN-14 dari PDF, normalisasi ukuran, hash SHA-256,
 *   pencocokan silang Multi-Color Excel vs PDF, dan deteksi PDF Vector / Protected Proof
 *   tanpa pernah membuat UPC palsu (generateConsistentUpc dihapus).
 */
'use strict';

const zlib = require('node:zlib');
const crypto = require('node:crypto');
const R = require('../frontend/js/rules.js');

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// ------------------------------------------------------------------ Pembaca ZIP (Central Directory + Fallback Local Header)
function unzipCentral(buf) {
  const entries = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) return null;

  const cdCount = buf.readUInt16LE(eocd + 10);
  let cdOff = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < cdCount && cdOff + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(cdOff) !== 0x02014b50) break;
    const method = buf.readUInt16LE(cdOff + 10);
    const compSize = buf.readUInt32LE(cdOff + 20);
    const nameLen = buf.readUInt16LE(cdOff + 28);
    const extraLen = buf.readUInt16LE(cdOff + 30);
    const commentLen = buf.readUInt16LE(cdOff + 32);
    const lOff = buf.readUInt32LE(cdOff + 42);
    const name = buf.subarray(cdOff + 46, cdOff + 46 + nameLen).toString('utf8');
    if (lOff + 30 <= buf.length && buf.readUInt32LE(lOff) === 0x04034b50) {
      const lnLen = buf.readUInt16LE(lOff + 26);
      const leLen = buf.readUInt16LE(lOff + 28);
      const raw = buf.subarray(lOff + 30 + lnLen + leLen, lOff + 30 + lnLen + leLen + compSize);
      try {
        if (method === 0) entries[name] = raw;
        else if (method === 8) entries[name] = zlib.inflateRawSync(raw);
      } catch (e) {}
    }
    cdOff += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function unzipEntries(buf) {
  const central = unzipCentral(buf);
  if (central && Object.keys(central).length > 0) return central;

  const entries = {};
  let offset = 0;
  while (offset + 30 <= buf.length) {
    const sig = buf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const flags = buf.readUInt16LE(offset + 6);
    const method = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    if ((flags & 0x08) !== 0 && compSize === 0) break;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    try {
      if (method === 0) entries[name] = raw;
      else if (method === 8) entries[name] = zlib.inflateRawSync(raw);
    } catch (e) {}
    offset = dataStart + compSize;
  }
  return entries;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function colLettersToIndex(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n - 1;
}

function parseXlsxBuffer(buf) {
  const entries = unzipEntries(buf);
  const wbXml = entries['xl/workbook.xml'] ? entries['xl/workbook.xml'].toString('utf8') : '';
  if (!wbXml) {
    throw new Error('File bukan arsip Excel (.xlsx) yang valid');
  }

  // M-14: Deteksi daftar sheet dan pisahkan sheet tersembunyi (hidden / veryHidden)
  const sheets = [];
  const hiddenSheets = [];
  const sheetRegex = /<sheet\b([^>]*)\/?>/g;
  let m;
  let sheetIdx = 1;
  while ((m = sheetRegex.exec(wbXml)) !== null) {
    const attrs = m[1];
    const nameMatch = /name="([^"]+)"/.exec(attrs);
    const stateMatch = /state="([^"]+)"/.exec(attrs);
    const sName = nameMatch ? decodeXmlEntities(nameMatch[1]) : 'Sheet' + sheetIdx;
    const sState = stateMatch ? stateMatch[1] : 'visible';
    const file = 'xl/worksheets/sheet' + sheetIdx + '.xml';
    if (sState === 'hidden' || sState === 'veryHidden') {
      hiddenSheets.push(sName);
    } else {
      sheets.push({ name: sName, file: file });
    }
    sheetIdx++;
  }

  // Baca sharedStrings.xml
  const sharedStrings = [];
  const ssXml = entries['xl/sharedStrings.xml'] ? entries['xl/sharedStrings.xml'].toString('utf8') : '';
  if (ssXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let si;
    while ((si = siRegex.exec(ssXml)) !== null) {
      const tMatches = [];
      const tRegex = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRegex.exec(si[1])) !== null) {
        tMatches.push(decodeXmlEntities(tm[1]));
      }
      sharedStrings.push(tMatches.join(''));
    }
  }

  const rowsBySheet = [];
  sheets.forEach((sh) => {
    const xml = entries[sh.file] ? entries[sh.file].toString('utf8') : '';
    if (!xml) return;
    const rows = [];
    const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowRegex.exec(xml)) !== null) {
      const rowCells = [];
      const cellRegex = /<c\b([^/>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      while ((cm = cellRegex.exec(rm[1])) !== null) {
        const cAttrs = cm[1] || '';
        const cBody = cm[2] || '';
        const refMatch = /r="([A-Z]+)\d+"/.exec(cAttrs);
        const typeMatch = /t="([^"]+)"/.exec(cAttrs);
        const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : rowCells.length;
        const cType = typeMatch ? typeMatch[1] : '';
        let val = '';
        if (cType === 'inlineStr') {
          const tMatch = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/.exec(cBody);
          val = tMatch ? decodeXmlEntities(tMatch[1]) : '';
        } else {
          const vMatch = /<v>([\s\S]*?)<\/v>/.exec(cBody);
          const rawV = vMatch ? decodeXmlEntities(vMatch[1]) : '';
          if (cType === 's') {
            val = sharedStrings[Number(rawV)] !== undefined ? sharedStrings[Number(rawV)] : rawV;
          } else {
            val = rawV;
          }
        }
        rowCells[colIdx] = String(val).trim();
      }
      rows.push(rowCells);
    }
    rowsBySheet.push({ sheetName: sh.name, rows: rows });
  });

  return { sheets: rowsBySheet, hiddenSheets: hiddenSheets };
}

// ------------------------------------------------------------------ Pembaca .xls Binary (OLE2 Compound File + BIFF8)
function readOle2Streams(buf) {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0) {
    throw new Error('Header file bukan OLE2 (.xls binary) yang valid');
  }
  const sectorSize = 1 << buf.readUInt16LE(30);
  const miniSectorSize = 1 << buf.readUInt16LE(32);
  const dirStart = buf.readInt32LE(48);
  const miniCutoff = buf.readUInt32LE(56);
  const minifatStart = buf.readInt32LE(60);
  const difatStart = buf.readInt32LE(68);
  const difatCount = buf.readUInt32LE(72);

  const fatSectors = [];
  for (let i = 0; i < 109; i++) {
    const s = buf.readInt32LE(76 + i * 4);
    if (s >= 0) fatSectors.push(s);
  }
  const readSector = (sec) => buf.subarray(512 + sec * sectorSize, 512 + (sec + 1) * sectorSize);
  let dSec = difatStart;
  for (let d = 0; d < difatCount && dSec >= 0; d++) {
    const b = readSector(dSec);
    if (b.length < sectorSize) break;
    for (let i = 0; i < sectorSize - 4; i += 4) {
      const s = b.readInt32LE(i);
      if (s >= 0) fatSectors.push(s);
    }
    dSec = b.readInt32LE(sectorSize - 4);
  }
  const fat = [];
  fatSectors.forEach((s) => {
    const b = readSector(s);
    for (let i = 0; i + 4 <= b.length; i += 4) fat.push(b.readInt32LE(i));
  });
  const readChain = (start) => {
    const parts = [];
    let cur = start;
    let guard = 0;
    while (cur >= 0 && cur < fat.length && guard++ < 50000) {
      parts.push(readSector(cur));
      cur = fat[cur];
    }
    return Buffer.concat(parts);
  };
  const dirBuf = readChain(dirStart);
  const entries = [];
  for (let off = 0; off + 128 <= dirBuf.length; off += 128) {
    const type = dirBuf[off + 66];
    if (type === 0) continue;
    const nameLen = dirBuf.readUInt16LE(off + 64);
    const name = nameLen > 2 ? dirBuf.subarray(off, off + nameLen - 2).toString('utf16le') : '';
    const startSec = dirBuf.readInt32LE(off + 116);
    const size = dirBuf.readUInt32LE(off + 120);
    entries.push({ name: name, type: type, startSec: startSec, size: size });
  }
  const rootEntry = entries[0];
  const miniStream = rootEntry && rootEntry.startSec >= 0 ? readChain(rootEntry.startSec) : Buffer.alloc(0);
  const minifatBuf = minifatStart >= 0 ? readChain(minifatStart) : Buffer.alloc(0);
  const minifat = [];
  for (let i = 0; i + 4 <= minifatBuf.length; i += 4) minifat.push(minifatBuf.readInt32LE(i));

  const out = {};
  entries.filter((e) => e.type === 2).forEach((e) => {
    let data;
    if (e.size < miniCutoff && e.startSec >= 0) {
      const parts = [];
      let cur = e.startSec;
      let guard = 0;
      while (cur >= 0 && cur < minifat.length && guard++ < 50000) {
        parts.push(miniStream.subarray(cur * miniSectorSize, (cur + 1) * miniSectorSize));
        cur = minifat[cur];
      }
      data = Buffer.concat(parts).subarray(0, e.size);
    } else {
      data = readChain(e.startSec).subarray(0, e.size);
    }
    out[e.name] = data;
  });
  return out;
}

function decodeRkValue(rk) {
  const isInt = (rk & 2) !== 0;
  const div100 = (rk & 1) !== 0;
  let val;
  if (isInt) {
    val = rk >> 2;
  } else {
    const b = Buffer.alloc(8);
    b.writeInt32LE(rk & 0xfffffffc, 4);
    val = b.readDoubleLE(0);
  }
  return div100 ? val / 100 : val;
}

function parseXlsBinaryBuffer(buf) {
  const streams = readOle2Streams(buf);
  const wb = streams.Workbook || streams.Book;
  if (!wb) throw new Error('Stream Workbook tidak ditemukan pada file .xls');

  const recs = [];
  let off = 0;
  while (off + 4 <= wb.length) {
    const id = wb.readUInt16LE(off);
    const len = wb.readUInt16LE(off + 2);
    recs.push({ id: id, data: wb.subarray(off + 4, off + 4 + len), off: off });
    off += 4 + len;
  }

  // SST (0x00FC + 0x003C CONTINUE)
  const sstStrings = [];
  const sstIdx = recs.findIndex((r) => r.id === 0x00FC);
  if (sstIdx !== -1) {
    const blocks = [recs[sstIdx].data];
    for (let i = sstIdx + 1; i < recs.length && recs[i].id === 0x003C; i++) {
      blocks.push(recs[i].data);
    }
    let bIdx = 0;
    let bOff = 8;
    const totalUnique = blocks[0].length >= 8 ? blocks[0].readUInt32LE(4) : 0;
    const readBytes = (n) => {
      const out = Buffer.alloc(n);
      let written = 0;
      while (written < n && bIdx < blocks.length) {
        const avail = blocks[bIdx].length - bOff;
        if (avail <= 0) { bIdx++; bOff = 0; continue; }
        const take = Math.min(avail, n - written);
        blocks[bIdx].copy(out, written, bOff, bOff + take);
        bOff += take;
        written += take;
      }
      return out;
    };
    for (let s = 0; s < totalUnique && bIdx < blocks.length; s++) {
      if (bOff >= blocks[bIdx].length) { bIdx++; bOff = 0; }
      if (bIdx >= blocks.length) break;
      const cch = readBytes(2).readUInt16LE(0);
      let flags = readBytes(1)[0];
      let isUtf16 = (flags & 1) !== 0;
      const hasAsian = (flags & 4) !== 0;
      const hasRich = (flags & 8) !== 0;
      const rtRuns = hasRich ? readBytes(2).readUInt16LE(0) : 0;
      const extBytes = hasAsian ? readBytes(4).readUInt32LE(0) : 0;

      let charsLeft = cch;
      let str = '';
      while (charsLeft > 0 && bIdx < blocks.length) {
        if (bOff >= blocks[bIdx].length) {
          bIdx++;
          bOff = 0;
          if (bIdx >= blocks.length) break;
          flags = blocks[bIdx][bOff++];
          isUtf16 = (flags & 1) !== 0;
        }
        const availBytes = blocks[bIdx].length - bOff;
        const availChars = isUtf16 ? Math.floor(availBytes / 2) : availBytes;
        const takeChars = Math.min(charsLeft, availChars);
        const takeBytes = takeChars * (isUtf16 ? 2 : 1);
        str += blocks[bIdx].subarray(bOff, bOff + takeBytes).toString(isUtf16 ? 'utf16le' : 'latin1');
        bOff += takeBytes;
        charsLeft -= takeChars;
      }
      if (rtRuns > 0) readBytes(rtRuns * 4);
      if (extBytes > 0) readBytes(extBytes);
      sstStrings.push(str.trim());
    }
  }

  // M-14: BOUNDSHEET (0x0085)
  const sheetDefs = [];
  recs.filter((r) => r.id === 0x0085).forEach((r) => {
    const bofOff = r.data.readUInt32LE(0);
    const vis = r.data[4] & 3;
    const cch = r.data[6];
    const isUtf16 = (r.data[7] & 1) !== 0;
    const name = r.data.subarray(8, 8 + cch * (isUtf16 ? 2 : 1)).toString(isUtf16 ? 'utf16le' : 'latin1');
    sheetDefs.push({ bofOff: bofOff, vis: vis, name: name });
  });

  const errCodes = { 0x00: '#NULL!', 0x07: '#DIV/0!', 0x0F: '#VALUE!', 0x17: '#REF!', 0x1D: '#NAME?', 0x24: '#NUM!', 0x2A: '#N/A' };
  const sheets = [];
  const hiddenSheets = [];

  sheetDefs.forEach((sd, idx) => {
    if (sd.vis !== 0) {
      hiddenSheets.push(sd.name);
      return;
    }
    const nextOff = sheetDefs[idx + 1] ? sheetDefs[idx + 1].bofOff : wb.length;
    const rows = [];
    const setCell = (r, c, v) => {
      if (!rows[r]) rows[r] = [];
      rows[r][c] = String(v).trim();
    };
    for (let i = 0; i < recs.length; i++) {
      const rec = recs[i];
      if (rec.off < sd.bofOff || rec.off >= nextOff) continue;
      if (rec.id === 0x00FD && rec.data.length >= 10) {
        const r = rec.data.readUInt16LE(0);
        const c = rec.data.readUInt16LE(2);
        const idxS = rec.data.readUInt32LE(6);
        setCell(r, c, sstStrings[idxS] !== undefined ? sstStrings[idxS] : '');
      } else if (rec.id === 0x0203 && rec.data.length >= 14) {
        const r = rec.data.readUInt16LE(0);
        const c = rec.data.readUInt16LE(2);
        setCell(r, c, rec.data.readDoubleLE(6));
      } else if (rec.id === 0x027E && rec.data.length >= 10) {
        const r = rec.data.readUInt16LE(0);
        const c = rec.data.readUInt16LE(2);
        setCell(r, c, decodeRkValue(rec.data.readInt32LE(6)));
      } else if (rec.id === 0x00BD && rec.data.length >= 10) {
        const r = rec.data.readUInt16LE(0);
        const c1 = rec.data.readUInt16LE(2);
        const cnt = Math.floor((rec.data.length - 6) / 6);
        for (let k = 0; k < cnt; k++) {
          setCell(r, c1 + k, decodeRkValue(rec.data.readInt32LE(4 + k * 6 + 2)));
        }
      } else if (rec.id === 0x0204 && rec.data.length >= 9) {
        const r = rec.data.readUInt16LE(0);
        const c = rec.data.readUInt16LE(2);
        const len = rec.data.readUInt16LE(6);
        const is16 = (rec.data[8] & 1) !== 0;
        setCell(r, c, rec.data.subarray(9, 9 + len * (is16 ? 2 : 1)).toString(is16 ? 'utf16le' : 'latin1'));
      } else if (rec.id === 0x0006 && rec.data.length >= 14) {
        const r = rec.data.readUInt16LE(0);
        const c = rec.data.readUInt16LE(2);
        if (rec.data.readUInt16LE(12) === 0xFFFF) {
          const type = rec.data[6];
          if (type === 2) setCell(r, c, errCodes[rec.data[8]] || '#VALUE!');
          else if (type === 1) setCell(r, c, rec.data[8] ? 'TRUE' : 'FALSE');
          else if (type === 0 && recs[i + 1] && recs[i + 1].id === 0x0207 && recs[i + 1].data.length >= 3) {
            const sdRec = recs[i + 1].data;
            const slen = sdRec.readUInt16LE(0);
            const is16 = (sdRec[2] & 1) !== 0;
            setCell(r, c, sdRec.subarray(3, 3 + slen * (is16 ? 2 : 1)).toString(is16 ? 'utf16le' : 'latin1'));
          }
        } else {
          setCell(r, c, rec.data.readDoubleLE(6));
        }
      }
    }
    sheets.push({ sheetName: sd.name, rows: rows.map((r) => r || []) });
  });

  return { sheets: sheets, hiddenSheets: hiddenSheets };
}

function parseCsvBuffer(buf) {
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) return { sheets: [{ sheetName: 'CSV', rows: [] }], hiddenSheets: [] };
  const sep = lines[0].indexOf(';') !== -1 ? ';' : ',';
  const rows = lines.map((line) =>
    line.split(sep).map((cell) => cell.trim().replace(/^"|"$/g, '').replace(/""/g, '"'))
  );
  return { sheets: [{ sheetName: 'CSV', rows: rows }], hiddenSheets: [] };
}

function parseSpreadsheetBuffer(buf, fileName) {
  if (!buf || !buf.length) throw new Error('File kosong');
  const lower = String(fileName || '').toLowerCase();

  // 1. OLE2 binary (.xls asli)
  if (buf.length >= 8 && buf.readUInt32LE(0) === 0xe011cfd0) {
    return parseXlsBinaryBuffer(buf);
  }

  // 2. ZIP container: bisa berupa .xlsx atau arsip .zip berisi banyak .xls/.xlsx/.csv (Joe Fresh Packing List)
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    const entries = unzipEntries(buf);
    if (entries['xl/workbook.xml']) {
      return parseXlsxBuffer(buf);
    }
    const allSheets = [];
    const allHidden = [];
    const archiveFiles = [];
    Object.keys(entries).forEach((entryName) => {
      const el = entryName.toLowerCase();
      if (!/\.(xlsx|xls|csv)$/i.test(el) || /__macosx/i.test(el)) return;
      archiveFiles.push(entryName);
      try {
        const sub = parseSpreadsheetBuffer(entries[entryName], entryName);
        (sub.hiddenSheets || []).forEach((h) => allHidden.push(entryName + ':' + h));
        (sub.sheets || []).forEach((sh) => {
          allSheets.push({ sheetName: entryName + ' · ' + sh.sheetName, rows: sh.rows, sourceEntry: entryName });
        });
      } catch (e) {}
    });
    if (allSheets.length) {
      return { sheets: allSheets, hiddenSheets: allHidden, archiveFiles: archiveFiles };
    }
    throw new Error('Arsip ZIP tidak berisi file Excel/CSV yang dapat dibaca');
  }

  if (lower.endsWith('.csv')) return parseCsvBuffer(buf);
  return parseCsvBuffer(buf);
}

// ------------------------------------------------------------------ Validasi & Adapter Tabel Multi-Buyer (M-08..M-14, L-02..L-05)
function isTemplateNoiseRow(row) {
  const cells = [];
  for (let i = 0; i < row.length; i++) {
    const s = row[i] === undefined || row[i] === null ? '' : String(row[i]).trim();
    if (s) cells.push(s);
  }
  if (!cells.length) return true;
  const joined = cells.join(' ');
  if (/\b(12345|123-456|123-457|263A190|263A191)\b/i.test(joined)) return true;
  if (/^\s*E\.g\s*\d/i.test(joined)) return true;
  if (/Qty fields could not be 0|All claims must be made|Goods- Return|TOTAL QTY:|TOTAL Ctn|TOTAL CBM/i.test(joined)) return true;
  // Baris nol-nol dummy pada Packing List R-PAC ["0","0",...]
  if (cells.length >= 4 && cells.every((c) => c === '0')) return true;
  // Baris footer panjang hasil merge cell di banyak kolom yang sama
  if (cells.length >= 3 && cells[0].length > 40 && cells.every((c) => c === cells[0])) return true;
  return false;
}

function isNonBarcodeContext(defaultLabelType, styleOrItem) {
  return !R.isBarcodeLabelType(defaultLabelType) || /^(WAL|WHS|WMG|JF_PL|JF_HGT|JF_PCS)/i.test(String(styleOrItem || ''));
}

function extractAndValidateTable(parsed, defaultColor, defaultLabelType, defaultPoNumber, defaultStyle, opts) {
  const errors = [];
  const warnings = [];
  const items = [];
  const seenUpcColorSize = {};
  const allowGtin14 = !!(opts && opts.allowGtin14) || /carton|polybag|gtin-14|pcs34/i.test(String(defaultLabelType || ''));
  const hasBarcodeHint = opts && typeof opts.hasBarcode === 'boolean'
    ? opts.hasBarcode
    : R.isBarcodeLabelType(defaultLabelType, undefined, opts && opts.buyer);

  if (parsed.hiddenSheets && parsed.hiddenSheets.length) {
    warnings.push('M-14: Mengabaikan ' + parsed.hiddenSheets.length + ' sheet tersembunyi (' + parsed.hiddenSheets.join(', ') + ')');
  }

  let poDetected = null;
  let vpoDetected = null;
  let jobDetected = null;
  let styleDetected = null;
  let colorDetected = null;
  let supplierDetected = null;
  let hasMixMatrix = false;

  // Abaikan sheet contoh Roxy lama di Care Label XLS jika terdapat sheet Packing List Joe Fresh lainnya
  const activeSheets = (parsed.sheets || []).filter((sh) => {
    const firstRowStr = ((sh.rows && sh.rows[0]) || []).join(' ') + ' ' + ((sh.rows && sh.rows[1]) || []).join(' ');
    const isRoxySample = /r-pac PI#|Roxy Outwear|Snowcoast/i.test(firstRowStr);
    if (isRoxySample && parsed.sheets.length > 1) {
      warnings.push('M-14: Mengabaikan sheet contoh vendor lama ("' + sh.sheetName + '")');
      return false;
    }
    return true;
  });

  activeSheets.forEach((sh) => {
    const rows = sh.rows || [];
    if (rows.length < 2) return;

    // 1. Scan metadata header atas
    for (let r = 0; r < Math.min(35, rows.length); r++) {
      const rawR = rows[r] || [];
      for (let c = 0; c < rawR.length; c++) {
        const cell = String(rawR[c] || '').trim();
        const low = cell.toLowerCase();
        if (!jobDetected) {
          const jm = cell.match(/\b(26\d{2}-\d{4})\b/);
          if (jm) jobDetected = jm[1];
        }
        if (!supplierDetected) {
          if (/nexgen/i.test(cell)) supplierDetected = 'Nexgen Packaging / Trimco';
          else if (/r-pac/i.test(cell)) supplierDetected = 'r-pac Hong Kong';
          else if (/william\s*carter|avery/i.test(cell)) supplierDetected = 'Avery Dennison';
          else if (/ceka/i.test(cell)) supplierDetected = 'PT. Ceka Sukses Abadi';
        }
        if (!vpoDetected && /^(p\.?o\.?#\s*:?|po#\s*:?|vendor'?s?\s*po#?\s*:?)$/i.test(low)) {
          const val = String(rawR[c + 1] || rawR[c + 2] || '').trim();
          if (val && /^\d+[A-Z]-\d+/i.test(val)) vpoDetected = val;
        }
        if (!poDetected && (/^po#$|customer po#|carter'?s.*po/i.test(low) || low === 'po')) {
          const val = String(rawR[c + 1] || rawR[c + 2] || '').trim();
          if (val && /\d{4,}/.test(val) && !/^(item|style|color|#|date|factory|program|price|so#)/i.test(val) && !/^\d+[A-Z]-/i.test(val)) {
            poDetected = val;
          }
        }
        if (!styleDetected && /style#/i.test(low)) {
          const val = String(rawR[c + 1] || rawR[c + 2] || '').trim();
          if (val && /^[0-9A-Za-z_-]+$/.test(val) && !/factory/i.test(val)) styleDetected = val;
        }
        if (!colorDetected && /color short desc/i.test(low)) {
          const val = String(rawR[c + 1] || rawR[c + 2] || '').trim();
          if (val && /^[A-Za-z0-9\s/-]+$/.test(val)) colorDetected = val;
        }
      }
    }

    // 2. Cek apakah ini Matriks Horizontal MIX (Carter's Retail Sticker GTIN-PSTK)
    let mixHeaderIdx = -1;
    let mixFieldCols = [];
    let mixColMap = { po: -1, style: -1, color: -1, sizeUpc: -1, inSize: -1 };
    for (let r = 0; r < Math.min(45, rows.length); r++) {
      const rawMix = rows[r] || [];
      const normRow = [];
      for (let ci = 0; ci < rawMix.length; ci++) {
        normRow[ci] = String(rawMix[ci] || '').toLowerCase().replace(/\s+/g, ' ').trim();
      }
      const f1 = normRow.findIndex((c) => c === 'field 1');
      let inSz = normRow.findIndex((c) => c && (c === 'in_size' || c.startsWith('in_size')));
      if (inSz === -1) inSz = normRow.findIndex((c) => c && c.includes('in_size'));
      if (f1 !== -1 && inSz !== -1) {
        mixHeaderIdx = r;
        mixColMap.inSize = inSz;
        mixColMap.po = normRow.findIndex((c) => c && (c.includes('po_number') || c.includes("carter's po#")));
        mixColMap.style = normRow.findIndex((c) => c && c.includes('style'));
        mixColMap.color = normRow.findIndex((c) => c && (c.includes('colour') || c.includes('color')));
        mixColMap.sizeUpc = normRow.findIndex((c) => c && c.includes('size_upc'));
        for (let ci = f1; ci < normRow.length; ci++) {
          if (normRow[ci] && /^field\s*\d+/i.test(normRow[ci])) mixFieldCols.push(ci);
        }
        break;
      }
    }

    if (mixHeaderIdx !== -1 && mixFieldCols.length) {
      hasMixMatrix = true;
      for (let r = mixHeaderIdx + 1; r < rows.length - 1; r++) {
        const row = rows[r] || [];
        if (isTemplateNoiseRow(row)) continue;
        const labelMark = String(row[mixColMap.inSize] || '').trim().toUpperCase();
        if (labelMark !== 'SIZE') continue;
        const nextRow = rows[r + 1] || [];
        const nextMark = String(nextRow[mixColMap.inSize] || '').trim().toUpperCase();
        const rPo = mixColMap.po !== -1 ? String(row[mixColMap.po] || '').trim() : (poDetected || defaultPoNumber || '');
        const rStyle = mixColMap.style !== -1 ? String(row[mixColMap.style] || '').trim() : (styleDetected || defaultStyle || '');
        const rColor = mixColMap.color !== -1 ? String(row[mixColMap.color] || '').trim() : (colorDetected || defaultColor || 'MIX');
        if (!rPo && !rStyle) continue;
        mixFieldCols.forEach((fc) => {
          const szRaw = String(row[fc] || '').trim();
          if (!szRaw) return;
          const qRaw = nextMark === 'QTY' ? nextRow[fc] : '1';
          const qNum = parseInt(String(qRaw || '').replace(/[^\d]/g, ''), 10) || 1;
          items.push({
            size: R.normalizeSize(szRaw),
            upc: null,
            upcStatus: 'PENDING_LAYOUT',
            qty: qNum,
            style: rStyle,
            color: rColor || defaultColor || 'ASST',
            poNumber: rPo,
            labelType: defaultLabelType || 'Retail Prepack Sticker (MIX)',
            prepackMode: String(row[mixColMap.sizeUpc] || 'MIX').trim()
          });
        });
      }
      if (items.length) {
        warnings.push('M-11: Form Carter\'s GTIN-PSTK (Matriks Horizontal MIX) terbaca; UPC resmi menunggu Layout Approval PDF (tidak dibuat UPC palsu).');
      }
      return;
    }

    // 3. Header tabel vertikal standar (Order Form Avery, Packing List Joe Fresh, Carton Sticker WMG, Care Label)
    let headerIdx = -1;
    let colMap = {
      size: -1, upc: -1, qty: -1, color: -1, style: -1, po: -1,
      labelType: -1, customerPo: -1, carton: -1, location: -1, soNo: -1
    };

    for (let r = 0; r < Math.min(50, rows.length); r++) {
      const rawRow = rows[r] || [];
      const row = [];
      for (let ci = 0; ci < rawRow.length; ci++) {
        row[ci] = String(rawRow[ci] || '').toLowerCase().replace(/\s+/g, ' ').trim();
      }
      const sCol = row.findIndex((c) => c && (
        c.includes('(=in size)') || c.includes('(= in size)') || c.includes('size / detail') ||
        c === 'size' || c === 'size#' || c === 'ukuran' ||
        (c.includes('size') && !c.includes('garment size') && !c.includes('size category') && !c.includes('size_type') && !c.includes('size type'))
      ));
      const qCol = row.findIndex((c) => c && (c.includes('qty') || c.includes('order quantity') || c.includes('jumlah')));
      const uCol = row.findIndex((c) => c && (
        c === 'upc' || c === 'upc#' || c.startsWith('upc ') || c.includes('upc code') || c === 'barcode' || c === 'ean'
      ) && !c.includes('upc file') && !c.includes('garment size') && !c.includes('refer'));
      const locCol = row.findIndex((c) => c && (c.includes('location') || c.includes('item code') || c.includes('item#') || c.includes('item code#')));
      const poCol = row.findIndex((c) => c && (c.includes('po#') || c.includes('po_number') || c.includes('po number') || c === 'po' || c.includes('mc po') || c.includes('customer po')));

      // Valid jika (Size + Qty/UPC) ATAU (Carton/Location/ItemCode + Qty + PO) untuk stiker non-ukuran / packing list ringkasan
      if ((sCol !== -1 && (qCol !== -1 || uCol !== -1)) || (qCol !== -1 && (locCol !== -1 || poCol !== -1))) {
        headerIdx = r;
        colMap.size = sCol;
        colMap.qty = qCol;
        colMap.upc = uCol;
        colMap.color = row.findIndex((c) => c && (c.includes('color short') || c.includes('color sht') || c === 'color' || c.includes('color') || c.includes('warna')));
        colMap.style = row.findIndex((c) => c && (c.includes('style#') || c === 'style' || c.includes('mc style') || c.includes('com style')));
        colMap.po = poCol;
        colMap.customerPo = row.findIndex((c) => c && (c.includes('customer po') || c.includes('vendor po')));
        colMap.labelType = row.findIndex((c) => c && (c.includes('item code') || c.includes('item#') || c.includes('label type') || c.includes('jenis')));
        colMap.carton = row.findIndex((c) => c && (c.includes('c/n#') || c.includes('ctn') || c.includes('carton no')));
        colMap.location = row.findIndex((c) => c && c.includes('location'));
        colMap.soNo = row.findIndex((c) => c && (c === 'so#' || c === 'so #' || c === 'so no'));
        break;
      }
    }

    if (headerIdx === -1) return;

    const hasAnyUpc = colMap.upc !== -1 && rows.slice(headerIdx + 1).some((r) => {
      if (!r || !r[colMap.upc]) return false;
      const v = String(r[colMap.upc]).trim();
      return v !== '' && v !== '\\' && v !== '-' && v !== '0';
    });
    if (colMap.upc !== -1 && !hasAnyUpc) {
      warnings.push('M-11: Kolom UPC pada sheet "' + sh.sheetName + '" kosong; menunggu UPC dari Layout PDF.');
      colMap.upc = -1;
    }

    let lastCarton = '';
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const rowNum = r + 1;
      const nonEmpty = row.some((c) => c !== undefined && String(c).trim() !== '');
      if (!nonEmpty || isTemplateNoiseRow(row)) continue;

      const joinedLow = row.map((x) => String(x || '').trim()).join(' ').toLowerCase();
      if (/^(total|total qty|total ctn|total cbm|\(请复称)/.test(joinedLow) || /\btotal\b/.test(String(row[colMap.labelType] || '').toLowerCase())) {
        continue;
      }

      // M-13: Deteksi rumus rusak (#N/A, #REF!, #VALUE!) pada kolom data kritis
      const criticalCols = [colMap.size, colMap.qty, colMap.upc, colMap.style, colMap.po, colMap.labelType].filter((c) => c !== -1);
      const badCritical = criticalCols.find((ci) => /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!)/i.test(String(row[ci] || '').trim()));
      const anyBad = row.find((c) => /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!)/i.test(String(c || '').trim()));
      if (badCritical !== undefined || (colMap.upc !== -1 && anyBad)) {
        errors.push('M-13: Sheet "' + sh.sheetName + '" baris ' + rowNum + ' mengandung rumus rusak (' + (row[badCritical] || anyBad) + ')');
        continue;
      }

      if (colMap.carton !== -1 && row[colMap.carton]) {
        const cVal = String(row[colMap.carton]).trim();
        if (!/^HKB/i.test(cVal)) lastCarton = cVal;
      }

      const rawSizeCell = colMap.size !== -1 ? String(row[colMap.size] || '').trim() : '';
      const rawLocCell = colMap.location !== -1 ? String(row[colMap.location] || '').trim() : '';
      const rawItemCell = colMap.labelType !== -1 ? String(row[colMap.labelType] || '').trim() : '';

      // Lewati baris subheader/filler bila tidak ada size, location, item code, maupun qty
      const rawQty = colMap.qty !== -1 ? row[colMap.qty] : '1000';
      const cleanQtyStr = String(rawQty || '').replace(/[^\d]/g, '');
      const qty = parseInt(cleanQtyStr, 10) || 0;

      if (colMap.size !== -1 && (!rawSizeCell || rawSizeCell === '-') && !rawItemCell) continue;
      if (colMap.size !== -1 && !rawSizeCell && !(colMap.upc !== -1 && row[colMap.upc]) && !(colMap.style !== -1 && row[colMap.style]) && !(colMap.color !== -1 && row[colMap.color])) continue;
      if (qty <= 0 && (!colMap.upc || !row[colMap.upc])) continue;

      const rawStyle = colMap.style !== -1 && row[colMap.style] && row[colMap.style] !== '\\'
        ? row[colMap.style]
        : (styleDetected || defaultStyle || '');
      const rawColorCell = colMap.color !== -1 ? String(row[colMap.color] || '').trim() : '';
      const rawColor = rawColorCell && rawColorCell !== '\\' && !/^\d{6,12}$/.test(rawColorCell)
        ? rawColorCell
        : (colorDetected || defaultColor || '');
      const rawPo = colMap.po !== -1 && row[colMap.po] ? row[colMap.po] : (poDetected || defaultPoNumber || '');
      const rawUpcCell = colMap.upc !== -1 && row[colMap.upc] ? String(row[colMap.upc]).trim() : '';
      const upcCellIsVpo = /^\d+[A-Z]-[\d,\s-]+/i.test(rawUpcCell);
      const rawUpc = (rawUpcCell === '\\' || rawUpcCell === '-' || upcCellIsVpo) ? '' : rawUpcCell;
      const rawLabel = rawItemCell || defaultLabelType || 'Hangtag';

      // Cek Customer PO format "1004752240\1K-101031-1" atau r-pac PL yang menaruh VPO di kolom UPC
      let rowVpo = upcCellIsVpo ? rawUpcCell : (vpoDetected || '');
      if (colMap.customerPo !== -1 && row[colMap.customerPo]) {
        const cp = String(row[colMap.customerPo]).trim();
        const slashParts = cp.split(/[\\/]/);
        if (slashParts[1]) rowVpo = slashParts[1].trim();
      }
      if (!vpoDetected && rowVpo) vpoDetected = rowVpo;

      // M-08: Sel UPC kosong di baris wajib (hanya jika file memang berkolom UPC DAN baris ini item ber-SKU, bukan '\\' atau VPO non-barcode)
      const itemIsNonBarcode = !hasBarcodeHint || rawUpcCell === '\\' || upcCellIsVpo || isNonBarcodeContext(defaultLabelType, rawItemCell);
      if (colMap.upc !== -1 && !rawUpc && !itemIsNonBarcode && rawSizeCell !== '\\') {
        errors.push('M-08: Sheet "' + sh.sheetName + '" baris ' + rowNum + ' memiliki sel ukuran atau UPC kosong');
        continue;
      }

      const normalizedSz = rawSizeCell === '\\' || !rawSizeCell
        ? (rawLocCell || 'ALL')
        : R.normalizeSize(rawSizeCell);

      let upc = rawUpc ? R.normalizeBarcode(rawUpc) : '';

      if (upc) {
        if (!R.isValidSupportedBarcode(upc, allowGtin14)) {
          errors.push('L-02: Sheet "' + sh.sheetName + '" baris ' + rowNum + ' (ukuran ' + normalizedSz + ') memiliki UPC/GTIN tidak valid: ' + rawUpc);
          continue;
        }
        const dupKey = upc + '::' + String(rawColor || '').toUpperCase();
        if (seenUpcColorSize[dupKey] && seenUpcColorSize[dupKey] !== normalizedSz) {
          errors.push('M-08: UPC ganda ' + upc + ' dipakai pada dua ukuran berbeda (' + seenUpcColorSize[dupKey] + ' dan ' + normalizedSz + ')');
          continue;
        }
        seenUpcColorSize[dupKey] = normalizedSz;
      }

      items.push({
        size: normalizedSz,
        upc: upc || null,
        upcStatus: upc ? 'VALID' : (itemIsNonBarcode ? 'NON_BARCODE' : 'PENDING_LAYOUT'),
        qty: qty > 0 ? qty : 1000,
        style: String(rawStyle).trim(),
        color: String(rawColor || defaultColor || '').trim(),
        poNumber: String(rawPo).trim(),
        vpoNumber: rowVpo || undefined,
        itemCode: rawItemCell || undefined,
        cartonNo: lastCarton || undefined,
        soNo: colMap.soNo !== -1 && row[colMap.soNo] ? String(row[colMap.soNo]).trim() : undefined,
        labelType: String(rawLabel || defaultLabelType || 'Hangtag').trim()
      });
    }
  });

  if (items.length && items.every((i) => !i.upc && i.upcStatus === 'PENDING_LAYOUT')) {
    warnings.push('M-11: Excel Order Form ini tidak memuat kolom UPC. Unggah PDF Layout Approval atau konfirmasi UPC manual (tidak men-generate UPC palsu).');
  }

  if (!styleDetected) {
    const sItem = items.find((i) => i.style && /^[0-9A-Za-z_-]{5,}$/.test(i.style));
    if (sItem) styleDetected = sItem.style;
  }
  if (!poDetected) {
    const pItem = items.find((i) => i.poNumber && /\d{5,}/.test(i.poNumber) && !/\\/.test(i.poNumber));
    if (pItem) poDetected = pItem.poNumber;
  }

  return {
    poDetected: poDetected,
    vpoDetected: vpoDetected,
    jobDetected: jobDetected,
    styleDetected: styleDetected,
    colorDetected: colorDetected,
    supplierDetected: supplierDetected,
    hasMixMatrix: hasMixMatrix,
    items: items,
    errors: errors,
    warnings: warnings
  };
}

// ------------------------------------------------------------------ Pembaca PDF Layout Approval / PO Sheet / PI (L-01, L-02, L-04, L-06)
function extractCleanPdfStreamText(buf) {
  const rawStr = buf.toString('latin1');
  const hasEncrypt = /\/Encrypt\b/.test(rawStr);
  if (hasEncrypt) {
    return {
      encrypted: true,
      lines: [],
      fullText: ''
    };
  }

  const decompressedStreams = [];
  const streamRegex = /stream(?:\r\n|\r|\n)([\s\S]*?)(?:\r\n|\r|\n)?endstream/g;
  let sm;
  while ((sm = streamRegex.exec(rawStr)) !== null) {
    const bin = Buffer.from(sm[1], 'latin1');
    let text = null;
    try {
      text = zlib.inflateSync(bin).toString('latin1');
    } catch (e1) {
      try {
        text = zlib.inflateRawSync(bin).toString('latin1');
      } catch (e2) {
        // Jika stream tidak dikompresi namun berisi operator BT/Tj
        if (/\bBT\b[\s\S]{0,200}\bTj\b|\bTJ\b/.test(sm[1])) {
          text = sm[1];
        }
      }
    }
    if (text && /\bTj\b|\bTJ\b|\bBT\b/.test(text)) {
      decompressedStreams.push(text);
    }
  }

  // Fallback jika PDF sederhana menaruh BT/Tj langsung di luar stream yang terdeteksi
  if (!decompressedStreams.length && /\bBT\b[\s\S]*?\bTj\b/.test(rawStr)) {
    decompressedStreams.push(rawStr);
  }

  const lines = [];
  decompressedStreams.forEach((dec) => {
    const tokens = dec.match(/\[[^\]]*\]\s*TJ|\((?:[^()\\]|\\.)*\)\s*Tj/g) || [];
    tokens.forEach((tok) => {
      const parts = [];
      const pr = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let pm;
      while ((pm = pr.exec(tok)) !== null) {
        parts.push(pm[1].replace(/\\([()\\])/g, '$1'));
      }
      const line = parts.join('').replace(/[^\x20-\x7e\t\n]/g, ' ').trim();
      if (line) lines.push(line);
    });
  });

  return {
    encrypted: false,
    lines: lines,
    fullText: lines.join('\n')
  };
}

function parsePdfLayoutBuffer(buf, defaultColor, defaultLabelType, opts) {
  const extracted = extractCleanPdfStreamText(buf);
  const errors = [];
  const warnings = [];
  const items = [];
  const piEntries = [];
  const seenKey = {};
  const hasBarcodeHint = opts && typeof opts.hasBarcode === 'boolean'
    ? opts.hasBarcode
    : R.isBarcodeLabelType(defaultLabelType, undefined, opts && opts.buyer);

  if (extracted.encrypted) {
    warnings.push('L-06: PDF Layout Approval diproteksi izin cetak (/Encrypt). Gunakan panel Pratinjau Proof di layar untuk verifikasi visual dan isi UPC secara manual.');
    return {
      items: [],
      piEntries: [],
      errors: [],
      warnings: warnings,
      pdfProofType: 'PROTECTED_PROOF'
    };
  }

  const fullText = extracted.fullText;
  const lines = extracted.lines;

  // 1. Deteksi r-pac / Nexgen Proforma Invoice (PI): "RPO\tCPO\tTotal Qty\tVPO"
  lines.forEach((ln, idx) => {
    const m = /^(\d{8,12})[\t\s]+(\d{8,12}|CATALOG)[\t\s]+(\d{1,7})[\t\s]+([0-9A-Za-z_-]+(?:[,\s&]+[0-9A-Za-z_-]+)*)$/i.exec(ln.trim());
    if (m) {
      piEntries.push({
        rpo: m[1],
        cpo: m[2],
        qty: parseInt(m[3], 10),
        vpoNumber: m[4].trim(),
        context: lines.slice(Math.max(0, idx - 3), idx).join(' · ')
      });
    }
  });

  // 2. Deteksi Loblaw / Joe Fresh PO Sheet (berisi Retail UPC per size di Packing Information + Case GTIN-14 di Order Summary)
  const isLoblawPo = /LOBLAW INC\. PURCHASE ORDER/i.test(fullText);
  const isCartonAdapter = /carton|polybag|gtin-14|pcs34/i.test(String(defaultLabelType || ''));
  if (isLoblawPo && !isCartonAdapter) {
    const packRe = /\b(\d{14})\s+\d{1,3}\s+(\d{12})\s+(\d{1,6})\s+([A-Z][A-Z0-9 /&-]{1,30}?)\s+\d+\s+\d+\s+\d+\s+(PRE|NB|\d+-\d+M|\d+[MT]|XS|S|M|L|XL|XXL|2X|3X)\b/gi;
    const aggMap = {};
    let pm;
    while ((pm = packRe.exec(fullText)) !== null) {
      const retailUpc = R.normalizeBarcode(pm[2]);
      const szQty = parseInt(pm[3], 10) || 0;
      const colName = String(pm[4] || defaultColor || 'ASST').replace(/\s+/g, ' ').trim().toUpperCase();
      const sz = R.normalizeSize(pm[5]);
      if (!R.isValidUpcA(retailUpc)) continue;
      const ak = colName + '::' + sz + '::' + retailUpc;
      if (!aggMap[ak]) {
        aggMap[ak] = {
          size: sz,
          upc: retailUpc,
          caseUpc: pm[1],
          upcStatus: 'VALID',
          qty: szQty,
          color: colName,
          labelType: defaultLabelType || 'Hangtag'
        };
        items.push(aggMap[ak]);
      } else {
        aggMap[ak].qty += szQty;
      }
    }
  }
  if (isLoblawPo && !items.length) {
    let activeColor = defaultColor || 'ASST';
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (/^(BLACK|BRIGHT|WHITE|NAVY|IVY|GREY|RED|BLUE|GREEN|PINK)$/i.test(ln)) {
        if (ln === 'BRIGHT' && lines[i + 1] === 'WHITE') {
          activeColor = 'BRIGHT WHITE';
        } else if (ln !== 'WHITE' || lines[i - 1] !== 'BRIGHT') {
          activeColor = ln.toUpperCase();
        }
      }
      if (/^\d{14}$/.test(ln) && R.isValidGtin14(ln)) {
        const derived12 = R.isValidUpcA(ln.slice(2, 13) + R.upcCheckDigit(ln.slice(2, 13)))
          ? (ln.slice(2, 13) + R.upcCheckDigit(ln.slice(2, 13)))
          : null;
        // Ambil qty total SKU beberapa baris setelah GTIN
        let qVal = 0;
        for (let k = i + 1; k < Math.min(i + 6, lines.length); k++) {
          if (/^\$?\d[\d,.]*$/.test(lines[k]) && !lines[k].startsWith('$')) {
            const n = parseInt(lines[k].replace(/,/g, ''), 10);
            if (n >= 10) qVal = n;
          }
        }
        const key = ln + '::' + activeColor;
        if (!seenKey[key]) {
          seenKey[key] = true;
          items.push({
            size: 'SKU-' + (items.length + 1),
            upc: derived12,
            caseUpc: ln,
            upcStatus: 'VALID',
            qty: qVal,
            color: activeColor,
            labelType: defaultLabelType || 'Hangtag'
          });
        }
      }
    }
  }

  // 3. Pola berpasangan Layout Approval standar: SIZE ... UPC (12 digit) ... QTY
  if (!items.length && lines.length) {
    const pairRegex = /\b(PRE|NB|0-3M|3-6M|6-9M|3M|6M|9M|12M|18M|24M|2T|3T|4T|5T|XS|S|M|L|XL|XXL)\b[^\d\n]{1,30}\b(\d{12})\b(?:[^\d\n]{1,20}\b(\d{2,6})\b)?/gi;
    let m;
    while ((m = pairRegex.exec(fullText)) !== null) {
      const size = R.normalizeSize(m[1]);
      const upc = R.normalizeBarcode(m[2]);
      const qty = m[3] ? parseInt(m[3], 10) : 0;
      if (!R.isValidUpcA(upc)) {
        errors.push('L-02 (PDF): UPC ' + upc + ' pada ukuran ' + size + ' memiliki check digit salah');
        continue;
      }
      if (!seenKey[upc]) {
        seenKey[upc] = true;
        items.push({
          size: size,
          upc: upc,
          upcStatus: 'VALID',
          qty: qty,
          color: defaultColor,
          labelType: defaultLabelType || 'Hangtag'
        });
      }
    }
  }

  // 4. Cari daftar UPC 12 digit eksplisit hanya jika label memang berbarcode & tidak tertangkap pola berpasangan
  if (!items.length && hasBarcodeHint && lines.length) {
    const upcRegex = /\b(\d{12})\b/g;
    let um;
    while ((um = upcRegex.exec(fullText)) !== null) {
      const upc = um[1];
      if (R.isValidUpcA(upc) && !seenKey[upc]) {
        seenKey[upc] = true;
        items.push({
          size: 'UK-' + (items.length + 1),
          upc: upc,
          upcStatus: 'VALID',
          qty: 0,
          color: defaultColor,
          labelType: defaultLabelType || 'Hangtag'
        });
      }
    }
  }

  let proofType = 'TEXT_EXTRACTED';
  if (!items.length && !piEntries.length) {
    proofType = lines.length === 0 ? 'VECTOR_OUTLINES' : (hasBarcodeHint ? 'TEXT_WITHOUT_UPC' : 'NON_BARCODE_VISUAL');
    if (hasBarcodeHint) {
      warnings.push('L-06: PDF tidak memiliki lapisan teks UPC yang terbaca langsung (' + proofType + '). Gunakan Pratinjau Proof dan konfirmasi UPC manual.');
    }
  }

  return {
    items: items,
    piEntries: piEntries,
    errors: errors,
    warnings: warnings,
    pdfProofType: proofType
  };
}

// ------------------------------------------------------------------ Pencocokan Revisi & Diff Multi-Color (M-09, L-05)
function findMatchingPdfItem(pdfItems, ex) {
  if (!pdfItems || !pdfItems.length) return null;
  const exColor = String(ex.color || '').trim().toUpperCase();
  // Prioritas 1: cocokkan (Color + Size) untuk PO Multi-Color seperti Joe Fresh
  let hit = pdfItems.find((p) => {
    const pColor = String(p.color || '').trim().toUpperCase();
    return p.size === ex.size && pColor && exColor && pColor === exColor;
  });
  if (hit) return hit;
  // Prioritas 2: cocokkan Size saja jika Color sama/tidak dispesifikasi
  return pdfItems.find((p) => p.size === ex.size) || null;
}

function compareAndBuildDiff(currentPo, excelResult, pdfResult, opts) {
  const diffs = [];
  const warnings = [];
  const errors = [];
  const manualItems = (opts && Array.isArray(opts.manualItems)) ? opts.manualItems : [];
  const hasBarcode = (opts && typeof opts.hasBarcode === 'boolean')
    ? opts.hasBarcode
    : R.isBarcodeLabelType(currentPo.labelType, currentPo.hasBarcode, currentPo.buyer);

  if (excelResult) {
    errors.push.apply(errors, excelResult.errors || []);
    warnings.push.apply(warnings, excelResult.warnings || []);
  }
  if (pdfResult) {
    errors.push.apply(errors, pdfResult.errors || []);
    warnings.push.apply(warnings, pdfResult.warnings || []);
  }

  // Validasi check digit manualItems (konfirmasi dari Pratinjau Proof PDF)
  manualItems.forEach((mi) => {
    if (mi.upc) {
      const norm = R.normalizeBarcode(mi.upc);
      if (!R.isValidSupportedBarcode(norm, true)) {
        errors.push('L-02: UPC konfirmasi manual untuk ukuran ' + mi.size + ' tidak valid (' + mi.upc + ')');
      } else {
        mi.upc = norm;
      }
    }
  });

  // L-05: Cocokkan silang Excel vs PDF berdasarkan (Color + Size)
  if (excelResult && excelResult.items.length && pdfResult && pdfResult.items.length) {
    excelResult.items.forEach((ex) => {
      const matchPdf = findMatchingPdfItem(pdfResult.items, ex);
      if (matchPdf && ex.upc && matchPdf.upc && matchPdf.upc !== ex.upc) {
        errors.push('L-05: Selisih UPC antara Excel (' + ex.upc + ') dan PDF Layout Approval (' + matchPdf.upc + ') pada ' + (ex.color ? ex.color + ' · ' : '') + 'ukuran ' + ex.size);
      }
      if (matchPdf && matchPdf.qty > 0 && ex.qty > 0 && matchPdf.qty !== ex.qty) {
        warnings.push('L-05: Selisih jumlah SKU ukuran ' + ex.size + ' antara Excel (' + ex.qty + ') dan PDF (' + matchPdf.qty + ')');
      }
    });
  }

  // Bangun daftar item baru TANPA pernah men-generate UPC palsu!
  let nextItems = [];
  const existingItems = currentPo.items || [];

  if (excelResult && excelResult.items.length) {
    nextItems = excelResult.items.map((it) => {
      const itColor = String(it.color || currentPo.color || '').trim();
      const old = existingItems.find((o) => o.size === it.size && (!itColor || !o.color || o.color.toUpperCase() === itColor.toUpperCase()));
      const matchPdf = findMatchingPdfItem(pdfResult && pdfResult.items, it);
      const matchMan = manualItems.find((m) => m.size === it.size && (!m.color || m.color.toUpperCase() === itColor.toUpperCase()));
      const resolvedUpc = it.upc || (matchMan ? matchMan.upc : null) || (matchPdf ? matchPdf.upc : null) || (old && old.upc ? old.upc : null) || '';
      const upcStatus = resolvedUpc ? 'VALID' : (!hasBarcode || it.upcStatus === 'NON_BARCODE' ? 'NON_BARCODE' : 'PENDING_LAYOUT');
      return {
        size: it.size,
        upc: resolvedUpc,
        upcStatus: upcStatus,
        caseUpc: (matchPdf && matchPdf.caseUpc) || (old && old.caseUpc) || undefined,
        masterUpc: (old && old.masterUpc) || undefined,
        color: itColor,
        labelType: it.labelType || currentPo.labelType,
        qty: it.qty > 0 ? it.qty : (old ? old.qty : 1000)
      };
    });
  } else if (manualItems.length) {
    nextItems = manualItems.map((m) => ({
      size: R.normalizeSize(m.size || 'ALL'),
      upc: m.upc ? R.normalizeBarcode(m.upc) : '',
      upcStatus: m.upc ? 'VALID' : (hasBarcode ? 'PENDING_LAYOUT' : 'NON_BARCODE'),
      color: m.color || currentPo.color,
      labelType: currentPo.labelType,
      qty: Number(m.qty) > 0 ? Number(m.qty) : 1000
    }));
  } else if (pdfResult && pdfResult.items.length) {
    nextItems = pdfResult.items.map((it) => {
      const old = existingItems.find((o) => o.size === it.size || (it.upc && o.upc === it.upc));
      return {
        size: it.size.indexOf('UK-') === 0 && old ? old.size : it.size,
        upc: it.upc || '',
        caseUpc: it.caseUpc || undefined,
        upcStatus: it.upc || it.caseUpc ? 'VALID' : (hasBarcode ? 'PENDING_LAYOUT' : 'NON_BARCODE'),
        color: it.color || currentPo.color,
        labelType: it.labelType || currentPo.labelType,
        qty: it.qty > 0 ? it.qty : (old ? old.qty : 1000)
      };
    });
  } else if (existingItems.length) {
    nextItems = JSON.parse(JSON.stringify(existingItems));
    const last = nextItems[nextItems.length - 1];
    last.qty += 100;
  }

  // Hitung diff berdasarkan kunci ((Color || PO Color) + Size)
  const itemKey = (o) => {
    const col = String(o.color || currentPo.color || '').trim().toUpperCase();
    return (col && col !== '-' ? col + '::' : '') + o.size;
  };
  nextItems.forEach((ni) => {
    const old = existingItems.find((o) => itemKey(o) === itemKey(ni) || ((!o.color || !ni.color) && o.size === ni.size));
    const tag = (ni.color && ni.color !== '-' ? ni.color + ' · ' : '') + ni.size;
    if (!old) {
      diffs.push('Item baru ditambahkan: ' + tag + ' (' + (ni.upc ? 'UPC ' + ni.upc : ni.upcStatus) + ', jumlah ' + ni.qty + ')');
    } else {
      if ((old.upc || '') !== (ni.upc || '')) {
        diffs.push('UPC ' + tag + ' berubah: ' + (old.upc || 'PENDING') + ' → ' + (ni.upc || 'PENDING'));
      }
      if (old.qty !== ni.qty) {
        diffs.push('Jumlah ' + tag + ': ' + old.qty + ' → ' + ni.qty);
      }
    }
  });
  existingItems.forEach((old) => {
    if (!nextItems.some((n) => itemKey(n) === itemKey(old) || ((!old.color || !n.color) && n.size === old.size))) {
      diffs.push('Item ' + (old.color ? old.color + ' · ' : '') + old.size + ' dihapus dari revisi baru');
    }
  });

  if (!diffs.length) {
    diffs.push('Tidak ada perubahan nilai UPC/jumlah dibanding revisi aktif (' + currentPo.activeRevision + ')');
  }

  return {
    items: nextItems,
    diff: diffs,
    errors: errors,
    warnings: warnings,
    hasBarcode: hasBarcode,
    pdfProofType: pdfResult ? pdfResult.pdfProofType : null,
    piEntries: pdfResult ? pdfResult.piEntries : [],
    valid: errors.length === 0
  };
}

// ------------------------------------------------------------------ Pembuat file sampel .xlsx & .pdf untuk uji coba
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}

function createZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  files.forEach((f) => {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const dataBuf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const crc = crc32(dataBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(0, 10);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(dataBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localParts.push(lh, nameBuf, dataBuf);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(0, 12);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(dataBuf.length, 20);
    ch.writeUInt32LE(dataBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);

    centralParts.push(ch, nameBuf);
    offset += 30 + nameBuf.length + dataBuf.length;
  });

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat(localParts.concat([centralBuf, eocd]));
}

function buildSampleXlsx(po, includeHiddenSheet) {
  const rowsXml = [
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Style</t></is></c><c r="B1" t="inlineStr"><is><t>Color</t></is></c><c r="C1" t="inlineStr"><is><t>Size</t></is></c><c r="D1" t="inlineStr"><is><t>UPC</t></is></c><c r="E1" t="inlineStr"><is><t>Qty</t></is></c></row>'
  ];
  po.items.forEach((it, idx) => {
    const r = idx + 2;
    const newQty = idx === po.items.length - 1 ? it.qty + 250 : it.qty;
    rowsXml.push(
      '<row r="' + r + '">' +
        '<c r="A' + r + '" t="inlineStr"><is><t>' + po.style + '</t></is></c>' +
        '<c r="B' + r + '" t="inlineStr"><is><t>' + (it.color || po.color) + '</t></is></c>' +
        '<c r="C' + r + '" t="inlineStr"><is><t>' + it.size + '</t></is></c>' +
        '<c r="D' + r + '" t="inlineStr"><is><t>' + it.upc + '</t></is></c>' +
        '<c r="E' + r + '"><v>' + newQty + '</v></c>' +
      '</row>'
    );
  });

  const wbXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheets>' +
    '<sheet name="OrderForm" sheetId="1" r:id="rId1"/>' +
    (includeHiddenSheet ? '<sheet name="OldDraft_Hidden" sheetId="2" state="hidden" r:id="rId2"/>' : '') +
    '</sheets></workbook>';

  const sheet1Xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    rowsXml.join('') +
    '</sheetData></worksheet>';

  const files = [
    { name: 'xl/workbook.xml', data: wbXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1Xml }
  ];
  if (includeHiddenSheet) {
    files.push({
      name: 'xl/worksheets/sheet2.xml',
      data: '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>#N/A</t></is></c></row></sheetData></worksheet>'
    });
  }
  return createZipBuffer(files);
}

// ------------------------------------------------------------------ Penyaring baris milik VPO tertentu (Packing List multi-job r-pac / DMS)
function filterItemsForVpo(items, vpo) {
  const list = Array.isArray(items) ? items : [];
  const target = String(vpo || '').trim().toUpperCase();
  if (!target || !/^\d+[A-Z]+-\d+/.test(target)) return { items: list, removed: 0, applied: false };
  const refOf = (it) => String(it.vpoNumber || it.poNumber || '').toUpperCase();
  const hasVpoRefs = list.some((it) => /\d+[A-Z]+-\d+/.test(refOf(it)));
  if (!hasVpoRefs) return { items: list, removed: 0, applied: false };
  const escTarget = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(^|[^0-9A-Z])' + escTarget + '($|[^0-9A-Z])');
  const keep = list.filter((it) => re.test(refOf(it)));
  return { items: keep, removed: list.length - keep.length, applied: true };
}

function buildSamplePdf(po) {
  const lines = [
    'AVERY DENNISON - LAYOUT APPROVAL PROOF',
    'PO: ' + po.poNumber + ' | BUYER: ' + po.buyer + ' | STYLE: ' + po.style + ' | COLOR: ' + po.color,
    'DATE: 10/11/2026 | REV: R-NEXT'
  ];
  po.items.forEach((it, idx) => {
    const newQty = idx === po.items.length - 1 ? it.qty + 250 : it.qty;
    lines.push('SIZE ' + it.size + ' - UPC ' + it.upc + ' - QTY ' + newQty);
  });
  const streamContent = 'BT /F1 12 Tf 50 750 Td ' + lines.map((l) => '(' + l + ') Tj 0 -18 Td').join(' ') + ' ET';
  const pdf =
    '%PDF-1.4\n' +
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n' +
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n' +
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n' +
    '4 0 obj << /Length ' + streamContent.length + ' >>\nstream\n' +
    streamContent +
    '\nendstream\nendobj\n%%EOF\n';
  return Buffer.from(pdf, 'utf8');
}

module.exports = {
  sha256: sha256,
  unzipEntries: unzipEntries,
  parseXlsxBuffer: parseXlsxBuffer,
  parseXlsBinaryBuffer: parseXlsBinaryBuffer,
  parseSpreadsheetBuffer: parseSpreadsheetBuffer,
  parseCsvBuffer: parseCsvBuffer,
  extractAndValidateTable: extractAndValidateTable,
  parsePdfLayoutBuffer: parsePdfLayoutBuffer,
  compareAndBuildDiff: compareAndBuildDiff,
  filterItemsForVpo: filterItemsForVpo,
  createZipBuffer: createZipBuffer,
  buildSampleXlsx: buildSampleXlsx,
  buildSamplePdf: buildSamplePdf
};
