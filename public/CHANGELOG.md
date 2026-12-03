# CHANGELOG

## Unreleased

### Changed

- Game iDevices: Flipcards now exports its text file (`.txt`) as plain text instead of percent-encoded. In the text files of Flipcards, Relate, Discover, A-Z Quiz, Crossword, Guess, Word search, Quick Questions, Multiple choice quiz and True or false, a `#` is written as `&num;`, a line break as `&NewLine;` and a `%` followed by two hexadecimal digits as `&percnt;`, so each text comes back unchanged when the file is imported again. The percent-encoded files of earlier Flipcards versions still import into Flipcards, Relate and Discover

### Removed

- Game iDevices: the `.json` game files of eXeLearning versions before 3.0 can no longer be imported into the 22 games that read them (Crossword, Flipcards, Relate, Trivial, Word search and others); text (`.txt`) and Moodle XML (`.xml`) files still import, and so do projects (`.elp`) from those versions. No version since 3.0 creates these files, and they loaded the stored game as it was, HTML included, without the checks other imported content goes through

## v4.0.6 – 2026-10-29

### Added

- Printing: interactive activities are now printed as paper exercises (for example, crosswords include the grid and clues), and a new "Print options" panel beside the preview lets you keep them in place, move them to an appendix, print only activities or leave them out, with the preview updating to reflect your choices
- Desktop app: added a "Save as PDF" button to the print preview, so you can save a PDF without a printer
- Styles: added Cedec, eTwinning, INTEF and Kids
- iDevices: scoring iDevices now share a Grading tab for SCORM score, progress report and minimum score settings
- LOMLOE iDevice: added Mathematics A and B for 4th ESO to the state curriculum and its datasets
- Project properties: added a project-wide minimum passing score in a new Grading tab; scoring iDevices use it unless they define their own minimum
- SCORM: added an option requiring every activity on a page to meet its own minimum score; learners can also see the score needed to pass each page
- Web site exports: added a Presentation mode, enabled by adding `?exe-presentation=1` to the URL, that lets you navigate between pages using the keyboard or a presenter remote
- Sharing: online installations now support unlisted, read-only links to view projects as exported websites without signing in (disabled by default; admins can enable it)
- Desktop app (Windows and Linux): you can now choose spell-checking languages in Preferences, displayed in the interface language, or use the system default
- TinyMCE: added the `exe-block-download` class to highlight blocks containing download links
- Documentation: added English and Spanish plugin guides for Moodle, Nextcloud, WordPress, Omeka S, Google Drive and OneDrive, plus a unified Spanish manual on the documentation site
- Translations: reviewed Spanish (ES) and completed Galician (GL), Italian (IT) and Valencian (VA)
- Translations: added automatic placeholder translations for new strings in incomplete translations

### Changed

- Security: strengthened backend protections; some deployment settings must be updated when upgrading (see `UPGRADE.md`):
  - Production environments (`NODE_ENV=production` or `APP_ENV=prod`) must set `API_JWT_SECRET` (at least 32 bytes) and `APP_SECRET` to private values before the application can start; the Docker Compose examples in `doc/deploy/` no longer provide default values
  - `.env.dist` now defaults to `APP_ENV=dev`; production installs that use it, including the root `docker-compose.yml`, which loads it, must set `APP_ENV=prod`
  - With `APP_ENV=dev`, the server creates the test account `user@exelearning.net` and, unless `NODE_ENV=production` is set, skips the `API_JWT_SECRET` and `APP_SECRET` check and the `Secure` cookie flag; delete that account if a production install has already started this way
  - Moodle integrations (`exescorm` and `exeweb`) must explicitly list permitted callback hosts in `PROVIDER_URLS`; an empty value blocks all callbacks
  - Moodle sites on private networks (intranet, VPN or `localhost`) must also set `PROVIDER_ALLOW_PRIVATE_NETWORK=true`; callbacks no longer follow redirects
  - Non-Docker deployments using `APP_ENV=prod` must use HTTPS because session cookies are now marked `Secure`
- Project properties: export options are now arranged in aligned columns, with the global font on its own row
- Project properties: the preview image panel now explains what the image is used for, above the recommendations
- LOMLOE iDevice: new iDevices now use the state curriculum by default; regional curricula are grouped by Autonomous Community, with the Ministry-managed territory (MEFPD) in a separate group
- Printing: the print preview now matches the printed page, including styles, icons, margins, links and code
- Link validator: links that cannot be checked because of timeouts, rate limits or server errors are now reported as "unavailable" rather than broken; requests to the same site are spaced out and retried once
- Collaborative editing: while you edit an iDevice, other users' moves, reorders and deletions on the same page are applied when you finish editing
- Download Source File iDevice: the default button text and instructions now use the correct `.elpx` file extension instead of `.elp`
- Download Source File iDevice: images, PDFs, office documents and other compressed files are now added to the package without recompression, making package generation much faster
- Missing-file notices now identify the affected iDevice by position, type and page
- Docker: the image can now run on older x86_64 processors that previously failed at startup
- Access denied: the button now signs you out so you can sign in with another account

### Fixed

