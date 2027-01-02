---
tracking_issue: 2966
title: "Exported asset paths"
status: in-review
date: 2026-12-29
authors:
  - "Codex"
  - "Claude Code"
reviewers: []
implementation_prs: [2984]
related_adrs: ["ADR-2966-01"]
supersedes: []
superseded_by: []
ai_assistance:
  tool: "Codex, Claude Code"
  model: "GPT-6, claude-opus-5-6"
---

# Exported asset paths — specification

## Requirements

1. Every reference in the preview, the exported pages and the package manifests must lead to the file that the
   editor shows, whatever its name is.
2. Reopening a package must find the same file for each reference, including block icons and files that only
   appear in nested iDevice properties. [ADR-2966-01](../../adr/ADR-2966-01-keep-asset-names-literal-in-content-xml.md)
   defines how `content.xml` names the files.
3. A link must keep what follows the name of the file, such as `#page=2`.
4. Packages made by released versions must open with the same files as before.
5. The project downloaded from an exported website must have the original files, with their names.

## Scenarios

- **Names that could be mistaken for each other.** Given `Live Well.png` and `Live%20Well.png`, and `photo#1.png`
  and `photo%231.png`, when the project is previewed, exported or reopened, then each reference shows its own image.
- **The same name in two folders.** Given a different `cover.png` in `Unit 1` and in `Unit 2`, then each page shows
  the one that it uses.
- **Quotes in a name.** Given `a"b.png` in the properties of an iDevice, then the preview and the exports work and
  show the image.
- **PDF files.** Given a link to page 2 of `guide#1.pdf` and another one to `100% guide.pdf`, when they are opened
  from the preview, with or without Service Worker, then the first one shows page 2 and the second one shows its name.
- **Custom icons.** Given a block whose icon is a file of the project, or a second copy of one, when the package is
  reopened, then the block keeps its icon.
- **A package from a released version.** Given a project exported with `Live%20Well.png`, when it is opened, saved
  and reopened, then it shows the same image.

## Acceptance criteria

- [x] Preview, website, single page, SCORM 1.2, SCORM 2004, IMS and EPUB resolve all references.
- [x] Reopening a package finds the original files, including names with quotes, question marks and text that looks
      like an HTML entity.
- [x] The project downloaded from the website contains the original files.
