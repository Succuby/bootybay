// Hand-drawn SVG artwork: the galleon, the planted flag, the compass rose and
// the shared <defs> (gradients, paper grain, flag-wave filter).
// Ship coordinates: facing right, origin at the waterline amidships.

export const DEFS = /* svg */ `
<defs>
  <linearGradient id="g-sea" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#b8c4ae"/>
    <stop offset="1" stop-color="#a5b49c"/>
  </linearGradient>
  <radialGradient id="g-vignette" cx="50%" cy="50%" r="75%">
    <stop offset="60%" stop-color="#000" stop-opacity="0"/>
    <stop offset="100%" stop-color="#3b2412" stop-opacity="0.45"/>
  </radialGradient>
  <linearGradient id="g-land" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ead9b3"/>
    <stop offset="1" stop-color="#dcc497"/>
  </linearGradient>
  <linearGradient id="g-wood" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#7a4a26"/>
    <stop offset="0.45" stop-color="#5a3418"/>
    <stop offset="1" stop-color="#2e1a0c"/>
  </linearGradient>
  <linearGradient id="g-wood-light" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#9a6436"/>
    <stop offset="1" stop-color="#6b3f1f"/>
  </linearGradient>
  <linearGradient id="g-canvas" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#d9c9a3"/>
    <stop offset="0.55" stop-color="#f6eedb"/>
    <stop offset="1" stop-color="#e4d5b2"/>
  </linearGradient>
  <linearGradient id="g-canvas-shade" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity="0"/>
    <stop offset="1" stop-color="#5b4325" stop-opacity="0.28"/>
  </linearGradient>
  <linearGradient id="g-gold" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#8a6320"/>
    <stop offset="0.5" stop-color="#e2b65a"/>
    <stop offset="1" stop-color="#8a6320"/>
  </linearGradient>
  <linearGradient id="g-folds" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#000" stop-opacity="0.25"/>
    <stop offset="0.2" stop-color="#fff" stop-opacity="0.18"/>
    <stop offset="0.4" stop-color="#000" stop-opacity="0.18"/>
    <stop offset="0.6" stop-color="#fff" stop-opacity="0.15"/>
    <stop offset="0.8" stop-color="#000" stop-opacity="0.2"/>
    <stop offset="1" stop-color="#fff" stop-opacity="0.1"/>
  </linearGradient>

  <!-- aged-paper grain -->
  <filter id="f-paper" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/>
    <feColorMatrix in="n" type="matrix"
      values="0 0 0 0 0.24  0 0 0 0 0.16  0 0 0 0 0.08  0 0 0 0.10 0"/>
  </filter>
  <!-- coastline ink bleed -->
  <filter id="f-ink" x="-5%" y="-5%" width="110%" height="110%">
    <feMorphology operator="dilate" radius="0.6" in="SourceAlpha" result="d"/>
    <feGaussianBlur in="d" stdDeviation="1.6" result="b"/>
    <feFlood flood-color="#7b5a34" flood-opacity="0.55"/>
    <feComposite in2="b" operator="in" result="glow"/>
    <feMerge><feMergeNode in="glow"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <!-- waving cloth: scrolling turbulence displaces the flag -->
  <filter id="f-wave" x="-20%" y="-40%" width="140%" height="180%">
    <feTurbulence type="turbulence" baseFrequency="0.045 0.012" numOctaves="1" seed="7" result="t"/>
    <feOffset in="t" dx="0" dy="0" result="to">
      <animate attributeName="dx" from="0" to="-88.9" dur="1.6s" repeatCount="indefinite"/>
    </feOffset>
    <feDisplacementMap in="SourceGraphic" in2="to" scale="5" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <filter id="f-shadow" x="-30%" y="-30%" width="160%" height="160%">
    <feDropShadow dx="1.5" dy="2.5" stdDeviation="1.8" flood-color="#2a1608" flood-opacity="0.45"/>
  </filter>
  <clipPath id="clip-flag"><rect x="0" y="0" width="30" height="22.5" rx="0.8"/></clipPath>
</defs>`;

