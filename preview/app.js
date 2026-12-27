(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAYF = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const app = $('#app'), home = $('#home');
  const A = window.Android, DEVICE = !!A;
  if (DEVICE) document.body.classList.add('device');
  const readState = () => { try { return JSON.parse(A.state()); } catch (e) { return null; } };
  const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ---------- State: fake 40-day history so the charts have data ----------
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const today0 = new Date(); today0.setHours(0, 0, 0, 0);
  const S = { goal: 8000, height: 175, steps: 0, day: today0, history: [],
    live: true, amoled: false, haptics: true, rulerSound: true, boost: true, share: false, nudge: false, nudgeHour: 19, notifOk: true, usual: null, look: 'walkers', clock: null, hours: null, auto: false, hit: new Set(), range: 7, view: 'today' };
  // On the phone, real data comes from the app; in the laptop preview, fake history.
  function loadHistory(st) {
    const map = new Map(st.history), first = parseDay(st.firstDay), out = [];
    for (let i = 60; i >= 1; i--) {
      const d = new Date(S.day); d.setDate(d.getDate() - i);
      if (d >= first) out.push({ date: d, steps: map.get(isoDay(d)) || 0 });
    }
    return out;
  }
  function loadDevice(st) {
    Object.assign(S, { goal: st.goal, height: st.height, amoled: st.amoled, haptics: st.haptics, boost: st.boost, share: st.share, walklog: st.walklog, hours: st.hours, steps: st.steps,
      usual: st.usual || null, nudge: !!st.nudge, nudgeHour: st.nudgeHour || 19, notifOk: st.notifOk !== false });
    S.day = parseDay(st.today);
    S.history = loadHistory(st);
  }
  const DS = DEVICE ? readState() : null;
  if (DS) loadDevice(DS);
  else for (let i = 40; i >= 1; i--) {
    const d = new Date(today0); d.setDate(d.getDate() - i);
    S.history.push({ date: d, steps: Math.round(i <= 5 ? 8300 + rnd() * 4200 : 2200 + rnd() * 10800) });
  }
  const START_STEPS = DS ? DS.steps : 5240;

  // Estimates only: stride ≈ 0.415 × height, ~0.04 kcal per step, ~105 steps per active minute.
  const km = s => s * S.height * 0.415 / 100 / 1000;
  const kcal = s => s * 0.04;
  const mins = s => s / 105;
  const days = () => [...S.history, { date: S.day, steps: S.steps, today: true }];
  function streak() {
    let n = 0;
    for (let i = S.history.length - 1; i >= 0 && S.history[i].steps >= S.goal; i--) n++;
    return n + (S.steps >= S.goal ? 1 : 0);
  }

  // ---------- Rolling digits ----------
  function roll(el, text) {
    if (el.dataset.v === text) return;
    const chars = [...text];
    let slots = [...el.children];
    const same = slots.length === chars.length && slots.every((s, i) => s.classList.contains('dg') === /\d/.test(chars[i]));
    if (!same) {
      el.textContent = '';
      for (const c of chars) {
        const s = document.createElement('span');
        if (/\d/.test(c)) {
          s.className = 'dg';
          s.innerHTML = '<span class="col">' + '0123456789'.split('').map(x => `<span>${x}</span>`).join('') + '</span>';
        } else { s.className = 'sep'; s.textContent = c; }
        el.appendChild(s);
      }
      slots = [...el.children];
      void el.offsetWidth;
    }
    chars.forEach((c, i) => {
      if (!/\d/.test(c)) return;
      const col = slots[i].firstChild;
      col.style.transitionDelay = (chars.length - 1 - i) * 35 + 'ms';
      col.style.transform = `translateY(${-Number(c) * 10}%)`;
    });
    el.dataset.v = text;
    el.setAttribute('aria-label', text);
  }

  // ---------- Ring (critically damped: no overshoot) ----------
  const R = 128, C = 2 * Math.PI * R;
  const arc = $('#arc'), arc2 = $('#arc2');
  for (const c of [arc, arc2]) { c.style.strokeDasharray = C; c.style.strokeDashoffset = C; }
  let tk = '';
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * 2 * Math.PI - Math.PI / 2, r1 = 148, r2 = i % 5 ? 144 : 141;
    tk += `<line x1="${150 + r1 * Math.cos(a)}" y1="${150 + r1 * Math.sin(a)}" x2="${150 + r2 * Math.cos(a)}" y2="${150 + r2 * Math.sin(a)}"${i % 5 ? '' : ' class="major"'}/>`;
  }
  $('#ticks').innerHTML = tk;
  const tickEls = [...$('#ticks').children];

  function drawRing(p) {
    const p1 = clamp(p, 0, 1), p2 = clamp(p - 1, 0, 1);
    arc.style.strokeDashoffset = C * (1 - p1); arc.style.opacity = p1 > 0.004 ? 1 : 0;
    arc2.style.strokeDashoffset = C * (1 - p2); arc2.style.opacity = p2 > 0.004 ? 1 : 0;
    const lit = Math.round(p1 * 60);
    tickEls.forEach((t, i) => t.classList.toggle('lit', i < lit));
  }
  const ring = { p: 0, v: 0, target: 0 };
  let raf = 0, lastT = 0;
  function setRingTarget(t) { ring.target = t; if (!raf) raf = requestAnimationFrame(tick); }
  function tick(ts) {
    const dt = lastT ? Math.min(0.032, (ts - lastT) / 1000) : 0.016;
    lastT = ts;
    if (reduce) { ring.p = ring.target; ring.v = 0; }
    else { ring.v += (90 * (ring.target - ring.p) - 19 * ring.v) * dt; ring.p += ring.v * dt; }
    if (Math.abs(ring.target - ring.p) < 0.0005 && Math.abs(ring.v) < 0.0005) {
      ring.p = ring.target; ring.v = 0; drawRing(ring.p); raf = 0; lastT = 0; return;
    }
    drawRing(ring.p);
    raf = requestAnimationFrame(tick);
  }

  // ---------- Usual by now: a mark on the ring, a line of text and a picture (S.look) ----------
  const TW = 346;
  const nowMin = () => { if (S.clock != null) return S.clock; const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
  function usualAt(min) {
    const u = S.usual; if (!u) return null;
    const x = clamp(min / 15, 0, 96), i = Math.min(95, Math.floor(x));
    return u.curve[i] + (u.curve[i + 1] - u.curve[i]) * (x - i);
  }
  /** Smooth line through points, never dipping past its neighbours. */
  function smooth(pts) {
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], m = (x0 + x1) / 2;
      d += `C${m.toFixed(1)} ${y0.toFixed(1)} ${m.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
    return d;
  }
  /** Ridge: your usual day as a far mountain range, today as the near one, growing until now. */
  function drawRidge(svg, v) {
    const H = 92, u = S.usual, today = hoursOf(v), now = v.today ? nowMin() / 1440 * TW : TW;
    const us = u && v.today ? Array.from({ length: 24 }, (_, h) => u.curve[h * 4 + 4] - u.curve[h * 4]) : null;
    const top = Math.max(200, ...today, ...(us || [])), y = n => H - n / top * (H - 14);
    const line = a => smooth([[0, H], ...a.slice(0, 24).map((n, h) => [(h + 0.5) / 24 * TW, y(n)]), [TW, H]]);
    svg.innerHTML = `<clipPath id="ridgeNow"><rect width="${now.toFixed(1)}" height="${H + 2}"/></clipPath>`
      + (us ? `<path class="far" d="${line(us)}Z"/><path class="far-edge" d="${line(us)}"/>` : '')
      + `<path class="near" clip-path="url(#ridgeNow)" d="${line(today)}Z"/><line class="ground" x2="${TW}" y1="${H}" y2="${H}"/>`
      + (v.today ? `<line class="now" x1="${now.toFixed(1)}" x2="${now.toFixed(1)}" y1="6" y2="${H}"/>` : '');
  }
  /** Climb: steps adding up through the day against your usual line, with the gap marked. */
  function drawClimb(svg, v, usual) {
    const H = 92, u = S.usual, hrs = hoursOf(v), end = v.today ? nowMin() / 60 : 24, pts = [[0, 0]];
    let sum = 0;
    for (let h = 0; h < Math.min(24, Math.ceil(end)); h++) { sum += hrs[h]; pts.push([Math.min(h + 1, end), sum]); }
    pts[pts.length - 1][1] = v.steps;                           // always ends on the big number
    const top = Math.max(S.goal, v.steps, u && v.today ? u.curve[96] : 0) * 1.04, X = h => h / 24 * (TW - 6) + 1, Y = n => H - n / top * (H - 6);
    const xy = pts.map(([h, n]) => [X(h), Y(n)]), [ex, ey] = xy[xy.length - 1];
    svg.innerHTML = `<line class="goal" x2="${TW}" y1="${Y(S.goal)}" y2="${Y(S.goal)}"/><line class="ground" x2="${TW}" y1="${H}" y2="${H}"/>`
      + (usual != null ? `<path class="usual-line" d="${smooth(Array.from({ length: 25 }, (_, h) => [X(h), Y(u.curve[h * 4])]))}"/>`
        + `<line class="gap" x1="${ex}" x2="${ex}" y1="${ey}" y2="${Y(usual)}"/><circle class="usual-dot" cx="${ex}" cy="${Y(usual)}" r="3.5"/>` : '')
      + `<path class="mine" d="${smooth(xy)}"/><circle class="mine-dot" cx="${ex}" cy="${ey}" r="5"/>`;
  }
  // Walkers: you and your usual self on the same road to the goal, always walking while Today is on
  // screen. The view travels with you: the ground passes at exactly the speed of the planted foot, trees
  // and hills slower. Where you stand on the road is your progress. New steps make everyone walk faster.
  // The flag flies at the goal, and you carry it once you get there.
  const W = { me: -24, ghost: -24, toMe: 0, toGhost: null, carry: false, night: false, ph: 0, f: 0.8, wind: 0, dist: 60, last: 0, raf: 0, fast: 0, seen: null, shown: true, el: null };
  const GY = 98, TILE = 420, STRIDE = 9.5, STANCE = 0.6, PER_CYCLE = 2 * STRIDE / STANCE, ME = 1.3, GHOST = 1.14;
  const pt = a => a[0].toFixed(1) + ' ' + a[1].toFixed(1);
  /** One leg at phase p (0 = heel lands in front): the foot follows its path and the knee is solved from it. */
  function leg(p, hip) {
    p -= Math.floor(p);
    let x, y, tilt;                                            // ankle, and heel lift in radians
    if (p < STANCE) {
      const u = p / STANCE, lift = Math.max(0, u - 0.7) / 0.3;
      x = STRIDE * (1 - 2 * u); y = -1.8 - 3.2 * lift * lift; tilt = 0.75 * lift * lift - 0.25 * Math.max(0, 1 - u * 7);
    } else {
      const u = (p - STANCE) / (1 - STANCE), e = u * u * (3 - 2 * u);
      x = STRIDE * (2 * e - 1); y = -1.8 - 3.2 * (1 - u) * (1 - u) - 4 * Math.sin(Math.PI * u); tilt = 0.75 - e;
    }
    const L = 11.6, dx = x - hip[0], dy = y - hip[1], d = Math.min(2 * L - 0.05, Math.hypot(dx, dy)), a = Math.atan2(dy, dx) - Math.acos(d / (2 * L));
    return `M${pt(hip)}L${pt([hip[0] + L * Math.cos(a), hip[1] + L * Math.sin(a)])}L${pt([x, y])}L${pt([x + 4.6 * Math.cos(tilt), y + 4.6 * Math.sin(tilt)])}`;
  }
  function arm(p, neck, fast) {
    const a = -0.62 * Math.cos(2 * Math.PI * p), e = [neck[0] + 8 * Math.sin(a), neck[1] + 1 + 8 * Math.cos(a)], b = a + 0.45 + 0.7 * fast + 0.2 * Math.sin(a);
    return `M${pt([neck[0], neck[1] + 1])}L${pt(e)}L${pt([e[0] + 7.4 * Math.sin(b), e[1] + 7.4 * Math.cos(b)])}`;
  }
  /** Cloth on a pole at (0,0), blown to the left: ripples run outward and grow toward the free end. */
  function cloth(w, h, t) {
    const n = 9, off = u => u * (2.6 * Math.sin(t - u * 5.2) + 0.9 * Math.sin(1.7 * t - u * 9)) + u * u * 2, len = 1 - 0.05 * (1 + Math.sin(t * 0.8)), top = [], bot = [];
    for (let i = 0; i <= n; i++) { const u = i / n, x = -w * u * len; top.push(pt([x, off(u)])); bot.unshift(pt([x, h * (1 - 0.12 * u) + off(u) * 1.1])); }
    return `M${top.join('L')}L${bot.join('L')}Z`;
  }
  function buildWalkers(svg) {
    const fig = c => `<g class="${c}"><path class="back"/><path class="body"/><path class="front"/><circle r="4.7"/></g>`;
    const tree = (x, h) => `<path d="M${x} ${GY}V${GY - h * 0.55}"/><ellipse cx="${x}" cy="${GY - h * 0.72}" rx="${(h * 0.25).toFixed(1)}" ry="${(h * 0.34).toFixed(1)}"/>`;
    const lamp = x => `<path d="M${x} ${GY}V${GY - 50}q0 -5 5 -5h5"/><circle class="bulb" cx="${x + 11}" cy="${GY - 53}" r="2.4"/>`;
    const mid = tree(34, 40) + tree(58, 30) + lamp(128) + tree(206, 46) + lamp(290) + tree(338, 33) + tree(364, 44);
    const hills = `M0 ${GY}V76C40 58 70 56 105 72S165 88 205 66S285 50 325 70S390 88 ${TILE} 76V${GY}Z`;
    const twice = q => `<g>${q}</g><g transform="translate(${TILE} 0)">${q}</g>`;
    let marks = ''; for (let x = 0; x < TILE; x += 30) marks += `M${x} ${GY + 6}h${x % 60 ? 6 : 12}`;
    svg.innerHTML = '<defs><linearGradient id="edgeL"><stop offset="0" class="e1"/><stop offset="1" class="e0"/></linearGradient><linearGradient id="edgeR"><stop offset="0" class="e0"/><stop offset="1" class="e1"/></linearGradient>'
      + `<clipPath id="wClip"><rect width="${TW}" height="112"/></clipPath></defs><g clip-path="url(#wClip)">`
      + '<g class="stars">' + [[40, 16], [96, 30], [150, 11], [214, 26], [262, 13], [312, 36]].map(([x, y], n) => `<circle cx="${x}" cy="${y}" r="${n % 2 ? 0.9 : 1.2}"/>`).join('') + '</g>'
      + `<circle class="sun" r="7"/><path class="moon" d="M3.5 -6.5A7 7 0 1 0 6.5 4A5.8 5.8 0 0 1 3.5 -6.5Z"/>`
      + `<g class="hills">${twice(`<path d="${hills}"/>`)}</g><g class="mid">${twice(mid)}</g><g class="marks">${twice(`<path d="${marks}"/>`)}</g>`
      + `<rect width="34" height="112" fill="url(#edgeL)"/><rect x="${TW - 34}" width="34" height="112" fill="url(#edgeR)"/></g>`
      + `<line class="ground" x2="${TW}" y1="${GY}" y2="${GY}"/><line class="road" y1="${GY}" y2="${GY}"/>`
      + `<g class="goal-flag"><path class="pole" d="M0 0V-64"/><path class="cloth" transform="translate(0 -63)"/></g>`
      + fig('ghost') + '<g class="carried"><path class="pole" d="M0 0V-44"/><path class="cloth" transform="translate(0 -43)"/></g>' + fig('me');
    const q = c => $(c, svg), parts = c => ({ g: q(c), back: q(c + ' .back'), body: q(c + ' .body'), front: q(c + ' .front'), head: q(c + ' circle') });
    W.el = { svg, me: parts('.me'), ghost: parts('.ghost'), hills: q('.hills'), mid: q('.mid'), marks: q('.marks'), road: q('.road'), sun: q('.sun'), moon: q('.moon'), stars: [...q('.stars').children],
      flag: q('.goal-flag'), flagCloth: q('.goal-flag .cloth'), carried: q('.carried'), carriedCloth: q('.carried .cloth') };
    svg.dataset.art = 'walkers';
  }
  function pose(e, x, y, k, p, fast, holds) {
    const bob = -23.4 + 0.65 * Math.cos(4 * Math.PI * p), hip = [0, bob], neck = [1.8 + 1.6 * fast, bob - 15.6];
    e.g.setAttribute('transform', `translate(${x.toFixed(2)} ${y}) scale(${k})`);
    e.back.setAttribute('d', leg(p + 0.5, hip) + arm(p + 0.5, neck, fast));
    e.body.setAttribute('d', `M${pt(hip)}L${pt(neck)}`);
    e.front.setAttribute('d', leg(p, hip) + (holds ? `M${pt([neck[0], neck[1] + 1])}L${pt([neck[0] + 5, neck[1] + 6.5])}L${pt([neck[0] + 9.5, neck[1] + 2])}` : arm(p, neck, fast)));
    e.head.setAttribute('cx', (neck[0] + 1.8).toFixed(1)); e.head.setAttribute('cy', (neck[1] - 7.4).toFixed(1));
    return neck;
  }
  function paintWalkers() {
    const e = W.el, fast = clamp((W.f - 0.8) / 0.6, 0, 1), slide = (g, r) => g.setAttribute('transform', `translate(${(-(W.dist * r) % TILE).toFixed(2)} 0)`);
    slide(e.hills, 0.1); slide(e.mid, 0.45); slide(e.marks, 1);
    const neck = pose(e.me, W.me, GY - 1, ME, W.ph, fast, W.carry);
    e.ghost.g.style.display = W.toGhost == null ? 'none' : '';
    if (W.toGhost != null) pose(e.ghost, W.ghost, GY - 3, GHOST, W.ph + 0.31, fast * 0.6, false);
    e.road.setAttribute('x2', Math.max(0, W.me).toFixed(1));
    e.flag.style.display = W.carry ? 'none' : ''; e.carried.style.display = W.carry ? '' : 'none';
    if (W.carry) {
      e.carried.setAttribute('transform', `translate(${(W.me + (neck[0] + 9.5) * ME).toFixed(2)} ${(GY - 1 + (neck[1] + 9) * ME).toFixed(2)}) rotate(${(4 + 2.5 * Math.sin(4 * Math.PI * W.ph)).toFixed(1)})`);
      e.carriedCloth.setAttribute('d', cloth(25, 15, W.wind));
    } else { e.flag.setAttribute('transform', `translate(${TW - 5} ${GY})`); e.flagCloth.setAttribute('d', cloth(27, 16, W.wind)); }
    const h = nowMin() / 60, day = h >= 6 && h < 18.5, u = day ? (h - 6) / 12.5 : ((h + 24 - 18.5) % 24) / 11.5;
    const sky = `translate(${(24 + u * (TW - 90)).toFixed(1)} ${(46 - 32 * Math.sin(Math.PI * u)).toFixed(1)})`;
    e.sun.style.display = day ? '' : 'none'; e.moon.style.display = day ? 'none' : '';
    (day ? e.sun : e.moon).setAttribute('transform', sky);
    e.svg.classList.toggle('night', !day);
    if (!day) e.stars.forEach((q, n) => { q.style.opacity = (0.45 + 0.4 * Math.sin(W.wind * 0.35 + n * 2.1)).toFixed(2); });
  }
  const walking = () => S.look === 'walkers' && S.view === 'today' && !document.hidden && W.shown && !reduce;
  function walkFrame(t) {
    W.raf = 0;
    if (!walking()) { W.last = 0; return; }                    // costs nothing while Today isn't visible
    W.raf = requestAnimationFrame(walkFrame);
    if (W.last && t - W.last < 15) return;                      // 60 pictures a second is plenty, also on 120 Hz screens
    const dt = W.last ? Math.min(0.05, (t - W.last) / 1000) : 0.016;
    W.last = t;
    W.f += ((t < W.fast ? 1.4 : 0.8) - W.f) * (1 - Math.exp(-dt * 3));
    W.ph = (W.ph + W.f * dt) % 1000; W.dist += W.f * dt * PER_CYCLE * ME; W.wind += dt * (5 + 2.5 * (W.f - 0.8));
    const near = 1 - Math.exp(-dt * 2.4);
    W.me += (W.toMe - W.me) * near;
    if (W.toGhost != null) W.ghost += (W.toGhost - W.ghost) * near;
    paintWalkers();
  }
  function startWalk() { if (!W.raf && W.el && walking()) W.raf = requestAnimationFrame(walkFrame); }
  document.addEventListener('visibilitychange', startWalk);
  new IntersectionObserver(q => { W.shown = q[q.length - 1].isIntersecting; startWalk(); }).observe($('#usualArt'));
  $('#usualArt').addEventListener('click', () => { W.fast = performance.now() + 1500; startWalk(); });   // tap: a short sprint
  function drawWalkers(svg, v, usual) {
    if (svg.dataset.art !== 'walkers') buildWalkers(svg);
    const at = n => 18 + clamp(n / S.goal, 0, 1) * (TW - 62);
    if (W.seen !== null && v.today && v.steps > W.seen) W.fast = performance.now() + 1400;
    W.seen = v.today ? v.steps : null;
    W.carry = v.steps >= S.goal; W.toMe = at(v.steps);
    const had = W.toGhost != null;
    W.toGhost = usual == null ? null : at(usual);
    if (W.toGhost != null) {                                   // side by side still shows two people
      const d = W.toGhost - W.toMe; if (Math.abs(d) < 19) W.toGhost = W.toMe + (d > 0 ? 19 : W.toMe > 36 ? -19 : 19);
      if (!had) W.ghost = W.me;
    }
    if (reduce) { W.me = W.toMe; W.ghost = W.toGhost; W.ph = 0.05; paintWalkers(); } else { if (!W.raf) paintWalkers(); startWalk(); }
  }
  function drawArt(v, usual) {
    const svg = $('#usualArt'), look = S.look;
    app.dataset.look = look;
    svg.setAttribute('viewBox', `0 0 ${TW} ${look === 'walkers' ? 110 : 96}`);
    if (look !== 'walkers') delete svg.dataset.art;
    if (look === 'ridge') drawRidge(svg, v);
    else if (look === 'climb') drawClimb(svg, v, usual);
    else if (look === 'walkers') drawWalkers(svg, v, usual);
    else svg.innerHTML = '';
  }
  function usualText(steps, usual) {
    const u = S.usual, name = 'usual ' + u.name, end = u.curve[96];
    if (usual < 150 && steps < 150) return `Your ${name} ends near <b>${fmt(Math.round(end / 100) * 100)}</b>`;
    const d = Math.round(steps - usual);
    if (Math.abs(d) < Math.max(50, usual * 0.03)) return `Level with your ${name}`;
    return `<b>${fmt(Math.abs(d))}</b> ${d > 0 ? 'ahead of' : 'behind'} your ${name}`;
  }
  function renderUsual() {
    const v = viewed(), u = v.today ? usualAt(nowMin()) : null;
    drawArt(v, u);
    const at = u == null ? 0 : u / S.goal, show = at > 0.02 && at < 0.98;     // on the top it would cover the goal mark
    for (const [el, c] of [[$('#usualNotch'), 150], [$('#wUsual'), 50]]) {
      if (!el) continue;
      el.style.display = show ? '' : 'none';
      el.setAttribute('transform', `rotate(${(at * 360).toFixed(1)} ${c} ${c})`);
    }
    $('#usualLine').innerHTML = u == null ? '' : usualText(v.steps, u);
    renderNudge();
  }
  setInterval(() => { if (!document.hidden && S.usual) renderUsual(); }, 60000);

  // ---------- Evening nudge ----------
  const hourText = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
  function nudgeUi() {
    $('#nudgeRow').hidden = !S.nudge;
    $('#nudgeVal').textContent = hourText(S.nudgeHour);
    $('#nudgeHint').textContent = S.nudge && !S.notifOk ? "Notifications are off for Stride in your phone's settings"
      : 'One notification, only when a short walk finishes your goal';
  }
  function setNudgeHour(h) {
    S.nudgeHour = clamp(h, 17, 21);
    if (DEVICE) A.setNudgeHour(S.nudgeHour);
    nudgeUi(); renderNudge();
  }
  $('#nMinus').addEventListener('click', () => setNudgeHour(S.nudgeHour - 1));
  $('#nPlus').addEventListener('click', () => setNudgeHour(S.nudgeHour + 1));
  /** Laptop preview only: what the phone would do at this step count and time (the rules are in Nudge.java). */
  function renderNudge() {
    const card = $('#nudgeCard'); if (!card) return;
    const left = S.goal - S.steps, m = nowMin();
    const why = !S.nudge ? 'Off. Turn it on in Settings, under Goal and body.'
      : left <= 0 ? 'Quiet: goal reached.'
      : m < S.nudgeHour * 60 ? `Quiet until ${hourText(S.nudgeHour)}.`
      : m > 22 * 60 ? 'Quiet: too late in the evening.'
      : left > 1500 ? `Quiet: ${fmt(left)} left is more than a short walk.` : '';
    card.classList.toggle('off', !!why);
    $('#ngWhy').textContent = why || 'Sent once, then quiet until tomorrow.';
    if (why) return;
    const min = Math.max(1, Math.round(left / 105));
    $('#ngTitle').textContent = `${fmt(left)} ${left === 1 ? 'step' : 'steps'} left`;
    $('#ngText').textContent = `About ${min} ${min === 1 ? 'minute' : 'minutes'} of walking`;
  }

  // ---------- Feedback ----------
  let toastT = 0;
  function toast(text) {
    const t = $('#toast'); t.textContent = text; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
  }
  function buzz(ms = 14) {
    if (!S.haptics) return;
    try { if (DEVICE) A.vibrate(ms); else if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* unsupported */ }
  }
  function checkHits(silent) {
    const pc = S.steps / S.goal * 100;
    for (const m of [...S.hit]) if (pc < m) S.hit.delete(m);
    for (const m of [25, 50, 75, 100]) {
      if (pc < m || S.hit.has(m)) continue;
      S.hit.add(m);
      if (silent) continue;
      if (m === 100) { buzz(30); toast(`Goal reached, ${fmt(S.goal)} steps`); }
      else buzz();
    }
  }

  // ---------- Render ----------
  function render(silent = false) {
    const v = viewed(), s = v.steps, pc = s / S.goal, d = S.day, st = streak();
    roll($('#stepCount'), fmt(s));
    roll($('#kmV'), km(s).toFixed(2));
    roll($('#kcalV'), fmt(kcal(s)));
    roll($('#minV'), fmt(mins(s)));
    $('#goalLabel').textContent = fmt(S.goal);
    $('#pctLabel').textContent = Math.floor(pc * 100) + '%';
    $('#streakChip').innerHTML = st >= 2 ? `<b>${st}</b> days at goal` : '';
    renderMonthDial();
    if (home) {
      $('#homeDate').textContent = `${DAY[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}`;
      $('#calDay').textContent = d.getDate();
    }
    app.classList.toggle('done', s >= S.goal);
    setRingTarget(pc);
    checkHits(silent);
    renderUsual();
    renderHours();
    renderWidgets();
    renderNotif();
    if (S.view === 'history') renderHistory(false);
    const sl = $('#stepSlider');
    if (sl) {
      if (document.activeElement !== sl) { sl.value = Math.min(S.steps, sl.max); fillRange(sl); }
      $('#sliderVal').textContent = fmt(S.steps);
    }
  }

  // ---------- Day ruler: a tape of days sliding under a fixed needle ----------
  // Like a compass heading strip or a camera zoom dial: the needle stays in the middle, you drag the
  // tape, and the day under the needle fills the whole Today screen. Each day crossing the needle
  // gives a light tick (sound + haptic); weeks, months and today are notches with a firmer tock.
  // A flick coasts with friction and settles on the nearest day; past either end it pulls like a
  // rubber band. Ticks grow near the needle and fade toward the edges.
  const ruler = $('#monthDial');
  const D = 15;                                   // px per day
  let rSel = null, rAnim = 0, pos = 0, tapeKey = '', tapeTicks = [];
  const hourCache = new Map();
  const dayBack = i => { const d = new Date(S.day); d.setDate(d.getDate() - i); return d; };
  const maxBack = () => Math.max(30, S.history.length);
  /** What the Today screen shows: the day under the needle, or today. */
  function viewed() {
    if (!rSel) return { steps: S.steps, today: true, date: S.day };
    const m = S.history.find(x => x.date.toDateString() === rSel.toDateString());
    return { steps: m ? m.steps : 0, date: rSel };
  }
  function buildTape() {
    const map = new Map(S.history.map(x => [x.date.toDateString(), x.steps])), n = maxBack();
    let h = '';
    tapeTicks = [];
    for (let i = 0; i <= n; i++) {
      const d = dayBack(i), steps = i === 0 ? S.steps : map.get(d.toDateString()) || 0, x = -i * D;
      const notch = i === 0 || d.getDay() === 1 || d.getDate() === 1;
      const cls = i === 0 ? 'today' : steps >= S.goal ? 'goal' : steps > 0 ? 'past' : 'none';
      h += `<line class="${cls}${notch ? ' notch' : ''}" x1="${x}" x2="${x}" y1="0" y2="0"/>`;
      if (d.getDate() === 1) h += `<text class="mon" x="${x}" y="45">${MON[d.getMonth()]}</text>`;
      else if (d.getDay() === 1) {
        const left = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate();
        if (d.getDate() > 3 && left > 2) h += `<text x="${x}" y="45">${d.getDate()}</text>`;   // keep clear of month labels
      }
      tapeTicks.push({ notch });
    }
    const W = ruler.clientWidth || 350;
    ruler.innerHTML = `<defs><linearGradient id="rfade"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".22" stop-color="#fff"/><stop offset=".78" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <mask id="rmask"><rect width="${W}" height="52" fill="url(#rfade)"/></mask></defs>
      <g mask="url(#rmask)"><g id="tape">${h}</g></g><line class="needle" x1="${W / 2}" x2="${W / 2}" y1="0" y2="36"/>`;
  }
  function placeTape() {
    const key = `${S.history.length}|${S.goal}|${S.day.toDateString()}|${S.steps >= S.goal}|${ruler.clientWidth}`;
    if (key !== tapeKey) { tapeKey = key; buildTape(); }
    const W = ruler.clientWidth || 350, cx = W / 2, g = $('#tape', ruler);
    g.setAttribute('transform', `translate(${cx + pos * D} 0)`);
    // lens: ticks grow near the needle
    const lines = g.querySelectorAll('line');
    lines.forEach((l, i) => {
      const dist = Math.abs(i - pos), near = Math.exp(-dist * dist / 6);
      const base = tapeTicks[i].notch ? 14 : 8, len = base + near * 12;
      l.setAttribute('y1', 34 - len); l.setAttribute('y2', 34);
    });
  }
  function renderMonthDial() { placeTape(); renderDateLine(); }
  function renderDateLine() {
    const v = viewed(), dt = v.date, len = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate(), el = $('#dateLabel');
    el.innerHTML = `<span class="dl-mon">${MONF[dt.getMonth()]}</span><span class="dl-day${v.today ? '' : ' other'}">${dt.getDate()}</span><span class="dl-of">/${len}</span>`;
    el.setAttribute('aria-label', `${MONF[dt.getMonth()]}, day ${dt.getDate()} of ${len}`);
    $('#dayName').textContent = DAYF[dt.getDay()];
    app.classList.toggle('scrub', !v.today);
  }

  // ---- Sound: a compass-like tick per day and a rounder tock on notches, synthesized (no files) ----
  let actx = null, lastSound = 0;
  function blip(f0, f1, ms, vol, type) {
    const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + ms / 1000);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + ms / 1000 + 0.01);
  }
  function sound(strong, speed) {
    if (!S.rulerSound) return;
    const now = performance.now();
    if (now - lastSound < 22 && !strong) return;      // a fast flick shouldn't buzz
    lastSound = now;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const quiet = 1 / (1 + speed * 1.5);             // softer while spinning fast
      if (strong) { blip(1150, 560, 38, 0.2 * quiet + 0.05, 'triangle'); blip(2600, 1800, 8, 0.05, 'sine'); }
      else blip(2300 + Math.random() * 120, 1500, 13, 0.1 * quiet + 0.02, 'sine');
      // battery: a running AudioContext keeps the phone's audio output awake, so let it sleep when quiet
      clearTimeout(audioIdle);
      audioIdle = setTimeout(() => { if (actx && actx.state === 'running') actx.suspend(); }, 1500);
    } catch (e) { /* no audio */ }
  }
  let audioIdle = 0;
  document.addEventListener('visibilitychange', () => { if (document.hidden && actx && actx.state === 'running') actx.suspend(); });
  function haptic(strong) {
    if (!S.haptics) return;
    try { if (DEVICE) (strong ? A.tickStrong : A.tick).call(A); else if (navigator.vibrate) navigator.vibrate(strong ? 10 : 4); } catch (e) { /* older bridge */ }
  }

  /** Move the tape to `p` days back (float). A new day under the needle re-renders the screen. */
  function setPos(p, speed = 0) {
    pos = p;
    const i = clamp(Math.round(p), 0, maxBack()), cur = rSel ? Math.round((S.day - rSel) / 864e5) : 0;
    if (i !== cur) {
      const notch = tapeTicks[i] && tapeTicks[i].notch;
      sound(notch, speed); haptic(notch);
      rSel = i === 0 ? null : dayBack(i);
      render(true);
    } else placeTape();
  }
  const rubber = p => { const m = maxBack(); return p < 0 ? p * 0.35 : p > m ? m + (p - m) * 0.35 : p; };
  function glideTo(target, dur) {
    cancelAnimationFrame(rAnim);
    const from = pos, t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      setPos(from + (target - from) * e);
      if (k < 1) rAnim = requestAnimationFrame(step); else setPos(target);
    };
    rAnim = requestAnimationFrame(step);
  }
  let dragX = 0, dragPos = 0, rLastX = 0, rLastT = 0, vel = 0;
  const localX = e => { const r = ruler.getBoundingClientRect(); return (e.clientX - r.left) / (r.width / ruler.clientWidth); };
  ruler.addEventListener('pointerdown', e => {
    cancelAnimationFrame(rAnim); ruler.setPointerCapture(e.pointerId);
    dragX = rLastX = localX(e); dragPos = pos; rLastT = e.timeStamp; vel = 0;
  });
  ruler.addEventListener('pointermove', e => {
    if (!ruler.hasPointerCapture(e.pointerId)) return;
    const x = localX(e), dt = Math.max(1, e.timeStamp - rLastT);
    vel = 0.7 * vel + 0.3 * ((x - rLastX) / D) / dt;       // days per ms, smoothed
    rLastX = x; rLastT = e.timeStamp;
    setPos(rubber(dragPos + (x - dragX) / D), Math.abs(vel) * 60);
  });
  function release(e) {
    const m = maxBack();
    if (pos < 0 || pos > m) { glideTo(clamp(Math.round(pos), 0, m), 260); return; }
    let v = (reduce || (e && e.timeStamp - rLastT > 80)) ? 0 : vel, t0 = performance.now();
    if (Math.abs(v) < 0.004) { glideTo(Math.round(pos), 160); return; }
    // flick: coast with friction, then settle on the nearest day
    const step = now => {
      const dt = Math.min(32, now - t0); t0 = now;
      let p = pos + v * dt; v *= Math.pow(0.9945, dt);
      if (p < 0 || p > m) { glideTo(clamp(Math.round(p), 0, m), 260); return; }
      setPos(p, Math.abs(v) * 60);
      if (Math.abs(v) > 0.0015) rAnim = requestAnimationFrame(step); else glideTo(Math.round(pos), 180);
    };
    rAnim = requestAnimationFrame(step);
  }
  ruler.addEventListener('pointerup', release);
  ruler.addEventListener('pointercancel', () => release(null));
  $('#backToday').addEventListener('click', () => glideTo(0, reduce ? 1 : Math.min(900, 250 + pos * 18)));
  addEventListener('resize', () => { tapeKey = ''; placeTape(); });

  // ---------- Today by hour ----------
  const HOUR_SHAPE = [0, 0, 0, 0, 0, 0, 1, 4, 8, 5, 3, 3, 6, 4, 3, 3, 4, 7, 9, 6, 3, 2, 1, 0];
  function hoursFor(date) {
    const iso = isoDay(date);
    if (DEVICE) {
      if (!hourCache.has(iso)) { let a = []; try { a = JSON.parse(A.dayHours(iso)); } catch (e) { /* older bridge */ } hourCache.set(iso, a); }
      return hourCache.get(iso);
    }
    // laptop preview: that day's steps over a typical day, varied by date
    const m = S.history.find(x => x.date.toDateString() === date.toDateString()), total = m ? m.steps : 0, k = date.getDate();
    const w = HOUR_SHAPE.map((x, i) => x * (0.5 + ((k * 7 + i * 13) % 10) / 10)), sum = w.reduce((a, b) => a + b, 0);
    return w.map(x => Math.round(total * x / sum));
  }
  /** Steps in each of the 24 hours of the day on screen. */
  function hoursOf(v) {
    let hrs = v.today ? S.hours : hoursFor(v.date);
    if (v.today && (!hrs || !DEVICE)) {          // laptop preview: spread today's steps over a made-up day
      const h = nowMin() / 60, w = HOUR_SHAPE.map((x, i) => (x + 0.01) * (0.4 + ((i * 7 + 4) % 10) / 8) * clamp(h - i, 0, 1)), sum = w.reduce((a, b) => a + b, 0) || 1;
      hrs = w.map(x => Math.round(S.steps * x / sum));
    }
    return hrs && hrs.length === 24 ? hrs : new Array(24).fill(0);
  }
  function renderHours() {
    const el = $('#hours'); if (!el) return;
    const v = viewed();
    const hrs = hoursOf(v), nowH = v.today ? Math.floor(nowMin() / 60) : -1;
    const max = Math.max(1, ...hrs);
    if (el.children.length !== hrs.length) el.innerHTML = '<i></i>'.repeat(hrs.length);
    [...el.children].forEach((b, i) => {
      b.style.height = Math.max(4, hrs[i] / max * 100) + '%';
      b.classList.toggle('on', hrs[i] > 0);
      b.classList.toggle('now', i === nowH);
      b.title = `${i}:00 · ${fmt(hrs[i])} steps`;
    });
    const top = hrs.indexOf(Math.max(...hrs)), h12 = h => `${h % 12 || 12} ${h < 12 || h === 24 ? 'am' : 'pm'}`;
    $('#hoursNote').innerHTML = hrs[top] > 0 ? `Most active ${h12(top).split(' ')[0]} to ${h12(top + 1)}, <b>${fmt(hrs[top])}</b>`
      : v.today ? 'No steps yet today' : 'No steps that day';
  }

  // ---------- Widgets (no animation, like real widgets) ----------
  let tk2 = '';
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * 2 * Math.PI, r1 = 47.5, r2 = i % 3 ? 49 : 50;
    tk2 += `<line x1="${50 + r1 * Math.sin(a)}" y1="${50 - r1 * Math.cos(a)}" x2="${50 + r2 * Math.sin(a)}" y2="${50 - r2 * Math.cos(a)}"/>`;
  }
  if (home) $$('.wb-ticks', home).forEach(g => { g.innerHTML = tk2; });
  function renderWidgets() {
    if (!home) return;
    const s = S.steps, pc = clamp(s / S.goal, 0, 1), vis = pc > 0.004 ? 1 : 0;
    $$('.w-arc', home).forEach(c => {
      const L = 2 * Math.PI * c.r.baseVal.value;
      c.style.strokeDasharray = L; c.style.strokeDashoffset = L * (1 - pc); c.style.opacity = vis;
    });
    const a = pc * 2 * Math.PI - Math.PI / 2;
    $$('.w-tip', home).forEach(t => {
      const r = Number(t.dataset.r);
      t.setAttribute('cx', 50 + r * Math.cos(a)); t.setAttribute('cy', 50 + r * Math.sin(a)); t.style.opacity = vis;
    });
    const set = (k, v) => $$(`[data-w=${k}]`, home).forEach(e => { e.textContent = v; });
    set('steps', fmt(s)); set('goal', fmt(S.goal)); set('pct', Math.floor(s / S.goal * 100) + '%');
    set('km', km(s).toFixed(1)); set('kcal', fmt(kcal(s)));
    $$('[data-w=bar]', home).forEach(e => { e.style.width = pc * 100 + '%'; e.style.opacity = vis; });
    const wk = days().slice(-7);
    $$('.w-dots', home).forEach(el => {
      if (el.children.length !== 7) el.innerHTML = '<i></i>'.repeat(7);
      [...el.children].forEach((b, i) => {
        b.classList.toggle('hit', wk[i].steps >= S.goal);
        b.classList.toggle('now', !!wk[i].today);
      });
    });
  }
  function renderNotif() {
    if (!$('#notif')) return;
    $('#notif').classList.toggle('off', !S.live);
    $('#nText').textContent = `${fmt(S.steps)} steps · ${Math.floor(S.steps / S.goal * 100)}%`;
    $('#nBar').style.width = clamp(S.steps / S.goal, 0, 1) * 100 + '%';
  }

  // ---------- History ----------
  function renderHistory(animate) {
    const list = days().slice(-S.range), max = Math.max(S.goal * 1.25, ...list.map(d => d.steps));
    const chart = $('#chart'), xs = $('#chartX'), dense = S.range > 7;
    chart.classList.toggle('dense', dense); xs.classList.toggle('dense', dense);
    let bars = $$('.bar', chart);
    if (animate || bars.length !== list.length) {
      bars.forEach(b => b.remove());
      list.forEach((d, i) => {
        const b = document.createElement('button');
        b.className = 'bar';
        b.innerHTML = '<span class="fill"></span><span class="dot"></span>';
        b.querySelector('.fill').style.transitionDelay = animate && !reduce ? `${i * 30}ms, 0ms, 0ms` : '0ms';
        chart.appendChild(b);
      });
      bars = $$('.bar', chart);
      if (animate && !reduce) { chart.classList.add('pre'); void chart.offsetWidth; requestAnimationFrame(() => chart.classList.remove('pre')); }
      xs.innerHTML = list.map((d, i) => {
        const lab = dense ? ((list.length - 1 - i) % 5 === 0 ? d.date.getDate() : '') : DAY[d.date.getDay()][0];
        return `<span class="${d.today ? 'today' : ''}">${lab}</span>`;
      }).join('');
      $('#barTip').classList.remove('show');
    }
    list.forEach((d, i) => {
      const b = bars[i], h = Math.max(1.5, d.steps / max * 100), dot = b.querySelector('.dot');
      b.querySelector('.fill').style.height = h + '%';
      dot.style.bottom = h + '%'; dot.style.display = d.steps >= S.goal ? '' : 'none';
      b.classList.toggle('today', !!d.today);
      b.classList.toggle('under', d.steps < S.goal);
      b._d = d;
    });
    $('#goalLine').style.bottom = (S.goal / max * 100) + '%';
    const sum = list.reduce((a, d) => a + d.steps, 0), avg = sum / list.length;
    const best = list.reduce((a, d) => (d.steps > a.steps ? d : a), list[0]);
    const st = streak();
    $('#hStreak').textContent = st; $('#hStreakU').textContent = st === 1 ? 'day' : 'days';
    $('#hBest').textContent = fmt(best.steps);
    $('#hBestDate').textContent = best.today ? 'Today,' : `${DAY[best.date.getDay()]} ${best.date.getDate()} ${MON[best.date.getMonth()]},`;
    $('#hAvg').textContent = fmt(avg);
    $('#hRangeLabel').textContent = `a day, last ${S.range} days`;
    $('#goalLineLabel').textContent = fmt(S.goal);
    const prev = days().slice(-2 * S.range, -S.range), dl = $('#hDelta');
    if (prev.length === S.range) {
      const pa = prev.reduce((a, d) => a + d.steps, 0) / prev.length, ch = pa ? Math.round((avg - pa) / pa * 100) : 0;
      dl.textContent = pa ? `${ch >= 0 ? '+' : '−'}${Math.abs(ch)}% vs previous ${S.range}` : '';
      dl.className = 'delta' + (ch > 0 ? ' up' : '');
    } else dl.textContent = '';
    renderHeat();
  }
  function renderHeat() {
    const map = new Map(days().map(d => [d.date.toDateString(), d]));
    const t = S.day, first = new Date(t.getFullYear(), t.getMonth(), 1), lead = (first.getDay() + 6) % 7;
    const len = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    let h = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span class="dow">${x}</span>`).join('') + '<span></span>'.repeat(lead);
    let hit = 0;
    for (let n = 1; n <= len; n++) {
      const d = new Date(t.getFullYear(), t.getMonth(), n), rec = map.get(d.toDateString());
      let cls = 'd', k = 0;
      if (d > t) cls += ' future';
      else if (rec) {
        const r = rec.steps / S.goal;
        if (r >= 1) { cls += ' goal'; hit++; } else k = Math.round(8 + r * 40);
        if (rec.today) cls += ' today';
      }
      h += `<span class="${cls}" style="--k:${k}%" title="${n} ${MON[d.getMonth()]}${rec ? ': ' + fmt(rec.steps) + ' steps' : ''}">${n}</span>`;
    }
    $('#heat').innerHTML = h;
    $('#heatTitle').textContent = MONF[t.getMonth()];
    $('#heatNote').innerHTML = `<b>${hit}</b> of ${t.getDate()} days at goal`;
  }
  $('#chart').addEventListener('click', e => {
    const b = e.target.closest('.bar'), tipEl = $('#barTip');
    $$('.bar.sel').forEach(x => x.classList.remove('sel'));
    if (!b) { tipEl.classList.remove('show'); return; }
    b.classList.add('sel');
    const d = b._d;
    const label = d.today ? 'Today' : `${DAY[d.date.getDay()]} ${d.date.getDate()} ${MON[d.date.getMonth()]}`;
    tipEl.innerHTML = `<b>${fmt(d.steps)}</b>${label} · ${km(d.steps).toFixed(1)} km`;
    const card = $('.chart-wrap'), br = b.getBoundingClientRect(), cr = card.getBoundingClientRect();
    const scale = cr.width / card.offsetWidth;
    tipEl.style.left = clamp((br.left + br.width / 2 - cr.left) / scale, 70, card.offsetWidth - 70) + 'px';
    tipEl.classList.add('show');
  });
  $('#rangeSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S.range = Number(b.dataset.range);
    $$('#rangeSeg button').forEach(x => x.classList.toggle('on', x === b));
    $('#rangeSeg').classList.toggle('r30', S.range === 30);
    renderHistory(true);
  });

  // ---------- Navigation ----------
  const ORDER = ['today', 'history', 'settings'];
  function go(v) {
    if (v === S.view) return;
    const to = ORDER.indexOf(v);
    $$('.view').forEach(el => {
      const i = ORDER.indexOf(el.dataset.view);
      el.classList.toggle('active', i === to);
      el.classList.toggle('left', i < to);
    });
    $$('.tab').forEach(t => t.classList.toggle('on', t.dataset.go === v));
    S.view = v;
    if (v === 'history') renderHistory(true);
    if (v === 'today') startWalk();
  }
  $$('.tab').forEach(t => t.addEventListener('click', () => go(t.dataset.go)));
  if (home) $$('.w', home).forEach(w => w.addEventListener('click', () => {
    go('today');
    if (!reduce) app.animate([{ transform: 'scale(.93)', opacity: 0.5 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: 'cubic-bezier(.2,.9,.25,1)' });
  }));

  // ---------- Settings ----------
  function fillRange(r) { r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%'); }
  const goalRange = $('#goalRange');
  goalRange.addEventListener('input', () => {
    S.goal = Number(goalRange.value);
    $('#goalVal').textContent = fmt(S.goal);
    fillRange(goalRange);
    if (DEVICE) A.setGoal(S.goal);
    render(true);
  });
  function setHeight(h) {
    S.height = clamp(h, 140, 210);
    $('#heightVal').textContent = S.height + ' cm';
    $('#strideHint').textContent = `Stride ${Math.round(S.height * 0.415)} cm`;
    if (DEVICE) A.setHeight(S.height);
    render(true);
  }
  $('#hMinus').addEventListener('click', () => setHeight(S.height - 1));
  $('#hPlus').addEventListener('click', () => setHeight(S.height + 1));

  function setSwitch(key, on) {
    S[key] = on;
    $$(`.switch[data-key=${key}]`).forEach(sw => sw.setAttribute('aria-checked', String(on)));
    if (key === 'amoled') { app.classList.toggle('amoled', on); setSeg('theme', on ? 'amoled' : 'obsidian'); }
    if (key === 'auto') startWalker();
    if (key === 'live') { renderWidgets(); renderNotif(); }
    if (DEVICE && key === 'live') A.setLive(on);
    if (DEVICE && key === 'amoled') A.setAmoled(on);
    if (DEVICE && key === 'nudge') A.setNudge(on);
    if (key === 'nudge') { nudgeUi(); renderNudge(); }
    if (DEVICE && key === 'haptics') A.setHaptics(on);
    if (DEVICE && key === 'boost') A.setBoost(on);
    if (DEVICE && key === 'share') A.setShare(on);
    if (DEVICE && key === 'walklog') A.setWalkLog(on);
    if (key === 'rulerSound') try { localStorage.setItem('stride-ruler-sound', on ? '1' : '0'); } catch (e) { /* storage blocked */ }
  }
  $$('.switch').forEach(sw => sw.addEventListener('click', () => setSwitch(sw.dataset.key, sw.getAttribute('aria-checked') !== 'true')));

  // 100-step test (simulated: the counter stops somewhere between 96 and 100)
  let testRun = false, testCount = 0, testTarget = 0, testT = 0;
  $('#testBtn').addEventListener('click', () => {
    const btn = $('#testBtn'), res = $('#testResult');
    if (!testRun) {
      testRun = true; testCount = 0; testTarget = 96 + Math.floor(Math.random() * 5);
      $('#testCount').textContent = '0'; res.textContent = ''; res.className = 't-result';
      $('#testStatus').textContent = DEVICE ? 'Walk 100 steps, pause a moment, then tap Stop.' : 'Walking… tap Stop after your 100th step.';
      btn.textContent = 'Stop';
      if (DEVICE) {
        const base = readState().liveCounter;
        testT = setInterval(() => {
          const st = readState(); if (!st) return;
          if (st.liveCounter < 0) { $('#testStatus').textContent = "This phone has no step counter to test."; return; }
          $('#testCount').textContent = testCount = st.liveCounter - base;
          $('#testDebug').textContent = st.debug;
        }, 300);
      } else testT = setInterval(() => { if (testCount < testTarget) $('#testCount').textContent = ++testCount; }, reduce ? 5 : 55);
    } else {
      clearInterval(testT); testRun = false;
      const acc = Math.max(0, 100 - Math.abs(testCount - 100));
      res.textContent = `${testCount} of 100 counted · ${acc}% accurate`;
      res.className = 't-result ' + (acc >= 95 ? 'good' : 'meh');
      $('#testStatus').textContent = acc >= 95 ? 'Inside the 95–98% target.' : 'Try again walking at a steady pace.';
      btn.textContent = 'Run again';
      buzz();
    }
  });

  // ---------- Accent colour (any colour) ----------
  function hex2hsl(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = 60 * (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    }
    return [h, s * 100, l * 100];
  }
  function hsl2hex(h, s, l) {
    s /= 100; l /= 100;
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  }
  function setAccent(hex) {
    hex = hex.toLowerCase();
    const [h, s, l] = hex2hsl(hex), base = hex === '#dc143c';
    const a2 = base ? '#ff2d55' : hsl2hex(h, Math.min(100, s + 15), Math.min(l + 12, 74));
    const glow = base ? '#ff6b81' : hsl2hex(h, Math.min(100, s + 10), Math.min(l + 24, 84));
    const [r, g, b] = [1, 3, 5].map(i => parseInt(a2.slice(i, i + 2), 16) / 255);
    const rs = document.documentElement.style;
    rs.setProperty('--crimson', hex); rs.setProperty('--neon', a2); rs.setProperty('--glow', glow);
    rs.setProperty('--on-accent', 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.62 ? '#141414' : '#fff');
    const preset = $$('.sw[data-c]').find(x => x.dataset.c.toLowerCase() === hex);
    $$('.sw[data-c]').forEach(x => x.classList.toggle('on', x === preset));
    const custom = $('.sw-custom');
    custom.classList.toggle('on', !preset); custom.style.setProperty('--c', hex);
    $('#accentName').textContent = preset ? preset.dataset.n : hex.toUpperCase();
    $('#customColor').value = hex;
    if (document.activeElement !== $('#hexInput')) $('#hexInput').value = hex.slice(1).toUpperCase();
    $('#hexInput').classList.remove('bad'); $('#hexHint').textContent = '';
    try { localStorage.setItem('stride-accent', hex); } catch (e) { /* storage blocked */ }
    if (DEVICE) A.setAccent(hex, a2, glow);
  }
  $$('.sw[data-c]').forEach(x => x.addEventListener('click', () => setAccent(x.dataset.c)));
  $('#customColor').addEventListener('input', e => setAccent(e.target.value));
  // Hex code: 6 digits (or 3, expanded), with or without #; applied as soon as it's complete
  const parseHex = v => {
    v = v.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(v)) v = v.split('').map(c => c + c).join('');
    return /^[0-9a-f]{6}$/i.test(v) ? '#' + v.toLowerCase() : null;
  };
  const hexIn = $('#hexInput');
  hexIn.addEventListener('input', () => {
    hexIn.value = hexIn.value.replace(/[^0-9a-f#]/gi, '').toUpperCase();
    const h = hexIn.value.replace(/^#/, '').length === 6 ? parseHex(hexIn.value) : null;
    if (h) setAccent(h);
  });
  const commitHex = () => {
    const h = parseHex(hexIn.value);
    if (h) { setAccent(h); hexIn.value = h.slice(1).toUpperCase(); hexIn.blur(); }
    else { hexIn.classList.add('bad'); $('#hexHint').textContent = 'Use 6 hex digits, like DC143C'; }
  };
  hexIn.addEventListener('keydown', e => { if (e.key === 'Enter') commitHex(); });
  hexIn.addEventListener('focus', () => document.body.classList.add('typing'));
  hexIn.addEventListener('blur', () => {
    document.body.classList.remove('typing');
    if (parseHex(hexIn.value)) commitHex(); else { hexIn.value = $('#customColor').value.slice(1).toUpperCase(); hexIn.classList.remove('bad'); $('#hexHint').textContent = ''; }
  });
  let savedAccent = null;
  try { savedAccent = localStorage.getItem('stride-accent'); } catch (e) { /* storage blocked */ }
  setAccent(DS ? DS.accent : /^#[0-9a-f]{6}$/i.test(savedAccent || '') ? savedAccent : '#DC143C');

  const LOOKS = { walkers: 'You and your usual self on the way to your goal', ridge: 'Today by hour in front of your usual day',
    climb: 'Steps adding up against your usual day', none: 'Only the line of text' };
  function setLook(v, save = true) {
    S.look = v; setSeg('look', v);
    $('#lookHint').textContent = LOOKS[v];
    if (save) { try { localStorage.setItem('stride-look', v); } catch (e) { /* storage blocked */ } renderUsual(); }
  }
  let savedLook = null;
  try { savedLook = localStorage.getItem('stride-look'); } catch (e) { /* storage blocked */ }
  setLook(LOOKS[savedLook] ? savedLook : 'walkers', false);
  try { if (localStorage.getItem('stride-ruler-sound') === '0') setSwitch('rulerSound', false); } catch (e) { /* storage blocked */ }

  // ---------- Panel (laptop preview only) ----------
  if (!DEVICE) {
  let pending = 0, walkT = 0;
  function startWalker() { if (!walkT && (pending > 0 || S.auto)) walkT = setInterval(walkTick, 90); }
  function walkTick() {
    const take = pending > 0 ? Math.min(pending, Math.max(1, Math.ceil(pending / 12))) : 0;
    pending -= take;
    const add = take + (S.auto ? 3 : 0);
    if (add) { S.steps += add; render(); }
    if (!pending && !S.auto) { clearInterval(walkT); walkT = 0; }
  }
  function walk(n) { pending += n; startWalker(); }
  $('#walkBtn').addEventListener('click', () => walk(50));
  $('#goalBtn').addEventListener('click', () => { if (S.steps + pending < S.goal) walk(S.goal - S.steps - pending + 12); });
  const slider = $('#stepSlider');
  slider.addEventListener('input', () => { pending = 0; S.steps = Number(slider.value); fillRange(slider); render(); });
  // a made-up usual day: the median same weekday of the fake history, spread over a typical day
  function fakeUsual() {
    const same = S.history.filter(x => x.date.getDay() === S.day.getDay()).map(x => x.steps).sort((a, b) => a - b);
    const total = same.length ? same[same.length >> 1] : 7000, sum = HOUR_SHAPE.reduce((a, b) => a + b, 0), curve = [0];
    for (let i = 0; i < 96; i++) curve.push(curve[i] + total * HOUR_SHAPE[i >> 2] / sum / 4);
    S.usual = { name: DAYF[S.day.getDay()], days: same.length, curve };
  }
  fakeUsual();
  const clk = $('#clockSlider');
  const setClock = m => { S.clock = m; clk.value = m; fillRange(clk); $('#clockVal').textContent = `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'am' : 'pm'}`; };
  setClock(17 * 60 + 30);
  clk.addEventListener('input', () => { setClock(Number(clk.value)); clock(); render(true); });
  $('#nextDay').addEventListener('click', () => {
    S.history.push({ date: S.day, steps: S.steps });
    if (S.history.length > 60) S.history.shift();
    const d = new Date(S.day); d.setDate(d.getDate() + 1);
    S.day = d; S.steps = 0; pending = 0; S.hit.clear(); rSel = null; pos = 0;
    fakeUsual();
    render(true);
    if (S.view === 'history') renderHistory(true);
    toast('New day, counter reset at midnight');
  });
  $('#resetDay').addEventListener('click', () => { S.steps = 0; pending = 0; render(true); });
  }

  function setSeg(group, val) { $$(`.pseg[data-group=${group}] button`).forEach(b => b.classList.toggle('on', b.dataset.val === val)); }
  $$('.pseg').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const g = seg.dataset.group, v = b.dataset.val;
    setSeg(g, v);
    if (g === 'look') setLook(v);
    if (g === 'theme') setSwitch('amoled', v === 'amoled');
    if (g === 'wstyle' && home) home.className = home.className.replace(/\bws-\w+/, 'ws-' + v);
    if (g === 'wall' && home) home.className = home.className.replace(/\bwp-\w+/, 'wp-' + v);
    if (g === 'wstyle' && DEVICE) A.setWidgetStyle(v);
  }));

  // ---------- Splash ----------
  function splash(then) {
    const sp = $('#splash'), feet = $('#spFeet'), bg = $('.sp-bg', sp), HALF = 152.9 / 2;
    sp.getAnimations({ subtree: true }).forEach(a => a.cancel());
    sp.classList.remove('hide');
    // sizes are read when used: on a cold start the page can run before the WebView has its size
    const width = () => app.clientWidth || innerWidth || screen.width;
    let cy = -1;
    const place = () => {
      if (cy < 0) cy = (app.clientHeight || innerHeight) / 2;
      feet.style.left = (width() / 2 - HALF) + 'px'; feet.style.top = (cy - HALF) + 'px';
    };
    place();
    const finish = () => { sp.classList.add('hide'); sp.getAnimations({ subtree: true }).forEach(a => a.cancel()); };
    if (reduce) { then(); setTimeout(finish, 150); return; }
    const out = 'cubic-bezier(.2,.7,.2,1)';
    const go = () => {
      // 1. press: back foot then front foot fill with the accent, sole dips, toes ripple big to small
      $$('.foot', feet).forEach((f, i) => {
        const d = i * 280;
        setTimeout(() => { if (S.haptics) try { if (DEVICE) A.tick(); else if (navigator.vibrate) navigator.vibrate(4); } catch (e) { /* older bridge */ } }, d);
        $('.sole', f).animate([{ transform: 'scale(1)' }, { transform: 'scale(.93)', offset: .4 }, { transform: 'scale(1)' }], { duration: 380, delay: d, easing: 'ease-out' });
        $('.sole .ac', f).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: d, easing: out, fill: 'forwards' });
        $$('.toe', f).forEach((t, k) => {
          const td = d + 120 + k * 55;
          t.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.4)', offset: .45 }, { transform: 'scale(1)' }], { duration: 320, delay: td, easing: 'ease-out' });
          $('.ac', t).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: td, fill: 'forwards' });
        });
      });
      // 2. step in: the feet shrink into the middle of the ring while Today comes up underneath
      // measured when the step starts, after fonts and today's numbers have settled the layout
      setTimeout(() => {
        const W = width(), a = app.getBoundingClientRect(), k = a.width / W, r = $('svg.ring').getBoundingClientRect();
        place();
        const dx = ((r.left + r.width / 2) - a.left) / k - W / 2, dy = ((r.top + r.height / 2) - a.top) / k - cy;
        feet.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: .72 }, { transform: `translate(${dx}px, ${dy}px) scale(.18)`, opacity: 0 }],
          { duration: 650, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
        bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: 'ease-out', fill: 'forwards' });
      }, 1050);
      setTimeout(then, 1050);
      setTimeout(finish, 1750);
    };
    if (!DEVICE) { setTimeout(go, 300); return; }
    // phone: Android keeps its own splash up until this frame is ready, then the two line up exactly
    let tries = 0;
    const ready = () => {
      let y = -1; try { y = A.splashY(); } catch (e) { /* older bridge */ }
      if ((y <= 0 || !app.clientWidth) && tries++ < 60) { setTimeout(ready, 16); return; }
      if (y > 0) { cy = y - app.getBoundingClientRect().top; place(); }
      setTimeout(() => { try { A.splashReady(); } catch (e) { /* older bridge */ } setTimeout(go, 90); }, 34);
    };
    ready();
  }
  if ($('#replay')) $('#replay').addEventListener('click', () => {
    go('today');
    ring.p = 0; ring.v = 0; drawRing(0);
    $$('.roll', app).forEach(el => { el.textContent = ''; el.dataset.v = ''; });
    splash(() => render(true));
  });

  // ---------- Clock + scale phones to the window ----------
  function clock() {
    const n = nowMin();                             // follows the panel's time slider
    $$('.sb-time').forEach(e => { e.textContent = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; });
  }
  function fit() {
    const s = innerWidth < 900 ? Math.min(1, (innerWidth - 32) / 390) : clamp((innerHeight - 90) / 844, 0.6, 1);
    document.documentElement.style.setProperty('--s', s.toFixed(3));
  }
  addEventListener('resize', fit);
  fit(); clock();
  if (!DEVICE) setInterval(clock, 15000);          // the fake status bar only exists in the laptop preview
  fillRange(goalRange);

  // ---------- Phone: settings from storage, live updates, notices ----------
  function notice(st) {
    const n = $('#notice');
    const msg = !st.hasSensor ? "This phone has no step-counter chip, so Stride can't count steps."
      : !st.permission ? 'Allow Physical activity so Stride can count your steps.' : '';
    n.classList.toggle('show', !!msg);
    $('#noticeText').textContent = msg;
    $('#noticeBtn').style.display = st.hasSensor && !st.permission ? '' : 'none';
    const SRC = { recording: 'Google Recording API · low power, works when Stride is closed', counter: 'Phone step counter',
      detector: 'Phone step detector', accel: 'Motion detector (this phone has no step sensor)', none: 'No step sensor found' };
    $('#sourceHint').textContent = (SRC[st.source] || st.source) + (st.boost && st.source !== 'accel' ? ' + Max accuracy' : '');
    const SHORT = { recording: 'Google Recording API', counter: 'Phone step counter', detector: 'Phone step detector', accel: 'Motion detector' };
    $('#sourceLine').textContent = st.feedDown ? 'Google stopped sending steps today, counting with the phone sensor'
      : SHORT[st.source] ? 'Counting with ' + SHORT[st.source] + (st.boost && st.source !== 'accel' ? ' and motion' : '') : '';
    $('#walklogHint').textContent = st.walklogError ? 'Last write failed: ' + st.walklogError : 'One line per walk in Download/Stride lab, at most 256 KB';
    $('#hcRow').style.setProperty('display', st.hcSupported ? '' : 'none', 'important');
    let ok = false; try { ok = A.batteryOk(); } catch (e) { /* older bridge */ }
    $('#batteryBtn').textContent = ok ? 'On' : 'Allow';
    $('#batteryBtn').disabled = ok;
  }
  // ---- In-app update (new versions are GitHub releases) ----
  let upd = null;
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  function renderUpdate(u) {
    const was = upd && upd.status;
    upd = u;
    const btn = $('#updBtn'), ready = u.status === 'ready';
    $('#updLbl').textContent = ready ? `Update to ${u.latest}` : `Stride ${u.current}`;
    $('#updHint').textContent = {
      checking: 'Checking…', downloading: `Downloading ${u.percent}%`, installing: 'Opening the installer…',
      permission: 'Allow "Install unknown apps" for Stride, then come back',
      error: u.error || 'Something went wrong',
      ready: `You have ${u.current}`,
      none: `Up to date · checked ${ago(u.checked)}`, idle: 'Not checked yet'
    }[u.status] || '';
    btn.textContent = ready ? 'Install' : u.status === 'error' ? 'Retry' : 'Check';
    btn.className = 'btn small ' + (ready ? 'primary' : 'ghost');
    btn.disabled = ['checking', 'downloading', 'installing'].includes(u.status);
    const notes = ready && u.notes ? u.notes.split('\n').filter(l => l.trim()).slice(0, 4).join(' · ') : '';
    $('#updNotesRow').hidden = !notes;
    $('#updNotes').textContent = notes;
    // banner each time the app opens while an update waits; "Later" hides it until the next open
    const busy = ['downloading', 'installing', 'permission'].includes(u.status);
    if (busy) ubTapped = true;
    const show = (ready && !ubLater) || (ubTapped && (busy || u.status === 'error'));
    $('#updBanner').classList.toggle('show', show);
    if (!show) return;
    $('#ubTitle').textContent = ready ? `Stride ${u.latest} is ready` : u.status === 'error' ? 'Update failed' : $('#updHint').textContent;
    $('#ubHint').textContent = ready ? (u.notes.split('\n').find(l => l.trim()) || `You have ${u.current}`) : u.status === 'error' ? (u.error || '') : `Stride ${u.latest}`;
    $('#ubGo').textContent = u.status === 'error' ? 'Retry' : 'Update';
    $('#ubGo').hidden = busy;
    $('#ubLater').textContent = busy ? 'Hide' : 'Later';
  }
  let ubLater = false, ubTapped = false;
  $('#ubLater').addEventListener('click', () => { ubLater = true; ubTapped = false; $('#updBanner').classList.remove('show'); });
  $('#ubGo').addEventListener('click', () => {
    ubTapped = true;
    if (!DEVICE) return renderUpdate({ ...upd, status: 'downloading', percent: 40 });
    if (upd.status === 'error') A.checkUpdate(); else A.installUpdate();
  });
  // the page stays loaded while Stride is in the background: coming back counts as opening it again
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { ubLater = false; if (upd) renderUpdate(upd); } });
  window.onUpdate = renderUpdate;
  $('#updBtn').addEventListener('click', () => {
    if (!DEVICE) return renderUpdate({ ...upd, status: upd.status === 'ready' ? 'downloading' : 'ready', percent: 40 });
    if (upd && upd.status === 'ready') A.installUpdate(); else A.checkUpdate();
  });
  if (DEVICE) { try { renderUpdate(JSON.parse(A.updateState())); } catch (e) { /* older bridge */ } }
  else renderUpdate({ current: '3.15', latest: '3.16', notes: 'Day ruler slides under a fixed needle\nCompass-style tick and tock', checked: Date.now() - 600000, status: 'none', percent: 0 });
  if (DEVICE) {
    goalRange.value = S.goal; $('#goalVal').textContent = fmt(S.goal); fillRange(goalRange);
    $('#heightVal').textContent = S.height + ' cm';
    $('#strideHint').textContent = `Stride ${Math.round(S.height * 0.415)} cm`;
    for (const k of ['amoled', 'haptics', 'boost', 'share', 'walklog', 'nudge']) $$(`.switch[data-key=${k}]`).forEach(sw => sw.setAttribute('aria-checked', String(S[k])));
    app.classList.toggle('amoled', S.amoled); setSeg('theme', S.amoled ? 'amoled' : 'obsidian');
    setSeg('wstyle', DS.wstyle);
    $('#noticeBtn').addEventListener('click', () => A.requestPermission());
    $('#batteryBtn').addEventListener('click', () => A.batteryExempt());
    $('#guideBtn').addEventListener('click', () => A.openBatteryGuide());
    notice(DS);
    // The app pushes a full snapshot after each sync, and step counts at most once a second.
    window.onState = st => {
      notice(st);
      if (st.today !== isoDay(S.day)) { loadDevice(st); S.hit.clear(); rSel = null; pos = 0; pos = 0; tapeKey = ''; hourCache.clear(); render(true); if (S.view === 'history') renderHistory(true); return; }
      S.hours = st.hours;
      S.history = loadHistory(st);
      S.usual = st.usual || null; S.notifOk = st.notifOk !== false;
      nudgeUi(); renderUsual();
      for (const k of ['boost', 'share', 'nudge']) { S[k] = st[k]; $$(`.switch[data-key=${k}]`).forEach(sw => sw.setAttribute('aria-checked', String(st[k]))); }
      stepTo(st.steps);
      renderHours();
    };
    // Calibrate & record. No prompt()/confirm(): Android's WebView ignores them without extra code.
    const mmss = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
    const showList = () => {
      const l = JSON.parse(A.recList());
      $('#recList').textContent = l.length ? `Saved in Download/Stride lab: ${l.length} · latest ${l[0].name} (${l[0].kb} KB)` : '';
    };
    let recTimer = 0;
    const recUi = () => {
      const st = JSON.parse(A.recStatus());
      const counting = !$('#recCountRow').hidden;
      $('#recBtn').textContent = st.on ? 'Stop' : 'Start';
      $('#recBtn').hidden = counting;
      $('#recPlace').disabled = st.on;
      if (st.on && !counting) $('#recMsg').textContent = `Recording ${mmss(st.seconds)} · chip ${st.chip} · motion ${st.peaks}`;
      clearTimeout(recTimer);
      if (st.on) recTimer = setTimeout(recUi, 1000);
    };
    $('#recBtn').addEventListener('click', () => {
      const st = JSON.parse(A.recStatus());
      if (!st.on) {
        const err = A.recStart($('#recPlace').value);
        $('#recMsg').textContent = err || 'Recording. Walk and count your steps.';
      } else if ($('#recPlace').value === 'car') {
        finish(0);
      } else {
        $('#recCountRow').hidden = false;            // keeps recording until the count is saved
        $('#recMsg').textContent = 'How many steps did you count?';
        $('#recCount').focus();
        setTimeout(() => $('#recCount').scrollIntoView({block: 'center', behavior: 'smooth'}), 350);   // after the keyboard opens
      }
      recUi();
    });
    const finish = t => {
      const place = $('#recPlace').value;
      const r = JSON.parse(A.recStop(t, true));
      $('#recCountRow').hidden = true; $('#recCount').value = '';
      $('#recMsg').textContent = r.error ? 'Not saved: ' + r.error
        : `You ${t} · chip ${r.chip} · motion ${place.startsWith('hand') || place === 'typing' ? r.hand : r.peaks}`
          + (r.calibrated ? ' · calibrated' : '') + ` · saved ${r.file}`;
      showList(); recUi();
    };
    $('#recSave').addEventListener('click', () => {
      const t = parseInt($('#recCount').value, 10);
      if (t > 0) finish(t); else $('#recMsg').textContent = 'Type the number of steps you counted.';
    });
    $('#recCount').addEventListener('keydown', e => { if (e.key === 'Enter') $('#recSave').click(); });
    $('#recCount').addEventListener('focus', () => {
      document.body.classList.add('typing');          // the tab bar would sit on top of the card
      setTimeout(() => $('#recCount').scrollIntoView({block: 'center'}), 350);
    });
    $('#recCount').addEventListener('blur', () => document.body.classList.remove('typing'));
    $('#recCancel').addEventListener('click', () => {
      A.recCancel(); $('#recCountRow').hidden = true; $('#recMsg').textContent = 'Discarded.'; recUi();
    });
    let resetArmed = 0;
    $('#learnReset').addEventListener('click', () => {
      if (!resetArmed) {
        $('#learnReset').textContent = 'Tap again to reset';
        resetArmed = setTimeout(() => { resetArmed = 0; $('#learnReset').textContent = 'Reset what Stride learned'; }, 4000);
        return;
      }
      clearTimeout(resetArmed); resetArmed = 0; $('#learnReset').textContent = 'Reset what Stride learned';
      A.learnReset(); $('#recMsg').textContent = 'Back to the default settings.';
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { recUi(); showList(); } });
    recUi(); showList();
  }

  // Count up one step at a time instead of jumping in batches.
  let target = S.steps, tweenT = 0;
  function stepTo(n) {
    target = n;
    if (document.hidden || n < S.steps || n - S.steps > 400) { clearTimeout(tweenT); tweenT = 0; S.steps = n; render(); return; }
    if (!tweenT && n > S.steps) tweenT = setTimeout(tweenTick, 0);
  }
  function tweenTick() {
    tweenT = 0;
    if (S.steps >= target) return;
    S.steps++;
    render();
    const left = target - S.steps;
    if (left > 0) tweenT = setTimeout(tweenTick, clamp(900 / left, 35, 320));
  }
  window.onSteps = n => stepTo(Number(n));

  // ---------- Boot ----------
  nudgeUi();
  render(true);
  splash(() => { W.me = W.ghost = -24; W.fast = performance.now() + 1200; S.steps = START_STEPS; checkHits(true); render(true); });
})();
