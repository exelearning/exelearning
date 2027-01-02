/**
 * ManifestItems
 *
 * Shared `<organization>` item-tree builder for the SCORM 1.2, SCORM 2004 and
 * IMS CP manifests. Before this module the three generators carried three
 * byte-identical copies of `generateItems()` / `generateItemRecursive()`.
 *
 * ## Why every page hangs from a root cluster item
 *
 * eXeLearning 4 models the outline as a *forest*: `Home`, `Topic 1`, `Topic 2`…
 * are all root pages (`parentId === null`). Emitting them as sibling top-level
 * `<item>` elements is valid SCORM, but Moodle's stock `mod_scorm` cannot
 * navigate it (exelearning/exelearning#2222):
 *
 * 1. `player.php` builds the navigation JSON via `scorm_get_toc_object()`
 *    *without* the organization SCO, so `scorm_get_toc_get_parent_child()`
 *    has nothing to attach the 2nd..Nth top-level `<item>` to. It pushes each
 *    one into its own `$level` and returns several disconnected trees whose
 *    roots carry no `parentscoid`.
 * 2. `scorm_get_adlnav_json()` only links `prevsibling`/`nextsibling` between
 *    SCOs that are adjacent in depth-first order *and* share a parent, so a
 *    page that has sub-pages never gets a `nextsibling`.
 * 3. `scorm_update_siblings()` in `module.js` repairs (2) by grouping SCOs that
 *    share a `parentscoid` — which the roots from (1) do not have.
 *
 * The net effect is that `#nav_skipnext` and `#nav_skipprev` are disabled for
 * every top-level page. eXeLearning 2.9 never hit this because its outline had a
 * single root node, so every other page had a parent.
 *
 * Wrapping the whole outline in one non-launchable cluster `<item>` restores
 * sibling navigation in stock `mod_scorm` while keeping the authored hierarchy
 * intact (`Home` stays a sibling of `Topic 1`, not its parent).
 *
 * `#nav_up` is deliberately *not* addressed. A cluster is rendered as a `<span>`
 * without `data-scoid` (`locallib.php`, `TOCJSLINK` branch), and `scorm_fixnav()`
 * disables the up button whenever the target node has no `scoid`
 * (`module.js:260-263`). Top-level pages therefore keep the up button disabled,
 * exactly as before this module existed. See ADR-2222-01.
 */

import type { ExportPage } from '../interfaces';
import { encodeUrlPath } from '../utils/urlPath';

/**
 * Indentation depth of the root cluster item, in two-space units. All three
 * manifests nest the organization at the same depth.
 */
const ROOT_INDENT = 3;

/** Title used when the project has none. */
const DEFAULT_ROOT_TITLE = 'eXeLearning';

/**
 * Options for {@link generateManifestItems}.
 */
export interface ManifestItemsOptions {
    /** Pages in reading order, already filtered for visibility. */
    pages: ExportPage[];
    /** Bare project identifier, used to build a stable root item identifier. */
    projectId: string;
    /** Title of the root cluster item. Defaults to `eXeLearning` when empty. */
    rootTitle?: string;
    /**
     * Per-format hook rendering extra children for cluster items (items that
     * actually rendered child items, including the root). SCORM 2004 uses it to
     * inject `<imsss:sequencing>`; SCORM 1.2 and IMS CP leave it undefined.
     */
    renderClusterExtras?: (indentStr: string) => string;
}

/**
 * Build the identifier of the root cluster item.
 *
 * Derived from the project identifier so that re-exporting the same project
 * yields the same identifier and the LMS keeps tracking it (see #1785).
 *
 * @param projectId - Bare project identifier
 * @returns Root item identifier
 */
export function buildRootItemIdentifier(projectId: string): string {
    return `ITEM-ROOT-${projectId}`;
}

/**
 * Escape XML special characters.
 *
 * @param str - String to escape
 * @returns Escaped string
 */
