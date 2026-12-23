import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webIdentity } from '../local/web-identity.mjs';
import { extensionId, scope } from './google-config.mjs';

const clientId = '000000000000-offline-test.apps.googleusercontent.com';
const redirect = 'https://' + extensionId + '.chromiumapp.org/callback';
const key = 'google-web-auth';
const token = 'test~token-._+/==';
const grant = { token, grantedScopes: [scope] };

// 只使用内存里的虚构会话和回调，不请求 Google，不接触浏览器个人资料。
function fixture() {
  const data = {}, calls = [];
  const config = {
    clientId, now: () => 123456789,
    session: {
      async get(name) { return { [name]: structuredClone(data[name]) }; },
      async set(values) { Object.assign(data, structuredClone(values)); },
      async remove(name) { delete data[name]; }
    },
    identity: {
      getRedirectURL: path => 'https://' + extensionId + '.chromiumapp.org/' + path,
      async launchWebAuthFlow(options) {
        calls.push(options);
        const state = new URL(options.url).searchParams.get('state');
        const params = new URLSearchParams({
          state, token_type: 'Bearer', scope, access_token: token, expires_in: '3600'
        });
        return f.respond(params);
      }
    }
  };
  const f = {
    config, calls, data,
    respond: params => redirect + '#' + params,
    start() { f.auth = webIdentity(config); },
    get: (interactive = true, scopes = [scope]) => f.auth.getAuthToken({ interactive, scopes })
  };
  f.start();
  return f;
}

test('网页授权只申请 drive.file，随机校验每次回调，后台重启后复用本次浏览器会话', async () => {
  const f = fixture();
  await assert.rejects(f.get(false), { reason: 'A10' });
  await assert.rejects(f.get('true'), { reason: 'A10' });
  assert.equal(f.calls.length, 0);
  assert.deepEqual(await f.get(), grant);
  assert.equal(f.calls[0].interactive, true);
  const url = new URL(f.calls[0].url);
  const state = url.searchParams.get('state');
  assert.ok(state && state.length >= 32);
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: clientId, prompt: 'select_account', redirect_uri: redirect, response_type: 'token', scope, state
  });
  assert.deepEqual(f.data, { [key]: { clientId, token, scope, expiresAt: f.config.now() + 3600000 } });
  f.start();
  assert.deepEqual(await f.get(false), grant);
  assert.deepEqual(await f.get(), grant);
  assert.equal(f.calls.length, 1);
  await f.auth.clear();
  f.respond = params => redirect + '#' + params.toString().replace(encodeURIComponent(scope), scope);
  assert.deepEqual(await f.get(), grant);
  assert.notEqual(new URL(f.calls[1].url).searchParams.get('state'), state);
});

test('过期前一分钟、客户端或权限不符、损坏的缓存均失效，静默调用不发起网页授权', async () => {
  const f = fixture();
  await f.get();
  const cached = f.data[key];
  for (const change of [
    { expiresAt: f.config.now() + 60000 }, { expiresAt: 1 }, { expiresAt: '999999999999' },
    { clientId: '123456789-other.apps.googleusercontent.com' }, { scope: scope + ' openid' }, { token: 'a b' }
  ]) {
    f.data[key] = { ...cached, ...change };
    await assert.rejects(f.get(false), { reason: 'A10' });
    assert.equal(f.data[key], undefined);
  }
  assert.equal(f.calls.length, 1);
  assert.deepEqual(await f.get(), grant);
  assert.equal(f.calls.length, 2);
  f.config.now = () => cached.expiresAt - 60000;
  f.start();
  assert.deepEqual(await f.get(), grant);
  assert.equal(f.calls.length, 3);
});

test('401 仅移除匹配令牌，停止同步清除自己的缓存并丢弃迟到的授权回调', async () => {
  const f = fixture();
  f.data.other = '其他设置';
  await f.get();
  await f.auth.removeCachedAuthToken({ token: 'stale' });
  assert.deepEqual(await f.get(false), grant);
  await f.auth.removeCachedAuthToken({ token });
  await assert.rejects(f.get(false), { reason: 'A10' });
  f.respond = async params => {
    await f.auth.clear();
    return redirect + '#' + params;
  };
  await assert.rejects(f.get(), { reason: 'A10' });
  assert.deepEqual(f.data, { other: '其他设置' });
});

