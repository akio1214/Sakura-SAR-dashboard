// Sakura-SAR ダッシュボード（試作） メインスクリプト

// ---- 地図初期化 ----
const map = L.map('map').setView([31.588, 130.657], 12);

const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 18
}).addTo(map);

// 代表ピン（実測座標、2026-08-09確認済み）
const pinDefs = [
  { name: '桜島港フェリーターミナル（避難港の例）', lat: 31.5964541, lng: 130.5628203, layer: 'port' },
  { name: '黒神埋没鳥居（文化財の例）', lat: 31.5845576, lng: 130.7062570, layer: 'heritage' }
];

const portMarkers = L.layerGroup();
const heritageMarkers = L.layerGroup();

pinDefs.forEach(p => {
  const marker = L.marker([p.lat, p.lng]).bindPopup(`<strong>${p.name}</strong>`);
  (p.layer === 'port' ? portMarkers : heritageMarkers).addLayer(marker);
});
portMarkers.addTo(map);
heritageMarkers.addTo(map);

let insarOverlay = null;

// ---- レイヤー切替 ----
document.getElementById('layerPort').addEventListener('change', (e) => {
  e.target.checked ? map.addLayer(portMarkers) : map.removeLayer(portMarkers);
});
document.getElementById('layerHeritage').addEventListener('change', (e) => {
  e.target.checked ? map.addLayer(heritageMarkers) : map.removeLayer(heritageMarkers);
});
document.getElementById('layerInsar').addEventListener('change', (e) => {
  if (!insarOverlay) return;
  e.target.checked ? map.addLayer(insarOverlay) : map.removeLayer(insarOverlay);
});

// ---- ホワイト／ダーク切替 ----
const lightBtn = document.getElementById('lightModeBtn');
const darkBtn = document.getElementById('darkModeBtn');
const applyMode = (dark) => {
  document.body.classList.toggle('dark', dark);
  lightBtn.classList.toggle('selected', !dark);
  darkBtn.classList.toggle('selected', dark);
  localStorage.setItem('sakuraSarDark', dark);
};
applyMode(localStorage.getItem('sakuraSarDark') === 'true');
lightBtn.addEventListener('click', () => applyMode(false));
darkBtn.addEventListener('click', () => applyMode(true));

// ---- 共有ボタン ----
const shareBtn = document.getElementById('shareBtn');
const shareStatus = document.getElementById('shareStatus');
shareBtn.addEventListener('click', async () => {
  const url = 'https://akio1214.github.io/Sakura-SAR-dashboard/';
  try {
    await navigator.clipboard.writeText(url);
    shareStatus.textContent = 'ページのリンクをコピーしました。';
  } catch (err) {
    shareStatus.textContent = url; // クリップボードAPIが使えない環境向けのフォールバック表示
  }
  setTimeout(() => { shareStatus.textContent = ''; }, 4000);
});

// ---- 解析結果データ ----
const dateSelector = document.getElementById('dateSelector');
const alertBadge = document.getElementById('alertBadge');
const confidenceBadge = document.getElementById('confidenceBadge');
const statsList = document.getElementById('statsList');
const trendChart = document.getElementById('trendChart');
const resultSummary = document.getElementById('resultSummary');
const mapCaption = document.getElementById('mapCaption');
const imageTypeSwitch = document.getElementById('imageTypeSwitch');
const legendBar = document.getElementById('legendBar');
const legendLabelLow = document.getElementById('legendLabelLow');
const legendLabelHigh = document.getElementById('legendLabelHigh');

const coherenceLabel = { high: '信頼度: 高', medium: '信頼度: 中', low: '信頼度: 低' };
const statIcon = { up: '↑', down: '↓', expand: '↘' };

// 2026-11-24: だいち2号（ISCE2）の画像に合わせた色の見本。変動量は全組共通の ±10cm（赤＝衛星に近づく、青＝遠ざかる）
const legendPresets = {
  displacement: { style: 'diverging', low: '沈む −10cm', high: '盛り上がる +10cm' },
  phase: { style: 'cyclic', low: '縞1周', high: '＝約11.9cm' },
  coherence: { style: 'grayscale', low: 'コヒーレンス 低', high: 'コヒーレンス 高' }
};

