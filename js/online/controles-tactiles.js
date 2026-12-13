/**
 * controles-tactiles.js
 *
 * Lógica pura para los controles táctiles móviles:
 * - Configuración persistible (modo joystick/dpad, escala, opacidad, zurdo, posiciones %).
 * - Conversión de vector analógico (dx, dy) a bits direccionales HaxBall (1/2/4/8).
 * - Clamping seguro de posiciones arrastrables en el editor táctil.
 */
(function (global) {
    const STORAGE_KEY = 'lachaula_touch_controls_v1';

    const DEFAULT_CONFIG = Object.freeze({
        activo: true,
        modo: 'joystick', // 'joystick' | 'dpad'
        escala: 1.0,      // 0.75 .. 1.4
        opacidad: 0.72,   // 0.30 .. 1.0
        zurdo: false,
        posMov: { x: 14, y: 76 },   // porcentaje del viewport
        posKick: { x: 86, y: 76 }   // porcentaje del viewport
    });

    function clamp(v, min, max) {
        const n = Number(v);
        if (!Number.isFinite(n)) return min;
        return Math.min(max, Math.max(min, n));
    }

    function normalizarPosicion(pos, fallback) {
        const p = pos && typeof pos === 'object' ? pos : fallback;
        return {
            x: Math.round(clamp(p.x, 6, 94) * 10) / 10,
            y: Math.round(clamp(p.y, 18, 90) * 10) / 10
        };
    }

    function normalizarConfigTactil(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const modo = src.modo === 'dpad' ? 'dpad' : 'joystick';
        const activo = src.activo === undefined ? DEFAULT_CONFIG.activo : Boolean(src.activo);
        const zurdo = Boolean(src.zurdo);
        const escala = Math.round(clamp(src.escala === undefined ? DEFAULT_CONFIG.escala : src.escala, 0.75, 1.4) * 100) / 100;
        const opacidad = Math.round(clamp(src.opacidad === undefined ? DEFAULT_CONFIG.opacidad : src.opacidad, 0.3, 1.0) * 100) / 100;
        const posMov = normalizarPosicion(src.posMov, DEFAULT_CONFIG.posMov);
        const posKick = normalizarPosicion(src.posKick, DEFAULT_CONFIG.posKick);
        return { activo, modo, escala, opacidad, zurdo, posMov, posKick };
    }

    function invertirLadosConfig(cfg) {
        const base = normalizarConfigTactil(cfg);
        return {
            ...base,
            zurdo: !base.zurdo,
            posMov: normalizarPosicion({ x: 100 - base.posMov.x, y: base.posMov.y }, DEFAULT_CONFIG.posMov),
            posKick: normalizarPosicion({ x: 100 - base.posKick.x, y: base.posKick.y }, DEFAULT_CONFIG.posKick)
        };
    }

    /**
     * Convierte el desplazamiento relativo del pulgar (dx, dy) respecto al centro
     * del joystick de radio R en bits direccionales (Up=1, Down=2, Left=4, Right=8)
     * más el vector recortado (nx, ny) para dibujar el stick.
     */
    function vectorJoystickABits(dx, dy, radio = 54, zonaMuerta = 0.22) {
        const r = Math.max(16, Number(radio) || 54);
        const dead = clamp(zonaMuerta, 0.05, 0.6);
        const x = Number(dx) || 0;
        const y = Number(dy) || 0;
        const dist = Math.hypot(x, y);
        if (dist <= 0.0001) {
            return { bits: 0, stickX: 0, stickY: 0, magnitud: 0 };
        }
        const clampedDist = Math.min(r, dist);
        const stickX = (x / dist) * clampedDist;
        const stickY = (y / dist) * clampedDist;
        const mag = clampedDist / r;
        if (mag < dead) {
            return { bits: 0, stickX, stickY, magnitud: mag };
        }

        // Ángulo en radianes (-PI .. PI), 8 sectores de 45° (±22.5° alrededor de cardinales y diagonales)
        const ang = Math.atan2(y, x); // 0 = derecha, PI/2 = abajo, -PI/2 = arriba
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const umbralEje = Math.sin(Math.PI / 8); // ~0.3827 -> 8 direcciones simétricas

        let bits = 0;
        if (sin < -umbralEje) bits |= 1; // Arriba
        if (sin > umbralEje) bits |= 2;  // Abajo
        if (cos < -umbralEje) bits |= 4; // Izquierda
        if (cos > umbralEje) bits |= 8;  // Derecha

        return { bits, stickX, stickY, magnitud: mag };
    }

    function cargarConfigTactil(storage) {
        try {
            const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
            if (!st) return normalizarConfigTactil(DEFAULT_CONFIG);
            const raw = st.getItem(STORAGE_KEY);
            if (!raw) return normalizarConfigTactil(DEFAULT_CONFIG);
            return normalizarConfigTactil(JSON.parse(raw));
        } catch {
            return normalizarConfigTactil(DEFAULT_CONFIG);
        }
    }

    function guardarConfigTactil(cfg, storage) {
        const normalizada = normalizarConfigTactil(cfg);
        try {
            const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
            if (st) st.setItem(STORAGE_KEY, JSON.stringify(normalizada));
        } catch {
            // Sin cuota o almacenamiento deshabilitado
        }
        return normalizada;
    }

    const ControlesTactilesOnline = {
        STORAGE_KEY,
        DEFAULT_CONFIG,
        normalizarConfigTactil,
        invertirLadosConfig,
        vectorJoystickABits,
        cargarConfigTactil,
        guardarConfigTactil
    };

    global.ControlesTactilesOnline = ControlesTactilesOnline;
    if (typeof module !== 'undefined' && module.exports) module.exports = ControlesTactilesOnline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
