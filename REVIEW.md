# Review instructions

Rules for pull request review only. Project context, commands and conventions live in
[AGENTS.md](AGENTS.md), which reviews also read; this file does not repeat them.

## What Important means here

Reserve Important for changes that break behavior for authors or learners, lose or corrupt project
data, or weaken a security or authorization boundary. Treat these as Important:

- The public read-only view (`/view/:publicViewId`) or the preview served same-origin, or its sandbox
  weakened: `allow-same-origin`, a missing `Content-Security-Policy: sandbox`, or author HTML/JS
  reaching the editor origin.
- A route, WebSocket room or `/api/v1/*` endpoint that reads or writes a project without checking the
  caller's access to that project.
- A user-derived path that reaches the filesystem without validation, or an asset path built by hand
  instead of through `src/services/file-helper.ts`.
- SQL that only works on one of SQLite, PostgreSQL or MySQL/MariaDB, or a migration that is not
  registered or cannot run on all three.
- Bun-only APIs (`Bun.*`, `bun:*`) imported into code that ships to the browser or the static build.
- A change that stops a legacy `.elp`/`.elpx` from importing, or drops iDevice data on an
  edition → save → reload → export round-trip.
- Server-held long-lived Y.Docs, or edits that bypass the browser Y.Doc as the source of truth.
- Edits under `translations/**` in a code PR.
- `mock.module()` added to a Bun test.
- Object methods in `public/files/perm/idevices/**` rewritten as arrow functions, or parameters
  dropped from them (breaks `this` in the iDevice edition lifecycle).
- A test skipped or disabled without an issue link, or a timeout raised to make a test pass.

Style, naming and refactoring suggestions are Nit at most.

## Always check

- New `src/**/*.ts` ships with a colocated `*.spec.ts`; new `public/app/**/*.js` with a colocated
  `*.test.js`; a new user-visible flow with a Playwright spec.
- Observers, timers, event listeners and Yjs subscriptions added in a change are cleaned up on
  teardown.
- New GUI strings use `_()`, content strings `c_()`, and Nunjucks strings `| trans`.
- Shared import/export code under `src/shared/` runs in both the browser and the server.
- A new workarea modal is listed in the static bundle's modal files.

## Do not report

- Anything CI already enforces: Biome lint and formatting, `tsc` type errors, coverage thresholds,
  skill copy parity.
- Vendored third-party code: `public/libs/**`, `public/app/common/scorm/scorm12/vendor/**` and any
  `*.min.js`.
- `bun.lock`.
- Export fixtures under `test/fixtures/**`.
- `.claude/skills/**`, which mirrors `.agents/skills/**`; review the canonical copy.
- Formatting of legacy files in `public/app/**`, which Biome lints but does not format.

## Cap the nits

Report at most five Nits per review.
