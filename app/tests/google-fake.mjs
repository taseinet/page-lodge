// 仅模拟联调所需的请求。可保存的状态只有虚构文件，授权和请求记录不随文件保存。
import { scope } from './google-config.mjs';

const drive = 'https://www.googleapis.com/drive/v3';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const metadata = ({ sheets, rows, ...file }) => file;
const failure = status => new Response(null, { status });

// 模拟一次批量初始化。所有步骤通过才一起生效，不能重建已有工作表或覆盖原内容。
function initialize(file, requests) {
  const copy = structuredClone(file.sheets);
  const properties = requests[0]?.addSheet?.properties;
  const cells = requests[1]?.updateCells;
  const protection = requests[2]?.addProtectedRange?.protectedRange;
  const singleLine = file.appProperties.pageLodge === 'pagelodge-sync-v1';
  if (requests.length !== (singleLine ? 5 : 3) || !properties || file.rows.length ||
      copy.some(s => s.properties.sheetId === properties.sheetId || s.properties.title === properties.title) ||
      cells?.start?.sheetId !== properties.sheetId || protection?.range?.sheetId !== properties.sheetId) {
    return failure(400);
  }
  const header = cells.rows[0].values.map(cell => cell.userEnteredValue.stringValue);
  if (singleLine && (requests[3].repeatCell?.range?.sheetId !== properties.sheetId ||
      requests[4].updateDimensionProperties?.range?.sheetId !== properties.sheetId)) return failure(400);
  const protectedRange = { protectedRangeId: 1, ...protection };
  copy.splice(properties.index ?? copy.length, 0, { properties, protectedRanges: [protectedRange] });
  file.sheets = copy;
  file.rows.push(header);
  return Response.json({
    spreadsheetId: file.id, replies: [{ addSheet: { properties } }, {}, { addProtectedRange: { protectedRange } },
      ...requests.slice(3).map(() => ({}))]
  });
}

export function fakeGoogle(state = {}) {
  const files = state.files ??= [];
  const folders = state.folders ??= [];
  const calls = [];
  const identity = {
    async getAuthToken() { return { token: 'offline-test', grantedScopes: [scope] }; },
    async removeCachedAuthToken() {}
  };

  async function request(url, options = {}) {
    const method = options.method ?? 'GET';
    const body = options.body && JSON.parse(options.body);
    const { origin, pathname, searchParams } = new URL(url);
    const path = origin + decodeURIComponent(pathname);
    calls.push({ url: String(url), method, body: structuredClone(body) });
    if (method === 'GET' && path === drive + '/about') {
      return Response.json({ user: { permissionId: 'userA', displayName: '测试用户' } });
    }
    if (method === 'GET' && path === drive + '/files') {
      const query = searchParams.get('q') ?? '';
      const marker = query.match(/key='pageLodge' and value='([^']+)'/)?.[1];
      const visible = [...files, ...folders].filter(f => (!marker || f.appProperties?.pageLodge === marker) &&
        (!query.includes("'root' in parents") || f.parents?.includes('root')));
      return Response.json({ files: visible.map(metadata), incompleteSearch: false });
    }
    if (method === 'POST' && path === drive + '/files') {
      const { name, description, mimeType, appProperties, parents = ['root'] } = body;
      if (!Array.isArray(parents) || parents.length !== 1) return failure(400);
      const parent = folders.find(f => f.id === parents[0]);
      if (parents[0] !== 'root' && (!parent || parent.trashed)) return failure(404);
      if (parent && !parent.capabilities.canAddChildren) return failure(403);
      const file = {
        id: crypto.randomUUID(), name, mimeType, appProperties, parents, ownedByMe: true,
        shared: parent?.shared ?? false, trashed: false, capabilities: { canEdit: true }
      };
      if (mimeType === 'application/vnd.google-apps.folder') {
        file.capabilities.canAddChildren = true;
        folders.push(file);
      } else {
        file.description = description;
        file.sheets = [{ properties: { sheetId: 0, title: 'Sheet1' } }];
        file.rows = [];
        files.push(file);
      }
      return Response.json(metadata(file));
    }
    const item = [...files, ...folders].find(f => path === drive + '/files/' + f.id);
    if (item && method === 'GET') return Response.json(metadata(item));
    if (!path.startsWith(sheets)) return failure(404);
    const spreadsheetId = path.slice(sheets.length).split(/[/:]/, 1)[0];
    const file = files.find(f => f.id === spreadsheetId);
    if (!file) return failure(404);
    const { rows } = file;
    const suffix = path.slice(sheets.length + spreadsheetId.length);
    if (!suffix && method === 'GET') return Response.json({ spreadsheetId, sheets: file.sheets });
    if (suffix === ':batchUpdate' && method === 'POST') return initialize(file, body.requests);
    const range = '/values/Operations!A:D';
    if (suffix === range && method === 'GET') {
      return Response.json({ range: 'Operations!A1:D1000', majorDimension: 'ROWS', values: rows });
    }
    if (suffix !== range + ':append' || method !== 'POST') return failure(404);
    if (searchParams.get('valueInputOption') !== 'RAW' || searchParams.get('insertDataOption') !== 'INSERT_ROWS'
        || body.majorDimension !== 'ROWS' || !rows.length) return failure(400);
    const end = rows.length;
    rows.push(...body.values);
    return Response.json({
      spreadsheetId, tableRange: `Operations!A1:D${end}`,
      updates: {
        spreadsheetId, updatedRange: `Operations!A${end + 1}:D${rows.length}`,
        updatedRows: body.values.length, updatedColumns: 4, updatedCells: body.values.length * 4
      }
    });
  }

  return { identity, request, files, folders, calls };
}
