import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

export function relay() {
  const hub = new WebSocketServer({noServer: true, maxPayload: 2 * 1024 * 1024, perMessageDeflate: false});
  const viewers = new Set();
  const events = [];
  let source, locked = false;
  function log(id, via, action) {
    events.push({id, via, action, at: new Date().toISOString()});
    if (events.length > 30) events.shift();
  }
  function status() {
    return {
      live: Boolean(source), locked, facing: source?.facing, quality: source?.quality,
      started: source?.started, receivers: [...viewers].filter(v => v.role === 'obs').length
    };
  }
  function notify() {
    const msg = {type: 'status', ...status()};
    for (const v of viewers) send(v, msg);
    if (source) send(source, msg);
  }
  function detach(ws) {
    if (ws === source) {
      source = undefined;
      log(ws.id, 'phone', 'stop');
      notify();
    } else if (viewers.delete(ws)) notify();
  }
  function attach(ws, role) {
    ws.id = randomUUID();
    ws.role = role;
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => detach(ws));
    if (role === 'phone') {
      if (locked || source) return ws.close(4003, locked ? 'locked' : 'busy');
      source = ws;
      ws.started = Date.now();
      ws.lastFrame = ws.started;
      log(ws.id, role, 'start');
    } else viewers.add(ws);
    notify();
    ws.on('message', (data, binary) => {
      if (binary) {
        if (ws !== source || data.length < 4 || data.readUInt16BE() !== 0xffd8 ||
            data.readUInt16BE(data.length - 2) !== 0xffd9) return ws.close(1008);
        ws.lastFrame = Date.now();
        // Keep only current frames. A slow preview must never stall another receiver.
        for (const v of viewers) {
          if (v.readyState === WebSocket.OPEN && !v.bufferedAmount) v.send(data);
        }
        send(ws, {type: 'ack'});
        return;
      }
      if (data.length > 512) return ws.close(1008);
      let msg;
      try { msg = JSON.parse(data); } catch { return ws.close(1008); }
      if (ws === source && msg?.type === 'camera' && ['user','environment'].includes(msg.facing)
          && [480,720,1080].includes(msg.quality)) {
        ws.facing = msg.facing;
        ws.quality = msg.quality;
      } else if (role === 'desk' && msg?.type === 'lock' && typeof msg.value === 'boolean') {
        if (msg.value === locked) return notify();
        locked = msg.value;
        log(randomUUID(), role, locked ? 'lock' : 'unlock');
        if (locked && source) {
          source.close(4003, 'locked');
          return detach(source);
        }
      } else return ws.close(1008);
      notify();
    });
  }
  const timer = setInterval(() => {
    for (const ws of hub.clients) {
      if (!ws.alive || (source === ws && Date.now() - ws.lastFrame > 15000)) {
        detach(ws);
        ws.terminate();
      } else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 5000);
  timer.unref();
  return {
    status,
    recent: () => events.slice(),
    upgrade(req, socket, head, role) {
      hub.handleUpgrade(req, socket, head, ws => attach(ws, role));
    },
    close() {
      clearInterval(timer);
      for (const ws of hub.clients) ws.terminate();
      hub.close();
    }
  };
}
