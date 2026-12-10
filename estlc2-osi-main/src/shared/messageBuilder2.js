// src/shared/messageBuilder.js
const {
  MESSAGE_TYPES,
  NOTIFICATION_EVENTS,
  CLIENT_ACTIONS,
  SERVER_ACTIONS
} = require('./constants');

module.exports = {
  // Créer un message de notification
  createNotification: (event, message, usersOnline = []) => ({
    type: MESSAGE_TYPES.NOTIFICATION,
    event,
    message,
    usersOnline,
    timestamp: new Date().toISOString()
  }),

  // Créer un message de chat normal
  createChatMessage: (sender, content) => ({
    type: MESSAGE_TYPES.MESSAGE,
    sender,
    content,
    timestamp: new Date().toISOString()
  }),

  // Créer un message privé
  createPrivateMessage: (sender, recipient, content) => ({
    type: MESSAGE_TYPES.PRIVATE,
    sender,
    recipient,
    content,
    timestamp: new Date().toISOString()
  }),

  // Créer une réponse de liste d'utilisateurs
  createUserList: (users) => ({
    type: MESSAGE_TYPES.USER_LIST,
    users,
    timestamp: new Date().toISOString()
  }),

  // Créer un message d'erreur
  createError: (message) => ({
    type: MESSAGE_TYPES.ERROR,
    message,
    timestamp: new Date().toISOString()
  })
};