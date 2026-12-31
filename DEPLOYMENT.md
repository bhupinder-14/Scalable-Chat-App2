# Hosting Relay

Deploy one copy from **bhupinder-14/Scalable-Chat-App**. The second repository is a source mirror. Both contain the same Dockerfile and Render Blueprint. Running two free web services would split live chats and consume a shared quota.

## Free demo on Render and MongoDB Atlas

This profile uses one Node process with Express, EJS, Socket.IO and Mongoose. The server saves to MongoDB before broadcasting to sockets in this process. The standard Docker Compose profile continues to use Kafka, a separate worker and Redis.

1. Create a dedicated [Atlas free cluster](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/) in a demo project. Choose a nearby region such as Singapore. Use a new database user scoped to readWrite on **relay_demo** only. Keep real conversations and personal data out of this public demo.
2. Use [Render's Blueprint flow](https://dashboard.render.com/blueprint/new?repo=https://github.com/bhupinder-14/Scalable-Chat-App) with **main**, or create one Docker Web Service with the values below. Use only one method. Confirm the plan is Free and review workspace usage and spending controls. Use a workspace without a payment method if you require a hard zero spend.
3. Put the Atlas driver URI in the private DB_URL field. Include the database name before the question mark. Percent-encode credentials. Never put it in the repository, logs, images or sample files. The Blueprint generates a stable session secret.
4. In the service's Connect menu, copy all outbound IP ranges for that region. Allow just those ranges in the dedicated Atlas project's network access list. Do not open the database to the entire internet. Retry the deploy if it started before network access was configured.
5. Check the public HTTPS URL and /health/ready. Expect status ready with deliveryMode direct. Register demo accounts in separate browser profiles. Send a private message, refresh, then verify it survives a service restart. Check /health/live separately. A successful health check alone does not exercise messaging.
6. Deploy subsequent verified commits manually from the primary repository. To roll back, redeploy the last working commit, keeping the database and session secret unchanged.

| Setting | Value |
| --- | --- |
| Runtime, plan, region | Docker, Free, Singapore |
| Health check | /health/ready |
| NODE_ENV | production |
| DELIVERY_MODE | direct |
| MONGODB_TARGET | atlas |
| DB_URL | private MongoDB URI ending in /relay_demo with driver options |
| SESSION_SECRET | unique generated secret of at least 32 characters |
| TRUST_PROXY | 1 for the Render proxy |
| PORT and RENDER_EXTERNAL_URL | supplied by Render |
| ALLOWED_ORIGINS | optional additional exact HTTPS origin for a custom domain |

Use the default HTTPS host for both the pages and sockets. The cookie is Secure in production. A separate frontend origin also needs a deliberate change to the HTTP origin check and session handling.

[Render Free](https://render.com/docs/free) can sleep after 15 idle minutes. A visit wakes it, usually in about a minute. The filesystem is ephemeral. The free hours are shared across the workspace and overage rules apply to bandwidth and build minutes. [Atlas Free](https://www.mongodb.com/docs/atlas/pause-terminate-cluster/) can pause after 30 days of inactivity and require manual resume. Test the link before interviews. Never use a synthetic keep-alive to defeat free-tier sleep.

## Deployment choices

| Option | When to choose it | Tradeoff |
| --- | --- | --- |
| Render Free + Atlas Free | A public link with durable accounts and history | Cold starts, quotas and single-process delivery |
| Docker Compose locally | Demonstrate Kafka recovery, Redis broadcast and worker health | Requires Docker and a running laptop |
| A VM with Docker and a TLS proxy | Keep the full pipeline online on a single host | Operate backups, patching, TLS and disk monitoring. No high availability. Do not expose local infrastructure ports. |
| Managed containers, Atlas, Redis and Kafka | Independent workers and horizontal scale | Budget for the services, configure TLS and broker authentication, and address shared presence and session revocation |
| Vercel static client with a separate backend | A future SPA with independent releases | Adds two deployments and cross-origin coordination. A worker still needs long-lived compute. |
| Kubernetes | Demonstrate orchestration after load testing | Higher operational cost and complexity |

## Frontend choices

| Design | Assessment |
| --- | --- |
| EJS partials and browser JavaScript | Current choice. Server-rendered history, same-origin sessions and no extra build step. Navigation rejoins sockets. |
| React, TypeScript and Vite served by Express | Best next step for persistent navigation, unread state and optimistic updates. Keep one Socket.IO connection in a provider, route by room ID and reconcile by message ID. Add authenticated JSON endpoints first. |
| Progressive React islands or HTMX | Migrate one feature at a time while keeping forms and templates. Avoid two owners for live message state. |
| Next.js or another SSR framework | Useful if a public site with server rendering becomes important. Adds little for authenticated chat alone. |
| Vue or Svelte SPA | Similar architecture to the Vite option with different component conventions. |
| PWA | Add installability on top of any option. Keep private pages and history out of shared caches. |

## Operating boundaries

The distributed profile publishes saved records to room channels. Each subscribed web process emits locally. HTTP polling across multiple instances requires [session affinity](https://socket.io/docs/v4/using-multiple-nodes/). Presence, live logout disconnection and throttling are process-local. Add shared state and cross-instance revocation before running replicas. A two-node delivery and failure test should precede scale claims. Never run a second direct-mode instance against the same database and expect live fanout.

Full Compose is a development configuration. For a public deployment of that pipeline, isolate the brokers, configure authenticated encrypted connections, provision durable volumes and backups, and monitor worker readiness separately. The repository's Kafka client currently expects a private local broker.
