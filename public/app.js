const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let me = null;
let areas = {};
let mode = 'login';
let map = null;
let toastTimer = null;
let sse = null;
let deferredPrompt = null;

// Persistent UI filter & preference state
let areaFilter = 'All';
let dietFilter = 'All';
let sortBy = 'expires';
let donorTab = 'all';
let adminQuery = '';
let myCoords = null;
let lang = localStorage.getItem('plateback-lang') === 'bn' ? 'bn' : 'en';
let soundOn = localStorage.getItem('plateback-sound') !== 'off';
let notifications = [];
let unreadCount = 0;

const T = {
  en: {
    installBtn: 'Install',
    impactBtn: 'Impact',
    mealsSaved: 'meals saved',
    availableNow: 'available now',
    activeDonors: 'active donors',
    co2Saved: 'kg CO₂e avoided (est.)',
    certBtn: '🏅 My Certificate',
    backupBtn: '⬇️ Backup JSON',
    exportCsv: '⬇️ Export CSV',
    approvalsTitle: '🛡️ Receiver approvals',
    allListingsTitle: '📋 All listings',
    auditTitle: '📜 Audit Log',
    step1Title: 'Post with photo & safety check',
    step1Desc: 'Share servings, allergens, dietary tag, and drop a pickup pin.',
    step2Title: 'Verified NGOs split or claim',
    step2Desc: 'Batch splitting, rider dispatch, and a 4-digit Handover PIN for pickup.',
    step3Title: 'Rate & track community impact',
    step3Desc: 'Live freshness bars, area leaderboard, and instant alerts.',
    lblNameOrg: 'Name or organisation',
    lblRole: 'I am a',
    lblPhone: 'Phone',
    lblEmail: 'Email',
    lblPass: 'Password',
    demoTitle: 'Quick demo login (seeded accounts)',
    heroEyebrow: '✨ Real-time food rescue for Agartala',
    heroTitle: 'Good food shouldn’t go in the bin.',
    heroLead: 'Hostels, restaurants, and event halls share surplus meals in seconds. Verified NGOs and volunteers claim and deliver them before expiry.',
    loginTab: 'Log in',
    regTab: 'Create account',
    loginBtn: 'Log in to Plateback',
    regBtn: 'Create account',
    postTitle: '🍲 Post surplus food',
    yourListings: '📦 Your listings',
    availTitle: '🗺️ Available near you',
    pickupsTitle: '🚚 Your active pickups',
    rescuesTitle: '🏆 Completed rescues',
    logout: 'Log out',
    claim: 'Claim',
    cancel: 'Cancel',
    release: 'Release',
    markPicked: 'Mark picked up',
    directions: '🧭 Directions',
    assignRider: '🚴 Assign rider',
    pickupPass: '🎫 Pass',
    rateDonor: '⭐ Rate donor',
    all: 'All',
    active: 'Active',
    history: 'History',
    expSoon: '⏱️ Expiring soonest',
    mostServ: '🍱 Most servings',
    nearest: '📍 Nearest',
    repost: '🔁 Repost',
    allFood: 'All food',
    status_available: 'Available',
    status_claimed: 'Claimed',
    status_picked: 'Picked up',
    status_expired: 'Expired',
    status_cancelled: 'Cancelled',
    diet_veg: 'Pure Veg',
    diet_nonveg: 'Non-Veg',
    diet_jain: 'Jain',
    diet_packaged: 'Packaged',
    lblFood: 'What food is it?',
    lblServings: 'Servings',
    lblHours: 'Safe for (hours)',
    lblArea: 'Area',
    lblSpot: 'Pickup spot',
    lblNotes: 'Pickup notes / container info (optional)',
    lblCooked: 'Prepared at (optional)',
    lblSafety: 'I confirm this food was hygienically prepared/stored and is safe to eat.',
    shareBtn: 'Share surplus listing',
    emptyDonor: 'Nothing in this view yet. Share surplus food using the form!',
    emptyReceiver: 'No surplus listings match your filters right now.',
    emptyPickups: 'No pending pickups. Claim a listing above to coordinate collection.',
  },
  bn: {
    installBtn: 'ইনস্টল',
    impactBtn: 'প্রভাব',
    mealsSaved: 'খাবার বাঁচানো হয়েছে',
    availableNow: 'এখন উপলব্ধ',
    activeDonors: 'সক্রিয় দাতা',
    co2Saved: 'কেজি CO₂e সাশ্রয় (আনুমানিক)',
    certBtn: '🏅 আমার সার্টিফিকেট',
    backupBtn: '⬇️ ব্যাকআপ JSON',
    exportCsv: '⬇️ CSV ডাউনলোড',
    approvalsTitle: '🛡️ এনজিও অনুমোদন',
    allListingsTitle: '📋 সমস্ত তালিকা',
    auditTitle: '📜 অডিট লগ',
    step1Title: 'ছবি ও সুরক্ষা যাচাইসহ পোস্ট করুন',
    step1Desc: 'পরিবেশন সংখ্যা, অ্যালার্জেন, খাবারের ধরন এবং ম্যাপ পিন দিন।',
    step2Title: 'যাচাইকৃত এনজিও ভাগ বা দাবি করে',
    step2Desc: 'আংশিক দাবি, রাইডার পাঠানো এবং ৪-অঙ্কের পিন যাচাই।',
    step3Title: 'রেটিং ও সমাজে প্রভাব দেখুন',
    step3Desc: 'তাজা থাকার বার, এলাকার লিডারবোর্ড এবং তাৎক্ষণিক অ্যালার্ট।',
    lblNameOrg: 'নাম বা প্রতিষ্ঠানের নাম',
    lblRole: 'আমি একজন',
    lblPhone: 'ফোন নম্বর',
    lblEmail: 'ইমেইল',
    lblPass: 'পাসওয়ার্ড',
    demoTitle: 'দ্রুত ডেমো লগ ইন',
    heroEyebrow: '✨ আগরতলার জন্য রিয়েল-টাইম খাদ্য উদ্ধার',
    heroTitle: 'ভালো খাবার ডাস্টবিনে ফেলা উচিত নয়।',
    heroLead: 'হোস্টেল, রেস্তোরাঁ ও অনুষ্ঠান গৃহ থেকে অতিরিক্ত খাবার মুহূর্তে শেয়ার করুন। যাচাইকৃত এনজিও ও স্বেচ্ছাসেবকরা নষ্ট হওয়ার আগেই তা পৌঁছে দেন।',
    loginTab: 'লগ ইন',
    regTab: 'অ্যাকাউন্ট খুলুন',
    loginBtn: 'প্লেটব্যাকে লগ ইন করুন',
    regBtn: 'অ্যাকাউন্ট তৈরি করুন',
    postTitle: '🍲 অতিরিক্ত খাবার পোস্ট করুন',
    yourListings: '📦 আপনার তালিকা',
    availTitle: '🗺️ আপনার আশেপাশে উপলব্ধ',
    pickupsTitle: '🚚 আপনার সক্রিয় পিকআপ',
    rescuesTitle: '🏆 সম্পন্ন উদ্ধার',
    logout: 'লগ আউট',
    claim: 'দাবি করুন',
    cancel: 'বাতিল',
    release: 'ছেড়ে দিন',
    markPicked: 'সংগ্রহ সম্পন্ন',
    directions: '🧭 দিকনির্দেশ',
    assignRider: '🚴 রাইডার যোগ',
    pickupPass: '🎫 পাস',
    rateDonor: '⭐ রেটিং দিন',
    all: 'সব',
    active: 'সক্রিয়',
    history: 'ইতিহাস',
    expSoon: '⏱️ শীঘ্রই মেয়াদ শেষ',
    mostServ: '🍱 সর্বাধিক পরিবেশন',
    nearest: '📍 নিকটতম',
    repost: '🔁 পুনরায় পোস্ট',
    allFood: 'সব খাবার',
    status_available: 'উপলব্ধ',
    status_claimed: 'দাবি করা হয়েছে',
    status_picked: 'সংগৃহীত',
    status_expired: 'মেয়াদোত্তীর্ণ',
    status_cancelled: 'বাতিল',
    diet_veg: 'নিরামিষ',
    diet_nonveg: 'আমিষ',
    diet_jain: 'জৈন',
    diet_packaged: 'প্যাকেটজাত',
    lblFood: 'কী খাবার রয়েছে?',
    lblServings: 'পরিবেশন সংখ্যা',
    lblHours: 'নিরাপদ সময় (ঘণ্টা)',
    lblArea: 'এলাকা',
    lblSpot: 'সংগ্রহের স্থান',
    lblNotes: 'সংগ্রহের নির্দেশাবলী (ঐচ্ছিক)',
    lblCooked: 'রান্নার সময় (ঐচ্ছিক)',
    lblSafety: 'আমি নিশ্চিত করছি যে এই খাবারটি স্বাস্থ্যসম্মতভাবে তৈরি/সংরক্ষিত এবং খাওয়ার যোগ্য।',
    shareBtn: 'অতিরিক্ত খাবার শেয়ার করুন',
    emptyDonor: 'এখানে এখনো কোনো তালিকা নেই। ফর্ম ব্যবহার করে খাবার শেয়ার করুন!',
    emptyReceiver: 'আপনার ফিল্টার অনুযায়ী কোনো খাবার এখন উপলব্ধ নেই।',
    emptyPickups: 'কোনো বাকি পিকআপ নেই। সংগ্রহ করতে উপরের তালিকা থেকে দাবি করুন।',
  },
};
const tr = (k) => (T[lang] && T[lang][k]) || T.en[k] || k;

const DIET_META = {
  veg: { icon: '🥬', key: 'diet_veg' },
  nonveg: { icon: '🍗', key: 'diet_nonveg' },
  jain: { icon: '🪷', key: 'diet_jain' },
  packaged: { icon: '📦', key: 'diet_packaged' },
};

const ALLERGEN_META = {
  dairy: '🥛 Dairy',
  nuts: '🥜 Nuts',
  gluten: '🌾 Gluten',
  egg: '🥚 Egg',
  soy: '🫘 Soy',
};

const ORG_TYPES = [
  'Registered NGO / Trust',
  'Charitable Society',
  'Student Volunteer Club',
  'Community Kitchen / Shelter',
];

