// Section Chrónos : hub business (« Machine à générer de l'argent »), pont vers l'app Chrónos
// + suivi des projets/pistes de revenus, synchronisé PC ↔ Mobile via Supabase cortex_settings.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey', LS_CHR = 'cortex.chronos';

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

  const DEFAULT_CHRONOS = () => ({
    appUrl: '',
    apiEndpoint: '',
    streams: [
      { id: 'st-1', name: 'Jeux indépendants (Middle-Perfect / Thanatos)', status: 'en cours', potential: 100, actual: 0, note: 'Objectif lancement & monétisation' }
    ],
    actions: [
      { id: 'ac-1', title: 'Connecter l\'application Chrónos à Cørtex', done: false, tag: 'système' }
    ]
  });

  function readLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(LS_CHR) || 'null');
      if (d && Array.isArray(d.streams) && Array.isArray(d.actions)) return d;
    } catch {}
    return DEFAULT_CHRONOS();
  }

  let data = readLocal(), isSynced = false, statusMsg = '', loadedOnce = false;

  async function saveData() {
    localStorage.setItem(LS_CHR, JSON.stringify(data));
    const ok = await cloudSet('chronos', JSON.stringify(data));
    if (ok) isSynced = true;
    return ok;
  }

  async function syncFromCloud(root) {
    const raw = await cloudGet('chronos');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.streams)) {
          data = parsed; isSynced = true;
          localStorage.setItem(LS_CHR, JSON.stringify(parsed));
          if (root && root.isConnected) drawChronos(root);
        }
      } catch {}
    }
  }

  const fmtEur = n => `${Number(n || 0).toFixed(0)} €`;

  function drawChronos(root) {
    const potTotal = data.streams.reduce((a, s) => a + Number(s.potential || 0), 0);
    const actTotal = data.streams.reduce((a, s) => a + Number(s.actual || 0), 0);
    const openAct = data.actions.filter(a => !a.done).length;

    root.innerHTML = `
      <div class="page-full">
        <div class="pl-head-row">
          <div>
            <h1>Chrónos</h1>
            <p class="sub" style="margin-bottom:6px">Machine à générer de l'argent · Hub Business lié à Gemini · ${isSynced ? '<span class="badge reel">sync cloud</span>' : '<span class="badge demo">local</span>'}</p>
          </div>
          <div class="chat-actions">
            ${data.appUrl ? `<a class="crt-btn" href="${esc(data.appUrl)}" target="_blank" rel="noopener">↗ Ouvrir Chrónos</a>` : ''}
            <button class="crt-btn" data-go-compta="1">€ Voir Compta</button>
          </div>
        </div>

        ${statusMsg ? `<div class="advice">${esc(statusMsg)}</div>` : ''}

        <div class="grid">
          <div class="card"><div class="lbl">Revenu business / mois</div><div class="big">${fmtEur(actTotal)}</div><div class="lbl">Objectif : 100 €/mois net</div></div>
          <div class="card"><div class="lbl">Potentiel estimé / mois</div><div class="big">${fmtEur(potTotal)}</div><div class="lbl">${data.streams.length} levier${data.streams.length > 1 ? 's' : ''} suivi${data.streams.length > 1 ? 's' : ''}</div></div>
          <div class="card"><div class="lbl">Actions en cours</div><div class="big">${openAct}</div><div class="lbl">Pont Chrónos : ${data.appUrl ? 'lié' : 'à configurer'}</div></div>
        </div>

        <details class="card bp-cfg" ${!data.appUrl ? 'open' : ''}>
          <summary>Pont vers l'application Chrónos (${data.appUrl ? 'LIÉ' : 'À CONFIGURER'})</summary>
          <div style="padding-top:10px;display:flex;gap:8px;flex-wrap:wrap">
            <input id="ch-url" value="${esc(data.appUrl || '')}" placeholder="URL de l'app Chrónos (ex: http://localhost:3000 ou https://...)" class="crt-in" style="flex:2;min-width:220px">
            <input id="ch-api" value="${esc(data.apiEndpoint || '')}" placeholder="Endpoint API JSON Chrónos (optionnel)" class="crt-in" style="flex:2;min-width:220px">
            <button class="crt-btn" id="ch-save-link">Sauver</button>
          </div>
        </details>

        <div class="full-cols">
          <section class="card full-card">
            <h2>Sources de revenus &amp; Projets business</h2>
            <div class="full-scroll">
              ${data.streams.map(s => `
                <div class="row" style="align-items:center">
                  <div>
                    <b>${esc(s.name)}</b> <span class="tag">${esc(s.status)}</span><br>
                    <span class="lbl" style="font-size:15px">Actuel : ${fmtEur(s.actual)}/mois · Potentiel : ${fmtEur(s.potential)}/mois${s.note ? ` · ${esc(s.note)}` : ''}</span>
                  </div>
                  <button class="crt-btn crt-danger pl-del" data-del-st="${esc(s.id)}">×</button>
                </div>`).join('') || '<div class="lbl">Aucune source ajoutée.</div>'}
            </div>
            <div class="pl-url-form" style="margin-top:10px">
              <div class="lbl" style="font-size:16px">Ajouter un projet / levier business</div>
              <input id="ch-st-name" placeholder="Nom (ex: Micro-SaaS, Ventes jeu, Affiliation...)" class="crt-in">
              <div style="display:flex;gap:8px">
                <input id="ch-st-act" type="number" placeholder="Actuel (€/m)" class="crt-in">
                <input id="ch-st-pot" type="number" placeholder="Potentiel (€/m)" class="crt-in">
                <select id="ch-st-stat" class="crt-in" style="width:auto">
                  <option value="idée">Idée</option>
                  <option value="en cours" selected>En cours</option>
                  <option value="actif">Actif</option>
                </select>
              </div>
              <input id="ch-st-note" placeholder="Note / stratégie (optionnel)" class="crt-in">
              <button class="crt-btn" id="ch-st-add">+ Ajouter projet business</button>
            </div>
          </section>

          <section class="card full-card">
            <h2>Actions business prioritaires</h2>
            <div class="full-scroll">
              ${data.actions.map(a => `
                <div class="row ${a.done ? 'ev-done' : ''}" style="align-items:center">
                  <label class="crt-check" style="margin:0;flex:1">
                    <input type="checkbox" data-tog-ac="${esc(a.id)}" ${a.done ? 'checked' : ''}>
                    <span class="cal-ev-txt">${esc(a.title)} <span class="tag">${esc(a.tag || 'business')}</span></span>
                  </label>
                  <button class="crt-btn crt-danger pl-del" data-del-ac="${esc(a.id)}">×</button>
                </div>`).join('') || '<div class="lbl">Aucune action en attente.</div>'}
            </div>
            <div class="pl-url-form" style="margin-top:10px">
              <div class="lbl" style="font-size:16px">Nouvelle action</div>
              <div style="display:flex;gap:8px">
                <input id="ch-ac-title" placeholder="Ex: Lancer page de vente, analyser niche..." class="crt-in" style="flex:1">
                <button class="crt-btn" id="ch-ac-add">+</button>
              </div>
            </div>
          </section>
        </div>
      </div>`;

    root.querySelector('[data-go-compta]').onclick = () => { const b = document.querySelector('nav button[data-view="compta"]'); if (b) b.click(); };
    root.querySelector('#ch-save-link').onclick = async () => {
      data.appUrl = root.querySelector('#ch-url').value.trim();
      data.apiEndpoint = root.querySelector('#ch-api').value.trim();
      const ok = await saveData();
      statusMsg = ok ? '[LIEN CHRÓNOS ENREGISTRÉ & SYNCHRONISÉ]' : '[ENREGISTRÉ EN LOCAL]';
      drawChronos(root);
    };
    root.querySelector('#ch-st-add').onclick = async () => {
      const name = root.querySelector('#ch-st-name').value.trim(); if (!name) return;
      const actual = parseFloat(root.querySelector('#ch-st-act').value) || 0;
      const potential = parseFloat(root.querySelector('#ch-st-pot').value) || 0;
      const status = root.querySelector('#ch-st-stat').value;
      const note = root.querySelector('#ch-st-note').value.trim();
      data.streams.unshift({ id: `st-${Date.now()}`, name, status, potential, actual, note });
      const ok = await saveData();
      statusMsg = ok ? '[PROJET BUSINESS AJOUTÉ & SYNCHRONISÉ]' : '[AJOUTÉ EN LOCAL]';
      drawChronos(root);
    };
    root.querySelectorAll('[data-del-st]').forEach(b => b.onclick = async () => {
      data.streams = data.streams.filter(x => x.id !== b.dataset.delSt);
      await saveData(); drawChronos(root);
    });
    root.querySelector('#ch-ac-add').onclick = async () => {
      const title = root.querySelector('#ch-ac-title').value.trim(); if (!title) return;
      data.actions.unshift({ id: `ac-${Date.now()}`, title, done: false, tag: 'business' });
      await saveData(); drawChronos(root);
    };
    root.querySelectorAll('[data-tog-ac]').forEach(cb => cb.onchange = async () => {
      const a = data.actions.find(x => x.id === cb.dataset.togAc);
      if (a) { a.done = cb.checked; drawChronos(root); await saveData(); }
    });
    root.querySelectorAll('[data-del-ac]').forEach(b => b.onclick = async () => {
      data.actions = data.actions.filter(x => x.id !== b.dataset.delAc);
      await saveData(); drawChronos(root);
    });
  }

  function renderChronos(root) {
    drawChronos(root);
    if (!loadedOnce) { loadedOnce = true; syncFromCloud(root); }
  }

  window.renderChronos = renderChronos;
})();
