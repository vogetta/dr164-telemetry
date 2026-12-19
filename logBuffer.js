'use strict';

const MAX = 500;
const _buf = [];

function push(level, msg) {
  _buf.push({ ts: new Date().toISOString(), level, msg });
  if (_buf.length > MAX) _buf.shift();
}

function getLast(n) {
  return _buf.slice(-Math.min(n || 200, MAX));
}

module.exports = { push, getLast };
