// iPhone only. The HRMS leaves room for the clock and the bar at the bottom with
// env(safe-area-inset-...), which an iPhone fills in only if the page's last viewport line says
// viewport-fit=cover. Next.js adds a line of its own after ours without it, so every gap was 0.
// This keeps a right one last. The sign-in page asks for no room at the top: here its logo and words
// start below the clock, with the photo still behind it.
(() => {
  const line = document.createElement('meta');
  line.name = 'viewport';
  line.content = 'width=device-width, initial-scale=1, viewport-fit=cover';

  const style = document.createElement('style');
  style.textContent =
    '.login-page .login-art-top { padding-top: env(safe-area-inset-top) !important; }';

  function keepLast() {
    if (!document.head) return;
    if (!style.isConnected) document.head.append(style);
    const lines = document.head.querySelectorAll('meta[name="viewport"]');
    if (lines[lines.length - 1] !== line) document.head.append(line);
  }
  const watch = new MutationObserver(keepLast);
  watch.observe(document, { childList: true, subtree: true });
  // Once the page has arrived only its head needs watching.
  document.addEventListener('DOMContentLoaded', () => {
    watch.disconnect();
    keepLast();
    watch.observe(document.head, { childList: true });
  });
})();
