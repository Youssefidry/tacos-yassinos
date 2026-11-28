(() => {
'use strict';
const root = document.getElementById('app');
const h = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
};
const rawTable = (new URLSearchParams(location.search).get('table') || '').trim();
const table = /^[0-9]{1,5}$/.test(rawTable) ? rawTable : '';
const STATUS = {
  new: { label: 'تم استلام الطلب', step: 1 },
  preparing: { label: 'قيد التحضير', step: 2 },
  ready: { label: 'جاهز للتقديم', step: 3 },
  done: { label: 'تم التقديم', step: 4 },
  canceled: { label: 'ملغى', step: 0 }
};
const CART_KEY = 'dm_cart_' + (table || 'x');
const CHECKOUT_KEY = 'dm_checkout';
const checkout = { type: table ? 'dinein' : 'delivery', name: '', phone: '', address: '', payment: '', geo: null };
try {
  const saved = JSON.parse(localStorage.getItem(CHECKOUT_KEY) || 'null');
  if (saved) {
    if (saved.type === 'dinein' || saved.type === 'delivery') checkout.type = saved.type;
    if (typeof saved.name === 'string') checkout.name = saved.name.slice(0, 60);
    if (typeof saved.phone === 'string') checkout.phone = saved.phone.slice(0, 20);
    if (typeof saved.address === 'string') checkout.address = saved.address.slice(0, 300);
    if (typeof saved.payment === 'string') checkout.payment = saved.payment.slice(0, 30);
    if (saved.geo && Number.isFinite(saved.geo.lat) && Number.isFinite(saved.geo.lng)) checkout.geo = { lat: saved.geo.lat, lng: saved.geo.lng };
  }
} catch {}
const saveCheckout = () => { try { localStorage.setItem(CHECKOUT_KEY, JSON.stringify(checkout)); } catch {} };
const LAST_KEY = 'dm_last_order';
let S = null, menu = null, cat = 'all', q = '', cart = [];
let listEl, chipsEl, barEl, bannerEl, searchEl, countEl;
let pollTimer = null;

try {
  const c0 = JSON.parse(localStorage.getItem(CART_KEY) || 'null');
  if (Array.isArray(c0)) cart = c0.filter(l => l && l.id);
  else if (c0 && typeof c0 === 'object') cart = Object.entries(c0).map(([id, qty]) => ({ key: id + '|', id, sel: [], qty }));
  else cart = [];
} catch { cart = []; }
const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {} };
const fmt = n => new Intl.NumberFormat('ar-MA', { maximumFractionDigits: 2 }).format(Number(n) || 0);
const money = n => (S && S.showPrices ? fmt(n) + ' ' + (S.currency || '') : '');
const dishById = id => menu.dishes.find(d => d.id === id);
// ثمن الوحدة مع خيارات الطبق
const unitOf = (d, sel) => {
  let u = Number(d.price) || 0;
  for (const g of d.options || []) for (const c of g.choices) if (sel.includes(c.id)) u += Number(c.price) || 0;
  return Math.round(u * 100) / 100;
};
const lines = () => cart.map(l => ({ d: dishById(l.id), l })).filter(x => x.d && x.d.available && x.l.qty > 0);
const count = () => lines().reduce((s, x) => s + x.l.qty, 0);
const total = () => lines().reduce((s, x) => s + unitOf(x.d, x.l.sel) * x.l.qty, 0);
// الدوام التلقائي (نفس منطق الخادم)
const timeMin = s => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const shopOpen = () => {
  if (!S || !S.autoClose) return true;
  const o = timeMin(S.openTime), c = timeMin(S.closeTime);
  if (o == null || c == null) return true;
  const n = new Date(), now = n.getHours() * 60 + n.getMinutes();
  return o <= c ? (now >= o && now < c) : (now >= o || now < c);
};
// وقت التحضير الديناميكي: الأساس من الإعدادات + 5 دقائق لكل طلب قيد العمل
const estPrep = () => {
  const m = String(S && S.prepTime || '').match(/(\d+)\s*[–\-]\s*(\d+)|(\d+)/);
  if (!m) return null;
  const a = Number(m[1] || m[3]), b = Number(m[2] || m[3] || m[1]);
  if (!(a > 0)) return null;
  const p = (menu && menu.stats && menu.stats.pending) || 0, add = Math.min(p, 10) * 5;
  return [a + add, Math.max(a, b) + add];
};
const imgStyle = d => (d.image ? `background-image:url('${d.image}')` : '');
const initial = d => (d.name || '·').trim().charAt(0);
const SVGNS = 'http://www.w3.org/2000/svg';
function svg(d, size = 18) {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = d; return s;
}
const ICON = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-3.6-3.6"/>',
  plate: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  cart: '<path d="M3 4h2l2.5 11h10.5l2-7H7"/><circle cx="9" cy="20" r="1.2"/><circle cx="18" cy="20" r="1.2"/>',
  wa: '<path fill="currentColor" stroke="none" d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.46 1.32 4.97L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm5.8 14.09c-.24.68-1.42 1.3-1.95 1.35-.53.05-1.03.24-3.47-.72-2.93-1.16-4.78-4.18-4.92-4.37-.14-.19-1.17-1.56-1.17-2.98 0-1.42.75-2.12 1.01-2.41.26-.29.57-.36.76-.36l.55.01c.18 0 .41-.07.64.49.24.58.82 2 .89 2.14.07.14.12.31.02.5-.1.19-.15.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.29-.12.57.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.44.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.64-.14.26.1 1.65.78 1.93.92.29.14.48.22.55.34.07.13.07.72-.17 1.4Z"/>',
  ig: '<rect x="3" y="3" width="18" height="18" rx="5.2"/><circle cx="12" cy="12" r="4.1"/><circle cx="17.2" cy="6.9" r="1.1" fill="currentColor" stroke="none"/>',
  fb: '<path fill="currentColor" stroke="none" d="M13.4 22v-8.1h2.8l.42-3.2h-3.22V8.65c0-.93.26-1.56 1.6-1.56h1.7V4.2c-.3-.04-1.3-.13-2.47-.13-2.45 0-4.12 1.5-4.12 4.24v2.38H7.3v3.2h2.8V22h3.3Z"/>',
  tel: '<path d="M6.6 3.2h2.3l1.4 3.6-1.8 1.4a12.7 12.7 0 0 0 5.7 5.7l1.4-1.8 3.6 1.4v2.3a2.2 2.2 0 0 1-2.4 2.2A15.5 15.5 0 0 1 4.4 5.6 2.2 2.2 0 0 1 6.6 3.2Z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
  pin: '<path d="M12 21s6.5-5.2 6.5-10a6.5 6.5 0 1 0-13 0C5.5 15.8 12 21 12 21Z"/><circle cx="12" cy="11" r="2.4"/>',
  scooter: '<circle cx="5.5" cy="17.5" r="3"/><circle cx="18.5" cy="17.5" r="3"/><path d="M8.5 17.5h7"/><path d="M15.5 17.5 13 9.5H9.5l2 8"/><path d="M12.5 9.5H17l1.5 5"/>',
  map: '<path d="m9 4 6 2 5-2v14l-5 2-6-2-5 2V6l5-2Z"/><path d="M9 4v14M15 6v14"/>',
  gps: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>'
};
function thumb(d, cls = 'thumb') {
  return h('div', { class: cls, style: imgStyle(d), 'aria-hidden': 'true' }, d.image ? null : h('span', { class: 'ph' }, initial(d)));
}
function add(id, sel = [], n = 1) {
  const key = id + '|' + [...sel].sort().join(',');
  const ex = cart.find(l => l.key === key);
  if (ex) ex.qty = Math.min(50, ex.qty + n);
  else if (n > 0) cart.push({ key, id, sel: [...sel], qty: Math.min(50, n) });
  cart = cart.filter(l => l.qty > 0);
  saveCart();
}
function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t); setTimeout(() => t.remove(), 2200);
}

