/* مهامي — تطبيق المهام الإدارية
   بيانات محفوظة على الجهاز (localStorage) + نسخة احتياطية بملف.
   الألوان: أحمر = لم تُنجز · كهرماني = بانتظار موافقتك · أخضر = اعتمدتها بنفسك. */
'use strict';

var STORE_KEY = 'mahami.v1';
var PREVIEW = new URLSearchParams(location.search).has('preview');
var state = null;
var draft = { title: '', areaId: null, days: null, daysTouched: false, repeat: 'none', open: false };
var filter = { status: 'all', area: 'all' };
var storageError = false;
var lastSuggestedDays = null;

/* ---------------- utils ---------------- */
function $(sel, root) { return (root || document).querySelector(sel); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function uid() { return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); }
function pad(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function todayISO() { return ymd(new Date()); }
function addDays(date, n) { var x = new Date(date.getTime()); x.setDate(x.getDate() + n); return x; }
function parseISO(iso) { var p = String(iso).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
var AR_LONG = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
var AR_MED = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' });
var AR_FULL = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
function fmtDate(iso) { if (!iso) return ''; try { return AR_MED.format(parseISO(iso)); } catch (e) { return iso; } }
function fmtLong(iso) { if (!iso) return ''; try { return AR_LONG.format(parseISO(iso)); } catch (e) { return iso; } }
function dayDiff(iso) {
  if (!iso) return null;
  var a = parseISO(todayISO()).getTime(), b = parseISO(iso).getTime();
  return Math.round((b - a) / 86400000);
}
function relDay(iso) {
  var d = dayDiff(iso);
  if (d === null) return '';
  if (d === 0) return 'النهاردة';
  if (d === 1) return 'بكرة';
  if (d === -1) return 'امبارح';
  if (d < 0) return 'متأخر ' + Math.abs(d) + ' يوم';
  return 'بعد ' + d + ' يوم';
}

/* ---------------- model ---------------- */
var DURATIONS = [
  { d: 1, label: 'يوم' },
  { d: 2, label: 'يومين' },
  { d: 3, label: '3 أيام' },
  { d: 7, label: 'أسبوع' },
  { d: 14, label: 'أسبوعين' },
  { d: 28, label: '4 أسابيع' }
];

var AREA_DEFAULT_DAYS = { montage: 3, kitchen: 1, bag: 2, finance: 3, details: 3 };

/* قواعد محلية لمدة التنفيذ — دي الحاجة اللي هتتبدل بنداء الذكاء الاصطناعي لما نوصّله */
var DURATION_RULES = [
  [/حصر|جرد|إحصاء|احصاء|عدّ|تجميع|أرشفة|ارشفة/, 28],
  [/مونتاج|مونت|تحرير|مقاطع|ريلز/, 3],
  [/تصوير|شوت|فيديو/, 3],
  [/تصميم|بوست|جرافيك|هوية/, 3],
  [/كتاب|سيناريو|نص|محتوى|سكريبت/, 3],
  [/مراجعة|مراجع|تدقيق/, 2],
  [/شراء|تسوق|مشتريات|توريد/, 1],
  [/ميزانية|حساب|مالي|ماليات|فاتور|مصاريف|مصاريف/, 3],
  [/ترتيب|تنظيف|تجهيز|تنسيق|مخزن/, 1],
  [/شنطة|حقيبة|سفر/, 2],
  [/وصفات|أكل|طبخ|مطبخ|قائمة أكل/, 1]
];

function suggestDays(title, areaId) {
  var t = (title || '').trim();
  var days = null;
  if (t) {
    for (var i = 0; i < DURATION_RULES.length; i++) {
      if (DURATION_RULES[i][0].test(t)) { days = DURATION_RULES[i][1]; break; }
    }
  }
  if (days === null) days = AREA_DEFAULT_DAYS[areaId] || 3;
  /* قرّب لأقرب خيار متاح */
  var best = DURATIONS[0];
  for (var j = 0; j < DURATIONS.length; j++) {
    if (Math.abs(DURATIONS[j].d - days) < Math.abs(best.d - days)) best = DURATIONS[j];
  }
  return best.d;
}
function suggestGoalCount(days) { return Math.max(1, Math.round((days || 1) / 7)); }
function durationLabel(days) {
  for (var i = 0; i < DURATIONS.length; i++) if (DURATIONS[i].d === days) return DURATIONS[i].label;
  return days + ' يوم';
}

function defaultState() {
  return {
    version: 1,
    areas: [
      { id: 'montage', name: 'المونتاج' },
      { id: 'kitchen', name: 'المطبخ' },
      { id: 'bag', name: 'الشنطة' },
      { id: 'finance', name: 'الماليات' },
      { id: 'details', name: 'وكل التفاصيل' }
    ],
    tasks: [],
    notified: {},
    settings: { notifications: false, aiEnabled: false },
    meta: { createdAt: new Date().toISOString() }
  };
}

function loadState() {
  if (PREVIEW) return demoState();
  var raw = null;
  try { raw = localStorage.getItem(STORE_KEY); } catch (e) { storageError = true; }
  if (!raw) return defaultState();
  try {
    var s = JSON.parse(raw);
    if (!s || !Array.isArray(s.tasks) || !Array.isArray(s.areas)) return defaultState();
    s.notified = s.notified || {};
    s.settings = s.settings || { notifications: false, aiEnabled: false };
    return s;
  } catch (e) {
    return defaultState();
  }
}
function save() {
  if (PREVIEW) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    storageError = false;
  } catch (e) {
    storageError = true;
    toast('مش قادر أحفظ على الجهاز — جرّب تصدير نسخة');
  }
  if (window.MSync) window.MSync.schedule();
}

function areaName(id) {
  for (var i = 0; i < state.areas.length; i++) if (state.areas[i].id === id) return state.areas[i].name;
  return 'بدون قسم';
}
function getTask(id) {
  for (var i = 0; i < state.tasks.length; i++) if (state.tasks[i].id === id) return state.tasks[i];
  return null;
}
function goalStats(task) {
  var green = 0, review = 0, red = 0;
  task.goals.forEach(function (g) {
    if (g.status === 'green') green++;
    else if (g.status === 'review') review++;
    else red++;
  });
  return { green: green, review: review, red: red, total: task.goals.length };
}
function taskStatus(task) {
  var s = goalStats(task);
  if (s.total === 0) return 'red';
  if (s.red > 0) return 'red';
  if (s.review > 0) return 'review';
  return task.approved ? 'green' : 'review';
}
function taskNeedsApproval(task) {
  var s = goalStats(task);
  return s.total > 0 && s.red === 0 && s.review === 0 && !task.approved;
}
function pendingReviews() {
  var out = [];
  state.tasks.forEach(function (t) {
    t.goals.forEach(function (g) {
      if (g.status === 'review') out.push({ kind: 'goal', taskId: t.id, goalId: g.id, task: t, goal: g });
    });
    if (taskNeedsApproval(t)) out.push({ kind: 'task', taskId: t.id, task: t });
  });
  return out;
}
function statusLabel(s) {
  return s === 'green' ? 'معتمدة' : s === 'review' ? 'للمراجعة' : 'لم تُنجز';
}

/* ---------------- actions ---------------- */
function createTask(payload) {
  var title = payload.title.trim();
  if (!title) return null;
  var days = payload.days || suggestDays(title, payload.areaId);
  var task = {
    id: uid(),
    title: title,
    areaId: payload.areaId || (state.areas[0] && state.areas[0].id) || null,
    durationDays: days,
    repeat: payload.repeat && payload.repeat !== 'none' ? { freq: payload.repeat } : null,
    periodKey: null,
    createdAt: new Date().toISOString(),
    startDate: todayISO(),
    approved: false,
    goals: [],
    history: []
  };
  if (task.repeat) task.periodKey = periodKeyFor(task.repeat.freq);
  state.tasks.unshift(task);
  save();
  return task;
}

function addGoal(task, title, dueDate) {
  task.goals.push({
    id: uid(),
    title: title,
    dueDate: dueDate || null,
    status: 'red',
    createdAt: new Date().toISOString(),
    doneAt: null,
    approvedAt: null,
    feedback: ''
  });
  save();
}

/* مساعد التقسيم: يوزّع إجمالي الوحدات على أسابيع، هدف لكل أسبوع */
function buildSplit(task, totalUnits, unitName, weeks) {
  weeks = Math.max(1, Math.min(52, parseInt(weeks, 10) || 1));
  var units = parseInt(totalUnits, 10) || 0;
  var start = parseISO(todayISO());
  var perWeek = units > 0 ? Math.ceil(units / weeks) : 0;
  var made = [];
  for (var i = 0; i < weeks; i++) {
    var title;
    if (perWeek > 0) {
      var from = i * perWeek + 1;
      var to = Math.min(units, (i + 1) * perWeek);
      title = 'من ' + from + ' إلى ' + to + ' ' + (unitName || 'وحدة');
    } else {
      title = 'هدف الأسبوع ' + (i + 1);
    }
    addGoal(task, title, ymd(addDays(start, (i + 1) * 7)));
    made.push(title);
  }
  return made;
}

function markGoalDone(taskId, goalId) {
  var t = getTask(taskId); if (!t) return;
  var g = t.goals.filter(function (x) { return x.id === goalId; })[0];
  if (!g || g.status !== 'red') return;
  g.status = 'review';
  g.doneAt = new Date().toISOString();
  save();
  notify('هدف خلص — محتاج موافقتك', t.title + ' · ' + g.title, 'review-' + g.id);
  toast('اتحوّل للمراجعة — مش هيخضر غير لما توافق');
  render();
}
function approveGoal(taskId, goalId, feedback) {
  var t = getTask(taskId); if (!t) return;
  var g = t.goals.filter(function (x) { return x.id === goalId; })[0];
  if (!g) return;
  g.status = 'green';
  g.approvedAt = new Date().toISOString();
  if (feedback != null) g.feedback = feedback;
  save();
  if (taskNeedsApproval(t)) {
    notify('كل أهداف المهمة خلصت', t.title + ' — اعتمد المهمة عشان تخضر', 'task-' + t.id);
  }
  render();
}
function rejectGoal(taskId, goalId, feedback) {
  var t = getTask(taskId); if (!t) return;
  var g = t.goals.filter(function (x) { return x.id === goalId; })[0];
  if (!g) return;
  g.status = 'red';
  g.doneAt = null;
  g.approvedAt = null;
  if (feedback != null && feedback.trim()) g.feedback = feedback;
  save();
  toast('رجعت حمراء — لسه مش معتمدة');
  render();
}
function approveTask(taskId) {
  var t = getTask(taskId); if (!t) return;
  if (!taskNeedsApproval(t)) return;
  t.approved = true;
  t.approvedAt = new Date().toISOString();
  save();
  render();
}

/* ---------------- التكرار ---------------- */
function periodKeyFor(freq, date) {
  var d = date || new Date();
  if (freq === 'daily') return ymd(d);
  if (freq === 'weekly') {
    var x = new Date(d.getTime());
    var day = (x.getDay() + 6) % 7; /* الاثنين = 0 */
    x = addDays(x, -day);
    return 'w' + ymd(x);
  }
  return null;
}
function refreshRecurring() {
  var changed = false;
  var today = new Date();
  state.tasks.forEach(function (t) {
    if (!t.repeat) return;
    var key = periodKeyFor(t.repeat.freq, today);
    if (!t.periodKey) { t.periodKey = key; changed = true; return; }
    if (t.periodKey === key) return;
    /* فترة جديدة: أرشفة الفترة القديمة وإرجاع الأهداف حمراء */
    t.history = (t.history || []).slice(-11);
    t.history.push({
      periodKey: t.periodKey,
      closedAt: new Date().toISOString(),
      goals: t.goals.map(function (g) { return { title: g.title, status: g.status }; })
    });
    t.goals.forEach(function (g) {
      g.status = 'red';
      g.doneAt = null;
      g.approvedAt = null;
      g.feedback = '';
    });
    t.approved = false;
    t.approvedAt = null;
    t.periodKey = key;
    if (t.repeat.freq === 'daily') {
      t.goals.forEach(function (g) { g.dueDate = ymd(today); });
    } else {
      var start = parseISO(ymd(today));
      t.goals.forEach(function (g, i) { g.dueDate = ymd(addDays(start, Math.min(6, i * Math.ceil(7 / Math.max(1, t.goals.length))))); });
    }
    changed = true;
  });
  if (changed) save();
  return changed;
}

/* ---------------- إشعارات ---------------- */
function notifySupported() { return typeof window.Notification !== 'undefined'; }
function permission() { return notifySupported() ? Notification.permission : 'unsupported'; }

function requestNotifications() {
  if (!notifySupported()) { toast('المتصفح ده مش بيدعم الإشعارات'); return Promise.resolve('unsupported'); }
  return Notification.requestPermission().then(function (p) {
    state.settings.notifications = (p === 'granted');
    save();
    render();
    return p;
  });
}
function notify(title, body, tag) {
  if (!state.settings.notifications) return;
  if (permission() !== 'granted') return;
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification(title, { body: body, tag: tag, lang: 'ar', dir: 'rtl', icon: 'icon.svg' });
      }).catch(function () { rawNotify(title, body, tag); });
    } else {
      rawNotify(title, body, tag);
    }
  } catch (e) { rawNotify(title, body, tag); }
}
function rawNotify(title, body, tag) {
  try { new Notification(title, { body: body, tag: tag, lang: 'ar', dir: 'rtl', icon: 'icon.svg' }); } catch (e) {}
}

