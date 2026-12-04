(function () {
'use strict';

/* ---------- constants ---------- */
const CFG = window.SHAKE_CONFIG || {};
const DEMO = !CFG.apiUrl;
const GLASSES = {
  'coupe': {name: 'Coupe', sym: 'g-coupe', c: 'var(--coupe)'},
  'old fashioned': {name: 'Old fashioned', sym: 'g-of', c: 'var(--of)'},
  'martini': {name: 'Martini', sym: 'g-martini', c: 'var(--martini)'}
};
const SAME = 'Same drink, no alcohol';

/* ---------- small helpers ---------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
function normName(s) {
  s = String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length > 3 && s.slice(-1) === 's' && s.slice(-2) !== 'ss') s = s.slice(0, -1);
  return s;
}
function store(key, val) { try { if (val == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
function load(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
function randomId(n) {
  const a = new Uint8Array(n);
  (window.crypto || window.msCrypto).getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
function toast(msg) {
  const t = document.createElement('p');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3800);
}

/* ---------- state ---------- */
const S = {loaded: false, error: false, open: true, deadline: null, limit: 4, drinks: []};
let sprites = {};                   // drink id -> {drink, file}, from sprites/manifest.json
let mine = load('fb-mine');          // {id, token}: this browser's own drink
let slide = 0, timer = null, step = 1, glass = null, saving = false, filled = false;

function myDrink() { return mine ? S.drinks.find((d) => d.id === mine.id) : null; }
function applyState(r) {
  S.loaded = true; S.error = false;
  S.open = !!r.open; S.deadline = r.deadline ? new Date(r.deadline) : null;
  S.limit = r.glassLimit || 4; S.drinks = Array.isArray(r.drinks) ? r.drinks : [];
}

/* ---------- backend: Apps Script, or a demo kept in this browser ---------- */
const api = {
  state() { return DEMO ? Promise.resolve(demo.state()) : fetch(CFG.apiUrl, {cache: 'no-store'}).then((r) => r.json()); },
  post(body) {
    if (DEMO) return new Promise((res) => setTimeout(() => res(demo.post(body)), 400));
    return fetch(CFG.apiUrl, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify(body)}).then((r) => r.json());
  }
};

const demo = {
  rows() {
    let rows = load('fb-demo');
    if (!rows) {
      rows = [
        {id: 'sample-1', token: 'x', guest: 'Sam', drink: 'Grapefruit Paloma', glass: 'old fashioned', mocktail: 'same', snack: 'Plantain chips'},
        {id: 'sample-2', token: 'x', guest: 'Priya', drink: 'Elderflower Gimlet', glass: 'coupe', mocktail: 'other', mocktailName: 'Cucumber Cooler', snack: 'Samosas'},
        {id: 'sample-3', token: 'x', guest: 'Jo', drink: 'Espresso Martini', glass: 'martini', mocktail: 'same', snack: 'Brownies'}
      ];
      store('fb-demo', rows);
    }
    return rows;
  },
  state() {
    return {ok: true, open: true, deadline: '2027-01-10T23:59:59Z', glassLimit: 4,
      drinks: demo.rows().map((r) => ({id: r.id, guest: r.guest, drink: r.drink, glass: r.glass, snack: r.snack,
        mocktail: r.mocktail, mocktailName: r.mocktail === 'other' ? r.mocktailName : ''}))};
  },
  post(b) {
    const rows = demo.rows();
    const ex = rows.find((r) => r.id === b.id);
    if (ex && ex.token !== b.token) return {ok: false, error: 'denied'};
    if (b.action === 'mine') return ex ? {ok: true, entry: ex} : {ok: false, error: 'missing'};
    const e = b.entry, others = rows.filter((r) => r.id !== b.id);
    const dup = others.find((r) => normName(r.drink) === normName(e.drink));
    if (dup) return {ok: false, error: 'duplicate', who: dup.guest};
    if (others.filter((r) => r.glass === e.glass).length >= 4) return {ok: false, error: 'full'};
    const row = Object.assign({id: b.id, token: b.token}, e);
    if (ex) rows[rows.indexOf(ex)] = row; else rows.push(row);
    store('fb-demo', rows);
    return Object.assign(demo.state(), {saved: b.id});
  }
};

/* ---------- header ---------- */
function renderHeader() {
  const el = $('deadline');
  if (!S.deadline) return;
  const day = S.deadline.toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/London'});
  el.textContent = S.open ? 'Picks close ' + day : 'Picks closed ' + day;
}

/* ---------- carousel ---------- */
function glassSvg(g) { return '<svg aria-hidden="true"><use href="#' + GLASSES[g].sym + '"/></svg>'; }
// The drink's own pixel picture, if one has been drawn for its current name. Otherwise the plain glass.
function drinkArt(d) {
  const s = sprites[d.id];
  if (s && /^sprites\/[a-z0-9-]+\.svg$/.test(s.file) && normName(s.drink) === normName(d.drink)) {
    return '<img class="sprite" src="' + s.file + '" width="96" height="96" alt="Pixel picture of ' + esc(d.drink) + '">';
  }
  return glassSvg(GLASSES[d.glass] ? d.glass : 'coupe');
}
function messageCard(title, text) {
  return '<div class="card"><div class="card-in empty"><h3>' + esc(title) + '</h3><p class="muted">' + esc(text) + '</p></div></div>';
}
function drinkCard(d, i, n) {
  const g = GLASSES[d.glass] || GLASSES.coupe;
  const mineCard = mine && d.id === mine.id;
  const mock = d.mocktail === 'other' ? (d.mocktailName || 'A different mocktail') : SAME;
  return '<div class="card" role="group" aria-label="Drink ' + (i + 1) + ' of ' + n + '"><div class="card-in" style="--c:' + g.c + '">' +
    drinkArt(d) + '<h3>' + esc(d.drink) + '</h3>' +
    '<p class="who">Shown by ' + esc(d.guest) + '</p><span class="glass-chip">' + g.name + '</span>' +
    '<ul class="facts"><li><b>Mocktail</b>' + esc(mock) + '</li><li><b>Snack</b>' + esc(d.snack) + '</li></ul>' +
    (mineCard && S.open ? '<button class="edit" type="button" data-edit>Edit my drink</button>' : '') + '</div></div>';
}
function renderCarousel() {
  const list = S.drinks;
  if (S.error) $('track').innerHTML = messageCard('The menu didn’t load', 'Refresh the page to try again.');
  else if (!S.loaded) $('track').innerHTML = messageCard('Loading the menu…', 'Shaking things up.');
  else if (!list.length) $('track').innerHTML = messageCard('No drinks yet', S.open ? 'Be the first to pick one.' : 'Nobody picked a drink.');
  else $('track').innerHTML = list.map((d, i) => drinkCard(d, i, list.length)).join('');

  const many = S.loaded && list.length > 1;
  $('dots').innerHTML = many ? list.map((d, i) => '<button type="button" aria-label="Show ' + esc(d.drink) + '" data-i="' + i + '"></button>').join('') : '';
  const n = counts(null);
  $('counts').innerHTML = S.loaded ? Object.keys(GLASSES).map((k) =>
    '<span><i style="background:' + GLASSES[k].c + '"></i>' + GLASSES[k].name + ' ' + n[k] + '/' + S.limit + '</span>').join('') : '';
  go(Math.min(slide, Math.max(list.length - 1, 0)));
}
function count() { return S.loaded && S.drinks.length ? S.drinks.length : 1; }
function go(i) {
  slide = (i + count()) % count();
  $('track').style.transform = 'translateX(' + (-100 * slide) + '%)';
  document.querySelectorAll('#dots button').forEach((b, j) => b.setAttribute('aria-current', j === slide ? 'true' : 'false'));
}
const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function autoplay() { clearInterval(timer); if (!still) timer = setInterval(() => { if (count() > 1) go(slide + 1); }, 4000); }
function pause() { clearInterval(timer); }

$('dots').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { go(+b.dataset.i); autoplay(); } });
$('carousel').addEventListener('mouseenter', pause);
$('carousel').addEventListener('mouseleave', autoplay);
$('carousel').addEventListener('focusin', pause);
$('carousel').addEventListener('focusout', autoplay);
let x0 = null;
$('carousel').addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; pause(); }, {passive: true});
$('carousel').addEventListener('touchend', (e) => {
  if (x0 == null) return;
  const dx = e.changedTouches[0].clientX - x0;
  if (Math.abs(dx) > 40) go(slide + (dx < 0 ? 1 : -1));
  x0 = null; autoplay();
});
$('track').addEventListener('click', (e) => { if (e.target.closest('[data-edit]')) openWizard(1); });

