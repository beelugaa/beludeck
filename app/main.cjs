// Application Windows : le deck tourne ici, avec sa fenêtre et son icône près de l'horloge.
const { app, BrowserWindow, Tray, Menu, dialog, shell, nativeImage, desktopCapturer, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const PORT = Number(process.env.PORT) || 4747;
const EDITOR = `http://localhost:${PORT}/editeur`;
const CODE = path.join(__dirname, '..');
const ICON = path.join(CODE, 'public', process.platform === 'win32' ? 'app.ico' : 'icon-512.png');
// Les premières installations s'appelaient « Stream Deck » : elles gardent leur dossier, donc leur connexion
const OLD = path.join(app.getPath('appData'), 'Stream Deck');
if (app.isPackaged && path.basename(process.execPath) === 'Stream Deck.exe' && fs.existsSync(OLD)) app.setPath('userData', OLD);
// Menu et messages dans la langue choisie dans Paramètres, sinon celle de Windows
let tr = (x) => x;
async function speak() {
  let lang = 'auto'; try { lang = JSON.parse(fs.readFileSync(path.join(dataDir(), 'config.json'), 'utf8')).settings.lang ?? 'auto'; } catch { /* premier démarrage */ }
  const english = lang === 'en' || (lang !== 'fr' && !/^fr/i.test(app.getLocale())); if (english) try { tr = (await import(pathToFileURL(path.join(CODE, 'public', 'en.js')).href)).translate; } catch { /* reste en français */ } return english;
}
let win = null, tray = null, deck = null, quitting = false;

// Les données restent dans le dossier « stream deck » s'il est là, sinon avec les données de Windows
function dataDir() {
  if (process.env.DECK_DATA) return process.env.DECK_DATA;
  const near = path.join(path.dirname(process.execPath), '..', 'data');
  return fs.existsSync(near) || fs.existsSync(path.join(path.dirname(process.execPath), '..', 'LISEZMOI.md')) ? near : path.join(app.getPath('userData'), 'data');
}
const startup = {
  get: () => app.getLoginItemSettings({ args: ['--discret'] }).openAtLogin,
  set: (on) => app.setLoginItemSettings({ openAtLogin: on, args: ['--discret'] }),
};
function show() {
  clearTimeout(nap); if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 1240, height: 820, minWidth: 720, minHeight: 520, backgroundColor: '#000000', title: "Belu'Deck", icon: ICON, show: false, autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#ffffff', height: 46 },
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  const ours = (u) => { try { return new URL(u).origin === `http://localhost:${PORT}`; } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!ours(u)) e.preventDefault(); });
  win.webContents.session.setPermissionRequestHandler((_w, _p, ok) => ok(false));
  win.webContents.on('dom-ready', () => win.webContents.executeJavaScript("document.body.classList.add('desktop')"));
  win.once('ready-to-show', () => win.show());
  // Fermer la fenêtre laisse le deck actif ; on le quitte depuis l'icône près de l'horloge
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); leave(); rest(); } });
  win.on('closed', () => { win = null; });
  // Écrire la connexion sur le disque tout de suite, même si le PC s'éteint juste après
  const jar = win.webContents.session.cookies; jar.on('changed', () => jar.flushStore().catch(() => {}));
  win.loadURL(EDITOR);
}
// Fermée depuis deux minutes, la fenêtre est vraiment libérée : elle garde beaucoup de mémoire pour rien. Le deck continue.
let nap = 0; const rest = () => { clearTimeout(nap); nap = setTimeout(() => { if (win && !win.isVisible()) win.destroy(); }, 120000); };
// Fenêtre fermée sans « Rester connecté » : on se déconnecte, le téléphone continue de marcher
async function leave() {
  const [c] = await win.webContents.session.cookies.get({ url: EDITOR, name: 'deck' });
  if (!c?.session) return;
  await win.webContents.executeJavaScript("fetch('/api/logout', { method: 'POST', body: '{}' }).then(() => true)").catch(() => {});
  win?.loadURL(EDITOR);
}
function menu() {
  const items = [{ label: tr("Ouvrir Belu'Deck"), click: show }];
  if (process.platform === 'win32') items.push({ label: tr('Mettre un raccourci sur le Bureau'), click: () => shell.writeShortcutLink(path.join(app.getPath('desktop'), 'BeluDeck.lnk'), { target: process.execPath, icon: ICON, iconIndex: 0, description: "Belu'Deck" }) });
  items.push({ type: 'separator' }, { label: tr('Quitter') === 'Leave' ? 'Quit' : 'Quitter', click: () => app.quit() });
  return Menu.buildFromTemplate(items);
}
// Mise à jour : quand version.txt change, l'appli se relance toute seule sur les nouveaux fichiers
function watchUpdates() {
  fs.watchFile(path.join(CODE, 'version.txt'), { interval: 3000 }, (now, before) => {
    if (!now.mtimeMs || now.mtimeMs === before.mtimeMs) return;
    const hidden = !win || !win.isVisible();
    app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--discret').concat(hidden ? ['--discret'] : []) });
    app.quit();
  });
}
// Si une mise à jour empêche l'appli de démarrer, on remet la version d'avant
const SAVED = path.join(CODE, 'update-backup'), PENDING = path.join(SAVED, 'en-cours.json');
function undoUpdate() {
  try {
    const { files } = JSON.parse(fs.readFileSync(PENDING, 'utf8'));
    for (const f of [...files, 'version.txt']) fs.copyFileSync(path.join(SAVED, f), path.join(CODE, f));
    fs.rmSync(PENDING); return true;
  } catch { return false; }
}
// L'exe garde son ancienne image tant qu'il n'est pas refait : le raccourci du Bureau prend le logo ici
function freshShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  for (const n of ['Stream Deck.lnk', 'BeluDeck.lnk']) try {
    const f = path.join(app.getPath('desktop'), n), l = shell.readShortcutLink(f);
    if (l.target.toLowerCase() === process.execPath.toLowerCase() && l.icon !== ICON) shell.writeShortcutLink(f, 'update', { ...l, icon: ICON, iconIndex: 0 });
  } catch { /* pas de raccourci */ }
}
// Les écrans, dans le même ordre que Discord, avec un petit aperçu (demandé seulement quand on ouvre « Partager »)
async function screens() {
  const main = String(screen.getPrimaryDisplay().id);
  return (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 320, height: 200 } })).map((s) => ({ main: s.display_id === main, image: s.thumbnail.isEmpty() ? '' : `data:image/jpeg;base64,${s.thumbnail.toJPEG(65).toString('base64')}` }));
}
async function pickFolder() { const r = await dialog.showOpenDialog(win ?? undefined, { properties: ['openDirectory'] }); return r.canceled ? '' : r.filePaths[0] ?? ''; }
async function start() {
  app.setAppUserModelId('be.beluga.streamdeck');
  Menu.setApplicationMenu(null);
  const english = await speak();
  const { createDeck } = await import(pathToFileURL(path.join(CODE, 'server.js')).href);
  deck = createDeck({ english, dataDir: dataDir(), player: require('./player.cjs')(), screens, pickFolder, startup: app.isPackaged ? startup : null });
  await new Promise((ok, no) => { deck.server.once('error', no); deck.server.listen(PORT, '0.0.0.0', ok); });
  deck.win.run('ping', [], 30000).then(() => deck.findLogos(), (e) => console.error(e.message));
  watchUpdates();
  tray = new Tray(nativeImage.createFromPath(path.join(CODE, 'public', 'tray.png')).resize({ width: 32, height: 32 }));
  tray.setToolTip("Belu'Deck"); tray.setContextMenu(menu()); tray.on('click', show);
  if (!process.argv.includes('--discret')) show();
  freshShortcut();
  fs.rmSync(PENDING, { force: true }); // démarrage réussi
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; deck?.close(); });
  app.on('window-all-closed', () => {});
  app.whenReady().then(start).catch((e) => {
    if (e.code !== 'EADDRINUSE' && undoUpdate()) { app.relaunch(); app.exit(0); return; }
    dialog.showErrorBox("Belu'Deck", tr(e.code === 'EADDRINUSE' ? "L'ancienne version tourne encore. Ferme sa fenêtre noire, puis relance Belu'Deck." : `Belu'Deck n'a pas pu démarrer : ${e.message}`));
    app.exit(1);
  });
}
