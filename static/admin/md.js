/* ============================================================
   lycat475 写作台 · 极简 Markdown 引擎
   零依赖；所有原始 HTML 一律转义，禁止 javascript: 链接。
   暴露 window.LycatMD。
   ============================================================ */
(function (global) {
  'use strict';

  var hasOwn = Object.prototype.hasOwnProperty;
  // SVG 可携带脚本，写作台一律不接受上传 / 导入。
  var IMAGE_RE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
  var MD_RE = /\.(md|markdown|mdown|mkd)$/i;
  var TOKEN = '\u0000';
  var MAX_RENDER_BYTES = 512 * 1024;

  /* ---------------- 基础工具 ---------------- */

  function escapeHtml(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttr(text) {
    return escapeHtml(text).replace(/\u0000/g, '');
  }

  function normalizeNewlines(text) {
    return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  }

  function isCJK(ch) {
    return /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch || '');
  }

  function safeDecode(text) {
    try { return decodeURIComponent(text); } catch (e) { return text; }
  }

  function isSafeKey(k) {
    return k !== '__proto__' && k !== 'prototype' && k !== 'constructor';
  }

  function sanitizeUrl(raw, kind) {
    var url = String(raw == null ? '' : raw).trim().replace(/^<|>$/g, '');
    if (!url) return '';
    var decoded = url
      .replace(/&#x([0-9a-f]+);?/gi, function (_, hex) {
        try { return String.fromCharCode(parseInt(hex, 16)); } catch (e) { return ''; }
      })
      .replace(/&#(\d+);?/g, function (_, dec) {
        try { return String.fromCharCode(parseInt(dec, 10)); } catch (e) { return ''; }
      })
      .replace(/&colon;/gi, ':')
      .replace(/&tab;/gi, '\t')
      .replace(/&newline;/gi, '\n');
    var probe = decoded.replace(/[\u0000-\u0020\u00a0]+/g, '').toLowerCase();

    // 仅白名单放行：锚点、http(s)、mailto、无协议头的相对路径。
    if (probe.charAt(0) === '#') return url;
    if (/^(?:https?:\/\/|mailto:)/.test(probe)) return url;
    if (/^(?:\/\/|\\\\|\/\\|\\)/.test(probe)) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(probe)) return url;

    // 图片额外允许本地 blob: 与合法 Base64 光栅图。
    if (kind === 'image') {
      if (/^blob:(?:https?:\/\/|null\/)/.test(probe)) return url;
      if (/^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+/=\s]+$/.test(decoded.toLowerCase())) {
        return decoded.trim();
      }
    }
    return '';
  }

  function isRemoteImage(src) {
    return /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(String(src || ''));
  }

  function attrValue(text) {
    return escapeAttr(text).replace(/\n/g, ' ');
  }

  /* 手写线性扫描 `![alt](src "title")` / `[label](href "title")`，
     避免复杂正则在大输入上出现灾难性回溯。 */
  function parseInlineTarget(text, start) {
    var n = text.length;
    var p = start;
    while (p < n && /[ \t\n]/.test(text.charAt(p))) p++;
    if (p >= n) return null;

    var src;
    if (text.charAt(p) === '<') {
      var close = text.indexOf('>', p + 1);
      if (close === -1) return null;
      src = text.slice(p + 1, close);
      if (src.indexOf('\n') !== -1) return null;
      p = close + 1;
    } else {
      var q = p;
      while (q < n && !/[)\s]/.test(text.charAt(q))) q++;
      if (q === p) return null;
      src = text.slice(p, q);
      p = q;
    }

    var afterSrc = p;
    while (p < n && /[ \t\n]/.test(text.charAt(p))) p++;
    var title = '';
    if (p > afterSrc && (text.charAt(p) === '"' || text.charAt(p) === "'")) {
      var quote = text.charAt(p);
      var titleEnd = text.indexOf(quote, p + 1);
      if (titleEnd === -1) return null;
      title = text.slice(p + 1, titleEnd);
      if (title.indexOf('\n') !== -1) return null;
      p = titleEnd + 1;
      while (p < n && /[ \t\n]/.test(text.charAt(p))) p++;
    } else {
      p = afterSrc;
      while (p < n && /[ \t\n]/.test(text.charAt(p))) p++;
    }
    if (text.charAt(p) !== ')') return null;
    return { src: src, title: title, end: p + 1 };
  }

  function scanInlineSyntax(text, marker, handler) {
    var out = '';
    var i = 0;

    while (i < text.length) {
      var start = text.indexOf(marker, i);
      if (start === -1) { out += text.slice(i); break; }

      // 链接扫描时跳过图片标记（图片已在前一步替换成 token）。
      if (marker === '[' && start > 0 && text.charAt(start - 1) === '!') {
        out += text.slice(i, start + 1);
        i = start + 1;
        continue;
      }

      var labelStart = start + marker.length;
      var labelEnd = text.indexOf(']', labelStart);
      if (labelEnd === -1) { out += text.slice(i); break; }

      if (text.charAt(labelEnd + 1) !== '(') {
        out += text.slice(i, labelStart);
        i = labelStart;
        continue;
      }

      var target = parseInlineTarget(text, labelEnd + 2);
      if (!target) {
        out += text.slice(i, labelStart);
        i = labelStart;
        continue;
      }

      out += text.slice(i, start);
      out += handler(text.slice(labelStart, labelEnd), target.src, target.title);
      i = target.end;
    }

    return out;
  }

  /* ============================================================
     行内解析
     ============================================================ */

  function renderInline(raw, state) {
    state = state || {};
    var tokens = [];
    var rawEscapes = Object.create(null);

    function token(html, rawChar) {
      var idx = tokens.length;
      tokens.push(html);
      if (rawChar !== undefined) rawEscapes[idx] = rawChar;
      return TOKEN + idx + TOKEN;
    }

    function unwrapUrlTokens(str) {
      return String(str == null ? '' : str).replace(/\u0000(\d+)\u0000/g, function (_, idx) {
        return hasOwn.call(rawEscapes, idx) ? rawEscapes[idx] : '';
      });
    }

    // 剥离内部占位符分隔符，避免用户输入伪造 Token 触发嵌套展开。
    var text = String(raw == null ? '' : raw).replace(/\u0000/g, '');

    // 1. 行内代码：先抽出，内部不再解析任何语法。
    text = text.replace(/(`+)([^\n]*?)\1/g, function (_, ticks, code) {
      var inner = code;
      if (inner.length > 2 && inner.charAt(0) === ' ' && inner.charAt(inner.length - 1) === ' ' && inner.trim()) {
        inner = inner.slice(1, -1);
      }
      return token('<code>' + escapeHtml(inner) + '</code>');
    });

    // 2. 反斜杠转义。
    text = text.replace(/\\([\\`*_{}\[\]()#+\-.!>~|])/g, function (_, ch) {
      return token(escapeHtml(ch), ch);
    });

    // 3. 图片（线性扫描，避免灾难性回溯）。
    text = scanInlineSyntax(text, '![', function (alt, src, title) {
      return token(renderImage(unwrapUrlTokens(src), alt, title, state));
    });

    // 4. 脚注引用。
    text = text.replace(/\[\^([^\]\s]+)\]/g, function (_, id) {
      return token(renderFootnoteRef(id, state));
    });

    // 5. 链接（线性扫描，避免灾难性回溯）。
    text = scanInlineSyntax(text, '[', function (label, href, title) {
      var safe = sanitizeUrl(unwrapUrlTokens(href), 'link');
      if (!safe) return token(escapeHtml(label));
      var ext = /^(?:https?:)?\/\//i.test(safe);
      return token('<a href="' + attrValue(safe) + '"' +
        (title ? ' title="' + attrValue(title) + '"' : '') +
        (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' +
        renderInline(label, state) + '</a>');
    });

    // 6. 自动链接。
    text = text.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/gi, function (_, href) {
      var clean = sanitizeUrl(href, 'link');
      if (!clean) return token(escapeHtml(href));
      return token('<a href="' + attrValue(clean) + '" target="_blank" rel="noopener noreferrer">' +
        escapeHtml(href) + '</a>');
    });

    // 7. 换行：与 Hugo Goldmark hardWraps = true 对齐，单次回车直接渲染为 <br>。
    text = text.replace(/(?:[ \t]+|\\)?\n/g, function () { return token('<br>'); });

    // 8. 其余文本整体转义。
    var s = escapeHtml(text);

    // 9. 强调（先粗斜体再粗体再斜体）。Token 内的内容不会被这些正则碰到。
    s = s.replace(/\*\*\*(?=\S)([^\n]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/___(?=\S)([^\n]*?\S)___/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__(?=\S)([^\n]*?\S)__/g, '<strong>$1</strong>');
    s = s.replace(/~~(?=\S)([^\n]*?\S)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^A-Za-z0-9_])_(?=\S)([^_\n]*?\S)_(?![A-Za-z0-9_])/g, '$1<em>$2</em>');

    // 11. 还原 Token（可能嵌套）。
    for (var pass = 0; pass < 12 && s.indexOf(TOKEN) !== -1; pass++) {
      s = s.replace(/\u0000(\d+)\u0000/g, function (_, idx) {
        return hasOwn.call(tokens, idx) ? tokens[Number(idx)] : '';
      });
    }
    return s;
  }

  function renderImage(src, alt, title, state) {
    var original = String(src || '');
    var resolved = original;
    if (typeof state.resolveImage === 'function') {
      try {
        var out = state.resolveImage(original);
        if (out !== undefined && out !== null) resolved = out;
      } catch (e) {
        resolved = original;
      }
    }

    var url = sanitizeUrl(resolved, 'image');
    if (!url) {
      return '<span class="md-img-missing">[' + escapeHtml(alt || '图片') + ']</span>';
    }
    return '<img src="' + attrValue(url) + '" alt="' + attrValue(alt || '') + '"' +
      (title ? ' title="' + attrValue(title) + '"' : '') +
      ' loading="lazy" decoding="async">';
  }

  function footnoteId(id) {
    return String(id).replace(/[^\w\u4e00-\u9fa5-]+/g, '-');
  }

  function renderFootnoteRef(id, state) {
    if (!state.footnoteNumbers) state.footnoteNumbers = Object.create(null);
    if (!state.footnoteOrder) state.footnoteOrder = [];
    if (!state.footnoteRefCounts) state.footnoteRefCounts = Object.create(null);

    if (!state.footnoteNumbers[id]) {
      state.footnoteOrder.push(id);
      state.footnoteNumbers[id] = state.footnoteOrder.length;
    }
    var num = state.footnoteNumbers[id];
    var count = state.footnoteRefCounts[id] || 0;
    state.footnoteRefCounts[id] = count + 1;
    var sid = footnoteId(id);
    var refId = 'fnref-' + sid + (count ? '-' + (count + 1) : '');
    return '<sup class="footnote-ref"><a href="#fn-' + sid + '" id="' + refId + '">' + num + '</a></sup>';
  }

  /* ============================================================
     块级解析
     ============================================================ */

  function indentOf(line) {
    var m = /^ */.exec(line);
    return m ? m[0].length : 0;
  }

  function isFence(line) {
    return /^ {0,3}(`{3,}|~{3,})/.test(line);
  }

  function matchFence(line) {
    var m = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(line);
    if (!m) return null;
    return { marker: m[1], char: m[1].charAt(0), length: m[1].length, info: m[2] || '' };
  }

  function isTableDelimiter(line) {
    if (line.indexOf('-') === -1) return false;
    var cells = splitTableRow(line);
    if (!cells.length) return false;
    for (var i = 0; i < cells.length; i++) {
      if (!/^:?-{1,}:?$/.test(cells[i].replace(/\s/g, ''))) return false;
    }
    return true;
  }

  function splitTableRow(line) {
    var s = String(line || '').trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    var cells = [];
    var cur = '';
    var escaped = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (escaped) {
        cur += '\\' + ch;
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '|') {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (escaped) cur += '\\';
    cells.push(cur.trim());
    return cells;
  }

  function matchListItem(line) {
    var m = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+|$)(.*)$/.exec(line);
    if (!m) return null;
    var marker = m[2];
    return {
      indent: m[1].length,
      marker: marker,
      ordered: /\d/.test(marker),
      number: parseInt(marker, 10) || 1,
      spaces: Math.max(1, m[3].length || 1),
      text: m[4] || ''
    };
  }

  function isHr(line) {
    return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line);
  }

  function isHeading(line) {
    return /^ {0,3}#{1,6}[ \t]+/.test(line);
  }

  function isSetext(line) {
    return /^ {0,3}(?:=+|-+)[ \t]*$/.test(line);
  }

  function isBlockStart(line, nextLine) {
    if (!line || !line.trim()) return true;
    if (isFence(line) || isHeading(line) || isHr(line)) return true;
    if (/^ {0,3}>/.test(line)) return true;
    if (matchListItem(line)) return true;
    if (/^ {0,3}\[\^[^\]]+\]:/.test(line)) return true;
    if (line.indexOf('|') !== -1 && nextLine && isTableDelimiter(nextLine)) return true;
    return false;
  }

  function unwrapParagraph(html) {
    return String(html).replace(/^<p>([\s\S]*?)<\/p>/, '$1');
  }

  function parseBlockList(lines, state) {
    var out = [];
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];

      if (!line.trim()) { i++; continue; }

      // 围栏代码块
      var fence = matchFence(line);
      if (fence) {
        var code = [];
        i++;
        while (i < lines.length) {
          var close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]);
          if (close && close[1].charAt(0) === fence.char && close[1].length >= fence.length) {
            i++;
            break;
          }
          code.push(lines[i]);
          i++;
        }
        var lang = (fence.info.split(/\s+/)[0] || '').replace(/[^\w+#-]/g, '');
        out.push('<pre' + (lang ? ' data-lang="' + attrValue(lang) + '"' : '') + '><code' +
          (lang ? ' class="language-' + attrValue(lang) + '"' : '') + '>' +
          escapeHtml(code.join('\n')) + '</code></pre>');
        continue;
      }

      // 标题
      var heading = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(line);
      if (heading) {
        var level = heading[1].length;
        var text = heading[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
        out.push('<h' + level + '>' + renderInline(text, state) + '</h' + level + '>');
        i++;
        continue;
      }

      // 水平线
      if (isHr(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      // 引用 & GitHub/Hugo Alerts 提示框
      if (/^ {0,3}>/.test(line)) {
        var quote = [];
        while (i < lines.length) {
          var q = lines[i];
          if (/^ {0,3}>/.test(q)) {
            quote.push(q.replace(/^ {0,3}>[ \t]?/, ''));
            i++;
          } else if (!q.trim()) {
            var look = i + 1;
            if (look < lines.length && /^ {0,3}>/.test(lines[look])) {
              quote.push('');
              i++;
            } else {
              break;
            }
          } else if (!isBlockStart(q, lines[i + 1])) {
            quote.push(q);
            i++;
          } else {
            break;
          }
        }
        var alertMatch = quote.length ? /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(.*)$/i.exec(quote[0].trim()) : null;
        if (alertMatch) {
          var alertKind = alertMatch[1].toLowerCase();
          var alertLabels = { note: '备注', tip: '提示', important: '重要', warning: '注意', caution: '警告' };
          var alertTitle = alertMatch[2].trim() || alertLabels[alertKind] || alertMatch[1];
          var alertBody = quote.slice(1);
          out.push('<blockquote class="md-alert md-alert-' + alertKind + '">' +
            '<p class="md-alert-title">' + escapeHtml(alertTitle) + '</p>' +
            parseBlocks(alertBody, state) + '</blockquote>');
        } else {
          out.push('<blockquote>' + parseBlocks(quote, state) + '</blockquote>');
        }
        continue;
      }

      // 列表
      if (matchListItem(line)) {
        var list = parseList(lines, i, state);
        if (list) {
          out.push(list.html);
          i = list.end;
          continue;
        }
      }

      // 表格
      if (line.indexOf('|') !== -1 && i + 1 < lines.length && isTableDelimiter(lines[i + 1])) {
        var table = parseTable(lines, i, state);
        if (table) {
          out.push(table.html);
          i = table.end;
          continue;
        }
      }

      // 脚注定义
      var foot = /^ {0,3}\[\^([^\]]+)\]:[ \t]*(.*)$/.exec(line);
      if (foot) {
        var fid = foot[1];
        var body = [foot[2] || ''];
        i++;
        while (i < lines.length) {
          if (!lines[i].trim()) {
            if (i + 1 < lines.length && /^ {2,}/.test(lines[i + 1])) {
              body.push('');
              i++;
              continue;
            }
            break;
          }
          if (/^ {2,}/.test(lines[i])) {
            body.push(lines[i].replace(/^ {1,4}/, ''));
            i++;
            continue;
          }
          break;
        }
        if (!hasOwn.call(state.footnotes, fid)) state.footnotes[fid] = body.join('\n');
        continue;
      }

      // 段落 / Setext 标题
      var para = [];
      var setextLevel = 0;
      while (i < lines.length) {
        var p = lines[i];
        if (!p.trim()) break;
        if (para.length && isSetext(p)) {
          setextLevel = p.trim().charAt(0) === '=' ? 1 : 2;
          i++;
          break;
        }
        if (para.length && isBlockStart(p, lines[i + 1])) break;
        para.push(p);
        i++;
      }
      if (para.length) {
        var inner = renderInline(para.join('\n'), state);
        if (setextLevel) {
          out.push('<h' + setextLevel + '>' + inner + '</h' + setextLevel + '>');
        } else {
          out.push('<p>' + inner + '</p>');
        }
      }
    }

    return out;
  }

  function parseBlocks(lines, state) {
    return parseBlockList(lines, state).join('\n');
  }

  function parseList(lines, start, state) {
    var first = matchListItem(lines[start]);
    if (!first) return null;

    var listIndent = first.indent;
    var ordered = first.ordered;
    var startNumber = first.number;
    var items = [];
    var loose = false;
    var i = start;

    while (i < lines.length) {
      var item = matchListItem(lines[i]);
      if (!item || item.indent !== listIndent || item.ordered !== ordered) break;

      var contentIndent = item.indent + item.marker.length + item.spaces;
      var itemLines = [item.text];
      var sawBlank = false;
      i++;

      while (i < lines.length) {
        var line = lines[i];

        if (!line.trim()) {
          var next = lines[i + 1];
          if (next === undefined) { i++; sawBlank = true; break; }
          var nextItem = matchListItem(next);
          if (nextItem && nextItem.indent === listIndent && nextItem.ordered === ordered) {
            i++;
            sawBlank = true;
            break;
          }
          if (indentOf(next) >= contentIndent) {
            itemLines.push('');
            i++;
            sawBlank = true;
            continue;
          }
          break;
        }

        var another = matchListItem(line);
        if (another && another.indent <= listIndent + 1) break;

        var ind = indentOf(line);
        if (ind >= contentIndent) {
          itemLines.push(line.slice(contentIndent));
          i++;
        } else if (ind > listIndent) {
          itemLines.push(line.slice(Math.min(ind, contentIndent)));
          i++;
        } else if (!isBlockStart(line, lines[i + 1])) {
          itemLines.push(line);
          i++;
        } else {
          break;
        }
      }

      var task = /^\[([ xX])\][ \t]+([\s\S]*)$/.exec(itemLines[0] || '');
      var checked = false;
      if (task) {
        checked = task[1].toLowerCase() === 'x';
        itemLines[0] = task[2];
      }

      var itemHtml = parseBlocks(itemLines, state);
      if (!loose && !sawBlank) itemHtml = unwrapParagraph(itemHtml);

      items.push({
        html: itemHtml,
        task: !!task,
        checked: checked
      });

      if (sawBlank) loose = true;
      if (i >= lines.length) break;
      var cont = matchListItem(lines[i]);
      if (!cont || cont.indent !== listIndent || cont.ordered !== ordered) break;
    }

    var isTaskList = items.some(function (it) { return it.task; });
    var tag = ordered ? 'ol' : 'ul';
    var attrs = '';
    if (ordered && startNumber !== 1) attrs += ' start="' + startNumber + '"';
    if (isTaskList) attrs += ' class="task-list"';

    var html = '<' + tag + attrs + '>';
    items.forEach(function (it) {
      html += '<li' + (it.task ? ' class="task-item"' : '') + '>';
      if (it.task) {
        html += '<input type="checkbox" disabled' + (it.checked ? ' checked' : '') + ' aria-label="' +
          (it.checked ? '已完成' : '未完成') + '">';
      }
      html += it.html + '</li>';
    });
    html += '</' + tag + '>';

    return { html: html, end: i };
  }

  function parseTable(lines, start, state) {
    var header = splitTableRow(lines[start]);
    var delimiter = splitTableRow(lines[start + 1]);
    if (!header.length || !delimiter.length) return null;

    var aligns = delimiter.map(function (cell) {
      var c = cell.replace(/\s/g, '');
      if (c.charAt(0) === ':' && c.charAt(c.length - 1) === ':') return 'center';
      if (c.charAt(c.length - 1) === ':') return 'right';
      if (c.charAt(0) === ':') return 'left';
      return '';
    });

    var i = start + 2;
    var rows = [];
    while (i < lines.length) {
      if (!lines[i].trim() || lines[i].indexOf('|') === -1) break;
      rows.push(splitTableRow(lines[i]));
      i++;
    }

    function cellTag(tag, text, idx) {
      var align = aligns[idx] ? ' style="text-align:' + aligns[idx] + '"' : '';
      return '<' + tag + align + '>' + renderInline(text, state) + '</' + tag + '>';
    }

    var html = '<table><thead><tr>';
    header.forEach(function (cell, idx) { html += cellTag('th', cell, idx); });
    html += '</tr></thead><tbody>';
    rows.forEach(function (row) {
      html += '<tr>';
      for (var c = 0; c < header.length; c++) html += cellTag('td', row[c] || '', c);
      html += '</tr>';
    });
    html += '</tbody></table>';
    return { html: html, end: i };
  }

  function renderFootnotes(state) {
    if (!state.footnoteOrder.length) return '';
    var html = '<section class="footnotes"><hr><ol>';
    state.footnoteOrder.forEach(function (id) {
      var raw = hasOwn.call(state.footnotes, id) ? state.footnotes[id] : '';
      var sid = footnoteId(id);
      var body = raw ? unwrapParagraph(parseBlocks(raw.split('\n'), state)) : '';
      html += '<li id="fn-' + sid + '">' + body +
        ' <a class="footnote-backref" href="#fnref-' + sid + '" aria-label="返回正文">↩</a></li>';
    });
    html += '</ol></section>';
    return html;
  }

  /* ---------------- 对外 render ---------------- */

  function splitCacheSegments(lines) {
    var segs = [];
    var cur = [];
    var fenceChar = '';
    var fenceLen = 0;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (fenceChar) {
        cur.push(line);
        var close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
        if (close && close[1].charAt(0) === fenceChar && close[1].length >= fenceLen) {
          fenceChar = '';
          fenceLen = 0;
        }
        continue;
      }
      var open = matchFence(line);
      if (open) {
        fenceChar = open.char;
        fenceLen = open.length;
        cur.push(line);
        continue;
      }
      if (!line.trim()) {
        if (cur.length) {
          segs.push(cur);
          cur = [];
        }
        continue;
      }
      cur.push(line);
    }
    if (cur.length) segs.push(cur);
    return segs;
  }

  function renderBlocks(markdown, options) {
    options = options || {};
    var source = normalizeNewlines(markdown).replace(/\u0000/g, '');

    if (source.length > MAX_RENDER_BYTES) {
      // 超限时不再跑 Markdown 解析，直接降级成纯文本（已转义），避免正则回溯卡死页面。
      return [
        '<p class="sidebar-empty">内容超过 512 KB，已降级为纯文本预览。请缩小文件或分段编辑。</p>',
        '<pre class="md-plain">' + escapeHtml(source.slice(0, MAX_RENDER_BYTES)) + '</pre>'
      ];
    }

    // 容许直接传入带 front matter 的整篇文稿，预览只渲染正文。
    if (/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.test(source)) {
      source = parseFrontMatter(source).body;
    }

    var state = {
      resolveImage: options.resolveImage,
      footnotes: Object.create(null),
      footnoteNumbers: Object.create(null),
      footnoteOrder: [],
      footnoteRefs: Object.create(null),
      footnoteRefCounts: Object.create(null)
    };

    // 超长文档且不含脚注定义时启用段落级编译缓存：只重编译改动段，未改动段 O(1) 复用
    var cache = options.cache;
    if (cache && source.length > 24000 && !/^ {0,3}\[\^[^\]]+\]:/m.test(source)) {
      var prevMap = cache.map || Object.create(null);
      var nextMap = Object.create(null);
      var segs = splitCacheSegments(source.split('\n'));
      var out = [];
      for (var s = 0; s < segs.length; s++) {
        var segLines = segs[s];
        var key = segLines.join('\n');
        // 含图片语法的段不缓存，确保异步拉图完成后立刻刷新 src
        var hasImg = key.indexOf('![') !== -1;
        var chunkBlocks = (!hasImg && hasOwn.call(prevMap, key)) ? prevMap[key] : parseBlockList(segLines, state);
        if (!hasImg) nextMap[key] = chunkBlocks;
        for (var b = 0; b < chunkBlocks.length; b++) out.push(chunkBlocks[b]);
      }
      cache.map = nextMap;
      return out;
    }

    var blocks = parseBlockList(source.split('\n'), state);
    var footHtml = renderFootnotes(state);
    if (footHtml) blocks.push(footHtml);
    return blocks;
  }

  function render(markdown, options) {
    return renderBlocks(markdown, options).join('\n');
  }

  /* ============================================================
     Front matter（YAML 子集，未知字段原样保留）
     ============================================================ */

  function indentOfYaml(line) {
    var m = /^ */.exec(line);
    return m ? m[0].length : 0;
  }

  function nextContentLine(lines, start) {
    var i = start;
    while (i < lines.length && !lines[i].trim()) i++;
    return i;
  }

  function parseBlockScalar(lines, start, indent, style) {
    var collected = [];
    var minIndent = null;
    var i = start;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) {
        collected.push('');
        i++;
        continue;
      }
      var ind = indentOfYaml(line);
      if (ind <= indent) break;
      if (minIndent === null) minIndent = ind;
      collected.push(line.slice(Math.min(ind, minIndent)));
      i++;
    }
    var text = collected.join('\n').replace(/\n+$/, '');
    if (style === '>') text = text.replace(/\n/g, ' ');
    return { value: text, next: i };
  }

  function splitInlineValue(value) {
    var parts = [];
    var cur = '';
    var quote = '';
    var depth = 0;
    for (var i = 0; i < value.length; i++) {
      var ch = value.charAt(i);
      if (quote) {
        cur += ch;
        if (ch === quote && value.charAt(i - 1) !== '\\') quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        cur += ch;
      } else if (ch === '[' || ch === '{') {
        depth++;
        cur += ch;
      } else if (ch === ']' || ch === '}') {
        depth--;
        cur += ch;
      } else if (ch === ',' && depth === 0) {
        parts.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim() || parts.length) parts.push(cur.trim());
    return parts;
  }

  function parseScalar(raw) {
    var v = String(raw == null ? '' : raw).trim();
    if (v === '') return '';

    if (v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') {
      try { return JSON.parse(v); } catch (e) {
        return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      }
    }
    if (v.charAt(0) === "'" && v.charAt(v.length - 1) === "'") {
      return v.slice(1, -1).replace(/''/g, "'");
    }
    if (v.charAt(0) === '[' && v.charAt(v.length - 1) === ']') {
      var inner = v.slice(1, -1).trim();
      if (!inner) return [];
      return splitInlineValue(inner).map(parseScalar);
    }
    if (v.charAt(0) === '{' && v.charAt(v.length - 1) === '}') {
      var obj = Object.create(null);
      var pairs = splitInlineValue(v.slice(1, -1));
      pairs.forEach(function (pair) {
        var idx = pair.indexOf(':');
        if (idx === -1) return;
        var key = pair.slice(0, idx).trim();
        if (!isSafeKey(key)) return;
        obj[key] = parseScalar(pair.slice(idx + 1).trim());
      });
      return obj;
    }
    if (/^(true|yes|on)$/i.test(v)) return true;
    if (/^(false|no|off)$/i.test(v)) return false;
    if (/^(null|~)$/i.test(v)) return null;
    if (/^-?\d+(?:\.\d+)?$/.test(v)) return Number(v);
    return v;
  }

  function parseYamlBlock(lines, start, indent) {
    var first = nextContentLine(lines, start);
    if (first >= lines.length) return { value: null, next: first };

    var lineIndent = indentOfYaml(lines[first]);
    if (lineIndent < indent) return { value: null, next: first };
    var firstContent = lines[first].slice(lineIndent);

    // 数组
    if (/^-(?:[ \t]|$)/.test(firstContent)) {
      var arr = [];
      var i = first;
      while (i < lines.length) {
        if (!lines[i].trim()) { i++; continue; }
        if (indentOfYaml(lines[i]) !== lineIndent) break;
        var content = lines[i].slice(lineIndent);
        var m = /^-(?:[ \t]+([\s\S]*)|[ \t]*)$/.exec(content);
        if (!m) break;
        var rest = (m[1] || '').trim();

        if (rest === '') {
          var sub = parseYamlBlock(lines, i + 1, lineIndent + 2);
          arr.push(sub.value);
          i = sub.next;
          continue;
        }

        // "- key: value" 形式的对象项
        if (/^[A-Za-z0-9_-]+\s*:/.test(rest)) {
          var map = Object.create(null);
          var colon = rest.indexOf(':');
          var mapKey = rest.slice(0, colon).trim();
          if (isSafeKey(mapKey)) map[mapKey] = parseScalar(rest.slice(colon + 1).trim());
          i++;
          while (i < lines.length) {
            if (!lines[i].trim()) { i++; continue; }
            var ind = indentOfYaml(lines[i]);
            if (ind <= lineIndent) break;
            var kv = /^([^:]+):[ \t]*(.*)$/.exec(lines[i].slice(ind));
            if (!kv) break;
            var kvKey = kv[1].trim();
            if (isSafeKey(kvKey)) map[kvKey] = parseScalar(kv[2]);
            i++;
          }
          arr.push(map);
          continue;
        }

        arr.push(parseScalar(rest));
        i++;
      }
      return { value: arr, next: i };
    }

    // 映射
    var obj = Object.create(null);
    var j = first;
    while (j < lines.length) {
      if (!lines[j].trim()) { j++; continue; }
      var ind2 = indentOfYaml(lines[j]);
      if (ind2 !== lineIndent) break;
      var c = lines[j].slice(ind2);
      var kv2 = /^([^:#][^:]*?):(?:[ \t]+([\s\S]*)|[ \t]*)$/.exec(c);
      if (!kv2) { j++; continue; }

      var key = kv2[1].trim();
      var rest2 = (kv2[2] || '').trim();
      var safeKey = isSafeKey(key);

      if (/^[|>][+-]?$/.test(rest2)) {
        var scalar = parseBlockScalar(lines, j + 1, lineIndent, rest2.charAt(0));
        if (safeKey) obj[key] = scalar.value;
        j = scalar.next;
      } else if (rest2 === '') {
        var next = nextContentLine(lines, j + 1);
        if (next < lines.length && indentOfYaml(lines[next]) > lineIndent) {
          var nested = parseYamlBlock(lines, next, indentOfYaml(lines[next]));
          if (safeKey) obj[key] = nested.value;
          j = nested.next;
        } else {
          if (safeKey) obj[key] = null;
          j++;
        }
      } else {
        if (safeKey) obj[key] = parseScalar(rest2);
        j++;
      }
    }
    return { value: obj, next: j };
  }

  function parseFrontMatter(raw) {
    var text = normalizeNewlines(raw).replace(/^\uFEFF/, '');
    var m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
    if (!m) return { meta: Object.create(null), body: text };

    var meta = Object.create(null);
    try {
      var parsed = parseYamlBlock(m[1].split('\n'), 0, 0);
      if (parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
        meta = parsed.value;
      }
    } catch (e) {
      meta = Object.create(null);
    }

    return { meta: meta, body: text.slice(m[0].length).replace(/^\n+/, '') };
  }

  function scalarToYaml(value) {
    if (value === null) return 'null';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number' && isFinite(value)) return String(value);
    // 字符串一律用 JSON 安全引用：含 ] , : # 等字符时也不会破坏 YAML。
    return JSON.stringify(String(value == null ? '' : value));
  }

  function yamlKey(key) {
    return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
  }

  function yamlInlineArray(arr) {
    if (!arr.length) return '[]';
    return '[' + arr.map(function (item) {
      if (item && typeof item === 'object') {
        try { return JSON.stringify(item); } catch (e) { return '""'; }
      }
      return scalarToYaml(item);
    }).join(', ') + ']';
  }

  function yamlMapLines(obj, indent, out) {
    var pad = new Array(indent + 1).join(' ');
    Object.keys(obj).forEach(function (key) {
      var value = obj[key];
      if (value === undefined) return;
      if (Array.isArray(value)) {
        out.push(pad + yamlKey(key) + ': ' + yamlInlineArray(value));
      } else if (value && typeof value === 'object') {
        var keys = Object.keys(value);
        if (!keys.length) {
          out.push(pad + yamlKey(key) + ': {}');
        } else {
          out.push(pad + yamlKey(key) + ':');
          yamlMapLines(value, indent + 2, out);
        }
      } else {
        out.push(pad + yamlKey(key) + ': ' + scalarToYaml(value));
      }
    });
  }

  function buildFrontMatter(meta, body) {
    meta = meta || {};
    var known = ['title', 'description', 'date', 'draft', 'tags', 'github'];
    var keys = [];
    known.forEach(function (key) {
      if (hasOwn.call(meta, key)) keys.push(key);
    });
    Object.keys(meta).forEach(function (key) {
      if (known.indexOf(key) === -1 && isSafeKey(key)) keys.push(key);
    });

    var ordered = Object.create(null);
    keys.forEach(function (key) {
      if (isSafeKey(key)) ordered[key] = meta[key];
    });

    var lines = [];
    yamlMapLines(ordered, 0, lines);

    var text = normalizeNewlines(body).replace(/^\n+/, '').replace(/\n+$/, '');
    return '---\n' + lines.join('\n') + '\n---\n\n' + (text ? text + '\n' : '');
  }

  /* ============================================================
     导入：跳过代码块 / 行内代码，改写本地图片路径
     ============================================================ */

  function mapOutsideCode(markdown, fn) {
    var lines = normalizeNewlines(markdown).split('\n');
    var out = [];
    var fenceChar = '';
    var fenceLen = 0;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];

      if (fenceChar) {
        out.push(line);
        var close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
        if (close && close[1].charAt(0) === fenceChar && close[1].length >= fenceLen) {
          fenceChar = '';
          fenceLen = 0;
        }
        continue;
      }

      var open = matchFence(line);
      if (open) {
        fenceChar = open.char;
        fenceLen = open.length;
        out.push(line);
        continue;
      }

      out.push(applyOutsideInline(line, fn));
    }
    return out.join('\n');
  }

  function applyOutsideInline(line, fn) {
    var out = '';
    var last = 0;
    var re = /(`+)[^\n]*?\1/g;
    var m;
    while ((m = re.exec(line))) {
      out += fn(line.slice(last, m.index));
      out += m[0];
      last = m.index + m[0].length;
    }
    out += fn(line.slice(last));
    return out;
  }

  function normalizeRelPath(path) {
    return String(path || '')
      .replace(/\\/g, '/')
      .replace(/^\.?\//, '')
      .replace(/\/{2,}/g, '/');
  }

  function baseName(path) {
    var p = normalizeRelPath(path);
    var idx = p.lastIndexOf('/');
    return idx === -1 ? p : p.slice(idx + 1);
  }

  function cleanImageSrc(src) {
    var s = String(src || '').trim().replace(/^<|>$/g, '').replace(/\\/g, '/');
    s = s.split('#')[0].split('?')[0];
    return normalizeRelPath(safeDecode(s));
  }

  function safeImageName(name) {
    var base = baseName(name);
    // 旧草稿里可能残留 .svg，强制改成 .png 名称，绝不再写回 SVG。
    if (/\.svg$/i.test(base)) base = base.replace(/\.svg$/i, '.png');
    if (!IMAGE_RE.test(base)) base += '.png';
    var dot = base.lastIndexOf('.');
    var stem = dot === -1 ? base : base.slice(0, dot);
    var ext = dot === -1 ? '' : base.slice(dot);
    stem = stem.replace(/[^\w\u4e00-\u9fa5.-]+/g, '-').replace(/^-+|-+$/g, '') || 'image';
    return stem + ext.toLowerCase();
  }

  function insertSuffix(name, n) {
    var dot = name.lastIndexOf('.');
    if (dot === -1) return name + '-' + n;
    return name.slice(0, dot) + '-' + n + name.slice(dot);
  }

  function isMarkdownFile(name) {
    return MD_RE.test(String(name || ''));
  }

  function isImageFile(name) {
    return IMAGE_RE.test(String(name || ''));
  }

  function normalizeEntries(files) {
    var out = [];
    if (!files) return out;
    var list = files.length !== undefined && typeof files !== 'string' ? files : [files];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item) continue;
      if (item.file) {
        out.push({ file: item.file, path: normalizeRelPath(item.path || item.file.webkitRelativePath || item.file.name) });
      } else {
        out.push({ file: item, path: normalizeRelPath(item.webkitRelativePath || item.name) });
      }
    }
    return out;
  }

  function prepareImport(markdown, files, options) {
    options = options || {};
    var entries = normalizeEntries(files);
    var byPath = Object.create(null);
    var byName = Object.create(null);

    entries.forEach(function (entry) {
      var path = normalizeRelPath(entry.path || entry.file.name);
      if (!isImageFile(path)) return;
      byPath[path.toLowerCase()] = entry;
      var base = baseName(path).toLowerCase();
      if (!byName[base]) byName[base] = entry;
    });

    var used = Object.create(null);
    var assigned = Object.create(null);
    var images = [];
    var missing = [];

    // 已存在的图片名先占位，避免导入时覆盖同目录旧图。
    (options.reserved || []).forEach(function (name) {
      used[safeImageName(name || '').toLowerCase()] = true;
    });

    function assign(src) {
      var clean = cleanImageSrc(src);
      if (!clean || isRemoteImage(clean)) return null;

      var base = baseName(clean);
      var hit = byPath[clean.toLowerCase()] ||
        byPath[base.toLowerCase()] ||
        byName[base.toLowerCase()] || null;

      if (!hit) {
        if (missing.indexOf(clean) === -1) missing.push(clean);
        return null;
      }

      var key = (hit.path || hit.file.name) + '|' + (hit.file.size || 0) + '|' + (hit.file.lastModified || 0);
      if (assigned[key]) return assigned[key];

      var candidate = safeImageName(base);
      var unique = candidate;
      var n = 2;
      while (used[unique.toLowerCase()]) unique = insertSuffix(candidate, n++);
      used[unique.toLowerCase()] = true;
      assigned[key] = unique;
      images.push({ name: unique, file: hit.file, source: hit.path || hit.file.name });
      return unique;
    }

    var output = mapOutsideCode(markdown, function (segment) {
      var s = segment;

      s = s.replace(/(<img\b[^>]*>)/gi, function (tag) {
        return tag.replace(/(\bsrc\s*=\s*)(["'])([^"']+)\2/i, function (whole, pre, quote, value) {
          if (isRemoteImage(value)) return whole;
          var name = assign(value);
          return name ? pre + quote + name + quote : whole;
        });
      });

      s = s.replace(/!\[([^\]\n]*)\]\(\s*(?:<([^>\n]*)>|([^)\s]+))(?:\s+["']([^"'\n]*)["'])?\s*\)/g,
        function (whole, alt, angleSrc, plainSrc, title) {
          var src = angleSrc || plainSrc || '';
          if (isRemoteImage(src)) return whole;
          var name = assign(src);
          if (!name) return whole;
          return '![' + alt + '](' + name + (title ? ' "' + title + '"' : '') + ')';
        });

      // 放在标准图片之后，避免刚改写的 ![](a-2.png) 被再次当作源文件扫描。
      s = s.replace(/!\[\[([^\]\n]+?)\]\]/g, function (whole, inner) {
        var parts = inner.split('|');
        var target = parts[0].trim();
        var alt = (parts[1] || '').trim();
        if (isRemoteImage(target)) return whole;
        var name = assign(target);
        return name ? '![' + alt + '](' + name + ')' : whole;
      });

      return s;
    });

    return { markdown: output, images: images, missing: missing };
  }

  function cleanPastedEscapes(markdown) {
    return mapOutsideCode(markdown, function (segment) {
      return applyOutsideInline(segment, function (text) {
        return text.replace(/\\([*_\[\]#.\-&])/g, '$1');
      });
    });
  }

  /* ============================================================
     浏览器文件工具
     ============================================================ */

  function readTextFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new global.FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(reader.error || new Error('读取文件失败')); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function readEntry(entry, prefix, out) {
    return new Promise(function (resolve) {
      if (!entry) return resolve();
      if (entry.isFile) {
        entry.file(function (file) {
          out.push({ file: file, path: normalizeRelPath(prefix + file.name) });
          resolve();
        }, function () { resolve(); });
        return;
      }
      if (entry.isDirectory) {
        var reader = entry.createReader();
        var entries = [];
        function readBatch() {
          reader.readEntries(function (batch) {
            if (!batch.length) {
              Promise.all(entries.map(function (child) {
                return readEntry(child, prefix + entry.name + '/', out);
              })).then(function () { resolve(); });
              return;
            }
            entries = entries.concat(Array.prototype.slice.call(batch));
            readBatch();
          }, function () { resolve(); });
        }
        readBatch();
        return;
      }
      resolve();
    });
  }

  function filesFromDataTransfer(dataTransfer) {
    var out = [];
    var items = dataTransfer && dataTransfer.items;
    var entries = [];

    if (items && items.length) {
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        if (item.kind && item.kind !== 'file') continue;
        var entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
        if (entry) entries.push(entry);
      }
    }

    if (entries.length) {
      return Promise.all(entries.map(function (entry) {
        return readEntry(entry, '', out);
      })).then(function () { return out; });
    }

    var files = dataTransfer && dataTransfer.files ? dataTransfer.files : [];
    return Promise.resolve(Array.prototype.slice.call(files).map(function (file) {
      return { file: file, path: normalizeRelPath(file.webkitRelativePath || file.name) };
    }));
  }

  function fileListToEntries(fileList) {
    return Array.prototype.slice.call(fileList || []).map(function (file) {
      return { file: file, path: normalizeRelPath(file.webkitRelativePath || file.name) };
    });
  }

  function dataUrlToBase64(dataUrl) {
    var idx = String(dataUrl).indexOf(',');
    return idx === -1 ? '' : String(dataUrl).slice(idx + 1);
  }

  function base64Size(base64) {
    var clean = String(base64 || '').replace(/\s+/g, '');
    if (!clean) return 0;
    var padding = clean.charAt(clean.length - 1) === '=' ? (clean.charAt(clean.length - 2) === '=' ? 2 : 1) : 0;
    return Math.max(0, Math.floor(clean.length * 3 / 4) - padding);
  }

  var MAX_IMAGE_BYTES = 25 * 1024 * 1024;
  var MAX_IMAGE_SIDE = 12000;
  var MAX_IMAGE_PIXELS = 64000000;

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = global.URL.createObjectURL(file);
      var img = new global.Image();
      img.onload = function () {
        global.URL.revokeObjectURL(url);
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        if (w > MAX_IMAGE_SIDE || h > MAX_IMAGE_SIDE || w * h > MAX_IMAGE_PIXELS) {
          reject(new Error('图片分辨率过高，请压缩后再上传'));
          return;
        }
        resolve(img);
      };
      img.onerror = function () {
        global.URL.revokeObjectURL(url);
        reject(new Error('无法读取图片：' + (file.name || '')));
      };
      img.src = url;
    });
  }

  function stripExif(file, options) {
    options = options || {};
    if (file && file.size > MAX_IMAGE_BYTES) {
      return Promise.reject(new Error('图片超过 25 MB 上限'));
    }
    return loadImage(file).then(function (img) {
      var width = img.naturalWidth || img.width;
      var height = img.naturalHeight || img.height;
      if (!width || !height) throw new Error('图片尺寸无效：' + (file.name || ''));

      var canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('浏览器不支持 Canvas');
      ctx.drawImage(img, 0, 0, width, height);

      var mime = options.mime;
      if (!mime) {
        mime = /^image\/png$/i.test(file.type) || /\.png$/i.test(file.name || '') ? 'image/png' : 'image/jpeg';
      }
      if (mime !== 'image/png' && mime !== 'image/jpeg') mime = 'image/jpeg';

      var quality = mime === 'image/jpeg' ? (options.quality || 0.92) : undefined;
      var dataUrl = canvas.toDataURL(mime, quality);
      var base64 = dataUrlToBase64(dataUrl);
      var ext = mime === 'image/png' ? '.png' : '.jpg';
      var stem = String(options.name || (file.name || 'image').replace(/\.[^.]+$/, '')).replace(/\.(png|jpe?g|webp|gif|avif)$/i, '');
      var name = stem + ext;

      var bytes;
      try {
        var bin = global.atob(base64);
        bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      } catch (e) {
        bytes = new Uint8Array(0);
      }

      var cleaned;
      try {
        cleaned = new global.File([bytes], name, { type: mime, lastModified: Date.now() });
      } catch (e) {
        cleaned = new global.Blob([bytes], { type: mime });
        cleaned.name = name;
      }

      return {
        file: cleaned,
        name: name,
        mime: mime,
        dataUrl: dataUrl,
        base64: base64,
        width: width,
        height: height,
        size: base64Size(base64)
      };
    });
  }

  /* ---------------- 导出 ---------------- */

  global.LycatMD = {
    render: render,
    renderBlocks: renderBlocks,
    escapeHtml: escapeHtml,
    parseFrontMatter: parseFrontMatter,
    buildFrontMatter: buildFrontMatter,
    cleanPastedEscapes: cleanPastedEscapes,
    prepareImport: prepareImport,
    filesFromDataTransfer: filesFromDataTransfer,
    fileListToEntries: fileListToEntries,
    readTextFile: readTextFile,
    stripExif: stripExif,
    isMarkdownFile: isMarkdownFile,
    isImageFile: isImageFile,
    dataUrlToBase64: dataUrlToBase64,
    base64Size: base64Size,
    safeImageName: safeImageName
  };
})(typeof window !== 'undefined' ? window : globalThis);