/* ---------- wizard: glasses ---------- */
function counts(excludeId) {
  const n = {'coupe': 0, 'old fashioned': 0, 'martini': 0};
  S.drinks.forEach((d) => { if (d.id !== excludeId && n[d.glass] != null) n[d.glass]++; });
  return n;
}
function renderGlasses() {
  // Count every saved drink, the viewer's own included, so the number matches the menu.
  // A guest editing their drink can still keep their own glass when it is full.
  const n = counts(null), own = myDrink();
  $('glasses').innerHTML = Object.keys(GLASSES).map((k) => {
    const left = Math.max(S.limit - n[k], 0);
    const blocked = left === 0 && !(own && own.glass === k);
    const label = own && own.glass === k ? 'Your glass · ' + left + ' left' : left ? left + ' left' : 'Full';
    return '<button type="button" class="glass" style="--c:' + GLASSES[k].c + '" data-g="' + k + '" aria-pressed="' + (glass === k) + '"' + (blocked ? ' disabled' : '') + '>' +
      glassSvg(k) + '<span class="nm">' + GLASSES[k].name + '</span><span class="left">' + label + '</span></button>';
  }).join('');
}
$('glasses').addEventListener('click', (e) => {
  const b = e.target.closest('.glass');
  if (!b || b.disabled) return;
  glass = b.dataset.g; $('e1').textContent = ''; renderGlasses();
});

