/* Gamakup — hammock renderer, catalog tabs, order form */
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

      this.g = {};
      for (const name of ['shadow', 'frame', 'ropes', 'bed', 'net', 'edge', 'bars', 'tassels', 'rings']) {
        this.g[name] = make('g', { class: `h-${name}` }, svg);
      }
      this.buildStatic();

      hitArea.addEventListener('pointermove', (e) => this.onPointer(e, 1));
      hitArea.addEventListener('pointerdown', (e) => this.onPointer(e, 1.35));
      hitArea.addEventListener('pointerleave', () => this.release());
      hitArea.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') this.release(); });
      hitArea.addEventListener('pointercancel', () => this.release());

      this.resize();
      if (this.swayOn && !reduceMotion.matches) loop.wake(this);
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
  };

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
    const cfg = STYLES[svg.dataset.model];
    if (cfg) modelHammocks[svg.dataset.model] = new Hammock(svg, cfg.style, cfg.layout);
  });

  const tabs = [...document.querySelectorAll('.tab')];
  const select = (tab, focus) => {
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
      }
    });
    if (focus) {
      tab.focus();
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, false));
    tab.addEventListener('keydown', (e) => {
      const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      if (e.key in keys) {
        e.preventDefault();
        select(tabs[(i + keys[e.key] + tabs.length) % tabs.length], true);
      } else if (e.key === 'Home') {
        e.preventDefault(); select(tabs[0], true);
      } else if (e.key === 'End') {
        e.preventDefault(); select(tabs[tabs.length - 1], true);
      }
    });
  });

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
  const names = { mekong: 'Меконг', hoian: 'Хойан', halong: 'Халонг', sapa: 'Сапа', hanoi: 'Ханой', naroch: 'Нарочь' };

  document.querySelectorAll('[data-order]').forEach((a) => {
    a.addEventListener('click', () => {
      if (modelSelect) modelSelect.value = names[a.dataset.order];
    });
  });

  if (form) {
    const setStatus = (text, kind) => {
      status.textContent = text;
      status.className = `form-status ${kind ? `is-${kind}` : ''}`;
    };
    form.addEventListener('input', (e) => {
      if (e.target.getAttribute('aria-invalid') === 'true') e.target.removeAttribute('aria-invalid');
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const nameOk = (data.name || '').trim().length > 1;
      const phoneOk = (data.phone || '').replace(/\D/g, '').length >= 9;
      if (!nameOk) form.elements.name.setAttribute('aria-invalid', 'true');
      if (!phoneOk) form.elements.phone.setAttribute('aria-invalid', 'true');
      if (!nameOk || !phoneOk) {
        setStatus(!nameOk ? 'Укажите имя, чтобы мы знали, как к вам обращаться.' : 'Укажите телефон: не меньше 9 цифр.', 'error');
        (!nameOk ? form.elements.name : form.elements.phone).focus();
        return;
      }

      const endpoint = form.dataset.endpoint || ORDER_ENDPOINT;
      if (!endpoint) {
        setStatus('Приём заявок через сайт ещё не подключён.', 'error');
        console.warn('Gamakup: set ORDER_ENDPOINT in script.js or data-endpoint on #order-form.');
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
        setStatus('Заявка отправлена. Перезвоним в течение рабочего дня.', 'ok');
      } catch {
        setStatus('Заявка не отправилась. Проверьте интернет и отправьте ещё раз.', 'error');
      } finally {
        button.disabled = false;
      }
    });
  }
})();
