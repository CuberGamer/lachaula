const test = require('node:test');
const assert = require('node:assert/strict');
const Formacion = require('../js/online/formacion.js');

test('clampFormacionEquipo acota cada equipo a su propia mitad de cancha', () => {
    const rojo = Formacion.clampFormacionEquipo({ x: 0.9, y: 1.5 }, 'red');
    assert.ok(rojo.x <= 0.46 && rojo.x >= 0.04);
    assert.equal(rojo.y, 0.92);

    const azul = Formacion.clampFormacionEquipo({ x: 0.1, y: -0.2 }, 'blue');
    assert.ok(azul.x >= 0.54 && azul.x <= 0.96);
    assert.equal(azul.y, 0.08);
});

test('posicionFormacionPorDefecto distribuye jugadores sin superponerse dentro de su mitad', () => {
    const vistos = new Set();
    for (let i = 0; i < 6; i += 1) {
        const r = Formacion.posicionFormacionPorDefecto('red', i);
        assert.ok(r.x <= 0.46);
        vistos.add(`${r.x},${r.y}`);
    }
    assert.equal(vistos.size, 6);
});

test('resolverSpawnFormacion proyecta coordenadas al estadio respetando bordes y circulo de saque', () => {
    const mapa = {
        width: 840,
        height: 400,
        kickOffRadius: 75,
        field: { left: 40, right: 800, top: 25, bottom: 375 }
    };

    const redArq = Formacion.resolverSpawnFormacion(mapa, { x: 0.06, y: 0.5 }, 'red', true, 15);
    assert.ok(redArq.x > mapa.field.left && redArq.x < 200);
    assert.equal(Math.round(redArq.y), 200);

    // Aunque se coloque pegado al centro, no debe invadir el círculo central
    const redCentro = Formacion.resolverSpawnFormacion(mapa, { x: 0.46, y: 0.5 }, 'red', true, 15);
    const distCentro = Math.hypot(redCentro.x - 420, redCentro.y - 200);
    assert.ok(distCentro >= 75 + 15 + 5, `Esperado >= 95, obtenido ${distCentro}`);

    const blueFwd = Formacion.resolverSpawnFormacion(mapa, { x: 0.60, y: 0.25 }, 'blue', false, 15);
    assert.ok(blueFwd.x > 420 && blueFwd.x < mapa.field.right);
    assert.ok(blueFwd.y < 200);
});

test('FisicaHaxball usa formacion personalizada en saque inicial y reiniciarSaque', () => {
    const FisicaHaxball = require('../js/local/fisica-haxball.js');
    const mapa = FisicaHaxball.normalizarMapa({ width: 840, height: 400, margenX: 40, margenY: 25 });
    const estado = FisicaHaxball.crearEstado({
        mapa,
        ladoIzquierdo: 'red',
        kickoffTeam: 'red',
        jugadores: [
            { id: 'r1', equipo: 'red', formacion: { x: 0.12, y: 0.2 } },
            { id: 'b1', equipo: 'blue', formacion: { x: 0.88, y: 0.82 } }
        ]
    });

    const r1 = estado.players.find(p => p.id === 'r1');
    const b1 = estado.players.find(p => p.id === 'b1');
    assert.ok(r1.x < 220 && r1.y < 140, `red esperaba arriba-izquierda, obtuvo (${r1.x}, ${r1.y})`);
    assert.ok(b1.x > 620 && b1.y > 260, `blue esperaba abajo-derecha, obtuvo (${b1.x}, ${b1.y})`);

    r1.x = 400;
    r1.y = 200;
    b1.x = 450;
    b1.y = 200;
    FisicaHaxball.reiniciarSaque(estado);
    assert.ok(r1.x < 220 && r1.y < 140);
    assert.ok(b1.x > 620 && b1.y > 260);
});

test('MotorPartidoOnline ignora formacion cuando modoFormacionBeta es false y la aplica cuando es true', () => {
    const MotorPartido = require('../js/online/motor-partido.js');
    const FisicaHaxball = require('../js/local/fisica-haxball.js');
    const mapa = FisicaHaxball.normalizarMapa({ id: 'classic', width: 840, height: 400, margenX: 40, margenY: 25 });
    const jugadores = [
        { id: 'r1', nombre: 'Uno', equipo: 'red', formacion: { x: 0.12, y: 0.15 } },
        { id: 'b1', nombre: 'Dos', equipo: 'blue', formacion: { x: 0.88, y: 0.85 } }
    ];

    const motorOff = MotorPartido.crearMotorPartido();
    motorOff.iniciarPartido({
        sala: { mapa, jugadores, config: { modoFormacionBeta: false, tiempoMin: 5, goles: 3 } }
    });
    const rOff = motorOff.partidoActual.fisica.players.find(p => p.id === 'r1');
    assert.equal(Math.round(rOff.y), 200);

    const motorOn = MotorPartido.crearMotorPartido();
    motorOn.iniciarPartido({
        sala: { mapa, jugadores, config: { modoFormacionBeta: true, tiempoMin: 5, goles: 3 } }
    });
    const rOn = motorOn.partidoActual.fisica.players.find(p => p.id === 'r1');
    const bOn = motorOn.partidoActual.fisica.players.find(p => p.id === 'b1');
    assert.ok(rOn.y < 130, `Esperado y < 130, obtuvo ${rOn.y}`);
    assert.ok(bOn.y > 270, `Esperado y > 270, obtuvo ${bOn.y}`);

    const motorDefault = MotorPartido.crearMotorPartido();
    motorDefault.iniciarPartido({
        sala: { mapa, jugadores, config: { tiempoMin: 5, goles: 3 } }
    });
    const rDef = motorDefault.partidoActual.fisica.players.find(p => p.id === 'r1');
    const bDef = motorDefault.partidoActual.fisica.players.find(p => p.id === 'b1');
    assert.ok(rDef.y < 130, `Esperado y < 130 por defecto, obtuvo ${rDef.y}`);
    assert.ok(bDef.y > 270, `Esperado y > 270 por defecto, obtuvo ${bDef.y}`);
});