/* ---------- layers ---------- */
function trap(pane) {
  const sel = 'a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])';
  const onKey = e => {
    if (e.key !== 'Tab') return;
    const f = [...pane.querySelectorAll(sel)].filter(x => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  };
  pane.addEventListener('keydown', onKey);
  return () => pane.removeEventListener('keydown', onKey);
}
function layer(el) {
  const restore = document.activeElement;
  el._cleanup = () => {
    el.remove();
    if (!document.querySelector('.overlay,.page')) document.body.classList.remove('locked');
    try { restore && restore.focus(); } catch {}
    drawBar();
  };
  document.body.append(el);
  document.body.classList.add('locked');
  const untrap = trap(el), esc = e => { if (e.key === 'Escape') close(el); };
  document.addEventListener('keydown', esc);
  const base = el._cleanup;
  el._cleanup = () => { untrap(); document.removeEventListener('keydown', esc); base(); };
  return el;
}
function close(el) { if (el && el._cleanup) { const c = el._cleanup; el._cleanup = null; c(); } }

/* ---------- menu ---------- */
function drawList() {
  const needle = q.toLowerCase();
  const match = d => !needle || (d.name + ' ' + d.desc + ' ' + (d.ingredients || []).join(' ')).toLowerCase().includes(needle);
  // عنوان كل فئة وتحتها أطباقها، ثم الفئة التالية
  let groups;
  if (cat === 'all') {
    groups = menu.categories.map(c => [c.name, menu.dishes.filter(d => d.category === c.id && match(d))]).filter(g => g[1].length);
    const orphans = menu.dishes.filter(d => !menu.categories.some(c => c.id === d.category) && match(d));
    if (orphans.length) groups.push(['أطباق أخرى', orphans]);
  } else {
    const c = menu.categories.find(x => x.id === cat);
    groups = [[c ? c.name : 'أطباق', menu.dishes.filter(d => d.category === cat && match(d))]].filter(g => g[1].length);
  }
  listEl.className = 'list' + (S.layout === 'grid' ? ' grid' : '');
  if (!groups.length) {
    listEl.replaceChildren(h('p', { class: 'empty' }, h('span', { class: 'big' }, '🔍'),
      h('span', {}, 'لا توجد أطباق مطابقة.'),
      h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn ghost', onclick: () => { q = ''; if (searchEl) searchEl.value = ''; cat = 'all'; syncChips(); drawList(); } }, 'مسح البحث'))));
    return;
  }
  listEl.replaceChildren(...groups.flatMap(([name, ds]) => [
    h('h2', { class: 'cat-head' }, h('span', {}, name)),
    ...ds.map(card)
  ]));
}
function card(d) {
  const canOrder = S.ordersEnabled && d.available && shopOpen();
  const addBtn = canOrder ? h('button', {
    class: 'add', 'aria-label': 'إضافة ' + d.name + ' إلى الطلب',
    onclick: e => { e.stopPropagation(); add(d.id); drawBar(); e.currentTarget.classList.remove('pop'); void e.currentTarget.offsetWidth; e.currentTarget.classList.add('pop'); }
  }, '+') : null;
  return h('div', { class: 'dish', role: 'button', tabindex: '0', 'aria-label': d.name, onclick: () => openSheet(d), onkeydown: e => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(d); } } },
    thumb(d),
    h('div', { class: 'info' },
      h('div', {}, h('h2', {}, d.name), h('p', {}, d.desc || '')),
      h('div', { class: 'row' },
        d.available ? h('span', { class: 'price' }, S.showPrices && isOffer(d) ? h('del', {}, money(d.oldPrice)) : null, money(d.price)) : h('span', { class: 'tag' }, 'غير متوفر'),
        addBtn)));
}
function drawBar() {
  if (!barEl) return;
  const n = count();
  barEl.replaceChildren();
  if (n && S.ordersEnabled) {
    barEl.append(h('div', { class: 'inner' }, h('button', { onclick: openCart },
      h('span', {}, 'عرض الطلب'),
      h('span', {}, `${n} ${n === 1 ? 'طبق' : n === 2 ? 'طبقان' : 'أطباق'}${S.showPrices ? ' · ' + money(total()) : ''}`))));
  }
}
function chips() {
  const visibleCategories = menu.categories.filter(c => menu.dishes.some(d => d.category === c.id));
  const all = [['all', 'الكل'], ...visibleCategories.map(c => [c.id, c.name])];
  chipsEl.replaceChildren(...all.map(([id, name]) => {
    const n = id === 'all' ? menu.dishes.length : menu.dishes.filter(d => d.category === id).length;
    return h('button', { class: 'chip', 'data-cat': id, 'aria-pressed': String(cat === id), onclick: e => { cat = id; syncChips(); drawList(); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); } }, name, h('b', {}, n));
  }));
}
function syncChips() { if (chipsEl) for (const b of chipsEl.children) b.setAttribute('aria-pressed', String(b.dataset.cat === cat)); }

