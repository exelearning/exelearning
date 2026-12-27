# Testing

This document explains the testing framework used in eXeLearning, including unit, integration, frontend, and end-to-end (E2E) tests.

For runtime profiling of Electron save/export flows, see [profiling.md](./profiling.md).

## Test Structure

Tests are organized by type and location:

| Type | Runner | Location | Command |
|------|--------|----------|---------|
| **Unit** | Bun test | `src/**/*.spec.ts` | `make test-unit` |
| **Integration** | Bun test | `test/integration/` | `make test-integration` |
| **Frontend** | Bun test + happy-dom | `public/**/*.test.js` | `make test-frontend` |
| **E2E** | Playwright | `test/e2e/playwright/` | `make test-e2e` |

Run all tests with:

```bash
make test
```

## Coverage Requirements

**Minimum coverage: 90%** for all new code in unit tests.

Check coverage with:

```bash
make test-coverage
```

Coverage reports are generated in the terminal. Files below 90% should be prioritized for improvement.

## Unit Tests

Unit tests validate individual components in isolation. They are located **next to the source files** they test.

### Naming Convention

```
src/
├── services/
│   ├── session-manager.ts
│   └── session-manager.spec.ts    # Test file next to source
├── routes/
│   ├── project.ts
│   └── project.spec.ts
└── websocket/
    ├── room-manager.ts
    └── room-manager.spec.ts
```

### Running Unit Tests

```bash
# Run all unit tests with coverage
make test-unit

# Run specific test file
DB_PATH=:memory: ELYSIA_FILES_DIR=/tmp/test bun test src/services/session-manager.spec.ts

# Run tests matching pattern
DB_PATH=:memory: ELYSIA_FILES_DIR=/tmp/test bun test --filter "session"
```

### Test Configuration

Unit tests use an in-memory SQLite database for:
- Clean data for each test run
- Fast execution without external database
- No conflicts between test sessions

Configuration is in `bunfig.toml`:

```toml
[test]
root = "."
ignore = ["nestjs_legacy/**", "symfony_legacy/**", "node_modules/**"]
env = { DB_PATH = ":memory:", ELYSIA_FILES_DIR = "/tmp/exelearning-test" }
```

### Type-Checking Tests

`tsconfig.json` excludes test files. `make typecheck`, which also runs as part of
`make lint` and `make fix`, type-checks them in a second pass with `tsconfig.test.json`
(strict mode, `bun:test` globals). That config covers only the directories listed in its
`include`, and the list grows as each directory's specs are made to compile. A spec in a
covered directory must type-check: type a partial mock narrowly (for example
`as unknown as Deps['queries']`) rather than with `any`.

### Dependency Injection Pattern

**NEVER use `mock.module()`** - it causes test pollution in Bun.

Use the Dependency Injection pattern instead:

```typescript
// Source file: session-manager.ts
export interface SessionManagerDependencies {
    db: Kysely<Database>;
    queries: { findById: typeof findByIdDefault };
}

const defaultDeps: SessionManagerDependencies = {
    db: defaultDb,
    queries: { findById: findByIdDefault },
};

let deps = defaultDeps;

export function configure(newDeps: Partial<SessionManagerDependencies>): void {
    deps = { ...defaultDeps, ...newDeps };
}

export function resetDependencies(): void {
    deps = defaultDeps;
}
```

```typescript
// Test file: session-manager.spec.ts
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { configure, resetDependencies, getSession } from './session-manager';

describe('SessionManager', () => {
    const mockDb = { /* mock implementation */ };
    const mockQueries = {
        findById: async () => ({ id: 1, name: 'test' }),
    };

    beforeEach(() => {
        configure({
            db: mockDb,
            queries: mockQueries,
        });
    });

    afterEach(() => {
        resetDependencies();
    });

    it('should return session by id', async () => {
        const session = await getSession('test-id');
        expect(session).toBeDefined();
    });
});
```

### Test Helpers

Common test utilities are in `test/helpers/`:

```typescript
import { createTestDb, createMockSession } from '../../test/helpers';

describe('MyService', () => {
    it('should work with test db', async () => {
        const db = await createTestDb();
        const session = createMockSession({ projectId: 123 });
        // ...
    });
});
```

## Integration Tests

Integration tests verify multiple services working together. Located in `test/integration/`.

### Running Integration Tests

```bash
make test-integration
```

### Structure

```
test/integration/
├── export/              # Export format tests
│   ├── scorm12-export.integration.spec.ts
│   ├── epub3-export.integration.spec.ts
│   └── html5-export.integration.spec.ts
├── routes/              # API route integration tests
├── websocket/           # WebSocket integration tests
├── fixtures/            # Test data fixtures
└── helpers/             # Integration test helpers
```

### Example Integration Test

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { projectRoutes } from '../../src/routes/project';

