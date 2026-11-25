// The window and taskbar icon: a square take on the logo, small enough to read at 24-32 px.
// A magnifying glass enlarges a "Z" in front of a jagged yell balloon.
// It's built as an SVG string with the theme's colours written in (not CSS variables), because
// it's drawn onto a canvas and sent to the main process as a PNG.

// Balloon outline: 13 spikes around an ellipse centred on (126, 122), generated once and baked in
const BURST = 'M239.6 143.9Q201.7 156.2 213.9 194.8Q173.4 186.9 163.0 226.2Q141.3 201.8 128.5 231.9Q103.2 198.4 65.4 214.5Q63.8 179.3 24.4 182.6Q41.6 147.4 8.6 130.2Q43.2 106.0 27.9 72.8Q60.8 74.2 53.0 40.8Q87.9 48.9 104.7 16.0Q131.7 40.1 160.4 22.5Q171.0 55.5 208.9 44.4Q200.3 80.1 239.7 85.5Q211.5 117.2 239.6 143.9Z';
// Colour fill: a shrunk, off-centre copy of the outline, so the black rim varies like ink
const INNER = 'translate(120 118) scale(0.9 0.89) translate(-120 -118)';

const LX = 112, LY = 108, R = 58; // lens
const FONT_SIZE = 104;
const HANDLE_START = R + 9;
const HX = LX + Math.SQRT1_2 * HANDLE_START, HY = LY + Math.SQRT1_2 * HANDLE_START; // at 45°
const RIM = R + 4;
const at = (r, x, y) => `${LX + r * x} ${LY + r * y}`;

// theme: a THEMES entry from themes.js (shades as "R G B")
export function appIconSvg(theme) {
  const c = shade => `rgb(${theme[shade]})`;
  const z = (fill, strokeWidth, offset) =>
    `<text x="${LX + offset}" y="${LY + FONT_SIZE * 0.36 + offset}" text-anchor="middle" fill="${fill}" stroke="#000" stroke-width="${strokeWidth}" stroke-linejoin="round" paint-order="stroke" font-family="'Segoe UI Black','Segoe UI',sans-serif" font-style="italic" font-weight="900" font-size="${FONT_SIZE}">Z</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <defs>
    <pattern id="dots" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="5.5" cy="5.5" r="2.4" fill="${c(600)}"/></pattern>
    <pattern id="big-dots" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="9" cy="9" r="3.9" fill="${c(600)}"/></pattern>
    <clipPath id="lens"><circle cx="${LX}" cy="${LY}" r="${R}"/></clipPath>
    <radialGradient id="glass" cx="0.5" cy="0.5" r="0.5"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></radialGradient>
  </defs>
  <path d="${BURST}" fill="#000"/>
  <path d="${BURST}" transform="${INNER}" fill="${c(400)}"/>
  <path d="${BURST}" transform="${INNER}" fill="url(#dots)" opacity="0.7"/>
  <g transform="translate(${HX} ${HY}) rotate(45)">
    <rect x="-4" y="-12" width="26" height="24" rx="4" fill="#9ca3af" stroke="#000" stroke-width="7"/>
    <rect x="20" y="-17" width="74" height="34" rx="17" fill="${c(600)}" stroke="#000" stroke-width="8"/>
    <rect x="30" y="-9" width="52" height="7" rx="3.5" fill="#fff" opacity="0.45"/>
  </g>
  <circle cx="${LX + 4}" cy="${LY + 5}" r="${R + 11}" fill="#000" opacity="0.3"/>
  <g clip-path="url(#lens)">
    <rect width="256" height="256" fill="${c(400)}"/>
    <rect width="256" height="256" fill="url(#big-dots)" opacity="0.7"/>
    ${z('#000', 16, 6)}
    ${z('#fff', 11, 0)}
    <circle cx="${LX}" cy="${LY}" r="${R}" fill="url(#glass)"/>
    <path d="M${at(R, -0.66, -0.14)} A${R * 0.68} ${R * 0.68} 0 0 1 ${at(R, -0.1, -0.68)}" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity="0.9"/>
  </g>
  <circle cx="${LX}" cy="${LY}" r="${RIM}" fill="none" stroke="#000" stroke-width="18"/>
  <circle cx="${LX}" cy="${LY}" r="${RIM}" fill="none" stroke="#d1d5db" stroke-width="8"/>
  <path d="M${at(RIM, -0.72, -0.69)} A${RIM} ${RIM} 0 0 1 ${at(RIM, 0.22, -0.975)}" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>
</svg>`;
}

// The icon as a PNG data URL, for BrowserWindow.setIcon
export async function appIconDataUrl(theme, size = 256) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(appIconSvg(theme));
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d').drawImage(img, 0, 0, size, size);
  return canvas.toDataURL('image/png');
}
