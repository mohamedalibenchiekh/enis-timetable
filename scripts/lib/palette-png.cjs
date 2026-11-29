const zlib = require('node:zlib');

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = new Uint32Array(256);
for (let value = 0; value < 256; value += 1) {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  CRC_TABLE[value] = crc >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(name, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([Buffer.from(name, 'ascii'), data])), 0);
  return Buffer.concat([length, Buffer.from(name, 'ascii'), data, checksum]);
}

function colorKey(red, green, blue, alpha) {
  return (((red >> 3) << 11) | ((green >> 2) << 5) | (blue >> 3)) * 16 + (alpha >> 4);
}

function nearestColor(key, palette, cache) {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const bin = Math.floor(key / 16);
  const red = ((bin >> 11) & 31) * 8 + 4;
  const green = ((bin >> 5) & 63) * 4 + 2;
  const blue = (bin & 31) * 8 + 4;
  const alpha = (key % 16) * 16 + 8;
  let nearest = 0;
  let distance = Infinity;
  for (let index = 0; index < palette.length; index += 1) {
    const color = palette[index];
    const dr = red - color.red;
    const dg = green - color.green;
    const db = blue - color.blue;
    const da = (alpha - color.alpha) * 2;
    const candidate = dr * dr + dg * dg + db * db + da * da;
    if (candidate < distance) {
      distance = candidate;
      nearest = index;
    }
  }
  cache.set(key, nearest);
  return nearest;
}

/** Encode a canvas as an 8-bit palette PNG (color type 3) with maximum zlib compression. */
function encodePalettePng(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const histogram = new Map();
  for (let offset = 0; offset < data.length; offset += 4) {
    const key = colorKey(data[offset], data[offset + 1], data[offset + 2], data[offset + 3]);
    const entry = histogram.get(key);
    if (entry) {
      entry.red += data[offset];
      entry.green += data[offset + 1];
      entry.blue += data[offset + 2];
      entry.alpha += data[offset + 3];
      entry.count += 1;
    } else {
      histogram.set(key, {
        red: data[offset],
        green: data[offset + 1],
        blue: data[offset + 2],
        alpha: data[offset + 3],
        count: 1,
      });
    }
  }

  const palette = [...histogram.values()]
    .sort((left, right) => right.count - left.count)
    .slice(0, 256)
    .map((entry) => ({
      red: Math.round(entry.red / entry.count),
      green: Math.round(entry.green / entry.count),
      blue: Math.round(entry.blue / entry.count),
      alpha: Math.round(entry.alpha / entry.count),
    }));

  const exact = new Map();
  palette.forEach((color, index) => {
    exact.set(colorKey(color.red, color.green, color.blue, color.alpha), index);
  });
  const cache = new Map();
  const indexFor = (key) => {
    const exactIndex = exact.get(key);
    if (exactIndex !== undefined) return exactIndex;
    return nearestColor(key, palette, cache);
  };

  const scanlines = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y += 1) {
    const row = y * (width + 1);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      scanlines[row + 1 + x] = indexFor(colorKey(data[offset], data[offset + 1], data[offset + 2], data[offset + 3]));
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 3;
  const colors = Buffer.alloc(palette.length * 3);
  const transparency = Buffer.alloc(palette.length);
  let hasTransparency = false;
  palette.forEach((color, index) => {
    colors[index * 3] = color.red;
    colors[index * 3 + 1] = color.green;
    colors[index * 3 + 2] = color.blue;
    transparency[index] = color.alpha;
    if (color.alpha !== 255) hasTransparency = true;
  });

  const parts = [SIGNATURE, chunk('IHDR', header), chunk('PLTE', colors)];
  if (hasTransparency) parts.push(chunk('tRNS', transparency));
  parts.push(chunk('IDAT', zlib.deflateSync(scanlines, { level: 9 })), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

exports.encodePalettePng = encodePalettePng;
