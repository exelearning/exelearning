import { expect, it } from 'bun:test';
import { stopClock } from './time';

it('lets time pass only when it is told to, and puts the real clock back', () => {
    const time = stopClock();
    let ticks = 0;
    const interval = setInterval(() => ticks++, 1000);
    const before = Date.now();
    time.pass(3);
    expect([Date.now() - before, ticks]).toEqual([3000, 3]);
    clearInterval(interval);
    time.pass(60);
    expect(ticks).toBe(3);
    time.restore();
    expect(Date.now() - before).toBeLessThan(60_000);
});
