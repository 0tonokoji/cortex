// Client Beeper intégré en DA terminal CRT via la Beeper Desktop API locale (http://localhost:23373/v1).
// Sur PC (Beeper Desktop ouvert + API activée) : liste des discussions, lecture et envoi directement dans Cørtex.
// Sur mobile : accès direct via beeper:// (l'API locale tourne sur le PC).
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS_URL = 'cortex.beeperUrl', LS_TOK = 'cortex.beeperToken', LS_CLOSED = 'cortex.closedChats', LS_SOUND = 'cortex.notifSound';
  const DEFAULT_URL = 'http://localhost:23373';
  const SOUNDS = {
    DC: 'sounds/discord.mp3',
    IG: 'sounds/instagram.mp3',
    WA: 'sounds/whatsapp.mp3'
  };
  let soundOn = localStorage.getItem(LS_SOUND) !== '0';
  let knownChats = null, notifTimer = null, notifAudio = null;

  function playNotifSound(code) {
    if (!soundOn || !SOUNDS[code]) return;
    try {
      if (notifAudio) { notifAudio.pause(); notifAudio.currentTime = 0; }
      notifAudio = new Audio(SOUNDS[code]);
      notifAudio.volume = 0.9;
      notifAudio.play().catch(() => {});
    } catch {}
  }

  function detectNewNotifs(list) {
    const next = new Map();
    let triggeredCode = null;
    for (const c of list) {
      const id = chatId(c), unread = Number(c.unreadCount || 0), stamp = chatStamp(c);
      next.set(id, { unread, stamp });
      if (knownChats) {
        const prev = knownChats.get(id);
        const isNew = prev
          ? (unread > prev.unread || (unread > 0 && stamp && stamp !== prev.stamp))
          : (unread > 0);
        if (isNew && !triggeredCode) {
          const code = netInfo(c).code;
          if (SOUNDS[code]) triggeredCode = code;
        }
      }
    }
    knownChats = next;
    if (triggeredCode) playNotifSound(triggeredCode);
  }

  function ensureBgNotifWatcher() {
    if (notifTimer) return;
    notifTimer = setInterval(async () => {
      if (!cfg().token) return;
      try {
        const res = await bpFetch('/v1/chats');
        const list = normChats(res);
        detectNewNotifs(list);
        checkReopenClosed(list);
        chats = list;
      } catch {}
    }, 5000);
  }

  let chats = [], activeChatId = '', messages = [], lastFeedSig = '', searchQ = '', statusMsg = '', pollTimer = null, replyTo = null, pendingFile = null, pendingThumb = '';
  let closedChats = {};
  try { closedChats = JSON.parse(localStorage.getItem(LS_CLOSED) || '{}') || {}; } catch { closedChats = {}; }
  const saveClosed = () => localStorage.setItem(LS_CLOSED, JSON.stringify(closedChats));
  const chatStamp = c => String(c.lastActivity || c.lastMessage?.timestamp || c.preview?.timestamp || c.preview?.text || '');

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

  const netInfo = c => {
    const raw = String(c.network || c.accountID || c.service || c.id || '').toLowerCase();
    if (raw.includes('whatsapp')) return {
      code: 'WA', name: 'WhatsApp', color: '#25d366',
      svg: '<svg class="net-ico" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#25d366" d="M4 1h8v1h2v2h1v6h-1v2h-2v1H6l-4 2 1-4V4h1V2h2V1zm1 4v2h1v2h2v1h2v-2H9V7H7V5H5z"/></svg>'
    };
    if (raw.includes('insta')) return {
      code: 'IG', name: 'Instagram', color: '#ff5c93',
      svg: '<svg class="net-ico" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#ff5c93" d="M3 1h10v2h2v10h-2v2H3v-2H1V3h2V1zm0 2v10h10V3H3zm8 1h1v1h-1V4zM6 5h4v1h1v4h-1v1H6v-1H5V6h1V5zm1 2v2h2V7H7z"/></svg>'
    };
    if (raw.includes('sms') || raw.includes('google') || raw.includes('android') || raw.includes('imessage')) return {
      code: 'SMS', name: 'SMS', color: '#4da6ff',
      svg: '<svg class="net-ico" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#4da6ff" d="M2 2h12v9H7l-3 3v-3H2V2zm2 3v1h8V5H4zm0 2v1h5V7H4z"/></svg>'
    };
    if (raw.includes('discord')) return {
      code: 'DC', name: 'Discord', color: '#4752c4',
      svg: '<svg class="net-ico" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#4752c4" d="M3 3h10v1h2v8h-3l-1-1H5l-1 1H1V4h2V3zm2 3v2h2V6H5zm4 0v2h2V6H9z"/></svg>'
    };
    if (raw.includes('telegram')) return {
      code: 'TG', name: 'Telegram', color: '#29b6f6',
      svg: '<svg class="net-ico" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#29b6f6" d="M14 2v12l-4-3-2 2V9L2 7l12-5z"/></svg>'
    };
    if (raw.includes('messenger') || raw.includes('meta')) return {
      code: 'MSG', name: 'Messenger', color: '#3b9eff',
      svg: '<svg class="net-ico" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#3b9eff" d="M3 2h10v2h2v6h-2v2H7l-3 2v-2H1V4h2V2zm2 5h2l1-2 1 3 2-1-2 3-1-2-3 1 1-2z"/></svg>'
    };
    return {
      code: 'CHAT', name: 'Chat', color: '#3df08a',
      svg: '<svg class="net-ico" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#3df08a" d="M2 2h12v9H7l-3 3v-3H2V2z"/></svg>'
    };
  };
  const chatName = c => c.title || c.name || c.displayName || c.participants?.items?.[0]?.fullName || c.id || 'Discussion';
  const chatId = c => c.id || c.chatID || '';
  const msgText = m => m.text || m.body || '';
  const linkBadge = url => {
    const u = url.toLowerCase();
    if (u.includes('instagram.com/reel')) return '▶ Reel Instagram ↗';
    if (u.includes('instagram.com')) return '◈ Lien Instagram ↗';
    if (u.includes('facebook.com') || u.includes('fb.watch') || u.includes('fb.com')) return '◈ Lien Facebook ↗';
    if (u.includes('youtube.com') || u.includes('youtu.be')) return '▶ Vidéo YouTube ↗';
    if (u.includes('tiktok.com')) return '▶ TikTok ↗';
    return null;
  };
  const normUrl = u => String(u || '').split('?')[0].replace(/\/+$/, '').toLowerCase();
  const msgId = m => m.id || m.messageID || '';
  const msgReactions = m => Array.isArray(m.reactions) ? m.reactions : [];
  const assetCache = new Map();
  const isImageUrl = u => /\.(png|jpe?g|gif|webp|bmp|avif)(\?|$)/i.test(String(u || ''));
  const isImageAtt = a => {
    const t = String(a?.type || '').toLowerCase();
    const mime = String(a?.mimeType || a?.mimetype || '').toLowerCase();
    const u = a?.srcURL || a?.url || a?.href || a?.fileName || '';
    return t === 'img' || t === 'image' || t === 'sticker' || mime.startsWith('image/') || isImageUrl(u);
  };
  function renderImgTag(src, assetUrl, alt) {
    if (src) return `<img class="bp-img" src="${esc(src)}" alt="${esc(alt || 'Image')}" loading="lazy">`;
    if (assetCache.has(assetUrl)) return `<img class="bp-img" src="${esc(assetCache.get(assetUrl))}" alt="${esc(alt || 'Image')}" loading="lazy">`;
    return `<img class="bp-img bp-img-load" data-bp-asset="${esc(assetUrl)}" alt="${esc(alt || 'Image')}">`;
  }
  async function hydrateAssets(root) {
    const imgs = root.querySelectorAll('img[data-bp-asset]');
    if (!imgs.length) return;
    const { url, token } = cfg();
    if (!token) return;
    for (const img of imgs) {
      const raw = img.dataset.bpAsset;
      if (!raw) continue;
      if (assetCache.has(raw)) {
        img.src = assetCache.get(raw);
        img.classList.remove('bp-img-load');
        img.removeAttribute('data-bp-asset');
        continue;
      }
      try {
        const r = await fetch(`${url}/v1/assets/serve?url=${encodeURIComponent(raw)}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!r.ok) continue;
        const blobUrl = URL.createObjectURL(await r.blob());
        assetCache.set(raw, blobUrl);
        if (img.isConnected) {
          img.src = blobUrl;
          img.classList.remove('bp-img-load');
          img.removeAttribute('data-bp-asset');
        }
      } catch {}
    }
  }

  function formatMsgHtml(m) {
    const raw = msgText(m);
    const urlRe = /https?:\/\/[^\s<>"')]+/gi;
    const seen = new Set();
    let hasIgReel = false;
    const inlineImgs = [];
    let html = esc(raw).replace(urlRe, match => {
      const clean = match.replace(/[.,!?;:]+$/, '');
      const trail = match.slice(clean.length);
      const norm = normUrl(clean);
      const badge = linkBadge(clean);
      const isReel = badge === '▶ Reel Instagram ↗';
      if (seen.has(norm) || (isReel && hasIgReel)) return '';
      seen.add(norm);
      if (isReel) hasIgReel = true;
      if (isImageUrl(clean) && !badge) {
        inlineImgs.push(renderImgTag(clean, '', 'Image'));
        return '';
      }
      const label = badge || (clean.length > 48 ? clean.slice(0, 45) + '…' : clean);
      return `<a class="bp-link ${badge ? 'bp-link-btn' : ''}" href="${clean}" target="_blank" rel="noopener noreferrer">${label}</a>${trail}`;
    }).trim();
    // Liens & images attachées (WhatsApp, Instagram, Discord, SMS via Beeper)
    const atts = Array.isArray(m.attachments) ? m.attachments : [];
    const extra = [...inlineImgs];
    for (const a of atts) {
      const u = a?.srcURL || a?.url || a?.href || a?.link || '';
      if (isImageAtt(a) && u) {
        const norm = normUrl(u);
        if (seen.has(norm)) continue;
        seen.add(norm);
        if (/^https?:\/\//i.test(u)) extra.push(renderImgTag(u, '', a.fileName || 'Image'));
        else extra.push(renderImgTag('', u, a.fileName || 'Image'));
        continue;
      }
      if (u && /^https?:\/\//i.test(u)) {
        const norm = normUrl(u);
        const badge = linkBadge(u) || `↗ ${a.fileName || a.type || 'Ouvrir le lien'}`;
        const isReel = badge === '▶ Reel Instagram ↗';
        if (seen.has(norm) || (isReel && hasIgReel)) continue;
        seen.add(norm);
        if (isReel) hasIgReel = true;
        extra.push(`<a class="bp-link bp-link-btn" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(badge)}</a>`);
      } else if (!u && !raw) {
        extra.push(`<span class="lbl" style="font-size:16px">[${esc(a?.type || 'Pièce jointe')}]</span>`);
      }
    }
    if (extra.length) html += (html ? '<br>' : '') + extra.join(' ');
    return html || '<span class="lbl">[Message vide]</span>';
  }
  const msgSender = m => m.isSender ? 'Moi' : (m.senderName || m.sender?.fullName || m.senderID || 'Contact');
  const msgTime = m => {
    const raw = m.timestamp || m.createdAt || m.date;
    if (!raw) return '';
    const d = new Date(typeof raw === 'number' && raw < 1e12 ? raw * 1000 : raw);
    return isNaN(d) ? '' : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  };

  function checkReopenClosed(list) {
    let changed = false;
    for (const c of list) {
      const id = chatId(c);
      if (closedChats[id] !== undefined) {
        const unread = Number(c.unreadCount || 0);
        const stamp = chatStamp(c);
        if (unread > 0 || (stamp && stamp !== closedChats[id])) {
          delete closedChats[id];
          changed = true;
        }
      }
    }
    if (changed) saveClosed();
  }

  async function loadChats(root) {
    try {
      const res = await bpFetch('/v1/chats');
      chats = normChats(res);
      detectNewNotifs(chats);
      checkReopenClosed(chats);
      ensureBgNotifWatcher();
      statusMsg = '';
      if (activeChatId && closedChats[activeChatId] !== undefined) activeChatId = '';
      if (!activeChatId) {
        const firstVisible = chats.find(c => closedChats[chatId(c)] === undefined);
        if (firstVisible) activeChatId = chatId(firstVisible);
      }
      if (activeChatId) await loadMessages(root, false);
      else if (root && root.isConnected) drawChat(root);
    } catch (e) {
      statusMsg = `[${e.message}]`;
      if (root && root.isConnected) drawChat(root);
    }
  }

  const feedSig = list => list.map(m => `${msgId(m)}:${msgReactions(m).length}`).join('|');

  function feedHtml(active) {
    const byId = new Map(messages.map(x => [msgId(x), x]));
    return messages.length ? messages.map(m => {
      const mid = msgId(m), reacts = msgReactions(m);
      const isIg = active && netInfo(active).code === 'IG';
      const hearted = reacts.some(r => /❤|♥|love/i.test(r.reactionKey || r.emoji || ''));
      const reactTags = reacts.map(r => `<span class="bp-react">${esc(r.reactionKey || r.emoji || '♥')}</span>`).join('');
      const rId = m.replyToMessageID || m.replyTo?.id || m.replyTo?.messageID || '';
      const rMsg = rId ? byId.get(rId) : null;
      const rSender = m.replyTo?.senderName || (rMsg ? msgSender(rMsg) : '');
      const rText = m.replyTo?.text || (rMsg ? msgText(rMsg) : '');
      const quoteHtml = (rText || rId) ? `<div class="bp-quote"><b>↩ ${esc(rSender || 'Message cité')}</b><span>${esc((rText || '[Message cité]').slice(0, 90))}</span></div>` : '';
      return `
      <div class="bp-msg ${m.isSender ? 'me' : ''}">
        <div class="bp-meta"><b>${esc(msgSender(m))}</b><span>${esc(msgTime(m))}</span></div>
        ${quoteHtml}
        <div class="bp-txt">${formatMsgHtml(m)}</div>
        <div class="bp-msg-foot">${reactTags}<span class="bp-foot-sp"></span>${mid ? `<button class="bp-act" data-reply="${esc(mid)}" title="Répondre / Citer">↩</button>` : ''}${isIg && mid ? `<button class="bp-like ${hearted ? 'on' : ''}" data-like="${esc(mid)}" data-hearted="${hearted ? '1' : '0'}" title="J'aime (❤️)">♥</button>` : ''}</div>
      </div>`;
    }).join('') : '<div class="lbl" style="font-size:16px">Sélectionne une discussion à gauche.</div>';
  }

  const attTypeFromFile = f => {
    const m = (f?.type || '').toLowerCase(), n = (f?.name || '').toLowerCase();
    if (m === 'image/gif' || n.endsWith('.gif')) return 'gif';
    if (m.startsWith('image/') || /\.(png|jpe?g|webp|bmp|avif)$/.test(n)) return 'image';
    if (m.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/.test(n)) return 'video';
    if (m.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(n)) return 'audio';
    return 'file';
  };
  const fmtSize = b => b >= 1048576 ? `${(b / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(b / 1024))} Ko`;

  async function bpUploadAsset(file) {
    const { url, token } = cfg();
    if (!token) throw new Error('Token Beeper non renseigné.');
    const fd = new FormData();
    fd.append('file', file, file.name || 'fichier');
    if (file.name) fd.append('fileName', file.name);
    if (file.type) fd.append('mimeType', file.type);
    const r = await fetch(`${url}/v1/assets/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd
    });
    if (!r.ok) {
      let detail = '';
      try { const j = await r.json(); detail = j.message || j.error || ''; } catch {}
      throw new Error(`Upload Beeper refusé (${r.status}${detail ? ' : ' + detail : ''})`);
    }
    return r.json();
  }

  function clearPendingFile() {
    if (pendingThumb) { URL.revokeObjectURL(pendingThumb); pendingThumb = ''; }
    pendingFile = null;
  }

  function setPendingFile(root, file) {
    if (!file) return;
    clearPendingFile();
    pendingFile = file;
    if ((file.type || '').startsWith('image/')) pendingThumb = URL.createObjectURL(file);
    updateFileBanner(root);
    const inp = root.querySelector('#bp-input');
    if (inp) inp.focus();
  }

  function updateFileBanner(root) {
    const box = root.querySelector('#bp-file-bar');
    if (!box) return;
    if (!pendingFile) { box.hidden = true; box.innerHTML = ''; return; }
    const kind = attTypeFromFile(pendingFile).toUpperCase();
    box.hidden = false;
    box.innerHTML = `
      <div class="bp-file-info">
        ${pendingThumb ? `<img class="bp-file-thumb" src="${esc(pendingThumb)}" alt="">` : `<span class="bp-net">${kind}</span>`}
        <div class="bp-reply-info"><b>📎 ${esc(pendingFile.name || 'Fichier')}</b><span>[${kind}] · ${fmtSize(pendingFile.size)}</span></div>
      </div>
      <button type="button" class="bp-act" id="bp-file-cancel" title="Retirer le fichier">×</button>`;
    box.querySelector('#bp-file-cancel').onclick = () => { clearPendingFile(); updateFileBanner(root); };
  }

  function updateReplyBanner(root) {
    const box = root.querySelector('#bp-reply-bar');
    if (!box) return;
    if (!replyTo) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = `<div class="bp-reply-info"><b>↩ Réponse à ${esc(replyTo.sender)}</b><span>${esc(replyTo.preview)}</span></div><button type="button" class="bp-act" id="bp-reply-cancel" title="Annuler">×</button>`;
    box.querySelector('#bp-reply-cancel').onclick = () => { replyTo = null; updateReplyBanner(root); };
  }

  function openLightbox(src) {
    if (!src) return;
    const lb = document.createElement('div');
    lb.className = 'bp-lightbox';
    lb.innerHTML = `<img src="${esc(src)}" alt="Image">`;
    lb.onclick = () => lb.remove();
    document.body.appendChild(lb);
  }

  function bindFeedButtons(root) {
    hydrateAssets(root);
    root.querySelectorAll('.bp-img').forEach(img => img.onclick = () => { if (img.src) openLightbox(img.src); });
    root.querySelectorAll('[data-reply]').forEach(b => b.onclick = () => {
      const mid = b.dataset.reply;
      const m = messages.find(x => msgId(x) === mid);
      if (!m) return;
      replyTo = {
        id: mid,
        sender: msgSender(m),
        preview: (msgText(m) || '[Média / Lien]').slice(0, 90)
      };
      updateReplyBanner(root);
      const inp = root.querySelector('#bp-input');
      if (inp) inp.focus();
    });
    root.querySelectorAll('[data-like]').forEach(b => b.onclick = async () => {
      const mid = b.dataset.like, already = b.dataset.hearted === '1';
      if (!mid || !activeChatId) return;
      b.classList.toggle('on', !already);
      b.dataset.hearted = already ? '0' : '1';
      try {
        if (already) {
          await bpFetch(`/v1/chats/${encodeURIComponent(activeChatId)}/messages/${encodeURIComponent(mid)}/reactions/${encodeURIComponent('❤️')}`, { method: 'DELETE' });
        } else {
          await bpFetch(`/v1/chats/${encodeURIComponent(activeChatId)}/messages/${encodeURIComponent(mid)}/reactions`, {
            method: 'POST',
            body: JSON.stringify({ reactionKey: '❤️' })
          });
        }
        setTimeout(() => loadMessages(root, true), 400);
      } catch (err) {
        b.classList.toggle('on', already);
        statusMsg = `[RÉACTION ÉCHOUÉE : ${err.message}]`;
        drawChat(root);
      }
    });
  }

  async function loadMessages(root, silent = true) {
    if (!activeChatId) return;
    try {
      const res = await bpFetch(`/v1/chats/${encodeURIComponent(activeChatId)}/messages`);
      const next = normMsgs(res).slice().reverse();
      const sig = feedSig(next);
      if (silent && sig === lastFeedSig) return; // Rien de nouveau : on ne touche pas au DOM !
      messages = next;
      lastFeedSig = sig;
      if (!silent) statusMsg = '';
    } catch (e) {
      if (!silent) statusMsg = `[${e.message}]`;
      else return;
    }
    if (root && root.isConnected) {
      const feed = root.querySelector('#bp-feed');
      if (silent && feed) {
        // Mise à jour uniquement du fil de messages (préserve la saisie et le focus dans #bp-input)
        const atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
        const active = chats.find(c => chatId(c) === activeChatId);
        feed.innerHTML = feedHtml(active);
        bindFeedButtons(root);
        if (atBottom) feed.scrollTop = feed.scrollHeight;
      } else {
        drawChat(root);
        const f = root.querySelector('#bp-feed');
        if (f) f.scrollTop = f.scrollHeight;
      }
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
    const filtered = chats.filter(c => {
      const id = chatId(c);
      if (!searchQ && closedChats[id] !== undefined) return false;
      return !searchQ || chatName(c).toLowerCase().includes(searchQ.toLowerCase());
    });
    const active = chats.find(c => chatId(c) === activeChatId);

    root.innerHTML = `
      <div class="pl-head-row">
        <div>
          <h1>Messagerie · Beeper</h1>
          <p class="sub" style="margin-bottom:6px">WhatsApp · Instagram · SMS · Discord ${token && !statusMsg ? '<span class="badge reel">connecté</span>' : '<span class="badge demo">config</span>'}</p>
        </div>
        <div class="chat-actions">
          ${active ? '<button class="crt-btn" id="bp-mark-read" title="Marquer cette conversation comme lue">✓ Lu</button>' : ''}
          ${active ? '<button class="crt-btn crt-danger" id="bp-close-chat" title="Fermer la conversation (réapparaîtra si nouveau message)">✕ Fermer</button>' : ''}
          <button class="crt-btn ${soundOn ? 'on' : ''}" id="bp-sound" title="Activer / couper les sons de notification">${soundOn ? '🔊 Sons' : '🔇 Muet'}</button>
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
              const id = chatId(c), unread = Number(c.unreadCount || 0), net = netInfo(c);
              return `<button class="bp-chat ${id === activeChatId ? 'active' : ''}" data-cid="${esc(id)}" title="${esc(net.name)}">
                <span class="bp-net-ico" style="border-color:${net.color}">${net.svg}</span>
                <span class="bp-cname"><b>${esc(chatName(c))}</b><small><span style="color:${net.color}">${net.name}</span>${c.preview?.text ? ' · ' + esc(c.preview.text) : ''}</small></span>
                ${unread > 0 ? `<span class="bp-unread">${unread}</span>` : ''}
              </button>`;
            }).join('') : `<div class="lbl" style="font-size:16px">${token ? 'Aucune discussion chargée.' : 'Connecte ton Access Token Beeper ci-dessus.'}</div>`}
          </div>
        </aside>

        <section class="card bp-thread-card">
          <h2 class="bp-th-head">${active ? (() => { const net = netInfo(active); return `${net.svg} <span style="color:${net.color}">[${net.name}]</span> ${esc(chatName(active))}`; })() : 'Conversation'}</h2>
          <div class="bp-feed" id="bp-feed">${feedHtml(active)}</div>
          <div id="bp-reply-bar" class="bp-reply-bar" hidden></div>
          <div id="bp-file-bar" class="bp-reply-bar bp-file-bar" hidden></div>
          <form class="bp-send" id="bp-form">
            <label class="crt-btn bp-attach ${active ? '' : 'soon'}" title="Joindre un fichier (image, vidéo, audio, doc...)">📎<input id="bp-file-in" type="file" hidden ${active ? '' : 'disabled'}></label>
            <input id="bp-input" class="crt-in" placeholder="Écrire un message ou coller une image (Ctrl+V)..." autocomplete="off" ${active ? '' : 'disabled'}>
            <button type="submit" class="crt-btn" id="bp-send-btn" ${active ? '' : 'disabled'}>Envoyer ▶</button>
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
    const snd = root.querySelector('#bp-sound');
    if (snd) snd.onclick = () => {
      soundOn = !soundOn;
      localStorage.setItem(LS_SOUND, soundOn ? '1' : '0');
      drawChat(root);
    };
    const mr = root.querySelector('#bp-mark-read');
    if (mr) mr.onclick = async () => {
      if (!activeChatId) return;
      const lastMsg = messages[messages.length - 1];
      const body = lastMsg && msgId(lastMsg) ? { messageID: msgId(lastMsg) } : {};
      try {
        await bpFetch(`/v1/chats/${encodeURIComponent(activeChatId)}/read`, {
          method: 'POST',
          body: JSON.stringify(body)
        });
        const c = chats.find(x => chatId(x) === activeChatId);
        if (c) c.unreadCount = 0;
        statusMsg = '[CONVERSATION MARQUÉE COMME LUE]';
        drawChat(root);
      } catch (err) {
        statusMsg = `[MARQUAGE LU ÉCHOUÉ : ${err.message}]`;
        drawChat(root);
      }
    };
    const cc = root.querySelector('#bp-close-chat');
    if (cc) cc.onclick = () => {
      if (!activeChatId) return;
      const c = chats.find(x => chatId(x) === activeChatId);
      closedChats[activeChatId] = c ? chatStamp(c) : String(Date.now());
      saveClosed();
      activeChatId = ''; messages = []; lastFeedSig = ''; replyTo = null;
      statusMsg = '[CONVERSATION FERMÉE — RÉAPPARAÎTRA AU PROCHAIN MESSAGE]';
      drawChat(root);
    };
    root.querySelector('#bp-search').oninput = e => { searchQ = e.target.value; drawChat(root); root.querySelector('#bp-search').focus(); };
    root.querySelectorAll('[data-cid]').forEach(b => b.onclick = () => {
      activeChatId = b.dataset.cid;
      if (closedChats[activeChatId] !== undefined) { delete closedChats[activeChatId]; saveClosed(); }
      messages = []; lastFeedSig = ''; replyTo = null; clearPendingFile();
      drawChat(root);
      loadMessages(root, false);
    });
    bindFeedButtons(root);
    updateReplyBanner(root);
    updateFileBanner(root);

    // Joindre un fichier : bouton 📎, glisser-déposer sur le fil, ou Ctrl+V image
    const fileIn = root.querySelector('#bp-file-in');
    if (fileIn) fileIn.onchange = e => { if (e.target.files[0]) setPendingFile(root, e.target.files[0]); fileIn.value = ''; };
    const feedEl = root.querySelector('#bp-feed');
    if (feedEl && active) {
      feedEl.ondragover = e => { e.preventDefault(); feedEl.classList.add('bp-drop-over'); };
      feedEl.ondragleave = () => feedEl.classList.remove('bp-drop-over');
      feedEl.ondrop = e => {
        e.preventDefault(); feedEl.classList.remove('bp-drop-over');
        if (e.dataTransfer.files[0]) setPendingFile(root, e.dataTransfer.files[0]);
      };
    }
    const inpEl = root.querySelector('#bp-input');
    if (inpEl) inpEl.onpaste = e => {
      const item = Array.from(e.clipboardData?.items || []).find(it => it.kind === 'file');
      if (item) { const f = item.getAsFile(); if (f) setPendingFile(root, f); }
    };

    root.querySelector('#bp-form').onsubmit = async e => {
      e.preventDefault();
      const inp = root.querySelector('#bp-input');
      const sendBtn = root.querySelector('#bp-send-btn');
      const text = inp.value.trim();
      const fileToSend = pendingFile;
      if ((!text && !fileToSend) || !activeChatId) return;
      inp.value = '';
      const payload = {};
      if (text) payload.text = text;
      if (replyTo && replyTo.id) payload.replyToMessageID = replyTo.id;
      replyTo = null;
      updateReplyBanner(root);
      try {
        if (fileToSend) {
          if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Envoi…'; }
          const up = await bpUploadAsset(fileToSend);
          payload.attachment = {
            uploadID: up.uploadID,
            type: attTypeFromFile(fileToSend),
            fileName: up.fileName || fileToSend.name,
            mimeType: up.mimeType || fileToSend.type || 'application/octet-stream'
          };
          clearPendingFile();
          updateFileBanner(root);
        }
        await bpFetch(`/v1/chats/${encodeURIComponent(activeChatId)}/messages`, {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Envoyer ▶'; }
        await loadMessages(root, true);
        const f = root.querySelector('#bp-feed');
        if (f) f.scrollTop = f.scrollHeight;
        inp.focus();
      } catch (err) {
        if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Envoyer ▶'; }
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

  // Surveillance des notifications en arrière-plan dès l'ouverture de Cørtex (même hors de l'onglet Chat)
  if (cfg().token) {
    bpFetch('/v1/chats').then(res => {
      const list = normChats(res);
      detectNewNotifs(list); // Snapshot initial (ne sonne pas au démarrage)
      chats = list;
      ensureBgNotifWatcher();
    }).catch(() => ensureBgNotifWatcher());
  }

  window.renderChat = renderChat;
})();
