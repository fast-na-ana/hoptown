// A tiny MQTT broker (over WebSockets, no storage, no guarantees): just enough to play through a relay on this computer
import { WebSocketServer } from 'ws';
import mqtt from 'mqtt-packet';
export function broker(port = 9001) {
  const all = new Set(), stats = { n: 0, bytes: 0 }, fits = (f, t) => { const a = f.split('/'), b = t.split('/'); for (let i = 0; i < a.length; i++) { if (a[i] === '#') return true; if (a[i] !== '+' && a[i] !== b[i]) return false; } return a.length === b.length; };
  const wss = new WebSocketServer({ port, handleProtocols: (p) => (p.has('mqtt') ? 'mqtt' : [...p][0]) });
  wss.on('connection', (ws) => {
    const c = { subs: new Set(), send: (p) => ws.readyState === 1 && ws.send(mqtt.generate(p, { protocolVersion: c.v })), v: 4 }, parser = mqtt.parser(); all.add(c); ws.on('close', () => all.delete(c)); ws.on('error', () => { }); ws.on('message', (m) => parser.parse(m)); parser.on('error', () => ws.close());
    parser.on('packet', (p) => {
      if (p.cmd === 'connect') { c.v = p.protocolVersion; c.send({ cmd: 'connack', returnCode: 0, reasonCode: 0, sessionPresent: false }); }
      if (p.cmd === 'subscribe') { for (const s of p.subscriptions) c.subs.add(s.topic); c.send({ cmd: 'suback', messageId: p.messageId, granted: p.subscriptions.map(() => 0) }); }
      if (p.cmd === 'unsubscribe') { for (const t of p.unsubscriptions) c.subs.delete(t); c.send({ cmd: 'unsuback', messageId: p.messageId, granted: [0] }); }
      if (p.cmd === 'pingreq') c.send({ cmd: 'pingresp' });
      if (p.cmd === 'publish') { stats.n++; stats.bytes += p.payload.length; if (p.qos === 1) c.send({ cmd: 'puback', messageId: p.messageId, reasonCode: 0 }); for (const o of all) if ([...o.subs].some(f => fits(f, p.topic))) o.send({ cmd: 'publish', topic: p.topic, payload: p.payload, qos: 0, retain: false, dup: false }); }
    });
  });
  return { stats, close: () => wss.close() };
}
