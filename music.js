// Module Musique (style Last.fm) : écoutes publiques ListenBrainz alimentées par Web Scrobbler.
const LB = 'https://api.listenbrainz.org/1';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function lbGet(path) {
  const r = await fetch(LB + path);
  if (r.status === 404) throw new Error('Utilisateur introuvable sur ListenBrainz.');
  if (!r.ok) throw new Error(`Erreur ListenBrainz (${r.status}).`);
  return r.json();
}
// Pochette : 1) Cover Art Archive (mapping MusicBrainz), 2) release_mbid fourni par le scrobbler,
// 3) miniature de la vidéo YouTube (Web Scrobbler fournit l'URL d'origine).
const mapListen = l => {
  const m = l.track_metadata, mm = m.mbid_mapping || {}, ai = m.additional_info || {};
  const yt = ((ai.origin_url || '').match(/(?:youtu\.be\/|[?&]v=)([\w-]{11})/) || [])[1];
  const covers = [];
  if (mm.caa_id && mm.caa_release_mbid) covers.push(`https://archive.org/download/mbid-${mm.caa_release_mbid}/mbid-${mm.caa_release_mbid}-${mm.caa_id}_thumb250.jpg`);
  const rel = mm.release_mbid || ai.release_mbid;
  if (rel) covers.push(`https://coverartarchive.org/release/${rel}/front-250`);
  if (yt) covers.push(`https://i.ytimg.com/vi/${yt}/mqdefault.jpg`);
  return { t: (l.listened_at || Date.now() / 1000) * 1000, artist: m.artist_name, title: m.track_name, album: m.release_name || '',
    cover: covers.join('|'), dur: ai.duration || ai.duration_ms / 1000 || 0, url: ai.origin_url || '' };
};
async function fetchAll(user) {
  const [h, p] = await Promise.all([
    lbGet(`/user/${encodeURIComponent(user)}/listens?count=200`),
    lbGet(`/user/${encodeURIComponent(user)}/playing-now`).catch(() => null)
  ]);
  const playing = p && p.payload && p.payload.listens && p.payload.listens[0];
  return { listens: h.payload.listens.map(mapListen), playing: playing ? mapListen(playing) : null };
}
function demoListens() {
  const A = [['Daft Punk', 'Veridis Quo', 'Discovery'], ['Justice', 'D.A.N.C.E.', '†'], ['Hans Zimmer', 'Time', 'Inception'], ['Gorillaz', 'Feel Good Inc.', 'Demon Days'], ['Kavinsky', 'Nightcall', 'OutRun'], ['Daft Punk', 'Digital Love', 'Discovery']];
  return Array.from({ length: 150 }, (_, i) => { const [artist, title, album] = A[(i * 7 + (i % 3)) % A.length]; return { t: Date.now() - i * 2.7 * 3600e3, artist, title, album, cover: '' }; });
}

