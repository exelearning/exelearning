/**
 * Signal that aborts when an activity leaves the page. The application redraws and removes activities without telling
 * them, so the document is watched until then. One that is moved, removed and put back at once, stays alive.
 */
export function signalWhileInPage(root: Element): AbortSignal {
    const controller = new AbortController();
    const observer = new MutationObserver(() => {
        if (root.isConnected) return;
        observer.disconnect();
        controller.abort();
    });
    observer.observe(document, { childList: true, subtree: true });
    return controller.signal;
}
