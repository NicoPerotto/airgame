import { createManualOffer, acceptManualOffer, applyManualAnswer } from './signaling.js';

const now = () => Date.now();

function safeSend(dc, msg) {
  if (!dc || dc.readyState !== 'open') return false;
  try { dc.send(JSON.stringify(msg)); return true; } catch { return false; }
}

function parseMsg(data) {
  try { return typeof data === 'string' ? JSON.parse(data) : JSON.parse(new TextDecoder().decode(data)); }
  catch { return null; }
}

function classifyRoute(local, remote) {
  const type = (c) => c && c.candidateType;
  if (!local && !remote) return 'unknown';
  if (type(local) === 'relay' || type(remote) === 'relay') return 'relay';
  if (['srflx', 'prflx'].includes(type(local)) || ['srflx', 'prflx'].includes(type(remote))) return 'stun';
  return 'local';
}

async function readRoute(pc) {
  if (!pc) return null;
  let pair = null;
  let stats = null;
  try { stats = await pc.getStats(); } catch { return null; }
  stats.forEach((r) => {
    if (r.type === 'candidate-pair' && (r.selected || r.nominated) && r.state === 'succeeded') pair = r;
  });
  if (!pair) return { route: 'unknown', localType: null, remoteType: null, rtt: null };
  const local = stats.get(pair.localCandidateId);
  const remote = stats.get(pair.remoteCandidateId);
  return {
    route: classifyRoute(local, remote),
    localType: local?.candidateType || null,
    remoteType: remote?.candidateType || null,
    rtt: Number.isFinite(pair.currentRoundTripTime) ? Math.round(pair.currentRoundTripTime * 1000) : null,
  };
}

export class ManualHostPeer {
  constructor({ slot, playerId = null, iceServers = [], iceInfo = null, onState, onInput, onMessage }) {
    this.slot = slot;
    this.playerId = playerId;
    this.remoteName = null;
    this.iceServers = iceServers;
    this.iceInfo = iceInfo;
    this.onState = onState || (() => {});
    this.onInput = onInput || (() => {});
    this.onMessage = onMessage || (() => {});
    this.pc = null;
    this.dcLL = null;
    this.dcRel = null;
    this.connected = false;
    this.rtt = null;
    this.route = null;
    this._samples = [];
    this._closed = false;
    this._failTimer = null;
  }

  async createOffer() {
    this.close(false);
    this._closed = false;
    this._clearFailTimer();
    const { pc, dcLL, dcRel, payload } = await createManualOffer({
      iceServers: this.iceServers,
      timeoutMs: 10000,
      extra: this.iceInfo ? { ice: this.iceInfo } : {},
    });
    this.pc = pc;
    this.dcLL = dcLL;
    this.dcRel = dcRel;
    this._wirePc(pc);
    this._wireDc(dcLL, 'll');
    this._wireDc(dcRel, 'rel');
    this._setState('waiting-answer');
    return payload;
  }

  async acceptAnswer(answerText) {
    const { remotePlayerId, remoteName } = await applyManualAnswer(this.pc, answerText);
    if (remotePlayerId) this.playerId = remotePlayerId;
    if (remoteName) this.remoteName = remoteName;
    this._setState('connecting');
    this._armFailTimer();
    return { remotePlayerId, remoteName };
  }

  /** Si la conexion no se establece en el tiempo limite, pasa a "failed" con aviso guiado. */
  _armFailTimer(ms = 12000) {
    if (this._failTimer || this._closed || this.connected) return;
    this._failTimer = setTimeout(() => {
      this._failTimer = null;
      if (this._closed || this.connected) return;
      this._closed = true;
      if (this.dcLL) try { this.dcLL.close(); } catch {}
      if (this.dcRel) try { this.dcRel.close(); } catch {}
      if (this.pc) try { this.pc.close(); } catch {}
      this.dcLL = this.dcRel = this.pc = null;
      this._setState('failed');
    }, ms);
  }

  _clearFailTimer() {
    if (this._failTimer) { clearTimeout(this._failTimer); this._failTimer = null; }
  }

  send(msg) {
    const wantLL = msg && (msg.t === 'input' || msg.t === 'ping' || msg.t === 'pong');
    if (wantLL) return safeSend(this.dcLL, msg) || safeSend(this.dcRel, msg);
    return safeSend(this.dcRel, msg) || safeSend(this.dcLL, msg);
  }

  /** Snapshots de estado: canal sin reintentos + control de saturacion. */
  sendSnapshot(msg) {
    const dc = this.dcLL;
    if (!dc || dc.readyState !== 'open') return this.send(msg);
    if (dc.bufferedAmount > 64 * 1024) return false;
    try { dc.send(JSON.stringify(msg)); return true; } catch { return false; }
  }

