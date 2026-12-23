// Emoji-Kürzel beim Schreiben: „:“ und die ersten Buchstaben, in der eigenen Sprache oder mit dem verbreiteten englischen Namen
import { T } from './i18n.js';

const LIST = [
  ['👍', T('Daumen hoch'), 'thumbsup'], ['👎', T('Daumen runter'), 'thumbsdown'], ['❤️', T('Herz'), 'heart'], ['😀', T('Grinsen'), 'grinning'], ['😂', T('Lachtränen'), 'joy'],
  ['🙂', T('Lächeln'), 'smile'], ['😉', T('Zwinkern'), 'wink'], ['😍', T('Verliebt'), 'heart_eyes'], ['🤔', T('Nachdenklich'), 'thinking'], ['😮', T('Staunen'), 'open_mouth'],
  ['😢', T('Weinen'), 'cry'], ['😡', T('Wütend'), 'rage'], ['🙏', T('Danke'), 'pray thanks'], ['👏', T('Applaus'), 'clap'], ['🙌', T('Jubel'), 'raised_hands'], ['💪', T('Stark'), 'muscle'],
  ['👀', T('Augen'), 'eyes'], ['👋', T('Winken'), 'wave'], ['🎉', T('Feiern'), 'tada party'], ['🚀', T('Rakete'), 'rocket'], ['🔥', T('Feuer'), 'fire'], ['⭐', T('Stern'), 'star'],
  ['💡', T('Idee'), 'bulb'], ['✅', T('Haken'), 'check'], ['❌', T('Kreuz'), 'x_mark'], ['❓', T('Frage'), 'question'], ['❗', T('Ausrufezeichen'), 'exclamation'], ['⚠️', T('Warnung'), 'warning'],
  ['🎯', T('Ziel'), 'dart target'], ['📌', T('Stecknadel'), 'pushpin'], ['📅', T('Kalender'), 'calendar'], ['🏆', T('Pokal'), 'trophy'], ['☕', T('Kaffee'), 'coffee'], ['🐛', T('Käfer'), 'bug'],
].map(([emoji, name, short]) => ({ emoji, name, words: [name, ...short.split(' ')].map((w) => w.toLowerCase().replace(/\s+/g, '_')) }));

// Mindestens zwei Buchstaben und nur am Wortanfang: „10:30“ und „:)“ bleiben Text
export const EMOJI_AT = /(^|[\s(])(:([\p{L}_]{2,}))$/u;

export const emojiFor = (typed) => {
  const q = typed.toLowerCase();
  const starts = (x) => x.words.some((w) => w.startsWith(q));
  return [...LIST.filter(starts), ...LIST.filter((x) => !starts(x) && x.words.some((w) => w.includes('_' + q)))];
};
