---
tracking_issue: 2769
title: "iDevice refactoring test — tasks"
date: 2026-11-17
authors:
  - "@ignaciogros"
ai_assistance:
  tool: "Claude Code"
  model: "claude-opus-5-5"
---

# iDevice refactoring test — tasks

Development plan for branch `feature/idevice-refactoring-test`. Starting choices (not final) are in [design.md](design.md) and
findings in [research.md](research.md). Update this file as work lands.

## Next steps

1. Review the adjusted version (D9–D11, D13, D14) in the application.
2. Grading: wrap the existing shared SCORM code with types.
3. Done except the feedback per option: rich text (D18): the editor in the instructions and, optional,
   in statement and feedback; feedback per option (D2).
4. Try the SCORM packages in a real LMS and the ePub in real readers. The exports are checked by
   `form-builder-export.spec.ts`.

## Required before publishing the first iDevice of the kit

Only if the proposal is approved:

- [ ] Exporter: write the notice for data of a later version in the page itself, instead of the stored markup (D3).

## Open questions

- **Section data**: shape of Grading.
- **Registration lists (R4)**: `form-builder` is in the hard-coded list of the exporter; derive it from `config.xml`?
- **Style guide page**: location and format (components phase).
- **`customField`**: the way out for what the catalogue does not cover needs explaining before it is used.

## Plan

### Phase 0 — Groundwork

- [x] Starting choices for the pilot, data scope, sections, location and type checking (design D1–D8).
- [x] Record findings (research R1–R9).
- [ ] Report R7 (2.9 Multichoice import data loss) as a separate issue.
- [ ] Wait for ateeducacion/exelearning#42 in `main`, then rebase the branch.

### Phase 1 — Contract

- [x] Edition and runtime interfaces (runtime render, mount).
- [x] Versioned data envelope and upgrade mechanism.
- [x] Section contract (typed data, editor, validation) and default layout (tabs).
- [x] Bridge to the classic `IdeviceNode` lifecycle and `this.$lifecycle`.
- [x] Unit tests for the contract and the bridge.

### Phase 2 — Shared sections

- [x] Instructions, with the full editor (still inside the iDevice).
- [ ] Grading (including score registration in the export).
- [ ] Custom texts (done, still inside the iDevice).
- [ ] Tests: data round-trip, validation, defaults.

### Phase 3 — Shared components

- [x] Editor part: tabs, buttons, labelled fields, feedback messages, list editor (add, delete, reorder).
- [x] Runtime part: buttons, feedback messages, question rendering.
- [x] Build fails if the export bundle imports editor code.
- [ ] Accessibility and localization.

### Phase 4 — `form-builder` iDevice

- [x] Data model v1 and single-choice question type.
- [x] Second question type, multiple choice, chosen in each question (D1).
- [x] Edition (Questions and Behaviour options sections, instructions and custom texts).
- [ ] Export: render, behaviour, feedback and score on screen done; registering the score pending.
- [x] Generic build script (`scripts/build-idevices.ts`); bundles in `public/files/perm/idevices/base/form-builder/`.
- [x] Registration (`config.xml`, exporter list).
- [x] E2E: create → edit → save → reload → preview → every export, also from the static build.

### Phase 5 — Visual design and style guide

- [ ] Apply the component designs (provided separately by the user, used only from this phase).
- [ ] Style guide page with live examples.
- [ ] At the end: development and customization guide, possibly as a section of the styles documentation
  (`doc/development/styles.md`): the `--exe-activity-*` variables, the common classes and examples
  (blue buttons, `--exe-activity-radius: 0`). Styles are not changed in this work: everything stays in the iDevices.

### Phase 6 — Evaluation

- [ ] Developer effort compared with a classic iDevice.
- [ ] Bundle size and runtime constraints of the export.
- [ ] What the contract and components could not cover.
- [ ] Recommendation (adopt, adjust or discard) and possible migration order.
- [ ] Set the design status to `implemented` or `abandoned`; write an ADR only if adopted.

## Progress

- 2026-11-17: issue #2769 opened, branch created, starting choices D1–D8 recorded.
- 2026-12-21: first version of the kit and of `form-builder` working in the application (D9–D12).
- 2026-12-22: first design review applied: errors without moving fields, Bootstrap alerts, Feather icons, folding
  list with drag and drop, centred width, `overflow: clip` in focused edition (D13, D14).

- 2026-12-27: exports checked (HTML5, single page, IMS, SCORM 1.2 and 2004, ePub), from the server and the static
  build. ePub pages are XHTML: markup inserted while the activity runs must be valid XML (`<br />`, `<img … />`).
  Fixed in the kit and in `showEvaluationIcon` (`common.js`), which failed in every iDevice with progress report.
  Found and left as it was: `Scorm2004Exporter` does not add the eXeLearning logo to the package.

## References

- Issue [#2769](https://github.com/exelearning/exelearning/issues/2769).
- [ateeducacion/exelearning#42](https://github.com/ateeducacion/exelearning/pull/42) (type checking).
- #2700 (iDevice edition refactor; input only).
