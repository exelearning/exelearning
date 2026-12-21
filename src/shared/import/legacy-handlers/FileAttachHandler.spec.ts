import { describe, expect, it, spyOn } from 'bun:test';
import { DOMParser } from '@xmldom/xmldom';

import { FileAttachHandler } from './FileAttachHandler';

/**
 * Create a dictionary element from a legacy XML fragment.
 */
function createDictionary(xml: string): Element {
    const parser = new DOMParser();
    const root = parser.parseFromString(xml, 'text/xml').documentElement;
    if (!root) throw new Error('Test XML has no root element');
    // xmldom stands in for the browser DOM the handlers are typed against.
    return root as unknown as Element;
}

describe('FileAttachHandler', () => {
    it('renders imported attachments before the iDevice is edited', () => {
        const handler = new FileAttachHandler();
        const dict = createDictionary(`
            <dictionary>
                <string role="key" value="introHTML"/>
                <instance class="TextAreaField">
                    <dictionary>
                        <string role="key" value="content_w_resourcePaths"/>
                        <unicode value="&lt;p&gt;Download the files.&lt;/p&gt;"/>
                    </dictionary>
                </instance>
                <string role="key" value="fileAttachmentFields"/>
                <list>
                    <instance class="FileField">
                        <dictionary>
                            <string role="key" value="fileResource"/>
                            <instance class="Resource">
                                <dictionary>
                                    <string role="key" value="_storageName"/>
                                    <string value="worksheet.odt"/>
                                </dictionary>
                            </instance>
                            <string role="key" value="fileDescription"/>
                            <instance class="TextField">
                                <dictionary>
                                    <string role="key" value="content"/>
                                    <string value="Editable worksheet"/>
                                </dictionary>
                            </instance>
                        </dictionary>
                    </instance>
                    <instance class="FileField">
                        <dictionary>
                            <string role="key" value="fileResource"/>
                            <instance class="Resource">
                                <dictionary>
                                    <string role="key" value="_storageName"/>
                                    <string value="worksheet.pdf"/>
                                </dictionary>
                            </instance>
                        </dictionary>
                    </instance>
                </list>
            </dictionary>
        `);

        const html = handler.extractHtmlView(dict);

        expect(html).toContain('<p>Download the files.</p>');
        expect(html.match(/class="fileAttachment-link"/g)).toHaveLength(2);
        expect(html).toContain('href="resources/worksheet.odt"');
        expect(html).toContain('href="resources/worksheet.pdf"');
        expect(html).toContain('Editable worksheet');
        expect(html).toContain('worksheet.pdf');
    });

    it('uses the display name when a legacy description is absent', () => {
        const handler = new FileAttachHandler();
        const dict = createDictionary(`
            <dictionary>
                <string role="key" value="fileAttachmentFields"/>
                <list>
                    <instance class="FileField">
                        <dictionary>
                            <string role="key" value="fileResource"/>
                            <instance class="Resource">
                                <dictionary>
                                    <string role="key" value="_storageName"/>
                                    <string value="document.pdf"/>
                                </dictionary>
                            </instance>
                            <string role="key" value="_displayName"/>
                            <string value="Readable document name"/>
                        </dictionary>
                    </instance>
                </list>
            </dictionary>
        `);

        const properties = handler.extractProperties(dict);
        const attachments = properties.attachments as Array<{ title: string }>;

        expect(attachments[0].title).toBe('Readable document name');
        expect(handler.extractHtmlView(dict)).toContain('Readable document name');
    });

    it('escapes attachment labels and attributes in the fallback view', () => {
        const handler = new FileAttachHandler();
        const dict = createDictionary(`
            <dictionary>
                <string role="key" value="fileAttachmentFields"/>
                <list>
                    <instance class="FileField">
                        <dictionary>
                            <string role="key" value="fileResource"/>
                            <instance class="Resource">
                                <dictionary>
                                    <string role="key" value="_storageName"/>
                                    <string value="report&amp;notes.pdf"/>
                                </dictionary>
                            </instance>
                            <string role="key" value="fileDescription"/>
                            <instance class="TextField">
                                <dictionary>
                                    <string role="key" value="content"/>
                                    <string value="Report &amp; &lt;notes&gt;"/>
                                </dictionary>
                            </instance>
                        </dictionary>
                    </instance>
                </list>
            </dictionary>
        `);

        const html = handler.extractHtmlView(dict);

        expect(html).toContain('Report &amp; &lt;notes&gt;');
        expect(html).toContain('href="resources/report&amp;notes.pdf"');
        expect(html).not.toContain('<notes>');
    });

    it('returns empty values for a missing dictionary', () => {
        const handler = new FileAttachHandler();
        const dict = null as unknown as Element;

        expect(handler.extractHtmlView(dict)).toBe('');
        expect(handler.extractProperties(dict)).toEqual({});
    });

    describe('legacy file list variants', () => {
        /** Wrap the given children in a FileField instance dictionary. */
        function fileField(inner: string, className = 'FileField'): string {
            return `<instance class="${className}"><dictionary>${inner}</dictionary></instance>`;
        }

        /** A `<key>` Resource instance whose dictionary holds `_storageName`. */
        function resource(key: string, storageName: string): string {
            return `
                <string role="key" value="${key}"/>
                <instance class="Resource">
                    <dictionary>
                        <string role="key" value="_storageName"/>
                        <string value="${storageName}"/>
                    </dictionary>
                </instance>`;
        }

        function attachmentsOf(handler: FileAttachHandler, dict: Element) {
            return handler.extractProperties(dict).attachments as Array<{
                url: string;
                filename: string;
                title: string;
            }>;
        }

        it('reads an unkeyed list whose first instance is a FileField', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    <list/>
                    <list><string value="not an instance"/></list>
                    <list>${fileField('<string role="key" value="x"/><string value="y"/>', 'TextField')}</list>
                    <list>${fileField(resource('fileResource', 'unkeyed.pdf'))}</list>
                </dictionary>
            `);

            const attachments = attachmentsOf(handler, dict);

            expect(attachments).toHaveLength(1);
            expect(attachments[0].filename).toBe('unkeyed.pdf');
            expect(attachments[0].url).toBe('resources/unkeyed.pdf');
        });

        it('accepts an unkeyed list of AttachmentField instances', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    <list>${fileField(resource('_fileResource', 'legacy.doc'), 'AttachmentField')}</list>
                </dictionary>
            `);

            expect(attachmentsOf(handler, dict).map(a => a.filename)).toEqual(['legacy.doc']);
        });

        it('falls back to the alternative list keys used by older versions', () => {
            const handler = new FileAttachHandler();
            for (const key of ['files', '_files', 'attachments', '_attachments']) {
                const dict = createDictionary(`
                    <dictionary>
                        <string role="key" value="${key}"/>
                        <list>${fileField(resource('fileResource', `${key}.zip`))}</list>
                    </dictionary>
                `);

                expect(attachmentsOf(handler, dict).map(a => a.filename)).toEqual([`${key}.zip`]);
            }
        });

        it('resolves the filename through every legacy resource key in priority order', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    <string role="key" value="fileAttachmentFields"/>
                    <list>
                        ${fileField(resource('_fileResource', 'underscore-resource.pdf'))}
                        ${fileField(resource('_resource', 'plain-resource.pdf'))}
                        ${fileField('<string role="key" value="_storageName"/><string value="direct-storage.pdf"/>')}
                        ${fileField('<string role="key" value="storageName"/><string value="storage.pdf"/>')}
                        ${fileField(`${resource('fileResource', 'first.pdf')}${resource('_resource', 'second.pdf')}`)}
                    </list>
                </dictionary>
            `);

            expect(attachmentsOf(handler, dict).map(a => a.filename)).toEqual([
                'underscore-resource.pdf',
                'plain-resource.pdf',
                'direct-storage.pdf',
                'storage.pdf',
                'first.pdf',
            ]);
        });

        it('skips entries without a filename or without a dictionary', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    <string role="key" value="fileAttachmentFields"/>
                    <list>
                        <instance class="FileField"/>
                        ${fileField('<string role="key" value="_displayName"/><string value="Orphan label"/>')}
                        ${fileField(resource('fileResource', 'kept.pdf'))}
                    </list>
                </dictionary>
            `);

            expect(attachmentsOf(handler, dict).map(a => a.filename)).toEqual(['kept.pdf']);
            expect(handler.extractHtmlView(dict)).not.toContain('Orphan label');
        });

        it('reads the description from a legacy _content TextField key', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    <string role="key" value="fileAttachmentFields"/>
                    <list>
                        ${fileField(`${resource('fileResource', 'notes.pdf')}
                            <string role="key" value="fileDescription"/>
                            <instance class="TextField">
                                <dictionary>
                                    <string role="key" value="_content"/>
                                    <string value="Lecture notes"/>
                                </dictionary>
                            </instance>`)}
                    </list>
                </dictionary>
            `);

            expect(attachmentsOf(handler, dict)[0].title).toBe('Lecture notes');
        });

        it('falls back to the plain description and label keys when the TextField is empty', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    <string role="key" value="fileAttachmentFields"/>
                    <list>
                        ${fileField(`${resource('fileResource', 'a.pdf')}
                            <string role="key" value="fileDescription"/>
                            <instance class="TextField"/>
                            <string role="key" value="description"/>
                            <string value="Plain description"/>`)}
                        ${fileField(`${resource('fileResource', 'b.pdf')}
                            <string role="key" value="fileDescription"/>
                            <instance class="TextField"><dictionary/></instance>
                            <string role="key" value="_description"/>
                            <string value="Underscore description"/>`)}
                        ${fileField(`${resource('fileResource', 'c.pdf')}
                            <string role="key" value="label"/>
                            <string value="Label only"/>`)}
                        ${fileField(`${resource('fileResource', 'd.pdf')}
                            <string role="key" value="description"/>
                            <string value="d.pdf"/>`)}
                    </list>
                </dictionary>
            `);

            expect(attachmentsOf(handler, dict).map(a => a.title)).toEqual([
                'Plain description',
                'Underscore description',
                'Label only',
                '',
            ]);
        });

        it('reads a single legacy file resource with a display name', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    ${resource('_fileResource', 'single.pdf')}
                    <string role="key" value="displayName"/>
                    <string value="Single file"/>
                    <string role="key" value="_showDesc"/>
                    <bool value="0"/>
                </dictionary>
            `);

            const properties = handler.extractProperties(dict);

            expect(properties.showDescriptions).toBe(false);
            expect(properties.attachments).toEqual([
                {
                    url: 'resources/single.pdf',
                    filename: 'single.pdf',
                    mimeType: '',
                    size: 0,
                    title: 'Single file',
                    description: '',
                },
            ]);
            expect(handler.extractHtmlView(dict)).toContain('<span class="fileAttachment-meta">single.pdf</span>');
        });

        it('keeps the default showDesc when the flag value is not a bool', () => {
            const handler = new FileAttachHandler();
            const dict = createDictionary(`
                <dictionary>
                    <string role="key" value="showDesc"/>
                    <string value="0"/>
                </dictionary>
            `);

            expect(handler.extractProperties(dict)).toEqual({ intro: '', showDescriptions: true, attachments: [] });
            expect(handler.extractHtmlView(dict)).toBe('');
        });
    });

    describe('fallback view guards', () => {
        it('renders nothing when the properties carry no attachment array', () => {
            const handler = new FileAttachHandler();
            const spy = spyOn(handler, 'extractProperties').mockReturnValue({ intro: '<p>x</p>', attachments: 'bad' });
            try {
                expect(handler.extractHtmlView(createDictionary('<dictionary/>'))).toBe('');
                expect(spy).toHaveBeenCalledTimes(1);
            } finally {
                spy.mockRestore();
            }
        });

        it('labels attachments without a title or filename generically', () => {
            const handler = new FileAttachHandler();
            const spy = spyOn(handler, 'extractProperties').mockReturnValue({
                intro: 42,
                attachments: [{ url: 'resources/x', filename: '', title: '' }],
            });
            try {
                const html = handler.extractHtmlView(createDictionary('<dictionary/>'));
                expect(html).toContain('<span class="fileAttachment-title">Attachment</span>');
                expect(html).toContain('download="Attachment"');
                expect(html).not.toContain('fileAttachment-intro');
            } finally {
                spy.mockRestore();
            }
        });
    });

    it('claims the legacy file attachment and attachment iDevice classes only', () => {
        const handler = new FileAttachHandler();

        expect(handler.canHandle('exe.engine.fileattachidevice.FileAttachIdeviceInc')).toBe(true);
        expect(handler.canHandle('exe.engine.attachmentidevice.AttachmentIdevice')).toBe(true);
        expect(handler.canHandle('exe.engine.freetextidevice.FreeTextIdevice', 'file-attachment')).toBe(false);
    });

    it('declares the modern target type and no feedback', () => {
        const handler = new FileAttachHandler();

        expect(handler.getTargetType()).toBe('file-attachment');
        expect(handler.extractFeedback(createDictionary('<dictionary/>'))).toEqual({ content: '', buttonCaption: '' });
    });
});
