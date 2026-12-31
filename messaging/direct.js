const { EventEmitter } = require("node:events");
const { createPersistAndFanout } = require("../kafka/messagePipeline");

// A single web process can notify its own sockets after the durable write.
// Reuse the worker's validation, upsert and event format in both profiles.
function directDelivery(Chat) {
    const events = new EventEmitter();
    const pub = {
        async publish(channel, payload) {
            events.emit("message", channel, payload);
        },
    };
    return { pub, events, produceMessage: createPersistAndFanout({ Chat, pub }) };
}

module.exports = { directDelivery };