/* ---------- wizard: ingredients ---------- */
function ingRow(host, v) {
  v = v || {};
  const row = document.createElement('div'); row.className = 'ing';
  row.innerHTML = '<input type="text" list="ingList" maxlength="60" placeholder="Ingredient" aria-label="Ingredient">' +
    '<button type="button" class="x" aria-label="Remove ingredient">×</button>';
  const name = row.querySelector('input');
  name.value = v.name || '';
  row.querySelector('.x').addEventListener('click', () => {
    if (host.children.length > 1) row.remove();
    else name.value = '';
  });
  host.appendChild(row);
}
function setIngs(host, list, min) {
  host.innerHTML = '';
  (list || []).forEach((i) => ingRow(host, i));
  while (host.children.length < min) ingRow(host);
}
function readIngs(host) {
  return Array.from(host.querySelectorAll('.ing')).map((r) => {
    return {name: r.querySelector('input').value.trim()};
  }).filter((i) => i.name);
}
$('addIng').addEventListener('click', () => { if ($('ings').children.length < 14) ingRow($('ings')); });
$('addMockIng').addEventListener('click', () => { if ($('mockIngs').children.length < 14) ingRow($('mockIngs')); });
document.querySelectorAll('input[name=mock]').forEach((r) => r.addEventListener('change', syncMock));
function syncMock() { $('otherMock').hidden = mockChoice() !== 'other'; }
function mockChoice() { const r = document.querySelector('input[name=mock]:checked'); return r ? r.value : null; }

/* ---------- wizard: fill, check, review ---------- */
function fill(e) {
  e = e || {};
  glass = GLASSES[e.glass] ? e.glass : null;
  $('who').value = e.guest || ''; $('drink').value = e.drink || '';
  setIngs($('ings'), e.ingredients, 3);
  document.querySelectorAll('input[name=mock]').forEach((r) => { r.checked = r.value === e.mocktail; });
  $('mockName').value = e.mocktailName || '';
  setIngs($('mockIngs'), e.mocktailIngredients, 2);
  $('snack').value = e.snack || ''; $('allergy').value = e.allergies || '';
  syncMock();
}
function entry() {
  const m = mockChoice();
  return {
    glass: glass, guest: $('who').value.trim(), drink: $('drink').value.trim(),
    ingredients: readIngs($('ings')), mocktail: m,
    mocktailName: m === 'other' ? $('mockName').value.trim() : '',
    mocktailIngredients: m === 'other' ? readIngs($('mockIngs')) : [],
    snack: $('snack').value.trim(), allergies: $('allergy').value.trim()
  };
}
function check(s) {
  const e = entry();
  const err = (m) => { $('e' + s).textContent = m; return false; };
  $('e' + s).textContent = '';
  if (s === 1 && !e.glass) return err('Pick a glass to carry on.');
  if (s === 2) {
    if (!e.guest) return err('Add your name.');
    if (!e.drink) return err('Give your drink a name.');
    const dup = S.drinks.find((d) => (!mine || d.id !== mine.id) && normName(d.drink) === normName(e.drink));
    if (dup) return err(dup.guest + ' already picked ' + dup.drink + '. Try another.');
  }
  if (s === 3 && e.ingredients.length < 2) return err('Add at least two ingredients.');
  if (s === 4) {
    if (!e.mocktail) return err('Choose an alcohol-free option.');
    if (e.mocktail === 'other' && !e.mocktailName) return err('Name your mocktail.');
    if (e.mocktail === 'other' && !e.mocktailIngredients.length) return err('Add the mocktail ingredients.');
  }
  if (s === 5 && !e.snack) return err('Tell us your snack.');
  return true;
}
function renderReview() {
  const e = entry();
  const list = (a) => a.map((i) => i.name).join(', ');
  const rows = [
    ['Glass', GLASSES[e.glass].name],
    ['Drink', e.drink + ' by ' + e.guest],
    ['Ingredients', list(e.ingredients)],
    ['Alcohol-free', e.mocktail === 'other' ? e.mocktailName + ': ' + list(e.mocktailIngredients) : SAME],
    ['Snack', e.snack],
    ['Allergies (private)', e.allergies || 'None']
  ];
  $('review').innerHTML = rows.map((r) => '<li><b>' + r[0] + '</b>' + esc(r[1]) + '</li>').join('');
}
function show(s) {
  step = s;
  document.querySelectorAll('.step').forEach((el) => { el.hidden = +el.dataset.step !== s; });
  $('progress').innerHTML = [1, 2, 3, 4, 5].map((i) => '<i class="' + (i <= s ? 'on' : '') + '"></i>').join('');
  $('back').style.visibility = s === 1 ? 'hidden' : 'visible';
  $('next').textContent = s === 6 ? (myDrink() ? 'Update my drink' : 'Add it to the menu') : 'Next';
  if (s === 1) renderGlasses();
  if (s === 6) renderReview();
}
function openWizard(s) {
  show(s || 1);
  $('wizard').scrollIntoView({behavior: still ? 'auto' : 'smooth', block: 'start'});
}

