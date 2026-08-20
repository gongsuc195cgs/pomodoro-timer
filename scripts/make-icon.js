// 用 Node 内置 zlib 构造番茄图标（PNG / 多尺寸 ICO），无需任何外部图片资源
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

// ---------- PNG 编码 ----------
let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- ICO 编码 ----------
function dibFromRgba(size, rgba) {
  // 32bpp BITMAPINFOHEADER：XOR 位图（自下而上）+ AND 掩码（全 0）
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);          // biSize
  header.writeInt32LE(size, 4);         // biWidth
  header.writeInt32LE(size * 2, 8);     // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12);          // biPlanes
  header.writeUInt16LE(32, 14);         // biBitCount
  header.writeUInt32LE(size * size * 4, 20); // biSizeImage
  const xor = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = (y * size + x) * 4;
      const dst = ((size - 1 - y) * size + x) * 4;
      xor[dst] = rgba[src + 2];     // B
      xor[dst + 1] = rgba[src + 1]; // G
      xor[dst + 2] = rgba[src];     // R
      xor[dst + 3] = rgba[src + 3]; // A
    }
  }
  const andRow = Math.ceil(size / 8);
  const andRowPadded = Math.ceil(andRow / 4) * 4;
  const andMask = Buffer.alloc(andRowPadded * size);
  return Buffer.concat([header, xor, andMask]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 0);  // reserved
  header.writeUInt16LE(1, 2);  // type: icon
  header.writeUInt16LE(entries.length, 4);
  const dirs = [];
  const datas = [];
  let offset = 6 + entries.length * 16;
  for (const e of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = e.size === 256 ? 0 : e.size; // width（256 记为 0）
    dir[1] = e.size === 256 ? 0 : e.size; // height
    dir[2] = 0;  // colorCount
    dir[3] = 0;  // reserved
    dir.writeUInt16LE(1, 4);   // planes
    dir.writeUInt16LE(32, 6);  // bitCount
    dir.writeUInt32LE(e.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirs.push(dir);
    datas.push(e.data);
    offset += e.data.length;
  }
  return Buffer.concat([header, ...dirs, ...datas]);
}

// ---------- 画番茄 ----------
function shapeColor(x, y, s) {
  const nx = (x + 0.5) * (32 / s);
  const ny = (y + 0.5) * (32 / s);
  if (nx >= 15.2 && nx <= 16.8 && ny >= 1 && ny <= 6) return [92, 130, 62, 255];
  const leaf = (cx, cy, r) => {
    const dx = nx - cx, dy = ny - cy;
    return dx * dx + dy * dy <= r * r;
  };
  if (leaf(12.5, 5.5, 3.4) || leaf(19.5, 5.5, 3.4) || leaf(16, 3.2, 3.2)) return [110, 168, 84, 255];
  const dx = nx - 16, dy = ny - 17.5;
  if (dx * dx + dy * dy <= 11.5 * 11.5) return [232, 66, 58, 255];
  return null;
}

function renderRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const SS = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hit = 0;
      let color = null;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = shapeColor(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS, size);
          if (c) { hit++; color = c; }
        }
      }
      const idx = (y * size + x) * 4;
      if (hit > 0) {
        const a = Math.round((hit / (SS * SS)) * 255);
        rgba[idx] = color[0];
        rgba[idx + 1] = color[1];
        rgba[idx + 2] = color[2];
        rgba[idx + 3] = a;
      }
    }
  }
  return rgba;
}

const assetsDir = path.join(__dirname, '..', 'assets');
const buildDir = path.join(__dirname, '..', 'build');

// PNG 图标
fs.writeFileSync(path.join(assetsDir, 'icon.png'), encodePng(128, renderRgba(128))); // 窗口图标
fs.writeFileSync(path.join(assetsDir, 'tray.png'), encodePng(32, renderRgba(32)));   // 托盘图标
fs.writeFileSync(path.join(buildDir, 'icon.png'), encodePng(256, renderRgba(256)));   // 安装包图标源

// 多尺寸 ICO（小尺寸用 DIB，256 用 PNG）
const entries = [];
for (const s of [16, 32, 48, 64, 128, 256]) {
  const rgba = renderRgba(s);
  entries.push({ size: s, data: s === 256 ? encodePng(s, rgba) : dibFromRgba(s, rgba) });
}
fs.writeFileSync(path.join(buildDir, 'icon.ico'), encodeIco(entries));
console.log('icons generated (png + ico)');
