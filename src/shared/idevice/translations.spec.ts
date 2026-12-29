/**
 * Rules for the strings of iDevices, checked on every source of the kit and of the iDevices. A safety net, not a
 * proof: joining two variables that hold translations is not detected.
 * - `_()` and `c_()` take one literal string, so that `make translations` finds it.
 * - A translated string is never joined to others: write the whole sentence with placeholders and use `format()`,
 *   because each language puts the words in its own order.
 */
import { describe, expect, it } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

const root = resolve(import.meta.dir, '../../..');
const CALL = /(?<![\w$.])c?_\(/g;
// A trailing comma is what the formatter writes when the call takes several lines.
const LITERAL = /^\s*(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")\s*,?\s*\)/;
const JOINED = /\$\{\s*c?_\(|(?<![\w$.])c?_\((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\)\s*\+|\+\s*c?_\(/;

/** Problems of one source, as `line: text`. */
function translationProblems(source: string): string[] {
    const problems: string[] = [];
    const lineOf = (index: number) => source.slice(0, index).split('\n').length;
    for (const match of source.matchAll(CALL)) {
        const rest = source.slice(match.index + match[0].length);
        // `_()` alone is a mention in a comment, not a call.
        if (!rest.startsWith(')') && !LITERAL.test(rest)) {
            problems.push(`${lineOf(match.index)}: not one literal string`);
        }
    }
    source.split('\n').forEach((line, index) => {
        if (JOINED.test(line)) problems.push(`${index + 1}: translated string joined to others`);
    });
    return problems;
}

const sources = () =>
    ['src/shared/idevice/**/*.ts', 'src/idevices/**/*.ts'].flatMap(pattern =>
        [...new Glob(pattern).scanSync({ cwd: root })].filter(
            path => !path.endsWith('.spec.ts') && !path.endsWith('.d.ts'),
        ),
    );

describe('translated strings of iDevices', () => {
    it('finds what extraction or translation would get wrong', () => {
        expect(translationProblems("label: _('Save'), other: c_( \"It's\" )")).toEqual([]);
        expect(translationProblems("help: _(\n    'A long help.',\n)")).toEqual([]);
        expect(translationProblems('// Write `_()` for the interface')).toEqual([]);
        expect(translationProblems('_(name)')).toEqual(['1: not one literal string']);
        expect(translationProblems('_(`Question ${n}`)')).toEqual(['1: not one literal string']);
        expect(translationProblems("\n_('Question') + n")).toEqual(['2: translated string joined to others']);
        expect(translationProblems("`${c_('Score')}: ${n}`")).toEqual(['1: translated string joined to others']);
        expect(translationProblems("label + _('Score')")).toEqual(['1: translated string joined to others']);
    });

    it('are literal and never joined in the kit and the iDevices', () => {
        const found = sources().flatMap(path =>
            translationProblems(readFileSync(join(root, path), 'utf8')).map(problem => `${path}:${problem}`),
        );
        expect(sources().length).toBeGreaterThan(10);
        expect(found).toEqual([]);
    });
});
