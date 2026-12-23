<p align="right"><a href="README.md">Français</a> | <b>English</b></p>

<p align="center"><img src="docs/en/presentation.png" alt="Belu'Deck on a tablet and a phone, with Spotify, Discord, Medal and YouTube buttons"></p>

<p align="center"><b>Your phone or tablet becomes a button console for your PC.</b><br>Free, in English and French, over Wi-Fi. Nothing to buy, nothing to install on the phone.</p>

<h3 align="center"><a href="https://github.com/beelugaa/beludeck/releases/latest/download/BeluDeck-Installateur.exe">Download for Windows</a></h3>

![Linked to Spotify, Discord, YouTube, Twitch, Kick, OBS and Medal](docs/en/apps.png)

![Lyrics that follow your music, with your playlists next to them](docs/en/music.png)

![A deck in your style: your photo or colors in the background](docs/en/style.png)

![The Discord voice channel, with everyone's volume](docs/en/discord.png)

![The editor on the PC: move a button and the tablet follows live](docs/en/editor.png)

## **What you can do**

- **Discord:** mute your mic or headset, leave voice, share your screen, set each friend's volume, see your notifications.
- **Spotify:** playback, volume, search, likes, playlists, artists you follow, queue and live lyrics, word by word when possible.
- **YouTube:** pause, skip ahead, next video and search.
- **OBS, Twitch and Kick:** go live, switch scenes, read chat, change the title.
- **Medal:** save your best gaming moments.
- **Soundboard:** your sounds in one press, even in voice chat.
- **Windows:** open or close an app, per-app volume, keyboard shortcuts, lock, live processor and graphics card.

There are also folders, several pages, presets, sequences of actions, and the background you like: a color, a gradient or your photo. A little cat even wanders across your buttons.

## **Install**

1. Download **[BeluDeck-Installateur.exe](https://github.com/beelugaa/beludeck/releases/latest/download/BeluDeck-Installateur.exe)** and open it.
2. If Windows says it “protected your PC”, that's because the installer isn't signed (a signature is expensive). Click **More info**, then **Run anyway**. Only do this if you downloaded it from this page.
3. Create your account in Belu'Deck. It stays on your PC.
4. If Windows asks for network access, allow it on **private** networks.
5. Click **Connect a device** and scan the QR code with your phone or tablet.

**You need** Windows 10 or 11 (64-bit), and an iPhone, iPad or Android device on the same Wi-Fi.

New versions install with the green button in the app, and your buttons are kept. The app follows your device's language. To change it: **Settings**, **Language**.

## **Link your apps**

In **Extensions**, install an app and Belu'Deck walks you through linking it. Spotify, Twitch and Kick ask you to create a small free app on their website, and the steps are shown. Linking Spotify requires Premium.

## **If something doesn't work**

- **The phone can't find the PC:** in “Connect a device”, switch to the IP address. Both must be on the same Wi-Fi, set to “Private” in Windows.
- **A button does nothing in a game:** if the game runs as administrator, Windows blocks the keys the deck sends.
- **The screen turns off:** on iPhone, Settings, Display & Brightness, Auto-Lock, Never.
- **Forgot your password:** quit the deck, delete `compte.json` in `%APPDATA%\BeluDeck\data`, start it again and create an account. Your buttons are kept.

## **Privacy and security**

- Your buttons, account and connections stay on your PC.
- When you open the lyrics, the title, artist, album, length and track code (ISRC) are sent to [LRCLIB](https://lrclib.net) and [LRCMux](https://lrcmux.dev).
- Discord notifications stay in memory and are never written to disk. Only devices that turn them on receive them.
- The connection to the phone isn't encrypted: stay on your own Wi-Fi, choose a password you don't use anywhere else, and don't open port 4747 on your router.

## **For developers**

You need Node.js 18 or later.

```
npm install
npm start              # the deck, without the Windows window
npm test               # the tests
npm run release        # the green button's file
npm run installateur -- path/to/electron-win32-x64
```

The code is in French. The English text lives in one file, `public/en.js`: one line per sentence, so fixing a translation is easy.

Found a problem or have an idea? Open an [issue](https://github.com/beelugaa/beludeck/issues).

---

Made by **Beluga**. Belu'Deck isn't affiliated with Discord, Spotify, YouTube, Twitch, Kick, OBS or Medal, or with Elgato. Their names and logos belong to them.
