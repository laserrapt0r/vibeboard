// Tastaturfokus über einen Neuaufbau hinweg behalten.
// Bedienelemente tragen data-focus mit einem Schlüssel, der den Neuaufbau überdauert (z. B. `card:${id}`).

/** Baut `box` mit `draw` (ohne await) neu auf und gibt den Fokus an das Element mit demselben Schlüssel zurück. */
export function keepFocus(box, draw) {
  const at = document.activeElement;
  const key = at && box.contains(at) ? at.closest('[data-focus]')?.dataset.focus : null;
  const result = draw();
  // Nur zurückgeben, wenn der Fokus durch den Neuaufbau verloren ging, nie einem Dialog oder Feld wegnehmen
  if (key && (!document.activeElement || document.activeElement === document.body)) {
    [...box.querySelectorAll('[data-focus]')].find((el) => el.dataset.focus === key)?.focus({ preventScroll: true });
  }
  return result;
}
