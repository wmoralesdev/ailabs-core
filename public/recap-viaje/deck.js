const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), smooth = (x, a = 0, b = 1) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
// Eases in and out, constant speed in between.
const cruise = (k, a = 0.22) => { const v = 1 / (1 - a); return k < a ? (v * k * k) / (2 * a) : k > 1 - a ? 1 - (v * (1 - k) ** 2) / (2 * a) : v * (k - a / 2); };
const pic = (src) => { const i = new Image(); i.src = src; return i; };
const copy = document.getElementById("copy");
const IMG = Object.fromEntries(Object.entries(MEDIA).map(([k, v]) => [k, Array.isArray(v) ? v.map(pic) : pic(v)]));
const NIGHT = "#0f0d17", SNOW = "#f5f4f8", PURPLE = "#614afc";
// Tools in story order: the mark is drawn, the name is for screen readers. The last grid cell is the door to the next layer.
const ALL_TOOLS = [["cursor", "Cursor"], ["codex", "Codex"], ["elevenlabs", "ElevenLabs"], ["spacexai", "Grok"], ["notion", "Notion"], ["devin", "Devin"]];
const TOOLS = ALL_TOOLS.filter(([k]) => (DATA.tools ?? []).includes(k));
const TILE = [["#37304f", SNOW], [SNOW, NIGHT], [PURPLE, SNOW], ["#b9aeff", NIGHT], [SNOW, NIGHT], ["#4d38dc", SNOW]];
const white = (img, w, h, ink = SNOW) => { const o = document.createElement("canvas"); o.width = w; o.height = h; const g = o.getContext("2d"); g.drawImage(img, 0, 0, w, h); g.globalCompositeOperation = "source-in"; g.fillStyle = ink; g.fillRect(0, 0, w, h); return o; };

const hash = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

/* ---------- the chain: what each layer is and the opening the next one lives in ----------
   `door` is four corners in the photo's own pixels, clockwise from top left; `mask` is
   the same opening minus the fingers that cover it. */
const PHONE = { photo: "phone", w: 1280, h: 1920, at: [735, 800], door: [[456, 227], [1064, 266], [1010, 1351], [402, 1336]],
  mask: [[456, 227], [1064, 266], [1028, 990], [960, 975], [915, 956], [893, 965], [888, 985], [900, 1028], [930, 1073], [983, 1118], [1021, 1136], [1010, 1351], [594, 1342], [594, 1200], [603, 1140], [597, 1073], [570, 1035], [525, 1014], [472, 1010], [428, 1020], [417, 1050]] };
const CLASS = { photo: "classroom", w: 1200, h: 900, at: [425, 450], door: [[304, 141], [555, 163], [526, 352], [280, 356]] };
const HALL = { photo: "hall", w: 1200, h: 900, at: [918, 450], door: [[722, 585], [1114, 611], [1117, 766], [721, 702]] };
const CHAIN = () => (ONE ? [{ ...PHONE }, { ...CLASS }, { ...HALL }, { art: "credits" }] : [
  { ...PHONE }, { ...CLASS }, { ...HALL }, { art: "wall" },
  { photo: "monitor", w: 1920, h: 1280, at: [590, 640], door: [[274, 272], [738, 234], [738, 740], [274, 831]] },
  { art: "tools" },
  { photo: "card", w: 1200, h: 900, at: [700, 450], door: [[610, 334], [825, 379], [776, 602], [559, 545]], mask: [[610, 334], [825, 379], [816, 416], [795, 423], [789, 442], [795, 460], [807, 469], [801, 493], [776, 602], [559, 545]] },
  { art: "people" },
  { photo: "laptop", w: 1200, h: 800, at: [636, 620], zoom: 1.35, door: [[525, 395], [791, 409], [752, 587], [480, 567]] },
  { art: "credits" },
]);

