/* 站点交互：swup 接管导航 + 换页后重新挂载各类增强
   放成外部脚本而不是内联，是因为 swup 替换 #swup 的 innerHTML 时，
   内联 <script> 不会执行 —— 逻辑必须集中在这里、按 page:view 重跑。 */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 动效开关 ----------
     哪一条不顺眼，把对应值改成 false 即可（不用删代码）。
     注意：报头入场 / 滚动显影的 CSS 半边由 <html class="js-motion">
     统一关闭（head.html 里那行首屏脚本），这里只管 JS 这一半。 */
  var MOTION = {
    masthead: true,     // 报头入场 + 滚动视差
    stickyHead: true,   // 页头吸附 + 毛玻璃
    reveal: true,       // 相册 / 列表滚动显影
    progress: true,     // 文章页阅读进度线
    imageFade: true,    // 图片载入渐显
    zoomLightbox: true  // 灯箱从缩略图放大开合
  };
  function motion(flag) { return !!MOTION[flag] && !reduce; }

  /* ---------- 主题切换：从按钮扩散的圆形揭示（View Transition） ---------- */
  var themeCurrent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  var vtToken = 0;   // 明暗 / 三色共用：两者都占用 html.theme-vt 与 --vt-x/--vt-y/--vt-r

  function syncThemeButton() {
    var btn = document.querySelector('.theme-toggle');
    if (!btn) return;
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    btn.setAttribute('aria-label', dark ? '切换到亮色' : '切换到暗色');
    btn.setAttribute('title', dark ? '切换到亮色' : '切换到暗色');
  }

  function applyTheme(next) {
    themeCurrent = next;
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (err) {}
    syncThemeButton();
  }

  /* ---------- 配色切换：暖纸·砖红 → 素宣·青瓷 → 冷白·石板蓝 ---------- */
  var PALETTE_ORDER = ['warm', 'celadon', 'slate'];
  var PALETTE_NAMES = { warm: '暖纸·砖红', celadon: '素宣·青瓷', slate: '冷白·石板蓝' };

  function currentPalette() {
    var p = document.documentElement.getAttribute('data-palette');
    return (p === 'celadon' || p === 'slate') ? p : 'warm';
  }
  var paletteCurrent = currentPalette();

  function syncPaletteButtons() {
    var label = '配色：' + PALETTE_NAMES[currentPalette()] + '（点击切换）';
    var btns = document.querySelectorAll('.palette-toggle');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-label', label);
      btns[i].removeAttribute('title');
    }
  }

  function applyPalette(next) {
    paletteCurrent = next;
    if (next === 'warm') document.documentElement.removeAttribute('data-palette');
    else document.documentElement.setAttribute('data-palette', next);
    try { localStorage.setItem('palette', next); } catch (err) {}
    syncPaletteButtons();
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.theme-toggle') : null;
    // 圆形揭示的过渡快照层会吃掉点击（第二次点时 e.target 变成 <html>，CSS 的
    // pointer-events 也管不到它）：坐标落在按钮上就照常切换，连点不会丢一次。
    if (!btn && e.target === document.documentElement && document.documentElement.classList.contains('theme-vt')) {
      var t = document.querySelector('.theme-toggle');
      if (t) {
        var br = t.getBoundingClientRect();
        if (e.clientX >= br.left && e.clientX <= br.right && e.clientY >= br.top && e.clientY <= br.bottom) btn = t;
      }
    }
    if (!btn) return;
    var root = document.documentElement;
    var next = themeCurrent === 'dark' ? 'light' : 'dark';
    themeCurrent = next;
    var reduceVT = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var token = ++vtToken;

    if (!document.startViewTransition || reduceVT) {
      root.classList.remove('theme-vt');
      applyTheme(next);
      return;
    }

    // 圆心 = 按钮中心；半径 = 到视口最远角的距离
    var r = btn.getBoundingClientRect();
    var x = r.left + r.width / 2;
    var y = r.top + r.height / 2;
    var far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty('--vt-x', x + 'px');
    root.style.setProperty('--vt-y', y + 'px');
    root.style.setProperty('--vt-r', Math.ceil(far) + 'px');

    root.classList.add('theme-vt');
    try {
      var vt = document.startViewTransition(function () {
        // 连点时只让最后一次过渡写状态，避免旧回调把新主题覆盖回去。
        if (token === vtToken) applyTheme(next);
      });
      if (vt.ready && vt.ready.catch) vt.ready.catch(function () {});
      var done = function () {
        if (token !== vtToken) return;
        // 极端连点时浏览器可能跳过过渡回调，这里兜底把最终状态落稳。
        var shown = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        if (shown !== themeCurrent) applyTheme(themeCurrent);
        root.classList.remove('theme-vt');
      };
      vt.finished.then(done, done);
    } catch (err) {
      root.classList.remove('theme-vt');
      applyTheme(themeCurrent);
    }
  });

  /* 小色点：循环三套配色，复用同一套圆形扩散 View Transition */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.palette-toggle') : null;
    if (!btn && e.target === document.documentElement && document.documentElement.classList.contains('theme-vt')) {
      var btns = document.querySelectorAll('.palette-toggle');
      for (var i = 0; i < btns.length; i++) {
        var br = btns[i].getBoundingClientRect();
        if (e.clientX >= br.left && e.clientX <= br.right && e.clientY >= br.top && e.clientY <= br.bottom) {
          btn = btns[i];
          break;
        }
      }
    }
    if (!btn) return;
    var root = document.documentElement;
    var cur = paletteCurrent;
    var next = PALETTE_ORDER[(PALETTE_ORDER.indexOf(cur) + 1) % PALETTE_ORDER.length];
    paletteCurrent = next;
    var reduceVT = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!document.startViewTransition || reduceVT) {
      applyPalette(next);
      return;
    }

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
        // 连点时只让最后一次过渡写状态，避免旧回调把新配色覆盖回去。
        if (token === vtToken) applyPalette(next);
      });
      if (vt.ready && vt.ready.catch) vt.ready.catch(function () {});
      var done = function () {
        if (token !== vtToken) return;
        // 极端连点时浏览器可能跳过过渡回调，这里兜底把最终状态落稳。
        if (currentPalette() !== paletteCurrent) applyPalette(paletteCurrent);
        root.classList.remove('theme-vt');
      };
      vt.finished.then(done, done);
    } catch (err) {
      root.classList.remove('theme-vt');
      applyPalette(paletteCurrent);
    }
  });

  /* 跨标签页 / 系统深浅色：实时同步，不触发圆形动画，也不回写 localStorage */
  window.addEventListener('storage', function (e) {
    if (!e || !e.key) return;
    if (e.key === 'theme') {
      var nextTheme = e.newValue === 'dark' ? 'dark' : 'light';
      themeCurrent = nextTheme;
      document.documentElement.setAttribute('data-theme', nextTheme);
      syncThemeButton();
    } else if (e.key === 'palette') {
      var nextPalette = (e.newValue === 'celadon' || e.newValue === 'slate') ? e.newValue : 'warm';
      paletteCurrent = nextPalette;
      if (nextPalette === 'warm') document.documentElement.removeAttribute('data-palette');
      else document.documentElement.setAttribute('data-palette', nextPalette);
      syncPaletteButtons();
    }
  });

  var systemThemeMQ = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  if (systemThemeMQ) {
    var onSystemTheme = function (e) {
      var saved = null;
      try { saved = localStorage.getItem('theme'); } catch (err) {}
      if (saved) return;                   // 用户手动选过，系统偏好不覆盖
      var next = e.matches ? 'dark' : 'light';
      themeCurrent = next;
      document.documentElement.setAttribute('data-theme', next);
      syncThemeButton();
    };
    if (systemThemeMQ.addEventListener) systemThemeMQ.addEventListener('change', onSystemTheme);
    else if (systemThemeMQ.addListener) systemThemeMQ.addListener(onSystemTheme);
  }

  /* 回到顶部：按钮在 single.html 里，JS 只负责平滑回顶 */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.to-top') : null;
    if (!btn) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  });

  /* ---------- 滚动效果：一条 rAF 循环，先读完再写 ---------- */
  var scrollQueued = false;
  function onScroll() {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(applyScroll);
  }
  function applyScroll() {
    scrollQueued = false;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;

    /* ---- 读 ---- */
    var mast = motion('masthead') ? document.querySelector('.masthead') : null;
    var mastP = 0;
    if (mast) {
      var mr = mast.getBoundingClientRect();
      // 用「已经滚过的距离 / 报头高度」，不是「报头离开视口的距离」：
      // 首页很短（1440×900 只能滚 78px，正好等于页头高），按后者算永远是 0，视差等于没开。
      mastP = Math.min(Math.max(y / ((mr.height || 1) * 0.62), 0), 1);
    }
    var post = motion('progress') ? document.querySelector('.post') : null;
    var postP = 0;
    if (post) {
      var pr = post.getBoundingClientRect();
      var total = pr.height - window.innerHeight;
      postP = total > 8 ? Math.min(Math.max(-pr.top / total, 0), 1) : 0;
    }
    var head = motion('stickyHead') ? document.querySelector('.site-head') : null;

    /* ---- 写 ---- */
    if (mast) {
      var media = mast.querySelector('.masthead-media');
      var text = mast.querySelector('.masthead-text');
      if (media) media.style.setProperty('--mast-scale', (1 + mastP * 0.055).toFixed(4));
      if (text) {
        text.style.setProperty('--mast-text-y', (-mastP * 34).toFixed(1) + 'px');
        text.style.setProperty('--mast-text-o', (1 - mastP * 0.9).toFixed(3));
      }
    }
    if (head) {
      var stuck = y > 6;
      head.classList.toggle('is-stuck', stuck);
      if (headGlass) headGlass.classList.toggle('is-on', stuck);
    }
    if (post) paintProgress(postP);
    var toTop = document.querySelector('.to-top');
    if (toTop) toTop.classList.toggle('is-visible', y > window.innerHeight * 1.2);
    updateTocActive();
  }

  /* ---------- 页头毛玻璃：满幅固定条，高度跟页头一致 ---------- */
  var headGlass = null;
  function ensureHeadGlass() {
    var head = motion('stickyHead') ? document.querySelector('.site-head') : null;
    if (!head) {
      if (headGlass && headGlass.parentNode) headGlass.parentNode.removeChild(headGlass);
      headGlass = null;
      return;
    }
    if (!headGlass || !headGlass.parentNode) {
      headGlass = document.createElement('div');
      headGlass.className = 'head-glass';
      headGlass.setAttribute('aria-hidden', 'true');
      document.body.appendChild(headGlass);
    }
    headGlass.style.height = Math.round(head.getBoundingClientRect().height) + 'px';
    // 页头高度也写给 CSS：锚点跳转 / 跳到正文时的 scroll-padding-top 用它，别让吸附页头盖住目标
    document.documentElement.style.setProperty('--head-h', Math.round(head.getBoundingClientRect().height) + 'px');
  }

  /* 页头自己变高变矮（窄屏换行、浏览器字号放大、字体加载完）时也跟着重量一次，
     只靠 window resize 会漏掉这些情况，玻璃条就会比页头短一截 */
  var headRO = null;
  function watchHead() {
    if (!window.ResizeObserver) return;
    var head = document.querySelector('.site-head');
    if (headRO) headRO.disconnect();
    if (!head) { headRO = null; return; }
    headRO = new ResizeObserver(function () { ensureHeadGlass(); });
    headRO.observe(head);
  }

  /* ---------- 文章页阅读进度线 ---------- */
  var readBar = null;
  function ensureProgressBar() {
    if (!motion('progress') || !document.querySelector('.post')) {
      if (readBar && readBar.parentNode) readBar.parentNode.removeChild(readBar);
      readBar = null;
      return;
    }
    if (readBar && readBar.parentNode) return;
    readBar = document.createElement('div');
    readBar.className = 'read-progress';
    readBar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(readBar);
  }
  function paintProgress(p) {
    if (!readBar) return;
    readBar.style.setProperty('--rp', p.toFixed(4));
    readBar.classList.toggle('is-on', p > 0.004 && p < 0.997);
  }

  /* ---------- 滚动显影（IntersectionObserver；无 JS 时完全不动） ---------- */
  var io = null;
  function initReveal() {
    if (io) { io.disconnect(); io = null; }
    if (!motion('reveal') || !('IntersectionObserver' in window)) return;
    var nodes = document.querySelectorAll('.gallery .plate, .index-row, .archive-row');
    if (!nodes.length) return;

    io = new IntersectionObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (!list[i].isIntersecting) continue;
        list[i].target.classList.add('is-in');
        io.unobserve(list[i].target);
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.01 });

    Array.prototype.forEach.call(nodes, function (el) {
      if (el.classList.contains('is-in')) return;
      el.classList.add('reveal');
      // 相册是 CSS 分栏排的，DOM 顺序 ≠ 视觉顺序 → 不排延迟；
      // 单列列表按行号错峰，最多 8 档
      if (!el.closest('.gallery')) {
        var i = Array.prototype.indexOf.call(el.parentNode.children, el);
        el.style.setProperty('--i', String(Math.min(i, 8)));
      }
      io.observe(el);
    });
  }

  /* ---------- 图片载入渐显（已缓存的图不参与，避免闪一下） ---------- */
  function initImageFade() {
    if (!motion('imageFade')) return;
    document.querySelectorAll('.plate img, .post img').forEach(function (img) {
      if (img.dataset.fadeReady) return;
      img.dataset.fadeReady = '1';
      if (img.complete && img.naturalWidth) return;   // 已经画出来了，别动
      img.classList.add('is-loading');
      var done = function () { img.classList.remove('is-loading'); };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  }

  /* ---------- 代码块复制按钮（幂等） ---------- */
  function addCopyButtons() {
    document.querySelectorAll('.prose .highlight').forEach(function (box) {
      if (box.querySelector('.copy-btn')) return;
      var pre = box.querySelector('pre');
      if (!pre) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = '复制';
      btn.addEventListener('click', function () {
        var text = pre.innerText;
        var done = function () {
          btn.textContent = '已复制';
          btn.disabled = true;
          setTimeout(function () { btn.textContent = '复制'; btn.disabled = false; }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
        } else {
          fallback(text, done);
        }
      });
      box.appendChild(btn);
    });
  }

  function fallback(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(ta);
  }

  /* ---------- 灯箱：相册 + 文章截图共用同一套按需加载逻辑 ---------- */
  var lightboxes = [];
  var lightboxSeq = 0;

  function destroyLightboxes() {
    for (var i = 0; i < lightboxes.length; i++) {
      try { lightboxes[i].destroy(); } catch (err) {}
    }
    lightboxes = [];
  }

  function initLightbox() {
    var seq = ++lightboxSeq;
    destroyLightboxes();

    var gallery = document.querySelector('.plates');
    var prose = document.querySelector('.prose');
    var hasProseImages = !!(prose && prose.querySelector('a.prose-img-link'));
    if (!gallery && !hasProseImages) return;

    if (!document.querySelector('link[href*="photoswipe.css"]')) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = '/vendor/photoswipe.css';
      document.head.appendChild(l);
    }

    import('/vendor/photoswipe-lightbox.esm.js').then(function (mod) {
      // 换页很快时，旧的 import 可能晚到：序号变了就放弃，别挂到已移除的节点上
      if (seq !== lightboxSeq) return;
      var PhotoSwipeLightbox = mod.default;

      function mount(opts) {
        var lb = new PhotoSwipeLightbox(Object.assign({
          pswpModule: function () { return import('/vendor/photoswipe.esm.js'); },
          bgOpacity: 1,
          // 从缩略图位置放大展开 / 收回（减弱动效时退回淡入）
          showHideAnimationType: motion('zoomLightbox') ? 'zoom' : 'fade',
          loop: true
        }, opts));
        lb.init();
        lightboxes.push(lb);
      }

      if (gallery && document.contains(gallery)) {
        mount({ gallery: '.plates', children: 'a.plate-link' });
      }
      if (hasProseImages && prose && document.contains(prose)) {
        mount({ gallery: '.prose', children: 'a.prose-img-link' });
      }
    }).catch(function (err) { console.error('lightbox init failed', err); });
  }

  /* ---------- 文章目录：宽屏自动展开 + 按文档顺序高亮 ---------- */
  var tocItems = [];

  function syncTocOpen() {
    var box = document.querySelector('.post-toc .toc-box');
    if (!box) return;
    var wide = window.matchMedia && window.matchMedia('(min-width: 1280px)').matches;
    // 只跨断点改一次，用户手动收起后不在同一宽度下强行弹开
    if (box.dataset.tocWide === String(wide)) return;
    box.dataset.tocWide = String(wide);
    box.open = !!wide;
  }

  function updateTocActive() {
    if (!tocItems.length) return;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var head = document.querySelector('.site-head');
    var headH = head ? head.getBoundingClientRect().height : 80;
    var cutoff = headH + 28;
    var idx = -1;

    if (window.innerHeight + y >= document.documentElement.scrollHeight - 8) {
      // 滚到底：最后一节可能永远到不了 cutoff，直接亮最后一项
      idx = tocItems.length - 1;
    } else {
      for (var i = 0; i < tocItems.length; i++) {
        if (tocItems[i].heading.getBoundingClientRect().top <= cutoff) idx = i;
        else break;
      }
    }

    var active = document.querySelectorAll('.post-toc a.is-active');
    for (var j = 0; j < active.length; j++) {
      if (idx < 0 || active[j] !== tocItems[idx].link) active[j].classList.remove('is-active');
    }
    if (idx >= 0) tocItems[idx].link.classList.add('is-active');
  }

  function initToc() {
    tocItems = [];
    var box = document.querySelector('.post-toc .toc-box');
    if (!box) return;

    syncTocOpen();

    var anchors = document.querySelectorAll('.post-toc a[href^="#"]');
    for (var i = 0; i < anchors.length; i++) {
      var slug = '';
      try { slug = decodeURIComponent(anchors[i].getAttribute('href').slice(1)); } catch (err) {}
      if (!slug) continue;
      var heading = document.getElementById(slug);
      if (heading) tocItems.push({ link: anchors[i], heading: heading });
    }

    tocItems.sort(function (a, b) {
      if (a.heading === b.heading) return 0;
      return (a.heading.compareDocumentPosition(b.heading) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
    });

    updateTocActive();
  }

  // 点击目录：先把高亮切到被点项，滚动结束后交给 updateTocActive 继续跟
  document.addEventListener('click', function (e) {
    var link = e.target.closest ? e.target.closest('.post-toc a[href^="#"]') : null;
    if (!link) return;
    for (var i = 0; i < tocItems.length; i++) {
      tocItems[i].link.classList.toggle('is-active', tocItems[i].link === link);
    }
  });

  /* ---------- 同步 <head> 里的 meta（swup 只更新 title） ---------- */
  function syncHeadNode(doc, selector, attr) {
    var next = doc.querySelector(selector);
    var cur = document.querySelector(selector);
    if (next) {
      if (!cur) {
        cur = next.cloneNode(true);
        document.head.appendChild(cur);
      }
      cur.setAttribute(attr, next.getAttribute(attr) || '');
    } else if (cur && cur.parentNode) {
      cur.parentNode.removeChild(cur);
    }
  }

  function syncHead(visit) {
    try {
      var doc = visit && visit.to && visit.to.document;
      if (!doc) return;
      [['meta[name="description"]', 'content'],
       ['meta[property="og:title"]', 'content'],
       ['meta[property="og:description"]', 'content'],
       ['link[rel="canonical"]', 'href'],
       ['meta[property="og:url"]', 'content'],
       ['meta[property="og:type"]', 'content'],
       ['meta[property="og:image"]', 'content'],
       ['meta[property="article:published_time"]', 'content']].forEach(function (pair) {
        syncHeadNode(doc, pair[0], pair[1]);
      });
    } catch (e) { /* 失败不影响导航 */ }
  }

  /* 当前栏目下划线：header 在 #swup 之外、不随换页重建，得自己标 */
  function markNav() {
    var here = location.pathname;
    if (here.slice(-1) !== '/') here += '/';
    var links = document.querySelectorAll('.site-nav a[href]');
    for (var i = 0; i < links.length; i++) {
      var p = links[i].pathname || '';
      if (p.slice(-1) !== '/') p += '/';
      if (p === here) links[i].setAttribute('aria-current', 'page');
      else links[i].removeAttribute('aria-current');
    }
  }

  /* 宽窄版式跟着换页走：模板里首页/相册是宽栏（body.wide），文章/关于是窄栏。
     swup 只替换 #swup 里面的内容，不会更新 <body> 的属性，所以从首页点进文章
     还是宽栏，一刷新才变窄（反过来，文章点相册会被挤窄）。标记放在 main[data-wide]
     —— 它是被替换的内容的一部分，换完读一眼就知道该宽还是该窄。 */
  function syncBodyClass() {
    var main = document.getElementById('main');
    document.body.classList.toggle('wide', !!(main && main.hasAttribute('data-wide')));
  }
  document.addEventListener('swup:content:replace', syncBodyClass);

  function enhance() {
    syncThemeButton();
    syncPaletteButtons();
    syncBodyClass();
    addCopyButtons();
    initLightbox();
    initToc();
    ensureHeadGlass();
    watchHead();
    ensureProgressBar();
    initReveal();
    initImageFade();
    markNav();
    onScroll();          // 立即按当前滚动位置摆好视差/吸附/进度
  }

  /* ---------- 启动 ---------- */
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', function () { ensureHeadGlass(); syncTocOpen(); onScroll(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(ensureHeadGlass);

  if (window.Swup) {
    var plugins = [];
    if (window.SwupPreloadPlugin) {
      plugins.push(new window.SwupPreloadPlugin({
        preloadHoveredLinks: true,
        preloadVisibleLinks: { enabled: false }   // 不在首屏就预取全部链接
      }));
    }
    if (window.SwupScrollPlugin) {
      plugins.push(new window.SwupScrollPlugin({
        // scroll-umd.js 会自动读取目标元素的 CSS scroll-margin-top，此处保持 0 避免双重偏移
        offset: 0,
        // 跨页链接（上一篇/下一篇）瞬间回顶；同页锚点仍按减弱动效决定是否平滑
        animateScroll: {
          betweenPages: false,
          samePageWithHash: !reduce,
          samePage: !reduce
        }
      }));
    }
    if (window.SwupProgressPlugin) {
      plugins.push(new window.SwupProgressPlugin({ delay: 150 }));
    }
    var swup = new window.Swup({
      containers: ['#swup'],
      animateHistoryBrowsing: true,
      plugins: plugins
    });
    swup.hooks.on('page:view', function (visit) {
      syncHead(visit);
      enhance();
      var main = document.getElementById('main');
      if (main) main.focus({ preventScroll: true });
      // 滚动恢复可能发生在 page:view 之后，下一帧再对齐一次
      requestAnimationFrame(onScroll);
    });
    window.__swup = swup;
  }
  enhance();
})();