/* ---------- offers & best-sellers strips (بطاقات كبيرة بنفس فكرة التصميم) ---------- */
const isOffer = d => Number(d.oldPrice) > Number(d.price);
// dark text on the accent color, or light text when the accent itself is dark
const lum = hex => { const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 160;
  const n = parseInt(m[1], 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
function stripCard(d, tag) {
  const canOrder = S.ordersEnabled && d.available && shopOpen();
  const off = S.showPrices && isOffer(d) ? Math.round((1 - Number(d.price) / Number(d.oldPrice)) * 100) : 0;
  return h('div', { class: 'fcard', role: 'button', tabindex: '0', 'aria-label': d.name,
    onclick: () => openSheet(d), onkeydown: e => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(d); } } },
    thumb(d, 'fph'),
    h('div', { class: 'info' },
      h('span', { class: 'ftag' }, off ? 'خصم ' + off + '%' : tag),
      h('div', { class: 'ftx' },
        h('p', { class: 'nm' }, d.name),
        d.desc ? h('p', { class: 'ds' }, d.desc) : null),
      h('div', { class: 'row' },
        h('span', { class: 'pr' },
          off ? h('del', {}, money(d.oldPrice)) : null,
          S.showPrices ? money(d.price) : null),
        canOrder ? h('button', { class: 'plus', 'aria-label': 'إضافة ' + d.name + ' إلى الطلب',
          onclick: e => { e.stopPropagation(); add(d.id); drawBar(); e.currentTarget.classList.remove('pop'); void e.currentTarget.offsetWidth; e.currentTarget.classList.add('pop'); } }, '+') : null)));
}
function strip(title, icon, dishes, sub, tag) {
  if (!dishes.length) return null;
  return h('section', { class: 'strip', 'aria-label': title },
    h('div', { class: 'sec-head' }, h('h2', { class: 'strip-title' }, icon + ' ' + title), sub ? h('span', {}, sub) : null),
    h('div', { class: 'feat' }, dishes.map(d => stripCard(d, tag))));
}
function drawStrips() {
  const avail = menu.dishes.filter(d => d.available);
  const rank = id => { const i = (menu.stats.topIds || []).indexOf(id); return i < 0 ? 999 : i; };
  const best = avail.filter(d => d.bestSeller).sort((a, b) => rank(a.id) - rank(b.id));
  const offers = avail.filter(isOffer);
  return [strip('العروض والتخفيضات', '🔥', offers, 'أثمنة مخفضة', 'عرض'),
    strip('الأكثر طلباً', '⭐', best, 'اختيارات الزبناء', 'Best-seller')].filter(Boolean);
}

const isUrl = v => /^https?:\/\//i.test(String(v || '').trim());
const socialLink = {
  wa: v => isUrl(v) ? v.trim() : 'https://wa.me/' + String(v).replace(/[^\d]/g, ''),
  ig: v => isUrl(v) ? v.trim() : 'https://instagram.com/' + String(v).trim().replace(/^@/, '').replace(/[^\w.\-]/g, ''),
  fb: v => isUrl(v) ? v.trim() : 'https://facebook.com/' + String(v).trim().replace(/^@/, '').replace(/[^\w.\-]/g, '')
};
/* ---------- عن المطعم ---------- */
function miniMap(lat, lng) {
  const z = 16, n = Math.pow(2, z);
  const xf = l => ((l + 180) / 360) * n;
  const yf = t => { const r = Math.max(-85.05, Math.min(85.05, t)) * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n; };
  const cx = xf(lng) * 256, cy = yf(lat) * 256;
  const imgs = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const x = Math.floor(cx / 256) + dx, y = Math.floor(cy / 256) + dy;
    if (y < 0 || y >= n) continue;
    imgs.push(h('img', { class: 'tile', alt: '', loading: 'lazy', decoding: 'async',
      src: 'https://tile.openstreetmap.org/' + z + '/' + (((x % n) + n) % n) + '/' + y + '.png',
      style: 'left:' + Math.round(x * 256 - cx + 130) + 'px;top:' + Math.round(y * 256 - cy + 100) + 'px' }));
  }
  return h('a', { class: 'minimap', href: 'https://www.google.com/maps?q=' + lat + ',' + lng, target: '_blank', rel: 'noopener', 'aria-label': 'الموقع على خرائط جوجل' },
    h('div', { class: 'minimap-tiles', 'aria-hidden': 'true' }, imgs),
    h('span', { class: 'map-pin', 'aria-hidden': 'true' }, svg(ICON.pin, 36)),
    h('span', { class: 'minimap-open' }, 'افتح في خرائط جوجل ↗'));
}
function openAbout() {
  const pg = h('div', { class: 'page', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'عن المطعم' });
  const rows = [];
  if (S.hours) rows.push(['clock', S.hours, null]);
  if (S.address) rows.push(['pin', S.address, 'https://maps.google.com/?q=' + encodeURIComponent(S.address)]);
  if (S.phone) rows.push(['tel', S.phone, 'tel:' + String(S.phone).replace(/[^\d+]/g, '')]);
  pg.replaceChildren(h('div', { class: 'app' },
    h('div', { class: 'cart-head' }, h('button', { class: 'pill', 'aria-label': 'رجوع', onclick: () => close(pg) }, '→'), h('h1', {}, 'عن ' + S.name)),
    S.about ? h('p', { class: 'about-txt' }, S.about) : null,
    S.lat != null && S.lng != null ? miniMap(S.lat, S.lng) : null,
    rows.length ? h('div', { class: 'about-info' }, rows.map(([k, text, href]) =>
      href ? h('a', { class: 'info-chip', href, target: k === 'tel' ? null : '_blank', rel: k === 'tel' ? null : 'noopener noreferrer' }, svg(ICON[k], 15), text)
        : h('span', { class: 'info-chip' }, svg(ICON[k], 15), text))) : null,
    h('div', { style: 'text-align:center;margin-top:18px' }, h('button', { class: 'btn', onclick: () => close(pg) }, 'العودة للقائمة'))));
  layer(pg);
}

function contactBar() {
  const links = [];
  if (S.whatsapp) links.push(['wa', socialLink.wa(S.whatsapp), 'واتساب']);
  if (S.instagram) links.push(['ig', socialLink.ig(S.instagram), 'إنستغرام']);
  if (S.facebook) links.push(['fb', socialLink.fb(S.facebook), 'فيسبوك']);
  if (S.phone) links.push(['tel', 'tel:' + String(S.phone).replace(/[^\d+]/g, ''), 'اتصال هاتفي']);
  const info = [];
  if (S.hours) info.push(['clock', 'ساعات العمل: ' + S.hours, null]);
  if (S.address) info.push(['pin', S.address, 'https://maps.google.com/?q=' + encodeURIComponent(S.address)]);
  if (!links.length && !info.length) return null;
  return h('div', { class: 'contact' },
    links.length ? h('div', { class: 'socials' }, links.map(([k, href, label]) => h('a', {
      class: 'social ' + k, href: href, 'aria-label': label, title: label,
      target: k === 'tel' ? null : '_blank', rel: k === 'tel' ? null : 'noopener noreferrer'
    }, svg(ICON[k], 22)))) : null,
    info.length ? h('div', { class: 'info-chips' }, info.map(([k, text, href]) =>
      href ? h('a', { class: 'info-chip', href: href, target: '_blank', rel: 'noopener noreferrer', title: text }, svg(ICON[k], 15), text)
        : h('span', { class: 'info-chip' }, svg(ICON[k], 15), text))) : null);
}

