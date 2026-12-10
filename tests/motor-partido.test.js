const test = require('node:test');
const assert = require('node:assert/strict');
const FisicaHaxball = require('../js/local/fisica-haxball.js');
const Clubes = require('../js/online/clubes.js');
const MotorPartido = require('../js/online/motor-partido.js');

function crearMapaTest() {
    const base = Clubes.ESTADIOS_CLUBES[0];
    return FisicaHaxball.normalizarMapa({
        ...base,
        width: 840,
        height: 400,
        goalHeight: 120,
        profundidadArco: 45,
        escala: 1,
        modo: 'normal'
    });
}

function crearSalaTest() {
    return {
        id: 'TEST1',
        hostId: 'j1',
        jugadores: [
            { id: 'j1', nombre: 'Rojo 1', equipo: 'red', admin: true },
            { id: 'j2', nombre: 'Azul 1', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 5,
            goles: 5,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: true,
            resumenActivo: true
        },
        mapa: crearMapaTest()
    };
}

test('elegirSaqueInicial es aleatorio cuando hay jugadores en ambos equipos', () => {
    assert.equal(MotorPartido.elegirSaqueInicial({ hayRed: true, hayBlue: true, aleatorio: () => 0.12 }), 'red');
    assert.equal(MotorPartido.elegirSaqueInicial({ hayRed: true, hayBlue: true, aleatorio: () => 0.78 }), 'blue');
    assert.equal(MotorPartido.elegirSaqueInicial({ hayRed: true, hayBlue: false, aleatorio: () => 0.99 }), 'red');
    assert.equal(MotorPartido.elegirSaqueInicial({ hayRed: false, hayBlue: true, aleatorio: () => 0.01 }), 'blue');
});

test('elegirSaquePosterior otorga el saque al equipo que recibio el gol', () => {
    assert.equal(MotorPartido.elegirSaquePosterior('red', { hayRed: true, hayBlue: true }), 'blue');
    assert.equal(MotorPartido.elegirSaquePosterior('blue', { hayRed: true, hayBlue: true }), 'red');
    // Fallback solo si el equipo que recibio el gol no tiene jugadores en cancha
    assert.equal(MotorPartido.elegirSaquePosterior('red', { hayRed: true, hayBlue: false }), 'red');
});

test('crearMotorPartido ejecuta saque inicial aleatorio y saque posterior para el equipo que recibio el gol', () => {
    let eventos = [];
    const motor = MotorPartido.crearMotorPartido({
        aleatorio: () => 0.9, // fuerza saque inicial para 'blue'
        onEmitEvento: ev => eventos.push(ev)
    });
    const sala = crearSalaTest();
    sala.config.replaysActivos = false;

    const res = motor.iniciarPartido({ sala, practica: false, iniciadorId: 'j1' });
    assert.equal(res.ok, true);
    assert.equal(motor.partidoActual.servingTeam, 'blue');
    assert.equal(motor.partidoActual.fisica.kickoffTeam, 'blue');

    // Simular un gol del equipo azul (cruza la línea del arco izquierdo / rojo)
    const p = motor.partidoActual;
    p.fisica.waitingForKickOff = false;
    p.fisica.ball.x = p.fisica.field.left + 1;
    p.fisica.ball.y = p.fisica.mapa.height / 2;
    p.fisica.ball.vx = -200;
    p.fisica.ball.vy = 0;
    p.fisica.lastTouch = 'j2';

    // Avanzar ticks hasta cruzar DURACION_GOL_MS y pasar al siguiente saque
    for (let i = 0; i < 200 && (p.fase === 'GOL' || p.marcador.blue === 0 || !p.fisica.waitingForKickOff); i += 1) {
        motor.procesarTick({ sala });
        if (p.fase === 'SAQUE' && p.marcador.blue === 1) break;
    }

    assert.equal(p.marcador.blue, 1);
    assert.equal(p.marcador.red, 0);
    assert.equal(p.fase, 'SAQUE');
    // Como anotó 'blue', el saque posterior debe ser para 'red' (quien recibió el gol)
    assert.equal(p.servingTeam, 'red');
    assert.equal(p.fisica.kickoffTeam, 'red');

    // Segundo gol: ahora anota 'red' (incluso si fue gol en contra tocado por azul) -> saca 'blue'
    p.fisica.waitingForKickOff = false;
    p.fisica.ball.x = p.fisica.field.right - 1;
    p.fisica.ball.y = p.fisica.mapa.height / 2;
    p.fisica.ball.vx = 200;
    p.fisica.ball.vy = 0;
    p.fisica.lastTouch = 'j2';

    for (let i = 0; i < 200 && (p.fase === 'GOL' || p.marcador.red === 0 || !p.fisica.waitingForKickOff); i += 1) {
        motor.procesarTick({ sala });
        if (p.fase === 'SAQUE' && p.marcador.red === 1) break;
    }

    assert.equal(p.marcador.red, 1);
    assert.equal(p.goles[1].enContra, true);
    assert.equal(p.servingTeam, 'blue');
    assert.equal(p.fisica.kickoffTeam, 'blue');
    assert.ok(eventos.some(e => e.tipo === 'saque'));
});

test('motor guarda clips de goles en orden cronologico para consulta post-partido', () => {
    let resultadoFin = null;
    const motor = MotorPartido.crearMotorPartido({
        aleatorio: () => 0.1,
        onPartidoFin: ev => { resultadoFin = ev; }
    });
    const sala = crearSalaTest();
    sala.config.goles = 2;
    sala.config.replaysActivos = true;

    motor.iniciarPartido({ sala, practica: false, iniciadorId: 'j1' });
    const p = motor.partidoActual;

    // Gol 1 (Rojo)
    p.fisica.waitingForKickOff = false;
    for (let i = 0; i < 15; i += 1) motor.procesarTick({ sala });
    p.fisica.ball.x = p.fisica.field.right - 2;
    p.fisica.ball.y = p.fisica.mapa.height / 2;
    p.fisica.ball.vx = 8;
    p.fisica.lastTouch = 'j1';

    for (let i = 0; i < 450 && p.fase !== 'SAQUE'; i += 1) {
        motor.procesarTick({ sala });
    }
    assert.equal(p.marcador.red, 1);
    assert.equal(p.servingTeam, 'blue');

    // Gol 2 (Rojo, cierra partido 2-0)
    p.fisica.waitingForKickOff = false;
    for (let i = 0; i < 15; i += 1) motor.procesarTick({ sala });
    p.fisica.ball.x = p.fisica.field.right - 2;
    p.fisica.ball.y = p.fisica.mapa.height / 2;
    p.fisica.ball.vx = 8;
    p.fisica.lastTouch = 'j1';

    for (let i = 0; i < 500 && motor.estaActivo(); i += 1) {
        motor.procesarTick({ sala });
    }

    assert.equal(motor.estaActivo(), false);
    assert.ok(resultadoFin);
    assert.equal(resultadoFin.ganador, 'red');
    assert.equal(resultadoFin.goles.length, 2);
    assert.equal(resultadoFin.goles[0].tieneReplay, true);
    assert.equal(resultadoFin.goles[1].tieneReplay, true);

    const c0 = motor.obtenerClipGol(0);
    const c1 = motor.obtenerClipGol(1);
    assert.equal(c0.ok, true);
    assert.equal(c1.ok, true);
    assert.ok(c0.clip.frames.length > 0);
    assert.ok(c1.clip.frames.length > 0);
});
