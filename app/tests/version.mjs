// 以本机交付日为准。Chrome 显示和更新共用同一个版本号，各段均不补零。
import { readFile, writeFile } from 'node:fs/promises';

function dateParts(day) {
  return [day.getFullYear() - 2000, day.getMonth() + 1, day.getDate()];
}

export function versionFields(version) {
  const parts = version.split('.').map(Number);
  const [year, month, day, serial] = parts;
  if (parts.length !== 4 || parts.join('.') !== version ||
      !parts.every(Number.isInteger) || year < 0 || year > 99 || serial < 1 || serial > 65535 ||
      dateParts(new Date(2000 + year, month - 1, day)).join('.') !== parts.slice(0, 3).join('.')) {
    throw new Error('扩展版本号须使用有效的年、月、日和当天序号');
  }
  return { version };
}

export function nextVersion(current, today = new Date()) {
  const [year, month, day, last] = versionFields(current).version.split('.').map(Number);
  if (today < new Date(2000 + year, month - 1, day)) {
    throw new Error('交付日期早于现有版本，请检查系统日期');
  }
  const date = dateParts(today).join('.');
  const serial = current.startsWith(date + '.') ? last + 1 : 1;
  return versionFields(date + '.' + serial);
}

// 只有明确准备新版本时才更新源清单，构建和测试不递增版本号。
if (import.meta.main) {
  const path = new URL('../local/manifest.json', import.meta.url);
  const source = await readFile(path, 'utf8');
  const next = nextVersion(JSON.parse(source).version);
  await writeFile(path, source.replace(/("version"\s*:\s*")[^"]+"/, (_, key) => key + next.version + '"'));
  console.log('页栈扩展版本已更新为', next.version);
}
