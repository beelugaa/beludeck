<p align="right"><b>Français</b> | <a href="README.en.md">English</a></p>

<p align="center"><img src="docs/presentation.png" alt="Belu'Deck : le deck sur une tablette et un téléphone, avec les boutons Spotify, Discord, Medal et YouTube"></p>

<p align="center"><b>Ton téléphone ou ta tablette devient une console de boutons pour ton PC.</b><br>Gratuit, en français et en anglais, par le Wi-Fi. Rien à acheter, rien à installer sur le téléphone.</p>

<h3 align="center"><a href="https://github.com/beelugaa/beludeck/releases/latest/download/BeluDeck-Installateur.exe">Télécharger pour Windows</a></h3>

![Relié à Spotify, Discord, YouTube, Twitch, Kick, OBS et Medal](docs/applis.png)

![Les paroles suivent ta musique, avec tes playlists à côté](docs/musique.png)

![Un deck à ton style : ta photo ou tes couleurs en fond](docs/style.png)

![Le salon vocal Discord, avec le volume de chacun](docs/discord.png)

![L'éditeur sur le PC : tu bouges un bouton, la tablette suit en direct](docs/editeur-pc.png)

## **Ce que tu peux faire**

- **Discord :** couper ton micro ou ton casque, quitter le vocal, partager ton écran, régler le volume de chaque pote, voir tes notifications.
- **Spotify :** lecture, volume, recherche, likes, playlists, artistes suivis, file d'attente et paroles en direct, mot par mot quand c'est possible.
- **YouTube :** pause, avance, vidéo suivante et recherche.
- **OBS, Twitch et Kick :** lancer le live, changer de scène, lire le chat, changer le titre.
- **Medal :** garder tes meilleurs moments de jeu.
- **Table de sons :** tes sons en un appui, même dans le vocal.
- **Windows :** ouvrir ou fermer une appli, volume par appli, raccourcis clavier, verrouillage, processeur et carte graphique en direct.

Et aussi des dossiers, plusieurs pages, des presets, des suites d'actions, et le fond de ton choix : une couleur, un dégradé ou ta photo. Un petit chat se balade même sur tes boutons.

## **Installer**

1. Télécharge **[BeluDeck-Installateur.exe](https://github.com/beelugaa/beludeck/releases/latest/download/BeluDeck-Installateur.exe)** et ouvre-le.
2. Si Windows affiche « Windows a protégé votre ordinateur », c'est parce que l'installateur n'est pas signé (une signature coûte cher). Clique sur **Informations complémentaires**, puis **Exécuter quand même**. Ne le fais que si tu l'as téléchargé sur cette page.
3. Crée ton compte dans Belu'Deck. Il reste sur ton PC.
4. Si Windows demande une autorisation réseau, accepte pour les réseaux **privés**.
5. Clique sur **Connecter un appareil** et scanne le QR code avec ton téléphone ou ta tablette.

**Il te faut** Windows 10 ou 11 (64 bits), et un iPhone, un iPad ou un appareil Android sur le même Wi-Fi.

Les nouvelles versions s'installent avec le bouton vert dans l'appli, et tes boutons sont gardés.

## **Relier tes applis**

Dans **Extensions**, installe une appli : Belu'Deck te guide pour la relier. Spotify, Twitch et Kick demandent de créer une petite application gratuite sur leur site, et les étapes sont affichées. Relier Spotify demande un compte Premium.

Le reste est dans le [guide complet](LISEZMOI.md), avec les solutions aux problèmes courants.

## **Vie privée et sécurité**

- Tes boutons, ton compte et tes connexions restent sur ton PC.
- Quand tu ouvres les paroles, le titre, l'artiste, l'album, la durée et le code du morceau (ISRC) partent vers [LRCLIB](https://lrclib.net) et [LRCMux](https://lrcmux.dev).
- Les notifications Discord restent en mémoire, jamais écrites sur le disque. Seuls les appareils qui les activent les reçoivent.
- La liaison avec le téléphone n'est pas chiffrée : reste sur ton Wi-Fi, choisis un mot de passe que tu n'utilises nulle part ailleurs, et n'ouvre pas le port 4747 sur ta box.

## **Pour les développeurs**

Il faut Node.js 18 ou plus.

```
npm install
npm start              # le deck, sans la fenêtre Windows
npm test               # les tests
npm run release        # le fichier du bouton vert
npm run installateur -- chemin/vers/electron-win32-x64
```

Un problème ou une idée ? Ouvre une [issue](https://github.com/beelugaa/beludeck/issues).

---

Fait par **Beluga**. Belu'Deck n'est lié ni à Discord, Spotify, YouTube, Twitch, Kick, OBS ou Medal, ni à Elgato. Leurs noms et logos leur appartiennent.