/* ---------- camera and drawing, the same for the page and for the video ---------- */
function Zoom(cv) {
  const c = cv.getContext("2d", { alpha: false }), L = CHAIN(), wall = document.createElement("canvas");
  let W, H, D, tiles = [], logos = {}, cells = [], s = {}, marks = [], total, cardF = 0, before = 0;
  const inv = ([a, b, d, e]) => { const q = a * e - b * d; return [e / q, -b / q, -d / q, a / q]; };
  const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const fit = (text, w) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.font = '600 100px "Plus Jakarta Sans"'; const m = c.measureText(text).width; c.restore(); return Math.min((w / m) * 100, H * 0.36); };

  function figure(g, text, size, y) { g.font = `600 ${size}px "Plus Jakarta Sans"`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = SNOW; g.fillText(text, 0, y); }
  // A number as exactly `want` dots on a tight grid: where each one ends up.
  function dotted(text, size, y, want) {
    const o = document.createElement("canvas"), w = (o.width = Math.ceil(W * 2)), h = (o.height = Math.ceil(H * 2)), g = o.getContext("2d", { willReadFrequently: true });
    g.scale(2, 2); g.translate(W / 2, H / 2); figure(g, text, size, y); const px = g.getImageData(0, 0, w, h).data;
    const sample = (d) => { const p = []; let row = 0; for (let v = 0; v < H; v += d * 0.866, row++) for (let u = (row % 2) * d * 0.5; u < W; u += d) if (px[(((v * 2) | 0) * w + ((u * 2) | 0)) * 4 + 3] > 128) p.push([u - W / 2, v - H / 2]); return p; };
    let lo = 1.5, hi = 60, pts = sample(lo), step = lo;
    for (let k = 0; k < 16; k++) { const mid = (lo + hi) / 2, p = sample(mid); if (p.length >= want) { pts = p; step = mid; lo = mid; } else hi = mid; }
    const n = Math.min(want, pts.length); return { r: step * 0.43, pts: Array.from({ length: n }, (_, i) => pts[Math.floor((i * pts.length) / n)]) };
  }
  // `f` is the seconds since the number came into view: the dots fly in and lock into place.
  function forming(dots, f, colors) {
    const paths = colors.map(() => new Path2D());
    dots.pts.forEach(([x, y], i) => {
      const k = clamp((f - hash(i, 8) * 0.6) / 0.9), e = 1 - (1 - k) ** 4, a = hash(i, 1) * 6.283, far = 0.25 + hash(i, 2) * 0.75, sx = Math.cos(a) * W * 0.62 * far, sy = Math.sin(a) * H * 0.56 * far, r = dots.r * (0.55 + 0.45 * e), swirl = Math.sin(e * Math.PI) * 26;
      const px = sx + (x - sx) * e + Math.cos(a + 1.6) * swirl, py = sy + (y - sy) * e + Math.sin(a + 1.6) * swirl, p = paths[i % colors.length]; p.moveTo(px + r, py); p.arc(px, py, r, 0, 6.283);
    });
    paths.forEach((p, i) => { c.fillStyle = colors[i]; c.fill(p); });
  }
  // The biggest hole inside the number (the eye of a 6, an 8, a 0): that is the way through.
  function eye(text, size, y) {
    const o = document.createElement("canvas"), w = (o.width = Math.ceil(W)), h = (o.height = Math.ceil(H)), g = o.getContext("2d", { willReadFrequently: true });
    g.translate(W / 2, H / 2); figure(g, text, size, y);
    const px = g.getImageData(0, 0, w, h).data, seen = new Uint8Array(w * h); let best = null;
    for (let n = 0; n < w * h; n++) {
      if (seen[n] || px[n * 4 + 3] > 110) continue;
      const q = [n]; seen[n] = 1; let count = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, edge = false;
      while (q.length) {
        const k = q.pop(), x = k % w, yy = (k / w) | 0; count++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, yy); y1 = Math.max(y1, yy);
        if (!x || !yy || x === w - 1 || yy === h - 1) edge = true;
        for (const m of [x && k - 1, x < w - 1 && k + 1, yy && k - w, yy < h - 1 && k + w]) if (m && !seen[m] && px[m * 4 + 3] <= 110) { seen[m] = 1; q.push(m); }
      }
      if (!edge && count > 30 && (!best || count > best.count)) best = { count, x: (x0 + x1 + 1) / 2 - W / 2, y: (y0 + y1 + 1) / 2 - H / 2, rx: (x1 - x0 + 1) / 2, ry: (y1 - y0 + 1) / 2 };
    }
    // A number with no eye (17, 23) opens through a round window under it.
    return best ?? { x: 0, y: y + size * 0.62, rx: W * 0.1, ry: W * 0.1 };
  }

  this.layers = L;
  this.size = (w, h, d) => {
    W = w; H = h; D = d; cv.width = Math.round(W * D); cv.height = Math.round(H * D);
    const gap = 8, tw = (W - 48 - gap * 3) / 4, top = 90, th = (H - 172 - top - gap * 6) / 7, g = wall.getContext("2d");
    wall.width = cv.width; wall.height = cv.height; g.scale(D, D); g.imageSmoothingQuality = "high";
    tiles = IMG.wall.map((im, i) => {
      const x = 24 + (i % 4) * (tw + gap), y = top + Math.floor(i / 4) * (th + gap), k = Math.max(tw / im.naturalWidth, th / im.naturalHeight), iw = im.naturalWidth * k, ih = im.naturalHeight * k;
      g.save(); g.beginPath(); g.roundRect(x, y, tw, th, 10); g.clip(); g.drawImage(im, x - (iw - tw) / 2, y - (ih - th) * 0.38, iw, ih); g.restore();
      return [x - W / 2, y - H / 2, tw, th];
    });
    // Four rows over a title of two lines; the photo takes the last two of the right column.
    const words = clamp(W * 0.104, 36, 48) * 1.06 * 2 + 64, tw2 = (W - 60) / 2, t = Math.min(tw2, (H - 96 - words - 36) / 4);
    cells = [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [0, 3], [1, 2, 2]].map(([x, y, tall = 1]) => [-tw2 - 6 + x * (tw2 + 12), -H / 2 + 96 + y * (t + 12), tw2, t * tall + 12 * (tall - 1)]);
    for (const [i, [k]] of TOOLS.entries()) { const im = IMG[k], r = (im.naturalWidth || 1) / (im.naturalHeight || 1), b = Math.round(t * 0.56 * D); logos[k] = white(im, r >= 1 ? b : b * r, r >= 1 ? b / r : b, TILE[i][1]); }
    total = dotted(String(DATA.attended), W * 0.56, -H * 0.12, 420);
    for (const l of L) {
      if (l.photo) {
        l.s = Math.max(W / l.w, H / l.h) * (l.zoom ?? 1); const hx = W / 2 / l.s, hy = H / 2 / l.s;
        l.cx = clamp(l.at[0], hx, l.w - hx); l.cy = clamp(l.at[1], hy, l.h - hy);
        const to = ([x, y]) => [(x - l.cx) * l.s, (y - l.cy) * l.s]; l.q = l.door.map(to); l.m = (l.mask ?? l.door).map(to); l.soft = l.mask?.map((p, i) => i > 2 && i !== 11 && i !== 12 && !l.door.some((d) => d[0] === p[0] && d[1] === p[1]));
      } else if (l.art === "wall") { l.q = l.m = box(...tiles[21]); l.round = 10; }
      else if (l.art === "tools") { l.q = l.m = box(...cells[6]); l.round = 24; l.dots = { pts: [] }; l.lead = 0.7; marks = []; }
      else if (l.art === "people") {
        l.text = String(DATA.met); l.size = fit(l.text, W - 40); l.y = -H * 0.1; const e = (l.eye = eye(l.text, l.size, l.y));
        l.q = box(e.x - e.rx, e.y - e.ry, e.rx * 2, e.ry * 2); l.m = Array.from({ length: 60 }, (_, i) => [e.x + Math.cos(i * 0.10472) * e.rx * 0.97, e.y + Math.sin(i * 0.10472) * e.ry * 0.97]);
        l.dots = dotted(l.text, l.size, l.y, DATA.met);
        { const b = (l.back = { photo: "crowd", w: 1200, h: 900, s: Math.max(W / 1200, H / 900) }); b.cx = 600; b.cy = 450; }
        l.k0 = 1 / Math.hypot(W / 2 / e.rx, H / 2 / e.ry) / 1.12;
      } else { l.text = usd(DATA.credits.total); l.size = fit(l.text, W - 48); l.y = -H / 2 + Math.max(170, H * (ONE ? 0.36 : 0.27)); l.dots = dotted(l.text, l.size, l.y, 700); continue; }
      const [A, B, C, E] = l.q, half = (p, r, q, o) => [(p[0] - r[0] + q[0] - o[0]) / 2, (p[1] - r[1] + q[1] - o[1]) / 2], u = half(B, A, C, E), v = half(E, A, C, B), lu = Math.hypot(...u), lv = Math.hypot(...v);
      // The next frame fits inside the opening with room to spare, so its edges are never seen on arrival.
      l.k = l.k0 ?? Math.min(lu / W, lv / H) / 1.16; l.p = [(A[0] + B[0] + C[0] + E[0]) / 4, (A[1] + B[1] + C[1] + E[1]) / 4];
      l.R = [u[0] / lu, u[1] / lu, v[0] / lv, v[1] / lv]; l.Ri = inv(l.R);
    }
  };
  function view(l, t) {
    if (!l.k) return [1, 0, 0, 1, 0, 0];
    const S = 1 / l.k, z = S ** t, e = smooth(t), [a, b, d, f] = l.Ri.map((v, i) => z * ((i % 3 ? 0 : 1) * (1 - e) + v * e)), g = (1 - S ** -t) / (1 - 1 / S), x = l.p[0] * g, y = l.p[1] * g;
    return [a, b, d, f, -(a * x + d * y), -(b * x + f * y)];
  }
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const use = (m) => c.setTransform(D * m[0], D * m[1], D * m[2], D * m[3], D * (m[4] + W / 2), D * (m[5] + H / 2));
  const flood = (color) => { c.fillStyle = color; c.fillRect(-W * 4, -H * 4, W * 8, H * 8); };
  function photo(l) {
    const w = l.w * l.s, h = l.h * l.s, x = -l.cx * l.s, y = -l.cy * l.s;
    // An opening shows a little past the photo's edges: mirror it there.
    for (const i of [0, -1, 1]) for (const j of [0, -1, 1]) { c.save(); c.translate(i ? x + (i > 0 ? 2 * w : 0) : x, j ? y + (j > 0 ? 2 * h : 0) : y); c.scale(i ? -1 : 1, j ? -1 : 1); c.drawImage(IMG[l.photo], 0, 0, w + 1, h + 1); c.restore(); }
  }
  const art = {
    wall() {
      flood(NIGHT); c.drawImage(wall, -W / 2, -H / 2, W, H);
      tiles.forEach(([x, y, w, h], i) => { const a = 0.62 * (1 - clamp(s.lit - i, 0, 4) / 4); if (a > 0.01) { c.fillStyle = `rgba(15,13,23,${a})`; c.fillRect(x - 1, y - 1, w + 2, h + 2); } });
    },
    tools() {
      flood(NIGHT);
      TOOLS.forEach(([k, name], i) => {
        const [x, y, wide, t] = cells[i], mid = x + wide / 2, g = logos[k], w = g.width / D, h = g.height / D;
        // Each tile opens as the camera comes in, then its mark assembles.
        const open = smooth((L[5].f ?? 0) - i * 0.12, 0, 0.35); if (!open) return;
        c.save(); c.translate(mid, y + t / 2); c.scale(open, open); c.translate(-mid, -y - t / 2);
        c.fillStyle = TILE[i][0]; c.beginPath(); c.roundRect(x, y, wide, t, 24); c.fill(); {
          // The mark assembles inside its own tile as the camera comes in.
          const m = (marks[i] ??= inkPoints((q) => q.drawImage(g, mid - w / 2, y + t / 2 - h / 2, w, h), mid - t / 2, y, t, t, t * 0.0215)), path = new Path2D(), f = L[5].f ?? 0;
          m.forEach(([px, py, ink], j) => { const k = clamp((f - i * 0.1 - hash(j, 8) * 0.35) / 0.8); if (!k) return; const e = 1 - (1 - k) ** 4, a = hash(j, 1) * 6.283, d = t * 0.34 * (1 - e) * (0.4 + hash(j, 2) * 0.6), rr = t * 0.0101 * e * ink; path.moveTo(px + Math.cos(a) * d + rr, py + Math.sin(a) * d); path.arc(px + Math.cos(a) * d, py + Math.sin(a) * d, rr, 0, 6.283); });
          c.fillStyle = TILE[i][1]; c.fill(path);
        }
        c.restore();
      });
    },
    people(l) { flood(PURPLE); photo(l.back); forming(l.dots, l.f, [SNOW]); },
    credits(l) { flood(NIGHT); if (!s.public) forming(l.dots, l.f, ["#8f7dfd", "#b9aeff"]); } // money stays out of the shared piece,
  };
  // What the phone shows once the camera is back out.
  function card() {
    flood(NIGHT);
    if (ONE) photo(L[1]); else c.drawImage(wall, -W / 2, -H / 2, W, H);
    c.fillStyle = "rgba(15,13,23,.68)"; c.fillRect(-W * 2, -H * 2, W * 4, H * 4);
    forming(total, cardF, [SNOW, "#b9aeff"]); c.fillStyle = SNOW; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `600 ${W * 0.095}px "Plus Jakarta Sans"`; c.fillText(ONE ? "evento con Ai Labs" : "eventos con Ai Labs", 0, H * 0.065);
  }
  function trace(pts, round, soft) { c.beginPath(); if (round) c.roundRect(pts[0][0], pts[0][1], pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], round); else { pts.forEach(([x, y], i) => { const n = pts[(i + 1) % pts.length]; if (!i) c.moveTo(x, y); else if (soft?.[i]) c.quadraticCurveTo(x, y, (x + n[0]) / 2, (y + n[1]) / 2); else c.lineTo(x, y); }); c.closePath(); } }
  function layer(i, m, shade, depth) {
    const l = L[i]; use(m); if (l.photo) photo(l); else art[l.art](l);
    if (shade > 0.01) { c.fillStyle = `rgba(15,13,23,${shade})`; c.fillRect(-W * 4, -H * 4, W * 8, H * 8); }
    if (depth <= 0 || !l.k || !L[i + 1]) return;
    const next = mul(m, [...l.R.map((v) => v * l.k), ...l.p]), t = s.z - i;
    const pass = (pts, a, fn) => { if (a <= 0) return; use(m); c.save(); c.globalAlpha = a; trace(pts, l.round, pts === l.m ? l.soft : null); c.clip(); fn(); c.restore(); };
    const inside = () => layer(i + 1, next, 0.3 * (1 - smooth(t, 0.2, 0.78)), depth - 1);
    if (!i && s.final >= 1) { const show = () => { use(next); card(); }; pass(l.m, 1, show); return pass(l.q, smooth(t, 0.3, 0.75), show); }
    pass(l.m, l.art === "people" ? smooth(l.f, 0.7, 1.4) : 1, inside);
    if (!i && s.final > 0) pass(l.m, s.final, () => { use(next); card(); });
    // Past the halfway point the fingers over the opening give way.
    if (l.mask) pass(l.q, smooth(t, 0.35, 0.8), inside);
  }
  this.draw = (state, time) => {
    s = state; const dt = clamp(time - before, 0, 60) / 1000; before = time;
    // Each number starts forming just before the camera lands, and stays formed on the way back.
    L.forEach((l, k) => { if (!l.dots) return; l.f = s.still ? 9 : s.z >= k - (l.lead ?? 0.2) ? (l.f ?? 0) + dt : s.z < k - 1.2 && !s.back ? 0 : (l.f ?? 0); });
    cardF = s.still ? 9 : s.final ? cardF + dt : 0;
    const i = Math.min(L.length - 1, Math.max(0, Math.floor(s.z + 1e-6))), t = clamp(s.z - i), l = L[i], m = view(l, t);
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = NIGHT; c.fillRect(0, 0, cv.width, cv.height);
    layer(i, m, 0, 2);
    // You: the purple dot that waits inside the next opening.
    if (l.p && !s.final) {
      const x = m[0] * l.p[0] + m[2] * l.p[1] + m[4], y = m[1] * l.p[0] + m[3] * l.p[1] + m[5], fade = 1 - smooth(t, 0.5, 0.9), ring = reduced ? 0.4 : (time / 1300) % 1, r = l.art === "people" ? Math.min(11, l.eye.rx * 0.4) : 12, seen = (l.art === "people" ? smooth(l.f, 0.8, 1.4) : 1) * (s.you ?? 1);
      c.setTransform(D, 0, 0, D, D * (x + W / 2), D * (y + H / 2)); c.globalAlpha = fade * seen; c.fillStyle = PURPLE; c.strokeStyle = SNOW; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.fill(); c.stroke();
      c.globalAlpha = fade * seen * (1 - ring); c.beginPath(); c.arc(0, 0, r + 2 + ring * 30, 0, 6.283); c.stroke(); c.globalAlpha = 1;
    }
    c.setTransform(D, 0, 0, D, 0, 0); return c;
  };
}

