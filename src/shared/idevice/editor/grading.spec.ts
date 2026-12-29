import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createGrading, GRADING_TEXT_KEYS, type GradingData } from '../grading';
import { buttonNamed, installDom, query, type } from '../testing/dom';
import { EditionForm } from './form';
import { completeGrading, gradingSection, gradingTextDefinitions, projectPassScore, validateGrading } from './grading';

const choose = (id: string) => {
    const radio = query<HTMLInputElement>(`#${id}`);
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
};

const leave = (control: HTMLElement) => control.dispatchEvent(new Event('blur'));

describe('grading section', () => {
    let restore: () => void;
    let data: GradingData;
    let form: EditionForm<GradingData>;
    const workarea = () => window as unknown as Record<string, unknown>;

    beforeEach(() => {
        restore = installDom();
        workarea().$exeDevicesEdition = { iDevice: { gamification: { passScore: { getGlobalValue: () => 6 } } } };
        workarea().eXeLearning = { app: { project: { odeId: 'project-20261222' } } };
        data = createGrading();
        form = new EditionForm(document.body.appendChild(document.createElement('div')), data, [gradingSection()]);
    });
    afterEach(() => {
        form.destroy();
        restore();
    });

    it('shows SCORM, progress report and minimum score, open', () => {
        const toggles = [...document.querySelectorAll('.exe-kit-group-toggle')];
        expect(toggles.map(toggle => [toggle.textContent, toggle.getAttribute('aria-expanded')])).toEqual([
            ['SCORM', 'true'],
            ['Progress report', 'true'],
            ['Minimum score to pass the activity', 'true'],
        ]);
        expect(query('#exe-kit-isScorm-0').matches(':checked')).toBe(true);
        expect(document.querySelector('#exe-kit-weighted')).toBeNull();
        expect(query('#exe-kit-passScoreMode-0').closest('label')?.textContent).toBe('Global value (6)');
    });

    it('asks for the weight once the score is saved, and the button text with a button', () => {
        choose('exe-kit-isScorm-1');
        expect(data.isScorm).toBe(1);
        expect(document.querySelector('#exe-kit-textButtonScorm')).toBeNull();
        const weight = query<HTMLInputElement>('#exe-kit-weighted');
        type(weight, '250');
        leave(weight);
        expect(data.weighted).toBe(100);
        expect(weight.value).toBe('100');

        choose('exe-kit-isScorm-2');
        expect(query<HTMLInputElement>('#exe-kit-textButtonScorm').placeholder).toBe('Save score');
    });

    it('starts the report identifier with the one of the project and needs five characters', () => {
        query<HTMLInputElement>('#exe-kit-evaluation').click();
        const id = query<HTMLInputElement>('#exe-kit-evaluationID');
        expect(id.value).toBe('project-20261222');
        type(id, 'abc');
        expect(form.validate()).toBe(false);
        // Drawn again by the validation.
        expect(query('#exe-kit-evaluationID').getAttribute('aria-invalid')).toBe('true');
        expect(query('[data-kit-group="report"] .exe-kit-group-toggle').classList.contains('has-errors')).toBe(true);
    });

    it('opens a folded group to take the author to an error inside it', () => {
        query<HTMLInputElement>('#exe-kit-evaluation').click();
        type(query<HTMLInputElement>('#exe-kit-evaluationID'), '');
        buttonNamed('Progress report').click();
        expect(query('[data-kit-group="report"] .exe-kit-group-body').hidden).toBe(true);
        expect(form.validate()).toBe(false);
        expect(query('[data-kit-group="report"] .exe-kit-group-body').hidden).toBe(false);
        expect(document.activeElement?.id).toBe('exe-kit-evaluationID');
    });

    it('keeps a group folded while the section is drawn again', () => {
        buttonNamed('SCORM').click();
        form.render();
        expect(query('[data-kit-group="scorm"] .exe-kit-group-toggle').getAttribute('aria-expanded')).toBe('false');
    });

    it('takes a mark of its own, corrected when the author leaves the field', () => {
        choose('exe-kit-passScoreMode-1');
        const mark = query<HTMLInputElement>('#exe-kit-passScoreCustom');
        expect(query('label[for="exe-kit-passScoreCustom"]').classList.contains('exe-kit-sr')).toBe(true);
        type(mark, '7.46');
        leave(mark);
        expect(data).toMatchObject({ passScoreMode: 'custom', passScoreCustom: 7.5 });
        expect(mark.value).toBe('7.5');
    });
});

describe('grading helpers', () => {
    let restore: () => void;
    beforeEach(() => {
        restore = installDom();
    });
    afterEach(() => restore());

    it('uses 5 as the project mark outside the workarea', () => {
        expect(projectPassScore()).toBe(5);
    });

    it('accepts an identifier of five characters or more only when the report is on', () => {
        expect(validateGrading({ ...createGrading(), evaluationID: '' })).toEqual([]);
        expect(validateGrading({ ...createGrading(), evaluation: true, evaluationID: ' abcd ' })).toHaveLength(1);
        expect(validateGrading({ ...createGrading(), evaluation: true, evaluationID: 'abcde' })).toEqual([]);
    });

    it('gives the button a text, so that the shared code draws it', () => {
        expect(completeGrading(createGrading()).textButtonScorm).toBe('Save score');
        expect(completeGrading({ ...createGrading(), textButtonScorm: 'Send' }).textButtonScorm).toBe('Send');
    });

    it('stores the report identifier without spaces around it', () => {
        expect(completeGrading({ ...createGrading(), evaluationID: ' report1 ' }).evaluationID).toBe('report1');
    });

    it('lets the author change every text of the shared code, the type of activity included', () => {
        const definitions = gradingTextDefinitions('Quiz');
        expect(definitions.map(definition => definition.key)).toEqual([...GRADING_TEXT_KEYS]);
        expect(definitions[0]).toMatchObject({ key: 'msgTypeGame', default: 'Quiz' });
        const passScore = definitions.find(definition => definition.key === 'msgPassScore');
        expect(passScore?.default).toContain('%s');
        expect(passScore?.help).toContain('%s');
    });
});