let currentRangeCm = 10;   // 2026-11-24: 変動量の色の幅は組ごと（ふつう±10cm、大きく動いた組は±20cm）
function setLegend(kind) {
  const preset = legendPresets[kind] || legendPresets.displacement;
  let low = preset.low, high = preset.high;
  if (kind === 'displacement' && currentRangeCm) { low = `沈む −${currentRangeCm}cm`; high = `盛り上がる +${currentRangeCm}cm`; }
  legendLabelLow.textContent = low;
  legendLabelHigh.textContent = high;
  ['grayscale', 'diverging', 'cyclic'].forEach(c => legendBar.classList.toggle(c, preset.style === c));
}

function setOverlayImage(url) {
  if (insarOverlay) {
    insarOverlay.setUrl(url);
  }
}

function renderStats(stats) {
  statsList.innerHTML = '';
  (stats || []).forEach(s => {
    const row = document.createElement('div');
    row.className = 'stat-row';
    row.innerHTML = `
      <span class="stat-icon">${statIcon[s.icon] || '・'}</span>
      <div>
        <div class="stat-value">${s.value}</div>
        <div class="stat-desc">${s.desc}</div>
      </div>`;
    statsList.appendChild(row);
  });
}

// 2026-11-24: 変動トレンドを作り直し。
//   選んだ組と「同じ向き（同じパス）で、期間がちょうど続いている組」を足し合わせて、最初の日からの積み上げを折れ線にする。
//   値は火口から半径2.5kmの中の真ん中の値（中央値）。誤差の目安は足すほど大きくなる（2乗の和の平方根）。
//   下に、気象庁の月ごとの噴火回数（棒）と、大きな出来事の日（縦の点線）を重ねる。
let eventData = null;
fetch('data/events.json').then(r => r.json()).then(d => { eventData = d; }).catch(() => { eventData = null; });

function chainFor(entry, doneEntries) {
  const same = doneEntries.filter(e => e.track && e.track === entry.track).sort((a, b) => a.date.localeCompare(b.date));
  let i = same.indexOf(entry);
  if (i < 0) return [entry];
  let s = i, t = i;
  while (s > 0 && same[s - 1].dateTo === same[s].date) s--;
  while (t < same.length - 1 && same[t].dateTo === same[t + 1].date) t++;
  return same.slice(s, t + 1);
}