/** The galleon. Wrapped by the caller in a positioned group. */
export const SHIP = /* svg */ `
<g class="ship-body">
  <ellipse class="ship-shadow" cx="2" cy="6" rx="64" ry="7" fill="#2a3a2a" opacity="0.22"/>

  <!-- rigging behind the sails -->
  <g class="rigging" stroke="#2b1d12" stroke-width="0.55" fill="none" opacity="0.8">
    <path d="M-4,-99 L-55,-35"/><path d="M-4,-99 L55,-26"/>
    <path d="M26,-87 L84,-45"/><path d="M26,-87 L-2,-24"/>
    <path d="M-34,-80 L-57,-37"/><path d="M-34,-80 L-6,-60"/>
    <path d="M-4,-99 L26,-87"/><path d="M26,-87 L-34,-80"/>
    <path d="M-8,-24 L-4,-62 M0,-24 L-4,-62 M-12,-24 L-4,-62"/>
    <path d="M22,-26 L26,-60 M30,-27 L26,-60"/>
  </g>

  <!-- masts & bowsprit -->
  <g stroke="#3a2412" stroke-linecap="round">
    <line x1="-34" y1="-36" x2="-34" y2="-82" stroke-width="2.4"/>
    <line x1="-4" y1="-24" x2="-4" y2="-102" stroke-width="3"/>
    <line x1="26" y1="-26" x2="26" y2="-90" stroke-width="2.7"/>
    <line x1="50" y1="-28" x2="86" y2="-46" stroke-width="2.4"/>
    <!-- fighting tops -->
    <rect x="-9" y="-66" width="10" height="2.2" fill="#3a2412" stroke="none"/>
    <rect x="21.5" y="-62" width="9" height="2" fill="#3a2412" stroke="none"/>
  </g>

  <!-- sails: wind from astern, so they belly forward (to the right) -->
  <g class="sails" stroke="#8b7550" stroke-width="0.7" stroke-linejoin="round">
    <!-- mizzen lateen -->
    <path d="M-30,-79 Q-44,-58 -54,-40 Q-40,-38 -25,-40 Q-22,-60 -30,-79 Z" fill="url(#g-canvas)"/>
    <!-- main course / topsail / topgallant -->
    <path d="M-23,-44 L15,-44 Q22,-35 16,-27 Q-4,-24 -23,-27 Q-18,-35 -23,-44 Z" fill="url(#g-canvas)"/>
    <path d="M-19,-66 L11,-66 Q17,-57 12,-48 Q-4,-46 -19,-48 Q-15,-57 -19,-66 Z" fill="url(#g-canvas)"/>
    <path d="M-14,-88 L6,-88 Q11,-81 7,-72 Q-4,-71 -14,-72 Q-11,-80 -14,-88 Z" fill="url(#g-canvas)"/>
    <!-- fore course / topsail -->
    <path d="M10,-46 L42,-46 Q48,-38 43,-31 Q26,-28 10,-31 Q14,-38 10,-46 Z" fill="url(#g-canvas)"/>
    <path d="M13,-70 L39,-70 Q44,-61 40,-53 Q26,-51 13,-53 Q16,-61 13,-70 Z" fill="url(#g-canvas)"/>
    <!-- jibs -->
    <path d="M27,-84 Q50,-62 80,-46 Q58,-44 31,-47 Z" fill="url(#g-canvas)"/>
    <path d="M27,-62 Q46,-48 66,-40 Q48,-36 31,-34 Z" fill="url(#g-canvas)"/>
    <!-- sail shading -->
    <g fill="url(#g-canvas-shade)" stroke="none">
      <path d="M-23,-44 L15,-44 Q22,-35 16,-27 Q-4,-24 -23,-27 Q-18,-35 -23,-44 Z"/>
      <path d="M-19,-66 L11,-66 Q17,-57 12,-48 Q-4,-46 -19,-48 Q-15,-57 -19,-66 Z"/>
      <path d="M10,-46 L42,-46 Q48,-38 43,-31 Q26,-28 10,-31 Q14,-38 10,-46 Z"/>
      <path d="M13,-70 L39,-70 Q44,-61 40,-53 Q26,-51 13,-53 Q16,-61 13,-70 Z"/>
    </g>
    <!-- seams -->
    <g stroke="#b9a479" stroke-width="0.4" fill="none" opacity="0.8">
      <path d="M-13,-44 Q-11,-35 -13,-26 M-3,-44 Q0,-35 -3,-25 M7,-44 Q11,-35 7,-26"/>
      <path d="M-9,-66 Q-7,-57 -9,-47 M1,-66 Q4,-57 1,-47"/>
      <path d="M20,-46 Q23,-38 20,-30 M31,-46 Q35,-38 31,-29"/>
      <path d="M22,-70 Q24,-61 22,-52 M31,-70 Q34,-61 31,-52"/>
    </g>
  </g>

  <!-- yards -->
  <g stroke="#3a2412" stroke-width="1.6" stroke-linecap="round">
    <line x1="-25" y1="-44" x2="17" y2="-44"/>
    <line x1="-21" y1="-66" x2="13" y2="-66"/>
    <line x1="-16" y1="-88" x2="8" y2="-88"/>
    <line x1="8" y1="-46" x2="44" y2="-46"/>
    <line x1="11" y1="-70" x2="41" y2="-70"/>
    <line x1="-29" y1="-80" x2="-56" y2="-38" stroke-width="1.3"/>
  </g>

  <!-- colours: pennant on the main, black flag on the mizzen -->
  <path class="pennant" d="M-4,-101 Q6,-104 18,-99 Q7,-98 -4,-96 Z" fill="#9b2a1c" stroke="#5e170e" stroke-width="0.4"/>
  <g class="jolly">
    <path d="M-34,-82 Q-27,-85 -21,-81 L-21,-73 Q-27,-77 -34,-74 Z" fill="#141010"/>
    <circle cx="-27.5" cy="-79" r="1.5" fill="#efe6d2"/>
    <path d="M-30,-76 L-25,-75.5 M-30,-75 L-25,-76.4" stroke="#efe6d2" stroke-width="0.6"/>
  </g>

  <!-- hull -->
  <g class="hull" filter="url(#f-shadow)">
    <path d="M-58,-38 L-41,-38 L-39,-27 L27,-25 L31,-29 L50,-30 Q57,-27 60,-23
             Q52,-9 38,-1 Q10,8 -27,6 Q-47,4 -54,-10 Q-59,-23 -58,-38 Z"
          fill="url(#g-wood)" stroke="#1d0f06" stroke-width="0.9"/>
    <!-- stern & forecastle bulwarks -->
    <path d="M-58,-38 L-41,-38 L-41,-34 L-57,-34 Z" fill="url(#g-wood-light)"/>
    <path d="M31,-29 L50,-30 L50,-27 L31,-26 Z" fill="url(#g-wood-light)"/>
    <!-- planking -->
    <g stroke="#8a5a32" stroke-width="0.45" fill="none" opacity="0.65">
      <path d="M-55,-20 Q-20,-14 56,-18"/>
      <path d="M-53,-12 Q-15,-6 50,-10"/>
      <path d="M-48,-4 Q-10,2 42,-3"/>
    </g>
    <!-- gold wale -->
    <path d="M-57,-27 Q-45,-22 -38,-21 L28,-19 Q46,-20 58,-24" stroke="url(#g-gold)" stroke-width="1.6" fill="none"/>
    <!-- gunports -->
    <g fill="#1a0d05" stroke="#c99a48" stroke-width="0.5">
      <rect x="-31" y="-16" width="4.2" height="3.4"/>
      <rect x="-20" y="-15.6" width="4.2" height="3.4"/>
      <rect x="-9" y="-15.3" width="4.2" height="3.4"/>
      <rect x="2" y="-15.2" width="4.2" height="3.4"/>
      <rect x="13" y="-15.4" width="4.2" height="3.4"/>
      <rect x="24" y="-16" width="4.2" height="3.4"/>
    </g>
    <!-- stern lights -->
    <g fill="#f2c66b" opacity="0.85">
      <rect x="-55" y="-33" width="2.6" height="3"/>
      <rect x="-51" y="-33" width="2.6" height="3"/>
      <rect x="-47" y="-33" width="2.6" height="3"/>
    </g>
    <!-- figurehead -->
    <path d="M58,-24 Q64,-27 66,-31 Q62,-26 60,-22 Z" fill="url(#g-gold)"/>
  </g>

  <!-- waves in front of the hull -->
  <g class="waves">
    <path class="wave wave-back" d="M-90,0 q7,-4 14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 v12 h-182 Z"
          fill="#8fa48a" opacity="0.9"/>
    <path class="wave wave-front" d="M-90,4 q7,-4 14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 t14,0 v10 h-182 Z"
          fill="#a9b9a0"/>
    <path class="foam" d="M52,-6 q6,3 12,-1 M56,-2 q7,2 14,-2 M-58,-4 q-6,2 -12,0" stroke="#f4f0e2" stroke-width="1.1" fill="none" stroke-linecap="round"/>
  </g>
</g>`;

