'use strict';

const fs = require('fs');
const zlib = require('zlib');

/* ==========================================================
   零依赖纯 Node.js ZIP + XLSX 读写工具
   - 读取标准 .xlsx（支持 sharedStrings / inlineStr / 稀疏列 / Excel 序列日期）
   - 读取标准 RFC 4180 .csv（支持 UTF-8 BOM 与引号内逗号/换行）
   - 严格基于「后台导出模板.xlsx」原 XML 结构与样式导出双工作表 3 档推荐 Excel
   ========================================================== */

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function readZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('无效的 ZIP / XLSX 文件');
  }
  // Find End of Central Directory record (0x06054b50)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let pos = buf.length - 22; pos >= minPos; pos--) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      eocdPos = pos;
      break;
    }
  }
  if (eocdPos < 0) throw new Error('无法解析 XLSX ZIP 目录结构（缺少 EOCD）');

  const entryCount = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (cdOffset === 0xFFFFFFFF || cdSize === 0xFFFFFFFF || entryCount === 0xFFFF) {
    throw new Error('暂不支持超过 4GB 的 ZIP64 格式文件');
  }

  const entries = new Map();
  let ptr = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let i = 0; i < entryCount && ptr + 46 <= cdEnd; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const uncompressedSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) {
      data = Buffer.from(rawSlice);
    } else if (method === 8) {
      data = zlib.inflateRawSync(rawSlice);
    } else {
      throw new Error(`不支持的 ZIP 压缩方式 (${method}): ${name}`);
    }
    entries.set(name, { name, data, uncompressedSize });
  }
  return entries;
}

function writeZipEntries(entryList) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  const now = new Date();
  const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((now.getSeconds() >> 1) & 0x1F);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

  for (const item of entryList) {
    const nameBuf = Buffer.from(item.name, 'utf8');
    const rawBuf = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data || ''), 'utf8');
    const checksum = crc32(rawBuf);
    const compBuf = zlib.deflateRawSync(rawBuf, { level: item.level != null ? item.level : 6 });
    const useDeflate = compBuf.length < rawBuf.length;
    const payload = useDeflate ? compBuf : rawBuf;
    const method = useDeflate ? 8 : 0;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(checksum, 14);
    lh.writeUInt32LE(payload.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localParts.push(lh, nameBuf, payload);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(checksum, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);

    cdParts.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entryList.length, 8);
  eocd.writeUInt16LE(entryList.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function xmlDecode(str) {
  if (!str || str.indexOf('&') < 0) return str || '';
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (m, code) => {
    if (code === 'amp') return '&';
    if (code === 'lt') return '<';
    if (code === 'gt') return '>';
    if (code === 'quot') return '"';
    if (code === 'apos') return "'";
    if (code.startsWith('#x')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    }
    return m;
  });
}

