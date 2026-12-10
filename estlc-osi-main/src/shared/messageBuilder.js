// src/shared/messageBuilder.js
const { MESSAGE_TYPES, NOTIFICATION_EVENTS } = require('./constants');

module.exports = {
    createNotification: (event, message, usersOnline = []) => ({
        type: MESSAGE_TYPES.NOTIFICATION,
        event,
        message,
        usersOnline,
        timestamp: new Date().toISOString()
    }),

    createChatMessage: (sender, content) => ({
        type: MESSAGE_TYPES.MESSAGE,
        sender,
        content,
        timestamp: new Date().toISOString()
    }),

    createPrivateMessage: (from, to, content) => ({
        type: MESSAGE_TYPES.PRIVATE,
        from,
        to,
        content,
        timestamp: new Date().toISOString()
    }),

    createUserList: (users) => ({
        type: MESSAGE_TYPES.USER_LIST,
        users,
        timestamp: new Date().toISOString()
    }),

    createError: (message) => ({
        type: MESSAGE_TYPES.ERROR,
        message,
        timestamp: new Date().toISOString()
    })
};