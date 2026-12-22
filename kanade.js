// Section Kanade : assistante IA Gemini incarnant Kanade Otonokoji avec gestion de sprites
// (sélection automatique du sprite selon le contexte) et synchro PC ↔ Mobile via Supabase.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_KEY = 'cortex.geminiKey', LS_MODEL = 'cortex.geminiModel';
  const LS_SPRITES = 'cortex.kanadeSprites', LS_HIST = 'cortex.kanadeHistory';
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey';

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
  let sprites = readJSON(LS_SPRITES, []); // [{ id, name, dataUrl }]
  let history = readJSON(LS_HIST, []);    // [{ role: 'user'|'model', text, sprite, ts }]
  let activeSprite = sprites[0]?.name || '';
  let subTab = 'chat'; // 'chat' | 'sprites'
  let busy = false, statusMsg = '', cloudLoaded = false;

  async function saveSprites() {
    localStorage.setItem(LS_SPRITES, JSON.stringify(sprites));
    await cloudSet('kanade_sprites', JSON.stringify(sprites));
  }
  async function saveHistory() {
    const trimmed = history.slice(-40);
    history = trimmed;
    localStorage.setItem(LS_HIST, JSON.stringify(trimmed));
    await cloudSet('kanade_history', JSON.stringify(trimmed));
  }
  async function syncFromCloud(root) {
    const [spRaw, hRaw] = await Promise.all([cloudGet('kanade_sprites'), cloudGet('kanade_history')]);
    let changed = false;
    if (spRaw) {
      try {
        const parsed = JSON.parse(spRaw);
        if (Array.isArray(parsed)) { sprites = parsed; localStorage.setItem(LS_SPRITES, JSON.stringify(parsed)); changed = true; }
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
    if (!activeSprite && sprites.length) activeSprite = sprites[0].name;
    if (changed && root && root.isConnected) drawKanade(root);
  }

  // Redimensionne proprement un sprite en conservant la transparence (PNG/WEBP)
  function compressSprite(file) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const max = 560;
        let w = img.width, h = img.height;
        if (w > max || h > max) {
          const s = max / Math.max(w, h);
          w = Math.round(w * s); h = Math.round(h * s);
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        const out = cv.toDataURL('image/webp', 0.86);
        res(out.startsWith('data:image/webp') ? out : cv.toDataURL('image/png'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Image invalide')); };
      img.src = url;
    });
  }

  // --- Appel API Gemini ---
  async function askGemini(userText) {
    const key = (localStorage.getItem(LS_KEY) || '').trim();
    const model = (localStorage.getItem(LS_MODEL) || 'gemini-2.5-flash').trim();
    if (!key) throw new Error('Renseigne d\'abord ta clé API Gemini.');

    const spriteNames = sprites.map(s => s.name);
    const spriteRule = spriteNames.length
      ? `\n\nSprites disponibles pour t'exprimer : ${spriteNames.map(n => `"${n}"`).join(', ')}.\nCommence OBLIGATOIREMENT chaque réponse par la balise exacte [SPRITE:nom_exact] sur la première ligne (en choisissant le sprite le plus adapté au ton et au contexte de ta réponse), puis écris ta réponse normalement.`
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

    let chosen = activeSprite || spriteNames[0] || '';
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
    const model = localStorage.getItem(LS_MODEL) || 'gemini-2.5-flash';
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
              ${['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'].map(m => `<option value="${m}" ${model === m ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
            <button class="crt-btn" id="kn-save">Sauver</button>
          </div>
          <div class="lbl" style="font-size:15px;margin-top:6px">Stockée uniquement sur cet appareil. Crée une clé gratuite sur <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:var(--g)">Google AI Studio ↗</a>.</div>
        </details>

        ${subTab === 'sprites' ? `
          <div class="full-cols">
            <section class="card full-card">
              <h2>Ajouter un sprite</h2>
              <div class="pl-import">
                <input id="kn-sp-name" placeholder="Expression / contexte (ex: neutre, sourire, froide, jalouse, calcul...)" class="crt-in">
                <div class="kn-chips">
                  ${['neutre', 'sourire', 'calcul', 'froide', 'jalouse', 'inquiétante', 'surprise', 'satisfaite'].map(n => `<button type="button" class="crt-btn kn-chip" data-chip="${n}">${n}</button>`).join('')}
                </div>
                <label class="crt-btn pl-file">+ Choisir image sprite (PNG / WEBP transparent)<input id="kn-sp-file" type="file" accept="image/*" hidden></label>
                <div class="lbl" style="font-size:15px">Kanade choisira automatiquement le sprite le plus adapté selon son humeur et ce que tu lui dis. Les sprites sont synchronisés PC ↔ Mobile.</div>
              </div>
            </section>
            <section class="card full-card">
              <h2>Sprites enregistrés (${sprites.length})</h2>
              <div class="kn-sp-grid full-scroll">
                ${sprites.length ? sprites.map(s => `
                  <div class="kn-sp-item ${s.name === activeSprite ? 'on' : ''}" data-pick-sp="${esc(s.name)}">
                    <img src="${esc(s.dataUrl)}" alt="${esc(s.name)}">
                    <div class="kn-sp-foot">
                      <b>${esc(s.name)}</b>
                      <button class="crt-btn crt-danger pl-del" data-del-sp="${esc(s.id)}" title="Supprimer">×</button>
                    </div>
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
                  ? `<img class="kn-sprite" src="${esc(sp.dataUrl)}" alt="${esc(sp.name)}">`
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
      root.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => { root.querySelector('#kn-sp-name').value = b.dataset.chip; });
      root.querySelector('#kn-sp-file').onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        const nameInput = root.querySelector('#kn-sp-name').value.trim();
        const name = nameInput || f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'neutre';
        try {
          const dataUrl = await compressSprite(f);
          sprites.push({ id: `sp-${Date.now()}`, name, dataUrl });
          activeSprite = name;
          statusMsg = '';
          drawKanade(root);
          await saveSprites();
        } catch (err) {
          statusMsg = `[ERREUR SPRITE : ${err.message}]`;
          drawKanade(root);
        }
      };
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
          history.push({ role: 'model', text: reply.text, sprite: reply.sprite, ts: Date.now() });
          await saveHistory();
        } catch (err) {
          statusMsg = `[${err.message}]`;
        } finally {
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
    drawKanade(root);
    if (!cloudLoaded) { cloudLoaded = true; syncFromCloud(root); }
  }

  window.renderKanade = renderKanade;
})();
