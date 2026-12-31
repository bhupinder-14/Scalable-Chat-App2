# Distributed profile

```mermaid
flowchart LR
    BrowserA[Browser session A] <-->|HTTP + Socket.IO| Web[Node.js + Express + Socket.IO]
    BrowserB[Browser session B] <-->|HTTP + Socket.IO| Web
    Web -->|User, group, history queries| Mongo[(MongoDB)]
    Web -->|Validated message record| Kafka[(Kafka: Chats topic)]
    Kafka -->|Consumer group| Worker[Node.js message worker]
    Worker -->|Idempotent upsert| Mongo
    Worker -->|Publish room event after save| Redis[(Redis Pub/Sub)]
    Redis -->|room:ObjectId channel| Web
    Web -->|Socket.IO room broadcast| BrowserA
    Web -->|Socket.IO room broadcast| BrowserB
```

## Message sequence

1. `index.js` starts Express and Socket.IO after MongoDB, Redis and the Kafka producer are available.
2. Authenticated socket handlers verify group existence/participant access and validate the message before `produceMessage()` writes a Kafka record keyed by UUID message ID.
3. `worker.js` consumes `Chats`. `kafka/messagePipeline.js` validates the record, performs a MongoDB upsert keyed by `messageId`, then publishes the saved message to `room:<roomid>` in Redis.
4. Each web process subscribed to that room broadcasts to its local Socket.IO room and returns persistence status to the originating socket.

## Free hosted profile

Set DELIVERY_MODE=direct to run one web process. The server calls the same persistence function as the Kafka worker and emits to local sockets after the MongoDB upsert. No Redis client, broker or worker is started. Reconnects read authorized recent history from MongoDB.

## Deployment boundary

The local Compose stack runs one web process and one worker. The Redis channel carries messages and typing across subscribers. Presence, live session revocation and rate limits are local to a process. See [deployment notes](DEPLOYMENT.md) for the remaining work before adding replicas.