function applyTheme(t) {
  const root = document.documentElement;
  if (t === 'noir' || t === 'mint') root.dataset.theme = t; else root.removeAttribute('data-theme');
  const dark = t === 'noir';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', (dark ? '#141110' : (t === 'mint' ? '#F3F7F6' : S.color)) || '#C2410C');
  // أيقونة الموقع المخصصة من الإعدادات (تبويب تبويب المتصفح + أيقونة الشاشة الرئيسية)
  if (S.icon) {
    const set = (sel, attrs) => {
      let el = document.head.querySelector(sel);
      if (!el) { el = h('link', {}); document.head.append(el); }
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    };
    set('link[rel="icon"]', { rel: 'icon', href: S.icon, type: 'image/png' });
    set('link[rel="apple-touch-icon"]', { rel: 'apple-touch-icon', href: S.icon });
  }
}

function render() {
  document.title = S.name + ' · قائمة الطعام';
  const accent = S.themeAccent || S.color;
  document.documentElement.style.setProperty('--c', accent);
  // لون النص فوق البطاقات الملوّنة يتبع درجة اللون المختار من «المظهر»
  const dark = lum(accent) < 120;
  document.documentElement.style.setProperty('--on-c', dark ? '#F7F0E7' : '#1B1613');
  document.documentElement.style.setProperty('--on-c-inv', dark ? '#F7F0E7' : '#1B1613');
  applyTheme(S.theme);
  listEl = h('div', { class: 'list' }); barEl = h('div', { class: 'cartbar', 'aria-live': 'polite' });
  bannerEl = h('div', {});
  chipsEl = h('div', { class: 'chips', role: 'group', 'aria-label': 'الفئات' });
  searchEl = h('input', { class: 'search input', type: 'search', placeholder: 'ابحث عن طبق أو مكوّن...', 'aria-label': 'بحث في القائمة', oninput: e => { q = e.target.value.trim(); drawList(); } });
  const toolbar = h('div', { class: 'toolbar' },
    h('div', { class: 'search-wrap' }, h('span', { class: 'ico' }, svg(ICON.search, 18)), searchEl),
    chipsEl);
  window.addEventListener('scroll', () => toolbar.classList.toggle('stuck', window.scrollY > 8), { passive: true });

  const contact = contactBar();
  listEl.id = 'dm-list';
  root.replaceChildren(
    h('a', { class: 'skip', href: '#dm-list' }, 'تجاوز إلى قائمة الأطباق'),
    h('div', { class: 'app' },
    h('header', { class: 'resto-card' },
      h('div', { class: 'site-head' },
        h('div', { class: 'brand' },
          S.logo ? h('img', { class: 'logo', src: S.logo, alt: 'شعار ' + S.name }) : h('div', { class: 'monogram', 'aria-hidden': 'true' }, initial({ name: S.name })),
          h('div', {}, h('small', {}, 'مرحبا بك في'), h('h1', {}, S.name), S.tagline ? h('p', {}, S.tagline) : null)),
        h('div', { class: 'head-meta' },
          table ? h('span', { class: 'pill' }, svg(ICON.plate, 18), 'طاولة ' + table) : null,
          !S.ordersEnabled ? h('span', { class: 'pill' }, 'الطلبات متوقفة')
          : !shopOpen() ? h('span', { class: 'pill closed' }, '● مغلق الآن' + (S.openTime ? ' · يفتح ' + S.openTime : ''))
          : h('span', { class: 'pill beacon' }, '● الطلبات مفتوحة'),
          h('button', { class: 'pill track-pill', type: 'button', 'aria-label': 'تتبع طلبك', onclick: openTrackPage },
            svg(ICON.search, 14), 'تتبع طلبك'))),
      contact),
    bannerEl,
    h('div', { class: 'strips' }, ...drawStrips()),
    toolbar,
    listEl,
    h('footer', { class: 'footnote' },
      h('div', {}, '© ' + new Date().getFullYear() + ' ' + S.name + ' · جميع الحقوق محفوظة'),
      S.tagline ? h('small', {}, S.tagline) : null),
    barEl));
  chips(); drawList(); drawBar();
  checkLastOrder();
}

