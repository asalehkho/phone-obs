import { networkInterfaces } from 'node:os';
import { isIPv4 } from 'node:net';

const privateIp = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
export function selectNetwork(interfaces = networkInterfaces(), requested = process.env.CAMERA_IP) {
  const options = Object.entries(interfaces).flatMap(([name, list]) =>
    list.filter(i => !i.internal && i.family === 'IPv4' && privateIp.test(i.address))
      .map(i => ({ ...i, name })));
  const virtual = /vmware|virtual|hyper-v|wsl|docker|vpn|tunnel|zerotier|tailscale|wireguard|vbox|vethernet|outline|\bta?p\d|\btun\d/i;
  const chosen = requested ? options.find(i => i.address === requested)
    : options.find(i => !virtual.test(i.name));
  if (!chosen) throw new Error('شبکهٔ محلی پیدا نشد. اتصال کابل یا وای‌فای و CAMERA_IP را بررسی کن.');
  return chosen;
}

function numeric(ip) {
  return ip.split('.').reduce((n, octet) => (n << 8) | Number(octet), 0);
}

export function accepts(network, ip) {
  return isIPv4(ip) && (privateIp.test(ip) || ip === '127.0.0.1') &&
    ((numeric(ip) ^ numeric(network.address)) & numeric(network.netmask)) === 0;
}
