/**
 * Data of every published version, in `samples/`: whatever eXeLearning adds later, it must open, save and show them
 * without losing anything. Add a sample with each version and never change the old ones.
 */
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../../shared/idevice/testing/dom';
import { formBuilderData } from './data';
import { formBuilderEdition, formBuilderForStorage } from './editor';
import { formBuilderRuntime } from './runtime';
import v1 from './samples/v1.json';

const samples = [v1];

describe('form-builder versions', () => {
    let restore: () => void;
    let host: HTMLElement;
    const edition = formBuilderEdition();
    const runtime = formBuilderRuntime();

    beforeEach(() => {
        restore = installDom();
        host = document.body.appendChild(document.createElement('div'));
        host.id = 'one';
    });
    afterEach(() => {
        edition.destroyEdition();
        restore();
    });

    it('has a sample of each version', () => {
        expect(samples.map(sample => sample.version)).toEqual(
            Array.from({ length: formBuilderData.version }, (_item, index) => index + 1),
        );
    });

    for (const sample of samples) {
        it(`opens, saves and shows data of version ${sample.version}`, () => {
            edition.init(host, sample);
            expect(edition.save()).toMatchObject({ ...sample, version: formBuilderData.version });

            const html = runtime.renderView(sample, null, '{content}') as string;
            for (const text of ['Read carefully', 'Capital of Italy?', 'Rome', 'Venice', 'It has a Colosseum', 'Go']) {
                expect(html).toContain(text);
            }
        });
    }

    describe('later than this one', () => {
        const saved = () => formBuilderForStorage(v1);
        const later = {
            'a later version': () => ({ ...saved(), version: formBuilderData.version + 1 }),
            'an unknown type of question': () => ({
                ...saved(),
                questions: [...saved().questions, { id: 'q2', type: 'true-false', text: 'Two?' }],
            }),
        };

        for (const [name, data] of Object.entries(later)) {
            it(`asks to update instead of editing, with ${name}`, () => {
                edition.init(host, data());
                expect(query('[role="alert"]', host).textContent).toContain(
                    'Please update eXeLearning to view or edit it.',
                );
                expect(host.querySelector('input, textarea, button')).toBeNull();
                expect(edition.validateBeforeSave()).toBe(false);
                expect(edition.save()).toBe(false);
            });

            it(`shows a notice in place of the activity, with ${name}`, () => {
                const notice = 'Creada con una versión posterior <b>';
                const stored = { ...data(), ideviceId: 'one' };
                (stored.defaultTexts as Record<string, string>).unsupported = notice;
                host.innerHTML = runtime.renderView(stored, null, '{content}') as string;
                expect(query('.exe-form-builder', host).textContent).toBe(notice);

                // The export carries the markup that the later version saved.
                host.innerHTML = '<div class="exe-activity exe-form-builder"><button hidden>New</button></div>';
                runtime.renderBehaviour(stored);
                expect(query('.exe-form-builder', host).textContent).toBe(notice);
                expect(host.querySelector('button')).toBeNull();
            });
        }

        it('shows the notice in English when the data does not bring it', () => {
            const html = runtime.renderView({ version: 99 }, null, '{content}');
            expect(html).toContain('Please update eXeLearning to view or edit it.');
        });
    });
});
