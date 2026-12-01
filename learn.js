// Sakura-SAR ダッシュボード 「まなぶ」タブ（2026-11-29 追加）
// 教材の文章は data/learn.json にまとめてある。文章を直すときは learn.json だけ編集すればよい。
(() => {
  const mapView = document.getElementById('mapView');
  const learnView = document.getElementById('learnView');
  const tabMap = document.getElementById('tabMap');
  const tabLearn = document.getElementById('tabLearn');
  let data = null;
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function showView(name) {
    const learn = name === 'learn';
    mapView.hidden = learn;
    learnView.hidden = !learn;
    tabMap.classList.toggle('selected', !learn);
    tabLearn.classList.toggle('selected', learn);
    tabMap.setAttribute('aria-selected', String(!learn));
    tabLearn.setAttribute('aria-selected', String(learn));
    if (!learn && typeof map !== 'undefined') setTimeout(() => map.invalidateSize(), 0);
    window.scrollTo(0, 0);
  }

  // 本文の中の用語（用語集にある言葉）を、タップすると説明が出るボタンにする（各レッスンで最初の1回だけ）
  function linkTerms(text, used) {
    let html = esc(text);
    (data.glossary || []).forEach((g, i) => {
      if (used.has(g.term)) return;
      const t = esc(g.term);
      // 英字の言葉は、ほかの単語の一部（例：Sakura-SAR の SAR）には付けない
      const isWord = /^[A-Za-z]/.test(g.term);
      let k = -1, from = 0;
      while ((k = html.indexOf(t, from)) >= 0) {
        const before = html[k - 1] || '', after = html[k + t.length] || '';
        if (!isWord || (!/[A-Za-z0-9-]/.test(before) && !/[A-Za-z0-9]/.test(after))) break;
        from = k + t.length;
      }
      if (k < 0) return;
      // すでにボタンの中にある場合は飛ばす
      if (html.lastIndexOf('<button', k) > html.lastIndexOf('</button>', k)) return;
      html = html.slice(0, k) + `<button class="term" data-g="${i}">${t}</button>` + html.slice(k + t.length);
      used.add(g.term);
    });
    return html;
  }

  function renderList() {
    const cards = data.lessons.map(l => `
      <button class="lesson-card" data-id="${esc(l.id)}" ${l.status !== 'published' ? 'disabled' : ''}>
        <span class="lesson-meta"><span class="lesson-level lv-${({ 'きほん': 'basic', 'やってみよう': 'try', 'はってん': 'adv' })[l.level] || 'basic'}">${esc(l.level)}</span>${esc(l.id)}・約${esc(l.minutes)}分${l.status !== 'published' ? '（準備中）' : ''}</span>
        <span class="lesson-title">${esc(l.title)}</span>
        <span class="lesson-one">${esc(l.oneLine)}</span>
      </button>`).join('');
    const terms = (data.glossary || []).map(g => `<div class="glossary-row"><dt>${esc(g.term)}</dt><dd>${esc(g.text)}</dd></div>`).join('');
    learnView.innerHTML = `
      <div class="learn-wrap">
        <div class="learn-intro">
          <h2>まなぶ：衛星データのきほん</h2>
          <p>このダッシュボードを読み解くための、短い解説です。1本3〜5分で読めます。気になるものから開いてください。</p>
        </div>
        <div class="lesson-grid">${cards}</div>
        <section class="glossary"><h3>用語集</h3><dl>${terms}</dl></section>
      </div>`;
    learnView.querySelectorAll('.lesson-card').forEach(b => b.addEventListener('click', () => { location.hash = `learn/${b.dataset.id}`; }));
  }

  function renderLesson(id) {
    const idx = data.lessons.findIndex(l => l.id === id);
    if (idx < 0) { renderList(); return; }
    const l = data.lessons[idx];
    const used = new Set();
    const body = (l.body || []).map(p => `<p>${linkTerms(p, used)}</p>`).join('');
    // 写真：ファイルが無いときは「写真を準備中」の枠を出す（出典は必ず表示）
    const photoTag = (ph, cls) => `<img class="${cls}" src="${esc(ph.src)}" alt="${esc(ph.alt)}" loading="lazy" onerror="this.outerHTML='<div class=&quot;photo-missing&quot;>写真を準備中</div>'">`;
    const cards = (l.cards || []).map(c => `
      <div class="sat-card">${c.photo ? photoTag(c.photo, 'sat-photo') + `<span class="lesson-sources">${esc(c.photo.credit)}${c.photo.sourceUrl ? `（<a href="${esc(c.photo.sourceUrl)}" target="_blank" rel="noopener">出典</a>）` : ''}</span>` : ''}<h4>${esc(c.name)}</h4>
        <dl><dt>運用</dt><dd>${esc(c.agency)}</dd><dt>センサー</dt><dd>${esc(c.sensor)}</dd><dt>性能など</dt><dd>${esc(c.spec)}</dd></dl>
        <p>${esc(c.note)}</p></div>`).join('');
    const photos = (l.photos || []).length ? `<div class="lesson-photos">${l.photos.map(ph => `
      <figure class="lesson-photo">${photoTag(ph, '')}<figcaption>${esc(ph.caption)}<span class="credit">${esc(ph.credit)}${ph.sourceUrl ? `（<a href="${esc(ph.sourceUrl)}" target="_blank" rel="noopener">出典</a>）` : ''}</span></figcaption></figure>`).join('')}</div>` : '';
    const timeline = (l.timeline || []).length ? `<h3>鹿児島と衛星の年表</h3><ul class="timeline">${l.timeline.map(t => `<li><span class="tl-date">${esc(t.date)}</span>【${esc(t.place)}】${esc(t.text)}</li>`).join('')}</ul>` : '';
    const steps = l.steps ? `<ol class="lesson-steps">${l.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : '';
    const tip = l.tip ? `<p class="lesson-tip">${esc(l.tip)}</p>` : '';
    const sj = l.sakurajima ? `<button class="btn btn-primary try-btn" id="tryBtn">${esc(l.sakurajima.text)}</button>` : '';
    const links = (l.links || []).length ? `<h3>もっと知りたい人へ</h3><ul class="lesson-links">${l.links.map(k => `<li><a href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.label)}</a></li>`).join('')}</ul>` : '';
    const sources = (l.sources || []).length ? `<p class="lesson-sources">出典：${l.sources.map(esc).join('／')}</p>` : '';
    const prev = data.lessons[idx - 1], next = data.lessons[idx + 1];
    learnView.innerHTML = `
      <article class="learn-wrap lesson">
        <button class="back-btn" id="backBtn">← 一覧にもどる</button>
        <p class="lesson-meta"><span class="lesson-level lv-${({ 'きほん': 'basic', 'やってみよう': 'try', 'はってん': 'adv' })[l.level] || 'basic'}">${esc(l.level)}</span>${esc(l.id)}・約${esc(l.minutes)}分</p>
        <h2>${esc(l.title)}</h2>
        <p class="lesson-lead">${esc(l.oneLine)}</p>
        ${l.figure ? `<div class="lesson-figure">${l.figure}</div>` : ''}
        ${photos}
        ${body}
        <div class="term-pop" id="termPop" hidden></div>
        ${timeline}
        ${cards ? `<div class="sat-grid">${cards}</div>` : ''}
        ${steps}${tip}${sj}${links}${sources}
        <nav class="lesson-nav">
          ${prev ? `<a href="#learn/${esc(prev.id)}">← ${esc(prev.title)}</a>` : '<span></span>'}
          ${next ? `<a href="#learn/${esc(next.id)}">${esc(next.title)} →</a>` : '<span></span>'}
        </nav>
      </article>`;
    document.getElementById('backBtn').addEventListener('click', () => { location.hash = 'learn'; });
    const pop = document.getElementById('termPop');
    learnView.querySelectorAll('.term').forEach(b => b.addEventListener('click', () => {
      const g = data.glossary[Number(b.dataset.g)];
      pop.hidden = false;
      pop.innerHTML = `<strong>${esc(g.term)}</strong>：${esc(g.text)}`;
      b.closest('p').after(pop);
    }));
    const tb = document.getElementById('tryBtn');
    if (tb) tb.addEventListener('click', () => tryOnMap(l.sakurajima));
  }

  // 「この図で確かめる」：地図タブに切り替えて、指定の組やレイヤーを開く
  function tryOnMap(s) {
    if (s.openLesson) { location.hash = `learn/${s.openLesson}`; return; }
    location.hash = 'map';
    setTimeout(() => {
      if (s.openPair) {
        const chip = [...document.querySelectorAll('.date-chip')].find(c => c.textContent.startsWith(s.openPair));
        if (chip) chip.click();
        if (s.layer === 'phase') {
          const b = [...document.querySelectorAll('.image-type-btn')].find(x => x.textContent.includes('干渉縞'));
          if (b) b.click();
        }
      }
      if (s.layer === 'space') {
        const t = document.getElementById('layerSpace');
        if (t && !t.checked) { t.checked = true; t.dispatchEvent(new Event('change')); }
      }
      if (s.layer === 'ash') {
        const t = document.getElementById('layerAsh');
        if (t && !t.checked) { t.checked = true; t.dispatchEvent(new Event('change')); }
      }
      document.querySelector('.map-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }

  function route() {
    const h = location.hash.replace(/^#/, '');
    if (h.startsWith('learn')) {
      showView('learn');
      if (!data) return;
      const id = h.split('/')[1];
      id ? renderLesson(id) : renderList();
    } else {
      showView('map');
    }
  }

  tabMap.addEventListener('click', () => { location.hash = 'map'; });
  tabLearn.addEventListener('click', () => { location.hash = 'learn'; });
  document.querySelectorAll('.help-btn').forEach(b => b.addEventListener('click', () => { location.hash = `learn/${b.dataset.lesson}`; }));
  window.addEventListener('hashchange', route);

  fetch('data/learn.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { data = d; route(); })
    .catch(() => { tabLearn.disabled = true; tabLearn.title = '教材を読み込めませんでした'; });
  route();
})();