/* ---------- dish sheet ---------- */
function openSheet(d) {
  let n = 1;
  const canOrder = S.ordersEnabled && d.available && shopOpen();
  const groups = d.options || [];
  const sel = {};
  for (const g of groups) sel[g.id] = g.type === 'many' ? [] : (g.choices[0] ? g.choices[0].id : null);
  const chosen = () => groups.flatMap(g => g.type === 'many' ? sel[g.id] : (sel[g.id] ? [sel[g.id]] : []));
  const unit = () => unitOf(d, chosen());
  const qtyEl = h('span', {}, '1');
  const addBtn = h('button', { class: 'btn', onclick: () => { add(d.id, chosen(), n); toast('أُضيف إلى طلبك'); close(ov); } });
  const upd = () => { qtyEl.textContent = n; addBtn.textContent = 'أضف إلى الطلب' + (S.showPrices ? ' · ' + money(unit() * n) : ''); };
  const optEls = groups.map(g => {
    if (g.type === 'one') return h('div', { class: 'optgrp' },
      h('div', { class: 'optgrp-t' }, h('small', {}, 'اختر واحداً'), h('b', {}, g.name)),
      h('div', { class: 'pills' }, g.choices.map(c => h('button', { type: 'button', class: 'pill-opt', 'data-val': c.id, 'aria-pressed': String(sel[g.id] === c.id),
        onclick: e => { sel[g.id] = c.id; e.currentTarget.parentElement.querySelectorAll('.pill-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.val === sel[g.id]))); upd(); } },
        c.name + (c.price ? ' · +' + money(c.price) : '')))));
    return h('div', { class: 'optgrp' },
      h('div', { class: 'optgrp-t' }, h('small', {}, 'اختياري'), h('b', {}, g.name)),
      h('div', { class: 'checks' }, g.choices.map(c => h('button', { type: 'button', class: 'check-opt', 'aria-pressed': String(sel[g.id].includes(c.id)),
        onclick: e => { const arr = sel[g.id]; const i = arr.indexOf(c.id); if (i < 0) arr.push(c.id); else arr.splice(i, 1); e.currentTarget.setAttribute('aria-pressed', String(arr.includes(c.id))); upd(); } },
        h('span', { class: 'bx', 'aria-hidden': 'true' }), c.name + (c.price ? ' · +' + money(c.price) : '')))));
  });
  const closedMsg = S.ordersEnabled && d.available && !shopOpen()
    ? h('p', { class: 'tag' }, 'المطعم مغلق حاليا' + (S.openTime ? ' — يفتح الساعة ' + S.openTime : '.')) : null;
  const ov = h('div', { class: 'overlay', onclick: e => { if (e.target === ov) close(ov); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': d.name },
      h('div', { class: 'grip' }),
      h('div', { class: 'hero', style: imgStyle(d) }, d.image ? null : h('span', { class: 'ph' }, initial(d)),
        h('button', { class: 'close', 'aria-label': 'إغلاق', onclick: () => close(ov) }, '✕')),
      h('div', { class: 'row' }, h('h2', {}, d.name),
        d.available ? h('span', { class: 'price', style: 'font-size:20px' }, S.showPrices && isOffer(d) ? h('del', {}, money(d.oldPrice)) : null, groups.length ? money(d.price) + (S.showPrices ? '+' : '') : money(d.price)) : h('span', { class: 'tag' }, 'غير متوفر')),
      d.desc ? h('p', { class: 'muted', style: 'margin:0;line-height:1.8' }, d.desc) : null,
      optEls,
      (d.ingredients || []).length ? h('div', { class: 'tags' }, d.ingredients.map(i => h('span', {}, i))) : null,
      canOrder ? h('div', { class: 'sheet-actions' },
        h('div', { class: 'qty' },
          h('button', { 'aria-label': 'زيادة الكمية', onclick: () => { n = Math.min(50, n + 1); upd(); } }, '+'),
          qtyEl,
          h('button', { 'aria-label': 'إنقاص الكمية', onclick: () => { n = Math.max(1, n - 1); upd(); } }, '−')),
        addBtn) : (d.available ? null : h('p', { class: 'tag' }, 'هذا الطبق غير متوفر حاليا.')),
      closedMsg,
      S.orderNote ? h('p', { class: 'muted', style: 'margin:0;font-size:13px' }, S.orderNote) : null));
  upd(); layer(ov); ov.querySelector('.close').focus();
}

/* ---------- cart ---------- */
/* ---------- location picker ---------- */
const geoFallback = (lat, lng) => 'خط العرض ' + lat.toFixed(5) + '، خط الطول ' + lng.toFixed(5);
async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch('/api/geo/reverse?lat=' + lat + '&lon=' + lng, { cache: 'no-store' });
    if (!r.ok) return '';
    return String(((await r.json()) || {}).label || '').trim();
  } catch { return ''; }
}
function getPosition() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('جهازك لا يدعم تحديد الموقع'));
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lng: p.coords.longitude }),
      e => rej(new Error(e.code === 1 ? 'تم رفض الوصول إلى الموقع. اسمح به من إعدادات المتصفح أو اختر الموقع من الخريطة.' : 'تعذر تحديد موقعك الآن، جرّب الاختيار من الخريطة.')),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  });
}
function openLocSheet(apply) {
  const note = h('p', { class: 'sheet-note', role: 'alert' });
  const gpsSub = h('span', { class: 'muted' }, 'تحديد تلقائي عبر GPS');
  const gps = h('button', { class: 'opt', type: 'button', onclick: () => runGps() },
    h('span', { class: 'opt-ic' }, svg(ICON.gps, 22)),
    h('span', { class: 'opt-tx' }, h('strong', {}, 'إرسال موقعي الحالي'), gpsSub));
  const map = h('button', { class: 'opt', type: 'button', onclick: () => {
    close(sheet);
    MapPicker.open({ start: checkout.geo, onPick: async g => {
      const label = await reverseGeocode(g.lat, g.lng);
      apply({ lat: g.lat, lng: g.lng, label: label || geoFallback(g.lat, g.lng) });
    } });
  } },
    h('span', { class: 'opt-ic' }, svg(ICON.map, 22)),
    h('span', { class: 'opt-tx' }, h('strong', {}, 'اختيار من الخريطة'), h('span', { class: 'muted' }, 'حرّك الخريطة وحدّد النقطة بدقة')));
  const sheet = h('div', { class: 'overlay', onclick: e => { if (e.target === sheet) close(sheet); } },
    h('div', { class: 'sheet small', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'تحديد الموقع' },
      h('div', { class: 'grip' }),
      h('div', { class: 'sheet-head' }, h('h2', {}, 'تحديد الموقع'),
        h('button', { class: 'pill', type: 'button', 'aria-label': 'إغلاق', onclick: () => close(sheet) }, '×')),
      gps, map, note,
      h('p', { class: 'muted', style: 'font-size:12px;margin:2px 2px 0' }, 'يُستخدم موقعك فقط لكتابة عنوان التوصيل، ولا يُحفظ إلا مع الطلب.')));
  async function runGps() {
    note.textContent = ''; gps.disabled = true; gpsSub.textContent = 'جارٍ تحديد موقعك…';
    try {
      const p = await getPosition();
      const label = await reverseGeocode(p.lat, p.lng);
      close(sheet);
      apply({ lat: p.lat, lng: p.lng, label: label || geoFallback(p.lat, p.lng) });
    } catch (e) {
      note.textContent = e.message || 'تعذر تحديد الموقع';
    } finally { gps.disabled = false; gpsSub.textContent = 'تحديد تلقائي عبر GPS'; }
  }
  layer(sheet);
}
function openCart() {
  const pg = h('div', { class: 'page', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'سلة الطلب' });
  let noteText = '';
  const paint = done => {
    const ls = lines();
    if (done) {
      pg.replaceChildren(h('div', { class: 'app' }, successView(done, pg)));
      return;
    }
    if (!ls.length) {
      pg.replaceChildren(h('div', { class: 'app' },
        h('div', { class: 'cart-head' }, h('button', { class: 'pill', 'aria-label': 'رجوع', onclick: () => close(pg) }, '→'), h('h1', {}, 'طلبي')),
        h('p', { class: 'empty' }, h('span', { class: 'big' }, svg(ICON.cart, 40)), h('span', {}, 'السلة فارغة.'),
          h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn', onclick: () => close(pg) }, 'تصفح القائمة')))));
      return;
    }
    const note = h('textarea', { class: 'input', placeholder: 'ملاحظات للمطبخ (اختياري)', 'aria-label': 'ملاحظات للمطبخ', maxlength: '300', oninput: e => { noteText = e.target.value; } }, noteText);
    const err = h('div', { class: 'err', role: 'alert' });
    const subtitle = () => (checkout.type === 'delivery' ? ' · توصيل' : table ? ' · طاولة ' + table : ' · على الطاولة');
    const headSub = h('span', { class: 'cart-sub' }, subtitle());
    const nameIn = h('input', { class: 'input', type: 'text', value: checkout.name, maxlength: '60', placeholder: 'اسمك', 'aria-label': 'الاسم', autocomplete: 'name', oninput: e => { checkout.name = e.target.value; saveCheckout(); } });
    const addrIn = h('input', { class: 'input', id: 'dm-addr', type: 'text', value: checkout.address, maxlength: '300', placeholder: 'الحي، الشارع، رقم المنزل…', 'aria-label': 'عنوان التوصيل', autocomplete: 'street-address', oninput: e => { checkout.address = e.target.value; saveCheckout(); } });
    const nameField = h('label', { class: 'field' }, 'الاسم', nameIn);
    const phoneIn = h('input', { class: 'input tel', type: 'tel', inputmode: 'tel', dir: 'ltr', value: checkout.phone, maxlength: '20', placeholder: '06 12 34 56 78', 'aria-label': 'رقم الهاتف', autocomplete: 'tel', oninput: e => { checkout.phone = e.target.value; saveCheckout(); } });
    const phoneField = h('label', { class: 'field' }, 'رقم الهاتف', phoneIn);
    const locBtn = h('button', { class: 'loc-btn', type: 'button', 'aria-label': 'إرسال موقعي الحالي أو اختياره من الخريطة', title: 'تحديد الموقع', onclick: () => openLocSheet(applyGeo) }, svg(ICON.pin, 18));
    const locState = h('div', { class: 'loc-state', hidden: !checkout.geo }, svg(ICON.gps, 13),
      h('span', {}, 'تم تحديد الموقع'), h('button', { class: 'linkish', type: 'button', onclick: () => { checkout.geo = null; saveCheckout(); paintLoc(); } }, 'مسح'));
    const addrField = h('div', { class: 'field', hidden: checkout.type !== 'delivery' },
      h('label', { class: 'field-lbl', for: 'dm-addr' }, 'عنوان التوصيل'),
      h('div', { class: 'input-wrap' }, addrIn, locBtn), locState);
    function paintLoc() { locState.hidden = !checkout.geo; }
    function applyGeo(g) {
      checkout.address = String(g.label || '').slice(0, 300);
      addrIn.value = checkout.address;
      checkout.geo = { lat: Math.round(g.lat * 1e6) / 1e6, lng: Math.round(g.lng * 1e6) / 1e6 };
      saveCheckout(); paintLoc(); err.textContent = '';
      if (checkout.type !== 'delivery') setType('delivery');
    }
    const setType = k => {
      checkout.type = k; saveCheckout(); headSub.textContent = subtitle();
      segBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === k)));
      addrField.hidden = k !== 'delivery'; paintLoc(); refreshTotals();
      (k === 'delivery' ? (checkout.phone.replace(/[^0-9]/g, '') ? addrIn : phoneIn) : nameIn).focus();
    };
    const segBtns = [['dinein', 'على الطاولة', ICON.plate], ['delivery', 'توصيل', ICON.scooter]].map(([k, label, icon]) => h('button', {
      type: 'button', class: 'seg-btn', 'data-t': k, 'aria-pressed': String(checkout.type === k),
      onclick: () => setType(k)
    }, svg(icon, 18), label));
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'طريقة الطلب' }, segBtns);
    const payOptions = String(S.payments || '').split('·').map(x => x.trim()).filter(Boolean);
    if (payOptions.length && !payOptions.includes(checkout.payment)) { checkout.payment = payOptions[0]; }
    const payBtns = payOptions.map(p => h('button', {
      type: 'button', class: 'seg-btn', 'aria-pressed': String(checkout.payment === p),
      onclick: () => { checkout.payment = p; saveCheckout(); payBtns.forEach(b => b.setAttribute('aria-pressed', String(b.textContent === p))); }
    }, p));
    const payField = payOptions.length ? h('div', { class: 'field' },
      h('div', { class: 'field-lbl' }, 'طريقة الدفع'), h('div', { class: 'pay-opts' }, payBtns)) : null;
    const feeOf = () => (checkout.type === 'delivery' ? Math.max(0, Number(S.deliveryFee) || 0) : 0);
    const grand = () => total() + feeOf();
    const totalsEl = h('div', { class: 'price-lines' });
    const minHint = h('p', { class: 'min-hint', hidden: '' });
    const refreshTotals = () => {
      if (!S.showPrices) { totalsEl.replaceChildren(); minHint.hidden = true; return; }
      totalsEl.replaceChildren(
        h('div', { class: 'line' }, h('span', {}, 'المجموع الفرعي'), h('span', {}, money(total()))),
        feeOf() ? h('div', { class: 'line' }, h('span', {}, 'رسوم التوصيل'), h('span', {}, money(feeOf()))) : null,
        h('div', { class: 'total' }, h('span', {}, 'الإجمالي'), h('span', {}, money(grand()))),
        (() => { const e = estPrep(); return e ? h('div', { class: 'prep' }, '⏱ جاهز خلال ' + e[0] + '–' + e[1] + ' دقيقة') : (S.prepTime ? h('div', { class: 'prep' }, '⏱ مدة التحضير: ' + S.prepTime) : null); })());
      const min = checkout.type === 'delivery' ? (Number(S.minOrder) || 0) : 0;
      const short = min > 0 && total() < min;
      minHint.hidden = !short;
      if (short) minHint.textContent = 'الحد الأدنى للتوصيل ' + min + ' ' + (S.currency || '') + ' — أضف ' + (min - total()).toFixed(2) + ' ' + (S.currency || '');
    };
    refreshTotals();
    const send = h('button', { class: 'btn', style: 'width:100%;min-height:56px', onclick: async () => {
      send.disabled = true; err.textContent = '';
      const isDelivery = checkout.type === 'delivery';
      const phone = checkout.phone.replace(/[^0-9]/g, '');
      if (phone.length > 15) { err.textContent = 'رقم الهاتف طويل جدا'; send.disabled = false; phoneIn.focus(); return; }
      if (phone && phone.length < 8) { err.textContent = 'أدخل رقم هاتف صحيح'; send.disabled = false; phoneIn.focus(); return; }
      if (isDelivery && !phone) { err.textContent = 'أدخل رقم الهاتف للتوصيل'; send.disabled = false; phoneIn.focus(); return; }
      if (isDelivery && checkout.address.trim().length < 5) { err.textContent = 'أدخل عنوان التوصيل كاملا'; send.disabled = false; addrIn.focus(); return; }
      const min = isDelivery ? (Number(S.minOrder) || 0) : 0;
      if (min > 0 && total() < min) { err.textContent = 'الحد الأدنى للتوصيل هو ' + min + ' ' + (S.currency || ''); send.disabled = false; return; }
      if (payOptions.length && !checkout.payment) { err.textContent = 'اختر طريقة الدفع'; send.disabled = false; return; }
      try {
        const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          type: checkout.type, table: isDelivery ? '' : table, name: checkout.name.trim(), phone, address: isDelivery ? checkout.address.trim() : '',
          lat: checkout.geo ? checkout.geo.lat : null, lng: checkout.geo ? checkout.geo.lng : null,
          payment: checkout.payment || '', note: noteText, items: ls.map(x => ({ id: x.d.id, qty: x.l.qty, sel: x.l.sel }))
        }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'تعذر إرسال الطلب');
        cart = []; saveCart();
        try { localStorage.setItem(LAST_KEY, JSON.stringify({ id: j.id, at: j.createdAt || new Date().toISOString() })); } catch {}
        paint(j);
      } catch (e) { err.textContent = e.message || 'تعذر إرسال الطلب'; send.disabled = false; }
    } }, 'تأكيد الطلب');
    const items = ls.map(x => h('div', { class: 'item' },
      thumb(x.d),
      h('div', { class: 'body' }, h('strong', {}, x.d.name),
        x.l.sel.length ? h('small', { class: 'muted', style: 'font-size:12px;display:block' }, (x.l.sel.map(cid => { for (const g of x.d.options || []) for (const c of g.choices) if (c.id === cid) return c.name; return ''; }).filter(Boolean).join(' · '))) : null,
        h('div', { class: 'price' }, money(unitOf(x.d, x.l.sel)))),
      h('div', { class: 'qty' },
        h('button', { 'aria-label': 'إنقاص ' + x.d.name, onclick: () => { add(x.d.id, x.l.sel, -1); paint(); } }, '−'),
        h('span', {}, x.l.qty),
        h('button', { 'aria-label': 'زيادة ' + x.d.name, onclick: () => { add(x.d.id, x.l.sel, 1); paint(); } }, '+'))));
    pg.replaceChildren(h('div', { class: 'app has-summary' },
      h('div', { class: 'cart-head' }, h('button', { class: 'pill', 'aria-label': 'رجوع', onclick: () => close(pg) }, '→'),
        h('h1', {}, 'طلبي', headSub), h('span', { class: 'muted', style: 'margin-inline-start:auto' }, count() + ' عنصر')),
      h('div', { class: 'cart-grid with-summary' },
        h('div', { class: 'form', style: 'display:flex;flex-direction:column;gap:12px' }, items,
          h('section', { class: 'checkout-box' },
            h('div', { class: 'checkout-title' }, 'طريقة الطلب'), seg, nameField, phoneField, addrField, payField),
          h('div', {}, h('label', { class: 'muted', style: 'font-size:13px;display:block;margin-bottom:6px' }, 'ملاحظات'), note),
          S.orderNote ? h('p', { class: 'muted', style: 'margin:0;font-size:13px' }, S.orderNote) : null),
        h('div', { class: 'foot' }, h('div', { class: 'inner' },
          totalsEl, minHint, err, send)))));
  };
  drawBar();
  paint(); layer(pg);
  const stop = () => { clearInterval(pollTimer); pollTimer = null; };
  const base = pg._cleanup; pg._cleanup = () => { stop(); base(); };
  pg.querySelector('.pill')?.focus();
  return pg;
}
function successView(j, pg) {
  const code = String(j.id || '').slice(-6).toUpperCase();
  const st = STATUS[j.status] || STATUS.new;
  const typeLabel = j.type === 'delivery' ? 'توصيل' : 'على الطاولة' + (j.table ? ' · طاولة ' + j.table : '');
  const pollHint = h('div', { class: 'poll-hint' }, 'يتحدّث تلقائيًا كل 10 ثوانٍ');
  const errBox = h('div', { class: 'err' });
  const track = h('div', { class: 'track' },
    h('div', { class: 'row' }, h('span', { class: 'muted' }, 'رقم الطلب'), h('span', { class: 'code' }, '#' + code)),
    h('div', { class: 'row' }, h('span', { class: 'muted' }, 'الحالة'), h('strong', { class: 'st' }, st.label)),
    h('div', { class: 'steps' }, [1, 2, 3, 4].map(i => h('i', { class: i <= st.step ? 'on' : '' }))),
    pollHint,
    h('div', { class: 'row' }, h('span', { class: 'muted' }, 'نوع الطلب'), h('span', {}, typeLabel)),
    j.name ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'الاسم'), h('span', {}, j.name)) : null,
    j.phone ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'الهاتف'), h('a', { class: 'tel', href: 'tel:' + j.phone, dir: 'ltr' }, j.phone)) : null,
    j.lat != null && j.lng != null ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'الموقع'), h('a', { class: 'map-link', href: 'https://www.google.com/maps?q=' + j.lat + ',' + j.lng, target: '_blank', rel: 'noopener' }, 'عرض على الخريطة')) : null,
    j.address ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'العنوان'), h('span', { style: 'text-align:end;max-width:70%' }, j.address)) : null,
    S.showPrices && j.subtotal != null ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'المجموع الفرعي'), h('span', {}, money(j.subtotal))) : null,
    S.showPrices && j.deliveryFee ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'رسوم التوصيل'), h('span', {}, money(j.deliveryFee))) : null,
    S.showPrices && j.total != null ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'الإجمالي'), h('strong', {}, money(j.total))) : null,
    Array.isArray(j.eta) ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'الوقت المتوقع'), h('strong', {}, '⏱ ' + j.eta[0] + '–' + j.eta[1] + ' دقيقة')) : null,
    j.payment ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'الدفع'), h('span', {}, j.payment)) : null);
  const cancelBtn = j.canCancel ? h('button', { class: 'btn ghost cancel-btn', onclick: async e => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'جارٍ الإلغاء…'; errBox.textContent = '';
    try {
      const r = await fetch('/api/order/' + encodeURIComponent(j.id) + '/cancel', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'تعذر إلغاء الطلب');
      const s2 = STATUS.canceled;
      track.querySelector('.st').textContent = s2.label;
      [...track.querySelectorAll('.steps i')].forEach((el, i) => { el.className = i + 1 <= s2.step ? 'on' : ''; });
      pollHint.textContent = 'تم إلغاء الطلب.';
      clearInterval(pollTimer); pollTimer = null;
      try { localStorage.removeItem(LAST_KEY); } catch {}
      b.remove();
      toast('تم إلغاء طلبك');
    } catch (err) { errBox.textContent = err.message; b.disabled = false; b.textContent = 'إلغاء الطلب'; }
  } }, 'إلغاء الطلب') : null;
  const done = h('div', { class: 'done' },
    h('div', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
    h('h1', {}, 'تم إرسال طلبك'),
    h('p', { class: 'muted', style: 'margin:0' }, 'سيصلك الطلب في أقرب وقت. يمكنك متابعة حالته أدناه.'),
    track, errBox,
    h('div', { class: 'done-actions' },
      cancelBtn,
      h('button', { class: 'btn', onclick: () => close(pg) }, 'العودة للقائمة')));
  // live status
  clearInterval(pollTimer); pollTimer = null;
  if (j.id) {
    let tries = 0;
    const tick = async () => {
      if (document.hidden) return;
      if (++tries > 120) { pollHint.textContent = 'توقف التحديث التلقائي — أعد فتح الصفحة للمتابعة.'; clearInterval(pollTimer); pollTimer = null; return; }
      try {
        const r = await fetch('/api/order/' + encodeURIComponent(j.id), { cache: 'no-store' });
        if (!r.ok) return;
        const o = await r.json();
        const s2 = STATUS[o.status] || STATUS.new;
        track.querySelector('.st').textContent = s2.label;
        [...track.querySelectorAll('.steps i')].forEach((el, i) => { el.className = i + 1 <= s2.step ? 'on' : ''; });
        if (o.status === 'done' || o.status === 'canceled') {
          clearInterval(pollTimer); pollTimer = null;
          pollHint.textContent = o.status === 'done' ? 'تم تقديم طلبك، بالهناء والشفاء.' : 'تم إلغاء الطلب.';
          cancelBtn && cancelBtn.remove();
        } else if (o.canCancel === false && cancelBtn) { cancelBtn.remove(); }
      } catch {}
    };
    pollTimer = setInterval(tick, 10000);
  }
  return done;
}

