(function () {
  if (typeof window === 'undefined' || window.__ritvenaPwaCapture) {
    return;
  }
  var state = {
    promptEvent: null,
    capturedAtMs: null,
    appInstalled: false,
    installedAtMs: null,
    listenerAttachedAtMs: Math.round(performance.now()),
    onPrompt: null,
    onInstalled: null,
  };
  window.__ritvenaPwaCapture = state;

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
