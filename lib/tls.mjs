import { generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import forge from 'node-forge';

const { pki } = forge;
const day = 86400000;

function issue(name, issuer, address) {
  const keys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
    publicKeyEncoding: {type: 'spki', format: 'pem'}
  });
  const cert = pki.createCertificate();
  cert.publicKey = pki.publicKeyFromPem(keys.publicKey);
  cert.serialNumber = '01' + randomBytes(15).toString('hex');
  cert.validity.notBefore = new Date(Date.now() - 15 * 60000);
  cert.validity.notAfter = new Date(Date.now() + (issuer ? 365 : 370) * day);
  cert.setSubject([{name: 'commonName', value: name}]);
  cert.setIssuer((issuer?.cert || cert).subject.attributes);
  cert.setExtensions([
    {name: 'basicConstraints', critical: true, cA: !issuer, ...(!issuer && {pathLenConstraint: 0})},
    {name: 'keyUsage', critical: true, ...(issuer
      ? {digitalSignature: true, keyEncipherment: true}
      : {keyCertSign: true, cRLSign: true})},
    {name: 'subjectKeyIdentifier'},
    ...(issuer ? [
      {name: 'extKeyUsage', serverAuth: true},
      {name: 'subjectAltName', altNames: [{type: 7, ip: address}]},
      {name: 'authorityKeyIdentifier', keyIdentifier: issuer.cert.generateSubjectKeyIdentifier().getBytes()}
    ] : [])
  ]);
  cert.sign(pki.privateKeyFromPem(issuer?.key || keys.privateKey), forge.md.sha256.create());
  return {cert, key: keys.privateKey};
}

// Never save the signing key. A change of LAN address needs a fresh trust decision.
export function identity(folder, ip) {
  const file = join(folder, ip + '.json');
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    const cert = new X509Certificate(saved.cert);
    if (cert.checkIP(ip) && Date.parse(cert.validTo) > Date.now() + day) return saved;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const ca = issue('Phone OBS ' + randomBytes(4).toString('hex').toUpperCase());
  const leaf = issue(ip, ca, ip);
  const bundle = {ca: pki.certificateToPem(ca.cert), cert: pki.certificateToPem(leaf.cert), key: leaf.key};
  mkdirSync(folder, {recursive: true, mode: 0o700});
  const temp = file + '.' + process.pid;
  writeFileSync(temp, JSON.stringify(bundle), {mode: 0o600, flag: 'wx'});
  renameSync(temp, file);
  return bundle;
}
