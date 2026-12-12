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

test('asegurarLideresEquipos asigna y mantiene un lider en cancha por cada equipo activo', () => {
    const j1 = { id: 'r1', nombre: 'Uno', equipo: 'red', desconectado: null, bloqueadoTactica: true };
    const j2 = { id: 'r2', nombre: 'Dos', equipo: 'red', desconectado: null, bloqueadoTactica: false };
    const j3 = { id: 's1', nombre: 'Sup', equipo: null, desconectado: null, bloqueadoTactica: true };
    const res = Formacion.asegurarLideresEquipos({
        jugadores: [j1, j2, j3],
        lideres: { red: null, blue: 'viejo' },
        bloqueoFormacionEquipo: { red: false, blue: true }
    });
    assert.equal(res.lideres.red, 'r1');
    assert.equal(res.lideres.blue, null);
    assert.equal(res.bloqueoFormacionEquipo.blue, false);
    assert.equal(j1.bloqueadoTactica, false);
    assert.equal(j3.bloqueadoTactica, false);

    // Si el lider actual se desconecta y hay otro conectado, pasa el liderazgo al conectado
    j1.desconectado = Date.now();
    const resDesc = Formacion.asegurarLideresEquipos({
        jugadores: [j1, j2, j3],
        lideres: res.lideres,
        bloqueoFormacionEquipo: res.bloqueoFormacionEquipo
    });
    assert.equal(resDesc.lideres.red, 'r2');
});

test('puedeMoverEnTactica respeta banca, admin, lider, bloqueo de equipo y bloqueo individual', () => {
    const rLider = { id: 'r1', equipo: 'red', admin: false, bloqueadoTactica: false };
    const rComp = { id: 'r2', equipo: 'red', admin: false, bloqueadoTactica: false };
    const rBloq = { id: 'r3', equipo: 'red', admin: false, bloqueadoTactica: true };
    const suplente = { id: 's1', equipo: null, admin: false, bloqueadoTactica: false };
    const suplenteAdmin = { id: 'sa', equipo: null, admin: true, bloqueadoTactica: false };
    const sala = {
        config: { equiposBloqueados: false },
        jugadores: [rLider, rComp, rBloq, suplente, suplenteAdmin],
        lideres: { red: 'r1', blue: null },
        bloqueoFormacionEquipo: { red: false, blue: false }
    };

    // Jugador en banca NO puede mover posiciones ni formacion (salvo admin)
    assert.equal(Formacion.puedeMoverEnTactica({ actor: suplente, objetivo: rComp, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeEditarFormacionEquipo({ actor: suplente, equipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: suplenteAdmin, objetivo: rComp, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeEditarFormacionEquipo({ actor: suplenteAdmin, equipo: 'red', sala }).ok, true);

    // Companero en cancha en modo desbloqueado puede moverse, mover companeros (incluido al lider), cambiar formacion,
    // sacar companeros al banco (excepto al lider) y sumar del banco
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rComp, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rLider, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeEditarFormacionEquipo({ actor: rComp, equipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rBloq, destinoEquipo: null, sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rLider, destinoEquipo: null, sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: suplente, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rComp, destinoEquipo: null, sala }).ok, true);

    // Lider SI puede mandar companeros a la banca y sacar suplentes de la banca
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: rComp, destinoEquipo: null, sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: suplente, destinoEquipo: 'red', sala }).ok, true);

    // Jugador bloqueado individualmente NO puede moverse, sacar ni mover companeros ni cambiar formacion, pero si irse a la banca
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rBloq, objetivo: rBloq, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rBloq, objetivo: rComp, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rBloq, objetivo: rComp, destinoEquipo: null, sala }).ok, false);
    assert.equal(Formacion.puedeEditarFormacionEquipo({ actor: rBloq, equipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rBloq, objetivo: rBloq, destinoEquipo: null, sala }).ok, true);

    // Si el equipo esta bloqueado por el lider, TODO queda restringido salvo para el lider y el admin
    sala.bloqueoFormacionEquipo.red = true;
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rComp, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rLider, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rBloq, destinoEquipo: null, sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: suplente, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeEditarFormacionEquipo({ actor: rComp, equipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: rComp, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: rComp, destinoEquipo: null, sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: suplente, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeEditarFormacionEquipo({ actor: rLider, equipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rComp, objetivo: rComp, destinoEquipo: null, sala }).ok, true);

    // Lider saliendo a la banca con companeros en cancha exige elegir nuevo lider
    const sinLider = Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: rLider, destinoEquipo: null, sala });
    assert.equal(sinLider.ok, false);
    assert.equal(sinLider.requiereNuevoLider, true);

    const conLider = Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: rLider, destinoEquipo: null, nuevoLiderId: 'r2', sala });
    assert.equal(conLider.ok, true);
    assert.equal(conLider.nuevoLider.id, 'r2');

    // Si es el ultimo jugador del equipo, puede ir al banco directo
    sala.jugadores = [rLider, suplente];
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: rLider, destinoEquipo: null, sala }).ok, true);
});

