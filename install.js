/* مهامي — زرار تثبيت التطبيق (PWA)
   كروم/أندرويد: بنمسك حدث beforeinstallprompt ونعرض زرار «ثبّت التطبيق» يفتح نافذة التثبيت.
   آيفون/سفاري: مفيش حدث زي ده، فالزرار بيفتح ورقة تعليمات الإضافة للشاشة الرئيسية.
   التطبيق المتثبت أو اللي بيتفتح لوحده: الزرار بيختفي خالص. */
'use strict';

(function () {
  var LS_DISMISS = 'mahami.install.dismissed';
  var LS_DONE = 'mahami.install.done';

  var deferred = null;
  var installedNow = false;
  var busy = false;
  var sheetEl = null;
  var lastFocus = null;

  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M4 17.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5"/></svg>';
  var SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4"/><path d="M8 8l4-4 4 4"/><rect x="5" y="11" width="14" height="9" rx="2"/></svg>';

  function flag(k) { try { return localStorage.getItem(k) === '1'; } catch (e) { return false; } }
  function setFlag(k, on) { try { if (on) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch (e) {} }

  function mq(q) { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; } }
  function isStandalone() {
    return mq('(display-mode: standalone)') || mq('(display-mode: fullscreen)') ||
      mq('(display-mode: minimal-ui)') || !!window.navigator.standalone;
  }
  function isIOS() {
    var ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }
  /* التثبيت ممكن؟ كروم لما الحدث يوصل، وآيفون دايمًا (بتعليمات)، وغير كده لأ */
  function canInstall() {
    if (installedNow || isStandalone() || flag(LS_DONE)) return false;
    return !!deferred || isIOS();
  }

  function state() {
    return {
      standalone: isStandalone(),
      ios: isIOS(),
      canPrompt: !!deferred,
      canInstall: canInstall(),
      dismissed: flag(LS_DISMISS),
      installed: installedNow || flag(LS_DONE)
    };
  }

  function toast(msg) {
    if (window.MahamiToast) { window.MahamiToast(msg); return; }
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    setTimeout(function () { el.hidden = true; }, 3200);
  }

  function homeCard() {
    return '<div class="install-card">' +
      '<span class="install-ico">' + ICON + '</span>' +
      '<div class="install-txt"><div class="t">ثبّت «مهامي» على جهازك</div>' +
      '<div class="d">يفتح من الشاشة الرئيسية زي أي تطبيق، أسرع وبيشتغل من غير نت.</div></div>' +
      '<button class="btn btn-primary btn-sm" data-action="install-app">ثبّت التطبيق</button>' +
      '<button class="install-x" data-action="install-dismiss" aria-label="إخفاء" title="إخفاء">&times;</button>' +
      '</div>';
  }

  function settingsBlock() {
    var d = isIOS()
      ? 'خطوتين من شريط المشاركة في سفاري'
      : 'زرار واحد، والتطبيق يستقر على الشاشة الرئيسية';
    return '<div class="section-title">التطبيق</div>' +
      '<div class="panel"><div class="srow"><div class="grow">' +
      '<div class="t">تثبيت على الشاشة الرئيسية</div><div class="d">' + d + '</div></div>' +
      '<button class="btn btn-sm btn-primary" data-action="install-app">ثبّت التطبيق</button>' +
      '</div></div>';
  }

  /* بيملا الأماكن اللي التطبيق سايبها فاضية في الرئيسية والإعدادات */
  function sync() {
    var slots = document.querySelectorAll('[data-install-slot]');
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var kind = slot.getAttribute('data-install-slot');
      var html = '';
      if (canInstall()) {
        if (kind === 'settings') html = settingsBlock();
        else html = flag(LS_DISMISS) ? '' : homeCard();
      }
      if (slot.innerHTML !== html) slot.innerHTML = html;
    }
  }

  function openSheet() {
    if (!sheetEl) return;
    lastFocus = document.activeElement;
    sheetEl.hidden = false;
    document.body.style.overflow = 'hidden';
    var b = sheetEl.querySelector('.sheet-foot .btn');
    if (b && b.focus) b.focus();
  }
  function closeSheet() {
    if (!sheetEl || sheetEl.hidden) return;
    sheetEl.hidden = true;
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function startInstall() {
    if (busy || !canInstall()) return;
    if (deferred) {
      busy = true;
      var p = deferred;
      deferred = null;               /* الحدث بيستخدم مرة واحدة */
      try { p.prompt(); } catch (e) { busy = false; sync(); return; }
      var done = function (res) {
        busy = false;
        if (res && res.outcome === 'accepted') toast('تمام — التطبيق بيتثبت دلوقتي');
        else toast('تقدر تثبته من قايمة المتصفح: «تثبيت التطبيق»');
        sync();
      };
      try { p.userChoice.then(done, done); } catch (e) { busy = false; sync(); }
      return;
    }
    if (isIOS()) openSheet();
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    setFlag(LS_DONE, false);         /* المتصفح بيقول التثبيت متاح يعني مش متثبت */
    sync();
  });

  window.addEventListener('appinstalled', function () {
    installedNow = true;
    deferred = null;
    setFlag(LS_DONE, true);
    closeSheet();
    sync();
    toast('اتثبت — دوّر على «مهامي» على شاشتك');
  });

  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    var a = el.getAttribute('data-action');
    if (a === 'install-app') { e.preventDefault(); startInstall(); return; }
    if (a === 'install-dismiss') { setFlag(LS_DISMISS, true); sync(); return; }
    if (a === 'install-close') { closeSheet(); return; }
  }, false);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'Esc') closeSheet();
  });

  try {
    var dm = window.matchMedia('(display-mode: standalone)');
    if (dm.addEventListener) dm.addEventListener('change', sync);
    else if (dm.addListener) dm.addListener(sync);
  } catch (e) {}

  function boot() {
    sheetEl = document.getElementById('install-sheet');
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.MInstall = { sync: sync, state: state, openSheet: openSheet, closeSheet: closeSheet };
})();
