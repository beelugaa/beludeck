// Prépare le petit fichier de mise à jour à joindre à une Release GitHub : npm run release
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { ASSET, safePath } from '../lib/update.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), files = {};
const add = (p) => { const full = path.join(root, p); if (fs.statSync(full).isDirectory()) return fs.readdirSync(full).forEach((n) => add(`${p}/${n}`)); if (!safePath(p)) throw new Error(`Fichier refusé : ${p}`); files[p] = fs.readFileSync(full).toString('base64'); };
['server.js', 'package.json', 'LISEZMOI.md', 'version.txt', 'lib', 'helper', 'public', 'app'].forEach(add);
// Un secret ne doit jamais partir
const SECRET = /sl_sk_[\w-]{8,}|discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[\w-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}/;
for (const [p, b] of Object.entries(files)) if (/\.(js|cjs|json|html|css|md|ps1|cs|txt)$/.test(p) && SECRET.test(Buffer.from(b, 'base64').toString('utf8'))) throw new Error(`Une clé secrète traîne dans ${p}`);
const version = fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim(), base = JSON.parse(fs.readFileSync(path.join(root, 'update.json'), 'utf8')).base;
const out = path.join(root, 'dist'); fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, ASSET), zlib.gzipSync(JSON.stringify({ version, base, files }), { level: 9 }));
console.log(`Version ${version} : ${Object.keys(files).length} fichiers, ${Math.round(fs.statSync(path.join(out, ASSET)).size / 1024)} Ko\n1. Sur GitHub, crée une Release avec le tag v${version}\n2. Joins le fichier dist/${ASSET}`);
