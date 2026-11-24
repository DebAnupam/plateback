const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let me = null;
let areas = {};
let mode = 'login';
let map = null;
let toastTimer = null;
let sse = null;

// Persistent UI filter state
let areaFilter = 'All';
let sortBy = 'expires';
let donorTab = 'all';
let adminQuery = '';

const LABEL = {
  available: 'Available',
  claimed: 'Claimed',
  picked: 'Picked up',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

const FOOD_PRESETS = [
  { label: '🍛 Rice, dal & veg', text: 'Rice, dal and mixed vegetables', servings: 35 },
  { label: '🫓 Chapati & curry', text: 'Chapati and curry', servings: 25 },
  { label: '🍱 Event buffet', text: 'Event buffet surplus meals', servings: 60 },
  { label: '🥐 Snacks & bread', text: 'Fresh snacks and packaged bread', servings: 20 },
];

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong');
  return d;
}

/* ---------- Theme Toggle ---------- */
function initTheme() {
  const saved = localStorage.getItem('plateback-theme');
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.dataset.theme = saved;
  }
  $('#theme-toggle').onclick = () => {
    const isDark = document.documentElement.dataset.theme === 'dark' ||
      (!document.documentElement.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const next = isDark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('plateback-theme', next);
  };
}

/* ---------- Spring Toast ---------- */
function toast(msg, kind = 'ok') {
  const t = $('#toast');
  clearTimeout(toastTimer);
  const icon = kind === 'err' ? '⚠️' : kind === 'celebrate' ? '🎉' : '✅';
  t.innerHTML = `<span>${icon}</span><span>${esc(msg)}</span>`;
  t.className = `show ${kind === 'err' ? 'err-toast' : ''}`;
  toastTimer = setTimeout(() => { t.className = ''; }, 2800);
}

/* ---------- Animated Number Counter ---------- */
function animateCount(el, to) {
  if (!el) return;
  const from = Number(el.dataset.val || 0);
  const target = Number(to || 0);
  el.dataset.val = String(target);
  if (from === target) { el.textContent = String(target); return; }
  const start = performance.now();
  const dur = 650;
  const step = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = String(Math.round(from + (target - from) * eased));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Celebration Confetti ---------- */
function burstConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = $('#confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#175c3c', '#4ecb87', '#e59a16', '#c43e29', '#fef3c7'];
  const pieces = Array.from({ length: 58 }, () => ({
    x: canvas.width * (0.3 + Math.random() * 0.4),
    y: canvas.height * 0.55,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 14 - 5,
    size: 6 + Math.random() * 6,
    rot: Math.random() * Math.PI * 2,
    vr: (Math.random() - 0.5) * 0.25,
    color: colors[Math.floor(Math.random() * colors.length)],
    life: 1,
  }));
  function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.42;
      p.vx *= 0.99;
      p.rot += p.vr;
      p.life -= 0.015;
      if (p.life <= 0) continue;
      alive = true;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }
    if (alive) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(tick);
}

/* ---------- Time & Freshness Helpers ---------- */
function leftInfo(expires, created) {
  const diffMin = Math.round((expires - Date.now()) / 60000);
  if (diffMin <= 0) return { text: 'Expired', pct: 0, state: 'urgent', mins: 0 };
  const totalMs = Math.max(3600000, expires - (created || expires - 3 * 3600000));
  const pct = Math.max(6, Math.min(100, Math.round(((expires - Date.now()) / totalMs) * 100)));
  const text = diffMin >= 60 ? `${Math.floor(diffMin / 60)}h ${diffMin % 60}m left` : `${diffMin} min left`;
  const state = diffMin <= 45 ? 'urgent' : diffMin <= 105 ? 'warn' : 'fresh';
  return { text, pct, state, mins: diffMin };
}

function freshnessHTML(l) {
  const info = leftInfo(l.expires, l.created);
  return `
    <div class="fresh-wrap" data-fresh-wrap data-expires="${l.expires}" data-created="${l.created || ''}">
      <div class="fresh-bar"><div class="fresh-fill ${info.state}" style="width:${info.pct}%"></div></div>
      <span class="time-txt ${info.state === 'urgent' ? 'urgent' : ''}">${info.text}</span>
    </div>`;
}

