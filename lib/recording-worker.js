'use strict';
// Liest, prüft und verpackt Aufnahmen von Rundgängen in einem eigenen Prozess neben dem Server (lib/recordings.js startet ihn über lib/side-process.js).
const { answerBytes } = require('./side-process');
const webm = require('./webm');
const soundOnly = require('./sound-only');

// { refused: 'format' | 'large' | 'empty' } oder { audio, video, same }. same: Die Datei bleibt, wie sie ist, neu verpacken geht nicht
const WORK = {
  camera: (b, m) => webm.cut(webm.read(b, m), m),
  sound: (b, m) => {
    if (m.type !== 'audio/webm') return soundOnly[m.type](b) ? { audio: true, video: false, same: true } : { refused: 'format' };
    const file = webm.read(b, { ...m, soundOnly: true });
    return file.odd ? { audio: true, video: false, same: true } : webm.cut(file, m);
  },
};

answerBytes(({ kind, ...m }, b) => {
  try {
    const { data = null, ...about } = WORK[kind](b, m) || { refused: 'empty' }; // Im Ausschnitt bleibt nichts übrig
    return { value: about, data };
  } catch (e) {
    if (!(e instanceof webm.WebmError)) throw e;
    return { value: { refused: e instanceof webm.TooLarge ? 'large' : 'format' } };
  }
});