describe('Project API Integration', () => {
    let app: Elysia;

    beforeAll(async () => {
        app = new Elysia()
            .use(projectRoutes);
    });

    it('should create and retrieve project', async () => {
        const createRes = await app.handle(
            new Request('http://localhost/api/projects', {
                method: 'POST',
                body: JSON.stringify({ name: 'Test Project' }),
            })
        );
        expect(createRes.status).toBe(201);

        const data = await createRes.json();
        expect(data.uuid).toBeDefined();
    });
});
```

## Frontend Tests

Frontend tests run on **`bun test`** with **happy-dom** for DOM simulation. They are written against
the Vitest API (`vi.fn`, `vi.spyOn`, `vi.useFakeTimers`, `import ... from 'vitest'`), which `bun:test`
provides: no `vitest` package is installed.

### Running Frontend Tests

```bash
# Run all frontend tests, with coverage
make test-frontend

# Run one file, or one test in it
bun run test:frontend public/app/yjs/AssetManager.test.js
bun run test:frontend public/app/yjs/AssetManager.test.js -t "content-addressable"
```

Plain `bun test <file>` does not work for these files: it reads the root `bunfig.toml`, which has no
DOM and ignores `public/`.

### Configuration

`bunfig.frontend.toml` preloads four files and lists what coverage leaves out:

- `test/happy-dom.preload.ts` registers a happy-dom window. It is evaluated once per test file, so a
  file that patches a DOM prototype cannot change the files that run after it. It keeps the
  runtime's `setTimeout`/`setInterval` as globals, as Vitest's happy-dom environment did.
- `test/vitest-compat.preload.ts` adds the Vitest behaviour the specs use that the stable `bun:test`
  lacks: `vi.stubGlobal`, `vi.unstubAllGlobals`, `vi.resetModules`, `vi.waitFor`,
  `vi.advanceTimersByTimeAsync`, `vi.runAllTimersAsync`, `vi.setSystemTime`, automocking for
  `vi.mock(path)` without a factory, `new` on a mock, and the matchers `toHaveBeenCalledBefore`,
  `toHaveBeenCalledAfter` and `toHaveBeenCalledExactlyOnceWith`. Each is installed only while Bun
  has none of its own.
- `test/vi-mock-hoist.preload.ts` runs a spec's top-level `vi.mock()` calls before its imports, as
  Vitest hoists them, so a module that extends or captures a mocked export gets the mock.
- `public/vitest.setup.js` loads jQuery, TinyMCE and Yjs and installs the shared eXe mocks.

The `test:frontend` script passes the config with `--config` and adds `--parallel`, which runs every
file in a fresh global object. Without `--parallel` or `--isolate` the files share one global and fail.

### Differences from Vitest worth knowing

- A failed matcher throws a plain `Error`, not an `AssertionError`.
- `vi.clearAllTimers()` throws unless fake timers are installed; guard it with `vi.isFakeTimers()`.
- `vi.advanceTimersByTimeAsync()` and the other async timer calls let one real event-loop turn pass,
  so anything happy-dom scheduled for itself (an iframe or stylesheet load) can complete inside them.
- Fake timers hold every timer, happy-dom's own included (a `FileReader` waits on one), and freeze
  every clock. `vi.getTimerCount()` counts happy-dom's timers too. Under fake timers, drive a promise
  that waits on happy-dom with `vi.waitFor()`, which moves the fake clock on each retry.
- `expect(promise).rejects` and `.resolves` wait for the promise when they are called. Under fake
  timers, advance the timers first and assert afterwards; attach a `.catch(() => {})` to the pending
  promise in the meantime.
- `.resolves.not.toThrow()` fails: `toThrow` needs a function. Await the promise instead.
- A mock used as a base class (`class X extends MockedBase`) cannot see the subclass: Bun ignores
  `new.target` when `super()` constructs a mock. Mock the base with a real class whose constructor
  calls a `vi.fn()`.
- Coverage reports lines and functions. There is no branch coverage.

### Example Frontend Test

```javascript
// public/app/yjs/AssetManager.test.js
import { describe, it, expect, vi } from 'vitest';

describe('AssetManager', () => {
    it('should generate content-addressable URL', async () => {
        const manager = new AssetManager('project-123');
        const hash = 'abc123...';
        const url = manager.hashToUUID(hash);
        expect(url).toMatch(/^[0-9a-f-]{36}$/);
    });
});
```

## End-to-End Tests

E2E tests use **Playwright** to simulate real browser interactions.

### Running E2E Tests

```bash
# Run all E2E tests
make test-e2e

# Run with Playwright UI
make test-e2e-ui

# Run specific test file
bun x playwright test test/e2e/playwright/specs/login.spec.ts
```

### Structure

```
test/e2e/playwright/
├── specs/               # Test specifications
│   ├── login.spec.ts
│   ├── project.spec.ts
│   └── collaboration.spec.ts
├── pages/               # Page Object Model classes
│   ├── login.page.ts
│   ├── workarea.page.ts
│   └── project-modal.page.ts
├── fixtures/            # Test fixtures and setup
└── helpers/             # E2E helper utilities
```

### Page Object Model

E2E tests follow the Page Object Model pattern:

```typescript
// pages/login.page.ts
export class LoginPage {
    constructor(private page: Page) {}

