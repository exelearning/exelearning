/* eslint-disable no-undef */
var $exeDevice = {
    // i18n
    // We use eXe's _ function
    name: _('Scrambled list'),

    // Max number of items
    items_no: 15,

    // Min number of items
    items_min: 3,

    iDeviceId: 'sortableListForm',
    ci18n: {},
    ideviceBody: null,
    idevicePreviousData: null,
    idevicePath: '',

    id: null,
    /**
     * eXe idevice engine
     * Idevice api function
     *
     * Initialized idevice and generate edition form
     *
     * @param {Object} idevice
     */
    init: function (element, previousData, path) {
        //** eXeLearning idevice engine data ***************************
        this.ideviceBody = element;
        this.idevicePreviousData = this.normalizePreviousData(
            previousData,
            element
        );
        this.idevicePath = path;
        //**************************************************************
        this.refreshTranslations();
        this.id = $(element).attr('idevice-id');
        this.createForm(this.id);
        this.addEvents();
    },
    refreshTranslations: function () {
        this.ci18n = {
            msgScoreScorm: c_(
                "The score can't be saved because this page is not part of a SCORM package."
            ),
            msgYouScore: c_('Your score'),
            msgEndGameScore: c_(
                'Please start the game before saving your score.'
            ),
            msgScore: c_('Score'),
            msgWeight: c_('Weight'),
            msgYouLastScore: c_('The last score saved is'),
            msgOnlySaveScore: c_('You can only save the score once!'),
            msgOnlySave: c_('You can only save once'),
            msgOnlySaveAuto: c_(
                'Your score will be saved after each question. You can only play once.'
            ),
            msgSaveAuto: c_(
                'Your score will be automatically saved after each question.'
            ),
            msgSeveralScore: c_(
                'You can save the score as many times as you want'
            ),
            msgPlaySeveralTimes: c_(
                'You can do this activity as many times as you want'
            ),
            msgActityComply: c_('You have already done this activity.'),
            msgUncompletedActivity: c_('Incomplete activity'),
            msgSuccessfulActivity: c_('Activity: Passed. Score: %s'),
            msgUnsuccessfulActivity: c_('Activity: Not passed. Score: %s'),
            msgPassScore: c_('Minimum score needed to pass this activity: %s'),
            msgTypeGame: c_('Scrambled list'),
            msgStartGame: c_('Click here to start'),
            msgSubmit: c_('Submit'),
            msgPlayStart: c_('Click here to play'),
            msgTime: c_('Time per question'),
            msgCheck: c_('Check'),
            msgSaveScore: c_('Save score'),
            msgTestFailed: c_("You didn't pass the test. Please try again"),
            msgRetryAttempts: c_(
                'You made %s errors. You have %s attempts left. Do you want to try again?'
            ),
        };
    },

    normalizePreviousData: function (previousData, element) {
        if (previousData && Object.keys(previousData).length > 0) {
            return previousData;
        }
        return this.extractLegacyDataFromHtml(element?.innerHTML || '') || previousData;
    },

    extractLegacyDataFromHtml: function (html) {
        if (!html || !html.includes('exe-sortableList')) return null;

        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;
        const activity = wrapper.querySelector('.exe-sortableList');
        const options = Array.from(
            activity?.querySelectorAll('.exe-sortableList-list > li') || []
        )
            .map((item) => item.innerHTML.trim() || item.textContent.trim())
            .filter((option) => option !== '');
        if (options.length === 0) return null;

        const textAfter =
            activity
                ?.querySelector('.exe-sortableList-textAfter')
                ?.innerHTML.trim() || '';

        return {
            instructions:
                activity
                    ?.querySelector('.exe-sortableList-instructions')
                    ?.innerHTML.trim() || '',
            options,
            buttonText:
                activity
                    ?.querySelector('.exe-sortableList-buttonText')
                    ?.textContent.trim() || c_('Check'),
            rightText:
                activity
                    ?.querySelector('.exe-sortableList-rightText')
                    ?.textContent.trim() || c_('Right!'),
            wrongText:
                activity
                    ?.querySelector('.exe-sortableList-wrongText')
                    ?.textContent.trim() ||
                c_("Sorry, that's incorrect... The right answer is:"),
            textAfter,
            afterElement: textAfter
                ? `<div class="exe-sortableList-textAfter">${textAfter}</div>`
                : '',
        };
    },

    /**
     * eXe idevice engine
     * Idevice api function
     *
     * It returns the HTML to save. Return false if you find any error
     *
     * @return {String}
     */
    /**
     * The content of a rich-text field. Saving can come before TinyMCE has
     * rendered its editor, or even registered it: until then the editor has
     * no container, and its textarea still holds the content it will load,
     * so that is what is read.
     *
     * @param {string} id
     * @return {String}
     */
    readEditor: function (id) {
        const editor = typeof tinyMCE !== 'undefined' ? tinyMCE.get(id) : null;
        if (!editor || !editor.initialized) {
            const textarea = this.ideviceBody.querySelector('#' + id);
            return textarea ? textarea.value : '';
        }
        const content = editor.getContent();
        const container = editor.getContainer();
        if (container) container.classList.toggle('empty', content === '');
        return content;
    },

    save: function () {
        this.instructions = this.readEditor('eXeGameInstructions');

        this.options = [];
        this.counter = 0;
        this.ideviceBody
            .querySelectorAll('#sortableListFormList input')
            .forEach((el) => {
                const val = (el.value || '').trim();
                if (val !== '') {
                    this.options.push(val);
                    this.counter++;
                }
            });

        this.buttonText =
            (this.ideviceBody.querySelector('#sortableListButtonText') || {})
                .value || '';
        this.rightText =
            (this.ideviceBody.querySelector('#sortableListRightText') || {})
                .value || '';
        this.wrongText =
            (this.ideviceBody.querySelector('#sortableListWrongText') || {})
                .value || '';
        const progressBar =
            $exeDevicesEdition.iDevice.gamification.progressBar.getValues();
        if (!progressBar) return false;
        this.evaluationID = progressBar.evaluationID;
        this.evaluation = progressBar.evaluation;
        const passScore =
            $exeDevicesEdition.iDevice.gamification.passScore.getValues();
        this.passScoreMode = passScore.passScoreMode;
        this.passScoreCustom = passScore.passScoreCustom;
        this.showSolutions = !!(
            this.ideviceBody.querySelector('#sortableShowSolutions') || {}
        ).checked;
        this.attemptsNumber = this.getBoundedIntValue(
            this.ideviceBody.querySelector('#sortableAttemptsNumber'),
            1,
            9,
            1
        );

        this.textAfter = this.readEditor('eXeIdeviceTextAfter');
        this.afterElement = this.textAfter
            ? `<div class="exe-sortableList-textAfter">${this.textAfter}</div>`
            : '';

        const base = this.ci18n || {};
        const i18n = { ...base };
        for (const k in base) {
            if (!Object.prototype.hasOwnProperty.call(base, k)) continue;
            const v = $('#ci18n_' + k).val();
            if (typeof v === 'string' && v.trim() !== '') i18n[k] = v;
        }
        this.msgs = i18n;

        return this.checkValues() ? this.dataJson() : false;
    },

    /**
     * Get a JSON with the idevice data
     *
     * @returns string
     */
    dataJson: function () {
        const scorm = $exeDevicesEdition.iDevice.gamification.scorm.getValues();
        this.data = {
            typeGame: 'ScrambledList',
            instructions: this.instructions,
            textAfter: this.textAfter,
            afterElement: this.afterElement,
            options: this.options,
            time: 0,
            buttonText: $exeDevicesEdition.iDevice.common.removeTags(this.buttonText),
            rightText: $exeDevicesEdition.iDevice.common.removeTags(this.rightText),
            wrongText: $exeDevicesEdition.iDevice.common.removeTags(this.wrongText),
            isScorm: scorm.isScorm,
            textButtonScorm: scorm.textButtonScorm,
            repeatActivity: scorm.repeatActivity,
            weighted: scorm.weighted || 100,
            evaluation: this.evaluation,
            evaluationID: this.evaluationID,
            passScoreMode: this.passScoreMode,
            passScoreCustom: this.passScoreCustom,
            main: 'sl' + this.id,
            msgs: this.msgs,
            scorerp: 0,
            idevice: 'idevice_node',
            showSolutions: this.showSolutions,
            attemptsNumber: this.attemptsNumber,
            id: this.id,
        };
        return this.data;
    },

    /**
     * Check if the form values are correct
     *
     * @returns boolean
     */
    checkValues: function () {
        // Check instructiones
        if (this.instructions == '') {
            eXe.app.alert(_('Please write the instructions.'));
            return false;
        }
        // Check options counter
        if (this.counter < this.items_min) {
            eXe.app.alert(_('Add at least 3 elements.'));
            return false;
        }
        // Check button text
        if (this.buttonText == '') {
            eXe.app.alert(_('Please write the button text.'));
            return false;
        }
        // Check right text
        if (this.rightText == '') {
            eXe.app.alert(_('Please write the text to show when right.'));
            return false;
        }
        // Check wrong text
        if (this.wrongText == '') {
            eXe.app.alert(_('Please write the text to show when wrong.'));
            return false;
        }

        if (
            this.evaluation &&
            this.evaluationID &&
            this.evaluationID.length < 5
        ) {
            eXe.app.alert(
                _('The report identifier must have at least 5 characters')
            );
            return false;
        }

        // Check equal options
        let equalOptions = false;
        this.options.forEach((item) => {
            if (this.options.filter((i) => i == item).length > 1) {
                equalOptions = true;
                return false;
            }
        });
        if (equalOptions) {
            eXe.app.alert(_('There cannot be 2 or more identical elements.'));
            return false;
        }

        return true;
    },

    createForm: function (id) {
        const textButtonText = _('Button text');
        const textCorrectAnswer = _('Correct Answer Feedback Overlay');
        const textWrongAnswer_1 = _('Wrong Answer Feedback Overlay');
        const textWrongAnswer_2 = _(
            'The right answer will be shown after this text.'
        );
        const textContentAfter_1 = _('after');
        const textContentAfter_2 = _('optional');
        const hiddenClass = '';
        const html = `
            <div id="scrambledlistIdeviceForm">
                ${$exeDevicesEdition.iDevice.common.getIdeviceDescription(
                    _('Create interactive text ordering activities.'),
                    'https://descargas.intef.es/cedec/exe_learning/Manuales/manual_exe40/html/lista-desordenada.html',
                )}
                <div class="exe-form-tab" title="${_('General settings')}">
                    ${$exeDevicesEdition.iDevice.gamification.instructions.getFieldset(c_('Arrange the following texts in the correct order to complete the activity.'))}
                    <fieldset class="exe-fieldset">
                        <legend><a href="#">${_('List')}</a></legend>
                        <div  id="tofEPanel">
                            <div id="ef${id}" class="exe-form-content${hiddenClass}">
                                ${this.getListsFields()}
                                ${this.createInputHTML('sortableListButtonText', textButtonText, false, true)}
                                ${this.createInputHTML('sortableListRightText', textCorrectAnswer, false, true)}
                                ${this.createInputHTML('sortableListWrongText', textWrongAnswer_1, textWrongAnswer_2, true)}
                            
                                <div class="toggle-item mb-3">
                                    <span class="toggle-control">
                                        <input type="checkbox" id="sortableShowSolutions" class="toggle-input" checked />
                                        <span class="toggle-visual"></span>
                                    </span>
                                    <label class="toggle-label mb-0" for="sortableShowSolutions">${_('Show solutions')}.</label>
                                </div>
                                <div class="d-flex align-items-center gap-2 flex-nowrap mb-3">
                                    <label for="sortableAttemptsNumber" class="mb-0">${_('Number of attempts')}:</label>
                                    <input type="number" name="sortableAttemptsNumber" id="sortableAttemptsNumber" value="1" min="1" max="9" class="form-control" />
                                </div>
                                <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
                                </div>
                            </div>
                        </div>
                    </fieldset>
                    ${$exeDevicesEdition.iDevice.common.getTextFieldset('after')}

                </div>
                ${$exeDevicesEdition.iDevice.gamification.common.getLanguageTab(this.ci18n)}
                ${$exeDevicesEdition.iDevice.gamification.scorm.getTab(this.idevicePath)}
                ${$exeDevicesEdition.iDevice.gamification.share.getTab(true, 8, false)}
                ${$exeDevicesEdition.iDevice.gamification.share.getTabIA(8)}
            </div>`;
        this.ideviceBody.innerHTML = html;
        $exeDevicesEdition.iDevice.tabs.init('scrambledlistIdeviceForm');
        $exeDevicesEdition.iDevice.gamification.scorm.init();
        this.loadPreviousValues();
    },

    addEvents: function () {
        // Captured lexically so the deferred file-reader callback below stays
        // bound to this edition instead of resolving the mutable global.
        const self = this;
        $exeDevicesEdition.iDevice.gamification.progressBar.addEvents();
        $exeDevicesEdition.iDevice.gamification.passScore.addEvents();

        $('#sortableAttemptsNumber')
            .on('keyup', function () {
                let v = this.value.replace(/\D/g, '').substring(0, 1);
                this.value = v;
            })
            .on('focusout', function () {
                let val = this.value.trim();
                val = val === '' ? '1' : val;
                val = Math.min(Math.max(parseInt(val, 10), 1), 9);
                this.value = val;
            });

        $exeDevicesEdition.iDevice.gamification.share.addEvents(
            8,
            $exeDevice.insertWords
        );

        if (
            window.File &&
            window.FileReader &&
            window.FileList &&
            window.Blob
        ) {
            $('#eXeGameExportImport .exe-field-instructions')
                .eq(0)
                .text(`${_('Supported formats')}: txt`);
            $('#eXeGameExportImport').show();
            $('#eXeGameImportGame').attr('accept', '.txt');
            $('#eXeGameImportGame').on('change', (e) => {
                const file = e.target.files[0];
                if (!file) {
                    eXe.app.alert(_('Please select a text file (.txt)'));
                    return;
                }
                if (file.type && !file.type.match('text/plain')) {
                    eXe.app.alert(_('Please select a text file (.txt)'));
                    return;
                }

                const reader = new FileReader();
                self.$lifecycle.ownFileReader(reader);
                reader.onload = self.$lifecycle.bind(function (e) {
                    this.importGame(e.target.result, file.type);
                });
                reader.readAsText(file);
            });
        } else {
            $('#eXeGameExportImport').hide();
        }
    },

    importGame: function (content, filetype) {
        // A file with a null byte is binary, not text.
        if (content && filetype.match('text/plain') && !content.includes('\u0000')) {
            $exeDevice.importText(content);
        } else {
            eXe.app.alert(_('Sorry, wrong file format'));
        }
    },

    importText: function (content) {
        const lines = content.split('\n');
        $exeDevice.insertWords(lines);
    },

    insertWords: function (lines) {
        const lineFormat = /^[^#]+(?:#[^#]+){2,}$/;
        let options = [];
        // A line comes from a text file or from Create with AI, and the
        // activity shows its elements as HTML: they are sanitized.
        const { sanitizeImportedHtml } = $exeDevicesEdition.iDevice.common;
        lines.forEach((line) => {
            if (line && lineFormat.test(line)) {
                options = line.split('#').map(sanitizeImportedHtml);
                $exeDevice.addQuestions(options);
                return;
            }
        });
        if (options.length < 3) {
            eXe.app.alert(_('Sorry, wrong file format'));
        }
    },

    addQuestions: function (options) {
        $('#sortableListFormList ol').empty();
        let inputList = '';
        for (let i = 0; i < this.items_no; i++) {
            const isRequired = i < this.items_min;
            const requiredAttr = isRequired ? 'required' : '';
            const requiredClass = isRequired ? 'required' : '';
            inputList += `
                <li class="${requiredClass}">
                    <label for="sortableListFormList${i}" class="sr-av"></label>
                    <input type="text" name="sortableListFormList${i}" id="sortableListFormList${i}"
                        class="sortableListFormList form-control ${requiredClass}" ${requiredAttr} />
                </li>`;
        }
        $('#sortableListFormList ol').append(inputList);
        // Through the DOM: written in the markup, a quotation mark in an
        // imported element would end its value and turn the rest into
        // attributes of the field, or into markup.
        for (let i = 0; i < this.items_no && i < options.length; i++) {
            $(`#sortableListFormList${i}`).val(options[i]);
        }
        //$('.exe-form-tabs li:first-child a').trigger('click');
    },

    /**
     * Function to create HTML textfield textarea
     *
     * @param {} id
     * @param {*} title
     * @returns string
     */
    createTextareaHTML(id, title, required) {
        const requiredClass = required ? 'required' : '';
        const requiredAttr = required ? ' required' : '';
        return `
        <p class="exe-text-field ${requiredClass}">
            <label for="${id}">${title}:</label>
            <textarea id="${id}" class="exe-html-editor"${requiredAttr}></textarea>
        </p>`;
    },

    /**
     * Function to create HTML textfield input
     *
     * @param {} id
     * @param {*} title
     * @returns string
     */
    createInputHTML(id, title, instructions, required) {
        let instructionsSpan = instructions
            ? `<span class="exe-field-instructions">${instructions}</span>`
            : '';
        let requiredClass = required ? 'required' : '';
        return `
        <p class="exe-text-field ${requiredClass}">
            <label for="${id}" class="form-control-label">${title}:</label>
            <input type="text" class="sortableListTextOption ${requiredClass} form-control" name="${id}" ${requiredClass}
            id="${id}" onfocus="this.select()" />
            ${instructionsSpan}
        </p>`;
    },

    /**
     * Function to create HTML fieldset
     *
     * @param {*} id
     * @param {*} title
     * @param {*} affix
     * @returns string
     */
    createFieldset(id, title, affix) {
        let affixText = affix ? ` (${affix})` : '';
        return `
      <fieldset class="exe-advanced exe-fieldset exe-feedback-fieldset exe-fieldset-closed">
        <legend><a href="#">${title}${affixText}</a></legend>
        <div>
          <p>
            <label for="${id}" class="sr-av">${title}</label>
            <textarea id="${id}" class='exe-html-editor'></textarea>
          </p>
        <div>
      </fieldset>`;
    },

    /**
     * Load the saved values in the form fields
     *
     * @param {*} html
     */
    loadPreviousValues: function () {
        // Default values
        var buttonText = c_('Check');
        var rightText = c_('Right!');
        var wrongText = c_('Sorry, that’s incorrect... The right answer is:');
        this.ideviceBody.querySelector('#sortableListButtonText').value =
            buttonText;
        this.ideviceBody.querySelector('#sortableListRightText').value =
            rightText;
        this.ideviceBody.querySelector('#sortableListWrongText').value =
            wrongText;

        // Set form values
        let data = this.idevicePreviousData;
        if (!data || Object.keys(data).length === 0) return;
        const options = this.normalizeOptions(data.options);
        if (options.length > 0) {
            for (let i = 0; i < options.length && i < this.items_no; i++) {
                const input = this.ideviceBody.querySelector(
                    '#sortableListFormList' + i
                );
                if (input) input.value = options[i];
            }
        }

        this.ideviceBody.querySelector('#sortableListButtonText').value =
            data.buttonText || buttonText;
        this.ideviceBody.querySelector('#sortableListRightText').value =
            data.rightText || rightText;
        this.ideviceBody.querySelector('#sortableListWrongText').value =
            data.wrongText || wrongText;
        const evalChecked = !!data.evaluation;
        const evalIDValue =
            typeof data.evaluationID === 'string' &&
            data.evaluationID.trim() !== ''
                ? data.evaluationID
                : '';
        $exeDevicesEdition.iDevice.gamification.progressBar.setValues({
            evaluation: evalChecked,
            evaluationID: evalIDValue,
        });
        $exeDevicesEdition.iDevice.gamification.passScore.setValues({
            passScoreMode: data.passScoreMode,
            passScoreCustom: data.passScoreCustom,
        });

        this.ideviceBody.querySelector('#eXeGameInstructions').value =
            data.instructions ||
            _(
                'Arrange the following texts in the correct order to complete the activity.'
            );
        this.ideviceBody.querySelector('#eXeIdeviceTextAfter').value =
            data.textAfter || '';
        this.ideviceBody.querySelector('#sortableShowSolutions').checked =
            typeof data.showSolutions !== 'undefined'
                ? data.showSolutions
                : true;
        this.ideviceBody.querySelector('#sortableAttemptsNumber').value =
            this.getBoundedIntValue(data.attemptsNumber, 1, 9, 1);

        data.weighted = data.weighted || 100;
        data.repeatActivity = true;
        data.textButtonScorm = data.textButtonScorm || _('Save score');
        data.isScorm = data.isScorm || 0;

        $exeDevicesEdition.iDevice.gamification.scorm.setValues(
            data.isScorm,
            data.textButtonScorm,
            data.repeatActivity,
            data.weighted
        );
        $exeDevicesEdition.iDevice.gamification.common.setLanguageTabValues(
            data.msgs
        );
    },

    normalizeOptions: function (options) {
        if (!Array.isArray(options)) return [];
        return options
            .map((option) => this.normalizeOptionItem(option))
            .filter((option) => option !== '');
    },

    normalizeOptionItem: function (option) {
        if (option === null || typeof option === 'undefined') return '';
        if (typeof option === 'string' || typeof option === 'number') {
            return String(option).trim();
        }
        if (Array.isArray(option)) {
            for (let i = 0; i < option.length; i++) {
                const value = this.normalizeOptionItem(option[i]);
                if (value !== '') return value;
            }
            return '';
        }
        if (typeof option !== 'object') return '';

        const preferredKeys = [
            'text',
            'option',
            'content',
            'html',
            'value',
            'label',
            'title',
            'name',
        ];
        for (let i = 0; i < preferredKeys.length; i++) {
            const key = preferredKeys[i];
            if (Object.prototype.hasOwnProperty.call(option, key)) {
                const value = this.normalizeOptionItem(option[key]);
                if (value !== '') return value;
            }
        }
        for (const key in option) {
            if (!Object.prototype.hasOwnProperty.call(option, key)) continue;
            const value = this.normalizeOptionItem(option[key]);
            if (value !== '') return value;
        }
        return '';
    },

    getBoundedIntValue: function (value, min, max, fallback) {
        const raw =
            value && typeof value === 'object' && 'value' in value
                ? value.value
                : value;
        const parsed = parseInt(raw, 10);
        if (Number.isNaN(parsed)) return fallback;
        return Math.min(Math.max(parsed, min), max);
    },

    /**
     * Fields for the elements to order (up to $exeDevice.items_no)
     *
     * @returns string
     */
    getListsFields: function () {
        // Instructions text
        let instructionsText = _('Write the elements in the right order:');
        // List of inputs
        let inputList = '';
        for (let i = 0; i < $exeDevice.items_no; i++) {
            const isRequired = i < this.items_min;
            const requiredAttr = isRequired ? 'required' : '';
            const requiredClass = isRequired ? 'required' : '';
            inputList += `
                <li class="${requiredClass}">
                    <label for="sortableListFormList${i}" class="sr-av"></label>
                    <input type="text" name="sortableListFormList${i}" id="sortableListFormList${i}"
                        class="sortableListFormList form-control ${requiredClass}" ${requiredAttr} />
                </li>`;
        }
        // Generate HTML
        return `
            <div id="sortableListFormList">
                <p class="exe-text-field">
                <label>${instructionsText}</label>
                </p>
                <ol>${inputList}</ol>
            </div>`;
    },
};
