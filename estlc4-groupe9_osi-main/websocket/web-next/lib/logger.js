// Wrapper de debug côté navigateur (TD6 PART III §5)
// Activé via NEXT_PUBLIC_DEBUG=true, ?DEBUG=true ou localStorage.DEBUG='true'

export function isDebugEnabled() {
    if (typeof window === 'undefined') {
        return process.env.NEXT_PUBLIC_DEBUG === 'true';
    }
    const stored = window.localStorage.getItem('DEBUG');
    if (stored !== null) return stored === 'true';
    return process.env.NEXT_PUBLIC_DEBUG === 'true';
}

export function setDebugEnabled(enabled) {
    if (typeof window !== 'undefined') {
        window.localStorage.setItem('DEBUG', enabled ? 'true' : 'false');
    }
}

export function debug(category, message, payload) {
    if (!isDebugEnabled()) return;
    const ts = new Date().toISOString();
    if (payload !== undefined) {
        console.debug(`[${ts}] [DEBUG:${category}] ${message}`, payload);
    } else {
        console.debug(`[${ts}] [DEBUG:${category}] ${message}`);
    }
}

const logger = { debug, isDebugEnabled, setDebugEnabled };
export default logger;