function renderTrend(entry, doneEntries) {
  if (!entry || entry.trendCm == null) { trendChart.innerHTML = ''; return; }
  const chain = chainFor(entry, doneEntries);
  // 点：最初の日を0にして、期間ごとの変化を足していく
  const pts = [{ d: new Date(chain[0].date), v: 0, e: 0, low: false }];
  let v = 0, e2 = 0;
  chain.forEach(c => { v += c.trendCm; e2 += (c.trendErrCm || 0) ** 2; pts.push({ d: new Date(c.dateTo), v, e: Math.sqrt(e2), low: c.coherenceLevel === 'low', sel: c === entry }); });
  const t0 = new Date(pts[0].d.getTime() - 20 * 864e5), t1 = new Date(pts[pts.length - 1].d.getTime() + 20 * 864e5);
  const ymax = Math.max(3, ...pts.map(p => Math.abs(p.v) + p.e)) * 1.15;
  const W = 320, H = 190, L = 40, R = 8, T = 10, B = 58, BAR = 26;
  const X = d => L + (d - t0) / (t1 - t0) * (W - L - R);
  const Y = y => T + (ymax - y) / (2 * ymax) * (H - T - B);
  const fmt = d => `${d.getFullYear()}/${d.getMonth() + 1}`;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="火口のまわりの動きの積み上げと噴火回数">`;
  // 軸と目盛り（縦：cm、横：年月）
  const step = ymax > 12 ? 5 : ymax > 6 ? 2 : 1;
  for (let y = -Math.floor(ymax / step) * step; y <= ymax; y += step) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}" stroke="var(--border, #ccc)" stroke-width="${y === 0 ? 1 : 0.4}"/>`;
    svg += `<text x="${L - 4}" y="${Y(y) + 3}" font-size="8" text-anchor="end" fill="currentColor">${y > 0 ? '+' : ''}${y}</text>`;
  }
  svg += `<text x="4" y="${T + 4}" font-size="8" fill="currentColor">cm</text>`;
  const months = [];
  for (let m = new Date(t0.getFullYear(), t0.getMonth() + 1, 1); m <= t1; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) months.push(m);
  const every = Math.ceil(months.length / 6);
  months.forEach((m, k) => {
    if (k % every) return;
    svg += `<line x1="${X(m)}" x2="${X(m)}" y1="${H - B}" y2="${H - B + 3}" stroke="currentColor" stroke-width="0.5"/>`;
    svg += `<text x="${X(m)}" y="${H - B + 11}" font-size="8" text-anchor="middle" fill="currentColor">${fmt(m)}</text>`;
  });
  // 噴火回数（月ごとの棒、下の帯）
  const by = H - B + 16, er = (eventData && eventData.monthlyEruptions) || {};
  const ms = months.map(m => [m, er[`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`]]).filter(x => x[1] != null);
  const emax = Math.max(1, ...ms.map(x => x[1]));
  ms.forEach(([m, n]) => {
    const x0 = X(m), x1 = X(new Date(m.getFullYear(), m.getMonth() + 1, 1)), h = n / emax * BAR;
    svg += `<rect x="${x0 + 0.5}" y="${by + BAR - h}" width="${Math.max(1, x1 - x0 - 1)}" height="${h}" fill="#e07b39" opacity="0.7"><title>${fmt(m)} 噴火 ${n}回</title></rect>`;
  });
  svg += `<text x="${L - 4}" y="${by + BAR}" font-size="7" text-anchor="end" fill="currentColor">噴火</text>`;
  svg += `<text x="${L - 4}" y="${by + 8}" font-size="7" text-anchor="end" fill="currentColor">${emax}回</text>`;
  // 大きな出来事（縦の点線）
  ((eventData && eventData.events) || []).forEach(ev => {
    const d = new Date(ev.date);
    if (d < t0 || d > t1) return;
    svg += `<line x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${by + BAR}" stroke="#c0392b" stroke-dasharray="3,2" stroke-width="1"><title>${ev.date} ${ev.label}</title></line>`;
    svg += `<text x="${X(d) + 2}" y="${T + 8}" font-size="7" fill="#c0392b">${ev.date.slice(5).replace('-', '/')}</text>`;
  });
  // 誤差の帯と折れ線
  const band = pts.map(p => `${X(p.d)},${Y(p.v + p.e)}`).concat(pts.slice().reverse().map(p => `${X(p.d)},${Y(p.v - p.e)}`)).join(' ');
  svg += `<polygon points="${band}" fill="var(--accent)" opacity="0.15"/>`;
  for (let k = 1; k < pts.length; k++) {
    svg += `<line x1="${X(pts[k - 1].d)}" y1="${Y(pts[k - 1].v)}" x2="${X(pts[k].d)}" y2="${Y(pts[k].v)}" stroke="var(--accent)" stroke-width="2" ${pts[k].low ? 'stroke-dasharray="4,3"' : ''}/>`;
  }
  pts.forEach(p => { svg += `<circle cx="${X(p.d)}" cy="${Y(p.v)}" r="${p.sel ? 4 : 2.5}" fill="var(--accent)"><title>${p.d.toISOString().slice(0, 10)}：${p.v >= 0 ? '+' : ''}${p.v.toFixed(1)}cm（誤差 ±${p.e.toFixed(1)}cm）</title></circle>`; });
  svg += '</svg>';
  const dir = (entry.satellite || '').split('・').slice(1).join('・');
  const note = chain.length > 1
    ? `${dir}の観測で、続いている${chain.length}期間を足し合わせた、火口のまわりの動き（最初の日を0）。帯は誤差の目安で、足すほど広がります。`
    : `この期間の、火口のまわりの動き（最初の日を0）。同じ向きで続く期間がないため、1本の線です。`;
  trendChart.innerHTML = svg + `<p class="trend-note">${note}${chain.some(c => c.coherenceLevel === 'low') ? '点線は測れた範囲が狭い期間です。' : ''}オレンジの棒は気象庁の月ごとの噴火回数、赤い点線は大きな出来事の日です（同じ時期に起きたことは分かりますが、原因と結果の関係までは分かりません）。</p>`;
}

