// Gallery 3D — the gallery ribbon with every work as a 3D box (photo face + real side edges).
// The ribbon follows an arc; works turn in depth toward its ends (EDGE_ANGLE) and pass frontally in the middle.
// The focused work (under the mouse, else the centre one) turns frontal and grows like in the live gallery.
// Data: works3d.json from .agent/site-tools/build-gallery-3d.py; front photos are the site's gallery previews.
(async () => {
  // Sizes: the live gallery's S/M/L scale of a base long edge, 18 px gap (scripts/khech-gallery.js), with M × 1.1
  // and L × 1.2 for a clearer step between the sizes; on a computer screen M and L are larger still
  const SIZE_SCALE = { S: .65, M: 1.1, L: 1.56 }, SIZE_SCALE_DESKTOP = { S: .65, M: 1.298, L: 1.98 }, GAP = 18;
  const DEPTH_BOOST = { L: 1.5 };   // depth stretch by size category (artistic, not measured)
  const FOCUS_MAX_H = 0.78;  // a focused work never grows taller than this share of the window
  const PERSP = 1.25;      // perspective distance, × long edge of an M work
  const EDGE_ANGLE = 80;   // turn at the screen edges, degrees
  const FOCUS = 1.98;      // focused work scale (live gallery: 1.8 × 1.1)
  const PUSH = 0.6;        // neighbours make room for this share of the growth; the focused work overlaps the rest
  const SPRING = 16;       // focus easing: critically damped spring (1/s), smooth start and stop, no overshoot
  const WHEEL_EASE = 90;   // ms, wheel glide time constant
  const RUNWAY = 400000, COPIES = 4, RAD = Math.PI / 180;
  const DEPTH_FADE = 0.55; // a sharply turned work fades toward its far edge by up to this share; none when frontal
  const DEPTH_FADE_FROM = 30; // % of the face (from the near edge) that stays fully opaque

  const $ = id => document.getElementById(id);
  const stage = $('stage'), gallery = $('gallery'), runway = $('runway');
  const capEl = $('ribbon-caption'), capTitle = $('ribbon-title'), capYear = $('ribbon-year');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  // 3D data (edges, depth) joined with the live gallery's records (series, size, sale) for the filters
  let allWorks;
  try {
    const [w3, live] = await Promise.all(['works3d.json', '/images/khech-gallery/works.json']
      .map(u => fetch(u, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(u); return r.json(); })));
    const byId = new Map(live.map(w => [w.id, w]));
    allWorks = w3.map(w => ({ ...w, live: byId.get(w.id) || {} }));
  } catch (e) { console.error(e); $('gallery-error').hidden = false; return; }
  let works = allWorks;   // after the filters
  const websiteTitle = w => w.live.displayTitle || w.live.title || w.title || '';
  const priceOf = L => (L.price == null ? '' : String(L.price).trim());
  const EMAIL = 'arsekh@gmail.com';

  // ---- DOM: a few boxes per work (a work can be on screen twice on wide screens) ----
  // hide the soft rim of a cut-out front photo (it shows as a light seam at the corners): [l, t, r, b] shares
  function cropStyle(c) {
    if (!c) return '';
    const [l, t, r, b] = c, p = (a, z) => (a + z ? a / (a + z) * 100 : 50);
    return `background-size:${100 / (1 - l - r)}% ${100 / (1 - t - b)}%;background-position:${p(l, r)}% ${p(t, b)}%`;
  }
  const boxes = [];
  allWorks.forEach(w => {
    w.pool = [];
    for (let c = 0; c < COPIES; c++) {
      const el = document.createElement('div'); el.className = 'work'; el.style.visibility = 'hidden';
      el.innerHTML = '<div class="f back"></div><div class="f top"></div><div class="f bottom"></div>' +
        `<div class="f left" style="background-image:url('${w.edges.L.file}')"><i></i></div>` +
        `<div class="f right" style="background-image:url('${w.edges.R.file}')"><i></i></div>` +
        `<div class="f front" style="background-image:url('${w.frontPreview || w.front}');${cropStyle(w.frontCrop)}"><i></i></div>`;
      stage.append(el);
      const q = s => el.querySelector(s);
      const b = { el, w, shown: false, css: {}, faces: { front: q('.front'), back: q('.back'), left: q('.left'), right: q('.right'), top: q('.top'), bottom: q('.bottom') },
        shade: { front: q('.front i'), left: q('.left i'), right: q('.right i') }, fade: 0 };
      w.pool.push(b); boxes.push(b);
    }
  });
  // write a style only when it changes
  const put = (b, key, el, prop, val) => { if (b.css[key] !== val) { b.css[key] = val; el.style[prop] = val; } };

  // ---- geometry ----
  // One infinite ribbon of all works, laid along an arc. On a computer (and landscape) it crosses the screen with a
  // slight bend (highest in the middle); on a phone held upright it runs diagonally around a point low on the right,
  // the way a thumb holding the phone sweeps: swipe along the arc to move it. Works tilt with the ribbon.
  const MODES = {
    // tilt: deg the ribbon rises to the right at the screen centre; radius: arc radius in screen widths (larger = flatter);
    // centreY: where it crosses the vertical centre line (share of the height); scale: work size; focusW: the focused
    // work's max share of the screen width; turn: +1 works turn away from the centre, -1 toward it;
    // flat: share of the frontal zone (phone: a work starts turning soon after it leaves the focus)
    desk: { tilt: 0, radius: 2.2, centreY: 0.5, scale: 1, focusW: Infinity, turn: -1, flat: 1 },
    phone: { tilt: 34, radius: 2.4, centreY: 0.52, scale: 0.6, focusW: 0.65, turn: 1, flat: 2 / 3 },
  };
  let vw = 0, vh = 0, P = 1, arcMode = false, mode = MODES.desk, span = 0, arc = null;
  let rb = null;   // the ribbon; null when the filters leave no work
  const isArcMode = () => innerHeight > innerWidth && (innerWidth <= 600 || matchMedia('(pointer: coarse)').matches);

  // a point of the arc, u px along it from the screen centre: screen position and the ribbon's direction there
  function arcPoint(u) {
    const { R, cx, cy, nx, ny, tx, ty } = arc, f = u / R, c = Math.cos(f), sn = Math.sin(f);
    return { x: cx + R * (nx * c + tx * sn), y: cy + R * (ny * c + ty * sn), deg: Math.atan2(ty * c - ny * sn, tx * c - nx * sn) / RAD };
  }
  // the angle of a screen point around the arc's centre (radians, 0 at the screen centre)
  function arcAngle(x, y) {
    const vx = x - arc.cx, vy = y - arc.cy;
    return { f: Math.atan2(vx * arc.tx + vy * arc.ty, vx * arc.nx + vy * arc.ny), r: Math.hypot(vx, vy) };
  }

  function layout() {
    vw = innerWidth; vh = innerHeight;
    // live gallery (landscape): clamp(120px, 84px + 6vh, 180px) × 1.32, scaled down below 700 px height
    const baseEdge = Math.max(120, Math.min(180, 84 + vh * .06)) * Math.min(1, vh / 700) * 1.32 * mode.scale;
    const th = mode.tilt * RAD, R = mode.radius * vw, mx = vw / 2, my = vh * mode.centreY;
    const tx = Math.cos(th), ty = -Math.sin(th), nx = -Math.sin(th), ny = -Math.cos(th);   // tangent (rightward), normal (up)
    arc = { R, tx, ty, nx, ny, cx: mx - R * nx, cy: my - R * ny };
    // visible length: as far along the arc, both ways, as it stays on screen (plus room for a work)
    let half = 0;
    for (const dir of [1, -1]) for (let u = 0; u < 4000; u += 4) {
      const q = arcPoint(dir * u); half = Math.max(half, u);
      if (q.x < -60 || q.x > vw + 60 || q.y < -60 || q.y > vh + 60) break;
    }
    span = 2 * half;
    P = PERSP * baseEdge;
    const scales = vw > 768 && vw > vh && matchMedia('(pointer: fine)').matches ? SIZE_SCALE_DESKTOP : SIZE_SCALE;
    for (const w of allWorks) {
      const long = baseEdge * (scales[w.size] ?? scales.M);
      w.W = long * Math.min(1, w.aspect); w.H = long / Math.max(1, w.aspect);
      // measured depth, in proportion to the work's height; L works drawn deeper, or at their scale they look thin
      w.D = w.depthCm / w.cm[1] * w.H * (DEPTH_BOOST[w.size] ?? 1);
      w.F = Math.max(1, Math.min(FOCUS, FOCUS_MAX_H * vh / w.H, mode.focusW * vw / w.W));   // focus scale, fitted to the window
    }
    if (rb) {
      let x = 0;
      for (const w of rb.works) { w.c = x + w.W / 2; x += w.W + GAP; }
      rb.cycle = x;
      // frontal zone wide enough that the centre work always changes inside it (keeps the packing continuous)
      rb.plateau = Math.max(span * 0.12, (Math.max(...rb.works.map(w => w.W)) + GAP) * 0.55) * mode.flat;
      rb.ramp = Math.max(60, span / 2 - rb.plateau - 10);
    }
    for (const b of boxes) sizeBox(b);
  }
  function sizeBox(b) {
    const { W, H, D } = b.w, z = D / 2, f = b.faces, key = `${W},${H},${D}`;
    if (b.size === key) return;   // filters rebuild the ribbon, but box sizes change only with the window
    b.size = key;
    const set = (el, w, h, t) => { el.style.width = w + 'px'; el.style.height = h + 'px'; if (t) el.style.transform = t; };
    set(f.front, W, H, `translateZ(${z}px)`);
    set(f.back, W, H, `rotateY(180deg) translateZ(${z}px)`);
    set(f.left, D, H, `translateX(${(W - D) / 2}px) rotateY(-90deg) translateZ(${W / 2}px)`);
    set(f.right, D, H, `translateX(${(W - D) / 2}px) rotateY(90deg) translateZ(${W / 2}px)`);
    set(f.top, W, D, `translateY(${(H - D) / 2}px) rotateX(90deg) translateZ(${H / 2}px)`);
    set(f.bottom, W, D, `translateY(${(H - D) / 2}px) rotateX(-90deg) translateZ(${H / 2}px)`);
    set(b.el, W, H);
  }
  // flat in the middle, smooth turn toward the ends (computer: works face the centre; phone: they turn away)
  function angleAt(dx) {
    const t = Math.min(1, Math.max(0, (Math.abs(dx) - rb.plateau) / rb.ramp));
    return mode.turn * Math.sign(dx) * EDGE_ANGLE * t * t * (3 - 2 * t);
  }
  // the near edge is the hinge: it keeps the frontal height, the rest of the work recedes
  const pivotOf = (w, a) => a < 0 ? w.W / 2 : a > 0 ? -w.W / 2 : 0;
  // projected left/right extents of the turned box from its centre (its 4 corners seen from above)
  function extents(w, a) {
    const c = Math.cos(a * RAD), s = Math.sin(a * RAD), pv = pivotOf(w, a), hw = w.W / 2;
    let lo = Infinity, hi = -Infinity;
    const corner = (x, z) => {
      const xr = x - pv, X = pv + xr * c + z * s, Z = -xr * s + z * c, p = X * P / (P - Z);
      if (p < lo) lo = p; if (p > hi) hi = p;
    };
    corner(-hw, -w.D); corner(-hw, 0); corner(hw, -w.D); corner(hw, 0);
    return [-lo, hi];
  }

  // ---- state ----
  let drag = null, mouse = null, lastCap = null;
  const capCss = { css: {} };   // put() cache for the caption
  // the ribbon's position; on a computer the native scroll mirrors it (touch and trackpad input)
  function setPos(v) {
    rb.pos = v;
    if (!arcMode) { const r = Math.round(v); if (gallery.scrollLeft !== r) gallery.scrollLeft = r; }
  }
  const nudge = d => { if (rb) rb.target = (rb.target ?? rb.pos) + d; };   // glide by d px
  const wheelPx = (e, line) => (e.deltaMode === 1 ? line : e.deltaMode === 2 ? vw : 1);
  const offCentre = it => Math.abs(it.x - span / 2);

  // the work under the mouse, as in the live gallery: its column counts (not the height), and in a gap the
  // previous choice is kept, so focus never rebounds to the centre and back
  function hitTest() {
    if (!mouse || arcMode) return (rb.hoverKey = null);
    let hit = null, near = null, nd = Infinity;
    for (const it of rb.placed) {
      const l = it.sx - it.ext[0], r = it.sx + it.ext[1];
      if (mouse.x >= l && mouse.x <= r && (!hit || it.h > hit.h)) hit = it;
      const d = Math.abs(mouse.x - (l + r) / 2); if (d < nd) { nd = d; near = it; }
    }
    if (hit) rb.hoverKey = hit.key;
    else if (rb.hoverKey === null || !rb.placed.some(it => it.key === rb.hoverKey)) rb.hoverKey = near ? near.key : null;
    return rb.hoverKey;
  }

  function spring(st, goal, dt) {
    if (st.h === goal && st.v === 0) return;
    if (motion.matches) { st.h = goal; st.v = 0; return; }
    const steps = Math.max(1, Math.ceil(dt / 8)), q = dt / 1000 / steps;
    for (let i = 0; i < steps; i++) { st.v += (SPRING * SPRING * (goal - st.h) - 2 * SPRING * st.v) * q; st.h += st.v * q; }
    if (Math.abs(goal - st.h) < 5e-4 && Math.abs(st.v) < 1e-3) { st.h = goal; st.v = 0; }
  }

  // lay out the ribbon: returns its focused item (for the caption)
  function layoutRibbon(dt) {
    const center = rb.pos + span / 2, works = rb.works, cycle = rb.cycle, n = works.length;
    const wrap = k => ((k % n) + n) % n;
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
    const anchor = item(best.i, best.lc); anchor.x0 = best.lc - rb.pos;
    rb.centre = anchor.w;
    const left = [], right = [], margin = span * 0.35;
    for (const dir of [1, -1]) {
      let prev = anchor, k = best.i, lc = best.lc;
      for (let guard = 0; guard < 80; guard++) {
        lc += dir * (works[wrap(k)].W / 2 + GAP + works[wrap(k + dir)].W / 2); k += dir;
        const it = item(k, lc);
        it.x0 = prev.x0 + dir * (prev.ext0[dir > 0 ? 1 : 0] + GAP * Math.max(0.35, Math.cos(it.a0 * RAD)) + it.ext0[dir > 0 ? 0 : 1]);
        if (dir > 0 ? it.x0 - it.ext0[0] > span + margin : it.x0 + it.ext0[1] < -margin) break;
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
      const st = rb.focus.get(it.key) ?? { h: 0, v: 0 }; rb.focus.set(it.key, st);
      spring(st, it.key === activeKey ? 1 : 0, dt);
      it.h = Math.min(1, Math.max(0, st.h));
      it.a = it.a0 * (1 - it.h); it.s = 1 + (it.w.F - 1) * it.h;
      if (it.h) { const e = extents(it.w, it.a); it.ext = [e[0] * it.s, e[1] * it.s]; } else it.ext = it.ext0;
      it.addL = PUSH * (it.ext[0] - it.ext0[0]); it.addR = PUSH * (it.ext[1] - it.ext0[1]);
      total += it.addL + it.addR;
    }
    for (const k of rb.focus.keys()) if (!seen.has(k)) rb.focus.delete(k);
    // every growth pushes half to each side, independent of which work is the anchor: no jumps
    let cum = 0;
    for (const it of row) {
      it.x = it.x0 + cum + it.addL - total / 2; cum += it.addL + it.addR;
      // on screen: along the arc, tilted with it
      const q = arcPoint(it.x - span / 2); it.sx = q.x; it.sy = q.y; it.rot = q.deg;
    }
    rb.placed = row.filter(it => it.x + it.ext[1] > -40 && it.x - it.ext[0] < span + 40);
    return row.find(it => it.key === activeKey) ?? anchor;
  }

  function render(dt) {
    const caption = rb ? layoutRibbon(dt) : null, placed = rb ? rb.placed : [];

    // boxes: a work on screen keeps its box; newcomers take a free one
    const taken = new Set();
    if (rb) {
      const live = new Set(placed.map(it => it.key));
      for (const k of rb.assigned.keys()) if (!live.has(k)) rb.assigned.delete(k);
      for (const b of rb.assigned.values()) taken.add(b);
      for (const it of placed) {
        let b = rb.assigned.get(it.key);
        if (!b) { b = it.w.pool.find(p => !taken.has(p)); if (b) { rb.assigned.set(it.key, b); taken.add(b); } }
        it.box = b;
      }
    }
    for (const b of boxes) { const on = taken.has(b); if (b.shown !== on) { b.shown = on; b.el.style.visibility = on ? 'visible' : 'hidden'; } }
    for (const it of placed) if (it.box) draw(it);

    // caption as in the live ribbon: title above the photo's left edge, year below its right edge
    capEl.hidden = !caption;
    if (!caption) return;
    const w = caption.w;
    if (lastCap !== w) {
      lastCap = w; const t = websiteTitle(w), y = w.live.year || w.year || '';
      capTitle.textContent = t; capYear.textContent = y; capTitle.hidden = !t; capYear.hidden = !y;
      capTitle.style.width = Math.max(180, w.W * w.F) + 'px';   // final enlarged width from the first frame
    }
    if (arcMode) return;   // the phone shows no caption (CSS); lastCap still tracks the focused work
    // in the work's own frame, so the caption tilts with the work
    const gap = 16, pw = w.W * caption.s, ph = w.H * caption.s;
    const at = `translate3d(${caption.sx}px, ${caption.sy}px, 0) rotate(${caption.rot.toFixed(2)}deg)`;
    put(capCss, 't', capTitle, 'transform', `${at} translate(${-pw / 2}px, ${-ph / 2 - gap}px) translateY(-100%)`);
    put(capCss, 'y', capYear, 'transform', `${at} translate(${pw / 2}px, ${ph / 2 + gap}px) translateX(-100%)`);
    put(capCss, 'o', capEl, 'opacity', caption.h > 0.9 ? '1' : '0');
  }

  function draw(it) {
    const { w, box: b, a } = it, pv = pivotOf(w, a), sn = Math.sin(a * RAD);
    put(b, 't', b.el, 'transform', `translate3d(${it.sx - w.W / 2}px, ${it.sy - w.H / 2}px, 0) rotate(${it.rot.toFixed(2)}deg) scale(${it.s}) perspective(${P}px) ` +
      `translateX(${pv}px) rotateY(${a}deg) translateX(${-pv}px) translateZ(${-w.D / 2}px)`);
    // face darkens a little as it turns; side edges darken when seen edge-on
    put(b, 'sf', b.shade.front, 'opacity', (0.14 * Math.abs(sn)).toFixed(2));
    put(b, 'sl', b.shade.left, 'opacity', (0.4 * (1 - Math.max(0, sn))).toFixed(2));
    put(b, 'sr', b.shade.right, 'opacity', (0.4 * (1 - Math.max(0, -sn))).toFixed(2));
    // depth fade: the far edge of a sharply turned work goes slightly transparent; gone when it faces us.
    // Quantised so the mask is rewritten only when the step changes (cheap: one gradient per face).
    const k = Math.round(DEPTH_FADE * Math.abs(sn) * 40) / 40, dir = a < 0 ? 'left' : 'right';
    const fk = k ? dir + k : '';
    if (b.fade !== fk) {
      b.fade = fk;
      const m = k ? `linear-gradient(to ${dir}, #000 ${DEPTH_FADE_FROM}%, rgba(0,0,0,${(1 - k).toFixed(3)}))` : '';
      for (const f of [b.faces.front, b.faces.top, b.faces.bottom]) { f.style.webkitMaskImage = m; f.style.maskImage = m; }
      // the visible side edge is at the far end: it takes the far-end opacity
      b.faces.left.style.opacity = a < 0 ? String(1 - k) : '';
      b.faces.right.style.opacity = a > 0 ? String(1 - k) : '';
    }
    put(b, 'z', b.el, 'zIndex', String(it.h > 0.01 ? 3000 + Math.round(it.h * 100) : 1000 - Math.round(offCentre(it))));
  }

  // ---- input ----
  // computer: keep the native scroll runway centred when idle; keys of items shift by whole cycles
  function recenter() {
    if (arcMode || !rb || (rb.pos > RUNWAY * 0.2 && rb.pos < RUNWAY * 0.8)) return;
    const cycles = Math.round((RUNWAY / 2 - rb.pos) / rb.cycle), dk = cycles * rb.works.length;
    setPos(rb.pos + cycles * rb.cycle); if (rb.target !== null) rb.target += cycles * rb.cycle;
    for (const m of [rb.assigned, rb.focus]) { const e = [...m]; m.clear(); e.forEach(([k, v]) => m.set(k + dk, v)); }
    if (rb.hoverKey !== null) rb.hoverKey += dk;
  }
  let idle = 0;
  gallery.addEventListener('scroll', () => {
    if (arcMode) return;
    // our own writes (wheel glide, drag) are ignored; a real native scroll (touch, trackpad) moves the ribbon
    if (rb && rb.target === null && !drag && Math.abs(gallery.scrollLeft - rb.pos) >= 1) rb.pos = gallery.scrollLeft;
    clearTimeout(idle); idle = setTimeout(recenter, 200);
  }, { passive: true });
  // wheel and arrow keys glide to a target instead of jumping
  gallery.addEventListener('wheel', e => {
    if (!rb) return;
    const vert = Math.abs(e.deltaY) > Math.abs(e.deltaX);
    // computer: the vertical wheel moves it (horizontal goes to the native scroll); phone: either axis
    const d = arcMode ? (vert ? e.deltaY : e.deltaX) : (vert ? e.deltaY : 0);
    if (!d) return;
    nudge(d * wheelPx(e, 40)); e.preventDefault();
  }, { passive: false });
  gallery.addEventListener('keydown', e => {
    if (!rb || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    nudge((e.key === 'ArrowRight' ? 1 : -1) * (rb.works[0].W + GAP)); e.preventDefault();
  });
  function glide(dt) {
    if (!rb || rb.target === null) return;
    const d = rb.target - rb.pos;
    if (Math.abs(d) < 0.05) { setPos(rb.target); rb.target = null; } else setPos(rb.pos + d * (1 - Math.exp(-dt / WHEEL_EASE)));
  }
  // pointer: the mouse drags the ribbon; on the arc a finger turns it around the arc's centre, like a dial
  // (its distance from the centre is clamped, so a touch near the centre does not spin it)
  let downAt = null;
  const along = e => {
    if (!arcMode) return e.clientX;
    const { f, r } = arcAngle(e.clientX, e.clientY), k = Math.max(0.6, Math.min(1.3, r / arc.R)) * arc.R;
    let df = f - drag.f; if (df > Math.PI) df -= 2 * Math.PI; else if (df < -Math.PI) df += 2 * Math.PI;
    drag.f = f; drag.u += df * k; return drag.u;
  };
  gallery.addEventListener('pointerdown', e => {
    downAt = { x: e.clientX, y: e.clientY };
    if (!rb) return;
    rb.target = null;
    if (e.pointerType !== 'mouse') { mouse = null; if (!arcMode) return; }   // touch on the computer ribbon: native scroll
    drag = { s: rb.pos, f: arcMode ? arcAngle(e.clientX, e.clientY).f : 0, u: 0 };
    drag.u0 = along(e); drag.trail = [{ t: e.timeStamp, u: drag.u0 }];
    try { gallery.setPointerCapture(e.pointerId); } catch {}   // the pointer may already be gone
  });
  gallery.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') mouse = { x: e.clientX, y: e.clientY };
    if (!drag) return;
    const u = along(e);
    drag.trail.push({ t: e.timeStamp, u }); if (drag.trail.length > 6) drag.trail.shift();
    setPos(drag.s - (u - drag.u0));
  });
  gallery.addEventListener('pointerleave', () => { mouse = null; });
  const endDrag = e => {
    if (!drag) return;
    const tr = drag.trail, a = tr[0], z = tr[tr.length - 1], dt = Math.max(16, z.t - a.t);
    const v = (z.u - a.u) / dt;   // px per ms over the last few moves
    if (e.pointerType !== 'mouse') rb.target = rb.pos - v * 320;
    drag = null;
  };
  gallery.addEventListener('pointerup', endDrag);
  gallery.addEventListener('pointercancel', endDrag);

  // ---- menu, theme, About, contacts: the live gallery's behaviour (scripts/khech-gallery.js) ----
  document.documentElement.dataset.input = 'pointer';
  document.addEventListener('pointerdown', () => { document.documentElement.dataset.input = 'pointer'; }, true);
  document.addEventListener('keydown', e => {
    if (['Tab', 'Enter', ' ', 'Escape'].includes(e.key) || e.key.startsWith('Arrow')) document.documentElement.dataset.input = 'keyboard';
  }, true);
  const themeToggle = $('theme-toggle');
  function applyTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    themeToggle.setAttribute('aria-pressed', String(dark));
    themeToggle.setAttribute('aria-label', dark ? 'Switch to light background' : 'Switch to dark background');
  }
  applyTheme(document.documentElement.dataset.theme === 'dark');
  themeToggle.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme !== 'dark'));

  const artMenu = $('art-menu'), menuFilters = $('menu-filters'), menuContacts = $('menu-contacts'), menuAbout = $('menu-about');
  const about = $('about'), filterOptions = $('filter-options'), contactOptions = $('contact-options'), menuStatus = $('menu-status');
  let openMenu = null, availableOnly = false, selectedSeries = 'all', copySequence = 0;
  const selectedSizes = new Set(['L', 'M', 'S']);
  // the menu floats over the ribbon: its wheel still scrolls the ribbon
  artMenu.addEventListener('wheel', e => {
    if (e.ctrlKey) return; e.preventDefault();
    nudge((Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * wheelPx(e, 40));
  }, { passive: false });
  function setMenu(name) {
    openMenu = name; artMenu.dataset.open = name || '';
    menuFilters.setAttribute('aria-expanded', String(name === 'filters'));
    menuContacts.setAttribute('aria-expanded', String(name === 'contacts'));
    filterOptions.hidden = name !== 'filters'; contactOptions.hidden = name !== 'contacts';
    menuStatus.textContent = '';
  }
  menuFilters.addEventListener('click', () => setMenu(openMenu === 'filters' ? null : 'filters'));
  menuContacts.addEventListener('click', () => setMenu(openMenu === 'contacts' ? null : 'contacts'));
  const closingVeils = new Set();
  async function dismissVeil(dialog) {
    if (!dialog.open || closingVeils.has(dialog)) return; closingVeils.add(dialog);
    const backdrop = getComputedStyle(dialog, '::backdrop');
    dialog.style.setProperty('--about-veil-opacity', backdrop.opacity);
    dialog.style.setProperty('--about-blur', backdrop.backdropFilter || backdrop.webkitBackdropFilter);
    dialog.style.setProperty('--about-text-opacity', getComputedStyle(dialog.querySelector('.about-text')).opacity);
    dialog.classList.add('is-closing');
    if (!motion.matches) await Promise.all(dialog.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})));
    dialog.close(); dialog.classList.remove('is-closing'); closingVeils.delete(dialog);
  }
  menuAbout.addEventListener('click', () => { setMenu(null); about.showModal(); });
  const buyDialog = $('buy');
  [about, buyDialog].forEach(dialog => {
    dialog.addEventListener('click', e => { if (e.target.closest('a')) return; e.preventDefault(); e.stopPropagation(); dismissVeil(dialog); });
    dialog.addEventListener('cancel', e => { e.preventDefault(); dismissVeil(dialog); });
  });
  document.addEventListener('click', e => {
    if (!openMenu || artMenu.contains(e.target)) return;
    setMenu(null); e.preventDefault(); e.stopPropagation();
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && openMenu) {
      const opener = openMenu === 'filters' ? menuFilters : menuContacts;
      setMenu(null); opener.focus({ preventScroll: true }); e.preventDefault();
    }
  });
  function applyFilters() {
    const keepId = lastCap?.id;
    works = allWorks.filter(({ live: w }) =>
      (!availableOnly || (!w.sold && priceOf(w))) &&
      (selectedSizes.has(w.sizeCategory) || (w.sizeCategory == null && selectedSizes.size === 3)) &&
      (selectedSeries === 'all' || w.series === selectedSeries));
    rebuild(keepId);
  }
  filterOptions.addEventListener('click', e => {
    const sb = e.target.closest('[data-series]');
    if (sb) {
      selectedSeries = sb.dataset.series;
      filterOptions.querySelectorAll('[data-series]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.series === selectedSeries)));
      applyFilters(); return;
    }
    const b = e.target.closest('[data-filter]'); if (!b) return;
    const v = b.dataset.filter;
    if (v === 'available') availableOnly = !availableOnly;
    else if (selectedSizes.has(v)) selectedSizes.delete(v); else selectedSizes.add(v);
    b.setAttribute('aria-pressed', String(v === 'available' ? availableOnly : selectedSizes.has(v)));
    applyFilters();
  });
  function copyEmailFallback() {
    const field = document.createElement('textarea');
    field.value = EMAIL; field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;pointer-events:none';
    document.body.append(field); field.focus({ preventScroll: true }); field.select();
    field.setSelectionRange(0, field.value.length);
    const copied = document.execCommand('copy'); field.remove();
    $('contact-email').focus({ preventScroll: true });
    return copied;
  }
  $('contact-email').addEventListener('click', async () => {
    const seq = ++copySequence; let copied = false;
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) { await navigator.clipboard.writeText(EMAIL); copied = true; }
      else copied = copyEmailFallback();
    } catch { copied = copyEmailFallback(); }
    if (seq === copySequence && openMenu === 'contacts') menuStatus.textContent = copied ? 'email copied' : 'select and copy: ' + EMAIL;
  });

  // ---- viewer: the live gallery's full-size view, views and info (scripts/khech-gallery.js) ----
  // Unlike the live gallery, a chosen view is shown only here: the ribbon keeps the work's main photo.
  const viewer = $('viewer'), viewerImage = $('viewer-image'), viewNav = $('viewer-views'), viewerInfo = $('viewer-info');
  let viewerWork = null, viewerView = null, viewerAnimation = null, closingViewer = false, viewerSequence = 0;
  let controlAnimations = [], hasViewerHistory = false, viewerWheelTotal = 0, viewerTouch = null, suppressViewerClickUntil = 0;
  const viewsOf = w => (w.live.views?.length ? w.live.views : [{ id: w.id, image: w.front, preview: w.frontPreview || w.front, width: w.aspect * 1000, height: 1000 }]);
  // One frame for every work: the main view's width is a share of the frame by size category (no category: M),
  // and the frame is as tall as the tallest of them. Info and view thumbnails keep their places around it.
  const VIEW_SCALE = { S: .6, M: .85, L: 1 };
  const viewScale = w => VIEW_SCALE[w.live.sizeCategory] ?? VIEW_SCALE.M;
  const ratioOf = v => v.width / v.height;
  const frameTall = Math.max(...allWorks.map(w => viewScale(w) / ratioOf(viewsOf(w)[0])));
  let infoKey = '', infoMax = null;

  // the work's on-screen front photo nearest the centre: where the viewer opens from and returns to
  function photoRect(w) {
    let best = null;
    for (const it of rb?.placed ?? []) if (it.w === w && it.box && (!best || offCentre(it) < offCentre(best))) best = it;
    return best ? best.box.faces.front.getBoundingClientRect() : null;
  }
  // the work under a click: inside its turned outline and its height
  function itemAt(x, y) {
    let hit = null;
    for (const it of rb?.placed ?? []) {
      // the click in the work's own frame (it may be tilted along the arc)
      const r = -it.rot * RAD, dx = x - it.sx, dy = y - it.sy;
      const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
      if (lx < -it.ext[0] || lx > it.ext[1] || Math.abs(ly) > it.w.H * it.s / 2) continue;
      if (!hit || it.h > hit.h) hit = it;
    }
    return hit;
  }
  function renderWorkInfo(w = viewerWork) {
    const L = w.live, title = $('viewer-title'), t = websiteTitle(w);
    title.textContent = t; title.hidden = !t;
    $('viewer-series').textContent = L.series || '';
    const rows = [[L.year || w.year, L.location].filter(Boolean).join(' · '),
      L.dimensionsCm?.length ? L.dimensionsCm.join('×') + ' cm' : ''].filter(Boolean);
    const meta = $('viewer-meta'); meta.replaceChildren();
    rows.forEach(v => { const r = document.createElement('p'); r.textContent = v; meta.append(r); });
    const price = priceOf(L);
    if (L.sold || price) {
      const sale = document.createElement('p');
      sale.className = 'viewer-price' + (L.sold ? ' is-sold' : '');
      sale.textContent = L.sold ? 'sold' : price;
      if (!L.sold) {
        const buy = document.createElement('button');
        buy.type = 'button'; buy.className = 'viewer-buy'; buy.textContent = 'buy';
        buy.addEventListener('click', openBuy); sale.append(buy);
      }
      meta.append(sale);
    }
  }
  function openBuy() {
    const t = websiteTitle(viewerWork);
    $('buy-title').textContent = t ? `“${t}”` : 'this painting';
    const subject = 'Buying ' + (t ? `“${t}”` : 'a painting') + ` (${viewerWork.id})`;
    $('buy-email').href = `mailto:${EMAIL}?subject=` + encodeURIComponent(subject);
    buyDialog.showModal();
  }
  // the largest info block of any work, so the frame stays put from work to work
  function infoExtent() {
    const key = `${viewer.dataset.infoLayout} ${viewerInfo.style.maxWidth}`;
    if (key !== infoKey) {
      infoMax = { width: 0, height: 0 };
      for (const w of allWorks) {
        renderWorkInfo(w);
        infoMax.width = Math.max(infoMax.width, viewerInfo.offsetWidth); infoMax.height = Math.max(infoMax.height, viewerInfo.offsetHeight);
      }
      renderWorkInfo(); infoKey = key;
    }
    return infoMax;
  }
  // the thumbnails' place is kept even for a work with one view
  function navExtent() {
    const empty = viewNav.hidden;
    if (empty) { viewNav.style.visibility = 'hidden'; viewNav.hidden = false; }
    const size = { width: viewNav.offsetWidth, height: viewNav.offsetHeight };
    if (empty) { viewNav.hidden = true; viewNav.style.visibility = ''; }
    return size;
  }
  function fitViewerImage() {
    if (!viewerView) return;
    const width = viewer.clientWidth, height = viewer.clientHeight, portrait = height > width;
    viewer.dataset.viewsLayout = portrait ? 'bottom' : 'side';
    viewer.dataset.infoLayout = portrait ? 'top' : 'side';
    const pad = getComputedStyle(viewer);
    const left = parseFloat(pad.paddingLeft), right = parseFloat(pad.paddingRight), top = parseFloat(pad.paddingTop), bottom = parseFloat(pad.paddingBottom);
    const aw = width - left - right, ah = height - top - bottom;
    viewerInfo.style.width = 'max-content'; viewerInfo.style.maxWidth = `${aw}px`;
    viewNav.style.maxHeight = `${ah}px`; viewNav.style.maxWidth = `${aw}px`;
    const info = infoExtent(), nav = navExtent(), infoHeight = viewerInfo.offsetHeight;
    const phone = width <= 600, gapAbove = phone ? 16 : 32, gapBelow = phone ? 14 : 24;   // phone: tighter, for larger works
    // the frame (fw × fh) holds the tallest work; this work's main view sits in its centre, other views as tall as it
    let fw, fh, fl, ft;
    if (portrait) {
      const above = info.height + gapAbove, below = nav.height + gapBelow;
      fw = Math.max(1, Math.min(aw, (ah - above - below) / frameTall)); fh = fw * frameTall;
      const compTop = top + Math.max(0, (ah - above - fh - below) / 2);
      fl = left + (aw - fw) / 2; ft = compTop + above;
    } else {
      const reserved = 2 * Math.max(nav.width + 56, info.width + 44);
      fw = Math.max(1, Math.min(aw - reserved, ah / frameTall)); fh = fw * frameTall;
      fl = left + (aw - fw) / 2; ft = top + Math.max(0, (ah - fh) / 2);
      viewerInfo.style.left = `${fl + fw + 44}px`;
      viewerInfo.style.top = `${Math.max(top, Math.min(ft + fh - infoHeight - 24, height - bottom - infoHeight))}px`;
    }
    const mainWidth = fw * viewScale(viewerWork), mainHeight = mainWidth / ratioOf(viewsOf(viewerWork)[0]), ratio = ratioOf(viewerView);
    let ih = mainHeight, iw = ih * ratio;
    if (iw > (portrait ? aw : fw)) { iw = portrait ? aw : fw; ih = iw / ratio; }
    if (portrait) {
      // the info block sits on the main view: its left edge, and the gap a full-height work has above it
      const infoLeft = fl + (fw - mainWidth) / 2;
      viewerInfo.style.left = `${infoLeft}px`; viewerInfo.style.maxWidth = `${width - right - infoLeft}px`;
      viewerInfo.style.top = `${ft + (fh - mainHeight) / 2 - gapAbove - viewerInfo.offsetHeight}px`;
    }
    Object.assign(viewerImage.style, { width: `${iw}px`, height: `${ih}px`, left: `${fl + (fw - iw) / 2}px`, top: `${ft + (fh - ih) / 2}px` });
    if (!viewNav.hidden) {
      viewNav.style.left = portrait ? `${Math.max(left, Math.min(fl + fw / 2 - nav.width / 2, width - right - nav.width))}px`
        : `${Math.max(left, fl - nav.width - 56)}px`;
      viewNav.style.top = portrait ? `${ft + (fh + mainHeight) / 2 + gapBelow}px`   // just under the main view
        : `${Math.max(top, Math.min(ft + (fh - nav.height) / 2, height - bottom - nav.height))}px`;
    }
  }
  function thumbnailTransform(t, f) {
    return `translate(${t.left + t.width / 2 - f.left - f.width / 2}px, ${t.top + t.height / 2 - f.top - f.height / 2}px) scale(${t.width / f.width})`;
  }
  function showViewerPhoto(view, animate = false) {
    const seq = ++viewerSequence;
    resetZoom(); viewerAnimation?.cancel(); viewerAnimation = null;
    viewerView = view; viewerImage.src = view.preview || view.image;
    viewerImage.alt = websiteTitle(viewerWork) || viewerWork.id;
    fitViewerImage();
    if (animate && !motion.matches) viewerAnimation = viewerImage.animate([{ opacity: .7, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out', fill: 'both' });
    const full = new Image(); full.src = view.image;
    full.decode().then(() => { if (viewer.open && seq === viewerSequence && !closingViewer) viewerImage.src = full.src; }).catch(() => {});
  }
  function chooseView(i) {
    const view = viewerWork && !closingViewer ? viewsOf(viewerWork)[i] : null; if (!view) return;
    [...viewNav.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    showViewerPhoto(view, true);
  }
  function renderViewThumbnails() {
    const views = viewsOf(viewerWork), multiple = views.length > 1;
    viewNav.hidden = !multiple; viewNav.replaceChildren();
    if (!multiple) return;
    views.forEach((view, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'view-thumb';
      b.setAttribute('aria-label', i === 0 ? 'Main view' : `View ${i + 1}`);
      b.setAttribute('aria-pressed', String(i === 0));
      const img = new Image(); img.src = view.preview || view.image; img.alt = ''; img.draggable = false;
      b.append(img); b.addEventListener('click', () => chooseView(i)); viewNav.append(b);
    });
  }
  function fadeViewerControls(visible) {
    const els = [viewerInfo, viewNav].filter(e => !e.hidden);
    const starts = els.map(e => visible ? 0 : Number(getComputedStyle(e).opacity));
    controlAnimations.forEach(a => a.cancel()); controlAnimations = [];
    if (motion.matches) return;
    controlAnimations = els.map((e, i) => e.animate([{ opacity: starts[i] }, { opacity: visible ? 1 : 0 }],
      { duration: visible ? 220 : 160, easing: visible ? 'ease-out' : 'ease-in', fill: 'both' }));
  }
  // bring a work to the ribbon centre (nearest repeat), so it is the focused one behind the viewer
  function centreOn(w) {
    if (!rb) return;
    const c = rb.pos + span / 2, base = Math.round((c - w.c) / rb.cycle) * rb.cycle + w.c;
    rb.target = null; setPos(base - span / 2); mouse = null; rb.hoverKey = null;
  }
  function openWork(it) {
    if (viewer.open || closingViewer) return;
    setMenu(null); viewerWheelTotal = 0; viewerTouch = null; suppressViewerClickUntil = 0;
    viewerWork = it.w;
    const origin = it.box.faces.front.getBoundingClientRect();
    renderWorkInfo(); renderViewThumbnails();
    viewer.classList.remove('is-closing'); viewer.showModal();
    showViewerPhoto(viewsOf(viewerWork)[0]);
    const dest = viewerImage.getBoundingClientRect();
    if (!motion.matches) viewerAnimation = viewerImage.animate([{ transform: thumbnailTransform(origin, dest) }, { transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(.22,.7,.2,1)', fill: 'both' });
    fadeViewerControls(true);
    centreOn(viewerWork);
    history.pushState({ artViewer: true }, '', location.href); hasViewerHistory = true;
  }
  async function dismissViewer() {
    if (!viewer.open || closingViewer) return;
    if (zoomed()) resetZoom();   // only then: an opening animation still running is where the close starts
    closingViewer = true;
    const from = getComputedStyle(viewerImage).transform;
    viewerAnimation?.cancel();
    const full = viewerImage.getBoundingClientRect();
    viewer.classList.add('is-closing'); fadeViewerControls(false);
    const back = photoRect(viewerWork);
    if (!motion.matches && back) {
      // the ribbon keeps the main photo: the closing view shrinks into that frame
      const r = viewerView.width / viewerView.height, w = Math.min(back.width, back.height * r), h = w / r;
      const into = { left: back.left + (back.width - w) / 2, top: back.top + (back.height - h) / 2, width: w, height: h };
      viewerAnimation = viewerImage.animate([{ transform: from }, { transform: thumbnailTransform(into, full) }],
        { duration: 220, easing: 'cubic-bezier(.4,0,.8,.3)', fill: 'both' });
      await viewerAnimation.finished.catch(() => {});
    }
    viewer.close();
    controlAnimations.forEach(a => a.cancel()); controlAnimations = [];
    viewerAnimation?.cancel(); viewerAnimation = null;
    viewer.classList.remove('is-closing');
    viewerWork = null; viewerView = null; closingViewer = false;
    gallery.focus({ preventScroll: true });
  }
  function requestClose() { if (closingViewer) return; if (hasViewerHistory) history.back(); else dismissViewer(); }
  function stepViewer(dir) {
    const list = works;
    if (!viewer.open || closingViewer || list.length < 2) return;
    const i = list.indexOf(viewerWork);
    viewerWork = list[(i + dir + list.length) % list.length];
    centreOn(viewerWork);
    renderWorkInfo(); renderViewThumbnails(); showViewerPhoto(viewsOf(viewerWork)[0]);
  }
  // ---- zoom: pinch, double tap (one click with a mouse) and drag the photo; the wheel is idle while zoomed ----
  const ZOOM = 2.5, ZOOM_MAX = 4;
  let zoom = { s: 1, x: 0, y: 0 }, pointers = new Map(), pinch = null, pan = null, lastTap = null, lastPointer = '';
  const zoomed = () => zoom.s > 1.01;
  function applyZoom(animate = false) {
    // an opening or view animation's fill would hold the transform over the zoom until the next drag
    if (zoom.s !== 1) { viewerAnimation?.cancel(); viewerAnimation = null; }
    viewerImage.style.transition = animate && !motion.matches ? 'transform 260ms cubic-bezier(.22,.7,.2,1)' : '';
    viewerImage.style.transform = zoom.s === 1 ? '' : `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`;
    if (viewer.classList.contains('is-zoomed') !== zoomed()) { viewer.classList.toggle('is-zoomed', zoomed()); fadeViewerControls(!zoomed()); }
  }
  // keep a zoomed photo over the screen: a larger side covers it edge to edge, a smaller one stays inside
  function clampZoom() {
    zoom.s = Math.min(ZOOM_MAX, Math.max(1, zoom.s));
    if (zoom.s === 1) { zoom.x = zoom.y = 0; return; }
    const axis = (t, start, size, screen) => {
      const c = start + size / 2, half = size * zoom.s / 2, a = screen - c - half, b = half - c;
      return Math.min(Math.max(a, b), Math.max(Math.min(a, b), t));
    };
    zoom.x = axis(zoom.x, viewerImage.offsetLeft, viewerImage.offsetWidth, viewer.clientWidth);
    zoom.y = axis(zoom.y, viewerImage.offsetTop, viewerImage.offsetHeight, viewer.clientHeight);
  }
  // scale to s, keeping the photo's point under (px, py) in place
  function zoomAt(px, py, s, animate) {
    const cx = viewerImage.offsetLeft + viewerImage.offsetWidth / 2, cy = viewerImage.offsetTop + viewerImage.offsetHeight / 2, k = s / zoom.s;
    zoom = { s, x: px - cx - (px - cx - zoom.x) * k, y: py - cy - (py - cy - zoom.y) * k };
    clampZoom(); applyZoom(animate);
  }
  function resetZoom(animate = false) {
    pointers.clear(); pinch = pan = lastTap = null; viewer.classList.remove('is-panning');
    zoom = { s: 1, x: 0, y: 0 }; applyZoom(animate);
  }
  const toggleZoom = (x, y) => (zoomed() ? resetZoom(true) : zoomAt(x, y, ZOOM, true));
  const pinchOf = () => {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  viewer.addEventListener('pointerdown', e => {
    lastPointer = e.pointerType;
    if (!viewer.open || closingViewer || e.target.closest('#viewer-views, #viewer-info, button')) return;
    if (e.pointerType === 'mouse' && (e.button !== 0 || !zoomed())) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, onPhoto: e.target === viewerImage, many: pointers.size > 0 });
    viewerAnimation?.cancel(); viewerAnimation = null; viewerImage.style.transition = '';
    try { e.target.setPointerCapture(e.pointerId); } catch {}   // on the target: a tap's click still lands on the photo
    if (pointers.size === 2) { pan = null; const m = pinchOf(); pinch = { d: m.d, x: m.x, y: m.y, s0: zoom.s, x0: zoom.x, y0: zoom.y }; for (const p of pointers.values()) p.many = true; }
    else if (pointers.size === 1 && zoomed()) { pan = { x: e.clientX - zoom.x, y: e.clientY - zoom.y }; viewer.classList.add('is-panning'); }
  });
  viewer.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId); if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pinch && pointers.size >= 2) {
      const now = pinchOf(), s = Math.min(ZOOM_MAX, Math.max(1, pinch.s0 * now.d / pinch.d));
      const cx = viewerImage.offsetLeft + viewerImage.offsetWidth / 2, cy = viewerImage.offsetTop + viewerImage.offsetHeight / 2;
      // the photo point under the fingers' first midpoint follows the midpoint
      zoom = { s, x: now.x - cx - (pinch.x - cx - pinch.x0) * s / pinch.s0, y: now.y - cy - (pinch.y - cy - pinch.y0) * s / pinch.s0 };
      clampZoom(); applyZoom();
    } else if (pan) {
      zoom.x = e.clientX - pan.x; zoom.y = e.clientY - pan.y; clampZoom(); applyZoom();
    }
  });
  function pointerEnd(e) {
    const p = pointers.get(e.pointerId); if (!p) return;
    pointers.delete(e.pointerId);
    const moved = Math.hypot(p.x - p.x0, p.y - p.y0) > 10;
    if (moved || p.many) suppressViewerClickUntil = performance.now() + 400;
    if (pointers.size < 2) pinch = null;
    const rest = [...pointers.values()][0];
    pan = rest && zoomed() ? { x: rest.x - zoom.x, y: rest.y - zoom.y } : null;
    if (!pan) viewer.classList.remove('is-panning');
    // a double tap on the photo (touch; a mouse zooms with one click)
    if (e.type !== 'pointerup' || e.pointerType === 'mouse' || moved || p.many || !p.onPhoto) return;
    const t = performance.now();
    if (lastTap && t - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40) {
      lastTap = null; suppressViewerClickUntil = t + 400; toggleZoom(p.x, p.y);
    } else lastTap = { t, x: p.x, y: p.y };
  }
  viewer.addEventListener('pointerup', pointerEnd);
  viewer.addEventListener('pointercancel', pointerEnd);
  viewer.addEventListener('gesturestart', e => e.preventDefault());   // Safari: no page zoom over the viewer
  gallery.addEventListener('click', e => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;   // a drag, not a click
    const it = itemAt(e.clientX, e.clientY); if (it?.box) openWork(it);
  });
  gallery.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const pl = rb?.placed ?? [];
    const it = pl.find(p => p.key === rb.hoverKey) ?? pl.reduce((a, b) => (offCentre(b) < offCentre(a) ? b : a), pl[0]);
    if (it?.box) { e.preventDefault(); openWork(it); }
  });
  viewer.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const next = ['ArrowRight', 'ArrowDown'].includes(e.key), prev = ['ArrowLeft', 'ArrowUp'].includes(e.key);
    if (!next && !prev) return; e.preventDefault(); stepViewer(next ? 1 : -1);
  });
  viewer.addEventListener('touchstart', e => {
    viewerTouch = e.touches.length === 1 && !zoomed() && !e.target.closest('#viewer-views, #viewer-info, button') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  viewer.addEventListener('touchmove', e => {
    if (e.touches.length > 1 || zoomed()) { viewerTouch = null; e.preventDefault(); return; }   // pinch and drag move the photo, not the page
    if (!viewerTouch) return;
    const dx = e.touches[0].clientX - viewerTouch.x, dy = e.touches[0].clientY - viewerTouch.y;
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) e.preventDefault();
  }, { passive: false });
  viewer.addEventListener('touchend', e => {
    const st = viewerTouch; viewerTouch = null;
    if (!st || e.touches.length || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - st.x, dy = e.changedTouches[0].clientY - st.y;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    suppressViewerClickUntil = performance.now() + 500; stepViewer(dx < 0 ? -1 : 1);
  }, { passive: true });
  viewer.addEventListener('touchcancel', () => { viewerTouch = null; }, { passive: true });
  viewer.addEventListener('wheel', e => {
    if (!viewer.open || closingViewer || e.ctrlKey || e.target.closest('#viewer-views')) return;
    e.preventDefault(); if (zoomed()) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? viewer.clientHeight : 1;
    if (Math.sign(d) !== Math.sign(viewerWheelTotal)) viewerWheelTotal = 0;
    viewerWheelTotal += d * unit;
    if (Math.abs(viewerWheelTotal) < 40) return;
    stepViewer(Math.sign(viewerWheelTotal)); viewerWheelTotal = 0;
  }, { passive: false });
  viewer.addEventListener('cancel', e => { e.preventDefault(); if (zoomed()) resetZoom(true); else requestClose(); });
  viewer.addEventListener('click', e => {
    if (performance.now() < suppressViewerClickUntil) { e.preventDefault(); return; }
    if (e.target === viewerImage && lastPointer === 'mouse') { toggleZoom(e.clientX, e.clientY); return; }   // a mouse zooms with one click
    if (e.target.closest('#viewer-image, #viewer-info, button')) return;
    if (zoomed()) resetZoom(true); else requestClose();
  });
  addEventListener('popstate', () => { hasViewerHistory = false; dismissViewer(); });
  addEventListener('resize', () => { if (viewer.open) { viewerAnimation?.cancel(); viewerAnimation = null; resetZoom(); fitViewerImage(); } });
  document.fonts?.addEventListener('loadingdone', () => { infoKey = ''; if (viewer.open) fitViewerImage(); });

  // ---- start ----
  // (re)build the ribbon and place keepId (else the default first work) at the centre
  function rebuild(keepId) {
    arcMode = isArcMode(); mode = arcMode ? MODES.phone : MODES.desk;
    document.body.classList.toggle('arc-mode', arcMode);
    rb = works.length ? { works, pos: 0, target: null, cycle: 1, plateau: 0, ramp: 0, centre: null,
      focus: new Map(), assigned: new Map(), placed: [], hoverKey: null } : null;
    lastCap = null; mouse = null; drag = null;
    for (const b of boxes) { b.shown = false; b.el.style.visibility = 'hidden'; }
    layout();
    runway.style.width = arcMode ? '100%' : RUNWAY + 'px';
    if (!rb) return;
    const keep = works.find(w => w.id === keepId) ?? works.find(w => w.id === 'STR-TBS-24-01') ?? works[0];
    setPos(Math.round(RUNWAY / 2 / rb.cycle) * rb.cycle + keep.c - span / 2);
  }
  // keep the focused (else the centre) work across a resize
  let resizeFrame = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => rebuild(lastCap?.id ?? rb?.centre?.id));
  });
  rebuild();
  let last = 0;
  (function frame(t) {
    const dt = last ? Math.min(40, t - last) : 0; last = t;
    glide(dt); render(dt);
    requestAnimationFrame(frame);
  })(performance.now());
})();
