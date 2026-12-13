/**
 * layout-lobby.js
 *
 * Lógica pura para:
 * 1) Detectar cuándo el lobby debe usar la distribución móvil (horizontal o vertical).
 * 2) Compactar progresivamente Configuraciones -> Estadio -> Dorsal en botones
 *    desplegables cuando se hace zoom o falta altura vertical en escritorio.
 * 3) Calcular la posición de los popovers laterales sin recortes fuera de pantalla.
 */
(function (global) {
    function esModoMovilLobby({ viewportWidth = 1440, viewportHeight = 900 } = {}) {
        const vw = Math.max(0, Number(viewportWidth) || 0);
        const vh = Math.max(0, Number(viewportHeight) || 0);
        if (vw <= 0 || vh <= 0) return false;
        return vw <= 640 || (vw <= 940 && vh <= 540);
    }

    function debeCompactarConfigLobby({
        alturaDisponible = 0,
        alturaOtros = 0,
        alturaConfig = 184,
        configRecortada = false,
        yaCompacto = false,
        margenHisteresis = 18
    } = {}) {
        const disp = Math.max(0, Number(alturaDisponible) || 0);
        const otros = Math.max(0, Number(alturaOtros) || 0);
        const cfg = Math.max(0, Number(alturaConfig) || 0);
        const hist = Math.max(0, Number(margenHisteresis) || 0);
        const totalNecesario = otros + cfg;

        if (!yaCompacto) {
            return Boolean(configRecortada) || totalNecesario > disp;
        }
        return totalNecesario > Math.max(0, disp - hist);
    }

    /**
     * Decide de forma progresiva (con histéresis) qué tarjetas del panel lateral
     * de escritorio deben compactarse en botón: primero Configuraciones, luego
     * Estadio y por último Dorsal.
     */
    function calcularCompactacionSidebarLobby({
        alturaDisponible = 0,
        alturaFijos = 0,
        alturaConfig = 184,
        alturaEstadio = 132,
        alturaDorsal = 68,
        alturaBtnCompacto = 42,
        recortado = {},
        estadoActual = {},
        margenHisteresis = 18
    } = {}) {
        const disp = Math.max(0, Number(alturaDisponible) || 0);
        const fijos = Math.max(0, Number(alturaFijos) || 0);
        const cfg = Math.max(0, Number(alturaConfig) || 0);
        const est = Math.max(0, Number(alturaEstadio) || 0);
        const dor = Math.max(0, Number(alturaDorsal) || 0);
        const btn = Math.max(28, Number(alturaBtnCompacto) || 42);
        const hist = Math.max(0, Number(margenHisteresis) || 0);

        const prevCfg = Boolean(estadoActual && estadoActual.config);
        const prevEst = Boolean(estadoActual && estadoActual.estadio);
        const prevDor = Boolean(estadoActual && estadoActual.dorsal);

        const recCfg = Boolean(recortado && recortado.config);
        const recEst = Boolean(recortado && recortado.estadio);
        const recDor = Boolean(recortado && recortado.dorsal);

        // 1) ¿Entran los 3 expandidos?
        const totalTodo = fijos + cfg + est + dor;
        const umbralCfg = prevCfg ? Math.max(0, disp - hist) : disp;
        const config = recCfg || recEst || recDor || totalTodo > umbralCfg;

        // 2) Con config (compacta o no), ¿entra Estadio expandido junto a Dorsal?
        const altoCfgEfectivo = config ? btn : cfg;
        const totalConEst = fijos + altoCfgEfectivo + est + dor;
        const umbralEst = prevEst ? Math.max(0, disp - hist) : disp;
        const estadio = config && (recEst || recDor || totalConEst > umbralEst);

        // 3) Con config y estadio (compactos o no), ¿entra Dorsal expandido?
        const altoEstEfectivo = estadio ? btn : est;
        const totalConDor = fijos + altoCfgEfectivo + altoEstEfectivo + dor;
        const umbralDor = prevDor ? Math.max(0, disp - hist) : disp;
        const dorsal = estadio && (recDor || totalConDor > umbralDor);

        return { config, estadio, dorsal };
    }

    function calcularPosicionPopoverConfig({
        btnRect = null,
        panelRect = null,
        popoverWidth = 316,
        popoverHeight = 240,
        viewportWidth = 1280,
        viewportHeight = 720,
        margen = 12
    } = {}) {
        const vw = Math.max(240, Number(viewportWidth) || 1280);
        const vh = Math.max(200, Number(viewportHeight) || 720);
        const m = Math.max(4, Number(margen) || 12);
        const w = Math.min(Math.max(220, Number(popoverWidth) || 316), Math.max(220, vw - m * 2));
        const h = Math.min(Math.max(120, Number(popoverHeight) || 240), Math.max(120, vh - m * 2));

        const hayEspacioIzq = Boolean(panelRect && (panelRect.left - m >= w + 12));
        const hayEspacioDer = Boolean(panelRect && (vw - panelRect.right - m >= w + 12));

        let left;
        let top;
        if (hayEspacioIzq) {
            left = panelRect.left - w - 12;
            top = btnRect ? btnRect.top : panelRect.top;
        } else if (hayEspacioDer) {
            left = panelRect.right + 12;
            top = btnRect ? btnRect.top : panelRect.top;
        } else {
            left = (vw - w) / 2;
            top = btnRect ? (btnRect.bottom + 8) : ((vh - h) / 2);
        }

        left = Math.max(m, Math.min(vw - w - m, left));
        top = Math.max(m, Math.min(vh - h - m, top));

        return {
            left: Math.round(left),
            top: Math.round(top),
            width: Math.round(w)
        };
    }

    /**
     * Calcula la distribución vertical móvil de los botones de Play/Práctica:
     * - Admin fuera de partido: PLAY arriba, PRÁCTICA abajo.
     * - No admin fuera de práctica: PRÁCTICA ocupa todo el bloque (play + práctica).
     * - En media práctica (participando): PRÁCTICA arriba (volver a cancha) y SALIR DE PRÁCTICA abajo
     *   (si es admin, PLAY queda junto a PRÁCTICA arriba o accesible sin perder control).
     * - En partido real: JUGAR arriba; admin tiene PAUSAR/REANUDAR + DETENER abajo.
     */
    function calcularBotonesPlayMovil({
        admin = false,
        enPartidoReal = false,
        enPractica = false,
        enMiPractica = false,
        pausado = false
    } = {}) {
        if (enPartidoReal) {
            return {
                modo: admin ? 'partido-admin' : 'partido-jugador',
                jugarVisible: true,
                jugarTexto: 'JUGAR',
                playVisible: Boolean(admin),
                playTexto: pausado ? 'REANUDAR' : 'PAUSAR',
                practicaVisible: Boolean(admin),
                practicaTexto: 'DETENER',
                practicaSalida: true
            };
        }
        if (enPractica && enMiPractica) {
            return {
                modo: admin ? 'en-practica-admin' : 'en-practica-jugador',
                jugarVisible: true,
                jugarTexto: 'PRÁCTICA',
                playVisible: Boolean(admin),
                playTexto: 'PLAY',
                practicaVisible: true,
                practicaTexto: 'SALIR DE PRÁCTICA',
                practicaSalida: true
            };
        }
        if (admin) {
            return {
                modo: 'lobby-admin',
                jugarVisible: false,
                jugarTexto: 'JUGAR',
                playVisible: true,
                playTexto: 'PLAY',
                practicaVisible: true,
                practicaTexto: 'PRÁCTICA',
                practicaSalida: false
            };
        }
        return {
            modo: 'lobby-jugador',
            jugarVisible: false,
            jugarTexto: 'JUGAR',
            playVisible: false,
            playTexto: 'PLAY',
            practicaVisible: true,
            practicaTexto: 'PRÁCTICA',
            practicaSalida: false
        };
    }

    const LayoutLobbyOnline = {
        esModoMovilLobby,
        debeCompactarConfigLobby,
        calcularCompactacionSidebarLobby,
        calcularPosicionPopoverConfig,
        calcularBotonesPlayMovil
    };

    global.LayoutLobbyOnline = LayoutLobbyOnline;
    if (typeof module !== 'undefined' && module.exports) module.exports = LayoutLobbyOnline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
