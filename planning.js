// Section Planning : calendrier interactif mensuel + tâches datées, synchronisé PC ↔ Mobile via Supabase cortex_settings.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey', LS_PLAN = 'cortex.planning';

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

  function readLocal() {
    try { const d = JSON.parse(localStorage.getItem(LS_PLAN) || 'null'); if (Array.isArray(d)) return d; } catch {}
    return [];
  }
  async function loadEvents() {
    const raw = await cloudGet('planning');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) { localStorage.setItem(LS_PLAN, JSON.stringify(parsed)); return { events: parsed, synced: true }; }
      } catch {}
    }
    return { events: readLocal(), synced: false };
  }
  async function saveEvents(events) {
    localStorage.setItem(LS_PLAN, JSON.stringify(events));
    return cloudSet('planning', JSON.stringify(events));
  }

  function getRenewalsForMonth(year, month) {
    try {
      const cp = JSON.parse(localStorage.getItem('cortex.compta') || 'null');
      if (!cp || !Array.isArray(cp.subscriptions)) return [];
      const dim = new Date(year, month + 1, 0).getDate();
      return cp.subscriptions.map(s => {
        const day = Math.min(Math.max(1, Number(s.renewalDay) || 1), dim);
        return { date: fmtISO(year, month, day), title: `Renouv. ${s.name}`, time: '', tag: 'compta', renewal: true };
      });
    } catch { return []; }
  }

  const fmtISO = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const todayObj = new Date();
  const todayISO = fmtISO(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
  let viewY = todayObj.getFullYear(), viewM = todayObj.getMonth(), selectedDate = todayISO, statusMsg = '';

  const TAGS = ['gamedev', 'musique', 'sport', 'perso', 'compta'];
  const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

  async function renderPlanning(root) {
    root.innerHTML = `<div class="lf-load">Chargement du planning…</div>`;
    const { events, synced } = await loadEvents();
    const renewals = getRenewalsForMonth(viewY, viewM);
    const allMonth = [...events, ...renewals];

    // Construction de la grille mensuelle (semaine commence Lundi)
    const first = new Date(viewY, viewM, 1);
    const startOffset = (first.getDay() + 6) % 7; // 0 = Lun ... 6 = Dim
    const daysInMonth = new Date(viewY, viewM + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < startOffset; i++) cells.push('');
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = fmtISO(viewY, viewM, d);
      const dayEvs = allMonth.filter(e => e.date === iso);
      const openCount = dayEvs.filter(e => !e.done).length;
      const cls = ['cal-cell', iso === todayISO ? 'today' : '', iso === selectedDate ? 'sel' : ''].filter(Boolean).join(' ');
      const dots = dayEvs.slice(0, 3).map(e => `<i class="cal-dot ${e.renewal ? 'ren' : e.done ? 'done' : ''}"></i>`).join('');
      cells.push(`<button class="${cls}" data-day="${iso}"><span class="cal-num">${d}</span>${dayEvs.length ? `<span class="cal-dots">${dots}${dayEvs.length > 3 ? `+${dayEvs.length - 3}` : ''}</span>` : ''}${openCount ? `<span class="cal-cnt">${openCount}</span>` : ''}</button>`);
    }

    const selEvents = allMonth.filter(e => e.date === selectedDate).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const selLabel = new Date(selectedDate + 'T00:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    // Prochains évènements (14 jours)
    const end14 = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate() + 14);
    const endISO = fmtISO(end14.getFullYear(), end14.getMonth(), end14.getDate());
    const upcoming = [...events, ...renewals]
      .filter(e => e.date >= todayISO && e.date <= endISO && !e.done)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      .slice(0, 8);

    root.innerHTML = `
      <div class="pl-head-row">
        <div>
          <h1>Planning</h1>
          <p class="sub" style="margin-bottom:6px">Calendrier &amp; tâches datées · ${synced ? '<span class="badge reel">sync cloud</span>' : '<span class="badge demo">local</span>'}</p>
        </div>
        <div class="cal-nav">
          <button class="crt-btn" id="cal-prev">◀</button>
          <span class="cal-title">${MONTHS[viewM]} ${viewY}</span>
          <button class="crt-btn" id="cal-next">▶</button>
          <button class="crt-btn" id="cal-today">Aujourd'hui</button>
        </div>
      </div>

      ${statusMsg ? `<div class="advice">${esc(statusMsg)}</div>` : ''}

      <section class="card" style="margin-bottom:14px">
        <h2>${MONTHS[viewM]} ${viewY}</h2>
        <div class="cal-grid cal-head">${DAYS.map(d => `<div>${d}</div>`).join('')}</div>
        <div class="cal-grid">${cells.join('')}</div>
      </section>

      <div class="grid">
        <section class="card">
          <h2>${esc(selLabel)}</h2>
          <div id="cal-day-list">
            ${selEvents.length ? selEvents.map(e => e.renewal ? `
              <div class="row cal-ev-row">
                <span><span class="tag">compta</span> ${esc(e.title)}</span>
                <span class="lbl" style="font-size:15px">auto</span>
              </div>` : `
              <div class="row cal-ev-row ${e.done ? 'ev-done' : ''}">
                <label class="crt-check" style="margin:0;flex:1;min-width:0">
                  <input type="checkbox" data-tog="${esc(e.id)}" ${e.done ? 'checked' : ''}>
                  <span class="cal-ev-txt">${e.time ? `<b>${esc(e.time)}</b> ` : ''}${esc(e.title)} <span class="tag">${esc(e.tag || 'perso')}</span>${e.note ? `<br><small class="lbl" style="font-size:15px">${esc(e.note)}</small>` : ''}</span>
                </label>
                <button class="crt-btn crt-danger pl-del" data-del="${esc(e.id)}">×</button>
              </div>`).join('') : '<div class="lbl">Aucun évènement prévu ce jour.</div>'}
          </div>
          <div class="pl-url-form" style="margin-top:10px">
            <div class="lbl" style="font-size:16px">Ajouter un évènement le ${esc(selectedDate)}</div>
            <input id="ev-title" placeholder="Titre (ex: Session Middle-Perfect...)" class="crt-in">
            <div style="display:flex;gap:8px">
              <input id="ev-time" type="time" class="crt-in" style="width:130px">
              <select id="ev-tag" class="crt-in" style="flex:1">${TAGS.map(t => `<option value="${t}">#${t}</option>`).join('')}</select>
            </div>
            <input id="ev-note" placeholder="Note (optionnel)" class="crt-in">
            <button class="crt-btn" id="ev-add">+ Ajouter au calendrier</button>
          </div>
        </section>

        <section class="card">
          <h2>Prochains 14 jours</h2>
          ${upcoming.length ? upcoming.map(e => `
            <div class="row cal-up-row" data-jump="${esc(e.date)}" style="cursor:pointer">
              <span>${esc(e.title)}<br><span class="tag">${esc(e.tag || 'perso')}</span></span>
              <span class="lbl" style="text-align:right;white-space:nowrap">${esc(e.date.slice(5))}${e.time ? `<br>${esc(e.time)}` : ''}</span>
            </div>`).join('') : '<div class="lbl">Rien de prévu dans les 14 prochains jours.</div>'}
        </section>
      </div>`;

    root.querySelector('#cal-prev').onclick = () => { viewM--; if (viewM < 0) { viewM = 11; viewY--; } renderPlanning(root); };
    root.querySelector('#cal-next').onclick = () => { viewM++; if (viewM > 11) { viewM = 0; viewY++; } renderPlanning(root); };
    root.querySelector('#cal-today').onclick = () => { viewY = todayObj.getFullYear(); viewM = todayObj.getMonth(); selectedDate = todayISO; renderPlanning(root); };
    root.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { selectedDate = b.dataset.day; renderPlanning(root); });
    root.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => {
      selectedDate = b.dataset.jump;
      const [y, m] = selectedDate.split('-').map(Number);
      viewY = y; viewM = m - 1;
      renderPlanning(root);
    });
    root.querySelector('#ev-add').onclick = async () => {
      const title = root.querySelector('#ev-title').value.trim();
      if (!title) return;
      const time = root.querySelector('#ev-time').value;
      const tag = root.querySelector('#ev-tag').value;
      const note = root.querySelector('#ev-note').value.trim();
      events.push({ id: `ev-${Date.now()}`, date: selectedDate, time, title, tag, note, done: false });
      const ok = await saveEvents(events);
      statusMsg = ok ? '[ÉVÈNEMENT AJOUTÉ & SYNCHRONISÉ]' : '[ÉVÈNEMENT AJOUTÉ EN LOCAL]';
      renderPlanning(root);
    };
    root.querySelectorAll('[data-tog]').forEach(cb => cb.onchange = async () => {
      const ev = events.find(x => x.id === cb.dataset.tog);
      if (ev) { ev.done = cb.checked; await saveEvents(events); renderPlanning(root); }
    });
    root.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const next = events.filter(x => x.id !== b.dataset.del);
      const ok = await saveEvents(next);
      statusMsg = ok ? '[ÉVÈNEMENT SUPPRIMÉ & SYNCHRONISÉ]' : '[SUPPRIMÉ EN LOCAL]';
      renderPlanning(root);
    });
  }

  window.renderPlanning = renderPlanning;
})();
