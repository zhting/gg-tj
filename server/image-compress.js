'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');

const DEFAULT_MAX_DIMENSION = 1024;
const DEFAULT_TARGET_BYTES = 380 * 1024;
const DEFAULT_HARD_MAX_BYTES = 1024 * 1024;
const DEFAULT_SKIP_BYTES = 160 * 1024;

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(2).replace(/\.00$/, '')}MB`;
  if (v >= 1024) return `${Math.round(v / 1024)}KB`;
  return `${v}B`;
}

function clampByte(v) {
  return v <= 0 ? 0 : (v >= 255 ? 255 : (v + 0.5) | 0);
}

/* ============================================================================
 * 1. Fast binary header probing (MIME, width, height, EXIF orientation)
 * ============================================================================ */

function readExifOrientation(buf, app1Start, app1End) {
  // Check "Exif\0\0"
  if (app1Start + 14 > app1End) return 1;
  if (buf[app1Start] !== 0x45 || buf[app1Start + 1] !== 0x78 || buf[app1Start + 2] !== 0x69 ||
      buf[app1Start + 3] !== 0x66 || buf[app1Start + 4] !== 0x00 || buf[app1Start + 5] !== 0x00) {
    return 1;
  }
  const tiff = app1Start + 6;
  const little = buf[tiff] === 0x49 && buf[tiff + 1] === 0x49;
  const big = buf[tiff] === 0x4d && buf[tiff + 1] === 0x4d;
  if (!little && !big) return 1;
  const u16 = (off) => (little ? buf.readUInt16LE(off) : buf.readUInt16BE(off));
  const u32 = (off) => (little ? buf.readUInt32LE(off) : buf.readUInt32BE(off));
  if (u16(tiff + 2) !== 0x002a) return 1;
  const ifdOff = u32(tiff + 4);
  const ifd = tiff + ifdOff;
  if (ifd + 2 > app1End) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > app1End) break;
    if (u16(entry) === 0x0112) {
      const val = u16(entry + 8);
      return (val >= 1 && val <= 8) ? val : 1;
    }
  }
  return 1;
}

function probeImageInfo(buf, hint = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    return { mime: 'application/octet-stream', ext: 'bin', width: 0, height: 0, orientation: 1, validMagic: false };
  }

  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.length >= 24) {
    return {
      mime: 'image/png',
      ext: 'png',
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      orientation: 1,
      validMagic: true
    };
  }

  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let pos = 2;
    let width = 0;
    let height = 0;
    let orientation = 1;
    while (pos + 4 <= buf.length) {
      if (buf[pos] !== 0xff) { pos++; continue; }
      while (pos < buf.length && buf[pos] === 0xff) pos++;
      if (pos >= buf.length) break;
      const marker = buf[pos++];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (pos + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(pos);
      if (segLen < 2 || pos + segLen > buf.length) break;
      if (marker === 0xe1 && orientation === 1) {
        orientation = readExifOrientation(buf, pos + 2, pos + segLen);
      } else if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (pos + 7 <= buf.length) {
          height = buf.readUInt16BE(pos + 3);
          width = buf.readUInt16BE(pos + 5);
        }
        break;
      }
      pos += segLen;
    }
    const swapped = orientation >= 5 && orientation <= 8;
    return {
      mime: 'image/jpeg',
      ext: 'jpg',
      width: swapped ? height : width,
      height: swapped ? width : height,
      orientation,
      validMagic: true
    };
  }

  // WebP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    let width = 0;
    let height = 0;
    const chunk = buf.length >= 16 ? buf.subarray(12, 16).toString('ascii') : '';
    if (chunk === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      width = buf.readUInt16LE(26) & 0x3fff;
      height = buf.readUInt16LE(28) & 0x3fff;
    } else if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    } else if (chunk === 'VP8X' && buf.length >= 30) {
      width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    }
    return { mime: 'image/webp', ext: 'webp', width, height, orientation: 1, validMagic: true };
  }

  // GIF
  const gifHdr = buf.subarray(0, 6).toString('ascii');
  if ((gifHdr === 'GIF87a' || gifHdr === 'GIF89a') && buf.length >= 10) {
    return {
      mime: 'image/gif',
      ext: 'gif',
      width: buf.readUInt16LE(6),
      height: buf.readUInt16LE(8),
      orientation: 1,
      validMagic: true
    };
  }

  const low = String(hint || '').toLowerCase();
  if (/\.jpe?g(\?|$)/.test(low) || low.includes('image/jpeg') || low.includes('image/jpg')) {
    return { mime: 'image/jpeg', ext: 'jpg', width: 0, height: 0, orientation: 1, validMagic: false };
  }
  if (/\.webp(\?|$)/.test(low) || low.includes('image/webp')) {
    return { mime: 'image/webp', ext: 'webp', width: 0, height: 0, orientation: 1, validMagic: false };
  }
  return { mime: 'image/png', ext: 'png', width: 0, height: 0, orientation: 1, validMagic: false };
}

/* ============================================================================
 * 2. Pure-JS PNG Decoder (uses Node built-in zlib; supports all color types,
 *    1/2/4/8/16-bit depths, PLTE/tRNS, all 5 filters, Adam7 interlacing)
 * ============================================================================ */

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterScanlines(raw, offset, width, height, bpp, stride) {
  const out = new Uint8Array(height * stride);
  let src = offset;
  for (let y = 0; y < height; y++) {
    const ftype = raw[src++];
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const xVal = raw[src++];
      const a = x >= bpp ? out[rowOff + x - bpp] : 0;
      const b = y > 0 ? out[prevOff + x] : 0;
      const c = (x >= bpp && y > 0) ? out[prevOff + x - bpp] : 0;
      let recon;
      if (ftype === 0) recon = xVal;
      else if (ftype === 1) recon = (xVal + a) & 0xff;
      else if (ftype === 2) recon = (xVal + b) & 0xff;
      else if (ftype === 3) recon = (xVal + ((a + b) >> 1)) & 0xff;
      else if (ftype === 4) recon = (xVal + paethPredictor(a, b, c)) & 0xff;
      else throw new Error(`Unsupported PNG filter type ${ftype}`);
      out[rowOff + x] = recon;
    }
  }
  return { data: out, nextOffset: src };
}

function decodePng(buf) {
  if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    throw new Error('Invalid PNG signature');
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 2;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd > buf.length) break;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      interlace = buf[dataStart + 12];
    } else if (type === 'PLTE') {
      palette = buf.subarray(dataStart, dataEnd);
    } else if (type === 'tRNS') {
      trns = buf.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    pos = dataEnd + 4; // skip CRC
  }

  if (!width || !height || !idatChunks.length) {
    throw new Error('Incomplete PNG chunks');
  }
  if (width * height > 64 * 1024 * 1024) {
    throw new Error('PNG dimensions exceed safety cap');
  }

  const channelsMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const channels = channelsMap[colorType];
  if (!channels) throw new Error(`Unsupported PNG colorType ${colorType}`);

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const rgb = new Uint8Array(width * height * 3);
  const bpp = Math.max(1, Math.ceil((channels * bitDepth) / 8));

  const trnsGray = (colorType === 0 && trns && trns.length >= 2) ? trns.readUInt16BE(0) : -1;
  const trnsRgb = (colorType === 2 && trns && trns.length >= 6)
    ? [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)]
    : null;

  function readSample(scan, rowOff, sampleIdx) {
    if (bitDepth === 8) return scan[rowOff + sampleIdx];
    if (bitDepth === 16) return scan[rowOff + sampleIdx * 2];
    const perByte = 8 / bitDepth;
    const byteIdx = (sampleIdx / perByte) | 0;
    const shift = 8 - bitDepth - (sampleIdx % perByte) * bitDepth;
    const mask = (1 << bitDepth) - 1;
    const raw = (scan[rowOff + byteIdx] >> shift) & mask;
    return colorType === 3 ? raw : Math.round((raw * 255) / mask);
  }

  function writePixel(dstX, dstY, scan, rowOff, x) {
    let r = 255, g = 255, b = 255, a = 255;
    if (colorType === 0) {
      const v = readSample(scan, rowOff, x);
      r = g = b = v;
      if (trnsGray >= 0 && v === (bitDepth === 16 ? (trnsGray >> 8) : trnsGray)) a = 0;
    } else if (colorType === 2) {
      r = readSample(scan, rowOff, x * 3);
      g = readSample(scan, rowOff, x * 3 + 1);
      b = readSample(scan, rowOff, x * 3 + 2);
      if (trnsRgb) {
        const sr = bitDepth === 16 ? (trnsRgb[0] >> 8) : trnsRgb[0];
        const sg = bitDepth === 16 ? (trnsRgb[1] >> 8) : trnsRgb[1];
        const sb = bitDepth === 16 ? (trnsRgb[2] >> 8) : trnsRgb[2];
        if (r === sr && g === sg && b === sb) a = 0;
      }
    } else if (colorType === 3) {
      const idx = readSample(scan, rowOff, x);
      if (palette && idx * 3 + 2 < palette.length) {
        r = palette[idx * 3];
        g = palette[idx * 3 + 1];
        b = palette[idx * 3 + 2];
      }
      if (trns && idx < trns.length) a = trns[idx];
    } else if (colorType === 4) {
      const v = readSample(scan, rowOff, x * 2);
      a = readSample(scan, rowOff, x * 2 + 1);
      r = g = b = v;
    } else if (colorType === 6) {
      r = readSample(scan, rowOff, x * 4);
      g = readSample(scan, rowOff, x * 4 + 1);
      b = readSample(scan, rowOff, x * 4 + 2);
      a = readSample(scan, rowOff, x * 4 + 3);
    }

    const outIdx = (dstY * width + dstX) * 3;
    if (a === 255) {
      rgb[outIdx] = r;
      rgb[outIdx + 1] = g;
      rgb[outIdx + 2] = b;
    } else if (a === 0) {
      rgb[outIdx] = 255;
      rgb[outIdx + 1] = 255;
      rgb[outIdx + 2] = 255;
    } else {
      const inv = 255 - a;
      rgb[outIdx] = ((r * a + 255 * inv + 127) / 255) | 0;
      rgb[outIdx + 1] = ((g * a + 255 * inv + 127) / 255) | 0;
      rgb[outIdx + 2] = ((b * a + 255 * inv + 127) / 255) | 0;
    }
  }

  if (interlace === 0) {
    const stride = Math.ceil((width * channels * bitDepth) / 8);
    const { data } = unfilterScanlines(inflated, 0, width, height, bpp, stride);
    for (let y = 0; y < height; y++) {
      const rowOff = y * stride;
      for (let x = 0; x < width; x++) {
        writePixel(x, y, data, rowOff, x);
      }
    }
  } else if (interlace === 1) {
    const xStart = [0, 4, 0, 2, 0, 1, 0];
    const yStart = [0, 0, 4, 0, 2, 0, 1];
    const xStep = [8, 8, 4, 4, 2, 2, 1];
    const yStep = [8, 8, 8, 4, 4, 2, 2];
    let srcOff = 0;
    for (let pass = 0; pass < 7; pass++) {
      const pw = Math.ceil((width - xStart[pass]) / xStep[pass]);
      const ph = Math.ceil((height - yStart[pass]) / yStep[pass]);
      if (pw <= 0 || ph <= 0) continue;
      const stride = Math.ceil((pw * channels * bitDepth) / 8);
      const { data, nextOffset } = unfilterScanlines(inflated, srcOff, pw, ph, bpp, stride);
      srcOff = nextOffset;
      for (let py = 0; py < ph; py++) {
        const rowOff = py * stride;
        const dstY = yStart[pass] + py * yStep[pass];
        for (let px = 0; px < pw; px++) {
          const dstX = xStart[pass] + px * xStep[pass];
          writePixel(dstX, dstY, data, rowOff, px);
        }
      }
    }
  } else {
    throw new Error(`Unsupported PNG interlace method ${interlace}`);
  }

  return { width, height, rgb };
}

/* ============================================================================
 * 3. Shared DCT Tables + Pure-JS JPEG Decoder (SOF0 Baseline, SOF1 Extended,
 *    SOF2 Progressive, 1/3/4 components, YCbCr/RGB/CMYK/YCCK, DRI, EXIF)
 * ============================================================================ */

const ZIGZAG = new Uint8Array([
  0, 1, 8, 16, 9, 2, 3, 10,
  17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63
]);

// Precomputed exact 1D 8-point DCT basis matrix C[u * 8 + x] = alpha(u) * cos((2x + 1) * u * PI / 16)
const DCT_COS = new Float64Array(64);
for (let u = 0; u < 8; u++) {
  const alpha = u === 0 ? Math.SQRT1_2 * 0.5 : 0.5;
  for (let x = 0; x < 8; x++) {
    DCT_COS[u * 8 + x] = alpha * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  }
}

const IDCT_TMP = new Float64Array(64);

function idct8x8(zz, qTable, outPixels) {
  // Dequantize + de-zigzag into 8x8 matrix (in IDCT_TMP temporarily? No, use local spatial coeff buffer)
  // Compute 1D IDCT along rows into IDCT_TMP, then along columns into outPixels
  const c = DCT_COS;
  // Unzigzag & dequantize into 64 floats
  const block = new Float64Array(64);
  for (let k = 0; k < 64; k++) {
    const v = zz[k];
    if (v !== 0) block[ZIGZAG[k]] = v * qTable[k];
  }

  // Row-wise 1D IDCT: IDCT_TMP[r*8 + x] = sum_u block[r*8 + u] * C[u*8 + x]
  for (let r = 0; r < 8; r++) {
    const ro = r * 8;
    const b0 = block[ro], b1 = block[ro + 1], b2 = block[ro + 2], b3 = block[ro + 3];
    const b4 = block[ro + 4], b5 = block[ro + 5], b6 = block[ro + 6], b7 = block[ro + 7];
    if (b1 === 0 && b2 === 0 && b3 === 0 && b4 === 0 && b5 === 0 && b6 === 0 && b7 === 0) {
      const dc = b0 * c[0];
      IDCT_TMP[ro] = dc; IDCT_TMP[ro + 1] = dc; IDCT_TMP[ro + 2] = dc; IDCT_TMP[ro + 3] = dc;
      IDCT_TMP[ro + 4] = dc; IDCT_TMP[ro + 5] = dc; IDCT_TMP[ro + 6] = dc; IDCT_TMP[ro + 7] = dc;
    } else {
      for (let x = 0; x < 8; x++) {
        IDCT_TMP[ro + x] =
          b0 * c[x] + b1 * c[8 + x] + b2 * c[16 + x] + b3 * c[24 + x] +
          b4 * c[32 + x] + b5 * c[40 + x] + b6 * c[48 + x] + b7 * c[56 + x];
      }
    }
  }

  // Column-wise 1D IDCT + level shift (+128) and clamp [0..255]
  for (let x = 0; x < 8; x++) {
    const t0 = IDCT_TMP[x], t1 = IDCT_TMP[8 + x], t2 = IDCT_TMP[16 + x], t3 = IDCT_TMP[24 + x];
    const t4 = IDCT_TMP[32 + x], t5 = IDCT_TMP[40 + x], t6 = IDCT_TMP[48 + x], t7 = IDCT_TMP[56 + x];
    for (let y = 0; y < 8; y++) {
      const val =
        t0 * c[y] + t1 * c[8 + y] + t2 * c[16 + y] + t3 * c[24 + y] +
        t4 * c[32 + y] + t5 * c[40 + y] + t6 * c[48 + y] + t7 * c[56 + y] + 128;
      outPixels[y * 8 + x] = val <= 0 ? 0 : (val >= 255 ? 255 : (val + 0.5) | 0);
    }
  }
}

function buildHuffmanTable(codeLengths, values) {
  const maxCode = new Int32Array(17);
  const minCode = new Int32Array(17);
  const valPtr = new Int32Array(17);
  // Fast 8-bit lookup table for short codes
  const fastSym = new Int16Array(256).fill(-1);
  const fastLen = new Uint8Array(256);

  let code = 0;
  let k = 0;
  for (let bits = 1; bits <= 16; bits++) {
    const cnt = codeLengths[bits - 1];
    if (cnt === 0) {
      maxCode[bits] = -1;
    } else {
      valPtr[bits] = k;
      minCode[bits] = code;
      for (let i = 0; i < cnt; i++) {
        if (bits <= 8) {
          const shift = 8 - bits;
          const base = code << shift;
          const fill = 1 << shift;
          const sym = values[k];
          for (let f = 0; f < fill; f++) {
            fastSym[base + f] = sym;
            fastLen[base + f] = bits;
          }
        }
        code++;
        k++;
      }
      maxCode[bits] = code - 1;
    }
    code <<= 1;
  }
  return { maxCode, minCode, valPtr, values, fastSym, fastLen };
}

function applyExifOrientation(rgb, width, height, orientation) {
  if (!orientation || orientation === 1) return { rgb, width, height };
  const swapped = orientation >= 5 && orientation <= 8;
  const outW = swapped ? height : width;
  const outH = swapped ? width : height;
  const out = new Uint8Array(outW * outH * 3);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let dx = x;
      let dy = y;
      switch (orientation) {
        case 2: dx = width - 1 - x; dy = y; break;
        case 3: dx = width - 1 - x; dy = height - 1 - y; break;
        case 4: dx = x; dy = height - 1 - y; break;
        case 5: dx = y; dy = x; break;
        case 6: dx = height - 1 - y; dy = x; break;
        case 7: dx = height - 1 - y; dy = width - 1 - x; break;
        case 8: dx = y; dy = width - 1 - x; break;
      }
      const s = (y * width + x) * 3;
      const d = (dy * outW + dx) * 3;
      out[d] = rgb[s];
      out[d + 1] = rgb[s + 1];
      out[d + 2] = rgb[s + 2];
    }
  }
  return { rgb: out, width: outW, height: outH };
}

function decodeJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new Error('Invalid JPEG SOI marker');
  }

  let pos = 2;
  let width = 0;
  let height = 0;
  let progressive = false;
  let restartInterval = 0;
  let orientation = 1;
  let adobeTransform = -1;

  const qTables = new Array(4);
  const dcTables = new Array(4);
  const acTables = new Array(4);
  let components = [];
  let maxH = 1;
  let maxV = 1;
  let mcusPerLine = 0;
  let mcusPerColumn = 0;

  while (pos < buf.length) {
    if (buf[pos] !== 0xff) { pos++; continue; }
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) break;
    const marker = buf[pos++];
    if (marker === 0xd9) break; // EOI
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;

    if (pos + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(pos);
    const segStart = pos + 2;
    const segEnd = pos + segLen;
    if (segLen < 2 || segEnd > buf.length) break;

    if (marker === 0xe1 && orientation === 1) {
      orientation = readExifOrientation(buf, segStart, segEnd);
    } else if (marker === 0xee && segLen >= 14) {
      if (buf.subarray(segStart, segStart + 5).toString('ascii') === 'Adobe') {
        adobeTransform = buf[segStart + 11];
      }
    } else if (marker === 0xdb) {
      // DQT
      let p = segStart;
      while (p < segEnd) {
        const pqTq = buf[p++];
        const pq = pqTq >> 4;
        const tq = pqTq & 0x0f;
        const tbl = new Int32Array(64);
        if (pq === 0) {
          for (let i = 0; i < 64; i++) tbl[i] = buf[p++];
        } else {
          for (let i = 0; i < 64; i++) { tbl[i] = buf.readUInt16BE(p); p += 2; }
        }
        qTables[tq] = tbl;
      }
    } else if (marker === 0xc4) {
      // DHT
      let p = segStart;
      while (p < segEnd) {
        const tcTh = buf[p++];
        const tc = tcTh >> 4;
        const th = tcTh & 0x0f;
        const lens = buf.subarray(p, p + 16);
        p += 16;
        let total = 0;
        for (let i = 0; i < 16; i++) total += lens[i];
        const vals = buf.subarray(p, p + total);
        p += total;
        const tbl = buildHuffmanTable(lens, vals);
        if (tc === 0) dcTables[th] = tbl;
        else acTables[th] = tbl;
      }
    } else if (marker === 0xdd) {
      restartInterval = buf.readUInt16BE(segStart);
    } else if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      // SOF0 / SOF1 / SOF2
      progressive = marker === 0xc2;
      const precision = buf[segStart];
      if (precision !== 8) throw new Error(`Unsupported JPEG precision ${precision}`);
      height = buf.readUInt16BE(segStart + 1);
      width = buf.readUInt16BE(segStart + 3);
      if (!width || !height || width * height > 64 * 1024 * 1024) {
        throw new Error('Invalid JPEG dimensions');
      }
      const numComps = buf[segStart + 5];
      components = [];
      maxH = 1;
      maxV = 1;
      let p = segStart + 6;
      for (let i = 0; i < numComps; i++) {
        const id = buf[p++];
        const hv = buf[p++];
        const h = hv >> 4;
        const v = hv & 0x0f;
        const qId = buf[p++];
        if (h > maxH) maxH = h;
        if (v > maxV) maxV = v;
        components.push({ id, h, v, qId, pred: 0 });
      }
      mcusPerLine = Math.ceil(width / (8 * maxH));
      mcusPerColumn = Math.ceil(height / (8 * maxV));
      for (const comp of components) {
        comp.blocksPerLine = Math.ceil((Math.ceil(width / 8) * comp.h) / maxH);
        comp.blocksPerColumn = Math.ceil((Math.ceil(height / 8) * comp.v) / maxV);
        comp.blocksPerLinePadded = mcusPerLine * comp.h;
        comp.blocksPerColumnPadded = mcusPerColumn * comp.v;
        // Allocate coefficient buffer for every 8x8 block (needed for progressive & uniform baseline)
        comp.coeffs = new Int16Array(comp.blocksPerLinePadded * comp.blocksPerColumnPadded * 64);
      }
    } else if (marker === 0xda) {
      // SOS
      const scanCompsCount = buf[segStart];
      const scanComps = [];
      let p = segStart + 1;
      for (let i = 0; i < scanCompsCount; i++) {
        const cs = buf[p++];
        const tdTa = buf[p++];
        const comp = components.find((c) => c.id === cs);
        if (!comp) throw new Error(`Unknown JPEG scan component ${cs}`);
        comp.dcTable = dcTables[tdTa >> 4];
        comp.acTable = acTables[tdTa & 0x0f];
        scanComps.push(comp);
      }
      const spectralStart = buf[p++];
      const spectralEnd = buf[p++];
      const ahAl = buf[p++];
      const successivePrev = ahAl >> 4;
      const successive = ahAl & 0x0f;

      // Entropy-coded data starts right after SOS header
      pos = segEnd;
      let bitsData = 0;
      let bitsCount = 0;
      let eobrun = 0;

      const fillBits = () => {
        while (bitsCount <= 16) {
          if (pos >= buf.length) {
            bitsData = (bitsData << 8) | 0;
            bitsCount += 8;
            continue;
          }
          const b = buf[pos++];
          if (b === 0xff) {
            if (pos < buf.length && buf[pos] === 0x00) {
              pos++; // stuffed 0xFF byte
            } else {
              // Hit a marker: step back so main loop/RST logic sees it, pad zero bits
              pos--;
              bitsData = (bitsData << 8) | 0;
              bitsCount += 8;
              continue;
            }
          }
          bitsData = (bitsData << 8) | b;
          bitsCount += 8;
        }
      };

      const readBit = () => {
        if (bitsCount === 0) fillBits();
        bitsCount--;
        return (bitsData >> bitsCount) & 1;
      };

      const receive = (len) => {
        if (len === 0) return 0;
        while (bitsCount < len) fillBits();
        bitsCount -= len;
        return (bitsData >> bitsCount) & ((1 << len) - 1);
      };

      const receiveAndExtend = (len) => {
        if (len === 0) return 0;
        const v = receive(len);
        return v >= (1 << (len - 1)) ? v : v - ((1 << len) - 1);
      };

      const decodeHuff = (tbl) => {
        if (!tbl) throw new Error('Missing JPEG Huffman table');
        if (bitsCount < 8) fillBits();
        const peek8 = (bitsData >> (bitsCount - 8)) & 0xff;
        const fl = tbl.fastLen[peek8];
        if (fl > 0) {
          bitsCount -= fl;
          return tbl.fastSym[peek8];
        }
        let code = 0;
        for (let len = 1; len <= 16; len++) {
          code = (code << 1) | readBit();
          if (code <= tbl.maxCode[len]) {
            return tbl.values[tbl.valPtr[len] + (code - tbl.minCode[len])];
          }
        }
        throw new Error('Invalid JPEG Huffman code');
      };

      const decodeBaselineBlock = (comp, coeffOffset) => {
        const t = decodeHuff(comp.dcTable);
        const diff = receiveAndExtend(t);
        comp.pred += diff;
        comp.coeffs[coeffOffset] = comp.pred;
        let k = 1;
        while (k < 64) {
          const rs = decodeHuff(comp.acTable);
          const s = rs & 0x0f;
          const r = rs >> 4;
          if (s === 0) {
            if (r === 15) k += 16;
            else break; // EOB
          } else {
            k += r;
            if (k >= 64) break;
            comp.coeffs[coeffOffset + k] = receiveAndExtend(s);
            k++;
          }
        }
      };

      const decodeDCFirst = (comp, coeffOffset) => {
        const t = decodeHuff(comp.dcTable);
        const diff = t ? (receiveAndExtend(t) << successive) : 0;
        comp.pred += diff;
        comp.coeffs[coeffOffset] = comp.pred;
      };

      const decodeDCSuccessive = (comp, coeffOffset) => {
        comp.coeffs[coeffOffset] |= (readBit() << successive);
      };

      const decodeACFirst = (comp, coeffOffset) => {
        if (eobrun > 0) { eobrun--; return; }
        let k = spectralStart;
        while (k <= spectralEnd) {
          const rs = decodeHuff(comp.acTable);
          const s = rs & 0x0f;
          const r = rs >> 4;
          if (s === 0) {
            if (r < 15) {
              eobrun = (1 << r) + receive(r) - 1;
              break;
            }
            k += 16;
          } else {
            k += r;
            if (k > spectralEnd) break;
            comp.coeffs[coeffOffset + k] = receiveAndExtend(s) * (1 << successive);
            k++;
          }
        }
      };

      const decodeACSuccessive = (comp, coeffOffset) => {
        const p1 = 1 << successive;
        const m1 = -p1;
        let k = spectralStart;
        if (eobrun === 0) {
          while (k <= spectralEnd) {
            const rs = decodeHuff(comp.acTable);
            let s = rs & 0x0f;
            let r = rs >> 4;
            let newVal = 0;
            if (s === 0) {
              if (r !== 15) {
                eobrun = (1 << r) + receive(r);
                break;
              }
            } else {
              if (s !== 1) throw new Error('Invalid progressive AC refinement size');
              newVal = readBit() ? p1 : m1;
            }
            // Refine existing non-zero coefficients while skipping r zero coefficients
            while (k <= spectralEnd) {
              const cur = comp.coeffs[coeffOffset + k];
              if (cur !== 0) {
                if (readBit()) {
                  if ((cur & p1) === 0) {
                    comp.coeffs[coeffOffset + k] = cur > 0 ? (cur + p1) : (cur + m1);
                  }
                }
              } else {
                if (r === 0) break;
                r--;
              }
              k++;
            }
            if (s !== 0 && k <= spectralEnd) {
              comp.coeffs[coeffOffset + k] = newVal;
            }
            k++;
          }
        }
        if (eobrun > 0) {
          while (k <= spectralEnd) {
            const cur = comp.coeffs[coeffOffset + k];
            if (cur !== 0 && readBit()) {
              if ((cur & p1) === 0) {
                comp.coeffs[coeffOffset + k] = cur > 0 ? (cur + p1) : (cur + m1);
              }
            }
            k++;
          }
          eobrun--;
        }
      };

      const decodeFn = !progressive
        ? decodeBaselineBlock
        : (spectralStart === 0
          ? (successivePrev === 0 ? decodeDCFirst : decodeDCSuccessive)
          : (successivePrev === 0 ? decodeACFirst : decodeACSuccessive));

      for (const c of scanComps) c.pred = 0;

      const handleRestart = () => {
        bitsData = 0;
        bitsCount = 0;
        eobrun = 0;
        for (const c of scanComps) c.pred = 0;
        // Advance past RSTm marker (0xFF 0xD0..0xD7)
        while (pos < buf.length && buf[pos] !== 0xff) pos++;
        while (pos < buf.length && buf[pos] === 0xff) pos++;
        if (pos < buf.length && buf[pos] >= 0xd0 && buf[pos] <= 0xd7) {
          pos++;
        } else if (pos > 0) {
          pos--;
        }
      };

      if (scanComps.length === 1) {
        const comp = scanComps[0];
        let mcuTodo = restartInterval;
        const totalBlocks = comp.blocksPerLine * comp.blocksPerColumn;
        let done = 0;
        for (let by = 0; by < comp.blocksPerColumn; by++) {
          for (let bx = 0; bx < comp.blocksPerLine; bx++) {
            const idx = (by * comp.blocksPerLinePadded + bx) * 64;
            decodeFn(comp, idx);
            done++;
            if (restartInterval > 0 && --mcuTodo === 0 && done < totalBlocks) {
              handleRestart();
              mcuTodo = restartInterval;
            }
          }
        }
      } else {
        let mcuTodo = restartInterval;
        const totalMcus = mcusPerLine * mcusPerColumn;
        let done = 0;
        for (let my = 0; my < mcusPerColumn; my++) {
          for (let mx = 0; mx < mcusPerLine; mx++) {
            for (const comp of scanComps) {
              for (let j = 0; j < comp.v; j++) {
                const by = my * comp.v + j;
                for (let i = 0; i < comp.h; i++) {
                  const bx = mx * comp.h + i;
                  const idx = (by * comp.blocksPerLinePadded + bx) * 64;
                  decodeFn(comp, idx);
                }
              }
            }
            done++;
            if (restartInterval > 0 && --mcuTodo === 0 && done < totalMcus) {
              handleRestart();
              mcuTodo = restartInterval;
            }
          }
        }
      }

      // Skip any remaining entropy bytes up to next marker
      while (pos < buf.length) {
        if (buf[pos] === 0xff) {
          if (pos + 1 < buf.length && buf[pos + 1] === 0x00) {
            pos += 2;
            continue;
          }
          break;
        }
        pos++;
      }
      continue;
    }

    pos = segEnd;
  }

  if (!width || !height || !components.length) {
    throw new Error('JPEG missing SOF frame data');
  }

  // Run IDCT for every component into a dense per-component plane
  for (const comp of components) {
    const qTable = qTables[comp.qId];
    if (!qTable) throw new Error(`Missing JPEG quantization table ${comp.qId}`);
    const planeW = comp.blocksPerLinePadded * 8;
    const planeH = comp.blocksPerColumnPadded * 8;
    const plane = new Uint8Array(planeW * planeH);
    const blockPx = new Uint8Array(64);
    for (let by = 0; by < comp.blocksPerColumnPadded; by++) {
      for (let bx = 0; bx < comp.blocksPerLinePadded; bx++) {
        const cOff = (by * comp.blocksPerLinePadded + bx) * 64;
        idct8x8(comp.coeffs.subarray(cOff, cOff + 64), qTable, blockPx);
        const baseY = by * 8;
        const baseX = bx * 8;
        for (let r = 0; r < 8; r++) {
          plane.set(blockPx.subarray(r * 8, r * 8 + 8), (baseY + r) * planeW + baseX);
        }
      }
    }
    comp.plane = plane;
    comp.planeW = planeW;
    comp.scaleX = comp.h / maxH;
    comp.scaleY = comp.v / maxV;
    comp.coeffs = null; // free memory early
  }

  const rgb = new Uint8Array(width * height * 3);
  const nComp = components.length;

  if (nComp === 1) {
    const c0 = components[0];
    for (let y = 0; y < height; y++) {
      const sy = (y * c0.scaleY) | 0;
      const rowOff = sy * c0.planeW;
      for (let x = 0; x < width; x++) {
        const v = c0.plane[rowOff + ((x * c0.scaleX) | 0)];
        const d = (y * width + x) * 3;
        rgb[d] = v; rgb[d + 1] = v; rgb[d + 2] = v;
      }
    }
  } else if (nComp === 3) {
    const c0 = components[0], c1 = components[1], c2 = components[2];
    const isRgb = adobeTransform === 0 || (c0.id === 82 && c1.id === 71 && c2.id === 66);
    for (let y = 0; y < height; y++) {
      const r0 = ((y * c0.scaleY) | 0) * c0.planeW;
      const r1 = ((y * c1.scaleY) | 0) * c1.planeW;
      const r2 = ((y * c2.scaleY) | 0) * c2.planeW;
      for (let x = 0; x < width; x++) {
        const v0 = c0.plane[r0 + ((x * c0.scaleX) | 0)];
        const v1 = c1.plane[r1 + ((x * c1.scaleX) | 0)];
        const v2 = c2.plane[r2 + ((x * c2.scaleX) | 0)];
        const d = (y * width + x) * 3;
        if (isRgb) {
          rgb[d] = v0; rgb[d + 1] = v1; rgb[d + 2] = v2;
        } else {
          const cb = v1 - 128;
          const cr = v2 - 128;
          rgb[d] = clampByte(v0 + 1.402 * cr);
          rgb[d + 1] = clampByte(v0 - 0.344136 * cb - 0.714136 * cr);
          rgb[d + 2] = clampByte(v0 + 1.772 * cb);
        }
      }
    }
  } else if (nComp === 4) {
    const c0 = components[0], c1 = components[1], c2 = components[2], c3 = components[3];
    const isYcck = adobeTransform === 2;
    for (let y = 0; y < height; y++) {
      const r0 = ((y * c0.scaleY) | 0) * c0.planeW;
      const r1 = ((y * c1.scaleY) | 0) * c1.planeW;
      const r2 = ((y * c2.scaleY) | 0) * c2.planeW;
      const r3 = ((y * c3.scaleY) | 0) * c3.planeW;
      for (let x = 0; x < width; x++) {
        let C = c0.plane[r0 + ((x * c0.scaleX) | 0)];
        let M = c1.plane[r1 + ((x * c1.scaleX) | 0)];
        let Y = c2.plane[r2 + ((x * c2.scaleX) | 0)];
        const K = c3.plane[r3 + ((x * c3.scaleX) | 0)];
        if (isYcck) {
          const cb = M - 128;
          const cr = Y - 128;
          const yv = C;
          C = 255 - clampByte(yv + 1.402 * cr);
          M = 255 - clampByte(yv - 0.344136 * cb - 0.714136 * cr);
          Y = 255 - clampByte(yv + 1.772 * cb);
        }
        const d = (y * width + x) * 3;
        // Adobe CMYK/YCCK stores inverted ink (255 = no ink)
        rgb[d] = ((C * K) / 255) | 0;
        rgb[d + 1] = ((M * K) / 255) | 0;
        rgb[d + 2] = ((Y * K) / 255) | 0;
      }
    }
  } else {
    throw new Error(`Unsupported JPEG component count ${nComp}`);
  }

  return applyExifOrientation(rgb, width, height, orientation);
}

/* ============================================================================
 * 4. Separable Area-Averaging / Bilinear RGB Resizer (alias-free downscaling)
 * ============================================================================ */

function resizeRgb(src, srcW, srcH, dstW, dstH) {
  if (srcW === dstW && srcH === dstH) return src;
  const tmp = new Float32Array(dstW * srcH * 3);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  // Horizontal pass
  if (scaleX >= 1) {
    for (let dx = 0; dx < dstW; dx++) {
      const x0 = dx * scaleX;
      const x1 = Math.min(srcW, (dx + 1) * scaleX);
      const ix0 = Math.floor(x0);
      const ix1 = Math.min(srcW - 1, Math.ceil(x1) - 1);
      for (let y = 0; y < srcH; y++) {
        let r = 0, g = 0, b = 0, wSum = 0;
        const row = y * srcW * 3;
        for (let ix = ix0; ix <= ix1; ix++) {
          const w = Math.min(ix + 1, x1) - Math.max(ix, x0);
          if (w <= 0) continue;
          const p = row + ix * 3;
          r += src[p] * w;
          g += src[p + 1] * w;
          b += src[p + 2] * w;
          wSum += w;
        }
        const t = (y * dstW + dx) * 3;
        const inv = wSum > 0 ? 1 / wSum : 1;
        tmp[t] = r * inv;
        tmp[t + 1] = g * inv;
        tmp[t + 2] = b * inv;
      }
    }
  } else {
    for (let dx = 0; dx < dstW; dx++) {
      const sx = (dx + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = Math.max(0, sx - x0);
      const w0 = 1 - fx;
      for (let y = 0; y < srcH; y++) {
        const p0 = (y * srcW + x0) * 3;
        const p1 = (y * srcW + x1) * 3;
        const t = (y * dstW + dx) * 3;
        tmp[t] = src[p0] * w0 + src[p1] * fx;
        tmp[t + 1] = src[p0 + 1] * w0 + src[p1 + 1] * fx;
        tmp[t + 2] = src[p0 + 2] * w0 + src[p1 + 2] * fx;
      }
    }
  }

  // Vertical pass
  const dst = new Uint8Array(dstW * dstH * 3);
  if (scaleY >= 1) {
    for (let dy = 0; dy < dstH; dy++) {
      const y0 = dy * scaleY;
      const y1 = Math.min(srcH, (dy + 1) * scaleY);
      const iy0 = Math.floor(y0);
      const iy1 = Math.min(srcH - 1, Math.ceil(y1) - 1);
      for (let dx = 0; dx < dstW; dx++) {
        let r = 0, g = 0, b = 0, wSum = 0;
        for (let iy = iy0; iy <= iy1; iy++) {
          const w = Math.min(iy + 1, y1) - Math.max(iy, y0);
          if (w <= 0) continue;
          const t = (iy * dstW + dx) * 3;
          r += tmp[t] * w;
          g += tmp[t + 1] * w;
          b += tmp[t + 2] * w;
          wSum += w;
        }
        const d = (dy * dstW + dx) * 3;
        const inv = wSum > 0 ? 1 / wSum : 1;
        dst[d] = clampByte(r * inv);
        dst[d + 1] = clampByte(g * inv);
        dst[d + 2] = clampByte(b * inv);
      }
    }
  } else {
    for (let dy = 0; dy < dstH; dy++) {
      const sy = (dy + 0.5) * scaleY - 0.5;
      const y0 = Math.max(0, Math.floor(sy));
      const y1 = Math.min(srcH - 1, y0 + 1);
      const fy = Math.max(0, sy - y0);
      const w0 = 1 - fy;
      for (let dx = 0; dx < dstW; dx++) {
        const t0 = (y0 * dstW + dx) * 3;
        const t1 = (y1 * dstW + dx) * 3;
        const d = (dy * dstW + dx) * 3;
        dst[d] = clampByte(tmp[t0] * w0 + tmp[t1] * fy);
        dst[d + 1] = clampByte(tmp[t0 + 1] * w0 + tmp[t1 + 1] * fy);
        dst[d + 2] = clampByte(tmp[t0 + 2] * w0 + tmp[t1 + 2] * fy);
      }
    }
  }

  return dst;
}

/* ============================================================================
 * 5. Pure-JS Baseline 4:2:0 JPEG Encoder (Standard ITU-T T.81 Annex K tables)
 * ============================================================================ */

const STD_LUMA_Q = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99
];

const STD_CHROMA_Q = [
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99
];

const STD_DC_LUMA_NRCODES = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const STD_DC_LUMA_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const STD_AC_LUMA_NRCODES = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125];
const STD_AC_LUMA_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12,
  0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16,
  0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
  0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79,
  0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
  0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
  0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
  0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa
];

const STD_DC_CHROMA_NRCODES = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const STD_DC_CHROMA_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const STD_AC_CHROMA_NRCODES = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119];
const STD_AC_CHROMA_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21,
  0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
  0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34,
  0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38,
  0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
  0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78,
  0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
  0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
  0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
  0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
  0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa
];

function buildEncodeHuff(nrcodes, vals) {
  const codes = new Int32Array(256);
  const sizes = new Uint8Array(256);
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    const cnt = nrcodes[len - 1];
    for (let i = 0; i < cnt; i++) {
      const sym = vals[k++];
      codes[sym] = code;
      sizes[sym] = len;
      code++;
    }
    code <<= 1;
  }
  return { codes, sizes };
}

const ENC_DC_LUMA = buildEncodeHuff(STD_DC_LUMA_NRCODES, STD_DC_LUMA_VALS);
const ENC_AC_LUMA = buildEncodeHuff(STD_AC_LUMA_NRCODES, STD_AC_LUMA_VALS);
const ENC_DC_CHROMA = buildEncodeHuff(STD_DC_CHROMA_NRCODES, STD_DC_CHROMA_VALS);
const ENC_AC_CHROMA = buildEncodeHuff(STD_AC_CHROMA_NRCODES, STD_AC_CHROMA_VALS);

function buildScaledQuant(baseTbl, quality) {
  const q = Math.max(1, Math.min(100, Math.round(quality || 82)));
  const scale = q < 50 ? Math.floor(5000 / q) : (200 - q * 2);
  const zzQuant = new Uint8Array(64);
  for (let k = 0; k < 64; k++) {
    const val = Math.floor((baseTbl[ZIGZAG[k]] * scale + 50) / 100);
    zzQuant[k] = Math.max(1, Math.min(255, val));
  }
  return zzQuant;
}

const FDCT_TMP = new Float64Array(64);
const FDCT_OUT = new Float64Array(64);

function fdctAndQuantize(block, zzQuant, outZZ) {
  const c = DCT_COS;
  // Row-wise 1D FDCT: FDCT_TMP[r*8 + u] = sum_x block[r*8 + x] * C[u*8 + x]
  for (let r = 0; r < 8; r++) {
    const ro = r * 8;
    const x0 = block[ro], x1 = block[ro + 1], x2 = block[ro + 2], x3 = block[ro + 3];
    const x4 = block[ro + 4], x5 = block[ro + 5], x6 = block[ro + 6], x7 = block[ro + 7];
    for (let u = 0; u < 8; u++) {
      const uo = u * 8;
      FDCT_TMP[ro + u] =
        x0 * c[uo] + x1 * c[uo + 1] + x2 * c[uo + 2] + x3 * c[uo + 3] +
        x4 * c[uo + 4] + x5 * c[uo + 5] + x6 * c[uo + 6] + x7 * c[uo + 7];
    }
  }
  // Column-wise 1D FDCT: FDCT_OUT[v*8 + u] = sum_y FDCT_TMP[y*8 + u] * C[v*8 + y]
  for (let u = 0; u < 8; u++) {
    const t0 = FDCT_TMP[u], t1 = FDCT_TMP[8 + u], t2 = FDCT_TMP[16 + u], t3 = FDCT_TMP[24 + u];
    const t4 = FDCT_TMP[32 + u], t5 = FDCT_TMP[40 + u], t6 = FDCT_TMP[48 + u], t7 = FDCT_TMP[56 + u];
    for (let v = 0; v < 8; v++) {
      const vo = v * 8;
      FDCT_OUT[vo + u] =
        t0 * c[vo] + t1 * c[vo + 1] + t2 * c[vo + 2] + t3 * c[vo + 3] +
        t4 * c[vo + 4] + t5 * c[vo + 5] + t6 * c[vo + 6] + t7 * c[vo + 7];
    }
  }
  for (let k = 0; k < 64; k++) {
    outZZ[k] = Math.round(FDCT_OUT[ZIGZAG[k]] / zzQuant[k]);
  }
}

function encodeJpeg(rgb, width, height, quality = 82) {
  const qY = buildScaledQuant(STD_LUMA_Q, quality);
  const qC = buildScaledQuant(STD_CHROMA_Q, quality);

  // Growable byte buffer writer
  let cap = Math.max(16384, Math.floor((width * height) / 2));
  let out = Buffer.allocUnsafe(cap);
  let len = 0;
  const ensure = (need) => {
    if (len + need <= cap) return;
    while (cap < len + need) cap *= 2;
    const next = Buffer.allocUnsafe(cap);
    out.copy(next, 0, 0, len);
    out = next;
  };
  const putByte = (b) => { ensure(2); out[len++] = b & 0xff; };
  const putU16 = (v) => { ensure(2); out[len++] = (v >> 8) & 0xff; out[len++] = v & 0xff; };
  const putBytes = (arr) => {
    ensure(arr.length);
    for (let i = 0; i < arr.length; i++) out[len++] = arr[i];
  };

  // SOI
  putByte(0xff); putByte(0xd8);

  // APP0 (JFIF 1.01)
  putBytes([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);

  // DQT (Luma id=0, Chroma id=1)
  putByte(0xff); putByte(0xdb); putU16(2 + 1 + 64 + 1 + 64);
  putByte(0x00); putBytes(qY);
  putByte(0x01); putBytes(qC);

  // SOF0 (Baseline 4:2:0)
  putByte(0xff); putByte(0xc0); putU16(8 + 3 * 3);
  putByte(8); // precision
  putU16(height);
  putU16(width);
  putByte(3); // components
  putBytes([1, 0x22, 0]); // Y: 2x2, q0
  putBytes([2, 0x11, 1]); // Cb: 1x1, q1
  putBytes([3, 0x11, 1]); // Cr: 1x1, q1

  // DHT helper
  const writeDHT = (id, nrcodes, vals) => {
    putByte(0xff); putByte(0xc4); putU16(2 + 1 + 16 + vals.length);
    putByte(id);
    putBytes(nrcodes);
    putBytes(vals);
  };
  writeDHT(0x00, STD_DC_LUMA_NRCODES, STD_DC_LUMA_VALS);
  writeDHT(0x10, STD_AC_LUMA_NRCODES, STD_AC_LUMA_VALS);
  writeDHT(0x01, STD_DC_CHROMA_NRCODES, STD_DC_CHROMA_VALS);
  writeDHT(0x11, STD_AC_CHROMA_NRCODES, STD_AC_CHROMA_VALS);

  // SOS
  putByte(0xff); putByte(0xda); putU16(6 + 3 * 2);
  putByte(3);
  putBytes([1, 0x00, 2, 0x11, 3, 0x11]);
  putBytes([0x00, 0x3f, 0x00]);

  // Bitstream writer with 0xFF stuffing
  let bitBuf = 0;
  let bitCnt = 0;
  const putBits = (val, nBits) => {
    bitBuf = (bitBuf << nBits) | (val & ((1 << nBits) - 1));
    bitCnt += nBits;
    while (bitCnt >= 8) {
      bitCnt -= 8;
      const b = (bitBuf >> bitCnt) & 0xff;
      ensure(2);
      out[len++] = b;
      if (b === 0xff) out[len++] = 0x00;
    }
  };
  const flushBits = () => {
    if (bitCnt > 0) {
      putBits((1 << (8 - bitCnt)) - 1, 8 - bitCnt);
    }
  };

  const bitSizeOf = (v) => {
    let a = v < 0 ? -v : v;
    let n = 0;
    while (a > 0) { a >>= 1; n++; }
    return n;
  };

  const encodeBlock = (zz, dcPred, dcHuff, acHuff) => {
    const diff = zz[0] - dcPred;
    const dcS = bitSizeOf(diff);
    putBits(dcHuff.codes[dcS], dcHuff.sizes[dcS]);
    if (dcS > 0) {
      putBits(diff < 0 ? (diff + (1 << dcS) - 1) : diff, dcS);
    }

    let lastNz = 63;
    while (lastNz > 0 && zz[lastNz] === 0) lastNz--;
    if (lastNz === 0) {
      putBits(acHuff.codes[0x00], acHuff.sizes[0x00]); // EOB
      return zz[0];
    }

    let zeros = 0;
    for (let k = 1; k <= lastNz; k++) {
      const v = zz[k];
      if (v === 0) {
        zeros++;
      } else {
        while (zeros >= 16) {
          putBits(acHuff.codes[0xf0], acHuff.sizes[0xf0]); // ZRL
          zeros -= 16;
        }
        const s = bitSizeOf(v);
        const sym = (zeros << 4) | s;
        putBits(acHuff.codes[sym], acHuff.sizes[sym]);
        putBits(v < 0 ? (v + (1 << s) - 1) : v, s);
        zeros = 0;
      }
    }
    if (lastNz < 63) {
      putBits(acHuff.codes[0x00], acHuff.sizes[0x00]); // EOB
    }
    return zz[0];
  };

  const yBlock = new Float64Array(64);
  const cbBlock = new Float64Array(64);
  const crBlock = new Float64Array(64);
  const zz = new Int32Array(64);
  let dcY = 0;
  let dcCb = 0;
  let dcCr = 0;

  const yMcus = Math.ceil(height / 16);
  const xMcus = Math.ceil(width / 16);

  for (let my = 0; my < yMcus; my++) {
    const baseY = my * 16;
    for (let mx = 0; mx < xMcus; mx++) {
      const baseX = mx * 16;

      // Four 8x8 Y blocks (TL, TR, BL, BR)
      for (let subY = 0; subY < 2; subY++) {
        for (let subX = 0; subX < 2; subX++) {
          const sy0 = baseY + subY * 8;
          const sx0 = baseX + subX * 8;
          for (let r = 0; r < 8; r++) {
            const py = sy0 + r < height ? (sy0 + r) : (height - 1);
            const row = py * width;
            for (let c = 0; c < 8; c++) {
              const px = sx0 + c < width ? (sx0 + c) : (width - 1);
              const idx = (row + px) * 3;
              const R = rgb[idx], G = rgb[idx + 1], B = rgb[idx + 2];
              yBlock[r * 8 + c] = 0.299 * R + 0.587 * G + 0.114 * B - 128;
            }
          }
          fdctAndQuantize(yBlock, qY, zz);
          dcY = encodeBlock(zz, dcY, ENC_DC_LUMA, ENC_AC_LUMA);
        }
      }

      // One 8x8 Cb & one 8x8 Cr block (2x2 box averaged)
      for (let r = 0; r < 8; r++) {
        const py0 = baseY + r * 2 < height ? (baseY + r * 2) : (height - 1);
        const py1 = baseY + r * 2 + 1 < height ? (baseY + r * 2 + 1) : (height - 1);
        const row0 = py0 * width;
        const row1 = py1 * width;
        for (let c = 0; c < 8; c++) {
          const px0 = baseX + c * 2 < width ? (baseX + c * 2) : (width - 1);
          const px1 = baseX + c * 2 + 1 < width ? (baseX + c * 2 + 1) : (width - 1);
          const i00 = (row0 + px0) * 3;
          const i01 = (row0 + px1) * 3;
          const i10 = (row1 + px0) * 3;
          const i11 = (row1 + px1) * 3;
          const R = (rgb[i00] + rgb[i01] + rgb[i10] + rgb[i11]) * 0.25;
          const G = (rgb[i00 + 1] + rgb[i01 + 1] + rgb[i10 + 1] + rgb[i11 + 1]) * 0.25;
          const B = (rgb[i00 + 2] + rgb[i01 + 2] + rgb[i10 + 2] + rgb[i11 + 2]) * 0.25;
          cbBlock[r * 8 + c] = -0.168736 * R - 0.331264 * G + 0.5 * B;
          crBlock[r * 8 + c] = 0.5 * R - 0.418688 * G - 0.081312 * B;
        }
      }
      fdctAndQuantize(cbBlock, qC, zz);
      dcCb = encodeBlock(zz, dcCb, ENC_DC_CHROMA, ENC_AC_CHROMA);
      fdctAndQuantize(crBlock, qC, zz);
      dcCr = encodeBlock(zz, dcCr, ENC_DC_CHROMA, ENC_AC_CHROMA);
    }
  }

  flushBits();
  // EOI
  putByte(0xff); putByte(0xd9);
  return out.subarray(0, len);
}

/* ============================================================================
 * 6. Native Fast-Path Detection (sharp -> ffmpeg -> magick/convert -> PIL)
 * ============================================================================ */

let cachedBackend = null;

function commandExists(cmd, args = ['-version']) {
  try {
    execFileSync(cmd, args, { stdio: 'ignore', timeout: 2500 });
    return true;
  } catch (e) {
    return false;
  }
}

function detectNativeBackend() {
  if (cachedBackend !== null) return cachedBackend;
  try {
    const sharp = require('sharp');
    if (typeof sharp === 'function') {
      cachedBackend = { name: 'sharp', sharp };
      return cachedBackend;
    }
  } catch (e) {}

  if (commandExists('ffmpeg', ['-version'])) {
    cachedBackend = { name: 'ffmpeg' };
    return cachedBackend;
  }
  if (commandExists('magick', ['-version'])) {
    cachedBackend = { name: 'magick', cmd: 'magick' };
    return cachedBackend;
  }
  if (commandExists('convert', ['-version'])) {
    cachedBackend = { name: 'convert', cmd: 'convert' };
    return cachedBackend;
  }
  if (commandExists('python3', ['-c', 'import PIL.Image'])) {
    cachedBackend = { name: 'python-pil' };
    return cachedBackend;
  }
  cachedBackend = { name: 'pure-js' };
  return cachedBackend;
}

function execFileAsync(cmd, args, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(err);
      else resolve({ stdout, stderr });
    });
  });
}

async function compressWithNative(backend, buf, origExt, maxDim, quality) {
  if (backend.name === 'sharp') {
    const out = await backend.sharp(buf)
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    return out;
  }

  const tmpId = `gg_cmp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const inFile = path.join(os.tmpdir(), `${tmpId}.${origExt || 'img'}`);
  const outFile = path.join(os.tmpdir(), `${tmpId}_out.jpg`);
  fs.writeFileSync(inFile, buf);
  try {
    if (backend.name === 'ffmpeg') {
      // Map JPEG quality (1..100) to ffmpeg q:v (2..31)
      const qv = Math.max(2, Math.min(28, Math.round(31 - (quality / 100) * 29)));
      const vf = `scale='min(${maxDim},iw)':'min(${maxDim},ih)':force_original_aspect_ratio=decrease`;
      await execFileAsync('ffmpeg', [
        '-y', '-loglevel', 'error', '-i', inFile,
        '-frames:v', '1', '-vf', vf, '-q:v', String(qv), outFile
      ]);
      return fs.readFileSync(outFile);
    }
    if (backend.name === 'magick' || backend.name === 'convert') {
      await execFileAsync(backend.cmd, [
        `${inFile}[0]`, '-auto-orient', '-background', 'white', '-alpha', 'remove', '-alpha', 'off',
        '-resize', `${maxDim}x${maxDim}>`, '-strip', '-quality', String(quality), outFile
      ]);
      return fs.readFileSync(outFile);
    }
    if (backend.name === 'python-pil') {
      const py = [
        'import sys',
        'from PIL import Image, ImageOps',
        'im = Image.open(sys.argv[1])',
        'im = ImageOps.exif_transpose(im)',
        'if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):',
        '    bg = Image.new("RGB", im.size, (255, 255, 255))',
        '    rgba = im.convert("RGBA")',
        '    bg.paste(rgba, mask=rgba.split()[-1])',
        '    im = bg',
        'elif im.mode != "RGB":',
        '    im = im.convert("RGB")',
        'm = int(sys.argv[3])',
        'im.thumbnail((m, m), Image.Resampling.LANCZOS)',
        'im.save(sys.argv[2], format="JPEG", quality=int(sys.argv[4]), optimize=True)'
      ].join('\n');
      await execFileAsync('python3', ['-c', py, inFile, outFile, String(maxDim), String(quality)]);
      return fs.readFileSync(outFile);
    }
    throw new Error('Unsupported native backend');
  } finally {
    try { fs.unlinkSync(inFile); } catch (e) {}
    try { fs.unlinkSync(outFile); } catch (e) {}
  }
}

