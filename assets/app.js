/* Folderdrop — 文件夹直传 GitHub，界面沿用“小苏数据”模板的设计体系 */
(function () {
  'use strict';

  var API = 'https://api.github.com';
  var LS = 'folderdrop.v2';
  var MAX_BYTES = 100 * 1024 * 1024;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* ---------------- 图标 ---------------- */
  function S(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  }
  var ICON = {
    all: S('<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>'),
    image: S('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.8" cy="10" r="1.7"/><path d="m4 18 5.2-5.2 3.6 3.6 2.8-2.8L20 18"/>'),
    video: S('<rect x="2.5" y="5.5" width="13" height="13" rx="2.5"/><path d="m15.5 11 6-3.2v8.4l-6-3.2z"/>'),
    audio: S('<path d="M9.5 17.5V6.2l9-1.7v11"/><circle cx="6.8" cy="17.8" r="2.7"/><circle cx="16.2" cy="15.8" r="2.7"/>'),
    doc: S('<path d="M6.5 3h7.5l4 4v14h-11.5z"/><path d="M14 3v4.5h4"/><path d="M9.2 13h6M9.2 16.6h4"/>'),
    other: S('<path d="m12 3.2 8 4.4v8.8L12 20.8 4 16.4V7.6z"/><path d="m4 7.6 8 4.4 8-4.4M12 12v8.8"/>'),
    done: S('<path d="m5 12.5 4.4 4.4L19 7"/>'),
    error: S('<circle cx="12" cy="12" r="8.4"/><path d="M12 8.4v4.6M12 16.4h.01"/>'),
    eye: S('<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.6"/>'),
    dl: S('<path d="M12 4v10m0 0 3.6-3.6M12 14 8.4 10.4M4.5 19.5h15"/>'),
    trash: S('<path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 13h9.2l.9-13"/>'),
    check: S('<path d="m5 12.5 4.4 4.4L19 7"/>', 2.4)
  };

  var CATS = [
    { k: 'all', label: '全部文件', icon: 'all' },
    { k: 'image', label: '图片', icon: 'image' },
    { k: 'video', label: '视频', icon: 'video' },
    { k: 'audio', label: '音频', icon: 'audio' },
    { k: 'doc', label: '文档', icon: 'doc' },
    { k: 'other', label: '其他', icon: 'other' },
    { k: 'done', label: '已提交', icon: 'done' },
    { k: 'error', label: '失败', icon: 'error' }
  ];

  var THEMES = [['blue', '#38bdf8'], ['violet', '#a78bfa'], ['green', '#34d399'], ['amber', '#fbbf24'], ['rose', '#fb7185']];

  /* ---------------- 状态 ---------------- */
  var cfg = { repo: '', branch: 'main', prefix: '', token: '', remember: false, theme: 'blue', view: 'grid', sort: 'new' };
  var entries = [];        // { id, file, rel, size, status, error, sha }
  var seq = 0;
  var running = false;
  var state = { q: '', cat: 'all', selectMode: false, sel: {}, lastCommit: null, bannerOff: false };
  var thumbs = {};         // id -> objectURL

  /* ---------------- 配置 ---------------- */
  function guessRepo() {
    var host = location.hostname || '';
    var seg = location.pathname.split('/').filter(Boolean);
    if (/\.github\.io$/i.test(host)) {
      var owner = host.replace(/\.github\.io$/i, '');
      return owner + '/' + (seg.length ? seg[0] : owner + '.github.io');
    }
    return '';
  }

  function loadCfg() {
    try {
      var raw = localStorage.getItem(LS);
      if (raw) {
        var d = JSON.parse(raw) || {};
        cfg.repo = d.repo || '';
        cfg.branch = d.branch || 'main';
        cfg.prefix = d.prefix || '';
        cfg.remember = !!d.remember;
        cfg.theme = d.theme || 'blue';
        cfg.view = d.view === 'list' ? 'list' : 'grid';
        cfg.sort = d.sort || 'new';
        if (cfg.remember && d.token) cfg.token = d.token;
        if (d.lastCommit) state.lastCommit = d.lastCommit;
      }
    } catch (e) { /* 忽略损坏配置 */ }
    if (!cfg.repo) cfg.repo = guessRepo();
  }

  function saveCfg() {
    try {
      localStorage.setItem(LS, JSON.stringify({
        repo: cfg.repo, branch: cfg.branch, prefix: cfg.prefix, remember: cfg.remember,
        token: cfg.remember ? cfg.token : '', theme: cfg.theme, view: cfg.view, sort: cfg.sort,
        lastCommit: state.lastCommit
      }));
    } catch (e) { /* 隐私模式忽略 */ }
  }

  function parseRepo(v) {
    var s = String(v || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    var p = s.split('/').filter(Boolean);
    return p.length === 2 ? { owner: p[0], repo: p[1] } : null;
  }

  function joinPath(prefix, rel) {
    var segs = String(rel || '').replace(/\\/g, '/').split('/').filter(function (s) { return s && s !== '.' && s !== '..'; });
    var pre = String(prefix || '').replace(/\\/g, '/').split('/').filter(function (s) { return s && s !== '.' && s !== '..'; });
    return pre.concat(segs).join('/');
  }

  function normalizePrefix(v) {
    return String(v || '').replace(/\\/g, '/').split('/').filter(function (s) { return s && s !== '.' && s !== '..'; }).join('/');
  }

  /* ---------------- 工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtSize(n) {
    if (n == null) return '—';
    if (n < 1024) return n + ' B';
    var u = ['KB', 'MB', 'GB'], v = n / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
  }
  function extOf(name) {
    var i = String(name || '').lastIndexOf('.');
    if (i <= 0 || i === name.length - 1) return 'FILE';
    return name.slice(i + 1).toUpperCase().slice(0, 5);
  }
  function catOf(e) {
    var t = (e.file.type || '').toLowerCase();
    var n = e.rel || e.file.name;
    if (t.indexOf('image/') === 0) return 'image';
    if (t.indexOf('video/') === 0) return 'video';
    if (t.indexOf('audio/') === 0) return 'audio';
    if (/\.(pdf|docx?|xlsx?|pptx?|txt|md|markdown|json|csv|tsv|xml|ya?ml|ini|log|epub|rtf)$/i.test(n)) return 'doc';
    if (t.indexOf('text/') === 0) return 'doc';
    return 'other';
  }
  function isImage(e) { return (e.file.type || '').indexOf('image/') === 0; }
  function isText(e) {
    var t = (e.file.type || '').toLowerCase();
    if (t.indexOf('text/') === 0) return true;
    if (/(json|xml|javascript|x-sh|x-yaml|svg)/.test(t)) return true;
    return /\.(txt|md|markdown|json|js|mjs|ts|tsx|jsx|css|scss|less|html?|xml|svg|csv|log|ini|cfg|conf|yml|yaml|toml|py|java|c|h|cpp|cs|go|rs|php|rb|sql|sh|bat|ps1|vue|env)$/i.test(e.rel);
  }
  function timeAgo(ts) {
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  }

  function toast(msg, kind) {
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    $('#toastWrap').appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s, transform .25s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(function () { el.remove(); }, 260);
    }, kind === 'err' ? 6000 : 3200);
  }

  var dlgCallback = null;
  function confirmDialog(title, text, okText, cb) {
    $('#dlgTitle').textContent = title;
    $('#dlgText').textContent = text;
    $('#dlgOk').textContent = okText || '确定';
    dlgCallback = cb;
    openModal('#dialogModal');
  }

  function openModal(sel) { $(sel).classList.add('show'); }
  function closeModal(sel) { $(sel).classList.remove('show'); }
  function anyModalOpen() { return !!$('.modal.show'); }
  function closeAllModals() { $$('.modal.show').forEach(function (m) { m.classList.remove('show'); }); }

  /* ---------------- 文件收集 ---------------- */
  function addItems(list) {
    if (!list || !list.length) return;
    var seen = {};
    entries.forEach(function (e) { seen[joinPath(cfg.prefix, e.rel).toLowerCase()] = 1; });

    var added = 0, dup = 0, big = 0;
    list.forEach(function (it) {
      var rel = it.rel || (it.file && it.file.name) || '';
      if (!rel) return;
      rel = rel.replace(/^\/+/, '');
      var key = joinPath(cfg.prefix, rel).toLowerCase();
      if (seen[key]) { dup++; return; }
      seen[key] = 1;
      if (it.file.size > MAX_BYTES) { big++; return; }
      entries.push({ id: ++seq, file: it.file, rel: rel, size: it.file.size, status: 'pending', error: '' });
      added++;
    });

    render();
    var msg = [];
    if (added) msg.push('加入 ' + added + ' 个文件');
    if (dup) msg.push('跳过 ' + dup + ' 个重复路径');
    if (big) msg.push('跳过 ' + big + ' 个超过 100 MB 的文件');
    if (msg.length) toast(msg.join('，'), big ? 'err' : '');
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
    var dt = ev.dataTransfer;
    if (!dt) return;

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
      for (var j = 0; j < dt.files.length; j++) {
        plain.push({ file: dt.files[j], rel: dt.files[j].webkitRelativePath || dt.files[j].name });
      }
      addItems(plain);
      return;
    }

    var out = [];
    var idx = 0;
    (function step() {
      if (idx >= roots.length) { addItems(out); return; }
      walkEntry(roots[idx++], out).then(step);
    })();
  }

  /* ---------------- 渲染：侧栏 ---------------- */
  function counts() {
    var c = { all: entries.length, image: 0, video: 0, audio: 0, doc: 0, other: 0, done: 0, error: 0 };
    entries.forEach(function (e) {
      c[catOf(e)] = (c[catOf(e)] || 0) + 1;
      if (e.status === 'done') c.done++;
      if (e.status === 'error') c.error++;
    });
    return c;
  }

  function renderNav() {
    var c = counts();
    $('#nav').innerHTML = CATS.map(function (t) {
      var n = c[t.k] || 0;
      return '<div class="nav-item' + (state.cat === t.k ? ' active' : '') + '" data-cat="' + t.k + '">' +
        ICON[t.icon] + '<span>' + t.label + '</span><span class="cnt">' + (n || '') + '</span></div>';
    }).join('');
  }

  function renderStats() {
    var total = entries.length, bytes = 0, done = 0, bad = 0;
    entries.forEach(function (e) {
      bytes += e.size;
      if (e.status === 'done') done++;
      if (e.status === 'error') bad++;
    });
    $('#stCount').textContent = total + ' 个文件';
    $('#stSize').textContent = fmtSize(bytes);
    $('#stPct').textContent = total ? (done + bad) + ' / ' + total : '—';
    $('#stBar').style.width = total ? Math.round(((done + bad) / total) * 100) + '%' : '0%';

    var note = $('#stNote');
    if (state.lastCommit) {
      note.innerHTML = '最近提交 <a href="' + state.lastCommit.url + '" target="_blank" rel="noopener">' +
        esc(String(state.lastCommit.sha).slice(0, 7)) + '</a> · ' + timeAgo(state.lastCommit.at) +
        ' · ' + state.lastCommit.count + ' 个文件';
    } else if (!cfg.token) {
      note.textContent = '先在右上角设置仓库与 Token';
    } else if (!parseRepo(cfg.repo)) {
      note.textContent = '还差仓库地址（owner/repo）';
    } else {
      note.textContent = '已连接 ' + cfg.repo + ' · ' + cfg.branch;
    }

    var dot = $('#lockDot');
    dot.className = 'st-dot' + (cfg.token && parseRepo(cfg.repo) ? ' ok' : (!cfg.token ? '' : ' bad'));

    $('#syncInfo').textContent = parseRepo(cfg.repo)
      ? cfg.repo + ' · ' + cfg.branch + (cfg.token ? '' : ' · 未配置 Token')
      : '未选择仓库';

    var banner = $('#banner');
    if (state.bannerOff) {
      banner.classList.remove('show');
    } else if (!cfg.token) {
      $('#bannerText').textContent = '这个浏览器还没保存 GitHub Token，点「去设置」填入就能提交（换个浏览器或换台设备要各填一次）。';
      banner.classList.add('show');
    } else if (!parseRepo(cfg.repo)) {
      $('#bannerText').textContent = '还没填写仓库地址（格式 owner/repo），无法提交。';
      banner.classList.add('show');
    } else {
      banner.classList.remove('show');
    }
  }

  /* ---------------- 渲染：列表 ---------------- */
  function visible() {
    var q = state.q.trim().toLowerCase();
    var list = entries.filter(function (e) {
      if (state.cat === 'done' && e.status !== 'done') return false;
      if (state.cat === 'error' && e.status !== 'error') return false;
      if (state.cat !== 'all' && state.cat !== 'done' && state.cat !== 'error' && catOf(e) !== state.cat) return false;
      if (!q) return true;
      return joinPath(cfg.prefix, e.rel).toLowerCase().indexOf(q) > -1;
    });

    var sort = state.sort;
    list.sort(function (a, b) {
      if (sort === 'name') return a.rel.localeCompare(b.rel, 'zh');
      if (sort === 'big') return b.size - a.size;
      if (sort === 'small') return a.size - b.size;
      if (sort === 'old') return a.id - b.id;
      return b.id - a.id;
    });
    return list;
  }

  function thumbFor(e) {
    if (!isImage(e) || e.size > 12 * 1024 * 1024) return '';
    if (!thumbs[e.id]) {
      try { thumbs[e.id] = URL.createObjectURL(e.file); } catch (err) { return ''; }
    }
    return thumbs[e.id];
  }

  function cardHtml(e) {
    var full = joinPath(cfg.prefix, e.rel);
    var cut = full.lastIndexOf('/');
    var dir = cut >= 0 ? full.slice(0, cut + 1) : '';
    var name = cut >= 0 ? full.slice(cut + 1) : full;
    var cat = catOf(e);
    var url = thumbFor(e);
    var stText = { pending: '待提交', uploading: '上传中', done: '已提交', error: '失败' }[e.status] || '';
    var sel = state.sel[e.id] ? ' sel' : '';

    return '<div class="card' + sel + '" data-id="' + e.id + '" title="' + esc(e.error || full) + '">' +
      '<div class="tick">' + ICON.check + '</div>' +
      '<div class="thumb">' +
        (url ? '<img src="' + url + '" alt="" loading="lazy" />'
             : '<div class="fileicon" data-cat="' + cat + '">' + ICON[cat] + '<span class="ext">' + esc(extOf(name)) + '</span></div>') +
      '</div>' +
      '<div class="meta">' +
        '<div class="name">' + esc(name) + '</div>' +
        '<div class="sub"><span class="dir">' + esc(dir) + '</span>' +
        '<span class="right"><span class="szx">' + fmtSize(e.size) + '</span>' +
        '<span class="st-pill ' + e.status + '">' + stText + '</span></span></div>' +
      '</div>' +
      '<div class="ops">' +
        '<button class="icon-btn" data-act="preview" title="预览">' + ICON.eye + '</button>' +
        '<button class="icon-btn" data-act="dl" title="下载">' + ICON.dl + '</button>' +
        '<button class="icon-btn danger" data-act="rm" title="从列表移除">' + ICON.trash + '</button>' +
      '</div>' +
    '</div>';
  }

  function renderList() {
    var list = visible();
    var grid = $('#grid');
    grid.className = 'grid' + (cfg.view === 'list' ? ' list' : '') + (state.selectMode ? ' selecting' : '');
    grid.innerHTML = list.map(cardHtml).join('');

    var empty = $('#empty');
    var isEmpty = list.length === 0;
    empty.classList.toggle('hide', !isEmpty);
    if (isEmpty) {
      if (entries.length === 0) {
        $('#emptyTitle').textContent = '公司文件库还是空的';
        $('#emptyText').textContent = '把文件夹拖进窗口，里面的目录结构会原样保留；也可以点下面的按钮选。提交后公司同事打开这个网址就能看到。';
      } else {
        $('#emptyTitle').textContent = '没有匹配的文件';
        $('#emptyText').textContent = '当前筛选或搜索条件下没有结果，换个分类或清空搜索试试。';
      }
    }

    var bytes = 0;
    list.forEach(function (e) { bytes += e.size; });
    var cat = CATS.filter(function (c) { return c.k === state.cat; })[0];
    $('#listTitle').textContent = cat ? cat.label : '全部文件';
    var done = entries.filter(function (e) { return e.status === 'done'; }).length;
    var bad = entries.filter(function (e) { return e.status === 'error'; }).length;
    $('#listSub').textContent = list.length
      ? '共 ' + list.length + ' 个文件 · ' + fmtSize(bytes) +
        (done ? ' · 已提交 ' + done : '') + (bad ? ' · 失败 ' + bad : '')
      : '还没有文件';
  }

  function renderCrumbs() {
    var html = '';
    var t = parseRepo(cfg.repo);
    html += '<span class="crumb on" data-crumb="repo">' + (t ? esc(t.owner + '/' + t.repo) : '未选择仓库') + '</span>';
    var segs = normalizePrefix(cfg.prefix).split('/').filter(Boolean);
    segs.forEach(function (s, i) {
      html += '<span class="crumb-sep">/</span><span class="crumb' + (i === segs.length - 1 ? ' on' : '') +
        '" data-crumb="' + esc(segs.slice(0, i + 1).join('/')) + '">' + esc(s) + '</span>';
    });
    if (!segs.length) {
      html += '<span class="crumb-sep">/</span><span class="crumb on">根目录</span>';
    }
    $('#crumbs').innerHTML = html;
  }

  function renderQueue() {
    var q = $('#queue');
    if (!entries.length) { q.classList.remove('show'); return; }
    var done = 0, bad = 0;
    entries.forEach(function (e) { if (e.status === 'done') done++; if (e.status === 'error') bad++; });
    $('#qSub').textContent = entries.length + ' 项 · 完成 ' + done + (bad ? ' · 失败 ' + bad : '');
    $('#qBody').innerHTML = entries.map(function (e) {
      var cls = e.status === 'done' ? ' done' : e.status === 'error' ? ' err' : '';
      var label = { pending: '排队中', uploading: '上传中', done: '完成', error: '失败' }[e.status] || '';
      var full = joinPath(cfg.prefix, e.rel);
      var cut = full.lastIndexOf('/');
      var w = e.status === 'done' ? 100 : e.status === 'uploading' ? 55 : 0;
      return '<div class="q-item' + cls + '">' +
        '<div class="q-row"><span class="q-name">' + esc(e.rel.split('/').pop()) + '</span>' +
        '<span class="q-st">' + label + '</span></div>' +
        (cut >= 0 ? '<span class="q-dir">' + esc(full.slice(0, cut + 1)) + '</span>' : '') +
        '<div class="q-bar"><i style="width:' + w + '%"></i></div>' +
      '</div>';
    }).join('');
  }

  function updateSubmit() {
    var pending = entries.filter(function (e) { return e.status !== 'done'; }).length;
    var btn = $('#submitBtn');
    btn.disabled = running || pending === 0;
    btn.textContent = running ? '提交中…' : (pending ? '提交到 GitHub（' + pending + '）' : '提交到 GitHub');
  }

  function render() {
    renderNav();
    renderStats();
    renderCrumbs();
    renderList();
    renderQueue();
    updateSubmit();
    renderSel();
  }

  /* ---------------- 多选 ---------------- */
  function renderSel() {
    var bar = $('#selbar');
    bar.classList.toggle('show', state.selectMode);
    var ids = Object.keys(state.sel).filter(function (k) { return state.sel[k]; });
    var bytes = 0;
    ids.forEach(function (id) {
      var e = entries.filter(function (x) { return String(x.id) === String(id); })[0];
      if (e) bytes += e.size;
    });
    $('#selCount').textContent = ids.length;
    $('#selSize').textContent = ids.length ? ' · ' + fmtSize(bytes) : '';
    $('#selectBtn').classList.toggle('on', state.selectMode);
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
    return fetch(API + path, { method: opts.method || 'GET', headers: headers, body: opts.body })
      .then(function (res) {
        if (res.status === 204) return null;
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
          if (!res.ok) {
            var msg = 'GitHub ' + res.status;
            if (data && data.message) msg += '：' + data.message;
            if (res.status === 401) msg += ' — Token 无效或已过期';
            if (res.status === 403) msg += ' — 权限不足或触发速率限制';
            if (res.status === 404) msg += ' — 仓库/分支不存在，或 Token 无权访问';
            if (res.status === 422) msg += ' — 请求被拒绝（可能是同名文件冲突）';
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
      var r = new FileReader();
      r.onload = function () {
        var s = String(r.result), i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : '');
      };
      r.onerror = function () { reject(new Error('读取本地文件失败：' + file.name)); };
      r.readAsDataURL(file);
    });
  }

  function mapLimit(list, limit, worker) {
    var i = 0, workers = [], n = Math.min(limit, list.length);
    for (var k = 0; k < n; k++) {
      workers.push((function loop() {
        if (i >= list.length) return Promise.resolve();
        var item = list[i++];
        return Promise.resolve(worker(item)).then(loop);
      })());
    }
    return Promise.all(workers);
  }

  function resolveBase(target) {
    var base = '/repos/' + target.owner + '/' + target.repo;
    return gh(base + '/git/ref/heads/' + encodeURIComponent(cfg.branch))
      .then(function (ref) {
        return gh(base + '/git/commits/' + ref.object.sha).then(function (commit) {
          return { commit: ref.object.sha, tree: commit.tree.sha };
        });
      })
      .catch(function (err) {
        if (err.status !== 404) throw err;
        return gh(base + '/contents/README.md', {
          method: 'PUT',
          body: JSON.stringify({
            message: '初始化仓库', content: utf8ToBase64('# ' + target.repo), branch: cfg.branch
          })
        }).then(function () {
          return gh(base + '/git/ref/heads/' + encodeURIComponent(cfg.branch));
        }).then(function (ref) {
          return gh(base + '/git/commits/' + ref.object.sha);
        }).then(function (commit) {
          return { commit: commit.sha, tree: commit.tree.sha };
        });
      });
  }

  /* ---------------- 提交流程 ---------------- */
  function submit() {
    if (running) return;
    var target = parseRepo(cfg.repo);
    if (!target) { openSettings(); toast('请先填写仓库，格式 owner/repo', 'err'); return; }
    if (!cfg.token) { openSettings(); toast('请先填写 GitHub Token', 'err'); return; }

    var queue = entries.filter(function (e) {
      return e.status !== 'done' && (!state.selectMode || state.sel[e.id]);
    });
    if (!queue.length) { toast('没有待提交的文件'); return; }

    running = true;
    queue.forEach(function (e) { e.status = 'pending'; e.error = ''; });
    render();
    $('#queue').classList.add('show');

    var base;
    resolveBase(target)
      .then(function (b) {
        base = b;
        return mapLimit(queue, 4, function (e) {
          e.status = 'uploading';
          renderQueue(); renderList(); updateSubmit();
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
              renderQueue(); renderList(); renderStats(); updateSubmit();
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
                message: '上传 ' + ok.length + ' 个文件（公司文件）' + (cfg.prefix ? ' → ' + cfg.prefix : ''),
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
            state.lastCommit = {
              sha: commit.sha,
              count: ok.length,
              at: Date.now(),
              url: 'https://github.com/' + target.owner + '/' + target.repo + '/commit/' + commit.sha
            };
            saveCfg();
            toast('已提交 ' + ok.length + ' 个文件' + (failed ? '，' + failed + ' 个失败' : ''), failed ? 'err' : 'ok');
            render();
          });
      })
      .catch(function (err) {
        console.error(err);
        toast(err.message || String(err), 'err');
      })
      .then(function () {
        running = false;
        render();
      });
  }

  /* ---------------- 预览 ---------------- */
  var pvId = null;

  function preview(id) {
    var e = entries.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    pvId = id;
    var list = visible();
    var idx = list.findIndex(function (x) { return x.id === id; });
    $('#pvName').textContent = joinPath(cfg.prefix, e.rel);
    $('#pvCount').textContent = idx > -1 ? (idx + 1) + ' / ' + list.length : '';
    var body = $('#pvBody');

    if (isImage(e)) {
      body.innerHTML = '<div class="pv-tip">点一下图片可放大到原始尺寸，再点还原</div>' +
        '<div class="pv-zoom"><img src="' + thumbFor(e) + '" alt="" /></div>';
      var zoom = body.querySelector('.pv-zoom');
      zoom.addEventListener('click', function (ev) {
        if (ev.target && ev.target.tagName === 'IMG') zoom.classList.toggle('zoom');
      });
    } else if ((e.file.type || '').indexOf('video/') === 0) {
      body.innerHTML = '<video class="pv-video" controls src="' + URL.createObjectURL(e.file) + '"></video>';
    } else if ((e.file.type || '').indexOf('audio/') === 0) {
      body.innerHTML = '<div class="pv-audio"><audio controls src="' + URL.createObjectURL(e.file) + '"></audio></div>';
    } else if (e.file.type === 'application/pdf') {
      body.innerHTML = '<iframe class="pv-frame" src="' + URL.createObjectURL(e.file) + '"></iframe>';
    } else if (/^(MD|MARKDOWN)$/.test(extOf(e.rel)) && e.size < 1024 * 1024) {
      body.innerHTML = '<pre class="pv-text">读取中…</pre>';
      var rm = new FileReader();
      rm.onload = function () { body.innerHTML = '<div class="pv-md">' + renderMd(String(rm.result)) + '</div>'; };
      rm.onerror = function () { body.innerHTML = '<div class="pv-none">读取失败</div>'; };
      rm.readAsText(e.file);
    } else if (/^(CSV|TSV)$/.test(extOf(e.rel)) && e.size < 3 * 1024 * 1024) {
      body.innerHTML = '<pre class="pv-text">读取中…</pre>';
      var rc = new FileReader();
      rc.onload = function () { body.innerHTML = renderTable(String(rc.result), extOf(e.rel) === 'TSV'); };
      rc.onerror = function () { body.innerHTML = '<div class="pv-none">读取失败</div>'; };
      rc.readAsText(e.file);
    } else if (isText(e) && e.size < 512 * 1024) {
      body.innerHTML = '<pre class="pv-text">读取中…</pre>';
      var r = new FileReader();
      r.onload = function () { body.innerHTML = '<pre class="pv-text">' + esc(r.result) + '</pre>'; };
      r.onerror = function () { body.innerHTML = '<div class="pv-none">读取失败</div>'; };
      r.readAsText(e.file);
    } else {
      body.innerHTML = '<div class="pv-none">这个类型没法在浏览器里预览<br>' + fmtSize(e.size) + ' · ' + esc(e.file.type || '未知类型') +
        '<br>可以先下载到本地打开。' +
        '<div class="pv-act"><button class="ghost" type="button" id="pvNoneDl">下载到本地</button></div></div>';
      var nd = $('#pvNoneDl');
      if (nd) nd.addEventListener('click', function () { downloadEntry(id); });
    }
    openModal('#previewModal');
  }

  /* 简易 Markdown 渲染：够看标题、列表、代码、引用、链接和表格 */
  function renderMd(src) {
    var lines = String(src).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var i = 0;
    var inline = function (t) {
      var s = esc(t);
      s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
      return s;
    };
    while (i < lines.length) {
      var line = lines[i];
      if (/^```/.test(line)) {
        i++;
        var buf = [];
        while (i < lines.length && !/^```/.test(lines[i])) { buf.push(esc(lines[i])); i++; }
        i++;
        out.push('<pre><code>' + buf.join('\n') + '</code></pre>');
        continue;
      }
      var hm = /^(#{1,4})\s+(.*)$/.exec(line);
      if (hm) { out.push('<h' + hm[1].length + '>' + inline(hm[2]) + '</h' + hm[1].length + '>'); i++; continue; }
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (/^>\s?/.test(line)) {
        var q = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { q.push(inline(lines[i].replace(/^>\s?/, ''))); i++; }
        out.push('<blockquote>' + q.join('<br>') + '</blockquote>');
        continue;
      }
      if (/^\s*(\d+\.|[-*+])\s+/.test(line)) {
        var ordered = /^\s*\d+\./.test(line);
        var items = [];
        while (i < lines.length && /^\s*(\d+\.|[-*+])\s+/.test(lines[i])) {
          items.push('<li>' + inline(lines[i].replace(/^\s*(\d+\.|[-*+])\s+/, '')) + '</li>');
          i++;
        }
        out.push('<' + (ordered ? 'ol' : 'ul') + '>' + items.join('') + '</' + (ordered ? 'ol' : 'ul') + '>');
        continue;
      }
      if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
        var cells = function (row) {
          return row.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|');
        };
        var head = cells(line);
        i += 2;
        var body = [];
        while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) {
          body.push('<tr>' + cells(lines[i]).map(function (c) { return '<td>' + inline(c.trim()) + '</td>'; }).join('') + '</tr>');
          i++;
        }
        out.push('<table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c.trim()) + '</th>'; }).join('') + '</tr></thead><tbody>' + body.join('') + '</tbody></table>');
        continue;
      }
      if (!line.trim()) { i++; continue; }
      var para = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\s*(\d+\.|[-*+])\s)/.test(lines[i])) {
        para.push(inline(lines[i]));
        i++;
      }
      out.push('<p>' + para.join('<br>') + '</p>');
    }
    return out.join('');
  }

  /* 简易 CSV/TSV 表格预览 */
  function renderTable(src, tsv) {
    var sep = tsv ? '\t' : ',';
    var rows = [];
    var cell = '';
    var row = [];
    var inQ = false;
    var text = String(src).replace(/\r\n?/g, '\n');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else { inQ = false; }
        } else { cell += ch; }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === sep) {
        row.push(cell); cell = '';
      } else if (ch === '\n') {
        row.push(cell); rows.push(row); row = []; cell = '';
      } else { cell += ch; }
      if (rows.length > 400) break;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    if (!rows.length) return '<div class="pv-none">这个表格是空的</div>';
    var head = rows[0];
    var body = rows.slice(1);
    return '<div class="pv-csv"><table><thead><tr>' +
      head.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      body.map(function (r) {
        return '<tr>' + head.map(function (_, ci) { return '<td>' + esc(r[ci] == null ? '' : r[ci]) + '</td>'; }).join('') + '</tr>';
      }).join('') +
      '</tbody></table></div>';
  }

  function pvStep(delta) {
    var list = visible();
    if (!list.length) return;
    var idx = list.findIndex(function (x) { return x.id === pvId; });
    if (idx < 0) idx = 0;
    idx = (idx + delta + list.length) % list.length;
    preview(list[idx].id);
  }

  /* ---------------- 设置 ---------------- */
  function openSettings() {
    $('#setRepo').value = cfg.repo;
    $('#setBranch').value = cfg.branch;
    $('#setPrefix').value = cfg.prefix;
    $('#setToken').value = cfg.token;
    $('#setRemember').checked = cfg.remember;
    $('#setMsg').textContent = '';
    $('#setMsg').className = 'set-msg';
    openModal('#settingsModal');
    setTimeout(function () { $('#setToken').focus(); }, 60);
  }

  function readSettings() {
    cfg.repo = String($('#setRepo').value || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    cfg.branch = String($('#setBranch').value || '').trim() || 'main';
    cfg.prefix = normalizePrefix($('#setPrefix').value);
    cfg.token = String($('#setToken').value || '').trim();
    cfg.remember = $('#setRemember').checked;
  }

  function setMsg(text, kind) {
    var el = $('#setMsg');
    el.textContent = text;
    el.className = 'set-msg' + (kind ? ' ' + kind : '');
  }

  function verify() {
    readSettings();
    if (!cfg.token) { setMsg('请先填写 Token', 'error'); return; }
    setMsg('验证中…');
    var target = parseRepo(cfg.repo);
    gh('/user').then(function (me) {
      if (!target) { setMsg('已连接 ' + me.login + '，但还没填仓库', 'ok'); return null; }
      return gh('/repos/' + target.owner + '/' + target.repo).then(function (repo) {
        var canPush = repo.permissions ? repo.permissions.push : undefined;
        if (canPush === false) setMsg('已连接 ' + me.login + '，但该仓库没有写权限', 'error');
        else { setMsg('已连接 ' + me.login + ' · ' + target.owner + '/' + target.repo + ' 可写', 'ok'); saveCfg(); }
        return null;
      });
    }).catch(function (err) { setMsg(err.message, 'error'); });
  }

  /* ---------------- 主题 ---------------- */
  function applyTheme(name) {
    cfg.theme = name || 'blue';
    document.documentElement.setAttribute('data-theme', cfg.theme);
    $$('#themeDots .dot').forEach(function (d) { d.classList.toggle('on', d.dataset.theme === cfg.theme); });
    saveCfg();
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    /* 导航 */
    $('#nav').addEventListener('click', function (ev) {
      var item = ev.target.closest('.nav-item');
      if (!item) return;
      state.cat = item.dataset.cat;
      renderNav(); renderList();
    });

    /* 主题色 */
    $('#themeDots').innerHTML = THEMES.map(function (t) {
      return '<button class="dot" data-theme="' + t[0] + '" style="--c:' + t[1] + '" title="' + t[0] + '"></button>';
    }).join('');
    $('#themeDots').addEventListener('click', function (ev) {
      var d = ev.target.closest('.dot');
      if (d) applyTheme(d.dataset.theme);
    });

    /* 搜索 */
    var si = $('#searchInput');
    si.addEventListener('input', function () {
      state.q = si.value;
      $('#searchBox').classList.toggle('has', !!si.value);
      renderList();
    });
    $('#searchClear').addEventListener('click', function () {
      si.value = ''; state.q = '';
      $('#searchBox').classList.remove('has');
      renderList(); si.focus();
    });

    /* 排序 / 视图 */
    $('#sortSelect').addEventListener('change', function () {
      state.sort = this.value; cfg.sort = this.value; saveCfg(); renderList();
    });
    $('#viewBtn').addEventListener('click', function () {
      cfg.view = cfg.view === 'list' ? 'grid' : 'list';
      saveCfg(); renderList();
      this.title = cfg.view === 'list' ? '切换为卡片视图' : '切换为列表视图';
    });

    /* 多选 */
    $('#selectBtn').addEventListener('click', function () {
      state.selectMode = !state.selectMode;
      state.sel = {};
      render();
    });
    $('#selAll').addEventListener('click', function () {
      var list = visible();
      var allSel = list.every(function (e) { return state.sel[e.id]; });
      state.sel = {};
      if (!allSel) list.forEach(function (e) { state.sel[e.id] = true; });
      renderList(); renderSel();
    });
    $('#selRemove').addEventListener('click', function () {
      var ids = Object.keys(state.sel).filter(function (k) { return state.sel[k]; });
      if (!ids.length) { toast('还没有选中文件'); return; }
      removeEntries(ids);
      state.sel = {};
      render();
      toast('已移除 ' + ids.length + ' 项');
    });
    $('#selDone').addEventListener('click', function () {
      state.selectMode = false; state.sel = {}; render();
    });

    /* 列表交互 */
    $('#grid').addEventListener('click', function (ev) {
      var card = ev.target.closest('.card');
      if (!card) return;
      var id = Number(card.dataset.id);
      var actBtn = ev.target.closest('[data-act]');
      if (actBtn) {
        var act = actBtn.dataset.act;
        if (act === 'preview') preview(id);
        if (act === 'dl') downloadEntry(id);
        if (act === 'rm') { removeEntries([id]); render(); }
        return;
      }
      if (state.selectMode) {
        state.sel[id] = !state.sel[id];
        card.classList.toggle('sel', !!state.sel[id]);
        renderSel();
      } else {
        preview(id);
      }
    });

    /* 提交 / 设置 */
    $('#submitBtn').addEventListener('click', submit);
    $('#settingsBtn').addEventListener('click', openSettings);
    $('#bannerGo').addEventListener('click', openSettings);
    $('#bannerX').addEventListener('click', function () {
      state.bannerOff = true; $('#banner').classList.remove('show');
    });
    $('#emptyUpload').addEventListener('click', function () { $('#dirInput').click(); });
    $('#emptyFolder').addEventListener('click', function () { $('#fileInput').click(); });

    /* 上传来源 */
    $('#fileInput').addEventListener('change', function () {
      var arr = [], i;
      for (i = 0; i < this.files.length; i++) arr.push({ file: this.files[i], rel: this.files[i].name });
      addItems(arr);
      this.value = '';
    });
    $('#dirInput').addEventListener('change', function () {
      var arr = [], i;
      for (i = 0; i < this.files.length; i++) {
        var f = this.files[i];
        arr.push({ file: f, rel: f.webkitRelativePath || f.name });
      }
      addItems(arr);
      this.value = '';
    });

    /* 上传下拉 */
    var upWrap = $('#upWrap');
    $('#upCaret').addEventListener('click', function (ev) {
      ev.stopPropagation();
      upWrap.classList.toggle('open');
    });
    document.addEventListener('click', function () { upWrap.classList.remove('open'); });
    $('#upMenu').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-up]');
      if (!b) return;
      upWrap.classList.remove('open');
      var kind = b.dataset.up;
      if (kind === 'file') $('#fileInput').click();
      if (kind === 'dir') $('#dirInput').click();
      if (kind === 'clear') {
        if (!entries.length) { toast('列表已经是空的'); return; }
        confirmDialog('清空列表', '将从待提交列表移除 ' + entries.length + ' 个文件，仓库里已提交的文件不受影响。', '清空', function () {
          clearEntries(); render(); toast('列表已清空');
        });
      }
    });

    /* 拖拽 */
    var dragDepth = 0;
    var mask = $('#dropMask');
    window.addEventListener('dragenter', function (ev) {
      if (!ev.dataTransfer) return;
      var types = ev.dataTransfer.types || [];
      if (types.indexOf('Files') === -1) return;
      dragDepth++;
      mask.classList.add('show');
    });
    window.addEventListener('dragover', function (ev) { ev.preventDefault(); });
    window.addEventListener('dragleave', function () {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) mask.classList.remove('show');
    });
    window.addEventListener('drop', function (ev) {
      ev.preventDefault();
      dragDepth = 0;
      mask.classList.remove('show');
      handleDrop(ev);
    });

    /* 队列 */
    $('#qHide').addEventListener('click', function () { $('#queue').classList.remove('show'); });
    $('#qClear').addEventListener('click', function () {
      var ids = entries.filter(function (e) { return e.status === 'done'; }).map(function (e) { return e.id; });
      if (!ids.length) { toast('没有已完成的条目'); return; }
      removeEntries(ids);
      render();
      toast('已移除 ' + ids.length + ' 个已完成条目');
    });

    /* 设置弹层 */
    $('#setSave').addEventListener('click', function () {
      readSettings();
      saveCfg();
      state.bannerOff = false;
      render();
      setMsg('已保存', 'ok');
      toast('设置已保存', 'ok');
    });
    $('#setVerify').addEventListener('click', verify);
    $('#setRemember').addEventListener('change', function () {
      readSettings(); saveCfg();
    });
    ['#setRepo', '#setBranch', '#setPrefix', '#setToken'].forEach(function (sel) {
      $(sel).addEventListener('change', function () { readSettings(); saveCfg(); render(); });
    });

    /* 弹层通用关闭 */
    $$('.modal').forEach(function (m) {
      m.addEventListener('click', function (ev) {
        if (ev.target === m) m.classList.remove('show');
      });
      $$('[data-close]', m).forEach(function (b) {
        b.addEventListener('click', function () { m.classList.remove('show'); });
      });
    });
    $('#dlgOk').addEventListener('click', function () {
      closeModal('#dialogModal');
      if (dlgCallback) { var cb = dlgCallback; dlgCallback = null; cb(); }
    });

    /* 预览操作 */
    $('#pvPrev').addEventListener('click', function () { pvStep(-1); });
    $('#pvNext').addEventListener('click', function () { pvStep(1); });
    $('#pvDl').addEventListener('click', function () { if (pvId) downloadEntry(pvId); });
    $('#pvRm').addEventListener('click', function () {
      if (!pvId) return;
      removeEntries([pvId]);
      closeModal('#previewModal');
      render();
    });

    /* 面包屑 */
    $('#crumbs').addEventListener('click', function (ev) {
      var c = ev.target.closest('.crumb');
      if (!c) return;
      if (c.dataset.crumb === 'repo') { openSettings(); return; }
      if (c.dataset.crumb) {
        cfg.prefix = c.dataset.crumb;
        saveCfg(); render();
      }
    });

    /* 键盘 */
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if ($('#previewModal').classList.contains('show')) { closeModal('#previewModal'); return; }
        if (anyModalOpen()) { closeAllModals(); return; }
        if (state.selectMode) { state.selectMode = false; state.sel = {}; render(); }
      }
      if (ev.key === 'ArrowLeft' && $('#previewModal').classList.contains('show')) { pvStep(-1); }
      if (ev.key === 'ArrowRight' && $('#previewModal').classList.contains('show')) { pvStep(1); }
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'a' && state.selectMode) {
        ev.preventDefault();
        visible().forEach(function (e) { state.sel[e.id] = true; });
        renderList(); renderSel();
      }
    });

    window.addEventListener('beforeunload', function (ev) {
      if (running) { ev.preventDefault(); ev.returnValue = ''; }
    });
  }

  /* ---------------- 条目操作 ---------------- */
  function revokeThumb(id) {
    if (thumbs[id]) { try { URL.revokeObjectURL(thumbs[id]); } catch (e) {} delete thumbs[id]; }
  }

  function removeEntries(ids) {
    var set = {};
    ids.forEach(function (id) { set[String(id)] = 1; });
    entries = entries.filter(function (e) {
      if (set[String(e.id)]) { revokeThumb(e.id); return false; }
      return true;
    });
  }

  function clearEntries() {
    entries.forEach(function (e) { revokeThumb(e.id); });
    entries = [];
  }

  function downloadEntry(id) {
    var e = entries.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    var url = URL.createObjectURL(e.file);
    var a = document.createElement('a');
    a.href = url;
    a.download = e.rel.split('/').pop();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  /* ---------------- 启动 ---------------- */
  loadCfg();
  applyTheme(cfg.theme);
  $('#sortSelect').value = cfg.sort;
  $('#viewBtn').title = cfg.view === 'list' ? '切换为卡片视图' : '切换为列表视图';
  bind();
  render();
  if (!cfg.token || !parseRepo(cfg.repo)) {
    setTimeout(function () { openSettings(); }, 500);
  }
})();