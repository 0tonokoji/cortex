// Rapports quotidiens Chrónos (Marché global + Niches LEGO) intégrés dans Accueil.
// Historique persistant jour après jour (Supabase cortex_settings + cache localStorage).
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey', LS_REP = 'cortex.chronosReports';
  const LS_GEM_KEY = 'cortex.geminiKey', LS_GEM_MODEL = 'cortex.geminiModel';
  const KRONOS_URL = 'http://localhost:3000';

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

  const todayISO = () => new Date().toISOString().slice(0, 10);
  const readLocal = () => { try { const d = JSON.parse(localStorage.getItem(LS_REP) || '[]'); return Array.isArray(d) ? d : []; } catch { return []; } };

  let reports = readLocal(); // [{ date, generatedAt, source, summary, niches, globalDeals, legoDeals }]
  let selectedDate = reports[0]?.date || '';
  let generating = false, msg = '', cloudSynced = false, autoCheckedDate = '';

  async function saveReports() {
    reports.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    reports = reports.slice(0, 60);
    localStorage.setItem(LS_REP, JSON.stringify(reports));
    await cloudSet('chronos_reports', JSON.stringify(reports));
  }

  async function summarizeWithGemini(raw) {
    const key = (localStorage.getItem(LS_GEM_KEY) || '').trim();
    if (!key) return '';
    const model = (localStorage.getItem(LS_GEM_MODEL) || 'gemini-3.5-flash-lite').trim();
    const prompt = `Tu es Chrónos, analyste marché eBay/arbitrage. Résume en 3 phrases concises en français (sans markdown lourd) le rapport du ${raw.date} :
Niches scannées : ${JSON.stringify(raw.niches)}
Top global : ${JSON.stringify(raw.globalDeals.slice(0, 3).map(d => ({ n: d.niche, p: d.totalPrice, m: d.marketMedian, net: d.netProfit })))}
Top LEGO : ${JSON.stringify(raw.legoDeals.slice(0, 3).map(d => ({ n: d.niche, p: d.totalPrice, m: d.marketMedian, net: d.netProfit })))}
Donne 1 constat marché global, 1 constat LEGO et 1 conseil d'achat prioritaire.`;
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
      });
      if (!r.ok) return '';
      const j = await r.json();
      return (j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '').trim();
    } catch { return ''; }
  }

  function buildFallbackSummary(raw) {
    const gTop = raw.globalDeals[0], lTop = raw.legoDeals[0];
    const parts = [];
    if (gTop) parts.push(`Marché global : meilleure opportunité sur ${gTop.niche} à ${gTop.totalPrice.toFixed(0)} € (médiane ${gTop.marketMedian.toFixed(0)} €, net estimé +${gTop.netProfit.toFixed(2)} €).`);
    else parts.push('Marché global : aucune pépite nette ≥ 8 € détectée sur ce scan.');
    if (lTop) parts.push(`Niches LEGO : top deal sur ${lTop.niche} à ${lTop.totalPrice.toFixed(0)} € (net estimé +${lTop.netProfit.toFixed(2)} €, ROI ${lTop.roi} %).`);
    else parts.push('Niches LEGO : marché stable, surveille les lots Star Wars / Technic.');
    return parts.join(' ');
  }

  async function generateTodayReport(root, silent = false) {
    if (generating) return;
    generating = true;
    if (!silent) { msg = '[SCAN MARCHÉ GLOBAL + NICHES LEGO EN COURS (KRONOS)...]'; drawReports(root); }
    try {
      const r = await fetch(`${KRONOS_URL}/api/cortex/daily-report`);
      if (!r.ok) throw new Error(`KRONOS HTTP ${r.status}`);
      const raw = await r.json();
      const aiSummary = await summarizeWithGemini(raw);
      const rep = {
        date: raw.date || todayISO(),
        generatedAt: raw.generatedAt || new Date().toISOString(),
        source: 'kronos_live',
        summary: aiSummary || buildFallbackSummary(raw),
        niches: raw.niches || [],
        globalDeals: raw.globalDeals || [],
        legoDeals: raw.legoDeals || []
      };
      reports = reports.filter(x => x.date !== rep.date);
      reports.unshift(rep);
      selectedDate = rep.date;
      await saveReports();
      msg = `[RAPPORT DU ${rep.date} GÉNÉRÉ (${rep.globalDeals.length} global · ${rep.legoDeals.length} LEGO)]`;
    } catch (e) {
      if (!silent) msg = `[KRONOS NON JOIGNABLE (${e.message}) — lance Lancer-KRONOS.bat sur ton PC pour scanner eBay en direct]`;
    } finally {
      generating = false;
      if (root && root.isConnected) drawReports(root);
    }
  }

  const fmtEur = n => `${Number(n || 0).toFixed(2).replace('.', ',')} €`;
  const dealRow = d => `
    <div class="row rp-deal">
      ${d.imageUrl ? `<img class="rp-thumb" src="${esc(d.imageUrl)}" alt="">` : '<div class="rp-thumb ch-noimg">€</div>'}
      <div class="rp-dinfo">
        <div class="ch-title"><b>${esc(d.title)}</b></div>
        <div class="lbl" style="font-size:15px"><span class="tag">${esc(d.niche)}</span> · Achat <b>${fmtEur(d.totalPrice)}</b> (méd. ${fmtEur(d.marketMedian)}) · Net <b style="color:var(--g)">+${fmtEur(d.netProfit)}</b> (${d.roi} %)</div>
      </div>
      <div class="rp-dact">
        ${d.itemUrl ? `<a class="crt-btn ch-sm" href="${esc(d.itemUrl)}" target="_blank" rel="noopener">eBay ↗</a>` : ''}
        <a class="crt-btn ch-sm" href="${KRONOS_URL}" target="_blank" rel="noopener" title="Ouvrir dans KRONOS">KRONOS</a>
      </div>
    </div>`;

  function drawReports(root) {
    if (!root) return;
    const cur = reports.find(r => r.date === selectedDate) || reports[0] || null;
    if (cur) selectedDate = cur.date;

    root.innerHTML = `
      <div class="rp-head">
        <div class="lbl" style="font-size:16px">Analyse quotidienne · Marché global &amp; Niches LEGO (${reports.length} rapport${reports.length > 1 ? 's' : ''} archivé${reports.length > 1 ? 's' : ''})</div>
        <div class="chat-actions">
          <button class="crt-btn ch-sm" id="rp-gen" ${generating ? 'disabled' : ''}>${generating ? 'Scan…' : '✦ Rapport du jour'}</button>
          <button class="crt-btn ch-sm" id="rp-go-chr">↗ Chrónos</button>
        </div>
      </div>
      ${msg ? `<div class="advice" style="margin-bottom:8px;font-size:17px">${esc(msg)}</div>` : ''}
      <div class="rp-layout">
        <div class="rp-hist">
          <div class="lbl" style="font-size:15px;margin-bottom:4px">Historique</div>
          ${reports.length ? reports.map(r => `
            <button class="rp-day ${r.date === selectedDate ? 'on' : ''}" data-rdate="${esc(r.date)}">
              <b>${esc(r.date)}</b>
              <span>${(r.legoDeals?.length || 0) + (r.globalDeals?.length || 0)} deals</span>
            </button>`).join('') : '<div class="lbl" style="font-size:15px">Aucun rapport.<br>Clique sur ✦ Rapport du jour.</div>'}
        </div>
        <div class="rp-body">
          ${cur ? `
            <div class="advice" style="margin-bottom:8px;font-size:17px">${esc(cur.summary)}</div>
            <div class="rp-cols">
              <div>
                <div class="lbl" style="font-size:16px;color:#4de1ff;margin-bottom:4px">◆ Niches LEGO (${cur.legoDeals?.length || 0})</div>
                ${(cur.legoDeals || []).map(dealRow).join('') || '<div class="lbl" style="font-size:15px">Aucune pépite LEGO sur ce scan.</div>'}
              </div>
              <div>
                <div class="lbl" style="font-size:16px;color:var(--g);margin-bottom:4px">◆ Marché Global (${cur.globalDeals?.length || 0})</div>
                ${(cur.globalDeals || []).map(dealRow).join('') || '<div class="lbl" style="font-size:15px">Aucune pépite globale sur ce scan.</div>'}
              </div>
            </div>
          ` : '<div class="lbl" style="font-size:16px">Lance <b>Lancer-KRONOS.bat</b> puis clique sur <b>✦ Rapport du jour</b> pour générer ta première analyse quotidienne (marché global + LEGO Star Wars / Technic / Harry Potter / Icons).</div>'}
        </div>
      </div>`;

    root.querySelector('#rp-gen').onclick = () => generateTodayReport(root, false);
    root.querySelector('#rp-go-chr').onclick = () => document.querySelector('nav button[data-view="chronos"]')?.click();
    root.querySelectorAll('[data-rdate]').forEach(b => b.onclick = () => { selectedDate = b.dataset.rdate; drawReports(root); });
  }

  async function mountHomeReports(root) {
    if (!root) return;
    drawReports(root);
    if (!cloudSynced) {
      cloudSynced = true;
      const raw = await cloudGet('chronos_reports');
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length) {
            reports = parsed;
            localStorage.setItem(LS_REP, JSON.stringify(parsed));
            if (root.isConnected) drawReports(root);
          }
        } catch {}
      }
    }
    // Génération automatique quotidienne (1 fois par jour si KRONOS tourne en local)
    const today = todayISO();
    if (autoCheckedDate !== today) {
      autoCheckedDate = today;
      if (!reports.some(r => r.date === today)) {
        generateTodayReport(root, true);
      }
    }
  }

  window.mountHomeReports = mountHomeReports;
})();