/* ---------- type printed in dots ---------- */
// Where the dots go for whatever `paint` draws inside the box, `pitch` apart on a tight grid.
const lab = document.createElement("canvas"), lg = lab.getContext("2d", { willReadFrequently: true });
function inkPoints(paint, x, y, w, h, pitch) {
  const q = 3; lab.width = Math.ceil(w * q); lab.height = Math.ceil(h * q); lg.setTransform(q, 0, 0, q, -x * q, -y * q); lg.fillStyle = "#000"; paint(lg);
  const px = lg.getImageData(0, 0, lab.width, lab.height).data, out = []; let row = 0;
  for (let v = pitch / 2; v < h; v += pitch * 0.866, row++) for (let u = (row % 2 ? pitch : pitch / 2); u < w; u += pitch) {
    let sum = 0, k = 0; const e = pitch * 0.46;
    for (let b = -e; b <= e; b += e / 2) for (let a = -e; a <= e; a += e / 2) { const i = Math.round((u + a) * q), j = Math.round((v + b) * q); k++; if (i >= 0 && j >= 0 && i < lab.width && j < lab.height) sum += px[(j * lab.width + i) * 4 + 3]; }
    const ink = sum / k / 255; if (ink > 0.36) out.push([x + u, y + v, Math.min(1, Math.sqrt(ink) * 1.04)]);
  }
  return out;
}
const pitchOf = (size) => clamp(size * (size > 70 ? 0.06 : 0.05), 1.8, 6);
const DOT = 0.47; // radius of a full dot, as a share of the pitch: neighbours never touch
const Ink = (() => {
  const el = document.getElementById("ink"), g = el.getContext("2d"); let sets = [], leaving = 0;
  function aim(set, quick) {
    const node = set.node, css = getComputedStyle(node), size = parseFloat(css.fontSize), weight = css.fontWeight, p = pitchOf(size), range = document.createRange(), words = [];
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); let t;
    while ((t = walk.nextNode())) for (const m of t.data.matchAll(/[^ \n]+/g)) { range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length); const b = range.getBoundingClientRect(); words.push([m[0], b.left, b.top, b.width, b.height]); }
    const pts = [];
    for (const [w, x, y, bw, bh] of words) pts.push(...inkPoints((c) => {
      c.font = `${weight} ${size}px "Plus Jakarta Sans"`; c.textBaseline = "alphabetic"; const m = c.measureText(w), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
      // Squeeze the word to the width the page gave it, so letter spacing matches in every browser.
      c.translate(x, y + (bh - up - down) / 2 + up); c.scale(bw / m.width, 1); c.fillText(w, 0, 0);
    }, x - 4, y - 6, bw + 8, bh + 12, p));
    const old = set.dots;
    set.dots = pts.map(([tx, ty, ink], i) => {
      const r = p * DOT * ink;
      const d = old.length ? old[Math.floor((i * old.length) / pts.length)] : null;
      if (reduced) return { x: tx, y: ty, tx, ty, r, wait: 0, a: 1 };
      if (d) return { x: d.x, y: d.y, tx, ty, r, wait: 0, a: d.a };
      const a = hash(i, 1) * 6.283, far = 40 + hash(i, 2) * 150; return { x: tx + Math.cos(a) * far, y: ty + Math.sin(a) * far, tx, ty, r, wait: quick ? 0 : hash(i, 3) * 260 + (tx / innerWidth) * 220 + set.late, a: 0 };
    });
  }
  return {
    size(d) { el.width = innerWidth * d; el.height = innerHeight * d; g.setTransform(d, 0, 0, d, 0, 0); this.d = d; sets.forEach((s) => aim(s, true)); },
    set() { leaving = 0; sets = [...copy.querySelectorAll(".ink")].map((node, i) => { const s = { node, dots: [], late: i * 160, c: node.dataset.c ?? SNOW }; aim(s); return s; }); },
    again(node) { const s = sets.find((x) => x.node === node); if (s) aim(s); },
    leave() { leaving = performance.now(); },
    draw(time, dt) {
      const W = innerWidth, H = innerHeight; g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, W, H);
      const out = leaving ? clamp((time - leaving) / 380) : 0; if (out >= 1) { sets = []; return; }
      const k = 1 - Math.exp(-dt / 120), push = out * out * 1.3; g.globalAlpha = 1 - out;
      for (const s of sets) {
        const ink = 1 - out; g.globalAlpha = ink;
        const solid = new Path2D(), soft = new Path2D();
        for (const p of s.dots) {
          if (p.wait > 0) { p.wait -= dt; continue; }
          p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.a += (1 - p.a) * k * 1.3;
          const x = p.x + (p.x - W / 2) * push, y = p.y + (p.y - H / 2) * push, r = p.r * (0.45 + 0.55 * p.a) * (1 + push), to = p.a > 0.6 ? solid : soft; to.moveTo(x + r, y); to.arc(x, y, r, 0, 6.283);
        }
        g.fillStyle = s.c; g.fill(solid); g.globalAlpha = 0.5 * ink; g.fill(soft);
      }
      g.globalAlpha = 1;
    },
  };
})();

