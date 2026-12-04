/*
 * 一键导入 Markdown 文章（含图片）— 独立于 Sveltia CMS 的后台小工具。
 *
 * - 不修改 sveltia-cms.js
 * - 复用 Sveltia 在 localStorage 里的 GitHub 登录态
 * - 一次 GitHub Git Data API 原子提交（index.md + 图片）
 *
 * 纯函数在文件底部导出：浏览器挂到 window.MDImport，Node 下走 module.exports，
 * 方便用临时脚本做单元测试。
 */
(function () {
  'use strict';

  /* ==========================================================================
   * 常量
   * ========================================================================== */

  var OWNER_REPO = 'lycat475/lycat475.github.io';
  var BRANCH = 'main';
  var API_BASE = 'https://api.github.com';
  var POSTS_DIR = 'content/posts';
  var TOKEN_KEYS = ['sveltia-cms.user', 'decap-cms-user', 'netlify-cms-user'];
  var KNOWN_KEYS = ['title', 'description', 'date', 'draft', 'tags'];

  var IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|tiff?|heic|heif|ico)$/i;
  var MARKDOWN_EXT_RE = /\.(?:md|markdown)$/i;
  var RESERVED_SLUGS = [
    'post', 'posts', 'content', 'static', 'images', 'image', 'imgs', 'img',
    'assets', 'uploads', 'upload', 'index', 'admin', 'public',
    'note', 'notes', 'article', 'articles', 'blog', 'docs', 'doc', 'draft', 'drafts',
    'markdown', 'md', 'src', 'source', 'data', 'files', 'media', 'temp', 'tmp'
  ];

  /* ==========================================================================
   * 文本 / 路径 / 时间工具
   * ========================================================================== */

  function stripBom(text) {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /** 东八区当前时间，形如 2026-12-04 12:34:56+08:00。 */
  function formatBeijingDate(date) {
    var d = date instanceof Date ? date : new Date();
    if (isNaN(d.getTime())) d = new Date();
    var t = new Date(d.getTime() + 8 * 3600 * 1000);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()) +
      ' ' + pad2(t.getUTCHours()) + ':' + pad2(t.getUTCMinutes()) + ':' + pad2(t.getUTCSeconds()) + '+08:00';
  }

  function cleanPath(path) {
    var p = String(path == null ? '' : path).trim();
    try {
      p = decodeURIComponent(p);
    } catch (err) {
      /* 保留原字符串 */
    }
    p = p.replace(/\\/g, '/').replace(/^\/+/, '');
    while (p.indexOf('./') === 0) p = p.slice(2);
    p = p.replace(/\/{2,}/g, '/');
    return p;
  }

  function resolveRel(dir, path) {
    var parts = (dir ? cleanPath(dir).split('/') : []).concat(cleanPath(path).split('/'));
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        out.pop();
        continue;
      }
      out.push(seg);
    }
    return out.join('/');
  }

  function normalizeImagePath(path) {
    return resolveRel('', cleanPath(path));
  }

  function basename(path) {
    var p = cleanPath(path);
    var i = p.lastIndexOf('/');
    return i === -1 ? p : p.slice(i + 1);
  }

  function dirname(path) {
    var p = cleanPath(path);
    var i = p.lastIndexOf('/');
    return i === -1 ? '' : p.slice(0, i);
  }

  function pathKey(path) {
    return normalizeImagePath(path).toLowerCase();
  }

  function isLocalImagePath(path) {
    var p = String(path == null ? '' : path).trim();
    if (!p) return false;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(p)) return false;
    if (/^[A-Za-z]:[\\/]/.test(p)) return false;
    if (p.charAt(0) === '#') return false;
    return true;
  }

  function formatSize(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n < 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  function safeImageName(name) {
    var s = String(name == null ? '' : name);
    s = s.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-');
    s = s.replace(/^\.+$/, 'image');
    s = s.replace(/[. ]+$/, '');
    s = s.trim();
    return s || 'image';
  }

  function addNameSuffix(name, n) {
    var m = /^(.*?)(\.[^.]+)$/.exec(name);
    if (m) return m[1] + '-' + n + m[2];
    return name + '-' + n;
  }

  function formatImagePath(name, forceAngle) {
    var s = String(name).replace(/[<>]/g, '-').replace(/%/g, '%25').replace(/#/g, '%23').replace(/\?/g, '%3F');
    var angle = !!forceAngle || /[\s()]/.test(s);
    return angle ? '<' + s + '>' : s;
  }

  /* ==========================================================================
   * Front matter 解析 / 组装
   * ========================================================================== */

  function unquoteYaml(value) {
    var v = String(value == null ? '' : value).trim();
    if (!v) return '';

    if (v.charAt(0) === '"') {
      var dm = /^"((?:[^"\\]|\\.)*)"/.exec(v);
      if (dm) {
        try {
          return JSON.parse('"' + dm[1] + '"');
        } catch (err) {
          return dm[1].replace(/\\(.)/g, '$1');
        }
      }
      return v;
    }

    if (v.charAt(0) === "'") {
      var sm = /^'((?:[^']|'')*)'/.exec(v);
      if (sm) return sm[1].replace(/''/g, "'");
      return v;
    }

    var hash = v.search(/\s#/);
    if (hash !== -1) v = v.slice(0, hash).trim();
    if (/^(?:null|~)$/i.test(v)) return '';
    return v;
  }

  function parseScalarLines(lines) {
    var raw = lines && lines.length ? lines.slice() : [''];
    var first = String(raw[0] == null ? '' : raw[0]).trim();

    if (/^[|>][+-]?$/.test(first)) {
      var rest = raw.slice(1);
      var nonEmpty = rest.filter(function (line) { return line.trim() !== ''; });
      var indent = 0;
      if (nonEmpty.length) {
        indent = Math.min.apply(null, nonEmpty.map(function (line) {
          return (line.match(/^[ \t]*/) || [''])[0].length;
        }));
      }
      var body = rest.map(function (line) { return line.slice(Math.min(indent, line.length)); });
      if (first.charAt(0) === '|') return body.join('\n').replace(/\n+$/, '');
      return body.join(' ').replace(/\s+/g, ' ').trim();
    }

    var continuations = raw.slice(1).map(function (line) { return line.trim(); }).filter(Boolean);
    var joined = [first].concat(continuations).join(' ').replace(/\s+/g, ' ').trim();
    return unquoteYaml(joined);
  }

  function splitFlowList(text) {
    var s = String(text);
    var items = [];
    var buf = '';
    var quote = '';
    var depth = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (quote) {
        buf += ch;
        if (ch === '\\' && quote === '"' && i + 1 < s.length) {
          buf += s.charAt(++i);
        } else if (ch === quote) {
          quote = '';
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        buf += ch;
        continue;
      }
      if (ch === '[' || ch === '{') {
        depth++;
        buf += ch;
        continue;
      }
      if (ch === ']' || ch === '}') {
        if (depth > 0) depth--;
        buf += ch;
        continue;
      }
      if (ch === ',' && depth === 0) {
        items.push(buf.trim());
        buf = '';
        continue;
      }
      buf += ch;
    }
    if (buf.trim()) items.push(buf.trim());
    return items;
  }

  function parseTags(lines) {
    var raw = lines && lines.length ? lines.slice() : [''];
    var first = String(raw[0] == null ? '' : raw[0]).trim();

    if (raw.some(function (line) { return /^\s*-/.test(line); })) {
      return raw.map(function (line) {
        var m = /^\s*-\s*(.*)$/.exec(line);
        return m ? unquoteYaml(m[1]) : '';
      }).filter(Boolean);
    }

    if (first.charAt(0) === '[') {
      var joined = raw.map(function (line) { return line.trim(); }).join(' ');
      var end = joined.lastIndexOf(']');
      var inner = joined.slice(1, end === -1 ? undefined : end);
      return splitFlowList(inner).map(unquoteYaml).filter(Boolean);
    }

    if (!first) return [];
    return [unquoteYaml(first)];
  }

  function parseYamlEntries(lines) {
    var entries = [];
    var preamble = [];
    var current = null;
    var keyRe = /^([A-Za-z_][A-Za-z0-9_.-]*):(.*)$/;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var m = keyRe.exec(line);
      if (m) {
        current = {
          key: m[1],
          valueLines: [m[2].replace(/^[ \t]+/, '')],
          rawLines: [line]
        };
        entries.push(current);
      } else if (current) {
        current.valueLines.push(line);
        current.rawLines.push(line);
      } else {
        preamble.push(line);
      }
    }

    return { entries: entries, preamble: preamble };
  }

  function parseFrontMatter(raw) {
    var text = stripBom(String(raw == null ? '' : raw));
    var lines = text.split(/\r?\n/);
    var result = {
      hasFrontMatter: false,
      meta: { title: '', description: '', date: '', draft: false, tags: [] },
      extras: [],
      preamble: [],
      entries: [],
      body: text,
      rawFrontMatter: ''
    };

    if (!lines.length || lines[0].trim() !== '---') return result;

    var close = -1;
    for (var i = 1; i < lines.length; i++) {
      if (/^(?:---|\.\.\.)\s*$/.test(lines[i])) {
        close = i;
        break;
      }
    }
    if (close === -1) return result;

    var fmLines = lines.slice(1, close);
    var bodyLines = lines.slice(close + 1);
    var parsed = parseYamlEntries(fmLines);

    result.hasFrontMatter = true;
    result.rawFrontMatter = fmLines.join('\n');
    result.entries = parsed.entries;
    result.preamble = parsed.preamble;
    result.body = bodyLines.join('\n');

    var meta = result.meta;
    var extras = [];

    parsed.entries.forEach(function (entry) {
      switch (entry.key) {
        case 'title':
          meta.title = parseScalarLines(entry.valueLines);
          break;
        case 'description':
          meta.description = parseScalarLines(entry.valueLines);
          break;
        case 'date':
          meta.date = parseScalarLines(entry.valueLines);
          break;
        case 'draft':
          meta.draft = /^(?:true|yes|on|1)$/i.test(parseScalarLines(entry.valueLines).trim());
          break;
        case 'tags':
          meta.tags = parseTags(entry.valueLines);
          break;
        default:
          extras.push(entry);
      }
    });

    result.extras = extras;
    return result;
  }

  function yamlScalar(value) {
    var s = String(value == null ? '' : value);
    if (!s) return '""';
    if (/[\u0000-\u001f\u007f]/.test(s) ||
      /^\s|\s$/.test(s) ||
      /(?::(?=\s|$))|[#\[\]{}&*!|>'"%@`,]/.test(s) ||
      /^[-?](?=\s|$)/.test(s) ||
      /^(?:true|false|null|~|yes|no|on|off)$/i.test(s) ||
      /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s) ||
      /^\d{4}-\d{2}-\d{2}(?:[ T]|$)/.test(s)) {
      return JSON.stringify(s);
    }
    return s;
  }

  function tagsEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function formatKnownField(key, value) {
    if (key === 'title') return 'title: ' + yamlScalar(value);
    if (key === 'description') return 'description: ' + yamlScalar(value);
    if (key === 'date') {
      var date = String(value == null ? '' : value);
      if (/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(date)) {
        return 'date: ' + date;
      }
      return 'date: ' + yamlScalar(date);
    }
    if (key === 'draft') return 'draft: ' + (value ? 'true' : 'false');
    if (key === 'tags') {
      var tags = Array.isArray(value) ? value : [];
      return 'tags: [' + tags.map(yamlScalar).join(', ') + ']';
    }
    return key + ': ' + yamlScalar(value);
  }

  function trimBlankEdges(lines) {
    var start = 0;
    var end = lines.length;
    while (start < end && !String(lines[start]).trim()) start++;
    while (end > start && !String(lines[end - 1]).trim()) end--;
    return lines.slice(start, end);
  }

  function serializeFrontMatter(parsed, meta) {
    var byKey = {};
    parsed.entries.forEach(function (entry) {
      if (KNOWN_KEYS.indexOf(entry.key) !== -1 && !byKey[entry.key]) byKey[entry.key] = entry;
    });

    var lines = ['---'];
    parsed.preamble.forEach(function (line) { lines.push(line); });

    KNOWN_KEYS.forEach(function (key) {
      var original = parsed.meta[key];
      var next = meta[key];
      var unchanged = key === 'tags' ? tagsEqual(original, next) : original === next;
      var entry = byKey[key];
      if (entry && unchanged) {
        lines = lines.concat(trimBlankEdges(entry.rawLines));
      } else {
        lines.push(formatKnownField(key, next));
      }
    });

    parsed.extras.forEach(function (entry) {
      lines = lines.concat(entry.rawLines);
    });

    lines.push('---');
    return lines.join('\n');
  }

  function buildMarkdown(parsed, meta, body) {
    var fm = serializeFrontMatter(parsed, meta);
    var cleanBody = String(body == null ? '' : body).replace(/\r\n/g, '\n').replace(/^\n+/, '');
    return fm + '\n\n' + cleanBody;
  }

  /* ==========================================================================
   * slug
   * ========================================================================== */

  function asciiSlug(value) {
    return String(value == null ? '' : value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/g, '');
  }

  function isReasonableSlug(slug) {
    return /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(slug) && RESERVED_SLUGS.indexOf(slug) === -1;
  }

  function titleFromPath(relPath) {
    var base = basename(relPath).replace(MARKDOWN_EXT_RE, '');
    if (/^index$/i.test(base)) {
      var parent = basename(dirname(relPath));
      if (parent) base = parent;
    }
    return base || '未命名文章';
  }

  function suggestSlug(relPath, title, now) {
    var parent = basename(dirname(relPath));
    if (parent && isReasonableSlug(parent) && !/^\d{4}$/.test(parent)) return parent;

    var fromTitle = asciiSlug(title);
    if (fromTitle && RESERVED_SLUGS.indexOf(fromTitle) === -1) return fromTitle;

    var base = basename(relPath).replace(MARKDOWN_EXT_RE, '');
    if (!/^index$/i.test(base)) {
      var fromFile = asciiSlug(base);
      if (fromFile && RESERVED_SLUGS.indexOf(fromFile) === -1) return fromFile;
    }

    return 'post-' + formatBeijingDate(now).slice(0, 10).replace(/-/g, '');
  }

  function validateSlug(slug) {
    var s = String(slug == null ? '' : slug).trim();
    if (!s) return '请填写文章目录（slug）。';
    if (s.length > 80) return 'slug 建议不超过 80 个字符。';
    if (s === '.' || s === '..' || s.indexOf('..') !== -1) return 'slug 不能包含 ..';
    if (/[\/\\]/.test(s)) return 'slug 不能包含 / 或 \\。';
    if (/[\u0000-\u001f\u007f<>:"|?*]/.test(s)) return 'slug 含有不允许的字符。';
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s)) {
      return 'slug 只能使用英文、数字、点、下划线和连字符，且以字母或数字开头。';
    }
    if (/\.$/.test(s)) return 'slug 不能以点结尾。';
    return '';
  }

  function makeInitialMeta(parsed, relPath, now) {
    return {
      title: parsed.meta.title || titleFromPath(relPath),
      description: parsed.hasFrontMatter ? parsed.meta.description : '',
      date: parsed.meta.date || formatBeijingDate(now),
      draft: parsed.hasFrontMatter ? parsed.meta.draft : false,
      tags: parsed.hasFrontMatter ? parsed.meta.tags.slice() : []
    };
  }

  function parseTagsInput(value) {
    var seen = {};
    return String(value == null ? '' : value)
      .split(/[,，]/)
      .map(function (item) { return item.trim().replace(/^#/, ''); })
      .filter(function (item) {
        if (!item || seen[item]) return false;
        seen[item] = true;
        return true;
      });
  }

  /* ==========================================================================
   * 代码块屏蔽 + 图片识别
   * ========================================================================== */

  function maskCode(src) {
    var text = String(src == null ? '' : src);
    var chars = text.split('');
    var n = text.length;
    var i = 0;

    function blank(from, to) {
      for (var k = from; k < to; k++) {
        if (chars[k] !== '\n' && chars[k] !== '\r') chars[k] = ' ';
      }
    }

    while (i < n) {
      var lineStart = i === 0 || text.charAt(i - 1) === '\n';

      if (lineStart) {
        var indentEnd = i;
        while (indentEnd < n && text.charAt(indentEnd) === ' ' && indentEnd - i < 4) indentEnd++;
        var fenceChar = text.charAt(indentEnd);
        if (indentEnd - i <= 3 && (fenceChar === '`' || fenceChar === '~')) {
          var runEnd = indentEnd;
          while (runEnd < n && text.charAt(runEnd) === fenceChar) runEnd++;
          var fenceLen = runEnd - indentEnd;

          if (fenceLen >= 3) {
            var firstLineEnd = text.indexOf('\n', runEnd);
            if (firstLineEnd === -1) firstLineEnd = n;
            var pos = firstLineEnd < n ? firstLineEnd + 1 : n;
            var closeStart = -1;
            var closeEnd = -1;

            while (pos < n) {
              var nl = text.indexOf('\n', pos);
              var lineEnd = nl === -1 ? n : nl;
              var a = pos;
              while (a < lineEnd && text.charAt(a) === ' ' && a - pos < 4) a++;
              var b = a;
              while (b < lineEnd && text.charAt(b) === fenceChar) b++;
              if (b - a >= fenceLen) {
                closeStart = pos;
                closeEnd = lineEnd;
                break;
              }
              pos = nl === -1 ? n : nl + 1;
            }

            var maskEnd = closeStart === -1 ? n : closeEnd;
            blank(i, maskEnd);
            i = closeStart === -1 ? n : closeEnd + 1;
            continue;
          }
        }
      }

      if (text.charAt(i) === '`') {
        var openEnd = i;
        while (openEnd < n && text.charAt(openEnd) === '`') openEnd++;
        var tickLen = openEnd - i;
        var p = openEnd;
        var found = -1;

        while (p < n) {
          if (text.charAt(p) === '`') {
            var q = p;
            while (q < n && text.charAt(q) === '`') q++;
            if (q - p === tickLen) {
              found = q;
              break;
            }
            p = q;
          } else {
            p++;
          }
        }

        if (found !== -1) {
          blank(i, found);
          i = found;
          continue;
        }
      }

      i++;
    }

    return chars.join('');
  }

  function scanImages(body) {
    var src = String(body == null ? '' : body);
    var masked = maskCode(src);
    var refs = [];
    var m;

    var mdRe = /!\[([^\]\n]*)\]\(\s*(<[^>\n]*>|(?:[^\s()\\]|\\.)+)(?:\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\)))?\s*\)/g;
    mdRe.lastIndex = 0;
    while ((m = mdRe.exec(masked))) {
      var full = m[0];
      var token = m[2];
      var open = full.indexOf('](');
      var p = open + 2;
      while (p < full.length && /\s/.test(full.charAt(p))) p++;
      var angle = token.charAt(0) === '<' && token.charAt(token.length - 1) === '>';
      var path = angle ? token.slice(1, -1) : token;
      path = path.replace(/\\(.)/g, '$1');

      if (isLocalImagePath(path)) {
        refs.push({
          kind: 'markdown',
          start: m.index,
          end: m.index + full.length,
          path: path,
          pathStart: m.index + p,
          pathEnd: m.index + p + token.length,
          angle: angle,
          alt: m[1],
          title: m[3] ? unquoteYaml(m[3]) : ''
        });
      }
    }

    var wikiRe = /!\[\[([^\[\]|\n]+?)(?:\|([^\[\]\n]*))?\]\]/g;
    wikiRe.lastIndex = 0;
    while ((m = wikiRe.exec(masked))) {
      var wikiPath = m[1].trim();
      if (!isLocalImagePath(wikiPath)) continue;
      refs.push({
        kind: 'obsidian',
        start: m.index,
        end: m.index + m[0].length,
        path: wikiPath,
        pathStart: m.index,
        pathEnd: m.index + m[0].length,
        angle: false,
        alt: (m[2] || '').trim(),
        title: ''
      });
    }

    var imgRe = /<img\b[^>]*>/gi;
    imgRe.lastIndex = 0;
    while ((m = imgRe.exec(masked))) {
      var tag = m[0];
      var srcRe = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
      var sm = srcRe.exec(tag);
      if (!sm) continue;
      var value = sm[1] != null ? sm[1] : (sm[2] != null ? sm[2] : (sm[3] != null ? sm[3] : ''));
      if (!isLocalImagePath(value)) continue;
      var valIndex = tag.lastIndexOf(value);
      if (valIndex === -1) continue;

      refs.push({
        kind: 'html',
        start: m.index,
        end: m.index + tag.length,
        path: value,
        pathStart: m.index + valIndex,
        pathEnd: m.index + valIndex + value.length,
        angle: false,
        alt: '',
        title: ''
      });
    }

    refs.sort(function (a, b) { return a.start - b.start; });
    return refs;
  }

  function matchImages(refs, files, mdRelPath) {
    var mdDir = dirname(mdRelPath);
    var byRel = {};
    var byName = {};

    files.forEach(function (file) {
      var rel = normalizeImagePath(file.relPath || file.webkitRelativePath || file.name);
      var name = basename(rel);
      var relKey = rel.toLowerCase();
      if (!byRel[relKey]) byRel[relKey] = file;

      var nameKey = name.toLowerCase();
      if (!byName[nameKey]) byName[nameKey] = [];
      byName[nameKey].push(file);
    });

    var outputByFile = {};
    var usedOutputs = {};
    var matches = [];
    var missing = [];

    refs.forEach(function (ref) {
      var rawPath = String(ref.path).split(/[?#]/)[0];
      var norm = cleanPath(rawPath);
      var hit = null;
      var candidates = [];

      if (mdDir) candidates.push(resolveRel(mdDir, norm));
      candidates.push(resolveRel('', norm));

      for (var i = 0; i < candidates.length; i++) {
        var key = candidates[i].toLowerCase();
        if (byRel[key]) {
          hit = byRel[key];
          break;
        }
      }

      if (!hit) {
        var nameKey = basename(norm).toLowerCase();
        var list = byName[nameKey];
        if (list && list.length) hit = list[0];
      }

      if (!hit) {
        missing.push({ ref: ref, path: ref.path });
        return;
      }

      var fileKey = normalizeImagePath(hit.relPath || hit.webkitRelativePath || hit.name);
      var actualFile = hit.file || hit;
      var entry = outputByFile[fileKey];
      if (!entry) {
        var base = safeImageName(hit.name || basename(fileKey));
        var outName = base;
        var n = 2;
        while (usedOutputs[outName.toLowerCase()] && usedOutputs[outName.toLowerCase()] !== fileKey) {
          outName = addNameSuffix(base, n++);
        }
        usedOutputs[outName.toLowerCase()] = fileKey;
        entry = { file: actualFile, record: hit, outName: outName, relPath: fileKey };
        outputByFile[fileKey] = entry;
      }

      matches.push({ ref: ref, file: actualFile, record: hit, outName: entry.outName });
    });

    var uploads = Object.keys(outputByFile).map(function (key) { return outputByFile[key]; });
    return { matches: matches, missing: missing, uploads: uploads };
  }

  function rewriteImages(body, matches) {
    var edits = matches.map(function (match) {
      var ref = match.ref;
      var replacement;

      if (ref.kind === 'obsidian') {
        var alt = ref.alt && !/^\d+(?:x\d+)?$/i.test(ref.alt) ? ref.alt.replace(/\]/g, '\\]') : '';
        replacement = '![' + alt + '](' + formatImagePath(match.outName) + ')';
      } else if (ref.kind === 'html') {
        replacement = String(match.outName)
          .replace(/&/g, '&amp;')
          .replace(/"/g, '&quot;')
          .replace(/#/g, '%23')
          .replace(/\?/g, '%3F');
      } else {
        replacement = formatImagePath(match.outName, ref.angle);
      }

      return { start: ref.pathStart, end: ref.pathEnd, text: replacement };
    });

    edits.sort(function (a, b) { return b.start - a.start; });

    var out = String(body == null ? '' : body);
    edits.forEach(function (edit) {
      out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
    });
    return out;
  }

  /* ==========================================================================
   * GitHub
   * ========================================================================== */

  function GitHubError(status, message, path) {
    this.name = 'GitHubError';
    this.message = message || ('GitHub API 返回 ' + status);
    this.status = status;
    this.path = path;
  }
  GitHubError.prototype = Object.create(Error.prototype);
  GitHubError.prototype.constructor = GitHubError;

  function UserError(message) {
    this.name = 'UserError';
    this.message = message;
  }
  UserError.prototype = Object.create(Error.prototype);
  UserError.prototype.constructor = UserError;

  function encodeRepoPath(path) {
    return String(path).split('/').map(encodeURIComponent).join('/');
  }

  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function fileToBase64(file) {
    if (typeof file.arrayBuffer === 'function') {
      return file.arrayBuffer().then(function (buffer) {
        return bytesToBase64(new Uint8Array(buffer));
      });
    }
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || '');
        var comma = result.indexOf(',');
        resolve(comma === -1 ? result : result.slice(comma + 1));
      };
      reader.onerror = function () { reject(reader.error || new Error('读取图片失败')); };
      reader.readAsDataURL(file);
    });
  }

  function readCmsToken() {
    try {
      for (var i = 0; i < TOKEN_KEYS.length; i++) {
        var raw = window.localStorage.getItem(TOKEN_KEYS[i]);
        if (!raw) continue;

        var obj;
        try {
          obj = JSON.parse(raw);
        } catch (err) {
          continue;
        }
        if (!obj || typeof obj !== 'object') continue;

        var account = obj.account && typeof obj.account === 'object' ? obj.account : null;
        var token = obj.token || obj.access_token || (account && (account.token || account.access_token));
        if (typeof token !== 'string' || !token) continue;

        return {
          token: token,
          login: obj.login || obj.name || (account && (account.login || account.name)) || '',
          key: TOKEN_KEYS[i]
        };
      }
    } catch (err) {
      /* localStorage 不可用时按未登录处理 */
    }
    return null;
  }

  function createGitHubClient(token) {
    return function gh(path, options) {
      var opts = options || {};
      var headers = {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2022-11-28'
      };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

      return fetch(API_BASE + '/repos/' + OWNER_REPO + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
      }).then(function (res) {
        if (opts.allow404 && res.status === 404) return null;
        if (!res.ok) {
          return res.text().then(function (text) {
            var message = '';
            try {
              message = (JSON.parse(text) || {}).message || '';
            } catch (err) {
              message = text.slice(0, 200);
            }
            throw new GitHubError(res.status, message, path);
          });
        }
        if (res.status === 204) return null;
        return res.json();
      });
    };
  }

  function humanGitHubError(err) {
    if (err && err.name === 'GitHubError') {
      if (err.status === 401) return 'GitHub 登录已失效，请刷新后台重新登录后再试。';
      if (err.status === 403) {
        return '当前账号没有仓库写入权限，或触发了 GitHub 频率限制' +
          (err.message ? '（' + err.message + '）' : '') + '。';
      }
      if (err.status === 404) return '仓库、分支或文件不存在，或当前账号无权访问。';
      if (err.status === 409 || err.status === 422) return '远端分支刚刚更新，请关闭弹窗后重试。';
      return 'GitHub 返回 ' + err.status + (err.message ? '：' + err.message : '');
    }
    if (err && err.name === 'TypeError') {
      if (/fetch|network|load failed/i.test(err.message || '')) {
        return '网络请求失败，请检查网络或代理后重试。';
      }
      return (err.message || '页面脚本错误') + '。';
    }
    return (err && err.message) || String(err);
  }

  /* ==========================================================================
   * 浏览器 UI
   * ========================================================================== */

  var CSS = [
    '.mdimp-launch{position:fixed;right:20px;bottom:18px;z-index:2147482000;padding:7px 12px;',
    'border:1px solid #b9b1a0;border-radius:2px;background:#fcfbf8;color:#1f1c19;',
    'font:12px/1.2 "JBMono",ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.06em;',
    'cursor:pointer;box-shadow:none}',
    '.mdimp-launch:hover{background:#f2ede2}',
    '.mdimp-overlay{position:fixed;inset:0;z-index:2147482100;display:flex;align-items:center;',
    'justify-content:center;padding:20px;background:rgba(31,28,25,.30)}',
    '.mdimp-overlay[hidden]{display:none!important}',
    '.mdimp-modal{width:min(780px,100%);max-height:88vh;display:flex;flex-direction:column;',
    'background:#fcfbf8;color:#1f1c19;border:1px solid #c9c1b0;border-radius:2px;box-shadow:none;',
    'font:13px/1.6 ui-sans-serif,-apple-system,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}',
    '.mdimp-modal *{box-sizing:border-box}',
    '.mdimp-modal [hidden]{display:none!important}',
    '.mdimp-head{display:flex;align-items:flex-start;gap:12px;padding:16px 20px 12px;border-bottom:1px solid #e3dccd}',
    '.mdimp-title{margin:0;flex:1;font:600 18px/1.3 Georgia,"Songti SC","SimSun",serif;letter-spacing:.02em}',
    '.mdimp-sub{margin:2px 0 0;color:#736b5d;font-size:12px}',
    '.mdimp-x{border:0;background:transparent;color:#736b5d;font:20px/1 serif;padding:2px 4px;cursor:pointer}',
    '.mdimp-x:hover{color:#1f1c19}',
    '.mdimp-body{padding:16px 20px;overflow:auto;flex:1;min-height:0}',
    '.mdimp-section+.mdimp-section{margin-top:15px;padding-top:14px;border-top:1px solid #e7e1d4}',
    '.mdimp-section-title{margin:0 0 8px;font:600 12px/1.4 "JBMono",ui-monospace,monospace;letter-spacing:.08em;color:#5f584c}',
    '.mdimp-drop{border:1px dashed #b9b1a0;background:#faf7f0;border-radius:2px;padding:18px 14px;text-align:center;color:#5f584c}',
    '.mdimp-drop.is-over{background:#f0eadc;border-color:#1f1c19;color:#1f1c19}',
    '.mdimp-drop b{color:#1f1c19;font-weight:600}',
    '.mdimp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
    '.mdimp-btn{font:inherit;font-size:12px;line-height:1.4;padding:6px 11px;border:1px solid #bbb3a2;',
    'border-radius:2px;background:#fcfbf8;color:#1f1c19;cursor:pointer;box-shadow:none}',
    '.mdimp-btn:hover:not(:disabled){background:#f1ece0}',
    '.mdimp-btn:disabled{opacity:.45;cursor:default}',
    '.mdimp-btn--primary{background:#1f1c19;border-color:#1f1c19;color:#fcfbf8}',
    '.mdimp-btn--primary:hover:not(:disabled){background:#3a352e}',
    '.mdimp-btn--text{border-color:transparent;background:transparent;color:#6b6356;padding-left:2px;padding-right:2px}',
    '.mdimp-btn--text:hover:not(:disabled){background:transparent;color:#1f1c19;text-decoration:underline}',
    '.mdimp-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
    '.mdimp-field{min-width:0}',
    '.mdimp-field+.mdimp-field{margin-top:10px}',
    '.mdimp-row .mdimp-field+.mdimp-field{margin-top:0}',
    '.mdimp-label{display:block;margin:0 0 4px;font-size:12px;color:#5f584c}',
    '.mdimp-input,.mdimp-textarea,.mdimp-select{width:100%;background:#fffefa;border:1px solid #cbc4b4;',
    'border-radius:2px;padding:6px 8px;color:#1f1c19;font:inherit;box-shadow:none}',
    '.mdimp-textarea{resize:vertical;min-height:66px}',
    '.mdimp-input:focus,.mdimp-textarea:focus,.mdimp-select:focus{border-color:#1f1c19;outline:1px solid #1f1c19;outline-offset:0}',
    '.mdimp-hint{margin:4px 0 0;font-size:11px;color:#7a7264;word-break:break-all}',
    '.mdimp-hint.is-error{color:#a3382a}',
    '.mdimp-checks{display:flex;flex-wrap:wrap;gap:14px;margin-top:10px}',
    '.mdimp-check{display:flex;align-items:center;gap:6px;font-size:12px;color:#4c463c}',
    '.mdimp-check input{margin:0;accent-color:#1f1c19}',
    '.mdimp-auth{border:1px solid #d8cfbd;background:#faf6ec;border-radius:2px;padding:9px 11px;font-size:12px}',
    '.mdimp-auth.is-warn{border-color:#dfb7aa;background:#fdf3ef;color:#7a2e1f}',
    '.mdimp-auth-line{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
    '.mdimp-dot{width:6px;height:6px;border-radius:50%;background:#5c7a4a;display:inline-block}',
    '.mdimp-token{margin-top:9px;font-size:12px;color:#6b6356}',
    '.mdimp-token summary{cursor:pointer}',
    '.mdimp-token .mdimp-field{margin-top:7px}',
    '.mdimp-filebar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:#6b6356}',
    '.mdimp-mdfile{display:flex;align-items:center;gap:8px;margin-top:8px}',
    '.mdimp-mdfile label{font-size:12px;color:#5f584c;white-space:nowrap}',
    '.mdimp-scan-head{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:#6b6356}',
    '.mdimp-scan-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:7px}',
    '.mdimp-scan-title{margin:0 0 3px;font-size:11px;color:#6b6356;font-weight:600}',
    '.mdimp-list{list-style:none;margin:0;padding:0;font:11px/1.55 "JBMono",ui-monospace,SFMono-Regular,Consolas,monospace}',
    '.mdimp-list li{display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px dotted #e4ddcf;word-break:break-all}',
    '.mdimp-list .mdimp-name{min-width:0}',
    '.mdimp-list .mdimp-size{color:#8a8273;white-space:nowrap}',
    '.mdimp-list--missing li{color:#a3382a}',
    '.mdimp-empty{margin:3px 0 0;font-size:11px;color:#8a8273}',
    '.mdimp-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 20px;border-top:1px solid #ded7c8;background:#f8f4ea}',
    '.mdimp-status{flex:1;min-width:160px;font-size:12px;color:#6b6356}',
    '.mdimp-status.is-error{color:#a3382a}',
    '.mdimp-result{padding:22px 20px 26px}',
    '.mdimp-result h3{margin:0 0 10px;font:600 18px/1.3 Georgia,"Songti SC","SimSun",serif}',
    '.mdimp-result p{margin:6px 0}',
    '.mdimp-mono{font:12px/1.5 "JBMono",ui-monospace,SFMono-Regular,Consolas,monospace;word-break:break-all}',
    '.mdimp-result-actions{display:flex;gap:8px;margin-top:16px}',
    '@media (max-width:640px){.mdimp-row,.mdimp-scan-grid{grid-template-columns:1fr}',
    '.mdimp-overlay{padding:0}.mdimp-modal{max-height:100vh;height:100vh;border:0;border-radius:0}}'
  ].join('');

  var HTML = [
    '<button type="button" class="mdimp-launch" id="mdimp-launch" title="从本地 Markdown 导入文章">导入 .md</button>',
    '<div class="mdimp-overlay" id="mdimp-overlay" hidden>',
    '  <div class="mdimp-modal" role="dialog" aria-modal="true" aria-labelledby="mdimp-dialog-title">',
    '    <div class="mdimp-head">',
    '      <div style="flex:1;min-width:0">',
    '        <h2 class="mdimp-title" id="mdimp-dialog-title">导入 Markdown 文章</h2>',
    '        <p class="mdimp-sub">选择一个 .md，或连同图片 / 整个文章文件夹一起导入。正文与简介不会被改写。</p>',
    '      </div>',
    '      <button type="button" class="mdimp-x" id="mdimp-close" aria-label="关闭">×</button>',
    '    </div>',
    '    <div class="mdimp-body" id="mdimp-form">',
    '      <div class="mdimp-section">',
    '        <div class="mdimp-auth" id="mdimp-auth"></div>',
    '        <details class="mdimp-token" id="mdimp-token-details">',
    '          <summary>手动填写 Token（兜底，仅保存在内存）</summary>',
    '          <div class="mdimp-field">',
    '            <label class="mdimp-label" for="mdimp-token">GitHub Token</label>',
    '            <input class="mdimp-input" id="mdimp-token" type="password" autocomplete="off" spellcheck="false" placeholder="ghp_… / github_pat_…">',
    '            <p class="mdimp-hint">不会写入 localStorage，关闭页面即清除。</p>',
    '          </div>',
    '        </details>',
    '      </div>',
    '      <div class="mdimp-section">',
    '        <h3 class="mdimp-section-title">1 · 选择文件</h3>',
    '        <div class="mdimp-drop" id="mdimp-drop">',
    '          把 <b>.md</b>、<b>.md + 图片</b>，或<b>整个文章文件夹</b>拖到这里',
    '        </div>',
    '        <div class="mdimp-actions">',
    '          <button type="button" class="mdimp-btn" id="mdimp-pick-files">选择 .md / 图片</button>',
    '          <button type="button" class="mdimp-btn" id="mdimp-pick-folder">选择文件夹</button>',
    '          <button type="button" class="mdimp-btn mdimp-btn--text" id="mdimp-clear" hidden>清空已选</button>',
    '        </div>',
    '        <input type="file" id="mdimp-file-input" multiple accept=".md,.markdown,image/*" hidden>',
    '        <input type="file" id="mdimp-folder-input" webkitdirectory directory multiple hidden>',
    '        <div class="mdimp-filebar" id="mdimp-file-summary" style="margin-top:10px">尚未选择文件。</div>',
    '        <div class="mdimp-mdfile" id="mdimp-mdfile-row" hidden>',
    '          <label for="mdimp-md-select">当前文章</label>',
    '          <select class="mdimp-select" id="mdimp-md-select" style="flex:1;min-width:0"></select>',
    '        </div>',
    '      </div>',
    '      <div class="mdimp-section">',
    '        <h3 class="mdimp-section-title">2 · 文章信息</h3>',
    '        <div class="mdimp-field">',
    '          <label class="mdimp-label" for="mdimp-title">标题</label>',
    '          <input class="mdimp-input" id="mdimp-title" type="text" autocomplete="off">',
    '        </div>',
    '        <div class="mdimp-row" style="margin-top:10px">',
    '          <div class="mdimp-field">',
    '            <label class="mdimp-label" for="mdimp-slug">文章目录（slug）</label>',
    '            <input class="mdimp-input" id="mdimp-slug" type="text" autocomplete="off" spellcheck="false">',
    '            <p class="mdimp-hint" id="mdimp-slug-hint"></p>',
    '          </div>',
    '          <div class="mdimp-field">',
    '            <label class="mdimp-label" for="mdimp-date">日期</label>',
    '            <input class="mdimp-input" id="mdimp-date" type="text" autocomplete="off" spellcheck="false">',
    '            <p class="mdimp-hint">东八区，例如 2026-12-04 12:00:00+08:00</p>',
    '          </div>',
    '        </div>',
    '        <div class="mdimp-field">',
    '          <label class="mdimp-label" for="mdimp-description">简介</label>',
    '          <textarea class="mdimp-textarea" id="mdimp-description" rows="3" placeholder="留空即为空简介，不会自动截取正文。"></textarea>',
    '        </div>',
    '        <div class="mdimp-field">',
    '          <label class="mdimp-label" for="mdimp-tags">标签（逗号分隔）</label>',
    '          <input class="mdimp-input" id="mdimp-tags" type="text" autocomplete="off">',
    '        </div>',
    '        <div class="mdimp-checks">',
    '          <label class="mdimp-check"><input type="checkbox" id="mdimp-draft"> 存为草稿</label>',
    '          <label class="mdimp-check"><input type="checkbox" id="mdimp-overwrite"> 覆盖同名目录文章</label>',
    '        </div>',
    '      </div>',
    '      <div class="mdimp-section">',
    '        <h3 class="mdimp-section-title">3 · 图片</h3>',
    '        <div class="mdimp-scan-head"><span>按正文中的本地图片引用扫描</span><span id="mdimp-scan-count"></span></div>',
    '        <p class="mdimp-empty" id="mdimp-scan-empty">尚未选择 .md。</p>',
    '        <div class="mdimp-scan-grid" id="mdimp-scan-grid" hidden>',
    '          <div>',
    '            <h4 class="mdimp-scan-title">已匹配</h4>',
    '            <ul class="mdimp-list" id="mdimp-matched"></ul>',
    '          </div>',
    '          <div>',
    '            <h4 class="mdimp-scan-title">缺失（请补选图片）</h4>',
    '            <ul class="mdimp-list mdimp-list--missing" id="mdimp-missing"></ul>',
    '          </div>',
    '        </div>',
    '      </div>',
    '    </div>',
    '    <div class="mdimp-result" id="mdimp-result" hidden>',
    '      <h3>已提交</h3>',
    '      <p class="mdimp-mono" id="mdimp-result-commit"></p>',
    '      <p class="mdimp-mono" id="mdimp-result-path"></p>',
    '      <p class="mdimp-mono" id="mdimp-result-images"></p>',
    '      <p>GitHub Pages 通常需要 60–90 秒重新部署。稍后点「刷新后台」即可看到文章。</p>',
    '      <div class="mdimp-result-actions">',
    '        <button type="button" class="mdimp-btn mdimp-btn--primary" id="mdimp-refresh">刷新后台</button>',
    '        <button type="button" class="mdimp-btn" id="mdimp-result-close">关闭</button>',
    '      </div>',
    '    </div>',
    '    <div class="mdimp-foot" id="mdimp-foot">',
    '      <div class="mdimp-status" id="mdimp-status" aria-live="polite"></div>',
    '      <button type="button" class="mdimp-btn" id="mdimp-cancel">取消</button>',
    '      <button type="button" class="mdimp-btn mdimp-btn--primary" id="mdimp-submit">导入并提交</button>',
    '    </div>',
    '  </div>',
    '</div>'
  ].join('\n');

  function initUI() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (window.__mdimpLoaded) return;
    window.__mdimpLoaded = true;

    var style = document.createElement('style');
    style.id = 'mdimp-style';
    style.textContent = CSS;
    document.head.appendChild(style);

    var root = document.createElement('div');
    root.className = 'mdimp-root';
    root.innerHTML = HTML;
    document.body.appendChild(root);

    var $ = function (id) { return document.getElementById(id); };
    var els = {
      launch: $('mdimp-launch'),
      overlay: $('mdimp-overlay'),
      modal: root.querySelector('.mdimp-modal'),
      close: $('mdimp-close'),
      form: $('mdimp-form'),
      result: $('mdimp-result'),
      foot: $('mdimp-foot'),
      auth: $('mdimp-auth'),
      tokenDetails: $('mdimp-token-details'),
      token: $('mdimp-token'),
      drop: $('mdimp-drop'),
      pickFiles: $('mdimp-pick-files'),
      pickFolder: $('mdimp-pick-folder'),
      clear: $('mdimp-clear'),
      fileInput: $('mdimp-file-input'),
      folderInput: $('mdimp-folder-input'),
      fileSummary: $('mdimp-file-summary'),
      mdRow: $('mdimp-mdfile-row'),
      mdSelect: $('mdimp-md-select'),
      title: $('mdimp-title'),
      slug: $('mdimp-slug'),
      slugHint: $('mdimp-slug-hint'),
      date: $('mdimp-date'),
      description: $('mdimp-description'),
      tags: $('mdimp-tags'),
      draft: $('mdimp-draft'),
      overwrite: $('mdimp-overwrite'),
      scanCount: $('mdimp-scan-count'),
      scanEmpty: $('mdimp-scan-empty'),
      scanGrid: $('mdimp-scan-grid'),
      matched: $('mdimp-matched'),
      missing: $('mdimp-missing'),
      status: $('mdimp-status'),
      cancel: $('mdimp-cancel'),
      submit: $('mdimp-submit'),
      resultCommit: $('mdimp-result-commit'),
      resultPath: $('mdimp-result-path'),
      resultImages: $('mdimp-result-images'),
      refresh: $('mdimp-refresh'),
      resultClose: $('mdimp-result-close')
    };

    var state = {
      open: false,
      busy: false,
      done: false,
      mdFiles: [],
      images: [],
      currentKey: '',
      currentFile: null,
      parsed: null,
      scan: { matches: [], missing: [], uploads: [] },
      loadSeq: 0,
      manualToken: '',
      lastFocus: null
    };

    function setStatus(text, isError) {
      els.status.textContent = text || '';
      els.status.classList.toggle('is-error', !!isError);
    }

    function setBusy(busy) {
      state.busy = busy;
      els.submit.disabled = busy;
      els.cancel.disabled = busy;
      els.close.disabled = busy;
      els.pickFiles.disabled = busy;
      els.pickFolder.disabled = busy;
      els.clear.disabled = busy;
      els.mdSelect.disabled = busy;
      els.submit.textContent = busy ? '正在导入…' : '导入并提交';
    }

    function updateSlugHint() {
      var slug = els.slug.value.trim();
      if (!slug) {
        els.slugHint.textContent = '';
        els.slugHint.classList.remove('is-error');
        return;
      }
      var err = validateSlug(slug);
      if (err) {
        els.slugHint.textContent = err;
        els.slugHint.classList.add('is-error');
        return;
      }
      var note = /^post-\d{8}$/.test(slug) ? '（未能从标题提取英文，建议改为英文短名）' : '';
      els.slugHint.textContent = '将写入 ' + POSTS_DIR + '/' + slug + '/index.md' + note;
      els.slugHint.classList.remove('is-error');
    }

    function currentToken() {
      if (state.manualToken) return { token: state.manualToken, login: '', manual: true };
      return readCmsToken();
    }

    function smallButton(label, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mdimp-btn mdimp-btn--text';
      b.style.fontSize = '11px';
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    }

    function renderAuth() {
      var manual = state.manualToken.trim();
      var info = readCmsToken();
      els.auth.textContent = '';
      els.auth.classList.remove('is-warn');

      var line = document.createElement('div');
      line.className = 'mdimp-auth-line';

      if (manual) {
        var dot = document.createElement('span');
        dot.className = 'mdimp-dot';
        line.appendChild(dot);
        var text = document.createElement('span');
        text.textContent = '将使用手动填写的 Token（仅保存在内存）。';
        line.appendChild(text);
        line.appendChild(smallButton('重新检测登录态', function () {
          state.manualToken = '';
          els.token.value = '';
          renderAuth();
        }));
        els.auth.appendChild(line);
        return;
      }

      if (info) {
        var dot2 = document.createElement('span');
        dot2.className = 'mdimp-dot';
        line.appendChild(dot2);
        var text2 = document.createElement('span');
        text2.textContent = '已读取 Sveltia 的 GitHub 登录态' + (info.login ? '（@' + info.login + '）' : '') + '。';
        line.appendChild(text2);
        line.appendChild(smallButton('重新检测', renderAuth));
        els.auth.appendChild(line);
        return;
      }

      els.auth.classList.add('is-warn');
      var text3 = document.createElement('span');
      text3.textContent = '请先在后台登录 GitHub。未检测到可用的登录态。';
      line.appendChild(text3);
      line.appendChild(smallButton('重新检测', function () {
        renderAuth();
        if (!readCmsToken()) setStatus('仍未检测到登录态，可展开下方手动填写 Token。', true);
      }));
      line.appendChild(smallButton('手动填写 Token', function () {
        els.tokenDetails.open = true;
        els.token.focus();
      }));
      els.auth.appendChild(line);
    }

    function keyOf(relPath) {
      return String(relPath || '').toLowerCase();
    }

    function isIndexFile(relPath) {
      return /^index\.(?:md|markdown)$/i.test(basename(relPath));
    }

    function refreshFileSummary() {
      var total = state.mdFiles.length + state.images.length;
      if (!total) {
        els.fileSummary.textContent = '尚未选择文件。';
        els.clear.hidden = true;
        els.mdRow.hidden = true;
        return;
      }

      var parts = [];
      if (state.mdFiles.length) parts.push(state.mdFiles.length + ' 篇 .md');
      if (state.images.length) parts.push(state.images.length + ' 张图片');
      els.fileSummary.textContent = '已选 ' + parts.join('，') + '。可以继续追加图片或 Markdown。';
      els.clear.hidden = false;
      els.mdRow.hidden = !state.mdFiles.length;
    }

    function renderMdOptions() {
      els.mdSelect.textContent = '';
      state.mdFiles.forEach(function (item) {
        var opt = document.createElement('option');
        opt.value = item.key;
        opt.textContent = item.relPath;
        els.mdSelect.appendChild(opt);
      });
      if (state.currentKey) els.mdSelect.value = state.currentKey;
      els.mdSelect.disabled = state.busy || state.mdFiles.length < 2;
    }

    function clearScan() {
      state.scan = { matches: [], missing: [], uploads: [] };
      els.scanCount.textContent = '';
      els.scanEmpty.hidden = false;
      els.scanEmpty.textContent = state.currentFile ? '正文中没有本地图片。' : '尚未选择 .md。';
      els.scanGrid.hidden = true;
      els.matched.textContent = '';
      els.missing.textContent = '';
    }

    function renderScan() {
      if (!state.currentFile || !state.parsed) {
        clearScan();
        return;
      }

      var refs = scanImages(state.parsed.body);
      var scan = matchImages(refs, state.images, state.currentFile.relPath);
      state.scan = scan;

      var matchedRefs = refs.length - scan.missing.length;
      els.scanCount.textContent = refs.length
        ? '已匹配引用 ' + matchedRefs + '/' + refs.length + ' · 图片 ' + scan.uploads.length + ' 张 · 缺失 ' + scan.missing.length
        : '';
      els.matched.textContent = '';
      els.missing.textContent = '';

      if (!refs.length) {
        els.scanEmpty.hidden = false;
        els.scanEmpty.textContent = '正文中没有本地图片。';
        els.scanGrid.hidden = true;
        return;
      }

      els.scanEmpty.hidden = true;
      els.scanGrid.hidden = false;

      scan.uploads.forEach(function (item) {
        var li = document.createElement('li');
        var name = document.createElement('span');
        name.className = 'mdimp-name';
        name.textContent = item.outName;
        if (item.outName !== basename(item.relPath)) name.title = item.relPath;
        var size = document.createElement('span');
        size.className = 'mdimp-size';
        size.textContent = formatSize(item.file.size);
        li.appendChild(name);
        li.appendChild(size);
        els.matched.appendChild(li);
      });

      if (!scan.uploads.length) {
        var empty = document.createElement('li');
        empty.textContent = '暂无';
        empty.style.color = '#8a8273';
        els.matched.appendChild(empty);
      }

      scan.missing.forEach(function (item) {
        var li = document.createElement('li');
        var name = document.createElement('span');
        name.className = 'mdimp-name';
        name.textContent = item.path;
        var tag = document.createElement('span');
        tag.className = 'mdimp-size';
        tag.textContent = '缺少';
        li.appendChild(name);
        li.appendChild(tag);
        els.missing.appendChild(li);
      });

      if (!scan.missing.length) {
        var none = document.createElement('li');
        none.textContent = '无';
        none.style.color = '#8a8273';
        els.missing.appendChild(none);
      }
    }

    function applyMeta(meta) {
      els.title.value = meta.title || '';
      els.description.value = meta.description || '';
      els.date.value = meta.date || '';
      els.draft.checked = !!meta.draft;
      els.tags.value = (meta.tags || []).join(', ');
      els.slug.value = suggestSlug(state.currentFile.relPath, meta.title, new Date());
      updateSlugHint();
    }

    function loadMarkdown(file) {
      var seq = ++state.loadSeq;
      state.currentKey = file.key;
      state.currentFile = file;
      state.parsed = null;
      refreshFileSummary();
      renderMdOptions();
      clearScan();
      setStatus('正在读取 ' + file.relPath + '…');

      file.file.text().then(function (text) {
        if (seq !== state.loadSeq) return;
        var parsed = parseFrontMatter(text);
        state.parsed = parsed;
        applyMeta(makeInitialMeta(parsed, file.relPath, new Date()));
        renderScan();
        setStatus('');
      }).catch(function (err) {
        if (seq !== state.loadSeq) return;
        setStatus('读取 Markdown 失败：' + ((err && err.message) || err), true);
      });
    }

    function mergeFiles(items) {
      var added = { md: 0, images: 0, ignored: 0 };
      var mdChanged = false;
      var currentReplaced = false;
      var indexAdded = false;

      items.forEach(function (item) {
        var file = item.file;
        var relPath = cleanPath(item.relPath || file.webkitRelativePath || file.name);
        var name = file.name || basename(relPath);

        if (MARKDOWN_EXT_RE.test(name)) {
          var key = keyOf(relPath);
          var existing = -1;
          for (var i = 0; i < state.mdFiles.length; i++) {
            if (state.mdFiles[i].key === key) {
              existing = i;
              break;
            }
          }
          var record = { key: key, relPath: relPath, file: file };
          if (existing === -1) {
            state.mdFiles.push(record);
            added.md++;
            if (isIndexFile(relPath)) indexAdded = true;
          } else {
            state.mdFiles[existing] = record;
            if (key === state.currentKey) currentReplaced = true;
          }
          mdChanged = true;
          return;
        }

        if ((file.type && file.type.indexOf('image/') === 0) || IMAGE_EXT_RE.test(name)) {
          var imgKey = keyOf(relPath);
          var recordImg = {
            key: imgKey,
            relPath: relPath,
            name: name,
            size: file.size,
            lastModified: file.lastModified,
            file: file
          };
          var duplicate = -1;
          for (var j = 0; j < state.images.length; j++) {
            if (state.images[j].key === imgKey) {
              duplicate = j;
              break;
            }
          }
          if (duplicate === -1) {
            state.images.push(recordImg);
            added.images++;
          } else {
            state.images[duplicate] = recordImg;
          }
          return;
        }

        added.ignored++;
      });

      refreshFileSummary();

      if (mdChanged) {
        var stillThere = state.mdFiles.find(function (item) { return item.key === state.currentKey; });
        var preferredIndex = state.mdFiles.find(function (item) { return isIndexFile(item.relPath); });
        var shouldSwitchToIndex = !!(indexAdded && preferredIndex && (!stillThere || !isIndexFile(stillThere.relPath)));
        if (!stillThere || shouldSwitchToIndex) {
          var preferred = preferredIndex || state.mdFiles[0];
          if (preferred) loadMarkdown(preferred);
        } else if (currentReplaced) {
          loadMarkdown(stillThere);
        } else {
          renderMdOptions();
        }
      } else {
        renderScan();
      }

      if (added.md || added.images) {
        var bits = [];
        if (added.md) bits.push('加入 ' + added.md + ' 篇 .md');
        if (added.images) bits.push('加入 ' + added.images + ' 张图片');
        if (added.ignored) bits.push('忽略 ' + added.ignored + ' 个非图片 / 非 Markdown 文件');
        setStatus(bits.join('，') + '。');
      } else if (added.ignored) {
        setStatus('没有可导入的文件（已忽略 ' + added.ignored + ' 个）。', true);
      }
    }

    function addFilesFromList(fileList) {
      var items = [];
      for (var i = 0; i < fileList.length; i++) {
        var file = fileList[i];
        items.push({ file: file, relPath: file.webkitRelativePath || file.name });
      }
      mergeFiles(items);
    }

    function readEntry(entry, out) {
      if (!entry) return Promise.resolve();
      if (entry.isFile) {
        return new Promise(function (resolve, reject) {
          entry.file(function (file) {
            out.push({ file: file, relPath: (entry.fullPath || file.name).replace(/^\/+/, '') });
            resolve();
          }, reject);
        });
      }
      if (entry.isDirectory) {
        if (/^(?:\.|node_modules$|__MACOSX$)/.test(entry.name || '')) return Promise.resolve();
        var reader = entry.createReader();
        var next = function () {
          return new Promise(function (resolve, reject) {
            reader.readEntries(resolve, reject);
          }).then(function (batch) {
            if (!batch.length) return undefined;
            return batch.reduce(function (chain, child) {
              return chain.then(function () { return readEntry(child, out); });
            }, Promise.resolve()).then(next);
          });
        };
        return next();
      }
      return Promise.resolve();
    }

    function handleDrop(event) {
      event.preventDefault();
      event.stopPropagation();
      els.drop.classList.remove('is-over');
      if (state.busy) return;

      var dt = event.dataTransfer;
      if (!dt) return;

      var roots = [];
      var direct = [];
      if (dt.items && dt.items.length) {
        for (var i = 0; i < dt.items.length; i++) {
          var item = dt.items[i];
          var entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
          if (entry) {
            roots.push(entry);
          } else {
            var file = item.getAsFile ? item.getAsFile() : null;
            if (file) direct.push({ file: file, relPath: file.name });
          }
        }
      } else if (dt.files) {
        for (var j = 0; j < dt.files.length; j++) {
          direct.push({ file: dt.files[j], relPath: dt.files[j].name });
        }
      }

      setStatus('正在读取拖入的文件…');
      var collected = direct.slice();
      roots.reduce(function (chain, entry) {
        return chain.then(function () { return readEntry(entry, collected); });
      }, Promise.resolve()).then(function () {
        mergeFiles(collected);
      }).catch(function (err) {
        setStatus('读取拖入文件失败：' + ((err && err.message) || err), true);
      });
    }

    function resetState() {
      state.mdFiles = [];
      state.images = [];
      state.currentKey = '';
      state.currentFile = null;
      state.parsed = null;
      state.scan = { matches: [], missing: [], uploads: [] };
      state.loadSeq++;
      state.done = false;
      els.fileInput.value = '';
      els.folderInput.value = '';
      els.title.value = '';
      els.slug.value = '';
      els.slugHint.textContent = '';
      els.slugHint.classList.remove('is-error');
      els.date.value = '';
      els.description.value = '';
      els.tags.value = '';
      els.draft.checked = false;
      els.overwrite.checked = false;
      els.mdSelect.textContent = '';
      els.result.hidden = true;
      els.form.hidden = false;
      els.foot.hidden = false;
      els.refresh.hidden = false;
      els.resultClose.hidden = false;
      refreshFileSummary();
      clearScan();
      setStatus('');
    }

    function openModal() {
      if (state.busy) return;
      if (state.done) resetState();
      state.done = false;
      state.open = true;
      state.lastFocus = document.activeElement;
      els.overlay.hidden = false;
      document.body.style.overflow = 'hidden';
      renderAuth();
      refreshFileSummary();
      renderMdOptions();
      renderScan();
      if (state.currentFile) {
        setTimeout(function () { els.title.focus(); }, 0);
      } else {
        setTimeout(function () { els.pickFiles.focus(); }, 0);
      }
    }

    function closeModal() {
      if (state.busy) return;
      state.open = false;
      els.overlay.hidden = true;
      document.body.style.overflow = '';
      if (state.done) resetState();
      if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
        try { state.lastFocus.focus(); } catch (err) { /* ignore */ }
      }
    }

    function showAuthNeeded() {
      els.tokenDetails.open = true;
      renderAuth();
      setStatus('请先在后台登录 GitHub，或展开「手动填写 Token」。', true);
      els.auth.scrollIntoView({ block: 'nearest' });
    }

    function validDate(value) {
      return /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value);
    }

    function submit() {
      if (state.busy) return;

      if (!state.currentFile || !state.parsed) {
        setStatus('请先选择一个 .md 文件。', true);
        els.pickFiles.focus();
        return;
      }

      var tokenInfo = currentToken();
      if (!tokenInfo || !tokenInfo.token) {
        showAuthNeeded();
        return;
      }

      var title = els.title.value.trim();
      if (!title) {
        setStatus('请填写标题。', true);
        els.title.focus();
        return;
      }

      var slug = els.slug.value.trim();
      var slugError = validateSlug(slug);
      if (slugError) {
        setStatus(slugError, true);
        els.slug.focus();
        return;
      }

      var date = els.date.value.trim() || formatBeijingDate(new Date());
      if (!validDate(date)) {
        setStatus('日期格式不正确，应为 YYYY-MM-DD HH:mm:ss+08:00。', true);
        els.date.focus();
        return;
      }

      var meta = {
        title: title,
        description: els.description.value,
        date: date,
        draft: !!els.draft.checked,
        tags: parseTagsInput(els.tags.value)
      };

      var refs = scanImages(state.parsed.body);
      var scan = matchImages(refs, state.images, state.currentFile.relPath);
      var body = rewriteImages(state.parsed.body, scan.matches);
      var markdown = buildMarkdown(state.parsed, meta, body);
      var uploads = scan.uploads;

      var gh = createGitHubClient(tokenInfo.token);
      var postPath = POSTS_DIR + '/' + slug + '/index.md';
      var dir = POSTS_DIR + '/' + slug;
      var overwrite = !!els.overwrite.checked;
      var commitSha = '';

      setBusy(true);
      setStatus('正在检查仓库…');

      gh('/git/ref/heads/' + BRANCH)
        .then(function (ref) {
          if (!ref || !ref.object || !ref.object.sha) throw new UserError('无法读取 main 分支，请稍后重试。');
          var headSha = ref.object.sha;

          return gh('/contents/' + encodeRepoPath(postPath) + '?ref=' + BRANCH, { allow404: true })
            .then(function (existing) {
              if (existing && !overwrite) {
                throw new UserError('目标目录已存在文章：' + postPath +
                  '。请修改 slug，或勾选「覆盖同名目录文章」后再试。');
              }
              return gh('/git/commits/' + headSha).then(function (commit) {
                return { headSha: headSha, baseTree: commit.tree.sha };
              });
            });
        })
        .then(function (ctx) {
          var blobChain = Promise.resolve();
          var imageShas = [];

          uploads.forEach(function (item, index) {
            blobChain = blobChain.then(function () {
              setStatus('正在上传图片 ' + (index + 1) + '/' + uploads.length + '…');
              return fileToBase64(item.file).then(function (base64) {
                return gh('/git/blobs', {
                  method: 'POST',
                  body: { content: base64, encoding: 'base64' }
                }).then(function (blob) {
                  imageShas.push({ path: dir + '/' + item.outName, sha: blob.sha });
                });
              });
            });
          });

          return blobChain.then(function () {
            setStatus(uploads.length ? '正在写入 index.md…' : '正在创建提交…');
            return gh('/git/blobs', {
              method: 'POST',
              body: { content: markdown, encoding: 'utf-8' }
            });
          }).then(function (mdBlob) {
            var tree = [{ path: dir + '/index.md', mode: '100644', type: 'blob', sha: mdBlob.sha }];
            imageShas.forEach(function (item) {
              tree.push({ path: item.path, mode: '100644', type: 'blob', sha: item.sha });
            });

            setStatus('正在创建目录树…');
            return gh('/git/trees', {
              method: 'POST',
              body: { base_tree: ctx.baseTree, tree: tree }
            }).then(function (treeRes) {
              var safeTitle = title.replace(/[\r\n]+/g, ' ').trim();
              setStatus('正在创建 commit…');
              return gh('/git/commits', {
                method: 'POST',
                body: {
                  message: 'posts: 导入「' + safeTitle + '」',
                  tree: treeRes.sha,
                  parents: [ctx.headSha]
                }
              });
            });
          });
        })
        .then(function (commit) {
          commitSha = commit.sha;
          setStatus('正在更新 main 分支…');
          return gh('/git/refs/heads/' + BRANCH, {
            method: 'PATCH',
            body: { sha: commitSha, force: false }
          });
        })
        .then(function () {
          setBusy(false);
          state.done = true;
          els.form.hidden = true;
          els.foot.hidden = true;
          els.result.hidden = false;
          els.resultCommit.textContent = 'commit ' + commitSha.slice(0, 7);
          els.resultPath.textContent = '路径 ' + postPath;
          els.resultImages.textContent = '图片 ' + uploads.length + ' 张';
          els.resultClose.focus();
        })
        .catch(function (err) {
          setBusy(false);
          if (err && err.name === 'UserError') {
            setStatus(err.message, true);
            if (err.message.indexOf('slug') !== -1) {
              els.slug.focus();
              els.slug.select();
            }
          } else {
            setStatus('导入失败：' + humanGitHubError(err), true);
          }
        });
    }

    /* 事件绑定 */
    els.launch.addEventListener('click', openModal);
    els.close.addEventListener('click', closeModal);
    els.cancel.addEventListener('click', closeModal);
    els.resultClose.addEventListener('click', closeModal);
    els.refresh.addEventListener('click', function () { window.location.reload(); });

    els.overlay.addEventListener('click', function (event) {
      if (event.target === els.overlay) closeModal();
    });

    document.addEventListener('keydown', function (event) {
      if (state.open && event.key === 'Escape' && !state.busy) closeModal();
    });

    els.modal.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!state.busy) closeModal();
        return;
      }
      event.stopPropagation();
    });

    window.addEventListener('dragover', function (event) {
      if (state.open) event.preventDefault();
    });
    window.addEventListener('drop', function (event) {
      if (state.open) event.preventDefault();
    });

    els.drop.addEventListener('dragover', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (!state.busy) els.drop.classList.add('is-over');
    });
    els.drop.addEventListener('dragleave', function () {
      els.drop.classList.remove('is-over');
    });
    els.drop.addEventListener('drop', handleDrop);

    els.pickFiles.addEventListener('click', function () { els.fileInput.click(); });
    els.pickFolder.addEventListener('click', function () { els.folderInput.click(); });

    els.fileInput.addEventListener('change', function () {
      if (els.fileInput.files && els.fileInput.files.length) addFilesFromList(els.fileInput.files);
      els.fileInput.value = '';
    });
    els.folderInput.addEventListener('change', function () {
      if (els.folderInput.files && els.folderInput.files.length) addFilesFromList(els.folderInput.files);
      els.folderInput.value = '';
    });

    els.clear.addEventListener('click', function () {
      if (state.busy) return;
      resetState();
      renderAuth();
    });

    els.mdSelect.addEventListener('change', function () {
      var key = els.mdSelect.value;
      var file = state.mdFiles.find(function (item) { return item.key === key; });
      if (file) loadMarkdown(file);
    });

    els.slug.addEventListener('input', updateSlugHint);
    els.token.addEventListener('input', function () {
      state.manualToken = els.token.value.trim();
      renderAuth();
    });

    els.submit.addEventListener('click', submit);
  }

  /* ==========================================================================
   * 导出 / 启动
   * ========================================================================== */

  var api = {
    parseFrontMatter: parseFrontMatter,
    serializeFrontMatter: serializeFrontMatter,
    buildMarkdown: buildMarkdown,
    maskCode: maskCode,
    scanImages: scanImages,
    matchImages: matchImages,
    rewriteImages: rewriteImages,
    normalizeImagePath: normalizeImagePath,
    resolveRel: resolveRel,
    isLocalImagePath: isLocalImagePath,
    formatBeijingDate: formatBeijingDate,
    makeInitialMeta: makeInitialMeta,
    titleFromPath: titleFromPath,
    asciiSlug: asciiSlug,
    suggestSlug: suggestSlug,
    validateSlug: validateSlug,
    parseTags: parseTags,
    parseTagsInput: parseTagsInput,
    formatImagePath: formatImagePath,
    safeImageName: safeImageName
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.MDImport = api;
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initUI, { once: true });
    } else {
      initUI();
    }
  }
})();
