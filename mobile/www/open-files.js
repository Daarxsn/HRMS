// An Android app ignores links that open a file or save one. This runs before each HRMS page
// (OpenFilePlugin.java adds it), fetches the file with the person's own session and hands it to the
// phone, which opens it in its own viewer. The website itself needs no change.
(() => {
  // The site's security rules do not allow fetching a blob: address, so the files that pages make
  // themselves (reports) are remembered here until the page lets go of them.
  const made = new Map();
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (file) => {
    const address = create(file);
    if (file instanceof Blob) made.set(address, file);
    return address;
  };
  URL.revokeObjectURL = (address) => {
    made.delete(address);
    revoke(address);
  };

  const asBase64 = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  function nameFrom(header) {
    const coded = /filename\*=UTF-8''([^;]+)/i.exec(header);
    if (coded) return decodeURIComponent(coded[1]);
    const plain = /filename="?([^";]+)"?/i.exec(header);
    return plain ? plain[1] : '';
  }

  async function read(link) {
    const kept = made.get(link.href);
    if (kept) return { file: kept, name: link.download };
    const answer = await fetch(link.href, { credentials: 'same-origin' });
    if (!answer.ok) {
      const { error } = await answer.json().catch(() => ({}));
      throw new Error(error || 'The file could not be opened. Please try again.');
    }
    const name = link.download || nameFrom(answer.headers.get('Content-Disposition') || '');
    return { file: await answer.blob(), name };
  }

  let busy = false;
  async function open(link) {
    if (busy) return;
    busy = true;
    try {
      const { file, name } = await read(link);
      await window.Capacitor.nativePromise('OpenFile', 'open', {
        name: name || 'document',
        type: (file.type || 'application/octet-stream').split(';')[0],
        data: await asBase64(file),
      });
    } catch (error) {
      window.alert(
        error instanceof TypeError
          ? 'The file could not be opened. Check your internet connection, then try again.'
          : error.message,
      );
    } finally {
      busy = false;
    }
  }

  document.addEventListener(
    'click',
    (event) => {
      const link = event.target instanceof Element && event.target.closest('a[href]');
      if (!link) return;
      const ownFile = link.origin === location.origin && link.pathname.startsWith('/api/');
      if (!made.has(link.href) && !ownFile) return;
      event.preventDefault();
      open(link);
    },
    true,
  );
})();
