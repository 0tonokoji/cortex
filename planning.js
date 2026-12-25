// Section Planning : calendrier interactif instantané (cache mémoire + sync Supabase en arrière-plan)
// avec couleurs personnalisées sur les évènements.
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

  // Cache en mémoire pour que le changement de jour/mois soit instantané (0 flash de chargement)
  let cachedEvents = readLocal();
  let isSynced = false;
  let fetchedOnce = false;

  async function syncFromCloud(root) {
    const raw = await cloudGet('planning');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          cachedEvents = parsed;
          isSynced = true;
          localStorage.setItem(LS_PLAN, JSON.stringify(parsed));
          if (root && root.isConnected) drawPlanning(root);
        }
      } catch {}
    }
  }

  async function saveEvents(events) {
    cachedEvents = events;
    localStorage.setItem(LS_PLAN, JSON.stringify(events));
    const ok = await cloudSet('planning', JSON.stringify(events));
    if (ok) isSynced = true;
    return ok;
  }

  function getRenewalsForMonth(year, month) {
    try {
      const cp = JSON.parse(localStorage.getItem('cortex.compta') || 'null');
      if (!cp || !Array.isArray(cp.subscriptions)) return [];
      const dim = new Date(year, month + 1, 0).getDate();
      return cp.subscriptions.map(s => {
        const day = Math.min(Math.max(1, Number(s.renewalDay) || 1), dim);
        return { date: fmtISO(year, month, day), title: `Renouv. ${s.name}`, time: '', tag: 'compta', color: '#f0d86a', renewal: true };
      });
    } catch { return []; }
  }

  const fmtISO = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const todayObj = new Date();
  const todayISO = fmtISO(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
  let viewY = todayObj.getFullYear(), viewM = todayObj.getMonth(), selectedDate = todayISO, statusMsg = '';
  let pickedColor = '#3df08a';
  let editingId = '';

  const TAGS = ['gamedev', 'musique', 'sport', 'perso', 'compta'];
  const COLORS = [
    { hex: '#3df08a', label: 'Vert' },
    { hex: '#4de1ff', label: 'Cyan' },
    { hex: '#f0d86a', label: 'Jaune' },
    { hex: '#ff9e5e', label: 'Orange' },
    { hex: '#ff6ea8', label: 'Rose' },
    { hex: '#ff6b6b', label: 'Rouge' },
    { hex: '#b78bfa', label: 'Violet' }
  ];
  const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

  function drawPlanning(root) {
    const events = cachedEvents;
    const renewals = getRenewalsForMonth(viewY, viewM);
    const arrivals = window.getChronosArrivals ? window.getChronosArrivals() : [];
    const allMonth = [...events, ...renewals, ...arrivals];

    // Construction de la grille mensuelle (semaine commence Lundi)
    const first = new Date(viewY, viewM, 1);
    const startOffset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(viewY, viewM + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < startOffset; i++) cells.push('');
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = fmtISO(viewY, viewM, d);
      const dayEvs = allMonth.filter(e => e.date === iso);
      const openCount = dayEvs.filter(e => !e.done).length;
      const cls = ['cal-cell', iso === todayISO ? 'today' : '', iso === selectedDate ? 'sel' : ''].filter(Boolean).join(' ');
      const dots = dayEvs.slice(0, 4).map(e => {
        const col = e.done ? '#157a40' : (e.color || '#3df08a');
        return `<i class="cal-dot" style="background:${col}"></i>`;
      }).join('');
      const pills = dayEvs.slice(0, 2).map(e => {
        const col = e.done ? '#157a40' : (e.color || '#3df08a');
        return `<span class="cal-pill" style="border-left-color:${col}">${esc(e.title)}</span>`;
      }).join('');
      cells.push(`<button class="${cls}" data-day="${iso}"><span class="cal-num">${d}</span>${pills ? `<span class="cal-pills">${pills}</span>` : ''}${dayEvs.length ? `<span class="cal-dots">${dots}${dayEvs.length > 4 ? `+${dayEvs.length - 4}` : ''}</span>` : ''}${openCount ? `<span class="cal-cnt">${openCount}</span>` : ''}</button>`);
    }

    const selEvents = allMonth.filter(e => e.date === selectedDate).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const selLabel = new Date(selectedDate + 'T00:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    const end14 = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate() + 14);
    const endISO = fmtISO(end14.getFullYear(), end14.getMonth(), end14.getDate());
    const upcoming = [...events, ...renewals, ...arrivals]
      .filter(e => e.date >= todayISO && e.date <= endISO && !e.done)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      .slice(0, 8);

    root.innerHTML = `
      <div class="pl-head-row">
        <div>
          <h1>Planning</h1>
          <p class="sub" style="margin-bottom:6px">Calendrier &amp; tâches datées · ${isSynced ? '<span class="badge reel">sync cloud</span>' : '<span class="badge demo">local</span>'}</p>
        </div>
        <div class="cal-nav">
          <button class="crt-btn" id="cal-prev">◀</button>
          <span class="cal-title">${MONTHS[viewM]} ${viewY}</span>
          <button class="crt-btn" id="cal-next">▶</button>
          <button class="crt-btn" id="cal-today">Aujourd'hui</button>
        </div>
      </div>

      ${statusMsg ? `<div class="advice">${esc(statusMsg)}</div>` : ''}

      <div class="plan-shell">
        <section class="card plan-cal-card">
          <h2>${MONTHS[viewM]} ${viewY}</h2>
          <div class="cal-grid cal-head">${DAYS.map(d => `<div>${d}</div>`).join('')}</div>
          <div class="cal-grid cal-body">${cells.join('')}</div>
        </section>

        <div class="plan-side">
          <section class="card plan-day-card">
            <h2>${esc(selLabel)}</h2>
            <div id="cal-day-list" class="full-scroll">
              ${selEvents.length ? selEvents.map(e => {
                const col = e.color || '#3df08a';
                if (e.renewal) return `
                  <div class="row cal-ev-row" style="border-left:4px solid ${col};padding-left:8px">
                    <span><span class="tag" style="color:${col}">compta</span> ${esc(e.title)}</span>
                    <span class="lbl" style="font-size:15px">auto</span>
                  </div>`;
                return `
                  <div class="row cal-ev-row ${e.done ? 'ev-done' : ''}" style="border-left:4px solid ${col};padding-left:8px">
                    <label class="crt-check" style="margin:0;flex:1;min-width:0">
                      <input type="checkbox" data-tog="${esc(e.id)}" ${e.done ? 'checked' : ''}>
                      <span class="cal-ev-txt">${e.time ? `<b style="color:${col}">${esc(e.time)}</b> ` : ''}${esc(e.title)} <span class="tag" style="color:${col}">${esc(e.tag || 'perso')}</span>${e.note ? `<br><small class="lbl" style="font-size:15px">${esc(e.note)}</small>` : ''}</span>
                    </label>
                    <button class="crt-btn pl-del" data-edit="${esc(e.id)}" title="Modifier">✎</button>
                    <button class="crt-btn crt-danger pl-del" data-del="${esc(e.id)}">×</button>
                  </div>`;
              }).join('') : '<div class="lbl">Aucun évènement prévu ce jour.</div>'}
            </div>
            <div class="pl-url-form" style="margin-top:10px">
              <div class="lbl" style="font-size:16px" id="ev-form-lbl">${editingId ? 'Modifier l\'évènement' : `Ajouter un évènement le ${esc(selectedDate)}`}</div>
              <input id="ev-title" placeholder="Titre (ex: Session Middle-Perfect...)" class="crt-in">
              <div style="display:flex;gap:8px">
                <input id="ev-time" type="time" class="crt-in" style="width:130px">
                <select id="ev-tag" class="crt-in" style="flex:1">${TAGS.map(t => `<option value="${t}">#${t}</option>`).join('')}</select>
              </div>
              <div class="cal-colors">
                <span class="lbl" style="font-size:16px">Couleur :</span>
                ${COLORS.map(c => `<button type="button" class="cal-swatch ${pickedColor === c.hex ? 'on' : ''}" data-col="${c.hex}" title="${c.label}" style="background:${c.hex}"></button>`).join('')}
              </div>
              <input id="ev-note" placeholder="Note (optionnel)" class="crt-in">
              <div style="display:flex;gap:8px">
                <button class="crt-btn" id="ev-add" style="flex:1">${editingId ? 'Mettre à jour' : '+ Ajouter au calendrier'}</button>
                <button class="crt-btn" id="ev-cancel" ${editingId ? '' : 'hidden'}>Annuler</button>
              </div>
            </div>
          </section>

          <section class="card plan-up-card">
            <h2>Prochains 14 jours</h2>
            <div class="full-scroll">
              ${upcoming.length ? upcoming.map(e => {
                const col = e.color || '#3df08a';
                return `
                  <div class="row cal-up-row" data-jump="${esc(e.date)}" style="cursor:pointer;border-left:4px solid ${col};padding-left:8px">
                    <span>${esc(e.title)}<br><span class="tag" style="color:${col}">${esc(e.tag || 'perso')}</span></span>
                    <span class="lbl" style="text-align:right;white-space:nowrap">${esc(e.date.slice(5))}${e.time ? `<br>${esc(e.time)}` : ''}</span>
                  </div>`;
              }).join('') : '<div class="lbl">Rien de prévu dans les 14 prochains jours.</div>'}
            </div>
          </section>
        </div>
      </div>`;

    root.querySelector('#cal-prev').onclick = () => { viewM--; if (viewM < 0) { viewM = 11; viewY--; } statusMsg = ''; drawPlanning(root); };
    root.querySelector('#cal-next').onclick = () => { viewM++; if (viewM > 11) { viewM = 0; viewY++; } statusMsg = ''; drawPlanning(root); };
    root.querySelector('#cal-today').onclick = () => { viewY = todayObj.getFullYear(); viewM = todayObj.getMonth(); selectedDate = todayISO; statusMsg = ''; drawPlanning(root); };
    root.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { selectedDate = b.dataset.day; statusMsg = ''; drawPlanning(root); });
    root.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => {
      selectedDate = b.dataset.jump;
      const [y, m] = selectedDate.split('-').map(Number);
      viewY = y; viewM = m - 1; statusMsg = '';
      drawPlanning(root);
    });
    root.querySelectorAll('[data-col]').forEach(b => b.onclick = () => {
      pickedColor = b.dataset.col;
      root.querySelectorAll('[data-col]').forEach(x => x.classList.toggle('on', x.dataset.col === pickedColor));
    });
    const fillEditForm = ev => {
      root.querySelector('#ev-form-lbl').textContent = `Modifier : ${ev.title}`;
      root.querySelector('#ev-title').value = ev.title || '';
      root.querySelector('#ev-time').value = ev.time || '';
      root.querySelector('#ev-tag').value = ev.tag || 'perso';
      root.querySelector('#ev-note').value = ev.note || '';
      pickedColor = ev.color || '#3df08a';
      root.querySelectorAll('[data-col]').forEach(x => x.classList.toggle('on', x.dataset.col === pickedColor));
      root.querySelector('#ev-add').textContent = 'Mettre à jour';
      root.querySelector('#ev-cancel').hidden = false;
      root.querySelector('#ev-title').focus();
    };
    if (editingId) {
      const cur = cachedEvents.find(x => x.id === editingId);
      if (cur) fillEditForm(cur);
      else editingId = '';
    }
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      const ev = cachedEvents.find(x => x.id === b.dataset.edit);
      if (!ev) return;
      editingId = ev.id;
      fillEditForm(ev);
    });
    root.querySelector('#ev-cancel').onclick = () => {
      editingId = '';
      drawPlanning(root);
    };
    root.querySelector('#ev-add').onclick = async () => {
      const title = root.querySelector('#ev-title').value.trim();
      if (!title) return;
      const time = root.querySelector('#ev-time').value;
      const tag = root.querySelector('#ev-tag').value;
      const note = root.querySelector('#ev-note').value.trim();
      let next, labelOk;
      if (editingId) {
        next = cachedEvents.map(x => x.id === editingId ? { ...x, title, time, tag, note, color: pickedColor } : x);
        labelOk = '[ÉVÈNEMENT MODIFIÉ & SYNCHRONISÉ]';
        editingId = '';
      } else {
        next = [...cachedEvents, { id: `ev-${Date.now()}`, date: selectedDate, time, title, tag, note, color: pickedColor, done: false }];
        labelOk = '[ÉVÈNEMENT AJOUTÉ & SYNCHRONISÉ]';
      }
      cachedEvents = next;
      statusMsg = '[ENREGISTREMENT...]';
      drawPlanning(root);
      const ok = await saveEvents(next);
      statusMsg = ok ? labelOk : '[ENREGISTRÉ EN LOCAL]';
      if (root.isConnected) drawPlanning(root);
    };
    root.querySelectorAll('[data-tog]').forEach(cb => cb.onchange = async () => {
      const ev = cachedEvents.find(x => x.id === cb.dataset.tog);
      if (ev) {
        ev.done = cb.checked;
        drawPlanning(root);
        await saveEvents(cachedEvents);
      }
    });
    root.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const next = cachedEvents.filter(x => x.id !== b.dataset.del);
      cachedEvents = next;
      drawPlanning(root);
      const ok = await saveEvents(next);
      statusMsg = ok ? '[ÉVÈNEMENT SUPPRIMÉ & SYNCHRONISÉ]' : '[SUPPRIMÉ EN LOCAL]';
      if (root.isConnected) drawPlanning(root);
    });
  }

  function renderPlanning(root) {
    drawPlanning(root); // Rendu immédiat (0 latence)
    if (!fetchedOnce) {
      fetchedOnce = true;
      syncFromCloud(root);
    } else {
      syncFromCloud(root);
    }
  }

  window.renderPlanning = renderPlanning;
})();