/* ---------- زر تتبع الطلب ---------- */
function showTrack(o) {
  const pg = h('div', { class: 'page', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'متابعة الطلب' });
  pg.replaceChildren(h('div', { class: 'app' }, successView(o, pg)));
  layer(pg);
  const base = pg._cleanup; pg._cleanup = () => { clearInterval(pollTimer); pollTimer = null; base(); };
}
function showTrackForm() {
  const inp = h('input', { class: 'input', inputmode: 'text', maxlength: '6', placeholder: 'مثال: 4F2K9A', 'aria-label': 'رقم الطلب', dir: 'ltr', autocomplete: 'off' });
  const err = h('div', { class: 'err', role: 'alert' });
  const btn = h('button', { class: 'btn', type: 'button' }, 'تتبع الطلب');
  const go = async () => {
    const code = inp.value.trim().toUpperCase();
    if (code.length < 4) { err.textContent = 'أدخل رقم طلبك كاملاً (6 خانات)'; return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'جارٍ البحث…';
    try {
      const r = await fetch('/api/order-code?code=' + encodeURIComponent(code), { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'لم نجد طلباً بهذا الرقم');
      showTrack(j);
    } catch (e) { err.textContent = e.message; btn.disabled = false; btn.textContent = 'تتبع الطلب'; }
  };
  btn.addEventListener('click', go);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  const pg = h('div', { class: 'page', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'تتبع الطلب' });
  pg.replaceChildren(h('div', { class: 'app' },
    h('div', { class: 'cart-head' }, h('button', { class: 'pill', 'aria-label': 'رجوع', onclick: () => close(pg) }, '→'), h('h1', {}, 'تتبع طلبك')),
    h('p', { class: 'muted', style: 'margin:0' }, 'أدخل رقم طلبك الذي ظهر لك بعد إرسال الطلب (6 خانات).'),
    h('div', { class: 'checkout-box form' }, inp, err, btn),
    h('div', { style: 'text-align:center;margin-top:16px' }, h('button', { class: 'btn ghost', onclick: () => close(pg) }, 'العودة للقائمة'))));
  layer(pg);
  inp.focus();
}
async function openTrackPage() {
  let last = null;
  try { last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch {}
  if (last && last.id) {
    try {
      const r = await fetch('/api/order/' + encodeURIComponent(last.id), { cache: 'no-store' });
      if (r.ok) {
        const o = await r.json();
        if (o.status !== 'done' && o.status !== 'canceled') return showTrack(o);
      }
    } catch {}
  }
  showTrackForm();
}

/* ---------- last order banner ---------- */
async function checkLastOrder() {
  let last = null;
  try { last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch {}
  if (!last || !last.id) return;
  try {
    const r = await fetch('/api/order/' + encodeURIComponent(last.id), { cache: 'no-store' });
    if (!r.ok) { localStorage.removeItem(LAST_KEY); return; }
    const o = await r.json();
    if (o.status === 'done' || o.status === 'canceled') { localStorage.removeItem(LAST_KEY); return; }
    const s2 = STATUS[o.status] || STATUS.new;
    bannerEl.replaceChildren(h('div', { class: 'banner' },
      h('span', {}, 'طلبك #' + String(o.id).slice(-6).toUpperCase() + ' — ' + s2.label),
      h('button', { onclick: () => { const pg = h('div', { class: 'page', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'متابعة الطلب' }); pg.replaceChildren(h('div', { class: 'app' }, successView(o, pg))); layer(pg); const base = pg._cleanup; pg._cleanup = () => { clearInterval(pollTimer); pollTimer = null; base(); }; } }, 'تتبع الطلب')));
  } catch {}
}

/* ---------- boot ---------- */
function skeleton() {
  root.replaceChildren(h('div', { class: 'app', 'aria-busy': 'true', 'aria-label': 'جاري التحميل' },
    h('div', { class: 'skeleton', style: 'height:64px;margin:20px 0 16px' }),
    h('div', { class: 'skeleton', style: 'height:46px;margin-bottom:16px' }),
    h('div', { class: 'skeleton', style: 'height:44px;margin-bottom:16px;width:70%' }),
    [1, 2, 3, 4].map(() => h('div', { class: 'skeleton sk-card' }))));
}
async function load() {
  skeleton();
  try {
    const r = await fetch('/api/menu', { cache: 'no-store' });
    if (!r.ok) throw new Error();
    const m = await r.json();
    menu = { categories: m.categories || [], dishes: (m.dishes || []).map(d => ({ ...d, ingredients: d.ingredients || [] })), stats: m.stats || { topIds: [] } };
    S = Object.assign({ name: 'قائمة الطعام', currency: '', showPrices: true, ordersEnabled: true, layout: 'list', color: '#C2410C' }, m.settings || {});
    render();
  } catch {
    root.replaceChildren(h('div', { class: 'app' }, h('p', { class: 'empty' }, h('span', { class: 'big' }, svg(ICON.plate, 40)), h('span', {}, 'تعذر تحميل القائمة. تحقق من اتصالك.'),
      h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn', onclick: load }, 'إعادة المحاولة')))));
  }
}
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
