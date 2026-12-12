/**
 * estadios-arte.js
 *
 * Arte arquitectónico exterior, tribunas características y espectadores
 * para cada estadio de club de La Chaula (conservando el césped verde y
 * las líneas blancas clásicas en el campo de juego).
 *
 * Funciona tanto en Canvas 2D del navegador como en Node.js (lógica pura
 * determinista de paletas y espectadores para tests).
 */
(function (global) {
    const PALETAS_ESTADIO = {
        bombonera: {
            estilo: 'bombonera',
            forma: 'd-bowl',
            exteriorBg: '#2b2f36',
            cemento: '#3d424b',
            gradaColores: ['#0c2d6e', '#facc15', '#153e8f'],
            espectadores: ['#0f2c67', '#1d4ed8', '#facc15', '#fde047', '#f8fafc'],
            banderas: ['#0f2c67', '#facc15'],
            acento: '#facc15'
        },
        mataderos: {
            estilo: 'mataderos',
            forma: 'barrio',
            exteriorBg: '#25292e',
            cemento: '#4b525c',
            gradaColores: ['#14532d', '#111827', '#166534'],
            espectadores: ['#15803d', '#22c55e', '#111827', '#f8fafc', '#0f172a'],
            banderas: ['#15803d', '#111827'],
            acento: '#22c55e'
        },
        monumental: {
            estilo: 'monumental',
            forma: 'renovado-bowl',
            exteriorBg: '#1c2028',
            cemento: '#475569',
            gradaColores: ['#dc2626', '#f8fafc', '#334155'],
            espectadores: ['#dc2626', '#ef4444', '#f8fafc', '#ffffff', '#1e293b'],
            banderas: ['#dc2626', '#ffffff'],
            acento: '#ef4444'
        },
        bernabeu: {
            estilo: 'bernabeu',
            forma: 'modern-shell',
            exteriorBg: '#1b202b',
            cemento: '#64748b',
            gradaColores: ['#1e3a8a', '#1d4ed8', '#eab308'],
            espectadores: ['#ffffff', '#f8fafc', '#1d4ed8', '#60a5fa', '#eab308'],
            banderas: ['#ffffff', '#1d4ed8'],
            acento: '#60a5fa'
        },
        campnou: {
            estilo: 'campnou',
            forma: 'blaugrana-bowl',
            exteriorBg: '#222631',
            cemento: '#3f4654',
            gradaColores: ['#1e40af', '#b91c1c', '#f59e0b'],
            espectadores: ['#1e40af', '#2563eb', '#b91c1c', '#dc2626', '#facc15'],
            banderas: ['#1e40af', '#b91c1c'],
            acento: '#f59e0b'
        },
        oldtrafford: {
            estilo: 'oldtrafford',
            forma: 'english-box',
            exteriorBg: '#231f22',
            cemento: '#443c40',
            gradaColores: ['#991b1b', '#dc2626', '#1f2937'],
            espectadores: ['#dc2626', '#b91c1c', '#f8fafc', '#111827', '#fef2f2'],
            banderas: ['#dc2626', '#111827'],
            acento: '#ef4444'
        },
        maracana: {
            estilo: 'maracana',
            forma: 'marquise-bowl',
            exteriorBg: '#1d242a',
            cemento: '#475569',
            gradaColores: ['#facc15', '#1d4ed8', '#f8fafc'],
            espectadores: ['#facc15', '#1d4ed8', '#f8fafc', '#16a34a', '#dc2626', '#111827'],
            banderas: ['#facc15', '#16a34a'],
            acento: '#facc15'
        },
        sansiro: {
            estilo: 'sansiro',
            forma: 'spiral-towers',
            exteriorBg: '#1c2028',
            cemento: '#475569',
            gradaColores: ['#dc2626', '#1d4ed8', '#334155'],
            espectadores: ['#dc2626', '#111827', '#1d4ed8', '#f8fafc', '#0f172a'],
            banderas: ['#dc2626', '#1d4ed8'],
            acento: '#dc2626'
        }
    };

    const ESTILO_POR_ID = {
        estadio_bombonera: 'bombonera',
        estadio_mataderos: 'mataderos',
        estadio_monumental: 'monumental',
        estadio_bernabeu: 'bernabeu',
        estadio_campnou: 'campnou',
        estadio_oldtrafford: 'oldtrafford',
        estadio_maracana: 'maracana',
        estadio_sansiro: 'sansiro'
    };

    function obtenerEstiloEstadio(mapa) {
        if (!mapa) return null;
        if (mapa.estadioEstilo && PALETAS_ESTADIO[mapa.estadioEstilo]) return mapa.estadioEstilo;
        if (mapa.id && ESTILO_POR_ID[mapa.id]) return ESTILO_POR_ID[mapa.id];
        return null;
    }

    function esEstadioClub(mapa) {
        return Boolean(obtenerEstiloEstadio(mapa));
    }

    function obtenerPaletaEstadio(estilo) {
        return PALETAS_ESTADIO[estilo] || PALETAS_ESTADIO.bombonera;
    }

    function obtenerColorExterior(mapa) {
        const estilo = obtenerEstiloEstadio(mapa);
        if (!estilo) return null;
        return obtenerPaletaEstadio(estilo).exteriorBg || '#1c2028';
    }

    function crearPrng(semillaTexto) {
        let h = 2166136261;
        const s = String(semillaTexto || 'lachaula');
        for (let i = 0; i < s.length; i += 1) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return function rand() {
            h += 0x6D2B79F5;
            let t = Math.imul(h ^ (h >>> 15), 1 | h);
            t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function puntoDentroDeCanchaOArco(x, y, mapa, padding = 10) {
        const f = mapa.field || { left: 80, right: mapa.width - 80, top: 40, bottom: mapa.height - 40 };
        const prof = mapa.profundidadArco || 45;
        const gTop = Number.isFinite(mapa.goalTop) ? mapa.goalTop : (mapa.height / 2 - 65);
        const gBot = Number.isFinite(mapa.goalBottom) ? mapa.goalBottom : (mapa.height / 2 + 65);

        if (x >= f.left - padding && x <= f.right + padding && y >= f.top - padding && y <= f.bottom + padding) {
            return true;
        }
        if (x >= f.left - prof - padding && x <= f.left && y >= gTop - padding && y <= gBot + padding) {
            return true;
        }
        if (x >= f.right && x <= f.right + prof + padding && y >= gTop - padding && y <= gBot + padding) {
            return true;
        }
        return false;
    }

    function calcularOvaloSeguro(mapa, s = 1) {
        const w = mapa.width;
        const h = mapa.height;
        const cx = w / 2;
        const cy = h / 2;
        const f = mapa.field || { left: 260, right: w - 260, top: 180, bottom: h - 180 };
        const prof = mapa.profundidadArco || 45 * s;
        const apron = 14 * s;

        const rxOut = w / 2 - 10 * s;
        const ryOut = h / 2 - 8 * s;
        const ratio = rxOut / Math.max(1, ryOut);

        const hw = (f.right - f.left) / 2 + apron + 10 * s;
        const hh = (f.bottom - f.top) / 2 + apron + 8 * s;
        const gTop = Number.isFinite(mapa.goalTop) ? mapa.goalTop : (cy - 70 * s);
        const gBot = Number.isFinite(mapa.goalBottom) ? mapa.goalBottom : (cy + 70 * s);
        const gw = (f.right - f.left) / 2 + prof + 8 * s;
        const gh = (gBot - gTop) / 2 + 8 * s;

        const rxMinField = Math.hypot(hw, hh * ratio);
        const rxMinGoal = Math.hypot(gw, gh * ratio);
        const rxIn = Math.min(rxOut - 22 * s, Math.max(rxOut * 0.74, rxMinField, rxMinGoal));
        const ryIn = rxIn / ratio;

        return { cx, cy, rxIn, ryIn, rxOut, ryOut };
    }

    const cacheEspectadores = new Map();

    /**
     * Genera espectadores deterministas en las tribunas exteriores de cada estadio.
     * Nunca coloca espectadores sobre el césped ni dentro de los arcos.
     */
    function generarEspectadores(mapa) {
        const estilo = obtenerEstiloEstadio(mapa);
        if (!estilo) return { espectadores: [], banderas: [] };

        const clave = `${estilo}|${mapa.width}|${mapa.height}|${mapa.escala || 1}`;
        const enCache = cacheEspectadores.get(clave);
        if (enCache) return enCache;

        const paleta = obtenerPaletaEstadio(estilo);
        const rand = crearPrng(`${estilo}|${mapa.width}|${mapa.height}`);
        const w = mapa.width;
        const h = mapa.height;
        const cx = w / 2;
        const cy = h / 2;
        const f = mapa.field || { left: 80, right: w - 80, top: 40, bottom: h - 40 };
        const escala = Math.max(0.8, Math.min(2.2, (mapa.escala || 1)));
        const densidadPaso = Math.max(1, w / 1500);
        const prof = mapa.profundidadArco || 45;

        const espectadores = [];
        const banderas = [];
        const agregar = (x, y, color, zona = 'grada', radioBase = 2.55) => {
            if (x < 6 || x > w - 6 || y < 6 || y > h - 6) return;
            if (puntoDentroDeCanchaOArco(x, y, mapa, 11 * escala)) return;
            espectadores.push({
                x: Number(x.toFixed(1)),
                y: Number(y.toFixed(1)),
                r: Number(((radioBase + rand() * 0.85) * Math.min(1.45, Math.max(0.85, escala * 0.86))).toFixed(2)),
                color,
                zona,
                fase: Number((rand() * Math.PI * 2).toFixed(2))
            });
        };

        const colorAleatorio = lista => lista[Math.floor(rand() * lista.length)];

        if (estilo === 'bombonera') {
            // 3 bandejas curvas (arriba, izquierda y derecha) + Palcos VIP rectos abajo
            const stepX = Math.max(8, 9.2 * escala * densidadPaso);
            const stepY = Math.max(7.5, 8.5 * escala * densidadPaso);
            const topCurve = x => {
                const t = (x - cx) / Math.max(1, (f.right - f.left) / 2 + 56 * escala);
                return (1 - Math.min(1, t * t)) * 18 * escala;
            };
            // Bandejas superiores (4 filas escalonadas por encima de los 6 arcos blancos)
            for (let fila = 0; fila < 4; fila += 1) {
                const baseY = 12 * escala + fila * (8.5 * escala);
                const colorTier = fila === 0 ? '#1d4ed8' : (fila < 3 ? '#facc15' : '#0f2c67');
                for (let x = 34 * escala; x <= w - 34 * escala; x += stepX) {
                    const y = baseY - topCurve(x) * 0.42 + (rand() - 0.5) * 1.8;
                    if (y < f.top - 34 * escala) {
                        const c = rand() < 0.74 ? colorTier : colorAleatorio(paleta.espectadores);
                        agregar(x + (rand() - 0.5) * 2.4, y, c, 'bandeja-norte');
                    }
                }
            }
            // Curvas laterales (izquierda y derecha)
            for (const lado of [-1, 1]) {
                for (let col = 0; col < 5; col += 1) {
                    const distBorde = (14 + col * 11.2) * escala;
                    const colorTier = col < 2 ? '#1d4ed8' : (col === 2 ? '#facc15' : '#0f2c67');
                    for (let y = 38 * escala; y <= f.bottom + 4 * escala; y += stepY) {
                        const ty = (y - cy) / Math.max(1, h / 2);
                        const arco = (1 - Math.min(1, ty * ty * 0.85)) * 16 * escala;
                        const x = lado < 0 ? (distBorde + arco * 0.25) : (w - distBorde - arco * 0.25);
                        if (lado < 0 ? x < f.left - prof - 10 * escala : x > f.right + prof + 10 * escala) {
                            const c = rand() < 0.74 ? colorTier : colorAleatorio(paleta.espectadores);
                            agregar(x + (rand() - 0.5) * 2, y + (rand() - 0.5) * 2, c, 'curva');
                        }
                    }
                }
            }
            // Palcos VIP abajo (espectadores en balcones)
            const palcoTop = f.bottom + 24 * escala;
            for (let x = f.left - 10 * escala; x <= f.right + 10 * escala; x += 18 * escala * densidadPaso) {
                if (rand() < 0.85) {
                    agregar(x + (rand() - 0.5) * 4, palcoTop + 8 * escala, colorAleatorio(['#facc15', '#f8fafc', '#1d4ed8']), 'palco', 2.4);
                    if (rand() < 0.65) {
                        agregar(x + 7 * escala, palcoTop + 26 * escala, colorAleatorio(['#e2e8f0', '#facc15', '#93c5fd']), 'palco', 2.2);
                    }
                }
            }
            banderas.push(
                { x: f.left - prof - 28 * escala, y: cy - 70 * escala, colorA: '#0f2c67', colorB: '#facc15' },
                { x: f.left - prof - 28 * escala, y: cy + 70 * escala, colorA: '#facc15', colorB: '#0f2c67' },
                { x: f.right + prof + 28 * escala, y: cy - 70 * escala, colorA: '#0f2c67', colorB: '#facc15' },
                { x: f.right + prof + 28 * escala, y: cy + 70 * escala, colorA: '#facc15', colorB: '#0f2c67' }
            );
        const res = { espectadores, banderas };
        if (cacheEspectadores.size > 24) cacheEspectadores.clear();
        cacheEspectadores.set(clave, res);
        return res;
        }

        // Estadios con tribunas envolventes pegadas al campo (Mataderos, Monumental, Bernabéu, Camp Nou, Old Trafford, Maracaná, San Siro)
        const stepX = Math.max(8.5, 9.8 * escala * densidadPaso);
        const stepY = Math.max(8, 9.2 * escala * densidadPaso);

        const elegirColorZona = (zona, filaIdx = 0) => {
            if (estilo === 'monumental') {
                // Tribunas bajas y altas renovadas del Mâs Monumental: cemento gris + franjas rojas y blancas
                if (filaIdx === 1) return rand() < 0.72 ? '#dc2626' : '#f8fafc';
                if (zona === 'izq' || zona === 'der') {
                    return rand() < 0.56 ? colorAleatorio(['#dc2626', '#ef4444']) : colorAleatorio(['#f8fafc', '#ffffff']);
                }
                return rand() < 0.45 ? colorAleatorio(['#f8fafc', '#e2e8f0']) : colorAleatorio(['#dc2626', '#ef4444', '#334155']);
            }
            if (estilo === 'maracana') {
                // Mosaico icónico amarillo, azul y blanco del Maracanã + cabeceras vibrantes
                if ((zona === 'izq' || zona === 'der') && rand() < 0.34) {
                    return rand() < 0.55 ? '#dc2626' : '#111827';
                }
                const r = rand();
                if (r < 0.42) return '#facc15';
                if (r < 0.72) return '#1d4ed8';
                if (r < 0.90) return '#f8fafc';
                return '#16a34a';
            }
            if (estilo === 'sansiro') {
                if (zona === 'izq') return colorAleatorio(['#dc2626', '#ef4444', '#111827', '#f8fafc']);
                if (zona === 'der') return colorAleatorio(['#1d4ed8', '#3b82f6', '#0f172a', '#f8fafc']);
                return colorAleatorio(['#f8fafc', '#94a3b8', '#dc2626', '#1d4ed8']);
            }
            if (estilo === 'campnou') {
                return rand() < 0.5 ? colorAleatorio(['#1e40af', '#2563eb']) : colorAleatorio(['#b91c1c', '#dc2626', '#facc15']);
            }
            if (estilo === 'bernabeu') {
                return rand() < 0.62 ? colorAleatorio(['#ffffff', '#f1f5f9']) : colorAleatorio(['#1d4ed8', '#60a5fa', '#eab308']);
            }
            return colorAleatorio(paleta.espectadores);
        };

        // Tribuna Norte (arriba) y Sur (abajo)
        for (const [zona, yStart, yEnd] of [
            ['norte', 14 * escala, f.top - 18 * escala],
            ['sur', f.bottom + 18 * escala, h - 14 * escala]
        ]) {
            const filas = Math.max(3, Math.floor((yEnd - yStart) / (11.5 * escala)));
            for (let fila = 0; fila < filas; fila += 1) {
                const y = yStart + (fila + 0.5) * ((yEnd - yStart) / filas);
                for (let x = 28 * escala; x <= w - 28 * escala; x += stepX) {
                    // Respeta hueco de túnel diagonal en Old Trafford (abajo izquierda)
                    if (estilo === 'oldtrafford' && zona === 'sur' && x < f.left + 12 * escala && y < f.bottom + 42 * escala) continue;
                    // Respeta torres en esquinas de San Siro
                    if (estilo === 'sansiro' && (x < 46 * escala || x > w - 46 * escala)) continue;
                    agregar(x + (rand() - 0.5) * 2.5, y + (rand() - 0.5) * 2.2, elegirColorZona(zona, fila), zona);
                }
            }
        }

        // Cabeceras Izquierda y Derecha
        for (const [zona, xStart, xEnd] of [
            ['izq', 14 * escala, f.left - prof - 14 * escala],
            ['der', f.right + prof + 14 * escala, w - 14 * escala]
        ]) {
            const cols = Math.max(3, Math.floor((xEnd - xStart) / (11.5 * escala)));
            for (let col = 0; col < cols; col += 1) {
                const x = xStart + (col + 0.5) * ((xEnd - xStart) / cols);
                for (let y = f.top + 8 * escala; y <= f.bottom - 8 * escala; y += stepY) {
                    agregar(x + (rand() - 0.5) * 2.2, y + (rand() - 0.5) * 2.4, elegirColorZona(zona, col), zona);
                }
            }
        }

        if (estilo === 'sansiro') {
            banderas.push(
                { x: f.left - prof - 26 * escala, y: cy - 58 * escala, colorA: '#dc2626', colorB: '#111827' },
                { x: f.right + prof + 26 * escala, y: cy + 58 * escala, colorA: '#1d4ed8', colorB: '#0f172a' }
            );
        } else {
            banderas.push(
                { x: f.left - prof - 24 * escala, y: cy - 62 * escala, colorA: paleta.banderas[0], colorB: paleta.banderas[1] },
                { x: f.right + prof + 24 * escala, y: cy + 62 * escala, colorA: paleta.banderas[0], colorB: paleta.banderas[1] }
            );
        }

        const res = { espectadores, banderas };
        if (cacheEspectadores.size > 24) cacheEspectadores.clear();
        cacheEspectadores.set(clave, res);
        return res;
    }

    function trazarRectRedondeado(ctx, x, y, w, h, r) {
        const rad = Math.max(0, Math.min(r || 0, w / 2, h / 2));
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(x, y, w, h, rad);
        } else {
            ctx.moveTo(x + rad, y);
            ctx.lineTo(x + w - rad, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
            ctx.lineTo(x + w, y + h - rad);
            ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
            ctx.lineTo(x + rad, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
            ctx.lineTo(x, y + rad);
            ctx.quadraticCurveTo(x, y, x + rad, y);
            ctx.closePath();
        }
    }

    function dibujarTrazadoDBombonera(ctx, left, top, right, bottom, bulgeTop, bulgeSide) {
        ctx.beginPath();
        ctx.moveTo(left, bottom);
        ctx.quadraticCurveTo(left - bulgeSide, (top + bottom) / 2, left + 12, top);
        ctx.quadraticCurveTo((left + right) / 2, top - bulgeTop, right - 12, top);
        ctx.quadraticCurveTo(right + bulgeSide, (top + bottom) / 2, right, bottom);
    }

    function dibujarTorreLuz(ctx, x, y, s, colorGlow = 'rgba(254, 240, 138, 0.36)') {
        ctx.save();
        ctx.translate(x, y);
        const grad = ctx.createRadialGradient(0, 0, 2 * s, 0, 0, 42 * s);
        grad.addColorStop(0, colorGlow);
        grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, 42 * s, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.6 * s;
        ctx.beginPath();
        ctx.arc(0, 0, 10 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fef9c3';
        for (const [dx, dy] of [[-4, -3], [0, -3], [4, -3], [-4, 3], [0, 3], [4, 3]]) {
            ctx.beginPath();
            ctx.arc(dx * s, dy * s, 1.5 * s, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function dibujarExteriorBombonera(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const cx = w / 2;
        const f = mapa.field;

        // Fondo de cemento oscuro del estadio
        ctx.fillStyle = '#2d3138';
        ctx.fillRect(0, 0, w, h);

        // Suelo perimetral del campo
        ctx.fillStyle = '#383d46';
        trazarRectRedondeado(ctx, f.left - 58 * s, f.top - 16 * s, (f.right - f.left) + 116 * s, (f.bottom - f.top) + 32 * s, 16 * s);
        ctx.fill();

        // 3 Bandejas curvas en U/D (azul - oro - azul) adaptadas al espesor de tribuna
        const outerLeft = 18 * s;
        const outerRight = w - 18 * s;
        const outerTop = 16 * s;
        const bottomEdge = f.bottom + 8 * s;
        const bandaTop = Math.max(54 * s, f.top - outerTop - 16 * s);
        const bandaSide = Math.max(54 * s, f.left - profSafe(mapa) - outerLeft - 14 * s);

        // Sombra exterior de la estructura D
        ctx.save();
        dibujarTrazadoDBombonera(ctx, outerLeft - 5 * s, outerTop - 3 * s, outerRight + 5 * s, bottomEdge, 16 * s, 16 * s);
        ctx.lineWidth = Math.max(44 * s, bandaTop * 0.72);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.stroke();

        // Bandeja superior azul oscuro
        dibujarTrazadoDBombonera(ctx, outerLeft, outerTop, outerRight, bottomEdge, 14 * s, 14 * s);
        ctx.lineWidth = Math.max(36 * s, bandaTop * 0.56);
        ctx.strokeStyle = '#0c2d6e';
        ctx.stroke();

        // Filetes exteriores azul vibrante
        ctx.lineWidth = 2.4 * s;
        ctx.strokeStyle = '#1d4ed8';
        ctx.stroke();

        // Bandeja media dorada (Azul y Oro)
        const insMidX = Math.max(11 * s, bandaSide * 0.34);
        const insMidY = Math.max(9 * s, bandaTop * 0.30);
        dibujarTrazadoDBombonera(ctx, outerLeft + insMidX, outerTop + insMidY, outerRight - insMidX, bottomEdge, 12 * s, 11 * s);
        ctx.lineWidth = Math.max(19 * s, bandaTop * 0.30);
        ctx.strokeStyle = '#eab308';
        ctx.stroke();

        // Líneas finas doradas brillantes en la bandeja media
        ctx.lineWidth = 2 * s;
        ctx.strokeStyle = '#fde047';
        ctx.stroke();

        // Bandeja baja azul Francia
        const insLowX = Math.max(23 * s, bandaSide * 0.64);
        const insLowY = Math.max(19 * s, bandaTop * 0.56);
        dibujarTrazadoDBombonera(ctx, outerLeft + insLowX, outerTop + insLowY, outerRight - insLowX, bottomEdge, 10 * s, 9 * s);
        ctx.lineWidth = Math.max(11 * s, bandaTop * 0.24);
        ctx.strokeStyle = '#133b8a';
        ctx.stroke();

        // Muro perimetral interno azul-oro
        const insWallX = Math.max(30 * s, bandaSide * 0.84);
        const insWallY = Math.max(26 * s, bandaTop * 0.74);
        dibujarTrazadoDBombonera(ctx, outerLeft + insWallX, outerTop + insWallY, outerRight - insWallX, bottomEdge, 8 * s, 7 * s);
        ctx.lineWidth = 2.2 * s;
        ctx.strokeStyle = '#facc15';
        ctx.stroke();
        ctx.restore();

        // Palcos VIP rectos abajo (característica icónica de La Bombonera)
        const palcoX = f.left - 34 * s;
        const palcoW = (f.right - f.left) + 68 * s;
        const palcoY = f.bottom + 18 * s;
        const palcoH = Math.max(38 * s, h - palcoY - 10 * s);

        ctx.save();
        ctx.fillStyle = '#333842';
        trazarRectRedondeado(ctx, palcoX, palcoY, palcoW, palcoH, 4 * s);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2 * s;
        ctx.stroke();

        // Divisiones de los palcos VIP con brillo sutil interior
        const cantPalcos = 14;
        const anchoPalco = palcoW / cantPalcos;
        for (let i = 0; i < cantPalcos; i += 1) {
            const px = palcoX + i * anchoPalco;
            ctx.fillStyle = i % 2 === 0 ? 'rgba(250, 204, 21, 0.08)' : 'rgba(59, 130, 246, 0.09)';
            ctx.fillRect(px + 2 * s, palcoY + 4 * s, anchoPalco - 4 * s, palcoH - 8 * s);
            if (i > 0) {
                ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
                ctx.lineWidth = 1.2 * s;
                ctx.beginPath();
                ctx.moveTo(px, palcoY + 3 * s);
                ctx.lineTo(px, palcoY + palcoH - 3 * s);
                ctx.stroke();
            }
        }
        // Baranda blanca del balcón de palcos
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
        ctx.lineWidth = 1.6 * s;
        ctx.beginPath();
        ctx.moveTo(palcoX + 4 * s, palcoY + palcoH * 0.45);
        ctx.lineTo(palcoX + palcoW - 4 * s, palcoY + palcoH * 0.45);
        ctx.stroke();
        ctx.restore();

        // 6 arcos blancos característicos (túneles / bancos) justo por encima de la franja verde
        ctx.save();
        const grupos = [cx - 98 * s, cx + 98 * s];
        const radioArco = 12.5 * s;
        grupos.forEach(gx => {
            for (let k = -1; k <= 1; k += 1) {
                const ax = gx + k * (radioArco * 2.02);
                const ay = f.top - 15 * s;
                ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
                ctx.beginPath();
                ctx.arc(ax, ay, radioArco, Math.PI, 0);
                ctx.closePath();
                ctx.fill();
                ctx.strokeStyle = '#f8fafc';
                ctx.lineWidth = 2.2 * s;
                ctx.beginPath();
                ctx.arc(ax, ay, radioArco, Math.PI, 0);
                ctx.stroke();
            }
        });
        ctx.restore();
    }

    function dibujarExteriorMataderos(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const f = mapa.field;

        ctx.fillStyle = '#25292e';
        ctx.fillRect(0, 0, w, h);

        // Populares de cemento cercanas al campo
        const pad = 16 * s;
        ctx.fillStyle = '#3f4650';
        trazarRectRedondeado(ctx, pad, pad, w - pad * 2, h - pad * 2, 10 * s);
        ctx.fill();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2 * s;
        ctx.stroke();

        // Escalones de cemento y tirantes verdinegros cubriendo todo el anillo de tribunas
        const maxInsMat = Math.max(62 * s, Math.min(f.top - 22 * s, f.left - profSafe(mapa) - 20 * s));
        const pasoMat = (maxInsMat - 20 * s) / 3;
        for (let t = 0; t < 4; t += 1) {
            const ins = 20 * s + t * pasoMat;
            ctx.strokeStyle = t % 2 === 0 ? 'rgba(21, 128, 61, 0.48)' : 'rgba(15, 23, 42, 0.55)';
            ctx.lineWidth = Math.max(10 * s, pasoMat * 0.85);
            ctx.strokeRect(ins, ins, w - ins * 2, h - ins * 2);
        }

        // Tirantes verticales verdinegros detrás de los arcos
        for (const [x0, x1] of [[24 * s, f.left - 56 * s], [f.right + 56 * s, w - 24 * s]]) {
            const ancho = x1 - x0;
            for (let i = 0; i < 5; i += 1) {
                const y = f.top + 14 * s + i * ((f.bottom - f.top - 28 * s) / 4);
                ctx.fillStyle = i % 2 === 0 ? 'rgba(21, 128, 61, 0.72)' : 'rgba(17, 24, 39, 0.8)';
                ctx.fillRect(x0, y - 5 * s, ancho, 10 * s);
            }
        }

        // Platea techada arriba (chapa verde/oscura con cabriadas blancas)
        const techoX = f.left - 18 * s;
        const techoW = (f.right - f.left) + 36 * s;
        const techoH = Math.max(36 * s, f.top - 22 * s);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.74)';
        trazarRectRedondeado(ctx, techoX, 10 * s, techoW, techoH, 6 * s);
        ctx.fill();
        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = 2.6 * s;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
        ctx.lineWidth = 1.5 * s;
        for (let rx = techoX + 36 * s; rx < techoX + techoW - 20 * s; rx += 54 * s) {
            ctx.beginPath();
            ctx.moveTo(rx, 10 * s);
            ctx.lineTo(rx, 10 * s + techoH);
            ctx.stroke();
        }

        // 4 torres de iluminación en las esquinas
        for (const [lx, ly] of [
            [24 * s, 24 * s],
            [w - 24 * s, 24 * s],
            [24 * s, h - 24 * s],
            [w - 24 * s, h - 24 * s]
        ]) {
            dibujarTorreLuz(ctx, lx, ly, s, 'rgba(254, 249, 195, 0.32)');
        }
    }

    function dibujarExteriorMonumental(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const cx = w / 2;
        const f = mapa.field;
        const prof = profSafe(mapa);

        // Explanada exterior gris hormigón oscuro del nuevo Mâs Monumental (renovación 2023-2025)
        ctx.fillStyle = '#1c2028';
        ctx.fillRect(0, 0, w, h);

        // Casco arquitectónico continuo 360° con esquinas suavemente redondeadas (uniones de tribunas altas)
        const m = 10 * s;
        ctx.fillStyle = '#333b48';
        trazarRectRedondeado(ctx, m, m, w - m * 2, h - m * 2, 34 * s);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 3 * s;
        ctx.stroke();

        // Fachada externa con acento rojo River Plate en todo el coronamiento superior
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.78)';
        ctx.lineWidth = 2.6 * s;
        trazarRectRedondeado(ctx, m + 4 * s, m + 4 * s, w - (m + 4 * s) * 2, h - (m + 4 * s) * 2, 30 * s);
        ctx.stroke();

        // Tribunas escalonadas en hormigón gris moderno + franjas continuas rojas y blancas (San Martín, Belgrano, Sívori y Centenario)
        const maxIns = Math.max(52 * s, Math.min(f.top - 22 * s, f.left - prof - 22 * s));
        const paso = (maxIns - 18 * s) / 4;
        const capas = [
            [18 * s, '#475569', Math.max(9 * s, paso * 0.92)],
            [18 * s + paso, '#dc2626', Math.max(9 * s, paso * 0.9)],
            [18 * s + paso * 2, '#f1f5f9', Math.max(8 * s, paso * 0.85)],
            [18 * s + paso * 3, '#3b4454', Math.max(10 * s, paso * 0.95)],
            [maxIns, '#b91c1c', Math.max(5 * s, paso * 0.48)]
        ];
        capas.forEach(([ins, col, lw]) => {
            ctx.strokeStyle = col;
            ctx.lineWidth = lw;
            trazarRectRedondeado(ctx, ins, ins, w - ins * 2, h - ins * 2, Math.max(14 * s, 30 * s - ins * 0.25));
            ctx.stroke();
        });

        // Escaleras radiales / pasillos de concreto que dividen los sectores de platea
        ctx.save();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.36)';
        ctx.lineWidth = 1.8 * s;
        for (let x = f.left + 20 * s; x <= f.right - 20 * s; x += 78 * s) {
            ctx.beginPath();
            ctx.moveTo(x, 14 * s);
            ctx.lineTo(x, f.top - 16 * s);
            ctx.moveTo(x, f.bottom + 16 * s);
            ctx.lineTo(x, h - 14 * s);
            ctx.stroke();
        }
        for (let y = f.top + 28 * s; y <= f.bottom - 28 * s; y += 72 * s) {
            ctx.beginPath();
            ctx.moveTo(14 * s, y);
            ctx.lineTo(f.left - prof - 14 * s, y);
            ctx.moveTo(f.right + prof + 14 * s, y);
            ctx.lineTo(w - 14 * s, y);
            ctx.stroke();
        }
        ctx.restore();

        // Nivel de palcos VIP vidriados en laterales San Martín (norte) y Belgrano (sur)
        const palcoW = (f.right - f.left) * 0.66;
        const palcoX = cx - palcoW / 2;
        const palcoH = Math.max(7 * s, (f.top - 20 * s) * 0.14);
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
        ctx.lineWidth = 1.2 * s;
        trazarRectRedondeado(ctx, palcoX, f.top - 32 * s, palcoW, palcoH, 3 * s);
        ctx.fill();
        ctx.stroke();
        trazarRectRedondeado(ctx, palcoX, f.bottom + 32 * s - palcoH, palcoW, palcoH, 3 * s);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Explanada interior pegada al campo (sin pista de atletismo, tribunas bajas modernas)
        ctx.fillStyle = '#262c36';
        trazarRectRedondeado(
            ctx,
            f.left - prof - 12 * s,
            f.top - 16 * s,
            (f.right - f.left) + (prof + 12 * s) * 2,
            (f.bottom - f.top) + 32 * s,
            10 * s
        );
        ctx.fill();
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.72)';
        ctx.lineWidth = 2 * s;
        ctx.stroke();

        // Bancos de suplentes integrados al borde sur (rojo River / blanco visitante)
        ctx.fillStyle = '#dc2626';
        trazarRectRedondeado(ctx, cx - 104 * s, f.bottom + 8 * s, 64 * s, 6 * s, 2 * s);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        trazarRectRedondeado(ctx, cx + 40 * s, f.bottom + 8 * s, 64 * s, 6 * s, 2 * s);
        ctx.fill();

        // 4 torres de iluminación LED modernas en las esquinas
        for (const [lx, ly] of [
            [26 * s, 24 * s],
            [w - 26 * s, 24 * s],
            [26 * s, h - 24 * s],
            [w - 26 * s, h - 24 * s]
        ]) {
            dibujarTorreLuz(ctx, lx, ly, s, 'rgba(224, 242, 254, 0.34)');
        }
    }

    function dibujarExteriorBernabeu(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const f = mapa.field;

        ctx.fillStyle = '#151923';
        ctx.fillRect(0, 0, w, h);

        // Fachada envolvente metálica plateada del Nuevo Bernabéu
        const m = 10 * s;
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#94a3b8');
        grad.addColorStop(0.5, '#cbd5e1');
        grad.addColorStop(1, '#64748b');
        ctx.fillStyle = '#263248';
        trazarRectRedondeado(ctx, m, m, w - m * 2, h - m * 2, 34 * s);
        ctx.fill();
        ctx.strokeStyle = grad;
        ctx.lineWidth = 6 * s;
        ctx.stroke();

        // Halo LED azul Madridista alrededor del borde exterior
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.55)';
        ctx.lineWidth = 2 * s;
        trazarRectRedondeado(ctx, m + 7 * s, m + 7 * s, w - (m + 7 * s) * 2, h - (m + 7 * s) * 2, 28 * s);
        ctx.stroke();

        // Gradas azul real con anillo VIP dorado adaptadas al ancho de tribuna
        const maxInsBern = Math.max(52 * s, Math.min(f.top - 22 * s, f.left - profSafe(mapa) - 22 * s));
        const gradas = [
            [22 * s, '#1e3a8a', Math.max(12 * s, maxInsBern * 0.34)],
            [22 * s + (maxInsBern - 22 * s) * 0.48, '#eab308', Math.max(10 * s, maxInsBern * 0.22)],
            [maxInsBern * 0.86, '#1d4ed8', Math.max(12 * s, maxInsBern * 0.34)]
        ];
        gradas.forEach(([ins, col, lw]) => {
            ctx.strokeStyle = col;
            ctx.lineWidth = lw;
            trazarRectRedondeado(ctx, ins, ins, w - ins * 2, h - ins * 2, 24 * s);
            ctx.stroke();
        });

        // Vigas del techo retráctil en los extremos norte y sur
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
        ctx.lineWidth = 2.2 * s;
        for (let x = f.left; x <= f.right; x += 96 * s) {
            ctx.beginPath();
            ctx.moveTo(x, 12 * s);
            ctx.lineTo(x, f.top - 16 * s);
            ctx.moveTo(x, f.bottom + 16 * s);
            ctx.lineTo(x, h - 12 * s);
            ctx.stroke();
        }

        // Explanada interior
        ctx.fillStyle = '#1e293b';
        trazarRectRedondeado(ctx, f.left - 56 * s, f.top - 14 * s, (f.right - f.left) + 112 * s, (f.bottom - f.top) + 28 * s, 12 * s);
        ctx.fill();
    }

    function dibujarExteriorCampNou(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const f = mapa.field;

        ctx.fillStyle = '#1c202a';
        ctx.fillRect(0, 0, w, h);

        // Cuenco asimétrico Blaugrana con esquinas suaves sin invadir el campo
        ctx.fillStyle = '#2d3340';
        trazarRectRedondeado(ctx, 14 * s, 12 * s, w - 28 * s, h - 24 * s, 34 * s);
        ctx.fill();

        const maxInsCn = Math.max(58 * s, Math.min(f.top - 22 * s, f.left - profSafe(mapa) - 22 * s));
        const pasoCn = (maxInsCn - 20 * s) / 3;
        const anillos = [
            [20 * s, '#1e40af'],
            [20 * s + pasoCn, '#b91c1c'],
            [20 * s + pasoCn * 2, '#1e40af'],
            [maxInsCn, '#f59e0b']
        ];
        anillos.forEach(([ins, col], i) => {
            ctx.strokeStyle = col;
            ctx.lineWidth = i === 3 ? Math.max(4 * s, pasoCn * 0.38) : Math.max(10 * s, pasoCn * 0.86);
            trazarRectRedondeado(ctx, ins, ins, w - ins * 2, h - ins * 2, 26 * s);
            ctx.stroke();
        });

        // Visera de la Tribuna principal (arriba)
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.66)';
        trazarRectRedondeado(ctx, f.left - 24 * s, 10 * s, (f.right - f.left) + 48 * s, Math.max(30 * s, f.top - 26 * s), 16 * s);
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2 * s;
        ctx.stroke();
        ctx.restore();

        // Explanada interior
        ctx.fillStyle = '#262b35';
        trazarRectRedondeado(ctx, f.left - 56 * s, f.top - 16 * s, (f.right - f.left) + 112 * s, (f.bottom - f.top) + 32 * s, 12 * s);
        ctx.fill();
    }

    function dibujarExteriorOldTrafford(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const f = mapa.field;

        ctx.fillStyle = '#211c1f';
        ctx.fillRect(0, 0, w, h);

        // Tribunas inglesas pegadas al campo en rojo ladrillo
        ctx.fillStyle = '#7f1d1d';
        trazarRectRedondeado(ctx, 14 * s, 14 * s, w - 28 * s, h - 28 * s, 8 * s);
        ctx.fill();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2.5 * s;
        ctx.stroke();

        ctx.strokeStyle = '#b91c1c';
        ctx.lineWidth = Math.max(12 * s, Math.min(f.top - 28 * s, f.left - profSafe(mapa) - 28 * s) * 0.55);
        ctx.strokeRect(28 * s, 28 * s, w - 56 * s, h - 56 * s);

        // Techos voladizos característicos con cerchas blancas (Norte, Este y Oeste)
        ctx.save();
        ctx.fillStyle = 'rgba(153, 27, 27, 0.45)';
        ctx.fillRect(16 * s, 16 * s, w - 32 * s, Math.max(26 * s, f.top - 42 * s));
        ctx.fillRect(16 * s, 16 * s, Math.max(24 * s, f.left - profSafe(mapa) - 36 * s), h - 32 * s);
        ctx.fillRect(f.right + profSafe(mapa) + 20 * s, 16 * s, Math.max(24 * s, w - (f.right + profSafe(mapa) + 36 * s)), h - 32 * s);

        ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
        ctx.lineWidth = 1.6 * s;
        for (let x = 44 * s; x < w - 44 * s; x += 62 * s) {
            ctx.beginPath();
            ctx.moveTo(x, 16 * s);
            ctx.lineTo(x, f.top - 28 * s);
            ctx.stroke();
        }
        ctx.restore();

        // Explanada interior
        ctx.fillStyle = '#2b2528';
        trazarRectRedondeado(ctx, f.left - 56 * s, f.top - 14 * s, (f.right - f.left) + 112 * s, (f.bottom - f.top) + 28 * s, 8 * s);
        ctx.fill();

        // Famoso túnel diagonal de Old Trafford en esquina inferior izquierda
        ctx.save();
        ctx.strokeStyle = '#f8fafc';
        ctx.fillStyle = '#111827';
        ctx.lineWidth = 2 * s;
        ctx.beginPath();
        ctx.moveTo(f.left - 12 * s, f.bottom + 10 * s);
        ctx.lineTo(f.left - 44 * s, f.bottom + 42 * s);
        ctx.lineTo(f.left - 24 * s, f.bottom + 54 * s);
        ctx.lineTo(f.left + 8 * s, f.bottom + 14 * s);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    function profSafe(mapa) {
        return mapa.profundidadArco || 45;
    }

    function dibujarExteriorMaracana(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const f = mapa.field;
        const prof = profSafe(mapa);

        // Explanada exterior del Estádio do Maracanã (Rio de Janeiro)
        ctx.fillStyle = '#1d242a';
        ctx.fillRect(0, 0, w, h);

        // Casco envolvente simétrico con curvas amplias en las esquinas
        const m = 10 * s;
        ctx.fillStyle = '#2d3744';
        trazarRectRedondeado(ctx, m, m, w - m * 2, h - m * 2, 42 * s);
        ctx.fill();

        // Dos bandejas continuas con el mosaico pixelado icónico de Brasil (amarillo, azul y blanco)
        const rand = crearPrng(`maracana-mosaic|${w}|${h}`);
        const mosaicColors = ['#facc15', '#eab308', '#1d4ed8', '#2563eb', '#f8fafc', '#cbd5e1'];
        const tile = Math.max(8 * s, 11 * s);
        ctx.save();
        trazarRectRedondeado(ctx, m + 4 * s, m + 4 * s, w - (m + 4 * s) * 2, h - (m + 4 * s) * 2, 38 * s);
        ctx.clip();

        // Fondo base azul/dorado de las gradas
        ctx.fillStyle = '#1e3a8a';
        ctx.fillRect(m, m, w - m * 2, h - m * 2);

        // Bloques de mosaico de butacas en las 4 tribunas (sin pintar el interior del campo)
        const innerL = f.left - prof - 14 * s;
        const innerR = f.right + prof + 14 * s;
        const innerT = f.top - 16 * s;
        const innerB = f.bottom + 16 * s;
        for (let y = m; y < h - m; y += tile) {
            for (let x = m; x < w - m; x += tile) {
                if (x + tile > innerL && x < innerR && y + tile > innerT && y < innerB) continue;
                const r = rand();
                let col;
                if (r < 0.42) col = mosaicColors[0];
                else if (r < 0.56) col = mosaicColors[1];
                else if (r < 0.74) col = mosaicColors[2];
                else if (r < 0.85) col = mosaicColors[3];
                else col = r < 0.94 ? mosaicColors[4] : mosaicColors[5];
                ctx.fillStyle = col;
                ctx.fillRect(x, y, tile - 0.8 * s, tile - 0.8 * s);
            }
        }

        // Pasillo intermedio separando Cadeiras Superiores e Inferiores
        const midIns = Math.max(30 * s, Math.min(f.top - 22 * s, f.left - prof - 22 * s) * 0.56);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.58)';
        ctx.lineWidth = 4.5 * s;
        trazarRectRedondeado(ctx, midIns, midIns, w - midIns * 2, h - midIns * 2, 28 * s);
        ctx.stroke();

        // Cubierta translúcida blanca tensionada (Marquise de PTFE) sobre el borde exterior de la tribuna superior
        const techoW = Math.max(18 * s, Math.min(f.top - 24 * s, f.left - prof - 24 * s) * 0.42);
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.30)';
        ctx.lineWidth = techoW;
        trazarRectRedondeado(ctx, m + techoW * 0.42, m + techoW * 0.42, w - (m + techoW * 0.42) * 2, h - (m + techoW * 0.42) * 2, 36 * s);
        ctx.stroke();

        // Cables radiales tensados de la cubierta blanca
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.36)';
        ctx.lineWidth = 1.4 * s;
        for (let x = f.left - 18 * s; x <= f.right + 18 * s; x += 62 * s) {
            ctx.beginPath();
            ctx.moveTo(x, m);
            ctx.lineTo(x, m + techoW * 0.95);
            ctx.moveTo(x, h - m);
            ctx.lineTo(x, h - m - techoW * 0.95);
            ctx.stroke();
        }
        for (let y = f.top; y <= f.bottom; y += 58 * s) {
            ctx.beginPath();
            ctx.moveTo(m, y);
            ctx.lineTo(m + techoW * 0.95, y);
            ctx.moveTo(w - m, y);
            ctx.lineTo(w - m - techoW * 0.95, y);
            ctx.stroke();
        }

        // Borde interior metálico de la marquise
        const bordeTechoIns = m + techoW * 0.9;
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
        ctx.lineWidth = 2 * s;
        trazarRectRedondeado(ctx, bordeTechoIns, bordeTechoIns, w - bordeTechoIns * 2, h - bordeTechoIns * 2, 30 * s);
        ctx.stroke();
        ctx.restore();

        // Anillo exterior blanco de compresión del techo del Maracanã
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.88)';
        ctx.lineWidth = 4.2 * s;
        trazarRectRedondeado(ctx, m, m, w - m * 2, h - m * 2, 42 * s);
        ctx.stroke();

        // Margen verde perimetral estrecho alrededor del campo (característico del Maracanã renovado)
        ctx.fillStyle = '#2d4a31';
        trazarRectRedondeado(
            ctx,
            f.left - prof - 12 * s,
            f.top - 16 * s,
            (f.right - f.left) + (prof + 12 * s) * 2,
            (f.bottom - f.top) + 32 * s,
            12 * s
        );
        ctx.fill();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.lineWidth = 2.2 * s;
        ctx.stroke();
    }

    function dibujarExteriorSanSiro(ctx, mapa, s) {
        const w = mapa.width;
        const h = mapa.height;
        const f = mapa.field;

        ctx.fillStyle = '#181c24';
        ctx.fillRect(0, 0, w, h);

        // Cuerpo rectangular de tribunas
        ctx.fillStyle = '#334155';
        trazarRectRedondeado(ctx, 24 * s, 18 * s, w - 48 * s, h - 36 * s, 14 * s);
        ctx.fill();

        // Curva Sud (izq Milan rojo-negro) vs Curva Nord (der Inter azul-negro) con franjas de color
        const leftEndW = Math.max(28 * s, f.left - profSafe(mapa) - 34 * s);
        const rightEndX = f.right + profSafe(mapa) + 10 * s;
        const rightEndW = Math.max(28 * s, w - (f.right + profSafe(mapa) + 34 * s));
        ctx.fillStyle = '#991b1b';
        ctx.fillRect(24 * s, 26 * s, leftEndW, h - 52 * s);
        ctx.fillStyle = '#111827';
        ctx.fillRect(24 * s + leftEndW * 0.45, 26 * s, leftEndW * 0.24, h - 52 * s);

        ctx.fillStyle = '#1e40af';
        ctx.fillRect(rightEndX, 26 * s, rightEndW, h - 52 * s);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(rightEndX + rightEndW * 0.31, 26 * s, rightEndW * 0.24, h - 52 * s);

        // Explanada interior de cemento alrededor de arcos y laterales
        ctx.fillStyle = '#252a34';
        trazarRectRedondeado(ctx, f.left - profSafe(mapa) - 10 * s, f.top - 16 * s, (f.right - f.left) + (profSafe(mapa) + 10 * s) * 2, (f.bottom - f.top) + 32 * s, 10 * s);
        ctx.fill();

        // Icónicas vigas rojas del techo de San Siro (Travi Rosse) con reticulado en los 4 lados
        ctx.save();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 5.5 * s;
        ctx.strokeRect(20 * s, 16 * s, w - 40 * s, h - 32 * s);
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 1.5 * s;
        ctx.strokeRect(20 * s, 16 * s, w - 40 * s, h - 32 * s);
        ctx.restore();

        // Torres cilíndricas espiraladas características en esquinas y laterales
        const torres = [
            [24 * s, 22 * s, 16 * s],
            [w - 24 * s, 22 * s, 16 * s],
            [24 * s, h - 22 * s, 16 * s],
            [w - 24 * s, h - 22 * s, 16 * s],
            [w * 0.34, 14 * s, 10 * s],
            [w * 0.66, 14 * s, 10 * s],
            [w * 0.34, h - 14 * s, 10 * s],
            [w * 0.66, h - 14 * s, 10 * s]
        ];
        torres.forEach(([tx, ty, tr]) => {
            ctx.save();
            ctx.fillStyle = '#64748b';
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 2 * s;
            ctx.beginPath();
            ctx.arc(tx, ty, tr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 1.8 * s;
            ctx.beginPath();
            ctx.arc(tx, ty, tr * 0.56, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        });
    }

    function renderizarEstadioClubBase(ctx, mapa) {
        const estilo = obtenerEstiloEstadio(mapa);
        if (!estilo) return false;
        const s = Math.max(0.75, Math.min(2.2, mapa.escala || 1));

        switch (estilo) {
            case 'bombonera': dibujarExteriorBombonera(ctx, mapa, s); break;
            case 'mataderos': dibujarExteriorMataderos(ctx, mapa, s); break;
            case 'monumental': dibujarExteriorMonumental(ctx, mapa, s); break;
            case 'bernabeu': dibujarExteriorBernabeu(ctx, mapa, s); break;
            case 'campnou': dibujarExteriorCampNou(ctx, mapa, s); break;
            case 'oldtrafford': dibujarExteriorOldTrafford(ctx, mapa, s); break;
            case 'maracana': dibujarExteriorMaracana(ctx, mapa, s); break;
            case 'sansiro': dibujarExteriorSanSiro(ctx, mapa, s); break;
            default: return false;
        }

        const { espectadores, banderas } = generarEspectadores(mapa);
        ctx.save();
        const twoPi = Math.PI * 2;
        if (espectadores.length > 0) {
            // Todas las sombras en un único path/fill
            ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
            ctx.beginPath();
            for (let i = 0; i < espectadores.length; i += 1) {
                const p = espectadores[i];
                const sr = p.r * 1.08;
                const sx = p.x + 0.6;
                const sy = p.y + 0.9;
                ctx.moveTo(sx + sr, sy);
                ctx.arc(sx, sy, sr, 0, twoPi);
            }
            ctx.fill();

            // Agrupar espectadores por color -> ~6-8 draw calls en vez de ~1200
            const porColor = new Map();
            for (let i = 0; i < espectadores.length; i += 1) {
                const p = espectadores[i];
                let bucket = porColor.get(p.color);
                if (!bucket) {
                    bucket = [];
                    porColor.set(p.color, bucket);
                }
                bucket.push(p);
            }
            porColor.forEach((grupo, color) => {
                ctx.fillStyle = color;
                ctx.beginPath();
                for (let i = 0; i < grupo.length; i += 1) {
                    const p = grupo[i];
                    ctx.moveTo(p.x + p.r, p.y);
                    ctx.arc(p.x, p.y, p.r, 0, twoPi);
                }
                ctx.fill();
            });
        }
        // Banderas base estáticas (para miniaturas / previews sin rAF)
        for (let i = 0; i < banderas.length; i += 1) {
            const b = banderas[i];
            ctx.fillStyle = b.colorA;
            ctx.fillRect(b.x - 7 * s, b.y - 3 * s, 14 * s, 6 * s);
            ctx.fillStyle = b.colorB;
            ctx.fillRect(b.x - 7 * s, b.y, 14 * s, 3 * s);
        }
        ctx.restore();
        return true;
    }

    function dibujarAnimacionEstadio(ctx, mapa, timestamp = 0, enGol = false) {
        const estilo = obtenerEstiloEstadio(mapa);
        if (!estilo) return;
        const { banderas, espectadores } = generarEspectadores(mapa);
        const s = Math.max(0.75, Math.min(2.2, mapa.escala || 1));
        const t = timestamp * 0.001;

        ctx.save();
        // Banderas ondeando suavemente en las cabeceras
        for (let i = 0; i < banderas.length; i += 1) {
            const b = banderas[i];
            const ang = Math.sin(t * 3.1 + i * 1.7) * 0.13 * s;
            ctx.save();
            ctx.translate(b.x, b.y);
            ctx.rotate(ang);
            ctx.fillStyle = b.colorA;
            ctx.fillRect(-8 * s, -4 * s, 16 * s, 4 * s);
            ctx.fillStyle = b.colorB;
            ctx.fillRect(-8 * s, 0, 16 * s, 4 * s);
            ctx.restore();
        }

        // Destellos sutiles de cámaras en la tribuna y saltos en goles
        const cantFlashes = enGol ? 12 : 4;
        const totalEsp = espectadores.length;
        if (totalEsp > 0) {
            const baseSeed = Math.floor(t * (enGol ? 9 : 2.5)) * 12.9898;
            const radioFlash = (enGol ? 3.2 : 2.1) * s;
            const twoPi = Math.PI * 2;
            for (let k = 0; k < cantFlashes; k += 1) {
                const pulso = (Math.sin(t * (enGol ? 14 : 6) + k) + 1) * 0.5;
                if (pulso > 0.55) {
                    const idx = Math.floor(Math.abs(Math.sin(baseSeed + k * 78.233)) * totalEsp) % totalEsp;
                    const esp = espectadores[idx];
                    ctx.fillStyle = `rgba(255, 255, 255, ${(pulso - 0.55) * 1.4})`;
                    ctx.beginPath();
                    ctx.arc(esp.x, esp.y, radioFlash, 0, twoPi);
                    ctx.fill();
                }
            }
        }
        ctx.restore();
    }

    const EstadiosArte = {
        PALETAS_ESTADIO,
        obtenerEstiloEstadio,
        esEstadioClub,
        obtenerPaletaEstadio,
        obtenerColorExterior,
        calcularOvaloSeguro,
        generarEspectadores,
        renderizarEstadioClubBase,
        dibujarAnimacionEstadio
    };

    global.EstadiosArte = EstadiosArte;
    if (typeof module !== 'undefined' && module.exports) module.exports = EstadiosArte;
})(typeof globalThis !== 'undefined' ? globalThis : this);
