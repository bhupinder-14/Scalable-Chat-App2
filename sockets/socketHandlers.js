const crypto = require("crypto");
const mongoose = require("mongoose");
const Group = require("../models/group");
const socketRegistry = require("../security/socketRegistry");
function distributedDelivery() {
    const { pub, sub } = require("../redis/redisClient");
    return { pub, sub, events: sub, produceMessage: require("../kafka/kafka").produceMessage };
}
const { canAccessRoom } = require("../security/roomAccess");

const delivery = process.env.DELIVERY_MODE === "direct" ? null : distributedDelivery();

module.exports = (io, transport = delivery) => {
    const { pub, sub, events, produceMessage } = transport;
    const onlineUsers = new Map();
    const connectionCounts = new Map();
    const MESSAGE_WINDOW_MS = 10_000;
    const MESSAGE_LIMIT = 8;
    const TYPING_WINDOW_MS = 5_000;
    const TYPING_LIMIT = 15;
    const CONNECTION_LIMIT = 4;

    async function publishTyping(roomid, senderId, sender, isTyping) {
        try {
            await pub.publish(`typing:${roomid}`, JSON.stringify({
                roomid,
                senderId,
                sender,
                isTyping,
            }));
        } catch (error) {
            console.error(JSON.stringify({ level: "error", event: "typing_publish_failed", error: error.message }));
        }
    }

    async function removeFromRoom(io, socket) {
        const { user, roomid } = socket.data;
        if (!roomid || !user || !onlineUsers.has(roomid)) return;
        const userId = String(user._id);
        if (socket.data.isTyping) {
            socket.data.isTyping = false;
            await publishTyping(roomid, userId, user.displayName, false);
        }
        const users = onlineUsers.get(roomid);
        if (!users) return;
        const presence = users.get(userId);
        if (presence) presence.sockets.delete(socket.id);
        if (presence && presence.sockets.size === 0) {
            users.delete(userId);
            io.to(roomid).emit("user_left", presence.name);
        }
        io.to(roomid).emit("update_online_users", Array.from(users.values(), (entry) => entry.name));
        if (users.size === 0) {
            onlineUsers.delete(roomid);
            await sub?.unsubscribe(`room:${roomid}`, `typing:${roomid}`).catch((error) => {
                console.error(JSON.stringify({ level: "error", event: "redis_unsubscribe_failed", error: error.message }));
            });
        }
    }

    io.on("connection", (socket) => {
        const user = socket.data.user;
        const userId = String(user._id);
        const activeConnections = connectionCounts.get(userId) || 0;
        if (activeConnections >= CONNECTION_LIMIT) {
            socket.emit("server_error", "Too many active connections");
            socket.disconnect(true);
            return;
        }
        connectionCounts.set(userId, activeConnections + 1);
        socketRegistry.register(socket);
        socket.data.messageWindow = { started: Date.now(), count: 0 };
        socket.data.typingWindow = { started: Date.now(), count: 0 };
        socket.data.isTyping = false;
        console.log(JSON.stringify({ level: "info", event: "socket_connected", socketId: socket.id, userId }));

        socket.on("join_room", async (data = {}, acknowledge = () => {}) => {
            if (typeof acknowledge !== "function") return;
            const roomid = typeof data?.roomid === "string" ? data.roomid.toLowerCase() : "";
            if (!mongoose.isValidObjectId(roomid)) return acknowledge({ ok: false, error: "Invalid room" });
            try {
                const group = await Group.findById(roomid).select("_id isPersonal participants");
                if (!group) return acknowledge({ ok: false, error: "Room not found" });
                if (!canAccessRoom(group, userId)) return acknowledge({ ok: false, error: "Not authorized to access this room" });
                if (socket.data.roomid && socket.data.roomid !== roomid) {
                    const previousRoom = socket.data.roomid;
                    await removeFromRoom(io, socket);
                    await socket.leave(previousRoom);
                    socket.data.roomid = null;
                }
                await socket.join(roomid);
                if (!onlineUsers.has(roomid)) onlineUsers.set(roomid, new Map());
                if (!onlineUsers.get(roomid).has(userId)) onlineUsers.get(roomid).set(userId, { name: user.displayName, sockets: new Set() });
                onlineUsers.get(roomid).get(userId).sockets.add(socket.id);
                socket.data.roomid = roomid;
                socket.data.isTyping = false;
                await sub?.subscribe(`room:${roomid}`, `typing:${roomid}`);
                io.to(roomid).emit("update_online_users", Array.from(onlineUsers.get(roomid).values(), (entry) => entry.name));
                acknowledge({ ok: true });
            } catch (error) {
                if (socket.data.roomid === roomid) {
                    await removeFromRoom(io, socket);
                    socket.data.roomid = null;
                }
                await socket.leave(roomid);
                console.error(JSON.stringify({ level: "error", event: "room_join_failed", error: error.message }));
                acknowledge({ ok: false, error: "Unable to join this room" });
            }
        });

        socket.on("typing", async (data = {}, acknowledge = () => {}) => {
            if (typeof acknowledge !== "function") return;
            const roomid = typeof data?.roomid === "string" ? data.roomid.toLowerCase() : "";
            const isTyping = data?.isTyping;
            if (!mongoose.isValidObjectId(roomid) || typeof isTyping !== "boolean") {
                return acknowledge({ ok: false, error: "Invalid typing event" });
            }
            if (socket.data.roomid !== roomid) {
                return acknowledge({ ok: false, error: "Join this room before typing" });
            }
            if (!isTyping) {
                if (socket.data.isTyping) {
                    socket.data.isTyping = false;
                    await publishTyping(roomid, userId, user.displayName, false);
                }
                return acknowledge({ ok: true });
            }

            const window = socket.data.typingWindow;
            const now = Date.now();
            if (now - window.started >= TYPING_WINDOW_MS) socket.data.typingWindow = { started: now, count: 0 };
            if (++socket.data.typingWindow.count > TYPING_LIMIT) {
                return acknowledge({ ok: false, error: "Typing events rate limited" });
            }

            try {
                const group = await Group.findById(roomid).select("_id isPersonal participants");
                if (!group) return acknowledge({ ok: false, error: "Room not found" });
                if (!canAccessRoom(group, userId)) {
                    if (socket.data.roomid === roomid) {
                        await removeFromRoom(io, socket);
                        await socket.leave(roomid);
                        socket.data.roomid = null;
                    }
                    return acknowledge({ ok: false, error: "Not authorized to access this room" });
                }
                if (socket.data.roomid !== roomid) {
                    return acknowledge({ ok: false, error: "Join this room before typing" });
                }
                socket.data.isTyping = true;
                await publishTyping(roomid, userId, user.displayName, true);
                return acknowledge({ ok: true });
            } catch (error) {
                console.error(JSON.stringify({ level: "error", event: "typing_check_failed", error: error.message }));
                return acknowledge({ ok: false, error: "Unable to update typing status" });
            }
        });

        socket.on("new_msg", async (data = {}, acknowledge = () => {}) => {
            if (typeof acknowledge !== "function") return;
            const roomid = typeof data?.roomid === "string" ? data.roomid.toLowerCase() : "";
            const message = typeof data?.message === "string" ? data.message.trim() : "";
            const window = socket.data.messageWindow;
            const now = Date.now();
            if (now - window.started >= MESSAGE_WINDOW_MS) socket.data.messageWindow = { started: now, count: 0 };
            if (++socket.data.messageWindow.count > MESSAGE_LIMIT) {
                acknowledge({ ok: false, error: "You are sending messages too quickly" });
                return;
            }
            if (!mongoose.isValidObjectId(roomid) || !message || message.length > 2000) {
                acknowledge({ ok: false, error: "Invalid message" });
                return;
            }
            const requestId = typeof data.requestId === "string" && /^[a-f\d-]{36}$/i.test(data.requestId)
                ? data.requestId : crypto.randomUUID();
            try {
                const group = await Group.findById(roomid).select("_id isPersonal participants");
                if (!group) {
                    acknowledge({ ok: false, error: "Room not found" });
                    return;
                }
                if (!canAccessRoom(group, userId)) {
                    acknowledge({ ok: false, error: "Not authorized to access this room" });
                    if (socket.data.roomid === roomid) {
                        await removeFromRoom(io, socket);
                        await socket.leave(roomid);
                        socket.data.roomid = null;
                    }
                    return;
                }
                if (socket.data.roomid !== roomid) {
                    acknowledge({ ok: false, error: "Join this room before sending" });
                    return;
                }
                await produceMessage({
                    messageId: requestId,
                    roomid,
                    sender: user.displayName,
                    senderId: userId,
                    message,
                    socketId: socket.id,
                    requestId,
                    createdAt: new Date().toISOString(),
                });
                if (socket.data.isTyping) {
                    socket.data.isTyping = false;
                    await publishTyping(roomid, userId, user.displayName, false);
                }
                acknowledge({ ok: true, requestId, queued: Boolean(sub) });
            } catch (error) {
                console.error(JSON.stringify({ level: "error", event: "message_publish_failed", error: error.message }));
                acknowledge({ ok: false, error: "Message could not be sent" });
            }
        });

        socket.on("disconnect", async () => {
            socketRegistry.unregister(socket);
            await removeFromRoom(io, socket);
            socket.data.roomid = null;
            const remaining = (connectionCounts.get(userId) || 1) - 1;
            if (remaining <= 0) connectionCounts.delete(userId);
            else connectionCounts.set(userId, remaining);
        });
    });

    events.on("message", async (channel, serialized) => {
        if (channel.startsWith("typing:")) {
            try {
                const data = JSON.parse(serialized);
                const roomid = channel.slice("typing:".length);
                if (!data || data.roomid !== roomid || !mongoose.isValidObjectId(roomid)
                    || typeof data.senderId !== "string" || !data.senderId.trim()
                    || typeof data.sender !== "string" || !data.sender.trim()
                    || typeof data.isTyping !== "boolean") {
                    throw new Error("Invalid Redis typing payload");
                }
                io.to(roomid).emit("user_typing", {
                    roomid: data.roomid,
                    senderId: data.senderId,
                    sender: data.sender.slice(0, 64),
                    isTyping: data.isTyping,
                });
            } catch (error) {
                console.error(JSON.stringify({ level: "error", event: "typing_event_invalid", channel, error: error.message }));
            }
            return;
        }

        let data;
        try {
            data = JSON.parse(serialized);
            if (!data || channel !== `room:${data.roomid}` || !mongoose.isValidObjectId(data.roomid)
                || typeof data.messageId !== "string" || typeof data.senderId !== "string"
                || typeof data.sender !== "string" || typeof data.message !== "string" || data.message.length > 2000) {
                throw new Error("Invalid Redis message payload");
            }
            io.to(data.roomid).emit("msg_rcvd", {
                messageId: data.messageId,
                roomid: data.roomid,
                sender: data.sender,
                senderId: data.senderId,
                message: data.message,
                createdAt: data.createdAt,
            });
            if (data.socketId && data.requestId) io.to(data.socketId).emit("message_status", { requestId: data.requestId, ok: true });
        } catch (error) {
            console.error(JSON.stringify({ level: "error", event: "message_persist_failed", channel, error: error.message }));
            if (data && data.socketId && data.requestId) io.to(data.socketId).emit("message_status", { requestId: data.requestId, ok: false });
        }
    });
};