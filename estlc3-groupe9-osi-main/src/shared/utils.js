// src/shared/utils.js
const debug = require('debug')('app:utils');

function createMessage(sender, action, data = {}) {
    return {
        sender,
        action,
        timestamp: new Date().toISOString(),
        ...data
    };
}

function parseMessage(data) {
    try {
        return JSON.parse(data);
    } catch (error) {
        debug('Error parsing message:', error);
        return null;
    }
}

module.exports = {
    createMessage,
    parseMessage
};