/* 站点交互：swup 接管导航 + 换页后重新挂载各类增强
   放成外部脚本而不是内联，是因为 swup 替换 #swup 的 innerHTML 时，
   内联 <script> 不会执行 —— 逻辑必须集中在这里、按 page:view 重跑（见 enhance）。 */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 动效开关：哪条不顺眼改成 false ----------
     入场 / 显影的 CSS 半边由 <html class="js-motion"> 统一关闭（head.html 首屏脚本） */
  var MOTION = {
    reveal: true,       // 列表 / 相册滚动显影
    progress: true,     // 文章页阅读进度线
    imageFade: true,    // 图片载入渐显
    zoomLightbox: true  // 灯箱从缩略图放大开合
  };
  function motion(flag) { return !!MOTION[flag] && !reduce; }

  /* ---------- 主题切换：从按钮扩散的圆形揭示（View Transition） ---------- */
  function applyTheme(next) {
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (err) {}
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.theme-toggle') : null;
    // 圆形揭示的快照层会吃掉点击（连点时 e.target 变成 <html>）：坐标落在按钮上就照常切换
    if (!btn && e.target === document.documentElement && document.documentElement.classList.contains('theme-vt')) {
      var t = document.querySelector('.theme-toggle');
      if (t) {
        var br = t.getBoundingClientRect();
        if (e.clientX >= br.left && e.clientX <= br.right && e.clientY >= br.top && e.clientY <= br.bottom) btn = t;
      }
    }
    if (!btn) return;
    var root = document.documentElement;
    var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';

    if (!document.startViewTransition || reduce) { applyTheme(next); return; }

    // 圆心 = 按钮中心；半径 = 到视口最远角的距离
    var r = btn.getBoundingClientRect();
    var x = r.left + r.width / 2;
    var y = r.top + r.height / 2;
    var far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty('--vt-x', x + 'px');
    root.style.setProperty('--vt-y', y + 'px');
    root.style.setProperty('--vt-r', Math.ceil(far) + 'px');
    root.classList.add('theme-vt');
    var vt = document.startViewTransition(function () { applyTheme(next); });
    vt.finished.finally(function () { root.classList.remove('theme-vt'); });
  });

  /* ---------- 滚动：一条 rAF 循环（页头吸附 / 阅读进度 / 目录高亮） ---------- */
  var scrollQueued = false;
  function onScroll() {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(applyScroll);
  }
  function applyScroll() {
    scrollQueued = false;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var head = document.querySelector('.site-head');
    if (head) head.classList.toggle('is-stuck', y > 6);

    var post = readBar ? document.querySelector('.post') : null;
    if (post) {
      var pr = post.getBoundingClientRect();
      var total = pr.height - window.innerHeight;
      paintProgress(total > 8 ? Math.min(Math.max(-pr.top / total, 0), 1) : 0);
    }
    if (tocLinks.length) spyToc();
  }

  /* ---------- 文章目录：高亮当前读到的那一节 ---------- */
  var tocLinks = [];
  var tocHeads = [];
  function initToc() {
    tocLinks = Array.prototype.slice.call(document.querySelectorAll('.toc-side .toc-list a'));
    tocHeads = tocLinks.map(function (a) {
      return document.getElementById(decodeURIComponent(a.hash.slice(1)));
    });
  }
  function spyToc() {
    var head = document.querySelector('.site-head');
    // 判定线比锚点落点（页头高 + 1.25rem）再低一点：点目录跳过去后这一节就是当前项
    var line = (head ? head.getBoundingClientRect().height : 64) + 48;
    var cur = -1;
    for (var i = 0; i < tocHeads.length; i++) {
      if (tocHeads[i] && tocHeads[i].getBoundingClientRect().top <= line) cur = i;
    }
    for (var j = 0; j < tocLinks.length; j++) {
      if (j === cur) tocLinks[j].setAttribute('aria-current', 'true');
      else tocLinks[j].removeAttribute('aria-current');
    }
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
    var nodes = document.querySelectorAll('.sheet .frame, .ls-row, .film');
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
      var i = Array.prototype.indexOf.call(el.parentNode.children, el);
      el.style.setProperty('--i', String(Math.min(i % 8, 8)));
      io.observe(el);
    });
  }

  /* ---------- 图片载入渐显（已缓存的图不参与，避免闪一下） ---------- */
  function initImageFade() {
    if (!motion('imageFade')) return;
    document.querySelectorAll('.plate img, .post img, .film img').forEach(function (img) {
      if (img.dataset.fadeReady) return;
      img.dataset.fadeReady = '1';
      if (img.complete && img.naturalWidth) return;
      img.classList.add('is-loading');
      var done = function () { img.classList.remove('is-loading'); };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  }

  /* ---------- 代码块复制按钮（幂等；放进 render-codeblock 生成的 .code-head） ---------- */
  function addCopyButtons() {
    document.querySelectorAll('.prose .code-block, .prose .highlight').forEach(function (box) {
      if (box.querySelector('.copy-btn')) return;
      if (box.classList.contains('highlight') && box.closest('.code-block')) return;
      var pre = box.querySelector('pre');
      if (!pre) return;
      var slot = box.querySelector('.code-head') || box;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = 'copy';
      btn.addEventListener('click', function () {
        var text = pre.innerText;
        var done = function () {
          btn.textContent = 'copied';
          btn.disabled = true;
          setTimeout(function () { btn.textContent = 'copy'; btn.disabled = false; }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
        } else {
          fallback(text, done);
        }
      });
      slot.appendChild(btn);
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

  /* ---------- 灯箱：相册（.plates）和正文截图（.prose a.prose-img）共用 ---------- */
  var lightboxes = [];
  function initLightbox() {
    lightboxes.forEach(function (lb) { lb.destroy(); });
    lightboxes = [];
    var sets = [];
    if (document.querySelector('.plates a.plate-link')) sets.push({ gallery: '.plates', children: 'a.plate-link' });
    if (document.querySelector('.prose a.prose-img')) sets.push({ gallery: '.prose', children: 'a.prose-img' });
    if (!sets.length) return;
    if (!document.querySelector('link[href*="photoswipe.css"]')) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = '/vendor/photoswipe.css';
      document.head.appendChild(l);
    }
    import('/vendor/photoswipe-lightbox.esm.js').then(function (mod) {
      var PhotoSwipeLightbox = mod.default;
      sets.forEach(function (s) {
        var lb = new PhotoSwipeLightbox({
          gallery: s.gallery,
          children: s.children,
          pswpModule: function () { return import('/vendor/photoswipe.esm.js'); },
          bgOpacity: 0.97,
          showHideAnimationType: motion('zoomLightbox') ? 'zoom' : 'fade',
          loop: s.gallery === '.plates'
        });
        lb.init();
        lightboxes.push(lb);
      });
    }).catch(function (err) { console.error('lightbox init failed', err); });
  }

  /* ---------- 同步 <head> 里的 meta（swup 只更新 title） ---------- */
  function syncHead(visit) {
    try {
      var doc = visit && visit.to && visit.to.document;
      if (!doc) return;
      [['meta[name="description"]', 'content'],
       ['meta[property="og:title"]', 'content'],
       ['meta[property="og:description"]', 'content']].forEach(function (pair) {
        var next = doc.querySelector(pair[0]);
        var cur = document.querySelector(pair[0]);
        if (next && cur) cur.setAttribute(pair[1], next.getAttribute(pair[1]) || '');
      });
    } catch (e) { /* 失败不影响导航 */ }
  }

  /* ---------- 页头在 #swup 之外、不随换页重建：当前栏目和「当前目录」自己同步 ---------- */
  function markNav() {
    var here = location.pathname;
    if (here.slice(-1) !== '/') here += '/';
    var links = document.querySelectorAll('.site-nav a[href]');
    for (var i = 0; i < links.length; i++) {
      var p = links[i].pathname || '';
      if (p.slice(-1) !== '/') p += '/';
      if (p !== '/' && here.indexOf(p) === 0) links[i].setAttribute('aria-current', 'page');
      else links[i].removeAttribute('aria-current');
    }
    var pathEl = document.querySelector('.site-path');
    if (pathEl) {
      var shown = location.pathname.replace(/\/+$/, '');
      try { shown = decodeURIComponent(shown); } catch (e) {}
      pathEl.textContent = '~' + shown;
    }
  }

  /* 404：把终端里的路径换成真实访问的地址 */
  function fill404() {
    var nodes = document.querySelectorAll('.req-path');
    if (!nodes.length) return;
    var p = location.pathname;
    try { p = decodeURIComponent(p); } catch (e) {}
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = p;
  }

  /* 宽窄版式跟着换页走：标记在 main[data-wide]（被替换的内容里），换完读一眼 */
  function syncBodyClass() {
    var main = document.getElementById('main');
    document.body.classList.toggle('wide', !!(main && main.hasAttribute('data-wide')));
  }
  document.addEventListener('swup:content:replace', syncBodyClass);

  function enhance() {
    syncBodyClass();
    addCopyButtons();
    initLightbox();
    ensureProgressBar();
    initToc();
    initReveal();
    initImageFade();
    markNav();
    fill404();
    onScroll();
  }

  /* ---------- 启动 ---------- */
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  if (window.Swup) {
    var plugins = [];
    if (window.SwupPreloadPlugin) {
      plugins.push(new window.SwupPreloadPlugin({ preloadHoveredLinks: true, preloadVisibleLinks: { enabled: false } }));
    }
    if (window.SwupScrollPlugin) plugins.push(new window.SwupScrollPlugin({ offset: 0 }));
    if (window.SwupProgressPlugin) plugins.push(new window.SwupProgressPlugin({ delay: 150 }));
    var swup = new window.Swup({ containers: ['#swup'], animateHistoryBrowsing: true, plugins: plugins });
    swup.hooks.on('page:view', function (visit) {
      syncHead(visit);
      enhance();
      requestAnimationFrame(onScroll);   // 滚动恢复可能在 page:view 之后
    });
    window.__swup = swup;
  }
  enhance();
})();
