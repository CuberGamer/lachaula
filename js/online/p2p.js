/**
 * p2p.js
 *
 * Red P2P en estrella (WebRTC DataChannels) con fallback automático por Socket.IO relay:
 * - El creador de la sala (hostId) es el Host autoritativo del partido.
 * - Canal "game" (unordered, maxRetransmits: 0): snapshots 60Hz, inputs y pings P2P.
 * - Canal "ctrl" (ordered): eventos del partido, RPC Guest->Host y replays (con chunking >12KB).
 * - Ticker 60Hz basado en Web Worker (con fallback setInterval).
 */
(function (global) {
    const ICE_CONFIG = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' }
        ]
    };
    const MAX_DC_CHUNK = 12000;
    const RPC_TIMEOUT_MS = 8000;

    function crearTicker60Hz(callback) {
        let worker = null;
        let intervalId = null;
        let activo = true;

        try {
            if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
                const codigo = `
                    let id = null;
                    self.onmessage = function (e) {
                        if (e.data === 'start' && !id) {
                            id = setInterval(function () { self.postMessage(1); }, 1000 / 60);
                        } else if (e.data === 'stop' && id) {
                            clearInterval(id);
                            id = null;
                        }
                    };
                `;
                const blob = new Blob([codigo], { type: 'application/javascript' });
                const url = URL.createObjectURL(blob);
                worker = new Worker(url);
                URL.revokeObjectURL(url);
                worker.onmessage = () => {
                    if (activo) callback();
                };
                worker.postMessage('start');
            }
        } catch {
            worker = null;
        }

        if (!worker) {
            intervalId = setInterval(() => {
                if (activo) callback();
            }, 1000 / 60);
        }

        return {
            detener() {
                activo = false;
                if (worker) {
                    try {
                        worker.postMessage('stop');
                        worker.terminate();
                    } catch {
                        // ignore
                    }
                    worker = null;
                }
                if (intervalId) {
                    clearInterval(intervalId);
                    intervalId = null;
                }
            }
        };
    }

    function crearGestorP2P({
        socket,
        onMensaje,
        onRpc,
        onPeerConectado,
        onEstadoConexion
    }) {
        let salaId = null;
        let tuId = null;
        let hostId = null;
        let jugadoresIds = new Set();

        // peerId -> { pc, gameDc, ctrlDc, iceQueue, haciendoOferta, pingTimer, ultimoPeerReady }
        const peers = new Map();
        const chunkBuffers = new Map();
        const rpcPendientes = new Map();
        let rpcSeq = 0;
        let chunkSeq = 0;
        let pingInterval = null;
        let pingMs = null;
        let ultimoModo = 'relay';

        function soyHost() {
            return !!(tuId && hostId && tuId === hostId);
        }

        function notificarConexion() {
            if (typeof onEstadoConexion !== 'function') return;
            if (!salaId || !hostId) {
                onEstadoConexion({ enSala: false, soyHost: false, hostId: null, pingMs: null, modo: 'server' });
                return;
            }
            if (soyHost()) {
                onEstadoConexion({ enSala: true, soyHost: true, hostId, pingMs: 0, modo: 'host' });
                return;
            }
            const hostPeer = peers.get(hostId);
            const dcAbierto = !!(hostPeer && hostPeer.gameDc && hostPeer.gameDc.readyState === 'open');
            ultimoModo = dcAbierto ? 'p2p' : 'relay';
            onEstadoConexion({
                enSala: true,
                soyHost: false,
                hostId,
                pingMs,
                modo: ultimoModo
            });
        }

        function limpiarPeer(peerId) {
            const p = peers.get(peerId);
            if (!p) return;
            peers.delete(peerId);
            try {
                if (p.gameDc) p.gameDc.close();
            } catch { /* ignore */ }
            try {
                if (p.ctrlDc) p.ctrlDc.close();
            } catch { /* ignore */ }
            try {
                if (p.pc) p.pc.close();
            } catch { /* ignore */ }
        }

        function limpiarTodo() {
            salaId = null;
            tuId = null;
            hostId = null;
            jugadoresIds.clear();
            pingMs = null;
            ultimoModo = 'relay';
            if (pingInterval) {
                clearInterval(pingInterval);
                pingInterval = null;
            }
            Array.from(peers.keys()).forEach(limpiarPeer);
            chunkBuffers.clear();
            rpcPendientes.forEach(entry => {
                clearTimeout(entry.timer);
                entry.resolve({ error: 'Se cerró la conexión con el host.' });
            });
            rpcPendientes.clear();
            notificarConexion();
        }

        function enviarRawDc(dc, raw) {
            if (!dc || dc.readyState !== 'open') return false;
            try {
                if (raw.length <= MAX_DC_CHUNK) {
                    dc.send(raw);
                    return true;
                }
                const id = `${tuId || 'x'}_${++chunkSeq}`;
                const total = Math.ceil(raw.length / MAX_DC_CHUNK);
                for (let i = 0; i < total; i += 1) {
                    const parte = raw.slice(i * MAX_DC_CHUNK, (i + 1) * MAX_DC_CHUNK);
                    dc.send(JSON.stringify({ __ch: id, i, n: total, d: parte }));
                }
                return true;
            } catch {
                return false;
            }
        }

        function enviarAPeer(peerId, canal, tipo, data) {
            if (!salaId || !peerId || peerId === tuId) return;
            const paquete = { t: tipo, p: data };
            const peer = peers.get(peerId);
            const dc = peer && (canal === 'game' ? peer.gameDc : peer.ctrlDc);
            if (dc && dc.readyState === 'open') {
                const raw = JSON.stringify(paquete);
                if (canal === 'game') {
                    if (raw.length <= MAX_DC_CHUNK && enviarRawDc(dc, raw)) return;
                } else if (enviarRawDc(dc, raw)) {
                    return;
                }
            }
            socket.emit('p2p:relay', { to: peerId, ch: canal, pkt: paquete });
        }

        function emitirATodos(canal, tipo, data) {
            if (!salaId) return;
            const esGame = canal === 'game';
            let paquete = null;
            let raw = null;
            jugadoresIds.forEach(id => {
                if (id === tuId) return;
                const peer = peers.get(id);
                const dc = peer && (esGame ? peer.gameDc : peer.ctrlDc);
                if (dc && dc.readyState === 'open') {
                    if (raw === null) {
                        paquete = { t: tipo, p: data };
                        raw = JSON.stringify(paquete);
                    }
                    if (esGame) {
                        if (raw.length <= MAX_DC_CHUNK && enviarRawDc(dc, raw)) return;
                    } else if (enviarRawDc(dc, raw)) {
                        return;
                    }
                }
                if (paquete === null) paquete = { t: tipo, p: data };
                socket.emit('p2p:relay', { to: id, ch: canal, pkt: paquete });
            });
        }

        function emitirAHost(canal, tipo, data) {
            if (!salaId || !hostId || soyHost()) return;
            enviarAPeer(hostId, canal, tipo, data);
        }

        function procesarPaquete(fromId, canal, pkt) {
            if (!pkt || typeof pkt !== 'object') return;
            if (pkt.__ch) {
                const key = `${fromId}:${pkt.__ch}`;
                let entry = chunkBuffers.get(key);
                if (!entry) {
                    entry = { total: pkt.n, partes: new Array(pkt.n), recibidas: 0, at: Date.now() };
                    chunkBuffers.set(key, entry);
                }
                if (pkt.i >= 0 && pkt.i < entry.total && entry.partes[pkt.i] === undefined) {
                    entry.partes[pkt.i] = pkt.d;
                    entry.recibidas += 1;
                }
                if (entry.recibidas >= entry.total) {
                    chunkBuffers.delete(key);
                    try {
                        const completo = JSON.parse(entry.partes.join(''));
                        procesarPaquete(fromId, canal, completo);
                    } catch {
                        // chunk inválido
                    }
                }
                return;
            }

            const tipo = pkt.t;
            const payload = pkt.p;

            if (tipo === 'p2p:ping') {
                enviarAPeer(fromId, 'game', 'p2p:pong', payload);
                return;
            }
            if (tipo === 'p2p:pong') {
                if (payload && Number.isFinite(payload.ts)) {
                    pingMs = Math.max(0, Math.round(performance.now() - payload.ts));
                    notificarConexion();
                }
                return;
            }

            if (tipo === 'rpc:req') {
                if (!soyHost()) return;
                const reqId = payload && payload.id;
                const evento = payload && payload.ev;
                const datos = payload && payload.d;
                Promise.resolve(
                    typeof onRpc === 'function'
                        ? onRpc({ fromId, evento, datos })
                        : { error: 'Sin manejador de host.' }
                ).then(res => {
                    enviarAPeer(fromId, 'ctrl', 'rpc:res', { id: reqId, res: res || {} });
                }).catch(err => {
                    enviarAPeer(fromId, 'ctrl', 'rpc:res', { id: reqId, res: { error: (err && err.message) || 'Error del host.' } });
                });
                return;
            }

            if (tipo === 'rpc:res') {
                const reqId = payload && payload.id;
                const entry = rpcPendientes.get(reqId);
                if (entry) {
                    rpcPendientes.delete(reqId);
                    clearTimeout(entry.timer);
                    entry.resolve(payload.res || {});
                }
                return;
            }

            if (typeof onMensaje === 'function') {
                onMensaje({ fromId, canal, tipo, data: payload });
            }
        }

        function adjuntarDataChannel(peerId, dc, nombreCanal) {
            const peer = peers.get(peerId);
            if (!peer) return;
            if (nombreCanal === 'game') peer.gameDc = dc;
            else peer.ctrlDc = dc;

            dc.onopen = () => {
                notificarConexion();
                if (nombreCanal === 'ctrl' && soyHost() && typeof onPeerConectado === 'function') {
                    onPeerConectado(peerId);
                }
                if (nombreCanal === 'game' && !soyHost() && peerId === hostId) {
                    enviarAPeer(hostId, 'game', 'p2p:ping', { ts: performance.now() });
                }
            };
            dc.onclose = () => {
                notificarConexion();
            };
            dc.onerror = () => {
                notificarConexion();
            };
            dc.onmessage = evento => {
                try {
                    const pkt = JSON.parse(evento.data);
                    procesarPaquete(peerId, nombreCanal, pkt);
                } catch {
                    // JSON inválido
                }
            };
        }

        function crearPeer(peerId, soyIniciador) {
            limpiarPeer(peerId);
            if (typeof RTCPeerConnection === 'undefined') return null;

            const pc = new RTCPeerConnection(ICE_CONFIG);
            const peer = {
                pc,
                gameDc: null,
                ctrlDc: null,
                iceQueue: [],
                soyIniciador
            };
            peers.set(peerId, peer);

            pc.onicecandidate = evento => {
                if (evento.candidate && salaId) {
                    socket.emit('rtc:signal', {
                        to: peerId,
                        signal: { type: 'candidate', candidate: evento.candidate }
                    });
                }
            };

            pc.onconnectionstatechange = () => {
                if (pc.connectionState === 'connected') {
                    notificarConexion();
                } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                    notificarConexion();
                }
            };

            if (soyIniciador) {
                const gameDc = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
                const ctrlDc = pc.createDataChannel('ctrl', { ordered: true });
                adjuntarDataChannel(peerId, gameDc, 'game');
                adjuntarDataChannel(peerId, ctrlDc, 'ctrl');

                pc.createOffer()
                    .then(offer => pc.setLocalDescription(offer))
                    .then(() => {
                        if (salaId && pc.localDescription) {
                            socket.emit('rtc:signal', {
                                to: peerId,
                                signal: { type: 'offer', sdp: pc.localDescription }
                            });
                        }
                    })
                    .catch(() => { /* fallback a relay */ });
            } else {
                pc.ondatachannel = evento => {
                    const dc = evento.channel;
                    const nombre = dc.label === 'game' ? 'game' : 'ctrl';
                    adjuntarDataChannel(peerId, dc, nombre);
                };
            }

            return peer;
        }

        async function manejarSignal(fromId, signal) {
            if (!salaId || !fromId || !signal) return;
            if (signal.type === 'ready') {
                if (soyHost() && jugadoresIds.has(fromId)) {
                    crearPeer(fromId, true);
                    if (typeof onPeerConectado === 'function') {
                        onPeerConectado(fromId);
                    }
                }
                return;
            }

            let peer = peers.get(fromId);
            if (signal.type === 'offer') {
                peer = crearPeer(fromId, false);
                if (!peer) return;
                try {
                    await peer.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                    while (peer.iceQueue.length) {
                        await peer.pc.addIceCandidate(peer.iceQueue.shift());
                    }
                    const answer = await peer.pc.createAnswer();
                    await peer.pc.setLocalDescription(answer);
                    socket.emit('rtc:signal', {
                        to: fromId,
                        signal: { type: 'answer', sdp: peer.pc.localDescription }
                    });
                } catch {
                    // fallback a relay
                }
                return;
            }

            if (!peer) return;
            if (signal.type === 'answer') {
                try {
                    await peer.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                    while (peer.iceQueue.length) {
                        await peer.pc.addIceCandidate(peer.iceQueue.shift());
                    }
                } catch {
                    // fallback a relay
                }
            } else if (signal.type === 'candidate' && signal.candidate) {
                try {
                    if (peer.pc.remoteDescription) {
                        await peer.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
                    } else {
                        peer.iceQueue.push(new RTCIceCandidate(signal.candidate));
                    }
                } catch {
                    // ignorar candidato inválido
                }
            }
        }

        socket.on('rtc:signal', payload => {
            if (!payload || !payload.from || !payload.signal) return;
            manejarSignal(payload.from, payload.signal);
        });

        socket.on('p2p:relay', payload => {
            if (!payload || !payload.from || !payload.pkt) return;
            procesarPaquete(payload.from, payload.ch || 'ctrl', payload.pkt);
        });

        function iniciarPingLoop() {
            if (pingInterval) clearInterval(pingInterval);
            pingInterval = setInterval(() => {
                if (!salaId || !hostId || soyHost()) return;
                enviarAPeer(hostId, 'game', 'p2p:ping', { ts: performance.now() });
                // Limpiar buffers de chunks viejos (> 10s)
                const ahora = Date.now();
                chunkBuffers.forEach((v, k) => {
                    if (ahora - v.at > 10000) chunkBuffers.delete(k);
                });
            }, 1000);
        }

        function sincronizarSala(sala, miId) {
            if (!sala || !miId) {
                limpiarTodo();
                return;
            }
            const cambioSala = salaId !== sala.id;
            const cambioHost = hostId !== sala.hostId;
            salaId = sala.id;
            tuId = miId;
            hostId = sala.hostId || null;

            const activos = new Set(
                (sala.jugadores || [])
                    .filter(j => !j.desconectado)
                    .map(j => j.id)
            );
            jugadoresIds = activos;

            if (!pingInterval) iniciarPingLoop();

            if (cambioSala || cambioHost) {
                Array.from(peers.keys()).forEach(limpiarPeer);
                pingMs = soyHost() ? 0 : null;
            }

            if (soyHost()) {
                Array.from(peers.keys()).forEach(pid => {
                    if (!activos.has(pid) || pid === tuId) limpiarPeer(pid);
                });
                activos.forEach(pid => {
                    if (pid !== tuId && !peers.has(pid)) {
                        crearPeer(pid, true);
                    }
                });
            } else {
                Array.from(peers.keys()).forEach(pid => {
                    if (pid !== hostId) limpiarPeer(pid);
                });
                if (hostId && (cambioSala || cambioHost)) {
                    socket.emit('rtc:signal', { to: hostId, signal: { type: 'ready' } });
                }
            }

            notificarConexion();
        }

        function llamarHost(evento, datos = {}) {
            if (!salaId || !hostId) return Promise.resolve({ error: 'No hay host disponible.' });
            if (soyHost()) {
                return Promise.resolve(
                    typeof onRpc === 'function'
                        ? onRpc({ fromId: tuId, evento, datos })
                        : { error: 'Sin manejador de host.' }
                );
            }
            return new Promise(resolve => {
                const reqId = `${tuId}_${++rpcSeq}`;
                const timer = setTimeout(() => {
                    rpcPendientes.delete(reqId);
                    resolve({ error: 'El host no respondió a tiempo.' });
                }, RPC_TIMEOUT_MS);
                rpcPendientes.set(reqId, { resolve, timer });
                enviarAPeer(hostId, 'ctrl', 'rpc:req', { id: reqId, ev: evento, d: datos });
            });
        }

        return {
            sincronizarSala,
            limpiarTodo,
            soyHost,
            emitirATodos,
            enviarAPeer,
            emitirAHost,
            llamarHost,
            obtenerHostId: () => hostId,
            obtenerPingMs: () => pingMs,
            obtenerModo: () => (soyHost() ? 'host' : ultimoModo)
        };
    }

    global.P2POnline = {
        crearGestorP2P,
        crearTicker60Hz
    };
})(typeof globalThis !== 'undefined' ? globalThis : this);