/* ============================================================================
 * 7. Main Entry: compressImageForRelay(buf, options)
 * ============================================================================ */

function computeFitDims(w, h, maxDim) {
  if (!w || !h) return { width: 0, height: 0 };
  const longest = Math.max(w, h);
  if (longest <= maxDim) return { width: w, height: h };
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale))
  };
}

async function compressImageForRelay(buf, options = {}) {
  const origBytes = buf.length;
  const maxDimension = Math.max(256, Number(options.maxDimension) || DEFAULT_MAX_DIMENSION);
  const targetMaxBytes = Math.max(64 * 1024, Number(options.targetMaxBytes) || DEFAULT_TARGET_BYTES);
  const hardMaxBytes = Math.max(targetMaxBytes, Number(options.hardMaxBytes) || DEFAULT_HARD_MAX_BYTES);
  const skipBytes = Math.max(0, options.skipBytes != null ? Number(options.skipBytes) : DEFAULT_SKIP_BYTES);
  const hint = options.hint || options.mime || '';
  const forcePureJs = Boolean(options.forcePureJs);

  const info = probeImageInfo(buf, hint);
  const origWidth = info.width;
  const origHeight = info.height;
  const longestOrig = Math.max(origWidth, origHeight);
  const isRelaySafeMime = info.mime === 'image/jpeg' || info.mime === 'image/png';

  // Fast-path skip: already compact, relay-safe format, upright, and within maxDimension
  if (
    !options.force &&
    isRelaySafeMime &&
    info.orientation === 1 &&
    origBytes <= Math.min(skipBytes, targetMaxBytes) &&
    (longestOrig > 0 && longestOrig <= maxDimension)
  ) {
    return {
      buffer: buf,
      mime: info.mime,
      ext: info.ext,
      origBytes,
      bytes: origBytes,
      origWidth,
      origHeight,
      width: origWidth,
      height: origHeight,
      compressed: false,
      skippedReason: 'already_compact',
      compressor: 'none',
      quality: 0
    };
  }

  // Progressive compression ladder: keep resolution sharp first, lower quality, then step down dimensions
  const ladder = [
    { maxDim: maxDimension, quality: 82 },
    { maxDim: maxDimension, quality: 70 },
    { maxDim: maxDimension, quality: 58 },
    { maxDim: Math.min(maxDimension, 768), quality: 68 },
    { maxDim: Math.min(maxDimension, 640), quality: 58 },
    { maxDim: Math.min(maxDimension, 512), quality: 50 }
  ];

  // Try native backend first (if available and not forced to pure-js)
  const backend = forcePureJs ? { name: 'pure-js' } : detectNativeBackend();
  if (backend.name !== 'pure-js') {
    try {
      let best = null;
      for (const step of ladder) {
        const outBuf = await compressWithNative(backend, buf, info.ext, step.maxDim, step.quality);
        if (outBuf && outBuf.length > 64) {
          const outInfo = probeImageInfo(outBuf, 'image/jpeg');
          best = { buf: outBuf, width: outInfo.width, height: outInfo.height, quality: step.quality };
          if (outBuf.length <= targetMaxBytes) break;
        }
      }
      if (best) {
        // Never worsen an already small, in-bounds, relay-safe image
        if (isRelaySafeMime && info.orientation === 1 && longestOrig > 0 && longestOrig <= maxDimension && best.buf.length >= origBytes && origBytes <= hardMaxBytes) {
          return {
            buffer: buf,
            mime: info.mime,
            ext: info.ext,
            origBytes,
            bytes: origBytes,
            origWidth,
            origHeight,
            width: origWidth,
            height: origHeight,
            compressed: false,
            skippedReason: 'not_smaller',
            compressor: backend.name,
            quality: best.quality
          };
        }
        return {
          buffer: best.buf,
          mime: 'image/jpeg',
          ext: 'jpg',
          origBytes,
          bytes: best.buf.length,
          origWidth,
          origHeight,
          width: best.width || origWidth,
          height: best.height || origHeight,
          compressed: true,
          skippedReason: '',
          compressor: backend.name,
          quality: best.quality
        };
      }
    } catch (e) {
      // Fall through seamlessly to built-in pure-js codec
    }
  }

  // Built-in pure-JS codec (JPEG + PNG)
  if (info.mime === 'image/png' || info.mime === 'image/jpeg') {
    try {
      const decoded = info.mime === 'image/png' ? decodePng(buf) : decodeJpeg(buf);
      const srcW = decoded.width;
      const srcH = decoded.height;

      let best = null;
      let lastScaledDim = -1;
      let curRgb = decoded.rgb;
      let curW = srcW;
      let curH = srcH;

      for (const step of ladder) {
        const fit = computeFitDims(srcW, srcH, step.maxDim);
        if (fit.width !== lastScaledDim) {
          curRgb = (fit.width === srcW && fit.height === srcH)
            ? decoded.rgb
            : resizeRgb(decoded.rgb, srcW, srcH, fit.width, fit.height);
          curW = fit.width;
          curH = fit.height;
          lastScaledDim = fit.width;
        }
        const outBuf = encodeJpeg(curRgb, curW, curH, step.quality);
        best = { buf: outBuf, width: curW, height: curH, quality: step.quality };
        if (outBuf.length <= targetMaxBytes) break;
      }

      if (best) {
        if (isRelaySafeMime && info.orientation === 1 && Math.max(srcW, srcH) <= maxDimension && best.buf.length >= origBytes && origBytes <= hardMaxBytes) {
          return {
            buffer: buf,
            mime: info.mime,
            ext: info.ext,
            origBytes,
            bytes: origBytes,
            origWidth: srcW,
            origHeight: srcH,
            width: srcW,
            height: srcH,
            compressed: false,
            skippedReason: 'not_smaller',
            compressor: 'pure-js',
            quality: best.quality
          };
        }
        return {
          buffer: best.buf,
          mime: 'image/jpeg',
          ext: 'jpg',
          origBytes,
          bytes: best.buf.length,
          origWidth: srcW,
          origHeight: srcH,
          width: best.width,
          height: best.height,
          compressed: true,
          skippedReason: '',
          compressor: 'pure-js',
          quality: best.quality
        };
      }
    } catch (e) {
      // Fall through cleanly to returning original if within hard limit
    }
  }

  // Unsupported format without native backend (e.g. WebP/GIF on minimal host): keep original safely
  return {
    buffer: buf,
    mime: info.mime,
    ext: info.ext,
    origBytes,
    bytes: origBytes,
    origWidth,
    origHeight,
    width: origWidth,
    height: origHeight,
    compressed: false,
    skippedReason: 'unsupported_format_passthrough',
    compressor: 'passthrough',
    quality: 0
  };
}

module.exports = {
  DEFAULT_MAX_DIMENSION,
  DEFAULT_TARGET_BYTES,
  DEFAULT_HARD_MAX_BYTES,
  DEFAULT_SKIP_BYTES,
  formatBytes,
  probeImageInfo,
  detectNativeBackend,
  decodePng,
  decodeJpeg,
  resizeRgb,
  encodeJpeg,
  compressImageForRelay
};
