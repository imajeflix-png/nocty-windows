import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SRC_CANDIDATES = [
  path.resolve('src-tauri/icons/icon app.png'),
  path.resolve('src-tauri/app-icon.png'),
];
const OUT_PATH = path.resolve('src-tauri/app-icon.png');

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// CRC32 lookup table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngRgba(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Source file is not a valid PNG');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(
      `Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace})`
    );
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const rgba = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const currRow = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];

    for (let x = 0; x < stride; x++) {
      const filt = raw[rowStart + 1 + x];
      const a = x >= bpp ? currRow[x - bpp] : 0;
      const b = prevRow[x];
      const c = x >= bpp ? prevRow[x - bpp] : 0;
      let val = filt;
      if (filter === 1) val = (filt + a) & 0xff;
      else if (filter === 2) val = (filt + b) & 0xff;
      else if (filter === 3) val = (filt + ((a + b) >>> 1)) & 0xff;
      else if (filter === 4) val = (filt + paethPredictor(a, b, c)) & 0xff;
      currRow[x] = val;
    }

    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      const src = x * bpp;
      rgba[dst] = currRow[src];
      rgba[dst + 1] = currRow[src + 1];
      rgba[dst + 2] = currRow[src + 2];
      rgba[dst + 3] = bpp === 4 ? currRow[src + 3] : 255;
    }

    prevRow.set(currRow);
  }

  return { width, height, rgba };
}

function encodePngRgba(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const outRow = y * (stride + 1);
    raw[outRow] = 0; // filter None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), outRow + 1);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sampleBilinear(srcRgba, srcW, srcH, u, v) {
  const x = Math.max(0, Math.min(srcW - 1, u * (srcW - 1)));
  const y = Math.max(0, Math.min(srcH - 1, v * (srcH - 1)));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(srcW - 1, x0 + 1);
  const y1 = Math.min(srcH - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;

  const out = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const p00 = srcRgba[(y0 * srcW + x0) * 4 + c];
    const p10 = srcRgba[(y0 * srcW + x1) * 4 + c];
    const p01 = srcRgba[(y1 * srcW + x0) * 4 + c];
    const p11 = srcRgba[(y1 * srcW + x1) * 4 + c];
    const top = p00 + (p10 - p00) * fx;
    const bot = p01 + (p11 - p01) * fx;
    out[c] = top + (bot - top) * fy;
  }
  return out;
}

/**
 * Signed distance function for a continuous rounded-squircle rectangle.
 * Radius = 22% of inner size, with smooth 1px anti-aliased alpha coverage.
 */
function roundedRectSdf(px, py, halfW, halfH, radius) {
  const qx = Math.abs(px) - (halfW - radius);
  const qy = Math.abs(py) - (halfH - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

function main() {
  const srcPath = SRC_CANDIDATES.find((candidate) => fs.existsSync(candidate));
  if (!srcPath) {
    throw new Error('Could not find source app icon PNG in src-tauri/');
  }

  const { width, height, rgba } = decodePngRgba(fs.readFileSync(srcPath));
  const size = Math.min(width, height);
  const pad = Math.round(size * 0.04); // 4% transparent outer padding
  const innerSize = size - pad * 2;
  const halfInner = innerSize / 2;
  const radius = innerSize * 0.22; // 22% rounded squircle radius
  const centerX = size / 2;
  const centerY = size / 2;

  const out = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5 - centerX;
      const py = y + 0.5 - centerY;
      const dist = roundedRectSdf(px, py, halfInner, halfInner, radius);
      // Smooth anti-aliased edge across ~1.2px
      const coverage = Math.max(0, Math.min(1, 0.5 - dist / 1.2));
      const dstIdx = (y * size + x) * 4;

      if (coverage <= 0) {
        out[dstIdx] = 0;
        out[dstIdx + 1] = 0;
        out[dstIdx + 2] = 0;
        out[dstIdx + 3] = 0;
        continue;
      }

      const u = (x + 0.5 - pad) / innerSize;
      const v = (y + 0.5 - pad) / innerSize;
      const [r, g, b, a] = sampleBilinear(rgba, width, height, u, v);
      out[dstIdx] = Math.round(r);
      out[dstIdx + 1] = Math.round(g);
      out[dstIdx + 2] = Math.round(b);
      out[dstIdx + 3] = Math.round(a * coverage);
    }
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, encodePngRgba(size, size, out));
  console.log(
    `Rounded squircle icon written to ${OUT_PATH} (${size}x${size}, pad=${pad}px, radius=${Math.round(radius)}px, cornerAlpha=${out[3]})`
  );
}

main();
