const test = require('node:test');
const assert = require('node:assert/strict');

const Camara = require('../js/online/camara.js');
const Clubes = require('../js/online/clubes.js');
const FisicaHaxball = require('../js/local/fisica-haxball.js');

function mapaClubEscalado(base, tamanoId) {
    const tam = Clubes.obtenerTamanoJugadores(tamanoId);
    const dims = Clubes.calcularDimensionesMapa(base, tam);
    return FisicaHaxball.normalizarMapa({
        ...base,
        width: dims.width,
        height: dims.height,
        goalHeight: dims.goalHeight,
        margenX: dims.margenX,
        margenY: dims.margenY,
        escala: dims.escala
    });
}

test('tamanos de cancha cubren 1v1 a 11v11 sin xl/xxl con proporciones rectangulares en 5, 8 y 11', () => {
    const factors = Clubes.TAMANOS_JUGADORES.map(t => t.factor);
    assert.equal(Clubes.TAMANOS_JUGADORES.length, 11, 'Debe ofrecer exactamente 11 medidas (1v1 a 11v11)');
    assert.equal(Clubes.TAMANOS_JUGADORES.some(t => t.id === 'xl' || t.id === 'xxl'), false);
    for (let i = 1; i < factors.length; i += 1) {
        assert.ok(factors[i] > factors[i - 1], `Factor ${i} debe ser mayor al anterior`);
    }
    assert.ok(factors[0] <= 0.75);
    assert.ok(factors[factors.length - 1] >= 3.8);

    const bombonera = Clubes.ESTADIOS_CLUBES.find(e => e.id === 'estadio_bombonera');
    const monumental = Clubes.ESTADIOS_CLUBES.find(e => e.id === 'estadio_monumental');
    const ref5 = mapaClubEscalado(bombonera, '5v5');
    for (const est of Clubes.ESTADIOS_CLUBES) {
        assert.equal(est.width, bombonera.width, `${est.id} debe tener el mismo ancho base`);
        assert.equal(est.height, bombonera.height, `${est.id} debe tener el mismo alto base`);
        assert.equal(est.margenX, bombonera.margenX, `${est.id} debe tener el mismo margenX base`);
        assert.equal(est.margenY, bombonera.margenY, `${est.id} debe tener el mismo margenY base`);
        assert.equal(est.goalHeight, bombonera.goalHeight, `${est.id} debe tener el mismo goalHeight base`);
        assert.equal(est.escala, bombonera.escala, `${est.id} debe tener la misma escala base`);

        const m5Est = mapaClubEscalado(est, '5v5');
        assert.equal(m5Est.width, ref5.width, `${est.id} debe tener el mismo width total en 5v5`);
        assert.equal(m5Est.height, ref5.height, `${est.id} debe tener el mismo height total en 5v5`);
        assert.equal(m5Est.field.right - m5Est.field.left, ref5.field.right - ref5.field.left, `${est.id} debe tener el mismo ancho de cancha en 5v5`);
        assert.equal(m5Est.field.bottom - m5Est.field.top, ref5.field.bottom - ref5.field.top, `${est.id} debe tener el mismo alto de cancha en 5v5`);
        assert.equal(m5Est.escala, ref5.escala, `${est.id} debe mantener la misma escala jugador/cancha en 5v5`);
        for (const zoomNivel of [0, 1, 2, 4, 6]) {
            assert.equal(Camara.zoomDe(m5Est, zoomNivel), Camara.zoomDe(ref5, zoomNivel), `${est.id} debe tener el mismo zoom (${zoomNivel})`);
        }
    }
    for (const tam of Clubes.TAMANOS_JUGADORES) {
        const mBom = mapaClubEscalado(bombonera, tam.id);
        const mMon = mapaClubEscalado(monumental, tam.id);
        const fBom = (mBom.field.right - mBom.field.left) / (mBom.field.bottom - mBom.field.top);
        const fMon = (mMon.field.right - mMon.field.left) / (mMon.field.bottom - mMon.field.top);
        assert.ok(fBom >= 1.88, `${tam.id} Bombonera no debe quedar cuadrada (${fBom.toFixed(2)})`);
        assert.ok(fMon >= 1.88, `${tam.id} Monumental no debe quedar cuadrada (${fMon.toFixed(2)})`);
        assert.equal(mMon.width, mBom.width, `${tam.id} Monumental debe igualar ancho de Bombonera`);
        assert.equal(mMon.height, mBom.height, `${tam.id} Monumental debe igualar alto de Bombonera`);
        assert.equal(Camara.zoomDe(mMon, 0), Camara.zoomDe(mBom, 0), `${tam.id} Monumental y Bombonera deben compartir zoom`);
    }

    assert.ok(Clubes.CAMISETA_PRACTICA);
    assert.equal(Clubes.CAMISETA_PRACTICA.id, 'practica');
    assert.equal(Clubes.CAMISETA_PRACTICA.primario, '#ffffff');
    assert.notEqual(Clubes.CAMISETA_PRACTICA.primario, Clubes.obtenerClub('boca').primario);
});

