/**
 * Form iDevice
 *
 * Released under Attribution-ShareAlike 4.0 International License.
 * Author: SDWEB - Innovative Digital Solutions
 *
 * License: http://creativecommons.org/licenses/by-sa/4.0/
 */
var $text = {
    ideviceClass: 'textIdeviceContent',
    working: false,
    durationId: 'textInfoDurationInput',
    durationTextId: 'textInfoDurationTextInput',
    participantsId: 'textInfoParticipantsInput',
    participantsTextId: 'textInfoParticipantsTextInput',
    mainContentId: 'textTextarea',
    feedbackTitleId: 'textFeedbackInput',
    feedbackContentId: 'textFeedbackTextarea',

    defaultBtnFeedbackText: $exe_i18n.showFeedback,
    emptyInfoClass: 'exe-text-info-empty',
    // Class of the task information list written by the editor (and by
    // createInfoHTML). Older content has no class: see isLegacyTaskInfoList.
    taskInfoClass: 'exe-text-task-info',

    /**
     * Engine execution order: 1
     * Get the base html of the idevice view
     */
    renderView(data, accessibility, template) {
        let content = data.textTextarea || '';
        const feedbackContent = data[this.feedbackContentId] || '';

        // Add feedback from jsonProperties only if content doesn't already have it
        if (feedbackContent) {
            const temp = document.createElement('div');
            temp.innerHTML = content;
            const hasFeedback = temp.querySelector('.feedback-button')
                || temp.querySelector('.feedbacktooglebutton')
                || temp.querySelector('.feedbackbutton')
                || temp.querySelector('.feedback.js-feedback')
                || temp.querySelector('div.feedback');

            if (!hasFeedback) {
                const btnText = c_(data[this.feedbackTitleId]) || this.defaultBtnFeedbackText;
                content += this.createFeedbackHTML(btnText, feedbackContent);
            }
        }

        return template.replace('{content}', content);
    },

    getHTMLView(data, pathMedia) {
        const isInExe = eXe.app.isInExe();
        const durationText = isInExe
            ? c_(data[this.durationTextId])
            : data[this.durationTextId];
        const participantsText = isInExe
            ? c_(data[this.participantsTextId])
            : data[this.participantsTextId];

        let infoContentHTML = '';
        if (data[this.durationId] || data[this.participantsId]) {
            infoContentHTML = this.createInfoHTML(
                data[this.durationId] === '' ? '' : durationText,
                data[this.durationId],
                data[this.participantsId] === '' ? '' : participantsText,
                data[this.participantsId]
            );
        }

        let contentHtml = data[this.mainContentId];

        const temp = document.createElement('div');
        temp.innerHTML = contentHtml;

        const btnDiv = temp.querySelector('.feedback-button');
        let buttonFeedBackText = data[this.feedbackTitleId];
        if (btnDiv) {
            // Support both legacy eXe 2.9 (feedbackbutton) and modern (feedbacktooglebutton) formats
            const inputEl = btnDiv.querySelector('input.feedbackbutton, input.feedbacktooglebutton');
            if (inputEl)
                buttonFeedBackText = isInExe
                    ? c_(inputEl.value)
                    : inputEl.value;
            btnDiv.remove();
        }

        let feedBackHtml = data[this.feedbackContentId] || '';
        const fbDiv = temp.querySelector('.feedback.js-feedback');
        if (fbDiv) {
            feedBackHtml = fbDiv.innerHTML;
            fbDiv.remove();
        }

        contentHtml = temp.innerHTML;
        if (feedBackHtml) {
            buttonFeedBackText =
                buttonFeedBackText === ''
                    ? this.defaultBtnFeedbackText
                    : buttonFeedBackText;
            if (isInExe) buttonFeedBackText = c_(buttonFeedBackText);
        }

        data['textInfoParticipantsTextInput'] = participantsText;
        data['textInfoDurationTextInput'] = durationText;
        data['textTextarea'] = contentHtml;
        data['textFeedbackInput'] = buttonFeedBackText;
        data['textFeedbackTextarea'] = feedBackHtml;

        const feedbackContentHTML =
            feedBackHtml === ''
                ? ''
                : this.createFeedbackHTML(buttonFeedBackText, feedBackHtml);
        const activityContent =
            infoContentHTML +
            contentHtml +
            feedbackContentHTML;

        let htmlContent = `<div class="${this.ideviceClass}">`;
        htmlContent += this.createMainContent(activityContent);
        htmlContent += `</div>`;

        return htmlContent;
    },

    /**
     * Engine execution order: 2
     * Add behavior and functionalities
     */
    renderBehaviour(data, accessibility, ideviceId) {
        const $node = $('#' + data.ideviceId);
        const isInExe = eXe.app.isInExe();

        const $btn = $(
            `#${data.ideviceId} input.feedbackbutton, #${data.ideviceId} input.feedbacktooglebutton`
        );
        if ($btn.length === 1) {
            const [textA, textB = textA] = $btn.val().split('|');
            $btn.val(textA)
                .attr('data-text-a', textA)
                .attr('data-text-b', textB);
            $btn.off('click')
                .closest('.feedback-button')
                .removeClass('clearfix');
            $text.initFeedbackState($btn);

            $btn.on('click', function () {
                if ($text.working) return false;
                $text.working = true;
                const btn = $(this);
                const feedbackEl = btn
                    .closest('.feedback-button')
                    .next('.feedback');

                if (feedbackEl.is(':visible')) {
                    btn.val(btn.attr('data-text-a'));
                    $text.setFeedbackState(btn, false);
                    feedbackEl.fadeOut(() => {
                        $text.working = false;
                    });
                } else {
                    btn.val(btn.attr('data-text-b'));
                    $text.setFeedbackState(btn, true);
                    feedbackEl.fadeIn(() => {
                        $text.working = false;
                    });
                }
                $exeDevices.iDevice.gamification.math.updateLatex(
                    '.exe-text-template'
                );
            });
        }
        this.hideEmptyTaskInfo($node[0]);
        const dataString = $node.html() || '';
        if ($exeDevices.iDevice.gamification.math.hasLatex(dataString)) {
            $exeDevices.iDevice.gamification.math.updateLatex(
                '.exe-text-template'
            );
        }
    },

    feedbackIdCount: 0,

    /**
     * Link the feedback button to its feedback and expose its state to
     * assistive technologies (aria-controls / aria-expanded). Kept inside
     * the iDevice: the toggler is a candidate shared component for #2769.
     * @param {jQuery} $btn - The feedback toggle button
     */
    initFeedbackState($btn) {
        const button = $btn[0];
        const feedbackEl = $btn.closest('.feedback-button').next('.feedback')[0];
        if (!button || !feedbackEl) return;
        if (!feedbackEl.id) {
            let id;
            do {
                $text.feedbackIdCount += 1;
                id = `exe-text-feedback-${$text.feedbackIdCount}`;
            } while (document.getElementById(id));
            feedbackEl.id = id;
        }
        button.setAttribute('aria-controls', feedbackEl.id);
        $text.setFeedbackState($btn, $(feedbackEl).is(':visible'));
    },

    /**
     * Update the state of the feedback button.
     * @param {jQuery} $btn
     * @param {boolean} expanded - Whether the feedback is now shown
     */
    setFeedbackState($btn, expanded) {
        if ($btn[0]) $btn[0].setAttribute('aria-expanded', expanded ? 'true' : 'false');
    },

    replaceResourceDirectoryPaths(newDir, htmlString) {
        let dir = newDir.trim();
        if (!dir.endsWith('/')) dir += '/';
        const custom = $('html').is('#exe-index') ? 'custom/' : '../custom/';

        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlString, 'text/html');
        doc.querySelectorAll(
            'img[src], video[src], audio[src], a[href]'
        ).forEach((el) => {
            const attr = el.hasAttribute('src') ? 'src' : 'href';
            const val = el.getAttribute(attr).trim();

            if (/^\/?files\//.test(val)) {
                const filename = val.split('/').pop() || '';
                if (val.indexOf('file_manager') === -1) {
                    el.setAttribute(attr, dir + filename);
                } else {
                    el.setAttribute(attr, custom + filename);
                }
            }
        });
        return doc.body.innerHTML;
    },

    init(data, accessibility) {},

    createMainContent(content) {
        return `
            <div class="exe-text-activity">
                <div>${content}</div>
            </div>`;
    },

    /**
     * Hide the task information rows (Duration / Grouping) that have no value,
     * and the whole list when both are empty.
     * The rows stay in the HTML because the editor reads them by position
     * (first row: duration, second row: grouping); they are only hidden.
     * Only the task information list is touched (see getTaskInfoList), never
     * definition lists written by the author. It also covers older content,
     * which may hold whitespace in an empty <dd>, without saving it again.
     * @param {HTMLElement} node - The iDevice node
     */
    hideEmptyTaskInfo(node) {
        if (!node || !node.querySelectorAll) return;
        node.querySelectorAll('.exe-text-activity').forEach((activity) => {
            const list = this.getTaskInfoList(activity);
            if (!list) return;
            const rows = Array.from(list.children);
            let allEmpty = true;
            rows.forEach((row) => {
                const empty = this.isEmptyTaskInfoValue(row.querySelector(':scope > dd'));
                row.classList.toggle(this.emptyInfoClass, empty);
                if (!empty) allEmpty = false;
            });
            list.classList.toggle(this.emptyInfoClass, allEmpty);
        });
    },

    /**
     * The task information list of a Text iDevice activity, or null.
     * It is the first element of .exe-text-activity, or of its inner wrapper
     * <div> (older content and getHTMLView), and it is either marked with
     * taskInfoClass (content written since this class exists) or has the exact
     * structure older versions wrote (see isLegacyTaskInfoList).
     * @param {HTMLElement} activity - The .exe-text-activity element
     * @returns {HTMLElement|null}
     */
    getTaskInfoList(activity) {
        const first = activity.firstElementChild;
        const candidates = [first, first && first.tagName === 'DIV' ? first.firstElementChild : null];
        return (
            candidates.find(
                (el) =>
                    el &&
                    el.tagName === 'DL' &&
                    (el.classList.contains(this.taskInfoClass)
                        ? this.isTaskInfoList(el)
                        : this.isLegacyTaskInfoList(el))
            ) || null
        );
    },

    /**
     * Whether a <dl> marked as task information has the expected rows: one or
     * two <div class="inline">, each with a <dt> and a <dd>. The CSS applies the
     * same limit (no third child).
     * @param {HTMLElement} dl
     * @returns {boolean}
     */
    isTaskInfoList(dl) {
        const rows = Array.from(dl.children);
        if (rows.length < 1 || rows.length > 2) return false;
        return rows.every(
            (row) =>
                row.tagName === 'DIV' &&
                row.classList.contains('inline') &&
                !!row.querySelector(':scope > dt') &&
                !!row.querySelector(':scope > dd')
        );
    },

    /**
     * Whether a <dl> without taskInfoClass has the exact structure that older
     * versions wrote for task information: two <div class="inline"> rows, each
     * with a <dt> holding a <span title> and a <dd>. Definition lists written
     * by the author do not have it (the editor does not keep <div> rows in a
     * <dl>).
     * @param {HTMLElement} dl
     * @returns {boolean}
     */
    isLegacyTaskInfoList(dl) {
        const rows = Array.from(dl.children);
        return (
            rows.length === 2 &&
            this.isTaskInfoList(dl) &&
            rows.every((row) => !!row.querySelector(':scope > dt > span[title]'))
        );
    },

    /**
     * Whether a task information value is empty: no text and no elements
     * (an image or any other element counts as content).
     * @param {HTMLElement|null} dd
     * @returns {boolean}
     */
    isEmptyTaskInfoValue(dd) {
        return !!dd && dd.children.length === 0 && dd.textContent.trim() === '';
    },

    createInfoHTML(
        durationText,
        durationValue,
        participantsText,
        participantsValue
    ) {
        return `
            <dl class="${this.taskInfoClass}">
                <div class="inline"><dt><span title="${durationText}">${durationText}</span></dt><dd>${durationValue}</dd></div>
                <div class="inline"><dt><span title="${participantsText}">${participantsText}</span></dt><dd>${participantsValue}</dd></div>
            </dl>`;
    },

    createFeedbackHTML(title, content) {
        return `
            <div class="iDevice_buttons feedback-button js-required">
                <input type="button" class="feedbacktooglebutton" value="${title}">
            </div>
            <div class="feedback js-feedback js-hidden">${content}</div>`;
    },
};
