// Only run in the local Compose web container. Start another Node process on
// an internal port so real clients can exercise both directions of fanout.
const { fork } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: sleep } = require("node:timers/promises");
const { mongodbTarget, port, deliveryMode } = require("../config/server-config");

async function main() {
    if (mongodbTarget !== "local" || deliveryMode !== "kafka" || !process.env.SESSION_SECRET) {
        throw new Error("Requires local Kafka profile with a shared session secret");
    }
    const peerPort = port + 10;
    const peer = fork(require.resolve("../index"), [], { env: { ...process.env, PORT: String(peerPort) } });
    try {
        const readyUrl = `http://127.0.0.1:${peerPort}/health/ready`;
        for (let i = 0; i < 60; i++) {
            if (peer.exitCode !== null) throw new Error("Second server stopped");
            const response = await fetch(readyUrl, { signal: AbortSignal.timeout(1000) }).catch(() => null);
            if (response?.ok) break;
            if (i === 59) throw new Error("Second server did not become ready");
            await sleep(500);
        }
        const probe = fork(require.resolve("./room-authorization-integration"), ["--peer"]);
        const [code] = await once(probe, "exit");
        if (code !== 0) throw new Error("Two-node chat probe failed");
        console.log("Verified bidirectional delivery across web processes", port, peerPort);
    } finally {
        peer.kill("SIGTERM");
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
