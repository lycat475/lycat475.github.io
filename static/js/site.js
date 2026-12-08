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
    syncThemeColor();
  }

  /* ---------- 配色切换：冷白·石板蓝（默认）→ 暖纸·砖红 → 素宣·青瓷 ---------- */
  var PALETTE_ORDER = ['slate', 'warm', 'celadon'];
  var PALETTE_NAMES = { slate: '冷白·石板蓝', warm: '暖纸·砖红', celadon: '素宣·青瓷' };
  var PALETTE_EN = { slate: 'Slate Blue', warm: 'Terracotta', celadon: 'Celadon' };

  function currentPalette() {
    var p = document.documentElement.getAttribute('data-palette');
    return (p === 'warm' || p === 'celadon') ? p : 'slate';
  }
  var paletteCurrent = currentPalette();

  /* 移动端状态栏颜色跟随配色与明暗：与 CSS 的 --paper 保持一致 */
  var THEME_COLORS = {
    slate: { light: '#f8f9fa', dark: '#0b0d10' },
    warm: { light: '#faf8f4', dark: '#090808' },
    celadon: { light: '#f4f6f5', dark: '#0a0e0d' }
  };

  function syncThemeColor() {
    var pair = THEME_COLORS[currentPalette()] || THEME_COLORS.slate;
    var color = document.documentElement.getAttribute('data-theme') === 'dark' ? pair.dark : pair.light;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', color);
  }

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
    if (next === 'slate') document.documentElement.removeAttribute('data-palette');
    else document.documentElement.setAttribute('data-palette', next);
    try { localStorage.setItem('palette', next); } catch (err) {}
    syncPaletteButtons();
    syncThemeColor();
  }

  function removePaletteRing() {
    var rings = document.querySelectorAll('.palette-ring');
    for (var i = 0; i < rings.length; i++) {
      if (rings[i].parentNode) rings[i].parentNode.removeChild(rings[i]);
    }
  }

  function mountPaletteRing() {
    removePaletteRing();
    var el = document.createElement('div');
    el.className = 'palette-ring';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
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

    root.classList.remove('palette-vt');
    removePaletteRing();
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

  /* 小色点：循环三套配色，复用同一套圆形扩散 View Transition，并沿扩散圆弧前沿同步描出目标主题色波纹边 */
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
      root.classList.remove('theme-vt');
      root.classList.remove('palette-vt');
      removePaletteRing();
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
    // 256px 贴图峰值半径 = 128 * 0.965 ≈ 123.5px，纯 GPU transform 缩放与 clip-path 圆弧同帧对齐
    root.style.setProperty('--vt-scale', (far / 123.5).toFixed(4));

    var token = ++vtToken;
    removePaletteRing();
    root.classList.add('theme-vt');
    root.classList.add('palette-vt');
    try {
      var vt = document.startViewTransition(function () {
        // 连点时只让最后一次过渡写状态，避免旧回调把新配色覆盖回去。
        if (token === vtToken) {
          applyPalette(next);
          mountPaletteRing();
        }
      });
      if (vt.ready && vt.ready.catch) vt.ready.catch(function () {});
      var done = function () {
        if (token !== vtToken) return;
        // 极端连点时浏览器可能跳过过渡回调，这里兜底把最终状态落稳。
        if (currentPalette() !== paletteCurrent) applyPalette(paletteCurrent);
        root.classList.remove('theme-vt');
        root.classList.remove('palette-vt');
        removePaletteRing();
      };
      vt.finished.then(done, done);
    } catch (err) {
      root.classList.remove('theme-vt');
      root.classList.remove('palette-vt');
      removePaletteRing();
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
      syncThemeColor();
    } else if (e.key === 'palette') {
      var nextPalette = (e.newValue === 'warm' || e.newValue === 'celadon') ? e.newValue : 'slate';
      paletteCurrent = nextPalette;
      if (nextPalette === 'slate') document.documentElement.removeAttribute('data-palette');
      else document.documentElement.setAttribute('data-palette', nextPalette);
      syncPaletteButtons();
      syncThemeColor();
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
      syncThemeColor();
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

    var fontBusy = document.documentElement.classList.contains('fonts-loading') ||
      document.documentElement.classList.contains('fonts-fx');
    var vh = window.innerHeight || 900;
    Array.prototype.forEach.call(nodes, function (el) {
      if (el.classList.contains('is-in')) return;
      // 首次冷启动走字体墨迹流光时，首屏列表项不再叠加外层 .reveal 淡入位移
      if (fontBusy && !el.closest('.gallery')) {
        var r = el.getBoundingClientRect();
        if (r.top < vh) {
          el.classList.add('is-in');
          return;
        }
      }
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

  /* ---------- 图片载入特效：视口纸面扫光骨架 + 暗房显影（已缓存的图不参与，避免闪一下） ---------- */
  var imgIo = null;
  function initImageFade() {
    if (imgIo) { imgIo.disconnect(); imgIo = null; }
    if (!motion('imageFade')) return;
    var imgs = document.querySelectorAll('.plate img, .post img, .essay-thumbs img');
    if (!imgs.length) return;

    if ('IntersectionObserver' in window) {
      imgIo = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var el = entry.target;
          if (!el.classList.contains('is-img-loading')) {
            if (imgIo) imgIo.unobserve(el);
            return;
          }
          el.classList.toggle('is-img-shimmer', entry.isIntersecting);
        });
      }, { rootMargin: '80px 0px' });
    }

    imgs.forEach(function (img) {
      if (img.dataset.fadeReady) return;
      img.dataset.fadeReady = '1';
      var frame = img.closest ? img.closest('.plate-link, .prose-img-link, .essay-thumb') : null;
      if (img.complete && img.naturalWidth) {
        if (frame) frame.classList.remove('is-img-loading', 'is-img-shimmer');
        return;   // 已经画出来了，别动
      }
      img.classList.add('is-loading');
      if (frame) {
        frame.classList.add('is-img-loading');
        if (imgIo) imgIo.observe(frame);
        else frame.classList.add('is-img-shimmer');
      }
      var finished = false;
      var done = function () {
        if (finished) return;
        finished = true;
        img.classList.remove('is-loading');
        if (frame) {
          frame.classList.remove('is-img-loading', 'is-img-shimmer');
          if (imgIo) imgIo.unobserve(frame);
        }
      };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      if (img.complete && img.naturalWidth) done();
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

  /* ---------- 首页纸面命令行 ----------
     所有输出都用 createElement + textContent 拼，绝不 innerHTML；
     链接只放行站内相对路径与 http(s)。 */
  var TERM_COMMANDS = [
    'help', 'ls', 'll', 'cd', 'pwd', 'cat', 'open', 'tree',
    'search', 'find', 'whoami', 'id', 'uname', 'now', 'links',
    'gallery', 'about', 'neofetch', 'theme', 'palette',
    'decode', 'base64', 'hex', 'url', 'bin', 'rot13', 'grep', 'wc',
    'rev', 'head', 'tail', 'sort', 'uniq',
    'echo', 'date', 'uptime', 'history', 'clear', 'cls', 'flag'
  ];
  var TERM_PIPE_COMMANDS = [
    'base64 -d', 'base64', 'decode', 'hex -d', 'hex', 'url -d', 'url',
    'bin -d', 'bin', 'rot13', 'grep ', 'wc -l', 'wc',
    'rev', 'head -n ', 'tail -n ', 'sort', 'uniq',
    'tree', 'search ', 'find '
  ];
  var TERM_ROOT_FILES = ['about.md', 'now.toml', 'links.toml', '.flag'];
  var TERM_DIRS = ['posts/', 'gallery/'];

  function termPad2(n) {
    n = Number(n) || 0;
    return (n < 10 ? '0' : '') + n;
  }

  function termSafeHref(url) {
    if (typeof url !== 'string') return '';
    var u = url.trim();
    if (!u) return '';
    if (u.charAt(0) === '/') return u.charAt(1) === '/' ? '' : u;
    if (/^https?:\/\//i.test(u)) return u;
    return '';
  }

  /* UTF-8 安全编解码小工具：给管道里的 base64 / hex / rot13 用 */
  function termUtf8Bytes(str) {
    var s = String(str == null ? '' : str);
    if (window.TextEncoder) return new window.TextEncoder().encode(s);
    var bin = unescape(encodeURIComponent(s));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function termDecodeUtf8(bytes) {
    if (window.TextDecoder) return new window.TextDecoder('utf-8', { fatal: false }).decode(bytes);
    var pct = '';
    for (var i = 0; i < bytes.length; i++) pct += '%' + ('0' + bytes[i].toString(16)).slice(-2);
    try { return decodeURIComponent(pct); } catch (err) {
      var bin = '';
      for (var j = 0; j < bytes.length; j++) bin += String.fromCharCode(bytes[j]);
      return bin;
    }
  }

  function termEncodeBase64(str) {
    try {
      var bytes = termUtf8Bytes(str);
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return window.btoa(bin);
    } catch (err) {
      return '';
    }
  }

  function termToHex(str) {
    var bytes = termUtf8Bytes(str);
    var out = [];
    for (var i = 0; i < bytes.length; i++) out.push(('0' + bytes[i].toString(16)).slice(-2));
    return out.join(' ');
  }

  function termFromHex(str) {
    var s = String(str == null ? '' : str).replace(/[^0-9a-fA-F]/g, '');
    if (!s || s.length % 2 !== 0) return null;
    var bytes = new Uint8Array(s.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
    try { return termDecodeUtf8(bytes); } catch (err) { return null; }
  }

  function termRot13(str) {
    return String(str == null ? '' : str).replace(/[a-zA-Z]/g, function (ch) {
      var c = ch.charCodeAt(0);
      var base = c <= 90 ? 65 : 97;
      return String.fromCharCode((c - base + 13) % 26 + base);
    });
  }

  function termUrlDecode(str) {
    try { return decodeURIComponent(String(str == null ? '' : str)); } catch (err) { return null; }
  }

  function termToBin(str) {
    var bytes = termUtf8Bytes(str);
    var out = [];
    for (var i = 0; i < bytes.length; i++) out.push(('00000000' + bytes[i].toString(2)).slice(-8));
    return out.join(' ');
  }

  function termFromBin(str) {
    var bits = String(str == null ? '' : str).replace(/[^01]/g, '');
    if (!bits || bits.length % 8 !== 0) return null;
    var bytes = new Uint8Array(bits.length / 8);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
    try { return termDecodeUtf8(bytes); } catch (err) { return null; }
  }

  /* 简单编辑距离：只用来给打错的命令提一个最接近的候选 */
  function termEditDistance(a, b) {
    var s = String(a == null ? '' : a).toLowerCase();
    var t = String(b == null ? '' : b).toLowerCase();
    var prev = [];
    for (var j = 0; j <= t.length; j++) prev[j] = j;
    for (var i = 1; i <= s.length; i++) {
      var cur = [i];
      for (var k = 1; k <= t.length; k++) {
        var cost = s.charAt(i - 1) === t.charAt(k - 1) ? 0 : 1;
        cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
      }
      prev = cur;
    }
    return prev[t.length];
  }

  function termClosestCommand(name) {
    var n = String(name == null ? '' : name).toLowerCase();
    if (!n) return '';
    var best = '';
    var bestD = 3;
    var pools = [TERM_COMMANDS, TERM_PIPE_COMMANDS];
    for (var p = 0; p < pools.length; p++) {
      for (var i = 0; i < pools[p].length; i++) {
        var cand = String(pools[p][i]).trim().split(/\s+/)[0].toLowerCase();
        if (!cand) continue;
        var d = termEditDistance(n, cand);
        if (d < bestD) { bestD = d; best = cand; }
      }
    }
    return best;
  }

  function termUnknownMessage(name) {
    var best = termClosestCommand(name);
    if (best) return "zsh: command not found: " + name + " — did you mean '" + best + "'?";
    return 'zsh: command not found: ' + name + '（输入 help 查看可用指令）';
  }

  function termDecodeBase64(str) {
    var s = String(str == null ? '' : str).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!s) return null;
    try {
      var bin = window.atob(s);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return termDecodeUtf8(bytes);
    } catch (err) {
      return null;
    }
  }

  var termResizeHandler = null;
  var termKeyHandler = null;

  function initTerminal() {
    var term = document.querySelector('.home-term');
    if (!term) {
      if (termResizeHandler) {
        window.removeEventListener('resize', termResizeHandler);
        termResizeHandler = null;
      }
      if (termKeyHandler) {
        window.removeEventListener('keydown', termKeyHandler, true);
        termKeyHandler = null;
      }
      return;
    }
    if (term.dataset.termBound === '1') return;
    if (termResizeHandler) {
      window.removeEventListener('resize', termResizeHandler);
      termResizeHandler = null;
    }
    if (termKeyHandler) {
      window.removeEventListener('keydown', termKeyHandler, true);
      termKeyHandler = null;
    }
    var screen = term.querySelector('.term-screen');
    var log = term.querySelector('.term-log');
    var form = term.querySelector('.term-active') || term.querySelector('.term-bar');
    var input = term.querySelector('#term-input') || term.querySelector('.term-input');
    var cwdEl = term.querySelector('.term-cwd');
    var titleEl = term.querySelector('.term-title');
    var sizeEl = term.querySelector('.term-size');
    if (!screen || !log || !form || !input) return;
    term.dataset.termBound = '1';

    var data = {};
    var src = document.getElementById('term-data');
    if (src) {
      try { data = JSON.parse(src.textContent || '{}') || {}; } catch (err) { data = {}; }
    }

    var cwd = '~';
    var HIST_KEY = 'term-history';
    var HIST_MAX = 50;
    var history = [];
    var histIdx = -1;
    var histDraft = '';
    var tabSession = null;

    function readHistoryStore() {
      var raw = null;
      try { if (window.localStorage) raw = localStorage.getItem(HIST_KEY); } catch (err) {}
      if (!raw) {
        try { if (window.sessionStorage) raw = sessionStorage.getItem(HIST_KEY); } catch (err) {}
      }
      return raw;
    }

    try {
      var savedHist = readHistoryStore();
      if (savedHist) {
        var parsedHist = JSON.parse(savedHist);
        if (Array.isArray(parsedHist)) {
          for (var hi = 0; hi < parsedHist.length; hi++) {
            if (typeof parsedHist[hi] === 'string' && parsedHist[hi]) history.push(parsedHist[hi]);
          }
          history = history.slice(-HIST_MAX);
        }
      }
    } catch (err) { history = []; }

    function saveHistory() {
      var payload = JSON.stringify(history);
      try { if (window.localStorage) localStorage.setItem(HIST_KEY, payload); } catch (err) {}
      try { if (window.sessionStorage) sessionStorage.setItem(HIST_KEY, payload); } catch (err) {}
    }

    function rememberCommand(cmd) {
      var line = String(cmd == null ? '' : cmd);
      if (!line) return;
      if (history[history.length - 1] === line) return;
      history.push(line);
      while (history.length > HIST_MAX) history.shift();
      saveHistory();
    }

    var PWD = {
      '~': '/home/lycat475',
      '~/posts': '/home/lycat475/posts',
      '~/gallery': '/home/lycat475/gallery'
    };

    function listPosts() {
      return Array.isArray(data.posts) ? data.posts : [];
    }

    function countPosts() {
      var n = Number(data.postCount);
      return isNaN(n) ? listPosts().length : n;
    }

    function countPhotos() {
      var n = Number(data.photoCount);
      return isNaN(n) ? 0 : n;
    }

    function padTime(n) {
      return (n < 10 ? '0' : '') + n;
    }

    function stamp(d) {
      return d.getFullYear() + '-' + padTime(d.getMonth() + 1) + '-' + padTime(d.getDate()) +
        ' ' + padTime(d.getHours()) + ':' + padTime(d.getMinutes()) + ':' + padTime(d.getSeconds());
    }

    function syncScrollState() {
      screen.classList.toggle('is-scrolled', screen.scrollTop > 4);
    }

    function scrollBottom() {
      screen.scrollTop = screen.scrollHeight;
      syncScrollState();
    }

    /* 按屏幕像素粗略换算等宽终端的 cols×rows（纯展示） */
    function syncTermSize() {
      if (!sizeEl) return;
      var cols = Math.max(40, Math.floor((screen.clientWidth - 36) / 8.5));
      var rows = Math.max(6, Math.floor((screen.clientHeight - 30) / 23));
      sizeEl.textContent = cols + '×' + rows;
    }

    function trimLog() {
      while (log.childElementCount > 80) log.removeChild(log.firstElementChild);
    }

    function commit(node) {
      log.appendChild(node);
      trimLog();
      scrollBottom();
    }

    function appendLine(text, cls) {
      var p = document.createElement('p');
      p.className = 'term-line' + (cls ? ' ' + cls : '');
      p.textContent = String(text == null ? '' : text);
      commit(p);
    }

    function appendRich(parts, cls) {
      var p = document.createElement('p');
      p.className = 'term-line' + (cls ? ' ' + cls : '');
      var list = parts || [];
      for (var i = 0; i < list.length; i++) {
        var part = list[i];
        if (part == null) continue;
        if (typeof part === 'string') {
          p.appendChild(document.createTextNode(part));
          continue;
        }
        var text = String(part.text == null ? '' : part.text);
        var href = part.href ? termSafeHref(part.href) : '';
        var runCmd = part.cmd ? String(part.cmd) : '';
        var node;
        if (runCmd) {
          node = document.createElement('button');
          node.type = 'button';
          node.className = 'term-cmd-link' + (part.cls ? ' ' + part.cls : '');
          node.setAttribute('data-run', runCmd);
        } else if (href) {
          node = document.createElement('a');
          node.setAttribute('href', href);
          if (/^https?:\/\//i.test(href)) {
            node.setAttribute('target', '_blank');
            node.setAttribute('rel', 'noopener noreferrer');
          }
        } else {
          node = document.createElement('span');
        }
        node.textContent = text;
        if (!runCmd && part.cls) node.className = part.cls;
        p.appendChild(node);
      }
      commit(p);
    }

    /* 真实 PS1 回显：lycat475@blog:<cwd>$ <原始命令> */
    function echoCommand(text) {
      var p = document.createElement('p');
      p.className = 'term-line';
      var seg = [
        ['term-user', 'lycat475@blog'],
        ['term-colon', ':'],
        ['term-cwd', cwd],
        ['term-sym', '$ ']
      ];
      for (var i = 0; i < seg.length; i++) {
        var s = document.createElement('span');
        s.className = seg[i][0];
        s.textContent = seg[i][1];
        p.appendChild(s);
      }
      p.appendChild(document.createTextNode(String(text == null ? '' : text)));
      commit(p);
    }

    function syncPath() {
      if (cwdEl) cwdEl.textContent = cwd;
      if (titleEl) titleEl.textContent = 'lycat475@blog: ' + cwd + ' — zsh';
    }

    function clearLog() {
      while (log.firstChild) log.removeChild(log.firstChild);
      screen.scrollTop = 0;
      syncScrollState();
    }

    function navigate(url) {
      var href = termSafeHref(url);
      if (!href) { appendLine('not found', 'is-muted'); return; }
      if (window.__swup && typeof window.__swup.navigate === 'function') window.__swup.navigate(href);
      else location.href = href;
    }

    /* 虚拟目录：'~' / '~/posts' / '~/gallery'，不合法返回 null */
    function normalizeDir(raw, base) {
      var p = String(raw == null ? '' : raw).trim().replace(/\/+$/, '');
      if (!p) return base || '~';
      if (p === '~' || p === '/') return '~';
      if (p === '.') return base || '~';
      if (p === '..') return '~';
      if (p.indexOf('~/') === 0) p = p.slice(2);
      p = p.replace(/^\.\//, '').replace(/^\/+/, '');
      if (p === 'posts') return '~/posts';
      if (p === 'gallery') return '~/gallery';
      return null;
    }

    function filePerm(name) {
      return name === '.flag' ? '-r--------' : '-rw-r--r--';
    }

    function fileClass(name) {
      return name === '.flag' ? 'term-accent' : '';
    }

    function printFile(name, long) {
      if (long) appendRich([filePerm(name) + '  lycat475  ', { text: name, cls: fileClass(name) }]);
      else appendRich([{ text: name, cls: fileClass(name) }]);
    }

    function printPosts() {
      var list = listPosts();
      if (!list.length) { appendLine('(empty)', 'is-muted'); return; }
      for (var i = 0; i < list.length; i++) {
        var p = list[i] || {};
        appendRich([
          termPad2(i + 1) + '  ' + String(p.date || '') + '  ',
          { text: String(p.title || ''), href: p.url }
        ]);
      }
    }

    function printGallery() {
      appendRich(['共 ' + countPhotos() + ' 张照片  ', { text: '/gallery/', href: '/gallery/' }]);
    }

    /* 根目录条目：显示与管道输出共用同一份数据，cmd 让每一行都能点着跑 */
    function rootEntries(flags) {
      var entries = [
        { name: 'posts/', cls: 'term-dir', perm: 'drwxr-xr-x', cmd: 'cd posts && ls' },
        { name: 'gallery/', cls: 'term-dir', perm: 'drwxr-xr-x', cmd: 'cd gallery && ls' },
        { name: 'about.md', cls: '', perm: '-rw-r--r--', cmd: 'cat about.md' },
        { name: 'now.toml', cls: '', perm: '-rw-r--r--', cmd: 'cat now.toml' },
        { name: 'links.toml', cls: '', perm: '-rw-r--r--', cmd: 'cat links.toml' }
      ];
      if (String(flags || '').indexOf('a') !== -1) {
        entries.push({ name: '.flag', cls: 'term-accent', perm: '-r--------', cmd: 'cat .flag' });
      }
      return entries;
    }

    function listDir(dir, flags) {
      if (dir === '~/posts') { printPosts(); return; }
      if (dir === '~/gallery') { printGallery(); return; }

      var entries = rootEntries(flags);

      if (flags.indexOf('l') !== -1) {
        for (var i = 0; i < entries.length; i++) {
          appendRich([
            entries[i].perm + '  lycat475  ',
            { text: entries[i].name, cls: entries[i].cls, cmd: entries[i].cmd }
          ]);
        }
        return;
      }

      var parts = [];
      for (var j = 0; j < entries.length; j++) {
        if (j) parts.push('  ');
        parts.push({ text: entries[j].name, cls: entries[j].cls, cmd: entries[j].cmd });
      }
      appendRich(parts);
    }

    function printLs(rawArgs, presetFlags) {
      var flags = presetFlags || '';
      var pathArg = '';
      var tokens = String(rawArgs == null ? '' : rawArgs).trim().split(/\s+/);
      for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        if (!tok) continue;
        if (tok.charAt(0) === '-' && tok.length > 1) flags += tok.slice(1).toLowerCase();
        else if (!pathArg) pathArg = tok;
      }

      if (!pathArg) { listDir(cwd, flags); return; }

      var dir = normalizeDir(pathArg, cwd);
      if (dir) { listDir(dir, flags); return; }

      var leaf = pathArg.replace(/^~?\//, '').replace(/^\.\//, '').replace(/\/+$/, '');
      if (TERM_ROOT_FILES.indexOf(leaf) !== -1) {
        printFile(leaf, flags.indexOf('l') !== -1);
        return;
      }

      appendLine('ls: cannot access \'' + pathArg + '\': No such file or directory', 'is-muted');
    }

    function doCd(raw) {
      var target = String(raw == null ? '' : raw).trim();
      var next = normalizeDir(target || '~', cwd);
      if (!next) {
        appendLine('cd: no such file or directory: ' + (target || '~'), 'is-muted');
        return;
      }
      cwd = next;
      syncPath();
    }

    function articleAt(key) {
      var list = listPosts();
      var k = String(key == null ? '' : key).trim();
      if (!list.length || !k) return null;
      if (/^\d+$/.test(k)) {
        var n = parseInt(k, 10);
        return n >= 1 && n <= list.length ? list[n - 1] : null;
      }
      var low = k.toLowerCase();
      for (var i = 0; i < list.length; i++) {
        if (String((list[i] || {}).title || '').toLowerCase().indexOf(low) !== -1) return list[i];
      }
      return null;
    }

    function printArticle(item) {
      appendLine(String(item.title || ''), 'is-accent');
      if (item.date) appendLine(String(item.date));
      if (item.desc) appendLine(String(item.desc));
      if (item.url) appendRich(['打开 → ', { text: String(item.url), href: item.url }]);
    }

    function searchPosts(query) {
      var q = String(query == null ? '' : query).trim().toLowerCase();
      var list = listPosts();
      var hits = [];
      if (!q) return hits;
      for (var i = 0; i < list.length; i++) {
        var p = list[i] || {};
        var hay = String(p.title || '') + '\n' + String(p.desc || '');
        if (hay.toLowerCase().indexOf(q) !== -1) hits.push(p);
      }
      return hits;
    }

    function searchText(query) {
      var hits = searchPosts(query);
      var out = [];
      for (var i = 0; i < hits.length; i++) {
        out.push(String(hits[i].date || '') + '  ' + String(hits[i].title || '') + '  ' + String(hits[i].url || ''));
      }
      return out.join('\n');
    }

    function printSearch(query) {
      var q = String(query == null ? '' : query).trim();
      if (!q) { appendLine('search: 用法 search <关键词>', 'is-muted'); return false; }
      var hits = searchPosts(q);
      if (!hits.length) { appendLine('search: 没有匹配「' + q + '」的文章', 'is-muted'); return true; }
      for (var i = 0; i < hits.length; i++) {
        var p = hits[i] || {};
        appendRich([
          String(p.date || '') + '  ',
          { text: String(p.title || ''), href: p.url },
          p.desc ? '  ' + String(p.desc) : ''
        ]);
      }
      return true;
    }

    function printTree() {
      appendLine('~', 'is-path');
      var list = listPosts();
      appendRich([{ text: '├── ', cls: 'term-muted' }, { text: 'posts/', cls: 'term-dir', cmd: 'cd posts && ls' }]);
      for (var i = 0; i < list.length; i++) {
        var p = list[i] || {};
        appendRich([
          { text: '│   ├── ', cls: 'term-muted' },
          { text: termPad2(i + 1) + '  ' + String(p.title || ''), cmd: 'cat ' + (i + 1) }
        ]);
      }
      appendRich([
        { text: '├── ', cls: 'term-muted' },
        { text: 'gallery/', cls: 'term-dir', cmd: 'cd gallery && ls' },
        { text: '  (' + countPhotos() + ' photos)', cls: 'term-muted' }
      ]);
      appendRich([{ text: '├── ', cls: 'term-muted' }, { text: 'about.md', cmd: 'cat about.md' }]);
      appendRich([{ text: '├── ', cls: 'term-muted' }, { text: 'now.toml', cmd: 'cat now.toml' }]);
      appendRich([{ text: '├── ', cls: 'term-muted' }, { text: 'links.toml', cmd: 'cat links.toml' }]);
      appendRich([{ text: '└── ', cls: 'term-muted' }, { text: '.flag', cls: 'term-accent', cmd: 'cat .flag' }]);
    }

    function treeText() {
      var list = listPosts();
      var out = ['~', '├── posts/'];
      for (var i = 0; i < list.length; i++) {
        var p = list[i] || {};
        out.push('│   ├── ' + termPad2(i + 1) + '  ' + String(p.title || ''));
      }
      out.push('├── gallery/  (' + countPhotos() + ' photos)');
      out.push('├── about.md');
      out.push('├── now.toml');
      out.push('├── links.toml');
      out.push('└── .flag');
      return out.join('\n');
    }

    function printUptime() {
      var secs = Math.max(0, Math.floor((Date.now() - bootTime.getTime()) / 1000));
      var h = Math.floor(secs / 3600);
      var m = Math.floor((secs % 3600) / 60);
      var s = secs % 60;
      appendLine('up ' + termPad2(h) + ':' + termPad2(m) + ':' + termPad2(s) + ', 1 user, load average: 0.00 0.00 0.00');
      var links = Array.isArray(data.links) ? data.links.length : 0;
      appendLine(termPad2(countPosts()) + ' 篇文章 · ' + termPad2(countPhotos()) + ' 张照片 · ' + termPad2(links) + ' 个友链', 'is-muted');
    }

    function printHistory(rest) {
      var arg = String(rest == null ? '' : rest).trim().toLowerCase();
      if (arg === '-c') {
        history = [];
        histIdx = -1;
        histDraft = '';
        saveHistory();
        appendLine('history: cleared', 'is-muted');
        return;
      }
      if (arg) { appendLine('history: 用法 history [-c]', 'is-muted'); return; }
      if (!history.length) { appendLine('history: 暂无历史', 'is-muted'); return; }
      for (var i = 0; i < history.length; i++) {
        appendRich([String(i + 1) + '  ', { text: history[i], cmd: history[i] }]);
      }
    }

    function doCat(raw) {
      var file = String(raw == null ? '' : raw).trim();
      if (!file) { appendLine('cat: missing operand', 'is-muted'); return false; }
      var key = file.replace(/^\.\//, '');
      if (key === '.flag' || key === 'flag') { return printFlag() !== false; }
      if (key === 'about.md') { printAbout(); return true; }
      if (key === 'now.toml') { printNow(); return true; }
      if (key === 'links.toml') { printLinks(); return true; }
      var item = articleAt(key);
      if (item) { printArticle(item); return true; }
      appendLine('cat: ' + file + ': No such file or directory', 'is-muted');
      return false;
    }

    function printFlag() {
      var b64 = String(data.flagB64 == null ? '' : data.flagB64).trim();
      if (!b64) { appendLine('cat: .flag: Permission denied', 'is-muted'); return false; }
      appendLine(b64, 'is-accent');
      appendLine('hint: cat .flag | base64 -d', 'is-muted');
      appendLine('      base64 -d ' + b64, 'is-muted');
      appendLine('      decode ' + b64, 'is-muted');
      return true;
    }

    function printAbout() {
      if (data.author) appendLine(String(data.author), 'is-accent');
      if (data.intro) appendLine(String(data.intro));
      appendLine(termPad2(countPosts()) + ' 篇文章 / ' + termPad2(countPhotos()) + ' 张照片');
      if (data.github) appendRich(['GitHub  ', { text: String(data.github), href: data.github }], 'is-muted');
    }

    function printNow() {
      var now = Array.isArray(data.now) ? data.now : [];
      if (!now.length) { appendLine('now.toml 暂无内容（在 data/now.toml 添加）', 'is-muted'); return; }
      for (var i = 0; i < now.length; i++) {
        var ni = now[i] || {};
        appendLine(String(ni.date || '') + '  ' + String(ni.text || ''));
      }
    }

    function printLinks() {
      var links = Array.isArray(data.links) ? data.links : [];
      if (!links.length) { appendLine('links.toml 暂无友链（在 data/links.toml 添加）', 'is-muted'); return; }
      for (var i = 0; i < links.length; i++) {
        var li = links[i] || {};
        appendRich([
          { text: String(li.name || li.url || ''), href: li.url },
          li.note ? '  ' + String(li.note) : ''
        ]);
      }
    }

    function neoRow(key, value) {
      var row = document.createElement('p');
      row.className = 'term-neo-row';
      var k = document.createElement('span');
      k.className = 'term-neo-key';
      k.textContent = key;
      row.appendChild(k);
      row.appendChild(document.createTextNode(': ' + value));
      return row;
    }

    var NEO_ART_PIXELS = [
      '.............rrrr....kkk..rrrrrr....',
      '..............rr.mmmm.kkr......rr...',
      '.............mmmmmmmmmmkr....rrrr...',
      '...........mmmmmmmmmmmmnmmrrrr......',
      '.zz.......mmmnmmmmmnmmmmmmmnm.......',
      'z..z.....mmmnmmmmmnmmmmbmmmmmm......',
      '.zz.....mmmhhhhhhhhhhmbbbmmnmm......',
      '........mhhhhhhhhhhhhhbbbmmnmm......',
      '...z...hhhhhhhhhhhhhhhhhbbmmnm......',
      '..z.z..hhhhhhhhhhhhhhhhhhhmmnm......',
      '...z..hhhhhhhhhhhhhhhhhhhhhmmm......',
      '.....hhhhhhhhdhhhhhhhhhhhhhhm.......',
      '....zhhhhhhsshhhhhhhhhhhhhhhd.......',
      '.....hhhhhssshhhhhhshhhhhhhhh.......',
      '.....hhhhsssshhhhhhssshhhhhhh.......',
      '.....hhhhssssshhhhssssshhhhhh.......',
      '.....hhhhseeeeshhsseeeehhhhhh.......',
      '.....hhhhsssssssssssssshhhhhhh......',
      '.....hhhhsuussssssssuushhhhhhh......',
      '......hhhsssssssssssssshhhhhhh......',
      '......hhhsssssppppssssshhhhhhh......',
      '......hhhsssssssspssssshhhhhhh......',
      '.......hhhhssssssssssshhhhhhh.......',
      '.......hhhhhhhssggggghhhhhhhh.......',
      '.......hhhhhwwggggggwwhhhhhhh.......',
      '.......hhhhhwwgggggwwwhhhhhhh.......',
      '.......hhhhcwwgggggwwchhhhhh........',
      '......dhhhhccwwgggwwccchhhhd........',
      '......chhhhccwwwgwwwccchhhhcc.......'
    ];

    function buildNeoArt() {
      var art = document.createElement('div');
      art.className = 'term-neo-art';
      art.setAttribute('role', 'img');
      art.setAttribute('aria-label', 'lycat475 像素头像');
      for (var r = 0; r < NEO_ART_PIXELS.length; r++) {
        var row = NEO_ART_PIXELS[r];
        for (var c = 0; c < row.length; c++) {
          var ch = row.charAt(c);
          var px = document.createElement('span');
          if (ch !== '.') px.className = 'px-' + ch;
          art.appendChild(px);
        }
      }
      return art;
    }

    function printNeofetch() {
      var neo = document.createElement('div');
      neo.className = 'term-neo';

      neo.appendChild(buildNeoArt());

      var info = document.createElement('div');
      info.className = 'term-neo-info';

      var head = document.createElement('p');
      head.className = 'term-neo-row';
      var user = document.createElement('span');
      user.className = 'term-neo-key';
      user.textContent = 'lycat475@blog';
      head.appendChild(user);
      info.appendChild(head);

      info.appendChild(neoRow('OS', 'Hugo Static'));
      info.appendChild(neoRow('Theme', (PALETTE_EN[currentPalette()] || 'Slate Blue') + ' / ' + (themeCurrent === 'dark' ? 'Dark' : 'Light')));
      info.appendChild(neoRow('Shell', 'zsh (web)'));
      info.appendChild(neoRow('Posts', termPad2(countPosts())));
      info.appendChild(neoRow('Photos', termPad2(countPhotos())));

      var swatches = document.createElement('div');
      swatches.className = 'term-neo-swatches';
      for (var i = 1; i <= 5; i++) {
        var sw = document.createElement('span');
        sw.className = 'term-swatch sw-' + i;
        sw.setAttribute('aria-hidden', 'true');
        swatches.appendChild(sw);
      }
      info.appendChild(swatches);
      neo.appendChild(info);
      commit(neo);
    }

    function unknown(name) {
      appendLine(termUnknownMessage(name), 'is-muted');
    }

    function parseTermCommand(text) {
      var t = String(text == null ? '' : text).trim();
      var m = t.match(/^(\S+)(?:\s+([\s\S]*))?$/);
      return {
        name: (m && m[1] ? m[1] : t).toLowerCase(),
        rest: (m && m[2] ? m[2] : '').trim()
      };
    }

    function flagText() {
      return String(data.flagB64 == null ? '' : data.flagB64).trim();
    }

    function aboutText() {
      var out = [];
      if (data.author) out.push(String(data.author));
      if (data.intro) out.push(String(data.intro));
      out.push(termPad2(countPosts()) + ' 篇文章 / ' + termPad2(countPhotos()) + ' 张照片');
      if (data.github) out.push('GitHub  ' + String(data.github));
      return out.join('\n');
    }

    function nowText() {
      var now = Array.isArray(data.now) ? data.now : [];
      var out = [];
      for (var i = 0; i < now.length; i++) {
        var ni = now[i] || {};
        out.push(String(ni.date || '') + '  ' + String(ni.text || ''));
      }
      return out.join('\n');
    }

    function linksText() {
      var links = Array.isArray(data.links) ? data.links : [];
      var out = [];
      for (var i = 0; i < links.length; i++) {
        var li = links[i] || {};
        out.push(String(li.name || li.url || '') + (li.note ? '  ' + String(li.note) : ''));
      }
      return out.join('\n');
    }

    function articleText(item) {
      var out = [];
      if (item.title) out.push(String(item.title));
      if (item.date) out.push(String(item.date));
      if (item.desc) out.push(String(item.desc));
      if (item.url) out.push('打开 → ' + String(item.url));
      return out.join('\n');
    }

    function dirText(dir, flags) {
      flags = String(flags || '');
      var out = [];
      var i;

      if (dir === '~/posts') {
        var list = listPosts();
        for (i = 0; i < list.length; i++) {
          var p = list[i] || {};
          out.push(termPad2(i + 1) + '  ' + String(p.date || '') + '  ' + String(p.title || ''));
        }
        return out.join('\n');
      }
      if (dir === '~/gallery') return '共 ' + countPhotos() + ' 张照片  /gallery/';

      var entries = rootEntries(flags);
      for (i = 0; i < entries.length; i++) {
        if (flags.indexOf('l') !== -1) out.push(entries[i].perm + '  lycat475  ' + entries[i].name);
        else out.push(entries[i].name);
      }
      return out.join('\n');
    }

    function lsText(rawArgs, presetFlags) {
      var flags = String(presetFlags || '');
      var pathArg = '';
      var tokens = String(rawArgs == null ? '' : rawArgs).trim().split(/\s+/);
      for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        if (!tok) continue;
        if (tok.charAt(0) === '-' && tok.length > 1) flags += tok.slice(1).toLowerCase();
        else if (!pathArg) pathArg = tok;
      }

      var dir = pathArg ? normalizeDir(pathArg, cwd) : cwd;
      if (dir) return dirText(dir, flags);

      var leaf = pathArg.replace(/^~?\//, '').replace(/^\.\//, '').replace(/\/+$/, '');
      if (TERM_ROOT_FILES.indexOf(leaf) !== -1) return leaf;

      appendLine('ls: cannot access \'' + pathArg + '\': No such file or directory', 'is-muted');
      return null;
    }

    /* 管道第一段：只把 stdout 拿到手，不直接写屏幕 */
    var PIPE_MAX = 65536;

    function pipeTooLarge() {
      appendLine('output too large (>64KB)', 'is-muted');
      return null;
    }

    function captureSource(name, rest) {
      var n = String(name == null ? '' : name).toLowerCase();
      var args = String(rest == null ? '' : rest).trim();

      if (n === 'cat') {
        var file = args.replace(/^\.\//, '');
        if (!file) { appendLine('cat: missing operand', 'is-muted'); return null; }
        if (file === '.flag' || file === 'flag') {
          var b64 = flagText();
          if (!b64) { appendLine('cat: .flag: Permission denied', 'is-muted'); return null; }
          return b64;
        }
        if (file === 'about.md') return aboutText();
        if (file === 'now.toml') return nowText();
        if (file === 'links.toml') return linksText();
        var item = articleAt(file);
        if (item) return articleText(item);
        appendLine('cat: ' + args + ': No such file or directory', 'is-muted');
        return null;
      }

      if (n === 'flag') {
        var flag = flagText();
        if (!flag) { appendLine('cat: .flag: Permission denied', 'is-muted'); return null; }
        return flag;
      }
      if (n === 'whoami') return aboutText();
      if (n === 'now') return nowText();
      if (n === 'links') return linksText();
      if (n === 'ls') return lsText(args, '');
      if (n === 'll') return lsText(args, 'la');
      if (n === 'pwd') return PWD[cwd] || PWD['~'];
      if (n === 'id') return 'uid=475(lycat475) gid=475(ctfer) groups=475(ctfer),100(photo)';
      if (n === 'uname') return 'Hugo-Static lycat475.com #1 SMP WebSec x86_64 Static/Paper';
      if (n === 'date') return new Date().toString();
      if (n === 'echo') return args;
      if (n === 'tree') return treeText();
      if (n === 'search' || n === 'find') return searchText(args);
      if (n === 'url') {
        var urlDec = /^(?:-d|--decode)(?:\s+|$)/i.test(args);
        var urlTxt = args.replace(/^(?:-d|--decode)(?:\s+|$)/i, '').trim();
        if (urlDec) {
          var ud = termUrlDecode(urlTxt);
          if (ud == null) { appendLine('invalid url encoding', 'is-muted'); return null; }
          return ud;
        }
        return encodeURIComponent(urlTxt);
      }
      if (n === 'bin') {
        var binDec = /^(?:-d|--decode)(?:\s+|$)/i.test(args);
        var binTxt = args.replace(/^(?:-d|--decode)(?:\s+|$)/i, '').trim();
        if (binDec) {
          var bd = termFromBin(binTxt);
          if (bd == null) { appendLine('invalid binary', 'is-muted'); return null; }
          return bd;
        }
        return termToBin(binTxt);
      }

      appendLine(termUnknownMessage(n), 'is-muted');
      return null;
    }

    /* 管道后续段：拿到 stdin，返回 { text, decoded } */
    function applyFilter(name, rest, stdin) {
      var n = String(name == null ? '' : name).toLowerCase();
      var args = String(rest == null ? '' : rest).trim();
      var input = String(stdin == null ? '' : stdin);
      var wantsDecode = /^(?:-d|--decode)(?:\s+|$)/i.test(args);
      var argRest = args.replace(/^(?:-d|--decode)(?:\s+|$)/i, '').trim();

      if (n === 'base64') {
        if (wantsDecode) {
          var dec = termDecodeBase64(argRest || input);
          if (dec == null) { appendLine('invalid base64', 'is-muted'); return null; }
          return { text: dec, decoded: true };
        }
        var b64 = termEncodeBase64(input);
        if (b64.length > PIPE_MAX) return pipeTooLarge();
        return { text: b64, decoded: false };
      }

      if (n === 'decode') {
        var dd = termDecodeBase64(argRest || input);
        if (dd == null) { appendLine('invalid base64', 'is-muted'); return null; }
        return { text: dd, decoded: true };
      }

      if (n === 'hex' || n === 'xxd') {
        if (wantsDecode) {
          var hd = termFromHex(argRest || input);
          if (hd == null) { appendLine('invalid hex', 'is-muted'); return null; }
          return { text: hd, decoded: true };
        }
        var hexOut = termToHex(input);
        if (hexOut.length > PIPE_MAX) return pipeTooLarge();
        return { text: hexOut, decoded: false };
      }

      if (n === 'rot13') return { text: termRot13(input), decoded: false };

      if (n === 'rev') {
        var revLines = input.split('\n');
        for (var ri = 0; ri < revLines.length; ri++) {
          revLines[ri] = revLines[ri].split('').reverse().join('');
        }
        return { text: revLines.join('\n'), decoded: false };
      }

      if (n === 'head' || n === 'tail') {
        var count = 10;
        var numMatch = args.match(/(\d+)/);
        if (numMatch) count = Math.max(0, parseInt(numMatch[1], 10));
        var rows = input === '' ? [] : input.replace(/\n$/, '').split('\n');
        var picked = n === 'head' ? rows.slice(0, count) : rows.slice(Math.max(0, rows.length - count));
        return { text: picked.join('\n'), decoded: false };
      }

      if (n === 'sort') {
        var sortRows = input === '' ? [] : input.replace(/\n$/, '').split('\n');
        sortRows.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
        if (/^-r(?:\s+|$)/.test(args)) sortRows.reverse();
        return { text: sortRows.join('\n'), decoded: false };
      }

      if (n === 'uniq') {
        var uniqRows = input === '' ? [] : input.replace(/\n$/, '').split('\n');
        var lastRow = null;
        var uniqOut = [];
        for (var ui = 0; ui < uniqRows.length; ui++) {
          if (ui === 0 || uniqRows[ui] !== lastRow) uniqOut.push(uniqRows[ui]);
          lastRow = uniqRows[ui];
        }
        return { text: uniqOut.join('\n'), decoded: false };
      }

      if (n === 'url') {
        if (wantsDecode) {
          var urlDecoded = termUrlDecode(argRest || input);
          if (urlDecoded == null) { appendLine('invalid url encoding', 'is-muted'); return null; }
          return { text: urlDecoded, decoded: true };
        }
        var urlOut = encodeURIComponent(input);
        if (urlOut.length > PIPE_MAX) return pipeTooLarge();
        return { text: urlOut, decoded: false };
      }

      if (n === 'bin') {
        if (wantsDecode) {
          var binDecoded = termFromBin(argRest || input);
          if (binDecoded == null) { appendLine('invalid binary', 'is-muted'); return null; }
          return { text: binDecoded, decoded: true };
        }
        var binOut = termToBin(input);
        if (binOut.length > PIPE_MAX) return pipeTooLarge();
        return { text: binOut, decoded: false };
      }

      if (n === 'grep') {
        var insensitive = false;
        var pat = args;
        if (/^-i(?:\s+|$)/i.test(pat)) {
          insensitive = true;
          pat = pat.replace(/^-i(?:\s+|$)/i, '').trim();
        }
        pat = pat.replace(/^['"]|['"]$/g, '');
        if (!pat) { appendLine('grep: missing pattern', 'is-muted'); return null; }
        var lines = input.split('\n');
        var hits = [];
        for (var i = 0; i < lines.length; i++) {
          var hay = insensitive ? lines[i].toLowerCase() : lines[i];
          var needle = insensitive ? pat.toLowerCase() : pat;
          if (hay.indexOf(needle) !== -1) hits.push(lines[i]);
        }
        return { text: hits.join('\n'), decoded: false };
      }

      if (n === 'wc') {
        if (/^-l(?:\s+|$)/.test(args)) {
          var lns = input === '' ? [] : input.replace(/\n$/, '').split('\n');
          return { text: String(lns.length), decoded: false };
        }
        var lns2 = input === '' ? [] : input.replace(/\n$/, '').split('\n');
        var words = input.trim() ? input.trim().split(/\s+/).length : 0;
        return { text: lns2.length + ' ' + words + ' ' + termUtf8Bytes(input).length, decoded: false };
      }

      appendLine(termUnknownMessage(n), 'is-muted');
      return null;
    }

    function printStdout(text, accent) {
      var s = String(text == null ? '' : text);
      if (!s) return;
      var lines = s.split('\n');
      if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
      for (var i = 0; i < lines.length; i++) appendLine(lines[i], accent ? 'is-accent' : '');
    }

    /* 一段（&& 拆开后的一部分）：有 | 走管道，没有 | 走单条命令 */
    function execSegment(seg) {
      var text = String(seg == null ? '' : seg).trim();
      if (!text) return true;

      var stages = text.split('|');
      if (stages.length > 1) {
        var first = parseTermCommand(stages[0]);
        var out = captureSource(first.name, first.rest);
        if (out == null) return false;
        if (String(out).length > PIPE_MAX) { pipeTooLarge(); return false; }

        var decoded = false;
        for (var i = 1; i < stages.length; i++) {
          var st = parseTermCommand(stages[i]);
          var res = applyFilter(st.name, st.rest, out);
          if (res == null) return false;
          out = res.text;
          if (String(out).length > PIPE_MAX) { pipeTooLarge(); return false; }
          decoded = !!res.decoded;
        }
        printStdout(out, decoded);
        return true;
      }

      var one = parseTermCommand(text);
      return execSingle(one.name, one.rest);
    }

    function execSingle(name, rest) {
      var ok = true;
      var i;
      var posts;

      switch (name) {
        case 'help':
        case '?':
          appendLine('导航 / 文件', 'is-accent');
          appendLine('  ls [-la]   cd [dir]   pwd   cat <file>   tree   open <n|关键词>', 'is-muted');
          appendLine('  search <关键词>   find <关键词>   history [-c]   uptime', 'is-muted');
          appendLine('站点', 'is-accent');
          appendLine('  whoami  id  uname  now  links  gallery  about  neofetch', 'is-muted');
          appendLine('编码 / 文本', 'is-accent');
          appendLine('  decode <b64>  base64 [-d]  hex [-d]  url [-d]  bin [-d]  rot13', 'is-muted');
          appendLine('  grep [-i] <pat>  wc [-l]  rev  head/tail [-n N]  sort  uniq', 'is-muted');
          appendLine('外观 / 工具', 'is-accent');
          appendLine('  theme [dark|light]  palette [warm|celadon|slate]  echo  date  clear', 'is-muted');
          appendLine('快捷键：↑/↓ 历史 · Tab 补全 · ^L 清屏 · ^U/^W/^A/^E 行编辑 · !! 重跑', 'is-muted');
          appendLine('提示：支持管道 | 与 &&，试试 cat .flag | base64 -d', 'is-muted');
          break;

        case 'ls':
          printLs(rest, '');
          break;

        case 'll':
          printLs(rest, 'la');
          break;

        case 'cd':
          doCd(rest);
          break;

        case 'pwd':
          appendLine(PWD[cwd] || PWD['~']);
          break;

        case 'cat':
          ok = doCat(rest) !== false;
          break;

        case 'open':
          posts = listPosts();
          var target = null;
          if (rest) {
            if (/^\d+$/.test(rest)) {
              var n = parseInt(rest, 10);
              if (n >= 1 && n <= posts.length) target = posts[n - 1];
            } else {
              var kw = rest.toLowerCase();
              for (i = 0; i < posts.length; i++) {
                if (String((posts[i] || {}).title || '').toLowerCase().indexOf(kw) !== -1) {
                  target = posts[i];
                  break;
                }
              }
            }
          }
          if (!target || !termSafeHref(target.url)) { appendLine('not found', 'is-muted'); ok = false; }
          else navigate(target.url);
          break;

        case 'tree':
          printTree();
          break;

        case 'search':
        case 'find':
          ok = printSearch(rest);
          break;

        case 'history':
          printHistory(rest);
          break;

        case 'uptime':
          printUptime();
          break;

        case 'gallery':
          navigate('/gallery/');
          break;

        case 'about':
          navigate('/about/');
          break;

        case 'now':
          printNow();
          break;

        case 'links':
          printLinks();
          break;

        case 'neofetch':
          printNeofetch();
          break;

        case 'theme':
          var curTheme = themeCurrent === 'dark' ? 'dark' : 'light';
          var wantTheme = rest.toLowerCase();
          if (wantTheme && wantTheme !== 'dark' && wantTheme !== 'light') { appendLine('not found', 'is-muted'); ok = false; break; }
          var nextTheme = wantTheme || (curTheme === 'dark' ? 'light' : 'dark');
          if (nextTheme !== curTheme) {
            var tbtn = document.querySelector('.theme-toggle');
            if (tbtn) tbtn.click();   // 复用圆形扩散 View Transition
            else applyTheme(nextTheme);
          }
          appendLine('Theme: ' + (nextTheme === 'dark' ? 'Dark' : 'Light'), 'is-muted');
          break;

        case 'palette':
          var curPalette = PALETTE_ORDER.indexOf(paletteCurrent) === -1 ? 'slate' : paletteCurrent;
          var wantPalette = rest.toLowerCase();
          if (wantPalette === 'terracotta') wantPalette = 'warm';
          else if (wantPalette === 'slate-blue' || wantPalette === 'blue') wantPalette = 'slate';
          if (wantPalette && PALETTE_ORDER.indexOf(wantPalette) === -1) { appendLine('not found', 'is-muted'); ok = false; break; }
          var nextPalette = wantPalette || PALETTE_ORDER[(PALETTE_ORDER.indexOf(curPalette) + 1) % PALETTE_ORDER.length];
          if (nextPalette !== curPalette) {
            var pbtn = document.querySelector('.palette-toggle');
            var pnext = PALETTE_ORDER[(PALETTE_ORDER.indexOf(curPalette) + 1) % PALETTE_ORDER.length];
            if (pbtn && nextPalette === pnext) pbtn.click();   // 恰好是下一套：走圆形扩散
            else applyPalette(nextPalette);
          }
          appendLine('Palette: ' + (PALETTE_EN[nextPalette] || 'Slate Blue'), 'is-muted');
          break;

        case 'whoami':
          appendLine(String(data.author || 'lycat475'), 'is-accent');
          if (data.intro) appendLine(String(data.intro));
          appendLine(termPad2(countPosts()) + ' 篇文章 / ' + termPad2(countPhotos()) + ' 张照片');
          if (data.github) appendRich(['GitHub  ', { text: String(data.github), href: data.github }], 'is-muted');
          break;

        case 'id':
          appendLine('uid=475(lycat475) gid=475(ctfer) groups=475(ctfer),100(photo)');
          break;

        case 'uname':
          appendLine('Hugo-Static lycat475.com #1 SMP WebSec x86_64 Static/Paper');
          break;

        case 'date':
          appendLine(new Date().toString());
          break;

        case 'echo':
          appendLine(rest);
          break;

        case 'flag':
          ok = printFlag() !== false;
          break;

        case 'posts':
          printPosts();
          break;

        case 'decode':
          var decoded = termDecodeBase64(rest);
          if (decoded == null) { appendLine('invalid base64', 'is-muted'); ok = false; }
          else appendLine(decoded, 'is-accent');
          break;

        case 'base64':
          var b64decode = /^(?:-d|--decode)(?:\s+|$)/i.test(rest);
          var b64arg = rest.replace(/^(?:-d|--decode)(?:\s+|$)/i, '').trim();
          if (b64decode) {
            var dec = termDecodeBase64(b64arg);
            if (dec == null) { appendLine('invalid base64', 'is-muted'); ok = false; }
            else appendLine(dec, 'is-accent');
          } else {
            appendLine(termEncodeBase64(rest));
          }
          break;

        case 'hex':
          var hexDecode = /^(?:-d|--decode)(?:\s+|$)/i.test(rest);
          var hexArg = rest.replace(/^(?:-d|--decode)(?:\s+|$)/i, '').trim();
          if (hexDecode) {
            var hd = termFromHex(hexArg);
            if (hd == null) { appendLine('invalid hex', 'is-muted'); ok = false; }
            else appendLine(hd, 'is-accent');
          } else {
            appendLine(termToHex(rest));
          }
          break;

        case 'url':
          var urlDecode = /^(?:-d|--decode)(?:\s+|$)/i.test(rest);
          var urlArg = rest.replace(/^(?:-d|--decode)(?:\s+|$)/i, '').trim();
          if (urlDecode) {
            var urlOut = termUrlDecode(urlArg);
            if (urlOut == null) { appendLine('invalid url encoding', 'is-muted'); ok = false; }
            else appendLine(urlOut, 'is-accent');
          } else {
            appendLine(encodeURIComponent(rest));
          }
          break;

        case 'bin':
          var binDecode = /^(?:-d|--decode)(?:\s+|$)/i.test(rest);
          var binArg = rest.replace(/^(?:-d|--decode)(?:\s+|$)/i, '').trim();
          if (binDecode) {
            var binOut = termFromBin(binArg);
            if (binOut == null) { appendLine('invalid binary', 'is-muted'); ok = false; }
            else appendLine(binOut, 'is-accent');
          } else {
            appendLine(termToBin(rest));
          }
          break;

        case 'rot13':
          appendLine(termRot13(rest));
          break;

        case 'grep':
        case 'wc':
        case 'rev':
        case 'head':
        case 'tail':
        case 'sort':
        case 'uniq':
          appendLine(name + ': 需要在管道里使用，如 cat about.md | ' + name, 'is-muted');
          ok = false;
          break;

        case 'clear':
        case 'cls':
          clearLog();
          break;

        default:
          unknown(name);
          ok = false;
      }

      return ok;
    }

    function expandHistoryLine(line) {
      if (line === '!!') {
        if (!history.length) return { err: 'zsh: event not found: !!' };
        return { text: history[history.length - 1] };
      }
      var m = line.match(/^!(\d+)$/);
      if (m) {
        var n = parseInt(m[1], 10);
        if (n < 1 || n > history.length) return { err: 'zsh: event not found: ' + line };
        return { text: history[n - 1] };
      }
      return { text: line };
    }

    function run(raw) {
      var line = String(raw == null ? '' : raw).trim();
      if (!line) return;

      /* 真终端清屏：不留命令回显，直接露出干净顶部 */
      if (line === 'clear' || line === 'cls') {
        histIdx = -1;
        histDraft = '';
        tabSession = null;
        clearLog();
        return;
      }

      var expanded = expandHistoryLine(line);
      if (expanded.err) {
        echoCommand(line);
        appendLine(expanded.err, 'is-muted');
        return;
      }

      var cmd = String(expanded.text == null ? '' : expanded.text);
      if (!cmd) return;
      if (cmd !== line) {
        echoCommand(line);
        echoCommand(cmd);
      } else {
        echoCommand(line);
      }

      rememberCommand(cmd);
      histIdx = -1;
      histDraft = '';
      tabSession = null;

      var segments = cmd.split(/\s*&&\s*/);
      for (var s = 0; s < segments.length; s++) {
        if (!segments[s].trim()) continue;
        if (execSegment(segments[s]) === false) break;
      }
    }

    function caretEnd() {
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) {}
    }

    /* Tab：首词补命令；带空格时补路径参数（cat / cd / ls）。
       多候选先补到公共前缀，再按 Tab 列出候选并循环填入。 */
    function termCommonPrefix(list) {
      if (!list.length) return '';
      var s = String(list[0]);
      for (var i = 1; i < list.length; i++) {
        var j = 0;
        var other = String(list[i]);
        while (j < s.length && j < other.length && s.charAt(j).toLowerCase() === other.charAt(j).toLowerCase()) j++;
        s = s.slice(0, j);
        if (!s) break;
      }
      return s;
    }

    function printCandidates(list) {
      appendLine(list.join('   '), 'is-muted');
    }

    function complete() {
      var val = input.value;
      var pipe = val.lastIndexOf('|');
      var base = pipe === -1 ? '' : val.slice(0, pipe + 1);
      var scope = pipe === -1 ? val : val.slice(pipe + 1);
      var leadMatch = scope.match(/^\s*/);
      var lead = leadMatch ? leadMatch[0] : '';
      var body = scope.slice(lead.length);
      var prefix = base + lead;
      var cut = body.lastIndexOf(' ');
      var head = prefix;
      var frag = body;
      var pool = [];

      if (cut === -1) {
        pool = pipe === -1 ? TERM_COMMANDS : TERM_PIPE_COMMANDS;
      } else {
        head = prefix + body.slice(0, cut + 1);
        frag = body.slice(cut + 1);
        var cmd = body.slice(0, body.indexOf(' ')).toLowerCase();
        if (pipe !== -1) {
          pool = (frag.charAt(0) === '-' && (cmd === 'base64' || cmd === 'hex' || cmd === 'xxd' || cmd === 'url' || cmd === 'bin'))
            ? ['-d', '--decode']
            : [];
        } else if (cmd === 'cd') {
          pool = ['~', '..', 'posts/', 'gallery/'];
        } else if (cmd === 'cat' || cmd === 'open') {
          if (cwd === '~/posts') {
            var list = listPosts();
            pool = [];
            for (var n = 1; n <= list.length; n++) pool.push(String(n));
          } else {
            pool = TERM_ROOT_FILES;
          }
        } else if (cmd === 'ls' || cmd === 'll') {
          pool = frag.charAt(0) === '-' ? ['-la', '-al', '-l', '-a'] : TERM_DIRS.concat(TERM_ROOT_FILES);
        } else if (cmd === 'theme') {
          pool = ['dark', 'light'];
        } else if (cmd === 'palette') {
          pool = ['warm', 'celadon', 'slate'];
        }
      }

      if (!pool.length) return;
      var low = frag.toLowerCase();
      var matches = [];
      for (var i = 0; i < pool.length; i++) {
        var cand = String(pool[i]);
        if (cand.toLowerCase().indexOf(low) === 0 && cand !== frag) matches.push(cand);
      }
      if (!matches.length) return;

      if (tabSession && tabSession.head === head && val.slice(0, head.length) === head) {
        if (!tabSession.printed) {
          printCandidates(tabSession.matches);
          tabSession.printed = true;
        }
        tabSession.idx = (tabSession.idx + 1) % tabSession.matches.length;
        input.value = head + tabSession.matches[tabSession.idx];
        caretEnd();
        return;
      }

      if (matches.length === 1) {
        input.value = head + matches[0];
        caretEnd();
        tabSession = null;
        return;
      }

      var common = termCommonPrefix(matches);
      if (common.length > frag.length) {
        input.value = head + common;
        caretEnd();
        tabSession = { head: head, frag: common, matches: matches, idx: -1, printed: false };
        return;
      }

      printCandidates(matches);
      tabSession = { head: head, frag: matches[0], matches: matches, idx: 0, printed: true };
      input.value = head + matches[0];
      caretEnd();
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var value = input.value;
      input.value = '';
      run(value);
      try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); }
    });

    input.addEventListener('input', function () {
      histIdx = -1;
      tabSession = null;
    });

    function stepHistory(dir) {
      if (dir < 0) {
        if (!history.length) return;
        if (histIdx === -1) {
          histDraft = input.value;
          histIdx = history.length - 1;
        } else if (histIdx > 0) {
          histIdx--;
        }
        input.value = history[histIdx];
      } else {
        if (histIdx === -1) return;
        if (histIdx < history.length - 1) {
          histIdx++;
          input.value = history[histIdx];
        } else {
          histIdx = -1;
          input.value = histDraft;
        }
      }
      scrollBottom();
      caretEnd();
      setTimeout(caretEnd, 0);
      tabSession = null;
    }

    input.addEventListener('keydown', function (e) {
      var key = e.key;

      /* Ctrl+L：清屏并阻止浏览器聚焦地址栏 */
      if (e.ctrlKey && !e.altKey && !e.metaKey && key && key.toLowerCase() === 'l') {
        e.preventDefault();
        clearLog();
        return;
      }

      /* Ctrl+C：无选区时中断当前行，回显 PS1 + 输入 + ^C */
      if (e.ctrlKey && !e.altKey && !e.metaKey && key && key.toLowerCase() === 'c') {
        var selected = '';
        try { selected = input.value.slice(input.selectionStart, input.selectionEnd); } catch (err) {}
        if (selected) return;   // 有选区：交给浏览器复制
        e.preventDefault();
        echoCommand(input.value + '^C');
        input.value = '';
        histIdx = -1;
        histDraft = '';
        tabSession = null;
        return;
      }

      /* Ctrl+U/K/W/A/E：真终端的行编辑快捷键 */
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        var ctl = key ? key.toLowerCase() : '';
        if (ctl === 'u' || ctl === 'k' || ctl === 'w' || ctl === 'a' || ctl === 'e') {
          e.preventDefault();
          var val = input.value;
          var start = input.selectionStart;
          var end = input.selectionEnd;
          if (typeof start !== 'number' || start < 0) start = val.length;
          if (typeof end !== 'number' || end < 0) end = start;

          if (ctl === 'a') {
            start = 0; end = 0;
          } else if (ctl === 'e') {
            start = val.length; end = start;
          } else if (ctl === 'u') {
            input.value = start === end ? val.slice(start) : val.slice(0, start) + val.slice(end);
            start = 0; end = 0;
          } else if (ctl === 'k') {
            input.value = val.slice(0, start);
            start = input.value.length; end = start;
          } else if (ctl === 'w') {
            var pre = val.slice(0, start);
            var wm = pre.match(/(?:\S+\s*|\s+)$/);
            var cut = wm ? start - wm[0].length : 0;
            input.value = val.slice(0, cut) + val.slice(end);
            start = cut; end = cut;
          }

          try { input.setSelectionRange(start, end); } catch (err) {}
          histIdx = -1;
          histDraft = '';
          tabSession = null;
          return;
        }
      }

      if (key === 'Tab') {
        e.preventDefault();
        complete();
      }
    });

    /* window 捕获阶段统一接管 ↑ / ↓ 与 Ctrl+P / Ctrl+N：
       只要焦点在终端内（无论落在 input 还是日志区），第一时间拦截历史选词，防止被页面或宿主容器抢走 */
    termKeyHandler = function (e) {
      // 中文输入法候选框打开时按 ↑/↓ 交给 IME，别被终端历史抢走。
      if (e.isComposing || e.keyCode === 229) return;
      var active = document.activeElement;
      var inTerm = active === input || (active && term.contains(active)) || e.target === input || (e.target && term.contains(e.target));
      if (!inTerm) return;
      var k = e.key || '';
      var low = k.toLowerCase();
      var isUp = k === 'ArrowUp' || k === 'Up' || e.code === 'ArrowUp' || e.keyCode === 38 ||
        (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && low === 'p');
      var isDown = k === 'ArrowDown' || k === 'Down' || e.code === 'ArrowDown' || e.keyCode === 40 ||
        (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && low === 'n');
      if (!isUp && !isDown) return;
      e.preventDefault();
      e.stopPropagation();
      if (active !== input) {
        try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); }
      }
      stepHistory(isUp ? -1 : 1);
    };
    window.addEventListener('keydown', termKeyHandler, true);

    /* 点终端屏幕任意空白处立刻聚焦输入，像真终端窗口；点链接 / 按钮 / 顶栏或拖选文字时不抢焦点 */
    term.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('a, button, .term-chrome')) return;
      var sel = window.getSelection ? window.getSelection().toString() : '';
      if (sel && sel.trim()) return;
      try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); }
    });

    /* 滚动后给顶边加柔化遮罩 */
    screen.addEventListener('scroll', syncScrollState, { passive: true });

    /* ls 输出里的文件 / 目录：委托到 log，点一下就跑对应命令 */
    log.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.term-cmd-link[data-run]') : null;
      if (!btn) return;
      e.preventDefault();
      run(btn.getAttribute('data-run'));
      try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); }
    });

    /* 顶部三颗圆点：清屏 / 折叠 / 大窗 */
    var minDot = null;
    var expDot = null;
    function syncDotState() {
      var min = term.classList.contains('is-minimized');
      var exp = term.classList.contains('is-expanded');
      if (minDot) minDot.setAttribute('aria-pressed', min ? 'true' : 'false');
      if (expDot) expDot.setAttribute('aria-pressed', exp ? 'true' : 'false');
    }

    var dots = term.querySelectorAll('.term-dot[data-term-action]');
    for (var d = 0; d < dots.length; d++) {
      var action = dots[d].getAttribute('data-term-action');
      if (action === 'minimize') minDot = dots[d];
      else if (action === 'expand') expDot = dots[d];
      dots[d].addEventListener('click', function () {
        var act = this.getAttribute('data-term-action');
        if (act === 'clear') {
          clearLog();
        } else if (act === 'minimize') {
          term.classList.toggle('is-minimized');
          if (term.classList.contains('is-minimized')) term.classList.remove('is-expanded');
          syncDotState();
          syncTermSize();
        } else if (act === 'expand') {
          term.classList.remove('is-minimized');
          term.classList.toggle('is-expanded');
          syncDotState();
          syncTermSize();
          scrollBottom();
        }
      });
    }
    syncDotState();

    /* 标题栏双击：紧凑 / 大窗切换（圆点除外） */
    var chrome = term.querySelector('.term-chrome');
    if (chrome) {
      chrome.addEventListener('dblclick', function (e) {
        if (e.target.closest && e.target.closest('.term-dot')) return;
        term.classList.remove('is-minimized');
        term.classList.toggle('is-expanded');
        syncDotState();
        syncTermSize();
        scrollBottom();
      });
    }

    if (titleEl) {
      titleEl.addEventListener('click', function () {
        if (!term.classList.contains('is-minimized')) return;
        term.classList.remove('is-minimized');
        syncDotState();
        syncTermSize();
        scrollBottom();
      });
    }

    syncPath();
    syncTermSize();
    termResizeHandler = syncTermSize;
    window.addEventListener('resize', termResizeHandler);
    var bootTime = new Date();
    appendLine('Last login: ' + stamp(bootTime) + ' on ttys001', 'is-muted');
    appendLine('输入 help 查看可用指令', 'is-muted');
    scrollBottom();
  }

  /* ---------- 归档页热力图：窄屏默认滚到最新月 + 悬停/聚焦联动状态栏与归档行 ---------- */
  function initHeatmap() {
    var box = document.querySelector('.heatmap');
    if (!box || box.dataset.hmInit === '1') return;
    box.dataset.hmInit = '1';

    var scrollEl = box.querySelector('[data-hm-scroll]');
    if (scrollEl && scrollEl.scrollWidth > scrollEl.clientWidth) {
      scrollEl.scrollLeft = scrollEl.scrollWidth;
    }

    var grid = box.querySelector('.hm-grid');
    var readout = box.querySelector('.hm-readout');
    if (!grid || !readout) return;

    var defaultText = readout.getAttribute('data-default') || readout.textContent || '';
    var pinned = null;
    var matchedRows = [];

    function highlightDate(dateStr) {
      for (var i = 0; i < matchedRows.length; i++) {
        matchedRows[i].classList.remove('is-hm-match');
      }
      matchedRows = [];
      if (!dateStr) return;
      var rows = document.querySelectorAll('.archive-row[data-date]');
      for (var j = 0; j < rows.length; j++) {
        if (rows[j].getAttribute('data-date') === dateStr) {
          rows[j].classList.add('is-hm-match');
          matchedRows.push(rows[j]);
        }
      }
    }

    function showCell(cell) {
      if (!cell) {
        readout.textContent = defaultText;
        readout.classList.remove('is-live');
        highlightDate('');
        return;
      }
      readout.textContent = cell.getAttribute('title') || defaultText;
      readout.classList.add('is-live');
      highlightDate(cell.tagName === 'A' ? (cell.getAttribute('data-date') || '') : '');
    }

    grid.addEventListener('mouseover', function (e) {
      var cell = e.target && e.target.closest ? e.target.closest('.hm-cell') : null;
      if (cell) showCell(cell);
    });
    grid.addEventListener('mouseleave', function () {
      showCell(pinned);
    });
    grid.addEventListener('focusin', function (e) {
      var cell = e.target && e.target.closest ? e.target.closest('.hm-cell') : null;
      if (cell) showCell(cell);
    });
    grid.addEventListener('focusout', function (e) {
      if (!grid.contains(e.relatedTarget)) showCell(pinned);
    });
    grid.addEventListener('click', function (e) {
      var cell = e.target && e.target.closest ? e.target.closest('.hm-cell') : null;
      if (!cell || cell.tagName === 'A') return;
      if (pinned === cell) {
        pinned.classList.remove('is-active');
        pinned = null;
      } else {
        if (pinned) pinned.classList.remove('is-active');
        pinned = cell;
        pinned.classList.add('is-active');
      }
      showCell(pinned);
    });
  }

  function enhance() {
    syncThemeButton();
    syncPaletteButtons();
    syncThemeColor();
    syncBodyClass();
    initTerminal();
    initHeatmap();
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

  /* ---------- 无幕布逐字字体加载动效 + 后台静默预取剩余分片 ---------- */
  var NOTO_REST_CHUNKS = [
    '/fonts/noto-sans-sc-01.woff2', '/fonts/noto-sans-sc-02.woff2',
    '/fonts/noto-sans-sc-03.woff2', '/fonts/noto-sans-sc-04.woff2',
    '/fonts/noto-sans-sc-05.woff2', '/fonts/noto-sans-sc-06.woff2',
    '/fonts/noto-sans-sc-07.woff2', '/fonts/noto-sans-sc-08.woff2',
    '/fonts/noto-sans-sc-09.woff2', '/fonts/noto-sans-sc-10.woff2',
    '/fonts/noto-sans-sc-11.woff2', '/fonts/noto-sans-sc-12.woff2',
    '/fonts/noto-sans-sc-13.woff2'
  ];

  function prefetchRemainingFonts() {
    if (!window.fetch) return;
    try {
      if (sessionStorage.getItem('fontsAllPrefetched') === '1') return;
    } catch (e) {}
    // 尊重系统省流量开关
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && conn.saveData) return;

    var start = function () {
      var queue = NOTO_REST_CHUNKS.slice();
      var running = 0;
      var okCount = 0;
      var pump = function () {
        if (!queue.length) {
          if (running === 0 && okCount === NOTO_REST_CHUNKS.length) {
            try { sessionStorage.setItem('fontsAllPrefetched', '1'); } catch (e) {}
          }
          return;
        }
        while (running < 2 && queue.length) {
          var url = queue.shift();
          running++;
          fetch(url, { credentials: 'same-origin', priority: 'low' })
            .then(function (r) { if (r && r.ok) okCount++; })
            .catch(function () {})
            .then(function () { running--; pump(); });
        }
      };
      pump();
    };

    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(start, { timeout: 2200 });
    } else {
      window.setTimeout(start, 900);
    }
  }

  function initFontLoading() {
    var root = document.documentElement;
    if (!document.fonts || !root.classList.contains('js-motion')) {
      root.classList.remove('fonts-loading');
      prefetchRemainingFonts();
      return;
    }

    var marked = [];
    var guardTimer = null;
    var cleanTimer = null;
    var active = false;
    var closed = false;

    function hasLoadingFace() {
      if (document.fonts.status === 'loading') return true;
      var loading = false;
      if (document.fonts.forEach) {
        document.fonts.forEach(function (face) {
          if (face.status === 'loading') loading = true;
        });
      }
      return loading;
    }

    function markVisibleLines() {
      if (marked.length) return;
      var targets = document.querySelectorAll(
        '.site-name, .site-nav a, .essay-head h1, .essay-intro, .essay-meta span, ' +
        '.page-head h1, .page-head p, .index-row a, .archive-row a, .prose h1, .prose h2, .prose p'
      );
      var vh = window.innerHeight || 900;
      var maxLines = 18;
      for (var i = 0; i < targets.length && marked.length < maxLines; i++) {
        var el = targets[i];
        if (!el.textContent || !el.textContent.trim()) continue;
        var rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > vh) continue;
        // 同一行顶部区域（页头）共享 row 0，下方按视觉层次错峰
        var rowIdx = rect.top < 96 ? 0 : Math.min(7, marked.length);
        // 若外层列表项挂了滚动显影 .reveal，立刻置为静止可见，避免与墨迹流光重叠
        var rev = el.closest ? el.closest('.reveal') : null;
        if (rev) {
          rev.classList.remove('reveal');
          rev.classList.add('is-in');
        }
        el.classList.add('fl-line', 'is-wait');
        el.style.setProperty('--fl-row', String(rowIdx));
        marked.push(el);
      }
    }

    function cleanupLines() {
      for (var i = 0; i < marked.length; i++) {
        marked[i].classList.remove('fl-line', 'is-wait', 'is-reveal');
        marked[i].style.removeProperty('--fl-row');
      }
      marked = [];
    }

    function startLineEffect() {
      if (closed || active) return;
      active = true;
      root.classList.add('fonts-loading', 'fonts-fx');
      markVisibleLines();
      clearTimeout(guardTimer);
      guardTimer = window.setTimeout(finish, 2400);
    }

    function finish() {
      if (closed) return;
      closed = true;
      active = false;
      clearTimeout(guardTimer);
      root.classList.remove('fonts-loading');
      root.classList.add('fonts-ready');
      try { sessionStorage.setItem('fontsLoaded', '1'); } catch (e) {}
      ensureHeadGlass();

      if (marked.length) {
        for (var i = 0; i < marked.length; i++) {
          marked[i].classList.remove('is-wait');
          marked[i].classList.add('is-reveal');
        }
        // 等所有行扫开显影结束后彻底清理临时类，零 DOM / 动画残留
        cleanTimer = window.setTimeout(cleanupLines, 1020);
      }
      // 首页/当前页字体就绪后，后台静默把其余分片全下完进缓存
      prefetchRemainingFonts();
    }

    function settle() {
      if (closed) return;
      if (hasLoadingFace()) {
        startLineEffect();
        if (document.fonts.ready && document.fonts.ready.then) {
          document.fonts.ready.then(function () {
            if (!hasLoadingFace()) finish();
          }, finish);
        }
      } else {
        finish();
      }
    }

    if (document.fonts.addEventListener) {
      document.fonts.addEventListener('loading', function () {
        if (!closed) startLineEffect();
      });
      document.fonts.addEventListener('loadingdone', function () {
        if (!hasLoadingFace()) finish();
      });
      document.fonts.addEventListener('loadingerror', function () {
        if (!hasLoadingFace()) finish();
      });
    }
    window.requestAnimationFrame(settle);
  }

  /* ---------- 启动 ---------- */
  initFontLoading();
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
      document.documentElement.classList.remove('fonts-fx');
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
