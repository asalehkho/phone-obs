import { start } from '../server.mjs';
import { network } from './support.mjs';
import { createHash, X509Certificate } from 'node:crypto';
import { identity } from '../lib/tls.mjs';

const folder = process.argv[2];
const {info,close} = await start({network, folder, ports:{desktop:0,phone:0,install:0}});
const key = new X509Certificate(identity(folder,network.address).cert).publicKey;
const pin = createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('base64');
console.log(JSON.stringify({...info, pin}));
process.stdin.resume();
process.stdin.on('end',close);