test('obtenerFormacionesParaCantidad y aplicarFormacionEquipo generan formaciones segun cantidad por equipo', () => {
    assert.deepEqual(Formacion.obtenerFormacionesParaCantidad(0), []);

    const f1 = Formacion.obtenerFormacionesParaCantidad(1);
    assert.ok(f1.some(f => f.id === 'arq'));
    const posArq = Formacion.aplicarFormacionEquipo('red', 'arq', 1);
    assert.equal(posArq.length, 1);
    assert.ok(posArq[0].x < 0.15);

    const f4 = Formacion.obtenerFormacionesParaCantidad(4);
    assert.ok(f4.some(f => f.id === '1-2-1'));
    const posRomboBlue = Formacion.aplicarFormacionEquipo('blue', '1-2-1', 4);
    assert.equal(posRomboBlue.length, 4);
    posRomboBlue.forEach(p => assert.ok(p.x >= 0.54 && p.x <= 0.96));

    const f11 = Formacion.obtenerFormacionesParaCantidad(11);
    assert.ok(f11.some(f => f.id === '1-4-3-3'));
    const pos433 = Formacion.aplicarFormacionEquipo('red', '1-4-3-3', 11);
    assert.equal(pos433.length, 11);
    const unicos = new Set(pos433.map(p => `${p.x},${p.y}`));
    assert.equal(unicos.size, 11);
});

test('intercambiarJugadoresTactica intercambia posiciones en mismo equipo, equipos distintos y con el banco', () => {
    const j1 = { id: '1', equipo: 'red', formacion: { x: 0.14, y: 0.5 } };
    const j2 = { id: '2', equipo: 'blue', formacion: { x: 0.78, y: 0.28 } };
    assert.equal(Formacion.intercambiarJugadoresTactica(j1, j2), true);
    assert.equal(j1.equipo, 'blue');
    assert.deepEqual(j1.formacion, { x: 0.78, y: 0.28 });
    assert.equal(j2.equipo, 'red');
    assert.deepEqual(j2.formacion, { x: 0.14, y: 0.5 });

    const suplente = { id: '3', equipo: null, formacion: null };
    assert.equal(Formacion.intercambiarJugadoresTactica(j1, suplente), true);
    assert.equal(j1.equipo, null);
    assert.equal(j1.formacion, null);
    assert.equal(suplente.equipo, 'blue');
    assert.deepEqual(suplente.formacion, { x: 0.78, y: 0.28 });
});

test('construirResumenStatsJugador calcula MVP, radar y barras normalizadas', () => {
    const puntuacion = {
        mvpId: 'p1',
        jugadores: [
            { id: 'p1', nombre: 'Leo', equipo: 'red', puntos: 240, goles: 2, golazos: 1, asistencias: 1, atajadas: 0, despejes: 1, tiros: 4, toques: 18 },
            { id: 'p2', nombre: 'Dibu', equipo: 'blue', puntos: 120, goles: 0, golazos: 0, asistencias: 0, atajadas: 2, despejes: 2, tiros: 0, toques: 9 }
        ]
    };
    const mvp = Formacion.construirResumenStatsJugador('p1', 'Leo', 'red', puntuacion);
    assert.equal(mvp.tieneDatos, true);
    assert.equal(mvp.esMvp, true);
    assert.equal(mvp.stats.puntos, 240);
    assert.equal(mvp.progresoPuntos, 1);
    assert.equal(mvp.radar.length, 5);
    assert.equal(mvp.barras.length, 6);
    assert.equal(mvp.barras.find(b => b.id === 'goles').valor, 2);

    const sinDatos = Formacion.construirResumenStatsJugador('x', 'Nuevo', null, puntuacion);
    assert.equal(sinDatos.tieneDatos, false);
    assert.equal(sinDatos.esMvp, false);
    assert.equal(sinDatos.stats.puntos, 0);
});


