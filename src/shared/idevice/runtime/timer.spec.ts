import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { installDom, query } from '../testing/dom';
import { stopClock } from '../testing/time';
import { ActivityTimer, renderTimer } from './timer';

const texts = { start: 'Start <', timeLeft: 'Left: %1', timeUsed: 'Used: %1 of %2', timeOver: 'Time is up.' };

describe('time limit', () => {
    let restore: () => void;
    let time: ReturnType<typeof stopClock>;
    let events: string[];
    let leave: AbortController;
    const mount = (minutes: number, own = texts) => {
        document.body.innerHTML = renderTimer(own);
        return new ActivityTimer(query('.exe-activity-timer'), {
            minutes,
            texts: own,
            signal: leave.signal,
            onStart: () => events.push('start'),
            onEnd: () => events.push('end'),
        });
    };
    const shown = () => query('.exe-activity-time').textContent;
    const spoken = () => query('[role="status"]').textContent;
    const start = () => query<HTMLButtonElement>('.exe-activity-start');

    beforeEach(() => {
        restore = installDom();
        time = stopClock();
        events = [];
        leave = new AbortController();
    });
    afterEach(() => {
        leave.abort();
        time.restore();
        restore();
    });

    it('is hidden until it works, and escapes its texts', () => {
        expect(renderTimer(texts)).toMatch(/^<div class="exe-activity-timer" hidden>/);
        expect(renderTimer(texts)).toContain('Start &lt;');
    });

    it('waits for the learner, counts and ends once', () => {
        mount(2);
        time.pass(5);
        expect([shown(), events]).toEqual(['Left: 2:00', []]);
        start().click();
        expect([start().hidden, events]).toEqual([true, ['start']]);
        time.pass(1);
        expect([shown(), spoken()]).toEqual(['Left: 1:59', '']);
        time.pass(59);
        expect([shown(), spoken()]).toEqual(['Left: 1:00', 'Left: 1:00']);
        time.pass(55);
        expect([shown(), spoken()]).toEqual(['Left: 0:05', 'Left: 0:10']);
        time.pass(20);
        expect([shown(), spoken(), events]).toEqual(['Time is up.', 'Time is up.', ['start', 'end']]);
        expect(query('.exe-activity-timer').className).toBe('exe-activity-timer is-over');
    });

    it('stops, and starts again with all the time', () => {
        const timer = mount(1);
        start().click();
        time.pass(20);
        timer.stop();
        time.pass(100);
        expect([shown(), events]).toEqual(['Used: 0:20 of 1:00', ['start']]);
        expect(query('.exe-activity-timer').className).toBe('exe-activity-timer is-stopped');
        timer.start();
        expect(query('.exe-activity-timer').className).toBe('exe-activity-timer is-running');
        expect(shown()).toBe('Left: 1:00');
        time.pass(60);
        expect(events).toEqual(['start', 'end']);
        timer.stop();
        expect(shown()).toBe('Time is up.');
    });

    it('has each part in its element, for the styles', () => {
        const parts = () => [...query('.exe-activity-time').children].map(part => [part.className, part.textContent]);
        const timer = mount(5);
        start().click();
        time.pass(42);
        timer.stop();
        expect(parts()).toEqual([
            ['exe-activity-time-label', 'Used: '],
            ['exe-activity-time-value', '0:42'],
            ['exe-activity-time-rest', ' of 5:00'],
        ]);
        // The author may leave the time out.
        mount(5, { ...texts, timeLeft: 'Limit: %2' });
        expect(shown()).toBe('Limit: 5:00');
    });

    it('stops when the activity leaves the page', () => {
        mount(1);
        start().click();
        leave.abort();
        time.pass(90);
        expect(events).toEqual(['start']);
    });

    it('adds the time to a text without a place for it', () => {
        mount(90, { ...texts, timeLeft: 'Left' });
        expect(shown()).toBe('Left: 90:00');
        mount(1, { ...texts, timeLeft: 'Left:' });
        expect(shown()).toBe('Left: 1:00');
    });
});
