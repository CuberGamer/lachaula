/**
 * cliente.js (online)
 *
 * Toda la experiencia online en una sola página (como HaxBall), así la
 * conexión con el servidor no se corta al pasar de la lista de salas al
 * partido:
 *   1. Lista de salas: elegir nombre, crear sala o entrar a una.
 *   2. Sala: panel con Rojo / Espectadores / Azul. El admin arrastra (o usa
 *      las flechas) para elegir de qué lado juega cada uno, cambia la cancha
 *      y las reglas, y arranca el partido.
 *   3. Partido: el navegador manda las teclas y dibuja lo que manda el
 *      servidor, interpolando entre fotos para que se vea fluido.
 */
(function () {
    // Primero WebSocket (lo más rápido). Si un proxy en el medio no lo deja pasar
    // (pasa entrando por chaula.et20.edu.ar), tryAllTransports pasa a polling
    // en vez de reintentar WebSocket para siempre sin conectar nunca.
    const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
    const domCache = Object.create(null);
    const $ = id => {
        const cached = domCache[id];
        if (cached && cached.isConnected) return cached;
        const el = document.getElementById(id);
        if (el) domCache[id] = el;
        return el;
    };

    const CLAVE_NOMBRE = 'lachaula_nombre';
    const CLAVE_AVATAR = 'lachaula_avatar';
    const CLAVE_ZOOM = 'lachaula_zoom';
    const CLAVE_EXTRAPOLACION = 'lachaula_extrapolacion';
    const CLAVE_RESUMEN = 'lachaula_resumen';
    const MS_TICK = 1000 / 60;

    /*
     * Zoom y cámara (ver camara.js): 0 = automático (canchas chicas enteras,
     * canchas grandes 4v4+ siguen a tu jugador con minimapa estilo FIFA).
     */
    const NOMBRE_ZOOM = window.CamaraOnline ? window.CamaraOnline.NOMBRE_ZOOM : {
        0: 'Automático', 1: 'Estadio completo', 2: 'Zoom 2', 3: 'Zoom 3',
        4: 'Zoom 4', 5: 'Zoom 5', 6: 'Zoom 6', 7: 'Zoom 7 (máximo)'
    };
    // Extrapolación como en HaxBall: de 0 a 200 ms.
    const MAX_EXTRAPOLACION = 200;

    function leerNumeroGuardado(clave, porDefecto, minimo, maximo) {
        const valor = Number(localStorage.getItem(clave));
        if (localStorage.getItem(clave) === null || !Number.isFinite(valor)) return porDefecto;
        return Math.min(maximo, Math.max(minimo, Math.round(valor)));
    }
    const BITS_TECLA = {
        ArrowUp: 1, KeyW: 1,
        ArrowDown: 2, KeyS: 2,
        ArrowLeft: 4, KeyA: 4,
        ArrowRight: 8, KeyD: 8,
        Space: 16, KeyX: 16
    };
    const PRESETS_AVATAR = ['1', '7', '9', '10', '11', '⚽', '🔥', '👑', '⚡', '🦁'];
    const TIPOS_POWERUP = [
        { id: 'SUPER_KICK', btnId: 'puBtnSuperKick' },
        { id: 'BIG', btnId: 'puBtnBig' },
        { id: 'SPEED', btnId: 'puBtnSpeed' }
    ];

    const estado = {
        salaId: null,
        tuId: null,
        token: null,
        sala: null,
        claveOculta: true,
        mapaPreviewLocalId: null,
        recomendacionesDescartadas: new Set(),
        recIndice: 0,
        slotAnimTimeout: null,
        teclas: new Set(),
        bits: 0,
        panelVisible: true,
        tabActiva: 'sala',
        modalEstadiosAbierto: false,
        chat: window.ChatEstadoOnline ? window.ChatEstadoOnline.crearEstadoChat() : {
            abierto: false,
            porAtajo: false,
            sinLeer: 0,
            tieneRecomendacion: false
        },
        cartelTimeout: null,
        estadiosClubes: [],
        mapasBase: [],
        mapasHbs: [],
        mapasCustom: [],
        mapas: [],
        categoriaFiltro: 'Todos',
        busquedaMapa: '',
        archivoHbsNombre: '',
        clubObjetivoEquipo: 'red',
        clubLigaFiltro: 'Todas',
        clubBusqueda: '',
        ultimoDibujo: null,
        ultimoPreviewClave: '',
        ultimoPreviewMapaId: '',
        ruletaAnimacion: null,
        ultimoCanchaIdleClave: '',
        zoomNivel: 0,
        extrapolacion: 0,
        camara: null,
        avisoAjuste: null,
        enGameover: false,
        replay: null,
        p2p: {
            enSala: false,
            soyHost: false,
            hostId: null,
            pingMs: null,
            modo: 'server'
        },
        specReplay: {
            abierto: false,
            replegado: false,
            pausado: false,
            resultadoClave: '',
            goles: [],
            indice: 0,
            elapsedMs: 0,
            enCamaraLenta: false,
            camara: null,
            clips: new Map(),
            cargandoIndices: new Set(),
            idleClave: ''
        },
        lobbyVistaPostPartido: 'formacion',
        golesMenuAbierto: false,
        lobbyCompacto: { config: false, estadio: false, dorsal: false },
        lobbyPopoverActivo: null,
        lobbyAlturasInline: { config: 184, estadio: 132, dorsal: 68 },
        modoMovilLobby: false,
        mobileModalActivo: null,
        touchConfig: window.ControlesTactilesOnline
            ? window.ControlesTactilesOnline.cargarConfigTactil()
            : { activo: true, modo: 'joystick', escala: 1, opacidad: 0.72, zurdo: false, posMov: { x: 14, y: 76 }, posKick: { x: 86, y: 76 } },
        touchBits: 0,
        touchMoveBits: 0,
        touchKickBit: 0,
        puntosAnim: {
            claveVista: '',
            raf: 0,
            mvpTimer: 0,
            enCurso: false,
            mvpCelebrandoId: null,
            mvpCelebrandoHasta: 0
        },
        pendienteNuevoLider: null
    };
    estado.zoomNivel = leerNumeroGuardado(CLAVE_ZOOM, 0, 0, 7);
    estado.extrapolacion = leerNumeroGuardado(CLAVE_EXTRAPOLACION, 0, 0, MAX_EXTRAPOLACION);

    // Fotos del host/servidor ordenadas por tick y predicción de tu jugador (ver red.js).
    const linea = RedOnline.crearLinea();
    const prediccion = RedOnline.crearPrediccion(FisicaHaxball);

    const canvas = $('cancha');
    const dibujante = DibujoOnline.crearDibujante(canvas);
    const specReplayCanvas = $('specReplayCanvas');
    const dibujanteSpecReplay = specReplayCanvas ? DibujoOnline.crearDibujante(specReplayCanvas) : null;
    const preview = $('previewMapa');
    const dibujantePreview = DibujoOnline.crearDibujante(preview);

    /* ========================= */
    /* UTILIDADES                */
    /* ========================= */

    function sinTildesMayus(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toUpperCase();
    }

    function actualizarEstadoBody() {
        const panelAbierto = !!(estado.salaId && estado.panelVisible && !(estado.replay && estado.replay.esHighlightPostPartido));
        document.body.classList.toggle('online--panel-abierto', panelAbierto);
        document.body.dataset.replay = estado.replay ? '1' : '0';
        document.body.dataset.slowmo = (estado.replay && estado.replay.enCamaraLenta) ? '1' : '0';
        if (!estado.salaId) {
            document.body.dataset.state = 'lobby';
            return;
        }
        if (estado.replay && estado.replay.esHighlightPostPartido) {
            document.body.dataset.state = 'replay';
            return;
        }
        if (estado.enGameover) {
            document.body.dataset.state = 'gameover';
            return;
        }
        if (estado.sala && estado.sala.partido) {
            document.body.dataset.state = estado.sala.partido.pausado ? 'paused' : (estado.panelVisible ? 'menu' : 'playing');
            return;
        }
        document.body.dataset.state = 'lobby';
    }

    function actualizarIndicadorPausa(sala = estado.sala) {
        const overlay = $('indicadorPausa');
        if (!overlay) return;
        const partido = sala && sala.partido;
        const mostrar = !!(partido && !partido.practica && partido.pausado && !estado.panelVisible);
        overlay.hidden = !mostrar;
        if (mostrar) {
            const sub = $('indicadorPausaSub');
            if (sub) {
                sub.textContent = soyAdmin()
                    ? 'Presioná P o Reanudar en el menú para continuar'
                    : 'Esperando al administrador…';
            }
        }
    }

    function mostrarAviso(elemento, texto, duracionMs = 4000) {
        if (!elemento) return;
        elemento.textContent = texto || '';
        clearTimeout(elemento._timeout);
        if (texto && duracionMs) elemento._timeout = setTimeout(() => { elemento.textContent = ''; }, duracionMs);
    }

    function avisoActual(texto) {
        mostrarAviso(estado.salaId ? $('avisoSala') : $('avisoSalas'), texto);
    }

    const EVENTOS_HOST = new Set([
        'partido:iniciar',
        'practica:salir',
        'partido:detener',
        'partido:pausa',
        'practica:pelota',
        'partido:skipReplay',
        'sala:verGolReplay'
    ]);

    function pedir(evento, datos = {}) {
        if (EVENTOS_HOST.has(evento) && p2p && estado.salaId && estado.sala && estado.sala.hostId) {
            return p2p.llamarHost(evento, datos);
        }
        return new Promise(resolve => socket.emit(evento, datos, respuesta => resolve(respuesta || {})));
    }

    async function accion(evento, datos) {
        const respuesta = await pedir(evento, datos);
        if (respuesta.error) avisoActual(respuesta.error);
        return respuesta;
    }

    /* ========================= */
    /* AVATAR (número / emoji)   */
    /* ========================= */

    const GRAPHEME_SEGMENTER = (window.Intl && Intl.Segmenter)
        ? new Intl.Segmenter('es', { granularity: 'grapheme' })
        : null;

    // Hasta 2 caracteres; un emoji compuesto cuenta como uno. El servidor vuelve a validar.
    function recortarAvatar(valor) {
        const texto = String(valor || '').replace(/\s/g, '');
        if (!texto) return '';
        if (texto.length <= 2 && /^[\x20-\x7e]*$/.test(texto)) return texto;
        if (GRAPHEME_SEGMENTER) {
            let out = '';
            let count = 0;
            for (const parte of GRAPHEME_SEGMENTER.segment(texto)) {
                out += parte.segment;
                count += 1;
                if (count >= 2) break;
            }
            return out;
        }
        return Array.from(texto).slice(0, 2).join('');
    }

    function avatarGuardado() {
        return recortarAvatar(localStorage.getItem(CLAVE_AVATAR) || '');
    }

    function guardarAvatar(valor) {
        const avatar = recortarAvatar(valor);
        localStorage.setItem(CLAVE_AVATAR, avatar);
        if ($('avatarJugador')) $('avatarJugador').value = avatar;
        if ($('avatarSala')) $('avatarSala').value = avatar;
        actualizarPreviewAvatar();
        return avatar;
    }

    function numeroAutomaticoPropio() {
        if (!estado.sala) return '1';
        const yo = estado.sala.jugadores.find(j => j.id === estado.tuId);
        if (!yo || !yo.equipo) return '1';
        const miembros = estado.sala.jugadores.filter(j => j.equipo === yo.equipo);
        const idx = miembros.findIndex(j => j.id === estado.tuId);
        return String(idx >= 0 ? idx + 1 : 1);
    }

    function estiloCamisetaClub(club) {
        if (!club) return '#fbbf24';
        const p = club.primario || '#1e3a8a';
        const s = club.secundario || '#facc15';
        switch (club.patron) {
        case 'bastones':
            return `repeating-linear-gradient(90deg, ${p} 0 18%, ${s} 18% 36%)`;
        case 'franja-horizontal':
            return `linear-gradient(180deg, ${p} 0% 34%, ${s} 34% 66%, ${p} 66% 100%)`;
        case 'franja-vertical':
            return `linear-gradient(90deg, ${p} 0% 35%, ${s} 35% 65%, ${p} 65% 100%)`;
        case 'banda-diagonal':
            return `linear-gradient(135deg, ${p} 0% 38%, ${s} 38% 62%, ${p} 62% 100%)`;
        case 'aros-horizontales':
            return `repeating-linear-gradient(180deg, ${p} 0 22%, ${s} 22% 44%)`;
        case 'cuello':
            return `radial-gradient(circle at 50% 6%, ${s} 0% 24%, ${p} 25% 100%)`;
        default:
            return p;
        }
    }

    function actualizarPreviewAvatar() {
        const mainText = $('avatarMainText');
        const mainCircle = $('avatarMainCircle');
        const prevBadge = $('avatarPrevBadge');
        const nextBadge = $('avatarNextBadge');
        const jerseyLabel = $('avatarJerseyLabel');
        if (!mainText || !mainCircle) return;

        const actual = recortarAvatar($('avatarSala') ? $('avatarSala').value : avatarGuardado());
        mainText.textContent = actual || numeroAutomaticoPropio();

        const idx = PRESETS_AVATAR.indexOf(actual || mainText.textContent);
        const baseIdx = idx >= 0 ? idx : 0;
        const prevVal = PRESETS_AVATAR[(baseIdx - 1 + PRESETS_AVATAR.length) % PRESETS_AVATAR.length];
        const nextVal = PRESETS_AVATAR[(baseIdx + 1) % PRESETS_AVATAR.length];
        if (prevBadge) prevBadge.textContent = prevVal;
        if (nextBadge) nextBadge.textContent = nextVal;

        const yo = estado.sala && estado.sala.jugadores.find(j => j.id === estado.tuId);
        const clubesCfg = (estado.sala && estado.sala.config && estado.sala.config.clubes) || { red: 'boca', blue: 'river' };
        const enPractica = !!(estado.sala && estado.sala.partido && estado.sala.partido.practica);
        const equipoEfectivo = (yo && (yo.equipo === 'red' || yo.equipo === 'blue')) ? yo.equipo : 'red';
        const clubId = clubesCfg[equipoEfectivo] || 'boca';
        const club = enPractica && window.ClubesLaChaula && window.ClubesLaChaula.CAMISETA_PRACTICA
            ? window.ClubesLaChaula.CAMISETA_PRACTICA
            : (clubId && window.ClubesLaChaula ? window.ClubesLaChaula.obtenerClub(clubId) : null);
        if (club) {
            const esBlanca = club.id === 'practica' || club.texto === '#0f172a' && club.primario === '#ffffff';
            const colorTxt = esBlanca ? '#0f172a' : '#ffffff';
            mainCircle.style.background = estiloCamisetaClub(club);
            mainCircle.style.color = colorTxt;
            mainText.style.color = colorTxt;
            mainCircle.classList.toggle('preset-circle--light', esBlanca);
            mainCircle.style.borderColor = esBlanca ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.16)';
            if (jerseyLabel) {
                const rolTxt = (!enPractica && (!yo || !yo.equipo)) ? ' (vista previa) · ' : '';
                jerseyLabel.textContent = `Camiseta${rolTxt}: ${club.nombre}`;
            }
        } else {
            mainCircle.style.background = '#ec4899';
            mainCircle.style.color = '#ffffff';
            mainText.style.color = '#ffffff';
            mainCircle.classList.remove('preset-circle--light');
            mainCircle.style.borderColor = 'rgba(255,255,255,0.16)';
            if (jerseyLabel) jerseyLabel.textContent = 'Camiseta del equipo';
        }
        actualizarDorsalRapidoLobby();
    }

    function resumenJugadorActivo() {
        try {
            return localStorage.getItem(CLAVE_RESUMEN) !== '0';
        } catch {
            return true;
        }
    }

    function guardarResumenJugador(activo) {
        const val = !!activo;
        try {
            localStorage.setItem(CLAVE_RESUMEN, val ? '1' : '0');
        } catch {}
        if ($('cfgResumen')) $('cfgResumen').checked = val;
        if (estado.sala) {
            dibujarMatchupClubes(estado.sala);
            dibujarEquipos(estado.sala);
            dibujarUltimoResultado(estado.sala);
            dibujarPreviaLobby(estado.sala);
        }
    }

    const DORSALES_RECOMENDADOS = ['10', '9', '7', '11', '8', '1', '5', '6', '2', '3', '4', '14', '17', '19', '20', '21', '22', '23', '30', '99'];
    let lobbyMdAjusteActivo = null;

    function calcularDorsalesLibres(sala) {
        const ocupados = new Set();
        const jugadores = (sala && Array.isArray(sala.jugadores)) ? sala.jugadores : [];
        jugadores.forEach(j => {
            if (!j || j.id === estado.tuId) return;
            const av = recortarAvatar(j.avatar || '');
            if (av) ocupados.add(av);
            if (j.numero !== undefined && j.numero !== null && String(j.numero).trim()) {
                ocupados.add(String(j.numero).trim());
            }
        });
        const libres = [];
        for (const num of DORSALES_RECOMENDADOS) {
            if (!ocupados.has(num)) {
                libres.push(num);
                if (libres.length >= 5) return libres;
            }
        }
        for (let n = 1; n <= 99 && libres.length < 5; n++) {
            const s = String(n);
            if (!ocupados.has(s) && !libres.includes(s)) libres.push(s);
        }
        return libres;
    }

    function actualizarDorsalRapidoLobby() {
        const preview = $('lobbyDorsalPreview');
        const badgeCompacto = $('btnDorsalCompactoBadge');
        const input = $('lobbyDorsalInput');
        const clubLabel = $('lobbyDorsalClub');
        const mobileClubHint = $('mobileDorsalClubHint');
        const presetsBox = $('lobbyDorsalPresets');
        if (!preview) return;
        const actual = recortarAvatar($('avatarSala') ? $('avatarSala').value : avatarGuardado());
        const visibleTxt = actual || numeroAutomaticoPropio();
        preview.textContent = visibleTxt;
        if (badgeCompacto) badgeCompacto.textContent = visibleTxt;
        if (input && document.activeElement !== input) {
            input.value = actual;
            input.placeholder = numeroAutomaticoPropio();
        }
        const yo = estado.sala && estado.sala.jugadores.find(j => j.id === estado.tuId);
        const nombreLabel = $('lobbyDorsalNombre');
        if (nombreLabel) {
            const nombreTxt = (yo && yo.nombre) || ($('nombreJugador') && $('nombreJugador').value.trim()) || 'Jugador';
            nombreLabel.textContent = nombreTxt;
        }
        const clubesCfg = (estado.sala && estado.sala.config && estado.sala.config.clubes) || { red: 'boca', blue: 'river' };
        const equipoEfectivo = (yo && (yo.equipo === 'red' || yo.equipo === 'blue')) ? yo.equipo : 'red';
        const clubId = clubesCfg[equipoEfectivo] || 'boca';
        const club = clubId && window.ClubesLaChaula ? window.ClubesLaChaula.obtenerClub(clubId) : null;
        if (club) {
            const esBlanca = club.texto === '#0f172a' && club.primario === '#ffffff';
            const fondoClub = estiloCamisetaClub(club);
            const colorTxt = esBlanca ? '#0f172a' : '#ffffff';
            preview.style.background = fondoClub;
            preview.style.color = colorTxt;
            preview.classList.toggle('lobby-md-disc--light', esBlanca);
            if (badgeCompacto) {
                badgeCompacto.style.background = fondoClub;
                badgeCompacto.style.color = colorTxt;
                badgeCompacto.classList.toggle('lobby-dorsal-compact-disc--light', esBlanca);
            }
            if (clubLabel) clubLabel.textContent = club.nombre;
            if (mobileClubHint) mobileClubHint.textContent = club.nombre;
        } else {
            preview.style.background = '#ec4899';
            preview.style.color = '#ffffff';
            preview.classList.remove('lobby-md-disc--light');
            if (badgeCompacto) {
                badgeCompacto.style.background = '#ec4899';
                badgeCompacto.style.color = '#ffffff';
                badgeCompacto.classList.remove('lobby-dorsal-compact-disc--light');
            }
            if (clubLabel) clubLabel.textContent = 'Camiseta en cancha';
            if (mobileClubHint) mobileClubHint.textContent = 'Camiseta en cancha';
        }

        if (presetsBox) {
            const recomendados = calcularDorsalesLibres(estado.sala);
            const clave = `${recomendados.join(',')}|${actual}`;
            if (presetsBox.dataset.renderKey !== clave) {
                presetsBox.dataset.renderKey = clave;
                presetsBox.textContent = '';
                recomendados.forEach(num => {
                    const btn = crearElemento('button', 'lobby-md-chip', num);
                    btn.type = 'button';
                    btn.dataset.lobbyDorsal = num;
                    btn.title = `Elegir dorsal libre ${num}`;
                    if (actual === num) btn.classList.add('lobby-md-chip--activo');
                    btn.addEventListener('click', () => cambiarAvatar(num));
                    presetsBox.appendChild(btn);
                });
                const btnAuto = crearElemento('button', 'lobby-md-chip lobby-md-chip--clear', 'Auto');
                btnAuto.type = 'button';
                btnAuto.dataset.lobbyDorsal = '';
                btnAuto.title = 'Usar número automático';
                if (!actual) btnAuto.classList.add('lobby-md-chip--activo');
                btnAuto.addEventListener('click', () => cambiarAvatar(''));
                presetsBox.appendChild(btnAuto);
            }
        }
    }

    const POWERUP_META_LOBBY = [
        {
            id: 'SUPER_KICK',
            nombre: 'Súper tiro',
            clase: 'lobby-md-pu-btn--glove',
            svg: '<svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true"><path d="M11 8 C8 8 6 10.5 6 14 L6 18 C6 21 8.5 23 12 23 L21 23 C24 23 26 21 26 17.5 L26 13 C26 9.5 23.5 7 19.5 7 L14 7 C12 7 11 8 11 8 Z" fill="#b91c1c" stroke="#450a0a" stroke-width="2" stroke-linejoin="round"/><path d="M9 12 C7.5 12 6.5 13.5 6.5 15.5 C6.5 17.5 8 18.5 10.5 18.5" fill="none" stroke="#450a0a" stroke-width="2" stroke-linecap="round"/><rect x="10" y="23" width="12" height="4" rx="1.5" fill="#fecaca" stroke="#450a0a" stroke-width="1.8"/></svg>'
        },
        {
            id: 'BIG',
            nombre: 'Escudo',
            clase: 'lobby-md-pu-btn--shield',
            svg: '<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><path d="M16 4 L26 8 L26 16 C26 22.5 16 28 16 28 C16 28 6 22.5 6 16 L6 8 Z" fill="#2563eb" stroke="#0f172a" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 7 L23 10 L23 16 C23 20.5 16 24.8 16 24.8 Z" fill="#60a5fa" opacity="0.45"/></svg>'
        },
        {
            id: 'SPEED',
            nombre: 'Rapidez',
            clase: 'lobby-md-pu-btn--bolt',
            svg: '<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><polygon points="18,3 8,17 15,17 13,29 24,14 17,14" fill="#fef08a" stroke="#78350f" stroke-width="2.2" stroke-linejoin="round"/></svg>'
        }
    ];

    function generarClaveFacil() {
        let pin = '';
        do {
            pin = String(1000 + Math.floor(Math.random() * 9000));
        } while (/^(\d)\1{3}$/.test(pin));
        return pin;
    }

    function abrirModalEstadios(abrir) {
        const proximo = Boolean(abrir);
        if (proximo) {
            if (typeof cerrarPopoverSidebarLobby === 'function') cerrarPopoverSidebarLobby();
            if (typeof cerrarMobileModal === 'function') cerrarMobileModal();
        }
        estado.modalEstadiosAbierto = proximo;
        const modal = $('modalEstadios');
        if (modal) modal.hidden = !proximo;
        if ($('tabEstadios')) $('tabEstadios').hidden = !proximo;
        if (proximo) {
            ocultarTooltipLobby();
            if (estado.sala && $('modalEstadiosActual')) {
                $('modalEstadiosActual').textContent = `En uso: ${(estado.sala.mapa && estado.sala.mapa.name) || 'Cancha'}`;
            }
            if (typeof dibujarMiniaturas === 'function') dibujarMiniaturas();
            if (typeof dibujarPreview === 'function') {
                dibujarPreview(true);
                requestAnimationFrame(() => dibujarPreview(true));
            }
        }
    }

    function puedeEditarAjusteLobby(ajuste, sala) {
        if (!sala) return false;
        if (ajuste === 'tiroPotente' || ajuste === 'tiroEfecto') return true;
        const admin = soyAdmin();
        if (!admin) return false;
        const enPartidoReal = !!(sala.partido && !sala.partido.practica);
        const esHbs = !!(sala.mapa && sala.mapa.hbs);
        if (ajuste === 'tiempo' || ajuste === 'goles') return !enPartidoReal;
        if (ajuste === 'poderes') return !enPartidoReal && !esHbs;
        return false;
    }

    function obtenerAjustesTiroSala(cfg) {
        if (window.ReglasEspecialesOnline && typeof window.ReglasEspecialesOnline.normalizarAjustesTiro === 'function') {
            return window.ReglasEspecialesOnline.normalizarAjustesTiro(cfg);
        }
        const c = cfg || {};
        const efectoIntensidad = Number.isFinite(Number(c.efectoIntensidad)) ? Number(c.efectoIntensidad) : 0.75;
        const potenciaFuerza = Number.isFinite(Number(c.potenciaFuerza)) ? Number(c.potenciaFuerza) : 1.85;
        const potenciaVelocidadCarga = Number.isFinite(Number(c.potenciaVelocidadCarga)) ? Number(c.potenciaVelocidadCarga) : 1;
        const powerDelayTicks = Math.max(10, Math.round(24 / potenciaVelocidadCarga));
        const powerThresholdTicks = Math.max(powerDelayTicks + 12, Math.round(60 / potenciaVelocidadCarga));
        return {
            efectoIntensidad,
            potenciaFuerza,
            potenciaVelocidadCarga,
            powerDelayTicks,
            powerThresholdTicks,
            powerMaxTicks: Math.max(powerThresholdTicks + 12, Math.round(84 / potenciaVelocidadCarga))
        };
    }

    function tiempoCargaPotenteSeg(velCarga) {
        const aj = obtenerAjustesTiroSala({ potenciaVelocidadCarga: velCarga });
        return aj.powerThresholdTicks / 60;
    }

    function tieneTiroPotenteActivo(sala) {
        if (!sala) return false;
        const mapa = sala.mapa || {};
        const cfg = sala.config || {};
        return !!(cfg.tiroPotente || (mapa.esEstadioEspecial && mapa.mecanicas && mapa.mecanicas.powerShot));
    }

    function puedeAlternarLobby(toggle, sala) {
        if (!sala) return false;
        if (toggle === 'resumen') return true;
        if (!soyAdmin()) return false;
        return toggle === 'replays' || toggle === 'privacidad' || toggle === 'equipos';
    }

    let lobbyShotPreviewState = null;

    function detenerPreviewTiroLobby() {
        if (lobbyShotPreviewState) {
            if (lobbyShotPreviewState.rafId) cancelAnimationFrame(lobbyShotPreviewState.rafId);
            if (lobbyShotPreviewState.timerEnviar) clearTimeout(lobbyShotPreviewState.timerEnviar);
            lobbyShotPreviewState = null;
        }
    }

    function dibujarCanchaMiniPreview(ctx, w, h, netBulge) {
        // Césped con franjas sutiles
        const stripes = 7;
        const sw = w / stripes;
        for (let i = 0; i < stripes; i += 1) {
            ctx.fillStyle = i % 2 === 0 ? '#163c27' : '#1a462e';
            ctx.fillRect(i * sw, 0, sw + 1, h);
        }

        // Líneas de campo
        const padX = 12;
        const padY = 10;
        const fieldRight = w - 20;
        ctx.strokeStyle = 'rgba(232, 245, 236, 0.32)';
        ctx.lineWidth = 1.25;
        ctx.strokeRect(padX, padY, fieldRight - padX, h - padY * 2);

        // Área derecha
        const boxW = w * 0.22;
        const boxH = h * 0.62;
        const boxY = (h - boxH) * 0.5;
        ctx.strokeRect(fieldRight - boxW, boxY, boxW, boxH);

        // Semicírculo del área
        ctx.beginPath();
        ctx.arc(fieldRight - boxW, h * 0.5, h * 0.17, Math.PI * 0.5, Math.PI * 1.5);
        ctx.stroke();

        // Arco y red derecha (con deformación en impacto)
        const goalH = h * 0.44;
        const goalTop = (h - goalH) * 0.5;
        const goalBot = goalTop + goalH;
        const goalDepth = 12;
        const bulge = Math.max(0, netBulge || 0);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.beginPath();
        ctx.moveTo(fieldRight, goalTop);
        ctx.lineTo(fieldRight + goalDepth, goalTop);
        ctx.quadraticCurveTo(fieldRight + goalDepth + bulge * 8, h * 0.5, fieldRight + goalDepth, goalBot);
        ctx.lineTo(fieldRight, goalBot);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(fieldRight, goalTop);
        ctx.lineTo(fieldRight + goalDepth, goalTop);
        ctx.quadraticCurveTo(fieldRight + goalDepth + bulge * 8, h * 0.5, fieldRight + goalDepth, goalBot);
        ctx.lineTo(fieldRight, goalBot);
        ctx.stroke();

        // Postes
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(fieldRight, goalTop, 2.6, 0, Math.PI * 2);
        ctx.arc(fieldRight, goalBot, 2.6, 0, Math.PI * 2);
        ctx.fill();

        // Viñeta sutil para look de video
        const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.72);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(3, 8, 14, 0.34)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);

        return { fieldRight, goalTop, goalBot };
    }

    function dibujarJugadorPreview(ctx, x, y, r, pateando) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y + 1.5, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#2563eb';
        ctx.fill();
        ctx.lineWidth = pateando ? 2.6 : 2;
        ctx.strokeStyle = pateando ? '#ffffff' : '#0f172a';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '800 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('10', x, y + 0.5);
        ctx.restore();
    }

    function simularCurvaCombaPreview(w, h, intensidad) {
        const startX = w * 0.21;
        const startY = h * 0.68;
        const fieldRight = w - 20;
        const pts = [{ x: startX, y: startY }];
        let vx = 4.65;
        let vy = -1.65;
        let spin = 1.05 * intensidad;
        let x = startX;
        let y = startY;
        const steps = 66;
        for (let i = 0; i < steps; i += 1) {
            const speed = Math.hypot(vx, vy);
            if (speed > 0.35) {
                const perpX = -vy / speed;
                const perpY = vx / speed;
                const fuerza = spin * Math.min(speed, 7.5) * 0.0255;
                const nVx = vx + perpX * fuerza;
                const nVy = vy + perpY * fuerza;
                const nSpd = Math.hypot(nVx, nVy) || 1;
                vx = (nVx / nSpd) * speed;
                vy = (nVy / nSpd) * speed;
                spin *= 0.986;
            }
            x += vx * 0.62;
            y += vy * 0.62;
            vx *= 0.991;
            vy *= 0.991;
            if (y < 14) { y = 14; vy = Math.abs(vy) * 0.5; }
            if (y > h - 14) { y = h - 14; vy = -Math.abs(vy) * 0.5; }
            if (x >= fieldRight + 6) {
                pts.push({ x: fieldRight + 6, y });
                break;
            }
            pts.push({ x, y });
        }
        return pts;
    }

    function iniciarPreviewTiroLobby(state) {
        const canvas = state.canvas;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let tInicio = performance.now();

        function frame(now) {
            if (lobbyShotPreviewState !== state || !canvas.isConnected) return;
            const rect = canvas.getBoundingClientRect();
            const w = Math.max(180, Math.round(rect.width || 240));
            const h = Math.max(84, Math.round(rect.height || 110));
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
                canvas.width = Math.round(w * dpr);
                canvas.height = Math.round(h * dpr);
            }
            ctx.save();
            ctx.scale(dpr, dpr);

            const elapsed = (now - tInicio) / 1000;

            if (state.tipo === 'tiroEfecto') {
                const intensidad = state.params.efectoIntensidad;
                const preSec = 0.34;
                const flightSec = 1.48;
                const holdSec = 0.48;
                const totalSec = preSec + flightSec + holdSec;
                const t = elapsed % totalSec;
                const pts = simularCurvaCombaPreview(w, h, intensidad);
                const startPt = pts[0];
                const lastPt = pts[pts.length - 1];

                const enArco = lastPt.x >= w - 21 && lastPt.y > h * 0.28 && lastPt.y < h * 0.72;
                let netBulge = 0;
                if (t > preSec + flightSec * 0.82 && enArco) {
                    const kt = (t - (preSec + flightSec * 0.82)) / (flightSec * 0.18 + holdSec);
                    netBulge = Math.sin(Math.min(1, kt) * Math.PI) * 0.9;
                }

                dibujarCanchaMiniPreview(ctx, w, h, netBulge);

                // Línea recta punteada de referencia ("sin efecto")
                ctx.save();
                ctx.setLineDash([4, 4]);
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(startPt.x, startPt.y);
                ctx.lineTo(startPt.x + (w * 0.62), startPt.y - (w * 0.62) * (1.65 / 4.65));
                ctx.stroke();

                // Guía suave de la trayectoria curva completa (reacciona al instante al mover el slider)
                ctx.setLineDash([]);
                ctx.strokeStyle = 'rgba(56, 189, 248, 0.26)';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(pts[0].x, pts[0].y);
                for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
                ctx.stroke();
                ctx.restore();

                // Jugador entrando en ángulo para dar rosca
                const pRatio = Math.min(1, t / preSec);
                const px = startPt.x - 16 - (1 - pRatio) * 14;
                const py = startPt.y + 8 + (1 - pRatio) * 16;
                const pateando = t >= preSec - 0.06 && t <= preSec + 0.16;

                // Flecha sutil de ángulo de efecto antes del impacto
                if (t < preSec + 0.22) {
                    ctx.save();
                    ctx.strokeStyle = 'rgba(56, 189, 248, 0.62)';
                    ctx.lineWidth = 1.4;
                    ctx.beginPath();
                    ctx.moveTo(px + 2, py - 10);
                    ctx.lineTo(px + 2, py - 21);
                    ctx.moveTo(px - 2, py - 17);
                    ctx.lineTo(px + 2, py - 21);
                    ctx.lineTo(px + 6, py - 17);
                    ctx.stroke();
                    ctx.restore();
                }

                dibujarJugadorPreview(ctx, px, py, 9.5, pateando);

                // Posición actual de la pelota y estela curva
                let bx = startPt.x;
                let by = startPt.y;
                let idxActual = 0;
                if (t >= preSec) {
                    const fProg = Math.min(1, (t - preSec) / flightSec);
                    const eased = 1 - Math.pow(1 - fProg, 1.32);
                    const fIdx = eased * (pts.length - 1);
                    idxActual = Math.floor(fIdx);
                    const frac = fIdx - idxActual;
                    const p0 = pts[idxActual];
                    const p1 = pts[Math.min(pts.length - 1, idxActual + 1)];
                    bx = p0.x + (p1.x - p0.x) * frac;
                    by = p0.y + (p1.y - p0.y) * frac;

                    // Onda de impacto al patear
                    if (fProg < 0.22) {
                        const rImp = 7 + (fProg / 0.22) * 16;
                        ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - fProg / 0.22) * 0.7})`;
                        ctx.lineWidth = 1.8;
                        ctx.beginPath();
                        ctx.arc(startPt.x, startPt.y, rImp, 0, Math.PI * 2);
                        ctx.stroke();
                    }

                    // Estela luminosa curva
                    if (idxActual >= 1) {
                        const grad = ctx.createLinearGradient(startPt.x, startPt.y, bx, by);
                        grad.addColorStop(0, 'rgba(56, 189, 248, 0.05)');
                        grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.55)');
                        grad.addColorStop(1, 'rgba(232, 121, 249, 0.92)');
                        ctx.strokeStyle = grad;
                        ctx.lineWidth = 3.2;
                        ctx.lineCap = 'round';
                        ctx.lineJoin = 'round';
                        ctx.beginPath();
                        ctx.moveTo(pts[0].x, pts[0].y);
                        for (let i = 1; i <= idxActual; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
                        ctx.lineTo(bx, by);
                        ctx.stroke();
                    }
                }

                // Halo giratorio de spin alrededor de la pelota
                if (t >= preSec && t < preSec + flightSec) {
                    const angSpin = elapsed * (7 + intensidad * 7);
                    ctx.save();
                    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.arc(bx, by, 8.8, angSpin, angSpin + Math.PI * 1.15);
                    ctx.stroke();
                    ctx.restore();
                }

                // Pelota
                ctx.beginPath();
                ctx.arc(bx, by, 5.4, 0, Math.PI * 2);
                ctx.fillStyle = '#ffffff';
                ctx.fill();
                ctx.lineWidth = 1.4;
                ctx.strokeStyle = '#0f172a';
                ctx.stroke();

                // Barra de progreso tipo video en la parte inferior
                const barProg = t / totalSec;
                ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
                ctx.fillRect(0, h - 3, w, 3);
                const barGrad = ctx.createLinearGradient(0, 0, w, 0);
                barGrad.addColorStop(0, '#38bdf8');
                barGrad.addColorStop(1, '#e879f9');
                ctx.fillStyle = barGrad;
                ctx.fillRect(0, h - 3, w * barProg, 3);
            } else {
                // Vista previa animada de Tiro Potente (PowerShot):
                // incluye el tramo inicial sin potencia (dead-zone), luego carga progresiva y disparo al soltar.
                const fuerza = state.params.potenciaFuerza;
                const velCarga = state.params.potenciaVelocidadCarga;
                const ajPrev = obtenerAjustesTiroSala({ potenciaVelocidadCarga: velCarga });
                const delaySec = ajPrev.powerDelayTicks / 60;
                const rampSec = Math.max(0.2, (ajPrev.powerThresholdTicks - ajPrev.powerDelayTicks) / 60);
                const preSec = 0.24;
                const readySec = 0.14;
                const flightSec = Math.max(0.24, Math.min(0.88, 0.56 / (fuerza / 1.85)));
                const holdSec = 0.46;
                const totalSec = preSec + delaySec + rampSec + readySec + flightSec + holdSec;
                const t = elapsed % totalSec;

                const startX = w * 0.24;
                const startY = h * 0.52;
                const targetX = w - 15;
                const pX = startX - 16;

                let chargeRatio = 0;
                let phase = 'pre';
                let flightProg = 0;
                let netBulge = 0;

                if (t < preSec) {
                    phase = 'pre';
                } else if (t < preSec + delaySec) {
                    phase = 'delay';
                    chargeRatio = 0;
                } else if (t < preSec + delaySec + rampSec) {
                    phase = 'charge';
                    chargeRatio = (t - (preSec + delaySec)) / rampSec;
                } else if (t < preSec + delaySec + rampSec + readySec) {
                    phase = 'ready';
                    chargeRatio = 1;
                } else if (t < preSec + delaySec + rampSec + readySec + flightSec) {
                    phase = 'flight';
                    flightProg = (t - (preSec + delaySec + rampSec + readySec)) / flightSec;
                } else {
                    phase = 'hold';
                    flightProg = 1;
                    const ht = (t - (preSec + delaySec + rampSec + readySec + flightSec)) / holdSec;
                    netBulge = Math.sin(Math.min(1, ht * 1.45) * Math.PI) * (0.65 + (fuerza - 1.25) * 0.8);
                }

                dibujarCanchaMiniPreview(ctx, w, h, netBulge);

                // Jugador sosteniendo patada (primero sin potencia, luego cargando)
                const pxDraw = phase === 'pre' ? pX - (1 - t / preSec) * 14 : pX;
                dibujarJugadorPreview(ctx, pxDraw, startY, 9.5, phase === 'delay' || phase === 'charge' || phase === 'ready');

                // Posición y apariencia de la pelota
                let bx = startX;
                let by = startY;
                if (phase === 'flight' || phase === 'hold') {
                    const eased = 1 - Math.pow(1 - flightProg, 1.15);
                    bx = startX + (targetX - startX) * eased;
                }

                // Tramo inicial sin potencia: la pelota no toma ninguna potencia todavía
                if (phase === 'delay') {
                    ctx.save();
                    const pillW = 64;
                    const pillH = 14;
                    const pillX = pxDraw - pillW * 0.5 + 8;
                    const pillY = startY + 15;
                    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
                    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
                    ctx.fill();
                    ctx.stroke();
                    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
                    ctx.font = '800 6.5px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText('SIN POTENCIA', pillX + pillW * 0.5, pillY + pillH * 0.52);
                    ctx.restore();
                }

                // Anillo de carga progresivo en tiempo real (solo después de pasar el tramo sin potencia)
                if (phase === 'charge' || phase === 'ready') {
                    ctx.save();
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
                    ctx.lineWidth = 2.6;
                    ctx.beginPath();
                    ctx.arc(bx, by, 12.5, 0, Math.PI * 2);
                    ctx.stroke();

                    ctx.strokeStyle = chargeRatio >= 1 ? '#ff5722' : '#fbbf24';
                    ctx.lineWidth = 2.8;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.arc(bx, by, 12.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * chargeRatio);
                    ctx.stroke();

                    // Indicador de carga activa
                    const pillW = 54;
                    const pillH = 14;
                    const pillX = pxDraw - pillW * 0.5 + 8;
                    const pillY = startY + 15;
                    ctx.fillStyle = chargeRatio >= 1 ? 'rgba(255, 87, 34, 0.88)' : 'rgba(15, 23, 42, 0.78)';
                    ctx.strokeStyle = chargeRatio >= 1 ? '#fed7aa' : 'rgba(251, 191, 36, 0.65)';
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
                    ctx.fill();
                    ctx.stroke();
                    ctx.fillStyle = '#ffffff';
                    ctx.font = '800 7px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(chargeRatio >= 1 ? '¡LISTO!' : 'CARGANDO', pillX + pillW * 0.5, pillY + pillH * 0.52);
                    ctx.restore();
                }

                // Onda expansiva y estela de fuego proporcional a la potencia
                if (phase === 'flight' || phase === 'hold') {
                    const tailLen = Math.min(bx - startX, 34 + (fuerza - 1.25) * 42);
                    if (phase === 'flight' && flightProg < 0.35) {
                        const rWave = 8 + (flightProg / 0.35) * (16 + fuerza * 5);
                        ctx.strokeStyle = `rgba(251, 146, 60, ${(1 - flightProg / 0.35) * 0.85})`;
                        ctx.lineWidth = 2.2;
                        ctx.beginPath();
                        ctx.arc(startX, startY, rWave, 0, Math.PI * 2);
                        ctx.stroke();
                    }
                    if (phase === 'flight' && tailLen > 3) {
                        const tailGrad = ctx.createLinearGradient(bx - tailLen, by, bx, by);
                        tailGrad.addColorStop(0, 'rgba(236, 72, 153, 0)');
                        tailGrad.addColorStop(0.5, 'rgba(255, 87, 34, 0.65)');
                        tailGrad.addColorStop(1, 'rgba(254, 240, 138, 0.96)');
                        ctx.strokeStyle = tailGrad;
                        ctx.lineWidth = 3.5 + (fuerza - 1.25) * 2.2;
                        ctx.lineCap = 'round';
                        ctx.beginPath();
                        ctx.moveTo(bx - tailLen, by);
                        ctx.lineTo(bx, by);
                        ctx.stroke();
                    }
                }

                // Color de pelota según carga / potencia activa
                let ballColor = '#ffffff';
                let glowColor = null;
                if (phase === 'charge') {
                    ballColor = chargeRatio > 0.65 ? '#fb923c' : '#fde68a';
                    glowColor = 'rgba(251, 191, 36, 0.45)';
                } else if (phase === 'ready' || phase === 'flight') {
                    ballColor = '#ff5722';
                    glowColor = 'rgba(255, 87, 34, 0.72)';
                }

                if (glowColor) {
                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(bx, by, 9.5, 0, Math.PI * 2);
                    ctx.fillStyle = glowColor;
                    ctx.fill();
                    ctx.restore();
                }

                ctx.beginPath();
                ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
                ctx.fillStyle = ballColor;
                ctx.fill();
                ctx.lineWidth = 1.4;
                ctx.strokeStyle = '#0f172a';
                ctx.stroke();

                // Barra de progreso tipo video
                const barProg = t / totalSec;
                ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
                ctx.fillRect(0, h - 3, w, 3);
                const barGrad = ctx.createLinearGradient(0, 0, w, 0);
                barGrad.addColorStop(0, '#fbbf24');
                barGrad.addColorStop(1, '#f43f5e');
                ctx.fillStyle = barGrad;
                ctx.fillRect(0, h - 3, w * barProg, 3);
            }

            ctx.restore();
            state.rafId = requestAnimationFrame(frame);
        }

        state.rafId = requestAnimationFrame(frame);
    }

    function cerrarPickerLobbyMd() {
        detenerPreviewTiroLobby();
        lobbyMdAjusteActivo = null;
        const card = $('lobbyMatchdayCard');
        const home = $('lobbyMdHome');
        const picker = $('lobbyMdPicker');
        if (card) card.dataset.view = 'home';
        if (home) home.hidden = false;
        if (picker) picker.hidden = true;
        if (estado.lobbyPopoverActivo === 'config') requestAnimationFrame(() => posicionarPopoverSidebarLobby());
    }

    function renderizarPickerLobbyMd(sala) {
        const card = $('lobbyMatchdayCard');
        const home = $('lobbyMdHome');
        const picker = $('lobbyMdPicker');
        const titleEl = $('lobbyMdPickerTitle');
        const scopeEl = $('lobbyMdPickerScope');
        const hintEl = $('lobbyMdPickerHint');
        const optionsEl = $('lobbyMdPickerOptions');
        if (!card || !home || !picker || !optionsEl || !lobbyMdAjusteActivo || !sala) {
            cerrarPickerLobbyMd();
            return;
        }
        if (!puedeEditarAjusteLobby(lobbyMdAjusteActivo, sala)) {
            cerrarPickerLobbyMd();
            return;
        }

        const cfg = sala.config || {};
        const mapa = sala.mapa || {};
        const ajuste = lobbyMdAjusteActivo;
        const admin = soyAdmin();
        const enPartidoReal = !!(sala.partido && !sala.partido.practica);
        const puedeModificar = admin && !enPartidoReal;

        card.dataset.view = 'picker';
        home.hidden = true;
        picker.hidden = false;

        // Si es tiroPotente o tiroEfecto y ya está montado, actualizar controles sin reiniciar el video de vista previa
        if ((ajuste === 'tiroPotente' || ajuste === 'tiroEfecto') &&
            lobbyShotPreviewState &&
            lobbyShotPreviewState.tipo === ajuste &&
            lobbyShotPreviewState.canvas &&
            lobbyShotPreviewState.canvas.isConnected) {
            const aj = obtenerAjustesTiroSala(cfg);
            const esPower = ajuste === 'tiroPotente';
            const incluidoEstadio = !!(mapa.esEstadioEspecial && mapa.mecanicas && mapa.mecanicas[esPower ? 'powerShot' : 'comba']);
            const activo = incluidoEstadio || !!(esPower ? cfg.tiroPotente : cfg.tiroEfecto);
            const st = lobbyShotPreviewState;
            if (st.toggleBtn) {
                st.toggleBtn.disabled = !puedeModificar || incluidoEstadio;
                st.toggleBtn.classList.toggle('lobby-md-pu-combine--on', activo);
                st.toggleBtn.setAttribute('aria-pressed', String(activo));
                if (st.toggleK) st.toggleK.textContent = incluidoEstadio ? 'Incluido en estadio' : 'Activar en sala';
                if (st.toggleV) st.toggleV.textContent = incluidoEstadio ? 'Estadio' : (activo ? 'Activado' : 'Off');
            }
            if (st.sliders) {
                st.sliders.forEach(item => {
                    item.input.disabled = !puedeModificar;
                    if (document.activeElement !== item.input) {
                        const val = aj[item.key];
                        item.input.value = String(val);
                        st.params[item.key] = val;
                        item.valEl.textContent = item.format(val);
                    }
                });
            }
            if (st.metricEl) {
                st.metricEl.textContent = esPower
                    ? `${st.params.potenciaFuerza.toFixed(2)}× · ${tiempoCargaPotenteSeg(st.params.potenciaVelocidadCarga).toFixed(2)}s`
                    : `${Math.round(st.params.efectoIntensidad * 100)}%`;
            }
            return;
        }

        detenerPreviewTiroLobby();
        if (hintEl) hintEl.hidden = false;
        optionsEl.textContent = '';

        let titulo = '';
        let scope = 'Sala';
        let hint = '';
        let modoGrid = 'stack';

        if (ajuste === 'tiempo') {
            titulo = 'Tiempo de partido';
            hint = 'Duración oficial de cada partido en la sala.';
            modoGrid = 'grid';
            const tiempos = Array.isArray(sala.tiempos) && sala.tiempos.length ? sala.tiempos : [1, 2, 3, 5, 7, 10];
            if (titleEl) titleEl.textContent = titulo;
            if (scopeEl) { scopeEl.textContent = scope; scopeEl.dataset.scope = 'room'; }
            if (hintEl) hintEl.textContent = hint;
            optionsEl.dataset.layout = modoGrid;
            tiempos.forEach(min => {
                const activo = Number(cfg.tiempoMin) === Number(min);
                const btn = crearElemento('button', `lobby-md-opt${activo ? ' lobby-md-opt--activo' : ''}`);
                btn.type = 'button';
                btn.setAttribute('role', 'option');
                btn.setAttribute('aria-selected', String(activo));
                btn.appendChild(crearElemento('span', 'lobby-md-opt__label', `${min} min`));
                btn.addEventListener('click', () => {
                    accion('sala:config', { tiempoMin: Number(min) });
                    cerrarPickerLobbyMd();
                });
                optionsEl.appendChild(btn);
            });
            return;
        }

        if (ajuste === 'goles') {
            titulo = 'Límite de goles';
            hint = 'El primero en llegar gana al instante.';
            modoGrid = 'grid';
            const goles = Array.isArray(sala.golesValidos) && sala.golesValidos.length ? sala.golesValidos : [0, 1, 3, 5, 7, 10];
            if (titleEl) titleEl.textContent = titulo;
            if (scopeEl) { scopeEl.textContent = scope; scopeEl.dataset.scope = 'room'; }
            if (hintEl) hintEl.textContent = hint;
            optionsEl.dataset.layout = modoGrid;
            goles.forEach(g => {
                const activo = Number(cfg.goles) === Number(g);
                const btn = crearElemento('button', `lobby-md-opt${activo ? ' lobby-md-opt--activo' : ''}`);
                btn.type = 'button';
                btn.setAttribute('role', 'option');
                btn.setAttribute('aria-selected', String(activo));
                const label = Number(g) > 0 ? `${g} ${Number(g) === 1 ? 'gol' : 'goles'}` : 'Sin límite';
                btn.appendChild(crearElemento('span', 'lobby-md-opt__label', label));
                btn.addEventListener('click', () => {
                    accion('sala:config', { goles: Number(g) });
                    cerrarPickerLobbyMd();
                });
                optionsEl.appendChild(btn);
            });
            return;
        }

        if (ajuste === 'poderes') {
            titulo = 'Poderes en cancha';
            hint = 'Activá o desactivá cada poder y elegí cómo aparecen.';
            if (titleEl) titleEl.textContent = titulo;
            if (scopeEl) { scopeEl.textContent = scope; scopeEl.dataset.scope = 'room'; }
            if (hintEl) hintEl.textContent = hint;
            optionsEl.dataset.layout = 'powers';

            const modoActual = cfg.potenciadoresModo || (cfg.powerUps ? 'aleatorio' : 'desactivado');
            const listaActivos = Array.isArray(cfg.potenciadoresActivos)
                ? cfg.potenciadoresActivos
                : ['SUPER_KICK', 'BIG', 'SPEED'];
            const setActivos = new Set(listaActivos);

            const iconosWrap = crearElemento('div', 'lobby-md-pu-icons');
            iconosWrap.setAttribute('role', 'group');
            iconosWrap.setAttribute('aria-label', 'Elegir poderes activos');

            POWERUP_META_LOBBY.forEach(pu => {
                const prendido = modoActual !== 'desactivado' && setActivos.has(pu.id);
                const btn = crearElemento('button', `lobby-md-pu-btn ${pu.clase}`);
                btn.type = 'button';
                btn.dataset.powerup = pu.id;
                btn.dataset.testid = `lobby-pu-${pu.id.toLowerCase()}`;
                btn.setAttribute('aria-pressed', String(prendido));
                btn.innerHTML = `<span class="lobby-md-pu-btn__ico">${pu.svg}</span><span class="lobby-md-pu-btn__lbl">${pu.nombre}</span>`;
                btn.addEventListener('click', () => {
                    if (!estado.sala || !puedeEditarAjusteLobby('poderes', estado.sala)) return;
                    const c = estado.sala.config || {};
                    const mActual = c.potenciadoresModo || (c.powerUps ? 'aleatorio' : 'desactivado');
                    const actuales = new Set(Array.isArray(c.potenciadoresActivos) ? c.potenciadoresActivos : ['SUPER_KICK', 'BIG', 'SPEED']);
                    if (mActual === 'desactivado') {
                        actuales.add(pu.id);
                        accion('sala:config', {
                            potenciadoresActivos: Array.from(actuales),
                            potenciadoresModo: 'determinado'
                        });
                        return;
                    }
                    if (actuales.has(pu.id)) actuales.delete(pu.id);
                    else actuales.add(pu.id);
                    const nuevaLista = Array.from(actuales);
                    if (!nuevaLista.length) {
                        accion('sala:config', { potenciadoresActivos: [], potenciadoresModo: 'desactivado' });
                    } else {
                        accion('sala:config', { potenciadoresActivos: nuevaLista });
                    }
                });
                iconosWrap.appendChild(btn);
            });
            optionsEl.appendChild(iconosWrap);

            const modosWrap = crearElemento('div', 'lobby-md-pu-modes');
            modosWrap.setAttribute('role', 'group');
            modosWrap.setAttribute('aria-label', 'Aparición de poderes');
            [
                { id: 'aleatorio', label: 'Aleatorio' },
                { id: 'determinado', label: 'Fijos' },
                { id: 'desactivado', label: 'Off' }
            ].forEach(m => {
                const activo = modoActual === m.id;
                const btn = crearElemento('button', `lobby-md-pu-mode${activo ? ' lobby-md-pu-mode--activo' : ''}`, m.label);
                btn.type = 'button';
                btn.dataset.pumode = m.id;
                btn.setAttribute('aria-pressed', String(activo));
                btn.addEventListener('click', () => {
                    if (!estado.sala || !puedeEditarAjusteLobby('poderes', estado.sala)) return;
                    const activos = Array.isArray(estado.sala.config.potenciadoresActivos) ? estado.sala.config.potenciadoresActivos : [];
                    const payload = { potenciadoresModo: m.id };
                    if (m.id !== 'desactivado' && activos.length === 0) {
                        payload.potenciadoresActivos = ['SUPER_KICK', 'BIG', 'SPEED'];
                    }
                    accion('sala:config', payload);
                });
                modosWrap.appendChild(btn);
            });
            optionsEl.appendChild(modosWrap);

            const combOn = !!cfg.combinarPoderes;
            const btnComb = crearElemento('button', `lobby-md-pu-combine${combOn ? ' lobby-md-pu-combine--on' : ''}`);
            btnComb.type = 'button';
            btnComb.disabled = modoActual === 'desactivado';
            btnComb.dataset.testid = 'lobby-pu-combinar';
            btnComb.setAttribute('aria-pressed', String(combOn));
            btnComb.appendChild(crearElemento('span', 'lobby-md-pu-combine__k', 'Combinar poderes'));
            btnComb.appendChild(crearElemento('strong', 'lobby-md-pu-combine__v', combOn ? 'Activado' : 'Off'));
            btnComb.addEventListener('click', () => {
                if (!estado.sala || !puedeEditarAjusteLobby('poderes', estado.sala)) return;
                accion('sala:config', { combinarPoderes: !estado.sala.config.combinarPoderes });
            });
            optionsEl.appendChild(btnComb);
            return;
        }

        if (ajuste === 'tiroEfecto' || ajuste === 'tiroPotente') {
            const esPower = ajuste === 'tiroPotente';
            const aj = obtenerAjustesTiroSala(cfg);
            const incluidoEstadio = !!(mapa.esEstadioEspecial && mapa.mecanicas && mapa.mecanicas[esPower ? 'powerShot' : 'comba']);
            const activo = incluidoEstadio || !!(esPower ? cfg.tiroPotente : cfg.tiroEfecto);

            if (titleEl) titleEl.textContent = esPower ? 'Tiro potente (PowerShot)' : 'Tiro con efecto (Comba)';
            if (scopeEl) { scopeEl.textContent = 'Sala'; scopeEl.dataset.scope = 'room'; }
            if (hintEl) { hintEl.textContent = ''; hintEl.hidden = true; }
            optionsEl.dataset.layout = 'shot';

            const previewWrap = crearElemento('div', 'lobby-md-shot-preview');
            previewWrap.dataset.testid = esPower ? 'preview-tiro-potente' : 'preview-tiro-efecto';
            const canvas = document.createElement('canvas');
            canvas.className = 'lobby-md-shot-preview__canvas';
            previewWrap.appendChild(canvas);

            const hud = crearElemento('div', 'lobby-md-shot-preview__hud');
            const tag = crearElemento('span', 'lobby-md-shot-preview__tag');
            tag.appendChild(crearElemento('span', 'lobby-md-shot-preview__dot'));
            tag.appendChild(document.createTextNode('Vista previa'));
            const metricEl = crearElemento(
                'span',
                'lobby-md-shot-preview__metric',
                esPower
                    ? `${aj.potenciaFuerza.toFixed(2)}× · ${tiempoCargaPotenteSeg(aj.potenciaVelocidadCarga).toFixed(2)}s`
                    : `${Math.round(aj.efectoIntensidad * 100)}%`
            );
            hud.appendChild(tag);
            hud.appendChild(metricEl);
            previewWrap.appendChild(hud);
            optionsEl.appendChild(previewWrap);

            const toggleBtn = crearElemento('button', `lobby-md-pu-combine${activo ? ' lobby-md-pu-combine--on' : ''}`);
            toggleBtn.type = 'button';
            toggleBtn.disabled = !puedeModificar || incluidoEstadio;
            toggleBtn.dataset.testid = esPower ? 'lobby-shot-toggle-potente' : 'lobby-shot-toggle-efecto';
            toggleBtn.setAttribute('aria-pressed', String(activo));
            const toggleK = crearElemento('span', 'lobby-md-pu-combine__k', incluidoEstadio ? 'Incluido en estadio' : 'Activar en sala');
            const toggleV = crearElemento('strong', 'lobby-md-pu-combine__v', incluidoEstadio ? 'Estadio' : (activo ? 'Activado' : 'Off'));
            toggleBtn.appendChild(toggleK);
            toggleBtn.appendChild(toggleV);
            toggleBtn.addEventListener('click', () => {
                if (!estado.sala || !soyAdmin() || (estado.sala.partido && !estado.sala.partido.practica) || incluidoEstadio) return;
                if (esPower) {
                    accion('sala:config', { tiroPotente: !estado.sala.config.tiroPotente });
                } else {
                    accion('sala:config', { tiroEfecto: !estado.sala.config.tiroEfecto });
                }
            });
            optionsEl.appendChild(toggleBtn);

            const state = {
                tipo: ajuste,
                canvas,
                metricEl,
                toggleBtn,
                toggleK,
                toggleV,
                params: {
                    efectoIntensidad: aj.efectoIntensidad,
                    potenciaFuerza: aj.potenciaFuerza,
                    potenciaVelocidadCarga: aj.potenciaVelocidadCarga
                },
                sliders: [],
                rafId: 0,
                timerEnviar: 0
            };

            const enviarAjustes = (inmediato = false) => {
                if (!estado.sala || !soyAdmin() || (estado.sala.partido && !estado.sala.partido.practica)) return;
                clearTimeout(state.timerEnviar);
                const payload = esPower
                    ? {
                        potenciaFuerza: state.params.potenciaFuerza,
                        potenciaVelocidadCarga: state.params.potenciaVelocidadCarga
                    }
                    : {
                        efectoIntensidad: state.params.efectoIntensidad
                    };
                if (inmediato) {
                    accion('sala:config', payload);
                } else {
                    state.timerEnviar = setTimeout(() => {
                        accion('sala:config', payload);
                    }, 110);
                }
            };

            const agregarSlider = ({ key, label, min, max, step, cyan, testid, format }) => {
                const wrap = crearElemento('div', 'lobby-md-slider-card');
                const head = crearElemento('div', 'lobby-md-slider-card__head');
                head.appendChild(crearElemento('span', 'lobby-md-slider-card__label', label));
                const valEl = crearElemento('strong', 'lobby-md-slider-card__val', format(state.params[key]));
                head.appendChild(valEl);
                wrap.appendChild(head);

                const input = document.createElement('input');
                input.type = 'range';
                input.className = `lobby-md-slider${cyan ? ' lobby-md-slider--cyan' : ''}`;
                input.min = String(min);
                input.max = String(max);
                input.step = String(step);
                input.value = String(state.params[key]);
                input.disabled = !puedeModificar;
                input.dataset.testid = testid;
                input.setAttribute('aria-label', label);

                input.addEventListener('input', () => {
                    const v = Math.round(Number(input.value) * 100) / 100;
                    state.params[key] = v;
                    valEl.textContent = format(v);
                    metricEl.textContent = esPower
                        ? `${state.params.potenciaFuerza.toFixed(2)}× · ${tiempoCargaPotenteSeg(state.params.potenciaVelocidadCarga).toFixed(2)}s`
                        : `${Math.round(state.params.efectoIntensidad * 100)}%`;
                    enviarAjustes(false);
                });
                input.addEventListener('change', () => {
                    const v = Math.round(Number(input.value) * 100) / 100;
                    state.params[key] = v;
                    valEl.textContent = format(v);
                    enviarAjustes(true);
                });

                wrap.appendChild(input);
                optionsEl.appendChild(wrap);
                state.sliders.push({ key, input, valEl, format });
            };

            if (esPower) {
                agregarSlider({
                    key: 'potenciaFuerza',
                    label: 'Potencia del disparo',
                    min: 1.25,
                    max: 2.6,
                    step: 0.05,
                    cyan: false,
                    testid: 'slider-potencia-fuerza',
                    format: (v) => `${v.toFixed(2)}×`
                });
                agregarSlider({
                    key: 'potenciaVelocidadCarga',
                    label: 'Velocidad de carga',
                    min: 0.5,
                    max: 2.0,
                    step: 0.05,
                    cyan: false,
                    testid: 'slider-potencia-velocidad',
                    format: (v) => `${tiempoCargaPotenteSeg(v).toFixed(2)} s (${v.toFixed(2)}×)`
                });
            } else {
                agregarSlider({
                    key: 'efectoIntensidad',
                    label: 'Intensidad del efecto',
                    min: 0.4,
                    max: 2.0,
                    step: 0.05,
                    cyan: true,
                    testid: 'slider-efecto-intensidad',
                    format: (v) => {
                        const pct = Math.round(v * 100);
                        const txt = pct < 75 ? 'Suave' : (pct <= 125 ? 'Normal' : (pct <= 165 ? 'Fuerte' : 'Extrema'));
                        return `${pct}% · ${txt}`;
                    }
                });
            }

            lobbyShotPreviewState = state;
            iniciarPreviewTiroLobby(state);
        }
    }

    function abrirPickerLobbyMd(ajuste) {
        if (!estado.sala || !puedeEditarAjusteLobby(ajuste, estado.sala)) return;
        ocultarTooltipLobby();
        lobbyMdAjusteActivo = ajuste;
        renderizarPickerLobbyMd(estado.sala);
        if (estado.lobbyPopoverActivo === 'config') requestAnimationFrame(() => posicionarPopoverSidebarLobby());
    }

    let lobbyTipTimer = 0;
    let lobbyTipAnchor = null;

    function datosTooltipLobby(clave, sala) {
        const cfg = (sala && sala.config) || {};
        const admin = soyAdmin();
        const enPartidoReal = !!(sala && sala.partido && !sala.partido.practica);
        const mapa = (sala && sala.mapa) || {};
        switch (clave) {
            case 'tiempo':
                return {
                    titulo: 'Tiempo de partido',
                    scope: 'Sala',
                    desc: 'Duración total de cada partido antes del empate o victoria.',
                    meta: admin
                        ? (enPartidoReal ? 'No se cambia durante un partido en curso.' : 'Clic para elegir minutos.')
                        : 'Solo el admin puede modificarlo.'
                };
            case 'goles':
                return {
                    titulo: 'Límite de goles',
                    scope: 'Sala',
                    desc: 'El primer equipo en alcanzar esta cifra gana el partido al instante.',
                    meta: admin
                        ? (enPartidoReal ? 'No se cambia durante un partido en curso.' : 'Clic para elegir límite o sin límite.')
                        : 'Solo el admin puede modificarlo.'
                };
            case 'poderes':
                return {
                    titulo: 'Poderes en cancha',
                    scope: 'Sala',
                    desc: 'Elegí qué potenciadores aparecen (Súper tiro, Escudo, Rapidez), si salen al azar o fijos, y si se combinan.',
                    meta: mapa.hbs
                        ? 'Los mapas .hbs usan física clásica sin poderes.'
                        : (admin ? (enPartidoReal ? 'Esperá a terminar el partido.' : 'Clic para configurar poderes.') : 'Solo el admin puede modificarlo.')
                };
            case 'replays':
                return {
                    titulo: 'Replays de goles',
                    scope: 'Sala',
                    desc: 'Activa o desactiva la repetición automática en cámara lenta tras cada gol para todos.',
                    meta: admin
                        ? `Estado actual: ${cfg.replaysActivos !== false ? 'Activados' : 'Desactivados'} · Clic para alternar.`
                        : 'Ajuste global de la sala (solo admin).'
                };
            case 'resumen':
                return {
                    titulo: 'Resúmenes de partido',
                    scope: 'Jugador',
                    desc: 'Preferencia personal: muestra puntos sobre los jugadores, MVP y goles al finalizar.',
                    meta: `Solo afecta tu pantalla · ${resumenJugadorActivo() ? 'Activados' : 'Desactivados'} (clic para alternar).`
                };
            case 'privacidad':
                return {
                    titulo: 'Visibilidad de la sala',
                    scope: 'Sala',
                    desc: 'En modo Privada la sala sigue apareciendo en la lista con candado y exige contraseña (podés editarla abajo).',
                    meta: admin
                        ? (sala && sala.privada ? 'Sala privada activa · Clic para volver a Pública.' : 'Sala pública · Clic para hacerla Privada.')
                        : 'Solo el admin cambia la visibilidad.'
                };
            case 'tiroPotente': {
                const incluidoEstadio = !!(mapa.esEstadioEspecial && mapa.mecanicas && mapa.mecanicas.powerShot);
                const activo = incluidoEstadio || !!cfg.tiroPotente;
                const aj = obtenerAjustesTiroSala(cfg);
                return {
                    titulo: 'Tiro potente (PowerShot)',
                    scope: 'Sala',
                    desc: 'Mantené apretada la patada pegado a la pelota para cargarla; configurá potencia, velocidad de carga y mirá la vista previa.',
                    meta: `${incluidoEstadio ? 'Estadio' : (activo ? 'Activado' : 'Off')} · ${aj.potenciaFuerza.toFixed(2)}× · ${tiempoCargaPotenteSeg(aj.potenciaVelocidadCarga).toFixed(2)}s · Clic para abrir.`
                };
            }
            case 'tiroEfecto': {
                const incluidoEstadio = !!(mapa.esEstadioEspecial && mapa.mecanicas && mapa.mecanicas.comba);
                const activo = incluidoEstadio || !!cfg.tiroEfecto;
                const aj = obtenerAjustesTiroSala(cfg);
                return {
                    titulo: 'Tiro con efecto (Comba)',
                    scope: 'Sala',
                    desc: 'Pateá moviéndote en ángulo para darle rosca a la pelota; ajustá la intensidad del efecto y mirá la vista previa.',
                    meta: `${incluidoEstadio ? 'Estadio' : (activo ? 'Activado' : 'Off')} · Efecto ${Math.round(aj.efectoIntensidad * 100)}% · Clic para abrir.`
                };
            }
            case 'equipos':
                return {
                    titulo: 'Armado de equipos',
                    scope: 'Sala',
                    desc: 'En "Solo admin" nadie puede entrar ni mover fichas salvo el administrador.',
                    meta: cfg.equiposBloqueados
                        ? 'Actualmente bloqueado (solo admin) · Clic para liberar.'
                        : 'Actualmente libre · Clic para restringir solo al admin.'
                };
            case 'estadio':
                return {
                    titulo: 'Estadios y canchas',
                    scope: 'Sala',
                    desc: 'Abrí el selector completo para cambiar entre estadios de clubes, canchas clásicas, futsal o mapas .hbs.',
                    meta: admin ? 'Clic para elegir estadio o cancha.' : 'Clic para explorar y recomendar estadios.'
                };
            default:
                return null;
        }
    }

    function ocultarTooltipLobby() {
        clearTimeout(lobbyTipTimer);
        lobbyTipTimer = 0;
        lobbyTipAnchor = null;
        const tip = $('lobbySettingTip');
        if (tip) tip.hidden = true;
    }

    function mostrarTooltipLobby(anchor) {
        const tip = $('lobbySettingTip');
        if (!tip || !anchor || !estado.sala || !estado.panelVisible) return;
        const clave = anchor.dataset.tipKey;
        const info = datosTooltipLobby(clave, estado.sala);
        if (!info) return;

        if ($('lobbySettingTipTitle')) $('lobbySettingTipTitle').textContent = info.titulo;
        if ($('lobbySettingTipScope')) {
            $('lobbySettingTipScope').textContent = info.scope;
            $('lobbySettingTipScope').dataset.scope = info.scope === 'Jugador' ? 'player' : 'room';
        }
        if ($('lobbySettingTipDesc')) $('lobbySettingTipDesc').textContent = info.desc;
        if ($('lobbySettingTipMeta')) $('lobbySettingTipMeta').textContent = info.meta;

        tip.hidden = false;
        const rect = anchor.getBoundingClientRect();
        const tipRect = tip.getBoundingClientRect();
        const pad = 10;
        const panelEl = anchor.closest('#lobbyConfigPopoverHost') || anchor.closest('.lobby-side-panel') || anchor.closest('#lobbyMatchdayCard');
        const panelRect = panelEl ? panelEl.getBoundingClientRect() : rect;
        const enLadoDerecho = panelRect.left > window.innerWidth / 2;
        let left = enLadoDerecho
            ? (panelRect.left - tipRect.width - 10)
            : (panelRect.right + 10);
        let top = rect.top + (rect.height - tipRect.height) / 2;

        if (clave === 'equipos' || left < pad || left + tipRect.width > window.innerWidth - pad) {
            left = rect.left + (rect.width - tipRect.width) / 2;
            top = rect.top - tipRect.height - 10;
            if (top < pad) top = rect.bottom + 10;
        }
        left = Math.max(pad, Math.min(window.innerWidth - tipRect.width - pad, left));
        top = Math.max(pad, Math.min(window.innerHeight - tipRect.height - pad, top));
        tip.style.left = `${Math.round(left)}px`;
        tip.style.top = `${Math.round(top)}px`;
    }

    function iniciarTooltipsLobby() {
        document.querySelectorAll('[data-tip-key]').forEach(el => {
            el.addEventListener('pointerenter', () => {
                clearTimeout(lobbyTipTimer);
                lobbyTipAnchor = el;
                lobbyTipTimer = setTimeout(() => {
                    if (lobbyTipAnchor === el && el.isConnected && !el.hidden) {
                        mostrarTooltipLobby(el);
                    }
                }, 420);
            });
            el.addEventListener('pointerleave', ocultarTooltipLobby);
            el.addEventListener('pointerdown', ocultarTooltipLobby);
            el.addEventListener('blur', ocultarTooltipLobby);
        });
    }

    function dibujarPreviaLobby(sala) {
        if (!sala || !$('lobbyMatchdayCard')) return;
        const mapa = sala.mapa || {};
        const cfg = sala.config || {};
        const admin = soyAdmin();
        const clubMapa = (mapa.clubId && window.ClubesLaChaula)
            ? window.ClubesLaChaula.obtenerClub(mapa.clubId)
            : null;

        if ($('lobbyEstadioNombre')) {
            $('lobbyEstadioNombre').textContent = mapa.name || 'Cancha';
        }
        if ($('btnEstadioCompactoNombre')) {
            $('btnEstadioCompactoNombre').textContent = mapa.name || 'Cancha';
        }
        if ($('modalEstadiosActual')) {
            $('modalEstadiosActual').textContent = `En uso: ${mapa.name || 'Cancha'}`;
        }
        if ($('mobileConfigMeta')) {
            const nombreSala = sala.nombre || 'Sala';
            const modoSala = sala.privada ? 'Privada' : 'Pública';
            $('mobileConfigMeta').textContent = `${nombreSala} · ${modoSala}`;
        }
        if ($('mobileConfigPermiso')) {
            $('mobileConfigPermiso').textContent = admin ? 'Administrador' : 'Solo lectura';
        }
        if ($('mobileChatMeta')) {
            const nJug = Array.isArray(sala.jugadores) ? sala.jugadores.length : 0;
            $('mobileChatMeta').textContent = `${sala.nombre || 'Sala'} · ${nJug} ${nJug === 1 ? 'conectado' : 'conectados'}`;
        }
        if ($('lobbyEstadioThumb')) {
            const thumbSrc = obtenerMiniaturaMapa(mapa);
            if (thumbSrc) {
                if ($('lobbyEstadioThumb').getAttribute('src') !== thumbSrc) {
                    $('lobbyEstadioThumb').src = thumbSrc;
                }
                $('lobbyEstadioThumb').alt = `Vista previa de ${mapa.name || 'la cancha'}`;
                $('lobbyEstadioThumb').hidden = false;
            } else {
                $('lobbyEstadioThumb').hidden = true;
            }
        }
        if ($('lobbyEstadioEscudo') && $('lobbyEstadioIcon')) {
            if (clubMapa) {
                aplicarEscudoImg($('lobbyEstadioEscudo'), clubMapa);
                $('lobbyEstadioEscudo').alt = clubMapa.nombre || '';
                $('lobbyEstadioEscudo').hidden = false;
                $('lobbyEstadioIcon').setAttribute('hidden', '');
            } else {
                $('lobbyEstadioEscudo').hidden = true;
                $('lobbyEstadioIcon').removeAttribute('hidden');
            }
        }

        if ($('lobbyReglaTiempo')) {
            const mins = Number(cfg.tiempoMin) || 0;
            $('lobbyReglaTiempo').textContent = mins > 0 ? `${mins} min` : 'Libre';
        }
        if ($('lobbyReglaGoles')) {
            const goles = Number(cfg.goles) || 0;
            $('lobbyReglaGoles').textContent = goles > 0 ? `${goles}` : '∞';
        }
        if ($('lobbyReglaPoderes')) {
            if (mapa.hbs) {
                $('lobbyReglaPoderes').textContent = 'HBS';
            } else {
                const modoPot = cfg.potenciadoresModo || (cfg.powerUps ? 'aleatorio' : 'desactivado');
                const activos = Array.isArray(cfg.potenciadoresActivos) ? cfg.potenciadoresActivos : ['SUPER_KICK', 'BIG', 'SPEED'];
                if (modoPot === 'desactivado' || !activos.length) {
                    $('lobbyReglaPoderes').textContent = 'Off';
                } else {
                    const base = modoPot === 'aleatorio' ? 'Azar' : 'Fijos';
                    $('lobbyReglaPoderes').textContent = activos.length < 3 ? `${base} ${activos.length}/3` : base;
                }
            }
        }

        const replaysOn = cfg.replaysActivos !== false;
        if ($('lobbyReglaReplays')) {
            $('lobbyReglaReplays').textContent = replaysOn ? 'Activos' : 'Off';
        }
        if ($('lobbyCfgReplays')) {
            $('lobbyCfgReplays').dataset.state = replaysOn ? 'on' : 'off';
        }

        const resumenOn = resumenJugadorActivo();
        if ($('lobbyReglaResumen')) {
            $('lobbyReglaResumen').textContent = resumenOn ? 'Activos' : 'Off';
        }
        if ($('lobbyCfgResumen')) {
            $('lobbyCfgResumen').dataset.state = resumenOn ? 'on' : 'off';
        }

        const privada = !!sala.privada;
        if ($('lobbyReglaPrivacidad')) {
            $('lobbyReglaPrivacidad').textContent = privada ? 'Privada' : 'Pública';
        }
        if ($('lobbyCfgPrivacidad')) {
            $('lobbyCfgPrivacidad').dataset.state = privada ? 'locked' : 'open';
        }

        const ajTiro = obtenerAjustesTiroSala(cfg);
        const powerEstadio = !!(mapa.esEstadioEspecial && mapa.mecanicas && mapa.mecanicas.powerShot);
        const powerOn = powerEstadio || !!cfg.tiroPotente;
        if ($('lobbyReglaTiroPotente')) {
            $('lobbyReglaTiroPotente').textContent = powerEstadio
                ? `Estadio · ${ajTiro.potenciaFuerza.toFixed(1)}×`
                : (powerOn ? `On · ${ajTiro.potenciaFuerza.toFixed(1)}×` : 'Off');
        }
        if ($('lobbyCfgTiroPotente')) {
            $('lobbyCfgTiroPotente').dataset.state = powerOn ? 'on' : 'off';
        }

        const efectoEstadio = !!(mapa.esEstadioEspecial && mapa.mecanicas && mapa.mecanicas.comba);
        const efectoOn = efectoEstadio || !!cfg.tiroEfecto;
        if ($('lobbyReglaTiroEfecto')) {
            const pctEfecto = Math.round(ajTiro.efectoIntensidad * 100);
            $('lobbyReglaTiroEfecto').textContent = efectoEstadio
                ? `Estadio · ${pctEfecto}%`
                : (efectoOn ? `On · ${pctEfecto}%` : 'Off');
        }
        if ($('lobbyCfgTiroEfecto')) {
            $('lobbyCfgTiroEfecto').dataset.state = efectoOn ? 'on' : 'off';
        }

        const passRow = $('lobbyClavePrivadaRow');
        const passInput = $('lobbyClavePrivadaInput');
        const passVal = $('lobbyClavePrivadaValor');
        const passBtn = $('lobbyBtnCopiarClave');
        if (passRow) {
            if (privada) {
                passRow.hidden = false;
                if (admin) {
                    const clave = sala.clave || '';
                    if (passInput) {
                        passInput.hidden = false;
                        if (document.activeElement !== passInput) {
                            passInput.value = clave;
                        }
                    }
                    if (passVal) passVal.hidden = true;
                    if (passBtn) passBtn.hidden = !clave;
                } else {
                    if (passInput) passInput.hidden = true;
                    if (passVal) {
                        passVal.hidden = false;
                        passVal.textContent = sala.conClave ? 'Con clave' : 'Privada';
                    }
                    if (passBtn) passBtn.hidden = true;
                }
            } else {
                passRow.hidden = true;
            }
        }

        const btnSoloAdmin = $('btnSoloAdminEquipos');
        if (btnSoloAdmin) {
            const soloAdmin = !!cfg.equiposBloqueados;
            btnSoloAdmin.hidden = !admin;
            btnSoloAdmin.setAttribute('aria-pressed', String(soloAdmin));
            btnSoloAdmin.classList.toggle('tactica-admin-lock-btn--locked', soloAdmin);
            const spanTxt = btnSoloAdmin.querySelector('span');
            if (spanTxt) spanTxt.textContent = soloAdmin ? 'Solo admin' : 'Equipos libres';
            const arco = btnSoloAdmin.querySelector('svg path');
            if (arco) {
                arco.setAttribute('d', soloAdmin ? 'M8 11V7.5a4 4 0 0 1 8 0V11' : 'M8 11V7.5a4 4 0 0 1 7.6-1.7');
            }
            const btnMovilSoloAdmin = $('btnMovilSoloAdminEquipos');
            if (btnMovilSoloAdmin) {
                btnMovilSoloAdmin.hidden = !admin;
                btnMovilSoloAdmin.setAttribute('aria-pressed', String(soloAdmin));
                btnMovilSoloAdmin.classList.toggle('lobby-mobile-tactica-btn--locked', soloAdmin);
                btnMovilSoloAdmin.title = soloAdmin ? 'Solo admin arma equipos (tocar para liberar)' : 'Equipos libres (tocar para restringir a admin)';
            }
        }

        document.querySelectorAll('#lobbyMatchdayCard [data-md-setting]').forEach(btn => {
            btn.disabled = !puedeEditarAjusteLobby(btn.dataset.mdSetting, sala);
        });
        document.querySelectorAll('#lobbyMatchdayCard [data-md-toggle]').forEach(btn => {
            btn.disabled = !puedeAlternarLobby(btn.dataset.mdToggle, sala);
        });

        if (lobbyMdAjusteActivo) {
            renderizarPickerLobbyMd(sala);
            if (estado.lobbyPopoverActivo === 'config') requestAnimationFrame(() => posicionarPopoverSidebarLobby());
        }
        actualizarDorsalRapidoLobby();
        requestAnimationFrame(() => evaluarLayoutLobby());
    }

    function ciclarPresetAvatar(paso) {
        const actual = recortarAvatar($('avatarSala') ? $('avatarSala').value : avatarGuardado()) || numeroAutomaticoPropio();
        const idx = PRESETS_AVATAR.indexOf(actual);
        const base = idx === -1 ? (paso > 0 ? -1 : 0) : idx;
        const nuevo = PRESETS_AVATAR[(base + paso + PRESETS_AVATAR.length) % PRESETS_AVATAR.length];
        cambiarAvatar(nuevo);
    }

    async function cambiarAvatar(valor) {
        const avatar = guardarAvatar(valor);
        if (!estado.salaId) return;
        const respuesta = await accion('sala:avatar', { avatar });
        if (respuesta && respuesta.ok) {
            mostrarAviso($('avisoSala'), avatar ? `Tu dorsal/avatar ahora es "${avatar}".` : 'Sacaste tu avatar: se ve tu número.', 2500);
        }
    }

    function nombreGuardado() {
        return (localStorage.getItem(CLAVE_NOMBRE) || '').trim();
    }

    function leerNombre() {
        const nombre = $('nombreJugador').value.trim();
        if (!nombre) {
            mostrarAviso($('avisoSalas'), 'Primero escribí tu nombre de jugador.');
            $('nombreJugador').focus();
            return null;
        }
        localStorage.setItem(CLAVE_NOMBRE, nombre);
        return nombre;
    }

    function claveToken(salaId) {
        return `lachaula_token_${salaId}`;
    }

    function formatearTiempo(ms, haciaArriba = false) {
        const seg = haciaArriba ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
        const total = Math.max(0, seg);
        return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }

    function crearElemento(tag, clase, texto) {
        const elemento = document.createElement(tag);
        if (clase) elemento.className = clase;
        if (texto !== undefined) elemento.textContent = texto;
        return elemento;
    }

    function soyAdmin() {
        const yo = estado.sala && estado.sala.jugadores.find(jugador => jugador.id === estado.tuId);
        return !!(yo && yo.admin);
    }

    function soyHost() {
        return !!(estado.sala && estado.tuId && estado.sala.hostId === estado.tuId);
    }

    function estoyParticipandoEnPractica(sala = estado.sala) {
        if (!sala || !sala.partido || !sala.partido.practica) return false;
        if (Array.isArray(sala.partido.practicaParticipantes)) {
            return sala.partido.practicaParticipantes.includes(estado.tuId);
        }
        const yo = Array.isArray(sala.jugadores) ? sala.jugadores.find(j => j.id === estado.tuId) : null;
        return !!(yo && (yo.equipo === 'red' || yo.equipo === 'blue'));
    }

    function obtenerClubesSala(sala = estado.sala) {
        const cfg = (sala && sala.config && sala.config.clubes) || { red: 'boca', blue: 'river' };
        if (!window.ClubesLaChaula) {
            return {
                clubRed: { id: 'boca', nombre: 'Boca Juniors', sigla: 'BOC', primario: '#0f2c67', secundario: '#facc15', acento: '#ffffff' },
                clubBlue: { id: 'river', nombre: 'River Plate', sigla: 'RIV', primario: '#f8fafc', secundario: '#dc2626', acento: '#111827' }
            };
        }
        return {
            clubRed: window.ClubesLaChaula.obtenerClub(cfg.red),
            clubBlue: window.ClubesLaChaula.obtenerClub(cfg.blue)
        };
    }

    function nombreEquipoSala(equipo, sala = estado.sala) {
        if (!equipo) return 'Espectadores';
        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        if (equipo === 'red') return clubRed.nombre;
        if (equipo === 'blue') return clubBlue.nombre;
        return 'Espectadores';
    }

    function coloresEquiposSala(sala = estado.sala) {
        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        if (window.ClubesLaChaula && window.ClubesLaChaula.resolverColoresEquipos) {
            return window.ClubesLaChaula.resolverColoresEquipos(clubRed, clubBlue);
        }
        return {
            red: (clubRed && clubRed.primario) || '#0f2c67',
            blue: (clubBlue && clubBlue.primario) || '#f8fafc',
            mismoColor: false
        };
    }

    const SVG_NS = 'http://www.w3.org/2000/svg';

    function svgEl(tag, attrs = {}) {
        const el = document.createElementNS(SVG_NS, tag);
        Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
        return el;
    }

    function crearSvgIcono(tipo, opciones = {}) {
        const {
            className = 'ui-svg',
            size = 16,
            emblema = false
        } = opciones;
        const svg = svgEl('svg', {
            viewBox: '0 0 24 24',
            width: size,
            height: size,
            class: className,
            fill: 'none',
            'aria-hidden': 'true'
        });

        if (tipo === 'corona') {
            if (emblema) {
                svg.append(
                    svgEl('rect', {
                        x: 3, y: 4.5, width: 18, height: 15, rx: 4,
                        fill: '#09061b',
                        stroke: '#09061b',
                        'stroke-width': 1.4
                    }),
                    svgEl('path', {
                        d: 'M15.2 9.1 A3.8 3.8 0 1 0 15.2 14.9',
                        stroke: '#fde047',
                        'stroke-width': 2.5,
                        'stroke-linecap': 'round'
                    })
                );
            } else {
                svg.setAttribute('stroke', 'currentColor');
                svg.setAttribute('stroke-width', '2');
                svg.setAttribute('stroke-linecap', 'round');
                svg.setAttribute('stroke-linejoin', 'round');
                svg.append(
                    svgEl('rect', { x: 3.2, y: 4.6, width: 17.6, height: 14.8, rx: 3.6 }),
                    svgEl('path', { d: 'M15 9.2 A3.6 3.6 0 1 0 15 14.8', 'stroke-width': '2.3' })
                );
            }
            return svg;
        }

        if (tipo === 'mvp') {
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '1.9');
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
            svg.append(
                svgEl('path', { d: 'M7.2 4.6 H16.8 V9.8 C16.8 12.9 14.7 15.2 12 15.2 C9.3 15.2 7.2 12.9 7.2 9.8 Z' }),
                svgEl('path', { d: 'M7.2 6.4 H4.8 C4.2 6.4 3.9 6.9 4 7.6 C4.3 9.7 5.5 11 7.3 11.2' }),
                svgEl('path', { d: 'M16.8 6.4 H19.2 C19.8 6.4 20.1 6.9 20 7.6 C19.7 9.7 18.5 11 16.7 11.2' }),
                svgEl('path', { d: 'M12 15.2 V19.2 M8.4 19.6 H15.6' }),
                svgEl('polygon', {
                    points: '12,7.3 12.7,8.9 14.4,9.1 13.1,10.2 13.5,11.9 12,11 10.5,11.9 10.9,10.2 9.6,9.1 11.3,8.9',
                    fill: 'currentColor',
                    stroke: 'none'
                })
            );
            return svg;
        }

        if (tipo === 'candado-cerrado') {
            if (emblema) {
                svg.append(
                    svgEl('path', {
                        d: 'M7.5 11 V7.8 A4.5 4.5 0 0 1 16.5 7.8 V11',
                        stroke: '#fef2f2',
                        'stroke-width': 2.3,
                        'stroke-linecap': 'round'
                    }),
                    svgEl('rect', {
                        x: 4.5, y: 10.6, width: 15, height: 10.4, rx: 2.6,
                        fill: '#fef2f2',
                        stroke: '#450a0a',
                        'stroke-width': 1.3
                    }),
                    svgEl('circle', { cx: 12, cy: 15.1, r: 1.45, fill: '#7f1d1d' }),
                    svgEl('line', {
                        x1: 12, y1: 16.2, x2: 12, y2: 18.2,
                        stroke: '#7f1d1d',
                        'stroke-width': 1.8,
                        'stroke-linecap': 'round'
                    })
                );
            } else {
                svg.setAttribute('stroke', 'currentColor');
                svg.setAttribute('stroke-width', '2.1');
                svg.setAttribute('stroke-linecap', 'round');
                svg.setAttribute('stroke-linejoin', 'round');
                svg.append(
                    svgEl('rect', { x: 4.5, y: 11, width: 15, height: 10, rx: 2.5 }),
                    svgEl('path', { d: 'M8 11 V7.5 A4 4 0 0 1 16 7.5 V11' }),
                    svgEl('circle', { cx: 12, cy: 15.8, r: 1.1, fill: 'currentColor', stroke: 'none' })
                );
            }
            return svg;
        }

        if (tipo === 'candado-abierto') {
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '2.1');
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
            svg.append(
                svgEl('rect', { x: 4.5, y: 11, width: 15, height: 10, rx: 2.5 }),
                svgEl('path', { d: 'M8 11 V7.5 A4 4 0 0 1 15.6 5.8' }),
                svgEl('circle', { cx: 12, cy: 15.8, r: 1.1, fill: 'currentColor', stroke: 'none' })
            );
            return svg;
        }

        if (tipo === 'admin') {
            if (emblema) {
                svg.append(
                    svgEl('circle', {
                        cx: 12, cy: 7.8, r: 3.8,
                        fill: '#f472b6',
                        stroke: '#09061b',
                        'stroke-width': 1.5
                    }),
                    svgEl('path', {
                        d: 'M4.5 19.6 C4.5 15.6 7.7 13.4 12 13.4 C16.3 13.4 19.5 15.6 19.5 19.6',
                        fill: '#f472b6',
                        stroke: '#09061b',
                        'stroke-width': 1.5,
                        'stroke-linecap': 'round',
                        'stroke-linejoin': 'round'
                    })
                );
            } else {
                svg.setAttribute('stroke', 'currentColor');
                svg.setAttribute('stroke-width', '2.1');
                svg.setAttribute('stroke-linecap', 'round');
                svg.setAttribute('stroke-linejoin', 'round');
                svg.append(
                    svgEl('circle', { cx: 12, cy: 7.8, r: 3.6 }),
                    svgEl('path', { d: 'M4.8 19.6 C4.8 15.7 7.8 13.6 12 13.6 C16.2 13.6 19.2 15.7 19.2 19.6' })
                );
            }
            return svg;
        }

        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.1');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');

        if (tipo === 'transferir') {
            svg.append(
                svgEl('path', { d: 'M4 8 H18.5 M14.5 4.2 L18.8 8 L14.5 11.8' }),
                svgEl('path', { d: 'M20 16 H5.5 M9.5 12.2 L5.2 16 L9.5 19.8' })
            );
        } else if (tipo === 'banca') {
            svg.append(
                svgEl('rect', { x: 4, y: 7, width: 16, height: 5.2, rx: 1.4 }),
                svgEl('path', { d: 'M3.2 14.5 H20.8 M6.5 14.5 V19.5 M17.5 14.5 V19.5' })
            );
        } else if (tipo === 'solicitar') {
            svg.append(
                svgEl('path', { d: 'M15 4.5 H18.5 A2 2 0 0 1 20.5 6.5 V17.5 A2 2 0 0 1 18.5 19.5 H15' }),
                svgEl('path', { d: 'M10.5 16.2 L14.8 12 L10.5 7.8 M14.8 12 H3.5' })
            );
        } else if (tipo === 'check') {
            svg.append(svgEl('polyline', { points: '5 12.5 9.5 17 19 7' }));
        } else if (tipo === 'equis') {
            svg.append(svgEl('path', { d: 'M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5' }));
        } else if (tipo === 'sumar') {
            svg.append(
                svgEl('circle', { cx: 12, cy: 12, r: 8.8 }),
                svgEl('path', { d: 'M12 8.2 V15.8 M8.2 12 H15.8' })
            );
        } else if (tipo === 'expulsar') {
            svg.append(
                svgEl('path', { d: 'M9.5 4.5 H6 A2 2 0 0 0 4 6.5 V17.5 A2 2 0 0 0 6 19.5 H9.5' }),
                svgEl('path', { d: 'M15 16 L19.5 12 L15 8 M19.5 12 H9.5' })
            );
        } else if (tipo === 'chat') {
            svg.append(
                svgEl('path', { d: 'M4.5 6.5 H19.5 A1.8 1.8 0 0 1 21.3 8.3 V15.5 A1.8 1.8 0 0 1 19.5 17.3 H9.5 L5.2 20.4 V17.3 H4.5 A1.8 1.8 0 0 1 2.7 15.5 V8.3 A1.8 1.8 0 0 1 4.5 6.5 Z' }),
                svgEl('circle', { cx: 8.5, cy: 11.9, r: 1, fill: 'currentColor', stroke: 'none' }),
                svgEl('circle', { cx: 12, cy: 11.9, r: 1, fill: 'currentColor', stroke: 'none' }),
                svgEl('circle', { cx: 15.5, cy: 11.9, r: 1, fill: 'currentColor', stroke: 'none' })
            );
        }
        return svg;
    }

    function crearBadgeMvp(clase) {
        const badge = crearElemento('span', clase);
        badge.append(
            crearSvgIcono('mvp', { className: 'ui-svg', size: 11 }),
            crearElemento('span', '', 'MVP')
        );
        return badge;
    }

    function renderizarIconoOjo(oculto) {
        const svg = svgEl('svg', {
            viewBox: '0 0 24 24',
            width: 15,
            height: 15,
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': 2,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true'
        });
        if (oculto) {
            // Ojo con pestañas (click para mostrar contraseña)
            svg.append(
                svgEl('path', { d: 'M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z' }),
                svgEl('circle', { cx: 12, cy: 12, r: 2.8 }),
                svgEl('path', { d: 'M7 6.2L5.5 3.8 M12 5.2V2.6 M17 6.2L18.5 3.8' })
            );
        } else {
            // Pestaña cerrada / ojo tachado (click para ocultar contraseña)
            svg.append(
                svgEl('path', { d: 'M3 10.5c2.6 4 6.2 5.5 9 5.5s6.4-1.5 9-5.5' }),
                svgEl('path', { d: 'M6 13.5l-1.6 2.8 M12 16v3.2 M18 13.5l1.6 2.8 M3 4l18 16' })
            );
        }
        return svg;
    }

    function actualizarClaveSala(sala) {
        const valorEl = $('claveActual');
        const toggleBtn = $('btnToggleClave');
        const admin = soyAdmin();
        const conClave = !!(sala && sala.conClave);
        const claveVisible = !!(admin && conClave && !estado.claveOculta && sala.clave);

        if (valorEl) {
            if (!conClave) valorEl.textContent = 'Sin contraseña';
            else if (claveVisible) valorEl.textContent = sala.clave;
            else valorEl.textContent = '••••••';
        }
        if (toggleBtn) {
            toggleBtn.hidden = !admin || !conClave;
            toggleBtn.setAttribute('aria-pressed', String(claveVisible));
            toggleBtn.setAttribute('aria-label', claveVisible ? 'Ocultar contraseña' : 'Mostrar contraseña');
            toggleBtn.title = claveVisible ? 'Ocultar contraseña' : 'Mostrar contraseña';
            toggleBtn.textContent = '';
            toggleBtn.appendChild(renderizarIconoOjo(!claveVisible));
        }
        if ($('cfgClaveSala')) {
            $('cfgClaveSala').type = (admin && !estado.claveOculta) ? 'text' : 'password';
        }
    }

    /* ========================= */
    /* CONEXIÓN                  */
    /* ========================= */

    function actualizarConexion(texto, clase, titulo = '') {
        const etiqueta = $('estadoConexion');
        if (!etiqueta) return;
        etiqueta.textContent = texto;
        etiqueta.className = `online-conexion ${clase || ''}`;
        etiqueta.title = titulo || texto;
    }

    function refrescarIndicadorConexion() {
        if (!socket.connected) {
            if (estado.salaId) {
                actualizarConexion('—', 'online-conexion--mal', 'Sin conexión, reintentando…');
            } else {
                actualizarConexion('● Sin conexión, reintentando…', 'online-conexion--mal');
            }
            return;
        }
        if (estado.salaId && estado.p2p && estado.p2p.enSala) {
            if (estado.p2p.soyHost) {
                actualizarConexion('0', 'online-conexion--ok', 'Host · 0 ms');
                return;
            }
            const ms = Number.isFinite(estado.p2p.pingMs) ? String(Math.round(estado.p2p.pingMs)) : '—';
            const prefijo = estado.p2p.modo === 'p2p' ? 'P2P' : 'Relay';
            actualizarConexion(ms, 'online-conexion--ok', `${prefijo} · ${ms === '—' ? '…' : `${ms} ms`}`);
        }
    }

    socket.on('connect', async () => {
        actualizarConexion('● Conectado', 'online-conexion--ok');
        if (estado.salaId && estado.token) {
            // Se cortó y volvió: recupera su lugar en la sala.
            const respuesta = await pedir('sala:unirse', { salaId: estado.salaId, token: estado.token });
            if (respuesta.ok) entrarASala(respuesta);
            else volverALista(respuesta.error || 'Se perdió la conexión con la sala.');
            return;
        }
        pedirSalas();
        const params = new URLSearchParams(window.location.search);
        if (params.get('sala')) {
            intentarEntrarPorLink();
        } else if (params.get('autostart') === '1' && !estado.salaId) {
            const nombreAuto = nombreGuardado() || 'Jugador 1';
            $('nombreJugador').value = nombreAuto;
            const resp = await accion('sala:crear', {
                nombreJugador: nombreAuto,
                avatar: avatarGuardado(),
                nombre: `Sala de ${nombreAuto}`,
                clave: '',
                maxJugadores: 0
            });
            if (resp.ok) entrarASala(resp);
        }
    });

    socket.on('disconnect', () => actualizarConexion('● Sin conexión, reintentando…', 'online-conexion--mal'));

    setInterval(() => {
        if (!socket.connected || document.hidden) return;
        if (estado.salaId && estado.p2p && estado.p2p.enSala) {
            refrescarIndicadorConexion();
            return;
        }
        const inicio = performance.now();
        socket.emit('ping', {}, () => {
            if (!estado.salaId) {
                actualizarConexion(`● ${Math.round(performance.now() - inicio)} ms`, 'online-conexion--ok');
            }
        });
    }, 2000);

    /* ========================= */
    /* LISTA DE SALAS            */
    /* ========================= */

    async function pedirSalas() {
        const respuesta = await pedir('salas:pedir');
        if (respuesta.salas) dibujarSalas(respuesta.salas);
    }

    function dibujarSalas(salas) {
        const cuerpo = $('listaSalas');
        cuerpo.textContent = '';
        if (!salas.length) {
            const fila = crearElemento('tr');
            const celda = crearElemento('td', 'online-vacio', 'No hay salas abiertas. ¡Creá una!');
            celda.colSpan = 5;
            fila.appendChild(celda);
            cuerpo.appendChild(fila);
            return;
        }
        salas.forEach(sala => {
            const fila = crearElemento('tr', 'online-fila-sala');
            const tdNombre = crearElemento('td');
            if (sala.conClave) {
                const wrapNombre = crearElemento('span', 'online-sala-nombre');
                wrapNombre.style.display = 'inline-flex';
                wrapNombre.style.alignItems = 'center';
                wrapNombre.style.gap = '6px';
                const lockIco = crearSvgIcono('candado-cerrado', { className: 'ui-svg', size: 13 });
                lockIco.style.color = '#fbbf24';
                wrapNombre.append(lockIco, document.createTextNode(sala.nombre));
                tdNombre.appendChild(wrapNombre);
            } else {
                tdNombre.textContent = sala.nombre;
            }
            const tdMapa = crearElemento('td');
            if (sala.mapaBadge) {
                const wrapMapa = crearElemento('span', 'online-sala-mapa-wrap');
                wrapMapa.append(
                    document.createTextNode(sala.mapa),
                    crearElemento('span', 'online-sala-badge', sala.mapaBadge)
                );
                tdMapa.appendChild(wrapMapa);
            } else {
                tdMapa.textContent = sala.mapa;
            }
            fila.append(
                tdNombre,
                crearElemento('td', '', sala.sinLimite ? `${sala.jugadores}/∞` : `${sala.jugadores}/${sala.maxJugadores}`),
                tdMapa,
                crearElemento('td', sala.enJuego ? 'online-estado--juego' : '', sala.enJuego ? 'Jugando' : 'Esperando')
            );
            const celdaBoton = crearElemento('td');
            const boton = crearElemento('button', 'ssf-button online-mini', 'Entrar');
            boton.type = 'button';
            boton.disabled = sala.jugadores >= sala.maxJugadores;
            boton.addEventListener('click', () => unirse(sala.id, sala.conClave));
            celdaBoton.appendChild(boton);
            fila.appendChild(celdaBoton);
            cuerpo.appendChild(fila);
        });
    }

    socket.on('salas:lista', dibujarSalas);

    function pedirClave() {
        const dialogo = $('dialogoClave');
        $('claveIngreso').value = '';
        dialogo.returnValue = '';
        dialogo.showModal();
        $('claveIngreso').focus();
        return new Promise(resolve => {
            dialogo.addEventListener('close', () => resolve(dialogo.returnValue === 'entrar' ? $('claveIngreso').value : null), { once: true });
        });
    }

    async function unirse(salaId, conClave = false) {
        const nombreJugador = leerNombre();
        if (!nombreJugador) return;
        let clave = '';
        if (conClave) {
            clave = await pedirClave();
            if (clave === null) return;
        }
        const token = sessionStorage.getItem(claveToken(salaId)) || undefined;
        let respuesta = await pedir('sala:unirse', { salaId, nombreJugador, clave, token, avatar: avatarGuardado() });
        if (respuesta.pideClave && !conClave) {
            clave = await pedirClave();
            if (clave === null) return;
            respuesta = await pedir('sala:unirse', { salaId, nombreJugador, clave, avatar: avatarGuardado() });
        }
        if (respuesta.error) {
            mostrarAviso($('avisoSalas'), respuesta.error);
            return;
        }
        entrarASala(respuesta);
    }

    async function intentarEntrarPorLink() {
        const salaId = new URLSearchParams(window.location.search).get('sala');
        if (!salaId || estado.salaId) return;
        const token = sessionStorage.getItem(claveToken(salaId.toUpperCase()));
        if (token) {
            const respuesta = await pedir('sala:unirse', { salaId, token });
            if (respuesta.ok) {
                entrarASala(respuesta);
                return;
            }
        }
        if (!nombreGuardado()) {
            mostrarAviso($('avisoSalas'), `Te invitaron a la sala ${salaId}: escribí tu nombre y tocá "Entrar".`, 0);
            $('codigoSala').value = salaId;
            $('nombreJugador').focus();
            return;
        }
        unirse(salaId);
    }

    $('formCrear').addEventListener('submit', async evento => {
        evento.preventDefault();
        const nombreJugador = leerNombre();
        if (!nombreJugador) return;
        const respuesta = await accion('sala:crear', {
            nombreJugador,
            avatar: avatarGuardado(),
            nombre: $('nombreSala').value,
            clave: $('claveSala').value,
            maxJugadores: Number($('maxJugadores').value)
        });
        if (respuesta.ok) entrarASala(respuesta);
    });

    $('formCodigo').addEventListener('submit', evento => {
        evento.preventDefault();
        const codigo = $('codigoSala').value.trim();
        if (codigo) unirse(codigo.toUpperCase());
    });

    $('actualizarSalas').addEventListener('click', pedirSalas);
    $('volverMenu').addEventListener('click', () => { window.location.href = 'menu.html'; });

    /* ========================= */
    /* PESTAÑAS DEL PANEL        */
    /* ========================= */

    function cambiarTab(tab) {
        estado.tabActiva = 'sala';
        if ($('tabSala')) $('tabSala').hidden = false;
        if ($('tabConfig')) $('tabConfig').hidden = true;
        if (tab === 'estadios') {
            abrirModalEstadios(true);
            return;
        }
        abrirModalEstadios(false);
        if (estado.sala) {
            intentarAnimarPuntosFormacion(estado.sala);
        }
    }

    /* ========================= */
    /* ENTRAR / SALIR DE LA SALA */
    /* ========================= */

    function entrarASala(respuesta) {
        estado.salaId = respuesta.salaId;
        estado.tuId = respuesta.tuId;
        estado.token = respuesta.token;
        estado.claveOculta = true;
        estado.mapaPreviewLocalId = null;
        estado.recomendacionesDescartadas.clear();
        estado.recIndice = 0;
        estado.enGameover = false;
        if ($('avatarSala')) $('avatarSala').value = avatarGuardado();
        reiniciarRed();
        if (Array.isArray(respuesta.estadiosClubes)) {
            estado.estadiosClubes = respuesta.estadiosClubes;
        }
        if (respuesta.mapas) estado.mapasBase = respuesta.mapas;
        if (Array.isArray(respuesta.mapasCustom)) estado.mapasCustom = respuesta.mapasCustom;
        reconstruirMapas();
        sessionStorage.setItem(claveToken(respuesta.salaId), respuesta.token);
        history.replaceState(null, '', `?sala=${respuesta.salaId}`);
        $('vistaSalas').hidden = true;
        $('vistaSala').hidden = false;
        document.body.classList.add('online--en-sala');
        window.scrollTo(0, 0);
        if (!respuesta.reconectado) {
            $('chatMensajes').textContent = '';
            if ($('chatPreviewFeed')) $('chatPreviewFeed').textContent = '';
            if ($('mobileChatLista')) $('mobileChatLista').textContent = '';
            if ($('mobileChatVacio')) $('mobileChatVacio').hidden = false;
            if (window.ChatEstadoOnline) window.ChatEstadoOnline.reiniciarEstadoChat(estado.chat);
            limpiarNotificaciones();
            if (motorPartido) motorPartido.reiniciarTodo();
        }
        const conexionEl = $('estadoConexion');
        const conexionSlot = $('hudConexionSlot');
        if (conexionEl && conexionSlot) conexionSlot.appendChild(conexionEl);
        cambiarTab('sala');
        actualizarSala(respuesta.sala);
        const p = respuesta.sala.partido;
        const estoyEnJuego = !!(p && (!p.practica || (Array.isArray(p.practicaParticipantes) && p.practicaParticipantes.includes(respuesta.tuId))));
        mostrarPanel(!estoyEnJuego);
        sincronizarUiChat();
        actualizarEstadoBody();
        programarBucle();
    }

    function volverALista(motivo) {
        detenerTickerHost();
        if (motorPartido) motorPartido.reiniciarTodo();
        if (p2p) p2p.limpiarTodo();
        if (estado.salaId) sessionStorage.removeItem(claveToken(estado.salaId));
        estado.salaId = null;
        estado.tuId = null;
        estado.token = null;
        estado.sala = null;
        salaCacheSource = null;
        datosJugadoresMap.clear();
        equiposJugadoresMap.clear();
        numerosJugadoresMap.clear();
        estado.claveOculta = true;
        estado.mapaPreviewLocalId = null;
        estado.recomendacionesDescartadas.clear();
        estado.recIndice = 0;
        clearTimeout(estado.slotAnimTimeout);
        clearTimeout(recAutoHideTimer);
        recAutoHideTimer = 0;
        if ($('chatRecomendacion')) $('chatRecomendacion').hidden = true;
        estado.enGameover = false;
        limpiarReplay();
        limpiarSpecReplay();
        reiniciarRed();
        soltarTeclas();
        limpiarDragTactica();
        limpiarNotificaciones();
        const conexionEl = $('estadoConexion');
        if (conexionEl && conexionEl.parentElement !== document.body) {
            document.body.insertBefore(conexionEl, document.body.firstChild);
        }
        const dlgSalir = $('dialogoSalirSala');
        if (dlgSalir && dlgSalir.open) dlgSalir.close('cancelar');
        cerrarMenuFormacion();
        cerrarMenuAccionTactica();
        abrirModalEstadios(false);
        cerrarPickerLobbyMd();
        cerrarPopoverSidebarLobby();
        cerrarMobileModal();
        ocultarTooltipLobby();
        ocultarStatsJugador();
        estado.pendienteNuevoLider = null;
        estado.lobbyVistaPostPartido = 'formacion';
        detenerAnimacionPuntosFormacion();
        estado.puntosAnim.claveVista = '';
        if ($('chatPreviewFeed')) $('chatPreviewFeed').textContent = '';
        if ($('mobileChatLista')) $('mobileChatLista').textContent = '';
        if ($('mobileChatVacio')) $('mobileChatVacio').hidden = false;
        if (window.ChatEstadoOnline) window.ChatEstadoOnline.reiniciarEstadoChat(estado.chat);
        sincronizarUiChat();
        history.replaceState(null, '', window.location.pathname);
        $('vistaSala').hidden = true;
        $('vistaSalas').hidden = false;
        document.body.classList.remove('online--en-sala', 'online--movil-lobby');
        estado.modoMovilLobby = false;
        actualizarIndicadorPausa(null);
        actualizarEstadoBody();
        refrescarIndicadorConexion();
        if (motivo) mostrarAviso($('avisoSalas'), motivo, 6000);
        pedirSalas();
    }

    async function salirDeSalaActual() {
        await pedir('sala:salir');
        volverALista();
    }

    function confirmarSalirDeSala() {
        if (!estado.salaId) return;
        const dialogo = $('dialogoSalirSala');
        if (!dialogo || typeof dialogo.showModal !== 'function') {
            salirDeSalaActual();
            return;
        }
        if (dialogo.open) return;
        const msg = $('salirSalaMensaje');
        if (msg) {
            const nombreSala = (estado.sala && estado.sala.nombre) ? estado.sala.nombre : 'esta sala';
            const enPartidoReal = !!(estado.sala && estado.sala.partido && !estado.sala.partido.practica);
            msg.textContent = enPartidoReal
                ? `Hay un partido en curso en "${nombreSala}". ¿Seguro que querés salir?`
                : `¿Seguro que querés salir de "${nombreSala}"?`;
        }
        soltarTeclas();
        dialogo.returnValue = 'cancelar';
        dialogo.showModal();
        dialogo.addEventListener('close', () => {
            if (dialogo.returnValue === 'salir') {
                salirDeSalaActual();
            }
        }, { once: true });
    }

    if ($('salirSala')) $('salirSala').addEventListener('click', confirmarSalirDeSala);
    if ($('panelBtnSalir')) $('panelBtnSalir').addEventListener('click', confirmarSalirDeSala);

    window.addEventListener('pagehide', () => {
        if (estado.salaId) socket.emit('sala:salir', {});
    });

    socket.on('sala:expulsado', ({ motivo }) => volverALista(motivo || 'Saliste de la sala.'));

    if ($('copiarLink')) {
        $('copiarLink').addEventListener('click', async () => {
            const link = `${window.location.origin}${window.location.pathname}?sala=${estado.salaId}`;
            try {
                await navigator.clipboard.writeText(link);
                mostrarAviso($('avisoSala'), '¡Link copiado! Pasáselo a tus amigos.');
            } catch {
                mostrarAviso($('avisoSala'), `Link de la sala: ${link}`, 10000);
            }
        });
    }

    if ($('lobbyBtnEstadio')) {
        $('lobbyBtnEstadio').addEventListener('click', () => abrirModalEstadios(true));
    }
    if ($('btnCerrarModalEstadios')) {
        $('btnCerrarModalEstadios').addEventListener('click', () => abrirModalEstadios(false));
    }
    if ($('modalEstadios')) {
        $('modalEstadios').addEventListener('click', (e) => {
            if (e.target === $('modalEstadios')) abrirModalEstadios(false);
        });
    }
    document.querySelectorAll('#lobbyMatchdayCard [data-md-setting]').forEach(btn => {
        btn.addEventListener('click', () => {
            abrirPickerLobbyMd(btn.dataset.mdSetting);
        });
    });
    document.querySelectorAll('#lobbyMatchdayCard [data-md-toggle]').forEach(btn => {
        btn.addEventListener('click', () => {
            const toggle = btn.dataset.mdToggle;
            if (!estado.sala || !puedeAlternarLobby(toggle, estado.sala)) return;
            ocultarTooltipLobby();
            if (toggle === 'replays') {
                accion('sala:config', { replaysActivos: !(estado.sala.config.replaysActivos !== false) });
            } else if (toggle === 'resumen') {
                guardarResumenJugador(!resumenJugadorActivo());
            } else if (toggle === 'privacidad') {
                const seraPrivada = !estado.sala.privada;
                if (seraPrivada) {
                    const clave = estado.sala.clave || generarClaveFacil();
                    accion('sala:config', { privada: true, clave });
                } else {
                    accion('sala:config', { privada: false, clave: '' });
                }
            } else if (toggle === 'tiroPotente') {
                accion('sala:config', { tiroPotente: !estado.sala.config.tiroPotente });
            } else if (toggle === 'tiroEfecto') {
                accion('sala:config', { tiroEfecto: !estado.sala.config.tiroEfecto });
            }
        });
    });
    if ($('btnSoloAdminEquipos')) {
        $('btnSoloAdminEquipos').addEventListener('click', () => {
            if (!estado.sala || !puedeAlternarLobby('equipos', estado.sala)) return;
            ocultarTooltipLobby();
            accion('sala:config', { equiposBloqueados: !estado.sala.config.equiposBloqueados });
        });
    }
    if ($('lobbyClavePrivadaInput')) {
        let timerClavePrivada = 0;
        const guardarClavePrivada = (valorBruto, restaurarSiVacio = false) => {
            if (!estado.sala || !soyAdmin() || !estado.sala.privada) return;
            const limpia = String(valorBruto || '').trim().slice(0, 20);
            if (!limpia) {
                if (restaurarSiVacio) {
                    $('lobbyClavePrivadaInput').value = estado.sala.clave || '';
                }
                return;
            }
            if (limpia === (estado.sala.clave || '')) return;
            accion('sala:config', { privada: true, clave: limpia });
        };
        $('lobbyClavePrivadaInput').addEventListener('input', (e) => {
            clearTimeout(timerClavePrivada);
            const val = e.target.value;
            timerClavePrivada = setTimeout(() => guardarClavePrivada(val, false), 340);
        });
        $('lobbyClavePrivadaInput').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(timerClavePrivada);
                guardarClavePrivada(e.target.value, true);
                e.target.blur();
            }
        });
        $('lobbyClavePrivadaInput').addEventListener('blur', (e) => {
            clearTimeout(timerClavePrivada);
            guardarClavePrivada(e.target.value, true);
        });
    }
    if ($('lobbyBtnCopiarClave')) {
        let timerCopiarClave = 0;
        $('lobbyBtnCopiarClave').addEventListener('click', async () => {
            const inputVal = $('lobbyClavePrivadaInput') ? $('lobbyClavePrivadaInput').value.trim() : '';
            const clave = inputVal || (estado.sala && estado.sala.clave) || '';
            if (!clave) return;
            const btn = $('lobbyBtnCopiarClave');
            try {
                await navigator.clipboard.writeText(clave);
                btn.textContent = '✓ Copiado';
                clearTimeout(timerCopiarClave);
                timerCopiarClave = setTimeout(() => { btn.textContent = 'Copiar'; }, 1600);
            } catch {
                mostrarAviso($('avisoSala'), `Clave de la sala: ${clave}`, 5000);
            }
        });
    }
    if ($('lobbyMdPickerBack')) {
        $('lobbyMdPickerBack').addEventListener('click', () => cerrarPickerLobbyMd());
    }
    if ($('lobbyDorsalInput')) {
        let timerDorsalLobby = 0;
        $('lobbyDorsalInput').addEventListener('input', (e) => {
            clearTimeout(timerDorsalLobby);
            const val = e.target.value;
            timerDorsalLobby = setTimeout(() => {
                cambiarAvatar(val);
            }, 260);
        });
        $('lobbyDorsalInput').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(timerDorsalLobby);
                cambiarAvatar(e.target.value);
                e.target.blur();
            }
        });
    }
    iniciarTooltipsLobby();

    if ($('btnToggleClave')) {
        $('btnToggleClave').addEventListener('click', () => {
            if (!soyAdmin() || !estado.sala || !estado.sala.conClave) return;
            estado.claveOculta = !estado.claveOculta;
            actualizarClaveSala(estado.sala);
        });
    }

    /* ========================= */
    /* PANEL DE LA SALA          */
    /* ========================= */

    socket.on('sala:estado', sala => {
        if (sala.id === estado.salaId) actualizarSala(sala);
    });

    socket.on('sala:mapasCustom', mapas => {
        estado.mapasCustom = Array.isArray(mapas) ? mapas : [];
        reconstruirMapas();
        if (estado.sala) dibujarControlesAdmin(estado.sala);
    });

    socket.on('sala:recomendacionMapa', payload => {
        if (!payload || !estado.salaId || !estado.sala) return;
        const rec = payload.recomendacion || (payload.id ? payload : null);
        const lista = Array.isArray(payload.recomendaciones)
            ? payload.recomendaciones
            : (rec ? [...(estado.sala.recomendaciones || []).filter(r => r.id !== rec.id), rec] : []);
        if (rec && rec.id) estado.recomendacionesDescartadas.delete(rec.id);
        estado.sala.recomendaciones = lista;
        const visibles = obtenerRecomendacionesVisibles(estado.sala);
        estado.recIndice = Math.max(0, visibles.length - 1);
        renderizarRecomendacionChat(estado.sala);
        programarOcultarRecomendacionChat(4200);
    });

    function dimensionesCanvasViewport(mapa) {
        const wrap = canvas && canvas.parentElement;
        const rect = wrap ? wrap.getBoundingClientRect() : null;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        if (rect && rect.width > 40 && rect.height > 40) {
            let w = Math.round(rect.width * dpr);
            let h = Math.round(rect.height * dpr);
            const maxDim = 1920;
            if (w > maxDim || h > maxDim) {
                const factor = maxDim / Math.max(w, h);
                w = Math.round(w * factor);
                h = Math.round(h * factor);
            }
            return { width: Math.max(320, w), height: Math.max(200, h) };
        }
        const baseW = (mapa && mapa.width) || 1036;
        const baseH = (mapa && mapa.height) || 590;
        const fallbackW = Math.min(Math.max(640, baseW), 1440);
        const fallbackH = Math.max(360, Math.round(baseH * (fallbackW / Math.max(1, baseW))));
        return { width: fallbackW, height: fallbackH };
    }

    function actualizarSala(sala) {
        const mapaAnterior = estado.sala && estado.sala.mapa.id;
        const mapaAnchoAnterior = estado.sala && estado.sala.mapa && estado.sala.mapa.width;
        const mapaAltoAnterior = estado.sala && estado.sala.mapa && estado.sala.mapa.height;
        estado.sala = sala;
        refrescarCachesSala(sala);
        programarBucle();

        if (p2p && estado.tuId) {
            p2p.sincronizarSala(sala, estado.tuId);
        }

        if (motorPartido) {
            if (soyHost()) {
                if (motorPartido.estaActivo()) {
                    motorPartido.sincronizarConSala(sala);
                    if (motorPartido.estaActivo()) {
                        sala.partido = motorPartido.obtenerEstadoPartidoPublico();
                    } else {
                        sala.partido = null;
                        detenerTickerHost();
                    }
                } else {
                    detenerTickerHost();
                    const ultimoLocal = motorPartido.obtenerUltimoResultado();
                    if (ultimoLocal && !sala.ultimoResultado) {
                        sala.ultimoResultado = ultimoLocal;
                    }
                }
            } else if (motorPartido.estaActivo()) {
                detenerTickerHost();
                motorPartido.reiniciarTodo();
            }
        }

        if (mapaAnterior && mapaAnterior !== sala.config.mapaId) {
            estado.mapaPreviewLocalId = null;
        }
        const dimsCanvas = dimensionesCanvasViewport(sala.mapa);
        if (
            mapaAnterior !== sala.mapa.id
            || mapaAnchoAnterior !== sala.mapa.width
            || mapaAltoAnterior !== sala.mapa.height
            || canvas.width !== dimsCanvas.width
            || canvas.height !== dimsCanvas.height
        ) {
            ajustarCanvas(sala.mapa);
            dibujante.reiniciarEfectos();
        }
        $('tituloSala').textContent = sala.nombre;
        actualizarClaveSala(sala);
        dibujarEquipos(sala);
        dibujarMatchupClubes(sala);
        dibujarControlesAdmin(sala);
        dibujarUltimoResultado(sala);
        dibujarPreviaLobby(sala);
        actualizarPreviewAvatar();
        if (!sala.partido) {
            if (!(estado.replay && estado.replay.esHighlightPostPartido)) {
                limpiarReplay();
            }
            reiniciarRed();
        } else {
            actualizarUiVotosReplay();
        }
        dibujarPreview();
        actualizarEstadoBody();
    }

    function ajustarCanvas(mapa) {
        const dims = dimensionesCanvasViewport(mapa);
        if (canvas.width !== dims.width || canvas.height !== dims.height) {
            canvas.width = dims.width;
            canvas.height = dims.height;
            estado.ultimoCanchaIdleClave = '';
        }
        canvas.style.aspectRatio = '';
    }

    if (typeof ResizeObserver !== 'undefined' && canvas && canvas.parentElement) {
        const canchaResizeObserver = new ResizeObserver(() => {
            if (estado.sala && estado.sala.mapa) {
                ajustarCanvas(estado.sala.mapa);
            }
        });
        canchaResizeObserver.observe(canvas.parentElement);
    }
    window.addEventListener('resize', () => {
        if (estado.sala && estado.sala.mapa) {
            ajustarCanvas(estado.sala.mapa);
        }
    });

    function requiereDesignarNuevoLiderAlSalir(sala, yo, destinoEquipo) {
        if (!sala || !yo) return null;
        const eqOrigen = yo.equipo === 'red' || yo.equipo === 'blue' ? yo.equipo : null;
        const eqDest = destinoEquipo === 'red' || destinoEquipo === 'blue' ? destinoEquipo : null;
        if (!eqOrigen || eqOrigen === eqDest) return null;
        if (!sala.lideres || sala.lideres[eqOrigen] !== yo.id) return null;
        const companeros = (sala.jugadores || []).filter(j => j.equipo === eqOrigen && j.id !== yo.id);
        return companeros.length > 0 ? eqOrigen : null;
    }

    async function moverJugador(jugadorId, equipo, formacion = null, nuevoLiderId = null) {
        const payload = { jugadorId, equipo: equipo || null };
        if (formacion && (equipo === 'red' || equipo === 'blue')) {
            payload.formacion = formacion;
        }
        if (nuevoLiderId) {
            payload.nuevoLiderId = nuevoLiderId;
        }
        const res = await accion('sala:mover', payload);
        if (res && res.requiereNuevoLider && jugadorId === estado.tuId && res.equipoOrigen) {
            estado.pendienteNuevoLider = {
                equipoOrigen: res.equipoOrigen,
                destinoEquipo: equipo || null,
                formacion: formacion || null,
                swapTargetId: null
            };
            if (estado.sala) dibujarTactica(estado.sala);
        }
        return res;
    }

    async function iniciarCambioEquipoPropio(destinoEquipo, { formacion = null, swapTargetId = null } = {}) {
        if (!estado.sala || !estado.tuId) return;
        const yo = estado.sala.jugadores.find(j => j.id === estado.tuId);
        const eqOrigen = requiereDesignarNuevoLiderAlSalir(estado.sala, yo, destinoEquipo);
        if (eqOrigen) {
            cerrarMenuFormacion();
            cerrarMenuAccionTactica();
            estado.pendienteNuevoLider = {
                equipoOrigen: eqOrigen,
                destinoEquipo: destinoEquipo || null,
                formacion: formacion || null,
                swapTargetId: swapTargetId || null
            };
            dibujarTactica(estado.sala);
            return;
        }
        if (swapTargetId) {
            const res = await accion('sala:intercambiarTactica', { jugadorAId: estado.tuId, jugadorBId: swapTargetId });
            if (res && res.requiereNuevoLider && res.equipoOrigen) {
                estado.pendienteNuevoLider = {
                    equipoOrigen: res.equipoOrigen,
                    destinoEquipo: destinoEquipo || null,
                    formacion: null,
                    swapTargetId
                };
                if (estado.sala) dibujarTactica(estado.sala);
            }
            return;
        }
        await moverJugador(estado.tuId, destinoEquipo, formacion);
    }

    let tacticaDragState = null;
    let formacionMenuAbierto = null;
    let tacticaAccionJugadorId = null;
    let ignorarClickTacticaHasta = 0;

    function crearSvgNs(tag, attrs = {}) {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
        return el;
    }

    function puntuacionActivaSala(sala) {
        if (!sala || !resumenJugadorActivo()) return null;
        if (sala.partido && !sala.partido.practica && sala.partido.puntuacion) {
            return sala.partido.puntuacion;
        }
        if (sala.ultimoResultado && sala.ultimoResultado.puntuacion) {
            return sala.ultimoResultado.puntuacion;
        }
        return null;
    }

    function obtenerClavePuntuacionPostPartido(sala) {
        if (!sala || sala.partido || !resumenJugadorActivo()) return '';
        const res = sala.ultimoResultado;
        const punt = res && res.puntuacion;
        if (!punt || !Array.isArray(punt.jugadores) || !punt.jugadores.length) return '';
        if (res.resultadoId) return `res:${res.resultadoId}`;
        return `pts:${punt.jugadores.map(j => `${j.id}:${Math.round(Number(j.puntos) || 0)}`).join(',')}`;
    }

    function buscarStatsJugador(puntuacion, jugador) {
        if (!puntuacion || !Array.isArray(puntuacion.jugadores) || !jugador) return null;
        let reg = puntuacion.jugadores.find(j => j.id && j.id === jugador.id);
        if (!reg) {
            const nombreNorm = String(jugador.nombre || '').trim().toLowerCase();
            if (nombreNorm) {
                reg = puntuacion.jugadores.find(j => String(j.nombre || '').trim().toLowerCase() === nombreNorm);
            }
        }
        if (!reg || !Number.isFinite(Number(reg.puntos))) return null;
        return {
            puntos: Math.max(0, Math.round(Number(reg.puntos))),
            goles: Math.max(0, Math.round(Number(reg.goles) || 0)),
            asistencias: Math.max(0, Math.round(Number(reg.asistencias) || 0)),
            atajadas: Math.max(0, Math.round(Number(reg.atajadas) || 0)),
            entroDeCambio: !!reg.entroDeCambio
        };
    }

    function buscarPuntosJugador(puntuacion, jugador) {
        const st = buscarStatsJugador(puntuacion, jugador);
        return st ? st.puntos : null;
    }

    function detenerAnimacionPuntosFormacion() {
        const anim = estado.puntosAnim;
        if (anim.raf) {
            cancelAnimationFrame(anim.raf);
            anim.raf = 0;
        }
        if (anim.mvpTimer) {
            clearTimeout(anim.mvpTimer);
            anim.mvpTimer = 0;
        }
        anim.enCurso = false;
        anim.mvpCelebrandoId = null;
        anim.mvpCelebrandoHasta = 0;
        document.querySelectorAll('#tabSala .tactica-token--mvp-celebrando').forEach(el => {
            el.classList.remove('tactica-token--mvp-celebrando');
        });
    }

    function activarCelebracionMvpEnDom(mvpId, duracionMs = 3600) {
        if (!mvpId) return;
        const anim = estado.puntosAnim;
        if (anim.mvpTimer) {
            clearTimeout(anim.mvpTimer);
            anim.mvpTimer = 0;
        }
        anim.mvpCelebrandoId = mvpId;
        anim.mvpCelebrandoHasta = performance.now() + duracionMs;

        const salaTab = $('tabSala');
        if (salaTab) {
            const tokens = salaTab.querySelectorAll('.tactica-token');
            tokens.forEach(token => {
                if (token.dataset.jugadorId === mvpId) {
                    token.classList.add('tactica-token--mvp-celebrando');
                }
            });
        }

        anim.mvpTimer = setTimeout(() => {
            anim.mvpTimer = 0;
            anim.mvpCelebrandoId = null;
            anim.mvpCelebrandoHasta = 0;
            document.querySelectorAll('#tabSala .tactica-token--mvp-celebrando').forEach(el => {
                el.classList.remove('tactica-token--mvp-celebrando');
            });
        }, duracionMs);
    }

    function intentarAnimarPuntosFormacion(sala) {
        if (!sala || sala.partido) return;
        if (!estado.panelVisible || estado.tabActiva !== 'sala') return;
        const tacticaActiva = !(sala.config && sala.config.modoFormacionBeta === false);
        if (!tacticaActiva) return;
        const shell = $('lobbyTacticaShell');
        if (!shell || shell.dataset.vista !== 'formacion') return;

        const clave = obtenerClavePuntuacionPostPartido(sala);
        if (!clave || estado.puntosAnim.claveVista === clave) return;

        const salaTab = $('tabSala');
        if (!salaTab) return;
        const badges = Array.from(salaTab.querySelectorAll('.tactica-token__puntos[data-puntos-objetivo]'));
        if (!badges.length) return;

        detenerAnimacionPuntosFormacion();
        estado.puntosAnim.claveVista = clave;

        const puntuacion = puntuacionActivaSala(sala);
        const mvpId = puntuacion && puntuacion.mvpId && Number(puntuacion.mvpPuntos) > 0
            ? puntuacion.mvpId
            : null;
        const reducirMovimiento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reducirMovimiento) {
            badges.forEach(b => {
                const valEl = b.querySelector('.tactica-token__puntos-val');
                if (valEl) valEl.textContent = String(Number(b.dataset.puntosObjetivo) || 0);
            });
            return;
        }

        const anim = estado.puntosAnim;
        anim.enCurso = true;
        badges.forEach(b => {
            b.classList.remove('tactica-token__puntos--listo');
            b.classList.add('tactica-token__puntos--contando');
            const valEl = b.querySelector('.tactica-token__puntos-val');
            if (valEl) valEl.textContent = '0';
        });

        const inicio = performance.now();
        const duracionMs = 1350;

        const paso = ahora => {
            if (!anim.enCurso) return;
            const t = Math.min(1, Math.max(0, (ahora - inicio) / duracionMs));
            const ease = 1 - Math.pow(1 - t, 3);
            const liveBadges = salaTab.querySelectorAll('.tactica-token__puntos[data-puntos-objetivo]');
            liveBadges.forEach(b => {
                const objetivo = Math.max(0, Number(b.dataset.puntosObjetivo) || 0);
                const valEl = b.querySelector('.tactica-token__puntos-val');
                if (valEl) {
                    valEl.textContent = String(t >= 1 ? objetivo : Math.round(objetivo * ease));
                }
            });

            if (t < 1) {
                anim.raf = requestAnimationFrame(paso);
                return;
            }

            anim.raf = 0;
            anim.enCurso = false;
            liveBadges.forEach(b => {
                b.classList.remove('tactica-token__puntos--contando');
                b.classList.add('tactica-token__puntos--listo');
            });
            if (mvpId) {
                activarCelebracionMvpEnDom(mvpId, 4200);
            }
        };

        anim.raf = requestAnimationFrame(paso);
    }

    function ocultarStatsJugador() {
        const tip = $('jugadorStatsTooltip');
        if (tip) tip.hidden = true;
    }

    function posicionarStatsTooltip(clientX, clientY) {
        const tip = $('jugadorStatsTooltip');
        if (!tip || tip.hidden) return;
        const margen = 12;
        const w = tip.offsetWidth || 294;
        const h = tip.offsetHeight || 220;
        let x = clientX + 16;
        let y = clientY + 14;
        if (x + w + margen > window.innerWidth) {
            x = Math.max(margen, clientX - w - 16);
        }
        if (y + h + margen > window.innerHeight) {
            y = Math.max(margen, window.innerHeight - h - margen);
        }
        tip.style.left = `${Math.round(x)}px`;
        tip.style.top = `${Math.round(y)}px`;
    }

    function crearRadarStatsSvg(radar, colorAcento) {
        const svg = crearSvgNs('svg', { viewBox: '0 0 116 106', class: 'jst-radar', 'aria-hidden': 'true' });
        const cx = 58;
        const cy = 54;
        const R = 34;
        const total = radar.length || 5;
        const punto = (i, r) => {
            const ang = -Math.PI / 2 + (i * 2 * Math.PI) / total;
            return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
        };

        [0.45, 0.75, 1].forEach(escala => {
            const pts = radar.map((_, i) => punto(i, R * escala).map(n => n.toFixed(1)).join(',')).join(' ');
            svg.appendChild(crearSvgNs('polygon', {
                points: pts,
                fill: 'none',
                stroke: 'rgba(255,255,255,0.12)',
                'stroke-width': 1
            }));
        });

        const abbrs = ['OF', 'CR', 'AR', 'DF', 'IM'];
        radar.forEach((item, i) => {
            const [ex, ey] = punto(i, R);
            svg.appendChild(crearSvgNs('line', {
                x1: cx, y1: cy,
                x2: ex.toFixed(1), y2: ey.toFixed(1),
                stroke: 'rgba(255,255,255,0.1)',
                'stroke-width': 1
            }));
            const [lx, ly] = punto(i, R + 11);
            const txt = crearSvgNs('text', {
                x: lx.toFixed(1),
                y: (ly + 3).toFixed(1),
                'text-anchor': 'middle',
                fill: '#94a3b8',
                'font-size': '7.5',
                'font-weight': '700'
            });
            txt.textContent = abbrs[i] || item.eje.slice(0, 2).toUpperCase();
            svg.appendChild(txt);
        });

        const dataPts = radar.map((item, i) => {
            const r = Math.max(0.08, item.valor) * R;
            return punto(i, r).map(n => n.toFixed(1)).join(',');
        }).join(' ');
        svg.appendChild(crearSvgNs('polygon', {
            points: dataPts,
            fill: colorAcento,
            'fill-opacity': '0.3',
            stroke: colorAcento,
            'stroke-width': 1.8
        }));

        radar.forEach((item, i) => {
            const [px, py] = punto(i, Math.max(0.08, item.valor) * R);
            svg.appendChild(crearSvgNs('circle', {
                cx: px.toFixed(1),
                cy: py.toFixed(1),
                r: 2.3,
                fill: '#ffffff'
            }));
        });
        return svg;
    }

    function mostrarStatsJugador(jugador, equipo, evento) {
        if (!jugador || tacticaDragState || (evento && evento.pointerType === 'touch')) return;
        const tip = $('jugadorStatsTooltip');
        const Formacion = window.FormacionOnline;
        if (!tip || !Formacion || typeof Formacion.construirResumenStatsJugador !== 'function') return;

        const sala = estado.sala;
        const puntuacion = puntuacionActivaSala(sala);
        const resumen = Formacion.construirResumenStatsJugador(jugador.id, jugador.nombre, equipo, puntuacion);
        const colores = coloresEquiposSala(sala);
        const colorAcento = equipo === 'blue' ? colores.blue : (equipo === 'red' ? colores.red : '#ec4899');
        const subEquipo = equipo === 'red' || equipo === 'blue'
            ? nombreEquipoSala(equipo, sala)
            : 'Banco de suplentes';

        tip.textContent = '';

        const head = crearElemento('div', 'jst-head');
        const identidad = crearElemento('div', 'jst-identidad');
        const nombreRow = crearElemento('div', 'jst-nombre-row');
        const lideres = (sala && sala.lideres) || {};
        const soloAdminTip = !!(sala && sala.config && sala.config.equiposBloqueados);
        const esLiderTip = !!(equipo && !soloAdminTip && lideres[equipo] === jugador.id);
        if (jugador.admin) {
            const icoAdm = crearElemento('span', 'tactica-token__rol tactica-token__rol--admin');
            icoAdm.title = 'Administrador';
            icoAdm.appendChild(crearSvgIcono('admin', { className: 'ui-svg', size: 12 }));
            nombreRow.appendChild(icoAdm);
        }
        if (esLiderTip) {
            const icoLid = crearElemento('span', 'tactica-token__rol tactica-token__rol--lider');
            icoLid.title = 'Líder del equipo';
            icoLid.appendChild(crearSvgIcono('corona', { className: 'ui-svg', size: 12 }));
            nombreRow.appendChild(icoLid);
        }
        nombreRow.appendChild(crearElemento('span', 'jst-nombre', jugador.nombre || 'Jugador'));
        if (resumen.esMvp) {
            nombreRow.appendChild(crearBadgeMvp('jst-mvp'));
        }
        identidad.append(nombreRow, crearElemento('span', 'jst-sub', subEquipo));

        const ringWrap = crearElemento('div', 'jst-ring');
        const ringSvg = crearSvgNs('svg', { viewBox: '0 0 56 56', 'aria-hidden': 'true' });
        const radio = 23.5;
        const perimetro = 2 * Math.PI * radio;
        ringSvg.appendChild(crearSvgNs('circle', {
            cx: 28, cy: 28, r: radio,
            fill: 'none', stroke: 'rgba(255,255,255,0.1)', 'stroke-width': 3
        }));
        ringSvg.appendChild(crearSvgNs('circle', {
            cx: 28, cy: 28, r: radio,
            fill: 'none',
            stroke: resumen.esMvp ? '#fbbf24' : colorAcento,
            'stroke-width': 3,
            'stroke-linecap': 'round',
            'stroke-dasharray': perimetro.toFixed(1),
            'stroke-dashoffset': (perimetro * (1 - resumen.progresoPuntos)).toFixed(1)
        }));
        const puntosTxt = String(resumen.stats.puntos);
        const valClase = puntosTxt.length >= 4
            ? 'jst-ring__val jst-ring__val--largo'
            : (puntosTxt.length === 3 ? 'jst-ring__val jst-ring__val--medio' : 'jst-ring__val');
        ringWrap.append(
            ringSvg,
            crearElemento('span', valClase, puntosTxt),
            crearElemento('span', 'jst-ring__lbl', 'PTS')
        );
        head.append(identidad, ringWrap);
        tip.appendChild(head);

        if (resumen.tieneDatos) {
            const gaRow = crearElemento('div', 'jst-ga-row');
            const golPill = crearElemento('div', 'jst-ga-chip jst-ga-chip--gol');
            golPill.append(
                crearSvgStat('pelota'),
                crearElemento('strong', 'jst-ga-chip__val', String(resumen.stats.goles || 0)),
                crearElemento('span', 'jst-ga-chip__lbl', (resumen.stats.goles || 0) === 1 ? 'Gol' : 'Goles')
            );
            const asistPill = crearElemento('div', 'jst-ga-chip jst-ga-chip--asist');
            asistPill.append(
                crearSvgStat('botines'),
                crearElemento('strong', 'jst-ga-chip__val', String(resumen.stats.asistencias || 0)),
                crearElemento('span', 'jst-ga-chip__lbl', (resumen.stats.asistencias || 0) === 1 ? 'Asistencia' : 'Asistencias')
            );
            gaRow.append(golPill, asistPill);
            tip.appendChild(gaRow);
        }

        const charts = crearElemento('div', 'jst-charts');
        charts.appendChild(crearRadarStatsSvg(resumen.radar, resumen.esMvp ? '#fbbf24' : colorAcento));

        const barras = crearElemento('div', 'jst-barras');
        resumen.barras.forEach(b => {
            const row = crearElemento('div', 'jst-bar-row');
            const track = crearElemento('div', 'jst-bar-track');
            const fill = crearElemento('div', 'jst-bar-fill');
            fill.style.width = `${Math.round(b.ratio * 100)}%`;
            if (b.valor > 0) {
                fill.style.background = `linear-gradient(90deg, ${colorAcento}, #fbbf24)`;
            }
            track.appendChild(fill);
            row.append(
                crearElemento('span', 'jst-bar-lbl', b.etiqueta),
                track,
                crearElemento('span', 'jst-bar-val', String(b.valor))
            );
            barras.appendChild(row);
        });
        charts.appendChild(barras);
        tip.appendChild(charts);

        if (!resumen.tieneDatos) {
            tip.appendChild(crearElemento('p', 'jst-empty', 'Sin estadísticas registradas aún.'));
        }

        tip.hidden = false;
        posicionarStatsTooltip(evento.clientX || 0, evento.clientY || 0);
    }

    function limpiarPreviewFormacionEnCancha() {
        const cont = $('tacticaPreviewDots');
        if (cont) cont.textContent = '';
    }

    function mostrarPreviewFormacionEnCancha(equipo, formacionId, cantidad) {
        const cont = $('tacticaPreviewDots');
        const Formacion = window.FormacionOnline;
        if (!cont || !Formacion) return;
        cont.textContent = '';
        const posiciones = Formacion.aplicarFormacionEquipo(equipo, formacionId, cantidad);
        posiciones.forEach(pos => {
            if (!pos) return;
            const dot = crearElemento('span', 'tactica-preview-dot');
            dot.style.left = `${(pos.x * 100).toFixed(2)}%`;
            dot.style.top = `${(pos.y * 100).toFixed(2)}%`;
            cont.appendChild(dot);
        });
    }

    function crearSvgPreviewFormacion(equipo, formacionId, cantidad, club) {
        const svg = crearSvgNs('svg', { viewBox: '0 0 100 60', class: 'tactica-formacion-preview', 'aria-hidden': 'true' });
        const esAzul = equipo === 'blue';
        // Fondo mitad de cancha + líneas blancas sutiles
        svg.appendChild(crearSvgNs('rect', {
            x: 3, y: 3, width: 94, height: 54, rx: 3,
            fill: 'none', stroke: 'rgba(255,255,255,0.34)', 'stroke-width': 1.4
        }));
        svg.appendChild(crearSvgNs('rect', {
            x: esAzul ? 77 : 3, y: 16, width: 20, height: 28,
            fill: 'none', stroke: 'rgba(255,255,255,0.28)', 'stroke-width': 1.2
        }));
        svg.appendChild(crearSvgNs('line', {
            x1: esAzul ? 3 : 97, y1: 3, x2: esAzul ? 3 : 97, y2: 57,
            stroke: 'rgba(255,255,255,0.4)', 'stroke-width': 1.4
        }));

        const Formacion = window.FormacionOnline;
        const posiciones = Formacion ? Formacion.aplicarFormacionEquipo(equipo, formacionId, cantidad) : [];
        const colorDot = (club && club.primario) || (esAzul ? '#38bdf8' : '#f43f5e');
        posiciones.forEach(pos => {
            if (!pos) return;
            const xNorm = esAzul ? ((pos.x - 0.5) / 0.5) : (pos.x / 0.5);
            const px = Math.max(8, Math.min(92, 5 + xNorm * 90));
            const py = Math.max(8, Math.min(52, 4 + pos.y * 52));
            svg.appendChild(crearSvgNs('circle', {
                cx: px.toFixed(1),
                cy: py.toFixed(1),
                r: cantidad >= 9 ? 3.3 : 4.2,
                fill: colorDot,
                stroke: '#ffffff',
                'stroke-width': 1.1
            }));
        });
        return svg;
    }

    function cerrarMenuFormacion() {
        formacionMenuAbierto = null;
        limpiarPreviewFormacionEnCancha();
        ['red', 'blue'].forEach(eq => {
            const btn = $(eq === 'blue' ? 'btnFormacionAzul' : 'btnFormacionRojo');
            const btnMovil = $(eq === 'blue' ? 'btnMovilFormacionAzul' : 'btnMovilFormacionRojo');
            const menu = $(eq === 'blue' ? 'menuFormacionAzul' : 'menuFormacionRojo');
            if (btn) btn.setAttribute('aria-expanded', 'false');
            if (btnMovil) btnMovil.setAttribute('aria-expanded', 'false');
            if (menu) menu.hidden = true;
        });
    }

    function limpiarDragTactica() {
        document.querySelectorAll('.tactica-token--swap-target').forEach(el => {
            el.classList.remove('tactica-token--swap-target');
        });
        if (!tacticaDragState) return;
        const { ghost, tokenEl } = tacticaDragState;
        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
        if (tokenEl) tokenEl.classList.remove('tactica-token--dragging');
        const cancha = $('tacticaCancha');
        const banco = $('tacticaBanco');
        if (cancha) cancha.classList.remove('tactica-cancha--drop-red', 'tactica-cancha--drop-blue');
        if (banco) banco.classList.remove('tactica-banco--drop');
        tacticaDragState = null;
    }

    function cerrarMenuAccionTactica() {
        tacticaAccionJugadorId = null;
        const menu = $('tacticaAccionMenu');
        if (menu) {
            menu.hidden = true;
            menu.textContent = '';
        }
    }

    function obtenerAccionesTacticaParaJugador(jugador, { sala, yo }) {
        if (!sala || !yo || !jugador) return [];
        const admin = soyAdmin();
        const lideres = sala.lideres || {};
        const solicitudes = sala.solicitudesEquipo || { red: [], blue: [] };
        const eq = jugador.equipo === 'red' || jugador.equipo === 'blue' ? jugador.equipo : null;
        const soyLiderDe = equipo => !!(equipo && lideres[equipo] === yo.id);
        const acciones = [];
        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        const nombreRojo = (clubRed && clubRed.nombreCorto) || 'Rojo';
        const nombreAzul = (clubBlue && clubBlue.nombreCorto) || 'Azul';

        if (eq) {
            const puedoGestionarEquipo = soyLiderDe(eq) || admin;
            const esLiderObjetivo = lideres[eq] === jugador.id;
            const equipoBloqueado = !!(sala.bloqueoFormacionEquipo && sala.bloqueoFormacionEquipo[eq]);
            const puedoSacarCompanero = yo.equipo === eq && !yo.bloqueadoTactica && !equipoBloqueado && !esLiderObjetivo;
            const otroEq = eq === 'red' ? 'blue' : 'red';
            const otroNombre = eq === 'red' ? nombreAzul : nombreRojo;

            if ((admin && jugador.id !== yo.id) || (puedoGestionarEquipo && !esLiderObjetivo && !jugador.admin)) {
                acciones.push({
                    id: 'bloquear',
                    icono: jugador.bloqueadoTactica ? 'candado-abierto' : 'candado-cerrado',
                    etiqueta: jugador.bloqueadoTactica ? 'Desbloquear jugador' : 'Bloquear jugador',
                    ejecutar: () => accion('sala:bloquearJugadorTactica', { jugadorId: jugador.id })
                });
            }
            if (puedoGestionarEquipo && !esLiderObjetivo) {
                acciones.push({
                    id: 'hacer-lider',
                    icono: 'corona',
                    etiqueta: 'Hacer líder',
                    ejecutar: () => accion('sala:designarLider', { jugadorId: jugador.id })
                });
            }
            if (admin) {
                acciones.push({
                    id: 'mover-otro',
                    icono: 'transferir',
                    etiqueta: `Mover a ${otroNombre}`,
                    ejecutar: () => {
                        if (jugador.id === yo.id) {
                            iniciarCambioEquipoPropio(otroEq);
                        } else {
                            moverJugador(jugador.id, otroEq);
                        }
                    }
                });
            }
            if (puedoGestionarEquipo || puedoSacarCompanero) {
                acciones.push({
                    id: 'banco',
                    icono: 'banca',
                    etiqueta: 'Mandar al banco',
                    ejecutar: () => {
                        if (jugador.id === yo.id) {
                            iniciarCambioEquipoPropio(null);
                        } else if (esLiderObjetivo && !admin) {
                            avisoActual('No podés sacar al líder del equipo.');
                        } else {
                            moverJugador(jugador.id, null);
                        }
                    }
                });
            }
        } else {
            const solicitoRojo = Array.isArray(solicitudes.red) && solicitudes.red.includes(jugador.id);
            const solicitoAzul = Array.isArray(solicitudes.blue) && solicitudes.blue.includes(jugador.id);
            const bloqueoEq = sala.bloqueoFormacionEquipo || {};
            const equiposBloqGlobal = !!(sala.config && sala.config.equiposBloqueados);
            const puedeSumarCompanero = equipo => !!(
                yo.equipo === equipo
                && !yo.bloqueadoTactica
                && !bloqueoEq[equipo]
                && !equiposBloqGlobal
            );

            if (jugador.id === yo.id) {
                const maxEq = Number(sala.maxPorEquipo) || 0;
                const cantRed = sala.jugadores.filter(j => j.equipo === 'red').length;
                const cantBlue = sala.jugadores.filter(j => j.equipo === 'blue').length;
                const bloqueadoRed = !!(equiposBloqGlobal || bloqueoEq.red || (maxEq > 0 && cantRed >= maxEq));
                const bloqueadoBlue = !!(equiposBloqGlobal || bloqueoEq.blue || (maxEq > 0 && cantBlue >= maxEq));
                if ((!admin && bloqueadoRed) || solicitoRojo) {
                    acciones.push({
                        id: 'solicitar-red',
                        icono: solicitoRojo ? 'equis' : 'solicitar',
                        etiqueta: solicitoRojo ? `Cancelar pedido (${nombreRojo})` : `Solicitar ${nombreRojo}`,
                        ejecutar: () => accion('sala:solicitarEquipo', { equipo: 'red' })
                    });
                }
                if ((!admin && bloqueadoBlue) || solicitoAzul) {
                    acciones.push({
                        id: 'solicitar-blue',
                        icono: solicitoAzul ? 'equis' : 'solicitar',
                        etiqueta: solicitoAzul ? `Cancelar pedido (${nombreAzul})` : `Solicitar ${nombreAzul}`,
                        ejecutar: () => accion('sala:solicitarEquipo', { equipo: 'blue' })
                    });
                }
            }

            if (soyLiderDe('red') || admin) {
                if (solicitoRojo) {
                    acciones.push({
                        id: 'aceptar-red',
                        icono: 'check',
                        etiqueta: `Aceptar en ${nombreRojo}`,
                        ejecutar: () => accion('sala:responderSolicitud', { jugadorId: jugador.id, equipo: 'red', aceptar: true })
                    });
                    acciones.push({
                        id: 'rechazar-red',
                        icono: 'equis',
                        etiqueta: `Rechazar (${nombreRojo})`,
                        ejecutar: () => accion('sala:responderSolicitud', { jugadorId: jugador.id, equipo: 'red', aceptar: false })
                    });
                } else if (jugador.id !== yo.id || admin) {
                    acciones.push({
                        id: 'sumar-red',
                        icono: 'sumar',
                        etiqueta: `Sumar a ${nombreRojo}`,
                        ejecutar: () => moverJugador(jugador.id, 'red')
                    });
                }
            } else if (puedeSumarCompanero('red') && jugador.id !== yo.id) {
                acciones.push({
                    id: 'sumar-red',
                    icono: 'sumar',
                    etiqueta: `Sumar a ${nombreRojo}`,
                    ejecutar: () => moverJugador(jugador.id, 'red')
                });
            }
            if (soyLiderDe('blue') || admin) {
                if (solicitoAzul) {
                    acciones.push({
                        id: 'aceptar-blue',
                        icono: 'check',
                        etiqueta: `Aceptar en ${nombreAzul}`,
                        ejecutar: () => accion('sala:responderSolicitud', { jugadorId: jugador.id, equipo: 'blue', aceptar: true })
                    });
                    acciones.push({
                        id: 'rechazar-blue',
                        icono: 'equis',
                        etiqueta: `Rechazar (${nombreAzul})`,
                        ejecutar: () => accion('sala:responderSolicitud', { jugadorId: jugador.id, equipo: 'blue', aceptar: false })
                    });
                } else if (jugador.id !== yo.id || admin) {
                    acciones.push({
                        id: 'sumar-blue',
                        icono: 'sumar',
                        etiqueta: `Sumar a ${nombreAzul}`,
                        ejecutar: () => moverJugador(jugador.id, 'blue')
                    });
                }
            } else if (puedeSumarCompanero('blue') && jugador.id !== yo.id) {
                acciones.push({
                    id: 'sumar-blue',
                    icono: 'sumar',
                    etiqueta: `Sumar a ${nombreAzul}`,
                    ejecutar: () => moverJugador(jugador.id, 'blue')
                });
            }
            if (admin) {
                acciones.push({
                    id: 'lider-red',
                    icono: 'corona',
                    etiqueta: `Líder en ${nombreRojo}`,
                    ejecutar: () => accion('sala:designarLider', { jugadorId: jugador.id, equipo: 'red' })
                });
                acciones.push({
                    id: 'lider-blue',
                    icono: 'corona',
                    etiqueta: `Líder en ${nombreAzul}`,
                    ejecutar: () => accion('sala:designarLider', { jugadorId: jugador.id, equipo: 'blue' })
                });
            }
        }

        if (admin && jugador.id !== yo.id) {
            acciones.push({
                id: 'admin',
                icono: 'admin',
                etiqueta: jugador.admin ? 'Sacar admin' : 'Dar admin',
                ejecutar: () => accion('sala:admin', { jugadorId: jugador.id })
            });
            acciones.push({
                id: 'echar',
                icono: 'expulsar',
                etiqueta: 'Echar de la sala',
                peligro: true,
                ejecutar: () => accion('sala:echar', { jugadorId: jugador.id })
            });
        }
        return acciones;
    }

    function abrirMenuAccionTactica(jugador, anchorEl, acciones, coords = null) {
        const menu = $('tacticaAccionMenu');
        if (!menu || !acciones.length || !anchorEl) return;
        cerrarMenuFormacion();
        ocultarStatsJugador();
        tacticaAccionJugadorId = jugador.id;
        menu.textContent = '';

        menu.appendChild(crearElemento('div', 'tactica-accion-menu__head', jugador.nombre));
        acciones.forEach(item => {
            const btn = crearElemento('button', 'tactica-accion-menu__item');
            btn.type = 'button';
            btn.setAttribute('role', 'menuitem');
            btn.dataset.tacticaAccion = item.id;
            if (item.peligro) btn.classList.add('tactica-accion-menu__item--danger');
            btn.append(
                crearSvgIcono(item.icono, { className: 'tactica-accion-menu__ico', size: 15 }),
                crearElemento('span', '', item.etiqueta)
            );
            btn.addEventListener('click', evento => {
                evento.stopPropagation();
                cerrarMenuAccionTactica();
                item.ejecutar();
            });
            menu.appendChild(btn);
        });

        menu.hidden = false;
        const rect = anchorEl.getBoundingClientRect();
        const mw = menu.offsetWidth || 210;
        const mh = menu.offsetHeight || 160;
        const margen = 10;
        const tieneCoords = coords && typeof coords.x === 'number' && typeof coords.y === 'number' && (coords.x > 0 || coords.y > 0);
        let left = tieneCoords ? coords.x + 8 : rect.right + 8;
        if (left + mw + margen > window.innerWidth) {
            left = Math.max(margen, tieneCoords ? coords.x - mw - 8 : rect.left - mw - 8);
        }
        let top = tieneCoords ? coords.y + 4 : rect.top - 4;
        if (top + mh + margen > window.innerHeight) {
            top = Math.max(margen, window.innerHeight - mh - margen);
        }
        left = Math.max(margen, left);
        top = Math.max(margen, top);
        menu.style.left = `${Math.round(left)}px`;
        menu.style.top = `${Math.round(top)}px`;
    }

    function manejarClickTokenTactica(jugador, equipo) {
        if (!estado.sala || !estado.tuId) return;
        const sala = estado.sala;
        const yo = sala.jugadores.find(j => j.id === estado.tuId);
        if (!yo) return;

        if (estado.pendienteNuevoLider) {
            const pend = estado.pendienteNuevoLider;
            if (equipo === pend.equipoOrigen && jugador.id !== yo.id) {
                estado.pendienteNuevoLider = null;
                if (pend.swapTargetId) {
                    accion('sala:intercambiarTactica', {
                        jugadorAId: yo.id,
                        jugadorBId: pend.swapTargetId,
                        nuevoLiderId: jugador.id
                    });
                } else {
                    moverJugador(yo.id, pend.destinoEquipo, pend.formacion, jugador.id);
                }
            } else if (jugador.id !== yo.id) {
                avisoActual('Hacé clic en un compañero de tu equipo en cancha para asignarle el puesto de líder.');
            }
            return;
        }

        if (tacticaAccionJugadorId) {
            cerrarMenuAccionTactica();
        }
    }

    function manejarContextMenuTokenTactica(jugador, anchorEl, coords) {
        if (!estado.sala || !estado.tuId || estado.pendienteNuevoLider) return;
        const sala = estado.sala;
        const yo = sala.jugadores.find(j => j.id === estado.tuId);
        if (!yo) return;
        const acciones = obtenerAccionesTacticaParaJugador(jugador, { sala, yo });
        if (acciones.length) {
            abrirMenuAccionTactica(jugador, anchorEl, acciones, coords);
        }
    }

    function crearTokenTactica(jugador, {
        equipo,
        club,
        numero,
        puedeArrastrar,
        sala,
        esBanco = false,
        esMvp = false,
        puntos = null,
        statsJugador = null,
        esLider = false,
        esBloqueado = false,
        esLiderElegible = false,
        esClickeable = false,
        solicitudTexto = ''
    }) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tactica-token';
        if (esBanco) btn.classList.add('tactica-token--bench');
        if (jugador.id === estado.tuId) btn.classList.add('tactica-token--vos');
        if (jugador.desconectado) btn.classList.add('tactica-token--desconectado');
        if (puedeArrastrar) btn.classList.add('tactica-token--draggable');
        if (esMvp) btn.classList.add('tactica-token--mvp');
        if (esLider) btn.classList.add('tactica-token--lider');
        if (esBloqueado) btn.classList.add('tactica-token--bloqueado');
        if (esLiderElegible) btn.classList.add('tactica-token--lider-elegible');
        if (esClickeable || esLiderElegible) btn.classList.add('tactica-token--clickable');
        btn.dataset.jugadorId = jugador.id;
        btn.dataset.equipo = equipo || '';
        if (jugador.admin) btn.dataset.admin = 'true';

        const tienePuntos = Number.isFinite(puntos);
        const golesJ = statsJugador ? statsJugador.goles : 0;
        const asistJ = statsJugador ? statsJugador.asistencias : 0;
        const entroDeCambio = !!(statsJugador && statsJugador.entroDeCambio);
        const extraGaLabel = `${entroDeCambio ? ', entró de cambio' : ''}${golesJ > 0 ? `, ${golesJ} ${golesJ === 1 ? 'gol' : 'goles'}` : ''}${asistJ > 0 ? `, ${asistJ} ${asistJ === 1 ? 'asistencia' : 'asistencias'}` : ''}`;
        btn.setAttribute(
            'aria-label',
            `${jugador.nombre}${jugador.admin ? ', admin' : ''}${esLider ? ', líder' : ''}${esBloqueado ? ', bloqueado' : ''}${esMvp ? ' MVP' : ''}${tienePuntos ? `, ${puntos} puntos${extraGaLabel}` : ''}${esBanco ? ' (en el banco)' : ''}${solicitudTexto ? `, solicita ${solicitudTexto}` : ''}`
        );

        const avatar = crearElemento('span', 'tactica-token__avatar');
        const disco = crearElemento('span', 'tactica-token__disco');
        const dorsal = jugador.avatar || numero || '';
        disco.textContent = dorsal;
        if (club) {
            disco.style.background = estiloCamisetaClub(club);
            const txtColor = club.texto || '#ffffff';
            disco.style.color = txtColor;
            if (txtColor !== '#ffffff') disco.style.textShadow = 'none';
            disco.style.borderColor = club.acento || '#0f172a';
        } else {
            disco.style.background = '#334155';
            disco.style.color = '#f8fafc';
            disco.style.borderColor = '#64748b';
        }
        avatar.appendChild(disco);

        const etiqueta = crearElemento('span', 'tactica-token__nombre');
        if (jugador.admin) {
            const icoAdm = crearElemento('span', 'tactica-token__rol tactica-token__rol--admin');
            icoAdm.title = 'Administrador';
            icoAdm.appendChild(crearSvgIcono('admin', { className: 'ui-svg', size: 12 }));
            etiqueta.appendChild(icoAdm);
        }
        if (esLider) {
            const icoLid = crearElemento('span', 'tactica-token__rol tactica-token__rol--lider');
            icoLid.title = 'Líder del equipo';
            icoLid.appendChild(crearSvgIcono('corona', { className: 'ui-svg', size: 12 }));
            etiqueta.appendChild(icoLid);
        }
        etiqueta.appendChild(crearElemento('span', 'tactica-token__nombre-txt', jugador.nombre));
        btn.append(avatar, etiqueta);
        if (solicitudTexto) {
            const badgeSol = crearElemento('span', 'tactica-token__solicitud');
            badgeSol.title = `Solicitó unirse a ${solicitudTexto}`;
            badgeSol.append(
                crearSvgIcono('solicitar', { className: 'ui-svg', size: 10 }),
                crearElemento('span', '', solicitudTexto)
            );
            btn.appendChild(badgeSol);
        }
        if (esBloqueado) {
            const badgeBloq = crearElemento('span', 'tactica-token__bloqueado');
            badgeBloq.title = 'Bloqueado por el líder o admin';
            badgeBloq.appendChild(crearSvgIcono('candado-cerrado', { className: 'ui-svg', size: 11, emblema: true }));
            btn.appendChild(badgeBloq);
        }
        if (tienePuntos && (golesJ > 0 || asistJ > 0)) {
            const gaWrap = crearElemento('span', 'tactica-token__ga');
            const agregarGrupoGa = (tipo, cantidad, claseExtra, singular, plural) => {
                const total = Math.max(0, Math.round(Number(cantidad) || 0));
                if (total <= 0) return;
                const item = crearElemento('span', `tactica-token__ga-item ${claseExtra}`);
                item.title = `${total} ${total === 1 ? singular : plural}`;
                if (total <= 4) {
                    item.classList.add('tactica-token__ga-item--stack');
                    for (let i = 0; i < total; i += 1) {
                        const ico = crearElemento('span', 'tactica-token__ga-ico');
                        ico.style.zIndex = String(i + 1);
                        ico.appendChild(crearSvgStat(tipo));
                        item.appendChild(ico);
                    }
                } else {
                    item.classList.add('tactica-token__ga-item--capped');
                    const ico = crearElemento('span', 'tactica-token__ga-ico');
                    ico.appendChild(crearSvgStat(tipo));
                    item.append(ico, crearElemento('span', 'tactica-token__ga-num', String(total)));
                }
                gaWrap.appendChild(item);
            };
            agregarGrupoGa('pelota', golesJ, 'tactica-token__ga-item--gol', 'gol', 'goles');
            agregarGrupoGa('botines', asistJ, 'tactica-token__ga-item--asist', 'asistencia', 'asistencias');
            if (esBanco) {
                btn.appendChild(gaWrap);
            } else {
                avatar.appendChild(gaWrap);
            }
        }
        if (tienePuntos && entroDeCambio) {
            const badgeCambio = crearElemento('span', 'tactica-token__cambio');
            badgeCambio.title = 'Entró de cambio';
            const arrowSvg = crearSvgNs('svg', { viewBox: '0 0 16 16', class: 'tactica-token__cambio-svg', 'aria-hidden': 'true' });
            arrowSvg.appendChild(crearSvgNs('path', {
                d: 'M8 12.5V3.5M4.5 7L8 3.5L11.5 7',
                fill: 'none',
                stroke: 'currentColor',
                'stroke-width': 2.2,
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round'
            }));
            badgeCambio.appendChild(arrowSvg);
            if (esBanco) {
                btn.appendChild(badgeCambio);
            } else {
                avatar.appendChild(badgeCambio);
            }
        }
        if (tienePuntos) {
            const badgePts = crearElemento('span', `tactica-token__puntos${esMvp ? ' tactica-token__puntos--mvp' : ''}`);
            badgePts.dataset.puntosObjetivo = String(puntos);
            badgePts.dataset.jugadorId = jugador.id;
            const gaTitle = `${entroDeCambio ? ' · Entró de cambio' : ''}${golesJ > 0 ? ` · ${golesJ} ${golesJ === 1 ? 'gol' : 'goles'}` : ''}${asistJ > 0 ? ` · ${asistJ} ${asistJ === 1 ? 'asistencia' : 'asistencias'}` : ''}`;
            badgePts.title = esMvp ? `MVP del último partido · ${puntos}P${gaTitle}` : `${puntos}P en el último partido${gaTitle}`;
            const valorInicial = estado.puntosAnim.enCurso ? 0 : puntos;
            badgePts.append(
                crearElemento('span', 'tactica-token__puntos-val', String(valorInicial)),
                crearElemento('span', 'tactica-token__puntos-lbl', 'P')
            );
            if (esBanco) {
                btn.appendChild(badgePts);
            } else {
                avatar.appendChild(badgePts);
            }
            if (esMvp && estado.puntosAnim.mvpCelebrandoId === jugador.id && performance.now() < estado.puntosAnim.mvpCelebrandoHasta) {
                btn.classList.add('tactica-token--mvp-celebrando');
            }
        }

        btn.addEventListener('pointerenter', evento => mostrarStatsJugador(jugador, equipo, evento));
        btn.addEventListener('pointermove', evento => {
            if (!tacticaDragState) posicionarStatsTooltip(evento.clientX, evento.clientY);
        });
        btn.addEventListener('pointerleave', () => ocultarStatsJugador());

        btn.addEventListener('click', evento => {
            if (performance.now() < ignorarClickTacticaHasta) return;
            evento.stopPropagation();
            manejarClickTokenTactica(jugador, equipo);
        });

        btn.addEventListener('contextmenu', evento => {
            evento.preventDefault();
            evento.stopPropagation();
            if (tacticaDragState && tacticaDragState.moved) return;
            manejarContextMenuTokenTactica(jugador, btn, { x: evento.clientX, y: evento.clientY });
        });

        if (puedeArrastrar) {
            btn.addEventListener('pointerdown', evento => {
                if (evento.button && evento.button !== 0) return;
                if (!estado.sala || (estado.sala.config && estado.sala.config.modoFormacionBeta === false)) return;
                evento.preventDefault();
                ocultarStatsJugador();
                cerrarMenuAccionTactica();
                limpiarDragTactica();

                const ghost = document.createElement('div');
                ghost.className = 'tactica-drag-ghost';
                ghost.append(disco.cloneNode(true), etiqueta.cloneNode(true));
                ghost.style.left = `${evento.clientX}px`;
                ghost.style.top = `${evento.clientY}px`;
                document.body.appendChild(ghost);
                btn.classList.add('tactica-token--dragging');

                tacticaDragState = {
                    pointerId: evento.pointerId,
                    jugadorId: jugador.id,
                    origenEquipo: equipo || null,
                    tokenEl: btn,
                    ghost,
                    startX: evento.clientX,
                    startY: evento.clientY,
                    moved: false,
                    targetEquipo: equipo || null,
                    targetPos: null,
                    swapTargetId: null
                };
            });
        }

        return btn;
    }

    function dibujarTactica(sala) {
        const contTokens = $('tacticaTokens');
        const contBanco = $('tacticaBancoLista');
        if (!contTokens || !contBanco) return;

        const admin = soyAdmin();
        const yo = sala.jugadores.find(j => j.id === estado.tuId);
        const bloqueado = !!(sala.config && sala.config.equiposBloqueados);
        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        const puntuacion = puntuacionActivaSala(sala);
        const mvpId = puntuacion && puntuacion.mvpId && Number(puntuacion.mvpPuntos) > 0
            ? puntuacion.mvpId
            : null;

        const rojos = sala.jugadores.filter(j => j.equipo === 'red');
        const azules = sala.jugadores.filter(j => j.equipo === 'blue');
        const suplentes = sala.jugadores.filter(j => j.equipo !== 'red' && j.equipo !== 'blue');

        if ($('tacticaCuentaRojo')) {
            $('tacticaCuentaRojo').textContent = sala.maxPorEquipo ? `${rojos.length}/${sala.maxPorEquipo}` : String(rojos.length);
        }
        if ($('tacticaCuentaAzul')) {
            $('tacticaCuentaAzul').textContent = sala.maxPorEquipo ? `${azules.length}/${sala.maxPorEquipo}` : String(azules.length);
        }
        if ($('tacticaCuentaBanco')) {
            $('tacticaCuentaBanco').textContent = String(suplentes.length);
        }

        const miEquipo = yo && (yo.equipo === 'red' || yo.equipo === 'blue') ? yo.equipo : null;
        const lideres = sala.lideres || {};
        const bloqueoFormacionEquipo = sala.bloqueoFormacionEquipo || {};
        const Formacion = window.FormacionOnline;

        if (estado.pendienteNuevoLider) {
            const pend = estado.pendienteNuevoLider;
            const sigueEnEquipo = yo && yo.equipo === pend.equipoOrigen && lideres[pend.equipoOrigen] === yo.id;
            const companeros = sigueEnEquipo ? sala.jugadores.filter(j => j.equipo === pend.equipoOrigen && j.id !== yo.id) : [];
            if (!sigueEnEquipo || !companeros.length) {
                estado.pendienteNuevoLider = null;
            }
        }
        const pendLider = estado.pendienteNuevoLider;

        const canchaEl = $('tacticaCancha');
        const bannerLider = $('tacticaLiderBanner');
        const bannerLiderTexto = $('tacticaLiderBannerTexto');
        if (canchaEl) canchaEl.classList.toggle('tactica-cancha--eligiendo-lider', !!pendLider);
        if (bannerLider) {
            bannerLider.hidden = !pendLider;
            if (pendLider && bannerLiderTexto) {
                bannerLiderTexto.textContent = pendLider.destinoEquipo
                    ? 'Hacé clic en un compañero de tu equipo para asignarle el liderazgo antes de cambiar de equipo.'
                    : 'Hacé clic en un compañero de tu equipo para asignarle el puesto de líder antes de ir al banco.';
            }
        }

        if (tacticaAccionJugadorId && !sala.jugadores.some(j => j.id === tacticaAccionJugadorId)) {
            cerrarMenuAccionTactica();
        }

        const renderizarMenuFormacion = (equipo, cantidad, club) => {
            const btn = $(equipo === 'blue' ? 'btnFormacionAzul' : 'btnFormacionRojo');
            const btnMovil = $(equipo === 'blue' ? 'btnMovilFormacionAzul' : 'btnMovilFormacionRojo');
            const menu = $(equipo === 'blue' ? 'menuFormacionAzul' : 'menuFormacionRojo');
            const btnLock = $(equipo === 'blue' ? 'btnBloquearFormacionAzul' : 'btnBloquearFormacionRojo');
            const btnMovilLock = $(equipo === 'blue' ? 'btnMovilBloquearAzul' : 'btnMovilBloquearRojo');
            if (!btn || !menu) return;

            const permForm = yo && Formacion && typeof Formacion.puedeEditarFormacionEquipo === 'function'
                ? Formacion.puedeEditarFormacionEquipo({ actor: yo, equipo, sala })
                : { ok: (miEquipo === equipo) || (admin && !miEquipo), error: 'Solo podés cambiar la formación de tu propio equipo' };
            const puedeEditarEquipo = !pendLider && !!permForm.ok;
            const habilitado = puedeEditarEquipo && cantidad > 0;
            btn.disabled = !habilitado;
            btn.title = !permForm.ok
                ? (permForm.error || 'Solo podés cambiar la formación de tu propio equipo')
                : (cantidad > 0 ? `Elegir formación básica (${cantidad} jugadores)` : 'Sumá jugadores al equipo');
            if (btnMovil) {
                btnMovil.disabled = !habilitado;
                btnMovil.title = btn.title;
            }

            if (btnLock) {
                const esLiderEq = !!(!bloqueado && yo && lideres[equipo] === yo.id);
                const estaBloqEq = !!bloqueoFormacionEquipo[equipo];
                const puedeAlternar = (esLiderEq || admin) && cantidad > 0;
                const mostrarSoloLectura = !puedeAlternar && estaBloqEq && cantidad > 0;
                btnLock.hidden = !(puedeAlternar || mostrarSoloLectura);
                btnLock.disabled = !puedeAlternar || !!pendLider;
                btnLock.classList.toggle('tactica-lock-btn--locked', estaBloqEq);
                btnLock.classList.toggle('tactica-lock-btn--readonly', mostrarSoloLectura);
                btnLock.setAttribute('aria-pressed', estaBloqEq ? 'true' : 'false');
                btnLock.textContent = '';
                btnLock.append(
                    crearSvgIcono(estaBloqEq ? 'candado-cerrado' : 'candado-abierto', { className: 'ui-svg ui-svg--lock', size: 13 }),
                    crearElemento('span', '', estaBloqEq ? 'Bloqueado' : 'Libre')
                );
                btnLock.title = puedeAlternar
                    ? (estaBloqEq
                        ? 'Equipo bloqueado: todo restringido salvo para el líder y el admin (clic para desbloquear)'
                        : 'Equipo libre: cualquiera puede entrar, mover posiciones (incluido al líder) y sacar compañeros salvo al líder (clic para bloquear)')
                    : 'Equipo bloqueado: todo restringido salvo para el líder y el admin';

                if (btnMovilLock) {
                    btnMovilLock.hidden = btnLock.hidden;
                    btnMovilLock.disabled = btnLock.disabled;
                    btnMovilLock.classList.toggle('lobby-mobile-tactica-btn--locked', estaBloqEq);
                    btnMovilLock.setAttribute('aria-pressed', estaBloqEq ? 'true' : 'false');
                    btnMovilLock.title = btnLock.title;
                    btnMovilLock.textContent = '';
                    btnMovilLock.append(
                        crearSvgIcono(estaBloqEq ? 'candado-cerrado' : 'candado-abierto', { className: 'ui-svg', size: 16 })
                    );
                }
            }

            if (!habilitado && formacionMenuAbierto === equipo) {
                formacionMenuAbierto = null;
                limpiarPreviewFormacionEnCancha();
            }

            menu.textContent = '';
            if (habilitado && Formacion && typeof Formacion.obtenerFormacionesParaCantidad === 'function') {
                menu.appendChild(crearElemento('div', 'tactica-formacion-menu__head', `Formaciones (${cantidad})`));
                const opciones = Formacion.obtenerFormacionesParaCantidad(cantidad);
                opciones.forEach(preset => {
                    const op = crearElemento('button', 'tactica-formacion-opcion');
                    op.type = 'button';
                    op.setAttribute('role', 'menuitem');

                    const miniSvg = crearSvgPreviewFormacion(equipo, preset.id, cantidad, club);
                    const info = crearElemento('span', 'tactica-formacion-info');
                    info.appendChild(crearElemento('strong', '', preset.etiqueta));
                    if (preset.nombre && preset.nombre !== preset.etiqueta) {
                        info.appendChild(crearElemento('span', '', preset.nombre));
                    }
                    op.append(miniSvg, info);

                    op.addEventListener('pointerenter', () => mostrarPreviewFormacionEnCancha(equipo, preset.id, cantidad));
                    op.addEventListener('focus', () => mostrarPreviewFormacionEnCancha(equipo, preset.id, cantidad));
                    op.addEventListener('pointerleave', () => limpiarPreviewFormacionEnCancha());
                    op.addEventListener('blur', () => limpiarPreviewFormacionEnCancha());
                    op.addEventListener('click', evento => {
                        evento.stopPropagation();
                        accion('sala:aplicarFormacion', { equipo, formacionId: preset.id });
                        cerrarMenuFormacion();
                    });
                    menu.appendChild(op);
                });

                const resetOp = crearElemento('button', 'tactica-formacion-opcion tactica-formacion-opcion--reset', 'Restablecer orden');
                resetOp.type = 'button';
                resetOp.setAttribute('role', 'menuitem');
                resetOp.addEventListener('pointerenter', () => limpiarPreviewFormacionEnCancha());
                resetOp.addEventListener('click', evento => {
                    evento.stopPropagation();
                    accion('sala:resetFormacion', { equipo });
                    cerrarMenuFormacion();
                });
                menu.appendChild(resetOp);
            }

            const abierto = habilitado && formacionMenuAbierto === equipo;
            menu.hidden = !abierto;
            btn.setAttribute('aria-expanded', abierto ? 'true' : 'false');
            if (btnMovil) btnMovil.setAttribute('aria-expanded', abierto ? 'true' : 'false');
        };

        renderizarMenuFormacion('red', rojos.length, clubRed);
        renderizarMenuFormacion('blue', azules.length, clubBlue);

        const solicitudes = sala.solicitudesEquipo || { red: [], blue: [] };
        const nombreCortoRojo = (clubRed && clubRed.nombreCorto) || 'Rojo';
        const nombreCortoAzul = (clubBlue && clubBlue.nombreCorto) || 'Azul';

        document.querySelectorAll('[data-tactica-unirme]').forEach(btn => {
            const eq = btn.dataset.tacticaUnirme || '';
            if (!yo || (yo.equipo || '') === eq) {
                btn.hidden = true;
                return;
            }
            if (eq === '') {
                btn.hidden = false;
                btn.dataset.modoSolicitar = '0';
                btn.classList.remove('tactica-join-btn--solicitado');
                const txtBanco = btn.querySelector('.tactica-banco-btn__txt');
                if (txtBanco) txtBanco.textContent = 'Ir al banco';
                else btn.textContent = 'Ir al banco';
                return;
            }
            const cantEq = eq === 'red' ? rojos.length : azules.length;
            const equipoLleno = !!(sala.maxPorEquipo && sala.maxPorEquipo > 0 && cantEq >= sala.maxPorEquipo);
            const equipoBloqueado = !!bloqueoFormacionEquipo[eq];
            const puedeDirecto = admin || (!bloqueado && !equipoBloqueado && !equipoLleno);
            if (puedeDirecto) {
                btn.hidden = false;
                btn.dataset.modoSolicitar = '0';
                btn.classList.remove('tactica-join-btn--solicitado');
                btn.textContent = 'Unirme';
                btn.title = 'Unirme al equipo';
            } else if (!miEquipo) {
                const yaSolicito = Array.isArray(solicitudes[eq]) && solicitudes[eq].includes(yo.id);
                btn.hidden = false;
                btn.dataset.modoSolicitar = '1';
                btn.classList.toggle('tactica-join-btn--solicitado', yaSolicito);
                btn.textContent = '';
                btn.append(
                    crearSvgIcono(yaSolicito ? 'check' : 'solicitar', { className: 'ui-svg', size: 12 }),
                    crearElemento('span', '', yaSolicito ? 'Solicitado' : 'Solicitar')
                );
                btn.title = yaSolicito ? 'Cancelar solicitud de ingreso' : 'Solicitar unirse a este equipo';
            } else {
                btn.hidden = true;
            }
        });

        [['red', 'tacticaTeamBtnRojo', rojos.length, nombreCortoRojo], ['blue', 'tacticaTeamBtnAzul', azules.length, nombreCortoAzul]].forEach(([eq, elId, cantEq, nombreCorto]) => {
            const el = $(elId);
            if (!el) return;
            const soyDeEste = !!(yo && yo.equipo === eq);
            const equipoLleno = !!(sala.maxPorEquipo && sala.maxPorEquipo > 0 && cantEq >= sala.maxPorEquipo);
            const equipoBloqueado = !!bloqueoFormacionEquipo[eq];
            const puedeDirecto = !!(yo && !soyDeEste && (admin || (!bloqueado && !equipoBloqueado && !equipoLleno)));
            const puedeSolicitar = !!(yo && !soyDeEste && !puedeDirecto && !miEquipo);
            el.classList.toggle('tactica-pitch-team--actual', soyDeEste);
            el.classList.toggle('tactica-pitch-team--joinable', puedeDirecto || puedeSolicitar);
            el.classList.toggle('tactica-pitch-team--bloqueado', !soyDeEste && !puedeDirecto && !puedeSolicitar);
            el.dataset.modoSolicitar = puedeSolicitar ? '1' : '0';
            if (estado.modoMovilLobby) {
                el.title = soyDeEste
                    ? `Tu equipo (${nombreCorto})`
                    : (puedeDirecto ? `Tocar para unirte a ${nombreCorto}` : (puedeSolicitar ? `Solicitar ingreso a ${nombreCorto}` : `${nombreCorto} (bloqueado)`));
            }
        });

        const mostrarPuntosEnFichas = !sala.partido && !!puntuacion && Array.isArray(puntuacion.jugadores) && puntuacion.jugadores.length > 0;
        if (sala.partido) {
            detenerAnimacionPuntosFormacion();
        }
        contTokens.textContent = '';
        contBanco.textContent = '';
        const agregarEnCancha = (lista, equipo, club) => {
            lista.forEach((jugador, idx) => {
                const rawPos = jugador.formacion
                    || (Formacion ? Formacion.posicionFormacionPorDefecto(equipo, idx) : { x: equipo === 'blue' ? 0.72 : 0.28, y: 0.5 });
                const pos = Formacion ? (Formacion.clampFormacionEquipo(rawPos, equipo) || rawPos) : rawPos;
                const puedeArrastrar = !pendLider && !!(yo && Formacion && typeof Formacion.puedeMoverEnTactica === 'function'
                    ? Formacion.puedeMoverEnTactica({ actor: yo, objetivo: jugador, destinoEquipo: equipo, sala }).ok
                    : ((jugador.id === estado.tuId) || (miEquipo === equipo) || admin));
                const esLider = !bloqueado && lideres[equipo] === jugador.id;
                const esBloqueado = !!jugador.bloqueadoTactica;
                const esLiderElegible = !!(pendLider && equipo === pendLider.equipoOrigen && yo && jugador.id !== yo.id);
                const esClickeable = esLiderElegible;
                const statsJugador = mostrarPuntosEnFichas ? buscarStatsJugador(puntuacion, jugador) : null;
                const puntosJugador = statsJugador ? statsJugador.puntos : null;
                const token = crearTokenTactica(jugador, {
                    equipo,
                    club,
                    numero: String(idx + 1),
                    puedeArrastrar,
                    sala,
                    esBanco: false,
                    esMvp: !!(mvpId && jugador.id === mvpId),
                    puntos: puntosJugador,
                    statsJugador,
                    esLider,
                    esBloqueado,
                    esLiderElegible,
                    esClickeable
                });
                token.style.left = `${(pos.x * 100).toFixed(2)}%`;
                token.style.top = `${(pos.y * 100).toFixed(2)}%`;
                contTokens.appendChild(token);
            });
        };

        agregarEnCancha(rojos, 'red', clubRed);
        agregarEnCancha(azules, 'blue', clubBlue);

        if (!suplentes.length) {
            contBanco.appendChild(crearElemento('span', 'tactica-banco__vacio', 'Sin jugadores en el banco.'));
        } else {
            const soyLiderDeAlgunEquipo = !!(yo && ((lideres.red === yo.id) || (lideres.blue === yo.id)));
            const miEquipoLibre = !!(miEquipo && yo && !yo.bloqueadoTactica && !bloqueoFormacionEquipo[miEquipo] && !bloqueado);
            const hayEquipoLibreParaMi = !bloqueado && (!bloqueoFormacionEquipo.red || !bloqueoFormacionEquipo.blue);
            suplentes.forEach((jugador, idx) => {
                const puedeArrastrar = !pendLider && (admin || soyLiderDeAlgunEquipo || miEquipoLibre || (jugador.id === estado.tuId && hayEquipoLibreParaMi));
                const solRed = Array.isArray(solicitudes.red) && solicitudes.red.includes(jugador.id);
                const solBlue = Array.isArray(solicitudes.blue) && solicitudes.blue.includes(jugador.id);
                const eqPedidos = [];
                if (solRed) eqPedidos.push({ eq: 'red', nombre: nombreCortoRojo });
                if (solBlue) eqPedidos.push({ eq: 'blue', nombre: nombreCortoAzul });
                const solicitudTexto = eqPedidos.map(p => p.nombre).join('/');
                const statsJugador = mostrarPuntosEnFichas ? buscarStatsJugador(puntuacion, jugador) : null;
                const puntosJugador = statsJugador ? statsJugador.puntos : null;

                const token = crearTokenTactica(jugador, {
                    equipo: null,
                    club: null,
                    numero: String(idx + 1),
                    puedeArrastrar,
                    sala,
                    esBanco: true,
                    esMvp: !!(mvpId && jugador.id === mvpId),
                    puntos: puntosJugador,
                    statsJugador,
                    esClickeable: false,
                    solicitudTexto
                });

                const eqGestionables = eqPedidos.filter(p => admin || (yo && lideres[p.eq] === yo.id));
                if (eqGestionables.length) {
                    const row = crearElemento('div', 'tactica-banco__row');
                    row.appendChild(token);
                    const respBox = crearElemento('div', 'tactica-banco__resp');
                    eqGestionables.forEach(p => {
                        const btnOk = crearElemento('button', 'tactica-banco__resp-btn tactica-banco__resp-btn--ok');
                        btnOk.type = 'button';
                        btnOk.title = `Aceptar en ${p.nombre}`;
                        btnOk.setAttribute('aria-label', `Aceptar a ${jugador.nombre} en ${p.nombre}`);
                        btnOk.dataset.aceptarSolicitud = p.eq;
                        btnOk.dataset.jugadorId = jugador.id;
                        btnOk.appendChild(crearSvgIcono('check', { className: 'ui-svg', size: 12 }));
                        btnOk.addEventListener('click', evento => {
                            evento.stopPropagation();
                            accion('sala:responderSolicitud', { jugadorId: jugador.id, equipo: p.eq, aceptar: true });
                        });

                        const btnNo = crearElemento('button', 'tactica-banco__resp-btn tactica-banco__resp-btn--no');
                        btnNo.type = 'button';
                        btnNo.title = `Rechazar solicitud (${p.nombre})`;
                        btnNo.setAttribute('aria-label', `Rechazar solicitud de ${jugador.nombre} (${p.nombre})`);
                        btnNo.dataset.rechazarSolicitud = p.eq;
                        btnNo.dataset.jugadorId = jugador.id;
                        btnNo.appendChild(crearSvgIcono('equis', { className: 'ui-svg', size: 12 }));
                        btnNo.addEventListener('click', evento => {
                            evento.stopPropagation();
                            accion('sala:responderSolicitud', { jugadorId: jugador.id, equipo: p.eq, aceptar: false });
                        });
                        respBox.append(btnOk, btnNo);
                    });
                    row.appendChild(respBox);
                    contBanco.appendChild(row);
                } else {
                    contBanco.appendChild(token);
                }
            });
        }
    }

    function sincronizarShellTacticaYReplay(sala) {
        const tacticaActiva = !(sala && sala.config && sala.config.modoFormacionBeta === false);
        const listaBox = $('equiposListaLobby');
        const tacticaLobby = $('tacticaLobby');
        const tacticaBanco = $('tacticaBanco');
        const shell = $('lobbyTacticaShell');
        const replayBox = $('specReplayBox');
        const replaySlot = $('lobbyReplaySlot');
        const specCol = document.querySelector('.online-equipo--spec');
        const btnVolver = $('btnVolverFormaciones');
        const btnVerRep = $('btnVerRepeticionesLobby');

        if (listaBox) listaBox.hidden = tacticaActiva;
        if (tacticaLobby) tacticaLobby.hidden = !tacticaActiva;
        if (tacticaBanco) tacticaBanco.hidden = !tacticaActiva;
        if (shell) shell.hidden = !tacticaActiva;

        if (replayBox && replaySlot && specCol) {
            if (tacticaActiva) {
                if (replayBox.parentElement !== replaySlot) {
                    replaySlot.appendChild(replayBox);
                }
            } else if (replayBox.parentElement !== specCol) {
                specCol.insertBefore(replayBox, specCol.firstChild);
            }
        }

        const total = estado.specReplay.goles ? estado.specReplay.goles.length : 0;
        const tieneReplays = !!(sala && !sala.partido && estado.specReplay.abierto && total > 0);
        if (!tieneReplays) {
            estado.lobbyVistaPostPartido = 'formacion';
        }

        const vista = (tacticaActiva && tieneReplays && estado.lobbyVistaPostPartido === 'replay')
            ? 'replay'
            : 'formacion';

        if (shell) shell.dataset.vista = vista;
        if (replaySlot) replaySlot.setAttribute('aria-hidden', vista === 'replay' ? 'false' : 'true');
        if (btnVolver) btnVolver.hidden = !(tacticaActiva && tieneReplays);
        if (btnVerRep) {
            btnVerRep.hidden = !(tacticaActiva && tieneReplays);
        }
    }

    function dibujarEquipos(sala) {
        const tacticaActiva = !(sala && sala.config && sala.config.modoFormacionBeta === false);
        sincronizarShellTacticaYReplay(sala);

        if (tacticaActiva) {
            dibujarTactica(sala);
            return;
        }

        const admin = soyAdmin();
        const yo = sala.jugadores.find(jugador => jugador.id === estado.tuId);
        const columnas = ['red', '', 'blue'];
        document.querySelectorAll('.online-equipo').forEach(seccion => {
            const equipo = seccion.dataset.equipo;
            const indice = columnas.indexOf(equipo);
            const lista = seccion.querySelector('[data-lista]');
            const miembros = sala.jugadores.filter(jugador => (jugador.equipo || '') === equipo);
            lista.textContent = '';
            seccion.querySelector('[data-cuenta]').textContent = equipo && sala.maxPorEquipo ? `${miembros.length}/${sala.maxPorEquipo}` : String(miembros.length);

            miembros.forEach((jugador, posicion) => {
                const item = crearElemento('li', 'online-jugador');
                if (jugador.id === estado.tuId) item.classList.add('online-jugador--vos');
                if (jugador.desconectado) item.classList.add('online-jugador--desconectado');
                item.dataset.id = jugador.id;
                item.draggable = admin;
                item.addEventListener('pointerenter', evento => mostrarStatsJugador(jugador, equipo || null, evento));
                item.addEventListener('pointermove', evento => posicionarStatsTooltip(evento.clientX, evento.clientY));
                item.addEventListener('pointerleave', () => ocultarStatsJugador());
                const lideresLista = sala.lideres || {};
                const esLiderLista = !!(equipo && !(sala.config && sala.config.equiposBloqueados) && lideresLista[equipo] === jugador.id);
                const etiquetaAvatar = jugador.avatar ? `[${jugador.avatar}] ` : '';
                const nombre = crearElemento('span', 'online-jugador__nombre');
                if (jugador.admin) {
                    const adm = crearElemento('span', 'tactica-token__rol tactica-token__rol--admin');
                    adm.title = 'Administrador';
                    adm.appendChild(crearSvgIcono('admin', { className: 'ui-svg', size: 12 }));
                    nombre.appendChild(adm);
                }
                if (esLiderLista) {
                    const lid = crearElemento('span', 'tactica-token__rol tactica-token__rol--lider');
                    lid.title = 'Líder del equipo';
                    lid.appendChild(crearSvgIcono('corona', { className: 'ui-svg', size: 12 }));
                    nombre.appendChild(lid);
                }
                nombre.appendChild(crearElemento('span', 'online-jugador__nombre-txt', `${equipo ? `${posicion + 1}. ` : ''}${etiquetaAvatar}${jugador.nombre}`));
                item.appendChild(nombre);
                if (jugador.id === sala.hostId) item.appendChild(crearElemento('span', 'online-jugador__host', 'HOST'));
                if (jugador.escribiendo) {
                    const esc = crearElemento('span', 'online-jugador__escribiendo');
                    esc.title = 'Escribiendo…';
                    esc.appendChild(crearSvgIcono('chat', { className: 'ui-svg', size: 13 }));
                    item.appendChild(esc);
                }
                if (jugador.desconectado) item.appendChild(crearElemento('span', 'online-jugador__estado', 'reconectando…'));

                if (admin) {
                    const acciones = crearElemento('span', 'online-jugador__acciones');
                    if (indice > 0) acciones.appendChild(botonMini('◀', `Mover a ${nombreEquipoSala(columnas[indice - 1], sala)}`, () => moverJugador(jugador.id, columnas[indice - 1])));
                    if (indice < 2) acciones.appendChild(botonMini('▶', `Mover a ${nombreEquipoSala(columnas[indice + 1], sala)}`, () => moverJugador(jugador.id, columnas[indice + 1])));
                    if (jugador.id !== estado.tuId) {
                        const btnAdm = botonMini('', jugador.admin ? 'Sacar admin' : 'Dar admin', () => accion('sala:admin', { jugadorId: jugador.id }));
                        btnAdm.appendChild(crearSvgIcono('admin', { className: 'ui-svg', size: 12 }));
                        acciones.appendChild(btnAdm);

                        const btnKick = botonMini('', 'Echar de la sala', () => accion('sala:echar', { jugadorId: jugador.id }));
                        btnKick.appendChild(crearSvgIcono('expulsar', { className: 'ui-svg', size: 12 }));
                        acciones.appendChild(btnKick);
                    }
                    item.appendChild(acciones);
                }
                lista.appendChild(item);
            });

            const bloqueoEquipoLista = (sala.bloqueoFormacionEquipo && equipo) ? !!sala.bloqueoFormacionEquipo[equipo] : false;
            const puedeUnirse = yo && (yo.equipo || '') !== equipo && (equipo === '' || admin || (!sala.config.equiposBloqueados && !bloqueoEquipoLista));
            seccion.querySelector('[data-unirme]').hidden = !puedeUnirse;
        });
    }

    function botonMini(texto, titulo, alClick) {
        const boton = crearElemento('button', 'online-mini', texto);
        boton.type = 'button';
        boton.title = titulo;
        boton.setAttribute('aria-label', titulo);
        boton.addEventListener('click', alClick);
        return boton;
    }

    // Arrastrar y soltar jugadores entre columnas (solo el admin).
    document.querySelectorAll('.online-equipo').forEach(seccion => {
        seccion.addEventListener('dragover', evento => {
            if (!soyAdmin()) return;
            evento.preventDefault();
            seccion.classList.add('online-equipo--destino');
        });
        seccion.addEventListener('dragleave', () => seccion.classList.remove('online-equipo--destino'));
        seccion.addEventListener('drop', evento => {
            evento.preventDefault();
            seccion.classList.remove('online-equipo--destino');
            const jugadorId = evento.dataTransfer.getData('text/plain');
            if (jugadorId) moverJugador(jugadorId, seccion.dataset.equipo);
        });
        seccion.querySelector('[data-unirme]').addEventListener('click', () => iniciarCambioEquipoPropio(seccion.dataset.equipo || null));
    });

    document.addEventListener('dragstart', evento => {
        const item = evento.target.closest && evento.target.closest('.online-jugador');
        if (item) evento.dataTransfer.setData('text/plain', item.dataset.id);
    });

    function llenarSelect(select, opciones) {
        if (!select || select.options.length === opciones.length) return;
        select.textContent = '';
        opciones.forEach(([valor, texto]) => {
            const opcion = crearElemento('option', '', texto);
            opcion.value = String(valor);
            select.appendChild(opcion);
        });
    }

    function dibujarTamanosJugadores(sala, admin, enPartido) {
        const cont = $('tamanosJugadores');
        if (!cont) return;
        const mapaMostradoId = (!admin && estado.mapaPreviewLocalId) ? estado.mapaPreviewLocalId : sala.config.mapaId;
        const mapaMostrado = mapaPorId(mapaMostradoId) || sala.mapa;
        const esHbsActual = !!(mapaMostrado && mapaMostrado.hbs);
        const baseLista = sala.tamanos || (window.ClubesLaChaula ? window.ClubesLaChaula.TAMANOS_JUGADORES : []);
        const lista = esHbsActual
            ? [{ id: 'original', etiqueta: 'Original', nombre: 'Original', metros: 'Tamaño original del mapa' }, ...baseLista]
            : baseLista;
        const actual = sala.config.tamano || (esHbsActual ? 'original' : '5v5');
        cont.textContent = '';
        lista.forEach(t => {
            const btn = crearElemento('button', 'tamano-pill', t.etiqueta);
            btn.type = 'button';
            if (t.id === 'original') {
                btn.classList.add('tamano-pill--original');
                btn.dataset.testid = 'tamano-original';
            }
            const activo = t.id === actual;
            btn.classList.toggle('tamano-pill--activo', activo);
            btn.setAttribute('aria-pressed', String(activo));
            btn.setAttribute('aria-label', `Tamaño de estadio ${t.nombre}${t.metros ? ` (${t.metros})` : ''}`);
            btn.title = t.metros ? `${t.nombre} · ${t.metros}` : t.nombre;
            btn.disabled = !admin || enPartido;
            btn.addEventListener('click', () => {
                if (t.id !== actual) estado.ruletaAnimacion = 'pulse';
                accion('sala:config', { tamano: t.id });
            });
            cont.appendChild(btn);
        });
    }

    function dibujarControlesPotenciadores(sala, admin, enPartido, esHbs) {
        const modoPot = sala.config.potenciadoresModo || (sala.config.powerUps ? 'aleatorio' : 'desactivado');
        const activos = Array.isArray(sala.config.potenciadoresActivos)
            ? sala.config.potenciadoresActivos
            : ['SUPER_KICK', 'BIG', 'SPEED'];

        TIPOS_POWERUP.forEach(({ id, btnId }) => {
            const btn = $(btnId);
            if (!btn) return;
            const prendido = !esHbs && modoPot !== 'desactivado' && activos.includes(id);
            btn.setAttribute('aria-pressed', String(prendido));
            btn.disabled = !admin || enPartido || esHbs;
        });

        document.querySelectorAll('#cfgModoPotenciadores .mode-pill').forEach(btn => {
            const activo = btn.dataset.pumode === modoPot;
            btn.classList.toggle('mode-pill--activo', activo);
            btn.setAttribute('aria-pressed', String(activo));
            btn.disabled = !admin || enPartido || esHbs;
        });
    }

    function esEstadioDeClub(mapaId) {
        return estado.estadiosClubes.some(e => e.id === mapaId);
    }

    function dibujarControlesAdmin(sala) {
        const admin = soyAdmin();
        const enPartido = !!sala.partido;
        const enPractica = !!(enPartido && sala.partido.practica);
        const bloqueadoPorPartido = enPartido && !enPractica;
        const esHbs = !!(sala.mapa && sala.mapa.hbs);
        const esClub = esEstadioDeClub(sala.config.mapaId);

        if ($('infoNoAdmin')) $('infoNoAdmin').hidden = true;
        llenarSelect($('cfgTiempo'), sala.tiempos.map(minutos => [minutos, `${minutos} min`]));
        llenarSelect($('cfgGoles'), sala.golesValidos.map(goles => [goles, goles ? `${goles}` : 'Sin límite']));
        llenarSelect($('cfgModo'), (sala.modos || []).map(modo => [modo.id, modo.nombre]));
        $('cfgModo').value = String(sala.config.modo || 'normal');
        $('cfgTiempo').value = String(sala.config.tiempoMin);
        $('cfgGoles').value = String(sala.config.goles);
        $('cfgCombinar').checked = esHbs ? false : !!sala.config.combinarPoderes;
        $('cfgBloqueo').checked = sala.config.equiposBloqueados;
        if ($('cfgReplays')) {
            $('cfgReplays').checked = sala.config.replaysActivos !== false;
            $('cfgReplays').disabled = !admin;
        }
        if ($('cfgResumen')) {
            $('cfgResumen').checked = resumenJugadorActivo();
            $('cfgResumen').disabled = false;
        }

        $('cfgModo').disabled = !admin || bloqueadoPorPartido || esHbs;
        ['cfgTiempo', 'cfgGoles'].forEach(id => { $(id).disabled = !admin || bloqueadoPorPartido; });
        const modoPot = sala.config.potenciadoresModo || (sala.config.powerUps ? 'aleatorio' : 'desactivado');
        $('cfgCombinar').disabled = !admin || bloqueadoPorPartido || esHbs || modoPot === 'desactivado';
        $('cfgBloqueo').disabled = !admin;

        const esPrivada = !!sala.privada;
        if ($('cfgSalaPublica') && $('cfgSalaPrivada')) {
            $('cfgSalaPublica').classList.toggle('mode-pill--activo', !esPrivada);
            $('cfgSalaPrivada').classList.toggle('mode-pill--activo', esPrivada);
            $('cfgSalaPublica').setAttribute('aria-pressed', String(!esPrivada));
            $('cfgSalaPrivada').setAttribute('aria-pressed', String(esPrivada));
            $('cfgSalaPublica').disabled = !admin;
            $('cfgSalaPrivada').disabled = !admin;
        }
        if ($('cfgClaveSala')) {
            $('cfgClaveSala').disabled = !admin;
            $('cfgClaveSala').placeholder = sala.conClave ? 'Clave activa (vacío quita)' : 'Sin contraseña';
        }

        dibujarTamanosJugadores(sala, admin, bloqueadoPorPartido);
        dibujarControlesPotenciadores(sala, admin, bloqueadoPorPartido, esHbs);

        $('btnImportarHbs').hidden = !admin;
        $('btnImportarHbs').disabled = bloqueadoPorPartido;

        const mapaMostradoId = (!admin && estado.mapaPreviewLocalId) ? estado.mapaPreviewLocalId : sala.config.mapaId;
        const esClubMostrado = esEstadioDeClub(mapaMostradoId);
        const mapa = mapaPorId(mapaMostradoId) || sala.mapa;
        const idxClub = estado.estadiosClubes.findIndex(e => e.id === mapaMostradoId);
        const enVistaPrevia = !admin && !!estado.mapaPreviewLocalId && estado.mapaPreviewLocalId !== sala.config.mapaId;

        if ($('stadiumHeroEstado')) {
            const estEl = $('stadiumHeroEstado');
            estEl.textContent = enVistaPrevia ? 'Vista previa' : 'Cancha actual de la sala';
            estEl.classList.toggle('stadium-hero-estado--actual', !enVistaPrevia);
            estEl.classList.toggle('stadium-hero-estado--preview', enVistaPrevia);
        }

        // En la columna izquierda: lista scrolleable exclusiva de estadios de clubes; si se elige cancha del catálogo/HBS, se oculta y aparece "Volver a clubes".
        $('mapaAnterior').hidden = !esClubMostrado;
        $('mapaSiguiente').hidden = !esClubMostrado;
        $('mapaAnterior').disabled = admin ? bloqueadoPorPartido : false;
        $('mapaSiguiente').disabled = admin ? bloqueadoPorPartido : false;
        if ($('stadiumCounter')) {
            $('stadiumCounter').hidden = !esClubMostrado;
            if (esClubMostrado && estado.estadiosClubes.length) {
                $('stadiumCounter').textContent = `${Math.max(1, idxClub + 1)} / ${estado.estadiosClubes.length}`;
            }
        }
        if ($('stadiumHeroBadge')) {
            if (esClubMostrado) $('stadiumHeroBadge').textContent = 'ESTADIO DE CLUB';
            else if (mapa && mapa.hbs) $('stadiumHeroBadge').textContent = 'HAXBALL .HBS';
            else $('stadiumHeroBadge').textContent = 'CATÁLOGO';
        }
        if ($('btnVolverClubes')) {
            $('btnVolverClubes').hidden = esClubMostrado || (admin && bloqueadoPorPartido);
        }

        const heroCard = document.querySelector('.stadium-hero-card');
        const clubObj = (mapa && mapa.clubId && window.ClubesLaChaula)
            ? window.ClubesLaChaula.obtenerClub(mapa.clubId)
            : null;
        if (heroCard) {
            const acento = (clubObj && clubObj.primario) || '#ec4899';
            heroCard.style.setProperty('--stadium-accent', acento);
            heroCard.classList.toggle('stadium-hero-card--vista-previa', enVistaPrevia);
        }
        if ($('stadiumHeroCrest') && $('stadiumHeroIcon')) {
            if (clubObj) {
                aplicarEscudoImg($('stadiumHeroCrest'), clubObj);
                $('stadiumHeroCrest').alt = clubObj.nombre || '';
                $('stadiumHeroCrest').hidden = false;
                $('stadiumHeroIcon').setAttribute('hidden', '');
            } else {
                $('stadiumHeroCrest').hidden = true;
                $('stadiumHeroIcon').removeAttribute('hidden');
            }
        }

        dibujarListaEstadiosClubes(mapaMostradoId, esClubMostrado, admin, bloqueadoPorPartido, sala.config.mapaId);

        document.querySelectorAll('.online-miniatura').forEach(boton => {
            const elegida = boton.dataset.mapa === mapaMostradoId;
            const enUsoSala = boton.dataset.mapa === sala.config.mapaId;
            boton.classList.toggle('online-miniatura--elegida', elegida);
            boton.classList.toggle('online-miniatura--sala', enUsoSala);
            boton.setAttribute('aria-selected', String(elegida));
            boton.disabled = admin ? bloqueadoPorPartido : false;
        });

        $('nombreMapa').textContent = mapa ? mapa.name : '—';
        if ($('categoriaMapa')) {
            let sufijoTam = '';
            if (sala.config.tamano === 'original' && mapa && mapa.hbs) {
                sufijoTam = ' · Original (escala real)';
            } else {
                const tamObj = window.ClubesLaChaula && window.ClubesLaChaula.obtenerTamanoJugadores(sala.config.tamano || '5v5');
                sufijoTam = tamObj ? ` · ${tamObj.nombre}${tamObj.metros ? ` (${tamObj.metros})` : ''}` : '';
            }
            if (mapa && mapa.club) $('categoriaMapa').textContent = `${mapa.club} · Estadio de club${sufijoTam}`;
            else if (mapa && mapa.hbs) $('categoriaMapa').textContent = `${mapa.category || 'HaxBall'} · HaxBall .hbs${sufijoTam}`;
            else $('categoriaMapa').textContent = `Cancha del catálogo${sufijoTam}`;
        }

        if ($('btnRecomendarMapa')) {
            const btnRec = $('btnRecomendarMapa');
            btnRec.hidden = admin;
            if (!admin && mapa) {
                btnRec.title = `Recomendar "${mapa.name}" al admin`;
            }
        }

        renderizarRecomendacionChat(sala);

        if ($('hudBtnPausa')) {
            $('hudBtnPausa').disabled = !enPartido || !admin;
            $('hudBtnPausa').textContent = enPartido && sala.partido.pausado ? 'Seguir' : 'Pausa';
        }
        const enMiPractica = estoyParticipandoEnPractica(sala);
        if ($('hudBtnDetener')) {
            const btnDetener = $('hudBtnDetener');
            if (enPractica) {
                if (enMiPractica) {
                    btnDetener.textContent = 'Salir de práctica';
                    btnDetener.title = 'Salir de práctica';
                    btnDetener.disabled = false;
                } else {
                    btnDetener.textContent = admin ? 'Detener práctica' : 'Salir de práctica';
                    btnDetener.title = admin ? 'Detener la práctica para todos' : 'No estás en práctica';
                    btnDetener.disabled = !admin;
                }
            } else {
                btnDetener.textContent = 'Detener';
                btnDetener.title = 'Detener partido';
                btnDetener.disabled = !enPartido || !admin;
            }
        }
        if ($('botonPanel')) {
            $('botonPanel').classList.toggle('hud-action-btn--activo', !!estado.panelVisible);
        }
        if ($('panelBtnVolverJuego')) {
            $('panelBtnVolverJuego').hidden = !enPartido;
        }

        actualizarBotonPelotaPractica(linea.ultima());
        sincronizarBotonesPlayLobby(sala);
        actualizarIndicadorPausa(sala);
        actualizarVisibilidadControlesTactiles();
    }

    function sincronizarBotonesPlayLobby(sala = estado.sala) {
        const btnPlay = $('iniciarDetener');
        if (!btnPlay || !sala) return;
        const btnPractica = $('btnPractica');
        const btnJugar = $('btnJugarVolver');
        const playRow = btnPlay.closest('.lobby-play-row');
        const admin = soyAdmin();
        const enPartido = !!sala.partido;
        const enPractica = !!(enPartido && sala.partido.practica);
        const enPartidoReal = !!(enPartido && !enPractica);
        const enMiPractica = estoyParticipandoEnPractica(sala);

        if (estado.modoMovilLobby && window.LayoutLobbyOnline && typeof window.LayoutLobbyOnline.calcularBotonesPlayMovil === 'function') {
            const mob = window.LayoutLobbyOnline.calcularBotonesPlayMovil({
                admin,
                enPartidoReal,
                enPractica,
                enMiPractica,
                pausado: !!(enPartidoReal && sala.partido && sala.partido.pausado)
            });
            if (playRow) {
                playRow.dataset.mobilePlayMode = mob.modo;
                playRow.classList.remove('lobby-play-row--solo', 'lobby-play-row--match-admin');
            }
            if (btnJugar) {
                btnJugar.hidden = !mob.jugarVisible;
                btnJugar.disabled = !mob.jugarVisible;
                btnJugar.textContent = mob.jugarTexto;
                btnJugar.title = mob.jugarTexto === 'PRÁCTICA' ? 'Volver a la cancha de práctica' : 'Volver a la cancha';
            }
            btnPlay.hidden = !mob.playVisible;
            btnPlay.disabled = !mob.playVisible;
            btnPlay.textContent = mob.playTexto;
            if (enPartidoReal) {
                const estaPausado = !!sala.partido.pausado;
                btnPlay.classList.remove('ssf-button-primary');
                btnPlay.classList.toggle('lobby-play-btn--pausado', estaPausado);
            } else {
                btnPlay.classList.add('ssf-button-primary');
                btnPlay.classList.remove('lobby-play-btn--pausado');
            }
            if (btnPractica) {
                btnPractica.hidden = !mob.practicaVisible;
                btnPractica.disabled = !mob.practicaVisible;
                btnPractica.textContent = mob.practicaTexto;
                btnPractica.classList.toggle('lobby-practice-btn--exit', !!mob.practicaSalida);
                btnPractica.title = mob.practicaSalida
                    ? (enPartidoReal ? 'Detener el partido actual' : 'Salir de práctica y volver a la sala')
                    : 'Entrar a practicar libremente en el estadio elegido';
            }
            return;
        }

        if (playRow) delete playRow.dataset.mobilePlayMode;
        if (btnJugar) {
            const mostrarJugar = enPartidoReal || (enPractica && enMiPractica);
            btnJugar.hidden = !mostrarJugar;
            btnJugar.disabled = !mostrarJugar;
            btnJugar.textContent = 'JUGAR';
            btnJugar.title = 'Volver a la cancha';
        }

        if (btnPractica) {
            if (enPartidoReal) {
                btnPractica.hidden = !admin;
                btnPractica.textContent = 'DETENER';
                btnPractica.title = 'Detener el partido actual';
                btnPractica.classList.add('lobby-practice-btn--exit');
                btnPractica.disabled = !admin;
            } else if (enPractica) {
                btnPractica.hidden = false;
                if (enMiPractica) {
                    btnPractica.textContent = 'SALIR DE PRÁCTICA';
                    btnPractica.title = 'Salir de práctica y volver a la sala';
                    btnPractica.classList.add('lobby-practice-btn--exit');
                    btnPractica.disabled = false;
                } else {
                    btnPractica.textContent = 'PRÁCTICA';
                    btnPractica.title = 'Entrar a practicar libremente en el estadio elegido';
                    btnPractica.classList.remove('lobby-practice-btn--exit');
                    btnPractica.disabled = false;
                }
            } else {
                btnPractica.hidden = false;
                btnPractica.textContent = 'PRÁCTICA';
                btnPractica.title = 'Entrar a practicar libremente en el estadio elegido';
                btnPractica.classList.remove('lobby-practice-btn--exit');
                btnPractica.disabled = false;
            }
        }

        btnPlay.hidden = !admin;
        btnPlay.disabled = !admin;
        if (enPartidoReal) {
            const estaPausado = !!sala.partido.pausado;
            btnPlay.textContent = estaPausado ? 'REANUDAR' : 'PAUSAR';
            btnPlay.classList.remove('ssf-button-primary');
            btnPlay.classList.toggle('lobby-play-btn--pausado', estaPausado);
        } else {
            btnPlay.textContent = 'PLAY';
            btnPlay.classList.add('ssf-button-primary');
            btnPlay.classList.remove('lobby-play-btn--pausado');
        }

        if (playRow) {
            const visibles = [btnJugar, btnPlay, btnPractica].filter(b => b && !b.hidden).length;
            playRow.classList.toggle('lobby-play-row--solo', visibles <= 1);
            playRow.classList.toggle('lobby-play-row--match-admin', visibles >= 3);
        }
    }

    function aplicarEscudoImg(img, club) {
        if (!img || !club || !window.ClubesLaChaula) return;
        const url = window.ClubesLaChaula.obtenerEscudoUrl(club);
        if (img.dataset.clubId === club.id && img.dataset.fallback !== '1') return;
        img.dataset.clubId = club.id;
        img.dataset.fallback = '0';
        img.onerror = () => {
            if (img.dataset.fallback === '1') return;
            img.dataset.fallback = '1';
            img.src = window.ClubesLaChaula.crearEscudoSvgDataUrl(club);
        };
        img.src = url;
    }

    function dibujarMatchupClubes(sala) {
        if (!window.ClubesLaChaula) return;
        const admin = soyAdmin();
        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        const colores = coloresEquiposSala(sala);

        const juegoWrap = document.querySelector('.online-juego');
        if (juegoWrap && window.ClubesLaChaula.rgbaDeHex) {
            const rgba = window.ClubesLaChaula.rgbaDeHex;
            const colorTitulo = window.ClubesLaChaula.colorTituloClub || (c => c);
            juegoWrap.style.setProperty('--team-red-color', colores.red);
            juegoWrap.style.setProperty('--team-blue-color', colores.blue);
            juegoWrap.style.setProperty('--team-red-title-color', colorTitulo(colores.red));
            juegoWrap.style.setProperty('--team-blue-title-color', colorTitulo(colores.blue));
            juegoWrap.style.setProperty('--team-red-bg', rgba(colores.red, 0.34));
            juegoWrap.style.setProperty('--team-red-bg-end', rgba(colores.red, 0.1));
            juegoWrap.style.setProperty('--team-blue-bg', rgba(colores.blue, 0.34));
            juegoWrap.style.setProperty('--team-blue-bg-end', rgba(colores.blue, 0.1));
            juegoWrap.style.setProperty('--team-red-accent', colores.red);
            juegoWrap.style.setProperty('--team-blue-accent', colores.blue);
        }

        const tituloColRed = document.querySelector('#tituloEquipoRojo .online-equipo__nombre');
        if (tituloColRed) tituloColRed.textContent = sinTildesMayus(clubRed.nombre);
        const tituloColBlue = document.querySelector('#tituloEquipoAzul .online-equipo__nombre');
        if (tituloColBlue) tituloColBlue.textContent = sinTildesMayus(clubBlue.nombre);
        if ($('tacticaNombreRojo')) $('tacticaNombreRojo').textContent = sinTildesMayus(clubRed.nombre);
        if ($('tacticaNombreAzul')) $('tacticaNombreAzul').textContent = sinTildesMayus(clubBlue.nombre);

        if ($('tituloPuntuacionRojo')) $('tituloPuntuacionRojo').textContent = `Puntuación ${clubRed.nombre}`;
        if ($('tituloPuntuacionAzul')) $('tituloPuntuacionAzul').textContent = `Puntuación ${clubBlue.nombre}`;
        if ($('cardPuntuacionRojo')) $('cardPuntuacionRojo').setAttribute('aria-label', `Puntuación ${clubRed.nombre}`);
        if ($('cardPuntuacionAzul')) $('cardPuntuacionAzul').setAttribute('aria-label', `Puntuación ${clubBlue.nombre}`);

        aplicarEscudoImg($('imgEscudoRojo'), clubRed);
        aplicarEscudoImg($('hudEscudoRojo'), clubRed);
        aplicarEscudoImg($('tacticaEscudoRojo'), clubRed);
        if ($('siglaEscudoRojo')) $('siglaEscudoRojo').textContent = clubRed.sigla;
        if ($('btnEscudoRojo')) {
            $('btnEscudoRojo').disabled = !admin;
            $('btnEscudoRojo').title = admin ? `${clubRed.nombre} (Click para cambiar club)` : clubRed.nombre;
            $('btnEscudoRojo').setAttribute('aria-label', `Club ${clubRed.nombre}. Cambiar`);
        }

        aplicarEscudoImg($('imgEscudoAzul'), clubBlue);
        aplicarEscudoImg($('hudEscudoAzul'), clubBlue);
        aplicarEscudoImg($('tacticaEscudoAzul'), clubBlue);
        if ($('siglaEscudoAzul')) $('siglaEscudoAzul').textContent = clubBlue.sigla;
        if ($('btnEscudoAzul')) {
            $('btnEscudoAzul').disabled = !admin;
            $('btnEscudoAzul').title = admin ? `${clubBlue.nombre} (Click para cambiar club)` : clubBlue.nombre;
            $('btnEscudoAzul').setAttribute('aria-label', `Club ${clubBlue.nombre}. Cambiar`);
        }

        if ($('hudNombreRojo')) $('hudNombreRojo').textContent = sinTildesMayus(clubRed.nombre);
        if ($('hudNombreAzul')) $('hudNombreAzul').textContent = sinTildesMayus(clubBlue.nombre);

        const enPartidoReal = !!(sala.partido && !sala.partido.practica);
        const resumenActivo = resumenJugadorActivo();
        const marcador = enPartidoReal
            ? (sala.partido.marcador || { red: 0, blue: 0 })
            : (resumenActivo && sala.ultimoResultado && sala.ultimoResultado.marcador
                ? sala.ultimoResultado.marcador
                : { red: 0, blue: 0 });
        if ($('lobbyGolesRojo')) $('lobbyGolesRojo').textContent = String(marcador.red || 0);
        if ($('lobbyGolesAzul')) $('lobbyGolesAzul').textContent = String(marcador.blue || 0);
    }

    function mapaPorId(id) {
        return estado.estadiosClubes.find(m => m.id === id)
            || estado.mapas.find(mapa => mapa.id === id)
            || null;
    }

    const ORDEN_CATEGORIAS = [
        'Todos',
        'RS / Futsal Pro',
        'Originales',
        'Futsal',
        'Classic / Big',
        'Real Soccer',
        'Hockey',
        'Basketball',
        'Volleyball',
        'Tennis / Ping',
        'Otros',
        'Importados'
    ];

    function grupoCategoria(mapa) {
        if (!mapa || !mapa.hbs) return 'Originales';
        if (mapa.imported || mapa.category === 'Importados') return 'Importados';
        const cat = mapa.category || '';
        if (cat === 'Futsal') return 'Futsal';
        if (cat === 'Classic' || cat === 'Big') return 'Classic / Big';
        if (cat === 'Real Soccer') return 'Real Soccer';
        if (cat === 'Hockey') return 'Hockey';
        if (cat === 'Basketball') return 'Basketball';
        if (cat === 'Volleyball') return 'Volleyball';
        if (cat === 'Tennis' || cat === 'Ping Pong') return 'Tennis / Ping';
        return 'Otros';
    }

    function reconstruirMapas() {
        estado.mapas = [...estado.mapasBase, ...estado.mapasHbs, ...estado.mapasCustom];
        if (estado.salaId) {
            dibujarFiltrosMapa();
            dibujarMiniaturas();
        }
        if (estado.sala) {
            dibujarControlesAdmin(estado.sala);
        }
    }

    function dibujarFiltrosMapa() {
        const cont = $('filtrosMapa');
        if (!cont) return;
        const disponibles = new Set(['Todos']);
        estado.mapas.forEach(m => {
            disponibles.add(grupoCategoria(m));
            if (m && m.esEstadioEspecial) disponibles.add('RS / Futsal Pro');
        });
        if (!disponibles.has(estado.categoriaFiltro)) estado.categoriaFiltro = 'Todos';

        cont.textContent = '';
        ORDEN_CATEGORIAS.filter(cat => disponibles.has(cat)).forEach(cat => {
            const btn = crearElemento('button', 'online-filtro', cat);
            btn.type = 'button';
            btn.setAttribute('role', 'tab');
            const activo = estado.categoriaFiltro === cat;
            btn.classList.toggle('online-filtro--activo', activo);
            btn.setAttribute('aria-selected', String(activo));
            btn.addEventListener('click', () => {
                estado.categoriaFiltro = cat;
                dibujarFiltrosMapa();
                aplicarFiltrosMapa();
            });
            cont.appendChild(btn);
        });
    }

    function aplicarFiltrosMapa() {
        const contenedor = $('miniaturas');
        const q = estado.busquedaMapa.trim().toLowerCase();
        let visibles = 0;
        contenedor.querySelectorAll('.online-miniatura').forEach(boton => {
            const cat = boton.dataset.categoria;
            const nombre = boton.dataset.nombre || '';
            const coincideCat = estado.categoriaFiltro === 'Todos'
                || (estado.categoriaFiltro === 'RS / Futsal Pro'
                    ? boton.dataset.especial === '1'
                    : cat === estado.categoriaFiltro);
            const coincideTexto = !q || nombre.includes(q);
            const mostrar = coincideCat && coincideTexto;
            boton.hidden = !mostrar;
            if (mostrar) visibles += 1;
        });
        let aviso = contenedor.querySelector('.online-miniaturas__vacio');
        if (!visibles) {
            if (!aviso) {
                aviso = crearElemento('p', 'online-miniaturas__vacio', 'No hay mapas que coincidan con el filtro.');
                contenedor.appendChild(aviso);
            }
            aviso.hidden = false;
        } else if (aviso) {
            aviso.hidden = true;
        }
    }

    async function cargarCatalogoHbs() {
        try {
            const res = await fetch('/api/mapas-hbs');
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data.mapas)) {
                estado.mapasHbs = data.mapas;
                reconstruirMapas();
            }
        } catch {
            // Si falla la carga opcional de catálogo, siguen disponibles los mapas base
        }
    }

    const cacheMiniaturas = new Map();
    const _thumbCanvas = document.createElement('canvas');
    const _dibThumb = DibujoOnline.crearDibujante(_thumbCanvas);
    let _thumbMime = null;
    let _miniaturasRenderId = 0;

    function detectarMimeThumb() {
        if (_thumbMime !== null) return _thumbMime;
        try {
            const probe = document.createElement('canvas');
            probe.width = 2;
            probe.height = 2;
            const prueba = probe.toDataURL('image/webp', 0.85);
            _thumbMime = prueba && prueba.startsWith('data:image/webp') ? 'image/webp' : 'image/png';
        } catch {
            _thumbMime = 'image/png';
        }
        return _thumbMime;
    }

    function claveMiniaturaMapa(mapa) {
        return `${mapa.id}|${mapa.width}|${mapa.height}|${mapa.theme || ''}|${mapa.fieldColor || ''}`;
    }

    function obtenerMiniaturaMapa(mapa) {
        if (!mapa || !mapa.id) return '';
        const clave = claveMiniaturaMapa(mapa);
        const enCache = cacheMiniaturas.get(clave);
        if (enCache) return enCache;
        const tw = 200;
        const th = Math.max(68, Math.round((tw * mapa.height) / Math.max(1, mapa.width)));
        if (_thumbCanvas.width !== tw || _thumbCanvas.height !== th) {
            _thumbCanvas.width = tw;
            _thumbCanvas.height = th;
        }
        _dibThumb.dibujarMiniatura(mapa);
        const mime = detectarMimeThumb();
        const src = mime === 'image/webp'
            ? _thumbCanvas.toDataURL('image/webp', 0.85)
            : _thumbCanvas.toDataURL('image/png');
        cacheMiniaturas.set(clave, src);
        return src;
    }

    let recAutoHideTimer = 0;

    function programarOcultarRecomendacionChat(ms = 4200) {
        clearTimeout(recAutoHideTimer);
        recAutoHideTimer = setTimeout(() => {
            recAutoHideTimer = 0;
            if (!estado.sala) return;
            const visibles = obtenerRecomendacionesVisibles(estado.sala);
            visibles.forEach(r => {
                if (r && r.id) estado.recomendacionesDescartadas.add(r.id);
            });
            renderizarRecomendacionChat(estado.sala);
        }, ms);
    }

    function obtenerRecomendacionesVisibles(sala = estado.sala) {
        const lista = sala && Array.isArray(sala.recomendaciones) ? sala.recomendaciones : [];
        return lista.filter(r => r && r.id && !estado.recomendacionesDescartadas.has(r.id));
    }

    function renderizarRecomendacionChat(sala) {
        const card = $('chatRecomendacion');
        const img = $('chatRecImg');
        const mapaEl = $('chatRecMapa');
        const autorEl = $('chatRecAutor');
        const usarBtn = $('chatRecUsar');
        const navBox = $('chatRecNav');
        const prevBtn = $('chatRecPrev');
        const nextBtn = $('chatRecNext');
        const countEl = $('chatRecCount');
        if (!card) return;

        const visibles = obtenerRecomendacionesVisibles(sala);
        if (!visibles.length) {
            clearTimeout(recAutoHideTimer);
            recAutoHideTimer = 0;
            estado.recIndice = 0;
            card.hidden = true;
            if (window.ChatEstadoOnline) {
                window.ChatEstadoOnline.actualizarRecomendacionesChat(estado.chat, 0);
                sincronizarUiChat();
            }
            return;
        }

        estado.recIndice = Math.max(0, Math.min(estado.recIndice, visibles.length - 1));
        const rec = visibles[estado.recIndice];
        if (!rec || !rec.mapaId) {
            card.hidden = true;
            return;
        }

        const admin = soyAdmin();
        const enPartido = !!(sala && sala.partido);
        const enPractica = !!(enPartido && sala.partido.practica);
        const bloqueadoPorPartido = enPartido && !enPractica;
        const mapa = mapaPorId(rec.mapaId) || (sala.mapa && sala.mapa.id === rec.mapaId ? sala.mapa : null);
        const src = mapa ? obtenerMiniaturaMapa(mapa) : '';

        if (img) {
            if (src) {
                img.src = src;
                img.alt = rec.mapaNombre || 'Estadio recomendado';
                img.hidden = false;
            } else {
                img.removeAttribute('src');
                img.hidden = true;
            }
        }
        if (navBox) navBox.hidden = visibles.length <= 1;
        if (countEl) countEl.textContent = `${estado.recIndice + 1}/${visibles.length}`;
        if (prevBtn) prevBtn.disabled = estado.recIndice <= 0;
        if (nextBtn) nextBtn.disabled = estado.recIndice >= visibles.length - 1;
        if (mapaEl) mapaEl.textContent = rec.mapaNombre || (mapa && mapa.name) || 'Estadio';
        if (autorEl) autorEl.textContent = `Por ${rec.deNombre || 'Jugador'}`;
        if (usarBtn) {
            usarBtn.hidden = !admin;
            usarBtn.disabled = !admin || bloqueadoPorPartido;
            usarBtn.title = bloqueadoPorPartido
                ? 'Detené el partido para cambiar el estadio'
                : `Cambiar estadio a "${rec.mapaNombre}"`;
        }
        card.hidden = false;
        if (window.ChatEstadoOnline) {
            window.ChatEstadoOnline.actualizarRecomendacionesChat(estado.chat, visibles.length);
            sincronizarUiChat();
        }
    }

    // Miniaturas de todas las canchas de la derecha: se dibujan en bloques asíncronos y se cachean.
    function dibujarMiniaturas() {
        const contenedor = $('miniaturas');
        if (!contenedor) return;
        const renderId = ++_miniaturasRenderId;
        contenedor.textContent = '';

        const frag = document.createDocumentFragment();
        const pendientes = [];

        for (let i = 0; i < estado.mapas.length; i += 1) {
            const mapa = estado.mapas[i];
            const cat = grupoCategoria(mapa);
            const boton = crearElemento('button', 'online-miniatura');
            boton.type = 'button';
            const badgeMecanicas = mapa.mecanicas && mapa.mecanicas.badge ? mapa.mecanicas.badge : '';
            const formatoMecanicas = mapa.mecanicas && mapa.mecanicas.formato ? mapa.mecanicas.formato : '';
            const listaReglas = mapa.mecanicas ? [
                mapa.mecanicas.realSoccer ? 'Laterales, Córner y Saque de arco' : null,
                mapa.mecanicas.offside ? 'Offside' : null,
                mapa.mecanicas.faltas ? 'Faltas y Penal' : null,
                mapa.mecanicas.powerShot ? 'PowerShot' : null,
                mapa.mecanicas.comba ? 'Comba' : null
            ].filter(Boolean).join(' · ') : '';
            boton.dataset.mapa = mapa.id;
            boton.dataset.categoria = cat;
            boton.dataset.especial = mapa.esEstadioEspecial ? '1' : '0';
            boton.dataset.nombre = `${mapa.name} ${mapa.category || ''} ${badgeMecanicas} ${formatoMecanicas} ${listaReglas}`.toLowerCase();
            boton.setAttribute('role', 'option');
            boton.title = listaReglas
                ? `${mapa.name} (${formatoMecanicas}) — ${listaReglas}`
                : (mapa.hbs ? `${mapa.name} (${mapa.category || 'HaxBall'})` : mapa.name);
            const img = crearElemento('img');
            img.alt = '';
            img.decoding = 'async';
            img.loading = 'lazy';

            const clave = claveMiniaturaMapa(mapa);
            const cacheada = cacheMiniaturas.get(clave);
            if (cacheada) {
                img.src = cacheada;
            } else {
                pendientes.push({ img, mapa });
            }

            boton.append(img, crearElemento('span', '', mapa.name));
            if (mapa.esEstadioEspecial && badgeMecanicas) {
                boton.append(crearElemento('span', 'online-miniatura__badge', badgeMecanicas));
            }
            boton.addEventListener('click', () => elegirMapa(mapa.id));
            frag.appendChild(boton);
        }

        contenedor.appendChild(frag);
        aplicarFiltrosMapa();

        if (!pendientes.length) return;
        let cursor = 0;
        const CHUNK_MINIATURAS = 4;

        function procesarChunkMiniaturas() {
            if (_miniaturasRenderId !== renderId || !estado.salaId) return;
            let hechas = 0;
            while (cursor < pendientes.length && hechas < CHUNK_MINIATURAS) {
                const item = pendientes[cursor++];
                item.img.src = obtenerMiniaturaMapa(item.mapa);
                hechas += 1;
            }
            if (cursor < pendientes.length) {
                setTimeout(procesarChunkMiniaturas, 0);
            }
        }
        setTimeout(procesarChunkMiniaturas, 0);
    }

    function elegirMapa(mapaId, animacion = 'fade') {
        if (!estado.sala) return;
        if (!soyAdmin()) {
            estado.mapaPreviewLocalId = mapaId;
            estado.ruletaAnimacion = animacion;
            dibujarControlesAdmin(estado.sala);
            dibujarPreview(true);
            return;
        }
        if (estado.sala.config.mapaId === mapaId) return;
        estado.ruletaAnimacion = animacion;
        accion('sala:config', { mapaId });
    }

    // La ruleta izquierda recorre EXCLUSIVAMENTE los estadios de clubes.
    function moverRuletaClubes(paso) {
        if (!estado.sala || !estado.estadiosClubes.length) return;
        const pool = estado.estadiosClubes;
        const actualId = (!soyAdmin() && estado.mapaPreviewLocalId)
            ? estado.mapaPreviewLocalId
            : estado.sala.config.mapaId;
        const indice = pool.findIndex(mapa => mapa.id === actualId);
        const base = indice === -1 ? (paso > 0 ? -1 : 0) : indice;
        const siguiente = pool[(base + paso + pool.length) % pool.length];
        elegirMapa(siguiente.id, paso > 0 ? 'next' : 'prev');
    }

    $('mapaAnterior').addEventListener('click', () => moverRuletaClubes(-1));
    $('mapaSiguiente').addEventListener('click', () => moverRuletaClubes(1));
    if ($('btnVolverClubes')) {
        $('btnVolverClubes').addEventListener('click', () => {
            if (estado.estadiosClubes.length) elegirMapa(estado.estadiosClubes[0].id, 'fade');
        });
    }

    // Rueda del mouse sobre el visor principal para recorrer estadios suavemente.
    let ultimoWheelEstadioAt = 0;
    const heroCardWheel = document.querySelector('.stadium-hero-card');
    if (heroCardWheel) {
        heroCardWheel.addEventListener('wheel', evento => {
            if (!estado.panelVisible || !estado.modalEstadiosAbierto || !estado.sala) return;
            const admin = soyAdmin();
            const enPartido = !!estado.sala.partido;
            const enPractica = !!(enPartido && estado.sala.partido.practica);
            if (admin && enPartido && !enPractica) return;
            const mapaMostradoId = (!admin && estado.mapaPreviewLocalId) ? estado.mapaPreviewLocalId : estado.sala.config.mapaId;
            if (!esEstadioDeClub(mapaMostradoId)) return;
            if (Math.abs(evento.deltaY) < 4) return;
            evento.preventDefault();
            const ahora = performance.now();
            if (ahora - ultimoWheelEstadioAt < 135) return;
            ultimoWheelEstadioAt = ahora;
            moverRuletaClubes(evento.deltaY > 0 ? 1 : -1);
        }, { passive: false });
    }
    if ($('btnRecomendarMapa')) {
        $('btnRecomendarMapa').addEventListener('click', async () => {
            if (!estado.sala || soyAdmin()) return;
            const targetId = estado.mapaPreviewLocalId || estado.sala.config.mapaId;
            const res = await accion('sala:recomendarMapa', { mapaId: targetId });
            if (res && res.ok) {
                if (res.recomendacion && res.recomendacion.id) {
                    estado.recomendacionesDescartadas.delete(res.recomendacion.id);
                }
                if (Array.isArray(res.recomendaciones)) {
                    estado.sala.recomendaciones = res.recomendaciones;
                } else if (res.recomendacion) {
                    const prev = Array.isArray(estado.sala.recomendaciones) ? estado.sala.recomendaciones : [];
                    estado.sala.recomendaciones = [...prev.filter(r => r.id !== res.recomendacion.id), res.recomendacion];
                }
                const visibles = obtenerRecomendacionesVisibles(estado.sala);
                estado.recIndice = Math.max(0, visibles.length - 1);
                renderizarRecomendacionChat(estado.sala);
                programarOcultarRecomendacionChat(4200);
            }
        });
    }
    if ($('chatRecomendacion')) {
        $('chatRecomendacion').addEventListener('pointerenter', () => {
            clearTimeout(recAutoHideTimer);
        });
        $('chatRecomendacion').addEventListener('pointerleave', () => {
            if (estado.sala && obtenerRecomendacionesVisibles(estado.sala).length) {
                programarOcultarRecomendacionChat(2000);
            }
        });
    }
    if ($('chatRecPrev')) {
        $('chatRecPrev').addEventListener('click', () => {
            if (!estado.sala) return;
            estado.recIndice = Math.max(0, estado.recIndice - 1);
            renderizarRecomendacionChat(estado.sala);
        });
    }
    if ($('chatRecNext')) {
        $('chatRecNext').addEventListener('click', () => {
            if (!estado.sala) return;
            const visibles = obtenerRecomendacionesVisibles(estado.sala);
            estado.recIndice = Math.min(Math.max(0, visibles.length - 1), estado.recIndice + 1);
            renderizarRecomendacionChat(estado.sala);
        });
    }
    if ($('chatRecUsar')) {
        $('chatRecUsar').addEventListener('click', () => {
            if (!soyAdmin() || !estado.sala) return;
            const visibles = obtenerRecomendacionesVisibles(estado.sala);
            const rec = visibles[estado.recIndice];
            if (!rec) return;
            if (estado.sala.config.mapaId === rec.mapaId) {
                estado.recomendacionesDescartadas.add(rec.id);
                renderizarRecomendacionChat(estado.sala);
                return;
            }
            elegirMapa(rec.mapaId, 'fade');
        });
    }
    if ($('chatRecCerrar')) {
        $('chatRecCerrar').addEventListener('click', () => {
            clearTimeout(recAutoHideTimer);
            recAutoHideTimer = 0;
            if (estado.sala) {
                const visibles = obtenerRecomendacionesVisibles(estado.sala);
                const rec = visibles[estado.recIndice];
                if (rec && rec.id) estado.recomendacionesDescartadas.add(rec.id);
                renderizarRecomendacionChat(estado.sala);
            } else if ($('chatRecomendacion')) {
                $('chatRecomendacion').hidden = true;
            }
        });
    }
    $('buscarMapa').addEventListener('input', evento => {
        estado.busquedaMapa = evento.target.value || '';
        aplicarFiltrosMapa();
    });

    function abrirDialogoImportarHbs() {
        if (!soyAdmin() || (estado.sala && estado.sala.partido && !estado.sala.partido.practica)) return;
        $('errorImportarHbs').textContent = '';
        $('archivoHbs').value = '';
        $('nombreArchivoHbs').textContent = 'Ningún archivo elegido';
        estado.archivoHbsNombre = '';
        $('dialogoImportarHbs').showModal();
        $('textoHbs').focus();
    }

    $('btnImportarHbs').addEventListener('click', abrirDialogoImportarHbs);
    $('btnElegirArchivoHbs').addEventListener('click', () => $('archivoHbs').click());
    $('cancelarImportarHbs').addEventListener('click', () => $('dialogoImportarHbs').close());

    $('archivoHbs').addEventListener('change', async evento => {
        const archivo = evento.target.files && evento.target.files[0];
        if (!archivo) return;
        estado.archivoHbsNombre = archivo.name || '';
        $('nombreArchivoHbs').textContent = archivo.name;
        $('errorImportarHbs').textContent = '';
        try {
            $('textoHbs').value = await archivo.text();
        } catch {
            $('errorImportarHbs').textContent = 'No se pudo leer el archivo seleccionado.';
        }
    });

    $('formImportarHbs').addEventListener('submit', async evento => {
        evento.preventDefault();
        const texto = $('textoHbs').value;
        $('errorImportarHbs').textContent = '';
        try {
            if (window.FisicaHbs) window.FisicaHbs.parseHbsTexto(texto);
        } catch (err) {
            $('errorImportarHbs').textContent = err.message || 'Archivo .hbs inválido.';
            return;
        }
        const btn = $('confirmarImportarHbs');
        btn.disabled = true;
        const respuesta = await pedir('sala:importarHbs', {
            texto,
            nombreArchivo: estado.archivoHbsNombre
        });
        btn.disabled = false;
        if (respuesta.error) {
            $('errorImportarHbs').textContent = respuesta.error;
            return;
        }
        estado.categoriaFiltro = 'Importados';
        $('textoHbs').value = '';
        $('dialogoImportarHbs').close();
        dibujarFiltrosMapa();
        aplicarFiltrosMapa();
    });

    function centrarEstadioEnRail(mapaId, suave = true) {
        const rail = $('stadiumScrollList');
        if (!rail || rail.hidden || !mapaId) return;
        const items = Array.from(rail.querySelectorAll('.stadium-rail-item'));
        const activo = items.find(el => el.dataset.estadioId === mapaId);
        if (!activo) return;
        if (typeof activo.scrollIntoView === 'function') {
            activo.scrollIntoView({ block: 'nearest', behavior: suave ? 'smooth' : 'auto' });
        }
    }

    function dibujarListaEstadiosClubes(mapaActivoId, esClubMostrado, admin, bloqueadoPorPartido, salaMapaId = mapaActivoId) {
        const rail = $('stadiumScrollList');
        if (!rail) return;
        rail.hidden = !esClubMostrado;
        if (!esClubMostrado) return;

        const clubes = estado.estadiosClubes || [];
        const firma = `${clubes.map(e => e.id).join(',')}|${admin ? 1 : 0}|${bloqueadoPorPartido ? 1 : 0}`;
        const idxActivo = clubes.findIndex(e => e.id === mapaActivoId);

        if (rail.dataset.firma !== firma) {
            rail.dataset.firma = firma;
            rail.textContent = '';
            clubes.forEach((estadio, idx) => {
                const club = window.ClubesLaChaula && estadio.clubId
                    ? window.ClubesLaChaula.obtenerClub(estadio.clubId)
                    : null;
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'stadium-rail-item';
                btn.dataset.estadioId = estadio.id;
                btn.setAttribute('role', 'option');
                btn.disabled = admin ? bloqueadoPorPartido : false;
                if (club && club.primario) {
                    btn.style.setProperty('--club-accent', club.primario);
                }

                const img = document.createElement('img');
                img.className = 'stadium-rail-crest';
                img.alt = '';
                if (club) aplicarEscudoImg(img, club);

                const textos = crearElemento('span', 'stadium-rail-texts');
                const nombreEl = crearElemento('strong', 'stadium-rail-name', estadio.name);
                const clubEl = crearElemento('span', 'stadium-rail-club', estadio.club || 'Club');
                textos.append(nombreEl, clubEl);

                const badgeSala = crearElemento('span', 'stadium-rail-badge', 'En uso');
                badgeSala.hidden = true;

                const swatch = crearElemento('span', 'stadium-rail-swatch');
                swatch.setAttribute('aria-hidden', 'true');
                if (club && club.primario) {
                    swatch.style.background = `linear-gradient(135deg, ${club.primario} 52%, ${club.secundario || club.primario} 52%)`;
                    swatch.style.borderColor = club.acento || '#ffffff';
                } else {
                    swatch.style.background = estadio.fieldColor || estadio.bg || '#3f6e39';
                    swatch.style.borderColor = estadio.lineColor || '#ffffff';
                }

                btn.append(img, textos, badgeSala, swatch);
                btn.addEventListener('click', () => {
                    const actualId = (!soyAdmin() && estado.mapaPreviewLocalId)
                        ? estado.mapaPreviewLocalId
                        : (estado.sala && estado.sala.config.mapaId);
                    const idxActual = clubes.findIndex(e => e.id === actualId);
                    const dir = idxActual === -1 ? 'fade' : (idx > idxActual ? 'next' : (idx < idxActual ? 'prev' : 'pulse'));
                    elegirMapa(estadio.id, dir);
                });
                rail.appendChild(btn);
            });
        }

        const items = rail.querySelectorAll('.stadium-rail-item');
        const cambioSeleccion = rail.dataset.activoId !== mapaActivoId;
        rail.dataset.activoId = mapaActivoId || '';
        items.forEach(item => {
            const activo = item.dataset.estadioId === mapaActivoId;
            const enUso = item.dataset.estadioId === salaMapaId;
            item.classList.toggle('stadium-rail-item--activo', activo);
            item.classList.toggle('stadium-rail-item--sala', enUso);
            item.setAttribute('aria-selected', String(activo));
            const badge = item.querySelector('.stadium-rail-badge');
            if (badge) badge.hidden = !enUso;
        });

        if (idxActivo !== -1 && cambioSeleccion) {
            centrarEstadioEnRail(mapaActivoId, true);
        }
    }

    const PREVIEW_MAX_W = 680;
    let ultimoPreviewDrawAt = 0;

    function dibujarSlotPreview(canv, dib, mapa, dtPreview = 0, estatica = false) {
        if (!canv || !dib || !mapa) return;
        const objetivoW = Math.min(Math.max(1, mapa.width), PREVIEW_MAX_W);
        const objetivoH = Math.max(1, Math.round(mapa.height * (objetivoW / Math.max(1, mapa.width))));
        if (canv.width !== objetivoW || canv.height !== objetivoH) {
            canv.width = objetivoW;
            canv.height = objetivoH;
            canv.style.aspectRatio = `${mapa.width} / ${mapa.height}`;
        }
        dib.dibujar(DibujoOnline.estadoVacio(mapa), dtPreview, null, null, { estatico: estatica });
    }

    const CLASES_ANIM_RULETA = [
        'estadio-slot--anim-next',
        'estadio-slot--anim-prev',
        'estadio-slot--anim-fade',
        'estadio-slot--anim-pulse'
    ];

    function limpiarSlotReel() {
        const stage = $('previewStage');
        clearTimeout(estado.slotAnimTimeout);
        if (stage) {
            stage.querySelectorAll('.estadio-slot-reel, .estadio-slot-ghost').forEach(el => el.remove());
        }
        const figura = stage && stage.closest('.estadio-slot--main');
        if (figura) figura.classList.remove('estadio-slot--slot-girando');
    }

    function lanzarTransicionEstadio(tipo, mapaAnteriorCanvas, mapaTarget) {
        const stage = $('previewStage');
        if (!stage || !mapaTarget) return;
        if (tipo !== 'next' && tipo !== 'prev' && tipo !== 'fade') return;
        limpiarSlotReel();

        const figura = stage.closest('.estadio-slot--main');
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) return;

        const w = Math.max(1, (preview && preview.width) || mapaTarget.width || 420);
        const h = Math.max(1, (preview && preview.height) || mapaTarget.height || 200);

        if (mapaAnteriorCanvas && mapaAnteriorCanvas.width > 0) {
            const ghost = crearElemento('div', `estadio-slot-ghost estadio-slot-ghost--${tipo}`);
            const gc = document.createElement('canvas');
            gc.width = w;
            gc.height = h;
            const gctx = gc.getContext('2d');
            if (gctx) gctx.drawImage(mapaAnteriorCanvas, 0, 0, w, h);
            ghost.appendChild(gc);
            stage.appendChild(ghost);
        }

        if (figura) figura.classList.add('estadio-slot--slot-girando');
        const finalizar = () => limpiarSlotReel();
        estado.slotAnimTimeout = setTimeout(finalizar, 380);
    }

    function animarRuletaEstadios(tipo) {
        if (!tipo) return;
        const clase = `estadio-slot--anim-${tipo}`;
        const hero = document.querySelector('.stadium-hero-card');
        if (!hero) return;
        hero.classList.remove(...CLASES_ANIM_RULETA);
        void hero.offsetWidth;
        hero.classList.add(clase);
    }

    // Vista previa del estadio elegido + transición suave de scroll (capada a 24fps cuando anima).
    function dibujarPreview(forzarRedibujo = false) {
        if (document.hidden || !estado.panelVisible || !estado.modalEstadiosAbierto || !estado.sala) return;
        const mapaActivoId = (!soyAdmin() && estado.mapaPreviewLocalId)
            ? estado.mapaPreviewLocalId
            : estado.sala.config.mapaId;
        const mapa = estado.sala.mapa && estado.sala.mapa.id === mapaActivoId
            ? estado.sala.mapa
            : (mapaPorId(mapaActivoId) || estado.sala.mapa);
        const clave = `${mapa.id}|${mapa.width}|${mapa.height}|${mapa.theme || ''}`;
        const estatica = !!(mapa.hbs || mapa.theme === 'haxball');
        if (!forzarRedibujo && estatica && estado.ultimoPreviewClave === clave) {
            return;
        }

        const ahora = performance.now();
        const huboCambio = estado.ultimoPreviewClave !== '' && estado.ultimoPreviewClave !== clave;
        if (!forzarRedibujo && !huboCambio && estado.ultimoPreviewClave === clave && (ahora - ultimoPreviewDrawAt) < 42) {
            return;
        }

        const dtPreview = (!forzarRedibujo && ultimoPreviewDrawAt > 0)
            ? Math.min(100, Math.max(0, ahora - ultimoPreviewDrawAt))
            : 0;
        ultimoPreviewDrawAt = ahora;

        const mismaCancha = estado.ultimoPreviewMapaId === mapa.id;
        let snapshotAnterior = null;
        if (huboCambio && preview && preview.width > 0 && preview.height > 0) {
            snapshotAnterior = document.createElement('canvas');
            snapshotAnterior.width = preview.width;
            snapshotAnterior.height = preview.height;
            const sctx = snapshotAnterior.getContext('2d');
            if (sctx) sctx.drawImage(preview, 0, 0);
        }

        const tipoAnim = huboCambio
            ? (estado.ruletaAnimacion || (mismaCancha ? 'pulse' : 'fade'))
            : null;
        if (tipoAnim) {
            lanzarTransicionEstadio(tipoAnim, snapshotAnterior, mapa);
        }

        estado.ultimoPreviewClave = clave;
        estado.ultimoPreviewMapaId = mapa.id;

        dibujarSlotPreview(preview, dibujantePreview, mapa, dtPreview, estatica);
        if (huboCambio) {
            centrarEstadioEnRail(mapaActivoId, true);
        }

        if (tipoAnim) {
            animarRuletaEstadios(tipoAnim);
            estado.ruletaAnimacion = null;
        }
    }

    function crearSvgStat(tipo) {
        const svg = svgEl('svg', { viewBox: '0 0 24 24', class: `stat-svg stat-svg--${tipo}`, 'aria-hidden': 'true' });
        if (tipo === 'pelota') {
            svg.append(
                svgEl('circle', { cx: 12, cy: 12, r: 9.2, fill: '#f8fafc', stroke: '#09061b', 'stroke-width': 2 }),
                svgEl('path', { d: 'M12 7.5 L15.6 10.1 L14.2 14.3 H9.8 L8.4 10.1 Z', fill: '#1e293b' }),
                svgEl('path', { d: 'M12 7.5 V3.2 M15.6 10.1 L20.4 8.3 M14.2 14.3 L18 19 M9.8 14.3 L6 19 M8.4 10.1 L3.6 8.3', fill: 'none', stroke: '#1e293b', 'stroke-width': 1.5, 'stroke-linecap': 'round' })
            );
        } else if (tipo === 'guantes') {
            svg.append(
                svgEl('path', { d: 'M7 16.5 V9.5 C7 8 8.4 7.5 9.2 8.4 V6.4 C9.2 5.1 11 5.1 11 6.4 V5.1 C11 3.8 12.8 3.8 12.8 5.1 V6.1 C12.8 4.8 14.6 4.8 14.6 6.1 V7.9 C14.6 6.7 16.4 6.7 16.4 7.9 V12.3 L18.3 10.8 C19.5 9.9 20.6 11.3 19.6 12.7 L17.5 16.5 Z', fill: '#38bdf8', stroke: '#09061b', 'stroke-width': 1.7, 'stroke-linejoin': 'round' }),
                svgEl('path', { d: 'M9.6 13.4 Q12 12.1 14.8 13.4', fill: 'none', stroke: '#e0f2fe', 'stroke-width': 1.5, 'stroke-linecap': 'round' }),
                svgEl('rect', { x: 6.4, y: 16.4, width: 11.4, height: 4.4, rx: 1.4, fill: '#fbbf24', stroke: '#09061b', 'stroke-width': 1.6 })
            );
        } else {
            svg.append(
                svgEl('path', { d: 'M4.5 7.2 L9.4 7.2 L11.2 11.6 L18.5 13.1 C20.4 13.5 21.2 14.9 21 16.8 H4.2 V11.4 Z', fill: '#a78bfa', stroke: '#09061b', 'stroke-width': 1.7, 'stroke-linejoin': 'round' }),
                svgEl('path', { d: 'M11.6 11.9 L14 14 M13.9 12.4 L16.2 14.4', fill: 'none', stroke: '#f5f3ff', 'stroke-width': 1.4, 'stroke-linecap': 'round' }),
                svgEl('rect', { x: 5.2, y: 17, width: 2.4, height: 2.8, rx: 0.7, fill: '#ffd54f', stroke: '#09061b', 'stroke-width': 1.2 }),
                svgEl('rect', { x: 11, y: 17, width: 2.4, height: 2.8, rx: 0.7, fill: '#ffd54f', stroke: '#09061b', 'stroke-width': 1.2 }),
                svgEl('rect', { x: 17.3, y: 17, width: 2.4, height: 2.8, rx: 0.7, fill: '#ffd54f', stroke: '#09061b', 'stroke-width': 1.2 })
            );
        }
        return svg;
    }

    function crearGrupoStatIconos(tipo, cantidad, etiqueta) {
        const total = Math.max(0, Number(cantidad) || 0);
        const grupo = crearElemento('span', 'lobby-stat-group');
        grupo.title = `${etiqueta}: ${total}`;
        grupo.setAttribute('aria-label', `${total} ${etiqueta}`);

        if (total === 0) {
            grupo.classList.add('lobby-stat-group--cero');
            const wrap = crearElemento('span', 'lobby-stat-icon');
            wrap.appendChild(crearSvgStat(tipo));
            grupo.appendChild(wrap);
            return grupo;
        }

        if (total <= 4) {
            grupo.classList.add('lobby-stat-group--stack');
            for (let i = 0; i < total; i += 1) {
                const wrap = crearElemento('span', 'lobby-stat-icon');
                wrap.style.zIndex = String(i + 1);
                wrap.appendChild(crearSvgStat(tipo));
                grupo.appendChild(wrap);
            }
            return grupo;
        }

        grupo.classList.add('lobby-stat-group--capped');
        const wrap = crearElemento('span', 'lobby-stat-icon');
        wrap.appendChild(crearSvgStat(tipo));
        const num = crearElemento('span', 'lobby-stat-overlay-num', String(total));
        grupo.append(wrap, num);
        return grupo;
    }

    function renderizarTarjetasPuntuacion(puntuacion, enPartidoReal = false) {
        const contRojo = $('puntuacionRojo');
        const contAzul = $('puntuacionAzul');
        if (!contRojo || !contAzul) return;

        [
            { equipo: 'red', cont: contRojo },
            { equipo: 'blue', cont: contAzul }
        ].forEach(({ equipo, cont }) => {
            cont.textContent = '';
            if (!puntuacion || !Array.isArray(puntuacion.jugadores) || !puntuacion.jugadores.length) {
                cont.appendChild(crearElemento('p', 'lobby-score-empty', enPartidoReal ? 'Sin jugadas registradas todavía.' : 'Sin partido anterior todavía.'));
                return;
            }
            const lista = puntuacion.jugadores.filter(j => j.equipo === equipo);
            if (!lista.length) {
                cont.appendChild(crearElemento('p', 'lobby-score-empty', 'Sin jugadores en este equipo.'));
                return;
            }
            lista.forEach(j => {
                const esMvp = puntuacion.mvpId && j.id === puntuacion.mvpId;
                const fila = crearElemento('div', `lobby-score-row${esMvp ? ' lobby-score-row--mvp' : ''}`);
                fila.title = `Goles: ${j.goles} · Golazos: ${j.golazos} · Asistencias: ${j.asistencias} · Salvadas: ${j.atajadas} · Despejes: ${j.despejes} · Tiros: ${j.tiros} · Toques: ${j.toques}`;
                const izq = crearElemento('span', 'lobby-score-name', j.nombre);
                if (esMvp) {
                    izq.appendChild(crearBadgeMvp('lobby-mvp-badge'));
                }
                const stats = crearElemento('span', 'lobby-score-stats');
                stats.append(
                    crearGrupoStatIconos('pelota', j.goles || 0, 'Goles'),
                    crearGrupoStatIconos('botines', j.asistencias || 0, 'Asistencias'),
                    crearGrupoStatIconos('guantes', j.atajadas || 0, 'Salvadas')
                );

                const pts = crearElemento('span', 'lobby-score-pts', `${j.puntos}P`);
                const der = crearElemento('span', 'lobby-score-right');
                der.append(stats, pts);
                fila.append(izq, der);
                cont.appendChild(fila);
            });
        });
    }

    async function verGolReplayPostPartido(indice) {
        if (!estado.sala || estado.sala.partido) return;
        const resp = await accion('sala:verGolReplay', { indice });
        if (resp && resp.ok && resp.clip) {
            iniciarHighlightPostPartido(resp.clip);
        }
    }

    function iniciarHighlightPostPartido(clip) {
        if (!window.RepeticionOnline || !estado.sala || !clip || !Array.isArray(clip.frames) || !clip.frames.length) return;
        soltarTeclas();
        reiniciarRed();
        dibujante.reiniciarEfectos();
        clearTimeout(estado.cartelTimeout);
        if ($('cartelGol')) $('cartelGol').hidden = true;
        ajustarCanvas(estado.sala.mapa);

        const progInicial = window.RepeticionOnline.evaluarProgresoReplay(clip, 0);
        estado.replay = {
            clip,
            elapsedMs: 0,
            serverRt: 0,
            serverRtAt: performance.now(),
            sonidoPatadaEmitido: progInicial.frameIndex >= clip.kickIdx,
            sonidoGolEmitido: progInicial.frameIndex >= clip.goalIdx,
            votos: 0,
            requeridos: 1,
            total: 1,
            votantes: [],
            enviandoVoto: false,
            enCamaraLenta: !!progInicial.enCamaraLenta,
            esHighlightPostPartido: true
        };

        const autorEl = $('replayAutor');
        if (autorEl) {
            const gol = clip.ultimoGol;
            if (gol && gol.autor) {
                autorEl.textContent = gol.enContra ? `· ${gol.autor} (En contra)` : `· Gol de ${gol.autor}`;
            } else if (gol) {
                autorEl.textContent = `· Gol de ${nombreEquipoSala(gol.equipo)}`;
            } else {
                autorEl.textContent = '';
            }
        }

        const keyEl = $('replaySkipKey');
        const textEl = $('replaySkipText');
        const countEl = $('replaySkipCount');
        const btn = $('btnSkipReplay');
        if (keyEl) keyEl.textContent = 'ESPACIO / ESC';
        if (textEl) textEl.textContent = 'VOLVER';
        if (countEl) countEl.hidden = true;
        if (btn) {
            btn.classList.remove('replay-skip-btn--votado');
            btn.disabled = false;
            btn.title = 'Volver al resumen del partido';
        }

        const overlay = $('replayOverlay');
        if (overlay) overlay.hidden = false;

        mostrarPanel(false);
    }

    function cerrarHighlightPostPartido() {
        limpiarReplay();
        reiniciarRed();
        dibujante.reiniciarEfectos();
        cambiarTab('sala');
        mostrarPanel(true);
    }

    function formatearTiempoExactoGol(gol) {
        if (window.RepeticionOnline && typeof window.RepeticionOnline.formatearTiempoGol === 'function') {
            return window.RepeticionOnline.formatearTiempoGol(gol);
        }
        if (!gol) return '00:00';
        const suf = gol.extra ? ' +' : '';
        if (Number.isFinite(Number(gol.tiempoSeg)) && Number(gol.tiempoSeg) >= 0) {
            const total = Math.floor(Number(gol.tiempoSeg));
            const mins = Math.floor(total / 60);
            const secs = total % 60;
            return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}${suf}`;
        }
        if (Number.isFinite(Number(gol.minuto)) && Number(gol.minuto) > 0) {
            return `${String(Math.max(0, Math.floor(Number(gol.minuto)) - 1)).padStart(2, '0')}:00${suf}`;
        }
        return `00:00${suf}`;
    }

    function obtenerContextoGolesLobby(sala) {
        const enPartido = !!(sala && sala.partido);
        const enPartidoReal = !!(sala && sala.partido && !sala.partido.practica);
        const resumenActivo = resumenJugadorActivo();
        const resultado = resumenActivo && sala && sala.ultimoResultado ? sala.ultimoResultado : null;
        const goles = enPartidoReal
            ? (Array.isArray(sala.partido.goles) ? sala.partido.goles : [])
            : (resultado && Array.isArray(resultado.goles) ? resultado.goles : []);
        const marcador = enPartidoReal && sala.partido.marcador
            ? sala.partido.marcador
            : (resultado && resultado.marcador ? resultado.marcador : { red: 0, blue: 0 });
        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        const tieneReplays = !enPartido && !!(estado.specReplay.abierto && estado.specReplay.goles && estado.specReplay.goles.length > 0);
        return { goles, enPartido, enPartidoReal, resumenActivo, marcador, clubRed, clubBlue, tieneReplays };
    }

    function posicionarMenuGolesLobby() {
        const menu = $('lobbyGolesMenu');
        const btn = $('btnVerGolesMarcador');
        if (!menu || menu.hidden || !btn) return;
        const rect = btn.getBoundingClientRect();
        const card = btn.closest('.lobby-center-actions') || btn;
        const cardRect = card.getBoundingClientRect();
        const margen = 12;
        const menuW = Math.min(350, window.innerWidth - margen * 2);
        menu.style.width = `${menuW}px`;
        const menuH = Math.min(menu.offsetHeight || 280, window.innerHeight - margen * 2);

        const enLadoDerecho = cardRect.left > window.innerWidth / 2;
        let left = enLadoDerecho
            ? (cardRect.left - menuW - 12)
            : (cardRect.right + 12);
        let top = cardRect.top;
        if (left < margen || left + menuW + margen > window.innerWidth) {
            left = Math.max(margen, Math.min(rect.left, window.innerWidth - menuW - margen));
            top = rect.bottom + 8;
        }
        if (top + menuH + margen > window.innerHeight) {
            top = Math.max(margen, window.innerHeight - menuH - margen);
        }
        menu.style.left = `${Math.round(left)}px`;
        menu.style.top = `${Math.round(top)}px`;
    }

    function cerrarMenuGolesLobby() {
        estado.golesMenuAbierto = false;
        const menu = $('lobbyGolesMenu');
        const btn = $('btnVerGolesMarcador');
        if (menu) menu.hidden = true;
        if (btn) {
            btn.setAttribute('aria-expanded', 'false');
            btn.classList.remove('lobby-ver-goles-btn--activo');
        }
    }

    function renderizarMenuGolesLobby(sala) {
        const menu = $('lobbyGolesMenu');
        if (!menu) return;
        const ctx = obtenerContextoGolesLobby(sala);
        menu.textContent = '';

        const head = crearElemento('div', 'lobby-goles-menu__head');
        const headInfo = crearElemento('div', 'lobby-goles-menu__title-wrap');
        headInfo.append(
            crearElemento('strong', 'lobby-goles-menu__title', 'Goles del partido'),
            crearElemento(
                'span',
                'lobby-goles-menu__score',
                `${ctx.clubRed.sigla || 'LOC'} ${ctx.marcador.red || 0} - ${ctx.marcador.blue || 0} ${ctx.clubBlue.sigla || 'VIS'}`
            )
        );
        const btnCerrar = crearElemento('button', 'lobby-goles-menu__close', '×');
        btnCerrar.type = 'button';
        btnCerrar.setAttribute('aria-label', 'Cerrar menú de goles');
        btnCerrar.addEventListener('click', () => cerrarMenuGolesLobby());
        head.append(headInfo, btnCerrar);
        menu.appendChild(head);

        const body = crearElemento('div', 'lobby-goles-menu__list');
        if (!ctx.goles.length) {
            body.appendChild(crearElemento('p', 'lobby-goles-menu__empty', 'Todavía no hay goles registrados.'));
        } else {
            ctx.goles.forEach((gol, indice) => {
                const esAzul = gol.equipo === 'blue';
                const fila = crearElemento('div', `lobby-goles-item lobby-goles-item--${esAzul ? 'blue' : 'red'}`);

                const tiempoEl = crearElemento('span', 'lobby-goles-item__time', formatearTiempoExactoGol(gol));

                const detalle = crearElemento('div', 'lobby-goles-item__info');
                const lineaAutor = crearElemento('div', 'lobby-goles-item__autor-row');
                const icoGol = crearElemento('span', 'lobby-goles-item__ico');
                icoGol.appendChild(crearSvgStat('pelota'));
                const autorTexto = `${gol.autor || (esAzul ? ctx.clubBlue.nombre : ctx.clubRed.nombre)}${gol.enContra ? ' (EC)' : ''}${gol.golazo ? ' ★' : ''}`;
                const siglaEquipo = esAzul ? (ctx.clubBlue.sigla || 'VIS') : (ctx.clubRed.sigla || 'LOC');
                lineaAutor.append(
                    icoGol,
                    crearElemento('span', 'lobby-goles-item__autor', autorTexto),
                    crearElemento('span', 'lobby-goles-item__club', siglaEquipo)
                );
                detalle.appendChild(lineaAutor);

                if (gol.asistente) {
                    const lineaAsist = crearElemento('div', 'lobby-goles-item__asist');
                    const icoAsist = crearElemento('span', 'lobby-goles-item__ico lobby-goles-item__ico--asist');
                    icoAsist.appendChild(crearSvgStat('botines'));
                    lineaAsist.append(
                        icoAsist,
                        crearElemento('span', '', `Asist. ${gol.asistente}`)
                    );
                    detalle.appendChild(lineaAsist);
                }

                fila.append(tiempoEl, detalle);

                const puedeVerReplay = !ctx.enPartidoReal && !ctx.enPartido && !!gol.tieneReplay;
                if (puedeVerReplay) {
                    const btnRep = crearElemento('button', 'lobby-goles-item__replay');
                    btnRep.type = 'button';
                    btnRep.dataset.golIndice = String(indice);
                    btnRep.setAttribute('aria-label', `Ver repetición del gol de ${gol.autor || 'jugador'} al ${formatearTiempoExactoGol(gol)}`);
                    btnRep.append(
                        crearElemento('span', 'lobby-goles-item__play', '▶'),
                        crearElemento('span', '', 'Replay')
                    );
                    btnRep.addEventListener('click', () => {
                        cerrarMenuGolesLobby();
                        verGolReplayPostPartido(indice);
                    });
                    fila.appendChild(btnRep);
                }

                body.appendChild(fila);
            });
        }
        menu.appendChild(body);

        if (ctx.tieneReplays) {
            const foot = crearElemento('div', 'lobby-goles-menu__foot');
            const btnTodas = crearElemento('button', 'lobby-goles-menu__all-btn', 'Ver repeticiones en cancha');
            btnTodas.type = 'button';
            btnTodas.addEventListener('click', () => {
                cerrarMenuGolesLobby();
                estado.lobbyVistaPostPartido = 'replay';
                estado.specReplay.replegado = false;
                sincronizarShellTacticaYReplay(estado.sala);
                cargarClipSpecReplay(estado.specReplay.indice);
            });
            foot.appendChild(btnTodas);
            menu.appendChild(foot);
        }
    }

    function toggleMenuGolesLobby(forzar = null) {
        const menu = $('lobbyGolesMenu');
        const btn = $('btnVerGolesMarcador');
        if (!menu || !btn || !estado.sala) return;
        const abrir = typeof forzar === 'boolean' ? forzar : !estado.golesMenuAbierto;
        if (!abrir) {
            cerrarMenuGolesLobby();
            return;
        }
        cerrarPopoverSidebarLobby();
        estado.golesMenuAbierto = true;
        renderizarMenuGolesLobby(estado.sala);
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        btn.classList.add('lobby-ver-goles-btn--activo');
        posicionarMenuGolesLobby();
    }

    function dibujarGolesLobby(sala) {
        const btn = $('btnVerGolesMarcador');
        if (!btn) return;
        const ctx = obtenerContextoGolesLobby(sala);
        btn.hidden = !sala;
        btn.classList.toggle('lobby-ver-goles-btn--con-goles', ctx.goles.length > 0);
        btn.setAttribute('aria-expanded', estado.golesMenuAbierto ? 'true' : 'false');
        btn.classList.toggle('lobby-ver-goles-btn--activo', estado.golesMenuAbierto);

        if (estado.golesMenuAbierto) {
            if (!sala || !estado.panelVisible) {
                cerrarMenuGolesLobby();
            } else {
                renderizarMenuGolesLobby(sala);
                posicionarMenuGolesLobby();
            }
        }
    }

    function limpiarSpecReplay() {
        const sr = estado.specReplay;
        sr.abierto = false;
        sr.replegado = false;
        sr.pausado = false;
        sr.resultadoClave = '';
        sr.goles = [];
        sr.indice = 0;
        sr.elapsedMs = 0;
        sr.enCamaraLenta = false;
        sr.camara = null;
        sr.clips.clear();
        sr.cargandoIndices.clear();
        sr.idleClave = '';
        if (dibujanteSpecReplay) dibujanteSpecReplay.reiniciarEfectos();
        const box = $('specReplayBox');
        if (box) {
            box.hidden = true;
            box.classList.remove('spec-replay--replegado');
        }
        const specCol = document.querySelector('.online-equipo--spec');
        if (specCol) {
            specCol.classList.remove('online-equipo--spec-con-replay', 'online-equipo--spec-replegado', 'online-equipo--spec-expandido');
        }
    }

    function ajustarCanvasSpecReplay(mapa) {
        if (!specReplayCanvas || !mapa || !mapa.width || !mapa.height) return;
        const objetivoW = Math.min(Math.max(1, mapa.width), 680);
        const objetivoH = Math.max(1, Math.round(mapa.height * (objetivoW / Math.max(1, mapa.width))));
        if (specReplayCanvas.width !== objetivoW || specReplayCanvas.height !== objetivoH) {
            specReplayCanvas.width = objetivoW;
            specReplayCanvas.height = objetivoH;
            specReplayCanvas.style.aspectRatio = `${mapa.width} / ${mapa.height}`;
            if (dibujanteSpecReplay) dibujanteSpecReplay.reiniciarEfectos();
        }
    }

    async function cargarClipSpecReplay(posicion) {
        const sr = estado.specReplay;
        const gol = sr.goles[posicion];
        if (!gol || sr.clips.has(gol.indiceOriginal) || sr.cargandoIndices.has(gol.indiceOriginal)) return;
        const claveEsperada = sr.resultadoClave;
        sr.cargandoIndices.add(gol.indiceOriginal);
        const resp = await pedir('sala:verGolReplay', { indice: gol.indiceOriginal });
        sr.cargandoIndices.delete(gol.indiceOriginal);
        if (sr.resultadoClave !== claveEsperada) return;
        if (resp && resp.ok && resp.clip) {
            sr.clips.set(gol.indiceOriginal, resp.clip);
            if (sr.goles[sr.indice] && sr.goles[sr.indice].indiceOriginal === gol.indiceOriginal) {
                sr.elapsedMs = 0;
                sr.camara = null;
                if (dibujanteSpecReplay) dibujanteSpecReplay.reiniciarEfectos();
            }
        }
    }

    function actualizarUiSpecReplay() {
        const sr = estado.specReplay;
        const box = $('specReplayBox');
        const body = $('specReplayBody');
        const toggle = $('specReplayToggle');
        const toggleText = $('specReplayToggleText');
        const specCol = document.querySelector('.online-equipo--spec');
        if (!box) return;

        if (!sr.abierto || !sr.goles.length) {
            box.hidden = true;
            if (specCol) {
                specCol.classList.remove('online-equipo--spec-con-replay', 'online-equipo--spec-replegado', 'online-equipo--spec-expandido');
            }
            return;
        }

        const total = sr.goles.length;
        box.hidden = false;
        box.classList.toggle('spec-replay--replegado', sr.replegado);
        if (specCol) {
            specCol.classList.add('online-equipo--spec-con-replay');
            specCol.classList.toggle('online-equipo--spec-replegado', sr.replegado);
            specCol.classList.toggle('online-equipo--spec-expandido', !sr.replegado);
        }
        if (body) body.hidden = sr.replegado;
        if (toggle) {
            toggle.setAttribute('aria-expanded', sr.replegado ? 'false' : 'true');
            toggle.title = sr.replegado
                ? 'Expandir repeticiones de goles'
                : 'Ver lista de espectadores';
        }
        if (toggleText) {
            toggleText.textContent = sr.replegado ? `▾ Ver goles (${total})` : '▴ Espectadores';
        }

        const nav = window.RepeticionOnline
            ? window.RepeticionOnline.navegarIndiceGol(sr.indice, 0, total)
            : { indice: Math.min(sr.indice, total - 1), puedeAnterior: sr.indice > 0, puedeSiguiente: sr.indice < total - 1 };
        sr.indice = nav.indice;
        const gol = sr.goles[sr.indice];
        const { clubRed, clubBlue } = obtenerClubesSala();
        const nombresClubes = { red: clubRed.nombre, blue: clubBlue.nombre };
        const etiqueta = window.RepeticionOnline
            ? window.RepeticionOnline.formatearEtiquetaGol(gol, sr.indice, total, nombresClubes)
            : {
                titulo: String(sr.indice + 1),
                detalle: (gol && gol.autor) || nombreEquipoSala(gol && gol.equipo),
                minuto: '',
                transmision: `${(gol && gol.autor) || nombreEquipoSala(gol && gol.equipo)} ${sr.indice + 1}`
            };

        const overlayInfo = $('specReplayOverlayInfo');
        if (overlayInfo) {
            overlayInfo.className = `spec-replay__overlay spec-replay__overlay--${gol && gol.equipo === 'blue' ? 'blue' : 'red'}`;
        }
        const overlayText = $('specReplayOverlayText');
        if (overlayText) {
            overlayText.textContent = etiqueta.transmision || `${etiqueta.detalle} ${etiqueta.titulo}`;
        }

        const prevBtn = $('specReplayPrev');
        if (prevBtn) prevBtn.disabled = !nav.puedeAnterior;

        const nextBtn = $('specReplayNext');
        if (nextBtn) nextBtn.disabled = !nav.puedeSiguiente;

        const playBtn = $('specReplayPlayPause');
        if (playBtn) {
            playBtn.textContent = sr.pausado ? '▶' : '⏸';
            playBtn.setAttribute('aria-label', sr.pausado ? 'Reanudar repetición' : 'Pausar repetición');
            playBtn.title = sr.pausado ? 'Reanudar' : 'Pausar';
        }
    }

    function cambiarGolSpecReplay(delta) {
        const sr = estado.specReplay;
        if (!sr.abierto || !sr.goles.length || !window.RepeticionOnline) return;
        const nav = window.RepeticionOnline.navegarIndiceGol(sr.indice, delta, sr.goles.length);
        if (nav.indice === sr.indice) return;
        sr.indice = nav.indice;
        sr.elapsedMs = 0;
        sr.enCamaraLenta = false;
        sr.pausado = false;
        sr.camara = null;
        sr.idleClave = '';
        if (dibujanteSpecReplay) dibujanteSpecReplay.reiniciarEfectos();
        actualizarUiSpecReplay();
        cargarClipSpecReplay(sr.indice);
    }

    function toggleReplegarSpecReplay(forzarReplegado = null) {
        const sr = estado.specReplay;
        if (!sr.abierto) return;
        sr.replegado = typeof forzarReplegado === 'boolean' ? forzarReplegado : !sr.replegado;
        if (!sr.replegado) {
            sr.idleClave = '';
            cargarClipSpecReplay(sr.indice);
        }
        actualizarUiSpecReplay();
    }

    function dibujarSpecReplayLobby(sala) {
        const sr = estado.specReplay;
        const resumenActivo = resumenJugadorActivo();
        const replaysActivos = !!(sala && (!sala.config || sala.config.replaysActivos !== false));
        const resultado = resumenActivo && replaysActivos && sala ? sala.ultimoResultado : null;
        const golesBase = resultado && Array.isArray(resultado.goles) ? resultado.goles : [];
        const golesConClip = window.RepeticionOnline
            ? window.RepeticionOnline.filtrarGolesConReplay(golesBase)
            : [];

        if (!sala || sala.partido || !golesConClip.length) {
            sr.abierto = false;
            sr.enCamaraLenta = false;
            actualizarUiSpecReplay();
            sincronizarShellTacticaYReplay(sala);
            return;
        }

        const firmaFallback = `${golesConClip.length}|${golesConClip.map(g => `${g.indiceOriginal}:${g.minuto}:${g.autor || ''}`).join(',')}`;
        const clave = resultado && resultado.resultadoId
            ? `res:${resultado.resultadoId}`
            : firmaFallback;

        if (sr.resultadoClave !== clave) {
            sr.resultadoClave = clave;
            sr.goles = golesConClip;
            sr.indice = 0;
            sr.replegado = false;
            sr.pausado = false;
            sr.elapsedMs = 0;
            sr.enCamaraLenta = false;
            sr.camara = null;
            sr.clips.clear();
            sr.cargandoIndices.clear();
            sr.idleClave = '';
            if (dibujanteSpecReplay) dibujanteSpecReplay.reiniciarEfectos();
            if (!sala.config || sala.config.modoFormacionBeta !== false) {
                estado.lobbyVistaPostPartido = 'replay';
            }
        } else {
            sr.goles = golesConClip;
        }

        sr.abierto = true;
        ajustarCanvasSpecReplay(sala.mapa);
        actualizarUiSpecReplay();
        sincronizarShellTacticaYReplay(sala);
        if (!sr.replegado) {
            sr.goles.forEach((_, idx) => cargarClipSpecReplay(idx));
        }
    }

    function actualizarSpecReplay(delta) {
        const sr = estado.specReplay;
        if (!dibujanteSpecReplay || !estado.sala || estado.sala.partido) return;
        if (!sr.abierto || sr.replegado || !sr.goles.length) return;

        ajustarCanvasSpecReplay(estado.sala.mapa);
        const gol = sr.goles[sr.indice];
        const clip = gol ? sr.clips.get(gol.indiceOriginal) : null;

        if (!clip || !window.RepeticionOnline || !Array.isArray(clip.frames) || !clip.frames.length) {
            const mapa = estado.sala.mapa;
            const clave = `${mapa.id}|${mapa.width}|${mapa.height}`;
            if (sr.idleClave !== clave) {
                sr.idleClave = clave;
                dibujanteSpecReplay.dibujar(DibujoOnline.estadoVacio(mapa), 0, null, null);
            }
            if (gol) {
                cargarClipSpecReplay(sr.indice);
            }
            return;
        }

        sr.idleClave = '';
        if (!sr.pausado) {
            sr.elapsedMs += delta;
            if (sr.elapsedMs >= clip.duracionMs) {
                const siguienteIdx = window.RepeticionOnline.siguienteIndiceAutoReplay
                    ? window.RepeticionOnline.siguienteIndiceAutoReplay(sr.indice, sr.goles.length)
                    : ((sr.indice + 1) % sr.goles.length);
                const cambioGol = siguienteIdx !== sr.indice;
                sr.indice = siguienteIdx;
                sr.elapsedMs = 0;
                sr.enCamaraLenta = false;
                sr.camara = null;
                dibujanteSpecReplay.reiniciarEfectos();
                if (cambioGol) {
                    sr.idleClave = '';
                    actualizarUiSpecReplay();
                    cargarClipSpecReplay(sr.indice);
                    return;
                }
            }
        }
        sr.elapsedMs = Math.min(clip.duracionMs, Math.max(0, sr.elapsedMs));

        const prog = window.RepeticionOnline.evaluarProgresoReplay(clip, sr.elapsedMs);
        const frameInterp = window.RepeticionOnline.interpolarFrameReplay(clip.frames, prog);
        if (sr.enCamaraLenta !== prog.enCamaraLenta) {
            sr.enCamaraLenta = prog.enCamaraLenta;
        }

        let impactoLento = 0;
        if (prog.enCamaraLenta && prog.frameIndex >= clip.kickIdx) {
            const spanLento = Math.max(1, clip.slowEndIdx - clip.kickIdx);
            impactoLento = Math.min(1, Math.max(0.01, (prog.frameIndex - clip.kickIdx + prog.t) / spanLento));
        }

        const dibujoReplay = estadoParaDibujarReplay(frameInterp, clip);
        let camara = null;
        if (window.CamaraOnline && dibujoReplay.mapa) {
            const foco = dibujoReplay.ball || { x: dibujoReplay.mapa.width / 2, y: dibujoReplay.mapa.height / 2 };
            sr.camara = window.CamaraOnline.actualizarCamaraReplay(
                sr.camara,
                dibujoReplay.mapa,
                foco,
                1,
                prog.enCamaraLenta,
                sr.pausado ? 0 : delta
            );
            camara = sr.camara;
        }
        dibujanteSpecReplay.dibujar(
            dibujoReplay,
            sr.pausado ? 0 : delta * prog.velocidad,
            null,
            camara,
            { camaraLenta: prog.enCamaraLenta, impactoLento, mostrarEstadioCompleto: true }
        );
    }

    function dibujarUltimoResultado(sala) {
        const enPartidoReal = !!(sala && sala.partido && !sala.partido.practica);
        const puntuacion = puntuacionActivaSala(sala);
        renderizarTarjetasPuntuacion(puntuacion, enPartidoReal);
        dibujarGolesLobby(sala);
        dibujarSpecReplayLobby(sala);
        intentarAnimarPuntosFormacion(sala);
    }

    /* ========================= */
    /* SELECTOR FIFA DE CLUBES   */
    /* ========================= */

    function abrirSelectorClubes(equipo) {
        if (!soyAdmin() || !estado.sala || !window.ClubesLaChaula) return;
        estado.clubObjetivoEquipo = equipo === 'blue' ? 'blue' : 'red';
        estado.clubLigaFiltro = 'Todas';
        estado.clubBusqueda = '';
        if ($('fifaBuscar')) $('fifaBuscar').value = '';
        if ($('fifaTitulo')) {
            $('fifaTitulo').textContent = `CLUB · ${sinTildesMayus(nombreEquipoSala(estado.clubObjetivoEquipo))}`;
        }
        renderizarSelectorClubes();
        $('dialogoClubes').showModal();
        if ($('fifaBuscar')) $('fifaBuscar').focus();
    }

    function renderizarSelectorClubes() {
        if (!window.ClubesLaChaula) return;
        const contLigas = $('fifaLigas');
        const grid = $('fifaGrid');
        if (!contLigas || !grid) return;

        const ligas = ['Todas', ...Array.from(new Set(window.ClubesLaChaula.CLUBES.map(c => c.liga)))];
        contLigas.textContent = '';
        ligas.forEach(liga => {
            const btn = crearElemento('button', 'fifa-liga-btn', liga);
            btn.type = 'button';
            btn.setAttribute('role', 'tab');
            const activa = estado.clubLigaFiltro === liga;
            btn.classList.toggle('fifa-liga-btn--activa', activa);
            btn.setAttribute('aria-selected', String(activa));
            btn.addEventListener('click', () => {
                estado.clubLigaFiltro = liga;
                renderizarSelectorClubes();
            });
            contLigas.appendChild(btn);
        });

        const clubsCfg = (estado.sala && estado.sala.config && estado.sala.config.clubes) || { red: 'boca', blue: 'river' };
        const elegidoId = clubsCfg[estado.clubObjetivoEquipo];
        const q = estado.clubBusqueda.trim().toLowerCase();

        const filtrados = window.ClubesLaChaula.CLUBES.filter(c => {
            if (estado.clubLigaFiltro !== 'Todas' && c.liga !== estado.clubLigaFiltro) return false;
            if (q && !`${c.nombre} ${c.sigla} ${c.liga}`.toLowerCase().includes(q)) return false;
            return true;
        });

        grid.textContent = '';
        if (!filtrados.length) {
            grid.appendChild(crearElemento('p', 'online-miniaturas__vacio', 'No se encontraron clubes con ese filtro.'));
            return;
        }

        filtrados.forEach(club => {
            const card = crearElemento('button', 'fifa-club-card');
            card.type = 'button';
            card.setAttribute('role', 'option');
            card.style.setProperty('--club-accent', club.primario || '#fbbf24');
            const elegido = club.id === elegidoId;
            card.classList.toggle('fifa-club-card--elegido', elegido);
            card.setAttribute('aria-selected', String(elegido));
            card.setAttribute('aria-label', `${club.nombre} (${club.liga})`);

            const ribbon = crearElemento('span', 'fifa-club-ribbon');
            ribbon.setAttribute('aria-hidden', 'true');

            const crestWrap = crearElemento('span', 'fifa-club-crest-wrap');
            const img = crearElemento('img');
            img.alt = `Escudo de ${club.nombre}`;
            aplicarEscudoImg(img, club);
            crestWrap.appendChild(img);

            const pill = crearElemento('span', 'fifa-club-nombre', club.nombre);

            card.append(
                ribbon,
                crestWrap,
                pill,
                crearElemento('span', 'fifa-club-liga', `${club.liga} · ${club.sigla}`)
            );
            card.addEventListener('click', () => {
                const clubes = {
                    ...(estado.sala && estado.sala.config && estado.sala.config.clubes),
                    [estado.clubObjetivoEquipo]: club.id
                };
                accion('sala:config', { clubes });
                $('dialogoClubes').close();
            });
            grid.appendChild(card);
        });
    }

    if ($('btnEscudoRojo')) $('btnEscudoRojo').addEventListener('click', () => abrirSelectorClubes('red'));
    if ($('btnEscudoAzul')) $('btnEscudoAzul').addEventListener('click', () => abrirSelectorClubes('blue'));
    if ($('cerrarClubes')) $('cerrarClubes').addEventListener('click', () => $('dialogoClubes').close());
    if ($('fifaBuscar')) {
        $('fifaBuscar').addEventListener('input', evento => {
            estado.clubBusqueda = evento.target.value || '';
            renderizarSelectorClubes();
        });
    }

    /* ========================= */
    /* CONTROLES DE PARTIDA      */
    /* ========================= */

    ['cfgTiempo', 'cfgGoles'].forEach(id => {
        $(id).addEventListener('change', evento => {
            const clave = { cfgTiempo: 'tiempoMin', cfgGoles: 'goles' }[id];
            accion('sala:config', { [clave]: Number(evento.target.value) });
            evento.target.blur();
        });
    });
    $('cfgModo').addEventListener('change', evento => {
        accion('sala:config', { modo: evento.target.value });
        evento.target.blur();
    });
    $('cfgCombinar').addEventListener('change', evento => accion('sala:config', { combinarPoderes: evento.target.checked }));
    $('cfgBloqueo').addEventListener('change', evento => accion('sala:config', { equiposBloqueados: evento.target.checked }));
    if ($('cfgReplays')) {
        $('cfgReplays').addEventListener('change', evento => accion('sala:config', { replaysActivos: evento.target.checked }));
    }
    if ($('cfgResumen')) {
        $('cfgResumen').checked = resumenJugadorActivo();
        $('cfgResumen').addEventListener('change', evento => guardarResumenJugador(evento.target.checked));
    }
    if ($('panelBtnVolverJuego')) {
        $('panelBtnVolverJuego').addEventListener('click', async () => {
            if (!estado.sala || !estado.sala.partido) return;
            mostrarPanel(false);
            if (soyAdmin() && estado.sala.partido.pausado) {
                await accion('partido:pausa');
            }
        });
    }
    [['red', 'btnFormacionRojo', 'btnMovilFormacionRojo', 'menuFormacionRojo'], ['blue', 'btnFormacionAzul', 'btnMovilFormacionAzul', 'menuFormacionAzul']].forEach(([equipo, btnId, btnMovilId, menuId]) => {
        const alternar = (evento, origenBtn) => {
            evento.stopPropagation();
            if (!estado.sala || !origenBtn || origenBtn.disabled) return;
            const abrir = formacionMenuAbierto !== equipo;
            cerrarMenuFormacion();
            if (abrir) {
                formacionMenuAbierto = equipo;
                if ($(btnId)) $(btnId).setAttribute('aria-expanded', 'true');
                if ($(btnMovilId)) $(btnMovilId).setAttribute('aria-expanded', 'true');
                if ($(menuId)) $(menuId).hidden = false;
            }
        };
        const btn = $(btnId);
        if (btn) btn.addEventListener('click', evento => alternar(evento, btn));
        const btnMovil = $(btnMovilId);
        if (btnMovil) btnMovil.addEventListener('click', evento => alternar(evento, btnMovil));
    });
    [['red', 'btnBloquearFormacionRojo', 'btnMovilBloquearRojo'], ['blue', 'btnBloquearFormacionAzul', 'btnMovilBloquearAzul']].forEach(([equipo, btnId, btnMovilId]) => {
        const disparar = (evento, origenBtn) => {
            evento.stopPropagation();
            if (!estado.sala || !origenBtn || origenBtn.disabled) return;
            cerrarMenuFormacion();
            cerrarMenuAccionTactica();
            accion('sala:bloquearFormacion', { equipo });
        };
        const btn = $(btnId);
        if (btn) btn.addEventListener('click', evento => disparar(evento, btn));
        const btnMovil = $(btnMovilId);
        if (btnMovil) btnMovil.addEventListener('click', evento => disparar(evento, btnMovil));
    });
    if ($('btnMovilSoloAdminEquipos')) {
        $('btnMovilSoloAdminEquipos').addEventListener('click', evento => {
            evento.stopPropagation();
            const desktopBtn = $('btnSoloAdminEquipos');
            if (desktopBtn) desktopBtn.click();
        });
    }
    if ($('btnCancelarNuevoLider')) {
        $('btnCancelarNuevoLider').addEventListener('click', evento => {
            evento.stopPropagation();
            estado.pendienteNuevoLider = null;
            if (estado.sala) dibujarTactica(estado.sala);
        });
    }
    window.addEventListener('pointerdown', evento => {
        if (formacionMenuAbierto) {
            if (!evento.target || !evento.target.closest || (!evento.target.closest('.tactica-formacion-picker') && !evento.target.closest('.lobby-mobile-tactica-bar'))) {
                cerrarMenuFormacion();
            }
        }
        if (tacticaAccionJugadorId) {
            if (evento.button === 2 && evento.target && evento.target.closest && evento.target.closest('.tactica-token')) {
                return;
            }
            if (!evento.target || !evento.target.closest || (!evento.target.closest('#tacticaAccionMenu') && !evento.target.closest('.tactica-token'))) {
                cerrarMenuAccionTactica();
            }
        }
    });
    document.querySelectorAll('[data-tactica-unirme]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!estado.sala || !estado.tuId) return;
            if (btn.dataset.modoSolicitar === '1') {
                accion('sala:solicitarEquipo', { equipo: btn.dataset.tacticaUnirme });
                return;
            }
            iniciarCambioEquipoPropio(btn.dataset.tacticaUnirme || null);
        });
    });
    document.querySelectorAll('[data-mobile-join]').forEach(el => {
        el.addEventListener('click', evento => {
            if (!estado.modoMovilLobby || !estado.sala || !estado.tuId) return;
            evento.stopPropagation();
            const eq = el.dataset.mobileJoin || '';
            if (!eq) return;
            const yo = estado.sala.jugadores.find(j => j.id === estado.tuId);
            if (!yo || yo.equipo === eq) return;
            if (el.dataset.modoSolicitar === '1') {
                accion('sala:solicitarEquipo', { equipo: eq });
                return;
            }
            if (el.classList.contains('tactica-pitch-team--joinable')) {
                iniciarCambioEquipoPropio(eq);
            }
        });
    });
    document.querySelectorAll('[data-solicitar-equipo]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!estado.sala || !estado.tuId) return;
            accion('sala:solicitarEquipo', { equipo: btn.dataset.solicitarEquipo });
        });
    });

    function evaluarDropTactica(clientX, clientY) {
        const cancha = $('tacticaCancha');
        const banco = $('tacticaBanco');
        const drag = tacticaDragState;
        if (!drag || !estado.sala) return;
        const sala = estado.sala;
        const admin = soyAdmin();
        const yo = sala.jugadores.find(j => j.id === estado.tuId);
        const obj = sala.jugadores.find(j => j.id === drag.jugadorId);
        const miEquipo = yo && (yo.equipo === 'red' || yo.equipo === 'blue') ? yo.equipo : null;
        const lideres = sala.lideres || {};
        const soyLiderRojo = !!(yo && lideres.red === yo.id);
        const soyLiderAzul = !!(yo && lideres.blue === yo.id);
        const bloqueado = !!(sala.config && sala.config.equiposBloqueados);
        const Formacion = window.FormacionOnline;

        if (cancha) cancha.classList.remove('tactica-cancha--drop-red', 'tactica-cancha--drop-blue');
        if (banco) banco.classList.remove('tactica-banco--drop');
        document.querySelectorAll('.tactica-token--swap-target').forEach(el => {
            el.classList.remove('tactica-token--swap-target');
        });
        drag.swapTargetId = null;

        if (!yo || !obj) return;

        if (drag.moved) {
            let mejorToken = null;
            let mejorDist = Infinity;
            document.querySelectorAll('.tactica-token').forEach(tok => {
                if (tok === drag.tokenEl || !tok.dataset.jugadorId || tok.dataset.jugadorId === drag.jugadorId) return;
                const tokObj = sala.jugadores.find(j => j.id === tok.dataset.jugadorId);
                if (!tokObj) return;
                if (Formacion && typeof Formacion.puedeIntercambiarEnTactica === 'function') {
                    const permSwap = Formacion.puedeIntercambiarEnTactica({
                        actor: yo,
                        jugadorA: obj,
                        jugadorB: tokObj,
                        sala
                    });
                    const aceptaHandoff = permSwap.requiereNuevoLider && obj.id === yo.id;
                    if (!permSwap.ok && !aceptaHandoff) return;
                }

                if (tok.classList.contains('tactica-token--bench')) {
                    const tr = tok.getBoundingClientRect();
                    if (clientX >= tr.left - 4 && clientX <= tr.right + 4 && clientY >= tr.top - 4 && clientY <= tr.bottom + 4) {
                        const d = Math.hypot(clientX - (tr.left + tr.width / 2), clientY - (tr.top + tr.height / 2));
                        if (d < mejorDist) {
                            mejorDist = d;
                            mejorToken = tok;
                        }
                    }
                } else {
                    const disco = tok.querySelector('.tactica-token__disco') || tok;
                    const dr = disco.getBoundingClientRect();
                    const cx = dr.left + dr.width / 2;
                    const cy = dr.top + dr.height / 2;
                    const dist = Math.hypot(clientX - cx, clientY - cy);
                    if (dist <= 26 && dist < mejorDist) {
                        mejorDist = dist;
                        mejorToken = tok;
                    }
                }
            });
            if (mejorToken) {
                mejorToken.classList.add('tactica-token--swap-target');
                drag.swapTargetId = mejorToken.dataset.jugadorId;
                return;
            }
        }

        const esPropio = drag.jugadorId === estado.tuId;
        if (banco) {
            const br = banco.getBoundingClientRect();
            if (clientX >= br.left && clientX <= br.right && clientY >= br.top && clientY <= br.bottom) {
                const permBanco = Formacion && typeof Formacion.puedeMoverEnTactica === 'function'
                    ? Formacion.puedeMoverEnTactica({ actor: yo, objetivo: obj, destinoEquipo: null, sala })
                    : { ok: esPropio ? true : admin };
                const puedeBanco = permBanco.ok || (esPropio && permBanco.requiereNuevoLider);
                if (puedeBanco) {
                    banco.classList.add('tactica-banco--drop');
                    drag.targetEquipo = null;
                    drag.targetPos = null;
                    return;
                }
            }
        }

        if (cancha) {
            const cr = cancha.getBoundingClientRect();
            if (cr.width > 0 && cr.height > 0 && clientX >= cr.left && clientX <= cr.right && clientY >= cr.top && clientY <= cr.bottom) {
                const rawX = (clientX - cr.left) / cr.width;
                const rawY = (clientY - cr.top) / cr.height;
                let equipoDestino = rawX >= 0.5 ? 'blue' : 'red';
                if (!esPropio && (drag.origenEquipo === 'red' || drag.origenEquipo === 'blue')) {
                    if (!admin) {
                        equipoDestino = drag.origenEquipo;
                    }
                } else if (!esPropio && !drag.origenEquipo && !admin) {
                    if (soyLiderRojo && !soyLiderAzul) equipoDestino = 'red';
                    else if (soyLiderAzul && !soyLiderRojo) equipoDestino = 'blue';
                } else if (esPropio && !admin && (drag.origenEquipo === 'red' || drag.origenEquipo === 'blue') && (bloqueado || (equipoDestino !== drag.origenEquipo && sala.bloqueoFormacionEquipo && sala.bloqueoFormacionEquipo[equipoDestino]))) {
                    equipoDestino = drag.origenEquipo;
                }

                const permPitch = Formacion && typeof Formacion.puedeMoverEnTactica === 'function'
                    ? Formacion.puedeMoverEnTactica({ actor: yo, objetivo: obj, destinoEquipo: equipoDestino, sala })
                    : { ok: true };
                if (!permPitch.ok && !(esPropio && permPitch.requiereNuevoLider)) {
                    return;
                }

                const clamped = Formacion
                    ? Formacion.clampFormacionEquipo({ x: rawX, y: rawY }, equipoDestino)
                    : { x: Math.max(0.06, Math.min(0.94, rawX)), y: Math.max(0.1, Math.min(0.9, rawY)) };
                drag.targetEquipo = equipoDestino;
                drag.targetPos = clamped;
                cancha.classList.add(equipoDestino === 'blue' ? 'tactica-cancha--drop-blue' : 'tactica-cancha--drop-red');
                return;
            }
        }
    }

    window.addEventListener('pointermove', evento => {
        if (!tacticaDragState || evento.pointerId !== tacticaDragState.pointerId) return;
        const dx = evento.clientX - tacticaDragState.startX;
        const dy = evento.clientY - tacticaDragState.startY;
        if (!tacticaDragState.moved && Math.hypot(dx, dy) > 4) {
            tacticaDragState.moved = true;
        }
        if (tacticaDragState.ghost) {
            tacticaDragState.ghost.style.left = `${evento.clientX}px`;
            tacticaDragState.ghost.style.top = `${evento.clientY}px`;
        }
        evaluarDropTactica(evento.clientX, evento.clientY);
    });

    function finalizarDragTactica(evento) {
        if (!tacticaDragState || (evento && evento.pointerId !== undefined && evento.pointerId !== tacticaDragState.pointerId)) return;
        const drag = tacticaDragState;
        if (evento && typeof evento.clientX === 'number' && typeof evento.clientY === 'number') {
            evaluarDropTactica(evento.clientX, evento.clientY);
        }
        const { jugadorId, origenEquipo, moved, targetEquipo, targetPos, swapTargetId } = drag;
        limpiarDragTactica();
        if (moved && estado.sala && (!estado.sala.config || estado.sala.config.modoFormacionBeta !== false)) {
            ignorarClickTacticaHasta = performance.now() + 250;
            if (swapTargetId && swapTargetId !== jugadorId) {
                if (jugadorId === estado.tuId) {
                    const objB = estado.sala.jugadores.find(j => j.id === swapTargetId);
                    const eqDest = objB && (objB.equipo === 'red' || objB.equipo === 'blue') ? objB.equipo : null;
                    iniciarCambioEquipoPropio(eqDest, { swapTargetId });
                } else {
                    accion('sala:intercambiarTactica', { jugadorAId: jugadorId, jugadorBId: swapTargetId });
                }
            } else if (jugadorId === estado.tuId && origenEquipo && targetEquipo !== origenEquipo) {
                iniciarCambioEquipoPropio(targetEquipo, { formacion: targetPos });
            } else {
                moverJugador(jugadorId, targetEquipo, targetPos);
            }
        }
    }

    window.addEventListener('pointerup', finalizarDragTactica);
    window.addEventListener('pointercancel', () => limpiarDragTactica());

    TIPOS_POWERUP.forEach(({ id, btnId }) => {
        const btn = $(btnId);
        if (!btn) return;
        btn.addEventListener('click', () => {
            if (!estado.sala || !soyAdmin() || (estado.sala.partido && !estado.sala.partido.practica)) return;
            const cfg = estado.sala.config;
            const actualModo = cfg.potenciadoresModo || (cfg.powerUps ? 'aleatorio' : 'desactivado');
            const actuales = new Set(Array.isArray(cfg.potenciadoresActivos) ? cfg.potenciadoresActivos : ['SUPER_KICK', 'BIG', 'SPEED']);
            if (actualModo === 'desactivado') {
                actuales.add(id);
                accion('sala:config', {
                    potenciadoresActivos: Array.from(actuales),
                    potenciadoresModo: 'determinado'
                });
                return;
            }
            if (actuales.has(id)) actuales.delete(id);
            else actuales.add(id);
            const lista = Array.from(actuales);
            if (!lista.length) {
                accion('sala:config', { potenciadoresActivos: [], potenciadoresModo: 'desactivado' });
            } else {
                accion('sala:config', { potenciadoresActivos: lista });
            }
        });
    });

    document.querySelectorAll('#cfgModoPotenciadores .mode-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!estado.sala || !soyAdmin() || (estado.sala.partido && !estado.sala.partido.practica)) return;
            const nuevoModo = btn.dataset.pumode;
            const cfg = estado.sala.config;
            const activos = Array.isArray(cfg.potenciadoresActivos) ? cfg.potenciadoresActivos : [];
            const payload = { potenciadoresModo: nuevoModo };
            if (nuevoModo !== 'desactivado' && activos.length === 0) {
                payload.potenciadoresActivos = ['SUPER_KICK', 'BIG', 'SPEED'];
            }
            accion('sala:config', payload);
        });
    });

    document.querySelectorAll('#cfgVisibilidadSala .mode-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!estado.sala || !soyAdmin()) return;
            const privada = btn.dataset.privada === 'true';
            accion('sala:config', { privada });
        });
    });

    if ($('cfgClaveSala')) {
        $('cfgClaveSala').addEventListener('change', evento => {
            if (!estado.sala || !soyAdmin()) return;
            accion('sala:config', { clave: evento.target.value });
            evento.target.blur();
        });
    }

    if ($('hudBtnPausa')) $('hudBtnPausa').addEventListener('click', () => accion('partido:pausa'));
    if ($('hudBtnDetener')) {
        $('hudBtnDetener').addEventListener('click', async () => {
            if (!estado.sala || !estado.sala.partido) return;
            const partido = estado.sala.partido;
            if (partido.practica) {
                if (estoyParticipandoEnPractica()) {
                    await accion('practica:salir');
                    mostrarPanel(true);
                } else if (soyAdmin()) {
                    accion('partido:detener');
                }
                return;
            }
            if (soyAdmin()) accion('partido:detener');
        });
    }
    if ($('hudBtnPelota')) {
        $('hudBtnPelota').addEventListener('click', evento => {
            evento.currentTarget.blur();
            if (!estoyParticipandoEnPractica()) return;
            accion('practica:pelota');
        });
    }
    if ($('btnPractica')) {
        $('btnPractica').addEventListener('click', async () => {
            if (!estado.sala) return;
            const partido = estado.sala.partido;
            if (partido && !partido.practica) {
                if (soyAdmin()) accion('partido:detener');
                return;
            }
            if (partido && partido.practica) {
                if (estoyParticipandoEnPractica()) {
                    await accion('practica:salir');
                } else {
                    const res = await accion('partido:iniciar', { practica: true });
                    if (res && res.ok) mostrarPanel(false);
                }
                return;
            }
            const res = await accion('partido:iniciar', { practica: true });
            if (res && res.ok) {
                mostrarPanel(false);
            }
        });
    }
    if ($('specReplayPrev')) $('specReplayPrev').addEventListener('click', () => cambiarGolSpecReplay(-1));
    if ($('specReplayNext')) $('specReplayNext').addEventListener('click', () => cambiarGolSpecReplay(1));
    if ($('specReplayToggle')) $('specReplayToggle').addEventListener('click', () => toggleReplegarSpecReplay());
    if ($('specReplayPlayPause')) {
        $('specReplayPlayPause').addEventListener('click', () => {
            const sr = estado.specReplay;
            if (!sr.abierto) return;
            sr.pausado = !sr.pausado;
            actualizarUiSpecReplay();
        });
    }
    if ($('specReplayAmpliar')) {
        $('specReplayAmpliar').addEventListener('click', () => {
            const sr = estado.specReplay;
            const gol = sr.goles[sr.indice];
            if (gol) verGolReplayPostPartido(gol.indiceOriginal);
        });
    }
    function establecerVistaLobbyPostPartido(vista) {
        if (vista === 'replay') {
            estado.lobbyVistaPostPartido = 'replay';
            estado.specReplay.replegado = false;
            sincronizarShellTacticaYReplay(estado.sala);
            cargarClipSpecReplay(estado.specReplay.indice);
        } else {
            estado.lobbyVistaPostPartido = 'formacion';
            sincronizarShellTacticaYReplay(estado.sala);
            if (estado.sala) intentarAnimarPuntosFormacion(estado.sala);
        }
    }

    function alternarVistaLobbyPostPartido() {
        const tieneReplays = !!(
            estado.sala
            && !estado.sala.partido
            && estado.specReplay.abierto
            && estado.specReplay.goles
            && estado.specReplay.goles.length > 0
        );
        const siguiente = window.RepeticionOnline
            ? window.RepeticionOnline.alternarVistaLobbyReplay(estado.lobbyVistaPostPartido, tieneReplays)
            : (tieneReplays && estado.lobbyVistaPostPartido !== 'replay' ? 'replay' : 'formacion');
        establecerVistaLobbyPostPartido(siguiente);
    }

    if ($('btnVolverFormaciones')) {
        $('btnVolverFormaciones').addEventListener('click', () => {
            establecerVistaLobbyPostPartido('formacion');
        });
    }
    if ($('btnVerGolesMarcador')) {
        $('btnVerGolesMarcador').addEventListener('click', (e) => {
            e.stopPropagation();
            toggleMenuGolesLobby();
        });
    }
    document.addEventListener('pointerdown', (e) => {
        if (!estado.golesMenuAbierto) return;
        const menu = $('lobbyGolesMenu');
        const btn = $('btnVerGolesMarcador');
        if ((menu && menu.contains(e.target)) || (btn && btn.contains(e.target))) return;
        cerrarMenuGolesLobby();
    });
    const SECCIONES_SIDEBAR_LOBBY = {
        config: {
            slotId: 'lobbyConfigSlot',
            btnId: 'btnAbrirConfigCompacto',
            closeBtnId: 'btnCerrarConfigCompacto',
            cardId: 'lobbyMatchdayCard',
            headId: 'lobbyConfigPopoverHead',
            popoverClass: 'lobby-matchday-card--popover',
            ariaLabel: 'Configuraciones de la sala',
            defaultHeight: 184
        },
        estadio: {
            slotId: 'lobbyStadiumSlot',
            btnId: 'btnAbrirEstadioCompacto',
            closeBtnId: 'btnCerrarEstadioCompacto',
            cardId: 'lobbyStadiumSection',
            headId: 'lobbyStadiumPopoverHead',
            popoverClass: 'lobby-stadium-card-wrap--popover',
            ariaLabel: 'Estadio de la sala',
            defaultHeight: 132
        },
        dorsal: {
            slotId: 'lobbyDorsalSlot',
            btnId: 'btnAbrirDorsalCompacto',
            closeBtnId: 'btnCerrarDorsalCompacto',
            cardId: 'lobbyDorsalQuick',
            headId: 'lobbyDorsalPopoverHead',
            popoverClass: 'lobby-dorsal-card--popover',
            ariaLabel: 'Tu dorsal',
            defaultHeight: 68
        }
    };
    const CLAVES_SIDEBAR_LOBBY = ['config', 'estadio', 'dorsal'];

    function posicionarPopoverSidebarLobby() {
        const clave = estado.lobbyPopoverActivo;
        const host = $('lobbyConfigPopoverHost');
        const side = document.querySelector('.lobby-side-panel');
        if (!clave || !host || host.hidden) return;
        const meta = SECCIONES_SIDEBAR_LOBBY[clave];
        const btn = meta ? $(meta.btnId) : null;
        if (!btn) return;
        const btnRect = btn.getBoundingClientRect();
        const panelRect = side ? side.getBoundingClientRect() : btnRect;
        const popW = Math.min(324, Math.max(240, window.innerWidth - 24));
        host.style.width = `${popW}px`;
        const popH = Math.min(host.scrollHeight || host.offsetHeight || 220, window.innerHeight - 24);
        const pos = window.LayoutLobbyOnline
            ? window.LayoutLobbyOnline.calcularPosicionPopoverConfig({
                btnRect,
                panelRect,
                popoverWidth: popW,
                popoverHeight: popH,
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
                margen: 12
            })
            : {
                left: Math.max(12, Math.round(panelRect.left - popW - 12)),
                top: Math.max(12, Math.min(window.innerHeight - popH - 12, Math.round(btnRect.top))),
                width: popW
            };
        host.style.width = `${pos.width}px`;
        host.style.left = `${pos.left}px`;
        host.style.top = `${pos.top}px`;
    }

    function sincronizarSeccionSidebar(clave) {
        const meta = SECCIONES_SIDEBAR_LOBBY[clave];
        if (!meta) return;
        const slot = $(meta.slotId);
        const btn = $(meta.btnId);
        const card = $(meta.cardId);
        const head = $(meta.headId);
        const host = $('lobbyConfigPopoverHost');
        if (!slot || !btn || !card || !host) return;

        // Si la tarjeta está montada dentro del modal móvil de Configuración, no tocar su padre.
        if (estado.mobileModalActivo === 'config' && (clave === 'config' || clave === 'dorsal')) {
            return;
        }

        const esCompacta = !estado.modoMovilLobby && Boolean(estado.lobbyCompacto[clave]);
        const estaAbierta = esCompacta && estado.lobbyPopoverActivo === clave;

        btn.hidden = !esCompacta;
        btn.setAttribute('aria-expanded', estaAbierta ? 'true' : 'false');
        btn.classList.toggle('lobby-config-compact-btn--activo', estaAbierta);

        if (estaAbierta) {
            if (card.parentElement !== host) host.appendChild(card);
            card.hidden = false;
            card.classList.add(meta.popoverClass);
            if (head) head.hidden = false;
            host.setAttribute('aria-label', meta.ariaLabel);
        } else {
            card.classList.remove(meta.popoverClass);
            if (head) head.hidden = true;
            if (card.parentElement !== slot) slot.appendChild(card);
            card.hidden = esCompacta;
        }
    }

    function cerrarPopoverSidebarLobby() {
        const previo = estado.lobbyPopoverActivo;
        estado.lobbyPopoverActivo = null;
        const host = $('lobbyConfigPopoverHost');
        if (host) host.hidden = true;
        CLAVES_SIDEBAR_LOBBY.forEach(clave => sincronizarSeccionSidebar(clave));
        if (previo === 'config') cerrarPickerLobbyMd();
        ocultarTooltipLobby();
    }

    function togglePopoverSidebarLobby(clave, forzar = null) {
        if (estado.modoMovilLobby || !estado.lobbyCompacto[clave]) return;
        const host = $('lobbyConfigPopoverHost');
        if (!host) return;
        const abrir = typeof forzar === 'boolean' ? forzar : (estado.lobbyPopoverActivo !== clave);
        if (!abrir) {
            cerrarPopoverSidebarLobby();
            return;
        }
        cerrarMenuGolesLobby();
        if (estado.lobbyPopoverActivo && estado.lobbyPopoverActivo !== clave) {
            if (estado.lobbyPopoverActivo === 'config') cerrarPickerLobbyMd();
        }
        estado.lobbyPopoverActivo = clave;
        CLAVES_SIDEBAR_LOBBY.forEach(k => sincronizarSeccionSidebar(k));
        host.hidden = false;
        posicionarPopoverSidebarLobby();
        if (clave === 'dorsal') {
            actualizarDorsalRapidoLobby();
        }
    }

    function abrirMobileModal(tipo) {
        if (tipo !== 'config' && tipo !== 'chat' && tipo !== 'touch') return;
        cerrarMenuGolesLobby();
        cerrarMenuFormacion();
        cerrarPopoverSidebarLobby();
        if (estado.modalEstadiosAbierto) abrirModalEstadios(false);

        if (tipo === 'touch') {
            estado.mobileModalActivo = 'touch';
            sincronizarControlesTactiles();
            if ($('mobileModalTouchConfig')) $('mobileModalTouchConfig').hidden = false;
            actualizarVisibilidadControlesTactiles();
            return;
        }

        if (estado.mobileModalActivo && estado.mobileModalActivo !== tipo) {
            cerrarMobileModal();
        }

        estado.mobileModalActivo = tipo;
        if (tipo === 'config') {
            const modal = $('mobileModalConfig');
            const cfgHost = $('mobileConfigCardHost');
            const dorsalHost = $('mobileDorsalCardHost');
            const cfgCard = $('lobbyMatchdayCard');
            const dorsalCard = $('lobbyDorsalQuick');
            const cfgHead = $('lobbyConfigPopoverHead');
            const dorsalHead = $('lobbyDorsalPopoverHead');
            if (cfgHead) cfgHead.hidden = true;
            if (dorsalHead) dorsalHead.hidden = true;
            if (cfgCard && cfgHost) {
                cfgCard.classList.remove('lobby-matchday-card--popover');
                cfgCard.hidden = false;
                if (cfgCard.parentElement !== cfgHost) cfgHost.appendChild(cfgCard);
            }
            if (dorsalCard && dorsalHost) {
                dorsalCard.classList.remove('lobby-dorsal-card--popover');
                dorsalCard.hidden = false;
                if (dorsalCard.parentElement !== dorsalHost) dorsalHost.appendChild(dorsalCard);
            }
            if (estado.sala) dibujarPreviaLobby(estado.sala);
            actualizarDorsalRapidoLobby();
            sincronizarControlesTactiles();
            if (modal) modal.hidden = false;
        } else if (tipo === 'chat') {
            soltarTeclas();
            const modal = $('mobileModalChat');
            if (estado.chat) estado.chat.sinLeer = 0;
            sincronizarUiChat();
            if (modal) modal.hidden = false;
            const lista = $('mobileChatLista');
            if (lista) {
                requestAnimationFrame(() => {
                    lista.scrollTop = lista.scrollHeight;
                });
            }
        }
        actualizarVisibilidadControlesTactiles();
    }

    function cerrarMobileModal(soloTop = false) {
        const previo = estado.mobileModalActivo;
        if (!previo) return;
        if (previo === 'touch' && soloTop) {
            if ($('mobileModalTouchConfig')) $('mobileModalTouchConfig').hidden = true;
            const cfgAbierto = $('mobileModalConfig') && !$('mobileModalConfig').hidden;
            estado.mobileModalActivo = cfgAbierto ? 'config' : null;
            actualizarVisibilidadControlesTactiles();
            return;
        }
        estado.mobileModalActivo = null;
        if ($('mobileModalTouchConfig')) $('mobileModalTouchConfig').hidden = true;
        if ($('mobileModalConfig')) $('mobileModalConfig').hidden = true;
        if ($('mobileModalChat')) $('mobileModalChat').hidden = true;
        if (previo === 'config' || previo === 'touch') {
            cerrarPickerLobbyMd();
            CLAVES_SIDEBAR_LOBBY.forEach(clave => sincronizarSeccionSidebar(clave));
        }
        if (previo === 'chat') {
            const inp = $('mobileChatTexto');
            if (inp && document.activeElement === inp) inp.blur();
            sincronizarUiChat();
        }
        actualizarVisibilidadControlesTactiles();
    }

    function evaluarLayoutLobby() {
        const esMovil = window.LayoutLobbyOnline
            ? window.LayoutLobbyOnline.esModoMovilLobby({
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight
            })
            : (window.innerWidth <= 640 || (window.innerWidth <= 940 && window.innerHeight <= 540));

        const enSala = Boolean(estado.salaId);
        const activarMovil = enSala && esMovil;
        const cambioModo = activarMovil !== estado.modoMovilLobby;
        estado.modoMovilLobby = activarMovil;
        document.body.classList.toggle('online--movil-lobby', activarMovil);

        if (cambioModo) {
            if (activarMovil) {
                cerrarPopoverSidebarLobby();
                estado.lobbyCompacto = { config: false, estadio: false, dorsal: false };
                CLAVES_SIDEBAR_LOBBY.forEach(k => sincronizarSeccionSidebar(k));
            } else {
                cerrarMobileModal();
            }
            if (estado.sala) {
                sincronizarBotonesPlayLobby(estado.sala);
                dibujarTactica(estado.sala);
            }
            actualizarVisibilidadControlesTactiles();
        }

        if (activarMovil || !estado.salaId || !estado.panelVisible || estado.tabActiva !== 'sala') {
            return;
        }

        const side = document.querySelector('.lobby-side-panel');
        if (!side) return;
        const sideRect = side.getBoundingClientRect();
        if (sideRect.height <= 0 || sideRect.width <= 0) return;

        const slotIds = new Set(CLAVES_SIDEBAR_LOBBY.map(k => SECCIONES_SIDEBAR_LOBBY[k].slotId));
        const margenChat = 54;
        const alturaViewportDisp = Math.max(0, window.innerHeight - sideRect.top - margenChat);
        const alturaDisponible = Math.min(Math.max(0, side.clientHeight - margenChat), alturaViewportDisp);

        const gap = 7;
        const hijosFijos = Array.from(side.children).filter(el => !slotIds.has(el.id) && !el.hidden && el.offsetHeight > 0);
        const alturaFijos = hijosFijos.reduce((acc, el) => acc + el.offsetHeight, 0) + ((hijosFijos.length + 2) * gap);

        const recortado = { config: false, estadio: false, dorsal: false };
        let alturaBtnCompacto = 42;
        CLAVES_SIDEBAR_LOBBY.forEach(clave => {
            const meta = SECCIONES_SIDEBAR_LOBBY[clave];
            const slot = $(meta.slotId);
            const card = $(meta.cardId);
            const btn = $(meta.btnId);
            if (btn && !btn.hidden && btn.offsetHeight > 24) {
                alturaBtnCompacto = btn.offsetHeight;
            }
            if (!estado.lobbyCompacto[clave] && slot && card && card.parentElement === slot && !card.hidden) {
                const nat = Math.max(card.scrollHeight, card.offsetHeight);
                if (nat > 40) estado.lobbyAlturasInline[clave] = nat;
                const cardRect = card.getBoundingClientRect();
                recortado[clave] = (card.scrollHeight > card.clientHeight + 2)
                    || (cardRect.bottom > window.innerHeight - margenChat + 4);
            }
        });

        const siguiente = window.LayoutLobbyOnline
            ? window.LayoutLobbyOnline.calcularCompactacionSidebarLobby({
                alturaDisponible,
                alturaFijos,
                alturaConfig: estado.lobbyAlturasInline.config || 184,
                alturaEstadio: estado.lobbyAlturasInline.estadio || 132,
                alturaDorsal: estado.lobbyAlturasInline.dorsal || 68,
                alturaBtnCompacto,
                recortado,
                estadoActual: estado.lobbyCompacto
            })
            : { config: false, estadio: false, dorsal: false };

        const cambio = CLAVES_SIDEBAR_LOBBY.some(k => Boolean(siguiente[k]) !== Boolean(estado.lobbyCompacto[k]));
        if (cambio) {
            estado.lobbyCompacto = {
                config: Boolean(siguiente.config),
                estadio: Boolean(siguiente.estadio),
                dorsal: Boolean(siguiente.dorsal)
            };
            if (estado.lobbyPopoverActivo && !estado.lobbyCompacto[estado.lobbyPopoverActivo]) {
                estado.lobbyPopoverActivo = null;
                if ($('lobbyConfigPopoverHost')) $('lobbyConfigPopoverHost').hidden = true;
            }
            CLAVES_SIDEBAR_LOBBY.forEach(k => sincronizarSeccionSidebar(k));
            if (estado.lobbyPopoverActivo) posicionarPopoverSidebarLobby();
        } else if (estado.lobbyPopoverActivo) {
            posicionarPopoverSidebarLobby();
        }
    }

    CLAVES_SIDEBAR_LOBBY.forEach(clave => {
        const meta = SECCIONES_SIDEBAR_LOBBY[clave];
        const btnAbrir = $(meta.btnId);
        const btnCerrar = $(meta.closeBtnId);
        if (btnAbrir) {
            btnAbrir.addEventListener('click', (e) => {
                e.stopPropagation();
                togglePopoverSidebarLobby(clave);
            });
        }
        if (btnCerrar) {
            btnCerrar.addEventListener('click', (e) => {
                e.stopPropagation();
                cerrarPopoverSidebarLobby();
            });
        }
    });

    if ($('btnMovilConfig')) {
        $('btnMovilConfig').addEventListener('click', () => abrirMobileModal('config'));
    }
    if ($('btnMovilCancha')) {
        $('btnMovilCancha').addEventListener('click', () => abrirModalEstadios(true));
    }
    if ($('btnMovilChat')) {
        $('btnMovilChat').addEventListener('click', () => abrirMobileModal('chat'));
    }
    if ($('btnMovilHudMenu')) {
        $('btnMovilHudMenu').addEventListener('click', () => {
            if (estado.replay && estado.replay.esHighlightPostPartido) {
                cerrarHighlightPostPartido();
                return;
            }
            mostrarPanel(true);
        });
    }
    if ($('btnMovilHudChat')) {
        $('btnMovilHudChat').addEventListener('click', () => abrirMobileModal('chat'));
    }
    if ($('btnCerrarMobileConfig')) {
        $('btnCerrarMobileConfig').addEventListener('click', () => cerrarMobileModal());
    }
    if ($('btnCerrarMobileChat')) {
        $('btnCerrarMobileChat').addEventListener('click', () => cerrarMobileModal());
    }
    if ($('btnMobileControlesTactiles')) {
        $('btnMobileControlesTactiles').addEventListener('click', () => abrirMobileModal('touch'));
    }
    if ($('btnCerrarMobileTouchConfig')) {
        $('btnCerrarMobileTouchConfig').addEventListener('click', () => {
            if (window.ControlesTactilesOnline) {
                estado.touchConfig = window.ControlesTactilesOnline.guardarConfigTactil(estado.touchConfig);
            }
            sincronizarControlesTactiles();
            cerrarMobileModal(true);
        });
    }
    if ($('btnMobileCopiarLink')) {
        $('btnMobileCopiarLink').addEventListener('click', async () => {
            if (!estado.salaId) return;
            const link = `${window.location.origin}${window.location.pathname}?sala=${estado.salaId}`;
            try {
                await navigator.clipboard.writeText(link);
                mostrarAviso($('avisoSala'), '¡Link copiado! Pasáselo a tus amigos.');
            } catch {
                mostrarAviso($('avisoSala'), `Link de la sala: ${link}`, 10000);
            }
        });
    }
    if ($('btnMobileSalirSala')) {
        $('btnMobileSalirSala').addEventListener('click', () => {
            cerrarMobileModal();
            confirmarSalirDeSala();
        });
    }

    /* ========================= */
    /* CONTROLES TÁCTILES MÓVIL  */
    /* ========================= */

    function actualizarResumenControlesTactiles() {
        const sub = $('mobileTouchResumen');
        if (!sub) return;
        const cfg = estado.touchConfig;
        if (!cfg.activo) {
            sub.textContent = 'Desactivados';
            return;
        }
        const modoTxt = cfg.modo === 'dpad' ? 'Cruceta' : 'Joystick';
        sub.textContent = `${modoTxt} · ${Math.round(cfg.escala * 100)}%`;
    }

    function actualizarVisibilidadControlesTactiles() {
        const root = $('mobileTouchControls');
        if (!root) return;
        const enHighlight = !!(estado.replay && estado.replay.esHighlightPostPartido);
        const mostrar = Boolean(
            estado.modoMovilLobby
            && estado.salaId
            && !estado.panelVisible
            && !estado.mobileModalActivo
            && !estado.modalEstadiosAbierto
            && estado.touchConfig
            && estado.touchConfig.activo
            && estado.sala
            && estado.sala.partido
            && !enHighlight
        );
        root.hidden = !mostrar;
        if (!mostrar && estado.touchBits) {
            estado.touchMoveBits = 0;
            estado.touchKickBit = 0;
            estado.touchBits = 0;
            resetVisualControlesTactiles();
            enviarTeclas();
        }
    }

    function resetVisualControlesTactiles() {
        const knob = $('touchJoystickKnob');
        if (knob) knob.style.transform = 'translate3d(0, 0, 0)';
        if ($('touchJoystickBase')) $('touchJoystickBase').classList.remove('is-active');
        if ($('touchKickBtn')) $('touchKickBtn').classList.remove('is-active');
        document.querySelectorAll('#touchDpad [data-dpad-bit]').forEach(b => b.classList.remove('is-active'));
    }

    function sincronizarControlesTactiles() {
        const cfg = estado.touchConfig;
        const moveZone = $('touchMoveZone');
        const joyBase = $('touchJoystickBase');
        const dpad = $('touchDpad');
        const kickBtn = $('touchKickBtn');

        if (moveZone) {
            moveZone.style.left = `${cfg.posMov.x}%`;
            moveZone.style.top = `${cfg.posMov.y}%`;
            moveZone.style.setProperty('--touch-scale', String(cfg.escala));
            moveZone.style.setProperty('--touch-opacity', String(cfg.opacidad));
            moveZone.dataset.modo = cfg.modo;
        }
        if (joyBase) joyBase.hidden = cfg.modo !== 'joystick';
        if (dpad) dpad.hidden = cfg.modo !== 'dpad';
        if (kickBtn) {
            kickBtn.style.left = `${cfg.posKick.x}%`;
            kickBtn.style.top = `${cfg.posKick.y}%`;
            kickBtn.style.setProperty('--touch-scale', String(cfg.escala));
            kickBtn.style.setProperty('--touch-opacity', String(cfg.opacidad));
        }

        // Sincronizar editor visual de controles táctiles
        const edMov = $('touchEditorMov');
        const edKick = $('touchEditorKick');
        const edPreview = $('touchEditorMovPreview');
        if (edMov) {
            edMov.style.left = `${cfg.posMov.x}%`;
            edMov.style.top = `${cfg.posMov.y}%`;
            edMov.style.setProperty('--touch-scale', String(cfg.escala));
            edMov.style.setProperty('--touch-opacity', String(cfg.activo ? cfg.opacidad : 0.25));
        }
        if (edKick) {
            edKick.style.left = `${cfg.posKick.x}%`;
            edKick.style.top = `${cfg.posKick.y}%`;
            edKick.style.setProperty('--touch-scale', String(cfg.escala));
            edKick.style.setProperty('--touch-opacity', String(cfg.activo ? cfg.opacidad : 0.25));
        }
        if (edPreview) {
            if (cfg.modo === 'dpad') {
                edPreview.className = 'touch-dpad-preview';
                edPreview.innerHTML = '<span class="touch-dpad-preview__cell" style="grid-column:2;grid-row:1">▲</span>'
                    + '<span class="touch-dpad-preview__cell" style="grid-column:1;grid-row:2">◀</span>'
                    + '<span class="touch-dpad-preview__cell" style="grid-column:3;grid-row:2">▶</span>'
                    + '<span class="touch-dpad-preview__cell" style="grid-column:2;grid-row:3">▼</span>';
            } else {
                edPreview.className = 'touch-joystick touch-joystick--preview';
                edPreview.innerHTML = '<div class="touch-joystick__ring"></div><div class="touch-joystick__knob"></div>';
            }
        }

        if ($('btnTouchModoJoystick')) $('btnTouchModoJoystick').classList.toggle('is-active', cfg.modo === 'joystick');
        if ($('btnTouchModoDpad')) $('btnTouchModoDpad').classList.toggle('is-active', cfg.modo === 'dpad');
        if ($('touchRangeEscala')) $('touchRangeEscala').value = String(Math.round(cfg.escala * 100));
        if ($('touchValEscala')) $('touchValEscala').textContent = `${Math.round(cfg.escala * 100)}%`;
        if ($('touchRangeOpacidad')) $('touchRangeOpacidad').value = String(Math.round(cfg.opacidad * 100));
        if ($('touchValOpacidad')) $('touchValOpacidad').textContent = `${Math.round(cfg.opacidad * 100)}%`;
        if ($('btnTouchZurdo')) {
            $('btnTouchZurdo').setAttribute('aria-pressed', cfg.zurdo ? 'true' : 'false');
            $('btnTouchZurdo').classList.toggle('touch-editor-toggle--active', !!cfg.zurdo);
        }
        if ($('btnTouchActivo')) {
            $('btnTouchActivo').setAttribute('aria-pressed', cfg.activo ? 'true' : 'false');
            $('btnTouchActivo').classList.toggle('touch-editor-toggle--on', !!cfg.activo);
            $('btnTouchActivo').textContent = cfg.activo ? 'Activos' : 'Ocultos';
        }

        actualizarResumenControlesTactiles();
        actualizarVisibilidadControlesTactiles();
    }

    function actualizarConfigTactil(parcial) {
        const next = { ...estado.touchConfig, ...parcial };
        estado.touchConfig = window.ControlesTactilesOnline
            ? window.ControlesTactilesOnline.guardarConfigTactil(next)
            : next;
        sincronizarControlesTactiles();
    }

    if ($('btnTouchModoJoystick')) {
        $('btnTouchModoJoystick').addEventListener('click', () => actualizarConfigTactil({ modo: 'joystick' }));
    }
    if ($('btnTouchModoDpad')) {
        $('btnTouchModoDpad').addEventListener('click', () => actualizarConfigTactil({ modo: 'dpad' }));
    }
    if ($('touchRangeEscala')) {
        $('touchRangeEscala').addEventListener('input', e => {
            actualizarConfigTactil({ escala: Number(e.target.value) / 100 });
        });
    }
    if ($('touchRangeOpacidad')) {
        $('touchRangeOpacidad').addEventListener('input', e => {
            actualizarConfigTactil({ opacidad: Number(e.target.value) / 100 });
        });
    }
    if ($('btnTouchZurdo')) {
        $('btnTouchZurdo').addEventListener('click', () => {
            if (window.ControlesTactilesOnline) {
                estado.touchConfig = window.ControlesTactilesOnline.guardarConfigTactil(
                    window.ControlesTactilesOnline.invertirLadosConfig(estado.touchConfig)
                );
                sincronizarControlesTactiles();
            }
        });
    }
    if ($('btnTouchActivo')) {
        $('btnTouchActivo').addEventListener('click', () => {
            actualizarConfigTactil({ activo: !estado.touchConfig.activo });
        });
    }
    if ($('btnTouchReset')) {
        $('btnTouchReset').addEventListener('click', () => {
            if (window.ControlesTactilesOnline) {
                estado.touchConfig = window.ControlesTactilesOnline.guardarConfigTactil(
                    window.ControlesTactilesOnline.DEFAULT_CONFIG
                );
                sincronizarControlesTactiles();
            }
        });
    }

    // Arrastre en el editor de controles táctiles
    (() => {
        const stage = $('touchEditorStage');
        if (!stage) return;
        let dragTarget = null;
        let dragKey = null;
        let dragPointerId = null;

        const actualizarPosDesdeEvento = (e) => {
            if (!dragKey) return;
            const rect = stage.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const xPct = ((e.clientX - rect.left) / rect.width) * 100;
            const yPct = ((e.clientY - rect.top) / rect.height) * 100;
            actualizarConfigTactil({ [dragKey]: { x: xPct, y: yPct } });
        };

        stage.querySelectorAll('[data-editor-control]').forEach(handle => {
            handle.addEventListener('pointerdown', e => {
                e.preventDefault();
                dragTarget = handle;
                dragKey = handle.dataset.editorControl;
                dragPointerId = e.pointerId;
                handle.classList.add('is-dragging');
                try { handle.setPointerCapture(e.pointerId); } catch {}
                actualizarPosDesdeEvento(e);
            });
            handle.addEventListener('pointermove', e => {
                if (dragPointerId !== e.pointerId || dragTarget !== handle) return;
                e.preventDefault();
                actualizarPosDesdeEvento(e);
            });
            const finDrag = e => {
                if (dragPointerId !== e.pointerId || dragTarget !== handle) return;
                handle.classList.remove('is-dragging');
                dragTarget = null;
                dragKey = null;
                dragPointerId = null;
            };
            handle.addEventListener('pointerup', finDrag);
            handle.addEventListener('pointercancel', finDrag);
        });
    })();

    // Entrada jugable multi-touch en partido (Joystick / Cruceta + Botón Patear)
    (() => {
        const joyBase = $('touchJoystickBase');
        const joyKnob = $('touchJoystickKnob');
        const dpad = $('touchDpad');
        const kickBtn = $('touchKickBtn');

        const aplicarTouchBits = () => {
            estado.touchBits = (estado.touchMoveBits || 0) | (estado.touchKickBit || 0);
            enviarTeclas();
        };

        if (joyBase && joyKnob) {
            let joyPointerId = null;
            const procesarJoystick = (e) => {
                const rect = joyBase.getBoundingClientRect();
                const cx = rect.left + rect.width / 2;
                const cy = rect.top + rect.height / 2;
                const radio = Math.max(24, rect.width * 0.42);
                const dx = e.clientX - cx;
                const dy = e.clientY - cy;
                const res = window.ControlesTactilesOnline
                    ? window.ControlesTactilesOnline.vectorJoystickABits(dx, dy, radio)
                    : { bits: 0, stickX: 0, stickY: 0 };
                const escala = Math.max(0.5, Number(estado.touchConfig.escala) || 1);
                joyKnob.style.transform = `translate3d(${(res.stickX / escala).toFixed(1)}px, ${(res.stickY / escala).toFixed(1)}px, 0)`;
                estado.touchMoveBits = res.bits;
                aplicarTouchBits();
            };
            const soltarJoystick = (e) => {
                if (joyPointerId !== e.pointerId) return;
                joyPointerId = null;
                joyBase.classList.remove('is-active');
                joyKnob.style.transform = 'translate3d(0, 0, 0)';
                estado.touchMoveBits = 0;
                aplicarTouchBits();
            };
            joyBase.addEventListener('pointerdown', e => {
                if (joyPointerId !== null) return;
                e.preventDefault();
                joyPointerId = e.pointerId;
                joyBase.classList.add('is-active');
                try { joyBase.setPointerCapture(e.pointerId); } catch {}
                procesarJoystick(e);
            });
            joyBase.addEventListener('pointermove', e => {
                if (joyPointerId !== e.pointerId) return;
                e.preventDefault();
                procesarJoystick(e);
            });
            joyBase.addEventListener('pointerup', soltarJoystick);
            joyBase.addEventListener('pointercancel', soltarJoystick);
        }

        if (dpad) {
            const dpadPointers = new Map();
            const recalcularDpad = () => {
                let bits = 0;
                dpadPointers.forEach(b => { bits |= b; });
                estado.touchMoveBits = bits;
                dpad.querySelectorAll('[data-dpad-bit]').forEach(btn => {
                    const b = Number(btn.dataset.dpadBit) || 0;
                    btn.classList.toggle('is-active', Boolean(bits & b));
                });
                aplicarTouchBits();
            };
            dpad.querySelectorAll('[data-dpad-bit]').forEach(btn => {
                const bit = Number(btn.dataset.dpadBit) || 0;
                btn.addEventListener('pointerdown', e => {
                    e.preventDefault();
                    dpadPointers.set(e.pointerId, bit);
                    try { btn.setPointerCapture(e.pointerId); } catch {}
                    recalcularDpad();
                });
                const soltarBtn = e => {
                    if (!dpadPointers.has(e.pointerId)) return;
                    dpadPointers.delete(e.pointerId);
                    recalcularDpad();
                };
                btn.addEventListener('pointerup', soltarBtn);
                btn.addEventListener('pointercancel', soltarBtn);
            });
        }

        if (kickBtn) {
            let kickPointerId = null;
            kickBtn.addEventListener('pointerdown', e => {
                if (kickPointerId !== null) return;
                e.preventDefault();
                kickPointerId = e.pointerId;
                kickBtn.classList.add('is-active');
                try { kickBtn.setPointerCapture(e.pointerId); } catch {}
                estado.touchKickBit = 16;
                aplicarTouchBits();
            });
            const soltarKick = e => {
                if (kickPointerId !== e.pointerId) return;
                kickPointerId = null;
                kickBtn.classList.remove('is-active');
                estado.touchKickBit = 0;
                aplicarTouchBits();
            };
            kickBtn.addEventListener('pointerup', soltarKick);
            kickBtn.addEventListener('pointercancel', soltarKick);
        }

        sincronizarControlesTactiles();
    })();

    document.addEventListener('pointerdown', (e) => {
        if (!estado.lobbyPopoverActivo) return;
        const host = $('lobbyConfigPopoverHost');
        const clicEnBtn = CLAVES_SIDEBAR_LOBBY.some(k => {
            const btn = $(SECCIONES_SIDEBAR_LOBBY[k].btnId);
            return btn && btn.contains(e.target);
        });
        if ((host && host.contains(e.target)) || clicEnBtn) return;
        cerrarPopoverSidebarLobby();
    });
    window.addEventListener('resize', () => {
        if (estado.golesMenuAbierto) posicionarMenuGolesLobby();
        evaluarLayoutLobby();
    });
    if (typeof ResizeObserver === 'function' && document.querySelector('.lobby-side-panel')) {
        const roSide = new ResizeObserver(() => evaluarLayoutLobby());
        roSide.observe(document.querySelector('.lobby-side-panel'));
    }
    if ($('btnVerRepeticionesLobby')) {
        $('btnVerRepeticionesLobby').addEventListener('click', () => {
            establecerVistaLobbyPostPartido('replay');
        });
    }
    if ($('btnJugarVolver')) {
        $('btnJugarVolver').addEventListener('click', () => {
            if (!estado.sala || !estado.sala.partido) return;
            mostrarPanel(false);
        });
    }
    $('iniciarDetener').addEventListener('click', async () => {
        if (!estado.sala) return;
        const partido = estado.sala.partido;
        if (partido && !partido.practica) {
            await accion('partido:pausa');
        } else {
            await accion('partido:iniciar');
        }
    });

    function mostrarPanel(visible) {
        estado.panelVisible = visible;
        const panel = $('panelSala');
        panel.hidden = !visible;
        if (visible) {
            clearTimeout(estado.cartelTimeout);
            if ($('cartelGol')) $('cartelGol').hidden = true;
            panel.style.animation = 'none';
            void panel.offsetWidth;
            panel.style.animation = '';
            soltarTeclas();
            if (estado.modalEstadiosAbierto) {
                dibujarPreview(true);
            } else if (estado.sala) {
                intentarAnimarPuntosFormacion(estado.sala);
            }
        } else {
            limpiarDragTactica();
            cerrarMenuFormacion();
            cerrarMenuGolesLobby();
            cerrarPopoverSidebarLobby();
            cerrarMobileModal();
            abrirModalEstadios(false);
            ocultarTooltipLobby();
            ocultarStatsJugador();
            if (document.activeElement && document.activeElement !== document.body) {
                document.activeElement.blur();
            }
        }
        sincronizarUiChat();
        actualizarIndicadorPausa();
        actualizarEstadoBody();
        actualizarVisibilidadControlesTactiles();
        requestAnimationFrame(() => {
            if (estado.sala && estado.sala.mapa) ajustarCanvas(estado.sala.mapa);
            if (visible) evaluarLayoutLobby();
        });
    }

    if ($('botonPanel')) {
        $('botonPanel').addEventListener('click', () => {
            if (estado.replay && estado.replay.esHighlightPostPartido) {
                cerrarHighlightPostPartido();
                return;
            }
            mostrarPanel(!estado.panelVisible);
        });
    }

    /* ========================= */
    /* CHAT PLEGABLE             */
    /* ========================= */

    function sincronizarUiChat() {
        const panel = $('chatPanel');
        const mensajes = $('chatMensajes');
        const btnPlegar = $('btnPlegarChat');
        const badges = [$('chatUnreadBadge'), $('panelChatUnreadBadge'), $('movilChatBadge'), $('movilHudChatBadge')].filter(Boolean);
        const previewFeed = $('chatPreviewFeed');
        const abierto = !!(estado.chat && estado.chat.abierto);
        const chatMovilAbierto = estado.mobileModalActivo === 'chat';

        if (panel) {
            panel.hidden = false;
            panel.classList.toggle('online-chat--abierto', abierto);
        }
        if (mensajes) {
            mensajes.hidden = !abierto;
        }
        if (btnPlegar) {
            btnPlegar.setAttribute('aria-expanded', abierto ? 'true' : 'false');
            const label = abierto ? 'Ocultar historial del chat' : 'Mostrar historial del chat';
            btnPlegar.setAttribute('aria-label', label);
            btnPlegar.title = label;
        }
        const textoBadge = window.ChatEstadoOnline
            ? window.ChatEstadoOnline.formatearSinLeer(estado.chat.sinLeer)
            : (estado.chat.sinLeer > 0 ? String(estado.chat.sinLeer) : '');
        badges.forEach(badge => {
            badge.textContent = textoBadge;
            badge.hidden = !textoBadge || abierto || chatMovilAbierto;
        });
        if (previewFeed) {
            previewFeed.hidden = abierto || !previewFeed.children.length;
        }
        if (abierto && mensajes) {
            mensajes.scrollTop = mensajes.scrollHeight;
        }
    }

    function abrirChatPanel({ enfocar = false, porAtajo = false } = {}) {
        if (window.ChatEstadoOnline) {
            window.ChatEstadoOnline.abrirChat(estado.chat, { porAtajo });
        } else {
            estado.chat.abierto = true;
            estado.chat.porAtajo = !!porAtajo;
            estado.chat.sinLeer = 0;
        }
        sincronizarUiChat();
        if (enfocar && $('chatTexto')) $('chatTexto').focus();
    }

    function plegarChatPanel() {
        const panel = $('chatPanel');
        if (panel && document.activeElement && panel.contains(document.activeElement)) {
            document.activeElement.blur();
        }
        if (window.ChatEstadoOnline) {
            window.ChatEstadoOnline.cerrarChat(estado.chat);
        } else {
            estado.chat.abierto = false;
            estado.chat.porAtajo = false;
        }
        sincronizarUiChat();
    }

    function agregarPreviewChat(mensaje) {
        const feed = $('chatPreviewFeed');
        if (!feed || !mensaje) return;
        const item = crearElemento('p', 'chat-preview-item');
        if (mensaje.sistema) {
            item.classList.add('online-chat__sistema');
        } else {
            const autor = crearElemento('strong', `online-chat__autor online-chat__autor--${mensaje.equipo || 'spec'}`);
            if (mensaje.admin) {
                const admIco = crearSvgIcono('admin', { className: 'ui-svg online-chat__admin-ico', size: 11 });
                admIco.style.verticalAlign = '-1px';
                admIco.style.marginRight = '4px';
                autor.appendChild(admIco);
            }
            autor.appendChild(document.createTextNode(`${mensaje.de}: `));
            item.appendChild(autor);
        }
        item.appendChild(document.createTextNode(mensaje.texto));
        feed.appendChild(item);
        while (feed.children.length > 3) feed.removeChild(feed.firstChild);
        feed.hidden = !!(estado.chat && estado.chat.abierto);
        setTimeout(() => {
            if (item.parentNode === feed) {
                feed.removeChild(item);
                if (!feed.children.length) feed.hidden = true;
            }
        }, 4500);
    }

    function agregarMensajeChatMovil(mensaje, propio) {
        const lista = $('mobileChatLista');
        if (!lista || !mensaje) return;
        if ($('mobileChatVacio')) $('mobileChatVacio').hidden = true;
        let clase = 'mobile-chat-msg';
        if (mensaje.sistema) {
            clase += ' mobile-chat-msg--sistema';
        } else {
            clase += ` mobile-chat-msg--${mensaje.equipo || 'spec'}`;
            if (propio) clase += ' mobile-chat-msg--propio';
        }
        const burbuja = crearElemento('div', clase);
        if (!mensaje.sistema) {
            const head = crearElemento('div', 'mobile-chat-msg__head');
            const autor = crearElemento('span', `online-chat__autor online-chat__autor--${mensaje.equipo || 'spec'}`);
            if (mensaje.admin) {
                const admIco = crearSvgIcono('admin', { className: 'ui-svg online-chat__admin-ico', size: 12 });
                admIco.style.verticalAlign = '-1px';
                admIco.style.marginRight = '4px';
                autor.appendChild(admIco);
            }
            autor.appendChild(document.createTextNode(mensaje.de || 'Jugador'));
            head.appendChild(autor);
            burbuja.appendChild(head);
        }
        const cuerpo = crearElemento('p', 'mobile-chat-msg__text', mensaje.texto || '');
        burbuja.appendChild(cuerpo);
        lista.appendChild(burbuja);
        while (lista.children.length > 150) lista.removeChild(lista.firstChild);
        lista.scrollTop = lista.scrollHeight;
    }

    function toggleChatDesdeBoton(btnOrigen) {
        if (window.ChatEstadoOnline) {
            window.ChatEstadoOnline.alternarChat(estado.chat);
        } else {
            estado.chat.abierto = !estado.chat.abierto;
            estado.chat.porAtajo = false;
            if (estado.chat.abierto) estado.chat.sinLeer = 0;
        }
        sincronizarUiChat();
        if (btnOrigen) btnOrigen.blur();
    }

    if ($('btnPlegarChat')) {
        $('btnPlegarChat').addEventListener('click', () => toggleChatDesdeBoton($('btnPlegarChat')));
    }

    socket.on('sala:chat', mensaje => {
        const contenedor = $('chatMensajes');
        const linea = crearElemento('p', mensaje.sistema ? 'chat-preview-item online-chat__sistema' : 'chat-preview-item online-chat__mensaje');
        if (!mensaje.sistema) {
            const autor = crearElemento('strong', `online-chat__autor online-chat__autor--${mensaje.equipo || 'spec'}`);
            if (mensaje.admin) {
                const admIco = crearSvgIcono('admin', { className: 'ui-svg online-chat__admin-ico', size: 11 });
                admIco.style.verticalAlign = '-1px';
                admIco.style.marginRight = '4px';
                autor.appendChild(admIco);
            }
            autor.appendChild(document.createTextNode(`${mensaje.de}: `));
            linea.appendChild(autor);
        }
        linea.appendChild(document.createTextNode(mensaje.texto));
        contenedor.appendChild(linea);
        while (contenedor.children.length > 150) contenedor.removeChild(contenedor.firstChild);
        contenedor.scrollTop = contenedor.scrollHeight;

        const propio = !!(mensaje.deId && mensaje.deId === estado.tuId);
        agregarMensajeChatMovil(mensaje, propio);

        if (estado.mobileModalActivo === 'chat') {
            estado.chat.sinLeer = 0;
        } else if (window.ChatEstadoOnline) {
            window.ChatEstadoOnline.registrarMensajeChat(estado.chat, {
                sistema: !!mensaje.sistema,
                propio
            });
        } else if (!estado.chat.abierto && !propio && !mensaje.sistema) {
            estado.chat.sinLeer += 1;
        }
        agregarPreviewChat(mensaje);
        sincronizarUiChat();
    });

    function enviarMensajeChatTexto(textoBruto, { desdeMovil = false } = {}) {
        const texto = String(textoBruto || '').trim();
        const cerrarDespues = () => {
            if (desdeMovil) return;
            if (window.ChatEstadoOnline) {
                window.ChatEstadoOnline.alEnviarMensajeChat(estado.chat);
            } else if (estado.chat.porAtajo) {
                estado.chat.abierto = false;
                estado.chat.porAtajo = false;
            }
            sincronizarUiChat();
        };
        const comando = texto.match(/^\/avatar(?:\s+(.*))?$/i);
        if (comando) {
            cambiarAvatar(comando[1] || '');
            cerrarDespues();
            return;
        }
        const extrapolacion = texto.match(/^\/extrapola(?:tion|cion|ción)(?:\s+(-?\d+))?$/i);
        if (extrapolacion) {
            if (extrapolacion[1] === undefined) avisarAjuste(`Extrapolación: ${estado.extrapolacion} ms (de 0 a ${MAX_EXTRAPOLACION})`);
            else cambiarExtrapolacion(Number(extrapolacion[1]));
            cerrarDespues();
            return;
        }
        const zoom = texto.match(/^\/zoom(?:\s+(\d))?$/i);
        if (zoom) {
            if (zoom[1] === undefined) avisarAjuste(`${NOMBRE_ZOOM[estado.zoomNivel]} (teclas 0 a 7)`);
            else cambiarZoom(Number(zoom[1]));
            cerrarDespues();
            return;
        }
        if (texto) accion('sala:chat', { texto });
        cerrarDespues();
    }

    $('formChat').addEventListener('submit', evento => {
        evento.preventDefault();
        const texto = $('chatTexto').value;
        $('chatTexto').value = '';
        $('chatTexto').blur();
        enviarMensajeChatTexto(texto, { desdeMovil: false });
    });

    if ($('formMobileChat')) {
        $('formMobileChat').addEventListener('submit', evento => {
            evento.preventDefault();
            const inp = $('mobileChatTexto');
            const texto = inp ? inp.value : '';
            if (inp) inp.value = '';
            enviarMensajeChatTexto(texto, { desdeMovil: true });
        });
    }
    if ($('mobileChatQuickReplies')) {
        $('mobileChatQuickReplies').addEventListener('click', evento => {
            const btn = evento.target.closest('[data-quick-msg]');
            if (!btn) return;
            enviarMensajeChatTexto(btn.dataset.quickMsg || '', { desdeMovil: true });
        });
    }

    $('chatTexto').addEventListener('focus', () => {
        soltarTeclas();
        avisarEscribiendo(true);
        if (!estado.chat.abierto) {
            abrirChatPanel({ enfocar: false, porAtajo: true });
        }
    });
    $('chatTexto').addEventListener('blur', () => {
        avisarEscribiendo(false);
        setTimeout(() => {
            const panel = $('chatPanel');
            if (estado.chat.abierto && estado.chat.porAtajo && (!panel || !panel.contains(document.activeElement))) {
                plegarChatPanel();
            }
        }, 120);
    });

    // Globito de "escribiendo" arriba de tu jugador (solo se manda cuando cambia).
    let escribiendoAvisado = false;
    function avisarEscribiendo(si) {
        if (!estado.salaId || escribiendoAvisado === si) return;
        escribiendoAvisado = si;
        socket.emit('sala:escribiendo', { si });
    }

    /* ========================= */
    /* NOTIFICACIONES EN VIVO    */
    /* ========================= */

    function limpiarNotificaciones() {
        const cont = $('notificacionesPartido');
        if (cont) cont.textContent = '';
    }

    function mostrarNotificacionJugada(notif) {
        if (estado.sala && estado.sala.partido && estado.sala.partido.practica) return;
        const cont = $('notificacionesPartido');
        if (!cont || !notif || !notif.tipo) return;
        if (!['atajada', 'asistencia', 'tiro', 'gol', 'golazo'].includes(notif.tipo)) return;

        // Cuando se convierte un gol, no mostrar 2 notificaciones: limpiar cualquier aviso previo.
        if (notif.tipo === 'gol' || notif.tipo === 'golazo') {
            cont.textContent = '';
        }

        const iconoTipo = notif.tipo === 'atajada'
            ? 'guantes'
            : (notif.tipo === 'asistencia' ? 'botines' : 'pelota');
        const toast = crearElemento('div', `notif-evento notif-evento--${notif.tipo}`);
        const icono = crearElemento('span', 'notif-evento__icono');
        icono.appendChild(crearSvgStat(iconoTipo));

        const autorNombre = notif.autor || notif.jugador || '';
        const textoWrap = crearElemento('div', 'notif-evento__texto');
        textoWrap.append(crearElemento('span', 'notif-evento__titulo', notif.titulo || notif.tipo.toUpperCase()));
        if (autorNombre) {
            textoWrap.appendChild(crearElemento('span', 'notif-evento__autor', autorNombre));
        }

        const pts = crearElemento('span', 'notif-evento__pts', `+${notif.puntos || 0}`);
        toast.append(icono, textoWrap, pts);
        cont.appendChild(toast);

        while (cont.children.length > 2) {
            cont.removeChild(cont.firstChild);
        }
        setTimeout(() => {
            if (toast.parentNode === cont) cont.removeChild(toast);
        }, 2500);
    }

    /* ========================= */
    /* MOTOR HOST Y RED P2P      */
    /* ========================= */

    let tickerHost = null;

    function iniciarTickerHost() {
        if (tickerHost || !window.P2POnline || !motorPartido || !motorPartido.estaActivo()) return;
        tickerHost = window.P2POnline.crearTicker60Hz(() => {
            if (!estado.sala || !soyHost() || !motorPartido || !motorPartido.estaActivo()) {
                detenerTickerHost();
                return;
            }
            motorPartido.procesarTick({ sala: estado.sala });
        });
    }

    function detenerTickerHost() {
        if (!tickerHost) return;
        tickerHost.detener();
        tickerHost = null;
    }

    function emitirPartidoATodos(canal, tipo, payload, manejadorLocal) {
        if (typeof manejadorLocal === 'function') {
            manejadorLocal(payload);
        }
        if (p2p && soyHost()) {
            p2p.emitirATodos(canal, tipo, payload);
        }
    }

    function sincronizarEstadoPartidoConServidor(ultimoResultado = undefined, notificarLista = false) {
        if (!estado.sala || !soyHost() || !motorPartido) return;
        const partidoPublico = motorPartido.obtenerEstadoPartidoPublico();
        estado.sala.partido = partidoPublico;
        if (ultimoResultado !== undefined) {
            estado.sala.ultimoResultado = ultimoResultado;
        }
        if (notificarLista || ultimoResultado !== undefined) {
            dibujarControlesAdmin(estado.sala);
            dibujarMatchupClubes(estado.sala);
            dibujarUltimoResultado(estado.sala);
            actualizarEstadoBody();
        }
        socket.emit('host:sincronizarPartido', {
            partido: partidoPublico,
            ...(ultimoResultado !== undefined ? { ultimoResultado: estado.sala.ultimoResultado } : {})
        });
    }

    const motorPartido = window.MotorPartidoOnline
        ? window.MotorPartidoOnline.crearMotorPartido({
            onEmitEvento: ev => emitirPartidoATodos('ctrl', 'partido:evento', ev, manejarPartidoEvento),
            onEmitNotificacion: n => emitirPartidoATodos('ctrl', 'partido:notificacion', n, mostrarNotificacionJugada),
            onEmitMapa: payload => emitirPartidoATodos('ctrl', 'partido:mapa', payload, manejarPartidoMapa),
            onEmitInicio: payload => {
                emitirPartidoATodos('ctrl', 'partido:inicio', payload, manejarPartidoInicio);
            },
            onEmitFoto: foto => emitirPartidoATodos('game', 'partido:estado', foto, manejarPartidoEstado),
            onEmitRepeticion: payload => {
                sincronizarEstadoPartidoConServidor();
                emitirPartidoATodos('ctrl', 'partido:repeticion', payload, manejarPartidoRepeticion);
            },
            onEmitRepeticionVotos: votos => emitirPartidoATodos('ctrl', 'partido:replayVotos', votos, manejarPartidoReplayVotos),
            onEmitRepeticionFin: info => emitirPartidoATodos('ctrl', 'partido:repeticionFin', info, manejarPartidoRepeticionFin),
            onPartidoFin: ev => {
                detenerTickerHost();
                const ur = motorPartido.obtenerUltimoResultado();
                sincronizarEstadoPartidoConServidor(ur, true);
                emitirPartidoATodos('ctrl', 'partido:fin', ev, manejarPartidoFin);
            },
            onPartidoDetenido: ev => {
                detenerTickerHost();
                const ur = motorPartido.obtenerUltimoResultado();
                sincronizarEstadoPartidoConServidor(ur, true);
                emitirPartidoATodos('ctrl', 'partido:detenido', ev, manejarPartidoDetenido);
            },
            onEmitEstadoSala: () => {
                sincronizarEstadoPartidoConServidor();
            }
        })
        : null;

    function manejarRpcHost({ fromId, evento, datos = {} }) {
        if (!estado.sala || !soyHost() || !motorPartido) {
            return { error: 'Esta sala no tiene host activo.' };
        }
        const jugador = estado.sala.jugadores.find(j => j.id === fromId);
        if (!jugador) return { error: 'Jugador no encontrado en la sala.' };

        if (evento === 'partido:iniciar') {
            const esPractica = !!(datos && datos.practica);
            if (!esPractica) {
                if (!jugador.admin) return { error: 'Solo el admin puede iniciar el partido.' };
                const res = motorPartido.iniciarPartido({ sala: estado.sala, practica: false, iniciadorId: jugador.id });
                if (res && res.ok) iniciarTickerHost();
                return res;
            }
            const res = motorPartido.unirAPractica({ sala: estado.sala, jugador });
            if (res && res.ok) iniciarTickerHost();
            return res;
        }
        if (evento === 'practica:salir') {
            return motorPartido.salirDePractica({ sala: estado.sala, jugador });
        }
        if (evento === 'partido:detener') {
            if (!jugador.admin) return { error: 'Solo el admin puede detener el partido.' };
            motorPartido.detenerPartido({ sala: estado.sala, porFin: false });
            return { ok: true };
        }
        if (evento === 'partido:pausa') {
            if (!jugador.admin) return { error: 'Solo el admin puede pausar.' };
            return motorPartido.alternarPausa({ sala: estado.sala });
        }
        if (evento === 'practica:pelota') {
            return motorPartido.invocarPelotaPractica({ sala: estado.sala, jugadorId: jugador.id });
        }
        if (evento === 'partido:skipReplay') {
            return motorPartido.votarSkipReplay({ sala: estado.sala, jugadorId: jugador.id });
        }
        if (evento === 'sala:verGolReplay') {
            return motorPartido.obtenerClipGol(datos && datos.indice);
        }
        return { error: 'Acción desconocida.' };
    }

    const p2p = window.P2POnline
        ? window.P2POnline.crearGestorP2P({
            socket,
            onRpc: manejarRpcHost,
            onPeerConectado: peerId => {
                if (!estado.sala || !soyHost() || !motorPartido || !motorPartido.estaActivo()) return;
                p2p.enviarAPeer(peerId, 'ctrl', 'partido:inicio', {
                    mapa: estado.sala.mapa,
                    practica: motorPartido.esPractica(),
                    iniciadorId: null,
                    reconexion: true
                });
                const foto = motorPartido.obtenerFotoActual();
                if (foto) {
                    p2p.enviarAPeer(peerId, 'game', 'partido:estado', foto);
                }
                const rep = motorPartido.obtenerPayloadReplayActual(estado.sala);
                if (rep) {
                    p2p.enviarAPeer(peerId, 'ctrl', 'partido:repeticion', rep);
                }
            },
            onMensaje: ({ fromId, tipo, data }) => {
                if (tipo === 'entrada') {
                    if (soyHost() && motorPartido) {
                        motorPartido.recibirEntrada({
                            jugadorId: fromId,
                            bits: data && data.b,
                            tickTecla: data && data.k
                        });
                    }
                    return;
                }
                if (!estado.sala || fromId !== estado.sala.hostId || soyHost()) return;
                if (tipo === 'partido:estado') manejarPartidoEstado(data);
                else if (tipo === 'partido:inicio') manejarPartidoInicio(data);
                else if (tipo === 'partido:mapa') manejarPartidoMapa(data);
                else if (tipo === 'partido:repeticion') manejarPartidoRepeticion(data);
                else if (tipo === 'partido:replayVotos') manejarPartidoReplayVotos(data);
                else if (tipo === 'partido:repeticionFin') manejarPartidoRepeticionFin();
                else if (tipo === 'partido:detenido') manejarPartidoDetenido();
                else if (tipo === 'partido:evento') manejarPartidoEvento(data);
                else if (tipo === 'partido:fin') manejarPartidoFin(data);
                else if (tipo === 'partido:notificacion') mostrarNotificacionJugada(data);
            },
            onEstadoConexion: info => {
                estado.p2p = info;
                refrescarIndicadorConexion();
            }
        })
        : null;

    socket.on('partido:notificacion', mostrarNotificacionJugada);

    /* ========================= */
    /* PARTIDO                   */
    /* ========================= */

    function manejarPartidoInicio({ mapa, practica, iniciadorId, reconexion }) {
        estado.enGameover = false;
        limpiarReplay();
        if (estado.sala && mapa) estado.sala.mapa = mapa;
        if (mapa) ajustarCanvas(mapa);
        dibujante.reiniciarEfectos();
        reiniciarRed();
        limpiarNotificaciones();
        if (!reconexion && (!practica || iniciadorId === estado.tuId)) {
            sonar('silbato');
            mostrarPanel(false);
        }
    }

    function manejarPartidoMapa({ mapa }) {
        if (!mapa || !estado.salaId) return;
        if (estado.sala) estado.sala.mapa = mapa;
        ajustarCanvas(mapa);
        dibujante.reiniciarEfectos();
        reiniciarRed();
        estado.camara = null;
        estado.ultimoCanchaIdleClave = '';
    }

    function reiniciarRed() {
        linea.reiniciar();
        prediccion.reiniciar();
    }

    function limpiarReplay() {
        const habia = !!estado.replay;
        estado.replay = null;
        const overlay = $('replayOverlay');
        if (overlay) overlay.hidden = true;
        const keyEl = $('replaySkipKey');
        if (keyEl) keyEl.textContent = 'ESPACIO';
        const textEl = $('replaySkipText');
        if (textEl) textEl.textContent = 'SALTAR';
        const countEl = $('replaySkipCount');
        if (countEl) countEl.hidden = false;
        const btn = $('btnSkipReplay');
        if (btn) {
            btn.classList.remove('replay-skip-btn--votado');
            btn.disabled = false;
        }
        if (habia) {
            dibujante.reiniciarEfectos();
            actualizarEstadoBody();
        }
    }

    function actualizarUiVotosReplay() {
        const rep = estado.replay;
        const btn = $('btnSkipReplay');
        const countEl = $('replaySkipCount');
        if (!rep || rep.esHighlightPostPartido || !btn || !countEl) return;

        countEl.hidden = false;
        const elegible = window.RepeticionOnline && estado.sala
            ? window.RepeticionOnline.esElegibleSkip(estado.sala.jugadores, estado.tuId)
            : true;
        const yaVoto = Array.isArray(rep.votantes) && rep.votantes.includes(estado.tuId);
        const votos = Math.max(0, Number(rep.votos) || 0);
        const requeridos = Math.max(1, Number(rep.requeridos) || 1);

        countEl.textContent = `${yaVoto ? '✓ ' : ''}${votos}/${requeridos}`;
        btn.classList.toggle('replay-skip-btn--votado', yaVoto);
        btn.disabled = !elegible || yaVoto || !!rep.enviandoVoto;
        btn.title = !elegible
            ? 'Solo los jugadores en cancha pueden votar para saltar'
            : (yaVoto ? 'Ya votaste para saltar el replay' : 'Presioná Espacio o click para saltar el replay');
    }

    async function votarSkipReplay() {
        const rep = estado.replay;
        if (!rep) return;
        if (rep.esHighlightPostPartido) {
            cerrarHighlightPostPartido();
            return;
        }
        if (rep.enviandoVoto) return;
        if (Array.isArray(rep.votantes) && rep.votantes.includes(estado.tuId)) return;
        if (window.RepeticionOnline && estado.sala && !window.RepeticionOnline.esElegibleSkip(estado.sala.jugadores, estado.tuId)) {
            return;
        }
        rep.enviandoVoto = true;
        actualizarUiVotosReplay();
        const resp = await pedir('partido:skipReplay', {});
        if (!estado.replay || estado.replay !== rep) return;
        rep.enviandoVoto = false;
        if (resp && resp.ok) {
            rep.votos = Number(resp.votos) || rep.votos;
            rep.requeridos = Number(resp.requeridos) || rep.requeridos;
            rep.total = Number(resp.total) || rep.total;
            if (Array.isArray(resp.votantes)) rep.votantes = resp.votantes;
            if (!resp.votantes || !resp.votantes.includes(estado.tuId)) {
                rep.votantes = [...(rep.votantes || []), estado.tuId];
            }
        }
        actualizarUiVotosReplay();
    }

    function manejarPartidoRepeticion(data) {
        if (!window.RepeticionOnline || !data || !data.clip || !Array.isArray(data.clip.frames) || !data.clip.frames.length) {
            return;
        }
        soltarTeclas();
        reiniciarRed();
        dibujante.reiniciarEfectos();
        clearTimeout(estado.cartelTimeout);
        if ($('cartelGol')) $('cartelGol').hidden = true;

        const elapsedMs = Math.max(0, Number(data.elapsedMs) || 0);
        const clip = data.clip;
        const progInicial = window.RepeticionOnline.evaluarProgresoReplay(clip, elapsedMs);

        estado.replay = {
            clip,
            elapsedMs,
            serverRt: elapsedMs,
            serverRtAt: performance.now(),
            sonidoPatadaEmitido: progInicial.frameIndex >= clip.kickIdx,
            sonidoGolEmitido: progInicial.frameIndex >= clip.goalIdx,
            votos: Number(data.votos) || 0,
            requeridos: Number(data.requeridos) || 1,
            total: Number(data.total) || 1,
            votantes: Array.isArray(data.votantes) ? data.votantes : [],
            enviandoVoto: false,
            enCamaraLenta: !!progInicial.enCamaraLenta,
            esHighlightPostPartido: false
        };

        const autorEl = $('replayAutor');
        if (autorEl) {
            const gol = clip.ultimoGol;
            if (gol && gol.autor) {
                autorEl.textContent = gol.enContra ? `· ${gol.autor} (En contra)` : `· Gol de ${gol.autor}`;
            } else if (gol) {
                autorEl.textContent = `· Gol de ${nombreEquipoSala(gol.equipo)}`;
            } else {
                autorEl.textContent = '';
            }
        }

        const keyEl = $('replaySkipKey');
        if (keyEl) keyEl.textContent = 'ESPACIO';
        const textEl = $('replaySkipText');
        if (textEl) textEl.textContent = 'SALTAR';
        const countEl = $('replaySkipCount');
        if (countEl) countEl.hidden = false;

        const overlay = $('replayOverlay');
        if (overlay) overlay.hidden = false;
        actualizarUiVotosReplay();
        actualizarEstadoBody();
    }

    function manejarPartidoReplayVotos(data) {
        if (!estado.replay || !data) return;
        estado.replay.votos = Number(data.votos) || 0;
        estado.replay.requeridos = Number(data.requeridos) || 1;
        estado.replay.total = Number(data.total) || 1;
        estado.replay.votantes = Array.isArray(data.votantes) ? data.votantes : [];
        actualizarUiVotosReplay();
    }

    function manejarPartidoRepeticionFin() {
        limpiarReplay();
        reiniciarRed();
        dibujante.reiniciarEfectos();
    }

    function manejarPartidoEstado(foto) {
        if (!foto) return;
        linea.agregar(foto);
        if (estado.replay && foto.f === 'REPETICION' && Number.isFinite(foto.rt)) {
            estado.replay.serverRt = foto.rt;
            estado.replay.serverRtAt = performance.now();
            prediccion.reiniciar();
            return;
        }
        // Si jugás, la cancha entera se adelanta al presente desde lo que manda el
        // host (ver red.js). Los espectadores miran la foto interpolada.
        const sala = estado.sala;
        if (sala && sala !== salaCacheSource) refrescarCachesSala(sala);
        const yo = sala ? datosJugadoresMap.get(estado.tuId) : null;
        const enMiPractica = estoyParticipandoEnPractica(sala);
        if (yo && (yo.equipo || enMiPractica)) {
            const bitsPred = tieneTiroPotenteActivo(sala) ? (estado.bits & ~16) : estado.bits;
            prediccion.reconciliar(foto, sala.mapa, equiposJugadoresMap, estado.tuId, bitsPred);
        } else {
            prediccion.reiniciar();
        }
    }

    function manejarPartidoDetenido() {
        estado.enGameover = false;
        limpiarReplay();
        reiniciarRed();
        cambiarTab('sala');
        mostrarPanel(true);
    }

    // Mismos efectos 8-bit que el arcade (js/arcade/sonidos.js de develop).
    function sonar(nombre) {
        if (window.Sonidos) window.Sonidos.reproducir(nombre);
    }

    function mostrarCartel(texto, equipo, duracionMs) {
        const cartel = $('cartelGol');
        cartel.textContent = texto;
        cartel.className = `online-cartel online-cartel--${equipo || 'neutro'}`;
        cartel.hidden = false;
        clearTimeout(estado.cartelTimeout);
        estado.cartelTimeout = setTimeout(() => { cartel.hidden = true; }, duracionMs);
    }

    function manejarPartidoEvento(evento) {
        if (!evento) return;
        const enPractica = !!(estado.sala && estado.sala.partido && estado.sala.partido.practica);
        // El gol se festeja dentro de la cancha (mismo dibujo que el arcade), nunca en práctica.
        if (evento.tipo === 'patada') sonar('patada');
        else if (evento.tipo === 'gol' && !enPractica) sonar('gol');
        else if (evento.tipo === 'saque' && !enPractica) sonar('silbato');
        if (evento.tipo === 'tiempoExtra' && !enPractica) {
            mostrarCartel('¡TIEMPO EXTRA!', null, 2000);
        }
    }

    function manejarPartidoFin(evento) {
        if (!evento) return;
        estado.enGameover = true;
        limpiarReplay();
        actualizarEstadoBody();
        const texto = evento.ganador ? `¡GANÓ ${sinTildesMayus(nombreEquipoSala(evento.ganador))}!` : '¡EMPATE!';
        const mvpTexto = resumenJugadorActivo() && evento.puntuacion && evento.puntuacion.mvpNombre
            ? ` · MVP: ${evento.puntuacion.mvpNombre}`
            : '';
        mostrarCartel(`${texto} ${evento.marcador.red} - ${evento.marcador.blue}${mvpTexto}`, evento.ganador, 4000);
        sonar('silbato');
        reiniciarRed();
        setTimeout(() => {
            estado.enGameover = false;
            cambiarTab('sala');
            mostrarPanel(true);
        }, 1500);
    }

    socket.on('partido:inicio', manejarPartidoInicio);
    socket.on('partido:mapa', manejarPartidoMapa);
    socket.on('partido:repeticion', manejarPartidoRepeticion);
    socket.on('partido:replayVotos', manejarPartidoReplayVotos);
    socket.on('partido:repeticionFin', manejarPartidoRepeticionFin);
    socket.on('partido:estado', manejarPartidoEstado);
    socket.on('partido:detenido', manejarPartidoDetenido);
    socket.on('partido:evento', manejarPartidoEvento);
    socket.on('partido:fin', manejarPartidoFin);

    function textoFase(foto) {
        if (foto.p) return 'PAUSA';
        if (foto.f === 'REPETICION') return 'REPLAY';
        if (foto.pr) return 'PRÁCTICA';
        if (foto.f === 'GOL') return '¡GOL!';
        if (foto.rs && foto.rs[3]) {
            const tipoParada = foto.rs[3];
            const eq = foto.rs[4] ? sinTildesMayus(nombreEquipoSala(foto.rs[4])) : '';
            if (tipoParada === 'LATERAL') return eq ? `LATERAL · ${eq}` : 'LATERAL';
            if (tipoParada === 'CORNER') return eq ? `CÓRNER · ${eq}` : 'CÓRNER';
            if (tipoParada === 'SAQUE_ARCO') return eq ? `SAQUE DE ARCO · ${eq}` : 'SAQUE DE ARCO';
            if (tipoParada === 'OFFSIDE') return 'OFFSIDE';
            if (tipoParada === 'TIRO_LIBRE') return eq ? `TIRO LIBRE · ${eq}` : 'TIRO LIBRE';
            if (tipoParada === 'PENAL') return '¡PENAL!';
        }
        if (foto.f === 'SAQUE') return `SAQUE ${sinTildesMayus(nombreEquipoSala(foto.s))}`;
        if (foto.f === 'TIEMPO_EXTRA' || foto.x) return 'TIEMPO EXTRA';
        return 'EN VIVO';
    }

    // El marcador se toca solo cuando cambia: escribirlo en cada cuadro obligaba
    // al navegador a recalcular la página 60 veces por segundo.
    const textosHud = {};
    function ponerTextoHud(id, valor) {
        const el = $(id);
        if (!el) return;
        const texto = String(valor);
        if (textosHud[id] === texto) return;
        textosHud[id] = texto;
        el.textContent = texto;
    }

    let ultimaClaveBotonPelota = '';
    function actualizarBotonPelotaPractica(foto) {
        const btn = $('hudBtnPelota');
        if (!btn) return;
        const sala = estado.sala;
        const enPractica = !!(sala && sala.partido && sala.partido.practica);
        const visible = enPractica && estoyParticipandoEnPractica(sala);
        const miPelota = visible && foto && Array.isArray(foto.eb)
            ? foto.eb.find(eb => eb[0] === estado.tuId)
            : null;
        const colorPelota = miPelota ? (miPelota[6] || '#38bdf8') : '#38bdf8';
        const clave = `${visible ? 1 : 0}|${miPelota ? 1 : 0}|${colorPelota}`;
        if (ultimaClaveBotonPelota === clave) return;
        ultimaClaveBotonPelota = clave;

        btn.hidden = !visible;
        btn.dataset.hasBall = miPelota ? '1' : '0';
        btn.style.setProperty('--ball-color', colorPelota);
        const textoEl = $('hudBtnPelotaTexto');
        if (textoEl) {
            textoEl.textContent = miPelota ? 'Traer pelota (Q)' : 'Invocar pelota (Q)';
        }
        btn.title = miPelota
            ? 'Teletransportar tu pelota de vuelta a tus pies (Q)'
            : 'Invocar tu pelota personal en tus pies (Q)';
    }

    function actualizarHud(foto) {
        const fallbackMarcador = estado.sala && estado.sala.partido
            ? estado.sala.partido.marcador
            : (estado.sala && estado.sala.ultimoResultado && estado.sala.ultimoResultado.marcador
                ? estado.sala.ultimoResultado.marcador
                : { red: 0, blue: 0 });
        ponerTextoHud('golesRojo', foto ? foto.m[0] : (fallbackMarcador.red || 0));
        ponerTextoHud('golesAzul', foto ? foto.m[1] : (fallbackMarcador.blue || 0));
        ponerTextoHud('reloj', foto ? formatearTiempo(foto.t, !!foto.pr) : '--:--');
        ponerTextoHud('faseTexto', foto ? textoFase(foto) : (estado.sala && estado.sala.partido ? '' : (estado.sala && estado.sala.ultimoResultado ? 'FINAL' : 'ESPERANDO')));
        actualizarBotonPelotaPractica(foto);
    }

    const datosJugadoresMap = new Map();
    const equiposJugadoresMap = new Map();
    const numerosJugadoresMap = new Map();
    let salaCacheSource = null;

    function refrescarCachesSala(sala) {
        salaCacheSource = sala || null;
        datosJugadoresMap.clear();
        equiposJugadoresMap.clear();
        numerosJugadoresMap.clear();
        if (!sala || !Array.isArray(sala.jugadores)) return;
        let numRed = 0;
        let numBlue = 0;
        const jugadores = sala.jugadores;
        for (let i = 0; i < jugadores.length; i += 1) {
            const j = jugadores[i];
            datosJugadoresMap.set(j.id, j);
            equiposJugadoresMap.set(j.id, j.equipo);
            if (j.equipo === 'red') {
                numRed += 1;
                numerosJugadoresMap.set(j.id, numRed);
            } else if (j.equipo === 'blue') {
                numBlue += 1;
                numerosJugadoresMap.set(j.id, numBlue);
            }
        }
    }

    const cacheCodigosPoderes = new Map();
    const PODER_VACIO = { activePower: null, poderes: [], niveles: {} };
    function parsearCodigoPoderes(power) {
        if (!power) return PODER_VACIO;
        const key = String(power);
        let entry = cacheCodigosPoderes.get(key);
        if (entry) return entry;
        const partes = key.split('+');
        const poderes = [];
        const niveles = {};
        for (let i = 0; i < partes.length; i += 1) {
            const tipo = partes[i];
            if (!tipo) continue;
            if (!niveles[tipo]) {
                niveles[tipo] = 1;
                poderes.push(tipo);
            } else {
                niveles[tipo] += 1;
            }
        }
        entry = {
            activePower: partes[0] || null,
            poderes,
            niveles
        };
        if (cacheCodigosPoderes.size >= 64) cacheCodigosPoderes.clear();
        cacheCodigosPoderes.set(key, entry);
        return entry;
    }

    const clipMetaCache = new WeakMap();
    function obtenerMetaReplayCache(clip, sala) {
        const refJugadores = (sala && sala.jugadores) || null;
        let entry = clip ? clipMetaCache.get(clip) : null;
        if (entry && entry.refJugadores === refJugadores) return entry;

        const metaMap = new Map();
        const clipMeta = clip && Array.isArray(clip.jugadoresMeta) ? clip.jugadoresMeta : null;
        if (clipMeta) {
            for (let i = 0; i < clipMeta.length; i += 1) {
                metaMap.set(clipMeta[i].id, clipMeta[i]);
            }
        }
        if (refJugadores) {
            for (let i = 0; i < refJugadores.length; i += 1) {
                if (!metaMap.has(refJugadores[i].id)) metaMap.set(refJugadores[i].id, refJugadores[i]);
            }
        }
        const numeros = new Map();
        let numRed = 0;
        let numBlue = 0;
        metaMap.forEach((j, id) => {
            if (j.equipo === 'red') {
                numRed += 1;
                numeros.set(id, numRed);
            } else if (j.equipo === 'blue') {
                numBlue += 1;
                numeros.set(id, numBlue);
            }
        });
        entry = { refJugadores, metaMap, numeros };
        if (clip) clipMetaCache.set(clip, entry);
        return entry;
    }

    const CLUB_PRACTICA_FALLBACK = {
        primario: '#ffffff',
        secundario: '#e2e8f0',
        patron: 'solida'
    };

    // Arma el "estado" que esperan las funciones de dibujo de develop a partir de la foto del servidor.
    function estadoParaDibujar(foto, prediccionActual) {
        const sala = estado.sala;
        const base = DibujoOnline.estadoVacio(sala.mapa);
        if (!foto) return base;
        if (sala !== salaCacheSource) refrescarCachesSala(sala);

        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        const colores = coloresEquiposSala(sala);
        const enPractica = !!(foto.pr || (sala.partido && sala.partido.practica));
        const clubPractica = (window.ClubesLaChaula && window.ClubesLaChaula.CAMISETA_PRACTICA) || CLUB_PRACTICA_FALLBACK;

        const pelotaPredicha = prediccionActual && prediccionActual.pelota;
        const colorPelota = (sala.mapa && sala.mapa.ballPhysics && sala.mapa.ballPhysics.color) || null;
        const rsRaw = Array.isArray(foto.rs) ? foto.rs : null;
        const powerCharge = rsRaw ? (Number(rsRaw[0]) || 0) : 0;
        const powerActive = rsRaw ? !!rsRaw[1] : false;
        const spin = rsRaw ? (Number(rsRaw[2]) || 0) : 0;
        const usarPelotaAutoritativa = !!(rsRaw && (powerCharge > 0 || powerActive || Math.abs(spin) > 0.04 || rsRaw[3] || (estado.bits & 16)));
        base.ball = (pelotaPredicha && !usarPelotaAutoritativa)
            ? { x: pelotaPredicha.x, y: pelotaPredicha.y, r: foto.b[2], color: colorPelota, powerCharge, powerActive, spin }
            : { x: foto.b[0], y: foto.b[1], r: foto.b[2], color: colorPelota, powerCharge, powerActive, spin };
        base.rs = rsRaw ? {
            parada: rsRaw[3] ? {
                tipo: rsRaw[3],
                equipo: rsRaw[4] || null,
                x: Number(rsRaw[5]) || 0,
                y: Number(rsRaw[6]) || 0,
                r: Number(rsRaw[7]) || 0
            } : null,
            banner: rsRaw[8] ? {
                texto: String(rsRaw[8]),
                edadMs: Number(rsRaw[9]) || 0
            } : null
        } : null;

        const extrasPred = prediccionActual && Array.isArray(prediccionActual.extraBalls) ? prediccionActual.extraBalls : null;
        if (extrasPred) {
            const outEb = new Array(extrasPred.length);
            for (let i = 0; i < extrasPred.length; i += 1) {
                const eb = extrasPred[i];
                outEb[i] = { ownerId: eb.ownerId, x: eb.x, y: eb.y, r: eb.r, color: eb.color };
            }
            base.extraBalls = outEb;
        } else if (foto.eb && foto.eb.length) {
            const ebList = foto.eb;
            const outEb = new Array(ebList.length);
            for (let i = 0; i < ebList.length; i += 1) {
                const eb = ebList[i];
                outEb[i] = { ownerId: eb[0], x: eb[1], y: eb[2], r: eb[3], color: eb[6] };
            }
            base.extraBalls = outEb;
        } else {
            base.extraBalls = [];
        }

        if (foto.u && foto.u.length) {
            const uList = foto.u;
            const outU = new Array(uList.length);
            for (let i = 0; i < uList.length; i += 1) {
                const pu = uList[i];
                outU[i] = { x: pu[0], y: pu[1], type: pu[2], r: pu[3] };
            }
            base.activePowerUps = outU;
        } else {
            base.activePowerUps = [];
        }

        base.lastPowerImpact = foto.i ? { id: foto.i[0], x: foto.i[1], y: foto.i[2] } : null;

        const jList = foto.j;
        const outPlayers = new Array(jList.length);
        const jugPred = prediccionActual ? prediccionActual.jugadores : null;
        for (let i = 0; i < jList.length; i += 1) {
            const entry = jList[i];
            const id = entry[0];
            let x = entry[1];
            let y = entry[2];
            const r = entry[3];
            let pateando = entry[4];
            const power = entry[5];

            const jugador = datosJugadoresMap.get(id) || {};
            const predicho = jugPred ? jugPred.get(id) : null;
            if (predicho) {
                x = predicho.x;
                y = predicho.y;
                if (id === estado.tuId) pateando = predicho.pateando;
            }
            const esEspectador = jugador.equipo !== 'red' && jugador.equipo !== 'blue';
            const colorNombre = jugador.equipo === 'blue'
                ? colores.blue
                : (jugador.equipo === 'red' ? colores.red : 'rgba(248, 250, 252, 0.35)');
            const poderesInfo = parsearCodigoPoderes(power);
            outPlayers[i] = {
                id, x, y, r,
                equipo: jugador.equipo,
                esEspectador,
                practica: enPractica,
                colorNombre,
                club: enPractica ? clubPractica : (jugador.equipo === 'red' ? clubRed : (jugador.equipo === 'blue' ? clubBlue : null)),
                pateando: !!pateando,
                activePower: poderesInfo.activePower,
                poderes: poderesInfo.poderes,
                niveles: poderesInfo.niveles,
                escribiendo: !!jugador.escribiendo,
                nombre: jugador.nombre || '',
                numero: jugador.avatar || numerosJugadoresMap.get(id) || '',
                esVos: id === estado.tuId
            };
        }
        base.players = outPlayers;
        return base;
    }

    function estadoParaDibujarReplay(frameInterp, clip) {
        const sala = estado.sala;
        const base = DibujoOnline.estadoVacio(sala.mapa);
        if (!frameInterp) return base;

        const { metaMap, numeros } = obtenerMetaReplayCache(clip, sala);
        const { clubRed, clubBlue } = obtenerClubesSala(sala);
        const colores = coloresEquiposSala(sala);
        const enPractica = !!(sala.partido && sala.partido.practica);
        const clubPractica = (window.ClubesLaChaula && window.ClubesLaChaula.CAMISETA_PRACTICA) || CLUB_PRACTICA_FALLBACK;

        const colorPelota = (sala.mapa && sala.mapa.ballPhysics && sala.mapa.ballPhysics.color) || null;
        base.ball = frameInterp.b
            ? { x: frameInterp.b[0], y: frameInterp.b[1], r: frameInterp.b[2], color: colorPelota }
            : null;
        if (frameInterp.u && frameInterp.u.length) {
            const uList = frameInterp.u;
            const outU = new Array(uList.length);
            for (let i = 0; i < uList.length; i += 1) {
                const pu = uList[i];
                outU[i] = { x: pu[0], y: pu[1], type: pu[2], r: pu[3] };
            }
            base.activePowerUps = outU;
        } else {
            base.activePowerUps = [];
        }
        base.lastPowerImpact = frameInterp.i ? { id: frameInterp.i[0], x: frameInterp.i[1], y: frameInterp.i[2] } : null;

        const jList = frameInterp.j || [];
        const outPlayers = new Array(jList.length);
        for (let i = 0; i < jList.length; i += 1) {
            const entry = jList[i];
            const id = entry[0];
            const jugador = metaMap.get(id) || {};
            const colorNombre = jugador.equipo === 'blue'
                ? colores.blue
                : (jugador.equipo === 'red' ? colores.red : '#ffffff');
            const poderesInfo = parsearCodigoPoderes(entry[5]);
            outPlayers[i] = {
                id, x: entry[1], y: entry[2], r: entry[3],
                equipo: jugador.equipo,
                practica: enPractica,
                colorNombre,
                club: enPractica ? clubPractica : (jugador.equipo === 'red' ? clubRed : (jugador.equipo === 'blue' ? clubBlue : null)),
                pateando: !!entry[4],
                activePower: poderesInfo.activePower,
                poderes: poderesInfo.poderes,
                niveles: poderesInfo.niveles,
                escribiendo: false,
                nombre: jugador.nombre || '',
                numero: jugador.avatar || numeros.get(id) || '',
                esVos: id === estado.tuId
            };
        }
        base.players = outPlayers;
        return base;
    }

    function celebracionDe(foto) {
        if (!foto || foto.pr || foto.f !== 'GOL' || !foto.ug) return null;
        const [equipo, autor, enContra] = foto.ug;
        const colores = coloresEquiposSala();
        return {
            fase: 'GOL',
            golTranscurridoMs: foto.g || 0,
            duracionGolMs: 1800,
            ultimoGol: {
                equipo,
                equipoNombre: nombreEquipoSala(equipo),
                color: equipo === 'blue' ? colores.blue : colores.red,
                jugadorId: autor || null,
                enContra: !!enContra
            }
        };
    }

    let bucleActivo = false;
    function programarBucle() {
        if (bucleActivo) return;
        bucleActivo = true;
        requestAnimationFrame(bucle);
    }

    function bucle(ahora) {
        const delta = estado.ultimoDibujo === null ? 0 : Math.min(100, Math.max(0, ahora - estado.ultimoDibujo));
        estado.ultimoDibujo = ahora;
        if (!estado.sala) {
            bucleActivo = false;
            estado.ultimoDibujo = null;
            return;
        }
        const ocultoPorPanel = document.hidden || (estado.panelVisible && !(estado.replay && estado.replay.esHighlightPostPartido));
        const ultima = linea.ultima();
        linea.avanzar(delta);

        if (estado.replay && window.RepeticionOnline) {
            const rep = estado.replay;
            const pausado = !rep.esHighlightPostPartido && (!!(ultima && ultima.p) || !!(estado.sala.partido && estado.sala.partido.pausado));
            if (rep.esHighlightPostPartido) {
                rep.elapsedMs += delta;
                if (rep.elapsedMs >= rep.clip.duracionMs) {
                    cerrarHighlightPostPartido();
                    requestAnimationFrame(bucle);
                    return;
                }
            } else if (pausado) {
                rep.elapsedMs = rep.serverRt;
            } else {
                rep.elapsedMs += delta;
                const esperadoRt = rep.serverRt + Math.min(Math.max(ahora - rep.serverRtAt, 0), 150);
                const desvio = esperadoRt - rep.elapsedMs;
                if (Math.abs(desvio) > 120) {
                    rep.elapsedMs += desvio * 0.35;
                }
            }
            rep.elapsedMs = Math.min(rep.clip.duracionMs, Math.max(0, rep.elapsedMs));

            const prog = window.RepeticionOnline.evaluarProgresoReplay(rep.clip, rep.elapsedMs);
            if (!pausado && !rep.sonidoPatadaEmitido && prog.frameIndex >= rep.clip.kickIdx) {
                rep.sonidoPatadaEmitido = true;
                sonar('patada');
            }
            if (!pausado && !rep.sonidoGolEmitido && prog.frameIndex >= rep.clip.goalIdx) {
                rep.sonidoGolEmitido = true;
                sonar('gol');
            }

            if (rep.enCamaraLenta !== prog.enCamaraLenta) {
                rep.enCamaraLenta = prog.enCamaraLenta;
                actualizarEstadoBody();
            }

            if (!ocultoPorPanel) {
                const frameInterp = window.RepeticionOnline.interpolarFrameReplay(rep.clip.frames, prog);
                let impactoLento = 0;
                if (prog.enCamaraLenta && prog.frameIndex >= rep.clip.kickIdx) {
                    const spanLento = Math.max(1, rep.clip.slowEndIdx - rep.clip.kickIdx);
                    impactoLento = Math.min(1, Math.max(0.01, (prog.frameIndex - rep.clip.kickIdx + prog.t) / spanLento));
                }

                const dibujoReplay = estadoParaDibujarReplay(frameInterp, rep.clip);
                const camara = actualizarCamara(dibujoReplay, delta, true, prog.enCamaraLenta);
                dibujante.dibujar(
                    dibujoReplay,
                    pausado ? 0 : delta * prog.velocidad,
                    null,
                    camara,
                    { camaraLenta: prog.enCamaraLenta, impactoLento, llenarViewport: true, mostrarEstadioCompleto: true }
                );
                dibujarMinimapa(dibujoReplay, camara);
                dibujarAvisoAjuste(delta);
                estado.ultimoCanchaIdleClave = '';
            }
            const marcadorFinal = estado.sala.ultimoResultado && estado.sala.ultimoResultado.marcador
                ? estado.sala.ultimoResultado.marcador
                : { red: 0, blue: 0 };
            const fotoHud = rep.esHighlightPostPartido
                ? {
                    f: 'REPETICION',
                    p: false,
                    m: [marcadorFinal.red || 0, marcadorFinal.blue || 0],
                    t: 0,
                    pr: 0
                }
                : (ultima && ultima.f === 'REPETICION'
                    ? ultima
                    : {
                        f: 'REPETICION',
                        p: pausado,
                        m: ultima ? ultima.m : [0, 0],
                        t: ultima ? ultima.t : 0,
                        pr: ultima ? ultima.pr : (estado.sala.partido && estado.sala.partido.practica ? 1 : 0)
                    });
            actualizarHud(fotoHud);
            dibujarPreview();
            requestAnimationFrame(bucle);
            return;
        }

        // Tu jugador avanza acá mismo, al instante; cada medio segundo se manda un "ancla".
        const bitsPred = tieneTiroPotenteActivo(estado.sala) ? (estado.bits & ~16) : estado.bits;
        if (prediccion.avanzar(delta, bitsPred, !ultima || !!ultima.p) && ultima) mandarTeclas();
        // Jugando se dibuja la cancha predicha (todo en el presente) con los datos de la
        // última foto; mirando, la foto interpolada.
        const prediccionActual = ultima ? prediccion.estadoActual(delta, estado.extrapolacion) : null;
        const foto = prediccionActual ? linea.ultima() : linea.fotoParaDibujar(Math.round(estado.extrapolacion / MS_TICK));
        if (!document.hidden) {
            if (!ocultoPorPanel && (ultima || !estado.panelVisible)) {
                const dibujo = estadoParaDibujar(foto, prediccionActual);
                const camara = actualizarCamara(dibujo, delta);
                dibujante.dibujar(
                    dibujo,
                    foto && !foto.p ? delta : 0,
                    celebracionDe(ultima),
                    camara,
                    {
                        llenarViewport: true,
                        mostrarEstadioCompleto: estado.zoomNivel === 1,
                        estadioAmplio: estado.zoomNivel === 2
                    }
                );
                dibujarMinimapa(dibujo, camara);
                dibujarAvisoAjuste(delta);
                estado.ultimoCanchaIdleClave = '';
            } else if (estado.panelVisible && ultima && estado.sala.partido) {
                const dibujo = estadoParaDibujar(foto, prediccionActual);
                const camara = actualizarCamara(dibujo, delta);
                dibujante.dibujar(
                    dibujo,
                    foto && !foto.p ? delta : 0,
                    celebracionDe(ultima),
                    camara,
                    {
                        llenarViewport: true,
                        mostrarEstadioCompleto: true
                    }
                );
                const mini = $('minimapa');
                if (mini) mini.hidden = true;
                estado.ultimoCanchaIdleClave = '';
            } else {
                const mapa = estado.sala.mapa;
                const claveIdle = `${mapa.id}|${mapa.width}|${mapa.height}|${canvas.width}|${canvas.height}`;
                if (estado.ultimoCanchaIdleClave !== claveIdle) {
                    estado.ultimoCanchaIdleClave = claveIdle;
                    dibujante.dibujar(DibujoOnline.estadoVacio(mapa), 0, null, null, { llenarViewport: true, mostrarEstadioCompleto: true });
                }
                const mini = $('minimapa');
                if (mini) mini.hidden = true;
            }
        }
        const tacticaActiva = !(estado.sala && estado.sala.config && estado.sala.config.modoFormacionBeta === false);
        const replayVisibleEnLobby = tacticaActiva
            ? (estado.lobbyVistaPostPartido === 'replay')
            : !estado.specReplay.replegado;
        if (!document.hidden && estado.panelVisible && estado.tabActiva === 'sala' && !estado.sala.partido && estado.specReplay.abierto && replayVisibleEnLobby) {
            actualizarSpecReplay(delta);
        }
        actualizarHud(ultima);
        dibujarPreview();
        requestAnimationFrame(bucle);
    }

    /* ========================= */
    /* ZOOM, CÁMARA Y MINIMAPA   */
    /* ========================= */

    function zoomDe(mapa) {
        return window.CamaraOnline ? window.CamaraOnline.zoomDe(mapa, estado.zoomNivel) : 1;
    }

    function actualizarCamara(dibujo, delta, seguirPelota = false, enCamaraLenta = false) {
        if (!window.CamaraOnline) return null;
        const players = dibujo.players || [];
        let propio = null;
        if (!seguirPelota) {
            for (let i = 0; i < players.length; i += 1) {
                if (players[i].esVos) {
                    propio = players[i];
                    break;
                }
            }
        }
        const foco = propio || dibujo.ball || { x: dibujo.mapa.width / 2, y: dibujo.mapa.height / 2 };
        const camara = seguirPelota
            ? window.CamaraOnline.actualizarCamaraReplay(estado.camara, dibujo.mapa, foco, estado.zoomNivel, enCamaraLenta, delta)
            : window.CamaraOnline.actualizarCamara(estado.camara, dibujo.mapa, foco, estado.zoomNivel, delta);
        estado.camara = camara;
        const zoomTxt = camara ? camara.zoom.toFixed(2) : '1.00';
        if (document.body.dataset.zoom !== zoomTxt) {
            document.body.dataset.zoom = zoomTxt;
        }
        return camara;
    }

    const cacheMinimapaBase = document.createElement('canvas');
    let cacheMinimapaClave = '';
    let ctxMiniCanvas = null;

    function dibujarMinimapa(dibujo, camara) {
        const mini = $('minimapa');
        if (!mini || !window.CamaraOnline) return;
        const mostrar = !!(!document.hidden && !estado.replay && estado.sala && estado.sala.partido && !estado.panelVisible && window.CamaraOnline.debeMostrarMinimapa(camara));
        if (!mostrar) {
            if (!mini.hidden) mini.hidden = true;
            return;
        }

        const mapa = dibujo.mapa;
        const targetW = 240;
        const targetH = Math.max(88, Math.round(targetW * mapa.height / Math.max(1, mapa.width)));
        if (mini.width !== targetW || mini.height !== targetH) {
            mini.width = targetW;
            mini.height = targetH;
            mini.style.aspectRatio = `${mapa.width} / ${mapa.height}`;
            ctxMiniCanvas = null;
        }
        if (mini.hidden) mini.hidden = false;

        const ctx = ctxMiniCanvas || (ctxMiniCanvas = mini.getContext('2d'));
        if (!ctx) return;
        const sx = targetW / Math.max(1, mapa.width);
        const sy = targetH / Math.max(1, mapa.height);
        const field = dibujo.field || { left: 80, right: mapa.width - 80, top: 40, bottom: mapa.height - 40 };
        const gTop = (dibujo.goalTop || (mapa.height * 0.35)) * sy;
        const gBot = (dibujo.goalBottom || (mapa.height * 0.65)) * sy;
        const claveBase = `${mapa.id}|${targetW}|${targetH}|${field.left}|${field.right}|${field.top}|${field.bottom}|${gTop.toFixed(1)}|${gBot.toFixed(1)}`;

        if (cacheMinimapaClave !== claveBase) {
            cacheMinimapaClave = claveBase;
            cacheMinimapaBase.width = targetW;
            cacheMinimapaBase.height = targetH;
            const bctx = cacheMinimapaBase.getContext('2d');
            if (bctx) {
                bctx.clearRect(0, 0, targetW, targetH);
                bctx.fillStyle = 'rgba(10, 12, 18, 0.24)';
                bctx.fillRect(0, 0, targetW, targetH);

                const fx = field.left * sx;
                const fy = field.top * sy;
                const fw = (field.right - field.left) * sx;
                const fh = (field.bottom - field.top) * sy;

                bctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
                bctx.fillRect(fx, fy, fw, fh);

                bctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
                bctx.lineWidth = 1.2;
                bctx.strokeRect(fx, fy, fw, fh);

                const cx = (mapa.width / 2) * sx;
                const cy = (mapa.height / 2) * sy;
                bctx.beginPath();
                bctx.moveTo(cx, fy);
                bctx.lineTo(cx, fy + fh);
                bctx.stroke();

                const radioCentro = Math.max(6, (mapa.radioSaque || mapa.width * 0.085) * sx);
                bctx.beginPath();
                bctx.arc(cx, cy, radioCentro, 0, Math.PI * 2);
                bctx.stroke();

                const prof = Math.max(4, (mapa.profundidadArco || 45) * sx);
                bctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
                bctx.fillRect(fx - prof, gTop, prof, gBot - gTop);
                bctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
                bctx.fillRect(fx + fw, gTop, prof, gBot - gTop);
                bctx.strokeRect(fx - prof, gTop, prof, gBot - gTop);
                bctx.strokeRect(fx + fw, gTop, prof, gBot - gTop);
            }
        }

        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(cacheMinimapaBase, 0, 0);

        const activePowerUps = dibujo.activePowerUps;
        if (activePowerUps && activePowerUps.length) {
            ctx.fillStyle = 'rgba(253, 224, 71, 0.9)';
            ctx.beginPath();
            for (let i = 0; i < activePowerUps.length; i += 1) {
                const pu = activePowerUps[i];
                const px = pu.x * sx;
                const py = pu.y * sy;
                ctx.moveTo(px + 2.5, py);
                ctx.arc(px, py, 2.5, 0, Math.PI * 2);
            }
            ctx.fill();
        }

        const players = dibujo.players;
        if (players && players.length) {
            for (let i = 0; i < players.length; i += 1) {
                const p = players[i];
                const px = p.x * sx;
                const py = p.y * sy;
                const radio = p.esVos ? 4.4 : 3.5;
                if (p.esVos) {
                    ctx.beginPath();
                    ctx.arc(px, py, radio + 2.2, 0, Math.PI * 2);
                    ctx.strokeStyle = '#ec4899';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                }
                ctx.beginPath();
                ctx.arc(px, py, radio, 0, Math.PI * 2);
                ctx.fillStyle = p.practica ? '#ffffff' : (p.equipo === 'red' ? '#f43f5e' : '#38bdf8');
                ctx.fill();
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.1;
                ctx.stroke();
            }
        }

        const extraBalls = dibujo.extraBalls;
        if (extraBalls && extraBalls.length) {
            for (let i = 0; i < extraBalls.length; i += 1) {
                const eb = extraBalls[i];
                ctx.beginPath();
                ctx.arc(eb.x * sx, eb.y * sy, 2.8, 0, Math.PI * 2);
                ctx.fillStyle = eb.color || '#38bdf8';
                ctx.fill();
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1;
                ctx.stroke();
            }
        }

        if (dibujo.ball) {
            ctx.beginPath();
            ctx.arc(dibujo.ball.x * sx, dibujo.ball.y * sy, 3.1, 0, Math.PI * 2);
            ctx.fillStyle = '#fde047';
            ctx.fill();
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.1;
            ctx.stroke();
        }
    }

    function cambiarZoom(nivel) {
        estado.zoomNivel = Math.min(7, Math.max(0, nivel | 0));
        localStorage.setItem(CLAVE_ZOOM, String(estado.zoomNivel));
        $('cfgZoom').value = String(estado.zoomNivel);
        avisarAjuste(NOMBRE_ZOOM[estado.zoomNivel]);
    }

    function cambiarExtrapolacion(ms) {
        estado.extrapolacion = Math.min(MAX_EXTRAPOLACION, Math.max(0, Math.round(Number(ms) || 0)));
        localStorage.setItem(CLAVE_EXTRAPOLACION, String(estado.extrapolacion));
        $('cfgExtrapolacion').value = String(estado.extrapolacion);
        avisarAjuste(`Extrapolación: ${estado.extrapolacion} ms`);
    }

    function avisarAjuste(texto) {
        estado.avisoAjuste = { texto, restanteMs: 1500 };
    }

    // Cartelito arriba a la izquierda de la cancha cuando cambiás zoom o extrapolación.
    function dibujarAvisoAjuste(delta) {
        const aviso = estado.avisoAjuste;
        if (!aviso) return;
        aviso.restanteMs -= delta;
        if (aviso.restanteMs <= 0) {
            estado.avisoAjuste = null;
            return;
        }
        const contexto = canvas.getContext('2d');
        const tamano = Math.max(12, Math.round(canvas.width / 60));
        contexto.save();
        contexto.globalAlpha = Math.min(1, aviso.restanteMs / 300);
        contexto.font = `700 ${tamano}px "Press Start 2P", Arial, sans-serif`;
        contexto.textAlign = 'left';
        contexto.textBaseline = 'top';
        const ancho = contexto.measureText(aviso.texto).width;
        contexto.fillStyle = 'rgba(0, 0, 0, .65)';
        contexto.fillRect(tamano * 0.6, tamano * 0.6, ancho + tamano, tamano * 2);
        contexto.fillStyle = '#fff';
        contexto.fillText(aviso.texto, tamano * 1.1, tamano * 1.1);
        contexto.restore();
    }

    /* ========================= */
    /* TECLADO                   */
    /* ========================= */

    function enviarTeclas() {
        let bits = estado.touchBits || 0;
        estado.teclas.forEach(codigo => { bits |= BITS_TECLA[codigo] || 0; });
        if (bits !== estado.bits) {
            estado.bits = bits;
            mandarTeclas();
        }
    }

    // Manda las teclas con el tick del navegador en que empiezan a valer (para la predicción).
    function mandarTeclas() {
        if (!estado.salaId || !estado.sala) return;
        const tickTecla = prediccion.proximoTick();
        if (soyHost() && motorPartido) {
            motorPartido.recibirEntrada({
                jugadorId: estado.tuId,
                bits: estado.bits,
                tickTecla
            });
            return;
        }
        if (p2p) {
            p2p.emitirAHost('game', 'entrada', { b: estado.bits, k: tickTecla });
        }
    }

    function soltarTeclas() {
        estado.teclas.clear();
        estado.touchMoveBits = 0;
        estado.touchKickBit = 0;
        estado.touchBits = 0;
        resetVisualControlesTactiles();
        enviarTeclas();
    }

    function escribiendo(elemento) {
        if (!elemento) return false;
        const tag = elemento.tagName;
        return tag === 'TEXTAREA' || (tag === 'INPUT' && !['checkbox', 'button', 'submit'].includes(elemento.type));
    }

    window.addEventListener('keydown', evento => {
        if (!estado.salaId || $('dialogoClave').open || ($('dialogoSalirSala') && $('dialogoSalirSala').open) || $('dialogoImportarHbs').open || ($('dialogoClubes') && $('dialogoClubes').open)) return;
        const enTexto = escribiendo(evento.target);
        if (evento.code === 'Escape') {
            if (enTexto) {
                evento.target.blur();
                if (window.ChatEstadoOnline && window.ChatEstadoOnline.alPresionarEscapeEnChat(estado.chat)) {
                    sincronizarUiChat();
                }
            } else if (estado.mobileModalActivo === 'touch') {
                cerrarMobileModal(true);
            } else if (estado.modalEstadiosAbierto) {
                abrirModalEstadios(false);
            } else if (estado.golesMenuAbierto) {
                cerrarMenuGolesLobby();
            } else if (lobbyMdAjusteActivo) {
                cerrarPickerLobbyMd();
            } else if (estado.mobileModalActivo) {
                cerrarMobileModal();
            } else if (estado.lobbyPopoverActivo) {
                cerrarPopoverSidebarLobby();
            } else if (formacionMenuAbierto) {
                cerrarMenuFormacion();
            } else if (estado.replay && estado.replay.esHighlightPostPartido) {
                cerrarHighlightPostPartido();
            } else {
                mostrarPanel(!estado.panelVisible);
            }
            return;
        }
        if (enTexto) return;
        if (evento.code === 'Enter') {
            evento.preventDefault();
            abrirChatPanel({ enfocar: true, porAtajo: true });
            return;
        }
        const numero = evento.code.match(/^(?:Digit|Numpad)([0-7])$/);
        if (numero && !evento.repeat) {
            cambiarZoom(Number(numero[1]));
            return;
        }
        if (evento.code === 'KeyP' && !evento.repeat && soyAdmin() && estado.sala.partido) {
            accion('partido:pausa');
            return;
        }
        if (evento.code === 'KeyQ' && !evento.repeat && estoyParticipandoEnPractica()) {
            evento.preventDefault();
            accion('practica:pelota');
            return;
        }
        if (estado.replay && evento.code === 'Space') {
            evento.preventDefault();
            if (!evento.repeat) votarSkipReplay();
            return;
        }
        if (
            evento.code === 'Space'
            && !evento.repeat
            && estado.panelVisible
            && estado.tabActiva === 'sala'
            && !estado.modalEstadiosAbierto
            && estado.sala
            && !estado.sala.partido
            && estado.specReplay.abierto
            && estado.specReplay.goles
            && estado.specReplay.goles.length > 0
        ) {
            evento.preventDefault();
            if (document.activeElement && document.activeElement !== document.body) {
                document.activeElement.blur();
            }
            alternarVistaLobbyPostPartido();
            return;
        }
        if (BITS_TECLA[evento.code]) {
            // Que Espacio o las flechas no aprieten botones ni cambien selects.
            evento.preventDefault();
            if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
            estado.teclas.add(evento.code);
            enviarTeclas();
        }
    });

    window.addEventListener('keyup', evento => {
        if (!BITS_TECLA[evento.code]) return;
        estado.teclas.delete(evento.code);
        enviarTeclas();
    });

    window.addEventListener('blur', soltarTeclas);

    /* ========================= */
    /* INICIO                    */
    /* ========================= */

    $('nombreJugador').value = nombreGuardado();
    guardarAvatar(avatarGuardado());
    Object.keys(NOMBRE_ZOOM).forEach(nivel => {
        const opcion = crearElemento('option', '', `${nivel} · ${NOMBRE_ZOOM[nivel]}`);
        opcion.value = nivel;
        $('cfgZoom').appendChild(opcion);
    });
    $('cfgZoom').value = String(estado.zoomNivel);
    $('cfgExtrapolacion').value = String(estado.extrapolacion);
    $('cfgZoom').addEventListener('change', evento => {
        cambiarZoom(Number(evento.target.value));
        evento.target.blur();
    });
    $('cfgExtrapolacion').addEventListener('change', evento => {
        cambiarExtrapolacion(evento.target.value);
        evento.target.blur();
    });
    $('avatarJugador').addEventListener('change', evento => guardarAvatar(evento.target.value));
    $('avatarSala').addEventListener('input', () => actualizarPreviewAvatar());
    $('avatarSala').addEventListener('change', evento => {
        cambiarAvatar(evento.target.value);
        evento.target.blur();
    });
    $('avatarSala').addEventListener('focus', soltarTeclas);
    if ($('avatarMainCircle')) {
        const enfocarAvatar = () => {
            if ($('avatarSala')) {
                $('avatarSala').focus();
                $('avatarSala').select();
            }
        };
        $('avatarMainCircle').addEventListener('click', enfocarAvatar);
        $('avatarMainCircle').addEventListener('keydown', evento => {
            if (evento.key === 'Enter' || evento.key === ' ') {
                evento.preventDefault();
                enfocarAvatar();
            }
        });
    }
    if ($('avatarPresetPrev')) $('avatarPresetPrev').addEventListener('click', () => ciclarPresetAvatar(-1));
    if ($('avatarPresetNext')) $('avatarPresetNext').addEventListener('click', () => ciclarPresetAvatar(1));

    $('nombreJugador').addEventListener('change', () => {
        const nombre = $('nombreJugador').value.trim();
        if (nombre) localStorage.setItem(CLAVE_NOMBRE, nombre);
    });
    if ($('btnSkipReplay')) {
        $('btnSkipReplay').addEventListener('click', () => votarSkipReplay());
    }
    actualizarEstadoBody();
    cargarCatalogoHbs();
    if (estado.sala) programarBucle();
})();
