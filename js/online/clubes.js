/**
 * clubes.js
 *
 * Catálogo compartido (servidor + navegador) de:
 * 1. Clubes de fútbol (incluyendo Nueva Chicago y clubes internacionales)
 *    con sus escudos SVG y diseños de camiseta para dibujar en cancha.
 * 2. Estadios famosos de clubes para la ruleta exclusiva de la izquierda.
 * 3. Escalas de tamaño de estadio según cantidad de jugadores (1v1 a 11v11).
 */
(function (global) {
    const TAMANOS_JUGADORES = [
        { id: '1v1', etiqueta: '1', nombre: '1 vs 1', metros: '18×9m', largoM: 18, anchoM: 9, factor: 0.72, factorX: 0.72, aspecto: 2.0, factorGoal: 0.84, maxSugerido: 2 },
        { id: '2v2', etiqueta: '2', nombre: '2 vs 2', metros: '24×12m', largoM: 24, anchoM: 12, factor: 0.88, factorX: 0.88, aspecto: 2.0, factorGoal: 0.92, maxSugerido: 4 },
        { id: '3v3', etiqueta: '3', nombre: '3 vs 3', metros: '28×14m', largoM: 28, anchoM: 14, factor: 1.0, factorX: 1.0, aspecto: null, factorGoal: 1.0, maxSugerido: 6 },
        { id: '4v4', etiqueta: '4', nombre: '4 vs 4', metros: '34×17m', largoM: 34, anchoM: 17, factor: 1.25, factorX: 1.22, aspecto: 2.0, factorGoal: 1.16, maxSugerido: 8 },
        { id: '5v5', etiqueta: '5', nombre: '5 vs 5', metros: '40×20m', largoM: 40, anchoM: 20, factor: 1.51, factorX: 1.45, aspecto: 2.0, factorGoal: 1.32, maxSugerido: 10 },
        { id: '6v6', etiqueta: '6', nombre: '6 vs 6', metros: '48×24m', largoM: 48, anchoM: 24, factor: 1.80, factorX: 1.74, aspecto: 1.98, factorGoal: 1.52, maxSugerido: 12 },
        { id: '7v7', etiqueta: '7', nombre: '7 vs 7', metros: '56×29m', largoM: 56, anchoM: 29, factor: 2.08, factorX: 2.02, aspecto: 1.96, factorGoal: 1.72, maxSugerido: 14 },
        { id: '8v8', etiqueta: '8', nombre: '8 vs 8', metros: '65×34m', largoM: 65, anchoM: 34, factor: 2.42, factorX: 2.35, aspecto: 1.94, factorGoal: 1.92, maxSugerido: 16 },
        { id: '9v9', etiqueta: '9', nombre: '9 vs 9', metros: '78×41m', largoM: 78, anchoM: 41, factor: 2.90, factorX: 2.82, aspecto: 1.92, factorGoal: 2.18, maxSugerido: 18 },
        { id: '10v10', etiqueta: '10', nombre: '10 vs 10', metros: '92×48m', largoM: 92, anchoM: 48, factor: 3.42, factorX: 3.32, aspecto: 1.91, factorGoal: 2.44, maxSugerido: 20 },
        { id: '11v11', etiqueta: '11', nombre: '11 vs 11', metros: '105×55m', largoM: 105, anchoM: 55, factor: 3.92, factorX: 3.81, aspecto: 1.91, factorGoal: 2.70, maxSugerido: 22 }
    ];

    const CAMISETA_PRACTICA = {
        id: 'practica',
        nombre: 'Práctica (Blanca)',
        sigla: 'PRAC',
        liga: 'Práctica',
        primario: '#ffffff',
        secundario: '#e2e8f0',
        acento: '#0f172a',
        texto: '#0f172a',
        patron: 'solida'
    };

    const CLUBES = [
        {
            id: 'boca',
            nombre: 'Boca Juniors',
            sigla: 'BOC',
            liga: 'Argentina',
            primario: '#0f2c67',
            secundario: '#facc15',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'franja-horizontal'
        },
        {
            id: 'river',
            nombre: 'River Plate',
            sigla: 'RIV',
            liga: 'Argentina',
            primario: '#f8fafc',
            secundario: '#dc2626',
            acento: '#111827',
            texto: '#111827',
            patron: 'banda-diagonal'
        },
        {
            id: 'chicago',
            nombre: 'Nueva Chicago',
            sigla: 'CHI',
            liga: 'Argentina',
            primario: '#15803d',
            secundario: '#111827',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'racing',
            nombre: 'Racing Club',
            sigla: 'RAC',
            liga: 'Argentina',
            primario: '#38bdf8',
            secundario: '#f8fafc',
            acento: '#0c4a6e',
            texto: '#0f172a',
            patron: 'bastones'
        },
        {
            id: 'independiente',
            nombre: 'Independiente',
            sigla: 'CAI',
            liga: 'Argentina',
            primario: '#dc2626',
            secundario: '#ffffff',
            acento: '#991b1b',
            texto: '#ffffff',
            patron: 'solida'
        },
        {
            id: 'sanlorenzo',
            nombre: 'San Lorenzo',
            sigla: 'SLO',
            liga: 'Argentina',
            primario: '#1d4ed8',
            secundario: '#dc2626',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'estudiantes',
            nombre: 'Estudiantes LP',
            sigla: 'EDLP',
            liga: 'Argentina',
            primario: '#dc2626',
            secundario: '#f8fafc',
            acento: '#111827',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'velez',
            nombre: 'Vélez Sarsfield',
            sigla: 'VEL',
            liga: 'Argentina',
            primario: '#f8fafc',
            secundario: '#1d4ed8',
            acento: '#1e3a8a',
            texto: '#0f172a',
            patron: 'cuello'
        },
        {
            id: 'huracan',
            nombre: 'Huracán',
            sigla: 'HUR',
            liga: 'Argentina',
            primario: '#f8fafc',
            secundario: '#dc2626',
            acento: '#dc2626',
            texto: '#111827',
            patron: 'cuello'
        },
        {
            id: 'rosariocentral',
            nombre: 'Rosario Central',
            sigla: 'CARC',
            liga: 'Argentina',
            primario: '#1e3a8a',
            secundario: '#facc15',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'newells',
            nombre: 'Newell\'s Old Boys',
            sigla: 'NOB',
            liga: 'Argentina',
            primario: '#dc2626',
            secundario: '#111827',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'franja-vertical'
        },
        {
            id: 'talleres',
            nombre: 'Talleres (Cba)',
            sigla: 'CAT',
            liga: 'Argentina',
            primario: '#1e3a8a',
            secundario: '#f8fafc',
            acento: '#60a5fa',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'lanus',
            nombre: 'Lanús',
            sigla: 'LAN',
            liga: 'Argentina',
            primario: '#7f1d1d',
            secundario: '#f8fafc',
            acento: '#facc15',
            texto: '#ffffff',
            patron: 'solida'
        },
        {
            id: 'argentinos',
            nombre: 'Argentinos Jrs',
            sigla: 'AAAJ',
            liga: 'Argentina',
            primario: '#dc2626',
            secundario: '#f8fafc',
            acento: '#111827',
            texto: '#ffffff',
            patron: 'banda-diagonal'
        },
        {
            id: 'belgrano',
            nombre: 'Belgrano (Cba)',
            sigla: 'CAB',
            liga: 'Argentina',
            primario: '#38bdf8',
            secundario: '#0f172a',
            acento: '#ffffff',
            texto: '#0f172a',
            patron: 'solida'
        },
        {
            id: 'gimnasia',
            nombre: 'Gimnasia LP',
            sigla: 'GELP',
            liga: 'Argentina',
            primario: '#f8fafc',
            secundario: '#1e3a8a',
            acento: '#1e3a8a',
            texto: '#0f172a',
            patron: 'franja-horizontal'
        },
        {
            id: 'banfield',
            nombre: 'Banfield',
            sigla: 'BAN',
            liga: 'Argentina',
            primario: '#16a34a',
            secundario: '#f8fafc',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'banda-diagonal'
        },
        {
            id: 'defensa',
            nombre: 'Defensa y Justicia',
            sigla: 'DYJ',
            liga: 'Argentina',
            primario: '#facc15',
            secundario: '#15803d',
            acento: '#111827',
            texto: '#0f172a',
            patron: 'cuello'
        },
        {
            id: 'argentina',
            nombre: 'Argentina',
            sigla: 'ARG',
            liga: 'Selecciones',
            primario: '#38bdf8',
            secundario: '#ffffff',
            acento: '#facc15',
            texto: '#0f172a',
            patron: 'bastones'
        },
        {
            id: 'brasil',
            nombre: 'Brasil',
            sigla: 'BRA',
            liga: 'Selecciones',
            primario: '#facc15',
            secundario: '#16a34a',
            acento: '#1d4ed8',
            texto: '#0f172a',
            patron: 'cuello'
        },
        {
            id: 'uruguay',
            nombre: 'Uruguay',
            sigla: 'URU',
            liga: 'Selecciones',
            primario: '#38bdf8',
            secundario: '#111827',
            acento: '#facc15',
            texto: '#0f172a',
            patron: 'cuello'
        },
        {
            id: 'colombia',
            nombre: 'Colombia',
            sigla: 'COL',
            liga: 'Selecciones',
            primario: '#facc15',
            secundario: '#1e3a8a',
            acento: '#dc2626',
            texto: '#0f172a',
            patron: 'franja-horizontal'
        },
        {
            id: 'chile',
            nombre: 'Chile',
            sigla: 'CHL',
            liga: 'Selecciones',
            primario: '#dc2626',
            secundario: '#1d4ed8',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'cuello'
        },
        {
            id: 'ecuador',
            nombre: 'Ecuador',
            sigla: 'ECU',
            liga: 'Selecciones',
            primario: '#facc15',
            secundario: '#1e3a8a',
            acento: '#dc2626',
            texto: '#0f172a',
            patron: 'banda-diagonal'
        },
        {
            id: 'mexico',
            nombre: 'México',
            sigla: 'MEX',
            liga: 'Selecciones',
            primario: '#15803d',
            secundario: '#dc2626',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'cuello'
        },
        {
            id: 'espana',
            nombre: 'España',
            sigla: 'ESP',
            liga: 'Selecciones',
            primario: '#dc2626',
            secundario: '#facc15',
            acento: '#1e3a8a',
            texto: '#ffffff',
            patron: 'cuello'
        },
        {
            id: 'francia',
            nombre: 'Francia',
            sigla: 'FRA',
            liga: 'Selecciones',
            primario: '#1e3a8a',
            secundario: '#dc2626',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'cuello'
        },
        {
            id: 'alemania',
            nombre: 'Alemania',
            sigla: 'GER',
            liga: 'Selecciones',
            primario: '#f8fafc',
            secundario: '#111827',
            acento: '#eab308',
            texto: '#111827',
            patron: 'franja-horizontal'
        },
        {
            id: 'inglaterra',
            nombre: 'Inglaterra',
            sigla: 'ENG',
            liga: 'Selecciones',
            primario: '#f8fafc',
            secundario: '#dc2626',
            acento: '#1e3a8a',
            texto: '#0f172a',
            patron: 'cuello'
        },
        {
            id: 'portugal',
            nombre: 'Portugal',
            sigla: 'POR',
            liga: 'Selecciones',
            primario: '#b91c1c',
            secundario: '#15803d',
            acento: '#facc15',
            texto: '#ffffff',
            patron: 'banda-diagonal'
        },
        {
            id: 'italia',
            nombre: 'Italia',
            sigla: 'ITA',
            liga: 'Selecciones',
            primario: '#1d4ed8',
            secundario: '#ffffff',
            acento: '#16a34a',
            texto: '#ffffff',
            patron: 'cuello'
        },
        {
            id: 'paisesbajos',
            nombre: 'Países Bajos',
            sigla: 'NED',
            liga: 'Selecciones',
            primario: '#ea580c',
            secundario: '#111827',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'solida'
        },
        {
            id: 'realmadrid',
            nombre: 'Real Madrid',
            sigla: 'RMA',
            liga: 'Europa',
            primario: '#f8fafc',
            secundario: '#eab308',
            acento: '#1e3a8a',
            texto: '#1e293b',
            patron: 'cuello'
        },
        {
            id: 'barcelona',
            nombre: 'FC Barcelona',
            sigla: 'FCB',
            liga: 'Europa',
            primario: '#1e40af',
            secundario: '#b91c1c',
            acento: '#facc15',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'manutd',
            nombre: 'Manchester Utd',
            sigla: 'MUN',
            liga: 'Europa',
            primario: '#dc2626',
            secundario: '#111827',
            acento: '#facc15',
            texto: '#ffffff',
            patron: 'cuello'
        },
        {
            id: 'mancity',
            nombre: 'Manchester City',
            sigla: 'MCI',
            liga: 'Europa',
            primario: '#67e8f9',
            secundario: '#0f172a',
            acento: '#ffffff',
            texto: '#0f172a',
            patron: 'solida'
        },
        {
            id: 'liverpool',
            nombre: 'Liverpool',
            sigla: 'LIV',
            liga: 'Europa',
            primario: '#b91c1c',
            secundario: '#f8fafc',
            acento: '#facc15',
            texto: '#ffffff',
            patron: 'solida'
        },
        {
            id: 'psg',
            nombre: 'Paris SG',
            sigla: 'PSG',
            liga: 'Europa',
            primario: '#0f172a',
            secundario: '#dc2626',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'franja-vertical'
        },
        {
            id: 'bayern',
            nombre: 'Bayern Múnich',
            sigla: 'BAY',
            liga: 'Europa',
            primario: '#dc2626',
            secundario: '#ffffff',
            acento: '#1d4ed8',
            texto: '#ffffff',
            patron: 'solida'
        },
        {
            id: 'acmilan',
            nombre: 'AC Milan',
            sigla: 'MIL',
            liga: 'Europa',
            primario: '#dc2626',
            secundario: '#111827',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'inter',
            nombre: 'Inter de Milán',
            sigla: 'INT',
            liga: 'Europa',
            primario: '#1d4ed8',
            secundario: '#0f172a',
            acento: '#facc15',
            texto: '#ffffff',
            patron: 'bastones'
        },
        {
            id: 'juventus',
            nombre: 'Juventus',
            sigla: 'JUV',
            liga: 'Europa',
            primario: '#f8fafc',
            secundario: '#111827',
            acento: '#eab308',
            texto: '#0f172a',
            patron: 'bastones'
        },
        {
            id: 'flamengo',
            nombre: 'Flamengo',
            sigla: 'FLA',
            liga: 'Sudamérica',
            primario: '#dc2626',
            secundario: '#111827',
            acento: '#ffffff',
            texto: '#ffffff',
            patron: 'aros-horizontales'
        },
        {
            id: 'palmeiras',
            nombre: 'Palmeiras',
            sigla: 'PAL',
            liga: 'Sudamérica',
            primario: '#15803d',
            secundario: '#ffffff',
            acento: '#facc15',
            texto: '#ffffff',
            patron: 'cuello'
        }
    ];

    const ESTADIOS_CLUBES = [
        {
            id: 'estadio_bombonera',
            name: 'La Bombonera',
            club: 'Boca Juniors',
            clubId: 'boca',
            estadioEstilo: 'bombonera',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#4e773b',
            fieldColor: '#568142',
            lineColor: '#ffffff',
            goalBg: 'rgba(15, 44, 103, 0.38)',
            width: 1036,
            height: 590,
            margenX: 128,
            margenY: 100,
            escala: 1.24,
            goalHeight: 140
        },
        {
            id: 'estadio_mataderos',
            name: 'República de Mataderos',
            club: 'Nueva Chicago',
            clubId: 'chicago',
            estadioEstilo: 'mataderos',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#4a7337',
            fieldColor: '#527c3e',
            lineColor: '#ffffff',
            goalBg: 'rgba(17, 24, 39, 0.38)',
            width: 1036,
            height: 590,
            margenX: 128,
            margenY: 100,
            escala: 1.24,
            goalHeight: 140
        },
        {
            id: 'estadio_monumental',
            name: 'Mâs Monumental',
            club: 'River Plate',
            clubId: 'river',
            estadioEstilo: 'monumental',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#4f783d',
            fieldColor: '#578344',
            lineColor: '#ffffff',
            goalBg: 'rgba(153, 27, 27, 0.34)',
            width: 1380,
            height: 760,
            margenX: 300,
            margenY: 185,
            escala: 1.24,
            goalHeight: 140
        },
        {
            id: 'estadio_bernabeu',
            name: 'Santiago Bernabéu',
            club: 'Real Madrid',
            clubId: 'realmadrid',
            estadioEstilo: 'bernabeu',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#4c793c',
            fieldColor: '#538443',
            lineColor: '#ffffff',
            goalBg: 'rgba(30, 58, 138, 0.34)',
            width: 1036,
            height: 590,
            margenX: 128,
            margenY: 100,
            escala: 1.24,
            goalHeight: 140
        },
        {
            id: 'estadio_campnou',
            name: 'Camp Nou',
            club: 'FC Barcelona',
            clubId: 'barcelona',
            estadioEstilo: 'campnou',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#4d7a3d',
            fieldColor: '#558644',
            lineColor: '#ffffff',
            goalBg: 'rgba(127, 29, 29, 0.34)',
            width: 1036,
            height: 590,
            margenX: 128,
            margenY: 100,
            escala: 1.24,
            goalHeight: 140
        },
        {
            id: 'estadio_oldtrafford',
            name: 'Old Trafford',
            club: 'Manchester Utd',
            clubId: 'manutd',
            estadioEstilo: 'oldtrafford',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#497639',
            fieldColor: '#50803f',
            lineColor: '#ffffff',
            goalBg: 'rgba(127, 29, 29, 0.34)',
            width: 1036,
            height: 590,
            margenX: 128,
            margenY: 100,
            escala: 1.24,
            goalHeight: 140
        },
        {
            id: 'estadio_maracana',
            name: 'Maracaná',
            club: 'Flamengo / Brasil',
            clubId: 'flamengo',
            estadioEstilo: 'maracana',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#517e3f',
            fieldColor: '#588945',
            lineColor: '#ffffff',
            goalBg: 'rgba(20, 83, 45, 0.34)',
            width: 1380,
            height: 760,
            margenX: 300,
            margenY: 185,
            escala: 1.24,
            goalHeight: 140
        },
        {
            id: 'estadio_sansiro',
            name: 'San Siro',
            club: 'AC Milan / Inter',
            clubId: 'acmilan',
            estadioEstilo: 'sansiro',
            category: 'Clubes',
            theme: 'haxball',
            bg: '#4a763a',
            fieldColor: '#518140',
            lineColor: '#ffffff',
            goalBg: 'rgba(17, 24, 39, 0.36)',
            width: 1036,
            height: 590,
            margenX: 128,
            margenY: 100,
            escala: 1.24,
            goalHeight: 140
        }
    ];

    const CLUBES_CON_ESCUDO = CLUBES.map(club => ({
        ...club,
        escudo: `/img/escudos/${club.id}.png`
    }));

    function obtenerClub(id) {
        return CLUBES_CON_ESCUDO.find(c => c.id === id) || CLUBES_CON_ESCUDO[0];
    }

    function obtenerEscudoUrl(club) {
        const c = typeof club === 'string' ? obtenerClub(club) : (club || CLUBES_CON_ESCUDO[0]);
        return (c && c.escudo) || crearEscudoSvgDataUrl(c);
    }

    function obtenerTamanoJugadores(id) {
        return TAMANOS_JUGADORES.find(t => t.id === id)
            || TAMANOS_JUGADORES.find(t => t.id === '5v5')
            || TAMANOS_JUGADORES[4];
    }

    function calcularEscalaMapa(base, tamanoObj) {
        const tam = tamanoObj || obtenerTamanoJugadores('5v5');
        const factor = Number(tam.factor) || 1;
        const baseWidth = Number(base && base.width) || 840;
        const baseHeight = Number(base && base.height) || 400;
        const baseEscala = Number.isFinite(base && base.escala) && base.escala > 0
            ? base.escala
            : Math.min(1.65, Math.max(1, Math.sqrt((baseWidth * baseHeight) / (840 * 400))));
        return Number((baseEscala * Math.min(1.32, Math.max(0.92, 0.86 + factor * 0.14))).toFixed(3));
    }

    function calcularDimensionesMapa(base, tamanoObj) {
        const tam = tamanoObj || obtenerTamanoJugadores('5v5');
        const fx = Number(tam.factorX || tam.factor) || 1;
        const baseWidth = Number(base && base.width) || 840;
        const baseHeight = Number(base && base.height) || 400;
        const baseMargenX = Number.isFinite(base && base.margenX) ? base.margenX : 80;
        const baseMargenY = Number.isFinite(base && base.margenY) ? base.margenY : 40;
        const baseFieldW = Math.max(120, baseWidth - baseMargenX * 2);
        const baseFieldH = Math.max(80, baseHeight - baseMargenY * 2);
        const baseRatio = baseFieldW / baseFieldH;

        const fieldW = Math.round(baseFieldW * fx);
        const fieldH = (tam.aspecto && baseRatio < 2.5)
            ? Math.round(fieldW / tam.aspecto)
            : Math.round(baseFieldH * fx);
        const fy = fieldH / baseFieldH;

        const factorGoal = Number(tam.factorGoal || tam.factor) || 1;
        const goalHeight = Math.min(
            Math.round(fieldH * 0.65),
            Math.round((Number(base && base.goalHeight) || 120) * factorGoal)
        );
        const escala = calcularEscalaMapa(base, tam);

        const esOvalo = Boolean(base && (base.estadioEstilo === 'monumental' || base.estadioEstilo === 'maracana'));
        let margenX;
        let margenY;
        if (tam.id === '3v3') {
            margenX = baseMargenX;
            margenY = baseMargenY;
        } else if (esOvalo) {
            const ratioOvalo = 1.82;
            const apron = 14 * escala;
            const prof = (Number.isFinite(base && base.profundidadArco) ? base.profundidadArco : 45) * escala;
            const hw = fieldW / 2 + apron + 10 * escala;
            const hh = fieldH / 2 + apron + 8 * escala;
            const gw = fieldW / 2 + prof + 8 * escala;
            const gh = goalHeight / 2 + 8 * escala;
            const rxIn = Math.max(Math.hypot(hw, hh * ratioOvalo), Math.hypot(gw, gh * ratioOvalo)) * 1.03;
            const ryIn = rxIn / ratioOvalo;
            const standY = Math.max(54 * escala, Math.round(78 * Math.sqrt(fx * fy) * 0.55));
            const standX = Math.round(standY * ratioOvalo);
            const totalW = Math.round((rxIn + standX + 10 * escala) * 2);
            const totalH = Math.round((ryIn + standY + 8 * escala) * 2);
            margenX = Math.round((totalW - fieldW) / 2);
            margenY = Math.round((totalH - fieldH) / 2);
        } else {
            const margenScale = Math.max(0.75, Math.min(2.1, 0.72 + Math.sqrt(fx * fy) * 0.30));
            margenX = Math.round(baseMargenX * margenScale);
            margenY = Math.round(baseMargenY * margenScale);
        }

        return {
            width: fieldW + margenX * 2,
            height: fieldH + margenY * 2,
            fieldW,
            fieldH,
            margenX,
            margenY,
            goalHeight,
            escala,
            fx,
            fy
        };
    }

    function crearEscudoSvgDataUrl(club) {
        const c = typeof club === 'string' ? obtenerClub(club) : (club || CLUBES[0]);
        let interior = `<rect x="0" y="0" width="64" height="72" fill="${c.primario}" />`;
        if (c.patron === 'bastones') {
            interior += `<rect x="12" y="0" width="12" height="72" fill="${c.secundario}" />`
                + `<rect x="38" y="0" width="12" height="72" fill="${c.secundario}" />`;
        } else if (c.patron === 'franja-horizontal') {
            interior += `<rect x="0" y="25" width="64" height="22" fill="${c.secundario}" />`;
        } else if (c.patron === 'banda-diagonal') {
            interior += `<polygon points="-10,60 54,-10 74,10 10,80" fill="${c.secundario}" />`;
        } else if (c.patron === 'franja-vertical') {
            interior += `<rect x="22" y="0" width="20" height="72" fill="${c.secundario}" />`;
        } else if (c.patron === 'aros-horizontales') {
            interior += `<rect x="0" y="14" width="64" height="14" fill="${c.secundario}" />`
                + `<rect x="0" y="42" width="64" height="14" fill="${c.secundario}" />`;
        } else {
            interior += `<circle cx="32" cy="34" r="14" fill="${c.secundario}" opacity="0.28" />`;
        }

        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 72">`
            + `<defs><clipPath id="shield"><path d="M8 6 L56 6 L56 36 C56 54 32 66 32 66 C32 66 8 54 8 36 Z"/></clipPath></defs>`
            + `<g clip-path="url(#shield)">${interior}</g>`
            + `<path d="M8 6 L56 6 L56 36 C56 54 32 66 32 66 C32 66 8 54 8 36 Z" fill="none" stroke="${c.acento}" stroke-width="4"/>`
            + `<rect x="13" y="26" width="38" height="18" rx="4" fill="rgba(2,6,23,0.78)" stroke="${c.acento}" stroke-width="1.5"/>`
            + `<text x="32" y="38.5" text-anchor="middle" font-family="Arial Black, sans-serif" font-size="11" font-weight="900" fill="#ffffff">${c.sigla}</text>`
            + `</svg>`;
        return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    }

    function parseHexRgb(hex) {
        const limpio = String(hex || '').trim().replace('#', '');
        if (/^[0-9a-f]{3}$/i.test(limpio)) {
            return {
                r: parseInt(limpio[0] + limpio[0], 16),
                g: parseInt(limpio[1] + limpio[1], 16),
                b: parseInt(limpio[2] + limpio[2], 16)
            };
        }
        if (/^[0-9a-f]{6}$/i.test(limpio)) {
            return {
                r: parseInt(limpio.slice(0, 2), 16),
                g: parseInt(limpio.slice(2, 4), 16),
                b: parseInt(limpio.slice(4, 6), 16)
            };
        }
        return { r: 248, g: 250, b: 252 };
    }

    function rgbAHex(r, g, b) {
        const clampByte = n => Math.max(0, Math.min(255, Math.round(n)));
        return '#' + [clampByte(r), clampByte(g), clampByte(b)]
            .map(n => n.toString(16).padStart(2, '0'))
            .join('');
    }

    function rgbAHsl(r, g, b) {
        const rn = r / 255;
        const gn = g / 255;
        const bn = b / 255;
        const max = Math.max(rn, gn, bn);
        const min = Math.min(rn, gn, bn);
        const l = (max + min) / 2;
        if (max === min) return { h: 0, s: 0, l };
        const d = max - min;
        const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        let h = 0;
        if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        return { h: h / 6, s, l };
    }

    function hslARgb(h, s, l) {
        if (s === 0) {
            const v = Math.round(l * 255);
            return { r: v, g: v, b: v };
        }
        const hue2rgb = (p, q, t) => {
            let tt = t;
            if (tt < 0) tt += 1;
            if (tt > 1) tt -= 1;
            if (tt < 1 / 6) return p + (q - p) * 6 * tt;
            if (tt < 1 / 2) return q;
            if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
            return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        return {
            r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
            g: Math.round(hue2rgb(p, q, h) * 255),
            b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
        };
    }

    function luminanciaRelativa(hex) {
        const { r, g, b } = parseHexRgb(hex);
        const canal = c => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
    }

    function distanciaColor(hexA, hexB) {
        const a = parseHexRgb(hexA);
        const b = parseHexRgb(hexB);
        return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
    }

    function ajustarLuminosidad(hex, objetivoL) {
        const { r, g, b } = parseHexRgb(hex);
        const { h, s } = rgbAHsl(r, g, b);
        const l = Math.max(0.08, Math.min(0.96, objetivoL));
        const sat = s < 0.08 ? s : Math.max(0.45, s);
        const nuevo = hslARgb(h, sat, l);
        return rgbAHex(nuevo.r, nuevo.g, nuevo.b);
    }

    function rgbaDeHex(hex, alpha = 1) {
        const { r, g, b } = parseHexRgb(hex);
        const a = Math.max(0, Math.min(1, Number(alpha)));
        return `rgba(${r}, ${g}, ${b}, ${a})`;
    }

    function resolverColoresEquipos(clubLocal, clubVisitante) {
        const local = typeof clubLocal === 'string' ? obtenerClub(clubLocal) : (clubLocal || obtenerClub('boca'));
        const visitante = typeof clubVisitante === 'string' ? obtenerClub(clubVisitante) : (clubVisitante || obtenerClub('river'));
        const baseRed = (local && local.primario) || '#0f2c67';
        const baseBlue = (visitante && visitante.primario) || '#f8fafc';

        const mismoClub = local && visitante && local.id === visitante.id;
        const similares = mismoClub || distanciaColor(baseRed, baseBlue) < 68;
        if (!similares) {
            return {
                red: baseRed,
                blue: baseBlue,
                mismoColor: false
            };
        }

        const rgb = parseHexRgb(baseRed);
        const hsl = rgbAHsl(rgb.r, rgb.g, rgb.b);
        let claro;
        let oscuro;
        if (hsl.l >= 0.80) {
            claro = '#ffffff';
            oscuro = '#64748b';
        } else if (hsl.l <= 0.25) {
            claro = ajustarLuminosidad(baseRed, Math.min(0.76, Math.max(0.56, hsl.l + 0.34)));
            oscuro = ajustarLuminosidad(baseBlue, Math.max(0.14, hsl.l - 0.06));
        } else {
            claro = ajustarLuminosidad(baseRed, Math.min(0.82, Math.max(0.64, hsl.l + 0.22)));
            oscuro = ajustarLuminosidad(baseBlue, Math.max(0.20, Math.min(0.40, hsl.l - 0.20)));
        }
        return {
            red: claro,
            blue: oscuro,
            mismoColor: true
        };
    }

    function colorTituloClub(colorBase) {
        const hex = String(colorBase || '#f8fafc').trim();
        const lum = luminanciaRelativa(hex);
        if (lum >= 0.22) return hex;
        const { r, g, b } = parseHexRgb(hex);
        const { s } = rgbAHsl(r, g, b);
        if (s < 0.12) return '#e2e8f0';
        return ajustarLuminosidad(hex, 0.64);
    }

    const ClubesLaChaula = {
        CLUBES: CLUBES_CON_ESCUDO,
        ESTADIOS_CLUBES,
        TAMANOS_JUGADORES,
        CAMISETA_PRACTICA,
        obtenerClub,
        obtenerEscudoUrl,
        obtenerTamanoJugadores,
        calcularEscalaMapa,
        calcularDimensionesMapa,
        crearEscudoSvgDataUrl,
        resolverColoresEquipos,
        colorTituloClub,
        luminanciaRelativa,
        rgbaDeHex
    };

    global.ClubesLaChaula = ClubesLaChaula;
    if (typeof module !== 'undefined' && module.exports) module.exports = ClubesLaChaula;
})(typeof globalThis !== 'undefined' ? globalThis : this);
