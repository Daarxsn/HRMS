// Runs before each HRMS page, in both apps. It keeps the clock and battery at the top readable, and
// on an iPhone, which has no vibration for websites, it lets check-in be felt.
(() => {
  const app = window.Capacitor;
  if (!app || !app.nativePromise) return;
  const ask = (plugin, method, options) =>
    app.nativePromise(plugin, method, options).catch(() => {});

  // Older phones keep the page below the clock. There the phone's own colours are right (DEFAULT).
  let under = false;
  let last = 'DEFAULT';
  function bars() {
    // DARK means light text on a dark page. The sign-in page has a dark photo at the top in both themes.
    // It also shows at the home address to anyone signed out, so an iPhone looks for the photo.
    const dark =
      location.pathname === '/login' ||
      (app.getPlatform() === 'ios' && document.querySelector('.login-art-top')) ||
      document.documentElement.dataset.theme === 'dark';
    const style = !under ? 'DEFAULT' : dark ? 'DARK' : 'LIGHT';
    if (style === last) return;
    last = style;
    ask('SystemBars', 'setStyle', { style });
  }
  window.addEventListener('load', () => {
    const strip = document.createElement('div');
    strip.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:env(safe-area-inset-top);visibility:hidden;pointer-events:none';
    document.body.append(strip);
    new ResizeObserver(() => {
      under = strip.offsetHeight > 0;
      bars();
    }).observe(strip);
    // The address changes without a new page, so any change on the page is a moment to look again.
    new MutationObserver(bars).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
      childList: true,
      subtree: true,
    });
  });

  if (!navigator.vibrate) {
    Object.defineProperty(navigator, 'vibrate', {
      value: () => {
        ask('Tap', 'tap', {});
        return true;
      },
    });
  }
})();
