// Offline-Seite: Sie steht unter der ursprünglichen Adresse. Ist der Server zurück, geht es dort weiter.
const retry = document.getElementById('retry');
const direct = location.pathname === '/offline.html';
// Neu laden statt dieselbe Adresse zu öffnen: Mit einem Teil hinter # wäre das nur ein Sprung innerhalb dieser Seite
const again = () => (direct ? location.replace('/') : location.reload());
retry.href = direct ? '/' : location.href;
retry.addEventListener('click', (e) => {
  e.preventDefault();
  again();
});
setInterval(() => {
  fetch('/healthz', { cache: 'no-store' }).then((r) => r.ok && again()).catch(() => {});
}, 5000);
