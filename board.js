// Section Tableau (style Milanote en DA terminal CRT) :
// Multi-tableaux, cartes déplaçables (Notes, Images, Liens, Checklists), flèches SVG en temps réel,
// zoom/pan souris & tactile, et synchro PC ↔ Mobile via Supabase cortex_settings (+ R2 pour les images).
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey', LS_BOARDS = 'cortex.boards';
  const LS_R2_URL = 'cortex.r2Url', LS_R2_KEY = 'cortex.r2Key';
  const DEFAULT_R2_URL = 'https://cortex-audio.cortex-0tonokoji.workers.dev';

  function sbCfg() {
    const url = (localStorage.getItem(LS_SB_URL) || 'https://xmwmumbvatjxmxwzflxj.supabase.co').trim().replace(/\/+$/, '');
    const key = (localStorage.getItem(LS_SB_KEY) || '').trim();
    return url && key && (key.startsWith('sb_publishable_') || key.startsWith('eyJ')) ? { url, key } : null;
  }
  const sbHeaders = (cfg, extra = {}) => ({
    apikey: cfg.key,
    ...(cfg.key.startsWith('eyJ') ? { Authorization: `Bearer ${cfg.key}` } : {}),
    ...extra
  });
  async function cloudGet(key) {
    const cfg = sbCfg(); if (!cfg) return null;
    try {
      const r = await fetch(`${cfg.url}/rest/v1/cortex_settings?key=eq.${encodeURIComponent(key)}&select=value`, { headers: sbHeaders(cfg) });
      if (!r.ok) return null;
      const rows = await r.json();
      return rows && rows[0] ? rows[0].value : null;
    } catch { return null; }
  }
  async function cloudSet(key, value) {
    const cfg = sbCfg(); if (!cfg) return false;
    try {
      const r = await fetch(`${cfg.url}/rest/v1/cortex_settings`, {
        method: 'POST',
        headers: sbHeaders(cfg, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify({ key, value, updated_at: Date.now() })
      });
      return r.ok;
    } catch { return false; }
  }
  async function uploadImgR2(id, blob) {
    const url = (localStorage.getItem(LS_R2_URL) || DEFAULT_R2_URL).trim().replace(/\/+$/, '');
    const key = (localStorage.getItem(LS_R2_KEY) || '').trim();
    if (!url || !key) return '';
    const path = `boards/${encodeURIComponent(id)}.webp`;
    try {
      const up = await fetch(`${url}/${path}`, { method: 'PUT', headers: { 'Content-Type': 'image/webp', 'X-Cortex-Key': key }, body: blob });
      return up.ok ? `${url}/${path}` : '';
    } catch { return ''; }
  }
  function compressImg(file) {
    return new Promise((res, rej) => {
      const img = new Image(), u = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(u);
        const max = 800;
        let w = img.width, h = img.height;
        if (w > max || h > max) { const s = max / Math.max(w, h); w = Math.round(w * s); h = Math.round(h * s); }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        cv.toBlob(blob => {
          if (!blob) return rej(new Error('Image invalide'));
          const fr = new FileReader();
          fr.onload = () => res({ blob, dataUrl: fr.result });
          fr.readAsDataURL(blob);
        }, 'image/webp', 0.84);
      };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Image invalide')); };
      img.src = u;
    });
  }

  const COLORS = ['#3df08a', '#4de1ff', '#f0d86a', '#ff9e5e', '#ff6ea8', '#b78bfa', '#ff6b6b'];

  const DEFAULT_BOARDS = () => ([
    {
      id: 'b-cortex',
      name: 'Plan Cørtex',
      panX: 0, panY: 0, zoom: 1,
      nodes: [
        { id: 'n1', type: 'note', x: 360, y: 30, w: 220, color: '#3df08a', title: 'Cørtex', text: 'Second cerveau · Interface, stats & conseils' },
        { id: 'n2', type: 'note', x: 80, y: 200, w: 200, color: '#f0d86a', title: 'Chrónos', text: 'Machine à argent · Arbitrage eBay & Compta' },
        { id: 'n3', type: 'note', x: 360, y: 210, w: 200, color: '#4de1ff', title: 'Gamedev', text: 'Middle-Perfect · Thanatos · Karma' },
        { id: 'n4', type: 'note', x: 640, y: 200, w: 200, color: '#ff6ea8', title: 'Kanade & Chat', text: 'Assistante IA + Beeper unifié' },
        { id: 'n5', type: 'note', x: 240, y: 390, w: 190, color: '#3df08a', title: 'Middle - Perfect', text: '153 layouts · 1264 objets' },
        { id: 'n6', type: 'note', x: 480, y: 390, w: 190, color: '#b78bfa', title: 'Thanatos', text: '9 layouts · 320×180' }
      ],
      edges: [
        { id: 'e1', from: 'n1', to: 'n2' },
        { id: 'e2', from: 'n1', to: 'n3' },
        { id: 'e3', from: 'n1', to: 'n4' },
        { id: 'e4', from: 'n3', to: 'n5' },
        { id: 'e5', from: 'n3', to: 'n6' }
      ]
    }
  ]);

  function readLocal() {
    try { const d = JSON.parse(localStorage.getItem(LS_BOARDS) || 'null'); if (Array.isArray(d) && d.length) return d; } catch {}
    return DEFAULT_BOARDS();
  }

  let boards = readLocal(), activeBoardId = boards[0].id;
  let linkMode = false, linkFrom = '', selectedId = '', isSynced = false, loadedOnce = false, saveTimer = null;

  const curBoard = () => boards.find(b => b.id === activeBoardId) || boards[0];

  function scheduleSave() {
    localStorage.setItem(LS_BOARDS, JSON.stringify(boards));
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const ok = await cloudSet('boards_v1', JSON.stringify(boards));
      if (ok) isSynced = true;
    }, 600);
  }

  async function syncFromCloud(root) {
    const raw = await cloudGet('boards_v1');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          boards = parsed;
          if (!boards.some(b => b.id === activeBoardId)) activeBoardId = boards[0].id;
          isSynced = true;
          localStorage.setItem(LS_BOARDS, JSON.stringify(parsed));
          if (root && root.isConnected) drawBoard(root);
        }
      } catch {}
    }
  }

  function renderEdgesSvg(board, root) {
    const svg = root.querySelector('#bd-svg');
    if (!svg) return;
    const nodesById = new Map(board.nodes.map(n => [n.id, n]));
    const paths = [];
    for (const e of board.edges) {
      const a = nodesById.get(e.from), b = nodesById.get(e.to);
      if (!a || !b) continue;
      const elA = root.querySelector(`[data-nid="${CSS.escape(a.id)}"]`);
      const elB = root.querySelector(`[data-nid="${CSS.escape(b.id)}"]`);
      const wA = elA ? elA.offsetWidth : (a.w || 210), hA = elA ? elA.offsetHeight : 100;
      const wB = elB ? elB.offsetWidth : (b.w || 210), hB = elB ? elB.offsetHeight : 100;
      const x1 = a.x + wA / 2, y1 = a.y + hA / 2;
      const x2 = b.x + wB / 2, y2 = b.y + hB / 2;
      // Intersection approchée au bord de la carte cible pour voir la flèche nettement
      const dx = x2 - x1, dy = y2 - y1;
      const dist = Math.hypot(dx, dy) || 1;
      const pad = Math.min(dist * 0.45, Math.max(wB, hB) * 0.48);
      const ex = x2 - (dx / dist) * pad, ey = y2 - (dy / dist) * pad;
      const mx = (x1 + ex) / 2, my = (y1 + ey) / 2;
      const col = a.color || '#3df08a';
      paths.push(`
        <g class="bd-edge" data-eid="${esc(e.id)}">
          <line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${col}" stroke-width="2.5" marker-end="url(#bd-arrow)" />
          <line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="transparent" stroke-width="14" class="bd-edge-hit" />
          <circle cx="${mx}" cy="${my}" r="7" class="bd-edge-del" data-del-edge="${esc(e.id)}"><title>Supprimer la flèche</title></circle>
        </g>`);
    }
    svg.innerHTML = `<defs><marker id="bd-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#3df08a"/></marker></defs>${paths.join('')}`;
    svg.querySelectorAll('[data-del-edge]').forEach(c => c.onclick = ev => {
      ev.stopPropagation();
      board.edges = board.edges.filter(x => x.id !== c.dataset.delEdge);
      scheduleSave();
      renderEdgesSvg(board, root);
    });
  }

  function nodeHtml(n) {
    const col = n.color || '#3df08a';
    const isSel = n.id === selectedId, isFrom = linkMode && n.id === linkFrom;
    const head = `
      <div class="bd-nhead" style="border-bottom-color:${col}">
        <span class="bd-drag" title="Déplacer">⠿</span>
        <input class="bd-ntitle" value="${esc(n.title || '')}" placeholder="Titre..." style="color:${col}" data-nt="${esc(n.id)}">
        <button class="bd-nbtn" data-nlink="${esc(n.id)}" title="Relier par une flèche">⟿</button>
        <button class="bd-nbtn" data-ncol="${esc(n.id)}" title="Changer couleur">◉</button>
        <button class="bd-nbtn bd-ndel" data-ndel="${esc(n.id)}" title="Supprimer">×</button>
      </div>`;
    let body = '';
    const taStyle = n.taH ? `style="height:${n.taH}px"` : '';
    if (n.type === 'image') {
      body = `<div class="bd-nbody"><img class="bd-nimg" src="${esc(n.src || '')}" alt="${esc(n.title || '')}" draggable="false"><textarea class="bd-ntext" rows="2" ${taStyle} placeholder="Légende..." data-nx="${esc(n.id)}">${esc(n.text || '')}</textarea></div>`;
    } else if (n.type === 'link') {
      body = `<div class="bd-nbody"><a class="bp-link bp-link-btn" href="${esc(n.url || '#')}" target="_blank" rel="noopener" style="width:100%;justify-content:center">↗ Ouvrir le lien</a><textarea class="bd-ntext" rows="2" ${taStyle} placeholder="Note..." data-nx="${esc(n.id)}">${esc(n.text || '')}</textarea></div>`;
    } else if (n.type === 'todo') {
      const items = Array.isArray(n.items) ? n.items : [];
      body = `<div class="bd-nbody">
        ${items.map((it, idx) => `<div class="bd-todo-row"><label class="crt-check" style="margin:2px 0;font-size:17px;flex:1;min-width:0"><input type="checkbox" data-ntodo="${esc(n.id)}:${idx}" ${it.done ? 'checked' : ''}><span class="${it.done ? 'ev-done' : ''}" style="word-break:break-word">${esc(it.text)}</span></label><button class="bd-nbtn bd-ndel" data-ntododel="${esc(n.id)}:${idx}" title="Supprimer cette tâche">×</button></div>`).join('')}
        <div style="display:flex;gap:4px;margin-top:6px"><input class="crt-in bd-todo-in" placeholder="+ Tâche..." data-ntodoin="${esc(n.id)}" style="font-size:16px;padding:2px 6px"><button class="crt-btn ch-sm" data-ntodoadd="${esc(n.id)}">+</button></div>
      </div>`;
    } else {
      body = `<div class="bd-nbody"><textarea class="bd-ntext" rows="3" ${taStyle} placeholder="Écrire une note..." data-nx="${esc(n.id)}">${esc(n.text || '')}</textarea></div>`;
    }
    return `<div class="bd-node ${isSel ? 'sel' : ''} ${isFrom ? 'from' : ''}" data-nid="${esc(n.id)}" style="left:${n.x}px;top:${n.y}px;width:${n.w || 220}px;border-color:${col}">${head}${body}<div class="bd-resizer" data-nres="${esc(n.id)}" title="Redimensionner">◢</div></div>`;
  }

  function drawBoard(root) {
    const b = curBoard();
    const z = b.zoom || 1, px = b.panX || 0, py = b.panY || 0;

    root.innerHTML = `
      <div class="page-full">
        <div class="bd-bar">
          <div class="bd-bar-l">
            <select id="bd-sel" class="crt-in" style="width:auto;padding:3px 8px">
              ${boards.map(x => `<option value="${esc(x.id)}" ${x.id === b.id ? 'selected' : ''}>▣ ${esc(x.name)}</option>`).join('')}
            </select>
            <button class="crt-btn ch-sm" id="bd-new" title="Créer un nouveau tableau">+ Tableau</button>
            <button class="crt-btn ch-sm" id="bd-ren" title="Renommer ce tableau">✎</button>
            ${boards.length > 1 ? '<button class="crt-btn crt-danger ch-sm" id="bd-delb" title="Supprimer ce tableau">×</button>' : ''}
          </div>
          <div class="bd-bar-r">
            <button class="crt-btn ch-sm" id="bd-add-note">+ Note</button>
            <button class="crt-btn ch-sm" id="bd-add-todo">+ Liste</button>
            <button class="crt-btn ch-sm" id="bd-add-link">+ Lien</button>
            <label class="crt-btn ch-sm">+ Image<input id="bd-add-img" type="file" accept="image/*" hidden></label>
            <button class="crt-btn ch-sm ${linkMode ? 'on' : ''}" id="bd-link-mode" title="Cliquer 2 cartes pour les relier">${linkMode ? '⟿ Relier (actif)' : '⟿ Flèche'}</button>
            <button class="crt-btn ch-sm" id="bd-zout">-</button>
            <button class="crt-btn ch-sm" id="bd-zrst">${Math.round(z * 100)}%</button>
            <button class="crt-btn ch-sm" id="bd-zin">+</button>
          </div>
        </div>
        ${linkMode ? `<div class="advice" style="margin:0 0 6px;padding:4px 10px;font-size:16px">${linkFrom ? 'Clique maintenant sur la carte de destination pour tracer la flèche.' : 'Clique sur la première carte (ou son bouton ⟿) puis sur la carte de destination.'}</div>` : ''}
        <div class="bd-vp" id="bd-vp">
          <div class="bd-stage" id="bd-stage" style="transform:translate(${px}px,${py}px) scale(${z})">
            <svg class="bd-svg" id="bd-svg" width="4000" height="4000"></svg>
            ${b.nodes.map(nodeHtml).join('')}
          </div>
        </div>
      </div>`;

    const vp = root.querySelector('#bd-vp');
    const stage = root.querySelector('#bd-stage');
    const applyTransform = () => { stage.style.transform = `translate(${b.panX || 0}px,${b.panY || 0}px) scale(${b.zoom || 1})`; };
    const centerPos = () => {
      const z0 = b.zoom || 1;
      return {
        x: Math.max(20, Math.round((vp.clientWidth / 2 - (b.panX || 0)) / z0 - 110 + (Math.random() * 40 - 20))),
        y: Math.max(20, Math.round((vp.clientHeight / 2 - (b.panY || 0)) / z0 - 60 + (Math.random() * 40 - 20)))
      };
    };

    // Rendu initial des flèches SVG après layout
    requestAnimationFrame(() => renderEdgesSvg(b, root));

    // Gestion tableaux
    root.querySelector('#bd-sel').onchange = e => { activeBoardId = e.target.value; linkMode = false; linkFrom = ''; drawBoard(root); };
    root.querySelector('#bd-new').onclick = () => {
      const name = prompt('Nom du nouveau tableau ?', `Tableau ${boards.length + 1}`);
      if (!name || !name.trim()) return;
      const nb = { id: `b-${Date.now()}`, name: name.trim(), panX: 0, panY: 0, zoom: 1, nodes: [], edges: [] };
      boards.push(nb); activeBoardId = nb.id; scheduleSave(); drawBoard(root);
    };
    root.querySelector('#bd-ren').onclick = () => {
      const name = prompt('Nouveau nom du tableau ?', b.name);
      if (name && name.trim()) { b.name = name.trim(); scheduleSave(); drawBoard(root); }
    };
    const delB = root.querySelector('#bd-delb');
    if (delB) delB.onclick = () => {
      if (!confirm(`Supprimer le tableau « ${b.name} » ?`)) return;
      boards = boards.filter(x => x.id !== b.id);
      activeBoardId = boards[0].id; scheduleSave(); drawBoard(root);
    };

    // Ajout de cartes
    root.querySelector('#bd-add-note').onclick = () => {
      const p = centerPos();
      b.nodes.push({ id: `n-${Date.now()}`, type: 'note', x: p.x, y: p.y, w: 230, color: '#3df08a', title: 'Nouvelle note', text: '' });
      scheduleSave(); drawBoard(root);
    };
    root.querySelector('#bd-add-todo').onclick = () => {
      const p = centerPos();
      b.nodes.push({ id: `n-${Date.now()}`, type: 'todo', x: p.x, y: p.y, w: 240, color: '#4de1ff', title: 'Checklist', items: [{ text: 'Première tâche', done: false }] });
      scheduleSave(); drawBoard(root);
    };
    root.querySelector('#bd-add-link').onclick = () => {
      const url = prompt('URL du lien (https://...) ?');
      if (!url || !url.trim()) return;
      const title = prompt('Titre du lien ?', url.replace(/^https?:\/\//i, '').slice(0, 28)) || 'Lien';
      const p = centerPos();
      b.nodes.push({ id: `n-${Date.now()}`, type: 'link', x: p.x, y: p.y, w: 230, color: '#f0d86a', title, url: url.trim(), text: '' });
      scheduleSave(); drawBoard(root);
    };
    root.querySelector('#bd-add-img').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const { blob, dataUrl } = await compressImg(f);
        const id = `n-${Date.now()}`;
        const r2 = await uploadImgR2(id, blob);
        const p = centerPos();
        b.nodes.push({ id, type: 'image', x: p.x, y: p.y, w: 250, color: '#ff6ea8', title: f.name.replace(/\.[^.]+$/, ''), src: r2 || dataUrl, text: '' });
        scheduleSave(); drawBoard(root);
      } catch {}
    };

    // Mode flèche + Zoom
    root.querySelector('#bd-link-mode').onclick = () => { linkMode = !linkMode; linkFrom = ''; drawBoard(root); };
    root.querySelector('#bd-zin').onclick = () => { b.zoom = Math.min(2, Math.round(((b.zoom || 1) + 0.15) * 100) / 100); scheduleSave(); drawBoard(root); };
    root.querySelector('#bd-zout').onclick = () => { b.zoom = Math.max(0.4, Math.round(((b.zoom || 1) - 0.15) * 100) / 100); scheduleSave(); drawBoard(root); };
    root.querySelector('#bd-zrst').onclick = () => { b.zoom = 1; b.panX = 0; b.panY = 0; scheduleSave(); drawBoard(root); };

    // Pan du canvas (glisser le fond)
    let panDrag = null;
    vp.onpointerdown = e => {
      if (e.target !== vp && e.target !== stage && e.target.tagName !== 'svg') return;
      panDrag = { sx: e.clientX, sy: e.clientY, ox: b.panX || 0, oy: b.panY || 0 };
      vp.setPointerCapture(e.pointerId);
    };
    vp.onpointermove = e => {
      if (!panDrag) return;
      b.panX = panDrag.ox + (e.clientX - panDrag.sx);
      b.panY = panDrag.oy + (e.clientY - panDrag.sy);
      applyTransform();
    };
    vp.onpointerup = () => { if (panDrag) { panDrag = null; scheduleSave(); } };

    // Interactions sur chaque carte (drag, lien, édition, suppression, couleur)
    root.querySelectorAll('.bd-node').forEach(el => {
      const nid = el.dataset.nid;
      const node = b.nodes.find(x => x.id === nid);
      if (!node) return;

      el.onclick = () => {
        if (!linkMode) return;
        if (!linkFrom) { linkFrom = nid; drawBoard(root); }
        else if (linkFrom !== nid) {
          if (!b.edges.some(ed => ed.from === linkFrom && ed.to === nid)) {
            b.edges.push({ id: `e-${Date.now()}`, from: linkFrom, to: nid });
          }
          linkFrom = ''; linkMode = false; scheduleSave(); drawBoard(root);
        }
      };

      const head = el.querySelector('.bd-nhead');
      head.onpointerdown = e => {
        if (['INPUT', 'BUTTON'].includes(e.target.tagName) || linkMode) return;
        e.stopPropagation();
        selectedId = nid;
        const z0 = b.zoom || 1;
        const start = { sx: e.clientX, sy: e.clientY, nx: node.x, ny: node.y };
        head.setPointerCapture(e.pointerId);
        head.onpointermove = ev => {
          node.x = Math.round(start.nx + (ev.clientX - start.sx) / z0);
          node.y = Math.round(start.ny + (ev.clientY - start.sy) / z0);
          el.style.left = `${node.x}px`; el.style.top = `${node.y}px`;
          renderEdgesSvg(b, root);
        };
        head.onpointerup = () => { head.onpointermove = null; head.onpointerup = null; scheduleSave(); };
      };
    });

    root.querySelectorAll('[data-nt]').forEach(inp => inp.oninput = () => {
      const n = b.nodes.find(x => x.id === inp.dataset.nt);
      if (n) { n.title = inp.value; scheduleSave(); }
    });
    root.querySelectorAll('[data-nx]').forEach(ta => {
      ta.oninput = () => {
        const n = b.nodes.find(x => x.id === ta.dataset.nx);
        if (n) { n.text = ta.value; scheduleSave(); }
      };
      // Persiste la hauteur quand l'utilisateur étire le textarea
      const saveH = () => {
        const n = b.nodes.find(x => x.id === ta.dataset.nx);
        if (n && ta.offsetHeight > 30 && ta.offsetHeight !== n.taH) {
          n.taH = ta.offsetHeight;
          scheduleSave();
          renderEdgesSvg(b, root);
        }
      };
      ta.onpointerup = saveH;
      ta.onblur = saveH;
    });
    // Poignée de redimensionnement largeur + hauteur en bas à droite de chaque carte
    root.querySelectorAll('[data-nres]').forEach(handle => {
      handle.onpointerdown = e => {
        e.stopPropagation();
        const id = handle.dataset.nres;
        const n = b.nodes.find(x => x.id === id);
        const el = root.querySelector(`[data-nid="${CSS.escape(id)}"]`);
        if (!n || !el) return;
        const ta = el.querySelector('.bd-ntext');
        const z0 = b.zoom || 1;
        const st = { sx: e.clientX, sy: e.clientY, w: el.offsetWidth, h: ta ? ta.offsetHeight : 0 };
        handle.setPointerCapture(e.pointerId);
        handle.onpointermove = ev => {
          n.w = Math.max(160, Math.round(st.w + (ev.clientX - st.sx) / z0));
          el.style.width = `${n.w}px`;
          if (ta) {
            n.taH = Math.max(48, Math.round(st.h + (ev.clientY - st.sy) / z0));
            ta.style.height = `${n.taH}px`;
          }
          renderEdgesSvg(b, root);
        };
        handle.onpointerup = () => { handle.onpointermove = null; handle.onpointerup = null; scheduleSave(); };
      };
    });
    root.querySelectorAll('[data-nlink]').forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      linkMode = true; linkFrom = btn.dataset.nlink; drawBoard(root);
    });
    root.querySelectorAll('[data-ncol]').forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      const n = b.nodes.find(x => x.id === btn.dataset.ncol);
      if (!n) return;
      const idx = COLORS.indexOf(n.color || COLORS[0]);
      n.color = COLORS[(idx + 1) % COLORS.length];
      scheduleSave(); drawBoard(root);
    });
    root.querySelectorAll('[data-ndel]').forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      const id = btn.dataset.ndel;
      b.nodes = b.nodes.filter(x => x.id !== id);
      b.edges = b.edges.filter(x => x.from !== id && x.to !== id);
      scheduleSave(); drawBoard(root);
    });
    root.querySelectorAll('[data-ntodo]').forEach(cb => cb.onchange = () => {
      const [id, idx] = cb.dataset.ntodo.split(':');
      const n = b.nodes.find(x => x.id === id);
      if (n?.items?.[idx]) { n.items[idx].done = cb.checked; scheduleSave(); drawBoard(root); }
    });
    root.querySelectorAll('[data-ntododel]').forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      const [id, idx] = btn.dataset.ntododel.split(':');
      const n = b.nodes.find(x => x.id === id);
      if (n?.items) { n.items.splice(Number(idx), 1); scheduleSave(); drawBoard(root); }
    });
    const addTodoItem = id => {
      const inp = root.querySelector(`[data-ntodoin="${CSS.escape(id)}"]`);
      const n = b.nodes.find(x => x.id === id);
      if (n && inp && inp.value.trim()) {
        (n.items = n.items || []).push({ text: inp.value.trim(), done: false });
        scheduleSave(); drawBoard(root);
      }
    };
    root.querySelectorAll('[data-ntodoadd]').forEach(btn => btn.onclick = () => addTodoItem(btn.dataset.ntodoadd));
    root.querySelectorAll('[data-ntodoin]').forEach(inp => inp.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); addTodoItem(inp.dataset.ntodoin); }
    });
  }

  function renderBoard(root) {
    drawBoard(root);
    if (!loadedOnce) { loadedOnce = true; syncFromCloud(root); }
  }

  window.renderBoard = renderBoard;
})();
