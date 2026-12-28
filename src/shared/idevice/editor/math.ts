/** Formulas of short texts in the edition form, such as the title of a folded item, drawn by the MathJax of the page. */

interface MathJaxApi {
    typesetPromise?(elements: HTMLElement[]): Promise<unknown>;
}

const HAS_MATH = /\\\(|\\\[|\\begin\{/;
/** Commands that make links or change how the page looks. The form shows them as they were written. */
const UNSAFE = /\\(?:href|url|class|cssId|style|data|require)\b/;
const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Show a text and, once it is in the page and `wait` has passed with no other text, its formulas. */
export function showWithMath(element: HTMLElement, text: string, wait = 0): void {
    clearTimeout(timers.get(element));
    element.textContent = text;
    if (!HAS_MATH.test(text) || UNSAFE.test(text)) return;
    timers.set(
        element,
        setTimeout(() => {
            if (!element.isConnected) return;
            const math = (window as { MathJax?: MathJaxApi }).MathJax;
            // A formula with a mistake stays as it was written.
            math?.typesetPromise?.([element]).catch(() => {});
        }, wait),
    );
}
