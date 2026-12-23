/* ============================================================
   FTCL OPTA Index · D3 — mini app logic (vanilla JS)
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const POS = {
    GK:    { label: 'Вратарь',       color: '#7c3aed', bg: '#f1e9ff' },
    DF:    { label: 'Защитник',      color: '#0b74de', bg: '#e3f1fe' },
    MF:    { label: 'Полузащитник',  color: '#b45309', bg: '#fdf0d5' },
    FW:    { label: 'Нападающий',    color: '#d81b4a', bg: '#ffe4ea' },
    COACH: { label: 'Тренер',        color: '#059669', bg: '#dff6ec' }
  };

  const REASON_LABEL = {
    manual: 'Ручной ввод',
    match: 'Матч',
    roster: 'Заявка клуба'
  };

  const tg = (window.Telegram && window.Telegram.WebApp) ? window.Telegram.WebApp : null;

  const state = {
    data: null,
    tab: 'ALL',
    query: ''
  };

  // ---------------------------------------------------------------- utils

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function posMeta(pos) { return POS[pos] || POS.MF; }

  function initials(nick) {
    const s = String(nick || '').replace(/[^\p{L}\p{N}]/gu, '');
    return (s.slice(0, 2) || '?').toUpperCase();
  }

  function avatar(nick, position, cls) {
    const meta = posMeta(position);
    const node = el('div', 'ava' + (cls ? ' ' + cls : ''), initials(nick));
    node.style.background = meta.bg;
    node.style.color = meta.color;
    return node;
  }

  function deltaPill(delta) {
    const d = Number(delta) || 0;
    const cls = d > 0 ? 'up' : (d < 0 ? 'down' : 'flat');
    const pill = el('span', 'delta ' + cls);
    if (d > 0) pill.textContent = '▲ +' + d;
    else if (d < 0) pill.textContent = '▼ ' + d;
    else pill.textContent = '• 0';
    return pill;
  }

  function formatDateShort(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
      ', ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  // -------------------------------------------------------- normalization

  const TR = {
    'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'e','ж':'zh','з':'z',
    'и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r',
    'с':'s','т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sch',
    'ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya'
  };

  const HOMOGLYPHS = {
    a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к',
    m: 'м', o: 'о', p: 'р', t: 'т', x: 'х'
  };

  function norm(str) {
    let s = String(str || '').trim().toLowerCase().replace(/ё/g, 'е');
    let out = '';
    for (let ch of s) {
      if (HOMOGLYPHS[ch]) ch = HOMOGLYPHS[ch];
      if (TR[ch] !== undefined) out += TR[ch];
      else if (ch >= 'a' && ch <= 'z') out += ch;
      else if (ch >= '0' && ch <= '9') out += ch;
    }
    return out;
  }

  function damerau(a, b) {
    if (a === b) return 0;
    const la = a.length, lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    const d = [];
    for (let i = 0; i <= la; i++) {
      d.push(new Array(lb + 1).fill(0));
      d[i][0] = i;
    }
    for (let j = 0; j <= lb; j++) d[0][j] = j;
    for (let i = 1; i <= la; i++) {
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let best = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          best = Math.min(best, d[i - 2][j - 2] + 1);
        }
        d[i][j] = best;
      }
    }
    return d[la][lb];
  }

  function simNorm(na, nb) {
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const dist = damerau(na, nb);
    let score = 1 - dist / Math.max(na.length, nb.length);
    if (na.startsWith(nb) || nb.startsWith(na)) {
      const short = na.length <= nb.length ? na : nb;
      const long = na.length <= nb.length ? nb : na;
      score = Math.max(score, 0.70 + 0.25 * short.length / long.length);
    } else if (na.includes(nb) || nb.includes(na)) {
      const short = na.length <= nb.length ? na : nb;
      const long = na.length <= nb.length ? nb : na;
      score = Math.max(score, 0.60 + 0.25 * short.length / long.length);
    }
    return Math.min(score, 0.999);
  }

  // ---------------------------------------------------------------- tg init

  function tgInit() {
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor('#ffffff');
      if (tg.setBackgroundColor) tg.setBackgroundColor('#ffffff');
    } catch (e) { /* noop */ }
  }

  function haptic(kind) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (kind === 'select' && tg.HapticFeedback.selectionChanged) tg.HapticFeedback.selectionChanged();
      else if (kind === 'impact' && tg.HapticFeedback.impactOccurred) tg.HapticFeedback.impactOccurred('light');
    } catch (e) { /* noop */ }
  }

  let tgBackBound = false;

  function bindTgBack() {
    if (!tg || !tg.BackButton || tgBackBound) return;
    tgBackBound = true;
    tg.BackButton.onClick(function () { closeSheet(); });
  }

  // ---------------------------------------------------------------- data

  async function loadData() {
    showOnly('stateLoading');
    try {
      const res = await fetch('data/index.json?v=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      state.data = {
        meta: json.meta || {},
        clubs: json.clubs || [],
        players: Array.isArray(json.players) ? json.players : [],
        history: json.history || {}
      };
      renderMeta();
      render();
    } catch (err) {
      console.error(err);
      $('stateErrorText').textContent = 'Проверь соединение и попробуй снова. (' + (err && err.message ? err.message : 'ошибка') + ')';
      showOnly('stateError');
    }
  }

  function showOnly(which) {
    ['stateLoading', 'stateEmpty', 'stateError'].forEach((id) => {
      $(id).hidden = (id !== which);
    });
    if (which !== null) {
      $('podium').hidden = true;
      $('tableCard').hidden = true;
      $('foot').hidden = true;
    }
  }

  function renderMeta() {
    const meta = state.data.meta || {};
    const chip = $('seasonChip');
    chip.textContent = meta.season || meta.division || 'Сезон';
    const parts = [];
    if (meta.title) parts.push(meta.title);
    const upd = formatDateTime(meta.updated_at);
    if (upd) parts.push('обновлено ' + upd);
    if (meta.channel) parts.push('t.me/' + meta.channel);
    $('foot').textContent = parts.join(' · ');
  }

  // ---------------------------------------------------------------- lists

  function scoredAll() {
    return state.data ? state.data.players : [];
  }

  function listForTab() {
    const players = scoredAll();
    let list;
    if (state.tab === 'ALL') list = players.filter((p) => !p.is_coach);
    else if (state.tab === 'COACH') list = players.filter((p) => p.is_coach || p.position === 'COACH');
    else list = players.filter((p) => !p.is_coach && p.position === state.tab);

    list = list.slice().sort((a, b) => (b.index - a.index) || String(a.nick).localeCompare(String(b.nick), 'ru'));

    const q = state.query.trim();
    if (q) {
      const qn = norm(q);
      if (qn) {
        list = list.filter((p) => {
          const nn = norm(p.nick);
          const nc = norm(p.club);
          if (nn.includes(qn) || nc.includes(qn)) return true;
          if (qn.length >= 2 && simNorm(qn, nn) >= 0.72) return true;
          return false;
        });
      }
    }
    return list;
  }

  function setEmptyState(title, sub) {
    $('stateTitle').textContent = title;
    $('stateSub').textContent = sub;
    $('stateLoading').hidden = true;
    $('stateError').hidden = true;
    $('stateEmpty').hidden = false;
    $('podium').hidden = true;
    $('podium').replaceChildren();
    $('tableCard').hidden = true;
    $('rows').replaceChildren();
    $('foot').hidden = true;
  }

  function render() {
    if (!state.data) return;
    const players = state.data.players;
    if (!players.length) {
      setEmptyState('Пока нет данных', 'Как только появятся первые индексы, таблица заполнится.');
      return;
    }
    const list = listForTab();
    if (!list.length) {
      setEmptyState('Ничего не найдено', 'Попробуй изменить запрос или выбрать другой раздел.');
      return;
    }

    $('stateLoading').hidden = true;
    $('stateError').hidden = true;
    $('stateEmpty').hidden = true;
    $('podium').hidden = list.length < 2 || state.query.trim() !== '';
    $('tableCard').hidden = false;
    $('foot').hidden = false;

    renderPodium(list);
    renderRows(list);
  }

  function renderPodium(list) {
    const box = $('podium');
    box.replaceChildren();
    if (list.length < 2 || state.query.trim()) return;
    const order = list.length >= 3 ? [list[1], list[0], list[2]] : [list[1], list[0]];
    const ranks = list.length >= 3 ? [2, 1, 3] : [2, 1];
    order.forEach((p, i) => {
      const rank = ranks[i];
      const card = el('button', 'pod pod-' + rank);
      card.type = 'button';
      card.style.animationDelay = (i * 40) + 'ms';
      card.appendChild(el('span', 'pod-rank', '#' + rank));
      card.appendChild(avatar(p.nick, p.position, 'pod-ava'));
      card.appendChild(el('div', 'pod-nick', p.nick));
      card.appendChild(el('div', 'pod-club', p.club || '—'));
      card.appendChild(el('div', 'pod-index', p.index));
      const d = el('div', 'pod-delta');
      d.appendChild(deltaPill(p.delta));
      card.appendChild(d);
      card.addEventListener('click', () => { haptic('select'); openSheet(p); });
      box.appendChild(card);
    });
  }

  function renderRows(list) {
    const box = $('rows');
    box.replaceChildren();
    list.forEach((p, i) => {
      const row = el('button', 'row');
      row.type = 'button';
      row.style.animationDelay = Math.min(i, 12) * 16 + 'ms';
      if (i >= 12) row.style.animation = 'none';

      row.appendChild(el('div', 'row-rank', i + 1));

      const main = el('div', 'row-main');
      main.appendChild(avatar(p.nick, p.position));
      const text = el('div', 'row-text');
      text.appendChild(el('div', 'row-nick', p.nick));

      const sub = el('div', 'row-sub');
      const meta = posMeta(p.position);
      const dot = el('span', 'pos-dot');
      dot.style.background = meta.color;
      sub.appendChild(dot);
      sub.appendChild(el('span', '', (p.club || 'без клуба') + ' · ' + (p.position_ru || meta.label)));
      text.appendChild(sub);
      main.appendChild(text);
      row.appendChild(main);

      const right = el('div', 'row-right');
      right.appendChild(el('div', 'row-index', p.index));
      right.appendChild(deltaPill(p.delta));
      row.appendChild(right);

      row.addEventListener('click', () => { haptic('select'); openSheet(p); });
      box.appendChild(row);
    });
  }

  // ---------------------------------------------------------------- suggestions

  function getSuggestions(value) {
    const qn = norm(value);
    if (!qn || !state.data) return [];
    const scored = [];
    for (const p of state.data.players) {
      const nn = norm(p.nick);
      const nc = norm(p.club);
      let s = 0;
      if (nn === qn) s = 1;
      else if (nn.startsWith(qn)) s = 0.95;
      else if (nn.includes(qn)) s = 0.85;
      else if (nc.startsWith(qn)) s = 0.80;
      else if (nc.includes(qn)) s = 0.70;
      else s = simNorm(qn, nn);
      if (s >= 0.45) scored.push({ p, s });
    }
    scored.sort((a, b) => (b.s - a.s) || (b.p.index - a.p.index));
    return scored.slice(0, 6).map((x) => x.p);
  }

  function renderSuggestions(value) {
    const box = $('suggestions');
    if (!value.trim() || !state.data) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    const items = getSuggestions(value);
    box.replaceChildren();
    if (!items.length) {
      box.appendChild(el('div', 'suggest-empty', 'Ничего не нашлось'));
      box.hidden = false;
      return;
    }
    items.forEach((p) => {
      const btn = el('button', 'suggest-item');
      btn.type = 'button';
      btn.appendChild(avatar(p.nick, p.position));
      const main = el('div', 'suggest-main');
      main.appendChild(el('div', 'suggest-nick', p.nick));
      const meta = posMeta(p.position);
      main.appendChild(el('div', 'suggest-sub', (p.club || 'без клуба') + ' · ' + (p.position_ru || meta.label)));
      btn.appendChild(main);
      btn.appendChild(el('div', 'suggest-index', p.index));
      btn.addEventListener('click', () => { haptic('select'); selectPlayer(p); });
      box.appendChild(btn);
    });
    box.hidden = false;
  }

  function hideSuggestions() {
    $('suggestions').hidden = true;
  }

  function selectPlayer(p) {
    const input = $('searchInput');
    input.value = p.nick;
    state.query = p.nick;
    $('searchClear').hidden = false;
    hideSuggestions();
    setTab(p.is_coach || p.position === 'COACH' ? 'COACH' : 'ALL', false);
    render();
    openSheet(p);
  }

  // ---------------------------------------------------------------- sheet

  let sheetOpen = false;

  function openSheet(p) {
    const content = $('sheetContent');
    content.replaceChildren();

    const hero = el('div', 'sheet-hero');
    hero.appendChild(avatar(p.nick, p.position, 'sheet-ava'));
    const heroText = el('div');
    heroText.appendChild(el('div', 'sheet-nick', p.nick));
    const meta = posMeta(p.position);
    heroText.appendChild(el('div', 'sheet-sub', (p.club || 'без клуба') + ' · ' + (p.position_ru || meta.label)));
    hero.appendChild(heroText);
    content.appendChild(hero);

    const stats = el('div', 'sheet-stats');

    const sIndex = el('div', 'stat');
    sIndex.appendChild(el('div', 'stat-label', 'Индекс'));
    sIndex.appendChild(el('div', 'stat-value grad-text', p.index));
    stats.appendChild(sIndex);

    const sDelta = el('div', 'stat');
    sDelta.appendChild(el('div', 'stat-label', 'За посл. матч'));
    const dVal = el('div', 'stat-value small');
    dVal.appendChild(deltaPill(p.delta));
    sDelta.appendChild(dVal);
    stats.appendChild(sDelta);

    const sMatches = el('div', 'stat');
    sMatches.appendChild(el('div', 'stat-label', 'Матчей'));
    sMatches.appendChild(el('div', 'stat-value', p.matches || 0));
    stats.appendChild(sMatches);

    content.appendChild(stats);

    const history = (state.data.history && state.data.history[String(p.id)]) || [];
    const section = el('div', 'sheet-section');
    section.appendChild(el('div', 'sheet-section-title', 'Последние изменения'));
    if (!history.length) {
      section.appendChild(el('div', 'sheet-empty', 'Изменений пока нет.'));
    } else {
      const list = el('div', 'hist');
      history.slice(0, 8).forEach((h) => {
        const item = el('div', 'hist-item');
        item.appendChild(el('div', 'hist-date', formatDateShort(h.at)));
        const main = el('div', 'hist-main');
        main.appendChild(el('div', 'hist-nums', h.old + ' → ' + h.new));
        main.appendChild(el('div', 'hist-reason', REASON_LABEL[h.reason] || h.reason || 'Изменение'));
        item.appendChild(main);
        item.appendChild(deltaPill(h.delta));
        list.appendChild(item);
      });
      section.appendChild(list);
    }
    content.appendChild(section);

    $('sheetBackdrop').hidden = false;
    document.body.style.overflow = 'hidden';
    sheetOpen = true;
    if (tg && tg.BackButton) {
      try { bindTgBack(); tg.BackButton.show(); } catch (e) { /* noop */ }
    }
  }

  function closeSheet() {
    if (!sheetOpen) return;
    $('sheetBackdrop').hidden = true;
    document.body.style.overflow = '';
    sheetOpen = false;
    if (tg && tg.BackButton) {
      try { tg.BackButton.hide(); } catch (e) { /* noop */ }
    }
  }

  // ---------------------------------------------------------------- tabs

  function setTab(tab, rerender) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });
    if (rerender !== false && state.data) render();
  }

  function setupTabs() {
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        haptic('select');
        setTab(btn.dataset.tab, true);
      });
    });
  }

  // ---------------------------------------------------------------- events

  function setupEvents() {
    const input = $('searchInput');
    const clear = $('searchClear');

    input.addEventListener('input', () => {
      const value = input.value;
      state.query = value.trim();
      clear.hidden = !value;
      if (state.data) render();
      renderSuggestions(value);
    });

    input.addEventListener('focus', () => {
      if (input.value.trim()) renderSuggestions(input.value);
    });

    clear.addEventListener('click', () => {
      input.value = '';
      state.query = '';
      clear.hidden = true;
      hideSuggestions();
      if (state.data) render();
      input.focus();
    });

    document.addEventListener('click', (e) => {
      const wrap = $('searchWrap');
      if (!wrap.contains(e.target)) hideSuggestions();
    });

    $('retryBtn').addEventListener('click', loadData);

    $('sheetClose').addEventListener('click', closeSheet);
    $('sheetBackdrop').addEventListener('click', (e) => {
      if (e.target === $('sheetBackdrop')) closeSheet();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeSheet(); hideSuggestions(); }
    });
  }

  // ---------------------------------------------------------------- boot

  function boot() {
    tgInit();
    setupTabs();
    setupEvents();
    loadData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
