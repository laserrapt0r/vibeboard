// Seite für unbekannte Adressen. Der Text steht auf Deutsch im HTML und wird hier übersetzt.
import { T } from './i18n.js';

const card = document.getElementById('notfound');
const [title, text, link] = card.children;
title.textContent = T('Seite nicht gefunden');
text.textContent = T('Diese Adresse gibt es nicht.');
link.textContent = T('Zur Übersicht');
document.title = T('Seite nicht gefunden') + T(' – vibeboard');
