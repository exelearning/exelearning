---
tracking_issue: 2769
title: "iDevice refactoring test — design"
status: draft
date: 2026-11-17
authors:
  - "@ignaciogros"
reviewers: []
implementation_prs: []
related_adrs: []
supersedes: []
superseded_by: []
ai_assistance:
  tool: "Claude Code"
  model: "claude-opus-5-5"
---

# iDevice refactoring test — design

Working design for the pilot described in [#2769](https://github.com/exelearning/exelearning/issues/2769):
an example iDevice written in TypeScript (edition and export) that defines the iDevice contract, the first
shared sections and components, and the evidence needed to adopt, adjust or discard the approach.

This document records the starting choices made so far and why. None of them is final: the tests in this
branch are what will confirm, adjust or discard them. Findings that support them are in
[research.md](research.md); the development plan and the open questions are in [tasks.md](tasks.md).

## Working method

- **Bottom-up**: contract and data first, then shared sections and components, then visual design.
  Decoration comes later and in small steps, but is not neglected.
- **No reference model.** Existing iDevices and open pull requests (including #2700) are inputs to evaluate,
  not targets to reproduce. Each choice states the need it answers.
- Choices are made one at a time and recorded here before code depends on them, and are revisited whenever
  the tests show a better option.

## Starting choices

### D1. The pilot is a question builder with typed questions

- iDevice id `form-builder`, title "Form builder".
- It contains a list of questions of two types: **single choice** and, since 2026-12-27, **multiple choice**.
- **Why:** the most reusable unit across iDevices is the *question type* (single choice, true/false, fill in
  the blanks, dropdown…), currently reimplemented by `form`, `quick-questions`, `trueorfalse`,
  `adaptative-quiz` and others. A standalone single-choice iDevice would not exercise that second contract
  level, nor composition (an iDevice made of typed parts), and would duplicate `form` for users.
- `form` cannot be reused as is (inline HTML, 3,351 + 2,004 lines). Its data can be converted later; ids do
  not need to match.

- Goal if the proposal is approved, not a requirement of the pilot: that `form-builder` replaces `form`, which needs a
  complete review anyway. It would take rich text (D18), the missing types (true/false, fill in the blanks, dropdown),
  a review of its other options (such as time and score per question) and a converter that loses nothing. Existing
  projects must still open, and the 2.9 import, which creates `form` activities, would change too.

- Types are registered in the kit (`questions/`): each one gives its data, its editor and its behaviour in the export,
  in three lists so that the export carries no editor code. Every question stores its `type`; without one it is of the
  first type. Every type has a statement in `text`.
- Multiple choice is the second type because it defines what the contract lacked (choosing the type, mixing types,
  sharing pieces between them) without inventing a type that `form` does not have. It is corrected as in `form`: right
  with every right option marked and no other. What both types share is in `questions/choice/`; each one only adds how
  it stores the right answer. It does not prove the contract with a very different question: fill in the blanks would,
  and needs rich text first (D18), because `form` keeps the blanks in the HTML of the statement.
- The author chooses the type in each question, with a select, shown only when there is more than one. Changing it
  keeps what both types have (`from`), and at least the statement. A new question is of the type of the last one.
- Saving reads the data as opening does (`normalizeForStorage`), so nothing is stored that would not be read.

### D2. Single-choice data model: superset of 2.9 Multichoice and `form`

- Optional feedback per option (as in eXeLearning 2.9 `MultichoiceIdevice`).
- Optional question-level feedback for right and wrong answers (as in `form`), shown when the chosen option
  has no feedback of its own.
- Optional hint (`hint` in 2.9, `suggestion` in `form`).
- Option text is **plain text** in version 1.
- **Why:** converting from either source must lose nothing. Plain text is the smallest safe start and matches
  what the 2.9 import already produces.

### D3. Stored data is versioned and upgraded on load

- Every stored payload carries a version. Upgrade functions turn older versions into the current one when a
  project is opened.
- **Why:** the model must be able to grow (for example plain text → HTML options, which is lossless) without
  breaking saved projects. Going from rich to plain text would be lossy, so growth goes from simple to rich.
- Older data always opens (chosen on 2026-12-23): an activity made with one version can be edited in every later one,
  whatever they add. New fields have a default value that keeps the activity as it was, and `samples/` keeps data of
  each published version, which a spec opens, saves and shows.
- Later data does not have to (same date): there is no backward compatibility. When the stored version is later than
  the one of the code, or a question is of an unknown type, the form is replaced by a notice that asks to update
  eXeLearning. Nothing can be saved, so nothing is lost. The version goes up with any change that an earlier version
  would lose when saving.
  - In the page and in the export, the activity stays in its place, replaced by a notice. The export carries the markup
    saved by the later version, so the notice is also put there when the activity starts (`renderBehaviour`).
  - The text of that notice travels in the data (`defaultTexts.unsupported`), in the language of the content, because
    the export cannot translate. English when it is missing.
  - Known limit, accepted for this test: the exported page carries the markup of the later version until JavaScript
    replaces it. Without JavaScript (many ePub readers) the notice is not seen. The exporter should write the notice
    instead of that markup, without changing the data in the `.elpx`; it needs to know which data version each iDevice
    admits. It changes the core, so it is done only if the proposal is approved, and before the first iDevice of the
    kit is published: versions released without it cannot be corrected later.
  - Discarded: a read-only view with the scripts inside the `.elpx`. It would run code from someone else's file in the
    session of the user.
- Reading is deterministic: the same stored data always gives the same result, because the export reads it twice
  (to draw the HTML and to start the activity) and the editor may read it again.
- Ids. An item keeps one id for its whole life, whatever its position:
  - It is given once, when the item is created (`newId` in the editor) or first written (an import, a converter,
    the API, generated content), and stored then. It is never made up while drawing.
  - Stored ids are read with `asId`: letters, digits, `_` and `-`, up to 64; numbers become text; anything else
    counts as missing, so that paths (`questions.q1.text`), HTML ids and radio names stay unambiguous.
  - Lists are read with `parseList`: only objects, and an item without an id or repeating one gets one from its
    position (`q1`, `o2`, `q1-2`…) through `withUniqueIds`, never one already taken. That id is a safety net for
    old or external data and depends on the position until the data is stored: moving or inserting items in that
    data before storing it would move the ids to other items. Within the editor it is safe: the ids are given
    when it opens, travel with each item when it moves, and are stored with the first save.
  - Anything that writes data outside the editor stores it through `normalizeForStorage`, with the completion
    the editor uses when saving (`completeFormBuilder`), so ids and default texts are stored at once.
  - Data that points to an item (the right answer) must give that item its id: an answer never points to an id
    given while reading.
- Later, for several people editing one iDevice at once through Yjs (not needed while an iDevice is locked and
  stored whole):
  - Ids are mandatory before data enters the shared document: a one-time migration of old data, by one writer.
    Two clients reading the same stored data give the same ids, so an accidental double migration agrees.
  - Items are kept by id in the shared state (one map per item), and state of the interface (folded items) by id.
  - Ids unique across the whole project once items can be copied between iDevices: `newId` changes to
    `crypto.getRandomValues` (not `crypto.randomUUID`, which needs a secure context); old ids stay valid. Today
    8 random characters are enough: about 2·10⁻⁹ chance of a clash with 100 items.
  - Undo through `Y.UndoManager`, not by putting a removed object back at its old index.

### D4. Sections are the shared unit; tabs are a default layout

- A **section** is the shared unit: typed data, its editor and its behaviour in the export.
- A default layout says which tab holds each section and in which order. An iDevice uses it unless it
  overrides it, and may add its own tabs.
- Not every iDevice uses every shared section; some may use none.
- **Why:** it separates what a section does (contract and data, testable) from where it is shown
  (presentation). The default layout keeps iDevices consistent without forcing any of them.

### D5. Sections of the pilot

In this order (see D15):

| Section | Kind | Contents |
| --- | --- | --- |
| Questions | own | Question list: add, delete, reorder; each question typed (single choice only) |
| Instructions | shared | Rich text read by the learner before starting |
| Settings | shared tab | Groups: Order (shuffle questions and options), Answers (when they are corrected, retry) |
| Grading | shared | SCORM score, progress report and minimum score to pass (see D16) |
| Texts | shared, secondary | Every text the learner reads, in columns; grading texts folded (see D17) |

Out of this test: access codes, score-percentage messages, and importing, exporting or generating questions
with AI. The section model must admit them later without changing the contract.

The three shared sections cover distinct cases: one with a rich-text editor, one with logic in the export
(the score) and one that only some iDevices use.

### D6. Code location

- Shared kit: `src/shared/idevice/`.
- iDevice source: `src/idevices/form-builder/`.
- The build writes the bundles to `public/files/perm/idevices/base/form-builder/`, next to its `config.xml`
  and CSS.
- **Why:** the new code gets the same gates as the rest of the TypeScript (Biome check and format, Bun tests,
  90% coverage), and import/export code in `src/shared/` can use the iDevice data types, so a converter from
  2.9 or `form` is checked by the compiler.
- Moving the source into the iDevice folder later is possible and cheap: stored data does not depend on it.
  It would need a `biome.json` include limited to `*/src/**/*.ts`, a test runner for `public/**` (Vitest, 80%
  threshold) or a Bun exception, and new build and import paths.

### D7. Type checking

- Relies on [ateeducacion/exelearning#42](https://github.com/ateeducacion/exelearning/pull/42), expected in
  `main` soon: strict `tsconfig.json` and `make typecheck` (`tsc --noEmit`) inside `make fix` and `make lint`.
  With no `include` list, every `.ts` in the repository is checked; `*.spec.ts` files are not.
- No separate `tsconfig` for this test.

### D8. Visibility

- No hiding: this is a development branch seen only by developers.

### D9. Errors are shown in the form and block saving

- Only what is required is an error: a missing statement, an empty option, no option marked as correct. An empty
  optional field is a possibility, never something missing, and is not marked.
- Saving is always available. With errors nothing is saved and nothing is lost: the editor stays open, a summary links
  to each field, the fields are marked and the focus goes to the first one. No dialog and no drafts.
- An error appears when its field is left or on saving, so something just added is never born in red.
- Required fields carry a coloured asterisk from the start, explained once at the top of the section ("Required
  field"); assistive technology gets `aria-required`.
- A missing value is shown as a red border and an icon on the left, inside the field, so nothing moves. Its message
  ("Option A is empty.") is read by assistive technology and listed in the summary, but not shown under the field:
  colour alone would fail WCAG 1.4.1, and 3.3.1 asks for the error in text, which the summary gives.
- A visible message only where the field does not explain itself (no option marked as correct, no question). It
  takes the place of the help text, in the same line, so nothing moves either.
- Summary and notices are Bootstrap alerts (`alert alert-danger`, `alert alert-info`) with a class of the kit,
  `exe-kit-alert`, to tell them apart and restyle them. No close button: a notice goes away with the next change.
- "With data / without data" is a different, neutral state that an iDevice may use when it helps (the letters of a word
  wheel), not part of every form.
- `IdeviceNode` asks the edition through an optional method, `validateBeforeSave()`, before it releases the editing
  lock. Editions without it behave as before.

### D10. Sections are shown as tabs

- A side panel was considered. With a 1280 px window the form gets 776 px, too little for two columns.
- Save, discard and delete belong to the toolbar of the application; the form does not repeat them.
- The number of tabs depends on the iDevice: a form with a single section shows no tabs, and there may be more than
  four. The main tab is named by each iDevice after what it holds (questions, words, cards…), as `config.titles` does
  in #2700.
- The form is centred, with its width in one variable, `--kit-width` (1000 px).

### D11. One look for each component

- Consistent with the application (colour, typeface, icons), different from the classic forms. Each component has a
  single form in the edition, and a single form in the export, where a style can override it with CSS variables
  (`--exe-activity-*`) or its own rules.
- The styles that activities share for learners are in one block at the end of `public/style/workarea/base.css`, which
  the editor and every export load once per page, before the iDevices and the theme. What a single iDevice needs goes
  in its own `export.css`. Before, the build copied the shared part into each iDevice. Every page now carries it (about
  6 KB), with or without activities of the kit.
- What the catalogue does not cover is drawn by the iDevice inside `customField`, which still provides its label, help,
  error and focus.
- Notices are of two kinds. With a box, Bootstrap alerts (`exe-activity-alert`): the result of an answer. In the line of
  a text, `exe-activity-note` with `is-success` or `is-danger`: whether the minimum score is reached. These have no
  background of their own, so their colour (`--exe-activity-success`, `-danger`) is mixed with the one of the text and is
  read in light and dark styles. The words always say it too, so nothing depends on the colour.
- What only informs (state in the report, minimum score, whether the score is saved) is `exe-activity-note is-muted`: the
  size of the text and a softer colour. Not Bootstrap's `text-muted`: it is deprecated, its grey is fixed and it is
  `!important`, so it would not suit dark styles and no style could change it.
- The score, like the time, has its figure in bold and in its own element (`exe-activity-score-label`, `-value`, `-rest`).
- The score is plain text, in the row of the last buttons and after them. A box was discarded: next to the results of the
  questions there would be too many bars. In the page it goes before the buttons, so a screen reader reads it first and
  the next Tab goes to them.
- Light and clean: thin borders still at 3:1 against white (WCAG 1.4.11), no character glyphs (arrows, `+`, `✓`,
  `✕`), no close buttons that are not needed. References: [Components for Learning](https://componentsforlearning.org/),
  and H5P and Google Forms in case of doubt.
- Icons are the Feather icons of the workarea (`public/style/workarea/images/icons/`), drawn inline in
  `editor/icons.ts` so that they take the colour of the text: Move up/down, duplicate and delete match the block and
  iDevice actions.
- Learner results are Bootstrap alerts too (`alert alert-success|danger|warning exe-activity-alert`); Bootstrap ships
  with every export. The text says what happened, so no icon is needed.
- The learner view is neutral, to suit any style: lines and tints are made of the text colour (`color-mix` with
  `currentColor`), and the only colours of its own are the buttons and the result messages. A style customizes it
  with variables common to every iDevice, set on `.exe-activity`: `--exe-activity-button`, `-button-hover`,
  `-button-text`, `--exe-activity-secondary`, `-secondary-hover`, `-secondary-text`, `-secondary-line`,
  `--exe-activity-radius` (0 allowed), `--exe-activity-line`, `-line-strong`, `-hover`, `-focus`.
- Buttons are `exe-activity-button` with a role class, `is-primary` (the main action, e.g. Check) or `is-secondary`
  (outlined, e.g. Try again). The primary one is Bootstrap's secondary grey (`#6c757d`) by default, not a dark or
  brand colour. They are not Bootstrap `.btn`: the workarea restyles `.btn` (colour, padding) and styles colour
  `.btn-primary` directly, and either would win over the variables. Checked by rendering the view with base, cedec,
  kids, universal, zen and nova, with the variables changed, and in the workarea.
- In edition, the workarea forces size, margin, display and `nowrap` with `!important` on every label of an iDevice;
  the kit undoes it for its own labels only.
- Texts of the author (instructions, hint, feedback) share `exe-activity-text`, which sets the space between their
  paragraphs whatever Bootstrap or the workarea do to `p`. The hint has no box, so a style can give it one; its text
  is aligned with the word Hint. Question statements are bold at the size of the text, 1em above their options with
  or without a hint. Results are as compact as the `exe-block-*` boxes (0.75em by 1em).
- Options keep a light border (18% of the text colour) because the whole row answers; hover is a tint, not a shadow,
  which is harder for a style to change.
- Edition: labels in the soft colour and what the author writes in the dark one; Add buttons like the Save button of
  the iDevice (tinted, small icon, text). An icon alone, like New page, was discarded: in a form the action needs its
  name to be found. "Add new option" sits under the text of the options. Fields are 18px apart, the optional
  fields included, and the body of an item has the same space on both sides, though the drag handle only needs it on
  the left.
- No style is changed by this work: everything stays in the iDevices.

### D13. Lists are vertical and fold

- Every item stays in one vertical list, as in Google Forms. Each folds into one line (start of the statement in bold,
  error mark); its number ("Question 1") is only read by screen readers, and is seen only while there is no
  statement) and any number of them can be open at once; "Expand all / Collapse all" above the list.
- A single item opens unfolded; several start folded. A new or duplicated item opens unfolded, and saving with errors
  unfolds the item it takes the author to.
- Items move with the Move up/down buttons (keyboard, WCAG 2.5.7) and by dragging them by their handle. Dragging
  uses pointer events, not the native drag and drop: it works with mouse, touch and pen, drops anywhere along the
  list, scrolls the list near its edges and is cancelled with Escape.
- One item at a time with arrows (as in crossword) was discarded: it hides the context and makes reordering harder.

### D14. Focused edition mode clips instead of hiding

- The containers of the focused edition mode use `overflow: clip`. With `hidden`, moving the focus (Tab, or
  `scrollIntoView`) scrolled them and left the iDevice toolbar, with Save, out of reach. It affected every iDevice.

### D15. Tabs: content first, then instructions, settings, grading and texts

Usability study from the layout proposed in #2700 (review of 10 November 2026).

- The content tab, named by each iDevice (Questions), comes first and is the one in view when the editor opens. No
  configurable default tab is needed. Opening on the third tab, as #2700 proposed, breaks left-to-right reading and
  skips the first two every time; Google Forms and H5P open on the content too. The order may change later.
- "Options" becomes "Settings": in this iDevice "Options" is also the label of the answers of a question. New string.
- What is seldom used and short (passwords) goes in a folded group at the end of Settings, not behind a `⋯` button:
  found by scrolling, unfolded by the form when there is an error inside.
- Texts has its own tab, short name, the last one, at the end of the row and quieter (`secondary` section). A folded
  group in Settings did not scale: 21 texts in form-builder, 36 to 69 in the classic games. It is seldom used, but it
  must be found without searching, for instance when eXe has no translation into the language of the content. `⋯`
  was discarded while it would hide one thing only: two clicks, and a menu inside a tab list is not a standard
  accessible pattern. A button in Settings that opens the texts is the alternative, to be mentioned.
- Settings and Grading use the same groups (`editor/group.ts`): a fieldset whose legend is a button with
  `aria-expanded`, separated by thin lines, without boxes; the last one keeps its line, which closes the space. The
  line sits halfway: as much space under the last field of a group as over the title of the next one. Common groups come first,
  in the same order in every iDevice, then those of the iDevice. Groups of common use start open; only seldom used
  ones start folded. A folded group with an error shows the error mark, like a folded item.
- The first text of every tab starts at the same distance from the tabs, and the selected tab keeps the weight of
  the others so that the row does not move when switching.
- Which common settings go in which group is decided iDevice by iDevice during the migration. In the classic games,
  the most repeated are: minimize button (22), percentage of questions (18), show solutions, feedback by percentage
  and time per question (17 each), custom messages (15) and lives (6); passwords (27) and import/export (16) are
  shared blocks already.

### D16. Grading wraps the shared code with types

- The 35 classic iDevices with a Grading tab build it with `scorm.getTab` (`common_edition.js`) and store the same
  keys: `isScorm` (0 none, 1 automatic, 2 button), `textButtonScorm`, `weighted`, `repeatActivity`, `evaluation`,
  `evaluationID`, `passScoreMode`, `passScoreCustom`. In the export they all call the same functions of `common.js`
  (`scorm.registerActivity`, `sendScoreNew`, `addButtonScoreNew`, `report.saveEvaluation`, `updateEvaluationIcon`,
  `showPassScoreNotice`, `$exe.passScore.resolve`) with a score from 0 to 10 in `scorerp`.
- The kit stores exactly those keys, at the top of the data (`grading.ts`), so the shared code works unchanged and an
  iDevice moved to the kit keeps its data.
- Edition: the kit draws the tab with its own fields (`editor/grading.ts`), with the same texts, so existing
  translations apply. The report identifier is an error in the form instead of `eXe.app.alert`, and starts with the
  id of the project. Embedding the HTML of `getTab` was discarded: it brings jQuery and the classic look into the form.
- Export: `runtime/grading.ts` gives the shared code types and calls it; it does not reimplement it. It loads the
  SCORM scripts as `initGame` does. Without the shared code the activity still works and scores nothing.
- Kept from the shared code: the manual save button opens an `alert()` for the learner.
- A common tracking interface with an adapter for each destination (SCORM, Moodle, `postMessage`…) is left out of this
  proposal (2026-12-28) and may be proposed later. It would change how every graded iDevice sends its score, not only
  the new ones. The kit is ready for it: an iDevice only tells how many answers are right and whether the learner has
  finished (`ActivityGrading.update`), so only `runtime/grading.ts` would change. Limit: the score is sent, not the
  answers.

### D17. Every text the learner reads can be changed by the author

- The interface goes in the language of the application (`_()`) and what the learner reads in that of the content
  (`c_()`); they may differ. Each learner text is a `TextDefinition` (`editor/texts.ts`): key, label with `_()`,
  default with `c_()`, both literal so that `make translations` finds them, and an optional help for placeholders.
- The Texts tab (`textsSection`) is built from that list, with the grading texts in a folded group (open when any of
  them was changed), so no text can be left out; a spec compares the fields with the keys. This covers what eXe has not translated into the
  language of the content.
- Fields go in a grid with as many columns as fit the form (`auto-fill`, 18rem minimum). A long label takes two lines
  instead of being cut; `subgrid` keeps the fields of a row level, with the help under the field.
- Only in this tab, labels take the primary colour (5.9:1, AA): the default text inside each field is grey like the
  labels elsewhere, and the colour tells what a field is from what the learner reads. The classic iDevices colour
  them too, each in its own colour, some below AA. The folded group after the grid spans the whole width, so its
  columns line up with those above, and has one line above it, on its legend.
- An activity saved before a text existed does not have it. It gets the key as words, in English ("Time left" for
  `timeLeft`), until it is saved again; never the name of the key.
- The defaults are stored when saving (`defaultTexts`), because the export cannot translate. The texts of the shared
  grading code are part of the same list, including the three it reads in SCORM (`msgYouLastScore`, `msgSaveAuto`,
  `msgPlaySeveralTimes`), which were missing and would have shown "undefined".
- Never join strings into a sentence: the order of the words and the punctuation are not the same in every
  language. Sentences with values are translated whole, with placeholders, and filled in with `format()`: `%s` in
  turn, or `%1`, `%2` when a language may change the order (`Score: %1 / %2`, `Question %s`, `Deleted: %s`). A saved
  result text without placeholders is followed by the numbers, as before.
- `_()` and `c_()` are written inline, where the string is used: it is the gettext model of the project, the XLF
  catalogues are the external file, and a hand-written file of keys would duplicate them. Learner texts are the
  exception, declared as data (`TextDefinition`) because they are stored, customised and listed. The lists are
  functions, not constants, so that the strings are translated when the form is drawn, not when the module loads.
- Checked automatically, as a safety net that does not replace review: `translations.spec.ts` fails if a call to
  `_()` or `c_()` in the kit or an iDevice does not take one literal string, or sits right next to `+` or inside
  `${}`; and the build stops if an export bundle calls them with a literal, since exported pages have neither:
  their texts come in the data. Joining two variables that hold translations is not detected.

### D18. Plain text by default, the editor when the author asks for it

Chosen on 2026-12-23, implemented on 2026-12-27.

- Statement, feedback and hint are plain text in a textarea; the author can turn on the editor for each one. Options
  are plain text. Instructions use it from the start.
- **Why:** a normal quiz needs no rich text. An editor everywhere makes the form heavy and lets in pasted formatting;
  a textarea only would force authors to lose an image or a table to fix a typo in older content.
- Older HTML, in any of these fields, is never lost without asking:
  - Only paragraphs and line breaks: read as plain text, since nothing is lost.
  - Anything else (bold, links, images, tables): the field opens with the editor.
  - Going back to plain text is up to the author, who confirms it when something would be lost.
- The format is stored, not guessed: a string is plain text and `{ format: 'html', value }` is HTML. In a question
  about HTML, `<b>` may be the content itself. Data already stored as strings stays valid.
- One editor, with the settings of the rest of the application. A reduced mode was tried and removed on 2026-12-27: it
  was a second editor in practice, and in a new question it did not allow an image or a table. The common toolbar
  already starts reduced and unfolds. Replacing the editor is another task.
- What the author would lose is confirmed in the dialog of the application (`eXe.app.confirm`), as in the other iDevices:
  Enter accepts and Escape cancels. It is asked before removing format and before deleting a question or an option,
  and only if something is written there. The first version showed a notice with Undo above the form: it was out of
  sight and lasted until the next change.
- One module of the kit (`editor/textEditor.ts`) starts, reads and closes the editor, and no iDevice names TinyMCE. A common class is
  not enough to replace the editor later: `exe-html-editor` is already started in one place (`common_edition.js`),
  but most classic iDevices also call `tinymce` directly to read and write.
- The form is redrawn when items are added or moved: each editor is closed with the signal of the form and opened
  again. Marking, adding or deleting an option redraws only the options (`form.redraw`), so it closes no editor.
- An editor is opened when its field is about to be seen, not for every question of a long folded list.
- The statement is not in bold, with or without format: it looks as in the editor, the bold of the author can be seen
  and two questions of one activity do not differ because of how they were written. The boxes of the options are
  enough to tell them from the statement.
- Plain text and HTML look the same: the export wraps the plain text in paragraphs too, and every text of the author
  has the class `exe-activity-text`, which sets the space between them. Checked on 2026-12-27 for the statement, in the
  editor and in the 11 base styles. To be decided with the editor: HTML does not allow `<p>` inside `<legend>`
  (browsers accept it, an ePub validator may not); a group named with `aria-labelledby` would.
- Images in options: a field of its own with alternative text, rather than an editor. To be designed. Today the 2.9
  import removes the HTML of the options, images included (`MultichoiceHandler.ts`).

### D19. What is started is released with a signal

- The kit gives an `AbortSignal` to whatever may start something outside its own elements: a listener on the document,
  a timer, a player, a text editor. `addEventListener` takes it as it is; the rest is released in its `abort` event.
  Who writes an iDevice needs no list of things to close, nor a method to call.
- Edition: `form.signal` aborts just before the section is redrawn (adding or moving an item, changing tab) and when the
  form closes. The elements are still in the page, so a text editor can write its content first.
- Export: `mount` receives a signal that aborts when the activity leaves the page. The application does not tell the
  export when that happens, so the kit watches the document (`runtime/lifetime.ts`) until then.
  Moving an activity within the page does not close it. An exported page is released whole by the browser.
- **Why:** a single, standard mechanism, and no change in the core.

### D20. The content is in the page; JavaScript only brings it to life

- `render(data)` writes the whole activity as HTML when it is saved, and every export carries it. `mount` adds the
  behaviour to what is already there: it draws no content. Also for the feedback, which is in the page, hidden.
- Only what depends on the learner is written by JavaScript: score, state in the progress report, SCORM messages.
- **Why:** search engines, ePub readers without JavaScript and printing get the content, and the exporter can turn its
  formulas into images. `exe_export.js` has a list of classic iDevices that are drawn when the page opens: a migrated
  iDevice has to leave it. Checked by `form-builder-export.spec.ts`, with JavaScript off.
- Formulas: written as they are by the author and converted by the exporter, both in the page and in the data, which is
  why `form-builder` is in `RECURSIVE_JSON_LATEX_IDEVICES` (`LatexPreRenderer.js` and `ServerLatexPreRenderer.ts`).

### D21. A Form of selection questions becomes a Form builder when a project is imported

- `form-builder/importForm.ts`, called once in `ElpxImporter.ts`. It also serves eXeLearning 2.9, whose Multichoice and
  Multiselect the importer already turns into a `form`. No button, report or way back.
- Chosen on 2026-12-28: the conversion is **automatic, and must lose nothing**. A "Convert" button was discarded: the
  author would have to go activity by activity and tell apart two iDevices that are almost the same. What the Form
  builder cannot do yet stays a `form`, whole. Only selection questions, single and multiple, because this is a
  demonstration.
- One check: every question of selection, and no text after the activity. With anything else the activity stays a
  `form`, whole.
- The button to show the answers is kept as the author left it (D27).
- The slider is kept too, as one question at a time (D28). Nothing is lost without notice any more.
- So are the share of the questions (D29) and the time limit (D30).
- So are the texts the author changed. A `form` stores all of its texts, so only those that differ from the original are
  taken as changed. If one has no place in the Form builder, such as the help over the options, the activity stays a
  `form`, unless no question of that type shows it. A project added to an open one is read with the texts of its own
  language. If the language of a project was changed after saving a `form`, its texts count as changed.
- Not kept: the alternative text of the icon of the suggestion, as there is no icon.
- The hint keeps its format: `form` shows it as HTML. With one hint of 2.9 and another of `form`, it stays a `form`.
- So is the message for who reaches the minimum score, or does not, which `form` always shows. Here it is a setting, off
  in new activities: not every activity is a test. Plain text after the score, in its own element.
- Strict: if any question or option is not exactly as expected, or a question is not complete (no statement, an empty
  option, no right answer), the activity stays a `form`. The check is the one of the editor before saving.
- The text after the activity is open to debate (see [tasks.md](tasks.md)); an activity that has it stays a `form`.
- The feedback of each option of 2.9, which `form` stores and does not show, goes to the feedback of the question.
- What was imported as a `form` could be printed, so the Form builder has its own worksheet adapter
  (`FormBuilderWorksheetAdapter.ts`), which reads the data with the code of the iDevice.
- The data goes through `formBuilderForStorage` and `render`, the same as when the editor saves.
- Limits: a project already on a server is not converted, nor an import made by the server or the CLI, where the
  texts for learners cannot be translated. The same file gives two results, so this has to be solved before publishing:
  `trueFalseMessages.ts` already carries its texts translated, generated from the catalogues.
- The shared importer imports the code of one iDevice. It is a deliberate shortcut of the demonstration (one file and
  three calls). With more conversions, a registry that the importer goes through, as `HandlerRegistry.ts` does for 2.9.
- The texts for learners are loaded in the language of the project before converting (`loadTextsOfProject`): the
  application loads them when the language changes, which is too late.
- A question without a right option marked is converted as it is. It should be an error of every import, also for
  `form`: to be done later.

### D22. One button for everything ends the activity

- With the correction at the end, checking closes the activity: a question without an answer does not count as right and
  the score is over all of them, as in `form` and in the test mode of `trueorfalse`. One button per question still asks
  for an answer, and reports the score so far without finishing the activity, as the games do.
- The result of a question is moved into view, not copied: the effects in it (accordion, tabs) are started with the
  page and a copy would lose them.

### D23. No manifest: only the exceptions are declared

Chosen on 2026-12-28. The build does not write the lists yet: `form-builder` is added by hand to several of the core.

- Being in `src/idevices/` is enough to register an iDevice. The build already goes through that folder and can write
  the lists. Only an exception is declared, inside the iDevice.
- **Why:** a manifest of capabilities would repeat the same answer in every iDevice. Checked in the 53 of today:
  - Data as JSON: 17 have it. The other 36 use the older system; the kit always stores JSON.
  - Formulas in that data: 5 of the 17. No reason for a new iDevice not to admit them. The exception is the *field*, not
    the iDevice: a password or the text of a button must not be converted. Each field of the kit knows it, instead of
    the list of names of the core (`NON_RENDERABLE_JSON_KEYS`).
  - Printing: 31 of 53. The only real exception, as a map or a video may have no version on paper: `print: false`.
  - Conversion of older content: only if the iDevice brings a converter, so there is nothing to declare.
- Additional libraries are found by the build too. Today the browser has them in lists written by hand
  (`IDEVICE_JS_DEPENDENCIES` and `IDEVICE_CSS_DEPENDENCIES`). The Image gallery, with `simple-lightbox`, will test it.
- Until then, `src/idevices/registration.spec.ts` fails, and says where, if an iDevice of `src/idevices/` is missing from
  a list, has a library that the export would not load, or has neither a printable version nor
  `export const print = false` in its `data.ts`.

### D24. The code of the kit is repeated in each iDevice, for now

- Each iDevice is built with its own copy of the kit, so it is self-contained and the exporter knows nothing about it.
  The common styles are loaded once per page, from `base.css`.
- Size of the learner view on 2026-12-28: `form-builder`, 27 KB (7.6 KB with gzip); `form`, which has more types of
  question, 84 KB (18.4 KB).
- There will be as many iDevices as today, so the copy may not be worth it. It will be measured with the second iDevice
  of the kit. Sharing the code would change the build and the exporter, not the iDevices.

### D25. The generated files stay out of Git

Chosen on 2026-12-28, although the issue asked to commit them.

- The scripts and styles built from `src/idevices/` are ignored and generated by `make bundle`, like `app.bundle.js`
  and `slide-editor.bundle.js`. `config.xml` and what is written by hand stay in Git.
- A new iDevice needs two lines in `.gitignore`. `build-idevices.spec.ts` fails if they are missing.
- The E2E workflow builds the assets once and shares a list of files, so each part generates these again instead of
  adding them to the list. The E2E by database use the Docker image, which already runs the whole build.
- **Why:** the test that compares them depends on the version of Bun, which may write the same code in another way (it
  happened between 1.3.11 and 1.5.0), and a change in the kit would modify the files of every iDevice.

### D26. One proposal in one branch

- The branch is a prototype to try, not a change to merge. What is asked is an opinion on usability, visual design and
  the general idea (architecture, way of developing, robustness), not a review line by line.
- **Why:** splitting it now would cost development and management time for something that may not be adopted. If it is,
  the pull requests will be made from this branch, which will then be deleted without merging it.
- It will show two iDevices of different kinds: one with questions and grading (`form-builder`) and one without them
  (Image gallery), to check that the kit is not only for quizzes.

### D27. The right answers are shown next to those of the learner

- After a wrong answer the learner can ask for the right one: a button in each question, or one for all of them when
  they are corrected at the end. On by default, as in `form`; the author can turn it off.
- Unlike `form`, which replaces what the learner marked, the answer stays and the right option is pointed out in words
  (the text can be changed), not only with colour. The focus goes to it. The score does not change.
- Off in activities saved before it existed. A stored activity must not change by itself, and it has no text for the
  button: the default texts are stored when saving (D17), and without one the learner would see its key. The same goes
  for any setting that brings a new text: off when it is missing from the data, whatever its value in a new activity.
- The right option takes the colours of the "Correct" result, from the same Bootstrap variables, so green means the same
  in both places. The words are always at the end of the row, in the same place whatever the length of the option; in
  a narrow column, always below the text.
- There is no button when nothing is wrong. Trying again takes the answer away.
- Trying again is of the same size as correcting: question by question, only what was wrong; all at the end, the whole
  activity, always, as in `form`. Then a screen reader is told the score, which gets the focus, and not every result.
- Each type of question says how to do it (`showSolution` and `focusSolution` in `ActiveQuestion`).

### D28. One question at a time

- A setting, off by default. It is a piece of the kit (`questions/pager.ts`), so that any iDevice with questions can use
  it: two buttons and "1 of 10", in a text the author can change.
- Every question is in the page (D20): without JavaScript, and on paper, the learner has the whole list.
- Previous on the left, the position in the middle and Next on the right, always in the same place, with both buttons
  of the same width, that of the longest text (CSS only). On a phone the position goes above the buttons.
- The row is centred, as wide as its content, and not spread from side to side: many styles have the links to the
  previous and next page at both ends, and a learner could leave the page when looking for the next question. Buttons
  close together are also easier to find with a screen magnifier. The same layout suits other sets seen one by one, such
  as a carousel; it will be shared when a second iDevice needs it.
  A style can give them their own colours, setting the `-secondary` variables on `.exe-activity-pager`, or replace the
  text with arrows: it is in a `span`, to be hidden from view and not from screen readers.
- The focus goes to the new question, so that a screen reader reads it and a long one is seen from its beginning.
- When everything is corrected at the end, the button to check appears at the last question: it ends the activity (D22),
  and pressing it halfway would count the rest as wrong. In `form` it is always there.
- Showing the answers goes to the first question that was failed.

### D29. A share of the questions

- "Percentage of questions", as in the classic iDevices and with the same result: at random if the questions are
  shuffled, or else the first ones; at least one. The editor says how many that is, and that without random questions
  they are always the same.
- The others leave the page when the activity starts, and are not only hidden, so that they are not printed. The score
  counts the ones the learner gets. The worksheet asks the same share. Without JavaScript the whole list is there.
- The learner may get others on opening the page again, as in the classic iDevices.

### D30. Time limit

- Minutes for the whole activity, 0 by default. It is a piece of the kit (`runtime/timer.ts`). As in `form`: the
  questions are not in view until the learner presses Start, what is not corrected when the time ends is corrected as it
  is, and trying again starts the whole activity with all the time. A "Try again" for a single question is only there
  while the time runs: after that there would be no limit.
- While it runs it says "Time left"; for who ends before, "Time used: 0:42 of 5:00", which needs no sums; and "Time is up." in the
  colours of a wrong result.
- The text has three parts, `exe-activity-time-label`, `-value` (in bold) and `-rest`, so that a style can make another
  one stand out.
- The clock stops when everything is corrected, and when the activity leaves the page.
- It counts against the clock and not by ticks, which browsers slow down in a tab that is not in view.
- The time stays in view along a list of questions. Screen readers say it with one minute and ten seconds left, and at
  the end; not every second.
- Without JavaScript, and on paper, the questions are there and the timer is not.
- A limit cannot be extended by the learner (WCAG 2.2.1), so it is off unless the author wants it.

### D31. Creating items with AI

Chosen and implemented on 2026-12-28, after an independent review of the idea.

- Only the repeated items of a list, such as questions: that is the tedious part. Instructions and texts have defaults
  that are easy to change. Whole activities would come with an MCP server.
- By hand: the panel writes the request, the author takes it to an assistant and pastes the answer. eXeLearning
  connects to nothing. The assistants are those of the preferences of the user, with no other list in the kit.
- The panel (`editor/aiPanel.ts`) belongs to the list, not to the questions, so that it is in the same place for word
  pairs or cards: next to the button that adds. An iDevice says which kinds of item there are, how each one is read, and
  how they enter the list if adding them at the end is not enough. Proved only with questions.
- Fields for topic, level, number and types, and a box with teaching criteria. The format of the answer is not in the
  box, so that nobody can spoil it: it is seen, not edited, in "See the request". Copying by hand does what it does
  anywhere else: "Copy the request" is the only way to copy it with its format.
- The answer is simple JSON, not the stored data: the right answer is marked in the option itself, without ids.
  Lines with `#`, as in the classic iDevices, allow no `#` in a text, nor hint or feedback.
- `generated.ts` reads each object on its own, whatever surrounds it, so that an answer cut short only loses its last
  item. What looks like an item without a type is not dropped: it stays in the box. It repairs the backslashes of
  formulas: `\(` is not valid JSON, and `\frac` is, with another meaning.
- What is incomplete enters the list with its errors marked, and is completed in the form. Only what cannot be read
  stays in the box, with the reason. Texts are always plain.
- What is pasted is always added at the end, and only replaces an empty first item: nothing written is lost, and several
  requests can be mixed. "Delete the last 10 added" undoes the last time.
- With everything read, the panel folds: what comes next is to check the items. With something left in the box, or
  nothing new, it stays open. What was added, and the button that deletes it, go over the first item added, where the
  author is taken: in the panel they were out of view, under the list. That line goes away when all of it is reviewed.
  The icon of the button is in the column of those that delete each item, and in their grey: red means error here.
- A question already in the list is not added again, and the panel says how many were left out. The same one means same
  type, statement and options, in any order. Only here: by hand, repeating a question may be on purpose.
- Opening the panel folds the items, so that the list and the panel are seen together. Saving can also open it, and then
  the items stay as they are: they may hold errors.
- Two steps, only one open at a time. When the request leaves, the second one opens and takes the focus. The request is
  read-only, not disabled, so that it can be selected and heard.
- Assistants imitate the example: with the right answer first in it, ChatGPT put it first in ten questions out of ten.
  The examples have it in different places, and the request asks to change it.
- What is written in the panel is kept while the form is open, and is never stored with the activity.
  An answer pasted and not added stops saving, with the usual error: the author adds it or empties the box.
- `exe-ai` is the class of everything about AI, and `exe-ai-external` that of what opens an external service, so that
  an administrator can hide them with CSS (`display: none !important`). That hides, it does not forbid: a setting
  would go in `aiAvailable()`, the only place that decides whether AI is offered.
- The request travels in the address, and is copied too. When it is too long, the assistant opens empty: over 2000
  characters in the desktop application, which cannot open longer ones on Windows, and over 6000 in a browser.
- Checked with real answers of ChatGPT, with formulas. Not with the other assistants.

### D32. Telling what was generated with AI

Chosen and implemented on 2026-12-29.

- Each question added from an assistant carries `ai`: `pending`, or `reviewed` once the author says so. It is data, not
  a text inside the statement, which would travel with it, be translated and be deleted without reviewing anything.
- The author says it with a box in the question, or for all of them at once, which asks for confirmation. Editing a
  question does not mark it: correcting a comma is not reviewing. Saving never waits for the review.
- The origin is kept once reviewed, in copies and when the type changes. Without it the mark could not be taken back,
  nor "Always" be possible.
- In the list, the line of each question says it without unfolding it: "AI, not reviewed", which stands out, or only
  "AI" once reviewed. Screen readers hear "AI, reviewed". Without "AI", "Reviewed" would not say what was reviewed, and
  the questions written by hand would seem to be waiting for a review.
- The learner reads "Generated with AI" next to the question until it is reviewed. The setting "Show the notice of
  content generated with AI" can also show it always; then it says which questions have been reviewed.
- An icon and its text, in the language of the content. Not a tooltip: it is not seen on a touch screen nor on paper.
- Why the setting: in the European Union (article 50 of Regulation 2024/1689) human review and editorial responsibility
  exempt a text from the notice. Other countries differ, and eXeLearning does not know where the content is published. The
  interface names no law and promises no compliance: the author or the institution decides.
- The setting is always in view, so that the author can decide before creating anything with AI.
- A question already reviewed stays so when the author edits it: whoever changes it is who reviews it.
- `ai` is read by the shared code of the questions, so every type has it. Images will need their own answer: in the
  European Union, reviewing a deepfake does not exempt it.
- Version 1 of the data still: `form-builder` has not been published.
- Later: a default for the whole installation, in `/admin` or `.env`.

### D33. Hints in the request, and optional fields

Chosen and implemented on 2026-12-29.

- The author chooses which questions have a hint: none (default), the difficult ones or all of them. Not a percentage:
  assistants count badly, and it does not say where a hint is needed. Without hints, the example has no `hint` either.
- The feedback for a right answer says briefly why it is right. That for a wrong one gives no clues: it is read before
  trying again.
- Required fields have an asterisk, and the form explains it. Nothing says "(optional)": what has no mark is optional.

### D12. First version: what is left out

- Not yet: the feedback per option of D2. Grading is in (D16).

## From the issue (accepted scope)

- Typed interfaces for the edition (`mount`, `getData`, `validate`, `destroy`) and for the export runtime.
- A standard bridge to the current `IdeviceNode` lifecycle (`init`, `save`, `this.$lifecycle`), so classic
  and new iDevices coexist.
- Shared components split into an editor-only part and a `runtime` part safe for exported content; a check
  ensures the export bundle imports nothing outside `runtime`.
- One generic build script producing standalone IIFE bundles for edition and export; export output readable
  (not minified). Not committed in the end: see D25.
- Works in preview, HTML5 export, SCORM, ePub and static build, with several instances on one page.
- Accessibility (labels, keyboard, focus, announced feedback) and localization (`_()` editor, `c_()` content).

## ADRs required or referenced

None yet. An ADR is needed only if the contract is adopted beyond this test.
