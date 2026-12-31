// iPhone only. An iPhone app cannot answer the request for Google's web script, as MainActivity.java
// does on Android. So the page's script tag is made to do nothing and reports that it has loaded;
// google-sign-in.js, which ran just before this, already put its functions in place.
(() => {
  const append = Node.prototype.appendChild;
  Node.prototype.appendChild = function (node) {
    if (
      node instanceof HTMLScriptElement &&
      node.src === 'https://accounts.google.com/gsi/client'
    ) {
      node.type = 'text/plain';
      setTimeout(() => node.dispatchEvent(new Event('load')));
    }
    return append.call(this, node);
  };
})();
