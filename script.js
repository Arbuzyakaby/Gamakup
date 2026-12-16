/* Gamakup — hammock renderer, catalog, quiz, comparison, hang calculator, order form */
(() => {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const C = {
    indigo: '#1E2A5E',
    indigoSoft: '#46528A',
    lotus: '#C8456A',
    lotusLight: '#F0B7C6',
    turmeric: '#E8B23A',
    jade: '#2F7A68',
    paper: '#F6F9F6',
    cotton: '#A8834B',
    cottonDark: '#8C6A37',
    wood: '#8A5A33',
    woodLight: '#C9A36B',
    linen: '#E9DFC8',
    cranberry: '#B3262E',
  };

  /* Where to send orders. Put a form backend URL here (Formspree, Getform,
     your own API…) or into data-endpoint on #order-form. */
  const ORDER_ENDPOINT = '';

  const make = (tag, attrs = {}, parent) => {
    const node = document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  };
  const r1 = (n) => Math.round(n * 10) / 10;
  const pt = (p) => `${r1(p[0])} ${r1(p[1])}`;

  /* ---------- Animation loop: only runs while something moves ---------- */
  const loop = {
    active: new Set(),
    last: 0,
    raf: 0,
    wake(h) {
      this.active.add(h);
      if (!this.raf) {
        this.last = performance.now();
        this.raf = requestAnimationFrame((t) => this.tick(t));
      }
    },
    tick(now) {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      const t = now / 1000;
      for (const h of this.active) {
        if (!h.step(dt)) this.active.delete(h);
        h.render(t);
      }
      this.raf = this.active.size ? requestAnimationFrame((n) => this.tick(n)) : 0;
    },
  };

  /* ---------- Hammock ----------
     The bed is a surface P(u, v): u runs ring to ring, v runs across the bed
     (0 = far edge, 1 = near edge). A net is drawn as two families of
     diagonals over a (u, v) grid, which gives the diamond mesh. */
  class Hammock {
    constructor(svg, style, layout, { fit = false, sway = false, hitArea = svg } = {}) {
      this.svg = svg;
      this.s = style;
      this.layout = layout;
      this.fit = fit;
      this.swayOn = sway;
      this.visible = true;

      this.dent = 0;
      this.vel = 0;
      this.target = 0;
      this.pu = 0.5;
      this.puTarget = 0.5;

      this.mount();

      hitArea.addEventListener('pointermove', (e) => this.onPointer(e, 1));
      hitArea.addEventListener('pointerdown', (e) => this.onPointer(e, 1.35));
      hitArea.addEventListener('pointerleave', () => this.release());
      hitArea.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') this.release(); });
      hitArea.addEventListener('pointercancel', () => this.release());

      this.resize();
      if (this.swayOn && !reduceMotion.matches) loop.wake(this);
    }

    /* All of the hammock lives in one group at the bottom of the svg, so other
       drawings (dimension lines, labels) can sit on top and survive restyle(). */
    mount() {
      if (this.root) this.root.remove();
      this.root = make('g', { class: 'hammock' });
      this.svg.insertBefore(this.root, this.svg.firstChild);
      this.g = {};
      for (const name of ['shadow', 'frame', 'ropes', 'bed', 'net', 'edge', 'bars', 'tassels', 'rings']) {
        this.g[name] = make('g', { class: `h-${name}` }, this.root);
      }
      this.buildStatic();
    }

    /* Swap colours and/or layout, e.g. for a colour variant or another model. */
    restyle(style, layout) {
      this.s = style;
      if (layout) this.layout = layout;
      this.mount();
      this.resize();
    }

    buildStatic() {
      const s = this.s;
      this.el = {
        shadow: make('ellipse', { fill: s.shadow || C.indigo, opacity: s.shadowOpacity ?? 0.1 }, this.g.shadow),
        frame: make('path', { fill: 'none', stroke: s.frame || 'none', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, this.g.frame),
        posts: make('path', { fill: 'none', stroke: s.post || 'none', 'stroke-width': 14, 'stroke-linecap': 'round' }, this.g.frame),
        ropes: make('path', { fill: 'none', stroke: s.rope || s.cord, 'stroke-width': s.ropeWidth || 1.6, 'stroke-linecap': 'round' }, this.g.ropes),
        netA: make('path', { fill: 'none', stroke: s.cord, 'stroke-width': s.cordWidth || 1.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, this.g.net),
        netB: make('path', { fill: 'none', stroke: s.cord, 'stroke-width': s.cordWidth || 1.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: 0.92 }, this.g.net),
        edge: make('path', { fill: 'none', stroke: s.edge || s.cord, 'stroke-width': s.edgeWidth || 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, this.g.edge),
        bars: make('path', { fill: 'none', stroke: s.bars || 'none', 'stroke-width': 7, 'stroke-linecap': 'round' }, this.g.bars),
        tassels: make('path', { fill: 'none', stroke: s.tassel || 'none', 'stroke-width': s.tasselWidth || 1.6, 'stroke-linecap': 'round', opacity: 0.9 }, this.g.tassels),
        ringL: make('circle', { fill: 'none', stroke: s.ring || s.cord, 'stroke-width': 3 }, this.g.rings),
        ringR: make('circle', { fill: 'none', stroke: s.ring || s.cord, 'stroke-width': 3 }, this.g.rings),
      };
      // Fabric: far wall, then its shading, then the near wall over it
      if (s.bands) {
        const layer = () => s.bands.map((b) => make('path', { fill: b.c }, this.g.bed));
        this.bandBack = layer();
        this.shadeEl = make('path', { fill: C.indigo, opacity: 0.18 }, this.g.bed);
        this.threadBack = make('path', { fill: 'none', stroke: s.thread || 'none', 'stroke-width': 1.2, opacity: 0.55 }, this.g.bed);
        this.ornBack = make('path', { fill: s.ornament ? s.ornament.c : 'none', 'fill-rule': 'evenodd' }, this.g.bed);
        this.bandFront = layer();
        this.threadFront = make('path', { fill: 'none', stroke: s.thread || 'none', 'stroke-width': 1.2, opacity: 0.7 }, this.g.bed);
        this.ornFront = make('path', { fill: s.ornament ? s.ornament.c : 'none', 'fill-rule': 'evenodd' }, this.g.bed);
        // keep the shade above the far-wall ornament
        this.g.bed.insertBefore(this.ornBack, this.shadeEl);
      }
    }

    resize() {
      if (this.fit) {
        const r = this.svg.getBoundingClientRect();
        this.W = Math.max(1, r.width);
        this.H = Math.max(1, r.height);
        this.svg.setAttribute('viewBox', `0 0 ${r1(this.W)} ${r1(this.H)}`);
      } else {
        const vb = this.svg.viewBox.baseVal;
        this.W = vb.width;
        this.H = vb.height;
      }
      this.L = this.layout(this.W, this.H);
      const span = this.L.x1 - this.L.x0;
      this.nu = Math.max(14, Math.round(span / (this.L.cell || 26) / 2) * 2);
      this.nv = this.L.nv || 10;
      this.render(performance.now() / 1000);
    }

    toSvg(e) {
      const m = this.svg.getScreenCTM();
      if (!m) return null;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      return [p.x, p.y];
    }

    onPointer(e, strength) {
      const p = this.toSvg(e);
      if (!p) return;
      const { x0, x1 } = this.L;
      const U = (p[0] - x0) / (x1 - x0);
      if (U < 0.04 || U > 0.96) { this.release(); return; }
      const u = this.s.barsOn ? (U - 0.09) / 0.82 : U;
      const top = this.P(Math.min(1, Math.max(0, u)), 0, 0);
      const bottom = this.P(Math.min(1, Math.max(0, u)), 0.5, 0);
      const pad = this.H * 0.12;
      const near = p[1] > top[1] - pad && p[1] < bottom[1] + pad;
      this.puTarget = U;
      this.target = near ? strength : 0;
      loop.wake(this);
    }

    release() {
      this.target = 0;
      loop.wake(this);
    }

    /* Spring toward the target dent. Returns false once at rest. */
    step(dt) {
      const k = 70, c = 10;
      const acc = (this.target - this.dent) * k - this.vel * c;
      this.vel += acc * dt;
      this.dent += this.vel * dt;
      this.pu += (this.puTarget - this.pu) * Math.min(1, dt * 8);
      const settled = Math.abs(this.vel) < 0.002 && Math.abs(this.target - this.dent) < 0.002;
      const swaying = this.swayOn && !reduceMotion.matches && this.visible;
      return swaying || !settled;
    }

    kick(amount = 0.45) {
      this.vel = -amount * 4;
      this.pu = this.puTarget = 0.5;
      loop.wake(this);
    }

    /* Point on the bed. t drives the idle sway. */
    P(u, v, t) {
      const L = this.L, s = this.s;
      const sw = this.swayOn && !reduceMotion.matches;
      const a = sw ? Math.sin(t * 0.85) : 0;
      const b2 = sw ? Math.sin(t * 0.85 + 0.9) : 0;
      const bar = s.barsOn ? 0.09 : 0;
      const U = bar + u * (1 - 2 * bar);

      const x = L.x0 + (L.x1 - L.x0) * U;
      const ringY = L.y0 + (L.y1 - L.y0) * U;
      const sag = L.sag * (1 + 0.04 * b2);
      const yc = ringY + sag * Math.sin(Math.PI * U);

      const w = s.barsOn
        ? L.width * (0.78 + 0.22 * Math.sin(Math.PI * u))
        : L.width * Math.pow(Math.sin(Math.PI * u), 0.72);
      const sv = 2 * v - 1;
      const belly = 1 - sv * sv;
      const persp = (s.persp ?? 0.26) + 0.08 * a;
      const depth = s.depth ?? 0.34;

      const dent = this.dent * L.dentDepth
        * Math.exp(-(((U - this.pu) / 0.15) ** 2))
        * (0.45 + 0.55 * belly) * Math.sin(Math.PI * U);

      return [
        x + sv * w * (s.skew ?? 0.04) + a * w * 0.02 * Math.sin(Math.PI * U),
        yc + sv * w * 0.5 * persp + belly * w * depth + dent,
      ];
    }

    render(t) {
      const L = this.L, s = this.s, el = this.el;
      const nu = this.nu, nv = this.nv;

      // Grid
      const grid = [];
      for (let i = 0; i <= nu; i++) {
        const row = [];
        for (let j = 0; j <= nv; j++) row.push(this.P(i / nu, j / nv, t));
        grid.push(row);
      }

      // Shadow on the ground
      const mid = this.P(0.5, 0.5, t);
      const lift = Math.max(0, L.ground - mid[1]);
      el.shadow.setAttribute('cx', r1(mid[0]));
      el.shadow.setAttribute('cy', r1(L.ground));
      el.shadow.setAttribute('rx', r1((L.x1 - L.x0) * 0.28 * (0.75 + 0.25 * Math.min(1, 120 / (lift + 40)))));
      el.shadow.setAttribute('ry', r1(Math.max(4, L.width * 0.09)));

      // Rings
      el.ringL.setAttribute('cx', r1(L.x0)); el.ringL.setAttribute('cy', r1(L.y0)); el.ringL.setAttribute('r', L.ringR);
      el.ringR.setAttribute('cx', r1(L.x1)); el.ringR.setAttribute('cy', r1(L.y1)); el.ringR.setAttribute('r', L.ringR);

      // Ropes to anchors (+ strings to spreader bars)
      let ropes = '';
      if (L.anchorL) ropes += `M${pt([L.x0 - L.ringR, L.y0])}L${pt(L.anchorL)}`;
      if (L.anchorR) ropes += `M${pt([L.x1 + L.ringR, L.y1])}L${pt(L.anchorR)}`;
      if (s.barsOn) {
        const n = 7;
        for (let k = 0; k <= n; k++) {
          const v = k / n;
          ropes += `M${pt([L.x0, L.y0])}L${pt(this.P(0, v, t))}`;
          ropes += `M${pt([L.x1, L.y1])}L${pt(this.P(1, v, t))}`;
        }
        const e0a = this.P(0, -0.06, t), e0b = this.P(0, 1.06, t);
        const e1a = this.P(1, -0.06, t), e1b = this.P(1, 1.06, t);
        el.bars.setAttribute('d', `M${pt(e0a)}L${pt(e0b)}M${pt(e1a)}L${pt(e1b)}`);
      }
      el.ropes.setAttribute('d', ropes);

      // Frame (folding stand) or posts
      if (L.frame) el.frame.setAttribute('d', L.frame);
      if (L.posts) el.posts.setAttribute('d', L.posts);

      // Surface
      if (s.bands) {
        this.renderFabric(t);
      } else {
        let a = '', b = '';
        for (let d = -nv; d <= nu; d++) {
          let first = true;
          for (let j = Math.max(0, -d); j <= Math.min(nv, nu - d); j++) {
            a += (first ? 'M' : 'L') + pt(grid[j + d][j]);
            first = false;
          }
        }
        for (let d = 0; d <= nu + nv; d++) {
          let first = true;
          for (let j = Math.max(0, d - nu); j <= Math.min(nv, d); j++) {
            b += (first ? 'M' : 'L') + pt(grid[d - j][j]);
            first = false;
          }
        }
        el.netA.setAttribute('d', a);
        el.netB.setAttribute('d', b);
      }

      // Edge cords
      let edge = '';
      for (const j of [0, nv]) {
        for (let i = 0; i <= nu; i++) edge += (i ? 'L' : 'M') + pt(grid[i][j]);
      }
      el.edge.setAttribute('d', edge);

      // Tassels along the near edge
      if (s.tassel) {
        const sw = this.swayOn && !reduceMotion.matches ? Math.sin(t * 0.85 - 0.5) : 0;
        let tas = '';
        const count = Math.round(nu * (s.tasselDensity || 1));
        for (let k = 2; k < count - 1; k++) {
          const u = k / count;
          const p = this.P(u, 1, t);
          const len = L.tassel * (0.6 + 0.4 * Math.sin(Math.PI * u));
          tas += `M${pt(p)}L${pt([p[0] - sw * len * 0.25 - this.vel * 2, p[1] + len])}`;
        }
        el.tassels.setAttribute('d', tas);
      }
    }

    renderFabric(t) {
      const res = 64;
      const strip = (va, vb) => {
        let d = '';
        for (let i = 0; i <= res; i++) d += (i ? 'L' : 'M') + pt(this.P(i / res, va, t));
        for (let i = res; i >= 0; i--) d += 'L' + pt(this.P(i / res, vb, t));
        return d + 'Z';
      };
      const bands = this.s.bands;
      const total = bands.reduce((acc, b) => acc + b.f, 0);
      const clip = (a, b, lo, hi) => [Math.max(a, lo), Math.min(b, hi)];
      let v = 0;
      bands.forEach((b, k) => {
        const vb = v + b.f / total;
        const back = clip(v, vb + 0.002, 0, 0.5);
        const front = clip(v, vb + 0.002, 0.5, 1);
        this.bandBack[k].setAttribute('d', back[0] < back[1] ? strip(back[0], back[1]) : '');
        this.bandFront[k].setAttribute('d', front[0] < front[1] ? strip(front[0], front[1]) : '');
        v = vb;
      });
      this.shadeEl.setAttribute('d', strip(0, 0.5));
      if (this.s.thread) {
        let back = '', front = '';
        for (const tv of this.s.threads) {
          let d = '';
          for (let i = 0; i <= res; i++) d += (i ? 'L' : 'M') + pt(this.P(i / res, tv, t));
          if (tv < 0.5) back += d; else front += d;
        }
        this.threadBack.setAttribute('d', back);
        this.threadFront.setAttribute('d', front);
      }
      // Rhombus ornament (Belarusian towel pattern): a diamond with a diamond cut out of it
      if (this.s.ornament) {
        let back = '', front = '';
        const P = (u, v) => pt(this.P(u, v, t));
        for (const row of this.s.ornament.rows) {
          const { va, vb, n } = row;
          const vm = (va + vb) / 2, du = 1 / n;
          let d = '';
          for (let k = 0; k < n; k++) {
            const u0 = k * du, uc = u0 + du / 2;
            if (uc < 0.1 || uc > 0.9) continue;
            const qa = vm + (va - vm) * 0.45, qb = vm + (vb - vm) * 0.45;
            d += `M${P(u0 + du * 0.06, vm)}L${P(uc, va)}L${P(u0 + du * 0.94, vm)}L${P(uc, vb)}Z`;
            d += `M${P(uc - du * 0.2, vm)}L${P(uc, qa)}L${P(uc + du * 0.2, vm)}L${P(uc, qb)}Z`;
          }
          if (vm < 0.5) back += d; else front += d;
        }
        this.ornBack.setAttribute('d', back);
        this.ornFront.setAttribute('d', front);
      }
    }
  }

  /* ---------- Layouts ---------- */
  const modelLayout = (extra = {}) => (W, H) => ({
    x0: W * 0.1, y0: H * 0.2, x1: W * 0.9, y1: H * 0.2,
    sag: H * 0.36, width: H * 0.36, ground: H * 0.86,
    dentDepth: H * 0.1, ringR: 7, tassel: H * 0.09,
    anchorL: [W * 0.02, -4], anchorR: [W * 0.98, -4],
    cell: 22, nv: 9,
    ...extra,
  });

  const STYLES = {
    mekong: {
      layout: modelLayout(),
      style: { cord: C.cotton, edge: C.cottonDark, ring: C.cottonDark, rope: C.cottonDark, tassel: C.cotton, cordWidth: 1.7 },
    },
    hoian: {
      layout: modelLayout({ sag: 0.32 * 360, width: 0.34 * 360 }),
      style: {
        cord: C.cottonDark, edge: C.cottonDark, ring: C.cottonDark, rope: C.cottonDark, tassel: C.turmeric, tasselWidth: 2.4,
        persp: 0.75, depth: 0.16,
        bands: [
          { c: C.lotus, f: 1 }, { c: C.turmeric, f: 0.6 }, { c: C.paper, f: 0.25 }, { c: C.jade, f: 0.8 },
          { c: C.paper, f: 0.25 }, { c: C.indigo, f: 0.45 }, { c: C.turmeric, f: 0.6 }, { c: C.lotus, f: 1 },
          { c: C.turmeric, f: 0.6 }, { c: C.indigo, f: 0.45 }, { c: C.paper, f: 0.25 }, { c: C.jade, f: 0.8 },
          { c: C.paper, f: 0.25 }, { c: C.turmeric, f: 0.6 }, { c: C.lotus, f: 1 },
        ],
      },
    },
    halong: {
      layout: modelLayout({ cell: 15, nv: 13 }),
      style: { cord: C.jade, edge: C.jade, ring: C.indigo, rope: C.jade, cordWidth: 1.1, edgeWidth: 2.4 },
    },
    sapa: {
      layout: modelLayout({ sag: 0.26 * 360, width: 0.3 * 360, y0: 0.24 * 360, y1: 0.24 * 360 }),
      style: {
        barsOn: true, bars: C.wood, cord: C.indigo, edge: C.indigo, ring: C.wood, rope: C.indigoSoft, ropeWidth: 1.3,
        persp: 0.9, depth: 0.1,
        bands: [{ c: C.indigo, f: 1 }],
        thread: C.paper, threads: [0.08, 0.11, 0.3, 0.4, 0.44, 0.48, 0.52, 0.56, 0.6, 0.7, 0.89, 0.92],
      },
    },
    naroch: {
      layout: modelLayout({ sag: 0.32 * 360, width: 0.36 * 360 }),
      style: {
        cord: C.cottonDark, edge: C.cranberry, ring: C.cottonDark, rope: C.cottonDark, tassel: C.cranberry, tasselWidth: 2,
        persp: 0.75, depth: 0.16,
        bands: [
          { c: C.cranberry, f: 0.5 }, { c: C.linen, f: 0.4 }, { c: C.cranberry, f: 0.15 }, { c: C.linen, f: 8 },
          { c: C.cranberry, f: 0.15 }, { c: C.linen, f: 0.4 }, { c: C.cranberry, f: 0.5 },
        ],
        ornament: { c: C.cranberry, rows: [{ va: 0.17, vb: 0.33, n: 15 }, { va: 0.67, vb: 0.83, n: 15 }] },
      },
    },
    hanoi: {
      layout: (W, H) => {
        const x0 = W * 0.16, x1 = W * 0.84, y = H * 0.24, g = H * 0.9;
        const frame =
          `M${x0 - 6} ${y - 10}C${x0 - 30} ${y + 60} ${x0 - 40} ${g - 80} ${x0 + 10} ${g}` +
          `L${x1 - 10} ${g}` +
          `C${x1 + 40} ${g - 80} ${x1 + 30} ${y + 60} ${x1 + 6} ${y - 10}` +
          `M${x0 - 28} ${g + 2}L${x0 + 50} ${g + 2}M${x1 - 50} ${g + 2}L${x1 + 28} ${g + 2}`;
        return {
          x0, y0: y, x1, y1: y, sag: H * 0.3, width: H * 0.3, ground: g + 6,
          dentDepth: H * 0.09, ringR: 6, tassel: 0, cell: 18, nv: 10, frame,
        };
      },
      style: { cord: C.indigoSoft, edge: C.indigo, ring: C.indigo, frame: C.lotus, shadowOpacity: 0.08 },
    },
    dalat: {
      layout: modelLayout({ sag: 0.28 * 360, width: 0.32 * 360, y0: 0.22 * 360, y1: 0.22 * 360 }),
      style: {
        barsOn: true, bars: C.wood, cord: C.cottonDark, edge: C.cottonDark, ring: C.wood, rope: C.cottonDark, ropeWidth: 1.5,
        persp: 0.86, depth: 0.12,
        bands: [
          { c: C.cottonDark, f: 0.15 }, { c: C.turmeric, f: 1.4 }, { c: C.linen, f: 0.18 }, { c: C.turmeric, f: 1.4 },
          { c: C.linen, f: 0.18 }, { c: C.turmeric, f: 1.4 }, { c: C.cottonDark, f: 0.15 },
        ],
        thread: C.cottonDark, threads: [0.22, 0.44, 0.56, 0.78],
      },
    },
    phuquoc: {
      layout: modelLayout({ sag: 0.34 * 360, width: 0.35 * 360 }),
      style: {
        cord: C.jade, edge: C.turmeric, ring: C.indigo, rope: C.indigoSoft, ropeWidth: 1.2, tassel: 0,
        persp: 0.78, depth: 0.14,
        bands: [{ c: C.turmeric, f: 0.35 }, { c: C.jade, f: 2.6 }, { c: C.turmeric, f: 0.35 }],
      },
    },
  };

  /* ---------- Model data ----------
     Prices and sizes repeat what index.html shows; change both together.
     drop: how far the seat hangs below the rings, as a share of the length.
     hang: recommended distance between supports, metres. */
  const MODELS = {
    mekong: { name: 'Меконг', kind: 'Сетка из хлопкового шнура', price: 129, length: 280, load: 150, drop: 0.3, hang: [3, 3.5],
      why: 'Лёгкая хлопковая сетка: в жару прохладно, а стоит меньше всех.' },
    hoian: { name: 'Хойан', kind: 'Хлопковый холст в полоску', price: 189, length: 300, load: 180, drop: 0.28, hang: [3.2, 3.8],
      why: 'Широкий и мягкий холст: удобно вдвоём, с книгой и с детьми.' },
    halong: { name: 'Халонг', kind: 'Сетка из нейлона', price: 159, length: 270, load: 160, drop: 0.3, hang: [2.8, 3.4],
      why: 'Не боится дождя и солнца, сохнет за час и весит меньше килограмма.' },
    sapa: { name: 'Сапа', kind: 'Ткань индиго с деревянными планками', price: 239, length: 310, load: 200, drop: 0.2, hang: [3.5, 4],
      why: 'Планки держат ложе раскрытым: лежите ровно, а нагрузка до 200\u00a0кг.' },
    hanoi: { name: 'Ханой', kind: 'Сетка на складной стойке', price: 349, length: 230, load: 130, stand: true,
      why: 'Своя стойка: деревья и крюки не нужны, хватит места на балконе.' },
    naroch: { name: 'Нарочь', kind: 'Сделан во Вьетнаме специально для Беларуси', price: 279, length: 300, load: 180, drop: 0.28, hang: [3.2, 3.8],
      why: 'Москитная сетка в комплекте и пропитка от росы — для озёр и леса.' },
    dalat: { name: 'Далат', kind: 'Стёганый гамак с планками и подушкой', price: 259, length: 310, load: 190, drop: 0.22, hang: [3.4, 4],
      why: 'Двухслойная стёжка не продувает снизу — тепло даже прохладным вечером.' },
    phuquoc: { name: 'Фукуок', kind: 'Ультралёгкий походный из рипстопа', price: 149, length: 280, load: 170, drop: 0.3, hang: [2.9, 3.6],
      why: 'Весит 600\u00a0г и складывается в мешочек размером с кружку.' },
  };

  const EXTRAS = {
    straps: { name: 'Стропы для деревьев', price: 35 },
    hooks: { name: 'Крепёж в стену', price: 25 },
    net: { name: 'Москитная сетка', price: 45 },
    tarp: { name: 'Тент от дождя', price: 69 },
    pillow: { name: 'Подушка', price: 29 },
  };

  /* Colour variants: overrides on top of STYLES[model].style.
     swatch lists the colours shown in the picker. */
  const recolor = (bands, map) => bands.map((b) => ({ ...b, c: map[b.c] || b.c }));
  const ink = '#2A2A30';
  const VARIANTS = {
    mekong: [
      { id: 'natural', name: 'Натуральный', swatch: [C.cotton], style: {} },
      { id: 'indigo', name: 'Индиго', swatch: [C.indigoSoft], style: { cord: C.indigoSoft, edge: C.indigo, ring: C.indigo, rope: C.indigo, tassel: C.indigoSoft } },
      { id: 'turmeric', name: 'Куркума', swatch: [C.turmeric], style: { cord: C.turmeric, edge: C.cottonDark, ring: C.cottonDark, tassel: C.turmeric } },
    ],
    hoian: [
      { id: 'lanterns', name: 'Фонари', swatch: [C.lotus, C.turmeric, C.jade], style: {} },
      { id: 'sea', name: 'Море', swatch: [C.jade, '#9CC3B5', C.indigo],
        style: { tassel: '#9CC3B5', bands: recolor(STYLES.hoian.style.bands, { [C.lotus]: C.jade, [C.turmeric]: '#9CC3B5', [C.jade]: C.indigo, [C.indigo]: C.indigoSoft }) } },
      { id: 'sunset', name: 'Закат', swatch: [C.cranberry, C.turmeric, C.lotus],
        style: { tassel: C.lotus, bands: recolor(STYLES.hoian.style.bands, { [C.lotus]: C.cranberry, [C.jade]: C.lotus, [C.indigo]: C.cottonDark }) } },
    ],
    halong: [
      { id: 'jade', name: 'Нефрит', swatch: [C.jade], style: {} },
      { id: 'indigo', name: 'Индиго', swatch: [C.indigo], style: { cord: C.indigoSoft, edge: C.indigo, rope: C.indigoSoft, ring: C.indigo } },
      { id: 'lotus', name: 'Лотос', swatch: [C.lotus], style: { cord: C.lotus, edge: '#A93456', rope: C.lotus, ring: C.indigo } },
    ],
    sapa: [
      { id: 'indigo', name: 'Индиго', swatch: [C.indigo], style: {} },
      { id: 'jade', name: 'Нефрит', swatch: [C.jade], style: { cord: C.jade, edge: C.jade, rope: C.jade, bands: [{ c: C.jade, f: 1 }] } },
      { id: 'linen', name: 'Небелёный лён', swatch: [C.linen], style: { cord: C.cottonDark, edge: C.cottonDark, rope: C.cottonDark, bands: [{ c: C.linen, f: 1 }], thread: C.indigo } },
    ],
    hanoi: [
      { id: 'lotus', name: 'Рама лотос', swatch: [C.lotus], style: {} },
      { id: 'indigo', name: 'Рама индиго', swatch: [C.indigo], style: { frame: C.indigo } },
      { id: 'jade', name: 'Рама нефрит', swatch: [C.jade], style: { frame: C.jade } },
    ],
    naroch: [
      { id: 'red', name: 'Красный узор', swatch: [C.cranberry, C.linen], style: {} },
      { id: 'black', name: 'Чёрный узор', swatch: [ink, C.linen],
        style: { edge: ink, tassel: ink, bands: recolor(STYLES.naroch.style.bands, { [C.cranberry]: ink }), ornament: { ...STYLES.naroch.style.ornament, c: ink } } },
      { id: 'redblack', name: 'Красный с чёрным', swatch: [ink, C.cranberry, C.linen],
        style: { edge: ink, bands: recolor(STYLES.naroch.style.bands, { [C.cranberry]: ink }) } },
    ],
    dalat: [
      { id: 'turmeric', name: 'Куркума', swatch: [C.turmeric, C.linen], style: {} },
      { id: 'jade', name: 'Нефрит', swatch: [C.jade, C.linen],
        style: { bands: recolor(STYLES.dalat.style.bands, { [C.turmeric]: C.jade }) } },
      { id: 'indigo', name: 'Индиго', swatch: [C.indigo, C.linen],
        style: { bands: recolor(STYLES.dalat.style.bands, { [C.turmeric]: C.indigo }), thread: C.linen } },
    ],
    phuquoc: [
      { id: 'jade', name: 'Нефрит и куркума', swatch: [C.jade, C.turmeric], style: {} },
      { id: 'indigo', name: 'Индиго и лотос', swatch: [C.indigo, C.lotus],
        style: { cord: C.indigo, edge: C.lotus, bands: recolor(STYLES.phuquoc.style.bands, { [C.jade]: C.indigo, [C.turmeric]: C.lotus }) } },
      { id: 'lotus', name: 'Лотос и песок', swatch: [C.lotus, C.linen],
        style: { cord: C.lotus, edge: C.cottonDark, bands: recolor(STYLES.phuquoc.style.bands, { [C.jade]: C.lotus, [C.turmeric]: C.linen }) } },
    ],
  };
  const chosenColor = Object.fromEntries(Object.keys(VARIANTS).map((m) => [m, VARIANTS[m][0].id]));
  const variantOf = (model, id = chosenColor[model]) => VARIANTS[model].find((v) => v.id === id) || VARIANTS[model][0];
  const styleOf = (model, id) => ({ ...STYLES[model].style, ...variantOf(model, id).style });

  const fmt = (n, digits = 1) => n.toLocaleString('ru-RU', { maximumFractionDigits: digits });
  const byn = (n) => `${fmt(n, 2)} BYN`;

  /* ---------- Hero ---------- */
  const heroSvg = document.getElementById('hero-hammock');
  const hero = document.querySelector('.hero');
  const heroCopy = document.querySelector('.hero-copy');
  let heroHammock = null;
  if (heroSvg && hero) {
    const heroLayout = (W, H) => {
      const copyBottom = heroCopy ? heroCopy.getBoundingClientRect().bottom - hero.getBoundingClientRect().top : H * 0.5;
      const narrow = W < 700;
      const y0 = Math.max(copyBottom + (narrow ? 36 : 20), H * 0.42);
      const avail = Math.max(160, H * 0.96 - y0);
      const sag = avail * 0.48, width = avail * (narrow ? 0.62 : 0.6);
      return {
        x0: W * 0.05, y0, x1: W * 0.95, y1: y0,
        sag, width, ground: Math.min(H - 10, y0 + sag + width * 0.34 + avail * 0.3),
        dentDepth: avail * 0.18, ringR: narrow ? 7 : 10, tassel: width * 0.2,
        anchorL: [-W * 0.12, -H * 0.05], anchorR: [W * 1.12, -H * 0.05],
        cell: narrow ? 17 : 26, nv: narrow ? 8 : 11,
      };
    };
    heroHammock = new Hammock(heroSvg,
      { cord: C.indigo, edge: C.indigo, ring: C.indigo, rope: C.indigoSoft, tassel: C.lotus, tasselWidth: 2, tasselDensity: 0.75, cordWidth: 1.3, shadowOpacity: 0.09 },
      heroLayout, { fit: true, sway: true, hitArea: hero });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        heroHammock.visible = entry.isIntersecting;
        if (entry.isIntersecting) loop.wake(heroHammock);
      }).observe(hero);
    }
  }

  /* ---------- Catalog ---------- */
  const modelHammocks = {};
  document.querySelectorAll('.model-art').forEach((svg) => {
    const id = svg.dataset.model;
    if (STYLES[id]) modelHammocks[id] = new Hammock(svg, styleOf(id), STYLES[id].layout);
  });

  const tabs = [...document.querySelectorAll('.tab')];
  const tablist = document.querySelector('.catalog-list');
  if (tablist) {
    const narrow = window.matchMedia('(max-width: 860px)');
    const orient = () => tablist.setAttribute('aria-orientation', narrow.matches ? 'horizontal' : 'vertical');
    narrow.addEventListener('change', orient);
    orient();
  }
  const headerEl = document.querySelector('.site-header');
  const select = (tab, { focus = false, updateHash = true, reveal = false } = {}) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls'));
      if (!panel) return;
      panel.hidden = !on;
      if (on) {
        panel.classList.remove('is-entering');
        void panel.offsetWidth;
        panel.classList.add('is-entering');
        const h = modelHammocks[t.dataset.model];
        if (h && !reduceMotion.matches) h.kick();
        // the drawing is at the top of the card: if it's under the header, bring it back into view
        const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
        if (reveal && panel.getBoundingClientRect().top < headerBottom) {
          panel.scrollIntoView({ block: 'start', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        }
        if (tablist && tablist.getAttribute('aria-orientation') === 'horizontal') {
          tab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        }
      }
    });
    if (focus) {
      tab.focus();
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (updateHash && history.replaceState) history.replaceState(null, '', `#model-${tab.dataset.model}`);
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, { reveal: true }));
    tab.addEventListener('keydown', (e) => {
      const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      if (e.key in keys) {
        e.preventDefault();
        select(tabs[(i + keys[e.key] + tabs.length) % tabs.length], { focus: true, reveal: true });
      } else if (e.key === 'Home') {
        e.preventDefault(); select(tabs[0], { focus: true, reveal: true });
      } else if (e.key === 'End') {
        e.preventDefault(); select(tabs[tabs.length - 1], { focus: true, reveal: true });
      }
    });
  });

  /* Open a model from anywhere on the page: quiz result, comparison table, #model-… links */
  const scrollBehavior = () => (reduceMotion.matches ? 'auto' : 'smooth');
  const showModel = (id, { scroll = true } = {}) => {
    const tab = tabs.find((t) => t.dataset.model === id);
    if (!tab) return;
    select(tab);
    if (scroll) document.getElementById('models').scrollIntoView({ behavior: scrollBehavior() });
  };
  document.addEventListener('click', (e) => {
    const link = e.target.closest('[data-show]');
    if (!link) return;
    e.preventDefault();
    showModel(link.dataset.show);
  });
  const fromHash = () => {
    const m = location.hash.match(/^#model-(\w+)$/);
    if (m && MODELS[m[1]]) showModel(m[1]);
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();

  /* Colour picker in each card: recolours the drawing and the order form */
  const colorListeners = [];
  const setColor = (model, id) => {
    chosenColor[model] = id;
    if (modelHammocks[model]) modelHammocks[model].restyle(styleOf(model));
    document.querySelectorAll(`.colors[data-colors="${model}"] input`).forEach((r) => { r.checked = r.value === id; });
    const label = document.querySelector(`.colors[data-colors="${model}"] .colors-name`);
    if (label) label.textContent = variantOf(model).name;
    colorListeners.forEach((fn) => fn(model, id));
  };
  const swatchBg = (cols) => cols.length === 1
    ? cols[0]
    : `linear-gradient(90deg, ${cols.map((c, i) => `${c} ${(i / cols.length) * 100}% ${((i + 1) / cols.length) * 100}%`).join(', ')})`;

  document.querySelectorAll('.colors[data-colors]').forEach((box) => {
    const model = box.dataset.colors;
    const variants = VARIANTS[model];
    if (!variants) return;
    const fs = document.createElement('fieldset');
    fs.className = 'colors-set';
    const legend = document.createElement('legend');
    legend.innerHTML = 'Цвет: <span class="colors-name"></span>';
    legend.querySelector('.colors-name').textContent = variantOf(model).name;
    fs.appendChild(legend);
    const row = document.createElement('div');
    row.className = 'colors-row';
    variants.forEach((v) => {
      const label = document.createElement('label');
      label.className = 'swatch';
      label.title = v.name;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = `color-${model}`;
      input.value = v.id;
      input.checked = v.id === chosenColor[model];
      input.setAttribute('aria-label', v.name);
      input.addEventListener('change', () => setColor(model, v.id));
      const dot = document.createElement('span');
      dot.className = 'swatch-dot';
      dot.style.background = swatchBg(v.swatch);
      label.append(input, dot);
      row.appendChild(label);
    });
    fs.appendChild(row);
    box.appendChild(fs);
  });

  /* ---------- Quiz ---------- */
  const QUESTIONS = [
    {
      q: 'Где будете отдыхать?',
      options: [
        { label: 'В саду или на даче', note: 'Есть деревья или столбы', score: { mekong: 2, hoian: 2, sapa: 2, dalat: 2, naroch: 1, halong: 1 } },
        { label: 'На балконе или в квартире', note: 'Деревьев нет', score: { hanoi: 5, mekong: 1, hoian: 1 }, needsHooks: true },
        { label: 'На природе', note: 'Лес, озеро, поход', score: { naroch: 3, halong: 3, phuquoc: 4, mekong: 1 } },
        { label: 'На веранде или в беседке', note: 'Под крышей', score: { hoian: 2, sapa: 2, dalat: 3, mekong: 1, hanoi: 1 } },
      ],
    },
    {
      q: 'Сколько человек будет лежать?',
      options: [
        { label: 'Один', note: 'Только я', score: { mekong: 1, halong: 1, phuquoc: 2, hanoi: 1 } },
        { label: 'Двое', note: 'Или взрослый с ребёнком', score: { hoian: 3, sapa: 3, dalat: 2, naroch: 1 }, exclude: ['mekong', 'halong', 'hanoi', 'phuquoc'] },
      ],
    },
    {
      q: 'Что для вас важнее всего?',
      options: [
        { label: 'Прохлада', note: 'Чтобы не было жарко', score: { mekong: 3, halong: 2, phuquoc: 2, hanoi: 1 } },
        { label: 'Мягкость и тепло', note: 'Как в коконе или на матрасе', score: { dalat: 4, hoian: 3, naroch: 2, mekong: 1 } },
        { label: 'Не бояться погоды и веса', note: 'Дождь, роса, компактный рюкзак', score: { phuquoc: 4, halong: 3, naroch: 2, hanoi: 1 } },
        { label: 'Лежать ровно', note: 'Читать, работать с ноутбуком', score: { sapa: 4, dalat: 3, hanoi: 1 } },
      ],
    },
    {
      q: 'На какую сумму рассчитываете?',
      options: [
        { label: 'До 200 BYN', note: '', score: {}, maxPrice: 200 },
        { label: 'До 300 BYN', note: '', score: {}, maxPrice: 300 },
        { label: 'Не важно', note: 'Главное — чтобы подошёл', score: {} },
      ],
    },
  ];

  const quiz = document.getElementById('quiz');
  if (quiz) {
    const answers = [];
    let step = 0;

    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    };

    /* Scores rank the models; budget and "two people" are hard limits.
       If the limits leave nothing, fall back to the top-scoring model. */
    const rank = () => {
      const score = Object.fromEntries(Object.keys(MODELS).map((m) => [m, 0]));
      const out = new Set();
      answers.forEach((a, i) => {
        const o = QUESTIONS[i].options[a];
        for (const m in o.score) score[m] += o.score[m];
        (o.exclude || []).forEach((m) => out.add(m));
        if (o.maxPrice) Object.keys(MODELS).forEach((m) => { if (MODELS[m].price > o.maxPrice) out.add(m); });
      });
      // ties go to the cheaper model
      const order = Object.keys(score).sort((a, b) => score[b] - score[a] || MODELS[a].price - MODELS[b].price);
      const fit = order.filter((m) => !out.has(m));
      return fit.length ? fit : order.slice(0, 1);
    };

    const renderQuestion = (focus = false) => {
      const Q = QUESTIONS[step];
      quiz.replaceChildren();
      const card = el('div', 'quiz-card');
      const head = el('div', 'quiz-head');
      head.appendChild(el('p', 'quiz-progress', `Вопрос ${step + 1} из ${QUESTIONS.length}`));
      const bar = el('div', 'quiz-bar');
      bar.style.setProperty('--p', (step / QUESTIONS.length).toFixed(3));
      bar.setAttribute('aria-hidden', 'true');
      head.appendChild(bar);
      card.appendChild(head);

      const title = el('h3', 'quiz-q', Q.q);
      title.tabIndex = -1;
      card.appendChild(title);

      const opts = el('div', 'quiz-options');
      Q.options.forEach((o, i) => {
        const b = el('button', 'option');
        b.type = 'button';
        b.setAttribute('aria-pressed', String(answers[step] === i));
        b.appendChild(el('span', 'option-title', o.label));
        if (o.note) b.appendChild(el('span', 'option-note', o.note));
        b.addEventListener('click', () => {
          answers[step] = i;
          answers.length = step + 1;
          step += 1;
          if (step < QUESTIONS.length) renderQuestion(true); else renderResult();
        });
        opts.appendChild(b);
      });
      card.appendChild(opts);

      if (step > 0) {
        const back = el('button', 'link-back', 'Назад');
        back.type = 'button';
        back.addEventListener('click', () => { step -= 1; renderQuestion(true); });
        card.appendChild(back);
      }
      quiz.appendChild(card);
      if (focus) title.focus({ preventScroll: true });
    };

    const renderResult = () => {
      const [best, second] = rank();
      const m = MODELS[best];
      quiz.replaceChildren();
      const card = el('div', 'quiz-card quiz-result');

      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'quiz-art');
      svg.setAttribute('viewBox', '0 0 640 360');
      svg.setAttribute('aria-hidden', 'true');
      card.appendChild(svg);

      const body = el('div', 'quiz-result-body');
      body.appendChild(el('p', 'quiz-progress', 'Вам подойдёт'));
      const title = el('h3', 'quiz-q', m.name);
      title.tabIndex = -1;
      body.appendChild(title);
      body.appendChild(el('p', 'kind', m.kind));
      body.appendChild(el('p', null, m.why));
      const alt = el('p', 'quiz-alt');
      if (second) {
        alt.append('Ещё посмотрите ');
        const altLink = el('a', null, `«${MODELS[second].name}»`);
        altLink.href = `#model-${second}`;
        altLink.dataset.show = second;
        alt.append(altLink, ` — ${MODELS[second].why.charAt(0).toLowerCase()}${MODELS[second].why.slice(1)}`);
      } else {
        alt.textContent = 'С такими условиями подходит только эта модель.';
      }
      body.appendChild(alt);
      if (QUESTIONS[0].options[answers[0]].needsHooks && !MODELS[best].stand) {
        const hooks = el('p', 'quiz-alt');
        const link = el('a', null, 'крюки в стену');
        link.href = '#extras';
        hooks.append('Деревьев нет — понадобятся ', link, `: между ними нужно ${fmt(MODELS[best].hang[0])}–${fmt(MODELS[best].hang[1])}\u00a0м.`);
        body.appendChild(hooks);
      }

      const actions = el('div', 'quiz-actions');
      const more = el('a', 'btn', 'Подробнее о модели');
      more.href = `#model-${best}`;
      more.dataset.show = best;
      const order = el('a', 'btn btn-line', `Заказать за ${m.price} BYN`);
      order.href = '#order';
      order.dataset.order = best;
      const again = el('button', 'link-back', 'Пройти заново');
      again.type = 'button';
      again.addEventListener('click', () => { answers.length = 0; step = 0; renderQuestion(true); });
      actions.append(more, order, again);
      body.appendChild(actions);
      card.appendChild(body);
      quiz.appendChild(card);

      const h = new Hammock(svg, styleOf(best), STYLES[best].layout);
      if (!reduceMotion.matches) h.kick(0.6);
      title.focus({ preventScroll: true });
    };

    renderQuestion();
  }

  /* ---------- Comparison table: sort by column ---------- */
  const table = document.getElementById('compare-table');
  if (table) {
    const tbody = table.tBodies[0];
    const heads = [...table.querySelectorAll('th[aria-sort]')];
    heads.forEach((th) => {
      const btn = th.querySelector('button');
      btn.addEventListener('click', () => {
        const key = btn.dataset.sort;
        const dir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
        heads.forEach((h) => h.setAttribute('aria-sort', 'none'));
        th.setAttribute('aria-sort', dir);
        const rows = [...tbody.rows].sort((a, b) => {
          const d = parseFloat(a.dataset[key]) - parseFloat(b.dataset[key]);
          return dir === 'ascending' ? d : -d;
        });
        tbody.append(...rows);
      });
    });
  }

  /* ---------- Hang calculator ----------
     Rule of thumb: under load the rings sit about 80% of the hammock's length
     apart, ropes run at 30° and the seat ends up about 45 cm off the ground. */
  const SEAT = 0.45;
  const ANGLE = Math.PI / 6;
  const hangCalc = (id, D) => {
    const m = MODELS[id];
    const L = m.length / 100;
    const span = 0.8 * L;
    let s = span, drop = m.drop * L;
    if (D < span + 0.2) {            // supports closer than the hammock wants: more slack, more sag
      s = Math.max(0.6, D - 0.2);
      drop += (span - s) * 0.7;
    }
    const run = (D - s) / 2;
    const rope = run / Math.cos(ANGLE);
    const rise = run * Math.tan(ANGLE);
    return { s, drop, rope, rise, height: SEAT + drop + rise };
  };

  const hangForm = document.getElementById('hang-form');
  const hangSvg = document.getElementById('hang-art');
  if (hangForm && hangSvg) {
    const modelEl = document.getElementById('hang-model');
    const distEl = document.getElementById('hang-distance');
    const distOut = document.getElementById('hang-distance-out');
    const heightEl = document.getElementById('hang-height');
    const ropeEl = document.getElementById('hang-rope');
    const verdictEl = document.getElementById('hang-verdict');

    const K = 100, G = 316, CX = 320;   // px per metre, ground line, centre
    const state = { id: modelEl.value, D: parseFloat(distEl.value) };

    const treeLayout = () => {
      const r = hangCalc(state.id, state.D);
      const pxL = CX - (state.D / 2) * K, pxR = CX + (state.D / 2) * K;
      const attachY = G - r.height * K;
      const ringY = attachY + r.rise * K;
      const st = styleOf(state.id);
      const width = 44;
      const sag = Math.max(4, G - SEAT * K - ringY - width * (st.depth ?? 0.34));
      return {
        x0: CX - (r.s / 2) * K, x1: CX + (r.s / 2) * K, y0: ringY, y1: ringY,
        sag, width, ground: G, dentDepth: 22, ringR: 5, tassel: 12, cell: 12, nv: 7,
        anchorL: [pxL, attachY], anchorR: [pxR, attachY],
        posts: `M${r1(pxL)} ${r1(attachY - 24)}L${r1(pxL)} ${G}M${r1(pxR)} ${r1(attachY - 24)}L${r1(pxR)} ${G}`,
      };
    };

    const hangStyle = () => ({ ...styleOf(state.id), post: C.woodLight, shadowOpacity: 0.08 });
    const hangHammock = new Hammock(hangSvg, hangStyle(), treeLayout);

    const dims = make('g', { class: 'dims' }, hangSvg);
    make('path', { class: 'dims-ground', d: `M20 ${G}H620` }, dims);
    const hLine = make('path', { class: 'dims-line' }, dims);
    const hText = make('text', { class: 'dims-text', 'text-anchor': 'middle' }, dims);
    const vLine = make('path', { class: 'dims-line' }, dims);
    const vText = make('text', { class: 'dims-text', 'text-anchor': 'start' }, dims);
    const dotL = make('circle', { class: 'dims-dot', r: 4 }, dims);
    const dotR = make('circle', { class: 'dims-dot', r: 4 }, dims);

    const cm = (m) => `${Math.round((m * 100) / 5) * 5} см`;

    const update = () => {
      state.id = modelEl.value;
      state.D = parseFloat(distEl.value);
      const m = MODELS[state.id];
      distOut.textContent = `${fmt(state.D)} м`;

      if (m.stand) {
        distEl.disabled = true;
        distOut.textContent = '—';
        hangHammock.restyle(hangStyle(), () => STYLES.hanoi.layout(640, 360));
        dims.style.display = 'none';
        heightEl.textContent = 'не нужно';
        ropeEl.textContent = 'не нужна';
        verdictEl.className = 'hang-verdict is-ok';
        verdictEl.textContent = '«Ханою» деревья и крюки не нужны: поставьте раму на ровный пол. Рама занимает 240\u00a0×\u00a090\u00a0см.';
        return;
      }
      distEl.disabled = false;
      dims.style.display = '';
      hangHammock.restyle(hangStyle(), treeLayout);

      const r = hangCalc(state.id, state.D);
      heightEl.textContent = cm(r.height);
      ropeEl.textContent = cm(r.rope);

      const pxL = CX - (state.D / 2) * K, pxR = CX + (state.D / 2) * K;
      const attachY = G - r.height * K;
      hLine.setAttribute('d', `M${r1(pxL)} ${G + 22}H${r1(pxR)}M${r1(pxL)} ${G + 16}v12M${r1(pxR)} ${G + 16}v12`);
      hText.setAttribute('x', CX); hText.setAttribute('y', G + 18);
      hText.textContent = `${fmt(state.D)} м`;
      vLine.setAttribute('d', `M${r1(pxL - 14)} ${G}V${r1(attachY)}M${r1(pxL - 20)} ${r1(attachY)}h12M${r1(pxL - 20)} ${G}h12`);
      vText.setAttribute('x', r1(pxL + 14)); vText.setAttribute('y', r1((G + attachY) / 2 + 5));
      vText.textContent = cm(r.height);
      [dotL, dotR].forEach((d, i) => { d.setAttribute('cx', r1(i ? pxR : pxL)); d.setAttribute('cy', r1(attachY)); });

      const [lo, hi] = m.hang;
      let text, kind = 'ok';
      if (state.D < lo) {
        kind = 'warn';
        text = `Опоры ближе, чем нужно гамаку «${m.name}»: гамак сожмётся в тесный кокон, лежать будет неудобно. Лучше от ${fmt(lo)} м. Нет места — посмотрите «Ханой» на стойке.`;
      } else if (r.rope > 1.5) {
        kind = 'warn';
        text = `Верёвок из комплекта по 2 м не хватит с запасом на узел. Возьмите стропы по 3 м из аксессуаров или повесьте гамак ближе — до ${fmt(hi)} м.`;
      } else if (r.height > 2) {
        kind = 'warn';
        text = 'Крепление выше 2 метров: понадобится стремянка. Если можно, сократите расстояние.';
      } else if (state.D > hi) {
        text = `Можно, но для гамака «${m.name}» удобнее ${fmt(lo)}–${fmt(hi)} м: верёвки короче, гамак меньше раскачивается.`;
      } else {
        text = `Хорошее расстояние для гамака «${m.name}». Верёвок из комплекта хватит.`;
      }
      verdictEl.className = `hang-verdict is-${kind}`;
      verdictEl.textContent = text;
    };

    hangForm.addEventListener('input', update);
    hangForm.addEventListener('submit', (e) => e.preventDefault());
    colorListeners.push((model) => { if (model === state.id) update(); });
    update();
  }

  /* ---------- Founders ---------- */
  const foundersSvg = document.getElementById('founders-art');
  if (foundersSvg) {
    new Hammock(foundersSvg,
      { cord: C.turmeric, edge: C.turmeric, ring: C.turmeric, tassel: C.lotusLight, post: C.woodLight, shadow: '#000', shadowOpacity: 0.22, cordWidth: 1.5 },
      (W, H) => {
        const x0 = W * 0.06, x1 = W * 0.94, y = H * 0.2, g = H * 0.96;
        return {
          x0: x0 + 12, y0: y, x1: x1 - 12, y1: y,
          sag: H * 0.44, width: H * 0.34, ground: g,
          dentDepth: H * 0.1, ringR: 8, tassel: H * 0.11, cell: 26, nv: 10,
          posts: `M${x0} ${H * 0.05}L${x0} ${g}M${x1} ${H * 0.05}L${x1} ${g}`,
        };
      });
  }

  /* ---------- Resize ---------- */
  if (heroHammock && 'ResizeObserver' in window) {
    let frame = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => heroHammock.resize());
    }).observe(hero);
  }
  if (document.fonts && heroHammock) document.fonts.ready.then(() => heroHammock.resize());

  /* ---------- Order form ---------- */
  const form = document.getElementById('order-form');
  const status = document.getElementById('form-status');
  const modelSelect = document.getElementById('order-model');
  const colorSelect = document.getElementById('order-color');
  const qtyInput = document.getElementById('order-qty');

  const fillColors = () => {
    if (!colorSelect || !modelSelect) return;
    const model = modelSelect.value;
    colorSelect.replaceChildren(...VARIANTS[model].map((v) => new Option(v.name, v.id, false, v.id === chosenColor[model])));
  };

  const qty = () => Math.min(10, Math.max(1, parseInt(qtyInput && qtyInput.value, 10) || 1));
  const chosenExtras = () => (form ? [...form.querySelectorAll('input[name="extras"]:checked')].map((i) => i.value) : []);

  const summaryLines = document.getElementById('summary-lines');
  const summaryTotal = document.getElementById('summary-total');
  const summaryNote = document.getElementById('summary-note');

  const quote = () => {
    const model = modelSelect ? modelSelect.value : 'mekong';
    const m = MODELS[model];
    const n = qty();
    const extras = chosenExtras();
    const lines = [{ label: `${m.name}, ${variantOf(model, colorSelect && colorSelect.value).name.toLowerCase()}${n > 1 ? ` × ${n}` : ''}`, sum: m.price * n }];
    extras.forEach((x) => lines.push({ label: EXTRAS[x].name, sum: EXTRAS[x].price }));
    const subtotal = lines.reduce((a, l) => a + l.sum, 0);
    const delivery = form ? form.elements.delivery.value : 'minsk';
    let ship, shipLabel, from = false;
    if (delivery === 'minsk') {
      ship = subtotal >= 200 ? 0 : 10;
      shipLabel = 'Курьер по Минску';
    } else {
      ship = 6; from = true;
      shipLabel = 'Почта по Беларуси';
    }
    const notes = [];
    if (delivery === 'minsk' && ship > 0) notes.push(`До бесплатной доставки по Минску не хватает ${byn(200 - subtotal)}.`);
    if (delivery === 'minsk' && model === 'hanoi') notes.push('Раму «Ханоя» соберём на месте бесплатно.');
    if (model === 'naroch' && extras.includes('net')) notes.push('У «Нарочи» москитная сетка уже есть в комплекте.');
    if (from) notes.push('Точную стоимость почты назовём при звонке: она зависит от веса посылки.');
    return { model, n, extras, lines, subtotal, ship, shipLabel, from, total: subtotal + ship, notes };
  };

  const renderSummary = () => {
    if (!summaryLines) return;
    const q = quote();
    const li = (label, value) => {
      const row = document.createElement('li');
      const a = document.createElement('span'); a.textContent = label;
      const b = document.createElement('span'); b.textContent = value;
      row.append(a, b);
      return row;
    };
    summaryLines.replaceChildren(
      ...q.lines.map((l) => li(l.label, byn(l.sum))),
      li(q.shipLabel, q.ship === 0 ? 'бесплатно' : `${q.from ? 'от ' : ''}${byn(q.ship)}`),
    );
    summaryTotal.textContent = `${q.from ? 'от ' : ''}${byn(q.total)}`;
    summaryNote.textContent = q.notes.join(' ');
  };

  const syncExtraButtons = () => {
    const on = new Set(chosenExtras());
    document.querySelectorAll('[data-extra-toggle]').forEach((b) => {
      const pressed = on.has(b.dataset.extraToggle);
      b.setAttribute('aria-pressed', String(pressed));
    });
  };

  // "Order" buttons anywhere on the page (cards, quiz result) pick the model and its colour
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-order]');
    if (!a || !modelSelect) return;
    modelSelect.value = a.dataset.order;
    fillColors();
    renderSummary();
  });

  // Accessory cards toggle the matching checkbox in the form
  document.querySelectorAll('[data-extra-toggle]').forEach((b) => {
    b.addEventListener('click', () => {
      const box = form && form.querySelector(`input[name="extras"][value="${b.dataset.extraToggle}"]`);
      if (!box) return;
      box.checked = !box.checked;
      syncExtraButtons();
      renderSummary();
    });
  });

  // Picking a colour in a card carries over to the form if that model is selected
  colorListeners.push((model, id) => {
    if (modelSelect && modelSelect.value === model && colorSelect) {
      colorSelect.value = id;
      renderSummary();
    }
  });

  if (form) {
    fillColors();
    renderSummary();

    form.querySelectorAll('[data-step]').forEach((b) => {
      b.addEventListener('click', () => {
        qtyInput.value = Math.min(10, Math.max(1, qty() + Number(b.dataset.step)));
        renderSummary();
      });
    });
    qtyInput.addEventListener('blur', () => { qtyInput.value = qty(); });

    const setStatus = (text, kind) => {
      status.textContent = text;
      status.className = `form-status ${kind ? `is-${kind}` : ''}`;
    };
    form.addEventListener('change', (e) => {
      if (e.target === modelSelect) fillColors();
      if (e.target === colorSelect) setColor(modelSelect.value, colorSelect.value);
      if (e.target.name === 'extras') syncExtraButtons();
      renderSummary();
    });
    form.addEventListener('input', (e) => {
      if (e.target.getAttribute('aria-invalid') === 'true') e.target.removeAttribute('aria-invalid');
      if (e.target === qtyInput) renderSummary();
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const name = (fd.get('name') || '').trim();
      const phone = (fd.get('phone') || '').trim();
      const nameOk = name.length > 1;
      const phoneOk = phone.replace(/\D/g, '').length >= 9;
      if (!nameOk) form.elements.name.setAttribute('aria-invalid', 'true');
      if (!phoneOk) form.elements.phone.setAttribute('aria-invalid', 'true');
      if (!nameOk || !phoneOk) {
        setStatus(!nameOk ? 'Укажите имя, чтобы мы знали, как к вам обращаться.' : 'Укажите телефон: не меньше 9 цифр.', 'error');
        (!nameOk ? form.elements.name : form.elements.phone).focus();
        return;
      }

      const q = quote();
      const data = {
        model: MODELS[q.model].name,
        color: variantOf(q.model, fd.get('color')).name,
        qty: q.n,
        extras: q.extras.map((x) => EXTRAS[x].name).join(', '),
        delivery: q.shipLabel,
        total: `${q.from ? 'от ' : ''}${byn(q.total)}`,
        name,
        phone,
        city: fd.get('city') || '',
        comment: fd.get('comment') || '',
      };

      const endpoint = form.dataset.endpoint || ORDER_ENDPOINT;
      if (!endpoint) {
        setStatus('Приём заявок через сайт ещё не подключён.', 'error');
        console.warn('Gamakup: set ORDER_ENDPOINT in script.js or data-endpoint on #order-form.', data);
        return;
      }
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      setStatus('Отправляем заявку…');
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(data),
        });
        if (!res.ok) throw new Error(String(res.status));
        form.reset();
        fillColors();
        syncExtraButtons();
        renderSummary();
        setStatus('Заявка отправлена. Перезвоним в течение рабочего дня.', 'ok');
      } catch {
        setStatus('Заявка не отправилась. Проверьте интернет и отправьте ещё раз.', 'error');
      } finally {
        button.disabled = false;
      }
    });
  }

  /* ---------- Header: hairline once the page is scrolled ---------- */
  if (headerEl) {
    const onScroll = () => headerEl.classList.toggle('is-scrolled', window.scrollY > 4);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ---------- Mobile menu ---------- */
  const header = document.querySelector('.site-header');
  const menuBtn = document.querySelector('.menu-toggle');
  const nav = document.getElementById('site-nav');
  if (header && menuBtn && nav) {
    const setOpen = (open) => {
      header.classList.toggle('is-open', open);
      menuBtn.setAttribute('aria-expanded', String(open));
    };
    menuBtn.addEventListener('click', () => setOpen(menuBtn.getAttribute('aria-expanded') !== 'true'));
    nav.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && header.classList.contains('is-open')) { setOpen(false); menuBtn.focus(); }
    });
    document.addEventListener('click', (e) => { if (!header.contains(e.target)) setOpen(false); });
  }

  /* ---------- Highlight the section in view ---------- */
  if (nav && 'IntersectionObserver' in window) {
    const links = new Map([...nav.querySelectorAll('a[href^="#"]')].map((a) => [a.getAttribute('href').slice(1), a]));
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        links.forEach((a) => a.removeAttribute('aria-current'));
        const a = links.get(en.target.id);
        if (a) a.setAttribute('aria-current', 'true');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    // watch every section, so ones without a nav link clear the highlight
    document.querySelectorAll('main > section').forEach((sec) => spy.observe(sec));
  }
})();
