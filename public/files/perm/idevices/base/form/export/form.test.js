/**
 * Unit tests for form iDevice (export/runtime)
 *
 * Tests pure functions that don't depend on DOM manipulation:
 * - formatTime: Converts seconds to mm:ss or hh:mm:ss format
 * - generateRandomId: Generates unique random ID
 * - compare2Words: Compares words with 1 character tolerance
 * - mergeFields: Merges object fields
 * - escapeForCallback: Escapes JSON for callback
 */

/* eslint-disable no-undef */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Helper to load export iDevice file and expose $form globally.
 * Replaces 'var $form' with 'global.$form' to make it accessible.
 */
function loadExportIdevice(code) {
  const modifiedCode = code.replace(/var\s+\$form\s*=/, 'global.$form =');
  // eslint-disable-next-line no-eval
  (0, eval)(modifiedCode);
  return global.$form;
}

describe('form iDevice export', () => {
  let $form;

  beforeEach(() => {
    global.$form = undefined;

    const filePath = join(__dirname, 'form.js');
    const code = readFileSync(filePath, 'utf-8');

    $form = loadExportIdevice(code);
  });

  describe('escapeHtmlText / escapeHtmlAttr', () => {
    it('escapes <, > and & in text', () => {
      expect($form.escapeHtmlText('A<B')).toBe('A&lt;B');
      expect($form.escapeHtmlText('x>y')).toBe('x&gt;y');
      expect($form.escapeHtmlText('a && b')).toBe('a &amp;&amp; b');
      expect($form.escapeHtmlText('A + B > C+D && 4')).toBe('A + B &gt; C+D &amp;&amp; 4');
    });

    it('escapes double quotes for attributes', () => {
      expect($form.escapeHtmlAttr('a"b<c')).toBe('a&quot;b&lt;c');
    });

    it('handles null/undefined', () => {
      expect($form.escapeHtmlText(null)).toBe('');
      expect($form.escapeHtmlText(undefined)).toBe('');
    });
  });

  describe('getProcessTextSelectionQuestion escaping', () => {
    it('renders plain-text symbols without changing the stored answers', () => {
      $form.replaceResourceDirectoryPaths = (_data, text) => text;
      const data = {
        msgs: { msgSingleSelectionHelp: 'single', msgMultipleSelectionHelp: 'multiple' },
      };
      const answers = [
        [true, 'a = b && c>a y & b<a'],
        [false, 'b<a Adias'],
        [false, 'say "A<B"'],
      ];

      document.body.innerHTML = $form.getProcessTextSelectionQuestion(
        '<p>Q</p>',
        'radio',
        answers,
        data,
      );

      const labels = [...document.querySelectorAll('.selection-buttons-container label')];
      const inputs = [...document.querySelectorAll('.selection-buttons-container input')];

      expect(labels.map(label => label.textContent)).toEqual(answers.map(answer => answer[1]));
      expect(inputs.map(input => input.value)).toEqual(answers.map(answer => answer[1]));
      expect(answers).toEqual([
        [true, 'a = b && c>a y & b<a'],
        [false, 'b<a Adias'],
        [false, 'say "A<B"'],
      ]);
    });
  });

  describe('legacy question behavior', () => {
    function render(...questionsData) {
      $form.replaceResourceDirectoryPaths = (_data, text) => text;
      const data = { id: 'legacy', questionsData, msgs: $form.msgs };
      document.body.innerHTML = `
        <div id="frmMainContainer-legacy">
          <div id="form-questions-legacy">${$form.generatePage(questionsData, data)}</div>
          <button id="form-button-show-answers-legacy">Show</button>
        </div>`;
      $form.bindInstantMarking(data);
      return data;
    }

    afterEach(() => {
      document.body.replaceChildren();
    });

    it('replaces feedback after each check and keeps only the selected explanation', () => {
      const data = render({
        activityType: 'selection', selectionType: 'single', baseText: 'Question',
        answers: [[false, 'A', '<p>First</p>'], [true, 'B', '<b>Second</b>'], [false, 'C']],
      });
      const radios = document.querySelectorAll('input');
      const feedback = () => document.querySelector('.form-feedback-message').textContent.trim();
      $form.checkAllQuestions(data);
      expect(feedback()).toBe(data.msgs.msgKO);
      radios[0].checked = true;
      $form.checkAllQuestions(data);
      expect(feedback()).toBe('First');
      radios[1].checked = true;
      $form.checkAllQuestions(data);
      expect(feedback()).toBe('Second');
      expect(data.rightQuestions).toBe(1);
      radios[2].checked = true;
      $form.checkAllQuestions(data);
      expect(feedback()).toBe(data.msgs.msgKO);
      expect(document.querySelectorAll('.form-feedback-message')).toHaveLength(1);
    });

    it.each(['single', 'multiple'])('counts a %s selection question with no options as wrong', (selectionType) => {
      const data = render({ activityType: 'selection', selectionType, baseText: 'Question', answers: [] });
      $form.checkAllQuestions(data);
      expect(data).toMatchObject({ rightQuestions: 0, wrongQuestions: 1, totalQuestions: 1 });
      expect(document.querySelector('.form-feedback-wrong')).not.toBeNull();
    });

    it('never scores a single-choice question saved with no right answer', () => {
      const data = render({
        activityType: 'selection', selectionType: 'single', baseText: 'Question',
        answers: [[false, 'A'], [false, 'B']],
      });
      $form.checkAllQuestions(data);
      expect(data.rightQuestions).toBe(0);
      document.querySelector('input').checked = true;
      $form.checkAllQuestions(data);
      expect(data.rightQuestions).toBe(0);
    });

    it('still scores a blank answer to a multiple-choice question with no right answer', () => {
      const data = render({
        activityType: 'selection', selectionType: 'multiple', baseText: 'Question',
        answers: [[false, 'A'], [false, 'B']],
      });
      $form.checkAllQuestions(data);
      expect(data.rightQuestions).toBe(1);
    });

    it('keeps the common feedback for checkboxes and safely renders option images', () => {
      const image = { src: 'one.png', alt: 'A "quote" < 3', width: '80', height: 'bad' };
      const question = {
        activityType: 'selection', selectionType: 'multiple', baseText: 'Select both',
        answers: [[true, '', '', [image]], [true, 'B', '<img src="two.png">']],
        suggestion: '<img src="three.png">', feedbackRight: 'Both',
      };
      const data = render(question);
      const img = document.querySelector('label img');
      expect(img.getAttribute('alt')).toBe(image.alt);
      expect(img.getAttribute('width')).toBe('80');
      expect(img.hasAttribute('height')).toBe(false);
      document.querySelectorAll('input').forEach(input => { input.checked = true; });
      $form.checkAllQuestions(data);
      expect(document.querySelector('.form-feedback-message').textContent.trim()).toBe('Both');
      const media = document.createElement('div');
      media.innerHTML = $form.extractMediaElements([question]);
      expect([...media.querySelectorAll('a')].map(a => a.getAttribute('href')))
        .toEqual(['one.png', 'two.png', 'three.png']);
    });

    it('preserves literal pipes in legacy answers and native alternative lists', () => {
      expect($form.fillAlternatives('A|B', { legacyCloze: {} })).toEqual(['A|B']);
      expect($form.fillAlternatives('A|B', {})).toEqual(['A', 'B']);
      expect($form.fillAlternatives('|A||B|', { legacyCloze: {} })).toEqual(['A', 'B']);
    });

    it('marks instant gaps, rejects empty alternatives and resets their state', () => {
      const data = render({
        activityType: 'fill', baseText: '<u>|Red|Rouge|</u> <u>live</u> <u>a</u>',
        legacyCloze: { instantMarking: true, showScore: false },
      });
      const [color, verb, letter] = document.querySelectorAll('.fillInput');
      const type = (input, value) => {
        input.value = value;
        input.dispatchEvent(new Event('input'));
      };
      type(color, ' rouge ');
      expect(color.value).toBe('Rouge');
      expect(color.getAttribute('aria-invalid')).toBe('false');
      type(verb, 'liv');
      expect(verb.getAttribute('aria-invalid')).toBe('true');
      type(letter, 'a');
      type(letter, '');
      expect(letter.hasAttribute('aria-invalid')).toBe(false);
      $form.checkAllQuestions(data);
      expect(data).toMatchObject({ rightQuestions: 1, totalQuestions: 3, wrongQuestions: 2 });
      const hide = vi.spyOn($form, 'hideScore');
      $form.showScore(50, data);
      expect(hide).toHaveBeenCalledWith(data.id);
      $form.setBehaviourButtonShowAnswers(data);
      document.getElementById('form-button-show-answers-legacy').click();
      expect(color.value).toBe('Red — Rouge');
      expect(verb.value).toBe('live');
      expect(verb.hasAttribute('aria-invalid')).toBe(false);
      $form.saveScormScore = vi.fn();
      $form.rebootGame(data);
      expect(color.value).toBe('');
      expect(color.hasAttribute('aria-invalid')).toBe(false);
      expect(data.totalQuestions).toBe(0);
    });

    it.each([
      ['|Sol|sol|', 'Sol — sol'],
      [' |a|b|c| ', 'a — b — c'],
      ['|Sol|', '|Sol|'],
      ['|a||b|', '|a||b|'],
      ['|', '|'],
      ['Sol|sol', 'Sol|sol'],
    ])('shows the eXe 2.9 solution of the legacy gap %s', (stored, shown) => {
      expect($form.legacyClozeSolution(stored)).toBe(shown);
    });

    it('shows every alternative of a gap, as each format stores them', () => {
      const data = render(
        { activityType: 'fill', baseText: '<u>|Sol|sol|</u>', legacyCloze: { instantMarking: false } },
        { activityType: 'fill', baseText: '<u>red|rouge</u>' },
      );
      $form.setBehaviourButtonShowAnswers(data);
      document.getElementById('form-button-show-answers-legacy').click();

      expect([...document.querySelectorAll('.fillInput')].map(input => input.value)).toEqual(['Sol — sol', 'red|rouge']);
    });

    it('checks strict and case-sensitive gaps only on submit, alongside a native form', () => {
      const data = render(
        { activityType: 'fill', baseText: '<u>Energy</u> <u>East</u> <u>|a|b|</u>',
          legacyCloze: { instantMarking: false }, strict: true, capitalization: true },
        { activityType: 'fill', baseText: '<u>live</u> <u>town</u>' },
      );
      const inputs = document.querySelectorAll('.fillInput');
      ['Enerxy', 'east', '', 'liv', 'TOWN'].forEach((value, i) => {
        inputs[i].value = value;
        inputs[i].dispatchEvent(new Event('input'));
      });
      expect(document.querySelector('[aria-invalid]')).toBeNull();
      $form.checkAllQuestions(data);
      expect(data).toMatchObject({ rightQuestions: 1, totalQuestions: 4, wrongQuestions: 3 });
      expect(inputs[0].getAttribute('aria-invalid')).toBe('true');
      expect(inputs[3].value).toBe('liv');
      inputs[1].value = 'East';
      inputs[2].value = 'b';
      inputs[4].value = 'xx';
      $form.checkAllQuestions(data);
      expect(data).toMatchObject({ rightQuestions: 2, totalQuestions: 4, wrongQuestions: 2 });
    });

    it('rejects spaces around a strict legacy answer, as eXe 2.9 did, and ignores them in native forms', () => {
      const data = render(
        { activityType: 'fill', baseText: '<u>Energy</u>', legacyCloze: { instantMarking: false }, strict: true },
        { activityType: 'fill', baseText: '<u>town</u>', strict: true },
      );
      const [legacy, native] = document.querySelectorAll('.fillInput');
      legacy.value = ' Energy ';
      native.value = ' town ';
      $form.checkAllQuestions(data);
      expect(legacy.getAttribute('aria-invalid')).toBe('true');
      expect(data).toMatchObject({ rightQuestions: 1, totalQuestions: 2, wrongQuestions: 1 });
      legacy.value = 'Energy';
      $form.checkAllQuestions(data);
      expect(data).toMatchObject({ rightQuestions: 2, totalQuestions: 2, wrongQuestions: 0 });
    });

    it.each([
      ['live', 'liv', false], ['word', 'wore', false], ['energy', 'enexxy', true],
      ['energy', 'xenergy', true], ['energy', 'nergy', true], ['energy', 'en', false],
      ['energy', 'computer', false], ['energy', 'abcdefghijkl', false],
    ])('compares 2.9 answers %s and %s using the legacy tolerance', (answer, guess, expected) => {
      expect($form.matchesLegacyCloze(answer, guess)).toBe(expected);
    });

    it.each([
      ['book', 'bok', true], ['book', 'books', true], ['book', 'bock', true],
      ['book', 'cok', false], ['book', 'books!', false], ['😀ab', '😀ac', true],
    ])('preserves one-edit tolerance for native answers %s and %s', (answer, guess, expected) => {
      expect($form.withinOneEdit(answer, guess)).toBe(expected);
    });
  });

  describe('formatTime', () => {
    it('formats seconds to mm:ss format', () => {
      expect($form.formatTime(0)).toBe('00:00');
      expect($form.formatTime(30)).toBe('00:30');
      expect($form.formatTime(60)).toBe('01:00');
      expect($form.formatTime(90)).toBe('01:30');
    });

    it('pads single digit minutes and seconds with zero', () => {
      expect($form.formatTime(65)).toBe('01:05');
      expect($form.formatTime(5)).toBe('00:05');
    });

    it('handles times under an hour', () => {
      expect($form.formatTime(3599)).toBe('59:59');
    });

    it('formats to hh:mm:ss for times >= 1 hour', () => {
      expect($form.formatTime(3600)).toBe('01:00:00');
      expect($form.formatTime(3661)).toBe('01:01:01');
      expect($form.formatTime(7200)).toBe('02:00:00');
    });

    it('handles large time values', () => {
      expect($form.formatTime(36000)).toBe('10:00:00');
      expect($form.formatTime(86399)).toBe('23:59:59');
    });
  });

  describe('generateRandomId', () => {
    it('returns a string', () => {
      const result = $form.generateRandomId();
      expect(typeof result).toBe('string');
    });

    it('contains timestamp and letters separated by dash', () => {
      const result = $form.generateRandomId();
      expect(result).toMatch(/^\d+-[A-Z0-9]+$/);
    });

    it('generates unique IDs on subsequent calls', () => {
      const id1 = $form.generateRandomId();
      const id2 = $form.generateRandomId();
      // IDs should be different (timestamp changes or random part differs)
      // In rare cases they could be the same, so we generate more
      const ids = new Set([id1, id2]);
      for (let i = 0; i < 10; i++) {
        ids.add($form.generateRandomId());
      }
      // At least some IDs should be unique
      expect(ids.size).toBeGreaterThan(1);
    });

    it('has correct format structure', () => {
      const result = $form.generateRandomId();
      const parts = result.split('-');
      expect(parts).toHaveLength(2);
      expect(parts[0]).toMatch(/^\d+$/); // timestamp
      expect(parts[1]).toMatch(/^[A-Z0-9]+$/); // random letters
    });
  });

  describe('compare2Words', () => {
    it('returns true for identical words', () => {
      expect($form.compare2Words('hello', 'hello')).toBe(true);
      expect($form.compare2Words('test', 'test')).toBe(true);
    });

    it('returns true for words with one character difference', () => {
      expect($form.compare2Words('hello', 'hallo')).toBe(true);
      expect($form.compare2Words('test', 'tast')).toBe(true);
      expect($form.compare2Words('word', 'wurd')).toBe(true);
    });

    it('returns false for words with different lengths', () => {
      expect($form.compare2Words('hello', 'hell')).toBe(false);
      expect($form.compare2Words('hi', 'hello')).toBe(false);
    });

    it('returns false for words with more than one difference', () => {
      expect($form.compare2Words('hello', 'hxxlo')).toBe(false);
      expect($form.compare2Words('test', 'best')).toBe(true); // only 1 diff
      expect($form.compare2Words('test', 'bast')).toBe(false); // 2 diffs
    });

    it('handles empty strings', () => {
      expect($form.compare2Words('', '')).toBe(true);
    });

    it('handles single character words', () => {
      expect($form.compare2Words('a', 'a')).toBe(true);
      expect($form.compare2Words('a', 'b')).toBe(true); // 1 diff allowed
    });

    it('is case sensitive', () => {
      expect($form.compare2Words('Hello', 'hello')).toBe(true); // only 1 diff
      expect($form.compare2Words('HELLO', 'hello')).toBe(false); // 5 diffs
    });
  });

  describe('updateConfig', () => {
    beforeEach(() => {
      eXe.app.isInExe = vi.fn(() => false);
      eXe.app.getIdeviceInstalledExportPath = vi.fn(() => '/idevices/form/');
      document.body.innerHTML = '';
    });

    // An activity whose saved data was lost or discarded arrives as {}, and the
    // shared getQuestions helper hands back an empty array for it.
    it('normalises missing questions to an empty list', () => {
      let result;

      expect(() => {
        result = $form.updateConfig({}, 'form-1');
      }).not.toThrow();

      expect(result.questionsData).toEqual([]);
      expect(result.numberQuestions).toBe(0);
    });

    it('does not throw when there is no saved data at all', () => {
      expect(() => $form.updateConfig(undefined, 'form-1')).not.toThrow();
    });

    // The mode used to be flattened to 1 here, and this line — not the editor —
    // was what actually kept manual mode out of this iDevice: hiding the radio
    // was CSS, which anyone could undo and save a 2 through. The option is
    // offered now, so a 2 has to survive the load or the button would never
    // appear and the activity would grade the learner behind it.
    it.each([
      [2, 2],
      [1, 1],
      [0, 0],
    ])('keeps a stored SCORM mode of %s', (stored, expected) => {
      expect($form.updateConfig({ isScorm: stored }, 'form-1').isScorm).toBe(expected);
    });

    // The legacy shape carries a boolean, which can only ever mean automatic.
    it('falls back to the legacy saveScore flag when no mode is stored', () => {
      expect($form.updateConfig({ scorm: { saveScore: true } }, 'form-1').isScorm).toBe(1);
      expect($form.updateConfig({ scorm: { saveScore: false } }, 'form-1').isScorm).toBe(0);
    });
  });

  describe('renderBehaviour', () => {
    beforeEach(() => {
      eXe.app.isInExe = vi.fn(() => false);
      eXe.app.getIdeviceInstalledExportPath = vi.fn(() => '/idevices/form/');
      document.body.innerHTML = '<div id="form-questions-form-1"></div>';
    });

    // getQuestions now yields [] rather than undefined, so the early return has
    // to test for emptiness instead of falsiness.
    it('renders nothing when the activity has no questions', () => {
      const getHtmlFormView = vi.spyOn($form, 'getHtmlFormView');

      expect(() => $form.renderBehaviour({}, 0, 'form-1')).not.toThrow();

      expect(getHtmlFormView).not.toHaveBeenCalled();
      getHtmlFormView.mockRestore();
    });
  });

  describe('mergeFields', () => {
    it('returns obj2 if obj1 is null', () => {
      const obj2 = { a: 1, b: 2 };
      expect($form.mergeFields(null, obj2)).toBe(obj2);
    });

    it('returns obj2 if obj1 is undefined', () => {
      const obj2 = { a: 1, b: 2 };
      expect($form.mergeFields(undefined, obj2)).toBe(obj2);
    });

    it('adds missing fields from obj2 to obj1', () => {
      const obj1 = { a: 1 };
      const obj2 = { b: 2, c: 3 };
      const result = $form.mergeFields(obj1, obj2);
      expect(result.a).toBe(1);
      expect(result.b).toBe(2);
      expect(result.c).toBe(3);
    });

    it('does not overwrite existing fields in obj1', () => {
      const obj1 = { a: 1, b: 'original' };
      const obj2 = { b: 'new', c: 3 };
      const result = $form.mergeFields(obj1, obj2);
      expect(result.b).toBe('original');
      expect(result.c).toBe(3);
    });

    it('returns obj1 reference (mutates obj1)', () => {
      const obj1 = { a: 1 };
      const obj2 = { b: 2 };
      const result = $form.mergeFields(obj1, obj2);
      expect(result).toBe(obj1);
    });

    it('handles empty objects', () => {
      const obj1 = {};
      const obj2 = { a: 1 };
      const result = $form.mergeFields(obj1, obj2);
      expect(result.a).toBe(1);
    });
  });

  describe('escapeForCallback', () => {
    it('escapes backslashes', () => {
      const result = $form.escapeForCallback({ path: 'C:\\path' });
      expect(result).toContain('\\\\');
    });

    it('escapes double quotes', () => {
      const result = $form.escapeForCallback({ text: 'say "hello"' });
      expect(result).toContain('\\"');
    });

    it('returns valid escaped JSON string', () => {
      const obj = { a: 1, b: 'test' };
      const result = $form.escapeForCallback(obj);
      expect(typeof result).toBe('string');
    });

    it('handles nested objects', () => {
      const obj = { outer: { inner: 'value' } };
      const result = $form.escapeForCallback(obj);
      expect(result).toContain('outer');
      expect(result).toContain('inner');
    });

    it('handles arrays', () => {
      const obj = { items: [1, 2, 3] };
      const result = $form.escapeForCallback(obj);
      expect(result).toContain('[1,2,3]');
    });
  });

  describe('msgs', () => {
    it('has required message properties', () => {
      expect($form.msgs.msgScoreScorm).toBeDefined();
      expect($form.msgs.msgYouScore).toBeDefined();
      expect($form.msgs.msgScore).toBeDefined();
      expect($form.msgs.msgCheck).toBeDefined();
      expect($form.msgs.msgReset).toBeDefined();
      expect($form.msgs.msgShowAnswers).toBeDefined();
    });

    it('has question type help messages', () => {
      expect($form.msgs.msgTrueFalseHelp).toBeDefined();
      expect($form.msgs.msgDropdownHelp).toBeDefined();
      expect($form.msgs.msgFillHelp).toBeDefined();
      expect($form.msgs.msgSingleSelectionHelp).toBeDefined();
      expect($form.msgs.msgMultipleSelectionHelp).toBeDefined();
    });

    it('has true/false labels', () => {
      expect($form.msgs.msgTrue).toBeDefined();
      expect($form.msgs.msgFalse).toBeDefined();
    });
  });

  describe('icons', () => {
    it('has required icon definitions', () => {
      expect($form.iconSingleSelection).toBe('rule');
      expect($form.iconMultipleSelection).toBe('checklist_rtl');
      expect($form.iconTrueFalse).toBe('rule');
      expect($form.iconDropdown).toBe('expand_more');
      expect($form.iconFill).toBe('horizontal_rule');
    });
  });

  describe('showScore verdict', () => {
    // The threshold used to be a hardcoded 50 while $form.passRate, the
    // author's own dropdown, was never read. Both are gone: the mark now comes
    // from the shared pass score.
    it('no longer carries a pass rate of its own', () => {
      expect($form.passRate).toBeUndefined();
    });

    it('treats a mark of zero as a verdict, not as "no mark"', () => {
      // Everyone passes at 0, which is a verdict; a truthiness check on the
      // percentage would have hidden the result instead of showing it.
      document.body.innerHTML =
        '<div id="form-result-test-q"></div><div id="form-score-q"></div>';
      const data = {
        id: 'q',
        rightQuestions: 0,
        totalQuestions: 4,
        msgs: { msgTestResultPass: 'Passed', msgTestResultNotPass: 'Not passed', msgYouScore: 'Score' },
      };

      $form.showScore(0, data);

      expect(document.getElementById('form-result-test-q').textContent).toBe('Passed');
    });
  });

  describe('ideviceId', () => {
    it('is initially empty', () => {
      expect($form.ideviceId).toBe('');
    });
  });

  describe('scorm paths', () => {
    it('has scorm wrapper path', () => {
      expect($form.scormAPIwrapper).toBe('libs/SCORM_API_wrapper.js');
    });

    it('has scorm functions path', () => {
      expect($form.scormFunctions).toBe('libs/SCOFunctions.js');
    });
  });

  describe('escapeHtmlButKeepRenderedMath', () => {
    const RENDERED_MATH =
      '<span class="exe-math-rendered" data-latex="x^2"><svg><use></use></svg></span>';

    it('keeps a valid pre-rendered math span raw while escaping surrounding plain text', () => {
      const out = $form.escapeHtmlButKeepRenderedMath(`a<b ${RENDERED_MATH} c>d`);
      // Plain-text angle brackets are escaped...
      expect(out).toContain('a&lt;b');
      expect(out).toContain('c&gt;d');
      // ...but the math span survives verbatim so the SVG renders.
      expect(out).toContain(RENDERED_MATH);
    });

    it('escapes a forged span carrying an unsafe event handler', () => {
      const forged =
        '<span class="exe-math-rendered" data-latex="x"><svg onload="alert(1)"></svg></span>';
      const out = $form.escapeHtmlButKeepRenderedMath(forged);
      expect(out).not.toContain('<svg onload');
      expect(out).toContain('&lt;span');
    });

    it('handles null/undefined as empty string', () => {
      expect($form.escapeHtmlButKeepRenderedMath(null)).toBe('');
      expect($form.escapeHtmlButKeepRenderedMath(undefined)).toBe('');
    });
  });

  describe('LaTeX pre-render compatibility', () => {
    const RENDERED_MATH =
      '<span class="exe-math-rendered" data-latex="x^2"><svg><use></use></svg></span>';
    let data;

    beforeEach(() => {
      // Isolate the pure HTML builders from jQuery/eXe DOM lookups.
      $form.replaceResourceDirectoryPaths = (_data, html) => html;
      data = { msgs: $form.msgs };
    });

    it('escapes a pre-rendered option in the selection value but keeps it visible in the label', () => {
      const html = $form.getProcessTextSelectionQuestion(
        'Which equals four?',
        'radio',
        [
          [true, RENDERED_MATH],
          [false, 'plain'],
        ],
        data
      );

      // The hidden input value is escaped so the SVG quotes cannot corrupt it...
      expect(html).toContain('value="&lt;span class=&quot;exe-math-rendered');
      expect(html).not.toContain('value="<span');
      // ...while the visible label still renders the math span as innerHTML.
      expect(html).toContain(`<label for=`);
      expect(html).toContain(RENDERED_MATH);
      // Grading stays index-based: the first option (index 0) is the right answer.
      expect(html).toMatch(/class="selectionAnswer"[^>]*>0</);
    });

    it('renders stem LaTeX but keeps the plain fill blank answer intact', () => {
      const html = $form.getProcessTextFillQuestion(
        `Compute ${RENDERED_MATH} then write <u>four</u>`,
        false,
        false,
        data
      );

      // Stem math survives as a pre-rendered span...
      expect(html).toContain('exe-math-rendered');
      // ...and the blank answer is the plain word, not the SVG markup.
      expect(html).toMatch(/class="fillAnswer"[^>]*>four<\/span>/);
      expect(html).not.toMatch(/class="fillAnswer"[^>]*>\s*<span/);
    });

    it('renders stem LaTeX but keeps the plain dropdown answer/options intact', () => {
      const html = $form.getProcessTextDropdownQuestion(
        `Pick ${RENDERED_MATH} <u>four</u>`,
        'five|six',
        data
      );

      // Stem math survives...
      expect(html).toContain('exe-math-rendered');
      // ...the correct answer is the plain word (compared verbatim at runtime)...
      expect(html).toMatch(/class="dropdownAnswer"[^>]*>four<\/span>/);
      // ...and every option value matches its plain text (no SVG injected).
      expect(html).toContain('<option value="four">four</option>');
      expect(html).toContain('<option value="five">five</option>');
    });
  });

  describe('renderBehaviour button binding', () => {
    /**
     * The behaviour used to be bound only from a setInterval(..., 200) polling
     * for the iDevice element. The questions are appended into a descendant of
     * that element immediately before, so it is already in the document and the
     * poll only costs time: for up to 200 ms "Comprobar" is rendered but has no
     * click handler, and a learner clicking in that window gets no score, no
     * feedback and no error.
     */
    it('binds Comprobar synchronously when the iDevice is already in the document', () => {
      const id = 'form-race';
      document.body.innerHTML =
        `<div id="${id}">` +
        `<div id="form-questions-${id}"></div>` +
        `<input id="form-button-check-${id}" type="button">` +
        `</div>`;

      let gameOverCalls = 0;
      $form.gameOver = () => {
        gameOverCalls += 1;
      };
      // Keep the test on the binding itself: the siblings the bind step also
      // calls are covered by their own tests.
      for (const name of [
        'setBehaviourButtonResetQuestions',
        'setBehaviourButtonShowAnswers',
        'setBehaviourOptions',
        'hideScore',
        'setBehaviourTest',
        'addEventsSlideShow',
      ]) {
        $form[name] = () => {};
      }

      $form.renderBehaviour({
        id,
        questionsData: [{ question: 'q', options: [], typeQuestion: 'text' }],
      });

      // No timer is advanced: this is the click that used to be swallowed.
      document.getElementById(`form-button-check-${id}`).click();

      expect(gameOverCalls).toBe(1);
    });

    // The save button is wired in the same step, and it is the only thing that
    // publishes a grade in manual mode: leave it out of the bind step and the
    // learner presses a button that does nothing.
    it('binds the save-score button in the same step', () => {
      const id = 'form-send';
      document.body.innerHTML =
        `<div id="${id}">` +
        `<div id="form-questions-${id}"></div>` +
        `<input type="button" class="Games-SendScore">` +
        `</div>`;

      let bound;
      $form.setBehaviourButtonSendScore = data => {
        bound = data.id;
      };
      for (const name of [
        'setBehaviourButtonResetQuestions',
        'setBehaviourButtonCheckQuestions',
        'setBehaviourButtonShowAnswers',
        'setBehaviourOptions',
        'hideScore',
        'setBehaviourTest',
        'addEventsSlideShow',
      ]) {
        $form[name] = () => {};
      }

      $form.renderBehaviour({
        id,
        questionsData: [{ question: 'q', options: [], typeQuestion: 'text' }],
      });

      expect(bound).toBe(id);
    });
  });

  // The SCORM bootstrap reaches a just-loaded script through an
  // eXe.app.loadScript callback, which is a string. Sending the whole ldata
  // through it as JSON and parsing it back handed registerActivity a COPY:
  // it resolved the iDevice identity onto that copy while the object the
  // Comprobar button is bound to kept none of it, and reportActivity then
  // refused every score with its `!game.ideviceId` guard — silently. Only the
  // id travels now.
  describe('SCORM bootstrap keeps the live instance', () => {
    function liveInstance() {
      const ldata = { id: 'f1', main: 'frmMainContainer-f1', isScorm: 1, msgs: {} };
      $form.instances[ldata.id] = ldata;
      return ldata;
    }

    afterEach(() => {
      $form.instances = {};
      delete global.scorm;
      vi.restoreAllMocks();
    });

    it('resolves an id back to the object the activity is bound to', () => {
      const ldata = liveInstance();

      expect($form.resolveInstance('f1')).toBe(ldata);
    });

    it('passes an object straight through', () => {
      const ldata = liveInstance();

      expect($form.resolveInstance(ldata)).toBe(ldata);
    });

    // A package built before the id-only callback still sends JSON. A copy is
    // worse than the live object but far better than dropping the activity.
    it('still accepts a legacy JSON payload', () => {
      expect($form.resolveInstance('{"id":"old"}')).toEqual({ id: 'old' });
    });

    it('answers null for an unknown id or malformed payload', () => {
      expect($form.resolveInstance('not-json-and-not-registered{')).toBeNull();
      expect($form.resolveInstance(undefined)).toBeNull();
    });

    // The defect end to end: after the asynchronous bootstrap,
    // registerActivity must have been handed the very object the Comprobar
    // button holds, not a copy of it.
    it('registers the bound object, not a copy, through the async path', () => {
      const ldata = liveInstance();
      let registered = null;
      global.scorm = { init: vi.fn(() => false) };
      vi.spyOn($form, 'initScormData').mockImplementation(data => {
        registered = data;
      });

      // What the loadScript callback sends: the id, not the payload.
      $form.loadSCOFunctions('f1');

      expect(registered).toBe(ldata);
    });

    // Opening the session is bindSession's job (common.js); initSCORM must not
    // gate the binding on anything it sees first. init() answers false when the
    // session is already open, which inside a SCORM package is the normal case
    // — loadPage() opens it first.
    it('binds even when the session is already open', () => {
      const ldata = liveInstance();
      global.scorm = { init: vi.fn(() => false) };
      const initScormData = vi
        .spyOn($form, 'initScormData')
        .mockImplementation(() => {});

      $form.initSCORM(ldata);

      expect(initScormData).toHaveBeenCalledWith(ldata);
    });

    it('does nothing when there is no SCORM wrapper at all', () => {
      const initScormData = vi
        .spyOn($form, 'initScormData')
        .mockImplementation(() => {});

      expect(() => $form.initSCORM(liveInstance())).not.toThrow();
      expect(initScormData).not.toHaveBeenCalled();
    });
  });

  describe('restarting the form', () => {
    function gameData(overrides = {}) {
      return Object.assign(
        {
          id: 'f1',
          main: 'frmMainContainer-f1',
          isScorm: 1,
          time: 0,
          gameStarted: false,
          gameOver: true,
          totalQuestions: 3,
          rightQuestions: 3,
          wrongQuestions: 0,
          msgs: {},
        },
        overrides
      );
    }

    beforeEach(() => {
      document.body.className = 'exe-scorm';
      vi.spyOn($form, 'sendScore').mockImplementation(() => {});
    });

    afterEach(() => {
      document.body.className = '';
      document.body.innerHTML = '';
      vi.restoreAllMocks();
    });

    // The defect: Reiniciar cleared the answers on screen, but the LMS menu
    // kept the finished attempt's grade and its terminal status until the
    // learner pressed Comprobar again.
    it('publishes the cleared state, with the attempt reopened', () => {
      const data = gameData();
      let stateWhenReported;
      $form.sendScore.mockImplementation(() => {
        stateWhenReported = {
          rightQuestions: data.rightQuestions,
          gameOver: data.gameOver,
          gameStarted: data.gameStarted,
        };
      });

      $form.rebootGame(data);

      expect(stateWhenReported).toEqual({
        rightQuestions: 0,
        gameOver: false,
        gameStarted: true,
      });
    });

    // A timed form restarts the clock through startGame, which is what marks
    // the attempt as running; the untimed branch has to do it itself.
    it('reports a timed form too, once startGame has restarted it', () => {
      const data = gameData({ time: 5 });
      vi.spyOn($form, 'startGame').mockImplementation(d => {
        d.gameStarted = true;
      });

      $form.rebootGame(data);

      expect($form.startGame).toHaveBeenCalledWith(data);
      expect($form.sendScore).toHaveBeenCalledWith(data);
    });

    it('saveScormScore stays quiet outside a SCORM package', () => {
      document.body.className = '';

      $form.saveScormScore(gameData());

      expect($form.sendScore).not.toHaveBeenCalled();
    });

    it('saveScormScore stays quiet on an untracked activity', () => {
      $form.saveScormScore(gameData({ isScorm: 0 }));

      expect($form.sendScore).not.toHaveBeenCalled();
    });

    // This gate only asks whether the activity is tracked at all. Which mode it
    // is gets decided once, in sendScoreNew, which drops the automatic report a
    // manual-mode activity makes — so the restart still offers its score and
    // the runtime is what refuses it.
    it('saveScormScore leaves the mode decision to the runtime', () => {
      const data = gameData({ isScorm: 2 });

      $form.saveScormScore(data);

      expect($form.sendScore).toHaveBeenCalledWith(data);
    });

    it('publishes the cleared state when the learner clicks the start button', () => {
      const data = gameData({
        time: 5,
        gameStarted: false,
        gameOver: true,
        rightQuestions: 2,
      });
      document.body.innerHTML = `
        <div id="frmMainContainer-f1">
          <div id="frmStartGameDiv-f1">
            <button id="frmStartGame-f1" type="button">Click here to start</button>
          </div>
          <div id="frmBody-f1"></div>
          <input id="form-button-check-f1" type="button">
          <input id="form-button-reset-f1" type="button">
        </div>`;
      vi.spyOn($form, 'resizeSlideShow').mockImplementation(() => {});
      let stateWhenReported;
      $form.sendScore.mockImplementation(() => {
        stateWhenReported = {
          rightQuestions: data.rightQuestions,
          gameOver: data.gameOver,
          gameStarted: data.gameStarted,
        };
      });

      $form.setBehaviourTest(data);
      document.getElementById('frmStartGame-f1').click();
      clearInterval(data.clock);

      expect(stateWhenReported).toEqual({
        rightQuestions: 0,
        gameOver: false,
        gameStarted: true,
      });
    });
  });

  describe('the countdown of a timed form', () => {
    let previousDevices;

    beforeEach(() => {
      document.body.innerHTML = '<div id="frmMainContainer-f1"></div>';
      // Put the shared mock back afterwards. Deleting it left every later
      // describe in this file without it, which is a trap for the next test
      // that needs a helper it does not stub itself.
      previousDevices = global.$exeDevices;
      global.$exeDevices = {
        iDevice: {
          gamification: {
            math: { hasLatex: () => false, updateLatex: () => {} },
          },
        },
      };
      vi.spyOn($form, 'resizeSlideShow').mockImplementation(() => {});
      vi.spyOn($form, 'gameOver').mockImplementation(() => {});
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
      document.body.innerHTML = '';
      global.$exeDevices = previousDevices;
      vi.restoreAllMocks();
    });

    // Guards the tempting wrong fix for the stray global that used to sit in
    // this loop: qualifying it as `data.gameStarted = false` fails the gate on
    // the next tick, so the clock freezes one second in and the time never
    // runs out.
    it('keeps counting past the first tick and ends when the time is up', () => {
      const data = { id: 'f1', time: 3 / 60, gameStarted: false, msgs: {} };

      $form.startGame(data);

      vi.advanceTimersByTime(1000);
      expect(data.counter).toBe(2);

      vi.advanceTimersByTime(2000);
      expect(data.counter).toBe(0);
      expect($form.gameOver).toHaveBeenCalledWith(data);
    });
  });

  // Issue #2263: these defaults were Spanish, and mergeFields hands them to any
  // key the saved content lacks — the whole block when it carries no `msgs` at
  // all. A Polish project got Spanish buttons and feedback.
  describe('the fallback texts', () => {
    it('is in the source language', () => {
      expect($form.msgs.msgCheck).toBe('Check');
      expect($form.msgs.msgTestResultNotPass).toBe('Sorry. You failed the test');
      expect($form.msgs.msgYouScore).toBe('You scores is');
    });

    // These two had no c_() counterpart in the edition, so the default was the
    // only value that ever reached the page: per-question feedback was Spanish
    // for everyone, in every language.
    it('covers the per-question feedback the edition now translates', () => {
      expect($form.msgs.msgOk).toBe('Correct');
      expect($form.msgs.msgKO).toBe('Incorrect');
    });

    it('covers the suggestion toggle that used an inline literal', () => {
      expect($form.msgs.msgHide).toBe('Hide');
    });

    // The fallback is only useful if it is the same text the translator sees,
    // so no default may be left in another language. Accented characters are a
    // cheap, reliable proxy for the Spanish this replaced.
    it('leaves no default in another language', () => {
      const nonEnglish = Object.entries($form.msgs).filter(
        ([, value]) => typeof value === 'string' && /[áéíóúñ¿¡]/i.test(value)
      );
      expect(nonEnglish).toEqual([]);
    });
  });

  // The defect the unification left behind: this iDevice wrote its own markup
  // with `display:none` and relied on updateScormNew to reveal the button,
  // which only runs inside a SCORM package. So the button was missing from the
  // editor and from every other export format, while the other thirty iDevices
  // showed it — the author enabled the option and saw nothing.
  describe('renderView, the save-score button', () => {
    function render(isScorm) {
      eXe.app.isInExe = vi.fn(() => false);
      eXe.app.getIdeviceInstalledExportPath = vi.fn(() => '/idevices/form/');
      return $form.renderView(
        {
          id: 'f2',
          ideviceId: 'f2',
          isScorm,
          textButtonScorm: 'Guardar',
          time: 0,
          questionsData: [],
          msgs: {},
        },
        0,
        '{content}',
        'f2'
      );
    }

    it('renders it visible, not waiting on the SCORM runtime', () => {
      const html = render(2);

      expect(html).toContain('Games-SendScore');
      expect(html).not.toContain('display:none"/> <span class="Games-RepeatActivity"');
    });

    // Its own markup also gave the button this iDevice's grey `feedbackbutton`
    // class, so it did not even look like the same control as everywhere else.
    it('renders the same green control as every other iDevice', () => {
      const html = render(2);

      expect(html).toContain('btn btn-primary');
      expect(html).not.toContain('feedbackbutton Games-SendScore');
    });

    it('renders no button in automatic mode', () => {
      const html = render(1);

      expect(html).not.toContain('Games-SendScore');
      // The runtime still needs somewhere to put its message.
      expect(html).toContain('Games-RepeatActivity');
    });
  });

  /**
   * The save button the learner owns in manual mode, which this iDevice used to
   * render and never wire: it was visible in the package and did nothing.
   */
  describe('the save-score button', () => {
    function data(overrides = {}) {
      return Object.assign(
        {
          id: 'f1',
          main: 'frmMainContainer-f1',
          isScorm: 2,
          totalQuestions: 4,
          rightQuestions: 2,
          gameStarted: true,
          msgs: {},
        },
        overrides
      );
    }

    let sendScoreNew;
    let previousDevices;

    beforeEach(() => {
      // Its own recorder rather than the shared mock, because what reaches the
      // runtime is the whole point here.
      sendScoreNew = vi.fn();
      previousDevices = global.$exeDevices;
      global.$exeDevices = {
        iDevice: { gamification: { scorm: { sendScoreNew } } },
      };
      document.body.innerHTML = `
        <div class="idevice_node">
          <div id="frmMainContainer-f1">
            <div class="Games-BottonContainer">
              <div class="Games-GetScore">
                <input type="button" class="Games-SendScore" />
                <span class="Games-RepeatActivity"></span>
              </div>
            </div>
          </div>
        </div>`;
    });

    afterEach(() => {
      document.body.innerHTML = '';
      global.$exeDevices = previousDevices;
      vi.restoreAllMocks();
    });

    it('reports what the learner asked for, as a hand-sent score', () => {
      $form.setBehaviourButtonSendScore(data());

      $('.Games-SendScore').trigger('click');

      expect(sendScoreNew).toHaveBeenCalledTimes(1);
      expect(sendScoreNew.mock.calls[0][0]).toBe(false);
      expect(sendScoreNew.mock.calls[0][1].scorerp).toBe(5);
    });

    // Binding twice is the normal path: renderBehaviour binds immediately and
    // the poll may bind again. Two handlers would put the same score on the
    // wire twice for one press.
    it('binds once however many times the behaviour is wired', () => {
      vi.spyOn($form, 'sendScore').mockImplementation(() => {});
      const activity = data();

      $form.setBehaviourButtonSendScore(activity);
      $form.setBehaviourButtonSendScore(activity);

      $('.Games-SendScore').trigger('click');

      expect($form.sendScore).toHaveBeenCalledTimes(1);
    });

    /**
     * Starting a timed activity in automatic mode must leave the LMS holding a
     * zero and an unfinished attempt — the page reads `incomplete`, because a
     * required activity has yet to be answered.
     *
     * Runs the real sendScore, not a spy: the mark it computes divides by
     * `totalQuestions`, which startGame has just zeroed, so this is where a NaN
     * would appear. It used to, and only sendScoreNew's Number.isFinite guard
     * — several files away — kept it out of the LMS.
     */
    it('publishes a zero and an unfinished attempt when a timed game starts', () => {
      const activity = data({ time: 5, gameStarted: false, gameOver: true, rightQuestions: 2 });
      document.body.innerHTML += `
        <div id="frmMainContainer-f1">
          <div id="frmStartGameDiv-f1">
            <button id="frmStartGame-f1" type="button">Start</button>
          </div>
          <div id="frmBody-f1"></div>
        </div>`;
      document.body.className = 'exe-scorm';
      global.$exeDevices.iDevice.gamification.math = {
        hasLatex: () => false,
        updateLatex: () => {},
      };
      vi.spyOn($form, 'resizeSlideShow').mockImplementation(() => {});

      $form.setBehaviourTest(activity);
      document.getElementById('frmStartGame-f1').click();
      clearInterval(activity.clock);
      document.body.className = '';

      expect(sendScoreNew).toHaveBeenCalledTimes(1);
      const [auto, published] = sendScoreNew.mock.calls[0];
      expect(auto).toBe(true);
      expect(published.scorerp).toBe(0);
      // Not finished: the runtime derives completion from this alone, and the
      // page stays incomplete while a required activity is unanswered.
      expect(published.gameOver).toBe(false);
      expect(published.gameStarted).toBe(true);
    });

    // The other modes render no button at all, so there is nothing to bind and
    // nothing to blow up on.
    it('stands down when the activity renders no button', () => {
      document.body.innerHTML = '';

      expect(() => $form.setBehaviourButtonSendScore(data())).not.toThrow();
    });

    // Every other report in this iDevice is the activity speaking for itself.
    it('sendScore reports automatically unless told otherwise', () => {
      $form.sendScore(data());

      expect(sendScoreNew.mock.calls[0][0]).toBe(true);
    });
  });
});