    async navigate() {
        await this.page.goto('/login');
    }

    async login(email: string, password: string) {
        await this.page.fill('[data-testid="email"]', email);
        await this.page.fill('[data-testid="password"]', password);
        await this.page.click('[data-testid="submit"]');
    }
}
```

```typescript
// specs/login.spec.ts
import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/login.page';

test.describe('Login', () => {
    test('should login successfully', async ({ page }) => {
        const loginPage = new LoginPage(page);
        await loginPage.navigate();
        await loginPage.login('user@exelearning.net', '1234');

        await expect(page).toHaveURL(/\/workarea/);
    });
});
```

### Test Users

Default test users:

| User | Email | Password |
|------|-------|----------|
| User 1 | `user@exelearning.net` | `1234` |
| User 2 | `user2@exelearning.net` | `1234` |

### Collaboration Tests

For real-time collaboration testing, use multiple browser contexts:

```typescript
test('should sync changes between users', async ({ browser }) => {
    const context1 = await browser.newContext();
    const context2 = await browser.newContext();

    const page1 = await context1.newPage();
    const page2 = await context2.newPage();

    // Login as different users
    await loginAs(page1, 'user@exelearning.net', '1234');
    await loginAs(page2, 'user2@exelearning.net', '1234');

    // Open same project
    await openProject(page1, projectId);
    await openProject(page2, projectId);

    // Make changes and verify sync
    await page1.fill('.editor', 'Hello from User 1');
    await expect(page2.locator('.editor')).toContainText('Hello from User 1');
});
```

## Fuzzing

`fuzz/` holds the [Jazzer.js](https://github.com/CodeIntelligenceTesting/jazzer.js) targets built by [OSS-Fuzz](https://github.com/google/oss-fuzz). Each target feeds arbitrary bytes to code that accepts untrusted input:

- `legacy_xml_parser` parses `content.xml` from an uploaded legacy `.elp`.
- `safe_join` checks that `safeJoin` either throws `UnsafePathError` or returns a path inside its base directory.

A rejected parse or `UnsafePathError` is expected. `TypeError`, `RangeError`, a hang, or running out of memory is a bug.

CI bundles the targets with the same script OSS-Fuzz uses, so a moved or renamed import fails on the pull request:

```bash
sh fuzz/build.sh
```

Jazzer.js is not a project dependency. To run a target locally after the bundle step:

```bash
npx @jazzer.js/core fuzz/dist/legacy_xml_parser.fuzz.js
```

## Continuous Integration

All tests run in GitHub Actions on every pull request:

1. **Unit tests** - Must pass with 90%+ coverage
2. **Integration tests** - Must pass
3. **Frontend tests** - Must pass
4. **E2E tests** - Must pass (with retry on flaky tests)
5. **Fuzz targets** - `sh fuzz/build.sh` must succeed

Failing tests block merges to keep the project stable.

## Best Practices

### General

1. **One assertion per test** when possible - makes failures easier to diagnose
2. **Use descriptive test names** - `it('should return 404 when project not found')`
3. **Keep tests independent** - no shared state between tests
4. **Clean up after tests** - use `afterEach` to reset state

### Unit Tests

1. **Use Dependency Injection** - never `mock.module()`
2. **Always call `resetDependencies()`** in `afterEach`
3. **Test edge cases** - null, undefined, empty arrays, errors
4. **Mock external dependencies** - database, file system, network

### Integration Tests

1. **Use real database** - in-memory SQLite for speed
2. **Test the full request/response cycle**
3. **Include error scenarios** - 400, 401, 404, 500

### E2E Tests

1. **Use Page Objects** - encapsulate UI interactions
2. **Avoid `sleep()`** - use Playwright's auto-waiting
3. **Take screenshots on failure** - for debugging
4. **Retry flaky tests** - with `test.retry(2)`

### Coverage

1. **Aim for 90%+ coverage** on all new code
2. **Don't test trivial code** - getters, setters, type definitions
3. **Focus on business logic** - services, utils, complex routes
4. **Test error paths** - not just happy paths

---

## Quick Reference

```bash
# All tests
make test

# Unit tests (src/**/*.spec.ts)
make test-unit

# Integration tests (test/integration/)
make test-integration

# Frontend tests (bun test + happy-dom)
make test-frontend

# E2E tests (Playwright)
make test-e2e
make test-e2e-ui  # With UI

# Coverage report
make test-coverage

# Single file
DB_PATH=:memory: bun test src/path/to/file.spec.ts

# Bundle the OSS-Fuzz targets (does not run them)
sh fuzz/build.sh
```

---

## See Also

- [Architecture Overview](../architecture.md) - System architecture
- [Development Environment](environment.md) - Setup guide
- [Real-Time Collaboration](real-time.md) - WebSocket and Yjs