export function escapeXml(str: string): string {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Write the path of a package file as an `href` of the manifest.
 *
 * An `href` is a URL: the characters that would end the path or that XML cannot hold are
 * percent-encoded. The others stay as they are, because platforms already find those files.
 *
 * @param path - Path in the package
 * @returns Escaped `href`
 */
export function escapeHref(path: string): string {
    return escapeXml(path.replace(/[%#?\p{Cc}\p{Cs}]/gu, char => encodeUrlPath(char)));
}

/**
 * Drop pages that repeat the id of an earlier page, preserving the incoming
 * order.
 *
 * The `<item>` tree already renders a repeated id only once, through the
 * depth-first `visited` guard in {@link renderItem}. The `<resources>` loops of
 * the three generators consume the same page list, and `identifier` is an
 * `xsd:ID` in `imscp_rootv1p1p2.xsd`, so it must be unique across the whole
 * document: emitting `<resource identifier="RES-a">` twice makes the package
 * schema-invalid.
 *
 * The two mechanisms differ — depth-first order there, list order here — so
 * when the orders disagree they can keep different page objects. That is safe
 * because both identifiers derive from `page.id` alone: `ITEM-x` always finds
 * its `RES-x`.
 *
 * @param pages - Flat page list
 * @returns Pages with the first occurrence of each id only
 */
export function dedupePagesById(pages: ExportPage[]): ExportPage[] {
    const seenIds = new Set<string>();
    return pages.filter(page => {
        if (seenIds.has(page.id)) return false;
        seenIds.add(page.id);
        return true;
    });
}

/**
 * Group pages by their parent id, preserving the incoming order.
 *
 * @param pages - Flat page list
 * @returns Map of parent id (null for roots) to ordered children
 */
function buildChildrenMap(pages: ExportPage[]): Map<string | null, ExportPage[]> {
    const childrenMap = new Map<string | null, ExportPage[]>();

    for (const page of pages) {
        const parentId = page.parentId || null;
        const siblings = childrenMap.get(parentId);
        if (siblings) {
            siblings.push(page);
        } else {
            childrenMap.set(parentId, [page]);
        }
    }

    return childrenMap;
}

/**
 * Render the children of an item, skipping the ones already rendered.
 *
 * @param children - Candidate child pages
 * @param childrenMap - Parent id to children index
 * @param indent - Indentation depth of the children, in two-space units
 * @param visited - Ids already rendered, guarding against cyclic hierarchies
 * @param renderClusterExtras - Optional per-format cluster hook
 * @returns Children XML, empty when every candidate was already rendered
 */
function renderChildren(
    children: ExportPage[],
    childrenMap: Map<string | null, ExportPage[]>,
    indent: number,
    visited: Set<string>,
    renderClusterExtras?: (indentStr: string) => string,
): string {
    let xml = '';
    for (const child of children) {
        xml += renderItem(child, childrenMap, indent, visited, renderClusterExtras);
    }
    return xml;
}

/**
 * Render a single page `<item>` and, recursively, its descendants.
 *
 * @param page - Page to render
 * @param childrenMap - Parent id to children index
 * @param indent - Indentation depth in two-space units
 * @param visited - Ids already rendered, guarding against cyclic hierarchies
 * @param renderClusterExtras - Optional per-format cluster hook
 * @returns Item XML
 */
function renderItem(
    page: ExportPage,
    childrenMap: Map<string | null, ExportPage[]>,
    indent: number,
    visited: Set<string>,
    renderClusterExtras?: (indentStr: string) => string,
): string {
    if (visited.has(page.id)) {
        // Cyclic parent/child reference, or a duplicated page id: render once.
        return '';
    }
    visited.add(page.id);

    const indentStr = '  '.repeat(indent);
    const childrenXml = renderChildren(
        childrenMap.get(page.id) || [],
        childrenMap,
        indent + 1,
        visited,
        renderClusterExtras,
    );

    let xml = `${indentStr}<item identifier="ITEM-${escapeXml(page.id)}" identifierref="RES-${escapeXml(page.id)}" isvisible="true">\n`;
    xml += `${indentStr}  <title>${escapeXml(page.title || 'Page')}</title>\n`;
    xml += childrenXml;

    // Only a cluster — an item that actually rendered children — gets the extras.
    if (childrenXml !== '' && renderClusterExtras) {
        xml += renderClusterExtras(`${indentStr}  `);
    }

    xml += `${indentStr}</item>\n`;
    return xml;
}

/**
 * Warn the author about pages that never made it into the organization.
 *
 * Their resources still ship in the package, so the omission is invisible in the
 * ZIP but leaves the pages unreachable from the LMS table of contents. Silence
 * here has bitten us before, so it is reported rather than swallowed.
 *
 * @param pages - Every page handed to the generator
 * @param rendered - Ids that produced an `<item>`
 */
function reportDroppedPages(pages: ExportPage[], rendered: Set<string>): void {
    const seenIds = new Set<string>();
    const unreachable: string[] = [];
    const duplicated: string[] = [];

    for (const page of pages) {
        const label = `"${page.title || 'untitled'}" (${page.id})`;
        if (seenIds.has(page.id)) {
            duplicated.push(label);
            continue;
        }
        seenIds.add(page.id);
        if (!rendered.has(page.id)) {
            unreachable.push(label);
        }
    }

    if (unreachable.length > 0) {
        console.warn(
            `[ManifestItems] ${unreachable.length} page(s) are missing from the manifest organization because ` +
                'their parent page is unknown or the hierarchy is cyclic. Their files still ship in the package, ' +
                `but the LMS will not list them: ${unreachable.join(', ')}`,
        );
    }

    if (duplicated.length > 0) {
        console.warn(
            `[ManifestItems] ${duplicated.length} page(s) reuse the id of an earlier page. Only the first ` +
                'occurrence gets an <item> and a <resource>, so the later ones are unreachable from the LMS ' +
                `table of contents: ${duplicated.join(', ')}`,
        );
    }
}

/**
 * Generate the `<item>` tree of an organization.
 *
 * Every page hangs from a single non-launchable root cluster item (no
 * `identifierref`) titled with the project title. Returns an empty string when
 * there are no pages, so an empty project does not get a dangling cluster.
 *
 * @param options - Generation options
 * @returns Items XML
 */
export function generateManifestItems(options: ManifestItemsOptions): string {
    const { pages, projectId, rootTitle, renderClusterExtras } = options;

    if (!pages || pages.length === 0) {
        return '';
    }

    const childrenMap = buildChildrenMap(pages);
    const rootPages = childrenMap.get(null) || [];
    const visited = new Set<string>();

    if (rootPages.length === 0) {
        // Every page claims a parent that is not in the list (all ancestors
        // filtered out); nothing can be rendered without inventing a hierarchy.
        reportDroppedPages(pages, visited);
        return '';
    }

    const indentStr = '  '.repeat(ROOT_INDENT);
    const childrenXml = renderChildren(rootPages, childrenMap, ROOT_INDENT + 1, visited, renderClusterExtras);

    let xml = `${indentStr}<item identifier="${escapeXml(buildRootItemIdentifier(projectId))}" isvisible="true">\n`;
    xml += `${indentStr}  <title>${escapeXml(rootTitle || DEFAULT_ROOT_TITLE)}</title>\n`;
    xml += childrenXml;

    if (childrenXml !== '' && renderClusterExtras) {
        xml += renderClusterExtras(`${indentStr}  `);
    }

    xml += `${indentStr}</item>\n`;

    reportDroppedPages(pages, visited);

    return xml;
}
