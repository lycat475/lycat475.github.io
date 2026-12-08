/* 首屏前应用已保存主题，避免闪白；
   同时标记「允许动效」（减弱动效的用户不加，CSS 入场动画整组关闭）。
   独立成文件是为了满足严格 CSP（script-src 'self'，无 'unsafe-inline'）。 */
(function () {
  try {
    var t = localStorage.getItem('theme');
    if (t === 'dark' || t === 'light') {
      document.documentElement.setAttribute('data-theme', t);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      // 没手动选过主题时跟随系统深色；不写 localStorage，保留「跟随系统」状态
      document.documentElement.setAttribute('data-theme', 'dark');
    }
    var p = localStorage.getItem('palette');
    if (p === 'celadon' || p === 'slate') {
      document.documentElement.setAttribute('data-palette', p);
    }
    if (!window.matchMedia || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.documentElement.classList.add('js-motion');
      // 首次访问（本会话尚未确认字体就绪）时提前挂上加载态，由 site.js 在 document.fonts.ready 时收尾
      if (document.fonts && sessionStorage.getItem('fontsLoaded') !== '1') {
        document.documentElement.classList.add('fonts-loading');
        window.setTimeout(function () {
          document.documentElement.classList.remove('fonts-loading');
        }, 2500);
      }
    }
  } catch (e) {}
})();
