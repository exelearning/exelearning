/** Time for the specs of the kit. Not part of any bundle. */
import { jest, setSystemTime } from 'bun:test';

/** Stop the clock. Returns how to let time pass and how to put the real clock back. */
export function stopClock(): { pass(seconds: number): void; restore(): void } {
    let now = Date.now();
    jest.useFakeTimers();
    setSystemTime(new Date(now));
    return {
        pass(seconds) {
            for (let second = 0; second < seconds; second++) {
                now += 1000;
                setSystemTime(new Date(now));
                jest.advanceTimersByTime(1000);
            }
        },
        restore() {
            jest.useRealTimers();
            setSystemTime();
        },
    };
}