/* تنبيه بالأهداف اللي فات ميعادها — مرة واحدة في اليوم لكل هدف */
function checkDue() {
  var today = todayISO();
  var changed = false;
  state.tasks.forEach(function (t) {
    if (t.approved) return;
    t.goals.forEach(function (g) {
      if (g.status !== 'red' || !g.dueDate) return;
      if (g.dueDate > today) return;
      var key = 'due:' + g.id;
      if (state.notified[key] === today) return;
      state.notified[key] = today;
      changed = true;
      notify('هدف مستحق', t.title + ' · ' + g.title, 'due-' + g.id);
    });
  });
  if (changed) save();
}

/* ---------------- render ---------------- */
function route() {
  var h = location.hash.replace(/^#/, '') || '/';
  var p = h.split('/').filter(Boolean);
  if (p[0] === 'task' && p[1]) return { name: 'task', id: p[1] };
  if (p[0] === 'review') return { name: 'review' };
  if (p[0] === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

var ICONS = {
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6h.09A1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9v.09A1.65 1.65 0 0 0 20.91 10H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>'
};

function render() {
  var r = route();
  var pending = pendingReviews().length;
  var head = '<header class="topbar"><div class="topbar-in">' +
    '<div class="brand"><h1>مهامي</h1><span class="date">' + esc(AR_FULL.format(new Date())) + '</span></div>' +
    '<div class="topbar-actions">' +
      '<a class="iconbtn" href="#/review" aria-label="المراجعة" title="المراجعة">' + ICONS.bell +
        '<span class="badge">' + (pending ? pending : '') + '</span></a>' +
      '<a class="iconbtn" href="#/settings" aria-label="الإعدادات" title="الإعدادات">' + ICONS.gear + '</a>' +
      '<button type="button" class="btn btn-sm btn-ghost signout" data-action="signout" aria-label="تسجيل الخروج" title="تسجيل الخروج">' +
        '<span class="signout-label">تسجيل الخروج</span></button>' +
    '</div></div></header>';

  var body;
  if (r.name === 'task') body = viewTask(r.id);
  else if (r.name === 'review') body = viewReview();
  else if (r.name === 'settings') body = viewSettings();
  else body = viewHome();

  $('#app').innerHTML = head + body;
  if (window.MInstall) window.MInstall.sync();
  if (r.name === 'home') updateSuggest();
}

function viewHome() {
  var pend = pendingReviews();
  var banner = '';
  if (storageError) {
    banner += '<div class="banner warn">التخزين على المتصفح متقفل — أي حاجة تكتبها مش هتتحفظ. افتح التطبيق من رابط عادي أو اسمح بالتخزين.</div>';
  }
  if (pend.length) {
    banner += '<div class="banner">' + pend.length + ' حاجة مستنية موافقتك — مش هتخضر غير لما تعتمدها' +
      '<a class="btn btn-sm" href="#/review">راجعها</a></div>';
  }

  var areaId0 = draft.areaId || (state.areas[0] && state.areas[0].id);
  var sugDays = draft.daysTouched && draft.days ? draft.days : suggestDays(draft.title, areaId0);
  var summary = esc(areaName(areaId0)) + ' · ' + esc(durationLabel(sugDays)) +
    (draft.repeat === 'none' ? '' : ' · ' + (draft.repeat === 'daily' ? 'يومي' : 'أسبوعي'));

  var more = '';
  if (draft.open) {
    var areaChips = state.areas.map(function (a) {
      var on = areaId0 === a.id;
      return '<button type="button" class="chip' + (on ? ' is-on' : '') + '" data-action="pick-area" data-id="' + esc(a.id) + '">' + esc(a.name) + '</button>';
    }).join('');
    var durChips = DURATIONS.map(function (o) {
      var on = sugDays === o.d;
      return '<button type="button" class="chip' + (on ? ' is-on' : '') + '" data-action="pick-days" data-days="' + o.d + '">' + esc(o.label) + '</button>';
    }).join('');
    var repChips = [['none', 'بدون'], ['daily', 'يومي'], ['weekly', 'أسبوعي']].map(function (o) {
      var on = draft.repeat === o[0];
      return '<button type="button" class="chip' + (on ? ' is-on' : '') + '" data-action="pick-repeat" data-rep="' + o[0] + '">' + o[1] + '</button>';
    }).join('');
    more = '<div class="field"><div class="field-label">القسم</div><div class="chips">' + areaChips + '</div></div>' +
      '<div class="field"><div class="field-label">مدة التنفيذ <span class="hint">— مقترحة، وتقدر تغيّرها</span></div><div class="chips">' + durChips + '</div></div>' +
      '<div class="field"><div class="field-label">التكرار</div><div class="chips">' + repChips + '</div></div>' +
      '<div class="suggest" id="suggest"></div>';
  }

  var composer = '<form class="composer" id="composer" autocomplete="off">' +
    '<h2>مهمة إدارية جديدة</h2>' +
    '<div class="composer-top">' +
      '<input class="input lg" id="task-title" placeholder="اكتب المهمة… مثال: حصر الفيديوهات القديمة" value="' + esc(draft.title) + '">' +
      '<button class="btn btn-primary" type="submit">أضف</button>' +
    '</div>' +
    (draft.open ? more :
      '<div class="composer-summary"><span id="suggest-inline">' + summary + '</span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-composer">تفاصيل</button></div>') +
    (draft.open ? '<div class="composer-foot"><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-composer">إخفاء التفاصيل</button></div>' : '') +
  '</form>';

  var stats = (function () {
    var red = 0, review = 0, green = 0;
    state.tasks.forEach(function (t) {
      var s = taskStatus(t);
      if (s === 'green') green++; else if (s === 'review') review++; else red++;
    });
    if (!state.tasks.length) return '';
    return '<div class="stats">' +
      '<div class="stat"><b class="red">' + red + '</b><span>لسه حمراء</span></div>' +
      '<div class="stat"><b class="amber">' + review + '</b><span>للمراجعة</span></div>' +
      '<div class="stat"><b class="green">' + green + '</b><span>خلصت واعتمدتها</span></div>' +
    '</div>';
  })();

  var tasks = filteredTasks();
  var list;
  if (!state.tasks.length) {
    list = '<div class="empty"><h3>مفيش مهام لسه</h3><p>اكتب أول مهمة إدارية فوق، والتطبيق هيقترح لك مدتها وأهدافها.</p></div>';
  } else if (!tasks.length) {
    list = '<div class="empty"><h3>مفيش نتائج في الفلتر ده</h3><p>غيّر الفلتر أو ارجع للكل.</p></div>';
  } else {
    list = '<div class="grid">' + tasks.map(taskCard).join('') + '</div>';
  }

  var filters = '<div class="filters">' +
    ['all:الكل', 'red:حمراء', 'review:للمراجعة', 'green:خضراء'].map(function (f) {
      var p = f.split(':');
      return '<button class="chip' + (filter.status === p[0] ? ' is-on' : '') + '" data-action="filter-status" data-status="' + p[0] + '">' + p[1] + '</button>';
    }).join('') +
    '<span class="spacer"></span><span class="count">' + tasks.length + ' من ' + state.tasks.length + '</span></div>';

  var areaFilter = state.areas.length ? '<div class="chips" style="margin:-6px 0 16px">' +
    '<button class="chip' + (filter.area === 'all' ? ' is-on' : '') + '" data-action="filter-area" data-id="all">كل الأقسام</button>' +
    state.areas.map(function (a) {
      return '<button class="chip' + (filter.area === a.id ? ' is-on' : '') + '" data-action="filter-area" data-id="' + esc(a.id) + '">' + esc(a.name) + '</button>';
    }).join('') + '</div>' : '';

  return '<div class="wrap">' + banner + composer + '<div data-install-slot="home"></div>' + stats + filters + areaFilter + list + '</div>';
}

function filteredTasks() {
  return state.tasks.filter(function (t) {
    if (filter.area !== 'all' && t.areaId !== filter.area) return false;
    if (filter.status === 'all') return true;
    return taskStatus(t) === filter.status;
  });
}

function taskCard(t) {
  var s = goalStats(t);
  var st = taskStatus(t);
  var pct = s.total ? Math.round((s.green / s.total) * 100) : 0;
  var meta = [];
  if (s.total) meta.push(s.green + ' / ' + s.total + ' أهداف معتمدة');
  else meta.push('مفيش أهداف بعد');
  if (t.repeat) meta.push(t.repeat.freq === 'daily' ? 'يومي' : 'أسبوعي');
  if (t.durationDays) meta.push(durationLabel(t.durationDays));
  var due = t.goals.filter(function (g) { return g.status !== 'green' && g.dueDate; })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; })[0];
  if (due) meta.push('أقرب استحقاق ' + fmtDate(due.dueDate));

  return '<a class="card s-' + st + '" href="#/task/' + esc(t.id) + '">' +
    '<div class="card-head">' +
      '<span class="area-tag">' + esc(areaName(t.areaId)) + '</span>' +
      '<span class="pill pill-' + st + '"><i class="dot"></i>' + statusLabel(st) + '</span>' +
    '</div>' +
    '<h3 class="card-title">' + esc(t.title) + '</h3>' +
    '<div class="progress' + (pct === 0 ? ' zero' : '') + '"><i style="width:' + pct + '%"></i></div>' +
    '<div class="card-meta">' + meta.map(esc).join(' · ') + '</div>' +
  '</a>';
}

function viewTask(id) {
  var t = getTask(id);
  if (!t) return '<div class="wrap"><div class="empty"><h3>المهمة مش موجودة</h3><p><a href="#/">ارجع للرئيسية</a></p></div></div>';
  var s = goalStats(t);
  var st = taskStatus(t);
  var pct = s.total ? Math.round((s.green / s.total) * 100) : 0;

  var goals = t.goals.length ? '<div class="goals">' + t.goals.map(function (g) {
    var actions = '';
    if (g.status === 'red') {
      actions = '<button class="btn btn-sm btn-green" data-action="goal-done" data-task="' + esc(t.id) + '" data-goal="' + esc(g.id) + '">' + ICONS.check + ' خلصت</button>';
    } else if (g.status === 'review') {
      actions = '<button class="btn btn-sm btn-green" data-action="goal-approve" data-task="' + esc(t.id) + '" data-goal="' + esc(g.id) + '">' + ICONS.check + ' اعتماد</button>' +
        '<button class="btn btn-sm btn-red" data-action="goal-reject" data-task="' + esc(t.id) + '" data-goal="' + esc(g.id) + '">مش تمام</button>';
    } else {
      actions = '<button class="btn btn-sm btn-ghost" data-action="goal-reject" data-task="' + esc(t.id) + '" data-goal="' + esc(g.id) + '">إرجاع</button>';
    }
    var sub = [];
    if (g.dueDate) sub.push('<span>' + esc(fmtDate(g.dueDate)) + ' · ' + esc(relDay(g.dueDate)) + '</span>');
    if (g.approvedAt) sub.push('<span class="pill pill-green" style="padding:1px 7px">اعتمدتها</span>');
    return '<div class="goal">' +
      '<span class="status-dot ' + g.status + '"></span>' +
      '<div class="goal-body"><div class="goal-title' + (g.status === 'green' ? ' done' : '') + '">' + esc(g.title) + '</div>' +
        (sub.length ? '<div class="goal-sub">' + sub.join('') + '</div>' : '') +
        (g.feedback ? '<div class="goal-note">فيدباك: ' + esc(g.feedback) + '</div>' : '') +
      '</div>' +
      '<div class="goal-actions">' + actions + '</div>' +
    '</div>';
  }).join('') + '</div>' : '<div class="empty" style="padding:26px 16px"><h3>مفيش أهداف بعد</h3><p>وزّع المهمة على أسابيع من تحت، أو أضف هدف بيدك.</p></div>';

  var approveBar = taskNeedsApproval(t) ?
    '<div class="banner" style="background:var(--green-soft);border-color:color-mix(in srgb,var(--green) 25%,transparent);color:var(--green)">كل الأهداف خضراء — اعتمد المهمة عشان تتحول أخضر' +
      '<button class="btn btn-sm btn-green" data-action="task-approve" data-task="' + esc(t.id) + '">' + ICONS.check + ' OK</button></div>' : '';

  var weeksDefault = Math.max(1, Math.round((t.durationDays || 7) / 7));

  return '<div class="wrap">' +
    '<div class="detail-head"><a class="iconbtn" href="#/" aria-label="رجوع">' + ICONS.back + '</a>' +
      '<span class="area-tag">' + esc(areaName(t.areaId)) + '</span>' +
      '<span class="pill pill-' + st + '"><i class="dot"></i>' + statusLabel(st) + '</span>' +
      '<button class="btn btn-sm btn-ghost" style="margin-inline-start:auto" data-action="task-delete" data-task="' + esc(t.id) + '">حذف</button>' +
    '</div>' +
    '<h2 class="detail-title">' + esc(t.title) + '</h2>' +
    '<div class="kv" style="margin-bottom:14px">' +
      '<div><span>المدة</span>' + esc(durationLabel(t.durationDays)) + '</div>' +
      (t.repeat ? '<div><span>التكرار</span>' + (t.repeat.freq === 'daily' ? 'يومي' : 'أسبوعي') + '</div>' : '') +
      '<div><span>الأهداف</span>' + s.green + ' / ' + s.total + ' معتمدة</div>' +
    '</div>' +
    '<div class="progress' + (pct === 0 ? ' zero' : '') + '" style="margin-bottom:18px"><i style="width:' + pct + '%"></i></div>' +
    approveBar +
    '<div class="panel"><div class="panel-head"><h3>الأهداف</h3><span class="count">' + s.green + ' أخضر · ' + s.review + ' للمراجعة · ' + s.red + ' أحمر</span></div>' + goals + '</div>' +

    '<div class="panel"><div class="panel-head"><h3>توزيع تلقائي على أسابيع</h3></div>' +
      '<div class="assist">' +
        '<div><label class="mini-label" for="split-units">إجمالي الوحدات (اختياري)</label>' +
          '<input class="input" id="split-units" type="number" min="0" inputmode="numeric" placeholder="مثال: 2000"></div>' +
        '<div><label class="mini-label" for="split-unit-name">اسم الوحدة</label>' +
          '<input class="input" id="split-unit-name" placeholder="فيديو"></div>' +
        '<div><label class="mini-label" for="split-weeks">عدد الأسابيع</label>' +
          '<input class="input" id="split-weeks" type="number" min="1" max="52" inputmode="numeric" value="' + weeksDefault + '"></div>' +
        '<div class="full"><button class="btn btn-primary" data-action="split-run" data-task="' + esc(t.id) + '">وزّع الأهداف</button>' +
          '<div class="footnote">التوزيع دلوقتي بقواعد محلية (هدف لكل أسبوع). لما نوصّل الذكاء الاصطناعي هيقترح العدد والمدة والتقسيم بنفسه.</div></div>' +
      '</div>' +
    '</div>' +

    '<div class="panel"><div class="panel-head"><h3>إضافة هدف بيدك</h3></div>' +
      '<div class="assist">' +
        '<div class="full"><label class="mini-label" for="goal-title">اسم الهدف</label>' +
          '<input class="input" id="goal-title" placeholder="مثال: مراجعة أول 500 فيديو"></div>' +
        '<div><label class="mini-label" for="goal-due">تاريخ الاستحقاق (اختياري)</label>' +
          '<input class="input" id="goal-due" type="date"></div>' +
        '<div style="align-self:end"><button class="btn" data-action="goal-add" data-task="' + esc(t.id) + '">أضف الهدف</button></div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function viewReview() {
  var items = pendingReviews();
  var body;
  if (!items.length) {
    body = '<div class="empty"><h3>مفيش حاجة مستنية موافقتك</h3><p>أي هدف تخلّصه هيظهر هنا لحد ما تقول OK.</p></div>';
  } else {
    body = items.map(function (it) {
      if (it.kind === 'goal') {
        var g = it.goal, t = it.task;
        return '<div class="review-item">' +
          '<div class="task-ref">' + esc(areaName(t.areaId)) + ' · ' + esc(t.title) + '</div>' +
          '<h4>' + esc(g.title) + '</h4>' +
          (g.dueDate ? '<div class="card-meta">' + esc(fmtDate(g.dueDate)) + '</div>' : '') +
          '<textarea class="textarea" id="fb-' + esc(g.id) + '" placeholder="فيدباك (اختياري)" rows="2"></textarea>' +
          '<div class="review-actions">' +
            '<button class="btn btn-sm btn-green" data-action="goal-approve" data-task="' + esc(t.id) + '" data-goal="' + esc(g.id) + '" data-fb="1">' + ICONS.check + ' OK</button>' +
            '<button class="btn btn-sm btn-red" data-action="goal-reject" data-task="' + esc(t.id) + '" data-goal="' + esc(g.id) + '" data-fb="1">مش تمام</button>' +
            '<a class="btn btn-sm btn-ghost" href="#/task/' + esc(t.id) + '">افتح المهمة</a>' +
          '</div></div>';
      }
      return '<div class="review-item">' +
        '<div class="task-ref">مهمة كاملة · ' + esc(areaName(it.task.areaId)) + '</div>' +
        '<h4>' + esc(it.task.title) + '</h4>' +
        '<div class="card-meta">كل الأهداف معتمدة — ناقص اعتمادك للمهمة</div>' +
        '<div class="review-actions">' +
          '<button class="btn btn-sm btn-green" data-action="task-approve" data-task="' + esc(it.task.id) + '">' + ICONS.check + ' OK</button>' +
          '<a class="btn btn-sm btn-ghost" href="#/task/' + esc(it.task.id) + '">افتح المهمة</a>' +
        '</div></div>';
    }).join('');
  }

  return '<div class="wrap">' +
    '<div class="detail-head"><a class="iconbtn" href="#/" aria-label="رجوع">' + ICONS.back + '</a>' +
      '<h2 style="margin:0;font-size:18px;font-weight:700">المراجعة والاعتماد</h2></div>' +
    '<p class="footnote" style="margin:-6px 0 16px">الأخضر بإيدك: راجع، اكتب فيدباك لو حابب، وبعدين اضغط OK.</p>' +
    body + '</div>';
}

function viewSettings() {
  var perm = permission();
  var permText = perm === 'granted' ? 'الإشعارات مسموحة على الجهاز ده'
    : perm === 'denied' ? 'المتصفح رافض الإشعارات — تسمح بيها من إعدادات الموقع'
    : perm === 'unsupported' ? 'المتصفح ده مش بيدعم الإشعارات'
    : 'لسه محتاج إذن الإشعارات';

  var areas = state.areas.map(function (a) {
    return '<div class="area-row">' +
      '<input class="input" value="' + esc(a.name) + '" data-action="area-rename" data-id="' + esc(a.id) + '" aria-label="اسم القسم">' +
      '<button class="btn btn-sm btn-ghost" data-action="area-delete" data-id="' + esc(a.id) + '" aria-label="حذف القسم">حذف</button>' +
    '</div>';
  }).join('');

  return '<div class="wrap">' +
    '<div class="detail-head"><a class="iconbtn" href="#/" aria-label="رجوع">' + ICONS.back + '</a>' +
      '<h2 style="margin:0;font-size:18px;font-weight:700">الإعدادات</h2></div>' +

    '<div class="section-title">الأقسام</div>' +
    '<div class="panel">' + areas +
      '<div class="area-row" style="margin-top:8px">' +
        '<input class="input" id="new-area" placeholder="قسم جديد… مثال: التصوير">' +
        '<button class="btn btn-sm" data-action="area-add">أضف</button>' +
      '</div>' +
      '<div class="footnote">تغيير الاسم بيتحفظ لوحده لما تخرج من الخانة. مسح قسم مش بيمسح مهامه.</div>' +
    '</div>' +

    '<div class="section-title">الإشعارات</div>' +
    '<div class="panel">' +
      '<div class="srow"><div class="grow"><div class="t">إشعارات الإنجاز والاستحقاق</div><div class="d">' + esc(permText) + '</div></div>' +
        '<label class="switch"><input type="checkbox" data-action="toggle-notifications"' + (state.settings.notifications && perm === 'granted' ? ' checked' : '') + '><i></i></label></div>' +
      (perm === 'default' ? '<div class="srow"><div class="grow"><div class="d">لازم إذن من المتصفح الأول</div></div><button class="btn btn-sm" data-action="ask-permission">اسمح بالإشعارات</button></div>' : '') +
      '<div class="footnote">الإشعار بييجي لما تحوّل هدف للمراجعة، ولما يحين ميعاد هدف، ولما كل أهداف مهمة تخلص. على الموبايل بيبان زي أي إشعار تاني بعد ما تضيف التطبيق على الشاشة الرئيسية.</div>' +
    '</div>' +

    '<div data-install-slot="settings"></div>' +

    '<div class="section-title">الحساب والمزامنة</div>' +
    '<div class="panel">' +
      '<div class="srow"><div class="grow"><div class="t">الحساب</div><div class="d" id="acct-line">' + esc(window.MSync ? window.MSync.accountText() : 'مش متصل') + '</div></div>' +
        '<button class="btn btn-sm btn-red" data-action="signout">تسجيل الخروج</button></div>' +
      '<div class="srow"><div class="grow"><div class="t">المزامنة</div><div class="d" id="sync-line">' + esc(window.MSync ? window.MSync.syncText() : 'مش متصل') + '</div></div>' +
        '<button class="btn btn-sm" data-action="sync-now">زامن دلوقتي</button></div>' +
      '<div class="footnote">مهامك محفوظة على الجهاز وبرضه في قاعدة البيانات، عشان تبان على الموبايل والكمبيوتر وتفضل موجودة لو مسحت بيانات المتصفح. لو النت قطع، التطبيق بيفتح ويوريك آخر حاجة، وأي تعديل بيتحفظ على الجهاز ويروح للقاعدة أول ما النت يرجع. لو عدّلت نفس المهمة على جهازين في نفس الوقت، آخر تعديل هو اللي بيثبت.</div>' +
    '</div>' +

    '<div class="section-title">البيانات</div>' +
    '<div class="panel">' +
      '<div class="srow"><div class="grow"><div class="t">نسخة احتياطية</div><div class="d">ملف JSON فيه كل مهامك — يتحفظ على الجهاز أو يتحمّل على جهاز تاني</div></div>' +
        '<button class="btn btn-sm" data-action="export">صدّر</button></div>' +
      '<div class="srow"><div class="grow"><div class="t">استيراد نسخة</div><div class="d">بيستبدل البيانات الحالية</div></div>' +
        '<button class="btn btn-sm" data-action="import">اختار ملف</button>' +
        '<input type="file" id="import-file" accept="application/json,.json" class="sr"></div>' +
      '<div class="srow"><div class="grow"><div class="t">مسح كل البيانات</div><div class="d">مش بيترجع</div></div>' +
        '<button class="btn btn-sm btn-red" data-action="wipe">امسح</button></div>' +
    '</div>' +

    '<div class="section-title">عن التطبيق</div>' +
    '<div class="panel">' +
      '<div class="srow"><div class="grow"><div class="t">التخزين</div><div class="d">محفوظ على الجهاز وفي قاعدة بيانات خاصة بحسابك، وبيتزامن بين الأجهزة.</div></div></div>' +
      '<div class="srow"><div class="grow"><div class="t">الذكاء الاصطناعي</div><div class="d">' + (state.settings.aiEnabled ? 'متصل' : 'مش متصل — التقسيم والمدة بقواعد محلية، وجاهز للربط بعدين') + '</div></div></div>' +
      '<div class="srow"><div class="grow"><div class="t">الإصدار</div><div class="d">1.1</div></div></div>' +
    '</div>' +
  '</div>';
}

/* تحديث سطر الاقتراح بدون إعادة رسم الصفحة (عشان المؤشر ما يقفزش) */
function updateSuggest() {
  var areaId = draft.areaId || (state.areas[0] && state.areas[0].id);
  var days = draft.daysTouched && draft.days ? draft.days : suggestDays(draft.title, areaId);
  var goals = suggestGoalCount(days);
  var el = $('#suggest');
  if (el) {
    el.innerHTML = draft.title.trim()
      ? 'المدة المقترحة: <b>' + esc(durationLabel(days)) + '</b> · التقسيم المقترح: <b>' + goals + (goals === 1 ? ' هدف' : ' أهداف') + '</b> (هدف كل أسبوع تقريبًا)'
      : 'اكتب المهمة وأنا أقترح المدة وعدد الأهداف. تقدر تعدّل الاتنين.';
  }
  var inline = $('#suggest-inline');
  if (inline) {
    inline.textContent = areaName(areaId) + ' · ' + durationLabel(days) +
      (draft.repeat === 'none' ? '' : ' · ' + (draft.repeat === 'daily' ? 'يومي' : 'أسبوعي'));
  }
  if (lastSuggestedDays !== days) {
    lastSuggestedDays = days;
    document.querySelectorAll('[data-action="pick-days"]').forEach(function (b) {
      b.classList.toggle('is-on', Number(b.dataset.days) === days);
    });
  }
}

/* ---------------- toast ---------------- */
var toastTimer = null;
function toast(msg) {
  var el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
}
window.MahamiToast = toast;

/* ---------------- events ---------------- */
document.addEventListener('input', function (e) {
  var t = e.target;
  if (t.id === 'task-title') {
    draft.title = t.value;
    updateSuggest();
  }
});

document.addEventListener('submit', function (e) {
  if (e.target.id !== 'composer') return;
  e.preventDefault();
  var input = $('#task-title');
  var title = input ? input.value.trim() : '';
  if (!title) { toast('اكتب اسم المهمة الأول'); if (input) input.focus(); return; }
  var areaId = draft.areaId || (state.areas[0] && state.areas[0].id);
  var days = draft.daysTouched && draft.days ? draft.days : suggestDays(title, areaId);
  var task = createTask({ title: title, areaId: areaId, days: days, repeat: draft.repeat });
  draft = { title: '', areaId: areaId, days: null, daysTouched: false, repeat: 'none', open: false };
  lastSuggestedDays = null;
  render();
  toast('اتضافت — وزّع أهدافها من جواها');
  if (task) location.hash = '#/task/' + task.id;
});

document.addEventListener('click', function (e) {
  var el = e.target.closest('[data-action]');
  if (!el) return;
  var a = el.dataset.action;

  if (a === 'toggle-composer') { draft.open = !draft.open; render(); if (draft.open) { var ti = $('#task-title'); if (ti) ti.focus(); } return; }
  if (a === 'pick-area') { draft.areaId = el.dataset.id; draft.daysTouched = false; render(); return; }
  if (a === 'pick-days') { draft.days = Number(el.dataset.days); draft.daysTouched = true; render(); return; }
  if (a === 'pick-repeat') { draft.repeat = el.dataset.rep; render(); return; }
  if (a === 'filter-status') { filter.status = el.dataset.status; render(); return; }
  if (a === 'filter-area') { filter.area = el.dataset.id; render(); return; }

  if (a === 'goal-done') { markGoalDone(el.dataset.task, el.dataset.goal); return; }
  if (a === 'goal-approve') {
    var fb = '';
    if (el.dataset.fb) {
      var box = document.getElementById('fb-' + el.dataset.goal);
      fb = box ? box.value.trim() : '';
    }
    approveGoal(el.dataset.task, el.dataset.goal, fb);
    toast('اتعتمدت — بقت خضراء');
    return;
  }
  if (a === 'goal-reject') {
    var fb2 = '';
    if (el.dataset.fb) {
      var box2 = document.getElementById('fb-' + el.dataset.goal);
      fb2 = box2 ? box2.value.trim() : '';
    }
    rejectGoal(el.dataset.task, el.dataset.goal, fb2);
    return;
  }
  if (a === 'task-approve') { approveTask(el.dataset.task); toast('المهمة بقت خضراء'); return; }
  if (a === 'task-delete') {
    if (!confirm('تحذف المهمة دي بكل أهدافها؟')) return;
    state.tasks = state.tasks.filter(function (t) { return t.id !== el.dataset.task; });
    save(); location.hash = '#/'; render(); toast('اتحذفت'); return;
  }
  if (a === 'goal-add') {
    var gi = $('#goal-title');
    var title = gi ? gi.value.trim() : '';
    if (!title) { toast('اكتب اسم الهدف'); return; }
    var t = getTask(el.dataset.task);
    if (!t) return;
    var due = $('#goal-due');
    addGoal(t, title, due && due.value ? due.value : null);
    render(); toast('الهدف اتضاف'); return;
  }
  if (a === 'split-run') {
    var t2 = getTask(el.dataset.task);
    if (!t2) return;
    var unitsEl = $('#split-units'), nameEl = $('#split-unit-name'), weeksEl = $('#split-weeks');
    var weeks = weeksEl ? parseInt(weeksEl.value, 10) : 0;
    if (!weeks || weeks < 1) { toast('حدّد عدد الأسابيع'); return; }
    if (t2.goals.length && !confirm('المهمة فيها أهداف بالفعل. نضيف الأهداف الجديدة معاها؟')) return;
    buildSplit(t2, unitsEl ? unitsEl.value : '', nameEl ? nameEl.value : '', weeks);
    render(); toast('اتوزّعت على ' + weeks + (weeks === 1 ? ' أسبوع' : ' أسابيع')); return;
  }

  if (a === 'ask-permission') { requestNotifications().then(function (p) { if (p === 'granted') toast('تمام — الإشعارات شغالة'); }); return; }
  if (a === 'toggle-notifications') {
    if (permission() !== 'granted') {
      requestNotifications().then(function (p) {
        if (p === 'granted') { toast('تمام — الإشعارات شغالة'); }
        else { toast('لازم تسمح بالإشعارات من المتصفح'); render(); }
      });
      return;
    }
    state.settings.notifications = el.checked;
    save();
    toast(el.checked ? 'الإشعارات اتفتحت' : 'الإشعارات اتقفلت');
    return;
  }
  if (a === 'area-add') {
    var na = $('#new-area');
    var name = na ? na.value.trim() : '';
    if (!name) { toast('اكتب اسم القسم'); return; }
    state.areas.push({ id: uid(), name: name });
    save(); render(); toast('القسم اتضاف'); return;
  }
  if (a === 'area-delete') {
    var id = el.dataset.id;
    var used = state.tasks.filter(function (t) { return t.areaId === id; }).length;
    if (!confirm(used ? 'القسم فيه ' + used + ' مهمة. تحذفه؟ المهام هتفضل موجودة بدون قسم.' : 'تحذف القسم؟')) return;
    state.areas = state.areas.filter(function (x) { return x.id !== id; });
    save(); render(); return;
  }
  if (a === 'export') { exportData(); return; }
  if (a === 'import') { var f = $('#import-file'); if (f) f.click(); return; }
  if (a === 'wipe') {
    if (!confirm('هتمسح كل المهام والأقسام. متأكد؟')) return;
    if (!confirm('آخر تأكيد: مفيش رجوع بعد كده.')) return;
    state = defaultState();
    save(); location.hash = '#/'; render(); toast('اتمسح كله'); return;
  }
});

document.addEventListener('change', function (e) {
  var el = e.target;
  if (el.dataset && el.dataset.action === 'area-rename') {
    var id = el.dataset.id;
    var name = el.value.trim();
    if (!name) { render(); return; }
    state.areas.forEach(function (a) { if (a.id === id) a.name = name; });
    save();
    return;
  }
  if (el.id === 'import-file' && el.files && el.files[0]) {
    var file = el.files[0];
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result));
        if (!data || !Array.isArray(data.tasks) || !Array.isArray(data.areas)) throw new Error('bad');
        state = data;
        state.notified = state.notified || {};
        state.settings = state.settings || { notifications: false, aiEnabled: false };
        save(); render(); toast('النسخة اتحمّلت');
      } catch (err) {
        toast('الملف مش نسخة صالحة');
      }
    };
    reader.readAsText(file);
  }
});