test('camara muestra cancha entera en 1v1..3v3 y hace zoom + minimapa en 5v5..11v11', () => {
    const bombonera = Clubes.ESTADIOS_CLUBES.find(e => e.id === 'estadio_bombonera');

    const m1 = mapaClubEscalado(bombonera, '1v1');
    const m3 = mapaClubEscalado(bombonera, '3v3');
    const m5 = mapaClubEscalado(bombonera, '5v5');
    const m11 = mapaClubEscalado(bombonera, '11v11');

    assert.ok(m11.width >= m3.width * 3.0, '11v11 debe escalar a medidas reales de 105m respecto a 3v3');

    const z1 = Camara.zoomDe(m1, 0);
    const z3 = Camara.zoomDe(m3, 0);
    const z5 = Camara.zoomDe(m5, 0);
    const z11 = Camara.zoomDe(m11, 0);

    assert.equal(z1, 1);
    assert.equal(z3, 1);
    assert.ok(z5 > 1.05, `5v5 debe activar zoom (${z5})`);
    assert.ok(z11 > 1.8, `11v11 debe activar zoom fuerte (${z11})`);

    const cam3 = Camara.actualizarCamara(null, m3, { x: 100, y: 100 }, 0, 16);
    assert.equal(Camara.debeMostrarMinimapa(cam3), false);

    const cam11 = Camara.actualizarCamara(null, m11, { x: 20, y: 20 }, 0, 16);
    assert.equal(Camara.debeMostrarMinimapa(cam11), true);

    const rect = Camara.viewportMinimapa(m11, cam11);
    assert.ok(rect);
    assert.ok(rect.x >= 0 && rect.y >= 0);
    assert.ok(rect.w < m11.width && rect.h < m11.height);
    assert.ok(rect.x + rect.w <= m11.width + 0.01);
    assert.ok(rect.y + rect.h <= m11.height + 0.01);
});

test('actualizarCamaraReplay muestra estadio completo (zoom 1) en cualquier mapa/zoom, acerca en camara lenta y vuelve a 1', () => {
    const bombonera = Clubes.ESTADIOS_CLUBES.find(e => e.id === 'estadio_bombonera');
    const m1 = mapaClubEscalado(bombonera, '1v1');
    const m5 = mapaClubEscalado(bombonera, '5v5');
    const m11 = mapaClubEscalado(bombonera, '11v11');
    const foco = { x: m1.width * 0.85, y: m1.height * 0.5 };

    let cam = Camara.actualizarCamaraReplay(null, m1, foco, 0, false, 16.67);
    assert.equal(cam.zoom, 1);

    const cam5 = Camara.actualizarCamaraReplay(null, m5, { x: m5.width * 0.5, y: m5.height * 0.5 }, 5, false, 16.67);
    const cam11 = Camara.actualizarCamaraReplay(null, m11, { x: m11.width * 0.5, y: m11.height * 0.5 }, 6, false, 16.67);
    assert.equal(cam5.zoom, 1, 'Replay en 5v5 debe abrir con estadio completo (zoom 1)');
    assert.equal(cam11.zoom, 1, 'Replay en 11v11 debe abrir con estadio completo (zoom 1)');

    for (let i = 0; i < 30; i += 1) {
        cam = Camara.actualizarCamaraReplay(cam, m1, foco, 0, true, 16.67);
    }
    assert.ok(cam.zoom >= 1.5, `Camara lenta debe acercar el zoom (>= 1.5), obtenido ${cam.zoom}`);

    for (let i = 0; i < 40; i += 1) {
        cam = Camara.actualizarCamaraReplay(cam, m1, foco, 0, false, 16.67);
    }
    assert.ok(cam.zoom < 1.1, `Al salir de camara lenta debe volver cerca de zoom base (1), obtenido ${cam.zoom}`);
});

test('resolverColoresEquipos asigna claro y oscuro si dos clubes tienen el mismo color', () => {
    const iguales = Clubes.resolverColoresEquipos('independiente', 'bayern');
    assert.equal(iguales.mismoColor, true);
    assert.notEqual(iguales.red, iguales.blue);
    assert.ok(
        Clubes.luminanciaRelativa(iguales.red) > Clubes.luminanciaRelativa(iguales.blue),
        'Un equipo debe quedar mas claro y el otro mas oscuro'
    );

    const blancos = Clubes.resolverColoresEquipos('river', 'realmadrid');
    assert.equal(blancos.mismoColor, true);
    assert.ok(Clubes.luminanciaRelativa(blancos.red) > Clubes.luminanciaRelativa(blancos.blue));

    const distintos = Clubes.resolverColoresEquipos('boca', 'river');
    assert.equal(distintos.mismoColor, false);
    assert.equal(distintos.red, Clubes.obtenerClub('boca').primario);
    assert.equal(distintos.blue, Clubes.obtenerClub('river').primario);
});

test('colorTituloClub usa el color del club con contraste legible sobre fondo oscuro', () => {
    const rojoBoca = Clubes.colorTituloClub(Clubes.obtenerClub('boca').primario);
    const claroRiver = Clubes.colorTituloClub(Clubes.obtenerClub('river').primario);
    const amarilloPsg = Clubes.colorTituloClub('#facc15');
    assert.ok(Clubes.luminanciaRelativa(rojoBoca) >= 0.25, 'Color oscuro de club debe aclararse manteniendo su tono');
    assert.notEqual(rojoBoca, '#fda4af');
    assert.notEqual(rojoBoca, '#7dd3fc');
    assert.equal(claroRiver, Clubes.obtenerClub('river').primario);
    assert.equal(amarilloPsg, '#facc15');
});

