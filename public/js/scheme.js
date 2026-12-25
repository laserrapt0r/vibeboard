// Hell, dunkel oder wie das System. Klassisches Skript im Kopf jeder Seite, vor allem anderen: Das Design steht damit fest, bevor der Browser
// zum ersten Mal zeichnet. Die Wahl liegt im Profil (colorScheme), im Browser steht eine Kopie für den Seitenstart; Gäste haben nur die Kopie.
(() => {
  const KEY = 'vibeboard.scheme', KINDS = ['auto', 'light', 'dark'];
  const system = matchMedia('(prefers-color-scheme: dark)');
  const listeners = [];
  const read = (key) => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  };
  // Bis 4.55 gab es nur einen Schalter für dunkel, gespeichert je Browser. Wer ihn eingeschaltet hatte, behält das dunkle Design.
  const old = !KINDS.includes(read(KEY)) && !!(read('vibeboard.settings')?.dark || read('vibeboard.settings')?.neon);
  let kind = KINDS.includes(read(KEY)) ? read(KEY) : old ? 'dark' : 'auto';
  let dark = null;

  function apply() {
    const now = kind === 'dark' || (kind === 'auto' && system.matches);
    if (now === dark) return;
    dark = now;
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'; // färbt den Grund, solange das Stylesheet noch lädt
    listeners.forEach((fn) => fn(dark));
  }
  apply();
  system.addEventListener('change', apply);
  // Andere Tabs desselben Browsers ziehen mit
  const again = () => {
    if (!KINDS.includes(read(KEY))) return;
    kind = read(KEY);
    apply();
  };
  addEventListener('storage', (e) => e.key === KEY && again());
  // Eine mit „Zurück“ wieder hervorgeholte Seite hat Wechsel in der Zwischenzeit verpasst
  addEventListener('pageshow', (e) => e.persisted && again());

  globalThis.ColorScheme = {
    KINDS,
    get kind() {
      return kind;
    },
    get dark() {
      return dark;
    },
    /** Aus der Zeit vor dem Profil übernommen und dort noch nicht gespeichert */
    old,
    set(next) {
      if (!KINDS.includes(next)) return;
      kind = next;
      try {
        localStorage.setItem(KEY, JSON.stringify(kind));
      } catch { /* Speicher gesperrt: gilt bis zum Neuladen */ }
      apply();
    },
    /** Was im Profil steht (colorScheme, null: noch nie gewählt), gilt vor dem, was sich dieser Browser gemerkt hat */
    adopt(user) {
      if (!user || user.guest) return;
      if (user.colorScheme) this.set(user.colorScheme);
      else if (!old) this.set('auto');
    },
    onChange: (fn) => listeners.push(fn),
  };
})();