function refreshCountdowns() {
  $$('[data-fresh-wrap]').forEach((el) => {
    const exp = Number(el.dataset.expires);
    const cre = el.dataset.created ? Number(el.dataset.created) : undefined;
    const info = leftInfo(exp, cre);
    const fill = $('.fresh-fill', el);
    const txt = $('.time-txt', el);
    if (fill) {
      fill.style.width = `${info.pct}%`;
      fill.className = `fresh-fill ${info.state}`;
    }
    if (txt) {
      txt.textContent = info.text;
      txt.className = `time-txt ${info.state === 'urgent' ? 'urgent' : ''}`;
    }
  });
}

const pill = (s) => `<span class="pill ${esc(s)}">${esc(LABEL[s] || s)}</span>`;

function skeletons(n = 3) {
  return `<div class="card-list">${Array.from({ length: n }, () => '<div class="skeleton"></div>').join('')}</div>`;
}

/* ---------- Map Helpers ---------- */
const killMap = () => { if (map) { map.remove(); map = null; } };
function makeMap(id, center, zoom = 13) {
  killMap();
  if (typeof L === 'undefined') return null;
  map = L.map(id, { zoomControl: true }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors',
  }).addTo(map);
  return map;
}

function foodIcon(servings, urgent = false, active = false) {
  return L.divIcon({
    className: 'food-pin',
    iconSize: [0, 0],
    html: `<div class="pin-bubble ${urgent ? 'urgent' : ''} ${active ? 'active' : ''}">🍱 ${Number(servings)}</div>`,
  });
}

function dropIcon() {
  return L.divIcon({
    className: 'food-pin',
    iconSize: [0, 0],
    html: '<div class="drop-pin"></div>',
  });
}