function renderImageTypeSwitch(entry) {
  imageTypeSwitch.innerHTML = '';
  if (!entry || !entry.imageUrl) return;

  const variants = [
    { key: 'displacement', label: '変動量（アンラップ）', url: entry.imageUrl }
  ];
  if (entry.wrappedImageUrl) variants.push({ key: 'phase', label: '干渉縞（ラップ）', url: entry.wrappedImageUrl });
  if (entry.coherenceImageUrl) variants.push({ key: 'coherence', label: 'コヒーレンス', url: entry.coherenceImageUrl });

  if (variants.length < 2) return; // 切替の必要がない場合はボタンを出さない

  variants.forEach((v, i) => {
    const btn = document.createElement('button');
    btn.className = 'image-type-btn' + (i === 0 ? ' selected' : '');
    btn.textContent = v.label;
    btn.addEventListener('click', () => {
      imageTypeSwitch.querySelectorAll('.image-type-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      setOverlayImage(v.url);
      setLegend(v.key);
    });
    imageTypeSwitch.appendChild(btn);
  });

  setLegend('displacement');
}

function showResult(entry, allDone) {
  mapCaption.textContent = entry.pairLabel + '（' + (entry.satellite || 'だいち2号（ALOS-2）') + '／プロトタイプ）';

  if (insarOverlay) { map.removeLayer(insarOverlay); insarOverlay = null; }
  currentRangeCm = (entry && entry.colorRangeCm) || 10;
  imageTypeSwitch.innerHTML = '';
  setLegend('displacement');

  if (!entry || entry.status === 'pending') {
    alertBadge.textContent = '準備中';
    alertBadge.className = 'badge badge-neutral';
    confidenceBadge.textContent = '-';
    confidenceBadge.className = 'badge badge-neutral';
    statsList.innerHTML = '';
    resultSummary.textContent = 'この期間のデータはまだ解析中です。準備が整い次第、公開します。';
    trendChart.innerHTML = '';
    return;
  }

  alertBadge.textContent = entry.alertLevel === 'notice' ? '注意' : '正常';
  alertBadge.className = 'badge ' + (entry.alertLevel === 'notice' ? 'warning' : 'good');
  // 2026-11-24: ％は「島（陸）のうち測れた画素の割合」（measuredRatio）。高70%以上／中40〜70%／低40%未満
  const pct = entry.measuredRatio != null ? entry.measuredRatio : entry.coherenceValue;
  confidenceBadge.textContent = (coherenceLabel[entry.coherenceLevel] || '-') + (pct != null ? `（${Math.round(pct * 100)}%）` : '');
  confidenceBadge.title = entry.measuredRatio != null ? `島の${Math.round(entry.measuredRatio * 100)}%で地面の動きを測れました` : '';
  confidenceBadge.className = 'badge ' + (entry.coherenceLevel === 'high' ? 'good' : entry.coherenceLevel === 'low' ? 'warning' : '');

  renderStats(entry.stats);
  resultSummary.textContent = entry.summary;
  renderTrend(entry, allDone);
  if (entry.gsiCheck) resultSummary.textContent = entry.summary + '（' + entry.gsiCheck + '）';

  if (entry.imageUrl && entry.imageBounds && document.getElementById('layerInsar').checked) {
    insarOverlay = L.imageOverlay(entry.imageUrl, entry.imageBounds, { opacity: 0.85 }).addTo(map);
  } else if (entry.imageUrl && entry.imageBounds) {
    insarOverlay = L.imageOverlay(entry.imageUrl, entry.imageBounds, { opacity: 0.85 });
  }

  renderImageTypeSwitch(entry);
}

fetch('data/analyses.json')
  .then(res => res.json())
  .then(data => {
    const doneEntries = data.filter(e => e.status === 'done');
    data.forEach((entry, i) => {
      const chip = document.createElement('button');
      chip.className = 'date-chip' + (entry.status === 'pending' ? ' pending' : '');
      chip.textContent = entry.date + (entry.status === 'pending' ? '（準備中）' : '');
      chip.addEventListener('click', () => {
        document.querySelectorAll('.date-chip').forEach(c => c.classList.remove('selected'));
        chip.classList.add('selected');
        showResult(entry, doneEntries);
      });
      dateSelector.appendChild(chip);
      if (i === 0) {
        chip.classList.add('selected');
        showResult(entry, doneEntries);
      }
    });
  })
  .catch(err => {
    resultSummary.textContent = 'データの読み込みに失敗しました。ローカルサーバー経由で開いていますか？（docs/公開手順ガイド.md参照）';
    console.error(err);
  });

// ---- 2026-11-29: 降灰の可能性レイヤー（コヒーレンス低下・試作） ----
// 「可能性：中／高」の場所だけを塗った透明な画像（コヒーレンスの数値は含まない）。日付の選択とは独立して表示する。
let ashOverlay = null;
const ashPoints = L.layerGroup();
const ashBlock = document.getElementById('ashBlock');
const ashToggle = document.getElementById('layerAsh');
const escapeHtml = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

fetch('data/ash.json').then(r => r.json()).then(ash => {
  ashOverlay = L.imageOverlay(ash.imageUrl, ash.imageBounds, { opacity: 1 });
  (ash.points || []).forEach(p => {
    const icon = L.divIcon({ className: 'ash-point', html: '△', iconSize: [18, 18] });
    L.marker([p.lat, p.lng], { icon })
      .bindPopup(`<strong>${escapeHtml(p.name)}</strong><br>降灰量 ${escapeHtml(p.amount)}<br>採取 ${escapeHtml(p.sampled)}`)
      .addTo(ashPoints);
  });
  document.getElementById('ashPeriod').textContent = `${ash.event}／${ash.period}`;
  document.getElementById('ashLegend').innerHTML = (ash.legend || [])
    .map(l => `<span class="ash-swatch ${l.level}"></span><span>${escapeHtml(l.label)}</span>`).join('<br>');
  document.getElementById('ashCan').innerHTML = (ash.canSay || []).map(t => `<li>${escapeHtml(t)}</li>`).join('');
  document.getElementById('ashCannot').innerHTML = (ash.cannotSay || []).map(t => `<li>${escapeHtml(t)}</li>`).join('');
  document.getElementById('ashFuture').textContent = ash.future || '';
  document.getElementById('ashSource').textContent = ash.pointsSource || '';
}).catch(() => { ashToggle.disabled = true; ashToggle.parentElement.title = '降灰のデータを読み込めませんでした'; });

ashToggle.addEventListener('change', (e) => {
  if (!ashOverlay) return;
  const on = e.target.checked;
  if (on) { ashOverlay.addTo(map); ashPoints.addTo(map); ashOverlay.bringToFront(); }
  else { map.removeLayer(ashOverlay); map.removeLayer(ashPoints); }
  ashBlock.hidden = !on;
});

// ---- 2026-11-29: スマホなど指で操作する画面では「1本指＝ページのスクロール、2本指＝地図の操作」にする ----
// 1本指で地図をなぞってもページが下に流れる。地図は2本指で動かす・つまんで拡大（Googleマップの埋め込みと同じ動き）。
// マウスで操作するPCには影響しない。
if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
  map.dragging.disable();   // 1本指のドラッグを地図で使わない → ブラウザのスクロールになる（2本指の移動・拡大は残る）
  const hint = document.createElement('div');
  hint.className = 'map-gesture-hint';
  hint.textContent = '地図は2本指で動かせます';
  map.getContainer().appendChild(hint);
  let hintTimer = null;
  map.getContainer().addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      hint.classList.add('show');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => hint.classList.remove('show'), 1200);
    } else {
      hint.classList.remove('show');
    }
  }, { passive: true });
}
