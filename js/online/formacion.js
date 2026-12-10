/**
 * formacion.js
 *
 * Lógica pura para la pizarra táctica beta de formación:
 * - Normaliza y acota coordenadas (0..1) dentro de la mitad de cancha de cada equipo.
 * - Asigna posiciones iniciales ordenadas según cantidad/orden de jugadores.
 * - Convierte coordenadas normalizadas a puntos reales del estadio respetando
 *   márgenes y la zona de saque inicial.
 */
(function (global) {
    // Slots futbolísticos relativos dentro de la mitad propia:
    // relX: 0 = propio arco, 1 = mitad de cancha.
    // y: 0.08..0.92 vertical.
    const SLOTS_FORMACION = [
        { relX: 0.80, y: 0.50 }, // 1: delantero / centro
        { relX: 0.42, y: 0.50 }, // 2: pivote / defensor
        { relX: 0.14, y: 0.50 }, // 3: arquero
        { relX: 0.52, y: 0.25 }, // 4: volante arriba
        { relX: 0.52, y: 0.75 }, // 5: volante abajo
        { relX: 0.28, y: 0.28 }, // 6: lateral arriba
        { relX: 0.28, y: 0.72 }, // 7: lateral abajo
        { relX: 0.76, y: 0.26 }, // 8: extremo arriba
        { relX: 0.76, y: 0.74 }, // 9: extremo abajo
        { relX: 0.36, y: 0.14 }, // 10: carrilero arriba
        { relX: 0.36, y: 0.86 }  // 11: carrilero abajo
    ];

    function clamp(val, min, max) {
        return Math.max(min, Math.min(max, val));
    }

    /**
     * Acota una coordenada normalizada (x, y) a la mitad válida del equipo dado.
     */
    function clampFormacionEquipo(punto, equipo) {
        if (!punto || typeof punto !== 'object') return null;
        const rawX = Number(punto.x);
        const rawY = Number(punto.y);
        if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;
        const y = Number(clamp(rawY, 0.08, 0.92).toFixed(4));
        const x = equipo === 'blue'
            ? Number(clamp(rawX, 0.54, 0.96).toFixed(4))
            : Number(clamp(rawX, 0.04, 0.46).toFixed(4));
        return { x, y };
    }

    function posicionFormacionPorDefecto(equipo, orden = 0) {
        const idx = Math.max(0, Math.floor(Number(orden) || 0));
        const slot = SLOTS_FORMACION[idx % SLOTS_FORMACION.length];
        const capa = Math.floor(idx / SLOTS_FORMACION.length);
        const offsetX = capa * 0.04;
        const relX = clamp(slot.relX - offsetX, 0.08, 0.90);
        const rawX = equipo === 'blue' ? (1 - relX * 0.5) : (relX * 0.5);
        return clampFormacionEquipo({ x: rawX, y: slot.y }, equipo);
    }

    /**
     * Convierte una posición normalizada de la pizarra (0..1 x 0..1) a coordenadas
     * reales en el mapa físico, garantizando permanecer en la mitad propia y fuera
     * del círculo central en el saque.
     */
    function resolverSpawnFormacion(mapa, formacion, equipo, esIzquierdo, radio = 15) {
        const clamped = clampFormacionEquipo(formacion, equipo);
        if (!mapa || !clamped) return null;

        const field = mapa.field || {
            left: 0,
            right: mapa.width || 840,
            top: 0,
            bottom: mapa.height || 400
        };
        const width = mapa.width || (field.right - field.left);
        const height = mapa.height || (field.bottom - field.top);
        const centroX = width / 2;
        const centroY = height / 2;
        const margen = Math.max(12, radio + 6);

        // relX: 0 en el fondo propio, 1 en la línea de mitad de cancha
        const relX = equipo === 'blue'
            ? clamp((1 - clamped.x) * 2, 0.06, 0.94)
            : clamp(clamped.x * 2, 0.06, 0.94);

        const mitadAncho = Math.max(margen + 10, (field.right - field.left) / 2);
        const xMin = esIzquierdo ? field.left + margen : centroX + margen;
        const xMax = esIzquierdo ? centroX - margen : field.right - margen;

        let x = esIzquierdo
            ? field.left + relX * (mitadAncho - margen)
            : field.right - relX * (mitadAncho - margen);
        x = clamp(x, Math.min(xMin, xMax), Math.max(xMin, xMax));

        const yMin = field.top + margen;
        const yMax = field.bottom - margen;
        let y = field.top + clamped.y * Math.max(1, field.bottom - field.top);
        y = clamp(y, Math.min(yMin, yMax), Math.max(yMin, yMax));

        // Evitar invadir el círculo central de saque
        const kickRadius = Number.isFinite(mapa.radioSaque)
            ? mapa.radioSaque
            : (Number.isFinite(mapa.kickOffRadius)
                ? mapa.kickOffRadius
                : (mapa.bg && Number.isFinite(mapa.bg.kickOffRadius) ? mapa.bg.kickOffRadius : 75));
        const radioSaque = (kickRadius + radio + 6);
        const dx = x - centroX;
        const dy = y - centroY;
        const d2 = dx * dx + dy * dy;
        if (d2 < radioSaque * radioSaque) {
            const dyClamped = Math.min(radioSaque - 1, Math.abs(dy));
            const empujar = Math.sqrt(Math.max(0, radioSaque * radioSaque - dyClamped * dyClamped));
            x = esIzquierdo
                ? Math.max(xMin, centroX - empujar)
                : Math.min(xMax, centroX + empujar);
        }

        return { x, y };
    }

    const FORMACIONES_POR_CANTIDAD = {
        1: [
            { id: 'eq', etiqueta: 'Equilibrada', nombre: 'Centro', lineas: [1], relX: [0.62] },
            { id: 'arq', etiqueta: 'Arquero', nombre: 'Bajo los palos', lineas: [1], relX: [0.16] },
            { id: 'ata', etiqueta: 'Atacante', nombre: 'Al saque', lineas: [1], relX: [0.84] }
        ],
        2: [
            { id: '1-1', etiqueta: '1-1', nombre: 'Clásica', lineas: [1, 1] },
            { id: '0-2', etiqueta: '0-2', nombre: 'Ofensiva', lineas: [2], relX: [0.76] },
            { id: '2-0', etiqueta: '2-0', nombre: 'Defensiva', lineas: [2], relX: [0.28] }
        ],
        3: [
            { id: '1-1-1', etiqueta: '1-1-1', nombre: 'Equilibrada', lineas: [1, 1, 1] },
            { id: '1-2', etiqueta: '1-2', nombre: 'Ofensiva', lineas: [1, 2] },
            { id: '2-1', etiqueta: '2-1', nombre: 'Defensiva', lineas: [2, 1] }
        ],
        4: [
            { id: '1-2-1', etiqueta: '1-2-1', nombre: 'Rombo', lineas: [1, 2, 1] },
            { id: '2-2', etiqueta: '2-2', nombre: 'Cuadrado', lineas: [2, 2] },
            { id: '1-1-2', etiqueta: '1-1-2', nombre: 'Ataque', lineas: [1, 1, 2] },
            { id: '1-3', etiqueta: '1-3', nombre: 'Presión alta', lineas: [1, 3] }
        ],
        5: [
            { id: '1-2-1-1', etiqueta: '1-2-1-1', nombre: 'Equilibrada', lineas: [1, 2, 1, 1] },
            { id: '1-2-2', etiqueta: '1-2-2', nombre: 'Doble punta', lineas: [1, 2, 2] },
            { id: '1-3-1', etiqueta: '1-3-1', nombre: 'Control medio', lineas: [1, 3, 1] },
            { id: '1-1-2-1', etiqueta: '1-1-2-1', nombre: 'Ofensiva', lineas: [1, 1, 2, 1] }
        ],
        6: [
            { id: '1-2-2-1', etiqueta: '1-2-2-1', nombre: 'Equilibrada', lineas: [1, 2, 2, 1] },
            { id: '1-3-2', etiqueta: '1-3-2', nombre: 'Sólida', lineas: [1, 3, 2] },
            { id: '1-2-3', etiqueta: '1-2-3', nombre: 'Ofensiva', lineas: [1, 2, 3] }
        ],
        7: [
            { id: '1-2-3-1', etiqueta: '1-2-3-1', nombre: 'Clásica F7', lineas: [1, 2, 3, 1] },
            { id: '1-3-2-1', etiqueta: '1-3-2-1', nombre: 'Defensiva', lineas: [1, 3, 2, 1] },
            { id: '1-2-2-2', etiqueta: '1-2-2-2', nombre: 'Doble 9', lineas: [1, 2, 2, 2] }
        ],
        8: [
            { id: '1-3-3-1', etiqueta: '1-3-3-1', nombre: 'Equilibrada', lineas: [1, 3, 3, 1] },
            { id: '1-3-2-2', etiqueta: '1-3-2-2', nombre: 'Doble punta', lineas: [1, 3, 2, 2] },
            { id: '1-4-2-1', etiqueta: '1-4-2-1', nombre: 'Defensiva', lineas: [1, 4, 2, 1] }
        ],
        9: [
            { id: '1-3-3-2', etiqueta: '1-3-3-2', nombre: 'Equilibrada', lineas: [1, 3, 3, 2] },
            { id: '1-4-3-1', etiqueta: '1-4-3-1', nombre: 'Sólida', lineas: [1, 4, 3, 1] },
            { id: '1-3-4-1', etiqueta: '1-3-4-1', nombre: 'Control medio', lineas: [1, 3, 4, 1] }
        ],
        10: [
            { id: '1-4-3-2', etiqueta: '1-4-3-2', nombre: 'Equilibrada', lineas: [1, 4, 3, 2] },
            { id: '1-3-4-2', etiqueta: '1-3-4-2', nombre: 'Ofensiva', lineas: [1, 3, 4, 2] },
            { id: '1-4-4-1', etiqueta: '1-4-4-1', nombre: 'Defensiva', lineas: [1, 4, 4, 1] }
        ],
        11: [
            { id: '1-4-3-3', etiqueta: '4-3-3', nombre: 'Clásica', lineas: [1, 4, 3, 3] },
            { id: '1-4-4-2', etiqueta: '4-4-2', nombre: 'Equilibrada', lineas: [1, 4, 4, 2] },
            { id: '1-3-5-2', etiqueta: '3-5-2', nombre: 'Carrileros', lineas: [1, 3, 5, 2] },
            { id: '1-4-2-3-1', etiqueta: '4-2-3-1', nombre: 'Enganche', lineas: [1, 4, 2, 3, 1] }
        ]
    };

    function obtenerFormacionesParaCantidad(cantidad) {
        const n = Math.floor(Number(cantidad) || 0);
        if (n <= 0) return [];
        const clave = Math.min(11, n);
        return (FORMACIONES_POR_CANTIDAD[clave] || FORMACIONES_POR_CANTIDAD[1]).map(f => ({
            id: f.id,
            etiqueta: f.etiqueta,
            nombre: f.nombre,
            lineas: f.lineas.slice(),
            relX: f.relX ? f.relX.slice() : null
        }));
    }

    function obtenerYsLinea(cantidadEnLinea) {
        if (cantidadEnLinea <= 1) return [0.50];
        if (cantidadEnLinea === 2) return [0.29, 0.71];
        if (cantidadEnLinea === 3) return [0.20, 0.50, 0.80];
        if (cantidadEnLinea === 4) return [0.15, 0.38, 0.62, 0.85];
        const ys = [];
        for (let i = 0; i < cantidadEnLinea; i += 1) {
            ys.push(0.12 + i * (0.76 / (cantidadEnLinea - 1)));
        }
        return ys;
    }

    function obtenerRelXsPorLineas(totalLineas, customRelX = null) {
        if (Array.isArray(customRelX) && customRelX.length === totalLineas) return customRelX;
        if (totalLineas <= 1) return [0.58];
        if (totalLineas === 2) return [0.22, 0.74];
        if (totalLineas === 3) return [0.14, 0.48, 0.80];
        if (totalLineas === 4) return [0.12, 0.34, 0.58, 0.82];
        const xs = [];
        for (let i = 0; i < totalLineas; i += 1) {
            xs.push(0.12 + i * (0.70 / (totalLineas - 1)));
        }
        return xs;
    }

    function aplicarFormacionEquipo(equipo, formacionId, cantidad) {
        const n = Math.max(0, Math.floor(Number(cantidad) || 0));
        if (!n) return [];
        const opciones = obtenerFormacionesParaCantidad(n);
        const preset = opciones.find(o => o.id === formacionId) || opciones[0];
        const relXs = obtenerRelXsPorLineas(preset.lineas.length, preset.relX);
        const posiciones = [];

        preset.lineas.forEach((cantEnLinea, idxLinea) => {
            const relX = clamp(relXs[idxLinea], 0.08, 0.90);
            const rawX = equipo === 'blue' ? (1 - relX * 0.5) : (relX * 0.5);
            const ys = obtenerYsLinea(cantEnLinea);
            ys.forEach(y => {
                posiciones.push(clampFormacionEquipo({ x: rawX, y }, equipo));
            });
        });

        while (posiciones.length < n) {
            posiciones.push(posicionFormacionPorDefecto(equipo, posiciones.length));
        }
        return posiciones.slice(0, n);
    }

    /**
     * Intercambia equipo y posición táctica entre dos jugadores (cancha<->cancha o cancha<->banco).
     */
    function intercambiarJugadoresTactica(jugadorA, jugadorB, { posFallbackA = null, posFallbackB = null } = {}) {
        if (!jugadorA || !jugadorB || jugadorA === jugadorB) return false;
        const eqA = jugadorA.equipo === 'red' || jugadorA.equipo === 'blue' ? jugadorA.equipo : null;
        const eqB = jugadorB.equipo === 'red' || jugadorB.equipo === 'blue' ? jugadorB.equipo : null;

        const posA = eqA
            ? (clampFormacionEquipo(jugadorA.formacion || posFallbackA, eqA) || posicionFormacionPorDefecto(eqA, 0))
            : null;
        const posB = eqB
            ? (clampFormacionEquipo(jugadorB.formacion || posFallbackB, eqB) || posicionFormacionPorDefecto(eqB, 0))
            : null;

        jugadorA.equipo = eqB;
        jugadorA.formacion = eqB ? posB : null;
        jugadorB.equipo = eqA;
        jugadorB.formacion = eqA ? posA : null;
        return true;
    }

    /**
     * Construye métricas normalizadas para gráficos y barras de estadísticas de un jugador.
     */
    function construirResumenStatsJugador(jugadorId, nombre, equipo, puntuacion) {
        const jugadores = (puntuacion && Array.isArray(puntuacion.jugadores)) ? puntuacion.jugadores : [];
        const registro = jugadores.find(j => j && j.id === jugadorId)
            || (nombre ? jugadores.find(j => j && j.nombre === nombre && (!equipo || j.equipo === equipo)) : null)
            || null;

        const stats = {
            puntos: Number(registro && registro.puntos) || 0,
            goles: Number(registro && registro.goles) || 0,
            golazos: Number(registro && registro.golazos) || 0,
            asistencias: Number(registro && registro.asistencias) || 0,
            atajadas: Number(registro && registro.atajadas) || 0,
            despejes: Number(registro && registro.despejes) || 0,
            tiros: Number(registro && registro.tiros) || 0,
            toques: Number(registro && registro.toques) || 0
        };

        const esMvp = !!(
            puntuacion &&
            puntuacion.mvpId &&
            (puntuacion.mvpId === jugadorId || (registro && puntuacion.mvpId === registro.id)) &&
            stats.puntos > 0
        );

        const maxEquipoField = (campo, minFloor = 1) => jugadores.reduce((acc, r) => Math.max(acc, Number(r && r[campo]) || 0), minFloor);
        const maxPuntos = maxEquipoField('puntos', 20);
        const maxOfensiva = jugadores.reduce((acc, r) => Math.max(acc, (Number(r && r.goles) || 0) * 3 + (Number(r && r.tiros) || 0)), 3);
        const maxCreacion = jugadores.reduce((acc, r) => Math.max(acc, (Number(r && r.asistencias) || 0) * 4 + (Number(r && r.toques) || 0) * 0.25), 4);
        const maxArco = maxEquipoField('atajadas', 1);
        const maxDefensa = jugadores.reduce((acc, r) => Math.max(acc, (Number(r && r.despejes) || 0) + (Number(r && r.atajadas) || 0) * 0.5), 2);

        const ofensivaRaw = stats.goles * 3 + stats.tiros;
        const creacionRaw = stats.asistencias * 4 + stats.toques * 0.25;
        const defensaRaw = stats.despejes + stats.atajadas * 0.5;

        const ratio = (val, max) => (val <= 0 ? 0 : clamp(val / Math.max(1, max), 0.12, 1));

        return {
            tieneDatos: !!registro,
            esMvp,
            stats,
            maxPuntos,
            progresoPuntos: clamp(stats.puntos / maxPuntos, 0, 1),
            radar: [
                { eje: 'Ofensiva', valor: ratio(ofensivaRaw, maxOfensiva) },
                { eje: 'Creación', valor: ratio(creacionRaw, maxCreacion) },
                { eje: 'Arco', valor: ratio(stats.atajadas, maxArco) },
                { eje: 'Defensa', valor: ratio(defensaRaw, maxDefensa) },
                { eje: 'Impacto', valor: ratio(stats.puntos, maxPuntos) }
            ],
            barras: [
                { id: 'goles', etiqueta: 'Goles', valor: stats.goles, ratio: ratio(stats.goles, maxEquipoField('goles', 2)) },
                { id: 'asistencias', etiqueta: 'Asist.', valor: stats.asistencias, ratio: ratio(stats.asistencias, maxEquipoField('asistencias', 2)) },
                { id: 'atajadas', etiqueta: 'Atajadas', valor: stats.atajadas, ratio: ratio(stats.atajadas, maxArco) },
                { id: 'despejes', etiqueta: 'Despejes', valor: stats.despejes, ratio: ratio(stats.despejes, maxEquipoField('despejes', 3)) },
                { id: 'tiros', etiqueta: 'Tiros', valor: stats.tiros, ratio: ratio(stats.tiros, maxEquipoField('tiros', 3)) },
                { id: 'toques', etiqueta: 'Toques', valor: stats.toques, ratio: ratio(stats.toques, maxEquipoField('toques', 10)) }
            ]
        };
    }

    const FormacionOnline = {
        SLOTS_FORMACION,
        clampFormacionEquipo,
        posicionFormacionPorDefecto,
        resolverSpawnFormacion,
        obtenerFormacionesParaCantidad,
        aplicarFormacionEquipo,
        intercambiarJugadoresTactica,
        construirResumenStatsJugador
    };

    global.FormacionOnline = FormacionOnline;
    if (typeof module !== 'undefined' && module.exports) module.exports = FormacionOnline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
