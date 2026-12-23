// Decks tout prêts du guide de démarrage. Chacun est une liste d'idées, dans l'ordre ; on garde celles dont l'extension est installée.
import { IDEAS } from './ideas.js';
import { isOff } from './ext.js';
const SON = ['Son/Moins fort', 'Son/Muet', 'Son/Plus fort'];
export const DECKS = {
  jour: ['Tous les jours', 'Micro, musique et raccourcis du PC', ['Discord/Micro', 'Discord/Casque', 'Discord/Vocal', 'Spotify/Précédent', 'Spotify/Lecture', 'Spotify/Suivant', 'YouTube/Lecture vidéo', ...SON, 'Son/Table de sons', 'Windows/Capture', 'Windows/Bureau', 'Infos et temps/Heure', 'Alimentation/Verrouiller']],
  jeu: ['Pour jouer', 'Clips, vocal et état du PC', ['Discord/Micro', 'Discord/Casque', 'Discord/Vocal', 'Medal/Clip Medal|Jeu et vidéo/Clip 30 s', 'Medal/Capture Medal|Jeu et vidéo/Photo du jeu', 'Discord/Discord moins', 'Discord/Discord plus', 'Spotify/Lecture', 'Spotify/Suivant', ...SON, 'Infos et temps/Processeur', 'Infos et temps/Carte graphique', 'Jeu et vidéo/Plein écran']],
  live: ['Pour streamer', 'Live, clips, titre et scènes', ['OBS/Live', 'OBS/Enregistrer|Jeu et vidéo/Enregistrer', 'OBS/Tout OBS', 'OBS/Clip OBS|Jeu et vidéo/Clip 30 s', 'Twitch/Twitch', 'Twitch/Clip', 'Twitch/Titre', 'Kick/Kick', 'Kick/Titre Kick', 'Discord/Micro', 'Son/Micro du PC', 'Son/Table de sons', 'Spotify/Lecture', 'Spotify/Suivant', 'Son/Muet', 'Infos et temps/Heure']],
  musique: ['Musique', 'Lecture, playlists et volume', ['Spotify/Précédent', 'Spotify/Lecture|Son/Autre lecteur', 'Spotify/Suivant', 'Spotify/Liker', 'Spotify/Playlists', 'Spotify/Spotify moins', 'Spotify/Spotify plus', 'Spotify/Aléatoire', 'YouTube/YouTube', 'YouTube/Lecture vidéo', ...SON, 'Son/Sortie son', 'Infos et temps/Heure']],
};
const all = new Map(IDEAS.flatMap(([, l]) => l.map((x) => [x.ref, x])));
// « A|B » : B remplace A quand l'extension de A n'est pas là
export const ideasFor = (kind, ext) => DECKS[kind][2].map((r) => r.split('|').map((n) => all.get(n)).find((x) => x && !isOff(x[3], ext))).filter(Boolean);
export const toButton = ([label, name, color, action, logo = '', long], id) => structuredClone({ id, label, icon: { kind: 'set', name }, color, logo, action, ...(long && { long }) });
