import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect, fixture, receive, socket } from './support.mjs';
import { respond } from '../mcp.mjs';

test('exclusive input, fan-out, ack, clear, lock, resume', async t => {
  const s = await fixture(t);
  const [watch,desk] = await Promise.all([connect(s,'/watch'),connect(s,'/monitor')]);
  const phone = await connect(s,'/send');
  const busy = socket(s,'/send');
  assert.equal((await once(busy,'close'))[1].toString(),'busy');
  const state = receive(desk,'status');
  phone.send(JSON.stringify({type:'camera',quality:720,facing:'user'}));
  assert.equal((await state).facing,'user');
  const frame = Buffer.from([255,216,1,2,3,255,217]);
  const pending = Promise.all([receive(desk,'image'),receive(watch,'image'),receive(phone,'ack')]);
  phone.send(frame);
  const [a,b] = await pending;
  assert.deepEqual(a,frame);
  assert.deepEqual(a,b);
  const clear = receive(watch,'status');
  const ended = once(phone,'close');
  desk.send('{"type":"lock","value":true}');
  assert.equal((await clear).live,false);
  assert.equal((await ended)[1].toString(),'locked');
  const rejected = socket(s,'/send');
  assert.equal((await once(rejected,'close'))[1].toString(),'locked');
  const unlocked = receive(desk,'status');
  desk.send('{"type":"lock","value":false}');
  assert.equal((await unlocked).locked,false);
  const resumed = await connect(s,'/send');
  assert.equal((await (await fetch(s.desktop+'/api/status')).json()).receivers,1);
  const stopped = receive(desk,'status');
  resumed.close();
  assert.equal((await stopped).live,false);
  const events = await (await fetch(s.desktop+'/api/events')).json();
  assert.deepEqual(events.map(e=>e.action),['start','lock','stop','unlock','start','stop']);
  assert.equal(events[0].id, events[2].id);
});

test('receiver cannot control input, invalid frames rejected', async t => {
  const s = await fixture(t);
  const [phone,watch] = await Promise.all([connect(s,'/send'),connect(s,'/watch')]);
  const closed = Promise.all([once(phone,'close'),once(watch,'close')]);
  phone.send(Buffer.from('not an image'));
  watch.send('{"type":"lock","value":true}');
  assert.deepEqual((await closed).map(r=>r[0]),[1008,1008]);
  assert.equal((await (await fetch(s.desktop+'/api/status')).json()).locked,false);
});
test('assistant provides only read tools and shared instructions', async () => {
  const list = await respond({id:1,method:'tools/list'});
  assert.equal(list.result.tools.length,2);
  assert.ok(list.result.tools.every(x=>x.annotations.readOnlyHint));
  const help = await respond({id:2,method:'tools/call',params:{name:'camera_help'}});
  assert.match(help.result.content[0].text,/Browser/);
  assert.ok((await respond({id:3,method:'tools/call',params:{name:'start'}})).error);
});