const FOOD_PRESETS = [
  { label: '🍛 Rice, dal & veg', text: 'Rice, dal and mixed vegetables', servings: 35, dietary: 'veg' },
  { label: '🫓 Chapati & curry', text: 'Chapati and chicken curry', servings: 25, dietary: 'nonveg' },
  { label: '🍱 Event buffet', text: 'Event buffet surplus meals', servings: 120, dietary: 'veg' },
  { label: '🥐 Snacks & bread', text: 'Fresh snacks and packaged bread', servings: 20, dietary: 'packaged' },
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

/* ---------- PWA & Install ---------- */
function initPWA() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  const btn = $('#install-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (btn) btn.hidden = false;
  });
  if (btn) {
    btn.onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => {});
      deferredPrompt = null;
      btn.hidden = true;
    };
  }
}

/* ---------- Theme & Language ---------- */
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

function applyI18n() {
  $$('[data-i18n]').forEach((el) => { el.textContent = tr(el.dataset.i18n); });
  const lb = $('#lang-btn');
  if (lb) lb.textContent = lang === 'en' ? 'বাংলা' : 'EN';
  const out = $('#logout');
  if (out) out.textContent = tr('logout');
}

function initLanguage() {
  applyI18n();
  $('#lang-btn').onclick = () => {
    lang = lang === 'en' ? 'bn' : 'en';
    localStorage.setItem('plateback-lang', lang);
    applyI18n();
    render();
  };
}

/* ---------- File Compression & Proof Reader ---------- */
function compressFoodImage(file, onLoaded) {
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    return toast('Choose a PNG, JPG, or WEBP image', 'err');
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxW = 880;
      const scale = img.width > maxW ? maxW / img.width : 1;
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      if (dataUrl.length > 580000) return toast('Compressed image still too large; try a smaller photo', 'err');
      onLoaded({ name: file.name, data: dataUrl });
    };
    img.src = String(reader.result || '');
  };
  reader.readAsDataURL(file);
}

function readProofFile(file, onLoaded) {
  if (!file) return;
  const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
  if (!allowed.includes(file.type)) return toast('Upload PNG, JPG, WEBP, or PDF only', 'err');
  if (file.size > 750 * 1024) return toast('File must be under 750 KB', 'err');
  const reader = new FileReader();
  reader.onload = () => onLoaded({ name: file.name, data: String(reader.result || '') });
  reader.readAsDataURL(file);
}

