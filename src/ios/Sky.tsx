import mark from "../assets/meetspan-mark.svg";

// A single path connects the morning and evening skylines.
export function Sky({ small = false }: { small?: boolean }) {
  return (
    <svg className={small ? "ios-sky ios-small" : "ios-sky"} viewBox="0 0 340 210" aria-hidden="true">
      <defs>
        <linearGradient id="ms-horizon" x1="0" y1=".38" x2="1" y2=".18">
          <stop stopColor="#ffc78f" />
          <stop offset=".26" stopColor="#ffdbbb" />
          <stop offset=".52" stopColor="#cac8fe" />
          <stop offset=".87" stopColor="#6860c9" />
          <stop offset="1" stopColor="#484499" />
        </linearGradient>
        <clipPath id="ms-arch">
          <path d="M23 147C23 94 60 70 105 67C146 61 163 15 229 24C293 32 317 84 317 140Q317 191 267 191H76Q23 191 23 147Z"/>
        </clipPath>
        <linearGradient id="ms-ridge">
          <stop stopColor="#ef946f"/><stop offset=".52" stopColor="#a397e0"/><stop offset="1" stopColor="#393576"/>
        </linearGradient>
        <path id="ms-star" d="M0-6Q.7-.7 6 0Q.7.7 0 6Q-.7.7 -6 0Q-.7-.7 0-6"/>
      </defs>
      {!small && <g clipPath="url(#ms-arch)">
        <rect width="340" height="210" fill="url(#ms-horizon)" />
        <circle cx="68" cy="129" r="37" fill="#fff1c0" opacity=".36" />
        <circle cx="68" cy="129" r="25" fill="#fff4ce" />
        <path d="M259 48a17 17 0 1 0 20 22q-24 3-20-22" fill="#fff6dd"/>
        <g fill="#fff">
          <use href="#ms-star" x="225" y="52"/><use href="#ms-star" x="286" y="98"/>
          <circle cx="238" cy="76" r="1.6"/><circle cx="288" cy="77" r="1.4"/><circle cx="205" cy="40" r="1.55"/>
          <path opacity=".55" d="M27 131q4-10 13-7q12-14 22 1q14-2 15 6Zm49-38q4-6 8-4q6-9 14 0q8-1 9 4Z"/>
        </g>
        <path d="M10 163Q48 125 103 151T216 143T327 126V207H10" fill="url(#ms-ridge)" />
        <path d="M13 145h24v13h8v-17h13v22h9v-6h15v18h19v19H13" fill="#d97760" opacity=".8"/>
        <path d="M227 185v-19h17v-16h12v10h7v-34h7v-10h3v10h8v28h9v-16h13v-21h16v81H225" fill="#32316c"/>
        <path d="M267 133h3v4h-3zm7 7h3v4h-3zm-7 7h3v4h-3zm27-3h4v4h-4zm-46 13h4v4h-4z" fill="#ffe3a9"/>
        <path d="M0 158Q55 197 167 173T340 176V211H0" fill="#58549d"/>
        <path d="M0 166Q181 160 319 202H0" fill="#746cc8"/>
      </g>}
      {small && <>
        <ellipse cx="169" cy="183" rx="76" ry="7" fill="var(--brand)" opacity=".1" />
        <g transform="rotate(13 180 110)">
          <rect x="113" y="39" width="128" height="127" rx="24" fill="var(--brand-soft)" stroke="var(--brand-line)" strokeWidth="2"/>
          <path d="M126 72h102" stroke="var(--brand-line)" strokeWidth="3"/>
        </g>
      </>}
      <g fill="none" stroke={small ? "var(--brand)" : "#fff"} opacity=".79" strokeWidth="2.2" strokeDasharray="2 7" strokeLinecap="round">
        <path d="M74 139 Q105 80 173 114 T276 109"/>
      </g>
      <g fill={small ? "var(--brand)" : "#fff"}><circle cx="74" cy="139" r="4"/><circle cx="276" cy="109" r="4"/></g>
      <g transform={small ? "translate(87 40) rotate(-9 69 69)" : "translate(105 40) rotate(-7 65 65)"}>
        <rect x="3" y="7" width="126" height="126" rx="33" fill="#322567" opacity=".12"/>
        <rect width="126" height="126" rx="33" fill="#fff" stroke="#ececff" strokeWidth="2"/>
        <image href={mark} x="11" y="11" width="104" height="104" />
      </g>
      <use href="#ms-star" fill="#ff993f" transform="translate(82 46) scale(1.65)" />
      <use href="#ms-star" fill="var(--brand)" transform="translate(59 63) scale(.83)" />
      <use href="#ms-star" fill="#ffad55" transform="translate(312 61) scale(1.15)" />
      {small && <use href="#ms-star" fill="var(--brand)" transform="translate(248 154) scale(1.4)"/>}
    </svg>
  );
}

