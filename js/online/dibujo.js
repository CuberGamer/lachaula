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

        function dibujarFondoTematico(mapa, timestamp) {
            const time = timestamp * 0.001;
            const width = mapa.width;
            const height = mapa.height;

            const gradient = context.createRadialGradient(width / 2, height / 2, 30, width / 2, height / 2, Math.max(width, height));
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

            context.fillStyle = gradient;
            context.fillRect(0, 0, width, height);

            if (mapa.theme === 'classic') {
                for (let i = 0; i < 14; i++) {
                    const x = ((i * 91 + time * 18) % (width + 50)) - 25;
                    const y = ((i * 53 + time * 14) % (height + 30)) - 15;
                    context.fillStyle = `rgba(255,255,255,${0.08 + (i % 4) * 0.04})`;
                    context.fillRect(x, y, 4, 4);
                }
            }

            if (mapa.theme === 'street') {
                for (let i = -2; i < 12; i++) {
                    const offset = (time * 120 + i * 120) % (width + 200);
                    context.fillStyle = `rgba(255, 159, 67, ${0.10 + (i % 3) * 0.05})`;
                    context.fillRect(offset - 90, 0, 28, height);
                }
            }

            if (mapa.theme === 'frozen') {
                for (let i = 0; i < 28; i++) {
                    const x = ((i * 113 + time * 28) % (width + 40)) - 20;
                    const y = ((i * 71 + time * (18 + (i % 3) * 7)) % (height + 30)) - 15;
                    context.fillStyle = `rgba(255,255,255,${0.55 + (i % 5) * 0.08})`;
                    context.beginPath();
                    context.arc(x, y, 2 + (i % 3), 0, Math.PI * 2);
                    context.fill();
                }
            }

            if (mapa.theme === 'desert') {
                for (let i = 0; i < 10; i++) {
                    const y = height * 0.2 + i * (height / 10);
                    context.beginPath();
                    context.moveTo(-15, y + 18);
                    for (let x = -15; x <= width + 15; x += 22) {
                        const wave = Math.sin((x * 0.04) + time * 1.2 + i) * 16;
                        context.lineTo(x, y + wave);
                    }
                    context.strokeStyle = `rgba(245, 158, 11, ${0.18 + i * 0.04})`;
                    context.lineWidth = 2;
                    context.stroke();
                }
            }

            if (mapa.theme === 'champions') {
                for (let i = 0; i < 8; i++) {
                    const x = ((i * 170 + time * 80) % (width + 160)) - 80;
                    context.fillStyle = `rgba(255,255,255,${0.04 + (i % 3) * 0.02})`;
                    context.fillRect(x, 0, 34, height);
                }
            }

            if (mapa.theme === 'cyberpunk') {
                for (let i = 0; i < 12; i++) {
                    const y = (i * 56 + time * 35) % (height + 35);
                    context.strokeStyle = `rgba(0,255,204,${0.12 + i * 0.03})`;
                    context.beginPath();
                    context.moveTo(0, y);
                    context.lineTo(width, y + Math.sin(time + i) * 10);
                    context.stroke();
                }
            }

            if (mapa.theme === 'micro') {
                for (let i = 0; i < 24; i++) {
                    const x = ((i * 55 + time * 26) % (width + 20)) - 10;
                    const y = ((i * 41 + time * 16) % (height + 20)) - 10;
                    context.fillStyle = `rgba(251, 191, 36, ${0.18 + (i % 4) * 0.06})`;
                    context.beginPath();
                    context.arc(x, y, 2 + (i % 3), 0, Math.PI * 2);
                    context.fill();
                }
            }

            if (mapa.theme === 'titan') {
                for (let i = 0; i < 6; i++) {
                    const radius = 110 + i * 40 + Math.sin(time + i) * 20;
                    const x = width * 0.5 + Math.sin(time * 0.7 + i) * (width * 0.25);
                    const y = height * 0.5 + Math.cos(time * 0.8 + i) * (height * 0.18);
                    context.beginPath();
                    context.arc(x, y, radius, 0, Math.PI * 2);
                    context.strokeStyle = `rgba(245, 158, 11, ${0.08 + i * 0.03})`;
                    context.lineWidth = 2;
                    context.stroke();
                }
            }

            if (mapa.theme === 'tunnel') {
                for (let i = 0; i < 9; i++) {
                    const offset = ((time * 80 + i * 90) % (width + 60)) - 30;
                    context.strokeStyle = `rgba(186, 230, 253, ${0.16 + i * 0.04})`;
                    context.beginPath();
                    context.moveTo(offset, height * 0.2);
                    context.lineTo(offset + 80, height * 0.8);
                    context.stroke();
                }
            }

            if (mapa.theme === 'volcanic') {
                for (let i = 0; i < 24; i++) {
                    const x = ((i * 91 + time * 42) % (width + 30)) - 15;
                    const y = ((i * 64 + time * (18 + (i % 2) * 12)) % (height + 28)) - 14;
                    context.fillStyle = `rgba(251, 146, 60, ${0.18 + (i % 3) * 0.08})`;
                    context.beginPath();
                    context.arc(x, y, 2 + (i % 4), 0, Math.PI * 2);
                    context.fill();
                }
            }
        }

        function dibujarEfectosCancha(estado) {
            const mapa = estado.mapa;
            const field = estado.field;
            const width = field.right - field.left;
            const height = field.bottom - field.top;
            const time = performance.now() * 0.001;

            context.save();
            context.beginPath();
            context.rect(field.left, field.top, width, height);
            context.clip();

            switch (mapa.theme) {
                case 'haxball': {
                    // Césped a franjas como el fondo "grass" de HaxBall.
                    const franja = 64;
                    context.fillStyle = 'rgba(0, 0, 0, .045)';
                    for (let x = field.left; x < field.right; x += franja * 2) {
                        context.fillRect(x, field.top, Math.min(franja, field.right - x), height);
                    }
                    break;
                }
                case 'frozen':
                    for (let i = 0; i < 45; i++) {
                        const x = field.left + ((i * 89 + time * 32) % width);
                        const y = field.top + ((i * 67 + time * (26 + (i % 4) * 8)) % height);
                        context.fillStyle = `rgba(255,255,255,${0.35 + (i % 5) * 0.12})`;
                        context.beginPath();
                        context.arc(x, y, 2 + (i % 3), 0, Math.PI * 2);
                        context.fill();
                    }
                    break;
                case 'desert':
                    for (let i = 0; i < 14; i++) {
                        const y = field.top + (i / 14) * height;
                        context.beginPath();
                        context.moveTo(field.left, y);
                        for (let x = field.left; x <= field.right; x += 22) {
                            const wave = Math.sin((x * 0.045) + time * 1.8 + i) * 10;
                            context.lineTo(x, y + wave);
                        }
                        context.strokeStyle = `rgba(255,255,255,${0.22 + i * 0.02})`;
                        context.lineWidth = 1.5;
                        context.stroke();
                    }
                    break;
                case 'street':
                    for (let i = 0; i < 16; i++) {
                        const y = field.top + ((i * 61 + time * 36) % height);
                        context.fillStyle = `rgba(255,255,255,${0.08 + (i % 5) * 0.04})`;
                        context.fillRect(field.left, y, width, 2);
                    }
                    break;
                case 'champions':
                    for (let i = 0; i < 9; i++) {
                        const x = field.left + ((i * 160 + time * 70) % width);
                        context.fillStyle = `rgba(255,255,255,${0.08 + (i % 3) * 0.02})`;
                        context.fillRect(x, field.top, 18, height);
                    }
                    break;
                case 'cyberpunk':
                    for (let i = 0; i < 20; i++) {
                        const x = field.left + ((i * 75 + time * 170) % width);
                        const y = field.top + (i % 2) * 18 + Math.sin(time + i) * 10;
                        context.fillStyle = `rgba(0,255,204,${0.18 + (i % 4) * 0.08})`;
                        context.fillRect(x, y, 8, height * 0.2);
                    }
                    break;
                case 'micro':
                    for (let i = 0; i < 24; i++) {
                        const x = field.left + ((i * 31 + time * 58) % width);
                        const y = field.top + ((i * 41 + time * 28) % height);
                        context.fillStyle = `rgba(255,255,255,${0.2 + (i % 4) * 0.08})`;
                        context.beginPath();
                        context.arc(x, y, 2 + (i % 3), 0, Math.PI * 2);
                        context.fill();
                    }
                    break;
                case 'titan':
                    for (let i = 0; i < 7; i++) {
                        const radius = 32 + i * 14 + Math.sin(time * 1.2 + i) * 12;
                        const x = field.left + width * 0.5 + Math.sin(time * 0.8 + i) * (width * 0.2);
                        const y = field.top + height * 0.5 + Math.cos(time * 0.9 + i) * (height * 0.22);
                        context.beginPath();
                        context.arc(x, y, radius, 0, Math.PI * 2);
                        context.strokeStyle = `rgba(255,255,255,${0.06 + i * 0.02})`;
                        context.lineWidth = 2;
                        context.stroke();
                    }
                    break;
                case 'tunnel':
                    for (let i = 0; i < 12; i++) {
                        const x = field.left + ((i * 90 + time * 120) % width);
                        context.strokeStyle = `rgba(186,230,253,${0.15 + (i % 5) * 0.04})`;
                        context.beginPath();
                        context.moveTo(x, field.top);
                        context.lineTo(x + 30, field.bottom);
                        context.stroke();
                    }
                    break;
                case 'volcanic':
                    for (let i = 0; i < 32; i++) {
                        const x = field.left + ((i * 49 + time * 52) % width);
                        const y = field.top + ((i * 26 + time * 32) % height);
                        context.fillStyle = `rgba(251, 146, 60, ${0.15 + (i % 4) * 0.08})`;
                        context.beginPath();
                        context.arc(x, y, 2 + (i % 4), 0, Math.PI * 2);
                        context.fill();
                    }
                    break;
                default:
                    for (let i = 0; i < 18; i++) {
                        const x = field.left + ((i * 70 + time * 22) % width);
                        const y = field.top + ((i * 53 + time * 18) % height);
                        context.fillStyle = `rgba(255,255,255,${0.12 + (i % 4) * 0.04})`;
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

                ctx.save();
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, rad);
                else ctx.rect(fx, fy, fw, fh);
                ctx.clip();

                if (bg.type === 'hockey') {
                    ctx.fillStyle = bg.color || '#4a5058';
                    ctx.fillRect(fx, fy, fw, fh);
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
                    for (let x = fx; x < fx + fw; x += 64) {
                        ctx.fillRect(x, fy, 32, fh);
                    }
                } else {
                    ctx.fillStyle = bg.color || '#718c5a';
                    ctx.fillRect(fx, fy, fw, fh);
                    ctx.fillStyle = 'rgba(0, 0, 0, 0.055)';
                    for (let x = fx; x < fx + fw; x += 64) {
                        ctx.fillRect(x, fy, 32, fh);
                    }
                }

                ctx.strokeStyle = bg.type === 'hockey' ? 'rgba(226, 232, 240, 0.45)' : '#c7e6bd';
                ctx.lineWidth = 3;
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
                ctx.lineWidth = 3;
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, rad);
                else ctx.rect(fx, fy, fw, fh);
                ctx.stroke();
            }

            (mapa.segments || []).forEach(seg => {
                if (!seg.vis || !seg.color) return;
                ctx.save();
                ctx.strokeStyle = seg.color;
                ctx.lineWidth = 3;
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
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.restore();
            });
        }

        function dibujarCanchaHbs(estado) {
            const mapa = estado.mapa;
            const w = mapa.width;
            const h = mapa.height;
            const clave = `${mapa.id}|${w}|${h}`;

            if (!cacheHbs || cacheHbs.clave !== clave) {
                const off = document.createElement('canvas');
                off.width = w;
                off.height = h;
                renderizarCanchaHbs(off.getContext('2d'), mapa);
                cacheHbs = { clave, canvas: off };
            }

            context.clearRect(0, 0, w, h);
            context.drawImage(cacheHbs.canvas, 0, 0);
        }

        function dibujarCancha(estado) {
            if (estado && estado.mapa && estado.mapa.hbs) {
                dibujarCanchaHbs(estado);
                return;
            }
            const mapa = estado.mapa;
            const escala = escalaDe(estado);
            const field = estado.field;
            const profundidad = mapa.profundidadArco;
            const centerX = mapa.width / 2;
            const centerY = mapa.height / 2;
            const altoArco = estado.goalBottom - estado.goalTop;

            context.clearRect(0, 0, mapa.width, mapa.height);
            dibujarFondoTematico(mapa, performance.now());
            context.fillStyle = mapa.goalBg || '#0b1220';
            context.fillRect(field.left - profundidad, estado.goalTop, profundidad, altoArco);
            context.fillRect(field.right, estado.goalTop, profundidad, altoArco);
            context.fillStyle = mapa.fieldColor || '#273444';
            context.fillRect(field.left, field.top, field.right - field.left, field.bottom - field.top);
            dibujarEfectosCancha(estado);

            context.strokeStyle = mapa.lineColor || '#fff';
            context.lineWidth = 3 * escala;
            context.strokeRect(field.left, field.top, field.right - field.left, field.bottom - field.top);
            context.beginPath();
            context.moveTo(centerX, field.top);
            context.lineTo(centerX, field.bottom);
            context.stroke();
            context.beginPath();
            context.arc(centerX, centerY, mapa.radioSaque, 0, Math.PI * 2);
            context.stroke();
            context.beginPath();
            context.arc(centerX, centerY, 3 * escala, 0, Math.PI * 2);
            context.fillStyle = mapa.lineColor || '#fff';
            context.fill();
            dibujarRedes(estado);
        }

        function dibujarRedes(estado) {
            const { field, goalTop, goalBottom, mapa } = estado;
            const profundidad = mapa.profundidadArco;
            context.save();
            context.strokeStyle = '#000';
            context.lineWidth = 2 * escalaDe(estado);
            [
                [field.left, field.left - profundidad],
                [field.right, field.right + profundidad]
            ].forEach(([boca, fondo]) => {
                context.beginPath();
                context.moveTo(boca, goalTop);
                context.lineTo(fondo, goalTop);
                context.lineTo(fondo, goalBottom);
                context.lineTo(boca, goalBottom);
                context.stroke();
            });
            context.restore();
        }

        function dibujarPostes(estado) {
            if (estado && estado.mapa && estado.mapa.hbs) return;
            const escala = escalaDe(estado);
            estado.postes.forEach(poste => {
                context.beginPath();
                context.arc(poste.x, poste.y, poste.r, 0, Math.PI * 2);
                context.fillStyle = poste.lado === 'izquierdo' ? '#ffcccc' : '#ccccff';
                context.fill();
                context.strokeStyle = '#000';
                context.lineWidth = 2 * escala;
                context.stroke();
            });
        }

        function dibujarPelota(ball, escala = 1) {
            context.beginPath();
            context.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
            context.fillStyle = ball.color || '#f8fafc';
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
            context.strokeStyle = '#0f172a';
            context.lineWidth = 2 * escala;
            context.stroke();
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
        function dibujarPowerUpRapidez(powerUp, escala) {
            const { x, y, r } = powerUp;
            const pulso = (Math.sin(performance.now() * 0.0095) + 1) / 2; // ~1.5 latidos por segundo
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
            RAYO.forEach(([px, py], indice) => {
                if (indice === 0) context.moveTo(x + px * tamano, y + py * tamano);
                else context.lineTo(x + px * tamano, y + py * tamano);
            });
            context.closePath();
            context.fillStyle = COLOR_RAPIDEZ;
            context.fill();
            context.restore();
        }

        function dibujarPowerUps(estado) {
            const escala = escalaDe(estado);
            estado.activePowerUps.forEach(powerUp => {
                if (powerUp.type === 'SPEED') {
                    dibujarPowerUpRapidez(powerUp, escala);
                    return;
                }
                context.beginPath();
                context.arc(powerUp.x, powerUp.y, powerUp.r, 0, Math.PI * 2);
                context.fillStyle = obtenerColorPower(powerUp.type);
                context.globalAlpha = 0.9;
                context.fill();
                context.globalAlpha = 1;
                context.strokeStyle = '#fff';
                context.lineWidth = 3 * escala;
                context.stroke();
                context.fillStyle = '#fff';
                // Ícono proporcional al power-up (16 px con el radio 15 de referencia).
                context.font = `700 ${Math.round(powerUp.r * 16 / 15)}px Arial`;
                context.textAlign = 'center';
                context.textBaseline = 'middle';
                context.fillText(obtenerIconoPower(powerUp.type), powerUp.x, powerUp.y);
            });
        }

        function actualizarEfectosVisuales(estado, deltaMs) {
            const tiempo = Math.max(0, deltaMs || 0);
            const impacto = estado.lastPowerImpact;
            if (impacto && impacto.id !== efectosVisuales.ultimoImpactoId) {
                efectosVisuales.ultimoImpactoId = impacto.id;
                efectosVisuales.explosiones.push({ x: impacto.x, y: impacto.y, edad: 0, escala: escalaDe(estado) });
            }

            estado.players.forEach(player => {
                const anterior = efectosVisuales.posiciones[player.id];
                const seMovio = anterior && Math.hypot(player.x - anterior.x, player.y - anterior.y) > 0.5;
                const estela = efectosVisuales.estelas[player.id] || (efectosVisuales.estelas[player.id] = []);
                const ultimoRastro = estela[estela.length - 1];
                const distanciaDesdeRastro = ultimoRastro
                    ? Math.hypot(player.x - ultimoRastro.x, player.y - ultimoRastro.y)
                    : Infinity;
                const poderes = player.poderes && player.poderes.length ? player.poderes : (player.activePower ? [player.activePower] : []);
                const tipoEstela = poderes.includes('SPEED') ? 'SPEED' : (poderes.includes('BIG') ? 'BIG' : null);
                const debeDejarMarca = tipoEstela === 'SPEED'
                    || (tipoEstela === 'BIG' && distanciaDesdeRastro > player.r * 1.8);
                if (seMovio && debeDejarMarca) {
                    estela.push({
                        x: anterior.x,
                        y: anterior.y,
                        radio: player.r,
                        escala: escalaDe(estado),
                        tipo: tipoEstela,
                        edad: 0,
                        variante: efectosVisuales.estelas[player.id].length % 3
                    });
                }
                efectosVisuales.posiciones[player.id] = { x: player.x, y: player.y };
            });

            Object.values(efectosVisuales.estelas).forEach(estela => {
                estela.forEach(rastro => { rastro.edad += tiempo; });
                estela.splice(0, estela.length, ...estela.filter(rastro => rastro.edad < (
                    rastro.tipo === 'BIG' ? duracionGrietasMs : duracionEstelaRapidezMs
                )));
            });
            efectosVisuales.explosiones.forEach(explosion => { explosion.edad += tiempo; });
            efectosVisuales.explosiones = efectosVisuales.explosiones.filter(
                explosion => explosion.edad < duracionExplosionMs
            );
        }

        function dibujarEstela(estela) {
            estela.forEach(rastro => {
                const duracion = rastro.tipo === 'BIG' ? duracionGrietasMs : duracionEstelaRapidezMs;
                const alphaBase = rastro.tipo === 'BIG' ? 0.72 : 0.42;
                const alpha = alphaBase * (1 - rastro.edad / duracion);
                const escala = rastro.escala || 1;
                context.save();
                context.globalAlpha = alpha;
                if (rastro.tipo === 'SPEED') {
                    context.beginPath();
                    context.arc(rastro.x, rastro.y, Math.max(8 * escala, rastro.radio * .72), 0, Math.PI * 2);
                    context.fillStyle = '#ffe066';
                    context.fill();
                } else {
                    const radio = rastro.radio * (.62 + rastro.variante * .1);
                    context.fillStyle = '#4a3528';
                    context.strokeStyle = '#d8a879';
                    context.lineWidth = 2.8 * escala;
                    context.beginPath();
                    for (let indice = 0; indice < 10; indice += 1) {
                        const angulo = indice / 10 * Math.PI * 2;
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
                    context.ellipse(rastro.x, rastro.y + radio * .14, radio * .62, radio * .34, 0, 0, Math.PI * 2);
                    context.fill();
                    context.strokeStyle = '#e5bd8c';
                    context.lineWidth = 2.2 * escala;
                    context.lineCap = 'round';
                    for (let indice = 0; indice < 7; indice += 1) {
                        const angulo = indice / 7 * Math.PI * 2 + rastro.variante * .22;
                        const inicio = radio * .42;
                        const medio = radio * (.78 + (indice % 2) * .12);
                        const final = radio * (1.35 + (indice % 3) * .1);
                        context.beginPath();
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
                        context.stroke();
                    }
                }
                context.restore();
            });
        }

        function dibujarEstelas() {
            Object.values(efectosVisuales.estelas).forEach(dibujarEstela);
        }

        function dibujarExplosiones() {
            efectosVisuales.explosiones.forEach(explosion => {
                const progreso = explosion.edad / duracionExplosionMs;
                const alpha = 1 - progreso;
                const escala = explosion.escala || 1;
                const radio = (6 + progreso * 17) * escala;
                context.save();
                context.globalAlpha = alpha;
                context.strokeStyle = '#ff477e';
                context.lineWidth = (3 - progreso * 1.5) * escala;
                context.beginPath();
                context.arc(explosion.x, explosion.y, radio, 0, Math.PI * 2);
                context.stroke();
                context.strokeStyle = '#ffd166';
                context.lineWidth = 2.5 * escala;
                for (let indice = 0; indice < 6; indice += 1) {
                    const angulo = indice / 8 * Math.PI * 2;
                    context.beginPath();
                    context.moveTo(
                        explosion.x + Math.cos(angulo) * radio * .7,
                        explosion.y + Math.sin(angulo) * radio * .7
                    );
                    context.lineTo(
                        explosion.x + Math.cos(angulo) * (radio + 5 * escala),
                        explosion.y + Math.sin(angulo) * (radio + 5 * escala)
                    );
                    context.stroke();
                }
                context.fillStyle = '#fff3bf';
                context.beginPath();
                context.arc(explosion.x, explosion.y, Math.max(2, 4 * (1 - progreso)) * escala, 0, Math.PI * 2);
                context.fill();
                context.restore();
            });
        }

        function dibujarCamisetaEnCirculo(x, y, r, club, equipo) {
            if (!club) {
                context.beginPath();
                context.arc(x, y, r, 0, Math.PI * 2);
                context.fillStyle = equipo === 'red' ? COLOR_ROJO : COLOR_AZUL;
                context.fill();
                return;
            }
            context.save();
            context.beginPath();
            context.arc(x, y, r, 0, Math.PI * 2);
            context.clip();

            context.fillStyle = club.primario || (equipo === 'red' ? COLOR_ROJO : COLOR_AZUL);
            context.fillRect(x - r, y - r, r * 2, r * 2);

            context.fillStyle = club.secundario || '#ffffff';
            if (club.patron === 'bastones') {
                const ancho = r * 0.42;
                context.fillRect(x - ancho * 1.6, y - r, ancho, r * 2);
                context.fillRect(x + ancho * 0.6, y - r, ancho, r * 2);
            } else if (club.patron === 'franja-horizontal') {
                context.fillRect(x - r, y - r * 0.34, r * 2, r * 0.68);
            } else if (club.patron === 'franja-vertical') {
                context.fillRect(x - r * 0.32, y - r, r * 0.64, r * 2);
            } else if (club.patron === 'banda-diagonal') {
                context.beginPath();
                context.moveTo(x - r * 1.2, y + r * 0.85);
                context.lineTo(x + r * 0.85, y - r * 1.2);
                context.lineTo(x + r * 1.2, y - r * 0.85);
                context.lineTo(x - r * 0.85, y + r * 1.2);
                context.closePath();
                context.fill();
            } else if (club.patron === 'aros-horizontales') {
                context.fillRect(x - r, y - r * 0.68, r * 2, r * 0.36);
                context.fillRect(x - r, y + r * 0.32, r * 2, r * 0.36);
            } else if (club.patron === 'cuello') {
                context.beginPath();
                context.arc(x, y - r * 0.85, r * 0.55, 0, Math.PI * 2);
                context.fill();
            }
            context.restore();
        }

        function dibujarJugador(player, escala = 1) {
            const acabaDePatear = false;
            dibujarCamisetaEnCirculo(player.x, player.y, player.r, player.club, player.practica ? 'red' : player.equipo);
            context.beginPath();
            context.arc(player.x, player.y, player.r, 0, Math.PI * 2);
            const poderes = player.poderes && player.poderes.length ? player.poderes : (player.activePower ? [player.activePower] : []);
            const nivelDe = power => (player.niveles && player.niveles[power]) || 1;
            poderes.forEach((power, indice) => {
                if (indice === 0) {
                    context.strokeStyle = obtenerColorPower(power);
                    // Poder acumulado: el aro se engrosa con cada nivel.
                    context.lineWidth = (6 + (nivelDe(power) - 1) * 2.5) * escala;
                    context.stroke();
                    return;
                }
                // Poderes combinados: un aro más por fuera para cada uno.
                context.save();
                context.beginPath();
                context.arc(player.x, player.y, player.r + (2 + indice * 5) * escala, 0, Math.PI * 2);
                context.strokeStyle = obtenerColorPower(power);
                context.lineWidth = (4 + (nivelDe(power) - 1) * 2) * escala;
                context.stroke();
                context.restore();
                context.beginPath();
                context.arc(player.x, player.y, player.r, 0, Math.PI * 2);
            });
            // Borde negro clásico en los jugadores (blanco solo al mantener "patear").
            context.strokeStyle = player.pateando || acabaDePatear ? '#fff' : '#000';
            context.lineWidth = (player.pateando || acabaDePatear ? 3 : 2.2) * escala;
            context.stroke();
            const texto = String(player.numero || '');
            if (texto) {
                context.font = `700 ${Math.round(player.r * 0.8)}px "Press Start 2P", Arial, sans-serif`;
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
            if (player.escribiendo) dibujarEscribiendo(player, escala);
        }

        // Globito de chat arriba del jugador mientras escribe (como en HaxBall).
        function dibujarEscribiendo(player, escala) {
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
            // Tres puntitos que se mueven.
            const fase = Math.floor(performance.now() / 300) % 3;
            for (let i = 0; i < 3; i += 1) {
                context.beginPath();
                context.arc(x + (i - 1) * 5.5 * escala, y - (i === fase ? 1.5 * escala : 0), 1.8 * escala, 0, Math.PI * 2);
                context.fillStyle = '#333';
                context.fill();
            }
            context.restore();
        }

        function luminanciaHex(hex) {
            const limpio = String(hex || '').trim().replace('#', '');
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
            return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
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
            context.font = `700 ${Math.round(13 * escala)}px Arial, sans-serif`;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.lineWidth = 3 * escala;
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
            context.strokeStyle = stroke;
            context.strokeText(player.nombre || '', player.x, player.y + player.r + 12 * escala);
            context.fillStyle = fill;
            context.fillText(player.nombre || '', player.x, player.y + player.r + 12 * escala);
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
            const cx = canvas.width / 2;
            const cy = canvas.height / 2;
            const rExt = Math.hypot(cx, cy);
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
         * opciones (opcional): { camaraLenta: boolean, impactoLento: number }
         */
        function dibujar(estado, deltaMs, celebracion, camara = null, opciones = null) {
            actualizarEfectosVisuales(estado, deltaMs);
            const mapaW = Math.max(1, (estado && estado.mapa && estado.mapa.width) || canvas.width);
            const baseEscala = canvas.width / mapaW;
            const conZoom = camara && camara.zoom > 1.001;
            const aplicarTransform = conZoom || Math.abs(baseEscala - 1) > 0.001;

            context.save();
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.restore();

            if (aplicarTransform) {
                const zoomTotal = (conZoom ? camara.zoom : 1) * baseEscala;
                const offsetX = conZoom ? (canvas.width / 2 - camara.x * zoomTotal) : 0;
                const offsetY = conZoom ? (canvas.height / 2 - camara.y * zoomTotal) : 0;
                context.save();
                context.setTransform(zoomTotal, 0, 0, zoomTotal, offsetX, offsetY);
            }
            dibujarCancha(estado);
            dibujarEstelas();
            dibujarPowerUps(estado);
            const escala = escalaDe(estado);
            estado.players.forEach(player => dibujarJugador(player, escala));
            (estado.extraBalls || []).forEach(eb => dibujarPelota(eb, escala));
            if (estado.ball) dibujarPelota(estado.ball, escala);
            if (opciones && opciones.camaraLenta && estado.ball && opciones.impactoLento > 0) {
                dibujarOndaGolpeLento(estado.ball, escala, opciones.impactoLento);
            }
            dibujarPostes(estado);
            dibujarExplosiones();
            if (aplicarTransform) context.restore();
            if (opciones && opciones.camaraLenta) {
                dibujarEfectoCamaraLenta(opciones.impactoLento || 0);
            }
            // El festejo de gol va fijo en la pantalla (no se agranda con el zoom).
            if (celebracion) dibujarCelebracionGol(celebracion);
        }

        function dibujarMiniatura(mapa) {
            const escala = canvas.width / Math.max(1, mapa.width);
            context.save();
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.scale(escala, escala);
            const vacio = estadoVacio(mapa);
            if (mapa.hbs) {
                renderizarCanchaHbs(context, mapa);
                if (vacio.ball) dibujarPelota(vacio.ball, 1);
            } else {
                dibujarCancha(vacio);
                dibujarPostes(vacio);
            }
            context.restore();
        }

        function reiniciarEfectos() {
            efectosVisuales = crearEfectosVisuales();
            cacheHbs = null;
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
