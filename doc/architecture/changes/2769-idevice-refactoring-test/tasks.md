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

In this order (chosen on 2026-12-28):

1. Complete `form-builder` so that converting a Form loses nothing (D21):
   - [x] Button to show the answers (D27).
   - [x] Slider: one question at a time (D28).
   - [x] Share of the questions (D29).
   - [x] Time limit (D30).
   - [x] Leave the activity as a `form` if a question or an option is not recognized.
2. - [x] Take the generated files out of Git (D25).
   - [x] Test that fails if an iDevice of the kit is missing from a list of the core (D23).
3. - [x] Create questions with AI in `form-builder` (D31).
4. - [ ] Image gallery with the kit, in a minimal version: image field with alternative text and authorship, several
     images at once, list with thumbnails and older data. With it, measure the repeated code (D24) and test the
     additional libraries (D23).
5. - [ ] Presentation.

Not placed yet: feedback per option (D2).

## Required before publishing the first iDevice of the kit

Only if the proposal is approved:

- [ ] Exporter: write the notice for data of a later version in the page itself, instead of the stored markup (D3).
- [ ] Importer: the server and the CLI convert a Form as the browser does (D21).

## Open questions

- **Section data**: shape of Grading.
- **Text after the activity**: `form` and others have it, and it is always shown, whether or not the learner has
  answered. Either a common setting of every activity, or removed from all of them and converted into a Text iDevice
  after the activity, in the same box. The first keeps an activity in one piece; the second leaves one field less in
  every iDevice. A message shown *on finishing* would be something else, which a Text iDevice cannot do.
- **If the proposal is adopted**: automatic registration from `src/idevices/` (D23, R4), a registry of conversions (D21)
  and, depending on what is measured, the code of the kit shared by every iDevice (D24).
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

- 2026-12-27: grading checked in Moodle (`mod_exescorm` and `mod_exelearning`) and formulas of the ePub in Calibre.
- 2026-12-28: answers to an external review of the proposal recorded: conversion without loss (D21), no manifest (D23),
  repeated code (D24), generated files (D25), one proposal (D26) and tracking left out (D16).
- 2026-12-28: fixes of an independent review of the branch; grading and trying again checked in Moodle as an enrolled
  learner (`mod_exescorm` and `mod_exelearning`).
- 2026-12-28: questions can be created with AI, by copying the request and pasting the answer (D31).
- 2026-12-29: questions generated with AI are marked until the author reviews them (D32), and the author chooses which
  ones have a hint (D33).

## References

- Issue [#2769](https://github.com/exelearning/exelearning/issues/2769).
- [ateeducacion/exelearning#42](https://github.com/ateeducacion/exelearning/pull/42) (type checking).
- #2700 (iDevice edition refactor; input only).
