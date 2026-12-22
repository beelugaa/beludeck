// Lecteur de sons caché : joue chaque son sur les haut-parleurs et, si demandé, dans un câble audio virtuel avec le micro.
const playing = new Map(); let conf = { hear: true, out: '', cable: '', mic: '' }, voice = null, micJob = 0;
const list = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.deviceId !== 'communications' && d.deviceId !== 'default' && d.label);
const idOf = async (kind, label) => (label ? (await list()).find((d) => d.kind === kind && d.label === label)?.deviceId : '') ?? null;
const report = () => deck.tell({ t: 'playing', list: [...playing].map(([id, p]) => ({ id, dur: p.dur, at: p.at })) });
function stop(id) { for (const [k, p] of [...playing]) if (id === undefined || k === id) { p.stopped = true; p.all.forEach((a) => { a.pause(); a.removeAttribute('src'); a.load(); }); playing.delete(k); } }
async function play({ id, url, volume }) {
  if (playing.has(id)) { stop(id); return report(); } // un deuxième appui arrête le son
  const sinks = []; if (conf.hear || !conf.cable) sinks.push((await idOf('audiooutput', conf.out)) ?? ''); if (conf.cable) { const c = await idOf('audiooutput', conf.cable); if (c) sinks.push(c); else deck.tell({ t: 'error', text: "Le câble audio n'est plus là, seul toi entends le son" }); }
  const p = { all: [], dur: 0, at: Date.now(), stopped: false }; playing.set(id, p);
  try {
    await Promise.all(sinks.map(async (s) => { const a = new Audio(url); a.volume = Math.max(0, Math.min(1, volume / 100)); p.all.push(a); if (s) await a.setSinkId(s); await a.play(); }));
    if (p.stopped) return; const first = p.all[0]; if (!first) throw new Error(); p.dur = Number.isFinite(first.duration) ? first.duration : 0; p.at = Date.now(); first.onended = () => { if (playing.get(id) === p) { stop(id); report(); } }; report();
  } catch { if (playing.get(id) === p) stop(id); report(); if (!p.stopped || p.all.length) deck.tell({ t: 'error', text: "Ce son n'a pas pu être joué" }); }
}
// Le micro passe dans le câble : les autres entendent la voix et les sons ensemble
async function mix() {
  const job = ++micJob; if (voice) { voice.a.pause(); voice.a.srcObject = null; voice.s.getTracks().forEach((t) => t.stop()); voice = null; }
  if (!conf.mic || !conf.cable) return deck.tell({ t: 'mic', on: false });
  try {
    const m = await idOf('audioinput', conf.mic), c = await idOf('audiooutput', conf.cable); if (!m || !c) throw new Error(); const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: m }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (job !== micJob) return s.getTracks().forEach((t) => t.stop()); const a = new Audio(); a.srcObject = s; await a.setSinkId(c); await a.play(); voice = { a, s }; s.getTracks()[0].onended = () => setTimeout(mix, 2000); deck.tell({ t: 'mic', on: true });
  } catch { if (job === micJob) deck.tell({ t: 'mic', on: false, bad: true }); }
}
let soon; navigator.mediaDevices.ondevicechange = () => { clearTimeout(soon); soon = setTimeout(() => { if (conf.mic) mix(); }, 1500); };
deck.on(async (m) => {
  if (m.t === 'play') play(m); if (m.t === 'stop') { stop(); report(); }
  if (m.t === 'setup') { const was = conf; conf = m.conf; if (was.mic !== conf.mic || was.cable !== conf.cable) mix(); }
  if (m.t === 'devices') { const l = await list().catch(() => []); deck.tell({ t: 'devices', out: l.filter((d) => d.kind === 'audiooutput').map((d) => d.label), mic: l.filter((d) => d.kind === 'audioinput').map((d) => d.label) }); }
});
deck.tell({ t: 'ready' });
