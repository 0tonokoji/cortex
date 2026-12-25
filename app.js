const D = window.CORTEX_DATA, MP = D.middlePerfect, TH = D.thanatos, app = document.getElementById('app');
const badge = s => `<span class="badge ${s}">${s === 'reel' ? 'données réelles' : 'exemple'}</span>`;
const sumWeek = w => w.reduce((a, b) => a + b.h, 0);
const week = MP.temps.semaine, weekTotal = sumWeek(week), maxH = Math.max(...week.map(d => d.h), 1);
const fmtDate = d => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

function renderGameProject(title, proj) {
  const w = proj.temps.semaine, wt = sumWeek(w), mx = Math.max(...w.map(d => d.h), 1);
  return `
    <div class="pl-head-row">
      <div><h1>${title}</h1><p class="sub" style="margin-bottom:6px">Projet Construct « ${proj.construct.projectName} » · v${proj.construct.version}${proj.construct.viewport ? ` · ${proj.construct.viewport}` : ''}</p></div>
      <button class="crt-btn" data-go="gamedev">← Retour Gamedev</button>
    </div>
    <div class="grid">${Object.entries(proj.construct.stats).map(([k, v]) => `<div class="card"><div class="lbl">${k}</div><div class="big">${v}</div></div>`).join('')}</div>
    <div class="grid">
      <div class="card"><h2>Temps de travail ${badge(proj.temps.source)}</h2>
        <div class="big">${wt}<small> h / 7 jours</small></div>
        <div class="bars">${w.map(d => `<div class="bar">${d.h}<div style="height:${d.h / mx * 80}%"></div>${d.jour}</div>`).join('')}</div></div>
      <div class="card"><h2>Dernières améliorations ${badge(proj.ameliorations.source)}</h2>
        ${proj.ameliorations.items.map(i => `<div class="row"><span>${i.titre}<br><span class="tag">${i.tag}</span></span><span class="lbl">${fmtDate(i.date)}</span></div>`).join('')}</div>
      <div class="card"><h2>Prochaines tâches ${badge(proj.taches.source)}</h2>
        ${proj.taches.items.map(t => `<div class="row"><span>${t.titre}<br><span class="lbl">${t.statut}</span></span><span class="${t.priorite}">${t.priorite}</span></div>`).join('')}</div>
    </div>
    ${proj.construct.layouts ? `<div class="grid">
      <div class="card"><h2>Layouts (${proj.construct.layouts.length}) ${badge('reel')}</h2><div class="lbl" style="line-height:1.6">${proj.construct.layouts.map(l => `<span class="tag" style="margin-right:10px">${l}</span>`).join('')}</div></div>
      <div class="card"><h2>Feuilles d'évènements (${proj.construct.eventSheets.length}) ${badge('reel')}</h2><div class="lbl" style="line-height:1.6">${proj.construct.eventSheets.map(l => `<span class="tag" style="margin-right:10px">${l}</span>`).join('')}</div></div>
    </div>` : ''}
    <h2>Conseils</h2>${proj.conseils.map(c => `<div class="advice">${c}</div>`).join('')}`;
}

