# Two-minute demo

1. Open a regular window and a private window. Register two different test accounts with disposable passwords. Start a direct message by username. Refresh the second inbox to see the new thread.
2. Type a message and show the typing indicator and member count. Send it and check **Saved** in the sending window. Refresh both windows to show persisted history.
3. Create a public room and explain that everyone with an account can read it. Try the inbox filter. On mobile, use the back arrow to return to the inbox.
4. In a local Compose demo, stop just the worker with `docker compose --env-file .env.local stop worker`. Send a short message. Show that broker acceptance and a saved message are different states. Restart it promptly with `docker compose --env-file .env.local start worker`. Show the saved record and the matching message ID in web and worker logs. A delayed acknowledgement can produce a retry prompt. Retrying the same text in this tab reuses its ID.
5. Explain why the free single-instance demo writes directly to MongoDB. Show the full architecture and tests on GitHub. Avoid publishing raw logs, passwords or conversation contents.
