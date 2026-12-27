import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultIceConfig,
  validateIceConfig,
  buildIceServers,
} from '../js/net/ice-config.js';

test('ICE por defecto: modo LAN, sin STUN/TURN', () => {
  const cfg = defaultIceConfig();
  assert.equal(cfg.mode, 'lan');
  assert.deepEqual(buildIceServers(cfg), []);
});

test('ICE modo STUN: valida URL y construye servidor', () => {
  // modo stun sin URL propia es valido: usa el STUN publico automatico (Google).
  assert.equal(validateIceConfig({ mode: 'stun', stunUrl: '' }), null);
  assert.deepEqual(buildIceServers({ mode: 'stun', stunUrl: '' }), [{ urls: 'stun:stun.l.google.com:19302' }]);
  const cfg = { mode: 'stun', stunUrl: 'stun:stun.example.org:3478' };
  assert.equal(validateIceConfig(cfg), null);
  assert.deepEqual(buildIceServers(cfg), [{ urls: 'stun:stun.example.org:3478' }]);
});

test('ICE modo TURN: credenciales solo en buildIceServers', () => {
  const cfg = {
    mode: 'turn',
    stunUrl: 'stun:stun.example.org:3478',
    turnUrl: 'turn:turn.example.org:3478',
    turnUser: 'usuario-secreto',
    turnPass: 'clave-super-secreta',
  };
  assert.equal(validateIceConfig(cfg), null);

  const servers = buildIceServers(cfg);
  assert.equal(servers.length, 2);
  assert.deepEqual(servers[0], { urls: 'stun:stun.example.org:3478' });
  assert.deepEqual(servers[1], {
    urls: 'turn:turn.example.org:3478',
    username: 'usuario-secreto',
    credential: 'clave-super-secreta',
  });
});

test('ICE validaciones: TURN exige URL valida, usuario y contraseña', () => {
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: '', turnUser: 'u', turnPass: 'p' }) || '', /TURN/i);
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: 'http://x', turnUser: 'u', turnPass: 'p' }) || '', /turn:/i);
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: 'turn:x:3478', turnUser: '', turnPass: 'p' }) || '', /usuario/i);
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: 'turn:x:3478', turnUser: 'u', turnPass: '' }) || '', /usuario/i);
  assert.match(validateIceConfig({ mode: 'stun', stunUrl: 'http://x' }) || '', /STUN/i);
});
