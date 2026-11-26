// The window and taskbar icon: a square take on the logo. A magnifying glass enlarges a "Z"
// in front of a yell balloon. At taskbar size, few big shapes and smooth gradients look clean,
// so unlike the logo it has no heavy outlines or halftone dots.
//
// Each size is drawn on its own and packed into an .ico file, so Windows picks the size it
// needs instead of shrinking one big picture (which came out blurry).
// The SVG has the theme's colours written in (not CSS variables) because it's drawn onto a canvas.

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];

// Balloon outline: 8 spikes around (128, 126), generated once and baked in
const BURST = 'M245.6 102.9Q212.3 142.1 227.6 192.1Q175.6 194.3 151.3 240.1Q112.7 206.7 63.5 228.1Q56.7 171.8 9.0 146.1Q44.1 108.1 29.0 57.9Q79.8 58.1 100.9 12.8Q143.1 45.3 195.2 26.1Q199.3 80.2 245.6 102.9Z';

const LX = 110, LY = 108, R = 64; // lens
const FONT_SIZE = 120;

// theme: a THEMES entry from themes.js (shades as "R G B"); size: the pixel size it's drawn at;
// shownAt: the size it will be seen at, which sets line widths and how much detail to keep
export function appIconSvg(theme, size = 256, shownAt = size) {
  const c = shade => `rgb(${theme[shade]})`;
  const px = 256 / shownAt; // one pixel on screen, in SVG units
  const rim = Math.max(14, 2.3 * px), rimLine = Math.max(4, 0.7 * px);
  const rimR = R + rim / 2;

  // Handle at 45°, from under the rim to just inside the bottom-right corner
  const handleW = Math.max(30, 4.2 * px);
  const handleStart = rimR - 4;
  const handleLen = (250 - LX - handleW / 2) / Math.SQRT1_2 + handleW / 2 - handleStart;
  const hx = LX + Math.SQRT1_2 * handleStart, hy = LY + Math.SQRT1_2 * handleStart;

  // Glint on the glass, only where there's room for it
  const glint = shownAt >= 48
    ? `<path d="M${LX - R * 0.68} ${LY - R * 0.1} A${R * 0.7} ${R * 0.7} 0 0 1 ${LX - R * 0.1} ${LY - R * 0.68}" fill="none" stroke="#fff" stroke-width="${Math.max(6, 1.1 * px)}" stroke-linecap="round" opacity="0.6"/>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}">
  <defs>
    <linearGradient id="balloon" x1="0.15" y1="0.1" x2="0.85" y2="0.95"><stop offset="0" stop-color="${c(300)}"/><stop offset="0.5" stop-color="${c(400)}"/><stop offset="1" stop-color="${c(600)}"/></linearGradient>
    <radialGradient id="glass" cx="0.38" cy="0.32" r="0.8"><stop offset="0" stop-color="${c(400)}"/><stop offset="1" stop-color="${c(600)}"/></radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#d9dde3"/></linearGradient>
    <linearGradient id="handle" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b5563"/><stop offset="1" stop-color="#1f2937"/></linearGradient>
    <clipPath id="lens"><circle cx="${LX}" cy="${LY}" r="${R}"/></clipPath>
  </defs>
  <path d="${BURST}" fill="url(#balloon)"/>
  <g transform="translate(${hx} ${hy}) rotate(45)">
    <rect x="0" y="${-handleW / 2}" width="${handleLen}" height="${handleW}" rx="${handleW / 2}" fill="url(#handle)"/>
  </g>
  <g clip-path="url(#lens)">
    <circle cx="${LX}" cy="${LY}" r="${R}" fill="url(#glass)"/>
    <text x="${LX + 2}" y="${LY + FONT_SIZE * 0.355}" text-anchor="middle" fill="rgb(${theme.on})" font-family="'Segoe UI Black','Segoe UI',sans-serif" font-style="italic" font-weight="900" font-size="${FONT_SIZE}">Z</text>
    ${glint}
  </g>
  <circle cx="${LX}" cy="${LY}" r="${rimR}" fill="none" stroke="${c(950)}" stroke-width="${rim + rimLine * 2}"/>
  <circle cx="${LX}" cy="${LY}" r="${rimR}" fill="none" stroke="url(#rim)" stroke-width="${rim}"/>
</svg>`;
}

// The taskbar always takes the window's large icon (32 px at 100% display scaling, 40 at 125%,
// 48 at 150%, 64 at 200%) and shrinks it to three quarters (24, 30, 36, 48 px). So those sizes
// are drawn with the line widths and detail of the size they end up at, to stay crisp.
const shownAt = size => (size >= 32 && size <= 64 ? size * 0.75 : size);

async function drawIcon(theme, size) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(appIconSvg(theme, size, shownAt(size)));
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, size, size);
  return canvas;
}

// The icon as .ico file bytes, for BrowserWindow.setIcon
export async function appIconIco(theme) {
  const images = [];
  for (const size of ICO_SIZES) {
    const canvas = await drawIcon(theme, size);
    if (size >= 256) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      images.push({ size, data: new Uint8Array(await blob.arrayBuffer()) });
    } else {
      images.push({ size, data: icoBitmap(size, canvas.getContext('2d').getImageData(0, 0, size, size).data) });
    }
  }
  return buildIco(images);
}

// A 32-bit icon bitmap: header, BGRA rows bottom-up, then an empty AND mask (alpha does the work)
function icoBitmap(size, rgba) {
  const maskRow = Math.ceil(size / 32) * 4;
  const out = new Uint8Array(40 + size * size * 4 + maskRow * size);
  const v = new DataView(out.buffer);
  v.setUint32(0, 40, true);
  v.setInt32(4, size, true);
  v.setInt32(8, size * 2, true); // colour rows + mask rows
  v.setUint16(12, 1, true);
  v.setUint16(14, 32, true);
  v.setUint32(20, size * size * 4 + maskRow * size, true);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4, d = 40 + ((size - 1 - y) * size + x) * 4;
      out[d] = rgba[s + 2];
      out[d + 1] = rgba[s + 1];
      out[d + 2] = rgba[s];
      out[d + 3] = rgba[s + 3];
    }
  }
  return out;
}

function buildIco(images) {
  const headerSize = 6 + 16 * images.length;
  const total = headerSize + images.reduce((n, im) => n + im.data.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, images.length, true);
  let offset = headerSize;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    out[e] = size % 256; // 0 means 256
    out[e + 1] = size % 256;
    v.setUint16(e + 4, 1, true); // colour planes
    v.setUint16(e + 6, 32, true); // bits per pixel
    v.setUint32(e + 8, data.length, true);
    v.setUint32(e + 12, offset, true);
    out.set(data, offset);
    offset += data.length;
  });
  return out;
}
