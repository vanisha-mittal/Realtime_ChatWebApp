import cloudinary from "../lib/cloudinary.js";
import { getReceiverSocketId, io } from "../lib/socket.js";
import Message from "../models/Message.js";
import User from "../models/User.js";

export const getUsersForSidebar = async (req, res) => {
    try {
        const loggedUserId = req.user._id;
        const filteredUsers = await User.aggregate([
            {
                $match: {
                    _id: { $ne: loggedUserId },
                },
            },
            {
                $lookup: {
                    from: "messages",
                    let: { userId: "$_id" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $or: [
                                        {
                                            $and: [
                                                { $eq: ["$senderId", "$$userId"] },
                                                { $eq: ["$receiverId", loggedUserId] },
                                            ],
                                        },
                                        {
                                            $and: [
                                                { $eq: ["$senderId", loggedUserId] },
                                                { $eq: ["$receiverId", "$$userId"] },
                                            ],
                                        },
                                    ],
                                },
                            },
                        },
                    ],
                    as: "messages",
                },
            },
            {
                $addFields: {
                    lastMessageAt: { $max: "$messages.createdAt" },
                    unreadCount: {
                        $size: {
                            $filter: {
                                input: "$messages",
                                as: "msg",
                                cond: {
                                    $and: [
                                        { $eq: ["$$msg.read", false] },
                                        { $eq: ["$$msg.receiverId", loggedUserId] },
                                    ],
                                },
                            },
                        },
                    },
                },
            },
            {
                $sort: { lastMessageAt: -1 },
            },
            {
                $project: {
                    password: 0,
                    messages: 0,
                },
            },
        ]);

        res.status(200).json(filteredUsers);
    }
    catch (err) {
        console.error("Error in getUsersForSidebar: ", err.message);
        res.status(500).json({ error: "Internal Server Error" })
    }
};

export const getMessages = async (req, res) => {
    try {
        const { id: userToChatId } = req.params
        const myId = req.user._id;

        await Message.updateMany(
            {
                senderId: userToChatId,
                receiverId: myId,
                read: false,
            },
            { $set: { read: true } }
        );

        const messages = await Message.find({
            $or: [
                { senderId: myId, receiverId: userToChatId },
                { senderId: userToChatId, receiverId: myId }
            ]
        })

        res.status(200).json(messages)
    }
    catch (err) {
        console.log("Error in getMessages controller: ", err.message);
        res.status(500).json({ error: "Internal Server Error" });
    };
};

export const sendMessage = async (req, res) => {
    try {
        const { text, image } = req.body;
        const { id: receiverId } = req.params;

        const senderId = req.user._id;

        let imageUrl;
        if (image) {
            const uploadResponse = await cloudinary.uploader.upload(image);
            imageUrl = uploadResponse.secure_url;
        }

        const newMessage = new Message({
            senderId,
            receiverId,
            text,
            image: imageUrl,
            read: false,
        });

        await newMessage.save();

        const receiverSocketId = getReceiverSocketId(receiverId);
        if (receiverSocketId) {
            io.to(receiverSocketId).emit("newMessage", newMessage);
        }
        res.status(201).json(newMessage);
    }
    catch (err) {
        console.log("Error in sendMessage controller:", err.message);
        res.status(500).json({ error: "Internal Server Error" });
    }
}