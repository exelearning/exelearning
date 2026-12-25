/**
 * Second preload of the frontend suite (see bunfig.frontend.toml): the `vi` calls the specs use
 * that the stable `bun:test` does not provide yet.
 *
 * Bun 1.4.5 has `vi.fn`, `vi.spyOn`, the mock clear/reset/restore calls and the synchronous fake
 * timers. The specs also call `vi.stubGlobal`, `vi.unstubAllGlobals`, `vi.resetModules`,
 * `vi.waitFor`, `vi.advanceTimersByTimeAsync`, `vi.runAllTimersAsync` and `vi.setSystemTime`.
 * Each is added here only while Bun lacks it: once a Bun release ships its own, that one is used
 * and the matching function below is dead code to delete.
 *
 * The same goes for the matchers `toHaveBeenCalledBefore`, `toHaveBeenCalledAfter` and
 * `toHaveBeenCalledExactlyOnceWith`, and for two places where Bun's mocks behave differently
 * from Vitest's (see `constructible`).
 *
 * They follow Vitest's documented behaviour, built on what Bun does provide.
 */
import { setSystemTime as bunSetSystemTime, expect, vi } from 'bun:test';
import { dirname } from 'node:path';
import { setImmediate as nativeSetImmediate } from 'node:timers';

/** Marks the functions this file installed, to tell them from Bun's own. */
const OURS = Symbol.for('exelearning.vitestCompat');

type AnyFunction = (...args: never[]) => unknown;
type Vi = typeof vi & Record<string, unknown>;

/** Vitest stops `runAllTimersAsync` after this many timers, to break out of an endless interval. */
const TIMER_LOOP_LIMIT = 10_000;

/** One real event-loop turn: promise chains and happy-dom tasks settle, fake timers do not move. */
const nextTurn = () => new Promise<void>(resolve => nativeSetImmediate(resolve));

/** Blocks for `ms` of real time: the one wait that Bun's fake clock does not hold. */
const block = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Waits `ms` of real time. Bun's fake clock freezes every clock (`Date`, `performance`,
 * `Bun.nanoseconds`, `process.hrtime`) and holds every timer, `Bun.sleep` included, so under it
 * the wait is made of 1 ms blocks with an event-loop turn after each: `setImmediate` still runs.
 */
async function pause(ms: number) {
    if (!vi.isFakeTimers()) return new Promise<void>(resolve => globalThis.setTimeout(resolve, ms));
    for (let waited = 0; waited < ms; waited++) {
        block(1);
        await nextTurn();
    }
}

/** What `vi.stubGlobal` replaced, in order, so `vi.unstubAllGlobals` can put it back. */
const stubbedGlobals: Array<{ name: PropertyKey; descriptor: PropertyDescriptor | undefined }> = [];

function stubGlobal(name: PropertyKey, value: unknown) {
    stubbedGlobals.push({ name, descriptor: Object.getOwnPropertyDescriptor(globalThis, name) });
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: true });
    return vi;
}

function unstubAllGlobals() {
    for (const { name, descriptor } of stubbedGlobals.reverse()) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
    stubbedGlobals.length = 0;
    return vi;
}

/**
 * Bun keeps ES modules in `require.cache` too, and drops one from its registry when its entry
 * is deleted: the next `import()` evaluates the file again, as after Vitest's `resetModules`.
 * Packages and the preloads stay loaded, as Vitest keeps its setup files.
 */
function resetModules() {
    for (const key of Object.keys(require.cache)) {
        if (key.includes('/node_modules/') || key.endsWith('.preload.ts') || key.endsWith('/vitest.setup.js')) continue;
        delete require.cache[key];
    }
    return vi;
}

/**
 * Calls `callback` until it neither throws nor rejects, every `interval` ms, and gives up with
 * its last error after `timeout` ms. With fake timers on, each retry moves them forward by
 * `interval`, as Vitest does.
 */
async function waitFor<T>(
    callback: () => T | Promise<T>,
    options: number | { timeout?: number; interval?: number } = {},
): Promise<T> {
    const { timeout = 1000, interval = 50 } = typeof options === 'number' ? { timeout: options } : options;
    // Counted in attempts rather than measured: a fake clock does not move by itself.
    const attempts = Math.max(1, Math.ceil(timeout / interval));
    for (let attempt = 1; ; attempt++) {
        try {
            return await callback();
        } catch (error) {
            if (attempt >= attempts) throw error;
        }
        if (vi.isFakeTimers()) vi.advanceTimersByTime(interval);
        await pause(interval);
    }
}

