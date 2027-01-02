---
id: ADR-2966-01
title: "Keep asset names literal in content.xml and percent-encode them only in URLs"
status: Proposed
date: 2026-12-29
tracking_issue: 2966
deciders:
  - "eXeLearning maintainers"
reviewers: []
related:
  prs: [2984]
  changes: ["2966-exported-asset-paths"]
  adrs: []
supersedes: []
superseded_by: []
ai_assistance:
  tool: "Codex, Claude Code"
  model: "GPT-6, claude-opus-5-6"
---

# ADR-2966-01: Keep asset names literal in content.xml and percent-encode them only in URLs

## Context

Files whose name has `#`, `%`, `?`, `"` or text such as `&copy;` show in the editor but were missing in the
preview and in every export (#2966). An export writes the name of a file in three kinds of places, and each of
them reads it in its own way:

| Place | How it reads `photo#1.png` |
|---|---|
| ZIP entry, preview file map | A name |
| HTML, XHTML and package manifests | A URL: the file `photo` and the fragment `1.png` |
| `content.xml` | The text after `{{context_path}}/`, which the importer looks for in the ZIP |

`BaseExporter.addFilenamesToAssetUrls()` wrote the name as it is in all of them
(`src/shared/export/exporters/BaseExporter.ts` @ `8c01423ad`).

## Problem

How should an export write the name of an asset so that the pages find the file, the project finds it again when
it is reopened, and the versions that people already have still open the package?

## Decision drivers

- No file may be lost, or replaced by another one, without notice. `Live Well.png` and `Live%20Well.png` can be
  in the same project.
- Not everybody updates at the same time: a package made now has to open in the released versions.
- Packages made by the released versions have to open as before.
- Other tools read and write `content.xml` too (`doc/elpx-format/`).

## Options considered

### Option 1: Names in content.xml, URLs in the pages

Each export converts the stored pages twice: with URLs for the pages and with names for `content.xml`.

- Pro: `content.xml` does not change for the names that already worked, such as those with spaces or accents.
- Pro: there is nothing to declare, so no reader has to know about a new field.
- Con: the text alone does not tell where a name ends (`guide#1.pdf#page=2`). The reader needs the list of files.
- Con: the pages are converted twice.

### Option 2: URLs in content.xml, declared with a marker

- Pro: one conversion for everything, and no doubt for the readers that know the marker.
- Con: the released versions do not know it and do not decode names. They would lose every file with a space or
  an accent in its name, and those files work today.

### Option 3: URLs in content.xml without a marker

- Con: the same loss in the released versions.
- Con: `Live%20Well.png` could be either of two files, and the wrong one would show without any warning.

### Option 4: Rename the files

- Pro: every place reads the new names in the same way.
- Con: authors and students would download files with other names, and two names could become the same one.

## Evidence

- No released version decodes the names in `content.xml`: `convertContextPathToAssetRefs()` compares them as they
  are from `v4.0.0` to `v4.0.6`, both in `public/app/yjs/AssetManager.js` and in
  `src/shared/import/FileSystemAssetHandler.ts`.
- `?` and `#` end the path of a URL and `%` starts an encoded byte
  ([URL Standard](https://url.spec.whatwg.org/#path-state)).
- `src/shared/export/special-char-filenames.spec.ts` follows every link of every format to its file and reopens
  each package with the real importer. The project in it has pairs of names that could be mistaken for each other.
- Converting 3,000 references takes some tens of milliseconds in each direction, and the time grows with their
  number.

## Decision

We will use Option 1.

- ZIP entries, the preview file map and `content.xml` hold the path of an asset as it is.
- Pages hold it as a URL, with each segment percent-encoded (`encodeUrlPath()` in
  `src/shared/export/utils/urlPath.ts`), and so does the EPUB package document. The SCORM and IMS manifests
  encode only `%`, `#`, `?` and what XML cannot hold, because platforms already find the other names.
- In `content.xml`, some paths are written with every byte percent-encoded, letters included
  (`writeAssetPath()`): `a"b.png` becomes `%61%22%62%2E%70%6E%67`. They are the paths that the text around them
  could not hold (quotes, angle brackets, backslashes, control characters and line separators), and the ones
  that would be read as another file of the project together with the text that follows.
- If another file has that exact encoded spelling, the encoded path starts with a current-directory segment
  (`./%61%22%62%2E%70%6E%67`). The literal attachment keeps its original spelling. Readers remove the extra
  segment only when decoding a path. ZIP names and the URLs in the pages stay the same.
- Readers take the longest path of the package that starts the text after `{{context_path}}/`, first as it is and
  then percent-encoded, and keep whatever follows it, such as `#page=2`. In an attribute that holds a URL, and in
  the browser also in a JSON value, only a query or a fragment can follow it. Any other text belongs to the name of
  a file that the package lacks: `photo.png (1).png` is not `photo.png`.
- Readers also find the files that released versions wrote without the folder that their name repeats:
  `Unit 1/Unit 1 map.png` was written `Unit 1 map.png`.
- `<iconName>` keeps the id of a custom icon, which is what the released versions understand. The new block
  property `iconAsset` holds the path of its file, because a repeated file gets another id when it is reopened.

## Consequences

### Positive

- Files with these names work in the preview and in every format, and are still there after reopening.
- The released versions open the new packages and find the same files as in their own `.elpx` files. They ignore
  `iconAsset`.
- Packages from other tools that percent-encode the names are read too.

### Negative

- The released versions do not find the files written with every byte encoded. They could not export a project
  with quotes in a file name either.
- The released versions miss more files in the new SCORM and EPUB packages than in their own ones. These packages
  held the ids that the assets have in the project. Now they hold paths, and the released versions read them as
  they read the `.elpx` files: they do not find a name with an apostrophe, nor one with more text before the
  closing quote, such as `guide.pdf#page=2` or `url(photo.png)`. We accept it because the ids only work in the
  browser, and not for all the copies of a repeated file.
- The rule that finds the end of a name is written twice, in TypeScript and in the JavaScript of the editor.
- Windows cannot write files such as `what?.png` or `a"b.png`. There, as before, a package that has one cannot be
  extracted in full, and the desktop application cannot export the project to a folder.

### Neutral

- The `content.xml` of every format refers to the files in the same way.

## Risks

- A package from another tool can hold both `a b.png` and `a%20b.png` and refer to the first one with a URL. The
  reader takes the literal name, as every version has done.

## Validation

- `src/shared/export/utils/urlPath.spec.ts` covers how paths are written and read. A test in
  `public/app/yjs/AssetManager.test.js` checks that both readers give the same result.
- `test/e2e/playwright/specs/special-char-filenames.spec.ts` checks the preview, the exported pages and the
  reopened project in real browsers.
- The [acceptance scenarios](../changes/2966-exported-asset-paths/spec.md) list what has to keep working.

## Follow-up work

None.

## References

- [Issue #2966](https://github.com/exelearning/exelearning/issues/2966)
- [Asset references in ELPX packages](../../elpx-format/assets.md)
- [URL Standard](https://url.spec.whatwg.org/)
