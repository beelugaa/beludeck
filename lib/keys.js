// Nom de touche -> code Windows (VK)
export const VK = {
  CTRL: 0x11, ALT: 0x12, SHIFT: 0x10, WIN: 0x5b,
  ENTREE: 0x0d, ECHAP: 0x1b, ESPACE: 0x20, TAB: 0x09, RETOUR: 0x08, SUPPR: 0x2e, INSER: 0x2d,
  DEBUT: 0x24, FIN: 0x23, PAGEHAUT: 0x21, PAGEBAS: 0x22,
  GAUCHE: 0x25, HAUT: 0x26, DROITE: 0x27, BAS: 0x28, IMPR: 0x2c, POINT: 0xbe, PLUS: 0x6b, MOINS: 0x6d, PAUSE: 0x13,
  ...Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`F${i + 1}`, 0x70 + i])),
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].map((c) => [c, c.charCodeAt(0)])),
};
export const MODIFIERS = ['CTRL', 'ALT', 'SHIFT', 'WIN'];
export const MEDIA = { next: 0xb0, prev: 0xb1, stop: 0xb2, playpause: 0xb3 };
