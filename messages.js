// Hub Messagerie unifiée (Beeper) : lancement direct beeper:// sur PC & mobile + checklist des réseaux connectés (sync Supabase).
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_SB_URL = 'cortex.sbUrl', LS_SB_KEY = 'cortex.sbKey', LS_CHAT = 'cortex.chatSetup';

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

  const NETWORKS = [
    { id: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com/', desc: 'Discussions & groupes WhatsApp' },
    { id: 'instagram', name: 'Instagram DM', url: 'https://www.instagram.com/direct/inbox/', desc: 'Messages privés Instagram' },
    { id: 'sms', name: 'SMS / Google Messages', url: 'https://messages.google.com/web/', desc: 'SMS & RCS du téléphone' },
    { id: 'discord', name: 'Discord', url: 'https://discord.com/app', desc: 'Serveurs & DM Discord (optionnel)' }
  ];

  function readLocal() {
    try { const d = JSON.parse(localStorage.getItem(LS_CHAT) || 'null'); if (d && typeof d === 'object') return d; } catch {}
    return {};
  }
  let state = readLocal();
  let isSynced = false;

  async function syncFromCloud(root) {
    const raw = await cloudGet('chat_setup');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          state = parsed; isSynced = true;
          localStorage.setItem(LS_CHAT, JSON.stringify(parsed));
          if (root && root.isConnected) drawChat(root);
        }
      } catch {}
    }
  }

  async function saveState() {
    localStorage.setItem(LS_CHAT, JSON.stringify(state));
    const ok = await cloudSet('chat_setup', JSON.stringify(state));
    if (ok) isSynced = true;
  }

  function drawChat(root) {
    const linked = NETWORKS.filter(n => state[n.id]).length;
    root.innerHTML = `
      <h1>Messagerie</h1>
      <p class="sub">Boîte de réception unifiée via Beeper (WhatsApp, Instagram, SMS) · ${isSynced ? '<span class="badge reel">sync cloud</span>' : '<span class="badge demo">local</span>'}</p>

      <section class="card" style="margin-bottom:14px">
        <h2>Lancer Beeper</h2>
        <div class="chat-hero">
          <div>
            <div class="big">${linked}<small> / ${NETWORKS.length} réseaux liés</small></div>
            <div class="lbl" style="font-size:17px;margin-top:4px">Ouvre ta boîte de réception unifiée sur PC ou téléphone.</div>
          </div>
          <div class="chat-actions">
            <a class="crt-btn chat-main-btn" href="beeper://">▶ Ouvrir Beeper</a>
            <a class="crt-btn" href="https://www.beeper.com/download" target="_blank" rel="noopener">↓ Télécharger Beeper</a>
          </div>
        </div>
      </section>

      <div class="grid">
        <section class="card">
          <h2>Réseaux connectés dans Beeper</h2>
          ${NETWORKS.map(n => `
            <div class="row" style="align-items:center">
              <label class="crt-check" style="margin:0;flex:1">
                <input type="checkbox" data-net="${n.id}" ${state[n.id] ? 'checked' : ''}>
                <span><b>${esc(n.name)}</b><br><small class="lbl" style="font-size:15px">${esc(n.desc)}</small></span>
              </label>
              <a class="crt-btn" href="${n.url}" target="_blank" rel="noopener" style="font-size:15px;padding:3px 8px">Web ↗</a>
            </div>`).join('')}
        </section>

        <section class="card">
          <h2>Mise en place rapide (3 min)</h2>
          <div class="advice">1. Installe <b>Beeper Desktop</b> sur ton PC (via le bouton <b>Télécharger Beeper</b>) et <b>Beeper</b> sur ton téléphone.</div>
          <div class="advice">2. Crée ton compte gratuit Beeper (1 seul compte pour PC + mobile).</div>
          <div class="advice">3. Dans Beeper → <b>Settings → Chat Networks</b>, connecte <b>WhatsApp</b>, <b>Instagram</b> et <b>Google Messages (SMS)</b>.</div>
          <div class="advice">4. Coche les réseaux à gauche : tu peux ensuite ouvrir Beeper en un clic depuis Cørtex sur PC comme sur mobile.</div>
        </section>
      </div>`;

    root.querySelectorAll('[data-net]').forEach(cb => cb.onchange = async () => {
      state[cb.dataset.net] = cb.checked;
      drawChat(root);
      await saveState();
    });
  }

  function renderChat(root) {
    drawChat(root);
    syncFromCloud(root);
  }

  window.renderChat = renderChat;
})();