test('puedeIntercambiarEnTactica valida permisos de lider, banca y bloqueos al intercambiar', () => {
    const rLider = { id: 'r1', equipo: 'red', admin: false, bloqueadoTactica: false };
    const rComp = { id: 'r2', equipo: 'red', admin: false, bloqueadoTactica: false };
    const rComp2 = { id: 'r3', equipo: 'red', admin: false, bloqueadoTactica: false };
    const bLider = { id: 'b1', equipo: 'blue', admin: false, bloqueadoTactica: false };
    const sup = { id: 's1', equipo: null, admin: false, bloqueadoTactica: false };
    const sala = {
        config: { equiposBloqueados: false },
        jugadores: [rLider, rComp, rComp2, bLider, sup],
        lideres: { red: 'r1', blue: 'b1' },
        bloqueoFormacionEquipo: { red: false, blue: false }
    };

    // En modo desbloqueado, companero no-lider puede intercambiar posiciones en cancha (incluso con el lider)
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rComp, jugadorA: rComp, jugadorB: rLider, sala }).ok, true);
    // En modo desbloqueado, companero no-lider puede sacar otro companero con alguien de la banca, pero NUNCA al lider
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rComp, jugadorA: rComp2, jugadorB: sup, sala }).ok, true);
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rComp, jugadorA: rLider, jugadorB: sup, sala }).ok, false);
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rComp, jugadorA: rComp, jugadorB: bLider, sala }).ok, false);
    // En modo bloqueado, companero no-lider NO puede intercambiar ni en cancha ni con la banca
    sala.bloqueoFormacionEquipo.red = true;
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rComp, jugadorA: rComp, jugadorB: rLider, sala }).ok, false);
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rComp, jugadorA: rComp2, jugadorB: sup, sala }).ok, false);
    // Suplente no-admin NO puede intercambiar
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: sup, jugadorA: rComp, jugadorB: rLider, sala }).ok, false);
    // Lider SI puede intercambiar a un companero con alguien de la banca incluso estando bloqueado
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rLider, jugadorA: rComp, jugadorB: sup, sala }).ok, true);
    // Si el lider se intercambia a si mismo con alguien de la banca teniendo companeros, exige nuevo lider
    const sinLider = Formacion.puedeIntercambiarEnTactica({ actor: rLider, jugadorA: rLider, jugadorB: sup, sala });
    assert.equal(sinLider.ok, false);
    assert.equal(sinLider.requiereNuevoLider, true);
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rLider, jugadorA: rLider, jugadorB: sup, nuevoLiderId: 'r2', sala }).ok, true);
});

