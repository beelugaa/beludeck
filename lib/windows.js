// Pont vers PowerShell : un processus qui reste ouvert, pour que chaque appui soit immédiat.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'helper', 'deck.ps1');
const CODES = {
  NO_SPOTIFY: "Spotify ne joue rien pour l'instant. Lance un titre une première fois sur le PC.",
  NO_VIDEO: 'Aucune vidéo dans ton navigateur. Lance-en une sur le PC.',
  MEDIA_REFUSED: 'Spotify a refusé (une pub, ou un titre qui ne le permet pas)',
  MEDIA_TIMEOUT: 'Spotify ne répond pas',
};
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');

export class WindowsBridge {
  constructor({ command = 'powershell.exe', script = SCRIPT } = {}) {
    this.command = command; this.script = script;
    this.pending = new Map(); this.n = 0; this.child = null; this.lastError = '';
  }
  start() {
    if (this.child) return;
    const child = spawn(this.command, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child; this.lastError = ''; this.ready = false;
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      if (line === 'ready') { this.ready = true; return; }
      const [id, status, data] = line.split('\t');
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id); clearTimeout(p.timer);
      const txt = Buffer.from(data ?? '', 'base64').toString('utf8');
      status === 'ok' ? p.resolve(txt) : p.reject(Object.assign(new Error(CODES[txt] ?? (txt || 'Action refusée par Windows')), { code: txt }));
    });
    child.stderr.on('data', (d) => { this.lastError = (this.lastError + d).slice(-2000); });
    child.stdin.on('error', () => {});
    const gone = (why) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.lastError.trim()) console.error('[Windows]', this.lastError.trim());
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(why)); }
      this.pending.clear();
    };
    child.on('error', () => gone('PowerShell est introuvable'));
    child.on('exit', () => gone("Le programme Windows s'est arrêté, réessaie"));
  }
  run(cmd, args = [], timeout = 8000) {
    this.start();
    const id = String(++this.n);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Windows ne répond pas'));
        this.child?.kill(); // bloqué : le prochain appui en relance un neuf
      }, this.ready ? timeout : timeout + 30000); // le tout premier démarrage de PowerShell est lent
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write([id, cmd, ...args.map(b64)].join('\t') + '\n');
    });
  }
  stop() { this.child?.kill(); }
}
