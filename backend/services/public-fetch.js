// Fetches a public web page for the job matcher without allowing server-side request forgery (SSRF).
//
// Checking the hostname alone is not enough: a public-looking domain can resolve to 127.0.0.1 or a
// cloud metadata address. Instead, every address returned by DNS is checked inside the socket's
// `lookup` hook, so the connection is only ever opened to an address that passed the check
// (this also defeats DNS rebinding between a check and the request).
const dns = require('node:dns');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 5000;

// Separate lists: a single net.BlockList also matches IPv4 addresses against IPv4-mapped IPv6 rules,
// so the ::ffff:0:0/96 rule below would otherwise block every IPv4 address.
const blockedIpv4 = new net.BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]
]) {
  blockedIpv4.addSubnet(network, prefix, 'ipv4');
}
// IPv4-mapped (::ffff:0:0/96) and NAT64 (64:ff9b::/96) ranges are blocked outright: they can wrap any IPv4
// address, and job posting sites have no reason to be addressed that way.
const blockedIpv6 = new net.BlockList();
for (const [network, prefix] of [
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]
]) {
  blockedIpv6.addSubnet(network, prefix, 'ipv6');
}

class PublicFetchError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'PublicFetchError';
    this.code = code;
  }
}

// True for loopback, private, link-local, carrier-grade NAT, multicast, reserved and unspecified addresses.
function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 0) return true;
  return family === 6 ? blockedIpv6.check(address, 'ipv6') : blockedIpv4.check(address, 'ipv4');
}

// A dns.lookup-compatible function that refuses to return any non-public address.
function createSafeLookup(resolve = dns.lookup) {
  return function safeLookup(hostname, options, callback) {
    const done = typeof options === 'function' ? options : callback;
    const settings = typeof options === 'object' && options !== null ? options : {};
    resolve(hostname, { ...settings, all: true }, (error, addresses) => {
      if (error) return done(error);
      if (!addresses.length || addresses.some(entry => isPrivateAddress(entry.address))) {
        return done(new PublicFetchError('private_address', `${hostname} resolves to a non-public address.`));
      }
      if (settings.all) return done(null, addresses);
      return done(null, addresses[0].address, addresses[0].family);
    });
  };
}

// Returns { status, contentType, text } for a public http(s) URL. Redirects are not followed.
function fetchPublicText(url, { lookup = createSafeLookup(), timeout = TIMEOUT_MS } = {}) {
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    return Promise.reject(new PublicFetchError('invalid_url', 'Only public HTTP or HTTPS URLs can be fetched.'));
  }
  // Sockets skip the lookup hook for IP literals (e.g. http://[::ffff:7f00:1]/), so check those directly.
  const literal = target.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(literal) && isPrivateAddress(literal)) {
    return Promise.reject(new PublicFetchError('private_address', `${literal} is not a public address.`));
  }
  const client = target.protocol === 'https:' ? https : http;
  return new Promise((resolvePromise, reject) => {
    const request = client.get(target, { lookup, timeout, headers: { 'User-Agent': 'CareerConnect job matcher' } }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size <= MAX_BYTES) chunks.push(chunk);
        else response.destroy();
      });
      response.on('close', () => resolvePromise({
        status: response.statusCode,
        contentType: response.headers['content-type'] || '',
        text: Buffer.concat(chunks).toString('utf8').slice(0, MAX_BYTES)
      }));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new PublicFetchError('timeout', 'The job posting took too long to load.')));
    request.on('error', reject);
  });
}

module.exports = { fetchPublicText, createSafeLookup, isPrivateAddress, PublicFetchError };
