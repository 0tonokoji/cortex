// Lecteur audio intégré Cørtex : IndexedDB (fichiers locaux), import URL, spectrogramme Web Audio API,
// mini-lecteur persistant et scrobbling automatique vers le tracker local + ListenBrainz (si token saisi).
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DB_NAME = 'cortex-audio-db', STORE = 'tracks';
  const LS_LOCAL = 'cortex.localListens', LS_TOKEN = 'cortex.lbToken', LS_VIZ = 'cortex.vizMode', LS_VOL = 'cortex.playerVol';

  // --- IndexedDB ---
  function openDB() {
    return new Promise((res, rej) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }
  const dbOp = async (mode, fn) => {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, mode), st = tx.objectStore(STORE);
      const out = fn(st);
      if (out && typeof out.onsuccess !== 'undefined') {
        out.onsuccess = () => res(out.result);
        out.onerror = () => rej(out.error);
      } else {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      }
    });
  };
  const dbAll = () => dbOp('readonly', st => st.getAll());
  const dbPut = t => dbOp('readwrite', st => st.put(t));
  const dbDel = id => dbOp('readwrite', st => st.delete(id));

  // --- État global du lecteur ---
  const audio = new Audio();
  audio.preload = 'metadata';
  audio.volume = Number(localStorage.getItem(LS_VOL) ?? 0.85);
  let tracks = [], currentIdx = -1, currentUrl = null;
  let audioCtx = null, analyser = null, sourceNode = null, freqData = null, rafId = 0;
  let vizMode = localStorage.getItem(LS_VIZ) || 'waterfall'; // 'bars' | 'waterfall'
  let playedSec = 0, lastTime = 0, scrobbledCurrent = false, scrobbleMsg = '';
  let rootEl = null, canvasEl = null, miniCanvasEl = null, waterfallBuffer = null;
  let corsFallback = false;

  const fmtTime = s => {
    if (!isFinite(s) || s < 0) return '0:00';
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return `${m}:${String(r).padStart(2, '0')}`;
  };
  function parseName(name) {
    const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const m = base.match(/^(.+?)\s*[-–—]\s*(.+)$/);
    return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: 'Local', title: base || 'Piste sans titre' };
  }

  // --- Scrobbling local + ListenBrainz optionnel ---
  function getLocalListens() {
    try { return JSON.parse(localStorage.getItem(LS_LOCAL) || '[]'); } catch { return []; }
  }
  window.getCortexLocalListens = getLocalListens;

  async function postLB(type, track) {
    const token = (localStorage.getItem(LS_TOKEN) || '').trim();
    if (!token) return false;
    const meta = {
      artist_name: track.artist || 'Local',
      track_name: track.title || 'Sans titre',
      additional_info: {
        music_service_name: 'Cørtex Player',
        submission_client: 'Cørtex',
        submission_client_version: '0.2.0',
        ...(isFinite(audio.duration) && audio.duration > 0 ? { duration: Math.round(audio.duration) } : {}),
        ...(track.type === 'url' && track.url ? { origin_url: track.url } : {})
      }
    };
    const item = type === 'single' ? { listened_at: Math.floor(Date.now() / 1000), track_metadata: meta } : { track_metadata: meta };
    try {
      const r = await fetch('https://api.listenbrainz.org/1/submit-listens', {
        method: 'POST',
        headers: { 'Authorization': `Token ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ listen_type: type, payload: [item] })
      });
      return r.ok;
    } catch { return false; }
  }

  async function recordScrobble(track) {
    scrobbledCurrent = true;
    const entry = {
      t: Date.now(),
      artist: track.artist || 'Local',
      title: track.title || 'Sans titre',
      album: track.album || 'Cørtex Player',
      cover: '',
      dur: isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : (track.duration || 0),
      source: 'player'
    };
    const list = getLocalListens();
    list.unshift(entry);
    localStorage.setItem(LS_LOCAL, JSON.stringify(list.slice(0, 1000)));
    const sentLB = await postLB('single', track);
    scrobbleMsg = sentLB ? '[SCROBBLÉ : LOCAL + LISTENBRAINZ]' : '[SCROBBLÉ : TRACKER LOCAL]';
    updateUIState();
  }

  // --- Web Audio API & Visualiseur ---
  function ensureAudioGraph() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;
    freqData = new Uint8Array(analyser.frequencyBinCount);
    try {
      sourceNode = audioCtx.createMediaElementSource(audio);
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);
    } catch { corsFallback = true; }
  }

  function drawBars(cv, data, playing) {
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    ctx.fillStyle = '#020d07';
    ctx.fillRect(0, 0, w, h);
    const bars = Math.min(48, Math.max(16, Math.floor(w / 10)));
    const step = w / bars, gap = 2, bw = Math.max(2, step - gap);
    const segH = 4, segGap = 2;
    for (let i = 0; i < bars; i++) {
      const idx = Math.floor(Math.pow(i / bars, 1.35) * (data.length * 0.78));
      let v = data[idx] / 255;
      if (!playing && v < 0.02) v = 0.03;
      const barH = Math.round(v * (h - 6));
      const x = Math.round(i * step);
      for (let y = h - 2; y > h - 2 - barH; y -= (segH + segGap)) {
        const ratio = (h - y) / h;
        ctx.fillStyle = ratio > 0.78 ? '#b9ffd6' : ratio > 0.4 ? '#3df08a' : '#157a40';
        ctx.fillRect(x, y - segH, bw, segH);
      }
    }
  }

  function drawWaterfall(cv, data, playing) {
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    if (!waterfallBuffer || waterfallBuffer.width !== w || waterfallBuffer.height !== h) {
      waterfallBuffer = document.createElement('canvas');
      waterfallBuffer.width = w; waterfallBuffer.height = h;
      const bctx = waterfallBuffer.getContext('2d');
      bctx.fillStyle = '#020d07';
      bctx.fillRect(0, 0, w, h);
    }
    const bctx = waterfallBuffer.getContext('2d');
    if (playing) {
      // Décalage vers la gauche de 2 px pour effet spectrogramme défilant
      bctx.drawImage(waterfallBuffer, -2, 0);
      const bins = Math.min(h, Math.floor(data.length * 0.8));
      const slice = h / bins;
      for (let y = 0; y < bins; y++) {
        const v = data[y] / 255;
        let col = '#020d07';
        if (v > 0.85) col = '#d8ffe8';
        else if (v > 0.62) col = '#3df08a';
        else if (v > 0.4) col = '#25b865';
        else if (v > 0.22) col = '#157a40';
        else if (v > 0.08) col = '#09331c';
        bctx.fillStyle = col;
        bctx.fillRect(w - 2, Math.floor(h - (y + 1) * slice), 2, Math.ceil(slice) + 1);
      }
    }
    ctx.drawImage(waterfallBuffer, 0, 0);
    // Repères horizontaux CRT discrets
    ctx.fillStyle = 'rgba(61,240,138,0.12)';
    for (let g = 1; g < 4; g++) ctx.fillRect(0, Math.round(h * g / 4), w, 1);
  }

  function startVizLoop() {
    if (rafId) return;
    const loop = () => {
      rafId = requestAnimationFrame(loop);
      const playing = !audio.paused && !audio.ended;
      if (analyser && freqData) {
        if (playing) analyser.getByteFrequencyData(freqData);
        else freqData.fill(0);
      }
      const data = freqData || new Uint8Array(64);
      if (canvasEl && canvasEl.isConnected) {
        if (vizMode === 'waterfall') drawWaterfall(canvasEl, data, playing);
        else drawBars(canvasEl, data, playing);
      }
      if (miniCanvasEl && miniCanvasEl.isConnected) {
        drawBars(miniCanvasEl, data, playing);
      }
    };
    rafId = requestAnimationFrame(loop);
  }

  // --- Contrôles lecture ---
  async function loadTracks() {
    tracks = (await dbAll()).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }

  async function playIndex(idx) {
    if (!tracks.length) return;
    currentIdx = ((idx % tracks.length) + tracks.length) % tracks.length;
    const tr = tracks[currentIdx];
    if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
    playedSec = 0; lastTime = 0; scrobbledCurrent = false; scrobbleMsg = ''; corsFallback = false;
    if (tr.type === 'local' && tr.blob) {
      audio.removeAttribute('crossorigin');
      currentUrl = URL.createObjectURL(tr.blob);
      audio.src = currentUrl;
    } else if (tr.url) {
      audio.crossOrigin = 'anonymous';
      audio.src = tr.url;
    }
    ensureAudioGraph();
    try {
      await audio.play();
      postLB('playing_now', tr);
    } catch {
      scrobbleMsg = '[ERREUR DE LECTURE]';
    }
    startVizLoop();
    renderMini();
    updateUIState();
  }

  function togglePlay() {
    if (currentIdx < 0) return tracks.length ? playIndex(0) : null;
    ensureAudioGraph();
    if (audio.paused) { audio.play().catch(() => {}); startVizLoop(); }
    else audio.pause();
    updateUIState();
  }

  audio.addEventListener('timeupdate', () => {
    const tr = tracks[currentIdx];
    if (!tr) return;
    const now = audio.currentTime;
    const delta = now - lastTime;
    if (delta > 0 && delta < 2) playedSec += delta;
    lastTime = now;
    const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    const threshold = dur > 0 ? Math.min(dur * 0.5, 240, Math.max(15, dur * 0.8)) : 30;
    if (!scrobbledCurrent && playedSec >= threshold) recordScrobble(tr);
    updateProgress();
  });
  audio.addEventListener('ended', () => { if (tracks.length > 1) playIndex(currentIdx + 1); else updateUIState(); });
  audio.addEventListener('pause', updateUIState);
  audio.addEventListener('play', updateUIState);

  function updateProgress() {
    const seek = document.getElementById('pl-seek'), ct = document.getElementById('pl-ct'), dt = document.getElementById('pl-dt');
    if (seek && isFinite(audio.duration) && audio.duration > 0) seek.value = Math.round(audio.currentTime / audio.duration * 1000);
    if (ct) ct.textContent = fmtTime(audio.currentTime);
    if (dt) dt.textContent = fmtTime(audio.duration);
  }

  function updateUIState() {
    const tr = tracks[currentIdx];
    const playing = !audio.paused && !audio.ended;
    document.querySelectorAll('.pl-toggle').forEach(b => b.textContent = playing ? '❚❚' : '▶');
    const nowTitle = document.getElementById('pl-title'), nowArt = document.getElementById('pl-artist'), scr = document.getElementById('pl-scr');
    if (nowTitle) nowTitle.textContent = tr ? tr.title : 'Aucune piste sélectionnée';
    if (nowArt) nowArt.textContent = tr ? tr.artist : 'Importe un fichier audio ou une URL';
    if (scr) scr.textContent = scrobbleMsg || (tr && !scrobbledCurrent ? 'En attente de scrobble (50 % / 4 min)...' : '');
    document.querySelectorAll('.pl-item').forEach((el, i) => el.classList.toggle('active', i === currentIdx));
    renderMini();
  }

  // --- Mini-lecteur persistant ---
  function renderMini() {
    const dock = document.getElementById('mini-player');
    if (!dock) return;
    const tr = tracks[currentIdx];
    if (!tr) { dock.innerHTML = ''; dock.hidden = true; return; }
    dock.hidden = false;
    const playing = !audio.paused && !audio.ended;
    dock.innerHTML = `
      <button class="mp-btn" id="mp-prev" title="Précédent">◀◀</button>
      <button class="mp-btn mp-play pl-toggle" id="mp-play" title="Lecture / Pause">${playing ? '❚❚' : '▶'}</button>
      <button class="mp-btn" id="mp-next" title="Suivant">▶▶</button>
      <div class="mp-info" id="mp-open"><b>${esc(tr.title)}</b><span>${esc(tr.artist)}${scrobbledCurrent ? ' · [SCROBBLÉ]' : ''}</span></div>
      <canvas id="mp-viz" width="96" height="28"></canvas>`;
    miniCanvasEl = dock.querySelector('#mp-viz');
    dock.querySelector('#mp-prev').onclick = () => playIndex(currentIdx - 1);
    dock.querySelector('#mp-play').onclick = togglePlay;
    dock.querySelector('#mp-next').onclick = () => playIndex(currentIdx + 1);
    dock.querySelector('#mp-open').onclick = () => { const btn = document.querySelector('nav button[data-view="player"]'); if (btn) btn.click(); };
  }

  // --- Vue principale Lecteur ---
  async function renderPlayer(root) {
    rootEl = root;
    await loadTracks();
    const tr = tracks[currentIdx];
    const playing = !audio.paused && !audio.ended;
    const savedToken = localStorage.getItem(LS_TOKEN) || '';
    const localCount = getLocalListens().length;

    root.innerHTML = `
      <h1>Lecteur Audio</h1>
      <p class="sub">Lecture intégrée · Spectrogramme CRT · Synchronisé avec le tracker (${localCount} écoute${localCount > 1 ? 's' : ''} locale${localCount > 1 ? 's' : ''})</p>

      <section class="card pl-deck">
        <h2>${vizMode === 'waterfall' ? 'Spectrogramme' : 'Spectre audio'}</h2>
        <div class="pl-viz-wrap">
          <canvas id="pl-viz" width="640" height="140"></canvas>
          <div class="pl-viz-btns">
            <button class="crt-btn ${vizMode === 'waterfall' ? 'on' : ''}" data-viz="waterfall">Spectrogramme</button>
            <button class="crt-btn ${vizMode === 'bars' ? 'on' : ''}" data-viz="bars">Spectre</button>
          </div>
        </div>
        <div class="pl-now">
          <b id="pl-title">${esc(tr ? tr.title : 'Aucune piste sélectionnée')}</b>
          <span id="pl-artist" class="lbl">${esc(tr ? tr.artist : 'Importe un fichier audio ou une URL')}</span>
          <span id="pl-scr" class="tag pl-scr">${esc(scrobbleMsg)}</span>
        </div>
        <div class="pl-seek-row">
          <span id="pl-ct">${fmtTime(audio.currentTime)}</span>
          <input id="pl-seek" type="range" min="0" max="1000" value="${isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.currentTime / audio.duration * 1000) : 0}">
          <span id="pl-dt">${fmtTime(audio.duration)}</span>
        </div>
        <div class="pl-ctrl">
          <button class="crt-btn" id="pl-prev">◀◀</button>
          <button class="crt-btn pl-main pl-toggle" id="pl-play">${playing ? '❚❚' : '▶'}</button>
          <button class="crt-btn" id="pl-next">▶▶</button>
          <label class="pl-vol">VOL <input id="pl-vol" type="range" min="0" max="1" step="0.05" value="${audio.volume}"></label>
        </div>
      </section>

      <div class="grid">
        <section class="card">
          <h2>Importer de la musique</h2>
          <div class="pl-import">
            <label class="crt-btn pl-file">+ Importer fichiers audio (MP3, FLAC, WAV, OGG)<input id="pl-file" type="file" accept="audio/*" multiple hidden></label>
            <div class="lbl" style="font-size:16px">Stockés hors ligne sur cet appareil (IndexedDB).</div>
            <div class="pl-url-form">
              <input id="pl-url" placeholder="URL audio directe (https://...mp3)" class="crt-in">
              <div style="display:flex;gap:8px">
                <input id="pl-u-artist" placeholder="Artiste" class="crt-in">
                <input id="pl-u-title" placeholder="Titre" class="crt-in">
              </div>
              <button class="crt-btn" id="pl-add-url">+ Ajouter URL</button>
            </div>
            <div class="pl-sync-row">
              <button class="crt-btn" id="pl-export">Exporter playlist URL (.json)</button>
              <label class="crt-btn">Importer playlist (.json)<input id="pl-imp-json" type="file" accept=".json,application/json" hidden></label>
            </div>
          </div>
        </section>

        <section class="card">
          <h2>Sync ListenBrainz (optionnel)</h2>
          <div class="lbl" style="font-size:16px;margin-bottom:8px">Toutes les écoutes sont déjà enregistrées dans le tracker local. Ajoute ton token ListenBrainz (enregistré uniquement sur cet appareil, jamais envoyé sur GitHub) pour synchroniser PC &amp; mobile automatiquement.</div>
          <div style="display:flex;gap:8px">
            <input id="pl-token" type="password" value="${esc(savedToken)}" placeholder="User token ListenBrainz" class="crt-in" style="flex:1">
            <button class="crt-btn" id="pl-save-tok">Sauver</button>
          </div>
          <div id="pl-tok-msg" class="lbl" style="font-size:16px;margin-top:6px">${savedToken ? '[TOKEN ACTIF]' : '[MODE LOCAL UNIQUEMENT]'}</div>
          <div class="advice" style="margin-top:10px;font-size:17px">Les fichiers audio locaux restent sur l'appareil (GitHub Pages étant public et statique, pas de stockage MP3 partagé). Pour synchroniser les fichiers eux-mêmes, il faudra Supabase/Firebase Storage.</div>
        </section>
      </div>

      <section class="card">
        <h2>Bibliothèque (${tracks.length})</h2>
        <div id="pl-list">
          ${tracks.length ? tracks.map((t, i) => `
            <div class="row pl-item ${i === currentIdx ? 'active' : ''}" data-i="${i}">
              <div class="pl-item-main" data-play="${i}">
                <b>${esc(t.title)}</b>
                <span class="lbl">${esc(t.artist)} · ${t.type === 'local' ? '[LOCAL]' : '[URL]'}</span>
              </div>
              <button class="crt-btn pl-del" data-del="${esc(t.id)}" title="Supprimer">×</button>
            </div>`).join('') : '<div class="lbl">Aucune piste importée pour le moment.</div>'}
        </div>
      </section>`;

    canvasEl = root.querySelector('#pl-viz');
    startVizLoop();

    root.querySelectorAll('[data-viz]').forEach(b => b.onclick = () => {
      vizMode = b.dataset.viz;
      localStorage.setItem(LS_VIZ, vizMode);
      renderPlayer(root);
    });
    root.querySelector('#pl-play').onclick = togglePlay;
    root.querySelector('#pl-prev').onclick = () => playIndex(currentIdx - 1);
    root.querySelector('#pl-next').onclick = () => playIndex(currentIdx + 1);
    root.querySelector('#pl-seek').oninput = e => { if (isFinite(audio.duration) && audio.duration > 0) audio.currentTime = e.target.value / 1000 * audio.duration; };
    root.querySelector('#pl-vol').oninput = e => { audio.volume = Number(e.target.value); localStorage.setItem(LS_VOL, String(audio.volume)); };

    root.querySelector('#pl-file').onchange = async e => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        const { artist, title } = parseName(f.name);
        await dbPut({ id: `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: 'local', title, artist, album: 'Local', blob: f, addedAt: Date.now() });
      }
      renderPlayer(root);
    };
    root.querySelector('#pl-add-url').onclick = async () => {
      const url = root.querySelector('#pl-url').value.trim();
      if (!url) return;
      const artist = root.querySelector('#pl-u-artist').value.trim() || 'Stream';
      const title = root.querySelector('#pl-u-title').value.trim() || url.split('/').pop().split('?')[0] || 'Piste URL';
      await dbPut({ id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: 'url', url, title, artist, album: 'URL', addedAt: Date.now() });
      renderPlayer(root);
    };
    root.querySelector('#pl-export').onclick = () => {
      const urlTracks = tracks.filter(t => t.type === 'url').map(({ title, artist, url, album }) => ({ title, artist, url, album }));
      const blob = new Blob([JSON.stringify(urlTracks, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cortex-playlist.json'; a.click();
    };
    root.querySelector('#pl-imp-json').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const list = JSON.parse(await f.text());
        for (const t of list) if (t && t.url) await dbPut({ id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: 'url', url: t.url, title: t.title || 'Piste', artist: t.artist || 'Stream', album: t.album || 'URL', addedAt: Date.now() });
        renderPlayer(root);
      } catch {}
    };
    root.querySelector('#pl-save-tok').onclick = () => {
      const v = root.querySelector('#pl-token').value.trim();
      localStorage.setItem(LS_TOKEN, v);
      root.querySelector('#pl-tok-msg').textContent = v ? '[TOKEN ACTIF — SYNC LISTENBRAINZ ACTIVÉE]' : '[MODE LOCAL UNIQUEMENT]';
    };
    root.querySelectorAll('[data-play]').forEach(el => el.onclick = () => playIndex(Number(el.dataset.play)));
    root.querySelectorAll('[data-del]').forEach(el => el.onclick = async e => {
      e.stopPropagation();
      const id = el.dataset.del;
      const idx = tracks.findIndex(t => t.id === id);
      if (idx === currentIdx) { audio.pause(); audio.src = ''; currentIdx = -1; renderMini(); }
      else if (idx < currentIdx) currentIdx--;
      await dbDel(id);
      renderPlayer(root);
    });
  }

  window.renderPlayer = renderPlayer;
})();
