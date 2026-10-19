'use strict';

const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 12000;

function validateMessages(messages) {
  return Array.isArray(messages) && messages.length > 0 && messages.length <= MAX_MESSAGES &&
    messages.every(message => message && ['user', 'assistant'].includes(message.role) &&
      typeof message.content === 'string' && message.content.length <= MAX_MESSAGE_CHARS);
}

function isSafeExternalUrl(value) {
  try {
    return new URL(String(value)).protocol === 'https:';
  } catch {
    return false;
  }
}

module.exports = { MAX_MESSAGES, MAX_MESSAGE_CHARS, validateMessages, isSafeExternalUrl };
