/**
 * chat-estado.js
 *
 * Máquina de estados pura para el chat plegable de la sala online:
 * apertura/plegado manual vs atajo Enter, contador de mensajes sin leer
 * y aviso de recomendaciones de estadio pendientes.
 */
(function (global) {
    function crearEstadoChat() {
        return {
            abierto: false,
            porAtajo: false,
            sinLeer: 0,
            tieneRecomendacion: false
        };
    }

    function reiniciarEstadoChat(estado) {
        const target = estado || crearEstadoChat();
        target.abierto = false;
        target.porAtajo = false;
        target.sinLeer = 0;
        target.tieneRecomendacion = false;
        return target;
    }

    function abrirChat(estado, opciones = {}) {
        const target = estado || crearEstadoChat();
        const porAtajo = !!(opciones && opciones.porAtajo);
        if (!target.abierto) {
            target.abierto = true;
            target.porAtajo = porAtajo;
        } else if (!porAtajo) {
            // Si el usuario interactúa manualmente, el chat queda fijado abierto.
            target.porAtajo = false;
        }
        target.sinLeer = 0;
        return target;
    }

    function cerrarChat(estado) {
        const target = estado || crearEstadoChat();
        target.abierto = false;
        target.porAtajo = false;
        return target;
    }

    function alternarChat(estado) {
        const target = estado || crearEstadoChat();
        if (target.abierto) return cerrarChat(target);
        return abrirChat(target, { porAtajo: false });
    }

    function registrarMensajeChat(estado, opciones = {}) {
        const target = estado || crearEstadoChat();
        const propio = !!(opciones && opciones.propio);
        const sistema = !!(opciones && opciones.sistema);
        if (!target.abierto && !propio && !sistema) {
            target.sinLeer = Math.min(99, (target.sinLeer || 0) + 1);
        }
        return target;
    }

    function actualizarRecomendacionesChat(estado, cantidadVisibles) {
        const target = estado || crearEstadoChat();
        target.tieneRecomendacion = Number(cantidadVisibles) > 0;
        return target;
    }

    function alEnviarMensajeChat(estado) {
        const target = estado || crearEstadoChat();
        if (target.abierto && target.porAtajo) {
            return cerrarChat(target);
        }
        return target;
    }

    function alPresionarEscapeEnChat(estado) {
        const target = estado || crearEstadoChat();
        if (target.abierto && target.porAtajo) {
            cerrarChat(target);
            return true;
        }
        return false;
    }

    function formatearSinLeer(cantidad) {
        const n = Math.max(0, Math.floor(Number(cantidad) || 0));
        if (n <= 0) return '';
        if (n > 9) return '9+';
        return String(n);
    }

    const ChatEstadoOnline = {
        crearEstadoChat,
        reiniciarEstadoChat,
        abrirChat,
        cerrarChat,
        alternarChat,
        registrarMensajeChat,
        actualizarRecomendacionesChat,
        alEnviarMensajeChat,
        alPresionarEscapeEnChat,
        formatearSinLeer
    };

    global.ChatEstadoOnline = ChatEstadoOnline;
    if (typeof module !== 'undefined' && module.exports) module.exports = ChatEstadoOnline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
