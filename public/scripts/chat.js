const socket = io({ autoConnect: false });
const input = document.getElementById("chat_box");
const messages = document.getElementById("messages");
const sendBtn = document.getElementById("send");
const onlineUsersList = document.getElementById("online_users");
const status = document.getElementById("send-status");
const typingIndicator = document.getElementById("typing-indicator");
const typingText = document.getElementById("typing-text");
const main = document.getElementById("main-container");
const roomid = main.dataset.roomid;
const user = main.dataset.user;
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

sendBtn.addEventListener("click", sendMessage);
input.addEventListener("input", handleTypingInput);
input.addEventListener("blur", stopTyping);
input.addEventListener("keypress", (event) => {
    if (event.key === "Enter") sendMessage();
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopTyping();
});
window.addEventListener("pagehide", stopTyping);

function sendMessage() {
    const message = input.value.trim();
    if (!message) return;
    stopTyping();
    const requestId = crypto.randomUUID();
    pending.set(requestId, message);
    socket.emit("new_msg", { message, roomid, requestId }, (result) => {
        if (!result || !result.ok) {
            pending.delete(requestId);
            status.textContent = result?.error || "Message could not be sent";
        } else if (pending.has(requestId)) {
            status.textContent = "Message queued; saving…";
        }
    });
}

socket.on("message_status", (result) => {
    const sentText = pending.get(result.requestId);
    if (sentText === undefined) return;
    pending.delete(result.requestId);
    if (result.ok) {
        if (input.value.trim() === sentText) input.value = "";
        status.textContent = "Message saved";
    } else {
        status.textContent = "Message was not saved. Please try again.";
    }
});

socket.on("connect", () => {
    roomJoined = false;
    status.textContent = "Connected";
    socket.emit("join_room", { roomid }, (result) => {
        if (result && result.ok) {
            roomJoined = true;
            sendBtn.disabled = false;
        } else {
            roomJoined = false;
            sendBtn.disabled = true;
            status.textContent = result?.error || "Unable to join room";
        }
    });
});
socket.on("disconnect", () => {
    roomJoined = false;
    isCurrentlyTyping = false;
    lastTypingSentAt = 0;
    if (stopTypingTimer) {
        clearTimeout(stopTypingTimer);
        stopTypingTimer = null;
    }
    clearAllRemoteTyping();
    sendBtn.disabled = true;
    status.textContent = "Disconnected. Reconnecting…";
});
socket.on("connect_error", (error) => { status.textContent = error.message; });
socket.on("server_error", (message) => { status.textContent = message; });

socket.on("user_typing", (data) => {
    if (!data || data.roomid !== roomid || !data.senderId || data.senderId === userId) return;
    if (data.isTyping) {
        setRemoteTyping(data.senderId, data.sender || "Someone");
    } else {
        clearRemoteTyping(data.senderId);
    }
});

socket.on("msg_rcvd", (data) => {
    if (data.senderId) clearRemoteTyping(data.senderId);
    if (data.messageId && displayedMessageIds.has(data.messageId)) return;
    if (data.messageId) displayedMessageIds.add(data.messageId);
    const item = document.createElement("div");
    item.classList.add("message", data.senderId === userId ? "self" : "other");
    if (data.messageId) item.dataset.messageId = data.messageId;
    const sender = document.createElement("div");
    sender.className = "sender";
    sender.textContent = data.sender;
    item.append(sender, document.createTextNode(data.message));
    messages.appendChild(item);
    messages.scrollTop = messages.scrollHeight;
});

socket.on("update_online_users", (users) => {
    onlineUsersList.replaceChildren();
    for (const username of users.filter((name) => typeof name === "string" && name.trim())) {
        const item = document.createElement("li");
        item.textContent = username;
        onlineUsersList.appendChild(item);
    }
});

window.addEventListener("load", () => {
    messages.scrollTo({ top: messages.scrollHeight, behavior: "smooth" });
});

socket.connect();