const topN = (list, key, n = 6) => {
  const m = {}; list.forEach(l => { const k = key(l); (m[k] = m[k] || { n: 0, l }).n++; });
  return Object.values(m).sort((a, b) => b.n - a.n).slice(0, n);
};
const hue = s => [...String(s)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 360;
const art = (cover, name, cls = '') => `<div class="cv ${cls}" style="background:linear-gradient(135deg,hsl(${hue(name)},55%,32%),hsl(${(hue(name) + 50) % 360},60%,18%))">
  <span>${esc((name || '?')[0].toUpperCase())}</span>${cover ? `<img src="${esc(cover.split('|')[0])}" data-alt="${esc(cover.split('|').slice(1).join('|'))}" loading="lazy" referrerpolicy="no-referrer" onerror="coverFail(this)">` : ''}</div>`;
// Essaie la pochette suivante si la première échoue, sinon garde le dégradé.
window.coverFail = img => { const alt = (img.dataset.alt || '').split('|').filter(Boolean); if (!alt.length) return img.remove(); img.dataset.alt = alt.slice(1).join('|'); img.src = alt[0]; };
const ago = t => {
  const m = Math.round((Date.now() - t) / 6e4);
  return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`;
};

function stats(ls) {
  const day = 864e5, now = Date.now();
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(now - (13 - i) * day);
    return { jour: d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'numeric' }), n: ls.filter(l => new Date(l.t).toDateString() === d.toDateString()).length };
  });
  const hours = Array(24).fill(0); ls.forEach(l => hours[new Date(l.t).getHours()]++);
  const secs = ls.reduce((a, l) => a + (l.dur || 0), 0), hh = Math.floor(secs / 3600), mm = Math.round(secs % 3600 / 60);
  return { hours_listened: hh ? `${hh} h ${mm}` : `${mm} min`, total: ls.length, week: ls.filter(l => now - l.t < 7 * day).length, days, hours, peak: hours.indexOf(Math.max(...hours)),
    nArtists: new Set(ls.map(l => l.artist)).size, nTracks: new Set(ls.map(l => l.artist + l.title)).size,
    artists: topN(ls, l => l.artist), tracks: topN(ls, l => l.artist + '—' + l.title, 5),
    albums: topN(ls.filter(l => l.album), l => l.artist + '—' + l.album, 6) };
}

let musicCache = null, musicLastFetch = 0, musicFetching = false;

function drawMusic(root, state) {
  const { user, colorCovers, ls, s, mx, mh, mxA, np, src, note, playerCount, avatarUrl } = state;
  root.innerHTML = `
  <section class="lf-head">
    <label class="lf-avatar" title="Changer la photo de profil">${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="${esc(user)}">` : esc(user[0].toUpperCase())}<span class="av-edit">✎</span><input type="file" id="lf-av-in" accept="image/*" hidden></label>
    <div class="lf-id"><h1>${esc(user)}</h1><div class="lbl">Profil musical · ListenBrainz${playerCount ? ` + ${playerCount} lecteur` : ''} ${src === 'demo' ? '<span class="badge demo">exemple</span>' : '<span class="badge reel">en direct</span>'} <button class="crt-btn" id="lf-ref" style="padding:1px 7px;font-size:14px;margin-left:6px" title="Actualiser">↻</button></div>
      <label class="crt-check"><input type="checkbox" id="covColor" ${colorCovers ? 'checked' : ''}><span>Couleurs pochettes</span></label>
    </div>
    <div class="lf-nums">
      <div><b>${s.total}</b><span>scrobbles</span></div><div><b>${s.nArtists}</b><span>artistes</span></div><div><b>${s.hours_listened}</b><span>d'écoute</span></div><div><b>${s.week}</b><span>cette semaine</span></div>
    </div>
  </section>
  ${note ? `<div class="advice" style="border-color:var(--lf)">${esc(note)}</div>` : ''}
  ${np ? `<div class="lf-now">${art(np.cover, np.album || np.artist, 'sm')}<div><span class="eq"><i></i><i></i><i></i></span> <small>EN ÉCOUTE</small><br><b>${esc(np.title)}</b> · ${esc(np.artist)}</div></div>` : ''}
  <div class="lf-cols">
    <section class="card"><h3>Dernières écoutes</h3>
      ${ls.slice(0, 12).map(l => `<div class="lf-row">${art(l.cover, l.album || l.artist, 'sm')}<div class="lf-t"><b>${esc(l.title)}</b><span>${esc(l.artist)}</span></div><em>${ago(l.t)}</em></div>`).join('')}
    </section>
    <div>
      <section class="card"><h3>Top artistes</h3>
        ${s.artists.map((a, i) => `<div class="lf-art"><span class="rk">${i + 1}</span>${art(ls.find(l => l.artist === a.l.artist && l.cover)?.cover, a.l.artist, 'sm round')}<div class="lf-bar"><b>${esc(a.l.artist)}</b><div><i style="width:${a.n / mxA * 100}%"></i></div></div><em>${a.n}</em></div>`).join('')}
      </section>
      <section class="card" style="margin-top:14px"><h3>Top albums</h3>
        <div class="lf-albums">${s.albums.map(a => `<div>${art(a.l.cover, a.l.album || a.l.artist, 'sq')}<b>${esc(a.l.album)}</b><span>${esc(a.l.artist)}</span></div>`).join('') || '<div class="lbl">Pas encore d\'albums identifiés.</div>'}</div>
      </section>
    </div>
  </div>
  <div class="lf-cols" style="margin-top:14px">
    <section class="card"><h3>Activité · 14 jours</h3><div class="bars">${s.days.map(d => `<div class="bar lf-b" style="font-size:10px">${d.n || ''}<div style="height:${d.n / mx * 80}%"></div>${esc(d.jour)}</div>`).join('')}</div></section>
    <section class="card"><h3>Heures d'écoute <small class="lbl">· pic à ${s.peak} h</small></h3><div class="bars">${s.hours.map((n, h) => `<div class="bar lf-b" style="font-size:9px"><div style="height:${n / mh * 90}%"></div>${h % 3 ? '' : h}</div>`).join('')}</div></section>
  </div>
  <section class="card" style="margin-top:14px"><h3>Conseil de Cørtex</h3><div class="advice" style="border-color:var(--lf)">${s.total ? `Ton pic d'écoute est autour de ${s.peak} h. Si la musique t'aide à te concentrer, cale tes sessions Gamedev sur ce créneau.` : 'Aucune donnée pour le moment.'}</div></section>`;
  root.querySelector('#covColor').onchange = e => {
    const on = e.target.checked;
    localStorage.setItem('cortex.colorCovers', on ? '1' : '0');
    document.body.classList.toggle('color-covers', on);
  };
  root.querySelector('#lf-ref').onclick = () => refreshMusic(root, true);
  const avIn = root.querySelector('#lf-av-in');
  if (avIn && window.cortexAvatar) avIn.onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    await window.cortexAvatar.saveFile(f);
    refreshMusic(root, true);
  };
}

async function refreshMusic(root, force = false) {
  if (musicFetching && !force) return;
  musicFetching = true;
  const user = localStorage.getItem('cortex.lbUser') || 'Otonokoji';
  const colorCovers = localStorage.getItem('cortex.colorCovers') === '1';
  document.body.classList.toggle('color-covers', colorCovers);
  let data, src = 'reel', note = '';
  const [lbRes, cloud, libCovers, avatarUrl] = await Promise.all([
    fetchAll(user).catch(e => { note = e.message; return null; }),
    window.fetchCortexCloudListens ? window.fetchCortexCloudListens() : Promise.resolve([]),
    window.getCortexLibraryCovers ? window.getCortexLibraryCovers() : Promise.resolve({}),
    window.cortexAvatar ? window.cortexAvatar.load() : Promise.resolve('')
  ]);
  musicFetching = false;
  musicLastFetch = Date.now();
  data = lbRes;
  const local = (window.getCortexLocalListens ? window.getCortexLocalListens() : []);
  const playerAll = [...cloud, ...local];
  if (data && !data.listens.length && !playerAll.length) { note = 'Compte connecté, mais aucune écoute enregistrée pour le moment. Lance un morceau avec Web Scrobbler ou le Lecteur intégré : voici un aperçu avec des données d\'exemple.'; data = null; }
  if (!data && !playerAll.length) { data = { listens: demoListens(), playing: null }; src = 'demo'; }
  else if (!data) { data = { listens: [], playing: null }; src = 'reel'; }
  const merged = [...data.listens];
  playerAll.forEach(l => {
    const dup = merged.some(m => m.artist === l.artist && m.title === l.title && Math.abs(m.t - l.t) < 120e3);
    if (!dup) merged.push(l);
  });
  merged.forEach(m => {
    if (!m.cover) {
      const k1 = `${(m.artist || '').toLowerCase()}||${(m.title || '').toLowerCase()}`;
      const k2 = `||${(m.title || '').toLowerCase()}`;
      m.cover = libCovers[k1] || libCovers[k2] || '';
    }
  });
  merged.sort((a, b) => b.t - a.t);
  const playerCount = merged.filter(m => m.source === 'player').length;
  const ls = merged, s = stats(ls), mx = Math.max(...s.days.map(d => d.n), 1), mh = Math.max(...s.hours, 1), mxA = s.artists[0] ? s.artists[0].n : 1;
  const np = (window.getCortexNowPlaying ? window.getCortexNowPlaying() : null) || data.playing;
  musicCache = { user, colorCovers, ls, s, mx, mh, mxA, np, src, note, playerCount, avatarUrl };
  if (root && root.isConnected) drawMusic(root, musicCache);
}

function renderMusic(root) {
  const colorCovers = localStorage.getItem('cortex.colorCovers') === '1';
  document.body.classList.toggle('color-covers', colorCovers);
  if (musicCache) {
    // Affichage instantané depuis le cache mémoire (0 ms)
    musicCache.colorCovers = colorCovers;
    musicCache.np = (window.getCortexNowPlaying ? window.getCortexNowPlaying() : null) || musicCache.np;
    drawMusic(root, musicCache);
    if (Date.now() - musicLastFetch > 60e3) refreshMusic(root, false);
  } else {
    root.innerHTML = `<div class="lf-load">Chargement de la musique…</div>`;
    refreshMusic(root, true);
  }
}
// Préchargement silencieux dès l'initialisation de Cørtex
setTimeout(() => refreshMusic(null, false), 400);
window.renderMusic = renderMusic;