function exportData() {
  var payload = JSON.stringify(state, null, 2);
  var blob = new Blob([payload], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'mahami-' + todayISO() + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
}

window.addEventListener('hashchange', function () { render(); window.scrollTo(0, 0); });

/* ---------------- tick ---------------- */
function tick() {
  var changed = refreshRecurring();
  checkDue();
  if (changed) render();
}
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') tick();
});

/* ---------------- demo (للمعاينة فقط، مش بيتحفظ) ---------------- */
function demoState() {
  var s = defaultState();
  var today = new Date();
  function goal(title, status, dayOffset, fb) {
    return {
      id: uid(), title: title, dueDate: ymd(addDays(today, dayOffset)), status: status,
      createdAt: new Date().toISOString(),
      doneAt: status === 'red' ? null : new Date().toISOString(),
      approvedAt: status === 'green' ? new Date().toISOString() : null,
      feedback: fb || ''
    };
  }
  s.tasks = [
    {
      id: 'demo1', title: 'حصر الفيديوهات القديمة', areaId: 'montage', durationDays: 28,
      repeat: null, createdAt: new Date().toISOString(), startDate: ymd(today), approved: false,
      goals: [
        goal('من 1 إلى 500 فيديو', 'green', -14),
        goal('من 501 إلى 1000 فيديو', 'green', -7),
        goal('من 1001 إلى 1500 فيديو', 'review', 0),
        goal('من 1501 إلى 2000 فيديو', 'red', 7)
      ]
    },
    {
      id: 'demo2', title: 'تجهيز شنطة السفر', areaId: 'bag', durationDays: 7,
      repeat: null, createdAt: new Date().toISOString(), startDate: ymd(today), approved: true, approvedAt: new Date().toISOString(),
      goals: [
        goal('قائمة الأساسيات', 'green', -3),
        goal('الأدوية والورقيات', 'green', -2),
        goal('الشواحن والكابلات', 'green', -1, 'اتأكدت إن شاحن اللابتوب اتغيّر')
      ]
    },
    {
      id: 'demo3', title: 'مراجعة مصاريف الشهر', areaId: 'finance', durationDays: 3,
      repeat: null, createdAt: new Date().toISOString(), startDate: ymd(today), approved: false,
      goals: [
        goal('تجميع الفواتير', 'review', 0),
        goal('تصنيف المصاريف', 'red', 2)
      ]
    },
    {
      id: 'demo4', title: 'ترتيب مخزن المطبخ', areaId: 'kitchen', durationDays: 7,
      repeat: { freq: 'weekly' }, periodKey: 'demo', createdAt: new Date().toISOString(), startDate: ymd(today), approved: false,
      goals: [
        goal('رف البهارات', 'red', 1),
        goal('أدوات المطبخ', 'red', 4)
      ]
    }
  ];
  return s;
}

/* ---------------- init ---------------- */
state = loadState();
draft.open = state.tasks.length === 0;
if (refreshRecurring()) save();
render();
tick();

if (!PREVIEW && 'serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  navigator.serviceWorker.register('sw.js').catch(function () {});
}
