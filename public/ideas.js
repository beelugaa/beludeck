import { trName, tr } from './i18n.js';
// Boutons prêts à l'emploi : [nom, icône, couleur, action, logo, action en appui long]
const key = (...keys) => ({ type: 'hotkey', keys });
const spotify = (cmd) => ({ type: 'media', target: 'spotify', cmd });
const app = (path, process, mode = 'open', force = false) => ({ type: 'app', mode, path, args: '', process, force });
const medal = (cmd, ...keys) => ({ type: 'medal', cmd, keys });
const tw = (cmd) => ({ type: 'twitch', cmd, title: '', game: '', text: '' });
const obs = (cmd, name = '') => ({ type: 'obs', cmd, name });
const video = (cmd) => ({ type: 'video', cmd });
const kick = (cmd) => ({ type: 'kick', cmd, title: '', game: '', text: '' });
export const IDEAS = [
  ['Discord', [
    ['Micro', 'mic', 'lilas', { type: 'discord', cmd: 'mute' }, 'Discord', { type: 'discord', cmd: 'deafen' }],
    ['Casque', 'headphones', 'lilas', { type: 'discord', cmd: 'deafen' }, 'Discord'],
    ['Raccrocher', 'phone-off', 'corail', { type: 'discord', cmd: 'hangup' }, 'Discord'],
    ['Discord plus', 'volume-2', 'lilas', { type: 'appvolume', cmd: 'up', step: 5, process: 'Discord' }, 'Discord'],
    ['Discord moins', 'volume-1', 'lilas', { type: 'appvolume', cmd: 'down', step: 5, process: 'Discord' }, 'Discord'],
    ['Discord', 'message-circle', 'lilas', app('discord://', 'Discord', 'open', true), 'Discord', app('discord://', 'Discord', 'close', true)],
    ['Vocal', 'users', 'lilas', { type: 'panel', show: 'voice' }, 'Discord'],
    ['Partager', 'screen-share', 'lilas', { type: 'discord', cmd: 'share' }, 'Discord'],
    ['Annonce', 'send', 'lilas', { type: 'webhook', url: '', message: '' }, 'Discord'],
  ]],
  ['Spotify', [
    ['Lecture', 'play', 'menthe', spotify('playpause'), 'Spotify'],
    ['Suivant', 'skip-forward', 'menthe', spotify('next'), 'Spotify', spotify('forward')],
    ['Précédent', 'skip-back', 'menthe', spotify('prev'), 'Spotify', spotify('back')],
    ['Aléatoire', 'shuffle', 'menthe', spotify('shuffle'), 'Spotify'],
    ['Répéter', 'repeat', 'menthe', spotify('repeat'), 'Spotify'],
    ['Liker', 'heart', 'menthe', spotify('like'), 'Spotify'], ['Playlists', 'list-music', 'menthe', { type: 'panel', show: 'music' }, 'Spotify'],
    ['+15 s', 'rotate-cw', 'menthe', spotify('forward'), 'Spotify'],
    ['-15 s', 'rotate-ccw', 'menthe', spotify('back'), 'Spotify'],
    ['Spotify plus', 'volume-2', 'menthe', { type: 'appvolume', cmd: 'up', step: 5, process: 'Spotify' }, 'Spotify'],
    ['Spotify moins', 'volume-1', 'menthe', { type: 'appvolume', cmd: 'down', step: 5, process: 'Spotify' }, 'Spotify'],
    ['Spotify', 'music', 'menthe', app('spotify:', 'Spotify', 'open', true), 'Spotify', app('spotify:', 'Spotify', 'close', true)],
  ]],
  ['Son', [
    ['Plus fort', 'volume-2', 'creme', { type: 'volume', cmd: 'up', step: 4 }],
    ['Moins fort', 'volume-1', 'creme', { type: 'volume', cmd: 'down', step: 4 }],
    ['Muet', 'volume-x', 'corail', { type: 'volume', cmd: 'mute', step: 4 }],
    ['Sortie son', 'speaker', 'moutarde', { type: 'output' }],
    ['Micro du PC', 'mic-vocal', 'lilas', { type: 'mic' }],
    ['Table de sons', 'audio-lines', 'moutarde', { type: 'panel', show: 'sounds' }],
    ['Jouer un son', 'bell', 'moutarde', { type: 'sound', file: '', name: '', volume: 80 }],
    ['Autre lecteur', 'play', 'creme', { type: 'media', target: 'any', cmd: 'playpause' }],
  ]],
  ['YouTube', [
    ['YouTube', 'tv', 'corail', { type: 'panel', show: 'video' }, 'YouTube'], ['Lecture vidéo', 'play', 'corail', video('playpause'), 'YouTube'], ['Vidéo suivante', 'skip-forward', 'corail', video('next'), 'YouTube'], ['Vidéo précédente', 'skip-back', 'corail', video('prev'), 'YouTube'],
    ['+10 s', 'rotate-cw', 'corail', video('forward'), 'YouTube'], ['-10 s', 'rotate-ccw', 'corail', video('back'), 'YouTube'], ['Ouvrir YouTube', 'app-window', 'corail', video('open'), 'YouTube'],
  ]],
  ['Kick', [
    ['Kick', 'tv', 'menthe', { type: 'panel', show: 'kick' }, 'Kick'], ['Titre Kick', 'pencil', 'menthe', kick('title'), 'Kick'], ['Message Kick', 'send', 'menthe', kick('say'), 'Kick'],
  ]],
  ['Twitch', [
    ['Twitch', 'tv', 'lilas', { type: 'panel', show: 'twitch' }, 'Twitch'], ['Clip', 'clapperboard', 'corail', tw('clip'), 'Twitch'], ['Marquer', 'bookmark', 'moutarde', tw('marker'), 'Twitch'], ['Titre', 'pencil', 'lilas', tw('title'), 'Twitch'], ['Message', 'send', 'lilas', tw('say'), 'Twitch'],
  ]],
  ['OBS', [
    ['Live', 'radio', 'corail', obs('stream'), 'OBS Studio'], ['Enregistrer', 'circle-dot', 'corail', obs('record'), 'OBS Studio'], ['Pause', 'pause', 'moutarde', obs('pause'), 'OBS Studio'], ['Clip OBS', 'clapperboard', 'corail', obs('replay'), 'OBS Studio'],
    ['Caméra virtuelle', 'video', 'ciel', obs('cam'), 'OBS Studio'], ['Scène', 'layers', 'ciel', obs('scene'), 'OBS Studio'], ['Couper une source', 'volume-x', 'lilas', obs('input'), 'OBS Studio'], ['Tout OBS', 'video', 'ciel', { type: 'panel', show: 'obs' }, 'OBS Studio'],
  ]],
  ['Medal', [
    ['Clip Medal', 'clapperboard', 'moutarde', medal('clip', 'F8'), 'Medal'], ['Enregistrer', 'circle-dot', 'corail', medal('record', 'ALT', 'F7'), 'Medal'], ['Capture Medal', 'camera', 'ciel', medal('shot'), 'Medal'], ['Ouvrir Medal', 'app-window', 'creme', medal('open'), 'Medal'],
  ]],
  ['Jeu et vidéo', [
    ['Clip 30 s', 'clapperboard', 'corail', key('ALT', 'WIN', 'G')],
    ['Enregistrer', 'circle-dot', 'corail', key('ALT', 'WIN', 'R')],
    ['Photo du jeu', 'camera', 'ciel', key('ALT', 'WIN', 'IMPR')],
    ['Game Bar', 'gamepad-2', 'ciel', key('WIN', 'G')],
    ['Plein écran', 'maximize', 'creme', key('F11')],
  ]],
  ['Windows', [
    ['Capture', 'scan-line', 'ciel', key('SHIFT', 'WIN', 'S')],
    ['Presse-papiers', 'clipboard', 'ciel', key('WIN', 'V')],
    ['Émojis', 'smile', 'moutarde', { type: 'hotkey', keys: ['WIN', 'POINT'] }],
    ['Bureau', 'monitor', 'creme', key('WIN', 'D')],
    ['Fenêtres', 'layers', 'creme', key('WIN', 'TAB')],
    ['Bureau suivant', 'screen-share', 'ciel', key('CTRL', 'WIN', 'DROITE')],
    ['Bureau précédent', 'screen-share', 'ciel', key('CTRL', 'WIN', 'GAUCHE')],
    ['Gestionnaire', 'cpu', 'corail', key('CTRL', 'SHIFT', 'ECHAP')],
    ['Fermer fenêtre', 'x', 'corail', key('ALT', 'F4')],
    ['Explorateur', 'folder', 'moutarde', key('WIN', 'E')],
    ['Fenêtre à gauche', 'layout-grid', 'creme', key('WIN', 'GAUCHE')],
    ['Fenêtre à droite', 'layout-grid', 'creme', key('WIN', 'DROITE')],
  ]],
  ['Édition', [
    ['Copier', 'copy', 'ciel', key('CTRL', 'C')], ['Coller', 'clipboard', 'ciel', key('CTRL', 'V')],
    ['Annuler', 'undo-2', 'moutarde', key('CTRL', 'Z')], ['Rétablir', 'redo-2', 'moutarde', key('CTRL', 'Y')],
    ['Enregistrer', 'save', 'menthe', key('CTRL', 'S')], ['Zoom', 'zoom-in', 'creme', key('CTRL', 'PLUS')],
    ['Texte rapide', 'type', 'creme', { type: 'text', text: '', enter: false }],
  ]],
  ['Pages', [
    ['Page suivante', 'arrow-right', 'creme', { type: 'turn', to: 'next' }], ['Page précédente', 'arrow-left', 'creme', { type: 'turn', to: 'prev' }],
  ]],
  ['Barres', [
    ['Barre de musique', 'music', 'creme', { type: 'widget', show: 'music' }], ['Barre de volume', 'volume-2', 'creme', { type: 'widget', show: 'volume' }],
  ]],
  ['Infos et temps', [
    ['Heure', 'clock', 'creme', { type: 'widget', show: 'clock' }], ['Processeur', 'cpu', 'ciel', { type: 'widget', show: 'cpu' }], ['Mémoire', 'memory-stick', 'lilas', { type: 'widget', show: 'ram' }],
    ['Carte graphique', 'gpu', 'menthe', { type: 'widget', show: 'gpu' }], ['Temp. GPU', 'thermometer', 'corail', { type: 'widget', show: 'gputemp' }], ['Mémoire vidéo', 'memory-stick', 'menthe', { type: 'widget', show: 'vram' }],
    ['5 minutes', 'timer', 'moutarde', { type: 'timer', minutes: 5 }], ['25 minutes', 'timer', 'moutarde', { type: 'timer', minutes: 25 }], ['1 heure', 'timer', 'moutarde', { type: 'timer', minutes: 60 }],
  ]],
  ['Alimentation', [
    ['Verrouiller', 'lock', 'corail', { type: 'lock' }], ['Écran éteint', 'monitor-off', 'creme', { type: 'power', cmd: 'screenoff' }], ['Veille', 'moon', 'ciel', { type: 'power', cmd: 'sleep' }],
    ['Redémarrer', 'refresh-cw', 'moutarde', { type: 'power', cmd: 'restart' }], ['Éteindre', 'power', 'corail', { type: 'power', cmd: 'shutdown' }],
  ]],
];
// « ref » : le nom français, qui ne change pas avec la langue (utilisé par guide.js)
for (const g of IDEAS) { for (const x of g[1]) x.ref = `${g[0]}/${x[0]}`; g[0] = tr(g[0]); for (const x of g[1]) x[0] = trName(x[0]); }
