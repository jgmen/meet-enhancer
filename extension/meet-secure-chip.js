/* Full-mode confirmation next to Meet's top-right controls. The admission badge uses a 36 px
   pill, an elastic 833 ms expansion and 333 ms collapse, with a 2 s confirmation hold.

     MeetSecureChip.show('Call secured');                          // green, closing lock
     MeetSecureChip.show('Encryption off', { tone: 'warning' });   // amber, warning sign, 4 s hold */
(() => {
  'use strict';
  const SIZE = 36;
  const EXPAND_MS = 833, COLLAPSE_MS = 333, HOLD_MS = 2000, WARNING_HOLD_MS = 4000;
  const ELASTIC = 'linear(0, .43 6%, .92 13%, 1.12 21%, 1.02 39%, .99 55%, 1)';
  const COLLAPSE = 'cubic-bezier(.16, 1, .3, 1)';
  const CSS = `
    :host { all: initial; position: fixed; display: block; z-index: 2147482700; pointer-events: none;
      color-scheme: var(--me-color-scheme, dark);
      --green: var(--ws-sys-color-extended-green-fill, #80da88);
      --on-green: var(--ws-sys-color-extended-on-green-fill, #00381f);
      --surface: var(--gm3-sys-color-surface-container-high, var(--me-2d2e31, #2d2e31)); }
    :host([data-tone="warning"]) { --green: #fdd663; --on-green: #3d2e00; } /* the same in both themes */
    .pill { box-sizing: border-box; display: flex; align-items: center; gap: 6px; overflow: hidden;
      background: var(--green); color: var(--on-green); border-radius: 24px; height: 36px; width: max-content;
      max-width: calc(100vw - 24px); font: 500 13px/16px "Google Sans", Roboto, Arial, sans-serif; }
    .badge { flex: 0 0 32px; height: 32px; margin-left: 2px; display: grid; place-items: center;
      background: var(--on-green); color: var(--green); border-radius: 50%; }
    .text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-right: 12px; }
    svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8;
      stroke-linecap: round; stroke-linejoin: round; }
    .shackle { transform-origin: 16px 11px; }
    .sign { transform-origin: 12px 20px; }
  `;

  function svg(tag, attributes) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  }

  function show(text, { tone = 'secure' } = {}) {
    const warning = tone === 'warning';
    const host = document.createElement('div');
    host.id = warning ? 'meet-enhancer-call-warning' : 'meet-enhancer-secure-call';
    if (warning) host.dataset.tone = 'warning';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const pill = document.createElement('div');
    pill.className = 'pill';
    pill.setAttribute('role', warning ? 'alert' : 'status');
    const badge = document.createElement('span');
    badge.className = 'badge';
    const label = document.createElement('span');
    label.className = 'text';
    label.textContent = text;
    const glyph = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    // The lock closes its shackle; the warning sign rocks once.
    const moving = warning
      ? svg('g', { class: 'sign' })
      : svg('path', { class: 'shackle', d: 'M16 11V7a4 4 0 0 0-8 0v4' });
    if (warning) {
      moving.append(svg('path', { d: 'M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z' }),
        svg('path', { d: 'M12 9v4' }), svg('path', { d: 'M12 17h.01' }));
      glyph.append(moving);
    } else {
      glyph.append(moving, svg('rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }), svg('path', { d: 'M12 15v2' }));
    }
    badge.append(glyph);
    pill.append(badge, label);
    shadow.append(style, pill);
    (document.body || document.documentElement).append(host);

    const width = pill.offsetWidth;
    let anchor, timer;
    const animations = [];
    const observer = new ResizeObserver(position);
    function position() {
      const current = MeetMap.REGIONS.featureBar();
      if (current !== anchor) {
        if (anchor) observer.unobserve(anchor);
        anchor = current;
        if (anchor) observer.observe(anchor);
      }
      const box = anchor?.getBoundingClientRect();
      const alongside = box && box.height > 0 && box.left >= width + 20;
      host.style.right = alongside ? `${innerWidth - box.left + 8}px` : '12px';
      host.style.top = `${alongside ? box.top + (box.height - SIZE) / 2 : box?.height ? box.bottom + 8 : 14}px`;
    }
    window.addEventListener('resize', position);
    position();

    function animate(node, frames, duration, easing) {
      const animation = node.animate(frames, { duration, easing, fill: 'both' });
      animations.push(animation);
      return animation;
    }
    function stop() {
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener('resize', position);
      for (const animation of animations) { animation.onfinish = null; animation.cancel(); }
      host.remove();
    }

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      timer = setTimeout(stop, warning ? WARNING_HOLD_MS : HOLD_MS);
      return stop;
    }
    animate(label, [{ opacity: 0 }, { opacity: 1 }], EXPAND_MS, 'ease-out');
    if (warning) {
      animate(moving, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-14deg)' }, { transform: 'rotate(11deg)' },
        { transform: 'rotate(-6deg)' }, { transform: 'rotate(3deg)' }, { transform: 'rotate(0deg)' }], EXPAND_MS, 'ease-out');
    } else {
      animate(moving, [{ transform: 'rotate(35deg)' }, { transform: 'rotate(0deg)' }], COLLAPSE_MS, COLLAPSE);
    }
    animate(pill, [{ width: `${SIZE}px` }, { width: `${width}px` }], EXPAND_MS, ELASTIC).onfinish = () => {
      timer = setTimeout(() => {
        animate(label, [{ opacity: 1 }, { opacity: 0 }], COLLAPSE_MS, 'ease-in');
        animate(badge, [{ backgroundColor: 'var(--on-green)' }, { backgroundColor: 'var(--surface)' }], COLLAPSE_MS, 'ease-out');
        animate(pill, [{ width: `${width}px`, backgroundColor: 'var(--green)' }, { width: `${SIZE}px`, backgroundColor: 'var(--surface)' }], COLLAPSE_MS, COLLAPSE).onfinish = stop;
      }, warning ? WARNING_HOLD_MS : HOLD_MS);
    };
    return stop;
  }

  globalThis.MeetSecureChip = { show };
})();
