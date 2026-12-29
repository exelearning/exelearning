/**
 * Unit tests for complete iDevice (export/runtime)
 *
 * Tests pure functions that don't depend on DOM manipulation:
 * - editDistance: Levenshtein distance calculation
 * - similarity: String similarity (0-1)
 * - checkWord: Word validation with options
 * - setupTouchDragAndDrop / removeTouchDragAndDrop: Native touch drag support
 */

/* eslint-disable no-undef */
// Import setup for DOM mocks (happy-dom), jQuery, and global mocks
import '../../../../../../../public/vitest.setup.js';

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Helper to load export iDevice file and expose $eXeCompleta globally.
 * Replaces 'var $eXeCompleta' with 'global.$eXeCompleta' to make it accessible.
 * Also removes the auto-init call at the end to prevent side effects.
 */
function loadExportIdevice(code) {
  let modifiedCode = code.replace(/var\s+\$eXeCompleta\s*=/, 'global.$eXeCompleta =');
  // Remove auto-init call: $(function () { $eXeCompleta.init(); });
  modifiedCode = modifiedCode.replace(/\$\(function\s*\(\)\s*\{\s*\$eXeCompleta\.init\(\);\s*\}\);?/g, '');
  // eslint-disable-next-line no-eval
  (0, eval)(modifiedCode);
  return global.$eXeCompleta;
}

