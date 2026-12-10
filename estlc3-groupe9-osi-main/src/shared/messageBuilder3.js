// src/shared/messageBuilder.js
const { MESSAGE_TYPES, NOTIFICATION_EVENTS, GROUP_ACTIONS } = require('./constants');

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
    }),

    /**
     * Crée un message pour la création d'un groupe
     * @param {string} sender - Nom de l'expéditeur
     * @param {string} groupName - Nom du groupe
     * @param {Array} members - Liste des membres initiaux
     * @returns {Object} Message formaté
     */
    createGroupMessage: function(sender, groupName, members) {
        return {
            type: MESSAGE_TYPES.GROUP_ACTION,
            action: GROUP_ACTIONS.CREATE,
            sender: sender,
            group: groupName,
            members: Array.isArray(members) ? members : [members],
            timestamp: new Date().toISOString()
        };
    },

    /**
     * Crée un message de notification de groupe
     * @param {string} event - Type d'événement
     * @param {string} group - Nom du groupe
     * @param {string} message - Message de notification
     * @param {string} sender - Auteur de l'action
     * @returns {Object} Message de notification formaté
     */
    createGroupNotification: function(event, group, message, sender = 'system') {
        return {
            type: MESSAGE_TYPES.NOTIFICATION,
            event: event,
            group: group,
            message: message,
            sender: sender,
            timestamp: new Date().toISOString()
        };
    }
};