/**
 * Like `advanceTimersByTime`, but lets promise chains settle between one timer and the next, so
 * a timer that a resolved promise schedules within the window still runs.
 *
 * A sentinel timer due at the end of the window tells when to stop: the fake clock fires timers
 * in order, so every timer due before it has run once it fires.
 */
async function advanceTimersByTimeAsync(ms: number) {
    // Settle first, as Vitest does: a timer that a resolved promise schedules now is due within
    // the window, and has to be in place before the sentinel is.
    await nextTurn();
    let reachedEnd = false;
    const sentinel = globalThis.setTimeout(() => {
        reachedEnd = true;
    }, ms);
    try {
        let fired = 0;
        while (!reachedEnd) {
            if (++fired > TIMER_LOOP_LIMIT) throw new Error(`Aborting after running ${TIMER_LOOP_LIMIT} timers`);
            await nextTurn();
            vi.advanceTimersToNextTimer();
        }
        // A timer scheduled later in the window for its very last instant stays pending: it is
        // behind the sentinel, and Bun's `advanceTimersByTime(0)` would move the clock a
        // millisecond past the window to reach it.
        await nextTurn();
    } finally {
        globalThis.clearTimeout(sentinel);
    }
    return vi;
}

async function runAllTimersAsync() {
    for (let fired = 0; ; fired++) {
        await nextTurn();
        if (vi.getTimerCount() === 0) return vi;
        if (fired >= TIMER_LOOP_LIMIT) throw new Error(`Aborting after running ${TIMER_LOOP_LIMIT} timers`);
        vi.advanceTimersToNextTimer();
    }
}

/** Bun's `setSystemTime` works with and without fake timers, as Vitest's does. */
function setSystemTime(time: number | string | Date) {
    bunSetSystemTime(new Date(time));
    return vi;
}

const additions: Record<string, AnyFunction> = {
    stubGlobal,
    unstubAllGlobals,
    resetModules,
    waitFor,
    advanceTimersByTimeAsync,
    runAllTimersAsync,
    setSystemTime,
};

// Every file evaluates this preload again, with its own global object. A `vi` that outlives the
// file would otherwise keep functions bound to the previous file's state: replace ours, keep Bun's.
const target = vi as Vi;
for (const [name, implementation] of Object.entries(additions)) {
    const current = target[name] as (AnyFunction & { [OURS]?: true }) | undefined;
    if (current && !current[OURS]) continue;
    Object.assign(implementation, { [OURS]: true });
    target[name] = implementation;
}

/**
 * `new` on a Bun mock calls its implementation with the mock itself as `this` and returns
 * whatever the implementation returns: `undefined` for the usual `function () { this.x = ... }`.
 * Vitest builds an instance, as `new` would. The specs mock constructors that way
 * (`IntersectionObserver`, `ResizeObserver`, `Worker`, the y-indexeddb provider...), so every
 * implementation a mock gets goes through `constructible`, which does the same.
 */
type MockLike = AnyFunction & Record<string, AnyFunction>;

const isObject = (value: unknown) => value !== null && (typeof value === 'object' || typeof value === 'function');

function constructible(mock: MockLike, implementation?: AnyFunction) {
    return function (this: unknown, ...args: unknown[]) {
        if (this !== mock) return implementation?.apply(this, args as never[]);
        // The instance inherits from `mock.prototype`, as `new` on a Vitest mock gives, so a
        // spec can add methods there (`MockProvider.prototype.on = ...`).
        const instance = () => Object.create((mock.prototype as object | undefined) ?? Object.prototype);
        const built = (() => {
            if (!implementation) return instance();
            try {
                return Reflect.construct(implementation, args, mock);
            } catch (error) {
                // An arrow function or a method has no [[Construct]]: call it as Vitest does.
                if (!(error instanceof TypeError) || !/construct/i.test(error.message)) throw error;
                const result = implementation(...(args as never[]));
                return isObject(result) ? result : instance();
            }
        })();
        // Bun records no instance for `new`; the specs read them from `mock.instances`.
        (mock as unknown as { mock?: { instances?: unknown[] } }).mock?.instances?.push(built);
        return built;
    };
}

