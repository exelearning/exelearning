/**
 * Grading in the export, through the shared code every scoring iDevice already uses
 * (`$exeDevices.iDevice.gamification`): this module gives it types and calls it, it does not replace it.
 *
 * Score on a scale of 0 to 10 (`scorerp`), as the rest of the iDevices compute it.
 */
import { type GradingData, type GradingTexts, isGraded, parseGrading } from '../grading';
import { escapeHtml } from './html';

/** The options object the shared code reads and completes. */
export interface Game extends GradingData {
    /** Id of the element of the activity. */
    main: string;
    /** Class of the element where the report icon goes. */
    idevice: string;
    id: string;
    msgs: GradingTexts;
    /** Folder of the iDevice in the page, for the report icons. */
    idevicePath: string;
    isInExe: boolean;
    numberQuestions: number;
    scorerp: number;
    gameStarted: boolean;
    gameOver: boolean;
    userName: string;
    previousScore: string;
}

interface ScormApi {
    init(): boolean;
    version?: string;
    set(key: string, value: string): unknown;
    SetScoreMax?(value: number): void;
    SetScoreMin?(value: number): void;
}

/** What this module uses of the shared code. */
export interface Gamification {
    scorm: {
        registerActivity(game: Game): void;
        sendScoreNew(auto: boolean, game: Game): void;
        addButtonScoreNew(game: Game): string | undefined;
        getUserName(api: ScormApi): string;
        getPreviousScore(api: ScormApi): string;
    };
    report: {
        saveEvaluation(game: Game): void;
        updateEvaluationIcon(game: Game, isInExe: boolean): void;
        showPassScoreNotice(game: Game): unknown;
    };
}

/** What the page offers. Everything is optional: an export without it still works, it only scores nothing. */
export interface GradingPage {
    $exeDevices?: { iDevice?: { gamification?: Gamification } };
    eXe?: { app?: { isInExe?(): boolean; getIdeviceInstalledExportPath?(name: string): string } };
    scorm?: ScormApi;
    document: Document;
}

export interface GradingOptions {
    /** Element of the activity. It gets an id if it has none. */
    root: HTMLElement;
    data: GradingData;
    texts: GradingTexts;
    /** Folder name of the iDevice, e.g. `form-builder`. */
    ideviceName: string;
    /** Number of things that are scored, such as questions. */
    total: number;
    instanceId: string;
    page?: GradingPage;
}

const pageOf = (options: GradingOptions): GradingPage => options.page ?? (window as unknown as GradingPage);

/** Load a script of the package, once. */
function loadScript(document: Document, src: string): Promise<void> {
    return new Promise((done, fail) => {
        const script = document.createElement('script');
        script.src = src;
        script.addEventListener('load', () => done());
        script.addEventListener('error', () => fail(new Error(`Could not load ${src}`)));
        document.head.append(script);
    });
}

/** Score of one activity: what it sends to the LMS and to the progress report. */
export class ActivityGrading {
    readonly game: Game;
    private readonly shared: Gamification;
    private readonly page: GradingPage;

    private constructor(options: GradingOptions, shared: Gamification) {
        this.shared = shared;
        this.page = pageOf(options);
        const { root, data, texts, ideviceName, total, instanceId } = options;
        if (!root.id) root.id = `exe-activity-${instanceId}`;
        const isInExe = this.page.eXe?.app?.isInExe?.() ?? false;
        this.game = {
            // Only the grading keys: the shared code keeps the object and needs nothing else of the data.
            ...parseGrading(data as unknown as Record<string, unknown>),
            main: root.id,
            idevice: 'exe-activity',
            id: instanceId,
            msgs: texts,
            idevicePath: isInExe
                ? (this.page.eXe?.app?.getIdeviceInstalledExportPath?.(ideviceName) ?? '')
                : (root.closest<HTMLElement>('.idevice_node')?.dataset.idevicePath ?? ''),
            isInExe,
            numberQuestions: total,
            scorerp: 0,
            gameStarted: false,
            gameOver: false,
            userName: '',
            previousScore: '',
        };
    }

    /** `null` when the page has no shared code: nothing can be scored, and the activity works the same. */
    static create(options: GradingOptions): ActivityGrading | null {
        const shared = pageOf(options).$exeDevices?.iDevice?.gamification;
        return shared ? new ActivityGrading(options, shared) : null;
    }

    /** Notice of the minimum score, save button, report icon and registration in the LMS. */
    async start(root: HTMLElement): Promise<void> {
        const { game, shared } = this;
        shared.report.showPassScoreNotice(game);
        if (!isGraded(game)) return;
        if (game.isScorm !== 0) {
            // The shared code writes the score messages into this block: with the button (2) and without it (1). It
            // puts the button text into an attribute as it is, so the text goes escaped.
            const html = shared.scorm.addButtonScoreNew({ ...game, textButtonScorm: escapeHtml(game.textButtonScorm) });
            root.insertAdjacentHTML('beforeend', html ?? '');
            root.querySelector('.Games-SendScore')?.addEventListener('click', () =>
                shared.scorm.sendScoreNew(false, game),
            );
        }
        if (game.evaluation) shared.report.updateEvaluationIcon(game, game.isInExe);
        if (game.isScorm === 0) return;
        if (this.page.document.body.classList.contains('exe-scorm')) await this.connect();
        shared.scorm.registerActivity(game);
    }

    /**
     * The learner has answered something. `finished` once everything has been answered: only then does the progress
     * report record the activity.
     */
    update(right: number, finished: boolean): void {
        const { game, shared } = this;
        game.scorerp = game.numberQuestions ? (10 * right) / game.numberQuestions : 0;
        game.gameStarted = true;
        game.gameOver = finished;
        if (finished && game.evaluation) shared.report.saveEvaluation(game);
        // The shared code sends it only in automatic mode; with the button, the learner decides.
        if (game.isScorm === 1) shared.scorm.sendScoreNew(true, game);
    }

    /** Open the session with the LMS, loading its scripts if no other activity has. */
    private async connect(): Promise<void> {
        const { page, game, shared } = this;
        if (!page.scorm) {
            const base = page.document.documentElement.id === 'exe-index' ? 'libs/' : '../libs/';
            try {
                await loadScript(page.document, `${base}SCORM_API_wrapper.js`);
                await loadScript(page.document, `${base}SCOFunctions.js`);
            } catch (error) {
                console.error(error);
                return;
            }
        }
        const api = page.scorm;
        if (!api?.init()) return;
        game.userName = shared.scorm.getUserName(api);
        game.previousScore = shared.scorm.getPreviousScore(api);
        if (api.SetScoreMax && api.SetScoreMin) {
            api.SetScoreMax(100);
            api.SetScoreMin(0);
        } else {
            const prefix = api.version === '2004' ? 'cmi.score' : 'cmi.core.score';
            api.set(`${prefix}.max`, '100');
            api.set(`${prefix}.min`, '0');
        }
    }
}
