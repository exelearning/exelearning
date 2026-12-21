/**
 * LOMLOE Canary Islands dataset — content regression tests.
 *
 * The dataset is generated from the Currículo LOMLOE Canarias corpus (see the
 * README, "Data source (Canary Islands)"). These tests guard the defects of the
 * earlier ProIDEAC-based extraction so they cannot silently come back.
 *
 * Run with:  npx vitest run public/files/perm/idevices/base/lomloe/data/lomloe-ES-CN.test.js
 */
import { describe, it, expect } from 'vitest';
import dataset from './lomloe-ES-CN.json';

function* areas() {
    for (const [etapa, niveles] of Object.entries(dataset)) {
        for (const [nivel, materias] of Object.entries(niveles)) {
            for (const [codArea, area] of Object.entries(materias)) yield { etapa, nivel, codArea, area };
        }
    }
}

function* saberes() {
    for (const a of areas()) {
        for (const items of Object.values(a.area.saberes_basicos?.bloques ?? {})) {
            for (const saber of items) yield { ...a, saber };
        }
    }
}

function* criterios() {
    for (const a of areas()) {
        for (const comp of Object.values(a.area.competencias_especificas)) {
            for (const crit of comp.criterios_evaluacion) yield { ...a, comp, crit };
        }
    }
}

describe('LOMLOE ES-CN dataset', () => {
    it('has well-formed saber codes, unique within each subject', () => {
        const bad = [];
        const seen = new Set();
        for (const { etapa, nivel, codArea, saber } of saberes()) {
            const key = `${etapa}/${nivel}/${codArea}/${saber.nombre}`;
            if (!/^[A-Z0-9]+\d{2}SB[IVX]+(\.\d+)+$/.test(saber.nombre) || seen.has(key)) bad.push(key);
            seen.add(key);
        }
        expect(bad).toEqual([]);
    });

    it('gives every third-level saber its own text', () => {
        const path = (nombre) => (nombre.match(/SB[IVX]+((?:\.\d+)+)$/)?.[1].slice(1).split('.') ?? []);
        const items = [...saberes()].filter(({ saber }) => path(saber.nombre).length === 3);
        expect(items.length).toBeGreaterThan(0);
        for (const { saber } of items) {
            const number = path(saber.nombre).join('.');
            expect(saber.subtitulo_nivel_3?.startsWith(`${number}. `)).toBe(true);
        }
        const ley = items.find(({ saber }) => saber.nombre === 'BCUF01SBII.2.4.4');
        expect(ley.saber.subtitulo_nivel_3).toBe('2.4.4. Rutas aéreas.');
    });

    it('has no truncated criterion texts', () => {
        const truncated = [...criterios()]
            .filter(({ crit }) => !/^[A-ZÁÉÍÓÚÑ¿¡«"(]/.test(crit.descripcion))
            .map(({ crit }) => crit.codigo);
        expect(truncated).toEqual([]);
        const crit = [...criterios()].find(({ crit }) => crit.codigo === 'B6RO01CE3.3').crit;
        expect(crit.descripcion.startsWith('Identificar oportunidades de desarrollo personal')).toBe(true);
    });

    it('keeps the key competences of each criterion', () => {
        const crit = [...criterios()].find(({ crit }) => crit.codigo === 'BIQF02CE1.1').crit;
        expect(crit.competencias_clave).toContain('CCL1');
    });

    it('includes the 1.º Bachillerato subjects missing from the ProIDEAC export', () => {
        const bach = dataset.Bachillerato['1º Bachillerato'];
        expect(bach.JUI?.denominacion).toBe('Juegos y Deportes Tradicionales de Canarias');
        expect(bach.MUW?.denominacion).toBe('Música, Expresión y Espectáculos');
        for (const area of [bach.JUI, bach.MUW]) {
            const crits = Object.values(area.competencias_especificas).flatMap((c) => c.criterios_evaluacion);
            expect(crits.length).toBeGreaterThan(0);
        }
    });
});
