// 独立联调包只识别测试标记，静默核对仅允许读取。
import { fail, openGoogle } from '../local/google-transport.mjs';
import { header, probeLog } from './sheets-log.mjs';

export { fail };

export async function authorize(options) {
  const { openLog, ...api } = await openGoogle(options, { marker: 'pagelodge-probe', header });
  async function log(file, state, pending, verify, recordWrite) {
    if (state.accountId !== api.accountId || state.spreadsheetId !== file.id) fail('changed');
    const send = await openLog(file, recordWrite);
    const run = async (url, options) => Response.json(await send(url, options));
    try {
      const result = await probeLog(run, state, pending, false, verify);
      if (!options.current()) fail('changed');
      return result;
    } catch (error) {
      if (error.code) throw error;
      fail('unsafe');
    }
  }
  return { ...api, log };
}
