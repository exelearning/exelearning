/* global _ */
/**
 * LOMLOE Curriculum Concretion iDevice — Editor
 *
 * Allows educators to browse the Spanish LOMLOE curriculum tree
 * (Etapa → Nivel → Materia → Saberes Básicos / Competencias Específicas)
 * and tag an educational resource (REA) with the curriculum elements it covers.
 *
 * Supported datasets (ISO 3166-2:ES codes):
 *   - ES       : Spanish national (state) concretion  [coming soon]
 *   - ES-CN    : Canary Islands (Islas Canarias)
 *   - ES-AN, ES-MD, ES-CT, …  : other communities (add as needed)
 *
 * To add a new autonomous community: add one entry to DATASETS and supply
 * a JSON file under data/ named lomloe-{ISO-code}.json (e.g. lomloe-ES-MD.json).
 *
 * Data format:  Etapa → Nivel → CodArea → { denominacion,
 *                    competencias_especificas: { CodigoComp → { descripcion,
 *                        explicacion_bloque_competencial,
 *                        criterios_evaluacion: [{codigo, descripcion, competencias_clave}] } },
 *                    saberes_basicos: { bloques: { BlockTitle → [{nombre, subtitulo_nivel_1,
 *                        subtitulo_nivel_2, subtitulo_nivel_3}] } } }
 *
 * @license AGPL-3.0-or-later
 */
