/**
 * Brand mark and belt artwork: original geometric drawings of a tied belt (a red band, a square knot,
 * two tails, one ending in a black tip with rank tapes). A stand-in until the academy supplies its
 * official logo (design/README.md, open design question 1).
 */

const RED = "var(--brand)";
const KNOT = "var(--red-700)";
const TIP = "var(--belt-tip)";
const TAPE = "var(--belt-tape)";

export function BeltMark({ className = "brandmark__mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="0" y="9" width="32" height="7" fill={RED} />
      <g transform="rotate(16 16 15)">
        <rect x="11.5" y="13" width="5" height="17" fill={RED} />
        <rect x="11.5" y="25" width="5" height="5" fill={TIP} />
        <rect x="11.5" y="26.5" width="5" height="1.2" fill={TAPE} />
      </g>
      <g transform="rotate(-14 16 15)">
        <rect x="15.5" y="13" width="5" height="16" fill={RED} />
      </g>
      <rect x="11" y="7" width="10" height="11" rx="1.5" fill={KNOT} />
    </svg>
  );
}

export function Brandmark({ withText = true }: { withText?: boolean }) {
  return (
    <div className="brandmark">
      <BeltMark />
      {withText ? (
        <span className="brandmark__text">
          Red Belt Academy<small>Operations</small>
        </span>
      ) : null}
    </div>
  );
}

/**
 * Large belt drawing for the sign-in panel. The band crosses the panel edge to edge and the tails run
 * off the bottom; text sits above it.
 */
export function BeltArt() {
  return (
    <svg
      className="belt-art"
      viewBox="0 0 480 480"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="xMidYMax slice"
    >
      <rect x="-40" y="236" width="560" height="44" fill={RED} />
      {[246, 256, 266].map((y) => (
        <line
          key={y}
          x1="-40"
          x2="520"
          y1={y}
          y2={y}
          stroke="rgba(255,255,255,.22)"
          strokeWidth="1"
          strokeDasharray="5 4"
        />
      ))}
      <g transform="rotate(14 240 278)">
        <rect x="210" y="268" width="38" height="260" fill={RED} />
        <rect x="210" y="404" width="38" height="124" fill={TIP} />
        <rect x="210" y="420" width="38" height="7" fill={TAPE} />
        <rect x="210" y="435" width="38" height="7" fill={TAPE} />
      </g>
      <g transform="rotate(-12 240 278)">
        <rect x="236" y="268" width="38" height="260" fill={RED} />
      </g>
      <rect x="208" y="220" width="66" height="72" rx="8" fill={KNOT} />
      <rect x="208" y="246" width="66" height="16" fill="rgba(255,255,255,.08)" />
    </svg>
  );
}
