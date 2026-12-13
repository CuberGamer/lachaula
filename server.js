const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { Server } = require('socket.io');
const FisicaHaxball = require('./js/local/fisica-haxball.js');
const FisicaHbs = require('./js/local/fisica-hbs.js');
const Clubes = require('./js/online/clubes.js');
const Formacion = require('./js/online/formacion.js');
const ReglasEspeciales = require('./js/online/reglas-especiales.js');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const TIEMPO_DESCONEXION_MS = 12000;
const TIEMPO_SALA_VACIA_MS = 15000;
const MAX_CUSTOM_MAPAS_SALA = 15;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 2e6
});

// ========================= //
// CONFIGURACIÓN DE MAPAS    //
// ========================= //

const TIEMPOS_VALIDOS = [1, 2, 3, 5, 7, 10];
const GOLES_VALIDOS = [0, 1, 3, 5, 7, 10];
const MODOS_VALIDOS = [
    { id: 'normal', nombre: 'Normal' },
    { id: 'futsal', nombre: 'Futsal' }
];
const TAMANO_ORIGINAL = {
    id: 'original',
    etiqueta: 'Original',
    nombre: 'Original',
    metros: 'Escala real',
    factor: 1,
    factorX: 1,
    factorGoal: 1
};
const TAMANOS_VALIDOS = [
    TAMANO_ORIGINAL,
    ...Clubes.TAMANOS_JUGADORES,
    { id: 'chica', nombre: 'Chica', factor: 0.82 },
    { id: 'normal', nombre: 'Normal', factor: 1 },
    { id: 'grande', nombre: 'Grande', factor: 1.22 }
];
const ESTADIOS_CLUBES = Clubes.ESTADIOS_CLUBES;
const TAMANOS_RESUMEN = Clubes.TAMANOS_JUGADORES.map(({ id, etiqueta, nombre, metros }) => ({ id, etiqueta, nombre, metros }));
const POTENCIADORES_VALIDOS = ['SUPER_KICK', 'BIG', 'SPEED'];
const MODOS_POTENCIADORES_VALIDOS = ['aleatorio', 'determinado', 'desactivado'];

const MAPAS_BASE = [
    {
        id: 'classic',
        name: 'Classic',
        theme: 'haxball',
        bg: '#718c5a',
        fieldColor: '#66824f',
        lineColor: '#ffffff',
        goalBg: '#3e5230',
        width: 840,
        height: 400,
        goalHeight: 120
    },
    {
        id: 'futsal',
        name: 'Futsal Arena',
        theme: 'classic',
        fieldColor: '#1e3a5f',
        lineColor: '#f8fafc',
        goalBg: '#0f172a',
        width: 840,
        height: 400,
        goalHeight: 120
    },
    {
        id: 'frozen',
        name: 'Frozen',
        theme: 'frozen',
        fieldColor: '#2563eb',
        lineColor: '#e0f2fe',
        goalBg: '#172554',
        width: 960,
        height: 460,
        goalHeight: 135
    },
    {
        id: 'desert',
        name: 'Desert',
        theme: 'desert',
        fieldColor: '#b45309',
        lineColor: '#fef3c7',
        goalBg: '#78350f',
        width: 900,
        height: 430,
        goalHeight: 125
    },
    {
        id: 'street',
        name: 'Street',
        theme: 'street',
        fieldColor: '#374151',
        lineColor: '#fbbf24',
        goalBg: '#111827',
        width: 860,
        height: 410,
        goalHeight: 120
    },
    {
        id: 'champions',
        name: 'Champions',
        theme: 'champions',
        fieldColor: '#15803d',
        lineColor: '#ffffff',
        goalBg: '#0f172a',
        width: 1080,
        height: 520,
        goalHeight: 150
    },
    {
        id: 'cyberpunk',
        name: 'Cyberpunk',
        theme: 'cyberpunk',
        fieldColor: '#1e1b4b',
        lineColor: '#00ffcc',
        goalBg: '#090b18',
        width: 920,
        height: 440,
        goalHeight: 130
    },
    {
        id: 'micro',
        name: 'Micro Arena',
        theme: 'micro',
        fieldColor: '#7c2d12',
        lineColor: '#fde68a',
        goalBg: '#451a03',
        width: 700,
        height: 340,
        goalHeight: 105
    },
    {
        id: 'volcanic',
        name: 'Volcanic',
        theme: 'volcanic',
        fieldColor: '#450a0a',
        lineColor: '#fb923c',
        goalBg: '#1c0505',
        width: 980,
        height: 470,
        goalHeight: 140
    },
    {
        id: 'tunnel',
        name: 'The Tunnel',
        theme: 'tunnel',
        fieldColor: '#14532d',
        lineColor: '#bbf7d0',
        goalBg: '#052e16',
        width: 1060,
        height: 380,
        goalHeight: 115
    },
    {
        id: 'titan',
        name: 'Titan Stadium',
        theme: 'titan',
        fieldColor: '#3b0764',
        lineColor: '#f59e0b',
        goalBg: '#1b1022',
        width: 1260,
        height: 600,
        goalHeight: 170
    }
];

function cargarCatalogoHbs() {
    try {
        const ruta = path.join(__dirname, 'maps', 'haxmaps-catalog.json');
        if (!fs.existsSync(ruta)) return [];
        const lista = JSON.parse(fs.readFileSync(ruta, 'utf8'));
        if (!Array.isArray(lista)) return [];
        return lista.map(item => FisicaHbs.normalizarHbs(item.hbs, {
            id: item.id,
            name: item.name,
            category: item.category || 'HaxBall',
            haxmapsId: item.haxmapsId || null
        }));
    } catch (err) {
        console.error('Error cargando catálogo HaxMaps:', err.message);
        return [];
    }
}

const CATALOGO_HBS = cargarCatalogoHbs();
const ESTADIOS_ESPECIALES = ReglasEspeciales.construirEstadiosEspeciales(FisicaHbs);

function esMapaHbsId(mapaId, room = null) {
    if (!mapaId) return false;
    if (ESTADIOS_ESPECIALES.some(m => m.id === mapaId)) return true;
    if (CATALOGO_HBS.some(m => m.id === mapaId)) return true;
    if (room && Array.isArray(room.mapasCustom)) {
        return room.mapasCustom.some(m => m.id === mapaId && !!m.hbs);
    }
    return false;
}

