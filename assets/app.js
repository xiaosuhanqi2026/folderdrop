/* Folderdrop — 把整个文件夹提交到 GitHub 仓库，目录结构原样保留 */
(function () {
  'use strict';

  var API = 'https://api.github.com';
  var LS_KEY = 'folderdrop.config.v1';

  var els = {
    toggleSettings: document.getElementById('toggleSettings'),
    settingsPanel: document.getElementById('settingsPanel'),
    repoInput: document.getElementById('repoInput'),
    branchInput: document.getElementById('branchInput'),
    prefixInput: document.getElementById('prefixInput'),
    tokenInput: document.getElementById('tokenInput'),
    rememberInput: document.getElementById('rememberInput'),
    verifyBtn: document.getElementById('verifyBtn'),
    saveBtn: document.getElementById('saveBtn'),
    connStatus: document.getElementById('connStatus'),
    connDot: document.getElementById('connDot'),
    dropzone: document.getElementById('dropzone'),
    pickFolder: document.getElementById('pickFolder'),
    pickFiles: document.getElementById('pickFiles'),
    fileInput: document.getElementById('fileInput'),
    folderInput: document.getElementById('folderInput'),
    targetHint: document.getElementById('targetHint'),
    tokenWarn: document.getElementById('tokenWarn'),
    listArea: document.getElementById('listArea'),
    listSummary: document.getElementById('listSummary'),
    fileList: document.getElementById('fileList'),
    clearList: document.getElementById('clearList'),
    uploadbar: document.getElementById('uploadbar'),
    progressFill: document.getElementById('progressFill'),
    barText: document.getElementById('barText'),
    barPct: document.getElementById('barPct'),
    startUpload: document.getElementById('startUpload'),
    toast: document.getElementById('toast')
  };

  var cfg = { repo: '', branch: 'main', prefix: '', token: '', remember: false };
  var entries = [];   // { id, file, rel, size, status, error, sha }
  var seq = 0;
  var running = false;

  /* ---------------- 配置读写 ---------------- */

  function loadConfig() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        cfg.repo = d.repo || '';
        cfg.branch = d.branch || 'main';
        cfg.prefix = d.prefix || '';
        cfg.remember = !!d.remember;
        if (cfg.remember && d.token) cfg.token = d.token;
      }
    } catch (e) { /* 忽略损坏的本地配置 */ }
    if (!cfg.repo) cfg.repo = guessRepo();
  }

  function guessRepo() {
    var host = location.hostname || '';
    var seg = location.pathname.split('/').filter(Boolean);
    if (/\.github\.io$/i.test(host)) {
      var owner = host.replace(/\.github\.io$/i, '');
      return owner + '/' + (seg.length ? seg[0] : owner + '.github.io');
    }
    return '';
  }

  function persist() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        repo: cfg.repo,
        branch: cfg.branch,
        prefix: cfg.prefix,
        remember: cfg.remember,
        token: cfg.remember ? cfg.token : ''
      }));
    } catch (e) { /* 隐私模式下忽略 */ }
  }

  function syncToInputs() {
    els.repoInput.value = cfg.repo;
    els.branchInput.value = cfg.branch || 'main';
    els.prefixInput.value = cfg.prefix;
    els.tokenInput.value = cfg.token;
    els.rememberInput.checked = cfg.remember;
    els.connDot.className = 'dot' + (cfg.token ? ' ok' : '');
    if (els.tokenWarn) els.tokenWarn.hidden = !!cfg.token;
  }

  function applyInputs() {
    cfg.repo = els.repoInput.value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    cfg.branch = els.branchInput.value.trim() || 'main';
    cfg.prefix = els.prefixInput.value.trim();
    cfg.token = els.tokenInput.value.trim();
    cfg.remember = els.rememberInput.checked;
    persist();
    updateTargetHint();
    if (els.tokenWarn) els.tokenWarn.hidden = !!cfg.token;
  }

  function parseRepo(value) {
    var v = String(value || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
    var parts = v.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    return { owner: parts[0], repo: parts[1] };
  }

  /* ---------------- 路径处理 ---------------- */

  function joinPath(prefix, rel) {
    var clean = String(rel || '').replace(/\\/g, '/');
    var segs = clean.split('/').filter(function (s) { return s && s !== '.' && s !== '..'; });
    var pre = String(prefix || '').replace(/\\/g, '/').split('/').filter(function (s) {
      return s && s !== '.' && s !== '..';
    });
    return pre.concat(segs).join('/');
  }

  function updateTargetHint() {
    var t = parseRepo(cfg.repo);
    if (!t) { els.targetHint.textContent = '文件夹按原路径提交，不会被压平成一层'; return; }
    var where = t.owner + '/' + t.repo + (cfg.prefix ? ' · ' + cfg.prefix.replace(/^\/+|\/+$/g, '') + '/' : '');
    els.targetHint.textContent = '将提交到 ' + where;
  }

  /* ---------------- 提示 ---------------- */

  var toastTimer = null;
  function toast(msg, kind) {
    els.toast.textContent = msg;
    els.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.className = 'toast'; }, kind === 'error' ? 6000 : 3200);
  }

  function setConnStatus(text, kind) {
    els.connStatus.textContent = text;
    els.connStatus.className = 'conn-status' + (kind ? ' ' + kind : '');
    els.connDot.className = 'dot' + (kind === 'ok' ? ' ok' : kind === 'error' ? ' bad' : '');
  }

  /* ---------------- 文件收集 ---------------- */

  function addItems(list, silent) {
    if (!list || !list.length) return;
    var seen = {};
    entries.forEach(function (e) { seen[joinPath(cfg.prefix, e.rel).toLowerCase()] = 1; });
    var added = 0, dup = 0, skipped = 0;
    list.forEach(function (it) {
      var rel = it.rel || (it.file && it.file.name) || '';
      if (!rel) return;
      var key = joinPath(cfg.prefix, rel).toLowerCase();
      if (seen[key]) { dup++; return; }
      seen[key] = 1;
      if (it.file.size > 100 * 1024 * 1024) { skipped++; return; }
      entries.push({ id: ++seq, file: it.file, rel: rel.replace(/^\/+/, ''), size: it.file.size, status: 'pending' });
      added++;
    });
    render();
    if (silent) return;
    var msg = [];
    if (added) msg.push('已加入 ' + added + ' 个文件');
    if (dup) msg.push('跳过 ' + dup + ' 个重复路径');
    if (skipped) msg.push('跳过 ' + skipped + ' 个超过 100 MB 的文件');
    if (msg.length) toast(msg.join('，'));
  }

  function readAllEntries(reader) {
    return new Promise(function (resolve, reject) {
      var out = [];
      (function next() {
        reader.readEntries(function (batch) {
          if (!batch.length) return resolve(out);
          for (var i = 0; i < batch.length; i++) out.push(batch[i]);
          next();
        }, reject);
      })();
    });
  }

  function walkEntry(entry, out) {
    return new Promise(function (resolve) {
      if (entry.isFile) {
        entry.file(function (file) {
          out.push({ file: file, rel: entry.fullPath.replace(/^\/+/, '') });
          resolve();
        }, function () { resolve(); });
      } else if (entry.isDirectory) {
        readAllEntries(entry.createReader()).then(function (children) {
          var i = 0;
          (function step() {
            if (i >= children.length) return resolve();
            walkEntry(children[i++], out).then(step);
          })();
        }).catch(function () { resolve(); });
      } else {
        resolve();
      }
    });
  }

  function handleDrop(ev) {
    ev.preventDefault();
    els.dropzone.classList.remove('dragging');
    var dt = ev.dataTransfer;
    if (!dt) return;

    /* 必须在任何 await 之前同步取出 entry，否则 DataTransfer 会失效 */
    var roots = [];
    var items = dt.items;
    if (items && items.length) {
      for (var i = 0; i < items.length; i++) {
        if (items[i].kind !== 'file') continue;
        var entry = items[i].webkitGetAsEntry ? items[i].webkitGetAsEntry() : null;
        if (entry) roots.push(entry);
      }
    }

    if (!roots.length) {
      var plain = [];
      for (var j = 0; j < dt.files.length; j++) plain.push({ file: dt.files[j], rel: dt.files[j].name });
      addItems(plain);
      return;
    }

    var out = [];
    var idx = 0;
    els.dropzone.classList.add('dragging');
    (function step() {
      if (idx >= roots.length) {
        els.dropzone.classList.remove('dragging');
        addItems(out);
        return;
      }
      walkEntry(roots[idx++], out).then(step);
    })();
  }

  /* ---------------- 渲染 ---------------- */

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var STATUS_TEXT = {
    pending: '待提交',
    uploading: '上传中',
    done: '已提交',
    error: '失败'
  };

  var ICON_FILE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M14 3H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7z"/><path d="M14 3v4h4"/></svg>';
  var ICON_WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="8.4"/><path d="M12 8.4v4.4"/><path d="M12 16.1h.01"/></svg>';

  function render() {
    var total = entries.length;
    els.listArea.hidden = total === 0;
    els.uploadbar.hidden = total === 0;

    var bytes = 0;
    var done = 0, failed = 0, pending = 0;
    entries.forEach(function (e) {
      bytes += e.size;
      if (e.status === 'done') done++;
      else if (e.status === 'error') failed++;
      else if (e.status === 'pending') pending++;
    });

    els.listSummary.textContent = total + ' 个文件 · ' + formatSize(bytes)
      + (done ? ' · 已提交 ' + done : '')
      + (failed ? ' · 失败 ' + failed : '');

    var html = entries.map(function (e) {
      return rowHtml(e);
    }).join('');
    els.fileList.innerHTML = html;

    els.barText.textContent = running
      ? '正在提交 ' + done + ' / ' + total
      : (pending ? '共 ' + total + ' 个文件，' + formatSize(bytes) : '共 ' + total + ' 个文件，已全部处理');

    els.startUpload.disabled = running || pending === 0;
    els.clearList.disabled = running;
    updateProgress();
  }

  function rowHtml(e) {
    var full = joinPath(cfg.prefix, e.rel);
    var cut = full.lastIndexOf('/');
    var dir = cut >= 0 ? full.slice(0, cut + 1) : '';
    var name = cut >= 0 ? full.slice(cut + 1) : full;
    var cls = 'file-row' + (e.status === 'error' ? ' error' : '');
    return '<div class="' + cls + '" data-id="' + e.id + '">'
      + '<span class="fr-icon">' + (e.status === 'error' ? ICON_WARN : ICON_FILE) + '</span>'
      + '<span class="fr-path" title="' + escapeHtml(e.error || full) + '">'
      + (dir ? '<span class="fr-dir">' + escapeHtml(dir) + '</span>' : '')
      + '<span class="fr-name">' + escapeHtml(name) + '</span>'
      + '</span>'
      + '<span class="fr-size">' + formatSize(e.size) + '</span>'
      + '<span class="fr-status ' + e.status + '">' + (STATUS_TEXT[e.status] || '') + '</span>'
      + '</div>';
  }

  function updateRow(e) {
    var node = els.fileList.querySelector('[data-id="' + e.id + '"]');
    if (!node) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = rowHtml(e);
    node.replaceWith(tmp.firstChild);
  }

  function updateProgress() {
    var total = entries.length || 1;
    var settled = 0;
    entries.forEach(function (e) { if (e.status === 'done' || e.status === 'error') settled++; });
    var pct = Math.round((settled / total) * 100);
    els.progressFill.style.width = pct + '%';
    if (els.barPct) els.barPct.textContent = pct + '%';
  }

  /* ---------------- GitHub API ---------------- */

  function gh(path, opts) {
    opts = opts || {};
    var headers = {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + cfg.token,
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (opts.body) headers['Content-Type'] = 'application/json';

    return fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    }).then(function (res) {
      if (res.status === 204) return null;
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var msg = 'GitHub ' + res.status;
          if (data && data.message) msg += '：' + data.message;
          if (data && data.errors && data.errors.length) {
            msg += '（' + data.errors.map(function (x) { return x.message || x.code || ''; }).join('；') + '）';
          }
          if (res.status === 401) msg += ' — Token 无效或已过期';
          if (res.status === 403) msg += ' — 权限不足或触发速率限制';
          if (res.status === 404) msg += ' — 仓库/分支不存在，或 Token 无权访问';
          var err = new Error(msg);
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function utf8ToBase64(str) {
    return btoa(String.fromCharCode.apply(null, new TextEncoder().encode(str)));
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var s = String(reader.result);
        var i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : '');
      };
      reader.onerror = function () { reject(new Error('读取本地文件失败：' + file.name)); };
      reader.readAsDataURL(file);
    });
  }

  function mapLimit(list, limit, worker) {
    var i = 0;
    var workers = [];
    var n = Math.min(limit, list.length);
    for (var k = 0; k < n; k++) {
      workers.push((function loop() {
        if (i >= list.length) return Promise.resolve();
        var item = list[i++];
        return Promise.resolve(worker(item)).then(loop);
      })());
    }
    return Promise.all(workers);
  }

  function resolveBase(owner, repo) {
    return gh('/repos/' + owner + '/' + repo + '/git/ref/heads/' + encodeURIComponent(cfg.branch))
      .then(function (ref) {
        return gh('/repos/' + owner + '/' + repo + '/git/commits/' + ref.object.sha)
          .then(function (commit) {
            return { commit: ref.object.sha, tree: commit.tree.sha };
          });
      })
      .catch(function (err) {
        if (err.status !== 404) throw err;
        /* 分支还不存在：先用 Contents API 建一个 README 生成首个提交 */
        return gh('/repos/' + owner + '/' + repo + '/contents/README.md', {
          method: 'PUT',
          body: JSON.stringify({
            message: '初始化仓库',
            content: utf8ToBase64('#' + ' ' + repo),
            branch: cfg.branch
          })
        }).then(function () {
          return gh('/repos/' + owner + '/' + repo + '/git/ref/heads/' + encodeURIComponent(cfg.branch));
        }).then(function (ref) {
          return gh('/repos/' + owner + '/' + repo + '/git/commits/' + ref.object.sha);
        }).then(function (commit) {
          return { commit: commit.sha, tree: commit.tree.sha };
        });
      });
  }

  /* ---------------- 提交流程 ---------------- */

  function startUpload() {
    if (running) return;
    applyInputs();

    var target = parseRepo(cfg.repo);
    if (!target) {
      openSettings();
      toast('请先填写仓库，格式为 owner/repo', 'error');
      return;
    }
    if (!cfg.token) {
      openSettings();
      toast('请先填写 GitHub Token', 'error');
      return;
    }

    var queue = entries.filter(function (e) { return e.status !== 'done'; });
    if (!queue.length) { toast('没有待提交的文件'); return; }

    running = true;
    els.startUpload.disabled = true;
    render();

    var base;
    resolveBase(target.owner, target.repo)
      .then(function (b) {
        base = b;
        return mapLimit(queue, 4, function (e) {
          e.status = 'uploading';
          updateRow(e);
          return fileToBase64(e.file)
            .then(function (b64) {
              return gh('/repos/' + target.owner + '/' + target.repo + '/git/blobs', {
                method: 'POST',
                body: JSON.stringify({ content: b64, encoding: 'base64' })
              });
            })
            .then(function (blob) {
              e.sha = blob.sha;
              e.status = 'done';
              e.error = '';
            })
            .catch(function (err) {
              e.status = 'error';
              e.error = err.message || String(err);
            })
            .then(function () {
              updateRow(e);
              updateProgress();
              els.barText.textContent = '正在提交 ' + countDone() + ' / ' + entries.length;
            });
        });
      })
      .then(function () {
        var ok = entries.filter(function (e) { return e.status === 'done' && e.sha; });
        if (!ok.length) throw new Error('没有文件成功进入暂存，已放弃本次提交');

        var tree = ok.map(function (e) {
          return { path: joinPath(cfg.prefix, e.rel), mode: '100644', type: 'blob', sha: e.sha };
        });

        return gh('/repos/' + target.owner + '/' + target.repo + '/git/trees', {
          method: 'POST',
          body: JSON.stringify({ base_tree: base.tree, tree: tree })
        })
          .then(function (newTree) {
            return gh('/repos/' + target.owner + '/' + target.repo + '/git/commits', {
              method: 'POST',
              body: JSON.stringify({
                message: '上传 ' + ok.length + ' 个文件（Folderdrop）' + (cfg.prefix ? ' → ' + cfg.prefix : ''),
                tree: newTree.sha,
                parents: [base.commit]
              })
            });
          })
          .then(function (commit) {
            return gh('/repos/' + target.owner + '/' + target.repo + '/git/refs/heads/' + encodeURIComponent(cfg.branch), {
              method: 'PATCH',
              body: JSON.stringify({ sha: commit.sha, force: false })
            }).then(function () { return commit; });
          })
          .then(function (commit) {
            var failed = entries.filter(function (e) { return e.status === 'error'; }).length;
            var url = 'https://github.com/' + target.owner + '/' + target.repo + '/commit/' + commit.sha;
            toast('已提交 ' + ok.length + ' 个文件' + (failed ? '，' + failed + ' 个失败' : '') + ' · 点击查看提交记录', 'ok');
            els.barText.textContent = '提交完成 · ' + ok.length + ' 个文件';
            showCommitLink(url, target);
            return null;
          });
      })
      .catch(function (err) {
        console.error(err);
        toast(err.message || String(err), 'error');
        els.barText.textContent = '提交中断，请检查设置后重试';
      })
      .then(function () {
        running = false;
        render();
      });
  }

  function countDone() {
    var n = 0;
    entries.forEach(function (e) { if (e.status === 'done') n++; });
    return n;
  }

  function showCommitLink(url, target) {
    var old = document.getElementById('commitBanner');
    if (old) old.remove();
    var div = document.createElement('div');
    div.id = 'commitBanner';
    div.className = 'commit-banner';
    div.innerHTML = '<span class="cb-ok">提交成功</span>'
      + '<a href="' + url + '" target="_blank" rel="noopener">在 GitHub 查看提交</a>'
      + '<a href="https://github.com/' + target.owner + '/' + target.repo + '" target="_blank" rel="noopener">打开仓库</a>';
    els.listArea.appendChild(div);
  }

  /* ---------------- 设置面板交互 ---------------- */

  function openSettings() {
    els.settingsPanel.hidden = false;
  }

  function verify() {
    applyInputs();
    if (!cfg.token) { setConnStatus('请先填写 Token', 'error'); return; }
    setConnStatus('验证中…');
    var target = parseRepo(cfg.repo);
    gh('/user')
      .then(function (me) {
        if (!target) {
          setConnStatus('已连接 ' + me.login + ' · 未填写仓库', 'ok');
          return null;
        }
        return gh('/repos/' + target.owner + '/' + target.repo).then(function (repo) {
          var canPush = repo.permissions ? repo.permissions.push : undefined;
          if (canPush === false) {
            setConnStatus('已连接 ' + me.login + ' · 没有该仓库写权限', 'error');
          } else {
            setConnStatus('已连接 ' + me.login + ' · ' + target.owner + '/' + target.repo + ' 可写', 'ok');
            persist();
          }
          return null;
        });
      })
      .catch(function (err) {
        setConnStatus(err.message, 'error');
      });
  }

  /* ---------------- 事件绑定 ---------------- */

  function bind() {
    els.toggleSettings.addEventListener('click', function () {
      els.settingsPanel.hidden = !els.settingsPanel.hidden;
    });
    els.saveBtn.addEventListener('click', function () {
      applyInputs();
      setConnStatus(cfg.token ? '设置已保存' : '设置已保存，但还没有 Token', cfg.token ? 'ok' : undefined);
      toast('设置已保存', 'ok');
    });
    els.verifyBtn.addEventListener('click', verify);
    els.tokenWarn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      openSettings();
      els.tokenInput.focus();
    });
    els.rememberInput.addEventListener('change', function () {
      applyInputs();
    });

    els.pickFiles.addEventListener('click', function (ev) {
      ev.stopPropagation();
      els.fileInput.click();
    });
    els.pickFolder.addEventListener('click', function (ev) {
      ev.stopPropagation();
      els.folderInput.click();
    });
    els.dropzone.addEventListener('click', function (ev) {
      if (ev.target.closest('button')) return;
      els.folderInput.click();
    });
    els.dropzone.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); els.folderInput.click(); }
    });

    els.fileInput.addEventListener('change', function () {
      var arr = [];
      for (var i = 0; i < this.files.length; i++) {
        arr.push({ file: this.files[i], rel: this.files[i].name });
      }
      addItems(arr);
      this.value = '';
    });

    els.folderInput.addEventListener('change', function () {
      var arr = [];
      for (var i = 0; i < this.files.length; i++) {
        var f = this.files[i];
        arr.push({ file: f, rel: f.webkitRelativePath || f.name });
      }
      addItems(arr);
      this.value = '';
    });

    els.clearList.addEventListener('click', function () {
      if (running) return;
      entries = [];
      var banner = document.getElementById('commitBanner');
      if (banner) banner.remove();
      render();
    });

    els.startUpload.addEventListener('click', startUpload);

    ['dragenter', 'dragover'].forEach(function (type) {
      els.dropzone.addEventListener(type, function (ev) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'copy';
        els.dropzone.classList.add('dragging');
      });
    });
    ['dragleave', 'dragend'].forEach(function (type) {
      els.dropzone.addEventListener(type, function () {
        els.dropzone.classList.remove('dragging');
      });
    });
    els.dropzone.addEventListener('drop', handleDrop);

    /* 拖到页面其他地方时不要让浏览器直接打开文件 */
    ['dragover', 'drop'].forEach(function (type) {
      document.addEventListener(type, function (ev) {
        if (els.dropzone.contains(ev.target)) return;
        ev.preventDefault();
      });
    });

    window.addEventListener('beforeunload', function (ev) {
      if (running) { ev.preventDefault(); ev.returnValue = ''; }
    });
  }

  /* ---------------- 启动 ---------------- */

  loadConfig();
  syncToInputs();
  updateTargetHint();
  bind();
  render();

  if (cfg.token) {
    setConnStatus('已载入本地保存的 Token');
  }
})();