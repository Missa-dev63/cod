// src/shared/constants.js

// src/shared/constants.js
module.exports = {
    MESSAGE_TYPES: {
        NOTIFICATION: 'notification',
        MESSAGE: 'message',
        PRIVATE: 'private',
        USER_LIST: 'user-list',
        ERROR: 'error'
    },
    NOTIFICATION_EVENTS: {
        WELCOME: 'welcome',
        USER_JOINED: 'user-joined',
        USER_LEFT: 'user-left'
    },
    CLIENT_ACTIONS: {
        HELLO: 'client-hello',
        BROADCAST: 'client-broadcast',
        SEND: 'client-send',
        LIST: 'client-list',
        QUIT: 'client-quit'
    },
    GROUP_ACTIONS: {
        CREATE: 'cgroupe',
        JOIN: 'j',
        BROADCAST: 'gbroadcast',
        MEMBERS: 'members',
        MESSAGES: 'msgs',
        LEAVE: 'leave',
        KICK: 'kick',
        BAN: 'ban',
        UNBAN: 'unban',
        STATES: 'states',
        GROUPS: 'groups',
        INVITE: 'invite'
    },

  // Actions serveur
  SERVER_ACTIONS: {
    AUTH_SUCCESS: 'auth-success',
    AUTH_FAILED: 'auth-failed',
    NOTIFICATION: 'notification'
  }
};