describe('complete iDevice export', () => {
  let $eXeCompleta;

  beforeEach(() => {
    global.$eXeCompleta = undefined;
    global.$exeDevices.iDevice.gamification.helpers.shuffleAds = (arr) => [...arr];

    const filePath = join(__dirname, 'complete.js');
    const code = readFileSync(filePath, 'utf-8');

    $eXeCompleta = loadExportIdevice(code);
  });

  describe('editDistance', () => {
    it('returns 0 for identical strings', () => {
      expect($eXeCompleta.editDistance('hello', 'hello')).toBe(0);
    });

    it('returns length of s2 when s1 is empty', () => {
      expect($eXeCompleta.editDistance('', 'hello')).toBe(5);
    });

    it('returns length of s1 when s2 is empty', () => {
      expect($eXeCompleta.editDistance('hello', '')).toBe(5);
    });

    it('returns correct distance for one character difference', () => {
      expect($eXeCompleta.editDistance('hello', 'hallo')).toBe(1);
    });

    it('returns correct distance for insertion', () => {
      expect($eXeCompleta.editDistance('helo', 'hello')).toBe(1);
    });

    it('returns correct distance for deletion', () => {
      expect($eXeCompleta.editDistance('hello', 'helo')).toBe(1);
    });

    it('returns correct distance for substitution', () => {
      expect($eXeCompleta.editDistance('cat', 'bat')).toBe(1);
    });

    it('returns correct distance for multiple operations', () => {
      expect($eXeCompleta.editDistance('kitten', 'sitting')).toBe(3);
    });

    it('is case insensitive', () => {
      expect($eXeCompleta.editDistance('HELLO', 'hello')).toBe(0);
      expect($eXeCompleta.editDistance('Hello', 'HELLO')).toBe(0);
    });

    it('handles completely different strings', () => {
      expect($eXeCompleta.editDistance('abc', 'xyz')).toBe(3);
    });
  });

  describe('similarity', () => {
    it('returns 1.0 for identical strings', () => {
      expect($eXeCompleta.similarity('hello', 'hello')).toBe(1.0);
    });

    it('returns 1.0 for empty strings', () => {
      expect($eXeCompleta.similarity('', '')).toBe(1.0);
    });

    it('returns 0 for completely different strings of same length', () => {
      expect($eXeCompleta.similarity('abc', 'xyz')).toBe(0);
    });

    it('returns value between 0 and 1 for similar strings', () => {
      const sim = $eXeCompleta.similarity('hello', 'hallo');
      expect(sim).toBeGreaterThan(0);
      expect(sim).toBeLessThan(1);
      // 4 chars match out of 5, so ~0.8
      expect(sim).toBe(0.8);
    });

    it('handles strings of different lengths', () => {
      const sim = $eXeCompleta.similarity('hello', 'helloworld');
      expect(sim).toBeGreaterThan(0);
      expect(sim).toBeLessThanOrEqual(1);
    });

    it('is symmetric', () => {
      const sim1 = $eXeCompleta.similarity('hello', 'hallo');
      const sim2 = $eXeCompleta.similarity('hallo', 'hello');
      expect(sim1).toBe(sim2);
    });

    it('handles one empty string', () => {
      const sim = $eXeCompleta.similarity('hello', '');
      expect(sim).toBe(0);
    });
  });

  describe('checkWord', () => {
    const createInstance = (options) => {
      const instanceId = 'test-instance';
      $eXeCompleta.options[instanceId] = {
        percentajeError: 0,
        caseSensitive: false,
        estrictCheck: false,
        ...options,
      };
      return instanceId;
    };

    describe('exact matching mode', () => {
      it('returns true for exact match', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('hello', 'hello', instance)).toBe(true);
      });

      it('returns false for different words', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('hello', 'world', instance)).toBe(false);
      });

      it('is case insensitive by default', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('Hello', 'hello', instance)).toBe(true);
        expect($eXeCompleta.checkWord('HELLO', 'hello', instance)).toBe(true);
      });

      it('respects case sensitivity when enabled', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: true });
        expect($eXeCompleta.checkWord('Hello', 'hello', instance)).toBe(false);
        expect($eXeCompleta.checkWord('hello', 'hello', instance)).toBe(true);
      });

      it('trims whitespace', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('  hello  ', 'hello', instance)).toBe(true);
      });

      it('normalizes multiple spaces', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('hello   world', 'hello world', instance)).toBe(true);
      });

      it('removes trailing punctuation', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('hello.', 'hello', instance)).toBe(true);
        expect($eXeCompleta.checkWord('hello,', 'hello', instance)).toBe(true);
        expect($eXeCompleta.checkWord('hello;', 'hello', instance)).toBe(true);
      });
    });

    describe('alternative answers with pipe separator', () => {
      it('accepts any of the pipe-separated alternatives', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('cat|dog|bird', 'cat', instance)).toBe(true);
        expect($eXeCompleta.checkWord('cat|dog|bird', 'dog', instance)).toBe(true);
        expect($eXeCompleta.checkWord('cat|dog|bird', 'bird', instance)).toBe(true);
      });

      it('returns false for non-matching alternatives', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('cat|dog|bird', 'fish', instance)).toBe(false);
      });

      it('handles whitespace in alternatives', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord(' cat | dog | bird ', 'dog', instance)).toBe(true);
      });

      it('accepts symbol answers stored as HTML entities', () => {
        const instance = createInstance({ estrictCheck: false, caseSensitive: false });
        expect($eXeCompleta.checkWord('&lt;|=|&gt;', '<', instance)).toBe(true);
        expect($eXeCompleta.checkWord('&lt;|=|&gt;', '=', instance)).toBe(true);
        expect($eXeCompleta.checkWord('&lt;|=|&gt;', '>', instance)).toBe(true);
      });
    });

    describe('fuzzy matching mode (estrictCheck)', () => {
      it('accepts similar words within tolerance', () => {
        const instance = createInstance({
          estrictCheck: true,
          caseSensitive: false,
          percentajeError: 20, // 20% error allowed
        });
        // 'helo' vs 'hello' - 1 character difference in 5 = 80% similar
        expect($eXeCompleta.checkWord('hello', 'helo', instance)).toBe(true);
      });

      it('rejects words outside tolerance', () => {
        const instance = createInstance({
          estrictCheck: true,
          caseSensitive: false,
          percentajeError: 5, // Only 5% error allowed (very strict)
        });
        // 'helo' vs 'hello' - 1 character difference in 5 = 80% similar (needs 95%)
        expect($eXeCompleta.checkWord('hello', 'helo', instance)).toBe(false);
      });

      it('accepts exact matches with strict check', () => {
        const instance = createInstance({
          estrictCheck: true,
          caseSensitive: false,
          percentajeError: 0,
        });
        expect($eXeCompleta.checkWord('hello', 'hello', instance)).toBe(true);
      });
    });
  });

  describe('checkWordLimit', () => {
    it('accepts first option when symbols are encoded as HTML entities', () => {
      expect($eXeCompleta.checkWordLimit('&lt;|=|&gt;', '<')).toBe(true);
      expect($eXeCompleta.checkWordLimit('&lt;|=|&gt;', '=')).toBe(false);
    });
  });

  describe('escapeOptionText', () => {
    it('renders encoded symbol entities as real symbols in option HTML', () => {
      expect($eXeCompleta.escapeOptionText('&gt;')).toBe('&gt;');
      expect($eXeCompleta.escapeOptionText('&lt;')).toBe('&lt;');
    });

    it('escapes raw symbols safely for option HTML', () => {
      expect($eXeCompleta.escapeOptionText('>')).toBe('&gt;');
      expect($eXeCompleta.escapeOptionText('<')).toBe('&lt;');
    });
  });

  describe('createSelect', () => {
    it('includes all pipe-separated symbol alternatives in dropdown options', () => {
      const instanceId = 'symbols-select';
      $eXeCompleta.options[instanceId] = {
        words: ['&lt;|=|&gt;'],
        wordsErrors: '',
      };

      const html = $eXeCompleta.createSelect(0, instanceId);
      expect(html).toContain('&lt;');
      expect(html).toContain('=');
      expect(html).toContain('&gt;');
    });
  });

  describe('getWordArrayJson', () => {
    it('keeps word counters correct when shuffle changes order', () => {
      const instanceId = 'shuffle-invariant';
      const originalShuffle = global.$exeDevices.iDevice.gamification.helpers.shuffleAds;
      const originalCreateButtons = $eXeCompleta.createButtons;
      global.$exeDevices.iDevice.gamification.helpers.shuffleAds = (arr) => [...arr].reverse();
      $eXeCompleta.createButtons = vi.fn();

      const buttonsDiv = document.createElement('div');
      buttonsDiv.id = `cmptButonsDiv-${instanceId}`;
      document.body.appendChild(buttonsDiv);

      $eXeCompleta.options[instanceId] = {
        words: ['Alpha|A', 'beta'],
        wordsErrors: 'ALPHA|gamma',
        caseSensitive: false,
      };

      try {
        $eXeCompleta.getWordArrayJson(instanceId);
        expect($eXeCompleta.options[instanceId].oWords).toEqual({
          alpha: 2,
          beta: 1,
          gamma: 1,
        });
      } finally {
        global.$exeDevices.iDevice.gamification.helpers.shuffleAds = originalShuffle;
        $eXeCompleta.createButtons = originalCreateButtons;
        if (buttonsDiv.parentNode) {
          buttonsDiv.parentNode.removeChild(buttonsDiv);
        }
      }
    });
  });

  describe('borderColors', () => {
    it('has required color definitions', () => {
      expect($eXeCompleta.borderColors).toBeDefined();
      expect($eXeCompleta.borderColors.black).toBe('#1c1b1b');
      expect($eXeCompleta.borderColors.blue).toBe('#5877c6');
      expect($eXeCompleta.borderColors.green).toBe('#2a9315');
      expect($eXeCompleta.borderColors.red).toBe('#ff0000');
      expect($eXeCompleta.borderColors.white).toBe('#ffffff');
      expect($eXeCompleta.borderColors.yellow).toBe('#f3d55a');
    });
  });

  describe('colors', () => {
    it('has required color definitions', () => {
      expect($eXeCompleta.colors).toBeDefined();
      expect($eXeCompleta.colors.black).toBe('#1c1b1b');
      expect($eXeCompleta.colors.white).toBe('#ffffff');
    });
  });

  describe('init', () => {
    it('exists as a function', () => {
      expect(typeof $eXeCompleta.init).toBe('function');
    });
  });

  describe('enable', () => {
    it('exists as a function', () => {
      expect(typeof $eXeCompleta.enable).toBe('function');
    });
  });

  describe('setupTouchDragAndDrop', () => {
    it('exists as a function', () => {
      expect(typeof $eXeCompleta.setupTouchDragAndDrop).toBe('function');
    });

    it('registers three touch listeners on the game container', () => {
      const instance = 0;
      $eXeCompleta.options[instance] = {
        gameStarted: true, gameOver: false,
        _touchDragStart: null, _touchDragMove: null, _touchDragEnd: null, _touchDragContainer: null,
      };
      const container = document.createElement('div');
      container.id = `cmptGameContainer-${instance}`;
      document.body.appendChild(container);
      const spy = vi.spyOn(container, 'addEventListener');

      $eXeCompleta.setupTouchDragAndDrop(instance);

      expect(spy).toHaveBeenCalledWith('touchstart', expect.any(Function), { passive: false });
      expect(spy).toHaveBeenCalledWith('touchmove', expect.any(Function), { passive: false });
      expect(spy).toHaveBeenCalledWith('touchend', expect.any(Function), { passive: false });

      document.body.removeChild(container);
      $eXeCompleta.removeTouchDragAndDrop(instance);
    });

    it('stores handlers in mOptions', () => {
      const instance = 1;
      $eXeCompleta.options[instance] = {
        gameStarted: true, gameOver: false,
        _touchDragStart: null, _touchDragMove: null, _touchDragEnd: null, _touchDragContainer: null,
      };
      const container = document.createElement('div');
      container.id = `cmptGameContainer-${instance}`;
      document.body.appendChild(container);

      $eXeCompleta.setupTouchDragAndDrop(instance);
      const mOptions = $eXeCompleta.options[instance];

      expect(typeof mOptions._touchDragStart).toBe('function');
      expect(typeof mOptions._touchDragMove).toBe('function');
      expect(typeof mOptions._touchDragEnd).toBe('function');
      expect(mOptions._touchDragContainer).toBe(container);

      document.body.removeChild(container);
      $eXeCompleta.removeTouchDragAndDrop(instance);
    });

    it('does nothing when game container does not exist', () => {
      const instance = 999;
      $eXeCompleta.options[instance] = { gameStarted: true, gameOver: false };
      expect(() => $eXeCompleta.setupTouchDragAndDrop(instance)).not.toThrow();
      expect($eXeCompleta.options[instance]._touchDragContainer).toBeUndefined();
    });

    it('removes previous listeners before registering new ones (idempotent)', () => {
      const instance = 2;
      $eXeCompleta.options[instance] = {
        gameStarted: true, gameOver: false,
        _touchDragStart: null, _touchDragMove: null, _touchDragEnd: null, _touchDragContainer: null,
      };
      const container = document.createElement('div');
      container.id = `cmptGameContainer-${instance}`;
      document.body.appendChild(container);
      const removeSpy = vi.spyOn(container, 'removeEventListener');

      $eXeCompleta.setupTouchDragAndDrop(instance);
      $eXeCompleta.setupTouchDragAndDrop(instance); // second call removes first

      expect(removeSpy).toHaveBeenCalledWith('touchstart', expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith('touchmove', expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith('touchend', expect.any(Function));

      document.body.removeChild(container);
      $eXeCompleta.removeTouchDragAndDrop(instance);
    });
  });

  describe('removeTouchDragAndDrop', () => {
    it('exists as a function', () => {
      expect(typeof $eXeCompleta.removeTouchDragAndDrop).toBe('function');
    });

    it('removes the three touch listeners', () => {
      const instance = 3;
      $eXeCompleta.options[instance] = {
        gameStarted: true, gameOver: false,
        _touchDragStart: null, _touchDragMove: null, _touchDragEnd: null, _touchDragContainer: null,
      };
      const container = document.createElement('div');
      container.id = `cmptGameContainer-${instance}`;
      document.body.appendChild(container);

      $eXeCompleta.setupTouchDragAndDrop(instance);
      const removeSpy = vi.spyOn(container, 'removeEventListener');

      $eXeCompleta.removeTouchDragAndDrop(instance);

      expect(removeSpy).toHaveBeenCalledWith('touchstart', expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith('touchmove', expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith('touchend', expect.any(Function));

      document.body.removeChild(container);
    });

    it('nulls out all handler references in mOptions', () => {
      const instance = 4;
      $eXeCompleta.options[instance] = {
        gameStarted: true, gameOver: false,
        _touchDragStart: null, _touchDragMove: null, _touchDragEnd: null, _touchDragContainer: null,
      };
      const container = document.createElement('div');
      container.id = `cmptGameContainer-${instance}`;
      document.body.appendChild(container);

      $eXeCompleta.setupTouchDragAndDrop(instance);
      $eXeCompleta.removeTouchDragAndDrop(instance);

      const mOptions = $eXeCompleta.options[instance];
      expect(mOptions._touchDragStart).toBeNull();
      expect(mOptions._touchDragMove).toBeNull();
      expect(mOptions._touchDragEnd).toBeNull();
      expect(mOptions._touchDragContainer).toBeNull();

      document.body.removeChild(container);
    });

    it('does not throw when called without a prior setup', () => {
      expect(() => $eXeCompleta.removeTouchDragAndDrop(888)).not.toThrow();
    });

    it('does not throw when instance has no _touchDragContainer', () => {
      const instance = 5;
      $eXeCompleta.options[instance] = { gameStarted: true, gameOver: false };
      expect(() => $eXeCompleta.removeTouchDragAndDrop(instance)).not.toThrow();
    });
  });

  describe('touch drag handler behaviors', () => {
    let instance, container;

    beforeEach(() => {
      instance = 6;
      $eXeCompleta.options[instance] = {
        gameStarted: true, gameOver: false,
        _touchDragStart: null, _touchDragMove: null, _touchDragEnd: null, _touchDragContainer: null,
      };
      container = document.createElement('div');
      container.id = `cmptGameContainer-${instance}`;
      document.body.appendChild(container);
      $eXeCompleta.setupTouchDragAndDrop(instance);
    });

    afterEach(() => {
      $eXeCompleta.removeTouchDragAndDrop(instance);
      if (container.parentNode) document.body.removeChild(container);
    });

    it('touchstart does nothing when game has not started', () => {
      $eXeCompleta.options[instance].gameStarted = false;
      const handler = $eXeCompleta.options[instance]._touchDragStart;
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.body);
      expect(() => handler({ touches: [{ clientX: 0, clientY: 0 }], preventDefault: vi.fn() })).not.toThrow();
    });

    it('touchstart does nothing when game is over', () => {
      $eXeCompleta.options[instance].gameOver = true;
      const handler = $eXeCompleta.options[instance]._touchDragStart;
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.body);
      expect(() => handler({ touches: [{ clientX: 0, clientY: 0 }], preventDefault: vi.fn() })).not.toThrow();
    });

    it('touchstart does nothing when touching a non-draggable element', () => {
      const handler = $eXeCompleta.options[instance]._touchDragStart;
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.body);
      const preventDefault = vi.fn();
      handler({ touches: [{ clientX: 0, clientY: 0 }], preventDefault });
      // No draggable found → preventDefault should NOT be called
      expect(preventDefault).not.toHaveBeenCalled();
    });

    it('touchmove does nothing when no item is being dragged', () => {
      const handler = $eXeCompleta.options[instance]._touchDragMove;
      const preventDefault = vi.fn();
      expect(() => handler({ touches: [{ clientX: 10, clientY: 10 }], preventDefault })).not.toThrow();
      expect(preventDefault).not.toHaveBeenCalled();
    });

    it('touchend does nothing when no item is being dragged', () => {
      const handler = $eXeCompleta.options[instance]._touchDragEnd;
      expect(() => handler({ changedTouches: [{ clientX: 10, clientY: 10 }] })).not.toThrow();
    });
  });

  /**
   * Completion signal.
   *
   * `checkPhrase` reports the score automatically (auto = true) on every press of the
   * check button. The runtime funnel in public/app/common/common.js decides whether the
   * page may be completed from `game.gameOver === true || auto !== true`, so an auto
   * report sent while `gameOver` is still false leaves the page `incomplete` in the LMS
   * no matter how good the score is.
   *
   * This activity's own end condition is the one already written in `checkPhrase`:
   * `mOptions.attempsNumber <= 0 || mOptions.hits === mOptions.number` — attempts spent
   * or every gap right. These tests pin the flag to that condition and to nothing else:
   * a check with attempts still left must NOT complete the activity.
   */
  describe('starting a timed activity', () => {
    const instance = 7;

    function setupStart(overrides = {}) {
      const container = document.createElement('div');
      container.id = `cmptMainContainer-${instance}`;
      container.innerHTML = `
        <div id="cmptGameContainer-${instance}">
          <div class="CMPT-ButtonsDiv"></div>
        </div>
        <div id="cmptButonsDiv-${instance}"></div>
        <div id="cmptMultimedia-${instance}"></div>
        <div id="cmptDivImgHome-${instance}"></div>
        <span id="cmptPHits-${instance}"></span>
        <span id="cmptPScore-${instance}"></span>
        <div id="cmptStartGame-${instance}"></div>`;
      document.body.appendChild(container);
      $eXeCompleta.options[instance] = Object.assign(
        {
          main: `cmptMainContainer-${instance}`,
          isScorm: 1,
          type: 0,
          time: 1,
          gameStarted: false,
          gameOver: true,
          hits: 4,
          errors: 2,
          score: 10,
          number: 4,
          msgs: { msgYouScore: 'Score' },
        },
        overrides
      );
      vi.spyOn($eXeCompleta, 'updateTime').mockImplementation(() => {});
      vi.spyOn($eXeCompleta, 'sendScore').mockImplementation(() => {});
      vi.useFakeTimers();
    }

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
      document.body.innerHTML = '';
      vi.restoreAllMocks();
    });

    // Trying again empties the gaps and zeroes the counters, so the mark the
    // LMS holds from the last check stops describing anything on screen. It
    // used to stay there, and a learner who walked away left the previous
    // score standing over a blank board.
    it('publishes the zero when the learner tries the phrase again', () => {
      setupStart({ gameStarted: true, gameOver: false, hits: 3, errors: 1 });
      document.getElementById(`cmptMainContainer-${instance}`).innerHTML +=
        `<div id="cmptReloadPhrase-${instance}"></div>
         <div id="cmptCheckPhrase-${instance}"></div>`;
      let stateWhenReported;
      $eXeCompleta.sendScore.mockImplementation(() => {
        const { hits, errors, gameOver, gameStarted } = $eXeCompleta.options[instance];
        stateWhenReported = { hits, errors, gameOver, gameStarted };
      });
      vi.spyOn($eXeCompleta, 'showMessage').mockImplementation(() => {});
      vi.spyOn($eXeCompleta, 'updateGameBoard').mockImplementation(() => {});

      $eXeCompleta.reloadGame(instance);

      expect($eXeCompleta.sendScore).toHaveBeenCalledWith(true, instance);
      // The report describes the blank board, and says the attempt goes on:
      // this button only appears while attempts remain.
      expect(stateWhenReported).toEqual({
        hits: 0,
        errors: 0,
        gameOver: false,
        gameStarted: true,
      });
    });

    it('saveScormScore reports only in automatic SCORM mode', () => {
      setupStart({ isScorm: 1 });
      $eXeCompleta.saveScormScore(instance);
      expect($eXeCompleta.sendScore).toHaveBeenCalledWith(true, instance);

      $eXeCompleta.sendScore.mockClear();
      $eXeCompleta.options[instance].isScorm = 2;
      $eXeCompleta.saveScormScore(instance);
      expect($eXeCompleta.sendScore).not.toHaveBeenCalled();
    });

    // The defect: pressing start left the LMS holding the previous attempt's
    // grade and status until the learner checked the phrase again.
    it('publishes the cleared state when a finished game is restarted', () => {
      setupStart();
      let stateWhenReported;
      $eXeCompleta.sendScore.mockImplementation(() => {
        const { hits, errors, score, gameOver, gameStarted } =
          $eXeCompleta.options[instance];
        stateWhenReported = { hits, errors, score, gameOver, gameStarted };
      });

      $eXeCompleta.startGame(instance);

      expect(stateWhenReported).toEqual({
        hits: 0,
        errors: 0,
        score: 0,
        gameOver: false,
        // sendScoreNew ignores a game that reports as neither started nor over.
        gameStarted: true,
      });
    });

    // The counters used to be cleared on `$eXeCompleta` — the module object,
    // which nothing reads — instead of on the instance, so a replayed activity
    // carried the previous attempt's hits until the next check recomputed
    // them, and opened showing them.
    it('clears the counters on the instance, not on the module', () => {
      setupStart({ hits: 4, errors: 2, score: 10 });

      $eXeCompleta.startGame(instance);

      expect($eXeCompleta.options[instance]).toMatchObject({
        hits: 0,
        errors: 0,
        score: 0,
      });
      expect($eXeCompleta.hits).toBeUndefined();
      expect($eXeCompleta.score).toBeUndefined();
    });

    it('does not report a game that was already running', () => {
      setupStart({ gameStarted: true });

      $eXeCompleta.startGame(instance);

      expect($eXeCompleta.sendScore).not.toHaveBeenCalled();
    });

    /** The code field and the cover the entry drives. */
    function addCodeAccessDom(typed) {
      $(`#cmptMainContainer-${instance}`).append(`
        <div id="cmptCodeAccessDiv-${instance}"></div>
        <div id="cmptCubierta-${instance}"></div>
        <div id="cmptMesajeAccesCodeE-${instance}"></div>
        <a id="cmptLinkMaximize-${instance}" href="#"></a>
        <input id="cmptCodeAccessE-${instance}" value="${typed}" />`);
      vi.spyOn($eXeCompleta, 'showCubiertaOptions').mockImplementation(
        () => {}
      );
    }

    // Untimed and behind a code, the board is already laid out under the cover:
    // there is no startGame to run, so the entry used to raise the flag and
    // say nothing, and the LMS kept the previous attempt's grade until the
    // learner checked the phrase.
    it('publishes a zero and an unfinished attempt when an untimed code opens it', () => {
      setupStart({
        time: 0,
        gameStarted: false,
        gameOver: false,
        hits: 0,
        itinerary: { showCodeAccess: true, codeAccess: 'abre' },
      });
      addCodeAccessDom('AbrE');
      let stateWhenReported;
      $eXeCompleta.sendScore.mockImplementation(() => {
        const { hits, gameOver, gameStarted } = $eXeCompleta.options[instance];
        stateWhenReported = { hits, gameOver, gameStarted };
      });

      $eXeCompleta.enterCodeAccess(instance);

      expect(stateWhenReported).toEqual({
        hits: 0,
        gameOver: false,
        gameStarted: true,
      });
    });

    it('starts a timed activity when the code opens it', () => {
      setupStart({
        time: 1,
        gameStarted: false,
        itinerary: { showCodeAccess: true, codeAccess: 'abre' },
      });
      addCodeAccessDom('abre');

      $eXeCompleta.enterCodeAccess(instance);

      expect($eXeCompleta.sendScore).toHaveBeenCalledWith(true, instance);
      expect($eXeCompleta.options[instance].gameStarted).toBe(true);
    });

    it('neither starts nor reports when the code is wrong', () => {
      setupStart({
        time: 0,
        gameStarted: false,
        itinerary: { showCodeAccess: true, codeAccess: 'abre' },
      });
      addCodeAccessDom('nope');

      $eXeCompleta.enterCodeAccess(instance);

      expect($eXeCompleta.sendScore).not.toHaveBeenCalled();
      expect($eXeCompleta.options[instance].gameStarted).toBe(false);
      expect($(`#cmptCodeAccessE-${instance}`).val()).toBe('');
    });

    // No timer and no code: the board is live from the moment the page loads,
    // and the learner has given no signal yet. Maximizing must not become one.
    it('stays silent when an untimed, uncoded board is maximized', () => {
      setupStart({ time: 0, gameStarted: true });

      $eXeCompleta.startGame(instance);

      expect($eXeCompleta.sendScore).not.toHaveBeenCalled();
    });

    // The guard read mOptions.cmptStarted, a key nothing in the iDevice ever
    // writes, so it always passed and startGame was called on every maximize —
    // harmless only because startGame returns early on its own.
    /**
     * Wire the real handlers and click the maximize link.
     *
     * @param {number} time minutes on the clock; 0 leaves addEvents raising
     * gameStarted, above 0 leaves it waiting for the play button.
     */
    function maximizeAfterAddEvents(time) {
      setupStart({
        time,
        gameStarted: false,
        // setupStart's default is a finished game; these two cases are about a
        // board the learner has not played yet, which is what the guard now
        // tells apart.
        gameOver: false,
        author: '',
        text: 'uno @@dos@@ tres',
        itinerary: { showCodeAccess: false, showClue: false },
      });
      $(`#cmptMainContainer-${instance}`).append(`
        <a id="cmptLinkMaximize-${instance}" href="#"></a>
        <div id="cmptGameMinimize-${instance}"></div>
        <input id="cmptSolution-${instance}" />`);
      $exeDevices.iDevice.gamification.scorm.registerActivity = vi.fn();
      vi.spyOn($eXeCompleta, 'startGame').mockImplementation(() => {});

      $eXeCompleta.addEvents(instance);
      $(`#cmptLinkMaximize-${instance}`).trigger('click');
    }

    it('does not start an untimed board again when it is maximized', () => {
      maximizeAfterAddEvents(0);

      expect($eXeCompleta.startGame).not.toHaveBeenCalled();
    });

    it('starts a timed board when it is maximized before the play button', () => {
      maximizeAfterAddEvents(1);

      expect($eXeCompleta.startGame).toHaveBeenCalledWith(instance);
    });

    // The defect: finishing leaves gameStarted false, so testing that flag
    // alone let restoring a minimized activity call startGame — which clears
    // hits, errors and the score and then publishes that zero to the LMS. The
    // learner ended with a grade, minimized, restored, and lost it.
    it('does not restart a finished board when it is maximized', () => {
      setupStart({
        time: 1,
        gameStarted: false,
        author: '',
        text: 'uno @@dos@@ tres',
        itinerary: { showCodeAccess: false, showClue: false },
      });
      $(`#cmptMainContainer-${instance}`).append(`
        <a id="cmptLinkMaximize-${instance}" href="#"></a>
        <div id="cmptGameMinimize-${instance}"></div>
        <input id="cmptSolution-${instance}" />`);
      $exeDevices.iDevice.gamification.scorm.registerActivity = vi.fn();
      vi.spyOn($eXeCompleta, 'startGame').mockImplementation(() => {});
      $eXeCompleta.addEvents(instance);

      // What gameOver() leaves behind, on the same object the handler closed
      // over. Then the learner restores the panel.
      Object.assign($eXeCompleta.options[instance], {
        gameStarted: false,
        gameOver: true,
      });
      $(`#cmptLinkMaximize-${instance}`).trigger('click');

      expect($eXeCompleta.startGame).not.toHaveBeenCalled();
    });

    it('shows the background image whatever characters its file name has', () => {
      const urlBack = "../content/resources/Live Well (1) it's.jpg";
      setupStart({
        time: 0,
        gameOver: false,
        author: '',
        text: 'uno @@dos@@ tres',
        itinerary: { showCodeAccess: false, showClue: false },
        hasBack: true,
        urlBack,
        authorBackImage: '',
      });
      $exeDevices.iDevice.gamification.scorm.registerActivity = vi.fn();
      vi.spyOn($eXeCompleta, 'startGame').mockImplementation(() => {});

      $eXeCompleta.addEvents(instance);

      const style = document.head.lastElementChild;
      expect(style.textContent).toContain(`background-image: url("${urlBack}");`);
      style.remove();
    });
  });

  describe('completion signal on the automatic report', () => {
    let reports;
    let originalScorm;
    let originalReport;
    let originalGetTimeToString;

    /**
     * Build the DOM `checkPhrase` walks and the instance state it reads.
     *
     * @param {object} config test knobs
     * @param {string[]} config.words the expected answers, one per gap
     * @param {string[]} config.answers what the learner typed, index-aligned with words
     * @param {number} config.attempsNumber attempts left before this check
     * @returns {number} the instance index to pass to checkPhrase
     */
    function givenPlayedActivity({ words, answers, attempsNumber }) {
      const instance = 42;

      $eXeCompleta.options[instance] = {
        attempsNumber,
        caseSensitive: false,
        errors: 0,
        estrictCheck: false,
        evaluation: false,
        evaluationID: '',
        feedBack: false,
        gameOver: false,
        gameStarted: true,
        hits: 0,
        isScorm: 1,
        itinerary: { showClue: false, percentageClue: 0 },
        main: 'cmptMainContainer-' + instance,
        msgs: { msgEndScore: '%s / %d', msgGameEnd: 'End', msgTry: 'Try', msgYouScore: 'Score' },
        number: words.length,
        percentajeError: 0,
        showSolution: false,
        type: 0,
        words: [...words],
      };

      const inputs = answers
        .map((answer, i) => `<input type="text" class="CMPT-Input" data-number="${i}" value="${answer}">`)
        .join('');
      const container = document.createElement('div');
      container.id = `cmptMainContainer-${instance}`;
      container.innerHTML = `
        <div id="cmptGameContainer-${instance}">
          <div id="cmptMultimedia-${instance}">${inputs}</div>
          <div id="cmptMensaje-${instance}"></div>
          <span id="cmptPHits-${instance}"></span>
          <span id="cmptPErrors-${instance}"></span>
          <span id="cmptPNumber-${instance}"></span>
          <span id="cmptPScore-${instance}"></span>
          <span id="cmptRepeatActivity-${instance}"></span>
          <button id="cmptCheckPhrase-${instance}"></button>
          <button id="cmptReloadPhrase-${instance}"></button>
          <div id="cmptButonsDiv-${instance}"></div>
          <div id="cmptSolutionDiv-${instance}"><div id="cmptSolution-${instance}"></div></div>
          <div id="cmptPShowClue-${instance}"></div>
        </div>`;
      document.body.appendChild(container);
      // jQuery reads `value` from the attribute only before the first user edit, so push
      // the authored answers into the live property the same way a learner would.
      answers.forEach((answer, i) => {
        container.querySelector(`[data-number="${i}"]`).value = answer;
      });

      return instance;
    }

    beforeEach(() => {
      reports = [];
      originalScorm = global.$exeDevices.iDevice.gamification.scorm;
      originalReport = global.$exeDevices.iDevice.gamification.report;
      // Capture what the shared funnel would receive: the `auto` flag and the live
      // instance object, whose `gameOver` is read synchronously at that moment.
      global.$exeDevices.iDevice.gamification.scorm = {
        ...originalScorm,
        sendScoreNew: (auto, game) => reports.push({ auto, gameOver: game.gameOver, scorerp: game.scorerp }),
        registerActivity: vi.fn(),
      };
      global.$exeDevices.iDevice.gamification.report = { saveEvaluation: vi.fn() };
      originalGetTimeToString = global.$exeDevices.iDevice.gamification.helpers.getTimeToString;
      global.$exeDevices.iDevice.gamification.helpers.getTimeToString = (t) => String(t);
    });

    afterEach(() => {
      global.$exeDevices.iDevice.gamification.scorm = originalScorm;
      global.$exeDevices.iDevice.gamification.report = originalReport;
      global.$exeDevices.iDevice.gamification.helpers.getTimeToString = originalGetTimeToString;
      const leftover = document.getElementById('cmptMainContainer-42');
      if (leftover) leftover.remove();
    });

    it('reports automatically on every check', () => {
      const instance = givenPlayedActivity({
        words: ['cat', 'dog'],
        answers: ['cat', 'fish'],
        attempsNumber: 3,
      });

      $eXeCompleta.checkPhrase(instance);

      expect(reports).toHaveLength(1);
      expect(reports[0].auto).toBe(true);
    });

    it('does not complete the activity while attempts remain', () => {
      const instance = givenPlayedActivity({
        words: ['cat', 'dog'],
        answers: ['cat', 'fish'],
        attempsNumber: 3,
      });

      $eXeCompleta.checkPhrase(instance);

      expect(reports[0].gameOver).toBe(false);
      expect($eXeCompleta.options[instance].gameOver).toBe(false);
    });

    it('completes the activity on the report that carries a perfect answer', () => {
      const instance = givenPlayedActivity({
        words: ['cat', 'dog'],
        answers: ['cat', 'dog'],
        attempsNumber: 3,
      });

      $eXeCompleta.checkPhrase(instance);

      // Every gap right: the activity is over, and the LMS has to see that on the same
      // report that carries the 10/10 score.
      expect(reports[0].gameOver).toBe(true);
      expect(reports[0].scorerp).toBe(10);
    });

    it('completes the activity on the report from the last attempt', () => {
      const instance = givenPlayedActivity({
        words: ['cat', 'dog'],
        answers: ['cat', 'fish'],
        attempsNumber: 1,
      });

      $eXeCompleta.checkPhrase(instance);

      // Attempts spent with a partial score: still finished, just not passed.
      expect(reports[0].gameOver).toBe(true);
      expect(reports[0].scorerp).toBe(5);
    });

    it('completes the activity when the clock runs out mid-attempt', () => {
      const instance = givenPlayedActivity({
        words: ['cat', 'dog'],
        answers: ['cat', 'fish'],
        attempsNumber: 3,
      });
      const mOptions = $eXeCompleta.options[instance];
      mOptions.time = 1;
      mOptions.gameStarted = false;

      vi.useFakeTimers();
      try {
        // startGame owns the countdown; at zero it forces a check and ends the game, so
        // that forced check is the end of the activity even with attempts left.
        $eXeCompleta.startGame(instance);
        vi.advanceTimersByTime(60000);
      } finally {
        clearInterval(mOptions.counterClock);
        vi.useRealTimers();
      }

      // Two reports: startGame publishes the cleared state on the way in, and
      // the forced check publishes the result. The last one is the verdict.
      expect(reports).toHaveLength(2);
      expect(reports[0].gameOver).toBe(false);
      expect(reports[1].gameOver).toBe(true);
    });

    // While the clock runs and attempts remain, offering another try is the
    // whole point of a check.
    it('keeps the retry on an intermediate check', () => {
      const instance = givenPlayedActivity({
        words: ['cat', 'dog'],
        answers: ['cat', 'fish'],
        attempsNumber: 3,
      });

      $eXeCompleta.checkPhrase(instance);

      expect($(`#cmptReloadPhrase-${instance}`).css('display')).not.toBe(
        'none'
      );
    });

    // Time up ends the attempt, so the retry has to go with it. The forced
    // check gets there first and offers one, because attempts were left, and
    // reloadGame would re-enable the gaps and bring back a Check that no
    // longer does anything — checkPhrase returns on a game that is not started.
    it('takes the retry away when the clock runs out', () => {
      const instance = givenPlayedActivity({
        words: ['cat', 'dog'],
        answers: ['cat', 'fish'],
        attempsNumber: 3,
      });
      const mOptions = $eXeCompleta.options[instance];
      mOptions.time = 1;
      mOptions.gameStarted = false;

      vi.useFakeTimers();
      try {
        $eXeCompleta.startGame(instance);
        vi.advanceTimersByTime(60000);
      } finally {
        clearInterval(mOptions.counterClock);
        vi.useRealTimers();
      }

      expect($(`#cmptReloadPhrase-${instance}`).css('display')).toBe('none');
    });
  });

  /**
   * The on-screen verdict used to be "more hits than errors", a rule nothing
   * else on the page shared. Six right out of ten read as passed however high
   * the author had set the mark, while the progress report beside it called the
   * same attempt failed. Only a behavioural test catches this one: there was no
   * literal threshold to scan for.
   */
  describe('the verdict colour follows the pass mark', () => {
    const attempt = (passScoreMode, passScoreCustom) => ({
      hits: 6,
      errors: 4,
      number: 10,
      passScoreMode,
      passScoreCustom,
    });

    it('scores six right out of ten as a 6', () => {
      expect($eXeCompleta.getScore(attempt('global'))).toBe(6);
    });

    it('passes that 6 on the project mark of 5', () => {
      expect($eXeCompleta.getVerdictColor(attempt('global'))).toBe(2);
    });

    it('fails it when the author set the mark at 8', () => {
      expect($eXeCompleta.getVerdictColor(attempt('custom', 8))).toBe(1);
    });

    it('no longer passes an attempt merely for having more hits than errors', () => {
      // Six hits and four errors: the old rule said passed outright.
      expect($eXeCompleta.getVerdictColor(attempt('custom', 6.5))).toBe(1);
    });
  });

  // The editor never reloads the document between pages, and a game's ids are
  // numbered by position: the next page's first game takes the ids this one
  // had. The clock used to find that game by id and run it, counting down on
  // its display and ending it when its own time ran out.
  describe('the clock of a timed game', () => {
    const instance = 0;

    beforeEach(() => {
      vi.useFakeTimers();
      document.body.innerHTML = `<div id="cmptMainContainer-${instance}"></div>`;
      $eXeCompleta.options = [{ gameStarted: false, time: 1, type: 0 }];
      for (const method of ['updateTime', 'saveScormScore', 'checkPhrase', 'gameOver']) {
        vi.spyOn($eXeCompleta, method).mockImplementation(() => {});
      }
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      document.body.innerHTML = '';
    });

    it('counts down on its own game', () => {
      $eXeCompleta.startGame(instance);

      vi.advanceTimersByTime(3000);

      expect($eXeCompleta.updateTime).toHaveBeenLastCalledWith(57, instance);
    });

    it('ends its own game when the time runs out', () => {
      $eXeCompleta.startGame(instance);

      vi.advanceTimersByTime(60000);

      expect($eXeCompleta.gameOver).toHaveBeenCalledWith(2, instance);
    });

    it("leaves the next page's game alone, though it takes the same ids", () => {
      $eXeCompleta.startGame(instance);
      vi.advanceTimersByTime(1000);

      // The author moves to another page, whose first game is numbered the same.
      document.body.innerHTML = `<div id="cmptMainContainer-${instance}"></div>`;
      $eXeCompleta.options[instance] = { gameStarted: true, activeCounter: true, counter: 240 };
      $eXeCompleta.updateTime.mockClear();
      vi.advanceTimersByTime(120000);

      expect($eXeCompleta.updateTime).not.toHaveBeenCalled();
      expect($eXeCompleta.checkPhrase).not.toHaveBeenCalled();
      expect($eXeCompleta.gameOver).not.toHaveBeenCalled();
      expect($eXeCompleta.options[instance].counter).toBe(240);
    });
  });
});

describe('complete minimum score notice', () => {
  it('asks for the notice right after its interface replaces the stored data', () => {
    const source = readFileSync(join(__dirname, 'complete.js'), 'utf-8');
    const loadGame = source.slice(source.indexOf('loadGame: function'));

    // The main container comes with the interface, so from that line on the
    // notice can go right before it, below the instructions.
    expect(loadGame).toMatch(
      /mOption\.main = [^\n]+[\s\S]*?dl\.before\(\w+\)\.remove\(\);\s*\$exeDevices\.iDevice\.gamification\.report\.showPassScoreNotice\(mOption\);/
    );
  });
});
