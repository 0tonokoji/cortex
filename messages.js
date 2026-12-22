// Client Beeper intégré en DA terminal CRT via la Beeper Desktop API locale (http://localhost:23373/v1).
// Sur PC (Beeper Desktop ouvert + API activée) : liste des discussions, lecture et envoi directement dans Cørtex.
// Sur mobile : accès direct via beeper:// (l'API locale tourne sur le PC).
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_URL = 'cortex.beeperUrl', LS_TOK = 'cortex.beeperToken';
  const DEFAULT_URL = 'http://localhost:23373';

  let chats = [], activeChatId = '', messages = [], searchQ = '', statusMsg = '', pollTimer = null;

  const cfg = () => ({
    url: (localStorage.getItem(LS_URL) || DEFAULT_URL).trim().replace(/\/+$/, ''),
    token: (localStorage.getItem(LS_TOK) || '').trim()
  });

  async function bpFetch(path, opts = {}) {
    const { url, token } = cfg();
    if (!token) throw new Error('Token Beeper non renseigné.');
    const r = await fetch(`${url}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) }
    });
    if (r.status === 401 || r.status === 403) throw new Error('Token Beeper refusé (401).');
    if (!r.ok) throw new Error(`Erreur Beeper API (${r.status}).`);
    return r.json();
  }

  const normChats = res => Array.isArray(res) ? res : (res?.items || res?.chats || res?.data || []);
  const normMsgs = res => Array.isArray(res) ? res : (res?.items || res?.messages || res?.data || []);

  const netLabel = c => {
    const raw = String(c.network || c.accountID || c.service || c.id || '').toLowerCase();
    if (raw.includes('whatsapp')) return 'WA';
    if (raw.includes('insta')) return 'IG';
    if (raw.includes('sms') || raw.includes('google') || raw.includes('android')) return 'SMS';
    if (raw.includes('discord')) return 'DC';
    if (raw.includes('telegram')) return 'TG';
    if (raw.includes('messenger') || raw.includes('meta')) return 'MSG';
    return 'CHAT';
  };
  const chatName = c => c.title || c.name || c.displayName || c.participants?.items?.[0]?.fullName || c.id || 'Discussion';
  const chatId = c => c.id || c.chatID || '';
  const msgText = m => m.text || m.body || (m.attachments?.length ? '[Pièce jointe]' : '');
  const msgSender = m => m.isSender ? 'Moi' : (m.senderName || m.sender?.fullName || m.senderID || 'Contact');
  const msgTime = m => {
    const raw = m.timestamp || m.createdAt || m.date;
    if (!raw) return '';
    const d = new Date(typeof raw === 'number' && raw < 1e12 ? raw * 1000 : raw);
    return isNaN(d) ? '' : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  };

  async function loadChats(root) {
    try {
      const res = await bpFetch('/v1/chats');
      chats = normChats(res);
      statusMsg = '';
      if (!activeChatId && chats.length) activeChatId = chatId(chats[0]);
      if (activeChatId) await loadMessages(root, false);
      else if (root && root.isConnected) drawChat(root);
    } catch (e) {
      statusMsg = `[${e.message}]`;
      if (root && root.isConnected) drawChat(root);
    }
  }

  async function loadMessages(root, silent = true) {
    if (!activeChatId) return;
    try {
      const res = await bpFetch(`/v1/chats/${encodeURIComponent(activeChatId)}/messages`);
      messages = normMsgs(res).slice().reverse();
      if (!silent) statusMsg = '';
    } catch (e) {
      if (!silent) statusMsg = `[${e.message}]`;
    }
    if (root && root.isConnected) {
      drawChat(root);
      const feed = root.querySelector('#bp-feed');
      if (feed) feed.scrollTop = feed.scrollHeight;
    }
  }

  function startPolling(root) {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!root || !root.isConnected) { clearInterval(pollTimer); pollTimer = null; return; }
      if (cfg().token && activeChatId) loadMessages(root, true);
    }, 5000);
  }

  function drawChat(root) {
    const { url, token } = cfg();
    const filtered = chats.filter(c => !searchQ || chatName(c).toLowerCase().includes(searchQ.toLowerCase()));
    const active = chats.find(c => chatId(c) === activeChatId);

    root.innerHTML = `
      <div class="pl-head-row">
        <div>
          <h1>Messagerie · Beeper</h1>
          <p class="sub" style="margin-bottom:6px">WhatsApp · Instagram · SMS en direct dans Cørtex ${token && !statusMsg ? '<span class="badge reel">connecté</span>' : '<span class="badge demo">config</span>'}</p>
        </div>
        <div class="chat-actions">
          ${token ? '<button class="crt-btn" id="bp-refresh">↻ Rafraîchir</button>' : ''}
          <a class="crt-btn" href="beeper://">↗ App Beeper</a>
        </div>
      </div>

      ${statusMsg ? `<div class="advice" style="border-left-color:#ff8a80">${esc(statusMsg)}</div>` : ''}

      <details class="card bp-cfg" ${!token ? 'open' : ''}>
        <summary>Connexion Beeper Desktop API (${token ? 'ACTIF' : 'À CONFIGURER'})</summary>
        <div style="padding-top:10px;display:flex;flex-direction:column;gap:8px">
          <div class="lbl" style="font-size:16px">Dans <b>Beeper Desktop → Settings → Integrations</b>, active <b>Beeper Desktop API</b> (port 23373), clique sur <b>+</b> pour créer un <b>Access Token</b>, puis colle-le ici (stocké uniquement sur cet appareil) :</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input id="bp-url" value="${esc(url)}" placeholder="http://localhost:23373" class="crt-in" style="flex:1;min-width:180px">
            <input id="bp-tok" type="password" value="${esc(token)}" placeholder="Access Token Beeper" class="crt-in" style="flex:2;min-width:200px">
            <button class="crt-btn" id="bp-save">Connecter</button>
          </div>
          <div class="lbl" style="font-size:15px">Note : l'API tourne localement sur ton PC tant que Beeper Desktop est ouvert. Sur mobile, utilise le bouton <b>↗ App Beeper</b>. <a href="https://www.beeper.com/download" target="_blank" rel="noopener" style="color:var(--g)">Télécharger Beeper ↗</a></div>
        </div>
      </details>

      <div class="bp-shell">
        <aside class="card bp-list-card">
          <h2>Discussions (${filtered.length})</h2>
          <input id="bp-search" value="${esc(searchQ)}" placeholder="Filtrer..." class="crt-in" style="margin-bottom:8px">
          <div class="bp-list">
            ${filtered.length ? filtered.map(c => {
              const id = chatId(c), unread = Number(c.unreadCount || 0);
              return `<button class="bp-chat ${id === activeChatId ? 'active' : ''}" data-cid="${esc(id)}">
                <span class="bp-net">${netLabel(c)}</span>
                <span class="bp-cname"><b>${esc(chatName(c))}</b><small>${esc(c.preview?.text || '')}</small></span>
                ${unread > 0 ? `<span class="bp-unread">${unread}</span>` : ''}
              </button>`;
            }).join('') : `<div class="lbl" style="font-size:16px">${token ? 'Aucune discussion chargée.' : 'Connecte ton Access Token Beeper ci-dessus.'}</div>`}
          </div>
        </aside>

        <section class="card bp-thread-card">
          <h2>${active ? `[${netLabel(active)}] ${esc(chatName(active))}` : 'Conversation'}</h2>
          <div class="bp-feed" id="bp-feed">
            ${messages.length ? messages.map(m => `
              <div class="bp-msg ${m.isSender ? 'me' : ''}">
                <div class="bp-meta"><b>${esc(msgSender(m))}</b><span>${esc(msgTime(m))}</span></div>
                <div class="bp-txt">${esc(msgText(m))}</div>
              </div>`).join('') : '<div class="lbl" style="font-size:16px">Sélectionne une discussion à gauche.</div>'}
          </div>
          <form class="bp-send" id="bp-form">
            <input id="bp-input" class="crt-in" placeholder="Écrire un message..." autocomplete="off" ${active ? '' : 'disabled'}>
            <button type="submit" class="crt-btn" ${active ? '' : 'disabled'}>Envoyer ▶</button>
          </form>
        </section>
      </div>`;

    root.querySelector('#bp-save').onclick = () => {
      localStorage.setItem(LS_URL, root.querySelector('#bp-url').value.trim() || DEFAULT_URL);
      localStorage.setItem(LS_TOK, root.querySelector('#bp-tok').value.trim());
      statusMsg = '[CONNEXION À BEEPER...]';
      drawChat(root);
      loadChats(root);
    };
    const ref = root.querySelector('#bp-refresh');
    if (ref) ref.onclick = () => loadChats(root);
    root.querySelector('#bp-search').oninput = e => { searchQ = e.target.value; drawChat(root); root.querySelector('#bp-search').focus(); };
    root.querySelectorAll('[data-cid]').forEach(b => b.onclick = () => {
      activeChatId = b.dataset.cid;
      messages = [];
      drawChat(root);
      loadMessages(root, false);
    });
    root.querySelector('#bp-form').onsubmit = async e => {
      e.preventDefault();
      const inp = root.querySelector('#bp-input');
      const text = inp.value.trim();
      if (!text || !activeChatId) return;
      inp.value = '';
      try {
        await bpFetch(`/v1/chats/${encodeURIComponent(activeChatId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({ text })
        });
        await loadMessages(root, false);
      } catch (err) {
        statusMsg = `[ENVOI ÉCHOUÉ : ${err.message}]`;
        drawChat(root);
      }
    };
  }

  function renderChat(root) {
    drawChat(root);
    if (cfg().token) {
      loadChats(root);
      startPolling(root);
    }
  }

  window.renderChat = renderChat;
})();
