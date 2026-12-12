// Sakura-SAR 「桜島の鼓動」シミュレーション（2026-11-30 追加）
// 時間のスライダーを動かすと、観測データに合わせて桜島が膨らんだり縮んだりする様子を地図と断面図で見せる。
// ・数値は data/pulse.json（観測値）。GEONET（電子基準点）の基線の伸び縮み、またはSakura-SARの解析結果。
// ・地図の輪の形は「地下の1点が膨らむ」簡易モデル（茂木モデル）の形を借りたイメージで、実際の分布ではない。
// ・予測ではない。過去の観測を再現するもの。
(() => {
  const toggle = document.getElementById('layerPulse');
  const block = document.getElementById('pulseBlock');
  if (!toggle || !block || typeof map === 'undefined') return;

  const SRC = { lat: 31.5806, lng: 130.6594 };   // 南岳の火口付近（変形の中心と仮定）
  const DEPTH_KM = 3;                            // 簡易モデルの深さ（形を決めるだけ。実測ではない）
  const RINGS = [0.5, 1, 1.5, 2, 3, 4, 5.5];     // 輪の半径 km
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const group = L.layerGroup();
  // 地図上の見せ方（試作の比較用）：?pulse=a（基線）／?pulse=b（波紋）／指定なし＝これまでの輪と点
  const STYLE = (new URLSearchParams(location.search).get('pulse') || 'mix').toLowerCase();   // mix＝基線（案A）＋輪と点
  const oldGroup = L.layerGroup();
  const circles = RINGS.slice().reverse().map(r => L.circle([SRC.lat, SRC.lng], { radius: r * 1000, stroke: false, fillOpacity: 0, interactive: false }).addTo(oldGroup));
  const heart = L.marker([SRC.lat, SRC.lng], { icon: L.divIcon({ className: 'pulse-heart', html: '<span><i></i></span>', iconSize: [28, 28] }), interactive: false }).addTo(oldGroup);
  if (STYLE === 'old' || STYLE === 'mix') oldGroup.addTo(group);

  // 案A：電子基準点2点と、その間の基線を描く（実際に測っている場所と量）
  const STA = { a: { name: '電子基準点「桜島」', lat: 31.62410, lng: 130.65189 }, b: { name: '電子基準点「鹿児島２」', lat: 31.59184, lng: 130.70855 } };
  const baseLine = L.polyline([[STA.a.lat, STA.a.lng], [STA.b.lat, STA.b.lng]], { color: '#888', weight: 4, opacity: 0.9, interactive: false });
  const staMarkers = [STA.a, STA.b].map(st => L.circleMarker([st.lat, st.lng], { radius: 6, color: '#fff', weight: 2, fillColor: '#333', fillOpacity: 1 })
    .bindTooltip(st.name, { permanent: true, direction: st === STA.a ? 'left' : 'right', className: 'sta-label' }));
  const bearing = Math.atan2((STA.b.lng - STA.a.lng) * Math.cos(31.6 * Math.PI / 180), STA.b.lat - STA.a.lat) * 180 / Math.PI;   // 北から時計回り
  // 矢印は基準点の内側（線の上）に置く。膨らむ＝矢印の先が基準点を指す、縮む＝基準点から内側へ向く
  const arrowIcon = (inwardDeg, col, grow) => L.divIcon({ className: 'sta-arrow', iconSize: [0, 0],
    html: `<span style="transform:translate(-50%,-50%) rotate(${inwardDeg - 90}deg) translateX(17px)${grow ? ' rotate(180deg)' : ''};color:${col}">➜</span>` });
  const arrA = L.marker([STA.a.lat, STA.a.lng], { interactive: false, icon: arrowIcon(0, '#888', true) });
  const arrB = L.marker([STA.b.lat, STA.b.lng], { interactive: false, icon: arrowIcon(0, '#888', true) });
  if (STYLE === 'a' || STYLE === 'mix') { baseLine.addTo(group); staMarkers.forEach(m => m.addTo(group)); arrA.addTo(group); arrB.addTo(group); }

  // 案B：膨らんでいる時期だけ、南岳から1色の波紋がゆっくり広がる
  const ripple = L.marker([SRC.lat, SRC.lng], { interactive: false, icon: L.divIcon({ className: 'pulse-ripple', html: '<i></i><i></i><i></i>', iconSize: [0, 0] }) });
  if (STYLE === 'b') ripple.addTo(group);

  // 2026-12-12: 再生中にスマホのスクロールが引っかからないよう、変わったときだけ地図を書き換える
  //（以前は毎コマ、矢印の作り直し・吹き出しの付け直しをしていて重かった）
  baseLine.bindTooltip('', { sticky: true });
  let lastLineKey = '', lastArrKey = '', lastTip = '';
  function updateMapStyle(k, r) {
    if (STYLE === 'a' || STYLE === 'mix') {
      const grow = k > 0.25, shrink = k < -0.25;
      const col = grow ? '#e07b20' : shrink ? '#1f4e8c' : '#888';
      const w = Math.round((3 + 5 * Math.abs(k)) * 2) / 2;
      const lineKey = col + w;
      if (lineKey !== lastLineKey) { baseLine.setStyle({ color: col, weight: w }); lastLineKey = lineKey; }
      // 伸びる＝両端が外向き、縮む＝内向き。変化が小さいときは矢印を消す
      const show = grow || shrink;
      const arrKey = grow ? 'g' : shrink ? 's' : 'n';
      if (arrKey !== lastArrKey) {
        arrA.setIcon(arrowIcon(bearing, col, grow)); arrB.setIcon(arrowIcon(bearing + 180, col, grow));
        [arrA, arrB].forEach(m => { const el = m.getElement(); if (el) el.style.opacity = show ? 1 : 0; });
        lastArrKey = arrKey;
      }
      const tip = r == null ? 'データなし' : `この30日の基線の伸び：${r > 0 ? '+' : ''}${r.toFixed(1)} cm`;
      if (tip !== lastTip) { baseLine.setTooltipContent(tip); lastTip = tip; }
    }
    if (STYLE === 'b') {
      const el = ripple.getElement(); if (!el) return;
      const on = k > 0.25;
      el.classList.toggle('on', on);
      el.style.setProperty('--dur', `${(4.5 - 2.5 * Math.min(1, k)).toFixed(2)}s`);
      el.style.setProperty('--size', `${Math.round(90 + 110 * Math.min(1, Math.max(0, k)))}px`);
    }
  }

  const slider = document.getElementById('pulseSlider');
  const playBtn = document.getElementById('pulsePlay');
  const nextBtn = document.getElementById('pulseNext');
  const dateEl = document.getElementById('pulseDate');
  const valEl = document.getElementById('pulseValue');
  let titleLabel = '', sinceLabel = '';
  const chartEl = document.getElementById('pulseChart');
  const crossEl = document.getElementById('pulseCross');
  const noteEl = document.getElementById('pulseNote');

  let data = null, pts = [], t0 = 0, t1 = 0, vmax = 1, timer = null, events = [], quakes = [];
  const evEl = document.getElementById('pulseEvent');
  const DAY = 864e5;
  const shape = (rKm) => Math.pow(1 + (rKm / DEPTH_KM) ** 2, -1.5);   // 茂木モデルの隆起の形（中心=1）

  function valueAt(t) {
    if (!pts.length) return null;
    if (t <= pts[0].t) return pts[0].v;
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i].t) {
        const a = pts[i - 1], b = pts[i];
        if (b.t - a.t > (data.maxGapDays || 60) * DAY) return null;   // 観測のすき間が大きい所は「データなし」
        return a.v + (b.v - a.v) * (t - a.t) / (b.t - a.t);
      }
    }
    return pts[pts.length - 1].v;
  }

  // 鼓動の強さ＝「この30日でどれだけ伸び縮みしたか」（長い期間の値そのものではなく、動いている勢いを見せる）
  const RATE_DAYS = 30;
  let rmax = 0.3;
  const rateAt = (t) => {
    const a = valueAt(t), b = valueAt(t - RATE_DAYS * DAY);
    return (a == null || b == null) ? null : a - b;
  };

  // 2026-12-12: 文字や図は「前と変わったときだけ」書き換える（再生中の処理を軽くして、スマホのスクロールを止めない）
  const setText = (el, s) => { if (el && el._last !== s) { el.textContent = s; el._last = s; } };
  const setHTML = (el, s) => { if (el && el._last !== s) { el.innerHTML = s; el._last = s; } };
  let lastMapK = null;   // 地図の輪・中心の点を最後に描いたときの強さ（細かく刻んで、変わったときだけ描き直す）
  function drawMapK(k, hasData) {
    const q = hasData ? Math.round(k * 20) / 20 : null;   // 0.05刻み
    if (q === lastMapK) return;
    lastMapK = q;
    const he = heart.getElement();
    if (q == null) {
      circles.forEach(c => c.setStyle({ fillOpacity: 0 }));
      if (he) he.style.setProperty('--s', '1');
      return;
    }
    const color = q >= 0 ? '#e07b20' : '#1f4e8c';
    circles.forEach((c, i) => {
      const rr = RINGS[RINGS.length - 1 - i];
      c.setStyle({ fillColor: color, fillOpacity: 0.02 + 0.16 * Math.abs(q) * shape(rr) });
    });
    if (he) {
      he.classList.toggle('deflate', q < 0);
      he.style.setProperty('--s', (1 + 1.6 * Math.abs(q)).toFixed(2));
      he.style.setProperty('--beat', `${(1.6 - 0.9 * Math.abs(q)).toFixed(2)}s`);
    }
  }

  function draw(t) {
    const v = valueAt(t);
    const d = new Date(t);
    const p2 = (n) => String(n).padStart(2, '0');   // 月・日は常に2桁（再生中に文字がずれないように）
    setText(dateEl, `${d.getFullYear()}年${p2(d.getMonth() + 1)}月${p2(d.getDate())}日`);
    if (v == null) {
      setText(valEl, 'この時期は観測データがありません');
      drawMapK(0, false);
      drawCross(0);
      drawCursor(t);
      return;
    }
    const r = rateAt(t);
    const k = r == null ? 0 : Math.max(-1, Math.min(1, r / rmax));   // −1〜+1
    drawMapK(k, true);
    const sg = (x) => (x > 0 ? '+' : '') + x.toFixed(1);
    const state = k > 0.25 ? '膨らんでいる' : k < -0.25 ? '縮んでいる' : 'ほぼ変化なし';
    // 1行目：日付＋項目名／2行目：基準からの伸び／3行目：この30日の変化
    setHTML(valEl, `<span class="pv-line">${sinceLabel}：${sg(v)} ${data.unit}</span>`
      + (r == null ? '' : `<span class="pv-line">この${RATE_DAYS}日：${sg(r)} ${data.unit}（${state}）</span>`));
    updateMapStyle(k, r);
    drawCross(k);
    drawCursor(t);
    showNearEvent(t);
  }

  // スライダーの位置の前後20日にある出来事を表示する
  let evList = null;   // 出来事の日付は最初に1回だけ数値にしておく
  function showNearEvent(t) {
    if (!evEl) return;
    if (!evList) evList = [...events.map(e => ({ ...e, kind: 'v' })), ...quakes.map(e => ({ ...e, kind: 'q' }))]
      .map(e => ({ ...e, t: new Date(e.date).getTime() }));
    let best = null;
    for (const e of evList) { const dt = Math.abs(e.t - t); if (dt <= 20 * DAY && (!best || dt < best.dt)) best = { e, dt }; }
    setHTML(evEl, best ? `<span class="pulse-ev ${best.e.kind === 'q' ? 'q' : 'v'}">${esc(best.e.date)}　${esc(best.e.label)}</span>` : '');
  }

  // 桜島の姿：鹿児島市の城山展望台から東を向いて見た稜線（data/cross_section.json、国土地理院の標高から計算）
  // 横＝方位（左が北、右が南）、縦＝見上げる角度。膨らみは見えるように大きく強調する。
  let xsec = null;
  // 2026-12-12: 断面図は最初に1回だけ組み立て、再生中は「色の線」と「マグマだまり」だけを動かす
  let crossParts = null, lastCrossK = null;
  function drawCross(k) {
    if (!xsec) { setHTML(crossEl, ''); return; }
    const q = Math.round(k * 50) / 50;   // 0.02刻み（見た目で区別できない細かい変化では描き直さない）
    if (!crossParts || !crossEl.contains(crossParts.moved)) { buildCross(q); lastCrossK = q; return; }
    if (q === lastCrossK) return;
    lastCrossK = q;
    const { isl, X, Y, bumpDeg, moved, magma } = crossParts;
    const col = q >= 0 ? '#e07b20' : '#1f4e8c';
    moved.setAttribute('points', isl.map(([az, g]) => `${X(az).toFixed(1)},${Y(g + bumpDeg(az, q)).toFixed(1)}`).join(' '));
    moved.setAttribute('stroke', col);
    magma.setAttribute('rx', 10 + 8 * Math.abs(q));
    magma.setAttribute('ry', 4 + 3 * Math.abs(q));
    magma.setAttribute('fill', col);
  }
  function buildCross(k) {
    const W = 360, H = 150, base = 118, L = 4, R = 4;
    const A = xsec.angles, n = A.length, az0 = xsec.azStart, st = xsec.azStep, az1 = az0 + st * (n - 1);
    const X = (az) => L + (az - az0) / (az1 - az0) * (W - L - R);
    const pxPerDeg = (W - L - R) / (az1 - az0);
    const Y = (deg) => base - deg * pxPerDeg * (xsec.vExag || 1);
    const kmPerDeg = (xsec.craterKm || 10) * Math.PI / 180;
    const bumpDeg = (az, kk = k) => 0.9 * kk * shape(Math.abs(az - xsec.craterAz) * kmPerDeg);   // 膨らみ（見た目用に大きく強調）
    const pts = A.map((g, i) => [az0 + st * i, g, xsec.distKm[i]]);
    const far = pts.map(([az, g]) => `${X(az).toFixed(1)},${Y(g).toFixed(1)}`).join(' ');
    const isl = pts.filter(p => p[2] != null && p[2] <= xsec.islandMaxKm);
    const ground = isl.map(([az, g]) => `${X(az).toFixed(1)},${Y(g).toFixed(1)}`).join(' ');
    const moved = isl.map(([az, g]) => `${X(az).toFixed(1)},${Y(g + bumpDeg(az)).toFixed(1)}`).join(' ');
    const col = k >= 0 ? '#e07b20' : '#1f4e8c';
    const islPoly = isl.length ? `<polygon points="${X(isl[0][0])},${base} ${ground} ${X(isl[isl.length - 1][0])},${base}" fill="#4f6b5a" opacity="0.55"/>` : '';
    const labels = (xsec.labels || []).map(l => l.peak
      ? `<text x="${X(l.az) + (l.anchor === 'start' ? 3 : l.anchor === 'end' ? -3 : 0)}" y="${Y(xsec.angles[Math.round((l.az - az0) / st)] || 5.7) - 10}" font-size="8.5" text-anchor="${l.anchor || 'middle'}" fill="currentColor">${esc(l.text)}</text>`
      : `<text x="${X(l.az)}" y="${base + 13}" font-size="8" text-anchor="middle" fill="currentColor">${esc(l.text)}</text>`).join('');
    crossEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(xsec.title)}">
      <rect x="0" y="${base}" width="${W}" height="${H - base}" fill="#5b8fb9" opacity="0.25"/>
      <polygon points="${X(az0)},${base} ${far} ${X(az1)},${base}" fill="#8aa0b0" opacity="0.35"/>
      ${islPoly}
      <polyline points="${ground}" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="3,2" opacity="0.8"/>
      <polyline class="xs-moved" points="${moved}" fill="none" stroke="${col}" stroke-width="2"/>
      <ellipse class="xs-magma" cx="${X(xsec.craterAz)}" cy="${base + 22}" rx="${10 + 8 * Math.abs(k)}" ry="${4 + 3 * Math.abs(k)}" fill="${col}" opacity="0.45"><title>地下のマグマだまり（位置と大きさはイメージ）</title></ellipse>
      <text x="${X(xsec.craterAz)}" y="${H - 3}" font-size="7.5" text-anchor="middle" fill="currentColor">マグマだまり（イメージ）</text>
      ${labels}
    </svg>
    <p class="pulse-label" style="margin-top:2px">点線＝ふだんの稜線、色の線＝膨らみ（数千倍に強調）。奥のうすい山は大隅半島など。地形：${esc(xsec.source)}</p>`;
    crossEl._last = null;
    crossParts = { isl, X, Y, bumpDeg, moved: crossEl.querySelector('.xs-moved'), magma: crossEl.querySelector('.xs-magma') };
  }

  // 時系列グラフ（観測値）＋今の位置
  let chartBase = '';
  function buildChart() {
    const W = 320, H = 110, L = 34, R = 6, T = 8, B = 20;
    const X = (t) => L + (t - t0) / (t1 - t0) * (W - L - R);
    const vlo = Math.min(0, ...pts.map(p => p.v)), vhi = Math.max(0, ...pts.map(p => p.v));
    const pad = (vhi - vlo) * 0.1 || 0.5;
    const ymax = vhi + pad, ymin = vlo - pad;
    const Y = (v) => T + (ymax - v) / (ymax - ymin) * (H - T - B);
    let s = `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" stroke-width="0.5" opacity="0.5"/>`;
    s += `<text x="${L - 3}" y="${Y(vhi) + 3}" font-size="8" text-anchor="end" fill="currentColor">${vhi > 0 ? '+' : ''}${vhi.toFixed(1)}</text>`;
    if (vlo < -0.05 * (vhi || 1)) s += `<text x="${L - 3}" y="${Y(vlo) + 3}" font-size="8" text-anchor="end" fill="currentColor">${vlo.toFixed(1)}</text>`;
    s += `<text x="${L - 3}" y="${Y(0) + 3}" font-size="8" text-anchor="end" fill="currentColor">0</text><text x="2" y="${T + 3}" font-size="8" fill="currentColor">${esc(data.unit)}</text>`;
    for (let y = new Date(t0).getFullYear() + 1; y <= new Date(t1).getFullYear(); y++) {
      const t = new Date(y, 0, 1).getTime();
      const span = (t1 - t0) / DAY;
      if ((span > 6000 && y % 5) || (span > 1500 && span <= 6000 && y % 2)) continue;
      s += `<text x="${X(t)}" y="${H - 6}" font-size="8" text-anchor="middle" fill="currentColor">${y}</text>`;
    }
    const vline = (ev, col) => {
      const t = new Date(ev.date).getTime();
      if (t < t0 || t > t1) return '';
      return `<line x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H - B}" stroke="${col}" stroke-dasharray="3,2" stroke-width="0.8"><title>${esc(ev.date)} ${esc(ev.label)}</title></line>`;
    };
    quakes.forEach(ev => { s += vline(ev, '#2b6cd9'); });
    events.forEach(ev => { s += vline(ev, '#c0392b'); });
    let path = '', pen = false;
    for (let i = 0; i < pts.length; i++) {
      const gap = i > 0 && pts[i].t - pts[i - 1].t > (data.maxGapDays || 60) * DAY;
      path += `${pen && !gap ? 'L' : 'M'}${X(pts[i].t).toFixed(1)},${Y(pts[i].v).toFixed(1)} `;
      pen = true;
    }
    s += `<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="1.6"/>`;
    if (pts.length < 30) pts.forEach(p => { s += `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="2.5" fill="var(--accent)"/>`; });
    chartBase = { s, X, W, H, T, B };
    cursorEl = null;
  }
  // 2026-12-12: グラフ本体（約3,600点の線）は1回だけ描き、再生中は縦線（今の位置）だけを動かす
  let cursorEl = null, lastCursorX = '';
  function drawCursor(t) {
    if (!chartBase) return;
    const { s, X, W, H, T, B } = chartBase;
    const x = X(t).toFixed(1);
    if (!cursorEl || !chartEl.contains(cursorEl)) {
      chartEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="観測値の移り変わり">${s}
        <line class="pc-cursor" x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="currentColor" stroke-width="1.5"/></svg>`;
      cursorEl = chartEl.querySelector('.pc-cursor');
      lastCursorX = x;
      return;
    }
    if (x === lastCursorX) return;
    cursorEl.setAttribute('x1', x); cursorEl.setAttribute('x2', x);
    lastCursorX = x;
  }

  function setT(t) { slider.value = String(Math.round((t - t0) / DAY)); draw(t); }
  const current = () => t0 + Number(slider.value) * DAY;

  // 2026-12-12: 再生の仕組みを見直し（スマホで再生中に下へスクロールすると、ガクガクして戻れなかった）
  // ・setInterval（50ミリ秒ごと）→ 画面の描き替えの合図（requestAnimationFrame）に合わせる。速さは今まで通り全体で約45秒
  // ・指でスクロールしている間と、鼓動の枠も地図も画面に見えていない間は、時間だけ進めて描き直さない
  let playDay = 0, lastTs = 0, lastDrawTs = 0;
  let scrollingUntil = 0;
  const markScroll = () => { scrollingUntil = performance.now() + 200; };
  window.addEventListener('scroll', markScroll, { passive: true });
  window.addEventListener('touchmove', markScroll, { passive: true });
  const seen = new Set();
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((ents) => ents.forEach(e => { e.isIntersecting ? seen.add(e.target) : seen.delete(e.target); }));
    io.observe(block); io.observe(map.getContainer());
  }
  const onScreen = () => !('IntersectionObserver' in window) || seen.size > 0;

  function tick(ts) {
    if (!timer) return;
    const maxDay = Number(slider.max);
    if (lastTs) playDay += Math.min(100, ts - lastTs) * daysPerMs;   // タブを離れて戻ったときに一気に飛ばない
    lastTs = ts;
    if (playDay >= maxDay) { slider.value = String(maxDay); draw(t1); play(); return; }
    const day = Math.round(playDay);
    // 30コマ/秒までに抑え、スクロール中・画面外では描かない（スライダーのつまみも描くときだけ動かす）
    if (ts - lastDrawTs >= 33 && ts > scrollingUntil && onScreen()) {
      if (String(day) !== slider.value) slider.value = String(day);
      draw(current()); lastDrawTs = ts;
    }
    timer = requestAnimationFrame(tick);
  }
  let daysPerMs = 0;
  function play() {
    if (timer) { cancelAnimationFrame(timer); timer = null; playBtn.textContent = '▶ 再生'; slider.value = String(Math.round(playDay)); draw(current()); return; }
    if (current() >= t1) setT(t0);
    const stepDays = Math.max(1, Math.round((t1 - t0) / DAY / 900));   // 全体を約45秒で（2026-12-01 ゆっくりに）
    daysPerMs = stepDays / 50;   // これまでの「50ミリ秒ごとにstepDays日」と同じ速さ
    playDay = Number(slider.value); lastTs = 0; lastDrawTs = 0;
    playBtn.textContent = '❚❚ 止める';
    timer = requestAnimationFrame(tick);
  }

  // 2026-12-01: 「次の出来事へ」ボタン。赤（火山）と青（地震）の点線を日付順にたどる。
  // 再生中に押したら飛んだ先から再生を続け、止まっているときは飛んだ先で止まったまま。
  function jumpNext() {
    const idx = [...events, ...quakes]
      .map(e => Math.round((new Date(e.date).getTime() - t0) / DAY))
      .filter(i => i >= 0 && i <= Number(slider.max))
      .sort((a, b) => a - b);
    if (!idx.length) return;
    const now = Number(slider.value);
    const next = idx.find(i => i > now) ?? idx[0];   // 最後の出来事の後は最初に戻る
    slider.value = String(next);
    playDay = next;   // 再生中なら、飛んだ先から続ける
    draw(current());
  }

  function init(d, ev) {
    data = d;
    events = ev || [];
    const m = /^(.*?)（(.*)）$/.exec(d.valueLabel || '');
    titleLabel = m ? m[1] : (d.valueLabel || '');
    sinceLabel = m ? m[2] : '基準から';
    const tEl = document.getElementById('pulseTitle'); if (tEl) tEl.textContent = titleLabel;
    pts = d.series.map(p => ({ t: new Date(p.date).getTime(), v: p.value })).sort((a, b) => a.t - b.t);
    t0 = pts[0].t - 15 * DAY; t1 = pts[pts.length - 1].t + 15 * DAY;
    vmax = Math.max(0.5, ...pts.map(p => Math.abs(p.v)));
    // 30日変化の目安の最大（飛び抜けた値に引っぱられないよう、上位2%の値を使う）
    const rates = pts.map(p => rateAt(p.t)).filter(x => x != null).map(Math.abs).sort((a, b) => a - b);
    if (rates.length) rmax = Math.max(0.2, rates[Math.floor(rates.length * 0.98)] || rates[rates.length - 1]);
    slider.min = '0'; slider.max = String(Math.round((t1 - t0) / DAY)); slider.step = '1';
    noteEl.innerHTML = `${esc(d.note)}<br>出典：${esc(d.source)}`;
    buildChart();
    const startAt = d.startDate ? new Date(d.startDate).getTime() : t0;
    setT(startAt);
  }

  slider.addEventListener('input', () => { playDay = Number(slider.value); draw(current()); });
  playBtn.addEventListener('click', play);
  if (nextBtn) nextBtn.addEventListener('click', jumpNext);

  Promise.all([
    fetch('data/pulse.json', { cache: 'no-cache' }).then(r => r.json()),
    fetch('data/events.json', { cache: 'no-cache' }).then(r => r.json()).then(e => e.events).catch(() => []),
    fetch('data/cross_section.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => null),
    fetch('data/earthquakes.json', { cache: 'no-cache' }).then(r => r.json()).then(e => e.events).catch(() => [])
  ]).then(([d, ev, xs, eq]) => { xsec = xs; quakes = eq || []; init(d, ev); })
    .catch(() => { toggle.disabled = true; toggle.parentElement.title = '鼓動のデータを読み込めませんでした'; });

  const notesEl = document.getElementById('pulseNotes');
  function applyToggle() {
    const on = toggle.checked;
    block.hidden = !on;
    if (notesEl) notesEl.hidden = !on;
    if (on) { group.addTo(map); lastArrKey = ''; lastMapK = null; if (data) draw(current()); }
    else { map.removeLayer(group); if (timer) play(); }
  }
  toggle.addEventListener('change', applyToggle);
  applyToggle();   // 最初からチェックが入っているときに表示する
})();
