const socket = io({ autoConnect: false });
const input = document.getElementById("chat_box");
const messages = document.getElementById("messages");
const sendBtn = document.getElementById("send");
const onlineUsersList = document.getElementById("online_users");
const connection = document.getElementById("send-status");
const typingIndicator = document.getElementById("typing-indicator");
const typingText = document.getElementById("typing-text");
const main = document.getElementById("main-container");
const roomid = main.dataset.roomid;
const userId = main.dataset.userId;
const pending = new Map();
const displayedMessageIds = new Set(Array.from(messages.querySelectorAll("[data-message-id]"), (node) => node.dataset.messageId));

const TYPING_IDLE_MS = 2000;
const TYPING_HEARTBEAT_MS = 1500;
const REMOTE_TYPING_TTL_MS = 4000;

let roomJoined = false;
let isCurrentlyTyping = false;
let lastTypingSentAt = 0;
let stopTypingTimer = null;
const remoteTypers = new Map();

function renderTypingIndicator() {
    if (!typingIndicator || !typingText) return;
    const names = Array.from(remoteTypers.values(), (entry) => entry.name);
    if (names.length === 0) {
        typingIndicator.hidden = true;
        typingText.textContent = "";
        return;
    }
    if (names.length === 1) {
        typingText.textContent = `${names[0]} is typing`;
    } else if (names.length === 2) {
        typingText.textContent = `${names[0]} and ${names[1]} are typing`;
    } else {
        const others = names.length - 2;
        typingText.textContent = `${names[0]}, ${names[1]} and ${others} ${others === 1 ? "other" : "others"} are typing`;
    }
    typingIndicator.hidden = false;
}

function clearRemoteTyping(senderId) {
    const entry = remoteTypers.get(senderId);
    if (!entry) return;
    clearTimeout(entry.timer);
    remoteTypers.delete(senderId);
    renderTypingIndicator();
}

function clearAllRemoteTyping() {
    for (const entry of remoteTypers.values()) {
        clearTimeout(entry.timer);
    }
    remoteTypers.clear();
    renderTypingIndicator();
}

function setRemoteTyping(senderId, senderName) {
    const existing = remoteTypers.get(senderId);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => clearRemoteTyping(senderId), REMOTE_TYPING_TTL_MS);
    remoteTypers.set(senderId, { name: senderName, timer });
    renderTypingIndicator();
}

function stopTyping() {
    if (stopTypingTimer) {
        clearTimeout(stopTypingTimer);
        stopTypingTimer = null;
    }
    if (!isCurrentlyTyping) return;
    isCurrentlyTyping = false;
    lastTypingSentAt = 0;
    if (socket.connected && roomJoined) {
        socket.emit("typing", { roomid, isTyping: false });
    }
}

function handleTypingInput() {
    if (!socket.connected || !roomJoined) return;
    if (!input.value.trim()) {
        stopTyping();
        return;
    }
    const now = Date.now();
    if (!isCurrentlyTyping || now - lastTypingSentAt >= TYPING_HEARTBEAT_MS) {
        isCurrentlyTyping = true;
        lastTypingSentAt = now;
        socket.emit("typing", { roomid, isTyping: true });
    }
    if (stopTypingTimer) clearTimeout(stopTypingTimer);
    stopTypingTimer = setTimeout(stopTyping, TYPING_IDLE_MS);
}


const delivery = document.getElementById("delivery");
const jump = document.getElementById("jump");
const count = document.getElementById("count");
const draftKey = "relay:draft:" + userId + ":" + roomid;
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

function formatTime(node) {
    if (!node.dateTime) return;
    const value = new Date(node.dateTime);
    if (Number.isNaN(value.getTime())) return;
    const today = value.toDateString() === new Date().toDateString();
    node.textContent = (today ? "" : date.format(value) + " · ") + clock.format(value);
    node.title = value.toLocaleString();
}

function resize() {
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
    sendBtn.disabled = !roomJoined || !input.value.trim() || pending.size > 0;
}

function saveDraft() {
    try {
        if (input.value) sessionStorage.setItem(draftKey, input.value);
        else sessionStorage.removeItem(draftKey);
    } catch { /* Browser storage is optional. */ }
    resize();
}

function scrollDown() {
    messages.scrollTop = messages.scrollHeight;
    jump.hidden = true;
}

function atBottom() {
    return messages.scrollHeight - messages.scrollTop - messages.clientHeight < 70;
}

try { input.value = sessionStorage.getItem(draftKey) || ""; } catch {}
resize();
messages.querySelectorAll("time").forEach(formatTime);
scrollDown();
jump.addEventListener("click", scrollDown);
messages.addEventListener("scroll", () => { if (atBottom()) jump.hidden = true; });
sendBtn.addEventListener("click", sendMessage);
input.addEventListener("input", () => {
    saveDraft();
    handleTypingInput();
});
input.addEventListener("blur", stopTyping);
input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendMessage();
    }
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopTyping();
});
window.addEventListener("pagehide", () => {
    stopTyping();
    socket.disconnect();
});
window.addEventListener("pageshow", event => {
    if (event.persisted) window.location.reload();
});

