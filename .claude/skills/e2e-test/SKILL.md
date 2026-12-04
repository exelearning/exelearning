---
name: e2e-test
description: "Write or debug repository Playwright specs, including isolated projects, preview frames and multi-user fixtures."
---

# Skill: E2E Test

> Completion: [verify-change](../verify-change/SKILL.md).

> Parent: [AGENTS.md](../../../AGENTS.md) | Related: [frontend-module](../frontend-module/SKILL.md)

## When to Use

Writing or modifying Playwright E2E tests.

## Key Files

- `test/e2e/playwright/specs/*.spec.ts` — test specs
- `test/e2e/playwright/helpers/workarea-helpers.ts` — primary helpers
- `test/e2e/playwright/helpers/` — domain helpers (navigation, editor, file-manager, content, sync, undo-redo)
- `test/e2e/playwright/fixtures/` — test fixtures (includes `collaboration.fixture` for multi-user)
- `test/fixtures/` — sample ELP files and XML
- `playwright.config.ts` — config (chromium/firefox/webkit/static projects, port 3001 dynamic / 3002 static)

## Credentials

```
Email: user@exelearning.net
Password: 1234
```

## Key Helpers (`workarea-helpers.ts`)

```typescript
import {
    waitForAppReady, openElpFile, saveProject,
    openPreviewPanel, closePreviewPanel, getPreviewFrame,
    navigateToPageByTitle, selectFirstPage,
    addIdevice, editIdevice, saveIdevice, deleteIdevice,
    verifyIdeviceInEditor, verifyInPreview, getIdeviceFromYjs,
    handleCloseWithoutSavingModal, expandIdeviceCategory,
} from '../helpers/workarea-helpers';
```

## Common Workflows

```typescript
// Server mode only: create an isolated project (static specs use their local/import helpers)
const response = await page.request.post('/api/project/create-quick', { data: { title: 'Test' } });
const { uuid } = await response.json();
await page.goto(`/workarea?project=${uuid}`);
await waitForAppReady(page);

// Add iDevice and verify
await selectFirstPage(page);
await addIdevice(page, 'text');

// Preview
await openPreviewPanel(page);
const frame = await getPreviewFrame(page);
await frame.locator('article').first().waitFor({ timeout: 10000 });
```

### Multi-User (Collaboration) Tests

Reuse `collaboration.fixture` and `waitForYjsSync` from the existing multi-user specs. Each user needs a
separate authenticated browser context. Do not hand-roll another login/context helper or rely on shared
cookies. Use `skipInStaticMode` for server-only collaboration, preserving the existing justified skip.

### Verify Both UI and Backend State

After testing an authorization rejection, verify the resource still exists server-side:

```typescript
// UI says 403
expect(deleteResponse.status()).toBe(403);
// Backend confirms resource is untouched
const projectAfter = await page.request.get(`/api/projects/uuid/${uuid}`);
expect(projectAfter.status()).toBe(200);
```

## Commands

```bash
bun x --bun playwright test --project=chromium test/e2e/playwright/specs/my-test.spec.ts   # Single spec
make build-static && bun x --bun playwright test --project=static specs/my-test.spec.ts     # Static build
make test-e2e                                                                          # All E2E
make test-e2e-webkit-smoke                                                             # WebKit, tests tagged @smoke
make test-e2e-webkit                                                                   # WebKit, every dynamic spec
make fix                                                                               # Lint
```

CI runs chromium, firefox and static in full on every pull request, WebKit only for the tests tagged
`@smoke`, and the whole WebKit suite nightly. See the Browsers section of `doc/development/testing.md`.

## Gotchas

- **NEVER `waitForTimeout()` for async** — use deterministic waits (`waitForFunction`, `waitFor`, `waitForSelector`). Acceptable: brief 200-500ms pauses for CSS animations only.
- **Always use helpers** from `workarea-helpers.ts` — reinventing selectors leads to brittle tests.
- **One project per test** — create via API (`/api/project/create-quick`) in server mode; reuse static specs' local/import setup in static mode, which has no API server.
- **Validate UI state AND system state** — don't just check what the user sees. Also verify Yjs metadata, API responses, and database state where relevant.
- **Collaboration tests need `collaboration.fixture`** — and must use `skipInStaticMode` since static mode has no server.
- **Library loading must work** — tests should NOT accept 404 errors. All MathJax/library resources must resolve correctly.
- **Take `test` from `fixtures/auth.fixture.ts`** — or `baseTest` from the same file when the spec logs in on its own. WebKit withholds the server's `Secure` session cookie over http; the fixture handles that, `@playwright/test`'s own `test` does not.
- **`@smoke` is a pull request check** — tag a test (`{ tag: '@smoke' }`) only for a journey the subset lacks. Everything else meets WebKit in the nightly run.
- **A screenshot does not prove an element is on screen** — WebKit takes it without the compositor. For a floating element that leaves its container, use `expectFullyComposited(locator)` from `helpers/composited-paint.ts`.

### Debugging Failures

```typescript
const debugInfo = await iframe.locator('body').evaluate(body => ({
    elementCount: body.querySelectorAll('.target').length,
    htmlSnippet: body.innerHTML.substring(0, 500),
}));
console.log('Debug:', JSON.stringify(debugInfo, null, 2));
```

## Done When

- [ ] Test creates its own project (isolation)
- [ ] Uses helpers from `workarea-helpers.ts`
- [ ] No `waitForTimeout()` for async operations
- [ ] Validates both UI and backend state
- [ ] Passes: `bun x --bun playwright test --project=chromium <file>`
- [ ] `make fix` passes clean
