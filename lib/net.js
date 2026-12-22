import os from 'node:os';
import dgram from 'node:dgram';

const VIRTUAL = /vethernet|wsl|docker|virtualbox|vmware|hyper-v|tailscale|zerotier|hamachi|radmin|loopback|vpn/i;

// L'adresse par laquelle le PC sort sur le réseau (aucun paquet n'est envoyé)
const routed = () => new Promise((resolve) => {
  const s = dgram.createSocket('udp4');
  const end = (v) => { try { s.close(); } catch { /* déjà fermé */ } resolve(v); };
  s.on('error', () => end(null));
  s.connect(53, '1.1.1.1', () => end(s.address().address));
});

export async function lanAddresses() {
  const list = Object.entries(os.networkInterfaces()).flatMap(([name, xs]) => xs
    .filter((x) => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.'))
    .map((x) => ({ address: x.address, virtual: VIRTUAL.test(name) })));
  const main = await routed();
  const score = (x) => (x.virtual ? 10 : 0) + (x.address === main ? 0 : 2) + (x.address.startsWith('192.168.') ? 0 : 1);
  return list.sort((a, b) => score(a) - score(b)).map((x) => x.address);
}
export const localName = () => `${os.hostname().split('.')[0].toLowerCase()}.local`;