/** A planted flag; `flag` is an image URL (or null for the black flag). */
export function flagMarkup(flag: string | null, label: string): string {
  const cloth = flag
    ? `<image href="${flag}" x="0" y="0" width="30" height="22.5" preserveAspectRatio="none" clip-path="url(#clip-flag)"/>`
    : `<rect x="0" y="0" width="30" height="22.5" fill="#141010"/>`;
  const safe = label.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return /* svg */ `
  <g class="planted">
    <g class="dust">
      <circle cx="-6" cy="0" r="3"/><circle cx="5" cy="-1" r="3.5"/><circle cx="0" cy="1" r="2.5"/>
      <circle cx="-10" cy="1" r="2"/><circle cx="10" cy="1" r="2"/>
    </g>
    <ellipse cx="0" cy="1.5" rx="10" ry="3.2" fill="#6b4a2b" opacity="0.85"/>
    <ellipse cx="0" cy="0.8" rx="6" ry="1.8" fill="#8a6440"/>
    <g class="pole">
      <line x1="0" y1="1" x2="0" y2="-50" stroke="#3b2614" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="-0.5" y1="0" x2="-0.5" y2="-49" stroke="#7a5532" stroke-width="0.7"/>
      <circle cx="0" cy="-51" r="2.4" fill="url(#g-gold)" stroke="#6b4a14" stroke-width="0.4"/>
      <g class="cloth" transform="translate(1.2,-49)">
        <g filter="url(#f-wave)">
          ${cloth}
          <rect x="0" y="0" width="30" height="22.5" fill="url(#g-folds)" clip-path="url(#clip-flag)">
            <animate attributeName="x" values="0;-2;0" dur="1.6s" repeatCount="indefinite"/>
          </rect>
          <rect x="0" y="0" width="30" height="22.5" fill="none" stroke="#2a1a0e" stroke-width="0.5" stroke-opacity="0.5"/>
        </g>
      </g>
    </g>
    <g class="flag-label" transform="translate(0,15)">
      <rect x="${-(safe.length * 3.4 + 10)}" y="-7.5" width="${safe.length * 6.8 + 20}" height="14" rx="2"
            fill="#f3e7c9" stroke="#6b4a2b" stroke-width="0.8"/>
      <text x="0" y="3" text-anchor="middle">${safe}</text>
    </g>
  </g>`;
}

