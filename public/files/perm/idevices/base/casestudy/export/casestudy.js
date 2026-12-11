/* eslint-disable no-undef */
/**
 * Case study (export code)
 * Released under Attribution-ShareAlike 4.0 International License.
 * Author: Manuel Narváez Martínez
 * Graphic design: Ana María Zamora Moreno
 * License: http://creativecommons.org/licenses/by-sa/4.0/
 */
var $casestudy = {
    borderColors: {
        black: '#1c1b1b',
        blue: '#5877c6',
        green: '#00a300',
        red: '#ff0000',
        white: '#f9f9f9',
        yellow: '#f3d55a',
        grey: '#777777',
        incorrect: '#d9d9d9',
        correct: '#00ff00',
    },

    userName: '',
    previousScore: '',
    initialScore: '',
    mScorm: null,

    msgs: {
        msgNoImage: 'Sin imagen',
        msgFeedback: 'Mostrar retroalimentación',
        msgCaseStudy: 'Caso práctico',
    },

    init: function () {},

    renderView: function (data, accesibility, template, ideviceId) {
        data.msgs =
            typeof data.msgs == 'undefined' ? $casestudy.msgs : data.msgs;
        const htmlContent = this.createInterfaceCaseStudy(data);
        return template.replace('{content}', htmlContent);
    },

    renderBehaviour: function (data, accesibility, ideviceId) {
        data.msgs =
            typeof data.msgs == 'undefined' ? $casestudy.msgs : data.msgs;
        const $title = $('#' + data.ideviceId)
            .closest('article')
            .find('header h1.box-title');
        if (
            data.title &&
            data.title == 'Case Study' &&
            $title.text() == 'Case Study'
        ) {
            $title.text(data.msgs.msgCaseStudy);
        }
        this.addEvents(data);
        const dataString = JSON.stringify(data);
        if ($exeDevices.iDevice.gamification.math.hasLatex(dataString)) {
            $exeDevices.iDevice.gamification.math.updateLatex(
                '.exe-casestudy-container'
            );
        }
    },

    createInterfaceCaseStudy: function (data) {
        const infoContentHTML = $casestudy.createInfoHTML(
            data.textInfoDurationInput === ''
                ? ''
                : data.textInfoDurationTextInput,
            data.textInfoDurationInput,
            data.textInfoParticipantsInput === ''
                ? ''
                : data.textInfoParticipantsTextInput,
            data.textInfoParticipantsInput
        );
        const history = data.history;
        return `
        <div class="caseStudyContent">            
            <div class="CSP-Info mb-3">
                ${infoContentHTML}
            </div>
            <div class="CSP-History mb-3" >
                ${history}
            </div>
            <div class="CSP-Activities mb-3">
                ${this.generateActivities(data)}
            </div>
        </div>
    `;
    },

    generateActivities: function (data) {
        const activities = Array.isArray(data.activities) ? data.activities : [];
        return activities
            .map((activity, index) => {
                const activity1 = activity.activity;
                const feedback = activity.feedback || '';
                const button = activity.buttonCaption || data.msgs.msgFeedback;
                const bgClass = index % 2 ? 'CSP-ActivityDivBlack' : '';
                const hasFeedback = feedback.trim().length > 0;

                return `
                <div class="CSP-ActivityDiv ${bgClass}">
                    <div class="CSP-Activity mb-3">
                        ${activity1}
                    </div>
                    ${
                        hasFeedback
                            ? `
                    <div class="iDevice_buttons feedback-button js-required">
                        <input type="button" class="CSP-FeedbackBtn feedbacktooglebutton" value="${button}">
                    </div>`
                            : ''
                    }
                    <div class="CSP-FeedbackText feedback js-feedback js-hidden" style="display: none;">
                        ${feedback}
                    </div>
                </div>
            `;
            })
            .join('');
    },

    createInfoHTML(
        durationText,
        durationValue,
        participantsText,
        participantsValue
    ) {
        return `
            <dl>
                <div class="inline"><dt><span title="${durationText}">${durationText}</span></dt><dd>${durationValue}</dd></div>
                <div class="inline"><dt><span title="${participantsText}">${participantsText}</span></dt><dd>${participantsValue}</dd></div>
            </dl>`;
    },

    feedbackIdCount: 0,

    /**
     * Link the feedback button to its feedback and expose its state to
     * assistive technologies (aria-controls / aria-expanded). Kept inside
     * the iDevice: the toggler is a candidate shared component for #2769.
     * @param {jQuery} $btn - The feedback toggle button
     */
    initFeedbackState: function ($btn) {
        const button = $btn[0];
        const feedbackEl = $btn.closest('.CSP-ActivityDiv').find('.CSP-FeedbackText')[0];
        if (!button || !feedbackEl) return;
        if (!feedbackEl.id) {
            let id;
            do {
                $casestudy.feedbackIdCount += 1;
                id = `exe-casestudy-feedback-${$casestudy.feedbackIdCount}`;
            } while (document.getElementById(id));
            feedbackEl.id = id;
        }
        button.setAttribute('aria-controls', feedbackEl.id);
        $casestudy.setFeedbackState($btn, $(feedbackEl).is(':visible'));
    },

    /**
     * Update the state of the feedback button.
     * @param {jQuery} $btn
     * @param {boolean} expanded - Whether the feedback is now shown
     */
    setFeedbackState: function ($btn, expanded) {
        if ($btn[0]) $btn[0].setAttribute('aria-expanded', expanded ? 'true' : 'false');
    },

    addEvents: function (data) {
        $(`.CSP-FeedbackBtn`).each(function () {
            const $btn = $(this);
            if (!$btn.attr('aria-controls')) {
                $casestudy.initFeedbackState($btn);
            }
            if ($btn.attr('data-text-a')) return;
            const [textA, textB = textA] = $btn.val().split('|');
            $btn.val(textA).attr('data-text-a', textA).attr('data-text-b', textB);
        });
        $(`.CSP-Activities`).off('click', '.CSP-FeedbackBtn');
        $(`.CSP-Activities`).on('click', '.CSP-FeedbackBtn', function () {
            const $btn = $(this);
            const $activityDiv = $btn.closest('.CSP-ActivityDiv');
            const $fb = $activityDiv.find('.CSP-FeedbackText');
            // Ignore clicks while the feedback is still animating: queued
            // slideToggle animations would otherwise leave aria-expanded out
            // of sync with the final visibility (as Text and Markdown Text do).
            if ($fb.is(':animated')) return;
            const isVisible = $fb.is(':visible');
            $btn.val(isVisible ? $btn.attr('data-text-a') : $btn.attr('data-text-b'));
            $casestudy.setFeedbackState($btn, !isVisible);
            $fb.slideToggle(200, function () {
                $exeDevices.iDevice.gamification.math.updateLatex(
                    '.CSP-FeedbackText'
                );
            });
        });
    },
};
