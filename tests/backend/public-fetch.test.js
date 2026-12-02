// Unit tests for backend/services/public-fetch.js (SSRF protection for job posting URLs).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { fetchPublicText, createSafeLookup, isPrivateAddress, PublicFetchError } = require('../../backend/services/public-fetch');

const fakeResolver = table => (hostname, _options, callback) => {
  if (!(hostname in table)) return callback(Object.assign(new Error('not found'), { code: 'ENOTFOUND' }));
  return callback(null, table[hostname].map(address => ({ address, family: address.includes(':') ? 6 : 4 })));
};
const lookupAsync = (lookup, hostname, options = {}) => new Promise((resolve, reject) => {
  lookup(hostname, options, (error, ...result) => (error ? reject(error) : resolve(result)));
});

describe('isPrivateAddress', () => {
  test('blocks loopback, private, link-local, metadata, multicast, mapped and unspecified addresses', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1',
      '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', 'not-an-ip']) {
      assert.equal(isPrivateAddress(address), true, address);
    }
  });

  test('allows public IPv4 and IPv6 addresses', () => {
    for (const address of ['8.8.8.8', '151.101.1.69', '172.32.0.1', '2606:4700:4700::1111']) {
      assert.equal(isPrivateAddress(address), false, address);
    }
  });
});

describe('createSafeLookup', () => {
  test('refuses a public-looking domain that resolves to a private address', async () => {
    const lookup = createSafeLookup(fakeResolver({ 'jobs.evil.example': ['93.184.216.34', '10.0.0.5'] }));
    await assert.rejects(lookupAsync(lookup, 'jobs.evil.example'), error => error instanceof PublicFetchError && error.code === 'private_address');
  });

  test('returns the address of a public domain, in single and `all` mode', async () => {
    const lookup = createSafeLookup(fakeResolver({ 'jobs.example.com': ['93.184.216.34'] }));
    assert.deepEqual(await lookupAsync(lookup, 'jobs.example.com'), ['93.184.216.34', 4]);
    assert.deepEqual(await lookupAsync(lookup, 'jobs.example.com', { all: true }), [[{ address: '93.184.216.34', family: 4 }]]);
  });

  test('passes DNS errors through', async () => {
    const lookup = createSafeLookup(fakeResolver({}));
    await assert.rejects(lookupAsync(lookup, 'missing.example'), { code: 'ENOTFOUND' });
  });
});

describe('fetchPublicText', () => {
  test('refuses private IP literals, including forms that skip DNS', async () => {
    for (const url of ['http://127.0.0.1/', 'http://2130706433/', 'http://[::ffff:7f00:1]/', 'http://[::1]:3000/', 'http://169.254.169.254/latest/meta-data']) {
      await assert.rejects(fetchPublicText(url), error => error.code === 'private_address', url);
    }
  });

  test('refuses non-http protocols and credentials', async () => {
    await assert.rejects(fetchPublicText('ftp://example.com/'), { code: 'invalid_url' });
    await assert.rejects(fetchPublicText('https://user:pass@example.com/'), { code: 'invalid_url' });
  });

  test('a domain resolving to the local server is refused before connecting', async t => {
    let requests = 0;
    const server = http.createServer((_req, res) => { requests += 1; res.end('secret'); }).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const lookup = createSafeLookup(fakeResolver({ 'jobs.rebind.example': ['127.0.0.1'] }));
    await assert.rejects(fetchPublicText(`http://jobs.rebind.example:${server.address().port}/`, { lookup }), { code: 'private_address' });
    assert.equal(requests, 0);
  });

  test('reads status, content type and body, and does not follow redirects', async t => {
    const server = http.createServer((req, res) => {
      if (req.url === '/moved') {
        res.writeHead(302, { Location: 'http://127.0.0.1/admin' });
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<p>Backend developer</p>');
    }).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    // The test server is local, so a resolver that maps a public name to it stands in for real DNS.
    const lookup = (_hostname, options, callback) => (options.all ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4));
    const base = `http://jobs.example.com:${server.address().port}`;
    assert.deepEqual(await fetchPublicText(`${base}/job`, { lookup }), { status: 200, contentType: 'text/html', text: '<p>Backend developer</p>' });
    assert.equal((await fetchPublicText(`${base}/moved`, { lookup })).status, 302);
  });
});
