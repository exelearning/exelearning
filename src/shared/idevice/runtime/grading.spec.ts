import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createGrading, GRADING_TEXT_KEYS, type GradingData, type GradingTexts } from '../grading';

const messages = (values: Partial<GradingTexts> = {}): GradingTexts => ({
    ...(Object.fromEntries(GRADING_TEXT_KEYS.map(key => [key, key])) as GradingTexts),
    ...values,
});
import { installDom } from '../testing/dom';
import { ActivityGrading, type Game, type Gamification, type GradingPage, isPassed } from './grading';

type Call = [string, ...unknown[]];

/** The shared code, reduced to a record of what it is asked. */
function fakeShared(calls: Call[]): Gamification {
    const record =
        (name: string) =>
        (...args: unknown[]) => {
            // A copy of the game: the shared code reads it at the time of the call.
            calls.push([name, ...args.map(arg => (typeof arg === 'object' ? { ...(arg as Game) } : arg))]);
        };
    return {
        scorm: {
            registerActivity: record('registerActivity'),
            sendScoreNew: record('sendScoreNew'),
            getUserName: () => 'Ana',
            getPreviousScore: () => '4',
        },
        report: {
            saveEvaluation: record('saveEvaluation'),
            updateEvaluationIcon: record('updateEvaluationIcon'),
            showPassScoreNotice: record('showPassScoreNotice'),
        },
    };
}