  ping() { return this.send({ t: 'ping', at: now() }); }

  async refreshRoute() {
    const info = await readRoute(this.pc);
    if (info) {
      this.route = info.route;
      if (Number.isFinite(info.rtt)) this.rtt = info.rtt;
      this.onState({ state: this.connected ? 'connected' : this.state || 'idle', slot: this.slot, playerId: this.playerId, rtt: this.rtt, route: this.route });
    }
    return info;
  }

  _wirePc(pc) {
    pc.onconnectionstatechange = () => {
      if (this._closed || this.pc !== pc) return;
      const s = pc.connectionState;
      if (s === 'connected') { this._clearFailTimer(); this.connected = true; this._setState('connected'); this.refreshRoute(); }
      else if (s === 'connecting') { this._setState('connecting'); this._armFailTimer(); }
      else if (s === 'disconnected') { this._clearFailTimer(); this.connected = false; this._setState('disconnected'); }
      else if (s === 'failed') { this._clearFailTimer(); this.connected = false; this._setState('failed'); }
      else if (s === 'closed') { this._clearFailTimer(); this.connected = false; this._setState('closed'); }
    };
    pc.oniceconnectionstatechange = () => {
      if (this._closed || this.pc !== pc) return;
      if (pc.iceConnectionState === 'failed') { this._clearFailTimer(); this.connected = false; this._setState('failed'); }
    };
  }

  _wireDc(dc, kind) {
    const current = () => dc === this.dcLL || dc === this.dcRel;
    dc.onopen = () => {
      if (this._closed || !current()) return;
      this._clearFailTimer();
      this.connected = true;
      this._setState('connected');
      safeSend(dc, { t: 'hello', from: 'host' });
    };
    dc.onclose = () => {
      if (this._closed || !current()) return;
      const llOpen = this.dcLL && this.dcLL.readyState === 'open';
      const relOpen = this.dcRel && this.dcRel.readyState === 'open';
      if (!llOpen && !relOpen) { this._clearFailTimer(); this.connected = false; this._setState('disconnected'); }
    };
    dc.onmessage = (e) => { if (current()) this._onMsg(parseMsg(e.data)); };
  }

  _onMsg(msg) {
    if (!msg) return;
    if (msg.t === 'hello' || msg.t === 'ready') {
      this.connected = true;
      if (msg.name) this.remoteName = msg.name;
      this._setState('connected');
      this.onMessage(msg, this.slot);
      return;
    }
    if (msg.t === 'ping') { this.send({ t: 'pong', at: msg.at }); return; }
    if (msg.t === 'pong') {
      if (Number.isFinite(msg.at)) {
        const rtt = Math.max(0, now() - msg.at);
        this._samples.push(rtt); if (this._samples.length > 20) this._samples.shift();
        this.rtt = Math.round(this._samples.reduce((a, b) => a + b, 0) / this._samples.length);
        this.onState({ state: 'connected', slot: this.slot, rtt: this.rtt });
      }
      return;
    }
    if (msg.t === 'input') { this.onInput(msg, this.slot); return; }
    this.onMessage(msg, this.slot);
  }

  _setState(state) {
    this.state = state;
    this.onState({ state, slot: this.slot, playerId: this.playerId, rtt: this.rtt, route: this.route, name: this.remoteName });
  }

  close(notify = true) {
    this._closed = true;
    this._clearFailTimer();
    this.connected = false;
    if (this.dcLL) try { this.dcLL.close(); } catch {}
    if (this.dcRel) try { this.dcRel.close(); } catch {}
    if (this.pc) try { this.pc.close(); } catch {}
    this.dcLL = this.dcRel = this.pc = null;
    if (notify) this._setState('closed');
  }
}

export class ManualControllerPeer {
  constructor({ playerId, name, iceServers = [], onState, onMessage }) {
    this.playerId = playerId;
    this.name = name || 'Jugador';
    this.iceServers = iceServers;
    this.onState = onState || (() => {});
    this.onMessage = onMessage || (() => {});
    this.pc = null;
    this.dcLL = null;
    this.dcRel = null;
    this.connected = false;
    this.rtt = null;
    this.route = null;
    this._samples = [];
    this._seq = 0;
    this._closed = false;
    this._failTimer = null;
  }

  async acceptOffer(offerText) {
    this.close(false);
    this._closed = false;
    this._clearFailTimer();
    const { pc, channels, payload, remoteIce } = await acceptManualOffer(offerText, {
      iceServers: this.iceServers,
      timeoutMs: 10000,
      playerId: this.playerId,
      name: this.name,
    });
    this.remoteIce = remoteIce;
    this.pc = pc;
    this._wirePc(pc);
    pc.ondatachannel = (e) => this._wireDc(e.channel);
    for (const ch of Object.values(channels)) this._wireDc(ch);
    this._setState('connecting');
    return payload;
  }