export const COMPASS = /* svg */ `
<g class="compass-rose">
  <circle r="46" fill="none" stroke="#5b4634" stroke-width="0.8" opacity="0.6"/>
  <circle r="40" fill="none" stroke="#5b4634" stroke-width="0.5" stroke-dasharray="2 3" opacity="0.6"/>
  <g opacity="0.85">
    <path d="M0,-44 L6,-6 L0,0 Z" fill="#5b3a1e"/><path d="M0,-44 L-6,-6 L0,0 Z" fill="#c9a66b"/>
    <path d="M0,44 L-6,6 L0,0 Z" fill="#5b3a1e"/><path d="M0,44 L6,6 L0,0 Z" fill="#c9a66b"/>
    <path d="M44,0 L6,6 L0,0 Z" fill="#5b3a1e"/><path d="M44,0 L6,-6 L0,0 Z" fill="#c9a66b"/>
    <path d="M-44,0 L-6,-6 L0,0 Z" fill="#5b3a1e"/><path d="M-44,0 L-6,6 L0,0 Z" fill="#c9a66b"/>
    <g transform="rotate(45)">
      <path d="M0,-28 L4,-4 L0,0 Z" fill="#7a5532"/><path d="M0,-28 L-4,-4 L0,0 Z" fill="#d8bd8a"/>
      <path d="M0,28 L-4,4 L0,0 Z" fill="#7a5532"/><path d="M0,28 L4,4 L0,0 Z" fill="#d8bd8a"/>
      <path d="M28,0 L4,4 L0,0 Z" fill="#7a5532"/><path d="M28,0 L4,-4 L0,0 Z" fill="#d8bd8a"/>
      <path d="M-28,0 L-4,-4 L0,0 Z" fill="#7a5532"/><path d="M-28,0 L-4,4 L0,0 Z" fill="#d8bd8a"/>
    </g>
  </g>
  <circle r="3" fill="#5b3a1e"/>
  <text y="-52" text-anchor="middle">N</text>
</g>`;