let retry = null;

function finish(requestId, ok, error) {
    const entry = pending.get(requestId);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(requestId);
    retry = ok ? null : { message: entry.message, requestId };
    if (ok && input.value.trim() === entry.message) input.value = "";
    delivery.textContent = ok ? "✓ Saved" : error || "Save unconfirmed. Send again to retry.";
    saveDraft();
}

function sendMessage() {
    const message = input.value.trim();
    if (!roomJoined || !socket.connected || !message || pending.size) return;
    stopTyping();
    const requestId = retry?.message === message ? retry.requestId : crypto.randomUUID();
    const entry = { message, timer: setTimeout(() => finish(requestId, false), 15000) };
    pending.set(requestId, entry);
    delivery.textContent = "Sending…";
    resize();
    socket.timeout(12000).emit("new_msg", { message, roomid, requestId }, (error, result) => {
        if (pending.get(requestId) !== entry) return;
        if (error || !result?.ok) finish(requestId, false, result?.error);
        else delivery.textContent = result.queued ? "Queued · waiting for save…" : "Saving…";
    });
}

socket.on("message_status", result => finish(result.requestId, result.ok));

function showMessage(data) {
    if (data.roomid !== roomid) return;
    if (data.senderId) clearRemoteTyping(data.senderId);
    const mine = data.senderId === userId;
    if (mine && data.messageId) {
        if (retry?.requestId === data.messageId && !pending.size) {
            pending.set(data.messageId, retry);
        }
        finish(data.messageId, true);
    }
    if (data.messageId && displayedMessageIds.has(data.messageId)) return;
    if (data.messageId) displayedMessageIds.add(data.messageId);
    const follow = atBottom() || mine;
    const item = document.createElement("article");
    item.className = mine ? "message self" : "message other";
    if (data.messageId) item.dataset.messageId = data.messageId;
    const meta = document.createElement("div");
    meta.className = "meta";
    const sender = document.createElement("b");
    sender.textContent = mine ? "You" : data.sender;
    const time = document.createElement("time");
    time.dateTime = data.createdAt || "";
    formatTime(time);
    meta.append(sender, time);
    const body = document.createElement("p");
    body.textContent = data.message;
    item.append(meta, body);
    messages.append(item);
    if (follow) scrollDown();
    else jump.hidden = false;
}

// Subscribe first, then reconcile the latest history. Buffer live events while
// reading so a late HTTP response cannot move older messages below new ones.
let buffer = null;
socket.on("msg_rcvd", data => {
    if (buffer) buffer.push(data);
    else showMessage(data);
});

async function catchUp() {
    const queue = [];
    buffer = queue;
    try {
        const response = await fetch("/chat/" + roomid + "/history", {
            headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new Error();
        const history = await response.json();
        if (buffer === queue) history.filter(item => item.messageId).forEach(showMessage);
    } catch {
        if (buffer === queue) delivery.textContent = "History sync failed. Refresh to try again.";
    } finally {
        if (buffer === queue) {
            buffer = null;
            queue.forEach(showMessage);
        }
    }
}

socket.on("connect", () => {
    connection.textContent = "Joining…";
    socket.timeout(10000).emit("join_room", { roomid }, (error, result) => {
        if (!socket.connected) return;
        roomJoined = !error && result?.ok;
        connection.classList.toggle("ready", Boolean(roomJoined));
        connection.textContent = roomJoined ? "Connected" : result?.error || "Join failed. Refresh to retry.";
        resize();
        if (roomJoined) catchUp();
    });
});

socket.on("disconnect", reason => {
    roomJoined = false;
    stopTyping();
    clearAllRemoteTyping();
    buffer = null;
    onlineUsersList.replaceChildren();
    count.textContent = "0";
    connection.classList.remove("ready");
    connection.textContent = reason === "io server disconnect" ? "Session closed. Reload to sign in." : "Reconnecting…";
    resize();
});

socket.on("connect_error", error => { connection.textContent = error.message; });
socket.on("server_error", message => { connection.textContent = message; });
socket.on("user_typing", (data) => {
    if (!data || data.roomid !== roomid || !data.senderId || data.senderId === userId) return;
    if (data.isTyping) {
        setRemoteTyping(data.senderId, data.sender || "Someone");
    } else {
        clearRemoteTyping(data.senderId);
    }
});

socket.on("update_online_users", (users) => {
    onlineUsersList.replaceChildren();
    count.textContent = users.length;
    for (const username of users.filter((name) => typeof name === "string" && name.trim())) {
        const item = document.createElement("li");
        item.textContent = username;
        onlineUsersList.appendChild(item);
    }
});

socket.connect();