function construirMapa(mapaId, modo = 'normal', tamano = '5v5', room = null) {
    const custom = room && Array.isArray(room.mapasCustom)
        ? room.mapasCustom.find(m => m.id === mapaId)
        : null;
    if (custom) {
        const tamObjHbs = TAMANOS_VALIDOS.find(t => t.id === tamano) || TAMANO_ORIGINAL;
        return custom.hbs ? FisicaHbs.escalarMapaHbs(custom, tamObjHbs) : custom;
    }

    const especial = ESTADIOS_ESPECIALES.find(m => m.id === mapaId);
    if (especial) {
        const tamObjEsp = TAMANOS_VALIDOS.find(t => t.id === tamano) || TAMANO_ORIGINAL;
        return FisicaHbs.escalarMapaHbs(especial, tamObjEsp);
    }

    const hbsMapa = CATALOGO_HBS.find(m => m.id === mapaId);
    if (hbsMapa) {
        const tamObjHbs = TAMANOS_VALIDOS.find(t => t.id === tamano) || TAMANO_ORIGINAL;
        return FisicaHbs.escalarMapaHbs(hbsMapa, tamObjHbs);
    }

    const tamanoObj = (tamano && tamano !== 'original' && TAMANOS_VALIDOS.find(t => t.id === tamano))
        || Clubes.obtenerTamanoJugadores('5v5');
    const clubEstadio = ESTADIOS_CLUBES.find(m => m.id === mapaId);
    const base = clubEstadio || MAPAS_BASE.find(m => m.id === mapaId) || ESTADIOS_CLUBES[0];
    const dims = Clubes.calcularDimensionesMapa(base, tamanoObj);
    const escala = dims.escala;
    const radioSaque = Math.round(Math.min(dims.fieldH * 0.22, dims.fieldW * 0.092));
    const normalizado = FisicaHaxball.normalizarMapa({
        ...base,
        width: dims.width,
        height: dims.height,
        goalHeight: dims.goalHeight,
        margenX: dims.margenX,
        margenY: dims.margenY,
        radioSaque,
        profundidadArco: Math.round((Number.isFinite(base.profundidadArco) ? base.profundidadArco : 45) * escala),
        escala,
        modo: modo === 'futsal' ? 'futsal' : 'normal'
    });
    normalizado.category = clubEstadio ? 'Clubes' : 'Original';
    normalizado.tamano = tamanoObj.id;
    normalizado.tamanoNombre = tamanoObj.nombre;
    normalizado.tamanoMetros = tamanoObj.metros || null;
    if (clubEstadio) {
        normalizado.esClub = true;
        normalizado.club = clubEstadio.club;
        normalizado.clubId = clubEstadio.clubId;
        normalizado.estadioEstilo = clubEstadio.estadioEstilo || null;
    }
    normalizado.radioPoste = FisicaHaxball.constantes.POSTE.radio * normalizado.escala;
    return normalizado;
}

const MAPAS_PREVIEW = [
    ...ESTADIOS_ESPECIALES.map(m => construirMapa(m.id, 'normal', 'original')),
    ...MAPAS_BASE.map(m => construirMapa(m.id, 'normal', '5v5'))
];
const ESTADIOS_CLUBES_PREVIEW = ESTADIOS_CLUBES.map(m => construirMapa(m.id, 'normal', '5v5'));

// ========================= //
// RUTAS HTTP Y ESTÁTICOS    //
// ========================= //

const CATALOGO_HBS_JSON = JSON.stringify({ mapas: CATALOGO_HBS });
const CATALOGO_HBS_GZIP = zlib.gzipSync(CATALOGO_HBS_JSON);

const STATIC_DIRS = ['css', 'js', 'pages', 'img', 'fonts', 'sonidos', 'musica'];
STATIC_DIRS.forEach(dir => {
    const esMedia = dir === 'fonts' || dir === 'img' || dir === 'sonidos' || dir === 'musica';
    app.use('/' + dir, express.static(path.join(__dirname, dir), {
        etag: true,
        maxAge: esMedia ? '1d' : 0
    }));
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

function listarAudios(dirPath, prefixUrl) {
    try {
        if (!fs.existsSync(dirPath)) return [];
        return fs.readdirSync(dirPath)
            .filter(file => /\.(mp3|ogg|wav|m4a)$/i.test(file))
            .map(file => `${prefixUrl}${encodeURIComponent(file)}`);
    } catch {
        return [];
    }
}

app.get('/api/musica', (req, res) => {
    const menu = listarAudios(path.join(__dirname, 'musica'), '/musica/');
    const partido = listarAudios(path.join(__dirname, 'musica', 'partido'), '/musica/partido/');
    res.json({ menu, partido });
});

app.get('/api/mapas-hbs', (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Cache-Control', 'public, max-age=300');
    const accept = String(req.headers['accept-encoding'] || '');
    if (accept.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        res.end(CATALOGO_HBS_GZIP);
        return;
    }
    res.end(CATALOGO_HBS_JSON);
});

// ========================= //
// ESTADO DE SALAS Y JUEGO   //
// ========================= //

const rooms = new Map();
const socketToRoom = new Map();

function generarCodigoSala() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    do {
        code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    } while (rooms.has(code));
    return code;
}

function generarToken() {
    return crypto.randomBytes(16).toString('hex');
}

function limpiarNombre(valor, fallback = 'Jugador') {
    const texto = String(valor || '').trim().slice(0, 16);
    return texto || fallback;
}

function limpiarAvatar(valor) {
    const texto = String(valor || '').replace(/\s/g, '');
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        const segs = Array.from(new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(texto), s => s.segment);
        return segs.slice(0, 2).join('');
    }
    return Array.from(texto).slice(0, 2).join('');
}

function resumenSalaLista(room) {
    const sinLimite = room.maxJugadores === 0;
    const mecanicasActivas = ReglasEspeciales && typeof ReglasEspeciales.obtenerMecanicasEstadio === 'function'
        ? ReglasEspeciales.obtenerMecanicasEstadio(room.mapa, room.config)
        : (room.mapa && room.mapa.mecanicas);
    return {
        id: room.id,
        nombre: room.nombre,
        hostId: room.hostId || null,
        conClave: !!room.clave,
        sinLimite,
        jugadores: room.jugadores.length,
        maxJugadores: sinLimite ? 999 : room.maxJugadores,
        mapa: room.mapa.name,
        mapaBadge: (mecanicasActivas && mecanicasActivas.badge) || null,
        enJuego: !!room.partido
    };
}

function listaSalasPublica() {
    return Array.from(rooms.values())
        .map(resumenSalaLista);
}

function emitirListaSalas() {
    io.emit('salas:lista', listaSalasPublica());
}

function estadoSalaPublico(room, jugador = null) {
    return {
        id: room.id,
        nombre: room.nombre,
        hostId: room.hostId || null,
        conClave: !!room.clave,
        clave: (jugador && jugador.admin) ? (room.clave || '') : '',
        privada: !!room.privada,
        maxPorEquipo: room.maxJugadores > 0 ? Math.floor(room.maxJugadores / 2) : 0,
        jugadores: room.jugadores.map(j => ({
            id: j.id,
            nombre: j.nombre,
            equipo: j.equipo,
            formacion: j.formacion || null,
            admin: j.admin,
            bloqueadoTactica: !!j.bloqueadoTactica,
            avatar: j.avatar,
            escribiendo: !!j.escribiendo,
            desconectado: !!j.desconectado
        })),
        lideres: {
            red: (room.lideres && room.lideres.red) || null,
            blue: (room.lideres && room.lideres.blue) || null
        },
        bloqueoFormacionEquipo: {
            red: !!(room.bloqueoFormacionEquipo && room.bloqueoFormacionEquipo.red),
            blue: !!(room.bloqueoFormacionEquipo && room.bloqueoFormacionEquipo.blue)
        },
        solicitudesEquipo: {
            red: Array.isArray(room.solicitudesEquipo && room.solicitudesEquipo.red) ? [...room.solicitudesEquipo.red] : [],
            blue: Array.isArray(room.solicitudesEquipo && room.solicitudesEquipo.blue) ? [...room.solicitudesEquipo.blue] : []
        },
        tiempos: TIEMPOS_VALIDOS,
        golesValidos: GOLES_VALIDOS,
        modos: MODOS_VALIDOS,
        tamanos: TAMANOS_RESUMEN,
        config: {
            ...room.config,
            potenciadoresActivos: [...(room.config.potenciadoresActivos || POTENCIADORES_VALIDOS)],
            clubes: { ...(room.config.clubes || { red: 'boca', blue: 'river' }) }
        },
        mapa: room.mapa,
        recomendaciones: Array.isArray(room.recomendaciones) ? room.recomendaciones.slice() : [],
        partido: room.partido ? {
            pausado: !!room.partido.pausado,
            practica: !!room.partido.practica,
            practicaParticipantes: Array.isArray(room.partido.practicaParticipantes)
                ? room.partido.practicaParticipantes.slice()
                : [],
            fase: room.partido.fase,
            marcador: { ...(room.partido.marcador || { red: 0, blue: 0 }) },
            goles: Array.isArray(room.partido.goles) ? room.partido.goles.slice() : []
        } : null,
        ultimoResultado: room.ultimoResultado
    };
}

