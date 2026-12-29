/** Time for the specs of the kit. Not part of any bundle. */
import { jest, spyOn } from 'bun:test';

/**
 * Stop the clock. Returns how to let time pass and how to put the real clock back.
 * The date is its own: whether moving the timers moves the date too depends on the version of Bun.
 */
export function stopClock(): { pass(seconds: number): void; restore(): void } {
    let now = Date.now();
    jest.useFakeTimers();
    const date = spyOn(Date, 'now').mockImplementation(() => now);
    return {
        pass(seconds) {
            for (let second = 0; second < seconds; second++) {
                now += 1000;
                jest.advanceTimersByTime(1000);
            }
        },
        restore() {
            date.mockRestore();
            jest.useRealTimers();
        },
    };
}
