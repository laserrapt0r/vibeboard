// Status eines Boards oder Frames: ein Etikett ohne Wirkung auf Rechte. Gleiche Liste wie STATUS in lib/board-info.js.
import { T } from './i18n.js';

// Text und Farbe; der Text steht immer dabei, die Farbe allein sagt nichts
export const STATUS = {
  draft: [T('Entwurf'), '#5c6670'],
  review: [T('In Prüfung'), '#9a5b00'],
  approved: [T('Freigegeben'), '#1b7a37'],
  done: [T('Fertig'), '#1864ab'],
  outdated: [T('Veraltet'), '#b02a2a'],
};
export const statusOf = (v) => (typeof v === 'string' && Object.hasOwn(STATUS, v) ? v : null);
