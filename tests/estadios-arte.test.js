const test = require('node:test');
const assert = require('node:assert/strict');

const Clubes = require('../js/online/clubes.js');
const FisicaHaxball = require('../js/local/fisica-haxball.js');
const EstadiosArte = require('../js/online/estadios-arte.js');

function hexAGb(hex) {
    const limpio = String(hex || '').replace('#', '');
    return {
        r: parseInt(limpio.slice(0, 2), 16),
        g: parseInt(limpio.slice(2, 4), 16),
        b: parseInt(limpio.slice(4, 6), 16)
    };
}

test('todos los estadios de clubes conservan cesped verde clasico, lineas blancas y estilo exterior unico', () => {
    assert.equal(Clubes.ESTADIOS_CLUBES.length, 8);
    const estilos = new Set();

    for (const est of Clubes.ESTADIOS_CLUBES) {
        assert.ok(est.estadioEstilo, `${est.name} debe definir estadioEstilo`);
        assert.ok(!estilos.has(est.estadioEstilo), `Estilo duplicado: ${est.estadioEstilo}`);
        estilos.add(est.estadioEstilo);

        assert.equal(est.lineColor.toLowerCase(), '#ffffff', `${est.name} debe usar lineas blancas clasicas`);
        const { r, g, b } = hexAGb(est.fieldColor);
        assert.ok(g > r && g > b, `${est.name} debe tener cesped verde normal (${est.fieldColor})`);
        assert.ok(est.margenX >= 110 && est.margenY >= 90, `${est.name} debe tener margen exterior para tribunas`);
    }
});

test('cada estadio genera espectadores deterministas en las tribunas sin invadir el cesped ni los arcos', () => {
    for (const est of Clubes.ESTADIOS_CLUBES) {
        const mapa = FisicaHaxball.normalizarMapa({
            ...est,
            profundidadArco: 46,
            escala: 1.25
        });
        assert.equal(EstadiosArte.esEstadioClub(mapa), true);

        const res = EstadiosArte.generarEspectadores(mapa);
        assert.ok(res.espectadores.length >= 140, `${est.name} debe tener >= 140 espectadores (${res.espectadores.length})`);
        assert.ok(res.banderas.length >= 2, `${est.name} debe incluir banderas en tribunas`);

        for (const p of res.espectadores) {
            const enCesped = p.x >= mapa.field.left && p.x <= mapa.field.right
                && p.y >= mapa.field.top && p.y <= mapa.field.bottom;
            assert.equal(enCesped, false, `Espectador en (${p.x},${p.y}) invadio el cesped de ${est.name}`);

            const enArcoIzq = p.x >= mapa.field.left - mapa.profundidadArco && p.x <= mapa.field.left
                && p.y >= mapa.goalTop && p.y <= mapa.goalBottom;
            const enArcoDer = p.x >= mapa.field.right && p.x <= mapa.field.right + mapa.profundidadArco
                && p.y >= mapa.goalTop && p.y <= mapa.goalBottom;
            assert.equal(enArcoIzq || enArcoDer, false, `Espectador invadio un arco de ${est.name}`);
        }
    }
});

test('La Bombonera incluye espectadores en bandejas curvas y en los palcos VIP inferiores', () => {
    const bombonera = Clubes.ESTADIOS_CLUBES.find(e => e.id === 'estadio_bombonera');
    const mapa = FisicaHaxball.normalizarMapa({ ...bombonera, escala: 1.25 });
    const { espectadores } = EstadiosArte.generarEspectadores(mapa);

    const zonas = new Set(espectadores.map(e => e.zona));
    assert.ok(zonas.has('bandeja-norte'), 'Debe poblar la bandeja superior');
    assert.ok(zonas.has('curva'), 'Debe poblar las curvas laterales');
    assert.ok(zonas.has('palco'), 'Debe poblar los palcos VIP inferiores');
});

test('Monumental y Maracana redisenados conservan tribunas envolventes pegadas sin superponer cancha ni arcos', () => {
    const bombonera = Clubes.ESTADIOS_CLUBES.find(e => e.id === 'estadio_bombonera');
    for (const id of ['estadio_monumental', 'estadio_maracana']) {
        const base = Clubes.ESTADIOS_CLUBES.find(e => e.id === id);
        assert.equal(base.width, bombonera.width, `${id} debe compartir ancho base con el resto`);
        assert.equal(base.height, bombonera.height, `${id} debe compartir alto base con el resto`);
        assert.ok(EstadiosArte.obtenerColorExterior(base), `${id} debe exponer color exterior para llenar viewport`);

        for (const tamId of ['1v1', '5v5', '8v8', '11v11']) {
            const tam = Clubes.obtenerTamanoJugadores(tamId);
            const dims = Clubes.calcularDimensionesMapa(base, tam);
            const escala = dims.escala;
            const mapa = FisicaHaxball.normalizarMapa({
                ...base,
                width: dims.width,
                height: dims.height,
                goalHeight: dims.goalHeight,
                margenX: dims.margenX,
                margenY: dims.margenY,
                profundidadArco: Math.round(45 * escala),
                escala
            });

            const { espectadores } = EstadiosArte.generarEspectadores(mapa);
            assert.ok(espectadores.length >= 140, `${id} (${tamId}) debe poblar tribunas (${espectadores.length})`);
            const zonas = new Set(espectadores.map(e => e.zona));
            assert.ok(zonas.has('norte') && zonas.has('sur'), `${id} (${tamId}) debe poblar laterales norte y sur`);
            assert.ok(zonas.has('izq') && zonas.has('der'), `${id} (${tamId}) debe poblar cabeceras izquierda y derecha`);

            for (const p of espectadores) {
                const enCesped = p.x >= mapa.field.left && p.x <= mapa.field.right
                    && p.y >= mapa.field.top && p.y <= mapa.field.bottom;
                assert.equal(enCesped, false, `${id} (${tamId}) espectador invadio el cesped`);
                const enArcoIzq = p.x >= mapa.field.left - mapa.profundidadArco && p.x <= mapa.field.left
                    && p.y >= mapa.goalTop && p.y <= mapa.goalBottom;
                const enArcoDer = p.x >= mapa.field.right && p.x <= mapa.field.right + mapa.profundidadArco
                    && p.y >= mapa.goalTop && p.y <= mapa.goalBottom;
                assert.equal(enArcoIzq || enArcoDer, false, `${id} (${tamId}) espectador invadio un arco`);
            }
        }
    }
});