function xmlEncode(str) {
  return String(str == null ? '' : str)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function excelSerialToDateStr(val) {
  if (val == null || val === '') return '';
  const s = String(val).trim();
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)) {
    return s.replace(/\//g, '-');
  }
  const num = Number(s);
  if (Number.isFinite(num) && num > 25000 && num < 80000) {
    // Excel epoch: 1899-12-30 UTC (accounts for Excel's 1900 leap-year bug)
    const ms = Math.round((num - 25569) * 86400 * 1000);
    const dt = new Date(ms);
    if (!Number.isNaN(dt.getTime())) {
      const pad = (n) => String(n).padStart(2, '0');
      return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())} ${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}:${pad(dt.getUTCSeconds())}`;
    }
  }
  return s;
}

function parseSharedStrings(xml) {
  const out = [];
  let pos = 0;
  while (true) {
    const siStart = xml.indexOf('<si', pos);
    if (siStart < 0) break;
    const tagEnd = xml.indexOf('>', siStart);
    if (tagEnd < 0) break;
    if (xml[tagEnd - 1] === '/') {
      out.push('');
      pos = tagEnd + 1;
      continue;
    }
    const siEnd = xml.indexOf('</si>', tagEnd);
    if (siEnd < 0) break;
    const block = xml.slice(tagEnd + 1, siEnd);
    let text = '';
    let tp = 0;
    while (true) {
      const tStart = block.indexOf('<t', tp);
      if (tStart < 0) break;
      const nextCh = block[tStart + 2];
      if (nextCh !== '>' && nextCh !== ' ' && nextCh !== '/') {
        tp = tStart + 2;
        continue;
      }
      const tTagEnd = block.indexOf('>', tStart);
      if (tTagEnd < 0) break;
      if (block[tTagEnd - 1] === '/') {
        tp = tTagEnd + 1;
        continue;
      }
      const tClose = block.indexOf('</t>', tTagEnd);
      if (tClose < 0) break;
      text += xmlDecode(block.slice(tTagEnd + 1, tClose));
      tp = tClose + 4;
    }
    out.push(text);
    pos = siEnd + 5;
  }
  return out;
}

function resolveFirstSheetPath(entries) {
  const wbEntry = entries.get('xl/workbook.xml');
  const relsEntry = entries.get('xl/_rels/workbook.xml.rels');
  if (wbEntry && relsEntry) {
    const wbXml = wbEntry.data.toString('utf8');
    const relsXml = relsEntry.data.toString('utf8');
    const mSheet = wbXml.match(/<sheet\b[^>]*r:id="([^"]+)"/);
    if (mSheet) {
      const rid = mSheet[1];
      const mRel = relsXml.match(new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`));
      const mRelAlt = !mRel && relsXml.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`));
      const target = (mRel && mRel[1]) || (mRelAlt && mRelAlt[1]) || '';
      if (target) {
        const clean = target.replace(/^\/+/, '');
        const full = clean.startsWith('xl/') ? clean : ('xl/' + clean);
        if (entries.has(full)) return full;
      }
    }
  }
  if (entries.has('xl/worksheets/sheet1.xml')) return 'xl/worksheets/sheet1.xml';
  for (const name of entries.keys()) {
    if (name.startsWith('xl/worksheets/sheet') && name.endsWith('.xml')) return name;
  }
  throw new Error('XLSX 中未找到工作表（sheet1.xml）');
}

function parseXlsxRows(buffer, opts = {}) {
  const maxRows = opts.maxRows || 2000000;
  const entries = readZipEntries(buffer);
  const ssEntry = entries.get('xl/sharedStrings.xml');
  const sharedStrings = ssEntry ? parseSharedStrings(ssEntry.data.toString('utf8')) : [];
  const sheetPath = resolveFirstSheetPath(entries);
  const xml = entries.get(sheetPath).data.toString('utf8');

  let headers = null;
  const rows = [];
  const onRow = typeof opts.onRow === 'function' ? opts.onRow : null;

  let pos = xml.indexOf('<sheetData');
  if (pos < 0) return { headers: [], rows: [] };
  const sheetEnd = xml.indexOf('</sheetData>', pos);
  const limit = sheetEnd > pos ? sheetEnd : xml.length;

  let rowIdx = 0;
  while (pos < limit) {
    const rStart = xml.indexOf('<row', pos);
    if (rStart < 0 || rStart >= limit) break;
    const rTagEnd = xml.indexOf('>', rStart);
    if (rTagEnd < 0 || rTagEnd >= limit) break;
    if (xml[rTagEnd - 1] === '/') {
      pos = rTagEnd + 1;
      continue;
    }
    const rEnd = xml.indexOf('</row>', rTagEnd);
    if (rEnd < 0 || rEnd > limit) break;

    const rowXml = xml.slice(rTagEnd + 1, rEnd);
    pos = rEnd + 6;

    const arr = [];
    let cp = 0;
    let implicitCol = 0;
    while (cp < rowXml.length) {
      const cStart = rowXml.indexOf('<c', cp);
      if (cStart < 0) break;
      const nc = rowXml[cStart + 2];
      if (nc !== ' ' && nc !== '>' && nc !== '/') {
        cp = cStart + 2;
        continue;
      }
      const cTagEnd = rowXml.indexOf('>', cStart);
      if (cTagEnd < 0) break;
      const openTag = rowXml.slice(cStart, cTagEnd + 1);
      let cBody = '';
      if (rowXml[cTagEnd - 1] === '/') {
        cp = cTagEnd + 1;
      } else {
        const cEnd = rowXml.indexOf('</c>', cTagEnd);
        if (cEnd < 0) break;
        cBody = rowXml.slice(cTagEnd + 1, cEnd);
        cp = cEnd + 4;
      }

      let colIdx = implicitCol;
      const rAttrIdx = openTag.indexOf(' r="');
      if (rAttrIdx > 0) {
        let p2 = rAttrIdx + 4;
        let letters = '';
        while (p2 < openTag.length) {
          const ch = openTag.charCodeAt(p2);
          if (ch >= 65 && ch <= 90) {
            letters += openTag[p2];
            p2++;
          } else break;
        }
        if (letters) colIdx = colLettersToIndex(letters);
      }
      implicitCol = colIdx + 1;

      let type = '';
      const tAttrIdx = openTag.indexOf(' t="');
      if (tAttrIdx > 0) {
        const tEnd = openTag.indexOf('"', tAttrIdx + 4);
        if (tEnd > tAttrIdx + 4) type = openTag.slice(tAttrIdx + 4, tEnd);
      }

      let val = '';
      if (cBody) {
        if (type === 'inlineStr') {
          let tp = 0;
          while (true) {
            const ts = cBody.indexOf('<t', tp);
            if (ts < 0) break;
            const te = cBody.indexOf('>', ts);
            if (te < 0) break;
            if (cBody[te - 1] === '/') { tp = te + 1; continue; }
            const tc = cBody.indexOf('</t>', te);
            if (tc < 0) break;
            val += xmlDecode(cBody.slice(te + 1, tc));
            tp = tc + 4;
          }
        } else {
          const vs = cBody.indexOf('<v>');
          if (vs >= 0) {
            const ve = cBody.indexOf('</v>', vs + 3);
            if (ve > vs + 3) {
              const rawV = cBody.slice(vs + 3, ve);
              if (type === 's') {
                const si = parseInt(rawV, 10);
                val = (si >= 0 && si < sharedStrings.length) ? sharedStrings[si] : '';
              } else if (type === 'str') {
                val = xmlDecode(rawV);
              } else {
                val = rawV;
              }
            }
          }
        }
      }
      arr[colIdx] = val;
    }

    if (!headers) {
      headers = arr.map((h) => String(h == null ? '' : h).trim());
      continue;
    }
    rowIdx++;
    if (rowIdx > maxRows) break;
    if (onRow) {
      onRow(arr, headers, rowIdx);
    } else {
      rows.push(arr);
    }
  }

  return { headers: headers || [], rows, rowCount: rowIdx };
}

function parseCsvRows(text, opts = {}) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const onRow = typeof opts.onRow === 'function' ? opts.onRow : null;
  let headers = null;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let rowIdx = 0;

  const flushRow = () => {
    row.push(field);
    field = '';
    const nonEmpty = row.some((c) => String(c || '').trim() !== '');
    if (nonEmpty) {
      if (!headers) {
        headers = row.map((h) => String(h == null ? '' : h).trim());
      } else {
        rowIdx++;
        if (onRow) onRow(row, headers, rowIdx);
        else rows.push(row);
      }
    }
    row = [];
  };

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (clean[i + 1] === '\n') i++;
        flushRow();
      } else if (ch === '\n') {
        flushRow();
      } else {
        field += ch;
      }
    }
  }
  if (field.length || row.length) flushRow();
  return { headers: headers || [], rows, rowCount: rowIdx };
}

/* ---------- 按「后台导出模板.xlsx」原样式导出双工作表 Excel ---------- */
function replaceSummaryCellText(sheet1Xml, cellRef, newText) {
  const re = new RegExp(`(<c r="${cellRef}"[^>]*><is><t[^>]*>)([\\s\\S]*?)(<\\/t><\\/is><\\/c>)`);
  const safeVal = xmlEncode(newText);
  if (!re.test(sheet1Xml)) return sheet1Xml;
  return sheet1Xml.replace(re, `$1${safeVal}$3`);
}

function buildDetailRowXml(rowNum, rec) {
  const strCell = (col, val, styleId) => {
    const s = val == null ? '' : String(val);
    if (!s) return `<c r="${col}${rowNum}" s="${styleId}"/>`;
    return `<c r="${col}${rowNum}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${xmlEncode(s)}</t></is></c>`;
  };
  const numCell = (col, val) => {
    const n = Math.round(Number(val) || 0);
    return `<c r="${col}${rowNum}" s="0"><v>${n}</v></c>`;
  };

  return `<row r="${rowNum}">` +
    strCell('A', String(rec.id), 0) +
    strCell('B', rec.name, 0) +
    strCell('C', rec.c1, 0) +
    strCell('D', rec.c2, 0) +
    strCell('E', rec.c3, 0) +
    strCell('F', rec.domainLabel, 0) +
    strCell('G', rec.roleLabel, 0) +
    strCell('H', rec.seasonLabel, 0) +
    numCell('I', rec.price) +
    strCell('J', rec.priceSrc, 0) +
    numCell('K', rec.orders) +
    numCell('L', rec.t1Count) +
    numCell('M', rec.t2Count) +
    numCell('N', rec.t3Count) +
    strCell('O', rec.t1Ids, 0) +
    strCell('P', rec.t1Detail, 4) +
    strCell('Q', rec.t2Ids, 0) +
    strCell('R', rec.t2Detail, 4) +
    strCell('S', rec.t3Ids, 0) +
    strCell('T', rec.t3Detail, 4) +
    '</row>';
}

