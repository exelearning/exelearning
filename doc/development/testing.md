# Testing

This document explains the testing framework used in eXeLearning, including unit, integration, frontend, and end-to-end (E2E) tests.

For runtime profiling of Electron save/export flows, see [profiling.md](./profiling.md).

## Test Structure

Tests are organized by type and location:

| Type | Runner | Location | Command |
|------|--------|----------|---------|
| **Unit** | Bun test | `src/**/*.spec.ts` | `make test-unit` |
| **Integration** | Bun test | `test/integration/` | `make test-integration` |
| **Frontend** | Vitest | `public/app/**/*.spec.js` | `make test-frontend` |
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

Frontend tests use **Vitest** with **happy-dom** for DOM simulation.

### Running Frontend Tests

```bash
# Run all frontend tests
make test-frontend

# Run with UI
bun run test:frontend:ui
```

### Configuration

Frontend tests are configured in `vitest.config.ts`:

```typescript
export default defineConfig({
    test: {
        environment: 'happy-dom',
        include: ['public/app/**/*.spec.js'],
    },
});
```

### Example Frontend Test

```javascript
// public/app/yjs/AssetManager.spec.js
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

### Browsers

`playwright.config.ts` defines four projects. The *E2E Tests* workflow runs them as follows:

| Project | Engine | Pull requests and pushes | Nightly |
|---------|--------|--------------------------|---------|
| `chromium` | Chromium | whole suite | not run |
| `firefox` | Firefox | whole suite | not run |
| `static` | Chromium, against `dist/static` | whole suite | not run |
| `webkit` | WebKit | tests tagged `@smoke` | whole suite |

A manual run of the workflow has a `webkit` input: `smoke` (the default) or `full`.

```bash
bun x playwright install webkit   # once per Playwright version
make test-e2e-webkit-smoke        # the tests tagged @smoke
make test-e2e-webkit              # every spec of the dynamic app
```

#### The smoke subset

The WebKit job of a pull request runs the tests tagged `@smoke`. They are ordinary tests of the suite, tagged where they are defined, so there is no second suite to keep in step:

```typescript
test('should add text iDevice and edit content', { tag: '@smoke' }, async ({ authenticatedPage }) => {
```

The subset covers one or two tests per journey: opening the editor, pages, iDevices, saving and reopening, the page options menu, importing an `.elpx`, the file manager, preview, export, collaboration and the tablet viewport. It is a pull request check, so tag another test only when it covers a journey the subset lacks. The nightly run is where the rest of the suite meets WebKit.

#### What the WebKit project covers

Playwright's WebKit is the engine, not the Safari application:

| Environment | Covered |
|-------------|---------|
| Playwright WebKit on Linux (CI) | yes |
| Playwright WebKit on macOS (local runs) | yes |
| Safari on macOS | partly: same engine family, but another build, network stack and user interface |
| Emulated iPad or iPhone | no project |
| Safari on iOS and iPadOS | no |

It catches what belongs to the engine: JavaScript and Web API support, layout, compositing, IndexedDB, service workers. It does not catch what belongs to Safari or to the device: Intelligent Tracking Prevention, the iPadOS file picker (#2455), real touch input. Those still need a check on the real thing.

#### Session cookies over http

The E2E server runs in production mode, so its session cookie is `Secure`. WebKit never sends a `Secure` cookie over plain http, not even to `localhost`; Chromium and Firefox make an exception for it. The server is not changed for this. `fixtures/auth.fixture.ts` stores the cookies again without the attribute for the `webkit` project, for every context it creates and after every `page.request` call.

Two consequences for a spec:

- Take `test` from `fixtures/auth.fixture.ts`, or `baseTest` from the same file when the spec logs in on its own. A spec that imports `test` from `@playwright/test` and logs in ends up on the login page in WebKit.
- A cookie the server sets on a response to the browser itself, as when an administrator impersonates a user, cannot be recovered that way. Such a test calls `skipWithoutBrowserSetSecureCookies`.

#### Other limits of the WebKit project

What follows is true of Playwright's WebKit, and mostly of Safari as well. A test that runs into one says so where it skips or adapts.

- **Mocked responses in the preview.** The preview is served by a service worker, and in WebKit Playwright cannot intercept the requests of a frame a service worker controls. `page.route()` works for the editor page and is silently bypassed inside the preview. A test that mocks a script for the preview calls `skipWithoutPreviewRouting`.
- **Blobs in IndexedDB.** A Playwright context is a session that does not persist, like a private window, and WebKit refuses to store a `Blob` in IndexedDB there. The resource cache stores blobs, so in such a session it stays empty and the editor fetches themes and libraries again on every load. Store bytes (`ArrayBuffer`, `Uint8Array`) when a test needs IndexedDB to keep them.
- **No HTTP cache between `fetch()` calls** in a context, so a stale cached response cannot be set up.
- **Page errors are noisier.** Playwright reports WebKit's console errors as `pageerror`. That includes a `fetch()` cut short by a navigation ("… due to access control checks") and anything an embedded third-party frame logs. Filter by message or by the origin in the stack, not by ignoring the channel.
- **Listeners in a frame without scripts.** WebKit runs no event listener on a sandboxed frame that lacks `allow-scripts`, even one added from the parent. html2canvas waits for such an event, so the project screenshot is not generated in WebKit (the editor detects this and goes without one).
- **Clipboard, forced colours and printing.** Only Chromium lets a test grant clipboard permissions or emulate forced colours. Firefox and WebKit hold the page while their print dialog is open.
- **macOS only.** As in Safari, Tab stops at text fields and Option+Tab reaches buttons and links. An inline PDF is shown by the system viewer, and Playwright never sees that frame finish loading. WebKit on Linux has neither behaviour.

#### Checking what reaches the screen

A click, `toBeVisible()` and `page.screenshot()` can all pass on an element the user cannot see. In WebKit a screenshot repaints the page without the compositor, so it shows an element whole even when the compositor clips it; that is how the page options menu reached Safari users cut off at the sidebar edge (#2801). `expectFullyComposited(locator)` from `helpers/composited-paint.ts` reads a screencast frame instead, which is what the compositor produced, and fails unless the whole box of the element is on it. It needs no baseline image. Use it for floating elements that leave their container: menus, popovers, tooltips.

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

# Frontend tests (Vitest)
make test-frontend

# E2E tests (Playwright)
make test-e2e
make test-e2e-ui  # With UI
make test-e2e-webkit-smoke  # WebKit, tests tagged @smoke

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
