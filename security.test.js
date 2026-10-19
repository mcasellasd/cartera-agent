'use strict';

const assert = require('node:assert/strict');
const { validateMessages, isSafeExternalUrl } = require('./security-utils');

assert.equal(validateMessages([{ role: 'user', content: 'consulta' }]), true);
assert.equal(validateMessages([]), false);
assert.equal(validateMessages([{ role: 'system', content: 'no' }]), false);
assert.equal(validateMessages([{ role: 'user', content: 'x'.repeat(12001) }]), false);
assert.equal(validateMessages(Array.from({ length: 31 }, () => ({ role: 'user', content: 'x' }))), false);
assert.equal(isSafeExternalUrl('https://example.com/article'), true);
assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
assert.equal(isSafeExternalUrl('data:text/html,attack'), false);

console.log('Security utilities: OK');
