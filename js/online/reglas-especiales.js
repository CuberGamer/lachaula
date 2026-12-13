/**
 * reglas-especiales.js
 *
 * Estadios especiales (Fútbol 11, Fútbol 5 y Futsal Bot x4/x5/x7) y motor puro de:
 * - Real Soccer / Futsal Bot: Saque lateral, Córner, Saque de arco.
 * - Offside (posición adelantada en Fútbol 11).
 * - Faltas / Tiro libre / Penal por choque fuerte sin pelota.
 * - PowerShot (mantener patada cerca de la pelota para cargar disparo potente; la pelota cambia de color).
 * - Comba / Efecto (rosca lateral tipo Magnus según ángulo de movimiento al patear).
 *
 * Estas mecánicas se activan automáticamente en estadios marcados con `esEstadioEspecial: true`,
 * y Tiro potente (PowerShot) / Tiro con efecto (Comba) también pueden integrarse desde los ajustes de la sala.
 */
(function (global) {
    const isNode = typeof module !== 'undefined' && module.exports;

    const POWER_NORMAL_KICK_REACH = 5; // Alcance normal de patada al soltar sin carga (casi idéntico al 4px base de HaxBall)
    const POWER_CHARGE_REACH = 8; // Margen corto de conducción pegado a la pelota para cargar sin perder carga al rebotar
    const POWER_RELEASE_REACH = 9; // Margen corto al soltar tras cargar (evita fallos al conducir sin patear de lejos)
    const POWER_DELAY_TICKS = 24; // ~0.40s a 60Hz donde la pelota NO toma ninguna potencia
    const POWER_THRESHOLD_TICKS = 60; // 24 ticks sin potencia + 36 ticks de carga (~1.00s total a 60Hz)
    const POWER_MAX_TICKS = 84;
    const POWER_GRACE_TICKS = 24;
    const POWER_ACTIVE_GLOW_TICKS = 42;
    const SET_PIECE_TIMEOUT_TICKS = 1080; // 18s a 60Hz
    const FOUL_COOLDOWN_TICKS = 210; // 3.5s
    const BANNER_DURATION_MS = 2600;

    const AJUSTES_TIRO_LIMITES = {
        efectoIntensidad: { min: 0.4, max: 2.0, def: 0.75, step: 0.05 },
        potenciaFuerza: { min: 1.25, max: 2.6, def: 1.85, step: 0.05 },
        potenciaVelocidadCarga: { min: 0.5, max: 2.0, def: 1.0, step: 0.05 }
    };

    function clamp(v, min, max) {
        return Math.max(min, Math.min(max, v));
    }

    function normalizarAjustesTiro(config = null) {
        const cfg = config && typeof config === 'object' ? config : {};
        const limE = AJUSTES_TIRO_LIMITES.efectoIntensidad;
        const limF = AJUSTES_TIRO_LIMITES.potenciaFuerza;
        const limV = AJUSTES_TIRO_LIMITES.potenciaVelocidadCarga;
        const rawE = Number(cfg.efectoIntensidad);
        const rawF = Number(cfg.potenciaFuerza);
        const rawV = Number(cfg.potenciaVelocidadCarga);
        const efectoIntensidad = Math.round(clamp(Number.isFinite(rawE) ? rawE : limE.def, limE.min, limE.max) * 100) / 100;
        const potenciaFuerza = Math.round(clamp(Number.isFinite(rawF) ? rawF : limF.def, limF.min, limF.max) * 100) / 100;
        const potenciaVelocidadCarga = Math.round(clamp(Number.isFinite(rawV) ? rawV : limV.def, limV.min, limV.max) * 100) / 100;
        const powerDelayTicks = Math.max(10, Math.round(POWER_DELAY_TICKS / potenciaVelocidadCarga));
        const powerThresholdTicks = Math.max(powerDelayTicks + 12, Math.round(POWER_THRESHOLD_TICKS / potenciaVelocidadCarga));
        const powerMaxTicks = Math.max(powerThresholdTicks + 12, Math.round(POWER_MAX_TICKS / potenciaVelocidadCarga));
        return {
            efectoIntensidad,
            potenciaFuerza,
            potenciaVelocidadCarga,
            powerDelayTicks,
            powerThresholdTicks,
            powerMaxTicks
        };
    }

    /**
     * Genera un mapa .hbs auténtico con líneas pintadas (cMask: []) para que la pelota
     * pueda cruzar las bandas y líneas de fondo, arcos con red y paredes exteriores.
     */
    function crearHbsEstadioEspecial(cfg) {
        const halfW = cfg.halfW;
        const halfH = cfg.halfH;
        const fw = cfg.fieldHalfW;
        const fh = cfg.fieldHalfH;
        const gh = cfg.goalHalfH;
        const gd = cfg.goalDepth;
        const penW = cfg.penW;
        const penH = cfg.penH;
        const sixW = cfg.sixW;
        const sixH = cfg.sixH;
        const lineColor = cfg.lineColor || 'E8F1E8';
        const netColor = cfg.netColor || 'DCE6EE';

        const vertexes = [
            // 0..3: líneas del campo (top-left, top-right, bottom-right, bottom-left)
            { x: -fw, y: -fh, cMask: [] },
            { x: fw, y: -fh, cMask: [] },
            { x: fw, y: fh, cMask: [] },
            { x: -fw, y: fh, cMask: [] },
            // 4..5: línea media
            { x: 0, y: -fh, cMask: [] },
            { x: 0, y: fh, cMask: [] },
            // 6..9: arco izquierdo (red)
            { x: -fw, y: -gh, cMask: [] },
            { x: -fw - gd, y: -gh, cMask: ['ball'], bCoef: 0.1 },
            { x: -fw - gd, y: gh, cMask: ['ball'], bCoef: 0.1 },
            { x: -fw, y: gh, cMask: [] },
            // 10..13: arco derecho (red)
            { x: fw, y: -gh, cMask: [] },
            { x: fw + gd, y: -gh, cMask: ['ball'], bCoef: 0.1 },
            { x: fw + gd, y: gh, cMask: ['ball'], bCoef: 0.1 },
            { x: fw, y: gh, cMask: [] },
            // 14..17: área grande izquierda
            { x: -fw, y: -penH, cMask: [] },
            { x: -fw + penW, y: -penH, cMask: [] },
            { x: -fw + penW, y: penH, cMask: [] },
            { x: -fw, y: penH, cMask: [] },
            // 18..21: área grande derecha
            { x: fw, y: -penH, cMask: [] },
            { x: fw - penW, y: -penH, cMask: [] },
            { x: fw - penW, y: penH, cMask: [] },
            { x: fw, y: penH, cMask: [] },
            // 22..25: área chica izquierda
            { x: -fw, y: -sixH, cMask: [] },
            { x: -fw + sixW, y: -sixH, cMask: [] },
            { x: -fw + sixW, y: sixH, cMask: [] },
            { x: -fw, y: sixH, cMask: [] },
            // 26..29: área chica derecha
            { x: fw, y: -sixH, cMask: [] },
            { x: fw - sixW, y: -sixH, cMask: [] },
            { x: fw - sixW, y: sixH, cMask: [] },
            { x: fw, y: sixH, cMask: [] },
            // 30..31: barreras de saque inicial (círculo central)
            { x: 0, y: -cfg.kickOffRadius, cMask: [] },
            { x: 0, y: cfg.kickOffRadius, cMask: [] },
            // 32..39: arcos de córner
            { x: -fw + 22, y: -fh, cMask: [] },
            { x: -fw, y: -fh + 22, cMask: [] },
            { x: fw - 22, y: -fh, cMask: [] },
            { x: fw, y: -fh + 22, cMask: [] },
            { x: fw - 22, y: fh, cMask: [] },
            { x: fw, y: fh - 22, cMask: [] },
            { x: -fw + 22, y: fh, cMask: [] },
            { x: -fw, y: fh - 22, cMask: [] }
        ];

        const segments = [
            // Perímetro pintado del campo (no bloquea la pelota)
            { v0: 0, v1: 1, vis: true, color: lineColor, cMask: [] },
            { v0: 1, v1: 2, vis: true, color: lineColor, cMask: [] },
            { v0: 2, v1: 3, vis: true, color: lineColor, cMask: [] },
            { v0: 3, v1: 0, vis: true, color: lineColor, cMask: [] },
            // Línea media
            { v0: 4, v1: 5, vis: true, color: lineColor, cMask: [] },
            // Círculo central visual
            { v0: 30, v1: 31, curve: 180, vis: true, color: lineColor, cMask: [] },
            { v0: 31, v1: 30, curve: 180, vis: true, color: lineColor, cMask: [] },
            // Barreras invisibles de saque inicial
            { v0: 4, v1: 30, vis: false, cMask: ['redKO', 'blueKO'] },
            { v0: 31, v1: 5, vis: false, cMask: ['redKO', 'blueKO'] },
            { v0: 30, v1: 31, curve: 180, vis: false, cMask: ['blueKO'] },
            { v0: 31, v1: 30, curve: 180, vis: false, cMask: ['redKO'] },
            // Redes arco izquierdo (solo colisionan con la pelota)
            { v0: 6, v1: 7, vis: true, color: netColor, bCoef: 0.1, cMask: ['ball'] },
            { v0: 7, v1: 8, vis: true, color: netColor, bCoef: 0.1, cMask: ['ball'] },
            { v0: 8, v1: 9, vis: true, color: netColor, bCoef: 0.1, cMask: ['ball'] },
            // Redes arco derecho
            { v0: 10, v1: 11, vis: true, color: netColor, bCoef: 0.1, cMask: ['ball'] },
            { v0: 11, v1: 12, vis: true, color: netColor, bCoef: 0.1, cMask: ['ball'] },
            { v0: 12, v1: 13, vis: true, color: netColor, bCoef: 0.1, cMask: ['ball'] },
            // Áreas grandes
            { v0: 14, v1: 15, vis: true, color: lineColor, cMask: [] },
            { v0: 15, v1: 16, vis: true, color: lineColor, cMask: [], curve: cfg.areaCurva ? 65 : 0 },
            { v0: 16, v1: 17, vis: true, color: lineColor, cMask: [] },
            { v0: 18, v1: 19, vis: true, color: lineColor, cMask: [] },
            { v0: 19, v1: 20, vis: true, color: lineColor, cMask: [], curve: cfg.areaCurva ? -65 : 0 },
            { v0: 20, v1: 21, vis: true, color: lineColor, cMask: [] },
            // Áreas chicas (solo en fútbol césped)
            ...(cfg.areaCurva ? [] : [
                { v0: 22, v1: 23, vis: true, color: lineColor, cMask: [] },
                { v0: 23, v1: 24, vis: true, color: lineColor, cMask: [] },
                { v0: 24, v1: 25, vis: true, color: lineColor, cMask: [] },
                { v0: 26, v1: 27, vis: true, color: lineColor, cMask: [] },
                { v0: 27, v1: 28, vis: true, color: lineColor, cMask: [] },
                { v0: 28, v1: 29, vis: true, color: lineColor, cMask: [] }
            ]),
            // Arcos de córner
            { v0: 32, v1: 33, curve: 90, vis: true, color: lineColor, cMask: [] },
            { v0: 35, v1: 34, curve: 90, vis: true, color: lineColor, cMask: [] },
            { v0: 36, v1: 37, curve: 90, vis: true, color: lineColor, cMask: [] },
            { v0: 39, v1: 38, curve: 90, vis: true, color: lineColor, cMask: [] }
        ];

        const planes = [
            // Bordes exteriores del estadio (mantienen a los jugadores y la pelota dentro de la arena)
            { normal: [0, 1], dist: -halfH, bCoef: 0.25, cMask: ['all'] },
            { normal: [0, -1], dist: -halfH, bCoef: 0.25, cMask: ['all'] },
            { normal: [1, 0], dist: -halfW, bCoef: 0.25, cMask: ['all'] },
            { normal: [-1, 0], dist: -halfW, bCoef: 0.25, cMask: ['all'] }
        ];

        const discs = [
            // Postes de los arcos
            { pos: [-fw, -gh], radius: 7, invMass: 0, bCoef: 0.5, color: 'FFE4E6', cMask: ['ball', 'red', 'blue'] },
            { pos: [-fw, gh], radius: 7, invMass: 0, bCoef: 0.5, color: 'FFE4E6', cMask: ['ball', 'red', 'blue'] },
            { pos: [fw, -gh], radius: 7, invMass: 0, bCoef: 0.5, color: 'DBEAFE', cMask: ['ball', 'red', 'blue'] },
            { pos: [fw, gh], radius: 7, invMass: 0, bCoef: 0.5, color: 'DBEAFE', cMask: ['ball', 'red', 'blue'] },
            // Puntos de penal visuales
            { pos: [-fw + Math.round(penW * 0.65), 0], radius: 3.5, invMass: 0, color: lineColor, cMask: [] },
            { pos: [fw - Math.round(penW * 0.65), 0], radius: 3.5, invMass: 0, color: lineColor, cMask: [] }
        ];

        const goals = [
            { p0: [-fw, -gh], p1: [-fw, gh], team: 'red' },
            { p0: [fw, -gh], p1: [fw, gh], team: 'blue' }
        ];

        return {
            name: cfg.name,
            width: halfW,
            height: halfH,
            spawnDistance: Math.round(fw * 0.35),
            bg: {
                type: cfg.bgType || 'grass',
                width: fw,
                height: fh,
                kickOffRadius: cfg.kickOffRadius,
                cornerRadius: 0,
                color: cfg.bgColor
            },
            vertexes,
            segments,
            planes,
            discs,
            goals,
            playerPhysics: cfg.playerPhysics,
            ballPhysics: cfg.ballPhysics
        };
    }

    const DEFINICIONES_ESTADIOS_ESPECIALES = [
        {
            id: 'rs_futbol11',
            name: 'Fútbol 11 · RS + Comba',
            category: 'Real Soccer',
            halfW: 1120,
            halfH: 580,
            fieldHalfW: 990,
            fieldHalfH: 485,
            goalHalfH: 100,
            goalDepth: 48,
            penW: 215,
            penH: 208,
            sixW: 74,
            sixH: 114,
            kickOffRadius: 92,
            bgType: 'grass',
            bgColor: '4E7F41',
            lineColor: 'F2F8F2',
            areaCurva: false,
            playerPhysics: {
                radio: 15,
                bCoef: 0.5,
                invMass: 0.5,
                damping: 0.96,
                acceleration: 0.11,
                kickingAcceleration: 0.075,
                kickingDamping: 0.96,
                kickStrength: 5.2
            },
            ballPhysics: {
                radius: 9.2,
                bCoef: 0.45,
                invMass: 1.05,
                damping: 0.99,
                color: 'FFFFFF'
            },
            mecanicas: {
                realSoccer: true,
                offside: true,
                faltas: true,
                powerShot: true,
                comba: true,
                formato: 'Fútbol 11',
                badge: 'RS + Power + Comba'
            }
        },
        {
            id: 'rs_futbol5',
            name: 'Fútbol 5 · Power + Comba',
            category: 'Real Soccer',
            halfW: 740,
            halfH: 390,
            fieldHalfW: 635,
            fieldHalfH: 315,
            goalHalfH: 74,
            goalDepth: 40,
            penW: 145,
            penH: 142,
            sixW: 52,
            sixH: 84,
            kickOffRadius: 70,
            bgType: 'grass',
            bgColor: '46854B',
            lineColor: 'F4FAF4',
            areaCurva: false,
            playerPhysics: {
                radio: 15,
                bCoef: 0.5,
                invMass: 0.5,
                damping: 0.96,
                acceleration: 0.108,
                kickingAcceleration: 0.074,
                kickingDamping: 0.96,
                kickStrength: 5.1
            },
            ballPhysics: {
                radius: 9.4,
                bCoef: 0.48,
                invMass: 1.05,
                damping: 0.99,
                color: 'FFFFFF'
            },
            mecanicas: {
                realSoccer: true,
                offside: false,
                faltas: true,
                powerShot: true,
                comba: true,
                formato: 'Fútbol 5',
                badge: 'F5 · RS + Power + Comba'
            }
        },
        {
            id: 'futsal_bot_x5',
            name: 'Futsal Bot · Con Efecto',
            category: 'Futsal',
            halfW: 750,
            halfH: 390,
            fieldHalfW: 645,
            fieldHalfH: 315,
            goalHalfH: 66,
            goalDepth: 38,
            penW: 122,
            penH: 132,
            sixW: 48,
            sixH: 76,
            kickOffRadius: 68,
            bgType: 'hockey',
            bgColor: '245075',
            lineColor: 'F1F5F9',
            areaCurva: true,
            playerPhysics: {
                radio: 15,
                bCoef: 0.5,
                invMass: 0.5,
                damping: 0.96,
                acceleration: 0.114,
                kickingAcceleration: 0.076,
                kickingDamping: 0.96,
                kickStrength: 5.15
            },
            ballPhysics: {
                radius: 7.4,
                bCoef: 0.42,
                invMass: 1.25,
                damping: 0.988,
                color: 'FFF275'
            },
            mecanicas: {
                realSoccer: true,
                offside: false,
                faltas: true,
                powerShot: true,
                comba: true,
                formato: 'Futsal x4/x5',
                badge: 'Futsal Bot + Efecto'
            }
        },
        {
            id: 'futsal_bot_x7',
            name: 'Futsal x7 · Power + Comba',
            category: 'Futsal',
            halfW: 910,
            halfH: 465,
            fieldHalfW: 790,
            fieldHalfH: 385,
            goalHalfH: 78,
            goalDepth: 42,
            penW: 152,
            penH: 162,
            sixW: 56,
            sixH: 92,
            kickOffRadius: 78,
            bgType: 'hockey',
            bgColor: '8B472B',
            lineColor: 'FFF7ED',
            areaCurva: true,
            playerPhysics: {
                radio: 15,
                bCoef: 0.5,
                invMass: 0.5,
                damping: 0.96,
                acceleration: 0.112,
                kickingAcceleration: 0.075,
                kickingDamping: 0.96,
                kickStrength: 5.2
            },
            ballPhysics: {
                radius: 7.8,
                bCoef: 0.44,
                invMass: 1.2,
                damping: 0.989,
                color: 'FFFFFF'
            },
            mecanicas: {
                realSoccer: true,
                offside: false,
                faltas: true,
                powerShot: true,
                comba: true,
                formato: 'Futsal x7',
                badge: 'Futsal x7 + Power + Comba'
            }
        }
    ];

    const IDS_ESTADIOS_ESPECIALES = new Set(DEFINICIONES_ESTADIOS_ESPECIALES.map(d => d.id));

    function construirEstadiosEspeciales(FisicaHbs) {
        if (!FisicaHbs || typeof FisicaHbs.normalizarHbs !== 'function') return [];
        return DEFINICIONES_ESTADIOS_ESPECIALES.map(def => {
            const raw = crearHbsEstadioEspecial(def);
            const mapa = FisicaHbs.normalizarHbs(raw, {
                id: def.id,
                name: def.name,
                category: def.category
            });
            const oy = def.halfH;
            mapa.goalTop = oy - def.goalHalfH;
            mapa.goalBottom = oy + def.goalHalfH;
            mapa.goalHeight = def.goalHalfH * 2;
            mapa.profundidadArco = def.goalDepth;
            mapa.penW = def.penW;
            mapa.penH = def.penH;
            mapa.esEstadioEspecial = true;
            mapa.mecanicas = { ...def.mecanicas };
            return mapa;
        });
    }

    function esEstadioEspecialId(mapaId) {
        return !!mapaId && IDS_ESTADIOS_ESPECIALES.has(String(mapaId));
    }

    function obtenerMecanicasEstadio(mapa, config = null) {
        const esEspecial = !!(
            mapa &&
            mapa.esEstadioEspecial &&
            mapa.mecanicas &&
            IDS_ESTADIOS_ESPECIALES.has(String(mapa.id || ''))
        );
        const cfg = config && typeof config === 'object' ? config : null;
        const cfgPower = !!(cfg && cfg.tiroPotente);
        const cfgComba = !!(cfg && cfg.tiroEfecto);

        if (esEspecial) {
            return {
                ...mapa.mecanicas,
                powerShot: !!(mapa.mecanicas.powerShot || cfgPower),
                comba: !!(mapa.mecanicas.comba || cfgComba)
            };
        }

        if (!cfgPower && !cfgComba) return null;

        let badge = '';
        if (cfgPower && cfgComba) badge = 'Power + Comba';
        else if (cfgPower) badge = 'Tiro potente';
        else badge = 'Tiro con efecto';

        return {
            realSoccer: false,
            offside: false,
            faltas: false,
            powerShot: cfgPower,
            comba: cfgComba,
            formato: null,
            badge
        };
    }

    /**
     * Evalúa si un balón cruzó las líneas del campo fuera del arco (Real Soccer / Futsal Bot).
     */
    function detectarFueraDeCampo(ball, field, goalTop, goalBottom, lastTouchTeam) {
        if (!ball || !field) return null;
        const r = ball.r || 8;
        const centerY = (field.top + field.bottom) * 0.5;
        const fieldW = Math.max(120, field.right - field.left);
        const equipoUltimo = lastTouchTeam === 'blue' ? 'blue' : 'red';
        const rival = equipoUltimo === 'red' ? 'blue' : 'red';

        // 1. Bandas laterales (arriba / abajo) -> Saque lateral
        if (ball.y + r < field.top || ball.y - r > field.bottom) {
            const arriba = ball.y + r < field.top;
            return {
                tipo: 'LATERAL',
                etiqueta: 'SAQUE LATERAL',
                equipo: rival,
                x: clamp(ball.x, field.left + 18, field.right - 18),
                y: arriba ? field.top : field.bottom
            };
        }

        // 2. Línea de fondo izquierda (arco de Red) fuera de los postes
        if (ball.x + r < field.left && (ball.y < goalTop || ball.y > goalBottom)) {
            if (equipoUltimo === 'red') {
                return {
                    tipo: 'CORNER',
                    etiqueta: 'CÓRNER',
                    equipo: 'blue',
                    x: field.left + 8,
                    y: ball.y < centerY ? field.top + 8 : field.bottom - 8
                };
            }
            return {
                tipo: 'SAQUE_ARCO',
                etiqueta: 'SAQUE DE ARCO',
                equipo: 'red',
                x: field.left + Math.min(82, fieldW * 0.085),
                y: centerY
            };
        }

        // 3. Línea de fondo derecha (arco de Blue) fuera de los postes
        if (ball.x - r > field.right && (ball.y < goalTop || ball.y > goalBottom)) {
            if (equipoUltimo === 'blue') {
                return {
                    tipo: 'CORNER',
                    etiqueta: 'CÓRNER',
                    equipo: 'red',
                    x: field.right - 8,
                    y: ball.y < centerY ? field.top + 8 : field.bottom - 8
                };
            }
            return {
                tipo: 'SAQUE_ARCO',
                etiqueta: 'SAQUE DE ARCO',
                equipo: 'blue',
                x: field.right - Math.min(82, fieldW * 0.085),
                y: centerY
            };
        }

        return null;
    }

    /**
     * Evalúa qué compañeros están en posición adelantada (offside) al momento del pase.
     */
    function evaluarJugadoresEnOffside(passer, ball, players, field) {
        if (!passer || !ball || !Array.isArray(players) || !field) return [];
        const equipo = passer.equipo;
        if (equipo !== 'red' && equipo !== 'blue') return [];
        const atacaDerecha = equipo === 'red';
        const mitadX = (field.left + field.right) * 0.5;
        const defensores = players.filter(p => p.equipo && p.equipo !== equipo);
        if (!defensores.length) return [];

        const xsDef = defensores.map(d => d.x).sort((a, b) => (atacaDerecha ? b - a : a - b));
        // Penúltimo defensor (regla oficial FIFA); si hay solo 1 rival, se usa ese defensor.
        const lineaDefensor = xsDef.length >= 2 ? xsDef[1] : xsDef[0];

        const adelantados = [];
        for (let i = 0; i < players.length; i += 1) {
            const p = players[i];
            if (p.id === passer.id || p.equipo !== equipo) continue;
            if (atacaDerecha) {
                if (p.x > mitadX + 4 && p.x > ball.x + 12 && p.x > lineaDefensor + 6) {
                    adelantados.push(p.id);
                }
            } else {
                if (p.x < mitadX - 4 && p.x < ball.x - 12 && p.x < lineaDefensor - 6) {
                    adelantados.push(p.id);
                }
            }
        }
        return adelantados;
    }

    /**
     * Calcula el efecto (comba / rosca) a partir de la dirección de patada,
     * la velocidad lateral del jugador y la dirección mantenida al patear.
     */
    function calcularComba(player, ball, input, fuePowerShot = false, intensidadEfecto = 1) {
        if (!player || !ball) return 0;
        let dx = ball.vx;
        let dy = ball.vy;
        let len = Math.hypot(dx, dy);
        if (len < 0.25) {
            dx = ball.x - player.x;
            dy = ball.y - player.y;
            len = Math.hypot(dx, dy);
        }
        if (len < 0.01) return 0;
        const ux = dx / len;
        const uy = dy / len;

        // Componente perpendicular del movimiento del jugador + intención direccional (WASD / flechas)
        let dirX = ((input && input.right) ? 1 : 0) - ((input && input.left) ? 1 : 0);
        let dirY = ((input && input.down) ? 1 : 0) - ((input && input.up) ? 1 : 0);
        const dirLen = Math.hypot(dirX, dirY);
        if (dirLen > 0.01) {
            dirX /= dirLen;
            dirY /= dirLen;
        }
        const velPerp = (player.vx || 0) * (-uy) + (player.vy || 0) * ux;
        const keyPerp = dirX * (-uy) + dirY * ux;
        const vPerp = velPerp + keyPerp * 1.95;

        if (Math.abs(vPerp) < 0.18) return 0;
        const multEfecto = clamp(Number.isFinite(Number(intensidadEfecto)) ? Number(intensidadEfecto) : 1, AJUSTES_TIRO_LIMITES.efectoIntensidad.min, AJUSTES_TIRO_LIMITES.efectoIntensidad.max);
        const intensidad = clamp(vPerp / 2.15, -1, 1) * (fuePowerShot ? 1.32 : 1.05) * multEfecto;
        const tope = 1.35 * multEfecto;
        return clamp(intensidad, -tope, tope);
    }

    /**
     * Motor con estado por partido para ejecutar las mecánicas especiales solo en estadios habilitados.
     */
    function crearMotorReglasEspeciales(mapa, config = null) {
        const mecanicas = obtenerMecanicasEstadio(mapa, config);
        if (!mecanicas) return null;

        const ajustes = normalizarAjustesTiro(config);
        const powerDelayTicks = ajustes.powerDelayTicks;
        const powerThresholdTicks = ajustes.powerThresholdTicks;
        const powerMaxTicks = ajustes.powerMaxTicks;
        function calcularChargeRatio(ticks) {
            if (ticks <= powerDelayTicks) return 0;
            return clamp((ticks - powerDelayTicks) / Math.max(1, powerThresholdTicks - powerDelayTicks), 0, 1);
        }

        const escalaBase = (mapa && mapa.escala) || 1;
        function escalaDe(fisica) {
            return (fisica && fisica.mapa && Number.isFinite(fisica.mapa.escala) && fisica.mapa.escala > 0)
                ? fisica.mapa.escala
                : escalaBase;
        }
        let lastTouchTeam = null;
        let lastTouchPlayerId = null;
        let spin = 0;
        let powerActiveTicks = 0;
        let powerShooterId = null;
        let chargePlayerId = null;
        let chargeTicks = 0;
        let chargeReadyTicks = 0;
        let prevKickHeld = new Map();
        let pendingOffside = null; // { equipo, ids: Set<string>, tick }
        let parada = null; // { tipo, etiqueta, equipo, x, y, r, ticksRestantes }
        let foulCooldown = 0;
        let banner = null; // { texto, tipo, equipo, edadMs }

        function emitirBanner(texto, tipo, equipo) {
            banner = { texto, tipo, equipo: equipo || null, edadMs: 0 };
        }

        function limpiarTodoParaSaque() {
            spin = 0;
            powerActiveTicks = 0;
            powerShooterId = null;
            chargePlayerId = null;
            chargeTicks = 0;
            chargeReadyTicks = 0;
            pendingOffside = null;
            parada = null;
            prevKickHeld.clear();
        }

        function estaEnAreaPenal(x, y, equipoDefensor, field) {
            if (!field) return false;
            const penW = (mapa.penW || 150) * ((field.right - field.left) / Math.max(1, mapa.field.right - mapa.field.left));
            const penH = (mapa.penH || 145) * ((field.bottom - field.top) / Math.max(1, mapa.field.bottom - mapa.field.top));
            const cy = (field.top + field.bottom) * 0.5;
            if (Math.abs(y - cy) > penH) return false;
            if (equipoDefensor === 'red') return x <= field.left + penW;
            return x >= field.right - penW;
        }

        function iniciarParada(info, fisica) {
            const ball = fisica.ball;
            const radioRespeto = (info.tipo === 'CORNER' || info.tipo === 'TIRO_LIBRE' || info.tipo === 'PENAL' ? 128 : 108) * escalaDe(fisica);
            parada = {
                tipo: info.tipo,
                etiqueta: info.etiqueta,
                equipo: info.equipo,
                x: info.x,
                y: info.y,
                r: radioRespeto,
                ticksRestantes: SET_PIECE_TIMEOUT_TICKS
            };
            ball.x = info.x;
            ball.y = info.y;
            ball.vx = 0;
            ball.vy = 0;
            spin = 0;
            powerActiveTicks = 0;
            chargeTicks = 0;
            chargePlayerId = null;
            chargeReadyTicks = 0;
            pendingOffside = null;
            fisica.lastTouchSuperKick = false;
            emitirBanner(info.etiqueta, info.tipo, info.equipo);
            repelerRivales(fisica);
            return parada;
        }

        function repelerRivales(fisica) {
            if (!parada || !fisica || !Array.isArray(fisica.players)) return;
            for (let i = 0; i < fisica.players.length; i += 1) {
                const p = fisica.players[i];
                if (!p.equipo || p.equipo === parada.equipo) continue;
                const dx = p.x - parada.x;
                const dy = p.y - parada.y;
                const dist = Math.hypot(dx, dy);
                const minD = parada.r + p.r;
                if (dist < minD) {
                    const nx = dist > 0.001 ? dx / dist : (parada.equipo === 'red' ? 1 : -1);
                    const ny = dist > 0.001 ? dy / dist : 0;
                    p.x = parada.x + nx * minD;
                    p.y = parada.y + ny * minD;
                    if (p.vx * nx + p.vy * ny < 0) {
                        p.vx = 0;
                        p.vy = 0;
                    }
                }
            }
        }

        function puedePatearJugador(player, fisica) {
            if (!player) return false;
            if (parada && player.equipo !== parada.equipo) return false;
            if (fisica && fisica.waitingForKickOff && fisica.kickoffTeam && player.equipo && player.equipo !== fisica.kickoffTeam) {
                return false;
            }
            return true;
        }

        /**
         * Prepara los inputs antes de correr FisicaHaxball.avanzar para que mantener
         * la tecla de patada cerca de la pelota cargue PowerShot en lugar de patearla
         * instantáneamente en el tick 1. Al soltar dispara tiro normal o PowerShot (ambos con Comba).
         */
        function prepararInputsParaFisica({ fisica, inputsObj, fase }) {
            if (!mecanicas.powerShot || !fisica || !fisica.ball || !inputsObj) return inputsObj;
            if (fase === 'GOL' || fase === 'REPETICION') return inputsObj;

            const ball = fisica.ball;
            const players = fisica.players || [];
            const escalaActual = escalaDe(fisica);
            const rangoBloqueo = (POWER_CHARGE_REACH + 6) * escalaActual;
            let modificado = null;

            for (let i = 0; i < players.length; i += 1) {
                const p = players[i];
                const inp = inputsObj[p.id];
                if (!inp || (!inp.kick && !inp.kickPressed)) continue;
                const dist = Math.hypot(ball.x - p.x, ball.y - p.y);
                const cercaPelota = dist <= p.r + ball.r + rangoBloqueo;
                const cargando = chargePlayerId === p.id;
                if (cercaPelota || cargando) {
                    if (!modificado) {
                        modificado = {};
                        for (const k in inputsObj) modificado[k] = inputsObj[k];
                    }
                    modificado[p.id] = {
                        up: !!inp.up,
                        down: !!inp.down,
                        left: !!inp.left,
                        right: !!inp.right,
                        kick: false,
                        kickPressed: false
                    };
                }
            }

            return modificado || inputsObj;
        }

        function ejecutarPatadaEspecial(player, fisica, input, { esPowerShot = false, ratioParcial = 0, practica = false, tickActual = 0 } = {}) {
            const ball = fisica.ball;
            const dx = ball.x - player.x;
            const dy = ball.y - player.y;
            const dist = Math.hypot(dx, dy) || 1;
            const nx = dx / dist;
            const ny = dy / dist;
            const escalaActual = escalaDe(fisica);
            let baseKick;
            if (fisica.mapa && fisica.mapa.playerPhysics && Number.isFinite(fisica.mapa.playerPhysics.kickStrength)) {
                baseKick = fisica.mapa.playerPhysics.kickStrength;
            } else {
                const invMassBall = Number.isFinite(ball.invMass) ? ball.invMass : 1.2;
                baseKick = 5 * invMassBall * escalaActual;
            }
            const fuerza = esPowerShot
                ? baseKick * ajustes.potenciaFuerza
                : baseKick * (1 + clamp(ratioParcial, 0, 1) * 0.18);

            const pelotaAntes = { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy };
            ball.vx = nx * fuerza + (player.vx || 0) * (esPowerShot ? 0.24 : 0.18);
            ball.vy = ny * fuerza + (player.vy || 0) * (esPowerShot ? 0.24 : 0.18);

            if (fisica.waitingForKickOff) {
                fisica.waitingForKickOff = false;
                fisica.timerStarted = true;
            }

            fisica.lastTouch = player.id;
            fisica.lastTouchSuperKick = !!esPowerShot;
            if (esPowerShot) {
                fisica.lastPowerImpact = {
                    id: Date.now() + Math.random(),
                    x: ball.x,
                    y: ball.y
                };
                powerActiveTicks = POWER_ACTIVE_GLOW_TICKS;
                powerShooterId = player.id;
            }

            if (Array.isArray(fisica.touchEvents)) {
                fisica.touchEvents.push({
                    player,
                    fuePatada: true,
                    superTiro: !!esPowerShot,
                    pelotaAntes,
                    pelotaDespues: { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy }
                });
            }

            lastTouchPlayerId = player.id;
            if (player.equipo === 'red' || player.equipo === 'blue') lastTouchTeam = player.equipo;
            player.pateando = false;
            chargeTicks = 0;
            chargePlayerId = null;
            chargeReadyTicks = 0;

            let nuevaComba = 0;
            if (mecanicas.comba) {
                nuevaComba = calcularComba(player, ball, input, esPowerShot, ajustes.efectoIntensidad);
                spin = Math.abs(nuevaComba) > 0.05 ? nuevaComba : 0;
            }

            const field = (fisica.mapa && fisica.mapa.field) || fisica.field;
            if (!practica && mecanicas.offside && !parada && field && (player.equipo === 'red' || player.equipo === 'blue')) {
                const adelantados = evaluarJugadoresEnOffside(player, ball, fisica.players || [], field);
                if (adelantados.length > 0) {
                    pendingOffside = { equipo: player.equipo, ids: new Set(adelantados), tick: tickActual };
                } else {
                    pendingOffside = null;
                }
            }

            return { esPowerShot, spin: nuevaComba };
        }

        function procesarTick({ fisica, inputsObj, fase, practica, msTick = 1000 / 60, tickActual = 0 }) {
            const eventos = [];
            if (!fisica || !fisica.ball) return { eventos };

            if (banner) {
                banner.edadMs += msTick;
                if (banner.edadMs >= BANNER_DURATION_MS) banner = null;
            }
            if (foulCooldown > 0) foulCooldown -= 1;
            if (powerActiveTicks > 0) powerActiveTicks -= 1;
            if (chargeReadyTicks > 0) chargeReadyTicks -= 1;

            if (fase === 'GOL' || fase === 'REPETICION') {
                return { eventos };
            }

            const ball = fisica.ball;
            const players = fisica.players || [];
            const field = (fisica.mapa && fisica.mapa.field) || fisica.field;
            const goalTop = (fisica.mapa && fisica.mapa.goalTop) || fisica.goalTop;
            const goalBottom = (fisica.mapa && fisica.mapa.goalBottom) || fisica.goalBottom;

            if (fisica.waitingForKickOff) {
                parada = null;
                pendingOffside = null;
            }

            // 1. Procesar toques y patadas registrados en este tick por la física base
            let tocadoPorEquipoParada = false;
            const touchEvents = Array.isArray(fisica.touchEvents) ? fisica.touchEvents : [];
            for (let i = 0; i < touchEvents.length; i += 1) {
                const ev = touchEvents[i];
                const p = ev && ev.player;
                if (!p) continue;

                // Verificar Offside si el jugador adelantado interviene en la jugada
                if (!practica && mecanicas.offside && pendingOffside && !parada && !fisica.waitingForKickOff) {
                    if (p.equipo === pendingOffside.equipo && pendingOffside.ids.has(p.id)) {
                        const rival = p.equipo === 'red' ? 'blue' : 'red';
                        iniciarParada({
                            tipo: 'OFFSIDE',
                            etiqueta: 'OFFSIDE',
                            equipo: rival,
                            x: clamp(p.x, field.left + 28, field.right - 28),
                            y: clamp(p.y, field.top + 28, field.bottom - 28)
                        }, fisica);
                        eventos.push({ tipo: 'offside', equipo: rival, infractorId: p.id });
                        break;
                    } else if (p.equipo && p.equipo !== pendingOffside.equipo) {
                        pendingOffside = null;
                    }
                }

                if (p.equipo === 'red' || p.equipo === 'blue') {
                    lastTouchTeam = p.equipo;
                    lastTouchPlayerId = p.id;
                    const inpP = inputsObj ? inputsObj[p.id] : null;
                    const estaCargandoEnParada = !!(parada && p.equipo === parada.equipo && inpP && inpP.kick && mecanicas.powerShot);
                    if (parada && p.equipo === parada.equipo && !estaCargandoEnParada) {
                        tocadoPorEquipoParada = true;
                    }
                }

                if (ev.fuePatada) {
                    const inp = inputsObj ? inputsObj[p.id] : null;
                    const estabaCargado = chargePlayerId === p.id && (chargeTicks >= powerThresholdTicks || chargeReadyTicks > 0);
                    if (mecanicas.powerShot && estabaCargado) {
                        ejecutarPatadaEspecial(p, fisica, inp, { esPowerShot: true, practica, tickActual });
                        eventos.push({ tipo: 'powershot', jugadorId: p.id });
                    } else if (mecanicas.comba) {
                        const nuevaComba = calcularComba(p, ball, inp, false, ajustes.efectoIntensidad);
                        if (Math.abs(nuevaComba) > 0.05) {
                            spin = nuevaComba;
                            eventos.push({ tipo: 'comba', jugadorId: p.id, spin });
                        } else {
                            spin *= 0.35;
                        }
                    }

                    // Evaluar offside para compañeros adelantados al salir el pase
                    if (!practica && mecanicas.offside && !parada && !fisica.waitingForKickOff && (p.equipo === 'red' || p.equipo === 'blue')) {
                        const adelantados = evaluarJugadoresEnOffside(p, ball, players, field);
                        if (adelantados.length > 0) {
                            pendingOffside = { equipo: p.equipo, ids: new Set(adelantados), tick: tickActual };
                        } else {
                            pendingOffside = null;
                        }
                    }
                } else {
                    // Toque con el cuerpo sin patear: amortigua la rosca previa
                    spin *= 0.35;
                }
            }

            // 2. PowerShot + patada con Comba: alcance normal de patada (sin patear de lejos) con pequeño margen de conducción
            if (mecanicas.powerShot) {
                let alguienCargando = false;
                let disparoRealizado = false;
                const escalaActual = escalaDe(fisica);
                const rangoCarga = POWER_CHARGE_REACH * escalaActual;
                const rangoDisparoNormal = POWER_NORMAL_KICK_REACH * escalaActual;
                const rangoDisparoCargado = POWER_RELEASE_REACH * escalaActual;
                const rangoVisualArmado = (POWER_CHARGE_REACH + 6) * escalaActual;

                for (let i = 0; i < players.length; i += 1) {
                    const p = players[i];
                    const inp = inputsObj ? inputsObj[p.id] : null;
                    const kickHeld = !!(inp && (inp.kick || inp.kickPressed));
                    const wasHeld = !!prevKickHeld.get(p.id);
                    prevKickHeld.set(p.id, kickHeld);

                    if (disparoRealizado) continue;
                    const dist = Math.hypot(ball.x - p.x, ball.y - p.y);
                    const habilitado = puedePatearJugador(p, fisica);
                    const esCargador = chargePlayerId === p.id && (chargeTicks > 0 || chargeReadyTicks > 0);
                    const rangoDisparo = esCargador ? rangoDisparoCargado : rangoDisparoNormal;

                    if (!kickHeld && wasHeld && habilitado && dist <= p.r + ball.r + rangoDisparo) {
                        const esPower = esCargador && (chargeTicks >= powerThresholdTicks || chargeReadyTicks > 0);
                        const ratioParcial = esCargador ? calcularChargeRatio(chargeTicks) : 0;
                        const resPatada = ejecutarPatadaEspecial(p, fisica, inp, {
                            esPowerShot: esPower,
                            ratioParcial,
                            practica,
                            tickActual
                        });
                        if (parada && p.equipo === parada.equipo) tocadoPorEquipoParada = true;
                        eventos.push({
                            tipo: esPower ? 'powershot' : 'patada',
                            jugadorId: p.id,
                            spin: resPatada.spin
                        });
                        disparoRealizado = true;
                    } else if (!alguienCargando && kickHeld && habilitado && dist <= p.r + ball.r + rangoCarga) {
                        if (chargePlayerId !== p.id) {
                            chargePlayerId = p.id;
                            chargeTicks = 1;
                        } else {
                            chargeTicks = Math.min(powerMaxTicks, chargeTicks + 1);
                        }
                        if (chargeTicks >= powerThresholdTicks) {
                            chargeReadyTicks = POWER_GRACE_TICKS;
                        }
                        // Solo indica patada armada en el jugador: NO frena ni altera la pelota antes de disparar
                        p.pateando = true;
                        alguienCargando = true;
                    } else if (kickHeld && habilitado && dist <= p.r + ball.r + rangoVisualArmado) {
                        p.pateando = true;
                    }
                }
                if (!alguienCargando && chargeTicks > 0) {
                    chargeTicks = Math.max(0, chargeTicks - 3);
                    if (chargeTicks === 0 && chargeReadyTicks <= 0) chargePlayerId = null;
                }
            }

            // 3. Gestión de pelota parada (Lateral / Córner / Saque de arco / Offside / Tiro libre / Penal)
            if (parada) {
                if (tocadoPorEquipoParada) {
                    parada = null;
                } else {
                    const cargandoEnParada = !!(chargePlayerId && chargeTicks > 0);
                    // Verificar contacto físico cercano del equipo ejecutante (si no está cargando PowerShot)
                    let ejecutado = false;
                    if (!cargandoEnParada) {
                        for (let i = 0; i < players.length; i += 1) {
                            const p = players[i];
                            if (p.equipo !== parada.equipo) continue;
                            const dist = Math.hypot(ball.x - p.x, ball.y - p.y);
                            if (dist <= p.r + ball.r + 2.5 && Math.hypot(ball.vx, ball.vy) > 0.35) {
                                ejecutado = true;
                                break;
                            }
                        }
                    }
                    if (ejecutado) {
                        parada = null;
                    } else {
                        parada.ticksRestantes -= 1;
                        if (parada.ticksRestantes <= 0) {
                            parada = null;
                        } else {
                            ball.x = parada.x;
                            ball.y = parada.y;
                            ball.vx = 0;
                            ball.vy = 0;
                            repelerRivales(fisica);
                            return { eventos };
                        }
                    }
                }
            }

            // 4. Comba / Efecto Magnus durante el vuelo de la pelota (conserva rapidez, curva la trayectoria)
            if (mecanicas.comba && Math.abs(spin) > 0.02) {
                const escalaActual = escalaDe(fisica);
                const speed = Math.hypot(ball.vx, ball.vy);
                if (speed > 0.85 * escalaActual) {
                    const perpX = -ball.vy / speed;
                    const perpY = ball.vx / speed;
                    const fuerza = spin * Math.min(speed, 11.5 * escalaActual) * 0.026;
                    const nVx = ball.vx + perpX * fuerza;
                    const nVy = ball.vy + perpY * fuerza;
                    const nSpeed = Math.hypot(nVx, nVy) || 1;
                    const factor = speed / nSpeed;
                    ball.vx = nVx * factor;
                    ball.vy = nVy * factor;
                    spin *= 0.986;
                } else {
                    spin *= 0.85;
                }
                if (Math.abs(spin) < 0.02) spin = 0;
            }

            // 5. Reglas de cancha Real Soccer / Futsal Bot (solo en partido real y fuera de saque inicial)
            if (!practica && !fisica.waitingForKickOff && mecanicas.realSoccer && field) {
                const fuera = detectarFueraDeCampo(ball, field, goalTop, goalBottom, lastTouchTeam);
                if (fuera) {
                    iniciarParada(fuera, fisica);
                    eventos.push({ tipo: 'parada', subtipo: fuera.tipo, equipo: fuera.equipo, etiqueta: fuera.etiqueta });
                    return { eventos };
                }
            }

            // 6. Detección de faltas por embestida fuerte lejos de la pelota (solo partido real)
            if (!practica && mecanicas.faltas && foulCooldown === 0 && players.length >= 2 && field) {
                for (let i = 0; i < players.length; i += 1) {
                    const a = players[i];
                    if (a.equipo !== 'red' && a.equipo !== 'blue') continue;
                    for (let j = i + 1; j < players.length; j += 1) {
                        const b = players[j];
                        if (!b.equipo || b.equipo === a.equipo) continue;
                        const dx = b.x - a.x;
                        const dy = b.y - a.y;
                        const dist = Math.hypot(dx, dy);
                        if (dist > a.r + b.r + 2.5) continue;

                        const relVx = a.vx - b.vx;
                        const relVy = a.vy - b.vy;
                        const relSpeed = Math.hypot(relVx, relVy);
                        if (relSpeed < 4.1 * escalaDe(fisica)) continue;

                        const speedA = Math.hypot(a.vx, a.vy);
                        const speedB = Math.hypot(b.vx, b.vy);
                        const agresor = speedA >= speedB ? a : b;
                        const victima = agresor === a ? b : a;
                        const distPelota = Math.hypot(ball.x - agresor.x, ball.y - agresor.y);
                        if (distPelota <= (agresor.r + ball.r) * 3.1) continue;

                        const enPenal = estaEnAreaPenal(victima.x, victima.y, agresor.equipo, field);
                        const fieldW = field.right - field.left;
                        const cy = (field.top + field.bottom) * 0.5;
                        const spotX = enPenal
                            ? (agresor.equipo === 'red' ? field.left + Math.min(138, fieldW * 0.14) : field.right - Math.min(138, fieldW * 0.14))
                            : clamp(victima.x, field.left + 26, field.right - 26);
                        const spotY = enPenal ? cy : clamp(victima.y, field.top + 26, field.bottom - 26);

                        foulCooldown = FOUL_COOLDOWN_TICKS;
                        iniciarParada({
                            tipo: enPenal ? 'PENAL' : 'TIRO_LIBRE',
                            etiqueta: enPenal ? '¡PENAL!' : 'FALTA · TIRO LIBRE',
                            equipo: victima.equipo,
                            x: spotX,
                            y: spotY
                        }, fisica);
                        eventos.push({
                            tipo: enPenal ? 'penal' : 'falta',
                            equipo: victima.equipo,
                            infractorId: agresor.id
                        });
                        return { eventos };
                    }
                }
            }

            return { eventos };
        }

        function obtenerEstadoCompacto() {
            const chargeRatio = calcularChargeRatio(chargeTicks);
            const powerAct = powerActiveTicks > 0 ? 1 : 0;
            const spinVal = Math.round(clamp(spin, -2.7, 2.7) * 100) / 100;
            const p = parada;
            const b = banner;
            return [
                Math.round(chargeRatio * 100) / 100,
                powerAct,
                spinVal,
                p ? p.tipo : null,
                p ? p.equipo : null,
                p ? Math.round(p.x) : 0,
                p ? Math.round(p.y) : 0,
                p ? Math.round(p.r) : 0,
                b ? b.texto : null,
                b ? Math.round(b.edadMs) : 0
            ];
        }

        return {
            mecanicas,
            ajustes,
            prepararInputsParaFisica,
            procesarTick,
            limpiarTodoParaSaque,
            obtenerEstadoCompacto,
            get paradaActual() { return parada; },
            get spinActual() { return spin; },
            get chargeRatioActual() { return calcularChargeRatio(chargeTicks); },
            get powerActiveActual() { return powerActiveTicks > 0; }
        };
    }

    const ReglasEspeciales = {
        POWER_NORMAL_KICK_REACH,
        POWER_CHARGE_REACH,
        POWER_RELEASE_REACH,
        POWER_DELAY_TICKS,
        POWER_THRESHOLD_TICKS,
        POWER_MAX_TICKS,
        SET_PIECE_TIMEOUT_TICKS,
        AJUSTES_TIRO_LIMITES,
        normalizarAjustesTiro,
        DEFINICIONES_ESTADIOS_ESPECIALES,
        construirEstadiosEspeciales,
        esEstadioEspecialId,
        obtenerMecanicasEstadio,
        detectarFueraDeCampo,
        evaluarJugadoresEnOffside,
        calcularComba,
        crearMotorReglasEspeciales
    };

    global.ReglasEspecialesOnline = ReglasEspeciales;
    if (isNode) module.exports = ReglasEspeciales;
})(typeof globalThis !== 'undefined' ? globalThis : this);
