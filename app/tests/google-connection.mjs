// 联调包只识别自己创建的测试文件。令牌留在这次连接的闭包里，不发给页面或存入数据库。
import { scope } from './google-config.mjs';
import { header, probeLog } from './sheets-log.mjs';

const drive = 'https://www.googleapis.com/drive/v3';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const mimeType = 'application/vnd.google-apps.spreadsheet';
const marker = 'pagelodge-probe';
const fileFields = 'id,name,mimeType,appProperties,ownedByMe,shared,trashed,capabilities(canEdit)';
const logSheet = { sheetId: 1123, title: 'Operations' };
const validId = id => typeof id === 'string' && /^[\w-]+$/.test(id);
export function fail(code, reason) {
  throw Object.assign(new Error('联调未完成'), { code, reason });
}

// Chrome 的异常可能带有账号或服务端返回内容。只识别已知提示，其余统一归为未知错误。
function authorizationReason(error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/not signed in|only the primary user account|invalid_grant|invalid credentials/i.test(message)) return 'A01';
  if (/turned off browser signin/i.test(message)) return 'A02';
  if (/invalid OAuth2 client ID|bad client id|invalid_client|unauthorized_client|client ID mismatch/i.test(message)) return 'A03';
  if (/did not approve access|not granted or revoked|access_denied|access blocked/i.test(message)) return 'A04';
  if (/page could not be loaded|page load timed out|network error|connection failure|net::ERR_/i.test(message)) return 'A05';
  if (/interaction blocked|couldn't create a browser window|remote consent resolution cookies/i.test(message)) return 'A06';
  if (/invalid OAuth2 scopes|invalid_scope/i.test(message)) return 'A08';
  if (/incognito windows/i.test(message)) return 'A12';
  if (/^OAuth2 request failed/i.test(message)) return 'A13';
  return 'A00';
}

function validFile(file) {
  return validId(file?.id) && typeof file.name === 'string' && file.name.trim() &&
    file.mimeType === mimeType && file.appProperties?.pageLodge === marker &&
    file.appProperties.version === '1' && validId(file.appProperties.attempt) &&
    file.ownedByMe === true && file.shared === false && file.trashed === false &&
    file.capabilities?.canEdit === true;
}

function hasLog(info, fileId) {
  if (info?.spreadsheetId !== fileId || !Array.isArray(info.sheets)) fail('unsafe');
  const tab = info.sheets.find(s => s.properties?.title === logSheet.title);
  const warning = tab?.protectedRanges?.some(r => r.warningOnly === true &&
    r.range?.sheetId === logSheet.sheetId && Object.keys(r.range).length === 1 && !r.unprotectedRanges?.length);
  return tab?.properties?.sheetId === logSheet.sheetId && warning;
}

function prepareSheet() {
  // 一次批量请求只新增工作表，不改写默认页。重复添加同一标识会失败。
  return { requests: [
    { addSheet: { properties: { ...logSheet, index: 0 } } },
    { updateCells: {
      start: { sheetId: logSheet.sheetId, rowIndex: 0, columnIndex: 0 },
      rows: [{ values: header.map(stringValue => ({ userEnteredValue: { stringValue } })) }],
      fields: 'userEnteredValue'
    } },
    { addProtectedRange: { protectedRange: {
      range: { sheetId: logSheet.sheetId }, warningOnly: true,
      description: '请在页栈中修改书签。／編集は PageLodge で行ってください。／Edit bookmarks in PageLodge.'
    } } }
  ] };
}