test('admin asigna lider de cualquier equipo y lider puede mover al admin de su equipo al banco', () => {
    const rLider = { id: 'r1', equipo: 'red', admin: false, bloqueadoTactica: false };
    const rAdmin = { id: 'ra', equipo: 'red', admin: true, bloqueadoTactica: false };
    const bLider = { id: 'b1', equipo: 'blue', admin: false, bloqueadoTactica: false };
    const bComp = { id: 'b2', equipo: 'blue', admin: false, bloqueadoTactica: false };
    const sup = { id: 's1', equipo: null, admin: false, bloqueadoTactica: false };
    const sala = {
        config: { equiposBloqueados: true },
        jugadores: [rLider, rAdmin, bLider, bComp, sup],
        lideres: { red: 'r1', blue: 'b1' },
        bloqueoFormacionEquipo: { red: true, blue: true }
    };

    // El admin en rojo puede asignar como lider de azul a otro jugador de azul
    assert.equal(Formacion.puedeDesignarLiderEquipo({ actor: rAdmin, objetivo: bComp, sala }).ok, true);
    // Un jugador normal de rojo NO puede asignar lider en azul
    assert.equal(Formacion.puedeDesignarLiderEquipo({ actor: rLider, objetivo: bComp, sala }).ok, false);

    // El lider (no admin) de rojo SI puede mandar al banco al admin que juega en rojo (incluso con equipos bloqueados)
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: rAdmin, destinoEquipo: null, sala }).ok, true);
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: rLider, jugadorA: rAdmin, jugadorB: sup, sala }).ok, true);
    // Pero el lider de rojo NO puede mandar al banco a alguien del equipo azul
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: bComp, destinoEquipo: null, sala }).ok, false);
});

test('jugadores en el banco pueden solicitar unirse y lider o admin responden solicitudes', () => {
    const rLider = { id: 'r1', equipo: 'red', admin: false };
    const bComp = { id: 'b2', equipo: 'blue', admin: false };
    const sup = { id: 's1', equipo: null, admin: false };
    const supAdmin = { id: 'sa', equipo: null, admin: true };
    const sala = {
        jugadores: [rLider, bComp, sup, supAdmin],
        lideres: { red: 'r1', blue: null }
    };

    assert.equal(Formacion.puedeSolicitarEquipo({ actor: sup, equipo: 'red' }).ok, true);
    assert.equal(Formacion.puedeSolicitarEquipo({ actor: sup, equipo: 'blue' }).ok, true);
    assert.equal(Formacion.puedeSolicitarEquipo({ actor: rLider, equipo: 'blue' }).ok, false);

    assert.equal(Formacion.puedeResponderSolicitud({ actor: rLider, objetivo: sup, equipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeResponderSolicitud({ actor: rLider, objetivo: sup, equipo: 'blue', sala }).ok, false);
    assert.equal(Formacion.puedeResponderSolicitud({ actor: supAdmin, objetivo: sup, equipo: 'blue', sala }).ok, true);
    assert.equal(Formacion.puedeResponderSolicitud({ actor: bComp, objetivo: sup, equipo: 'blue', sala }).ok, false);

    const limpias = Formacion.limpiarSolicitudesEquipo({
        jugadores: sala.jugadores,
        solicitudesEquipo: { red: ['s1', 'r1', 's1', 'fantasma'], blue: ['b2', 'sa'] }
    });
    assert.deepEqual(limpias, { red: ['s1'], blue: ['sa'] });
});

test('admin tiene control total para mover, intercambiar y asignar lideres en cualquier equipo o banca', () => {
    const adminRed = { id: 'ar', equipo: 'red', admin: true, bloqueadoTactica: false };
    const rLider = { id: 'r1', equipo: 'red', admin: false, bloqueadoTactica: false };
    const bLider = { id: 'b1', equipo: 'blue', admin: false, bloqueadoTactica: false };
    const bComp = { id: 'b2', equipo: 'blue', admin: false, bloqueadoTactica: false };
    const sup = { id: 's1', equipo: null, admin: false, bloqueadoTactica: false };
    const sala = {
        config: { equiposBloqueados: true },
        jugadores: [adminRed, rLider, bLider, bComp, sup],
        lideres: { red: 'r1', blue: 'b1' },
        bloqueoFormacionEquipo: { red: true, blue: true }
    };

    // Admin en rojo puede mover al lider de azul al banco o a rojo directamente
    assert.equal(Formacion.puedeMoverEnTactica({ actor: adminRed, objetivo: bLider, destinoEquipo: null, sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: adminRed, objetivo: bLider, destinoEquipo: 'red', sala }).ok, true);

    // Admin en rojo puede intercambiar jugadores de azul entre si, con rojo o con el banco
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: adminRed, jugadorA: bLider, jugadorB: sup, sala }).ok, true);
    assert.equal(Formacion.puedeIntercambiarEnTactica({ actor: adminRed, jugadorA: rLider, jugadorB: bComp, sala }).ok, true);

    // Admin puede asignar lider directamente a un jugador del banco hacia cualquier equipo
    const desBanco = Formacion.puedeDesignarLiderEquipo({ actor: adminRed, objetivo: sup, equipoDestino: 'blue', sala });
    assert.equal(desBanco.ok, true);
    assert.equal(desBanco.equipo, 'blue');
});

