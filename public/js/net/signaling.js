import { encodePayload, decodePayload } from './codec.js';
import { iceServersFromOffer } from './ice-config.js';

export async function waitForIceGathering(pc, timeoutMs = 8000) {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      pc.removeEventListener('icegatheringstatechange', onChange);
      clearTimeout(timer);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onChange);
    // Also resolve on null candidate (some browsers)
    pc.addEventListener('icecandidate', (e) => { if (!e.candidate) finish(); });
  });
}

export async function createManualOffer({ iceServers = [], timeoutMs = 8000, playerId = null, extra = {} } = {}) {
  const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 0 });
  const dcLL = pc.createDataChannel('ctrl-ll', { ordered: false, maxRetransmits: 0 });
  const dcRel = pc.createDataChannel('ctrl-reliable', { ordered: true });

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc, timeoutMs);

  const local = pc.localDescription;
  const payload = await encodePayload({
    v: 1,
    kind: 'offer',
    type: local.type,
    sdp: local.sdp,
    pid: playerId || undefined,
    ...extra,
  });
  return { pc, dcLL, dcRel, payload };
}

export async function acceptManualOffer(offerText, { iceServers = [], timeoutMs = 8000, playerId = null, name = null, extra = {} } = {}) {
  const offer = await decodePayload(offerText);
  if (!offer || !offer.sdp || (offer.type !== 'offer' && offer.kind !== 'offer')) {
    throw new Error('La oferta no es valida.');
  }

  // If the caller did not configure ICE, use the public info from the offer (STUN only).
  const servers = (Array.isArray(iceServers) && iceServers.length) ? iceServers : iceServersFromOffer(offer.ice);

  const pc = new RTCPeerConnection({ iceServers: servers, iceCandidatePoolSize: 0 });
  const channels = {};
  pc.ondatachannel = (e) => { channels[e.channel.label] = e.channel; };

  await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc, timeoutMs);

  const local = pc.localDescription;
  const payload = await encodePayload({
    v: 1,
    kind: 'answer',
    type: local.type,
    sdp: local.sdp,
    pid: playerId || undefined,
    name: name || undefined,
    ...extra,
  });
  return { pc, channels, payload, remotePlayerId: offer.pid || null, remoteIce: offer.ice || null };
}

export async function applyManualAnswer(pc, answerText) {
  const answer = await decodePayload(answerText);
  if (!answer || !answer.sdp || (answer.type !== 'answer' && answer.kind !== 'answer')) {
    throw new Error('La respuesta no es valida.');
  }
  await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
  return { remotePlayerId: answer.pid || null, remoteName: answer.name || null };
}
