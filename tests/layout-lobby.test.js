const test = require('node:test');
const assert = require('node:assert/strict');
const LayoutLobby = require('../js/online/layout-lobby.js');

test('esModoMovilLobby distingue escritorio (normal o con zoom) de móvil horizontal y vertical', () => {
    assert.equal(LayoutLobby.esModoMovilLobby({ viewportWidth: 1440, viewportHeight: 900 }), false);
    assert.equal(LayoutLobby.esModoMovilLobby({ viewportWidth: 1280, viewportHeight: 560 }), false);
    assert.equal(LayoutLobby.esModoMovilLobby({ viewportWidth: 960, viewportHeight: 600 }), false);

    // Móvil horizontal (referencia del usuario) y móvil vertical
    assert.equal(LayoutLobby.esModoMovilLobby({ viewportWidth: 844, viewportHeight: 390 }), true);
    assert.equal(LayoutLobby.esModoMovilLobby({ viewportWidth: 915, viewportHeight: 412 }), true);
    assert.equal(LayoutLobby.esModoMovilLobby({ viewportWidth: 390, viewportHeight: 844 }), true);
});

test('debeCompactarConfigLobby mantiene expandido si entra todo y compacta cuando falta espacio o se recorta', () => {
    assert.equal(LayoutLobby.debeCompactarConfigLobby({
        alturaDisponible: 820,
        alturaOtros: 410,
        alturaConfig: 184,
        configRecortada: false,
        yaCompacto: false
    }), false);

    assert.equal(LayoutLobby.debeCompactarConfigLobby({
        alturaDisponible: 540,
        alturaOtros: 410,
        alturaConfig: 184,
        configRecortada: false,
        yaCompacto: false
    }), true);

    assert.equal(LayoutLobby.debeCompactarConfigLobby({
        alturaDisponible: 700,
        alturaOtros: 410,
        alturaConfig: 184,
        configRecortada: true,
        yaCompacto: false
    }), true);
});

test('calcularCompactacionSidebarLobby compacta progresivamente Config -> Estadio -> Dorsal según altura y con histéresis', () => {
    const base = {
        alturaFijos: 220,
        alturaConfig: 184,
        alturaEstadio: 132,
        alturaDorsal: 68,
        alturaBtnCompacto: 42
    };

    // Todo entra: 220 + 184 + 132 + 68 = 604 <= 780
    assert.deepEqual(
        LayoutLobby.calcularCompactacionSidebarLobby({ ...base, alturaDisponible: 780 }),
        { config: false, estadio: false, dorsal: false }
    );

    // Solo falta lugar para Config (220 + 42 + 132 + 68 = 462 <= 540)
    assert.deepEqual(
        LayoutLobby.calcularCompactacionSidebarLobby({ ...base, alturaDisponible: 540 }),
        { config: true, estadio: false, dorsal: false }
    );

    // Más zoom: tampoco entra Estadio (220 + 42 + 42 + 68 = 372 <= 430)
    assert.deepEqual(
        LayoutLobby.calcularCompactacionSidebarLobby({ ...base, alturaDisponible: 430 }),
        { config: true, estadio: true, dorsal: false }
    );

    // Zoom extremo: se compactan los 3 (Config, Estadio y Dorsal)
    assert.deepEqual(
        LayoutLobby.calcularCompactacionSidebarLobby({ ...base, alturaDisponible: 355 }),
        { config: true, estadio: true, dorsal: true }
    );

    // Histéresis: si los 3 estaban compactos y apenas sobran 10px sobre 372, Dorsal sigue compacto
    assert.deepEqual(
        LayoutLobby.calcularCompactacionSidebarLobby({
            ...base,
            alturaDisponible: 382,
            estadoActual: { config: true, estadio: true, dorsal: true },
            margenHisteresis: 18
        }),
        { config: true, estadio: true, dorsal: true }
    );
});

