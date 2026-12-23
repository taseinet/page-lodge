const key = 'google-web-auth';
const scope = 'https://www.googleapis.com/auth/drive.file';
const minute = 60000;

function fail(reason) {
  throw Object.assign(new Error('Google 网页授权未完成'), { code: 'authorization', reason });
}

// 浏览器的原始异常可能包含账号或网址，只传递固定编号。
function browserFailure(error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/did not approve access|cancelled|canceled|window closed|access_denied/i.test(message)) fail('A04');
  if (/page could not be loaded|page load timed out|network error|net::ERR_/i.test(message)) fail('A05');
  if (/interaction blocked|couldn't create a browser window/i.test(message)) fail('A06');
  if (/not supported|not implemented/i.test(message)) fail('A15');
  fail('A00');
}

// Google 访问令牌最长 2048 字节，只接受可直接作为 Bearer 凭据发送的字符。
function validToken(token) {
  return typeof token === 'string' && token.length <= 2048 && /^[\w.~+/-]+=*$/.test(token);
}

function readCallback(result, redirect, state, time) {
  if (result == null || result === '') fail('A04');
  // 只接收原样匹配的回调地址及其片段，拒绝额外路径、查询串或混合授权响应。
  if (typeof result !== 'string' || !result.startsWith(redirect + '#')) fail('A14');
  const fragment = result.slice(redirect.length + 1);
  const params = new URLSearchParams(fragment);
  if (fragment.startsWith('?') || new Set(params.keys()).size !== params.size ||
      params.get('state') !== state || params.has('code') || params.has('id_token') ||
      params.has('refresh_token')) fail('A14');
  if (params.has('error')) {
    if (params.has('access_token')) fail('A14');
    switch (params.get('error')) {
      case 'access_denied': fail('A04');
      case 'redirect_uri_mismatch': case 'unauthorized_client': case 'invalid_client': fail('A03');
      case 'invalid_scope': fail('A08');
      default: fail('A00');
    }
  }
  if (params.get('scope') !== scope) fail('A08');
  const token = params.get('access_token'), seconds = params.get('expires_in');
  const expiresAt = time + Number(seconds) * 1000;
  if (!validToken(token) || params.get('token_type') !== 'Bearer' || !/^[1-9]\d*$/.test(seconds) ||
      !Number.isSafeInteger(expiresAt) || expiresAt <= time + minute) fail('A14');
  return { token, expiresAt };
}

async function authorize(identity, clientId, now) {
  let redirect;
  try { redirect = identity.getRedirectURL('callback'); }
  catch { fail('A15'); }
  if (typeof redirect !== 'string' || !/^https:\/\/[a-p]{32}\.chromiumapp\.org\/callback$/.test(redirect)) fail('A14');
  const state = crypto.randomUUID();
  const params = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'token', prompt: 'select_account', scope, state
  });
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + params;
  let result;
  try { result = await identity.launchWebAuthFlow({ url, interactive: true }); }
  catch (error) { browserFailure(error); }
  return readCallback(result, redirect, state, now());
}

// 只在本次浏览器会话中复用授权。后台核对遇到失效凭据时等待用户主动重连。
export function webIdentity({ identity, session, clientId, now = Date.now }) {
  let generation = 0;
  async function storage(method, value) {
    if (typeof session?.[method] !== 'function') fail('A15');
    try { return await session[method](value); }
    catch { fail('A00'); }
  }
  async function clear() {
    generation++;
    await storage('remove', key);
  }
  async function removeCachedAuthToken({ token }) {
    const cached = (await storage('get', key))?.[key];
    if (cached && cached.clientId === clientId && cached.token === token) await clear();
  }
  async function getAuthToken({ interactive, scopes }) {
    if (!Array.isArray(scopes) || scopes.length !== 1 || scopes[0] !== scope) fail('A08');
    if (typeof clientId !== 'string' || !/^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)) fail('A03');
    if (typeof identity?.getRedirectURL !== 'function' || typeof identity?.launchWebAuthFlow !== 'function' ||
        typeof session?.set !== 'function' || typeof session?.remove !== 'function') fail('A15');
    const start = generation;
    let cached = (await storage('get', key))?.[key];
    if (start !== generation) fail('A10');
    if (cached?.clientId !== clientId || cached.scope !== scope || !validToken(cached.token) ||
        !Number.isSafeInteger(cached.expiresAt) || cached.expiresAt <= now() + minute) {
      if (cached !== undefined) await storage('remove', key);
      if (interactive !== true || start !== generation) fail('A10');
      const grant = await authorize(identity, clientId, now);
      // 授权窗口打开期间可能已停止同步，不能再写回迟到的凭据。
      if (start !== generation) fail('A10');
      cached = { clientId, scope, ...grant };
      await storage('set', { [key]: cached });
      if (start !== generation) fail('A10');
    }
    return { token: cached.token, grantedScopes: [scope] };
  }
  return { getAuthToken, removeCachedAuthToken, clear };
}