function emitirEstadoSala(room) {
    room.jugadores.forEach(j => {
        if (!j.socketId || j.desconectado) return;
        const sock = io.sockets.sockets.get(j.socketId);
        if (sock) sock.emit('sala:estado', estadoSalaPublico(room, j));
    });
}

function emitirMensajeSistema(room, texto) {
    io.to(room.id).emit('sala:chat', { sistema: true, texto });
}

function asegurarAdmin(room) {
    if (!room.jugadores.length) return;
    const conectados = room.jugadores.filter(j => !j.desconectado);
    const pool = conectados.length ? conectados : room.jugadores;
    if (!pool.some(j => j.admin)) {
        pool[0].admin = true;
    }
}

function asegurarHost(room) {
    if (!room.jugadores.length) {
        room.hostId = null;
        return false;
    }
    const siguePresente = room.hostId && room.jugadores.some(j => j.id === room.hostId);
    if (siguePresente) return false;
    const conectados = room.jugadores.filter(j => !j.desconectado);
    const pool = conectados.length ? conectados : room.jugadores;
    const nuevoHost = pool.find(j => j.admin) || pool[0];
    if (!nuevoHost) return false;
    room.hostId = nuevoHost.id;
    nuevoHost.admin = true;
    return true;
}

function equipoAutomatico(room) {
    const bloqueo = (room && room.bloqueoFormacionEquipo) || {};
    const rojos = room.jugadores.filter(j => j.equipo === 'red').length;
    const azules = room.jugadores.filter(j => j.equipo === 'blue').length;
    const maxPorEquipo = room.maxJugadores > 0 ? Math.floor(room.maxJugadores / 2) : Infinity;
    const redLibre = !bloqueo.red && rojos < maxPorEquipo;
    const blueLibre = !bloqueo.blue && azules < maxPorEquipo;
    if (redLibre && (!blueLibre || rojos <= azules)) return 'red';
    if (blueLibre) return 'blue';
    return null;
}

function asegurarFormacionesSala(room, reiniciarTodos = false) {
    if (!room || !Array.isArray(room.jugadores)) return;
    const indices = { red: 0, blue: 0 };
    room.jugadores.forEach(j => {
        if (j.equipo !== 'red' && j.equipo !== 'blue') {
            j.formacion = null;
            return;
        }
        const ord = indices[j.equipo];
        indices[j.equipo] += 1;
        if (reiniciarTodos || !j.formacion) {
            j.formacion = Formacion.posicionFormacionPorDefecto(j.equipo, ord);
        } else {
            const clamped = Formacion.clampFormacionEquipo(j.formacion, j.equipo);
            j.formacion = clamped || Formacion.posicionFormacionPorDefecto(j.equipo, ord);
        }
    });
}

function asegurarLideresSala(room) {
    if (!room || !Array.isArray(room.jugadores)) return;
    const res = Formacion.asegurarLideresEquipos({
        jugadores: room.jugadores,
        lideres: room.lideres || { red: null, blue: null },
        bloqueoFormacionEquipo: room.bloqueoFormacionEquipo || { red: false, blue: false }
    });
    room.lideres = res.lideres;
    room.bloqueoFormacionEquipo = res.bloqueoFormacionEquipo;
    room.solicitudesEquipo = Formacion.limpiarSolicitudesEquipo({
        jugadores: room.jugadores,
        solicitudesEquipo: room.solicitudesEquipo || { red: [], blue: [] }
    });
    return res;
}

function removerJugadorDeSala(room, jugador, motivo = null) {
    const idx = room.jugadores.findIndex(j => j.id === jugador.id);
    if (idx === -1) return;
    room.jugadores.splice(idx, 1);
    if (jugador.socketId) {
        socketToRoom.delete(jugador.socketId);
        const sock = io.sockets.sockets.get(jugador.socketId);
        if (sock) sock.leave(room.id);
    }

    if (room.jugadores.length === 0) {
        room.partido = null;
        room.hostId = null;
        room.lideres = { red: null, blue: null };
        room.bloqueoFormacionEquipo = { red: false, blue: false };
        room.solicitudesEquipo = { red: [], blue: [] };
        rooms.delete(room.id);
        emitirListaSalas();
        return;
    }

    asegurarAdmin(room);
    const cambioHost = asegurarHost(room);
    asegurarLideresSala(room);
    if (cambioHost && room.partido) {
        room.partido = null;
        io.to(room.id).emit('partido:detenido', { puntuacion: null, resumenActivo: true });
    }
    emitirMensajeSistema(room, motivo || `${jugador.nombre} salió de la sala.`);
    if (cambioHost) {
        const nuevoHost = room.jugadores.find(j => j.id === room.hostId);
        if (nuevoHost) emitirMensajeSistema(room, `${nuevoHost.nombre} ahora hostea la sala.`);
    }
    emitirEstadoSala(room);
    emitirListaSalas();
}

// Limpieza periódica de desconectados y salas vacías
setInterval(() => {
    const ahora = Date.now();
    rooms.forEach(room => {
        const expirados = room.jugadores.filter(j => j.desconectado && (ahora - j.desconectado) >= TIEMPO_DESCONEXION_MS);
        expirados.forEach(j => removerJugadorDeSala(room, j, `${j.nombre} se desconectó.`));

        if (room.jugadores.length === 0) {
            if (!room.vaciaDesde) room.vaciaDesde = ahora;
            else if (ahora - room.vaciaDesde >= TIEMPO_SALA_VACIA_MS) {
                room.partido = null;
                rooms.delete(room.id);
                emitirListaSalas();
            }
        } else {
            room.vaciaDesde = null;
        }
    });
}, 2000);

// ========================= //
// SOCKET.IO                 //
// ========================= //