function Face({ x, y, size, fill, tilt = 0 }: { x: number; y: number; size: number; fill: string; tilt?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt}) scale(${size / 100})`}>
      <rect x="-47" y="-43" width="100" height="100" rx="34" fill="#322567" opacity=".12" />
      <rect x="-50" y="-50" width="100" height="100" rx="34" fill="#fff" stroke="#ececff" strokeWidth="2" />
      <circle cy="-13" r="17" fill={fill} />
      <path d="M-31 31Q-31 9 0 9T31 31Q31 36 26 36H-26Q-31 36-31 31Z" fill={fill} />
    </g>
  );
}

const star = "M0-6Q.7-.7 6 0Q.7.7 0 6Q-.7.7 -6 0Q-.7-.7 0-6";

/** Art for a screen with nothing on it yet, drawn like the one on the home screen. */
export function Scene({ kind }: { kind: "friends" | "groups" | "notices" }) {
  return (
    <svg className="ios-sky ios-small" viewBox="0 0 340 210" aria-hidden="true">
      <ellipse cx="170" cy="186" rx="80" ry="7" fill="var(--brand)" opacity=".1" />
      {kind !== "friends" && (
        <g transform="rotate(12 180 110)">
          <rect x="112" y="40" width="130" height="126" rx="26" fill="var(--brand-soft)" stroke="var(--brand-line)" strokeWidth="2" />
        </g>
      )}
      {kind === "friends" && <>
        <path d="M112 62Q170 8 228 62" fill="none" stroke="var(--brand)" opacity=".79" strokeWidth="2.2" strokeDasharray="2 7" strokeLinecap="round" />
        <Face x={112} y={118} size={98} fill="#ff993f" tilt={-8} />
        <Face x={228} y={118} size={98} fill="#5b50e0" tilt={8} />
        <circle cx="170" cy="122" r="21" fill="var(--brand)" stroke="var(--bg)" strokeWidth="4" />
        <path d="M170 113v18M161 122h18" stroke="var(--on-brand)" strokeWidth="3.4" strokeLinecap="round" />
      </>}
      {kind === "groups" && <>
        <Face x={104} y={112} size={72} fill="#0e9a86" tilt={-9} />
        <Face x={236} y={112} size={72} fill="#ff993f" tilt={9} />
        <Face x={170} y={110} size={108} fill="#5b50e0" />
      </>}
      {kind === "notices" && <>
        <g transform="rotate(-7 165 105)">
          <rect x="105" y="47" width="126" height="126" rx="33" fill="#322567" opacity=".12" />
          <rect x="102" y="40" width="126" height="126" rx="33" fill="#fff" stroke="#ececff" strokeWidth="2" />
          <path d="M165 68a24 24 0 0 0-24 24c0 21-9 27-9 31h66c0-4-9-10-9-31a24 24 0 0 0-24-24Z" fill="#5b50e0" />
          <path d="M156 129a9.5 9.5 0 0 0 18 0Z" fill="#ff993f" />
        </g>
        <circle cx="229" cy="146" r="22" fill="#1f8f57" stroke="var(--bg)" strokeWidth="4" />
        <path d="m219.5 146.5 6.5 6.5 12.5-13.5" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </>}
      <path d={star} fill="#ff993f" transform="translate(72 46) scale(1.65)" />
      <path d={star} fill="var(--brand)" transform="translate(50 66) scale(.83)" />
      <path d={star} fill="#ffad55" transform="translate(296 58) scale(1.15)" />
      <path d={star} fill="var(--brand)" transform="translate(282 164) scale(1.2)" />
    </svg>
  );
}
