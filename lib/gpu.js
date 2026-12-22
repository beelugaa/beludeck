// Carte graphique NVIDIA, par nvidia-smi (installé avec le pilote). Ne tourne que si un bouton l'affiche.
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const ARGS = ['--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits', '-l', '2'];
export function parseGpu(line) {
  const [use, temp, used, total] = line.split(',').map((x) => parseFloat(x));
  const ok = Number.isFinite;
  return { use: ok(use) ? use / 100 : null, temp: ok(temp) ? temp : null, vram: ok(used) && total > 0 ? used / total : null };
}
export class Gpu {
  constructor({ command = 'nvidia-smi', args = ARGS, retryMs = 30000 } = {}) { Object.assign(this, { command, args, retryMs, value: null, child: null, next: 0 }); }
  want(on) {
    if (!on) return this.stop();
    if (this.child || Date.now() < this.next) return;
    const c = this.child = spawn(this.command, this.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let first = true;
    readline.createInterface({ input: c.stdout }).on('line', (l) => { if (this.child !== c) return; const v = parseGpu(l); if (first || v.use !== null || v.temp !== null) this.value = v; first = false; });
    const gone = () => { if (this.child === c) { this.child = null; this.value = null; this.next = Date.now() + this.retryMs; } };
    c.on('error', gone); c.on('exit', gone);
  }
  stop() { const c = this.child; this.child = null; this.value = null; c?.kill(); }
}