- Preview: the first preview after opening a project now loads without the previous delay of about five seconds; the preview also recovers automatically if its worker stops responding
- Preview: images no longer disappear when a block uses a custom icon
- Preview: theme icons, buttons and fonts now appear even when the preview cannot use its service worker
- Math: inline formulas are no longer cut off at the first `=`, `+`, `\mid` or thin space (`\,`) in previews and exports
- Collaborative editing: unsaved work in an iDevice is no longer lost when another user adds or moves an iDevice on the same page
- Collaborative editing: offline tabs and tabs with outdated project copies no longer overwrite changes saved by other users; saves are merged with the stored project
- Collaborative editing: music notation and games such as A-Z Quiz, Guess and GeoGebra now render for other users without requiring a page reload
- SCORM and IMS: packages exported with "Editable export" disabled no longer include the editable project
- ELPX: exported packages now include the files required by the selected global font
- Server exports: images and audio stored in resource subfolders, as in eXeLearning 3, now work correctly
- Server exports: 3DMol activities now load their library and images correctly
- Exports: lightbox links now work in iDevices rendered after the page loads
- Exports: long content in dialog windows created with TinyMCE no longer hides the close button
- Exports: pages no longer keep checking indefinitely for an iDevice whose script fails to load
- Exports: `content.xml` no longer contains a duplicate copy of the project screenshot
- Printing: the license at the end of a printed project is now shown in the project's language and links to the license
- Download Source File iDevice: downloads no longer remain stuck at "Processing... 100%" on sites that block background workers
- Games: each iDevice now keeps its own timer and saved progress, even when the same game appears on multiple pages or is duplicated
- iDevices: closing an editor now stops its timers and event handlers, preventing them from affecting other iDevices
- Sort iDevice: activities no longer fail to start when cards have no image, text or audio
- Checklist iDevice: Text items can be ticked and counted again; after Restart, new ticks are saved, counted and scored again
- LOMLOE iDevice: Mathematics for 1st–3rd ESO no longer includes 4th ESO evaluation criteria or basic knowledge; changing the curriculum also clears the previous criteria from the screen
- Guess, Test and Select iDevices: links with accented characters in their URLs now work in question text and are no longer garbled when the iDevice is edited
- UDL Content iDevice: code inserted with "Insert HTML as text", or `<`, `>` and `&` entered as text, is no longer turned into markup when the iDevice is edited; button text containing quotes is no longer cut short
- TinyMCE: the ABC music notation dialog preview now works on sites that serve pages without the `.html` extension
- Interface: highlighted buttons now retain readable text contrast when focused with the keyboard
- Interface: the editor toolbar and content now fit on tablet screens; the left panels are collapsed by default on screens narrower than 1200px
- Styles: the hidden label on the box show/hide button no longer causes a horizontal scrollbar
- Stability: fixed errors that could occur in game iDevices, editor tooltips, the image editor and when opening files
- Static mode: styles and libraries with missing files are no longer stored in the browser cache
- Desktop app: opening a project containing images or other files no longer triggers an unsaved-changes warning on exit
- Embedding: saving through the host using `REQUEST_SAVE` now works; hosts are also notified when a project has unsaved changes and when it is saved
- Embedding: the static editor now uses the `locale` specified in the host's embedding configuration
- Moodle: editing an activity now reopens the user's existing project instead of creating a new one each time; older plugin versions no longer trigger an "Access denied" message
- Security: strengthened backend protections against path traversal, cross-site scripting, server-side request forgery, broken access control and decompression bombs
- Security: OpenID Connect sign-in now rejects callbacks without a valid token exchange and state, preventing account creation without signing in through the identity provider
- Security: crafted sign-in links can no longer redirect users to another site after login
- Security: tokens signed with a published default secret are no longer accepted (GHSA-5p92-q7pw-7247)
- Security: exports and project deletion can no longer read or delete files outside their own folders
- Security: content written by collaborators is sanitized in the editor so it cannot run scripts in other users' sessions
- Security: uploaded HTML, SVG and XML files are served in an isolated sandbox that cannot access the visitor's session
- Security: the server's ZIP extraction endpoint now checks project import limits before extracting
- Security: the desktop app now reads only files opened by the user
- Security: exporting to a folder in the desktop app can no longer write files outside the selected folder
- Security: the link validator no longer decompresses responses from the sites it checks
- Translations: corrected misplaced text in German (DE), Esperanto (EO), Basque (EU), Portuguese (PT) and Valencian (VA)

### Upgraded

abcjs, bootstrap, dompurify, fflate, interactjs, jquery-ui, mermaid, pdfjs-dist and y-websocket now use their npm packages instead of repository copies. For these, the first version below is the copy v4.0.5 shipped to the browser; for mermaid, pdfjs-dist and y-websocket, it is older than the version listed in the v4.0.5 notes.

- bun (Docker image): 1.3 → 1.4
- mariadb (Docker Compose example): 12.3 → 13.0
- electron: 44.2.0 → 45.0.0
- abcjs: 6.0.4 → 6.7.2
- bootstrap: 5.3.6 → 5.3.8
- dompurify: 3.3.1 → 3.4.17
- fflate: 0.8.2 → 0.8.3
- interactjs: 1.10.11 → 1.10.28
- jquery-ui: 1.14.1 (JS) / 1.13.2 (CSS) → 1.14.2
- mermaid: 11.12.0 → 11.17.2
- pdfjs-dist: 4.10.38 → 6.4.299
- y-websocket: 3.0.0 → 3.1.0
- @material-symbols/svg-400: 0.47.0 → 0.48.0
- dotenv: 17.4.2 → 18.0.8
- elysia: 1.4.29 → 1.4.30
- fast-xml-parser: 5.11.1 → 5.11.2
- fs-extra: 11.4.0 → 11.4.1
- jose: 6.2.10 → 6.2.12
- jsdom: 30.0.1 → 30.1.3
- kysely: 0.29.5 → 0.29.7
- lib0: 0.2.117 → 0.2.119
- mysql2: 3.23.4 → 3.24.6
- uuid: 14.0.2 → 14.0.3
- ws: 8.21.3 → 8.22.0
- yjs: 13.6.32 → 13.6.33
- @biomejs/biome: 2.5.11 → 2.5.15
- @electron/notarize: 3.1.1 → 3.1.2
- @types/node: 26.2.0 → 26.6.5
- @types/ws: 8.18.1 → 8.18.2
- @vitest/coverage-v8: 4.1.11 → 5.0.5
- @vitest/ui: 4.1.11 → 5.0.5
- happy-dom: 20.11.6 → 21.0.3
- sass: 1.103.1 → 1.105.2
- scorm-again: 3.3.2 → 3.4.7
- vite: 8.2.2 → 8.3.4
- vitest: 4.1.11 → 5.0.5
- wait-on: 9.1.0 → 9.5.1

---

## v4.0.5 – 2026-09-16

### Added

