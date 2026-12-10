const test = require('node:test');
const assert = require('node:assert/strict');

const Clubes = require('../js/online/clubes.js');
const FisicaHaxball = require('../js/local/fisica-haxball.js');
const FisicaHbs = require('../js/local/fisica-hbs.js');
require('../js/online/red.js');
require('../js/online/p2p.js');
const EstadiosArte = require('../js/online/estadios-arte.js');

const RedOnline = globalThis.RedOnline;
const P2POnline = globalThis.P2POnline;

test('fisica-haxball mantiene limites, colisiones, barreras de saque y poderes con rutas sin asignaciones', () => {
    const mapa = FisicaHaxball.normalizarMapa({
        width: 840,
        height: 400,
        goalHeight: 120,
        profundidadArco: 45,
        escala: 1,
        modo: 'normal'
    });
    const estado = FisicaHaxball.crearEstado({
        mapa,
        jugadores: [
            { id: 'p1', equipo: 'red' },
            { id: 'p2', equipo: 'blue' }
        ]
    });
    estado.waitingForKickOff = false;

    const j1 = estado.players[0];
    const j2 = estado.players[1];
    j1.x = -50;
    j1.y = -30;
    j1.vx = -100;
    j1.vy = -100;
    j1.poderes = { SPEED: 5000, BIG: 5000 };
    j1.activePower = 'SPEED';
    j1.r = j1.rBase * 1.4;

    assert.deepEqual(FisicaHaxball.poderesActivos(j1).sort(), ['BIG', 'SPEED']);

    estado.ball.x = j2.x - (j2.r + estado.ball.r - 2);
    estado.ball.y = j2.y;
    const ev = FisicaHaxball.avanzar(estado, 1000 / 60, {
        p1: { up: false, down: false, left: false, right: true, kick: false },
        p2: { up: false, down: false, left: true, right: false, kick: true }
    });

    assert.ok(j1.x >= j1.r && j1.y >= j1.r, 'limitarAlEstadio mantiene al jugador dentro del canvas');
    assert.ok(ev && Array.isArray(estado.touchEvents), 'touchEvents sigue poblado en fisica-haxball');
});

test('fisica-hbs precalcula AABB en segmentos rectos y curvos y detecta rebotes y goles', () => {
    const hbsSample = {
        name: 'Arena Test HBS',
        width: 420,
        height: 200,
        spawnDistance: 120,
        bg: { type: 'grass', width: 380, height: 180, kickOffRadius: 60, cornerRadius: 0 },
        vertexes: [
            { x: -380, y: -180 },
            { x: 380, y: -180 },
            { x: 380, y: 180 },
            { x: -380, y: 180 },
            { x: -380, y: -60 },
            { x: -380, y: 60 }
        ],
        segments: [
            { v0: 0, v1: 1, cMask: ['all'] },
            { v0: 4, v1: 5, curve: 90, cMask: ['all'] }
        ],
        planes: [
            { normal: [0, 1], dist: -180, cMask: ['all'] },
            { normal: [0, -1], dist: -180, cMask: ['all'] }
        ],
        goals: [
            { p0: [380, -60], p1: [380, 60], team: 'blue' },
            { p0: [-380, -60], p1: [-380, 60], team: 'red' }
        ],
        discs: []
    };

    const mapa = FisicaHbs.normalizarHbs(hbsSample, { id: 'test_hbs' });
    assert.equal(mapa.segments.length, 2);
    for (const seg of mapa.segments) {
        assert.ok(Number.isFinite(seg.minX) && Number.isFinite(seg.maxX));
        assert.ok(Number.isFinite(seg.minY) && Number.isFinite(seg.maxY));
        assert.ok(seg.maxX >= seg.minX && seg.maxY >= seg.minY);
    }

    const escalado = FisicaHbs.escalarMapaHbs(mapa, { id: '8v8', nombre: '8 vs 8', factor: 1.5 });
    for (const seg of escalado.segments) {
        assert.ok(seg.minX <= seg.x0 && seg.maxX >= seg.x0);
        assert.ok(seg.minY <= seg.y0 && seg.maxY >= seg.y0);
    }

    const estado = FisicaHbs.crearEstado({
        mapa,
        jugadores: [
            { id: 'r1', equipo: 'red' },
            { id: 'b1', equipo: 'blue' }
        ]
    });
    estado.waitingForKickOff = false;
    const goalBlue = mapa.goals.find(g => g.team === 'blue');
    estado.ball.x = goalBlue.x0 - 2;
    estado.ball.y = (goalBlue.y0 + goalBlue.y1) / 2;
    estado.ball.vx = 12;
    const ev = FisicaHbs.avanzar(estado, 1000 / 60, {});
    assert.ok(ev.eventos.includes('gol'));
    assert.equal(estado.lastGoalTeam, 'red', 'El gol cruzando arco derecho (blue goal) suma para red');
});

