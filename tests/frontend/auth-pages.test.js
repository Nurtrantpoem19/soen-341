// Unit tests for the login (frontend/js/auth.js) and registration (frontend/js/register.js) pages.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, flush, jsonResponse } = require('./helpers/page');

const loginPage = (t, fetch) => loadPage(t, { page: 'login.html', scripts: ['js/auth.js'], fetch });
const registerPage = (t, fetch) => loadPage(t, { page: 'register.html', scripts: ['js/register.js'], fetch });

function fillLogin(page, email, password) {
  page.setValue('#email', email);
  page.setValue('#password', password);
  page.submit('#login-form');
}

function fillRegister(page, { email = 'sam@example.com', password = 'password123', confirm = password, role = 'job_seeker' } = {}) {
  page.setValue('#register-email', email);
  page.setValue('#register-password', password);
  page.setValue('#confirm-password', confirm);
  page.change('#role', role);
  page.submit('#register-form');
}

describe('login page (auth.js)', () => {
  test('empty fields are rejected before any request is sent', async t => {
    const page = loginPage(t);
    fillLogin(page, '   ', '');
    await flush();
    assert.equal(page.text('#error-message'), 'Please enter your email and password.');
    assert.equal(page.calls.length, 0);
  });

  test('a malformed email is rejected before any request is sent', async t => {
    const page = loginPage(t);
    fillLogin(page, 'not-an-email', 'password123');
    await flush();
    assert.equal(page.text('#error-message'), 'Please enter a valid email address.');
    assert.equal(page.calls.length, 0);
  });

  test('AT-3.1: Given valid job seeker credentials, when logging in, then the session is stored and the user goes home', async t => {
    const page = loginPage(t, () => jsonResponse({ token: 'jwt-token', user: { role: 'job_seeker' } }));
    fillLogin(page, '  sam@example.com ', 'password123');
    await flush();
    assert.equal(page.calls[0].url, 'http://localhost:3000/api/auth/login');
    assert.deepEqual(JSON.parse(page.calls[0].body), { email: 'sam@example.com', password: 'password123' });
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), 'jwt-token');
    assert.equal(page.window.sessionStorage.getItem('careerconnect_role'), 'job_seeker');
    assert.equal(page.navigations.length, 1, 'the page navigates after a successful login');
    assert.equal(page.$('#login-button').disabled, false);
  });

  test('AT-3.1: Given recruiter credentials, when logging in, then the recruiter role is remembered for navigation', async t => {
    const page = loginPage(t, () => jsonResponse({ token: 'jwt-token', user: { role: 'recruiter' } }));
    fillLogin(page, 'rec@example.com', 'password123');
    await flush();
    assert.equal(page.window.sessionStorage.getItem('careerconnect_role'), 'recruiter');
  });

  test('AT-3.2: Given wrong credentials, when logging in, then the generic server message is shown and no session is stored', async t => {
    const page = loginPage(t, () => jsonResponse({ message: 'Invalid email or password.' }, 401));
    fillLogin(page, 'sam@example.com', 'wrong-password');
    await flush();
    assert.equal(page.text('#error-message'), 'Invalid email or password.');
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
    assert.equal(page.navigations.length, 0);
    assert.equal(page.text('#login-button'), 'Login');
  });

  test('AT-3.3: Given the server is unreachable, when logging in, then a clear connection message is shown', async t => {
    const page = loginPage(t, () => { throw new TypeError('Failed to fetch'); });
    fillLogin(page, 'sam@example.com', 'password123');
    await flush();
    assert.equal(page.text('#error-message'), 'Unable to connect to the server. Please try again.');
    assert.equal(page.$('#login-button').disabled, false);
  });

  test('a response without a token is treated as a failed login', async t => {
    const page = loginPage(t, () => jsonResponse({ user: { role: 'job_seeker' } }));
    fillLogin(page, 'sam@example.com', 'password123');
    await flush();
    assert.equal(page.text('#error-message'), 'The server did not return an authentication token.');
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
  });
});

describe('registration page (register.js)', () => {
  test('AT-2.3: Given an incomplete form, when submitting, then the user is told to complete all fields', async t => {
    const page = registerPage(t);
    fillRegister(page, { email: '', password: '' });
    await flush();
    assert.equal(page.text('#error-message'), 'Please complete all fields.');
    assert.equal(page.calls.length, 0);
  });

  test('AT-2.3: Given a malformed email, when submitting, then the email field is reported as invalid', async t => {
    const page = registerPage(t);
    fillRegister(page, { email: 'sam@' });
    await flush();
    assert.equal(page.text('#error-message'), 'Please enter a valid email address.');
    assert.equal(page.calls.length, 0);
  });

  test('AT-2.3: Given a password shorter than 8 characters, when submitting, then no account is created', async t => {
    const page = registerPage(t);
    fillRegister(page, { password: 'short' });
    await flush();
    assert.equal(page.text('#error-message'), 'Password must be between 8 characters and 72 bytes.');
    assert.equal(page.calls.length, 0);
  });

  test('a password longer than 72 bytes is rejected (bcrypt limit)', async t => {
    const page = registerPage(t);
    fillRegister(page, { password: 'é'.repeat(37) });
    await flush();
    assert.equal(page.text('#error-message'), 'Password must be between 8 characters and 72 bytes.');
  });

  test('mismatched password confirmation is rejected', async t => {
    const page = registerPage(t);
    fillRegister(page, { password: 'password123', confirm: 'password124' });
    await flush();
    assert.equal(page.text('#error-message'), 'Passwords do not match.');
    assert.equal(page.calls.length, 0);
  });

  test('AT-2.1: Given valid details, when registering, then the account request is sent with the chosen role and the user goes to login', async t => {
    const page = registerPage(t, () => jsonResponse({ user: { id: 1 } }, 201));
    fillRegister(page, { email: ' rec@example.com ', role: 'recruiter' });
    await flush();
    assert.equal(page.calls[0].url, 'http://localhost:3000/api/auth/register');
    assert.deepEqual(JSON.parse(page.calls[0].body), { email: 'rec@example.com', password: 'password123', role: 'recruiter' });
    assert.equal(page.navigations.length, 1);
    assert.equal(page.text('#register-button'), 'Create Account');
  });

  test('AT-2.2: Given an email that is already registered, when registering, then the server message is shown', async t => {
    const page = registerPage(t, () => jsonResponse({ message: 'This email is already registered.' }, 409));
    fillRegister(page);
    await flush();
    assert.equal(page.text('#error-message'), 'This email is already registered.');
    assert.equal(page.navigations.length, 0);
  });

  test('a network failure shows a connection message and re-enables the button', async t => {
    const page = registerPage(t, () => { throw new TypeError('offline'); });
    fillRegister(page);
    await flush();
    assert.equal(page.text('#error-message'), 'Unable to connect to the server. Please try again.');
    assert.equal(page.$('#register-button').disabled, false);
  });
});