/* ---------- Modal Helper ---------- */
function closeModal() { $('#modal-root').innerHTML = ''; }
function openConfirmClaim(listing, onConfirm) {
  const info = leftInfo(listing.expires, listing.created);
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="claim-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h3 id="modal-title">Claim this surplus meal?</h3>
        <div class="meta">Only one organisation can claim a listing. Confirm once you’re ready to pick it up.</div>
        <div class="modal-details">
          <div><strong>Food:</strong> ${esc(listing.food)}</div>
          <div><strong>Servings:</strong> ${Number(listing.servings)} meals</div>
          <div><strong>Donor:</strong> ${esc(listing.donor)}</div>
          <div><strong>Location:</strong> ${esc(listing.area)}${listing.address ? ', ' + esc(listing.address) : ''}</div>
          <div><strong>Window:</strong> <span class="${info.state === 'urgent' ? 'time-txt urgent' : ''}">${info.text}</span></div>
        </div>
        <div class="modal-actions">
          <button class="btn ghost" type="button" id="m-cancel">Not yet</button>
          <button class="btn" type="button" id="m-ok">Confirm claim</button>
        </div>
      </div>
    </div>`;
  $('#m-cancel').onclick = closeModal;
  $('#claim-backdrop').onclick = (e) => { if (e.target.id === 'claim-backdrop') closeModal(); };
  $('#m-ok').onclick = async () => {
    const btn = $('#m-ok');
    btn.disabled = true;
    btn.textContent = 'Claiming…';
    closeModal();
    await onConfirm();
  };
}

/* ---------- Stats & Guard ---------- */
async function stats() {
  try {
    const s = await api('/stats');
    animateCount($('#s-meals'), s.meals);
    animateCount($('#s-live'), s.live);
    animateCount($('#s-donors'), s.donors);
  } catch {}
}

async function guard(fn, okMsg, { celebrate = false, cardEl = null } = {}) {
  try {
    if (cardEl) cardEl.classList.add('leaving');
    await fn();
    if (celebrate) burstConfetti();
    if (okMsg) toast(okMsg, celebrate ? 'celebrate' : 'ok');
  } catch (e) {
    if (cardEl) cardEl.classList.remove('leaving');
    toast(e.message, 'err');
  }
  await render();
}

/* ---------- Auth / Landing View ---------- */
function authView() {
  const reg = mode === 'register';
  const areaNames = Object.keys(areas);
  $('#app').innerHTML = `
    <section class="hero-grid">
      <div class="hero-copy">
        <span class="eyebrow">✨ Real-time food rescue for Agartala</span>
        <h1>Good food shouldn’t go in the bin.</h1>
        <p class="hero-lead">Hostels, restaurants, and event halls share surplus meals in seconds. Verified NGOs and volunteers claim and deliver them before expiry.</p>
        <div class="flow-steps">
          <div class="flow-step" style="--i:0"><span class="step-num">1</span><div><strong>Post in 30 seconds</strong><span>Add servings, safety window, and drop a pickup pin on the map.</span></div></div>
          <div class="flow-step" style="--i:1"><span class="step-num">2</span><div><strong>Verified NGOs claim atomically</strong><span>Exact pickup addresses stay private until an admin approves the receiver.</span></div></div>
          <div class="flow-step" style="--i:2"><span class="step-num">3</span><div><strong>Track every meal rescued</strong><span>Live freshness countdowns and instant pickup confirmation.</span></div></div>
        </div>
        ${areaNames.length ? `<div class="area-ribbon">${areaNames.map((a, i) => `<span class="mini-tag" style="--i:${i}">📍 ${esc(a)}</span>`).join('')}</div>` : ''}
      </div>

      <div class="auth-panel">
        <div class="tabs" style="--tab-count:2;--tab-index:${reg ? 1 : 0}">
          <div class="tab-indicator"></div>
          <button type="button" class="${reg ? '' : 'active'}" data-m="login">Log in</button>
          <button type="button" class="${reg ? 'active' : ''}" data-m="register">Create account</button>
        </div>

        <form class="box" id="auth">
          ${reg ? `
            <label class="full">Name or organisation<input name="name" required minlength="2" placeholder="e.g. Netaji Hostel Mess"></label>
            <label>I am a
              <select name="role">
                <option value="donor">Donor (I have surplus food)</option>
                <option value="receiver">Receiver (NGO or volunteer)</option>
              </select>
            </label>
            <label>Phone<input name="phone" required inputmode="tel" minlength="10" placeholder="10-digit number"></label>
          ` : ''}
          <label class="full">Email<input name="email" type="email" required placeholder="you@example.com"></label>
          <label class="full">Password
            <div class="pw-wrap">
              <input name="password" type="password" required minlength="8" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="Minimum 8 characters">
              <button class="pw-eye" type="button" id="toggle-pw">Show</button>
            </div>
          </label>
          <div class="err full" id="err"></div>
          <button class="btn full" type="submit">${reg ? 'Create account' : 'Log in to Plateback'}</button>
        </form>

        ${!reg ? `
          <div class="demo-box">
            <div class="demo-title">Quick demo login (seeded accounts)</div>
            <div class="demo-chips">
              <button type="button" class="chip" data-demo="mess@demo.local" data-pw="demo12345">🍛 Donor</button>
              <button type="button" class="chip" data-demo="asha@demo.local" data-pw="demo12345">✅ Verified NGO</button>
              <button type="button" class="chip" data-demo="hands@demo.local" data-pw="demo12345">⏳ Pending NGO</button>
              <button type="button" class="chip" data-demo="admin@plateback.local" data-pw="admin12345">🛡️ Admin</button>
            </div>
          </div>
        ` : ''}
      </div>
    </section>`;

  $$('[data-m]', $('#app')).forEach((b) => {
    b.onclick = () => { mode = b.dataset.m; authView(); };
  });

  const pwBtn = $('#toggle-pw');
  if (pwBtn) {
    pwBtn.onclick = () => {
      const inp = $('[name=password]', $('#auth'));
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      pwBtn.textContent = show ? 'Hide' : 'Show';
    };
  }

  $$('[data-demo]', $('#app')).forEach((b) => {
    b.onclick = () => {
      $('[name=email]', $('#auth')).value = b.dataset.demo;
      $('[name=password]', $('#auth')).value = b.dataset.pw;
      $('#auth').requestSubmit();
    };
  });

  $('#auth').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('[type=submit]', e.target);
    btn.disabled = true;
    $('#err').textContent = '';
    try {
      me = (await api(reg ? '/register' : '/login', 'POST', Object.fromEntries(new FormData(e.target)))).user;
      toast(`Welcome${me.name ? ', ' + me.name : ''}!`);
      await render();
    } catch (er) {
      $('#err').textContent = er.message;
      btn.disabled = false;
    }
  };
}

/* ---------- Donor View ---------- */
function donorStepper(l) {
  const claimed = l.status === 'claimed' || l.status === 'picked';
  const picked = l.status === 'picked';
  if (l.status === 'cancelled' || l.status === 'expired') return '';
  return `
    <div class="stepper" aria-label="Listing progress">
      <span class="step-dot done">Posted</span>
      <span class="step-line ${claimed ? 'done' : ''}"></span>
      <span class="step-dot ${picked ? 'done' : claimed ? 'active' : ''}">${l.receiver ? 'Claimed by ' + esc(l.receiver) : 'Awaiting NGO'}</span>
      <span class="step-line ${picked ? 'done' : ''}"></span>
      <span class="step-dot ${picked ? 'done' : ''}">Picked up</span>
    </div>`;
}

async function donorView() {
  const mine = await api('/my/listings');
  const names = Object.keys(areas);
  const filtered = mine.filter((l) => {
    if (donorTab === 'active') return l.status === 'available' || l.status === 'claimed';
    if (donorTab === 'done') return l.status === 'picked' || l.status === 'expired' || l.status === 'cancelled';
    return true;
  });

  $('#app').innerHTML = `
    <div class="dash-grid">
      <div>
        <h2>🍲 Post surplus food</h2>
        <form class="box" id="post">
          <div class="full">
            <div class="hint" style="margin-bottom:6px">Quick presets</div>
            <div class="chip-row">
              ${FOOD_PRESETS.map((p, idx) => `<button type="button" class="chip" data-preset="${idx}">${p.label}</button>`).join('')}
            </div>
          </div>

          <label class="full">What food is it?
            <input name="food" required minlength="2" placeholder="e.g. Rice, dal and vegetables">
          </label>

          <label>Servings
            <input name="servings" type="number" min="1" max="1000" value="25" required>
            <div class="chip-row">
              ${[10, 25, 50, 100].map((n) => `<button type="button" class="chip" data-serv="${n}">${n}</button>`).join('')}
            </div>
          </label>

          <label>Safe for (hours)
            <input name="hours" type="number" min="0.5" max="12" step="0.5" value="3" required>
            <div class="chip-row">
              ${[1, 2, 3, 6].map((h) => `<button type="button" class="chip" data-hrs="${h}">${h}h</button>`).join('')}
            </div>
          </label>

          <label>Area
            <select name="area">${names.map((a) => `<option>${esc(a)}</option>`).join('')}</select>
          </label>

          <label>Pickup spot
            <input name="address" required placeholder="e.g. Kitchen back door">
          </label>

          <div class="full">
            <div class="hint" style="margin-bottom:6px">Click the map (or drag the pin) to mark the exact pickup location.</div>
            <div class="map-shell" style="margin-bottom:0">
              <button type="button" class="btn ghost sm map-overlay-btn" id="gps-btn">📍 Use my GPS</button>
              <div id="pick" class="map" style="height:260px"></div>
            </div>
          </div>

          <button class="btn full" type="submit">Share surplus listing</button>
        </form>
      </div>

      <div>
        <div class="toolbar" style="margin-top:26px">
          <h2 style="margin:0">📦 Your listings (${mine.length})</h2>
        </div>
        <div class="tabs" style="--tab-count:3;--tab-index:${donorTab === 'all' ? 0 : donorTab === 'active' ? 1 : 2}">
          <div class="tab-indicator"></div>
          <button type="button" class="${donorTab === 'all' ? 'active' : ''}" data-dtab="all">All</button>
          <button type="button" class="${donorTab === 'active' ? 'active' : ''}" data-dtab="active">Active</button>
          <button type="button" class="${donorTab === 'done' ? 'active' : ''}" data-dtab="done">History</button>
        </div>

        <div class="card-list">
          ${filtered.length ? filtered.map((l, i) => `
            <div class="card" style="--i:${i}" data-card-id="${l.id}">
              <div class="card-main">
                <h3>
                  <span>${esc(l.food)}</span>
                  <span class="servings-badge">${Number(l.servings)} servings</span>
                </h3>
                <div class="meta">📍 ${esc(l.area)} · ${esc(l.address)}</div>
                ${l.status === 'available' ? freshnessHTML(l) : ''}
                ${donorStepper(l)}
              </div>
              <div class="card-actions">
                ${pill(l.status)}
                ${l.status === 'available' ? `<button class="btn danger sm" data-cancel="${l.id}">Cancel</button>` : ''}
              </div>
            </div>
          `).join('') : '<div class="empty"><span class="empty-emoji">🌱</span>Nothing in this view yet. Share surplus food using the form!</div>'}
        </div>
      </div>
    </div>`;

  const sel = $('[name=area]');
  let pin = null;
  const m = makeMap('pick', areas[sel.value] || [23.8372, 91.2823], 14);
  const place = (ll) => {
    if (!m) return;
    if (pin) pin.setLatLng(ll);
    else pin = L.marker(ll, { icon: dropIcon(), draggable: true }).addTo(m);
  };
  if (m) {
    m.on('click', (e) => place(e.latlng));
    sel.onchange = () => {
      const c = areas[sel.value];
      if (c) m.flyTo(c, 15, { duration: 0.7 });
      if (pin) { m.removeLayer(pin); pin = null; }
    };
  }

  $('#gps-btn').onclick = () => {
    if (!navigator.geolocation) return toast('Geolocation not supported in this browser', 'err');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ll = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (m) m.flyTo(ll, 16, { duration: 0.8 });
        place(ll);
        toast('Pinned your current location');
      },
      () => toast('Could not access GPS location', 'err'),
      { timeout: 6000 }
    );
  };

  $$('[data-preset]').forEach((b) => {
    b.onclick = () => {
      const p = FOOD_PRESETS[Number(b.dataset.preset)];
      $('[name=food]').value = p.text;
      $('[name=servings]').value = p.servings;
      toast(`Filled preset: ${p.text}`);
    };
  });
  $$('[data-serv]').forEach((b) => { b.onclick = () => { $('[name=servings]').value = b.dataset.serv; }; });
  $$('[data-hrs]').forEach((b) => { b.onclick = () => { $('[name=hours]').value = b.dataset.hrs; }; });

  $$('[data-dtab]').forEach((b) => {
    b.onclick = () => { donorTab = b.dataset.dtab; donorView(); };
  });

  $('#post').onsubmit = (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    if (pin) {
      b.lat = pin.getLatLng().lat;
      b.lng = pin.getLatLng().lng;
    }
    guard(() => api('/listings', 'POST', b), 'Listing posted! Nearby NGOs notified.', { celebrate: true });
  };

  $$('[data-cancel]').forEach((b) => {
    b.onclick = () => guard(
      () => api(`/listings/${b.dataset.cancel}/cancel`, 'POST'),
      'Listing cancelled',
      { cardEl: b.closest('.card') }
    );
  });
}

/* ---------- Receiver View ---------- */
async function receiverView() {
  const [list, claims] = await Promise.all([api('/listings'), api('/my/claims')]);
  const pending = claims.filter((c) => c.status === 'claimed');
  const rescued = claims.filter((c) => c.status === 'picked');

  const uniqueAreas = ['All', ...new Set(list.map((l) => l.area))];
  if (!uniqueAreas.includes(areaFilter)) areaFilter = 'All';

  const visible = list
    .filter((l) => areaFilter === 'All' || l.area === areaFilter)
    .sort((a, b) => sortBy === 'servings' ? b.servings - a.servings : a.expires - b.expires);

  const urgentOne = list.find((l) => leftInfo(l.expires, l.created).mins <= 45);

  $('#app').innerHTML = `
    ${me.verified ? '' : `
      <div class="banner warn">
        <span class="banner-icon">🛡️</span>
        <div>
          <strong>Waiting for admin verification</strong>
          <p>You can browse live surplus listings on the map, but claiming and exact pickup addresses unlock as soon as an admin approves your NGO.</p>
        </div>
      </div>`}

    ${urgentOne ? `
      <div class="banner urgent">
        <span class="banner-icon">⏱️</span>
        <div>
          <strong>Urgent rescue needed in ${esc(urgentOne.area)}</strong>
          <p>${esc(urgentOne.food)} (${Number(urgentOne.servings)} servings) expires in ${leftInfo(urgentOne.expires, urgentOne.created).text}.</p>
        </div>
      </div>` : ''}

    <div class="toolbar">
      <h2 style="margin:0">🗺️ Available near you (${visible.length})</h2>
      <div class="chip-row">
        <button type="button" class="chip ${sortBy === 'expires' ? 'active' : ''}" data-sort="expires">⏱️ Expiring soonest</button>
        <button type="button" class="chip ${sortBy === 'servings' ? 'active' : ''}" data-sort="servings">🍱 Most servings</button>
      </div>
    </div>

    ${list.length ? `
      <div class="chip-row" style="margin-bottom:14px">
        ${uniqueAreas.map((a) => `<button type="button" class="chip ${areaFilter === a ? 'active' : ''}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}
      </div>` : ''}

    <div class="dash-grid">
      <div>
        <div class="map-shell">
          <div id="map" class="map"></div>
        </div>
      </div>

      <div class="card-list">
        ${visible.length ? visible.map((l, i) => {
          const info = leftInfo(l.expires, l.created);
          return `
            <div class="card ${info.state === 'urgent' ? 'urgent-card' : ''}" style="--i:${i}" data-listing-card="${l.id}">
              <div class="card-main">
                <h3>
                  <span>${esc(l.food)}</span>
                  <span class="servings-badge">${Number(l.servings)} servings</span>
                </h3>
                <div class="meta">🏠 ${esc(l.donor)} · 📍 ${esc(l.area)}${l.address ? ', ' + esc(l.address) : ''}</div>
                ${freshnessHTML(l)}
              </div>
              <div class="card-actions">
                <button class="btn" data-claim="${l.id}" ${me.verified ? '' : 'disabled'}>Claim</button>
              </div>
            </div>`;
        }).join('') : '<div class="empty"><span class="empty-emoji">🍽️</span>No surplus listings match right now. Live updates will appear automatically!</div>'}
      </div>
    </div>

    <h2>🚚 Your active pickups (${pending.length})</h2>
    <div class="card-list">
      ${pending.length ? pending.map((l, i) => {
        const hasCoords = Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng));
        const mapsUrl = hasCoords ? `https://www.google.com/maps/dir/?api=1&destination=${Number(l.lat)},${Number(l.lng)}` : '';
        return `
          <div class="card" style="--i:${i}">
            <div class="card-main">
              <h3><span>${esc(l.food)}</span><span class="servings-badge">${Number(l.servings)} servings</span></h3>
              <div class="meta">🏠 ${esc(l.donor)} · 📍 ${esc(l.area)}, ${esc(l.address)}</div>
              ${freshnessHTML(l)}
            </div>
            <div class="card-actions">
              ${mapsUrl ? `<a class="btn ghost sm" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">🧭 Directions</a>` : ''}
              <button class="btn" data-pick="${l.id}">Mark picked up</button>
            </div>
          </div>`;
      }).join('') : '<div class="empty"><span class="empty-emoji">🛵</span>No pending pickups. Claim a listing above to coordinate collection.</div>'}
    </div>

    ${rescued.length ? `
      <h2>🏆 Completed rescues (${rescued.length})</h2>
      <div class="card-list">
        ${rescued.slice(0, 6).map((l, i) => `
          <div class="card" style="--i:${i}">
            <div class="card-main">
              <h3><span>${esc(l.food)}</span><span class="servings-badge">${Number(l.servings)} meals</span></h3>
              <div class="meta">From ${esc(l.donor)} · ${esc(l.area)}</div>
            </div>
            ${pill('picked')}
          </div>`).join('')}
      </div>` : ''}
  `;

  const m = makeMap('map', Object.values(areas)[0] || [23.8372, 91.2823], 13);
  const markerMap = new Map();
  if (m) {
    const pts = visible.filter((l) => l.lat != null && l.lng != null).map((l) => {
      const urgent = leftInfo(l.expires, l.created).state === 'urgent';
      const mk = L.marker([l.lat, l.lng], { icon: foodIcon(l.servings, urgent, false) })
        .addTo(m)
        .bindPopup(`<b>${esc(l.food)}</b><br>${Number(l.servings)} servings · ${esc(l.area)}`);
      mk.on('click', () => {
        $$('.card.highlighted').forEach((c) => c.classList.remove('highlighted'));
        const card = $(`[data-listing-card="${l.id}"]`);
        if (card) {
          card.classList.add('highlighted');
          card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
      markerMap.set(l.id, { mk, l, urgent });
      return mk;
    });
    if (pts.length) m.fitBounds(L.featureGroup(pts).getBounds().pad(0.28), { maxZoom: 15 });
  }

  $$('[data-listing-card]').forEach((card) => {
    const id = Number(card.dataset.listingCard);
    const entry = markerMap.get(id);
    if (!entry || !m) return;
    card.onmouseenter = () => {
      entry.mk.setIcon(foodIcon(entry.l.servings, entry.urgent, true));
      m.panTo([entry.l.lat, entry.l.lng], { animate: true, duration: 0.45 });
    };
    card.onmouseleave = () => {
      entry.mk.setIcon(foodIcon(entry.l.servings, entry.urgent, false));
    };
  });

  $$('[data-area]').forEach((b) => { b.onclick = () => { areaFilter = b.dataset.area; receiverView(); }; });
  $$('[data-sort]').forEach((b) => { b.onclick = () => { sortBy = b.dataset.sort; receiverView(); }; });

  $$('[data-claim]').forEach((b) => {
    b.onclick = () => {
      const listing = visible.find((x) => x.id === Number(b.dataset.claim));
      if (!listing) return;
      openConfirmClaim(listing, () =>
        guard(() => api(`/listings/${listing.id}/claim`, 'POST'), 'Claimed! Head to the pickup spot before expiry.', {
          cardEl: b.closest('.card'),
        })
      );
    };
  });

  $$('[data-pick]').forEach((b) => {
    b.onclick = () => guard(
      () => api(`/listings/${b.dataset.pick}/pickup`, 'POST'),
      'Awesome! Meals marked as picked up.',
      { celebrate: true, cardEl: b.closest('.card') }
    );
  });
}

/* ---------- Admin View ---------- */
async function adminView() {
  killMap();
  const [users, listings] = await Promise.all([api('/admin/users'), api('/admin/listings')]);
  const pendingCount = users.filter((u) => !u.verified).length;
  const verifiedCount = users.filter((u) => u.verified).length;
  const activeCount = listings.filter((l) => l.status === 'available' || l.status === 'claimed').length;
  const rescuedMeals = listings.filter((l) => l.status === 'picked').reduce((s, l) => s + Number(l.servings || 0), 0);

  const q = adminQuery.trim().toLowerCase();
  const fUsers = q ? users.filter((u) => (u.name + u.email + u.phone).toLowerCase().includes(q)) : users;
  const fListings = q ? listings.filter((l) => (l.food + l.donor + l.area).toLowerCase().includes(q)) : listings;

  $('#app').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card" style="--i:0"><b>${pendingCount}</b><span>Pending NGOs</span></div>
      <div class="kpi-card" style="--i:1"><b>${verifiedCount}</b><span>Verified NGOs</span></div>
      <div class="kpi-card" style="--i:2"><b>${activeCount}</b><span>Active listings</span></div>
      <div class="kpi-card" style="--i:3"><b>${rescuedMeals}</b><span>Meals rescued</span></div>
    </div>

    <div class="toolbar">
      <h2 style="margin:0">🛡️ Receiver approvals</h2>
      <input id="admin-search" type="search" value="${esc(adminQuery)}" placeholder="Search NGOs, food, or donors…" style="max-width:280px">
    </div>

    <div class="card-list">
      ${fUsers.length ? fUsers.map((u, i) => `
        <div class="card" style="--i:${i}">
          <div class="card-main">
            <h3><span>${esc(u.name)}</span><span class="role-tag ${u.verified ? '' : 'pending'}">${u.verified ? 'Verified' : 'Pending review'}</span></h3>
            <div class="meta">✉️ ${esc(u.email)} · 📞 ${esc(u.phone)}</div>
          </div>
          <div class="card-actions">
            <button class="btn ${u.verified ? 'ghost' : ''}" data-ver="${u.id}" data-to="${u.verified ? 0 : 1}">${u.verified ? 'Revoke' : 'Approve NGO'}</button>
          </div>
        </div>`).join('') : '<div class="empty"><span class="empty-emoji">🔍</span>No matching receivers.</div>'}
    </div>

    <h2>📋 All listings (${fListings.length})</h2>
    <div class="card-list">
      ${fListings.length ? fListings.map((l, i) => `
        <div class="card" style="--i:${i}">
          <div class="card-main">
            <h3><span>${esc(l.food)}</span><span class="servings-badge">${Number(l.servings)} servings</span></h3>
            <div class="meta">🏠 ${esc(l.donor)} · 📍 ${esc(l.area)}${l.receiver ? ' · Claimed by ' + esc(l.receiver) : ''}</div>
          </div>
          <div class="card-actions">
            ${pill(l.status)}
            ${['available', 'claimed'].includes(l.status) ? `<button class="btn danger sm" data-del="${l.id}">Remove</button>` : ''}
          </div>
        </div>`).join('') : '<div class="empty"><span class="empty-emoji">📭</span>No matching listings.</div>'}
    </div>`;

  const searchEl = $('#admin-search');
  searchEl.oninput = (e) => {
    adminQuery = e.target.value;
    const pos = e.target.selectionStart;
    adminView().then(() => {
      const next = $('#admin-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
  };

  $$('[data-ver]').forEach((b) => {
    b.onclick = () => guard(
      () => api(`/admin/users/${b.dataset.ver}/verify`, 'POST', { verified: b.dataset.to === '1' }),
      b.dataset.to === '1' ? 'NGO approved!' : 'Verification revoked'
    );
  });

  $$('[data-del]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.armed !== '1') {
        b.dataset.armed = '1';
        b.textContent = 'Confirm remove?';
        setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Remove'; } }, 3000);
        return;
      }
      guard(() => api(`/admin/listings/${b.dataset.del}`, 'DELETE'), 'Listing removed', { cardEl: b.closest('.card') });
    };
  });
}

/* ---------- Header Identity & Render Loop ---------- */
function renderUserChip() {
  const who = $('#who');
  if (!me) { who.innerHTML = ''; return; }
  const initials = (me.name || 'U').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
  const pending = me.role === 'receiver' && !me.verified;
  who.innerHTML = `
    <span class="user-pill">
      <span class="avatar">${esc(initials)}</span>
      <span>${esc(me.name)}</span>
      <span class="role-tag ${pending ? 'pending' : ''}">${pending ? 'Pending NGO' : esc(me.role)}</span>
    </span>`;
}

async function render({ showSkeleton = false } = {}) {
  stats();
  renderUserChip();
  $('#logout').hidden = !me;
  if (!me) { killMap(); return authView(); }
  if (showSkeleton) $('#app').innerHTML = skeletons(3);
  try {
    await ({ donor: donorView, receiver: receiverView, admin: adminView }[me.role])();
  } catch (e) {
    if (/log in/i.test(e.message)) { me = null; renderUserChip(); $('#logout').hidden = true; authView(); }
    else toast(e.message, 'err');
  }
}

/* ---------- Live SSE Sync ---------- */
function connectEvents() {
  if (typeof EventSource === 'undefined') return;
  if (sse) sse.close();
  sse = new EventSource('/api/events');
  sse.addEventListener('update', () => {
    const chip = $('#live-chip');
    if (chip) {
      chip.classList.add('flash');
      setTimeout(() => chip.classList.remove('flash'), 900);
    }
    stats();
    if (me && !$('#modal-root').innerHTML) {
      // Avoid interrupting a donor actively typing in the post form
      const activeTag = document.activeElement?.tagName;
      if (me.role === 'donor' && (activeTag === 'INPUT' || activeTag === 'SELECT')) return;
      render();
    }
  });
}

$('#logout').onclick = async () => {
  await api('/logout', 'POST');
  me = null;
  toast('Logged out');
  render();
};

initTheme();
setInterval(refreshCountdowns, 15000);
(async () => {
  areas = await api('/areas');
  me = (await api('/me')).user;
  await render({ showSkeleton: Boolean(me) });
  connectEvents();
})();