test('red.js acota avanzar(ms) en saltos grandes, interpola fotos y reconcilia prediccion', () => {
    const linea = RedOnline.crearLinea();
    const fotoA = {
        n: 10,
        f: 'JUGANDO',
        p: 0,
        t: 10000,
        m: [0, 0],
        b: [100, 100, 10, 6, 0],
        j: [['p1', 50, 80, 15, 0, '', 2, 0]]
    };
    const fotoB = {
        n: 14,
        f: 'JUGANDO',
        p: 0,
        t: 9933,
        m: [0, 0],
        b: [124, 100, 10, 6, 0],
        j: [['p1', 58, 80, 15, 0, '', 2, 0]]
    };
    linea.agregar(fotoA);
    linea.agregar(fotoB);

    // Salto masivo de pestana (10s) debe quedar acotado a <= 250ms (15 ticks)
    linea.avanzar(10000);
    const dibujo = linea.fotoParaDibujar(0);
    assert.ok(dibujo && Array.isArray(dibujo.b) && Number.isFinite(dibujo.b[0]));
    assert.ok(dibujo.b[0] <= 124 + 6 * 3, 'No debe extrapolar sin limite tras pausa larga');

    const mapa = FisicaHaxball.normalizarMapa({ width: 840, height: 400, goalHeight: 120, escala: 1 });
    const pred = RedOnline.crearPrediccion(FisicaHaxball);
    const equipos = new Map([['p1', 'red']]);
    pred.reconciliar({
        n: 1,
        f: 'JUGANDO',
        p: 0,
        s: null,
        k: 0,
        pr: 0,
        m: [0, 0],
        b: [420, 200, 10, 0, 0],
        j: [['p1', 300, 200, 15, 0, '', 0, 0, 0, 0]]
    }, mapa, equipos, 'p1', 8);
    pred.avanzar(16.7, 8, false);
    const actual = pred.estadoActual(16.7, 0);
    assert.ok(actual && actual.jugadores.get('p1'));
    assert.ok(actual.jugadores.get('p1').x >= 300);
});

test('p2p emitirATodos serializa el paquete una sola vez para multiples peers con canal abierto', () => {
    const enviadosDc1 = [];
    const enviadosDc2 = [];
    const relayEmitidos = [];

    class FakeDataChannel {
        constructor(label, out, open = true) {
            this.label = label;
            this.out = out;
            this.readyState = open ? 'open' : 'closed';
            this.bufferedAmount = 0;
        }
        send(raw) {
            this.out.push(raw);
        }
        close() {}
    }

    const dc1 = new FakeDataChannel('game', enviadosDc1, true);
    const dc2 = new FakeDataChannel('game', enviadosDc2, true);
    const dc3Cerrado = new FakeDataChannel('game', [], false);

    class FakeRTCPeerConnection {
        createDataChannel(label) {
            if (label === 'game') {
                if (this._idx === 0) return dc1;
                if (this._idx === 1) return dc2;
                return dc3Cerrado;
            }
            return new FakeDataChannel(label, [], false);
        }
        createOffer() { return Promise.resolve({ type: 'offer', sdp: 'v=0' }); }
        setLocalDescription() { return Promise.resolve(); }
        close() {}
        set onicecandidate(_) {}
        set ondatachannel(_) {}
    }

    let counter = 0;
    const prevRTC = globalThis.RTCPeerConnection;
    globalThis.RTCPeerConnection = class extends FakeRTCPeerConnection {
        constructor() {
            super();
            this._idx = counter++;
        }
    };

    let gestor = null;
    try {
        const fakeSocket = {
            listeners: {},
            on(ev, fn) { this.listeners[ev] = fn; },
            emit(ev, payload) {
                if (ev === 'p2p:relay') relayEmitidos.push(payload);
            }
        };
        gestor = P2POnline.crearGestorP2P({ socket: fakeSocket });
        gestor.sincronizarSala({
            id: 'SALA1',
            hostId: 'h1',
            jugadores: [
                { id: 'h1' },
                { id: 'p2' },
                { id: 'p3' },
                { id: 'p4' }
            ]
        }, 'h1');

        const origStringify = JSON.stringify;
        let stringifyCalls = 0;
        JSON.stringify = (...args) => {
            stringifyCalls += 1;
            return origStringify(...args);
        };
        try {
            gestor.emitirATodos('game', 'partido:estado', { n: 42, b: [10, 20, 10] });
        } finally {
            JSON.stringify = origStringify;
        }

        assert.equal(stringifyCalls, 1, 'Solo debe serializar JSON una vez aunque haya multiples peers abiertos');
        assert.equal(enviadosDc1.length, 1);
        assert.equal(enviadosDc2.length, 1);
        assert.equal(enviadosDc1[0], enviadosDc2[0]);
        assert.equal(relayEmitidos.length, 1);
        assert.equal(relayEmitidos[0].to, 'p4');
    } finally {
        if (gestor) gestor.limpiarTodo();
        globalThis.RTCPeerConnection = prevRTC;
    }
});

test('estadios-arte cachea espectadores en estadios rectangulares de clubes', () => {
    const rectangulares = ['estadio_mataderos', 'estadio_bernabeu', 'estadio_campnou', 'estadio_oldtrafford', 'estadio_sansiro'];
    for (const id of rectangulares) {
        const base = Clubes.ESTADIOS_CLUBES.find(e => e.id === id);
        assert.ok(base, `Debe existir ${id}`);
        const mapa = FisicaHaxball.normalizarMapa({ ...base, profundidadArco: 46, escala: 1.1 });
        const primera = EstadiosArte.generarEspectadores(mapa);
        const segunda = EstadiosArte.generarEspectadores(mapa);
        assert.equal(primera, segunda, `generarEspectadores(${id}) debe reutilizar la instancia cacheada`);
    }
});
