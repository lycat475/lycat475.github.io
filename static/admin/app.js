/* ============================================================
   lycat475 写作台 · 应用逻辑
   零依赖；所有内容经 GitHub Contents/Trees API 原子提交。
   ============================================================ */
(function () {
  'use strict';

  var GH = window.LycatGH || null;
  var MD = window.LycatMD || null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function $id(id) { return document.getElementById(id); }
  function on(el, ev, fn, opts) { if (el) el.addEventListener(ev, fn, opts); }
  function esc(text) { return MD ? MD.escapeHtml(text) : String(text == null ? '' : text); }

  var DRAFT_PREFIX = 'lycat_admin_draft::';
  var DRAFT_TTL = 7 * 24 * 60 * 60 * 1000;
  // 出于安全考虑不再支持 SVG 上传（SVG 可携带脚本）。
  var IMAGE_RE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
  var FRONT_MATTER_WHITELIST = ['title', 'description', 'date', 'draft', 'tags', 'github'];

  var state = {
    view: 'posts',
    initialized: false,

    posts: [],
    postsLoaded: false,
    postsLoading: false,
    postsPromise: null,
    filter: 'all',
    search: '',

    current: null,
    dirty: false,
    saving: false,
    deleting: false,
    previewTimer: null,
    previewStale: false,
    composing: false,
    draftTimer: null,
    editors: { post: null, about: null },

    sync: {
      seq: 0,
      pending: 0,
      slugSeq: Object.create(null),
      status: Object.create(null),
      failedAttachments: Object.create(null)
    },

    gallery: {
      loaded: false,
      loading: false,
      processing: false,
      publishing: false,
      promise: null,
      images: [],
      index: null,
      pending: [],
      deleted: Object.create(null),
      observer: null
    },

    about: {
      loaded: false,
      loading: false,
      promise: null,
      dirty: false,
      path: 'content/about/index.md',
      meta: {},
      body: '',
      images: Object.create(null)
    },

    site: {
      loaded: false,
      loading: false,
      promise: null,
      now: [],
      links: [],
      hugoRaw: '',
      dirtyNow: false,
      dirtyLinks: false,
      dirtyConfig: false,
      commitQueue: Promise.resolve(),
      savingNow: false,
      savingLinks: false,
      savingConfig: false
    },

    deploy: {
      timer: null,
      startedAt: 0,
      busy: false,
      promise: null,
      last: null
    },

    modal: null,
    toastTimer: null,
    toastHideTimer: null,
    legacyToken: null
  };

  var els = {};

  function cacheElements() {
    els.loginView = $id('login-view');
    els.appView = $id('app-view');
    els.loginForm = $id('login-form');
    els.tokenInput = $id('token-input');
    els.tokenToggle = $id('token-toggle');
    els.loginSubmit = $id('login-submit');
    els.loginError = $id('login-error');
    els.rememberSession = $id('remember-session');
    els.legacyBanner = $id('legacy-banner');
    els.legacyMigrate = $id('legacy-migrate');
    els.legacyClear = $id('legacy-clear');
    els.scopeWarning = $id('scope-warning');

    els.toast = $id('toast');
    els.modalRoot = $id('modal-root');
    els.themeToggle = $id('theme-toggle');
    els.logoutBtn = $id('logout-btn');
    els.deployPill = $id('deploy-pill');

    els.sidebarToggle = $id('sidebar-toggle');
    els.sidebarBackdrop = $id('sidebar-backdrop');
    els.newPostBtn = $id('new-post-btn');
    els.postSearch = $id('post-search');
    els.postList = $id('post-list');
    els.postSlug = $id('post-slug');
    els.postStatus = $id('post-status');

    els.editorBody = $id('editor-body');
    els.editorInput = $id('editor-input');
    els.preview = $id('preview');
    els.postMeta = $id('post-meta');
    els.fieldTitle = $id('field-title');
    els.metaDateWrap = $id('meta-date-wrap');
    els.fieldDate = $id('field-date');
    els.datePickerBtn = $id('date-picker-btn');
    els.dateNowBtn = $id('date-now-btn');
    els.fieldDateHint = $id('field-date-hint');
    els.fieldDescription = $id('field-description');
    els.fieldTags = $id('field-tags');
    els.fieldDraft = $id('field-draft');
    els.fieldSlug = $id('field-slug');

    els.savePostBtn = $id('save-post-btn');
    els.deletePostBtn = $id('delete-post-btn');
    els.insertImageBtn = $id('insert-image-btn');
    els.postImageInput = $id('post-image-input');
    els.importMdBtn = $id('import-md-btn');
    els.cleanEscapesBtn = $id('clean-escapes-btn');
    els.attachmentBar = $id('attachment-bar');

    els.gallerySub = $id('gallery-sub');
    els.galleryGrid = $id('gallery-grid');
    els.galleryUploadBtn = $id('gallery-upload-btn');
    els.galleryFileInput = $id('gallery-file-input');
    els.galleryPublishBtn = $id('gallery-publish-btn');
    els.galleryDrop = $id('gallery-drop');

    els.aboutTitle = $id('about-title');
    els.aboutGithub = $id('about-github');
    els.aboutInput = $id('about-input');
    els.aboutPreview = $id('about-preview');
    els.saveAboutBtn = $id('save-about-btn');

    els.nowList = $id('now-list');
    els.nowStatus = $id('now-status');
    els.addNowBtn = $id('add-now-btn');
    els.saveNowBtn = $id('save-now-btn');
    els.linksList = $id('links-list');
    els.linksStatus = $id('links-status');
    els.addLinkBtn = $id('add-link-btn');
    els.saveLinksBtn = $id('save-links-btn');
    els.saveConfigBtn = $id('save-config-btn');
    els.cfgStatus = $id('cfg-status');
    els.cfgTitle = $id('cfg-title');
    els.cfgH1 = $id('cfg-h1');
    els.cfgIntro = $id('cfg-intro');
    els.cfgAuthor = $id('cfg-author');
    els.cfgSign = $id('cfg-sign');
    els.cfgFlag = $id('cfg-flag');
    els.cfgGallery = $id('cfg-gallery');
    els.cfgHolding = $id('cfg-holding');
    els.cfgHoldingTitle = $id('cfg-holding-title');
    els.cfgHoldingNote = $id('cfg-holding-note');
  }

  /* ============================================================
     通用工具
     ============================================================ */

  function setStatus(text) {
    if (els.postStatus) els.postStatus.textContent = text || '';
    if (state.editors && state.editors.post) {
      var saveText = /^(草稿|已发布|新文章|未保存|正在提交|已保存|保存失败)/.test(text || '') ? text : '';
      state.editors.post.setSaveState(saveText);
    }
  }

  function toast(message, type) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.className = 'toast' + (type ? ' is-' + type : '');
    els.toast.hidden = false;
    window.requestAnimationFrame(function () { els.toast.classList.add('is-visible'); });
    window.clearTimeout(state.toastTimer);
    window.clearTimeout(state.toastHideTimer);
    state.toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('is-visible');
      state.toastHideTimer = window.setTimeout(function () { els.toast.hidden = true; }, 220);
    }, type === 'error' ? 4200 : 3000);
  }

  function friendlyError(err) {
    if (!err) return '操作失败，请稍后重试。';
    if (err.status === 401) return 'Token 无效或已过期，请重新生成。';
    if (err.status === 403) return err.message || 'Token 没有写入权限。';
    if (err.status === 404) return '找不到仓库或文件，请检查 Token 范围。';
    if (err.status === 409 || err.status === 422) return '分支刚被更新，请重试一次。';
    if (/failed to fetch|network|load failed/i.test(err.message || '')) return '无法连接 GitHub，请检查网络。';
    return err.message || '操作失败，请稍后重试。';
  }

  function formatBytes(size) {
    var n = Number(size) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  function shortDate(value) {
    var m = /^\d{4}-\d{2}-\d{2}/.exec(String(value || ''));
    return m ? m[0] : '';
  }

  function nowE8Parts() {
    var shifted = new Date(Date.now() + 8 * 3600 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
      second: shifted.getUTCSeconds()
    };
  }

  function nowE8() {
    var p = nowE8Parts();
    return p.year + '-' + pad2(p.month) + '-' + pad2(p.day) + ' ' +
      pad2(p.hour) + ':' + pad2(p.minute) + ':' + pad2(p.second) + '+08:00';
  }

  function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function parsePostDate(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    var m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:([ Tt])(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?([Zz]|[+-]\d{2}:?\d{2})?)?$/.exec(s);
    if (!m) return null;

    var year = Number(m[1]);
    var month = Number(m[2]);
    var day = Number(m[3]);
    if (year < 1970 || year > 2999 || month < 1 || month > 12) return null;
    if (day < 1 || day > daysInMonth(year, month)) return null;

    var hasTime = !!m[4];
    var sep = hasTime ? (m[4].toUpperCase() === 'T' ? 'T' : ' ') : ' ';
    var hour = hasTime ? Number(m[5]) : 0;
    var minute = hasTime ? Number(m[6]) : 0;
    var second = hasTime && m[7] != null ? Number(m[7]) : 0;
    if (hasTime && (hour > 23 || minute > 59 || second > 59)) return null;

    var tz = '';
    if (hasTime && m[8]) {
      if (m[8] === 'Z' || m[8] === 'z') {
        tz = 'Z';
      } else {
        var tzm = /^([+-])(\d{2}):?(\d{2})$/.exec(m[8]);
        if (!tzm) return null;
        var tzh = Number(tzm[2]);
        var tzmMin = Number(tzm[3]);
        if (tzh > 23 || tzmMin > 59) return null;
        tz = tzm[1] + pad2(tzh) + ':' + pad2(tzmMin);
      }
    }

    return {
      year: year,
      month: month,
      day: day,
      hasTime: hasTime,
      sep: sep,
      hour: hour,
      minute: minute,
      second: second,
      tz: tz,
      raw: s
    };
  }

  function formatPostDate(parts, options) {
    options = options || {};
    var datePart = parts.year + '-' + pad2(parts.month) + '-' + pad2(parts.day);
    if (!parts.hasTime) return datePart;
    var tz = parts.tz || (options.ensureTz ? '+08:00' : '');
    var sep = parts.sep === 'T' ? 'T' : ' ';
    return datePart + sep + pad2(parts.hour) + ':' + pad2(parts.minute) + ':' + pad2(parts.second) + tz;
  }

  function parseDateMs(raw) {
    var parsed = parsePostDate(raw);
    if (parsed) {
      var iso = parsed.year + '-' + pad2(parsed.month) + '-' + pad2(parsed.day) + 'T' +
        pad2(parsed.hour) + ':' + pad2(parsed.minute) + ':' + pad2(parsed.second) +
        (parsed.tz || '+08:00');
      var t = Date.parse(iso);
      if (!isNaN(t)) return t;
    }
    var fallback = Date.parse(String(raw || '').trim().replace(' ', 'T'));
    return isNaN(fallback) ? 0 : fallback;
  }

  function validatePostDate(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { valid: true, kind: '', message: '' };
    var parsed = parsePostDate(s);
    if (!parsed) {
      return { valid: false, kind: 'error', message: '格式无效（例：2026-12-07 14:30:00+08:00）' };
    }
    var notes = [];
    if (parsed.hasTime && !parsed.tz) {
      notes.push('未带时区，保存将自动补 +08:00');
    }
    var ms = parseDateMs(s);
    if (ms && ms > Date.now() + 60 * 1000) {
      notes.push('未来时间：Hugo 默认不会公开未来日期文章');
    }
    if (notes.length) {
      return { valid: true, kind: 'warn', message: notes.join(' · ') };
    }
    return { valid: true, kind: '', message: '' };
  }

  function refreshDateHint() {
    if (!els.fieldDate || !els.fieldDateHint) return;
    var check = validatePostDate(els.fieldDate.value);
    if (els.metaDateWrap) {
      els.metaDateWrap.classList.toggle('is-invalid', check.kind === 'error');
      els.metaDateWrap.classList.toggle('is-warn', check.kind === 'warn');
    }
    els.fieldDateHint.textContent = check.message || '';
    els.fieldDateHint.className = 'meta-date-hint' + (check.kind ? ' is-' + check.kind : '');
    els.fieldDateHint.hidden = !check.message;
  }

  function normalizeNowDate(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    var m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
    if (!m) return s;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (y < 1970 || y > 2999 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return s;
    return y + '.' + pad2(mo) + '.' + pad2(d);
  }

  /* ============================================================
     纸面日历与时间选择器（文章日期 + 近期动态共用）
     ============================================================ */

  var openDatePopover = null;

  function closeDatePicker() {
    if (!openDatePopover) return;
    if (openDatePopover.panel && openDatePopover.panel.parentNode) {
      openDatePopover.panel.parentNode.removeChild(openDatePopover.panel);
    }
    if (openDatePopover.anchor) {
      openDatePopover.anchor.setAttribute('aria-expanded', 'false');
    }
    openDatePopover = null;
  }

  function positionDatePopover(anchor, panel) {
    if (!anchor || !panel) return;
    var r = anchor.getBoundingClientRect();
    panel.style.left = '0px';
    panel.style.top = '0px';
    var pw = panel.offsetWidth || 280;
    var ph = panel.offsetHeight || 300;
    var left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
    var top = r.bottom + 6;
    if (top + ph > window.innerHeight - 8 && r.top - ph - 6 > 8) {
      top = r.top - ph - 6;
    } else if (top + ph > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - ph - 8);
    }
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(top) + 'px';
  }

  function openDatePicker(anchor, opts) {
    opts = opts || {};
    if (!anchor) return;
    if (openDatePopover && openDatePopover.anchor === anchor) {
      closeDatePicker();
      return;
    }
    closeToolbarMenu();
    closeDatePicker();

    var mode = opts.mode === 'date-dot' ? 'date-dot' : 'datetime';
    var today = nowE8Parts();
    var initial = parsePostDate(opts.value);
    var selected = {
      year: initial ? initial.year : today.year,
      month: initial ? initial.month : today.month,
      day: initial ? initial.day : today.day,
      hour: initial ? (initial.hasTime ? initial.hour : 0) : today.hour,
      minute: initial ? (initial.hasTime ? initial.minute : 0) : today.minute,
      second: initial ? (initial.hasTime ? initial.second : 0) : today.second,
      tz: (initial && initial.tz) ? initial.tz : '+08:00'
    };
    var viewYear = selected.year;
    var viewMonth = selected.month;

    var panel = document.createElement('div');
    panel.className = 'date-popover';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', mode === 'datetime' ? '选择文章日期与时间' : '选择动态日期');
    on(panel, 'click', function (e) { e.stopPropagation(); });

    function formatSelected() {
      if (mode === 'date-dot') {
        return selected.year + '.' + pad2(selected.month) + '.' + pad2(selected.day);
      }
      return selected.year + '-' + pad2(selected.month) + '-' + pad2(selected.day) + ' ' +
        pad2(selected.hour) + ':' + pad2(selected.minute) + ':' + pad2(selected.second) +
        (selected.tz || '+08:00');
    }

    function emit(closeAfter) {
      if (typeof opts.onChange === 'function') opts.onChange(formatSelected());
      if (closeAfter) closeDatePicker();
    }

    /* 头部：上月 / 年月下拉 / 下月 */
    var head = document.createElement('div');
    head.className = 'cal-head';

    var prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'cal-nav';
    prevBtn.textContent = '‹';
    prevBtn.setAttribute('aria-label', '上个月');

    var titleWrap = document.createElement('div');
    titleWrap.className = 'cal-title';

    var yearSel = document.createElement('select');
    yearSel.className = 'cal-select';
    yearSel.setAttribute('aria-label', '选择年份');

    var monthSel = document.createElement('select');
    monthSel.className = 'cal-select';
    monthSel.setAttribute('aria-label', '选择月份');
    for (var mo = 1; mo <= 12; mo++) {
      var mOpt = document.createElement('option');
      mOpt.value = String(mo);
      mOpt.textContent = pad2(mo) + '月';
      monthSel.appendChild(mOpt);
    }

    titleWrap.appendChild(yearSel);
    titleWrap.appendChild(monthSel);

    var nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'cal-nav';
    nextBtn.textContent = '›';
    nextBtn.setAttribute('aria-label', '下个月');

    head.appendChild(prevBtn);
    head.appendChild(titleWrap);
    head.appendChild(nextBtn);
    panel.appendChild(head);

    /* 星期头（周一到周日，与归档热力图一致） */
    var wk = document.createElement('div');
    wk.className = 'cal-weekdays';
    ['一', '二', '三', '四', '五', '六', '日'].forEach(function (w) {
      var s = document.createElement('span');
      s.textContent = w;
      wk.appendChild(s);
    });
    panel.appendChild(wk);

    var grid = document.createElement('div');
    grid.className = 'cal-grid';
    panel.appendChild(grid);

    var hInput = null, mInput = null, sInput = null, tzBtn = null;

    function syncYearOptions() {
      var minY = Math.min(today.year - 10, viewYear - 5, selected.year - 2);
      var maxY = Math.max(today.year + 5, viewYear + 5, selected.year + 2);
      yearSel.textContent = '';
      for (var y = minY; y <= maxY; y++) {
        var opt = document.createElement('option');
        opt.value = String(y);
        opt.textContent = y + '年';
        yearSel.appendChild(opt);
      }
      yearSel.value = String(viewYear);
    }

    function syncTimeInputs() {
      if (!hInput) return;
      hInput.value = pad2(selected.hour);
      mInput.value = pad2(selected.minute);
      sInput.value = pad2(selected.second);
      if (tzBtn) tzBtn.textContent = selected.tz || '+08:00';
    }

    function renderGrid() {
      syncYearOptions();
      monthSel.value = String(viewMonth);
      grid.textContent = '';

      var firstDow = (new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay() + 6) % 7; // Mon=0..Sun=6
      var curDays = daysInMonth(viewYear, viewMonth);
      var prevYear = viewMonth === 1 ? viewYear - 1 : viewYear;
      var prevMonth = viewMonth === 1 ? 12 : viewMonth - 1;
      var prevDays = daysInMonth(prevYear, prevMonth);
      var nextYear = viewMonth === 12 ? viewYear + 1 : viewYear;
      var nextMonth = viewMonth === 12 ? 1 : viewMonth + 1;

      for (var cell = 0; cell < 42; cell++) {
        var cy, cm, cd, isOut = false;
        if (cell < firstDow) {
          cy = prevYear; cm = prevMonth; cd = prevDays - firstDow + cell + 1; isOut = true;
        } else if (cell < firstDow + curDays) {
          cy = viewYear; cm = viewMonth; cd = cell - firstDow + 1;
        } else {
          cy = nextYear; cm = nextMonth; cd = cell - firstDow - curDays + 1; isOut = true;
        }

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cal-day' + (isOut ? ' is-out' : '');
        if (cy === today.year && cm === today.month && cd === today.day) btn.classList.add('is-today');
        if (cy === selected.year && cm === selected.month && cd === selected.day) btn.classList.add('is-selected');
        btn.textContent = String(cd);
        btn.setAttribute('data-cal-date', cy + '-' + cm + '-' + cd);
        grid.appendChild(btn);
      }
    }

    on(prevBtn, 'click', function () {
      if (viewMonth === 1) { viewYear--; viewMonth = 12; }
      else viewMonth--;
      renderGrid();
    });
    on(nextBtn, 'click', function () {
      if (viewMonth === 12) { viewYear++; viewMonth = 1; }
      else viewMonth++;
      renderGrid();
    });
    on(yearSel, 'change', function () {
      viewYear = Number(yearSel.value) || viewYear;
      renderGrid();
    });
    on(monthSel, 'change', function () {
      viewMonth = Number(monthSel.value) || viewMonth;
      renderGrid();
    });
    on(grid, 'click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-cal-date]') : null;
      if (!btn) return;
      var parts = btn.getAttribute('data-cal-date').split('-');
      selected.year = Number(parts[0]);
      selected.month = Number(parts[1]);
      selected.day = Number(parts[2]);
      viewYear = selected.year;
      viewMonth = selected.month;
      renderGrid();
      emit(mode === 'date-dot');
    });

    if (mode === 'datetime') {
      var timeRow = document.createElement('div');
      timeRow.className = 'cal-time';
      var tLabel = document.createElement('span');
      tLabel.textContent = '时间';

      var tInputs = document.createElement('div');
      tInputs.className = 'cal-time-inputs';

      function makeNum(max, val, label, onUpdate) {
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.inputMode = 'numeric';
        inp.className = 'cal-time-num';
        inp.maxLength = 2;
        inp.value = pad2(val);
        inp.setAttribute('aria-label', label);
        on(inp, 'input', function () {
          var digits = inp.value.replace(/\D+/g, '');
          if (digits !== inp.value) inp.value = digits;
          if (digits === '') return;
          var n = Math.min(max, Math.max(0, parseInt(digits, 10) || 0));
          onUpdate(n);
          emit(false);
        });
        on(inp, 'blur', function () {
          var n = Math.min(max, Math.max(0, parseInt(inp.value, 10) || 0));
          onUpdate(n);
          inp.value = pad2(n);
          emit(false);
        });
        on(inp, 'keydown', function (e) {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            var cur = parseInt(inp.value, 10) || 0;
            var next = e.key === 'ArrowUp' ? (cur + 1) % (max + 1) : (cur + max) % (max + 1);
            onUpdate(next);
            inp.value = pad2(next);
            emit(false);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            inp.blur();
            closeDatePicker();
          }
        });
        return inp;
      }

      hInput = makeNum(23, selected.hour, '小时', function (n) { selected.hour = n; });
      mInput = makeNum(59, selected.minute, '分钟', function (n) { selected.minute = n; });
      sInput = makeNum(59, selected.second, '秒', function (n) { selected.second = n; });

      var colon1 = document.createElement('span'); colon1.textContent = ':';
      var colon2 = document.createElement('span'); colon2.textContent = ':';
      tInputs.appendChild(hInput);
      tInputs.appendChild(colon1);
      tInputs.appendChild(mInput);
      tInputs.appendChild(colon2);
      tInputs.appendChild(sInput);

      tzBtn = document.createElement('button');
      tzBtn.type = 'button';
      tzBtn.className = 'cal-tz';
      tzBtn.textContent = selected.tz || '+08:00';
      tzBtn.title = '点击设为北京时间 +08:00';
      on(tzBtn, 'click', function () {
        selected.tz = '+08:00';
        tzBtn.textContent = '+08:00';
        emit(false);
      });

      timeRow.appendChild(tLabel);
      timeRow.appendChild(tInputs);
      timeRow.appendChild(tzBtn);
      panel.appendChild(timeRow);
    }

    var foot = document.createElement('div');
    foot.className = 'cal-foot';
    var quick = document.createElement('div');
    quick.className = 'cal-quick';

    function makeFootBtn(text, cls, fn) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'cal-foot-btn' + (cls ? ' ' + cls : '');
      b.textContent = text;
      on(b, 'click', fn);
      return b;
    }

    if (mode === 'datetime') {
      quick.appendChild(makeFootBtn('此刻', '', function () {
        var now = nowE8Parts();
        selected.year = now.year; selected.month = now.month; selected.day = now.day;
        selected.hour = now.hour; selected.minute = now.minute; selected.second = now.second;
        selected.tz = '+08:00';
        viewYear = now.year; viewMonth = now.month;
        renderGrid();
        syncTimeInputs();
        emit(false);
      }));
      quick.appendChild(makeFootBtn('00:00', '', function () {
        selected.hour = 0; selected.minute = 0; selected.second = 0;
        syncTimeInputs();
        emit(false);
      }));
      quick.appendChild(makeFootBtn('清空', '', function () {
        if (typeof opts.onChange === 'function') opts.onChange('');
        closeDatePicker();
      }));
      foot.appendChild(quick);
      foot.appendChild(makeFootBtn('确定', 'is-primary', function () {
        emit(true);
      }));
    } else {
      quick.appendChild(makeFootBtn('今天', '', function () {
        var now = nowE8Parts();
        selected.year = now.year; selected.month = now.month; selected.day = now.day;
        emit(true);
      }));
      quick.appendChild(makeFootBtn('昨天', '', function () {
        var yest = new Date(Date.now() + 8 * 3600 * 1000 - 24 * 3600 * 1000);
        selected.year = yest.getUTCFullYear();
        selected.month = yest.getUTCMonth() + 1;
        selected.day = yest.getUTCDate();
        emit(true);
      }));
      foot.appendChild(quick);
      foot.appendChild(makeFootBtn('关闭', '', closeDatePicker));
    }

    panel.appendChild(foot);
    document.body.appendChild(panel);
    anchor.setAttribute('aria-expanded', 'true');
    openDatePopover = { anchor: anchor, panel: panel };
    renderGrid();
    positionDatePopover(anchor, panel);
  }

  function stampE8() {
    var shifted = new Date(Date.now() + 8 * 3600 * 1000);
    var iso = shifted.toISOString();
    return iso.slice(0, 10).replace(/-/g, '') + '-' + iso.slice(11, 19).replace(/:/g, '');
  }

  function timeText() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function cloneMeta(meta) {
    try { return JSON.parse(JSON.stringify(meta || {})); } catch (e) { return {}; }
  }

  var SLUG_STRIP;
  try { SLUG_STRIP = new RegExp('[^\\p{L}\\p{N}-]+', 'gu'); }
  catch (e) { SLUG_STRIP = /[^a-zA-Z0-9\u4e00-\u9fa5-]+/g; }

  function slugify(input) {
    var s = String(input || '').trim().toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(SLUG_STRIP, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '');
    return s.slice(0, 64);
  }

  function defaultSlug() {
    var stamp = stampE8(); // YYYYMMDD-HHmmss
    return 'post-' + stamp.slice(0, 8) + '-' + stamp.slice(9, 13);
  }

  function uniqueSlug(base) {
    var candidate = slugify(base) || defaultSlug();
    var used = Object.create(null);
    state.posts.forEach(function (post) { used[post.slug.toLowerCase()] = true; });
    if (!used[candidate.toLowerCase()]) return candidate;
    var n = 2;
    while (used[(candidate + '-' + n).toLowerCase()]) n++;
    return candidate + '-' + n;
  }

  function parseTags(value) {
    return String(value || '').split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function tagsText(value) {
    if (Array.isArray(value)) return value.join(', ');
    return value == null ? '' : String(value);
  }

  function isBlocked() {
    return document.body.classList.contains('is-busy');
  }

  function setBusy(busy, label) {
    document.body.classList.toggle('is-busy', !!busy);
    if (els.loginSubmit) {
      els.loginSubmit.disabled = !!busy;
      els.loginSubmit.textContent = busy ? (label || '正在校验…') : '进入写作台';
    }
    if (els.tokenInput) els.tokenInput.disabled = !!busy;
  }

  function readJson(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  function removeKey(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  function isDraftKey(key) {
    return typeof key === 'string' && key.indexOf(DRAFT_PREFIX) === 0;
  }

  function readDraft(key) {
    var draft = readJson(key);
    if (!draft) return null;
    var savedAt = Number(draft.savedAt) || 0;
    // 本地草稿 7 天过期，避免旧内容长期滞留。
    if (!savedAt || Date.now() - savedAt > DRAFT_TTL) {
      removeKey(key);
      return null;
    }
    return draft;
  }

  function purgeExpiredDrafts() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (isDraftKey(key)) keys.push(key);
      }
      keys.forEach(function (key) { readDraft(key); });
    } catch (e) {}
  }

  function clearAllDrafts() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (isDraftKey(key)) keys.push(key);
      }
      keys.forEach(function (key) { localStorage.removeItem(key); });
    } catch (e) {}
  }

  /* ============================================================
     主题 / 侧栏 / 视图 / 弹窗
     ============================================================ */

  function syncThemeButtons() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var label = dark ? '切换到亮色' : '切换到暗色';
    $$('.theme-toggle').forEach(function (btn) {
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }

  var themeCurrent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

  function applyTheme(theme) {
    themeCurrent = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', themeCurrent);
    try { localStorage.setItem('theme', themeCurrent); } catch (e) {}
    syncThemeButtons();
  }

  /* 三套配色：冷白·石板蓝（默认）→ 暖纸·砖红 → 素宣·青瓷 */
  var PALETTE_ORDER = ['slate', 'warm', 'celadon'];
  var PALETTE_NAMES = { slate: '冷白·石板蓝', warm: '暖纸·砖红', celadon: '素宣·青瓷' };

  function currentPalette() {
    var p = document.documentElement.getAttribute('data-palette');
    return (p === 'warm' || p === 'celadon') ? p : 'slate';
  }
  var paletteCurrent = currentPalette();

  function syncPaletteButtons() {
    var label = '配色：' + PALETTE_NAMES[currentPalette()] + '（点击切换）';
    $$('.palette-toggle').forEach(function (btn) {
      btn.setAttribute('aria-label', label);
      btn.removeAttribute('title');
    });
  }

  function applyPalette(next) {
    paletteCurrent = next;
    if (next === 'slate') document.documentElement.removeAttribute('data-palette');
    else document.documentElement.setAttribute('data-palette', next);
    try { localStorage.setItem('palette', next); } catch (e) {}
    syncPaletteButtons();
  }

  var vtToken = 0;

  // 明暗/三色共用一个过渡令牌，任一时刻只让最后一次切换落状态并收尾。
  function settleThemePalette() {
    if (document.documentElement.getAttribute('data-theme') !== themeCurrent) applyTheme(themeCurrent);
    if (currentPalette() !== paletteCurrent) applyPalette(paletteCurrent);
  }

  function cyclePalette(btn) {
    var root = document.documentElement;
    var cur = paletteCurrent;
    var next = PALETTE_ORDER[(PALETTE_ORDER.indexOf(cur) + 1) % PALETTE_ORDER.length];
    paletteCurrent = next;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!document.startViewTransition || reduce || !btn) {
      applyPalette(next);
      return;
    }

    // 与主题切换一致：圆心 = 小色点中心，半径 = 到视口最远角
    var r = btn.getBoundingClientRect();
    var x = r.left + r.width / 2;
    var y = r.top + r.height / 2;
    var far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.style.setProperty('--vt-x', x + 'px');
    root.style.setProperty('--vt-y', y + 'px');
    root.style.setProperty('--vt-r', Math.ceil(far) + 'px');

    var token = ++vtToken;
    root.classList.add('theme-vt');
    try {
      var vt = document.startViewTransition(function () {
        // 连点或明暗/三色混点时只让最后一次过渡写状态。
        if (token === vtToken) applyPalette(paletteCurrent);
      });
      if (vt.ready && vt.ready.catch) vt.ready.catch(function () {});
      var done = function () {
        if (token !== vtToken) return;
        // 极端连点时浏览器可能跳过过渡回调，这里兜底把明暗与配色都落稳。
        settleThemePalette();
        root.classList.remove('theme-vt');
      };
      vt.finished.then(done, done);
    } catch (err) {
      root.classList.remove('theme-vt');
      settleThemePalette();
    }
  }

  function toggleTheme(btn) {
    var root = document.documentElement;
    var next = themeCurrent === 'dark' ? 'light' : 'dark';
    // 先翻转目标状态：连点时后续点击基于最新意图计算，不会被旧过渡覆盖。
    themeCurrent = next;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!document.startViewTransition || reduce || !btn) {
      applyTheme(next);
      return;
    }

    // 圆心 = 按钮中心；半径 = 到视口最远角的距离（与前台 site.js 一致）
    var r = btn.getBoundingClientRect();
    var x = r.left + r.width / 2;
    var y = r.top + r.height / 2;
    var far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.style.setProperty('--vt-x', x + 'px');
    root.style.setProperty('--vt-y', y + 'px');
    root.style.setProperty('--vt-r', Math.ceil(far) + 'px');

    var token = ++vtToken;
    root.classList.add('theme-vt');
    try {
      var vt = document.startViewTransition(function () {
        if (token === vtToken) applyTheme(themeCurrent);
      });
      // 连点时浏览器会跳过上一次过渡，ready 的 reject 不接住会在控制台留下 AbortError。
      if (vt.ready && vt.ready.catch) vt.ready.catch(function () {});
      var done = function () {
        // 只让最后一次切换清掉标记：连点时前一次结束不会打断后一次动画。
        if (token !== vtToken) return;
        settleThemePalette();
        root.classList.remove('theme-vt');
      };
      vt.finished.then(done, done);
    } catch (err) {
      root.classList.remove('theme-vt');
      settleThemePalette();
    }
  }

  function bindThemeToggle() {
    document.addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('.theme-toggle') : null;
      // 过渡快照层会吃掉点击（第二次点击 target 变成 <html>）：坐标落在按钮上照常切换。
      if (!btn && event.target === document.documentElement && document.documentElement.classList.contains('theme-vt')) {
        var toggles = $$('.theme-toggle');
        for (var i = 0; i < toggles.length; i++) {
          var br = toggles[i].getBoundingClientRect();
          if (br.width && event.clientX >= br.left && event.clientX <= br.right &&
              event.clientY >= br.top && event.clientY <= br.bottom) {
            btn = toggles[i];
            break;
          }
        }
      }
      if (btn) toggleTheme(btn);
    });
  }

  function bindPaletteToggle() {
    document.addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('.palette-toggle') : null;
      // 过渡快照层会吃掉点击：坐标落在小色点上时照常循环。
      if (!btn && event.target === document.documentElement && document.documentElement.classList.contains('theme-vt')) {
        var toggles = $$('.palette-toggle');
        for (var i = 0; i < toggles.length; i++) {
          var br = toggles[i].getBoundingClientRect();
          if (br.width && event.clientX >= br.left && event.clientX <= br.right &&
              event.clientY >= br.top && event.clientY <= br.bottom) {
            btn = toggles[i];
            break;
          }
        }
      }
      if (btn) cyclePalette(btn);
    });
  }

  function isMobile() {
    return window.matchMedia && window.matchMedia('(max-width: 840px)').matches;
  }

  function syncResponsivePane() {
    if (!els.editorBody) return;
    // 移动端 split 按钮被隐藏，默认 split 会让编辑/预览都不高亮，自动落到 edit。
    if (isMobile() && els.editorBody.getAttribute('data-pane-mode') === 'split') {
      els.editorBody.setAttribute('data-pane-mode', 'edit');
    }
    var mode = els.editorBody.getAttribute('data-pane-mode') || 'split';
    $$('.post-pane-switch .pane-btn').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pane') === mode);
    });
    if (state.previewStale && isPreviewVisible()) schedulePreview(0);
  }

  function syncSidebarButton() {
    if (!els.sidebarToggle) return;
    var open = isMobile()
      ? document.body.classList.contains('sidebar-open')
      : !document.body.classList.contains('sidebar-collapsed');
    els.sidebarToggle.setAttribute('aria-expanded', String(open));
    els.sidebarToggle.setAttribute('aria-label',
      (isMobile() ? (open ? '关闭' : '打开') : (open ? '收起' : '展开')) + '文章列表');
  }

  function setSidebar(open) {
    document.body.classList.toggle('sidebar-open', !!open);
    if (els.sidebarBackdrop) els.sidebarBackdrop.hidden = !open || !isMobile();
    syncSidebarButton();
  }

  function setView(name) {
    state.view = name;
    $$('.tab').forEach(function (tab) {
      var active = tab.getAttribute('data-view') === name;
      tab.classList.toggle('is-active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });

    ['posts', 'gallery', 'about', 'site'].forEach(function (key) {
      var section = $id('view-' + key);
      if (!section) return;
      var active = key === name;
      section.hidden = !active;
      section.classList.toggle('is-active', active);
    });

    setSidebar(false);
    closeDatePicker();
    if (name === 'posts' && state.previewStale && isPreviewVisible()) schedulePreview(0);
    if (name === 'gallery') loadGallery();
    if (name === 'about' && !state.about.loaded) loadAbout();
    if (name === 'site' && !state.site.loaded) loadSiteData();
  }

  function closeModal(value) {
    var current = state.modal;
    if (!current) {
      if (els.modalRoot) {
        els.modalRoot.hidden = true;
        els.modalRoot.innerHTML = '';
      }
      return;
    }
    state.modal = null;
    document.removeEventListener('keydown', current.onKey);
    els.modalRoot.hidden = true;
    els.modalRoot.innerHTML = '';
    if (current.resolve) current.resolve(value);
  }

  function showModal(html, resolve, setup) {
    closeModal(false);
    els.modalRoot.innerHTML = html;
    els.modalRoot.hidden = false;

    var onKey = function (event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal(false);
      }
    };
    document.addEventListener('keydown', onKey);
    state.modal = { resolve: resolve, onKey: onKey };

    els.modalRoot.onclick = function (event) {
      if (event.target === els.modalRoot) closeModal(false);
    };

    if (setup) setup({ root: els.modalRoot, close: closeModal });
  }

  function confirmDialog(options) {
    options = options || {};
    var title = esc(options.title || '确认');
    var text = String(options.text == null ? '' : options.text);
    var confirmText = esc(options.confirmText || '确认');
    var cancelText = esc(options.cancelText || '取消');
    var html = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<h2 class="modal-title" id="modal-title">' + title + '</h2>' +
      '<p class="modal-text" data-modal-text></p>' +
      '<div class="modal-actions">' +
      '<button class="btn" type="button" data-modal-cancel>' + cancelText + '</button>' +
      '<button class="btn ' + (options.danger ? 'btn-danger' : 'btn-primary') + '" type="button" data-modal-confirm>' +
      confirmText + '</button></div></div>';

    return new Promise(function (resolve) {
      showModal(html, resolve, function (ctx) {
        // 外部文本只走 textContent，绝不拼进 innerHTML。
        var textNode = $('[data-modal-text]', ctx.root);
        if (textNode) textNode.textContent = text;
        var cancel = $('[data-modal-cancel]', ctx.root);
        var confirm = $('[data-modal-confirm]', ctx.root);
        if (cancel) cancel.addEventListener('click', function () { ctx.close(false); });
        if (confirm) {
          confirm.addEventListener('click', function () { ctx.close(true); });
          window.setTimeout(function () { confirm.focus(); }, 30);
        }
      });
    });
  }

  function hasAnyDirty() {
    return !!(state.dirty || state.about.dirty ||
      state.site.dirtyNow || state.site.dirtyLinks || state.site.dirtyConfig);
  }

  function guardDirty() {
    if (!state.dirty) return Promise.resolve(true);
    return confirmDialog({
      title: '未保存的改动',
      text: '当前文章还有未保存的改动。继续操作会丢弃这些改动。',
      confirmText: '放弃改动',
      danger: true
    });
  }

  /* ============================================================
     登录 / 启动
     ============================================================ */

  function showLogin(message) {
    if (els.appView) els.appView.hidden = true;
    if (els.loginView) els.loginView.hidden = false;
    document.body.classList.remove('is-authed');
    setFocusMode(false);
    stopDeployPolling();
    if (els.loginError) {
      els.loginError.textContent = message || '';
      els.loginError.hidden = !message;
    }
  }

  function showLegacyBanner() {
    if (els.legacyBanner) els.legacyBanner.hidden = false;
  }

  function hideLegacyBanner() {
    if (els.legacyBanner) els.legacyBanner.hidden = true;
  }

  function renderScopeWarning(info) {
    if (!els.scopeWarning) return;
    var broad = (info && info.broadScopes) || [];
    if (!broad.length) {
      els.scopeWarning.hidden = true;
      els.scopeWarning.textContent = '';
      return;
    }
    els.scopeWarning.textContent = '当前 Token 权限过宽（' + broad.join('、') +
      '）。建议改用仅授权 lycat475/lycat475.github.io 的 Contents 读写 Fine-grained PAT，降低泄露后的影响面。';
    els.scopeWarning.hidden = false;
  }

  function showApp(info, silent) {
    if (els.loginView) els.loginView.hidden = true;
    if (els.appView) els.appView.hidden = false;
    document.body.classList.add('is-authed');
    renderScopeWarning(info);
    setView(state.view || 'posts');
    if (!state.postsLoaded) loadPosts(true);
    refreshDeploy();
    if (!silent && info && info.login) toast('已连接 GitHub · ' + info.login, 'success');
  }

  function loginWithToken(token, options) {
    options = options || {};
    if (!GH) {
      showLogin('GitHub 数据层未加载，请刷新页面。');
      return Promise.resolve();
    }
    if (!GH.looksLikeGithubToken(token)) {
      toast('Token 格式不像 GitHub PAT，仍会继续验证。', 'error');
    }
    setBusy(true);
    if (els.loginError) els.loginError.hidden = true;
    return GH.verifyAuth(token).then(function (info) {
      if (options.persist !== false) GH.setToken(token, !!options.sessionOnly);
      if (options.legacy) {
        GH.clearLegacy();
        hideLegacyBanner();
        state.legacyToken = null;
      }
      if (els.tokenInput) els.tokenInput.value = '';
      state.initialized = true;
      showApp(info, options.silent);
    }).catch(function (err) {
      if (err && err.status === 401) GH.clearToken();
      showLogin(friendlyError(err));
    }).then(function () {
      setBusy(false);
    });
  }

  function doLogout() {
    if (GH) {
      GH.clearToken();
      GH.clearBlobCache();
    }
    clearAllDrafts();
    stopDeployPolling();
    if (els.scopeWarning) {
      els.scopeWarning.hidden = true;
      els.scopeWarning.textContent = '';
    }
    hideLegacyBanner();
    state.legacyToken = null;
    state.posts = [];
    state.postsLoaded = false;
    state.postsLoading = false;
    state.postsPromise = null;
    state.current = null;
    state.dirty = false;
    state.gallery.loaded = false;
    state.gallery.images = [];
    state.gallery.pending = [];
    state.gallery.deleted = Object.create(null);
    state.about.loaded = false;
    state.about.dirty = false;
    state.about.meta = {};
    state.about.body = '';
    state.about.images = Object.create(null);
    state.site.loaded = false;
    state.site.loading = false;
    state.site.promise = null;
    state.site.now = [];
    state.site.links = [];
    state.site.hugoRaw = '';
    state.site.dirtyNow = false;
    state.site.dirtyLinks = false;
    state.site.dirtyConfig = false;
    state.site.commitQueue = Promise.resolve();
    state.site.savingNow = false;
    state.site.savingLinks = false;
    state.site.savingConfig = false;
    state.sync.seq = 0;
    state.sync.pending = 0;
    state.sync.slugSeq = Object.create(null);
    state.sync.status = Object.create(null);
    state.sync.failedAttachments = Object.create(null);
    emptyEditor('登录后载入文章…');
    showLogin('');
    toast('已退出，本地 Token 已清除。');
  }

  /* ============================================================
     文章列表
     ============================================================ */

  function hasDraft(slug) {
    try { return localStorage.getItem(DRAFT_PREFIX + slug) !== null; }
    catch (e) { return false; }
  }

  function renderPostList() {
    if (!els.postList) return;
    var query = state.search.trim().toLowerCase();

    var posts = state.posts.filter(function (post) {
      if (state.filter === 'published' && post.draft) return false;
      if (state.filter === 'draft' && !post.draft) return false;
      if (!query) return true;
      return (post.title || '').toLowerCase().indexOf(query) !== -1 ||
        post.slug.toLowerCase().indexOf(query) !== -1;
    });

    if (!posts.length) {
      var message = state.posts.length ? '没有匹配的文章。' : '还没有文章。点「＋ 新文章」开始。';
      els.postList.innerHTML = '<li class="sidebar-empty">' + esc(message) + '</li>';
      return;
    }

    var html = '';
    posts.forEach(function (post) {
      var active = state.current && state.current.slug === post.slug && state.current.mode === 'edit';
      var syncState = state.sync.status[post.slug] || '';
      var dirty = (active && state.dirty) || (!syncState && hasDraft(post.slug));
      var date = shortDate(post.date);
      html += '<li><button class="post-item' + (active ? ' is-active' : '') + (dirty ? ' is-dirty' : '') +
        '" type="button" data-slug="' + esc(post.slug) + '">' +
        '<span class="post-item-title">' + esc(post.title || post.slug) + '</span>' +
        '<span class="post-item-meta">' +
        (date ? '<span class="post-item-date">' + esc(date) + '</span>' : '<span>无日期</span>') +
        (post.draft ? '<span class="post-item-badge is-draft">草稿</span>' : '') +
        (syncState === 'syncing' ? '<span class="post-item-badge is-syncing">同步中…</span>' : '') +
        (syncState === 'error' ? '<span class="post-item-badge is-sync-err">待同步</span>' : '') +
        (dirty ? '<span>未保存</span>' : '') +
        '</span></button></li>';
    });
    els.postList.innerHTML = html;
  }

  function upsertLocalPostEntry(slug, meta, content, images) {
    var entry = {
      slug: slug,
      title: meta.title || slug,
      description: meta.description || '',
      date: meta.date || '',
      draft: !!meta.draft,
      content: content,
      images: (images || []).slice()
    };
    var idx = -1;
    for (var i = 0; i < state.posts.length; i++) {
      if (state.posts[i].slug === slug) { idx = i; break; }
    }
    if (idx !== -1) state.posts[idx] = entry;
    else state.posts.unshift(entry);
    state.posts.sort(function (a, b) {
      return (parseDateMs(b.date) - parseDateMs(a.date)) || a.slug.localeCompare(b.slug);
    });
    return entry;
  }

  function loadPosts(openFirst, options) {
    options = options || {};
    if (state.postsLoading && state.postsPromise) return state.postsPromise;

    state.postsLoading = true;
    if (!options.silent && els.postList) {
      els.postList.innerHTML = '<li class="sidebar-empty">正在载入文章…</li>';
    }

    state.postsPromise = GH.listPosts().then(function (posts) {
      var list = (posts || []).slice();
      // 合并仍在本地待同步/同步中的文章，避免远端旧列表覆盖本地乐观状态。
      var bySlug = Object.create(null);
      list.forEach(function (p, idx) { bySlug[p.slug] = idx; });
      state.posts.forEach(function (localPost) {
        if (!state.sync.status[localPost.slug]) return;
        if (bySlug[localPost.slug] != null) list[bySlug[localPost.slug]] = localPost;
        else list.unshift(localPost);
      });
      state.posts = list;
      state.postsLoaded = true;
      renderPostList();

      if (state.current && state.current.mode === 'edit') {
        syncCurrentFromList();
      } else if (!state.current && openFirst && state.posts.length) {
        openPost(state.posts[0]);
      } else if (!state.current && !state.posts.length) {
        emptyEditor('还没有文章。写第一篇吧。');
      }
      return state.posts;
    }).catch(function (err) {
      state.postsLoaded = true;
      if (!options.silent) {
        if (els.postList) {
          els.postList.innerHTML = '<li class="sidebar-empty">文章载入失败：' + esc(friendlyError(err)) + '</li>';
        }
        toast(friendlyError(err), 'error');
      }
      return [];
    }).then(function (posts) {
      state.postsLoading = false;
      state.postsPromise = null;
      return posts;
    });

    return state.postsPromise;
  }

  function syncCurrentFromList() {
    if (!state.current) return;
    var found = null;
    for (var i = 0; i < state.posts.length; i++) {
      if (state.posts[i].slug === state.current.slug) { found = state.posts[i]; break; }
    }
    if (found) {
      state.current.original = found;
      if (!state.dirty) {
        var parsed = MD.parseFrontMatter(found.content || '');
        state.current.meta = parsed.meta;
      }
    }
  }

  function syncSaveButtonLabel() {
    if (!els.savePostBtn) return;
    els.savePostBtn.textContent = (els.fieldDraft && els.fieldDraft.checked) ? '保存草稿' : '保存发布';
  }

  function selectPost(slug) {
    if (state.deleting) {
      toast('正在删除文章，请稍候。');
      return;
    }

    var post = null;
    for (var i = 0; i < state.posts.length; i++) {
      if (state.posts[i].slug === slug) { post = state.posts[i]; break; }
    }
    if (!post) return;

    if (state.current && state.current.mode === 'edit' && state.current.slug === slug) {
      setSidebar(false);
      return;
    }

    guardDirty().then(function (ok) {
      if (!ok) return;
      openPost(post);
    });
  }

  function emptyEditor(message) {
    closeDatePicker();
    state.current = null;
    state.dirty = false;
    if (els.postMeta) els.postMeta.hidden = true;
    if (els.fieldDate) els.fieldDate.value = '';
    refreshDateHint();
    if (els.editorInput) {
      els.editorInput.value = '';
      els.editorInput.disabled = true;
      els.editorInput.placeholder = '选择左侧文章，或新建一篇…';
    }
    if (els.preview) els.preview.innerHTML = '';
    if (els.postSlug) els.postSlug.textContent = '未选择文章';
    setStatus(message || '');
    if (els.deletePostBtn) els.deletePostBtn.disabled = true;
    if (els.attachmentBar) {
      els.attachmentBar.hidden = true;
      els.attachmentBar.innerHTML = '';
    }
  }

  function updateSlugLabel() {
    if (!state.current) return;
    if (state.current.mode === 'new') {
      if (els.postSlug) els.postSlug.textContent = '新文章 · ' + (els.fieldSlug.value || state.current.slug);
    } else {
      if (els.postSlug) els.postSlug.textContent = state.current.slug;
    }
  }

  function openPost(post) {
    var parsed = MD.parseFrontMatter(post.content || '');
    var meta = parsed.meta || {};
    var body = parsed.body || '';

    state.current = {
      mode: 'edit',
      slug: post.slug,
      meta: cloneMeta(meta),
      original: post,
      existingImages: (post.images || []).slice(),
      attachments: []
    };
    state.dirty = false;

    if (els.fieldTitle) els.fieldTitle.value = meta.title != null ? String(meta.title) : (post.title || '');
    if (els.fieldDescription) els.fieldDescription.value = meta.description != null ? String(meta.description) : '';
    if (els.fieldDate) els.fieldDate.value = meta.date != null ? String(meta.date) : (post.date || '');
    closeDatePicker();
    refreshDateHint();
    if (els.fieldDraft) els.fieldDraft.checked = meta.draft === true;
    if (els.fieldTags) els.fieldTags.value = tagsText(meta.tags);
    if (els.fieldSlug) {
      els.fieldSlug.value = post.slug;
      els.fieldSlug.readOnly = true;
    }

    if (els.postMeta) els.postMeta.hidden = false;
    if (els.editorInput) {
      els.editorInput.value = body;
      els.editorInput.disabled = false;
      els.editorInput.placeholder = '在这里写 Markdown…';
    }
    if (els.deletePostBtn) els.deletePostBtn.disabled = false;
    var postSync = state.sync.status[post.slug];
    setStatus(postSync === 'syncing' ? '已存本地 · 后台同步中…' :
      (postSync === 'error' ? '云同步失败（已存本地）' : (meta.draft ? '草稿' : '已发布')));
    syncSaveButtonLabel();
    updateSlugLabel();
    renderPostList();
    renderAttachmentBar();
    schedulePreview(0);
    setSidebar(false);
    maybeRestoreDraft(post.slug);
  }

  function createNewPost(options) {
    options = options || {};
    var slug = uniqueSlug(defaultSlug());

    state.current = {
      mode: 'new',
      slug: slug,
      meta: {},
      original: null,
      existingImages: [],
      attachments: []
    };
    state.dirty = false;

    if (els.fieldTitle) els.fieldTitle.value = '';
    if (els.fieldDescription) els.fieldDescription.value = '';
    if (els.fieldDate) els.fieldDate.value = nowE8();
    closeDatePicker();
    refreshDateHint();
    if (els.fieldDraft) els.fieldDraft.checked = true;
    if (els.fieldTags) els.fieldTags.value = '';
    if (els.fieldSlug) {
      els.fieldSlug.value = slug;
      els.fieldSlug.readOnly = false;
    }

    if (els.postMeta) els.postMeta.hidden = false;
    if (els.editorInput) {
      els.editorInput.value = '';
      els.editorInput.disabled = false;
      els.editorInput.placeholder = '在这里写 Markdown…';
    }
    if (els.deletePostBtn) els.deletePostBtn.disabled = true;
    setStatus('新文章');
    syncSaveButtonLabel();
    updateSlugLabel();
    renderPostList();
    renderAttachmentBar();
    schedulePreview(0);
    setSidebar(false);
    if (options.focus !== false && els.fieldTitle) els.fieldTitle.focus();
    if (!options.skipDraft) maybeRestoreDraft('__new__');
    return state.current;
  }

  /* ============================================================
     本地草稿
     ============================================================ */

  function currentDraftKey() {
    if (!state.current) return null;
    return DRAFT_PREFIX + (state.current.mode === 'new' ? '__new__' : state.current.slug);
  }

  function saveDraftNow() {
    if (!state.current || !state.dirty) return;
    var key = currentDraftKey();
    if (!key) return;
    var payload = {
      title: els.fieldTitle ? els.fieldTitle.value : '',
      description: els.fieldDescription ? els.fieldDescription.value : '',
      date: els.fieldDate ? els.fieldDate.value : '',
      draft: els.fieldDraft ? els.fieldDraft.checked : false,
      tags: els.fieldTags ? els.fieldTags.value : '',
      body: els.editorInput ? els.editorInput.value : '',
      // 只存文本字段：不把 base64 图片塞进 localStorage（体积与泄露风险）。
      pending: [],
      savedAt: Date.now()
    };
    writeJson(key, payload);
  }

  function clearDraft(slug) {
    removeKey(DRAFT_PREFIX + slug);
  }

  function maybeRestoreDraft(slug) {
    if (state.sync.status[slug]) return;
    var key = DRAFT_PREFIX + slug;
    var draft = readDraft(key);
    if (!draft) return;

    var curBody = els.editorInput ? els.editorInput.value : '';
    var unchanged = String(draft.body || '').replace(/\n+$/, '') === curBody.replace(/\n+$/, '') &&
      draft.title === (els.fieldTitle ? els.fieldTitle.value : '') &&
      draft.description === (els.fieldDescription ? els.fieldDescription.value : '') &&
      draft.date === (els.fieldDate ? els.fieldDate.value : '') &&
      !!draft.draft === !!(els.fieldDraft && els.fieldDraft.checked);
    if (unchanged) return;

    var when = draft.savedAt ? new Date(draft.savedAt).toLocaleString() : '之前';
    confirmDialog({
      title: '发现本地草稿',
      text: '本机保存了一份 ' + when + ' 的草稿。要恢复到编辑器吗？恢复后仍需点「保存发布」才会提交。',
      confirmText: '恢复草稿',
      cancelText: '忽略'
    }).then(function (ok) {
      if (!ok) return;
      if (!state.current) return;
      if (currentDraftKey() !== key) return;
      if (state.dirty) return;

      if (els.fieldTitle) els.fieldTitle.value = draft.title || '';
      if (els.fieldDescription) els.fieldDescription.value = draft.description || '';
      if (els.fieldDate) els.fieldDate.value = draft.date || '';
      refreshDateHint();
      if (els.fieldDraft) els.fieldDraft.checked = !!draft.draft;
      if (els.fieldTags) els.fieldTags.value = draft.tags || '';
      if (els.editorInput) els.editorInput.value = draft.body || '';

      state.current.attachments = [];
      (draft.pending || []).forEach(function (item) {
        if (!item || !item.name || !item.base64) return;
        // 旧草稿可能残留任意文件名/类型：再次清洗并剔除 SVG。
        var name = MD.safeImageName(item.name);
        if (!name || /\.svg$/i.test(name)) return;
        var mime = String(item.mime || 'image/png').toLowerCase();
        if (!/^image\/(png|jpe?g|webp|gif|avif|bmp)$/.test(mime)) mime = 'image/png';
        var dataUrl = 'data:' + mime + ';base64,' + item.base64;
        state.current.attachments.push({
          name: name,
          base64: item.base64,
          dataUrl: dataUrl,
          size: item.size || MD.base64Size(item.base64),
          mime: mime,
          kind: 'draft'
        });
      });

      markDirty();
      updateSlugLabel();
      renderAttachmentBar();
      schedulePreview(0);
      toast('已恢复本地草稿');
    });
  }

  function markDirty() {
    if (!state.current) return;
    var wasDirty = state.dirty;
    state.dirty = true;
    if (!wasDirty || (els.postStatus && els.postStatus.textContent !== '未保存')) {
      setStatus('未保存');
      if (els.postList) {
        var active = $('.post-item.is-active', els.postList);
        if (active) active.classList.add('is-dirty');
      }
    }
    window.clearTimeout(state.draftTimer);
    var len = els.editorInput ? els.editorInput.value.length : 0;
    var draftDelay = len > 80000 ? 4500 : (len > 12000 ? 2800 : 1600);
    state.draftTimer = window.setTimeout(function () {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(saveDraftNow, { timeout: 1200 });
      } else {
        saveDraftNow();
      }
    }, draftDelay);
  }

  /* ============================================================
     预览 / 图片解析（增量块级 Diff + 不可见暂停 + 自适应防抖）
     ============================================================ */

  function isPreviewVisible() {
    if (!els.editorBody || !els.preview) return false;
    if (state.view !== 'posts') return false;
    var mode = els.editorBody.getAttribute('data-pane-mode') || 'split';
    if (mode === 'edit') return false;
    if (mode === 'split' && isMobile()) return false;
    return true;
  }

  function previewDelayFor(len) {
    if (len > 80000) return 650;
    if (len > 20000) return 420;
    if (len > 6000) return 260;
    return 140;
  }

  function patchPreviewDOM(container, nextBlocks) {
    if (!container) return;
    if (!Array.isArray(nextBlocks)) {
      container._mdBlocks = null;
      container.innerHTML = String(nextBlocks || '');
      return;
    }

    var prevBlocks = container._mdBlocks;
    var childNodes = container.children;
    if (!prevBlocks || prevBlocks.length !== childNodes.length) {
      container.innerHTML = nextBlocks.join('\n');
      container._mdBlocks = (container.children.length === nextBlocks.length) ? nextBlocks : null;
      return;
    }

    var oldLen = prevBlocks.length;
    var newLen = nextBlocks.length;
    var head = 0;
    while (head < oldLen && head < newLen && prevBlocks[head] === nextBlocks[head]) head++;

    // 前后完全一致，零 DOM 写入
    if (head === oldLen && head === newLen) return;

    var oldTail = oldLen;
    var newTail = newLen;
    while (oldTail > head && newTail > head && prevBlocks[oldTail - 1] === nextBlocks[newTail - 1]) {
      oldTail--;
      newTail--;
    }

    // 仅解析发生变化的中间几块，前后未改动块（含图片、代码块）DOM 纹丝不动
    var tpl = document.createElement('template');
    var sliceHtml = '';
    for (var k = head; k < newTail; k++) sliceHtml += nextBlocks[k];
    tpl.innerHTML = sliceHtml;

    var expectedAdded = newTail - head;
    if (tpl.content.children.length !== expectedAdded) {
      container.innerHTML = nextBlocks.join('\n');
      container._mdBlocks = (container.children.length === nextBlocks.length) ? nextBlocks : null;
      return;
    }

    var anchor = oldTail < childNodes.length ? childNodes[oldTail] : null;
    for (var r = oldTail - 1; r >= head; r--) {
      container.removeChild(childNodes[r]);
    }
    if (expectedAdded > 0) {
      container.insertBefore(tpl.content, anchor);
    }
    container._mdBlocks = nextBlocks;
  }

  function schedulePreview(delay) {
    window.clearTimeout(state.previewTimer);
    if (!isPreviewVisible()) {
      state.previewStale = true;
      return;
    }
    var wait = delay;
    if (wait == null) {
      wait = previewDelayFor(els.editorInput ? els.editorInput.value.length : 0);
    }
    state.previewTimer = window.setTimeout(renderPreview, wait);
  }

  function cleanRelative(src) {
    var s = String(src || '').trim().replace(/^<|>$/g, '').replace(/\\/g, '/');
    s = s.split('#')[0].split('?')[0];
    try { s = decodeURIComponent(s); } catch (e) {}
    return s.replace(/^\.\//, '');
  }

  function makePostImageResolver() {
    var pending = Object.create(null);
    var existing = Object.create(null);

    if (state.current) {
      state.current.attachments.forEach(function (item) {
        pending[item.name.toLowerCase()] = item.dataUrl;
        pending[(item.name.split('/').pop() || '').toLowerCase()] = item.dataUrl;
      });
      state.current.existingImages.forEach(function (img) {
        existing[img.name.toLowerCase()] = img;
        var base = (img.name.split('/').pop() || '').toLowerCase();
        if (!existing[base]) existing[base] = img;
        if (img.path) existing[img.path.toLowerCase()] = img;
      });
    }

    return function (src) {
      if (!src) return '';
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(src)) return src;

      var clean = cleanRelative(src);
      var lower = clean.toLowerCase();
      var base = (lower.split('/').pop() || '');

      if (pending[lower]) return pending[lower];
      if (pending[base]) return pending[base];

      var hit = existing[lower] || existing[base] || existing['assets/' + base];
      if (hit) {
        if (hit._url) return hit._url;
        if (!hit._loading) {
          hit._loading = true;
          GH.getRawImageUrl(hit.path, hit.sha).then(function (url) {
            hit._url = url;
            hit._loading = false;
            schedulePreview(80);
          }).catch(function () {
            hit._loading = false;
            schedulePreview(80);
          });
        }
        return '';
      }
      return src;
    };
  }

  function renderPreview() {
    if (!els.preview) return;
    if (!state.current) {
      els.preview._mdBlocks = null;
      els.preview.innerHTML = '';
      state.previewStale = false;
      return;
    }
    if (!isPreviewVisible()) {
      state.previewStale = true;
      return;
    }
    state.previewStale = false;
    try {
      var text = els.editorInput ? els.editorInput.value : '';
      var resolver = makePostImageResolver();
      if (MD.renderBlocks) {
        if (!els.preview._mdCache) els.preview._mdCache = {};
        patchPreviewDOM(els.preview, MD.renderBlocks(text, {
          resolveImage: resolver,
          cache: els.preview._mdCache
        }));
      } else {
        els.preview._mdBlocks = null;
        els.preview.innerHTML = MD.render(text, { resolveImage: resolver });
      }
    } catch (err) {
      els.preview._mdBlocks = null;
      els.preview.innerHTML = '<p class="sidebar-empty">预览渲染失败：' + esc(err.message) + '</p>';
    }
  }

  /* ============================================================
     附件条 / 插入图片 / 粘贴
     ============================================================ */

  function attachmentNames() {
    var names = Object.create(null);
    if (!state.current) return names;
    state.current.existingImages.forEach(function (img) { names[img.name.toLowerCase()] = true; });
    state.current.attachments.forEach(function (img) { names[img.name.toLowerCase()] = true; });
    return names;
  }

  function makeUniqueAttachmentName(name, extra) {
    var used = attachmentNames();
    if (state.current) {
      state.current.existingImages.forEach(function (img) { used[(img.name.split('/').pop() || '').toLowerCase()] = true; });
    }
    if (extra) {
      Object.keys(extra).forEach(function (key) { used[key.toLowerCase()] = true; });
    }

    var candidate = MD.safeImageName(name);
    if (!used[candidate.toLowerCase()]) return candidate;
    var dot = candidate.lastIndexOf('.');
    var stem = dot === -1 ? candidate : candidate.slice(0, dot);
    var ext = dot === -1 ? '' : candidate.slice(dot);
    var n = 2;
    while (used[(stem + '-' + n + ext).toLowerCase()]) n++;
    return stem + '-' + n + ext;
  }

  function addAttachment(name, dataUrl, size, mime, kind, exact) {
    if (!state.current) return null;
    var finalName = exact ? name : makeUniqueAttachmentName(name);
    var base64 = MD.dataUrlToBase64(dataUrl);
    var item = {
      name: finalName,
      base64: base64,
      dataUrl: dataUrl,
      size: size || MD.base64Size(base64),
      mime: mime || 'image/png',
      kind: kind || 'manual'
    };
    state.current.attachments.push(item);
    return item;
  }

  function insertAt(start, end, text) {
    if (!els.editorInput || !state.current) return;
    var value = els.editorInput.value;
    start = Math.max(0, Math.min(start == null ? value.length : start, value.length));
    end = Math.max(start, Math.min(end == null ? start : end, value.length));
    els.editorInput.value = value.slice(0, start) + text + value.slice(end);
    var pos = start + text.length;
    els.editorInput.selectionStart = pos;
    els.editorInput.selectionEnd = pos;
    els.editorInput.focus();
    markDirty();
    schedulePreview(0);
  }

  function insertImageRefs(names) {
    if (!names.length) return;
    var text = names.map(function (name) { return '![](' + name + ')'; }).join('\n');
    insertAt(els.editorInput.selectionStart, els.editorInput.selectionEnd, text);
  }

  function renderAttachmentBar() {
    if (!els.attachmentBar) return;
    if (!state.current) {
      els.attachmentBar.hidden = true;
      els.attachmentBar.innerHTML = '';
      return;
    }

    var existing = state.current.existingImages || [];
    var pending = state.current.attachments || [];
    if (!existing.length && !pending.length) {
      els.attachmentBar.hidden = true;
      els.attachmentBar.innerHTML = '';
      return;
    }

    var html = '';
    existing.forEach(function (img) {
      var src = img._url ? esc(img._url) : '';
      html += '<div class="attach-chip is-existing" data-name="' + esc(img.name) + '">' +
        '<img alt=""' + (src ? ' src="' + src + '"' : '') +
        ' data-thumb-path="' + esc(img.path) + '" data-thumb-sha="' + esc(img.sha || '') + '">' +
        '<span class="attach-name">' + esc(img.name) +
        '<span class="attach-flag">已上传</span></span>' +
        '<span class="attach-actions"><button class="attach-btn" type="button" data-attach-insert="' +
        esc(img.name) + '" title="插入引用" aria-label="插入引用">＋</button></span></div>';
    });
    pending.forEach(function (img) {
      html += '<div class="attach-chip" data-name="' + esc(img.name) + '">' +
        '<img alt="" src="' + esc(img.dataUrl) + '">' +
        '<span class="attach-name">' + esc(img.name) +
        '<span class="attach-flag">待上传 · ' + esc(formatBytes(img.size)) + '</span></span>' +
        '<span class="attach-actions">' +
        '<button class="attach-btn" type="button" data-attach-insert="' + esc(img.name) +
        '" title="插入引用" aria-label="插入引用">＋</button>' +
        '<button class="attach-btn" type="button" data-attach-remove="' + esc(img.name) +
        '" title="移除待上传图片" aria-label="移除待上传图片">×</button></span></div>';
    });

    els.attachmentBar.innerHTML = html;
    els.attachmentBar.hidden = false;

    $$('img[data-thumb-path]', els.attachmentBar).forEach(function (node) {
      if (node.getAttribute('src')) return;
      var path = node.getAttribute('data-thumb-path');
      var sha = node.getAttribute('data-thumb-sha') || null;
      GH.getRawImageUrl(path, sha).then(function (url) {
        node.src = url;
      }).catch(function () {});
    });
  }

  function handleAttachmentClick(event) {
    var button = event.target.closest ? event.target.closest('button') : null;
    if (!button || !state.current) return;

    var insertName = button.getAttribute('data-attach-insert');
    if (insertName) {
      insertAt(els.editorInput.selectionStart, els.editorInput.selectionEnd, '![](' + insertName + ')');
      return;
    }

    var removeName = button.getAttribute('data-attach-remove');
    if (removeName) {
      state.current.attachments = state.current.attachments.filter(function (img) {
        return img.name !== removeName;
      });
      markDirty();
      renderAttachmentBar();
      schedulePreview(0);
    }
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(reader.error || new Error('读取图片失败')); };
      reader.readAsDataURL(file);
    });
  }

  function guessMime(name, fallback) {
    if (fallback && /^image\//.test(fallback)) return fallback;
    if (/\.png$/i.test(name)) return 'image/png';
    if (/\.webp$/i.test(name)) return 'image/webp';
    if (/\.gif$/i.test(name)) return 'image/gif';
    if (/\.avif$/i.test(name)) return 'image/avif';
    return 'image/jpeg';
  }

  function isSvgFile(name, type) {
    return /\.svg$/i.test(String(name || '')) || /image\/svg\+xml/i.test(String(type || ''));
  }

  function warnSvg() {
    toast('出于安全考虑不支持上传 SVG，请转为 PNG/WebP/JPG', 'error');
  }

  function handlePickedImages(files) {
    if (!state.current) {
      toast('请先新建或选择一篇文章。');
      return;
    }
    var all = Array.prototype.slice.call(files || []);
    var hasSvg = all.some(function (file) { return isSvgFile(file.name, file.type); });
    if (hasSvg) warnSvg();

    var list = all.filter(function (file) {
      if (isSvgFile(file.name, file.type)) return false;
      return /^image\//.test(file.type) || IMAGE_RE.test(file.name || '');
    });
    if (!list.length) return;

    var chain = Promise.resolve();
    var names = [];
    list.forEach(function (file) {
      chain = chain.then(function () {
        return fileToDataUrl(file).then(function (dataUrl) {
          var item = addAttachment(file.name, dataUrl, file.size, guessMime(file.name, file.type), 'manual');
          if (item) names.push(item.name);
        });
      }).catch(function (err) {
        toast('图片读取失败：' + err.message, 'error');
      });
    });

    chain.then(function () {
      insertImageRefs(names);
      renderAttachmentBar();
      if (names.length) toast('已挂载 ' + names.length + ' 张图片');
    });
  }

  function reservePasteNames(count) {
    var stamp = stampE8();
    var names = [];
    var extra = Object.create(null);
    for (var i = 0; i < count; i++) {
      var base = 'img-' + stamp + (i ? '-' + (i + 1) : '') + '.png';
      var unique = makeUniqueAttachmentName(base, extra);
      extra[unique.toLowerCase()] = true;
      names.push(unique);
    }
    return names;
  }

  function handlePaste(event) {
    if (!state.current) return;
    var clipboard = event.clipboardData;
    if (!clipboard || !clipboard.items) return;

    var files = [];
    var hasSvg = false;
    for (var i = 0; i < clipboard.items.length; i++) {
      var item = clipboard.items[i];
      if (item.kind !== 'file') continue;
      if (isSvgFile('', item.type)) {
        hasSvg = true;
        continue;
      }
      if (/^image\//.test(item.type || '')) {
        var file = item.getAsFile();
        if (file && isSvgFile(file.name, file.type)) hasSvg = true;
        else if (file) files.push(file);
      }
    }
    if (hasSvg) warnSvg();
    if (!files.length) {
      if (hasSvg) event.preventDefault();
      return;
    }

    event.preventDefault();
    var start = els.editorInput.selectionStart;
    var end = els.editorInput.selectionEnd;
    var names = reservePasteNames(files.length);
    var inserted = [];
    var chain = Promise.resolve();

    files.forEach(function (file, index) {
      chain = chain.then(function () {
        var reserved = names[index];
        return MD.stripExif(file, {
          mime: 'image/png',
          name: reserved.replace(/\.png$/i, '')
        }).then(function (cleaned) {
          var dataUrl = cleaned.dataUrl;
          addAttachment(cleaned.name || reserved, dataUrl, cleaned.size, 'image/png', 'paste', true);
          inserted.push(cleaned.name || reserved);
        }).catch(function () {
          return fileToDataUrl(file).then(function (dataUrl) {
            var fallback = reserved.replace(/\.png$/i, /^image\/jpe?g$/i.test(file.type) ? '.jpg' : '.png');
            addAttachment(fallback, dataUrl, file.size, guessMime(file.name, file.type), 'paste', true);
            inserted.push(fallback);
          });
        });
      });
    });

    chain.then(function () {
      insertAt(start, end, inserted.map(function (name) { return '![](' + name + ')'; }).join('\n'));
      renderAttachmentBar();
      if (inserted.length) toast('已粘贴 ' + inserted.length + ' 张图片');
    }).catch(function (err) {
      toast('粘贴图片失败：' + err.message, 'error');
    });
  }

  /* ============================================================
     导入弹窗
     ============================================================ */

  function openImportDialog() {
    if (!state.current) {
      toast('请先新建或选择一篇文章。');
      return;
    }

    var html = '<div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="import-title">' +
      '<h2 class="modal-title" id="import-title">导入 Markdown</h2>' +
      '<p class="modal-text">拖入 .md 文件或整个文件夹。代码块与行内代码里的图片路径不会被改写；同名图片会自动加 <code>-2</code>。</p>' +
      '<div class="import-drop" id="import-drop">' +
      '<p>把 .md 或文件夹拖到这里</p>' +
      '<div class="import-actions">' +
      '<button class="btn btn-small" type="button" data-import-pick="files">选择文件</button>' +
      '<button class="btn btn-small" type="button" data-import-pick="folder">选择文件夹</button>' +
      '</div></div>' +
      '<p class="import-status" id="import-status"></p>' +
      '<input id="import-files-input" type="file" multiple accept=".md,.markdown,.mdown,image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" hidden>' +
      '<input id="import-folder-input" type="file" webkitdirectory directory multiple hidden>' +
      '<div class="modal-actions"><button class="btn" type="button" data-modal-cancel>取消</button></div></div>';

    showModal(html, null, function (ctx) {
      var drop = $id('import-drop');
      var status = $id('import-status');
      var filesInput = $id('import-files-input');
      var folderInput = $id('import-folder-input');
      var cancel = $('[data-modal-cancel]', ctx.root);
      var pickFiles = $('[data-import-pick="files"]', ctx.root);
      var pickFolder = $('[data-import-pick="folder"]', ctx.root);

      function setImportStatus(text, isError) {
        if (!status) return;
        status.textContent = text || '';
        status.className = 'import-status' + (isError ? ' is-error' : '');
      }

      on(cancel, 'click', function () { ctx.close(false); });
      on(pickFiles, 'click', function () { filesInput.click(); });
      on(pickFolder, 'click', function () { folderInput.click(); });

      on(filesInput, 'change', function () {
        handleEntries(MD.fileListToEntries(filesInput.files));
        filesInput.value = '';
      });
      on(folderInput, 'change', function () {
        handleEntries(MD.fileListToEntries(folderInput.files));
        folderInput.value = '';
      });

      ['dragenter', 'dragover'].forEach(function (type) {
        on(drop, type, function (event) {
          event.preventDefault();
          drop.classList.add('is-over');
        });
      });
      ['dragleave', 'dragend'].forEach(function (type) {
        on(drop, type, function () { drop.classList.remove('is-over'); });
      });
      on(drop, 'drop', function (event) {
        event.preventDefault();
        drop.classList.remove('is-over');
        setImportStatus('正在读取文件夹…');
        MD.filesFromDataTransfer(event.dataTransfer).then(function (entries) {
          handleEntries(entries);
        }).catch(function (err) {
          setImportStatus('读取失败：' + err.message, true);
        });
      });

      function handleEntries(entries) {
        var mdEntries = (entries || []).filter(function (entry) {
          return MD.isMarkdownFile(entry.path || entry.file.name);
        });
        if (!mdEntries.length) {
          setImportStatus('没有找到 .md 文件，请重新选择。', true);
          return;
        }
        if (!entries.length) {
          setImportStatus('没有可读取的文件。', true);
          return;
        }

        var svgCount = (entries || []).filter(function (entry) {
          return isSvgFile(entry.path || entry.file.name, entry.file.type);
        }).length;
        if (svgCount) warnSvg();

        var mdEntry = mdEntries[0];
        setImportStatus('正在读取 ' + mdEntry.path + ' …');

        MD.readTextFile(mdEntry.file).then(function (text) {
          var parsed = MD.parseFrontMatter(text);
          var reserved = [];
          if (state.current) {
            state.current.existingImages.forEach(function (img) { reserved.push(img.name); });
            state.current.attachments.forEach(function (img) { reserved.push(img.name); });
          }

          var result = MD.prepareImport(parsed.body, entries, { reserved: reserved });

          if (!state.current) createNewPost({ force: true, skipDraft: true, focus: false });

          // 导入时 front matter 只保留白名单字段，丢弃 Hugo 危险控制字段。
          var kept = {};
          var dropped = [];
          Object.keys(parsed.meta).forEach(function (key) {
            if (FRONT_MATTER_WHITELIST.indexOf(key) !== -1) kept[key] = parsed.meta[key];
            else dropped.push(key);
          });
          state.current.meta = cloneMeta(kept);

          if (els.fieldTitle) els.fieldTitle.value = kept.title != null ? String(kept.title) : '';
          if (els.fieldDescription) {
            els.fieldDescription.value = kept.description != null ? String(kept.description) : '';
          }
          if (els.fieldDate) els.fieldDate.value = kept.date != null ? String(kept.date) : '';
          refreshDateHint();
          if (els.fieldDraft) els.fieldDraft.checked = kept.draft === true;
          if (els.fieldTags) els.fieldTags.value = tagsText(kept.tags);

          if (state.current.mode === 'new' && els.fieldSlug) {
            var path = mdEntry.path || '';
            var parts = path.split('/');
            var fileBase = (parts.pop() || '').replace(/\.(md|markdown|mdown)$/i, '');
            var candidate = '';
            if (parts.length && /^index$/i.test(fileBase)) candidate = parts[parts.length - 1];
            else if (!/^index$/i.test(fileBase)) candidate = fileBase;
            if (candidate) els.fieldSlug.value = uniqueSlug(slugify(candidate));
          }

          if (els.editorInput) els.editorInput.value = result.markdown;

          var chain = Promise.resolve();
          result.images.forEach(function (image) {
            chain = chain.then(function () {
              return fileToDataUrl(image.file).then(function (dataUrl) {
                addAttachment(image.name, dataUrl, image.file.size, guessMime(image.name, image.file.type), 'import', true);
              }).catch(function () {
                // 单张图片读取失败不阻断整篇导入。
              });
            });
          });

          return chain.then(function () {
            updateSlugLabel();
            markDirty();
            renderAttachmentBar();
            schedulePreview(0);
            ctx.close(true);

            var message = '已导入 ' + result.images.length + ' 张图片';
            if (result.missing.length) {
              message += '；缺失 ' + result.missing.length + ' 张：' +
                result.missing.slice(0, 3).join('、') + (result.missing.length > 3 ? '…' : '');
            }
            if (mdEntries.length > 1) message += '（仅导入第一个 .md）';
            if (dropped.length) {
              message += '；已过滤非白名单字段：' + dropped.slice(0, 6).join('、') +
                (dropped.length > 6 ? '…' : '');
            }
            if (svgCount) message += '；已跳过 ' + svgCount + ' 个 SVG';
            toast(message, (result.missing.length || dropped.length || svgCount) ? 'error' : 'success');
          });
        }).catch(function (err) {
          setImportStatus('导入失败：' + friendlyError(err), true);
        });
      }
    });
  }

  /* ============================================================
     保存 / 删除文章
     ============================================================ */

  function formValues() {
    return {
      title: els.fieldTitle ? els.fieldTitle.value.trim() : '',
      description: els.fieldDescription ? els.fieldDescription.value.trim() : '',
      date: els.fieldDate ? els.fieldDate.value.trim() : '',
      draft: !!(els.fieldDraft && els.fieldDraft.checked),
      tags: parseTags(els.fieldTags ? els.fieldTags.value : ''),
      slug: els.fieldSlug ? els.fieldSlug.value.trim() : '',
      body: els.editorInput ? els.editorInput.value : ''
    };
  }

  function normalizePostDate(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    var parsed = parsePostDate(s);
    if (!parsed) return s;
    return formatPostDate(parsed, { ensureTz: true });
  }

  function savePost() {
    if (!state.current) return Promise.resolve();
    var values = formValues();
    if (values.date) {
      var dateCheck = validatePostDate(values.date);
      if (!dateCheck.valid) {
        refreshDateHint();
        toast('日期' + dateCheck.message + '，请修正后再保存。', 'error');
        if (els.fieldDate) els.fieldDate.focus();
        return Promise.resolve();
      }
      values.date = normalizePostDate(values.date);
      if (els.fieldDate) els.fieldDate.value = values.date;
      refreshDateHint();
    }

    if (!values.title) {
      toast('请先填写文章标题。');
      if (els.fieldTitle) els.fieldTitle.focus();
      return Promise.resolve();
    }

    var slug = slugify(values.slug) || state.current.slug;
    if (!slug) {
      toast('目录 slug 不能为空。');
      if (els.fieldSlug) els.fieldSlug.focus();
      return Promise.resolve();
    }

    if (state.current.mode === 'new') {
      for (var i = 0; i < state.posts.length; i++) {
        if (state.posts[i].slug.toLowerCase() === slug.toLowerCase()) {
          toast('目录 slug 已存在，请换一个。');
          if (els.fieldSlug) els.fieldSlug.focus();
          return Promise.resolve();
        }
      }
    }

    var meta = cloneMeta(state.current.meta);
    meta.title = values.title;
    if (values.description) meta.description = values.description;
    else delete meta.description;
    if (values.date) meta.date = values.date;
    else delete meta.date;
    meta.draft = !!values.draft;
    meta.tags = values.tags;

    var content = MD.buildFrontMatter(meta, values.body);
    var base = 'content/posts/' + slug;

    // 合并此前云同步失败暂存的附件 + 本次新增附件（按文件名去重）
    var carry = state.sync.failedAttachments[slug] || [];
    var currentAtts = state.current.attachments || [];
    var attByName = Object.create(null);
    var attachments = [];
    carry.concat(currentAtts).forEach(function (item) {
      if (!item || !item.name || !item.base64) return;
      if (attByName[item.name]) return;
      attByName[item.name] = true;
      attachments.push(item);
    });

    var upserts = [{ path: base + '/index.md', content: content }];
    attachments.forEach(function (item) {
      upserts.push({ path: base + '/' + item.name, content: item.base64, encoding: 'base64' });
    });

    var isNew = state.current.mode === 'new';
    var oldSlug = state.current.slug;
    var pendingCount = attachments.length;

    // 1. 优先同步保存到本地（0ms 落盘），立即可切换文章/模块或继续写作
    window.clearTimeout(state.draftTimer);
    var localPayload = {
      title: values.title,
      description: values.description,
      date: values.date,
      draft: !!values.draft,
      tags: tagsText(values.tags),
      body: values.body,
      pending: [],
      savedAt: Date.now()
    };
    var localSaved = writeJson(DRAFT_PREFIX + slug, localPayload);
    if (isNew) clearDraft('__new__');
    if (oldSlug && oldSlug !== slug) clearDraft(oldSlug);

    var newImages = attachments.map(function (item) {
      return {
        name: item.name,
        path: base + '/' + item.name,
        size: item.size,
        url: item.dataUrl
      };
    });
    var existingMap = Object.create(null);
    var mergedImages = [];
    (state.current.existingImages || []).concat(newImages).forEach(function (img) {
      if (!img || !img.name || existingMap[img.name]) return;
      existingMap[img.name] = true;
      mergedImages.push(img);
    });

    var localEntry = upsertLocalPostEntry(slug, meta, content, mergedImages);
    state.current = {
      mode: 'edit',
      slug: slug,
      meta: meta,
      original: localEntry,
      existingImages: mergedImages,
      attachments: []
    };
    state.dirty = false;

    if (els.fieldSlug) {
      els.fieldSlug.value = slug;
      els.fieldSlug.readOnly = true;
    }
    if (els.deletePostBtn) els.deletePostBtn.disabled = false;

    var seq = ++state.sync.seq;
    state.sync.slugSeq[slug] = seq;
    state.sync.status[slug] = 'syncing';
    state.sync.pending++;
    delete state.sync.failedAttachments[slug];

    setStatus(localSaved ? '已存本地 · 后台同步中…' : '正在后台同步…');
    syncSaveButtonLabel();
    updateSlugLabel();
    renderPostList();
    renderAttachmentBar();
    schedulePreview(0);

    toast(
      (localSaved ? (meta.draft ? '草稿已存本地' : '已存本地') : '本地存储受限') +
      '，后台静默同步云端中…' + (pendingCount ? '（含 ' + pendingCount + ' 张图片）' : ''),
      'success'
    );

    // 2. 后台串行静默同步到 GitHub（与其他保存共享 commitQueue，不抢 HEAD）
    return enqueueCommit(function () {
      return GH.commitFiles({
        message: (isNew ? 'post: 新建 ' : 'post: 更新 ') + slug,
        upserts: upserts
      });
    }).then(function () {
      state.sync.pending = Math.max(0, state.sync.pending - 1);
      var isLatest = state.sync.slugSeq[slug] === seq;
      if (isLatest) {
        delete state.sync.status[slug];
        var editingSameDirty = state.current && state.current.slug === slug && state.dirty;
        if (!editingSameDirty) {
          clearDraft(slug);
          if (state.current && state.current.slug === slug) {
            setStatus('已同步云端 ' + timeText());
          }
        }
      }
      renderPostList();
      startDeployPolling();
      if (state.sync.pending === 0 && !state.postsLoading) {
        return loadPosts(false, { silent: true });
      }
    }).catch(function (err) {
      state.sync.pending = Math.max(0, state.sync.pending - 1);
      if (state.sync.slugSeq[slug] === seq) {
        state.sync.status[slug] = 'error';
        if (attachments.length) state.sync.failedAttachments[slug] = attachments;
        if (state.current && state.current.slug === slug && !state.dirty) {
          setStatus('云同步失败（已存本地）');
        }
      }
      renderPostList();
      toast('后台云同步失败，改动已保存在本地：' + friendlyError(err), 'error');
    });
  }

  function deletePost() {
    if (!state.current || state.current.mode !== 'edit' || state.deleting) return;

    var slug = state.current.slug;
    var images = (state.current.existingImages || []).slice();
    var deletes = ['content/posts/' + slug + '/index.md'].concat(images.map(function (img) { return img.path; }));

    confirmDialog({
      title: '删除文章',
      text: '将删除「' + slug + '」的 index.md' +
        (images.length ? ' 和 ' + images.length + ' 张图片' : '') +
        '。此操作会直接提交到 main，无法在后台撤销。',
      confirmText: '确认删除',
      danger: true
    }).then(function (ok) {
      if (!ok) return;

      state.deleting = true;
      if (els.deletePostBtn) {
        els.deletePostBtn.disabled = true;
        els.deletePostBtn.textContent = '删除中…';
      }

      enqueueCommit(function () {
        return GH.commitFiles({
          message: 'post: 删除 ' + slug,
          deletes: deletes
        });
      }).then(function () {
        clearDraft(slug);
        clearDraft('__new__');
        delete state.sync.status[slug];
        delete state.sync.failedAttachments[slug];
        state.current = null;
        state.dirty = false;
        emptyEditor('文章已删除。');
        toast('已删除 · ' + slug, 'success');
        startDeployPolling();
        return loadPosts(true);
      }).catch(function (err) {
        toast(friendlyError(err), 'error');
      }).then(function () {
        state.deleting = false;
        if (els.deletePostBtn) {
          els.deletePostBtn.disabled = !state.current;
          els.deletePostBtn.textContent = '删除文章';
        }
      });
    });
  }

  /* ============================================================
     相册
     ============================================================ */

  function computeNextNumber() {
    var max = 0;
    state.gallery.images.forEach(function (img) {
      var m = /^p(\d+)/i.exec(img.name);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    state.gallery.pending.forEach(function (img) {
      var m = /^p(\d+)/i.exec(img.name);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return max + 1;
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function loadGallery() {
    if (!GH) return Promise.resolve();
    if (state.gallery.loading && state.gallery.promise) return state.gallery.promise;

    state.gallery.loading = true;
    state.gallery.promise = GH.listGallery().then(function (data) {
      state.gallery.images = (data.images || []).filter(function (img) { return IMAGE_RE.test(img.name); });
      state.gallery.index = data.index || null;
      state.gallery.loaded = true;
      renderGallery();
      return data;
    }).catch(function (err) {
      if (els.galleryGrid) {
        els.galleryGrid.innerHTML = '<p class="sidebar-empty">相册载入失败：' + esc(friendlyError(err)) + '</p>';
      }
      toast(friendlyError(err), 'error');
      return null;
    }).then(function (data) {
      state.gallery.loading = false;
      state.gallery.promise = null;
      return data;
    });

    return state.gallery.promise;
  }

  function gallerySubText() {
    var parts = ['content/gallery', state.gallery.images.length + ' 张照片'];
    if (state.gallery.pending.length) {
      var total = state.gallery.pending.reduce(function (n, img) { return n + (img.size || 0); }, 0);
      parts.push(state.gallery.pending.length + ' 张待上传 · ' + formatBytes(total));
    }
    var deleted = Object.keys(state.gallery.deleted).length;
    if (deleted) parts.push(deleted + ' 张待删除');
    return parts.join(' · ');
  }

  function updateGalleryChrome() {
    if (els.gallerySub) els.gallerySub.textContent = gallerySubText();
    if (els.galleryPublishBtn) {
      var count = state.gallery.pending.length + Object.keys(state.gallery.deleted).length;
      els.galleryPublishBtn.disabled = count === 0 || state.gallery.processing;
      els.galleryPublishBtn.textContent = count ? '发布相册变更 (' + count + ')' : '发布相册变更';
    }
  }

  function renderGallery() {
    if (!els.galleryGrid) return;
    updateGalleryChrome();

    if (!state.gallery.images.length && !state.gallery.pending.length) {
      els.galleryGrid.innerHTML = '<p class="sidebar-empty">相册还是空的。点「＋ 上传照片」加入第一批。</p>';
      return;
    }

    var html = '';
    state.gallery.images.forEach(function (img) {
      var marked = !!state.gallery.deleted[img.path];
      html += '<article class="photo-card' + (marked ? ' is-deleted' : '') + '" data-path="' + esc(img.path) + '">' +
        '<div class="photo-thumb">' +
        '<span class="photo-badge' + (marked ? ' is-pending' : '') + '">' +
        (marked ? '待删除' : '已上传') + '</span>' +
        '<img alt="' + esc(img.name) + '" data-thumb-path="' + esc(img.path) +
        '" data-thumb-sha="' + esc(img.sha || '') + '">' +
        '</div><div class="photo-bar">' +
        '<span class="photo-name">' + esc(img.name) + '</span>' +
        '<button class="photo-del' + (marked ? ' is-undo' : '') + '" type="button" data-photo-delete="' +
        esc(img.path) + '">' + (marked ? '撤销' : '删除') + '</button></div></article>';
    });

    state.gallery.pending.forEach(function (img) {
      html += '<article class="photo-card" data-pending="' + esc(img.name) + '">' +
        '<div class="photo-thumb">' +
        '<span class="photo-badge is-pending">待上传</span>' +
        '<img alt="' + esc(img.name) + '" src="' + esc(img.dataUrl) + '">' +
        '</div><div class="photo-bar">' +
        '<span class="photo-name">' + esc(img.name) + '</span>' +
        '<span class="photo-size">' + esc(formatBytes(img.size)) + '</span>' +
        '<button class="photo-del" type="button" data-photo-remove="' + esc(img.name) +
        '" aria-label="取消上传">×</button></div></article>';
    });

    els.galleryGrid.innerHTML = html;
    observeGalleryThumbs();
  }

  function loadThumb(node) {
    if (!node || node.getAttribute('data-thumb-loaded')) return;
    node.setAttribute('data-thumb-loaded', '1');
    var path = node.getAttribute('data-thumb-path');
    var sha = node.getAttribute('data-thumb-sha') || null;
    if (!path) return;
    GH.getRawImageUrl(path, sha).then(function (url) {
      node.src = url;
      node.classList.add('is-loaded');
    }).catch(function () {
      node.classList.add('is-error');
    });
  }

  function observeGalleryThumbs() {
    var nodes = $$('img[data-thumb-path]', els.galleryGrid);
    if (!nodes.length) return;

    if (state.gallery.observer) {
      state.gallery.observer.disconnect();
      state.gallery.observer = null;
    }

    if (!('IntersectionObserver' in window)) {
      nodes.forEach(loadThumb);
      return;
    }

    state.gallery.observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        loadThumb(entry.target);
        state.gallery.observer.unobserve(entry.target);
      });
    }, { rootMargin: '320px' });

    nodes.forEach(function (node) { state.gallery.observer.observe(node); });
  }

  function addGalleryFiles(input) {
    if (!state.current && state.view !== 'gallery') return;
    var entries = input && input.length && input[0] && input[0].file
      ? Array.prototype.slice.call(input)
      : MD.fileListToEntries(input);
    var hasSvg = entries.some(function (entry) {
      return isSvgFile(entry.path || entry.file.name, entry.file.type);
    });
    if (hasSvg) warnSvg();

    var images = entries.filter(function (entry) {
      if (isSvgFile(entry.path || entry.file.name, entry.file.type)) return false;
      return MD.isImageFile(entry.path || entry.file.name);
    });

    if (!images.length) {
      if (!hasSvg) toast('没有找到图片文件。');
      return;
    }
    if (state.gallery.processing) {
      toast('上一批照片还在处理中，请稍候。');
      return;
    }

    state.gallery.processing = true;
    updateGalleryChrome();

    var next = computeNextNumber();
    var index = 0;

    function step() {
      if (index >= images.length) {
        state.gallery.processing = false;
        renderGallery();
        toast('已加入 ' + images.length + ' 张待上传照片');
        return;
      }

      var entry = images[index++];
      var file = entry.file;
      var isPng = /^image\/png$/i.test(file.type) || /\.png$/i.test(file.name || '');
      var name = 'p' + pad2(next++);

      if (els.gallerySub) {
        els.gallerySub.textContent = '正在剥离 EXIF ' + index + '/' + images.length + '…';
      }

      MD.stripExif(file, {
        name: name,
        mime: isPng ? 'image/png' : 'image/jpeg',
        quality: 0.92
      }).then(function (cleaned) {
        state.gallery.pending.push({
          name: cleaned.name,
          base64: cleaned.base64,
          dataUrl: cleaned.dataUrl,
          size: cleaned.size,
          mime: cleaned.mime,
          source: file.name
        });
      }).catch(function (err) {
        toast('处理失败：' + (file.name || '') + ' · ' + err.message, 'error');
      }).then(step);
    }

    step();
  }

  function publishGallery() {
    if (state.gallery.processing) return;
    var pending = state.gallery.pending.slice();
    var deleted = Object.keys(state.gallery.deleted);
    if (!pending.length && !deleted.length) {
      toast('没有需要发布的相册改动。');
      return;
    }

    var upserts = pending.map(function (img) {
      return { path: 'content/gallery/' + img.name, content: img.base64, encoding: 'base64' };
    });
    var message = 'gallery: ';
    var bits = [];
    if (upserts.length) bits.push('新增 ' + upserts.length + ' 张');
    if (deleted.length) bits.push('删除 ' + deleted.length + ' 张');
    message += bits.join('，');

    if (els.galleryPublishBtn) {
      els.galleryPublishBtn.disabled = true;
      els.galleryPublishBtn.textContent = '提交中…';
    }

    GH.commitFiles({
      message: message,
      upserts: upserts,
      deletes: deleted
    }).then(function () {
      state.gallery.pending = [];
      state.gallery.deleted = Object.create(null);
      toast('相册已提交 · ' + bits.join('，'), 'success');
      startDeployPolling();
      return loadGallery();
    }).catch(function (err) {
      toast(friendlyError(err), 'error');
    }).then(function () {
      updateGalleryChrome();
    });
  }

  function handleGalleryClick(event) {
    var button = event.target.closest ? event.target.closest('button') : null;
    if (!button) return;

    var deletePath = button.getAttribute('data-photo-delete');
    if (deletePath) {
      if (state.gallery.deleted[deletePath]) delete state.gallery.deleted[deletePath];
      else state.gallery.deleted[deletePath] = true;
      renderGallery();
      return;
    }

    var removeName = button.getAttribute('data-photo-remove');
    if (removeName) {
      state.gallery.pending = state.gallery.pending.filter(function (img) { return img.name !== removeName; });
      renderGallery();
    }
  }

  /* ============================================================
     关于页
     ============================================================ */

  function loadAbout() {
    if (!GH || state.about.loading) return state.about.promise || Promise.resolve();
    state.about.loading = true;

    state.about.promise = GH.getFile(state.about.path).then(function (text) {
      var parsed = MD.parseFrontMatter(text);
      state.about.loaded = true;
      state.about.meta = parsed.meta;
      state.about.body = parsed.body;

      if (els.aboutTitle) els.aboutTitle.value = parsed.meta.title != null ? String(parsed.meta.title) : '';
      if (els.aboutGithub) els.aboutGithub.value = parsed.meta.github != null ? String(parsed.meta.github) : '';
      if (els.aboutInput) els.aboutInput.value = parsed.body;
      state.about.dirty = false;
      renderAboutPreview();
      if (state.editors.about) state.editors.about.setSaveState('已载入');
      return parsed;
    }).catch(function (err) {
      if (err && err.status === 404) {
        state.about.loaded = true;
        state.about.meta = {};
        state.about.body = '';
        if (els.aboutTitle) els.aboutTitle.value = '';
        if (els.aboutGithub) els.aboutGithub.value = '';
        if (els.aboutInput) els.aboutInput.value = '';
        state.about.dirty = false;
        renderAboutPreview();
        if (state.editors.about) state.editors.about.setSaveState('未保存');
        toast('关于页文件还不存在，保存后会创建。');
      } else {
        toast(friendlyError(err), 'error');
      }
      return null;
    }).then(function (result) {
      state.about.loading = false;
      state.about.promise = null;
      return result;
    });

    return state.about.promise;
  }

  function renderAboutPreview() {
    if (!els.aboutPreview || !els.aboutInput) return;
    try {
      var opts = {
        resolveImage: function (src) {
          if (!src) return '';
          if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(src)) return src;
          var clean = cleanRelative(src);
          var path = 'content/about/' + clean;
          if (state.about.images[path]) return state.about.images[path];
          if (!state.about.images['_loading:' + path]) {
            state.about.images['_loading:' + path] = true;
            GH.getRawImageUrl(path, null).then(function (url) {
              state.about.images[path] = url;
              renderAboutPreview();
            }).catch(function () {});
          }
          return src;
        }
      };
      if (MD.renderBlocks) {
        patchPreviewDOM(els.aboutPreview, MD.renderBlocks(els.aboutInput.value, opts));
      } else {
        els.aboutPreview._mdBlocks = null;
        els.aboutPreview.innerHTML = MD.render(els.aboutInput.value, opts);
      }
    } catch (err) {
      els.aboutPreview._mdBlocks = null;
      els.aboutPreview.innerHTML = '<p class="sidebar-empty">预览失败：' + esc(err.message) + '</p>';
    }
  }

  function saveAbout() {
    if (state.about.loading) return Promise.resolve();
    var meta = cloneMeta(state.about.meta);
    var title = els.aboutTitle ? els.aboutTitle.value.trim() : '';
    var github = els.aboutGithub ? els.aboutGithub.value.trim() : '';

    if (title) meta.title = title;
    else delete meta.title;
    if (github) meta.github = github;
    else delete meta.github;

    var content = MD.buildFrontMatter(meta, els.aboutInput ? els.aboutInput.value : '');

    if (els.saveAboutBtn) {
      els.saveAboutBtn.disabled = true;
      els.saveAboutBtn.textContent = '提交中…';
    }
    if (state.editors.about) state.editors.about.setSaveState('提交中…');

    return enqueueCommit(function () {
      return GH.commitFiles({
        message: 'about: 更新关于页',
        upserts: [{ path: state.about.path, content: content }]
      });
    }).then(function () {
      state.about.meta = meta;
      state.about.body = els.aboutInput ? els.aboutInput.value : '';
      state.about.dirty = false;
      if (state.editors.about) state.editors.about.setSaveState('已保存 ' + timeText());
      toast('关于页已提交', 'success');
      startDeployPolling();
    }).catch(function (err) {
      if (state.editors.about) state.editors.about.setSaveState('保存失败');
      toast(friendlyError(err), 'error');
    }).then(function () {
      if (els.saveAboutBtn) {
        els.saveAboutBtn.disabled = false;
        els.saveAboutBtn.textContent = '保存';
      }
    });
  }

  /* ============================================================
     站点：近期动态 / 友链 / 站点配置
     ============================================================ */

  var NOW_HEADER = '# 首页「近期动态 / Now」短记数据（按列表顺序展示前 5 条）\n' +
    '# 每条使用一个 [[items]] 区块\n';
  var LINKS_HEADER = '# 友链数据（首页友链栏与 /links/ 页共用）\n' +
    '# 每条使用一个 [[items]] 区块\n';
  var PARAM_KEYS = ['name', 'h1', 'intro', 'author', 'signNote', 'homeGallery',
    'termFlag', 'holding', 'holdingTitle', 'holdingNote'];

  function escapeTomlString(str) {
    return '"' + String(str == null ? '' : str)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, function (ch) {
        return '\\u' + ('000' + ch.charCodeAt(0).toString(16)).slice(-4);
      }) + '"';
  }

  function stripTomlComment(raw) {
    var s = String(raw == null ? '' : raw);
    var quote = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (quote) {
        if (quote === '"' && ch === '\\') { i++; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '#') return s.slice(0, i);
    }
    return s;
  }

  function splitTomlArray(inner) {
    var items = [];
    var current = '';
    var quote = '';
    for (var i = 0; i < inner.length; i++) {
      var ch = inner.charAt(i);
      if (quote) {
        current += ch;
        if (quote === '"' && ch === '\\') {
          current += inner.charAt(++i);
          continue;
        }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
      if (ch === ',') {
        if (current.trim()) items.push(current.trim());
        current = '';
        continue;
      }
      current += ch;
    }
    if (current.trim()) items.push(current.trim());
    return items;
  }

  function parseTomlValue(raw) {
    var v = stripTomlComment(raw).trim();
    if (!v) return '';
    if (v === 'true') return true;
    if (v === 'false') return false;

    if (v.charAt(0) === "'" && v.charAt(v.length - 1) === "'") {
      return v.slice(1, -1);
    }

    if (v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') {
      var inner = v.slice(1, -1);
      var out = '';
      for (var i = 0; i < inner.length; i++) {
        var ch = inner.charAt(i);
        if (ch !== '\\') { out += ch; continue; }
        var next = inner.charAt(++i);
        if (next === 'n') out += '\n';
        else if (next === 'r') out += '\r';
        else if (next === 't') out += '\t';
        else if (next === 'b') out += '\b';
        else if (next === 'f') out += '\f';
        else if (next === '"') out += '"';
        else if (next === '\\') out += '\\';
        else if (next === 'u' || next === 'U') {
          var len = next === 'u' ? 4 : 8;
          var hex = inner.substr(i + 1, len);
          i += len;
          var code = parseInt(hex, 16);
          if (!isNaN(code) && code <= 0x10FFFF) {
            out += String.fromCodePoint ? String.fromCodePoint(code) : String.fromCharCode(code);
          }
        } else {
          out += next;
        }
      }
      return out;
    }

    if (v.charAt(0) === '[' && v.charAt(v.length - 1) === ']') {
      return splitTomlArray(v.slice(1, -1)).map(parseTomlValue);
    }

    return v;
  }

  function parseTomlItems(text) {
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var items = [];
    var current = null;

    lines.forEach(function (line) {
      var clean = stripTomlComment(line).trim();
      if (!clean) return;

      if (/^\[\[items\]\]$/.test(clean)) {
        current = Object.create(null);
        items.push(current);
        return;
      }
      if (clean.charAt(0) === '[') { current = null; return; }
      if (!current) return;

      var kv = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(clean);
      if (!kv) return;
      var key = kv[1];
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') return;
      current[key] = parseTomlValue(kv[2]);
    });

    return items;
  }

  function buildNowToml(items) {
    var list = (items || []).filter(function (item) {
      return item && (String(item.date || '').trim() || String(item.text || '').trim());
    });
    var out = NOW_HEADER;
    if (!list.length) return out + 'items = []\n';

    list.forEach(function (item) {
      out += '\n[[items]]\n';
      out += '  date = ' + escapeTomlString(String(item.date || '').trim()) + '\n';
      out += '  text = ' + escapeTomlString(String(item.text || '').trim()) + '\n';
    });
    return out;
  }

  function buildLinksToml(items) {
    var list = (items || []).filter(function (item) {
      return item && (String(item.name || '').trim() || String(item.url || '').trim() ||
        String(item.note || '').trim());
    });

    for (var i = 0; i < list.length; i++) {
      var url = String(list[i].url || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        toast('友链「' + (String(list[i].name || '').trim() || '未命名') +
          '」的网址需以 http:// 或 https:// 开头', 'error');
        return null;
      }
    }

    var out = LINKS_HEADER;
    if (!list.length) return out + 'items = []\n';

    list.forEach(function (item) {
      var name = String(item.name || '').trim();
      var link = String(item.url || '').trim();
      var note = String(item.note || '').trim();
      out += '\n[[items]]\n';
      out += '  name = ' + escapeTomlString(name) + '\n';
      out += '  url = ' + escapeTomlString(link) + '\n';
      if (note) out += '  note = ' + escapeTomlString(note) + '\n';
    });
    return out;
  }

  function parseHugoConfig(text) {
    var values = {
      title: '', name: '', h1: '', intro: '', author: '', signNote: '',
      homeGallery: [], termFlag: '', holding: false, holdingTitle: '', holdingNote: ''
    };
    var section = '';
    var lines = String(text == null ? '' : text).split(/\r?\n/);

    lines.forEach(function (line) {
      var clean = stripTomlComment(line).trim();
      if (!clean) return;

      var table = /^\[\[([^\]]+)\]\]$/.exec(clean);
      if (table) { section = table[1].trim(); return; }
      var head = /^\[([^\]]+)\]$/.exec(clean);
      if (head) { section = head[1].trim(); return; }

      var kv = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(clean);
      if (!kv) return;
      var key = kv[1];

      if (section === '' && key === 'title') {
        values.title = String(parseTomlValue(kv[2]));
        return;
      }
      if (section !== 'params') return;
      if (PARAM_KEYS.indexOf(key) === -1) return;

      var parsed = parseTomlValue(kv[2]);
      if (key === 'homeGallery') {
        values.homeGallery = Array.isArray(parsed) ? parsed.map(function (v) { return String(v); }) : [];
      } else if (key === 'holding') {
        values.holding = parsed === true;
      } else {
        values[key] = parsed == null ? '' : String(parsed);
      }
    });

    return values;
  }

  function tomlStringArray(list) {
    return '[' + (list || []).map(function (item) {
      return escapeTomlString(String(item));
    }).join(', ') + ']';
  }

  function replaceTomlLineValue(line, literal) {
    var m = /^(\s*[A-Za-z0-9_-]+\s*=\s*)([\s\S]*)$/.exec(line);
    if (!m) return null;

    var rest = m[2];
    var quote = '';
    var cut = -1;
    for (var i = 0; i < rest.length; i++) {
      var ch = rest.charAt(i);
      if (quote) {
        if (quote === '"' && ch === '\\') { i++; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '#') { cut = i; break; }
    }

    if (cut === -1) return m[1] + literal;
    var value = rest.slice(0, cut);
    var trimmed = value.replace(/\s+$/, '');
    return m[1] + literal + value.slice(trimmed.length) + rest.slice(cut);
  }

  function hasArrayClose(raw) {
    var s = stripTomlComment(raw);
    var quote = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (quote) {
        if (quote === '"' && ch === '\\') { i++; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === ']') return true;
    }
    return false;
  }

  function patchHugoConfig(rawText, values) {
    var source = String(rawText == null ? '' : rawText);
    var eol = /\r\n/.test(source) ? '\r\n' : '\n';
    var trailingNewline = /\r?\n$/.test(source);
    var lines = source.split(/\r?\n/);
    if (trailingNewline) lines.pop();

    var v = values || {};
    var titleValue = String(v.title != null ? v.title : '');
    var section = '';
    var paramsStart = -1;
    var paramsEnd = -1;
    var i;

    // 先定位 [params] 区块，便于在区块末尾补入缺失键。
    for (i = 0; i < lines.length; i++) {
      var clean = stripTomlComment(lines[i]).trim();
      var table = /^\[\[([^\]]+)\]\]$/.exec(clean);
      var head = /^\[([^\]]+)\]$/.exec(clean);
      if (!table && !head) continue;

      if (section === 'params' && paramsEnd === -1) paramsEnd = i;
      section = (table ? table[1] : head[1]).trim();
      if (section === 'params' && paramsStart === -1) paramsStart = i + 1;
    }
    if (section === 'params' && paramsEnd === -1) paramsEnd = lines.length;

    var found = Object.create(null);
    found.title = false;
    section = '';

    for (i = 0; i < lines.length; i++) {
      var lineClean = stripTomlComment(lines[i]).trim();
      var lineTable = /^\[\[([^\]]+)\]\]$/.exec(lineClean);
      var lineHead = /^\[([^\]]+)\]$/.exec(lineClean);
      if (lineTable || lineHead) {
        section = (lineTable ? lineTable[1] : lineHead[1]).trim();
        continue;
      }

      var kv = /^\s*([A-Za-z0-9_-]+)\s*=/.exec(lines[i]);
      if (!kv) continue;
      var key = kv[1];

      if (section === '' && key === 'title') {
        var titleLine = replaceTomlLineValue(lines[i], escapeTomlString(titleValue));
        if (titleLine != null) {
          lines[i] = titleLine;
          found.title = true;
        }
        continue;
      }

      if (section !== 'params' || PARAM_KEYS.indexOf(key) === -1) continue;

      var literal;
      if (key === 'homeGallery') {
        literal = tomlStringArray(Array.isArray(v.homeGallery) ? v.homeGallery : []);
      } else if (key === 'holding') {
        literal = v.holding ? 'true' : 'false';
      } else {
        literal = escapeTomlString(String(v[key] != null ? v[key] : ''));
      }

      // 多行数组：吞并到闭合 ] 的行，整段替换成单行，避免残留元素行导致 TOML 语法错误。
      if (key === 'homeGallery' && !hasArrayClose(lines[i])) {
        var arrayEnd = -1;
        for (var scan = i + 1; scan < lines.length; scan++) {
          var scanClean = stripTomlComment(lines[scan]).trim();
          if (hasArrayClose(lines[scan])) { arrayEnd = scan; break; }
          if (/^\[/.test(scanClean)) break;   // 遇到下一个表头就放弃吞并
        }
        var openLine = replaceTomlLineValue(lines[i], literal);
        var singleLine = openLine != null ? openLine : '  ' + key + ' = ' + literal;
        if (arrayEnd !== -1) {
          var removed = arrayEnd - i;
          lines.splice(i, removed + 1, singleLine);
          // 行数变少后同步修正 [params] 区块结束位置，避免后续插入越界。
          if (paramsEnd > arrayEnd) paramsEnd -= removed;
        } else {
          lines[i] = singleLine;
        }
        found[key] = true;
        continue;
      }

      var replaced = replaceTomlLineValue(lines[i], literal);
      if (replaced != null) {
        lines[i] = replaced;
        found[key] = true;
      }
    }

    var additions = [];
    PARAM_KEYS.forEach(function (key) {
      if (found[key]) return;
      var literal;
      if (key === 'homeGallery') {
        literal = tomlStringArray(Array.isArray(v.homeGallery) ? v.homeGallery : []);
      } else if (key === 'holding') {
        literal = v.holding ? 'true' : 'false';
      } else {
        literal = escapeTomlString(String(v[key] != null ? v[key] : ''));
      }
      additions.push('  ' + key + ' = ' + literal);
    });

    if (paramsStart !== -1) {
      if (additions.length) {
        var insertAt = paramsEnd;
        while (insertAt > paramsStart && !lines[insertAt - 1].trim()) insertAt--;
        lines.splice.apply(lines, [insertAt, 0].concat(additions));
      }
    } else {
      if (lines.length && lines[lines.length - 1].trim()) lines.push('');
      lines.push('[params]');
      additions.forEach(function (line) { lines.push(line); });
    }

    if (!found.title) lines.unshift('title = ' + escapeTomlString(titleValue));

    var out = lines.join(eol);
    if (trailingNewline || !out) out += eol;
    return out;
  }

  function setSiteStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'site-status' + (kind ? ' is-' + kind : '');
  }

  function markSiteDirty(kind) {
    if (kind === 'now') {
      state.site.dirtyNow = true;
      setSiteStatus(els.nowStatus, '有未保存的改动');
    } else if (kind === 'links') {
      state.site.dirtyLinks = true;
      setSiteStatus(els.linksStatus, '有未保存的改动');
    } else {
      state.site.dirtyConfig = true;
      setSiteStatus(els.cfgStatus, '有未保存的改动');
    }
  }

  function fillConfigForm(cfg) {
    cfg = cfg || {};
    if (els.cfgTitle) els.cfgTitle.value = cfg.name || cfg.title || '';
    if (els.cfgH1) els.cfgH1.value = cfg.h1 || '';
    if (els.cfgIntro) els.cfgIntro.value = cfg.intro || '';
    if (els.cfgAuthor) els.cfgAuthor.value = cfg.author || '';
    if (els.cfgSign) els.cfgSign.value = cfg.signNote || '';
    if (els.cfgFlag) els.cfgFlag.value = cfg.termFlag || '';
    if (els.cfgGallery) els.cfgGallery.value = (cfg.homeGallery || []).join(', ');
    if (els.cfgHolding) els.cfgHolding.checked = !!cfg.holding;
    if (els.cfgHoldingTitle) els.cfgHoldingTitle.value = cfg.holdingTitle || '';
    if (els.cfgHoldingNote) els.cfgHoldingNote.value = cfg.holdingNote || '';
  }

  function makeSiteInput(value, placeholder, label) {
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'site-input';
    input.value = value == null ? '' : String(value);
    input.placeholder = placeholder || '';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', label || '');
    return input;
  }

  function makeSiteTextarea(value, placeholder, label) {
    var area = document.createElement('textarea');
    area.className = 'site-textarea';
    area.value = value == null ? '' : String(value);
    area.placeholder = placeholder || '';
    area.rows = 2;
    area.setAttribute('aria-label', label || '');
    return area;
  }

  function makeSiteActions(kind, index, length) {
    var wrap = document.createElement('div');
    wrap.className = 'site-item-actions';
    var actions = [
      { action: 'up', text: '↑', label: '上移' },
      { action: 'down', text: '↓', label: '下移' },
      { action: 'delete', text: '×', label: '删除' }
    ];
    actions.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'site-item-btn' + (item.action === 'delete' ? ' is-danger' : '');
      btn.textContent = item.text;
      btn.title = item.label;
      btn.setAttribute('aria-label', item.label);
      btn.setAttribute('data-site-action', item.action);
      btn.setAttribute('data-site-index', String(index));
      btn.setAttribute('data-site-kind', kind);
      if (item.action === 'up' && index === 0) btn.disabled = true;
      if (item.action === 'down' && index === length - 1) btn.disabled = true;
      wrap.appendChild(btn);
    });
    return wrap;
  }

  function renderNowList() {
    if (!els.nowList) return;
    els.nowList.textContent = '';

    if (!state.site.now.length) {
      var empty = document.createElement('p');
      empty.className = 'sidebar-empty';
      empty.textContent = '还没有动态。点「＋ 新增动态」写下第一条。';
      els.nowList.appendChild(empty);
      return;
    }

    state.site.now.forEach(function (item, index) {
      var row = document.createElement('div');
      row.className = 'site-item-row';

      var dateWrap = document.createElement('div');
      dateWrap.className = 'now-date-wrap';

      var date = makeSiteInput(item.date, 'YYYY.MM.DD', '动态日期');
      date.addEventListener('input', function () { item.date = date.value; markSiteDirty('now'); });
      date.addEventListener('blur', function () {
        var norm = normalizeNowDate(date.value);
        if (norm !== date.value) {
          date.value = norm;
          item.date = norm;
          markSiteDirty('now');
        }
      });

      var pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'now-date-btn';
      pickBtn.textContent = '日历';
      pickBtn.title = '选择动态日期';
      pickBtn.setAttribute('aria-label', '选择动态日期');
      pickBtn.setAttribute('aria-haspopup', 'dialog');
      pickBtn.setAttribute('aria-expanded', 'false');
      pickBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        openDatePicker(pickBtn, {
          mode: 'date-dot',
          value: date.value,
          onChange: function (val) {
            date.value = val;
            item.date = val;
            markSiteDirty('now');
          }
        });
      });

      dateWrap.appendChild(date);
      dateWrap.appendChild(pickBtn);

      var text = makeSiteTextarea(item.text, '写一条简短的近期动态', '动态内容');
      text.addEventListener('input', function () { item.text = text.value; markSiteDirty('now'); });

      row.appendChild(dateWrap);
      row.appendChild(text);
      row.appendChild(makeSiteActions('now', index, state.site.now.length));
      els.nowList.appendChild(row);
    });
  }

  function renderLinksList() {
    if (!els.linksList) return;
    els.linksList.textContent = '';

    if (!state.site.links.length) {
      var empty = document.createElement('p');
      empty.className = 'sidebar-empty';
      empty.textContent = '还没有友链。点「＋ 新增友链」添加第一个。';
      els.linksList.appendChild(empty);
      return;
    }

    state.site.links.forEach(function (item, index) {
      var row = document.createElement('div');
      row.className = 'site-item-row is-links';

      var name = makeSiteInput(item.name, '站点名', '友链名称');
      name.addEventListener('input', function () { item.name = name.value; markSiteDirty('links'); });

      var url = makeSiteInput(item.url, 'https://example.com', '友链网址');
      url.addEventListener('input', function () { item.url = url.value; markSiteDirty('links'); });

      var note = makeSiteInput(item.note, '一句话说明（可选）', '友链说明');
      note.addEventListener('input', function () { item.note = note.value; markSiteDirty('links'); });

      row.appendChild(name);
      row.appendChild(url);
      row.appendChild(note);
      row.appendChild(makeSiteActions('links', index, state.site.links.length));
      els.linksList.appendChild(row);
    });
  }

  function handleSiteListClick(kind, event) {
    var btn = event.target.closest ? event.target.closest('[data-site-action]') : null;
    if (!btn) return;
    var action = btn.getAttribute('data-site-action');
    var index = parseInt(btn.getAttribute('data-site-index'), 10);
    var list = kind === 'now' ? state.site.now : state.site.links;
    if (!list || isNaN(index) || index < 0 || index >= list.length) return;

    if (action === 'up' && index > 0) {
      var prev = list[index - 1];
      list[index - 1] = list[index];
      list[index] = prev;
    } else if (action === 'down' && index < list.length - 1) {
      var next = list[index + 1];
      list[index + 1] = list[index];
      list[index] = next;
    } else if (action === 'delete') {
      list.splice(index, 1);
    } else {
      return;
    }

    if (kind === 'now') renderNowList();
    else renderLinksList();
    markSiteDirty(kind);
  }

  function addNowItem() {
    var d = nowE8Parts();
    state.site.now.unshift({
      date: d.year + '.' + pad2(d.month) + '.' + pad2(d.day),
      text: ''
    });
    renderNowList();
    markSiteDirty('now');
    var first = els.nowList ? els.nowList.querySelector('.site-textarea') : null;
    if (first) first.focus();
  }

  function addLinkItem() {
    state.site.links.unshift({ name: '', url: '', note: '' });
    renderLinksList();
    markSiteDirty('links');
    var first = els.linksList ? els.linksList.querySelector('.site-input') : null;
    if (first) first.focus();
  }

  function readOptionalFile(path) {
    return GH.getFile(path).catch(function (err) {
      if (err && err.status === 404) return '';
      throw err;
    });
  }

  function loadSiteData() {
    if (!GH) return Promise.resolve();
    if (state.site.loading && state.site.promise) return state.site.promise;

    state.site.loading = true;
    setSiteStatus(els.nowStatus, '正在载入…');
    setSiteStatus(els.linksStatus, '正在载入…');
    setSiteStatus(els.cfgStatus, '正在载入…');

    state.site.promise = Promise.all([
      readOptionalFile('data/now.toml'),
      readOptionalFile('data/links.toml'),
      GH.getFile('hugo.toml')
    ]).then(function (results) {
      state.site.now = parseTomlItems(results[0] || '');
      state.site.links = parseTomlItems(results[1] || '');
      state.site.hugoRaw = results[2] || '';
      fillConfigForm(parseHugoConfig(state.site.hugoRaw));
      state.site.loaded = true;
      state.site.dirtyNow = false;
      state.site.dirtyLinks = false;
      state.site.dirtyConfig = false;

      renderNowList();
      renderLinksList();
      setSiteStatus(els.nowStatus, state.site.now.length ?
        '已载入 ' + state.site.now.length + ' 条动态' : '暂无动态');
      setSiteStatus(els.linksStatus, state.site.links.length ?
        '已载入 ' + state.site.links.length + ' 条友链' : '暂无友链');
      setSiteStatus(els.cfgStatus, '已载入 hugo.toml');
      return true;
    }).catch(function (err) {
      state.site.loaded = false;
      var message = friendlyError(err);
      setSiteStatus(els.nowStatus, message, 'error');
      setSiteStatus(els.linksStatus, message, 'error');
      setSiteStatus(els.cfgStatus, message, 'error');
      toast(message, 'error');
      return false;
    }).then(function (result) {
      state.site.loading = false;
      state.site.promise = null;
      return result;
    });

    return state.site.promise;
  }

  /* 站点提交串行化：连点多个保存时排队执行，避免并发争抢 head.commitSha */
  function enqueueCommit(task) {
    var run = state.site.commitQueue.then(function () { return task(); });
    state.site.commitQueue = run.then(function () {}, function () {});
    return run;
  }

  function saveNow() {
    if (!GH || state.site.savingNow) return Promise.resolve();
    if (!state.site.loaded) {
      toast('站点数据尚未载入完成。', 'error');
      return Promise.resolve();
    }

    state.site.savingNow = true;
    var content = buildNowToml(state.site.now);
    if (els.saveNowBtn) {
      els.saveNowBtn.disabled = true;
      els.saveNowBtn.textContent = '提交中…';
    }
    setSiteStatus(els.nowStatus, '正在提交…');

    return enqueueCommit(function () {
      return GH.commitFiles({
        message: 'now: 更新近期动态',
        upserts: [{ path: 'data/now.toml', content: content }]
      });
    }).then(function () {
      state.site.now = parseTomlItems(content);
      renderNowList();
      state.site.dirtyNow = false;
      setSiteStatus(els.nowStatus, '已保存 ' + timeText(), 'success');
      toast('近期动态已提交', 'success');
      startDeployPolling();
    }).catch(function (err) {
      setSiteStatus(els.nowStatus, friendlyError(err), 'error');
      toast(friendlyError(err), 'error');
    }).then(function () {
      state.site.savingNow = false;
      if (els.saveNowBtn) {
        els.saveNowBtn.disabled = false;
        els.saveNowBtn.textContent = '保存动态';
      }
    });
  }

  function saveLinks() {
    if (!GH || state.site.savingLinks) return Promise.resolve();
    if (!state.site.loaded) {
      toast('站点数据尚未载入完成。', 'error');
      return Promise.resolve();
    }

    var content = buildLinksToml(state.site.links);
    if (content == null) {
      setSiteStatus(els.linksStatus, '友链网址不合法，未提交', 'error');
      return Promise.resolve();
    }

    state.site.savingLinks = true;
    if (els.saveLinksBtn) {
      els.saveLinksBtn.disabled = true;
      els.saveLinksBtn.textContent = '提交中…';
    }
    setSiteStatus(els.linksStatus, '正在提交…');

    return enqueueCommit(function () {
      return GH.commitFiles({
        message: 'links: 更新友链',
        upserts: [{ path: 'data/links.toml', content: content }]
      });
    }).then(function () {
      state.site.links = parseTomlItems(content);
      renderLinksList();
      state.site.dirtyLinks = false;
      setSiteStatus(els.linksStatus, '已保存 ' + timeText(), 'success');
      toast('友链已提交', 'success');
      startDeployPolling();
    }).catch(function (err) {
      setSiteStatus(els.linksStatus, friendlyError(err), 'error');
      toast(friendlyError(err), 'error');
    }).then(function () {
      state.site.savingLinks = false;
      if (els.saveLinksBtn) {
        els.saveLinksBtn.disabled = false;
        els.saveLinksBtn.textContent = '保存友链';
      }
    });
  }

  function saveConfig() {
    if (!GH || state.site.savingConfig) return Promise.resolve();
    if (!state.site.hugoRaw) {
      toast('hugo.toml 尚未载入完成。', 'error');
      return Promise.resolve();
    }

    var name = els.cfgTitle ? els.cfgTitle.value.trim() : '';
    var values = {
      title: name,
      name: name,
      h1: els.cfgH1 ? els.cfgH1.value.trim() : '',
      intro: els.cfgIntro ? els.cfgIntro.value.trim() : '',
      author: els.cfgAuthor ? els.cfgAuthor.value.trim() : '',
      signNote: els.cfgSign ? els.cfgSign.value.trim() : '',
      termFlag: els.cfgFlag ? els.cfgFlag.value.trim() : '',
      homeGallery: (els.cfgGallery ? els.cfgGallery.value : '').split(/[,，]/).map(function (s) {
        return s.trim();
      }).filter(Boolean),
      holding: !!(els.cfgHolding && els.cfgHolding.checked),
      holdingTitle: els.cfgHoldingTitle ? els.cfgHoldingTitle.value.trim() : '',
      holdingNote: els.cfgHoldingNote ? els.cfgHoldingNote.value.trim() : ''
    };

    var content = patchHugoConfig(state.site.hugoRaw, values);
    state.site.savingConfig = true;
    if (els.saveConfigBtn) {
      els.saveConfigBtn.disabled = true;
      els.saveConfigBtn.textContent = '提交中…';
    }
    setSiteStatus(els.cfgStatus, '正在提交…');

    return enqueueCommit(function () {
      return GH.commitFiles({
        message: 'config: 更新站点配置',
        upserts: [{ path: 'hugo.toml', content: content }]
      });
    }).then(function () {
      state.site.hugoRaw = content;
      state.site.dirtyConfig = false;
      setSiteStatus(els.cfgStatus, '已保存 ' + timeText(), 'success');
      toast('站点配置已提交', 'success');
      startDeployPolling();
    }).catch(function (err) {
      setSiteStatus(els.cfgStatus, friendlyError(err), 'error');
      toast(friendlyError(err), 'error');
    }).then(function () {
      state.site.savingConfig = false;
      if (els.saveConfigBtn) {
        els.saveConfigBtn.disabled = false;
        els.saveConfigBtn.textContent = '保存配置';
      }
    });
  }

  function bindSite() {
    on(els.addNowBtn, 'click', addNowItem);
    on(els.addLinkBtn, 'click', addLinkItem);
    on(els.saveNowBtn, 'click', saveNow);
    on(els.saveLinksBtn, 'click', saveLinks);
    on(els.saveConfigBtn, 'click', saveConfig);
    on(els.nowList, 'click', function (event) { handleSiteListClick('now', event); });
    on(els.linksList, 'click', function (event) { handleSiteListClick('links', event); });

    [els.cfgTitle, els.cfgH1, els.cfgIntro, els.cfgAuthor, els.cfgSign,
      els.cfgFlag, els.cfgGallery, els.cfgHoldingTitle, els.cfgHoldingNote].forEach(function (field) {
      on(field, 'input', function () { markSiteDirty('config'); });
    });
    on(els.cfgHolding, 'change', function () { markSiteDirty('config'); });
  }

  /* ============================================================
     部署状态
     ============================================================ */

  function safeDeployUrl(raw) {
    if (!raw) return '#';
    try {
      var url = new URL(String(raw), window.location.href);
      if (url.protocol !== 'https:') return '#';
      var host = url.hostname.toLowerCase();
      if (host === 'github.com' || /\.github\.com$/.test(host) || host === 'dash.cloudflare.com') {
        return url.href;
      }
    } catch (e) {}
    return '#';
  }

  function renderDeploy(status) {
    if (!els.deployPill) return;
    var label = '部署状态';
    var cls = 'deploy-pill';

    if (!status) {
      label = '部署状态不可用';
      cls += ' is-unknown';
    } else if (status.state === 'queued') {
      label = '部署排队中'; cls += ' is-queued';
    } else if (status.state === 'in_progress') {
      label = '正在部署'; cls += ' is-running';
    } else if (status.state === 'success') {
      label = '已上线'; cls += ' is-success';
    } else if (status.state === 'failure') {
      label = '部署失败'; cls += ' is-failure';
    } else {
      label = '暂无部署检查'; cls += ' is-unknown';
    }

    els.deployPill.className = cls;
    els.deployPill.hidden = false;
    var text = $('.deploy-text', els.deployPill);
    if (text) text.textContent = label;
    els.deployPill.title = label + (status && status.checkedAt ? ' · ' + new Date(status.checkedAt).toLocaleTimeString() : '');
    els.deployPill.href = safeDeployUrl(status && status.detailsUrl);
  }

  function refreshDeploy() {
    if (!GH || !els.deployPill || els.appView.hidden) return Promise.resolve(null);
    if (state.deploy.busy && state.deploy.promise) return state.deploy.promise;

    state.deploy.busy = true;
    state.deploy.promise = GH.checkDeployStatus().then(function (status) {
      state.deploy.last = status;
      renderDeploy(status);
      return status;
    }).catch(function () {
      state.deploy.last = null;
      renderDeploy(null);
      return null;
    }).then(function (status) {
      state.deploy.busy = false;
      state.deploy.promise = null;
      return status;
    });

    return state.deploy.promise;
  }

  function stopDeployPolling() {
    if (state.deploy.timer) {
      window.clearInterval(state.deploy.timer);
      state.deploy.timer = null;
    }
  }

  function startDeployPolling() {
    stopDeployPolling();
    state.deploy.startedAt = Date.now();
    refreshDeploy();

    state.deploy.timer = window.setInterval(function () {
      if (Date.now() - state.deploy.startedAt > 5 * 60 * 1000) {
        stopDeployPolling();
        return;
      }
      refreshDeploy().then(function (status) {
        if (status && (status.state === 'success' || status.state === 'failure')) {
          stopDeployPolling();
        }
      });
    }, 15000);
  }

  /* ============================================================
     Markdown 编辑器增强（文章正文 + 关于页共用）
     ============================================================ */

  var CODE_LANGS = [
    'plain', 'python', 'bash', 'sh', 'c', 'cpp', 'asm', 'php', 'sql',
    'javascript', 'typescript', 'go', 'rust', 'java', 'http',
    'html', 'css', 'json', 'yaml', 'toml', 'xml', 'dockerfile', 'diff', 'markdown'
  ];
  var CODE_LANG_KEY = 'lycat_admin_code_lang';
  var openToolbarMenu = null;

  function closeToolbarMenu() {
    if (!openToolbarMenu) return;
    var cur = openToolbarMenu;
    openToolbarMenu = null;
    if (cur.panel) cur.panel.hidden = true;
    if (cur.btn) cur.btn.setAttribute('aria-expanded', 'false');
    if (cur.wrap) cur.wrap.classList.remove('is-open');
  }

  function scrollTextareaToOffset(ta, offset) {
    if (!ta) return;
    var before = ta.value.slice(0, Math.max(0, offset));
    var lineIdx = before.split('\n').length - 1;
    var cs = window.getComputedStyle ? window.getComputedStyle(ta) : null;
    var lh = cs ? parseFloat(cs.lineHeight) : 26;
    if (!lh || isNaN(lh)) lh = 26;
    var targetTop = Math.max(0, lineIdx * lh - ta.clientHeight * 0.35);
    ta.scrollTop = targetTop;
  }

  function selectedLineBounds(value, start, end) {
    var from = start > 0 ? value.lastIndexOf('\n', start - 1) + 1 : 0;
    var probe = end;
    // 选区正好停在下一行行首时，不要把下一行算进来
    if (end > start && value.charAt(end - 1) === '\n') probe = end - 1;
    var to = value.indexOf('\n', probe);
    if (to === -1) to = value.length;
    if (to < from) to = from;
    return { from: from, to: to };
  }

  function remapSelection(start, end, from, to, oldLines, newLines, outLength) {
    function locate(rel) {
      var idx = 0;
      var acc = 0;
      while (idx < oldLines.length - 1 && acc + oldLines[idx].length + 1 <= rel) {
        acc += oldLines[idx].length + 1;
        idx++;
      }
      var col = rel - acc;
      var newAcc = 0;
      for (var i = 0; i < idx; i++) newAcc += newLines[i].length + 1;
      var delta = newLines[idx].length - oldLines[idx].length;
      return from + newAcc + Math.max(0, Math.min(col + delta, newLines[idx].length));
    }
    var s = locate(Math.max(0, start - from));
    var e = end >= to ? from + outLength : locate(Math.max(0, end - from));
    if (e < s) e = s;
    return { start: s, end: e };
  }

  function transformSelectedLines(ta, transform) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var bounds = selectedLineBounds(value, start, end);
    var block = value.slice(bounds.from, bounds.to);
    var oldLines = block.split('\n');
    var newLines = transform(oldLines);
    var out = newLines.join('\n');
    if (out === block) return;
    var mapped = remapSelection(start, end, bounds.from, bounds.to, oldLines, newLines, out.length);
    replaceRange(ta, bounds.from, bounds.to, out, mapped.start, mapped.end);
  }

  // 优先 execCommand('insertText'/'delete')：浏览器会把它并进原生撤销栈（Ctrl+Z）。
  function replaceRange(ta, start, end, text, selectStart, selectEnd) {
    if (!ta || ta.disabled) return;
    ta.focus();
    ta.setSelectionRange(start, end);
    var ok = false;
    try {
      if (text === '' && end > start) ok = document.execCommand('delete', false);
      else ok = document.execCommand('insertText', false, text);
    } catch (err) {
      ok = false;
    }
    if (!ok) {
      if (typeof ta.setRangeText === 'function') {
        ta.setRangeText(text, start, end, 'end');
      } else {
        var value = ta.value;
        ta.value = value.slice(0, start) + text + value.slice(end);
        var pos = start + text.length;
        ta.setSelectionRange(pos, pos);
      }
      if (typeof Event === 'function') ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (selectStart != null) {
      var max = ta.value.length;
      ta.setSelectionRange(Math.min(selectStart, max), Math.min(selectEnd == null ? selectStart : selectEnd, max));
      if (typeof Event === 'function') ta.dispatchEvent(new Event('select', { bubbles: true }));
    }
    ta.focus();
  }

  function wrapSelection(ta, open, close, placeholder, unwrap) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;

    if (end > start) {
      var inner = value.slice(start, end);
      if (unwrap && inner.length >= open.length + close.length &&
          inner.slice(0, open.length) === open && inner.slice(inner.length - close.length) === close) {
        var bare = inner.slice(open.length, inner.length - close.length);
        replaceRange(ta, start, end, bare, start, start + bare.length);
      } else if (unwrap && start >= open.length &&
          value.slice(start - open.length, start) === open &&
          value.slice(end, end + close.length) === close) {
        replaceRange(ta, start - open.length, end + close.length, inner, start - open.length, end - open.length);
      } else {
        replaceRange(ta, start, end, open + inner + close, start + open.length, end + open.length);
      }
      return;
    }

    if (unwrap && start >= open.length &&
        value.slice(start - open.length, start) === open &&
        value.slice(end, end + close.length) === close) {
      replaceRange(ta, start - open.length, end + close.length, '', start - open.length, start - open.length);
      return;
    }

    var ph = placeholder || '';
    replaceRange(ta, start, end, open + ph + close, start + open.length, start + open.length + ph.length);
  }

  var BLOCK_PREFIX_STRIP_RE = /^(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)/;

  function splitLineIndent(line) {
    var m = /^([ \t]*)([\s\S]*)$/.exec(line);
    return { indent: m ? m[1] : '', body: m ? m[2] : line };
  }

  function applyHeading(ta, level) {
    if (!level) {
      transformSelectedLines(ta, function (lines) {
        return lines.map(function (line) {
          var p = splitLineIndent(line);
          return p.indent + p.body.replace(/^#{1,6}[ \t]+/, '');
        });
      });
      return;
    }
    var hashes = '';
    for (var i = 0; i < level; i++) hashes += '#';
    var prefix = hashes + ' ';
    var exactRe = new RegExp('^' + hashes + '[ \\t]+');
    transformSelectedLines(ta, function (lines) {
      var nonEmpty = lines.filter(function (line) { return line.trim(); });
      var targetLines = nonEmpty.length > 0 ? nonEmpty : lines;
      var all = targetLines.length > 0 && targetLines.every(function (line) {
        return exactRe.test(splitLineIndent(line).body);
      });
      return lines.map(function (line) {
        if (nonEmpty.length > 0 && !line.trim()) return line;
        var body = splitLineIndent(line).body;
        if (all) return body.replace(exactRe, '');
        return prefix + body.replace(BLOCK_PREFIX_STRIP_RE, '');
      });
    });
  }

  function applyLinePrefix(ta, prefix, testRe) {
    transformSelectedLines(ta, function (lines) {
      var nonEmpty = lines.filter(function (line) { return line.trim(); });
      var targetLines = nonEmpty.length > 0 ? nonEmpty : lines;
      var all = targetLines.length > 0 && targetLines.every(function (line) {
        return testRe.test(splitLineIndent(line).body);
      });
      return lines.map(function (line) {
        if (nonEmpty.length > 0 && !line.trim()) return line;
        var p = splitLineIndent(line);
        if (all) return p.indent + p.body.replace(testRe, '');
        return p.indent + prefix + p.body.replace(BLOCK_PREFIX_STRIP_RE, '');
      });
    });
  }

  function applyOrderedList(ta) {
    var testRe = /^\d+[.)][ \t]+/;
    // 如果当前行紧接在同缩进的有序列表项下方，自动接续编号（如 1. xxx 下方直接给 2. ）
    var startNum = 1;
    var val = ta.value;
    var bounds = selectedLineBounds(val, ta.selectionStart, ta.selectionEnd);
    if (bounds.from > 0) {
      var prevEnd = bounds.from - 1;
      var prevStart = prevEnd > 0 ? val.lastIndexOf('\n', prevEnd - 1) + 1 : 0;
      var prevLine = val.slice(prevStart, prevEnd);
      var curLine = val.slice(bounds.from, bounds.to);
      var prevP = splitLineIndent(prevLine);
      var curP = splitLineIndent(curLine);
      var pm = /^(\d+)[.)][ \t]+/.exec(prevP.body);
      if (pm && prevP.indent === curP.indent && !testRe.test(curP.body)) {
        startNum = parseInt(pm[1], 10) + 1;
      }
    }
    transformSelectedLines(ta, function (lines) {
      var nonEmpty = lines.filter(function (line) { return line.trim(); });
      var targetLines = nonEmpty.length > 0 ? nonEmpty : lines;
      var all = targetLines.length > 0 && targetLines.every(function (line) {
        return testRe.test(splitLineIndent(line).body);
      });
      var num = startNum;
      return lines.map(function (line) {
        if (nonEmpty.length > 0 && !line.trim()) return line;
        var p = splitLineIndent(line);
        if (all) return p.indent + p.body.replace(testRe, '');
        return p.indent + (num++) + '. ' + p.body.replace(BLOCK_PREFIX_STRIP_RE, '');
      });
    });
  }

  function applyTaskList(ta) {
    var uncheckedRe = /^[-*+][ \t]+\[ \][ \t]+/;
    var checkedRe = /^[-*+][ \t]+\[[xX]\][ \t]+/;
    transformSelectedLines(ta, function (lines) {
      var nonEmpty = lines.filter(function (line) { return line.trim(); });
      var targetLines = nonEmpty.length > 0 ? nonEmpty : lines;
      var allUnchecked = targetLines.length > 0 && targetLines.every(function (line) {
        return uncheckedRe.test(splitLineIndent(line).body);
      });
      var allChecked = targetLines.length > 0 && targetLines.every(function (line) {
        return checkedRe.test(splitLineIndent(line).body);
      });
      return lines.map(function (line) {
        if (nonEmpty.length > 0 && !line.trim()) return line;
        var p = splitLineIndent(line);
        if (allUnchecked) return p.indent + p.body.replace(uncheckedRe, '- [x] ');
        if (allChecked) return p.indent + p.body.replace(checkedRe, '');
        return p.indent + '- [ ] ' + p.body.replace(BLOCK_PREFIX_STRIP_RE, '');
      });
    });
  }

  function insertHardBreak(ta) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var before = value.slice(0, start);
    var prefix = / {2}$/.test(before) ? '' : (/ $/.test(before) ? ' ' : '  ');
    var text = prefix + '\n';
    replaceRange(ta, start, end, text, start + text.length, start + text.length);
  }

  function insertParagraphBreak(ta) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var before = value.slice(0, start);
    var text = /\n\n$/.test(before) ? '' : (/\n$/.test(before) ? '\n' : '\n\n');
    if (!text) text = '\n\n';
    replaceRange(ta, start, end, text, start + text.length, start + text.length);
  }

  function clearFormatting(ta) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    if (end > start) {
      var raw = value.slice(start, end);
      var cleaned = raw
        .replace(/^\s*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)/gm, '')
        .replace(/\*\*\*([^\n*]+?)\*\*\*/g, '$1')
        .replace(/___([^\n_]+?)___/g, '$1')
        .replace(/\*\*([^\n*]+?)\*\*/g, '$1')
        .replace(/__([^\n_]+?)__/g, '$1')
        .replace(/~~([^\n~]+?)~~/g, '$1')
        .replace(/`([^`\n]+?)`/g, '$1')
        .replace(/(^|[^*])\*([^\n*]+?)\*(?!\*)/g, '$1$2')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      if (cleaned !== raw) {
        replaceRange(ta, start, end, cleaned, start, start + cleaned.length);
      }
      return;
    }
    // 光标处于空的行内包裹符正中时（如 **|**），直接清掉空包裹
    var wraps = ['***', '___', '**', '__', '~~', '*', '`'];
    for (var w = 0; w < wraps.length; w++) {
      var mk = wraps[w];
      if (start >= mk.length &&
          value.slice(start - mk.length, start) === mk &&
          value.slice(end, end + mk.length) === mk) {
        replaceRange(ta, start - mk.length, end + mk.length, '', start - mk.length, start - mk.length);
        return;
      }
    }
    transformSelectedLines(ta, function (lines) {
      return lines.map(function (line) {
        var p = splitLineIndent(line);
        return p.indent + p.body.replace(BLOCK_PREFIX_STRIP_RE, '');
      });
    });
  }

  function insertCallout(ta, kind) {
    var tag = String(kind || 'NOTE').toUpperCase();
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var selected = value.slice(start, end);
    var lead = start > 0 && value.charAt(start - 1) !== '\n' ? '\n\n' : (start > 1 && value.charAt(start - 2) !== '\n' ? '\n' : '');
    var body = selected
      ? selected.split('\n').map(function (line) { return '> ' + line; }).join('\n')
      : '> 在这里写说明内容';
    var head = '> [!' + tag + ']\n';
    var text = lead + head + body + '\n';
    var selStart = start + lead.length + head.length + 2;
    var selEnd = selected ? start + lead.length + head.length + body.length : selStart + 8;
    replaceRange(ta, start, end, text, selStart, selEnd);
  }

  function insertCodeBlock(ta, lang) {
    lang = lang || 'plain';
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var selected = value.slice(start, end);
    var fence = '```';
    var info = lang === 'plain' ? '' : lang;
    var lead = start > 0 && value.charAt(start - 1) !== '\n' ? '\n' : '';
    var body = selected
      ? selected + (selected.charAt(selected.length - 1) !== '\n' ? '\n' : '')
      : '\n';
    var text = lead + fence + info + '\n' + body + fence + '\n';
    var innerStart = start + lead.length + fence.length + info.length + 1;
    replaceRange(ta, start, end, text, innerStart, innerStart + selected.length);
  }

  function insertTable(ta, cols, rows, align) {
    cols = Math.max(2, Math.min(8, Number(cols) || 3));
    rows = Math.max(1, Math.min(8, Number(rows) || 2));
    var sepCell = align === 'center' ? ':---:' : (align === 'right' ? '---:' : (align === 'left' ? ':---' : '---'));
    var headers = [];
    var seps = [];
    var empties = [];
    for (var c = 1; c <= cols; c++) {
      headers.push('列 ' + c);
      seps.push(sepCell);
      empties.push(' ');
    }
    var lines = [
      '| ' + headers.join(' | ') + ' |',
      '| ' + seps.join(' | ') + ' |'
    ];
    for (var r = 0; r < rows; r++) {
      lines.push('| ' + empties.join(' | ') + ' |');
    }
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var lead = start > 0 && value.charAt(start - 1) !== '\n' ? '\n\n' : '';
    var text = lead + lines.join('\n') + '\n';
    replaceRange(ta, start, end, text, start + lead.length + 2, start + lead.length + 5);
  }

  function insertHr(ta) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var lead = start > 0 && value.charAt(start - 1) !== '\n' ? '\n\n' : '';
    var text = lead + '---\n\n';
    replaceRange(ta, start, end, text, start + text.length, start + text.length);
  }

  function insertFootnote(ta) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var n = 1;
    var re = /\[\^(\d+)\]/g;
    var m;
    while ((m = re.exec(value))) n = Math.max(n, parseInt(m[1], 10) + 1);
    var ref = '[^' + n + ']';
    var afterRef = value.slice(0, start) + ref + value.slice(end);
    var hasTailDef = /\n\[\^\d+\]:[^\n]*\n?$/.test(afterRef);
    var tailSep = hasTailDef ? (/\n$/.test(afterRef) ? '' : '\n') : (/\n\n$/.test(afterRef) ? '' : (/\n$/.test(afterRef) ? '\n' : '\n\n'));
    var def = tailSep + '[^' + n + ']: 脚注内容\n';
    var nextVal = afterRef + def;
    var defStart = afterRef.length + tailSep.length + ('[^' + n + ']: ').length;
    replaceRange(ta, 0, value.length, nextVal, defStart, defStart + 4);
    scrollTextareaToOffset(ta, defStart);
  }

  function insertLink(ta, customLabel, customHref, customTitle) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var selected = value.slice(start, end);
    if (customHref !== undefined) {
      var label = (customLabel || selected || '链接文字').trim() || '链接文字';
      var href = String(customHref || '').trim() || 'https://';
      var title = String(customTitle || '').trim().replace(/"/g, '\\"');
      var out = '[' + label + '](' + href + (title ? ' "' + title + '"' : '') + ')';
      replaceRange(ta, start, end, out, start + out.length, start + out.length);
      return;
    }
    if (selected) {
      var text = '[' + selected + '](https://)';
      replaceRange(ta, start, end, text, start + selected.length + 3, start + selected.length + 11);
    } else {
      var empty = '[链接文字](https://)';
      replaceRange(ta, start, end, empty, start + 1, start + 5);
    }
  }

  function extractHeadings(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var list = [];
    var inFence = false;
    var fenceChar = '';
    var fenceLen = 0;
    var offset = 0;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var fm = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (fm) {
        if (!inFence) {
          inFence = true;
          fenceChar = fm[1].charAt(0);
          fenceLen = fm[1].length;
        } else if (fm[1].charAt(0) === fenceChar && fm[1].length >= fenceLen && /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(line)) {
          inFence = false;
        }
      } else if (!inFence) {
        var hm = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(line);
        if (hm) {
          list.push({
            level: hm[1].length,
            text: hm[2].replace(/[ \t]+#+[ \t]*$/, '').trim() || ('标题 ' + (list.length + 1)),
            line: i + 1,
            offset: offset,
            length: line.length
          });
        }
      }
      offset += line.length + 1;
    }
    return list;
  }

  function runFormatCommand(ta, cmd, toolbar) {
    if (!ta) return;
    if (/^h[0-6]$/.test(cmd)) return applyHeading(ta, Number(cmd.charAt(1)));
    if (cmd === 'bold') return wrapSelection(ta, '**', '**', '', true);
    if (cmd === 'italic') return wrapSelection(ta, '*', '*', '', true);
    if (cmd === 'bolditalic') return wrapSelection(ta, '***', '***', '', true);
    if (cmd === 'strike') return wrapSelection(ta, '~~', '~~', '', true);
    if (cmd === 'code') return wrapSelection(ta, '`', '`', '', true);
    if (cmd === 'br') return insertHardBreak(ta);
    if (cmd === 'para') return insertParagraphBreak(ta);
    if (cmd === 'clear') return clearFormatting(ta);
    if (cmd === 'link') return insertLink(ta);
    if (cmd === 'quote') return applyLinePrefix(ta, '> ', /^>[ \t]?/);
    if (cmd === 'ul') return applyLinePrefix(ta, '- ', /^[-*+][ \t]+(?!\[[ xX]\])/);
    if (cmd === 'ol') return applyOrderedList(ta);
    if (cmd === 'task') return applyTaskList(ta);
    if (cmd === 'indent') return handleTab(ta, false);
    if (cmd === 'outdent') return handleTab(ta, true);
    if (cmd === 'table') return insertTable(ta, 3, 2, '');
    if (cmd === 'hr') return insertHr(ta);
    if (cmd === 'footnote') return insertFootnote(ta);
    if (cmd === 'undo') {
      ta.focus();
      try { document.execCommand('undo'); } catch (err) {}
      return;
    }
    if (cmd === 'redo') {
      ta.focus();
      try { document.execCommand('redo'); } catch (err) {}
      return;
    }
    if (cmd === 'codeblock') {
      var select = toolbar ? toolbar.querySelector('.code-lang') : null;
      return insertCodeBlock(ta, select ? select.value : 'plain');
    }
  }

  function createToolbarPopover(label, title, extraClass) {
    var wrap = document.createElement('div');
    wrap.className = 'tool-menu' + (extraClass ? ' ' + extraClass : '');

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool-btn tool-menu-trigger';
    btn.textContent = label;
    btn.setAttribute('title', title);
    btn.setAttribute('aria-label', title);
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');

    var panel = document.createElement('div');
    panel.className = 'tool-popover';
    panel.hidden = true;

    wrap.appendChild(btn);
    wrap.appendChild(panel);
    return { wrap: wrap, btn: btn, panel: panel };
  }

  function positionToolbarPopover(menu) {
    if (!menu || !menu.panel || !menu.btn) return;
    var r = menu.btn.getBoundingClientRect();
    var p = menu.panel;
    p.style.left = '0px';
    p.style.top = '0px';
    var pw = p.offsetWidth || 180;
    var ph = p.offsetHeight || 200;
    var left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
    var top = r.bottom + 4;
    if (top + ph > window.innerHeight - 8 && r.top - ph - 4 > 8) {
      top = r.top - ph - 4;
    }
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(top) + 'px';
  }

  function toggleToolbarPopover(menu, onOpen) {
    closeDatePicker();
    if (openToolbarMenu && openToolbarMenu.wrap === menu.wrap) {
      closeToolbarMenu();
      return;
    }
    closeToolbarMenu();
    if (typeof onOpen === 'function') onOpen(menu.panel);
    menu.panel.hidden = false;
    menu.btn.setAttribute('aria-expanded', 'true');
    menu.wrap.classList.add('is-open');
    openToolbarMenu = menu;
    positionToolbarPopover(menu);
  }

  function buildFindReplaceBar(anchor, ta) {
    if (!anchor || !anchor.parentNode) return null;
    var bar = document.createElement('div');
    bar.className = 'find-bar';
    bar.hidden = true;
    bar.setAttribute('role', 'search');
    bar.setAttribute('aria-label', '查找与替换');

    var findInput = document.createElement('input');
    findInput.type = 'search';
    findInput.className = 'find-input';
    findInput.placeholder = '查找…';
    findInput.setAttribute('aria-label', '查找内容');

    var replaceInput = document.createElement('input');
    replaceInput.type = 'text';
    replaceInput.className = 'find-input';
    replaceInput.placeholder = '替换为…';
    replaceInput.setAttribute('aria-label', '替换为');

    var caseBtn = document.createElement('button');
    caseBtn.type = 'button';
    caseBtn.className = 'tool-btn find-case';
    caseBtn.textContent = 'Aa';
    caseBtn.title = '区分大小写';
    caseBtn.setAttribute('aria-pressed', 'false');

    var countEl = document.createElement('span');
    countEl.className = 'find-count';
    countEl.textContent = '0/0';

    function makeBtn(text, title) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tool-btn';
      b.textContent = text;
      b.title = title;
      b.setAttribute('aria-label', title);
      return b;
    }

    var prevBtn = makeBtn('↑', '上一个（Shift+Enter）');
    var nextBtn = makeBtn('↓', '下一个（Enter）');
    var repBtn = makeBtn('替换', '替换当前命中');
    var repAllBtn = makeBtn('全部', '全部替换');
    var closeBtn = makeBtn('×', '关闭查找（Esc）');

    bar.appendChild(findInput);
    bar.appendChild(caseBtn);
    bar.appendChild(countEl);
    bar.appendChild(prevBtn);
    bar.appendChild(nextBtn);
    bar.appendChild(replaceInput);
    bar.appendChild(repBtn);
    bar.appendChild(repAllBtn);
    bar.appendChild(closeBtn);

    anchor.parentNode.insertBefore(bar, anchor.nextSibling);

    var matchCase = false;
    var matches = [];
    var currentIdx = -1;

    function computeMatches() {
      matches = [];
      var q = findInput.value;
      if (!q) {
        currentIdx = -1;
        countEl.textContent = '0/0';
        return;
      }
      var hay = matchCase ? ta.value : ta.value.toLowerCase();
      var needle = matchCase ? q : q.toLowerCase();
      var pos = 0;
      while (pos <= hay.length - needle.length) {
        var found = hay.indexOf(needle, pos);
        if (found === -1) break;
        matches.push({ start: found, end: found + q.length });
        pos = found + Math.max(1, needle.length);
      }
      if (!matches.length) {
        currentIdx = -1;
        countEl.textContent = '0/0';
      } else {
        if (currentIdx >= matches.length) currentIdx = 0;
        countEl.textContent = (currentIdx >= 0 ? currentIdx + 1 : 0) + '/' + matches.length;
      }
    }

    function jumpTo(idx, focusEditor) {
      computeMatches();
      if (!matches.length) return;
      currentIdx = ((idx % matches.length) + matches.length) % matches.length;
      var hit = matches[currentIdx];
      countEl.textContent = (currentIdx + 1) + '/' + matches.length;
      ta.setSelectionRange(hit.start, hit.end);
      scrollTextareaToOffset(ta, hit.start);
      if (focusEditor) ta.focus();
    }

    function nextMatch(dir) {
      computeMatches();
      if (!matches.length) return;
      if (currentIdx === -1) {
        var cursor = ta.selectionStart || 0;
        var pick = 0;
        for (var i = 0; i < matches.length; i++) {
          if (matches[i].start >= cursor) { pick = i; break; }
        }
        jumpTo(pick, false);
        return;
      }
      jumpTo(currentIdx + dir, false);
    }

    function replaceCurrent() {
      computeMatches();
      if (!matches.length) return;
      var q = findInput.value;
      var sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      var isMatched = matchCase ? sel === q : sel.toLowerCase() === q.toLowerCase();
      if (!isMatched) {
        nextMatch(1);
        return;
      }
      var rep = replaceInput.value;
      var s = ta.selectionStart;
      replaceRange(ta, s, ta.selectionEnd, rep, s, s + rep.length);
      computeMatches();
      if (matches.length) {
        var nextIdx = 0;
        for (var i = 0; i < matches.length; i++) {
          if (matches[i].start >= s + rep.length) { nextIdx = i; break; }
        }
        jumpTo(nextIdx, false);
      }
      findInput.focus();
    }

    function replaceAll() {
      var q = findInput.value;
      if (!q) return;
      computeMatches();
      if (!matches.length) return;
      var rep = replaceInput.value;
      var out = '';
      var last = 0;
      for (var i = 0; i < matches.length; i++) {
        out += ta.value.slice(last, matches[i].start) + rep;
        last = matches[i].end;
      }
      out += ta.value.slice(last);
      var n = matches.length;
      replaceRange(ta, 0, ta.value.length, out, 0, 0);
      computeMatches();
      toast('已替换 ' + n + ' 处。');
      findInput.focus();
    }

    function openBar(focusReplace) {
      bar.hidden = false;
      var sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (sel && sel.indexOf('\n') === -1 && sel.length <= 80) {
        findInput.value = sel;
      }
      computeMatches();
      if (focusReplace && findInput.value) {
        replaceInput.focus();
        replaceInput.select();
      } else {
        findInput.focus();
        findInput.select();
      }
    }

    function closeBar() {
      if (bar.hidden) return false;
      bar.hidden = true;
      ta.focus();
      return true;
    }

    on(findInput, 'input', function () { currentIdx = -1; computeMatches(); if (matches.length) nextMatch(1); });
    on(findInput, 'keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); nextMatch(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); closeBar(); }
    });
    on(replaceInput, 'keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); replaceCurrent(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeBar(); }
    });
    on(caseBtn, 'click', function () {
      matchCase = !matchCase;
      caseBtn.setAttribute('aria-pressed', matchCase ? 'true' : 'false');
      caseBtn.classList.toggle('is-active', matchCase);
      currentIdx = -1;
      computeMatches();
    });
    on(prevBtn, 'click', function () { nextMatch(-1); });
    on(nextBtn, 'click', function () { nextMatch(1); });
    on(repBtn, 'click', replaceCurrent);
    on(repAllBtn, 'click', replaceAll);
    on(closeBtn, 'click', closeBar);
    on(ta, 'input', function () { if (!bar.hidden) computeMatches(); });

    return { open: openBar, close: closeBar, isOpen: function () { return !bar.hidden; } };
  }

  function buildFormatToolbar(container, ta, findBar) {
    if (!container || container.getAttribute('data-ready') === '1') return { syncState: function () {} };
    container.setAttribute('data-ready', '1');

    function makeGroup() {
      var g = document.createElement('div');
      g.className = 'format-group';
      container.appendChild(g);
      return g;
    }

    function makeToolBtn(item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-btn' + (item.cls ? ' ' + item.cls : '');
      btn.textContent = item.text;
      btn.setAttribute('title', item.title);
      btn.setAttribute('aria-label', item.title);
      if (item.cmd) btn.setAttribute('data-cmd', item.cmd);
      return btn;
    }

    /* 1. 标题下拉（正文 + H1 ~ H6） */
    var gHeading = makeGroup();
    var headingMenu = createToolbarPopover('正文 ▾', '标题级别（Ctrl+0~6）', 'menu-heading');
    var headingItems = [
      { level: 0, tag: 'P', label: '正文', key: 'Ctrl+0' },
      { level: 1, tag: 'H1', label: '一级标题', key: 'Ctrl+1' },
      { level: 2, tag: 'H2', label: '二级标题', key: 'Ctrl+2' },
      { level: 3, tag: 'H3', label: '三级标题', key: 'Ctrl+3' },
      { level: 4, tag: 'H4', label: '四级标题', key: 'Ctrl+4' },
      { level: 5, tag: 'H5', label: '五级标题', key: 'Ctrl+5' },
      { level: 6, tag: 'H6', label: '六级标题', key: 'Ctrl+6' }
    ];
    headingItems.forEach(function (item) {
      var opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'pop-item pop-h' + item.level;
      opt.setAttribute('data-h-level', String(item.level));
      var main = document.createElement('span');
      main.className = 'pop-item-main';
      main.textContent = (item.level ? item.tag + ' ' : '') + item.label;
      var kbd = document.createElement('span');
      kbd.className = 'pop-item-kbd';
      kbd.textContent = item.key;
      opt.appendChild(main);
      opt.appendChild(kbd);
      on(opt, 'click', function () {
        closeToolbarMenu();
        applyHeading(ta, item.level);
      });
      headingMenu.panel.appendChild(opt);
    });
    on(headingMenu.btn, 'click', function (e) {
      e.stopPropagation();
      toggleToolbarPopover(headingMenu);
    });
    gHeading.appendChild(headingMenu.wrap);

    /* 2. 行内格式 & 换行 */
    var gInline = makeGroup();
    [
      { text: 'B', title: '加粗（Ctrl+B）', cmd: 'bold', cls: 'is-bold' },
      { text: 'I', title: '斜体（Ctrl+I）', cmd: 'italic', cls: 'is-italic' },
      { text: 'BI', title: '粗斜体', cmd: 'bolditalic', cls: 'is-bold is-italic' },
      { text: 'S', title: '删除线（Ctrl+Shift+X）', cmd: 'strike', cls: 'is-strike' },
      { text: 'code', title: '行内代码（Ctrl+E）', cmd: 'code' },
      { text: '换行', title: '硬换行 <br>（Shift+Enter）', cmd: 'br' },
      { text: '分段', title: '插入空行分段', cmd: 'para' },
      { text: '清除', title: '清除格式', cmd: 'clear' }
    ].forEach(function (item) { gInline.appendChild(makeToolBtn(item)); });

    /* 3. 块级 & 列表 */
    var gBlock = makeGroup();
    gBlock.appendChild(makeToolBtn({ text: '引用', title: '引用（Ctrl+Shift+Q）', cmd: 'quote' }));

    var calloutMenu = createToolbarPopover('提示 ▾', '插入提示框（Callout）', 'menu-callout');
    [
      { kind: 'NOTE', label: 'NOTE · 备注' },
      { kind: 'TIP', label: 'TIP · 提示' },
      { kind: 'IMPORTANT', label: 'IMPORTANT · 重要' },
      { kind: 'WARNING', label: 'WARNING · 注意' },
      { kind: 'CAUTION', label: 'CAUTION · 警告' }
    ].forEach(function (c) {
      var opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'pop-item pop-alert-' + c.kind.toLowerCase();
      opt.textContent = c.label;
      on(opt, 'click', function () {
        closeToolbarMenu();
        insertCallout(ta, c.kind);
      });
      calloutMenu.panel.appendChild(opt);
    });
    on(calloutMenu.btn, 'click', function (e) {
      e.stopPropagation();
      toggleToolbarPopover(calloutMenu);
    });
    gBlock.appendChild(calloutMenu.wrap);

    [
      { text: '列表', title: '无序列表（Ctrl+Shift+8）', cmd: 'ul' },
      { text: '1.', title: '有序列表（Ctrl+Shift+7）', cmd: 'ol' },
      { text: '任务', title: '任务清单（Ctrl+Shift+9，再点切完成）', cmd: 'task' },
      { text: '⇤', title: '减少缩进（Shift+Tab）', cmd: 'outdent' },
      { text: '⇥', title: '增加缩进（Tab）', cmd: 'indent' }
    ].forEach(function (item) { gBlock.appendChild(makeToolBtn(item)); });

    /* 4. 代码块 + 链接 + 表格矩阵 + 分割线 + 脚注 */
    var gInsert = makeGroup();
    gInsert.appendChild(makeToolBtn({ text: '代码块', title: '插入代码块（Ctrl+Shift+C）', cmd: 'codeblock' }));
    var select = document.createElement('select');
    select.className = 'code-lang';
    select.setAttribute('aria-label', '代码块语言');
    select.setAttribute('title', '代码块语言');
    var savedLang = '';
    try { savedLang = localStorage.getItem(CODE_LANG_KEY) || ''; } catch (e) {}
    CODE_LANGS.forEach(function (lang) {
      var opt = document.createElement('option');
      opt.value = lang;
      opt.textContent = lang;
      if (savedLang && savedLang === lang) opt.selected = true;
      select.appendChild(opt);
    });
    on(select, 'change', function () {
      try { localStorage.setItem(CODE_LANG_KEY, select.value); } catch (e) {}
    });
    gInsert.appendChild(select);

    /* 链接弹出表单 */
    var linkMenu = createToolbarPopover('链接', '插入链接（Ctrl+K）', 'menu-link');
    var linkForm = document.createElement('form');
    linkForm.className = 'pop-form';
    var linkTextInput = document.createElement('input');
    linkTextInput.type = 'text';
    linkTextInput.placeholder = '链接文字';
    linkTextInput.setAttribute('aria-label', '链接文字');
    var linkUrlInput = document.createElement('input');
    linkUrlInput.type = 'text';
    linkUrlInput.placeholder = 'https://… 或 /posts/…';
    linkUrlInput.setAttribute('aria-label', '链接地址');
    var linkTitleInput = document.createElement('input');
    linkTitleInput.type = 'text';
    linkTitleInput.placeholder = '悬停提示（可选）';
    linkTitleInput.setAttribute('aria-label', '悬停提示');
    var linkSubmit = document.createElement('button');
    linkSubmit.type = 'submit';
    linkSubmit.className = 'btn btn-primary btn-small';
    linkSubmit.textContent = '插入链接';
    linkForm.appendChild(linkTextInput);
    linkForm.appendChild(linkUrlInput);
    linkForm.appendChild(linkTitleInput);
    linkForm.appendChild(linkSubmit);
    on(linkForm, 'submit', function (e) {
      e.preventDefault();
      closeToolbarMenu();
      insertLink(ta, linkTextInput.value, linkUrlInput.value, linkTitleInput.value);
    });
    linkMenu.panel.appendChild(linkForm);
    on(linkMenu.btn, 'click', function (e) {
      e.stopPropagation();
      toggleToolbarPopover(linkMenu, function () {
        var sel = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
        var looksUrl = /^(?:https?:\/\/|mailto:|\/|#)/i.test(sel);
        linkTextInput.value = looksUrl ? '' : sel;
        linkUrlInput.value = looksUrl ? sel : 'https://';
        linkTitleInput.value = '';
        window.setTimeout(function () {
          var target = looksUrl ? linkTextInput : linkUrlInput;
          target.focus();
          target.select();
        }, 10);
      });
    });
    gInsert.appendChild(linkMenu.wrap);

    /* 表格行列选择器（6×6 网格 + 对齐方式） */
    var tableMenu = createToolbarPopover('表格 ▾', '插入自定义表格', 'menu-table');
    var tableAlign = '';
    var tableLabel = document.createElement('div');
    tableLabel.className = 'table-pick-label';
    tableLabel.textContent = '3 列 × 2 行';
    var tableGrid = document.createElement('div');
    tableGrid.className = 'table-pick-grid';
    var cells = [];
    for (var r = 1; r <= 6; r++) {
      for (var c = 1; c <= 6; c++) {
        (function (rr, cc) {
          var cell = document.createElement('button');
          cell.type = 'button';
          cell.className = 'table-pick-cell';
          cell.setAttribute('aria-label', cc + ' 列 × ' + rr + ' 行');
          cell.setAttribute('data-r', String(rr));
          cell.setAttribute('data-c', String(cc));
          on(cell, 'mouseenter', function () { highlightGrid(rr, cc); });
          on(cell, 'focus', function () { highlightGrid(rr, cc); });
          on(cell, 'click', function () {
            closeToolbarMenu();
            insertTable(ta, cc, rr, tableAlign);
          });
          cells.push(cell);
          tableGrid.appendChild(cell);
        })(r, c);
      }
    }
    function highlightGrid(rr, cc) {
      tableLabel.textContent = cc + ' 列 × ' + rr + ' 行';
      cells.forEach(function (el) {
        var er = Number(el.getAttribute('data-r'));
        var ec = Number(el.getAttribute('data-c'));
        el.classList.toggle('is-on', er <= rr && ec <= cc);
      });
    }
    highlightGrid(2, 3);
    var alignRow = document.createElement('div');
    alignRow.className = 'table-align-row';
    [
      { val: '', text: '默认' },
      { val: 'left', text: '左' },
      { val: 'center', text: '中' },
      { val: 'right', text: '右' }
    ].forEach(function (a, idx) {
      var ab = document.createElement('button');
      ab.type = 'button';
      ab.className = 'tool-btn' + (idx === 0 ? ' is-active' : '');
      ab.textContent = a.text;
      on(ab, 'click', function () {
        tableAlign = a.val;
        $$('button', alignRow).forEach(function (b) { b.classList.toggle('is-active', b === ab); });
      });
      alignRow.appendChild(ab);
    });
    tableMenu.panel.appendChild(tableLabel);
    tableMenu.panel.appendChild(tableGrid);
    tableMenu.panel.appendChild(alignRow);
    on(tableMenu.btn, 'click', function (e) {
      e.stopPropagation();
      toggleToolbarPopover(tableMenu, function () { highlightGrid(2, 3); });
    });
    gInsert.appendChild(tableMenu.wrap);

    gInsert.appendChild(makeToolBtn({ text: '分割线', title: '插入分割线 ---', cmd: 'hr' }));
    gInsert.appendChild(makeToolBtn({ text: '脚注', title: '插入脚注并自动补文末定义', cmd: 'footnote' }));

    /* 5. 效率：大纲 + 查找替换 + 撤销/重做 */
    var gUtil = makeGroup();
    var outlineMenu = createToolbarPopover('大纲 ▾', '标题大纲快速跳转', 'menu-outline');
    on(outlineMenu.btn, 'click', function (e) {
      e.stopPropagation();
      toggleToolbarPopover(outlineMenu, function (panel) {
        panel.textContent = '';
        var list = extractHeadings(ta.value);
        if (!list.length) {
          var empty = document.createElement('p');
          empty.className = 'pop-empty';
          empty.textContent = '暂无标题（使用 # 创建）';
          panel.appendChild(empty);
          return;
        }
        list.forEach(function (h) {
          var item = document.createElement('button');
          item.type = 'button';
          item.className = 'pop-item pop-outline-l' + h.level;
          var label = document.createElement('span');
          label.className = 'pop-item-main';
          label.textContent = h.text;
          var tag = document.createElement('span');
          tag.className = 'pop-item-kbd';
          tag.textContent = 'H' + h.level;
          item.appendChild(label);
          item.appendChild(tag);
          on(item, 'click', function () {
            closeToolbarMenu();
            ta.focus();
            ta.setSelectionRange(h.offset, h.offset + h.length);
            scrollTextareaToOffset(ta, h.offset);
          });
          panel.appendChild(item);
        });
      });
    });
    gUtil.appendChild(outlineMenu.wrap);

    if (findBar) {
      var findBtn = makeToolBtn({ text: '查找', title: '查找与替换（Ctrl+F / Ctrl+H）' });
      on(findBtn, 'click', function () {
        closeToolbarMenu();
        if (findBar.isOpen()) findBar.close();
        else findBar.open(false);
      });
      gUtil.appendChild(findBtn);
    }

    gUtil.appendChild(makeToolBtn({ text: '↶', title: '撤销（Ctrl+Z）', cmd: 'undo' }));
    gUtil.appendChild(makeToolBtn({ text: '↷', title: '重做（Ctrl+Y）', cmd: 'redo' }));

    container.addEventListener('mousedown', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-cmd]') : null;
      if (btn) event.preventDefault();
    });

    container.addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-cmd]') : null;
      if (!btn) return;
      event.preventDefault();
      closeToolbarMenu();
      runFormatCommand(ta, btn.getAttribute('data-cmd'), container);
    });

    /* 光标联动：实时同步当前标题级别与块级激活态（缓存选项列表 + 差量更新，零冗余 DOM 查询） */
    var cmdButtons = {};
    $$('[data-cmd]', container).forEach(function (b) { cmdButtons[b.getAttribute('data-cmd')] = b; });
    var headingOpts = $$('[data-h-level]', headingMenu.panel);
    var lastHLevel = -1;

    function syncState() {
      var value = ta.value || '';
      var pos = ta.selectionStart == null ? 0 : ta.selectionStart;
      var lineStart = pos > 0 ? value.lastIndexOf('\n', pos - 1) + 1 : 0;
      var lineEnd = value.indexOf('\n', pos);
      if (lineEnd === -1) lineEnd = value.length;
      var line = splitLineIndent(value.slice(lineStart, lineEnd)).body;

      var hm = /^(#{1,6})[ \t]+/.exec(line);
      var hLevel = hm ? hm[1].length : 0;
      if (hLevel !== lastHLevel) {
        lastHLevel = hLevel;
        headingMenu.btn.textContent = (hLevel ? ('H' + hLevel) : '正文') + ' ▾';
        headingMenu.btn.classList.toggle('is-active', hLevel > 0);
        for (var hi = 0; hi < headingOpts.length; hi++) {
          headingOpts[hi].classList.toggle('is-active', Number(headingOpts[hi].getAttribute('data-h-level')) === hLevel);
        }
      }

      if (cmdButtons.quote) cmdButtons.quote.classList.toggle('is-active', /^>[ \t]?/.test(line));
      if (cmdButtons.ul) cmdButtons.ul.classList.toggle('is-active', /^[-*+][ \t]+(?!\[[ xX]\])/.test(line));
      if (cmdButtons.ol) cmdButtons.ol.classList.toggle('is-active', /^\d+[.)][ \t]+/.test(line));
      if (cmdButtons.task) cmdButtons.task.classList.toggle('is-active', /^[-*+][ \t]+\[[ xX]\][ \t]+/.test(line));

      var selEnd = ta.selectionEnd == null ? pos : ta.selectionEnd;
      function hasWrap(mark) {
        return pos >= mark.length &&
          value.slice(pos - mark.length, pos) === mark &&
          value.slice(selEnd, selEnd + mark.length) === mark;
      }
      var isBI = hasWrap('***');
      var isB = !isBI && hasWrap('**');
      var isI = !isBI && !isB && hasWrap('*');
      if (cmdButtons.bolditalic) cmdButtons.bolditalic.classList.toggle('is-active', isBI);
      if (cmdButtons.bold) cmdButtons.bold.classList.toggle('is-active', isB);
      if (cmdButtons.italic) cmdButtons.italic.classList.toggle('is-active', isI);
      if (cmdButtons.strike) cmdButtons.strike.classList.toggle('is-active', hasWrap('~~'));
      if (cmdButtons.code) cmdButtons.code.classList.toggle('is-active', hasWrap('`'));
    }

    return { syncState: syncState };
  }

  function handleTab(ta, shift) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var multi = value.slice(start, end).indexOf('\n') !== -1;

    if (!multi) {
      if (shift) {
        var from = value.lastIndexOf('\n', start - 1) + 1;
        var lead = /^ {1,2}/.exec(value.slice(from));
        if (lead) {
          var n = lead[0].length;
          var s = Math.max(from, start - n);
          var e = Math.max(from, end - n);
          replaceRange(ta, from, from + n, '', s, e);
        }
        return;
      }
      replaceRange(ta, start, end, '  ', start + 2, start + 2);
      return;
    }

    var bounds = selectedLineBounds(value, start, end);
    var block = value.slice(bounds.from, bounds.to);
    var oldLines = block.split('\n');
    var newLines = oldLines.map(function (line) {
      return shift ? line.replace(/^ {1,2}/, '') : '  ' + line;
    });
    var out = newLines.join('\n');
    if (out === block) return;
    var mapped = remapSelection(start, end, bounds.from, bounds.to, oldLines, newLines, out.length);
    replaceRange(ta, bounds.from, bounds.to, out, mapped.start, mapped.end);
  }

  function continueMarkdownLine(ta) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    if (start !== end) return false;

    var lineStart = value.lastIndexOf('\n', start - 1) + 1;
    var line = value.slice(lineStart, start);
    var lineEnd = value.indexOf('\n', start);
    if (lineEnd === -1) lineEnd = value.length;
    var fullLine = value.slice(lineStart, lineEnd);

    // 引用：仅有 > 前缀时退出，否则续行
    var quoteEmpty = /^(\s*)(?:>\s?)+$/.exec(fullLine);
    if (quoteEmpty) {
      replaceRange(ta, lineStart, lineEnd, '', lineStart, lineStart);
      return true;
    }
    var quote = /^(\s*)((?:>\s?)+)/.exec(line);
    if (quote) {
      var qPrefix = quote[1] + quote[2];
      replaceRange(ta, start, end, '\n' + qPrefix, start + 1 + qPrefix.length, start + 1 + qPrefix.length);
      return true;
    }

    // 列表 / 任务清单：行首前缀（支持缩进）
    var list = /^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/.exec(line);
    if (!list) return false;

    var prefix = list[0];
    var rest = fullLine.slice(prefix.length);
    if (!rest.trim()) {
      replaceRange(ta, lineStart, lineEnd, '', lineStart, lineStart);
      return true;
    }

    var indent = list[1];
    var marker = list[2];
    var task = list[3];
    var next;
    if (task) next = indent + '- [ ] ';
    else if (/^\d/.test(marker)) next = indent + (parseInt(marker, 10) + 1) + marker.slice(-1) + ' ';
    else next = indent + marker + ' ';
    replaceRange(ta, start, end, '\n' + next, start + 1 + next.length, start + 1 + next.length);
    return true;
  }

  function enhanceMarkdownEditor(ta, options) {
    options = options || {};
    var statEls = {};
    var statusBar = options.statusBar;

    if (statusBar) {
      $$('[data-stat]', statusBar).forEach(function (el) {
        statEls[el.getAttribute('data-stat')] = el;
      });
    }

    function setSaveState(text) {
      if (statEls.save) statEls.save.textContent = text || '';
    }

    function countNonSpace(str) {
      var n = 0;
      for (var i = 0, len = str.length; i < len; i++) {
        var c = str.charCodeAt(i);
        // 跳过空格/制表/换行/回车/全角空格/NBSP
        if (c > 32 && c !== 160 && c !== 12288) n++;
      }
      return n;
    }

    function cursorLineCol(str, pos) {
      var line = 1;
      var lastNl = -1;
      var idx = 0;
      while ((idx = str.indexOf('\n', idx)) !== -1 && idx < pos) {
        line++;
        lastNl = idx;
        idx++;
      }
      return { line: line, col: pos - lastNl };
    }

    var lastCharsLen = -1;
    var lastCursorKey = '';
    var cursorRaf = 0;
    var statsTimer = null;
    var isComposing = false;

    function updateCursorOnly() {
      var value = ta.value;
      var pos = ta.selectionStart == null ? 0 : ta.selectionStart;
      var end = ta.selectionEnd == null ? pos : ta.selectionEnd;
      var key = pos + ':' + end + ':' + value.length;
      if (key === lastCursorKey) return;
      lastCursorKey = key;
      if (statEls.cursor) {
        var lc = cursorLineCol(value, pos);
        statEls.cursor.textContent = '行 ' + lc.line + ':' + lc.col;
      }
      toolbarApi.syncState();
    }

    function updateWordCountNow() {
      var value = ta.value;
      var chars = countNonSpace(value);
      if (chars === lastCharsLen) return;
      lastCharsLen = chars;
      if (statEls.chars) statEls.chars.textContent = chars + ' 字';
      if (statEls.read) statEls.read.textContent = '约 ' + Math.max(1, Math.ceil(chars / 400)) + ' 分钟';
    }

    function scheduleCursorSync() {
      if (cursorRaf) return;
      cursorRaf = window.requestAnimationFrame(function () {
        cursorRaf = 0;
        updateCursorOnly();
      });
    }

    function scheduleStatsSync() {
      window.clearTimeout(statsTimer);
      var len = ta.value ? ta.value.length : 0;
      var wait = len > 80000 ? 650 : (len > 15000 ? 420 : (len > 4000 ? 220 : 120));
      statsTimer = window.setTimeout(updateWordCountNow, wait);
    }

    var findBar = buildFindReplaceBar(options.toolbar ? options.toolbar.parentNode : null, ta);
    var toolbarApi = buildFormatToolbar(options.toolbar, ta, findBar);

    function syncAll() {
      lastCursorKey = '';
      lastCharsLen = -1;
      updateCursorOnly();
      updateWordCountNow();
    }

    on(ta, 'compositionstart', function () { isComposing = true; });
    on(ta, 'compositionend', function () {
      isComposing = false;
      scheduleCursorSync();
      scheduleStatsSync();
    });
    on(ta, 'input', function () {
      if (isComposing) return;
      scheduleCursorSync();
      scheduleStatsSync();
    });
    on(ta, 'keyup', function () { if (!isComposing) scheduleCursorSync(); });
    on(ta, 'click', scheduleCursorSync);
    on(ta, 'select', scheduleCursorSync);
    on(ta, 'focus', scheduleCursorSync);

    // 选中文本后粘贴 URL，自动变成 [选中文本](URL)
    on(ta, 'paste', function (event) {
      if (event.defaultPrevented) return;
      if (ta.selectionEnd <= ta.selectionStart) return;
      var cb = event.clipboardData;
      if (!cb) return;
      if (cb.items) {
        for (var i = 0; i < cb.items.length; i++) {
          if (cb.items[i].kind === 'file') return;
        }
      }
      var pasted = (cb.getData('text/plain') || '').trim();
      if (!/^https?:\/\/\S+$/i.test(pasted)) return;
      var sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (sel.indexOf('\n') !== -1 || /^https?:\/\//i.test(sel.trim())) return;
      event.preventDefault();
      insertLink(ta, sel, pasted, '');
    });

    on(ta, 'keydown', function (event) {
      if (event.isComposing || event.keyCode === 229) return;
      var ctrl = event.ctrlKey || event.metaKey;
      var key = String(event.key);

      if (ctrl && !event.altKey) {
        var lower = key.toLowerCase();
        if (!event.shiftKey && /^[0-6]$/.test(key)) {
          event.preventDefault();
          applyHeading(ta, Number(key));
          return;
        }
        if (!event.shiftKey && lower === 'b') { event.preventDefault(); wrapSelection(ta, '**', '**', '', true); return; }
        if (!event.shiftKey && lower === 'i') { event.preventDefault(); wrapSelection(ta, '*', '*', '', true); return; }
        if (!event.shiftKey && lower === 'e') { event.preventDefault(); wrapSelection(ta, '`', '`', '', true); return; }
        if (!event.shiftKey && lower === 'k') { event.preventDefault(); insertLink(ta); return; }
        if (!event.shiftKey && (lower === 'f' || lower === 'h') && findBar) {
          event.preventDefault();
          findBar.open(lower === 'h');
          return;
        }
        if (event.shiftKey && lower === 'x') { event.preventDefault(); wrapSelection(ta, '~~', '~~', '', true); return; }
        if (event.shiftKey && lower === 'c') { event.preventDefault(); runFormatCommand(ta, 'codeblock', options.toolbar); return; }
        if (event.shiftKey && lower === 'q') { event.preventDefault(); runFormatCommand(ta, 'quote', options.toolbar); return; }
        if (event.shiftKey && (key === '7' || key === '&')) { event.preventDefault(); applyOrderedList(ta); return; }
        if (event.shiftKey && (key === '8' || key === '*')) { event.preventDefault(); runFormatCommand(ta, 'ul', options.toolbar); return; }
        if (event.shiftKey && (key === '9' || key === '(')) { event.preventDefault(); applyTaskList(ta); return; }
      }

      if (key === 'Tab') {
        event.preventDefault();
        handleTab(ta, event.shiftKey);
        return;
      }

      if (key === 'Enter' && event.shiftKey && !event.altKey && !ctrl) {
        event.preventDefault();
        insertHardBreak(ta);
        return;
      }

      if (key === 'Enter' && !event.shiftKey && !event.altKey && !ctrl) {
        if (continueMarkdownLine(ta)) {
          event.preventDefault();
          return;
        }
      }

      // 选中非空文本时，按成对符号直接包裹
      var pairs = { '`': ['`', '`'], '*': ['*', '*'], '~': ['~', '~'], '[': ['[', ']'], '(': ['(', ')'], '"': ['"', '"'] };
      if (!ctrl && !event.altKey && pairs[key] && ta.selectionEnd > ta.selectionStart) {
        event.preventDefault();
        wrapSelection(ta, pairs[key][0], pairs[key][1], '', false);
      }
    });

    // 分屏同步滚动：合并到 rAF 执行，避免每像素滚动触发强制同步回流
    var scrollRaf = 0;
    var previewPane = options.previewPane;
    if (previewPane) {
      on(ta, 'scroll', function () {
        if (scrollRaf) return;
        if (options.syncEnabled && !options.syncEnabled()) return;
        scrollRaf = window.requestAnimationFrame(function () {
          scrollRaf = 0;
          if (options.syncEnabled && !options.syncEnabled()) return;
          var max = ta.scrollHeight - ta.clientHeight;
          var ratio = max > 0 ? ta.scrollTop / max : 0;
          var pmax = Math.max(0, previewPane.scrollHeight - previewPane.clientHeight);
          previewPane.scrollTop = ratio * pmax;
        });
      }, { passive: true });
    }

    syncAll();

    return {
      setSaveState: setSaveState,
      refresh: syncAll,
      closeFind: function () { return findBar ? findBar.close() : false; }
    };
  }

  function setFocusMode(on) {
    document.body.classList.toggle('focus-mode', !!on);
    $$('[data-focus-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (on) {
      var ta = state.view === 'about' ? els.aboutInput : els.editorInput;
      if (ta && !ta.disabled) window.setTimeout(function () { ta.focus(); }, 40);
    }
  }

  function initEditors() {
    if (els.editorInput) {
      state.editors.post = enhanceMarkdownEditor(els.editorInput, {
        toolbar: $id('post-format-tools'),
        statusBar: $id('post-statusbar'),
        previewPane: els.preview ? els.preview.parentNode : null,
        syncEnabled: function () {
          return !!els.editorBody && els.editorBody.getAttribute('data-pane-mode') === 'split';
        }
      });
    }
    if (els.aboutInput) {
      state.editors.about = enhanceMarkdownEditor(els.aboutInput, {
        toolbar: $id('about-format-tools'),
        statusBar: $id('about-statusbar'),
        previewPane: els.aboutPreview ? els.aboutPreview.parentNode : null,
        syncEnabled: function () { return !isMobile(); }
      });
    }
    $$('[data-focus-toggle]').forEach(function (btn) {
      on(btn, 'click', function () {
        setFocusMode(!document.body.classList.contains('focus-mode'));
      });
    });
    on($id('focus-exit'), 'click', function () { setFocusMode(false); });
  }

  /* ============================================================
     事件绑定
     ============================================================ */

  function bindBase() {
    bindThemeToggle();
    bindPaletteToggle();
    syncThemeButtons();
    syncPaletteButtons();

    // 跨标签同步明暗与配色：只同步本地 UI，不回写 localStorage。
    window.addEventListener('storage', function (event) {
      if (event.key === 'theme') {
        themeCurrent = event.newValue === 'dark' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', themeCurrent);
        syncThemeButtons();
      } else if (event.key === 'palette') {
        paletteCurrent = (event.newValue === 'warm' || event.newValue === 'celadon') ? event.newValue : 'slate';
        if (paletteCurrent === 'slate') document.documentElement.removeAttribute('data-palette');
        else document.documentElement.setAttribute('data-palette', paletteCurrent);
        syncPaletteButtons();
      }
    });

    // 未手动选择过主题时跟随系统明暗变化，且不写 localStorage。
    var schemeQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (schemeQuery) {
      var onSchemeChange = function (event) {
        var stored = null;
        try { stored = localStorage.getItem('theme'); } catch (e) {}
        if (stored) return;
        themeCurrent = event.matches ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', themeCurrent);
        syncThemeButtons();
      };
      if (schemeQuery.addEventListener) schemeQuery.addEventListener('change', onSchemeChange);
      else if (schemeQuery.addListener) schemeQuery.addListener(onSchemeChange);
    }

    on(els.logoutBtn, 'click', function () {
      if (hasAnyDirty() || state.sync.pending > 0 || state.gallery.pending.length) {
        confirmDialog({
          title: '退出写作台',
          text: state.sync.pending > 0
            ? '仍有改动正在后台同步到云端，现在退出会中断同步，确定继续吗？'
            : '还有未保存的改动/待上传照片，退出会丢失这些未提交内容。',
          confirmText: '仍然退出',
          danger: true
        }).then(function (ok) { if (ok) doLogout(); });
      } else {
        doLogout();
      }
    });

    on(els.sidebarToggle, 'click', function () {
      if (isMobile()) setSidebar(!document.body.classList.contains('sidebar-open'));
      else {
        document.body.classList.toggle('sidebar-collapsed');
        syncSidebarButton();
      }
    });
    on(els.sidebarBackdrop, 'click', function () { setSidebar(false); });

    $$('.tab').forEach(function (tab) {
      on(tab, 'click', function () { setView(tab.getAttribute('data-view')); });
    });

    $$('.post-pane-switch .pane-btn').forEach(function (button) {
      on(button, 'click', function () {
        var mode = button.getAttribute('data-pane');
        if (!els.editorBody || !mode) return;
        els.editorBody.setAttribute('data-pane-mode', mode);
        $$('.post-pane-switch .pane-btn').forEach(function (item) { item.classList.toggle('is-active', item === button); });
        if (state.previewStale && isPreviewVisible()) schedulePreview(0);
      });
    });

    $$('.filter-btn').forEach(function (button) {
      on(button, 'click', function () {
        state.filter = button.getAttribute('data-filter') || 'all';
        $$('.filter-btn').forEach(function (item) { item.classList.toggle('is-active', item === button); });
        renderPostList();
      });
    });

    on(els.postSearch, 'input', function () {
      state.search = els.postSearch.value || '';
      renderPostList();
    });

    on(els.postList, 'click', function (event) {
      var item = event.target.closest ? event.target.closest('[data-slug]') : null;
      if (item) selectPost(item.getAttribute('data-slug'));
    });

    on(els.newPostBtn, 'click', function () {
      guardDirty().then(function (ok) { if (ok) createNewPost(); });
    });

    on(els.deployPill, 'click', function (event) {
      var href = els.deployPill.getAttribute('href');
      if (!href || href === '#' || href === window.location.href + '#') {
        event.preventDefault();
        refreshDeploy();
      } else {
        refreshDeploy();
      }
    });

    window.addEventListener('resize', function () {
      if (!isMobile()) {
        document.body.classList.remove('sidebar-open');
        if (els.sidebarBackdrop) els.sidebarBackdrop.hidden = true;
      }
      syncSidebarButton();
      syncResponsivePane();
    });

    syncResponsivePane();

    document.addEventListener('click', function (event) {
      if (openToolbarMenu && (!openToolbarMenu.wrap || !openToolbarMenu.wrap.contains(event.target))) {
        closeToolbarMenu();
      }
      if (openDatePopover &&
          (!openDatePopover.panel || !openDatePopover.panel.contains(event.target)) &&
          (!openDatePopover.anchor || !openDatePopover.anchor.contains(event.target))) {
        closeDatePicker();
      }
    });
    window.addEventListener('resize', function () {
      closeToolbarMenu();
      closeDatePicker();
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        // 弹窗自己处理 Esc，别在关闭弹窗的同时退出专注/侧栏
        if (state.modal) return;
        if (openDatePopover) {
          event.preventDefault();
          closeDatePicker();
          return;
        }
        if (openToolbarMenu) {
          event.preventDefault();
          closeToolbarMenu();
          return;
        }
        var activeEd = state.view === 'about' ? state.editors.about : state.editors.post;
        if (activeEd && activeEd.closeFind && activeEd.closeFind()) {
          event.preventDefault();
          return;
        }
        if (document.body.classList.contains('focus-mode')) {
          setFocusMode(false);
          return;
        }
        setSidebar(false);
      }
      if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 's') {
        if (els.appView.hidden) return;
        event.preventDefault();
        if (state.view === 'posts') savePost();
        else if (state.view === 'about') saveAbout();
        else if (state.view === 'site') {
          // 站点视图有自己的保存按钮，Ctrl+S 不触发文章保存。
        }
      }
    });

    window.addEventListener('beforeunload', function (event) {
      if (hasAnyDirty() || state.sync.pending > 0 || state.gallery.pending.length) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  function bindLogin() {
    on(els.loginForm, 'submit', function (event) {
      event.preventDefault();
      var token = els.tokenInput ? els.tokenInput.value.trim() : '';
      if (!token) {
        if (els.loginError) {
          els.loginError.textContent = '请先粘贴 GitHub Token。';
          els.loginError.hidden = false;
        }
        if (els.tokenInput) els.tokenInput.focus();
        return;
      }
      loginWithToken(token, { sessionOnly: !!(els.rememberSession && els.rememberSession.checked) });
    });

    on(els.legacyMigrate, 'click', function () {
      if (!state.legacyToken) {
        hideLegacyBanner();
        toast('旧凭据已不存在，请重新填写 Token。');
        return;
      }
      loginWithToken(state.legacyToken, {
        legacy: true,
        sessionOnly: !!(els.rememberSession && els.rememberSession.checked)
      });
    });

    on(els.legacyClear, 'click', function () {
      if (GH) GH.clearLegacy();
      state.legacyToken = null;
      hideLegacyBanner();
      toast('已清除旧后台遗留凭据。');
    });

    on(els.tokenToggle, 'click', function () {
      if (!els.tokenInput) return;
      var reveal = els.tokenInput.type === 'password';
      els.tokenInput.type = reveal ? 'text' : 'password';
      els.tokenToggle.textContent = reveal ? '隐藏' : '显示';
      els.tokenToggle.setAttribute('aria-label', reveal ? '隐藏 Token' : '显示 Token');
    });
  }

  function bindEditor() {
    [els.fieldTitle, els.fieldDescription, els.fieldDate, els.fieldDraft, els.fieldTags].forEach(function (field) {
      if (!field) return;
      var eventName = field.type === 'checkbox' ? 'change' : 'input';
      on(field, eventName, function () {
        if (field === els.fieldDraft) syncSaveButtonLabel();
        if (field === els.fieldDate) refreshDateHint();
        markDirty();
      });
    });

    on(els.fieldDate, 'blur', function () {
      if (!els.fieldDate) return;
      var raw = els.fieldDate.value.trim();
      if (!raw) {
        refreshDateHint();
        return;
      }
      var check = validatePostDate(raw);
      if (check.valid) {
        var norm = normalizePostDate(raw);
        if (norm !== els.fieldDate.value) {
          els.fieldDate.value = norm;
          markDirty();
        }
      }
      refreshDateHint();
    });

    on(els.fieldDate, 'keydown', function (event) {
      if (event.key === 'ArrowDown' && els.datePickerBtn) {
        event.preventDefault();
        openDatePicker(els.datePickerBtn, {
          mode: 'datetime',
          value: els.fieldDate.value,
          onChange: function (val) {
            els.fieldDate.value = val;
            refreshDateHint();
            markDirty();
          }
        });
      }
    });

    on(els.datePickerBtn, 'click', function (event) {
      event.stopPropagation();
      if (!state.current || !els.fieldDate) return;
      openDatePicker(els.datePickerBtn, {
        mode: 'datetime',
        value: els.fieldDate.value,
        onChange: function (val) {
          els.fieldDate.value = val;
          refreshDateHint();
          markDirty();
        }
      });
    });

    on(els.dateNowBtn, 'click', function () {
      if (!state.current || !els.fieldDate) return;
      closeDatePicker();
      els.fieldDate.value = nowE8();
      refreshDateHint();
      markDirty();
      toast('已更新为当前北京时间');
    });

    on(els.fieldSlug, 'input', function () {
      markDirty();
      updateSlugLabel();
    });
    on(els.fieldSlug, 'blur', function () {
      if (!state.current || state.current.mode !== 'new') return;
      els.fieldSlug.value = slugify(els.fieldSlug.value) || state.current.slug;
      updateSlugLabel();
    });

    on(els.editorInput, 'compositionstart', function () {
      state.composing = true;
    });
    on(els.editorInput, 'compositionend', function () {
      state.composing = false;
      markDirty();
      schedulePreview();
    });
    on(els.editorInput, 'input', function () {
      if (state.composing) return;
      markDirty();
      schedulePreview();
    });
    on(els.editorInput, 'blur', function () {
      if (state.dirty) saveDraftNow();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && state.dirty) saveDraftNow();
    });
    on(els.editorInput, 'paste', handlePaste);

    on(els.savePostBtn, 'click', savePost);
    on(els.deletePostBtn, 'click', deletePost);
    on(els.attachmentBar, 'click', handleAttachmentClick);

    on(els.insertImageBtn, 'click', function () {
      if (!state.current) {
        toast('请先新建或选择一篇文章。');
        return;
      }
      if (els.postImageInput) els.postImageInput.click();
    });
    on(els.postImageInput, 'change', function () {
      handlePickedImages(els.postImageInput.files);
      els.postImageInput.value = '';
    });

    on(els.cleanEscapesBtn, 'click', function () {
      if (!state.current || !els.editorInput) return;
      var before = els.editorInput.value;
      var after = MD.cleanPastedEscapes(before);
      if (after === before) {
        toast('没有检测到需要清理的转义。');
        return;
      }
      els.editorInput.value = after;
      markDirty();
      schedulePreview(0);
      toast('已清理粘贴转义');
    });

    on(els.importMdBtn, 'click', openImportDialog);
  }

  function bindGallery() {
    on(els.galleryUploadBtn, 'click', function () { els.galleryFileInput.click(); });
    on(els.galleryFileInput, 'change', function () {
      addGalleryFiles(els.galleryFileInput.files);
      els.galleryFileInput.value = '';
    });
    on(els.galleryPublishBtn, 'click', publishGallery);
    on(els.galleryGrid, 'click', handleGalleryClick);

    var section = $id('view-gallery');
    var dragDepth = 0;
    if (section) {
      ['dragenter', 'dragover'].forEach(function (type) {
        on(section, type, function (event) {
          event.preventDefault();
          dragDepth++;
          if (els.galleryDrop) els.galleryDrop.hidden = false;
        });
      });
      on(section, 'dragleave', function () {
        dragDepth = Math.max(0, dragDepth - 1);
        if (!dragDepth && els.galleryDrop) els.galleryDrop.hidden = true;
      });
      on(section, 'drop', function (event) {
        event.preventDefault();
        dragDepth = 0;
        if (els.galleryDrop) els.galleryDrop.hidden = true;
        MD.filesFromDataTransfer(event.dataTransfer).then(function (entries) {
          addGalleryFiles(entries);
        }).catch(function (err) {
          toast('拖入失败：' + err.message, 'error');
        });
      });
    }
  }

  function bindAbout() {
    [els.aboutTitle, els.aboutGithub].forEach(function (field) {
      on(field, 'input', function () { state.about.dirty = true; });
    });
    on(els.aboutInput, 'input', function () {
      state.about.dirty = true;
      if (state.editors.about) state.editors.about.setSaveState('未保存');
      window.clearTimeout(state.about.previewTimer);
      state.about.previewTimer = window.setTimeout(renderAboutPreview, 120);
    });
    on(els.saveAboutBtn, 'click', saveAbout);

    // 手机端「关于」页编辑/预览切换。
    var aboutLayout = document.querySelector('#view-about .about-layout');
    var aboutSwitch = document.querySelector('.about-pane-switch');
    if (aboutSwitch) {
      on(aboutSwitch, 'click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-about-pane]') : null;
        if (!button || !aboutLayout) return;
        var mode = button.getAttribute('data-about-pane');
        if (mode !== 'edit' && mode !== 'preview') return;
        aboutLayout.setAttribute('data-about-pane', mode);
        $$('.about-pane-switch .pane-btn').forEach(function (item) {
          item.classList.toggle('is-active', item.getAttribute('data-about-pane') === mode);
        });
        if (mode === 'preview') renderAboutPreview();
      });
    }
  }

  /* ============================================================
     启动
     ============================================================ */

  function boot() {
    cacheElements();
    if (!GH || !MD) {
      showLogin('脚本未完整加载，请刷新页面。');
      return;
    }

    bindBase();
    bindLogin();
    initEditors();
    bindEditor();
    bindGallery();
    bindAbout();
    bindSite();
    syncSidebarButton();
    emptyEditor('登录后载入文章…');

    purgeExpiredDrafts();

    var token = GH.getToken();
    if (token) {
      loginWithToken(token, { silent: true, persist: false });
      return;
    }

    // 旧 Sveltia 凭据绝不静默登录，只提示用户显式迁移或清除。
    var legacy = GH.getLegacyToken();
    if (legacy) {
      state.legacyToken = legacy;
      showLegacyBanner();
    }
    showLogin('');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
