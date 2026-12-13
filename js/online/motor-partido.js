/**
 * motor-partido.js
 *
 * Motor compartido (navegador del Host + tests en Node.js) que ejecuta
 * toda la simulación del partido:
 * - Saque inicial aleatorio y saques posteriores para el equipo que recibió el gol.
 * - Ticks de física (HaxBall y .hbs), reloj, tiempo extra y límite de goles.
 * - Puntuación, notificaciones en vivo, capturas y replays de goles.
 * - Modo práctica con pelotas personales e intercambio de mapa en caliente.
 */
(function (global) {
    const isNode = typeof module !== 'undefined' && module.exports;
    const FisicaHaxball = isNode ? require('../local/fisica-haxball.js') : global.FisicaHaxball;
    const FisicaHbs = isNode ? require('../local/fisica-hbs.js') : global.FisicaHbs;
    const Puntuacion = isNode ? require('./puntuacion.js') : global.PuntuacionPartido;
    const Repeticion = isNode ? require('./repeticion.js') : global.RepeticionOnline;
    const ReglasEspeciales = isNode ? require('./reglas-especiales.js') : global.ReglasEspecialesOnline;

    const MS_TICK = FisicaHaxball ? FisicaHaxball.constantes.MS_POR_TICK : (1000 / 60);
    const DURACION_GOL_MS = 1800;
    const POTENCIADORES_VALIDOS = ['SUPER_KICK', 'BIG', 'SPEED'];

    function elegirSaqueInicial({ hayRed = true, hayBlue = true, aleatorio = Math.random } = {}) {
        const rng = typeof aleatorio === 'function' ? aleatorio : Math.random;
        if (hayRed && !hayBlue) return 'red';
        if (hayBlue && !hayRed) return 'blue';
        return rng() < 0.5 ? 'red' : 'blue';
    }

    function elegirSaquePosterior(equipoGol, { hayRed = true, hayBlue = true } = {}) {
        const receptor = equipoGol === 'red' ? 'blue' : 'red';
        if (receptor === 'blue' && !hayBlue && hayRed) return 'red';
        if (receptor === 'red' && !hayRed && hayBlue) return 'blue';
        return receptor;
    }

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

    function bitsAInput(bits) {
        return BITS_INPUT_LUT[(bits | 0) & 31];
    }

    function round2(n) {
        return Math.round(n * 100) / 100;
    }

    function round3(n) {
        return Math.round(n * 1000) / 1000;
    }

    function crearMotorPartido(opciones = {}) {
        const callbacks = {
            onEmitEvento: opciones.onEmitEvento || (() => {}),
            onEmitNotificacion: opciones.onEmitNotificacion || (() => {}),
            onEmitEstadoSala: opciones.onEmitEstadoSala || (() => {}),
            onEmitFoto: opciones.onEmitFoto || (() => {}),
            onEmitInicio: opciones.onEmitInicio || (() => {}),
            onEmitRepeticion: opciones.onEmitRepeticion || (() => {}),
            onEmitRepeticionVotos: opciones.onEmitRepeticionVotos || (() => {}),
            onEmitRepeticionFin: opciones.onEmitRepeticionFin || (() => {}),
            onPartidoFin: opciones.onPartidoFin || (() => {}),
            onPartidoDetenido: opciones.onPartidoDetenido || (() => {}),
            onEmitMapa: opciones.onEmitMapa || opciones.onPartidoMapa || (() => {})
        };
        const aleatorio = typeof opciones.aleatorio === 'function' ? opciones.aleatorio : Math.random;

        let partido = null;
        let ultimoResultado = null;
        let ultimoResultadoClips = [];
        let ultimoResultadoSeq = 0;
        let ultimaMapaFirma = '';

        function obtenerFirmaMapa(sala) {
            const mapa = sala && sala.mapa;
            const cfg = (sala && sala.config) || {};
            if (!mapa) return '';
            return [
                mapa.id,
                mapa.width,
                mapa.height,
                mapa.modo || cfg.modo || 'normal',
                cfg.tamano || '',
                cfg.potenciadoresModo || '',
                cfg.combinarPoderes ? 1 : 0,
                cfg.tiroPotente ? 1 : 0,
                cfg.tiroEfecto ? 1 : 0,
                cfg.efectoIntensidad ?? 0.75,
                cfg.potenciaFuerza ?? 1.85,
                cfg.potenciaVelocidadCarga ?? 1,
                JSON.stringify(cfg.potenciadoresActivos || [])
            ].join('|');
        }

        function construirFoto(sala) {
            if (!partido) return null;
            const f = partido.fisica;
            if (partido.fase === 'REPETICION' && partido.replay) {
                return {
                    n: partido.tick,
                    p: !!partido.pausado,
                    pr: partido.practica ? 1 : 0,
                    f: 'REPETICION',
                    s: partido.servingTeam,
                    x: !!partido.overtime,
                    t: partido.practica ? partido.elapsedMs : (partido.overtime ? partido.overtimeMs : partido.restanteMs),
                    m: [partido.marcador.red, partido.marcador.blue],
                    b: [f.ball.x, f.ball.y, f.ball.r, 0, 0],
                    u: [],
                    i: null,
                    j: [],
                    rt: Math.round(partido.replay.elapsedMs),
                    rd: Math.round(partido.replay.duracionMs)
                };
            }

            const extras = f.extraBalls;
            let ebOut = [];
            if (extras && extras.length) {
                ebOut = new Array(extras.length);
                for (let idx = 0; idx < extras.length; idx += 1) {
                    const eb = extras[idx];
                    ebOut[idx] = [eb.ownerId, round2(eb.x), round2(eb.y), round2(eb.r), round3(eb.vx || 0), round3(eb.vy || 0), eb.color];
                }
            }
            const activePU = f.activePowerUps;
            let uOut = [];
            if (activePU && activePU.length) {
                uOut = new Array(activePU.length);
                for (let idx = 0; idx < activePU.length; idx += 1) {
                    const p = activePU[idx];
                    uOut[idx] = [round2(p.x), round2(p.y), p.type, round2(p.r)];
                }
            }
            const players = f.players;
            const nPlayers = players.length;
            const jOut = new Array(nPlayers);
            for (let idx = 0; idx < nPlayers; idx += 1) {
                const p = players[idx];
                const inp = partido.inputs.get(p.id);
                jOut[idx] = [
                    p.id,
                    round2(p.x),
                    round2(p.y),
                    round2(p.r),
                    p.pateando ? 1 : 0,
                    FisicaHaxball.codigoPoderes(p),
                    round3(p.vx),
                    round3(p.vy),
                    p.patadaUsada ? 1 : 0,
                    inp ? inp.tickTecla : -1,
                    inp ? inp.ticksDesde : 0,
                    inp ? inp.bits : 0
                ];
            }
            const foto = {
                n: partido.tick,
                p: !!partido.pausado,
                pr: partido.practica ? 1 : 0,
                f: partido.fase,
                s: partido.servingTeam,
                x: !!partido.overtime,
                t: partido.practica ? partido.elapsedMs : (partido.overtime ? partido.overtimeMs : partido.restanteMs),
                m: [partido.marcador.red, partido.marcador.blue],
                b: [round2(f.ball.x), round2(f.ball.y), round2(f.ball.r), round3(f.ball.vx), round3(f.ball.vy)],
                eb: ebOut,
                u: uOut,
                i: f.lastPowerImpact ? [f.lastPowerImpact.id, round2(f.lastPowerImpact.x), round2(f.lastPowerImpact.y)] : null,
                j: jOut
            };
            if (partido.reglasEspeciales) {
                foto.rs = partido.reglasEspeciales.obtenerEstadoCompacto();
            }
            if (partido.fase === 'GOL' && partido.ultimoGol) {
                foto.ug = [partido.ultimoGol.equipo, partido.ultimoGol.autor || '', partido.ultimoGol.enContra ? 1 : 0];
                foto.g = partido.golTranscurridoMs;
            }
            return foto;
        }

        function emitirFoto(sala) {
            const foto = construirFoto(sala);
            if (foto) callbacks.onEmitFoto(foto);
        }

        function obtenerEstadoPartidoPublico() {
            if (!partido) return null;
            return {
                pausado: !!partido.pausado,
                practica: !!partido.practica,
                practicaParticipantes: partido.practica && partido.practicaParticipantes
                    ? Array.from(partido.practicaParticipantes)
                    : [],
                fase: partido.fase,
                marcador: { ...partido.marcador },
                goles: partido.goles.slice(),
                puntuacion: (!partido.practica && partido.puntuacion)
                    ? partido.puntuacion.obtenerResumen([])
                    : null
            };
        }

        function obtenerPayloadReplayActual(sala) {
            if (!partido || partido.fase !== 'REPETICION' || !partido.replay) return null;
            const estadoVotos = Repeticion.evaluarVotosSkip((sala && sala.jugadores) || [], partido.replay.votosSkip);
            return {
                clip: partido.replay.clip,
                elapsedMs: Math.round(partido.replay.elapsedMs),
                ...estadoVotos
            };
        }

        function iniciarPartido({ sala, practica = false, iniciadorId = null, ahoraMs = Date.now() }) {
            if (!sala || !sala.mapa) return { error: 'La sala no tiene mapa cargado.' };
            const esPractica = !!practica;
            const iniId = iniciadorId ? String(iniciadorId) : null;
            if (partido && !(partido.practica && !esPractica)) {
                return { error: 'Ya hay un partido en curso.' };
            }
            const jugadoresSala = Array.isArray(sala.jugadores) ? sala.jugadores : [];
            let enCancha;
            if (esPractica) {
                const iniciador = iniId ? jugadoresSala.find(j => j.id === iniId) : null;
                enCancha = iniciador ? [iniciador] : jugadoresSala.filter(j => j.equipo === 'red' || j.equipo === 'blue');
            } else {
                enCancha = jugadoresSala.filter(j => j.equipo === 'red' || j.equipo === 'blue');
            }
            if (!enCancha.length) {
                return { error: 'Tiene que haber al menos un jugador en cancha.' };
            }
            if (partido && partido.practica && !esPractica) {
                partido = null;
            }

            const cfg = sala.config || {};
            const usarFormacionBeta = cfg.modoFormacionBeta !== false;
            const esHbs = !!(sala.mapa && sala.mapa.hbs);
            const modoPot = cfg.potenciadoresModo || (cfg.powerUps ? 'aleatorio' : 'desactivado');
            const activosPot = Array.isArray(cfg.potenciadoresActivos) ? cfg.potenciadoresActivos : POTENCIADORES_VALIDOS;
            const hayRed = enCancha.some(j => j.equipo === 'red');
            const hayBlue = enCancha.some(j => j.equipo === 'blue');
            const kickoffTeam = elegirSaqueInicial({ hayRed, hayBlue, aleatorio });

            const fisica = FisicaHaxball.crearEstado({
                mapa: sala.mapa,
                ladoIzquierdo: 'red',
                kickoffTeam,
                jugadores: enCancha.map(j => ({
                    id: j.id,
                    equipo: j.equipo,
                    formacion: usarFormacionBeta && j.formacion ? { ...j.formacion } : null
                })),
                powerUps: esHbs ? false : modoPot !== 'desactivado',
                potenciadoresModo: esHbs ? 'desactivado' : modoPot,
                potenciadoresActivos: activosPot,
                combinarPoderes: esHbs ? false : !!cfg.combinarPoderes,
                sinSaques: esPractica,
                aleatorio
            });

            const inputs = new Map();
            enCancha.forEach(j => {
                inputs.set(j.id, { bits: 0, tickTecla: -1, ticksDesde: 0 });
            });

            partido = {
                tick: 0,
                pausado: false,
                practica: esPractica,
                practicaParticipantes: esPractica ? new Set(enCancha.map(j => j.id)) : null,
                fase: esPractica ? 'PRACTICA' : 'SAQUE',
                practicaResetTicks: 0,
                servingTeam: kickoffTeam,
                overtime: false,
                marcador: { red: 0, blue: 0 },
                goles: [],
                ultimoGol: null,
                golTranscurridoMs: 0,
                restanteMs: (cfg.tiempoMin || 5) * 60 * 1000,
                overtimeMs: 0,
                elapsedMs: 0,
                fisica,
                reglasEspeciales: ReglasEspeciales ? ReglasEspeciales.crearMotorReglasEspeciales(sala.mapa, sala.config) : null,
                inputs,
                puntuacion: esPractica || !Puntuacion ? null : Puntuacion.crearMotorPuntuacion(enCancha),
                replayBuffer: [],
                goalClips: [],
                ultimoToquePorJugador: new Map(),
                ultimaPatadaPorJugador: new Map(),
                golTick: null,
                golAutorId: null,
                golPostTicksRestantes: 0,
                replay: null,
                ultimoTickAt: ahoraMs
            };
            ultimaMapaFirma = obtenerFirmaMapa(sala);

            callbacks.onEmitInicio({ mapa: sala.mapa, practica: esPractica, iniciadorId: iniId });
            callbacks.onEmitEstadoSala();
            emitirFoto(sala);
            return { ok: true, mapa: sala.mapa, practica: esPractica, unidoAPractica: esPractica };
        }

        function detenerPartido({ sala, porFin = false, ganador = null }) {
            if (!partido) return;
            const actual = partido;
            const cfg = (sala && sala.config) || {};
            const jugadoresSala = (sala && sala.jugadores) || [];
            const replaysActivos = cfg.replaysActivos !== false;
            const marcador = { ...actual.marcador };
            const goles = actual.goles.slice();
            const goalClips = replaysActivos && Array.isArray(actual.goalClips) ? actual.goalClips.slice(0, 25) : [];

            if (!actual.practica && replaysActivos && actual.fase === 'GOL' && goles.length > 0 && Repeticion) {
                const ultimoIdx = goles.length - 1;
                if (ultimoIdx < 25 && !goalClips[ultimoIdx] && Array.isArray(actual.replayBuffer) && actual.replayBuffer.length >= 2) {
                    const autorId = actual.golAutorId;
                    const ultimaPatada = autorId ? actual.ultimaPatadaPorJugador.get(autorId) : null;
                    const ultimoToque = autorId ? actual.ultimoToquePorJugador.get(autorId) : null;
                    const clipFinal = Repeticion.construirClipReplay({
                        buffer: actual.replayBuffer,
                        tickGol: actual.golTick || actual.tick,
                        ultimaPatadaTick: ultimaPatada ? ultimaPatada.tick : null,
                        ultimoToqueTick: ultimoToque ? ultimoToque.tick : null,
                        ultimoGol: actual.ultimoGol,
                        jugadores: jugadoresSala
                    });
                    if (clipFinal) goalClips[ultimoIdx] = clipFinal;
                }
            }

            const golesConReplay = goles.map((g, idx) => ({
                ...g,
                tieneReplay: replaysActivos && !!goalClips[idx]
            }));
            const puntuacion = !actual.practica && actual.puntuacion
                ? actual.puntuacion.obtenerResumen(jugadoresSala)
                : null;
            partido = null;

            if (porFin && !actual.practica) {
                ultimoResultadoSeq += 1;
                ultimoResultado = { resultadoId: ultimoResultadoSeq, ganador, marcador, goles: golesConReplay, puntuacion };
                ultimoResultadoClips = goalClips;
                callbacks.onPartidoFin({ ganador, marcador, puntuacion, goles: golesConReplay, resumenActivo: true });
            } else {
                if (!actual.practica && (golesConReplay.length > 0 || (puntuacion && puntuacion.jugadores.some(j => j.puntos > 0)))) {
                    ultimoResultadoSeq += 1;
                    ultimoResultado = {
                        resultadoId: ultimoResultadoSeq,
                        ganador: null,
                        practica: false,
                        detenido: true,
                        marcador,
                        goles: golesConReplay,
                        puntuacion
                    };
                    ultimoResultadoClips = goalClips;
                }
                callbacks.onPartidoDetenido({ puntuacion, resumenActivo: true });
            }
            callbacks.onEmitEstadoSala();
        }

        function verificarSkipReplay({ sala }) {
            if (!partido || partido.fase !== 'REPETICION' || !partido.replay || !Repeticion) return false;
            const estadoVotos = Repeticion.evaluarVotosSkip((sala && sala.jugadores) || [], partido.replay.votosSkip);
            callbacks.onEmitRepeticionVotos(estadoVotos);
            if (estadoVotos.aprobado) {
                finalizarFaseGolYReplay(sala, true);
                return true;
            }
            return false;
        }

        function finalizarFaseGolYReplay(sala, skipped = false) {
            if (!partido) return;
            const f = partido.fisica;
            const cfg = (sala && sala.config) || {};
            const estabaEnReplay = partido.fase === 'REPETICION' || !!partido.replay;
            partido.replay = null;

            const limiteGoles = Number(cfg.goles) || 0;
            const ganadorPorGoles = !partido.practica && limiteGoles > 0
                ? (partido.marcador.red >= limiteGoles ? 'red' : (partido.marcador.blue >= limiteGoles ? 'blue' : null))
                : null;
            if (!partido.practica && (ganadorPorGoles || partido.overtime)) {
                const ganador = partido.marcador.red > partido.marcador.blue
                    ? 'red'
                    : (partido.marcador.blue > partido.marcador.red ? 'blue' : null);
                if (estabaEnReplay) {
                    callbacks.onEmitRepeticionFin({ motivo: skipped ? 'skip' : 'fin' });
                }
                emitirFoto(sala);
                detenerPartido({ sala, porFin: true, ganador });
                return;
            }

            const equipoGol = partido.ultimoGol ? partido.ultimoGol.equipo : 'red';
            const hayRed = f.players.some(p => p.equipo === 'red');
            const hayBlue = f.players.some(p => p.equipo === 'blue');
            const equipoSaca = elegirSaquePosterior(equipoGol, { hayRed, hayBlue });

            partido.servingTeam = equipoSaca;
            f.kickoffTeam = equipoSaca;
            FisicaHaxball.reiniciarSaque(f);
            if (partido.reglasEspeciales) partido.reglasEspeciales.limpiarTodoParaSaque();
            if (partido.puntuacion) partido.puntuacion.limpiarHistorialSaque();
            partido.replayBuffer = [];
            partido.ultimoToquePorJugador.clear();
            partido.ultimaPatadaPorJugador.clear();
            partido.golTick = null;
            partido.golAutorId = null;
            partido.golPostTicksRestantes = 0;
            partido.fase = 'SAQUE';
            partido.ultimoGol = null;
            partido.golTranscurridoMs = 0;

            if (estabaEnReplay) {
                callbacks.onEmitRepeticionFin({ motivo: skipped ? 'skip' : 'completado' });
            }
            callbacks.onEmitEvento({ tipo: 'saque' });
            callbacks.onEmitEstadoSala();
            emitirFoto(sala);
        }

        function iniciarReplayGol(sala) {
            if (!partido) return;
            const cfg = (sala && sala.config) || {};
            if (partido.practica || cfg.replaysActivos === false || !Repeticion) {
                finalizarFaseGolYReplay(sala, false);
                return;
            }

            const autorId = partido.golAutorId;
            const ultimaPatada = autorId ? partido.ultimaPatadaPorJugador.get(autorId) : null;
            const ultimoToque = autorId ? partido.ultimoToquePorJugador.get(autorId) : null;

            const clip = Repeticion.construirClipReplay({
                buffer: partido.replayBuffer,
                tickGol: partido.golTick || partido.tick,
                ultimaPatadaTick: ultimaPatada ? ultimaPatada.tick : null,
                ultimoToqueTick: ultimoToque ? ultimoToque.tick : null,
                ultimoGol: partido.ultimoGol,
                jugadores: (sala && sala.jugadores) || []
            });

            if (!clip) {
                finalizarFaseGolYReplay(sala, false);
                return;
            }

            if (!Array.isArray(partido.goalClips)) partido.goalClips = [];
            const golIndex = Math.max(0, partido.goles.length - 1);
            if (golIndex < 25) {
                partido.goalClips[golIndex] = clip;
            }

            partido.fase = 'REPETICION';
            partido.replay = {
                clip,
                elapsedMs: 0,
                duracionMs: clip.duracionMs,
                votosSkip: new Set()
            };

            const payload = obtenerPayloadReplayActual(sala);
            if (payload) callbacks.onEmitRepeticion(payload);
            callbacks.onEmitEstadoSala();
            emitirFoto(sala);
        }

        function procesarTick({ sala, ahoraMs = Date.now() }) {
            if (!partido) return;
            partido.ultimoTickAt = ahoraMs;
            if (partido.pausado) return;

            if (partido.fase === 'REPETICION' && partido.replay) {
                partido.replay.elapsedMs += MS_TICK;
                if (partido.replay.elapsedMs >= partido.replay.duracionMs) {
                    finalizarFaseGolYReplay(sala, false);
                    return;
                }
                emitirFoto(sala);
                return;
            }

            const cfg = (sala && sala.config) || {};
            const jugadoresSala = (sala && sala.jugadores) || [];
            partido.tick += 1;
            const f = partido.fisica;
            if (!partido._inputsScratch) partido._inputsScratch = {};
            const inputsObj = partido._inputsScratch;
            for (const k in inputsObj) delete inputsObj[k];
            const fPlayers = f.players;
            for (let idx = 0; idx < fPlayers.length; idx += 1) {
                const p = fPlayers[idx];
                const inp = partido.inputs.get(p.id);
                if (inp) {
                    inputsObj[p.id] = bitsAInput(inp.bits);
                    if (inp.tickTecla >= 0) inp.ticksDesde += 1;
                } else {
                    inputsObj[p.id] = BITS_INPUT_LUT[0];
                }
            }

            f.restoMs = 0;
            const inputsFisica = partido.reglasEspeciales && partido.reglasEspeciales.prepararInputsParaFisica
                ? partido.reglasEspeciales.prepararInputsParaFisica({ fisica: f, inputsObj, fase: partido.fase })
                : inputsObj;
            const { eventos } = FisicaHaxball.avanzar(f, MS_TICK, inputsFisica);

            if (partido.practica && partido.practicaResetTicks > 0) {
                partido.practicaResetTicks -= 1;
                if (partido.practicaResetTicks === 0) {
                    const bp = f.motor === 'hbs' && f.mapa && f.mapa.ballPhysics
                        ? f.mapa.ballPhysics
                        : { x: f.mapa.width / 2, y: f.mapa.height / 2, vx: 0, vy: 0 };
                    f.ball.x = bp.x;
                    f.ball.y = bp.y;
                    f.ball.vx = bp.vx || 0;
                    f.ball.vy = bp.vy || 0;
                    f.golEnCurso = false;
                    f.goalDetected = false;
                    f.goalResetPending = false;
                    f.waitingForKickOff = false;
                    f.lastTouch = null;
                    f.secondLastTouch = null;
                    f.lastTouchSuperKick = false;
                }
            }

            const campoToques = f.field ? {
                left: f.field.left,
                right: f.field.right,
                goalTop: f.goalTop,
                goalBottom: f.goalBottom
            } : null;
            const procesarTouchEvent = ev => {
                const autor = jugadoresSala.find(j => j.id === (ev.player && ev.player.id));
                if (!autor) return;
                if (partido.fase !== 'GOL') {
                    partido.ultimoToquePorJugador.set(autor.id, {
                        tick: partido.tick,
                        fuePatada: !!ev.fuePatada,
                        superTiro: !!ev.superTiro
                    });
                    if (ev.fuePatada) {
                        partido.ultimaPatadaPorJugador.set(autor.id, {
                            tick: partido.tick,
                            superTiro: !!ev.superTiro
                        });
                    }
                }
                if (partido.puntuacion) {
                    partido.puntuacion.registrarToque(autor, partido.tick, {
                        esPrimerToqueSaque: !!ev.esPrimerToque,
                        superTiro: !!ev.superTiro
                    });
                    const notifs = partido.puntuacion.evaluarIntervencion({
                        jugador: autor,
                        tickActual: partido.tick,
                        pelotaAntes: ev.pelotaAntes,
                        pelotaDespues: ev.pelotaDespues,
                        campo: campoToques,
                        fuePatada: !!ev.fuePatada,
                        superTiro: !!ev.superTiro,
                        diferirTiro: true
                    });
                    let huboNotif = false;
                    notifs.forEach(n => {
                        if (n.tipo === 'atajada' || n.tipo === 'tiro') {
                            callbacks.onEmitNotificacion(n);
                            huboNotif = true;
                        }
                    });
                    if (huboNotif) callbacks.onEmitEstadoSala();
                }
            };

            const touchCountInicial = f.touchEvents ? f.touchEvents.length : 0;
            if (touchCountInicial > 0) {
                for (let idxT = 0; idxT < touchCountInicial; idxT += 1) {
                    procesarTouchEvent(f.touchEvents[idxT]);
                }
            }

            if (partido.reglasEspeciales) {
                const resEsp = partido.reglasEspeciales.procesarTick({
                    fisica: f,
                    inputsObj,
                    fase: partido.fase,
                    practica: !!partido.practica,
                    msTick: MS_TICK,
                    tickActual: partido.tick
                });
                if (f.touchEvents && f.touchEvents.length > touchCountInicial) {
                    for (let idxT = touchCountInicial; idxT < f.touchEvents.length; idxT += 1) {
                        procesarTouchEvent(f.touchEvents[idxT]);
                    }
                }
                if (resEsp && Array.isArray(resEsp.eventos)) {
                    for (let idxEv = 0; idxEv < resEsp.eventos.length; idxEv += 1) {
                        const evEsp = resEsp.eventos[idxEv];
                        if (evEsp.tipo === 'powershot' || evEsp.tipo === 'patada') {
                            callbacks.onEmitEvento({ tipo: 'patada' });
                        } else if (evEsp.tipo === 'parada' || evEsp.tipo === 'offside' || evEsp.tipo === 'falta' || evEsp.tipo === 'penal') {
                            callbacks.onEmitEvento({ tipo: 'saque' });
                        }
                    }
                }
            }

            if (f.touchEvents && f.touchEvents.length > 0) {
                f.touchEvents.length = 0;
            }

            if (f.kickImpactEvents && f.kickImpactEvents.length > 0) {
                callbacks.onEmitEvento({ tipo: 'patada' });
            }
            f.kickEvents.length = 0;
            f.kickImpactEvents.length = 0;

            if (eventos.includes('gol')) {
                if (partido.practica) {
                    partido.practicaResetTicks = 22;
                } else {
                    const equipoGol = f.lastGoalTeam === 'blue' ? 'blue' : 'red';
                    partido.marcador[equipoGol] += 1;
                    const autorObj = jugadoresSala.find(j => j.id === f.lastTouch);
                    const enContra = !!(autorObj && autorObj.equipo !== equipoGol);
                    const fueGolazo = !enContra && !!f.lastTouchSuperKick;
                    const duracionBaseMs = (cfg.tiempoMin || 5) * 60 * 1000;
                    const transcurridoMs = Math.max(0, duracionBaseMs - partido.restanteMs) + (partido.overtime ? partido.overtimeMs : 0);
                    const tiempoSeg = Math.max(0, Math.floor(transcurridoMs / 1000));
                    const minuto = Math.max(1, Math.floor(transcurridoMs / 60000) + 1);
                    const golInfo = {
                        equipo: equipoGol,
                        autor: autorObj ? autorObj.nombre : null,
                        asistente: null,
                        minuto,
                        tiempoSeg,
                        extra: !!partido.overtime,
                        enContra,
                        golazo: fueGolazo
                    };
                    partido.goles.push(golInfo);
                    partido.ultimoGol = golInfo;
                    partido.golTranscurridoMs = 0;
                    partido.golTick = partido.tick;
                    partido.golAutorId = autorObj ? autorObj.id : (f.lastTouch || null);
                    partido.golPostTicksRestantes = Repeticion ? Repeticion.POST_GOAL_TICKS : 36;
                    partido.fase = 'GOL';
                    callbacks.onEmitEvento({ tipo: 'gol', golazo: fueGolazo });
                    if (partido.puntuacion) {
                        const notifsGol = partido.puntuacion.registrarGol({
                            equipoGol,
                            autorJugador: autorObj,
                            jugadoresSala,
                            tickActual: partido.tick,
                            superTiro: fueGolazo
                        });
                        notifsGol.forEach(n => {
                            if (n.tipo === 'asistencia' && n.jugador) {
                                golInfo.asistente = n.jugador;
                            }
                            if (n.tipo === 'gol' || n.tipo === 'golazo') {
                                callbacks.onEmitNotificacion(n);
                            }
                        });
                    }
                    callbacks.onEmitEstadoSala();
                }
            } else if (partido.puntuacion && partido.fase !== 'GOL') {
                const notifsTiros = partido.puntuacion.actualizarTirosPendientes(partido.tick, f.ball);
                let huboNotifTiro = false;
                notifsTiros.forEach(n => {
                    if (n.tipo === 'tiro' || n.tipo === 'atajada') {
                        callbacks.onEmitNotificacion(n);
                        huboNotifTiro = true;
                    }
                });
                if (huboNotifTiro) callbacks.onEmitEstadoSala();
            }

            if (!partido.practica && Repeticion) {
                if (partido.fase !== 'GOL') {
                    Repeticion.agregarFrameAlBuffer(partido.replayBuffer, Repeticion.capturarFrame({ tick: partido.tick, fisica: f }));
                } else if (partido.golPostTicksRestantes > 0) {
                    Repeticion.agregarFrameAlBuffer(partido.replayBuffer, Repeticion.capturarFrame({ tick: partido.tick, fisica: f }));
                    partido.golPostTicksRestantes -= 1;
                }
            }

            if (partido.fase === 'GOL') {
                partido.golTranscurridoMs += MS_TICK;
                if (partido.golTranscurridoMs >= DURACION_GOL_MS) {
                    iniciarReplayGol(sala);
                    return;
                }
            } else if (partido.practica) {
                f.waitingForKickOff = false;
                f.timerStarted = true;
                partido.elapsedMs += MS_TICK;
                partido.fase = 'PRACTICA';
            } else if (f.timerStarted && !partido.overtime) {
                partido.restanteMs = Math.max(0, partido.restanteMs - MS_TICK);
                if (partido.restanteMs <= 0) {
                    if (partido.marcador.red !== partido.marcador.blue) {
                        const ganador = partido.marcador.red > partido.marcador.blue ? 'red' : 'blue';
                        emitirFoto(sala);
                        detenerPartido({ sala, porFin: true, ganador });
                        return;
                    }
                    partido.overtime = true;
                    partido.fase = 'TIEMPO_EXTRA';
                    callbacks.onEmitEvento({ tipo: 'tiempoExtra' });
                } else {
                    partido.fase = 'JUGANDO';
                }
            } else if (partido.overtime) {
                partido.overtimeMs += MS_TICK;
                partido.fase = f.waitingForKickOff ? 'SAQUE' : 'TIEMPO_EXTRA';
            } else {
                partido.fase = f.waitingForKickOff ? 'SAQUE' : 'JUGANDO';
            }

            emitirFoto(sala);
        }

        function recibirEntrada({ jugadorId, bits, tickTecla }) {
            if (!partido || partido.fase === 'REPETICION') return;
            const id = String(jugadorId || '');
            if (!partido.fisica.players.some(p => p.id === id)) return;
            partido.inputs.set(id, {
                bits: Number(bits) | 0,
                tickTecla: Number.isFinite(Number(tickTecla)) ? Math.floor(Number(tickTecla)) : -1,
                ticksDesde: 0
            });
        }

        function alternarPausa({ sala, ahoraMs = Date.now() }) {
            if (!partido) return { error: 'No hay partido en curso.' };
            partido.pausado = !partido.pausado;
            partido.ultimoTickAt = ahoraMs;
            callbacks.onEmitEstadoSala();
            emitirFoto(sala);
            return { ok: true, pausado: partido.pausado };
        }

        function sincronizarJugador({ sala, jugador }) {
            if (!partido || !jugador) return;
            const f = partido.fisica;
            const indice = f.players.findIndex(p => p.id === jugador.id);
            const esPractica = !!partido.practica;
            const debeJugar = esPractica
                ? !!(partido.practicaParticipantes && partido.practicaParticipantes.has(jugador.id))
                : (jugador.equipo === 'red' || jugador.equipo === 'blue');

            if (!debeJugar) {
                if (indice !== -1) f.players.splice(indice, 1);
                FisicaHaxball.quitarPelotaPractica(f, jugador.id);
                partido.inputs.delete(jugador.id);
                if (esPractica && (!partido.practicaParticipantes || partido.practicaParticipantes.size === 0 || f.players.length === 0)) {
                    detenerPartido({ sala, porFin: false });
                }
                return;
            }

            const eqFisica = jugador.equipo === 'blue' ? 'blue' : (jugador.equipo === 'red' ? 'red' : null);
            const usarFormacionBeta = !(sala && sala.config && sala.config.modoFormacionBeta === false);
            const formacion = usarFormacionBeta && jugador.formacion ? { ...jugador.formacion } : null;

            if (indice !== -1) {
                f.players[indice].equipo = eqFisica;
                f.players[indice].formacion = formacion;
                if (f.motor === 'hbs' && FisicaHbs) {
                    f.players[indice].cGroup = eqFisica === 'blue'
                        ? FisicaHbs.MASK.blue
                        : (eqFisica === 'red' ? FisicaHbs.MASK.red : (FisicaHbs.MASK.red | FisicaHbs.MASK.blue));
                }
            } else if (f.motor === 'hbs' && FisicaHbs) {
                const pp = f.mapa.playerPhysics;
                const cantEquipo = f.players.filter(p => p.equipo === eqFisica).length;
                const pos = FisicaHbs.posicionJugadorHbs(f.mapa, eqFisica, cantEquipo, formacion);
                f.players.push({
                    id: jugador.id,
                    equipo: eqFisica,
                    formacion,
                    x: pos.x,
                    y: pos.y,
                    vx: 0,
                    vy: 0,
                    r: pp.radio,
                    rBase: pp.radio,
                    invMass: pp.invMass,
                    bCoef: pp.bCoef,
                    cGroup: eqFisica === 'blue'
                        ? FisicaHbs.MASK.blue
                        : (eqFisica === 'red' ? FisicaHbs.MASK.red : (FisicaHbs.MASK.red | FisicaHbs.MASK.blue)),
                    cMask: FisicaHbs.ALL_MASK,
                    pateando: false,
                    patadaUsada: false,
                    activePower: null,
                    powerTimer: 0,
                    poderes: {},
                    niveles: {}
                });
                partido.inputs.set(jugador.id, { bits: 0, tickTecla: -1, ticksDesde: 0 });
            } else {
                const radio = FisicaHaxball.constantes.JUGADOR.radio * f.mapa.escala;
                const cantEquipo = f.players.filter(p => p.equipo === eqFisica).length;
                const pos = eqFisica
                    ? (formacion && FisicaHaxball.crearEstado && (global.FormacionOnline || (typeof require === 'function' ? require('./formacion.js') : null))
                        ? (global.FormacionOnline || require('./formacion.js')).resolverSpawnFormacion(f.mapa, formacion, eqFisica, eqFisica === f.ladoIzquierdo, radio)
                        : null) || FisicaHaxball.posicionEnFormacion(f.mapa, eqFisica === f.ladoIzquierdo, cantEquipo)
                    : FisicaHaxball.posicionEspectadorPractica(f.mapa, cantEquipo);
                f.players.push({
                    id: jugador.id,
                    equipo: eqFisica,
                    formacion,
                    x: pos.x,
                    y: pos.y,
                    vx: 0,
                    vy: 0,
                    r: radio,
                    rBase: radio,
                    invMass: FisicaHaxball.constantes.JUGADOR.invMass,
                    pateando: false,
                    patadaUsada: false,
                    activePower: null,
                    powerTimer: 0,
                    poderes: {},
                    niveles: {}
                });
                partido.inputs.set(jugador.id, { bits: 0, tickTecla: -1, ticksDesde: 0 });
            }
            if (!esPractica && indice === -1 && partido.puntuacion && typeof partido.puntuacion.registrarIngresoCambio === 'function') {
                partido.puntuacion.registrarIngresoCambio(jugador);
            }
        }

        function actualizarMapaEnPractica({ sala }) {
            if (!partido || !partido.practica) return;
            const jugadoresSala = (sala && sala.jugadores) || [];
            const enCancha = partido.practicaParticipantes
                ? jugadoresSala.filter(j => partido.practicaParticipantes.has(j.id))
                : jugadoresSala.filter(j => j.equipo === 'red' || j.equipo === 'blue');
            if (!enCancha.length) {
                detenerPartido({ sala, porFin: false });
                return;
            }
            const cfg = (sala && sala.config) || {};
            const usarFormacionBeta = cfg.modoFormacionBeta !== false;
            const esHbs = !!(sala.mapa && sala.mapa.hbs);
            const modoPot = cfg.potenciadoresModo || (cfg.powerUps ? 'aleatorio' : 'desactivado');
            const activosPot = Array.isArray(cfg.potenciadoresActivos) ? cfg.potenciadoresActivos : POTENCIADORES_VALIDOS;
            const hayRed = enCancha.some(j => j.equipo === 'red');
            const hayBlue = enCancha.some(j => j.equipo === 'blue');
            const kickoffTeam = elegirSaqueInicial({ hayRed, hayBlue, aleatorio });

            partido.fisica = FisicaHaxball.crearEstado({
                mapa: sala.mapa,
                ladoIzquierdo: 'red',
                kickoffTeam,
                jugadores: enCancha.map(j => ({
                    id: j.id,
                    equipo: j.equipo,
                    formacion: usarFormacionBeta && j.formacion ? { ...j.formacion } : null
                })),
                powerUps: esHbs ? false : modoPot !== 'desactivado',
                potenciadoresModo: esHbs ? 'desactivado' : modoPot,
                potenciadoresActivos: activosPot,
                combinarPoderes: esHbs ? false : !!cfg.combinarPoderes,
                sinSaques: true,
                aleatorio
            });
            partido.reglasEspeciales = ReglasEspeciales ? ReglasEspeciales.crearMotorReglasEspeciales(sala.mapa, sala.config) : null;
            partido.practicaResetTicks = 0;
            partido.servingTeam = kickoffTeam;
            partido.fase = 'PRACTICA';
            partido.inputs.clear();
            enCancha.forEach(j => {
                partido.inputs.set(j.id, { bits: 0, tickTecla: -1, ticksDesde: 0 });
            });
            ultimaMapaFirma = obtenerFirmaMapa(sala);
            callbacks.onEmitMapa({ mapa: sala.mapa });
            emitirFoto(sala);
        }

        function sincronizarConSala(sala) {
            if (!partido || !sala) return;
            const jugadoresSala = Array.isArray(sala.jugadores) ? sala.jugadores : [];
            const idsSala = new Set(jugadoresSala.map(j => j.id));

            // Quitar jugadores que salieron de la sala
            partido.fisica.players.slice().forEach(p => {
                if (!idsSala.has(p.id)) {
                    sincronizarJugador({ sala, jugador: { id: p.id, equipo: null } });
                    if (partido && partido.practicaParticipantes) {
                        partido.practicaParticipantes.delete(p.id);
                    }
                }
            });
            if (!partido) return;

            // Actualizar equipos de jugadores existentes / nuevos
            jugadoresSala.forEach(j => sincronizarJugador({ sala, jugador: j }));
            if (!partido) return;

            // Si quedó 0 jugadores en cancha, detener partido
            if (partido.fisica.players.length === 0) {
                detenerPartido({ sala, porFin: false });
                return;
            }

            // En práctica, si cambió el mapa o los settings de física, reiniciar mapa en caliente
            if (partido.practica) {
                const firma = obtenerFirmaMapa(sala);
                if (firma && firma !== ultimaMapaFirma) {
                    actualizarMapaEnPractica({ sala });
                }
            } else if (partido.fase === 'REPETICION') {
                verificarSkipReplay({ sala });
            }
        }

        function unirAPractica({ sala, jugador }) {
            if (!jugador) return { error: 'Jugador no encontrado.' };
            if (!partido) {
                return iniciarPartido({ sala, practica: true, iniciadorId: jugador.id });
            }
            if (!partido.practica) {
                return { error: 'Ya hay un partido en curso.' };
            }
            if (!partido.practicaParticipantes) partido.practicaParticipantes = new Set();
            partido.practicaParticipantes.add(jugador.id);
            sincronizarJugador({ sala, jugador });
            callbacks.onEmitEstadoSala();
            emitirFoto(sala);
            return { ok: true, mapa: sala.mapa, practica: true, unidoAPractica: true };
        }

        function salirDePractica({ sala, jugador }) {
            if (!partido || !partido.practica || !jugador) return { ok: true };
            if (partido.practicaParticipantes) {
                partido.practicaParticipantes.delete(jugador.id);
            }
            sincronizarJugador({ sala, jugador });
            if (partido) {
                callbacks.onEmitEstadoSala();
                emitirFoto(sala);
            }
            return { ok: true };
        }

        function invocarPelotaPractica({ sala, jugadorId }) {
            if (!partido || !partido.practica) {
                return { error: 'La pelota propia solo está disponible en modo práctica.' };
            }
            const participa = !!(partido.practicaParticipantes && partido.practicaParticipantes.has(jugadorId));
            if (!participa) {
                return { error: 'Entrá a práctica para invocar tu pelota.' };
            }
            const resultado = FisicaHaxball.invocarPelotaPractica(partido.fisica, jugadorId);
            if (!resultado) {
                return { error: 'No se pudo invocar la pelota.' };
            }
            emitirFoto(sala);
            return {
                ok: true,
                creado: resultado.creado,
                teletransportada: resultado.teletransportada,
                pelota: {
                    ownerId: resultado.pelota.ownerId,
                    x: resultado.pelota.x,
                    y: resultado.pelota.y,
                    r: resultado.pelota.r,
                    color: resultado.pelota.color
                }
            };
        }

        function votarSkipReplay({ sala, jugadorId }) {
            if (!partido) return { error: 'No hay partido en curso.' };
            if (partido.fase !== 'REPETICION' || !partido.replay) {
                return { error: 'No hay repetición activa.' };
            }
            const jugadoresSala = (sala && sala.jugadores) || [];
            if (!Repeticion.esElegibleSkip(jugadoresSala, jugadorId)) {
                return { error: 'Solo los jugadores en cancha pueden votar para saltar.' };
            }
            partido.replay.votosSkip.add(jugadorId);
            const estadoVotos = Repeticion.evaluarVotosSkip(jugadoresSala, partido.replay.votosSkip);
            callbacks.onEmitRepeticionVotos(estadoVotos);
            if (estadoVotos.aprobado) {
                finalizarFaseGolYReplay(sala, true);
            }
            return { ok: true, ...estadoVotos };
        }

        function obtenerClipGol(indice) {
            if (partido) return { error: 'Esperá a que termine el partido actual.' };
            const idx = Number(indice);
            const clip = Number.isInteger(idx) && idx >= 0 && idx < ultimoResultadoClips.length
                ? ultimoResultadoClips[idx]
                : null;
            if (!clip) return { error: 'Ese gol no tiene repetición guardada.' };
            return { ok: true, clip, indice: idx, totalGoles: ultimoResultadoClips.length };
        }

        function limpiarResultado() {
            ultimoResultado = null;
            ultimoResultadoClips = [];
        }

        function reiniciarTodo() {
            partido = null;
            ultimoResultado = null;
            ultimoResultadoClips = [];
            ultimoResultadoSeq = 0;
            ultimaMapaFirma = '';
        }

        return {
            iniciarPartido,
            detenerPartido,
            procesarTick,
            recibirEntrada,
            alternarPausa,
            sincronizarJugador,
            sincronizarConSala,
            unirAPractica,
            salirDePractica,
            invocarPelotaPractica,
            actualizarMapaEnPractica,
            votarSkipReplay,
            verificarSkipReplay,
            obtenerClipGol,
            obtenerEstadoPartidoPublico,
            obtenerPayloadReplayActual,
            obtenerFotoActual: () => construirFoto(null),
            obtenerUltimoResultado: () => ultimoResultado,
            limpiarResultado,
            reiniciarTodo,
            estaActivo: () => !!partido,
            esPractica: () => !!(partido && partido.practica),
            get partidoActual() { return partido; }
        };
    }

    const MotorPartidoOnline = {
        MS_TICK,
        DURACION_GOL_MS,
        elegirSaqueInicial,
        elegirSaquePosterior,
        crearMotorPartido
    };

    global.MotorPartidoOnline = MotorPartidoOnline;
    if (isNode) module.exports = MotorPartidoOnline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
