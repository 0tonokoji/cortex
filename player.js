// Lecteur audio intégré Cørtex :
// - IndexedDB (fichiers locaux + pochettes extraites des tags ID3/FLAC)
// - Recherche auto de pochette (iTunes Search API) + respect du mode "Couleurs pochettes"
// - Import URL + export/import playlist .json
// - Sync Cloud Supabase optionnelle (REST pur, clés stockées uniquement en localStorage)
// - Spectrogramme Web Audio API + mini-lecteur persistant + scrobbling local/ListenBrainz
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DB_NAME = 'cortex-audio-db', STORE = 'tracks';
  const LS_LOCAL = 'cortex.localListens', LS_TOKEN = 'cortex.lbToken', LS_VIZ = 'cortex.vizMode', LS_VOL = 'cortex.playerVol';
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey', LS_SB_BUCKET = 'cortex.sbBucket';
  const LS_R2_URL = 'cortex.r2Url', LS_R2_KEY = 'cortex.r2Key';
  const DEFAULT_R2_URL = 'https://cortex-audio.cortex-0tonokoji.workers.dev';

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
  const dbClear = () => dbOp('readwrite', st => st.clear());

  // --- Helpers pochettes (extraction ID3v2 APIC + lookup iTunes) ---
  function bytesToDataUrl(bytes, mime) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${mime || 'image/jpeg'};base64,${btoa(bin)}`;
  }

  async function extractEmbeddedCover(file) {
    try {
      const head = new Uint8Array(await file.slice(0, Math.min(file.size, 2 * 1024 * 1024)).arrayBuffer());
      // MP3 ID3v2
      if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
        const ver = head[3];
        const tagSize = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
        let pos = 10;
        const limit = Math.min(head.length, 10 + tagSize);
        while (pos + 10 < limit) {
          const fid = String.fromCharCode(head[pos], head[pos + 1], head[pos + 2], head[pos + 3]);
          if (!fid.trim()) break;
          const size = ver === 4
            ? ((head[pos + 4] & 0x7f) << 21) | ((head[pos + 5] & 0x7f) << 14) | ((head[pos + 6] & 0x7f) << 7) | (head[pos + 7] & 0x7f)
            : (head[pos + 4] << 24) | (head[pos + 5] << 16) | (head[pos + 6] << 8) | head[pos + 7];
          const start = pos + 10, end = start + size;
          if (size <= 0 || end > head.length) break;
          if (fid === 'APIC') {
            const enc = head[start];
            let p = start + 1;
            let mime = '';
            while (p < end && head[p] !== 0) mime += String.fromCharCode(head[p++]);
            p += 2; // null mime + picture type
            if (enc === 1 || enc === 2) {
              while (p + 1 < end && !(head[p] === 0 && head[p + 1] === 0)) p += 2;
              p += 2;
            } else {
              while (p < end && head[p] !== 0) p++;
              p++;
            }
            if (p < end) return bytesToDataUrl(head.subarray(p, end), mime || 'image/jpeg');
          }
          pos = end;
        }
      }
      // FLAC METADATA_BLOCK_PICTURE (type 6)
      if (head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43) {
        let pos = 4;
        while (pos + 4 < head.length) {
          const isLast = (head[pos] & 0x80) !== 0;
          const type = head[pos] & 0x7f;
          const len = (head[pos + 1] << 16) | (head[pos + 2] << 8) | head[pos + 3];
          const s = pos + 4, e = s + len;
          if (e > head.length) break;
          if (type === 6) {
            const dv = new DataView(head.buffer, head.byteOffset + s, len);
            let p = 4;
            const mLen = dv.getUint32(p); p += 4;
            const mime = new TextDecoder().decode(head.subarray(s + p, s + p + mLen)); p += mLen;
            const dLen = dv.getUint32(p); p += 4 + dLen;
            p += 16; // w, h, depth, colors
            const imgLen = dv.getUint32(p); p += 4;
            if (s + p + imgLen <= e) return bytesToDataUrl(head.subarray(s + p, s + p + imgLen), mime || 'image/jpeg');
          }
          if (isLast) break;
          pos = e;
        }
      }
    } catch {}
    return '';
  }

  async function fetchOnlineCover(artist, title) {
    const q = `${artist && artist !== 'Local' && artist !== 'Stream' ? artist + ' ' : ''}${title || ''}`.trim();
    if (!q) return '';
    try {
      const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=1`);
      if (!r.ok) return '';
      const j = await r.json();
      const item = j.results && j.results[0];
      return item && item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '300x300bb') : '';
    } catch { return ''; }
  }

  const hue = s => [...String(s)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 360;
  const coverBox = (cover, label, cls = 'sm') => `
    <div class="cv ${cls}" style="background:linear-gradient(135deg,hsl(${hue(label)},55%,32%),hsl(${(hue(label) + 50) % 360},60%,18%))">
      <span>${esc((label || '?')[0].toUpperCase())}</span>
      ${cover ? `<img src="${esc(cover)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    </div>`;

  // --- État global du lecteur ---
  const audio = new Audio();
  audio.preload = 'metadata';
  audio.volume = Number(localStorage.getItem(LS_VOL) ?? 0.85);
  let tracks = [], tracksLoaded = false, currentIdx = -1, currentUrl = null;
  let audioCtx = null, analyser = null, sourceNode = null, freqData = null, rafId = 0;
  let vizMode = localStorage.getItem(LS_VIZ) || 'waterfall';
  let playedSec = 0, lastTime = 0, scrobbledCurrent = false, scrobbleMsg = '';
  let canvasEl = null, miniCanvasEl = null, waterfallBuffer = null, syncStatus = '', sbUsage = null;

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

  // --- Sync Cloud Supabase (REST pur) ---
  function sbCfg() {
    const url = (localStorage.getItem(LS_SB_URL) || '').trim().replace(/\/+$/, '');
    const key = (localStorage.getItem(LS_SB_KEY) || '').trim();
    const bucket = (localStorage.getItem(LS_SB_BUCKET) || 'cortex-audio').trim();
    return url && key ? { url, key, bucket } : null;
  }
  const sbHeaders = (cfg, extra = {}) => ({
    apikey: cfg.key,
    ...(cfg.key.startsWith('eyJ') ? { Authorization: `Bearer ${cfg.key}` } : {}),
    ...extra
  });

  // --- Config Cloudflare R2 (10 Go gratuits, sans limite 50 Mo) ---
  function r2Cfg() {
    const url = (localStorage.getItem(LS_R2_URL) || DEFAULT_R2_URL).trim().replace(/\/+$/, '');
    const key = (localStorage.getItem(LS_R2_KEY) || '').trim();
    return url && key ? { url, key } : null;
  }

  async function sbUploadTrack(track) {
    const cfg = sbCfg();
    if (!cfg) throw new Error('Supabase non configuré.');
    const r2 = r2Cfg();
    let audioUrl = track.url || '';
    if (track.type === 'local' && track.blob) {
      const ext = (track.blob.name || '.mp3').match(/\.[^.]+$/)?.[0] || '.mp3';
      const path = `${encodeURIComponent(track.id)}${ext}`;
      if (r2) {
        const exists = await fetch(`${r2.url}/${path}`, { method: 'HEAD' }).catch(() => null);
        if (!exists || !exists.ok) {
          const up = await fetch(`${r2.url}/${path}`, {
            method: 'PUT',
            headers: { 'Content-Type': track.blob.type || 'audio/mpeg', 'X-Cortex-Key': r2.key },
            body: track.blob
          });
          if (!up.ok) throw new Error(`Upload R2 "${track.title}" refusé (${up.status})`);
        }
        audioUrl = `${r2.url}/${path}`;
      } else {
        const up = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${path}`, {
          method: 'POST',
          headers: sbHeaders(cfg, { 'Content-Type': track.blob.type || 'audio/mpeg', 'x-upsert': 'true' }),
          body: track.blob
        });
        if (!up.ok) {
          let detail = '';
          try { const j = await up.json(); detail = j.message || j.error || ''; } catch {}
          if (track.blob.size > 50 * 1024 * 1024 || /exceeded|large|EntityTooLarge/i.test(detail)) {
            throw new Error(`"${track.title}" trop lourd (${fmtBytes(track.blob.size)}, configure la clé R2 pour lever la limite 50 Mo)`);
          }
          throw new Error(`Upload "${track.title}" refusé (${up.status}${detail ? ' : ' + detail : ''})`);
        }
        audioUrl = `${cfg.url}/storage/v1/object/public/${cfg.bucket}/${path}`;
      }
    }
    const row = {
      id: track.id,
      title: track.title || 'Sans titre',
      artist: track.artist || 'Local',
      album: track.album || '',
      cover: track.cover || '',
      audio_url: audioUrl,
      added_at: track.addedAt || Date.now()
    };
    const r = await fetch(`${cfg.url}/rest/v1/cortex_tracks`, {
      method: 'POST',
      headers: sbHeaders(cfg, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' }),
      body: JSON.stringify(row)
    });
    if (!r.ok) throw new Error(`Sauvegarde table refusée (${r.status}).`);
    return audioUrl;
  }

  async function sbSyncAll(onProgress) {
    const cfg = sbCfg();
    if (!cfg) throw new Error('Configure d\'abord URL + clé anon Supabase.');
    let uploaded = 0, pulled = 0;
    const skipped = [];
    // 1. Pousser les pistes locales non synchronisées (ou encore sur Supabase quand R2 est actif)
    const r2 = r2Cfg();
    const localList = await dbAll();
    const toUpload = localList.filter(t => !t.synced || (r2 && t.remoteUrl && t.remoteUrl.includes('supabase.co') && t.type === 'local' && t.blob));
    const totalUp = toUpload.length;
    for (let i = 0; i < totalUp; i++) {
      const t = toUpload[i];
      if (onProgress) onProgress({ done: i, total: totalUp, label: `Envoi (${i + 1}/${totalUp}) : ${t.title}` });
      try {
        const audioUrl = await sbUploadTrack(t);
        t.synced = true;
        t.remoteUrl = audioUrl;
        await dbPut(t);
        uploaded++;
      } catch (err) {
        skipped.push(err.message);
      }
      if (onProgress) onProgress({ done: i + 1, total: totalUp, label: `Envoi (${i + 1}/${totalUp}) : ${t.title}` });
    }
    if (onProgress) onProgress({ done: totalUp, total: Math.max(totalUp, 1), label: 'Récupération de la liste cloud...' });
    // 2. Récupérer les pistes présentes sur le cloud
    const r = await fetch(`${cfg.url}/rest/v1/cortex_tracks?select=*&order=added_at.desc`, {
      headers: sbHeaders(cfg)
    });
    if (!r.ok) throw new Error(`Lecture bibliothèque cloud refusée (${r.status}).`);
    const rows = await r.json();
    const byId = new Map((await dbAll()).map(x => [x.id, x]));
    for (const row of rows) {
      if (!byId.has(row.id)) {
        await dbPut({
          id: row.id,
          type: 'url',
          title: row.title,
          artist: row.artist,
          album: row.album || '',
          cover: row.cover || '',
          url: row.audio_url,
          addedAt: Number(row.added_at) || Date.now(),
          synced: true
        });
        pulled++;
      } else {
        const cur = byId.get(row.id);
        if (!cur.cover && row.cover) { cur.cover = row.cover; await dbPut(cur); }
      }
    }
    return { uploaded, pulled, total: rows.length, skipped };
  }

  async function sbListFiles(cfg) {
    const r = await fetch(`${cfg.url}/storage/v1/object/list/${cfg.bucket}`, {
      method: 'POST',
      headers: sbHeaders(cfg, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix: '', limit: 1000, offset: 0 })
    });
    if (!r.ok) return null;
    const items = await r.json();
    return Array.isArray(items) ? items : [];
  }

  async function sbGetUsage() {
    const r2Url = (localStorage.getItem(LS_R2_URL) || DEFAULT_R2_URL).trim().replace(/\/+$/, '');
    if (r2Cfg() || r2Url) {
      try {
        const r = await fetch(`${r2Url}/__stats`);
        if (r.ok) {
          const j = await r.json();
          if (typeof j.bytes === 'number') return { bytes: j.bytes, count: j.count || 0, limit: j.limit || 10 * 1024 * 1024 * 1024, label: '10 Go (R2)' };
        }
      } catch {}
    }
    const cfg = sbCfg();
    if (!cfg) return null;
    try {
      const files = await sbListFiles(cfg);
      if (!files) return null;
      const bytes = files.reduce((a, f) => a + (Number(f?.metadata?.size) || 0), 0);
      return { bytes, count: files.length, limit: 1024 * 1024 * 1024, label: '1 Go (Supabase)' };
    } catch { return null; }
  }

  async function sbClearAll() {
    const r2 = r2Cfg();
    if (r2) {
      await fetch(`${r2.url}/__clear`, { method: 'POST', headers: { 'X-Cortex-Key': r2.key } });
    }
    const cfg = sbCfg();
    if (!cfg) return;
    // Supprimer aussi les éventuels fichiers restants sur le bucket Supabase
    const files = await sbListFiles(cfg);
    if (files && files.length) {
      const prefixes = files.map(f => f.name).filter(Boolean);
      if (prefixes.length) {
        await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}`, {
          method: 'DELETE',
          headers: sbHeaders(cfg, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ prefixes })
        });
      }
    }
    // Vider la table cortex_tracks
    await fetch(`${cfg.url}/rest/v1/cortex_tracks?id=not.is.null`, {
      method: 'DELETE',
      headers: sbHeaders(cfg)
    });
  }

  const fmtBytes = b => {
    if (!b || b <= 0) return '0 Mo';
    const mb = b / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(2)} Go` : mb >= 1 ? `${mb.toFixed(1)} Mo` : `${Math.round(b / 1024)} Ko`;
  };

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
        submission_client_version: '0.3.0',
        ...(isFinite(audio.duration) && audio.duration > 0 ? { duration: Math.round(audio.duration) } : {}),
        ...(track.type === 'url' && track.url ? { origin_url: track.url } : {})
      }
    };
    const item = type === 'single' ? { listened_at: Math.floor(Date.now() / 1000), track_metadata: meta } : { track_metadata: meta };
    try {
      const r = await fetch('https://api.listenbrainz.org/1/submit-listens', {
        method: 'POST',
        headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ listen_type: type, payload: [item] })
      });
      return r.ok;
    } catch { return false; }
  }

  const safeCover = c => (!c ? '' : (c.startsWith('http') || (c.startsWith('data:image/') && c.length < 260000)) ? c : '');

  window.getCortexNowPlaying = () => {
    const tr = tracks[currentIdx];
    if (!tr || audio.paused || audio.ended) return null;
    return { title: tr.title, artist: tr.artist, album: tr.album || '', cover: tr.cover || '' };
  };
  window.getCortexLibraryCovers = async () => {
    if (!tracks.length) { try { await loadTracks(); } catch {} }
    const map = {};
    for (const t of tracks) {
      if (t.cover) {
        map[`${(t.artist || '').toLowerCase()}||${(t.title || '').toLowerCase()}`] = t.cover;
        if (t.title) map[`||${t.title.toLowerCase()}`] = map[`||${t.title.toLowerCase()}`] || t.cover;
      }
    }
    return map;
  };

  // --- Sync des écoutes dans Supabase (PC ↔ Mobile sans token ListenBrainz) ---
  async function sbSaveListen(entry) {
    const cfg = sbCfg();
    if (!cfg) return false;
    const id = `ls-${entry.t}-${(entry.title || '').slice(0, 12).replace(/[^a-z0-9]/gi, '')}`;
    try {
      const r = await fetch(`${cfg.url}/rest/v1/cortex_listens`, {
        method: 'POST',
        headers: sbHeaders(cfg, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify({
          id,
          listened_at: entry.t,
          artist: entry.artist || 'Local',
          title: entry.title || 'Sans titre',
          album: entry.album || 'Cørtex Player',
          cover: safeCover(entry.cover),
          dur: Math.round(entry.dur || 0),
          source: entry.source || 'player'
        })
      });
      return r.ok;
    } catch { return false; }
  }

  async function fetchCloudListens() {
    const cfg = sbCfg();
    if (!cfg) return [];
    // Pousse en tâche de fond les éventuelles écoutes locales pas encore envoyées
    const local = getLocalListens();
    try {
      const r = await fetch(`${cfg.url}/rest/v1/cortex_listens?select=*&order=listened_at.desc&limit=1000`, {
        headers: sbHeaders(cfg)
      });
      if (!r.ok) return [];
      const rows = await r.json();
      const cloudTs = new Set(rows.map(x => Number(x.listened_at)));
      const missing = local.filter(l => l && l.t && !cloudTs.has(Number(l.t)));
      for (const m of missing) sbSaveListen(m);
      return rows.map(row => ({
        t: Number(row.listened_at),
        artist: row.artist,
        title: row.title,
        album: row.album || 'Cørtex Player',
        cover: row.cover || '',
        dur: Number(row.dur) || 0,
        source: row.source || 'player'
      }));
    } catch { return []; }
  }
  window.fetchCortexCloudListens = fetchCloudListens;

  async function recordScrobble(track) {
    scrobbledCurrent = true;
    const entry = {
      t: Date.now(),
      artist: track.artist || 'Local',
      title: track.title || 'Sans titre',
      album: track.album || 'Cørtex Player',
      cover: safeCover(track.cover),
      dur: isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : (track.duration || 0),
      source: 'player'
    };
    const list = getLocalListens();
    list.unshift(entry);
    localStorage.setItem(LS_LOCAL, JSON.stringify(list.slice(0, 1000)));
    const [sentCloud, sentLB] = await Promise.all([sbSaveListen(entry), postLB('single', track)]);
    scrobbleMsg = sentLB
      ? '[SCROBBLÉ : CLOUD + LISTENBRAINZ]'
      : sentCloud ? '[SCROBBLÉ : SYNC PC ↔ MOBILE]' : '[SCROBBLÉ : TRACKER LOCAL]';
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
    } catch {}
  }

  function drawBars(cv, data, playing) {
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    ctx.fillStyle = '#020d07';
    ctx.fillRect(0, 0, w, h);
    const bars = Math.min(48, Math.max(16, Math.floor(w / 10)));
    const step = w / bars, gap = 2, bw = Math.max(2, step - gap), segH = 4, segGap = 2;
    for (let i = 0; i < bars; i++) {
      const idx = Math.floor(Math.pow(i / bars, 1.35) * (data.length * 0.78));
      let v = data[idx] / 255;
      if (!playing && v < 0.02) v = 0.03;
      const barH = Math.round(v * (h - 6)), x = Math.round(i * step);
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
      bctx.fillStyle = '#020d07'; bctx.fillRect(0, 0, w, h);
    }
    const bctx = waterfallBuffer.getContext('2d');
    if (playing) {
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
      if (miniCanvasEl && miniCanvasEl.isConnected) drawBars(miniCanvasEl, data, playing);
    };
    rafId = requestAnimationFrame(loop);
  }

  // --- Contrôles lecture ---
  async function loadTracks(force = false) {
    if (tracksLoaded && !force) return;
    tracks = (await dbAll()).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    tracksLoaded = true;
  }

  async function playIndex(idx) {
    if (!tracks.length) return;
    currentIdx = ((idx % tracks.length) + tracks.length) % tracks.length;
    const tr = tracks[currentIdx];
    if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
    playedSec = 0; lastTime = 0; scrobbledCurrent = false; scrobbleMsg = '';
    if (tr.type === 'local' && tr.blob) {
      audio.removeAttribute('crossorigin');
      currentUrl = URL.createObjectURL(tr.blob);
      audio.src = currentUrl;
    } else if (tr.url || tr.remoteUrl) {
      audio.crossOrigin = 'anonymous';
      audio.src = tr.url || tr.remoteUrl;
    }
    ensureAudioGraph();
    try { await audio.play(); postLB('playing_now', tr); }
    catch { scrobbleMsg = '[ERREUR DE LECTURE]'; }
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
    const now = audio.currentTime, delta = now - lastTime;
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
    const tr = tracks[currentIdx], playing = !audio.paused && !audio.ended;
    document.querySelectorAll('.pl-toggle').forEach(b => b.textContent = playing ? '❚❚' : '▶');
    const nowTitle = document.getElementById('pl-title'), nowArt = document.getElementById('pl-artist'), scr = document.getElementById('pl-scr');
    const nowCov = document.getElementById('pl-cover');
    if (nowTitle) nowTitle.textContent = tr ? tr.title : 'Aucune piste sélectionnée';
    if (nowArt) nowArt.textContent = tr ? tr.artist : 'Importe un fichier audio ou une URL';
    if (scr) scr.textContent = scrobbleMsg || (tr && !scrobbledCurrent ? 'En attente de scrobble (50 % / 4 min)...' : '');
    if (nowCov && tr) nowCov.innerHTML = coverBox(tr.cover, tr.title || tr.artist, 'md');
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
      ${coverBox(tr.cover, tr.title || tr.artist, 'xs')}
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
    const colorCovers = localStorage.getItem('cortex.colorCovers') === '1';
    document.body.classList.toggle('color-covers', colorCovers);
    await loadTracks();
    const tr = tracks[currentIdx], playing = !audio.paused && !audio.ended;
    const savedToken = localStorage.getItem(LS_TOKEN) || '';
    const sbUrl = localStorage.getItem(LS_SB_URL) || 'https://xmwmumbvatjxmxwzflxj.supabase.co', sbKey = localStorage.getItem(LS_SB_KEY) || '', sbBucket = localStorage.getItem(LS_SB_BUCKET) || 'cortex-audio';
    const r2Url = localStorage.getItem(LS_R2_URL) || DEFAULT_R2_URL, r2Key = localStorage.getItem(LS_R2_KEY) || '';
    const localCount = getLocalListens().length;

    root.innerHTML = `
      <div class="pl-head-row">
        <div>
          <h1>Lecteur Audio</h1>
          <p class="sub" style="margin-bottom:6px">Lecture intégrée · Spectrogramme CRT · ${localCount} écoute${localCount > 1 ? 's' : ''} locale${localCount > 1 ? 's' : ''}</p>
        </div>
        <label class="crt-check"><input type="checkbox" id="pl-cov-color" ${colorCovers ? 'checked' : ''}><span>Couleurs pochettes</span></label>
      </div>

      <section class="card pl-deck">
        <h2>${vizMode === 'waterfall' ? 'Spectrogramme' : 'Spectre audio'}</h2>
        <div class="pl-viz-wrap">
          <canvas id="pl-viz" width="640" height="140"></canvas>
          <div class="pl-viz-btns">
            <button class="crt-btn ${vizMode === 'waterfall' ? 'on' : ''}" data-viz="waterfall">Spectrogramme</button>
            <button class="crt-btn ${vizMode === 'bars' ? 'on' : ''}" data-viz="bars">Spectre</button>
          </div>
        </div>
        <div class="pl-now-wrap">
          <div id="pl-cover">${coverBox(tr?.cover, tr?.title || 'C', 'md')}</div>
          <div class="pl-now">
            <b id="pl-title">${esc(tr ? tr.title : 'Aucune piste sélectionnée')}</b>
            <span id="pl-artist" class="lbl">${esc(tr ? tr.artist : 'Importe un fichier audio ou une URL')}</span>
            <span id="pl-scr" class="tag pl-scr">${esc(scrobbleMsg)}</span>
          </div>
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
            <div class="lbl" style="font-size:16px">Pochettes extraites des tags ID3/FLAC ou cherchées automatiquement.</div>
            <div class="pl-url-form">
              <input id="pl-url" placeholder="URL audio directe (https://...mp3)" class="crt-in">
              <div style="display:flex;gap:8px">
                <input id="pl-u-artist" placeholder="Artiste" class="crt-in">
                <input id="pl-u-title" placeholder="Titre" class="crt-in">
              </div>
              <input id="pl-u-cover" placeholder="URL pochette (optionnel, sinon auto)" class="crt-in">
              <button class="crt-btn" id="pl-add-url">+ Ajouter URL</button>
            </div>
            <div class="pl-sync-row">
              <button class="crt-btn" id="pl-export">Exporter (.json)</button>
              <label class="crt-btn">Importer (.json)<input id="pl-imp-json" type="file" accept=".json,application/json" hidden></label>
            </div>
          </div>
        </section>

        <section class="card">
          <h2>Bibliothèque partagée (PC ↔ Mobile)</h2>
          <div class="lbl" style="font-size:16px;margin-bottom:8px">Audio sur <b>Cloudflare R2 (10 Go gratuits, sans limite 50 Mo)</b> + liste sur <b>Supabase</b>. Clés stockées uniquement sur cet appareil.</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <label class="lbl" style="font-size:15px">URL Worker R2</label>
            <input id="r2-url" value="${esc(r2Url)}" placeholder="URL Worker Cloudflare R2" class="crt-in">
            <label class="lbl" style="font-size:15px">Clé d'upload R2 (X-Cortex-Key)</label>
            <input id="r2-key" type="password" value="${esc(r2Key)}" placeholder="Clé d'upload R2 (X-Cortex-Key)" class="crt-in">
            <label class="lbl" style="font-size:15px">URL Supabase</label>
            <input id="sb-url" value="${esc(sbUrl)}" placeholder="https://xxxx.supabase.co" class="crt-in">
            <label class="lbl" style="font-size:15px">Clé Supabase (commence par sb_publishable_...)</label>
            <input id="sb-key" type="password" value="${esc(sbKey)}" placeholder="Clé publishable Supabase (sb_publishable_...)" class="crt-in">
            <div style="display:flex;gap:8px;margin-top:4px">
              <input id="sb-bucket" value="${esc(sbBucket)}" placeholder="Bucket (ex: cortex-audio)" class="crt-in" style="flex:1">
              <button class="crt-btn" id="sb-save">Sauver</button>
              <button class="crt-btn" id="sb-sync">⇄ Sync</button>
            </div>
          </div>
          <div id="sb-msg" class="lbl" style="font-size:16px;margin-top:6px">${esc(syncStatus || (sbUrl && sbKey ? '[SUPABASE PRÊT]' : '[NON CONFIGURÉ]'))}</div>
          <div id="sb-prog" class="sb-usage" hidden></div>
          <div id="sb-usage" class="sb-usage"></div>
          <details class="crt-details">
            <summary>SQL à coller une fois dans Supabase</summary>
            <pre>create table cortex_tracks (
  id text primary key, title text, artist text,
  album text, cover text, audio_url text, added_at bigint
);
alter table cortex_tracks disable row level security;
-- Créer aussi un bucket Storage public nommé "cortex-audio"</pre>
          </details>
          <div style="display:flex;gap:8px;margin-top:10px;padding-top:10px;border-top:1px dashed var(--g4)">
            <input id="pl-token" type="password" value="${esc(savedToken)}" placeholder="User token ListenBrainz (scrobble)" class="crt-in" style="flex:1">
            <button class="crt-btn" id="pl-save-tok">OK</button>
          </div>
        </section>
      </div>

      <section class="card">
        <h2>Bibliothèque (${tracks.length})</h2>
        <div class="pl-lib-bar">
          <span class="lbl" style="font-size:16px">${tracks.length} piste${tracks.length > 1 ? 's' : ''}</span>
          ${tracks.length ? '<button class="crt-btn crt-danger" id="pl-clear-all">Tout vider</button>' : ''}
        </div>
        <div id="pl-list">
          ${tracks.length ? tracks.map((t, i) => `
            <div class="row pl-item ${i === currentIdx ? 'active' : ''}" data-i="${i}">
              ${coverBox(t.cover, t.title || t.artist, 'sm')}
              <div class="pl-item-main" data-play="${i}">
                <b>${esc(t.title)}</b>
                <span class="lbl">${esc(t.artist)} · ${t.synced ? '[CLOUD]' : t.type === 'local' ? '[LOCAL]' : '[URL]'}</span>
              </div>
              <button class="crt-btn pl-del" data-del="${esc(t.id)}" title="Supprimer">×</button>
            </div>`).join('') : '<div class="lbl">Aucune piste importée pour le moment.</div>'}
        </div>
      </section>`;

    canvasEl = root.querySelector('#pl-viz');
    startVizLoop();

    // Rafraîchit l'indicateur d'usage cloud (R2 10 Go ou Supabase 1 Go)
    const renderUsage = () => {
      const box = root.querySelector('#sb-usage');
      if (!box) return;
      if (!sbUsage) { box.innerHTML = '<div class="lbl" style="font-size:15px">Stockage cloud : lecture...</div>'; return; }
      const pct = Math.min(100, (sbUsage.bytes / sbUsage.limit) * 100);
      box.innerHTML = `
        <div class="sb-usage-head"><span>Stockage cloud (${sbUsage.count} fichier${sbUsage.count > 1 ? 's' : ''})</span><span>${fmtBytes(sbUsage.bytes)} / ${sbUsage.label || '10 Go (R2)'} (${pct.toFixed(pct < 1 ? 2 : 1)} %)</span></div>
        <div class="sb-usage-bar"><i style="width:${Math.max(pct, sbUsage.bytes > 0 ? 1 : 0)}%"></i></div>`;
    };
    renderUsage();
    sbGetUsage().then(u => { sbUsage = u; renderUsage(); });

    root.querySelector('#pl-cov-color').onchange = e => {
      const on = e.target.checked;
      localStorage.setItem('cortex.colorCovers', on ? '1' : '0');
      document.body.classList.toggle('color-covers', on);
    };
    root.querySelectorAll('[data-viz]').forEach(b => b.onclick = () => {
      vizMode = b.dataset.viz; localStorage.setItem(LS_VIZ, vizMode); renderPlayer(root);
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
        let cover = await extractEmbeddedCover(f);
        if (!cover) cover = await fetchOnlineCover(artist, title);
        await dbPut({ id: `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: 'local', title, artist, album: 'Local', cover, blob: f, addedAt: Date.now(), synced: false });
      }
      await loadTracks(true);
      renderPlayer(root);
    };
    root.querySelector('#pl-add-url').onclick = async () => {
      const url = root.querySelector('#pl-url').value.trim(); if (!url) return;
      const artist = root.querySelector('#pl-u-artist').value.trim() || 'Stream';
      const title = root.querySelector('#pl-u-title').value.trim() || url.split('/').pop().split('?')[0] || 'Piste URL';
      let cover = root.querySelector('#pl-u-cover').value.trim();
      if (!cover) cover = await fetchOnlineCover(artist, title);
      await dbPut({ id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: 'url', url, title, artist, album: 'URL', cover, addedAt: Date.now(), synced: false });
      await loadTracks(true);
      renderPlayer(root);
    };
    root.querySelector('#pl-export').onclick = () => {
      const urlTracks = tracks.filter(t => t.type === 'url' || t.remoteUrl).map(t => ({ title: t.title, artist: t.artist, url: t.url || t.remoteUrl, cover: t.cover && t.cover.startsWith('http') ? t.cover : '', album: t.album }));
      const blob = new Blob([JSON.stringify(urlTracks, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cortex-playlist.json'; a.click();
    };
    root.querySelector('#pl-imp-json').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const list = JSON.parse(await f.text());
        for (const t of list) if (t && t.url) await dbPut({ id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: 'url', url: t.url, title: t.title || 'Piste', artist: t.artist || 'Stream', cover: t.cover || '', album: t.album || 'URL', addedAt: Date.now(), synced: false });
        await loadTracks(true);
        renderPlayer(root);
      } catch {}
    };
    const saveCloudInputs = () => {
      localStorage.setItem(LS_R2_URL, root.querySelector('#r2-url').value.trim() || DEFAULT_R2_URL);
      localStorage.setItem(LS_R2_KEY, root.querySelector('#r2-key').value.trim());
      localStorage.setItem(LS_SB_URL, root.querySelector('#sb-url').value.trim());
      localStorage.setItem(LS_SB_KEY, root.querySelector('#sb-key').value.trim());
      localStorage.setItem(LS_SB_BUCKET, root.querySelector('#sb-bucket').value.trim() || 'cortex-audio');
    };
    root.querySelector('#sb-save').onclick = () => {
      saveCloudInputs();
      syncStatus = '[CONFIGURATION SAUVEGARDÉE]';
      root.querySelector('#sb-msg').textContent = syncStatus;
      sbGetUsage().then(u => { sbUsage = u; renderUsage(); });
    };
    root.querySelector('#sb-sync').onclick = async () => {
      saveCloudInputs();
      const msgEl = root.querySelector('#sb-msg'), progEl = root.querySelector('#sb-prog');
      const kSb = (localStorage.getItem(LS_SB_KEY) || '').trim();
      if (kSb && !kSb.startsWith('sb_publishable_') && !kSb.startsWith('eyJ')) {
        syncStatus = '[ERREUR : la clé Supabase doit commencer par sb_publishable_... (pas la clé R2 !)]';
        msgEl.textContent = syncStatus;
        return;
      }
      msgEl.textContent = '[SYNCHRONISATION EN COURS...]';
      progEl.hidden = false;
      progEl.innerHTML = `<div class="sb-usage-head"><span>Préparation...</span><span>0 %</span></div><div class="sb-usage-bar"><i style="width:0%"></i></div>`;
      try {
        const res = await sbSyncAll(({ done, total, label }) => {
          const pct = total ? Math.round((done / total) * 100) : 100;
          msgEl.textContent = `[${label}]`;
          progEl.innerHTML = `<div class="sb-usage-head"><span>${done} / ${total} piste${total > 1 ? 's' : ''}</span><span>${pct} %</span></div><div class="sb-usage-bar"><i style="width:${pct}%"></i></div>`;
        });
        sbUsage = await sbGetUsage();
        syncStatus = `[OK : +${res.uploaded} envoyée(s), +${res.pulled} reçue(s), ${res.total} sur le cloud${res.skipped?.length ? ` · ${res.skipped.length} ignorée(s) : ${res.skipped.join(' ; ')}` : ''}]`;
        await loadTracks(true);
        renderPlayer(root);
      } catch (err) {
        progEl.hidden = true;
        syncStatus = `[ERREUR : ${err.message}]`;
        msgEl.textContent = syncStatus;
      }
    };
    root.querySelector('#pl-save-tok').onclick = () => {
      const v = root.querySelector('#pl-token').value.trim();
      localStorage.setItem(LS_TOKEN, v);
      syncStatus = v ? '[TOKEN LISTENBRAINZ ACTIF]' : '[LISTENBRAINZ LOCAL]';
      root.querySelector('#sb-msg').textContent = syncStatus;
    };
    const clearBtn = root.querySelector('#pl-clear-all');
    if (clearBtn) clearBtn.onclick = async () => {
      const hasCloud = !!sbCfg();
      const msg = hasCloud
        ? 'Vider toute la bibliothèque (local + Supabase cloud) ?'
        : 'Vider toute la bibliothèque locale ?';
      if (!confirm(msg)) return;
      audio.pause(); audio.src = '';
      if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
      currentIdx = -1; renderMini();
      await dbClear();
      if (hasCloud) {
        try { await sbClearAll(); sbUsage = await sbGetUsage(); syncStatus = '[BIBLIOTHÈQUE LOCALE ET CLOUD VIDÉES]'; }
        catch (err) { syncStatus = `[LOCAL VIDÉ, ERREUR CLOUD : ${err.message}]`; }
      } else {
        syncStatus = '[BIBLIOTHÈQUE LOCALE VIDÉE]';
      }
      await loadTracks(true);
      renderPlayer(root);
    };
    root.querySelectorAll('[data-play]').forEach(el => el.onclick = () => playIndex(Number(el.dataset.play)));
    root.querySelectorAll('[data-del]').forEach(el => el.onclick = async e => {
      e.stopPropagation();
      const id = el.dataset.del;
      const idx = tracks.findIndex(t => t.id === id);
      if (idx === currentIdx) { audio.pause(); audio.src = ''; currentIdx = -1; renderMini(); }
      else if (idx < currentIdx) currentIdx--;
      await dbDel(id);
      await loadTracks(true);
      renderPlayer(root);
    });
  }

  window.renderPlayer = renderPlayer;
})();