/** `fallback` is what `mockReset` and `mockRestore` go back to: the implementation `vi.fn` got, or the spied original. */
function makeConstructible<T extends MockLike>(mock: T, implementation?: AnyFunction, fallback?: AnyFunction): T {
    if (mock[OURS as never]) return mock;
    const { mockImplementation, mockImplementationOnce, mockReset, mockRestore } = mock;
    // Bun's mock methods are read-only on its prototype; own properties shadow them.
    const methods = {
        [OURS]: true,
        mockImplementation: (next: AnyFunction) => mockImplementation.call(mock, constructible(mock, next)),
        mockImplementationOnce: (next: AnyFunction) => mockImplementationOnce.call(mock, constructible(mock, next)),
        mockReset: () => {
            mockReset.call(mock);
            mockImplementation.call(mock, constructible(mock, fallback));
            return mock;
        },
        // Bun's also drops the implementation of a `vi.fn(impl)`; Vitest's goes back to `impl`.
        mockRestore: () => {
            mockRestore.call(mock);
            mockImplementation.call(mock, constructible(mock, fallback));
            return mock;
        },
    };
    for (const key of Reflect.ownKeys(methods)) {
        Object.defineProperty(mock, key, {
            value: methods[key as keyof typeof methods],
            configurable: true,
            writable: true,
        });
    }
    // Bun's mocks have no `prototype`; Vitest's take the implementation's, or a plain object.
    if (!isObject(mock.prototype)) {
        const prototype = isObject(implementation?.prototype) ? implementation?.prototype : {};
        Object.defineProperty(mock, 'prototype', { value: prototype, writable: true, configurable: true });
    }
    mockImplementation.call(mock, constructible(mock, implementation));
    return mock;
}

if (!(vi.fn as { [OURS]?: true })[OURS]) {
    const bunFn = (vi.fn as { [OURS]?: AnyFunction })[OURS] ?? vi.fn;
    const bunSpyOn = (vi.spyOn as { [OURS]?: AnyFunction })[OURS] ?? vi.spyOn;
    const fn = (implementation?: AnyFunction) =>
        makeConstructible(bunFn.call(vi) as MockLike, implementation, implementation);
    const spyOn = (object: object, method: PropertyKey, accessType?: 'get' | 'set') => {
        // A spy runs the original until told otherwise; accessors stay as Bun makes them.
        const original = accessType ? undefined : (object as Record<PropertyKey, unknown>)[method];
        const spy = (bunSpyOn as AnyFunction).call(
            vi,
            object as never,
            method as never,
            accessType as never,
        ) as MockLike;
        // Spying on a mock hands back that same mock: it is already set up.
        if (typeof original !== 'function' || spy === original) return spy;
        return makeConstructible(spy, original as AnyFunction, original as AnyFunction);
    };
    Object.assign(fn, { [OURS]: bunFn });
    Object.assign(spyOn, { [OURS]: bunSpyOn });
    target.fn = fn;
    target.spyOn = spyOn;
}

/**
 * `vi.mock(path)` without a factory: Vitest mocks every export of the real module (automocking),
 * Bun requires the factory. This one builds it the way Vitest does: functions become empty
 * mocks, classes mock constructors whose prototype methods are empty mocks, objects are mocked
 * key by key, arrays come back empty and primitives stay.
 */
function automock(value: unknown, seen = new Map<unknown, unknown>()): unknown {
    if (!isObject(value)) return value;
    if (seen.has(value)) return seen.get(value);
    if (Array.isArray(value)) return [];
    if (typeof value === 'function') {
        const mocked = vi.fn() as unknown as MockLike;
        seen.set(value, mocked);
        const prototype: Record<PropertyKey, unknown> = {};
        for (let proto = value.prototype; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
            for (const key of Reflect.ownKeys(proto)) {
                if (key === 'constructor' || key in prototype) continue;
                const descriptor = Object.getOwnPropertyDescriptor(proto, key);
                if (typeof descriptor?.value === 'function') prototype[key] = vi.fn();
            }
        }
        Object.defineProperty(mocked, 'prototype', { value: prototype, writable: true, configurable: true });
        for (const key of Object.keys(value)) {
            (mocked as Record<string, unknown>)[key] = automock((value as Record<string, unknown>)[key], seen);
        }
        return mocked;
    }
    const mocked: Record<PropertyKey, unknown> = {};
    seen.set(value, mocked);
    for (const key of Object.keys(value)) mocked[key] = automock((value as Record<string, unknown>)[key], seen);
    return mocked;
}

