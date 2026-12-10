// src/shared/constants.js
module.exports = {
  // Types de messages
  MESSAGE_TYPES: {
    NOTIFICATION: 'notification',
    MESSAGE: 'message',
    PRIVATE: 'private',
    USER_LIST: 'user-list',
    ERROR: 'error'
  },

  // Événements de notification
  NOTIFICATION_EVENTS: {
    WELCOME: 'welcome',
    USER_JOINED: 'user-joined',
    USER_LEFT: 'user-left'
  },

  // Actions client
  CLIENT_ACTIONS: {
    HELLO: 'client-hello',
    BROADCAST: 'client-broadcast',
    SEND: 'client-send',
    LIST: 'client-list',
    QUIT: 'client-quit'
  },

  // Actions serveur
  SERVER_ACTIONS: {
    AUTH_SUCCESS: 'auth-success',
    AUTH_FAILED: 'auth-failed',
    NOTIFICATION: 'notification'
  }
};