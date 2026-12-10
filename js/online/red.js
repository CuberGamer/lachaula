/**
 * red.js (online)
 *
 * Lo que hace que el online se sienta como el arcade aunque haya red de por medio:
 *
 * 1. Predicción de toda la cancha (ver crearPrediccion). El navegador mueve a TU jugador al instante,
 *    con la misma física de develop (fisica-haxball.js), sin esperar al servidor.
 *    Cada foto del servidor trae, para cada jugador, qué tecla suya ya aplicó y
 *    hace cuántos ticks; con eso el navegador parte de la posición real del
 *    servidor, vuelve a aplicar las teclas que todavía no llegaron y corrige la
 *    diferencia de a poco (sin saltos). Sin esto el jugador responde tarde y
 *    "resbala". La física va en ticks fijos de 1/60 s, pero se dibuja entre el
 *    tick anterior y el actual según cuánto pasó: así se ve fluido a cualquier
 *    tasa de refresco (60, 75, 144 Hz...) y no da saltitos.
 *
 * 2. Reloj de ticks: las fotos se dibujan según su número de tick del servidor
 *    (no según cuándo llegaron). El reloj sigue a las fotos que llegan más rápido
 *    y el margen (cuánto atrás se dibuja) sale del peor atraso de los últimos 2
 *    segundos; cambia de a poco para que no se note. Si igual falta la foto que
 *    toca, jugadores y pelota siguen un par de ticks con su velocidad en vez de
 *    congelarse y pegar un salto.
 */
