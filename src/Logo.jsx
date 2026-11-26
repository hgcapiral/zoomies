// The "Zoomies!" logo: the name shouted in a jagged comic balloon, with a magnifying glass
// standing in for the second O and showing it enlarged. Colours follow the theme accent.

const accent = shade => `rgb(var(--accent-${shade}))`;

// Balloon outline: 17 spikes spread along an ellipse centred on CX, CY (generated once, baked in)
const BURST = 'M415.5 120.0Q374.7 111.7 367.8 154.8Q328.7 126.1 306.1 163.4Q283.1 135.6 266.1 166.9Q243.7 136.3 223.3 169.2Q196.9 136.0 167.3 161.8Q153.8 136.1 131.9 162.8Q113.6 126.4 80.4 139.1Q75.0 107.1 24.4 101.3Q73.2 85.1 75.6 48.4Q107.4 64.6 120.8 26.8Q149.3 54.9 166.9 20.2Q192.3 54.0 212.8 26.4Q235.0 50.2 258.0 24.9Q282.4 53.2 313.0 24.5Q324.6 59.9 350.4 30.5Q364.3 75.0 406.6 61.6Q390.6 93.7 415.5 120.0Z';
const CX = 230, CY = 95;
// The colour fill is a shrunk, off-centre copy of the outline, so the black rim is thick and
// thin like inked brush strokes, and every spike ends in a black point.
const INNER = `translate(${CX - 8} ${CY - 4}) scale(0.94 0.88) translate(${-CX + 8} ${-CY + 4})`;

const TILT = -6; // degrees, the whole logo
const FONT_SIZE = 48;
const BASELINE = CY + FONT_SIZE * 0.36; // centres the capitals on CY

// The lens is the second O; the letters either side keep GAP clear of its centre.
// LENS_X puts the middle of the word (ink of "ZO" to "MIES!", measured in Segoe UI Black
// Italic) on the middle of the balloon's coloured area, x ≈ 230.
const LENS_X = CX - 34, LENS_Y = CY, LENS_R = 34, GAP = 41;
const ZOOM = 1.5;
const HANDLE_ANGLE = 42; // degrees, down and to the right
const HANDLE_START = LENS_R + 5;
const handleX = LENS_X + Math.cos(HANDLE_ANGLE * Math.PI / 180) * HANDLE_START;
const handleY = LENS_Y + Math.sin(HANDLE_ANGLE * Math.PI / 180) * HANDLE_START;

const RIM = LENS_R + 2;
const at = (r, x, y) => `${LENS_X + r * x} ${LENS_Y + r * y}`;

const ID = 'zoomies-logo';

function Lettering({ fill, strokeWidth, dx = 0, dy = 0 }) {
  const common = {
    y: BASELINE + dy, fill, stroke: '#000', strokeWidth, strokeLinejoin: 'round',
    style: { paintOrder: 'stroke' },
  };
  return (
    <>
      <text {...common} x={LENS_X - GAP + dx} textAnchor="end">ZO</text>
      <text {...common} x={LENS_X + dx} textAnchor="middle">O</text>
      <text {...common} x={LENS_X + GAP + dx} textAnchor="start">MIES!</text>
    </>
  );
}

export default function Logo({ className }) {
  return (
    <svg className={className} viewBox="23 13 397 163" role="img" aria-label="Zoomies!" xmlns="http://www.w3.org/2000/svg">
      <defs>
        {/* Halftone dots, fading out toward the middle of the balloon */}
        <pattern id={`${ID}-dots`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <circle cx="3.5" cy="3.5" r="1.6" style={{ fill: accent(600) }} />
        </pattern>
        <radialGradient
          id={`${ID}-fade`} cx={CX} cy={CY} r="192" gradientUnits="userSpaceOnUse"
          gradientTransform={`translate(${CX} ${CY}) scale(1 ${54 / 172}) translate(${-CX} ${-CY})`}
        >
          <stop offset="0.4" stopColor="#000" />
          <stop offset="1" stopColor="#fff" />
        </radialGradient>
        <mask id={`${ID}-dots-mask`}>
          <rect x="0" y="0" width="460" height="190" fill={`url(#${ID}-fade)`} />
        </mask>

        {/* Lens glass: darker toward the rim */}
        <radialGradient id={`${ID}-glass`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.25" />
        </radialGradient>
        <clipPath id={`${ID}-lens`}>
          <circle cx={LENS_X} cy={LENS_Y} r={LENS_R} />
        </clipPath>

        {/* Balloon and lettering, drawn once as is and once enlarged inside the lens */}
        <g id={`${ID}-scene`}>
          <path d={BURST} fill="#000" />
          <path d={BURST} transform={INNER} style={{ fill: accent(400) }} />
          <path d={BURST} transform={INNER} fill={`url(#${ID}-dots)`} mask={`url(#${ID}-dots-mask)`} />
          <g style={{ fontFamily: "'Segoe UI Black', 'Segoe UI', sans-serif", fontStyle: 'italic', fontWeight: 900, fontSize: FONT_SIZE }}>
            <Lettering fill="#000" strokeWidth={9} dx={3} dy={3} />
            <Lettering fill="#fff" strokeWidth={6} />
          </g>
        </g>
      </defs>

      <g transform={`rotate(${TILT} ${CX} ${CY})`}>
        <use href={`#${ID}-scene`} />

        {/* Magnifying glass: handle, shadow, enlarged view, glint, rim */}
        <g transform={`translate(${handleX} ${handleY}) rotate(${HANDLE_ANGLE})`}>
          <rect x="-3" y="-6" width="15" height="12" rx="2" fill="#9ca3af" stroke="#000" strokeWidth="3" />
          <rect x="10" y="-8.5" width="46" height="17" rx="8.5" style={{ fill: accent(600) }} stroke="#000" strokeWidth="3.5" />
          <rect x="16" y="-4.5" width="32" height="3.5" rx="1.75" fill="#fff" opacity="0.4" />
        </g>
        <circle cx={LENS_X + 2} cy={LENS_Y + 3} r={LENS_R + 6} fill="#000" opacity="0.3" />
        <g clipPath={`url(#${ID}-lens)`}>
          <use href={`#${ID}-scene`} transform={`translate(${LENS_X} ${LENS_Y}) scale(${ZOOM}) translate(${-LENS_X} ${-LENS_Y})`} />
          <circle cx={LENS_X} cy={LENS_Y} r={LENS_R} fill={`url(#${ID}-glass)`} />
          <path
            d={`M${at(LENS_R, -0.66, -0.12)} A${LENS_R * 0.68} ${LENS_R * 0.68} 0 0 1 ${at(LENS_R, -0.08, -0.68)}`}
            fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.9"
          />
        </g>
        <circle cx={LENS_X} cy={LENS_Y} r={RIM} fill="none" stroke="#000" strokeWidth="10" />
        <circle cx={LENS_X} cy={LENS_Y} r={RIM} fill="none" stroke="#d1d5db" strokeWidth="4.5" />
        <path
          d={`M${at(RIM, -0.72, -0.69)} A${RIM} ${RIM} 0 0 1 ${at(RIM, 0.22, -0.975)}`}
          fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
