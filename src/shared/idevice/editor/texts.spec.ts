import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { buttonNamed, installDom, query, type } from '../testing/dom';
import { EditionForm } from './form';
import { customTextsGroup, defaultTexts, type TextDefinition } from './texts';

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

describe('custom texts', () => {
    let restore: () => void;
    let form: EditionForm<{ texts: Record<Key, string> }>;

    beforeEach(() => {
        restore = installDom();
        const data = { texts: { check: '', score: '', msgYouScore: '' } };
        form = new EditionForm(document.body.appendChild(document.createElement('div')), data, [
            {
                id: 'settings',
                title: 'Settings',
                render: current => [customTextsGroup(current, data.texts, activity, grading)],
            },
        ]);
    });
    afterEach(() => {
        form.destroy();
        restore();
    });

    it('stores the default texts of every definition', () => {
        expect(defaultTexts([...activity, ...grading.definitions])).toEqual({
            check: 'Check',
            score: 'Score: %1 / %2',
            msgYouScore: 'Your score',
        });
    });

    it('shows one field for each text, the default in grey, folded, with the grading ones apart', () => {
        const toggles = [...document.querySelectorAll('.exe-kit-group-toggle')];
        expect(toggles.map(toggle => [toggle.textContent, toggle.getAttribute('aria-expanded')])).toEqual([
            ['Custom texts', 'false'],
            ['Grading', 'false'],
        ]);
        buttonNamed('Custom texts').click();
        buttonNamed('Grading').click();
        const check = query<HTMLInputElement>('#exe-kit-texts-check');
        expect(check.placeholder).toBe('Check');
        expect(query('#exe-kit-texts-score-help').textContent).toBe('%1 is replaced by the right answers.');
        expect(query<HTMLInputElement>('[data-kit-group="texts-grading"] input').placeholder).toBe('Your score');
        type(check, 'Go');
        expect(form.data.texts.check).toBe('Go');
    });
});