function proofFormFields(u = {}) {
  return `
    <label>Organisation type
      <select name="org_type">
        ${ORG_TYPES.map((t) => `<option ${u.org_type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
      </select>
    </label>
    <label>Registration / NGO Darpan / 80G ID
      <input name="reg_number" value="${esc(u.reg_number || '')}" placeholder="e.g. TR/2021/00412 or Darpan ID">
    </label>
    <label class="full">Operating street address in Agartala
      <input name="org_address" value="${esc(u.org_address || '')}" placeholder="e.g. 2nd Floor, Netaji Road, Battala">
    </label>
    <label class="full">Official website / social page (optional)
      <input name="proof_url" type="url" value="${esc(u.proof_url || '')}" placeholder="https://...">
    </label>
    <label class="full">How & where do you distribute meals?
      <input name="org_about" maxlength="300" value="${esc(u.org_about || '')}" placeholder="e.g. Daily evening meals for 60+ families near GB Hospital">
    </label>
    <div class="full">
      <div class="hint" style="margin-bottom:6px">Registration certificate / Official ID card (PNG, JPG, WEBP or PDF, max 750 KB)</div>
      <label class="file-drop" id="proof-drop">
        <span id="proof-file-label">${u.proof_doc_name ? '📄 Current: ' + esc(u.proof_doc_name) + ' (click to replace)' : '📎 Choose certificate or ID file…'}</span>
        <span class="btn ghost sm">Browse</span>
        <input type="file" id="proof-file" accept="image/png,image/jpeg,image/webp,application/pdf">
      </label>
    </div>`;
}

/* ---------- Sound Chime & Notifications ---------- */
function playChime() {
  if (!soundOn || typeof AudioContext === 'undefined') return;
  try {
    const ctx = new AudioContext();
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.06, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.26);
    });
  } catch {}
}

function renderNotifPopover() {
  const badge = $('#notif-badge');
  const pop = $('#notif-popover');
  if (badge) {
    badge.hidden = unreadCount === 0;
    badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
  }
  if (!pop || pop.hidden) return;
  const browserPerm = typeof Notification !== 'undefined' ? Notification.permission : 'denied';
  pop.innerHTML = `
    <div class="notif-head">
      <span>🔔 Live Alerts</span>
      <div class="chip-row">
        <button type="button" class="chip" id="sound-toggle">${soundOn ? '🔊 Sound' : '🔇 Muted'}</button>
        ${browserPerm === 'default' ? '<button type="button" class="chip" id="push-enable">📲 Browser Alerts</button>' : ''}
        ${notifications.length ? '<button type="button" class="chip" id="notif-clear">Clear</button>' : ''}
      </div>
    </div>
    <div class="notif-list">
      ${notifications.length ? notifications.map((n) => `
        <div class="notif-item">
          <div>${esc(n.text)}</div>
          <small>${esc(n.time)}</small>
        </div>`).join('') : '<div class="hint" style="padding:12px;text-align:center">No live alerts yet. Updates appear here in real time.</div>'}
    </div>`;

  const st = $('#sound-toggle', pop);
  if (st) st.onclick = () => {
    soundOn = !soundOn;
    localStorage.setItem('plateback-sound', soundOn ? 'on' : 'off');
    renderNotifPopover();
  };
  const pe = $('#push-enable', pop);
  if (pe) pe.onclick = async () => {
    await Notification.requestPermission().catch(() => {});
    renderNotifPopover();
  };
  const cl = $('#notif-clear', pop);
  if (cl) cl.onclick = () => { notifications = []; unreadCount = 0; renderNotifPopover(); };
}

function pushNotification(text, area = null) {
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  notifications.unshift({ text, time });
  if (notifications.length > 20) notifications.pop();
  unreadCount++;
  renderNotifPopover();
  playChime();

  const matchesArea = !me || !me.alert_areas || me.alert_areas === 'ALL' || !area || me.alert_areas.split(',').includes(area);
  if (matchesArea && typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
    try { new Notification('Plateback Agartala', { body: text, icon: '/icon.svg' }); } catch {}
  }
}

function initNotifications() {
  const btn = $('#notif-btn');
  const pop = $('#notif-popover');
  btn.onclick = (e) => {
    e.stopPropagation();
    pop.hidden = !pop.hidden;
    if (!pop.hidden) unreadCount = 0;
    renderNotifPopover();
  };
  document.addEventListener('click', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) pop.hidden = true;
  });
}

/* ---------- Spring Toast & Counters & Confetti ---------- */
function toast(msg, kind = 'ok') {
  const t = $('#toast');
  clearTimeout(toastTimer);
  const icon = kind === 'err' ? '⚠️' : kind === 'celebrate' ? '🎉' : '✅';
  t.innerHTML = `<span>${icon}</span><span>${esc(msg)}</span>`;
  t.className = `show ${kind === 'err' ? 'err-toast' : ''}`;
  toastTimer = setTimeout(() => { t.className = ''; }, 2800);
}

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

/* ---------- Time, Badges & Helpers ---------- */
function leftInfo(expires, created) {
  const diffMin = Math.round((expires - Date.now()) / 60000);
  if (diffMin <= 0) return { text: tr('status_expired'), pct: 0, state: 'urgent', mins: 0 };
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

const pill = (s) => `<span class="pill ${esc(s)}">${esc(tr('status_' + s) || s)}</span>`;
const dietBadge = (d) => {
  const m = DIET_META[d] || DIET_META.veg;
  return `<span class="diet-tag ${esc(d || 'veg')}">${m.icon} ${esc(tr(m.key))}</span>`;
};
const allergensHTML = (list) => (list && list.length)
  ? `<div class="chip-row" style="margin-top:6px">${list.map((a) => `<span class="allergen-tag">${esc(ALLERGEN_META[a] || a)}</span>`).join('')}</div>`
  : '';
const donorRatingHTML = (l) => l.donor_rating ? `<span class="rating-pill" title="Donor rating">⭐ ${Number(l.donor_rating).toFixed(1)} (${Number(l.donor_rating_count)})</span>` : '';

function waShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function distanceKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v == null || !Number.isFinite(Number(v)))) return null;
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getRefCoords() {
  if (myCoords) return myCoords;
  if (me && me.alert_areas && me.alert_areas !== 'ALL') {
    const first = me.alert_areas.split(',')[0];
    if (areas[first]) return { lat: areas[first][0], lng: areas[first][1], label: first };
  }
  return null;
}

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

/* ---------- Modals ---------- */
function closeModal() { $('#modal-root').innerHTML = ''; }

function openPhotoModal(src, title) {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="width:min(620px,100%)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
          <h3 style="margin:0">📸 ${esc(title)}</h3>
          <button type="button" class="btn ghost sm" id="ph-close">Close</button>
        </div>
        <img class="proof-preview-img" src="${src}" alt="Food photo">
      </div>
    </div>`;
  $('#ph-close').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
}

function openConfirmClaim(listing, onConfirm) {
  const info = leftInfo(listing.expires, listing.created);
  const maxS = Number(listing.servings);
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title" style="max-height:90vh;overflow-y:auto">
        <h3 id="modal-title">Claim this surplus meal?</h3>
        <div class="meta">Need only part of the batch? Adjust servings below so other NGOs can rescue the rest.</div>
        <div class="modal-details">
          <div><strong>Food:</strong> ${esc(listing.food)} ${dietBadge(listing.dietary)}</div>
          <div><strong>Available:</strong> ${maxS} servings · <strong>Donor:</strong> ${esc(listing.donor)} ${donorRatingHTML(listing)}</div>
          <div><strong>Location:</strong> ${esc(listing.area)}${listing.address ? ', ' + esc(listing.address) : ''}</div>
          ${listing.cooked_at ? `<div><strong>Prepared:</strong> ${esc(listing.cooked_at)}</div>` : ''}
          ${listing.notes ? `<div><strong>Note:</strong> ${esc(listing.notes)}</div>` : ''}
          ${allergensHTML(listing.allergens)}
          <div><strong>Window:</strong> <span class="${info.state === 'urgent' ? 'time-txt urgent' : ''}">${info.text}</span></div>
        </div>

        <div class="split-box">
          <label>Servings to claim (1 – ${maxS})
            <input id="claim-qty" type="number" min="1" max="${maxS}" value="${maxS}">
          </label>
          ${maxS >= 10 ? `
            <div class="chip-row" style="margin-top:8px">
              <button type="button" class="chip" data-split="${Math.max(1, Math.round(maxS * 0.25))}">25% (${Math.max(1, Math.round(maxS * 0.25))})</button>
              <button type="button" class="chip" data-split="${Math.max(1, Math.round(maxS * 0.5))}">50% (${Math.max(1, Math.round(maxS * 0.5))})</button>
              <button type="button" class="chip" data-split="${maxS}">All (${maxS})</button>
            </div>` : ''}
        </div>

        <div class="split-box" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label>Rider name (optional)
            <input id="claim-vname" placeholder="Volunteer name">
          </label>
          <label>Rider phone (optional)
            <input id="claim-vphone" inputmode="tel" placeholder="10-digit mobile">
          </label>
        </div>

        <div class="split-box">
          <label>Pickup ETA / Auto-release if uncollected
            <select id="claim-eta">
              <option value="30">Within 30 min</option>
              <option value="45" selected>Within 45 min (default)</option>
              <option value="60">Within 60 min</option>
              <option value="90">Within 90 min</option>
            </select>
          </label>
        </div>

        <div class="modal-actions" style="margin-top:12px">
          <button class="btn ghost" type="button" id="m-cancel">Not yet</button>
          <button class="btn" type="button" id="m-ok">Confirm claim</button>
        </div>
      </div>
    </div>`;

  $$('[data-split]').forEach((b) => { b.onclick = () => { $('#claim-qty').value = b.dataset.split; }; });
  $('#m-cancel').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  $('#m-ok').onclick = async () => {
    const qty = Number($('#claim-qty').value);
    if (!Number.isFinite(qty) || qty < 1 || qty > maxS) return toast(`Enter servings between 1 and ${maxS}`, 'err');
    const vName = $('#claim-vname').value.trim();
    const vPhone = $('#claim-vphone').value.trim();
    const eta = Number($('#claim-eta').value) || 45;
    const btn = $('#m-ok');
    btn.disabled = true;
    btn.textContent = 'Claiming…';
    closeModal();
    await onConfirm({
      servings: qty,
      eta_mins: eta,
      volunteer_name: vName || undefined,
      volunteer_phone: vPhone || undefined,
    });
  };
}

function openPinPickupModal(claim) {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>🔐 Enter Donor Handover PIN</h3>
        <div class="meta">Ask <strong>${esc(claim.donor)}</strong> for the 4-digit Handover PIN shown on their dashboard to confirm physical pickup of ${Number(claim.servings)} servings.</div>
        <label style="margin-top:14px">4-digit PIN
          <input id="pin-entry" class="pin-input" inputmode="numeric" maxlength="4" placeholder="••••" autofocus>
        </label>
        <div class="modal-actions" style="margin-top:16px">
          <button class="btn ghost" type="button" id="pin-cancel">Cancel</button>
          <button class="btn" type="button" id="pin-ok">Complete pickup</button>
        </div>
      </div>
    </div>`;
  $('#pin-cancel').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  const submit = () => {
    const code = $('#pin-entry').value.trim();
    if (!/^\d{4}$/.test(code)) return toast('Enter the 4-digit PIN', 'err');
    closeModal();
    guard(
      () => api(`/claims/${claim.claim_id}/pickup`, 'POST', { code }),
      'Verified & picked up! Meals added to community impact.',
      { celebrate: true }
    );
  };
  $('#pin-ok').onclick = submit;
  $('#pin-entry').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function openRiderModal(claim) {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>🚴 Assign Pickup Rider</h3>
        <div class="meta">Assign a volunteer for <strong>${esc(claim.food)}</strong> (${Number(claim.servings)} servings).</div>
        <div style="display:grid;gap:10px;margin-top:12px">
          <label>Volunteer name<input id="rv-name" required minlength="2" value="${esc(claim.volunteer_name || '')}" placeholder="e.g. Rakesh Das"></label>
          <label>Volunteer phone<input id="rv-phone" required inputmode="tel" minlength="10" value="${esc(claim.volunteer_phone || '')}" placeholder="10-digit number"></label>
        </div>
        <div class="modal-actions" style="margin-top:16px">
          <button class="btn ghost" type="button" id="rv-cancel">Cancel</button>
          <button class="btn" type="button" id="rv-save">Save rider</button>
        </div>
      </div>
    </div>`;
  $('#rv-cancel').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  $('#rv-save').onclick = () => {
    const volunteer_name = $('#rv-name').value.trim();
    const volunteer_phone = $('#rv-phone').value.trim();
    closeModal();
    guard(() => api(`/claims/${claim.claim_id}/volunteer`, 'POST', { volunteer_name, volunteer_phone }), 'Rider assigned!');
  };
}

function openPickupPassModal(claim) {
  const passUrl = claim.pass_token ? `${location.origin}/pass/${claim.pass_token}` : '';
  const passText = `Plateback Pickup Pass\nNGO: ${me.name}\nFood: ${claim.food} (${claim.servings} servings)\nDonor: ${claim.donor} (${claim.donor_phone || ''})\nSpot: ${claim.area}, ${claim.address}${claim.volunteer_name ? `\nRider: ${claim.volunteer_name} (${claim.volunteer_phone || ''})` : ''}${passUrl ? `\nOpen Rider Pass (no login needed): ${passUrl}` : ''}\nNote: Ask donor for the 4-digit Handover PIN on arrival.`;
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>🎫 No-Login Rider Pass</h3>
        <div class="meta">Share this link with your rider—they can view directions, call the donor, and enter the 4-digit PIN without logging in.</div>
        <div class="modal-details">
          <div><strong>NGO:</strong> ${esc(me.name)}</div>
          <div><strong>Food:</strong> ${esc(claim.food)} (${Number(claim.servings)} servings)</div>
          <div><strong>Donor:</strong> ${esc(claim.donor)} ${claim.donor_phone ? `(${esc(claim.donor_phone)})` : ''}</div>
          <div><strong>Address:</strong> ${esc(claim.area)}, ${esc(claim.address)}</div>
          ${claim.volunteer_name ? `<div><strong>Assigned Rider:</strong> ${esc(claim.volunteer_name)} (${esc(claim.volunteer_phone || '')})</div>` : ''}
          ${passUrl ? `<div><strong>Rider Link:</strong> <a href="${esc(passUrl)}" target="_blank" rel="noopener noreferrer">${esc(passUrl)}</a></div>` : ''}
        </div>
        <div class="modal-actions">
          <a class="btn ghost sm" href="${waShareUrl(passText)}" target="_blank" rel="noopener noreferrer">📲 WhatsApp</a>
          ${passUrl ? `<button class="btn sm" type="button" id="pp-link">🔗 Copy Link</button>` : ''}
          <button class="btn ghost sm" type="button" id="pp-copy">📋 Copy Text</button>
          <button class="btn ghost sm" type="button" id="pp-close">Close</button>
        </div>
      </div>
    </div>`;
  $('#pp-close').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  const linkBtn = $('#pp-link');
  if (linkBtn) {
    linkBtn.onclick = () => {
      navigator.clipboard?.writeText(passUrl).catch(() => {});
      toast('Rider Pass link copied!');
    };
  }
  $('#pp-copy').onclick = () => {
    navigator.clipboard?.writeText(passText).catch(() => {});
    toast('Pickup pass text copied');
  };
}

function openRateModal(listing) {
  let chosen = 5;
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="rate-title">
        <h3 id="rate-title">Rate your pickup</h3>
        <div class="meta">Share quick feedback for <strong>${esc(listing.donor)}</strong> (${esc(listing.food)}).</div>
        <div class="star-picker" id="stars">
          ${[1, 2, 3, 4, 5].map((s) => `<button type="button" class="star-btn active" data-star="${s}" aria-label="${s} stars">⭐</button>`).join('')}
        </div>
        <label>Feedback (optional)
          <input id="rate-comment" maxlength="240" placeholder="e.g. Fresh food, smooth handover at gate">
        </label>
        <div class="modal-actions" style="margin-top:16px">
          <button class="btn ghost" type="button" id="r-cancel">Cancel</button>
          <button class="btn" type="button" id="r-submit">Submit rating</button>
        </div>
      </div>
    </div>`;

  const paintStars = () => {
    $$('[data-star]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.star) <= chosen);
      b.style.opacity = Number(b.dataset.star) <= chosen ? '1' : '0.4';
    });
  };
  $$('[data-star]').forEach((b) => {
    b.onclick = () => { chosen = Number(b.dataset.star); paintStars(); };
  });
  $('#r-cancel').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  $('#r-submit').onclick = () => {
    const comment = $('#rate-comment').value.trim();
    closeModal();
    guard(() => api(`/listings/${listing.id}/rate`, 'POST', { stars: chosen, comment }), 'Thank you for rating!', { celebrate: chosen >= 4 });
  };
}

function openProofModal(u) {
  const isPdf = u.proof_doc_mime === 'application/pdf';
  const url = `/api/users/${Number(u.id)}/proof`;
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="width:min(640px,100%)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
          <h3 style="margin:0">📄 Verification Document</h3>
          <button type="button" class="btn ghost sm" id="p-close">Close</button>
        </div>
        <div class="meta" style="margin-bottom:12px"><strong>${esc(u.name)}</strong> · ${esc(u.proof_doc_name || 'Document')}</div>
        ${isPdf
          ? `<div class="empty"><span class="empty-emoji">📑</span><p>PDF document ready to inspect.</p><a class="btn" href="${url}" target="_blank" rel="noopener noreferrer">Open PDF in new tab</a></div>`
          : `<img class="proof-preview-img" src="${url}" alt="NGO verification document">`}
        <div class="modal-actions" style="margin-top:14px">
          <a class="btn ghost sm" href="${url}" target="_blank" rel="noopener noreferrer">Open original ↗</a>
        </div>
      </div>
    </div>`;
  $('#p-close').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
}

function openRequestChangesModal(u) {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Request NGO verification changes</h3>
        <div class="meta">Tell <strong>${esc(u.name)}</strong> what proof is missing or needs fixing.</div>
        <label style="margin-top:12px">Admin note
          <input id="req-note" maxlength="240" value="${esc(u.admin_note || '')}" placeholder="e.g. Please upload a clearer Society/Darpan certificate">
        </label>
        <div class="modal-actions" style="margin-top:16px">
          <button class="btn ghost" type="button" id="rc-cancel">Cancel</button>
          <button class="btn danger" type="button" id="rc-send">Send feedback</button>
        </div>
      </div>
    </div>`;
  $('#rc-cancel').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  $('#rc-send').onclick = () => {
    const note = $('#req-note').value.trim();
    if (note.length < 2) return toast('Enter a short reason for the NGO', 'err');
    closeModal();
    guard(() => api(`/admin/users/${u.id}/verify`, 'POST', { verified: false, admin_note: note }), 'Feedback sent to NGO');
  };
}

function openProfileModal() {
  if (!me) return;
  const areaNames = Object.keys(areas);
  const selectedAreas = me.alert_areas && me.alert_areas !== 'ALL' ? me.alert_areas.split(',') : [];
  const allOn = !me.alert_areas || me.alert_areas === 'ALL';
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-height:90vh;overflow-y:auto">
        <h3>⚙️ Profile & Alert Settings</h3>
        <form id="prof-form" style="display:grid;gap:12px;margin-top:12px">
          <label>Name<input name="name" required minlength="2" value="${esc(me.name)}"></label>
          <label>Phone<input name="phone" required inputmode="tel" minlength="10" value="${esc(me.phone || '')}"></label>
          ${me.role === 'receiver' ? `
            <div>
              <div class="hint" style="margin-bottom:6px">Preferred Alert Areas (leave all unchecked for All Agartala)</div>
              <div class="chip-row" id="alert-area-chips">
                ${areaNames.map((a) => `<button type="button" class="chip ${!allOn && selectedAreas.includes(a) ? 'active' : ''}" data-aa="${esc(a)}">${esc(a)}</button>`).join('')}
              </div>
            </div>` : ''}
          <hr style="border:0;border-top:1px solid var(--line);width:100%">
          <div class="hint">Change password (leave blank to keep current)</div>
          <label>Current password<input name="current_password" type="password" autocomplete="current-password"></label>
          <label>New password<input name="new_password" type="password" minlength="8" autocomplete="new-password"></label>
          <div class="modal-actions">
            <button class="btn ghost" type="button" id="pr-cancel">Cancel</button>
            <button class="btn" type="submit">Save changes</button>
          </div>
        </form>
      </div>
    </div>`;

  $$('#alert-area-chips [data-aa]').forEach((b) => {
    b.onclick = () => b.classList.toggle('active');
  });
  $('#pr-cancel').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  $('#prof-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const chosenAreas = $$('#alert-area-chips .chip.active').map((c) => c.dataset.aa);
    const body = { name: f.name, phone: f.phone, alert_areas: chosenAreas.length ? chosenAreas : 'ALL' };
    if (f.new_password) {
      body.current_password = f.current_password;
      body.new_password = f.new_password;
    }
    try {
      me = (await api('/me', 'POST', body)).user;
      closeModal();
      toast('Profile updated');
      render();
    } catch (err) {
      toast(err.message, 'err');
    }
  };
}

function downloadCertificatePng(cert) {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 800;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f3ea';
  ctx.fillRect(0, 0, 1200, 800);
  ctx.strokeStyle = '#175c3c';
  ctx.lineWidth = 14;
  ctx.strokeRect(36, 36, 1128, 728);
  ctx.strokeStyle = '#e59a16';
  ctx.lineWidth = 3;
  ctx.strokeRect(56, 56, 1088, 688);

  ctx.fillStyle = '#175c3c';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PLATEBACK · AGARTALA FOOD RESCUE', 600, 145);

  ctx.fillStyle = '#16241c';
  ctx.font = 'bold 54px Georgia, serif';
  ctx.fillText('Certificate of Community Impact', 600, 225);

  ctx.fillStyle = '#5a6a60';
  ctx.font = '26px sans-serif';
  ctx.fillText(`Proudly presented to (${cert.role === 'donor' ? 'Food Donor' : 'Food Rescue Partner'})`, 600, 300);

  ctx.fillStyle = '#175c3c';
  ctx.font = 'bold 60px Georgia, serif';
  ctx.fillText(cert.name, 600, 385);

  const cards = [
    { val: String(cert.meals), lbl: 'Meals Rescued' },
    { val: `${cert.waste_kg} kg`, lbl: 'Food Waste Avoided (est.)' },
    { val: `${cert.co2_kg} kg`, lbl: 'CO2e Prevented (est.)' },
  ];
  cards.forEach((item, i) => {
    const x = 160 + i * 310;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, 455, 260, 140);
    ctx.strokeStyle = '#cfc8b7';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 455, 260, 140);
    ctx.fillStyle = '#175c3c';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.fillText(item.val, x + 130, 520);
    ctx.fillStyle = '#5a6a60';
    ctx.font = '18px sans-serif';
    ctx.fillText(item.lbl, x + 130, 562);
  });

  ctx.fillStyle = '#5a6a60';
  ctx.font = '20px sans-serif';
  ctx.fillText(`Certificate ID: ${cert.certificate_id} · Issued ${new Date(cert.issued_at).toLocaleDateString()}`, 600, 685);

  const a = document.createElement('a');
  a.href = c.toDataURL('image/png');
  a.download = `plateback-certificate-${cert.certificate_id}.png`;
  a.click();
  toast('Impact certificate PNG downloaded!');
}

