// Fabrique l'installateur Windows : npm run installateur
// Il faut NSIS (makensis) et l'archive Electron décompressée, dont le chemin est donné en argument :
//   node tools/installer.mjs chemin/vers/electron-win32-x64
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), electron = process.argv[2];
if (!electron || !fs.existsSync(path.join(electron, 'electron.exe'))) throw new Error('Donne le dossier Electron pour Windows (celui qui contient electron.exe)');
const version = fs.readFileSync(path.join(root, 'version.txt'), 'utf8').trim(), out = path.join(root, 'dist'), prog = path.join(out, 'programme'), app = path.join(prog, 'resources', 'app');
fs.rmSync(prog, { recursive: true, force: true }); fs.cpSync(electron, prog, { recursive: true });
fs.rmSync(path.join(prog, 'resources', 'default_app.asar'), { force: true }); fs.mkdirSync(app, { recursive: true });
// Seulement le programme : jamais data/, ni les tests, ni les outils
for (const f of ['server.js', 'package.json', 'package-lock.json', 'LISEZMOI.md', 'version.txt', 'update.json', 'lib', 'helper', 'public', 'app']) fs.cpSync(path.join(root, f), path.join(app, f), { recursive: true });
execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: app, stdio: 'inherit', shell: process.platform === 'win32' });

// Nom et logo dans l'exe
const exe = ResEdit.NtExecutable.from(fs.readFileSync(path.join(prog, 'electron.exe')), { ignoreCert: true }), res = ResEdit.NtExecutableResource.from(exe);
const icons = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'public', 'app.ico'))).icons.map((i) => i.data);
for (const g of ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons);
const [info] = ResEdit.Resource.VersionInfo.fromEntries(res.entries), [a, b, c] = version.split('.').map(Number);
info.setFileVersion(a, b, c, 0); info.setProductVersion(a, b, c, 0);
for (const lang of info.getAllLanguagesForStringValues()) info.setStringValues(lang, { ProductName: "Belu'Deck", FileDescription: "Belu'Deck", CompanyName: 'Beluga', LegalCopyright: '', OriginalFilename: 'BeluDeck.exe', InternalName: 'BeluDeck' });
info.outputToResourceEntries(res.entries); res.outputResource(exe);
fs.writeFileSync(path.join(prog, 'BeluDeck.exe'), Buffer.from(exe.generate())); fs.rmSync(path.join(prog, 'electron.exe'));

execFileSync('makensis', ['-V2', `-DVERSION=${version}`, `-DPROG=${prog}`, `-DICON=${path.join(root, 'public', 'app.ico')}`, `-DOUT=${path.join(out, 'BeluDeck-Installateur.exe')}`, path.join(root, 'tools', 'installer.nsi')], { stdio: 'inherit' });
console.log(`Installateur ${version} : ${Math.round(fs.statSync(path.join(out, 'BeluDeck-Installateur.exe')).size / 1e6)} Mo`);
