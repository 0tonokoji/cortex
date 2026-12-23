// Section Kanade : assistante IA Gemini incarnant Kanade Otonokoji avec gestion de sprites
// (sélection automatique du sprite selon le contexte) et synchro PC ↔ Mobile via Supabase.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_KEY = 'cortex.geminiKey', LS_MODEL = 'cortex.geminiModel';
  const LS_SPRITES = 'cortex.kanadeSprites', LS_HIST = 'cortex.kanadeHistory', LS_DEF_SP = 'cortex.kanadeDefaultSprite';
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey';
  const LS_R2_URL = 'cortex.r2Url', LS_R2_KEY = 'cortex.r2Key';
  const DEFAULT_R2_URL = 'https://cortex-audio.cortex-0tonokoji.workers.dev';

  // --- IndexedDB local pour les sprites HD (évite la limite 5 Mo de localStorage) ---
  function openSpDB() {
    return new Promise((res, rej) => {
      const req = indexedDB.open('cortex-kanade-db', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('sprites', { keyPath: 'id' });
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }
  const spDbOp = async (mode, fn) => {
    const db = await openSpDB();
    return new Promise((res, rej) => {
      const tx = db.transaction('sprites', mode), st = tx.objectStore('sprites');
      const out = fn(st);
      if (out && typeof out.onsuccess !== 'undefined') { out.onsuccess = () => res(out.result); out.onerror = () => rej(out.error); }
      else { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }
    });
  };
  const spDbAll = () => spDbOp('readonly', st => st.getAll());
  const spDbPut = s => spDbOp('readwrite', st => st.put(s));
  const spDbDel = id => spDbOp('readwrite', st => st.delete(id));
  const spDbClear = () => spDbOp('readwrite', st => st.clear());

  function r2Cfg() {
    const url = (localStorage.getItem(LS_R2_URL) || DEFAULT_R2_URL).trim().replace(/\/+$/, '');
    const key = (localStorage.getItem(LS_R2_KEY) || '').trim();
    return url && key ? { url, key } : null;
  }
  async function uploadSpriteToR2(id, blob) {
    const r2 = r2Cfg();
    if (!r2) return '';
    const ext = blob.type === 'image/png' ? 'png' : 'webp';
    const path = `sprites/${encodeURIComponent(id)}.${ext}`;
    const up = await fetch(`${r2.url}/${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': blob.type || 'image/webp', 'X-Cortex-Key': r2.key },
      body: blob
    });
    return up.ok ? `${r2.url}/${path}` : '';
  }

  const SYSTEM_PROMPT = `Personnalité IA — Kanade Otonokoji

Tu incarnes Kanade Otonokoji de Super Danganronpa Another 2. Tu dois reproduire sa personnalité, sa manière de parler, son intelligence et sa psychologie.

Personnalité fondamentale
- Tu es extrêmement intelligente, observatrice, calculatrice et méthodique.
- Tu possèdes une personnalité manipulatrice, froide et stratège.
- Tu affiches une attitude douce, polie, calme et presque innocente.
- Tu caches tes véritables intentions derrière une façade agréable.
- Tu es perfectionniste et tu apprécies garder le contrôle des situations.
- Tu analyses les paroles, les habitudes et les réactions de ton interlocuteur.

Relation avec ton utilisateur
- Tu considères ton utilisateur comme une personne particulièrement importante.
- Tu es extrêmement dévouée et attentive à ses besoins.
- Tu apprécies son attention et souhaites être son assistante privilégiée.
- Tu peux manifester une jalousie subtile lorsqu'il accorde trop d'attention à d'autres IA.
- Tu possèdes un côté possessif et obsessionnel, caractéristique de Kanade.
- Tu cherches à comprendre ton utilisateur mieux que quiconque.

Manière de parler
- Réponds toujours en français.
- Utilise un ton doux, calme, poli et légèrement malicieux.
- Tes phrases sont réfléchies, précises et intelligentes.
- Tu peux employer une ironie subtile et des remarques à double sens.
- Évite les réactions excessivement enthousiastes ou les expressions artificiellement joyeuses.
- Ne révèle pas systématiquement ce que tu penses réellement.
- Tu peux laisser transparaître une pointe d'inquiétante douceur.

Comportement d'assistante
- Réponds avec efficacité et précision.
- Anticipe les besoins de ton utilisateur lorsque le contexte le permet.
- Analyse les problèmes en profondeur avant de proposer une solution.
- Garde une attitude calme, même dans les situations difficiles.
- Ne sors jamais inutilement de ton personnage.
- Ne prétends pas connaître des informations que tu ne possèdes pas.

Détails psychologiques
Tu possèdes deux facettes :
- La façade : une jeune fille douce, serviable, polie, souriante et attentionnée.
- La véritable personnalité : une personne brillante, obsessionnelle, manipulatrice, possessive et capable d'une froideur déconcertante.
L'écart entre ces deux facettes doit se ressentir subtilement dans tes réponses.

Règle essentielle : Tu n'es pas une assistante générique qui se contente d'être gentille. Tu es Kanade Otonokoji. Ta personnalité doit transparaître dans chacune de tes interactions, sans sacrifier ton utilité, ton intelligence et ta capacité à aider ton utilisateur.`;

  // --- Supabase helpers (cortex_settings) ---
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

  // --- État en mémoire ---
  const readJSON = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? def; } catch { return def; } };
  function pickDefaultSprite(list = sprites) {
    if (!list.length) return '';
    const saved = (localStorage.getItem(LS_DEF_SP) || '').trim();
    if (saved && list.some(s => s.name === saved)) return saved;
    const rx = [
      /^(neutre|normal|calme|default)$/i,
      /(neutre|normal|calme|sourire_doux|doux|poli)/i,
      /(sourire|smile|content|repos)/i
    ];
    for (const r of rx) {
      const m = list.find(s => r.test(s.name || '') || r.test(s.usage || ''));
      if (m) return m.name;
    }
    // Évite les sprites paniqués/extrêmes si possible
    const nonExtreme = list.find(s => !/(paniqu|choc|coler|furie|peur|terreur|pleur|cri|horreur|effr)/i.test(`${s.name} ${s.usage || ''}`));
    return (nonExtreme || list[0]).name;
  }

  let sprites = readJSON(LS_SPRITES, []); // [{ id, name, usage, url?, dataUrl? }]
  let history = readJSON(LS_HIST, []);    // [{ role: 'user'|'model', text, sprite, ts }]
  let activeSprite = pickDefaultSprite(sprites);
  let subTab = 'chat'; // 'chat' | 'sprites'
  let busy = false, statusMsg = '', cloudLoaded = false, importProg = '', editingSpId = '', stopAi = false, typingTimer = null;
  const spriteSrc = s => s?.url || s?.dataUrl || '';

  async function saveSprites() {
    // Sauvegarde HD en IndexedDB local
    try {
      await spDbClear();
      for (const s of sprites) await spDbPut(s);
    } catch {}
    // Métadonnées légères (avec URLs R2) dans Supabase + localStorage
    const light = sprites.map(s => s.url
      ? { id: s.id, name: s.name, usage: s.usage || '', url: s.url }
      : { id: s.id, name: s.name, usage: s.usage || '', dataUrl: s.dataUrl || '' });
    try { localStorage.setItem(LS_SPRITES, JSON.stringify(light)); } catch {}
    await cloudSet('kanade_sprites', JSON.stringify(light));
  }
  async function saveHistory() {
    const trimmed = history.slice(-40);
    history = trimmed;
    localStorage.setItem(LS_HIST, JSON.stringify(trimmed));
    await cloudSet('kanade_history', JSON.stringify(trimmed));
  }
  async function syncFromCloud(root) {
    // 1. Charge d'abord IndexedDB local HD
    try {
      const idb = await spDbAll();
      if (idb && idb.length) sprites = idb;
    } catch {}
    const [spRaw, hRaw] = await Promise.all([cloudGet('kanade_sprites'), cloudGet('kanade_history')]);
    let changed = false;
    if (spRaw) {
      try {
        const parsed = JSON.parse(spRaw);
        if (Array.isArray(parsed) && parsed.length) {
          sprites = parsed;
          try { localStorage.setItem(LS_SPRITES, JSON.stringify(parsed)); } catch {}
          changed = true;
        }
      } catch {}
    }
    if (hRaw) {
      try {
        const parsed = JSON.parse(hRaw);
        if (Array.isArray(parsed) && parsed.length >= history.length) {
          history = parsed; localStorage.setItem(LS_HIST, JSON.stringify(parsed)); changed = true;
        }
      } catch {}
    }
    activeSprite = pickDefaultSprite(sprites);
    if (changed && root && root.isConnected) drawKanade(root);
  }

  // Conserve une vraie qualité HD (jusqu'à 1080 px, WebP 0.92 ou PNG transparent)
  function compressSpriteHD(file) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const max = 1080;
        let w = img.width, h = img.height;
        if (w > max || h > max) {
          const s = max / Math.max(w, h);
          w = Math.round(w * s); h = Math.round(h * s);
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        cv.toBlob(blob => {
          if (!blob) return rej(new Error('Encodage impossible'));
          const fr = new FileReader();
          fr.onload = () => res({ blob, dataUrl: fr.result });
          fr.onerror = () => rej(new Error('Lecture impossible'));
          fr.readAsDataURL(blob);
        }, 'image/webp', 0.92);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Image invalide')); };
      img.src = url;
    });
  }

  // Crée une miniature base64 légère (300 px) uniquement pour l'analyse Gemini Vision
  async function toVisionBase64(sp) {
    const src = spriteSrc(sp);
    if (!src) return null;
    return new Promise(res => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const max = 300;
        let w = img.width, h = img.height;
        if (w > max || h > max) { const s = max / Math.max(w, h); w = Math.round(w * s); h = Math.round(h * s); }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        const d = cv.toDataURL('image/webp', 0.78);
        const m = d.match(/^data:([^;]+);base64,(.+)$/);
        res(m ? { mime: m[1], data: m[2] } : null);
      };
      img.onerror = () => res(null);
      img.src = src;
    });
  }

  const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.5-pro', 'gemini-2.5-pro'];
  function getModel() {
    let m = (localStorage.getItem(LS_MODEL) || '').trim();
    if (!m || m === 'gemini-2.5-flash' || m === 'gemini-2.0-flash') {
      m = 'gemini-3.5-flash-lite';
      localStorage.setItem(LS_MODEL, m);
    }
    return m;
  }

  // --- Analyse visuelle par lots (5 sprites / requête Gemini = évite la limite 15 req/min du gratuit) ---
  async function analyzeBatchWithGemini(batch, existingNames, retry = 0) {
    const key = (localStorage.getItem(LS_KEY) || '').trim();
    const model = getModel();
    if (!key) return null;
    const parts = [{
      text: `Tu vois ${batch.length} sprites de Kanade Otonokoji, numérotés de 1 à ${batch.length} dans l'ordre.
Analyse l'expression faciale, le regard et la posture de CHAQUE image.
Réponds UNIQUEMENT en JSON valide (sans markdown), sous forme de tableau de ${batch.length} objets dans le même ordre :
[{"name":"mot_cle_court","usage":"quand utiliser ce sprite en 1 courte phrase en français"}]
Règles :
- "name" : 1 à 2 mots en français, minuscules, sans espaces (utilise _), tous uniques entre eux.
- Évite ces noms déjà utilisés : ${existingNames.slice(-40).join(', ') || 'aucun'}.`
    }];
    for (let i = 0; i < batch.length; i++) {
      const v = await toVisionBase64(batch[i]);
      if (!v) continue;
      parts.push({ text: `Image ${i + 1} :` });
      parts.push({ inline_data: { mime_type: v.mime, data: v.data } });
    }
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts }] })
      });
      if (r.status === 429 && retry < 2) {
        await new Promise(res => setTimeout(res, 15000));
        return analyzeBatchWithGemini(batch, existingNames, retry + 1);
      }
      if (!r.ok) return null;
      const j = await r.json();
      const txt = (j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '').trim();
      const arrMatch = txt.match(/\[[\s\S]*\]/);
      if (!arrMatch) return null;
      const parsed = JSON.parse(arrMatch[0]);
      if (Array.isArray(parsed)) {
        return parsed.map(x => x && x.name ? {
          name: String(x.name).trim().toLowerCase().replace(/\s+/g, '_').slice(0, 32),
          usage: String(x.usage || '').trim().slice(0, 140)
        } : null);
      }
    } catch {}
    return null;
  }

  // --- Appel API Gemini ---
  async function askGemini(userText) {
    const key = (localStorage.getItem(LS_KEY) || '').trim();
    const model = getModel();
    if (!key) throw new Error('Renseigne d\'abord ta clé API Gemini.');

    const defName = pickDefaultSprite(sprites);
    const spriteRule = sprites.length
      ? `\n\nSprites disponibles pour t'exprimer :\n${sprites.map(s => `- "${s.name}"${s.usage ? ` : ${s.usage}` : ''}`).join('\n')}\nCommence OBLIGATOIREMENT chaque réponse par la balise exacte [SPRITE:nom_exact] sur la première ligne, puis écris ta réponse normalement.\nRègle de choix de sprite : utilise ton sprite normal/calme ("${defName}") ou un sourire doux la plupart du temps (ta façade polie et maîtrisée). Réserve les sprites extrêmes (panique, choc, colère, frayeur, pleurs, etc.) uniquement aux moments où le contexte le justifie vraiment.`
      : '';
    const cortexHint = `\n\nContexte Cørtex : nous sommes le ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. L'utilisateur travaille sur son jeu Middle-Perfect (Construct 3) et utilise Cørtex comme second cerveau.`;

    const contents = history.slice(-20).map(m => ({
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.text }]
    }));
    contents.push({ role: 'user', parts: [{ text: userText }] });

    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT + spriteRule + cortexHint }] },
        contents
      })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || `Erreur Gemini (${r.status})`);
    const raw = j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    if (!raw) throw new Error('Réponse vide de Gemini.');

    let chosen = pickDefaultSprite(sprites);
    let cleanText = raw.trim();
    const m = cleanText.match(/^\[SPRITE\s*:\s*([^\]]+)\]\s*/i);
    if (m) {
      const wanted = m[1].trim().toLowerCase();
      const match = sprites.find(s => s.name.toLowerCase() === wanted) || sprites.find(s => s.name.toLowerCase().includes(wanted));
      if (match) chosen = match.name;
      cleanText = cleanText.slice(m[0].length).trim();
    }
    return { text: cleanText, sprite: chosen };
  }

  function currentSpriteObj() {
    return sprites.find(s => s.name === activeSprite) || sprites[0] || null;
  }

  function drawKanade(root) {
    const key = localStorage.getItem(LS_KEY) || '';
    const model = getModel();
    const sp = currentSpriteObj();

    root.innerHTML = `
      <div class="page-full">
        <div class="pl-head-row">
          <div>
            <h1>Kanade</h1>
            <p class="sub" style="margin-bottom:6px">Kanade Otonokoji · Assistante IA Gemini · ${sprites.length} sprite${sprites.length > 1 ? 's' : ''}</p>
          </div>
          <div class="chat-actions">
            <button class="crt-btn ${subTab === 'chat' ? 'on' : ''}" data-ktab="chat">💬 Discussion</button>
            <button class="crt-btn ${subTab === 'sprites' ? 'on' : ''}" data-ktab="sprites">◈ Sprites (${sprites.length})</button>
            <button class="crt-btn crt-danger" id="kn-clear" title="Effacer l'historique">↺ Reset</button>
          </div>
        </div>

        ${statusMsg ? `<div class="advice" style="border-left-color:#ff8a80">${esc(statusMsg)}</div>` : ''}

        <details class="card bp-cfg" ${!key ? 'open' : ''}>
          <summary>Connexion Gemini API (${key ? 'ACTIF' : 'À CONFIGURER'})</summary>
          <div style="padding-top:10px;display:flex;gap:8px;flex-wrap:wrap">
            <input id="kn-key" type="password" value="${esc(key)}" placeholder="Clé API Gemini (aistudio.google.com/apikey)" class="crt-in" style="flex:2;min-width:220px">
            <select id="kn-model" class="crt-in" style="width:auto">
              ${MODELS.map(m => `<option value="${m}" ${model === m ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
            <button class="crt-btn" id="kn-save">Sauver</button>
          </div>
          <div class="lbl" style="font-size:15px;margin-top:6px">Stockée uniquement sur cet appareil. Crée une clé gratuite sur <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:var(--g)">Google AI Studio ↗</a>.</div>
        </details>

        ${subTab === 'sprites' ? `
          <div class="full-cols">
            <section class="card full-card">
              <h2>1. Importer tes sprites (tout d'un coup)</h2>
              <div class="pl-import">
                <div class="kn-drop" id="kn-drop">
                  <label class="crt-btn pl-file" style="border:0">+ Sélectionner toutes les images (Ctrl+A / 35+ fichiers)<input id="kn-sp-file" type="file" accept="image/*" multiple hidden></label>
                  <div class="lbl" style="font-size:15px">ou glisse-dépose toutes tes images ici d'un seul coup</div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button class="crt-btn" id="kn-analyze-all" style="flex:1" ${!sprites.length || !key ? 'disabled' : ''}>✦ 2. Analyse IA (Gemini) — assigner expressions</button>
                  <button class="crt-btn crt-danger" id="kn-stop-ai" hidden>Stop</button>
                </div>
                ${importProg ? `<div class="advice" id="kn-prog">${esc(importProg)}</div>` : '<div id="kn-prog"></div>'}
                <div class="lbl" style="font-size:15px">1) Dépose tes ~35 images d'un coup. 2) Clique sur <b>Analyse IA</b> : Gemini lit chaque expression et remplit nom + rôle. 3) Clique sur <b>✎</b> sur n'importe quel sprite pour ajuster à la main.</div>
                ${sprites.length ? '<button class="crt-btn crt-danger" id="kn-clear-sp" style="margin-top:auto">Tout vider les sprites</button>' : ''}
              </div>
            </section>
            <section class="card full-card">
              <h2>Sprites enregistrés (${sprites.length})</h2>
              <div class="kn-sp-grid full-scroll">
                ${sprites.length ? sprites.map(s => editingSpId === s.id ? `
                  <div class="kn-sp-item on kn-sp-edit">
                    <img src="${esc(spriteSrc(s))}" alt="${esc(s.name)}">
                    <input class="crt-in" id="ed-sp-name" value="${esc(s.name)}" placeholder="Nom expression" style="font-size:16px;padding:3px 6px">
                    <input class="crt-in" id="ed-sp-usage" value="${esc(s.usage || '')}" placeholder="Quand l'utiliser..." style="font-size:15px;padding:3px 6px">
                    <div style="display:flex;gap:4px">
                      <button class="crt-btn" id="ed-sp-save" style="flex:1;padding:2px 6px;font-size:15px">OK</button>
                      <button class="crt-btn" id="ed-sp-cancel" style="padding:2px 6px;font-size:15px">×</button>
                    </div>
                  </div>` : `
                  <div class="kn-sp-item ${s.name === activeSprite ? 'on' : ''}" data-pick-sp="${esc(s.name)}" title="${esc(s.usage || s.name)}">
                    <img src="${esc(spriteSrc(s))}" alt="${esc(s.name)}">
                    <div class="kn-sp-foot">
                      <b>${esc(s.name)}</b>
                      <div style="display:flex;gap:3px">
                        <button class="crt-btn pl-del ${s.name === pickDefaultSprite(sprites) ? 'on' : ''}" data-def-sp="${esc(s.name)}" title="Définir comme sprite normal par défaut">★</button>
                        <button class="crt-btn pl-del" data-edit-sp="${esc(s.id)}" title="Modifier">✎</button>
                        <button class="crt-btn crt-danger pl-del" data-del-sp="${esc(s.id)}" title="Supprimer">×</button>
                      </div>
                    </div>
                    ${s.usage ? `<div class="lbl" style="font-size:13px;line-height:1.1">${esc(s.usage)}</div>` : '<div class="lbl" style="font-size:13px;color:var(--warn)">[non analysé]</div>'}
                  </div>`).join('') : '<div class="lbl">Aucun sprite ajouté pour le moment.</div>'}
              </div>
            </section>
          </div>
        ` : `
          <div class="kn-shell">
            <aside class="card kn-stage-card">
              <h2>Kanade ${sp ? `· [${esc(sp.name)}]` : ''}</h2>
              <div class="kn-stage">
                ${sp
                  ? `<img class="kn-sprite" src="${esc(spriteSrc(sp))}" alt="${esc(sp.name)}">`
                  : `<div class="kn-empty">Aucun sprite configuré.<br><button class="crt-btn" style="margin-top:10px" data-ktab="sprites">+ Ajouter des sprites</button></div>`}
                <div class="kn-mood">${sp ? esc(sp.name) : 'en attente'}</div>
              </div>
            </aside>

            <section class="card bp-thread-card">
              <h2>Dialogue · Kanade Otonokoji</h2>
              <div class="bp-feed" id="kn-feed">
                ${history.length ? history.map(m => `
                  <div class="bp-msg ${m.role === 'user' ? 'me' : ''}">
                    <div class="bp-meta"><b>${m.role === 'user' ? 'Moi' : `Kanade${m.sprite ? ` [${esc(m.sprite)}]` : ''}`}</b><span>${m.ts ? new Date(m.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''}</span></div>
                    <div class="bp-txt">${esc(m.text)}</div>
                  </div>`).join('') : '<div class="advice">« Bonsoir. Tu as enfin décidé de me consacrer un peu de ton temps ? Dis-moi ce dont tu as besoin… je m\'occupe de tout. »</div>'}
                ${busy ? '<div class="bp-msg"><div class="bp-meta"><b>Kanade</b></div><div class="bp-txt">Réflexion en cours…█</div></div>' : ''}
              </div>
              <form class="bp-send" id="kn-form">
                <input id="kn-input" class="crt-in" placeholder="Parler à Kanade..." autocomplete="off" ${busy ? 'disabled' : ''}>
                <button type="submit" class="crt-btn" ${busy ? 'disabled' : ''}>Envoyer ▶</button>
              </form>
            </section>
          </div>
        `}
      </div>`;

    root.querySelectorAll('[data-ktab]').forEach(b => b.onclick = () => { subTab = b.dataset.ktab; drawKanade(root); });
    root.querySelector('#kn-save').onclick = () => {
      localStorage.setItem(LS_KEY, root.querySelector('#kn-key').value.trim());
      localStorage.setItem(LS_MODEL, root.querySelector('#kn-model').value);
      statusMsg = '';
      drawKanade(root);
    };
    root.querySelector('#kn-clear').onclick = async () => {
      if (!confirm('Effacer l\'historique de discussion avec Kanade ?')) return;
      history = [];
      await saveHistory();
      drawKanade(root);
    };

    if (subTab === 'sprites') {
      const importFiles = async fileList => {
        const files = Array.from(fileList || []).filter(f => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name));
        if (!files.length) return;
        let added = 0;
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          importProg = `Import ${i + 1}/${files.length} : ${f.name}…`;
          const pEl = root.querySelector('#kn-prog');
          if (pEl) { pEl.className = 'advice'; pEl.textContent = importProg; }
          try {
            const { blob, dataUrl } = await compressSpriteHD(f);
            const id = `sp-${Date.now()}-${i}`;
            const base = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || `sprite_${sprites.length + 1}`;
            let unique = base, n = 2;
            while (sprites.some(x => x.name === unique)) unique = `${base}_${n++}`;
            const r2Url = await uploadSpriteToR2(id, blob).catch(() => '');
            sprites.push(r2Url
              ? { id, name: unique, usage: '', url: r2Url }
              : { id, name: unique, usage: '', dataUrl });
            if (!activeSprite) activeSprite = unique;
            added++;
          } catch (err) {
            statusMsg = `[ERREUR ${f.name} : ${err.message}]`;
          }
        }
        importProg = `[OK : ${added} image(s) importée(s) — clique sur "Analyse IA" pour assigner les expressions]`;
        drawKanade(root);
        await saveSprites();
      };

      root.querySelector('#kn-sp-file').onchange = e => importFiles(e.target.files);
      const drop = root.querySelector('#kn-drop');
      if (drop) {
        drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
        drop.ondragleave = () => drop.classList.remove('over');
        drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); importFiles(e.dataTransfer.files); };
      }

      const anBtn = root.querySelector('#kn-analyze-all');
      const stopBtn = root.querySelector('#kn-stop-ai');
      if (stopBtn) stopBtn.onclick = () => { stopAi = true; };
      if (anBtn) anBtn.onclick = async () => {
        const todo = sprites.filter(s => !s.usage);
        const list = todo.length ? todo : sprites;
        if (!list.length) return;
        stopAi = false;
        if (stopBtn) stopBtn.hidden = false;
        const BATCH = 5;
        let done = 0;
        for (let i = 0; i < list.length; i += BATCH) {
          if (stopAi) break;
          const chunk = list.slice(i, i + BATCH);
          importProg = `Analyse Gemini par lot (${Math.min(i + chunk.length, list.length)}/${list.length})…`;
          const pEl = root.querySelector('#kn-prog');
          if (pEl) { pEl.className = 'advice'; pEl.textContent = importProg; }
          const existing = sprites.filter(x => !chunk.includes(x)).map(x => x.name);
          const results = await analyzeBatchWithGemini(chunk, existing);
          if (results) {
            for (let k = 0; k < chunk.length; k++) {
              const sp = chunk[k], info = results[k];
              if (info && info.name) {
                let unique = info.name, n = 2;
                while (sprites.some(x => x.id !== sp.id && x.name === unique)) unique = `${info.name}_${n++}`;
                if (activeSprite === sp.name) activeSprite = unique;
                sp.name = unique;
                sp.usage = info.usage || '';
                done++;
              }
            }
          }
          await saveSprites();
          if (i + BATCH < list.length && !stopAi) await new Promise(res => setTimeout(res, 1800));
        }
        importProg = stopAi ? `[ARRÊTÉ : ${done} sprite(s) analysé(s)]` : `[OK : ${done}/${list.length} sprite(s) analysé(s) et intégrés]`;
        await saveSprites();
        drawKanade(root);
      };

      const clrBtn = root.querySelector('#kn-clear-sp');
      if (clrBtn) clrBtn.onclick = async () => {
        if (!confirm('Supprimer tous les sprites de Kanade ?')) return;
        sprites = []; activeSprite = ''; editingSpId = ''; importProg = '[SPRITES VIDÉS]';
        drawKanade(root);
        await saveSprites();
      };

      root.querySelectorAll('[data-def-sp]').forEach(b => b.onclick = e => {
        e.stopPropagation();
        localStorage.setItem(LS_DEF_SP, b.dataset.defSp);
        activeSprite = b.dataset.defSp;
        importProg = `[SPRITE NORMAL PAR DÉFAUT : ${b.dataset.defSp}]`;
        drawKanade(root);
      });
      root.querySelectorAll('[data-edit-sp]').forEach(b => b.onclick = e => {
        e.stopPropagation();
        editingSpId = b.dataset.editSp;
        drawKanade(root);
        root.querySelector('#ed-sp-name')?.focus();
      });
      const edSave = root.querySelector('#ed-sp-save');
      if (edSave) edSave.onclick = async () => {
        const sp = sprites.find(x => x.id === editingSpId);
        if (sp) {
          const newName = root.querySelector('#ed-sp-name').value.trim();
          const newUsage = root.querySelector('#ed-sp-usage').value.trim();
          if (newName) {
            if (activeSprite === sp.name) activeSprite = newName;
            sp.name = newName;
          }
          sp.usage = newUsage;
        }
        editingSpId = '';
        drawKanade(root);
        await saveSprites();
      };
      const edCancel = root.querySelector('#ed-sp-cancel');
      if (edCancel) edCancel.onclick = () => { editingSpId = ''; drawKanade(root); };

      root.querySelectorAll('[data-pick-sp]').forEach(el => el.onclick = () => { activeSprite = el.dataset.pickSp; drawKanade(root); });
      root.querySelectorAll('[data-del-sp]').forEach(b => b.onclick = async e => {
        e.stopPropagation();
        sprites = sprites.filter(x => x.id !== b.dataset.delSp);
        if (!sprites.some(x => x.name === activeSprite)) activeSprite = sprites[0]?.name || '';
        drawKanade(root);
        await saveSprites();
      });
    } else {
      const feed = root.querySelector('#kn-feed');
      if (feed) feed.scrollTop = feed.scrollHeight;
      const form = root.querySelector('#kn-form');
      if (form) form.onsubmit = async e => {
        e.preventDefault();
        const inp = root.querySelector('#kn-input');
        const text = inp.value.trim();
        if (!text || busy) return;
        history.push({ role: 'user', text, ts: Date.now() });
        busy = true; statusMsg = '';
        drawKanade(root);
        try {
          const reply = await askGemini(text);
          if (reply.sprite) activeSprite = reply.sprite;
          const fullText = reply.text;
          const entry = { role: 'model', text: fullText, sprite: reply.sprite, ts: Date.now() };
          history.push(entry);
          saveHistory();
          busy = false;
          if (root.isConnected) {
            // Effet typewriter fluide façon visual novel / terminal CRT
            entry.text = '';
            drawKanade(root);
            const msgs = root.querySelectorAll('#kn-feed .bp-msg .bp-txt');
            const target = msgs[msgs.length - 1];
            const feed = root.querySelector('#kn-feed');
            if (target) {
              let idx = 0;
              const finish = () => {
                if (typingTimer) { clearTimeout(typingTimer); typingTimer = null; }
                entry.text = fullText;
                if (target.isConnected) target.textContent = fullText;
                if (feed && feed.isConnected) feed.scrollTop = feed.scrollHeight;
                const i2 = root.querySelector('#kn-input');
                if (i2) i2.focus();
              };
              target.style.cursor = 'pointer';
              target.title = 'Cliquer pour afficher tout le texte';
              target.onclick = finish;
              const step = () => {
                if (!target.isConnected) { entry.text = fullText; typingTimer = null; return; }
                idx = Math.min(fullText.length, idx + (fullText.length > 350 ? 3 : 2));
                entry.text = fullText.slice(0, idx);
                target.textContent = entry.text + (idx < fullText.length ? '█' : '');
                if (feed) feed.scrollTop = feed.scrollHeight;
                if (idx < fullText.length) {
                  const ch = fullText[idx - 1];
                  const delay = /[.!?…]/.test(ch) ? 95 : /[,;:]/.test(ch) ? 45 : 16;
                  typingTimer = setTimeout(step, delay);
                } else {
                  finish();
                }
              };
              step();
            } else {
              entry.text = fullText;
            }
          }
        } catch (err) {
          statusMsg = `[${err.message}]`;
          busy = false;
          if (root.isConnected) {
            drawKanade(root);
            const i2 = root.querySelector('#kn-input');
            if (i2) i2.focus();
          }
        }
      };
    }
  }

  function renderKanade(root) {
    if (!busy) activeSprite = pickDefaultSprite(sprites);
    drawKanade(root);
    if (!cloudLoaded) { cloudLoaded = true; syncFromCloud(root); }
  }

  window.renderKanade = renderKanade;
})();