/* ---------- the story ---------- */
// Ground, ink and mark of each card; a tool without a mark of ours goes by its name.
const CARD = { Codex: [SNOW, NIGHT, "codex"], "Codex y OpenAI": [SNOW, NIGHT, "codex"], ElevenLabs: ["#b9aeff", NIGHT, "elevenlabs"], Cursor: [PURPLE, SNOW, "cursor"], Devin: ["#37304f", SNOW, "devin"] };
const rows = DATA.credits.lines.map(([n, v], i) => { const [bg, ink, mark] = CARD[n] ?? CARD.Devin; return `<li style="background:${bg};color:${ink};--i:${i}">${mark ? `<i style="--m:url(${MEDIA[mark]})"></i>` : ""}<span>${n}</span><b>${usd(v)}</b></li>`; }).join("");
const hello = { at: 0, hold: 2900, copy: `<p class="eyebrow">${DATA.name ? `${DATA.name}, esto` : "Esto"} empezó así</p><p class="ink big">Tu recorrido con Ai&nbsp;Labs</p><p class="note">Seguí el punto morado. Sos vos.</p>` };
const first = { at: 1, hold: 3300, copy: `<p class="eyebrow">Tu primer evento</p><p class="ink big">${DATA.first[0]}</p><p class="note">${DATA.first[1]}. ${DATA.first[2]} personas en la sala, contándote.</p><p class="credit">Foto de archivo de la comunidad</p>` };
const money = (at) => ({ at, hold: 3800, look: "plain cards", copy: `<span class="sr">${usd(DATA.credits.total)}</span><p class="ink big mid">en créditos para seguir construyendo</p>${ONE ? "" : `<p class="note">Unos ${usd(Math.round(DATA.credits.total / DATA.attended))} por evento.</p>`}<ul class="stack">${rows}</ul>` });
const num = (n) => new Intl.NumberFormat("es-SV").format(n);
const ARCHIVE = `<p class="credit">Foto de archivo de la comunidad</p>`;
const STOPS = ONE ? [hello, first,
  { at: 2, hold: 3300, look: "open", count: DATA.after, copy: `<p class="eyebrow">Después de ese día llegaron</p><p class="ink num" id="count" aria-hidden="true">0</p><span class="sr">${num(DATA.after)}</span><p class="ink big mid">personas más</p><p class="note">Vos ya habías estado ahí.</p>${ARCHIVE}` }, DATA.credits.total > 0 && money(3)].filter(Boolean) : [hello, first,
  { at: 2, hold: 3700, look: "open", count: DATA.after, copy: `<p class="eyebrow">Después de ese día llegaron</p><p class="ink num wide" id="count" aria-hidden="true">0</p><span class="sr">${num(DATA.after)}</span><p class="ink big mid">personas más</p>${DATA.founder ? `<p class="note">Vos estuviste desde el primer evento.</p>` : ""}${ARCHIVE}` },
  { at: 3, hold: 3000, look: "plain", copy: `<p class="ink big mid one">Ya van ${DATA.attended} eventos</p>${DATA.top <= 30 ? `<p class="note">Estás en el ${DATA.top}% que más ha ido.</p>` : ""}<p class="credit">Fotos de archivo de la comunidad</p>` },
  DATA.vibe && { at: 4, hold: 3200, copy: `<p class="eyebrow">Tu ambiente</p><p class="ink big">${DATA.vibe.name}</p><p class="note">${DATA.vibe.n} de tus ${DATA.attended} eventos fueron ${DATA.vibe.of}.</p>${ARCHIVE}` },
  TOOLS.length > 1 && { at: 5, hold: 3000, look: "plain", copy: `<p class="ink big mid">${TOOLS[0][0] === "cursor" ? "De Cursor a todo esto" : "Todo lo que probaste"}</p><span class="sr">Probaste ${TOOLS.map(([, n]) => n).join(", ")}</span>` },
  { at: 7, hold: 3200, look: "plain", copy: `<span class="sr">${DATA.met}</span><p class="ink big mid">personas pasaron por las mismas salas que vos</p>` },
  DATA.close > 1 && { at: 8, hold: 3400, copy: `<p class="eyebrow">Con una de ellas coincidiste</p><p class="ink num" data-c="#c9c1ff">${DATA.close}</p><p class="ink big mid">veces</p><p class="note">¿Ya sabés quién es?</p>` }, DATA.credits.total > 0 && money(9)].filter(Boolean);
