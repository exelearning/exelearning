/* eslint-disable no-undef */
/**
 * Lista cotejo activity (Export)
 *
 * Released under Attribution-ShareAlike 4.0 International License.
 * Author: Manuel Narváez Martínez y Javier Cayetano Rodríguez
 * Ana María Zamora Moreno
 * License: http://creativecommons.org/licenses/by-sa/4.0/
 *
 */
var $eXeListaCotejo = {
    idevicePath: '',
    options: [],
    isInExe: false,
    data: null,
    init: function () {
        this.isInExe = eXe.app.isInExe(); //eXe 3.0
        this.idevicePath = this.isInExe
            ? eXe.app.getIdeviceInstalledExportPath('checklist')
            : $('.idevice_node.checklist').eq(0).attr('data-idevice-path');

        this.activities = $('.listacotejo-IDevice');

        if (this.activities.length == 0) {
            $('.ctj-IDevice').hide();
            return;
        }
        if (
            !$exeDevices.iDevice.gamification.helpers.supportedBrowser(
                'Checklist'
            )
        )
            return;

        if ($('#exe-submitButton').length > 0) {
            this.activities.hide();
            if (typeof _ != 'undefined')
                this.activities.before('<p>' + _('Checklist') + '</p>');
            return;
        }

        this.enable();
    },

    enable: function () {
        $eXeListaCotejo.loadGame();
    },

    /**
     * Where a checklist keeps what the learner ticked: under its own
     * component's id.
     *
     * The key used to come from the id in the checklist's data, which the
     * editor fills with the component's id and which travels with it when the
     * iDevice is duplicated: until the copy was edited, both checklists read
     * and wrote the same list, and one saved without an id kept nothing. The
     * component's id is the checklist's own, in the editor and once exported.
     * Without one there is nowhere safe to keep the list, and nothing is.
     *
     * @param {Element} activity - The checklist's element
     * @returns {string} The key, or '' when the checklist belongs to no component
     */
    storageKeyOf: function (activity) {
        const nodeId = $(activity).closest('.idevice_node').attr('id');
        return nodeId ? 'dataCotejo-' + nodeId : '';
    },

    loadGame: function () {
        // Running activities keep their entry; each one is stored at its own index.
        $eXeListaCotejo.options.length = $eXeListaCotejo.activities.length;

        $eXeListaCotejo.activities.each(function (i) {
            const dl = $('.listacotejo-DataGame', this);
            if (dl.length === 0) return; // Skip already initialized activities

            let img = $('.listacotejo-LinkCommunity', this);
            if (img.length == 1) {
                img = img.attr('src') || '';
            } else {
                img = '';
            }

            let img1 = $('.listacotejo-LinkLogo', this);
            if (img1.length == 1) {
                img1 = img1.attr('src') || '';
            } else {
                img1 = '';
            }

            let img2 = $('.listacotejo-LinkDecorative', this);
            if (img2.length == 1) {
                img2 = img2.attr('src') || '';
            } else {
                img2 = '';
            }

            const mOption = $eXeListaCotejo.loadDataGame(dl, img, img1, img2);
            mOption.storageKey = $eXeListaCotejo.storageKeyOf(this);
            $eXeListaCotejo.options[i] = mOption;

            const ctj = $eXeListaCotejo.createInterfaceListaCotejo(i);
            dl.before(ctj).remove();
            $eXeListaCotejo.showImages(i);

            $eXeListaCotejo.addEvents(i);

            $('#ctjMainContainer-' + i).show();
        });
        const html = $('.listacotejo-IDevice').html();
        if ($exeDevices.iDevice.gamification.math.hasLatex(html)) {
            $exeDevices.iDevice.gamification.math.updateLatex(
                '.listacotejo-IDevice'
            );
        }
    },

    loadDataGame: function (data, imglink, imglink1, imglink2) {
        let json = data.text();
        json = $exeDevices.iDevice.gamification.helpers.decrypt(json);

        const mOptions =
            $exeDevices.iDevice.gamification.helpers.isJsonString(json);

        // Guard against invalid JSON data
        if (!mOptions || typeof mOptions !== 'object') {
            console.warn('[checklist] Invalid JSON data, returning empty options');
            return { levels: [], urlCommunity: imglink, urlLogo: imglink1, urlDecorative: imglink2 };
        }

        mOptions.urlCommunity = imglink;
        mOptions.urlLogo = imglink1;
        mOptions.urlDecorative = imglink2;
        mOptions.id = typeof mOptions.id == 'undefined' ? false : mOptions.id;
        mOptions.useScore =
            typeof mOptions.useScore == 'undefined' ? false : mOptions.useScore;
        mOptions.save = true;
        mOptions.showCounter = true;
        mOptions.points = 0;
        mOptions.totalPoints = 0;

        // Ensure levels array exists (legacy compatibility)
        mOptions.levels = mOptions.levels || [];

        for (let i = 0; i < mOptions.levels.length; i++) {
            mOptions.levels[i].points =
                typeof mOptions.levels[i].points == 'undefined'
                    ? ''
                    : mOptions.levels[i].points;
            const parsedPoints = parseInt(mOptions.levels[i].points);
            if (!isNaN(parsedPoints)) {
                mOptions.totalPoints += parsedPoints;
            }
        }
        return mOptions;
    },

    saveCotejo: function (instance) {
        const mOptions = $eXeListaCotejo.options[instance];

        if (mOptions.storageKey && mOptions.saveData && mOptions.save) {
            const name = $('#ctjUserName-' + instance).val() || '',
                date = $('#ctjUserDate-' + instance).val() || '';
            let data = {
                name: name,
                date: date,
                items: [],
            };
            let arr = [];
            $('#ctjItems-' + instance)
                .find('.CTJP-Item')
                .each(function () {
                    let obj = {};
                    const $checkbox = $(this).find("input[type='checkbox']"),
                        $inputText = $(this).find("input[type='text']"),
                        $select = $(this).find('select');

                    if ($checkbox.length > 0 && $inputText.length > 0) {
                        obj.type = 1;
                        obj.state = $checkbox.is(':checked') ? 1 : 0;
                        obj.text = $inputText.val();
                    } else if ($checkbox.length > 0) {
                        obj.type = 0;
                        obj.state = $checkbox.is(':checked') ? 1 : 0;
                        obj.text = '';
                    } else if ($select.length > 0) {
                        obj.type = 2;
                        obj.state = $select.val();
                        obj.text = $select.find('option:selected').text();
                    } else {
                        obj.type = 3;
                        obj.state = false;
                        obj.text = '';
                    }
                    arr.push(obj);
                });

            data.items = arr;
            data = JSON.stringify(data);
            localStorage.setItem(mOptions.storageKey, data);
        }
    },
    updateItems: function (key, instance) {
        const data = $eXeListaCotejo.getDataStorage(key);

        if (!data) return;

        let arr = data.items || [];
        $('#ctjUserName-' + instance).val(data.name || '');
        $('#ctjUserDate-' + instance).val(data.date || '');
        $('#ctjItems-' + instance)
            .find('.CTJP-Item')
            .each(function (index) {
                const obj = arr[index];
                if (!obj) return;
                const $checkbox = $(this).find("input[type='checkbox']"),
                    $inputText = $(this).find("input[type='text']"),
                    $select = $(this).find('select');
                switch (obj.type) {
                    case 0:
                        if ($checkbox.length > 0) {
                            $checkbox.prop('checked', obj.state === 1);
                        }
                        break;
                    case 1:
                        if ($checkbox.length > 0) {
                            $checkbox.prop('checked', obj.state === 1);
                        }
                        if ($inputText.length > 0) {
                            $inputText.val(obj.text);
                        }
                        break;
                    case 2:
                        if ($select.length > 0) {
                            $select.val(obj.state);
                        }
                        break;
                    case 3:
                        break;
                }
            });
    },

    getDataStorage: function (key) {
        return $exeDevices.iDevice.gamification.helpers.isJsonString(
            localStorage.getItem(key)
        );
    },

    createInterfaceListaCotejo: function (instance) {
        const mOptions = $eXeListaCotejo.options[instance],
            isMobile =
                /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
                    navigator.userAgent
                ),
            dl = mOptions.hasLogo ? 'block' : 'none',
            dc = mOptions.hasCommunity ? 'block' : 'none',
            dd = mOptions.hasDecorative && !isMobile ? 'block' : 'none',
            footer = mOptions.footer || '',
            df = footer ? 'block' : 'none',
            ud = mOptions.userData ? 'flex' : 'none',
            us = mOptions.userScore ? 'block' : 'none',
            html = `
            <div class="CTJP-MainContainer"  id="ctjMainContainer-${instance}">
                <div class="CTJP-GameContainer" id="ctjGameContainer-${instance}">
                    <div id="ctjList-${instance}" class="CTJP-List">
                        <div class="CTJP-Header">
                            <div class="CTJP-Images CTJP-ImgCommunity" style="display:${dc};"></div>
                            <div class="CTJP-Images CTJP-ImgLogo" style="display:${dl};"></div>
                        </div>
                        <div id="ctjTitle-${instance}" class="CTJP-Title">${mOptions.title}</div>
                        <div id="ctjSubTitle-${instance}" class="CTJP-SubTitle">${mOptions.subtitle}</div>
                        <div id="ctjUserData-${instance}" class="CTJP-UserData" style="display:${ud};">
                            <div id="ctjUserNameDiv-${instance}" class="CTJP-UserName flex-nowrap" style="width:100%">
                                <label for="ctjUserName-${instance}" class="form-control-label">${mOptions.msgs.msgName}: </label>
                                <input type="text" id="ctjUserName-${instance}" class="w-100 form-control">
                            </div>
                            <div id="ctjUserDateDiv-${instance}" class="CTJP-UserDate flex-nowrap ">
                                <label for="ctjUserDate-${instance}" class="form-control-label" >${mOptions.msgs.msgDate}: </label>
                                <input type="text" id="ctjUserDate-${instance}" class="form-control w-100">
                            </div>
                        </div>
                        <hr class="CTJP-Line"/>
                        <div class="CTJP-Counters">
                            <div id="ctjCounter-${instance}">${mOptions.msgs.msgComplit}</div>
                            <div id="ctjScore-${instance}" style="display:${us}">${mOptions.msgs.msgScore}</div>
                        </div>
                        <div class="CTJP-Data">
                            <div id="ctjItems-${instance}" class="CTJP-Items">${$eXeListaCotejo.createItems(instance)}</div>
                            <div class="CTJP-ImgDecorative" style="display:${dd};"></div>
                        </div>
                        <div class="CTJP-Footer" style="display:${df}">${footer}</div>
                    </div>
                    <div class="CTJP-Capture">
                        <button type="button" id="ctjReboot-${instance}" class="btn btn-primary btn-sm" aria-label="${mOptions.msgs.msgReboot}">${mOptions.msgs.msgReboot}</button>
                        <button type="button" id="ctjCapture-${instance}" class="btn btn-primary btn-sm" aria-label="${mOptions.msgs.msgSave}">${mOptions.msgs.msgSave}</button>
                    </div>
                </div>
            </div>`;
        return html;
    },

    /**
     * Shows the community, logo and decorative images. They are set here, and not in the interface's
     * markup, because the quotes their addresses need would close its style attribute.
     *
     * @param {number} instance - The checklist's position on the page
     */
    showImages: function (instance) {
        const mOptions = $eXeListaCotejo.options[instance],
            $list = $(`#ctjList-${instance}`),
            show = (selector, url, defaultImage) =>
                $list.find(selector).css(
                    'background-image',
                    $exeDevices.iDevice.gamification.helpers.toCssUrl(
                        url || `${$eXeListaCotejo.idevicePath}${defaultImage}`
                    )
                );

        show('.CTJP-ImgCommunity', mOptions.urlCommunity, 'cotejologocomunidad.png');
        show('.CTJP-ImgLogo', mOptions.urlLogo, 'cotejologo.png');
        show('.CTJP-ImgDecorative', mOptions.urlDecorative, 'cotejoicon.png');
    },

    addEvents: function (instance) {
        const mOptions = $eXeListaCotejo.options[instance];

        $('#ctjCapture-' + instance).on('click', function (e) {
            e.preventDefault();
            $eXeListaCotejo.saveReport(instance);
        });

        $('#ctjItems-' + instance)
            .find('.CTJP-Item')
            .on(
                'input',
                "input[type='checkbox'], input[type='text']",
                function () {
                    $eXeListaCotejo.saveCotejo(instance);
                    $eXeListaCotejo.counter(instance);
                }
            );

        $('#ctjItems-' + instance)
            .find('.CTJP-Item')
            .on('change', 'select', function () {
                $eXeListaCotejo.saveCotejo(instance);
                $eXeListaCotejo.counter(instance);
            });

        $('#ctjUserName-' + instance).on('change', function () {
            $eXeListaCotejo.saveCotejo(instance);
        });

        $('#ctjUserDate-' + instance).on('change', function () {
            $eXeListaCotejo.saveCotejo(instance);
        });

        mOptions.save = false;

        if (mOptions.saveData && mOptions.storageKey) {
            $eXeListaCotejo.updateItems(mOptions.storageKey, instance);
            mOptions.save = true;
        }

        $eXeListaCotejo.counter(instance);

        const containerHtml = $('#ctjGameContainer-' + instance).html();
        if ($exeDevices.iDevice.gamification.math.hasLatex(containerHtml)) {
            $exeDevices.iDevice.gamification.math.updateLatex(
                '#ctjGameContainer-' + instance
            );
        }

        $('#ctjReboot-' + instance).on('click', function (e) {
            e.preventDefault();
            if (confirm(mOptions.msgs.msgDelete)) {
                if (mOptions.storageKey) {
                    localStorage.removeItem(mOptions.storageKey);
                }
                mOptions.points = 0;
                $('#ctjUserName-' + instance).val('');
                $('#ctjUserDate-' + instance).val('');
                // Clear the items where they stand: rebuilding them dropped the
                // handlers bound to them and any formula typeset in them.
                const $items = $('#ctjItems-' + instance);
                $items.find("input[type='checkbox']").prop('checked', false);
                $items.find("input[type='text']").val('');
                $items.find('select').val('0');
                $eXeListaCotejo.counter(instance);
            }
        });
    },

    counter: function (instance) {
        const mOptions = $eXeListaCotejo.options[instance];
        let completados = 0,
            en_proceso = 0,
            total_items = 0,
            points = 0;

        $('#ctjItems-' + instance)
            .find('.CTJP-Item')
            .each(function (i) {
                if ($(this).find('input[type="checkbox"], select').length > 0) {
                    total_items++;
                }
                if ($(this).find('input[type="checkbox"]:checked').length > 0) {
                    completados++;
                    points += $eXeListaCotejo.convertToNumber(
                        mOptions.levels[i].points
                    );
                }
                if (
                    $(this).find('select option[value="1"]:selected').length > 0
                ) {
                    completados++;
                    points += $eXeListaCotejo.convertToNumber(
                        mOptions.levels[i].points
                    );
                }
                if (
                    $(this).find('select option[value="2"]:selected').length > 0
                ) {
                    en_proceso++;
                    points +=
                        $eXeListaCotejo.convertToNumber(
                            mOptions.levels[i].points
                        ) / 2;
                }
            });

        mOptions.points = points;

        $('#ctjCounter-' + instance).hide();
        if (mOptions.showCounter) {
            let ct =
                mOptions.msgs.msgComplit +
                ': ' +
                completados +
                '/' +
                total_items +
                '. ';
            if (en_proceso > 0) {
                ct +=
                    mOptions.msgs.msgInProgress +
                    ': ' +
                    en_proceso +
                    '/' +
                    total_items +
                    '.';
            }
            if (completados == 0 && en_proceso == 0) {
                ct = mOptions.msgs.msgtaskNumber + ': ' + total_items;
            }
            $('#ctjCounter-' + instance).text(ct);
            $('#ctjCounter-' + instance).show();
        }

        $('#ctjScore-' + instance).hide();

        if (mOptions.useScore && mOptions.totalPoints > 0) {
            const ctj =
                mOptions.msgs.msgScore +
                ': ' +
                mOptions.points +
                '/' +
                mOptions.totalPoints +
                '.';
            $('#ctjScore-' + instance).text(ctj);
            $('#ctjScore-' + instance).show();
        }
    },

    convertToNumber: function (str) {
        let num = parseInt(str);
        return isNaN(num) ? 0 : num;
    },

    getElectronAPI: function () {
        try {
            if (window.electronAPI) return window.electronAPI;
            if (window.parent && window.parent !== window && window.parent.electronAPI) {
                return window.parent.electronAPI;
            }
        } catch (_e) {
            // Cross-origin access blocked
        }
        return null;
    },

    saveReport: function (instance) {
        const mOptions = $eXeListaCotejo.options[instance],
            divElement = document.getElementById('ctjList-' + instance);

        if (!divElement) {
            console.error(
                'No se encontró el elemento con el ID proporcionado.'
            );
            return;
        }

        const mmls = $('#ctjList-' + instance).find('mjx-assistive-mml');
        const originalOpacities = [];
        mmls.each(function (idx) {
            originalOpacities[idx] = $(this).css('opacity');
            $(this).css('opacity', '0.0');
        });

        const captureTarget = $eXeListaCotejo.buildCaptureTarget(divElement);
        html2canvas(captureTarget || divElement, {
            backgroundColor: '#ffffff',
            scale: 2,
            useCORS: true,
            logging: false,
            onclone: function (clonedDoc) {
                var links = clonedDoc.querySelectorAll(
                    'link[rel="stylesheet"]'
                );
                for (var i = 0; i < links.length; i++) {
                    links[i].parentNode &&
                        links[i].parentNode.removeChild(links[i]);
                }
            },
        })
            .then(function (canvas) {
                const imgData = canvas.toDataURL('image/png');

                const fallbackPng = function () {
                    try {
                        const pngName =
                            (mOptions.msgs && mOptions.msgs.msgList
                                ? mOptions.msgs.msgList
                                : 'lista') + '.png';
                        const electronAPI = $eXeListaCotejo.getElectronAPI();
                        if (electronAPI && typeof electronAPI.saveBufferAs === 'function') {
                            const base64 = imgData.split(',')[1];
                            const binaryString = atob(base64);
                            const bytes = new Uint8Array(binaryString.length);
                            for (let i = 0; i < binaryString.length; i++) {
                                bytes[i] = binaryString.charCodeAt(i);
                            }
                            electronAPI.saveBufferAs(bytes, 'checklist-png', pngName);
                            return;
                        }
                        const link = document.createElement('a');
                        link.href = imgData;
                        link.download = pngName;
                        link.click();
                    } catch (e) {
                        console.error('Error al descargar la imagen:', e);
                    }
                };

                const doPdf = function () {
                    try {
                        if (!window.jspdf || !window.jspdf.jsPDF) return false;
                        const pdf = new window.jspdf.jsPDF('p', 'mm', 'a4');
                        const imgProps = pdf.getImageProperties(imgData);
                        const pageWidth = pdf.internal.pageSize.getWidth();
                        const pdfHeight = pdf.internal.pageSize.getHeight();
                        const horizontalMargin = 10;
                        const pdfWidth = Math.max(
                            20,
                            pageWidth - horizontalMargin * 2
                        );
                        const xOffset = (pageWidth - pdfWidth) / 2;
                        const imgHeight =
                            (imgProps.height * pdfWidth) / imgProps.width;

                        let heightLeft = imgHeight;
                        let position = 0;

                        pdf.addImage(
                            imgData,
                            'PNG',
                            xOffset,
                            position,
                            pdfWidth,
                            imgHeight
                        );
                        heightLeft -= pdfHeight;

                        while (heightLeft > 0) {
                            position -= pdfHeight;
                            pdf.addPage();
                            pdf.addImage(
                                imgData,
                                'PNG',
                                xOffset,
                                position,
                                pdfWidth,
                                imgHeight
                            );
                            heightLeft -= pdfHeight;
                        }

                        const fileName =
                            (mOptions.msgs && mOptions.msgs.msgList
                                ? mOptions.msgs.msgList
                                : 'lista') + '.pdf';

                        const electronAPI = $eXeListaCotejo.getElectronAPI();
                        if (electronAPI && typeof electronAPI.saveBufferAs === 'function') {
                            const blob = pdf.output('blob');
                            const reader = new FileReader();
                            reader.onload = function () {
                                const uint8 = new Uint8Array(reader.result);
                                electronAPI.saveBufferAs(uint8, 'checklist-pdf', fileName);
                            };
                            reader.readAsArrayBuffer(blob);
                            return true;
                        }

                        pdf.save(fileName);
                        return true;
                    } catch (e) {
                        console.error('Error al generar el PDF: ', e);
                        return false;
                    }
                };

                if (window.jspdf && window.jspdf.jsPDF) {
                    if (!doPdf()) fallbackPng();
                } else {
                    $eXeListaCotejo.ensureJsPDF(
                        function onReady() {
                            if (!doPdf()) fallbackPng();
                        },
                        function onError() {
                            fallbackPng();
                        }
                    );
                }
            })
            .catch(function (error) {
                console.error('Error al generar la captura: ', error);
            })
            .finally(function () {
                if (
                    captureTarget &&
                    captureTarget.getAttribute &&
                    captureTarget.getAttribute(
                        'data-checklist-capture-temp'
                    ) === '1'
                ) {
                    captureTarget.parentNode &&
                        captureTarget.parentNode.removeChild(captureTarget);
                }
                mmls.each(function (idx) {
                    $(this).css('opacity', originalOpacities[idx]);
                });
            });
    },

    buildCaptureTarget: function (sourceElement) {
        if (!sourceElement) return null;

        var temp = document.createElement('div');
        temp.className = 'CTJP-MainContainer';
        temp.setAttribute('data-checklist-capture-temp', '1');
        temp.style.position = 'fixed';
        temp.style.left = '-99999px';
        temp.style.top = '0';
        temp.style.width = '1200px';
        temp.style.background = '#fff';
        temp.style.padding = '16px';
        temp.style.boxSizing = 'border-box';
        temp.style.zIndex = '-1';

        temp.appendChild(this.cloneNodeWithComputedStyles(sourceElement));
        document.body.appendChild(temp);
        return temp;
    },

    cloneNodeWithComputedStyles: function (sourceNode) {
        var clone = sourceNode.cloneNode(true);
        this.applyComputedStylesRecursive(sourceNode, clone);
        return clone;
    },

    applyComputedStylesRecursive: function (sourceNode, targetNode) {
        if (
            !sourceNode ||
            !targetNode ||
            sourceNode.nodeType !== 1 ||
            targetNode.nodeType !== 1
        ) {
            return;
        }

        var computed = window.getComputedStyle(sourceNode);
        if (computed) {
            for (var i = 0; i < computed.length; i++) {
                var prop = computed[i];
                var value = computed.getPropertyValue(prop);
                if (value && value !== '') {
                    targetNode.style.setProperty(prop, value);
                }
            }
        }

        var sourceChildren = sourceNode.children;
        var targetChildren = targetNode.children;
        var childCount = Math.min(
            sourceChildren.length,
            targetChildren.length
        );
        for (var j = 0; j < childCount; j++) {
            this.applyComputedStylesRecursive(
                sourceChildren[j],
                targetChildren[j]
            );
        }
    },

    createItems: function (instance) {
        const mOptions = $eXeListaCotejo.options[instance];
        let html = '';
        for (let i = 0; i < mOptions.levels.length; i++) {
            const level = mOptions.levels[i];
            const marginLeft = 1.5 * parseInt(level.nivel) + 0.5,
                msgp =
                    level.points.trim() == '1'
                        ? mOptions.msgs.msgPoint
                        : mOptions.msgs.msgPoints,
                msg = '(' + level.points + ' ' + msgp + ')',
                points =
                    mOptions.useScore && level.points.trim().length > 0
                        ? msg
                        : '';

            if (level.type === '0') {
                const cid = `ctjToggle-${instance}-${i}`;
                html += `<div class="CTJP-Item d-flex align-item-center flex-nowrap gap-1" style="margin-left: ${marginLeft}em">
                        <div class="toggle-control">
                            <input type="checkbox" id="${cid}" class="toggle-input" />
                            <span class="toggle-visual"></span>
                        </div>
                        <label class="toggle-label" for="${cid}">${level.item}</label>
                        <span class="CTJP-Points">${points}</span>
                </div>`;
            } else if (level.type === '1') {
                const cid = `ctjToggle-${instance}-${i}`;
                html += `<div class="CTJP-Item d-flex align-item-center flex-nowrap gap-1"  style="margin-left: ${marginLeft}em">
                        <div class="toggle-control">
                            <input type="checkbox" id="${cid}" class="toggle-input" />
                            <span class="toggle-visual"></span>
                        </div>
                        <label class="toggle-label" for="${cid}">${level.item}</label>
                        <div class="d-flex align-item-center flex-nowrap">
                            <span class="CTJP-Points">${points}</span>
                            <input type="text" class="form-control form-control-sm"  style=" max-width:10em; margin-right:3px"/>
                        </div>
                </div>`;
            } else if (level.type === '2') {
                html += `<div class="CTJP-Item d-flex align-item-center flex-nowrap">
                    <select class="form-select form-select-sm CTJ-Select" style="margin-left: ${marginLeft}em; max-width:10em; margin-right:3px">
                        <option value="0" selected></option>
                        <option value="1">${mOptions.msgs.msgDone}</option>
                        <option value="2">${mOptions.msgs.msgInProgress}</option>
                        <option value="3">${mOptions.msgs.msgUnrealized}</option>
                    </select>
                    <span>${level.item}</span>
                    <span class="CTJP-Points">${points}</span>
                </div>`;
            } else if (level.type === '3') {
                html += `<div class="CTJP-Item d-flex align-item-center flex-nowrap">
                    <span style="display:inline-block;margin-left:${marginLeft}em">${level.item}</span>
                    <span class="CTJP-Points">${points}</span>
                </div>`;
            }
        }
        return html;
    },

    ensureJsPDF: function (onReady, onError) {
        try {
            if (window.jspdf && window.jspdf.jsPDF) {
                onReady && onReady();
                return;
            }
        } catch (_) {}

        const scriptId = 'jspdf-umd-loader';
        const existing = document.getElementById(scriptId);
        if (existing) {
            let tries = 0;
            const iv = setInterval(function () {
                tries++;
                if (window.jspdf && window.jspdf.jsPDF) {
                    clearInterval(iv);
                    onReady && onReady();
                } else if (tries > 50) {
                    clearInterval(iv);
                    onError && onError();
                }
            }, 100);
            return;
        }

        const s = document.createElement('script');
        s.id = scriptId;
        s.src = 'https://cdn.jsdelivr.net/npm/jspdf/dist/jspdf.umd.min.js';
        s.async = true;
        s.onload = function () {
            onReady && onReady();
        };
        s.onerror = function () {
            onError && onError();
        };
        document.head.appendChild(s);
    },
};
$(function () {
    $eXeListaCotejo.init();
});
