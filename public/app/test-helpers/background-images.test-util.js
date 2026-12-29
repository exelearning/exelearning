/**
 * Records the background image each element is given through jQuery's .css().
 *
 * It cannot be read back from the element: happy-dom drops a url() with a space,
 * a bracket or an apostrophe in it even when it is quoted, which browsers accept.
 * Undone by vi.restoreAllMocks().
 *
 * @returns {(selector: string) => (string | undefined)[]} The last image given to each element matching the selector.
 */
export function recordBackgroundImages() {
  const given = new Map();
  const css = $.fn.css;

  vi.spyOn($.fn, 'css').mockImplementation(function (...args) {
    const [name, value] = args;
    const image = name === 'background-image' ? value : name?.['background-image'];
    if (image !== undefined) this.each((_index, element) => given.set(element, image));
    return css.apply(this, args);
  });

  return (selector) => [...document.querySelectorAll(selector)].map((element) => given.get(element));
}