const END = ONE ? `<p class="ink big">Todo esto en un solo evento</p>` : `<p class="ink big">Todo esto lo viviste vos</p>`;
const tile = (cls, big, text, extra = "") => `<li class="${cls}">${extra}<b>${big}</b><span>${text}</span></li>`;
const tools = ONE || !TOOLS.length ? "" : `<li class="t-tools"><span>Probaste</span>${TOOLS.map(([k, name]) => `<i role="img" aria-label="${name}" style="--m:url(${MEDIA[k]})"></i>`).join("")}</li>`;
const firstTile = `<li class="t-first" style="--p:url(${MEDIA.classroom})"><span>Primer evento, foto de archivo</span><b>${DATA.first[0]}</b><span>${DATA.first[1]}</span></li>`;
const dotted = (n) => `<b class="ink num">${n}</b>`;
const SUMMARY = `<h1 class="ink">${DATA.name ? `${DATA.name}, ` : ""}${ONE || !DATA.vibe ? "este fue tu recorrido" : `lo tuyo es ${DATA.vibe.name.toLowerCase()}`}</h1><ul class="${ONE ? "bento one" : "bento"}">` + (ONE
  ? `<li class="t-a">${dotted(DATA.first[2])}<span>personas en la sala, contándote</span></li>${DATA.credits.total ? `<li class="t-b">${dotted(usd(DATA.credits.total))}<span>en créditos</span></li>` : `<li class="t-b">${dotted(1)}<span>evento</span></li>`}${firstTile}${tile("t-e", num(DATA.after), "llegaron después")}`
  : `<li class="t-a" style="--p:url(${MEDIA.crowd})">${dotted(DATA.met)}<span>personas en las mismas salas</span></li><li class="t-b">${dotted(DATA.attended)}<span>eventos</span></li>${DATA.credits.total ? tile("t-c", usd(DATA.credits.total), "en créditos") : tile("t-c", DATA.months, DATA.months === 1 ? "mes con eventos" : "meses con eventos")}${tile("t-d", num(DATA.after), "llegaron después")}${tile("t-e", DATA.close, DATA.close === 1 ? "vez con una misma persona" : "veces con una misma persona")}${firstTile}${DATA.top <= 30 ? tile("t-f", `${DATA.top}%`, "más activo") : tile("t-f", DATA.months, DATA.months === 1 ? "mes" : "meses")}${tools}`)
  + `</ul><div class="actions">${ONE ? `<a class="btn" href="/events" target="_top">Ver próximos eventos</a><button class="link" data-share>Compartir</button>` : `<button class="btn" data-share>Compartir mi recorrido</button><a class="link" href="/events" target="_top">Ver próximos eventos</a>`}<button class="link" data-again>Verlo otra vez</button></div>`;

