const test = require('node:test');
const assert = require('node:assert/strict');

const FisicaHbs = require('../js/local/fisica-hbs.js');
const FisicaHaxball = require('../js/local/fisica-haxball.js');
const ReglasEspeciales = require('../js/online/reglas-especiales.js');
const MotorPartido = require('../js/online/motor-partido.js');

const ESTADIOS = ReglasEspeciales.construirEstadiosEspeciales(FisicaHbs);
const mapaF11 = ESTADIOS.find(m => m.id === 'rs_futbol11');
const mapaF5 = ESTADIOS.find(m => m.id === 'rs_futbol5');
const mapaFutsal5 = ESTADIOS.find(m => m.id === 'futsal_bot_x5');
const mapaFutsal7 = ESTADIOS.find(m => m.id === 'futsal_bot_x7');

function crearFisicaSimulada(mapa, players = [], ball = null) {
    const cx = mapa.width * 0.5;
    const cy = mapa.height * 0.5;
    return {
        mapa,
        field: mapa.field,
        goalTop: mapa.goalTop,
        goalBottom: mapa.goalBottom,
        ball: ball || { x: cx, y: cy, vx: 0, vy: 0, r: (mapa.ballPhysics && mapa.ballPhysics.radius) || 9.2 },
        players,
        touchEvents: [],
        kickEvents: [],
        kickImpactEvents: [],
        lastTouch: null,
        lastTouchSuperKick: false,
        lastPowerImpact: null
    };
}

test('construirEstadiosEspeciales genera los 4 estadios (Fútbol 11, Fútbol 5 y Futsal x5/x7) válidos y escalables', () => {
    assert.equal(ESTADIOS.length, 4);
    assert.ok(mapaF11 && mapaF5 && mapaFutsal5 && mapaFutsal7);
    for (const m of ESTADIOS) {
        assert.equal(m.hbs, true);
        assert.equal(m.esEstadioEspecial, true);
        assert.ok(m.mecanicas && m.mecanicas.realSoccer && m.mecanicas.powerShot && m.mecanicas.comba);
        assert.ok(m.field && m.field.right > m.field.left && m.field.bottom > m.field.top);
        assert.ok(m.goalBottom > m.goalTop);
        const escalado = FisicaHbs.escalarMapaHbs(m, { id: 'original', factor: 1 });
        assert.equal(escalado.esEstadioEspecial, true);
        assert.equal(escalado.mecanicas.badge, m.mecanicas.badge);
    }
    assert.equal(mapaF11.mecanicas.offside, true);
    assert.equal(mapaF5.mecanicas.offside, false);
    assert.equal(mapaFutsal5.mecanicas.offside, false);
    assert.equal(mapaFutsal7.mecanicas.offside, false);
});

test('estricto gating: las mecánicas especiales SOLO se activan en los 4 estadios especiales', () => {
    const mapaClasico = FisicaHaxball.normalizarMapa({
        id: 'classic',
        name: 'Clásica',
        width: 1120,
        height: 540,
        margin: 56,
        goalHeight: 164
    });
    const mapaClub = { ...mapaClasico, id: 'club_boca', esClub: true };
    const mapaHbsComun = { id: 'hbs_custom_1', hbs: true, name: 'Otro HBS' };

    assert.equal(ReglasEspeciales.obtenerMecanicasEstadio(null), null);
    assert.equal(ReglasEspeciales.obtenerMecanicasEstadio(mapaClasico), null);
    assert.equal(ReglasEspeciales.obtenerMecanicasEstadio(mapaClub), null);
    assert.equal(ReglasEspeciales.obtenerMecanicasEstadio(mapaHbsComun), null);
    assert.equal(ReglasEspeciales.crearMotorReglasEspeciales(mapaClasico), null);
    assert.equal(ReglasEspeciales.crearMotorReglasEspeciales(mapaHbsComun), null);

    assert.ok(ReglasEspeciales.obtenerMecanicasEstadio(mapaF11));
    assert.ok(ReglasEspeciales.obtenerMecanicasEstadio(mapaFutsal5));
    assert.ok(ReglasEspeciales.crearMotorReglasEspeciales(mapaF11));
});

test('detectarFueraDeCampo distingue pelota dentro, zona de arco, lateral, córner y saque de arco', () => {
    const field = mapaF11.field;
    const goalTop = mapaF11.goalTop;
    const goalBottom = mapaF11.goalBottom;
    const cx = (field.left + field.right) * 0.5;
    const cy = (field.top + field.bottom) * 0.5;

    // Dentro de la cancha -> null
    assert.equal(ReglasEspeciales.detectarFueraDeCampo({ x: cx, y: cy, r: 9 }, field, goalTop, goalBottom, 'red'), null);

    // Dentro del arco (entre los postes) -> null para dejar que el motor detecte gol
    assert.equal(ReglasEspeciales.detectarFueraDeCampo({ x: field.right + 15, y: cy, r: 9 }, field, goalTop, goalBottom, 'red'), null);

    // Banda superior tocada por rojo -> Lateral para azul
    const lat = ReglasEspeciales.detectarFueraDeCampo({ x: cx + 40, y: field.top - 12, r: 9 }, field, goalTop, goalBottom, 'red');
    assert.equal(lat.tipo, 'LATERAL');
    assert.equal(lat.equipo, 'blue');

    // Línea de fondo derecha tocada por defensor azul (blue defiende derecha) -> Córner para rojo
    const corner = ReglasEspeciales.detectarFueraDeCampo({ x: field.right + 14, y: field.top + 30, r: 9 }, field, goalTop, goalBottom, 'blue');
    assert.equal(corner.tipo, 'CORNER');
    assert.equal(corner.equipo, 'red');

    // Línea de fondo derecha tocada por atacante rojo -> Saque de arco para azul
    const saqueArco = ReglasEspeciales.detectarFueraDeCampo({ x: field.right + 14, y: field.bottom - 30, r: 9 }, field, goalTop, goalBottom, 'red');
    assert.equal(saqueArco.tipo, 'SAQUE_ARCO');
    assert.equal(saqueArco.equipo, 'blue');
});

test('evaluarJugadoresEnOffside identifica atacantes adelantados en campo rival y descarta habilitados', () => {
    const field = mapaF11.field;
    const midX = (field.left + field.right) * 0.5;
    const cy = (field.top + field.bottom) * 0.5;
    const players = [
        { id: 'r_pasador', equipo: 'red', x: midX - 20, y: cy },
        { id: 'r_adelantado', equipo: 'red', x: midX + 300, y: cy },
        { id: 'r_habilitado', equipo: 'red', x: midX + 120, y: cy + 60 },
        { id: 'b_def', equipo: 'blue', x: midX + 200, y: cy + 20 },
        { id: 'b_gk', equipo: 'blue', x: field.right - 35, y: cy }
    ];
    const ball = { x: midX - 10, y: cy };
    const offsideIds = ReglasEspeciales.evaluarJugadoresEnOffside(players[0], ball, players, field);
    assert.deepEqual(offsideIds, ['r_adelantado']);
});

