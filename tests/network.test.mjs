import test from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { get } from 'node:https';
import { accepts, selectNetwork } from '../lib/network.mjs';
import { fixture, socket } from './support.mjs';
import { once } from 'node:events';

test('physical private interface, exact subnet and explicit override', () => {
  const card = address => [{address, family:'IPv4', netmask:'255.255.255.0'}];
  const cards = {VMware:card('192.168.11.1'), vpn:card('10.0.0.1'), Ethernet:card('172.16.0.45')};
  const net = selectNetwork(cards);
  assert.equal(net.name,'Ethernet');
  assert.equal(selectNetwork(cards,'10.0.0.1').name,'vpn');
  assert.throws(() => selectNetwork({VMware: cards.VMware}));
  assert.throws(() => selectNetwork({eth:card('198.51.100.1')}));
  assert.ok(accepts(net,'172.16.0.2'));
  for (const ip of ['172.16.1.1','127.0.0.1','::1','172.16.0.256']) assert.ok(!accepts(net,ip));
});

test('public CA only, check host, TLS and sender-only permissions', async t => {
  const s = await fixture(t);
  const der = await (await fetch(s.install+'/phone.cer')).arrayBuffer();
  const ca = new X509Certificate(Buffer.from(der));
  assert.equal(ca.ca,true);
  assert.equal(ca.fingerprint256,s.fingerprint);
  const leaf = new X509Certificate(s.cert);
  assert.equal(leaf.checkIP('127.0.0.1'),'127.0.0.1');
  assert.equal(leaf.checkIP('192.0.2.1'),undefined);
  assert.equal(leaf.ca,false);
  assert.ok(leaf.verify(ca.publicKey));
  assert.deepEqual(leaf.keyUsage,['1.3.6.1.5.5.7.3.1']);
  const request = (path,headers) => new Promise((resolve,reject) => {
    get(s.phone+path, {ca:s.ca,headers}, res=>{ res.resume(); resolve(res); }).on('error',reject);
  });
  assert.equal((await request('/docs',{host:'127.0.0.1:99'})).statusCode,403);
  const guide = await request('/docs');
  assert.equal(guide.statusCode,200);
  assert.match(guide.headers['permissions-policy'],/microphone=\(\).*camera=\(self\)/);
  await Promise.all(['/obs','/api/info','/api/status','/api/events','/viewer.js','/../server.mjs','/phone.cer','/constructor'].map(async path=>{
    assert.equal((await request(path)).statusCode,404);
  }));
  assert.equal((await fetch(s.install+'/obs')).status,404);
  assert.match(await (await fetch(s.desktop+'/qr.svg')).text(),/<svg/);
  assert.equal((await (await fetch(s.desktop+'/api/info')).json()).phone,s.phone);
});

test('socket origins and listener roles cannot be interchanged', async t => {
  const s = await fixture(t);
  await Promise.all([['/send',false],['/monitor',true],['/watch',true],['/send',true,s.desktop],
    ['/monitor',false,'https://other.invalid']].map(async args=>{
    const ws = socket(s,...args);
    await assert.rejects(once(ws,'open'));
  }));
});

test('shutdown accepts only explicit local panel commands', async t => {
  const s = await fixture(t);
  const url = s.desktop + '/api/shutdown';
  assert.equal((await fetch(url)).status,404);
  for (const headers of [{origin:s.phone,'x-phone-obs':'stop'}, {origin:s.desktop}, {}])
    assert.equal((await fetch(url,{method:'POST',headers})).status,403);
  assert.equal((await fetch(url,{method:'POST',headers:{origin:s.desktop,'x-phone-obs':'stop'}})).status,204);
  await new Promise(resolve=>setTimeout(resolve,200));
  await assert.rejects(fetch(s.desktop));
});
