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
  kanade: () => '<div id="kanade"></div>',
  home: () => `
    <div class="page-full">
      <div><h1>Bonjour</h1><p class="sub">Ton second cerveau · mis à jour le ${fmtDate(D.generatedAt)}</p></div>
      <div class="grid">
        <div class="card link" data-go="gamedev"><div class="lbl">Gamedev</div><div class="big">${weekTotal}<small> h cette semaine</small></div><div class="lbl">${D.gamedev.projects.length} projets suivis</div></div>
        <div class="card link" data-go="planning"><div class="lbl">Planning</div><div class="big">CAL</div><div class="lbl">Ouvrir le calendrier</div></div>
        <div class="card link" data-go="compta"><div class="lbl">Compta</div><div class="big">+100€</div><div class="lbl">Objectif janvier 2027</div></div>
        <div class="card link" data-go="player"><div class="lbl">Lecteur</div><div class="big">AUDIO</div><div class="lbl">317 pistes cloud</div></div>
        <div class="card link" data-go="chat"><div class="lbl">Messagerie</div><div class="big">BEEPER</div><div class="lbl">WhatsApp · Insta · SMS</div></div>
        <div class="card link" data-go="kanade"><div class="lbl">IA · Compagne</div><div class="big">KANADE</div><div class="lbl">Gemini + Sprites</div></div>
      </div>
      <div class="full-cols">
        <section class="card full-card">
          <h2>Conseils de Cørtex</h2>
          <div class="full-scroll">${MP.conseils.map(c => `<div class="advice">${c}</div>`).join('')}</div>
        </section>
        <section class="card full-card">
          <h2>Système &amp; Modules</h2>
          <div class="full-scroll">
            <div class="row"><span>Middle - Perfect (Construct 3)</span><span class="badge reel">connecté</span></div>
            <div class="row"><span>Musique (ListenBrainz)</span><span class="badge reel">en direct</span></div>
            <div class="row"><span>Stockage Audio (Cloudflare R2)</span><span class="badge reel">10 Go</span></div>
            <div class="row"><span>Sync Cloud (Supabase)</span><span class="badge reel">actif</span></div>
            <div class="row"><span>Messagerie (Beeper API)</span><span class="badge reel">prêt</span></div>
            <div class="row soon"><span>Entraînement</span><span class="badge">bientôt</span></div>
            <div class="row soon"><span>Gadgets</span><span class="badge">bientôt</span></div>
          </div>
        </section>
      </div>
    </div>`,

  gamedev: () => `
    <div class="page-full">
      <div><h1>Gamedev</h1><p class="sub">Tous tes jeux au même endroit · ${D.gamedev.projects.length} projets suivis</p></div>
      <div class="grid gd-projects">${D.gamedev.projects.map(p => `
        <div class="card gd-card ${p.id === 'middle-perfect' ? 'link' : 'soon'}" ${p.id === 'middle-perfect' ? 'data-go="mp"' : ''}>
          <h2>${p.name}</h2>
          <div class="lbl">Statut : ${p.status}</div>
          ${p.id === 'middle-perfect' ? `
            <div class="big" style="margin:12px 0 8px">${MP.temps.totalHeures}<small> h au total</small></div>
            <div class="row"><span>Layouts Construct</span><b>${MP.construct.stats.layouts}</b></div>
            <div class="row"><span>Feuilles d'évènements</span><b>${MP.construct.stats.feuillesEvenements}</b></div>
            <div class="row"><span>Objets</span><b>${MP.construct.stats.objets}</b></div>
            <div style="margin-top:auto;padding-top:12px"><span class="crt-btn" style="width:100%">Ouvrir Middle - Perfect ▶</span></div>
          ` : `
            <div class="big" style="margin:12px 0 8px">—<small> h</small></div>
            <div class="lbl" style="margin-top:auto">Projet en attente de démarrage.</div>
          `}
        </div>`).join('')}</div>
      <div class="full-cols">
        <section class="card full-card">
          <h2>Activité Gamedev · 7 jours ${badge(MP.temps.source)}</h2>
          <div class="big">${weekTotal}<small> h cette semaine</small></div>
          <div class="bars" style="flex:1;min-height:130px">${week.map(d => `<div class="bar">${d.h}<div style="height:${d.h / maxH * 80}%"></div>${d.jour}</div>`).join('')}</div>
        </section>
        <section class="card full-card">
          <h2>Prochaines tâches · Middle - Perfect ${badge(MP.taches.source)}</h2>
          <div class="full-scroll">
            ${MP.taches.items.map(t => `<div class="row"><span>${t.titre}<br><span class="lbl">${t.statut}</span></span><span class="${t.priorite}">${t.priorite}</span></div>`).join('')}
          </div>
        </section>
      </div>
    </div>`,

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
  if (v === 'kanade') renderKanade(document.getElementById('kanade'));
  app.scrollTop = 0;
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.view));
const tick = () => { document.getElementById('clock').textContent = new Date().toLocaleTimeString('fr-FR'); };
tick(); setInterval(tick, 1000);
show('home');
