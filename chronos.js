// Section Chrónos (KRONOS / market-analyzer) : suivi achat-revente eBay, capital investi,
// profits nets estimés & réalisés, dates d'arrivée estimées (liées au Planning) et liaison Compta.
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

  // Calcul identique à KRONOS (frais plateforme eBay ~12 % + 0,35 € + URSSAF micro-entreprise 12,3 %)
  function itemMetrics(it) {
    const cost = Number(it.purchasePrice || 0) + Number(it.purchaseShipping || 0);
    const resale = it.status === 'vendu' && it.soldPrice != null ? Number(it.soldPrice) : Number(it.targetResalePrice || 0);
    const fees = resale > 0 ? (resale * 0.12 + 0.35) : 0;
    const urssaf = resale > 0 ? (resale * 0.123) : 0;
    const net = Math.round((resale - fees - urssaf - cost) * 100) / 100;
    const roi = cost > 0 ? Math.round((net / cost) * 100) : 0;
    return { cost, resale, fees, urssaf, net, roi };
  }

  function defaultArrival(purchasedAt) {
    const base = purchasedAt ? new Date(purchasedAt) : new Date();
    if (isNaN(base)) return '';
    const d = new Date(base.getTime() + 5 * 864e5);
    return d.toISOString().slice(0, 10);
  }

  const DEFAULT_CHRONOS = () => ({
    appUrl: 'http://localhost:3000',
    items: [
      {
        id: 'buy-v1|336955466677|0-1798209743068',
        title: 'LEGO Star Wars 75333 Obi-Wan Kenobi Jedi Starfighter avec minifigurines 7+',
        condition: 'very_good',
        purchasePrice: 37,
        purchaseShipping: 0,
        targetResalePrice: 82.64,
        currency: 'EUR',
        sourceUrl: 'https://www.ebay.fr/itm/336955466677',
        sourceImageUrl: 'https://i.ebayimg.com/images/g/bJ4AAeSwtIlrKniG/s-l225.jpg',
        purchasedAt: '2026-12-25T14:42:23.068Z',
        estimatedArrivalDate: '2026-12-30',
        status: 'en_stock',
        notes: ''
      }
    ],
    actions: [
      { id: 'ac-1', title: 'Prendre les 5 photos recommandées du LEGO 75333 dès réception', done: false, tag: 'ebay' },
      { id: 'ac-2', title: 'Publier l\'annonce eBay à 87,90 € (Meilleure offre dès 78 €)', done: false, tag: 'vente' }
    ]
  });

  function readLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(LS_CHR) || 'null');
      if (d && Array.isArray(d.items)) return d;
    } catch {}
    return DEFAULT_CHRONOS();
  }

  let data = readLocal(), isSynced = false, statusMsg = '', loadedOnce = false;

  // API globale partagée avec Compta et Planning !
  function computeSummary(d = data) {
    const items = Array.isArray(d?.items) ? d.items : [];
    let capitalInvested = 0, capitalActive = 0, estNetProfit = 0, realizedProfit = 0, soldCount = 0;
    for (const it of items) {
      const m = itemMetrics(it);
      capitalInvested += m.cost;
      if (it.status === 'vendu') {
        realizedProfit += m.net;
        soldCount++;
      } else {
        capitalActive += m.cost;
        estNetProfit += m.net;
      }
    }
    const roi = capitalInvested > 0 ? Math.round(((estNetProfit + realizedProfit) / capitalInvested) * 100) : 0;
    return {
      count: items.length,
      activeCount: items.length - soldCount,
      soldCount,
      capitalInvested: Math.round(capitalInvested * 100) / 100,
      capitalActive: Math.round(capitalActive * 100) / 100,
      estNetProfit: Math.round(estNetProfit * 100) / 100,
      realizedProfit: Math.round(realizedProfit * 100) / 100,
      roi,
      items
    };
  }
  window.getChronosSummary = () => computeSummary(readLocal());
  window.getChronosArrivals = () => {
    const items = readLocal().items || [];
    return items
      .filter(it => it.status !== 'vendu' && (it.estimatedArrivalDate || it.purchasedAt))
      .map(it => ({
        id: it.id,
        date: it.estimatedArrivalDate || defaultArrival(it.purchasedAt),
        title: `📦 Arrivée eBay : ${it.title}`,
        time: '',
        tag: 'chrónos',
        color: '#4de1ff',
        renewal: true
      }));
  };

  async function saveData() {
    localStorage.setItem(LS_CHR, JSON.stringify(data));
    const ok = await cloudSet('chronos_v2', JSON.stringify(data));
    if (ok) isSynced = true;
    return ok;
  }

  async function syncFromCloud(root) {
    const raw = await cloudGet('chronos_v2');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items)) {
          data = parsed; isSynced = true;
          localStorage.setItem(LS_CHR, JSON.stringify(parsed));
          if (root && root.isConnected) drawChronos(root);
        }
      } catch {}
    }
  }

  async function syncFromLocalKronos(root) {
    const base = (data.appUrl || 'http://localhost:3000').replace(/\/+$/, '');
    statusMsg = '[SYNCHRONISATION AVEC KRONOS (localhost:3000)...]';
    drawChronos(root);
    try {
      const r = await fetch(`${base}/api/cortex`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const incoming = Array.isArray(j.purchasedItems) ? j.purchasedItems : [];
      const byId = new Map(data.items.map(x => [x.id, x]));
      let added = 0, updated = 0;
      for (const it of incoming) {
        const prev = byId.get(it.id);
        const merged = {
          ...it,
          estimatedArrivalDate: it.estimatedArrivalDate || prev?.estimatedArrivalDate || defaultArrival(it.purchasedAt)
        };
        if (prev) { Object.assign(prev, merged); updated++; }
        else { data.items.unshift(merged); added++; }
      }
      await saveData();
      statusMsg = `[SYNC KRONOS OK : +${added} nouvel(aux) objet(s), ${updated} mis à jour · ${data.items.length} au total]`;
    } catch (e) {
      statusMsg = `[KRONOS NON JOIGNABLE (${e.message}) — lance Lancer-KRONOS.bat sur ton PC pour synchroniser]`;
    }
    if (root && root.isConnected) drawChronos(root);
  }

  const fmtEur = n => `${Number(n || 0).toFixed(2).replace('.', ',')} €`;
  const STATUS_LBL = { en_stock: 'En stock', en_ligne: 'En ligne', vendu: 'Vendu' };

  function drawChronos(root) {
    const s = computeSummary(data);
    const openAct = (data.actions || []).filter(a => !a.done).length;

    root.innerHTML = `
      <div class="page-full">
        <div class="pl-head-row">
          <div>
            <h1>Chrónos</h1>
            <p class="sub" style="margin-bottom:6px">KRONOS · Arbitrage eBay &amp; Machine à argent · ${isSynced ? '<span class="badge reel">sync cloud</span>' : '<span class="badge demo">local</span>'}</p>
          </div>
          <div class="chat-actions">
            <button class="crt-btn" id="ch-sync-local" title="Importer les achats depuis KRONOS (localhost:3000)">↻ Sync KRONOS</button>
            <a class="crt-btn" href="${esc(data.appUrl || 'http://localhost:3000')}" target="_blank" rel="noopener">↗ Ouvrir KRONOS</a>
            <button class="crt-btn" data-go-compta="1">€ Compta</button>
            <button class="crt-btn" data-go-plan="1">▣ Planning</button>
          </div>
        </div>

        ${statusMsg ? `<div class="advice">${esc(statusMsg)}</div>` : ''}

        <div class="grid">
          <div class="card"><div class="lbl">Capital investi</div><div class="big">${fmtEur(s.capitalInvested)}</div><div class="lbl">${s.activeCount} objet${s.activeCount > 1 ? 's' : ''} en cours (${fmtEur(s.capitalActive)})</div></div>
          <div class="card"><div class="lbl">Profit net estimé</div><div class="big" style="color:var(--g)">+${fmtEur(s.estNetProfit)}</div><div class="lbl">Après frais eBay + URSSAF (ROI ${s.roi} %)</div></div>
          <div class="card"><div class="lbl">Profit net réalisé</div><div class="big" style="color:#4de1ff">+${fmtEur(s.realizedProfit)}</div><div class="lbl">${s.soldCount} vente${s.soldCount > 1 ? 's' : ''} clôturée${s.soldCount > 1 ? 's' : ''}</div></div>
        </div>

        <div class="full-cols">
          <section class="card full-card">
            <h2>Objets achetés eBay (${s.count}) · Arrivées liées au Planning</h2>
            <div class="full-scroll">
              ${data.items.map(it => {
                const m = itemMetrics(it);
                const arr = it.estimatedArrivalDate || defaultArrival(it.purchasedAt);
                return `
                <div class="row ch-item">
                  ${it.sourceImageUrl ? `<img class="ch-thumb" src="${esc(it.sourceImageUrl)}" alt="">` : '<div class="ch-thumb ch-noimg">€</div>'}
                  <div class="ch-info">
                    <div class="ch-title"><b>${esc(it.title)}</b> ${it.sourceUrl ? `<a class="bp-link" href="${esc(it.sourceUrl)}" target="_blank" rel="noopener" style="font-size:15px">eBay ↗</a>` : ''}</div>
                    <div class="lbl" style="font-size:15px">Achat : <b>${fmtEur(m.cost)}</b> → Revente cible : <b>${fmtEur(m.resale)}</b> · Net estimé : <b style="color:var(--g)">+${fmtEur(m.net)}</b> (${m.roi} %)</div>
                    <div class="ch-controls">
                      <label class="lbl" style="font-size:14px">Arrivée : <input type="date" class="crt-in ch-date" data-arr="${esc(it.id)}" value="${esc(arr)}"></label>
                      <select class="crt-in ch-stat" data-st="${esc(it.id)}">
                        ${Object.entries(STATUS_LBL).map(([k, v]) => `<option value="${k}" ${it.status === k ? 'selected' : ''}>${v}</option>`).join('')}
                      </select>
                      ${it.listingKit ? `<button class="crt-btn ch-sm" data-copy-kit="${esc(it.id)}" title="Copier l'annonce optimisée KRONOS">⎘ Annonce</button>` : ''}
                      <button class="crt-btn crt-danger pl-del" data-del-it="${esc(it.id)}" title="Supprimer">×</button>
                    </div>
                  </div>
                </div>`;
              }).join('') || '<div class="lbl">Aucun objet acheté enregistré.</div>'}
            </div>
            <div class="pl-url-form" style="margin-top:10px">
              <div class="lbl" style="font-size:16px">Ajouter un achat eBay manuellement (PC ou mobile)</div>
              <input id="ch-i-title" placeholder="Nom de l'objet eBay" class="crt-in">
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <input id="ch-i-buy" type="number" step="0.01" placeholder="Achat (€)" class="crt-in" style="flex:1;min-width:90px">
                <input id="ch-i-ship" type="number" step="0.01" placeholder="Port (€)" class="crt-in" style="flex:1;min-width:80px">
                <input id="ch-i-resale" type="number" step="0.01" placeholder="Revente cible (€)" class="crt-in" style="flex:1;min-width:110px">
                <input id="ch-i-arr" type="date" value="${esc(defaultArrival())}" class="crt-in" style="width:auto" title="Date d'arrivée estimée">
              </div>
              <button class="crt-btn" id="ch-i-add">+ Ajouter achat &amp; planifier arrivée</button>
            </div>
          </section>

          <section class="card full-card">
            <h2>Actions Business (${openAct})</h2>
            <div class="full-scroll">
              ${(data.actions || []).map(a => `
                <div class="row ${a.done ? 'ev-done' : ''}" style="align-items:center">
                  <label class="crt-check" style="margin:0;flex:1">
                    <input type="checkbox" data-tog-ac="${esc(a.id)}" ${a.done ? 'checked' : ''}>
                    <span class="cal-ev-txt">${esc(a.title)} <span class="tag">${esc(a.tag || 'business')}</span></span>
                  </label>
                  <button class="crt-btn crt-danger pl-del" data-del-ac="${esc(a.id)}">×</button>
                </div>`).join('') || '<div class="lbl">Aucune action en attente.</div>'}
            </div>
            <div class="pl-url-form" style="margin-top:10px">
              <div class="lbl" style="font-size:16px">Nouvelle action Chrónos</div>
              <div style="display:flex;gap:8px">
                <input id="ch-ac-title" placeholder="Ex: Acheter cartons d'envoi, vérifier suivi colis..." class="crt-in" style="flex:1">
                <button class="crt-btn" id="ch-ac-add">+</button>
              </div>
            </div>
          </section>
        </div>
      </div>`;

    root.querySelector('[data-go-compta]').onclick = () => document.querySelector('nav button[data-view="compta"]')?.click();
    root.querySelector('[data-go-plan]').onclick = () => document.querySelector('nav button[data-view="planning"]')?.click();
    root.querySelector('#ch-sync-local').onclick = () => syncFromLocalKronos(root);

    root.querySelectorAll('[data-arr]').forEach(inp => inp.onchange = async () => {
      const it = data.items.find(x => x.id === inp.dataset.arr);
      if (it) {
        it.estimatedArrivalDate = inp.value;
        statusMsg = `[DATE D'ARRIVÉE MISE À JOUR SUR LE PLANNING : ${inp.value}]`;
        drawChronos(root);
        await saveData();
      }
    });
    root.querySelectorAll('[data-st]').forEach(sel => sel.onchange = async () => {
      const it = data.items.find(x => x.id === sel.dataset.st);
      if (!it) return;
      it.status = sel.value;
      if (sel.value === 'vendu') {
        const val = prompt('Prix de vente réel (€) ?', String(it.soldPrice ?? it.targetResalePrice ?? ''));
        if (val !== null && !isNaN(parseFloat(val))) it.soldPrice = parseFloat(val);
      }
      statusMsg = `[STATUT MIS À JOUR : ${STATUS_LBL[it.status]}]`;
      drawChronos(root);
      await saveData();
    });
    root.querySelectorAll('[data-copy-kit]').forEach(b => b.onclick = async () => {
      const it = data.items.find(x => x.id === b.dataset.copyKit);
      if (!it?.listingKit) return;
      const txt = `${it.listingKit.optimizedTitle}\n\n${it.listingKit.description}`;
      try { await navigator.clipboard.writeText(txt); statusMsg = '[ANNONCE OPTIMISÉE COPIÉE DANS LE PRESSE-PAPIERS]'; }
      catch { statusMsg = '[IMPOSSIBLE DE COPIER]'; }
      drawChronos(root);
    });
    root.querySelectorAll('[data-del-it]').forEach(b => b.onclick = async () => {
      data.items = data.items.filter(x => x.id !== b.dataset.delIt);
      drawChronos(root); await saveData();
    });
    root.querySelector('#ch-i-add').onclick = async () => {
      const title = root.querySelector('#ch-i-title').value.trim(); if (!title) return;
      const purchasePrice = parseFloat(root.querySelector('#ch-i-buy').value) || 0;
      const purchaseShipping = parseFloat(root.querySelector('#ch-i-ship').value) || 0;
      const targetResalePrice = parseFloat(root.querySelector('#ch-i-resale').value) || 0;
      const estimatedArrivalDate = root.querySelector('#ch-i-arr').value || defaultArrival();
      data.items.unshift({
        id: `buy-man-${Date.now()}`, title, condition: 'very_good', purchasePrice, purchaseShipping,
        targetResalePrice, currency: 'EUR', purchasedAt: new Date().toISOString(), estimatedArrivalDate, status: 'en_stock', notes: ''
      });
      statusMsg = `[ACHAT AJOUTÉ & ARRIVÉE PLANIFIÉE LE ${estimatedArrivalDate}]`;
      drawChronos(root);
      await saveData();
    };
    root.querySelector('#ch-ac-add').onclick = async () => {
      const title = root.querySelector('#ch-ac-title').value.trim(); if (!title) return;
      (data.actions = data.actions || []).unshift({ id: `ac-${Date.now()}`, title, done: false, tag: 'business' });
      drawChronos(root); await saveData();
    };
    root.querySelectorAll('[data-tog-ac]').forEach(cb => cb.onchange = async () => {
      const a = (data.actions || []).find(x => x.id === cb.dataset.togAc);
      if (a) { a.done = cb.checked; drawChronos(root); await saveData(); }
    });
    root.querySelectorAll('[data-del-ac]').forEach(b => b.onclick = async () => {
      data.actions = (data.actions || []).filter(x => x.id !== b.dataset.delAc);
      drawChronos(root); await saveData();
    });
  }

  function renderChronos(root) {
    drawChronos(root);
    if (!loadedOnce) { loadedOnce = true; syncFromCloud(root); }
  }

  window.renderChronos = renderChronos;
})();
