// Gallery 3D — the gallery ribbon with every work as a 3D box (photo face + real side edges).
// Works turn toward the screen centre (EDGE_ANGLE at the edges) and pass frontally in the middle.
// The focused work (under the mouse, else the centre one) turns frontal and grows like in the live gallery.
// Data: works3d.json from .agent/site-tools/build-gallery-3d.py; front photos are the site's gallery previews.
(async () => {
  // Sizes follow the live gallery ribbon (scripts/khech-gallery.js): S/M/L scale of a base long edge, 18 px gap.
  const SIZE_SCALE = { S: .65, M: 1, L: 1.3 }, GAP = 18;
  const PERSP = 1.25;      // perspective distance, × long edge of an M work
  const EDGE_ANGLE = 80;   // turn at the screen edges, degrees
  const FOCUS = 1.98;      // focused work scale (live gallery: 1.8 × 1.1)
  const PUSH = 0.6;        // neighbours make room for this share of the growth; the focused work overlaps the rest
  const SPRING = 16;       // focus easing: critically damped spring (1/s), smooth start and stop, no overshoot
  const WHEEL_EASE = 90;   // ms, wheel glide time constant
  const RUNWAY = 400000, COPIES = 4, RAD = Math.PI / 180;

  const $ = id => document.getElementById(id);
  const stage = $('stage'), gallery = $('gallery'), runway = $('runway');
  const capEl = $('caption'), capTitle = $('cap-title'), capMeta = $('cap-meta');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const works = await (await fetch('works3d.json', { cache: 'no-store' })).json();
  const n = works.length;

  // ---- DOM: a few boxes per work (a work can be on screen twice on wide screens) ----
  const boxes = [];
  works.forEach(w => {
    w.pool = [];
    for (let c = 0; c < COPIES; c++) {
      const el = document.createElement('div'); el.className = 'work'; el.style.visibility = 'hidden';
      el.innerHTML = '<div class="f back"></div><div class="f top"></div><div class="f bottom"></div>' +
        `<div class="f left" style="background-image:url('${w.edges.L.file}')"><i></i></div>` +
        `<div class="f right" style="background-image:url('${w.edges.R.file}')"><i></i></div>` +
        `<div class="f front" style="background-image:url('${w.frontPreview || w.front}')"><i></i></div>`;
      stage.append(el);
      const q = s => el.querySelector(s);
      const b = { el, w, shown: false, css: {}, faces: { front: q('.front'), back: q('.back'), left: q('.left'), right: q('.right'), top: q('.top'), bottom: q('.bottom') },
        shade: { front: q('.front i'), left: q('.left i'), right: q('.right i') } };
      w.pool.push(b); boxes.push(b);
    }
  });
  // write a style only when it changes
  const put = (b, key, el, prop, val) => { if (b.css[key] !== val) { b.css[key] = val; el.style[prop] = val; } };

  // ---- geometry ----
  let vw = 0, P = 1, cycle = 0, plateau = 0, ramp = 0, axisY = 0;
  function layout() {
    vw = innerWidth; const vh = innerHeight;
    // live gallery (landscape): clamp(120px, 84px + 6vh, 180px) × 1.32, scaled down below 700 px height
    const baseEdge = Math.max(120, Math.min(180, 84 + vh * .06)) * Math.min(1, vh / 700) * 1.32;
    P = PERSP * baseEdge; axisY = vh / 2;
    let x = 0;
    for (const w of works) {
      const long = baseEdge * (SIZE_SCALE[w.size] ?? 1);
      w.W = long * Math.min(1, w.aspect); w.H = long / Math.max(1, w.aspect);
      w.D = w.depthCm / w.cm[1] * w.H;   // measured depth, in proportion to the work's height
      w.c = x + w.W / 2; x += w.W + GAP;
    }
    cycle = x;
    // frontal zone wide enough that the centre work always changes inside it (keeps the packing continuous)
    plateau = Math.max(vw * 0.12, (Math.max(...works.map(w => w.W)) + GAP) * 0.55);
    ramp = Math.max(60, vw / 2 - plateau - 10);
    for (const b of boxes) sizeBox(b);
  }
  function sizeBox(b) {
    const { W, H, D } = b.w, z = D / 2, f = b.faces;
    const set = (el, w, h, t) => { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.transform = t; };
    set(f.front, W, H, `translateZ(${z}px)`);
    set(f.back, W, H, `rotateY(180deg) translateZ(${z}px)`);
    set(f.left, D, H, `translateX(${(W - D) / 2}px) rotateY(-90deg) translateZ(${W / 2}px)`);
    set(f.right, D, H, `translateX(${(W - D) / 2}px) rotateY(90deg) translateZ(${W / 2}px)`);
    set(f.top, W, D, `translateY(${(H - D) / 2}px) rotateX(90deg) translateZ(${H / 2}px)`);
    set(f.bottom, W, D, `translateY(${(H - D) / 2}px) rotateX(-90deg) translateZ(${H / 2}px)`);
    b.el.style.width = W + 'px'; b.el.style.height = H + 'px';
  }
  // flat in the middle, smooth turn toward the edges, face toward the centre
  function angleAt(dx) {
    const t = Math.min(1, Math.max(0, (Math.abs(dx) - plateau) / ramp));
    return -Math.sign(dx) * EDGE_ANGLE * t * t * (3 - 2 * t);
  }
  // the near edge is the hinge: it keeps the frontal height, the rest of the work recedes
  const pivotOf = (w, a) => a < 0 ? w.W / 2 : a > 0 ? -w.W / 2 : 0;
  // projected left/right extents of the turned box from its centre
  function extents(w, a) {
    const c = Math.cos(a * RAD), s = Math.sin(a * RAD), pv = pivotOf(w, a);
    let lo = Infinity, hi = -Infinity;
    for (const x of [-w.W / 2, w.W / 2]) for (const z of [-w.D, 0]) {
      const xr = x - pv, X = pv + xr * c + z * s, Z = -xr * s + z * c, p = X * P / (P - Z);
      if (p < lo) lo = p; if (p > hi) hi = p;
    }
    return [-lo, hi];
  }

  // ---- state ----
  let pos = 0;                    // the ribbon's own float scroll position; native scroll is input only
  let target = null, drag = null, mouse = null, hoverKey = null, lastCap = null;
  let placed = [];                // what was drawn last frame (for the mouse)
  const focus = new Map();        // item key -> { h, v } spring state
  const assigned = new Map();     // item key -> box: a work keeps its box while it is on screen
  const setPos = v => { pos = v; const r = Math.round(v); if (gallery.scrollLeft !== r) gallery.scrollLeft = r; };
  const wrap = k => ((k % n) + n) % n;

  // the work under the mouse, as in the live gallery: its column counts (not the height), and in a gap the
  // previous choice is kept, so focus never rebounds to the centre and back
  function hitTest() {
    if (!mouse) return (hoverKey = null);
    let hit = null, near = null, nd = Infinity;
    for (const it of placed) {
      const l = it.x - it.ext[0], r = it.x + it.ext[1];
      if (mouse.x >= l && mouse.x <= r && (!hit || it.h > hit.h)) hit = it;
      const d = Math.abs(mouse.x - (l + r) / 2); if (d < nd) { nd = d; near = it; }
    }
    if (hit) hoverKey = hit.key;
    else if (hoverKey === null || !placed.some(it => it.key === hoverKey)) hoverKey = near ? near.key : null;
    return hoverKey;
  }

  function spring(st, goal, dt) {
    if (motion.matches) { st.h = goal; st.v = 0; return; }
    const steps = Math.max(1, Math.ceil(dt / 8)), q = dt / 1000 / steps;
    for (let i = 0; i < steps; i++) { st.v += (SPRING * SPRING * (goal - st.h) - 2 * SPRING * st.v) * q; st.h += st.v * q; }
    if (Math.abs(goal - st.h) < 5e-4 && Math.abs(st.v) < 1e-3) { st.h = goal; st.v = 0; }
  }

  function render(dt) {
    const center = pos + vw / 2;
    // centre work: nearest logical centre (in this or a neighbouring repeat)
    const base = Math.floor(center / cycle) * cycle;
    let best = null;
    for (const r of [-1, 0, 1]) works.forEach((w, i) => {
      const lc = base + r * cycle + w.c, d = Math.abs(lc - center);
      if (!best || d < best.d) best = { d, i, lc };
    });
    const item = (k, lc) => {
      const w = works[wrap(k)], a0 = angleAt(lc - center);
      return { w, a0, ext0: extents(w, a0), key: Math.round((lc - w.c) / cycle) * n + wrap(k) };
    };
    // natural ribbon (no focus): anchored at the centre work, packed outward by the turned widths
    const anchor = item(best.i, best.lc); anchor.x0 = best.lc - pos;
    const left = [], right = [], margin = vw * 0.35;
    for (const dir of [1, -1]) {
      let prev = anchor, k = best.i, lc = best.lc;
      for (let guard = 0; guard < 80; guard++) {
        lc += dir * (works[wrap(k)].W / 2 + GAP + works[wrap(k + dir)].W / 2); k += dir;
        const it = item(k, lc);
        it.x0 = prev.x0 + dir * (prev.ext0[dir > 0 ? 1 : 0] + GAP * Math.max(0.35, Math.cos(it.a0 * RAD)) + it.ext0[dir > 0 ? 0 : 1]);
        if (dir > 0 ? it.x0 - it.ext0[0] > vw + margin : it.x0 + it.ext0[1] < -margin) break;
        (dir > 0 ? right : left).push(it); prev = it;
      }
    }
    const row = [...left.reverse(), anchor, ...right];

    // focus: the hovered work, else the centre one
    const activeKey = hitTest() ?? anchor.key;
    const seen = new Set();
    let total = 0;
    for (const it of row) {
      seen.add(it.key);
      const st = focus.get(it.key) ?? { h: 0, v: 0 }; focus.set(it.key, st);
      spring(st, it.key === activeKey ? 1 : 0, dt);
      it.h = Math.min(1, Math.max(0, st.h));
      it.a = it.a0 * (1 - it.h); it.s = 1 + (FOCUS - 1) * it.h;
      const e = extents(it.w, it.a); it.ext = [e[0] * it.s, e[1] * it.s];
      it.addL = PUSH * (it.ext[0] - it.ext0[0]); it.addR = PUSH * (it.ext[1] - it.ext0[1]);
      total += it.addL + it.addR;
    }
    for (const k of focus.keys()) if (!seen.has(k)) focus.delete(k);
    // every growth pushes half to each side, independent of which work is the anchor: no jumps
    let cum = 0;
    for (const it of row) { it.x = it.x0 + cum + it.addL - total / 2; cum += it.addL + it.addR; }
    placed = row.filter(it => it.x + it.ext[1] > -40 && it.x - it.ext[0] < vw + 40);

    // boxes: a work on screen keeps its box; newcomers take a free one
    const live = new Set(placed.map(it => it.key));
    for (const k of assigned.keys()) if (!live.has(k)) assigned.delete(k);
    const taken = new Set(assigned.values());
    for (const it of placed) {
      let b = assigned.get(it.key);
      if (!b) { b = it.w.pool.find(p => !taken.has(p)); if (b) { assigned.set(it.key, b); taken.add(b); } }
      it.box = b;
    }
    for (const b of boxes) { const on = taken.has(b); if (b.shown !== on) { b.shown = on; b.el.style.visibility = on ? 'visible' : 'hidden'; } }
    for (const it of placed) if (it.box) draw(it);

    const cap = row.find(it => it.key === activeKey) ?? anchor, w = cap.w;
    if (lastCap !== w) { lastCap = w; capTitle.textContent = w.title; capMeta.textContent = w.year; }
    capEl.style.transform = `translate(${cap.x - w.W * cap.s / 2}px, ${axisY + w.H * cap.s / 2 + 14}px)`;
    capEl.style.opacity = cap.h > 0.9 ? '1' : '0';
  }

  function draw(it) {
    const { w, box: b, a } = it, pv = pivotOf(w, a), sn = Math.sin(a * RAD);
    b.el.style.transform = `translate3d(${it.x - w.W / 2}px, ${axisY - w.H / 2}px, 0) scale(${it.s}) perspective(${P}px) ` +
      `translateX(${pv}px) rotateY(${a}deg) translateX(${-pv}px) translateZ(${-w.D / 2}px)`;
    // face darkens a little as it turns; side edges darken when seen edge-on
    put(b, 'sf', b.shade.front, 'opacity', (0.14 * Math.abs(sn)).toFixed(2));
    put(b, 'sl', b.shade.left, 'opacity', (0.4 * (1 - Math.max(0, sn))).toFixed(2));
    put(b, 'sr', b.shade.right, 'opacity', (0.4 * (1 - Math.max(0, -sn))).toFixed(2));
    put(b, 'z', b.el, 'zIndex', String(it.h > 0.01 ? 3000 + Math.round(it.h * 100) : 1000 - Math.round(Math.abs(it.x - vw / 2))));
  }

  // ---- input ----
  // keep the native scroll runway centred when idle; keys of items shift by whole cycles
  function recenter() {
    if (pos > RUNWAY * 0.2 && pos < RUNWAY * 0.8) return;
    const cycles = Math.round((RUNWAY / 2 - pos) / cycle), dk = cycles * n;
    setPos(pos + cycles * cycle); if (target !== null) target += cycles * cycle;
    for (const m of [assigned, focus]) { const e = [...m]; m.clear(); e.forEach(([k, v]) => m.set(k + dk, v)); }
    if (hoverKey !== null) hoverKey += dk;
  }
  let idle = 0;
  gallery.addEventListener('scroll', () => {
    // our own writes (wheel glide, drag) are ignored; a real native scroll (touch, trackpad) moves the ribbon
    if (target === null && !drag && Math.abs(gallery.scrollLeft - pos) >= 1) pos = gallery.scrollLeft;
    clearTimeout(idle); idle = setTimeout(recenter, 200);
  }, { passive: true });
  // wheel and arrow keys glide to a target instead of jumping
  gallery.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? vw : 1;
    target = (target ?? pos) + e.deltaY * unit; e.preventDefault();
  }, { passive: false });
  gallery.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    target = (target ?? pos) + (e.key === 'ArrowRight' ? 1 : -1) * (works[0].W + GAP); e.preventDefault();
  });
  function glide(dt) {
    if (target === null) return;
    const d = target - pos;
    if (Math.abs(d) < 0.05) { setPos(target); target = null; } else setPos(pos + d * (1 - Math.exp(-dt / WHEEL_EASE)));
  }
  gallery.addEventListener('pointerdown', e => {
    target = null;
    if (e.pointerType !== 'mouse') { mouse = null; return; }   // touch: focus goes back to the centre
    drag = { x: e.clientX, s: pos }; gallery.setPointerCapture(e.pointerId);
  });
  gallery.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') mouse = { x: e.clientX, y: e.clientY };
    if (drag) setPos(drag.s - (e.clientX - drag.x));
  });
  gallery.addEventListener('pointerleave', () => { mouse = null; });
  const endDrag = () => { drag = null; };
  gallery.addEventListener('pointerup', endDrag);
  gallery.addEventListener('pointercancel', endDrag);
  $('theme').addEventListener('click', () => {
    const root = document.documentElement; root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  });

  // ---- start ----
  function start() {
    const keep = cycle ? (pos + vw / 2) / cycle : null;   // keep the same place on resize
    layout();
    runway.style.width = RUNWAY + 'px';
    const first = Math.max(0, works.findIndex(w => w.id === 'STR-TBS-24-01'));
    setPos((keep !== null ? keep * cycle : Math.round(RUNWAY / 2 / cycle) * cycle + works[first].c) - vw / 2);
  }
  addEventListener('resize', start);
  start();
  let last = 0;
  (function frame(t) {
    const dt = last ? Math.min(40, t - last) : 0; last = t;
    glide(dt); render(dt);
    requestAnimationFrame(frame);
  })(performance.now());
})();
