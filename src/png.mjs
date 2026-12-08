// 原生 PNG 编码：RGBA 像素 → 未压缩 zlib 容器，浏览器/Node 通用，无第三方库。
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n=0; n<256; n++) {
    let c = n;
    for (let k=0; k<8; k++) c = c & 1 ? 0xedb88320 ^ (c>>>1) : c>>>1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc>>>8);
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1, b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function u32(value) {
  return [value>>>24 & 255, value>>>16 & 255, value>>>8 & 255, value & 255];
}

function chunk(type, data) {
  const typeBytes = [...type].map(char => char.charCodeAt(0));
  const body = new Uint8Array([...typeBytes, ...data]);
  return [...u32(data.length), ...body, ...u32(crc32(body))];
}

// 未压缩 zlib（CM=8 deflate，FLEVEL=0），数据按 65535 字节分块，每块带 5 字节 zlib 头。
function zlibStore(bytes) {
  const out = [0x78, 0x01];
  for (let offset=0; offset<bytes.length; offset+=65535) {
    const slice = bytes.slice(offset, offset+65535);
    const final = offset+65535 >= bytes.length ? 1 : 0;
    const nlen = (~slice.length) & 0xffff;
    out.push(final, slice.length & 255, slice.length>>>8 & 255, nlen & 255, nlen>>>8 & 255);
    out.push(...slice);
  }
  out.push(...u32(adler32(bytes)));
  return out;
}

// pixels：长度 width*height 的 RGBA 四元组数组。
export function encodePng(width, height, pixels) {
  if (pixels.length !== width*height*4) throw new RangeError('PNG 像素尺寸与声明不符。');
  const signature = [137,80,78,71,13,10,26,10];
  const ihdr = chunk('IHDR', [...u32(width), ...u32(height), 8, 6, 0, 0, 0]);
  const stride = width*4;
  const raw = [];
  for (let y=0; y<height; y++) {
    raw.push(0);  // filter type 0
    raw.push(...pixels.slice(y*stride, (y+1)*stride));
  }
  const idat = chunk('IDAT', zlibStore(raw));
  const iend = chunk('IEND', []);
  return new Uint8Array([...signature, ...ihdr, ...idat, ...iend]);
}

// 由整板 36×27 的有墨像素 key 集合构造 RGBA：无墨透明 (0,0,0,0)，有墨黑 (0,0,0,255)。
export function boardPixels(width, height, inkKeys) {
  const pixels = new Uint8Array(width*height*4);
  for (const key of inkKeys) {
    pixels[key*4+3] = 255;
  }
  return pixels;
}