test('calcularComba devuelve 0 en tiro recto y efecto lateral con signo en movimiento en ángulo', () => {
    const pRecto = { x: 100, y: 100, vx: 3, vy: 0 };
    const ball = { x: 125, y: 100, vx: 6, vy: 0 };
    assert.equal(ReglasEspeciales.calcularComba(pRecto, ball, { right: true }, false), 0);

    const pCurvaAbajo = { x: 100, y: 100, vx: 0, vy: 2.8 };
    const spinNormal = ReglasEspeciales.calcularComba(pCurvaAbajo, ball, { down: true }, false);
    const spinPower = ReglasEspeciales.calcularComba(pCurvaAbajo, ball, { down: true }, true);
    assert.ok(spinNormal > 0.3, `esperaba spin positivo, obtuve ${spinNormal}`);
    assert.ok(spinPower > spinNormal, 'PowerShot debe amplificar la comba');

    const pCurvaArriba = { x: 100, y: 100, vx: 0, vy: -2.8 };
    const spinNeg = ReglasEspeciales.calcularComba(pCurvaArriba, ball, { up: true }, false);
    assert.ok(spinNeg < -0.3, `esperaba spin negativo, obtuve ${spinNeg}`);
});

test('PowerShot carga al mantener patada pegado a la pelota y dispara potente al soltar (con comba)', () => {
    const motor = ReglasEspeciales.crearMotorReglasEspeciales(mapaFutsal5);
    const cx = mapaFutsal5.width * 0.5;
    const cy = mapaFutsal5.height * 0.5;
    const player = { id: 'p1', equipo: 'red', x: cx - 22, y: cy, vx: 0, vy: 2.2, r: 15 };
    const fisica = crearFisicaSimulada(mapaFutsal5, [player], { x: cx, y: cy, vx: 0, vy: 0, r: 7.4 });

    for (let t = 0; t < ReglasEspeciales.POWER_THRESHOLD_TICKS + 2; t += 1) {
        motor.procesarTick({
            fisica,
            inputsObj: { p1: { kick: true, down: true } },
            fase: 'JUGANDO',
            practica: false,
            tickActual: t
        });
    }
    assert.equal(motor.chargeRatioActual, 1);

    // Soltar kick dispara PowerShot + Comba
    const res = motor.procesarTick({
        fisica,
        inputsObj: { p1: { kick: false, down: true } },
        fase: 'JUGANDO',
        practica: false,
        tickActual: 40
    });
    assert.ok(res.eventos.some(e => e.tipo === 'powershot'));
    assert.equal(motor.powerActiveActual, true);
    assert.equal(fisica.lastTouchSuperKick, true);
    assert.ok(fisica.ball.vx > 7.5, `esperaba disparo potente, vx=${fisica.ball.vx}`);
    assert.ok(Math.abs(motor.spinActual) > 0.2, 'esperaba comba aplicada al PowerShot');

    // En ticks posteriores la comba curva la velocidad perpendicular de la pelota
    const vyAntes = fisica.ball.vy;
    for (let t = 41; t < 55; t += 1) {
        motor.procesarTick({ fisica, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: t });
    }
    assert.notEqual(fisica.ball.vy, vyAntes);
});

test('Real Soccer: pelota fuera por banda activa lateral, repele rivales y se libera al tocar el sacador', () => {
    const motor = ReglasEspeciales.crearMotorReglasEspeciales(mapaF11);
    const f = mapaF11.field;
    const cx = (f.left + f.right) * 0.5;
    const pRed = { id: 'r1', equipo: 'red', x: cx, y: f.top + 30, vx: 0, vy: 0, r: 15 };
    const pBlue = { id: 'b1', equipo: 'blue', x: cx + 20, y: f.top + 45, vx: 0, vy: 0, r: 15 };
    const fisica = crearFisicaSimulada(mapaF11, [pRed, pBlue], { x: cx, y: f.top - 14, vx: 0, vy: -3, r: 9.2 });
    fisica.lastTouch = 'r1';

    const resOut = motor.procesarTick({ fisica, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 10 });
    assert.ok(resOut.eventos.some(e => e.tipo === 'parada' && e.subtipo === 'LATERAL'));
    assert.ok(motor.paradaActual);
    assert.equal(motor.paradaActual.equipo, 'blue');

    // El rival (red) debe haber sido repelido fuera del radio de respeto
    const distRival = Math.hypot(pRed.x - motor.paradaActual.x, pRed.y - motor.paradaActual.y);
    assert.ok(distRival >= motor.paradaActual.r + pRed.r - 1);

    // Cuando el equipo sacador (blue) toca la pelota, se reanuda el juego
    fisica.touchEvents.push({ player: pBlue, fuePatada: true });
    motor.procesarTick({ fisica, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 11 });
    assert.equal(motor.paradaActual, null);
});