const views = {
  music: () => '<div id="music"></div>',
  player: () => '<div id="player"></div>',
  compta: () => '<div id="compta"></div>',
  chronos: () => '<div id="chronos"></div>',
  planning: () => '<div id="planning"></div>',
  chat: () => '<div id="chat"></div>',
  kanade: () => '<div id="kanade"></div>',
  board: () => '<div id="board"></div>',
  home: () => `
    <div class="page-full">
      <div><h1>Bonjour</h1><p class="sub">Ton second cerveau · mis à jour le ${fmtDate(D.generatedAt)}</p></div>
      <div class="grid">
        <div class="card link" data-go="gamedev"><div class="lbl">Gamedev</div><div class="big">${weekTotal}<small> h cette semaine</small></div><div class="lbl">${D.gamedev.projects.length} projets suivis</div></div>
        <div class="card link" data-go="planning"><div class="lbl">Planning</div><div class="big">CAL</div><div class="lbl">Ouvrir le calendrier</div></div>
        <div class="card link" data-go="compta"><div class="lbl">Compta</div><div class="big">+100€</div><div class="lbl">Objectif janvier 2027</div></div>
        <div class="card link" data-go="chronos"><div class="lbl">Business</div><div class="big">CHRÓNOS</div><div class="lbl">Machine à argent</div></div>
        <div class="card link" data-go="player"><div class="lbl">Lecteur</div><div class="big">AUDIO</div><div class="lbl">317 pistes cloud</div></div>
        <div class="card link" data-go="chat"><div class="lbl">Messagerie</div><div class="big">BEEPER</div><div class="lbl">WhatsApp · Insta · SMS</div></div>
        <div class="card link" data-go="kanade"><div class="lbl">IA · Compagne</div><div class="big">KANADE</div><div class="lbl">Gemini + Sprites</div></div>
      </div>
      <div class="full-cols">
        <section class="card full-card">
          <h2>Rapports quotidiens · Chrónos</h2>
          <div id="home-reports" class="full-scroll"></div>
        </section>
        <section class="card full-card">
          <h2>Conseils &amp; Système</h2>
          <div class="full-scroll">
            ${MP.conseils.map(c => `<div class="advice">${c}</div>`).join('')}
            <div class="row"><span>Middle - Perfect (Construct 3)</span><span class="badge reel">connecté</span></div>
            <div class="row"><span>Thanatos (Construct 3)</span><span class="badge reel">connecté</span></div>
            <div class="row"><span>Chrónos (KRONOS eBay)</span><span class="badge reel">connecté</span></div>
            <div class="row"><span>Musique (ListenBrainz)</span><span class="badge reel">en direct</span></div>
            <div class="row"><span>Stockage (Cloudflare R2)</span><span class="badge reel">10 Go</span></div>
            <div class="row"><span>Sync Cloud (Supabase)</span><span class="badge reel">actif</span></div>
            <div class="row"><span>Messagerie (Beeper API)</span><span class="badge reel">prêt</span></div>
          </div>
        </section>
      </div>
    </div>`,

  gamedev: () => `
    <div class="page-full">
      <div><h1>Gamedev</h1><p class="sub">Tous tes jeux au même endroit · ${D.gamedev.projects.length} projets suivis</p></div>
      <div class="grid gd-projects">${D.gamedev.projects.map(p => {
        const isMp = p.id === 'middle-perfect', isTh = p.id === 'thanatos';
        const proj = isMp ? MP : isTh ? TH : null;
        const go = isMp ? 'mp' : isTh ? 'thanatos' : '';
        return `
        <div class="card gd-card ${proj ? 'link' : 'soon'}" ${go ? `data-go="${go}"` : ''}>
          <h2>${p.name}</h2>
          <div class="lbl">Statut : ${p.status} ${proj ? badge('reel') : ''}</div>
          ${proj ? `
            <div class="big" style="margin:12px 0 8px">${proj.temps.totalHeures}<small> h au total</small></div>
            <div class="row"><span>Layouts Construct</span><b>${proj.construct.stats.layouts}</b></div>
            <div class="row"><span>Feuilles d'évènements</span><b>${proj.construct.stats.feuillesEvenements}</b></div>
            <div class="row"><span>Objets</span><b>${proj.construct.stats.objets}</b></div>
            <div style="margin-top:auto;padding-top:12px"><span class="crt-btn" style="width:100%">Ouvrir ${p.name} ▶</span></div>
          ` : `
            <div class="big" style="margin:12px 0 8px">—<small> h</small></div>
            <div class="lbl" style="margin-top:auto">Projet en attente de liaison Construct / Gemini.</div>
          `}
        </div>`;
      }).join('')}</div>
      <div class="full-cols">
        <section class="card full-card">
          <h2>Activité Gamedev · 7 jours ${badge(MP.temps.source)}</h2>
          <div class="big">${weekTotal + sumWeek(TH.temps.semaine)}<small> h cette semaine (total)</small></div>
          <div class="bars" style="flex:1;min-height:130px">${week.map((d, i) => {
            const h = d.h + (TH.temps.semaine[i]?.h || 0);
            const mxAll = Math.max(...week.map((x, j) => x.h + (TH.temps.semaine[j]?.h || 0)), 1);
            return `<div class="bar">${h}<div style="height:${h / mxAll * 80}%"></div>${d.jour}</div>`;
          }).join('')}</div>
        </section>
        <section class="card full-card">
          <h2>Prochaines tâches · Studio</h2>
          <div class="full-scroll">
            ${TH.taches.items.map(t => `<div class="row"><span><b>[Thanatos]</b> ${t.titre}<br><span class="lbl">${t.statut}</span></span><span class="${t.priorite}">${t.priorite}</span></div>`).join('')}
            ${MP.taches.items.map(t => `<div class="row"><span><b>[Middle-Perfect]</b> ${t.titre}<br><span class="lbl">${t.statut}</span></span><span class="${t.priorite}">${t.priorite}</span></div>`).join('')}
          </div>
        </section>
      </div>
    </div>`,

  mp: () => renderGameProject('Middle - Perfect', MP),
  thanatos: () => renderGameProject('Thanatos', TH)
};

function show(v) {
  app.innerHTML = views[v]();
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.view === ((v === 'mp' || v === 'thanatos') ? 'gamedev' : v)));
  app.querySelectorAll('[data-go]').forEach(e => e.onclick = () => show(e.dataset.go));
  if (v === 'home' && window.mountHomeReports) mountHomeReports(document.getElementById('home-reports'));
  if (v === 'music') renderMusic(document.getElementById('music'));
  if (v === 'player') renderPlayer(document.getElementById('player'));
  if (v === 'compta') renderCompta(document.getElementById('compta'));
  if (v === 'chronos') renderChronos(document.getElementById('chronos'));
  if (v === 'planning') renderPlanning(document.getElementById('planning'));
  if (v === 'chat') renderChat(document.getElementById('chat'));
  if (v === 'kanade') renderKanade(document.getElementById('kanade'));
  if (v === 'board') renderBoard(document.getElementById('board'));
  app.scrollTop = 0;
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.view));
const tick = () => { document.getElementById('clock').textContent = new Date().toLocaleTimeString('fr-FR'); };
tick(); setInterval(tick, 1000);
show('home');
