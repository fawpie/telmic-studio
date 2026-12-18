import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Generate a clean, official monochrome dark-graphite + steel-blue studio mic icon (PNG + multi-size Windows ICO)
function createPng(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size * 0.5;
  const cy = size * 0.5;

  function blendPixel(x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= size || y >= size || a <= 0) return;
    const idx = (y * size + x) * 4;
    const srcA = Math.min(1, Math.max(0, a));
    const dstA = buf[idx + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) return;
    buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
    buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
    buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
    buf[idx + 3] = Math.round(outA * 255);
  }

  function sdRoundedBox(px, py, bx, by, rad) {
    const qx = Math.abs(px) - bx + rad;
    const qy = Math.abs(py) - by + rad;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
  }

  function sdCapsule(px, py, ax, ay, bx, by, r) {
    const pax = px - ax, pay = py - ay;
    const bax = bx - ax, bay = by - ay;
    const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
    return Math.hypot(pax - bax * h, pay - bay * h) - r;
  }

  const aa = 1.25 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coords [-0.5, +0.5]
      const nx = (x + 0.5 - cx) / size;
      const ny = (y + 0.5 - cy) / size;

      // 1) Rounded dark graphite squircle background
      const dBg = sdRoundedBox(nx, ny, 0.45, 0.45, 0.11);
      if (dBg < aa) {
        const cov = Math.min(1, Math.max(0, 0.5 - dBg / aa));
        // Subtle vertical studio panel gradient (#1b1f27 -> #101318)
        const t = ny + 0.5;
        const r = Math.round(28 - t * 12);
        const g = Math.round(32 - t * 13);
        const b = Math.round(40 - t * 15);
        blendPixel(x, y, r, g, b, cov);

        // Crisp subtle bezel border
        const borderDist = Math.abs(dBg + 0.012) - 0.010;
        if (borderDist < aa) {
          const bCov = Math.min(1, Math.max(0, 0.5 - borderDist / aa)) * cov;
          blendPixel(x, y, 66, 76, 94, bCov * 0.85);
        }
      }

      // 2) Studio condenser mic capsule (centered slightly above middle)
      const dCap = sdCapsule(nx, ny, 0, -0.21, 0, -0.02, 0.105);
      if (dCap < aa) {
        const cov = Math.min(1, Math.max(0, 0.5 - dCap / aa));
        // Metallic off-white with subtle grille lines
        const isGrille = ny < -0.07 && Math.abs(Math.sin(ny * 170)) < 0.28 && Math.abs(nx) < 0.072;
        if (isGrille) {
          blendPixel(x, y, 42, 48, 59, cov * 0.9);
        } else {
          const shade = 1 - Math.abs(nx) * 1.4;
          blendPixel(x, y, Math.round(234 * shade), Math.round(238 * shade), Math.round(244 * shade), cov);
        }
      }

      // 3) Calm steel-blue live ring / U-cradle around mic
      const distArcCenter = Math.hypot(nx, ny - (-0.02));
      const dCradle = ny >= -0.03 ? Math.abs(distArcCenter - 0.165) - 0.023 : 1;
      const dArmL = sdCapsule(nx, ny, -0.165, -0.07, -0.165, -0.02, 0.023);
      const dArmR = sdCapsule(nx, ny, 0.165, -0.07, 0.165, -0.02, 0.023);
      const dU = Math.min(dCradle, dArmL, dArmR);
      if (dU < aa) {
        const cov = Math.min(1, Math.max(0, 0.5 - dU / aa));
        blendPixel(x, y, 77, 140, 244, cov); // #4d8cf4 calm steel-blue accent
      }

      // 4) Mic stem & clean horizontal studio base
      const dStem = sdCapsule(nx, ny, 0, 0.145, 0, 0.265, 0.023);
      const dBase = sdCapsule(nx, ny, -0.12, 0.275, 0.12, 0.275, 0.023);
      const dStand = Math.min(dStem, dBase);
      if (dStand < aa) {
        const cov = Math.min(1, Math.max(0, 0.5 - dStand / aa));
        blendPixel(x, y, 195, 204, 218, cov);
      }

      // 5) Subtle steel-blue live status dot on mic body
      const dLed = Math.hypot(nx, ny - (-0.01)) - 0.022;
      if (dLed < aa) {
        const cov = Math.min(1, Math.max(0, 0.5 - dLed / aa));
        blendPixel(x, y, 77, 140, 244, cov);
      }
    }
  }

  // Encode valid PNG
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // Filter type None
    buf.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function createIco(sizes) {
  const pngs = sizes.map((s) => ({ size: s, data: createPng(s) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(pngs.length, 4);

  const entries = Buffer.alloc(pngs.length * 16);
  let offset = 6 + entries.length;
  for (let i = 0; i < pngs.length; i++) {
    const { size, data } = pngs[i];
    const e = i * 16;
    entries[e + 0] = size >= 256 ? 0 : size;
    entries[e + 1] = size >= 256 ? 0 : size;
    entries[e + 2] = 0;
    entries[e + 3] = 0;
    entries.writeUInt16LE(1, e + 4); // planes
    entries.writeUInt16LE(32, e + 6); // bpp
    entries.writeUInt32LE(data.length, e + 8);
    entries.writeUInt32LE(offset, e + 12);
    offset += data.length;
  }
  return Buffer.concat([header, entries, ...pngs.map((p) => p.data)]);
}

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), createPng(256));
fs.writeFileSync(path.join(outDir, 'icon.ico'), createIco([16, 24, 32, 48, 64, 128, 256]));
console.log('[generate-icon] Generated build/icon.png and build/icon.ico');
