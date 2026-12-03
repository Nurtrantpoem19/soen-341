// Shared harness for frontend unit tests.
// Loads a real page from frontend/ into jsdom, replaces network and browser-only APIs with fakes,
// then runs the page's real scripts inside the jsdom window so tests exercise production code.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const FRONTEND_DIR = path.join(__dirname, '..', '..', '..', 'frontend');

function jsonResponse(body = {}, status = 200) {
  return { status, body };
}

// Wraps a plain { status, body } description in the subset of the Fetch Response API the pages use.
function toResponse(window, reply) {
  const { status = 200, body = {}, blob } = reply || {};
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body instanceof Error) throw body;
      // A fresh copy per response, so pages that mutate data cannot leak state between tests.
      return structuredClone(body);
    },
    blob: async () => blob || new window.Blob(['file-content'])
  };
}

// Lets pending promises, microtasks and setImmediate callbacks settle.
async function flush(times = 5) {
  for (let i = 0; i < times; i += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
}

/**
 * @param {import('node:test').TestContext} t
 * @param {object} options
 * @param {string} options.page        HTML file name inside frontend/.
 * @param {string[]} options.scripts   Script paths relative to frontend/, run in order.
 * @param {string} [options.query]     Query string such as "?id=3".
 * @param {object} [options.session]   Initial sessionStorage values.
 * @param {Function} [options.fetch]   (url, options) => { status, body } | Promise | throws.
 * @param {boolean|Function} [options.confirm] Answer returned by window.confirm.
 * @param {string} [options.referrer]  document.referrer value.
 * @param {boolean} [options.mobile]   Whether matchMedia reports a mobile layout.
 */
function loadPage(t, options) {
  const {
    page,
    scripts,
    query = '',
    session = {},
    fetch: handler = () => jsonResponse({}),
    confirm = true,
    referrer = '',
    mobile = false
  } = options;

  const html = fs.readFileSync(path.join(FRONTEND_DIR, page), 'utf8');
  const virtualConsole = new VirtualConsole();
  const navigations = [];
  virtualConsole.on('jsdomError', error => {
    if (/navigation|reload/i.test(error.message)) {
      navigations.push(error.message);
      return;
    }
    throw error;
  });

  const dom = new JSDOM(html, {
    url: `http://localhost:3000/frontend/${page}${query}`,
    referrer: referrer || undefined,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole
  });
  t.after(() => dom.window.close());
  const { window } = dom;

  for (const [key, value] of Object.entries(session)) {
    window.sessionStorage.setItem(key, value);
  }

  const calls = [];
  window.fetch = async (url, init = {}) => {
    const call = { url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body };
    calls.push(call);
    const reply = await handler(call.url, { ...init, method: call.method });
    return toResponse(window, reply);
  };

  const confirmations = [];
  window.confirm = message => {
    confirmations.push(message);
    return typeof confirm === 'function' ? confirm(message) : confirm;
  };

  // Browser APIs that jsdom does not implement.
  const mediaListeners = [];
  const media = {
    matches: mobile,
    addEventListener: (_type, listener) => mediaListeners.push(listener)
  };
  window.matchMedia = () => media;
  window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
  if (window.HTMLDialogElement) {
    window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
    window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
  }
  const objectUrls = [];
  window.URL.createObjectURL = blob => {
    objectUrls.push(blob);
    return 'blob:http://localhost:3000/fake';
  };
  window.URL.revokeObjectURL = () => {};

  const context = dom.getInternalVMContext();
  for (const script of scripts) {
    const filename = path.join(FRONTEND_DIR, script);
    new vm.Script(fs.readFileSync(filename, 'utf8'), { filename }).runInContext(context);
  }

  const document = window.document;
  return {
    window,
    document,
    calls,
    confirmations,
    navigations,
    objectUrls,
    media,
    $: selector => document.querySelector(selector),
    $$: selector => [...document.querySelectorAll(selector)],
    text: selector => document.querySelector(selector).textContent.trim(),
    setValue(selector, value) {
      const element = document.querySelector(selector);
      element.value = value;
      element.dispatchEvent(new window.Event('input', { bubbles: true }));
      return element;
    },
    change(selector, value) {
      const element = document.querySelector(selector);
      if (value !== undefined) element.value = value;
      element.dispatchEvent(new window.Event('change', { bubbles: true }));
      return element;
    },
    // Sets <input type="file"> files, which jsdom does not allow through the value property.
    chooseFile(selector, file) {
      const element = document.querySelector(selector);
      Object.defineProperty(element, 'files', { configurable: true, value: file ? [file] : [] });
      element.dispatchEvent(new window.Event('change', { bubbles: true }));
      return element;
    },
    submit(selector) {
      document.querySelector(selector)
        .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    },
    click(selector) {
      document.querySelector(selector).click();
    }
  };
}

// Runs a frontend script (path relative to frontend/) inside an existing jsdom instance created with
// runScripts: 'outside-only'. Unlike window.eval, the real file name is kept, so coverage is reported for it.
function runFrontendScript(dom, script) {
  const filename = path.join(FRONTEND_DIR, script);
  new vm.Script(fs.readFileSync(filename, 'utf8'), { filename }).runInContext(dom.getInternalVMContext());
}

// Builds a File-like object; jsdom's File does not let tests choose an arbitrary size.
function fakeFile(window, name, { type = '', size = 1024 } = {}) {
  const file = new window.File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

// Creates a syntactically valid (unsigned) JWT whose payload expires at the given time.
function fakeJwt(expiresInSeconds = 3600) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 1, exp: Math.floor(Date.now() / 1000) + expiresInSeconds })}.signature`;
}

module.exports = { loadPage, runFrontendScript, flush, jsonResponse, fakeFile, fakeJwt };