test('Offside se cobra en Fútbol 11 y NO en Futsal Bot', () => {
    const f11 = mapaF11.field;
    const midX = (f11.left + f11.right) * 0.5;
    const cy = (f11.top + f11.bottom) * 0.5;
    const playersF11 = [
        { id: 'r1', equipo: 'red', x: midX - 20, y: cy, vx: 0, vy: 0, r: 15 },
        { id: 'r2', equipo: 'red', x: midX + 320, y: cy, vx: 0, vy: 0, r: 15 },
        { id: 'b1', equipo: 'blue', x: midX + 180, y: cy + 30, vx: 0, vy: 0, r: 15 },
        { id: 'b2', equipo: 'blue', x: f11.right - 30, y: cy, vx: 0, vy: 0, r: 15 }
    ];
    const fis11 = crearFisicaSimulada(mapaF11, playersF11, { x: midX - 10, y: cy, vx: 5, vy: 0, r: 9.2 });
    const motor11 = ReglasEspeciales.crearMotorReglasEspeciales(mapaF11);

    // r1 patea estando r2 adelantado
    fis11.touchEvents.push({ player: playersF11[0], fuePatada: true });
    motor11.procesarTick({ fisica: fis11, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 1 });
    fis11.touchEvents.length = 0;

    // r2 toca la pelota -> Offside para azul
    fis11.ball.x = playersF11[1].x;
    fis11.touchEvents.push({ player: playersF11[1], fuePatada: false });
    const resOff = motor11.procesarTick({ fisica: fis11, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 10 });
    assert.ok(resOff.eventos.some(e => e.tipo === 'offside'));
    assert.equal(motor11.paradaActual.tipo, 'OFFSIDE');
    assert.equal(motor11.paradaActual.equipo, 'blue');

    // En Futsal Bot el mismo escenario NO cobra offside
    const f5 = mapaFutsal5.field;
    const mid5 = (f5.left + f5.right) * 0.5;
    const cy5 = (f5.top + f5.bottom) * 0.5;
    const players5 = [
        { id: 'r1', equipo: 'red', x: mid5 - 20, y: cy5, vx: 0, vy: 0, r: 15 },
        { id: 'r2', equipo: 'red', x: mid5 + 220, y: cy5, vx: 0, vy: 0, r: 15 },
        { id: 'b1', equipo: 'blue', x: mid5 + 100, y: cy5 + 30, vx: 0, vy: 0, r: 15 },
        { id: 'b2', equipo: 'blue', x: f5.right - 30, y: cy5, vx: 0, vy: 0, r: 15 }
    ];
    const fis5 = crearFisicaSimulada(mapaFutsal5, players5, { x: mid5 - 10, y: cy5, vx: 5, vy: 0, r: 7.4 });
    const motor5 = ReglasEspeciales.crearMotorReglasEspeciales(mapaFutsal5);
    fis5.touchEvents.push({ player: players5[0], fuePatada: true });
    motor5.procesarTick({ fisica: fis5, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 1 });
    fis5.touchEvents.length = 0;
    fis5.touchEvents.push({ player: players5[1], fuePatada: false });
    const resNoOff = motor5.procesarTick({ fisica: fis5, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 10 });
    assert.equal(resNoOff.eventos.some(e => e.tipo === 'offside'), false);
    assert.equal(motor5.paradaActual, null);
});

test('Falta fuerte sin pelota cobra tiro libre afuera del área y penal adentro del área rival', () => {
    const f = mapaF5.field;
    const cy = (f.top + f.bottom) * 0.5;
    const motor = ReglasEspeciales.crearMotorReglasEspeciales(mapaF5);

    // Choque dentro del área azul (victima rojo, agresor azul) -> ¡PENAL! para rojo
    const agresor = { id: 'b1', equipo: 'blue', x: f.right - 70, y: cy, vx: -5.5, vy: 0, r: 15 };
    const victima = { id: 'r1', equipo: 'red', x: f.right - 98, y: cy, vx: 0, vy: 0, r: 15 };
    const fis = crearFisicaSimulada(mapaF5, [agresor, victima], { x: f.left + 120, y: cy, vx: 0, vy: 0, r: 9.4 });

    const res = motor.procesarTick({ fisica: fis, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 5 });
    assert.ok(res.eventos.some(e => e.tipo === 'penal'));
    assert.equal(motor.paradaActual.tipo, 'PENAL');
    assert.equal(motor.paradaActual.equipo, 'red');
});

