import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ICON_SELECTOR, startIconTranslationGuard } from './iconTranslationGuard.js';

/**
 * Mimic what a page translator (Chrome's built-in translation, Google
 * Translate, Edge) does to the DOM: every text node outside a
 * `translate="no"` / `.notranslate` subtree is replaced by the translated
 * text wrapped in a <font> element.
 */
function translatePage(root = document.body) {
  const textNodes = [];
  const collect = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent.trim()) textNodes.push(child);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        collect(child);
      }
    }
  };
  collect(root);

  for (const node of textNodes) {
    if (node.parentElement.closest('[translate="no"], .notranslate')) continue;
    const font = document.createElement('font');
    font.setAttribute('style', 'vertical-align: inherit;');
    font.textContent = `[translated] ${node.textContent}`;
    node.replaceWith(font);
  }
}

/** MutationObserver callbacks are delivered asynchronously. */
const observersFlushed = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('iconTranslationGuard', () => {
  let stopGuard;

  beforeEach(() => {
    document.body.innerHTML = '';
    stopGuard = null;
  });

  afterEach(() => {
    stopGuard?.();
    document.body.innerHTML = '';
  });

  it('keeps the icons already in the document intact when the page is translated', () => {
    document.body.innerHTML = `
      <button id="add"><span class="exe-icon" aria-hidden="true">add</span><span class="label">Add page</span></button>
      <button id="undo"><span class="auto-icon" aria-hidden="true">undo</span></button>
      <ul id="nav_list"><li><span class="root-icon">edit_note</span></li></ul>
    `;

    stopGuard = startIconTranslationGuard();
    translatePage();

    expect(document.querySelector('#add .exe-icon').textContent).toBe('add');
    expect(document.querySelector('#undo .auto-icon').textContent).toBe('undo');
    expect(document.querySelector('#nav_list .root-icon').textContent).toBe('edit_note');
    // The translator did run: ordinary labels are translated.
    expect(document.querySelector('#add .label').textContent).toBe('[translated] Add page');
  });

  it('keeps icons rendered after it started intact', async () => {
    stopGuard = startIconTranslationGuard();

    // The box header is rendered long after start-up (the case in #2857).
    const header = document.createElement('header');
    header.innerHTML =
      '<h1 class="box-title">Text</h1><button class="box-toggle"><span class="auto-icon">keyboard_arrow_up</span></button>';
    document.body.appendChild(header);
    await observersFlushed();
    translatePage();

    expect(header.querySelector('.auto-icon').textContent).toBe('keyboard_arrow_up');
    expect(header.querySelector('.box-title').textContent).toBe('[translated] Text');
  });

  it('protects an inserted node that is itself an icon', async () => {
    stopGuard = startIconTranslationGuard();

    const icon = document.createElement('span');
    icon.className = 'exe-icon';
    icon.textContent = 'arrow_forward';
    document.body.appendChild(icon);
    await observersFlushed();
    translatePage();

    expect(icon.textContent).toBe('arrow_forward');
  });

  it('protects an element that only becomes an icon after it was inserted', async () => {
    stopGuard = startIconTranslationGuard();

    const cell = document.createElement('td');
    cell.textContent = 'delete';
    document.body.appendChild(cell);
    await observersFlushed();
    cell.classList.add('exe-icon');
    await observersFlushed();
    translatePage();

    expect(cell.textContent).toBe('delete');
  });

  it('marks icons with the standard attribute and the Google class', () => {
    document.body.innerHTML = '<span class="auto-icon">redo</span>';

    stopGuard = startIconTranslationGuard();

    const icon = document.querySelector('.auto-icon');
    expect(icon.getAttribute('translate')).toBe('no');
    expect(icon.classList.contains('notranslate')).toBe(true);
  });

  it('leaves everything that is not an icon translatable', async () => {
    document.body.innerHTML = `
      <p id="text">Hello</p>
      <span id="outside-nav" class="root-icon">edit_note</span>
    `;

    stopGuard = startIconTranslationGuard();
    const late = document.createElement('p');
    late.id = 'late';
    late.textContent = 'Later';
    document.body.appendChild(late);
    await observersFlushed();
    translatePage();

    expect(document.querySelector('#text').textContent).toBe('[translated] Hello');
    expect(document.querySelector('#late').textContent).toBe('[translated] Later');
    // `.root-icon` is only an icon inside the navigation list.
    expect(document.querySelector('#outside-nav').hasAttribute('translate')).toBe(false);
    for (const element of document.querySelectorAll('#text, #late, body')) {
      expect(element.hasAttribute('translate')).toBe(false);
      expect(element.classList.contains('notranslate')).toBe(false);
    }
  });

  it('does not keep rewriting an icon it has already protected', async () => {
    stopGuard = startIconTranslationGuard();
    const attributeChanges = [];
    const probe = new MutationObserver((records) => attributeChanges.push(...records));
    probe.observe(document.body, { attributes: true, subtree: true });

    const icon = document.createElement('span');
    icon.className = 'auto-icon';
    icon.textContent = 'undo';
    document.body.appendChild(icon);
    await observersFlushed();
    await observersFlushed();
    probe.disconnect();

    // One write for `translate`, one for the class; then it settles.
    expect(attributeChanges.map((record) => record.attributeName).sort()).toEqual(['class', 'translate']);
  });

  it('ignores inserted text and comment nodes', async () => {
    stopGuard = startIconTranslationGuard();

    document.body.appendChild(document.createTextNode('plain text'));
    document.body.appendChild(document.createComment('a comment'));
    await observersFlushed();

    expect(document.body.textContent).toContain('plain text');
    expect(document.querySelectorAll('[translate]')).toHaveLength(0);
  });

  it('stops protecting new icons once it is stopped', async () => {
    const stop = startIconTranslationGuard();
    stop();

    const icon = document.createElement('span');
    icon.className = 'auto-icon';
    icon.textContent = 'undo';
    document.body.appendChild(icon);
    await observersFlushed();

    expect(icon.hasAttribute('translate')).toBe(false);
  });

  it('can guard a single subtree', async () => {
    document.body.innerHTML = '<div id="guarded"></div><div id="other"></div>';
    stopGuard = startIconTranslationGuard(document.querySelector('#guarded'));

    for (const id of ['guarded', 'other']) {
      const icon = document.createElement('span');
      icon.className = 'auto-icon';
      icon.textContent = 'undo';
      document.getElementById(id).appendChild(icon);
    }
    await observersFlushed();

    expect(document.querySelector('#guarded .auto-icon').getAttribute('translate')).toBe('no');
    expect(document.querySelector('#other .auto-icon').hasAttribute('translate')).toBe(false);
  });

  it('covers the icon classes used by the workarea', () => {
    expect(ICON_SELECTOR).toBe('.exe-icon, .auto-icon, #nav_list .root-icon');
  });
});
