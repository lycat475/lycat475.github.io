/* ============================================================
   lycat475 写作台 · GitHub 数据层
   零依赖，固定仓库 lycat475/lycat475.github.io · main 分支。
   暴露 window.LycatGH。
   ============================================================ */
(function (global) {
  'use strict';

  var OWNER = 'lycat475';
  var REPO = 'lycat475.github.io';
  var BRANCH = 'main';
  var API_ROOT = 'https://api.github.com';
  var TOKEN_KEY = 'lycat_admin_token';
  var LEGACY_KEYS = ['sveltia-cms.user', 'decap-cms-user', 'netlify-cms-user'];

  // 出于安全考虑不再支持 SVG 上传（SVG 可携带脚本）。
  var IMAGE_RE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
  var blobCache = Object.create(null);

  /* ---------------- 基础工具 ---------------- */

  function repoPath(suffix) {
    return '/repos/' + OWNER + '/' + REPO + (suffix || '');
  }

  function encodePath(path) {
    return String(path || '').split('/').map(encodeURIComponent).join('/');
  }

  function normalizePath(path) {
    return String(path || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/\/{2,}/g, '/');
  }

  function mimeFromPath(path) {
    var m = /\.([a-z0-9]+)$/i.exec(String(path || ''));
    var ext = m ? m[1].toLowerCase() : '';
    switch (ext) {
      case 'jpg':
      case 'jpeg': return 'image/jpeg';
      case 'png': return 'image/png';
      case 'webp': return 'image/webp';
      case 'gif': return 'image/gif';
      case 'avif': return 'image/avif';
      case 'bmp': return 'image/bmp';
      default: return 'application/octet-stream';
    }
  }

  function base64ToBytes(b64) {
    var clean = String(b64 || '').replace(/\s+/g, '');
    var bin = global.atob(clean);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function decodeUtf8Base64(b64) {
    var bytes = base64ToBytes(b64);
    if (global.TextDecoder) {
      return new global.TextDecoder('utf-8').decode(bytes);
    }
    var escaped = '';
    for (var i = 0; i < bytes.length; i++) {
      escaped += '%' + ('00' + bytes[i].toString(16)).slice(-2);
    }
    try { return decodeURIComponent(escaped); } catch (e) { return String.fromCharCode.apply(null, bytes); }
  }

  function utf8ToBase64(str) {
    var text = String(str == null ? '' : str);
    var bytes;
    if (global.TextEncoder) {
      bytes = new global.TextEncoder().encode(text);
    } else {
      return global.btoa(unescape(encodeURIComponent(text)));
    }
    var chunk = 0x8000;
    var out = '';
    for (var i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return global.btoa(out);
  }

  /* ---------------- Token ---------------- */

  function tokenFromLegacy(raw) {
    if (!raw) return null;
    var parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) {}
    if (typeof parsed === 'string') return parsed || null;
    if (parsed && typeof parsed === 'object') {
      var candidates = [
        parsed.token,
        parsed.access_token,
        parsed.accessToken,
        parsed.jwt,
        parsed.user && parsed.user.token,
        parsed.user && parsed.user.access_token,
        parsed.backend && parsed.backend.token
      ];
      for (var i = 0; i < candidates.length; i++) {
        if (typeof candidates[i] === 'string' && candidates[i]) return candidates[i];
      }
    }
    // 旧记录可能不是标准 JSON，退化为正则提取。
    var m = /"(?:token|access_token|accessToken)"\s*:\s*"([^"]+)"/.exec(raw);
    if (m) return m[1];
    if (/^(github_pat_|ghp_|gho_|ghu_|ghs_|ghr_)[A-Za-z0-9_]+$/.test(raw.trim())) return raw.trim();
    return null;
  }

  function storageGet(store, key) {
    try { return store ? store.getItem(key) : null; } catch (e) { return null; }
  }

  function storageRemove(store, key) {
    try { if (store) store.removeItem(key); } catch (e) {}
  }

  function getToken() {
    // 会话优先：勾选「仅本次会话」时只写 sessionStorage。
    var session = storageGet(global.sessionStorage, TOKEN_KEY);
    if (session && session.trim()) return session.trim();
    var own = storageGet(global.localStorage, TOKEN_KEY);
    if (own && own.trim()) return own.trim();
    return null;
  }

  // 旧 CMS 凭据只用于「明确迁移」，绝不被 getToken() 静默继承。
  function getLegacyToken() {
    for (var i = 0; i < LEGACY_KEYS.length; i++) {
      var raw = storageGet(global.localStorage, LEGACY_KEYS[i]) ||
        storageGet(global.sessionStorage, LEGACY_KEYS[i]);
      var inherited = tokenFromLegacy(raw);
      if (inherited) return inherited;
    }
    return null;
  }

  function setToken(token, sessionOnly) {
    var t = String(token == null ? '' : token).trim();
    if (!t) throw new Error('Token 不能为空');
    if (sessionOnly) {
      try {
        global.sessionStorage.setItem(TOKEN_KEY, t);
      } catch (e) {
        // 严禁静默降级写 localStorage，避免「仅本次会话」的 Token 被持久化泄露。
        throw new Error('当前浏览器禁用了 sessionStorage，无法仅本次会话保存 Token（已取消持久化以防泄露）');
      }
      try { global.localStorage.removeItem(TOKEN_KEY); } catch (e2) { /* 清理失败不影响本次会话登录 */ }
    } else {
      global.localStorage.setItem(TOKEN_KEY, t);
      try { global.sessionStorage.removeItem(TOKEN_KEY); } catch (e3) { /* 清理失败不影响持久化登录 */ }
    }
    return t;
  }

  function clearLegacy() {
    LEGACY_KEYS.forEach(function (key) {
      storageRemove(global.localStorage, key);
      storageRemove(global.sessionStorage, key);
    });
  }

  function clearToken() {
    storageRemove(global.localStorage, TOKEN_KEY);
    storageRemove(global.sessionStorage, TOKEN_KEY);
    clearLegacy();
  }

  function looksLikeGithubToken(token) {
    // 温和校验：只认 GitHub 常见前缀，合法新前缀也放行其余前缀的尝试。
    return /^(github_pat_|ghp_|gho_|ghu_|ghs_|ghr_)/i.test(String(token || '').trim());
  }

  /* ---------------- HTTP ---------------- */

  function request(path, options) {
    options = options || {};
    var headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    var token = options.token || getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (options.headers) {
      for (var k in options.headers) {
        if (Object.prototype.hasOwnProperty.call(options.headers, k)) headers[k] = options.headers[k];
      }
    }

    var init = {
      method: options.method || 'GET',
      headers: headers,
      cache: 'no-store'
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    return global.fetch(API_ROOT + path, init).then(function (res) {
      var scopes = (res.headers && res.headers.get('X-OAuth-Scopes')) || '';
      if (res.status === 204) return options.withHeaders ? { data: null, scopes: scopes } : null;
      return res.text().then(function (text) {
        var data = null;
        if (text) {
          try { data = JSON.parse(text); } catch (e) { data = text; }
        }
        if (!res.ok) {
          var err = new Error((data && data.message) || ('GitHub API ' + res.status));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return options.withHeaders ? { data: data, scopes: scopes } : data;
      });
    });
  }

  function parseScopes(header) {
    return String(header || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function broadScopes(scopes) {
    return (scopes || []).filter(function (scope) {
      return scope === 'repo' || scope === 'delete_repo' || scope === 'workflow' ||
        scope.indexOf('admin:') === 0;
    });
  }

  /* ---------------- 鉴权 ---------------- */

  function verifyAuth(token) {
    var t = String(token || getToken() || '').trim();
    if (!t) return Promise.reject(new Error('缺少 GitHub Token'));

    return Promise.all([
      request('/user', { token: t, withHeaders: true }),
      request(repoPath(''), { token: t })
    ]).then(function (results) {
      var userResult = results[0] || {};
      var user = userResult.data || userResult;
      var repo = results[1];
      var scopes = parseScopes(userResult.scopes);
      var canWrite = !!(repo && repo.permissions && repo.permissions.push);
      if (!canWrite) {
        var err = new Error('这个 Token 对 ' + OWNER + '/' + REPO + ' 没有写入权限');
        err.status = 403;
        err.code = 'NO_WRITE';
        throw err;
      }
      return {
        ok: true,
        user: user,
        repo: repo,
        login: user && user.login,
        canWrite: true,
        scopes: scopes,
        broadScopes: broadScopes(scopes)
      };
    });
  }

  /* ---------------- 分支 / Tree ---------------- */

  function getBranchHead() {
    return request(repoPath('/git/ref/heads/' + BRANCH)).then(function (ref) {
      var sha = ref && ref.object && ref.object.sha;
      if (!sha) throw new Error('无法读取 ' + BRANCH + ' 分支');
      return request(repoPath('/git/commits/' + sha)).then(function (commit) {
        return {
          commitSha: sha,
          treeSha: commit.tree.sha,
          message: commit.message,
          date: commit.author && commit.author.date,
          url: commit.html_url
        };
      });
    });
  }

  function getTree(treeSha, recursive) {
    var suffix = '/git/trees/' + encodeURIComponent(treeSha) + (recursive ? '?recursive=1' : '');
    return request(repoPath(suffix));
  }

  /* ---------------- 文本 / 图片读取 ---------------- */

  function getContents(path) {
    var suffix = '/contents/' + encodePath(normalizePath(path)) + '?ref=' + encodeURIComponent(BRANCH);
    return request(repoPath(suffix));
  }

  function getBlobText(sha) {
    return request(repoPath('/git/blobs/' + encodeURIComponent(sha))).then(function (blob) {
      if (!blob || blob.encoding !== 'base64' || typeof blob.content !== 'string') {
        throw new Error('无法读取 Blob ' + sha);
      }
      return decodeUtf8Base64(blob.content);
    });
  }

  function getFile(path) {
    return getContents(path).then(function (data) {
      if (Array.isArray(data)) throw new Error('这是一个目录：' + path);
      if (!data || data.type !== 'file') throw new Error('不是文件：' + path);
      if (data.encoding !== 'none' && typeof data.content === 'string') {
        return decodeUtf8Base64(data.content);
      }
      if (data.sha) return getBlobText(data.sha);
      throw new Error('无法读取文件内容：' + path);
    });
  }

  function getBlobObjectUrl(sha, mime) {
    var key = sha + '|' + mime;
    if (blobCache[key]) return Promise.resolve(blobCache[key]);

    return request(repoPath('/git/blobs/' + encodeURIComponent(sha))).then(function (blob) {
      if (!blob || blob.encoding !== 'base64' || typeof blob.content !== 'string') {
        throw new Error('无法读取图片 Blob ' + sha);
      }
      var bytes = base64ToBytes(blob.content);
      var url = global.URL.createObjectURL(new global.Blob([bytes], { type: mime }));
      blobCache[key] = url;
      return url;
    });
  }

  function getRawImageUrl(path, sha) {
    var mime = mimeFromPath(path);
    if (sha) return getBlobObjectUrl(sha, mime);
    return getContents(path).then(function (data) {
      if (!data || !data.sha) throw new Error('找不到图片：' + path);
      return getBlobObjectUrl(data.sha, mime);
    });
  }

  function getBlobUrl(path) {
    return getRawImageUrl(path, null);
  }

  function clearBlobCache() {
    Object.keys(blobCache).forEach(function (key) {
      try { global.URL.revokeObjectURL(blobCache[key]); } catch (e) {}
      delete blobCache[key];
    });
  }

  /* ---------------- Front matter ---------------- */

  function unquote(value) {
    var v = String(value == null ? '' : value).trim();
    if ((v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') ||
        (v.charAt(0) === "'" && v.charAt(v.length - 1) === "'")) {
      v = v.slice(1, -1);
    }
    return v;
  }

  function parseFrontMatter(text) {
    var meta = Object.create(null);
    var m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ''));
    if (!m) return meta;

    m[1].split(/\r?\n/).forEach(function (line) {
      var kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (!kv) return;
      var key = kv[1];
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') return;
      var raw = kv[2].trim();

      if (raw === 'true') { meta[key] = true; return; }
      if (raw === 'false') { meta[key] = false; return; }
      if (raw === 'null' || raw === '~') { meta[key] = null; return; }
      if (/^\[.*\]$/.test(raw)) {
        var inner = raw.slice(1, -1).trim();
        meta[key] = inner ? inner.split(',').map(function (s) { return unquote(s); }).filter(Boolean) : [];
        return;
      }
      meta[key] = unquote(raw);
    });
    return meta;
  }

  function dateValue(value) {
    if (!value) return 0;
    var t = Date.parse(String(value).replace(' ', 'T'));
    return isNaN(t) ? 0 : t;
  }

  /* ---------------- 文章列表 ---------------- */

  function listPosts() {
    return getBranchHead().then(function (head) {
      return getTree(head.treeSha, true);
    }).then(function (tree) {
      var entries = (tree && tree.tree) || [];
      var bySlug = Object.create(null);
      var order = [];

      entries.forEach(function (entry) {
        var m = /^content\/posts\/([^/]+)\/index\.md$/.exec(entry.path || '');
        if (!m || entry.type !== 'blob') return;
        var slug = m[1];
        if (!bySlug[slug]) {
          bySlug[slug] = {
            slug: slug,
            path: entry.path,
            sha: entry.sha,
            size: entry.size,
            images: []
          };
          order.push(slug);
        }
      });

      entries.forEach(function (entry) {
        if (entry.type !== 'blob') return;
        var m = /^content\/posts\/([^/]+)\/(.+)$/.exec(entry.path || '');
        if (!m) return;
        var post = bySlug[m[1]];
        if (!post || m[2] === 'index.md' || !IMAGE_RE.test(entry.path)) return;
        post.images.push({
          path: entry.path,
          name: m[2],
          sha: entry.sha,
          size: entry.size
        });
      });

      var posts = order.map(function (slug) {
        var post = bySlug[slug];
        post.images.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
        return post;
      });

      return Promise.all(posts.map(function (post) {
        return getFile(post.path).then(function (text) {
          post.content = text;
          post.meta = parseFrontMatter(text);
          post.title = post.meta.title || post.slug;
          post.date = post.meta.date || '';
          post.draft = post.meta.draft === true;
          return post;
        }).catch(function (err) {
          post.content = '';
          post.meta = {};
          post.title = post.slug;
          post.date = '';
          post.draft = false;
          post.error = err.message;
          return post;
        });
      }));
    }).then(function (posts) {
      posts.sort(function (a, b) {
        return dateValue(b.date) - dateValue(a.date) || a.slug.localeCompare(b.slug);
      });
      return posts;
    });
  }

  /* ---------------- 相册 ---------------- */

  function listGallery() {
    return getBranchHead().then(function (head) {
      return getTree(head.treeSha, true);
    }).then(function (tree) {
      var prefix = 'content/gallery/';
      var images = [];
      var index = null;

      ((tree && tree.tree) || []).forEach(function (entry) {
        if (entry.type !== 'blob' || String(entry.path).indexOf(prefix) !== 0) return;
        var name = entry.path.slice(prefix.length);
        if (!name || name.indexOf('/') !== -1) return;

        if (name === '_index.md') {
          index = { path: entry.path, name: name, sha: entry.sha, size: entry.size };
          return;
        }
        if (!IMAGE_RE.test(name)) return;
        images.push({ path: entry.path, name: name, sha: entry.sha, size: entry.size });
      });

      images.sort(function (a, b) {
        return a.name.localeCompare(b.name, undefined, { numeric: true });
      });

      return { images: images, index: index, truncated: !!(tree && tree.truncated) };
    });
  }

  /* ---------------- 原子提交 ---------------- */

  function createBlob(content, isBase64) {
    var b64 = isBase64
      ? String(content == null ? '' : content).replace(/\s+/g, '')
      : utf8ToBase64(content);

    return request(repoPath('/git/blobs'), {
      method: 'POST',
      body: { content: b64, encoding: 'base64' }
    });
  }

  function commitOnce(message, upserts, deletes) {
    return getBranchHead().then(function (head) {
      var jobs = upserts.map(function (file) {
        var isBase64 = file.encoding === 'base64' || file.isBase64 === true;
        var content = file.content !== undefined ? file.content : file.base64;
        return createBlob(content, isBase64).then(function (blob) {
          return {
            path: normalizePath(file.path),
            mode: '100644',
            type: 'blob',
            sha: blob.sha
          };
        });
      });

      return Promise.all(jobs).then(function (treeEntries) {
        deletes.forEach(function (path) {
          treeEntries.push({
            path: normalizePath(path),
            mode: '100644',
            type: 'blob',
            sha: null
          });
        });

        if (!treeEntries.length) throw new Error('没有需要提交的改动');

        return request(repoPath('/git/trees'), {
          method: 'POST',
          body: { base_tree: head.treeSha, tree: treeEntries }
        });
      }).then(function (tree) {
        return request(repoPath('/git/commits'), {
          method: 'POST',
          body: {
            message: message,
            tree: tree.sha,
            parents: [head.commitSha]
          }
        });
      }).then(function (commit) {
        return request(repoPath('/git/refs/heads/' + BRANCH), {
          method: 'PATCH',
          body: { sha: commit.sha, force: false }
        }).then(function () {
          return {
            commitSha: commit.sha,
            treeSha: commit.tree.sha,
            parentSha: head.commitSha,
            message: message,
            url: commit.html_url
          };
        });
      });
    });
  }

  // 只允许写作台真实会写入的三类路径，避免被 XSS / 草稿污染后任意写仓库。
  function assertSafeRepoPath(path) {
    var p = String(path == null ? '' : path);
    if (!p) throw new Error('文件路径不能为空');
    if (p.indexOf('\0') !== -1) throw new Error('文件路径包含非法字符');
    if (p.indexOf('\\') !== -1) throw new Error('文件路径不能包含反斜杠');
    if (p.charAt(0) === '/') throw new Error('文件路径不能以 / 开头');
    if (/\.svg$/i.test(p)) throw new Error('出于安全考虑不支持上传 SVG，请转为 PNG/WebP/JPG');

    var segments = p.split('/');
    for (var i = 0; i < segments.length; i++) {
      if (segments[i] === '' || segments[i] === '.' || segments[i] === '..') {
        throw new Error('文件路径包含非法路径段');
      }
      if (segments[i].charAt(0) === '.') {
        throw new Error('文件路径不能包含隐藏文件或隐藏目录');
      }
    }

    var postMatch = /^content\/posts\/[A-Za-z0-9\u4e00-\u9fa5_-][A-Za-z0-9\u4e00-\u9fa5._-]*\/(.+)$/.exec(p);
    if (postMatch) {
      var rel = postMatch[1];
      if (rel === 'index.md' || IMAGE_RE.test(rel)) return p;
      throw new Error('文章目录只允许 index.md 或图片文件：' + p);
    }

    var galleryMatch = /^content\/gallery\/([^/]+)$/.exec(p);
    if (galleryMatch) {
      var name = galleryMatch[1];
      if (name === '_index.md' || IMAGE_RE.test(name)) return p;
      throw new Error('相册目录只允许 _index.md 或图片文件：' + p);
    }

    if (p === 'content/about/index.md') return p;
    if (p === 'data/now.toml') return p;
    if (p === 'data/links.toml') return p;
    if (p === 'hugo.toml') return p;
    throw new Error('拒绝提交白名单之外的路径：' + p);
  }

  function commitFiles(options) {
    options = options || {};
    var message = options.message || 'content: update via writing desk';

    var upserts;
    var deletes;

    try {
      upserts = (options.upserts || []).filter(Boolean).map(function (file) {
        if (!file || !file.path) throw new Error('upsert 缺少 path');
        assertSafeRepoPath(file.path);
        return file;
      });
      deletes = (options.deletes || []).filter(Boolean).map(function (item) {
        var p = typeof item === 'string' ? item : (item && item.path);
        if (p) assertSafeRepoPath(p);
        return p;
      }).filter(Boolean);
    } catch (err) {
      return Promise.reject(err);
    }

    if (!upserts.length && !deletes.length) {
      return Promise.reject(new Error('没有需要提交的改动'));
    }

    function attempt(retriesLeft) {
      return commitOnce(message, upserts, deletes).catch(function (err) {
        // 分支在准备期间被更新时，重新读取 head 再试一次。
        if (retriesLeft > 0 && (err.status === 409 || err.status === 422)) {
          return attempt(retriesLeft - 1);
        }
        throw err;
      });
    }

    return attempt(1);
  }

  /* ---------------- 部署状态 ---------------- */

  function checkDeployStatus() {
    return request(repoPath('/commits/' + encodeURIComponent(BRANCH) + '/check-runs?per_page=100')).then(function (data) {
      var runs = (data && data.check_runs) || [];
      var run = runs.filter(function (r) {
        return /cloudflare\s*pages/i.test(r.name || '');
      })[0] || runs.filter(function (r) {
        return /cloudflare/i.test(r.name || '');
      })[0] || null;

      if (!run) {
        return {
          state: 'unknown',
          status: 'none',
          conclusion: null,
          name: null,
          detailsUrl: null,
          commitSha: null,
          checkedAt: new Date().toISOString()
        };
      }

      var status = run.status || 'unknown';
      var conclusion = run.conclusion || null;
      var state;

      if (status === 'queued') {
        state = 'queued';
      } else if (status === 'in_progress' || status === 'waiting' || status === 'requested' || status === 'pending') {
        state = 'in_progress';
      } else if (status === 'completed') {
        if (conclusion === 'success' || conclusion === 'neutral' || conclusion === 'skipped') {
          state = 'success';
        } else if (conclusion === 'failure' || conclusion === 'timed_out' ||
                   conclusion === 'cancelled' || conclusion === 'action_required' ||
                   conclusion === 'startup_failure') {
          state = 'failure';
        } else {
          state = 'unknown';
        }
      } else {
        state = status;
      }

      return {
        state: state,
        status: status,
        conclusion: conclusion,
        name: run.name || null,
        detailsUrl: run.details_url || run.html_url || null,
        commitSha: run.head_sha || null,
        checkedAt: new Date().toISOString()
      };
    });
  }

  /* ---------------- 导出 ---------------- */

  global.LycatGH = {
    owner: OWNER,
    repo: REPO,
    branch: BRANCH,
    apiRoot: API_ROOT,

    getToken: getToken,
    getLegacyToken: getLegacyToken,
    setToken: setToken,
    clearToken: clearToken,
    clearLegacy: clearLegacy,
    looksLikeGithubToken: looksLikeGithubToken,
    assertSafeRepoPath: assertSafeRepoPath,

    verifyAuth: verifyAuth,
    getBranchHead: getBranchHead,

    getFile: getFile,
    getBlobUrl: getBlobUrl,
    getRawImageUrl: getRawImageUrl,
    clearBlobCache: clearBlobCache,

    listPosts: listPosts,
    listGallery: listGallery,

    commitFiles: commitFiles,
    checkDeployStatus: checkDeployStatus,

    parseFrontMatter: parseFrontMatter
  };
})(window);