describe('form minimum score notice', () => {
  const ANCHOR = '#frmMainContainer-f3 > .FRMP-GameScoreBoard';
  let $form;

  beforeEach(() => {
    global.$form = undefined;
    $form = loadExportIdevice(readFileSync(join(__dirname, 'form.js'), 'utf-8'));
    eXe.app.isInExe = vi.fn(() => false);
    eXe.app.getIdeviceInstalledExportPath = vi.fn(() => '/idevices/form/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  // The instructions live inside the main container here, so the notice is
  // placed before what follows them rather than before the container.
  it('places it below the instructions, inside the main container', () => {
    document.body.innerHTML = $form.renderView(
      { id: 'f3', ideviceId: 'f3', eXeFormInstructions: '<p>Instructions</p>', time: 0, questionsData: [], msgs: {} },
      0,
      '{content}',
      'f3'
    );

    const anchor = document.querySelector(ANCHOR);
    expect(anchor.previousElementSibling.className).toBe('form-instructions');
    expect(anchor.parentElement.id).toBe('frmMainContainer-f3');
  });

  it('asks for the notice there once the questions are on the page', () => {
    document.body.innerHTML = '<div id="f3"><div id="form-questions-f3"></div></div>';
    const showPassScoreNotice = vi.spyOn($exeDevices.iDevice.gamification.report, 'showPassScoreNotice');
    for (const name of [
      'setBehaviourButtonResetQuestions',
      'setBehaviourButtonCheckQuestions',
      'setBehaviourButtonSendScore',
      'setBehaviourButtonShowAnswers',
      'setBehaviourOptions',
      'hideScore',
      'setBehaviourTest',
      'addEventsSlideShow',
    ]) {
      $form[name] = () => {};
    }

    $form.renderBehaviour(
      { id: 'f3', passScoreMode: 'custom', passScoreCustom: 7, questionsData: [{ question: 'q', options: [], typeQuestion: 'text' }] },
      0,
      'f3'
    );

    expect(showPassScoreNotice).toHaveBeenCalledTimes(1);
    expect(showPassScoreNotice).toHaveBeenCalledWith(
      expect.objectContaining({ main: 'frmMainContainer-f3', passScoreCustom: 7 }),
      ANCHOR
    );
  });
});
