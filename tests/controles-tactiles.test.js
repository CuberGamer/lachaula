const test = require('node:test');
const assert = require('node:assert/strict');
const Controles = require('../js/online/controles-tactiles');

test('normalizarConfigTactil aplica valores por defecto y acota rangos seguros', () => {
    const def = Controles.normalizarConfigTactil(null);
    assert.equal(def.activo, true);
    assert.equal(def.modo, 'joystick');
    assert.equal(def.escala, 1);
    assert.equal(def.opacidad, 0.72);
    assert.equal(def.zurdo, false);

    const extremo = Controles.normalizarConfigTactil({
        activo: false,
        modo: 'dpad',
        escala: 5,
        opacidad: 0.01,
        posMov: { x: -20, y: 120 },
        posKick: { x: 150, y: 2 }
    });
    assert.equal(extremo.activo, false);
    assert.equal(extremo.modo, 'dpad');
    assert.equal(extremo.escala, 1.4);
    assert.equal(extremo.opacidad, 0.3);
    assert.equal(extremo.posMov.x, 6);
    assert.equal(extremo.posMov.y, 90);
    assert.equal(extremo.posKick.x, 94);
    assert.equal(extremo.posKick.y, 18);
});

test('invertirLadosConfig espeja horizontalmente movimiento y patada', () => {
    const base = Controles.normalizarConfigTactil({ posMov: { x: 14, y: 76 }, posKick: { x: 86, y: 76 } });
    const zurdo = Controles.invertirLadosConfig(base);
    assert.equal(zurdo.zurdo, true);
    assert.equal(zurdo.posMov.x, 86);
    assert.equal(zurdo.posKick.x, 14);
    assert.equal(zurdo.posMov.y, 76);
});

test('vectorJoystickABits respeta zona muerta y detecta 8 direcciones (cardinales y diagonales)', () => {
    // Dentro de zona muerta
    assert.equal(Controles.vectorJoystickABits(5, 5, 54, 0.22).bits, 0);
    // Cardinales: Arriba=1, Abajo=2, Izquierda=4, Derecha=8
    assert.equal(Controles.vectorJoystickABits(0, -40, 54).bits, 1);
    assert.equal(Controles.vectorJoystickABits(0, 40, 54).bits, 2);
    assert.equal(Controles.vectorJoystickABits(-40, 0, 54).bits, 4);
    assert.equal(Controles.vectorJoystickABits(40, 0, 54).bits, 8);
    // Diagonales
    assert.equal(Controles.vectorJoystickABits(35, -35, 54).bits, 1 | 8);
    assert.equal(Controles.vectorJoystickABits(-35, 35, 54).bits, 2 | 4);
    // Clamp de stick al radio máximo
    const clamped = Controles.vectorJoystickABits(200, 0, 50);
    assert.equal(Math.round(clamped.stickX), 50);
    assert.equal(Math.round(clamped.stickY), 0);
});

test('guardarConfigTactil y cargarConfigTactil persisten en storage simulado', () => {
    const mem = new Map();
    const fakeStorage = {
        getItem: k => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, String(v))
    };
    Controles.guardarConfigTactil({ modo: 'dpad', escala: 1.25, opacidad: 0.9 }, fakeStorage);
    const loaded = Controles.cargarConfigTactil(fakeStorage);
    assert.equal(loaded.modo, 'dpad');
    assert.equal(loaded.escala, 1.25);
    assert.equal(loaded.opacidad, 0.9);
});