  send(msg) {
    const wantLL = msg && (msg.t === 'input' || msg.t === 'ping' || msg.t === 'pong');
    if (wantLL) return safeSend(this.dcLL, msg) || safeSend(this.dcRel, msg);
    return safeSend(this.dcRel, msg) || safeSend(this.dcLL, msg);
  }

  sendInput(input) {
    const msg = {
      t: 'input',
      playerId: this.playerId,
      name: this.name,
      seq: ++this._seq,
      at: now(),
      ...input,
    };
    return this.send(msg);
  }

  ping() { return this.send({ t: 'ping', at: now() }); }

  async refreshRoute() {
    const info = await readRoute(this.pc);
    if (info) {
      this.route = info.route;
      if (Number.isFinite(info.rtt)) this.rtt = info.rtt;
      this.onState({ state: this.connected ? 'connected' : 'idle', rtt: this.rtt, route: this.route });
    }
    return info;
  }

  _wirePc(pc) {
    pc.onconnectionstatechange = () => {
      if (this._closed || this.pc !== pc) return;
      const s = pc.connectionState;
      if (s === 'connected') { this._clearFailTimer(); this.connected = true; this._setState('connected'); this.refreshRoute(); }
      else if (s === 'connecting') { this._setState('connecting'); this._armFailTimer(); }
      else if (s === 'disconnected') { this._clearFailTimer(); this.connected = false; this._setState('disconnected'); }
      else if (s === 'failed') { this._clearFailTimer(); this.connected = false; this._setState('failed'); }
      else if (s === 'closed') { this._clearFailTimer(); this.connected = false; this._setState('closed'); }
    };
  }

  /** Si la conexion no se establece en el tiempo limite, pasa a "failed" con aviso guiado. */
  _armFailTimer(ms = 12000) {
    if (this._failTimer || this._closed || this.connected) return;
    this._failTimer = setTimeout(() => {
      this._failTimer = null;
      if (this._closed || this.connected) return;
      this._closed = true;
      if (this.dcLL) try { this.dcLL.close(); } catch {}
      if (this.dcRel) try { this.dcRel.close(); } catch {}
      if (this.pc) try { this.pc.close(); } catch {}
      this.dcLL = this.dcRel = this.pc = null;
      this._setState('failed');
    }, ms);
  }

  _clearFailTimer() {
    if (this._failTimer) { clearTimeout(this._failTimer); this._failTimer = null; }
  }

  _wireDc(dc) {
    if (dc.label === 'ctrl-ll') this.dcLL = dc;
    else if (dc.label === 'ctrl-reliable') this.dcRel = dc;
    else if (!this.dcRel) this.dcRel = dc;
    else this.dcLL = dc;

    const current = () => dc === this.dcLL || dc === this.dcRel;
    dc.onopen = () => {
      if (this._closed || !current()) return;
      this._clearFailTimer();
      this.connected = true;
      this._setState('connected');
      safeSend(dc, { t: 'hello', playerId: this.playerId, name: this.name });
    };
    dc.onclose = () => {
      if (this._closed || !current()) return;
      const llOpen = this.dcLL && this.dcLL.readyState === 'open';
      const relOpen = this.dcRel && this.dcRel.readyState === 'open';
      if (!llOpen && !relOpen) { this._clearFailTimer(); this.connected = false; this._setState('disconnected'); }
    };
    dc.onmessage = (e) => { if (current()) this._onMsg(parseMsg(e.data)); };
  }

  _onMsg(msg) {
    if (!msg) return;
    if (msg.t === 'hello' || msg.t === 'ready') { this._clearFailTimer(); this.connected = true; this._setState('connected'); return; }
    if (msg.t === 'ping') { this.send({ t: 'pong', at: msg.at }); return; }
    if (msg.t === 'pong') {
      if (Number.isFinite(msg.at)) {
        const rtt = Math.max(0, now() - msg.at);
        this._samples.push(rtt); if (this._samples.length > 20) this._samples.shift();
        this.rtt = Math.round(this._samples.reduce((a, b) => a + b, 0) / this._samples.length);
        this.onState({ state: 'connected', rtt: this.rtt, route: this.route });
      }
      return;
    }
    this.onMessage(msg);
  }

  _setState(state) {
    this.state = state;
    this.onState({ state, rtt: this.rtt, route: this.route });
  }

  close(notify = true) {
    this._closed = true;
    this._clearFailTimer();
    this.connected = false;
    if (this.dcLL) try { this.dcLL.close(); } catch {}
    if (this.dcRel) try { this.dcRel.close(); } catch {}
    if (this.pc) try { this.pc.close(); } catch {}
    this.dcLL = this.dcRel = this.pc = null;
    if (notify) this._setState('closed');
  }
}