- iDevice boxes: you can now choose between the icons provided by the current style and the new General icons catalogue (Google's Material Icons); included styles have been updated to support both icon catalogues
- Math editor: added fullscreen and settings controls, reworked the menu and updated texts
- New EducaBlue style: a modern responsive blue design with dark mode and colours and typography meeting WCAG 2.2 level AA
- Local users can now change their password from the user menu
- Administrators can now reset local account passwords from Admin → Users
- Added `make change-password EMAIL=user@example.com` command to change a user's password without showing it on screen
- Password changes are unavailable for guest accounts; users signed in through CAS, OpenID Connect or SAML change their password with their identity provider
- Form, True/False, Scrambled list, Complete and Before/After iDevices: added the option to show a button to save the score
- True/False iDevice: added configurable number of attempts
- Word Search iDevice: added the option to hide the time icon in timed activities
- Platform integration: `PROVIDER_URLS` now supports wildcard subdomains and matches against the address host, allowing multi-tenant deployments to be authorised without widening the allow-list
- Added `assets:conflicts` command to list and resolve asset storage conflicts, keeping either the old or new copy
- Updated development documentation and improved development tools
- Reviewed and completed the Spanish (ES) and Galician (GL) translations
- Restored the French (FR) translation from version 3, corrected its errors and added new automatic placeholder translations for previously untranslated strings
- Added automatic placeholder translations for new strings in incomplete translations

### Changed

- Project assets are now stored in sharded folders with paths relative to the data directory, improving scalability and allowing the data directory to be moved, remounted or restored without invalidating projects; existing installations are converted automatically at startup
- SCORM 1.2: rewritten the runtime shipped in exported packages, with clear licensing and a full regression suite, keeping the same LMS behaviour while removing `onunload` and `onbeforeunload` handlers
- SCORM, IMS: exported packages now group pages under a project root entry, which appears above the pages in the LMS table of contents
- SCORM: page status and score are now based on learner interaction with its activities; pages remain incomplete until every activity has been finished, are marked failed while the score is below 50 and passed from there on, while pages without activities are completed when the learner leaves them
- SCORM: activities that save the score automatically now send and commit it on every answer, so the platform index updates while the learner is still working on the page
- SCORM: opening or leaving a page no longer decides its result on its own; only what the learner does with the activities does
- SCORM: entering the access code now starts the activity and records it as started, just like clicking the start button
- SCORM: activities without a set weight now count the same as other activities, which may change scores on pages combining both types
- iDevices: activities can always be repeated
- Base and Universal styles: fully revised for accessibility, presentation and third-party licences, meeting WCAG 2.2 level AA
- Effects: improved accessibility and presentation of accordion, tab, pagination, carousel and timeline controls, with clearer focus indicators and improved contrast
- Styles: improved accessibility of menu and search controls in exported websites
- Universal style: dark mode is now disabled by default, except when exporting as a website
- Math: accessibility is now provided through browser MathML support, with hidden MathML always enabled so screen readers can announce formulas; removed the non-functional expression explorer, braille and read-aloud options from the MathJax menu
- Static distribution: removed unused resources, duplicated bundles and unreachable third-party files, and improved compression of the largest datasets
- Static Docker image: compressed content is now served, reducing download sizes by around 65%
- The "Import iDevice" button is now hidden until the feature is available

### Fixed

- SCORM 1.2: exported pages no longer rely on browser `onunload` and `onbeforeunload` handlers, preventing scores from being lost in Moodle
- SCORM: opening a page no longer records a score of zero and a failed result
- SCORM: leaving an untouched page no longer prevents the rest of the package from saving its results
- SCORM: results now reach the platform index without requiring the whole page to be completed
- SCORM: pass or fail results no longer depend on the order of activities on the page
- SCORM: fixed the buttons that jump to the previous and next page of the same level in Moodle, for projects with nested pages
- SCORM: activity weights are now correctly applied to the page score
- SCORM: restarting an activity now clears its previous score and result in the platform
- SCORM: pages completed after resuming are now correctly marked as finished in the platform index
- SCORM: Interactive Video now registers when the page loads, ensuring all its activities are included in the page score
- SCORM: activities no longer score automatically when the page loads or lose their score when they finish
- SCORM: moving between page contents no longer marks the page as completed
- Workarea: fixed failures when dragging an iDevice into a page while its content is being refreshed
- Workarea: selecting a different page while an iDevice editor is opening no longer shows an unsaved-changes alert
- iDevices: activities made up of several scripts, such as the 360° panorama viewer and Select media files, now load correctly
- iDevices: closing an activity editor no longer causes errors from actions that are still in progress
- iDevices: Before-After, Hidden image, Map and Drag & Drop activities no longer fail when the page is left while they are loading
- TinyMCE: fixed failures in the paste-code, media and definition-list tools when the editor or dialog has already been closed
- True/False iDevice: iDevices placed after it in the same block are no longer lost in exported content
- True/False iDevice: fixed errors when answering and corrected score reporting
- True/False iDevice: activities imported from eXeLearning 2.x now use the project's language instead of English
- Form iDevice: the Check button now works as soon as the activity is displayed
- Progress Report iDevice: fixed course maps in exported packages, scores on duplicated pages, activity order and page links
- Sort iDevice: fixed its height and the count of correctly positioned items
- iDevice editing: fixed digit limits in time and percentage fields in eight iDevices
- Export and preview: after upgrading eXeLearning, the browser no longer reuses cached files from the previous version
- Export and preview: cached libraries and styles are now reused between reloads, and outdated copies are removed automatically
- Export: the theme stylesheet is now loaded last in single-page exports, preventing it from being overridden
- Export: the `nav=false` parameter no longer discards teacher mode, xAPI credentials or other URL parameters, and search results now preserve the parameters used to open the page
- Effects: fixed the timeline opening and closing again on a single click
- Neo and Flux styles: fixed responsive layout detection
- Styles: fixed a misnamed icon in Neo; all styles except Universal now provide the same 50 icons under the same names
- Styles: theme icons are always sorted alphabetically in the block icon picker
- Styles: reviewed the licences of third-party materials used in styles, updated their credits and include the required licences with every style
- File → Open: fixed the colours of the Delete button
- Admin panel: fixed the contrast of the Source column in Styles Management
- Preview: PDFs embedded in a Text iDevice are now displayed correctly in Docker and static deployments
- Preview: fixed timeouts caused by outdated preview workers after upgrading eXeLearning
- Math: fixed inconsistencies caused by mixing incompatible MathJax versions and reduced the size of exports containing formulas
- Math editor: formula previews are now announced correctly by screen readers instead of as unlabelled images
- Math editor: the menu editor no longer downloads part of its interface from external services, so it also works in offline and desktop installations
- Mermaid: the library is now loaded while the diagram is being edited, preventing delays when the activity is closed or saved
- Import: activities with damaged data now retain their original content instead of being emptied, and the user is notified
- Import: the "Missing files" notice no longer lists files that only existed in an outdated copy of html-type activities (Map, Flipcards, Select media files…)
- Uploads: large files are now staged in the configured data directory instead of the application folder
- Sign-in no longer slows down the rest of the server when many users log in simultaneously
- OpenID Connect: consent is now handled entirely by the identity provider, avoiding repeated consent prompts and allowing non-administrative users to sign in
- Collaboration: closed connections are now released, preventing servers from accumulating them
- Fixed misaligned translations that showed unrelated texts in Catalan (CA), German (DE), Esperanto (EO), Galician (GL), Italian (IT), Portuguese (PT), Romanian (RO) and Valencian (VA), affecting True/False activities, the AI question generator, the math editor, rubrics and download blocks
- Basque (EU) translation: fixed typos, wording and missing formatting placeholders
- Italian (IT) and Portuguese (PT) translations: restored missing formatting placeholders

### Upgraded

- fast-xml-parser: 5.4.1 → 5.11.1
- mathjax: 3.2.2 → 4.1.3
- edicuatex: 1.4.1 → 1.5.5
- pdfjs-dist: 6.2.108 → 6.3.289
- mermaid: 11.12.3 → 11.17.2
- @xmldom/xmldom: 0.9.10 → 0.9.12
- jose: 6.1.3 → 6.2.10
- i18n: 0.15.3 → 0.15.4
- sass: 1.97.3 → 1.103.1
- electron: 43.2.0 → 44.2.0
- electron-context-menu: 4.1.2 → 5.0.0
- @biomejs/biome: 2.4.5 → 2.5.11
- mysql2: 3.18.2 → 3.23.4
- y-websocket: 3.0.0 → 3.1.0

### Removed

- Deprecated `@elysiajs/cookie` dependency and unnecessary type stub packages
- Exported packages no longer emit xAPI statements. The emitter had no known consumer after Moodle tracking was consolidated on SCORM; SCORM tracking and grading are unchanged, and already-exported packages keep working because they bundle their own runtime

---

## v4.0.4

404 Not Found. The requested release was not found in this project.

---

## v4.0.3 – 2026-08-06

### Added

- New File Attachments iDevice for attaching one or more files to a page
- GeoGebra iDevice: width and height controls are now available in General Settings
- LOMLOE iDevice: added official curriculum dataset for Euskadi / País Vasco (ES-PV)
- Slide iDevice: added keyboard undo/redo, multi-object selection and fine positioning with the keyboard
- Link Validator: improved link validation with more reliable results
- Import: activities with missing asset files now report the affected references
- Reviewed and completed Spanish (ES) translation
- Added automated placeholder translations for new strings in incomplete translations

### Changed

- Collaboration: improved the autosave status indicator and reduced the autosave delay

### Fixed

- The unsaved-changes warning no longer appears when closing a project immediately after saving
- Rubric iDevice: restored cell editing from the pencil button and prevented edit dialogs from blocking the rest of the work area
- iDevices: fixed activity data corruption caused by image references stored in HTML attributes
- iDevices: invalid or damaged activities no longer prevent the rest of the page from loading
- iDevices: invalid activity data is now rejected before saving, preserving the last valid version of the activity
- Game iDevices: interrupted or invalid saves no longer erase activity content, preserving the last valid version
- Game iDevices: activities with missing questions now render correctly without breaking the page
- Game iDevices: media references are no longer stored as temporary links that become invalid after reloading
- Classify iDevice: cards containing only audio can now be saved correctly
- Slide iDevice: fixed text cursor positioning while editing
- Workarea: iDevices can now be edited correctly when sharing a block with videos or other large content
- File Manager: the Insert button is now enabled only while editing an iDevice
- Image Optimizer: the confirmation button now matches the size of the other modal buttons
- Text iDevice: subtitle files can now be uploaded for videos, with `.srt` files automatically converted to WebVTT for correct display in preview and exported content
- Media: fixed YouTube and Vimeo embeds failing with Error 153 in exported content
- Import: legacy Dropdown and Cloze iDevice images are now displayed correctly
- Import: fixed page content assignment when importing legacy projects
- Import: LaTeX control sequences are now preserved correctly when importing legacy `.elp` projects
- Desktop: `.elpx` projects containing large assets, such as long videos, can now be imported
- Desktop: fixed a startup crash caused by a missing internal module
- Export: the Download Source File iDevice now generates complete `.elpx` projects that can be reopened and edited
- Export: LaTeX now renders correctly in FX tab labels
- Export: FX effects such as tabs and accordions now work correctly in Form and Magnifier iDevices
- The page footer is now hidden by default when it contains no content or license information
- Link Validator: fixed false broken-link reports for links that cannot be checked by the browser
- LOMLOE iDevice: restored competencia-level operational descriptors in the curriculum browser
- LOMLOE iDevice: fixed display issues between adjacent PDF sections

### Upgraded

- ioredis: 5.11.1 → 6.0.0
- jsdom: 29.1.1 → 30.0.1
- kysely-bun-worker: 1.2.1 → 2.0.1
- pdfjs-dist: 6.1.200 → 6.2.108
- typescript: 6.0.3 → 7.0.2

---

## v4.0.2 – 2026-07-07

### Added

- iDevice edit mode now expands to fill the work area, keeping the toolbar visible and preventing background page scrolling
- Page titles can now be renamed directly from the workspace
- LOMLOE iDevice: added official curriculum datasets for Navarra (ES-NC) and Comunitat Valenciana (ES-VC)
- Mermaid iDevice: added configurable maximum diagram width and height
- Exported packages now emit xAPI statements for LMS activity tracking and direct LRS reporting
- File → New: improved the unsaved-changes confirmation dialog with clearer wording and action labels
- Desktop: added a new File → Close menu option
- Authentication: OIDC endpoints are now automatically discovered from `OIDC_ISSUER` when not configured individually
- Reviewed and completed Spanish (ES) translation
- Added automated placeholder translations for new strings in incomplete translations

### Changed

- LOMLOE iDevice: the Galicia (ES-GA) and Extremadura (ES-EX) curriculum datasets are temporarily disabled pending confirmation for reactivation

### Fixed

- Security: multiple hardening improvements across path validation, authentication, SSRF protection, XSS sanitisation, data persistence and resource limits
- Security: enhanced protections against cross-tenant asset deletion and unauthorised file uploads; improved export filename handling for non-Latin titles
- Collaboration: shared Yjs changes are now saved correctly during collaborative sessions
- Collaboration: shared assets are now identified consistently, preventing image loss
- Collaboration: fixed data loss affecting collaborative editing across day changes
- Collaboration: shared and collaborative projects are no longer deleted during session cleanup
- Collaboration: the file manager no longer loses the current selection when a remote change refreshes the asset list
- Assets without a file extension are now served with the correct MIME type, preventing unintended PDF downloads
- Share dialog: the people-with-access list now scrolls correctly within the modal
- Link Validator and Resource Report: Download CSV now works correctly
- The iDevices panel is now disabled when the selected page is the document root
- LOMLOE iDevice: improved table header hover contrast for better readability
- Electrical Circuits iDevice: corrected the AI prompt identifier and fixed rendering of Ω and other Greek and mathematical symbols
- Electrical Circuits iDevice: fixed iDevice name translations
- Magnifier iDevice: fixed image paths in exports so images are displayed correctly in HTML output
- 3DMol iDevice: molecule files are now supported in the file manager and viewer
- 3DMol iDevice: the Add iDevice menu is no longer obscured by the 3D viewer canvas
- 3D Viewer iDevice: fixed a display issue affecting models in exported content
- Preferences: improved the language-change warning in static and offline mode so it accurately describes the required steps before reloading
- Tooltips and lightbox links inside accordions and other effects now initialise correctly
- iDevice icon selector: improved contrast across all styles
- Styles from `.elpx` projects can now be downloaded from the style manager
- Nova style: teacher-only iDevices are now highlighted with a yellow border in the work area
- Export: iDevice structure properties are now preserved when single-box content is exported and re-imported
- Export: internal page links in `content.xml` are now preserved across exports and imports
- Export: LaTeX now renders correctly in interactive iDevices in preview and all export formats
- Export: pre-rendered LaTeX equations are now aligned correctly with surrounding text
- Export: the license footer no longer inherits the global content font
- Export: the accessibility toolbar is now included in IMS, SCORM and EPUB exports
- Export: duplicate assets are no longer included in self-contained HTML exports
- Desktop: fixed a duplicate Save As dialog when downloading PDF files generated from HTML assets in Electron

### Upgraded

- electron: 42.5.2 → 43.0.0
- esbuild: 0.27.7 → 0.28.1
- pdfjs-dist: 6.0.227 → 6.1.200

### Removed

- Removed the `<downloadable>` option from style `config.xml`; styles are now always downloadable
- `lightbox` links no longer use the JavaScript media player for video and audio playback

---

## v4.0.1 – 2026-06-09

### Added

- New Adaptative Quiz iDevice with adaptive assessment, SCORM tracking and AI-assisted question generation
- New Markdown Text iDevice with advanced Markdown and LaTeX support
- New 3D Viewer iDevice for interactive 3D model files
- New 3DMol iDevice for interactive 3D molecular visualisation
- New Electrical and Electronic Circuits iDevice
- New LOMLOE Curriculum Concretion iDevice for Spanish curriculum alignment
- New 360° Panorama Viewer iDevice with multi-scene virtual tour support
- New Slide iDevice for creating interactive presentations
- Code highlighter: added support for Arduino, Bash, Batch, C#, Docker, Git, Less, Markdown, Markup Templating, Mermaid, PowerShell, Twig and TypeScript
- Code highlighter: updated dark mode theme
- Preview panel: added mobile and desktop viewport toggle
- Workarea: support for opening .elpx, .elp and .zip files by drag and drop
- Advanced folder mode for opening and saving .elpx projects as unpacked directories
- Screenshot selector added to the Project Properties dialog
- Preferences: personal default style for new projects
- Admin panel: support for updating styles
- Exports and static editor bundle size reduced by optimising bundled raster image assets
- Reviewed and completed Spanish (ES) translation
- Reviewed existing Basque (EU) translation
- Added automated placeholder translations for new strings in incomplete translations

### Fixed

- Security improvements in ZIP extraction
- Security improvements in API authentication and access control
- Auth: disabled users can no longer log in using password authentication
- Auth: updated CAS integration demo server URL
- Export: removed duplicate assets in saved and exported packages
- Export issues when the assets directory is missing
- Export: consistent license footer across single-page exports
- Export: "Made with eXeLearning" link now displayed in the content language instead of always in Spanish
- BASE_PATH compatibility with workarea assets
- TinyMCE relative URL resolution issues
- Legacy .elp import: preserved indentation inside `<pre>` blocks
- ELPX import: preserved code block content containing escaped HTML-like tags
- Page, block and iDevice ID consistency across save and export operations
- Platform export improvements for Moodle ODE packages
- Downloaded filenames containing non-ASCII characters
- Desktop: duplicate save dialogs when downloading file assets
- Preview: ELPX source download handler issues
- Workarea: page render crashes caused by invalid CSS class values
- Flux style: improved submenu collapse behaviour and sidebar state
- Nova style: navigation sidebar improvements and presentation revision
- Crossword iDevice: auto-layout and mobile readability improvements
- Relate iDevice: LaTeX rendering on activity restart
- Select Media Files iDevice: audio speaker icon issue
- Quick Questions iDevice: shuffle issues in order-type options
- API v1 updateComponent endpoint issues
- API v1 project UUID assignment issues
- CI: improved reliability and diagnostics of Windows installer tests to prevent silent installation failures

### Upgraded

- electron: 41.5.0 → 42.0.0
- fabric (Slide iDevice): 6.9.1 → 7.4.0
- http-proxy-middleware: 3.0.5 → 4.0.0
- kysely: 0.28.17 → 0.29.2
- pdfjs-dist: 5.6.205 → 5.7.284
- PrismJS updated to 1.30.0

### Removed

- Dropbox and Google Drive upload integrations
- Legacy Node.js Docker support

---

## v4.0.0 – 2026-04-30

eXeLearning 4.0 is a complete rebuild of the application. Every part of the stack has been rethought, from the server runtime to the collaboration engine, the distribution model and the user interface. The following summarises the most significant changes since version 3.

### New technology stack

The server has been rewritten from scratch, moving from **PHP/Symfony/Mercure** to **Bun** (fast JavaScript/TypeScript runtime), **Elysia** (lightweight HTTP framework) and **Kysely** (type-safe SQL query builder). The result is a faster server with lower memory usage, improved concurrency under load and a significantly simpler codebase.

### Three ways to use eXeLearning

- **Team Edition**: server installation, full online editor with real-time collaboration, user management, persistent project storage and database-backed persistence
- **Personal Edition**: online, fully functional static Progressive Web App (PWA) that runs entirely in the browser
- **Desktop**: local installation on device, native applications for Linux, Windows and macOS, built with Electron

### New admin panel

A new admin panel provides real-time visibility into the application, including activity metrics, active users, maintenance mode control and customisation options (application title, favicon, custom head HTML, and assets). This functionality was not available in version 3.

### Collaborative editing

The Yjs-based collaborative engine has been substantially improved. Multiple synchronisation and concurrency issues from version 3 have been resolved, including shared project deletion by non-owners, editor state loss on remote changes and block reorder inconsistencies. Collaborative sessions are now more reliable and consistent.

### File Manager

The File Manager has been improved in both usability and functionality. New features include file search, sorting options and a reference counter that shows where each asset is used within a project.

### LMS and platform integration

Compatibility with the latest Moodle plugins has been improved. The editor can be embedded in platforms such as WordPress, Moodle, Omeka-S or Drupal using iframe and postMessage, with a well-defined integration API. Host platforms can inject admin-approved custom styles, override themes or block style imports without rebuilding the editor bundle.

### iDevices

Significant improvements across multiple iDevices:

- **Rubric**: PDF export, CSV import/export and SCORM score support
- **Games**: native audio recording using the device microphone
- **Classify**: maximum number of categories increased from 4 to 9
- **Sort**: correct validation of exercises with identical cards
- **Scrambled List**: configurable number of attempts
- **Case Study**: separate labels for shown/hidden feedback states
- **GeoGebra Activity**: options to display title and author
- **DigCompEdu**: new iDevice for digital competence assessment
- All iDevices now include a link to the online usage manual within the editing interface

### Interface, accessibility and exports

- Project thumbnails (`screenshot.png`) are automatically generated on each save and included in `.elpx` archives
- Accessibility improvements in exported content, including proper heading structure, a skip navigation link and correct `<title>` elements per page
- Improved responsive layout: modals, preview panel and navigation menus adapt to low-resolution screens
- Teacher Mode: teacher-only content now includes a visual indicator in the editor
- Pages, boxes and iDevices excluded from export are now visually marked in the work area; related presentation and functionality issues have been resolved
- Export metadata has been improved: `content.xml` now records the actual eXeLearning version, and license information has been standardised

### Performance and reliability

Peak memory usage during save, preview and export has been significantly reduced, particularly in large projects. Asset persistence is now more robust and reliable across different environments.

### Deployment

Deployment of the Team Edition has been simplified. Configuration options have been streamlined, and documentation covering installation, environment variables and upgrade procedures has been improved.

### Internationalization

All languages have been reviewed. Languages with complete translations: **es, eu, ca, va, gl, ro, it, pt**. All other supported languages include automated placeholder translations to ensure full interface coverage.

---

## v4.0.0-rc3 – 2026-04-27

### Added

- Themes: host integrations (WordPress, Moodle, Omeka-S) can now inject admin-approved custom styles, hide built-in styles, block automatic style imports and define a fallback theme via a `themeRegistryOverride` hook without rebuilding the editor bundle
- iDevices: a link to the online usage manual is now displayed in each iDevice editing interface

### Fixed

- Assets now persist correctly when eXeLearning is served over plain HTTP on externally accessible hosts (non-loopback environments); IndexedDB is used as fallback when the Cache API is unavailable in non-secure contexts
- Auth: `AUTH_CREATE_USERS` setting is now enforced in CAS and OpenID Connect SSO flows, returning 401 when automatic user creation is disabled
- Translation extraction mechanism now correctly generates valid XML XLF language files
- Themes: the "Imported styles" tab is hidden when theme imports are blocked by admin configuration
- Preview panel no longer overflows on screens below 992px width
- User dropdown menu shows only essential actions on mobile devices
- About, Preferences, Open file and File Manager modals now use responsive layout on mobile devices
- iDevices: edition messages now use Bootstrap dismissible alerts
- iDevices: the save dialog no longer appears twice when exporting questions in the desktop application
- iDevices: AI prompt examples preserve line breaks correctly
- iDevices: strings containing `%` are now correctly translated

### Upgraded

- uuid: 13.0.0 → 14.0.0

---

## v4.0.0-rc2 – 2026-04-22

### Added

- Projects now automatically generate a `screenshot.png` thumbnail on each save; included in `.elpx` archives and manageable from Project Properties
- Admin panel link added to the user dropdown menu for admin users
- Case Study iDevice: feedback button now supports separate labels for shown/hidden states using `Show|Hide` syntax (aligned with Text iDevice)
- Download Source File iDevice: progress bar displayed while preparing the file
- Rubric iDevice: add SCORM score support
- File Manager: single-file uploads now automatically select the uploaded file
- New `make translations-format` command to add `CDATA` tags where needed and normalize indentation in translation files
- Updated Galician (GL), Italian (IT), Romanian (RO), Basque (EU) and Valencian (VA) translations

### Fixed

- Exports no longer produce missing images when cached asset blobs are evicted under storage pressure
- Exported pages now include "Page title | Project title" in the `<title>` element for non-index pages
- Standardized license naming and reviewed license HTML rendering in exports
- Prevented machine-translated placeholder `~` from being included in exported HTML
- Rubric iDevice: resolved UI and accessibility issues
- Several iDevices: fixed LaTeX rendering issues
- TinyMCE: images no longer appear broken after paste or drag-and-drop uploads
- Workarea: content box minimize/restore arrows order corrected
- File Manager: asset reference count now updates correctly after deleting an image without reopening the project
- Export Page, Export Box and Export iDevice now correctly write files in the desktop app
- Block reorder arrows now move to the correct position in collaborative sessions
- Share modal: confirmation dialogs now use the application UI instead of the browser native dialog
- Static bundle: allow `?url=` imports without `.elpx`, `.elp`, or `.zip` file extension in pathname
- Desktop app: first save filename and last accessed folder are now preserved for subsequent saves in the same session
- Auto-updater now activates correctly on official beta and RC builds
- LMS integration: base64-encoded ELP resources sent via Moodle LTI are now correctly loaded on launch
- LMS integration: standalone controls (New, Open, Share, Save) are now hidden when running inside an LMS

### Upgraded

- @codecov/bundle-analyzer: 1.9.1 → 2.0.1
- actions/github-script: 8 → 9
- actions/upload-pages-artifact: 4 → 5
- esbuild: 0.27.7 → 0.28.0

---

## v4.0.0-rc1 – 2026-04-07

### Added

- Teacher-only content indicator now uses an icon instead of a border for clearer visual distinction
- Improved accessibility in exported content, including proper heading structure and a skip navigation link
- Prevent exposure of `blob:` URLs to users; `asset://` is now the only user-visible and persisted asset reference
- Updated Rubric iDevice: improved interface and added PDF download support and CSV import/export functionality
- Support for the `?url=` query parameter to open remote files in the static editor
- New admin dashboard with activity metrics and online users
- New `make translations-sort` command to reorder `<trans-unit>` elements in XLF files to match the order in `messages.en.xlf`
- Updated development documentation for the Translation System
- Updated Spanish (ES) translation
- Added automated placeholder translations for incomplete translations
- Full review of automated placeholder translations

### Fixed

- TinyMCE: usability and accessibility improvements across the editor
- TinyMCE media plugin: YouTube Live and Shorts URLs are now correctly recognized
- TinyMCE: toolbar visibility is now preserved between editing sessions in the desktop app
- TinyMCE: missing CSS classes in the "Insert/Edit Attributes" selector
- Added warning when pasting content containing temporary `blob:` file references that will not work in other contexts
- Link validator now returns a clear error message instead of a generic `NetworkError`
- Checklist and Progress Report iDevices: fixed double save dialog and improved PDF/PNG output quality
- Sort iDevice: exercises with identical cards (same image, text or audio) are now correctly validated
- Definition lists inside animation effects now render correctly in the desktop version
- Legacy `.elp` internal links now work correctly in the workarea editor
- Platform name string incorrectly displayed in the online version
- Unsaved changes warning is now displayed in the application's language
- Link validation detects mixed-content (HTTP on HTTPS) requests and return a clear error message instead of a generic NetworkError
- Improved "User not found" error message with more helpful context
- "Made with eXeLearning" link and page counter preferences are now respected in exports
- Further reduction of peak memory usage during save, preview and export for large projects
- Universal style: updated information, removed unused font files and restored the "Made with eXeLearning" logo
- Incorrect cursor when "Allows to minimize/display content" option is disabled in box properties
- Admin panel presentation issues
- Minor presentation issues in the workarea

### Upgraded

- codecov/codecov-action: 5 → 6
- mozilla/pdf.js: 5.5.207 → 5.6.205
- typescript: 5.9.3 → 6.0.2
- xmldom/xmldom: 0.8.12 → 0.9.9

### Removed

- Homebrew distribution support

---

## v4.0.0-beta3 – 2026-03-23

### Added

- Games iDevices: native audio recording in the editor using the device microphone
- Complete iDevice: support for symbol answers (`<`, `>`, `=`)
- GeoGebra Activity iDevice: options to display title and author
- Maintenance mode: manage server maintenance state from the admin UI or CLI (`maintenance on/off/status`)
- Reduced dependencies and simplified script execution in development environments using Bun parallel scripts
- Makefile: warning when using a non-Bash shell on Windows (cmd/PowerShell)
- New repository-specific instruction system for AI coding agents working on eXeLearning
- Strings cleanup and revision
- Updated Catalan (CA), Galician (GL) and Spanish (ES) translations
- Added automated placeholder translations for incomplete translations

### Fixed

- Box titles were always displayed in dark color instead of adapting to the selected style
- Cross-page and same-page anchor links
- ABC music notation viewer presentation issues
- TinyMCE link plugin: unnecessary `id` attribute added to all links
- TinyMCE link plugin: "Include File Information" option did not retrieve file size and extension
- Table center alignment not applied in the "Nova" style
- prettyPhoto (`a[rel^='lightbox']`) issues with iframe, audio, and video
- Base style: document height in iframe increased unexpectedly
- Base style: iDevices with titles had no background color in edit mode
- Missing Accessibility Toolbar in projects without iDevices
- Incorrect icon colors in the Utilities menu
- License strings not translated in properties and export
- Download Source File iDevice: `.elpx` download broken in SCORM 1.2, SCORM 2004, and IMS Content Package exports
- Download Source File iDevice: compatibility with all available licenses
- Download Source File iDevice: URL updated to HTTPS
- Hidden Image iDevice: hide delay setting not applied at runtime
- Text iDevice: extra `exe-text` wrapper in exported content causing duplicate markup
- Collaborative editing: preserve active editor when a remote iDevice is created on the same page
- Collaborative editing: non-owners could delete shared projects
- File Manager: "Oldest first" / "Newest first" date sorting not working
- Theme downloads for styles installed from the admin panel returned 404
- Preview panel: file downloads lost original filename
- Untranslated strings in static bundle UI
- File > New / Open / Import flow in static mode and in the desktop app
- Fixed Electron save dialog fallback and remembered last selected filename
- Reduced peak memory usage during save, preview, and website export for large projects
- Downloaded files were sometimes saved with the wrong extension
- Fixed `.elpx` download issues in SCORM and IMS exports
- `make clean-local` command EBUSY error
- `make run-app` workflow: installed missing Electron libraries required at runtime
- Application crash on Chrome versions older than 105
- Excluded jsdom and its full dependency tree from the bundle
- Fixed Homebrew cask publish job
- CI/CD pipelines for forks: skip signing and external publishing when secrets are unavailable

### Upgraded

- electron: 40.8.0 → 41.0.0
- jsdom: 28.1.0 → 29.0.0
- vite: 7.3.1 → 8.0.0
- docker/build-push-action: 6 → 7
- docker/metadata-action: 5 → 6
- docker/setup-buildx-action: 3 → 4

### Removed

- open-cli-tools/concurrently dependency

---

## v4.0.0-beta2 – 2026-03-10

### Added

- Text iDevice: improve feedback detection with legacy compatibility (eXe 2.9)
- Classify iDevice: increase max categories from 4 to 9
- Download source file iDevice: auto-update Project Properties
- Magnifier iDevice: add image authorship and alt text
- Progress report iDevice: improve mobile responsiveness
- Scrambled list iDevice: add configurable number of attempts
- Use eXe modal instead of system `alert` for success messages when adding AI questions
- Visual distinction (temporary border) for Teacher Mode within the application
- Visual indicators for pages, boxes and iDevices that will not be visible in the export
- Zen and Nova styles: visual distinction for Teacher Mode
- Accessibility: underline links
- File Manager: use modal dialog instead of native `window.prompt()`
- CPU compatibility check for the Bun runtime with warning for incompatible CPUs
- Clean Yjs IndexedDB on tab close
- Known Issues documentation file
- Admin panel customization options: app title, favicon, head HTML, and assets
- Add `make translations-cleanup` command to remove obsolete translation strings
- Strings revision
- Complete translations: Galician (GL), Italian (IT), Spanish (ES), Romanian (RO) and Valencian (VA)

### Fixed

- Mixed languages on first launch
- File > New / Open / Import flow: fix issues in static mode and desktop app
- Pixelated application icons
- Desktop no longer closes silently with unsaved changes
- Boxes missing `.box-content` within eXe
- `common_i18n.js` not generated based on the package language
- Caps Lock key no longer triggers multi-selection
- Untranslated page counter
- Untranslated Previous/Next navigation buttons
- TinyMCE media type selection issue
- TinyMCE deleting part of link titles
- TinyMCE not displaying the default font-family name
- iDevice button issues when TinyMCE is in full-screen mode
- Teacher Mode related issues
- Duplicated results in the search tool
- Style icons: fix inconsistencies in file names
- Base style: presentation issues in preview
- Zen style: gap on first Text iDevice and unnecessary empty paragraphs
- Duplicated Accessibility Toolbar files
- Accessibility Toolbar presentation issues
- Embedded PDF and document links in preview mode
- Pinned preview: style presentation issues
- Preview in new window stopping after ~1 minute (Service Worker content loss)
- Game iDevices: mobile drag-and-drop issues and small screen visibility
- Progress report iDevice: data refresh and page order sync
- Select Media and Sort iDevices: media selection issues in cloned cards
- Page scroll position after saving an iDevice
- File Manager preview issue in WAF-protected environments
- Race condition causing Image Optimizer to get stuck in "Queued"
- Traversal vulnerability (Zip Slip) in the ZIP extraction logic
- Assets exported with unknown/unknown_N filenames
- `make translations` command not extracting some strings
- `make run-app` workflow: install missing Electron libraries to fix runtime errors
- Optimize asset check to use a single bulk database query
- Constraint error in PostgreSQL when syncing builtin themes
- MySQL/MariaDB syntax error in theme upsert
- Browser versions: use full reloads for online project transitions to avoid state collisions
- Desktop versions: make Save always prompt in Electron and reuse the last chosen filename
- Typo in Windows build package
- Homebrew push on release
- CI/CD pipelines for forks: skip signing and external publishing when secrets are unavailable

### Upgraded

- Bun upgraded to 1.3.10
- Updated multiple dependencies and devDependencies to their latest versions, including `dotenv`, `elysia`, `fast-xml-parser`, `ioredis`, `jsdom`, `kysely`, `lib0`, `mermaid`, `mysql2`, and development tools such as `@babel/core`, `electron`, and `esbuild`
- actions/download-artifact: 6 → 8
- actions/upload-artifact: 4 → 7
- docker/login-action: 3 → 4

### Removed

- Double-click handler for page properties to prevent unintended modal opening
- "Static Editor" removed from the title of the static version

---

## v4.0.0-beta1 - 2026-02-24

- First beta release of eXeLearning 4.0 ready for testing and collaboration. New backend built using Elysia, Bun, and Kysely.
