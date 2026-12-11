// Shared by the dashboard and the phone: the PeerJS id for a 4-digit pairing code, and friendly error text.
export const peerIdFor = (code) => `phone-motion-2026-${String(code).replace(/\D/g, '').slice(0, 6)}`;

export const newCode = () => String(1000 + Math.floor(Math.random() * 9000));

export function peerError(err) {
  const t = err && err.type;
  if (t === 'unavailable-id') return 'That code is already in use.';
  if (t === 'peer-unavailable') return 'No dashboard found with that code. Check the code on the Mac screen.';
  if (t === 'browser-incompatible') return 'This browser does not support WebRTC.';
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'Could not reach the PeerJS connection service. Check the internet connection.';
  return `Connection problem${t ? ` (${t})` : ''}.`;
}