var $exeDevice = (function () {
    'use strict';

    // ════════════════════════════════════════════════════════════════
    // CONFIGURATION
    // ════════════════════════════════════════════════════════════════

    /**
     * Dataset registry — uses ISO 3166-2:ES codes as identifiers.
     *
     * To add a new autonomous community:
     *   1. Add an entry here with its ISO 3166-2:ES code as `id`.
     *   2. Place the JSON data file at data/lomloe-{id}.json (e.g. lomloe-ES-MD.json).
     *   3. Set `available: true`.  No other code changes needed.
     *
     * ISO 3166-2:ES reference:
     *   ES      = national (state)    ES-AN = Andalucía      ES-AR = Aragón
     *   ES-AS   = Asturias            ES-CB = Cantabria      ES-CL = Castilla y León
     *   ES-CM   = Castilla-La Mancha  ES-CN = Canarias       ES-CT = Catalunya
     *   ES-EX   = Extremadura         ES-GA = Galicia        ES-IB = Illes Balears
     *   ES-MD   = Madrid              ES-MC = Murcia         ES-NC = Navarra
     *   ES-PV   = País Vasco          ES-RI = La Rioja       ES-VC = C. Valenciana
     */
    var DATASETS = [
        {
            id: 'ES',
            isoCode: 'ES',
            label: 'LOMLOE — Estado (España)',
            labelEn: 'LOMLOE — State (Spain)',
            framework: 'LOMLOE',
            community: null,
            file: '../data/lomloe-ES.json',
            available: true
        },
        {
            id: 'ES-EFP',
            isoCode: 'ES-EFP',
            label: 'LOMLOE — Ámbito de gestión MEFPD',
            labelEn: 'LOMLOE — Ministry-managed territory (MEFPD)',
            framework: 'LOMLOE',
            community: 'Ámbito de gestión del Ministerio de Educación, Formación Profesional y Deportes',
            file: '../data/lomloe-ES-EFP.json',
            available: true
        },
        {
            id: 'ES-EX',
            isoCode: 'ES-EX',
            label: 'LOMLOE — Extremadura',
            labelEn: 'LOMLOE — Extremadura',
            framework: 'LOMLOE',
            community: 'Extremadura',
            file: '../data/lomloe-ES-EX.json',
            // Temporarily disabled, awaiting confirmation for reactivation. The
            // dataset JSON stays in the repo untouched; flip back to true to
            // re-enable.
            available: false
        },
        {
            id: 'ES-MD',
            isoCode: 'ES-MD',
            label: 'LOMLOE — Comunidad de Madrid',
            labelEn: 'LOMLOE — Community of Madrid',
            framework: 'LOMLOE',
            community: 'Comunidad de Madrid',
            file: '../data/lomloe-ES-MD.json',
            available: true
        },
        {
            id: 'ES-GA',
            isoCode: 'ES-GA',
            label: 'LOMLOE — Galicia',
            labelEn: 'LOMLOE — Galicia',
            framework: 'LOMLOE',
            community: 'Galicia',
            file: '../data/lomloe-ES-GA.json',
            // On hold (#1900 / #1898): the Galicia concretion needs official
            // spec decisions before it can match the regulatory curriculum —
            // a hybrid "mandatory + optional" descriptor mode (unsupported
            // today) and official Galician descriptor labels. Hidden until
            // those are defined; flip back to true to re-enable. The dataset
            // JSON stays in the repo untouched.
            available: false
        },
        {
            id: 'ES-CN',
            isoCode: 'ES-CN',
            label: 'LOMLOE — Islas Canarias',
            labelEn: 'LOMLOE — Canary Islands',
            framework: 'LOMLOE',
            community: 'Islas Canarias',
            file: '../data/lomloe-ES-CN.json',
            available: true,
            // Canarias is the only concretion whose official source maps
            // descriptores operativos individually to each criterio de
            // evaluación. The other datasets copy the competencia-level
            // descriptor set onto every criterio, so the teacher must pick
            // them explicitly (checkbox mode). See issue #1832.
            descriptorsPerCriterion: true
        },
        {
            id: 'ES-NC',
            isoCode: 'ES-NC',
            label: 'LOMLOE — Comunidad Foral de Navarra',
            labelEn: 'LOMLOE — Chartered Community of Navarre',
            framework: 'LOMLOE',
            community: 'Comunidad Foral de Navarra',
            file: '../data/lomloe-ES-NC.json',
            available: true
        },
        {
            id: 'ES-VC',
            isoCode: 'ES-VC',
            label: 'LOMLOE — Comunitat Valenciana',
            labelEn: 'LOMLOE — Valencian Community',
            framework: 'LOMLOE',
            community: 'Comunitat Valenciana',
            file: '../data/lomloe-ES-VC.json',
            available: true
        },
        {
            id: 'ES-PV',
            isoCode: 'ES-PV',
            label: 'LOMLOE — Euskadi / País Vasco',
            labelEn: 'LOMLOE — Euskadi / Basque Country',
            framework: 'LOMLOE',
            community: 'Euskadi / País Vasco',
            file: '../data/lomloe-ES-PV.json',
            available: true,
            showDescriptorsAtCompetency: true,
            // Keep canonical dataset keys stable while using inclusive age labels
            // in the editor for the two Euskadi Infantil cycles.
            nivelLabels: {
                'Lehen zikloa (0-3 urte)': 'Lehen zikloa (0-2 urte)',
                'Bigarren zikloa (3-6 urte)': 'Bigarren zikloa (3-5 urte)'
            }
        }
        // Future entries — add when data files are ready:
        // { id: 'ES-AN', isoCode: 'ES-AN', label: 'LOMLOE — Andalucía', ... }
        // { id: 'ES-CT', isoCode: 'ES-CT', label: 'LOMLOE — Catalunya', ... }
    ];

    // The state minimums are the common base every concretion derives from
    // (#2631); saved iDevices keep their own lomloeDataset.
    var DEFAULT_DATASET = 'ES';

    /**
     * Per-course subject availability for the obligatory ESO block (1.º–3.º).
     *
     * The state RD 217/2022 defines the curriculum of these subjects for the
     * "primero a tercero" block as a whole, without assigning each subject to a
     * specific course, so the generator duplicated every subject into all three
     * years. Each autonomous community, however, fixes the per-course
     * distribution in its own decree (Anexo horario). This map encodes that
     * distribution (subjects with weekly hours > 0) so the materia list shows
     * only the subjects actually taught in the selected course. See issue #1832.
     *
     * Only datasets whose norm fixes a per-course distribution appear here:
     *   - ES-EX:  Decreto 110/2022 (DOE), Anexo V. (unreachable while ES-EX available:false)
     *   - ES-MD:  Decreto 65/2022 (BOCM), Anexo I.
     *   - ES-EFP: Orden EFP/754/2022 (BOE), per-course markers of Anexo II.
     * Datasets absent from this map (ES state floor, ES-CN, ES-GA already
     * extracted per course, etc.) are not filtered. 4.º ESO is intentionally
     * left unfiltered: it is built on optional "materias de opción" the student
     * chooses, so all options remain visible.
     */
    var ESO_COURSE_SUBJECTS = {
        // ES-EX uses the official Extremadura subject codes (see README).
        // Unreachable while available:false above — getCourseSubjectFilter('ES-EX') is never
        // called for disabled datasets. Restore together with the available flag above.
        'ES-EX': {
            '1º ESO': ['BG', 'EF', 'EPVA', 'GH', 'LCL', 'LE', 'MAT', 'MUS'],
            '2º ESO': ['EF', 'EVCE', 'FQ', 'GH', 'LCL', 'LE', 'MAT', 'MUS', 'TECD'],
            '3º ESO': ['BG', 'EF', 'EPVA', 'FQ', 'GH', 'LCL', 'LE', 'MAT', 'TECD']
        },
        'ES-MD': {
            '1º ESO': ['BIG', 'EFI', 'EPV', 'GEH', 'LCL', 'LEX', 'MAT', 'MUS'],
            '2º ESO': ['EFI', 'EPV', 'EVC', 'FQX', 'GEH', 'LCL', 'LEX', 'MAT', 'TYD'],
            '3º ESO': ['BIG', 'EFI', 'FQX', 'GEH', 'LCL', 'LEX', 'MAT', 'MUS', 'TYD']
        },
        'ES-EFP': {
            '1º ESO': ['BIG', 'EFI', 'EPV', 'GEH', 'LCL', 'LEX', 'MAT', 'MUS'],
            '2º ESO': ['EFI', 'EVC', 'FQX', 'GEH', 'LCL', 'LEX', 'MAT', 'MUS', 'TYD'],
            '3º ESO': ['BIG', 'EFI', 'EPV', 'FQX', 'GEH', 'LCL', 'LEX', 'MAT', 'TYD']
        }
    };

    /**
     * Returns the allow-list of subject codes for a given dataset/nivel, or null
     * when no per-course filter applies (→ show every subject present).
     */
    function getCourseSubjectFilter(datasetId, nivel) {
        var byDataset = ESO_COURSE_SUBJECTS[datasetId];
        return (byDataset && byDataset[nivel]) || null;
    }

    /**
     * Default (Castilian) display names for each LOMLOE competencia clave /
     * descriptor code. Used as tooltip text (title attribute) on cc-tag and
     * cc-badge spans.
     *
     * This is the SHARED FALLBACK catalogue. A dataset may override any code's
     * text via its reserved top-level `descriptors` key (e.g. the Comunitat
     * Valenciana ships its perfil-d'eixida descriptors in Valencian); the
     * override is resolved per-code by descriptorText() below. See the iDevice
     * README, "Optional per-dataset descriptor catalogue".
     */
    var CC_DESCRIPTIONS = {
        // Competencia en comunicación lingüística
        'CCL':    'Competencia en comunicación lingüística',
        'CCL1':   'CCL1 — Expresa e interpreta conceptos, pensamientos, hechos y opiniones de forma oral, escrita o signada',
        'CCL2':   'CCL2 — Comprende e interpreta con sentido crítico textos orales, escritos o multimodales',
        'CCL3':   'CCL3 — Localiza, selecciona y contrasta información de distintas fuentes evaluando su fiabilidad',
        'CCL4':   'CCL4 — Lee con fluidez y comprende textos de distinta naturaleza y complejidad',
        'CCL5':   'CCL5 — Produce textos con corrección lingüística, adecuación y coherencia',
        // Competencia plurilingüe
        'CP':     'Competencia plurilingüe',
        'CP1':    'CP1 — Usa al menos una lengua adicional de forma eficiente en situaciones cotidianas',
        'CP2':    'CP2 — Media en situaciones cotidianas que requieren comunicarse en distintas lenguas',
        'CP3':    'CP3 — Conoce y respeta la diversidad lingüística y cultural como valor de las sociedades',
        // Competencia matemática y en ciencia, tecnología e ingeniería
        'STEM':   'Competencia matemática y en ciencia, tecnología e ingeniería',
        'STEM1':  'STEM1 — Utiliza conceptos y razonamientos matemáticos para interpretar y producir información',
        'STEM2':  'STEM2 — Aplica métodos del razonamiento científico para analizar situaciones y resolver problemas',
        'STEM3':  'STEM3 — Plantea proyectos de diseño, creando prototipos o modelos para resolver problemas',
        'STEM4':  'STEM4 — Interpreta y transmite elementos relevantes de investigaciones de forma clara y precisa',
        'STEM5':  'STEM5 — Desarrolla proyectos de diseño de forma creativa, evaluando su sostenibilidad e impacto',
        // Competencia matemática y competencias básicas en ciencia y tecnología
        // (LOMCE-era family code still used by the Comunitat Valenciana dataset)
        'CMCT':   'Competencia matemática y competencias básicas en ciencia y tecnología',
        // Competencia digital
        'CD':     'Competencia digital',
        'CD1':    'CD1 — Realiza búsquedas en internet y contrasta información de forma crítica',
        'CD2':    'CD2 — Crea, integra y reelabora contenidos digitales respetando los derechos de autoría',
        'CD3':    'CD3 — Protege dispositivos, datos personales y privacidad en entornos digitales',
        'CD4':    'CD4 — Conoce los riesgos en entornos digitales y adopta medidas de seguridad',
        'CD5':    'CD5 — Desarrolla soluciones tecnológicas innovadoras para dar respuesta a necesidades',
        // Competencia personal, social y de aprender a aprender
        'CPSAA':    'Competencia personal, social y de aprender a aprender',
        'CPSAA1':   'CPSAA1 — Regula las emociones afrontando los retos y cambios con optimismo y resiliencia',
        'CPSAA1.1': 'CPSAA1.1 — Fortalece el optimismo, la resiliencia, la autoeficacia y la búsqueda de objetivos',
        'CPSAA1.2': 'CPSAA1.2 — Desarrolla una adecuada autoestima valorando las fortalezas y aceptando los límites',
        'CPSAA2':   'CPSAA2 — Comprende la perspectiva de otros y se relaciona con empatía y asertividad',
        'CPSAA3':   'CPSAA3 — Muestra proactividad y autonomía en la gestión del aprendizaje',
        'CPSAA3.1': 'CPSAA3.1 — Evalúa y reflexiona sobre sus procesos de aprendizaje para mejorarlos',
        'CPSAA3.2': 'CPSAA3.2 — Desarrolla autodirección y control del proceso de aprendizaje individual',
        'CPSAA4':   'CPSAA4 — Desarrolla habilidades de colaboración participando activa y responsablemente',
        'CPSAA5':   'CPSAA5 — Planifica objetivos a largo plazo evaluando progresos y ajustando estrategias',
        // Competencia ciudadana
        'CC':    'Competencia ciudadana',
        'CC1':   'CC1 — Interpreta y comprende la realidad histórica, social y política del mundo',
        'CC2':   'CC2 — Comprende y analiza problemas éticos fundamentales y de actualidad',
        'CC3':   'CC3 — Aplica estrategias de análisis sistemático y crítico de la información',
        'CC4':   'CC4 — Comprende las diferentes realidades de un mundo global e interdependiente',
        // Competencia emprendedora
        'CE':    'Competencia emprendedora',
        'CE1':   'CE1 — Analiza necesidades y oportunidades afrontando retos con sentido crítico y ético',
        'CE2':   'CE2 — Evalúa las fortalezas y debilidades propias con vistas al emprendimiento',
        'CE3':   'CE3 — Desarrolla un proyecto emprendedor individual o colectivo buscando cooperación',
        'CE7':   'CE7 — Desarrolla ideas innovadoras y creativas con valor para la sociedad',
        // Competencia en conciencia y expresión culturales
        'CCEC':    'Competencia en conciencia y expresión culturales',
        'CCEC1':   'CCEC1 — Conoce, aprecia críticamente y respeta el patrimonio cultural y artístico',
        'CCEC2':   'CCEC2 — Disfruta, respeta y valora críticamente las manifestaciones culturales y artísticas',
        'CCEC3':   'CCEC3 — Expresa ideas, sentimientos y emociones por medio de producciones culturales y artísticas',
        'CCEC3.1': 'CCEC3.1 — Desarrolla la creatividad y el sentido estético para enriquecer la comunicación',
        'CCEC3.2': 'CCEC3.2 — Respeta e interpreta el patrimonio cultural y artístico en su contexto sociohistórico',
        'CCEC4':   'CCEC4 — Define e implementa acciones de responsabilidad cultural y artística',
        'CCEC4.1': 'CCEC4.1 — Conoce y aplica los derechos de autoría y respeta la propiedad intelectual',
        'CCEC4.2': 'CCEC4.2 — Participa de forma comprometida y creativa en proyectos culturales y artísticos'
    };

    /**
     * Resolves a competencia-clave / descriptor code to its display text.
     * A dataset may ship its own catalog under the reserved top-level
     * `descriptors` key (e.g. the Comunitat Valenciana publishes the perfil
     * d'eixida descriptors in Valencian); when present it overrides the shared
     * Castilian CC_DESCRIPTIONS default, falling back per-code.
     */
    function descriptorText(code) {
        var ov = rawData && rawData.descriptors;
        return (ov && ov[code]) || CC_DESCRIPTIONS[code] || code;
    }

    /**
     * Denormalizes the active dataset's descriptor overrides for the codes
     * actually used by the current selections; stored on save so the standalone
     * export renders the right tooltips even through its fallback path.
     */
    function collectUsedDescriptors() {
        var ov = rawData && rawData.descriptors;
        if (!ov) return {};
        var used = {};
        selections.forEach(function (sel) {
            (sel.competenciasClave || []).forEach(function (cc) {
                if (ov[cc] != null) used[cc] = ov[cc];
            });
        });
        return used;
    }

    // ════════════════════════════════════════════════════════════════
    // STATE  (one instance per iDevice node on the page)
    // ════════════════════════════════════════════════════════════════

    var ideviceBody    = null;  // the <article> DOM element
    var instanceId     = null;  // idevice-id attribute value

    /**
     * Lifecycle of the open edition, captured in `init()`.
     *
     * The editor is written as free functions inside this closure, so they
     * cannot reach `this.$lifecycle`. Each registration captures the value in a
     * local first, which binds the resource to the edition that created it even
     * if a later edition overwrites this variable.
     *
     * @type {Object|null}
     */
    var lifecycle = null;
    /** Removes the document-level Escape handler of the current registration. */
    var removeKeyDownListener = null;

    var currentDataset = DEFAULT_DATASET;
    var rawData        = null;  // parsed JSON from active dataset
    var dataCache      = {};    // { datasetId: parsedJSON }
    var dataPromises   = {};    // in-flight fetch promises

    var selectedEtapa  = null;
    var selectedNivel  = null;
    var selectedMateria = null; // { codArea, denominacion }
    var activeTab      = 'competencias';

    /** @type {Map<string, Object>} selectionId → selection object */
    var selections = new Map();

    // ════════════════════════════════════════════════════════════════
    // DATA LOADING
    // ════════════════════════════════════════════════════════════════

    function getDataset(id) {
        return DATASETS.find(function (d) { return d.id === id; });
    }

    /**
     * Whether the given dataset maps descriptores operativos individually to
     * each criterio de evaluación (true → render the criterio's descriptors as
     * fixed badges) or only at the competencia level (false → let the teacher
     * pick the applicable descriptors per criterio via checkboxes).
     */
    function datasetHasPerCriterionDescriptors(id) {
        var ds = getDataset(id);
        return !!(ds && ds.descriptorsPerCriterion);
    }

    /**
     * Whether competencia-level descriptor links should be visible while
     * browsing the curriculum. The selection panel still lets the teacher
     * choose the descriptors that apply to each selected criterio.
     */
    function datasetShowsCompetencyDescriptors(id) {
        var ds = getDataset(id);
        return !!(ds && ds.showDescriptorsAtCompetency);
    }

    /**
     * Resolves a path like '../data/lomloe-canarias.json' relative to the
     * iDevice edition script URL, handling eXeLearning API, HTTP and file:// cases.
     */
    function resolveEditionResource(relativePath) {
        // 1. Use eXe.app infrastructure (most reliable: handles BASE_PATH and API paths)
        if (typeof eXe !== 'undefined' && eXe.app &&
            typeof eXe.app.getIdeviceInstalled === 'function') {
            var idevice = eXe.app.getIdeviceInstalled('lomloe');
            if (idevice && typeof idevice.getResourceServicePath === 'function') {
                var basePath = idevice.pathEdition || idevice.path || '';
                if (basePath) {
                    var resolved = resolveRelativePath(basePath, relativePath);
                    return idevice.getResourceServicePath(resolved);
                }
            }
        }
        // 2. Resolve from current script element src attribute (raw value, not DOM property)
        var scripts = document.getElementsByTagName('script');
        for (var i = 0; i < scripts.length; i++) {
            var src = scripts[i].getAttribute('src') || '';
            if (src.indexOf('lomloe.js') !== -1 && src.indexOf('/edition/') !== -1) {
                var lastSlash = src.lastIndexOf('/');
                if (lastSlash !== -1) {
                    var base = src.substring(0, lastSlash + 1);
                    try {
                        var fullBase = new URL(base, window.location.href).href;
                        return new URL(relativePath, fullBase).pathname;
                    } catch (e) {
                        return resolveRelativePath(base, relativePath);
                    }
                }
            }
        }
        // 3. Resolve from window location
        return resolveRelativePath(window.location.href, relativePath);
    }

    function resolveRelativePath(base, relative) {
        // Remove trailing slash and query/hash, then split into segments
        var baseClean = base.replace(/\/$/, '').split('?')[0].split('#')[0];
        var baseParts = baseClean.split('/');
        relative.split('/').forEach(function (part) {
            if (part === '..') {
                baseParts.pop();
            } else if (part !== '.' && part !== '') {
                baseParts.push(part);
            }
        });
        return baseParts.join('/');
    }

    function loadData(datasetId) {
        if (dataCache[datasetId]) {
            return Promise.resolve(dataCache[datasetId]);
        }
        if (dataPromises[datasetId]) {
            return dataPromises[datasetId];
        }

        var ds = getDataset(datasetId);
        if (!ds || !ds.available) {
            return Promise.reject(new Error('Dataset not available: ' + datasetId));
        }

        var url = resolveEditionResource(ds.file);

        var promise = fetchJsonMaybeGzipped(url).then(function (data) {
            dataCache[datasetId] = data;
            delete dataPromises[datasetId];
            return data;
        }).catch(function (err) {
            delete dataPromises[datasetId];
            throw err;
        });

        dataPromises[datasetId] = promise;
        return promise;
    }

    // Tries <url>.zst first (decompressed in-browser via fzstd, see
    // public/libs/fzstd/fzstd.umd.js), falls back to raw <url> for dev
    // (uncompressed) and browsers/sessions where fzstd isn't loaded.
    function fetchJsonMaybeGzipped(url) {
        // Aborted with the edition, so a dataset download cannot keep running
        // against an editor that no longer exists.
        var lc = lifecycle;
        var opts = lc ? { signal: lc.signal } : {};
        var canDecompressZstd = typeof window !== 'undefined'
            && typeof window.fzstd !== 'undefined'
            && typeof fetch === 'function';
        var zstPromise = canDecompressZstd
            ? fetch(url + '.zst', opts).then(function (r) {
                if (!r.ok) throw new Error('zst HTTP ' + r.status);
                return r.arrayBuffer();
            }).then(function (buf) {
                var decompressed = window.fzstd.decompress(new Uint8Array(buf));
                return JSON.parse(new TextDecoder().decode(decompressed));
            })
            : Promise.reject(new Error('fzstd unavailable'));
        // An abort is a decision, not a failure: once the edition closed, no
        // tier may fall back to the next one and start new network work.
        function stopIfClosed(err) {
            if (lc && !lc.isActive()) throw (lc.signal && lc.signal.reason) || err;
        }
        return zstPromise.catch(function (err) {
            stopIfClosed(err);
            if (typeof fetch === 'function') {
                return fetch(url, opts).then(function (r) {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.json();
                }).catch(function (fetchErr) {
                    stopIfClosed(fetchErr);
                    return loadViaXHR(url, lc);
                });
            }
            return loadViaXHR(url, lc);
        });
    }

    // `lc` is passed in, not read from the module variable: by the time a
    // fallback runs, a later edition may have replaced `lifecycle`.
    function loadViaXHR(url, lc) {
        return new Promise(function (resolve, reject) {
            var xhr = new XMLHttpRequest();
            // Aborted with the edition, like the fetch paths above.
            if (lc) lc.ownInstance(xhr, 'abort');
            xhr.open('GET', url, true);
            xhr.onload = function () {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try { resolve(JSON.parse(xhr.responseText)); }
                    catch (e) { reject(e); }
                } else {
                    reject(new Error('XHR ' + xhr.status));
                }
            };
            xhr.onerror = function () { reject(new Error('Network error')); };
            xhr.send();
        });
    }

    // ════════════════════════════════════════════════════════════════
    // DATA ACCESSORS
    // ════════════════════════════════════════════════════════════════

    // Canonical stage order. Each entry lists the substrings that identify the
    // stage. Matching is lower-cased and accent-insensitive (see foldEtapa), so
    // the Castilian abbreviation ("ESO"), the full official Castilian name
    // ("Educación Secundaria Obligatoria") and the co-official-language spelling
    // ("Educació Secundària Obligatòria", "Batxillerat", "Primària",
    // "Haur Hezkuntza", "Lehen Hezkuntza", "Derrigorrezko Bigarren Hezkuntza")
    // all resolve to the same rank. Without the full-name/co-official synonyms a
    // regional dataset that uses official stage names (e.g. Navarra, Comunitat
    // Valenciana, Euskadi) would mis-sort — "Educación Secundaria Obligatoria"
    // matched no token and fell behind "Bachillerato" in the stage selector.
    var ETAPA_ORDER = [
        ['infantil', 'haur'],
        ['primaria', 'lehen'],
        ['eso', 'secundaria', 'bigarren'],
        ['bachillerato', 'batxillerat', 'batxilergo'],
    ];

    // Reserved top-level keys in a dataset JSON that are NOT etapa tabs (e.g. a
    // per-dataset `descriptors` override catalog). Keep in sync with the same
    // list in edition/lomloe.test.js (walkAreas).
    var RESERVED_DATASET_KEYS = ['descriptors'];
    function isEtapaKey(k) { return RESERVED_DATASET_KEYS.indexOf(k) === -1; }

    // Lower-case and strip combining diacritics so accented co-official spellings
    // ("Primària", "Secundària", "Obligatòria") match the ASCII order tokens.
    function foldEtapa(s) {
        return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    function etapaRank(name) {
        var folded = foldEtapa(name);
        for (var i = 0; i < ETAPA_ORDER.length; i++) {
            var tokens = ETAPA_ORDER[i];
            for (var j = 0; j < tokens.length; j++) {
                if (folded.indexOf(tokens[j]) !== -1) return i;
            }
        }
        return ETAPA_ORDER.length;
    }

    function getEtapas() {
        if (!rawData) return [];
        // Array.prototype.sort is stable, so unknown stages keep insertion order.
        return Object.keys(rawData).filter(isEtapaKey).sort(function (a, b) {
            return etapaRank(a) - etapaRank(b);
        });
    }

    function getNiveles(etapa) {
        return (rawData && rawData[etapa]) ? Object.keys(rawData[etapa]) : [];
    }

    /**
     * Return the user-facing level label while preserving the canonical key used
     * for data access and persisted selection identifiers.
     */
    function getNivelLabel(nivel) {
        var dataset = getDataset(currentDataset);
        var labels = dataset && dataset.nivelLabels;
        return (labels && labels[nivel]) || nivel;
    }

    function getMaterias(etapa, nivel) {
        if (!rawData || !rawData[etapa] || !rawData[etapa][nivel]) return [];
        var allow = getCourseSubjectFilter(currentDataset, nivel);
        return Object.entries(rawData[etapa][nivel])
            .filter(function (pair) {
                return !allow || allow.indexOf(pair[0]) !== -1;
            })
            .map(function (pair) {
                return { codArea: pair[0], denominacion: pair[1].denominacion || pair[0] };
            });
    }

    function getSabereBloques(etapa, nivel, codArea) {
        try {
            return rawData[etapa][nivel][codArea].saberes_basicos.bloques || {};
        } catch (e) { return {}; }
    }

    function getCompetencias(etapa, nivel, codArea) {
        try {
            return rawData[etapa][nivel][codArea].competencias_especificas || {};
        } catch (e) { return {}; }
    }

    // ════════════════════════════════════════════════════════════════
    // SELECTION IDs  (using unit-separator \x1F to avoid collisions)
    // ════════════════════════════════════════════════════════════════

    var SEP = '\x1F';

    function saberSelId(etapa, nivel, codArea, bloque, nombre) {
        return ['saber', etapa, nivel, codArea, bloque, nombre].join(SEP);
    }

    function criterioSelId(etapa, nivel, codArea, codigoComp, codigoCriterio) {
        return ['criterio', etapa, nivel, codArea, codigoComp, codigoCriterio].join(SEP);
    }

    function matGroupKey(etapa, nivel, codArea) {
        return etapa + SEP + nivel + SEP + codArea;
    }

    /** Count selections for a given materia (for the badge). */
    function countSelectionsForMateria(etapa, nivel, codArea) {
        var key = matGroupKey(etapa, nivel, codArea);
        var n = 0;
        selections.forEach(function (sel) {
            if (matGroupKey(sel.etapa, sel.nivel, sel.codArea) === key) n++;
        });
        return n;
    }

    // ════════════════════════════════════════════════════════════════
    // HTML HELPERS
    // ════════════════════════════════════════════════════════════════

    function esc(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function q(id) { return ideviceBody ? ideviceBody.querySelector('#' + id) : null; }
    function qa(sel) { return ideviceBody ? Array.from(ideviceBody.querySelectorAll(sel)) : []; }

    /** Returns data-lomloe-tip attribute consumed by the popover-based tooltip controller. */
    // Saber tooltip: its heading texts joined, from the first level down to its own.
    function saberTip(saber) {
        return [saber.subtitulo1, saber.subtitulo2, saber.subtitulo3].filter(Boolean).join(' — ');
    }

    function tipAttr(text) {
        if (!text) return '';
        return ' data-lomloe-tip="' + esc(text) + '"';
    }

    // ────────────────────────────────────────────────────────────────
    // Tooltip controller — single popover element rendered in the top
    // layer (when supported), positioned by JS so it escapes the
    // overflow/stacking context of every parent. Idempotent: shared
    // across all LOMLOE iDevice instances mounted on the page.
    // ────────────────────────────────────────────────────────────────
    function installTooltipController(doc) {
        doc = doc || (typeof document !== 'undefined' ? document : null);
        if (!doc || !doc.body || doc.__lomloeTipBound) return;
        doc.__lomloeTipBound = true;

        var hasPopover = typeof doc.body.showPopover === 'function';
        var tip = null;
        var current = null;

        function ensureTip() {
            if (tip && tip.isConnected) return tip;
            tip = doc.getElementById('lomloe-tooltip');
            if (!tip) {
                tip = doc.createElement('div');
                tip.id = 'lomloe-tooltip';
                if (hasPopover) tip.setAttribute('popover', 'manual');
                else tip.hidden = true;
                doc.body.appendChild(tip);
            }
            return tip;
        }

        function position(target) {
            if (!tip || !target || !target.getBoundingClientRect) return;
            var r = target.getBoundingClientRect();
            var tr = tip.getBoundingClientRect();
            var vw = (typeof window !== 'undefined' && window.innerWidth) || doc.documentElement.clientWidth || 0;
            var vh = (typeof window !== 'undefined' && window.innerHeight) || doc.documentElement.clientHeight || 0;
            var gap = 8;
            var top = r.bottom + gap;
            if (top + tr.height > vh - 4 && r.top - gap - tr.height >= 4) {
                top = r.top - gap - tr.height;
            }
            // Clamp vertically so a tall tooltip (long criteria definitions) is
            // never clipped at the bottom edge — pin it just inside the viewport
            // when it fits neither fully below nor above the target.
            if (vh && top + tr.height > vh - 4) top = Math.max(4, vh - 4 - tr.height);
            if (top < 4) top = 4;
            var left = r.left + (r.width / 2) - (tr.width / 2);
            if (left < 4) left = 4;
            if (left + tr.width > vw - 4) left = Math.max(4, vw - 4 - tr.width);
            tip.style.left = left + 'px';
            tip.style.top  = top + 'px';
        }

        function show(target) {
            var text = target.getAttribute('data-lomloe-tip');
            if (!text) return;
            ensureTip();
            tip.textContent = text;
            if (hasPopover) {
                try { if (!tip.matches(':popover-open')) tip.showPopover(); } catch (e) {}
            } else {
                tip.hidden = false;
            }
            position(target);
        }

        function hide() {
            if (!tip) return;
            if (hasPopover) {
                try { if (tip.matches(':popover-open')) tip.hidePopover(); } catch (e) {}
            } else {
                tip.hidden = true;
            }
        }

        function onOver(e) {
            var t = e.target && e.target.closest && e.target.closest('[data-lomloe-tip]');
            if (!t || t === current) return;
            current = t;
            show(t);
        }

        function onOut(e) {
            if (!current) return;
            var related = e.relatedTarget;
            if (related && (related === current || (current.contains && current.contains(related)))) return;
            var next = related && related.closest && related.closest('[data-lomloe-tip]');
            if (next) { current = next; show(next); }
            else { current = null; hide(); }
        }

        function onScrollOrResize() {
            if (current) position(current);
        }

        // Deliberately NOT owned by the edition lifecycle: a page-scoped
        // singleton whose `__lomloeTipBound` guard is shared with export/, so
        // releasing it on close would kill every other LOMLOE tooltip on the
        // page with nothing able to reinstall it. It captures no edition state.
        doc.addEventListener('mouseover', onOver, true);
        doc.addEventListener('mouseout',  onOut,  true);
        doc.addEventListener('focusin',   onOver, true);
        doc.addEventListener('focusout',  onOut,  true);
        if (typeof window !== 'undefined') {
            window.addEventListener('scroll', onScrollOrResize, true);
            window.addEventListener('resize', onScrollOrResize, true);
        }
    }

    // ════════════════════════════════════════════════════════════════
    // UI SHELL  (rendered once; inner sections re-rendered on change)
    // ════════════════════════════════════════════════════════════════

    function buildShell() {
        var uid = instanceId;

        function datasetOption(ds, text) {
            var sel = (ds.id === currentDataset) ? ' selected' : '';
            var dis = ds.available ? '' : ' disabled';
            return '<option value="' + esc(ds.id) + '"' + sel + dis + '>' + esc(text) + '</option>';
        }
        function datasetGroup(label, list) {
            return '<optgroup label="' + esc(label) + '">' + list.map(function (ds) {
                return datasetOption(ds, ds.label.replace(/^LOMLOE — /, ''));
            }).join('') + '</optgroup>';
        }
        // State curriculum first, then its territorial concretions (#2631).
        var regional = DATASETS.filter(function (ds) {
            return ds.community && ds.id !== 'ES-EFP';
        }).sort(function (a, b) {
            return a.label.localeCompare(b.label);
        });
        var datasetOptions = DATASETS.filter(function (ds) { return !ds.community; })
            .map(function (ds) { return datasetOption(ds, ds.label); }).join('') +
            datasetGroup(_('Autonomous Communities'), regional) +
            datasetGroup(_('Ministry-managed territory (MEFPD)'), DATASETS.filter(function (ds) {
                return ds.id === 'ES-EFP';
            }));

        ideviceBody.innerHTML = [
            '<div class="lomloe-editor" id="lomloe-editor-' + uid + '">',

            // ── Header ───────────────────────────────────────────
            '<div class="lomloe-header">',
            '  <label>',
            '    <span>' + _('Legal framework:') + '</span>',
            '    <select id="lomloe-fw-' + uid + '" disabled>',
            '      <option value="lomloe">LOMLOE (España)</option>',
            '    </select>',
            '  </label>',
            '  <label>',
            '    <span>' + _('Specification:') + '</span>',
            '    <select id="lomloe-ds-' + uid + '">' + datasetOptions + '</select>',
            '  </label>',
            '</div>',

            // ── Dataset not-available notice (shown when needed) ─
            '<div class="lomloe-dataset-notice" id="lomloe-notice-' + uid + '" hidden>',
            '  ⚠️ ' + _('This dataset is not available yet. It will be added in an upcoming version.'),
            '</div>',

            // ── Two-column layout ────────────────────────────────
            '<div class="lomloe-layout">',

            //   LEFT: browser panel
            '  <section class="lomloe-panel lomloe-browser" id="lomloe-browser-' + uid + '">',
            '    <div class="lomloe-panel-header">' + _('Curriculum elements selector') + '</div>',
            '    <div id="lomloe-loading-' + uid + '" class="lomloe-loading">' + _('Loading curriculum data…') + '</div>',
            '    <div id="lomloe-browser-body-' + uid + '" class="lomloe-browser-body" hidden>',
            '      <!-- Etapa buttons -->',
            '      <div class="lomloe-etapa-bar" id="lomloe-etapas-' + uid + '"></div>',
            '      <!-- Nivel buttons -->',
            '      <div class="lomloe-nivel-bar" id="lomloe-niveles-' + uid + '"></div>',
            '      <!-- Materia list + content -->',
            '      <div class="lomloe-materia-content">',
            '        <div class="lomloe-materia-col">',
            '          <input class="lomloe-materia-search" id="lomloe-mat-search-' + uid + '"',
            '            type="search" placeholder="' + _('Filter…') + '" autocomplete="off">',
            '          <ul class="lomloe-materia-list" id="lomloe-mat-list-' + uid + '"></ul>',
            '        </div>',
            '        <div class="lomloe-content-col">',
            '          <div class="lomloe-tabs">',
            '            <button class="lomloe-tab-btn active" data-tab="competencias" id="lomloe-tab-comp-' + uid + '">',
            '              🎯 ' + _('Assessment criteria'),
            '            </button>',
            '            <button class="lomloe-tab-btn" data-tab="saberes" id="lomloe-tab-sab-' + uid + '">',
            '              📚 ' + _('Basic knowledge'),
            '            </button>',
            '          </div>',
            '          <div class="lomloe-tab-content" id="lomloe-content-' + uid + '">',
            '            <div class="lomloe-no-materia" id="lomloe-no-mat-' + uid + '">',
            '              ← ' + _('Select a subject'),
            '            </div>',
            '            <div id="lomloe-items-' + uid + '" hidden></div>',
            '          </div>',
            '        </div>',
            '      </div>',
            '    </div>',
            '  </section>',

            //   RIGHT: selections panel
            '  <aside class="lomloe-panel lomloe-selected-panel">',
            '    <div class="lomloe-selected-header">',
            '      <span>' + _('Selected') + '</span>',
            '      <span class="lomloe-selected-count" id="lomloe-sel-count-' + uid + '">0</span>',
            '    </div>',
            '    <div class="lomloe-selected-list" id="lomloe-sel-list-' + uid + '">',
            '      <div class="lomloe-selected-empty">' + _('No elements selected yet.') + '</div>',
            '    </div>',
            '    <div class="lomloe-actions">',
            '      <button class="lomloe-btn lomloe-btn-primary" id="lomloe-preview-' + uid + '" disabled>',
            '        👁 ' + _('Summary preview'),
            '      </button>',
            '      <button class="lomloe-btn lomloe-btn-secondary" id="lomloe-reset-' + uid + '">',
            '        🔄 ' + _('Reset selection'),
            '      </button>',
            '    </div>',
            '  </aside>',

            '</div>', // .lomloe-layout

            // ── Modal: summary preview ───────────────────────────
            '<div class="lomloe-modal-overlay" id="lomloe-modal-' + uid + '" hidden role="dialog" aria-modal="true">',
            '  <div class="lomloe-modal-box">',
            '    <div class="lomloe-modal-top">',
            '      <h2>' + _('Curriculum foundations summary') + '</h2>',
            '      <button class="lomloe-modal-close" id="lomloe-modal-close-' + uid + '" aria-label="' + _('Close') + '">✕</button>',
            '    </div>',
            '    <div class="lomloe-modal-body" id="lomloe-modal-body-' + uid + '"></div>',
            '  </div>',
            '</div>',

            '</div>' // .lomloe-editor
        ].join('\n');

        attachEvents();
    }

    // ════════════════════════════════════════════════════════════════
    // EVENT WIRING
    // ════════════════════════════════════════════════════════════════

    function attachEvents() {
        var uid = instanceId;

        // Dataset selector
        var dsSelect = q('lomloe-ds-' + uid);
        if (dsSelect) {
            dsSelect.addEventListener('change', function () {
                onDatasetChange(this.value);
            });
        }

        // Etapa bar (event delegation)
        var etapaBar = q('lomloe-etapas-' + uid);
        if (etapaBar) {
            etapaBar.addEventListener('click', function (e) {
                var btn = e.target.closest('.lomloe-etapa-btn');
                if (btn) onEtapaClick(btn.dataset.etapa);
            });
        }

        // Nivel bar (event delegation)
        var nivelBar = q('lomloe-niveles-' + uid);
        if (nivelBar) {
            nivelBar.addEventListener('click', function (e) {
                var btn = e.target.closest('.lomloe-nivel-btn');
                if (btn) onNivelClick(btn.dataset.nivel);
            });
        }

        // Materia search
        var matSearch = q('lomloe-mat-search-' + uid);
        if (matSearch) {
            matSearch.addEventListener('input', function () {
                renderMateriaList(this.value.toLowerCase());
            });
        }

        // Materia list (event delegation)
        var matList = q('lomloe-mat-list-' + uid);
        if (matList) {
            matList.addEventListener('click', function (e) {
                var item = e.target.closest('.lomloe-materia-item');
                if (item) onMateriaClick(item.dataset.codarea, item.dataset.denominacion);
            });
        }

        // Tab buttons
        var tabs = qa('.lomloe-tab-btn');
        tabs.forEach(function (btn) {
            btn.addEventListener('click', function () {
                onTabClick(this.dataset.tab);
            });
        });

        // Content area: saberes checkboxes + block collapse (delegation)
        var itemsArea = q('lomloe-items-' + uid);
        if (itemsArea) {
            itemsArea.addEventListener('change', function (e) {
                if (e.target.type === 'checkbox') {
                    onCheckboxChange(e.target);
                }
            });
            itemsArea.addEventListener('click', function (e) {
                var blockHdr = e.target.closest('.lomloe-block-header');
                if (blockHdr) toggleBlock(blockHdr);
                var compHdr = e.target.closest('.lomloe-comp-header');
                if (compHdr) toggleComp(compHdr);
                // Click anywhere on a saber/criterio row toggles its checkbox
                if (e.target.type !== 'checkbox') {
                    var row = e.target.closest('.lomloe-saber-item, .lomloe-criterio-item');
                    if (row) {
                        var cb = row.querySelector('input[type="checkbox"]');
                        if (cb) {
                            cb.checked = !cb.checked;
                            onCheckboxChange(cb);
                        }
                    }
                }
            });
        }

        // Selected list: partial/remove (delegation)
        var selList = q('lomloe-sel-list-' + uid);
        if (selList) {
            selList.addEventListener('change', function (e) {
                var selId = e.target.dataset.selid;
                if (!selId) return;
                if (e.target.classList.contains('lomloe-partial-cb')) {
                    onPartialChange(selId, e.target.checked);
                } else if (e.target.classList.contains('lomloe-desc-cb')) {
                    onDescriptorToggle(selId, e.target.dataset.cc, e.target.checked);
                }
            });
            selList.addEventListener('click', function (e) {
                var btn = e.target.closest('.lomloe-sel-remove');
                if (btn) onRemoveSelection(btn.dataset.selid);
            });
        }

        // Preview button
        var previewBtn = q('lomloe-preview-' + uid);
        if (previewBtn) {
            previewBtn.addEventListener('click', openModal);
        }

        // Reset button
        var resetBtn = q('lomloe-reset-' + uid);
        if (resetBtn) {
            resetBtn.addEventListener('click', onReset);
        }

        // Modal close
        var modalClose = q('lomloe-modal-close-' + uid);
        if (modalClose) {
            modalClose.addEventListener('click', closeModal);
        }

        var modal = q('lomloe-modal-' + uid);
        if (modal) {
            modal.addEventListener('click', function (e) {
                if (e.target === modal) closeModal();
            });
        }

        // Global Escape key. `document` outlives the edition form, so the
        // listener is owned by the lifecycle and removed when the editor
        // closes; the previous registration is dropped first to prevent
        // duplicates on re-init.
        if (removeKeyDownListener) removeKeyDownListener();
        removeKeyDownListener = lifecycle.addEventListener(
            document,
            'keydown',
            onKeyDown
        );
    }

    function onKeyDown(e) {
        if (e.key === 'Escape') closeModal();
    }

    // ════════════════════════════════════════════════════════════════
    // EVENT HANDLERS
    // ════════════════════════════════════════════════════════════════

    function onDatasetChange(id) {
        var ds = getDataset(id);
        var notice = q('lomloe-notice-' + instanceId);
        if (!ds || !ds.available) {
            if (notice) notice.hidden = false;
            return;
        }
        if (notice) notice.hidden = true;
        currentDataset = id;
        rawData = null;
        selectedEtapa = null;
        selectedNivel = null;
        selectedMateria = null;
        showLoading();
        loadAndRender();
    }

    function onEtapaClick(etapa) {
        selectedEtapa = etapa;
        selectedNivel = null;
        selectedMateria = null;
        renderEtapaBar();
        renderNivelBar();
        renderMateriaList();
        clearContent();
    }

    function onNivelClick(nivel) {
        selectedNivel = nivel;
        selectedMateria = null;
        renderNivelBar();
        renderMateriaList();
        clearContent();
    }

    function onMateriaClick(codArea, denominacion) {
        selectedMateria = { codArea: codArea, denominacion: denominacion };
        renderMateriaList();  // refresh badges
        renderContent();
    }

    function onTabClick(tab) {
        activeTab = tab;
        qa('.lomloe-tab-btn').forEach(function (b) {
            b.classList.toggle('active', b.dataset.tab === tab);
        });
        renderContent();
    }

    function onCheckboxChange(checkbox) {
        var type = checkbox.dataset.type;
        var id = checkbox.dataset.id;
        if (type === 'saber') {
            toggleSaber(id, checkbox.checked);
        } else if (type === 'criterio') {
            toggleCriterio(id, checkbox.checked);
        }
    }

    function toggleSaber(selId, checked) {
        if (!checked) {
            selections.delete(selId);
        } else if (!selections.has(selId)) {
            // Decode the ID to reconstruct the full saber object
            var parts = selId.split(SEP);
            // parts: ['saber', etapa, nivel, codArea, bloque, nombre]
            var etapa   = parts[1];
            var nivel   = parts[2];
            var codArea = parts[3];
            var bloque  = parts[4];
            var nombre  = parts[5];
            // Look up saber data
            var bloques = getSabereBloques(etapa, nivel, codArea);
            var items = bloques[bloque] || [];
            var saber = items.find(function (s) { return s.nombre === nombre; }) || {};
            var matDenom = '';
            try { matDenom = rawData[etapa][nivel][codArea].denominacion || codArea; } catch (e) {}
            selections.set(selId, {
                id: selId,
                type: 'saber',
                dataset: currentDataset,
                etapa: etapa,
                nivel: nivel,
                codArea: codArea,
                denominacion: matDenom,
                bloque: bloque,
                nombre: nombre,
                subtitulo1: saber.subtitulo_nivel_1 || '',
                subtitulo2: saber.subtitulo_nivel_2 || '',
                subtitulo3: saber.subtitulo_nivel_3 || ''
            });
        }
        refreshMateriaSelBadge();
        renderSelectedPanel();
    }

    function toggleCriterio(selId, checked) {
        if (!checked) {
            selections.delete(selId);
        } else if (!selections.has(selId)) {
            var parts = selId.split(SEP);
            // parts: ['criterio', etapa, nivel, codArea, codigoComp, codigoCriterio]
            var etapa          = parts[1];
            var nivel          = parts[2];
            var codArea        = parts[3];
            var codigoComp     = parts[4];
            var codigoCriterio = parts[5];
            var comps = getCompetencias(etapa, nivel, codArea);
            var comp = comps[codigoComp] || {};
            var criterios = comp.criterios_evaluacion || [];
            var crit = criterios.find(function (c) { return c.codigo === codigoCriterio; }) || {};
            var matDenom = '';
            try { matDenom = rawData[etapa][nivel][codArea].denominacion || codArea; } catch (e) {}
            var critDescriptors = crit.competencias_clave || [];
            var perCriterion = datasetHasPerCriterionDescriptors(currentDataset);
            var sel = {
                id: selId,
                type: 'criterio',
                dataset: currentDataset,
                etapa: etapa,
                nivel: nivel,
                codArea: codArea,
                denominacion: matDenom,
                codigoComp: codigoComp,
                descripcionComp: comp.descripcion || '',
                codigoCriterio: codigoCriterio,
                descripcionCriterio: crit.descripcion || '',
                // Per-criterion datasets (Canarias): descriptors are an
                // authoritative fixed list. Other datasets: start empty and let
                // the teacher choose from descriptorOptions via checkboxes.
                competenciasClave: perCriterion ? critDescriptors : [],
                partial: false
            };
            if (!perCriterion) {
                sel.descriptorOptions = critDescriptors.slice();
            }
            selections.set(selId, sel);
        }
        refreshMateriaSelBadge();
        renderSelectedPanel();
    }

    function onPartialChange(selId, checked) {
        if (selections.has(selId)) {
            selections.get(selId).partial = checked;
        }
    }

    /**
     * Adds/removes an operational descriptor code from a criterio selection
     * (checkbox mode only). Keeps the chosen subset ordered by descriptorOptions.
     */
    function onDescriptorToggle(selId, cc, checked) {
        var sel = selections.get(selId);
        if (!sel) return;
        var chosen = sel.competenciasClave || [];
        if (checked) {
            if (chosen.indexOf(cc) === -1) chosen.push(cc);
        } else {
            chosen = chosen.filter(function (c) { return c !== cc; });
        }
        // Preserve the canonical order from the available options.
        var options = sel.descriptorOptions || chosen;
        sel.competenciasClave = options.filter(function (c) {
            return chosen.indexOf(c) !== -1;
        });
    }

    function onRemoveSelection(selId) {
        selections.delete(selId);
        // Uncheck the matching checkbox if visible
        var cb = ideviceBody && ideviceBody.querySelector(
            'input[type="checkbox"][data-id="' + CSS.escape(selId) + '"]'
        );
        if (cb) cb.checked = false;
        refreshMateriaSelBadge();
        renderSelectedPanel();
    }

    function onReset() {
        if (selections.size === 0) return;
        if (!window.confirm(_('Reset all selections? Changes will be lost.'))) return;
        selections.clear();
        // Uncheck all visible checkboxes
        qa('input[type="checkbox"][data-id]').forEach(function (cb) { cb.checked = false; });
        renderMateriaList();
        renderSelectedPanel();
    }

    function toggleBlock(header) {
        header.classList.toggle('collapsed');
        var items = header.nextElementSibling;
        if (items) items.classList.toggle('hidden');
    }

    function toggleComp(header) {
        header.classList.toggle('collapsed');
        var criterios = header.nextElementSibling;
        if (criterios) criterios.classList.toggle('hidden');
    }

    // ════════════════════════════════════════════════════════════════
    // RENDER: BROWSER SECTIONS
    // ════════════════════════════════════════════════════════════════

    function showLoading() {
        var loading = q('lomloe-loading-' + instanceId);
        var body    = q('lomloe-browser-body-' + instanceId);
        if (loading) loading.hidden = false;
        if (body)    body.hidden    = true;
    }

    function showBrowserBody() {
        var loading = q('lomloe-loading-' + instanceId);
        var body    = q('lomloe-browser-body-' + instanceId);
        if (loading) loading.hidden = true;
        if (body)    body.hidden    = false;
    }

    function renderEtapaBar() {
        var bar = q('lomloe-etapas-' + instanceId);
        if (!bar) return;
        var etapas = getEtapas();
        bar.innerHTML = etapas.map(function (e) {
            var active = (e === selectedEtapa) ? ' active' : '';
            return '<button class="lomloe-etapa-btn' + active + '" data-etapa="' + esc(e) + '">' + esc(e) + '</button>';
        }).join('');
    }

    function renderNivelBar() {
        var bar = q('lomloe-niveles-' + instanceId);
        if (!bar) return;
        if (!selectedEtapa) { bar.innerHTML = ''; return; }
        var niveles = getNiveles(selectedEtapa);
        bar.innerHTML = niveles.map(function (n) {
            var active = (n === selectedNivel) ? ' active' : '';
            return '<button class="lomloe-nivel-btn' + active + '" data-nivel="' + esc(n) + '">' + esc(getNivelLabel(n)) + '</button>';
        }).join('');
    }

    function renderMateriaList(filterText) {
        var list = q('lomloe-mat-list-' + instanceId);
        if (!list) return;
        if (!selectedEtapa || !selectedNivel) {
            list.innerHTML = '<li class="lomloe-materia-placeholder">' +
                _('Select stage and level') + '</li>';
            return;
        }
        var materias = getMaterias(selectedEtapa, selectedNivel);
        var filter = (filterText || '').toLowerCase().trim();
        if (filter) {
            materias = materias.filter(function (m) {
                return m.denominacion.toLowerCase().includes(filter) ||
                       m.codArea.toLowerCase().includes(filter);
            });
        }
        if (!materias.length) {
            list.innerHTML = '<li class="lomloe-materia-placeholder">' +
                _('No results') + '</li>';
            return;
        }
        list.innerHTML = materias.map(function (m) {
            var active = (selectedMateria && selectedMateria.codArea === m.codArea) ? ' active' : '';
            var count = countSelectionsForMateria(selectedEtapa, selectedNivel, m.codArea);
            var badge = count > 0 ? '<span class="lomloe-sel-count">' + count + '</span>' : '';
            return '<li class="lomloe-materia-item' + active + '" ' +
                'data-codarea="' + esc(m.codArea) + '" ' +
                'data-denominacion="' + esc(m.denominacion) + '">' +
                esc(m.denominacion) + badge +
                '</li>';
        }).join('');
    }

    function refreshMateriaSelBadge() {
        if (!selectedEtapa || !selectedNivel) return;
        // Re-render just the badges in the materia list without resetting scroll/selection
        var matSearch = q('lomloe-mat-search-' + instanceId);
        var filter = matSearch ? matSearch.value : '';
        renderMateriaList(filter);
    }

    function clearContent() {
        var noMat  = q('lomloe-no-mat-' + instanceId);
        var items  = q('lomloe-items-' + instanceId);
        if (noMat) noMat.hidden = false;
        if (items) { items.hidden = true; items.innerHTML = ''; }
    }

    function renderContent() {
        var noMat = q('lomloe-no-mat-' + instanceId);
        var items = q('lomloe-items-' + instanceId);
        if (!selectedMateria || !noMat || !items) return;
        noMat.hidden = true;
        items.hidden = false;
        if (activeTab === 'saberes') {
            items.innerHTML = buildSaberesHtml();
        } else {
            items.innerHTML = buildCompetenciasHtml();
        }
        // Restore checkbox states from current selections
        items.querySelectorAll('input[type="checkbox"][data-id]').forEach(function (cb) {
            cb.checked = selections.has(cb.dataset.id);
        });
    }

    // ════════════════════════════════════════════════════════════════
    // RENDER: SABERES
    // ════════════════════════════════════════════════════════════════

    function buildSaberesHtml() {
        if (!selectedMateria) return '';
        var bloques = getSabereBloques(selectedEtapa, selectedNivel, selectedMateria.codArea);
        var bloqueKeys = Object.keys(bloques);
        if (!bloqueKeys.length) {
            return '<div class="lomloe-no-materia">' + _('No basic knowledge for this subject.') + '</div>';
        }
        return bloqueKeys.map(function (bloque) {
            var items = bloques[bloque];
            var itemsHtml = items.map(function (saber) {
                var selId = saberSelId(selectedEtapa, selectedNivel, selectedMateria.codArea, bloque, saber.nombre);
                return [
                    '<div class="lomloe-saber-item">',
                    '  <input type="checkbox" data-type="saber" data-id="' + esc(selId) + '">',
                    '  <div class="lomloe-saber-texts">',
                    '    <span class="lomloe-saber-code">' + esc(saber.nombre) + '</span>',
                    saber.subtitulo_nivel_1
                        ? '<div class="lomloe-saber-s1">' + esc(saber.subtitulo_nivel_1) + '</div>'
                        : '',
                    saber.subtitulo_nivel_2
                        ? '<div class="lomloe-saber-s2">' + esc(saber.subtitulo_nivel_2) + '</div>'
                        : '',
                    saber.subtitulo_nivel_3
                        ? '<div class="lomloe-saber-s3">' + esc(saber.subtitulo_nivel_3) + '</div>'
                        : '',
                    '  </div>',
                    '</div>'
                ].join('');
            }).join('');

            return [
                '<div class="lomloe-block">',
                '  <div class="lomloe-block-header">',
                '    <span class="lomloe-block-toggle">▾</span>',
                '    <span>' + esc(bloque) + '</span>',
                '  </div>',
                '  <div class="lomloe-block-items">' + itemsHtml + '</div>',
                '</div>'
            ].join('');
        }).join('');
    }

    // ════════════════════════════════════════════════════════════════
    // RENDER: COMPETENCIAS
    // ════════════════════════════════════════════════════════════════

    function buildCompetenciasHtml() {
        if (!selectedMateria) return '';
        var comps = getCompetencias(selectedEtapa, selectedNivel, selectedMateria.codArea);
        var compKeys = Object.keys(comps);
        if (!compKeys.length) {
            return '<div class="lomloe-no-materia">' + _('No specific competencies for this subject.') + '</div>';
        }
        // Canarias has an authoritative per-criterio descriptor mapping. Euskadi
        // publishes descriptor links at competencia level, so those are shown
        // once per competencia while the selected-criterio panel keeps checkbox
        // mode for choosing the applicable subset.
        var showCritDescriptors = datasetHasPerCriterionDescriptors(currentDataset);
        var showCompDescriptors = datasetShowsCompetencyDescriptors(currentDataset);
        return compKeys.map(function (codComp) {
            var comp = comps[codComp];
            var criterios = comp.criterios_evaluacion || [];
            var compDescriptorCodes = [];
            if (showCompDescriptors) {
                criterios.forEach(function (crit) {
                    (crit.competencias_clave || []).forEach(function (cc) {
                        if (compDescriptorCodes.indexOf(cc) === -1) {
                            compDescriptorCodes.push(cc);
                        }
                    });
                });
            }
            var compDescriptorTags = compDescriptorCodes.map(function (cc) {
                return '<span class="lomloe-cc-tag" title="' +
                    esc(descriptorText(cc)) + '">' + esc(cc) + '</span>';
            }).join('');
            var criteriosHtml = criterios.map(function (crit) {
                var selId = criterioSelId(selectedEtapa, selectedNivel, selectedMateria.codArea, codComp, crit.codigo);
                var ccTags = !showCritDescriptors ? '' : (crit.competencias_clave || []).map(function (cc) {
                    var title = descriptorText(cc);
                    return '<span class="lomloe-cc-tag" title="' + esc(title) + '">' + esc(cc) + '</span>';
                }).join('');
                return [
                    '<div class="lomloe-criterio-item">',
                    '  <input type="checkbox" data-type="criterio" data-id="' + esc(selId) + '">',
                    '  <div class="lomloe-criterio-texts">',
                    '    <span class="lomloe-criterio-code">' + esc(crit.codigo) + '</span>',
                    '    <div class="lomloe-criterio-desc">' + esc(crit.descripcion) + '</div>',
                    ccTags ? '<div class="lomloe-cc-tags">' + ccTags + '</div>' : '',
                    '  </div>',
                    '</div>'
                ].join('');
            }).join('');

            return [
                '<div class="lomloe-comp-item">',
                '  <div class="lomloe-comp-header">',
                '    <span class="lomloe-comp-toggle">▾</span>',
                '    <span class="lomloe-comp-code">' + esc(codComp) + '</span>',
                '    <span class="lomloe-comp-desc">' + esc(comp.descripcion) + '</span>',
                '  </div>',
                compDescriptorTags
                    ? '  <div class="lomloe-cc-tags lomloe-comp-cc-tags">' + compDescriptorTags + '</div>'
                    : '',
                '  <div class="lomloe-criterios">' + criteriosHtml + '</div>',
                '</div>'
            ].join('');
        }).join('');
    }

    // ════════════════════════════════════════════════════════════════
    // RENDER: SELECTED PANEL
    // ════════════════════════════════════════════════════════════════

    function renderSelectedPanel() {
        var countEl = q('lomloe-sel-count-' + instanceId);
        var listEl  = q('lomloe-sel-list-' + instanceId);
        var previewBtn = q('lomloe-preview-' + instanceId);
        if (!listEl) return;

        var count = selections.size;
        if (countEl) countEl.textContent = count;
        if (previewBtn) previewBtn.disabled = (count === 0);

        if (count === 0) {
            listEl.innerHTML = '<div class="lomloe-selected-empty">' +
                _('No elements selected yet.') + '</div>';
            return;
        }

        // Group by materia
        var groups = new Map(); // groupKey → { label, items[] }
        selections.forEach(function (sel) {
            var key = matGroupKey(sel.etapa, sel.nivel, sel.codArea);
            if (!groups.has(key)) {
                groups.set(key, {
                    // Display the remapped (inclusive) level label; the raw
                    // sel.nivel remains the canonical grouping key above.
                    label: sel.etapa + ' · ' + getNivelLabel(sel.nivel) + ' · ' + sel.denominacion,
                    items: []
                });
            }
            groups.get(key).items.push(sel);
        });

        var html = '';
        groups.forEach(function (group) {
            html += '<div class="lomloe-selected-group-title">' + esc(group.label) + '</div>';
            group.items.forEach(function (sel) {
                html += buildSelItemHtml(sel);
            });
        });

        listEl.innerHTML = html;

        // Restore current partial values
        selections.forEach(function (sel) {
            var partialCb = listEl.querySelector(
                'input.lomloe-partial-cb[data-selid="' + CSS.escape(sel.id) + '"]'
            );
            if (partialCb) partialCb.checked = !!sel.partial;
        });

    }

    /**
     * For datasets without a per-criterio descriptor mapping, renders the
     * available operational descriptors as checkboxes so the teacher chooses
     * which apply to this criterio. Returns '' for per-criterion datasets
     * (Canarias) or when there are no descriptor options.
     */
    function buildDescriptorPickerHtml(sel) {
        if (datasetHasPerCriterionDescriptors(sel.dataset)) return '';
        var options = sel.descriptorOptions || [];
        if (!options.length) return '';
        var chosen = sel.competenciasClave || [];
        var boxes = options.map(function (cc) {
            var title = descriptorText(cc);
            var checked = chosen.indexOf(cc) !== -1 ? ' checked' : '';
            return [
                '<label class="lomloe-desc-cb-label"' + tipAttr(title) + '>',
                '  <input type="checkbox" class="lomloe-desc-cb" data-selid="' + esc(sel.id) + '" data-cc="' + esc(cc) + '"' + checked + '>',
                '  ' + esc(cc),
                '</label>'
            ].join('');
        }).join('');
        return [
            '  <div class="lomloe-sel-descriptors">',
            '    <span class="lomloe-sel-descriptors-caption">' + esc(getCompClaveHeader(sel.etapa)) + ':</span>',
            '    <div class="lomloe-desc-cb-group">' + boxes + '</div>',
            '  </div>'
        ].join('');
    }

    function buildSelItemHtml(sel) {
        var icon = sel.type === 'saber' ? '📚' : '🎯';
        var code = sel.type === 'saber' ? sel.nombre : sel.codigoCriterio;
        var tooltip = sel.type === 'saber'
            ? saberTip(sel)
            : (sel.descripcionCriterio || '');

        var metaHtml = '';
        if (sel.type === 'criterio') {
            metaHtml = [
                '  <div class="lomloe-sel-meta">',
                '    <label class="lomloe-sel-partial-label">',
                '      <input type="checkbox" class="lomloe-partial-cb" data-selid="' + esc(sel.id) + '"' + (sel.partial ? ' checked' : '') + '>',
                '      ' + _('Partial'),
                '    </label>',
                '  </div>',
                buildDescriptorPickerHtml(sel)
            ].join('');
        }

        return [
            '<div class="lomloe-sel-item">',
            '  <div class="lomloe-sel-item-top">',
            '    <span class="lomloe-sel-type-icon">' + icon + '</span>',
            '    <div class="lomloe-sel-label"' + tipAttr(tooltip) + '>',
            '      <span class="lomloe-sel-code">' + esc(code) + '</span>',
            '    </div>',
            '    <button class="lomloe-sel-remove" data-selid="' + esc(sel.id) + '" title="' + _('Remove') + '">✕</button>',
            '  </div>',
            metaHtml,
            '</div>'
        ].join('');
    }

    // ════════════════════════════════════════════════════════════════
    // SUMMARY GENERATION
    // ════════════════════════════════════════════════════════════════

    /**
     * Generates the complete summary HTML for both modal preview and export.
     * The export renderer ($Lomloe) can use pre-rendered HTML or regenerate
     * from the selections array — both approaches are supported.
     */
    /**
     * Determines the column header for competencias clave based on etapa.
     * Infantil uses "Comp. Clave", Primaria/ESO/Bachillerato use "Descriptores operativos".
     */
    function isInfantil(etapa) {
        // 'infantil' covers Castilian/Valencian stage names; 'haur' covers the
        // Basque "Haur Hezkuntza" (Euskadi dataset).
        var f = etapa ? etapa.toLowerCase() : '';
        return f.indexOf('infantil') !== -1 || f.indexOf('haur') !== -1;
    }

    function getCompClaveHeader(etapa) {
        if (isInfantil(etapa)) {
            return _('Key Comp.');
        }
        return _('Operational descriptors');
    }

    function generateSummaryHtml() {
        var sels = Array.from(selections.values());
        if (!sels.length) {
            return '<p>' + _('No curriculum elements selected.') + '</p>';
        }

        var ds = getDataset(currentDataset);
        var datasetLabel = ds ? ds.label : currentDataset;

        var criterios = sels.filter(function (s) { return s.type === 'criterio'; });
        var saberes = sels.filter(function (s) { return s.type === 'saber'; });

        var html = '';
        html += '<h3 class="lomloe-export-title">' + _('LOMLOE Curriculum Foundations') + '</h3>';
        html += '<p class="lomloe-export-meta">';
        html += _('Foundations') + ': <strong>' + esc(datasetLabel) + '</strong>';
        html += ' &nbsp;|&nbsp; ' + _('Selected elements') + ': <strong>' + sels.length + '</strong>';
        if (criterios.length) html += ' (' + criterios.length + ' ' + _('criteria');
        if (saberes.length && criterios.length) html += ', ' + saberes.length + ' ' + _('knowledge') + ')';
        else if (criterios.length) html += ')';
        else if (saberes.length) html += ' (' + saberes.length + ' ' + _('knowledge') + ')';
        html += '</p>';

        if (criterios.length) {
            var ccHeader = getCompClaveHeader(criterios[0].etapa);
            var infantil = isInfantil(criterios[0].etapa);
            var hasDescriptors = infantil || criterios.some(function (sel) {
                return sel.competenciasClave && sel.competenciasClave.length > 0;
            });
            var hasSaberes = saberes.length > 0;

            // Group by competencia específica
            var compGroups = new Map();
            var totalCriterioRows = 0;
            criterios.forEach(function (sel) {
                var compKey = sel.codigoComp || '';
                if (!compGroups.has(compKey)) {
                    compGroups.set(compKey, {
                        codigoComp: sel.codigoComp,
                        descripcionComp: sel.descripcionComp || '',
                        items: []
                    });
                }
                compGroups.get(compKey).items.push(sel);
                totalCriterioRows++;
            });

            html += '<table class="lomloe-export-table">';
            html += '<thead><tr>';
            html += '<th' + tipAttr(_('Specific Competencies')) + '>' + _('Spec. Comp.') + '</th>';
            if (infantil) {
                html += '<th' + tipAttr(_('Key Competencies')) + '>' + esc(ccHeader) + '</th>';
                html += '<th' + tipAttr(_('Assessment criteria')) + '>' + _('Eval. Criteria') + '</th>';
            } else {
                html += '<th' + tipAttr(_('Assessment criteria')) + '>' + _('Eval. Criteria') + '</th>';
                if (hasDescriptors) {
                    html += '<th' + tipAttr(_('Operational descriptors')) + '>' + esc(ccHeader) + '</th>';
                }
            }
            if (hasSaberes) html += '<th>' + _('Basic knowledge') + '</th>';
            html += '</tr></thead><tbody>';

            var isFirstCriterioRow = true;
            compGroups.forEach(function (group) {
                var isFirstInGroup = true;
                group.items.forEach(function (sel) {
                    html += '<tr>';
                    if (isFirstInGroup) {
                        var compTip = [sel.etapa, getNivelLabel(sel.nivel), sel.denominacion]
                            .filter(Boolean).join(' · ');
                        if (group.descripcionComp) {
                            compTip += (compTip ? '\n\n' : '') + group.descripcionComp;
                        }
                        html += '<td rowspan="' + group.items.length + '"><strong' + tipAttr(compTip) + '>' + esc(group.codigoComp) + '</strong></td>';
                        isFirstInGroup = false;
                    }
                    var criterioCell = '<td>';
                    criterioCell += '<span class="lomloe-criterio-code-badge"' + tipAttr(sel.descripcionCriterio) + '>' + esc(sel.codigoCriterio) + '</span>';
                    if (sel.partial) {
                        criterioCell += ' <span class="lomloe-partial-indicator">(' + _('partial') + ')</span>';
                    }
                    criterioCell += '</td>';
                    var ccCell = '<td>';
                    (sel.competenciasClave || []).forEach(function (cc) {
                        var ccTitle = descriptorText(cc);
                        ccCell += '<span class="lomloe-cc-badge"' + tipAttr(ccTitle) + '>' + esc(cc) + '</span>';
                    });
                    ccCell += '</td>';
                    if (infantil) {
                        html += ccCell + criterioCell;
                    } else {
                        html += criterioCell + (hasDescriptors ? ccCell : '');
                    }
                    // Single shared Saberes cell on first row
                    if (hasSaberes && isFirstCriterioRow) {
                        html += '<td rowspan="' + totalCriterioRows + '" class="lomloe-saberes-cell">';
                        saberes.forEach(function (sab) {
                            var sabTip = saberTip(sab);
                            html += '<span class="lomloe-saber-link-badge"' + tipAttr(sabTip) + '>';
                            html += esc(sab.nombre);
                            html += '</span>';
                        });
                        html += '</td>';
                        isFirstCriterioRow = false;
                    }
                    html += '</tr>';
                });
            });

            html += '</tbody></table>';
        }

        // Standalone saberes table (only when no criterios exist)
        if (saberes.length && !criterios.length) {
            html += '<table class="lomloe-export-table">';
            html += '<thead><tr>';
            html += '<th>' + _('Basic knowledge') + '</th>';
            html += '</tr></thead><tbody>';

            saberes.forEach(function (sel) {
                var sabTip = saberTip(sel);
                html += '<tr>';
                html += '<td><span class="lomloe-saber-link-badge"' + tipAttr(sabTip) + '>' + esc(sel.nombre) + '</span></td>';
                html += '</tr>';
            });

            html += '</tbody></table>';
        }

        return html;
    }

    // ════════════════════════════════════════════════════════════════
    // MODAL
    // ════════════════════════════════════════════════════════════════

    function openModal() {
        var modal = q('lomloe-modal-' + instanceId);
        var body  = q('lomloe-modal-body-' + instanceId);
        if (!modal) return;
        if (body) {
            // Wrap in .lomloeIdeviceContent so the export CSS variables
            // (defined on that selector) apply to the preview HTML.
            body.innerHTML = '<div class="lomloeIdeviceContent">' + generateSummaryHtml() + '</div>';
        }
        modal.hidden = false;
        modal.focus && modal.focus();
    }

    function closeModal() {
        var modal = q('lomloe-modal-' + instanceId);
        if (modal) modal.hidden = true;
    }

    // ════════════════════════════════════════════════════════════════
    // DATA LOAD + INITIAL RENDER
    // ════════════════════════════════════════════════════════════════

    function loadAndRender() {
        // Both continuations render into the edition form, so they are bound to
        // this edition: a dataset that arrives (or is aborted) after the editor
        // closed must not repaint it or report an error into it.
        var lc = lifecycle;
        loadData(currentDataset)
            .then(
                lc.bind(function (data) {
                    rawData = data;
                    showBrowserBody();
                    // Pick first etapa and nivel automatically
                    var etapas = getEtapas();
                    if (etapas.length) {
                        selectedEtapa = selectedEtapa || etapas[0];
                        var niveles = getNiveles(selectedEtapa);
                        selectedNivel = selectedNivel || (niveles.length ? niveles[0] : null);
                    }
                    renderEtapaBar();
                    renderNivelBar();
                    renderMateriaList();
                    // Restore materia if it was previously selected and still exists
                    // otherwise drop the previous dataset's list (issue #2587)
                    if (selectedMateria) renderContent();
                    else clearContent();
                    renderSelectedPanel();
                }),
            )
            .catch(
                lc.bind(function (err) {
                    var loading = q('lomloe-loading-' + instanceId);
                    if (loading) loading.innerHTML = '❌ ' + _('Error loading data: ') + esc(err.message);
                }),
            );
    }

    // ════════════════════════════════════════════════════════════════
    // PUBLIC INTERFACE  (eXeLearning iDevice API)
    // ════════════════════════════════════════════════════════════════

    return {
        /**
         * Called by eXeLearning when the iDevice is first created or loaded.
         * @param {HTMLElement} element    The iDevice article element.
         * @param {Object|null} previousData  Previously saved state (null on first creation).
         */
        init: function (element, previousData) {
            lifecycle      = this.$lifecycle;
            ideviceBody    = element;
            instanceId     = element.getAttribute('idevice-id') || String(Date.now());
            currentDataset = DEFAULT_DATASET;
            rawData        = null;
            selectedEtapa  = null;
            selectedNivel  = null;
            selectedMateria = null;
            activeTab      = 'competencias';
            selections     = new Map();

            // Restore state from previous session
            if (previousData && previousData.lomloeSelections) {
                currentDataset = previousData.lomloeDataset || DEFAULT_DATASET;
                activeTab      = previousData.lomloeActiveTab || 'competencias';
                previousData.lomloeSelections.forEach(function (sel) {
                    // Migrate old data: remove coverage/notes/linkedSaberes, ensure partial
                    delete sel.coverage;
                    delete sel.notes;
                    delete sel.linkedSaberes;
                    if (sel.type === 'criterio') {
                        if (sel.partial === undefined) sel.partial = false;
                    }
                    selections.set(sel.id, sel);
                });
                selectedEtapa   = previousData.lomloeSelectedEtapa   || null;
                selectedNivel   = previousData.lomloeSelectedNivel    || null;
                selectedMateria = previousData.lomloeSelectedMateria  || null;
            }

            buildShell();
            showLoading();
            loadAndRender();
            installTooltipController(element && element.ownerDocument);
        },

        /**
         * Called by eXeLearning when it needs to persist the iDevice state.
         * @returns {Object} The data object to be stored in the Yjs document.
         */
        save: function () {
            // Ensure partial from live DOM is captured before saving
            var selList = q('lomloe-sel-list-' + instanceId);
            if (selList) {
                selList.querySelectorAll('.lomloe-partial-cb[data-selid]').forEach(function (cb) {
                    var s = selections.get(cb.dataset.selid);
                    if (s) s.partial = cb.checked;
                });
            }

            return {
                ideviceId:              ideviceBody.getAttribute('idevice-id'),
                lomloeDataset:          currentDataset,
                lomloeActiveTab:        activeTab,
                lomloeSelectedEtapa:    selectedEtapa,
                lomloeSelectedNivel:    selectedNivel,
                lomloeSelectedMateria:  selectedMateria,
                lomloeSelections:       Array.from(selections.values()),
                lomloeDescriptors:      collectUsedDescriptors(),
                lomloeSummaryHtml:      generateSummaryHtml()
            };
        }
    };
}());
