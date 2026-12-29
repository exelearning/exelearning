import { describe, expect, it } from 'bun:test';
import { generatedText, readGenerated } from './generated';

const read = (answer: string) => readGenerated(answer, ['one', 'two']);
const texts = (answer: string) => read(answer).items.map(item => item.text);
const one = (text: string) => `{"type": "one", "text": "${text}"}`;

describe('answers of an AI assistant', () => {
    it('finds the items whatever surrounds them', () => {
        const list = `[${one('A')}, {"type": "two", "text": "B {not} an object"}]`;
        for (const answer of [
            list,
            `Here {you} are:\n\`\`\`json\n${list}\n\`\`\`\nAnything else?`,
            `{"questions": ${list}}`,
            `{"type": "quiz", "questions": ${list}}`,
            `${one('A')}\n${one('B {not} an object')}`,
            `\`\`\`\n${one('A')}\n\`\`\`\nand\n\`\`\`\n${one('B {not} an object')}\n\`\`\``,
        ]) {
            expect([answer, texts(answer)]).toEqual([answer, ['A', 'B {not} an object']]);
            expect(read(answer).unread).toEqual([]);
        }
        for (const answer of ['', 'I cannot do that.', '{"text": "no type"}', '{']) {
            expect(read(answer)).toEqual({ items: [], unread: [] });
        }
    });

    it('accepts what is almost JSON', () => {
        expect(read('[{"type": "one", "options": ["a", "b",], },]').items).toEqual([
            { type: 'one', options: ['a', 'b'] },
        ]);
        expect(texts('{“type”: “one”, “text”: “A”}')).toEqual(['A']);
        expect(texts('{\u00a0"type": "one", "text": "“A”, B"}')).toEqual(['“A”, B']);
        expect(texts('{"type": "one", "text": "A\r\n\tB, ]"}')).toEqual(['A\n\tB, ]']);
    });

    it('keeps the formulas, with their backslashes doubled or not', () => {
        const written = String.raw`Is \(\frac{1}{2} \times \nu \neq \beta\) right?`;
        expect(texts(one(written))).toEqual([written]);
        expect(texts(one(written.replaceAll('\\', '\\\\')))).toEqual([written]);
        expect(texts(one(String.raw`\[\text{a}\]`))).toEqual([String.raw`\[\text{a}\]`]);
        // Outside a formula, what JSON means; but no command of LaTeX is spoiled.
        expect(texts(one(String.raw`A\nnew \"line\"\tand \u00e1`))).toEqual(['A\nnew "line"\tand á']);
        expect(texts(one(String.raw`$2 \times \frac12 \underline{x}$`))).toEqual([
            String.raw`$2 \times \frac12 \underline{x}$`,
        ]);
        // The formula ends with its text.
        expect(read(String.raw`{"type": "one", "a": "\(x", "text": "A\nB"}`).items[0].text).toBe('A\nB');
    });

    it('does not spoil what is right in a formula, nor the rows of a matrix', () => {
        const doubled = String.raw`Solve \\[\nx = 1 \\\\ \u00f1 \\text{a\u00f1o}\n\\] now`;
        expect(texts(one(doubled))).toEqual([JSON.parse(`"${doubled}"`)]);
        const plain = String.raw`\(\begin{pmatrix}1 \\ 2 \\x & \\frac{1}{2} \\[2pt] 3\end{pmatrix}\)`;
        expect(texts(one(plain))).toEqual([plain.replace(String.raw`\\frac`, String.raw`\frac`)]);
        expect(texts(one(String.raw`\(a \\\\ b\)`))).toEqual([String.raw`\(a \\ b\)`]);
        expect(texts(one(String.raw`\[\nx \neq \u00f1 \nu\r\n\]`))).toEqual(['\\[\nx \\neq ñ \\nu\n\\]']);
        const dollars = String.raw`$$a \neq \nu \to \rightarrow \nabla$$`;
        expect(texts(one(`${dollars}\\nnew`))).toEqual([`${dollars}\nnew`]);
        expect(texts(one(String.raw`\rightarrow \textbf{x}`))).toEqual([String.raw`\rightarrow \textbf{x}`]);
    });

    it('keeps apart what looks like an item but says no type', () => {
        const readAll = (answer: string) => readGenerated(answer, ['one'], ['text', 'options', 'hint']);
        const lost = '{"text": "Lost", "options": [{"text": "a", "correct": true}]}';
        for (const mistake of [
            lost,
            lost.replace('{', '{"Type": "one", '),
            lost.replaceAll('"', "'"),
            '{type: "one", text: "A"}',
            '{"text": "Cut", "options": [{"text": "a"',
        ]) {
            const answer = readAll(`[${one('A')}, ${mistake}`);
            expect(answer.items).toHaveLength(1);
            expect(answer.unread).toEqual([{ text: mistake, reason: 'broken' }]);
        }
        expect(readAll(`{"about": {"text": "Quiz"}, "list": [{}, ${one('A')}]}`).unread).toEqual([]);
    });

    it('does not fail with what is not an answer', () => {
        expect(read('{'.repeat(5000))).toEqual({ items: [], unread: [] });
    });

    it('only loses the items that are wrong, and says why', () => {
        const cut = '{"type": "two", "options": [{"text": "a", "correct": true}, {"text": "b"';
        expect(read(`{"questions": [${one('A')}, ${cut}`)).toEqual({
            items: [{ type: 'one', text: 'A' }],
            unread: [{ text: cut, reason: 'broken' }],
        });
        const wrong = '{"type": "one", "text": "What is "this"?"}';
        const odd = '{"type": "one", "text": "5" screen"}';
        for (const mistake of [wrong, odd]) {
            const answer = read(`[${one('A')}, ${mistake}, ${one('B')}]`);
            expect(answer.items.map(item => item.text)).toEqual(['A', 'B']);
            expect(answer.unread).toEqual([{ text: mistake, reason: 'broken' }]);
        }
        expect(read('[{"type": "essay", "text": "A"}]').unread).toEqual([
            { text: '{"type": "essay", "text": "A"}', reason: 'unknown', type: 'essay' },
        ]);
    });

    it('takes only texts as texts', () => {
        expect([' a ', 12, true, null, { format: 'html', value: '<b>a</b>' }].map(generatedText)).toEqual([
            'a',
            '12',
            '',
            '',
            '',
        ]);
    });
});
