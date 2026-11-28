/* map-picker.js — خريطة OSM خفيفة مشتركة بين صفحة الزبون ولوحة التحكم (بدون مكتبات) */
(() => {
'use strict';
const NS = 'http://www.w3.org/2000/svg';
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
function svg(d, size = 18) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = d; return s;
}
const ICON = {
  pin: '<path d="M12 21s6.5-5.2 6.5-10a6.5 6.5 0 1 0-13 0C5.5 15.8 12 21 12 21Z"/><circle cx="12" cy="11" r="2.4"/>',
  gps: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>'
};
function getPosition() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('جهازك لا يدعم تحديد الموقع'));
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lng: p.coords.longitude }),
      e => rej(new Error(e.code === 1 ? 'تم رفض الوصول إلى الموقع. اسمح به من إعدادات المتصفح.' : 'تعذر تحديد موقعك الآن.')),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  });
}
function layer(el) {
  document.body.append(el);
  document.body.classList.add('locked');
  const esc = e => { if (e.key === 'Escape') close(el); };
  document.addEventListener('keydown', esc);
  el._cleanup = () => { el.remove(); document.removeEventListener('keydown', esc); if (!document.querySelector('.overlay,.page')) document.body.classList.remove('locked'); };
}
function close(el) { if (el && el._cleanup) { const c = el._cleanup; el._cleanup = null; c(); } }

function open({ start, onPick } = {}) {
  const TILE = 256, MIN_Z = 4, MAX_Z = 19;
  let center = start ? { lat: start.lat, lng: start.lng } : { lat: 31.7917, lng: -7.0926 };
  let z = start ? 16 : 6;
  const scaleAt = k => Math.pow(2, k);
  const lon2x = (lon, k) => ((lon + 180) / 360) * scaleAt(k);
  const lat2y = (lat, k) => {
    const r = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * scaleAt(k);
  };
  const x2lon = (x, k) => x / scaleAt(k) * 360 - 180;
  const y2lat = (y, k) => {
    const n = Math.PI - 2 * Math.PI * y / scaleAt(k);
    return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  };
  const tiles = h('div', { class: 'map-tiles' });
  const pin = h('div', { class: 'map-pin', 'aria-hidden': 'true' }, svg(ICON.pin, 36));
  const stage = h('div', { class: 'map', role: 'application', 'aria-label': 'خريطة اختيار الموقع' }, tiles, pin,
    h('a', { class: 'map-attr', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap'));
  const coords = h('span', { class: 'map-coords', dir: 'ltr' });
  const hint = h('p', { class: 'sheet-note', role: 'status' });
  const pool = new Map();
  let raf = 0, drag = null;
  const render = () => {
    const w = stage.clientWidth, ht = stage.clientHeight;
    if (!w || !ht) return;
    const cx = lon2x(center.lng, z) * TILE, cy = lat2y(center.lat, z) * TILE;
    const left = cx - w / 2, top = cy - ht / 2;
    const x0 = Math.floor(left / TILE), x1 = Math.floor((left + w) / TILE);
    const y0 = Math.floor(top / TILE), y1 = Math.floor((top + ht) / TILE);
    const total = scaleAt(z), need = new Set();
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= total) continue;
      const key = z + '/' + x + '/' + y;
      need.add(key);
      let img = pool.get(key);
      if (!img) {
        img = new Image(); img.className = 'tile'; img.alt = ''; img.decoding = 'async';
        img.src = 'https://tile.openstreetmap.org/' + z + '/' + (((x % total) + total) % total) + '/' + y + '.png';
        pool.set(key, img); tiles.append(img);
      }
      img.style.transform = 'translate3d(' + Math.round(x * TILE - left) + 'px,' + Math.round(y * TILE - top) + 'px,0)';
    }
    for (const [k, img] of pool) if (!need.has(k)) { img.remove(); pool.delete(k); }
    coords.textContent = center.lat.toFixed(5) + ', ' + center.lng.toFixed(5);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
  const zoomBy = d => { z = Math.max(MIN_Z, Math.min(MAX_Z, z + d)); schedule(); };
  stage.addEventListener('pointerdown', e => {
    if (e.button) return;
    drag = { x: e.clientX, y: e.clientY, px: lon2x(center.lng, z) * TILE, py: lat2y(center.lat, z) * TILE };
    stage.setPointerCapture(e.pointerId); stage.classList.add('dragging');
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    center = { lng: x2lon((drag.px - (e.clientX - drag.x)) / TILE, z), lat: y2lat((drag.py - (e.clientY - drag.y)) / TILE, z) };
    schedule();
  });
  const endDrag = () => { drag = null; stage.classList.remove('dragging'); };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('wheel', e => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  const gpsBtn = h('button', { class: 'map-ctl wide', type: 'button', onclick: async () => {
    gpsBtn.disabled = true;
    try { const p = await getPosition(); center = p; z = Math.max(z, 16); schedule(); hint.textContent = ''; }
    catch (e) { hint.textContent = e.message; }
    finally { gpsBtn.disabled = false; }
  } }, svg(ICON.gps, 16), 'موقعي');
  const ok = h('button', { class: 'btn', type: 'button', onclick: () => {
    ok.disabled = true;
    const lat = Math.round(center.lat * 1e6) / 1e6, lng = Math.round(center.lng * 1e6) / 1e6;
    close(sheet);
    onPick && onPick({ lat, lng });
  } }, 'تأكيد الموقع');
  const sheet = h('div', { class: 'overlay map-overlay', onclick: e => { if (e.target === sheet) close(sheet); } },
    h('div', { class: 'sheet map-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'اختيار الموقع من الخريطة' },
      h('div', { class: 'grip' }),
      h('div', { class: 'sheet-head' }, h('h2', {}, 'اختر الموقع'),
        h('button', { class: 'pill', type: 'button', 'aria-label': 'إغلاق', onclick: () => close(sheet) }, '×')),
      h('div', { class: 'map-wrap' }, stage,
        h('div', { class: 'map-ctl-stack' },
          h('button', { class: 'map-ctl', type: 'button', 'aria-label': 'تكبير', onclick: () => zoomBy(1) }, '+'),
          h('button', { class: 'map-ctl', type: 'button', 'aria-label': 'تصغير', onclick: () => zoomBy(-1) }, '−')),
        h('div', { class: 'map-ctl-stack end' }, gpsBtn)),
      hint,
      h('div', { class: 'map-foot' }, h('span', { class: 'muted', style: 'font-size:12px' }, 'الموقع المحدد: '), coords, ok)));
  layer(sheet);
  requestAnimationFrame(() => { render(); setTimeout(render, 250); });
}

window.MapPicker = { open, getPosition };
})();
