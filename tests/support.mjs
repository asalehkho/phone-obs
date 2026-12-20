import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { WebSocket } from 'ws';
import { start } from '../server.mjs';
import { identity } from '../lib/tls.mjs';

export const network = {address:'127.0.0.1', netmask:'255.255.255.255'};
export async function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'phone-obs-test-'));
  const server = await start({network, folder, ports:{desktop:0,phone:0,install:0}});
  t.after(async () => { await server.close(); rmSync(folder, {recursive:true,force:true}); });
  return {...server.info, ...identity(folder,network.address),folder};
}
export function socket(setup, path, fromPhone = path === '/send', origin) {
  const url = fromPhone ? setup.phone : setup.desktop;
  return new WebSocket(url.replace('http','ws') + path, {origin:origin || url, ca:setup.ca});
}
export async function connect(...args) {
  const ws = socket(...args);
  await once(ws,'open');
  return ws;
}
export function receive(ws, type) {
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(new Error('timeout '+type)), 3000);
    function onData(data, binary) {
      const msg = binary ? data : JSON.parse(data);
      if (type !== (binary ? 'image' : msg.type)) return;
      clearTimeout(timer);
      ws.off('message',onData);
      resolve(msg);
    }
    ws.on('message',onData);
  });
}
