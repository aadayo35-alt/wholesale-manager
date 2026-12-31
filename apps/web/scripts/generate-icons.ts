/**
 * Generates the PWA icon set.
 *
 * The icons are drawn programmatically so the build stays dependency-free and
 * works on an offline machine.
 *
 * Both PNG and WebP variants are written. PNG is kept because some older
 * browsers and the Windows installer still expect it, WebP is smaller and is
 * used by the manifest wherever the browser supports it.
 *
 * Run with:  bun run --cwd apps/web icons
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const iconsDir = path.resolve(here, '../public/icons');

const NAVY = [15, 42, 74] as const;
const WHITE = [255, 255, 255] as const;

/** Rounded-square mask test for a pixel inside a `size` x `size` canvas. */
function insideRoundedSquare(x: number, y: number, size: number): boolean {
  const radius = size * 0.22;
  const dx = Math.max(radius - x, 0, x - (size - radius));
  const dy = Math.max(radius - y, 0, y - (size - radius));
  return Math.hypot(dx, dy) <= radius;
}

/** The "shopping bag" glyph used in the app icon. */
function insideBag(x: number, y: number, size: number): boolean {
  const top = size * 0.36;
  const bottom = size * 0.75;
  const left = size * 0.21;
  const right = size * 0.79;

  if (y < top || y > bottom || x < left || x > right) return false;

  // Taper the sides slightly so the shape reads as a bag.
  const taper = ((y - top) / (bottom - top)) * size * 0.035;
  return x >= left + taper && x <= right - taper;
}

function renderIcon(size: number): Buffer {
  const pixels = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      if (!insideRoundedSquare(px, py, size)) {
        pixels[index + 3] = 0;
        continue;
      }

      const color = insideBag(px, py, size) ? WHITE : NAVY;
      pixels[index] = color[0];
      pixels[index + 1] = color[1];
      pixels[index + 2] = color[2];
      pixels[index + 3] = 255;
    }
  }

  return encodePng(size, pixels);
}

function encodePng(size: number, pixels: Buffer): Buffer {
  const stride = size * 4;
  const rawData = Buffer.alloc((stride + 1) * size);

  for (let y = 0; y < size; y += 1) {
    rawData[y * (stride + 1)] = 0; // filter type: none
    pixels.copy(rawData, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(rawData, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);

  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);

  return Buffer.concat([length, typeBuffer, data, crc]);
}

const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function main(): Promise<void> {
  await mkdir(iconsDir, { recursive: true });

  for (const size of [192, 512]) {
    const png = renderIcon(size);
    await writeFile(path.join(iconsDir, `icon-${size}.png`), png);

    // The WebP variant is written with `sharp` when it is installed. It is a
    // build-time tool only - the runtime never needs it, so a machine without
    // it simply keeps the PNG icons.
    try {
      const { default: sharp } = await import('sharp');
      await sharp(png).webp({ quality: 90, alphaQuality: 100 }).toFile(
        path.join(iconsDir, `icon-${size}.webp`),
      );
    } catch {
      console.warn(`WebP icon for ${size}px skipped - sharp is not available.`);
    }
  }

  console.log(`PWA icons written to ${iconsDir}`);
}

void main();