async function openCertificateModal() {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>🏅 Generating Impact Certificate…</h3>
      </div>
    </div>`;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  try {
    const cert = await api('/my/certificate');
    $('#modal-root').innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card cert-print-area" role="dialog" aria-modal="true" style="width:min(560px,100%)">
          <div class="cert-card">
            <div class="cert-seal">🏅</div>
            <div class="hint" style="text-transform:uppercase;letter-spacing:0.08em;font-weight:700">Plateback · Agartala Food Rescue</div>
            <h3 style="margin:6px 0 4px">Certificate of Impact</h3>
            <div class="meta">Awarded to (${cert.role === 'donor' ? 'Surplus Food Donor' : 'Food Rescue Partner'})</div>
            <div class="cert-name">${esc(cert.name)}</div>
            <div class="cert-stats">
              <div class="cert-stat"><b>${Number(cert.meals)}</b><span>Meals Rescued</span></div>
              <div class="cert-stat"><b>${Number(cert.waste_kg)} kg</b><span>Food Saved (est.)</span></div>
              <div class="cert-stat"><b>${Number(cert.co2_kg)} kg</b><span>CO₂e Avoided (est.)</span></div>
            </div>
            <div class="hint">${Number(cert.pickups)} completed pickups${cert.rating ? ` · ⭐ ${cert.rating} donor rating` : ''}</div>
            <div class="hint" style="margin-top:4px">ID: <code>${esc(cert.certificate_id)}</code> · ${new Date(cert.issued_at).toLocaleDateString()}</div>
          </div>
          <div class="modal-actions no-print" style="margin-top:14px">
            <button type="button" class="btn ghost sm" id="cert-print">🖨️ Print / PDF</button>
            <button type="button" class="btn sm" id="cert-png">⬇️ Download PNG</button>
            <button type="button" class="btn ghost sm" id="cert-close">Close</button>
          </div>
        </div>
      </div>`;
    $('#cert-close').onclick = closeModal;
    $('#cert-print').onclick = () => window.print();
    $('#cert-png').onclick = () => downloadCertificatePng(cert);
    $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  } catch (e) {
    closeModal();
    toast(e.message, 'err');
  }
}

async function openImpactModal() {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>🏆 Community Impact Leaderboard</h3>
        <div class="meta">Loading Agartala rescue stats…</div>
      </div>
    </div>`;
  $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  try {
    const data = await api('/impact');
    const maxArea = Math.max(1, ...data.byArea.map((a) => a.meals));
    $('#modal-root').innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-height:85vh;overflow-y:auto">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <h3 style="margin:0">🏆 Impact Leaderboard</h3>
            <div class="chip-row">
              ${me && (me.role === 'donor' || me.role === 'receiver') ? `<button type="button" class="btn sm" id="lb-cert">${tr('certBtn')}</button>` : ''}
              <button type="button" class="btn ghost sm" id="lb-close">Close</button>
            </div>
          </div>

          <div class="lb-section">
            <h4>Top Food Donors</h4>
            ${data.topDonors.length ? data.topDonors.map((d, i) => `
              <div class="lb-row">
                <span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '•'} <strong>${esc(d.name)}</strong> ${d.rating ? `<span class="rating-pill">⭐ ${d.rating}</span>` : ''}</span>
                <strong>${Number(d.meals)} meals</strong>
              </div>`).join('') : '<div class="hint">No completed rescues yet.</div>'}
          </div>

          <div class="lb-section">
            <h4>Top NGOs & Volunteers</h4>
            ${data.topReceivers.length ? data.topReceivers.map((r, i) => `
              <div class="lb-row">
                <span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '•'} <strong>${esc(r.name)}</strong></span>
                <strong>${Number(r.meals)} meals (${Number(r.pickups)} pickups)</strong>
              </div>`).join('') : '<div class="hint">No NGO rescues yet.</div>'}
          </div>

          <div class="lb-section">
            <h4>Agartala Area Breakdown</h4>
            ${data.byArea.length ? data.byArea.map((a) => `
              <div style="margin-bottom:8px">
                <div style="display:flex;justify-content:space-between;font-size:13px">
                  <span>📍 ${esc(a.area)}</span>
                  <span><strong>${Number(a.meals)}</strong> rescued · ${Number(a.live)} live</span>
                </div>
                <div class="area-bar-track"><div class="area-bar-fill" style="width:${Math.max(4, Math.round((a.meals / maxArea) * 100))}%"></div></div>
              </div>`).join('') : '<div class="hint">No area activity yet.</div>'}
          </div>
        </div>
      </div>`;
    $('#lb-close').onclick = closeModal;
    const lbCert = $('#lb-cert');
    if (lbCert) lbCert.onclick = openCertificateModal;
    $('#modal-backdrop').onclick = (e) => { if (e.target.id === 'modal-backdrop') closeModal(); };
  } catch (e) {
    closeModal();
    toast(e.message, 'err');
  }
}