export async function authorize({ identity, request, current, interactive = true }) {
  function check() {
    if (!current()) fail('changed');
  }
  check();
  let grant;
  try {
    grant = await identity.getAuthToken({ interactive, scopes: [scope] });
  } catch (error) {
    fail('authorization', authorizationReason(error));
  }
  check();
  const token = grant?.token;
  if (typeof token !== 'string' || !token) fail('authorization', 'A07');
  if (!Array.isArray(grant.grantedScopes)) fail('authorization', 'A11');
  if (grant.grantedScopes.length !== 1 || grant.grantedScopes[0] !== scope) fail('authorization', 'A08');
  let expired = false;
  async function send(url, options = { method: 'GET' }) {
    check();
    if (!interactive && options.method !== 'GET') fail('unsafe');
    if (expired) fail('authorization', 'A10');
    let response;
    try {
      response = await request(url, {
        ...options, redirect: 'error', credentials: 'omit', cache: 'no-store',
        headers: { ...options.headers, Authorization: 'Bearer ' + token }
      });
    } catch {
      fail('network');
    }
    check();
    if (response.status === 401) {
      expired = true;
      await identity.removeCachedAuthToken({ token }).catch(() => {});
      fail('authorization', 'A10');
    }
    if (response.status === 403 || response.status === 404) fail('unsafe');
    if (!response.ok) fail('network');
    const data = await response.json().catch(() => fail('network'));
    check();
    return data;
  }
  function post(url, body) {
    return send(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  const { user } = await send(drive + '/about?fields=user(permissionId,displayName)');
  if (!validId(user?.permissionId) || typeof user.displayName !== 'string' || !user.displayName.trim()) {
    fail('authorization', 'A09');
  }

  async function list() {
    const query = new URLSearchParams({
      q: "trashed = false and appProperties has { key='pageLodge' and value='" + marker + "' }",
      spaces: 'drive', corpora: 'user', fields: 'nextPageToken,incompleteSearch,files(' + fileFields + ')'
    });
    const files = new Map(), pages = new Set();
    while (true) {
      const page = await send(drive + '/files?' + query);
      if (!Array.isArray(page?.files) || page.incompleteSearch !== false) fail('unsafe');
      for (const file of page.files) {
        if (!validFile(file) || files.has(file.id)) fail('unsafe');
        files.set(file.id, file);
      }
      const next = page.nextPageToken;
      if (next === undefined) return [...files.values()];
      if (!next || typeof next !== 'string' || pages.has(next)) fail('unsafe');
      pages.add(next);
      query.set('pageToken', next);
    }
  }

  async function verifyFile(file) {
    if (!validFile(file)) fail('unsafe');
    const result = await send(drive + '/files/' + file.id + '?fields=' + fileFields);
    if (!validFile(result) || result.id !== file.id ||
        result.appProperties.attempt !== file.appProperties.attempt) fail('unsafe');
  }

  async function create(attempt) {
    if (!validId(attempt)) fail('unsafe');
    const file = await post(drive + '/files?fields=' + fileFields, {
      name: 'PageLodge - Chrome Extension Bookmarks',
      description: 'Bookmark sync data for the PageLodge Chrome extension. Manage bookmarks in PageLodge.',
      mimeType, appProperties: { pageLodge: marker, version: '1', attempt }
    });
    if (!validFile(file) || file.appProperties.attempt !== attempt) fail('unsafe');
    return file;
  }

  const inspect = id => send(sheets + id + '?fields=spreadsheetId,sheets(properties(sheetId,title),protectedRanges(range,warningOnly,unprotectedRanges))');

  async function initialize(file) {
    await verifyFile(file);
    const info = await inspect(file.id);
    if (hasLog(info, file.id)) return;
    if (info.sheets.length !== 1 || info.sheets.some(s =>
      s.properties?.sheetId === logSheet.sheetId || s.properties?.title === logSheet.title)) fail('unsafe');
    const receipt = await post(sheets + file.id + ':batchUpdate', prepareSheet());
    if (receipt?.spreadsheetId !== file.id || receipt.replies?.length !== 3) fail('unsafe');
  }

  async function log(file, state, pending, verify, recordWrite) {
    if (state.accountId !== user.permissionId || state.spreadsheetId !== file.id) fail('changed');
    await verifyFile(file);
    if (!hasLog(await inspect(file.id), file.id)) fail('unsafe');
    const run = async (url, options) => {
      if (!url.startsWith(sheets + file.id + '/values/Operations!A%3AD')) fail('unsafe');
      if (options.method === 'POST') {
        await verifyFile(file);
        check();
        const rejected = await recordWrite();
        try {
          return Response.json(await send(url, options));
        } catch (error) {
          // 只撤回本次 POST 明确收到 401 的意图。回执丢失或后续 GET 失败仍保留待核对操作。
          if (error.code === 'authorization') await rejected();
          throw error;
        }
      }
      return Response.json(await send(url, options));
    };
    try {
      const result = await probeLog(run, state, pending, false, verify);
      check();
      return result;
    } catch (error) {
      if (error.code) throw error;
      fail('unsafe');
    }
  }

  return { accountId: user.permissionId, account: user.displayName, list, create, initialize, log };
}