const cv = document.getElementById("c"), nav = document.getElementById("nav"), zoom = new Zoom(cv);
const st = { z: 0, lit: 0, final: 0 };
let last2 = null, summary = false; // the last flight, into the phone, and the page it lands on
let n = 0, at = 0, move = null, ended = false, busy = 0, ready = false, held = 0, last = 0;
nav.innerHTML = STOPS.map(() => "<span><i></i></span>").join("");
document.getElementById("lockup").src = MEDIA.lockup;
/* ---------- the way in: the page around the frame signs the person in and finds their figures ---------- */
const ENTRAR = new URLSearchParams(location.search).get("entrar");
let gate = ENTRAR ? (ENTRAR === "1" ? "start" : ENTRAR) : null, who = "";
const HOST = window.parent !== window && window.parent.__recapBridge ? window.parent : null;
const ask = (action, value) => HOST.postMessage({ recap: action, value }, location.origin);
addEventListener("message", (e) => { if (e.origin !== location.origin || !e.data?.gate) return; if (e.data.who) who = e.data.who; enter(e.data.gate, true); });
const esc = (s) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const masked = (e) => { const [u = "", d = ""] = e.split("@"); return esc(`${u[0] ?? ""}${"•".repeat(Math.max(2, Math.min(5, u.length - 1)))}@${d}`); };
const EVENTS = `<a class="btn" href="/events" target="_top">Ver próximos eventos</a>`;
const GOOGLE = `<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.2 5.6c4.2-3.9 7.1-9.7 7.1-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.2-5.6c-2 1.4-4.7 2.3-8.7 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>`;
const GATE = {
  start: () => ({ look: "gate", copy: `<p class="eyebrow">Recap de la comunidad</p><p class="ink big">Mirá lo que viviste en Ai&nbsp;Labs</p><p class="note">Entrá con el correo que usaste en Luma. Con ese encontramos tus eventos.</p><div class="gate-do"><button class="btn snow" type="button" data-go="google">${GOOGLE}Continuar con Google</button><button class="btn quiet" type="button" data-go="email">Entrar con mi correo</button></div><p class="fine">Solo vos ves tus números. A las demás personas solo las contamos.</p>` }),
  email: () => ({ look: "gate form", copy: `<p class="eyebrow">Paso 1 de 2</p><p class="ink big mid">¿Con qué correo te registrás en Luma?</p><form id="mail" class="gate-do"><label class="sr" for="mailIn">Correo</label><input id="mailIn" class="field" type="email" autocomplete="email" inputmode="email" placeholder="tu@correo.com" required value="${esc(who)}"><button class="btn" type="submit">Mandarme un código</button><button class="link" type="button" data-go="start">Volver</button></form>` }),
  code: () => ({ look: "gate form", copy: `<p class="eyebrow">Paso 2 de 2</p><p class="ink big mid">Revisá tu correo</p><p class="note">Te mandamos un código de 6 números a ${masked(who)}.</p><form id="otp" class="gate-do"><label class="sr" for="otpIn">Código de 6 números</label><input id="otpIn" class="field code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="••••••" required><button class="btn" type="submit">Entrar</button><div class="row"><button class="link" type="button" data-go="code">Reenviar código</button><button class="link" type="button" data-go="email">Usar otro correo</button></div></form>` }),
  look: () => ({ look: "gate", copy: `<p class="ink big">Buscando tu recorrido</p><p class="note">Contando tus eventos y la gente con la que coincidiste.</p><p class="wait" role="status" aria-label="Cargando"><i></i><i></i><i></i></p>` }),
  none: () => ({ look: "gate", copy: `<p class="who">${esc(who)}</p><p class="ink big mid">No encontramos ese correo en Luma</p><p class="note">Si te registraste con otro, entrá con ese. Si todavía no has ido a ninguno, mirá los próximos.</p><div class="gate-do"><button class="btn" type="button" data-go="email">Probar con otro correo</button><a class="link" href="/events" target="_top">Ver próximos eventos</a></div>` }),
  new: () => ({ look: "gate", copy: `<p class="who">${esc(who)}</p><p class="ink big mid">Te registraste, pero todavía no te vimos llegar</p><p class="note">Tu recorrido empieza en tu primer evento. Elegí uno y venite.</p><div class="gate-do">${EVENTS}<button class="link" type="button" data-go="email">Entrar con otro correo</button></div>` }),
};
function enter(to, told) {
  if (HOST && !told && (to === "google" || (to === "email" && HOST.__recapBridge === "clerk"))) { ask("signin", to); if (HOST.__recapBridge === "clerk") return; to = "look"; }
  if (to === "google") to = "look";
  gate = to; say();
}
function say() {
  const g = gate && GATE[gate]();
  document.body.dataset.look = g ? g.look : summary ? "summary" : ended ? "" : (STOPS[n].look ?? ""); copy.innerHTML = g ? g.copy : summary ? SUMMARY : ended ? END : STOPS[n].copy; at = performance.now();
  if (g) copy.querySelector("input")?.focus({ preventScroll: true });
  Ink.set(); Sound.pluck(ended ? 7 : n, 0.07); if (summary) setTimeout(prepareShare, 1600);
}
function fly(to, back) {
  const from = st.z, target = back ? 0 : STOPS[to].at, span = Math.abs(target - from), ms = span <= 1.3 ? 1400 : back ? Math.max(2200, span * 480) : 2300;
  Sound.whoosh(); Ink.leave(); document.body.classList.add("moving");
  if (reduced) { busy = 1; cv.style.opacity = 0; setTimeout(() => { st.z = target; n = to; ended = !!back; st.final = back ? 1 : 0; document.body.classList.remove("moving"); cv.style.opacity = 1; busy = 0; say(); }, 260); return; }
  move = { from, target, to, back, ms, t0: performance.now() };
}
function close() {
  if (last2 || summary) return;
  Ink.leave(); document.body.classList.add("moving"); Sound.whoosh(); last2 = performance.now();
}
function next() { if (ended && !busy) return close(); if (!ready || move || busy || ended) return; n < STOPS.length - 1 ? fly(n + 1) : fly(0, true); }
function prev() { if (!ready || move || busy || ended || !n) return; fly(n - 1); }
function again() { ended = summary = false; last2 = null; st.final = 0; st.z = 0; n = 0; say(); }
function tick(time) {
  const dt = Math.min(60, time - last); last = time;
  if (move) {
    const k = clamp((time - move.t0) / move.ms); st.z = move.from + (move.target - move.from) * cruise(k, Math.abs(move.target - move.from) > 1.3 ? 0.25 : 0.5);
    if (k === 1) { const m = move; move = null; n = m.to; ended = !!m.back; document.body.classList.remove("moving"); say(); }
  } else if (!reduced && !ended && zoom.layers[STOPS[n].at].k) st.z = STOPS[n].at + (Math.log(1.07) / -Math.log(zoom.layers[STOPS[n].at].k)) * (1 - Math.exp(-(time - at) / 4000)); // never quite still
  if (ended) st.final = Math.min(1, st.final + dt / 500);
  if (last2 && !summary) {
    const k = reduced ? 1 : clamp((time - last2) / 1500); st.z = cruise(k, 0.5) * 0.999;
    if (k === 1) { summary = true; document.body.classList.remove("moving"); say(); }
  } else if (ended && !summary && !reduced && time - at > 2900) close();
  if (!ended && sheet.open) at += dt;
  st.lit = reduced || ended || move?.back || st.z > 3.1 ? 99 : !move && STOPS[n].at === 3 ? (time - at) / 55 : 0;
  // Nobody to point at until we know who it is: the dot shows up once the person is found.
  st.you = gate ? 0 : reduced ? 1 : Math.min(1, (st.you ?? 0) + dt / 700);
  st.still = reduced; st.back = !!move?.back || ended; zoom.draw(st, time);
  const count = move || ended ? null : document.getElementById("count"), COUNT = STOPS[n].count;
  // The dots of one figure walk over to the next, a dozen steps a second.
  if (count) { const k = clamp((time - at - 500) / 1500), v = reduced ? COUNT : Math.round(COUNT * (1 - (1 - Math.ceil(k * 16) / 16) ** 2)); if (count.textContent !== num(v)) { count.textContent = num(v); Ink.again(count); Sound.pluck(v % 10, 0.03); } }
  Ink.draw(time, dt);
  const hold = STOPS[n].hold; [...nav.children].forEach((x, i) => { x.firstChild.style.width = ended || move?.back || i < n || (move && i === n && move.to > n) ? "100%" : i > n ? "0" : reduced ? "100%" : clamp((time - at) / hold) * 100 + "%"; });
  if (!gate && !reduced && !move && !ended && !busy && time - at > hold) next();
  requestAnimationFrame(tick);
}
addEventListener("click", (e) => {
  if (e.target === sheet) return sheet.close();
  if (e.target.closest("dialog, a")) return;
  const b = e.target.closest("button");
  if (gate) { if (b?.dataset.go) return enter(b.dataset.go); if (b?.id !== "sound") return; }
  if (!b) return ended ? close() : e.clientX < innerWidth * 0.25 ? prev() : next();
  if (b.id === "sound") { Sound.on ? Sound.stop() : Sound.start(); b.classList.toggle("on", Sound.on); b.setAttribute("aria-pressed", String(Sound.on)); return; }
  if ("again" in b.dataset) return again();
  if ("share" in b.dataset) return openShare();
});
addEventListener("submit", (e) => { e.preventDefault(); if (e.target.id === "mail") { who = e.target.querySelector("input").value.trim().toLowerCase(); if (HOST) ask("email", who); enter("code"); } else if (e.target.id === "otp") { if (HOST) ask("code", e.target.querySelector("input").value); enter("look"); } });
addEventListener("input", (e) => { const f = e.target; if (f.id !== "otpIn") return; f.value = f.value.replace(/\D/g, "").slice(0, 6); if (f.value.length === 6) f.form.requestSubmit(); });
addEventListener("keydown", (e) => { if (gate || document.getElementById("share").open) return; if (e.key === "ArrowRight" || (e.key === " " && !e.target.closest?.("button, a"))) { e.preventDefault(); next(); } if (e.key === "ArrowLeft") prev(); });
const resize = () => { const d = Math.min(devicePixelRatio || 1, 2); zoom.size(innerWidth, innerHeight, d); Ink.size(Math.max(d, 1.5)); };
const assets = Promise.all([...Object.values(IMG).flat().map((i) => i.decode().catch(() => {})), document.fonts.load('600 80px "Plus Jakarta Sans"'), document.fonts.load('800 80px "Plus Jakarta Sans"'), document.fonts.load('600 16px "DM Sans"'), document.fonts.load('500 16px "DM Sans"')]);
assets.then(() => { resize(); addEventListener("resize", resize); ready = true; last = performance.now(); say(); requestAnimationFrame(tick); if (HOST || window.parent !== window) window.parent.postMessage({ recap: "ready", gate }, location.origin); });

