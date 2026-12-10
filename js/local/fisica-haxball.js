/**
 * fisica-haxball.js
 *
 * Motor de física del modo local, calcado de HaxBall con los valores de los
 * estadios FUTSAL (jugadores rápidos que no rebotan) y el mismo
 * orden de cálculo por tick (60 ticks por segundo):
 *
 *   1. Input de cada jugador: aceleración (más lenta si mantiene "patear")
 *      y patada si la pelota está a menos de 4 px del borde del jugador.
 *   2. Movimiento: posición += velocidad; velocidad *= amortiguación.
 *   3. Colisiones elásticas disco-disco con coeficiente de rebote (bCoef)
 *      y masa inversa (invMass), postes redondos, redes y bordes.
 *   4. Gol cuando el centro de la pelota cruza la línea entre los postes.
 *
 * Expone la misma API que fisica-local.js (crearEstado / avanzar) para que
 * match-manager.js pueda usar cualquiera de los dos.
 */
(function (global) {
    const Hbs = global.FisicaHbs || (typeof require === 'function' ? require('./fisica-hbs.js') : null);
    const Formacion = global.FormacionOnline || (typeof require === 'function' ? require('../online/formacion.js') : null);
    // Valores de los estadios Futsal de HaxBall ("Futsal x3/x4 by Bazinga", "Futsal 1v1"):
    // playerPhysics / ballPhysics. Comparados con el Classic: el jugador acelera más
    // (0.11 vs 0.1 → velocidad máxima 2.64 px/tick en vez de 2.4).
    // Todos los tamaños y velocidades de acá son los del mapa de referencia
    // (840x400, como el Classic); en mapas más grandes se multiplican por
    // `mapa.escala` (ver normalizarMapa). El jugador es radio 16, un toque más grande que en
    // HaxBall (15), y con la escala ocupa en pantalla lo mismo en cualquier mapa.
    const JUGADOR = {
        radio: 16,
        bCoef: 0, // En futsal el jugador no rebota: la pelota se "pega" al conducir.
        invMass: 0.5,
        damping: 0.96,
        aceleracion: 0.11,
        aceleracionPateando: 0.083,
        dampingPateando: 0.96,
        fuerzaPatada: 5,
        retroceso: 0
    };
    // Pelota entre la del futsal (6.25) y la del Classic (10), bien proporcionada con
    // el jugador. invMass 1.2 (futsal 1.5, Classic 1): la patada de fuerza 5 sale a
    // 6 px/tick, más tranquila que los 7.5 del futsal y un poco más viva que el Classic (5).
    const PELOTA = { radio: 8, bCoef: 0.4, invMass: 1.2, damping: 0.99 };
    // Modos de juego (el online lo elige el admin; viene en `mapa.modo`):
    // - normal: la pelota de arriba.
    // - futsal: el ballPhysics de "Futsal x3 by Bazinga" tal cual: más chica
    //   (6.25) y más liviana (invMass 1.5), con el mismo rebote que la normal
    //   (bCoef 0.4: antes era 0.5 y picaba demasiado fuerte contra bordes y postes).
    const PELOTAS_POR_MODO = {
        normal: PELOTA,
        futsal: { radio: 6.25, bCoef: 0.4, invMass: 1.5, damping: 0.99 }
    };

    function pelotaDelModo(modo) {
        return PELOTAS_POR_MODO[modo] || PELOTA;
    }
    // Postes de futsal: más finitos que los del Classic (radio 8).
    const POSTE = { radio: 5, bCoef: 0.5 };
    // Borde con bCoef 1 como en el ballArea del futsal: el rebote final es
    // bCoef pelota × bCoef borde = 0.4, o sea rebota menos que en el Classic (0.5).
    const BCOEF_BORDE = 1;
    const BCOEF_RED = 0.1;
    // El canvas mide lo mismo que el mapa y se estira por CSS a toda la pantalla,
    // así que en los mapas grandes todo se ve achicado. Para que se vea y se
    // sienta como HaxBall en cualquier cancha, cada mapa tiene una `escala` única
    // (por área respecto del estadio de referencia 840x400, para que un mapa
    // largo y finito como The Tunnel no crezca de más) que multiplica radios de
    // jugadores, pelota, postes y power-ups, distancias en px entre discos,
    // aceleración y patada. Nunca achica (mínimo 1) y tiene tope 2:
    // Frozen ×1.24, Champions ×1.57, Volcanic ×1.34, Tunnel ×1.12, Titan ×1.95.
    // Un mapa puede fijar la suya con la propiedad `escala`.
    const ANCHO_REFERENCIA = 840;
    const ALTO_REFERENCIA = 400;
    const ESCALA_MAX = 2;
    const BCOEF_LIMITE_JUGADOR = 0.1;
    const DISTANCIA_PATADA = 4;
    const MS_POR_TICK = 1000 / 60;
    const MAX_TICKS_POR_LLAMADA = 8;

    // Márgenes históricos de La Chaula (los mapas pueden redefinirlos).
    const MARGEN_X = 80;
    const MARGEN_Y = 40;
    const PROFUNDIDAD_ARCO = 45;

    // Power-ups opcionales (no existen en HaxBall; se activan desde la configuración local).
    // Aparecen de una "bolsa" mezclada (salen los tres tipos antes de repetir y
    // nunca el mismo dos veces seguidas) cada un intervalo al azar.
    const DURACION_POWER_TICKS = 360;
    const TIPOS_POWERUP = ['SPEED', 'BIG', 'SUPER_KICK'];
    const MAX_POWERUPS_EN_CANCHA = 2;
    const RADIO_POWERUP = 15;
    const TICKS_ENTRE_POWERUPS_MIN = 240; // 4 s
    const TICKS_ENTRE_POWERUPS_MAX = 540; // 9 s
    const TICKS_PRIMER_POWERUP_MIN = 90; // 1.5 s después del saque
    const TICKS_PRIMER_POWERUP_MAX = 240; // 4 s
    const INTENTOS_POSICION_POWERUP = 25;
    const DISTANCIA_LIBRE_POWERUP = 30; // aire mínimo entre el power-up y jugadores/pelota/otros
    const MARGEN_LINEAS_POWERUP = 25; // aire mínimo con las líneas de la cancha
    // Con más jugadores salen más power-ups y más seguido (con 1v1 queda igual):
    // cada jugador de más que 2 suma un 30% de frecuencia y cada 2 jugadores de
    // más uno más en cancha. 5v5: cada 1,1-2,5 s y hasta 6 a la vez.
    const FRECUENCIA_EXTRA_POR_JUGADOR = 0.3;
    const MAX_POWERUPS_TOPE = 6;

    function ritmoPowerUps(estado) {
        const extra = Math.max(0, estado.players.length - 2);
        return {
            divisor: 1 + extra * FRECUENCIA_EXTRA_POR_JUGADOR,
            maximo: Math.min(MAX_POWERUPS_TOPE, MAX_POWERUPS_EN_CANCHA + Math.floor(extra / 2))
        };
    }

    function sortearEspera(estado, min, max) {
        const { divisor } = ritmoPowerUps(estado);
        return Math.max(30, Math.round(sortearTicks(estado, min, max) / divisor));
    }

    function normalizarMapa(mapa) {
        if (mapa && mapa.hbs) return mapa;
        const width = Number(mapa && mapa.width) || 800;
        const height = Number(mapa && mapa.height) || 400;
        const goalHeight = Number(mapa && mapa.goalHeight) || 110;
        const margenX = Number.isFinite(mapa && mapa.margenX) ? mapa.margenX : MARGEN_X;
        const margenY = Number.isFinite(mapa && mapa.margenY) ? mapa.margenY : MARGEN_Y;
        return {
            ...mapa,
            width,
            height,
            goalHeight,
            margenX,
            margenY,
            profundidadArco: Number.isFinite(mapa && mapa.profundidadArco) ? mapa.profundidadArco : PROFUNDIDAD_ARCO,
            radioSaque: Number.isFinite(mapa && mapa.radioSaque) ? mapa.radioSaque : width * 0.085,
            escala: Number.isFinite(mapa && mapa.escala) && mapa.escala > 0
                ? mapa.escala
                : Math.min(ESCALA_MAX, Math.max(1, Math.sqrt((width * height) / (ANCHO_REFERENCIA * ALTO_REFERENCIA)))),
            field: { left: margenX, right: width - margenX, top: margenY, bottom: height - margenY },
            goalTop: height / 2 - goalHeight / 2,
            goalBottom: height / 2 + goalHeight / 2
        };
    }

    function posicionEspectadorPractica(mapa, orden) {
        const escala = mapa.escala || 1;
        const separacionY = 52 * escala;
        const dir = orden % 2 === 0 ? -1 : 1;
        const paso = Math.floor(orden / 2) + 1;
        const minY = mapa.field.top + 24 * escala;
        const maxY = mapa.field.bottom - 24 * escala;
        return {
            x: mapa.width / 2,
            y: Math.max(minY, Math.min(maxY, mapa.height / 2 + dir * paso * separacionY))
        };
    }

    function posicionInicial(mapa, ladoIzquierdo, jugadores, indice) {
        const jugador = jugadores[indice];
        if (jugador.equipo !== 'red' && jugador.equipo !== 'blue') {
            const specs = jugadores.slice(0, indice).filter(item => item.equipo !== 'red' && item.equipo !== 'blue').length;
            return posicionEspectadorPractica(mapa, specs);
        }
        const equipo = jugador.equipo === 'blue' ? 'blue' : 'red';
        if (jugador.formacion && Formacion && Formacion.resolverSpawnFormacion) {
            const radio = Number.isFinite(jugador.rEscalado)
                ? jugador.rEscalado
                : ((Number.isFinite(jugador.rBase) ? jugador.rBase : (Number.isFinite(jugador.r) ? jugador.r : JUGADOR.radio)) * (mapa.escala || 1));
            const custom = Formacion.resolverSpawnFormacion(mapa, jugador.formacion, equipo, equipo === ladoIzquierdo, radio);
            if (custom) return custom;
        }
        const companeros = jugadores.slice(0, indice).filter(item => (item.equipo === 'blue' ? 'blue' : 'red') === equipo).length;
        return posicionEnFormacion(mapa, equipo === ladoIzquierdo, companeros);
    }

    /**
     * Lugar del jugador número `orden` (0, 1, 2...) de su equipo en el saque.
     * Se arman columnas de arriba a abajo desde el centro hacia el arco propio,
     * así entran todos aunque sean muchos (sin límite de jugadores).
     */
    function posicionEnFormacion(mapa, esIzquierdo, orden) {
        const escala = mapa.escala;
        const separacionY = 55 * escala;
        const separacionX = 50 * escala;
        const altoUtil = Math.max(separacionY, (mapa.field.bottom - mapa.field.top) - 40 * escala);
        const filas = Math.max(1, Math.floor(altoUtil / separacionY) + 1);
        const columna = Math.floor(orden / filas);
        const fila = orden % filas;
        const medioCampo = (mapa.field.right - mapa.field.left) / 2;
        const base = Math.min(170 * escala, (mapa.field.right - mapa.field.left) * 0.23);
        const distancia = Math.min(base + columna * separacionX, medioCampo - 20 * escala);
        const centroX = mapa.width / 2;
        const desplazamientoY = fila === 0 ? 0 : (fila % 2 ? -1 : 1) * Math.ceil(fila / 2) * separacionY;
        return {
            x: esIzquierdo ? centroX - distancia : centroX + distancia,
            y: mapa.height / 2 + desplazamientoY
        };
    }

    // `aleatorio` se puede inyectar (devuelve [0, 1) como Math.random) para tests deterministas.
    function crearEstado({
        mapa,
        ladoIzquierdo = 'red',
        kickoffTeam = null,
        jugadores = [],
        powerUps = false,
        potenciadoresModo = null,
        potenciadoresActivos = null,
        combinarPoderes = false,
        sinSaques = false,
        aleatorio = Math.random
    } = {}) {
        if (mapa && mapa.hbs && Hbs) {
            return Hbs.crearEstado({ mapa, ladoIzquierdo, kickoffTeam, jugadores, sinSaques });
        }
        const map = normalizarMapa(mapa);
        const centroX = map.width / 2;
        const players = jugadores.map((jugador, indice) => {
            const id = jugador.id == null ? `j${indice + 1}` : String(jugador.id);
            const equipo = jugador.equipo === 'blue' ? 'blue' : (jugador.equipo === 'red' ? 'red' : null);
            // Un radio propio (rBase o r) también se toma como medida del mapa de referencia.
            const radioReferencia = Number.isFinite(jugador.rBase) ? jugador.rBase : (Number.isFinite(jugador.r) ? jugador.r : JUGADOR.radio);
            const rBase = radioReferencia * map.escala;
            const posicion = posicionInicial(map, ladoIzquierdo, jugadores, indice);
            return {
                id,
                equipo,
                formacion: jugador.formacion ? { ...jugador.formacion } : null,
                x: posicion.x,
                y: posicion.y,
                vx: 0,
                vy: 0,
                r: rBase,
                rBase,
                invMass: JUGADOR.invMass,
                pateando: false,
                patadaUsada: false,
                activePower: null,
                powerTimer: 0,
                poderes: {}
            };
        });

        const modoPot = potenciadoresModo || (powerUps ? 'aleatorio' : 'desactivado');
        const listaActivos = Array.isArray(potenciadoresActivos)
            ? potenciadoresActivos.filter(t => TIPOS_POWERUP.includes(t))
            : TIPOS_POWERUP.slice();
        const tiposPermitidos = modoPot === 'desactivado'
            ? []
            : (modoPot === 'determinado'
                ? listaActivos
                : (listaActivos.length ? listaActivos : TIPOS_POWERUP.slice()));
        const habilitados = modoPot !== 'desactivado' && tiposPermitidos.length > 0;

        const estado = {
            motor: 'haxball',
            mapa: map,
            ladoIzquierdo,
            field: map.field,
            goalTop: map.goalTop,
            goalBottom: map.goalBottom,
            postes: crearPostes(map),
            players,
            fisicaPelota: pelotaDelModo(map.modo),
            ball: { x: centroX, y: map.height / 2, vx: 0, vy: 0, r: pelotaDelModo(map.modo).radio * map.escala, invMass: pelotaDelModo(map.modo).invMass },
            extraBalls: [],
            powerUpsHabilitados: habilitados,
            potenciadoresModo: modoPot,
            tiposPowerUps: tiposPermitidos,
            // Combinar poderes: agarrar uno nuevo se suma a los que ya tenés (cada
            // uno con su tiempo). Sin esto el nuevo reemplaza al anterior.
            combinarPoderes: !!combinarPoderes,
            activePowerUps: [],
            aleatorio: typeof aleatorio === 'function' ? aleatorio : Math.random,
            bolsaPowerUps: [],
            ultimoPowerUp: null,
            proximoPowerUpTicks: 0,
            waitingForKickOff: !sinSaques,
            kickoffPlayerId: players[0] ? players[0].id : 'j1',
            kickoffTeam: kickoffTeam === 'blue' || kickoffTeam === 'red' ? kickoffTeam : null,
            golEnCurso: false,
            clockMs: 0,
            restoMs: 0,
            kickEvents: [],
            kickImpactEvents: [],
            touchEvents: [],
            timerStarted: !!sinSaques,
            goalResetPending: false,
            lastTouch: null,
            secondLastTouch: null,
            lastTouchSuperKick: false,
            lastGoalTeam: null,
            goalDetected: false,
            powerImpactId: 0,
            lastPowerImpact: null
        };
        estado.proximoPowerUpTicks = sortearEspera(estado, TICKS_PRIMER_POWERUP_MIN, TICKS_PRIMER_POWERUP_MAX);
        return estado;
    }

    function crearPostes(mapa) {
        const { field, goalTop, goalBottom } = mapa;
        const r = POSTE.radio * mapa.escala;
        return [
            { x: field.left, y: goalTop, r, lado: 'izquierdo' },
            { x: field.left, y: goalBottom, r, lado: 'izquierdo' },
            { x: field.right, y: goalTop, r, lado: 'derecho' },
            { x: field.right, y: goalBottom, r, lado: 'derecho' }
        ];
    }

    function inputDe(inputs, jugador) {
        return (inputs && inputs[jugador.id]) || {};
    }

    function esEquipoQueSaca(jugador, estado) {
        if (estado.kickoffTeam === 'red' || estado.kickoffTeam === 'blue') return jugador.equipo === estado.kickoffTeam;
        const sacador = estado.players.find(item => item.id === estado.kickoffPlayerId);
        return sacador ? sacador.equipo === jugador.equipo : jugador.id === estado.kickoffPlayerId;
    }

    /* ========================= */
    /* 1. INPUT Y PATADA */
    /* ========================= */

    // Agarrar el mismo poder que ya tenés lo sube de nivel: cada nivel extra es
    // un 25% más (rayo más rápido, escudo más grande, súper tiro más fuerte).
    const AUMENTO_POR_NIVEL = 1.25;
    const MAX_NIVEL_PODER = 4;

    /** Nivel del poder (0 si no lo tiene). */
    function nivelPoder(jugador, tipo) {
        if (!tienePoder(jugador, tipo)) return 0;
        return Math.max(1, Math.min(MAX_NIVEL_PODER, (jugador.niveles && jugador.niveles[tipo]) || 1));
    }

    function potencia(jugador, tipo, base) {
        const nivel = nivelPoder(jugador, tipo);
        return nivel ? base * Math.pow(AUMENTO_POR_NIVEL, nivel - 1) : 1;
    }

    /** Poderes para mandar en la foto: el tipo repetido según su nivel ("SPEED+SPEED+BIG"). */
    function codigoPoderes(jugador) {
        return poderesActivos(jugador)
            .map(tipo => Array(nivelPoder(jugador, tipo) || 1).fill(tipo).join('+'))
            .join('+');
    }

    /** ¿Tiene este poder activo? (con "combinar" puede tener varios a la vez). */
    function tienePoder(jugador, tipo) {
        const poderes = jugador.poderes;
        if (poderes) {
            for (const _k in poderes) {
                return (poderes[tipo] || 0) > 0;
            }
        }
        return jugador.activePower === tipo;
    }

    /** Lista de poderes activos del jugador (el último que agarró primero). */
    function poderesActivos(jugador) {
        const poderes = jugador.poderes;
        if (!poderes) return jugador.activePower ? [jugador.activePower] : [];
        const lista = [];
        for (const tipo in poderes) {
            if (poderes[tipo] > 0) lista.push(tipo);
        }
        if (!lista.length) return jugador.activePower ? [jugador.activePower] : [];
        if (jugador.activePower && lista.includes(jugador.activePower)) {
            const out = [jugador.activePower];
            for (let i = 0; i < lista.length; i += 1) {
                if (lista[i] !== jugador.activePower) out.push(lista[i]);
            }
            return out;
        }
        return lista;
    }

    // Combinados se multiplican: rayo + escudo = 1.45 × 0.75 ≈ 1.09.
    function multiplicadorVelocidad(jugador) {
        let multiplicador = potencia(jugador, 'SPEED', 1.45);
        if (tienePoder(jugador, 'BIG')) multiplicador *= 0.75;
        return multiplicador;
    }

    function aplicarInput(jugador, input, estado) {
        const mantienePatear = !!(input.kick || input.kickPressed);
        // Como en HaxBall: la patada queda "armada" mientras se mantiene el botón
        // y se consume al pegarle a la pelota. Hay que soltar para volver a patear.
        if (!mantienePatear) jugador.patadaUsada = false;
        const armado = mantienePatear && !jugador.patadaUsada;
        if (armado && !jugador.pateando) estado.kickEvents.push({ player: jugador });
        jugador.pateando = armado;

        if (armado) intentarPatada(jugador, estado);

        let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
        if (dx && dy) {
            dx *= Math.SQRT1_2;
            dy *= Math.SQRT1_2;
        }
        const aceleracion = (jugador.pateando ? JUGADOR.aceleracionPateando : JUGADOR.aceleracion)
            * multiplicadorVelocidad(jugador) * estado.mapa.escala;
        jugador.vx += dx * aceleracion;
        jugador.vy += dy * aceleracion;
    }

    function patearDisco(jugador, pelota, estado, esPrincipal) {
        const dx = pelota.x - jugador.x;
        const dy = pelota.y - jugador.y;
        const maxReach = jugador.r + pelota.r + DISTANCIA_PATADA * estado.mapa.escala;
        const d2 = dx * dx + dy * dy;
        if (maxReach <= 0 || d2 >= maxReach * maxReach) return false;
        const distancia = Math.sqrt(d2);
        const nx = distancia > 0 ? dx / distancia : 1;
        const ny = distancia > 0 ? dy / distancia : 0;
        const pelotaAntes = esPrincipal && estado.touchEvents
            ? { x: pelota.x, y: pelota.y, vx: pelota.vx, vy: pelota.vy }
            : null;
        const superTiro = tienePoder(jugador, 'SUPER_KICK');
        const fuerza = JUGADOR.fuerzaPatada * potencia(jugador, 'SUPER_KICK', 1.8) * estado.mapa.escala;
        pelota.vx += nx * fuerza * pelota.invMass;
        pelota.vy += ny * fuerza * pelota.invMass;
        jugador.vx -= nx * JUGADOR.retroceso * jugador.invMass;
        jugador.vy -= ny * JUGADOR.retroceso * jugador.invMass;
        jugador.patadaUsada = true;
        jugador.pateando = false;
        estado.kickImpactEvents.push({ player: jugador, superTiro: !!superTiro, extraBall: !esPrincipal });
        if (esPrincipal) {
            registrarToque(jugador, estado, { fuePatada: true, superTiro: !!superTiro, pelotaAntes });
        }
        if (superTiro) {
            estado.powerImpactId += 1;
            estado.lastPowerImpact = { id: estado.powerImpactId, x: pelota.x, y: pelota.y };
        }
        return true;
    }

    function intentarPatada(jugador, estado) {
        if (estado.waitingForKickOff && !esEquipoQueSaca(jugador, estado)) return;
        if (patearDisco(jugador, estado.ball, estado, true)) return;
        const extras = estado.extraBalls;
        if (!extras || !extras.length) return;
        const alcance = DISTANCIA_PATADA * estado.mapa.escala;
        let masCercana = null;
        let mejorDist = Infinity;
        for (let i = 0; i < extras.length; i += 1) {
            const eb = extras[i];
            const maxReach = jugador.r + eb.r + alcance;
            const dx = eb.x - jugador.x;
            const dy = eb.y - jugador.y;
            const d2 = dx * dx + dy * dy;
            if (maxReach > 0 && d2 < maxReach * maxReach) {
                const distBorde = Math.sqrt(d2) - jugador.r - eb.r;
                if (distBorde < mejorDist) {
                    mejorDist = distBorde;
                    masCercana = eb;
                }
            }
        }
        if (masCercana) patearDisco(jugador, masCercana, estado, false);
    }

    function registrarToque(jugador, estado, { fuePatada = false, superTiro = false, pelotaAntes = null } = {}) {
        if (estado.lastTouch !== jugador.id) estado.secondLastTouch = estado.lastTouch;
        estado.lastTouch = jugador.id;
        estado.lastTouchSuperKick = !!superTiro;
        let esPrimerToque = false;
        if (estado.waitingForKickOff && !estado.golEnCurso && esEquipoQueSaca(jugador, estado)) {
            estado.waitingForKickOff = false;
            estado.timerStarted = true;
            esPrimerToque = true;
            estado.eventosTick.push('primerToque');
        }
        if (estado.touchEvents) {
            estado.touchEvents.push({
                player: jugador,
                fuePatada: !!fuePatada,
                superTiro: !!superTiro,
                esPrimerToque,
                pelotaAntes: pelotaAntes || (estado.ball ? { x: estado.ball.x, y: estado.ball.y, vx: estado.ball.vx, vy: estado.ball.vy } : null),
                pelotaDespues: estado.ball ? { x: estado.ball.x, y: estado.ball.y, vx: estado.ball.vx, vy: estado.ball.vy } : null
            });
        }
    }

    /* ========================= */
    /* 2. MOVIMIENTO */
    /* ========================= */

    function integrar(estado) {
        const players = estado.players;
        for (let i = 0; i < players.length; i += 1) {
            const jugador = players[i];
            jugador.x += jugador.vx;
            jugador.y += jugador.vy;
            const damping = jugador.pateando ? JUGADOR.dampingPateando : JUGADOR.damping;
            jugador.vx *= damping;
            jugador.vy *= damping;
        }
        const pelota = estado.ball;
        const dampPelota = estado.fisicaPelota.damping;
        pelota.x += pelota.vx;
        pelota.y += pelota.vy;
        pelota.vx *= dampPelota;
        pelota.vy *= dampPelota;
        const extras = estado.extraBalls;
        if (extras && extras.length) {
            for (let i = 0; i < extras.length; i += 1) {
                const eb = extras[i];
                eb.x += eb.vx;
                eb.y += eb.vy;
                eb.vx *= dampPelota;
                eb.vy *= dampPelota;
            }
        }
    }

    /* ========================= */
    /* 3. COLISIONES */
    /* ========================= */

    // Choque entre dos discos móviles (fórmula de HaxBall).
    function chocarDiscos(a, b, bCoefA, bCoefB) {
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const minima = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minima * minima || d2 === 0) return false;
        const distancia = Math.sqrt(d2);
        const nx = dx / distancia;
        const ny = dy / distancia;
        const factor = a.invMass / (a.invMass + b.invMass);
        const solapamiento = minima - distancia;
        a.x += nx * solapamiento * factor;
        a.y += ny * solapamiento * factor;
        b.x -= nx * solapamiento * (1 - factor);
        b.y -= ny * solapamiento * (1 - factor);
        const velocidadRelativa = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (velocidadRelativa < 0) {
            const impulso = velocidadRelativa * (1 + bCoefA * bCoefB);
            a.vx -= nx * impulso * factor;
            a.vy -= ny * impulso * factor;
            b.vx += nx * impulso * (1 - factor);
            b.vy += ny * impulso * (1 - factor);
        }
        return true;
    }

    // Choque contra un disco fijo (postes).
    function chocarDiscoFijo(disco, fijo, bCoefDisco, bCoefFijo) {
        const dx = disco.x - fijo.x;
        const dy = disco.y - fijo.y;
        const minima = disco.r + fijo.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minima * minima || d2 === 0) return;
        const distancia = Math.sqrt(d2);
        const nx = dx / distancia;
        const ny = dy / distancia;
        disco.x += nx * (minima - distancia);
        disco.y += ny * (minima - distancia);
        const velocidadNormal = disco.vx * nx + disco.vy * ny;
        if (velocidadNormal < 0) {
            const rebote = 1 + bCoefDisco * bCoefFijo;
            disco.vx -= nx * velocidadNormal * rebote;
            disco.vy -= ny * velocidadNormal * rebote;
        }
    }

    /**
     * Choque de la pelota contra un poste con barrido: si en este tick la pelota
     * venía de afuera y su recorrido toca el poste, se la deja en el punto de
     * contacto y rebota ahí. Sin esto, un tiro muy rápido podía quedar pasado del
     * centro del poste (y se la empujaba para el otro lado) o saltarlo entero.
     * Si el recorrido no lo toca, choque normal.
     */
    function chocarPosteBarrido(disco, poste, bCoefDisco, bCoefPoste, anterior) {
        if (anterior) {
            const minima = disco.r + poste.r;
            const mx = disco.x - anterior.x;
            const my = disco.y - anterior.y;
            const fx = anterior.x - poste.x;
            const fy = anterior.y - poste.y;
            // |anterior + t·m − poste| = minima → a·t² + b·t + c = 0
            const a = mx * mx + my * my;
            const b = 2 * (fx * mx + fy * my);
            const c = fx * fx + fy * fy - minima * minima;
            const discriminante = b * b - 4 * a * c;
            if (a > 0 && c > 0 && discriminante >= 0) {
                const t = (-b - Math.sqrt(discriminante)) / (2 * a);
                if (t >= 0 && t <= 1) {
                    disco.x = anterior.x + mx * t;
                    disco.y = anterior.y + my * t;
                    const nx = (disco.x - poste.x) / minima;
                    const ny = (disco.y - poste.y) / minima;
                    const velocidadNormal = disco.vx * nx + disco.vy * ny;
                    if (velocidadNormal < 0) {
                        const rebote = 1 + bCoefDisco * bCoefPoste;
                        disco.vx -= nx * velocidadNormal * rebote;
                        disco.vy -= ny * velocidadNormal * rebote;
                    }
                    return;
                }
            }
        }
        chocarDiscoFijo(disco, poste, bCoefDisco, bCoefPoste);
    }

    /**
     * Choque contra un segmento recto de un solo lado. `normal` apunta hacia la
     * zona donde puede estar el disco; desde..hasta es la extensión del segmento
     * sobre el eje paralelo. Las puntas las cubren los postes o la pared vecina.
     * `anterior` ({x, y} antes de integrar, opcional) evita que un disco muy
     * rápido atraviese la línea en un solo tick: una súper patada puede avanzar
     * más que el diámetro de la pelota y se escapaba.
     */
    function chocarSegmento(disco, segmento, bCoefDisco, anterior = null) {
        const { eje, valor, desde, hasta, normal, bCoef } = segmento;
        const posicion = eje === 'x' ? disco.x : disco.y;
        const distancia = (posicion - valor) * normal;
        let paralelo = eje === 'x' ? disco.y : disco.x;
        if (distancia < -disco.r) {
            if (!anterior) return;
            const distanciaAnterior = ((eje === 'x' ? anterior.x : anterior.y) - valor) * normal;
            if (distanciaAnterior < 0) return;
            // Cruzó la línea en este tick: se mira el punto donde la cruzó.
            const t = distanciaAnterior / (distanciaAnterior - distancia);
            const paraleloAnterior = eje === 'x' ? anterior.y : anterior.x;
            paralelo = paraleloAnterior + (paralelo - paraleloAnterior) * t;
        }
        if (paralelo < desde || paralelo > hasta) return;
        if (distancia >= disco.r) return;
        const corregida = valor + normal * disco.r;
        const velocidad = eje === 'x' ? disco.vx : disco.vy;
        const velocidadNormal = velocidad * normal;
        const nueva = velocidadNormal < 0 ? velocidad - normal * velocidadNormal * (1 + bCoefDisco * bCoef) : velocidad;
        if (eje === 'x') {
            disco.x = corregida;
            disco.vx = nueva;
        } else {
            disco.y = corregida;
            disco.vy = nueva;
        }
    }

    function segmentosPelota(estado) {
        if (estado.segmentosPelota) return estado.segmentosPelota;
        const { field, goalTop, goalBottom, mapa } = estado;
        const fondoIzq = field.left - mapa.profundidadArco;
        const fondoDer = field.right + mapa.profundidadArco;
        // Las puntas que dan a una esquina hacia adentro (esquinas de la cancha y
        // fondo de la red) se estiran sin límite: del otro lado ya está la pared
        // vecina, y así un tiro rápido que cruza justo por la esquina no se escapa
        // por el hueco entre los dos segmentos (pasaba con escala grande + súper
        // tiro). Las puntas de la boca del arco no se estiran: esas son los postes.
        const I = Infinity;
        estado.segmentosPelota = [
            // Bordes de la cancha (la pelota solo sale por la boca del arco).
            { eje: 'y', valor: field.top, desde: -I, hasta: I, normal: 1, bCoef: BCOEF_BORDE },
            { eje: 'y', valor: field.bottom, desde: -I, hasta: I, normal: -1, bCoef: BCOEF_BORDE },
            { eje: 'x', valor: field.left, desde: -I, hasta: goalTop, normal: 1, bCoef: BCOEF_BORDE },
            { eje: 'x', valor: field.left, desde: goalBottom, hasta: I, normal: 1, bCoef: BCOEF_BORDE },
            { eje: 'x', valor: field.right, desde: -I, hasta: goalTop, normal: -1, bCoef: BCOEF_BORDE },
            { eje: 'x', valor: field.right, desde: goalBottom, hasta: I, normal: -1, bCoef: BCOEF_BORDE },
            // Redes: casi no rebotan.
            { eje: 'y', valor: goalTop, desde: -I, hasta: field.left, normal: 1, bCoef: BCOEF_RED },
            { eje: 'y', valor: goalBottom, desde: -I, hasta: field.left, normal: -1, bCoef: BCOEF_RED },
            { eje: 'x', valor: fondoIzq, desde: -I, hasta: I, normal: 1, bCoef: BCOEF_RED },
            { eje: 'y', valor: goalTop, desde: field.right, hasta: I, normal: 1, bCoef: BCOEF_RED },
            { eje: 'y', valor: goalBottom, desde: field.right, hasta: I, normal: -1, bCoef: BCOEF_RED },
            { eje: 'x', valor: fondoDer, desde: -I, hasta: I, normal: -1, bCoef: BCOEF_RED }
        ];
        return estado.segmentosPelota;
    }

    // Los jugadores pueden salir de las líneas pero no del estadio (como en HaxBall).
    function limitarAlEstadio(jugador, mapa) {
        const r = jugador.r;
        const rebote = 1 + JUGADOR.bCoef * BCOEF_LIMITE_JUGADOR;
        if (jugador.x < r) {
            jugador.x = r;
            if (jugador.vx < 0) jugador.vx -= jugador.vx * rebote;
        } else if (jugador.x > mapa.width - r) {
            jugador.x = mapa.width - r;
            if (jugador.vx > 0) jugador.vx -= jugador.vx * rebote;
        }
        if (jugador.y < r) {
            jugador.y = r;
            if (jugador.vy < 0) jugador.vy -= jugador.vy * rebote;
        } else if (jugador.y > mapa.height - r) {
            jugador.y = mapa.height - r;
            if (jugador.vy > 0) jugador.vy -= jugador.vy * rebote;
        }
    }

    /**
     * Barreras del saque inicial: nadie cruza la mitad de cancha y el equipo que
     * no saca tampoco puede entrar al círculo central. El que saca sí puede
     * entrar al círculo aunque ocupe la mitad rival.
     */
    function aplicarBarrerasSaque(jugador, estado) {
        const centroX = estado.mapa.width * 0.5;
        const centroY = estado.mapa.height * 0.5;
        const radio = estado.mapa.radioSaque;
        const esIzquierdo = jugador.equipo === estado.ladoIzquierdo;
        const lado = esIzquierdo ? -1 : 1;
        const saca = esEquipoQueSaca(jugador, estado);
        const dy = jugador.y - centroY;
        const cruzoLaMitad = (jugador.x - centroX) * lado < jugador.r;

        if (!saca) {
            if (cruzoLaMitad) {
                jugador.x = centroX + lado * jugador.r;
                if (jugador.vx * lado < 0) jugador.vx = 0;
            }
            const minima = radio + jugador.r;
            const dx2 = jugador.x - centroX;
            const d2 = dx2 * dx2 + dy * dy;
            if (d2 < minima * minima) {
                const distancia2 = Math.sqrt(d2);
                const nx = distancia2 > 0 ? dx2 / distancia2 : lado;
                const ny = distancia2 > 0 ? dy / distancia2 : 0;
                jugador.x = centroX + nx * minima;
                jugador.y = centroY + ny * minima;
                const haciaAdentro = jugador.vx * nx + jugador.vy * ny;
                if (haciaAdentro < 0) {
                    jugador.vx -= nx * haciaAdentro;
                    jugador.vy -= ny * haciaAdentro;
                }
            }
            return;
        }

        if (!cruzoLaMitad) return;
        const maximaEnCirculo = radio - jugador.r;
        const dx = jugador.x - centroX;
        const d2 = dx * dx + dy * dy;
        if (maximaEnCirculo >= 0 && d2 <= maximaEnCirculo * maximaEnCirculo) return;
        const distancia = Math.sqrt(d2);
        // Fuera del círculo y del lado rival: se lo devuelve al punto permitido más cercano.
        const opLineaX = centroX + lado * jugador.r;
        const opLineaY = jugador.y;
        const radPerm = Math.max(0, maximaEnCirculo);
        const opCircX = distancia > 0 ? centroX + (dx / distancia) * radPerm : opLineaX;
        const opCircY = distancia > 0 ? centroY + (dy / distancia) * radPerm : opLineaY;
        const dlx = opLineaX - jugador.x;
        const dly = opLineaY - jugador.y;
        const dcx = opCircX - jugador.x;
        const dcy = opCircY - jugador.y;
        if (dlx * dlx + dly * dly <= dcx * dcx + dcy * dcy) {
            jugador.x = opLineaX;
            jugador.y = opLineaY;
        } else {
            jugador.x = opCircX;
            jugador.y = opCircY;
        }
        jugador.vx *= 0.5;
        jugador.vy *= 0.5;
    }

    function resolverColisiones(estado, pelotaAnterior = null, extrasAnteriores = null) {
        const { players, ball, postes } = estado;
        const nPlayers = players.length;
        const extras = estado.extraBalls;
        const nExtras = extras ? extras.length : 0;
        const bCoefBall = estado.fisicaPelota.bCoef;
        const segs = segmentosPelota(estado);
        const enSaque = estado.waitingForKickOff && !estado.golEnCurso;
        const hasTouchLog = !!estado.touchEvents;

        for (let i = 0; i < nPlayers; i += 1) {
            const pA = players[i];
            for (let j = i + 1; j < nPlayers; j += 1) {
                chocarDiscos(pA, players[j], JUGADOR.bCoef, JUGADOR.bCoef);
            }
        }

        for (let i = 0; i < nPlayers; i += 1) {
            const jugador = players[i];
            const bx = ball.x;
            const by = ball.y;
            const bvx = ball.vx;
            const bvy = ball.vy;
            if (chocarDiscos(jugador, ball, JUGADOR.bCoef, bCoefBall)) {
                const pelotaAntes = hasTouchLog ? { x: bx, y: by, vx: bvx, vy: bvy } : null;
                registrarToque(jugador, estado, { fuePatada: false, superTiro: false, pelotaAntes });
            }
        }

        for (let i = 0; i < nExtras; i += 1) {
            const eb = extras[i];
            const prevEb = extrasAnteriores ? extrasAnteriores[i] : null;
            for (let p = 0; p < nPlayers; p += 1) {
                chocarDiscos(players[p], eb, JUGADOR.bCoef, bCoefBall);
            }
            chocarDiscos(ball, eb, bCoefBall, bCoefBall);
            for (let j = i + 1; j < nExtras; j += 1) {
                chocarDiscos(eb, extras[j], bCoefBall, bCoefBall);
            }
            for (let k = 0; k < postes.length; k += 1) {
                chocarPosteBarrido(eb, postes[k], bCoefBall, POSTE.bCoef, prevEb);
            }
            for (let s = 0; s < segs.length; s += 1) {
                chocarSegmento(eb, segs[s], bCoefBall, prevEb);
            }
        }

        for (let p = 0; p < nPlayers; p += 1) {
            const jugador = players[p];
            for (let k = 0; k < postes.length; k += 1) {
                chocarDiscoFijo(jugador, postes[k], JUGADOR.bCoef, POSTE.bCoef);
            }
            limitarAlEstadio(jugador, estado.mapa);
            if (enSaque) aplicarBarrerasSaque(jugador, estado);
        }

        for (let k = 0; k < postes.length; k += 1) {
            chocarPosteBarrido(ball, postes[k], bCoefBall, POSTE.bCoef, pelotaAnterior);
        }
        for (let s = 0; s < segs.length; s += 1) {
            chocarSegmento(ball, segs[s], bCoefBall, pelotaAnterior);
        }
    }

    /* ========================= */
    /* 4. GOL */
    /* ========================= */

    function detectarGol(estado, xAnterior) {
        if (estado.golEnCurso) return;
        const { ball, field, goalTop, goalBottom } = estado;
        if (ball.y < goalTop || ball.y > goalBottom) return;
        const entroIzquierdo = xAnterior > field.left && ball.x <= field.left;
        const entroDerecho = xAnterior < field.right && ball.x >= field.right;
        if (!entroIzquierdo && !entroDerecho) return;
        const equipoDerecho = estado.ladoIzquierdo === 'red' ? 'blue' : 'red';
        // Gol en el arco izquierdo = punto para el equipo que ataca hacia la izquierda.
        estado.lastGoalTeam = entroIzquierdo ? equipoDerecho : estado.ladoIzquierdo;
        estado.goalDetected = true;
        estado.golEnCurso = true;
        estado.timerStarted = false;
        estado.eventosTick.push('gol');
    }

    /* ========================= */
    /* POWER-UPS (OPCIONALES) */
    /* ========================= */

    // Entero al azar en [min, max] con el generador del estado.
    function sortearTicks(estado, min, max) {
        return min + Math.floor(estado.aleatorio() * (max - min + 1));
    }

    /**
     * Saca el próximo tipo de la bolsa. La bolsa tiene los tres tipos mezclados
     * (Fisher-Yates) y se rellena al vaciarse; si la nueva empezaría con el mismo
     * tipo que salió último, se lo cambia de lugar para no repetir.
     */
    function sacarTipoPowerUp(estado) {
        const pool = (estado.tiposPowerUps && estado.tiposPowerUps.length) ? estado.tiposPowerUps : TIPOS_POWERUP;
        if (!estado.bolsaPowerUps.length || !estado.bolsaPowerUps.every(t => pool.includes(t))) {
            const bolsa = pool.slice();
            for (let i = bolsa.length - 1; i > 0; i -= 1) {
                const j = Math.floor(estado.aleatorio() * (i + 1));
                [bolsa[i], bolsa[j]] = [bolsa[j], bolsa[i]];
            }
            if (bolsa.length > 1 && bolsa[0] === estado.ultimoPowerUp) {
                const j = 1 + Math.floor(estado.aleatorio() * (bolsa.length - 1));
                [bolsa[0], bolsa[j]] = [bolsa[j], bolsa[0]];
            }
            estado.bolsaPowerUps = bolsa;
        }
        const tipo = estado.bolsaPowerUps.shift();
        estado.ultimoPowerUp = tipo;
        return tipo;
    }

    /**
     * Busca un lugar al azar dentro de la cancha (lejos de las líneas) que no
     * quede encima de un jugador, de la pelota ni de otro power-up. Si en todos
     * los intentos hay algo cerca, se queda con el lugar más despejado.
     */
    function buscarLugarPowerUp(estado) {
        const { field, players, ball, activePowerUps } = estado;
        const escala = estado.mapa.escala;
        const radio = RADIO_POWERUP * escala;
        const margen = (RADIO_POWERUP + MARGEN_LINEAS_POWERUP) * escala;
        const ancho = Math.max(0, field.right - field.left - margen * 2);
        const alto = Math.max(0, field.bottom - field.top - margen * 2);
        const obstaculos = [...players, ball, ...activePowerUps];
        let mejor = null;
        for (let intento = 0; intento < INTENTOS_POSICION_POWERUP; intento += 1) {
            const x = field.left + margen + estado.aleatorio() * ancho;
            const y = field.top + margen + estado.aleatorio() * alto;
            // Aire libre contra el obstáculo más cercano (negativo = se pisan).
            const holgura = obstaculos.reduce((minima, disco) => Math.min(minima,
                Math.hypot(x - disco.x, y - disco.y) - disco.r - radio), Infinity);
            if (!mejor || holgura > mejor.holgura) mejor = { x, y, holgura };
            if (holgura >= DISTANCIA_LIBRE_POWERUP * escala) break;
        }
        return mejor;
    }

    function aparecerPowerUp(estado) {
        const lugar = buscarLugarPowerUp(estado);
        estado.activePowerUps.push({ x: lugar.x, y: lugar.y, r: RADIO_POWERUP * estado.mapa.escala, type: sacarTipoPowerUp(estado) });
        estado.eventosTick.push('powerUpAparece');
    }

    function avanzarPowerUps(estado) {
        if (!estado.powerUpsHabilitados || estado.golEnCurso) return;
        // Durante el saque nadie puede cruzar la mitad: un power-up que salía en
        // ese momento solo lo podía agarrar el de ese lado. La cuenta arranca
        // recién con la pelota en juego.
        if (estado.waitingForKickOff) return;
        estado.proximoPowerUpTicks -= 1;
        if (estado.proximoPowerUpTicks <= 0) {
            // Con la cancha llena no se acumula: se sortea otra espera.
            if (estado.activePowerUps.length < ritmoPowerUps(estado).maximo) aparecerPowerUp(estado);
            estado.proximoPowerUpTicks = sortearEspera(estado, TICKS_ENTRE_POWERUPS_MIN, TICKS_ENTRE_POWERUPS_MAX);
        }
        const activePU = estado.activePowerUps;
        const players = estado.players;
        for (let i = activePU.length - 1; i >= 0; i -= 1) {
            const powerUp = activePU[i];
            let jugador = null;
            for (let p = 0; p < players.length; p += 1) {
                const item = players[p];
                const dx = powerUp.x - item.x;
                const dy = powerUp.y - item.y;
                const sumR = powerUp.r + item.r;
                if (dx * dx + dy * dy < sumR * sumR) {
                    jugador = item;
                    break;
                }
            }
            if (!jugador) continue;
            const tipo = powerUp.type;
            // El mismo poder se acumula siempre; uno distinto se suma solo con "combinar".
            const nivelAnterior = nivelPoder(jugador, tipo);
            const previos = estado.combinarPoderes ? { ...(jugador.poderes || {}) } : {};
            const niveles = estado.combinarPoderes ? { ...(jugador.niveles || {}) } : {};
            previos[tipo] = DURACION_POWER_TICKS;
            niveles[tipo] = Math.min(MAX_NIVEL_PODER, nivelAnterior + 1);
            jugador.poderes = previos;
            jugador.niveles = niveles;
            jugador.activePower = powerUp.type;
            actualizarPoderes(jugador);
            activePU.splice(i, 1);
            estado.eventosTick.push('powerUp');
        }
        for (let p = 0; p < players.length; p += 1) {
            const jugador = players[p];
            const poderes = jugador.poderes;
            if (!poderes) continue;
            let cambio = false;
            let hayAlguno = false;
            for (const tipo in poderes) {
                hayAlguno = true;
                poderes[tipo] -= 1;
                if (poderes[tipo] <= 0) {
                    delete poderes[tipo];
                    if (jugador.niveles) delete jugador.niveles[tipo];
                    cambio = true;
                }
            }
            if (hayAlguno && (cambio || jugador.powerTimer > 0)) actualizarPoderes(jugador);
        }
    }

    /** Recalcula radio, poder principal y tiempo restante a partir de `poderes`. */
    function actualizarPoderes(jugador) {
        const poderes = jugador.poderes;
        let maxTimer = 0;
        let ultimoTipo = null;
        let tieneActive = false;
        let tieneBig = false;
        if (poderes) {
            for (const tipo in poderes) {
                const t = poderes[tipo];
                if (t > maxTimer) maxTimer = t;
                ultimoTipo = tipo;
                if (tipo === jugador.activePower) tieneActive = true;
                if (tipo === 'BIG') tieneBig = true;
            }
        }
        if (!tieneActive) jugador.activePower = ultimoTipo;
        jugador.powerTimer = maxTimer;
        jugador.r = jugador.rBase * (tieneBig ? potencia(jugador, 'BIG', 1.55) : 1);
    }

    // En cada saque se limpian los power-ups, pero la bolsa sigue (no se repite
    // el último) y el próximo sale enseguida, no después de un intervalo entero.
    function quitarPowerUps(estado) {
        estado.activePowerUps.length = 0;
        estado.proximoPowerUpTicks = sortearEspera(estado, TICKS_PRIMER_POWERUP_MIN, TICKS_PRIMER_POWERUP_MAX);
        const players = estado.players;
        for (let i = 0; i < players.length; i += 1) {
            const jugador = players[i];
            jugador.r = jugador.rBase;
            jugador.activePower = null;
            jugador.powerTimer = 0;
            jugador.poderes = {};
            jugador.niveles = {};
        }
    }

    /* ========================= */
    /* SAQUE */
    /* ========================= */

    /** Vuelve a todos a su posición y deja la pelota en el centro esperando el saque. */
    function reiniciarSaque(estado) {
        if (estado && estado.motor === 'hbs' && Hbs) return Hbs.reiniciarSaque(estado);
        const jugadores = estado.players.map(jugador => ({
            id: jugador.id,
            equipo: jugador.equipo,
            formacion: jugador.formacion || null,
            rEscalado: jugador.rBase
        }));
        estado.players.forEach((jugador, indice) => {
            const posicion = posicionInicial(estado.mapa, estado.ladoIzquierdo, jugadores, indice);
            jugador.x = posicion.x;
            jugador.y = posicion.y;
            jugador.vx = 0;
            jugador.vy = 0;
            jugador.pateando = false;
        });
        const pelota = estado.ball;
        pelota.x = estado.mapa.width / 2;
        pelota.y = estado.mapa.height / 2;
        pelota.vx = 0;
        pelota.vy = 0;
        quitarPowerUps(estado);
        estado.waitingForKickOff = true;
        estado.timerStarted = false;
        estado.golEnCurso = false;
        estado.goalResetPending = false;
        estado.lastTouch = null;
        estado.secondLastTouch = null;
        estado.lastTouchSuperKick = false;
    }

    /* ========================= */
    /* PASO PRINCIPAL */
    /* ========================= */

    const _pelotaPrevScratch = { x: 0, y: 0 };

    function tick(estado, inputs) {
        const players = estado.players;
        for (let i = 0; i < players.length; i += 1) {
            const jugador = players[i];
            aplicarInput(jugador, inputDe(inputs, jugador), estado);
        }
        _pelotaPrevScratch.x = estado.ball.x;
        _pelotaPrevScratch.y = estado.ball.y;
        const extras = estado.extraBalls;
        let extrasAnteriores = null;
        if (extras && extras.length) {
            if (!estado._extrasPrevScratch) estado._extrasPrevScratch = [];
            extrasAnteriores = estado._extrasPrevScratch;
            for (let i = 0; i < extras.length; i += 1) {
                if (!extrasAnteriores[i]) extrasAnteriores[i] = { x: 0, y: 0 };
                extrasAnteriores[i].x = extras[i].x;
                extrasAnteriores[i].y = extras[i].y;
            }
            extrasAnteriores.length = extras.length;
        }
        integrar(estado);
        resolverColisiones(estado, _pelotaPrevScratch, extrasAnteriores);
        detectarGol(estado, _pelotaPrevScratch.x);
        avanzarPowerUps(estado);
    }

    /**
     * Avanza la simulación `deltaMs` milisegundos en ticks fijos de 1/60 s.
     * Devuelve { pasos, eventos } con 'primerToque', 'gol', 'powerUp' (lo agarró
     * un jugador) y 'powerUpAparece'.
     */
    function avanzar(estado, deltaMs, inputs = {}) {
        if (!estado || !estado.ball) return { pasos: 0, eventos: [] };
        if (estado.motor === 'hbs' && Hbs) return Hbs.avanzar(estado, deltaMs, inputs);
        if (estado.goalResetPending) reiniciarSaque(estado);
        const eventos = [];
        estado.eventosTick = eventos;
        estado.restoMs += Math.max(Number(deltaMs) || 0, 0);
        estado.clockMs += Math.max(Number(deltaMs) || 0, 0);
        let pasos = 0;
        while (estado.restoMs >= MS_POR_TICK - 0.001 && pasos < MAX_TICKS_POR_LLAMADA) {
            tick(estado, inputs);
            estado.restoMs -= MS_POR_TICK;
            pasos += 1;
        }
        if (pasos === MAX_TICKS_POR_LLAMADA) estado.restoMs = Math.min(estado.restoMs, MS_POR_TICK);
        estado.restoMs = Math.max(0, estado.restoMs);
        return { pasos, eventos };
    }

    const COLORES_PELOTA_PRACTICA = [
        '#38bdf8',
        '#fb7185',
        '#a78bfa',
        '#34d399',
        '#fbbf24',
        '#f97316',
        '#f472b6',
        '#2dd4bf'
    ];

    function parseRgbColor(color) {
        if (!color || typeof color !== 'string') return null;
        const c = color.trim().toLowerCase();
        const hex3 = c.match(/^#([0-9a-f]{3})$/);
        if (hex3) {
            return hex3[1].split('').map(ch => parseInt(ch + ch, 16));
        }
        const hex6 = c.match(/^#([0-9a-f]{6})$/);
        if (hex6) {
            const h = hex6[1];
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
        }
        const rgb = c.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
        if (rgb) {
            return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
        }
        return null;
    }

    function coloresMuyParecidos(a, b) {
        const ra = parseRgbColor(a);
        const rb = parseRgbColor(b);
        if (!ra || !rb) return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
        return (Math.abs(ra[0] - rb[0]) + Math.abs(ra[1] - rb[1]) + Math.abs(ra[2] - rb[2])) < 90;
    }

    function elegirColorPelotaPractica(estado, ownerId) {
        const colorOriginal = (estado && estado.mapa && estado.mapa.ballPhysics && estado.mapa.ballPhysics.color) || '#ffffff';
        const usados = new Set(
            (estado && Array.isArray(estado.extraBalls) ? estado.extraBalls : [])
                .filter(b => b.ownerId !== ownerId && b.color)
                .map(b => b.color.toLowerCase())
        );
        const disponibles = COLORES_PELOTA_PRACTICA.filter(c =>
            !coloresMuyParecidos(c, colorOriginal) && !coloresMuyParecidos(c, '#ffffff')
        );
        const pool = disponibles.length ? disponibles : COLORES_PELOTA_PRACTICA;
        const libre = pool.find(c => !usados.has(c.toLowerCase()));
        if (libre) return libre;
        let hash = 0;
        const str = String(ownerId || '');
        for (let i = 0; i < str.length; i += 1) {
            hash = ((hash * 31) + str.charCodeAt(i)) >>> 0;
        }
        return pool[hash % pool.length];
    }

    function invocarPelotaPractica(estado, jugadorId) {
        if (!estado || !estado.ball) return null;
        if (estado.motor === 'hbs' && Hbs) return Hbs.invocarPelotaPractica(estado, jugadorId);
        const id = String(jugadorId);
        const jugador = estado.players.find(j => j.id === id);
        if (!jugador) return null;
        if (!Array.isArray(estado.extraBalls)) estado.extraBalls = [];

        const escala = (estado.mapa && estado.mapa.escala) || 1;
        const field = estado.field;
        let eb = estado.extraBalls.find(b => b.ownerId === id);
        const creado = !eb;
        const r = eb ? eb.r : estado.ball.r;

        const spd = Math.hypot(jugador.vx || 0, jugador.vy || 0);
        const dirDef = jugador.equipo === estado.ladoIzquierdo ? 1 : (jugador.equipo === 'blue' ? -1 : 1);
        const nx = spd > 0.08 ? jugador.vx / spd : dirDef;
        const ny = spd > 0.08 ? jugador.vy / spd : 0;
        const dist = jugador.r + r + 2 * escala;

        const minX = (field ? field.left : 0) + r + 2 * escala;
        const maxX = Math.max(minX, (field ? field.right : estado.mapa.width) - r - 2 * escala);
        const minY = (field ? field.top : 0) + r + 2 * escala;
        const maxY = Math.max(minY, (field ? field.bottom : estado.mapa.height) - r - 2 * escala);
        const tx = Math.max(minX, Math.min(maxX, jugador.x + nx * dist));
        const ty = Math.max(minY, Math.min(maxY, jugador.y + ny * dist));

        if (!eb) {
            eb = {
                ownerId: id,
                x: tx,
                y: ty,
                vx: 0,
                vy: 0,
                r,
                invMass: estado.ball.invMass,
                color: elegirColorPelotaPractica(estado, id)
            };
            estado.extraBalls.push(eb);
        } else {
            eb.x = tx;
            eb.y = ty;
            eb.vx = 0;
            eb.vy = 0;
        }
        return { creado, teletransportada: !creado, pelota: eb };
    }

    function quitarPelotaPractica(estado, jugadorId) {
        if (!estado) return;
        if (estado.motor === 'hbs' && Hbs) {
            Hbs.quitarPelotaPractica(estado, jugadorId);
            return;
        }
        if (!Array.isArray(estado.extraBalls)) return;
        const id = String(jugadorId);
        estado.extraBalls = estado.extraBalls.filter(b => b.ownerId !== id);
    }

    const FisicaHaxball = {
        crearEstado,
        avanzar,
        reiniciarSaque,
        normalizarMapa,
        poderesActivos,
        codigoPoderes,
        nivelPoder,
        posicionEnFormacion,
        posicionEspectadorPractica,
        invocarPelotaPractica,
        quitarPelotaPractica,
        COLORES_PELOTA_PRACTICA,
        constantes: {
            JUGADOR, PELOTA, PELOTAS_POR_MODO, POSTE, AUMENTO_POR_NIVEL, MAX_NIVEL_PODER, DISTANCIA_PATADA, MS_POR_TICK, ANCHO_REFERENCIA, ALTO_REFERENCIA, ESCALA_MAX,
            TIPOS_POWERUP, RADIO_POWERUP, MAX_POWERUPS_EN_CANCHA, DISTANCIA_LIBRE_POWERUP,
            TICKS_ENTRE_POWERUPS_MIN, TICKS_ENTRE_POWERUPS_MAX, TICKS_PRIMER_POWERUP_MIN, TICKS_PRIMER_POWERUP_MAX
        }
    };
    global.FisicaHaxball = FisicaHaxball;
    if (typeof module !== 'undefined' && module.exports) module.exports = FisicaHaxball;
})(typeof globalThis !== 'undefined' ? globalThis : this);
