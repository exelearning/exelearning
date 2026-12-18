/**
 * Icon translation guard
 *
 * The workarea icons are icon-font ligatures: the icon name is plain text in
 * the DOM (`<span class="auto-icon">undo</span>`). A page translator (Chrome's
 * built-in translation, Google Translate, Edge) rewrites that text; the
 * result is not a glyph of the icon font, so the icon disappears while its
 * text still takes up space and breaks the layout (#43, #2857).
 *
 * The guard marks every icon as non-translatable as soon as it exists: the
 * ones already in the document when it starts and every one rendered later.
 * It has to start before the page finishes loading, because translators begin
 * at that point and a mark added afterwards does not undo a translation.
 */

/** Elements whose text is an icon-font ligature. */
export const ICON_SELECTOR = '.exe-icon, .auto-icon, #nav_list .root-icon';

/**
 * Mark an icon as non-translatable. `translate="no"` is the HTML standard;
 * the `notranslate` class is what Google's translators have always honoured.
 * Only writes when needed, so the guard's own observer settles.
 *
 * @param {Element} icon
 */
function protectIcon(icon) {
    if (icon.getAttribute('translate') !== 'no') {
        icon.setAttribute('translate', 'no');
    }
    if (!icon.classList.contains('notranslate')) {
        icon.classList.add('notranslate');
    }
}

/**
 * Protect a node, if it is an icon, and every icon below it.
 *
 * @param {Node} node
 */
function protectIconsIn(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches(ICON_SELECTOR)) protectIcon(node);
    for (const icon of node.querySelectorAll(ICON_SELECTOR)) {
        protectIcon(icon);
    }
}

/**
 * Protect the icons under `root` now and keep protecting the ones rendered
 * later.
 *
 * @param {Element} [root] - Subtree to guard. Defaults to the whole document.
 * @returns {() => void} Stops the guard.
 */
export function startIconTranslationGuard(root = document.documentElement) {
    protectIconsIn(root);

    const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            if (mutation.type === 'attributes') {
                // An element already in the document may have just received
                // an icon class. Only the element itself can have changed, so
                // its subtree is not scanned again.
                if (mutation.target.matches(ICON_SELECTOR)) {
                    protectIcon(mutation.target);
                }
                continue;
            }
            for (const node of mutation.addedNodes) {
                protectIconsIn(node);
            }
        }
    });
    observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
    });

    return () => observer.disconnect();
}
