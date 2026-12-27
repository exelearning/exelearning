import { describe, expect, it } from 'bun:test';
import { DOMParser } from '@xmldom/xmldom';

import { InteractiveVideoHandler } from './InteractiveVideoHandler';

/**
 * Create a dictionary element from a legacy contentv3.xml fragment.
 */
function createDictionary(xml: string): Element {
    const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement;
    if (!root) throw new Error('Test XML has no root element');
    // xmldom stands in for the browser DOM the handlers are typed against.
    return root as unknown as Element;
}

/**
 * Escape a string so it can be used as XML text content. Line-break characters are
 * written as character references so the XML parser's end-of-line normalization
 * (CR, NEL, LS -> LF) does not alter them.
 */
function xmlText(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/[\r\u0085\u2028\u2029]/g, char => `&#${char.charCodeAt(0)};`);
}

/**
 * Build a JsIdevice dictionary whose `fields` list holds the given field instances.
 * The field HTML is written as element text, which (unlike attribute values) keeps
 * literal control characters such as tabs and newlines intact.
 */
function fieldsDictionary(...fields: string[]): Element {
    return createDictionary(`
        <dictionary>
            <string role="key" value="fields"/>
            <list>${fields.join('')}</list>
        </dictionary>
    `);
}

function textAreaField(html: string, key = 'content_w_resourcePaths'): string {
    return `
        <instance class="TextAreaField">
            <dictionary>
                <string role="key" value="${key}"/>
                <unicode>${xmlText(html)}</unicode>
            </dictionary>
        </instance>`;
}

function legacyVideo(json: string): string {
    return `<div class="exe-interactive-video"><script>//<![CDATA[\nvar InteractiveVideo = ${json}\n//]]></script></div>`;
}

