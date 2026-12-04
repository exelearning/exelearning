---
id: ADR-2632-01
title: "Prepare print formulas during export"
status: Proposed
date: 2026-11-16
tracking_issue: 2632
deciders:
  - "@mnarvaezm"
reviewers: []
related:
  prs: [2632]
  changes: []
  adrs: [ADR-2539-01, ADR-2539-02]
supersedes: []
superseded_by: []
ai_assistance:
  tool: "Claude Code"
  model: "claude-opus-5-5"
---

# ADR-2632-01: Prepare print formulas during export

## Context

The [review of PR #2632](https://github.com/exelearning/exelearning/pull/2632#pullrequestreview-5688836699)
requests that activity-generated formulas be pre-rendered rather than adding MathJax to print packages.
Worksheet adapters sanitize author HTML and may generate new formulas from numeric settings, so rendering
the original page before conversion does not prepare every printed formula.

## Decision

The shared export pipeline converts formula-bearing activities and renders their sanitized bodies to
SVG plus accessible MathML while its injected formula renderer is available. The print package carries
both identity-field layouts and the omission reasons. The document and worksheet exporters consume these
prepared bodies while retaining their existing selection, visibility, heading and appendix numbering rules.
Plain headings remain plain in package metadata and the options UI. The package carries each formula of
those headings rendered on its own, and printing inserts it wherever that formula stands in a printed text
node, never into attributes or executable text, so headings that printing trims or numbers keep it too.

Other components' HTML is pre-rendered as the exported pages are. JSON iDevices without an adapter, such
as the case study, rebuild their markup from their properties when the preview loads, so the formulas of
their rich text are rendered too; otherwise a formula the exported page shows drawn would print as source.
Rich text is recognised as the editor saves it, by its block elements. Every other value stays unchanged:
a label, even with inline markup in it, may be placed in an attribute such as a button's `value`, and the
literal keys shared with the server pre-renderer (`jsonLatexPolicy.ts`) are compared or used verbatim.
Supported activities, including the four recursively rendered JSON types, use their adapters and render
formulas only after conversion and sanitization.

The print runtime neither packages nor loads MathJax. The author's explicit MathJax setting for the
interactive export remains governed by the normal exporter. Printing is never the reason an export fails:
a formula the renderer leaves unrendered (formatting inside it, an unclosed delimiter, no renderer or one
not ready) prints as its LaTeX source, as the exported pages show it, and the export logs a warning. An
activity whose preparation fails is converted at print time, as activities without formulas are.

## Consequences

- A formula-bearing activity's randomly chosen exercise is fixed for that exported package. Document,
  appendix and worksheet views share the same draw. Re-exporting prepares a fresh exercise. Editing data
  and the editor's direct printing flow remain unchanged.
- Activities without formulas continue to be generated when printing. Molecule captures stay at print
  time, using the existing browser capture hook. The package retains each model and a picture placeholder;
  printing resolves it without regenerating formulas or requiring WebGL during export.
  Failed captures retain the existing missing-media notices and omission behavior.
- The package stores prepared bodies instead of a rendering engine, increasing export-time work while
  removing that dependency from printing. Processing remains sequential.
- Worksheet sanitization still rejects author SVG. A stored formula's escaped LaTeX source can be
  recovered and rendered after conversion, without relaxing the SVG boundary.

## Evidence

- `src/shared/export/preparedPrintMath.spec.ts` exercises real rendering, modes, selection, omission
  reporting, source preservation, heading insertion boundaries, trimmed and numbered headings, rich text
  versus labels and literal keys in JSON properties, and exports that keep going when formulas cannot be
  pre-rendered.
- `src/shared/export/prerender/ServerLatexPreRenderer.spec.ts` requires SVG and MathML from the same
  compiled expression.
- `test/e2e/playwright/specs/export-print-button.spec.ts` checks generated fractions, encrypted game
  formulas and metadata in packages without the MathJax tree, a case study printed with its formulas
  drawn and its button label intact, trimmed headings in the three print modes, and every web format
  exporting with formulas the renderer leaves as source.
