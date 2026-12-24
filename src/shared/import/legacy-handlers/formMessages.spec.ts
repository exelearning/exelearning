import { expect, it } from 'bun:test';
import { getFormMessages } from './formMessages';

it('resolves form and common labels in the content language', () => {
    expect(getFormMessages('es_ES')).toMatchObject({
        msgCheck: 'Comprobar',
        msgReset: 'Reiniciar',
        msgShowAnswers: 'Mostrar respuestas',
        msgKO: 'Incorrecto',
    });
    expect(getFormMessages('pt_BR').msgCheck).toBe('Verificar');
    expect(getFormMessages('ro').msgCheck).toBe('Verifică');
    expect(getFormMessages('eo').msgCheck).toBe('Kontrolu');
    expect(getFormMessages('xx')).toEqual(getFormMessages('en'));
});
