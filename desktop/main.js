const { app, BrowserWindow, Tray, Menu, shell, nativeImage } = require('electron');
const path = require('path');

const APP_URL = 'https://0tonokoji.github.io/cortex/';
const ICON_PATH = path.join(__dirname, 'icon.png');

let mainWindow = null;
let tray = null;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 420,
    minHeight: 560,
    title: 'Cørtex',
    icon: ICON_PATH,
    backgroundColor: '#020d07',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL(APP_URL);

  // Ouvrir les liens externes et protocoles (beeper://) dans le système / navigateur par défaut
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith('https://0tonokoji.github.io/cortex')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('https://0tonokoji.github.io/cortex')) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });

  // Fallback simple si hors ligne
  mainWindow.webContents.on('did-fail-load', (_e, code) => {
    if (code === -3) return; // ERR_ABORTED
    mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`
      <body style="background:#020d07;color:#3df08a;font-family:Consolas,monospace;display:grid;place-items:center;height:100vh;margin:0;text-align:center">
        <div>
          <h1 style="margin:0 0 10px">SYS://CORTEX</h1>
          <p>Hors ligne — impossible de joindre GitHub Pages.</p>
          <button onclick="location.href='${APP_URL}'" style="margin-top:12px;background:#04170c;color:#3df08a;border:2px solid #3df08a;padding:8px 16px;font:inherit;cursor:pointer">Réessayer</button>
        </div>
      </body>
    `));
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(ICON_PATH);
  tray = new Tray(icon);
  tray.setToolTip('Cørtex');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir Cørtex', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { label: 'Recharger', click: () => mainWindow?.loadURL(APP_URL) },
    { type: 'separator' },
    { label: 'Quitter', click: () => { isQuitting = true; app.quit(); } }
  ]));
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) mainWindow.focus();
    else { mainWindow.show(); mainWindow.focus(); }
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
});

app.on('before-quit', () => { isQuitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && isQuitting) app.quit(); });
