// Écran de verrouillage au premier lancement (mémorisé en localStorage par appareil).
(function () {
  const KEY = 'cortex.unlocked';
  const HASH = '690c4db056e43ca1024e4878a222d0851fd0784206d10f5107ac6553e434066f';
  if (localStorage.getItem(KEY) === '1') return;

  async function sha256(str) {
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return '';
  }

  let val = '';
  const overlay = document.createElement('div');
  overlay.id = 'lock-screen';
  overlay.innerHTML = `
    <div class="lock-box">
      <div class="lock-bar">SYS://CORTEX · AUTH</div>
      <div class="lock-body">
        <img class="lock-logo" src="icons/icon-192.png" alt="Cørtex">
        <div class="lock-title">ACCÈS RESTREINT</div>
        <div class="lbl" style="font-size:17px">Entre le code d'accès :</div>
        <div class="lock-dots" id="lk-dots">_ _ _ _ _</div>
        <div class="lock-pad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-k="${n}">${n}</button>`).join('')}
          <button data-k="C">CLR</button>
          <button data-k="0">0</button>
          <button data-k="OK">OK</button>
        </div>
        <div id="lk-msg" class="lock-msg">&nbsp;</div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const dots = overlay.querySelector('#lk-dots');
  const msg = overlay.querySelector('#lk-msg');
  const renderDots = () => {
    const out = [];
    for (let i = 0; i < Math.max(5, val.length); i++) out.push(i < val.length ? '■' : '_');
    dots.textContent = out.join(' ');
  };

  async function check() {
    if (!val) return;
    const h = await sha256(val);
    const ok = h ? h === HASH : false;
    if (ok) {
      localStorage.setItem(KEY, '1');
      msg.style.color = 'var(--g)';
      msg.textContent = '[ACCÈS AUTORISÉ]';
      setTimeout(() => overlay.remove(), 220);
    } else {
      msg.style.color = '#ff8a80';
      msg.textContent = '[ACCÈS REFUSÉ]';
      val = '';
      renderDots();
      overlay.querySelector('.lock-box').classList.remove('shake');
      void overlay.offsetWidth;
      overlay.querySelector('.lock-box').classList.add('shake');
    }
  }

  function press(k) {
    msg.innerHTML = '&nbsp;';
    if (k === 'C') val = '';
    else if (k === 'B') val = val.slice(0, -1);
    else if (k === 'OK') return check();
    else if (/^\d$/.test(k) && val.length < 10) val += k;
    renderDots();
    if (val.length === 5 && /^\d{5}$/.test(val)) check();
  }

  overlay.querySelectorAll('[data-k]').forEach(b => b.onclick = () => press(b.dataset.k));
  const onKey = e => {
    if (!overlay.isConnected) return window.removeEventListener('keydown', onKey);
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('B');
    else if (e.key === 'Enter') press('OK');
    else if (e.key === 'Escape') press('C');
  };
  window.addEventListener('keydown', onKey);
})();