describe('activity grading', () => {
    let restore: () => void;
    let calls: Call[];
    let page: GradingPage;
    let root: HTMLElement;

    const start = async (data: Partial<GradingData>) => {
        const grading = ActivityGrading.create({
            root,
            data: { ...createGrading(), ...data },
            texts: messages({ msgYouScore: 'Your score' }),
            ideviceName: 'form-builder',
            total: 4,
            instanceId: 'node-1',
            page,
        });
        await grading?.start(root);
        return grading as ActivityGrading;
    };
    const names = () => calls.map(([name]) => name);

    beforeEach(() => {
        restore = installDom();
        calls = [];
        page = { $exeDevices: { iDevice: { gamification: fakeShared(calls) } }, document };
        const node = document.body.appendChild(document.createElement('div'));
        node.className = 'idevice_node';
        node.dataset.idevicePath = 'files/form-builder/';
        root = node.appendChild(document.createElement('div'));
    });
    afterEach(() => restore());

    it('does nothing where the shared code is missing', () => {
        const grading = ActivityGrading.create({
            root,
            data: createGrading(),
            texts: messages(),
            ideviceName: 'form-builder',
            total: 1,
            instanceId: 'x',
            page: { document },
        });
        expect(grading).toBeNull();
    });

    it('adds nothing to the page when nothing is graded', async () => {
        const grading = await start({});
        grading.update(4, true);
        expect(names()).toEqual([]);
        expect(root.innerHTML).toBe('');
        expect(grading.game).toMatchObject({ idevicePath: 'files/form-builder/', isInExe: false });
    });

    it('gives the notices of the shared code one place, below the instructions', async () => {
        root.innerHTML = '<div class="exe-activity-instructions"></div><div class="exe-activity-questions"></div>';
        const { game } = await start({ evaluation: true, evaluationID: 'report-1' });
        expect(names()).toEqual(['showPassScoreNotice', 'updateEvaluationIcon']);
        expect([...root.children].map(child => child.className)).toEqual([
            'exe-activity-instructions',
            'exe-activity-status exe-activity-note is-muted',
            'exe-activity-questions',
        ]);
        // As the shared code looks for them: the notice before `main`, the icon in the closest `idevice`.
        expect(document.getElementById(game.main)?.closest(`.${game.idevice}`)).toBe(root.children[1]);
    });

    it('takes the report icons from the installed iDevice inside eXe', async () => {
        page.eXe = { app: { isInExe: () => true, getIdeviceInstalledExportPath: name => `/perm/${name}/export/` } };
        const grading = await start({});
        expect(grading.game).toMatchObject({ isInExe: true, idevicePath: '/perm/form-builder/export/' });
    });

    it('registers the activity and sends every change in automatic mode', async () => {
        const grading = await start({ isScorm: 1, weighted: 40 });
        expect(names()).toEqual(['showPassScoreNotice', 'registerActivity']);
        // Where the shared code writes "Your score", also without a button.
        expect(root.querySelector('.Games-RepeatActivity')).not.toBeNull();
        expect(root.querySelector('.Games-SendScore')).toBeNull();
        grading.update(1, false);
        grading.update(3, true);
        const sent = calls.filter(([name]) => name === 'sendScoreNew');
        expect(sent.map(([, auto, game]) => [auto, (game as Game).scorerp, (game as Game).gameOver])).toEqual([
            [true, 2.5, false],
            [true, 7.5, true],
        ]);
        expect((sent[0][2] as Game).weighted).toBe(40);
    });

    it('leaves the sending to the button in manual mode', async () => {
        const grading = await start({ isScorm: 2, textButtonScorm: 'Send "now"' });
        expect(root.querySelector('.Games-SendScore')?.textContent).toBe('Send "now"');
        grading.update(2, true);
        expect(names()).not.toContain('sendScoreNew');
        root.querySelector<HTMLButtonElement>('.Games-SendScore')?.click();
        expect(calls.at(-1)?.slice(0, 2)).toEqual(['sendScoreNew', false]);
    });

    it('reports to the progress report once the activity is finished', async () => {
        const grading = await start({ evaluation: true, evaluationID: 'report-1' });
        expect(names()).toEqual(['showPassScoreNotice', 'updateEvaluationIcon']);
        grading.update(2, false);
        expect(names()).not.toContain('saveEvaluation');
        grading.update(4, true);
        const [name, game] = calls.at(-1) ?? [];
        expect(name).toBe('saveEvaluation');
        expect((game as Game).scorerp).toBe(10);
    });

    it('opens the session with the LMS in a SCORM package', async () => {
        const values: Record<string, string> = {};
        page.scorm = { init: () => true, set: (key, value) => (values[key] = value) };
        document.body.classList.add('exe-scorm');
        const grading = await start({ isScorm: 1 });
        expect(grading.game).toMatchObject({ userName: 'Ana', previousScore: '4' });
        expect(values).toEqual({ 'cmi.core.score.max': '100', 'cmi.core.score.min': '0' });
        expect(names()).toContain('registerActivity');
    });

    it('loads the scripts of the package when no activity has', async () => {
        const loaded: string[] = [];
        document.body.classList.add('exe-scorm');
        document.head.append = (script => {
            loaded.push((script as HTMLScriptElement).getAttribute('src') ?? '');
            page.scorm = { init: () => true, set: () => undefined, SetScoreMax: () => {}, SetScoreMin: () => {} };
            (script as HTMLScriptElement).dispatchEvent(new Event('load'));
        }) as typeof document.head.append;
        const grading = await start({ isScorm: 1 });
        expect(loaded).toEqual(['../libs/SCORM_API_wrapper.js', '../libs/SCOFunctions.js']);
        expect(grading.game.userName).toBe('Ana');
    });

    it('goes on without the LMS when its scripts cannot be loaded', async () => {
        const errors: unknown[] = [];
        const original = console.error;
        console.error = (error: unknown) => errors.push(error);
        document.body.classList.add('exe-scorm');
        document.documentElement.id = 'exe-index';
        document.head.append = (script => {
            (script as HTMLScriptElement).dispatchEvent(new Event('error'));
        }) as typeof document.head.append;
        try {
            await start({ isScorm: 1 });
        } finally {
            console.error = original;
        }
        expect(String(errors[0])).toContain('libs/SCORM_API_wrapper.js');
        expect(String(errors[0])).not.toContain('../');
        expect(names()).toContain('registerActivity');
    });

    it('still registers the activity when the LMS does not answer', async () => {
        page.scorm = { init: () => false, set: () => undefined };
        document.body.classList.add('exe-scorm');
        await start({ isScorm: 1 });
        expect(names()).toContain('registerActivity');
    });

    it('scores nothing when there is nothing to score', async () => {
        const grading = ActivityGrading.create({
            root,
            data: { ...createGrading(), isScorm: 1 },
            texts: messages(),
            ideviceName: 'form-builder',
            total: 0,
            instanceId: 'x',
            page,
        });
        grading?.update(0, true);
        expect(grading?.game.scorerp).toBe(0);
    });
});

describe('isPassed', () => {
    const data = { ...createGrading(), passScoreMode: 'custom' as const, passScoreCustom: 7.5 };

    it('compares with the minimum score that the page says', () => {
        const page = { $exe: { passScore: { resolve: () => 3 } } };
        expect([isPassed(1, 3, data, page), isPassed(1, 4, data, page)]).toEqual([true, false]);
    });

    it('uses the one of the activity, or 5, if the page does not say', () => {
        expect([isPassed(3, 4, data, {}), isPassed(2, 4, data, {})]).toEqual([true, false]);
        expect([isPassed(2, 4, createGrading(), {}), isPassed(1, 4, createGrading(), {})]).toEqual([true, false]);
        // As the progress report rounds them.
        expect(isPassed(11, 25, { ...data, passScoreCustom: 4.4 }, {})).toBe(true);
        expect(isPassed(22, 25, { ...data, passScoreCustom: 8.8 }, {})).toBe(true);
        // Any mark passes.
        expect(isPassed(0, 4, { ...data, passScoreCustom: 0 }, {})).toBe(true);
    });
});
