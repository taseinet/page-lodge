// 传输层只在当前连接的闭包内使用令牌。调用方指定各自的应用标记，所有文件访问都按标记复核。
const drive = 'https://www.googleapis.com/drive/v3';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const mimeType = 'application/vnd.google-apps.spreadsheet';
const folderType = 'application/vnd.google-apps.folder';
const scope = 'https://www.googleapis.com/auth/drive.file';
const commonFields = 'id,name,mimeType,appProperties,ownedByMe,shared,trashed,parents';
const fileFields = commonFields + ',capabilities(canEdit)';
const folderFields = commonFields + ',capabilities(canAddChildren)';
const logSheet = { sheetId: 1123, title: 'Operations' };
const validId = id => typeof id === 'string' && /^[\w-]+$/.test(id);
const hasParent = (file, id) => Array.isArray(file.parents) && file.parents.length === 1 && file.parents[0] === id;
export function fail(code, reason) {
  throw Object.assign(new Error('Google 同步未完成'), { code, reason });
}

// Chrome 的异常可能带有账号或服务端返回内容。只识别已知提示，其余统一归为未知错误。
function authorizationReason(error) {
  if (typeof error?.reason === 'string' && /^A\d{2}$/.test(error.reason)) return error.reason;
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

function validFile(file, marker) {
  const valid = validId(file?.id) && typeof file.name === 'string' && file.name.trim() &&
    file.mimeType === mimeType && file.appProperties?.pageLodge === marker &&
    validId(file.appProperties.attempt) &&
    file.ownedByMe === true && file.shared === false && file.trashed === false &&
    file.capabilities?.canEdit === true;
  if (!valid) return false;
  const version = file.appProperties.version;
  if (marker === 'pagelodge-sync-v1' && typeof version === 'string' &&
      /^[1-9]\d*$/.test(version) && version !== '1') fail('upgrade');
  return version === '1';
}

function hasLog(info, fileId) {
  if (info?.spreadsheetId !== fileId || !Array.isArray(info.sheets) ||
      info.sheets.some(s => !s?.properties)) fail('unsafe');
  const tab = info.sheets.find(s => s.properties.title === logSheet.title);
  const warning = Array.isArray(tab?.protectedRanges) && tab.protectedRanges.some(r => r?.warningOnly === true &&
    r.range?.sheetId === logSheet.sheetId && Object.keys(r.range).length === 1 && !r.unprotectedRanges?.length);
  return tab?.properties?.sheetId === logSheet.sheetId && warning;
}

function prepareSheet(header, singleLine) {
  // 一次批量请求只新增工作表，不改写默认页。重复添加同一标识会失败。
  const requests = [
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
  ];
  if (singleLine) {
    // 从表头到预留行统一截断显示。固定行高也能限制显式换行，不改动记录原文。
    const { sheetId } = logSheet;
    requests.push(
      { repeatCell: {
        range: { sheetId, startColumnIndex: 0, endColumnIndex: header.length },
        cell: { userEnteredFormat: { wrapStrategy: 'CLIP' } },
        fields: 'userEnteredFormat.wrapStrategy'
      } },
      { updateDimensionProperties: {
        range: { sheetId, dimension: 'ROWS', startIndex: 0 },
        properties: { pixelSize: 21 }, fields: 'pixelSize'
      } }
    );
  }
  return { requests };
}

export async function openGoogle({ identity, request, current, interactive = true }, { marker, header, singleLine = false, silentAppend = false, folders = [] }) {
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
    if (!interactive && options.method !== 'GET' &&
        !(silentAppend && options.method === 'POST' && url.endsWith(appendSuffix))) fail('unsafe');
    if (expired) fail('authorization', 'A10');
    let response;
    try {
      response = await request(url, {
        ...options, redirect: 'error', credentials: 'omit', cache: 'no-store',
        headers: { ...options.headers, Authorization: 'Bearer ' + token }
      });
    } catch (error) {
      // 调用方在真正发送之前发现已解绑或版本过期，不能当成远端可能已收到的超时。
      if (error?.code === 'changed') fail('changed');
      fail('network');
    }
    check();
    if (response.status === 401) {
      expired = true;
      await identity.removeCachedAuthToken({ token }).catch(() => {});
      fail('authorization', 'A10');
    }
    // 只有服务端明确拒绝的建表请求才允许撤销创建意图。断网、服务端异常或回执不完整仍须找回原操作。
    if ([400, 403, 404, 413, 429].includes(response.status)) {
      const creating = options.method === 'POST' && url === drive + '/files?fields=' + fileFields;
      fail(response.status === 429 ? 'network' : 'unsafe', creating ? 'rejected' : undefined);
    }
    if (!response.ok) fail('network');
    const data = await response.json().catch(() => fail('network'));
    check();
    return data;
  }
  function post(url, body) {
    return send(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  const user = (await send(drive + '/about?fields=user(permissionId,displayName)'))?.user;
  if (!validId(user?.permissionId) || typeof user.displayName !== 'string' || !user.displayName.trim()) {
    fail('authorization', 'A09');
  }

  async function listMarked(tag, fields, condition = '') {
    const query = new URLSearchParams({
      q: "trashed = false and appProperties has { key='pageLodge' and value='" + tag + "' }" + condition,
      spaces: 'drive', corpora: 'user', fields: 'nextPageToken,incompleteSearch,files(' + fields + ')'
    });
    const files = new Map(), pages = new Set();
    while (true) {
      const page = await send(drive + '/files?' + query);
      if (!Array.isArray(page?.files) || page.incompleteSearch !== false) fail('unsafe');
      for (const file of page.files) {
        if (!validId(file?.id) || files.has(file.id)) fail('unsafe');
        files.set(file.id, file);
      }
      const next = page.nextPageToken;
      if (next === undefined) return [...files.values()];
      if (!next || typeof next !== 'string' || pages.has(next)) fail('unsafe');
      pages.add(next);
      query.set('pageToken', next);
    }
  }

  async function list() {
    const files = await listMarked(marker, fileFields);
    if (files.some(file => !validFile(file, marker))) fail('unsafe');
    return files;
  }

  // 先按专用标记查找所有位置，避免目录被移动后误判为不存在。
  async function ensureFolder({ name, marker: tag }, parent) {
    const valid = folder => validId(folder?.id) && folder.mimeType === folderType &&
      folder.appProperties?.pageLodge === tag && folder.name === name &&
      folder.ownedByMe === true && folder.shared === false && folder.trashed === false &&
      folder.capabilities?.canAddChildren === true && (!parent || hasParent(folder, parent));
    const found = await listMarked(tag, folderFields);
    if (found.length > 1) fail('folder');
    const folder = found[0] ?? await post(drive + '/files?fields=' + folderFields, {
      name, mimeType: folderType, appProperties: { pageLodge: tag }, ...(parent && { parents: [parent] })
    });
    if (!valid(folder)) fail('folder');
    // Drive 返回实际的父目录标识，只有查询时能用 root 别名核对位置。新建后还要排除并发重复。
    if (!parent || !found.length) {
      const verified = await listMarked(tag, folderFields, parent ? '' : " and 'root' in parents");
      if (verified.length !== 1 || verified[0].id !== folder.id || !valid(verified[0])) fail('folder');
    }
    return folder.id;
  }

  async function verifyFile(file) {
    if (!validFile(file, marker)) fail('unsafe');
    const result = await send(drive + '/files/' + file.id + '?fields=' + fileFields);
    if (!validFile(result, marker) || result.id !== file.id ||
        result.appProperties.attempt !== file.appProperties.attempt) fail('unsafe');
    return result;
  }

  async function create(attempt, beforeCreate) {
    if (!interactive || !validId(attempt)) fail('unsafe');
    let parent;
    try {
      for (const folder of folders) parent = await ensureFolder(folder, parent);
    } catch (error) {
      if (error.code === 'unsafe') fail('folder');
      throw error;
    }
    // 准备目录期间如果别处已建表，请用户重新核对，不按过期的空库预览继续。
    if (parent && (await list()).length) fail('changed');
    await beforeCreate?.(parent);
    const file = await post(drive + '/files?fields=' + fileFields, {
      name: 'PageLodge - Chrome Extension Bookmarks',
      description: 'Bookmark sync data for the PageLodge Chrome extension. Manage bookmarks in PageLodge.',
      ...(parent && { parents: [parent] }),
      mimeType, appProperties: { pageLodge: marker, version: '1', attempt }
    });
    if (!validFile(file, marker) || file.appProperties.attempt !== attempt) fail('unsafe');
    if (parent && !hasParent(file, parent)) fail('folder');
    return file;
  }

  const inspect = id => send(sheets + id + '?fields=spreadsheetId,sheets(properties(sheetId,title),protectedRanges(range,warningOnly,unprotectedRanges))');

  async function initialize(file, parent) {
    if (!interactive) fail('unsafe');
    const verified = await verifyFile(file);
    if (parent && !hasParent(verified, parent)) fail('folder');
    const info = await inspect(file.id);
    if (hasLog(info, file.id)) return;
    if (info.sheets.length !== 1 || info.sheets.some(s =>
      s.properties?.sheetId === logSheet.sheetId || s.properties?.title === logSheet.title)) fail('unsafe');
    const batch = prepareSheet(header, singleLine);
    const receipt = await post(sheets + file.id + ':batchUpdate', batch);
    if (receipt?.spreadsheetId !== file.id || receipt.replies?.length !== batch.requests.length) fail('unsafe');
  }

  async function openLog(file, recordWrite) {
    await verifyFile(file);
    if (!hasLog(await inspect(file.id), file.id)) fail('unsafe');
    const endpoint = logEndpoint(file.id);
    return async (url, options) => {
      if (url === endpoint + readSuffix && options.method === 'GET') return send(url, options);
      if (url !== endpoint + appendSuffix || options.method !== 'POST') fail('unsafe');
      await verifyFile(file);
      check();
      const rejected = await recordWrite?.();
      try {
        return await send(url, options);
      } catch (error) {
        // 只撤回本次 POST 明确收到 401 的意图。回执丢失或后续 GET 失败仍保留待核对操作。
        if (error.code === 'authorization') await rejected?.();
        throw error;
      }
    };
  }

  return { accountId: user.permissionId, account: user.displayName, list, create, initialize, openLog };
}

export const logEndpoint = id => sheets + id + '/values/Operations!A%3AD';
export const readSuffix = '?majorDimension=ROWS&valueRenderOption=FORMULA';
export const appendSuffix = ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS';
