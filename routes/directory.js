const User = require("../models/user");
const Group = require("../models/group");
const { canAccessRoom } = require("../security/roomAccess");

module.exports = async function directory(user) {
    const [groups, conversations, users] = await Promise.all([
        Group.find({ isPersonal: false }).sort({ _id: -1 }).limit(200),
        Group.find({ isPersonal: true, participants: user._id }).populate("participants", "displayName username").sort({ updatedAt: -1, _id: -1 }).limit(100),
        User.find({ _id: { $ne: user._id } }).select("username displayName").sort({ username: 1 }).limit(200).lean(),
    ]);
    return { groups, conversations: conversations.filter((room) => canAccessRoom(room, user._id)), users, user };
};
