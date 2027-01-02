/* eslint-disable no-undef */
/**
/**
 * Math Problems iDevice (edition code)
 *
 * Released under Attribution-ShareAlike 4.0 International License.
 * Author: Ignacio Gros
 * Author: Manuel Narvaez Martinez
 * Graphic design: Ana María Zamora Moreno
 * License: http://creativecommons.org/licenses/by-sa/4.0/
 */
var $exeDevice = {
    i18n: {
        category: _('Science'),
        name: _('Math problems'),
    },
    msgs: {},
    classIdevice: 'mathproblems',
    defaultSettings: {
        type: 'result', // result, operator, operandA, operandB, random (to guess)
        number: 10, // Number or operations
        operations: '1111', // Add, subtract, multiply, divide,
        min: -1000, // Smallest number included
        max: 1000, // Highest number included
        decimals: 0, // Allow decimals
        decimalsInResults: 1, // Allow decimals in results
        negative: 1, // Allow negative results
        zero: 1, // Allow zero in results
    },
    idevicePath: '',
    id: false,
    domains: {}, // What is written for each variable: { a: '1 - 5' }
    ci18n: {},
    version: 2,
    active: 0,
    questions: [],
    typeEdit: -1,
    init: function (element, previousData, path) {
        this.ideviceBody = element;
        this.idevicePreviousData = previousData;
        this.idevicePath = path;
        this.refreshTranslations();
        this.setMessagesInfo();
        this.createForm();
    },
    setMessagesInfo: function () {
        const msgs = this.msgs;
        msgs.msgESelectFile = _(
            'The selected file does not contain a valid game'
        );
        msgs.msgWriteText = _('You have to type a text in the editor');
        msgs.msgEOneQuestion = _('Please provide at least one question');
        msgs.msgNoSuportBrowser = _(
            'Your browser is not compatible with this tool.'
        );
        msgs.msgProvideFB = _('Message to display when passing the game');
    },

    refreshTranslations: function () {
        this.ci18n = {
            msgReply: c_('Reply'),
            msgIndicateWord: c_('Please write the answer'),
            msgSubmit: c_('Submit'),
            msgEnterCode: c_('Enter the access code'),
            msgErrorCode: c_('The access code is not correct'),
            msgGameOver: c_('Game Over!'),
            msgClue: c_('Cool! The clue is:'),
            msgYouHas: c_('You have got %1 hits and %2 misses'),
            msgCodeAccess: c_('Access code'),
            msgPlayAgain: c_('Play Again'),
            msgRequiredAccessKey: c_('Access code required'),
            msgInformationLooking: c_(
                'Cool! The information you were looking for'
            ),
            msgPlayStart: c_('Click here to play'),
            msgErrors: c_('Errors'),
            msgHits: c_('Hits'),
            msgScore: c_('Score'),
            msgWeight: c_('Weight'),
            msgMinimize: c_('Minimize'),
            msgMaximize: c_('Maximize'),
            msgTime: c_('Time Limit (mm:ss)'),
            msgFullScreen: c_('Full Screen'),
            msgExitFullScreen: c_('Exit Full Screen'),
            msgNumQuestions: c_('Number of questions'),
            mgsAllQuestions: c_('Questions completed!'),
            msgSuccesses: c_(
                'Right! | Excellent! | Great! | Very good! | Perfect!'
            ),
            msgFailures: c_(
                'It was not that! | Incorrect! | Not correct! | Sorry! | Error!'
            ),
            msgTryAgain: c_(
                'You need at least %s% of correct answers to get the information. Please try again.'
            ),
            msgEndGameScore: c_(
                'Please start the game before saving your score.'
            ),
            msgScoreScorm: c_(
                "The score can't be saved because this page is not part of a SCORM package."
            ),
            msgAnswer: c_('Answer'),
            msgOnlySaveScore: c_('You can only save the score once!'),
            msgOnlySave: c_('You can only save once'),
            msgInformation: c_('Information'),
            msgYouScore: c_('Your score'),
            msgOnlySaveAuto: c_(
                'Your score will be saved after each question. You can only play once.'
            ),
            msgSaveAuto: c_(
                'Your score will be automatically saved after each question.'
            ),
            msgSeveralScore: c_(
                'You can save the score as many times as you want'
            ),
            msgYouLastScore: c_('The last score saved is'),
            msgActityComply: c_('You have already done this activity.'),
            msgPlaySeveralTimes: c_(
                'You can do this activity as many times as you want'
            ),
            msgPrevious: c_('Previous'),
            msgNext: c_('Next'),
            msgQuestion: c_('Question'),
            msgCorrect: c_('Right!'),
            msgClose: c_('Close'),
            msgNotCorrect: c_(
                'Sorry, that’s incorrect... The right answer is:'
            ),
            msgSolution: c_('Solution'),
            msgCheck: c_('Check'),
            msgEndGameM: c_('You finished the game. Your score is %s.'),
            msgFeedBack: c_('Feedback'),
            msgNoImage: c_('No image'),
            msgMoveOne: c_('Move on'),
            msgDuplicateAnswer: c_("You can't give repeated solutions"),
            msgUncompletedActivity: c_('Incomplete activity'),
            msgSuccessfulActivity: c_('Activity: Passed. Score: %s'),
            msgUnsuccessfulActivity: c_('Activity: Not passed. Score: %s'),
            msgPassScore: c_('Minimum score needed to pass this activity: %s'),
            msgTypeGame: c_('Math problems'),
        };
    },

    createForm: function () {
        const html = `
            <div id="gameQEIdeviceForm">
                ${$exeDevicesEdition.iDevice.common.getIdeviceDescription(
                    _('Create random basic math problems.'),
                    'https://descargas.intef.es/cedec/exe_learning/Manuales/manual_exe40/html/problemas-matematicos.html',
                )}
                <div class="exe-form-tab" title="${_('General settings')}">
                    ${$exeDevicesEdition.iDevice.gamification.instructions.getFieldset(c_('Solve the following math problems.'))}
                    <fieldset class="exe-fieldset exe-fieldset-closed">
                        <legend><a href="#">${_('Options')}</a></legend>
                        <div>
                            <div class="mb-3">
                                <span class="toggle-item" role="switch" aria-checked="false">
                                    <span class="toggle-control">
                                        <input type="checkbox" id="eCQShowMinimize" class="toggle-input" />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQShowMinimize" class="toggle-label">${_('Show minimized.')}</label>
                                </span>
                            </div>
                            <div class="mb-3">
                                <span class="toggle-item" role="switch" aria-checked="false">
                                    <span class="toggle-control">
                                        <input type="checkbox" id="eCQOptionsRamdon" class="toggle-input" />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQOptionsRamdon" class="toggle-label">${_('Random questions')}.</label>
                                </span>
                            </div>
                            <div class="mb-3 d-flex flex-wrap align-items-center gap-3">
                                <span class="toggle-item" role="switch" aria-checked="true">
                                    <span class="toggle-control">
                                        <input type="checkbox" id="eCQShowSolution" class="toggle-input" checked />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQShowSolution" class="toggle-label">${_('Show solutions')}.</label>
                                </span>
                                <div class="d-flex align-items-center gap-2 flex-nowrap">
                                    <label for="eCQTimeShowSolution" class="mb-0">${_('Show solution time (seconds)')}:</label>
                                    <input type="number" name="eCQTimeShowSolution" id="eCQTimeShowSolution" value="3" min="1" max="9" step="1" class="form-control" style="width:6ch" />
                                </div>
                            </div>
                            <div id="eCQErrorRelativeDiv" class="mb-3 d-flex align-items-center gap-2 flex-wrap">
                                <span class="toggle-item" role="switch" aria-checked="false">
                                    <span class="toggle-control">
                                        <input class="MTOE-ErrorType toggle-input" id="eCQRelative" type="checkbox" name="ecqtype" value="0" />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQRelative" class="toggle-label">${_('Relative error')}.</label>
                                </span>
                                <input type="number" name="eCQPercentajeRelative" id="eCQPercentajeRelative" value="0" min="0" max="1" step="0.01" class="form-control" style="display:none; width:7ch" />
                            </div>
                            <div id="eCQErrorAbsoluteDiv" class="mb-3 d-flex align-items-center gap-2 flex-wrap">
                                <span class="toggle-item" role="switch" aria-checked="false">
                                    <span class="toggle-control">
                                        <input class="MTOE-ErrorType toggle-input" id="eCQAbsolute" type="checkbox" name="ecqtype" value="1" />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQAbsolute" class="toggle-label">${_('Absolute error')}.</label>
                                </span>
                                <input type="number" name="eCQPercentajeAbsolute" id="eCQPercentajeAbsolute" value="0" min="0" max="99.0" step="0.01" class="form-control" style="display:none; width:7ch" />
                            </div>
                            <div class="mb-3 d-flex flex-wrap align-items-center gap-3">
                                <span class="toggle-item" role="switch" aria-checked="false">
                                    <span class="toggle-control">
                                        <input type="checkbox" id="eCQHasFeedBack" class="toggle-input" />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQHasFeedBack" class="toggle-label">${_('Feedback')}.</label>
                                </span>
                                <div class="d-flex align-items-center gap-2 flex-nowrap">
                                    <label for="eCQPercentajeFB" class="mb-0">%FB</label>
                                    <input type="number" name="eCQPercentajeFB" id="eCQPercentajeFB" value="100" min="5" max="100" step="5" disabled class="form-control" style="width:6ch" />
                                    <span>${_('% right to see the feedback')}.</span>
                                </div>
                            </div>
                            <div id="eCQFeedbackP" class="MTOE-EFeedbackP mb-3" style="display:none">
                                <textarea id="eCQFeedBackEditor" class="exe-html-editor form-control" rows="4"></textarea>
                            </div>
                            <div class="mb-3 d-flex flex-wrap align-items-center gap-2">
                                <label for="eCQPercentajeQuestions" class="mb-0">% ${_('Questions')}:</label>
                                <input type="number" name="eCQPercentajeQuestions" id="eCQPercentajeQuestions" value="100" min="1" max="100" class="form-control" style="width:7ch" />
                                <span id="eCQNumeroPercentaje">1/1</span>
                            </div>
                            <div style="display:none" class="mb-3">
                                <span class="toggle-item" role="switch" aria-checked="false">
                                    <span class="toggle-control">
                                        <input type="checkbox" id="eCQModeBoard" class="toggle-input" />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQModeBoard" class="toggle-label">${_('Digital whiteboard mode')}</label>
                                </span>
                            </div>
                            <div class="Games-Reportdiv d-flex align-items-center gap-2 flex-wrap mb-3">
                            </div>
                        </div>
                    </fieldset>
                    <fieldset class="exe-fieldset" style="position:relative">
                        <legend><a href="#">${_('Problems')}</a></legend>
                        <div>
                            <div class="mb-3 d-flex align-items-center gap-2 flex-nowrap">
                                <label for="eCQTime" class="mb-0">${_('Time (s)')}:</label>
                                <input type="number" name="eCQTime" id="eCQTime" value="180" min="1" max="3600" class="form-control" style="width:7ch" />
                            </div>
                            <div id="eCQformulaDiv" class="mb-3 d-flex flex-wrap align-items-center gap-2">
                                <label for="eCQformula" class="mb-0">${_('Formula')}:</label>
                                <input id="eCQformula" type="text" value="{b}*{h}/2" class="form-control" style="width:50%" />
                                <span><span class="sr-av">${_('Operations:')}</span> <a href="https://www.w3schools.com/js/js_arithmetic.asp" target="_blank" rel="noopener" hreflang="en" title="+  -  *  /  **  ()">${_('Help')}</a> - <a href="https://www.w3schools.com/js/js_math.asp" target="_blank" rel="noopener" hreflang="en" title="JavaScript Math">${_('More')}</a></span>
                            </div>
                            <div class="mb-3">
                                <label for="eCQwording" class="mb-1 d-block">${_('Question text:')}</label>
                                <textarea name="eCQwording" id="eCQwording" class="exe-html-editor form-control" rows="6">${_('Calculate in square metres the surface of a triangle with a base of {b}m and a height of {h}m')}</textarea>
                            </div>
                            <div class="mb-3">
                                <span class="toggle-item" role="switch" aria-checked="false">
                                    <span class="toggle-control">
                                        <input type="checkbox" id="eCQDefinidedVariables" class="toggle-input" />
                                        <span class="toggle-visual" aria-hidden="true"></span>
                                    </span>
                                    <label for="eCQDefinidedVariables" class="toggle-label">${_('Define the domain of each variable')}</label>
                                </span>
                            </div>
                            <p id="eQCVariablesContainer"></p>
                            <div id="eCQAleaContainer">
                                <div class="mb-3 d-flex flex-wrap align-items-center gap-3">
                                    <div class="d-flex align-items-center gap-2 flex-nowrap">
                                        <label for="eCQmin" class="mb-0">${_('Smallest number')}:</label>
                                        <input id="eCQmin" type="text" value="1" onkeyup="$exeDevice.onlyNumbers(this)" class="form-control" style="width:8ch; text-align:center" />
                                    </div>
                                    <div class="d-flex align-items-center gap-2 flex-nowrap">
                                        <label for="eCQmax" class="mb-0">${_('Highest number')}:</label>
                                        <input id="eCQmax" type="text" value="10" onkeyup="$exeDevice.onlyNumbers(this)" class="form-control" style="width:8ch; text-align:center" />
                                    </div>
                                </div>
                                <div class="mb-3 d-flex align-items-center gap-2 flex-nowrap">
                                    <label for="eCQdecimals" class="mb-0">${_('Decimals')}:</label>
                                    <select id="eCQdecimals" class="form-control" style="max-width:16ch">
                                        <option value="0">${_('No decimals')}</option>
                                        <option value="1">1</option>
                                        <option value="2">2</option>
                                        <option value="3">3</option>
                                    </select>
                                </div>
                            </div>
                            <div class="mb-3">
                                <a href="#" id="eCQfeedbackLink">${_('Feedback (optional)')}</a>
                                <div id="eCQfeedbackQuestionDiv" style="display:none" class="mt-2">
                                    <label for="eCQfeedbackQuestion" class="sr-av">${_('Feedback (optional)')}</label>
                                    <textarea name="eCQfeedbackQuestion" id="eCQfeedbackQuestion" class="exe-html-editor form-control" rows="4"></textarea>
                                    <span class="info d-block mt-1">${_('Use the Feedback to add an explanation or the right formula.')}</span>
                                </div>
                            </div>
                            <div class="MTOE-ENavigationButtons gap-2">
                                <a href="#" id="eCQAdd" class="MTOE-ENavigationButton" title="${_('Add question')}"><img src="${$exeDevice.idevicePath}quextIEAdd.png" alt="${_('Add question')}" class="MTOE-EButtonImage b-add" /></a>
                                <a href="#" id="eCQFirst" class="MTOE-ENavigationButton" title="${_('First question')}"><img src="${$exeDevice.idevicePath}quextIEFirst.png" alt="${_('First question')}" class="MTOE-EButtonImage b-first" /></a>
                                <a href="#" id="eCQPrevious" class="MTOE-ENavigationButton" title="${_('Previous question')}"><img src="${$exeDevice.idevicePath}quextIEPrev.png" alt="${_('Previous question')}" class="MTOE-EButtonImage b-prev" /></a>
                                <label class="sr-av" for="eCQNumberQuestion">${_('Question number:')}:</label><input type="text" class="MTOE-NumberQuestion form-control" id="eCQNumberQuestion" value="1"/>
                                <a href="#" id="eCQNext" class="MTOE-ENavigationButton" title="${_('Next question')}"><img src="${$exeDevice.idevicePath}quextIENext.png" alt="${_('Next question')}" class="MTOE-EButtonImage b-next" /></a>
                                <a href="#" id="eCQLast" class="MTOE-ENavigationButton" title="${_('Last question')}"><img src="${$exeDevice.idevicePath}quextIELast.png" alt="${_('Last question')}" class="MTOE-EButtonImage b-last" /></a>
                                <a href="#" id="eCQDelete" class="MTOE-ENavigationButton" title="${_('Delete question')}"><img src="${$exeDevice.idevicePath}quextIEDelete.png" alt="${_('Delete question')}" class="MTOE-EButtonImage b-delete" /></a>
                                <a href="#" id="eCQCopy" class="MTOE-ENavigationButton" title="${_('Copy question')}"><img src="${$exeDevice.idevicePath}quextIECopy.png" alt="${_('Copy question')}" class="MTOE-EButtonImage b-copy" /></a>
                                <a href="#" id="eCQCut" class="MTOE-ENavigationButton" title="${_('Cut question')}"><img src="${$exeDevice.idevicePath}quextIECut.png" alt="${_('Cut question')}" class="MTOE-EButtonImage b-cut" /></a>
                                <a href="#" id="eCQPaste" class="MTOE-ENavigationButton" title="${_('Paste question')}"><img src="${$exeDevice.idevicePath}quextIEPaste.png" alt="${_('Paste question')}" class="MTOE-EButtonImage b-paste" /></a>
                            </div>
                            <div class="MTOE-ENumQuestionDiv" id="eCQENumQuestionDiv">
                                <div class="MTOE-ENumQ"><span class="sr-av">${_('Number of questions:')}</span></div> <span class="MTOE-ENumQuestions" id="eCQNumQuestions">1</span>
                            </div>
                        </div>
                    </fieldset>
                    ${$exeDevicesEdition.iDevice.common.getTextFieldset('after')}
                </div>
                ${$exeDevicesEdition.iDevice.gamification.itinerary.getTab()}
                ${$exeDevicesEdition.iDevice.gamification.scorm.getTab($exeDevice.idevicePath)}
                ${$exeDevicesEdition.iDevice.gamification.common.getLanguageTab(this.ci18n)}
            </div>`;

        this.ideviceBody.innerHTML = html;
        $exeDevicesEdition.iDevice.tabs.init('gameQEIdeviceForm');
        $exeDevicesEdition.iDevice.gamification.scorm.init();
        $exeDevice.enableForm();
    },

    getCuestionDefault() {
        return {
            min: 1,
            max: 10,
            decimals: 0,
            wording: '',
            formula: '',
            textFeedBack: '',
            time: 180,
            domains: false,
            definedVariables: false,
        };
    },

    showQuestion: function (i) {
        const num = Math.max(0, Math.min(i, $exeDevice.questions.length - 1));
        const p = $exeDevice.questions[num] || {};

        p.definedVariables =
            typeof p.definedVariables == 'undefined'
                ? false
                : p.definedVariables;
        p.domains = typeof p.domains == 'undefined' ? false : p.domains;

        $('#eCQmin').val(p.min);
        $('#eCQmax').val(p.max);
        $('#eCQTime').val(p.time);
        $('#eCQdecimals').val(p.decimals);
        $('#eCQformula').val(p.formula);

        $exeDevice.domains = Object.fromEntries(
            (p.domains || []).map(({ name, value }) => [name, value])
        );
        $exeDevice.updateVariables();
        $('#eCQDefinidedVariables').prop('checked', p.definedVariables);

        if (p.definedVariables && p.domains) {
            $('#eQCVariablesContainer').show();
            $('#eCQAleaContainer').hide();
        } else {
            $('#eQCVariablesContainer').hide();
            $('#eCQAleaContainer').show();
        }

        if (tinyMCE.get('eCQwording')) {
            tinyMCE.get('eCQwording').setContent(p.wording);
        } else {
            $('#eCQwording').val(p.wording);
        }

        if (tinyMCE.get('eCQfeedbackQuestion')) {
            tinyMCE.get('eCQfeedbackQuestion').setContent(p.textFeedBack);
        } else {
            $('#eCQfeedbackQuestion').val(p.textFeedBack);
        }

        $('#eCQNumQuestions').text($exeDevice.questions.length);
        $('#eCQNumberQuestion').val($exeDevice.active + 1);
        $('#eCQfeedbackQuestionDiv').hide();
        if (p.textFeedBack.length > 0) {
            $('#eCQfeedbackQuestionDiv').show();
        }
    },

    clearTags(text) {
        return text.replace(/\\"/g, '"');
    },

    updateVariables: function () {
        $('#eQCVariablesContainer').empty();
        const formula = $('#eCQformula').val(),
            matches = formula.match(/{(.*?)}/g);
        if (!matches) return;
        let addedVariables = {};
        $.each(matches, function (index, variable) {
            variable = variable.replace(/[{}]/g, '');
            if (!addedVariables[variable]) {
                let variableDiv = $("<div class='MTOE-VariableDiv' />"),
                    label = $("<label class='MTOE-VariableName' />").text(
                        variable
                    ),
                    valuesInput = $(
                        "<input type='text' class='MTOE-ValuesInput' placeholder='-9 - 9, !0, 12' />"
                    ).val($exeDevice.domains[variable]);
                variableDiv.append(label).append(valuesInput);
                $('#eQCVariablesContainer').append(variableDiv);
                addedVariables[variable] = true;
            }
        });
    },
    validateIntervals: function (domain) {
        const allowedCharactersRegex = /^[0-9\s\-!.]+$/;
        let dm = domain.replace(/\s+/g, ' ').trim();
        if (!allowedCharactersRegex.test(dm)) {
            return false;
        }
        const formatRegex = /^(!?-?\d+(?:\.\d+)?)(\s+-\s+-?\d+(?:\.\d+)?)?$/;
        let isValid = formatRegex.test(dm);
        if (isValid && dm.includes(' - ')) {
            // The first one may be excluding them: !1 - 3
            let [start, end] = dm.replace('!', '').split(' - ').map(Number);
            isValid = start <= end;
        }
        return isValid;
    },

    validateIntervalsWithHash: function (domain) {
        const regex =
            /^!?-?\d+(?:\.\d+)?\s+-\s*-?\d+(?:\.\d+)?\s*#\s*\d+(?:\.\d+)?$/;
        let dm = domain.replace(/\s+/g, ' ').trim();
        if (!regex.test(dm)) {
            return false;
        }
        if (!dm.includes(' - ')) {
            return false;
        }
        let [interval, hashNumber] = domain.replace('!', '').split('#');
        let [start, end] = interval
            .split(' - ')
            .map((str) => Number(str.trim()));
        let hashNum = Number(hashNumber.trim());
        return start < end && hashNum > 0;
    },

    areVariablesValid: function () {
        let variables = [],
            isValid = true;
        $('.MTOE-VariableDiv').each(function () {
            if (!isValid) return false;
            const valname = $(this)
                .find('label.MTOE-VariableName')
                .eq(0)
                .text()
                .trim();
            let value = $(this)
                .find('input.MTOE-ValuesInput')
                .eq(0)
                .val()
                .trim();
            value = value.replace(/\s+/g, ' ').trim();
            const elements = value.split(',');
            for (const el of elements) {
                const trimmedEl = el.trim();
                if (
                    !$exeDevice.validateIntervals(trimmedEl) &&
                    !$exeDevice.validateIntervalsWithHash(trimmedEl)
                ) {
                    isValid = false;
                    break;
                }
            }
            if (!isValid) return false;
            variables.push({
                name: valname,
                value: value,
            });
        });
        return isValid ? variables : false;
    },

    addQuestion: function () {
        if ($exeDevice.validateQuestion() != false) {
            $exeDevice.clearQuestion();
            $exeDevice.questions.push($exeDevice.getCuestionDefault());
            $exeDevice.active = $exeDevice.questions.length - 1;
            $('#eCQNumberQuestion').val($exeDevice.questions.length);
            $exeDevice.typeEdit = -1;
            $('#eCQPaste').hide();
            $('#eCQNumQuestions').text($exeDevice.questions.length);
            $('#eCQNumberQuestion').val($exeDevice.active + 1);
            $exeDevice.updateQuestionsNumber();
            $('#eQCVariablesContainer').empty();
        }
    },

    removeQuestion: function () {
        if ($exeDevice.questions.length < 2) {
            $exeDevice.showMessage($exeDevice.msgs.msgEOneQuestion);
        } else {
            $exeDevice.questions.splice($exeDevice.active, 1);
            if ($exeDevice.active >= $exeDevice.questions.length - 1) {
                $exeDevice.active = $exeDevice.questions.length - 1;
            }
            $exeDevice.showQuestion($exeDevice.active);
            $exeDevice.typeEdit = -1;
            $('#eCQPaste').hide();
            $('#eCQNumQuestions').text($exeDevice.questions.length);
            $('#eCQNumberQuestion').val($exeDevice.active + 1);
            $exeDevice.updateQuestionsNumber();
        }
    },

    copyQuestion: function () {
        if ($exeDevice.validateQuestion()) {
            $exeDevice.typeEdit = 0;
            $exeDevice.clipBoard = JSON.parse(
                JSON.stringify($exeDevice.questions[$exeDevice.active])
            );
            $('#eCQPaste').show();
        }
    },

    cutQuestion: function () {
        if ($exeDevice.validateQuestion()) {
            $exeDevice.numberCutCuestion = $exeDevice.active;
            $exeDevice.typeEdit = 1;
            $('#eCQPaste').show();
        }
    },

    pasteQuestion: function () {
        // It shows another question, so the changes in this one are kept first.
        if (!$exeDevice.validateQuestion()) return;
        if ($exeDevice.typeEdit == 0) {
            $exeDevice.active++;
            $exeDevice.questions.splice(
                $exeDevice.active,
                0,
                $exeDevice.clipBoard
            );
            $exeDevice.showQuestion($exeDevice.active);
            $exeDevice.updateQuestionsNumber();
        } else if ($exeDevice.typeEdit == 1) {
            $('#eCQPaste').hide();
            $exeDevice.typeEdit = -1;
            $exeDevices.iDevice.gamification.helpers.arrayMove(
                $exeDevice.questions,
                $exeDevice.numberCutCuestion,
                $exeDevice.active
            );
            $exeDevice.showQuestion($exeDevice.active);
            $('#eCQNumQuestions').text($exeDevice.questions.length);
            $('#eCQNumberQuestion').val($exeDevice.active + 1);
            $exeDevice.updateQuestionsNumber();
        }
    },
    nextQuestion: function () {
        if (
            $exeDevice.validateQuestion() &&
            $exeDevice.active < $exeDevice.questions.length - 1
        ) {
            $exeDevice.active++;
            $exeDevice.showQuestion($exeDevice.active);
        }
    },

    lastQuestion: function () {
        if (
            $exeDevice.validateQuestion() &&
            $exeDevice.active < $exeDevice.questions.length - 1
        ) {
            $exeDevice.active = $exeDevice.questions.length - 1;
            $exeDevice.showQuestion($exeDevice.active);
        }
    },

    previousQuestion: function () {
        if ($exeDevice.validateQuestion() && $exeDevice.active > 0) {
            $exeDevice.active--;
            $exeDevice.showQuestion($exeDevice.active);
        }
    },

    firstQuestion: function () {
        if ($exeDevice.validateQuestion() && $exeDevice.active > 0) {
            $exeDevice.active = 0;
            $exeDevice.showQuestion($exeDevice.active);
        }
    },

    clearQuestion: function () {
        $('#eCQmin').val('1');
        $('#eCQmax').val('10');
        $('#eCQdecimals').val('0');
        $('#eCQTime').val('180');
        $('#eCQformula').val('');
        $exeDevice.domains = {};
        tinyMCE.get('eCQwording').setContent('');
        tinyMCE.get('eCQfeedbackQuestion').setContent('');
    },
    updateQuestionsNumber: function () {
        let percentaje = parseInt(
            $exeDevice.removeTags($('#eCQPercentajeQuestions').val()),
            10
        );
        if (isNaN(percentaje)) return;

        percentaje = Math.max(1, Math.min(percentaje, 100));
        // The first question of a new activity is not in the list until it is checked.
        const totalQuestions = Math.max(1, $exeDevice.questions.length),
            num = Math.max(1, Math.round((percentaje * totalQuestions) / 100));
        $('#eCQNumeroPercentaje').text(num + '/' + totalQuestions);
    },

    removeTags: function (str) {
        const wrapper = $('<div></div>');
        wrapper.html(str);
        return wrapper.text();
    },

    validateQuestion: function () {
        let message = '';
        const p = {},
            msgFormula = _(
                'The formula is not correct. Use one letter for each variable, * to multiply, ** for powers and a point for decimals, as in 2*{a}**2+0.5'
            );

        p.min = parseInt($('#eCQmin').val());
        p.max = parseInt($('#eCQmax').val());
        p.decimals = parseInt($('#eCQdecimals').val());
        p.time = parseInt($('#eCQTime').val());
        p.definedVariables = $('#eCQDefinidedVariables').is(':checked');

        if (tinyMCE.get('eCQwording')) {
            p.wording = tinyMCE.get('eCQwording').getContent();
        } else {
            p.wording = $('#eCQwording').val();
        }

        if (tinyMCE.get('eCQfeedbackQuestion')) {
            p.textFeedBack = tinyMCE.get('eCQfeedbackQuestion').getContent();
        } else {
            p.textFeedBack = $('#eCQfeedbackQuestion').val();
        }

        p.formula = $('#eCQformula').val();

        if (!p.definedVariables && (isNaN(p.min) || isNaN(p.max))) {
            message = _('Only the Feedback is optional');
        } else if (p.formula.trim().length == 0) {
            message = _('Only the Feedback is optional');
        } else if (p.wording.trim().length == 0) {
            message = _('Please write the question text');
        } else if (!$exeDevice.isFormulaCorrect(p.formula, p.wording)) {
            message = msgFormula;
        } else {
            const inWording = $exeDevice.getVariables(p.wording),
                // Each answer of the formula: {a}+{b}|{a}-{b}
                inAnswers = p.formula.split('|').map($exeDevice.getVariables);
            if (inAnswers.some((variables) => variables != inWording)) {
                message = _(
                    'The question text and the formula should have the same variables'
                );
            }
        }

        p.domains = $exeDevice.areVariablesValid();
        if (
            p.definedVariables &&
            (p.domains === false ||
                // All its numbers are excluded: 1 - 3, !1 - 5
                p.domains.some(
                    ({ value }) => !$exeDevice.getDomainNumbers(value).length
                ))
        ) {
            message = _('The domain of at least one variable is not correct');
        }
        if (message.length == 0 && !$exeDevice.drawProblem(p).hasSolution) {
            message = $exeDevice.canWorkOut(p.formula)
                ? _('The formula has no solution with these numbers')
                : msgFormula;
        }
        if (message.length == 0) {
            $exeDevice.questions[$exeDevice.active] = Object.assign({}, p);
            message = true;
        } else {
            $exeDevice.showMessage(message);
            message = false;
        }
        return message;
    },

    // Whether the formula gives what it seems to say. In JavaScript, 3^2 is
    // not a power. A number takes the place of its variable, so 2{a} is 23
    // when a is 3: right only if the question shows it.
    isFormulaCorrect: function (formula, wording) {
        const text = wording.replace(/<[^>]*>/g, ''),
            joined = formula.match(/(\d|\)|\{[a-zA-z]\})\{[a-zA-z]\}/g) || [],
            numbers = formula.replace(/\{[a-zA-z]\}/g, '1');
        return (
            !/\^|\{\s*[\p{L}\d_]+\s*\}/u.test(numbers) &&
            joined.every((pair) => text.includes(pair)) &&
            !numbers.split('|').some($exeDevice.hasDecimalComma)
        );
    },

    // Whether an answer has a comma for its decimals. In JavaScript, a comma
    // only separates the numbers of a list or a function: 2*(0,5) is 10, and
    // Math.sqrt(0,25) is the square root of 0.
    hasDecimalComma: function (answer) {
        // How many numbers fit in each open parenthesis. Outside them, one.
        const fit = [1],
            marks = /([)\]]|[\w.]*)\s*\(|[[{]|[)\]}]|(\d?)\s*,(?=\s*(\d?))/g;
        for (const [mark, name, before, after] of answer.matchAll(marks)) {
            if (mark.endsWith('(')) {
                let numbers = name ? Infinity : 1;
                // It closes one and opens another: ((x,y)=>x*y)(2,3)
                if (/[)\]]/.test(name)) fit.pop();
                if (/^Math\.(?!max|min|hypot)/.test(name)) {
                    numbers = Math[name.slice(5)]?.length ?? Infinity;
                }
                fit.push(numbers);
            } else if (/[[{]/.test(mark)) {
                fit.push(Infinity);
            } else if (!mark.endsWith(',')) {
                fit.pop();
            } else if (
                --fit[fit.length - 1] < 1 &&
                (fit.length == 1 || (before && after))
            ) {
                return true;
            }
        }
        return false;
    },

    // Whether the formula can be worked out, even without a solution: 1/0
    canWorkOut: function (formula) {
        return formula
            .replace(/\{[a-zA-z]\}/g, '1')
            .split('|')
            .every((answer) => {
                try {
                    return (0, eval)(answer) !== undefined;
                } catch (e) {
                    return false;
                }
            });
    },

    // Numbers for the variables of a question, and the solution with them. Some
    // leave the formula without one, as in 4/(4-4) or Math.sqrt(1-5), so others
    // are drawn. There is a limit because it may not have one with any of them.
    // The editor and the activity have the same code for this.
    drawProblem: function (question) {
        const names = [...new Set(question.formula.match(/\{[a-zA-z]\}/g))],
            // Only once: a domain may have many numbers.
            domains = names.map((name) => {
                if (!question.definedVariables) return null;
                const domain = (question.domains || []).find(
                    (variable) => `{${variable.name}}` == name
                );
                return this.getDomainNumbers(domain ? domain.value : '1');
            }),
            numbers = {};
        let solutions,
            draws = 0;
        do {
            names.forEach((name, i) => {
                if (!domains[i]) {
                    numbers[name] = this.getRandomNo(
                        question.min,
                        question.max,
                        question.decimals
                    );
                } else {
                    const position = Math.random() * domains[i].length;
                    numbers[name] = domains[i][Math.floor(position)] ?? 1;
                }
            });
            solutions = this.replaceInFormula(question.formula, numbers)
                .split('|')
                .map((answer) => {
                    let solution = NaN;
                    try {
                        solution = eval(answer) * 1.0;
                    } catch (e) {
                        // The formula is not correct, so it has no solution.
                    }
                    return isFinite(solution)
                        ? parseFloat(solution.toFixed(2))
                        : NaN;
                });
        } while (solutions.some(isNaN) && ++draws < 10000);

        return {
            numbers,
            solution: solutions.join('|'),
            hasSolution: !solutions.some(isNaN),
        };
    },

    // A negative number goes in parentheses at the start or after an operator:
    // (-3)**2, 5-(-3000). It does not when its sign is the operator, as in
    // {a}{b}. The @ only marks where those numbers start.
    replaceInFormula: function (formula, numbers) {
        return formula
            .replace(/\{[a-zA-z]\}/g, (name) =>
                numbers[name] < 0 ? `@${numbers[name]}` : numbers[name]
            )
            .replace(
                /((?:^|[-+*\/%(,|<>=?:&![])\s*)@(-[\d.]+(?:e[-+]\d+)?)(?![\w.])/g,
                '$1($2)'
            )
            .replace(/@/g, '');
    },

    // The numbers of a domain, such as "-9 - 9, !0, 12" or "0 - 1 # 0.25".
    getDomainNumbers: function (domain) {
        const LONGEST = 100000,
            places = (number) => (number.split('.')[1] || '').length,
            numberAt = ({ start, step, decimals }, i) =>
                Number((start + i * step).toFixed(decimals)),
            isIn = (number, range) =>
                number >= range.start &&
                number <= range.end &&
                number ==
                    numberAt(
                        range,
                        Math.round((number - range.start) / range.step)
                    ),
            ranges = domain.split(',').map((text) => {
                const [limits, by = ''] = text
                        .replace('!', '')
                        .split('#')
                        .map((part) => part.trim()),
                    [from, to = from] = limits
                        .split(' - ')
                        .map((limit) => limit.trim()),
                    start = Number(from),
                    end = Number(to),
                    isWhole =
                        !by && Number.isInteger(start) && Number.isInteger(end),
                    decimals = isWhole
                        ? 0
                        : Math.max(places(from), places(to), places(by)),
                    step = by ? Number(by) : 1 / Math.pow(10, decimals);
                return { text, start, end, step, decimals };
            }),
            excluded = ranges.filter(({ text }) => text.includes('!')),
            numbers = new Set();

        for (const range of ranges) {
            if (excluded.includes(range)) continue;
            // The steps are counted. Adding them up is not exact, and with huge
            // numbers the sum does not even grow.
            const { start, end, step } = range,
                total = Math.round((end - start) / step) + 1;
            for (let i = 0; i < Math.min(total, LONGEST); i++) {
                // Listing a longer range would take too long: any will do.
                const number = numberAt(
                    range,
                    total > LONGEST ? Math.floor(Math.random() * total) : i
                );
                if (
                    number <= end &&
                    !excluded.some((other) => isIn(number, other))
                ) {
                    numbers.add(number);
                }
            }
        }
        return [...numbers];
    },

    getRandomNo: function (from, to, decimals) {
        const min = Math.min(from, to),
            max = Math.max(from, to);
        if (decimals != 0)
            return parseFloat(
                (Math.random() * (max - min) + min).toFixed(decimals)
            );
        else return Math.floor(Math.random() * (max - min + 1)) + min;
    },

    // The different variables of a text, in order, to compare them: {a},{b}
    getVariables: function (text) {
        return [...new Set(text.match(/\{[a-zA-z]\}/g))].sort().join();
    },

    getIdeviceID: function () {
        const ideviceid =
            $('#gameQEIdeviceForm')
                .closest(`div.idevice_node.${$exeDevice.classIdevice}`)
                .attr('id') || '';

        return ideviceid;
    },

    validateData: function () {
        const clear = $exeDevice.removeTags,
            showMinimize = $('#eCQShowMinimize').is(':checked'),
            optionsRamdon = $('#eCQOptionsRamdon').is(':checked'),
            showSolution = $('#eCQShowSolution').is(':checked'),
            modeBoard = $('#eCQModeBoard').is(':checked'),
            timeShowSolution = parseInt(clear($('#eCQTimeShowSolution').val())),
            itinerary =
                $exeDevicesEdition.iDevice.gamification.itinerary.getValues(),
            feedBack = $('#eCQHasFeedBack').is(':checked'),
            percentajeFB = parseInt(clear($('#eCQPercentajeFB').val())),
            percentajeQuestions = parseInt(
                clear($('#eCQPercentajeQuestions').val())
            ),
            errorAbsolute = parseFloat(
                clear($('#eCQPercentajeAbsolute').val())
            ),
            errorRelative = parseFloat(
                clear($('#eCQPercentajeRelative').val())
            ),
            progressBar =
                $exeDevicesEdition.iDevice.gamification.progressBar.getValues(),
            passScore =
                $exeDevicesEdition.iDevice.gamification.passScore.getValues(),
            id = $exeDevice.getIdeviceID();

        let errorType = 0;

        if (!itinerary) return;
        if (!progressBar) return false;

        if ($('#eCQRelative').is(':checked')) {
            errorType = 1;
        } else if ($('#eCQAbsolute').is(':checked')) {
            errorType = 2;
        }

        let textFeedBack = '';
        if (tinyMCE.get('eCQFeedBackEditor')) {
            textFeedBack = tinyMCE.get('eCQFeedBackEditor').getContent();
        } else {
            textFeedBack = S('#eCQFeedBackEditor').val();
        }

        let textAfter = '';
        if (tinyMCE.get('eXeIdeviceTextAfter')) {
            textAfter = tinyMCE.get('eXeIdeviceTextAfter').getContent();
        } else {
            textAfter = S('#eXeIdeviceTextAfter').val();
        }

        let instructions = '';
        if (tinyMCE.get('eXeGameInstructions')) {
            instructions = tinyMCE.get('eXeGameInstructions').getContent();
        } else {
            instructions = S('#eXeGameInstructions').val();
        }

        if (showSolution && timeShowSolution.length == 0) {
            eXe.app.alert($exeDevice.msgs.msgEProvideTimeSolution);
            return false;
        }

        if (feedBack && textFeedBack.trim().length == 0) {
            eXe.app.alert($exeDevice.msgs.msgProvideFB);
            return false;
        }

        const questions = $exeDevice.questions;
        if (questions.length == 0) {
            eXe.app.alert($exeDevice.msgs.msgEOneQuestion);
            return false;
        }
        const scorm = $exeDevicesEdition.iDevice.gamification.scorm.getValues();
        return {
            typeGame: 'MathProblems',
            instruccions: instructions,
            showMinimize: showMinimize,
            optionsRamdon: optionsRamdon,
            showSolution: showSolution,
            timeShowSolution: timeShowSolution,
            itinerary: itinerary,
            percentajeQuestions: percentajeQuestions,
            modeBoard: modeBoard,
            questions: questions,
            feedBack: feedBack,
            textFeedBack: textFeedBack,
            percentajeFB: percentajeFB,
            scorm: scorm,
            isScorm: scorm.isScorm,
            textButtonScorm: scorm.textButtonScorm,
            repeatActivity: scorm.repeatActivity,
            weighted: scorm.weighted,
            textAfter: textAfter,
            version: $exeDevice.version,
            errorAbsolute: errorAbsolute,
            errorRelative: errorRelative,
            errorType: errorType,
            evaluation: progressBar.evaluation,
            evaluationID: progressBar.evaluationID,
            passScoreMode: passScore.passScoreMode,
            passScoreCustom: passScore.passScoreCustom,
            id: id,
        };
    },
    onlyNumbers: function (e) {
        let str = e.value;
        const lastCharacter = str.slice(-1);
        // A minus sign can only be the first one: -5
        if (str != '-' && isNaN(parseFloat(lastCharacter))) {
            e.value = str.substring(0, str.length - 1);
        }
    },

    setDecimalsInResults: function (v) {
        if (v == 0) $('#eCQdecimalsInResults').prop('disabled', false);
        else
            $('#eCQdecimalsInResults')
                .prop('checked', true)
                .attr('disabled', 'disabled');
    },

    enableForm: function () {
        $exeDevice.loadPreviousValues();
        $exeDevice.addEvents();
    },

    loadPreviousValues: function () {
        const originalHTML = this.idevicePreviousData;

        $exeDevice.updateVariables();

        $('#eQCVariablesContainer').hide();
        if (originalHTML && Object.keys(originalHTML).length > 0) {
            let wrapper = $('<div></div>');
            wrapper.html(originalHTML);
            const json = $('.mathproblems-DataGame', wrapper).text(),
                $wordings = $('.mathproblems-LinkWordings', wrapper),
                $feeebacks = $('.mapa-LinkFeedBacks', wrapper),
                djson = $exeDevices.iDevice.gamification.helpers.decrypt(json),
                dataGame =
                    $exeDevices.iDevice.gamification.helpers.isJsonString(
                        djson
                    );

            $exeDevice.questions = dataGame.questions;
            $exeDevice.active = 0;

            if (dataGame.version == 1) {
                for (let i = 0; i < dataGame.questions.length; i++) {
                    dataGame.questions[i].time =
                        dataGame.questions[i].time * 60;
                }
            }

            $exeDevice.setTexts(dataGame.questions, $wordings, $feeebacks);
            $exeDevicesEdition.iDevice.gamification.common.setLanguageTabValues(
                dataGame.msgs
            );
            $exeDevice.updateFieldGame(dataGame);

            const instructions = $('.mathproblems-instructions', wrapper);
            if (instructions.length == 1)
                $('#eXeGameInstructions').val(instructions.html());

            const textAfter = $('.mathproblems-extra-content', wrapper);
            if (textAfter.length == 1)
                $('#eXeIdeviceTextAfter').val(textAfter.html());

            const textFeedBack = $('.mathproblems-feedback-game', wrapper);
            if (textFeedBack.length == 1)
                $('#eCQFeedBackEditor').val(textFeedBack.html());

            $exeDevice.showQuestion(0);
        }
    },
    saveTexts: function (pts) {
        let medias = {
            wordings: '',
            feedbacks: '',
        };
        for (let i = 0; i < pts.length; i++) {
            let p = pts[i];
            if (typeof p.wording != 'undefined') {
                let w = $exeDevice.clearTags(p.wording);
                medias.wordings +=
                    '<div class="js-hidden mathproblems-LinkWordings" data-id="' +
                    i +
                    '">' +
                    w +
                    '</div>';
            }
            if (
                typeof p.textFeedBack != 'undefined' &&
                p.textFeedBack.length > 0
            ) {
                medias.feedbacks +=
                    '<div class="js-hidden mathproblems-LinkFeedBacks" data-id="' +
                    i +
                    '">' +
                    $exeDevice.clearTags(p.textFeedBack) +
                    '</div>';
            }
        }
        return medias;
    },

    setTexts: function (questions, $wordings, $feedbacks) {
        for (let i = 0; i < questions.length; i++) {
            let p = questions[i];
            if (p.wording != 'undefined' && p.wording.length > 0) {
                $exeDevice.setWording(p, $wordings, i);
            }
            if (p.textFeedBack != 'undefined' && p.textFeedBack.length > 0) {
                $exeDevice.setFeedBack(p, $feedbacks, i);
            }
        }
    },

    setWording: function (p, $wordings, number) {
        $wordings.each(function () {
            let id = parseInt($(this).data('id'));
            if (id == number) {
                p.wording = $exeDevice.clearTags($(this).html());
                return;
            }
        });
    },

    setFeedBack: function (p, $feedbacks, number) {
        $feedbacks.each(function () {
            const id = parseInt($(this).data('id'));
            if (id == number) {
                p.textFeedBack = $exeDevice.clearTags($(this).html());
                return;
            }
        });
    },

    save: function () {
        if (!$exeDevice.validateQuestion()) return false;

        const dataGame = $exeDevice.validateData();
        if (!dataGame) return false;

        const fields = this.ci18n,
            i18n = fields;
        for (let i in fields) {
            let fVal = $('#ci18n_' + i).val();
            if (fVal != '') i18n[i] = fVal;
        }

        dataGame.msgs = i18n;
        let medias = $exeDevice.saveTexts(dataGame.questions);
        medias = medias.wordings + medias.feedbacks;

        let json = JSON.stringify(dataGame),
            divContent = '',
            textFeedBack = tinyMCE.get('eCQFeedBackEditor').getContent(),
            instructions = tinyMCE.get('eXeGameInstructions').getContent(),
            textAfter = tinyMCE.get('eXeIdeviceTextAfter').getContent();

        json = $exeDevices.iDevice.gamification.helpers.encrypt(json);

        if (instructions != '')
            divContent =
                '<div class="mathproblems-instructions mathproblems-instructions">' +
                instructions +
                '</div>';

        let html = '<div class="mathproblems-IDevice">';
        html += `<div class="game-evaluation-ids js-hidden" data-id="${$exeDevice.getIdeviceID()}" data-evaluationb="${dataGame.evaluation}" data-evaluationid="${dataGame.evaluationID}"></div>`;
        html +=
            '<div class="mathproblems-feedback-game js-hidden">' +
            textFeedBack +
            '</div>';
        html += divContent;
        html +=
            '<div class="mathproblems-DataGame js-hidden">' + json + '</div>';
        html += medias;
        if (textAfter != '') {
            html +=
                '<div class="mathproblems-extra-content">' +
                textAfter +
                '</div>';
        }

        html +=
            '<div class="mathproblems-bns js-hidden">' +
            $exeDevice.msgs.msgNoSuportBrowser +
            '</div>';
        html += '</div>';
        return html;
    },

    showMessage: function (msg) {
        eXe.app.alert(msg);
    },

    addEvents: function () {
        const lifecycle = this.$lifecycle;
        if (
            window.File &&
            window.FileReader &&
            window.FileList &&
            window.Blob
        ) {
            $('#eXeGameExportImport').show();
            $('#eXeGameImportGame').on('change', function (e) {
                let file = e.target.files[0];
                if (!file) {
                    return;
                }
                const reader = new FileReader();
                lifecycle.ownFileReader(reader);
                reader.onload = lifecycle.bind(function (e) {
                    this.importGame(e.target.result);
                });
                reader.readAsText(file);
            });
            $('#eXeGameExportQuestions').on('click', function () {
                $exeDevice.exportGame();
            });
        } else {
            $('#eXeGameExportImport').hide();
        }

        $('#eCQTime').on('keyup', function () {
            let v = this.value;
            v = v.replace(/\D/g, '');
            v = v.substring(0, 4);
            this.value = v;
        });

        $('#eCQTime').on('focusout', function () {
            this.value = this.value.trim() == '' ? 1 : this.value;
            this.value = this.value > 3600 ? 3600 : this.value;
            this.value = this.value < 1 ? 1 : this.value;
        });

        $('#eCQPaste').hide();
        $('#eCQAdd').on('click', function (e) {
            e.preventDefault();
            $exeDevice.addQuestion();
        });

        $('#eCQFirst').on('click', function (e) {
            e.preventDefault();
            $exeDevice.firstQuestion();
        });

        $('#eCQPrevious').on('click', function (e) {
            e.preventDefault();
            $exeDevice.previousQuestion();
        });

        $('#eCQNext').on('click', function (e) {
            e.preventDefault();
            $exeDevice.nextQuestion();
        });

        $('#eCQLast').on('click', function (e) {
            e.preventDefault();
            $exeDevice.lastQuestion();
        });

        $('#eCQDelete').on('click', function (e) {
            e.preventDefault();
            $exeDevice.removeQuestion();
        });

        $('#eCQCopy').on('click', function (e) {
            e.preventDefault();
            $exeDevice.copyQuestion();
        });

        $('#eCQCut').on('click', function (e) {
            e.preventDefault();
            $exeDevice.cutQuestion();
        });

        $('#eCQPaste').on('click', function (e) {
            e.preventDefault();
            $exeDevice.pasteQuestion();
        });

        $('#eCQPercentajeQuestions').on('keyup', function () {
            let v = this.value;
            v = v.replace(/\D/g, '');
            v = v.substring(0, 3);
            this.value = v;
            if (this.value > 0 && this.value < 101) {
                $exeDevice.updateQuestionsNumber();
            }
        });

        $('#eCQPercentajeQuestions').on('click', function () {
            $exeDevice.updateQuestionsNumber();
        });

        $('#eCQPercentajeQuestions').on('focusout', function () {
            this.value = this.value.trim() == '' ? 100 : this.value;
            this.value = this.value > 100 ? 100 : this.value;
            this.value = this.value < 1 ? 1 : this.value;
            $exeDevice.updateQuestionsNumber();
        });

        $('#eCQNumberQuestion').on('keyup', function (e) {
            if (e.keyCode != 13) return;
            const num = parseInt($(this).val());
            if (num > 0 && $exeDevice.validateQuestion()) {
                $exeDevice.active =
                    Math.min(num, $exeDevice.questions.length) - 1;
                $exeDevice.showQuestion($exeDevice.active);
            } else {
                $(this).val($exeDevice.active + 1);
            }
        });

        $('#eCQPercentajeError').on('keyup', function () {
            let v = this.value;
            v = v.replace(/\D/g, '');
            v = v.substring(0, 2);
            this.value = v;
        });

        $('#eCQPercentajeError').on('focusout', function () {
            this.value = this.value.trim() == '' ? 0 : this.value;
            this.value = this.value > 99 ? 99 : this.value;
            this.value = this.value < 0 ? 0 : this.value;
        });

        $('#eCQfeedbackLink').on('click', function (e) {
            e.preventDefault();
            $('#eCQfeedbackQuestionDiv').fadeToggle();
        });
        $('#eCQHasFeedBack').on('change', function () {
            const marcado = $(this).is(':checked');
            if (marcado) {
                $('#eCQFeedbackP').slideDown();
            } else {
                $('#eCQFeedbackP').slideUp();
            }
            $('#eCQPercentajeFB').prop('disabled', !marcado);
        });

        $('#eCQRelative').on('change', function () {
            const type = $(this).is(':checked') ? 1 : 0;
            $exeDevice.setErrorType(type);
        });

        $('#eCQAbsolute').on('change', function () {
            const type = $(this).is(':checked') ? 2 : 0;
            $exeDevice.setErrorType(type);
        });

        $('#eCQPercentajeRelative').on('keypress', function (evt) {
            const ASCIICode = evt.which ? evt.which : evt.keyCode;
            if (
                ASCIICode != 0o54 &&
                ASCIICode != 0o56 &&
                ASCIICode > 31 &&
                (ASCIICode < 48 || ASCIICode > 57)
            )
                return false;
            return true;
        });

        $('#eCQPercentajeRelative').on('focusout', function () {
            this.value = this.value.trim() == '' ? 0 : this.value;
            this.value = this.value > 1 ? 1 : this.value;
            this.value = this.value < 0 ? 0 : this.value;
        });

        $('#eCQPercentajeAbsolute').on('keypress', function (evt) {
            const ASCIICode = evt.which ? evt.which : evt.keyCode;
            if (
                ASCIICode != 0o54 &&
                ASCIICode != 0o56 &&
                ASCIICode > 31 &&
                (ASCIICode < 48 || ASCIICode > 57)
            )
                return false;
            return true;
        });

        $('#eCQPercentajeAbsolute').on('focusout', function () {
            this.value = this.value.trim() == '' ? 0 : this.value;
            this.value = this.value > 100 ? 100 : this.value;
            this.value = this.value < 0 ? 0 : this.value;
        });

        $exeDevicesEdition.iDevice.gamification.progressBar.addEvents();

        $exeDevicesEdition.iDevice.gamification.passScore.addEvents();

        $('#eQCVariablesContainer').on(
            'input',
            '.MTOE-ValuesInput',
            function () {
                const valorInicial = $(this).val();
                const valorFiltrado = valorInicial.replace(
                    /[^0-9,#!\-. ]/g,
                    ''
                );
                if (valorFiltrado !== valorInicial) {
                    $(this).val(valorFiltrado);
                }
                // These boxes are drawn again with each change in the formula.
                $exeDevice.domains[$(this).prev().text()] = valorFiltrado;
            }
        );

        $('#eCQDefinidedVariables').change(function () {
            if ($(this).is(':checked')) {
                $('#eQCVariablesContainer').show();
                $('#eCQAleaContainer').hide();
            } else {
                $('#eQCVariablesContainer').hide();
                $('#eCQAleaContainer').show();
            }
        });

        lifecycle.on(document, 'input', '#eCQformula', this.updateVariables);

        $exeDevicesEdition.iDevice.gamification.itinerary.addEvents();

        //eX3 3.0 Dismissible messages
        $('.exe-block-dismissible .exe-block-close').click(function () {
            $(this).parent().fadeOut();
            return false;
        });
    },

    setErrorType: function (type) {
        $('#eCQAbsolute').prop('checked', false);
        $('#eCQRelative').prop('checked', false);
        $('#eCQPercentajeAbsolute').hide();
        $('#eCQPercentajeRelative').hide();
        if (type == 1) {
            $('#eCQRelative').prop('checked', true);
            $('#eCQPercentajeRelative').show();
        } else if (type == 2) {
            $('#eCQAbsolute').prop('checked', true);
            $('#eCQPercentajeAbsolute').show();
        }
    },

    onlyNumberKey: function (evt) {
        const ASCIICode = evt.which ? evt.which : evt.keyCode;
        if (
            ASCIICode != 0o54 &&
            ASCIICode != 0o56 &&
            ASCIICode > 31 &&
            (ASCIICode < 48 || ASCIICode > 57)
        )
            return false;
        return true;
    },

    updateFieldGame: function (game) {
        $exeDevice.active = 0;
        game.errorType =
            typeof game.errorType == 'undefined' ? 0 : game.errorType;
        game.errorRelative =
            typeof game.errorRelative == 'undefined' ? 0.0 : game.errorRelative;
        game.errorAbsolute =
            typeof game.errorAbsolute == 'undefined' ? 0.0 : game.errorAbsolute;
        game.errorRelative =
            game.version == 1 &&
            typeof game.percentajeError != 'undefined' &&
            game.percentajeError > 0
                ? game.percentajeError / 100
                : game.errorRelative;
        game.errorType =
            game.version == 1 &&
            typeof game.percentajeError != 'undefined' &&
            game.percentajeError > 0
                ? 1
                : game.errorType;
        game.evaluation =
            typeof game.evaluation != 'undefined' ? game.evaluation : false;
        game.evaluationID =
            typeof game.evaluationID != 'undefined' ? game.evaluationID : '';
        game.weighted =
            typeof game.weighted !== 'undefined' ? game.weighted : 100;
        $exeDevice.id = $exeDevice.getIdeviceID();

        $('#eCQShowMinimize').prop('checked', game.showMinimize);
        $('#eCQOptionsRamdon').prop('checked', game.optionsRamdon);
        $('#eCQShowSolution').prop('checked', game.showSolution);
        $('#eCQTimeShowSolution').val(game.timeShowSolution);
        $('#eCQTimeShowSolution').prop('disabled', !game.showSolution);
        $('#eCQHasFeedBack').prop('checked', game.feedBack);
        $('#eCQPercentajeFB').val(game.percentajeFB);
        $('#eCQPercentajeQuestions').val(game.percentajeQuestions);
        $('#eCQPercentajeRelative').val(game.errorRelative);
        $('#eCQPercentajeAbsolute').val(game.errorAbsolute);
        $('#eCQModeBoard').prop('checked', game.modeBoard);
        $('#eCQPercentajeFB').prop('disabled', !game.feedBack);
        $('#eCQHasFeedBack').prop('checked', game.feedBack);
        $exeDevicesEdition.iDevice.gamification.progressBar.setValues({
            evaluation: game.evaluation,
            evaluationID: game.evaluationID,
        });
        $exeDevicesEdition.iDevice.gamification.passScore.setValues({
            passScoreMode: game.passScoreMode,
            passScoreCustom: game.passScoreCustom,
        });

        $exeDevice.setErrorType(game.errorType);
        if (game.feedBack) {
            $('#eCQFeedbackP').slideDown();
        } else {
            $('#eCQFeedbackP').slideUp();
        }

        $exeDevice.questions = game.questions;
        $exeDevicesEdition.iDevice.gamification.itinerary.setValues(
            game.itinerary
        );
        $exeDevice.updateQuestionsNumber();
        $exeDevicesEdition.iDevice.gamification.scorm.setValues(
            game.scorm.isScorm,
            game.scorm.textButtonScorm,
            game.scorm.repeatActivity,
            game.weighted
        );
    },

    exportGame: function () {
        if (!$exeDevice.validateQuestion()) return;

        const dataGame = this.validateData();
        if (!dataGame) return false;

        const newBlob = new Blob([JSON.stringify(dataGame)], {
            type: 'text/plain',
        });
        return $exeDevicesEdition.iDevice.gamification.share.downloadBlob(
            newBlob,
            _('Activity') + '-MathProblems.json',
            'gameQEIdeviceForm'
        );
    },

    importGame: function (content) {
        const game =
            $exeDevices.iDevice.gamification.helpers.isJsonString(content);

        if (!game || typeof game.typeGame == 'undefined') {
            $exeDevice.showMessage($exeDevice.msgs.msgESelectFile);
            return;
        } else if (game.typeGame !== 'MathProblems') {
            $exeDevice.showMessage($exeDevice.msgs.msgESelectFile);
            return;
        }

        game.id = $exeDevice.getIdeviceID();
        $exeDevice.updateFieldGame(game);
        // The question that was cut is not in this game.
        if ($exeDevice.typeEdit == 1) {
            $exeDevice.typeEdit = -1;
            $('#eCQPaste').hide();
        }
        let instructions = game.instructionsExe || game.instructions || '',
            tAfter = game.textAfter || '',
            textFeedBack = game.textFeedBack || '';
        if (tinyMCE.get('eXeGameInstructions')) {
            tinyMCE.get('eXeGameInstructions').setContent(instructions);
        } else {
            $('#eXeGameInstructions').val(instructions);
        }
        if (tinyMCE.get('eCQFeedBackEditor')) {
            tinyMCE.get('eCQFeedBackEditor').setContent(textFeedBack);
        } else {
            $('#eCQFeedBackEditor').val(textFeedBack);
        }
        if (tinyMCE.get('eXeIdeviceTextAfter')) {
            tinyMCE.get('eXeIdeviceTextAfter').setContent(tAfter);
        } else {
            $('#eXeIdeviceTextAfter').val(tAfter);
        }
        //$('.exe-form-tabs li:first-child a').click();
        $exeDevice.showQuestion(0);
    },

    validTime: function (time) {
        const reg = /^(?:(?:([01]?\d|2[0-3]):)?([0-5]?\d):)?([0-5]?\d)$/;
        return time.length == 8 && reg.test(time);
    },
};
