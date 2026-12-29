import { AI_ICON } from '../ai';

/**
 * Icons of the workarea (Feather style, in public/style/workarea/images/icons), drawn inline so that they take the
 * colour of the text and need no path to the application.
 */
const ICONS = {
    arrowUp: ['0 0 24 24', ['M12 19V5', 'm5 12 7-7 7 7']],
    arrowDown: ['0 0 24 24', ['M12 5v14', 'm19 12-7 7-7-7']],
    duplicate: [
        '0 0 24 25',
        [
            'm20 9.56873h-9c-1.10457 0-2 .89547-2 1.99997v9c0 1.1046.89543 2 2 2h9c1.1046 0 2-.8954 2-2v-9c0-1.1045-.8954-1.99997-2-1.99997z',
            'm5 15.5687h-1c-.53043 0-1.03914-.2107-1.41421-.5858-.37508-.375-.58579-.8837-.58579-1.4142v-8.99997c0-.53044.21071-1.03915.58579-1.41422.37507-.37507.88378-.58578 1.41421-.58578h9c.5304 0 1.0391.21071 1.4142.58578s.5858.88378.5858 1.41422v1',
        ],
    ],
    delete: [
        '0 0 21 21',
        [
            'm3.24268 5.04218h1.66666 13.33336',
            'm7.40942 5.0422v-1.66667c0-.44203.1756-.86595.48816-1.17851s.73648-.48816 1.17851-.48816h3.33331c.4421 0 .866.1756 1.1785.48816.3126.31256.4882.73648.4882 1.17851v1.66667m2.5 0v11.6667c0 .442-.1756.8659-.4882 1.1785-.3125.3125-.7364.4881-1.1785.4881h-8.33331c-.44203 0-.86595-.1756-1.17851-.4881-.31256-.3126-.48816-.7365-.48816-1.1785v-11.6667z',
            'm12.4094 9.20886v5.00004',
            'm9.07593 9.20886v5.00004',
        ],
    ],
    add: ['0 0 17 17', ['M8.50012 2.97064V14.2844M2.84326 8.6275H14.157']],
    chevron: ['0 0 21 21', ['m5.98535 8.12756 5.00005 5.00004 5-5.00004']],
    drag: [
        '0 0 24 24',
        [
            'm8 13c.55228 0 1-.4477 1-1s-.44772-1-1-1-1 .4477-1 1 .44772 1 1 1z',
            'm8 4c.55228 0 1-.44772 1-1s-.44772-1-1-1-1 .44772-1 1 .44772 1 1 1z',
            'm8 22c.55228 0 1-.4477 1-1s-.44772-1-1-1-1 .4477-1 1 .44772 1 1 1z',
            'm16 13c.5523 0 1-.4477 1-1s-.4477-1-1-1-1 .4477-1 1 .4477 1 1 1z',
            'm16 4c.5523 0 1-.44772 1-1s-.4477-1-1-1-1 .44772-1 1 .4477 1 1 1z',
            'm16 22c.5523 0 1-.4477 1-1s-.4477-1-1-1-1 .4477-1 1 .4477 1 1 1z',
        ],
    ],
    alert: ['0 0 24 24', ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M12 8v4', 'M12 16h.01']],
    check: ['0 0 24 24', ['M20 6 9 17l-5-5']],
    ai: ['0 0 24 24', AI_ICON],
} satisfies Record<string, [string, string[]]>;

export type IconName = keyof typeof ICONS;

const SVG = 'http://www.w3.org/2000/svg';

/** Decorative icon: what it means is always said in text too. */
export function icon(name: IconName): SVGSVGElement {
    const [viewBox, paths] = ICONS[name];
    const svg = document.createElementNS(SVG, 'svg');
    for (const [attribute, value] of Object.entries({
        class: `exe-kit-icon is-${name}`,
        viewBox,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        focusable: 'false',
    })) {
        svg.setAttribute(attribute, value);
    }
    for (const d of paths) {
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', d);
        svg.append(path);
    }
    return svg;
}
