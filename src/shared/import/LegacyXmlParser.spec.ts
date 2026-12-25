/**
 * LegacyXmlParser Unit Tests
 *
 * Tests for parsing legacy .elp files (contentv3.xml Python pickle format)
 */

import { DOMParser } from '@xmldom/xmldom';
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { LegacyXmlParser } from './LegacyXmlParser';
import { FEEDBACK_TRANSLATIONS } from './interfaces';

describe('LegacyXmlParser', () => {
    let parser: LegacyXmlParser;

    beforeEach(() => {
        parser = new LegacyXmlParser();
    });

    describe('constructor', () => {
        it('should create an instance with default logger', () => {
            const instance = new LegacyXmlParser();
            expect(instance).toBeDefined();
        });

        it('should create an instance with custom logger', () => {
            const customLogger = {
                log: () => {},
                warn: () => {},
                error: () => {},
            };
            const instance = new LegacyXmlParser(customLogger);
            expect(instance).toBeDefined();
        });
    });

    describe('static properties', () => {
        it('should have LEGACY_ICON_MAP', () => {
            expect(LegacyXmlParser.LEGACY_ICON_MAP).toBeDefined();
            expect(LegacyXmlParser.LEGACY_ICON_MAP.preknowledge).toBe('think');
            expect(LegacyXmlParser.LEGACY_ICON_MAP.reading).toBe('book');
            expect(LegacyXmlParser.LEGACY_ICON_MAP.casestudy).toBe('case');
        });

        it('should have FEEDBACK_TRANSLATIONS imported from interfaces', () => {
            // FEEDBACK_TRANSLATIONS is now a shared constant imported from interfaces
            expect(FEEDBACK_TRANSLATIONS).toBeDefined();
            expect(FEEDBACK_TRANSLATIONS.es).toBe('Mostrar retroalimentación');
            expect(FEEDBACK_TRANSLATIONS.en).toBe('Show Feedback');
        });

        it('should have IDEVICE_TITLE_TRANSLATIONS', () => {
            expect(LegacyXmlParser.IDEVICE_TITLE_TRANSLATIONS).toBeDefined();
            expect(LegacyXmlParser.IDEVICE_TITLE_TRANSLATIONS['Case Study']).toBeDefined();
            expect(LegacyXmlParser.IDEVICE_TITLE_TRANSLATIONS['Case Study'].en).toBe('Case Study');
        });

        it('should have DEFAULT_IDEVICE_TITLES with all default title variations', () => {
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES).toBeDefined();
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES).toBeInstanceOf(Set);

            // English defaults
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('Free Text')).toBe(true);
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('Text')).toBe(true);

            // Spanish defaults
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('Texto libre')).toBe(true);
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('Texto')).toBe(true);

            // Catalan defaults
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('Text lliure')).toBe(true);

            // Basque defaults
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('Testu librea')).toBe(true);
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('Testua')).toBe(true);

            // Should NOT contain empty string
            expect(LegacyXmlParser.DEFAULT_IDEVICE_TITLES.has('')).toBe(false);
        });
    });

    describe('getLocalizedFeedbackText', () => {
        it('should return Spanish text for es language', () => {
            const result = parser.getLocalizedFeedbackText('es');
            expect(result).toBe('Mostrar retroalimentación');
        });

        it('should return English text for en language', () => {
            const result = parser.getLocalizedFeedbackText('en');
            expect(result).toBe('Show Feedback');
        });

        it('should handle language codes with region', () => {
            const result = parser.getLocalizedFeedbackText('es-ES');
            expect(result).toBe('Mostrar retroalimentación');
        });

        it('should default to Spanish for unknown languages', () => {
            const result = parser.getLocalizedFeedbackText('xx');
            expect(result).toBe('Mostrar retroalimentación');
        });

        it('should default to Spanish for empty string', () => {
            const result = parser.getLocalizedFeedbackText('');
            expect(result).toBe('Mostrar retroalimentación');
        });
    });

    describe('getLocalizedCaseStudyTitle', () => {
        it('should return Spanish title for es language', () => {
            const result = parser.getLocalizedCaseStudyTitle('es');
            expect(result).toBe('Caso practico');
        });

        it('should return English title for en language', () => {
            const result = parser.getLocalizedCaseStudyTitle('en');
            expect(result).toBe('Case Study');
        });
    });

    describe('getLocalizedIdeviceTitle', () => {
        it('should translate Activity to Spanish', () => {
            const result = parser.getLocalizedIdeviceTitle('Activity', 'es');
            expect(result).toBe('Actividad');
        });

        it('should translate Objectives to English', () => {
            const result = parser.getLocalizedIdeviceTitle('Objectives', 'en');
            expect(result).toBe('Objectives');
        });

        it('should return null for unknown titles', () => {
            const result = parser.getLocalizedIdeviceTitle('Unknown Title', 'es');
            expect(result).toBeNull();
        });
    });

    describe('preprocessLegacyXml', () => {
        it('should remove 5-space indentation', () => {
            const input = 'text     more text';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toBe('textmore text');
        });
        it('should remove tabs', () => {
            const input = 'text\tmore text';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toBe('textmore text');
        });
        it('should convert Windows line endings', () => {
            const input = 'line1\r\nline2';
            const result = parser.preprocessLegacyXml(input);
            // After preprocessing: \r becomes \n, \n\n becomes \n
            expect(result).not.toContain('\r');
        });
        it('should convert hex escape sequences', () => {
            const input = '\\x41\\x42\\x43';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toBe('ABC');
        });
        it('should convert literal \\n to entity', () => {
            const input = 'text\\nmore text';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toContain('&#10;');
        });
        it('should keep encoded pre content inside unicode value attribute', () => {
            const input = 'x     <unicode value="before\t&lt;pre&gt;\tkeep     spacing&lt;/pre&gt;\tafter     end"/>';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toBe('x<unicode value="before&lt;pre&gt;\tkeep     spacing&lt;/pre&gt;afterend"/>');
        });
        it('should preserve \\nabla instead of converting \\n to a line-break entity', () => {
            const input = '\\( \\nabla \\times \\vec{F} \\)';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toContain('\\nabla');
            expect(result).not.toContain('&#10;abla');
        });
        it('should preserve \\newcommand', () => {
            const input = '\\( \\newcommand{\\vec}[1]{\\mathbf{#1}} \\)';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toContain('\\newcommand');
        });
        it('should preserve \\notin, \\neq and \\ngeq', () => {
            const input = '\\( a \\notin B \\quad x \\neq y \\quad x \\ngeq y \\)';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toContain('\\notin');
            expect(result).toContain('\\neq');
            expect(result).toContain('\\ngeq');
        });
        it('should handle mixed content with real line breaks and LaTeX commands together', () => {
            const input = 'Line1\\nLine2 with formula \\( \\nabla f(x) \\)';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toContain('Line1&#10;Line2');
            expect(result).toContain('\\nabla');
        });
        it('should preserve \\nabla inside a real eXe unicode value attribute', () => {
            const input =
                '<unicode content="true" value="\\( \\nabla \\times \\vec{F} = \\left( \\tfrac{\\partial}{\\partial x} \\right) \\)"/>';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toContain('\\nabla');
            expect(result).not.toMatch(/&#10;abla/);
        });

        // --- REVIEWER REGRESSION TEST (Currency vs Formula, same fix as decodeHtmlContent) ---

        it('should convert a literal \\n between two currency amounts (not treat it as a LaTeX block)', () => {
            // Without a currency guard, "$5...$10" could be greedily matched as a single
            // $...$ LaTeX block, leaving the literal "\n" between them unconverted.
            const input = 'Price: $5\\nNew price: $10';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toBe('Price: $5&#10;New price: $10');
        });

        it('should still protect a real $...$ formula between two currency amounts', () => {
            const input = 'Price: $5, formula $x \\nabla y$, total: $10';
            const result = parser.preprocessLegacyXml(input);
            expect(result).toContain('\\nabla');
            expect(result).not.toMatch(/&#10;abla/);
        });
    });

    describe('parse', () => {
        it('should parse simple legacy XML structure', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Test Project"/>
    <string role="key" value="_author"/>
    <unicode value="Test Author"/>
    <string role="key" value="_description"/>
    <unicode value="Test Description"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Home Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            expect(result).toBeDefined();
            expect(result.meta).toBeDefined();
            expect(result.meta.title).toBe('Test Project');
            expect(result.meta.author).toBe('Test Author');
            expect(result.meta.description).toBe('Test Description');
            expect(result.meta.language).toBe('en');
            expect(result.pages).toBeInstanceOf(Array);
            expect(result.pages.length).toBeGreaterThanOrEqual(1);
        });

        it('should extract metadata with export options', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_addPagination"/>
    <bool value="1"/>
    <string role="key" value="_addSearchBox"/>
    <bool value="1"/>
    <string role="key" value="_addExeLink"/>
    <bool value="0"/>
    <string role="key" value="exportSource"/>
    <bool value="1"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            expect(result.meta.pp_addPagination).toBe(true);
            expect(result.meta.pp_addSearchBox).toBe(true);
            expect(result.meta.pp_addExeLink).toBe(false);
            expect(result.meta.exportSource).toBe(true);
        });

        it('should handle legacy license values', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="license"/>
    <unicode value="None"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // "None" should be converted to empty string
            expect(result.meta.license).toBe('');
        });

        it('should extract page with FreeTextIdevice', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Test Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Free Text Title"/>
              <string role="key" value="icon"/>
              <string value="reading"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Hello World&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            expect(result.pages.length).toBeGreaterThanOrEqual(1);
            const page = result.pages[0];
            expect(page.blocks).toBeDefined();
            expect(page.blocks.length).toBeGreaterThanOrEqual(1);

            const block = page.blocks[0];
            expect(block.idevices).toBeDefined();
            expect(block.idevices.length).toBeGreaterThanOrEqual(1);

            const idevice = block.idevices[0];
            expect(idevice.type).toBe('text');
            expect(idevice.htmlView).toContain('Hello World');
            expect(idevice.icon).toBe('book'); // 'reading' maps to 'book'
        });

        it('should normalize legacy rubric html to canonical serialized format with DataGame', () => {
            const legacyRubricHtml =
                '&lt;div class="exe-rubrics-instructions"&gt;&lt;p&gt;Instr&lt;/p&gt;&lt;/div&gt;' +
                '&lt;div class="rubric"&gt;' +
                '&lt;table class="exe-table"&gt;' +
                '&lt;caption&gt;Legacy Rubric&lt;/caption&gt;' +
                '&lt;thead&gt;&lt;tr&gt;&lt;th&gt;&amp;nbsp;&lt;/th&gt;&lt;th&gt;L1&lt;/th&gt;&lt;/tr&gt;&lt;/thead&gt;' +
                '&lt;tbody&gt;&lt;tr&gt;&lt;th&gt;C1&lt;/th&gt;&lt;td&gt;D1 &lt;span&gt;(3)&lt;/span&gt;&lt;/td&gt;&lt;/tr&gt;&lt;/tbody&gt;' +
                '&lt;/table&gt;' +
                '&lt;ul class="exe-rubric-strings"&gt;&lt;li class="activity"&gt;Activity&lt;/li&gt;&lt;/ul&gt;' +
                '&lt;/div&gt;' +
                '&lt;div class="exe-rubrics-text-after"&gt;&lt;p&gt;After&lt;/p&gt;&lt;/div&gt;';

            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.jsidevice.JsIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Rubric"/>
              <string role="key" value="_iDeviceDir"/>
              <unicode value="rubrics"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode>${legacyRubricHtml}</unicode>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const idevice = result.pages[0].blocks[0].idevices[0];
            expect(idevice.type).toBe('rubric');
            expect(idevice.cssClass).toBe('rubric');
            expect(idevice.htmlView).toContain('exe-rubrics-DataGame');
            expect(idevice.htmlView).toContain('exe-rubrics-richtext-data');
            expect(idevice.htmlView).toContain('exe-rubrics-strings');
            expect(idevice.htmlView).toContain('exe-rubrics-wrapper');
            expect(idevice.htmlView).toContain('id="exe-rubrics-header"');
            expect(idevice.htmlView).toContain('data-rubric-field="activity"');
            expect(idevice.htmlView).toContain('data-rubric-field="name"');
            expect(idevice.htmlView).toContain('data-rubric-field="score"');
            expect(idevice.htmlView).toContain('data-rubric-field="date"');
            expect(idevice.htmlView).toContain('data-rubric-field="notes"');
            expect(idevice.htmlView).toContain('exe-rubrics-download');
            expect(idevice.htmlView).toContain('exe-rubrics-reset');
            expect(idevice.htmlView).toContain('data-rubric-table-type="export"');

            const payloadMatch = idevice.htmlView.match(
                /<div class="exe-rubrics-DataGame js-hidden">([\s\S]*?)<\/div>/,
            );
            expect(payloadMatch).not.toBeNull();
            const parsedPayload = JSON.parse(unescape(payloadMatch![1]));
            expect(parsedPayload.title).toBe('Legacy Rubric');
            expect(parsedPayload.categories).toEqual(['C1']);
            expect(parsedPayload.scores).toEqual(['L1']);
            expect(parsedPayload.descriptions[0][0]).toEqual({ text: 'D1', weight: '3' });
        });

        it('should use Imported rubric as fallback title when legacy table has no caption', () => {
            const legacyRubricHtml =
                '&lt;div class="rubric"&gt;' +
                '&lt;table class="exe-table"&gt;' +
                '&lt;thead&gt;&lt;tr&gt;&lt;th&gt;&amp;nbsp;&lt;/th&gt;&lt;th&gt;L1&lt;/th&gt;&lt;/tr&gt;&lt;/thead&gt;' +
                '&lt;tbody&gt;&lt;tr&gt;&lt;th&gt;C1&lt;/th&gt;&lt;td&gt;D1&lt;/td&gt;&lt;/tr&gt;&lt;/tbody&gt;' +
                '&lt;/table&gt;' +
                '&lt;ul class="exe-rubric-strings"&gt;&lt;li class="activity"&gt;Activity&lt;/li&gt;&lt;/ul&gt;' +
                '&lt;/div&gt;';

            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_lang"/>
    <unicode value="en"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.jsidevice.JsIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Rubric"/>
              <string role="key" value="_iDeviceDir"/>
              <unicode value="rubrics"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode>${legacyRubricHtml}</unicode>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const idevice = result.pages[0].blocks[0].idevices[0];
            const payloadMatch = idevice.htmlView.match(
                /<div class="exe-rubrics-DataGame js-hidden">([\s\S]*?)<\/div>/,
            );
            expect(payloadMatch).not.toBeNull();
            const parsedPayload = JSON.parse(unescape(payloadMatch![1]));
            expect(parsedPayload.title).toBe('Imported rubric');
        });

        it('should remove outer exe-text wrapper in final parsed htmlView', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Test Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Free Text Title"/>
              <string role="key" value="content"/>
              <unicode value="&lt;div class=&quot;exe-text&quot;&gt;&lt;p&gt;Imported text&lt;/p&gt;&lt;/div&gt;"/>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const idevice = result.pages[0]?.blocks[0]?.idevices[0];

            expect(idevice?.htmlView).toBe('<p>Imported text</p>');
            expect(idevice?.htmlView).not.toContain('class="exe-text"');
        });

        it('should remove exe-text wrapper and keep trailing legacy feedback siblings', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Test Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Free Text"/>
              <string role="key" value="content"/>
              <unicode value="&lt;div class=&quot;exe-text&quot;&gt;&lt;p&gt;Main&lt;/p&gt;&lt;/div&gt;&lt;div class=&quot;iDevice_buttons feedback-button js-required&quot;&gt;&lt;input type=&quot;button&quot; class=&quot;feedbackbutton&quot; value=&quot;Info&quot; /&gt;&lt;/div&gt;&lt;div class=&quot;feedback js-feedback js-hidden&quot;&gt;Info content&lt;/div&gt;"/>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const idevice = result.pages[0]?.blocks[0]?.idevices[0];

            expect(idevice?.htmlView).toContain('<p>Main</p>');
            expect(idevice?.htmlView).toContain('iDevice_buttons feedback-button');
            expect(idevice?.htmlView).toContain('Info content');
            expect(idevice?.htmlView).not.toContain('<div class="exe-text">');
        });

        it('should handle page hierarchy', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Child Page"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            expect(result.pages.length).toBeGreaterThanOrEqual(2);

            // With root flattening, both pages should be at root level
            const rootPage = result.pages.find(p => p.title === 'Root Page');
            const childPage = result.pages.find(p => p.title === 'Child Page');

            expect(rootPage).toBeDefined();
            expect(childPage).toBeDefined();
        });

        it('should handle malformed XML gracefully', () => {
            // @xmldom/xmldom >=0.9 throws ParseError for malformed XML (e.g. unclosed tags)
            // LegacyXmlParser wraps it in a plain Error with a descriptive message
            const invalidXml = '<invalid><xml>';

            expect(() => parser.parse(invalidXml)).toThrow('XML parsing error');
        });
    });

    describe('iDevice type mapping', () => {
        it('should map TrueFalseIdevice to trueorfalse', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.truefalseidevice.TrueFalseIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="True False Question"/>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const idevice = result.pages[0]?.blocks[0]?.idevices[0];

            expect(idevice?.type).toBe('trueorfalse');
        });

        it('should map MultichoiceIdevice to form', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.multichoiceidevice.MultichoiceIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Multiple Choice"/>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const idevice = result.pages[0]?.blocks[0]?.idevices[0];

            expect(idevice?.type).toBe('form');
        });

        it('should map CasestudyIdevice to casestudy', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.casestudyidevice.CasestudyIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Case Study"/>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const idevice = result.pages[0]?.blocks[0]?.idevices[0];

            expect(idevice?.type).toBe('casestudy');
        });

        it('should map unknown iDevices to text', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.unknownidevice.UnknownIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Unknown"/>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const idevice = result.pages[0]?.blocks[0]?.idevices[0];

            expect(idevice?.type).toBe('text');
        });
    });

    describe('findAllNodes - unique node handling', () => {
        it('should include inline node definitions with content even when appearing after parentNode key', () => {
            // This tests the fix for nodes defined inline within parentNode fields
            // Nodes with content (idevices) should be included even if inside parentNode
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Child Page 1"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list>
                <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="10">
                  <dictionary>
                    <string role="key" value="parentNode"/>
                    <instance class="exe.engine.node.Node" reference="4">
                      <dictionary>
                        <string role="key" value="_title"/>
                        <unicode value="Inline Defined Page"/>
                        <string role="key" value="parent"/>
                        <reference key="2"/>
                        <string role="key" value="idevices"/>
                        <list>
                          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="11">
                            <dictionary>
                              <string role="key" value="_title"/>
                              <unicode value="Content"/>
                            </dictionary>
                          </instance>
                        </list>
                      </dictionary>
                    </instance>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // Should find the inline defined page (reference 4) because it has idevices content
            const inlinePage = result.pages.find(p => p.title === 'Inline Defined Page');
            expect(inlinePage).toBeDefined();
            expect(result.pages.length).toBeGreaterThanOrEqual(3);
        });

        it('should filter out empty phantom nodes inside parentNode fields', () => {
            // This tests the fix for mujeres_huella.elp where phantom nodes with
            // EXPLICIT empty idevices AND empty children lists cause duplicate nodes
            // The phantom node has the same title as the real root but different reference
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="4">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Real Root Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="5">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Child Page"/>
              <string role="key" value="parent"/>
              <reference key="4"/>
              <string role="key" value="idevices"/>
              <list>
                <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="10">
                  <dictionary>
                    <string role="key" value="parentNode"/>
                    <instance class="exe.engine.node.Node" reference="8">
                      <dictionary>
                        <string role="key" value="_title"/>
                        <unicode value="Real Root Page"/>
                        <string role="key" value="parent"/>
                        <none/>
                        <string role="key" value="idevices"/>
                        <list/>
                        <string role="key" value="children"/>
                        <list/>
                      </dictionary>
                    </instance>
                  </dictionary>
                </instance>
              </list>
              <string role="key" value="children"/>
              <list/>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="6">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Root Content"/>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // The phantom node (ref=8) inside parentNode should be filtered out
            // because it has EXPLICIT empty idevices AND empty children lists
            // Total pages should be 2: root + child (phantom filtered out, not 3)
            expect(result.pages.length).toBe(2);

            // Both pages should have unique IDs (no duplicate from phantom)
            const pageIds = result.pages.map(p => p.id);
            expect(pageIds).toContain('page-4'); // Real root
            expect(pageIds).toContain('page-5'); // Child
            expect(pageIds).not.toContain('page-8'); // Phantom should NOT be included

            // There should only be one page with title "Real Root Page"
            const rootTitlePages = result.pages.filter(p => p.title === 'Real Root Page');
            expect(rootTitlePages.length).toBe(1);
        });

        it('should NOT filter nodes inside parentNode if children list is missing', () => {
            // If a node inside parentNode is missing the children list, it's not considered
            // a phantom node and should be included (conservative approach)
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="10">
            <dictionary>
              <string role="key" value="parentNode"/>
              <instance class="exe.engine.node.Node" reference="3">
                <dictionary>
                  <string role="key" value="_title"/>
                  <unicode value="Node Missing Children"/>
                  <string role="key" value="parent"/>
                  <none/>
                  <string role="key" value="idevices"/>
                  <list/>
                </dictionary>
              </instance>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="children"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // Node with missing children list should NOT be filtered (conservative)
            // So we should have 2 pages: root + the node with missing children
            expect(result.pages.length).toBe(2);
            expect(result.pages.map(p => p.id)).toContain('page-3');
        });

        it('should NOT filter nodes inside parentNode if idevices list is missing', () => {
            // If a node inside parentNode is missing the idevices list, it's not considered
            // a phantom node and should be included (conservative approach)
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="10">
            <dictionary>
              <string role="key" value="parentNode"/>
              <instance class="exe.engine.node.Node" reference="3">
                <dictionary>
                  <string role="key" value="_title"/>
                  <unicode value="Node Missing Idevices"/>
                  <string role="key" value="parent"/>
                  <none/>
                  <string role="key" value="children"/>
                  <list/>
                </dictionary>
              </instance>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="children"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // Node with missing idevices list should NOT be filtered (conservative)
            // So we should have 2 pages: root + the node with missing idevices
            expect(result.pages.length).toBe(2);
            expect(result.pages.map(p => p.id)).toContain('page-3');
        });

        it('should NOT filter nodes that are not inside parentNode field', () => {
            // Nodes defined directly in children list (not inside parentNode) should
            // never be filtered, even if they have empty lists
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Empty Child Page"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
              <string role="key" value="children"/>
              <list/>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // Empty child page in regular children list should be included
            // (not filtered because it's not inside parentNode)
            expect(result.pages.length).toBe(2);
            const emptyChildPage = result.pages.find(p => p.title === 'Empty Child Page');
            expect(emptyChildPage).toBeDefined();
        });

        it('should skip duplicate node references', () => {
            // When a node is defined once and referenced multiple times,
            // it should only appear once in the result
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root Page"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Child Page"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Child Page Duplicate"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // Should only have one page with reference 3 (the first one)
            const childPages = result.pages.filter(p => p.id === 'page-3');
            expect(childPages.length).toBe(1);
            expect(childPages[0].title).toBe('Child Page');
        });
    });

    describe('page ordering', () => {
        it('should sort children by document order (position)', () => {
            // Children should be sorted by their position in the XML document
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="First Child"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
          <instance class="exe.engine.node.Node" reference="4">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Second Child"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
          <instance class="exe.engine.node.Node" reference="5">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Third Child"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // After flattening with root convention, children become top-level
            // and should maintain their document order
            const firstChild = result.pages.find(p => p.title === 'First Child');
            const secondChild = result.pages.find(p => p.title === 'Second Child');
            const thirdChild = result.pages.find(p => p.title === 'Third Child');

            expect(firstChild).toBeDefined();
            expect(secondChild).toBeDefined();
            expect(thirdChild).toBeDefined();

            // Positions should be sequential after flattening
            expect(firstChild!.position).toBeLessThan(secondChild!.position);
            expect(secondChild!.position).toBeLessThan(thirdChild!.position);
        });

        it('should reassign sequential positions after flattening', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Child A"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="children"/>
              <list>
                <instance class="exe.engine.node.Node" reference="4">
                  <dictionary>
                    <string role="key" value="_title"/>
                    <unicode value="Grandchild"/>
                    <string role="key" value="parent"/>
                    <reference key="3"/>
                    <string role="key" value="idevices"/>
                    <list/>
                  </dictionary>
                </instance>
              </list>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
          <instance class="exe.engine.node.Node" reference="5">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Child B"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list/>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // All positions should be sequential integers starting from 0
            for (let i = 0; i < result.pages.length; i++) {
                expect(result.pages[i].position).toBe(i);
            }
        });

        it('should sort root pages by document order', () => {
            // When there are multiple root pages (no single root to flatten),
            // they should be sorted by their position in the document
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="First Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // Verify pages are present and have sequential positions
            expect(result.pages.length).toBeGreaterThanOrEqual(1);
            expect(result.pages[0].position).toBe(0);
        });
    });

    describe('internal link conversion', () => {
        it('should convert exe-node: links to page IDs', () => {
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Home"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="About"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list>
                <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="4">
                  <dictionary>
                    <string role="key" value="_title"/>
                    <unicode value="Link Test"/>
                    <string role="key" value="fields"/>
                    <list>
                      <instance class="exe.engine.field.TextAreaField" reference="5">
                        <dictionary>
                          <string role="key" value="content_w_resourcePaths"/>
                          <unicode value="&lt;p&gt;&lt;a href=&quot;exe-node:Home&quot;&gt;Go to Home&lt;/a&gt;&lt;/p&gt;"/>
                        </dictionary>
                      </instance>
                    </list>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            // Find the About page which has the link
            const aboutPage = result.pages.find(p => p.title === 'About');
            expect(aboutPage).toBeDefined();

            if (aboutPage && aboutPage.blocks.length > 0 && aboutPage.blocks[0].idevices.length > 0) {
                const idevice = aboutPage.blocks[0].idevices[0];
                // The link should be converted to use page ID
                expect(idevice.htmlView).toContain('exe-node:');
            }
        });
    });

    describe('default iDevice title filtering', () => {
        it('should filter out "Free Text" default title and use empty block name', () => {
            const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Home"/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Free Text"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Content&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            expect(result.pages.length).toBeGreaterThan(0);
            const homePage = result.pages.find(p => p.title === 'Home');
            expect(homePage).toBeDefined();
            expect(homePage!.blocks.length).toBeGreaterThan(0);
            // The block name should be empty, not "Free Text"
            expect(homePage!.blocks[0].name).toBe('');
        });

        it('should filter out "Texto libre" Spanish default title', () => {
            const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Inicio"/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Texto libre"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Contenido&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const page = result.pages.find(p => p.title === 'Inicio');
            expect(page).toBeDefined();
            expect(page!.blocks[0].name).toBe('');
        });

        it('should filter out "Text" simple default title', () => {
            const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Page"/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.textidevice.TextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Text"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Content&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const page = result.pages.find(p => p.title === 'Page');
            expect(page).toBeDefined();
            expect(page!.blocks[0].name).toBe('');
        });

        it('should preserve custom user-defined titles', () => {
            const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Home"/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="My Custom Title"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Content&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const homePage = result.pages.find(p => p.title === 'Home');
            expect(homePage).toBeDefined();
            // Custom title should be preserved
            expect(homePage!.blocks[0].name).toBe('My Custom Title');
        });

        it('should preserve empty title when iDevice has no title', () => {
            const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Home"/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Content without title&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const homePage = result.pages.find(p => p.title === 'Home');
            expect(homePage).toBeDefined();
            // Empty title should remain empty
            expect(homePage!.blocks[0].name).toBe('');
        });

        it('should filter out Catalan "Text lliure" default title', () => {
            const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Inici"/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Text lliure"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Contingut&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const page = result.pages.find(p => p.title === 'Inici');
            expect(page).toBeDefined();
            expect(page!.blocks[0].name).toBe('');
        });

        it('should filter out Basque "Testu librea" default title', () => {
            const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Hasiera"/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Testu librea"/>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Edukia&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const page = result.pages.find(p => p.title === 'Hasiera');
            expect(page).toBeDefined();
            expect(page!.blocks[0].name).toBe('');
        });
    });

    describe('instance-by-reference resolution (H13 O(N^2) fix)', () => {
        it('resolves a <reference key="..."/> iDevice to the originally declared instance', () => {
            // The FreeTextIdevice (reference="3") is declared inline on the first page and
            // re-used on the second page through a <reference key="3"/> placeholder.
            // The referenced instance must resolve to the same iDevice content.
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="children"/>
        <list>
          <instance class="exe.engine.node.Node" reference="20">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Page With Inline iDevice"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list>
                <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
                  <dictionary>
                    <string role="key" value="fields"/>
                    <list>
                      <instance class="exe.engine.field.TextAreaField" reference="4">
                        <dictionary>
                          <string role="key" value="content_w_resourcePaths"/>
                          <unicode value="&lt;p&gt;Shared iDevice Content&lt;/p&gt;"/>
                        </dictionary>
                      </instance>
                    </list>
                  </dictionary>
                </instance>
              </list>
              <string role="key" value="children"/>
              <list/>
            </dictionary>
          </instance>
          <instance class="exe.engine.node.Node" reference="21">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="Page With Referenced iDevice"/>
              <string role="key" value="parent"/>
              <reference key="2"/>
              <string role="key" value="idevices"/>
              <list>
                <reference key="3"/>
              </list>
              <string role="key" value="children"/>
              <list/>
            </dictionary>
          </instance>
        </list>
        <string role="key" value="idevices"/>
        <list/>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);

            const inlinePage = result.pages.find(p => p.title === 'Page With Inline iDevice');
            const referencedPage = result.pages.find(p => p.title === 'Page With Referenced iDevice');

            expect(inlinePage).toBeDefined();
            expect(referencedPage).toBeDefined();

            // The inline page owns the real iDevice with its content.
            const inlineHtml = inlinePage!.blocks[0].idevices[0].htmlView;
            expect(inlineHtml).toContain('Shared iDevice Content');

            // The referenced page must resolve <reference key="3"/> to the SAME instance,
            // producing identical iDevice content (first-match semantics preserved).
            expect(referencedPage!.blocks.length).toBeGreaterThan(0);
            const referencedHtml = referencedPage!.blocks[0].idevices[0].htmlView;
            expect(referencedHtml).toContain('Shared iDevice Content');
            expect(referencedHtml).toBe(inlineHtml);
        });

        it('resolves field-level <reference key="..."/> to the first matching instance', () => {
            // A TextAreaField (reference="100") is declared inline in the first iDevice's
            // fields list and re-used via <reference key="100"/> in the second iDevice.
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="10">
            <dictionary>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="100">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Reused Field Content&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="11">
            <dictionary>
              <string role="key" value="fields"/>
              <list>
                <reference key="100"/>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const page = result.pages.find(p => p.title === 'Root');
            expect(page).toBeDefined();

            const ideviceHtmls = page!.blocks.flatMap(b => b.idevices.map(d => d.htmlView));
            const matching = ideviceHtmls.filter(html => html.includes('Reused Field Content'));
            // Both the inline and the referenced iDevice must carry the same field content.
            expect(matching.length).toBe(2);
        });

        it('leaves output unchanged when a reference points to a missing instance', () => {
            // <reference key="999"/> has no matching instance; it must be skipped silently
            // (mirrors the previous [0]-on-empty-array undefined behavior).
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <reference key="999"/>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="3">
            <dictionary>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="4">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;Present iDevice&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const page = result.pages.find(p => p.title === 'Root');
            expect(page).toBeDefined();

            const ideviceHtmls = page!.blocks.flatMap(b => b.idevices.map(d => d.htmlView));
            // Only the real iDevice survives; the dangling reference is dropped.
            expect(ideviceHtmls.some(html => html.includes('Present iDevice'))).toBe(true);
            expect(ideviceHtmls.length).toBe(1);
        });

        it('resolves the FIRST matching instance for duplicate reference values', () => {
            // Two instances share reference="50". Document order must win (first match),
            // matching the former getElementsByAttribute(...)[0] behavior.
            const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="50">
            <dictionary>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="60">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;FIRST instance&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
          <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="50">
            <dictionary>
              <string role="key" value="fields"/>
              <list>
                <instance class="exe.engine.field.TextAreaField" reference="61">
                  <dictionary>
                    <string role="key" value="content_w_resourcePaths"/>
                    <unicode value="&lt;p&gt;SECOND instance&lt;/p&gt;"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
          <reference key="50"/>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

            const result = parser.parse(legacyXml);
            const page = result.pages.find(p => p.title === 'Root');
            expect(page).toBeDefined();

            const ideviceHtmls = page!.blocks.flatMap(b => b.idevices.map(d => d.htmlView));
            // The <reference key="50"/> must resolve to the FIRST instance's content.
            const resolvedFromReference = ideviceHtmls.filter(html => html.includes('FIRST instance'));
            expect(resolvedFromReference.length).toBe(2); // inline first + referenced (same first instance)
            expect(ideviceHtmls.some(html => html.includes('SECOND instance'))).toBe(true);
        });

        it('scales to many cross-referencing instances without per-reference full scans', () => {
            // Build a document with one inline iDevice per page plus one back-reference per
            // page. With the previous O(N^2) full-document scan this pinned the event loop
            // for tens of seconds; the precomputed map makes it complete near-instantly.
            const pageCount = 4000;
            const pieces: string[] = [];
            pieces.push('<?xml version="1.0" encoding="utf-8"?>');
            pieces.push('<instance class="exe.engine.package.Package" reference="1">');
            pieces.push('  <dictionary>');
            pieces.push('    <string role="key" value="_title"/>');
            pieces.push('    <unicode value="Big Project"/>');
            pieces.push('    <string role="key" value="_root"/>');
            pieces.push('    <instance class="exe.engine.node.Node" reference="2">');
            pieces.push('      <dictionary>');
            pieces.push('        <string role="key" value="_title"/>');
            pieces.push('        <unicode value="Root"/>');
            pieces.push('        <string role="key" value="parent"/>');
            pieces.push('        <none/>');
            pieces.push('        <string role="key" value="children"/>');
            pieces.push('        <list>');

            for (let i = 0; i < pageCount; i++) {
                const nodeRef = 1000 + i * 3;
                const ideviceRef = nodeRef + 1;
                const fieldRef = nodeRef + 2;
                pieces.push(`          <instance class="exe.engine.node.Node" reference="${nodeRef}">`);
                pieces.push('            <dictionary>');
                pieces.push('              <string role="key" value="_title"/>');
                pieces.push(`              <unicode value="Page ${i}"/>`);
                pieces.push('              <string role="key" value="parent"/>');
                pieces.push('              <reference key="2"/>');
                pieces.push('              <string role="key" value="idevices"/>');
                pieces.push('              <list>');
                // Inline iDevice declared on the first page that owns this reference.
                pieces.push(
                    `                <instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="${ideviceRef}">`,
                );
                pieces.push('                  <dictionary>');
                pieces.push('                    <string role="key" value="fields"/>');
                pieces.push('                    <list>');
                pieces.push(
                    `                      <instance class="exe.engine.field.TextAreaField" reference="${fieldRef}">`,
                );
                pieces.push('                        <dictionary>');
                pieces.push('                          <string role="key" value="content_w_resourcePaths"/>');
                pieces.push(`                          <unicode value="&lt;p&gt;Content ${i}&lt;/p&gt;"/>`);
                pieces.push('                        </dictionary>');
                pieces.push('                      </instance>');
                pieces.push('                    </list>');
                pieces.push('                  </dictionary>');
                pieces.push('                </instance>');
                // Back-reference to the iDevice declared on the very first generated page,
                // forcing a reference resolution on every page.
                pieces.push('                <reference key="1001"/>');
                pieces.push('              </list>');
                pieces.push('              <string role="key" value="children"/>');
                pieces.push('              <list/>');
                pieces.push('            </dictionary>');
                pieces.push('          </instance>');
            }

            pieces.push('        </list>');
            pieces.push('        <string role="key" value="idevices"/>');
            pieces.push('        <list/>');
            pieces.push('      </dictionary>');
            pieces.push('    </instance>');
            pieces.push('  </dictionary>');
            pieces.push('</instance>');

            const legacyXml = pieces.join('\n');

            const start = Date.now();
            const result = parser.parse(legacyXml);
            const elapsed = Date.now() - start;

            // Correctness: every page resolves, and the back-reference resolves to the
            // first iDevice's content ("Content 0") on every page.
            expect(result.pages.length).toBeGreaterThanOrEqual(pageCount);
            const allHtml = result.pages.flatMap(p => p.blocks.flatMap(b => b.idevices.map(d => d.htmlView)));
            expect(allHtml.filter(html => html.includes('Content 0')).length).toBeGreaterThanOrEqual(pageCount);

            // Generous time bound. The previous full-scan implementation took ~21.8s for
            // ~10k lookups on a 1.2MB document; with the O(1) map this stays well under 8s.
            expect(elapsed).toBeLessThan(8000);
        });
    });

    describe('legacy UDL iDevice with reference-based fields (#2159)', () => {
        // Reproduces the interleaved serialization from issue #2159:
        //
        //   TextAreaField 33  (the CORRECT content for the UDL iDevice)
        //   └── _idevice → JsIdevice 34   (udl-content; fields → <reference key="33">)
        //       └── parentNode → Node 58
        //           └── parent → Node 37
        //               └── idevices → JsIdevice 35
        //                   └── fields → TextAreaField 36  (a DIFFERENT iDevice's content)
        //
        // Because the pickle serializer inlines JsIdevice 34's whole parentNode subtree,
        // TextAreaField 36 is physically nested inside JsIdevice 34's <instance>, while
        // JsIdevice 34's own fields hold only a <reference key="33">. A handler that
        // ignores <reference> in the fields list and then recursively searches every
        // descendant <instance> for a TextAreaField would pick field 36 and overwrite the
        // correct content the parser had already resolved from the field reference.
        const legacyXml = `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="Project"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="2">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Root"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <reference key="34"/>
        </list>
        <string role="key" value="children"/>
        <list/>
        <string role="key" value="_legacyGraph"/>
        <instance class="exe.engine.field.TextAreaField" reference="33">
          <dictionary>
            <string role="key" value="_idevice"/>
            <instance class="exe.engine.jsidevice.JsIdevice" reference="34">
              <dictionary>
                <string role="key" value="_iDeviceDir"/>
                <string value="udl-content"/>
                <string role="key" value="class_"/>
                <unicode value="UDLcontent"/>
                <string role="key" value="_title"/>
                <unicode value="O voso diario"/>
                <string role="key" value="fields"/>
                <list>
                  <reference key="33"/>
                </list>
                <string role="key" value="parentNode"/>
                <instance class="exe.engine.node.Node" reference="58">
                  <dictionary>
                    <string role="key" value="_title"/>
                    <unicode value="Diario de aprendizaxe"/>
                    <string role="key" value="idevices"/>
                    <list>
                      <reference key="34"/>
                    </list>
                    <string role="key" value="parent"/>
                    <instance class="exe.engine.node.Node" reference="37">
                      <dictionary>
                        <string role="key" value="_title"/>
                        <unicode value="Parent page"/>
                        <string role="key" value="parent"/>
                        <reference key="2"/>
                        <string role="key" value="idevices"/>
                        <list>
                          <instance class="exe.engine.jsidevice.JsIdevice" reference="35">
                            <dictionary>
                              <string role="key" value="_iDeviceDir"/>
                              <string value="udl-content"/>
                              <string role="key" value="_title"/>
                              <unicode value="Wrong idevice"/>
                              <string role="key" value="fields"/>
                              <list>
                                <instance class="exe.engine.field.TextAreaField" reference="36">
                                  <dictionary>
                                    <string role="key" value="_idevice"/>
                                    <reference key="35"/>
                                    <string role="key" value="content_w_resourcePaths"/>
                                    <unicode value="&lt;div class=&quot;exe-udlContent exe-udlContent-engagement&quot;&gt;&lt;img src=&quot;resources/66-removebg-preview.png&quot; alt=&quot;&quot;/&gt;&lt;p&gt;Agora que xa sabedes cal é o reto, é o momento de explorar o que sabedes.&lt;/p&gt;&lt;/div&gt;"/>
                                  </dictionary>
                                </instance>
                              </list>
                            </dictionary>
                          </instance>
                        </list>
                      </dictionary>
                    </instance>
                  </dictionary>
                </instance>
              </dictionary>
            </instance>
            <string role="key" value="content_w_resourcePaths"/>
            <unicode value="&lt;div class=&quot;exe-udlContent exe-udlContent-expression&quot;&gt;&lt;img src=&quot;resources/ddAprendizaxe360_px.png&quot; alt=&quot;&quot;/&gt;&lt;p&gt;Ides cubrir os apartados da Fase 2 do voso diario de aprendizaxe.&lt;/p&gt;&lt;/div&gt;"/>
          </dictionary>
        </instance>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

        it('uses the field <reference> content, not a nested foreign TextAreaField', () => {
            const result = parser.parse(legacyXml);

            const udlIdevices = result.pages
                .flatMap(p => p.blocks.flatMap(b => b.idevices))
                .filter(d => d.id === 'idevice-34');

            expect(udlIdevices.length).toBeGreaterThan(0);
            for (const idevice of udlIdevices) {
                // Field 33 (the authoritative content resolved via <reference key="33">).
                expect(idevice.htmlView).toContain('ddAprendizaxe360_px.png');
                expect(idevice.htmlView).toContain('Ides cubrir os apartados da Fase 2');
                // Field 36 belongs to a DIFFERENT iDevice and must never leak in here.
                expect(idevice.htmlView).not.toContain('66-removebg-preview.png');
                expect(idevice.htmlView).not.toContain('Agora que xa sabedes cal é o reto');
                expect(idevice.type).toBe('udl-content');
            }
        });
    });

    // Issue #2252 — the default interface texts of a legacy True/False iDevice
    // must follow the package language declared in <_lang>, not stay in English.
    describe('True/False iDevice language (issue #2252)', () => {
        const buildLegacyXml = (lang: string) => `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="7">
  <dictionary>
    <string role="key" value="_title"/>
    <unicode value="verdaderofalso"/>
    <string role="key" value="_lang"/>
    <unicode value="${lang}"/>
    <string role="key" value="_root"/>
    <instance class="exe.engine.node.Node" reference="3">
      <dictionary>
        <string role="key" value="_title"/>
        <unicode value="Inicio"/>
        <string role="key" value="parent"/>
        <none/>
        <string role="key" value="idevices"/>
        <list>
          <instance class="exe.engine.truefalseidevice.TrueFalseIdevice" reference="1">
            <dictionary>
              <string role="key" value="_title"/>
              <unicode value="True-False Question"/>
              <string role="key" value="questions"/>
              <list>
                <instance class="exe.engine.truefalseidevice.TrueFalseQuestion">
                  <dictionary>
                    <string role="key" value="questionTextArea"/>
                    <instance class="exe.engine.field.TextAreaField" reference="4">
                      <dictionary>
                        <string role="key" value="content_w_resourcePaths"/>
                        <unicode content="true" value="&lt;p&gt;El protón es una partícula elemental.&lt;/p&gt;"/>
                      </dictionary>
                    </instance>
                    <string role="key" value="isCorrect"/>
                    <bool value="0"/>
                  </dictionary>
                </instance>
              </list>
            </dictionary>
          </instance>
        </list>
      </dictionary>
    </instance>
  </dictionary>
</instance>`;

        const getTrueFalseMsgs = (lang: string): Record<string, string> => {
            const result = parser.parse(buildLegacyXml(lang));
            const idevice = result.pages
                .flatMap(p => p.blocks.flatMap(b => b.idevices))
                .find(d => d.type === 'trueorfalse');

            expect(idevice).toBeDefined();
            return idevice?.properties?.msgs as Record<string, string>;
        };

        it('should use the package language for the default messages', () => {
            const msgs = getTrueFalseMsgs('es');

            expect(msgs.msgTrue).toBe('Verdadero');
            expect(msgs.msgFalse).toBe('Falso');
            expect(msgs.msgSuggestion).toBe('Sugerencia');
        });

        it('should keep English messages for an English package', () => {
            const msgs = getTrueFalseMsgs('en');

            expect(msgs.msgTrue).toBe('True');
            expect(msgs.msgFalse).toBe('False');
            expect(msgs.msgSuggestion).toBe('Suggestion');
        });
    });
});

describe('LegacyXmlParser edge cases', () => {
    let logs: string[];
    let parser: LegacyXmlParser;

    beforeEach(() => {
        logs = [];
        parser = new LegacyXmlParser({
            log: (...args: unknown[]) => logs.push(args.map(String).join(' ')),
            warn: () => {},
            error: () => {},
        });
    });

    /** Encode HTML the way eXe 2.x stores it inside a `value="..."` attribute. */
    const enc = (html: string): string =>
        html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const pkg = (rootNode: string, extraPkg = ''): string =>
        `<?xml version="1.0" encoding="utf-8"?>
<instance class="exe.engine.package.Package" reference="1">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Project"/>
${extraPkg}
<string role="key" value="_root"/>
${rootNode}
</dictionary>
</instance>`;

    const nodeXml = (
        ref: string,
        title: string,
        opts: { parent?: string; idevices?: string; children?: string } = {},
    ): string =>
        `<instance class="exe.engine.node.Node" reference="${ref}">
<dictionary>
<string role="key" value="_title"/>
<unicode value="${title}"/>
<string role="key" value="parent"/>
${opts.parent ? `<reference key="${opts.parent}"/>` : '<none/>'}
${opts.children !== undefined ? `<string role="key" value="children"/>\n<list>${opts.children}</list>` : ''}
<string role="key" value="idevices"/>
<list>${opts.idevices ?? ''}</list>
</dictionary>
</instance>`;

    const textArea = (ref: string, html: string, key = 'content_w_resourcePaths'): string =>
        `<instance class="exe.engine.field.TextAreaField" reference="${ref}">
<dictionary>
<string role="key" value="${key}"/>
<unicode value="${enc(html)}"/>
</dictionary>
</instance>`;

    const freeText = (ref: string, html: string, title = 'Free Text'): string =>
        `<instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="${ref}">
<dictionary>
<string role="key" value="_title"/>
<unicode value="${title}"/>
<string role="key" value="content"/>
${textArea(`${ref}0`, html)}
</dictionary>
</instance>`;

    const singlePage = (idevices: string, extraPkg = ''): string => pkg(nodeXml('2', 'Home', { idevices }), extraPkg);

    const firstIdevice = (xml: string) => {
        const result = parser.parse(xml);
        return result.pages[0].blocks[0].idevices[0];
    };

    describe('parse errors', () => {
        it('rejects a document that contains a parsererror element', () => {
            expect(() => parser.parse('<root><parsererror>broken content</parsererror></root>')).toThrow(
                'XML parsing error: broken content',
            );
        });

        it('wraps fatal xmldom errors in an XML parsing error', () => {
            expect(() => parser.parse('<instance><dictionary></instance>')).toThrow(/^XML parsing error:/);
        });
    });

    describe('content that a project repeats', () => {
        const long = `<p>${'x'.repeat(100_000)}</p>`;

        const tooMany = expect.objectContaining({
            name: 'ZipLimitError',
            details: expect.objectContaining({ kind: 'node-count' }),
        });
        const limited = (maxNodes: number) =>
            new LegacyXmlParser({ log: () => {}, warn: () => {}, error: () => {} }, maxNodes);

        it('refuses activities that take much more than the document', () => {
            const repeated = (count: number) =>
                singlePage(freeText('30', long) + '<reference key="30"/>'.repeat(count));

            // Twice, because each project is counted on its own
            for (const _ of [1, 2]) expect(parser.parse(repeated(19)).pages[0].blocks).toHaveLength(20);
            expect(() => parser.parse(repeated(20))).toThrow(tooMany);
        });

        it('refuses activities that repeat the same field', () => {
            const activity = '<string role="key" value="fields"/><list><reference key="50"/></list>';
            const activities = `<instance class="exe.engine.freetextidevice.FreeTextIdevice"><dictionary>${activity}</dictionary></instance>`;
            const xml = singlePage(activities.repeat(50), `<string role="key" value="f"/>${textArea('50', long)}`);

            expect(() => parser.parse(xml)).toThrow(tooMany);
        });

        const activity = (inner: string) =>
            `<instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="9"><dictionary>${inner}</dictionary></instance>`;
        const tags = (count: number) => `<string role="key" value="other"/><list>${'<a/>'.repeat(count)}</list>`;
        const field = `<instance class="exe.engine.field.TextAreaField" reference="8"><dictionary>${tags(1000)}</dictionary></instance>`;
        const inside = (count: number): string =>
            count ? activity(tags(100) + nodeXml(`n${count}`, 'Page', { idevices: inside(count - 1) })) : '';
        const insideText = (count: number): string =>
            count
                ? activity(
                      `<string role="key" value="content"/><unicode>${tags(100)}${nodeXml(`n${count}`, 'Page', { idevices: insideText(count - 1) })}</unicode>`,
                  )
                : '';

        it.each([
            [
                'the same activity',
                2000,
                [9, 10],
                (count: number) => singlePage(activity(tags(1000)) + '<reference key="9"/>'.repeat(count - 1)),
            ],
            [
                'the same field',
                2000,
                [5, 15],
                (count: number) =>
                    singlePage(
                        activity('<string role="key" value="fields"/><list><reference key="8"/></list>').repeat(count),
                        `<string role="key" value="f"/>${field}`,
                    ),
            ],
            [
                'the same comments',
                2000,
                [5, 15],
                (count: number) =>
                    singlePage(activity('<!-- -->'.repeat(1000)) + '<reference key="9"/>'.repeat(count - 1)),
            ],
            [
                'the same attributes',
                2000,
                [5, 15],
                (count: number) =>
                    singlePage(
                        activity(`<a ${Array.from({ length: 1000 }, (_, i) => `a${i}=""`).join(' ')}/>`) +
                            '<reference key="9"/>'.repeat(count - 1),
                    ),
            ],
            [
                'the same long text',
                2000,
                [5, 15],
                (count: number) =>
                    singlePage(activity(`<!--${'x'.repeat(100_000)}-->`) + '<reference key="9"/>'.repeat(count - 1)),
            ],
            [
                'the field around them',
                2000,
                [5, 15],
                (count: number) =>
                    singlePage(
                        '<reference key="9"/>'.repeat(count),
                        `<string role="key" value="f"/><instance class="exe.engine.field.TextAreaField"><dictionary>${activity('')}${tags(1000)}</dictionary></instance>`,
                    ),
            ],
            ['pages inside a text', 12_000, [5, 70], (count: number) => singlePage(insideText(count))],
        ])('refuses a project that reads too many times %s', (_name, maxNodes, [few, many], project) => {
            parser = limited(maxNodes);

            for (const _ of [1, 2]) expect(() => parser.parse(project(few))).not.toThrow();
            expect(() => parser.parse(project(many))).toThrow(tooMany);
        });

        it('does not count again the pages that are inside an activity', () => {
            const { pages } = limited(12_000).parse(singlePage(inside(70)));

            expect(pages).toHaveLength(71);
        });

        it('counts a page or an activity as 25 tags', () => {
            const xml = singlePage(activity('') + '<reference key="9"/>'.repeat(9));

            expect(limited(275).parse(xml).pages[0].blocks).toHaveLength(10);
            expect(() => limited(274).parse(xml)).toThrow(tooMany);
        });

        it.each([
            ['a page inside another one', 'a'],
            ['a page next to the main one', null],
        ])('knows the link path of %s if it has up to 2,000 characters', (_name, parent) => {
            const knows = (length: number) => {
                const pages = [
                    { id: 'a', title: 'a', parent_id: null, position: 0, blocks: [] },
                    { id: 'b', title: 'b'.repeat(length - 2), parent_id: parent, position: 1, blocks: [] },
                ];
                return (parser as any).buildFullPathMap(pages).has(`a:${pages[1].title}`);
            };

            expect(knows(2000)).toBe(true);
            expect(knows(2001)).toBe(false);
        });

        it('leaves out of the link paths a page that is too deep for them', () => {
            const pages = Array.from({ length: 5 }, (_, i) => ({
                id: `p${i}`,
                title: `${i}`.repeat(600),
                parent_id: i ? `p${i - 1}` : null,
                position: 0,
                blocks: [],
            }));
            const paths = (parser as any).buildFullPathMap(pages) as Map<string, string>;

            expect([...paths.values()]).toEqual(['p0', 'p1', 'p2']);
            expect(paths.get(`${'0'.repeat(600)}:${'1'.repeat(600)}`)).toBe('p1');
        });
    });

    describe('page hierarchy', () => {
        it('keeps nested descendants under their promoted parent when flattening the root', () => {
            const grandGrandChild = nodeXml('5', 'Level 3', { parent: '4' });
            const grandChild = nodeXml('4', 'Level 2', { parent: '3', children: grandGrandChild });
            const child = nodeXml('3', 'Level 1', { parent: '2', children: grandChild });
            const result = parser.parse(pkg(nodeXml('2', 'Home', { children: child })));

            expect(result.pages.map(p => [p.id, p.title, p.parent_id, p.position])).toEqual([
                ['page-2', 'Home', null, 0],
                ['page-3', 'Level 1', null, 1],
                ['page-4', 'Level 2', 'page-3', 2],
                ['page-5', 'Level 3', 'page-4', 3],
            ]);
        });

        it('filters whitespace-only phantom nodes inside parentNode fields but keeps ones with children', () => {
            // A FreeTextIdevice pickles its parentNode inline. Lists that hold only whitespace text
            // are still empty; a node whose children list has an element is real content.
            const phantom = `<instance class="exe.engine.node.Node" reference="8">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Phantom"/>
<string role="key" value="parent"/>
<none/>
<string role="key" value="idevices"/>
<list>
</list>
<string role="key" value="children"/>
<list>
</list>
</dictionary>
</instance>`;
            const realInline = `<instance class="exe.engine.node.Node" reference="9">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Inline section"/>
<string role="key" value="parent"/>
<reference key="2"/>
<string role="key" value="idevices"/>
<list>
</list>
<string role="key" value="children"/>
<list>${nodeXml('12', 'Inline child', { parent: '9' })}</list>
</dictionary>
</instance>`;
            const holder = (ref: string, node: string) =>
                `<instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="${ref}">
<dictionary>
<string role="key" value="parentNode"/>
${node}
</dictionary>
</instance>`;
            const result = parser.parse(
                pkg(nodeXml('2', 'Home', { idevices: holder('20', phantom) + holder('21', realInline) })),
            );

            const titles = result.pages.map(p => p.title);
            expect(titles).not.toContain('Phantom');
            expect(titles).toEqual(['Home', 'Inline section', 'Inline child']);
            expect(logs.some(l => l.includes('Skipping empty phantom node inside parentNode field, reference=8'))).toBe(
                true,
            );
        });

        it('keeps several parentless nodes as top-level pages in document order without flattening', () => {
            const second = nodeXml('5', 'Orphan', { children: nodeXml('6', 'Orphan child', { parent: '5' }) });
            const result = parser.parse(
                pkg(
                    nodeXml('2', 'Home', { children: nodeXml('3', 'Home child', { parent: '2' }) }),
                    `<string role="key" value="_orphan"/>\n${second}`,
                ),
            );

            expect(result.pages.map(p => [p.id, p.parent_id, p.position])).toEqual([
                ['page-5', null, 0],
                ['page-6', 'page-5', 1],
                ['page-2', null, 2],
                ['page-3', 'page-2', 3],
            ]);
            expect(logs.some(l => l.includes('Applied root node flattening'))).toBe(false);
        });

        it('reorders pages to follow a children list that references a node defined earlier', () => {
            // Node 4 is serialized inline before the root (as eXe 2.x pickles do when a node is
            // first reached through another field) and only referenced from the children list.
            const early = nodeXml('4', 'Second child', { parent: '2' });
            const root = nodeXml('2', 'Home', {
                children: `${nodeXml('3', 'First child', { parent: '2' })}<reference key="4"/>`,
            });
            const result = parser.parse(pkg(root, `<string role="key" value="_extra"/>\n${early}`));

            expect(result.pages.map(p => [p.title, p.position])).toEqual([
                ['Home', 0],
                ['First child', 1],
                ['Second child', 2],
            ]);
            expect(logs.some(l => l.includes('Detected 1 nodes needing reordering'))).toBe(true);
            expect(logs.some(l => l.includes('Reordered 1 nodes'))).toBe(true);
        });
    });

    describe('internal links', () => {
        const linkPage = (title: string, href: string): string =>
            pkg(
                nodeXml('2', 'Home', {
                    children:
                        nodeXml('3', title, { parent: '2' }) +
                        nodeXml('4', 'Links', {
                            parent: '2',
                            idevices: freeText('40', `<p><a href="${href}">link</a></p>`),
                        }),
                }),
            );

        const linksHtml = (xml: string): string =>
            parser.parse(xml).pages.find(p => p.title === 'Links')!.blocks[0].idevices[0].htmlView;

        it('resolves a link to a page whose stored title is percent-encoded', () => {
            expect(linksHtml(linkPage('My%20Page', 'exe-node:Home:My Page'))).toContain('href="exe-node:page-3"');
        });

        it('resolves a link through a main page that has a colon in its title', () => {
            const xml = linkPage('Target', 'exe-node:Unit 1: Home:Target').replace('"Home"', '"Unit 1: Home"');

            expect(linksHtml(xml)).toContain('href="exe-node:page-3"');
        });

        it('resolves a link whose path cannot be URI-decoded and drops the #auto_top anchor', () => {
            const html = linksHtml(linkPage('100%', 'exe-node:Home:100%#auto_top'));
            expect(html).toContain('href="exe-node:page-3"');
            expect(html).not.toContain('auto_top');
        });

        it('keeps a non-auto_top anchor when converting a link', () => {
            expect(linksHtml(linkPage('Target', 'exe-node:Home:Target#section'))).toContain(
                'href="exe-node:page-3#section"',
            );
        });

        it('leaves a link to an unknown page untouched and logs it', () => {
            expect(linksHtml(linkPage('Target', 'exe-node:Home:Missing'))).toContain('href="exe-node:Home:Missing"');
            expect(logs.some(l => l.includes('Link not found in path map: Home:Missing'))).toBe(true);
        });

        it('converts links in feedback HTML and in PBL task properties', () => {
            const pblHtml =
                '<div class="pbl-task-description"><p>Task</p></div>' +
                '<div class="iDevice_buttons"><input type="button" class="feedbackbutton" value="Show"/></div>' +
                '<div class="feedback"><a href="exe-node:Home:Target">see</a></div>';
            const idevice = `<instance class="exe.engine.jsidevice.JsIdevice" reference="40">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Task"/>
<string role="key" value="_iDeviceDir"/>
<unicode value="pbl-tools"/>
<string role="key" value="fields"/>
<list>
${textArea('41', pblHtml)}
<instance class="exe.engine.field.FeedbackField" reference="42">
<dictionary>
<string role="key" value="feedback"/>
<unicode value="${enc('<p><a href="exe-node:Home:Target">fb</a></p>')}"/>
</dictionary>
</instance>
</list>
</dictionary>
</instance>`;
            const result = parser.parse(
                pkg(
                    nodeXml('2', 'Home', {
                        children:
                            nodeXml('3', 'Target', { parent: '2' }) +
                            nodeXml('4', 'Links', { parent: '2', idevices: idevice }),
                    }),
                ),
            );
            const dev = result.pages.find(p => p.title === 'Links')!.blocks[0].idevices[0];

            expect(dev.feedbackHtml).toContain('href="exe-node:page-3"');
            expect(dev.properties?.textFeedbackTextarea).toContain('href="exe-node:page-3"');
        });

        it('converts links nested in arrays and objects of iDevice properties', () => {
            const map = new Map([['Target', 'page-9']]);
            const props: Record<string, unknown> = {
                list: ['<a href="exe-node:Target">a</a>', 'plain', 3, { inner: '<a href="exe-node:Target">b</a>' }],
                nested: { deep: ['<a href="exe-node:Target">c</a>'] },
            };
            (
                parser as unknown as { convertLinksInObject(o: unknown, m: Map<string, string>): void }
            ).convertLinksInObject(props, map);

            expect(props).toEqual({
                list: ['<a href="exe-node:page-9">a</a>', 'plain', 3, { inner: '<a href="exe-node:page-9">b</a>' }],
                nested: { deep: ['<a href="exe-node:page-9">c</a>'] },
            });
        });
    });

    describe('iDevice detection', () => {
        it('skips list instances whose class is not an iDevice', () => {
            const xml = singlePage(
                `<instance class="exe.engine.resource.Resource" reference="30"><dictionary/></instance>${freeText('31', '<p>kept</p>')}`,
            );
            const blocks = parser.parse(xml).pages[0].blocks;

            expect(blocks).toHaveLength(1);
            expect(blocks[0].idevices[0].htmlView).toContain('kept');
            expect(logs.some(l => l.includes('SKIPPING instance') && l.includes('exe.engine.resource.Resource'))).toBe(
                true,
            );
        });

        it('defaults an unknown JsIdevice directory to text', () => {
            const dev = firstIdevice(
                singlePage(`<instance class="exe.engine.jsidevice.JsIdevice" reference="30">
<dictionary>
<string role="key" value="_iDeviceDir"/>
<unicode value="C:\\exe\\idevices\\mystery-activity"/>
<string role="key" value="fields"/>
<list>${textArea('31', '<p>mystery</p>')}</list>
</dictionary>
</instance>`),
            );

            expect(dev.type).toBe('text');
            expect(dev.htmlView).toContain('mystery');
            expect(logs.some(l => l.includes("Unknown JsIdevice type 'mystery-activity'"))).toBe(true);
        });

        it('treats a JsIdevice without an _iDeviceDir as text', () => {
            const dev = firstIdevice(
                singlePage(`<instance class="exe.engine.jsidevice.JsIdevice" reference="30">
<dictionary>
<string role="key" value="fields"/>
<list>${textArea('31', '<p>no dir</p>')}</list>
</dictionary>
</instance>`),
            );

            expect(dev.type).toBe('text');
            expect(dev.htmlView).toContain('no dir');
        });

        it('maps generic (non exe.engine) Idevice classes to text with or without __name__', () => {
            const generic = (ref: string, name: string) => `<instance class="mymodule.Idevice" reference="${ref}">
<dictionary>
${name ? `<string role="key" value="__name__"/>\n<unicode value="${name}"/>` : ''}
<string role="key" value="content"/>
${textArea(`${ref}0`, `<p>generic ${ref}</p>`)}
</dictionary>
</instance>`;
            const blocks = parser.parse(singlePage(generic('30', 'CustomThing') + generic('31', ''))).pages[0].blocks;

            expect(blocks.map(b => b.idevices[0].type)).toEqual(['text', 'text']);
            expect(blocks[0].idevices[0].htmlView).toContain('generic 30');
            expect(blocks[1].idevices[0].htmlView).toContain('generic 31');
            expect(logs.some(l => l.includes('Generic Idevice detected with type: CustomThing -> text'))).toBe(true);
            expect(logs.some(l => l.includes("Generic Idevice without __name__, defaulting to 'text'"))).toBe(true);
        });

        it('replaces the "Translation" title of a solved exercise with the localized case-study title', () => {
            const dev = firstIdevice(
                singlePage(
                    `<instance class="exe.engine.ejercicioresueltofpdidevice.EjercicioresueltofpdIdevice" reference="30">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Translation"/>
</dictionary>
</instance>`,
                    '<string role="key" value="_lang"/>\n<unicode value="en"/>',
                ),
            );

            expect(dev.title).toBe('Case Study');
        });

        it('stores handler block properties on the block (collapsed Nota iDevice)', () => {
            const result = parser.parse(
                singlePage(`<instance class="exe.engine.notaidevice.NotaIdevice" reference="30">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Note"/>
<string role="key" value="commentTextArea"/>
${textArea('31', '<p>teacher note</p>')}
</dictionary>
</instance>`),
            );
            const block = result.pages[0].blocks[0];

            expect(block.blockProperties).toEqual({ visibility: 'false' });
            expect(block.idevices[0].blockProperties).toEqual({ visibility: 'false' });
        });

        it.each([
            ['<div class="exe-sortableList"><p>a</p></div>', 'scrambled-list'],
            ['<div class="exe-interactive-video"><p>v</p></div>', 'interactive-video'],
            ['<div class="auto-geogebra"><p>g</p></div>', 'geogebra-activity'],
        ])('detects the modern type from content %s', (html, expectedType) => {
            const dev = firstIdevice(singlePage(freeText('30', html, 'Custom')));
            expect(dev.type).toBe(expectedType);
        });

        it('rewrites .elp download links to .elpx in download-package content', () => {
            const html =
                '<div class="exe-download-package-instructions"><p>Get <a href="pkg.elp">pkg.elp</a> or ' +
                "<a href='b.elp'>b</a> pkg.elp now</p></div>";
            const dev = firstIdevice(singlePage(freeText('30', html, 'Download')));

            expect(dev.type).toBe('download-source-file');
            expect(dev.htmlView).toContain('href="pkg.elpx"');
            expect(dev.htmlView).toContain('>pkg.elpx<');
            expect(dev.htmlView).toContain("href='b.elpx'");
            expect(dev.htmlView).toContain('pkg.elpx now');
            expect(dev.htmlView).not.toMatch(/\.elp[^x]/);
        });
    });

    describe('PBL task metadata', () => {
        it('extracts duration, participants and feedback and rebuilds the task HTML', () => {
            const html =
                '<dl><div class="inline"><dt class="pbl-task-duration">Duration</dt><dd class="pbl-task-duration">2 &amp; h</dd></div>' +
                '<div class="inline"><dt class="pbl-task-participants">Who</dt><dd class="pbl-task-participants">Groups</dd></div></dl>' +
                '<div class="pbl-task-description"><p>Do it</p></div>' +
                '<div class="iDevice_buttons"><input type="button" class="feedbackbutton" value="Show answer"/></div>' +
                '<div class="feedback"><p>Answer</p></div>';
            const dev = firstIdevice(singlePage(freeText('30', html, 'Task')));

            expect(dev.properties).toMatchObject({
                textInfoDurationTextInput: 'Duration',
                textInfoDurationInput: '2 & h',
                textInfoParticipantsTextInput: 'Who',
                textInfoParticipantsInput: 'Groups',
                textFeedbackInput: 'Show answer',
                textFeedbackTextarea: '<p>Answer</p>',
            });
            expect(dev.properties).not.toHaveProperty('rebuiltHtmlView');
            expect(dev.htmlView.startsWith('<div class="exe-text-activity"><dl>')).toBe(true);
            expect(dev.htmlView).toContain('<dd>2 &amp; h</dd>');
            expect(dev.htmlView).toContain('<p>Do it</p>');
            expect(dev.htmlView).toContain('value="Show answer" data-text-a="Show answer"');
            expect(dev.htmlView).toContain(
                '<div class="feedback js-feedback js-hidden" style="display: none;"><p>Answer</p></div>',
            );
        });

        it('leaves the task HTML as it is when it is over the node limit', () => {
            parser = new LegacyXmlParser({ log: () => {}, warn: () => {}, error: () => {} }, 100);
            const html = `<div class="pbl-task-description">${'<br/>'.repeat(100)}</div>`;
            const dev = firstIdevice(singlePage(freeText('30', html, 'Task')));

            expect(dev.htmlView).toContain('<div class="pbl-task-description"><br');
            expect(dev.properties).not.toHaveProperty('textFeedbackInput');
        });

        it('limits the parser of the task HTML', () => {
            const nested = '<a xmlns:n="u">'.repeat(300) + '</a>'.repeat(300);
            const html = `<div class="pbl-task-description">${nested}</div>`;
            const dev = firstIdevice(singlePage(freeText('30', html, 'Task')));

            expect(dev.properties).not.toHaveProperty('textFeedbackInput');
        });

        it('rebuilds only the description when there is no duration, participants or feedback', () => {
            const dev = firstIdevice(
                singlePage(freeText('30', '<div class="pbl-task-description"><p>Only</p></div>', 'Task')),
            );

            expect(dev.htmlView).toBe('<div class="exe-text-activity"><p>Only</p></div>');
            expect(dev.properties).toMatchObject({ textFeedbackInput: '', textInfoDurationInput: '' });
        });
    });

    describe('content and feedback extraction fallbacks', () => {
        const custom = (ref: string, body: string): string =>
            `<instance class="exe.engine.customidevice.CustomIdevice" reference="${ref}">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Custom"/>
${body}
</dictionary>
</instance>`;

        it('resolves a content key that is a reference to a TextAreaField defined elsewhere', () => {
            const dev = firstIdevice(
                singlePage(
                    custom('30', '<string role="key" value="content"/>\n<reference key="50"/>'),
                    `<string role="key" value="_shared"/>\n${textArea('50', '<p>shared field</p>')}`,
                ),
            );

            expect(dev.htmlView).toBe('<p>shared field</p>');
            expect(logs.some(l => l.includes('Resolved content reference key=50'))).toBe(true);
        });

        it('resolves a fields-list reference to a TextAreaField serialized elsewhere', () => {
            const dev = firstIdevice(
                singlePage(
                    `<instance class="exe.engine.jsidevice.JsIdevice" reference="30">
<dictionary>
<string role="key" value="_iDeviceDir"/>
<unicode value="mystery-activity"/>
<string role="key" value="fields"/>
<list><reference key="50"/></list>
</dictionary>
</instance>`,
                    `<string role="key" value="_shared"/>\n${textArea('50', '<p>referenced field</p>')}`,
                ),
            );

            expect(dev.htmlView).toBe('<p>referenced field</p>');
        });

        it('ignores a content reference that points to a non-text instance', () => {
            const dev = firstIdevice(
                singlePage(
                    custom('30', '<string role="key" value="content"/>\n<reference key="50"/>'),
                    '<string role="key" value="_shared"/>\n<instance class="exe.engine.resource.Resource" reference="50"><dictionary/></instance>',
                ),
            );

            expect(dev.htmlView).toBe('');
        });

        it('falls back to _content when content_w_resourcePaths is empty in an inline TextField', () => {
            const dev = firstIdevice(
                singlePage(
                    custom(
                        '30',
                        `<string role="key" value="content"/>
<instance class="exe.engine.field.TextField" reference="31">
<dictionary>
<string role="key" value="content_w_resourcePaths"/>
<unicode value=""/>
<string role="key" value="_content"/>
<unicode value="${enc('<p>from _content</p>')}"/>
</dictionary>
</instance>`,
                    ),
                ),
            );

            expect(dev.htmlView).toBe('<p>from _content</p>');
        });

        it('produces an empty htmlView when every text field is empty', () => {
            const emptyField = `<instance class="exe.engine.field.TextField" reference="31">
<dictionary>
<string role="key" value="content_w_resourcePaths"/>
<unicode value=""/>
<string role="key" value="content"/>
<unicode value=""/>
</dictionary>
</instance>`;
            const dev = firstIdevice(singlePage(custom('30', `<string role="key" value="content"/>\n${emptyField}`)));

            expect(dev.htmlView).toBe('');
            expect(dev.feedbackHtml).toBe('');
        });

        it('decodes HTML entities, including decimal and hexadecimal character references', () => {
            const dev = firstIdevice(
                singlePage(
                    custom(
                        '30',
                        `<string role="key" value="content"/>\n${textArea('31', '<p>caf&#233; &#x41;&#x62; &apos;q&#39; &quot;d&quot;</p>')}`,
                    ),
                ),
            );

            expect(dev.htmlView).toBe('<p>café Ab \'q\' "d"</p>');
        });

        it('takes content from a direct TextAreaField instance when no known key matches', () => {
            const dev = firstIdevice(
                singlePage(custom('30', `<string role="key" value="myArea"/>\n${textArea('31', '<p>any field</p>')}`)),
            );

            expect(dev.htmlView).toBe('<p>any field</p>');
        });

        it('ignores empty TextAreaFields in the fields list', () => {
            const dev = firstIdevice(
                singlePage(`<instance class="exe.engine.jsidevice.JsIdevice" reference="30">
<dictionary>
<string role="key" value="_iDeviceDir"/>
<unicode value="text"/>
<string role="key" value="fields"/>
<list>
<instance class="exe.engine.field.TextAreaField" reference="31">
<dictionary>
<string role="key" value="content_w_resourcePaths"/>
<unicode value="   "/>
</dictionary>
</instance>
</list>
</dictionary>
</instance>`),
            );

            expect(dev.htmlView).toBe('');
        });

        it('uses the FeedbackField _buttonCaption, or the localized default when absent', () => {
            const jsWithFeedback = (ref: string, captionXml: string) =>
                `<instance class="exe.engine.jsidevice.JsIdevice" reference="${ref}">
<dictionary>
<string role="key" value="_iDeviceDir"/>
<unicode value="text"/>
<string role="key" value="fields"/>
<list>
${textArea(`${ref}1`, `<p>body ${ref}</p>`)}
<instance class="exe.engine.field.FeedbackField" reference="${ref}2">
<dictionary>
<string role="key" value="feedback"/>
<unicode value="${enc(`<p>fb ${ref}</p>`)}"/>
${captionXml}
</dictionary>
</instance>
</list>
</dictionary>
</instance>`;
            const blocks = parser.parse(
                singlePage(
                    jsWithFeedback('30', '<string role="key" value="_buttonCaption"/>\n<unicode value="Reveal"/>') +
                        jsWithFeedback('40', ''),
                    '<string role="key" value="_lang"/>\n<unicode value="en"/>',
                ),
            ).pages[0].blocks;

            expect(blocks[0].idevices[0].feedbackHtml).toBe('<p>fb 30</p>');
            expect(blocks[0].idevices[0].feedbackButton).toBe('Reveal');
            expect(blocks[1].idevices[0].feedbackHtml).toBe('<p>fb 40</p>');
            expect(blocks[1].idevices[0].feedbackButton).toBe('Show Feedback');
        });

        it('extracts reflection feedback from answerTextArea', () => {
            const dev = firstIdevice(
                singlePage(
                    `<instance class="exe.engine.reflectionidevice.ReflectionIdevice" reference="30">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Think"/>
<string role="key" value="activityTextArea"/>
${textArea('31', '<p>What do you think?</p>')}
<string role="key" value="answerTextArea"/>
<instance class="exe.engine.field.TextAreaField" reference="32">
<dictionary>
<string role="key" value="buttonCaption"/>
<unicode value="My answer"/>
<string role="key" value="content_w_resourcePaths"/>
<unicode value="${enc('<p>Model answer</p>')}"/>
</dictionary>
</instance>
</dictionary>
</instance>`,
                    '<string role="key" value="_lang"/>\n<unicode value="en"/>',
                ),
            );

            expect(dev.htmlView).toContain('What do you think?');
            expect(dev.feedbackHtml).toContain('Model answer');
            expect(dev.feedbackButton).toBe('My answer');
        });

        it('recovers FreeTextIdevice content from the TextAreaField that embeds it', () => {
            const host = `<instance class="exe.engine.field.TextAreaField" reference="60">
<dictionary>
<string role="key" value="content_w_resourcePaths"/>
<unicode value="${enc('<p>host content</p>')}"/>
<string role="key" value="idevice"/>
<instance class="exe.engine.freetextidevice.FreeTextIdevice" reference="61">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Free Text"/>
</dictionary>
</instance>
</dictionary>
</instance>`;
            const dev = firstIdevice(
                singlePage('<reference key="61"/>', `<string role="key" value="_shared"/>\n${host}`),
            );

            expect(dev.id).toBe('idevice-61');
            expect(dev.htmlView).toBe('<p>host content</p>');
            expect(logs.some(l => l.includes('FreeTextIdevice content from parent TextAreaField'))).toBe(true);
        });

        it('lets the handler override the mapped type (Cloze -> form)', () => {
            const dev = firstIdevice(
                singlePage(`<instance class="exe.engine.clozeidevice.ClozeIdevice" reference="30">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Cloze"/>
</dictionary>
</instance>`),
            );

            expect(dev.type).toBe('form');
            expect(logs.some(l => l.includes('Handler updated type: complete -> form'))).toBe(true);
        });
    });

    describe('legacy rubric normalization', () => {
        const rubric = (html: string) =>
            firstIdevice(
                singlePage(`<instance class="exe.engine.jsidevice.JsIdevice" reference="30">
<dictionary>
<string role="key" value="_title"/>
<unicode value="Rubric"/>
<string role="key" value="_iDeviceDir"/>
<unicode value="rubrics"/>
<string role="key" value="fields"/>
<list>${textArea('31', html)}</list>
</dictionary>
</instance>`),
            );
        const strings = '<ul class="exe-rubric-strings"><li class="activity">Task</li><li class="">skip</li></ul>';
        const payload = (htmlView: string) => {
            const match = htmlView.match(/<div class="exe-rubrics-DataGame js-hidden">([\s\S]*?)<\/div>/);
            return JSON.parse(unescape(match![1]));
        };

        it('accepts an export table identified by class and keeps authorship markup', () => {
            const dev = rubric(
                '<table class="exe-rubrics-export-table"><caption>R</caption>' +
                    '<thead><tr><th></th><th>High</th></tr></thead>' +
                    '<tbody><tr><th>Crit</th><td><input type="checkbox"/>Good<br/><!-- note --> <span>(4)</span></td></tr></tbody></table>' +
                    '<p class="exe-rubrics-authorship" lang="en">By <a href="https://example.org">me</a></p>' +
                    strings,
            );

            expect(dev.type).toBe('rubric');
            expect(dev.htmlView).toContain(
                '<p class="exe-rubrics-authorship" lang="en">By <a href="https://example.org">me</a></p>',
            );
            expect(dev.htmlView).toContain('<li class="activity">Task</li>');
            expect(dev.htmlView).not.toContain('skip');
            expect(payload(dev.htmlView)).toEqual({
                title: 'R',
                categories: ['Crit'],
                scores: ['High'],
                descriptions: [[{ text: 'Good<br />', weight: '4' }]],
                i18n: { activity: 'Task' },
            });
        });

        it('accepts a table identified by data-rubric-table-type and fills empty scores when there is no header', () => {
            const dev = rubric(
                '<table data-rubric-table-type="legacy"><tr><th>Crit A</th><td>A1</td><td>A2</td></tr>' +
                    '<tr><th>Crit B</th><td>B1</td></tr></table>' +
                    strings,
            );

            const data = payload(dev.htmlView);
            expect(data.title).toBe('Imported rubric');
            expect(data.categories).toEqual(['Crit A', 'Crit B']);
            expect(data.scores).toEqual(['', '']);
            expect(data.descriptions).toEqual([
                [
                    { text: 'A1', weight: '' },
                    { text: 'A2', weight: '' },
                ],
                [{ text: 'B1', weight: '' }],
            ]);
        });

        it('uses rows outside the header when the table has a thead but no tbody', () => {
            const dev = rubric(
                '<table class="exe-table"><thead><tr><th></th><th>L1</th></tr></thead>' +
                    '<tr><th>C1</th><td>D1</td></tr></table>' +
                    strings,
            );

            const data = payload(dev.htmlView);
            expect(data.scores).toEqual(['L1']);
            expect(data.categories).toEqual(['C1']);
        });

        it('keeps the legacy markup (with renamed classes) when there is no rubric table', () => {
            const dev = rubric(`<table><tr><td>x</td><td>y</td></tr></table>${strings}`);

            expect(dev.type).toBe('rubric');
            expect(dev.htmlView).toContain('exe-rubrics-strings');
            expect(dev.htmlView).not.toContain('exe-rubrics-DataGame');
        });

        it('keeps the legacy markup when it is over the node limit', () => {
            parser = new LegacyXmlParser({ log: () => {}, warn: () => {}, error: () => {} }, 100);
            const table = '<table class="exe-table"><tr><th>C1</th><td>D1</td></tr></table>';
            const dev = rubric(table + strings + '<br/>'.repeat(100));

            expect(dev.type).toBe('rubric');
            expect(dev.htmlView).toContain('exe-rubrics-strings');
            expect(dev.htmlView).not.toContain('exe-rubrics-DataGame');
        });

        it('keeps the legacy markup when the parser refuses it', () => {
            const table = '<table class="exe-table"><tr><th>C1</th><td>D1</td></tr></table>';
            const dev = rubric(table + strings + '<a xmlns:n="u">'.repeat(300) + '</a>'.repeat(300));

            expect(dev.type).toBe('rubric');
            expect(dev.htmlView).toContain('exe-rubrics-strings');
            expect(dev.htmlView).not.toContain('exe-rubrics-DataGame');
        });

        it('keeps the legacy markup when a cell has more than 100 fields', () => {
            const table = (count: number) =>
                `<table class="exe-table"><tr><th>C1</th><td>D1${'<input/>'.repeat(count)}</td></tr></table>${strings}`;

            expect(rubric(table(100)).htmlView).toContain('exe-rubrics-DataGame');
            expect(rubric(table(101)).htmlView).not.toContain('exe-rubrics-DataGame');
        });

        it('keeps the legacy markup once all that the project has parsed is over the node limit', () => {
            parser = new LegacyXmlParser({ log: () => {}, warn: () => {}, error: () => {} }, 1000);
            const html = `<table class="exe-table"><tr><th>C1</th><td>D1</td></tr></table>${strings}${'<br/>'.repeat(300)}`;
            const parsed = () =>
                Array.from({ length: 5 }, () => (parser as any).normalizeLegacyRubricHtml(html)).filter(result =>
                    result.includes('exe-rubrics-DataGame'),
                ).length;

            expect(parsed()).toBe(3);
            parser.parse(pkg(''));
            expect(parsed()).toBe(3);
        });

        it.each([
            [200, 10],
            [50, 20],
        ])('keeps the legacy markup when a table of %i cells has more than %i columns', (rows, columns) => {
            const table = (count: number) =>
                `<table class="exe-table"><thead><tr><th></th>${'<th>L</th>'.repeat(count)}</tr></thead>` +
                `<tbody>${'<tr><th>C</th><td>D</td></tr>'.repeat(rows)}</tbody></table>${strings}`;

            expect(rubric(table(columns)).htmlView).toContain('exe-rubrics-DataGame');
            expect(rubric(table(columns + 1)).htmlView).toContain('<table class="exe-table">');
            expect(rubric(table(columns + 1)).htmlView).not.toContain('exe-rubrics-DataGame');
        });

        it('keeps the legacy markup when the table has a row inside another one', () => {
            const row = '<tr><th>C1</th><td>D1<tr><th>C2</th><td>D2</td></tr></td></tr>';
            const dev = rubric(`<table class="exe-table"><tbody>${row}</tbody></table>${strings}`);

            expect(dev.htmlView).toContain(row);
            expect(dev.htmlView).not.toContain('exe-rubrics-DataGame');
        });

        it('reads each text of the list once', () => {
            const table = '<table class="exe-table"><tr><th>C1</th><td>D1</td></tr></table>';
            const texts =
                '<ul class="exe-rubric-strings"><li class="a">One<li class="b">Two</li></li><li class="c">Three</li></ul>';

            expect(payload(rubric(table + texts).htmlView).i18n).toEqual({ a: 'OneTwo', c: 'Three' });
        });

        it('keeps the legacy markup when the rubric table has no usable rows', () => {
            const dev = rubric(`<table class="exe-table"><tbody><tr><td>only</td></tr></tbody></table>${strings}`);

            expect(dev.htmlView).toContain('<table class="exe-table">');
            expect(dev.htmlView).not.toContain('exe-rubrics-DataGame');
        });
    });

    describe('fault tolerance', () => {
        afterEach(() => {
            mock.restore();
        });

        it('stores the raw JSON payload when escape() fails', () => {
            const escapeSpy = spyOn(globalThis, 'escape').mockImplementation(() => {
                throw new Error('escape unavailable');
            });
            const dev = firstIdevice(
                singlePage(`<instance class="exe.engine.jsidevice.JsIdevice" reference="30">
<dictionary>
<string role="key" value="_iDeviceDir"/>
<unicode value="rubrics"/>
<string role="key" value="fields"/>
<list>${textArea('31', '<table class="exe-table"><tr><th>C</th><td>D</td></tr></table><ul class="exe-rubric-strings"></ul>')}</list>
</dictionary>
</instance>`),
            );

            expect(escapeSpy).toHaveBeenCalled();
            expect(dev.htmlView).toContain('<div class="exe-rubrics-DataGame js-hidden">{"title":"Imported rubric"');
        });

        it('keeps the original PBL HTML and logs when metadata extraction throws', () => {
            const original = DOMParser.prototype.parseFromString;
            spyOn(DOMParser.prototype, 'parseFromString').mockImplementation(function (
                this: DOMParser,
                source: string,
                mimeType: string,
            ) {
                if (mimeType === 'text/html') throw new Error('html parser down');
                return original.call(this, source, mimeType as 'text/xml');
            } as typeof original);

            const html = '<div class="pbl-task-description"><p>Task</p></div>';
            const dev = firstIdevice(singlePage(freeText('30', html, 'Task')));

            expect(dev.htmlView).toBe(html);
            expect(dev.properties?.textInfoDurationInput).toBeUndefined();
            expect(logs.some(l => l.includes('Error extracting PBL Task metadata: html parser down'))).toBe(true);
        });
    });
});