test('calcularPosicionPopoverConfig abre a la izquierda del panel derecho y nunca sale de pantalla', () => {
    const pos = LayoutLobby.calcularPosicionPopoverConfig({
        btnRect: { left: 1080, right: 1396, top: 260, bottom: 300 },
        panelRect: { left: 1080, right: 1396, top: 20, bottom: 620 },
        popoverWidth: 316,
        popoverHeight: 240,
        viewportWidth: 1440,
        viewportHeight: 620,
        margen: 12
    });
    assert.equal(pos.width, 316);
    assert.equal(pos.left, 1080 - 316 - 12);
    assert.ok(pos.top >= 12 && pos.top + 240 <= 620 - 12);

    const posNarrow = LayoutLobby.calcularPosicionPopoverConfig({
        btnRect: { left: 16, right: 480, top: 220, bottom: 260 },
        panelRect: { left: 16, right: 480, top: 16, bottom: 520 },
        popoverWidth: 316,
        popoverHeight: 240,
        viewportWidth: 500,
        viewportHeight: 520,
        margen: 12
    });
    assert.ok(posNarrow.left >= 12 && posNarrow.left + posNarrow.width <= 500 - 12);
    assert.ok(posNarrow.top >= 12 && posNarrow.top + posNarrow.width >= 12);
    assert.ok(posNarrow.top >= 12 && posNarrow.top + 240 <= 520 - 12);
});

test('calcularBotonesPlayMovil resuelve correctamente admin, no admin, práctica activa y partido en curso', () => {
    // Admin en lobby: PLAY arriba, PRÁCTICA abajo
    const adm = LayoutLobby.calcularBotonesPlayMovil({ admin: true });
    assert.equal(adm.modo, 'lobby-admin');
    assert.equal(adm.playVisible, true);
    assert.equal(adm.playTexto, 'PLAY');
    assert.equal(adm.practicaVisible, true);
    assert.equal(adm.practicaTexto, 'PRÁCTICA');
    assert.equal(adm.jugarVisible, false);

    // No admin en lobby: PRÁCTICA ocupa todo el bloque (sin PLAY)
    const jug = LayoutLobby.calcularBotonesPlayMovil({ admin: false });
    assert.equal(jug.modo, 'lobby-jugador');
    assert.equal(jug.playVisible, false);
    assert.equal(jug.practicaVisible, true);
    assert.equal(jug.practicaTexto, 'PRÁCTICA');

    // No admin en media práctica: PRÁCTICA arriba (volver) y SALIR DE PRÁCTICA abajo
    const jugPrac = LayoutLobby.calcularBotonesPlayMovil({ admin: false, enPractica: true, enMiPractica: true });
    assert.equal(jugPrac.modo, 'en-practica-jugador');
    assert.equal(jugPrac.jugarVisible, true);
    assert.equal(jugPrac.jugarTexto, 'PRÁCTICA');
    assert.equal(jugPrac.playVisible, false);
    assert.equal(jugPrac.practicaVisible, true);
    assert.equal(jugPrac.practicaTexto, 'SALIR DE PRÁCTICA');

    // Admin en media práctica: mantiene PLAY + PRÁCTICA arriba y SALIR DE PRÁCTICA abajo
    const admPrac = LayoutLobby.calcularBotonesPlayMovil({ admin: true, enPractica: true, enMiPractica: true });
    assert.equal(admPrac.modo, 'en-practica-admin');
    assert.equal(admPrac.jugarVisible, true);
    assert.equal(admPrac.jugarTexto, 'PRÁCTICA');
    assert.equal(admPrac.playVisible, true);
    assert.equal(admPrac.practicaVisible, true);
    assert.equal(admPrac.practicaTexto, 'SALIR DE PRÁCTICA');

    // Partido real (admin pausado)
    const partAdm = LayoutLobby.calcularBotonesPlayMovil({ admin: true, enPartidoReal: true, pausado: true });
    assert.equal(partAdm.modo, 'partido-admin');
    assert.equal(partAdm.jugarTexto, 'JUGAR');
    assert.equal(partAdm.playTexto, 'REANUDAR');
    assert.equal(partAdm.practicaTexto, 'DETENER');
});