test('MotorPartidoOnline expone foto.rs SOLO en estadios especiales y null en canchas clásicas', () => {
    const mapaClasico = FisicaHaxball.normalizarMapa({
        id: 'classic',
        name: 'Clásica',
        width: 840,
        height: 400,
        goalHeight: 120,
        profundidadArco: 45,
        escala: 1,
        modo: 'normal'
    });
    const crearSala = mapa => ({
        id: 'TESTRS',
        hostId: 'r1',
        jugadores: [
            { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
            { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 3,
            goles: 3,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: false,
            resumenActivo: true
        },
        mapa
    });

    const salaClasica = crearSala(mapaClasico);
    const motorClasico = MotorPartido.crearMotorPartido({});
    motorClasico.iniciarPartido({ sala: salaClasica, practica: false, iniciadorId: 'r1' });
    motorClasico.procesarTick({ sala: salaClasica });
    const fotoClasica = motorClasico.obtenerFotoActual();
    assert.ok(fotoClasica);
    assert.equal(motorClasico.partidoActual.reglasEspeciales, null);
    assert.equal(fotoClasica.rs, undefined);

    const salaEspecial = crearSala(mapaF11);
    const motorEspecial = MotorPartido.crearMotorPartido({});
    motorEspecial.iniciarPartido({ sala: salaEspecial, practica: false, iniciadorId: 'r1' });
    motorEspecial.procesarTick({ sala: salaEspecial });
    const fotoEspecial = motorEspecial.obtenerFotoActual();
    assert.ok(fotoEspecial);
    assert.ok(motorEspecial.partidoActual.reglasEspeciales);
    assert.ok(Array.isArray(fotoEspecial.rs), 'esperaba foto.rs compacto en estadio especial');
    assert.equal(fotoEspecial.rs.length, 10);
});

test('Saques (lateral/córner/saque de arco) dan 18 segundos de tiempo (>= 1000 ticks) antes de liberarse', () => {
    assert.ok(ReglasEspeciales.SET_PIECE_TIMEOUT_TICKS >= 1000, `esperaba >= 1000 ticks, obtuve ${ReglasEspeciales.SET_PIECE_TIMEOUT_TICKS}`);
    const motor = ReglasEspeciales.crearMotorReglasEspeciales(mapaF11);
    const f = mapaF11.field;
    const cx = (f.left + f.right) * 0.5;
    const pRed = { id: 'r1', equipo: 'red', x: cx - 120, y: f.top + 80, vx: 0, vy: 0, r: 15 };
    const pBlue = { id: 'b1', equipo: 'blue', x: cx + 180, y: f.top + 80, vx: 0, vy: 0, r: 15 };
    const fisica = crearFisicaSimulada(mapaF11, [pRed, pBlue], { x: cx, y: f.top - 14, vx: 0, vy: -3, r: 9.2 });
    fisica.lastTouch = 'r1';

    motor.procesarTick({ fisica, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: 1 });
    assert.ok(motor.paradaActual);
    assert.equal(motor.paradaActual.tipo, 'LATERAL');

    // Después de 600 ticks (10 segundos), el saque todavía debe seguir activo
    for (let t = 2; t <= 601; t += 1) {
        motor.procesarTick({ fisica, inputsObj: {}, fase: 'JUGANDO', practica: false, tickActual: t });
    }
    assert.ok(motor.paradaActual, 'el lateral no debe expirar a los 10 segundos');
    assert.ok(motor.paradaActual.ticksRestantes > 400);
});

test('MotorPartidoOnline end-to-end: mantener patada en cancha especial carga PowerShot sin patear antes de tiempo y al soltar dispara potente con comba', () => {
    const sala = {
        id: 'TESTPS',
        hostId: 'r1',
        jugadores: [
            { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
            { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 3,
            goles: 5,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: false,
            resumenActivo: true
        },
        mapa: mapaFutsal5
    };
    const eventosEmitidos = [];
    const motor = MotorPartido.crearMotorPartido({
        onEmitEvento: ev => eventosEmitidos.push(ev)
    });
    motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });

    const p = motor.partidoActual;
    const f = p.fisica;
    const pRed = f.players.find(pl => pl.id === 'r1');
    const pBlue = f.players.find(pl => pl.id === 'b1');
    p.fase = 'JUGANDO';
    f.waitingForKickOff = false;
    // Posicionar jugador justo a la izquierda de la pelota en juego abierto
    f.ball.x = mapaFutsal5.width * 0.5;
    f.ball.y = mapaFutsal5.height * 0.5;
    f.ball.vx = 0;
    f.ball.vy = 0;
    pRed.x = f.ball.x - (pRed.r + f.ball.r + 4);
    pRed.y = f.ball.y;
    pRed.vx = 0;
    pRed.vy = 0;
    pBlue.x = mapaFutsal5.field.right - 60;
    pBlue.y = f.ball.y;

    // Mantener Space (bit 16) pegado a la pelota durante POWER_THRESHOLD_TICKS + 2 ticks
    const ballXInicial = f.ball.x;
    motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
    for (let t = 0; t < ReglasEspeciales.POWER_THRESHOLD_TICKS + 2; t += 1) {
        motor.procesarTick({ sala });
    }

    assert.equal(p.reglasEspeciales.chargeRatioActual, 1, 'PowerShot debe alcanzar carga 100%');
    assert.ok(Math.abs(f.ball.x - ballXInicial) < 25, `la pelota no debe salir pateada en el tick 1 mientras se carga (dx=${f.ball.x - ballXInicial})`);

    // Soltar Space manteniendo Abajo (bit 2) dispara PowerShot + Comba
    motor.recibirEntrada({ jugadorId: 'r1', bits: 2, tickTecla: 0 });
    motor.procesarTick({ sala });

    const speedDisparo = Math.hypot(f.ball.vx, f.ball.vy);
    const fotoDisparo = motor.obtenerFotoActual();
    assert.ok(speedDisparo > 8, `esperaba velocidad PowerShot > 8, obtuve ${speedDisparo}`);
    assert.equal(p.reglasEspeciales.powerActiveActual, true);
    assert.equal(fotoDisparo.rs[1], 1, 'foto.rs[1] debe marcar powerActive');
    assert.ok(Math.abs(p.reglasEspeciales.spinActual) > 0.35, `esperaba comba fuerte en PowerShot, obtuve ${p.reglasEspeciales.spinActual}`);
    assert.ok(eventosEmitidos.some(e => e.tipo === 'patada'), 'debe emitir evento de patada');

    // Medir curvatura de la trayectoria en vuelo abierto durante 30 ticks
    const anguloInicial = Math.atan2(f.ball.vy, f.ball.vx);
    motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    for (let t = 0; t < 30; t += 1) {
        motor.procesarTick({ sala });
    }
    const anguloFinal = Math.atan2(f.ball.vy, f.ball.vx);
    let deltaAngulo = Math.abs(anguloFinal - anguloInicial);
    if (deltaAngulo > Math.PI) deltaAngulo = Math.PI * 2 - deltaAngulo;
    const grados = deltaAngulo * (180 / Math.PI);
    assert.ok(grados > 15, `esperaba curvatura visible > 15°, obtuve ${grados.toFixed(1)}°`);
});

test('MotorPartidoOnline end-to-end: patada rápida en juego abierto aplica comba y dobla claramente la trayectoria', () => {
    const sala = {
        id: 'TESTCB',
        hostId: 'r1',
        jugadores: [
            { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
            { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 3,
            goles: 5,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: false,
            resumenActivo: true
        },
        mapa: mapaF11
    };
    const motor = MotorPartido.crearMotorPartido({});
    motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });

    const p = motor.partidoActual;
    const f = p.fisica;
    const pRed = f.players.find(pl => pl.id === 'r1');
    const pBlue = f.players.find(pl => pl.id === 'b1');
    p.fase = 'JUGANDO';
    f.waitingForKickOff = false;
    f.ball.x = mapaF11.width * 0.5;
    f.ball.y = mapaF11.height * 0.5;
    f.ball.vx = 0;
    f.ball.vy = 0;
    pRed.x = f.ball.x - (pRed.r + f.ball.r + 3);
    pRed.y = f.ball.y;
    pRed.vx = 0;
    pRed.vy = 1.6;
    pBlue.x = mapaF11.field.right - 80;
    pBlue.y = f.ball.y;

    // Toque corto de patada (3 ticks) sosteniendo dirección perpendicular (Abajo)
    motor.recibirEntrada({ jugadorId: 'r1', bits: 16 | 2, tickTecla: 0 });
    for (let t = 0; t < 3; t += 1) {
        motor.procesarTick({ sala });
    }
    motor.recibirEntrada({ jugadorId: 'r1', bits: 2, tickTecla: 0 });
    motor.procesarTick({ sala });

    const speed = Math.hypot(f.ball.vx, f.ball.vy);
    assert.ok(speed > 4.5, `esperaba disparo normal > 4.5, obtuve ${speed}`);
    assert.equal(p.reglasEspeciales.powerActiveActual, false, 'toque corto no debe activar PowerShot');
    assert.ok(Math.abs(p.reglasEspeciales.spinActual) > 0.35, `esperaba comba en juego abierto, obtuve ${p.reglasEspeciales.spinActual}`);

    const anguloInicial = Math.atan2(f.ball.vy, f.ball.vx);
    motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    for (let t = 0; t < 35; t += 1) {
        motor.procesarTick({ sala });
    }
    const anguloFinal = Math.atan2(f.ball.vy, f.ball.vx);
    let deltaAngulo = Math.abs(anguloFinal - anguloInicial);
    if (deltaAngulo > Math.PI) deltaAngulo = Math.PI * 2 - deltaAngulo;
    const grados = deltaAngulo * (180 / Math.PI);
    assert.ok(grados > 12, `esperaba curvatura en juego abierto > 12°, obtuve ${grados.toFixed(1)}°`);
});

test('PowerShot tiene zona muerta sin potencia y tarda más en cargar (>= 50 ticks)', () => {
    assert.ok(ReglasEspeciales.POWER_DELAY_TICKS >= 20, `POWER_DELAY_TICKS debe ser >= 20 (actual ${ReglasEspeciales.POWER_DELAY_TICKS})`);
    assert.ok(ReglasEspeciales.POWER_THRESHOLD_TICKS >= 50, `POWER_THRESHOLD_TICKS debe ser >= 50 (actual ${ReglasEspeciales.POWER_THRESHOLD_TICKS})`);
    assert.ok(ReglasEspeciales.POWER_MAX_TICKS > ReglasEspeciales.POWER_THRESHOLD_TICKS);

    const motor = ReglasEspeciales.crearMotorReglasEspeciales(mapaFutsal5);
    const f = crearFisicaSimulada(mapaFutsal5, [
        { id: 'r1', equipo: 'red', x: 0, y: 0, vx: 0, vy: 0, r: 15, pateando: false }
    ]);
    f.players[0].x = f.ball.x - (f.players[0].r + f.ball.r + 3);
    f.players[0].y = f.ball.y;

    // Durante toda la zona muerta inicial (POWER_DELAY_TICKS) la potencia ganada es estrictamente 0
    for (let t = 0; t < ReglasEspeciales.POWER_DELAY_TICKS; t += 1) {
        motor.procesarTick({
            fisica: f,
            inputsObj: { r1: { up: false, down: false, left: false, right: false, kick: true, kickPressed: true } },
            fase: 'JUGANDO',
            practica: false,
            tickActual: t + 1
        });
        assert.equal(motor.chargeRatioActual, 0, `en tick ${t + 1} (dentro de la zona muerta) chargeRatioActual debe ser 0`);
    }

    // A mitad de la rampa real (entre POWER_DELAY_TICKS y POWER_THRESHOLD_TICKS) debe estar ~50%
    const tickMitad = Math.round((ReglasEspeciales.POWER_DELAY_TICKS + ReglasEspeciales.POWER_THRESHOLD_TICKS) / 2);
    for (let t = ReglasEspeciales.POWER_DELAY_TICKS; t < tickMitad; t += 1) {
        motor.procesarTick({
            fisica: f,
            inputsObj: { r1: { up: false, down: false, left: false, right: false, kick: true, kickPressed: true } },
            fase: 'JUGANDO',
            practica: false,
            tickActual: t + 1
        });
    }
    assert.ok(motor.chargeRatioActual > 0.35 && motor.chargeRatioActual < 0.65, `en tick ${tickMitad} debía estar a mitad de carga, obtuve ${motor.chargeRatioActual}`);

    for (let t = tickMitad; t < ReglasEspeciales.POWER_THRESHOLD_TICKS; t += 1) {
        motor.procesarTick({
            fisica: f,
            inputsObj: { r1: { up: false, down: false, left: false, right: false, kick: true, kickPressed: true } },
            fase: 'JUGANDO',
            practica: false,
            tickActual: t + 1
        });
    }
    assert.equal(motor.chargeRatioActual, 1, 'al llegar a POWER_THRESHOLD_TICKS debe estar al 100%');
});

test('Ajustes de sala: tiroPotente y tiroEfecto se integran en estadios clásicos sin activar Real Soccer', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120 };
    assert.equal(ReglasEspeciales.obtenerMecanicasEstadio(mapaClasico, { tiroPotente: false, tiroEfecto: false }), null);

    const soloPower = ReglasEspeciales.obtenerMecanicasEstadio(mapaClasico, { tiroPotente: true, tiroEfecto: false });
    assert.equal(soloPower.powerShot, true);
    assert.equal(soloPower.comba, false);
    assert.equal(soloPower.realSoccer, false);
    assert.equal(soloPower.offside, false);
    assert.equal(soloPower.faltas, false);

    const soloComba = ReglasEspeciales.obtenerMecanicasEstadio(mapaClasico, { tiroPotente: false, tiroEfecto: true });
    assert.equal(soloComba.powerShot, false);
    assert.equal(soloComba.comba, true);
    assert.equal(soloComba.realSoccer, false);

    const ambos = ReglasEspeciales.obtenerMecanicasEstadio(mapaClasico, { tiroPotente: true, tiroEfecto: true });
    assert.equal(ambos.powerShot, true);
    assert.equal(ambos.comba, true);
    assert.equal(ambos.badge, 'Power + Comba');
});

