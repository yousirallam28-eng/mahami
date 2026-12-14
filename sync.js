/* مهامي — المزامنة مع قاعدة البيانات
   المهام والأقسام والأهداف بتتحفظ على الجهاز (localStorage) وبرضه في قاعدة البيانات،
   عشان تبان على الموبايل والكمبيوتر وتفضل موجودة لو مسحت بيانات المتصفح. */
(function () {
  'use strict';
  if (window.MSync) return;
  if (new URLSearchParams(location.search).has('preview')) return;

  var CFG = {
    url: 'https://wnhvvslccgawaxicbhag.supabase.co',
    key: 'sb_publishable_QdgDn5PcQBDBb5hFKMcPDQ_hU_iZFQt'
  };
  var STORE = 'mahami.v1';
  var PREV_PREFIX = 'mahami.sync.';
  var GATE_ID = 'auth-gate';

  var client = null;
  var session = null;
  var syncing = false;
  var again = false;
  var timer = null;
  var status = 'unknown'; /* signedout | syncing | ok | offline | error */
  var lastAt = null;
  var lastError = '';
  var booted = false;
  var role = null;

  /* ---------- اسم المستخدم ← الإيميل ---------- */
  var DOMAIN = '@mahami.app';
  var ALIASES = {
    'admin': 'admin', '\u0627\u062f\u0645\u0646': 'admin', '\u0627\u0644\u0627\u062f\u0645\u0646': 'admin',
    '\u0627\u0644\u0645\u062f\u064a\u0631': 'admin', '\u0645\u062f\u064a\u0631': 'admin',
    'almajd': 'almajd', '\u0627\u0644\u0645\u062c\u062f': 'almajd', '\u0645\u062c\u062f': 'almajd',
    '\u0627\u0644\u0627\u062f\u0627\u0631\u0647': 'almajd', '\u0627\u062f\u0627\u0631\u0647': 'almajd'
  };
  var DISPLAY = { admin: 'admin', almajd: '\u0627\u0644\u0645\u062c\u062f' };
  function normUser(s) {
    return String(s == null ? '' : s).trim().toLowerCase()
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[\u0623\u0625\u0622]/g, '\u0627')
      .replace(/\u0649/g, '\u064a')
      .replace(/\u0629/g, '\u0647')
      .replace(/\s+/g, '');
  }
  function userToEmail(typed) {
    var raw = String(typed == null ? '' : typed).trim();
    if (raw.indexOf('@') > 0) return raw.toLowerCase();
    var n = normUser(raw);
    if (!n) return null;
    var key = ALIASES[n] || n;
    if (!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(key)) return null;
    return key + DOMAIN;
  }
  function emailToUser(email) {
    var e = String(email == null ? '' : email).toLowerCase();
    if (e.length > DOMAIN.length && e.slice(-DOMAIN.length) === DOMAIN) {
      var u = e.slice(0, -DOMAIN.length);
      return DISPLAY[u] || u;
    }
    return email;
  }

  /* ---------- helpers ---------- */
  function byId(id) { return document.getElementById(id); }
  function prevKey() { return PREV_PREFIX + 'last.' + (session && session.user ? session.user.id : 'anon'); }
  function readPrev() {
    try {
      var raw = localStorage.getItem(prevKey());
      var o = raw ? JSON.parse(raw) : null;
      if (!o || !Array.isArray(o.areas) || !Array.isArray(o.tasks) || !Array.isArray(o.goals)) return { areas: [], tasks: [], goals: [] };
      return o;
    } catch (e) { return { areas: [], tasks: [], goals: [] }; }
  }
  function writePrev(rows) {
    try { localStorage.setItem(prevKey(), JSON.stringify(rows)); } catch (e) {}
  }
  function saveLocal() {
    try { localStorage.setItem(STORE, JSON.stringify(window.state)); } catch (e) {}
  }
  function fmtTime(iso) {
    if (!iso) return '';
    try {
      var d = new Date(iso);
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }).format(d);
    } catch (e) { return ''; }
  }

  /* ---------- تحويل بين شكل التطبيق وشكل صفوف القاعدة ---------- */
  function localRows() {
    var st = window.state || { areas: [], tasks: [] };
    var uid = (session && session.user) ? session.user.id : null;
    var out = { areas: [], tasks: [], goals: [] };
    (st.areas || []).forEach(function (a, i) {
      out.areas.push({ user_id: uid, id: a.id, name: a.name, position: i });
    });
    (st.tasks || []).forEach(function (t) {
      out.tasks.push({
        user_id: uid,
        id: t.id,
        title: t.title,
        area_id: t.areaId || null,
        duration_days: t.durationDays == null ? null : t.durationDays,
        repeat_freq: t.repeat && t.repeat.freq ? t.repeat.freq : null,
        period_key: t.periodKey || null,
        start_date: t.startDate || null,
        approved: !!t.approved,
        approved_at: t.approvedAt || null,
        history: t.history || [],
        created_at: t.createdAt || null
      });
      (t.goals || []).forEach(function (g, gi) {
        out.goals.push({
          user_id: uid,
          id: g.id,
          task_id: t.id,
          title: g.title,
          due_date: g.dueDate || null,
          status: g.status || 'red',
          feedback: g.feedback || '',
          done_at: g.doneAt || null,
          approved_at: g.approvedAt || null,
          position: gi,
          created_at: g.createdAt || null
        });
      });
    });
    return out;
  }

  function iso(v) {
    if (!v) return null;
    var d = new Date(v);
    return isNaN(d.getTime()) ? v : d.toISOString();
  }

  function normArea(r) { return { user_id: r.user_id, id: r.id, name: r.name, position: r.position == null ? 0 : r.position, updated_at: r.updated_at }; }
  function normTask(r) {
    return {
      user_id: r.user_id, id: r.id, title: r.title, area_id: r.area_id || null,
      duration_days: r.duration_days == null ? null : r.duration_days,
      repeat_freq: r.repeat_freq || null, period_key: r.period_key || null,
      start_date: r.start_date || null, approved: !!r.approved, approved_at: iso(r.approved_at),
      history: r.history || [], created_at: iso(r.created_at), updated_at: r.updated_at
    };
  }
  function normGoal(r) {
    return {
      user_id: r.user_id, id: r.id, task_id: r.task_id, title: r.title, due_date: r.due_date || null,
      status: r.status || 'red', feedback: r.feedback || '', done_at: iso(r.done_at),
      approved_at: iso(r.approved_at), position: r.position == null ? 0 : r.position,
      created_at: iso(r.created_at), updated_at: r.updated_at
    };
  }
  var NORM = { areas: normArea, tasks: normTask, goals: normGoal };

  function strip(r) {
    var o = {};
    for (var k in r) if (k !== 'updated_at') o[k] = r[k];
    return o;
  }
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    var keys = Object.keys(v).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }
  function sig(r) { return stable(strip(r)); }
  function index(rows) {
    var m = {};
    (rows || []).forEach(function (r) { m[r.id] = r; });
    return m;
  }

  function applyRows(rows) {
    var st = window.state;
    if (!st) return;
    var areas = rows.areas.slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); })
      .map(function (a) { return { id: a.id, name: a.name }; });
    var tasks = rows.tasks.slice().sort(function (a, b) {
      var ta = a.created_at ? Date.parse(a.created_at) : 0;
      var tb = b.created_at ? Date.parse(b.created_at) : 0;
      return tb - ta;
    }).map(function (t) {
      return {
        id: t.id, title: t.title, areaId: t.area_id, durationDays: t.duration_days,
        repeat: t.repeat_freq ? { freq: t.repeat_freq } : null,
        periodKey: t.period_key, createdAt: t.created_at, startDate: t.start_date,
        approved: !!t.approved, approvedAt: t.approved_at, history: t.history || [], goals: []
      };
    });
    var tmap = {};
    tasks.forEach(function (t) { tmap[t.id] = t; });
    rows.goals.slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); }).forEach(function (g) {
      var t = tmap[g.task_id];
      if (!t) return;
      t.goals.push({
        id: g.id, title: g.title, dueDate: g.due_date, status: g.status,
        feedback: g.feedback || '', doneAt: g.done_at, approvedAt: g.approved_at, createdAt: g.created_at
      });
    });
    st.areas = areas;
    st.tasks = tasks;
    saveLocal();
    if (typeof window.render === 'function') window.render();
  }

  /* ---------- المزامنة ---------- */
  function syncNow(force) {
    if (!client || !session) return Promise.resolve(false);
    if (syncing) { again = true; return Promise.resolve(false); }
    syncing = true;
    setStatus('syncing');

    var prev = readPrev();
    var cur = localRows();

    return Promise.all([
      client.from('areas').select('*'),
      client.from('tasks').select('*'),
      client.from('goals').select('*')
    ]).then(function (res) {
      var remote = { areas: [], tasks: [], goals: [] };
      var names = ['areas', 'tasks', 'goals'];
      for (var i = 0; i < res.length; i++) {
        if (res[i].error) throw res[i].error;
        remote[names[i]] = (res[i].data || []).map(NORM[names[i]]);
      }

      var ups = { areas: [], tasks: [], goals: [] };
      var del = { areas: [], tasks: [], goals: [] };
      var adopt = { areas: [], tasks: [], goals: [] };

      names.forEach(function (t) {
        var pm = index(prev[t]), cm = index(cur[t]), rm = index(remote[t]);
        Object.keys(pm).forEach(function (id) { if (!cm[id]) del[t].push(id); });
        Object.keys(cm).forEach(function (id) {
          if (!pm[id] || sig(pm[id]) !== sig(cm[id])) ups[t].push(cm[id]);
        });
        Object.keys(rm).forEach(function (id) {
          if (del[t].indexOf(id) >= 0) return;          /* اتمسح من الجهاز ده */
          var p = pm[id], c = cm[id];
          if (c && p && sig(p) !== sig(c)) return;      /* متعدّل هنا — المحلي يكسب */
          if (!c && !p) { adopt[t].push(rm[id]); return; }
          if (!p || p.updated_at !== rm[id].updated_at) adopt[t].push(rm[id]);
        });
      });

      var canWrite = (role === 'editor');
      if (!canWrite) { del = { areas: [], tasks: [], goals: [] }; ups = { areas: [], tasks: [], goals: [] }; }
      var chain = Promise.resolve();

      /* الحذف: الأهداف الأول، بعدين المهام، بعدين الأقسام */
      chain = chain.then(function () {
        if (!del.goals.length) return;
        return client.from('goals').delete().in('id', del.goals).then(check);
      });
      chain = chain.then(function () {
        if (!del.tasks.length) return;
        return client.from('tasks').delete().in('id', del.tasks).then(check);
      });
      chain = chain.then(function () {
        if (!del.areas.length) return;
        return client.from('areas').delete().in('id', del.areas).then(check);
      });

      /* الرفع: الأقسام، بعدين المهام، بعدين الأهداف */
      var pushed = { areas: [], tasks: [], goals: [] };
      chain = chain.then(function () {
        if (!ups.areas.length) return;
        return client.from('areas').upsert(ups.areas, { onConflict: 'user_id,id' }).select().then(function (r) {
          check(r); pushed.areas = (r.data || []).map(normArea);
        });
      });
      chain = chain.then(function () {
        if (!ups.tasks.length) return;
        return client.from('tasks').upsert(ups.tasks, { onConflict: 'user_id,id' }).select().then(function (r) {
          check(r); pushed.tasks = (r.data || []).map(normTask);
        });
      });
      chain = chain.then(function () {
        if (!ups.goals.length) return;
        return client.from('goals').upsert(ups.goals, { onConflict: 'user_id,id' }).select().then(function (r) {
          check(r); pushed.goals = (r.data || []).map(normGoal);
        });
      });

      return chain.then(function () {
        /* بناء صورة "آخر حالة متزامنة" */
        var final = { areas: [], tasks: [], goals: [] };
        var adopted = { areas: index(adopt.areas), tasks: index(adopt.tasks), goals: index(adopt.goals) };
        var pushd = { areas: index(pushed.areas), tasks: index(pushed.tasks), goals: index(pushed.goals) };
        var curM = { areas: index(cur.areas), tasks: index(cur.tasks), goals: index(cur.goals) };
        var prevM = { areas: index(prev.areas), tasks: index(prev.tasks), goals: index(prev.goals) };
        names.forEach(function (t) {
          var ids = {};
          Object.keys(adopted[t]).forEach(function (id) { ids[id] = 1; });
          Object.keys(curM[t]).forEach(function (id) { ids[id] = 1; });
          Object.keys(ids).forEach(function (id) {
            if (del[t].indexOf(id) >= 0) return;
            if (pushd[t][id]) final[t].push(pushd[t][id]);
            else if (adopted[t][id]) final[t].push(adopted[t][id]);
            else if (curM[t][id]) {
              var row = strip(curM[t][id]);
              row.updated_at = prevM[t][id] ? prevM[t][id].updated_at : null;
              final[t].push(row);
            }
          });
        });
        writePrev(final);

        var adoptedCount = adopt.areas.length + adopt.tasks.length + adopt.goals.length;
        var changedCount = adoptedCount > 0;
        if (changedCount) applyRows(final);

        lastAt = new Date().toISOString();
        lastError = '';
        setStatus('ok');
        return true;
      });
    }).catch(function (err) {
      var msg = (err && (err.message || err.error_description)) || String(err);
      if (err && err.status === 401) {
        lastError = 'الجلسة انتهت';
        setStatus('signedout');
        showGate('انتهت الجلسة. سجّل دخولك تاني.');
      } else {
        lastError = msg;
        setStatus(navigator.onLine === false ? 'offline' : 'error');
      }
      return false;
    }).then(function (r) {
      syncing = false;
      if (again) { again = false; return syncNow(); }
      return r;
    });
  }

  function check(res) {
    if (res && res.error) throw res.error;
    return res;
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; syncNow(); }, 900);
  }

  /* ---------- الحالة في شاشة الإعدادات ---------- */
  function setStatus(s) {
    status = s;
    paint();
  }
  function paint() {
    var line = byId('sync-line');
    if (line) line.textContent = syncText();
    var acc = byId('acct-line');
    if (acc) acc.textContent = accountText();
  }
  function syncText() {
    if (!session) return 'مش مسجّل دخول — المهام محفوظة على الجهاز بس';
    if (status === 'syncing') return 'بيزامن دلوقتي…';
    if (status === 'ok') return 'متزامن' + (lastAt ? ' · آخر مرة ' + fmtTime(lastAt) : '');
    if (status === 'offline') return 'مش متصل — التعديلات محفوظة على الجهاز وهتترفع أول ما النت يرجع';
    if (status === 'signedout') return 'الجلسة انتهت — سجّل دخولك تاني';
    if (status === 'error') return 'حصلت مشكلة في المزامنة' + (lastError ? ' (' + lastError + ')' : '') + ' — البيانات على الجهاز زي ما هي';
    return 'بيتأكد من الاتصال…';
  }
  function accountText() {
    if (!session || !session.user) return 'مش مسجّل دخول';
    return emailToUser(session.user.email);
  }

  /* ---------- شاشة الدخول ---------- */
  function showGate(msg) {
    if (byId(GATE_ID)) { if (msg) setGateMsg(msg); return; }
    var el = document.createElement('div');
    el.id = GATE_ID;
    el.className = 'auth-gate';
    el.innerHTML =
      '<div class="auth-card">' +
        '<div class="auth-title">مهامي</div>' +
        '<div class="auth-sub">سجّل دخولك مرة واحدة على كل جهاز، ومهامك تفضل معاك على الموبايل والكمبيوتر.</div>' +
        '<input class="input auth-input" id="auth-user" type="text" inputmode="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="اسم المستخدم">' +
        '<input class="input auth-input" id="auth-pass" type="password" autocomplete="current-password" placeholder="كلمة السر">' +
        '<button class="btn auth-btn" id="auth-go">دخول</button>' +
        '<div class="auth-msg" id="auth-msg"></div>' +
        '<div class="auth-note">اكتب اسم المستخدم وكلمة السر اللي اتبعتلك. مفيش تسجيل جديد من هنا.</div>' +
        '<div data-install-slot="gate"></div>' +
      '</div>';
    document.body.appendChild(el);
    if (window.MInstall) window.MInstall.sync();
    var go = byId('auth-go');
    if (go) go.addEventListener('click', doSignIn);
    var pass = byId('auth-pass');
    if (pass) pass.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSignIn(); });
    if (msg) setGateMsg(msg);
  }
  function setGateMsg(msg) {
    var el = byId('auth-msg');
    if (el) el.textContent = msg || '';
  }
  function hideGate() {
    var el = byId(GATE_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function doSignIn() {
    var userEl = byId('auth-user'), passEl = byId('auth-pass');
    var typed = userEl ? userEl.value.trim() : '';
    var pass = passEl ? passEl.value : '';
    if (!typed) { setGateMsg('اكتب اسم المستخدم'); return; }
    var email = userToEmail(typed);
    if (!email) { setGateMsg('الاسم ده مش موجود'); return; }
    if (!pass) { setGateMsg('اكتب كلمة السر'); return; }
    setGateMsg('بيتأكد…');
    client.auth.signInWithPassword({ email: email, password: pass }).then(function (res) {
      if (!res.error && res.data && res.data.session) return res.data.session;
      var m = ((res.error && res.error.message) || '').toLowerCase();
      if (m.indexOf('invalid login') >= 0 || m.indexOf('invalid credentials') >= 0) {
        throw new Error('اسم المستخدم أو كلمة السر مش مظبوطة');
      }
      throw res.error || new Error('تعذّر الدخول');
    }).then(function (s) {
      session = s;
      hideGate();
      setStatus('syncing');
      return loadRole().then(function () { return syncNow(true); });
    }).catch(function (err) {
      setGateMsg((err && err.message) || 'حصلت مشكلة، جرّب تاني');
    });
  }

  /* ---------- الدور: محرّر ولا مشاهدة ---------- */
  function applyReadOnly() {
    var viewer = role !== 'editor';
    try {
      if (viewer) document.body.classList.add('is-readonly');
      else document.body.classList.remove('is-readonly');
    } catch (e) {}
    var b = document.getElementById('ro-banner');
    if (viewer && !b) {
      b = document.createElement('div');
      b.id = 'ro-banner';
      b.className = 'ro-banner';
      b.textContent = '\u0648\u0636\u0639 \u0627\u0644\u0639\u0631\u0636 \u2014 \u062a\u0642\u062f\u0631 \u062a\u0634\u0648\u0641 \u0627\u0644\u0645\u0647\u0627\u0645 \u0628\u0633\u060c \u0645\u0634 \u062a\u0642\u062f\u0631 \u062a\u0636\u064a\u0641 \u0623\u0648 \u062a\u0639\u062f\u0651\u0644';
      document.body.appendChild(b);
    }
    if (!viewer && b && b.parentNode) b.parentNode.removeChild(b);
  }

  function loadRole() {
    if (!client || !session) return Promise.resolve();
    return client.from('members').select('role').eq('user_id', session.user.id).maybeSingle()
      .then(function (r) {
        role = (r && r.data && r.data.role) ? r.data.role : 'viewer';
        applyReadOnly();
      })
      .catch(function () { role = 'viewer'; applyReadOnly(); });
  }

  function applyUserSwitch(s) {
    try {
      var prevUid = localStorage.getItem('mahami.sync.uid');
      if (prevUid && s && s.user && prevUid !== s.user.id && typeof window.defaultState === 'function') {
        window.state = window.defaultState();
        saveLocal();
        if (typeof window.render === 'function') window.render();
      }
      if (s && s.user) localStorage.setItem('mahami.sync.uid', s.user.id);
    } catch (e) {}
  }

  function signOut() {
    var finish = function () {
      session = null;
      role = null;
      try { localStorage.removeItem('mahami.auth'); } catch (e) {}
      try { document.body.classList.remove('is-readonly'); } catch (e) {}
      var rb = document.getElementById('ro-banner');
      if (rb && rb.parentNode) rb.parentNode.removeChild(rb);
      setStatus('signedout');
      showGate('خرجت. تقدر تدخل تاني في أي وقت.');
    };
    if (!client) { finish(); return; }
    client.auth.signOut().then(finish).catch(finish);
  }

  /* ---------- التشغيل ---------- */
  function boot() {
    if (booted) return;
    booted = true;
    if (!window.supabase || !window.supabase.createClient) {
      setStatus(navigator.onLine === false ? 'offline' : 'error');
      if (typeof window.MahamiToast === 'function') {
        window.MahamiToast('\u0645\u0634 \u0642\u0627\u062f\u0631 \u0623\u0648\u0635\u0644 \u0644\u0633\u064a\u0631\u0641\u0631 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u2014 \u0627\u062a\u0623\u0643\u062f \u0645\u0646 \u0627\u0644\u0646\u062a \u0648\u0627\u0639\u0645\u0644 \u062a\u062d\u062f\u064a\u062b \u0644\u0644\u0635\u0641\u062d\u0629');
      }
      return;
    }
    client = window.supabase.createClient(CFG.url, CFG.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'mahami.auth' }
    });
    client.auth.getSession().then(function (res) {
      session = res && res.data ? res.data.session : null;
      if (session) {
        hideGate();
        loadRole().then(function () { syncNow(); });
      }
      else if (navigator.onLine === false) { setStatus('offline'); }
      else { setStatus('signedout'); showGate(); }
    }).catch(function () {
      setStatus(navigator.onLine === false ? 'offline' : 'error');
    });

    client.auth.onAuthStateChange(function (event, s) {
      if (event === 'SIGNED_OUT') { session = null; setStatus('signedout'); }
      if (event === 'SIGNED_IN' && s) { session = s; }
      if (event === 'TOKEN_REFRESHED' && s) { session = s; }
    });

    document.addEventListener('click', function (e) {
      var el = e.target.closest && e.target.closest('[data-action]');
      if (!el) return;
      if (el.dataset.action === 'signout') { e.preventDefault(); signOut(); }
      if (el.dataset.action === 'sync-now') { e.preventDefault(); syncNow(true); }
    }, true);

    window.addEventListener('online', function () { if (session) syncNow(); });
    window.addEventListener('offline', function () { setStatus('offline'); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && session) syncNow();
    });
    setInterval(function () { if (session && document.visibilityState === 'visible') syncNow(); }, 60000);
  }

  window.MSync = {
    schedule: schedule,
    now: function () { return syncNow(true); },
    signOut: signOut,
    syncText: syncText,
    accountText: accountText,
    role: function () { return role; },
    boot: boot
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