/* ---------- Stats & Guard ---------- */
async function stats() {
  try {
    const s = await api('/stats');
    animateCount($('#s-meals'), s.meals);
    animateCount($('#s-live'), s.live);
    animateCount($('#s-donors'), s.donors);
    animateCount($('#s-co2'), Math.round(s.co2_kg || 0));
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
        <span class="eyebrow">${tr('heroEyebrow')}</span>
        <h1>${tr('heroTitle')}</h1>
        <p class="hero-lead">${tr('heroLead')}</p>
        <div class="flow-steps">
          <div class="flow-step" style="--i:0"><span class="step-num">1</span><div><strong>${tr('step1Title')}</strong><span>${tr('step1Desc')}</span></div></div>
          <div class="flow-step" style="--i:1"><span class="step-num">2</span><div><strong>${tr('step2Title')}</strong><span>${tr('step2Desc')}</span></div></div>
          <div class="flow-step" style="--i:2"><span class="step-num">3</span><div><strong>${tr('step3Title')}</strong><span>${tr('step3Desc')}</span></div></div>
        </div>
        ${areaNames.length ? `<div class="area-ribbon">${areaNames.map((a, i) => `<span class="mini-tag" style="--i:${i}">📍 ${esc(a)}</span>`).join('')}</div>` : ''}
      </div>

      <div class="auth-panel">
        <div class="tabs" style="--tab-count:2;--tab-index:${reg ? 1 : 0}">
          <div class="tab-indicator"></div>
          <button type="button" class="${reg ? '' : 'active'}" data-m="login">${tr('loginTab')}</button>
          <button type="button" class="${reg ? 'active' : ''}" data-m="register">${tr('regTab')}</button>
        </div>

        <form class="box" id="auth">
          ${reg ? `
            <label class="full">${tr('lblNameOrg')}<input name="name" required minlength="2" placeholder="e.g. Netaji Hostel Mess"></label>
            <label>${tr('lblRole')}
              <select name="role" id="reg-role">
                <option value="donor">Donor (I have surplus food)</option>
                <option value="receiver">Receiver (NGO or volunteer)</option>
              </select>
            </label>
            <label>${tr('lblPhone')}<input name="phone" required inputmode="tel" minlength="10" placeholder="10-digit number"></label>
            <div class="proof-section" id="reg-ngo-proof" hidden>
              <h4>🛡️ NGO Verification Proof (helps Admin approve faster)</h4>
              ${proofFormFields({})}
            </div>
          ` : ''}
          <label class="full">${tr('lblEmail')}<input name="email" type="email" required placeholder="you@example.com"></label>
          <label class="full">${tr('lblPass')}
            <div class="pw-wrap">
              <input name="password" type="password" required minlength="8" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="Minimum 8 characters">
              <button class="pw-eye" type="button" id="toggle-pw">Show</button>
            </div>
          </label>
          <div class="err full" id="err"></div>
          <button class="btn full" type="submit">${reg ? tr('regBtn') : tr('loginBtn')}</button>
        </form>

        ${!reg ? `
          <div class="demo-box">
            <div class="demo-title">${tr('demoTitle')}</div>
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

  $$('[data-m]', $('#app')).forEach((b) => { b.onclick = () => { mode = b.dataset.m; authView(); }; });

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

  let regProofDoc = null;
  const regRole = $('#reg-role');
  const regProofBox = $('#reg-ngo-proof');
  if (regRole && regProofBox) {
    const syncRoleBox = () => { regProofBox.hidden = regRole.value !== 'receiver'; };
    regRole.onchange = syncRoleBox;
    syncRoleBox();
    const pf = $('#proof-file');
    if (pf) pf.onchange = () => readProofFile(pf.files[0], (doc) => {
      regProofDoc = doc;
      $('#proof-file-label').textContent = '✅ Attached: ' + doc.name;
    });
  }

  $('#auth').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('[type=submit]', e.target);
    btn.disabled = true;
    $('#err').textContent = '';
    try {
      const payload = Object.fromEntries(new FormData(e.target));
      if (reg && payload.role === 'receiver' && regProofDoc) {
        payload.proof_doc_name = regProofDoc.name;
        payload.proof_doc_data = regProofDoc.data;
      }
      me = (await api(reg ? '/register' : '/login', 'POST', payload)).user;
      toast(`Welcome${me.name ? ', ' + me.name : ''}!`);
      await render();
    } catch (er) {
      $('#err').textContent = er.message;
      btn.disabled = false;
    }
  };
}

/* ---------- Donor View ---------- */
function donorClaimsHTML(l) {
  const claims = l.claims || [];
  if (!claims.length) return '';
  return claims.map((c) => {
    const eta = c.pickup_deadline ? leftInfo(c.pickup_deadline, c.claimed_at) : null;
    return `
    <div class="handover-box">
      <div>
        <strong>${esc(c.receiver_name)}</strong> (${Number(c.servings)} servings)
        ${c.volunteer_name ? `<div class="meta">🚴 Rider: ${esc(c.volunteer_name)} ${c.volunteer_phone ? `(${esc(c.volunteer_phone)})` : ''}</div>` : ''}
        ${c.status === 'claimed'
          ? `<div style="margin-top:4px"><span class="hint">Give PIN to rider:</span> <button type="button" class="pin-code" data-copy-pin="${esc(c.pickup_code)}">🔐 ${esc(c.pickup_code)}</button>${eta ? ` <span class="hint">· ETA: ${eta.text}</span>` : ''}</div>`
          : '<div class="meta">✅ Handover completed</div>'}
      </div>
      <div class="chip-row">
        ${c.receiver_phone ? `<a class="btn ghost sm" href="tel:${esc(String(c.receiver_phone).replace(/[^+\d]/g, ''))}">📞 Call</a>` : ''}
        ${c.status === 'claimed' ? `<button type="button" class="btn sm" data-donor-handover="${c.id}">Confirm handover</button>` : ''}
      </div>
    </div>`;
  }).join('');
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
        <h2>${tr('postTitle')}</h2>
        <form class="box" id="post">
          <div class="full">
            <div class="hint" style="margin-bottom:6px">Quick presets</div>
            <div class="chip-row">
              ${FOOD_PRESETS.map((p, idx) => `<button type="button" class="chip" data-preset="${idx}">${p.label}</button>`).join('')}
            </div>
          </div>

          <label class="full">${tr('lblFood')}
            <input name="food" required minlength="2" placeholder="e.g. Rice, dal and vegetables">
          </label>

          <div class="full">
            <div class="hint" style="margin-bottom:6px">Dietary category</div>
            <input type="hidden" name="dietary" value="veg">
            <div class="chip-row" id="diet-chips">
              ${Object.entries(DIET_META).map(([k, v]) => `<button type="button" class="chip ${k === 'veg' ? 'active' : ''}" data-diet="${k}">${v.icon} ${tr(v.key)}</button>`).join('')}
            </div>
          </div>

          <label>${tr('lblServings')}
            <input name="servings" type="number" min="1" max="1000" value="25" required>
            <div class="chip-row">
              ${[10, 25, 50, 100].map((n) => `<button type="button" class="chip" data-serv="${n}">${n}</button>`).join('')}
            </div>
          </label>

          <label>${tr('lblHours')}
            <input name="hours" type="number" min="0.5" max="12" step="0.5" value="3" required>
            <div class="chip-row">
              ${[1, 2, 3, 6].map((h) => `<button type="button" class="chip" data-hrs="${h}">${h}h</button>`).join('')}
            </div>
          </label>

          <label>${tr('lblArea')}
            <select name="area">${names.map((a) => `<option>${esc(a)}</option>`).join('')}</select>
          </label>

          <label>${tr('lblSpot')}
            <input name="address" required placeholder="e.g. Kitchen back door">
          </label>

          <label>${tr('lblCooked')}
            <input name="cooked_at" maxlength="40" placeholder="e.g. Today 7:30 PM">
          </label>

          <label>Food photo (optional)
            <label class="file-drop" style="padding:8px 10px">
              <span id="food-photo-label">📷 Attach photo</span>
              <input type="file" id="food-photo" accept="image/png,image/jpeg,image/webp">
            </label>
          </label>

          <div class="full">
            <div class="hint" style="margin-bottom:6px">Allergens present (if any)</div>
            <div class="chip-row" id="allergen-chips">
              ${Object.entries(ALLERGEN_META).map(([k, label]) => `<button type="button" class="chip" data-all="${k}">${label}</button>`).join('')}
            </div>
          </div>

          <label class="full">${tr('lblNotes')}
            <input name="notes" maxlength="200" placeholder="e.g. Bring steel vessels; call security at Gate 2">
          </label>

          <div class="full">
            <label class="check-row">
              <input type="checkbox" name="safety_confirmed" required checked>
              <span>${tr('lblSafety')}</span>
            </label>
          </div>

          <div class="full">
            <div class="hint" style="margin-bottom:6px">Click the map (or drag the pin) to mark the exact pickup location.</div>
            <div class="map-shell" style="margin-bottom:0">
              <button type="button" class="btn ghost sm map-overlay-btn" id="gps-btn">📍 Use my GPS</button>
              <div id="pick" class="map" style="height:240px"></div>
            </div>
          </div>

          <button class="btn full" type="submit">${tr('shareBtn')}</button>
        </form>
      </div>

      <div>
        <div class="toolbar" style="margin-top:26px">
          <h2 style="margin:0">${tr('yourListings')} (${mine.length})</h2>
          <button type="button" class="btn ghost sm" id="donor-cert">${tr('certBtn')}</button>
        </div>
        <div class="tabs" style="--tab-count:3;--tab-index:${donorTab === 'all' ? 0 : donorTab === 'active' ? 1 : 2}">
          <div class="tab-indicator"></div>
          <button type="button" class="${donorTab === 'all' ? 'active' : ''}" data-dtab="all">${tr('all')}</button>
          <button type="button" class="${donorTab === 'active' ? 'active' : ''}" data-dtab="active">${tr('active')}</button>
          <button type="button" class="${donorTab === 'done' ? 'active' : ''}" data-dtab="done">${tr('history')}</button>
        </div>

        <div class="card-list">
          ${filtered.length ? filtered.map((l, i) => `
            <div class="card" style="--i:${i}" data-card-id="${l.id}">
              ${l.has_photo ? `<img class="food-thumb" src="/api/listings/${l.id}/photo" alt="Food photo" data-zoom-photo="/api/listings/${l.id}/photo" data-zoom-title="${esc(l.food)}">` : ''}
              <div class="card-main">
                <h3>
                  <span>${esc(l.food)}</span>
                  ${dietBadge(l.dietary)}
                  <span class="servings-badge">${Number(l.servings)}${l.total_servings && l.total_servings !== l.servings ? ' / ' + Number(l.total_servings) : ''} left</span>
                </h3>
                <div class="meta">📍 ${esc(l.area)} · ${esc(l.address)}${l.cooked_at ? ' · 🍳 ' + esc(l.cooked_at) : ''}</div>
                ${l.notes ? `<div class="note-line">📝 ${esc(l.notes)}</div>` : ''}
                ${allergensHTML(l.allergens)}
                ${l.status === 'available' ? freshnessHTML(l) : ''}
                ${donorClaimsHTML(l)}
                ${l.rating ? `<div class="meta" style="margin-top:6px"><span class="rating-pill">${'⭐'.repeat(l.rating.stars)}</span> ${l.rating.comment ? '“' + esc(l.rating.comment) + '”' : ''}</div>` : ''}
              </div>
              <div class="card-actions">
                ${pill(l.status)}
                <button type="button" class="btn ghost sm" data-repost="${l.id}">${tr('repost')}</button>
                ${l.status === 'available' && l.servings === l.total_servings ? `<button class="btn danger sm" data-cancel="${l.id}">${tr('cancel')}</button>` : ''}
              </div>
            </div>
          `).join('') : `<div class="empty"><span class="empty-emoji">🌱</span>${tr('emptyDonor')}</div>`}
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

  let foodPhoto = null;
  const fpInput = $('#food-photo');
  if (fpInput) {
    fpInput.onchange = () => compressFoodImage(fpInput.files[0], (img) => {
      foodPhoto = img.data;
      $('#food-photo-label').textContent = '✅ ' + img.name;
    });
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

  const setDiet = (val) => {
    $('[name=dietary]').value = val;
    $$('#diet-chips [data-diet]').forEach((c) => c.classList.toggle('active', c.dataset.diet === val));
  };
  $$('#diet-chips [data-diet]').forEach((b) => { b.onclick = () => setDiet(b.dataset.diet); });
  $$('#allergen-chips [data-all]').forEach((b) => { b.onclick = () => b.classList.toggle('active'); });

  $$('[data-preset]').forEach((b) => {
    b.onclick = () => {
      const p = FOOD_PRESETS[Number(b.dataset.preset)];
      $('[name=food]').value = p.text;
      $('[name=servings]').value = p.servings;
      setDiet(p.dietary);
      toast(`Filled preset: ${p.text}`);
    };
  });
  $$('[data-serv]').forEach((b) => { b.onclick = () => { $('[name=servings]').value = b.dataset.serv; }; });
  $$('[data-hrs]').forEach((b) => { b.onclick = () => { $('[name=hours]').value = b.dataset.hrs; }; });
  $$('[data-dtab]').forEach((b) => { b.onclick = () => { donorTab = b.dataset.dtab; donorView(); }; });

  $('#post').onsubmit = (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    b.safety_confirmed = $('[name=safety_confirmed]', e.target).checked;
    b.allergens = $$('#allergen-chips .chip.active').map((c) => c.dataset.all);
    if (foodPhoto) b.photo_data = foodPhoto;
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

  $$('[data-donor-handover]').forEach((b) => {
    b.onclick = () => guard(
      () => api(`/claims/${b.dataset.donorHandover}/donor-handover`, 'POST'),
      'Handover confirmed!',
      { celebrate: true }
    );
  });

  $$('[data-repost]').forEach((b) => {
    b.onclick = () => {
      const l = mine.find((x) => x.id === Number(b.dataset.repost));
      if (!l) return;
      const form = $('#post');
      $('[name=food]', form).value = l.food;
      $('[name=servings]', form).value = l.total_servings || l.servings;
      $('[name=area]', form).value = l.area;
      $('[name=address]', form).value = l.address;
      $('[name=notes]', form).value = l.notes || '';
      $('[name=cooked_at]', form).value = '';
      setDiet(l.dietary || 'veg');
      const alSet = new Set(l.allergens || []);
      $$('#allergen-chips [data-all]').forEach((c) => c.classList.toggle('active', alSet.has(c.dataset.all)));
      if (m && l.lat != null && l.lng != null) {
        m.flyTo([l.lat, l.lng], 15, { duration: 0.6 });
        place({ lat: l.lat, lng: l.lng });
      }
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('[name=hours]', form).focus();
      toast('Pre-filled from past listing! Confirm hours and click Share.');
    };
  });

  const dCert = $('#donor-cert');
  if (dCert) dCert.onclick = openCertificateModal;

  bindPinCopy();
  bindPhotoZoom();
}

function bindPinCopy() {
  $$('[data-copy-pin]').forEach((b) => {
    b.onclick = () => {
      const pin = b.dataset.copyPin;
      navigator.clipboard?.writeText(pin).catch(() => {});
      toast(`Handover PIN ${pin} copied`);
    };
  });
}

function bindPhotoZoom() {
  $$('[data-zoom-photo]').forEach((el) => {
    el.onclick = () => openPhotoModal(el.dataset.zoomPhoto, el.dataset.zoomTitle || 'Food photo');
  });
}

/* ---------- Receiver View ---------- */
async function receiverView() {
  const [list, claims] = await Promise.all([api('/listings'), api('/my/claims')]);
  const pending = claims.filter((c) => c.status === 'claimed');
  const rescued = claims.filter((c) => c.status === 'picked');

  const uniqueAreas = ['All', ...new Set(list.map((l) => l.area))];
  if (!uniqueAreas.includes(areaFilter)) areaFilter = 'All';

  const refCoords = getRefCoords();
  const withDist = list.map((l) => ({
    ...l,
    distKm: refCoords ? distanceKm(refCoords.lat, refCoords.lng, l.lat, l.lng) : null,
  }));

  const visible = withDist
    .filter((l) => (areaFilter === 'All' || l.area === areaFilter) && (dietFilter === 'All' || (l.dietary || 'veg') === dietFilter))
    .sort((a, b) => {
      if (sortBy === 'servings') return b.servings - a.servings;
      if (sortBy === 'distance') {
        if (a.distKm == null && b.distKm == null) return a.expires - b.expires;
        if (a.distKm == null) return 1;
        if (b.distKm == null) return -1;
        return a.distKm - b.distKm;
      }
      return a.expires - b.expires;
    });

  const urgentOne = list.find((l) => leftInfo(l.expires, l.created).mins <= 45);
  const vStatus = me.verify_status || (me.verified ? 'approved' : 'unverified');

  $('#app').innerHTML = `
    ${me.verified ? '' : `
      <div class="banner ${vStatus === 'changes_requested' ? 'urgent' : 'warn'}" style="flex-direction:column;align-items:stretch">
        <div style="display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap">
          <div style="display:flex;gap:12px;align-items:flex-start">
            <span class="banner-icon">${vStatus === 'changes_requested' ? '⚠️' : '🛡️'}</span>
            <div>
              <strong>${vStatus === 'changes_requested' ? 'Admin requested changes to your NGO proof' : vStatus === 'pending_review' ? 'Verification proof submitted — under admin review' : 'Verify your NGO to unlock claiming'}</strong>
              <p>${vStatus === 'changes_requested' && me.admin_note ? 'Admin feedback: “' + esc(me.admin_note) + '”' : 'Submit your Registration / Darpan ID, address, and certificate so an admin can confirm your organisation is genuine.'}</p>
            </div>
          </div>
          <button type="button" class="btn sm" id="toggle-proof-form">${me.reg_number ? '✏️ Update proof' : '📄 Submit NGO proof'}</button>
        </div>
        ${me.reg_number ? `
          <div class="dossier-grid">
            <div class="dossier-row"><strong>${esc(me.org_type || 'Organisation')}</strong> · ID: <code>${esc(me.reg_number)}</code> ${me.has_proof_doc ? `<button type="button" class="chip" id="my-proof-view">📄 ${esc(me.proof_doc_name || 'View certificate')}</button>` : ''}</div>
            <div class="meta">📍 ${esc(me.org_address || '')}${me.org_about ? ' · ' + esc(me.org_about) : ''}</div>
          </div>` : ''}
        <form class="proof-section" id="ngo-proof-form" hidden style="margin-top:8px">
          <h4>🛡️ Submit NGO Verification Dossier</h4>
          ${proofFormFields(me)}
          <div class="full" style="display:flex;justify-content:flex-end;gap:8px">
            <button type="button" class="btn ghost sm" id="cancel-proof-form">Cancel</button>
            <button type="submit" class="btn sm">Submit for admin review</button>
          </div>
        </form>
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
      <h2 style="margin:0">${tr('availTitle')} (${visible.length})</h2>
      <div class="chip-row">
        <button type="button" class="chip ${myCoords ? 'active' : ''}" id="rcv-gps" title="Sort by distance from your GPS">${myCoords ? '📍 GPS On' : '📍 Use GPS'}</button>
        <button type="button" class="chip ${sortBy === 'expires' ? 'active' : ''}" data-sort="expires">${tr('expSoon')}</button>
        <button type="button" class="chip ${sortBy === 'servings' ? 'active' : ''}" data-sort="servings">${tr('mostServ')}</button>
        <button type="button" class="chip ${sortBy === 'distance' ? 'active' : ''}" data-sort="distance">${tr('nearest')}</button>
      </div>
    </div>

    ${list.length ? `
      <div class="toolbar" style="margin-bottom:14px">
        <div class="chip-row">
          ${uniqueAreas.map((a) => `<button type="button" class="chip ${areaFilter === a ? 'active' : ''}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}
        </div>
        <div class="chip-row">
          <button type="button" class="chip ${dietFilter === 'All' ? 'active' : ''}" data-df="All">${tr('allFood')}</button>
          ${Object.entries(DIET_META).map(([k, v]) => `<button type="button" class="chip ${dietFilter === k ? 'active' : ''}" data-df="${k}">${v.icon} ${tr(v.key)}</button>`).join('')}
        </div>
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
          const waMsg = `Surplus food in ${l.area}: ${l.food} (${l.servings} servings) from ${l.donor}. ${info.text}!`;
          return `
            <div class="card ${info.state === 'urgent' ? 'urgent-card' : ''}" style="--i:${i}" data-listing-card="${l.id}">
              ${l.has_photo ? `<img class="food-thumb" src="/api/listings/${l.id}/photo" alt="Food photo" data-zoom-photo="/api/listings/${l.id}/photo" data-zoom-title="${esc(l.food)}">` : ''}
              <div class="card-main">
                <h3>
                  <span>${esc(l.food)}</span>
                  ${dietBadge(l.dietary)}
                  <span class="servings-badge">${Number(l.servings)}${l.total_servings && l.total_servings !== l.servings ? ' / ' + Number(l.total_servings) : ''} servings</span>
                </h3>
                <div class="meta">🏠 ${esc(l.donor)} ${donorRatingHTML(l)} · 📍 ${esc(l.area)}${l.address ? ', ' + esc(l.address) : ''}${l.distKm != null ? ` · <strong>${l.distKm.toFixed(1)} km away</strong>` : ''}${l.cooked_at ? ' · 🍳 ' + esc(l.cooked_at) : ''}</div>
                ${l.notes ? `<div class="note-line">📝 ${esc(l.notes)}</div>` : ''}
                ${allergensHTML(l.allergens)}
                ${freshnessHTML(l)}
              </div>
              <div class="card-actions">
                <a class="btn ghost sm" href="${waShareUrl(waMsg)}" target="_blank" rel="noopener noreferrer" title="Share on WhatsApp">📲</a>
                <button class="btn" data-claim="${l.id}" ${me.verified ? '' : 'disabled'}>${tr('claim')}</button>
              </div>
            </div>`;
        }).join('') : `<div class="empty"><span class="empty-emoji">🍽️</span>${tr('emptyReceiver')}</div>`}
      </div>
    </div>

    <h2>${tr('pickupsTitle')} (${pending.length})</h2>
    <div class="card-list">
      ${pending.length ? pending.map((l, i) => {
        const hasCoords = Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng));
        const mapsUrl = hasCoords ? `https://www.google.com/maps/dir/?api=1&destination=${Number(l.lat)},${Number(l.lng)}` : '';
        const cleanPhone = l.donor_phone ? String(l.donor_phone).replace(/[^+\d]/g, '') : '';
        return `
          <div class="card" style="--i:${i}">
            ${l.has_photo ? `<img class="food-thumb" src="/api/listings/${l.id}/photo" alt="Food photo" data-zoom-photo="/api/listings/${l.id}/photo" data-zoom-title="${esc(l.food)}">` : ''}
            <div class="card-main">
              <h3><span>${esc(l.food)}</span>${dietBadge(l.dietary)}<span class="servings-badge">${Number(l.servings)} servings</span></h3>
              <div class="meta">🏠 ${esc(l.donor)} · 📍 ${esc(l.area)}, ${esc(l.address)}</div>
              ${l.notes ? `<div class="note-line">📝 ${esc(l.notes)}</div>` : ''}
              ${allergensHTML(l.allergens)}
              ${freshnessHTML(l)}
              <div class="handover-box">
                <div>
                  ${l.volunteer_name ? `🚴 Rider: <strong>${esc(l.volunteer_name)}</strong> ${l.volunteer_phone ? `(${esc(l.volunteer_phone)})` : ''}` : '<span class="hint">No rider assigned yet — ask donor for the 4-digit PIN at pickup</span>'}
                  ${l.pickup_deadline ? `<div class="hint">⏱️ Collect within ${leftInfo(l.pickup_deadline, l.created).text} (auto-releases if uncollected)</div>` : ''}
                </div>
                <div class="chip-row">
                  ${cleanPhone ? `<a class="btn ghost sm" href="tel:${esc(cleanPhone)}">📞 Call Donor</a>` : ''}
                  <button type="button" class="btn ghost sm" data-rider="${l.claim_id}">${tr('assignRider')}</button>
                  <button type="button" class="btn ghost sm" data-pass="${l.claim_id}">${tr('pickupPass')}</button>
                </div>
              </div>
            </div>
            <div class="card-actions">
              ${mapsUrl ? `<a class="btn ghost sm" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">${tr('directions')}</a>` : ''}
              <button class="btn danger sm" data-unclaim="${l.claim_id}">${tr('release')}</button>
              <button class="btn" data-pick="${l.claim_id}">${tr('markPicked')}</button>
            </div>
          </div>`;
      }).join('') : `<div class="empty"><span class="empty-emoji">🛵</span>${tr('emptyPickups')}</div>`}
    </div>

    ${rescued.length ? `
      <div class="toolbar" style="margin-top:26px">
        <h2 style="margin:0">${tr('rescuesTitle')} (${rescued.length})</h2>
        <button type="button" class="btn ghost sm" id="rcv-cert">${tr('certBtn')}</button>
      </div>
      <div class="card-list">
        ${rescued.slice(0, 8).map((l, i) => `
          <div class="card" style="--i:${i}">
            <div class="card-main">
              <h3><span>${esc(l.food)}</span>${dietBadge(l.dietary)}<span class="servings-badge">${Number(l.servings)} meals</span></h3>
              <div class="meta">From ${esc(l.donor)} · ${esc(l.area)}</div>
              ${l.rating ? `<div class="meta" style="margin-top:4px"><span class="rating-pill">${'⭐'.repeat(l.rating.stars)} Rated</span> ${l.rating.comment ? '· “' + esc(l.rating.comment) + '”' : ''}</div>` : ''}
            </div>
            <div class="card-actions">
              ${l.rating ? pill('picked') : `<button class="btn ghost sm" data-rate="${l.id}">${tr('rateDonor')}</button>`}
            </div>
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

  const rcvGps = $('#rcv-gps');
  if (rcvGps) {
    rcvGps.onclick = () => {
      if (!navigator.geolocation) return toast('Geolocation not supported in this browser', 'err');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          myCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'GPS' };
          sortBy = 'distance';
          toast('Sorted by distance from your GPS!');
          receiverView();
        },
        () => toast('Could not access GPS location', 'err'),
        { timeout: 6000 }
      );
    };
  }

  $$('[data-area]').forEach((b) => { b.onclick = () => { areaFilter = b.dataset.area; receiverView(); }; });
  $$('[data-df]').forEach((b) => { b.onclick = () => { dietFilter = b.dataset.df; receiverView(); }; });
  $$('[data-sort]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.sort === 'distance' && !getRefCoords()) {
        if (rcvGps) rcvGps.click();
        return;
      }
      sortBy = b.dataset.sort;
      receiverView();
    };
  });

  $$('[data-claim]').forEach((b) => {
    b.onclick = () => {
      const listing = visible.find((x) => x.id === Number(b.dataset.claim));
      if (!listing) return;
      openConfirmClaim(listing, (claimBody) =>
        guard(() => api(`/listings/${listing.id}/claim`, 'POST', claimBody), 'Claimed! Ask the donor for the 4-digit PIN at pickup.', {
          cardEl: b.closest('.card'),
        })
      );
    };
  });

  $$('[data-unclaim]').forEach((b) => {
    b.onclick = () => guard(
      () => api(`/claims/${b.dataset.unclaim}/unclaim`, 'POST'),
      'Claim released so another NGO can rescue it',
      { cardEl: b.closest('.card') }
    );
  });

  $$('[data-pick]').forEach((b) => {
    b.onclick = () => {
      const claim = pending.find((x) => x.claim_id === Number(b.dataset.pick));
      if (claim) openPinPickupModal(claim);
    };
  });

  $$('[data-rider]').forEach((b) => {
    b.onclick = () => {
      const claim = pending.find((x) => x.claim_id === Number(b.dataset.rider));
      if (claim) openRiderModal(claim);
    };
  });

  $$('[data-pass]').forEach((b) => {
    b.onclick = () => {
      const claim = pending.find((x) => x.claim_id === Number(b.dataset.pass));
      if (claim) openPickupPassModal(claim);
    };
  });

  $$('[data-rate]').forEach((b) => {
    b.onclick = () => {
      const listing = rescued.find((x) => x.id === Number(b.dataset.rate));
      if (listing) openRateModal(listing);
    };
  });

  const pfToggle = $('#toggle-proof-form');
  const pfForm = $('#ngo-proof-form');
  if (pfToggle && pfForm) {
    let uploadedDoc = null;
    pfToggle.onclick = () => { pfForm.hidden = !pfForm.hidden; };
    const pfCancel = $('#cancel-proof-form');
    if (pfCancel) pfCancel.onclick = () => { pfForm.hidden = true; };
    const pfInput = $('#proof-file', pfForm);
    if (pfInput) pfInput.onchange = () => readProofFile(pfInput.files[0], (doc) => {
      uploadedDoc = doc;
      $('#proof-file-label', pfForm).textContent = '✅ Attached: ' + doc.name;
    });
    pfForm.onsubmit = (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(pfForm));
      if (uploadedDoc) {
        body.proof_doc_name = uploadedDoc.name;
        body.proof_doc_data = uploadedDoc.data;
      }
      guard(async () => {
        me = (await api('/receiver/verification', 'POST', body)).user;
      }, 'Verification proof submitted for admin review!');
    };
  }
  const myProofBtn = $('#my-proof-view');
  if (myProofBtn) myProofBtn.onclick = () => openProofModal(me);
  const rCert = $('#rcv-cert');
  if (rCert) rCert.onclick = openCertificateModal;

  bindPhotoZoom();
}

/* ---------- Admin View & CSV Export & Audit Log ---------- */
function exportCsv(listings) {
  const safeCell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const header = ['ID', 'Food', 'Dietary', 'Remaining', 'TotalServings', 'Donor', 'Receiver', 'Area', 'Status', 'Created'];
  const rows = listings.map((l) => [
    l.id, l.food, l.dietary, l.servings, l.total_servings, l.donor, l.receiver || '', l.area, l.status, new Date(l.created).toISOString(),
  ]);
  const csv = [header, ...rows].map((r) => r.map(safeCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `plateback-report-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('CSV report downloaded');
}

async function adminView() {
  killMap();
  const [users, listings, statsData, audit] = await Promise.all([
    api('/admin/users'),
    api('/admin/listings'),
    api('/stats'),
    api('/admin/audit'),
  ]);
  const pendingCount = users.filter((u) => !u.verified).length;
  const verifiedCount = users.filter((u) => u.verified).length;
  const activeCount = listings.filter((l) => l.status === 'available' || l.status === 'claimed').length;
  const rescuedMeals = statsData.meals || 0;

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
      <h2 style="margin:0">${tr('approvalsTitle')}</h2>
      <div class="chip-row">
        <input id="admin-search" type="search" value="${esc(adminQuery)}" placeholder="Search NGOs, food, or donors…" style="max-width:240px">
        <button type="button" class="btn ghost sm" id="export-csv">${tr('exportCsv')}</button>
        <a class="btn ghost sm" href="/api/admin/backup" download>${tr('backupBtn')}</a>
      </div>
    </div>

    <div class="card-list">
      ${fUsers.length ? fUsers.map((u, i) => {
        const st = u.verified ? 'approved' : (u.verify_status || 'unverified');
        const stLabel = st === 'approved' ? 'Verified NGO' : st === 'pending_review' ? 'Proof submitted' : st === 'changes_requested' ? 'Changes requested' : 'No proof yet';
        const hasProof = Boolean(u.reg_number || u.has_proof_doc || u.org_address);
        return `
        <div class="card" style="--i:${i}">
          <div class="card-main">
            <h3><span>${esc(u.name)}</span><span class="role-tag ${u.verified ? '' : 'pending'}">${stLabel}</span></h3>
            <div class="meta">✉️ ${esc(u.email)} · 📞 ${esc(u.phone)}</div>
            ${hasProof ? `
              <div class="dossier-grid">
                <div class="dossier-row">
                  <span>🏛️ <strong>${esc(u.org_type || 'Organisation')}</strong></span>
                  ${u.reg_number ? `<span>· Reg ID: <code>${esc(u.reg_number)}</code></span>` : ''}
                  ${u.reg_number ? `<a class="chip" href="https://ngodarpan.gov.in/index.php/search/" target="_blank" rel="noopener noreferrer">🔍 Check Darpan</a>` : ''}
                </div>
                ${u.org_address ? `<div class="meta">📍 ${esc(u.org_address)}</div>` : ''}
                ${u.org_about ? `<div class="meta">📝 ${esc(u.org_about)}</div>` : ''}
                <div class="dossier-row">
                  ${u.has_proof_doc ? `<button type="button" class="chip" data-view-proof="${u.id}">📄 View certificate (${esc(u.proof_doc_name || 'file')})</button>` : '<span class="hint">⚠️ No certificate image/PDF uploaded</span>'}
                  ${u.proof_url ? `<a class="chip" href="${esc(u.proof_url)}" target="_blank" rel="noopener noreferrer">🌐 Official link ↗</a>` : ''}
                </div>
                ${u.admin_note ? `<div class="note-line">Admin note: ${esc(u.admin_note)}</div>` : ''}
              </div>
            ` : '<div class="note-line">⚠️ This signup has not submitted registration proof yet. Ask them to upload their NGO certificate before approving.</div>'}
          </div>
          <div class="card-actions">
            <button class="btn ghost sm" data-reset-pw="${u.id}">🔑 Reset PW</button>
            ${!u.verified ? `<button class="btn ghost sm" data-req-changes="${u.id}">Request changes</button>` : ''}
            <button class="btn ${u.verified ? 'ghost' : ''}" data-ver="${u.id}" data-to="${u.verified ? 0 : 1}">${u.verified ? 'Revoke' : 'Approve NGO'}</button>
          </div>
        </div>`;
      }).join('') : '<div class="empty"><span class="empty-emoji">🔍</span>No matching receivers.</div>'}
    </div>

    <h2>${tr('allListingsTitle')} (${fListings.length})</h2>
    <div class="card-list">
      ${fListings.length ? fListings.map((l, i) => `
        <div class="card" style="--i:${i}">
          <div class="card-main">
            <h3><span>${esc(l.food)}</span>${dietBadge(l.dietary)}<span class="servings-badge">${Number(l.servings)} / ${Number(l.total_servings)} left</span></h3>
            <div class="meta">🏠 ${esc(l.donor)} · 📍 ${esc(l.area)}${l.receiver ? ' · Last claimed by ' + esc(l.receiver) : ''}</div>
          </div>
          <div class="card-actions">
            ${pill(l.status)}
            ${['available', 'claimed'].includes(l.status) ? `<button class="btn danger sm" data-del="${l.id}">Remove</button>` : ''}
          </div>
        </div>`).join('') : '<div class="empty"><span class="empty-emoji">📭</span>No matching listings.</div>'}
    </div>

    <h2>${tr('auditTitle')} (${audit.length})</h2>
    <div class="audit-list">
      ${audit.length ? audit.map((a) => `
        <div class="audit-row">
          <span><strong>${esc(a.actor_name || 'Admin')}</strong> · ${esc(a.action)} (${esc(a.target_type)} #${Number(a.target_id)})${a.detail ? ': ' + esc(a.detail) : ''}</span>
          <span class="hint">${new Date(a.created).toLocaleString()}</span>
        </div>`).join('') : '<div class="hint">No admin audit entries yet.</div>'}
    </div>`;

  $('#export-csv').onclick = () => exportCsv(listings);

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
  $$('[data-view-proof]').forEach((b) => {
    b.onclick = () => {
      const u = users.find((x) => x.id === Number(b.dataset.viewProof));
      if (u) openProofModal(u);
    };
  });
  $$('[data-req-changes]').forEach((b) => {
    b.onclick = () => {
      const u = users.find((x) => x.id === Number(b.dataset.reqChanges));
      if (u) openRequestChangesModal(u);
    };
  });
  $$('[data-reset-pw]').forEach((b) => {
    b.onclick = async () => {
      try {
        const res = await api(`/admin/users/${b.dataset.resetPw}/reset-password`, 'POST');
        navigator.clipboard?.writeText(res.temp_password).catch(() => {});
        toast(`Temporary password (copied): ${res.temp_password}`);
      } catch (e) { toast(e.message, 'err'); }
    };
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

/* ---------- No-Login Rider Pass View ---------- */
async function riderPassView(token) {
  killMap();
  $('#app').innerHTML = skeletons(2);
  try {
    const p = await api(`/pass/${token}`);
    const hasCoords = Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
    const mapsUrl = hasCoords ? `https://www.google.com/maps/dir/?api=1&destination=${Number(p.lat)},${Number(p.lng)}` : '';
    const cleanPhone = p.donor_phone ? String(p.donor_phone).replace(/[^+\d]/g, '') : '';
    $('#app').innerHTML = `
      <div style="max-width:600px;margin:0 auto">
        <div class="banner" style="justify-content:space-between;align-items:center">
          <div>
            <strong>🎫 Plateback Rider Handover Pass</strong>
            <p>For <strong>${esc(p.receiver)}</strong>${p.volunteer_name ? ' · Rider: ' + esc(p.volunteer_name) : ''}</p>
          </div>
          ${pill(p.status === 'released' ? 'cancelled' : p.status)}
        </div>

        <div class="card" style="flex-direction:column;align-items:stretch">
          ${p.has_photo ? `<img class="proof-preview-img" style="max-height:240px" src="/api/pass/${esc(token)}/photo" alt="Food photo">` : ''}
          <h3>
            <span>${esc(p.food)}</span>
            ${dietBadge(p.dietary)}
            <span class="servings-badge">${Number(p.servings)} servings</span>
          </h3>
          <div class="meta">🏠 <strong>Donor:</strong> ${esc(p.donor)}</div>
          <div class="meta">📍 <strong>Pickup:</strong> ${esc(p.area)}, ${esc(p.address)}</div>
          ${p.cooked_at ? `<div class="meta">🍳 <strong>Prepared:</strong> ${esc(p.cooked_at)}</div>` : ''}
          ${p.notes ? `<div class="note-line">📝 ${esc(p.notes)}</div>` : ''}
          ${allergensHTML(p.allergens)}
          ${p.status === 'claimed' ? freshnessHTML({ expires: p.pickup_deadline || p.expires, created: p.created }) : ''}

          <div class="chip-row" style="margin-top:10px">
            ${cleanPhone ? `<a class="btn ghost sm" href="tel:${esc(cleanPhone)}">📞 Call Donor</a>` : ''}
            ${mapsUrl ? `<a class="btn ghost sm" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">🧭 Google Maps Directions</a>` : ''}
          </div>

          ${p.status === 'claimed' ? `
            <div class="split-box" style="margin-top:14px">
              <label>Ask the donor for the 4-digit Handover PIN to complete pickup
                <input id="rp-pin" class="pin-input" inputmode="numeric" maxlength="4" placeholder="••••">
              </label>
              <button type="button" class="btn full" style="margin-top:10px" id="rp-submit">Verify PIN & Complete Pickup</button>
            </div>
          ` : p.status === 'picked'
            ? '<div class="banner" style="margin:12px 0 0"><span>🎉</span><div><strong>Pickup completed!</strong><p>Thank you for rescuing these meals.</p></div></div>'
            : '<div class="banner warn" style="margin:12px 0 0"><span>⚠️</span><div><strong>Pass no longer active</strong><p>This claim was released or expired.</p></div></div>'}
        </div>
      </div>`;

    const sub = $('#rp-submit');
    if (sub) {
      sub.onclick = async () => {
        const code = $('#rp-pin').value.trim();
        if (!/^\d{4}$/.test(code)) return toast('Enter the 4-digit PIN from the donor', 'err');
        sub.disabled = true;
        try {
          await api(`/pass/${token}/pickup`, 'POST', { code });
          burstConfetti();
          toast('Pickup verified & completed!', 'celebrate');
          riderPassView(token);
        } catch (err) {
          sub.disabled = false;
          toast(err.message, 'err');
        }
      };
    }
  } catch (e) {
    $('#app').innerHTML = `<div class="empty"><span class="empty-emoji">🎫</span>${esc(e.message)}</div>`;
  }
}

/* ---------- Header Identity & Render Loop ---------- */
function renderUserChip() {
  const who = $('#who');
  if (!me) { who.innerHTML = ''; return; }
  const initials = (me.name || 'U').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
  const pending = me.role === 'receiver' && !me.verified;
  who.innerHTML = `
    <button type="button" class="user-pill clickable" id="open-profile" title="Profile & alert settings">
      <span class="avatar">${esc(initials)}</span>
      <span>${esc(me.name)}</span>
      <span class="role-tag ${pending ? 'pending' : ''}">${pending ? 'Pending NGO' : esc(me.role)}</span>
    </button>`;
  $('#open-profile').onclick = openProfileModal;
}

async function render({ showSkeleton = false } = {}) {
  stats();
  renderUserChip();
  applyI18n();
  $('#logout').hidden = !me;
  const passMatch = /^\/pass\/([a-f0-9]+)$/i.exec(location.pathname);
  if (passMatch) return riderPassView(passMatch[1]);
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
  sse.addEventListener('update', (ev) => {
    const chip = $('#live-chip');
    if (chip) {
      chip.classList.add('flash');
      setTimeout(() => chip.classList.remove('flash'), 900);
    }
    try {
      const payload = JSON.parse(ev.data || '{}');
      if (payload.action === 'created') pushNotification(`New surplus food in ${payload.area || 'Agartala'}: ${payload.food || ''} (${payload.servings || ''} servings)`, payload.area);
      else if (payload.action === 'claimed') pushNotification(`Surplus listing claimed in ${payload.area || 'Agartala'}`, payload.area);
      else if (payload.action === 'picked') pushNotification('A food rescue pickup was just completed!');
      else if (payload.action === 'released') pushNotification('A claimed listing was released and is available again.');
      else if (payload.action === 'verified') pushNotification('An NGO verification status was updated.');
    } catch {}
    stats();
    if (me && !$('#modal-root').innerHTML) {
      const activeTag = document.activeElement?.tagName;
      if (me.role === 'donor' && (activeTag === 'INPUT' || activeTag === 'SELECT')) return;
      render();
    }
  });
}

$('#impact-btn').onclick = openImpactModal;
$('#logout').onclick = async () => {
  await api('/logout', 'POST');
  me = null;
  toast('Logged out');
  render();
};

initPWA();
initTheme();
initLanguage();
initNotifications();
setInterval(refreshCountdowns, 15000);
(async () => {
  areas = await api('/areas');
  me = (await api('/me')).user;
  await render({ showSkeleton: Boolean(me) });
  connectEvents();
})();
