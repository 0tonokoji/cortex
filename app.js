const D = window.CORTEX_DATA, MP = D.middlePerfect, app = document.getElementById('app');
const badge = s => `<span class="badge ${s}">${s === 'reel' ? 'données réelles' : 'exemple'}</span>`;
const week = MP.temps.semaine, weekTotal = week.reduce((a, b) => a + b.h, 0), maxH = Math.max(...week.map(d => d.h), 1);
const fmtDate = d => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

const views = {
  music: () => '<div id="music"></div>',
  player: () => '<div id="player"></div>',
  compta: () => '<div id="compta"></div>',
  planning: () => '<div id="planning"></div>',
  chat: () => '<div id="chat"></div>',
  home: () => `
    <h1>Bonjour</h1><p class="sub">Ton second cerveau · mis à jour le ${fmtDate(D.generatedAt)}</p>
    <div class="grid">
      <div class="card link" data-go="gamedev"><div class="lbl">Gamedev</div><div class="big">${weekTotal}<small> h cette semaine</small></div><div class="lbl">${D.gamedev.projects.length} projets suivis</div></div>
      <div class="card link" data-go="planning"><div class="lbl">Planning</div><div class="big">CAL</div><div class="lbl">Ouvrir le calendrier</div></div>
      <div class="card link" data-go="compta"><div class="lbl">Compta</div><div class="big">+100€</div><div class="lbl">Objectif janvier 2027</div></div>
      <div class="card link" data-go="player"><div class="lbl">Lecteur</div><div class="big">AUDIO</div><div class="lbl">317 pistes cloud</div></div>
      <div class="card link" data-go="chat"><div class="lbl">Messagerie</div><div class="big">BEEPER</div><div class="lbl">WhatsApp · Insta · SMS</div></div>
    </div>
    <h2>Conseils de Cørtex</h2>${MP.conseils.map(c => `<div class="advice">${c}</div>`).join('')}
    <h2 style="margin-top:20px">Prochains modules</h2>
    <div class="grid soon">${['Entraînement', 'Gadgets'].map(n => `<div class="card">${n}<div class="lbl">Bientôt</div></div>`).join('')}</div>`,

  gamedev: () => `
    <h1>Gamedev</h1><p class="sub">Tous tes jeux au même endroit</p>
    <div class="grid">${D.gamedev.projects.map(p => `
      <div class="card ${p.id === 'middle-perfect' ? 'link' : 'soon'}" ${p.id === 'middle-perfect' ? 'data-go="mp"' : ''}>
        <h1 style="font-size:20px">${p.name}</h1><div class="lbl">${p.status}</div>
        ${p.id === 'middle-perfect' ? `<div class="big" style="margin-top:10px">${MP.temps.totalHeures}<small> h au total</small></div>` : ''}
      </div>`).join('')}</div>`,

  mp: () => `
    <h1>Middle - Perfect</h1><p class="sub">Projet Construct « ${MP.construct.projectName} » · v${MP.construct.version}</p>
    <div class="grid">${Object.entries(MP.construct.stats).map(([k, v]) => `<div class="card"><div class="lbl">${k}</div><div class="big">${v}</div></div>`).join('')}</div>
    <div class="grid">
      <div class="card"><h2>Temps de travail ${badge(MP.temps.source)}</h2>
        <div class="big">${weekTotal}<small> h / 7 jours</small></div>
        <div class="bars">${week.map(d => `<div class="bar">${d.h}<div style="height:${d.h / maxH * 80}%"></div>${d.jour}</div>`).join('')}</div></div>
      <div class="card"><h2>Dernières améliorations ${badge(MP.ameliorations.source)}</h2>
        ${MP.ameliorations.items.map(i => `<div class="row"><span>${i.titre}<br><span class="tag">${i.tag}</span></span><span class="lbl">${fmtDate(i.date)}</span></div>`).join('')}</div>
      <div class="card"><h2>Prochaines tâches (Notion) ${badge(MP.taches.source)}</h2>
        ${MP.taches.items.map(t => `<div class="row"><span>${t.titre}<br><span class="lbl">${t.statut}</span></span><span class="${t.priorite}">${t.priorite}</span></div>`).join('')}</div>
    </div>
    <h2>Conseils</h2>${MP.conseils.map(c => `<div class="advice">${c}</div>`).join('')}`
};

function show(v) {
  app.innerHTML = views[v]();
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.view === (v === 'mp' ? 'gamedev' : v)));
  app.querySelectorAll('[data-go]').forEach(e => e.onclick = () => show(e.dataset.go));
  if (v === 'music') renderMusic(document.getElementById('music'));
  if (v === 'player') renderPlayer(document.getElementById('player'));
  if (v === 'compta') renderCompta(document.getElementById('compta'));
  if (v === 'planning') renderPlanning(document.getElementById('planning'));
  if (v === 'chat') renderChat(document.getElementById('chat'));
  app.scrollTop = 0;
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.view));
const tick = () => { document.getElementById('clock').textContent = new Date().toLocaleTimeString('fr-FR'); };
tick(); setInterval(tick, 1000);
show('home');
