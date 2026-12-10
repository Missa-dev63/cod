// Wrapper de debug côté navigateur (TD6 PART III §5)
// Activation via ?DEBUG=true dans l'URL, localStorage.setItem('DEBUG', 'true'), ou le bouton Debug de l'UI.
(function (global) {
    const params = new URLSearchParams(global.location ? global.location.search : '');
    if (params.get('DEBUG') === 'true') {
        localStorage.setItem('DEBUG', 'true');
    } else if (params.get('DEBUG') === 'false') {
        localStorage.setItem('DEBUG', 'false');
    }

    function isDebugEnabled() {
        return localStorage.getItem('DEBUG') === 'true';
    }

    function setDebugEnabled(enabled) {
        localStorage.setItem('DEBUG', enabled ? 'true' : 'false');
    }

    function debug(category, message, payload) {
        if (!isDebugEnabled()) return;
        const ts = new Date().toISOString();
        if (payload !== undefined) {
            console.debug(`[${ts}] [DEBUG:${category}] ${message}`, payload);
        } else {
            console.debug(`[${ts}] [DEBUG:${category}] ${message}`);
        }
    }

    global.ChatLogger = {
        debug,
        isDebugEnabled,
        setDebugEnabled
    };
})(window);