(function (global) {
    const MS_TICK = 1000 / 60;
    // Margen en ticks: 2 (33 ms) con red estable, hasta 8 si llega a los saltos.
    const MARGEN_MIN = 2;
    const MARGEN_MAX = 8;
    const VENTANA_ATRASOS_MS = 2000;
    // Si no llegó la foto que toca se sigue con la velocidad hasta 2 ticks (33 ms).
    const MAX_EXTRAPOLAR = 2;

    function interpolar(a, b, t) {
        return a + (b - a) * t;
    }

    /* ========================= */
    /* RELOJ DE TICKS Y FOTOS    */
    /* ========================= */

    function crearLinea() {
        let fotos = [];
        let reloj = null;
        let margen = MARGEN_MIN;
        let atrasos = [];
        let tiempoMs = 0;

        function reiniciar() {
            fotos = [];
            reloj = null;
            margen = MARGEN_MIN;
            atrasos = [];
        }

        function agregar(foto) {
            const ultima = fotos[fotos.length - 1];
            if (ultima && foto.n < ultima.n) {
                // Partido nuevo (el tick volvió a empezar): se arranca de cero.
                if (ultima.n - foto.n > 30) reiniciar();
                else return;
            }
            if (ultima && ultima.n === foto.n) fotos[fotos.length - 1] = foto;
            else fotos.push(foto);
            if (fotos.length > 120) fotos.shift();

            // En pausa el tick del servidor no avanza, y el reloj tampoco (ver avanzar).
            if (foto.p) {
                if (reloj === null) reloj = foto.n;
                return;
            }
            if (reloj === null || Math.abs(foto.n - reloj) > 30) {
                reloj = foto.n;
                margen = MARGEN_MIN;
                atrasos = [];
                return;
            }
            // Una foto adelantada acerca el reloj rápido; una atrasada (la red tardó)
            // casi no lo mueve: su atraso queda anotado para agrandar el margen.
            const error = foto.n - reloj;
            reloj += error > 0 ? error * 0.3 : error * 0.02;
            atrasos.push({ t: tiempoMs, v: Math.max(0, -error) });
        }

        function avanzar(ms) {
            const pasoMs = Math.min(250, Math.max(0, Number(ms) || 0));
            tiempoMs += pasoMs;
            while (atrasos.length && tiempoMs - atrasos[0].t > VENTANA_ATRASOS_MS) atrasos.shift();
            const ultima = fotos[fotos.length - 1];
            if (reloj === null || (ultima && ultima.p)) return;
            const ticks = pasoMs / MS_TICK;
            reloj += ticks;

            // Hace falta la foto siguiente para interpolar: peor atraso + 1 tick + medio de respiro.
            let peor = 0;
            for (let i = 0; i < atrasos.length; i += 1) {
                if (atrasos[i].v > peor) peor = atrasos[i].v;
            }
            const objetivo = Math.min(MARGEN_MAX, Math.max(MARGEN_MIN, peor + 1.5));
            // Sube rápido y baja despacio (como mucho 10% / 3% de cambio de velocidad: no se nota).
            const paso = ticks * (objetivo > margen ? 0.1 : 0.03);
            margen += Math.max(-paso, Math.min(paso, objetivo - margen));
        }

        function ultima() {
            return fotos.length ? fotos[fotos.length - 1] : null;
        }

        /** Sigue a jugadores y pelota con su velocidad (px por tick) un ratito más allá de la última foto. */
        function extrapolar(foto, momento, extraTicks = 0) {
            const extra = Math.min(MAX_EXTRAPOLAR + extraTicks, momento - foto.n);
            if (foto.p || !(extra > 0)) return foto;
            const pelota = foto.b;
            const ebList = foto.eb;
            let ebOut = [];
            if (ebList && ebList.length) {
                ebOut = new Array(ebList.length);
                for (let i = 0; i < ebList.length; i += 1) {
                    const eb = ebList[i];
                    ebOut[i] = [
                        eb[0],
                        eb[1] + (eb[4] || 0) * extra,
                        eb[2] + (eb[5] || 0) * extra,
                        eb[3],
                        eb[4] || 0,
                        eb[5] || 0,
                        eb[6]
                    ];
                }
            }
            const jList = foto.j;
            const nJ = jList.length;
            const jOut = new Array(nJ);
            for (let i = 0; i < nJ; i += 1) {
                const row = jList[i];
                const copia = row.slice();
                copia[1] = row[1] + (row[6] || 0) * extra;
                copia[2] = row[2] + (row[7] || 0) * extra;
                jOut[i] = copia;
            }
            return {
                ...foto,
                b: [pelota[0] + (pelota[3] || 0) * extra, pelota[1] + (pelota[4] || 0) * extra, pelota[2]],
                eb: ebOut,
                j: jOut
            };
        }

        /** Foto interpolada en el tick que toca dibujar. */
        /** `extraTicks`: extrapolación (como HaxBall) para los que miran sin jugar. */
        function fotoParaDibujar(extraTicks = 0) {
            if (!fotos.length) return null;
            const momento = reloj - margen + extraTicks;
            let siguiente = -1;
            for (let i = 0; i < fotos.length; i += 1) {
                if (fotos[i].n > momento) {
                    siguiente = i;
                    break;
                }
            }
            if (siguiente === -1) return extrapolar(fotos[fotos.length - 1], momento, extraTicks);
            if (siguiente === 0) return fotos[0];
            const a = fotos[siguiente - 1];
            const b = fotos[siguiente];
            const t = (momento - a.n) / Math.max(1, b.n - a.n);

            const bEb = b.eb;
            const aEb = a.eb;
            let ebOut = [];
            if (bEb && bEb.length) {
                const nAEb = aEb ? aEb.length : 0;
                ebOut = new Array(bEb.length);
                for (let i = 0; i < bEb.length; i += 1) {
                    const eb = bEb[i];
                    const id = eb[0];
                    let previo = i < nAEb && aEb[i][0] === id ? aEb[i] : null;
                    if (!previo && nAEb > 0) {
                        for (let k = 0; k < nAEb; k += 1) {
                            if (aEb[k][0] === id) {
                                previo = aEb[k];
                                break;
                            }
                        }
                    }
                    ebOut[i] = previo
                        ? [id, interpolar(previo[1], eb[1], t), interpolar(previo[2], eb[2], t), eb[3], eb[4], eb[5], eb[6]]
                        : eb;
                }
            }

            const aj = a.j;
            const bj = b.j;
            const nA = aj.length;
            const nB = bj.length;
            const jOut = new Array(nB);
            for (let i = 0; i < nB; i += 1) {
                const row = bj[i];
                const id = row[0];
                let previo = i < nA && aj[i][0] === id ? aj[i] : null;
                if (!previo) {
                    for (let k = 0; k < nA; k += 1) {
                        if (aj[k][0] === id) {
                            previo = aj[k];
                            break;
                        }
                    }
                }
                if (!previo) {
                    jOut[i] = row;
                } else {
                    const copia = row.slice();
                    copia[1] = interpolar(previo[1], row[1], t);
                    copia[2] = interpolar(previo[2], row[2], t);
                    jOut[i] = copia;
                }
            }

            return {
                ...b,
                b: [interpolar(a.b[0], b.b[0], t), interpolar(a.b[1], b.b[1], t), b.b[2]],
                eb: ebOut,
                j: jOut
            };
        }

        return { agregar, avanzar, fotoParaDibujar, ultima, reiniciar };
    }

    /* ========================= */
    /* PREDICCIÓN DEL JUGADOR    */
    /* ========================= */

    const BITS_INPUT_LUT = new Array(32);
    for (let b = 0; b < 32; b += 1) {
        BITS_INPUT_LUT[b] = Object.freeze({
            up: !!(b & 1),
            down: !!(b & 2),
            left: !!(b & 4),
            right: !!(b & 8),
            kick: !!(b & 16)
        });
    }

    function inputDeBits(bits) {
        return BITS_INPUT_LUT[(bits | 0) & 31];
    }

    function escribirPunto(mapa, clave, x, y) {
        let pt = mapa.get(clave);
        if (!pt) {
            pt = { x, y };
            mapa.set(clave, pt);
        } else {
            pt.x = x;
            pt.y = y;
        }
    }

    /**
     * Predicción de TODA la cancha (como la "extrapolación" de HaxBall).
     */
    function crearPrediccion(Fisica) {
        let tick = 0;
        let acumulado = 0;
        let ultimoAncla = -Infinity;
        let mundo = null;
        let miId = null;
        let pausado = false;
        let bitsOtros = new Map();
        let offsets = new Map();
        let previas = null;
        const poolPrevias = new Map();
        const poolActuales = new Map();
        const poolAntes = new Map();
        const poolOffsets = new Map();
        const poolDeltas = new Map();
        const poolJugadoresOut = new Map();
        const inputsScratch = {};
        const historial = new Map();
        let ultimosBits = 0;
        let versionMundo = 0;
        let cacheExtrapolacion = { clave: '', deltas: null };

        function reiniciar() {
            mundo = null;
            previas = null;
            offsets.clear();
            bitsOtros.clear();
            poolPrevias.clear();
            poolActuales.clear();
            poolAntes.clear();
            poolOffsets.clear();
            poolDeltas.clear();
            poolJugadoresOut.clear();
            cacheExtrapolacion = { clave: '', deltas: null };
        }

        function asegurarMundo(mapa) {
            if (mundo && mundo.mapa.id === mapa.id && mundo.mapa.width === mapa.width && mundo.mapa.height === mapa.height) return;
            mundo = Fisica.crearEstado({ mapa, ladoIzquierdo: 'red', kickoffTeam: 'red', jugadores: [], powerUps: false });
            mundo.extraBalls = [];
            previas = null;
            offsets.clear();
        }

        function capturarFotoMundoEn(dest) {
            dest.clear();
            const players = mundo.players;
            for (let i = 0; i < players.length; i += 1) {
                const j = players[i];
                escribirPunto(dest, j.id, j.x, j.y);
            }
            escribirPunto(dest, 'b', mundo.ball.x, mundo.ball.y);
            const extras = mundo.extraBalls;
            if (extras && extras.length) {
                for (let i = 0; i < extras.length; i += 1) {
                    const eb = extras[i];
                    escribirPunto(dest, `eb:${eb.ownerId}`, eb.x, eb.y);
                }
            }
            return dest;
        }

        function paso(bitsPropios, sobre = mundo) {
            sobre.restoMs = 0;
            for (const k in inputsScratch) delete inputsScratch[k];
            const players = sobre.players;
            for (let i = 0; i < players.length; i += 1) {
                const j = players[i];
                inputsScratch[j.id] = inputDeBits(j.id === miId ? bitsPropios : (bitsOtros.get(j.id) || 0));
            }
            Fisica.avanzar(sobre, MS_TICK, inputsScratch);
            sobre.kickEvents.length = 0;
            sobre.kickImpactEvents.length = 0;
            if (sobre === mundo) versionMundo += 1;
        }

        /** Copia de la cancha para simular hacia adelante sin tocar la original. */
        function copiaDelMundo() {
            const copia = Object.assign({}, mundo);
            copia.players = mundo.players.map(jugador => ({
                ...jugador,
                poderes: { ...(jugador.poderes || {}) },
                niveles: { ...(jugador.niveles || {}) }
            }));
            copia.ball = { ...mundo.ball };
            copia.extraBalls = (mundo.extraBalls || []).map(eb => ({ ...eb }));
            copia.dynamicDiscs = mundo.dynamicDiscs ? mundo.dynamicDiscs.map(d => ({ ...d })) : [];
            copia.kickEvents = [];
            copia.kickImpactEvents = [];
            copia.activePowerUps = [];
            return copia;
        }

        function deltasExtrapolacion(ticks) {
            if (!ticks || pausado) return null;
            const clave = `${versionMundo}|${ticks}`;
            if (cacheExtrapolacion.clave === clave) return cacheExtrapolacion.deltas;
            const copia = copiaDelMundo();
            for (let i = 0; i < ticks; i += 1) paso(ultimosBits, copia);
            poolDeltas.clear();
            const mPlayers = mundo.players;
            const cPlayers = copia.players;
            for (let i = 0; i < cPlayers.length; i += 1) {
                const j = cPlayers[i];
                const orig = i < mPlayers.length && mPlayers[i].id === j.id
                    ? mPlayers[i]
                    : mPlayers.find(item => item.id === j.id);
                if (orig) escribirPunto(poolDeltas, j.id, j.x - orig.x, j.y - orig.y);
            }
            escribirPunto(poolDeltas, 'b', copia.ball.x - mundo.ball.x, copia.ball.y - mundo.ball.y);
            const cExtras = copia.extraBalls;
            const mExtras = mundo.extraBalls;
            if (cExtras && cExtras.length && mExtras && mExtras.length) {
                for (let i = 0; i < cExtras.length; i += 1) {
                    const eb = cExtras[i];
                    const orig = i < mExtras.length && mExtras[i].ownerId === eb.ownerId
                        ? mExtras[i]
                        : mExtras.find(item => item.ownerId === eb.ownerId);
                    if (orig) escribirPunto(poolDeltas, `eb:${eb.ownerId}`, eb.x - orig.x, eb.y - orig.y);
                }
            }
            cacheExtrapolacion = { clave, deltas: poolDeltas };
            return poolDeltas;
        }

        /** Posiciones entre el tick anterior y el actual según cuánto pasó del tick (sin corrección). */
        function puntosEntreTicks(dest = poolActuales) {
            capturarFotoMundoEn(dest);
            if (!previas) return dest;
            const t = Math.min(1, acumulado / MS_TICK);
            dest.forEach((punto, id) => {
                const previo = previas.get(id);
                if (!previo) return;
                punto.x = interpolar(previo.x, punto.x, t);
                punto.y = interpolar(previo.y, punto.y, t);
            });
            return dest;
        }

        function puntosDibujados(dest = poolActuales) {
            const puntos = puntosEntreTicks(dest);
            puntos.forEach((punto, id) => {
                const offset = offsets.get(id);
                if (!offset) return;
                punto.x += offset.x;
                punto.y += offset.y;
            });
            return puntos;
        }

        function avanzar(ms, bits, enPausa) {
            pausado = !!enPausa;
            ultimosBits = bits;
            const pasoMs = Math.min(250, Math.max(0, Number(ms) || 0));
            acumulado = Math.min(acumulado + pasoMs, 250);
            while (acumulado >= MS_TICK) {
                acumulado -= MS_TICK;
                tick += 1;
                historial.set(tick, bits);
                historial.delete(tick - 240);
                if (mundo && !pausado) {
                    previas = capturarFotoMundoEn(poolPrevias);
                    paso(bits);
                }
            }
            if (tick - ultimoAncla >= 30) {
                ultimoAncla = tick;
                return true;
            }
            return false;
        }

        function proximoTick() {
            ultimoAncla = tick;
            return tick + 1;
        }

        function jugadorDeFila(fila, equipo) {
            const [id, x, y, r, pateando, power, vx, vy, patadaUsada] = fila;
            const poderes = {};
            const niveles = {};
            let activePower = null;
            if (power) {
                const partes = String(power).split('+');
                for (let i = 0; i < partes.length; i += 1) {
                    const tipo = partes[i];
                    if (!tipo) continue;
                    if (!activePower) activePower = tipo;
                    poderes[tipo] = 1e9;
                    niveles[tipo] = (niveles[tipo] || 0) + 1;
                }
            }
            const eq = equipo === 'blue' ? 'blue' : (equipo === 'red' ? 'red' : null);
            const pp = mundo && mundo.mapa && mundo.mapa.hbs ? mundo.mapa.playerPhysics : null;
            const Hbs = typeof global.FisicaHbs !== 'undefined' ? global.FisicaHbs : null;
            return {
                id,
                equipo: eq,
                x, y,
                vx: vx || 0,
                vy: vy || 0,
                r,
                rBase: r,
                invMass: pp && Number.isFinite(pp.invMass) ? pp.invMass : Fisica.constantes.JUGADOR.invMass,
                bCoef: pp && Number.isFinite(pp.bCoef) ? pp.bCoef : 0.5,
                cGroup: Hbs ? (eq === 'blue' ? Hbs.MASK.blue : (eq === 'red' ? Hbs.MASK.red : (Hbs.MASK.red | Hbs.MASK.blue))) : 0,
                cMask: Hbs ? Hbs.ALL_MASK : 0,
                pateando: !!pateando,
                patadaUsada: !!patadaUsada,
                activePower,
                poderes,
                niveles,
                powerTimer: 1e9
            };
        }

        function reconciliar(foto, mapa, equipos, id, bitsActuales) {
            let mia = null;
            for (let i = 0; i < foto.j.length; i += 1) {
                if (foto.j[i][0] === id) {
                    mia = foto.j[i];
                    break;
                }
            }
            if (!mia) {
                reiniciar();
                return;
            }
            asegurarMundo(mapa);
            miId = id;
            const antes = puntosDibujados(poolAntes);

            bitsOtros.clear();
            const nJ = foto.j.length;
            const players = new Array(nJ);
            for (let i = 0; i < nJ; i += 1) {
                const fila = foto.j[i];
                bitsOtros.set(fila[0], fila[11] | 0);
                players[i] = jugadorDeFila(fila, equipos.get(fila[0]));
            }
            mundo.players = players;

            const pelota = mundo.ball;
            pelota.x = foto.b[0];
            pelota.y = foto.b[1];
            pelota.r = foto.b[2];
            pelota.vx = foto.b[3] || 0;
            pelota.vy = foto.b[4] || 0;
            const bp = mapa && mapa.hbs && mapa.ballPhysics ? mapa.ballPhysics : null;
            if (bp) {
                pelota.invMass = bp.invMass;
                pelota.bCoef = bp.bCoef;
                pelota.damping = bp.damping;
                pelota.cMask = bp.cMask;
                pelota.cGroup = bp.cGroup;
            }
            const Hbs = typeof global.FisicaHbs !== 'undefined' ? global.FisicaHbs : null;
            const ebSrc = foto.eb;
            if (ebSrc && ebSrc.length) {
                const ebArr = new Array(ebSrc.length);
                for (let i = 0; i < ebSrc.length; i += 1) {
                    const [ownerId, x, y, r, vx, vy, color] = ebSrc[i];
                    ebArr[i] = {
                        ownerId,
                        x,
                        y,
                        r,
                        vx: vx || 0,
                        vy: vy || 0,
                        color,
                        invMass: bp ? bp.invMass : pelota.invMass,
                        bCoef: bp ? bp.bCoef : 0.4,
                        damping: bp ? bp.damping : 0.99,
                        cMask: bp ? bp.cMask : (Hbs ? Hbs.ALL_MASK : 0),
                        cGroup: bp ? bp.cGroup : (Hbs ? Hbs.MASK.ball : 0)
                    };
                }
                mundo.extraBalls = ebArr;
            } else {
                mundo.extraBalls = [];
            }
            mundo.waitingForKickOff = !foto.pr && foto.f === 'SAQUE';
            mundo.golEnCurso = !foto.pr && foto.f === 'GOL';
            mundo.kickoffTeam = foto.s;
            mundo.activePowerUps = [];

            previas = null;
            const tickTecla = mia[9];
            const ticksDesde = mia[10];
            if (tickTecla >= 0 && !foto.p) {
                const base = tickTecla + ticksDesde - 1;
                if (base <= tick && tick - base <= 60) {
                    for (let t = base + 1; t <= tick; t += 1) {
                        previas = capturarFotoMundoEn(poolPrevias);
                        paso(historial.has(t) ? historial.get(t) : bitsActuales);
                    }
                }
            }

            const ahora = puntosEntreTicks(poolActuales);
            const limite = 40 * (mapa.escala || 1);
            const limite2 = limite * limite;
            poolOffsets.clear();
            ahora.forEach((punto, clave) => {
                const previo = antes.get(clave);
                if (!previo) return;
                const dx = previo.x - punto.x;
                const dy = previo.y - punto.y;
                if (dx * dx + dy * dy <= limite2) escribirPunto(poolOffsets, clave, dx, dy);
            });
            offsets.clear();
            poolOffsets.forEach((v, k) => escribirPunto(offsets, k, v.x, v.y));
            versionMundo += 1;
        }

        function estadoActual(ms, extrapolacionMs = 0) {
            if (!mundo) return null;
            const pasoMs = Math.max(0, ms);
            const factorJugador = Math.exp(-pasoMs / 60);
            const factorPelota = Math.exp(-pasoMs / 45);
            offsets.forEach((offset, clave) => {
                const esPelota = clave === 'b' || (clave.length > 3 && clave[0] === 'e' && clave[1] === 'b' && clave[2] === ':');
                const factor = esPelota ? factorPelota : factorJugador;
                offset.x *= factor;
                offset.y *= factor;
            });
            const pelota = mundo.ball;
            const players = mundo.players;
            let pegado = null;
            for (let i = 0; i < players.length; i += 1) {
                const j = players[i];
                const dx = pelota.x - j.x;
                const dy = pelota.y - j.y;
                const lim = pelota.r + j.r + 1.5;
                if (dx * dx + dy * dy <= lim * lim) {
                    pegado = j;
                    break;
                }
            }
            if (pegado) {
                const delJugador = offsets.get(pegado.id);
                escribirPunto(offsets, 'b', delJugador ? delJugador.x : 0, delJugador ? delJugador.y : 0);
            }
            const puntos = puntosDibujados(poolActuales);
            const deltas = deltasExtrapolacion(Math.round(Math.max(0, extrapolacionMs) / MS_TICK));
            if (deltas) {
                puntos.forEach((punto, clave) => {
                    const delta = deltas.get(clave);
                    if (!delta) return;
                    punto.x += delta.x;
                    punto.y += delta.y;
                });
            }
            poolJugadoresOut.clear();
            for (let i = 0; i < players.length; i += 1) {
                const jugador = players[i];
                const punto = puntos.get(jugador.id);
                let out = poolJugadoresOut.get(jugador.id);
                if (!out) {
                    out = { x: punto.x, y: punto.y, pateando: jugador.pateando };
                    poolJugadoresOut.set(jugador.id, out);
                } else {
                    out.x = punto.x;
                    out.y = punto.y;
                    out.pateando = jugador.pateando;
                }
            }
            const extras = mundo.extraBalls;
            let extraBalls = [];
            if (extras && extras.length) {
                extraBalls = new Array(extras.length);
                for (let i = 0; i < extras.length; i += 1) {
                    const eb = extras[i];
                    const punto = puntos.get(`eb:${eb.ownerId}`);
                    extraBalls[i] = {
                        ownerId: eb.ownerId,
                        x: punto ? punto.x : eb.x,
                        y: punto ? punto.y : eb.y,
                        r: eb.r,
                        color: eb.color
                    };
                }
            }
            return { pelota: puntos.get('b'), extraBalls, jugadores: poolJugadoresOut };
        }

        return { avanzar, proximoTick, reconciliar, estadoActual, reiniciar, get tick() { return tick; } };
    }

    global.RedOnline = { crearLinea, crearPrediccion };
})(typeof globalThis !== 'undefined' ? globalThis : this);
