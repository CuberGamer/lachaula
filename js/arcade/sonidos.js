/**
 * sonidos.js
 *
 * Efectos de sonido cortos de la interfaz y del partido.
 * Cada efecto es un archivo en sonidos/ que se reproduce con new Audio().
 * Para cambiar un sonido alcanza con reemplazar el archivo (o cambiar el
 * nombre en ARCHIVOS, por ejemplo a un .mp3).
 * Respeta el volumen de "Efectos" y "Silenciar todo" de Configuración.
 */
(function (global) {
    // Relativa a este archivo (js/arcade/sonidos.js): anda con servidor y abriendo el juego como archivo.
    const script = global.document && global.document.currentScript;
    const RUTA = script ? new URL('../../sonidos/', script.src).href : '/sonidos/';
    const ARCHIVOS = {
        mover: 'mover.wav',
        confirmar: 'confirmar.wav',
        elegir: 'elegir.wav',
        atras: 'atras.wav',
        ficha: 'ficha.wav',
        start: 'start.wav',
        patada: 'patada.wav',
        gol: 'gol.wav',
        silbato: 'silbato.wav',
        error: 'error.wav'
    };
    const MAX_SIMULTANEOS = 4;
    const reproductores = {};
    let volumenForzado = null;

    let ajustesCache = null;
    let ajustesRawCache = null;

    function leerAjustes() {
        try {
            const raw = global.localStorage.getItem('lachaula_settings') || '{}';
            if (ajustesCache && raw === ajustesRawCache) return ajustesCache;
            ajustesRawCache = raw;
            ajustesCache = JSON.parse(raw) || {};
            return ajustesCache;
        } catch (error) {
            return {};
        }
    }

    function invalidarAjustesCache() {
        ajustesCache = null;
        ajustesRawCache = null;
    }

    if (global.addEventListener) {
        global.addEventListener('storage', evento => {
            if (!evento || evento.key === 'lachaula_settings') invalidarAjustesCache();
        });
    }

    function volumen() {
        if (volumenForzado !== null) return volumenForzado;
        const ajustes = leerAjustes();
        if (ajustes.mute === true || ajustes.mute === 'true') return 0;
        const valor = Number.parseFloat(ajustes.effects);
        if (Number.isNaN(valor)) return 0.8;
        return Math.max(0, Math.min(1, valor > 1 ? valor / 100 : valor));
    }

    function crearAudio(nombre) {
        const audio = new Audio(RUTA + ARCHIVOS[nombre]);
        audio.preload = 'auto';
        return audio;
    }

    function reproducir(nombre) {
        if (!ARCHIVOS[nombre]) return;
        const vol = volumen();
        if (vol <= 0) return;
        const lista = reproductores[nombre] || (reproductores[nombre] = [crearAudio(nombre)]);
        // Un pequeño grupo de reproductores permite que el mismo sonido se superponga.
        let audio = lista.find(item => item.paused || item.ended);
        if (!audio && lista.length < MAX_SIMULTANEOS) {
            audio = crearAudio(nombre);
            lista.push(audio);
        }
        audio = audio || lista[0];
        audio.volume = vol;
        try {
            audio.currentTime = 0;
        } catch (error) {
            // Algunos navegadores no permiten mover el cursor antes de cargar metadatos.
        }
        const promesa = audio.play();
        if (promesa && typeof promesa.catch === 'function') promesa.catch(() => {});
    }

    function precargar() {
        Object.keys(ARCHIVOS).forEach(nombre => {
            if (!reproductores[nombre]) reproductores[nombre] = [crearAudio(nombre)];
        });
    }

    /** Solo para la pantalla de Configuración: probar el volumen sin guardar. */
    function setVolumenTemporal(valor) {
        volumenForzado = valor === null ? null : Math.max(0, Math.min(1, Number(valor) || 0));
    }

    global.Sonidos = { reproducir, precargar, setVolumenTemporal };
    if (global.document && global.document.readyState !== 'loading') precargar();
    else if (global.document) global.document.addEventListener('DOMContentLoaded', precargar);
})(typeof globalThis !== 'undefined' ? globalThis : this);
