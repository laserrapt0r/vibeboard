'use strict';
// Gemeinsames für die Browsertests. Aufruf über run.js, siehe dort.
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const pp = require('puppeteer-core');

const BASE = process.env.BASE || 'http://127.0.0.1:3310';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-browser-'));
const FIXTURES = path.join(__dirname, 'fixtures') + path.sep;

const start = (extraArgs = []) => pp.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: 'new',
  // Die Prüfungen erwarten die deutsche Oberfläche, unabhängig vom Rechner
  env: { ...process.env, LANG: 'de_DE.UTF-8', LANGUAGE: 'de' },
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,900', '--js-flags=--max-old-space-size=512', '--lang=de-DE', '--accept-lang=de-DE,de', ...extraArgs],
  defaultViewport: { width: 1280, height: 900 },
});
const launch = async (extraArgs) => {
  const browser = await start(extraArgs);
  // Angefangenes fragt beim Verlassen nach. Beantwortet der Test das nicht selbst, geht es nach kurzer Zeit weiter, sonst hinge er
  browser.on('targetcreated', async (t) => {
    const page = t.type() === 'page' && (await t.page().catch(() => null));
    if (page) page.on('dialog', (d) => d.type() === 'beforeunload' && setTimeout(() => d.accept().catch(() => {}), 1500));
  });
  return browser;
};

const login = async (page, email, pw) => {
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[autocomplete=username]', email);
  await page.type('input[type=password]', pw);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.keyboard.press('Enter')]);
};

// Server steuern: Über VB_SERVER_CMD lässt sich das ersetzen, etwa durch „docker {action} vb-app“
const server = (action) => {
  const cmd = process.env.VB_SERVER_CMD || `node ${path.join(__dirname, 'serverctl.js')} {action}`;
  execSync(cmd.replace('{action}', action), { stdio: 'ignore' });
};

// Klickt im offenen Menü nacheinander die Einträge, deren Text passt (Untermenüs öffnen sich dabei)
const pickMenu = async (page, ...labels) => {
  for (const label of labels) {
    await page.waitForSelector('.popover [role^=menuitem]');
    await page.evaluate((l) => {
      const it = [...document.querySelectorAll('.popover [role^=menuitem]')].find((b) => b.querySelector('.mi-label')?.textContent.includes(l));
      if (!it) throw new Error('Kein Menüeintrag: ' + l);
      it.click();
    }, label);
    await new Promise((r) => setTimeout(r, 120));
  }
};
const boardMenu = async (page, ...labels) => {
  await page.evaluate(() => document.getElementById('btn-board-menu').click());
  await pickMenu(page, ...labels);
};
const ctxMore = async (page, ...labels) => {
  await page.evaluate(() => document.querySelector('#ctxbar [data-more]').click());
  await pickMenu(page, ...labels);
};

// Nach einer Änderung der Rolle lädt ein offenes Board von selbst neu. Wer dann selbst navigiert, kommt dem in die Quere: hier warten, bis es mit
// der neuen Rolle wieder verbunden ist.
const roleArrived = async (page, role) => {
  const end = Date.now() + 30000;
  let last;
  do {
    last = await page.evaluate(async () => {
      const { app } = await import('/js/core.js');
      return [app.loaded, app.realRole, !!app.sync?.connected];
    }).catch((e) => e.message); // mitten im Neuladen
    if (Array.isArray(last) && last[0] === true && last[1] === role && last[2]) return;
    await new Promise((r) => setTimeout(r, 100));
  } while (Date.now() < end);
  throw new Error(`Rolle ${role} kommt nicht an: ${JSON.stringify(last)}`);
};

// Dateiauswahl, die act öffnet. waitForFileChooser schaltet das Abfangen ein, ohne dass der Klick darauf wartet: War er schneller, blieb die Auswahl unbemerkt.
async function fileChooser(p, act, opts) {
  await p._client().send('Page.setInterceptFileChooserDialog', { enabled: true });
  return (await Promise.all([p.waitForFileChooser(opts), act()]))[0];
}

module.exports = { fileChooser, BASE, TMP, FIXTURES, launch, login, server, pickMenu, boardMenu, ctxMore, roleArrived };