$('back').addEventListener('click', () => show(step - 1));
$('next').addEventListener('click', () => {
  if (step < 6) { if (check(step)) show(step + 1); return; }
  submit();
});
$('start').addEventListener('click', () => openWizard(myDrink() ? 1 : step));

/* ---------- saving ---------- */
const ERRORS = {
  duplicate: (r) => [2, (r.who || 'Someone') + ' already picked that drink. Try another.'],
  full: () => [1, 'That glass just filled up. Pick another.'],
  closed: () => [6, 'Picks have closed, so changes can’t be saved.'],
  denied: () => [6, 'This drink was saved on another device. Ask the host to change it.'],
  missing: () => [6, 'Something is missing. Go back and check each step.']
};
function submit() {
  if (saving) return;
  const e = entry();
  const creds = mine || {id: randomId(12), token: randomId(24)};
  saving = true;
  $('next').disabled = true; $('next').textContent = 'Saving…'; $('e6').textContent = '';
  api.post({action: 'save', id: creds.id, token: creds.token, entry: e}).then((r) => {
    if (r && r.ok) {
      mine = creds; store('fb-mine', mine); store('fb-entry', e);
      applyState(r); renderAll();
      const i = S.drinks.findIndex((d) => d.id === mine.id);
      go(i < 0 ? 0 : i); autoplay(); show(1);
      window.scrollTo({top: 0, behavior: still ? 'auto' : 'smooth'});
      toast('Cheers! Your drink is on the menu.');
      return;
    }
    const f = ERRORS[r && r.error] || (() => [6, 'Could not save. Try again.']);
    const [s, m] = f(r || {});
    if (r && (r.error === 'full' || r.error === 'closed')) refresh();
    show(s); $('e' + s).textContent = m;
  }).catch(() => {
    $('e6').textContent = 'Could not save. Check your connection and try again.';
  }).finally(() => {
    saving = false; $('next').disabled = false;
    if (step === 6) $('next').textContent = myDrink() ? 'Update my drink' : 'Add it to the menu';
  });
}

/* ---------- loading and editing ---------- */
function fillMine() {
  if (filled || !myDrink()) return;
  filled = true;
  const local = load('fb-entry');
  if (local) fill(local);
  api.post({action: 'mine', id: mine.id, token: mine.token}).then((r) => {
    if (r && r.ok && r.entry && step === 1) { fill(r.entry); renderGlasses(); }
  }).catch(() => {});
}
function renderAll() {
  renderHeader(); renderCarousel();
  const ready = S.loaded && !S.error;
  $('start').hidden = !(ready && S.open);
  $('start').textContent = myDrink() ? 'Edit my drink' : 'Pick your drink';
  $('wizard').hidden = !(ready && S.open);
  $('closed').hidden = !(ready && !S.open);
  if (step === 1) renderGlasses();
}
function refresh() {
  return api.state().then((r) => {
    if (!r || !r.ok) throw new Error('bad');
    applyState(r);
  }).catch(() => { if (!S.loaded) S.error = true; }).then(() => { renderAll(); fillMine(); });
}

fill({});
show(1);
renderAll();
refresh().then(autoplay);
fetch('sprites/manifest.json', {cache: 'no-cache'}).then((r) => r.ok ? r.json() : {}).then((m) => {
  sprites = m || {};
  if (S.loaded) renderCarousel();
}).catch(() => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden && !saving) refresh(); });
})();