test('拒绝回调地址、随机值、重复参数、令牌格式和有效期异常，不接收缺失或额外权限', async () => {
  const f = fixture();
  const valid = f.respond;
  for (const respond of [
    p => 'https://example.invalid/callback#' + p,
    p => redirect + '/other#' + p,
    p => redirect + '?state=' + p.get('state') + '#' + p,
    p => redirect + '?' + p,
    p => valid(p) + '&%73tate=' + p.get('state'),
    p => valid(p) + '&access_token=other',
    p => valid(p) + '&scope=' + scope,
    p => valid(p) + '&error=access_denied',
    p => valid(p) + '&refresh_token=extra',
    p => valid(p) + '&id_token=extra',
    p => valid(p) + '&code=extra',
    p => { p.delete('state'); return valid(p); },
    p => { p.set('state', 'old'); return valid(p); },
    p => { p.set('token_type', 'Basic'); return valid(p); },
    ...['', 'bad token', 'bad\n', 'bad=token', 'x'.repeat(2049)].map(value =>
      p => { p.set('access_token', value); return valid(p); }),
    ...['', '0', '60', '-1', '3600.5', '1e3', '3600x', '99999999999999999999'].map(value =>
      p => { p.set('expires_in', value); return valid(p); })
  ]) {
    f.respond = respond;
    await assert.rejects(f.get(), { reason: 'A14' });
  }
  for (const value of [null, '', 'openid', scope + ' openid', scope + ' ' + scope]) {
    f.respond = p => {
      if (value === null) p.delete('scope');
      else p.set('scope', value);
      return valid(p);
    };
    await assert.rejects(f.get(), { reason: 'A08' });
  }
  assert.deepEqual(f.data, {});
});

test('拒绝、配置、窗口和网络错误只返回安全编号，不泄露原始异常或回调内容', async () => {
  const f = fixture();
  function check(reason) {
    return error => {
      assert.deepEqual({ ...error }, { code: 'authorization', reason });
      assert.doesNotMatch(error.stack, /example.invalid|private-token/);
      return true;
    };
  }
  for (const [error, reason] of [
    ['access_denied', 'A04'], ['redirect_uri_mismatch', 'A03'], ['invalid_client', 'A03'],
    ['invalid_scope', 'A08'], ['unknown', 'A00']
  ]) {
    f.respond = p => redirect + '#' + new URLSearchParams({
      state: p.get('state'), error, error_description: 'private-token user@example.invalid'
    });
    await assert.rejects(f.get(), check(reason));
  }
  f.respond = () => undefined;
  await assert.rejects(f.get(), check('A04'));
  for (const [message, reason] of [
    ['The user did not approve access.', 'A04'], ['Authorization page could not be loaded.', 'A05'],
    ["Couldn't create a browser window to display an authorization page.", 'A06'], ['未知', 'A00']
  ]) {
    f.respond = () => { throw new Error(message + ' private-token user@example.invalid'); };
    await assert.rejects(f.get(), check(reason));
  }
  f.config.session.get = async () => { throw new Error('private-token'); };
  await assert.rejects(f.get(), check('A00'));
  assert.deepEqual(f.data, {});
  const blocked = fixture();
  blocked.config.session.remove = async () => { throw new Error('private-token'); };
  await assert.rejects(blocked.auth.clear(), check('A00'));
  blocked.config.session.set = async () => { throw new Error('private-token'); };
  await assert.rejects(blocked.get(), check('A00'));
  await assert.rejects(blocked.get(false), check('A10'));
  assert.deepEqual(blocked.data, {});
});

test('不支持网页授权、无会话存储、配置或请求范围有误均不打开登录页', async () => {
  const f = fixture();
  for (const scopes of [[], [scope, 'openid'], [scope, scope], ['openid'], scope]) {
    await assert.rejects(f.get(true, scopes), { reason: 'A08' });
  }
  for (const [options, reason] of [
    [{ identity: undefined }, 'A15'], [{ identity: {} }, 'A15'], [{ session: undefined }, 'A15'],
    [{ clientId: '' }, 'A03'], [{ clientId: 'bad' }, 'A03'],
    [{ identity: { ...f.config.identity, getRedirectURL: () => 'https://example.invalid/callback' } }, 'A14']
  ]) {
    const auth = webIdentity({ ...f.config, ...options });
    await assert.rejects(auth.getAuthToken({ interactive: true, scopes: [scope] }), { reason });
  }
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.data, {});
});
