const test = require('node:test');
const assert = require('node:assert/strict');
const Repeticion = require('../js/online/repeticion.js');

test('filtrarGolesConReplay conserva el indice original y filtra goles sin clip', () => {
    const goles = [
        { equipo: 'red', autor: 'Facu', minuto: 1, tieneReplay: true },
        { equipo: 'blue', autor: 'Leo', minuto: 2, tieneReplay: false },
        { equipo: 'blue', autor: 'Mati', minuto: 4, extra: true, enContra: true, golazo: false, tieneReplay: true }
    ];

    const filtrados = Repeticion.filtrarGolesConReplay(goles);
    assert.equal(filtrados.length, 2);
    assert.equal(filtrados[0].indiceOriginal, 0);
    assert.equal(filtrados[0].numeroGol, 1);
    assert.equal(filtrados[0].autor, 'Facu');
    assert.equal(filtrados[1].indiceOriginal, 2);
    assert.equal(filtrados[1].numeroGol, 2);
    assert.equal(filtrados[1].enContra, true);
    assert.equal(filtrados[1].extra, true);
});

test('formatearEtiquetaGol muestra numero de gol simple, autor, minuto, en contra y golazo', () => {
    const et1 = Repeticion.formatearEtiquetaGol({
        equipo: 'red',
        autor: 'Facu',
        minuto: 3,
        extra: false,
        enContra: false,
        golazo: true
    }, 0, 3);
    assert.equal(et1.titulo, '1');
    assert.equal(et1.detalle, 'Facu ★');
    assert.equal(et1.minuto, "3'");
    assert.equal(et1.transmision, 'Facu 1');

    const et2 = Repeticion.formatearEtiquetaGol({
        equipo: 'blue',
        autor: 'Nico',
        minuto: 5,
        extra: true,
        enContra: true,
        golazo: false
    }, 2, 3);
    assert.equal(et2.titulo, '3');
    assert.equal(et2.detalle, 'Nico (EC)');
    assert.equal(et2.minuto, "5'+");
    assert.equal(et2.transmision, 'Nico (EC) 3');

    const et3 = Repeticion.formatearEtiquetaGol({
        equipo: 'blue',
        autor: null,
        minuto: 2
    }, 0, 1, { red: 'Boca Juniors', blue: 'River Plate' });
    assert.equal(et3.titulo, '1');
    assert.equal(et3.detalle, 'River Plate');
    assert.equal(et3.transmision, 'River Plate 1');
});

test('navegarIndiceGol avanza entre goles respetando limites', () => {
    assert.deepEqual(Repeticion.navegarIndiceGol(0, -1, 3), {
        indice: 0,
        puedeAnterior: false,
        puedeSiguiente: true
    });
    assert.deepEqual(Repeticion.navegarIndiceGol(0, 1, 3), {
        indice: 1,
        puedeAnterior: true,
        puedeSiguiente: true
    });
    assert.deepEqual(Repeticion.navegarIndiceGol(1, 1, 3), {
        indice: 2,
        puedeAnterior: true,
        puedeSiguiente: false
    });
    assert.deepEqual(Repeticion.navegarIndiceGol(0, 1, 1), {
        indice: 0,
        puedeAnterior: false,
        puedeSiguiente: false
    });
});

test('siguienteIndiceAutoReplay avanza en orden cronologico y vuelve al primero al terminar', () => {
    assert.equal(Repeticion.siguienteIndiceAutoReplay(0, 1), 0);
    assert.equal(Repeticion.siguienteIndiceAutoReplay(0, 3), 1);
    assert.equal(Repeticion.siguienteIndiceAutoReplay(1, 3), 2);
    assert.equal(Repeticion.siguienteIndiceAutoReplay(2, 3), 0);
});