test('MotorPartidoOnline end-to-end: estadio clásico con tiroPotente y tiroEfecto activados en ajustes', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120, modo: 'normal' };
    const sala = {
        id: 'TESTAJ',
        hostId: 'r1',
        jugadores: [
            { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
            { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 3,
            goles: 5,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: false,
            resumenActivo: true,
            tiroPotente: true,
            tiroEfecto: true
        },
        mapa: mapaClasico
    };

    const motor = MotorPartido.crearMotorPartido({});
    motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });
    const p = motor.partidoActual;
    assert.ok(p.reglasEspeciales, 'debe instanciar motor de reglas especiales cuando los ajustes están activos');
    assert.equal(p.reglasEspeciales.mecanicas.powerShot, true);
    assert.equal(p.reglasEspeciales.mecanicas.comba, true);
    assert.equal(p.reglasEspeciales.mecanicas.realSoccer, false);

    const f = p.fisica;
    const pRed = f.players.find(pl => pl.id === 'r1');
    const pBlue = f.players.find(pl => pl.id === 'b1');
    p.fase = 'JUGANDO';
    f.waitingForKickOff = false;
    f.ball.x = f.mapa.width * 0.5;
    f.ball.y = f.mapa.height * 0.5;
    f.ball.vx = 0;
    f.ball.vy = 0;
    pRed.x = f.ball.x - (pRed.r + f.ball.r + 3);
    pRed.y = f.ball.y;
    pRed.vx = 0;
    pRed.vy = 0;
    pBlue.x = f.mapa.field.right - 60;
    pBlue.y = f.ball.y;

    motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
    for (let t = 0; t < ReglasEspeciales.POWER_THRESHOLD_TICKS + 2; t += 1) {
        motor.procesarTick({ sala });
    }
    assert.equal(p.reglasEspeciales.chargeRatioActual, 1);

    motor.recibirEntrada({ jugadorId: 'r1', bits: 2, tickTecla: 0 });
    motor.procesarTick({ sala });
    const speed = Math.hypot(f.ball.vx, f.ball.vy);
    assert.ok(speed > 10, `esperaba PowerShot potente en estadio clásico escalado (> 10), obtuve ${speed.toFixed(2)}`);
    assert.equal(p.reglasEspeciales.powerActiveActual, true);
    assert.ok(Math.abs(p.reglasEspeciales.spinActual) > 0.35);

    const anguloInicial = Math.atan2(f.ball.vy, f.ball.vx);
    motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    for (let t = 0; t < 26; t += 1) {
        motor.procesarTick({ sala });
    }
    const anguloFinal = Math.atan2(f.ball.vy, f.ball.vx);
    let deltaAngulo = Math.abs(anguloFinal - anguloInicial);
    if (deltaAngulo > Math.PI) deltaAngulo = Math.PI * 2 - deltaAngulo;
    assert.ok(deltaAngulo * (180 / Math.PI) > 10, 'la pelota debe curvar con Comba en estadio clásico');
});

