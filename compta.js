// Paramètres partagés PC ↔ Mobile (avatar + Compta) via Supabase cortex_settings + cache localStorage.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey';
  const LS_AVATAR = 'cortex.avatar', LS_COMPTA = 'cortex.compta';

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
    const cfg = sbCfg();
    if (!cfg) return null;
    try {
      const r = await fetch(`${cfg.url}/rest/v1/cortex_settings?key=eq.${encodeURIComponent(key)}&select=value,updated_at`, {
        headers: sbHeaders(cfg)
      });
      if (!r.ok) return null;
      const rows = await r.json();
      return rows && rows[0] ? rows[0] : null;
    } catch { return null; }
  }

  async function cloudSet(key, value) {
    const cfg = sbCfg();
    if (!cfg) return false;
    try {
      const r = await fetch(`${cfg.url}/rest/v1/cortex_settings`, {
        method: 'POST',
        headers: sbHeaders(cfg, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify({ key, value, updated_at: Date.now() })
      });
      return r.ok;
    } catch { return false; }
  }

  // --- API Avatar partagée (utilisée par Musique & Accueil) ---
  window.cortexAvatar = {
    getLocal: () => localStorage.getItem(LS_AVATAR) || '',
    async load() {
      const row = await cloudGet('avatar');
      if (row && row.value) {
        localStorage.setItem(LS_AVATAR, row.value);
        return row.value;
      }
      return localStorage.getItem(LS_AVATAR) || '';
    },
    async saveFile(file) {
      const dataUrl = await new Promise((res, rej) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          const size = 256, cv = document.createElement('canvas');
          cv.width = size; cv.height = size;
          const ctx = cv.getContext('2d');
          const min = Math.min(img.width, img.height);
          const sx = (img.width - min) / 2, sy = (img.height - min) / 2;
          ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
          res(cv.toDataURL('image/jpeg', 0.85));
        };
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Image invalide')); };
        img.src = url;
      });
      localStorage.setItem(LS_AVATAR, dataUrl);
      const synced = await cloudSet('avatar', dataUrl);
      return { dataUrl, synced };
    },
    async clear() {
      localStorage.removeItem(LS_AVATAR);
      await cloudSet('avatar', '');
    }
  };

  // --- Données Compta par défaut ---
  const DEFAULT_COMPTA = () => ({
    goal: { amount: 100, startMonth: '2027-01', label: 'Bénéfice net mensuel' },
    subscriptions: [
      { id: 'sub-gemini', name: 'Abonnement Gemini', price: 21.99, cycle: 'monthly', renewalDay: 22, note: 'À vérifier (tarif & jour exact)' }
    ],
    entries: [] // { id, type: 'income'|'expense', label, amount, month: '2027-01', date }
  });

  function readLocalCompta() {
    try {
      const d = JSON.parse(localStorage.getItem(LS_COMPTA) || 'null');
      if (d && d.goal && Array.isArray(d.subscriptions) && Array.isArray(d.entries)) return d;
    } catch {}
    return DEFAULT_COMPTA();
  }

  async function loadCompta() {
    const row = await cloudGet('compta');
    if (row && row.value) {
      try {
        const parsed = JSON.parse(row.value);
        if (parsed && parsed.goal) {
          localStorage.setItem(LS_COMPTA, JSON.stringify(parsed));
          return { data: parsed, synced: true };
        }
      } catch {}
    }
    return { data: readLocalCompta(), synced: false };
  }

  async function saveCompta(data) {
    localStorage.setItem(LS_COMPTA, JSON.stringify(data));
    return cloudSet('compta', JSON.stringify(data));
  }

  const fmtEur = n => `${Number(n || 0).toFixed(2).replace('.', ',')} €`;
  const monthlyCost = s => s.cycle === 'yearly' ? Number(s.price || 0) / 12 : Number(s.price || 0);

  function nextRenewalInfo(day) {
    const d = Math.max(1, Math.min(31, Number(day) || 1));
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let target = new Date(now.getFullYear(), now.getMonth(), Math.min(d, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()));
    if (target < today) {
      const m = now.getMonth() + 1, y = now.getFullYear() + (m > 11 ? 1 : 0), mm = m % 12;
      target = new Date(y, mm, Math.min(d, new Date(y, mm + 1, 0).getDate()));
    }
    const diff = Math.round((target - today) / 864e5);
    return { dateStr: target.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }), days: diff };
  }

  function daysUntilStart(ym) {
    const [y, m] = (ym || '2027-01').split('-').map(Number);
    const start = new Date(y, (m || 1) - 1, 1);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((start - today) / 864e5);
  }

  let currentMonth = new Date().toISOString().slice(0, 7);
  if (currentMonth < '2027-01') currentMonth = '2027-01';
  let statusMsg = '';

  async function renderCompta(root) {
    root.innerHTML = `<div class="lf-load">Chargement de la compta…</div>`;
    const { data, synced } = await loadCompta();
    const subTotal = data.subscriptions.reduce((a, s) => a + monthlyCost(s), 0);
    const ch = window.getChronosSummary ? window.getChronosSummary() : { capitalInvested: 0, estNetProfit: 0, realizedProfit: 0, roi: 0, count: 0 };
    const monthEntries = data.entries.filter(e => e.month === currentMonth);
    const income = monthEntries.filter(e => e.type === 'income').reduce((a, e) => a + Number(e.amount || 0), 0) + ch.realizedProfit;
    const extraExp = monthEntries.filter(e => e.type === 'expense').reduce((a, e) => a + Number(e.amount || 0), 0);
    const totalExp = subTotal + extraExp;
    const net = income - totalExp;
    const projectedNet = net + ch.estNetProfit;
    const goalAmt = Number(data.goal.amount || 100);
    const neededIncome = totalExp + goalAmt;
    const pct = Math.max(0, Math.min(100, (net / goalAmt) * 100));
    const projPct = Math.max(0, Math.min(100, (projectedNet / goalAmt) * 100));
    const startDays = daysUntilStart(data.goal.startMonth);
    const startLabel = startDays > 0 ? `Début dans J-${startDays} (${data.goal.startMonth})` : `Actif depuis ${data.goal.startMonth}`;

    root.innerHTML = `
      <div class="page-full">
      <div class="pl-head-row">
        <div>
          <h1>Compta</h1>
          <p class="sub" style="margin-bottom:6px">Abonnements, revenus &amp; objectif mensuel · ${synced ? '<span class="badge reel">sync cloud</span>' : '<span class="badge demo">local</span>'}</p>
        </div>
        <div class="cp-month">
          <label class="lbl" style="font-size:16px">Mois</label>
          <input id="cp-month" type="month" value="${esc(currentMonth)}" class="crt-in" style="width:auto">
        </div>
      </div>

      ${statusMsg ? `<div class="advice">${esc(statusMsg)}</div>` : ''}

      <div class="grid">
        <div class="card"><div class="lbl">Abonnements / mois</div><div class="big">${fmtEur(subTotal)}</div><div class="lbl">${data.subscriptions.length} actif${data.subscriptions.length > 1 ? 's' : ''}</div></div>
        <div class="card link" data-go-chr="1"><div class="lbl">Chrónos · Capital investi</div><div class="big">${fmtEur(ch.capitalInvested)}</div><div class="lbl">${ch.count} objet${ch.count > 1 ? 's' : ''} · ROI ${ch.roi} %</div></div>
        <div class="card link" data-go-chr="1"><div class="lbl">Chrónos · Profit net estimé</div><div class="big" style="color:#4de1ff">+${fmtEur(ch.estNetProfit)}</div><div class="lbl">Réalisé : +${fmtEur(ch.realizedProfit)}</div></div>
        <div class="card"><div class="lbl">Bénéfice net (${currentMonth})</div><div class="big" style="color:${net >= 0 ? 'var(--g)' : '#ff8a80'}">${net >= 0 ? '+' : ''}${fmtEur(net)}</div><div class="lbl">Avec estimé Chrónos : ${projectedNet >= 0 ? '+' : ''}${fmtEur(projectedNet)}</div></div>
      </div>

      <section class="card" style="margin-bottom:14px">
        <h2>Objectif : +${fmtEur(goalAmt)} / mois de bénéfice</h2>
        <div class="sb-usage-head"><span>${esc(startLabel)}</span><span>Réel : ${fmtEur(net)} (${pct.toFixed(0)} %) · Projeté Chrónos : ${fmtEur(projectedNet)} (${projPct.toFixed(0)} %)</span></div>
        <div class="sb-usage-bar" style="height:16px;margin-bottom:10px;position:relative"><i style="width:${Math.max(projPct, projectedNet > 0 ? 1 : 0)}%;opacity:.35;position:absolute;inset:1px auto 1px 1px"></i><i style="width:${Math.max(pct, net > 0 ? 1 : 0)}%;position:relative"></i></div>
        <div class="lbl" style="font-size:17px">Pour faire <b>${fmtEur(goalAmt)}</b> de bénéfice net avec tes abonnements, il faut <b>${fmtEur(neededIncome)}</b> de revenus. Tes objets Chrónos en stock représentent déjà <b>+${fmtEur(ch.estNetProfit)}</b> de profit net potentiel !</div>
      </section>

      <div class="full-cols">
        <section class="card full-card">
          <h2>Abonnements &amp; renouvellements</h2>
          <div id="cp-subs" class="full-scroll">
            ${data.subscriptions.map(s => {
              const r = nextRenewalInfo(s.renewalDay);
              return `<div class="row cp-sub-row">
                <div>
                  <b>${esc(s.name)}</b> <span class="tag">${s.cycle === 'yearly' ? 'annuel' : 'mensuel'}</span><br>
                  <span class="lbl" style="font-size:16px">Renouvellement : ${esc(r.dateStr)} (J-${r.days}) · ${esc(fmtEur(monthlyCost(s)))}/mois</span>
                  ${s.note ? `<div class="lbl" style="font-size:15px;color:var(--warn)">${esc(s.note)}</div>` : ''}
                </div>
                <div class="cp-sub-act">
                  <b class="cp-price">${esc(fmtEur(s.price))}</b>
                  <button class="crt-btn pl-del" data-edit-sub="${esc(s.id)}" title="Modifier">✎</button>
                  <button class="crt-btn crt-danger pl-del" data-del-sub="${esc(s.id)}" title="Supprimer">×</button>
                </div>
              </div>`;
            }).join('') || '<div class="lbl">Aucun abonnement enregistré.</div>'}
          </div>
          <div class="pl-url-form" style="margin-top:10px">
            <div class="lbl" style="font-size:16px">Ajouter / modifier un abonnement</div>
            <input id="cp-s-id" type="hidden">
            <input id="cp-s-name" placeholder="Nom (ex: Gemini, Spotify...)" class="crt-in">
            <div style="display:flex;gap:8px">
              <input id="cp-s-price" type="number" step="0.01" placeholder="Prix (€)" class="crt-in">
              <input id="cp-s-day" type="number" min="1" max="31" placeholder="Jour (1-31)" class="crt-in">
              <select id="cp-s-cycle" class="crt-in" style="width:auto">
                <option value="monthly">Mensuel</option>
                <option value="yearly">Annuel</option>
              </select>
            </div>
            <input id="cp-s-note" placeholder="Note (optionnel)" class="crt-in">
            <button class="crt-btn" id="cp-s-save">+ Enregistrer abonnement</button>
          </div>
        </section>

        <section class="card full-card">
          <h2>Mouvements · ${esc(currentMonth)}</h2>
          <div id="cp-entries" class="full-scroll">
            ${monthEntries.map(e => `
              <div class="row" style="align-items:center">
                <span>${esc(e.label)}<br><span class="lbl" style="font-size:15px">${e.type === 'income' ? '[REVENU]' : '[DÉPENSE]'} · ${esc(e.date || e.month)}</span></span>
                <div class="cp-sub-act">
                  <b style="color:${e.type === 'income' ? 'var(--g)' : '#ff8a80'}">${e.type === 'income' ? '+' : '-'}${esc(fmtEur(e.amount))}</b>
                  <button class="crt-btn crt-danger pl-del" data-del-ent="${esc(e.id)}">×</button>
                </div>
              </div>`).join('') || '<div class="lbl">Aucun revenu ou dépense saisi pour ce mois.</div>'}
          </div>
          <div class="pl-url-form" style="margin-top:10px">
            <div class="lbl" style="font-size:16px">Ajouter un revenu ou une dépense</div>
            <input id="cp-e-label" placeholder="Libellé (ex: Vente jeu, freelance...)" class="crt-in">
            <div style="display:flex;gap:8px">
              <input id="cp-e-amt" type="number" step="0.01" placeholder="Montant (€)" class="crt-in">
              <select id="cp-e-type" class="crt-in" style="width:auto">
                <option value="income">Revenu (+)</option>
                <option value="expense">Dépense (-)</option>
              </select>
            </div>
            <button class="crt-btn" id="cp-e-add">+ Ajouter</button>
          </div>
        </section>
      </div>
      </div>`;

    root.querySelector('#cp-month').onchange = e => { currentMonth = e.target.value || currentMonth; renderCompta(root); };
    root.querySelectorAll('[data-go-chr]').forEach(el => el.onclick = () => document.querySelector('nav button[data-view="chronos"]')?.click());

    root.querySelectorAll('[data-edit-sub]').forEach(b => b.onclick = () => {
      const s = data.subscriptions.find(x => x.id === b.dataset.editSub);
      if (!s) return;
      root.querySelector('#cp-s-id').value = s.id;
      root.querySelector('#cp-s-name').value = s.name;
      root.querySelector('#cp-s-price').value = s.price;
      root.querySelector('#cp-s-day').value = s.renewalDay;
      root.querySelector('#cp-s-cycle').value = s.cycle || 'monthly';
      root.querySelector('#cp-s-note').value = s.note || '';
    });

    root.querySelectorAll('[data-del-sub]').forEach(b => b.onclick = async () => {
      data.subscriptions = data.subscriptions.filter(x => x.id !== b.dataset.delSub);
      const ok = await saveCompta(data);
      statusMsg = ok ? '[ABONNEMENT SUPPRIMÉ & SYNCHRONISÉ]' : '[SUPPRIMÉ EN LOCAL]';
      renderCompta(root);
    });

    root.querySelector('#cp-s-save').onclick = async () => {
      const name = root.querySelector('#cp-s-name').value.trim();
      const price = parseFloat(root.querySelector('#cp-s-price').value);
      const day = parseInt(root.querySelector('#cp-s-day').value, 10) || 1;
      const cycle = root.querySelector('#cp-s-cycle').value;
      const note = root.querySelector('#cp-s-note').value.trim();
      const id = root.querySelector('#cp-s-id').value.trim();
      if (!name || isNaN(price)) return;
      if (id) {
        const idx = data.subscriptions.findIndex(x => x.id === id);
        if (idx >= 0) data.subscriptions[idx] = { id, name, price, cycle, renewalDay: day, note };
      } else {
        data.subscriptions.push({ id: `sub-${Date.now()}`, name, price, cycle, renewalDay: day, note });
      }
      const ok = await saveCompta(data);
      statusMsg = ok ? '[ABONNEMENT ENREGISTRÉ & SYNCHRONISÉ]' : '[ENREGISTRÉ EN LOCAL]';
      renderCompta(root);
    };

    root.querySelector('#cp-e-add').onclick = async () => {
      const label = root.querySelector('#cp-e-label').value.trim();
      const amount = parseFloat(root.querySelector('#cp-e-amt').value);
      const type = root.querySelector('#cp-e-type').value;
      if (!label || isNaN(amount)) return;
      data.entries.unshift({ id: `ent-${Date.now()}`, type, label, amount, month: currentMonth, date: new Date().toLocaleDateString('fr-FR') });
      const ok = await saveCompta(data);
      statusMsg = ok ? '[MOUVEMENT AJOUTÉ & SYNCHRONISÉ]' : '[AJOUTÉ EN LOCAL]';
      renderCompta(root);
    };

    root.querySelectorAll('[data-del-ent]').forEach(b => b.onclick = async () => {
      data.entries = data.entries.filter(x => x.id !== b.dataset.delEnt);
      const ok = await saveCompta(data);
      statusMsg = ok ? '[MOUVEMENT SUPPRIMÉ & SYNCHRONISÉ]' : '[SUPPRIMÉ EN LOCAL]';
      renderCompta(root);
    });
  }

  window.renderCompta = renderCompta;
})();
