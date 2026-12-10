const test = require('node:test');
const assert = require('node:assert/strict');
const ChatEstado = require('../js/online/chat-estado.js');

test('el chat inicia plegado, sin mensajes sin leer y sin recomendaciones', () => {
    const st = ChatEstado.crearEstadoChat();
    assert.equal(st.abierto, false);
    assert.equal(st.porAtajo, false);
    assert.equal(st.sinLeer, 0);
    assert.equal(st.tieneRecomendacion, false);
});

test('abrir manualmente fija el chat abierto y limpia los sin leer', () => {
    const st = ChatEstado.crearEstadoChat();
    ChatEstado.registrarMensajeChat(st, { propio: false, sistema: false });
    ChatEstado.registrarMensajeChat(st, { propio: false, sistema: false });
    assert.equal(st.sinLeer, 2);

    ChatEstado.alternarChat(st);
    assert.equal(st.abierto, true);
    assert.equal(st.porAtajo, false);
    assert.equal(st.sinLeer, 0);

    // Enviar mensaje cuando se abrió manualmente mantiene el chat abierto
    ChatEstado.alEnviarMensajeChat(st);
    assert.equal(st.abierto, true);

    // Volver a alternar lo pliega
    ChatEstado.alternarChat(st);
    assert.equal(st.abierto, false);
});

test('abrir con Enter marca porAtajo y se pliega automáticamente al enviar o con Escape', () => {
    const st = ChatEstado.crearEstadoChat();
    ChatEstado.abrirChat(st, { porAtajo: true });
    assert.equal(st.abierto, true);
    assert.equal(st.porAtajo, true);

    ChatEstado.alEnviarMensajeChat(st);
    assert.equal(st.abierto, false);
    assert.equal(st.porAtajo, false);

    ChatEstado.abrirChat(st, { porAtajo: true });
    const cerrado = ChatEstado.alPresionarEscapeEnChat(st);
    assert.equal(cerrado, true);
    assert.equal(st.abierto, false);
});

test('si el usuario ya tenía el chat fijado abierto, Enter/Enviar/Escape no lo cierran por la fuerza', () => {
    const st = ChatEstado.crearEstadoChat();
    ChatEstado.abrirChat(st, { porAtajo: false });
    ChatEstado.abrirChat(st, { porAtajo: true });
    assert.equal(st.porAtajo, false);

    ChatEstado.alEnviarMensajeChat(st);
    assert.equal(st.abierto, true);
    assert.equal(ChatEstado.alPresionarEscapeEnChat(st), false);
    assert.equal(st.abierto, true);
});

test('mensajes del sistema o propios no suman sin leer; mensajes ajenos sí hasta 9+', () => {
    const st = ChatEstado.crearEstadoChat();
    ChatEstado.registrarMensajeChat(st, { propio: true });
    ChatEstado.registrarMensajeChat(st, { sistema: true });
    assert.equal(st.sinLeer, 0);
    assert.equal(ChatEstado.formatearSinLeer(st.sinLeer), '');

    for (let i = 0; i < 12; i += 1) {
        ChatEstado.registrarMensajeChat(st, { propio: false, sistema: false });
    }
    assert.equal(st.sinLeer, 12);
    assert.equal(ChatEstado.formatearSinLeer(st.sinLeer), '9+');
});

test('reiniciarEstadoChat y actualizarRecomendacionesChat resetean y reflejan estado correctamente', () => {
    const st = ChatEstado.crearEstadoChat();
    ChatEstado.abrirChat(st);
    ChatEstado.actualizarRecomendacionesChat(st, 2);
    assert.equal(st.tieneRecomendacion, true);

    ChatEstado.reiniciarEstadoChat(st);
    assert.deepEqual(st, {
        abierto: false,
        porAtajo: false,
        sinLeer: 0,
        tieneRecomendacion: false
    });
});