io.on('connection', (socket) => {
    function obtenerContexto() {
        const salaId = socketToRoom.get(socket.id);
        if (!salaId) return null;
        const room = rooms.get(salaId);
        if (!room) return null;
        const jugador = room.jugadores.find(j => j.socketId === socket.id);
        if (!jugador) return null;
        return { room, jugador };
    }

    socket.on('ping', (_data, cb) => {
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('salas:pedir', (_data, cb) => {
        const salas = listaSalasPublica();
        if (typeof cb === 'function') cb({ salas });
        else socket.emit('salas:lista', salas);
    });

    socket.on('sala:crear', (data = {}, cb) => {
        const actual = obtenerContexto();
        if (actual) removerJugadorDeSala(actual.room, actual.jugador);

        const salaId = generarCodigoSala();
        const nombreJugador = limpiarNombre(data.nombreJugador, 'Host');
        const nombreSala = String(data.nombre || '').trim().slice(0, 30) || `Sala de ${nombreJugador}`;
        const clave = String(data.clave || '').trim().slice(0, 20);
        const maxVal = Number(data.maxJugadores);
        const maxJugadores = Number.isFinite(maxVal) && maxVal > 0 ? Math.min(22, Math.max(2, Math.round(maxVal))) : 0;

        const playerId = `j_${crypto.randomBytes(4).toString('hex')}`;
        const token = generarToken();
        const jugador = {
            id: playerId,
            socketId: socket.id,
            token,
            nombre: nombreJugador,
            equipo: 'red',
            formacion: Formacion.posicionFormacionPorDefecto('red', 0),
            admin: true,
            bloqueadoTactica: false,
            avatar: limpiarAvatar(data.avatar),
            escribiendo: false,
            desconectado: null
        };

        const config = {
            mapaId: 'estadio_bombonera',
            modo: 'normal',
            tamano: '5v5',
            tiempoMin: 5,
            goles: 3,
            powerUps: true,
            potenciadoresModo: 'aleatorio',
            potenciadoresActivos: [...POTENCIADORES_VALIDOS],
            combinarPoderes: false,
            tiroPotente: false,
            tiroEfecto: false,
            efectoIntensidad: 0.75,
            potenciaFuerza: 1.85,
            potenciaVelocidadCarga: 1,
            equiposBloqueados: false,
            modoFormacionBeta: true,
            replaysActivos: true,
            resumenActivo: true,
            clubes: {
                red: 'boca',
                blue: 'river'
            }
        };

        const room = {
            id: salaId,
            nombre: nombreSala,
            hostId: playerId,
            clave,
            privada: !!data.privada || !!clave,
            maxJugadores,
            jugadores: [jugador],
            lideres: { red: playerId, blue: null },
            bloqueoFormacionEquipo: { red: false, blue: false },
            solicitudesEquipo: { red: [], blue: [] },
            config,
            mapasCustom: [],
            mapa: construirMapa(config.mapaId, config.modo, config.tamano),
            partido: null,
            ultimoResultado: null,
            recomendaciones: [],
            vaciaDesde: null
        };

        rooms.set(salaId, room);
        socketToRoom.set(socket.id, salaId);
        socket.join(salaId);

        if (typeof cb === 'function') {
            cb({
                ok: true,
                salaId,
                tuId: playerId,
                token,
                mapas: MAPAS_PREVIEW,
                estadiosClubes: ESTADIOS_CLUBES_PREVIEW,
                mapasCustom: room.mapasCustom,
                sala: estadoSalaPublico(room, jugador),
                reconectado: false
            });
        }
        emitirMensajeSistema(room, `${nombreJugador} creó la sala.`);
        emitirListaSalas();
    });

    socket.on('sala:unirse', (data = {}, cb) => {
        const salaId = String(data.salaId || '').trim().toUpperCase();
        const room = rooms.get(salaId);
        if (!room) {
            if (typeof cb === 'function') cb({ error: 'Esa sala no existe o ya se cerró.' });
            return;
        }

        // Reconexión con token
        if (data.token) {
            const existente = room.jugadores.find(j => j.token === data.token);
            if (existente) {
                const actual = obtenerContexto();
                if (actual && actual.jugador.id !== existente.id) {
                    removerJugadorDeSala(actual.room, actual.jugador);
                }
                existente.socketId = socket.id;
                existente.desconectado = null;
                asegurarLideresSala(room);
                socketToRoom.set(socket.id, room.id);
                socket.join(room.id);
                if (typeof cb === 'function') {
                    cb({
                        ok: true,
                        salaId: room.id,
                        tuId: existente.id,
                        token: existente.token,
                        mapas: MAPAS_PREVIEW,
                        estadiosClubes: ESTADIOS_CLUBES_PREVIEW,
                        mapasCustom: room.mapasCustom || [],
                        sala: estadoSalaPublico(room, existente),
                        reconectado: true
                    });
                }
                emitirEstadoSala(room);
                return;
            }
        }

        if (room.clave && String(data.clave || '') !== room.clave) {
            const yaIntento = data.clave !== undefined && data.clave !== '';
            if (typeof cb === 'function') {
                cb({
                    pideClave: true,
                    error: yaIntento ? 'Contraseña incorrecta.' : undefined
                });
            }
            return;
        }

        if (room.maxJugadores > 0 && room.jugadores.length >= room.maxJugadores) {
            if (typeof cb === 'function') cb({ error: 'La sala está llena.' });
            return;
        }

        const actual = obtenerContexto();
        if (actual) removerJugadorDeSala(actual.room, actual.jugador);

        const nombreJugador = limpiarNombre(data.nombreJugador, `Jugador ${room.jugadores.length + 1}`);
        const playerId = `j_${crypto.randomBytes(4).toString('hex')}`;
        const token = generarToken();
        const equipoInicial = room.partido ? null : equipoAutomatico(room);
        const ordenEquipo = equipoInicial ? room.jugadores.filter(j => j.equipo === equipoInicial).length : 0;
        const jugador = {
            id: playerId,
            socketId: socket.id,
            token,
            nombre: nombreJugador,
            equipo: equipoInicial,
            formacion: equipoInicial ? Formacion.posicionFormacionPorDefecto(equipoInicial, ordenEquipo) : null,
            admin: room.jugadores.length === 0,
            bloqueadoTactica: false,
            avatar: limpiarAvatar(data.avatar),
            escribiendo: false,
            desconectado: null
        };

        room.jugadores.push(jugador);
        asegurarLideresSala(room);
        room.vaciaDesde = null;
        socketToRoom.set(socket.id, room.id);
        socket.join(room.id);

        if (typeof cb === 'function') {
            cb({
                ok: true,
                salaId: room.id,
                tuId: playerId,
                token,
                mapas: MAPAS_PREVIEW,
                estadiosClubes: ESTADIOS_CLUBES_PREVIEW,
                mapasCustom: room.mapasCustom || [],
                sala: estadoSalaPublico(room, jugador),
                reconectado: false
            });
        }
        emitirMensajeSistema(room, `${nombreJugador} entró a la sala.`);
        emitirEstadoSala(room);
        emitirListaSalas();
    });

    socket.on('sala:salir', (_data, cb) => {
        const ctx = obtenerContexto();
        if (ctx) removerJugadorDeSala(ctx.room, ctx.jugador);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:avatar', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        ctx.jugador.avatar = limpiarAvatar(data.avatar);
        emitirEstadoSala(ctx.room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:mover', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const objetivo = room.jugadores.find(j => j.id === data.jugadorId);
        if (!objetivo) return typeof cb === 'function' && cb({ error: 'Jugador no encontrado.' });
        const equipo = data.equipo === 'red' || data.equipo === 'blue' ? data.equipo : null;
        const nuevoLiderId = data.nuevoLiderId ? String(data.nuevoLiderId) : null;
        const perm = Formacion.puedeMoverEnTactica({
            actor: jugador,
            objetivo,
            destinoEquipo: equipo,
            nuevoLiderId,
            sala: room
        });
        if (!perm.ok) {
            return typeof cb === 'function' && cb({
                error: perm.error,
                ...(perm.requiereNuevoLider ? { requiereNuevoLider: true, equipoOrigen: perm.equipoOrigen } : {})
            });
        }
        let cantEnEquipo = 0;
        if (equipo) {
            cantEnEquipo = room.jugadores.filter(j => j.equipo === equipo && j.id !== objetivo.id).length;
            if (room.maxJugadores > 0) {
                const maxPorEquipo = Math.floor(room.maxJugadores / 2);
                if (cantEnEquipo >= maxPorEquipo) {
                    return typeof cb === 'function' && cb({ error: 'Ese equipo ya está completo.' });
                }
            }
        }
        if (perm.nuevoLider && perm.equipoOrigen) {
            room.lideres = room.lideres || { red: null, blue: null };
            room.lideres[perm.equipoOrigen] = perm.nuevoLider.id;
            perm.nuevoLider.bloqueadoTactica = false;
        }
        const cambioEquipo = objetivo.equipo !== equipo;
        objetivo.equipo = equipo;
        if (cambioEquipo) objetivo.bloqueadoTactica = false;
        if (equipo) {
            const formacionManual = data.formacion ? Formacion.clampFormacionEquipo(data.formacion, equipo) : null;
            if (formacionManual) {
                objetivo.formacion = formacionManual;
            } else if (cambioEquipo || !objetivo.formacion) {
                objetivo.formacion = Formacion.posicionFormacionPorDefecto(equipo, cantEnEquipo);
            }
        } else {
            objetivo.formacion = null;
        }
        asegurarLideresSala(room);
        if (perm.nuevoLider) {
            emitirMensajeSistema(room, `${perm.nuevoLider.nombre} asumió como líder del equipo.`);
        }
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:resetFormacion', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const equipoPedido = data && (data.equipo === 'red' || data.equipo === 'blue') ? data.equipo : null;
        if (equipoPedido) {
            const perm = Formacion.puedeEditarFormacionEquipo({ actor: jugador, equipo: equipoPedido, sala: room });
            if (!perm.ok) {
                return typeof cb === 'function' && cb({ error: perm.error });
            }
            let ord = 0;
            room.jugadores.forEach(j => {
                if (j.equipo === equipoPedido) {
                    j.formacion = Formacion.posicionFormacionPorDefecto(equipoPedido, ord);
                    ord += 1;
                }
            });
        } else {
            if (!jugador.admin) return typeof cb === 'function' && cb({ error: 'Solo el admin puede resetear todas las formaciones.' });
            asegurarFormacionesSala(room, true);
        }
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:aplicarFormacion', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const equipo = data.equipo === 'red' || data.equipo === 'blue' ? data.equipo : null;
        if (!equipo) return typeof cb === 'function' && cb({ error: 'Equipo inválido.' });
        const perm = Formacion.puedeEditarFormacionEquipo({ actor: jugador, equipo, sala: room });
        if (!perm.ok) {
            return typeof cb === 'function' && cb({ error: perm.error });
        }
        const miembros = room.jugadores.filter(j => j.equipo === equipo);
        const posiciones = Formacion.aplicarFormacionEquipo(equipo, String(data.formacionId || ''), miembros.length);
        miembros.forEach((m, idx) => {
            m.formacion = posiciones[idx] || Formacion.posicionFormacionPorDefecto(equipo, idx);
        });
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:intercambiarTactica', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const jugadorA = room.jugadores.find(j => j.id === data.jugadorAId);
        const jugadorB = room.jugadores.find(j => j.id === data.jugadorBId);
        if (!jugadorA || !jugadorB || jugadorA.id === jugadorB.id) {
            return typeof cb === 'function' && cb({ error: 'Jugadores inválidos para intercambiar.' });
        }
        const eqA = jugadorA.equipo === 'red' || jugadorA.equipo === 'blue' ? jugadorA.equipo : null;
        const eqB = jugadorB.equipo === 'red' || jugadorB.equipo === 'blue' ? jugadorB.equipo : null;
        const nuevoLiderId = data.nuevoLiderId ? String(data.nuevoLiderId) : null;
        const perm = Formacion.puedeIntercambiarEnTactica({
            actor: jugador,
            jugadorA,
            jugadorB,
            nuevoLiderId,
            sala: room
        });
        if (!perm.ok) {
            return typeof cb === 'function' && cb({
                error: perm.error,
                ...(perm.requiereNuevoLider ? { requiereNuevoLider: true, equipoOrigen: perm.equipoOrigen } : {})
            });
        }
        const fallbackPara = target => {
            if (target.equipo !== 'red' && target.equipo !== 'blue') return null;
            const lista = room.jugadores.filter(j => j.equipo === target.equipo);
            const idx = Math.max(0, lista.findIndex(j => j.id === target.id));
            return Formacion.posicionFormacionPorDefecto(target.equipo, idx);
        };
        if (perm.nuevoLider && perm.equipoOrigen) {
            room.lideres = room.lideres || { red: null, blue: null };
            room.lideres[perm.equipoOrigen] = perm.nuevoLider.id;
            perm.nuevoLider.bloqueadoTactica = false;
        }
        const ok = Formacion.intercambiarJugadoresTactica(jugadorA, jugadorB, {
            posFallbackA: fallbackPara(jugadorA),
            posFallbackB: fallbackPara(jugadorB)
        });
        if (!ok) return typeof cb === 'function' && cb({ error: 'No se pudo intercambiar los jugadores.' });
        if (eqA !== eqB) {
            jugadorA.bloqueadoTactica = false;
            jugadorB.bloqueadoTactica = false;
        }
        asegurarLideresSala(room);
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:bloquearFormacion', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const equipo = data.equipo === 'red' || data.equipo === 'blue' ? data.equipo : null;
        if (!equipo) return typeof cb === 'function' && cb({ error: 'Equipo inválido.' });
        const esLider = !!(room.lideres && room.lideres[equipo] === jugador.id);
        if (!esLider && !jugador.admin) {
            return typeof cb === 'function' && cb({ error: 'Solo el líder del equipo o el admin puede bloquear las posiciones.' });
        }
        room.bloqueoFormacionEquipo = room.bloqueoFormacionEquipo || { red: false, blue: false };
        const siguiente = typeof data.bloqueado === 'boolean' ? data.bloqueado : !room.bloqueoFormacionEquipo[equipo];
        room.bloqueoFormacionEquipo[equipo] = !!siguiente;
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true, bloqueado: room.bloqueoFormacionEquipo[equipo] });
    });

    socket.on('sala:bloquearJugadorTactica', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const objetivo = room.jugadores.find(j => j.id === data.jugadorId);
        if (!objetivo || (objetivo.equipo !== 'red' && objetivo.equipo !== 'blue')) {
            return typeof cb === 'function' && cb({ error: 'Solo podés bloquear jugadores en cancha.' });
        }
        const eq = objetivo.equipo;
        const esLider = !!(room.lideres && room.lideres[eq] === jugador.id);
        if (!esLider && !jugador.admin) {
            return typeof cb === 'function' && cb({ error: 'Solo el líder del equipo o el admin puede bloquear jugadores.' });
        }
        if (!jugador.admin && room.lideres && room.lideres[eq] === objetivo.id) {
            return typeof cb === 'function' && cb({ error: 'No podés bloquear al líder del equipo.' });
        }
        if (objetivo.admin && !jugador.admin) {
            return typeof cb === 'function' && cb({ error: 'No podés bloquear a un admin.' });
        }
        if (objetivo.id === jugador.id) {
            return typeof cb === 'function' && cb({ error: 'No podés bloquearte a vos mismo.' });
        }
        objetivo.bloqueadoTactica = typeof data.bloqueado === 'boolean' ? data.bloqueado : !objetivo.bloqueadoTactica;
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true, bloqueado: objetivo.bloqueadoTactica });
    });

    socket.on('sala:designarLider', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const objetivo = room.jugadores.find(j => j.id === data.jugadorId);
        const equipoDestino = data.equipo === 'red' || data.equipo === 'blue' ? data.equipo : null;
        const perm = Formacion.puedeDesignarLiderEquipo({
            actor: jugador,
            objetivo,
            equipoDestino,
            sala: room
        });
        if (!perm.ok) {
            return typeof cb === 'function' && cb({ error: perm.error });
        }
        const eq = perm.equipo;
        if (objetivo.equipo !== eq) {
            const cantEnEquipo = room.jugadores.filter(j => j.equipo === eq && j.id !== objetivo.id).length;
            if (room.maxJugadores > 0) {
                const maxPorEquipo = Math.floor(room.maxJugadores / 2);
                if (cantEnEquipo >= maxPorEquipo) {
                    return typeof cb === 'function' && cb({ error: 'Ese equipo ya está completo.' });
                }
            }
            objetivo.equipo = eq;
            objetivo.formacion = Formacion.posicionFormacionPorDefecto(eq, cantEnEquipo);
            asegurarLideresSala(room);
        }
        room.lideres = room.lideres || { red: null, blue: null };
        room.lideres[eq] = objetivo.id;
        objetivo.bloqueadoTactica = false;
        emitirMensajeSistema(room, `${objetivo.nombre} ahora es líder del equipo.`);
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:solicitarEquipo', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const perm = Formacion.puedeSolicitarEquipo({ actor: jugador, equipo: data.equipo });
        if (!perm.ok) {
            return typeof cb === 'function' && cb({ error: perm.error });
        }
        const eq = perm.equipo;
        room.solicitudesEquipo = Formacion.limpiarSolicitudesEquipo({
            jugadores: room.jugadores,
            solicitudesEquipo: room.solicitudesEquipo || { red: [], blue: [] }
        });
        const lista = room.solicitudesEquipo[eq];
        const idx = lista.indexOf(jugador.id);
        let solicitando = false;
        if (idx >= 0) {
            lista.splice(idx, 1);
            solicitando = false;
        } else {
            lista.push(jugador.id);
            solicitando = true;
            const clubId = room.config && room.config.clubes && room.config.clubes[eq];
            const club = Clubes && Clubes.obtenerClubPorId ? Clubes.obtenerClubPorId(clubId, eq) : null;
            const nombreEq = (club && club.nombre) || (eq === 'blue' ? 'Azul' : 'Rojo');
            emitirMensajeSistema(room, `${jugador.nombre} solicitó unirse a ${nombreEq}.`);
        }
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true, solicitando });
    });

    socket.on('sala:responderSolicitud', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const objetivo = room.jugadores.find(j => j.id === data.jugadorId);
        const perm = Formacion.puedeResponderSolicitud({
            actor: jugador,
            objetivo,
            equipo: data.equipo,
            sala: room
        });
        if (!perm.ok) {
            return typeof cb === 'function' && cb({ error: perm.error });
        }
        const eq = perm.equipo;
        const aceptar = data.aceptar !== false;
        room.solicitudesEquipo = Formacion.limpiarSolicitudesEquipo({
            jugadores: room.jugadores,
            solicitudesEquipo: room.solicitudesEquipo || { red: [], blue: [] }
        });
        if (aceptar) {
            const cantEnEquipo = room.jugadores.filter(j => j.equipo === eq && j.id !== objetivo.id).length;
            if (room.maxJugadores > 0) {
                const maxPorEquipo = Math.floor(room.maxJugadores / 2);
                if (cantEnEquipo >= maxPorEquipo) {
                    return typeof cb === 'function' && cb({ error: 'Ese equipo ya está completo.' });
                }
            }
            objetivo.equipo = eq;
            objetivo.bloqueadoTactica = false;
            objetivo.formacion = Formacion.posicionFormacionPorDefecto(eq, cantEnEquipo);
            asegurarLideresSala(room);
            const clubId = room.config && room.config.clubes && room.config.clubes[eq];
            const club = Clubes && Clubes.obtenerClubPorId ? Clubes.obtenerClubPorId(clubId, eq) : null;
            const nombreEq = (club && club.nombre) || (eq === 'blue' ? 'Azul' : 'Rojo');
            emitirMensajeSistema(room, `${objetivo.nombre} se unió a ${nombreEq}.`);
        } else {
            room.solicitudesEquipo[eq] = room.solicitudesEquipo[eq].filter(id => id !== objetivo.id);
        }
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:admin', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx || !ctx.jugador.admin) return typeof cb === 'function' && cb({ error: 'Solo el admin puede hacer eso.' });
        const objetivo = ctx.room.jugadores.find(j => j.id === data.jugadorId);
        if (!objetivo || objetivo.id === ctx.jugador.id) {
            return typeof cb === 'function' && cb({ error: 'No podés cambiar tu propio admin.' });
        }
        objetivo.admin = !objetivo.admin;
        emitirMensajeSistema(ctx.room, `${objetivo.nombre} ${objetivo.admin ? 'ahora es admin' : 'ya no es admin'}.`);
        emitirEstadoSala(ctx.room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:echar', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx || !ctx.jugador.admin) return typeof cb === 'function' && cb({ error: 'Solo el admin puede echar jugadores.' });
        const objetivo = ctx.room.jugadores.find(j => j.id === data.jugadorId);
        if (!objetivo || objetivo.id === ctx.jugador.id) {
            return typeof cb === 'function' && cb({ error: 'No podés echarte a vos mismo.' });
        }
        const targetSock = objetivo.socketId ? io.sockets.sockets.get(objetivo.socketId) : null;
        if (targetSock) targetSock.emit('sala:expulsado', { motivo: 'El admin te echó de la sala.' });
        removerJugadorDeSala(ctx.room, objetivo, `${objetivo.nombre} fue echado de la sala.`);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:config', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx || !ctx.jugador.admin) return typeof cb === 'function' && cb({ error: 'Solo el admin puede cambiar la configuración.' });
        const { room } = ctx;
        if (data.equiposBloqueados !== undefined) {
            room.config.equiposBloqueados = !!data.equiposBloqueados;
        }
        if (data.modoFormacionBeta !== undefined) {
            room.config.modoFormacionBeta = !!data.modoFormacionBeta;
            if (room.config.modoFormacionBeta) {
                asegurarFormacionesSala(room, false);
            }
        }
        if (data.replaysActivos !== undefined) {
            room.config.replaysActivos = !!data.replaysActivos;
        }
        if (data.privada !== undefined) {
            room.privada = !!data.privada;
            if (!room.privada && typeof data.clave !== 'string') {
                room.clave = '';
            }
        }
        if (typeof data.clave === 'string') {
            const nuevaClave = data.clave.trim().slice(0, 20);
            if (room.privada) {
                if (nuevaClave) room.clave = nuevaClave;
            } else {
                room.clave = nuevaClave;
                if (nuevaClave) room.privada = true;
            }
        }
        if (room.privada && !room.clave) {
            room.clave = String(1000 + Math.floor(Math.random() * 9000));
        }
        if (data.clubes && typeof data.clubes === 'object') {
            if (!room.config.clubes) room.config.clubes = { red: 'boca', blue: 'river' };
            if (data.clubes.red && Clubes.CLUBES.some(c => c.id === data.clubes.red)) {
                room.config.clubes.red = data.clubes.red;
            }
            if (data.clubes.blue && Clubes.CLUBES.some(c => c.id === data.clubes.blue)) {
                room.config.clubes.blue = data.clubes.blue;
            }
        }
        const puedeCambiarMapa = !room.partido || !!room.partido.practica;
        if (puedeCambiarMapa) {
            const mapaAnteriorId = room.config.mapaId;
            const mapaValido = data.mapaId && (
                ESTADIOS_CLUBES.some(m => m.id === data.mapaId) ||
                ESTADIOS_ESPECIALES.some(m => m.id === data.mapaId) ||
                MAPAS_BASE.some(m => m.id === data.mapaId) ||
                CATALOGO_HBS.some(m => m.id === data.mapaId) ||
                (room.mapasCustom && room.mapasCustom.some(m => m.id === data.mapaId))
            );
            if (mapaValido) {
                room.config.mapaId = data.mapaId;
                room.recomendaciones = (room.recomendaciones || []).filter(r => r.mapaId !== data.mapaId);
                if (data.mapaId !== mapaAnteriorId && !data.tamano) {
                    if (esMapaHbsId(data.mapaId, room)) {
                        room.config.tamano = 'original';
                    } else if (room.config.tamano === 'original') {
                        room.config.tamano = '5v5';
                    }
                }
            }
            if (data.modo && MODOS_VALIDOS.some(m => m.id === data.modo)) room.config.modo = data.modo;
            if (data.tamano && TAMANOS_VALIDOS.some(t => t.id === data.tamano)) {
                if (data.tamano === 'original' && !esMapaHbsId(room.config.mapaId, room)) {
                    room.config.tamano = '5v5';
                } else {
                    room.config.tamano = data.tamano;
                }
            }
            if (TIEMPOS_VALIDOS.includes(Number(data.tiempoMin))) room.config.tiempoMin = Number(data.tiempoMin);
            if (GOLES_VALIDOS.includes(Number(data.goles))) room.config.goles = Number(data.goles);
            if (Array.isArray(data.potenciadoresActivos)) {
                room.config.potenciadoresActivos = data.potenciadoresActivos.filter(p => POTENCIADORES_VALIDOS.includes(p));
            }
            if (data.potenciadoresModo && MODOS_POTENCIADORES_VALIDOS.includes(data.potenciadoresModo)) {
                room.config.potenciadoresModo = data.potenciadoresModo;
                room.config.powerUps = data.potenciadoresModo !== 'desactivado';
            } else if (data.powerUps !== undefined) {
                room.config.powerUps = !!data.powerUps;
                room.config.potenciadoresModo = room.config.powerUps ? 'aleatorio' : 'desactivado';
            }
            if (data.combinarPoderes !== undefined) room.config.combinarPoderes = !!data.combinarPoderes;
            if (data.tiroPotente !== undefined) room.config.tiroPotente = !!data.tiroPotente;
            if (data.tiroEfecto !== undefined) room.config.tiroEfecto = !!data.tiroEfecto;
            if (
                data.efectoIntensidad !== undefined ||
                data.potenciaFuerza !== undefined ||
                data.potenciaVelocidadCarga !== undefined
            ) {
                const norm = ReglasEspeciales.normalizarAjustesTiro({
                    efectoIntensidad: data.efectoIntensidad !== undefined ? data.efectoIntensidad : room.config.efectoIntensidad,
                    potenciaFuerza: data.potenciaFuerza !== undefined ? data.potenciaFuerza : room.config.potenciaFuerza,
                    potenciaVelocidadCarga: data.potenciaVelocidadCarga !== undefined ? data.potenciaVelocidadCarga : room.config.potenciaVelocidadCarga
                });
                room.config.efectoIntensidad = norm.efectoIntensidad;
                room.config.potenciaFuerza = norm.potenciaFuerza;
                room.config.potenciaVelocidadCarga = norm.potenciaVelocidadCarga;
            }
            room.mapa = construirMapa(room.config.mapaId, room.config.modo, room.config.tamano, room);
        }
        emitirEstadoSala(room);
        emitirListaSalas();
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:recomendarMapa', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        const ahora = Date.now();
        if (ahora - (jugador.ultimaRecomendacionAt || 0) < 2000) {
            return typeof cb === 'function' && cb({ error: 'Esperá un momento antes de recomendar otro estadio.' });
        }
        const mapaId = String(data && data.mapaId || '').trim();
        const candidato = ESTADIOS_CLUBES.find(m => m.id === mapaId)
            || ESTADIOS_ESPECIALES.find(m => m.id === mapaId)
            || MAPAS_BASE.find(m => m.id === mapaId)
            || CATALOGO_HBS.find(m => m.id === mapaId)
            || (room.mapasCustom && room.mapasCustom.find(m => m.id === mapaId));
        if (!candidato) {
            return typeof cb === 'function' && cb({ error: 'Ese estadio no existe.' });
        }
        jugador.ultimaRecomendacionAt = ahora;
        const rec = {
            id: crypto.randomBytes(4).toString('hex'),
            deId: jugador.id,
            deNombre: jugador.nombre,
            mapaId: candidato.id,
            mapaNombre: candidato.name,
            at: ahora
        };
        if (!Array.isArray(room.recomendaciones)) room.recomendaciones = [];
        room.recomendaciones = room.recomendaciones.filter(r => !(r.deId === jugador.id && r.mapaId === candidato.id));
        room.recomendaciones.push(rec);
        while (room.recomendaciones.length > 15) room.recomendaciones.shift();

        io.to(room.id).emit('sala:recomendacionMapa', {
            recomendacion: rec,
            recomendaciones: room.recomendaciones
        });
        emitirMensajeSistema(room, `${jugador.nombre} recomendó el estadio "${candidato.name}".`);
        emitirEstadoSala(room);
        if (typeof cb === 'function') cb({ ok: true, recomendacion: rec, recomendaciones: room.recomendaciones });
    });

    socket.on('sala:importarHbs', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx || !ctx.jugador.admin) return typeof cb === 'function' && cb({ error: 'Solo el admin puede importar mapas.' });
        const { room, jugador } = ctx;
        if (room.partido && !room.partido.practica) return typeof cb === 'function' && cb({ error: 'Detené el partido para importar un mapa.' });

        let rawHbs;
        try {
            if (typeof data.texto === 'string') {
                rawHbs = FisicaHbs.parseHbsTexto(data.texto);
            } else if (data.hbs && typeof data.hbs === 'object' && !Array.isArray(data.hbs)) {
                rawHbs = FisicaHbs.parseHbsTexto(JSON.stringify(data.hbs));
            } else {
                throw new Error('No se recibió ningún mapa .hbs.');
            }
        } catch (err) {
            return typeof cb === 'function' && cb({ error: err.message || 'Mapa .hbs inválido.' });
        }

        const nombreArchivo = String(data.nombreArchivo || '').replace(/\.(hbs|json|txt)$/i, '').trim();
        const nombreCustom = String(rawHbs.name || nombreArchivo || 'Mapa importado').trim().slice(0, 48);
        const nuevoMapa = FisicaHbs.normalizarHbs(rawHbs, {
            id: `custom_${crypto.randomBytes(4).toString('hex')}`,
            name: nombreCustom,
            category: 'Importados',
            imported: true
        });

        if (!Array.isArray(room.mapasCustom)) room.mapasCustom = [];
        while (room.mapasCustom.length >= MAX_CUSTOM_MAPAS_SALA) {
            room.mapasCustom.shift();
        }
        room.mapasCustom.push(nuevoMapa);
        room.config.mapaId = nuevoMapa.id;
        room.config.tamano = 'original';
        room.mapa = construirMapa(nuevoMapa.id, room.config.modo, 'original', room);
        room.recomendaciones = (room.recomendaciones || []).filter(r => r.mapaId !== nuevoMapa.id);

        io.to(room.id).emit('sala:mapasCustom', room.mapasCustom);
        emitirMensajeSistema(room, `${jugador.nombre} importó el mapa "${nuevoMapa.name}".`);
        emitirEstadoSala(room);
        emitirListaSalas();
        if (typeof cb === 'function') cb({ ok: true, mapa: nuevoMapa });
    });

    socket.on('sala:mezclar', (_data, cb) => {
        const ctx = obtenerContexto();
        if (!ctx || !ctx.jugador.admin) return typeof cb === 'function' && cb({ error: 'Solo el admin puede mezclar equipos.' });
        if (ctx.room.partido) return typeof cb === 'function' && cb({ error: 'Detené el partido para mezclar.' });
        const pool = ctx.room.jugadores.slice().sort(() => Math.random() - 0.5);
        const maxPorEquipo = ctx.room.maxJugadores > 0 ? Math.floor(ctx.room.maxJugadores / 2) : Infinity;
        let rojos = 0;
        let azules = 0;
        pool.forEach(j => {
            if (rojos <= azules && rojos < maxPorEquipo) {
                j.equipo = 'red';
                rojos += 1;
            } else if (azules < maxPorEquipo) {
                j.equipo = 'blue';
                azules += 1;
            } else {
                j.equipo = null;
            }
        });
        asegurarFormacionesSala(ctx.room, true);
        emitirMensajeSistema(ctx.room, 'Equipos mezclados al azar.');
        emitirEstadoSala(ctx.room);
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:chat', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const texto = String(data.texto || '').trim().slice(0, 140);
        if (!texto) return typeof cb === 'function' && cb({ ok: true });
        io.to(ctx.room.id).emit('sala:chat', {
            sistema: false,
            deId: ctx.jugador.id,
            de: ctx.jugador.nombre,
            equipo: ctx.jugador.equipo,
            admin: ctx.jugador.admin,
            texto
        });
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('sala:escribiendo', (data = {}) => {
        const ctx = obtenerContexto();
        if (!ctx) return;
        ctx.jugador.escribiendo = !!data.si;
        emitirEstadoSala(ctx.room);
    });

    // ========================= //
    // SEÑALIZACIÓN P2P Y HOST   //
    // ========================= //

    socket.on('rtc:signal', (data = {}) => {
        const ctx = obtenerContexto();
        if (!ctx || !data || !data.to || !data.signal) return;
        const destino = ctx.room.jugadores.find(
            j => j.id === String(data.to) && !j.desconectado && j.socketId
        );
        if (!destino) return;
        const targetSock = io.sockets.sockets.get(destino.socketId);
        if (targetSock) {
            targetSock.emit('rtc:signal', {
                from: ctx.jugador.id,
                signal: data.signal
            });
        }
    });

    socket.on('p2p:relay', (data = {}) => {
        const ctx = obtenerContexto();
        if (!ctx || !data || !data.to || !data.pkt) return;
        const destino = ctx.room.jugadores.find(
            j => j.id === String(data.to) && !j.desconectado && j.socketId
        );
        if (!destino) return;
        const targetSock = io.sockets.sockets.get(destino.socketId);
        if (targetSock) {
            targetSock.emit('p2p:relay', {
                from: ctx.jugador.id,
                ch: data.ch === 'game' ? 'game' : 'ctrl',
                pkt: data.pkt
            });
        }
    });

    socket.on('host:sincronizarPartido', (data = {}, cb) => {
        const ctx = obtenerContexto();
        if (!ctx) return typeof cb === 'function' && cb({ error: 'No estás en ninguna sala.' });
        const { room, jugador } = ctx;
        if (jugador.id !== room.hostId) {
            return typeof cb === 'function' && cb({ error: 'Solo el host de la sala puede sincronizar el partido.' });
        }

        const estabaEnJuego = !!room.partido;
        if (data.partido === null) {
            room.partido = null;
        } else if (data.partido && typeof data.partido === 'object') {
            room.partido = {
                pausado: !!data.partido.pausado,
                practica: !!data.partido.practica,
                practicaParticipantes: Array.isArray(data.partido.practicaParticipantes)
                    ? data.partido.practicaParticipantes.map(id => String(id))
                    : [],
                fase: String(data.partido.fase || 'SAQUE'),
                marcador: {
                    red: Number(data.partido.marcador && data.partido.marcador.red) || 0,
                    blue: Number(data.partido.marcador && data.partido.marcador.blue) || 0
                },
                goles: Array.isArray(data.partido.goles) ? data.partido.goles.slice(0, 50) : [],
                puntuacion: (data.partido.puntuacion && typeof data.partido.puntuacion === 'object') ? data.partido.puntuacion : null
            };
        }

        if (data.ultimoResultado !== undefined) {
            if (data.ultimoResultado === null) {
                room.ultimoResultado = null;
            } else if (typeof data.ultimoResultado === 'object') {
                room.ultimoResultado = data.ultimoResultado;
            }
        }

        emitirEstadoSala(room);
        if (estabaEnJuego !== !!room.partido) {
            emitirListaSalas();
        }
        if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('disconnect', () => {
        const ctx = obtenerContexto();
        if (!ctx) return;
        const { room, jugador } = ctx;
        socketToRoom.delete(socket.id);
        jugador.desconectado = Date.now();
        jugador.escribiendo = false;
        asegurarAdmin(room);
        asegurarLideresSala(room);
        emitirEstadoSala(room);
    });
});

server.listen(PORT, HOST, () => {
    console.log(`La Chaula servidor escuchando en http://${HOST}:${PORT}`);
});