/* ---------- the piece to share: the same camera, rendered frame by frame on this device ---------- */
const Share = (() => {
  const FPS = 30, W = 405, H = 720;
  // [seconds, z at the start, z at the end, words]
  const PLAN = ONE
    ? [[1.8, 0, 0, { title: "Mi recorrido con Ai Labs" }], [1.3, 0, 1], [2, 1, 1, { title: DATA.first[0], sub: `Mi primer evento: ${DATA.first[1]}`, credit: "Foto de archivo de la comunidad" }], [1.3, 1, 2], [2, 2, 2, { title: "Ya soy parte de la comunidad", credit: "Foto de archivo de la comunidad" }], [1.6, 2, 0], [2.8, 0, 0, null]]
    : [[1.8, 0, 0, { title: "Mi recorrido con Ai Labs" }], [2.6, 0, 3], [2, 3, 3, { title: `Fui a ${DATA.attended} eventos`, credit: "Fotos de archivo de la comunidad" }], [2.8, 3, 7], [2, 7, 7, { title: "personas pasaron por las mismas salas que yo" }], [1.2, 7, 8], [2.1, 8, 8, { num: String(DATA.close), title: "veces coincidí con una misma persona", credit: "Foto de archivo de la comunidad" }], [3.4, 8, 0], [2.8, 0, 0, null]];
  const total = PLAN.reduce((a, p) => a + p[0], 0);
  function studio(width) {
    const cv = document.createElement("canvas"), z = new Zoom(cv); z.size(W, H, width / W); const logo = white(IMG.lockup, 642, 162), type = [];
    const wrap = (c, text, max) => { const go = (lim) => { const o = [""]; for (const w of text.split(" ")) { const t = (o.at(-1) + " " + w).trim(); if (c.measureText(t).width > lim && o.at(-1)) o.push(w); else o[o.length - 1] = t; } return o; }; const n = go(max).length; let lim = max; while (n > 1 && lim > max * 0.4 && go(lim - 4).length === n) lim -= 4; return go(lim); };
    return { cv, frame(t) {
      let k = 0, t0 = 0; while (k < PLAN.length - 1 && t >= t0 + PLAN[k][0]) t0 += PLAN[k++][0];
      const [len, a, b, words] = PLAN[k], u = (t - t0) / len, end = words === null, i = Math.round(a);
      const c = z.draw({ public: true, back: b < a || end, z: a === b ? a : a + (b - a) * cruise(u, 0.3), lit: i === 3 && a === b ? (t - t0) * 24 : a < 3 && b >= a ? 0 : 99, final: end ? clamp((t - t0) / 0.5) : 0 }, t * 1000);
      const show = a === b ? smooth(t - t0, 0, 0.3) * (end ? 1 : 1 - smooth(t - t0, len - 0.22, len)) : 0;
      if (show && z.layers[i].photo) { const g = c.createLinearGradient(0, H * 0.4, 0, H); g.addColorStop(0, "rgba(15,13,23,0)"); g.addColorStop(0.5, `rgba(15,13,23,${0.86 * show})`); g.addColorStop(1, `rgba(15,13,23,${0.94 * show})`); c.fillStyle = g; c.fillRect(0, H * 0.4, W, H * 0.6); }
      { const g = c.createLinearGradient(0, 0, 0, 130); g.addColorStop(0, "rgba(15,13,23,.72)"); g.addColorStop(1, "rgba(15,13,23,0)"); if (i !== 7 || a !== b) { c.fillStyle = g; c.fillRect(0, 0, W, 130); } }
      c.shadowColor = "rgba(15,13,23,.5)"; c.shadowBlur = 12; c.drawImage(logo, 24, 46, 103, 26); c.shadowBlur = 0; c.shadowColor = "transparent";
      const say = end ? { title: ONE ? "Mi primer evento con Ai Labs" : `${DATA.name}, ${DATA.attended} eventos y ${DATA.met} personas`, sub: "ailabs.sv/community" } : words;
      if (show && say) {
        const size = 43, lh = size * 1.08;
        if (!type[k]) {
          const face = (c) => { c.font = `800 ${size}px "Plus Jakarta Sans"`; c.textAlign = "left"; c.textBaseline = "alphabetic"; };
          face(lg); const ls = wrap(lg, say.title, W - 52), top = i === 3 && !ONE ? 600 : H * 0.8 - (ls.length - 1) * lh - (say.sub ? 26 : 0), p = pitchOf(size), big = 150, bp = pitchOf(big);
          type[k] = { foot: top + (ls.length - 1) * lh, sets: [[p, SNOW, inkPoints((c) => { face(c); ls.forEach((x, j) => c.fillText(x, 24, top + j * lh)); c.letterSpacing = "0px"; }, 18, top - size, W - 20, ls.length * lh + size * 0.4, p)]] };
          if (say.num) type[k].sets.push([bp, "#c9c1ff", inkPoints((c) => { c.font = `800 ${big}px "Plus Jakarta Sans"`; c.textBaseline = "alphabetic"; c.fillText(say.num, 18, top - size - 10); }, 12, top - size - big, W - 20, big, bp)]);
        }
        const out = end ? 1 : 1 - smooth(t - t0, len - 0.22, len); c.globalAlpha = out;
        for (const [p, color, pts] of type[k].sets) {
          c.globalAlpha = out;
          const path = new Path2D(); pts.forEach(([x, y, ink], j) => { const f = clamp((t - t0 - hash(j, 3) * 0.26 - (x / W) * 0.2) / 0.7); if (!f) return; const e = 1 - (1 - f) ** 4, a = hash(j, 1) * 6.283, far = (40 + hash(j, 2) * 150) * (1 - e), r = p * DOT * ink * (0.45 + 0.55 * e); path.moveTo(x + Math.cos(a) * far + r, y + Math.sin(a) * far); path.arc(x + Math.cos(a) * far, y + Math.sin(a) * far, r, 0, 6.283); });
          c.fillStyle = color; c.fill(path);
        }
        c.globalAlpha = show; c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillStyle = SNOW; let y = type[k].foot;
        if (say.sub) { c.font = '500 18px "DM Sans"'; c.fillText(say.sub, 24, (y += 32)); } if (say.credit) { c.font = '500 13px "DM Sans"'; c.fillStyle = "rgba(245,244,248,.82)"; c.fillText(say.credit, 24, y + 25); }
        c.globalAlpha = 1;
      }
      return cv;
    } };
  }
  async function image() { await assets; const s = studio(1080); for (let t = total - 2.7; t < total; t += 1 / FPS) s.frame(t); const b = await new Promise((ok) => s.cv.toBlob(ok, "image/png")); if (!b) throw new Error("image"); return new File([b], "mi-recorrido-ai-labs.png", { type: "image/png" }); }
  async function pickConfig() {
    if (!("VideoEncoder" in window)) return null;
    for (const [width, height, codec] of [[1080, 1920, "avc1.640028"], [1080, 1920, "avc1.4d0028"], [720, 1280, "avc1.42001f"]]) {
      const config = { codec, width, height, bitrate: width === 1080 ? 7e6 : 4e6, framerate: FPS, avc: { format: "avc" } };
      try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch { /* try the next one */ }
    }
    return null;
  }

  // Resolves to null when this browser cannot write H.264.
  async function video(onProgress) {
    const config = await pickConfig(); if (!config) return null;
    await assets; const s = studio(config.width), target = new Mp4Muxer.ArrayBufferTarget();
    const muxer = new Mp4Muxer.Muxer({ target, video: { codec: "avc", width: config.width, height: config.height, frameRate: FPS }, fastStart: "in-memory" });
    let failed = null; const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failed = e; } }); enc.configure(config);
    const frames = Math.round(total * FPS); let slice = performance.now();
    for (let i = 0; i < frames; i++) {
      const f = new VideoFrame(s.frame(i / FPS), { timestamp: (i * 1e6) / FPS, duration: 1e6 / FPS }); enc.encode(f, { keyFrame: i % (FPS * 2) === 0 }); f.close();
      if (performance.now() - slice > 9 || enc.encodeQueueSize > 4) { onProgress((i + 1) / frames); do await new Promise((ok) => setTimeout(ok, 4)); while (enc.encodeQueueSize > 4 && !failed); slice = performance.now(); }
      if (failed) throw failed;
    }
    await enc.flush(); if (failed) throw failed; enc.close(); muxer.finalize(); onProgress(1);
    return new File([target.buffer], "mi-recorrido-ai-labs.mp4", { type: "video/mp4" });
  }
  return { image, video, studio, total };
})();