function exportThreeTierXlsx({ templatePath, summaryCells, records }) {
  if (!fs.existsSync(templatePath)) {
    throw new Error(`找不到导出模板文件：${templatePath}`);
  }
  const tplBuf = fs.readFileSync(templatePath);
  const entries = readZipEntries(tplBuf);

  // 1. Update sheet1.xml (汇总与说明)
  let sheet1Xml = entries.get('xl/worksheets/sheet1.xml').data.toString('utf8');
  const cellMap = summaryCells || {};
  for (const [ref, text] of Object.entries(cellMap)) {
    if (text != null) {
      sheet1Xml = replaceSummaryCellText(sheet1Xml, ref, text);
    }
  }
  if (sheet1Xml.includes('{{')) {
    throw new Error('汇总与说明存在未替换的占位符');
  }

  // 2. Build sheet2.xml (商品三档推荐列表) preserving template sheetViews, cols, header row 1
  const origSheet2 = entries.get('xl/worksheets/sheet2.xml').data.toString('utf8');
  const row1EndIdx = origSheet2.indexOf('</row>');
  if (row1EndIdx < 0) throw new Error('模板 sheet2.xml 格式异常');
  const prefix = origSheet2.slice(0, row1EndIdx + 6);

  const list = Array.isArray(records) ? records : [];
  const chunks = [prefix];
  for (let i = 0; i < list.length; i++) {
    chunks.push(buildDetailRowXml(2 + i, list[i]));
  }
  const lastRow = Math.max(2, list.length + 1);
  if (!list.length) {
    chunks.push('<row r="2"><c r="A2" s="0"/><c r="B2" s="0"/><c r="C2" s="0"/><c r="D2" s="0"/><c r="E2" s="0"/><c r="F2" s="0"/><c r="G2" s="0"/><c r="H2" s="0"/><c r="I2" s="0"/><c r="J2" s="0"/><c r="K2" s="0"/><c r="L2" s="0"/><c r="M2" s="0"/><c r="N2" s="0"/><c r="O2" s="0"/><c r="P2" s="4"/><c r="Q2" s="0"/><c r="R2" s="4"/><c r="S2" s="0"/><c r="T2" s="4"/></row>');
  }
  chunks.push(`</sheetData><autoFilter ref="A1:T${lastRow}"/></worksheet>`);
  const sheet2Xml = chunks.join('');

  // 3. Repackage ZIP preserving all other template files byte-for-byte
  const outEntries = [];
  for (const [name, entry] of entries.entries()) {
    if (name === 'xl/worksheets/sheet1.xml') {
      outEntries.push({ name, data: Buffer.from(sheet1Xml, 'utf8'), level: 6 });
    } else if (name === 'xl/worksheets/sheet2.xml') {
      outEntries.push({ name, data: Buffer.from(sheet2Xml, 'utf8'), level: 6 });
    } else {
      outEntries.push({ name, data: entry.data, level: 6 });
    }
  }
  return writeZipEntries(outEntries);
}

module.exports = {
  readZipEntries,
  writeZipEntries,
  parseXlsxRows,
  parseCsvRows,
  excelSerialToDateStr,
  exportThreeTierXlsx,
  xmlEncode,
  xmlDecode
};