test('MotorPartidoOnline end-to-end: estadio clásico solo con tiroEfecto (sin tiroPotente) curva en patada normal', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120, modo: 'normal' };
    const sala = {
        id: 'TESTEF',
        hostId: 'r1',
        jugadores: [
            { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
            { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 3,
            goles: 5,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: false,
            resumenActivo: true,
            tiroPotente: false,
            tiroEfecto: true
        },
        mapa: mapaClasico
    };

    const motor = MotorPartido.crearMotorPartido({});
    motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });
    const p = motor.partidoActual;
    const f = p.fisica;
    const pRed = f.players.find(pl => pl.id === 'r1');
    const pBlue = f.players.find(pl => pl.id === 'b1');
    p.fase = 'JUGANDO';
    f.waitingForKickOff = false;
    f.ball.x = f.mapa.width * 0.5;
    f.ball.y = f.mapa.height * 0.5;
    f.ball.vx = 0;
    f.ball.vy = 0;
    pRed.x = f.ball.x - (pRed.r + f.ball.r + 2);
    pRed.y = f.ball.y;
    pRed.vx = 0;
    pRed.vy = 1.6;
    pBlue.x = f.mapa.field.right - 60;
    pBlue.y = f.ball.y;

    // Patada instantánea normal con dirección Abajo
    motor.recibirEntrada({ jugadorId: 'r1', bits: 16 | 2, tickTecla: 0 });
    motor.procesarTick({ sala });

    assert.equal(p.reglasEspeciales.powerActiveActual, false);
    assert.ok(Math.abs(p.reglasEspeciales.spinActual) > 0.35, `esperaba comba en patada instantánea, obtuve ${p.reglasEspeciales.spinActual}`);

    const anguloInicial = Math.atan2(f.ball.vy, f.ball.vx);
    motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    for (let t = 0; t < 26; t += 1) {
        motor.procesarTick({ sala });
    }
    const anguloFinal = Math.atan2(f.ball.vy, f.ball.vx);
    let deltaAngulo = Math.abs(anguloFinal - anguloInicial);
    if (deltaAngulo > Math.PI) deltaAngulo = Math.PI * 2 - deltaAngulo;
    assert.ok(deltaAngulo * (180 / Math.PI) > 10, 'la patada instantánea con tiroEfecto debe curvar');
});

test('normalizarAjustesTiro acota valores, usa efecto mínimo por defecto y escala delay/umbral según velocidad de carga', () => {
    const def = ReglasEspeciales.normalizarAjustesTiro();
    assert.equal(def.efectoIntensidad, ReglasEspeciales.AJUSTES_TIRO_LIMITES.efectoIntensidad.min);
    assert.equal(def.efectoIntensidad, 0.4);
    assert.equal(def.potenciaFuerza, 1.85);
    assert.equal(def.potenciaVelocidadCarga, 1);
    assert.equal(def.powerDelayTicks, ReglasEspeciales.POWER_DELAY_TICKS);
    assert.equal(def.powerThresholdTicks, ReglasEspeciales.POWER_THRESHOLD_TICKS);

    const rapido = ReglasEspeciales.normalizarAjustesTiro({
        efectoIntensidad: 99,
        potenciaFuerza: 99,
        potenciaVelocidadCarga: 99
    });
    assert.equal(rapido.efectoIntensidad, 2);
    assert.equal(rapido.potenciaFuerza, 2.6);
    assert.equal(rapido.potenciaVelocidadCarga, 2);
    assert.equal(rapido.powerDelayTicks, Math.round(ReglasEspeciales.POWER_DELAY_TICKS / 2));
    assert.equal(rapido.powerThresholdTicks, Math.round(ReglasEspeciales.POWER_THRESHOLD_TICKS / 2));

    const lento = ReglasEspeciales.normalizarAjustesTiro({
        efectoIntensidad: -5,
        potenciaFuerza: 0.1,
        potenciaVelocidadCarga: 0.1
    });
    assert.equal(lento.efectoIntensidad, 0.4);
    assert.equal(lento.potenciaFuerza, 1.25);
    assert.equal(lento.potenciaVelocidadCarga, 0.5);
    assert.equal(lento.powerDelayTicks, Math.round(ReglasEspeciales.POWER_DELAY_TICKS / 0.5));
    assert.equal(lento.powerThresholdTicks, Math.round(ReglasEspeciales.POWER_THRESHOLD_TICKS / 0.5));
});

test('Ajustes de tiro potente: potenciaFuerza y potenciaVelocidadCarga modifican realmente carga y fuerza', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120, modo: 'normal' };

    const crearEscenario = (potenciaFuerza, potenciaVelocidadCarga) => {
        const sala = {
            id: 'TESTPF',
            hostId: 'r1',
            jugadores: [
                { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
                { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
            ],
            config: {
                tiempoMin: 3,
                goles: 5,
                potenciadoresModo: 'desactivado',
                potenciadoresActivos: [],
                combinarPoderes: false,
                replaysActivos: false,
                resumenActivo: true,
                tiroPotente: true,
                tiroEfecto: false,
                potenciaFuerza,
                potenciaVelocidadCarga
            },
            mapa: mapaClasico
        };
        const motor = MotorPartido.crearMotorPartido({});
        motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });
        const p = motor.partidoActual;
        const f = p.fisica;
        const pRed = f.players.find(pl => pl.id === 'r1');
        const pBlue = f.players.find(pl => pl.id === 'b1');
        p.fase = 'JUGANDO';
        f.waitingForKickOff = false;
        f.ball.x = f.mapa.width * 0.5;
        f.ball.y = f.mapa.height * 0.5;
        f.ball.vx = 0;
        f.ball.vy = 0;
        pRed.x = f.ball.x - (pRed.r + f.ball.r + 3);
        pRed.y = f.ball.y;
        pRed.vx = 0;
        pRed.vy = 0;
        pBlue.x = f.mapa.field.right - 60;
        pBlue.y = f.ball.y;
        return { sala, motor, p, f };
    };

    // Carga rápida (2.0x -> 30 ticks) vs carga lenta (0.5x -> 120 ticks)
    const fast = crearEscenario(2.5, 2.0);
    const slow = crearEscenario(1.3, 0.5);
    const fastThreshold = fast.p.reglasEspeciales.ajustes.powerThresholdTicks;
    const slowThreshold = slow.p.reglasEspeciales.ajustes.powerThresholdTicks;

    fast.motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
    slow.motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
    for (let t = 0; t < fastThreshold + 1; t += 1) {
        fast.motor.procesarTick({ sala: fast.sala });
        slow.motor.procesarTick({ sala: slow.sala });
    }
    assert.equal(fast.p.reglasEspeciales.chargeRatioActual, 1, `con velocidad 2.0x debe llegar a 100% en ${fastThreshold} ticks`);
    assert.equal(slow.p.reglasEspeciales.chargeRatioActual, 0, `con velocidad 0.5x a ${fastThreshold + 1} ticks sigue en zona muerta (0%)`);

    // Terminar de cargar el lento hasta slowThreshold ticks
    for (let t = fastThreshold + 1; t < slowThreshold + 2; t += 1) {
        slow.motor.procesarTick({ sala: slow.sala });
    }
    assert.equal(slow.p.reglasEspeciales.chargeRatioActual, 1);

    // Soltar ambos y comparar velocidades de salida (2.5x vs 1.3x)
    fast.motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    slow.motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    fast.motor.procesarTick({ sala: fast.sala });
    slow.motor.procesarTick({ sala: slow.sala });

    const speedFast = Math.hypot(fast.f.ball.vx, fast.f.ball.vy);
    const speedSlow = Math.hypot(slow.f.ball.vx, slow.f.ball.vy);
    assert.ok(speedFast > speedSlow * 1.6, `esperaba PowerShot 2.5x (${speedFast.toFixed(2)}) >> 1.3x (${speedSlow.toFixed(2)})`);
});

