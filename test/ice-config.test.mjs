import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultIceConfig,
  validateIceConfig,
  buildIceServers,
  publicIceInfo,
  iceServersFromOffer,
} from '../js/net/ice-config.js';

test('ICE por defecto: modo LAN, sin STUN/TURN', () => {
  const cfg = defaultIceConfig();
  assert.equal(cfg.mode, 'lan');
  assert.deepEqual(buildIceServers(cfg), []);
  assert.deepEqual(publicIceInfo(cfg), { mode: 'lan', stun: [], turn: false });
});

test('ICE modo STUN: valida URL y construye servidor', () => {
  // modo stun sin URL propia es valido: usa el STUN public automatico (Google).
  assert.equal(validateIceConfig({ mode: 'stun', stunUrl: '' }), null);
  const cfgDefault = { mode: 'stun', stunUrl: '' };
  assert.deepEqual(buildIceServers(cfgDefault), [{ urls: 'stun:stun.l.google.com:19302' }]);
  const cfg = { mode: 'stun', stunUrl: 'stun:stun.example.org:3478' };
  assert.equal(validateIceConfig(cfg), null);
  assert.deepEqual(buildIceServers(cfg), [{ urls: 'stun:stun.example.org:3478' }]);
  assert.deepEqual(publicIceInfo(cfg), {
    mode: 'stun',
    stun: ['stun:stun.example.org:3478'],
    turn: false,
  });
});

test('ICE modo TURN: credenciales solo en buildIceServers, nunca en la info publica', () => {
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

  const info = publicIceInfo(cfg);
  assert.deepEqual(info, {
    mode: 'turn',
    stun: ['stun:stun.example.org:3478'],
    turn: true,
  });
  const serialized = JSON.stringify(info);
  assert.ok(!serialized.includes('usuario-secreto'));
  assert.ok(!serialized.includes('clave-super-secreta'));
  assert.equal('turnUser' in info, false);
  assert.equal('turnPass' in info, false);

  // El receptor solo puede inferir STUN desde la oferta; TURN requiere credenciales locales.
  assert.deepEqual(iceServersFromOffer(info), [{ urls: 'stun:stun.example.org:3478' }]);
});

test('ICE validaciones: TURN exige URL valida, usuario y contraseña', () => {
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: '', turnUser: 'u', turnPass: 'p' }) || '', /TURN/i);
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: 'http://x', turnUser: 'u', turnPass: 'p' }) || '', /turn:/i);
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: 'turn:x:3478', turnUser: '', turnPass: 'p' }) || '', /usuario/i);
  assert.match(validateIceConfig({ mode: 'turn', turnUrl: 'turn:x:3478', turnUser: 'u', turnPass: '' }) || '', /usuario/i);
  assert.match(validateIceConfig({ mode: 'stun', stunUrl: 'http://x' }) || '', /STUN/i);
});
