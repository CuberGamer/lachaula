/**
 * dibujo.js (online)
 *
 * Dibuja la cancha, los jugadores, la pelota y los poderes en el canvas.
 * Las funciones de dibujo son las mismas de juego-local.js de la rama develop
 * (fondos temáticos, redes, postes, rayo/escudo/guante de los poderes, estelas,
 * explosión del súper tiro y festejo de gol), así el online se ve igual que el
 * arcade. Solo dibuja: las posiciones vienen del servidor.
 */
(function (global) {
    const COLOR_ROJO = '#e56e56';
    const COLOR_AZUL = '#5689e5';
    const COLOR_RAPIDEZ = '#ffe600';
    const duracionEstelaRapidezMs = 280;
    const duracionGrietasMs = 560;
    const duracionExplosionMs = 320;

    function crearEfectosVisuales() {
        return {
            estelas: {},
            posiciones: {},
            explosiones: [],
            ultimoImpactoId: 0
        };
    }

    /** Crea un dibujante para un canvas (el de la cancha o el de una vista previa). */
    function crearDibujante(canvas) {
        const context = canvas.getContext('2d');
        let efectosVisuales = crearEfectosVisuales();
        let cacheHbs = null;
        let cacheEstadio = null;
        let cacheTemaBase = null;
        let cacheTemaLineas = null;
        const cacheCamisetas = new Map();
        const cacheLuminancia = new Map();
        let lastNumFontPx = -1;
        let lastNumFontStr = '';
        let lastNameFontPx = -1;
        let lastNameFontStr = '';
        let lastPowerFontPx = -1;
        let lastPowerFontStr = '';

        function crearCanvasOffscreen(w, h) {
            const offScale = Math.min(1, 2560 / Math.max(1, w));
            const off = document.createElement('canvas');
            off.width = Math.max(1, Math.round(w * offScale));
            off.height = Math.max(1, Math.round(h * offScale));
            const offCtx = off.getContext('2d');
            if (offCtx && offScale !== 1) offCtx.scale(offScale, offScale);
            return { off, offCtx };
        }

        function dibujarFondoGradienteEn(ctx, mapa, width, height) {
            const gradient = ctx.createRadialGradient(width * 0.5, height * 0.5, 30, width * 0.5, height * 0.5, Math.max(width, height));
            switch (mapa.theme) {
                case 'haxball': gradient.addColorStop(0, mapa.bg); gradient.addColorStop(1, mapa.bg); break;
                case 'frozen': gradient.addColorStop(0, '#bfe8ff'); gradient.addColorStop(1, '#1d4ed8'); break;
                case 'desert': gradient.addColorStop(0, '#f7d28d'); gradient.addColorStop(1, '#7c2d12'); break;
                case 'street': gradient.addColorStop(0, '#3b4252'); gradient.addColorStop(1, '#111827'); break;
                case 'champions': gradient.addColorStop(0, '#214a7a'); gradient.addColorStop(1, '#0f172a'); break;
                case 'cyberpunk': gradient.addColorStop(0, '#32104d'); gradient.addColorStop(1, '#090b18'); break;
                case 'micro': gradient.addColorStop(0, '#9a4d18'); gradient.addColorStop(1, '#2d160b'); break;
                case 'titan': gradient.addColorStop(0, '#4c245f'); gradient.addColorStop(1, '#1b1022'); break;
                case 'tunnel': gradient.addColorStop(0, '#14532d'); gradient.addColorStop(1, '#062312'); break;
                case 'volcanic': gradient.addColorStop(0, '#8b2f1c'); gradient.addColorStop(1, '#160b0b'); break;
                default: gradient.addColorStop(0, '#1f2937'); gradient.addColorStop(1, '#050813'); break;
            }
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, width, height);
        }

        function dibujarFondoGradiente(ctx, mapa) {
            dibujarFondoGradienteEn(ctx, mapa, mapa.width, mapa.height);
        }

        function dibujarFondoExteriorViewport(mapa) {
            if (!mapa) {
                context.fillStyle = '#1c2028';
                context.fillRect(0, 0, canvas.width, canvas.height);
                return;
            }
            if (global.EstadiosArte && global.EstadiosArte.esEstadioClub(mapa)) {
                context.fillStyle = global.EstadiosArte.obtenerColorExterior(mapa) || '#1c2028';
                context.fillRect(0, 0, canvas.width, canvas.height);
                return;
            }
            if (mapa.hbs) {
                const bg = mapa.bg || {};
                context.fillStyle = bg.type === 'hockey' ? '#555555' : (bg.color || '#718c5a');
                context.fillRect(0, 0, canvas.width, canvas.height);
                return;
            }
            dibujarFondoGradienteEn(context, mapa, canvas.width, canvas.height);
        }

        function dibujarFondoTematicoAnimacion(mapa, timestamp) {
            const theme = mapa.theme;
            if (theme === 'haxball') return;
            const time = timestamp * 0.001;
            const width = mapa.width;
            const height = mapa.height;
            const twoPi = Math.PI * 2;

            if (theme === 'classic') {
                context.fillStyle = 'rgba(255,255,255,0.14)';
                for (let i = 0; i < 14; i++) {
                    const x = ((i * 91 + time * 18) % (width + 50)) - 25;
                    const y = ((i * 53 + time * 14) % (height + 30)) - 15;
                    context.fillRect(x, y, 4, 4);
                }
            } else if (theme === 'street') {
                context.fillStyle = 'rgba(255, 159, 67, 0.14)';
                for (let i = -2; i < 12; i++) {
                    const offset = (time * 120 + i * 120) % (width + 200);
                    context.fillRect(offset - 90, 0, 28, height);
                }
            } else if (theme === 'frozen') {
                context.fillStyle = 'rgba(255,255,255,0.7)';
                context.beginPath();
                for (let i = 0; i < 28; i++) {
                    const x = ((i * 113 + time * 28) % (width + 40)) - 20;
                    const y = ((i * 71 + time * (18 + (i % 3) * 7)) % (height + 30)) - 15;
                    const r = 2 + (i % 3);
                    context.moveTo(x + r, y);
                    context.arc(x, y, r, 0, twoPi);
                }
                context.fill();
            } else if (theme === 'desert') {
                context.strokeStyle = 'rgba(245, 158, 11, 0.34)';
                context.lineWidth = 2;
                context.beginPath();
                for (let i = 0; i < 10; i++) {
                    const y = height * 0.2 + i * (height / 10);
                    context.moveTo(-15, y + 18);
                    for (let x = -15; x <= width + 15; x += 26) {
                        const wave = Math.sin((x * 0.04) + time * 1.2 + i) * 16;
                        context.lineTo(x, y + wave);
                    }
                }
                context.stroke();
            } else if (theme === 'champions') {
                context.fillStyle = 'rgba(255,255,255,0.06)';
                for (let i = 0; i < 8; i++) {
                    const x = ((i * 170 + time * 80) % (width + 160)) - 80;
                    context.fillRect(x, 0, 34, height);
                }
            } else if (theme === 'cyberpunk') {
                context.strokeStyle = 'rgba(0,255,204,0.26)';
                context.beginPath();
                for (let i = 0; i < 12; i++) {
                    const y = (i * 56 + time * 35) % (height + 35);
                    context.moveTo(0, y);
                    context.lineTo(width, y + Math.sin(time + i) * 10);
                }
                context.stroke();
            } else if (theme === 'micro') {
                context.fillStyle = 'rgba(251, 191, 36, 0.26)';
                context.beginPath();
                for (let i = 0; i < 24; i++) {
                    const x = ((i * 55 + time * 26) % (width + 20)) - 10;
                    const y = ((i * 41 + time * 16) % (height + 20)) - 10;
                    const r = 2 + (i % 3);
                    context.moveTo(x + r, y);
                    context.arc(x, y, r, 0, twoPi);
                }
                context.fill();
            } else if (theme === 'titan') {
                context.strokeStyle = 'rgba(245, 158, 11, 0.16)';
                context.lineWidth = 2;
                context.beginPath();
                for (let i = 0; i < 6; i++) {
                    const radius = 110 + i * 40 + Math.sin(time + i) * 20;
                    const x = width * 0.5 + Math.sin(time * 0.7 + i) * (width * 0.25);
                    const y = height * 0.5 + Math.cos(time * 0.8 + i) * (height * 0.18);
                    context.moveTo(x + radius, y);
                    context.arc(x, y, radius, 0, twoPi);
                }
                context.stroke();
            } else if (theme === 'tunnel') {
                context.strokeStyle = 'rgba(186, 230, 253, 0.30)';
                context.beginPath();
                for (let i = 0; i < 9; i++) {
                    const offset = ((time * 80 + i * 90) % (width + 60)) - 30;
                    context.moveTo(offset, height * 0.2);
                    context.lineTo(offset + 80, height * 0.8);
                }
                context.stroke();
            } else if (theme === 'volcanic') {
                context.fillStyle = 'rgba(251, 146, 60, 0.28)';
                context.beginPath();
                for (let i = 0; i < 24; i++) {
                    const x = ((i * 91 + time * 42) % (width + 30)) - 15;
                    const y = ((i * 64 + time * (18 + (i % 2) * 12)) % (height + 28)) - 14;
                    const r = 2 + (i % 4);
                    context.moveTo(x + r, y);
                    context.arc(x, y, r, 0, twoPi);
                }
                context.fill();
            }
        }

        function dibujarEfectosCancha(estado, timestamp) {
            const mapa = estado.mapa;
            if (mapa.theme === 'haxball') return;
            const field = estado.field;
            const width = field.right - field.left;
            const height = field.bottom - field.top;
            const time = timestamp * 0.001;
            const twoPi = Math.PI * 2;

            context.save();
            context.beginPath();
            context.rect(field.left, field.top, width, height);
            context.clip();

            switch (mapa.theme) {
                case 'frozen':
                    context.fillStyle = 'rgba(255,255,255,0.58)';
                    context.beginPath();
                    for (let i = 0; i < 45; i++) {
                        const x = field.left + ((i * 89 + time * 32) % width);
                        const y = field.top + ((i * 67 + time * (26 + (i % 4) * 8)) % height);
                        const r = 2 + (i % 3);
                        context.moveTo(x + r, y);
                        context.arc(x, y, r, 0, twoPi);
                    }
                    context.fill();
                    break;
                case 'desert':
                    context.strokeStyle = 'rgba(255,255,255,0.34)';
                    context.lineWidth = 1.5;
                    context.beginPath();
                    for (let i = 0; i < 14; i++) {
                        const y = field.top + (i / 14) * height;
                        context.moveTo(field.left, y);
                        for (let x = field.left; x <= field.right; x += 26) {
                            const wave = Math.sin((x * 0.045) + time * 1.8 + i) * 10;
                            context.lineTo(x, y + wave);
                        }
                    }
                    context.stroke();
                    break;
                case 'street':
                    context.fillStyle = 'rgba(255,255,255,0.16)';
                    for (let i = 0; i < 16; i++) {
                        const y = field.top + ((i * 61 + time * 36) % height);
                        context.fillRect(field.left, y, width, 2);
                    }
                    break;
                case 'champions':
                    context.fillStyle = 'rgba(255,255,255,0.10)';
                    for (let i = 0; i < 9; i++) {
                        const x = field.left + ((i * 160 + time * 70) % width);
                        context.fillRect(x, field.top, 18, height);
                    }
                    break;
                case 'cyberpunk':
                    context.fillStyle = 'rgba(0,255,204,0.28)';
                    for (let i = 0; i < 20; i++) {
                        const x = field.left + ((i * 75 + time * 170) % width);
                        const y = field.top + (i % 2) * 18 + Math.sin(time + i) * 10;
                        context.fillRect(x, y, 8, height * 0.2);
                    }
                    break;
                case 'micro':
                    context.fillStyle = 'rgba(255,255,255,0.30)';
                    context.beginPath();
                    for (let i = 0; i < 24; i++) {
                        const x = field.left + ((i * 31 + time * 58) % width);
                        const y = field.top + ((i * 41 + time * 28) % height);
                        const r = 2 + (i % 3);
                        context.moveTo(x + r, y);
                        context.arc(x, y, r, 0, twoPi);
                    }
                    context.fill();
                    break;
                case 'titan':
                    context.strokeStyle = 'rgba(255,255,255,0.12)';
                    context.lineWidth = 2;
                    context.beginPath();
                    for (let i = 0; i < 7; i++) {
                        const radius = 32 + i * 14 + Math.sin(time * 1.2 + i) * 12;
                        const x = field.left + width * 0.5 + Math.sin(time * 0.8 + i) * (width * 0.2);
                        const y = field.top + height * 0.5 + Math.cos(time * 0.9 + i) * (height * 0.22);
                        context.moveTo(x + radius, y);
                        context.arc(x, y, radius, 0, twoPi);
                    }
                    context.stroke();
                    break;
                case 'tunnel':
                    context.strokeStyle = 'rgba(186,230,253,0.22)';
                    context.beginPath();
                    for (let i = 0; i < 12; i++) {
                        const x = field.left + ((i * 90 + time * 120) % width);
                        context.moveTo(x, field.top);
                        context.lineTo(x + 30, field.bottom);
                    }
                    context.stroke();
                    break;
                case 'volcanic':
                    context.fillStyle = 'rgba(251, 146, 60, 0.26)';
                    context.beginPath();
                    for (let i = 0; i < 32; i++) {
                        const x = field.left + ((i * 49 + time * 52) % width);
                        const y = field.top + ((i * 26 + time * 32) % height);
                        const r = 2 + (i % 4);
                        context.moveTo(x + r, y);
                        context.arc(x, y, r, 0, twoPi);
                    }
                    context.fill();
                    break;
                default:
                    context.fillStyle = 'rgba(255,255,255,0.18)';
                    for (let i = 0; i < 18; i++) {
                        const x = field.left + ((i * 70 + time * 22) % width);
                        const y = field.top + ((i * 53 + time * 18) % height);
                        context.fillRect(x, y, 6, 6);
                    }
            }

            context.restore();
        }

        // Escala del mapa (ver fisica-haxball.js): el canvas mide lo mismo que el mapa
        // y se achica por CSS, así que los grosores fijos en px se multiplican por
        // esto para que en mapas grandes se vean como en el de referencia.
        function escalaDe(estado) {
            return (estado && estado.mapa && estado.mapa.escala) || 1;
        }

        function trazarRectRedondeado(x, y, w, h, r) {
            const rad = Math.max(0, Math.min(r || 0, w / 2, h / 2));
            context.beginPath();
            if (context.roundRect) {
                context.roundRect(x, y, w, h, rad);
            } else {
                context.moveTo(x + rad, y);
                context.lineTo(x + w - rad, y);
                context.quadraticCurveTo(x + w, y, x + w, y + rad);
                context.lineTo(x + w, y + h - rad);
                context.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
                context.lineTo(x + rad, y + h);
                context.quadraticCurveTo(x, y + h, x, y + h - rad);
                context.lineTo(x, y + rad);
                context.quadraticCurveTo(x, y, x + rad, y);
                context.closePath();
            }
        }

        function renderizarCanchaHbs(ctx, mapa) {
            const w = mapa.width;
            const h = mapa.height;
            const bg = mapa.bg || {};
            const cx = w / 2;
            const cy = h / 2;
            const sHbs = Math.max(1, mapa.escalaMovil || mapa.escala || 1);

            const outerColor = bg.type === 'hockey'
                ? '#555555'
                : (bg.color || '#718c5a');
            ctx.fillStyle = outerColor;
            ctx.fillRect(0, 0, w, h);

            if (bg.width > 0 && bg.height > 0) {
                const fx = cx - bg.width / 2;
                const fy = cy - bg.height / 2;
                const fw = bg.width;
                const fh = bg.height;
                const rad = Math.max(0, Math.min(bg.cornerRadius || 0, fw / 2, fh / 2));
                const franja = Math.max(32, Math.round((fw / 14) / 2) * 2);

                ctx.save();
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, rad);
                else ctx.rect(fx, fy, fw, fh);
                ctx.clip();

                if (bg.type === 'hockey') {
                    ctx.fillStyle = bg.color || '#4a5058';
                    ctx.fillRect(fx, fy, fw, fh);
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
                    for (let x = fx; x < fx + fw; x += franja) {
                        ctx.fillRect(x, fy, franja * 0.5, fh);
                    }
                } else {
                    ctx.fillStyle = bg.color || '#718c5a';
                    ctx.fillRect(fx, fy, fw, fh);
                    ctx.fillStyle = 'rgba(0, 0, 0, 0.055)';
                    for (let x = fx; x < fx + fw; x += franja) {
                        ctx.fillRect(x, fy, franja * 0.5, fh);
                    }
                }

                ctx.strokeStyle = bg.type === 'hockey' ? 'rgba(226, 232, 240, 0.45)' : '#c7e6bd';
                ctx.lineWidth = 3 * sHbs;
                ctx.beginPath();
                ctx.moveTo(cx, fy);
                ctx.lineTo(cx, fy + fh);
                ctx.stroke();

                if (bg.kickOffRadius > 0) {
                    ctx.beginPath();
                    ctx.arc(cx, cy, bg.kickOffRadius, 0, Math.PI * 2);
                    ctx.stroke();
                }

                if (Number.isFinite(bg.goalLine) && bg.goalLine > 0) {
                    ctx.beginPath();
                    ctx.moveTo(cx - bg.goalLine, fy);
                    ctx.lineTo(cx - bg.goalLine, fy + fh);
                    ctx.moveTo(cx + bg.goalLine, fy);
                    ctx.lineTo(cx + bg.goalLine, fy + fh);
                    ctx.stroke();
                }

                ctx.restore();

                ctx.strokeStyle = bg.type === 'hockey' ? 'rgba(226, 232, 240, 0.55)' : '#c7e6bd';
                ctx.lineWidth = 3 * sHbs;
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, rad);
                else ctx.rect(fx, fy, fw, fh);
                ctx.stroke();
            }

            (mapa.segments || []).forEach(seg => {
                if (!seg.vis || !seg.color) return;
                ctx.save();
                ctx.strokeStyle = seg.color;
                ctx.lineWidth = 3 * sHbs;
                ctx.lineCap = 'round';
                ctx.beginPath();
                if (seg.arc) {
                    ctx.arc(seg.arc.cx, seg.arc.cy, seg.arc.radius, seg.arc.a0, seg.arc.a1, !!seg.arc.anticlockwise);
                } else {
                    ctx.moveTo(seg.x0, seg.y0);
                    ctx.lineTo(seg.x1, seg.y1);
                }
                ctx.stroke();
                ctx.restore();
            });

            (mapa.discs || []).forEach(disc => {
                if (!disc.color || disc.radius >= 2500) return;
                ctx.save();
                ctx.beginPath();
                ctx.arc(disc.x, disc.y, disc.radius, 0, Math.PI * 2);
                ctx.fillStyle = disc.color;
                ctx.fill();
                ctx.strokeStyle = '#000';
                ctx.lineWidth = 2 * sHbs;
                ctx.stroke();
                ctx.restore();
            });
        }

        function dibujarCanchaHbs(estado) {
            const mapa = estado.mapa;
            const w = mapa.width;
            const h = mapa.height;
            const clave = `${mapa.id}|${w}|${h}|${mapa.escala || 1}`;

            if (!cacheHbs || cacheHbs.clave !== clave) {
                const offScale = Math.min(1, 2560 / Math.max(1, w));
                const off = document.createElement('canvas');
                off.width = Math.max(1, Math.round(w * offScale));
                off.height = Math.max(1, Math.round(h * offScale));
                const offCtx = off.getContext('2d');
                if (offCtx) {
                    offCtx.scale(offScale, offScale);
                    renderizarCanchaHbs(offCtx, mapa);
                }
                cacheHbs = { clave, canvas: off };
            }

            context.drawImage(cacheHbs.canvas, 0, 0, w, h);
        }

        function dibujarCanchaClasicaBase(ctx, estado) {
            const mapa = estado.mapa;
            const escala = escalaDe(estado);
            const field = estado.field;
            const profundidad = mapa.profundidadArco;
            const centerX = mapa.width / 2;
            const centerY = mapa.height / 2;
            const altoArco = estado.goalBottom - estado.goalTop;
            const anchoCampo = field.right - field.left;
            const altoCampo = field.bottom - field.top;

            // Franja verde natural alrededor de las líneas (césped clásico exterior inmediato)
            const apron = 14 * escala;
            ctx.fillStyle = mapa.bg || '#4e773b';
            ctx.fillRect(field.left - apron, field.top - apron, anchoCampo + apron * 2, altoCampo + apron * 2);

            // Fondo de los arcos y césped principal con franjas clásicas
            ctx.fillStyle = mapa.goalBg || 'rgba(15, 23, 42, 0.36)';
            ctx.fillRect(field.left - profundidad, estado.goalTop, profundidad, altoArco);
            ctx.fillRect(field.right, estado.goalTop, profundidad, altoArco);
            ctx.fillStyle = mapa.fieldColor || '#568142';
            ctx.fillRect(field.left, field.top, anchoCampo, altoCampo);

            ctx.save();
            ctx.beginPath();
            ctx.rect(field.left, field.top, anchoCampo, altoCampo);
            ctx.clip();
            const franja = Math.max(64 * escala, anchoCampo / 18);
            ctx.fillStyle = 'rgba(0, 0, 0, .048)';
            for (let x = field.left; x < field.right; x += franja * 2) {
                ctx.fillRect(x, field.top, Math.min(franja, field.right - x), altoCampo);
            }
            ctx.restore();

            // Líneas blancas clásicas de la cancha
            const lineColor = mapa.lineColor || '#ffffff';
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = 3 * escala;
            ctx.strokeRect(field.left, field.top, anchoCampo, altoCampo);
            ctx.beginPath();
            ctx.moveTo(centerX, field.top);
            ctx.lineTo(centerX, field.bottom);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(centerX, centerY, mapa.radioSaque, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(centerX, centerY, 3 * escala, 0, Math.PI * 2);
            ctx.fillStyle = lineColor;
            ctx.fill();

            // Arcos sutiles de córner
            const rCorner = 12 * escala;
            ctx.lineWidth = 2 * escala;
            [
                [field.left, field.top, 0, Math.PI / 2],
                [field.right, field.top, Math.PI / 2, Math.PI],
                [field.right, field.bottom, Math.PI, Math.PI * 1.5],
                [field.left, field.bottom, Math.PI * 1.5, Math.PI * 2]
            ].forEach(([cx, cy, a0, a1]) => {
                ctx.beginPath();
                ctx.arc(cx, cy, rCorner, a0, a1);
                ctx.stroke();
            });
        }

        function dibujarEstadioClub(estado, animado = true, enGol = false, ahora = performance.now()) {
            const mapa = estado.mapa;
            const w = mapa.width;
            const h = mapa.height;
            const escala = escalaDe(estado);
            const clave = `${mapa.id}|${w}|${h}|${escala}|${estado.field.left}|${estado.field.top}|${estado.goalTop}|${mapa.profundidadArco}`;

            if (!cacheEstadio || cacheEstadio.clave !== clave) {
                const { off, offCtx } = crearCanvasOffscreen(w, h);
                if (offCtx) {
                    global.EstadiosArte.renderizarEstadioClubBase(offCtx, mapa);
                    dibujarCanchaClasicaBase(offCtx, estado);
                    dibujarRedesEn(offCtx, estado);
                }
                cacheEstadio = { clave, canvas: off };
            }

            context.drawImage(cacheEstadio.canvas, 0, 0, w, h);
            if (animado) {
                global.EstadiosArte.dibujarAnimacionEstadio(context, mapa, ahora, enGol);
            }
        }

        function dibujarLineasCanchaClasica(ctx, estado) {
            const mapa = estado.mapa;
            const escala = escalaDe(estado);
            const field = estado.field;
            const centerX = mapa.width * 0.5;
            const centerY = mapa.height * 0.5;
            const lineColor = mapa.lineColor || '#fff';

            ctx.strokeStyle = lineColor;
            ctx.lineWidth = 3 * escala;
            ctx.strokeRect(field.left, field.top, field.right - field.left, field.bottom - field.top);
            ctx.beginPath();
            ctx.moveTo(centerX, field.top);
            ctx.lineTo(centerX, field.bottom);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(centerX, centerY, mapa.radioSaque, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(centerX, centerY, 3 * escala, 0, Math.PI * 2);
            ctx.fillStyle = lineColor;
            ctx.fill();
        }

        function dibujarCancha(estado, animado = true, enGol = false, ahora = performance.now()) {
            if (estado && estado.mapa && estado.mapa.hbs) {
                dibujarCanchaHbs(estado);
                return;
            }
            if (estado && estado.mapa && global.EstadiosArte && global.EstadiosArte.esEstadioClub(estado.mapa)) {
                dibujarEstadioClub(estado, animado, enGol, ahora);
                return;
            }
            const mapa = estado.mapa;
            const w = mapa.width;
            const h = mapa.height;
            const escala = escalaDe(estado);
            const field = estado.field;
            const profundidad = mapa.profundidadArco;
            const altoArco = estado.goalBottom - estado.goalTop;
            const esHaxball = mapa.theme === 'haxball';
            const clave = `${mapa.id || ''}|${mapa.theme}|${mapa.bg || ''}|${mapa.fieldColor || ''}|${mapa.lineColor || ''}|${mapa.goalBg || ''}|${w}|${h}|${escala}|${field.left}|${field.top}|${estado.goalTop}|${profundidad}`;

            if (!cacheTemaBase || cacheTemaBase.clave !== clave) {
                const { off: baseOff, offCtx: baseCtx } = crearCanvasOffscreen(w, h);
                if (baseCtx) {
                    dibujarFondoGradiente(baseCtx, mapa);
                    baseCtx.fillStyle = mapa.goalBg || '#0b1220';
                    baseCtx.fillRect(field.left - profundidad, estado.goalTop, profundidad, altoArco);
                    baseCtx.fillRect(field.right, estado.goalTop, profundidad, altoArco);
                    baseCtx.fillStyle = mapa.fieldColor || '#273444';
                    baseCtx.fillRect(field.left, field.top, field.right - field.left, field.bottom - field.top);
                    if (esHaxball) {
                        const franja = 64;
                        baseCtx.fillStyle = 'rgba(0, 0, 0, .045)';
                        for (let x = field.left; x < field.right; x += franja * 2) {
                            baseCtx.fillRect(x, field.top, Math.min(franja, field.right - x), field.bottom - field.top);
                        }
                        dibujarLineasCanchaClasica(baseCtx, estado);
                        dibujarRedesEn(baseCtx, estado);
                    }
                }
                cacheTemaBase = { clave, canvas: baseOff };

                if (!esHaxball) {
                    const { off: linOff, offCtx: linCtx } = crearCanvasOffscreen(w, h);
                    if (linCtx) {
                        dibujarLineasCanchaClasica(linCtx, estado);
                        dibujarRedesEn(linCtx, estado);
                    }
                    cacheTemaLineas = { clave, canvas: linOff };
                } else {
                    cacheTemaLineas = null;
                }
            }

            context.drawImage(cacheTemaBase.canvas, 0, 0, w, h);
            if (!esHaxball) {
                if (animado) {
                    dibujarFondoTematicoAnimacion(mapa, ahora);
                    dibujarEfectosCancha(estado, ahora);
                }
                if (cacheTemaLineas && cacheTemaLineas.clave === clave) {
                    context.drawImage(cacheTemaLineas.canvas, 0, 0, w, h);
                }
            }
        }

        function dibujarRedesEn(ctx, estado) {
            const { field, goalTop, goalBottom, mapa } = estado;
            const profundidad = mapa.profundidadArco;
            const escala = escalaDe(estado);
            const paso = Math.max(8, 11 * escala);

            ctx.save();
            // Malla sutil de red dentro de los arcos en un único path/stroke
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.lineWidth = 1 * escala;
            ctx.beginPath();
            const lMin = field.left - profundidad;
            const lMax = field.left;
            for (let x = lMin; x <= lMax; x += paso) {
                ctx.moveTo(x, goalTop);
                ctx.lineTo(x, goalBottom);
            }
            for (let y = goalTop; y <= goalBottom; y += paso) {
                ctx.moveTo(lMin, y);
                ctx.lineTo(lMax, y);
            }
            const rMin = field.right;
            const rMax = field.right + profundidad;
            for (let x = rMin; x <= rMax; x += paso) {
                ctx.moveTo(x, goalTop);
                ctx.lineTo(x, goalBottom);
            }
            for (let y = goalTop; y <= goalBottom; y += paso) {
                ctx.moveTo(rMin, y);
                ctx.lineTo(rMax, y);
            }
            ctx.stroke();

            ctx.strokeStyle = '#000';
            ctx.lineWidth = 2 * escala;
            ctx.beginPath();
            ctx.moveTo(field.left, goalTop);
            ctx.lineTo(lMin, goalTop);
            ctx.lineTo(lMin, goalBottom);
            ctx.lineTo(field.left, goalBottom);
            ctx.moveTo(field.right, goalTop);
            ctx.lineTo(rMax, goalTop);
            ctx.lineTo(rMax, goalBottom);
            ctx.lineTo(field.right, goalBottom);
            ctx.stroke();
            ctx.restore();
        }

        function dibujarPostes(estado) {
            if (estado && estado.mapa && estado.mapa.hbs) return;
            const escala = escalaDe(estado);
            const postes = estado.postes;
            const twoPi = Math.PI * 2;
            context.strokeStyle = '#000';
            context.lineWidth = 2 * escala;
            for (let i = 0; i < postes.length; i += 1) {
                const poste = postes[i];
                context.beginPath();
                context.arc(poste.x, poste.y, poste.r, 0, twoPi);
                context.fillStyle = poste.lado === 'izquierdo' ? '#ffcccc' : '#ccccff';
                context.fill();
                context.stroke();
            }
        }

        function dibujarPelota(ball, escala = 1, ahora = 0) {
            const powerCharge = Number(ball.powerCharge) || 0;
            const powerActive = !!ball.powerActive;
            const spin = Number(ball.spin) || 0;
            const conPower = powerActive || powerCharge > 0.14;

            if (conPower) {
                const intensidad = powerActive ? 1 : Math.min(1, powerCharge);
                const pulso = (Math.sin(ahora * 0.018) + 1) * 0.5;
                context.save();
                context.beginPath();
                context.arc(ball.x, ball.y, ball.r + (3.2 + intensidad * 4.5 + pulso * 2.2) * escala, 0, Math.PI * 2);
                context.strokeStyle = powerActive || intensidad >= 0.95
                    ? `rgba(255, 72, 46, ${0.48 + pulso * 0.36})`
                    : `rgba(251, 191, 36, ${0.32 + intensidad * 0.4})`;
                context.lineWidth = (2.2 + intensidad * 1.8) * escala;
                context.stroke();
                context.restore();
            }

            if (Math.abs(spin) > 0.15) {
                const dir = spin >= 0 ? 1 : -1;
                const angBase = (ahora * 0.012 * dir * (0.8 + Math.abs(spin) * 0.6)) % (Math.PI * 2);
                const alphaSpin = Math.min(0.82, 0.25 + Math.abs(spin) * 0.45);
                context.save();
                context.strokeStyle = `rgba(56, 189, 248, ${alphaSpin})`;
                context.lineWidth = 2.1 * escala;
                context.lineCap = 'round';
                const rArc = ball.r + 3.6 * escala;
                context.beginPath();
                context.arc(ball.x, ball.y, rArc, angBase, angBase + Math.PI * 0.55);
                context.stroke();
                context.beginPath();
                context.arc(ball.x, ball.y, rArc, angBase + Math.PI, angBase + Math.PI * 1.55);
                context.stroke();
                context.restore();
            }

            let fillBall = ball.color || '#f8fafc';
            if (powerActive || powerCharge >= 0.95) {
                fillBall = '#ff4d2e';
            } else if (powerCharge > 0.55) {
                fillBall = '#fb923c';
            } else if (powerCharge > 0.18) {
                fillBall = '#fde047';
            }

            context.beginPath();
            context.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
            context.fillStyle = fillBall;
            context.fill();
            if (ball.ownerId) {
                context.save();
                context.beginPath();
                context.arc(ball.x - ball.r * 0.25, ball.y - ball.r * 0.25, ball.r * 0.34, 0, Math.PI * 2);
                context.fillStyle = 'rgba(255, 255, 255, 0.45)';
                context.fill();
                context.restore();
            }
            context.beginPath();
            context.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
            context.strokeStyle = conPower ? '#450a0a' : '#0f172a';
            context.lineWidth = 2 * escala;
            context.stroke();
        }

        function dibujarReglasEspecialesMundo(estado, escala, ahora) {
            const rs = estado && estado.rs;
            const parada = rs && rs.parada;
            if (!parada) return;
            const esRojo = parada.equipo === 'red';
            const color = esRojo ? 'rgba(244, 63, 94, 0.78)' : 'rgba(56, 189, 248, 0.82)';
            const fillColor = esRojo ? 'rgba(244, 63, 94, 0.08)' : 'rgba(56, 189, 248, 0.08)';
            const dashOffset = -(ahora * 0.025) % 24;
            context.save();
            context.beginPath();
            context.arc(parada.x, parada.y, Math.max(18, parada.r), 0, Math.PI * 2);
            context.fillStyle = fillColor;
            context.fill();
            context.setLineDash([10 * escala, 8 * escala]);
            context.lineDashOffset = dashOffset;
            context.strokeStyle = color;
            context.lineWidth = 2.6 * escala;
            context.stroke();
            context.setLineDash([]);
            context.beginPath();
            context.arc(parada.x, parada.y, 4 * escala, 0, Math.PI * 2);
            context.fillStyle = color;
            context.fill();
            context.restore();
        }

        function dibujarBannerReglasEspeciales(estado) {
            const rs = estado && estado.rs;
            const banner = rs && rs.banner;
            if (!banner || !banner.texto) return;
            const edad = Number(banner.edadMs) || 0;
            const duracion = 2400;
            if (edad >= duracion) return;
            const entrada = Math.min(1, edad / 180);
            const salida = edad > duracion - 450 ? Math.max(0, (duracion - edad) / 450) : 1;
            const alpha = Math.max(0, Math.min(entrada, salida));
            if (alpha <= 0.02) return;

            const texto = String(banner.texto).toUpperCase();
            const parada = rs && rs.parada;
            const accent = parada && parada.equipo === 'red'
                ? '#f43f5e'
                : (parada && parada.equipo === 'blue' ? '#38bdf8' : '#fbbf24');

            context.save();
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.globalAlpha = alpha;
            const fontSize = Math.max(13, Math.min(18, Math.round(canvas.width * 0.015)));
            context.font = `800 ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
            const textW = context.measureText(texto).width;
            const padX = 18;
            const boxW = textW + padX * 2 + 12;
            const boxH = fontSize + 18;
            const x = (canvas.width - boxW) * 0.5;
            const y = Math.max(66, Math.round(canvas.height * 0.095));

            trazarRectRedondeado(x, y, boxW, boxH, 10);
            context.fillStyle = 'rgba(10, 14, 24, 0.84)';
            context.fill();
            context.strokeStyle = accent;
            context.lineWidth = 1.6;
            context.stroke();

            context.beginPath();
            context.arc(x + 14, y + boxH * 0.5, 4, 0, Math.PI * 2);
            context.fillStyle = accent;
            context.fill();

            context.fillStyle = '#f8fafc';
            context.textAlign = 'left';
            context.textBaseline = 'middle';
            context.fillText(texto, x + 26, y + boxH * 0.5 + 0.5);
            context.restore();
        }

        function obtenerColorPower(power) {
            if (power === 'BIG') return '#ff9f43';
            if (power === 'SUPER_KICK') return '#ff0055';
            return COLOR_RAPIDEZ;
        }

        function obtenerIconoPower(power) {
            if (power === 'BIG') return '🛡️';
            if (power === 'SUPER_KICK') return '🥊';
            return '';
        }

        // Rayo de la rapidez (polígono en un cuadro de -1 a 1): se dibuja en vez de
        // usar el emoji ⚡, que salía amarillo sobre dorado y en Linux depende de la
        // fuente instalada.
        const RAYO = [[0.1, -1], [-0.9, 0.2], [0, 0.2], [-0.1, 1], [0.9, -0.2], [0, -0.2]];

        /**
         * Power-up de rapidez pensado para el monitor de la cabina: disco negro con
         * un rayo amarillo grande (el contraste más fuerte, se ve en las canchas
         * claras y en las oscuras) y un halo que late para llamar la atención.
         */
        function dibujarPowerUpRapidez(powerUp, escala, ahora) {
            const { x, y, r } = powerUp;
            const pulso = (Math.sin(ahora * 0.0095) + 1) * 0.5;
            context.save();
            context.beginPath();
            context.arc(x, y, r + (4 + pulso * 5) * escala, 0, Math.PI * 2);
            context.strokeStyle = `rgba(255, 230, 0, ${0.35 + pulso * 0.55})`;
            context.lineWidth = 4 * escala;
            context.stroke();

            context.beginPath();
            context.arc(x, y, r, 0, Math.PI * 2);
            context.fillStyle = '#0a0a0a';
            context.fill();
            context.strokeStyle = COLOR_RAPIDEZ;
            context.lineWidth = 2 * escala;
            context.stroke();

            const tamano = r * 0.72;
            context.beginPath();
            for (let indice = 0; indice < RAYO.length; indice += 1) {
                const pt = RAYO[indice];
                if (indice === 0) context.moveTo(x + pt[0] * tamano, y + pt[1] * tamano);
                else context.lineTo(x + pt[0] * tamano, y + pt[1] * tamano);
            }
            context.closePath();
            context.fillStyle = COLOR_RAPIDEZ;
            context.fill();
            context.restore();
        }

        function dibujarPowerUps(estado, ahora) {
            const list = estado.activePowerUps;
            if (!list || !list.length) return;
            const escala = escalaDe(estado);
            const twoPi = Math.PI * 2;
            for (let i = 0; i < list.length; i += 1) {
                const powerUp = list[i];
                if (powerUp.type === 'SPEED') {
                    dibujarPowerUpRapidez(powerUp, escala, ahora);
                    continue;
                }
                context.beginPath();
                context.arc(powerUp.x, powerUp.y, powerUp.r, 0, twoPi);
                context.fillStyle = obtenerColorPower(powerUp.type);
                context.globalAlpha = 0.9;
                context.fill();
                context.globalAlpha = 1;
                context.strokeStyle = '#fff';
                context.lineWidth = 3 * escala;
                context.stroke();
                context.fillStyle = '#fff';
                const fpx = Math.round(powerUp.r * 16 / 15);
                if (fpx !== lastPowerFontPx) {
                    lastPowerFontPx = fpx;
                    lastPowerFontStr = `700 ${fpx}px Arial`;
                }
                context.font = lastPowerFontStr;
                context.textAlign = 'center';
                context.textBaseline = 'middle';
                context.fillText(obtenerIconoPower(powerUp.type), powerUp.x, powerUp.y);
            }
        }

        function actualizarEfectosVisuales(estado, deltaMs) {
            const tiempo = Math.max(0, deltaMs || 0);
            const impacto = estado.lastPowerImpact;
            if (impacto && impacto.id !== efectosVisuales.ultimoImpactoId) {
                efectosVisuales.ultimoImpactoId = impacto.id;
                efectosVisuales.explosiones.push({ x: impacto.x, y: impacto.y, edad: 0, escala: escalaDe(estado) });
            }

            const players = estado.players;
            const escala = escalaDe(estado);
            for (let i = 0; i < players.length; i += 1) {
                const player = players[i];
                const anterior = efectosVisuales.posiciones[player.id];
                const poderes = player.poderes && player.poderes.length ? player.poderes : (player.activePower ? [player.activePower] : null);
                if (poderes && anterior) {
                    const dxM = player.x - anterior.x;
                    const dyM = player.y - anterior.y;
                    if (dxM * dxM + dyM * dyM > 0.25) {
                        const tipoEstela = poderes.includes('SPEED') ? 'SPEED' : (poderes.includes('BIG') ? 'BIG' : null);
                        if (tipoEstela) {
                            const estela = efectosVisuales.estelas[player.id] || (efectosVisuales.estelas[player.id] = []);
                            let dejarMarca = tipoEstela === 'SPEED';
                            if (!dejarMarca) {
                                const ultimoRastro = estela[estela.length - 1];
                                if (!ultimoRastro) {
                                    dejarMarca = true;
                                } else {
                                    const dxR = player.x - ultimoRastro.x;
                                    const dyR = player.y - ultimoRastro.y;
                                    const minDist = player.r * 1.8;
                                    dejarMarca = (dxR * dxR + dyR * dyR) > minDist * minDist;
                                }
                            }
                            if (dejarMarca) {
                                estela.push({
                                    x: anterior.x,
                                    y: anterior.y,
                                    radio: player.r,
                                    escala,
                                    tipo: tipoEstela,
                                    edad: 0,
                                    variante: estela.length % 3
                                });
                            }
                        }
                    }
                }
                if (anterior) {
                    anterior.x = player.x;
                    anterior.y = player.y;
                } else {
                    efectosVisuales.posiciones[player.id] = { x: player.x, y: player.y };
                }
            }

            const estelas = efectosVisuales.estelas;
            for (const id in estelas) {
                const estela = estelas[id];
                if (!estela.length) continue;
                let write = 0;
                for (let i = 0; i < estela.length; i += 1) {
                    const rastro = estela[i];
                    rastro.edad += tiempo;
                    const lim = rastro.tipo === 'BIG' ? duracionGrietasMs : duracionEstelaRapidezMs;
                    if (rastro.edad < lim) {
                        estela[write++] = rastro;
                    }
                }
                estela.length = write;
            }
            const explosiones = efectosVisuales.explosiones;
            if (explosiones.length) {
                let writeExp = 0;
                for (let i = 0; i < explosiones.length; i += 1) {
                    const ex = explosiones[i];
                    ex.edad += tiempo;
                    if (ex.edad < duracionExplosionMs) {
                        explosiones[writeExp++] = ex;
                    }
                }
                explosiones.length = writeExp;
            }
        }

        function dibujarEstela(estela) {
            if (!estela.length) return;
            const twoPi = Math.PI * 2;
            for (let idx = 0; idx < estela.length; idx += 1) {
                const rastro = estela[idx];
                const duracion = rastro.tipo === 'BIG' ? duracionGrietasMs : duracionEstelaRapidezMs;
                const alphaBase = rastro.tipo === 'BIG' ? 0.72 : 0.42;
                const alpha = alphaBase * (1 - rastro.edad / duracion);
                const escala = rastro.escala || 1;
                context.save();
                context.globalAlpha = alpha;
                if (rastro.tipo === 'SPEED') {
                    context.beginPath();
                    context.arc(rastro.x, rastro.y, Math.max(8 * escala, rastro.radio * .72), 0, twoPi);
                    context.fillStyle = '#ffe066';
                    context.fill();
                } else {
                    const radio = rastro.radio * (.62 + rastro.variante * .1);
                    context.fillStyle = '#4a3528';
                    context.strokeStyle = '#d8a879';
                    context.lineWidth = 2.8 * escala;
                    context.beginPath();
                    for (let indice = 0; indice < 10; indice += 1) {
                        const angulo = indice / 10 * twoPi;
                        const variacion = 1 + ((indice + rastro.variante) % 3 - 1) * .16;
                        const x = rastro.x + Math.cos(angulo) * radio * variacion;
                        const y = rastro.y + Math.sin(angulo) * radio * variacion * .72;
                        if (indice === 0) context.moveTo(x, y);
                        else context.lineTo(x, y);
                    }
                    context.closePath();
                    context.fill();
                    context.stroke();
                    context.fillStyle = 'rgba(20, 13, 10, .62)';
                    context.beginPath();
                    context.ellipse(rastro.x, rastro.y + radio * .14, radio * .62, radio * .34, 0, 0, twoPi);
                    context.fill();
                    context.strokeStyle = '#e5bd8c';
                    context.lineWidth = 2.2 * escala;
                    context.lineCap = 'round';
                    context.beginPath();
                    for (let indice = 0; indice < 7; indice += 1) {
                        const angulo = indice / 7 * twoPi + rastro.variante * .22;
                        const inicio = radio * .42;
                        const medio = radio * (.78 + (indice % 2) * .12);
                        const final = radio * (1.35 + (indice % 3) * .1);
                        context.moveTo(
                            rastro.x + Math.cos(angulo) * inicio,
                            rastro.y + Math.sin(angulo) * inicio * .72
                        );
                        context.lineTo(
                            rastro.x + Math.cos(angulo + .12) * medio,
                            rastro.y + Math.sin(angulo + .12) * medio * .72
                        );
                        context.lineTo(
                            rastro.x + Math.cos(angulo - .08) * final,
                            rastro.y + Math.sin(angulo - .08) * final * .72
                        );
                    }
                    context.stroke();
                }
                context.restore();
            }
        }

        function dibujarEstelas() {
            const estelas = efectosVisuales.estelas;
            for (const id in estelas) {
                dibujarEstela(estelas[id]);
            }
        }

        function dibujarExplosiones() {
            const explosiones = efectosVisuales.explosiones;
            if (!explosiones.length) return;
            const twoPi = Math.PI * 2;
            for (let e = 0; e < explosiones.length; e += 1) {
                const explosion = explosiones[e];
                const progreso = explosion.edad / duracionExplosionMs;
                const alpha = 1 - progreso;
                const escala = explosion.escala || 1;
                const radio = (6 + progreso * 17) * escala;
                context.save();
                context.globalAlpha = alpha;
                context.strokeStyle = '#ff477e';
                context.lineWidth = (3 - progreso * 1.5) * escala;
                context.beginPath();
                context.arc(explosion.x, explosion.y, radio, 0, twoPi);
                context.stroke();
                context.strokeStyle = '#ffd166';
                context.lineWidth = 2.5 * escala;
                context.beginPath();
                for (let indice = 0; indice < 6; indice += 1) {
                    const angulo = indice / 8 * twoPi;
                    context.moveTo(
                        explosion.x + Math.cos(angulo) * radio * .7,
                        explosion.y + Math.sin(angulo) * radio * .7
                    );
                    context.lineTo(
                        explosion.x + Math.cos(angulo) * (radio + 5 * escala),
                        explosion.y + Math.sin(angulo) * (radio + 5 * escala)
                    );
                }
                context.stroke();
                context.fillStyle = '#fff3bf';
                context.beginPath();
                context.arc(explosion.x, explosion.y, Math.max(2, 4 * (1 - progreso)) * escala, 0, twoPi);
                context.fill();
                context.restore();
            }
        }

        function obtenerSpriteCamiseta(r, club, equipo) {
            const sizeKey = Math.max(12, Math.round(r * 4));
            const clave = `${club.id || ''}|${club.primario || ''}|${club.secundario || ''}|${club.patron || ''}|${equipo || ''}|${sizeKey}`;
            let sprite = cacheCamisetas.get(clave);
            if (sprite) return sprite;

            const pxSize = Math.min(240, Math.max(24, sizeKey));
            sprite = document.createElement('canvas');
            sprite.width = pxSize;
            sprite.height = pxSize;
            const sCtx = sprite.getContext('2d');
            if (sCtx) {
                const half = pxSize * 0.5;
                sCtx.beginPath();
                sCtx.arc(half, half, half, 0, Math.PI * 2);
                sCtx.clip();

                sCtx.fillStyle = club.primario || (equipo === 'red' ? COLOR_ROJO : COLOR_AZUL);
                sCtx.fillRect(0, 0, pxSize, pxSize);

                sCtx.fillStyle = club.secundario || '#ffffff';
                if (club.patron === 'bastones') {
                    const ancho = half * 0.42;
                    sCtx.fillRect(half - ancho * 1.6, 0, ancho, pxSize);
                    sCtx.fillRect(half + ancho * 0.6, 0, ancho, pxSize);
                } else if (club.patron === 'franja-horizontal') {
                    sCtx.fillRect(0, half - half * 0.34, pxSize, half * 0.68);
                } else if (club.patron === 'franja-vertical') {
                    sCtx.fillRect(half - half * 0.32, 0, half * 0.64, pxSize);
                } else if (club.patron === 'banda-diagonal') {
                    sCtx.beginPath();
                    sCtx.moveTo(half - half * 1.2, half + half * 0.85);
                    sCtx.lineTo(half + half * 0.85, half - half * 1.2);
                    sCtx.lineTo(half + half * 1.2, half - half * 0.85);
                    sCtx.lineTo(half - half * 0.85, half + half * 1.2);
                    sCtx.closePath();
                    sCtx.fill();
                } else if (club.patron === 'aros-horizontales') {
                    sCtx.fillRect(0, half - half * 0.68, pxSize, half * 0.36);
                    sCtx.fillRect(0, half + half * 0.32, pxSize, half * 0.36);
                } else if (club.patron === 'cuello') {
                    sCtx.beginPath();
                    sCtx.arc(half, half - half * 0.85, half * 0.55, 0, Math.PI * 2);
                    sCtx.fill();
                }
            }
            if (cacheCamisetas.size >= 64) cacheCamisetas.clear();
            cacheCamisetas.set(clave, sprite);
            return sprite;
        }

        function dibujarCamisetaEnCirculo(x, y, r, club, equipo) {
            if (!club) {
                context.beginPath();
                context.arc(x, y, r, 0, Math.PI * 2);
                context.fillStyle = equipo === 'red' ? COLOR_ROJO : COLOR_AZUL;
                context.fill();
                return;
            }
            const sprite = obtenerSpriteCamiseta(r, club, equipo);
            context.drawImage(sprite, x - r, y - r, r * 2, r * 2);
        }

        function dibujarJugador(player, escala, ahora) {
            dibujarCamisetaEnCirculo(player.x, player.y, player.r, player.club, player.practica ? 'red' : player.equipo);
            const twoPi = Math.PI * 2;
            context.beginPath();
            context.arc(player.x, player.y, player.r, 0, twoPi);
            const poderes = player.poderes && player.poderes.length ? player.poderes : (player.activePower ? [player.activePower] : null);
            if (poderes && poderes.length) {
                for (let indice = 0; indice < poderes.length; indice += 1) {
                    const power = poderes[indice];
                    const nivel = (player.niveles && player.niveles[power]) || 1;
                    if (indice === 0) {
                        context.strokeStyle = obtenerColorPower(power);
                        context.lineWidth = (6 + (nivel - 1) * 2.5) * escala;
                        context.stroke();
                        continue;
                    }
                    context.beginPath();
                    context.arc(player.x, player.y, player.r + (2 + indice * 5) * escala, 0, twoPi);
                    context.strokeStyle = obtenerColorPower(power);
                    context.lineWidth = (4 + (nivel - 1) * 2) * escala;
                    context.stroke();
                    context.beginPath();
                    context.arc(player.x, player.y, player.r, 0, twoPi);
                }
            }
            // Borde negro clásico en los jugadores (blanco solo al mantener "patear").
            context.strokeStyle = player.pateando ? '#fff' : '#000';
            context.lineWidth = (player.pateando ? 3 : 2.2) * escala;
            context.stroke();
            const texto = player.numero ? String(player.numero) : '';
            if (texto) {
                const factorNum = texto.length > 2 ? 0.92 : 1.16;
                const fpx = Math.round(player.r * factorNum);
                if (fpx !== lastNumFontPx) {
                    lastNumFontPx = fpx;
                    lastNumFontStr = `800 ${fpx}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
                }
                context.font = lastNumFontStr;
                context.textAlign = 'center';
                context.textBaseline = 'middle';
                if (player.practica) {
                    context.lineWidth = Math.max(2, 2.4 * escala);
                    context.strokeStyle = 'rgba(255, 255, 255, 0.85)';
                    context.strokeText(texto, player.x, player.y + 1);
                    context.fillStyle = '#0f172a';
                    context.fillText(texto, player.x, player.y + 1);
                } else {
                    context.lineWidth = Math.max(2.5, 3 * escala);
                    context.strokeStyle = 'rgba(0, 0, 0, 0.88)';
                    context.strokeText(texto, player.x, player.y + 1);
                    context.fillStyle = '#fff';
                    context.fillText(texto, player.x, player.y + 1);
                }
            }
            dibujarNombre(player, escala);
            if (player.escribiendo) dibujarEscribiendo(player, escala, ahora);
        }

        // Globito de chat arriba del jugador mientras escribe (como en HaxBall).
        function dibujarEscribiendo(player, escala, ahora) {
            const x = player.x + player.r * 0.75;
            const y = player.y - player.r - 10 * escala;
            const ancho = 22 * escala;
            const alto = 15 * escala;
            context.save();
            context.fillStyle = 'rgba(255, 255, 255, .95)';
            context.strokeStyle = 'rgba(0, 0, 0, .6)';
            context.lineWidth = 1.5 * escala;
            context.beginPath();
            if (context.roundRect) context.roundRect(x - ancho / 2, y - alto / 2, ancho, alto, 5 * escala);
            else context.rect(x - ancho / 2, y - alto / 2, ancho, alto);
            context.moveTo(x - 4 * escala, y + alto / 2);
            context.lineTo(x - 7 * escala, y + alto / 2 + 5 * escala);
            context.lineTo(x + 1 * escala, y + alto / 2);
            context.fill();
            context.stroke();
            const fase = Math.floor(ahora / 300) % 3;
            context.fillStyle = '#333';
            context.beginPath();
            for (let i = 0; i < 3; i += 1) {
                const dx = x + (i - 1) * 5.5 * escala;
                const dy = y - (i === fase ? 1.5 * escala : 0);
                const dr = 1.8 * escala;
                context.moveTo(dx + dr, dy);
                context.arc(dx, dy, dr, 0, Math.PI * 2);
            }
            context.fill();
            context.restore();
        }

        function luminanciaHex(hex) {
            const key = String(hex || '');
            const cached = cacheLuminancia.get(key);
            if (cached !== undefined) return cached;
            const limpio = key.trim().replace('#', '');
            let r = 255;
            let g = 255;
            let b = 255;
            if (/^[0-9a-f]{3}$/i.test(limpio)) {
                r = parseInt(limpio[0] + limpio[0], 16);
                g = parseInt(limpio[1] + limpio[1], 16);
                b = parseInt(limpio[2] + limpio[2], 16);
            } else if (/^[0-9a-f]{6}$/i.test(limpio)) {
                r = parseInt(limpio.slice(0, 2), 16);
                g = parseInt(limpio.slice(2, 4), 16);
                b = parseInt(limpio.slice(4, 6), 16);
            }
            const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            if (cacheLuminancia.size >= 64) cacheLuminancia.clear();
            cacheLuminancia.set(key, lum);
            return lum;
        }

        // Online: nombre debajo del jugador (como en HaxBall) y halo en el tuyo.
        function dibujarNombre(player, escala) {
            if (player.esVos) {
                context.beginPath();
                context.arc(player.x, player.y, player.r + 6 * escala, 0, Math.PI * 2);
                context.strokeStyle = 'rgba(255, 255, 255, .5)';
                context.lineWidth = 2 * escala;
                context.stroke();
            }
            const fpx = Math.max(8, Math.round(10.5 * escala));
            if (fpx !== lastNameFontPx) {
                lastNameFontPx = fpx;
                lastNameFontStr = `700 ${fpx}px "Plus Jakarta Sans", Arial, sans-serif`;
            }
            context.font = lastNameFontStr;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.lineWidth = 2.4 * escala;
            let fill = player.esVos ? '#ffe600' : '#fff';
            let stroke = 'rgba(0, 0, 0, .75)';
            if (player.practica) {
                if (player.esEspectador || (player.equipo !== 'red' && player.equipo !== 'blue')) {
                    fill = 'rgba(248, 250, 252, 0.35)';
                    stroke = 'rgba(0, 0, 0, 0.28)';
                } else {
                    fill = player.colorNombre || (player.equipo === 'blue' ? COLOR_AZUL : COLOR_ROJO);
                    stroke = luminanciaHex(fill) < 0.22 ? 'rgba(248, 250, 252, .9)' : 'rgba(0, 0, 0, .82)';
                }
            }
            const nombre = player.nombre || '';
            const ny = player.y + player.r + 10 * escala;
            context.strokeStyle = stroke;
            context.strokeText(nombre, player.x, ny);
            context.fillStyle = fill;
            context.fillText(nombre, player.x, ny);
        }

        function dibujarCelebracionGol(snapshot) {
            if (snapshot.fase !== 'GOL' || !snapshot.ultimoGol) return;
            const progreso = Math.min(snapshot.golTranscurridoMs / snapshot.duracionGolMs, 1);
            const entrada = Math.min(progreso / .15, 1);
            const salida = progreso > .8 ? (1 - progreso) / .2 : 1;
            const alpha = Math.max(0, Math.min(entrada, salida));
            const escala = 0.72 + Math.sin(Math.min(progreso, .5) / .5 * Math.PI / 2) * .28;
            const gol = snapshot.ultimoGol;
            const equipo = (gol.equipoNombre || (gol.equipo === 'red' ? 'LOCAL' : 'VISITANTE')).toUpperCase();
            const jugador = gol.jugadorId ? ` · ${gol.jugadorId.toUpperCase()}${gol.enContra ? ' (EN CONTRA)' : ''}` : '';

            // Las fuentes crecen con el ancho del canvas: las separaciones también
            // (medidas pensadas para 840 px), así en Titan no se pisan los textos.
            const tamanoTexto = Math.max(1, canvas.width / 840);

            context.save();
            context.fillStyle = `rgba(2, 6, 23, ${.28 * alpha})`;
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.globalAlpha = alpha;
            context.translate(canvas.width / 2, canvas.height / 2);
            context.scale(escala, escala);
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.font = `${Math.max(36, canvas.width * .08)}px "Press Start 2P", "Arial Black", Arial`;
            context.lineWidth = Math.max(6, canvas.width * .01);
            context.strokeStyle = '#020617';
            context.strokeText('¡GOL!', 0, -18 * tamanoTexto);
            context.fillStyle = gol.color || (gol.equipo === 'red' ? COLOR_ROJO : COLOR_AZUL);
            context.fillText('¡GOL!', 0, -18 * tamanoTexto);
            context.font = `${Math.max(12, canvas.width * .018)}px "Press Start 2P", Arial`;
            context.fillStyle = '#fff';
            context.lineWidth = 4 * tamanoTexto;
            context.strokeText(`${equipo}${jugador}`, 0, 46 * tamanoTexto);
            context.fillText(`${equipo}${jugador}`, 0, 46 * tamanoTexto);
            context.restore();
        }

        function dibujarEfectoCamaraLenta(progresoImpacto) {
            context.save();
            context.setTransform(1, 0, 0, 1, 0, 0);
            const cx = canvas.width * 0.5;
            const cy = canvas.height * 0.5;
            const rExt = Math.sqrt(cx * cx + cy * cy);
            const rInt = Math.min(cx, cy) * 0.62;
            const grad = context.createRadialGradient(cx, cy, rInt, cx, cy, rExt);
            grad.addColorStop(0, 'rgba(2, 6, 23, 0)');
            grad.addColorStop(1, 'rgba(2, 6, 23, 0.36)');
            context.fillStyle = grad;
            context.fillRect(0, 0, canvas.width, canvas.height);

            // Filete dorado sutil en los bordes superior e inferior durante la cámara lenta.
            context.fillStyle = 'rgba(253, 224, 71, 0.45)';
            context.fillRect(0, 0, canvas.width, 3);
            context.fillRect(0, canvas.height - 3, canvas.width, 3);
            context.restore();
            void progresoImpacto;
        }

        function dibujarOndaGolpeLento(ball, escala, progresoImpacto) {
            if (!ball || !(progresoImpacto > 0 && progresoImpacto < 1)) return;
            const alpha = Math.max(0, 1 - progresoImpacto);
            const radio = ball.r + (18 + 38 * progresoImpacto) * escala;
            context.save();
            context.beginPath();
            context.arc(ball.x, ball.y, radio, 0, Math.PI * 2);
            context.strokeStyle = `rgba(253, 224, 71, ${0.72 * alpha})`;
            context.lineWidth = Math.max(2, (4.5 - 2.5 * progresoImpacto) * escala);
            context.stroke();
            context.restore();
        }

        /**
         * estado: { mapa, field, goalTop, goalBottom, postes, players, ball, activePowerUps, lastPowerImpact }
         * celebracion: { fase, ultimoGol, golTranscurridoMs, duracionGolMs } o null
         * camara (opcional): { x, y, zoom } → zoom como en HaxBall, centrado en (x, y).
         *   Sin cámara o con zoom 1 se ve la cancha entera, como siempre.
         * opciones (opcional): { camaraLenta: boolean, impactoLento: number, estatico: boolean }
         */
        function dibujar(estado, deltaMs, celebracion, camara = null, opciones = null) {
            const ahora = performance.now();
            const animado = !(opciones && opciones.estatico);
            const llenarViewport = !!(opciones && opciones.llenarViewport);
            if (animado) actualizarEfectosVisuales(estado, deltaMs);
            const mapa = estado && estado.mapa;
            const mapaW = Math.max(1, (mapa && mapa.width) || canvas.width);
            const mapaH = Math.max(1, (mapa && mapa.height) || canvas.height);
            const conZoom = camara && camara.zoom > 1.001;

            context.setTransform(1, 0, 0, 1, 0, 0);

            let aplicarTransform = false;
            if (llenarViewport) {
                dibujarFondoExteriorViewport(mapa);
                const esClub = !!(mapa && global.EstadiosArte && global.EstadiosArte.esEstadioClub(mapa));
                const mostrarEstadioCompleto = !!(opciones && opciones.mostrarEstadioCompleto);
                const estadioAmplio = !mostrarEstadioCompleto && !!(opciones && opciones.estadioAmplio);
                let focusW = mapaW;
                let focusH = mapaH;
                if (esClub && estado && estado.field && !mostrarEstadioCompleto) {
                    const s = escalaDe(estado);
                    const prof = (mapa && mapa.profundidadArco) || (45 * s);
                    const fieldW = Math.max(120, estado.field.right - estado.field.left);
                    const fieldH = Math.max(80, estado.field.bottom - estado.field.top);
                    if (estadioAmplio) {
                        // Zoom amplio (nivel 2): muestra casi todo el estadio y tribunas.
                        focusW = Math.min(mapaW, fieldW + (mapaW - fieldW) * 0.78);
                        focusH = Math.min(mapaH, fieldH + (mapaH - fieldH) * 0.78);
                    } else {
                        // Prioriza la cancha jugable y los arcos (idéntico en todos los estadios de clubes).
                        focusW = Math.min(mapaW, fieldW + (prof + 18 * s) * 2);
                        focusH = Math.min(mapaH, fieldH + (28 * s) * 2);
                    }
                }
                const baseEscala = Math.min(canvas.width / Math.max(1, focusW), canvas.height / Math.max(1, focusH));
                let zoomTotal = (conZoom ? camara.zoom : 1) * baseEscala;
                if (conZoom && !mostrarEstadioCompleto) {
                    zoomTotal = Math.max(zoomTotal, canvas.width / mapaW, canvas.height / mapaH);
                }
                const viewWorldW = canvas.width / Math.max(0.0001, zoomTotal);
                const viewWorldH = canvas.height / Math.max(0.0001, zoomTotal);
                let camX = conZoom ? camara.x : (mapaW * 0.5);
                let camY = conZoom ? camara.y : (mapaH * 0.5);
                camX = viewWorldW >= mapaW
                    ? mapaW * 0.5
                    : Math.min(mapaW - viewWorldW * 0.5, Math.max(viewWorldW * 0.5, camX));
                camY = viewWorldH >= mapaH
                    ? mapaH * 0.5
                    : Math.min(mapaH - viewWorldH * 0.5, Math.max(viewWorldH * 0.5, camY));
                const offsetX = canvas.width * 0.5 - camX * zoomTotal;
                const offsetY = canvas.height * 0.5 - camY * zoomTotal;
                aplicarTransform = true;
                context.save();
                context.setTransform(zoomTotal, 0, 0, zoomTotal, offsetX, offsetY);
            } else {
                const baseEscala = canvas.width / mapaW;
                aplicarTransform = conZoom || Math.abs(baseEscala - 1) > 0.001;
                if (conZoom) {
                    context.clearRect(0, 0, canvas.width, canvas.height);
                }
                if (aplicarTransform) {
                    const zoomTotal = (conZoom ? camara.zoom : 1) * baseEscala;
                    const offsetX = conZoom ? (canvas.width * 0.5 - camara.x * zoomTotal) : 0;
                    const offsetY = conZoom ? (canvas.height * 0.5 - camara.y * zoomTotal) : 0;
                    context.save();
                    context.setTransform(zoomTotal, 0, 0, zoomTotal, offsetX, offsetY);
                }
            }
            dibujarCancha(estado, animado, !!(celebracion && celebracion.fase === 'GOL'), ahora);
            const escala = escalaDe(estado);
            dibujarReglasEspecialesMundo(estado, escala, ahora);
            if (animado) dibujarEstelas();
            dibujarPowerUps(estado, ahora);
            const players = estado.players;
            for (let i = 0; i < players.length; i += 1) {
                dibujarJugador(players[i], escala, ahora);
            }
            const extras = estado.extraBalls;
            if (extras && extras.length) {
                for (let i = 0; i < extras.length; i += 1) {
                    dibujarPelota(extras[i], escala, ahora);
                }
            }
            if (estado.ball) dibujarPelota(estado.ball, escala, ahora);
            if (opciones && opciones.camaraLenta && estado.ball && opciones.impactoLento > 0) {
                dibujarOndaGolpeLento(estado.ball, escala, opciones.impactoLento);
            }
            dibujarPostes(estado);
            if (animado) dibujarExplosiones();
            if (aplicarTransform) context.restore();
            if (opciones && opciones.camaraLenta) {
                dibujarEfectoCamaraLenta(opciones.impactoLento || 0);
            }
            if (!(celebracion && celebracion.fase === 'GOL')) {
                dibujarBannerReglasEspeciales(estado);
            }
            // El festejo de gol va fijo en la pantalla (no se agranda con el zoom).
            if (celebracion) dibujarCelebracionGol(celebracion);
        }

        function dibujarMiniatura(mapa) {
            const escala = canvas.width / Math.max(1, mapa.width);
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.save();
            context.scale(escala, escala);
            const vacio = estadoVacio(mapa);
            if (mapa.hbs) {
                renderizarCanchaHbs(context, mapa);
                if (vacio.ball) dibujarPelota(vacio.ball, 1);
            } else {
                dibujarCancha(vacio, false, false, 0);
                dibujarPostes(vacio);
            }
            context.restore();
        }

        function reiniciarEfectos() {
            efectosVisuales = crearEfectosVisuales();
            cacheHbs = null;
            cacheEstadio = null;
            cacheTemaBase = null;
            cacheTemaLineas = null;
        }

        return { dibujar, dibujarMiniatura, reiniciarEfectos };
    }

    /** Arma un estado para dibujar a partir de un mapa normalizado (sin jugadores ni pelota). */
    function estadoVacio(mapa) {
        if (mapa && mapa.hbs) {
            return {
                mapa,
                field: mapa.field,
                goalTop: mapa.goalTop,
                goalBottom: mapa.goalBottom,
                postes: [],
                players: [],
                ball: mapa.ballPhysics ? { x: mapa.ballPhysics.x, y: mapa.ballPhysics.y, r: mapa.ballPhysics.radius, color: mapa.ballPhysics.color } : null,
                extraBalls: [],
                activePowerUps: [],
                lastPowerImpact: null
            };
        }
        const r = mapa.radioPoste || 5;
        return {
            mapa,
            field: mapa.field,
            goalTop: mapa.goalTop,
            goalBottom: mapa.goalBottom,
            postes: [
                { x: mapa.field.left, y: mapa.goalTop, r, lado: 'izquierdo' },
                { x: mapa.field.left, y: mapa.goalBottom, r, lado: 'izquierdo' },
                { x: mapa.field.right, y: mapa.goalTop, r, lado: 'derecho' },
                { x: mapa.field.right, y: mapa.goalBottom, r, lado: 'derecho' }
            ],
            players: [],
            ball: null,
            extraBalls: [],
            activePowerUps: [],
            lastPowerImpact: null
        };
    }

    global.DibujoOnline = { crearDibujante, estadoVacio, COLORES: { red: COLOR_ROJO, blue: COLOR_AZUL } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
