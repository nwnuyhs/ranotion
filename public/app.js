/* ranotion — front end. Plain JavaScript, no build step.
   Data lives in the Rattle server (/api/ws/<ws>/<key>) and is mirrored in localStorage. */
(function () {
  'use strict';

  // ---------- helpers ----------
  const $ = (s, r) => (r || document).querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const uid = (n) => { const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; let s = ''; const r = crypto.getRandomValues(new Uint8Array(n || 12)); for (const x of r) s += a[x % 36]; return s; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  const validName = (s) => /^[A-Za-z0-9_-]{1,64}$/.test(s || '');
  function fmtTime(t) {
    if (!t) return '';
    const d = new Date(t), diff = (now() - t) / 1000;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 1800); }

  // Keep only simple inline formatting.
  const ALLOWED = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, STRIKE: 1, DEL: 1, CODE: 1, A: 1, BR: 1 };
  function sanitize(html) {
    const t = document.createElement('template');
    t.innerHTML = html || '';
    (function walk(node) {
      for (const c of Array.from(node.childNodes)) {
        if (c.nodeType === 1) {
          walk(c);
          if (!ALLOWED[c.tagName]) { c.replaceWith(...Array.from(c.childNodes)); continue; }
          const href = c.getAttribute('href');
          for (const a of Array.from(c.attributes)) c.removeAttribute(a.name);
          if (c.tagName === 'A' && href && /^(https?:|mailto:|#)/i.test(href)) { c.setAttribute('href', href); c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener'); }
        } else if (c.nodeType !== 3) c.remove();
      }
    })(t.content);
    return t.innerHTML;
  }
  const textOf = (html) => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent || ''; };

  // ---------- storage ----------
  function pickWs() {
    const q = new URLSearchParams(location.search).get('ws');
    if (validName(q)) { localStorage.setItem('rn:ws', q); history.replaceState(null, '', location.pathname + location.hash); return q; }
    let ws = localStorage.getItem('rn:ws');
    if (!validName(ws)) { ws = uid(16); localStorage.setItem('rn:ws', ws); }
    return ws;
  }
  const WS = pickWs();
  const LK = (k) => 'rn:' + WS + ':' + k;
  const api = (k) => '/api/ws/' + WS + (k ? '/' + k : '');
  let online = true;

  async function load(key) {
    try {
      const r = await fetch(api(key));
      online = true;
      if (r.status === 404) { const l = localStorage.getItem(LK(key)); return l ? JSON.parse(l) : null; }
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      localStorage.setItem(LK(key), JSON.stringify(data));
      return data;
    } catch (e) {
      online = false;
      const l = localStorage.getItem(LK(key));
      return l ? JSON.parse(l) : null;
    }
  }

  const pending = new Map();
  let flushTimer = null;
  function save(key, data) {
    const body = JSON.stringify(data);
    try { localStorage.setItem(LK(key), body); } catch (e) { /* quota */ }
    pending.set(key, body);
    setSave('保存中…');
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 500);
  }
  async function flush(keepalive) {
    clearTimeout(flushTimer);
    const items = Array.from(pending.entries());
    pending.clear();
    let ok = true;
    await Promise.all(items.map(async ([key, body]) => {
      try {
        const r = await fetch(api(key), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: !!keepalive });
        if (!r.ok) throw new Error(r.status);
      } catch (e) { ok = false; if (!pending.has(key)) pending.set(key, body); }
    }));
    online = ok;
    if (!ok) { setSave('离线 · 已存本地'); flushTimer = setTimeout(flush, 5000); }
    else if (!pending.size) setSave('已保存');
  }
  async function remove(key) {
    localStorage.removeItem(LK(key));
    pending.delete(key);
    try { await fetch(api(key), { method: 'DELETE' }); } catch (e) { /* ignore */ }
  }
  function setSave(t) { $('#saveState').textContent = t; }
  window.addEventListener('beforeunload', () => { if (pending.size) flush(true); });

  // ---------- state ----------
  let index = null;        // { name, root: [], pages: { id: meta } }
  let cur = null;          // current page id
  let doc = null;          // current page document { blocks: [] }
  const docCache = {};     // id -> doc, for search
  const expanded = new Set(JSON.parse(localStorage.getItem(LK('expanded')) || '[]'));
  const saveExpanded = () => localStorage.setItem(LK('expanded'), JSON.stringify(Array.from(expanded)));
  const saveIndex = () => save('index', index);
  const saveDoc = () => { if (!doc || !cur) return; const m = index.pages[cur]; if (m) { m.updated = now(); } docCache[cur] = doc; save('p_' + cur, doc); saveIndex(); };

  const meta = (id) => index.pages[id];
  const pageTitle = (id) => { const m = meta(id); return m ? (m.title || '无标题') : '已删除的页面'; };
  const pageIcon = (id) => { const m = meta(id); return (m && m.icon) || '📄'; };
  const childrenOf = (id) => (id ? (meta(id) ? meta(id).children : []) : index.root).filter((c) => meta(c) && !meta(c).trashed);
  function isTrashed(id) { let m = meta(id); while (m) { if (m.trashed) return true; m = meta(m.parent); } return false; }

  function newBlock(type, html, extra) { return Object.assign({ id: uid(10), type: type || 'text', html: html || '' }, extra || {}); }

  function createPage(parent, opts) {
    opts = opts || {};
    const id = uid(12);
    index.pages[id] = { id, title: opts.title || '', icon: opts.icon || '', parent: parent || null, children: [], trashed: false, fav: false, created: now(), updated: now(), cover: '', wide: false };
    if (parent && meta(parent)) { meta(parent).children.push(id); expanded.add(parent); saveExpanded(); }
    else index.root.push(id);
    const d = { blocks: opts.blocks || [newBlock('text')] };
    docCache[id] = d;
    save('p_' + id, d);
    saveIndex();
    return id;
  }

  // Adds a link block for a new child page into its parent's document.
  async function linkChild(parent, child) {
    if (parent === cur && doc) {
      doc.blocks.push(newBlock('page', '', { page: child }));
      saveDoc();
      return;
    }
    const d = docCache[parent] || (await load('p_' + parent)) || { blocks: [] };
    d.blocks.push(newBlock('page', '', { page: child }));
    docCache[parent] = d;
    save('p_' + parent, d);
  }

  async function addPage(parent) {
    const id = createPage(parent);
    if (parent) await linkChild(parent, id);
    renderTree();
    go(id, true);
  }

  // ---------- seed ----------
  function seed() {
    index = { name: '我的工作区', root: [], pages: {} };
    const B = newBlock;
    const welcome = createPage(null, {
      title: '欢迎使用 ranotion', icon: '👋', blocks: [
        B('callout', 'ranotion 是用 <b>Anthropic Rattle</b> 语言编写后端的开源 Notion。你的内容自动保存在服务器，并同步缓存到本地。', { icon: '💡' }),
        B('h2', '快速上手'),
        B('todo', '输入 <code>/</code> 打开命令菜单，插入标题、待办、引用、代码块……', { checked: true }),
        B('todo', '用 Markdown 快捷键：<code>#</code> 空格变标题，<code>-</code> 空格变列表，<code>[]</code> 空格变待办'),
        B('todo', '选中文字，用浮动工具栏加 <b>粗体</b>、<i>斜体</i>、<code>代码</code>、链接'),
        B('todo', '拖动块左侧的 ⋮⋮ 调整顺序，点击它可以转换块类型'),
        B('todo', '在左侧页面树里点 ＋ 新建子页面，拖动页面可以调整层级'),
        B('todo', '按 <code>Ctrl K</code> 搜索所有页面'),
        B('h2', '块类型示例'),
        B('toggle', '这是一个折叠块，点击左侧三角展开', { body: '折叠里的内容。' }),
        B('quote', '简单是可靠的先决条件。—— Edsger W. Dijkstra'),
        B('bullet', '无序列表'),
        B('number', '有序列表第一项'),
        B('number', '有序列表第二项'),
        B('code', 'fn main() {\n    println!("Hello from Rattle!");\n}', { lang: 'rattle' }),
        B('divider'),
        B('text', '同一个工作区想在别的设备打开？点击左下角「同步链接」。'),
      ],
    });
    const notes = createPage(welcome, { title: '读书笔记', icon: '📚', blocks: [B('h1', '本月书单'), B('todo', '《人月神话》'), B('todo', '《设计模式》'), B('text', '')] });
    docCache[welcome].blocks.push(B('page', '', { page: notes }));
    save('p_' + welcome, docCache[welcome]);
    createPage(null, { title: '待办清单', icon: '✅', blocks: [B('todo', '完成 ranotion 的第一个页面'), B('todo', '邀请朋友试用'), B('text', '')] });
    saveIndex();
    return welcome;
  }

  // ---------- sidebar ----------
  function renderTree() {
    $('#wsName').textContent = index.name || '我的工作区';
    const tree = $('#tree');
    tree.innerHTML = '';
    const draw = (ids, depth, into) => {
      for (const id of ids) {
        const m = meta(id);
        if (!m || m.trashed) continue;
        const kids = childrenOf(id);
        const row = el('div', 'tree-row' + (id === cur ? ' active' : ''));
        row.style.paddingLeft = (4 + depth * 14) + 'px';
        row.dataset.id = id;
        row.draggable = true;
        const open = expanded.has(id);
        row.innerHTML = '<span class="tree-toggle' + (open ? ' open' : '') + '">▶</span><span class="tree-icon">' + esc(pageIcon(id)) + '</span><span class="tree-title">' + esc(m.title || '无标题') + '</span><span class="tree-actions"><button data-a="menu" title="更多">⋯</button><button data-a="add" title="添加子页面">＋</button></span>';
        row.addEventListener('click', (e) => {
          const a = e.target.closest('[data-a]');
          if (e.target.closest('.tree-toggle')) { open ? expanded.delete(id) : expanded.add(id); saveExpanded(); renderTree(); return; }
          if (a && a.dataset.a === 'add') { addPage(id); return; }
          if (a && a.dataset.a === 'menu') { pageMenu(id, a); return; }
          go(id);
        });
        treeDnD(row, id);
        into.appendChild(row);
        if (open) {
          if (kids.length) draw(kids, depth + 1, into);
          else { const e = el('div', 'tree-empty', '没有子页面'); e.style.paddingLeft = (30 + depth * 14) + 'px'; into.appendChild(e); }
        }
      }
    };
    draw(index.root, 0, tree);
    if (!childrenOf(null).length) tree.appendChild(el('div', 'tree-empty', '还没有页面'));

    const favs = Object.values(index.pages).filter((m) => m.fav && !isTrashed(m.id));
    $('#favSection').classList.toggle('hidden', !favs.length);
    const ft = $('#favTree');
    ft.innerHTML = '';
    for (const m of favs) {
      const row = el('div', 'tree-row' + (m.id === cur ? ' active' : ''));
      row.style.paddingLeft = '24px';
      row.innerHTML = '<span class="tree-icon">' + esc(pageIcon(m.id)) + '</span><span class="tree-title">' + esc(m.title || '无标题') + '</span>';
      row.onclick = () => go(m.id);
      ft.appendChild(row);
    }
  }

  let treeDrag = null;
  function treeDnD(row, id) {
    row.addEventListener('dragstart', (e) => { treeDrag = id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); });
    row.addEventListener('dragend', () => { treeDrag = null; document.querySelectorAll('.drop-in').forEach((x) => x.classList.remove('drop-in')); });
    row.addEventListener('dragover', (e) => { if (!treeDrag || treeDrag === id) return; e.preventDefault(); row.classList.add('drop-in'); });
    row.addEventListener('dragleave', () => row.classList.remove('drop-in'));
    row.addEventListener('drop', (e) => { e.preventDefault(); row.classList.remove('drop-in'); if (treeDrag) movePage(treeDrag, id); });
  }
  function movePage(id, parent) {
    if (id === parent) return;
    for (let p = parent; p; p = meta(p) && meta(p).parent) if (p === id) { toast('不能移动到自己的子页面里'); return; }
    const m = meta(id);
    const from = m.parent ? meta(m.parent).children : index.root;
    const i = from.indexOf(id);
    if (i >= 0) from.splice(i, 1);
    m.parent = parent || null;
    if (parent) { meta(parent).children.push(id); expanded.add(parent); saveExpanded(); } else index.root.push(id);
    saveIndex();
    renderTree();
    renderCrumbs();
    toast('已移动到「' + (parent ? pageTitle(parent) : '顶层') + '」');
  }

  // ---------- routing ----------
  async function go(id, focusTitle) {
    if (!meta(id)) return;
    if (doc && cur && pending.size) flush();
    cur = id;
    for (let p = meta(id).parent; p && meta(p); p = meta(p).parent) expanded.add(p);
    saveExpanded();
    if (location.hash !== '#/' + id) history.pushState(null, '', '#/' + id);
    localStorage.setItem(LK('last'), id);
    doc = docCache[id] || (await load('p_' + id)) || { blocks: [newBlock('text')] };
    if (!doc.blocks || !doc.blocks.length) doc.blocks = [newBlock('text')];
    docCache[id] = doc;
    if (window.innerWidth < 760) $('#app').classList.add('collapsed');
    renderTree();
    renderPage();
    $('#page').scrollTop = 0;
    if (focusTitle) { const t = $('.page-title'); t && t.focus(); }
  }
  window.addEventListener('popstate', () => { const id = location.hash.slice(2); if (meta(id)) go(id); });

  function renderCrumbs() {
    const c = $('#crumbs');
    c.innerHTML = '';
    if (!cur) return;
    const chain = [];
    for (let p = cur; p && meta(p); p = meta(p).parent) chain.unshift(p);
    chain.forEach((id, i) => {
      if (i) c.appendChild(el('span', 'crumb-sep', '/'));
      const b = el('span', 'crumb', esc(pageIcon(id)) + ' ' + esc(pageTitle(id)));
      b.onclick = () => go(id);
      c.appendChild(b);
    });
    $('#favBtn').textContent = meta(cur).fav ? '★' : '☆';
    $('#favBtn').classList.toggle('on', !!meta(cur).fav);
  }

  // ---------- page ----------
  const COVERS = [
    'linear-gradient(120deg,#f6d365,#fda085)', 'linear-gradient(120deg,#a1c4fd,#c2e9fb)', 'linear-gradient(120deg,#d4fc79,#96e6a1)',
    'linear-gradient(120deg,#fbc2eb,#a6c1ee)', 'linear-gradient(120deg,#84fab0,#8fd3f4)', 'linear-gradient(120deg,#e0c3fc,#8ec5fc)',
    'linear-gradient(120deg,#30cfd0,#330867)', 'linear-gradient(120deg,#434343,#000000)', 'linear-gradient(120deg,#ff9a9e,#fecfef)',
  ];

  function renderPage() {
    const m = meta(cur);
    const page = $('#page');
    page.innerHTML = '';
    if (isTrashed(cur)) {
      const b = el('div', 'empty-state', '这个页面在回收站里。<br>');
      const r = el('button', 'btn primary', '恢复页面');
      r.onclick = () => { restorePage(cur); renderPage(); };
      b.appendChild(r);
      page.appendChild(b);
      renderCrumbs();
      return;
    }
    if (m.cover) { const c = el('div', 'page-cover'); c.style.background = m.cover; c.title = '点击更换封面'; c.onclick = () => { m.cover = COVERS[(COVERS.indexOf(m.cover) + 1) % COVERS.length]; saveIndex(); renderPage(); }; page.appendChild(c); }
    const inner = el('div', 'page-inner' + (m.wide ? ' wide' : ''));
    const head = el('div', 'page-head' + (m.cover ? ' has-cover' : ''));
    if (m.icon) { const ic = el('div', 'page-icon', esc(m.icon)); ic.onclick = (e) => emojiPicker(e.currentTarget, (v) => { m.icon = v; saveIndex(); renderTree(); renderPage(); }); head.appendChild(ic); }
    const tools = el('div', 'page-tools');
    if (!m.icon) { const b = el('button', '', '☺ 添加图标'); b.onclick = (e) => emojiPicker(e.currentTarget, (v) => { m.icon = v; saveIndex(); renderTree(); renderPage(); }); tools.appendChild(b); }
    if (!m.cover) { const b = el('button', '', '▨ 添加封面'); b.onclick = () => { m.cover = COVERS[Math.floor(Math.random() * COVERS.length)]; saveIndex(); renderPage(); }; tools.appendChild(b); }
    else { const b = el('button', '', '✕ 移除封面'); b.onclick = () => { m.cover = ''; saveIndex(); renderPage(); }; tools.appendChild(b); }
    head.appendChild(tools);
    const title = el('div', 'page-title');
    title.contentEditable = 'true';
    title.spellcheck = false;
    title.textContent = m.title || '';
    title.addEventListener('input', () => { m.title = title.textContent.replace(/\n/g, ' '); m.updated = now(); saveIndex(); renderTreeSoon(); renderCrumbs(); document.title = (m.title || '无标题') + ' — ranotion'; });
    title.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        const f0 = doc.blocks[0];
        if (e.key === 'Enter' && !(f0 && f0.type === 'text' && !textOf(f0.html))) { const b = newBlock('text'); doc.blocks.unshift(b); saveDoc(); renderBlocks(); focusBlock(b.id, 0); }
        else if (e.key === 'Enter') focusBlock(f0.id, 0);
        else { const f = doc.blocks.find(editable); f && focusBlock(f.id, 0); }
      }
    });
    title.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\n/g, ' ')); });
    head.appendChild(title);
    head.appendChild(el('div', 'page-meta', '编辑于 ' + fmtTime(m.updated)));
    inner.appendChild(head);
    const blocks = el('div', 'blocks');
    blocks.id = 'blocks';
    inner.appendChild(blocks);
    const tail = el('div');
    tail.style.minHeight = '120px';
    tail.style.cursor = 'text';
    tail.onclick = () => {
      const last = doc.blocks[doc.blocks.length - 1];
      if (last && last.type === 'text' && !textOf(last.html)) focusBlock(last.id, 'end');
      else { const b = newBlock('text'); doc.blocks.push(b); saveDoc(); renderBlocks(); focusBlock(b.id, 0); }
    };
    inner.appendChild(tail);
    page.appendChild(inner);
    document.title = (m.title || '无标题') + ' — ranotion';
    renderBlocks();
    renderCrumbs();
  }
  let treeT = null;
  const renderTreeSoon = () => { clearTimeout(treeT); treeT = setTimeout(renderTree, 150); };

  // ---------- blocks ----------
  const TYPES = [
    { t: 'text', n: '文本', d: '普通段落', i: 'Aa', k: 'text p wenben' },
    { t: 'h1', n: '一级标题', d: '大号标题', i: 'H1', k: 'h1 heading biaoti' },
    { t: 'h2', n: '二级标题', d: '中号标题', i: 'H2', k: 'h2 heading biaoti' },
    { t: 'h3', n: '三级标题', d: '小号标题', i: 'H3', k: 'h3 heading biaoti' },
    { t: 'todo', n: '待办事项', d: '用复选框跟踪任务', i: '☑', k: 'todo check task daiban' },
    { t: 'bullet', n: '无序列表', d: '简单的项目符号列表', i: '•', k: 'bullet list ul liebiao' },
    { t: 'number', n: '有序列表', d: '带编号的列表', i: '1.', k: 'number ordered list ol liebiao' },
    { t: 'toggle', n: '折叠列表', d: '可以展开收起内容', i: '▸', k: 'toggle zhedie' },
    { t: 'quote', n: '引用', d: '摘录一段话', i: '❝', k: 'quote yinyong' },
    { t: 'callout', n: '标注', d: '让文字更醒目', i: '💡', k: 'callout tishi biaozhu' },
    { t: 'code', n: '代码', d: '代码片段', i: '</>', k: 'code daima' },
    { t: 'divider', n: '分割线', d: '视觉分隔', i: '—', k: 'divider hr line fenge' },
    { t: 'page', n: '子页面', d: '在此页面内新建子页面', i: '📄', k: 'page subpage yemian' },
  ];
  const typeName = (t) => (TYPES.find((x) => x.t === t) || {}).n || t;
  const editable = (b) => b.type !== 'divider' && b.type !== 'page';
  const idx = (id) => doc.blocks.findIndex((b) => b.id === id);
  const blockEl = (id) => document.querySelector('.block[data-id="' + id + '"]');
  const contentEl = (id) => { const e = blockEl(id); return e && e.querySelector('.content[data-f="html"]'); };
  const PH = { text: '输入文字，或输入 “/” 选择块类型', h1: '一级标题', h2: '二级标题', h3: '三级标题', todo: '待办事项', bullet: '列表', number: '列表', toggle: '折叠标题', quote: '引用', callout: '输入内容', code: '' };

  function renderBlocks() {
    const wrap = $('#blocks');
    if (!wrap) return;
    wrap.innerHTML = '';
    let n = 0;
    for (const b of doc.blocks) {
      n = b.type === 'number' ? n + 1 : 0;
      wrap.appendChild(drawBlock(b, n));
    }
  }

  function makeContent(b, field) {
    const c = el('div', 'content');
    c.contentEditable = 'true';
    c.dataset.f = field;
    c.spellcheck = b.type !== 'code';
    c.innerHTML = b.type === 'code' && field === 'html' ? esc(b.html || '') : sanitize(field === 'html' ? b.html : b[field]);
    c.dataset.ph = field === 'body' ? '空的折叠块，点这里输入' : (PH[b.type] || '');
    if (doc.blocks.length === 1 && b.type === 'text') c.classList.add('ph');
    c.addEventListener('input', (e) => onInput(b, c, field, e));
    c.addEventListener('keydown', (e) => onKey(e, b, c, field));
    c.addEventListener('compositionend', (e) => onInput(b, c, field, { data: e.data }));
    c.addEventListener('paste', (e) => onPaste(e, b, c, field));
    c.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a && (e.ctrlKey || e.metaKey)) window.open(a.href, '_blank'); });
    return c;
  }

  function drawBlock(b, num) {
    const row = el('div', 'block t-' + b.type + (b.checked ? ' checked' : '') + (b.open ? ' open' : ''));
    row.dataset.id = b.id;
    const h = el('div', 'handle', '<button class="add" title="在下方添加">＋</button><button class="drag" draggable="true" title="拖动 / 点击打开菜单">⋮⋮</button>');
    h.querySelector('.add').onclick = () => { const nb = newBlock('text', '/'); doc.blocks.splice(idx(b.id) + 1, 0, nb); saveDoc(); renderBlocks(); focusBlock(nb.id, 1); openSlash(nb, contentEl(nb.id), 0); };
    const drag = h.querySelector('.drag');
    drag.onclick = (e) => blockMenu(b, e.currentTarget);
    blockDnD(row, drag, b);
    row.appendChild(h);
    const body = el('div', 'b-body');
    row.appendChild(body);

    if (b.type === 'divider') { body.appendChild(el('hr')); body.onclick = () => {}; return row; }
    if (b.type === 'page') {
      const m = meta(b.page);
      const link = el('div', 'page-link', '<span class="pi">' + esc(pageIcon(b.page)) + '</span><span>' + esc(m ? (m.title || '无标题') : '页面已删除') + '</span>');
      body.appendChild(link);
      body.onclick = () => { if (m && !isTrashed(b.page)) go(b.page); else toast('页面不存在或已在回收站'); };
      return row;
    }
    if (b.type === 'todo') {
      const mk = el('div', 'marker');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !!b.checked;
      cb.onchange = () => { b.checked = cb.checked; row.classList.toggle('checked', b.checked); saveDoc(); };
      mk.appendChild(cb);
      body.appendChild(mk);
    } else if (b.type === 'bullet') body.appendChild(el('div', 'marker'));
    else if (b.type === 'number') body.appendChild(el('div', 'marker', num + '.'));
    else if (b.type === 'callout') {
      const mk = el('div', 'marker', esc(b.icon || '💡'));
      mk.onclick = (e) => emojiPicker(e.currentTarget, (v) => { b.icon = v || '💡'; saveDoc(); renderBlocks(); });
      body.appendChild(mk);
    } else if (b.type === 'toggle') {
      const mk = el('div', 'marker', '▶');
      mk.onclick = () => { b.open = !b.open; saveDoc(); renderBlocks(); if (b.open) focusField(b.id, 'body'); };
      body.appendChild(mk);
      const w = el('div', 'toggle-wrap');
      w.appendChild(makeContent(b, 'html'));
      if (b.open) { const tb = el('div', 'toggle-body'); tb.appendChild(makeContent(b, 'body')); w.appendChild(tb); }
      body.appendChild(w);
      return row;
    } else if (b.type === 'code') body.appendChild(el('div', 'code-lang', esc(b.lang || '代码')));
    body.appendChild(makeContent(b, 'html'));
    return row;
  }

  function readContent(b, c, field) {
    if (b.type === 'code' && field === 'html') b.html = c.innerText.replace(/\n$/, '');
    else b[field] = c.innerHTML === '<br>' ? '' : c.innerHTML;
  }

  // ---------- caret ----------
  function caretOffset(c) {
    const s = getSelection();
    if (!s.rangeCount) return 0;
    const r = s.getRangeAt(0);
    if (!c.contains(r.endContainer)) return 0;
    const pre = document.createRange();
    pre.selectNodeContents(c);
    pre.setEnd(r.endContainer, r.endOffset);
    return pre.toString().length;
  }
  function setCaret(c, off) {
    c.focus();
    const s = getSelection();
    const r = document.createRange();
    if (off === 'end' || off == null) { r.selectNodeContents(c); r.collapse(false); }
    else {
      const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
      let left = off, n, placed = false;
      while ((n = w.nextNode())) {
        if (left <= n.length) { r.setStart(n, left); placed = true; break; }
        left -= n.length;
      }
      if (!placed) { r.selectNodeContents(c); r.collapse(off === 0 ? true : false); }
      else r.collapse(true);
    }
    s.removeAllRanges();
    s.addRange(r);
  }
  function focusBlock(id, off) {
    const c = contentEl(id);
    if (c) setCaret(c, off);
    else { const e = blockEl(id); e && e.scrollIntoView({ block: 'nearest' }); }
  }
  function focusField(id, f) { const e = blockEl(id); const c = e && e.querySelector('.content[data-f="' + f + '"]'); c && setCaret(c, 'end'); }
  function caretLine(c) {
    // Returns [isFirstLine, isLastLine] for the caret inside c.
    const s = getSelection();
    if (!s.rangeCount) return [true, true];
    const r = s.getRangeAt(0).cloneRange();
    let rect = r.getClientRects()[0];
    const box = c.getBoundingClientRect();
    if (!rect) return [caretOffset(c) === 0, caretOffset(c) === c.textContent.length];
    const lh = parseFloat(getComputedStyle(c).lineHeight) || 24;
    return [rect.top - box.top < lh * 0.9, box.bottom - rect.bottom < lh * 0.9];
  }

  // ---------- editing ----------
  const MD = [
    [/^[#＃]\s/, 'h1'], [/^[#＃]{2}\s/, 'h2'], [/^[#＃]{3}\s/, 'h3'], [/^[-*+－]\s/, 'bullet'], [/^1[.)。．]\s/, 'number'],
    [/^(\[\s?\]|【\s?】)\s/, 'todo'], [/^(\[x\]|【x】)\s/i, 'todo', true], [/^[>》]\s/, 'quote'], [/^"\s/, 'quote'], [/^(```|···)/, 'code'], [/^(---|——-?)$/, 'divider'], [/^[!！]\s/, 'callout'],
  ];

  function onInput(b, c, field, ev) {
    if (ev && ev.isComposing) return;
    readContent(b, c, field);
    c.classList.remove('ph');
    if (field === 'html' && b.type !== 'code') {
      const t = c.textContent;
      for (const [re, type, checked] of MD) {
        const mm = t.match(re);
        if (!mm || (b.type !== 'text' && !(b.type === 'bullet' && type === 'todo'))) continue;
        if (type === 'divider') {
          b.type = 'divider'; b.html = '';
          const nb = newBlock('text');
          doc.blocks.splice(idx(b.id) + 1, 0, nb);
          saveDoc(); renderBlocks(); focusBlock(nb.id, 0);
          return;
        }
        const off = caretOffset(c);
        if (off < mm[0].length || (off !== mm[0].length && !(ev && ev.data && ev.data.length > 1))) break;
        b.type = type;
        if (checked) b.checked = true;
        b.html = stripPrefix(c, mm[0].length);
        if (type === 'code') { b.html = textOf(b.html); b.lang = ''; }
        saveDoc(); renderBlocks(); focusBlock(b.id, 0);
        return;
      }
    }
    if (slash.open && slash.block === b) updateSlash(c);
    else if (field === 'html' && b.type !== 'code' && ev && ev.data && /[\/、]$/.test(ev.data)) openSlash(b, c, caretOffset(c) - 1);
    saveDoc();
  }

  function stripPrefix(c, n) {
    const r = document.createRange();
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    let left = n, node;
    r.setStart(c, 0);
    while ((node = w.nextNode())) { if (left <= node.length) { r.setEnd(node, left); break; } left -= node.length; }
    r.deleteContents();
    return sanitize(c.innerHTML === '<br>' ? '' : c.innerHTML);
  }

  // Splits the content at the caret and returns the html after it.
  function splitAtCaret(c) {
    const s = getSelection();
    if (!s.rangeCount) return '';
    const r = s.getRangeAt(0);
    r.deleteContents();
    const after = document.createRange();
    after.setStart(r.endContainer, r.endOffset);
    after.setEnd(c, c.childNodes.length);
    const frag = after.extractContents();
    const d = document.createElement('div');
    d.appendChild(frag);
    return sanitize(d.innerHTML);
  }

  function onKey(e, b, c, field) {
    if (slash.open && slash.block === b && slashKey(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && (e.key === 'b' || e.key === 'i' || e.key === 'u')) {
      e.preventDefault();
      document.execCommand({ b: 'bold', i: 'italic', u: 'underline' }[e.key]);
      readContent(b, c, field); saveDoc();
      return;
    }
    if (mod && e.key === 'e') { e.preventDefault(); wrapCode(); return; }
    if (mod && e.key === 'd') { e.preventDefault(); duplicateBlock(b); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      if (b.type === 'code') document.execCommand('insertText', false, '  ');
      return;
    }
    if (field === 'body') {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertLineBreak'); }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      if (b.type === 'code') { e.preventDefault(); document.execCommand('insertText', false, '\n'); return; }
      e.preventDefault();
      const listy = ['todo', 'bullet', 'number', 'toggle'].includes(b.type);
      if (listy && !c.textContent.trim()) { b.type = 'text'; b.html = ''; saveDoc(); renderBlocks(); focusBlock(b.id, 0); return; }
      const after = splitAtCaret(c);
      readContent(b, c, field);
      const nb = newBlock(listy && b.type !== 'toggle' ? b.type : 'text', after);
      doc.blocks.splice(idx(b.id) + 1, 0, nb);
      saveDoc(); renderBlocks(); focusBlock(nb.id, 0);
      return;
    }
    if (e.key === 'Backspace') {
      const s = getSelection();
      if (!s.isCollapsed || caretOffset(c) !== 0) return;
      e.preventDefault();
      if (b.type !== 'text') { b.type = 'text'; saveDoc(); renderBlocks(); focusBlock(b.id, 0); return; }
      const i = idx(b.id);
      if (i === 0) { if (!c.textContent && doc.blocks.length > 1) { doc.blocks.splice(0, 1); saveDoc(); renderBlocks(); const t = $('.page-title'); t && setCaret(t, 'end'); } return; }
      const prev = doc.blocks[i - 1];
      if (!editable(prev)) { doc.blocks.splice(i - 1, 1); saveDoc(); renderBlocks(); focusBlock(b.id, 0); return; }
      const at = textOf(prev.html).length;
      if (prev.type === 'code') prev.html += c.textContent;
      else prev.html = (prev.html || '') + (b.html || '');
      doc.blocks.splice(i, 1);
      saveDoc(); renderBlocks(); focusBlock(prev.id, at);
      return;
    }
    if (e.key === 'Delete') {
      if (caretOffset(c) !== c.textContent.length || !getSelection().isCollapsed) return;
      const i = idx(b.id), next = doc.blocks[i + 1];
      if (!next) return;
      e.preventDefault();
      const at = c.textContent.length;
      if (editable(next)) {
        if (b.type === 'code') b.html = (b.html || '') + (next.type === 'code' ? next.html : textOf(next.html));
        else b.html = (b.html || '') + (next.type === 'code' ? esc(next.html) : (next.html || ''));
      }
      doc.blocks.splice(i + 1, 1);
      saveDoc(); renderBlocks(); focusBlock(b.id, at);
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const [first, last] = caretLine(c);
      const up = e.key === 'ArrowUp';
      if ((up && !first) || (!up && !last)) return;
      const i = idx(b.id);
      let j = i;
      do { j += up ? -1 : 1; } while (doc.blocks[j] && !editable(doc.blocks[j]));
      if (!doc.blocks[j]) { if (up) { e.preventDefault(); const t = $('.page-title'); t && setCaret(t, 'end'); } return; }
      e.preventDefault();
      const off = caretOffset(c);
      const target = doc.blocks[j];
      focusBlock(target.id, up ? 'end' : Math.min(off, textOf(target.html).length));
      return;
    }
  }

  function onPaste(e, b, c, field) {
    e.preventDefault();
    const txt = (e.clipboardData.getData('text/plain') || '').replace(/\r/g, '');
    if (b.type === 'code' || field === 'body' || txt.indexOf('\n') < 0) {
      document.execCommand('insertText', false, txt);
      return;
    }
    // Multi-line paste: first line goes here, the rest become blocks (with Markdown prefixes understood).
    const lines = txt.split('\n');
    const after = splitAtCaret(c);
    document.execCommand('insertText', false, lines.shift());
    readContent(b, c, field);
    let i = idx(b.id);
    let lastB = b;
    for (const line of lines) {
      let type = 'text', html = esc(line), extra = {};
      for (const [re, t, checked] of MD) { const mm = line.match(re); if (mm && t !== 'divider' && t !== 'code') { type = t; html = esc(line.slice(mm[0].length)); if (checked) extra.checked = true; break; } }
      if (/^---$/.test(line)) { type = 'divider'; html = ''; }
      lastB = newBlock(type, html, extra);
      doc.blocks.splice(++i, 0, lastB);
    }
    const at = textOf(lastB.html).length;
    if (after) lastB.html += after;
    saveDoc(); renderBlocks(); focusBlock(lastB.id, at);
  }

  function setType(b, type) {
    if (type === 'page') {
      const child = createPage(cur);
      b.type = 'page'; b.page = child; b.html = '';
      saveDoc(); renderTree(); go(child, true);
      return;
    }
    if (b.type === 'code' && type !== 'code') b.html = esc(b.html);
    if (type === 'code' && b.type !== 'code') b.html = textOf(b.html);
    b.type = type;
    if (type === 'callout' && !b.icon) b.icon = '💡';
    if (type === 'divider') {
      b.html = '';
      const i = idx(b.id);
      if (!doc.blocks[i + 1]) doc.blocks.push(newBlock('text'));
      saveDoc(); renderBlocks(); focusBlock(doc.blocks[i + 1].id, 0);
      return;
    }
    saveDoc(); renderBlocks(); focusBlock(b.id, 'end');
  }

  function duplicateBlock(b) {
    const copy = JSON.parse(JSON.stringify(b));
    copy.id = uid(10);
    if (copy.type === 'page') { copy.type = 'text'; copy.html = esc('↗ ' + pageTitle(b.page)); delete copy.page; }
    doc.blocks.splice(idx(b.id) + 1, 0, copy);
    saveDoc(); renderBlocks(); focusBlock(copy.id, 'end');
  }
  function deleteBlock(b) {
    const i = idx(b.id);
    doc.blocks.splice(i, 1);
    if (!doc.blocks.length) doc.blocks.push(newBlock('text'));
    saveDoc(); renderBlocks();
    const t = doc.blocks[Math.max(0, i - 1)];
    if (t && editable(t)) focusBlock(t.id, 'end');
  }

  // ---------- drag & drop ----------
  let dragId = null;
  function blockDnD(row, handle, b) {
    handle.addEventListener('dragstart', (e) => { dragId = b.id; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); e.dataTransfer.setDragImage(row, 0, 0); });
    handle.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.dragging,.drop-before,.drop-after').forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop-after')); });
    row.addEventListener('dragover', (e) => {
      if (!dragId || dragId === b.id) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      row.classList.toggle('drop-before', before);
      row.classList.toggle('drop-after', !before);
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'));
    row.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      const before = row.classList.contains('drop-before');
      const from = idx(dragId);
      const moved = doc.blocks.splice(from, 1)[0];
      let to = idx(b.id);
      if (!before) to += 1;
      doc.blocks.splice(to, 0, moved);
      dragId = null;
      saveDoc(); renderBlocks();
    });
  }

  // ---------- slash menu ----------
  const slash = { open: false, block: null, start: 0, items: [], sel: 0 };
  function openSlash(b, c, start) {
    if (!c || b.type === 'code') return;
    slash.open = true; slash.block = b; slash.start = start; slash.sel = 0;
    updateSlash(c);
  }
  function closeSlash() { slash.open = false; slash.block = null; $('#slash').classList.add('hidden'); }
  function updateSlash(c) {
    const t = c.textContent;
    const off = caretOffset(c);
    if ((t[slash.start] !== '/' && t[slash.start] !== '、') || off <= slash.start) { closeSlash(); return; }
    const q = t.slice(slash.start + 1, off).toLowerCase().trim();
    if (q.length > 12) { closeSlash(); return; }
    slash.items = TYPES.filter((x) => !q || x.n.toLowerCase().includes(q) || x.k.includes(q) || x.t.includes(q));
    slash.sel = Math.min(slash.sel, Math.max(0, slash.items.length - 1));
    const box = $('#slash');
    box.innerHTML = '<div class="pop-label">基础块</div>' + (slash.items.length ? slash.items.map((x, i) => '<div class="pop-item' + (i === slash.sel ? ' sel' : '') + '" data-i="' + i + '"><div class="pop-ico">' + esc(x.i) + '</div><div class="pop-txt"><b>' + x.n + '</b><span>' + x.d + '</span></div></div>').join('') : '<div class="pop-empty">没有匹配的块</div>');
    box.querySelectorAll('.pop-item').forEach((it) => { it.onmousedown = (e) => { e.preventDefault(); slash.sel = +it.dataset.i; pickSlash(); }; });
    box.classList.remove('hidden');
    const s = getSelection();
    let rect = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
    if (!rect || (!rect.top && !rect.left)) rect = c.getBoundingClientRect();
    const h = box.offsetHeight;
    let top = rect.bottom + 6;
    if (top + h > innerHeight - 10) top = Math.max(10, rect.top - h - 6);
    box.style.top = top + 'px';
    box.style.left = Math.min(rect.left, innerWidth - 310) + 'px';
    const sel = box.querySelector('.sel');
    sel && sel.scrollIntoView({ block: 'nearest' });
  }
  function slashKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = slash.items.length || 1;
      slash.sel = (slash.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      updateSlash(contentEl(slash.block.id));
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); if (slash.items.length) pickSlash(); else closeSlash(); return true; }
    if (e.key === 'Escape') { e.preventDefault(); closeSlash(); return true; }
    return false;
  }
  function pickSlash() {
    const b = slash.block, item = slash.items[slash.sel];
    const c = contentEl(b.id);
    closeSlash();
    if (!item || !c) return;
    // Remove "/query" from the text.
    const off = caretOffset(c);
    const r = document.createRange();
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    let pos = 0, n, startSet = false;
    while ((n = w.nextNode())) {
      if (!startSet && slash.start <= pos + n.length) { r.setStart(n, slash.start - pos); startSet = true; }
      if (startSet && off <= pos + n.length) { r.setEnd(n, off - pos); break; }
      pos += n.length;
    }
    if (startSet) r.deleteContents();
    readContent(b, c, 'html');
    const empty = !textOf(b.html).trim();
    if (empty || item.t === b.type) { if (empty) b.html = ''; setType(b, item.t); return; }
    // Block has other text: insert a new block below.
    const nb = newBlock('text');
    doc.blocks.splice(idx(b.id) + 1, 0, nb);
    setType(nb, item.t);
  }

  // ---------- inline toolbar ----------
  function wrapCode() {
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed) return;
    const r = s.getRangeAt(0);
    const c = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentNode;
    const inCode = c.closest('code');
    if (inCode) { inCode.replaceWith(...Array.from(inCode.childNodes)); }
    else { const code = document.createElement('code'); code.textContent = r.toString(); r.deleteContents(); r.insertNode(code); }
    syncFromSelection();
  }
  function syncFromSelection() {
    const s = getSelection();
    if (!s.rangeCount) return;
    let n = s.getRangeAt(0).commonAncestorContainer;
    if (n.nodeType !== 1) n = n.parentNode;
    const c = n.closest('.content');
    const row = c && c.closest('.block');
    if (!row) return;
    const b = doc.blocks.find((x) => x.id === row.dataset.id);
    if (b) { readContent(b, c, c.dataset.f); saveDoc(); }
  }
  document.addEventListener('selectionchange', () => {
    const tb = $('#toolbar');
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed) { tb.classList.add('hidden'); return; }
    let n = s.getRangeAt(0).commonAncestorContainer;
    if (n.nodeType !== 1) n = n.parentNode;
    const c = n.closest && n.closest('.content');
    if (!c || c.closest('.t-code')) { tb.classList.add('hidden'); return; }
    const rect = s.getRangeAt(0).getBoundingClientRect();
    tb.classList.remove('hidden');
    tb.style.top = Math.max(8, rect.top - 42) + 'px';
    tb.style.left = Math.max(8, Math.min(rect.left, innerWidth - 230)) + 'px';
  });
  $('#toolbar').addEventListener('mousedown', (e) => {
    e.preventDefault();
    const btn = e.target.closest('button');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    if (cmd === 'code') wrapCode();
    else if (cmd === 'link') {
      const sel = getSelection();
      const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      promptModal('添加链接', '输入网址', 'https://', (url) => {
        if (!range || !url) return;
        sel.removeAllRanges(); sel.addRange(range);
        if (!/^(https?:|mailto:)/i.test(url)) url = 'https://' + url;
        document.execCommand('createLink', false, url);
        syncFromSelection();
      });
    } else { document.execCommand(cmd); syncFromSelection(); }
  });

  // ---------- popups ----------
  function closePopups() { ['#menu', '#emoji'].forEach((s) => $(s).classList.add('hidden')); }
  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.popup')) { closePopups(); if (!e.target.closest('#slash')) closeSlash(); }
  });
  function place(box, anchor) {
    box.classList.remove('hidden');
    const r = anchor.getBoundingClientRect();
    let top = r.bottom + 4, left = r.left;
    if (top + box.offsetHeight > innerHeight - 8) top = Math.max(8, r.top - box.offsetHeight - 4);
    if (left + box.offsetWidth > innerWidth - 8) left = innerWidth - box.offsetWidth - 8;
    box.style.top = top + 'px';
    box.style.left = Math.max(8, left) + 'px';
  }
  function showMenu(anchor, items) {
    const m = $('#menu');
    m.innerHTML = '';
    for (const it of items) {
      if (it === '-') { m.appendChild(el('hr')); continue; }
      const d = el('div', 'pop-item' + (it.danger ? ' danger' : ''), '<span class="si-icon">' + (it.i || '') + '</span>' + esc(it.n));
      d.onmousedown = (e) => { e.preventDefault(); m.classList.add('hidden'); it.f(); };
      m.appendChild(d);
    }
    place(m, anchor);
  }
  function blockMenu(b, anchor) {
    const items = [
      { i: '🗑', n: '删除', f: () => deleteBlock(b), danger: true },
      { i: '⧉', n: '复制一份', f: () => duplicateBlock(b) },
      { i: '↑', n: '上移', f: () => { const i = idx(b.id); if (i > 0) { doc.blocks.splice(i - 1, 0, doc.blocks.splice(i, 1)[0]); saveDoc(); renderBlocks(); } } },
      { i: '↓', n: '下移', f: () => { const i = idx(b.id); if (i < doc.blocks.length - 1) { doc.blocks.splice(i + 1, 0, doc.blocks.splice(i, 1)[0]); saveDoc(); renderBlocks(); } } },
      '-',
    ];
    if (b.type !== 'page') for (const t of TYPES) if (t.t !== b.type && t.t !== 'page') items.push({ i: esc(t.i), n: '转换为' + t.n, f: () => setType(b, t.t) });
    if (b.type === 'code') items.splice(4, 0, { i: '⌨', n: '设置代码语言', f: () => promptModal('代码语言', '例如 rattle、rust、js', b.lang || '', (v) => { b.lang = v; saveDoc(); renderBlocks(); }) });
    showMenu(anchor, items);
  }
  function pageMenu(id, anchor) {
    const m = meta(id);
    showMenu(anchor, [
      { i: m.fav ? '★' : '☆', n: m.fav ? '取消收藏' : '加入收藏', f: () => { m.fav = !m.fav; saveIndex(); renderTree(); if (id === cur) renderCrumbs(); } },
      { i: '✎', n: '重命名', f: () => promptModal('重命名页面', '', m.title, (v) => { m.title = v; saveIndex(); renderTree(); if (id === cur) renderPage(); }) },
      { i: '⧉', n: '创建副本', f: () => duplicatePage(id) },
      { i: '↥', n: '移到顶层', f: () => movePage(id, null) },
      { i: '⇩', n: '导出 Markdown', f: () => exportMd(id) },
      '-',
      { i: '🗑', n: '移到回收站', danger: true, f: () => trashPage(id) },
    ]);
  }

  const EMOJI = '📄📝📚📒📌📎✅☑️💡🔥⭐🌟🎯🚀🧠💼📊📈🗂️🗓️⏰🏠🌱🌈☀️🌙⚡🎨🎵🎮📷✈️🍀🍎☕🍰🐱🐶🦊🐼🦄❤️💙💚💜🧡🖤✨🎉🔒🔑⚙️🛠️💻📱🌍🗺️🏆📣💬❓❗'.match(/\p{Extended_Pictographic}\uFE0F?|./gu);
  function emojiPicker(anchor, cb) {
    const box = $('#emoji');
    box.innerHTML = '';
    for (const e of EMOJI) { const b = el('button', '', e); b.onmousedown = (ev) => { ev.preventDefault(); box.classList.add('hidden'); cb(e); }; box.appendChild(b); }
    const rm = el('button', 'emoji-remove', '移除图标');
    rm.onmousedown = (ev) => { ev.preventDefault(); box.classList.add('hidden'); cb(''); };
    box.appendChild(rm);
    place(box, anchor);
  }

  // ---------- modal ----------
  function openModal(html) { $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden'); }
  function closeModal() { $('#modal').classList.add('hidden'); $('#modalBox').innerHTML = ''; }
  $('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
  function promptModal(title, hint, value, cb) {
    openModal('<div class="modal-title">' + esc(title) + '</div><div class="modal-text">' + esc(hint) + '<input id="pmInput"></div><div class="modal-foot"><button class="btn" id="pmCancel">取消</button><button class="btn primary" id="pmOk">确定</button></div>');
    const i = $('#pmInput');
    i.value = value || '';
    i.focus(); i.select();
    const ok = () => { const v = i.value.trim(); closeModal(); cb(v); };
    $('#pmOk').onclick = ok;
    $('#pmCancel').onclick = closeModal;
    i.onkeydown = (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') closeModal(); };
  }

  // ---------- search ----------
  async function openSearch() {
    openModal('<input class="modal-input" id="q" placeholder="搜索页面标题和内容…" autocomplete="off"><div class="modal-list" id="qList"></div>');
    const q = $('#q');
    let sel = 0, results = [];
    const run = () => {
      const s = q.value.trim().toLowerCase();
      results = [];
      for (const m of Object.values(index.pages)) {
        if (isTrashed(m.id)) continue;
        const title = (m.title || '无标题');
        let hit = '', score = 0;
        if (!s) score = m.updated || 1;
        else if (title.toLowerCase().includes(s)) score = 1e15 + (m.updated || 0);
        else {
          const d = docCache[m.id] || JSON.parse(localStorage.getItem(LK('p_' + m.id)) || 'null');
          if (d) for (const b of d.blocks || []) { const t = textOf(b.type === 'code' ? esc(b.html) : b.html) + ' ' + textOf(b.body || ''); const k = t.toLowerCase().indexOf(s); if (k >= 0) { hit = (k > 20 ? '…' : '') + t.slice(Math.max(0, k - 20), k + 60); score = m.updated || 1; break; } }
        }
        if (score) results.push({ m, hit, score });
      }
      results.sort((a, b) => b.score - a.score);
      results = results.slice(0, 50);
      sel = Math.min(sel, Math.max(0, results.length - 1));
      const list = $('#qList');
      list.innerHTML = results.length ? '' : '<div class="pop-empty">没有找到结果</div>';
      results.forEach((r, i) => {
        const path = [];
        for (let p = r.m.parent; p && meta(p); p = meta(p).parent) path.unshift(pageTitle(p));
        const row = el('div', 'result' + (i === sel ? ' sel' : ''), '<span class="tree-icon">' + esc(pageIcon(r.m.id)) + '</span><div class="r-main"><div class="r-title">' + esc(r.m.title || '无标题') + '</div><div class="r-sub">' + esc(r.hit || path.join(' / ') || fmtTime(r.m.updated)) + '</div></div>');
        row.onclick = () => { closeModal(); go(r.m.id); };
        list.appendChild(row);
      });
    };
    q.oninput = () => { sel = 0; run(); };
    q.onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, results.length - 1); run(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); run(); }
      else if (e.key === 'Enter' && results[sel]) { closeModal(); go(results[sel].m.id); }
      else if (e.key === 'Escape') closeModal();
    };
    run();
    q.focus();
    prefetch().then(() => { if ($('#q') === q) run(); });
  }

  // ---------- trash ----------
  function trashPage(id) {
    meta(id).trashed = true;
    meta(id).trashedAt = now();
    saveIndex();
    toast('已移到回收站');
    if (cur && isTrashed(cur)) {
      const p = meta(id).parent;
      const next = (p && !isTrashed(p)) ? p : childrenOf(null)[0];
      if (next) go(next); else { cur = null; doc = null; renderTree(); emptyState(); }
    } else { renderTree(); if (cur) renderBlocks(); }
  }
  function restorePage(id) {
    const m = meta(id);
    m.trashed = false;
    if (m.parent && (!meta(m.parent) || isTrashed(m.parent))) {
      if (meta(m.parent)) { const ch = meta(m.parent).children; ch.splice(ch.indexOf(id), 1); }
      m.parent = null; index.root.push(id);
    }
    saveIndex(); renderTree();
  }
  async function destroyPage(id) {
    const m = meta(id);
    if (!m) return;
    for (const c of m.children.slice()) await destroyPage(c);
    const list = m.parent && meta(m.parent) ? meta(m.parent).children : index.root;
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1);
    delete index.pages[id];
    delete docCache[id];
    await remove('p_' + id);
  }
  function openTrash() {
    const draw = () => {
      const items = Object.values(index.pages).filter((m) => m.trashed).sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0));
      openModal('<div class="modal-title">回收站</div><div class="modal-list" id="tList"></div><div class="modal-foot"><button class="btn" id="tClose">关闭</button></div>');
      $('#tClose').onclick = closeModal;
      const list = $('#tList');
      if (!items.length) list.innerHTML = '<div class="pop-empty">回收站是空的</div>';
      for (const m of items) {
        const row = el('div', 'result', '<span class="tree-icon">' + esc(pageIcon(m.id)) + '</span><div class="r-main"><div class="r-title">' + esc(m.title || '无标题') + '</div><div class="r-sub">删除于 ' + fmtTime(m.trashedAt) + '</div></div><div class="r-act"><button data-a="r">恢复</button><button data-a="d">彻底删除</button></div>');
        row.querySelector('[data-a=r]').onclick = () => { restorePage(m.id); draw(); toast('已恢复'); };
        row.querySelector('[data-a=d]').onclick = async () => {
          if (!confirm('彻底删除「' + (m.title || '无标题') + '」及其子页面？此操作无法撤销。')) return;
          const wasCur = cur && (cur === m.id || isTrashed(cur));
          await destroyPage(m.id); saveIndex(); renderTree(); draw();
          if (wasCur && !meta(cur)) { const f = childrenOf(null)[0]; if (f) go(f); else { cur = null; emptyState(); } }
        };
        list.appendChild(row);
      }
    };
    draw();
  }
  function emptyState() {
    $('#crumbs').innerHTML = '';
    const p = $('#page');
    p.innerHTML = '';
    const b = el('div', 'empty-state', '工作区里还没有页面。<br>');
    const btn = el('button', 'btn primary', '＋ 新建页面');
    btn.onclick = () => addPage(null);
    b.appendChild(btn);
    p.appendChild(b);
  }

  async function duplicatePage(id) {
    const m = meta(id);
    const d = docCache[id] || (await load('p_' + id)) || { blocks: [] };
    const blocks = JSON.parse(JSON.stringify(d.blocks)).map((b) => Object.assign(b, { id: uid(10) }));
    const nid = createPage(m.parent, { title: (m.title || '无标题') + ' (副本)', icon: m.icon, blocks });
    // Place it right after the original.
    const list = m.parent ? meta(m.parent).children : index.root;
    list.splice(list.indexOf(nid), 1);
    list.splice(list.indexOf(id) + 1, 0, nid);
    meta(nid).cover = m.cover;
    saveIndex(); renderTree(); go(nid);
  }

  // ---------- export ----------
  function toMd(html) {
    const d = document.createElement('div');
    d.innerHTML = html || '';
    const walk = (n) => Array.from(n.childNodes).map((c) => {
      if (c.nodeType === 3) return c.textContent;
      const inner = walk(c);
      switch (c.tagName) {
        case 'B': case 'STRONG': return '**' + inner + '**';
        case 'I': case 'EM': return '*' + inner + '*';
        case 'S': case 'STRIKE': case 'DEL': return '~~' + inner + '~~';
        case 'CODE': return '`' + inner + '`';
        case 'A': return '[' + inner + '](' + c.getAttribute('href') + ')';
        case 'BR': return '\n';
        default: return inner;
      }
    }).join('');
    return walk(d);
  }
  async function exportMd(id) {
    const m = meta(id);
    const d = docCache[id] || (await load('p_' + id)) || { blocks: [] };
    let n = 0;
    const out = ['# ' + (m.icon ? m.icon + ' ' : '') + (m.title || '无标题'), ''];
    for (const b of d.blocks) {
      n = b.type === 'number' ? n + 1 : 0;
      const t = toMd(b.html);
      switch (b.type) {
        case 'h1': out.push('# ' + t); break;
        case 'h2': out.push('## ' + t); break;
        case 'h3': out.push('### ' + t); break;
        case 'todo': out.push('- [' + (b.checked ? 'x' : ' ') + '] ' + t); break;
        case 'bullet': out.push('- ' + t); break;
        case 'number': out.push(n + '. ' + t); break;
        case 'quote': out.push('> ' + t); break;
        case 'callout': out.push('> ' + (b.icon || '💡') + ' ' + t); break;
        case 'toggle': out.push('<details><summary>' + t + '</summary>\n\n' + toMd(b.body) + '\n</details>'); break;
        case 'code': out.push('```' + (b.lang || '') + '\n' + b.html + '\n```'); break;
        case 'divider': out.push('---'); break;
        case 'page': out.push('[' + pageTitle(b.page) + '](#' + b.page + ')'); break;
        default: out.push(t);
      }
      out.push('');
    }
    const blob = new Blob([out.join('\n')], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (m.title || 'untitled').replace(/[\\/:*?"<>|]/g, '_') + '.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- chrome ----------
  function setTheme(dark) {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('rn:theme', dark ? 'dark' : 'light');
    $('#themeBtn').lastChild.textContent = dark ? '浅色模式' : '深色模式';
  }
  $('#themeBtn').onclick = () => setTheme(!document.documentElement.classList.contains('dark'));
  $('#collapseBtn').onclick = () => $('#app').classList.add('collapsed');
  $('#expandBtn').onclick = () => $('#app').classList.remove('collapsed');
  $('#searchBtn').onclick = openSearch;
  $('#newPageBtn').onclick = () => addPage(null);
  $('#addRootBtn').onclick = () => addPage(null);
  $('#trashBtn').onclick = openTrash;
  $('#wsName').onclick = () => promptModal('工作区名称', '', index.name, (v) => { index.name = v || '我的工作区'; saveIndex(); renderTree(); });
  $('#favBtn').onclick = () => { if (!cur) return; meta(cur).fav = !meta(cur).fav; saveIndex(); renderTree(); renderCrumbs(); };
  $('#moreBtn').onclick = (e) => {
    if (!cur) return;
    const m = meta(cur);
    showMenu(e.currentTarget, [
      { i: '↔', n: m.wide ? '标准宽度' : '全宽显示', f: () => { m.wide = !m.wide; saveIndex(); renderPage(); } },
      { i: '⇩', n: '导出 Markdown', f: () => exportMd(cur) },
      { i: '⧉', n: '创建副本', f: () => duplicatePage(cur) },
      { i: '🔗', n: '复制页面链接', f: () => copy(location.origin + '/?ws=' + WS + '#/' + cur, '已复制页面链接') },
      '-',
      { i: '🗑', n: '移到回收站', danger: true, f: () => trashPage(cur) },
    ]);
  };
  // Drop a page on the "页面" label to move it to the top level.
  const rootLabel = $('#addRootBtn').parentNode;
  rootLabel.addEventListener('dragover', (e) => { if (treeDrag) e.preventDefault(); });
  rootLabel.addEventListener('drop', (e) => { e.preventDefault(); if (treeDrag) movePage(treeDrag, null); });

  function copy(text, msg) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(msg), () => promptModal('复制链接', '复制下面的链接', text, () => {}));
  }
  $('#shareBtn').onclick = () => {
    const link = location.origin + '/?ws=' + WS;
    openModal('<div class="modal-title">同步链接</div><div class="modal-text">在其他设备或浏览器打开这个链接，就能进入同一个工作区。拥有链接的人都能查看和编辑，请妥善保管。<input id="shareLink" readonly></div><div class="modal-foot"><button class="btn" id="newWs">新建空白工作区</button><button class="btn primary" id="copyLink">复制链接</button></div>');
    $('#shareLink').value = link;
    $('#copyLink').onclick = () => { closeModal(); copy(link, '已复制同步链接'); };
    $('#newWs').onclick = () => { if (confirm('切换到一个全新的工作区？当前工作区仍可通过同步链接找回。')) { localStorage.setItem('rn:ws', uid(16)); location.href = '/'; } };
  };
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
    if (mod && e.key === '\\') { e.preventDefault(); $('#app').classList.toggle('collapsed'); }
    if (e.key === 'Escape') { closePopups(); }
  });

  // ---------- boot ----------
  async function boot() {
    setTheme(localStorage.getItem('rn:theme') === 'dark' || (!localStorage.getItem('rn:theme') && matchMedia('(prefers-color-scheme: dark)').matches));
    if (window.innerWidth < 760) $('#app').classList.add('collapsed');
    index = await load('index');
    let first = null;
    if (!index || !index.pages) first = seed();
    if (!index.root) index.root = [];
    // Repair: pages whose parent is gone go to the top level.
    for (const m of Object.values(index.pages)) {
      if (!m.children) m.children = [];
      if (m.parent && !index.pages[m.parent]) { m.parent = null; if (!index.root.includes(m.id)) index.root.push(m.id); }
    }
    setSave(online ? '已保存' : '离线 · 已存本地');
    const want = location.hash.slice(2);
    const target = (meta(want) && want) || first || localStorage.getItem(LK('last'));
    const start = meta(target) && !isTrashed(target) ? target : childrenOf(null)[0];
    renderTree();
    if (start) go(start); else emptyState();
    prefetch();
  }
  // Loads every page in the background so search covers all content.
  let prefetched = null;
  function prefetch() {
    if (prefetched) return prefetched;
    const ids = Object.keys(index.pages).filter((id) => !docCache[id]);
    prefetched = (async () => {
      for (let i = 0; i < ids.length; i += 6) {
        await Promise.all(ids.slice(i, i + 6).map(async (id) => { if (!docCache[id]) { const d = await load('p_' + id); if (d && !docCache[id]) docCache[id] = d; } }));
      }
    })();
    return prefetched;
  }
  boot();
})();
