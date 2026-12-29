// Google does not allow its web sign-in inside an app. MainActivity.java answers the request for
// Google's script with this file instead: the same functions the sign-in page already calls, but the
// button opens the phone's own account picker. The result is the same kind of Google proof (an ID
// token for the same client id), so the website and the server need no change.
(() => {
  let options = {};
  let waiting = false;

  const mark =
    '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">' +
    '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
    '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
    '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z"/>' +
    '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

  async function signIn(button) {
    if (waiting) return;
    waiting = true;
    button.disabled = true;
    try {
      const result = await window.Capacitor.nativePromise('GoogleSignIn', 'signIn', {
        clientId: options.client_id,
      });
      // Closing the account picker is not a fault: the button is simply ready again.
      if (!result.cancelled) options.callback({ credential: result.credential });
    } catch (error) {
      console.error('Google sign-in failed:', error && error.message);
      // No credential: the page then shows its own message.
      options.callback({});
    } finally {
      waiting = false;
      button.disabled = false;
    }
  }

  window.google = window.google || {};
  window.google.accounts = {
    id: {
      initialize: (given) => {
        options = given;
      },
      renderButton: (place, look) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.innerHTML = mark + '<span style="flex:1">Continue with Google</span>';
        button.style.cssText =
          'display:flex;align-items:center;gap:8px;height:44px;padding:0 12px;border:1px solid #dadce0;' +
          'border-radius:4px;background:#fff;color:#1f1f1f;font:500 15px system-ui,sans-serif;' +
          `width:${Number(look.width) || 280}px`;
        button.addEventListener('click', () => signIn(button));
        place.replaceChildren(button);
      },
      prompt: () => {},
      cancel: () => {},
      disableAutoSelect: () => {},
    },
  };
})();
