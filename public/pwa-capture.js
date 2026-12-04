(function () {
  if (typeof window === 'undefined' || window.__ritvenaPwaCapture) {
    return;
  }

  function snapshotLinks() {
    try {
      return Array.from(document.querySelectorAll('link')).map(function (l) {
        return {
          rel: l.rel,
          attrHref: l.getAttribute('href'),
          href: l.href,
        };
      });
    } catch (e) {
      return [];
    }
  }

  function findManifestLink() {
    try {
      var el = document.querySelector('link[rel~="manifest"]');
      if (!el) return null;
      return {
        rel: el.rel,
        attrHref: el.getAttribute('href'),
        href: el.href,
      };
    } catch (e) {
      return null;
    }
  }

  var state = {
    promptEvent: null,
    capturedAtMs: null,
    appInstalled: false,
    installedAtMs: null,
    listenerAttachedAtMs: Math.round(performance.now()),
    baseURIAtHead: document.baseURI,
    linksBeforeAngular: snapshotLinks(),
    manifestBeforeAngular: findManifestLink(),
    headMutations: [],
    onPrompt: null,
    onInstalled: null,
  };
  window.__ritvenaPwaCapture = state;

  try {
    if (typeof MutationObserver !== 'undefined' && document.head) {
      var obs = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          if (state.headMutations.length >= 20) break;
          if (m.type === 'childList' && m.removedNodes.length > 0) {
            var removed = [];
            for (var j = 0; j < m.removedNodes.length; j++) {
              var n = m.removedNodes[j];
              if (n.nodeName === 'LINK') {
                removed.push({
                  rel: n.rel || '',
                  href: n.getAttribute ? n.getAttribute('href') : null,
                });
              }
            }
            if (removed.length > 0) {
              state.headMutations.push({
                atMs: Math.round(performance.now()),
                type: 'link-removed',
                removed: removed,
              });
            }
          } else if (
            m.type === 'attributes' &&
            m.target &&
            m.target.nodeName === 'LINK' &&
            (m.attributeName === 'rel' || m.attributeName === 'href')
          ) {
            state.headMutations.push({
              atMs: Math.round(performance.now()),
              type: 'link-attr-changed',
              attr: m.attributeName,
              rel: m.target.rel || '',
              href: m.target.getAttribute ? m.target.getAttribute('href') : null,
            });
          }
        }
      });
      obs.observe(document.head, { childList: true, subtree: true, attributes: true });
    }
  } catch (e) {
    // Non-blocking observer
  }

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    state.promptEvent = event;
    state.capturedAtMs = Math.round(performance.now());
    if (typeof state.onPrompt === 'function') {
      state.onPrompt(event);
    }
  });

  window.addEventListener('appinstalled', function () {
    state.promptEvent = null;
    state.appInstalled = true;
    state.installedAtMs = Math.round(performance.now());
    if (typeof state.onInstalled === 'function') {
      state.onInstalled();
    }
  });
})();
