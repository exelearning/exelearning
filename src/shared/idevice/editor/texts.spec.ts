import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query, type } from '../testing/dom';
import { EditionForm } from './form';
import { defaultTexts, type TextDefinition, textsSection } from './texts';

type Key = 'check' | 'score' | 'msgYouScore';
const activity: TextDefinition<Key>[] = [
    { key: 'check', label: 'Button to check the answer', default: 'Check' },
    { key: 'score', label: 'Result', default: 'Score: %1 / %2', help: '%1 is replaced by the right answers.' },
];
const grading = {
    id: 'grading',
    title: 'Grading',
    definitions: [{ key: 'msgYouScore', label: 'Your score', default: 'Your score' }] as TextDefinition<Key>[],
};
type Data = { texts: Record<Key, string>; defaultTexts: Record<Key, string> };

describe('texts tab', () => {
    let restore: () => void;
    let form: EditionForm<Data>;
    const host = () => document.body.appendChild(document.createElement('div'));
    const empty = () => ({ check: '', score: '', msgYouScore: '' });

    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => {
        form.destroy();
        restore();
    });

    it('stores the default texts of every definition', () => {
        form = new EditionForm<Data>(host(), { texts: empty(), defaultTexts: empty() }, [textsSection(() => activity)]);
        const texts: Record<string, string> = defaultTexts([...activity, ...grading.definitions]);
        expect(texts).toEqual({
            check: 'Check',
            score: 'Score: %1 / %2',
            msgYouScore: 'Your score',
            unsupported:
                'This activity was created with a later version of eXeLearning. Please update eXeLearning to view or edit it.',
        });
    });

    it('shows a grid with one field for each text, the default in grey, and the grading ones folded', () => {
        const data = { texts: empty(), defaultTexts: empty() };
        form = new EditionForm<Data>(host(), data, [
            textsSection(
                () => activity,
                () => [grading],
            ),
        ]);
        const grids = document.querySelectorAll('.exe-kit-text-grid');
        expect(grids).toHaveLength(2);
        expect(grids[0].querySelectorAll('input')).toHaveLength(2);
        const toggle = query('[data-kit-group="texts-grading"] .exe-kit-group-toggle');
        expect([toggle.textContent, toggle.getAttribute('aria-expanded')]).toEqual(['Grading', 'false']);
        expect(query<HTMLInputElement>('input', grids[1] as HTMLElement).placeholder).toBe('Your score');
        expect(query('#exe-kit-texts-score-help').textContent).toBe('%1 is replaced by the right answers.');
        const check = query<HTMLInputElement>('#exe-kit-texts-check');
        expect(check.placeholder).toBe('Check');
        type(check, 'Go');
        expect(data.texts.check).toBe('Go');
    });

    it('opens the folded texts that the author has changed', () => {
        const texts = { ...empty(), msgYouScore: 'Mark' };
        form = new EditionForm<Data>(host(), { texts, defaultTexts: empty() }, [
            textsSection(
                () => activity,
                () => [grading],
            ),
        ]);
        expect(query('[data-kit-group="texts-grading"] .exe-kit-group-toggle').getAttribute('aria-expanded')).toBe(
            'true',
        );
    });

    it('puts its tab last, whatever the order of the sections', () => {
        const other = { id: 'questions', title: 'Questions', render: () => [] };
        form = new EditionForm<Data>(host(), { texts: empty(), defaultTexts: empty() }, [
            textsSection(() => activity),
            other,
        ]);
        expect([...document.querySelectorAll('[role="tab"]')].map(tab => tab.textContent)).toEqual([
            'Questions',
            'Texts',
        ]);
        expect(query('[role="tab"][aria-selected="true"]').textContent).toBe('Questions');
    });

    it('is a secondary section with a short title', () => {
        const section = textsSection<Data, Key>(() => activity);
        expect(section).toMatchObject({ id: 'texts', title: 'Texts', secondary: true });
    });
});
