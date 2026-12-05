import { describe, expect, it } from 'bun:test';
import { DOMParser } from '@xmldom/xmldom';

import { encryptDataGame } from '../../export/utils/dataGameCipher';
import { GameHandler } from './GameHandler';
import type { IdeviceHandlerContext } from './IdeviceHandler';

/**
 * Create an element from a legacy contentv3.xml fragment.
 */
function createElement(xml: string): Element {
    const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement;
    if (!root) throw new Error('Test XML has no root element');
    // xmldom stands in for the browser DOM the handlers are typed against.
    return root as unknown as Element;
}

/** Escape a value for an XML attribute, as eXe 2.x serialized TextAreaField content. */
function xmlAttr(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function textAreaField(html: string, reference?: string): string {
    const ref = reference ? ` reference="${reference}"` : '';
    return `
        <instance class="TextAreaField"${ref}>
            <dictionary>
                <string role="key" value="content_w_resourcePaths"/>
                <unicode value="${xmlAttr(html)}"/>
            </dictionary>
        </instance>`;
}

/** JsIdevice dictionary with a single TextAreaField holding the given HTML. */
function gameDictionary(html: string): Element {
    return createElement(`
        <dictionary>
            <string role="key" value="fields"/>
            <list>${textAreaField(html)}</list>
        </dictionary>
    `);
}

/** Game HTML as stored by the legacy editor: an intro plus the hidden DataGame div. */
function gameHtml(divClass: string, data: string): string {
    return `<div class="game-IDevice"><p>Intro</p><div class="${divClass} js-hidden">${data}</div></div>`;
}

describe('GameHandler', () => {
    describe('plain JSON (flipcards) recovery', () => {
        it('re-escapes legacy newline and tab escapes that decoding turned into control characters', () => {
            const handler = new GameHandler();
            // eXe 2.x stores "\n" literally; decodeHtmlContent turns it into a real newline,
            // which is not valid inside a JSON string until it is escaped again.
            const dict = gameDictionary(
                gameHtml('flipcards-DataGame', '{"typeGame":"FlipCards","cards":[{"front":"one\\ntwo\\tthree"}]}'),
            );

            const properties = handler.extractProperties(dict);
            const html = handler.extractHtmlView(dict);

            expect(properties).toEqual({ typeGame: 'FlipCards', cards: [{ front: 'one\ntwo\tthree' }] });
            expect(handler.getTargetType()).toBe('flipcards');
            expect(html).toContain(
                '<div class="flipcards-DataGame js-hidden">{&quot;typeGame&quot;:&quot;FlipCards&quot;,&quot;cards&quot;:[{&quot;front&quot;:&quot;one\\ntwo\\tthree&quot;}]}</div>',
            );
        });

        it('treats non-breaking spaces between JSON tokens as regular spaces', () => {
            const handler = new GameHandler();
            const dict = gameDictionary(gameHtml('flipcards-DataGame', '{"typeGame":"FlipCards",&nbsp;"cards":[]}'));

            expect(handler.extractProperties(dict)).toEqual({ typeGame: 'FlipCards', cards: [] });
        });

        it('drops control characters that have no JSON escape', () => {
            const handler = new GameHandler();
            const dict = createElement(`
                <dictionary>
                    <string role="key" value="fields"/>
                    <list>
                        <instance class="TextAreaField">
                            <dictionary>
                                <string role="key" value="content"/>
                                <unicode value="&lt;div class=&quot;flipcards-DataGame&quot;&gt;{&quot;typeGame&quot;:&quot;Flip&#1;Cards&quot;}&lt;/div&gt;"/>
                            </dictionary>
                        </instance>
                    </list>
                </dictionary>
            `);

            expect(handler.extractProperties(dict)).toEqual({ typeGame: 'FlipCards' });
        });

        it('keeps the original HTML and returns no properties for unrecoverable JSON', () => {
            const handler = new GameHandler();
            const original = gameHtml('flipcards-DataGame', '{"typeGame": }');
            const dict = gameDictionary(original);

            expect(handler.extractProperties(dict)).toEqual({});
            expect(handler.extractHtmlView(dict)).toBe(original);
        });

        it('ignores DataGame content that is not a JSON object', () => {
            const handler = new GameHandler();
            const original = gameHtml('flipcards-DataGame', '["front","back"]');
            const dict = gameDictionary(original);

            expect(handler.extractProperties(dict)).toEqual({});
            expect(handler.extractHtmlView(dict)).toBe(original);
        });

        it('trims trailing text after the JSON object', () => {
            const handler = new GameHandler();
            const dict = gameDictionary(gameHtml('mapa-DataGame', '{"typeGame":"Mapa"} // legacy'));

            expect(handler.extractProperties(dict)).toEqual({ typeGame: 'Mapa' });
            expect(handler.getTargetType()).toBe('map');
            expect(handler.extractHtmlView(dict)).toContain('{&quot;typeGame&quot;:&quot;Mapa&quot;}</div>');
        });

        it('writes dollar signs in game text literally into the DataGame div', () => {
            const handler = new GameHandler();
            const dict = gameDictionary(gameHtml('flipcards-DataGame', '{"cards":[{"front":"costs $1 or $&"}]}'));

            const html = handler.extractHtmlView(dict);

            expect(html).toContain('costs $1 or $&amp;');
            expect(html.match(/flipcards-DataGame/g)).toHaveLength(1);
        });

        it('keeps every replacement-pattern sequence in game text literal', () => {
            const handler = new GameHandler();
            const front = "$$ $' $` $2 $<name>";
            const dict = gameDictionary(gameHtml('flipcards-DataGame', JSON.stringify({ cards: [{ front }] })));

            const html = handler.extractHtmlView(dict);

            expect(html).toBe(
                `<div class="game-IDevice"><p>Intro</p><div class="flipcards-DataGame js-hidden">` +
                    `{&quot;cards&quot;:[{&quot;front&quot;:&quot;$$ $&#039; $\` $2 $&lt;name&gt;&quot;}]}</div></div>`,
            );
        });
    });

    describe('encrypted games', () => {
        it('extracts the JSON object embedded in decrypted text', () => {
            const handler = new GameHandler();
            const encrypted = encryptDataGame('prefix {"typeGame":"Rosco"} suffix');
            const dict = gameDictionary(gameHtml('rosco-DataGame', encrypted));

            expect(handler.extractProperties(dict)).toEqual({ typeGame: 'Rosco' });
            expect(handler.getTargetType()).toBe('az-quiz-game');
            // Encrypted payloads are kept as stored.
            expect(handler.extractHtmlView(dict)).toContain(encrypted);
        });

        it('returns no properties when the decrypted data holds no JSON object', () => {
            const handler = new GameHandler();
            const dict = gameDictionary(gameHtml('candado-DataGame', encryptDataGame('not json at all')));

            expect(handler.extractProperties(dict)).toEqual({});
            // The type is still detected from the DataGame div.
            expect(handler.getTargetType()).toBe('padlock');
        });

        it('parses unencrypted JSON stored in an encrypted game type', () => {
            const handler = new GameHandler();
            const dict = gameDictionary(gameHtml('sopa-DataGame', '{"typeGame":"Sopa"}'));

            expect(handler.extractProperties(dict)).toEqual({ typeGame: 'Sopa' });
            expect(handler.getTargetType()).toBe('word-search');
        });
    });

    describe('content without game data', () => {
        it('returns the field HTML unchanged and no properties', () => {
            const handler = new GameHandler();
            const dict = gameDictionary('<p>Just text, no DataGame</p>');

            expect(handler.extractHtmlView(dict)).toBe('<p>Just text, no DataGame</p>');
            expect(handler.extractProperties(dict)).toEqual({});
            expect(handler.getTargetType()).toBe('text');
        });

        it('skips non-text fields and a fields key without a list', () => {
            const handler = new GameHandler();
            const dict = createElement(`
                <dictionary>
                    <string role="key" value="fields"/>
                    <dictionary/>
                </dictionary>
            `);
            const mixed = createElement(`
                <dictionary>
                    <string role="key" value="fields"/>
                    <list>
                        <instance class="ImageField"><dictionary/></instance>
                        <instance class="TextField"><dictionary/></instance>
                        ${textAreaField('<p>Kept</p>')}
                    </list>
                </dictionary>
            `);

            expect(handler.extractHtmlView(dict)).toBe('');
            expect(handler.extractHtmlView(mixed)).toBe('<p>Kept</p>');
        });

        it('maps an unknown detected type to itself and normalizes -activity suffixes', () => {
            const handler = new GameHandler();

            expect(handler.canHandle('JsIdevice', 'beforeafter-activity')).toBe(true);
            expect(handler.getTargetType()).toBe('beforeafter');
            expect(handler.canHandle('JsIdevice', 'unknown-activity')).toBe(false);
            expect(handler.extractFeedback(createElement('<dictionary/>'))).toEqual({ content: '', buttonCaption: '' });
        });
    });

    describe('referenced fields', () => {
        it('extracts properties from a referenced DataGame field', () => {
            const handler = new GameHandler();
            const referenced = createElement(
                textAreaField(gameHtml('flipcards-DataGame', '{"typeGame":"FlipCards"}'), '33'),
            );
            const dict = createElement(`
                <dictionary>
                    <string role="key" value="fields"/>
                    <list><reference key="33"/></list>
                </dictionary>
            `);
            const context: IdeviceHandlerContext = {
                language: 'en',
                ideviceId: 'idevice-1',
                className: 'exe.engine.jsidevice.JsIdevice',
                resolveReference: key => (key === '33' ? referenced : undefined),
            };

            expect(handler.extractHtmlView(dict, context)).toContain('flipcards-DataGame');
            expect(handler.extractProperties(dict, 'idevice-1', context)).toEqual({ typeGame: 'FlipCards' });
        });

        /** JsIdevice dictionary whose only field is a back-reference to key "33". */
        function referencingDictionary(): Element {
            return createElement(`
                <dictionary>
                    <string role="key" value="fields"/>
                    <list><reference key="33"/></list>
                </dictionary>
            `);
        }

        function contextResolving(field: Element): IdeviceHandlerContext {
            return {
                language: 'en',
                ideviceId: 'idevice-1',
                className: 'exe.engine.jsidevice.JsIdevice',
                resolveReference: key => (key === '33' ? field : undefined),
            };
        }

        it('detects the game type from a referenced DataGame field', () => {
            const handler = new GameHandler();
            const referenced = createElement(textAreaField(gameHtml('mapa-DataGame', '{"typeGame":"Mapa"}'), '33'));

            // className alone does not identify the game; the DataGame div must.
            expect(handler.canHandle('exe.engine.jsidevice.JsIdevice')).toBe(false);
            expect(
                handler.extractProperties(referencingDictionary(), 'idevice-1', contextResolving(referenced)),
            ).toEqual({
                typeGame: 'Mapa',
            });
            expect(handler.getTargetType()).toBe('map');
        });

        it('decrypts an encrypted game stored in a referenced field', () => {
            const handler = new GameHandler();
            const encrypted = encryptDataGame('{"typeGame":"Rosco"}');
            const referenced = createElement(textAreaField(gameHtml('rosco-DataGame', encrypted), '33'));

            expect(
                handler.extractProperties(referencingDictionary(), 'idevice-1', contextResolving(referenced)),
            ).toEqual({
                typeGame: 'Rosco',
            });
            expect(handler.getTargetType()).toBe('az-quiz-game');
        });

        it('returns no properties for a referenced field without a resolver', () => {
            const handler = new GameHandler();

            expect(handler.extractProperties(referencingDictionary())).toEqual({});
            expect(handler.getTargetType()).toBe('text');
        });
    });
});