/* ---------- the sheet ---------- */
const sheet = document.getElementById("share"), shareEl = (id) => document.getElementById(id);
const made = { started: false, video: null, image: null, done: false, progress: 0 };
const urls = new Map(), urlOf = (f) => urls.get(f) ?? (urls.set(f, URL.createObjectURL(f)), urls.get(f));

function paintSheet() {
  if (!sheet.open) return;
  const file = made.video ?? (made.done ? made.image : null), v = shareEl("shareVideo"), im = shareEl("shareImage");
  shareEl("shareWait").hidden = made.done; shareEl("shareBar").value = made.progress;
  shareEl("sharePct").textContent = `Preparando tu video, ${Math.round(made.progress * 100)}%`;
  v.hidden = !made.video; im.hidden = !!made.video || !made.image;
  if (made.video && !v.src) { v.src = urlOf(made.video); if (reduced) v.controls = true; else v.play().catch(() => { v.controls = true; }); }
  if (made.image && !im.src) im.src = urlOf(made.image);
  shareEl("shareNote").textContent = !made.done ? "" : made.video ? "" : made.image ? "Este navegador no puede crear el video, así que te dejamos la imagen." : "No pudimos crear tu video ni tu imagen. Probá con otro navegador.";
  const canShare = !!file && !!navigator.canShare?.({ files: [file] });
  shareEl("shareSend").hidden = !canShare;
  const get = shareEl("shareGet"); get.hidden = !file; get.className = canShare ? "btn quiet" : "btn";
  if (file) { get.href = urlOf(file); get.download = file.name; get.textContent = made.video ? "Descargar video" : "Descargar imagen"; }
  const pic = shareEl("sharePic"); pic.hidden = !made.video || !made.image;
  if (made.image) { pic.href = urlOf(made.image); pic.download = made.image.name; }
}
async function prepareShare() {
  if (made.started) return; made.started = true;
  try { made.image = await Share.image(); } catch (e) { console.warn("share image", e); }
  paintSheet();
  try { made.video = await Share.video((p) => { made.progress = p; paintSheet(); }); } catch (e) { console.warn("share video", e); }
  made.done = true; paintSheet();
}
function openShare() { prepareShare(); sheet.showModal(); paintSheet(); if (made.video && !reduced) shareEl("shareVideo").play().catch(() => {}); }
sheet.addEventListener("close", () => shareEl("shareVideo").pause());
shareEl("shareClose").addEventListener("click", () => sheet.close());
shareEl("shareSend").addEventListener("click", async () => {
  const file = made.video ?? made.image;
  try { await navigator.share({ files: [file], title: "Mi recorrido con Ai Labs", text: "Mi recorrido con Ai Labs. Sumate: https://www.ailabs.sv/community" }); }
  catch (e) { if (e.name !== "AbortError") shareEl("shareNote").textContent = "No se pudo abrir el menú de compartir. Descargalo y subilo desde tu galería."; }
});
