// Administration: Anbieter der KI-Funktionen eintragen, prüfen und einschalten. Der gespeicherte Schlüssel kommt nie zurück in den Browser.
import { T } from './i18n.js';
import { h, api, toast } from './util.js';

const API = '/api/admin/settings';

/** all: Antwort von GET /api/admin/settings, done: danach neu laden */
export function aiSection(all, done) {
  const a = all.ai;
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const field = (value, attrs = {}) => h('input', { type: 'text', value, autocomplete: 'off', ...attrs });
  const number = (key, min, max) => field(a[key], { type: 'number', min, max, required: true, 'data-ai': key });
  const enabled = h('input', { type: 'checkbox', checked: a.enabled, id: 'ai-on' });
  const kind = h('select', { 'data-ai': 'kind' }, h('option', { value: '' }, T('Bitte wählen')), [['openai', T('OpenAI-kompatible Chat-Schnittstelle')], ['anthropic', 'Anthropic Messages API']].map(([v, l]) => h('option', { value: v, selected: v === a.kind }, l)));
  const baseUrl = field(a.baseUrl, { type: 'url', maxlength: 1000, placeholder: 'https://ki.example.org/v1', 'data-ai': 'baseUrl' });
  const internal = h('input', { type: 'checkbox', checked: a.internal, 'data-ai': 'internal' });
  const model = field(a.model, { maxlength: 200, spellcheck: 'false', 'data-ai': 'model' });
  const key = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 1000, 'data-ai': 'aiKey', placeholder: a.lost ? T('Nicht mehr lesbar, bitte neu eingeben') : a.hasKey ? T('unverändert lassen') : '' });
  const clear = h('input', { type: 'checkbox', 'data-ai': 'clearKey' });
  const limits = { timeoutSeconds: number('timeoutSeconds', 10, 300), hourPerson: number('hourPerson', 1, 1000), hourTotal: number('hourTotal', 1, 100000), parallel: number('parallel', 1, 50), dayPerson: number('dayPerson', 1000, 100000000), dayTotal: number('dayTotal', 1000, 1000000000) };
  const out = h('span', { class: 'small', role: 'status', id: 'ai-test-result' });
  const form = h('form', { class: 'form admin-form', id: 'ai-form', 'data-stand': all.stands.ai, onsubmit: async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    try {
      await api(API, { method: 'PUT', body: { stands: { ai: all.stands.ai }, ai: { enabled: enabled.checked, kind: kind.value, baseUrl: baseUrl.value, internal: internal.checked, model: model.value.trim(), aiKey: key.value, clearKey: clear.checked,
        ...Object.fromEntries(Object.entries(limits).map(([k, el]) => [k, Number(el.value)])) } } });
      toast(T('Einstellungen gespeichert'));
      done();
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
    }
  } },
  h('p', { class: 'muted small' }, T('Personen mit Konto, die ein Board bearbeiten und kopieren dürfen, können ausgewählte Texte zusammenfassen, Notizen gruppieren, Texte übersetzen und Diagramme aus einer Beschreibung erzeugen lassen. Dafür schickt der Server diese Texte an den hier eingetragenen Dienst, immer erst nach Anzeige und Klick der Person. Vertraulichkeitsstufen und Besitzer können das je Board ausschließen.')),
  h('label', { class: 'check' }, enabled, T('KI-Funktionen einschalten')),
  h('div', { class: 'form-row' }, h('label', {}, T('Schnittstelle'), kind), h('label', {}, T('Modell'), model)),
  h('label', {}, T('Adresse'), baseUrl, h('span', { class: 'field-hint' }, T('Grundadresse der Schnittstelle. Weiterleitungen folgt der Server nicht.'))),
  h('label', { class: 'check' }, internal, T('Der Dienst steht im internen Netz (erlaubt private Adressen und http ohne Verschlüsselung)')),
  h('label', {}, T('API-Schlüssel'), key, h('span', { class: 'field-hint' }, T('Eigene Dienste kommen oft ohne Schlüssel aus. Ändert sich die Adresse, muss er neu eingetragen werden.'))),
  a.hasKey || a.lost ? h('label', { class: 'check' }, clear, T('Gespeicherten Schlüssel entfernen')) : null,
  h('fieldset', {}, h('legend', {}, T('Grenzen')),
    h('div', { class: 'form-row' }, h('label', {}, T('Anfragen je Person und Stunde'), limits.hourPerson), h('label', {}, T('Anfragen insgesamt je Stunde'), limits.hourTotal)),
    h('div', { class: 'form-row' }, h('label', {}, T('Zeichen je Person und Tag'), limits.dayPerson), h('label', {}, T('Zeichen insgesamt je Tag'), limits.dayTotal)),
    h('div', { class: 'form-row' }, h('label', {}, T('Gleichzeitige Anfragen'), limits.parallel), h('label', {}, T('Längste Wartezeit (Sekunden)'), limits.timeoutSeconds)),
    h('p', { class: 'muted small' }, T('Gezählt werden gesendete und empfangene Zeichen. Die Zähler liegen im Arbeitsspeicher und beginnen nach einem Neustart von vorn. Ein vorgeschalteter Webserver muss mindestens so lange auf Antworten warten, wie hier eingestellt ist.'))),
  h('p', { class: 'muted small' }, T('Vor dem Einschalten: Vertrag zur Auftragsverarbeitung mit dem Anbieter klären und die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).')),
  err,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')),
    h('button', { type: 'button', class: 'btn', id: 'ai-test', disabled: !a.kind || !a.baseUrl || !a.model, onclick: async () => {
      out.textContent = T('Wird geprüft …');
      const r = await api('/api/admin/ai/test', { method: 'POST' }).catch((e) => ({ error: e.message }));
      out.textContent = r.ok ? T('✓ Verbindung funktioniert') : `✗ ${r.error}${r.status ? ` (HTTP ${r.status})` : ''}`;
    } }, T('Gespeicherte Verbindung testen')), out));
  return [h('h2', { id: 'ai-section' }, T('KI-Funktionen')), form];
}