test('Ajuste de tiro con efecto: efectoIntensidad alta curva mucho más que baja', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120, modo: 'normal' };

    const medirCurva = (efectoIntensidad) => {
        const sala = {
            id: 'TESTCI',
            hostId: 'r1',
            jugadores: [
                { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
                { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
            ],
            config: {
                tiempoMin: 3,
                goles: 5,
                potenciadoresModo: 'desactivado',
                potenciadoresActivos: [],
                combinarPoderes: false,
                replaysActivos: false,
                resumenActivo: true,
                tiroPotente: false,
                tiroEfecto: true,
                efectoIntensidad
            },
            mapa: mapaClasico
        };
        const motor = MotorPartido.crearMotorPartido({});
        motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });
        const p = motor.partidoActual;
        const f = p.fisica;
        const pRed = f.players.find(pl => pl.id === 'r1');
        const pBlue = f.players.find(pl => pl.id === 'b1');
        p.fase = 'JUGANDO';
        f.waitingForKickOff = false;
        f.ball.x = f.mapa.width * 0.5;
        f.ball.y = f.mapa.height * 0.5;
        f.ball.vx = 0;
        f.ball.vy = 0;
        pRed.x = f.ball.x - (pRed.r + f.ball.r + 2);
        pRed.y = f.ball.y;
        pRed.vx = 0;
        pRed.vy = 1.6;
        pBlue.x = f.mapa.field.right - 60;
        pBlue.y = f.ball.y;

        motor.recibirEntrada({ jugadorId: 'r1', bits: 16 | 2, tickTecla: 0 });
        motor.procesarTick({ sala });
        const spinInicial = Math.abs(p.reglasEspeciales.spinActual);
        const anguloInicial = Math.atan2(f.ball.vy, f.ball.vx);
        motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
        for (let t = 0; t < 24; t += 1) {
            motor.procesarTick({ sala });
        }
        const anguloFinal = Math.atan2(f.ball.vy, f.ball.vx);
        let delta = Math.abs(anguloFinal - anguloInicial);
        if (delta > Math.PI) delta = Math.PI * 2 - delta;
        return { spinInicial, grados: delta * (180 / Math.PI) };
    };

    const suave = medirCurva(0.5);
    const extrema = medirCurva(1.8);
    assert.ok(extrema.spinInicial > suave.spinInicial * 2.5, `spin extrema (${extrema.spinInicial}) debe superar ampliamente a suave (${suave.spinInicial})`);
    assert.ok(extrema.grados > suave.grados * 2.2, `curvatura extrema (${extrema.grados.toFixed(1)}°) debe superar ampliamente a suave (${suave.grados.toFixed(1)}°)`);
});

test('PowerShot NO frena ni detiene una pelota que viene hacia el jugador antes de disparar', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120, modo: 'normal' };
    const sala = {
        id: 'TESTNB',
        hostId: 'r1',
        jugadores: [
            { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
            { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 3,
            goles: 5,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: false,
            resumenActivo: true,
            tiroPotente: true,
            tiroEfecto: false
        },
        mapa: mapaClasico
    };
    const motor = MotorPartido.crearMotorPartido({});
    motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });
    const p = motor.partidoActual;
    const f = p.fisica;
    const pRed = f.players.find(pl => pl.id === 'r1');
    const pBlue = f.players.find(pl => pl.id === 'b1');
    p.fase = 'JUGANDO';
    f.waitingForKickOff = false;

    // Pelota dentro del rango de carga acercándose al jugador a vx = -3.8
    pRed.x = f.mapa.width * 0.45;
    pRed.y = f.mapa.height * 0.5;
    pRed.vx = 0;
    pRed.vy = 0;
    f.ball.x = pRed.x + pRed.r + f.ball.r + 18;
    f.ball.y = pRed.y;
    f.ball.vx = -3.8;
    f.ball.vy = 0;
    pBlue.x = f.mapa.field.right - 60;
    pBlue.y = pRed.y;

    // Mantener Space durante 4 ticks mientras la pelota se acerca (sin chocar todavía)
    motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
    for (let t = 0; t < 4; t += 1) {
        motor.procesarTick({ sala });
    }

    // Sin frenado artificial (0.8^4 sería -1.55), la pelota conserva su velocidad natural de acercamiento (~ -3.65)
    assert.ok(f.ball.vx < -3.2, `la pelota NO debe frenarse al cargar PowerShot antes de disparar (vx=${f.ball.vx.toFixed(2)})`);
    assert.equal(p.reglasEspeciales.chargeRatioActual, 0, 'en tick 4 debe seguir sin ganar potencia');

    // Al soltar Space, recién ahí el disparo afecta a la pelota y la envía hacia adelante
    motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    motor.procesarTick({ sala });
    assert.ok(f.ball.vx > 4.5, `al soltar Space debe disparar normalmente hacia adelante (vx=${f.ball.vx.toFixed(2)})`);
});