test('cuando un equipo esta bloqueado nadie puede unirse salvo que lo una el admin o el lider de ese equipo', () => {
    const rLider = { id: 'r1', equipo: 'red', admin: false, bloqueadoTactica: false };
    const bLider = { id: 'b1', equipo: 'blue', admin: false, bloqueadoTactica: false };
    const bComp = { id: 'b2', equipo: 'blue', admin: false, bloqueadoTactica: false };
    const sup = { id: 's1', equipo: null, admin: false, bloqueadoTactica: false };
    const supAdmin = { id: 'sa', equipo: null, admin: true, bloqueadoTactica: false };
    const sala = {
        config: { equiposBloqueados: false },
        jugadores: [rLider, bLider, bComp, sup, supAdmin],
        lideres: { red: 'r1', blue: 'b1' },
        bloqueoFormacionEquipo: { red: true, blue: false }
    };

    // Suplente y jugador del equipo rival NO pueden unirse por su cuenta al equipo rojo bloqueado
    assert.equal(Formacion.puedeMoverEnTactica({ actor: sup, objetivo: sup, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: bComp, objetivo: bComp, destinoEquipo: 'red', sala }).ok, false);
    // Pero si pueden unirse al equipo azul que esta libre
    assert.equal(Formacion.puedeMoverEnTactica({ actor: sup, objetivo: sup, destinoEquipo: 'blue', sala }).ok, true);

    // El lider del equipo bloqueado SI puede sumar a un jugador del banco a su equipo o aceptar su solicitud
    assert.equal(Formacion.puedeMoverEnTactica({ actor: rLider, objetivo: sup, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeResponderSolicitud({ actor: rLider, objetivo: sup, equipo: 'red', sala }).ok, true);

    // El lider del otro equipo NO puede meter jugadores al equipo rojo bloqueado
    assert.equal(Formacion.puedeMoverEnTactica({ actor: bLider, objetivo: sup, destinoEquipo: 'red', sala }).ok, false);
    assert.equal(Formacion.puedeResponderSolicitud({ actor: bLider, objetivo: sup, equipo: 'red', sala }).ok, false);

    // El admin SI puede unirse a si mismo o sumar a cualquier jugador al equipo bloqueado
    assert.equal(Formacion.puedeMoverEnTactica({ actor: supAdmin, objetivo: supAdmin, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeMoverEnTactica({ actor: supAdmin, objetivo: sup, destinoEquipo: 'red', sala }).ok, true);
    assert.equal(Formacion.puedeResponderSolicitud({ actor: supAdmin, objetivo: sup, equipo: 'red', sala }).ok, true);
});

