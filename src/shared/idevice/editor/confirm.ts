/** The confirm dialog of the application, the same one as in every other iDevice: Enter accepts and Escape cancels. */
declare global {
    interface Window {
        eXe?: { app?: { confirm?(title: string, body: string, onAccept: () => void): void } };
    }
}

let asking = false;

/**
 * Ask before losing something the author has written. `title` and `question` are shown as HTML: never put in them what
 * the author wrote. The action runs once the dialog has closed, because until then it keeps the focus inside.
 */
export function confirmLoss(title: string, question: string, action: () => void): void {
    const dialog = document.getElementById('modalConfirm');
    const confirm = window.eXe?.app?.confirm;
    if (!dialog || !confirm) {
        if (window.confirm(question)) action();
        return;
    }
    // The dialog takes a moment to open: a double click must not ask twice.
    if (asking) return;
    asking = true;
    let accepted = false;
    const opener = document.activeElement;
    dialog.addEventListener(
        'hidden.bs.modal',
        () => {
            asking = false;
            if (accepted) action();
            else if (opener instanceof HTMLElement) opener.focus();
        },
        { once: true },
    );
    confirm(title, question, () => {
        accepted = true;
    });
}