test('PowerShot: soltar durante la zona muerta inicial no agrega nada de potencia extra (tiro 100% normal)', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120, modo: 'normal' };

    const dispararTras = (ticksMantener) => {
        const sala = {
            id: 'TESTDZ',
            hostId: 'r1',
            jugadores: [
                { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
                { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
            ],
            config: {
                tiempoMin: 3,
                goles: 5,
                potenciadoresModo: 'desactivado',
                potenciadoresActivos: [],
                combinarPoderes: false,
                replaysActivos: false,
                resumenActivo: true,
                tiroPotente: true,
                tiroEfecto: false
            },
            mapa: mapaClasico
        };
        const motor = MotorPartido.crearMotorPartido({});
        motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });
        const p = motor.partidoActual;
        const f = p.fisica;
        const pRed = f.players.find(pl => pl.id === 'r1');
        const pBlue = f.players.find(pl => pl.id === 'b1');
        p.fase = 'JUGANDO';
        f.waitingForKickOff = false;
        f.ball.x = f.mapa.width * 0.5;
        f.ball.y = f.mapa.height * 0.5;
        f.ball.vx = 0;
        f.ball.vy = 0;
        pRed.x = f.ball.x - (pRed.r + f.ball.r + 3);
        pRed.y = f.ball.y;
        pRed.vx = 0;
        pRed.vy = 0;
        pBlue.x = f.mapa.field.right - 60;
        pBlue.y = f.ball.y;

        motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
        for (let t = 0; t < ticksMantener; t += 1) {
            motor.procesarTick({ sala });
        }
        const chargeAntes = p.reglasEspeciales.chargeRatioActual;
        motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
        motor.procesarTick({ sala });
        return {
            chargeAntes,
            powerActive: p.reglasEspeciales.powerActiveActual,
            speed: Math.hypot(f.ball.vx, f.ball.vy)
        };
    };

    const toqueCorto = dispararTras(1);
    const finZonaMuerta = dispararTras(ReglasEspeciales.POWER_DELAY_TICKS);
    const cargaCompleta = dispararTras(ReglasEspeciales.POWER_THRESHOLD_TICKS);

    assert.equal(toqueCorto.chargeAntes, 0);
    assert.equal(finZonaMuerta.chargeAntes, 0, 'al final de la zona muerta chargeRatio debe seguir siendo 0');
    assert.equal(finZonaMuerta.powerActive, false);
    assert.ok(
        Math.abs(finZonaMuerta.speed - toqueCorto.speed) < 0.01,
        `soltar en la zona muerta (${finZonaMuerta.speed.toFixed(3)}) debe tener la misma fuerza que un tiro normal (${toqueCorto.speed.toFixed(3)})`
    );
    assert.equal(cargaCompleta.powerActive, true);
    assert.ok(cargaCompleta.speed > toqueCorto.speed * 1.75, 'al completar la carga debe aplicar toda la potencia extra');
});

test('PowerShot SOLO permite cargar y disparar cuando el jugador está tocando la pelota (no a distancia)', () => {
    const mapaClasico = { id: 'estadio_bombonera', name: 'La Bombonera', width: 1050, height: 500, goalHeight: 120, modo: 'normal' };
    const eventos = [];
    const sala = {
        id: 'TESTTC',
        hostId: 'r1',
        jugadores: [
            { id: 'r1', nombre: 'Uno', equipo: 'red', admin: true },
            { id: 'b1', nombre: 'Dos', equipo: 'blue', admin: false }
        ],
        config: {
            tiempoMin: 3,
            goles: 5,
            potenciadoresModo: 'desactivado',
            potenciadoresActivos: [],
            combinarPoderes: false,
            replaysActivos: false,
            resumenActivo: true,
            tiroPotente: true,
            tiroEfecto: false
        },
        mapa: mapaClasico
    };
    const motor = MotorPartido.crearMotorPartido({
        onEmitEvento: ev => eventos.push(ev)
    });
    motor.iniciarPartido({ sala, practica: false, iniciadorId: 'r1' });
    const p = motor.partidoActual;
    const f = p.fisica;
    const pRed = f.players.find(pl => pl.id === 'r1');
    const pBlue = f.players.find(pl => pl.id === 'b1');
    p.fase = 'JUGANDO';
    f.waitingForKickOff = false;
    pBlue.x = f.mapa.field.right - 60;
    pBlue.y = f.mapa.height * 0.5;

    const escala = f.mapa.escala || 1;
    // 1. Sin tocar la pelota (6px, 10px, 20px y 30px de aire): NO carga y NO patea al soltar
    for (const separacion of [6, 10, 20, 30]) {
        f.ball.x = f.mapa.width * 0.5;
        f.ball.y = f.mapa.height * 0.5;
        f.ball.vx = 0;
        f.ball.vy = 0;
        pRed.x = f.ball.x - (pRed.r + f.ball.r + separacion * escala);
        pRed.y = f.ball.y;
        pRed.vx = 0;
        pRed.vy = 0;

        motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
        for (let t = 0; t < ReglasEspeciales.POWER_THRESHOLD_TICKS + 2; t += 1) {
            motor.procesarTick({ sala });
        }
        assert.equal(p.reglasEspeciales.chargeRatioActual, 0, `a ${separacion}px de aire NO debe cargar PowerShot`);

        motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
        motor.procesarTick({ sala });
        assert.equal(Math.hypot(f.ball.vx, f.ball.vy), 0, `a ${separacion}px de aire NO debe patear la pelota`);
    }
    assert.equal(eventos.filter(e => e.tipo === 'patada').length, 0, 'no debe emitirse ninguna patada sin tocar la pelota');

    // 2. Cargar tocando la pelota al 100%, luego alejarse 10px y soltar: NO debe patear a distancia
    f.ball.x = f.mapa.width * 0.5;
    f.ball.y = f.mapa.height * 0.5;
    f.ball.vx = 0;
    f.ball.vy = 0;
    pRed.x = f.ball.x - (pRed.r + f.ball.r + 2 * escala);
    pRed.y = f.ball.y;
    motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
    for (let t = 0; t < ReglasEspeciales.POWER_THRESHOLD_TICKS; t += 1) {
        motor.procesarTick({ sala });
    }
    assert.equal(p.reglasEspeciales.chargeRatioActual, 1, 'tocando la pelota debe llegar a carga 100%');

    // Alejar al jugador fuera del rango de contacto justo antes de soltar
    pRed.x = f.ball.x - (pRed.r + f.ball.r + 10 * escala);
    motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    motor.procesarTick({ sala });
    assert.equal(Math.hypot(f.ball.vx, f.ball.vy), 0, 'incluso cargado al 100%, si no está tocando la pelota al soltar NO debe patear');

    // 3. Tocando la pelota al soltar: dispara normalmente
    pRed.x = f.ball.x - (pRed.r + f.ball.r + 2 * escala);
    motor.recibirEntrada({ jugadorId: 'r1', bits: 16, tickTecla: 0 });
    motor.procesarTick({ sala });
    motor.recibirEntrada({ jugadorId: 'r1', bits: 0, tickTecla: 0 });
    motor.procesarTick({ sala });
    assert.ok(Math.hypot(f.ball.vx, f.ball.vy) > 4.5, 'tocando la pelota sí debe disparar');
});





