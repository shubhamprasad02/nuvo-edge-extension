// Draws Nuvo's status shield as inline SVG. Used by the popup and the warning
// pages so every screen shows exactly the same shapes as the toolbar icons.
//
// Colours come from CSS (--c1 / --c2 on [data-state]); the animations (tick
// drawing itself, scanning beam, eyes looking around) live in shared.css.

const BODY = 'M12 2.2C15 3.6 17.6 4.4 20 4.6V11C20 16.2 16.6 20 12 21.8C7.4 20 4 16.2 4 11V4.6C6.4 4.4 9 3.6 12 2.2Z';

const GLYPHS = {
  safe: '<path class="glyph" pathLength="1" d="M8.2 12.4 10.9 15.1 15.9 9.6"/>',
  clear: '<path class="glyph on-light" pathLength="1" d="M8.2 12.4 10.9 15.1 15.9 9.6"/>',
  suspicious:
    '<path class="glyph" pathLength="1" d="M12 8.1V13"/><circle class="dot" cx="12" cy="16.1" r="1.35"/>',
  dangerous:
    '<path class="glyph" pathLength="1" d="M9 9.2 15 15.2"/><path class="glyph" pathLength="1" d="M15 9.2 9 15.2"/>',
  unchecked:
    '<path class="glyph" pathLength="1" d="M9.7 10.3a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.9-1.1 1.6"/><circle class="dot" cx="12" cy="16.9" r="1.25"/>',
  off: '<path class="glyph" pathLength="1" d="M10.2 9.6V14.8"/><path class="glyph" pathLength="1" d="M13.8 9.6V14.8"/>',
  focus:
    '<path class="glyph" pathLength="1" d="M8.6 16.2C7.6 10.6 11.6 7.4 16 7.6 16.4 12.2 13.2 16.6 8.6 16.2Z"/>',
};

const FACE =
  '<g class="eyes"><ellipse cx="9" cy="10.2" rx="1.35" ry="1.8" fill="#fff"/><ellipse cx="15" cy="10.2" rx="1.35" ry="1.8" fill="#fff"/></g>' +
  '<path d="M9.4 13.2Q12 15.9 14.6 13.2" fill="none" stroke="#fff" stroke-width="1.55" stroke-linecap="round"/>' +
  '<circle cx="7.1" cy="13.3" r="1.2" fill="#FF96AA" fill-opacity=".55"/><circle cx="16.9" cy="13.3" r="1.2" fill="#FF96AA" fill-opacity=".55"/>';

export function shieldSvg(state) {
  const key = GLYPHS[state] ? state : state === 'unsupported' ? 'unchecked' : 'scanning';
  const defs =
    `<defs><linearGradient id="ng" x1="0" y1="0" x2="0.6" y2="1">` +
    `<stop offset="0" style="stop-color:var(--c1)"/><stop offset="1" style="stop-color:var(--c2)"/></linearGradient>` +
    `<clipPath id="nc"><path d="${BODY}"/></clipPath></defs>`;
  const gloss = '<g clip-path="url(#nc)"><ellipse cx="10.3" cy="7.2" rx="5.2" ry="3.8" fill="#fff" fill-opacity=".2"/></g>';

  if (key === 'scanning') {
    const beam =
      '<g clip-path="url(#nc)"><rect class="beam" x="3" y="2" width="18" height="2.6" rx="1.3" fill="#fff" fill-opacity=".75"/></g>';
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${defs}<path d="${BODY}" fill="url(#ng)"/>${gloss}${FACE}${beam}</svg>`;
  }
  if (key === 'clear') {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${defs}<path class="shield-clear" d="${BODY}"/>${GLYPHS.clear}</svg>`;
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${defs}<path d="${BODY}" fill="url(#ng)"/>${gloss}${GLYPHS[key]}</svg>`;
}
