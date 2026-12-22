// Fenêtre cachée qui joue les sons. Windows seul (PowerShell) ne sait ni choisir la sortie, ni en jouer plusieurs à la fois.
const { BrowserWindow, ipcMain, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = function createPlayer() {
  let win = null, ready = null, conf = { hear: true, out: '', cable: '', mic: '' }, asked = []; const p = { playing: [], mic: { on: false }, onChange() {}, onError() {} };
  function open() {
    if (ready) return ready;
    const ses = session.fromPartition('persist:sons'); ses.setPermissionRequestHandler((_w, what, ok) => ok(what === 'media' || what === 'speaker-selection')); ses.setPermissionCheckHandler((_w, what) => what === 'media' || what === 'speaker-selection');
    win = new BrowserWindow({ show: false, skipTaskbar: true, webPreferences: { session: ses, preload: path.join(__dirname, 'player-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e) => e.preventDefault());
    const mine = win; ready = new Promise((ok, no) => { p.up = ok; setTimeout(() => no(new Error('Le lecteur de sons ne démarre pas')), 15000).unref(); }).then(() => mine.webContents.send('son', { t: 'setup', conf })); ready.catch(() => { if (win === mine) close(); });
    win.webContents.on('render-process-gone', close); win.on('closed', () => { if (win === mine) { win = null; ready = null; p.playing = []; } });
    win.loadFile(path.join(__dirname, 'player.html')); return ready;
  }
  function close() { const w = win; win = null; ready = null; p.playing = []; p.mic = { on: false }; if (w && !w.isDestroyed()) w.destroy(); p.onChange(); }
  ipcMain.on('son', (e, m) => {
    if (!win || e.sender !== win.webContents) return;
    if (m.t === 'ready') p.up?.(); if (m.t === 'playing') { p.playing = m.list; p.onChange(); } if (m.t === 'mic') { p.mic = { on: m.on, bad: !!m.bad }; p.onChange(); } if (m.t === 'error') p.onError(m.text); if (m.t === 'devices') { asked.forEach((f) => f({ out: m.out, mic: m.mic })); asked = []; }
  });
  const send = async (m) => { await open(); win?.webContents.send('son', m); };
  return Object.assign(p, {
    play: (id, file, volume) => send({ t: 'play', id, url: pathToFileURL(file).href, volume }), stop: () => (win ? send({ t: 'stop' }) : null), close,
    setup(c) { conf = c; if (win) return send({ t: 'setup', conf }); if (c.mic && c.cable) return open(); return null; },
    devices: async () => { const got = new Promise((ok) => { asked.push(ok); setTimeout(() => ok({ out: [], mic: [] }), 5000).unref(); }); await send({ t: 'devices' }); return got; },
  });
};
