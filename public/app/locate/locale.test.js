import { beforeEach, describe, expect, it, vi } from 'vitest';
import Locale from './locale.js';

describe('Locale translations', () => {
  let locale;
  let mockApp;
  let translations;
  let contentTranslations;
  const originalWindow = window;

  beforeEach(() => {
    document.body.innerHTML = '<body></body>';
    translations = {
      translations: {
        hello: '~Hola',
        escaped: '\\"quoted\\"',
        'idevice.hello': 'Idevice Hola',
      },
    };
    contentTranslations = {
      translations: {
        content: '~Contenido',
        slash: 'path\\/resource',
      },
    };
    mockApp = {
      eXeLearning: {
        config: {
          locale: 'es',
        },
      },
      api: {
        getTranslations: vi.fn().mockResolvedValue(translations),
      },
    };
    locale = new Locale(mockApp);
  });

  afterEach(() => {
    window._ = () => undefined;
    window.c_ = () => undefined;
    vi.restoreAllMocks();
  });

  it('sets locale language attribute when setLocaleLang called', async () => {
    await locale.setLocaleLang('fr');
    expect(document.querySelector('body').getAttribute('lang')).toBe('fr');
  });

  it('declares the UI language on the document element (#2857)', async () => {
    // Browsers read the page language from <html lang>, not <body lang>, to
    // decide whether to offer a translation.
    document.documentElement.setAttribute('lang', 'en');

    await locale.setLocaleLang('es');

    expect(document.documentElement.getAttribute('lang')).toBe('es');
  });

  it('loadTranslationsStrings populates strings via api', async () => {
    await locale.setLocaleLang('es');
    await locale.loadTranslationsStrings();

    expect(mockApp.api.getTranslations).toHaveBeenCalledWith('es');
    // The result object is stored directly, with translations in the translations property
    expect(locale.strings.translations.hello).toBe('~Hola');
  });

  it('getGUITranslation returns cleaned translation with tilde removed', () => {
    locale.strings = translations;
    expect(locale.getGUITranslation('hello')).toBe('Hola');
    expect(locale.getGUITranslation('escaped')).toBe('"quoted"');
    expect(locale.getGUITranslation(null)).toBe('');
  });

  it('getContentTranslation resolves content translations and strips tilde', () => {
    locale.c_strings = contentTranslations;
    expect(locale.getContentTranslation('content')).toBe('Contenido');
    expect(locale.getContentTranslation('slash')).toBe('path/resource');
    expect(locale.getContentTranslation(123)).toBe('');
  });

  it('getTranslation resolves idevice-specific keys before default', () => {
    locale.strings = translations;
    expect(locale.getTranslation('hello', null, 'idevice')).toBe('Idevice Hola');
    // "~" marks machine-translated placeholders in the XLF files and must
    // never leak into the UI, so getTranslation strips it like the GUI/content
    // helpers already do.
    expect(locale.getTranslation('hello')).toBe('Hola');
    expect(locale.getTranslation('missing')).toBe('missing');
  });

  it('getTranslation strips the "~" fuzzy marker from idevice-specific translations', () => {
    locale.strings = {
      translations: {
        'idevice.next': '~Siguiente',
      },
    };
    expect(locale.getTranslation('next', null, 'idevice')).toBe('Siguiente');
  });

  it('window _ and c_ helpers delegate to translation helpers and adjust elp suffix', () => {
    locale.strings = translations;
    locale.c_strings = contentTranslations;

    const guiResult = window._('hello');
    const contentResult = window.c_('file.elp');

    expect(guiResult).toBe('Hola');
    expect(contentResult).toBe('file.elpx');
  });

  it('window _ with idevice parameter uses idevice-specific translation', () => {
    locale.strings = translations; // Already includes 'idevice.hello': 'Idevice Hola'

    // Without idevice: uses getGUITranslation (removes ~ prefix)
    expect(window._('hello')).toBe('Hola');

    // With idevice: uses getTranslation with idevice support
    expect(window._('hello', 'idevice')).toBe('Idevice Hola');
  });

  it('loadContentTranslationsStrings stores content translations from api', async () => {
    const contentPayload = {
      translations: {
        notes: 'Notas',
      },
    };
    mockApp.api.getTranslations.mockResolvedValueOnce(contentPayload);

    await locale.loadContentTranslationsStrings('en');

    expect(mockApp.api.getTranslations).toHaveBeenCalledWith('en');
    // The result object is stored directly, with translations in the translations property
    expect(locale.c_strings).toEqual({ translations: { notes: 'Notas' } });
  });

  it('getContentTranslation returns sanitized fallback when missing', () => {
    locale.c_strings = { translations: {} };

    expect(locale.getContentTranslation('path\\/to\\"file')).toBe('path/to\\"file');
  });

  it('getTranslation returns empty for non-string inputs', () => {
    expect(locale.getTranslation(123)).toBe('');
  });

  describe('init', () => {
    it('should call setLocaleLang and loadTranslationsStrings', async () => {
      const setLocaleLangSpy = vi.spyOn(locale, 'setLocaleLang').mockImplementation(() => {});
      const loadTranslationsSpy = vi.spyOn(locale, 'loadTranslationsStrings').mockResolvedValue();

      await locale.init();

      expect(setLocaleLangSpy).toHaveBeenCalledWith('es');
      expect(loadTranslationsSpy).toHaveBeenCalled();
    });
  });

  describe('refreshI18nGlobals', () => {
    // Pre-built file: c_() already resolved to translated strings
    const PREBUILT_ES = `$exe_i18n = { "previous": "Anterior", "next": "Siguiente", "block": "bloque" };`;
    const PREBUILT_EN = `$exe_i18n = { "previous": "Previous", "next": "Next", "block": "block" };`;

    beforeEach(() => {
      window.eXeLearning = { version: 'v1.0.0', config: { basePath: '' } };
    });

    afterEach(() => {
      delete window.eXeLearning;
      delete window.$exe_i18n;
    });

    it('should fetch pre-built file and execute it to set $exe_i18n', async () => {
      locale._contentLang = 'es';
      vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, text: async () => PREBUILT_ES });

      await locale.refreshI18nGlobals();

      expect(window.$exe_i18n.previous).toBe('Anterior');
      expect(window.$exe_i18n.next).toBe('Siguiente');
      expect(window.$exe_i18n.block).toBe('bloque');
    });

    describe('content language from the shared project metadata', () => {
      // The project language lives in the Y.Doc, so a collaborator chooses it.
      // It selects which same-origin script is fetched and executed, so only a
      // plain language subtag may reach the URL; anything else falls back to English.
      it.each([
        ['path traversal', '../../../evil'],
        ['traversal after a valid tag', 'es/../../../files/tmp/x'],
        ['encoded traversal', '..%2F..%2Fevil'],
        ['query string', 'es?x=1'],
        ['fragment', 'es#x'],
        ['absolute URL', 'https://evil.example/x'],
        ['protocol-relative', '//evil.example/x'],
        ['backslash', 'es\\..\\x'],
        ['whitespace', 'es x'],
        ['too long', 'abcd'],
        ['digits', '12'],
        ['underscore region', 'zh_TW'],
        ['NUL byte', 'es\u0000'],
        ['unicode', 'ñá'],
      ])('falls back to English for %s', async (_label, lang) => {
        locale._contentLang = lang;
        const mockFetch = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, text: async () => PREBUILT_EN });

        await locale.refreshI18nGlobals();

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(mockFetch).toHaveBeenCalledWith('/v1.0.0/app/common/i18n/common_i18n.en.js');
        expect(window.$exe_i18n.previous).toBe('Previous');
      });

      it.each([
        ['es', 'es'],
        ['ES', 'es'],
        ['pt-BR', 'pt'],
        ['ca-valencia', 'ca'],
        ['va', 'va'],
        ['ast', 'ast'],
      ])('loads the bundle for %s', async (lang, expected) => {
        locale._contentLang = lang;
        const mockFetch = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, text: async () => PREBUILT_ES });

        await locale.refreshI18nGlobals();

        expect(mockFetch).toHaveBeenCalledWith(`/v1.0.0/app/common/i18n/common_i18n.${expected}.js`);
      });

      it.each([
        ['null', null],
        ['undefined', undefined],
        ['empty', ''],
        ['number', 42],
      ])('uses the GUI language when the content language is %s', async (_label, lang) => {
        locale._contentLang = lang;
        locale.lang = 'es';
        const mockFetch = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, text: async () => PREBUILT_ES });

        await locale.refreshI18nGlobals();

        const url = mockFetch.mock.calls[0][0];
        expect(url).toMatch(/\/common_i18n\.(es|en)\.js$/);
      });
    });

    it('should use contentLang derived from loadContentTranslationsStrings', async () => {
      locale._contentLang = 'es';
      const mockFetch = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, text: async () => PREBUILT_ES });

      await locale.refreshI18nGlobals();

      expect(mockFetch).toHaveBeenCalledWith('/v1.0.0/app/common/i18n/common_i18n.es.js');
    });

    it('should fall back to English when locale file returns 404', async () => {
      locale._contentLang = 'fr';
      vi.spyOn(global, 'fetch')
        .mockResolvedValueOnce({ ok: false, status: 404 })
        .mockResolvedValueOnce({ ok: true, text: async () => PREBUILT_EN });

      await locale.refreshI18nGlobals();

      expect(window.$exe_i18n.previous).toBe('Previous');
    });

    it('should fall back to English when the host answers a missing locale with HTML', async () => {
      locale._contentLang = 'ru';
      vi.spyOn(global, 'fetch')
        .mockResolvedValueOnce({ ok: true, text: async () => '<!DOCTYPE html><html></html>' })
        .mockResolvedValueOnce({ ok: true, text: async () => PREBUILT_EN });

      await locale.refreshI18nGlobals();

      expect(window.$exe_i18n.previous).toBe('Previous');
    });

    it('should warn and return early when both fetches fail', async () => {
      locale._contentLang = 'fr';
      vi.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 404 });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await locale.refreshI18nGlobals();

      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to fetch'), 404);
      expect(window.$exe_i18n).toBeUndefined();
    });

    it('should construct URL with version prefix when version is set', async () => {
      window.eXeLearning = { version: 'v2.0.0', config: { basePath: '/app' } };
      locale._contentLang = 'es';
      const mockFetch = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, text: async () => PREBUILT_ES });

      await locale.refreshI18nGlobals();

      expect(mockFetch).toHaveBeenCalledWith('/app/v2.0.0/app/common/i18n/common_i18n.es.js');
    });

    it('should construct URL without version when version is empty', async () => {
      window.eXeLearning = { version: '', config: { basePath: '' } };
      locale._contentLang = 'es';
      const mockFetch = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, text: async () => PREBUILT_ES });

      await locale.refreshI18nGlobals();

      expect(mockFetch).toHaveBeenCalledWith('/app/common/i18n/common_i18n.es.js');
    });
  });

  describe('getGUITranslation edge cases', () => {
    it('should return original string with escaped quotes removed when key not found', () => {
      locale.strings = { translations: {} };
      expect(locale.getGUITranslation('unknown key')).toBe('unknown key');
    });

    it('should handle string with quotes when key not found', () => {
      locale.strings = { translations: {} };
      expect(locale.getGUITranslation('text "quoted"')).toBe('text "quoted"');
    });
  });
});