describe('InteractiveVideoHandler', () => {
    describe('control characters inside legacy JSON strings', () => {
        it('round-trips every control character a legacy editor could leave in slide text', () => {
            const handler = new InteractiveVideoHandler();
            const text = 'a\bb\tc\nd\fe\rf\u2028g\u2029h\u0001i\u007fj\u0085k';
            const json = `{"slides":[{"text":"${text}"}],"title":"Controls"}`;
            const dict = fieldsDictionary(textAreaField(legacyVideo(json)));

            const html = handler.extractHtmlView(dict);
            const properties = handler.extractProperties(dict, 'idevice-7');

            expect(html).toContain('<script id="exe-interactive-video-contents" type="application/json">');
            expect(html).not.toContain('var InteractiveVideo');
            expect(properties.slides).toEqual([{ text }]);
            expect(properties.title).toBe('Controls');
            expect(properties.ideviceID).toBe('idevice-7');
        });

        it('leaves control characters outside string values untouched', () => {
            const handler = new InteractiveVideoHandler();
            const json = '{\n\t"slides": [],\r\n\t"title": "Layout"\n}';
            const dict = fieldsDictionary(textAreaField(legacyVideo(json)));

            expect(handler.extractProperties(dict).title).toBe('Layout');
        });

        it('keeps a trailing lone backslash when sanitizing an unterminated string', () => {
            const handler = new InteractiveVideoHandler();
            // Not reachable through extractHtmlView (the balanced JSON always ends in "}"),
            // so the sanitizer is exercised directly.
            const sanitize = (value: string): string => handler['sanitizeJsonString'](value);

            expect(sanitize('{"a":"x\\')).toBe('{"a":"x\\');
            expect(sanitize('{"a":"x\\n\\"y"}')).toBe('{"a":"x\\n\\"y"}');
            expect(sanitize('')).toBe('');
        });
    });

    describe('fields extraction', () => {
        it('ignores text fields with no usable content and joins the rest', () => {
            const handler = new InteractiveVideoHandler();
            const dict = fieldsDictionary(
                '<instance class="TextAreaField"/>',
                '<instance class="TextAreaField"><dictionary/></instance>',
                textAreaField('   '),
                `<instance class="TextAreaField">
                    <dictionary>
                        <string role="key" value="content"/>
                        <string value="not a unicode value"/>
                    </dictionary>
                </instance>`,
                textAreaField('<p>First</p>', '_content'),
                textAreaField('<p>Second</p>', 'content'),
            );

            expect(handler.extractHtmlView(dict)).toBe('<p>First</p>\n<p>Second</p>');
            expect(handler.extractProperties(dict)).toEqual({});
        });

        it('returns nothing when every field is empty', () => {
            const handler = new InteractiveVideoHandler();
            const dict = fieldsDictionary(textAreaField(''), '<instance class="TextField"><dictionary/></instance>');

            expect(handler.extractHtmlView(dict)).toBe('');
            expect(handler.extractProperties(dict)).toEqual({});
        });

        it('stops at a fields key that is not followed by a list', () => {
            const handler = new InteractiveVideoHandler();
            const dict = createDictionary(`
                <dictionary>
                    <string role="key" value="fields"/>
                    <string value="corrupted"/>
                    <string role="key" value="fields"/>
                    <list>${textAreaField('<p>Ignored</p>')}</list>
                </dictionary>
            `);

            expect(handler.extractHtmlView(dict)).toBe('');
        });
    });

    describe('already-transformed (modern) content', () => {
        it('reads properties from an existing JSON contents script', () => {
            const handler = new InteractiveVideoHandler();
            const config = {
                slides: [{ type: 'text', startTime: 3 }],
                title: 'Modern',
                coverType: 'poster',
                scoreNIA: true,
                evaluation: true,
                evaluationID: 'eval-1',
                ideviceID: 'stored-id',
            };
            const dict = fieldsDictionary(
                textAreaField(
                    `<div class="exe-interactive-video"><script id="exe-interactive-video-contents" type="application/json">${JSON.stringify(config)}</script></div>`,
                ),
            );

            expect(handler.extractProperties(dict, 'fallback-id')).toEqual({
                slides: config.slides,
                title: 'Modern',
                description: '',
                coverType: 'poster',
                i18n: {},
                scorm: {},
                scoreNIA: true,
                evaluation: true,
                evaluationID: 'eval-1',
                ideviceID: 'stored-id',
            });
        });

        it('returns no properties when the existing JSON contents script is malformed', () => {
            const handler = new InteractiveVideoHandler();
            const dict = fieldsDictionary(
                textAreaField(
                    '<div class="exe-interactive-video"><script id="exe-interactive-video-contents" type="application/json">{"slides":[</script></div>',
                ),
            );

            expect(handler.extractHtmlView(dict)).toContain('{"slides":[');
            expect(handler.extractProperties(dict)).toEqual({});
        });

        it('defaults the iDevice id to an empty string when none is known', () => {
            const handler = new InteractiveVideoHandler();
            const dict = fieldsDictionary(textAreaField(legacyVideo('{"slides":[]}')));

            expect(handler.extractProperties(dict).ideviceID).toBe('');
        });
    });

    describe('referenced fields', () => {
        it('resolves a referenced content field through the context resolver', () => {
            const handler = new InteractiveVideoHandler();
            const referenced = createDictionary(
                textAreaField(legacyVideo('{"slides":[{"type":"text"}],"title":"Referenced"}')).replace(
                    '<instance class="TextAreaField">',
                    '<instance class="TextAreaField" reference="12">',
                ),
            );
            const dict = createDictionary(`
                <dictionary>
                    <string role="key" value="fields"/>
                    <list><reference key="12"/></list>
                </dictionary>
            `);
            const context = {
                language: 'en',
                ideviceId: 'idevice-1',
                className: 'exe.engine.jsidevice.JsIdevice',
                ideviceType: 'interactive-video',
                resolveReference: (key: string) => (key === '12' ? referenced : undefined),
            };

            expect(handler.extractHtmlView(dict, context)).toContain('exe-interactive-video-contents');
            expect(handler.extractProperties(dict, 'idevice-1', context).title).toBe('Referenced');
        });

        it('keeps inline fields and resolved references in document order', () => {
            const handler = new InteractiveVideoHandler();
            const referenced = createDictionary(textAreaField('<p>Second</p>'));
            const dict = fieldsDictionary(textAreaField('<p>First</p>'), '<reference key="7"/>');
            const context = {
                language: 'en',
                ideviceId: 'idevice-1',
                className: 'exe.engine.jsidevice.JsIdevice',
                resolveReference: (key: string) => (key === '7' ? referenced : undefined),
            };

            expect(handler.extractHtmlView(dict, context)).toBe('<p>First</p>\n<p>Second</p>');
        });

        it('skips a reference that the context cannot resolve', () => {
            const handler = new InteractiveVideoHandler();
            const dict = fieldsDictionary(textAreaField('<p>Inline</p>'), '<reference key="99"/>');
            const context = {
                language: 'en',
                ideviceId: 'idevice-1',
                className: 'exe.engine.jsidevice.JsIdevice',
                resolveReference: () => undefined,
            };

            expect(handler.extractHtmlView(dict, context)).toBe('<p>Inline</p>');
        });

        it('ignores references when no resolver is available', () => {
            const handler = new InteractiveVideoHandler();
            const dict = fieldsDictionary('<reference key="12"/>');

            expect(handler.extractHtmlView(dict)).toBe('');
            expect(handler.extractProperties(dict, 'idevice-1')).toEqual({});
        });
    });
});
