/* ============================================================
   FTCL OPTA Index · D3 — mini app logic (vanilla JS)
   "DATA ARENA" redesign
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';

  const POS = {
    GK:    { label: 'Вратарь',       icon: 'glove' },
    DF:    { label: 'Защитник',      icon: 'shield' },
    MF:    { label: 'Полузащитник',  icon: 'mid' },
    FW:    { label: 'Нападающий',    icon: 'zap' },
    COACH: { label: 'Тренер',        icon: 'whistle' }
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
    query: '',
    lastRenderMs: 0,
    byId: {},
    lastFetchAt: 0,
    fetchPromise: null
  };
  const REFRESH_MIN_MS = 15000;

  // ---------------------------------------------------------------- utils

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function ico(name, cls) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ico' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  function posMeta(pos) { return POS[pos] || POS.MF; }
  function posIcon(pos) { return posMeta(pos).icon; }
  function posClass(pos) { return POS[pos] ? pos : 'MF'; }

  function isLite() {
    return !!(document.documentElement && document.documentElement.classList.contains('lite'));
  }

  function setLite(on) {
    document.documentElement.classList.toggle('lite', !!on);
  }

  function reducedMotion() {
    try {
      return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) { return false; }
  }

  function animateCount(node, target, allowed) {
    const end = Math.round(Number(target) || 0);
    node.textContent = String(end);
    if (allowed === false || reducedMotion() || isLite() || !window.requestAnimationFrame) return;
    const dur = 650;
    const t0 = performance.now();
    function tick(t) {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 4);
      node.textContent = String(Math.round(end * e));
      if (k < 1) window.requestAnimationFrame(tick);
      else node.textContent = String(end);
    }
    window.requestAnimationFrame(tick);
  }

  function initials(nick) {
    const s = String(nick || '').replace(/[^\p{L}\p{N}]/gu, '');
    return (s.slice(0, 2) || '?').toUpperCase();
  }

  function avatar(player, position, cls) {
    const p = (player && typeof player === 'object') ? player : null;
    const nick = p ? p.nick : player;
    const pos = p ? p.position : position;
    const extra = p ? cls : position;
    const node = el('div', 'ava pos-' + posClass(pos) + (extra ? ' ' + extra : ''));
    const photo = p && p.photo ? String(p.photo) : '';
    if (photo) {
      node.classList.add('has-photo');
      const img = document.createElement('img');
      img.className = 'ava-img';
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.draggable = false;
      img.src = photo + (p.photo_ver ? '?v=' + encodeURIComponent(p.photo_ver) : '');
      img.addEventListener('error', () => {
        img.remove();
        node.classList.remove('has-photo');
        node.textContent = initials(nick);
      }, { once: true });
      node.appendChild(img);
    } else {
      node.textContent = initials(nick);
    }
    return node;
  }

  function deltaPill(delta) {
    const d = Math.round(Number(delta) || 0);
    const cls = d > 0 ? 'up' : (d < 0 ? 'down' : 'flat');
    const pill = el('span', 'delta ' + cls);
    pill.appendChild(ico(d > 0 ? 'arrow-up' : (d < 0 ? 'arrow-down' : 'minus')));
    pill.appendChild(el('span', 'delta-num', d > 0 ? '+' + d : String(d)));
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
      if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    } catch (e) { /* noop */ }
  }

  // ---------------------------------------------------------------- theme

  const THEME_KEY = 'opta-theme';
  const THEME_CHROME = {
    light: { header: '#F5F6F2', bg: '#F5F6F2' },
    dark:  { header: '#0A0E13', bg: '#080B10' }
  };

  function storedTheme() {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; }
    catch (e) { return 'light'; }
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme, persist) {
    const next = theme === 'dark' ? 'dark' : 'light';
    const root = document.documentElement;
    root.dataset.theme = next;
    if (persist) {
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* noop */ }
    }
    const btn = $('themeToggle');
    if (btn) {
      btn.setAttribute('aria-checked', next === 'dark' ? 'true' : 'false');
      btn.setAttribute('aria-label', next === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_CHROME[next].header);
    if (tg) {
      try {
        if (tg.setHeaderColor) tg.setHeaderColor(THEME_CHROME[next].header);
        if (tg.setBackgroundColor) tg.setBackgroundColor(THEME_CHROME[next].bg);
        if (tg.setBottomBarColor) tg.setBottomBarColor(THEME_CHROME[next].bg);
      } catch (e) { /* noop */ }
    }
    syncSnowPalette();
  }

  function setupTheme() {
    applyTheme(storedTheme(), false);
    const btn = $('themeToggle');
    if (!btn) return;
    btn.addEventListener('click', () => {
      haptic('impact');
      applyTheme(currentTheme() === 'dark' ? 'light' : 'dark', true);
    });
  }

  function haptic(kind) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (kind === 'select' && tg.HapticFeedback.selectionChanged) tg.HapticFeedback.selectionChanged();
      else if (kind === 'impact' && tg.HapticFeedback.impactOccurred) tg.HapticFeedback.impactOccurred('light');
    } catch (e) { /* noop */ }
  }

  // ---------------------------------------------------------------- snow

  const SNOW_COLORS = {
    light: '72, 108, 152',
    dark: '246, 250, 255'
  };

  const SNOW = {
    back: null,
    front: null,
    ctxBack: null,
    ctxFront: null,
    w: 0,
    h: 0,
    dpr: 1,
    parts: [],
    sprites: null,
    spriteRgb: '',
    on: false,
    raf: 0,
    last: 0,
    rgb: SNOW_COLORS.light
  };

  function snowBlocked() {
    return document.documentElement.dataset.fx === '1' || reducedMotion() || !window.requestAnimationFrame;
  }

  function syncSnowPalette() {
    const next = SNOW_COLORS[currentTheme()] || SNOW_COLORS.light;
    if (next !== SNOW.rgb) {
      SNOW.rgb = next;
      SNOW.sprites = null;
      SNOW.spriteRgb = '';
    }
  }

  function makeSnowSprite(kind, rgb) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const g = canvas.getContext('2d');
    if (!g) return canvas;
    g.translate(32, 32);
    if (kind === 1) {
      // Шестилучевая снежинка с боковыми отростками.
      g.strokeStyle = 'rgba(' + rgb + ',1)';
      g.fillStyle = 'rgba(' + rgb + ',1)';
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (let k = 0; k < 6; k++) {
        g.rotate(Math.PI / 3);
        g.lineWidth = 2.6;
        g.beginPath();
        g.moveTo(0, -4);
        g.lineTo(0, -27);
        g.stroke();
        g.lineWidth = 2.0;
        g.beginPath();
        g.moveTo(0, -16);
        g.lineTo(6.6, -22.2);
        g.moveTo(0, -16);
        g.lineTo(-6.6, -22.2);
        g.moveTo(0, -22.5);
        g.lineTo(4.2, -26.2);
        g.moveTo(0, -22.5);
        g.lineTo(-4.2, -26.2);
        g.stroke();
      }
      g.beginPath();
      g.arc(0, 0, 2.7, 0, Math.PI * 2);
      g.fill();
    } else {
      // Дальняя снежинка — мягкая круглая точка.
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, 28);
      grad.addColorStop(0, 'rgba(' + rgb + ',1)');
      grad.addColorStop(0.45, 'rgba(' + rgb + ',0.82)');
      grad.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, 28, 0, Math.PI * 2);
      g.fill();
    }
    return canvas;
  }

  function snowSprites() {
    if (!SNOW.sprites || SNOW.spriteRgb !== SNOW.rgb) {
      SNOW.sprites = {
        dot: makeSnowSprite(0, SNOW.rgb),
        crystal: makeSnowSprite(1, SNOW.rgb)
      };
      SNOW.spriteRgb = SNOW.rgb;
    }
    return SNOW.sprites;
  }

  function createSnowParticles() {
    const total = Math.max(104, Math.min(200, Math.round((SNOW.w * SNOW.h) / 2000)));
    const parts = [];
    for (let i = 0; i < total; i++) {
      const front = (i % 7 === 0);
      const crystal = Math.random() < (front ? 0.62 : 0.46);
      let size, alpha, speed;
      if (front) {
        size = crystal ? 5.0 + Math.random() * 4.0 : 1.7 + Math.random() * 2.1;
        alpha = crystal ? 0.56 + Math.random() * 0.28 : 0.34 + Math.random() * 0.28;
        speed = 34 + Math.random() * 36;
      } else {
        size = crystal ? 2.8 + Math.random() * 2.8 : 0.9 + Math.random() * 1.5;
        alpha = crystal ? 0.38 + Math.random() * 0.30 : 0.22 + Math.random() * 0.26;
        speed = 14 + Math.random() * 26;
      }
      parts.push({
        x: Math.random() * SNOW.w,
        y: Math.random() * SNOW.h,
        size: size,
        kind: crystal ? 1 : 0,
        front: front,
        alpha: alpha,
        speed: speed,
        sway: (front ? 8 : 4) + Math.random() * 12,
        phase: Math.random() * Math.PI * 2,
        freq: 0.4 + Math.random() * 0.9,
        rot: Math.random() * Math.PI * 2,
        spin: crystal ? (Math.random() * 0.7 - 0.35) : 0
      });
    }
    SNOW.parts = parts;
  }

  function resizeSnow() {
    const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    SNOW.w = w;
    SNOW.h = h;
    SNOW.dpr = dpr;
    const layers = [[SNOW.back, SNOW.ctxBack], [SNOW.front, SNOW.ctxFront]];
    for (let i = 0; i < layers.length; i++) {
      const canvas = layers[i][0];
      const ctx = layers[i][1];
      if (!canvas || !ctx) continue;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    createSnowParticles();
  }

  function snowLoop(now) {
    if (!SNOW.on) {
      SNOW.raf = 0;
      return;
    }
    if (!SNOW.last) SNOW.last = now;
    const frameMs = isLite() ? 34 : 15;
    const elapsed = now - SNOW.last;
    if (elapsed < frameMs) {
      SNOW.raf = window.requestAnimationFrame(snowLoop);
      return;
    }
    SNOW.last = now;
    const dt = Math.min(elapsed / 1000, 0.06);
    const w = SNOW.w;
    const h = SNOW.h;
    const lite = isLite();
    const dpr = SNOW.dpr;
    const ctxBack = SNOW.ctxBack;
    const ctxFront = SNOW.ctxFront;
    if (!ctxBack || !ctxFront) {
      SNOW.raf = 0;
      return;
    }
    const sprites = snowSprites();
    ctxBack.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxFront.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxBack.clearRect(0, 0, w, h);
    ctxFront.clearRect(0, 0, w, h);
    for (let i = 0; i < SNOW.parts.length; i++) {
      if (lite && (i & 1)) continue;
      const p = SNOW.parts[i];
      p.y += p.speed * dt;
      p.phase += p.freq * dt;
      p.x += Math.sin(p.phase) * p.sway * dt;
      if (p.kind === 1) p.rot += p.spin * dt;
      if (p.y - p.size * 2 > h) {
        p.y = -p.size * 2 - Math.random() * h * 0.10;
        p.x = Math.random() * w;
      }
      if (p.x < -p.size * 2) p.x += w + p.size * 4;
      else if (p.x > w + p.size * 2) p.x -= w + p.size * 4;
      const ctx = p.front ? ctxFront : ctxBack;
      const crystal = p.kind === 1 && !lite;
      let size = p.size;
      if (lite && p.kind === 1) size = Math.max(1.6, p.size * 0.8);
      if (crystal) {
        const cos = Math.cos(p.rot);
        const sin = Math.sin(p.rot);
        ctx.setTransform(cos * dpr, sin * dpr, -sin * dpr, cos * dpr, p.x * dpr, p.y * dpr);
        ctx.globalAlpha = p.alpha;
        ctx.drawImage(sprites.crystal, -size, -size, size * 2, size * 2);
      } else {
        ctx.setTransform(dpr, 0, 0, dpr, p.x * dpr, p.y * dpr);
        ctx.globalAlpha = p.alpha;
        ctx.drawImage(sprites.dot, -size, -size, size * 2, size * 2);
      }
    }
    ctxBack.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxFront.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxBack.globalAlpha = 1;
    ctxFront.globalAlpha = 1;
    SNOW.raf = window.requestAnimationFrame(snowLoop);
  }

  function setSnowEnabled(wanted) {
    const on = !!wanted && !snowBlocked();
    if (!SNOW.back || !SNOW.front) return;
    if (on === SNOW.on) return;
    SNOW.on = on;
    SNOW.back.classList.toggle('is-on', on);
    SNOW.front.classList.toggle('is-on', on);
    if (on) {
      resizeSnow();
      SNOW.last = 0;
      if (!SNOW.raf) SNOW.raf = window.requestAnimationFrame(snowLoop);
    } else if (SNOW.raf) {
      window.cancelAnimationFrame(SNOW.raf);
      SNOW.raf = 0;
    }
  }

  function setupSnow() {
    SNOW.back = $('snowBack');
    SNOW.front = $('snowFront');
    if (!SNOW.back || !SNOW.front) return;
    SNOW.ctxBack = SNOW.back.getContext('2d');
    SNOW.ctxFront = SNOW.front.getContext('2d');
    if (!SNOW.ctxBack || !SNOW.ctxFront) return;
    syncSnowPalette();
    window.addEventListener('resize', () => {
      if (SNOW.on) resizeSnow();
    }, { passive: true });
    try {
      const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq && mq.addEventListener) {
        mq.addEventListener('change', () => {
          const meta = state.data && state.data.meta ? state.data.meta : {};
          setSnowEnabled(!!(meta.effects && meta.effects.snow));
        });
      }
    } catch (e) { /* noop */ }
  }

  // ---------------------------------------------------------------- demo data

  function isDemo() {
    try { return /[?&]demo=1\b/.test(window.location.search); } catch (e) { return false; }
  }

  function demoData() {
    const clubs = ['Рапид','Берн','Родина','Найтсбридж','Аккьюрейри','Байе','Мойзельвиц','Скаузеры','Пасифик','Эшборн','Санта-Мария','Сансет','Оренбург','Стъярна','Одрен','Вендиго'];
    const rows = [
      ['Нгумоа', 0, 'FW', 1124, 12, 13],
      ['Верес', 1, 'MF', 1096, 7, 12],
      ['Амаду', 2, 'DF', 1085, 5, 13],
      ['Орлов', 3, 'FW', 1078, -8, 11],
      ['Ковач', 4, 'GK', 1052, 9, 13],
      ['Ким', 5, 'MF', 1042, 3, 12],
      ['Грачёв', 6, 'DF', 1034, 0, 10],
      ['Кузнецов', 7, 'FW', 1021, 6, 11],
      ['Иванов', 8, 'COACH', 1012, 4, 12],
      ['Дьяков', 9, 'MF', 1003, -5, 10],
      ['Рихтер', 10, 'DF', 997, 2, 9],
      ['Соколов', 11, 'FW', 964, -11, 9],
      ['Кастро', 12, 'MF', 958, 5, 8],
      ['Мороз', 13, 'DF', 949, 0, 8],
      ['Стенли', 14, 'GK', 940, -4, 7],
      ['Лебедев', 15, 'MF', 921, 3, 7],
      ['Торрес', 0, 'DF', 902, -6, 6]
    ];
    const players = rows.map((r, i) => ({
      id: i + 1,
      nick: r[0],
      club: clubs[r[1]],
      position: r[2],
      is_coach: r[2] === 'COACH',
      index: r[3],
      delta: r[4],
      matches: r[5]
    }));
    const history = {};
    const now = Date.now();
    players.forEach((p, i) => {
      if (i > 8) return;
      const items = [];
      let cur = p.index;
      let t = now - 2 * 24 * 3600 * 1000;
      for (let k = 0; k < 3; k++) {
        const step = k === 0 ? p.delta : (k === 1 ? 5 : -3);
        const prev = cur - step;
        items.push({
          at: new Date(t).toISOString(),
          old: prev,
          new: cur,
          delta: cur - prev,
          reason: k === 2 ? 'manual' : 'match'
        });
        cur = prev;
        t -= (k === 0 ? 3 : 5) * 24 * 3600 * 1000;
      }
      history[String(p.id)] = items;
    });
    return {
      meta: {
        version: 1,
        title: 'FTCL OPTA Index · D3',
        division: 'D3',
        season: 'Сезон 1',
        channel: 'ftclopta',
        updated_at: new Date(now).toISOString()
      },
      clubs: clubs.map((name, i) => ({ id: i + 1, name: name, short: name.slice(0, 3).toUpperCase() })),
      players: players,
      history: history
    };
  }

  // ---------------------------------------------------------------- data

  function applyData(json) {
    state.data = {
      meta: json.meta || {},
      clubs: json.clubs || [],
      players: Array.isArray(json.players) ? json.players : [],
      history: json.history || {}
    };
    prepareData();
    renderMeta();
    render();
  }

  async function loadData(opts) {
    const silent = !!(opts && opts.silent && state.data);
    const force = !!(opts && opts.force);
    if (!silent) showOnly('stateLoading');
    if (isDemo()) {
      if (!state.data) applyData(demoData());
      return;
    }
    if (silent && !force && Date.now() - state.lastFetchAt < REFRESH_MIN_MS) return;
    if (state.fetchPromise) return state.fetchPromise;
    state.fetchPromise = (async () => {
      try {
        const res = await fetch('data/index.json?v=' + Date.now(), { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        state.lastFetchAt = Date.now();
        const oldVer = state.data && state.data.meta ? state.data.meta.version : undefined;
        const newVer = json.meta ? json.meta.version : undefined;
        if (silent && state.data && oldVer !== undefined && oldVer === newVer) {
          state.data.meta = json.meta || state.data.meta;
          renderMeta();
          return;
        }
        applyData(json);
      } catch (err) {
        state.lastFetchAt = Date.now();
        console.error(err);
        if (silent && state.data) return;
        $('stateErrorText').textContent = 'Проверь соединение и попробуй снова. (' + (err && err.message ? err.message : 'ошибка') + ')';
        showOnly('stateError');
      } finally {
        state.fetchPromise = null;
      }
    })();
    return state.fetchPromise;
  }

  function refreshData(force) {
    return loadData({ silent: true, force: !!force });
  }

  function setupAutoRefresh() {
    const refresh = () => refreshData(false);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refresh();
    });
    window.addEventListener('pageshow', (e) => { if (e.persisted) refreshData(true); });
    window.addEventListener('focus', refresh);
    if (tg) {
      try { if (tg.onEvent) tg.onEvent('activated', refresh); } catch (e) { /* noop */ }
    }
    setInterval(() => {
      if (document.visibilityState !== 'hidden') refresh();
    }, 20000);
  }

  function prepareData() {
    const players = (state.data && state.data.players) || [];
    const byId = {};
    for (const p of players) {
      p._nn = norm(p.nick);
      p._nc = norm(p.club || '');
      byId[String(p.id)] = p;
    }
    state.byId = byId;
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
    setSnowEnabled(!!(meta.effects && meta.effects.snow));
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
          const nn = p._nn !== undefined ? p._nn : norm(p.nick);
          const nc = p._nc !== undefined ? p._nc : norm(p.club || '');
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
    const t0 = (performance && performance.now) ? performance.now() : 0;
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
    if (t0) state.lastRenderMs = Math.round((performance.now() - t0) * 10) / 10;
  }

  function renderPodium(list) {
    const box = $('podium');
    box.replaceChildren();
    if (list.length < 2 || state.query.trim()) return;
    const frag = document.createDocumentFragment();
    const order = list.length >= 3 ? [list[1], list[0], list[2]] : [list[1], list[0]];
    const ranks = list.length >= 3 ? [2, 1, 3] : [2, 1];
    order.forEach((p, i) => {
      const rank = ranks[i];
      const card = el('button', 'pod pod-' + rank);
      card.type = 'button';
      card.style.animationDelay = (i * 60) + 'ms';
      if (rank === 1) card.appendChild(ico('trophy', 'pod-trophy'));
      card.appendChild(el('span', 'pod-rank', '#' + rank));
      card.appendChild(avatar(p, p.position, 'pod-ava'));
      card.appendChild(el('div', 'pod-nick', p.nick));
      card.appendChild(el('div', 'pod-club', p.club || '—'));
      const idx = el('div', 'pod-index');
      animateCount(idx, p.index);
      card.appendChild(idx);
      const d = el('div', 'pod-delta');
      d.appendChild(deltaPill(p.delta));
      card.appendChild(d);
      card.addEventListener('click', () => { haptic('select'); openSheet(p); });
      frag.appendChild(card);
    });
    box.appendChild(frag);
  }

  function renderRows(list) {
    const box = $('rows');
    box.replaceChildren();
    const frag = document.createDocumentFragment();
    const lite = isLite();
    list.forEach((p, i) => {
      const row = el('button', 'row');
      row.type = 'button';
      if (!lite && i < 12) row.style.animationDelay = (i * 18) + 'ms';
      else row.style.animation = 'none';

      row.appendChild(el('div', 'row-rank', i + 1));

      const main = el('div', 'row-main');
      main.appendChild(avatar(p));
      const text = el('div', 'row-text');
      text.appendChild(el('div', 'row-nick', p.nick));

      const sub = el('div', 'row-sub');
      const meta = posMeta(p.position);
      const pi = ico(posIcon(p.position), 'pos-ico pos-' + posClass(p.position));
      sub.appendChild(pi);
      sub.appendChild(el('span', '', (p.club || 'без клуба') + ' · ' + (p.position_ru || meta.label)));
      text.appendChild(sub);
      main.appendChild(text);
      row.appendChild(main);

      const right = el('div', 'row-right');
      const idx = el('div', 'row-index', String(Math.round(Number(p.index) || 0)));
      right.appendChild(idx);
      right.appendChild(deltaPill(p.delta));
      row.appendChild(right);

      row.addEventListener('click', () => { haptic('select'); openSheet(p); });
      frag.appendChild(row);
    });
    box.appendChild(frag);
  }

  // ---------------------------------------------------------------- suggestions

  function getSuggestions(value) {
    const qn = norm(value);
    if (!qn || !state.data) return [];
    const scored = [];
    for (const p of state.data.players) {
      const nn = p._nn !== undefined ? p._nn : norm(p.nick);
      const nc = p._nc !== undefined ? p._nc : norm(p.club || '');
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
    const frag = document.createDocumentFragment();
    items.forEach((p) => {
      const btn = el('button', 'suggest-item');
      btn.type = 'button';
      btn.appendChild(avatar(p));
      const main = el('div', 'suggest-main');
      main.appendChild(el('div', 'suggest-nick', p.nick));
      const meta = posMeta(p.position);
      main.appendChild(el('div', 'suggest-sub', (p.club || 'без клуба') + ' · ' + (p.position_ru || meta.label)));
      btn.appendChild(main);
      btn.appendChild(el('div', 'suggest-index', p.index));
      btn.addEventListener('click', () => { haptic('select'); selectPlayer(p); });
      frag.appendChild(btn);
    });
    box.appendChild(frag);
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
    const sheet = $('sheet');
    sheet.style.transform = '';
    $('sheetBackdrop').style.opacity = '';

    const hero = el('div', 'sheet-hero');
    hero.appendChild(avatar(p, p.position, 'sheet-ava'));
    const heroText = el('div');
    heroText.appendChild(el('div', 'sheet-nick', p.nick));
    const meta = posMeta(p.position);
    const sub = el('div', 'sheet-sub');
    const pi = ico(posIcon(p.position), 'pos-ico pos-' + posClass(p.position));
    sub.appendChild(pi);
    sub.appendChild(el('span', '', ' ' + (p.club || 'без клуба') + ' · ' + (p.position_ru || meta.label)));
    heroText.appendChild(sub);
    hero.appendChild(heroText);
    content.appendChild(hero);

    const stats = el('div', 'sheet-stats');

    const sIndex = el('div', 'stat');
    sIndex.appendChild(el('div', 'stat-label', 'Индекс'));
    const idxVal = el('div', 'stat-value accent');
    animateCount(idxVal, p.index);
    sIndex.appendChild(idxVal);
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

    if (!p.is_coach && p.position !== 'COACH') {
      const st = p.stats || {};
      const statsSection = el('div', 'sheet-section sheet-player-stats');
      const statsTitle = el('div', 'sheet-section-title');
      statsTitle.appendChild(ico('stats'));
      statsTitle.appendChild(el('span', '', 'Статистика'));
      statsSection.appendChild(statsTitle);

      const grid = el('div', 'sheet-stats-more' + (p.position === 'GK' ? ' four' : ''));
      const statItems = [
        { label: 'Голы', value: st.goals || 0, icon: 'zap', pos: 'FW' },
        { label: 'Ассисты', value: st.assists || 0, icon: 'mid', pos: 'MF' },
        { label: 'Отборы', value: st.tackles || 0, icon: 'shield', pos: 'DF' }
      ];
      if (p.position === 'GK') {
        statItems.push({ label: 'Сейвы', value: st.saves || 0, icon: 'glove', pos: 'GK' });
      }
      statItems.forEach((it) => {
        const tile = el('div', 'pstat');
        const top = el('div', 'pstat-top');
        const iconWrap = el('span', 'pstat-ico pos-' + it.pos);
        iconWrap.appendChild(ico(it.icon));
        top.appendChild(iconWrap);
        tile.appendChild(top);
        tile.appendChild(el('div', 'pstat-value', it.value));
        tile.appendChild(el('div', 'pstat-label', it.label));
        grid.appendChild(tile);
      });
      statsSection.appendChild(grid);
      content.appendChild(statsSection);
    }

    const history = (state.data.history && state.data.history[String(p.id)]) || [];
    const section = el('div', 'sheet-section');
    const secTitle = el('div', 'sheet-section-title');
    secTitle.appendChild(ico('history'));
    secTitle.appendChild(el('span', '', 'Последние изменения'));
    section.appendChild(secTitle);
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
    $('sheetBackdrop').style.opacity = '';
    $('sheet').style.transform = '';
    document.body.style.overflow = '';
    sheetOpen = false;
    if (tg && tg.BackButton) {
      try { tg.BackButton.hide(); } catch (e) { /* noop */ }
    }
  }

  let tgBackBound = false;

  function bindTgBack() {
    if (!tg || !tg.BackButton || tgBackBound) return;
    tgBackBound = true;
    tg.BackButton.onClick(function () { closeSheet(); });
  }

  // ---------------------------------------------------------------- sheet drag

  function setupSheetDrag() {
    const grab = $('sheetGrab');
    const sheet = $('sheet');
    const backdrop = $('sheetBackdrop');
    if (!grab || !sheet) return;
    let dragging = false;
    let startY = 0, lastY = 0, lastT = 0, dy = 0, vel = 0, dragRaf = 0;

    grab.addEventListener('pointerdown', (e) => {
      if (!sheetOpen) return;
      dragging = true;
      startY = lastY = e.clientY;
      lastT = performance.now();
      dy = 0; vel = 0;
      sheet.classList.add('is-dragging');
      try { grab.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });

    grab.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      vel = (e.clientY - lastY) / dt;
      lastY = e.clientY;
      lastT = now;
      dy = Math.max(0, e.clientY - startY);
      if (dragRaf) return;
      dragRaf = window.requestAnimationFrame ? window.requestAnimationFrame(() => {
        dragRaf = 0;
        sheet.style.transform = 'translateY(' + dy + 'px)';
        backdrop.style.opacity = String(Math.max(.25, 1 - dy / 420));
      }) : 0;
      if (!dragRaf) {
        sheet.style.transform = 'translateY(' + dy + 'px)';
        backdrop.style.opacity = String(Math.max(.25, 1 - dy / 420));
      }
    });

    function end() {
      if (!dragging) return;
      dragging = false;
      sheet.classList.remove('is-dragging');
      const shouldClose = dy > 96 || (vel > 0.55 && dy > 24);
      sheet.style.transform = '';
      backdrop.style.opacity = '';
      if (shouldClose) closeSheet();
    }
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
  }

  // ---------------------------------------------------------------- tabs

  function moveIndicator() {
    const track = $('tabsTrack');
    const ind = $('tabIndicator');
    const active = document.querySelector('.tab.is-active');
    if (!track || !ind || !active) return;
    const w = active.offsetWidth;
    if (!w) return;
    track.classList.add('tabs-ready');
    ind.style.width = w + 'px';
    ind.style.transform = 'translateX(' + (active.offsetLeft - 4) + 'px)';
  }

  function setTab(tab, rerender) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });
    moveIndicator();
    if (rerender !== false && state.data) render();
  }

  function setupTabs() {
    const nav = $('tabs');
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        haptic('select');
        setTab(btn.dataset.tab, true);
        if (nav && nav.clientWidth && nav.scrollWidth > nav.clientWidth) {
          const target = btn.offsetLeft - (nav.clientWidth - btn.offsetWidth) / 2;
          try { nav.scrollTo({ left: Math.max(0, target), behavior: 'smooth' }); } catch (e) { /* noop */ }
        }
      });
    });
    window.addEventListener('resize', () => {
      if (window.requestAnimationFrame) window.requestAnimationFrame(moveIndicator);
      else moveIndicator();
    });
  }

  // ---------------------------------------------------------------- events

  function setupEvents() {
    const input = $('searchInput');
    const clear = $('searchClear');

    let searchTimer = null;
    input.addEventListener('input', () => {
      const value = input.value;
      state.query = value.trim();
      clear.hidden = !value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        if (state.data) render();
        renderSuggestions(value);
      }, 30);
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
      if (wrap && !wrap.contains(e.target)) hideSuggestions();
    });

    $('retryBtn').addEventListener('click', loadData);
    const refreshBtn = $('refreshBtn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        refreshBtn.classList.add('is-spinning');
        Promise.resolve(refreshData(true)).finally(() => {
          setTimeout(() => refreshBtn.classList.remove('is-spinning'), 350);
        });
      });
    }

    $('sheetClose').addEventListener('click', closeSheet);
    $('sheetBackdrop').addEventListener('click', (e) => {
      if (e.target === $('sheetBackdrop')) closeSheet();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeSheet(); hideSuggestions(); }
    });
  }

  // ---------------------------------------------------------------- perf

  function probePerformance() {
    const root = document.documentElement;
    if (root.dataset.fx === '1' || isLite() || reducedMotion() || !window.requestAnimationFrame) return;
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches && navigator.deviceMemory && navigator.deviceMemory <= 4) {
      setLite(true);
      return;
    }
    const samples = [];
    let last = performance.now();
    function step(now) {
      samples.push(now - last);
      last = now;
      if (samples.length < 45) {
        window.requestAnimationFrame(step);
        return;
      }
      const sorted = samples.slice(8).sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)] || 0;
      const p90 = sorted[Math.floor(sorted.length * 0.9)] || 0;
      if (median > 30 || p90 > 55) setLite(true);
      if (hud) hud.refresh();
    }
    window.requestAnimationFrame(step);
  }

  let hud = null;

  function setupPerfHud() {
    if (!/[?&]perf=1\b/.test(window.location.search)) return;
    const box = el('div', 'perf-hud');
    document.body.appendChild(box);
    let frames = 0, last = performance.now(), worst = 0, fps = 0, stamp = last;
    function tick(now) {
      const dt = now - last;
      last = now;
      frames++;
      if (dt > worst) worst = dt;
      if (now - stamp >= 500) {
        fps = Math.round(frames * 1000 / (now - stamp));
        frames = 0; stamp = now;
        render();
      }
      window.requestAnimationFrame(tick);
    }
    function render() {
      const n = navigator;
      box.textContent = 'fps ' + fps + ' · worst ' + Math.round(worst) + 'ms · render ' + state.lastRenderMs + 'ms' +
        ' · ' + (isLite() ? 'lite' : 'full') +
        ' · mem ' + (n.deviceMemory || '?') + ' · cpu ' + (n.hardwareConcurrency || '?');
      worst = 0;
    }
    hud = { refresh: render };
    render();
    window.requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- boot

  function boot() {
    tgInit();
    setupTheme();
    setupPerfHud();
    setupSnow();
    setupTabs();
    setupSheetDrag();
    setupEvents();
    setupAutoRefresh();
    loadData();
    moveIndicator();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => moveIndicator()).catch(() => {});
    }
    setTimeout(moveIndicator, 80);
    setTimeout(probePerformance, 350);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
