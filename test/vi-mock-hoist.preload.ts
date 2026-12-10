/**
 * Third preload of the frontend suite (see bunfig.frontend.toml): runs a spec's top-level
 * `vi.mock(...)` calls before the modules it imports, as Vitest does.
 *
 * Bun applies a module mock to bindings already imported, but it cannot reach what a module did
 * with the real export while it loaded: `class ModalIdeviceManager extends Modal` keeps the real
 * `Modal`. Vitest hoists `vi.mock` above the imports for that reason, and the specs rely on it.
 *
 * This plugin gives a spec with top-level `vi.mock` calls the same order. Its static imports
 * (other than the test API) become `await import(...)`, in their order, placed right after the
 * last of those calls and on the same line, so line numbers in stack traces do not move.
 */
import { plugin } from 'bun';

/** Imports that stay static: the test API the `vi.mock` calls themselves need. */
const KEEP_STATIC = new Set(['vitest', 'bun:test']);

/** Index just past the `)` closing the call that opens at `open`, skipping strings and comments. */
function endOfCall(source: string, open: number): number {
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        const char = source[i];
        if (char === '/' && source[i + 1] === '/') {
            i = source.indexOf('\n', i);
            if (i === -1) return source.length;
        } else if (char === '/' && source[i + 1] === '*') {
            i = source.indexOf('*/', i + 2) + 1;
        } else if (char === "'" || char === '"' || char === '`') {
            for (i++; i < source.length && source[i] !== char; i++) {
                if (source[i] === '\\') i++;
            }
        } else if (char === '(') {
            depth++;
        } else if (char === ')' && --depth === 0) {
            return i + 1;
        }
    }
    return source.length;
}

const IMPORT =
    /^import\s+(?:(?<defaultName>[\w$]+)\s*,?\s*)?(?:\{(?<named>[^}]*)\}|\*\s*as\s+(?<namespace>[\w$]+))?\s*from\s*(?<from>'[^']+'|"[^"]+")\s*;?|^import\s*(?<bare>'[^']+'|"[^"]+")\s*;?/gm;

function dynamicImport(match: RegExpExecArray): string | undefined {
    const { defaultName, named, namespace, from, bare } = match.groups ?? {};
    const specifier = from ?? bare;
    if (!specifier || KEEP_STATIC.has(specifier.slice(1, -1))) return undefined;
    if (bare) return `await import(${bare});`;
    if (namespace) {
        return `const ${namespace} = await import(${specifier});${defaultName ? ` const ${defaultName} = ${namespace}.default;` : ''}`;
    }
    const bindings = (named ?? '')
        .split(',')
        .map(binding => binding.trim())
        .filter(Boolean)
        .map(binding => binding.replace(/^([\w$]+)\s+as\s+([\w$]+)$/, '$1: $2'));
    if (defaultName) bindings.unshift(`default: ${defaultName}`);
    return `const { ${bindings.join(', ')} } = await import(${specifier});`;
}

/** The spec with its imports moved after its top-level `vi.mock` calls, or `undefined` if it has none. */
export function hoistViMock(source: string): string | undefined {
    let lastMockEnd = -1;
    for (const match of source.matchAll(/^vi\.mock\(/gm)) {
        const end = endOfCall(source, (match.index ?? 0) + 'vi.mock'.length);
        lastMockEnd = source[end] === ';' ? end + 1 : end;
    }
    if (lastMockEnd === -1) return undefined;

    // Static imports run before any statement wherever they stand, so all of them move.
    const moved: string[] = [];
    const blanked: Array<{ start: number; end: number }> = [];
    for (const match of source.matchAll(IMPORT)) {
        const replacement = dynamicImport(match);
        if (!replacement) continue;
        moved.push(replacement);
        blanked.push({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
    }
    if (moved.length === 0) return undefined;

    // Blank each declaration but keep its newlines, so line numbers do not move.
    let output = '';
    let copied = 0;
    const copyUpTo = (index: number) => {
        output += source.slice(copied, index);
        copied = index;
    };
    const insertion = { start: lastMockEnd, end: lastMockEnd };
    for (const range of [...blanked, insertion].sort((a, b) => a.start - b.start || a.end - b.end)) {
        copyUpTo(range.start);
        if (range === insertion) {
            output += ` ${moved.join(' ')}`;
        } else {
            output += source.slice(range.start, range.end).replace(/[^\n]/g, '');
            copied = range.end;
        }
    }
    copyUpTo(source.length);
    return output;
}

plugin({
    name: 'vi-mock-hoist',
    setup(build) {
        build.onLoad({ filter: /\.test\.js$/ }, async ({ path }) => {
            const source = await Bun.file(path).text();
            // A spec returned through a plugin loses Bun's CommonJS detection: one that only uses
            // `require` then registers no test. `export {}` makes it a module like the others.
            return { contents: hoistViMock(source) ?? `${source}\nexport {};\n`, loader: 'js' };
        });
    },
});