/** The spec file that called `vi.mock`: Bun resolves a relative path from it, not from here. */
function callerFile() {
    const stack = new Error().stack?.split('\n') ?? [];
    for (const line of stack) {
        const match = line.match(/\(?((?:file:\/\/)?\/[^():]+):\d+:\d+\)?\s*$/);
        if (match && !match[1].endsWith('vitest-compat.preload.ts')) return match[1].replace(/^file:\/\//, '');
    }
    return undefined;
}

if (!(vi.mock as { [OURS]?: AnyFunction })[OURS]) {
    const bunMock = vi.mock as unknown as (path: string, factory: () => unknown) => unknown;
    const mockModule = (path: string, factory?: () => unknown) => {
        if (factory) {
            const from = callerFile();
            const resolved = from && path.startsWith('.') ? Bun.resolveSync(path, dirname(from)) : path;
            return bunMock.call(vi, resolved, factory);
        }
        const from = callerFile();
        const resolved = Bun.resolveSync(path, from ? dirname(from) : process.cwd());
        const actual = require(resolved) as Record<string, unknown>;
        const mocked = automock({ ...actual }) as Record<string, unknown>;
        return bunMock.call(vi, resolved, () => mocked);
    };
    Object.assign(mockModule, { [OURS]: bunMock });
    target.mock = mockModule;
}

// Vitest's `useRealTimers` also gives `Date` back the real clock; Bun's leaves a set time in place.
if ((target.setSystemTime as { [OURS]?: true })[OURS]) {
    const bunUseRealTimers = (target.useRealTimers as AnyFunction & { [OURS]?: AnyFunction })[OURS] ?? vi.useRealTimers;
    const useRealTimers = () => {
        bunUseRealTimers.call(vi);
        bunSetSystemTime();
        return vi;
    };
    Object.assign(useRealTimers, { [OURS]: bunUseRealTimers });
    target.useRealTimers = useRealTimers;
}

/** Vitest's call-order and single-call matchers, from what Bun's mocks record. */
type MockState = { mock: { calls: unknown[][]; invocationCallOrder: number[] } };

const isMock = (value: unknown): value is MockState =>
    typeof value === 'function' && Array.isArray((value as Partial<MockState>).mock?.invocationCallOrder);

const notAMock = (name: string, value: unknown) => ({
    pass: false,
    message: () => `${name}: ${String(value)} is not a mock function`,
});

const matchers: Record<
    string,
    (
        this: { equals: (a: unknown, b: unknown) => boolean; isNot: boolean },
        ...args: never[]
    ) => { pass: boolean; message: () => string }
> = {
    toHaveBeenCalledBefore(received: unknown, other: unknown, failIfNoSecondInvocation = true) {
        if (!isMock(received)) return notAMock('toHaveBeenCalledBefore', received);
        if (!isMock(other)) return notAMock('toHaveBeenCalledBefore', other);
        const first = Math.min(...received.mock.invocationCallOrder);
        const otherFirst = Math.min(...other.mock.invocationCallOrder);
        const pass =
            received.mock.invocationCallOrder.length > 0 &&
            (other.mock.invocationCallOrder.length === 0 ? !failIfNoSecondInvocation : first < otherFirst);
        return {
            pass,
            message: () => `expected the mock ${this.isNot ? 'not ' : ''}to have been called before the other one`,
        };
    },
    toHaveBeenCalledAfter(received: unknown, other: unknown, failIfNoFirstInvocation = true) {
        if (!isMock(received)) return notAMock('toHaveBeenCalledAfter', received);
        if (!isMock(other)) return notAMock('toHaveBeenCalledAfter', other);
        const last = Math.max(...received.mock.invocationCallOrder);
        const otherLast = Math.max(...other.mock.invocationCallOrder);
        const pass =
            received.mock.invocationCallOrder.length > 0 &&
            (other.mock.invocationCallOrder.length === 0 ? !failIfNoFirstInvocation : last > otherLast);
        return {
            pass,
            message: () => `expected the mock ${this.isNot ? 'not ' : ''}to have been called after the other one`,
        };
    },
    toHaveBeenCalledExactlyOnceWith(received: unknown, ...expected: unknown[]) {
        if (!isMock(received)) return notAMock('toHaveBeenCalledExactlyOnceWith', received);
        const { calls } = received.mock;
        const pass = calls.length === 1 && this.equals(calls[0], expected);
        return {
            pass,
            message: () =>
                `expected the mock ${this.isNot ? 'not ' : ''}to have been called once with ${JSON.stringify(expected)}, ` +
                `got ${calls.length} call(s): ${JSON.stringify(calls)}`,
        };
    },
};

const probe = expect(() => {}) as unknown as Record<string, unknown>;
const missing = Object.fromEntries(Object.entries(matchers).filter(([name]) => typeof probe[name] !== 'function'));
if (Object.keys(missing).length > 0) expect.extend(missing as never);
