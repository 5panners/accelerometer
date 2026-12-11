// Shared by the dashboard and the phone: the PeerJS id for a pairing code, WebRTC settings, and friendly error text.
export const peerIdFor = (code) => `phone-motion-2026-${String(code).replace(/\D/g, '').slice(0, 6)}`;

export const newCode = () => String(1000 + Math.floor(Math.random() * 9000));

// Several STUN servers, so each side can find a reachable address even when its local (mDNS-hidden) one is not
// usable between the phone and the Mac.
export const PEER_OPTIONS = {
  debug: 1,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  },
};

// readable WebRTC state of a PeerJS DataConnection
export function iceState(conn) {
  const pc = conn?.peerConnection;
  if (!pc) return 'starting';
  return pc.iceConnectionState === 'new' ? 'starting' : pc.iceConnectionState;
}

export function peerError(err) {
  const t = err && err.type;
  if (t === 'unavailable-id') return 'That code is already in use.';
  if (t === 'peer-unavailable') return 'No dashboard is open with that code. Check the code on the Mac screen.';
  if (t === 'browser-incompatible') return 'This browser does not support WebRTC.';
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed' || t === 'disconnected') return 'Could not reach the PeerJS connection service. Check the internet connection.';
  return `Connection problem${t ? ` (${t})` : ''}.`;
}
