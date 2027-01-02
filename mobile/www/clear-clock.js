// iPhone only. The sign-in page starts at the very top of the screen, under the clock. Here its logo
// and words start below the clock, with the photo still behind it. The other pages already leave
// room. On an iPhone older than iOS 16.4 this does nothing and the page stays as it was.
(() => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    '.login-page .login-art-top { padding-top: env(safe-area-inset-top) !important; }',
  );
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
})();
