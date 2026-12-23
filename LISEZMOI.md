# Belu'Deck

Ton téléphone ou ta tablette devient une console de boutons pour ton PC, par le Wi-Fi.

## Démarrer

1. Ouvre **Belu'Deck** depuis le raccourci du Bureau.
2. Si Windows demande une autorisation réseau, accepte pour les réseaux **privés**.
3. Clique sur **Connecter un appareil** et scanne le QR code avec le téléphone : il se connecte tout seul. Tu peux relier plusieurs appareils.
4. Le téléphone t'explique comment l'ajouter à l'écran d'accueil, selon ton appareil (aussi dans ••• plus tard).

Coche **Rester connecté** pour ne pas retaper ton mot de passe quand tu rouvres l'appli.

Fermer la fenêtre laisse le deck actif : il reste près de l'horloge. Clic droit sur son icône pour le quitter ou mettre un raccourci sur le Bureau. « Démarrer avec Windows » est dans **Paramètres**.

## Tailles et apparence

Sur le téléphone : **•••**, puis « Modifier les boutons ». Sur le PC : clic droit sur un bouton, ou clique dans le vide pour l'apparence générale. Les changements se font des deux côtés à la fois.

## Extensions

Dans **Extensions**, active ce que tu utilises : Spotify, Discord, YouTube, Twitch, Kick, Table de sons, OBS, Medal. Deux onglets : **Installées** et **Marketplace**. Leurs boutons sont dans la **Bibliothèque**.

- **Discord :** après l'avoir relié, tu vois qui parle dans ton salon et tu règles le volume de chacun, pour toi seulement.
- **Partage d'écran Discord :** le bouton « Partager » montre tes applis ouvertes. La première fois, accepte la demande dans Discord.
- **Spotify :** relie ton compte pour chercher, liker, lancer et remplir tes playlists, et voir les artistes que tu suis (Premium nécessaire). Pour ces deux derniers, Spotify redemande ton accord : touche « Autoriser sur le PC » et accepte dans le navigateur.
- **Notifications Discord :** active-les dans les réglages de la tablette ou du téléphone, puis accepte dans Discord sur le PC.
- **Twitch :** relie ta chaîne avec un code pour le chat, les clips et le titre.
- **Table de sons :** pour que tes potes entendent, installe VB-CABLE, choisis-le dans les réglages de l'extension, puis choisis « CABLE Output » comme micro dans Discord.
- **OBS :** dans OBS, Outils, Paramètres du serveur WebSocket, active le serveur, puis copie son mot de passe dans Extensions, OBS, Relier.

## Spotify

Les boutons pilotent Spotify seul, jamais Netflix ou YouTube. Il faut avoir lancé un titre une fois. Si rien ne réagit : dans Spotify, Paramètres, Affichage, active la superposition des touches multimédias.

**Paroles :** ouvre le lecteur (touche la musique), puis le micro en haut à gauche. Le PC demande alors les paroles à lrclib.net, puis à lrcmux.dev s'il ne trouve pas, en envoyant le titre, l'artiste, l'album et la durée.

## Discord

- **Sans liaison :** dans Discord, Paramètres, Raccourcis clavier : mode muet = Ctrl + Alt + Maj + M, mode sourdine = Ctrl + Alt + Maj + D.
- **Avec « Relier Discord » :** plus de raccourci, et le bouton devient rouge quand tu es coupé.

## Si ça ne marche pas

- **Le téléphone ne trouve pas le PC** : dans « Connecter un appareil », passe à l'adresse IP. Même Wi-Fi pour les deux, et réseau « Privé » dans Windows.
- **Un bouton ne fait rien pendant un jeu** : si le jeu tourne en administrateur, Windows bloque les touches envoyées par le deck.
- **Mot de passe oublié** : sur le PC, clique sur « Mot de passe oublié ? » sous la connexion, ou va dans Paramètres, Compte, Mot de passe. Tes boutons sont gardés ; ton téléphone devra se reconnecter.
- **L'écran s'éteint** : iPhone, Réglages, Luminosité et affichage, Verrouillage automatique, Jamais.

## Sécurité

- L'éditeur ne s'ouvre que sur le PC. Un appareil connecté peut appuyer sur tes boutons et régler le son et la musique.
- Si tu actives la souris et le clavier dans Paramètres, un appareil connecté peut tout faire sur le PC.
- La liaison n'est pas chiffrée : prends un mot de passe que tu n'utilises nulle part ailleurs, reste sur ton Wi-Fi, et n'ouvre pas le port 4747 sur ta box.
- Les fichiers `.json` de `data/` contiennent tes connexions (Discord, OBS, Spotify, Twitch) : ne les partage pas.

## Fichiers

Tes boutons, sons, images et ton compte sont dans `%APPDATA%\BeluDeck\data` (tape cette adresse dans l'Explorateur Windows). Les mises à jour n'y touchent jamais.
