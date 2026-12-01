// Unit tests for the home page shell (frontend/js/home.js): session-aware navigation, logout and sidebar.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, flush, jsonResponse, fakeJwt } = require('./helpers/page');

// notifications.js is not loaded here; it has its own tests in notifications-ui.test.js.
const homePage = (t, options = {}) => loadPage(t, { page: 'index.html', scripts: ['js/home.js'], ...options });
const visible = (page, selector) => page.$$(selector).filter(element => !element.hidden).length;

describe('isExpiredTokenHint', () => {
  test('accepts a well-formed token that has not expired', t => {
    const { window } = homePage(t);
    assert.equal(window.isExpiredTokenHint(fakeJwt(60)), false);
  });

  test('treats expired, malformed, and payload-less tokens as expired', t => {
    const { window } = homePage(t);
    assert.equal(window.isExpiredTokenHint(fakeJwt(-60)), true);
    assert.equal(window.isExpiredTokenHint('not-a-jwt'), true);
    assert.equal(window.isExpiredTokenHint('a.%%%.c'), true);
    const noExpiry = `a.${Buffer.from(JSON.stringify({ sub: 1 })).toString('base64url')}.c`;
    assert.equal(window.isExpiredTokenHint(noExpiry), true);
  });
});

describe('session-aware navigation', () => {
  test('a guest sees login/register links and no private links', t => {
    const page = homePage(t);
    assert.ok(visible(page, '[data-auth-state="guest"]') > 0);
    assert.equal(visible(page, '[data-auth-state="authenticated"]'), 0);
    assert.equal(visible(page, '[data-role="recruiter"]'), 0);
  });

  test('a signed-in job seeker sees private links but not recruiter tools', t => {
    const page = homePage(t, { session: { careerconnect_token: fakeJwt(), careerconnect_role: 'job_seeker' } });
    assert.equal(visible(page, '[data-auth-state="guest"]'), 0);
    assert.ok(visible(page, '[data-auth-state="authenticated"]') > 0);
    assert.equal(visible(page, '[data-role="recruiter"]'), 0);
  });

  test('a signed-in recruiter also sees the recruiter dashboard link', t => {
    const page = homePage(t, { session: { careerconnect_token: fakeJwt(), careerconnect_role: 'recruiter' } });
    assert.ok(visible(page, '[data-role="recruiter"]') > 0);
  });

  test('AT-4.2: Given an expired session token, when the page loads, then it is cleared and only guest links are shown', t => {
    const page = homePage(t, { session: { careerconnect_token: fakeJwt(-10), careerconnect_role: 'recruiter' } });
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
    assert.equal(page.window.sessionStorage.getItem('careerconnect_role'), null);
    assert.equal(visible(page, '[data-auth-state="authenticated"]'), 0);
  });
});

describe('logout', () => {
  test('AT-4.1: Given a logged-in user, when they click Log out, then the token is revoked on the server and cleared locally', async t => {
    const token = fakeJwt();
    const page = homePage(t, {
      session: { careerconnect_token: token, careerconnect_role: 'job_seeker' },
      fetch: () => jsonResponse({}, 204)
    });
    page.$('[data-logout]').click();
    await flush();
    assert.equal(page.calls[0].url, 'http://localhost:3000/api/auth/logout');
    assert.equal(page.calls[0].method, 'POST');
    assert.equal(page.calls[0].headers.Authorization, `Bearer ${token}`);
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
    assert.equal(page.navigations.length, 1, 'the page reloads into the guest view');
  });

  test('logout still clears the local session when the server is unreachable', async t => {
    const page = homePage(t, {
      session: { careerconnect_token: fakeJwt() },
      fetch: () => { throw new TypeError('offline'); }
    });
    page.$('[data-logout]').click();
    await flush();
    assert.equal(page.window.sessionStorage.getItem('careerconnect_token'), null);
  });
});

describe('sidebar', () => {
  test('on desktop the toggle collapses and expands the sidebar', t => {
    const page = homePage(t);
    const toggle = page.$('#sidebar-toggle');
    toggle.click();
    assert.ok(page.document.body.classList.contains('sidebar-collapsed'));
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    toggle.click();
    assert.equal(page.document.body.classList.contains('sidebar-collapsed'), false);
    assert.equal(toggle.getAttribute('aria-label'), 'Collapse navigation');
  });

  test('on mobile the toggle opens a modal sidebar that Escape and the backdrop close', t => {
    const page = homePage(t, { mobile: true });
    const toggle = page.$('#sidebar-toggle');
    toggle.click();
    assert.ok(page.document.body.classList.contains('sidebar-open'));
    assert.equal(page.$('#sidebar-backdrop').hidden, false);
    assert.equal(toggle.getAttribute('aria-label'), 'Close navigation');

    page.document.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape' }));
    assert.equal(page.document.body.classList.contains('sidebar-open'), false);

    toggle.click();
    page.click('#sidebar-backdrop');
    assert.equal(page.document.body.classList.contains('sidebar-open'), false);
    assert.equal(page.document.activeElement, toggle, 'focus returns to the toggle');
  });
});
