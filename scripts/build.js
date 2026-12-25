// Copie les fichiers de l'application web dans www/ (dossier publié ou embarqué dans l'APK).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'www');
const files = ['index.html', 'style.css', 'lock.js', 'app.js', 'player.js', 'compta.js', 'chronos.js', 'reports.js', 'planning.js', 'messages.js', 'kanade.js', 'board.js', 'music.js', 'data.js', 'manifest.json', 'sw.js', 'icons', 'sounds'];
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of files) fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
console.log('www/ prêt :', fs.readdirSync(out).join(', '));
