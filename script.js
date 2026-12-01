// Sakura-SAR ダッシュボード（試作） メインスクリプト

// ---- 地図初期化 ----
const map = L.map('map').setView([31.588, 130.657], 12);

const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 18
}).addTo(map);

// 代表ピン（実測座標、2026-08-09確認済み）
const pinDefs = [
  { name: '桜島港 野尻地区（避難港）', lat: 31.5610258, lng: 130.6180215, layer: 'port' },   // 位置はOpenStreetMapの「桜島港(野尻地区)」。要現地確認
  { name: '黒神埋没鳥居（文化財の例）', lat: 31.5845576, lng: 130.7062570, layer: 'heritage' }
];

const portMarkers = L.layerGroup();
const heritageMarkers = L.layerGroup();

// ピンの見た目：避難港＝紺に錨、文化財＝朱色に鳥居（2026-11-30）
const pinIcon = (color, symbol) => L.divIcon({
  className: 'map-pin',
  html: `<svg width="30" height="40" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 39C15 39 28 24 28 14A13 13 0 0 0 2 14C2 24 15 39 15 39Z" fill="${color}" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="9" fill="#fff" opacity="0.95"/><text x="15" y="18.5" text-anchor="middle" font-size="12">${symbol}</text></svg>`,
  iconSize: [30, 40], iconAnchor: [15, 39], popupAnchor: [0, -34]
});
const PIN_ICONS = { port: pinIcon('#1f4e8c', '⚓'), heritage: pinIcon('#c2452d', '⛩') };
pinDefs.forEach(p => {
  const marker = L.marker([p.lat, p.lng], { icon: PIN_ICONS[p.layer] }).bindPopup(`<strong>${p.name}</strong>`);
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

// 2026-11-24: だいち2号（ISCE2）の画像に合わせた色の見本。2026-12-01: 変動量は ±5cm（大きく動いた組は ±10cm）で濃く塗り直した（赤・橙＝衛星に近づく、青＝遠ざかる）
const legendPresets = {
  displacement: { style: 'diverging', low: '沈む −5cm以上', high: '盛り上がる +5cm以上' },
  phase: { style: 'cyclic', low: '縞1周', high: '＝約11.9cm' },
  coherence: { style: 'grayscale', low: 'コヒーレンス 低', high: 'コヒーレンス 高' }
};

let currentRangeCm = 5;   // 変動量の色の幅は組ごと（2026-12-01から、ふつう±5cm、大きく動いた組は±10cm）
function setLegend(kind) {
  const preset = legendPresets[kind] || legendPresets.displacement;
  let low = preset.low, high = preset.high;
  if (kind === 'displacement' && currentRangeCm) { low = `沈む −${currentRangeCm}cm以上`; high = `盛り上がる +${currentRangeCm}cm以上`; }
  const legendRow = legendBar.parentElement;
  if (legendRow) legendRow.style.visibility = kind === 'none' ? 'hidden' : '';
  legendLabelLow.textContent = low;
  legendLabelHigh.textContent = high;
  ['grayscale', 'diverging', 'cyclic'].forEach(c => legendBar.classList.toggle(c, preset.style === c));
}

function setOverlayImage(url) {
  if (insarOverlay) {
    insarOverlay.setUrl(url);
  }
}

// 2026-11-30: 変動サマリー。盛り上がり・沈み込みは「同じ期間の中の、別々の場所」の値。
//   誤差の目安の1.5倍より小さい値は「動いたとは言えない」として、数字を出さずにそう書く。
const statNum = (txt) => { const m = String(txt).replace('−', '-').match(/([+-]?\d+(?:\.\d+)?)\s*cm/); return m ? Math.abs(parseFloat(m[1])) : null; };
function summarizeStats(entry) {
  const stats = entry.stats || [];
  const err = statNum((stats.find(x => x.icon === 'expand') || {}).value) || entry.trendErrCm || 0;
  const up = stats.find(x => x.icon === 'up'), down = stats.find(x => x.icon === 'down');
  return { err, up: up ? statNum(up.value) : null, down: down ? statNum(down.value) : null,
    upSig: up && statNum(up.value) != null ? statNum(up.value) > err * 1.5 : false,
    downSig: down && statNum(down.value) != null ? statNum(down.value) > err * 1.5 : false };
}
function renderStats(stats, entry) {
  statsList.innerHTML = '';
  const sm = entry ? summarizeStats(entry) : null;
  if (entry) {
    const lead = document.createElement('p');
    lead.className = 'stat-lead';
    lead.textContent = `${entry.date.replace(/-/g, '/')} と ${(entry.dateTo || '').replace(/-/g, '/')} の2回の観測を比べた結果です。盛り上がりと沈み込みは、この期間の中の「別々の場所」の値です。`;
    statsList.appendChild(lead);
  }
  (stats || []).forEach(s => {
    let value = s.value, desc = s.desc;
    if (sm && s.icon === 'up' && !sm.upSig) { value = '盛り上がり：目立った盛り上がりなし'; desc = sm.up != null ? `いちばん大きい所でも +${sm.up.toFixed(1)}cm で、誤差の目安（±${sm.err.toFixed(1)}cm）と同じくらいなので、動いたとは言えません。` : `誤差の目安（±${sm.err.toFixed(1)}cm）を超える盛り上がりは見られません。`; }
    if (sm && s.icon === 'down' && !sm.downSig) { value = '沈み込み：目立った沈み込みなし'; desc = sm.down != null ? `いちばん大きい所でも −${sm.down.toFixed(1)}cm で、誤差の目安（±${sm.err.toFixed(1)}cm）と同じくらいなので、動いたとは言えません。` : `誤差の目安（±${sm.err.toFixed(1)}cm）を超える沈み込みは見られません。`; }
    const row = document.createElement('div');
    row.className = 'stat-row' + ((sm && ((s.icon === 'up' && !sm.upSig) || (s.icon === 'down' && !sm.downSig))) ? ' stat-dim' : '');
    row.innerHTML = `
      <span class="stat-icon">${statIcon[s.icon] || '・'}</span>
      <div>
        <div class="stat-value">${value}</div>
        <div class="stat-desc">${desc}</div>
      </div>`;
    statsList.appendChild(row);
  });
}

// 2026-11-24: 変動トレンドを作り直し。
//   選んだ組と「同じ向き（同じパス）で、期間がちょうど続いている組」を足し合わせて、最初の日からの積み上げを折れ線にする。
//   値は火口から半径2.5kmの中の真ん中の値（中央値）。誤差の目安は足すほど大きくなる（2乗の和の平方根）。
//   下に、気象庁の月ごとの噴火回数（棒）と、大きな出来事の日（縦の点線）を重ねる。
let eventData = null;
fetch('data/events.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { eventData = d; }).catch(() => { eventData = null; });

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
  // 2026-11-30: 選んだ解析の期間だけを描く（始まりの日を0、終わりの日に「いちばん大きく動いた所」の値）。
  //   期間を網かけと縦の点線で示し、まわりに噴火回数と出来事を重ねる。
  if (!entry || !entry.dateTo) { trendChart.innerHTML = ''; return; }
  const sm = summarizeStats(entry);
  // 終わりの値：誤差より大きい方（両方大きければ絶対値の大きい方）。どちらも誤差の範囲なら中央値
  let v, what;
  if (sm.upSig && (!sm.downSig || sm.up >= sm.down)) { v = sm.up; what = 'いちばん盛り上がった所'; }
  else if (sm.downSig) { v = -sm.down; what = 'いちばん沈んだ所'; }
  else { v = entry.trendCm || 0; what = '火口まわりの真ん中の値（動いたとは言えない大きさ）'; }
  const e = sm.err || entry.trendErrCm || 0;
  const d0 = new Date(entry.date), d1 = new Date(entry.dateTo);
  const span = d1 - d0, padT = Math.max(15 * 864e5, span * 0.25);
  const t0 = new Date(d0.getTime() - padT), t1 = new Date(d1.getTime() + padT);
  const ymax = Math.max(3, Math.abs(v) + e) * 1.2;
  const W = 320, H = 190, L = 40, R = 8, T = 14, B = 58, BAR = 26;
  const X = d => L + (d - t0) / (t1 - t0) * (W - L - R);
  const Y = y => T + (ymax - y) / (2 * ymax) * (H - T - B);
  const fmt = d => `${d.getFullYear()}/${d.getMonth() + 1}`;
  const fmtD = d => `${d.getMonth() + 1}/${d.getDate()}`;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="選んだ解析期間の動き">`;
  // 解析期間（網かけ＋両端の点線）
  svg += `<rect x="${X(d0)}" y="${T}" width="${X(d1) - X(d0)}" height="${H - B - T}" fill="var(--accent)" opacity="0.08"/>`;
  [d0, d1].forEach(d => { svg += `<line x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${H - B}" stroke="var(--accent)" stroke-dasharray="4,3" stroke-width="1.2"/>`; });
  svg += `<text x="${(X(d0) + X(d1)) / 2}" y="${T - 4}" font-size="8" text-anchor="middle" fill="currentColor">解析期間 ${fmtD(d0)}〜${fmtD(d1)}</text>`;
  // 軸と目盛り
  const step = ymax > 12 ? 5 : ymax > 6 ? 2 : 1;
  for (let y = -Math.floor(ymax / step) * step; y <= ymax; y += step) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}" stroke="var(--border, #ccc)" stroke-width="${y === 0 ? 1 : 0.4}"/>`;
    svg += `<text x="${L - 4}" y="${Y(y) + 3}" font-size="8" text-anchor="end" fill="currentColor">${y > 0 ? '+' : ''}${y}</text>`;
  }
  svg += `<text x="4" y="${T + 4}" font-size="8" fill="currentColor">cm</text>`;
  const months = [];
  for (let m = new Date(t0.getFullYear(), t0.getMonth() + 1, 1); m <= t1; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) months.push(m);
  const every = Math.max(1, Math.ceil(months.length / 6));
  months.forEach((m, k) => {
    if (k % every) return;
    svg += `<line x1="${X(m)}" x2="${X(m)}" y1="${H - B}" y2="${H - B + 3}" stroke="currentColor" stroke-width="0.5"/>`;
    svg += `<text x="${X(m)}" y="${H - B + 11}" font-size="8" text-anchor="middle" fill="currentColor">${fmt(m)}</text>`;
  });
  // 噴火回数（月ごとの棒）
  const by = H - B + 16, er = (eventData && eventData.monthlyEruptions) || {};
  const mstart = new Date(t0.getFullYear(), t0.getMonth(), 1);
  const mlist = []; for (let m = mstart; m <= t1; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) mlist.push(m);
  const ms = mlist.map(m => [m, er[`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`]]).filter(x => x[1] != null);
  const emax = Math.max(1, ...ms.map(x => x[1]));
  ms.forEach(([m, n]) => {
    const x0 = Math.max(L, X(m)), x1 = Math.min(W - R, X(new Date(m.getFullYear(), m.getMonth() + 1, 1))), h = n / emax * BAR;
    if (x1 > x0) {
      svg += `<rect x="${x0 + 0.5}" y="${by + BAR - h}" width="${Math.max(1, x1 - x0 - 1)}" height="${h}" fill="#e07b39" opacity="0.75"><title>${m.getFullYear()}年${m.getMonth() + 1}月：噴火 ${n}回（気象庁）</title></rect>`;
      // 棒ごとに「何月に何回」を書く（幅が足りるときだけ）
      if (x1 - x0 > 22) svg += `<text x="${(x0 + x1) / 2}" y="${Math.max(by + 7, by + BAR - h - 2)}" font-size="7" text-anchor="middle" fill="#b8581f">${m.getMonth() + 1}月 ${n}回</text>`;
    }
  });
  svg += `<text x="${L - 4}" y="${by + BAR}" font-size="7" text-anchor="end" fill="#b8581f">噴火</text>`;
  svg += `<text x="${L - 4}" y="${by + BAR + 8}" font-size="7" text-anchor="end" fill="#b8581f">（月ごと）</text>`;
  // 大きな出来事（赤い点線）
  ((eventData && eventData.events) || []).forEach(ev => {
    const d = new Date(ev.date);
    if (d < t0 || d > t1) return;
    svg += `<line x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${by + BAR}" stroke="#c0392b" stroke-dasharray="2,2" stroke-width="1"><title>${ev.date} ${ev.label}</title></line>`;
    svg += `<text x="${X(d) + 2}" y="${T + 18}" font-size="7" fill="#c0392b">${ev.date.slice(5).replace('-', '/')}</text>`;
  });
  // 2点（始まり＝0、終わり＝いちばん大きく動いた所）と誤差の幅
  svg += `<line x1="${X(d1)}" x2="${X(d1)}" y1="${Y(v + e)}" y2="${Y(v - e)}" stroke="var(--accent)" stroke-width="3" opacity="0.35"/>`;
  svg += `<line x1="${X(d0)}" y1="${Y(0)}" x2="${X(d1)}" y2="${Y(v)}" stroke="var(--accent)" stroke-width="2"/>`;
  svg += `<circle cx="${X(d0)}" cy="${Y(0)}" r="3.5" fill="var(--accent)"><title>${entry.date}：0cm（基準）</title></circle>`;
  svg += `<circle cx="${X(d1)}" cy="${Y(v)}" r="4" fill="var(--accent)"><title>${entry.dateTo}：${v >= 0 ? '+' : ''}${v.toFixed(1)}cm（誤差 ±${e.toFixed(1)}cm）</title></circle>`;
  svg += `<text x="${X(d1) + 5}" y="${Y(v) + (v >= 0 ? -4 : 10)}" font-size="8.5" fill="currentColor">${v >= 0 ? '+' : ''}${v.toFixed(1)}cm</text>`;
  svg += '</svg>';
  trendChart.innerHTML = svg + `<p class="trend-note">選んだ解析期間（網かけ）の、${what}の動きです。始まりの日を0とし、縦の太い線は誤差の目安（±${e.toFixed(1)}cm）です。</p>
    <p class="trend-note"><span class="tn-orange">■ オレンジの棒：その月に桜島で起きた噴火の回数</span>（気象庁が数えた「爆発」と一定規模以上の噴火。月ごとに数え直すので、例えば棒の上の「6月 103回」は6月の1か月間の回数です）</p>
    <p class="trend-note"><span class="tn-red">┊ 赤い点線：大きな出来事の日</span>（噴火警戒レベルの引き上げ・引き下げ、大きな噴火など。マウスを乗せると内容が出ます）</p>
    <p class="trend-note">同じ時期に起きたことは分かりますが、原因と結果の関係までは分かりません。</p>`;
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

  // 2026-12-01: 解析画像を消して地図だけを見るボタン（他のレイヤーはそのまま）
  const off = document.createElement('button');
  off.className = 'image-type-btn image-off-btn';
  off.textContent = '画像を隠す';
  off.title = '変動量・干渉縞の画像を消して、下の地図を見ます（ほかのレイヤーはそのまま）';
  off.addEventListener('click', () => {
    imageTypeSwitch.querySelectorAll('.image-type-btn').forEach(b => b.classList.remove('selected'));
    off.classList.add('selected');
    setOverlayImage('data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==');
    setLegend('none');
  });
  imageTypeSwitch.appendChild(off);

  setLegend('displacement');
}

function showResult(entry, allDone) {
  mapCaption.textContent = entry.pairLabel + '（' + (entry.satellite || 'だいち2号（ALOS-2）') + '／プロトタイプ）';

  if (insarOverlay) { map.removeLayer(insarOverlay); insarOverlay = null; }
  currentRangeCm = (entry && entry.colorRangeCm) || 5;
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

  renderImageTypeSwitch(entry);   // 先に出しておく（下の描画で何かあってもボタンは消えないように）
  try { renderStats(entry.stats, entry); } catch (err) { console.error(err); }
  resultSummary.textContent = entry.summary;
  try { renderTrend(entry, allDone); } catch (err) { console.error(err); trendChart.innerHTML = ''; }
  if (entry.gsiCheck) resultSummary.textContent = entry.summary + '（' + entry.gsiCheck + '）';

  if (entry.imageUrl && entry.imageBounds && document.getElementById('layerInsar').checked) {
    insarOverlay = L.imageOverlay(entry.imageUrl, entry.imageBounds, { opacity: 0.85 }).addTo(map);
  } else if (entry.imageUrl && entry.imageBounds) {
    insarOverlay = L.imageOverlay(entry.imageUrl, entry.imageBounds, { opacity: 0.85 });
  }
}

fetch('data/analyses.json', { cache: 'no-cache' })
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

fetch('data/ash.json', { cache: 'no-cache' }).then(r => r.json()).then(ash => {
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
  if (ashToggle.checked) ashToggle.dispatchEvent(new Event('change'));   // 最初から表示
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

// ---- 2026-11-30: ロケット発射場のピン（内之浦・種子島） ----
// 座標は射点付近（Wikipedia掲載の座標。施設の代表点）。地図を引いて、桜島との位置関係が分かるようにする。
const spaceDefs = [
  { name: 'JAXA 内之浦宇宙空間観測所（肝付町）', lat: 31.2510, lng: 131.0820,
    text: 'イプシロンロケットの発射場。1970年に日本初の人工衛星「おおすみ」を打ち上げた。2018年1月18日、ASNARO-2（Xバンドのレーダー衛星）もここから打ち上げられた。', lesson: 'L11' },
  { name: 'JAXA 種子島宇宙センター（南種子町）', lat: 30.4022, lng: 130.9750,
    text: 'H-IIA・H3ロケットの発射場（吉信射点）。2014年5月24日にだいち2号（ALOS-2）、2024年7月1日にだいち4号（ALOS-4）をここから打ち上げた。', lesson: 'L11' }
];
const spaceMarkers = L.layerGroup();
spaceDefs.forEach(p => {
  const icon = L.divIcon({ className: 'space-pin', html: '🚀', iconSize: [26, 26] });
  L.marker([p.lat, p.lng], { icon })
    .bindPopup(`<strong>${escapeHtml(p.name)}</strong><br>${escapeHtml(p.text)}<br><a href="#learn/${p.lesson}">まなぶで詳しく見る →</a>`)
    .addTo(spaceMarkers);
});
document.getElementById('layerSpace').addEventListener('change', (e) => {
  if (e.target.checked) {
    spaceMarkers.addTo(map);
    if (e.isTrusted) map.flyToBounds(L.latLngBounds([[31.62, 130.60], ...spaceDefs.map(p => [p.lat, p.lng])]).pad(0.15), { duration: 1.2 });
  } else {
    map.removeLayer(spaceMarkers);
    if (e.isTrusted) map.flyTo([31.588, 130.657], 12, { duration: 1.0 });
  }
});

// ---- 2026-11-30: 活断層（地震本部の長期評価にもとづく J-SHIS の断層モデル）を線で表示 ----
// 位置はあらかじめ data/faults.json に保存してある（外部の地図サーバーに頼らない）。
const faultNote = document.getElementById('faultNote');
let faultLayer = null;
fetch('data/faults.json', { cache: 'no-cache' }).then(r => r.json()).then(gj => {
  faultLayer = L.geoJSON(gj, {
    style: { color: '#b3261e', weight: 3, opacity: 0.9, dashArray: '8 5' },
    onEachFeature: (f, layer) => layer.bindPopup(`<strong>${escapeHtml(f.properties.name)}</strong><br>地震調査研究推進本部の長期評価にもとづく断層（おおよその位置）`)
  });
  if (document.getElementById('layerFault').checked) document.getElementById('layerFault').dispatchEvent(new Event('change'));   // 最初から表示
}).catch(() => { document.getElementById('layerFault').disabled = true; });
// 国土地理院の1:25,000活断層図（地表の位置を詳しく調べた図）。鹿児島県では出水断層帯の周辺だけ整備されている。
const gsiFaultMap = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/afm/{z}/{x}/{y}.png', {
  opacity: 0.9, minZoom: 11, maxNativeZoom: 16, maxZoom: 18,
  attribution: '活断層図：<a href="https://www.gsi.go.jp/bousaichiri/active_fault.html" target="_blank" rel="noopener">国土地理院</a>'
});
document.getElementById('layerFault').addEventListener('change', (e) => {
  if (!faultLayer) return;
  faultNote.hidden = !e.target.checked;
  if (e.target.checked) {
    gsiFaultMap.addTo(map);
    faultLayer.addTo(map);
    if (e.isTrusted) map.flyToBounds(L.latLngBounds([[31.2, 130.2], [31.75, 130.85]]), { duration: 1.0 });
  } else {
    map.removeLayer(faultLayer);
    map.removeLayer(gsiFaultMap);
    if (e.isTrusted) map.flyTo([31.588, 130.657], 12, { duration: 0.8 });
  }
});

// 最初からチェックが入っている発射場のピンを表示（地図は動かさない）
if (document.getElementById('layerSpace').checked) document.getElementById('layerSpace').dispatchEvent(new Event('change'));
