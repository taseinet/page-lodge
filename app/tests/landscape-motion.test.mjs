import assert from 'node:assert/strict';
import { test } from 'node:test';
import { output } from './build.mjs';
import { openExtension } from './chrome.cjs';

// 只等动画启动和船层显隐，不依赖帧位置或循环时长。
async function waitMotion(page, mode, timeout = 1500) {
  await page.waitForFunction(expected => {
    const layer = document.querySelector('.scenery .breeze');
    const playing = layer?.getAnimations({ subtree: true }).some(a => a.playState === 'running');
    const boat = layer?.querySelector('.skiff use')?.getBBox().width > 0;
    if (expected === 'still') return !playing && !boat;
    return playing && boat === (expected === 'row');
  }, mode, { timeout });
}

test('水乡插画默认静态，三语切换动效、关闭再开启和重载均保留本机选择', async t => {
  const { page, context } = await openExtension(t, output);
  page.setDefaultTimeout(6000);
  const settings = page.locator('#tools [data-do=settings]');
  const dialog = page.locator('dialog');
  const scene = page.locator('.scenery');
  const landscape = dialog.locator('[name=landscape]');
  const option = value => dialog.locator(`input[type=radio][name=motion][value="${value}"]`);
  const saved = () => page.evaluate(() => localStorage.getItem('pagelodge.local.motion'));

  await page.setViewportSize({ width: 320, height: 640 });
  await settings.click();
  for (const [lang, labels] of [
    ['zh-CN', ['静态原画', '飞燕与水纹', '加上摇橹']],
    ['ja', ['静止画', 'ツバメと波紋', '舟も動かす']],
    ['en', ['Still', 'Birds & ripples', 'Add rowing']]
  ]) {
    await dialog.locator('[name=language]').selectOption(lang);
    await page.locator(`html[lang="${lang}"]`).waitFor();
    assert.ok(await option('still').isChecked());
    const choices = await dialog.locator('[name=motion]').evaluateAll(inputs =>
      inputs.map(input => [input.value, input.labels[0].innerText.trim()]));
    assert.deepEqual(choices, ['still', 'lake', 'row'].map((value, i) => [value, labels[i]]));
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), lang + ' 动效设置不横向溢出');
  }
  assert.equal(await scene.locator('.breeze').count(), 0);
  const requested = [];
  context.on('request', r => { if (r.url().includes('/lake-motion.')) requested.push(r.url()); });
  await page.reload();
  await settings.click();
  assert.equal(requested.length, 0, '静态模式不应加载动效资源');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const mode of ['lake', 'row']) {
    await option(mode).check();
    await waitMotion(page, mode);
    assert.equal(await saved(), mode);
  }
  await landscape.uncheck();
  await scene.waitFor({ state: 'hidden' });
  assert.equal(await dialog.locator('[name=motion]:visible').count(), 0);
  assert.equal(await saved(), 'row');
  await landscape.check();
  await scene.waitFor();
  assert.ok(await option('row').isChecked());
  await waitMotion(page, 'row', 6000);
  // 快进到桥洞和航程终点，不需要真的等待半分钟。
  const crossing = await page.locator('.skiff').evaluate(boat => {
    const route = boat.getAnimations()[0];
    const end = route.effect.getComputedTiming().endTime;
    const start = boat.getBoundingClientRect();
    const picture = boat.closest('.breeze').getBoundingClientRect();
    const effects = boat.getAnimations({ subtree: true });
    if (!effects.every(a => Number.isFinite(a.effect.getComputedTiming().endTime))) return { loops: true };
    route.currentTime = end * .73;
    const middle = boat.getBoundingClientRect();
    const x = (middle.x + middle.width * .55 - picture.x) * 1440 / picture.width;
    for (const animation of effects) animation.currentTime = end * 2;
    return {
      loops: false, inArch: x > 1002 && x < 1071,
      receding: middle.x > start.x && middle.width < start.width,
      clipped: getComputedStyle(boat.parentElement).clipPath !== 'none',
      hidden: getComputedStyle(boat).visibility === 'hidden',
      ongoing: ['.flock', '.glints'].every(selector =>
        document.querySelector(selector).getAnimations()[0].effect.getTiming().iterations === Infinity)
    };
  });
  assert.deepEqual(crossing, { loops: false, inArch: true, receding: true, clipped: true, hidden: true, ongoing: true });
  await dialog.locator('[name=theme][value=dark]').check();
  await page.keyboard.press('Escape');
  await page.locator('#query').fill('example');
  assert.equal(await scene.locator('.skiff').isVisible(), false, '切换外观或搜索不会重放行船');
  assert.ok(requested.some(url => url.endsWith('/lake-motion.js')));
  assert.ok(requested.some(url => url.endsWith('/lake-motion.css')));

  await page.reload({ waitUntil: 'domcontentloaded' });
  await settings.waitFor();
  assert.equal(await scene.locator('.breeze').count(), 0, '重载先显示静态横幅');
  await waitMotion(page, 'row', 6000);
  await page.locator('#query').click();
  assert.ok(await page.locator('#query').evaluate(el => document.activeElement === el));
  await settings.click();
  assert.ok(await option('row').isChecked());
  // 同一配置中的另一页切换档位，已打开的设置和横幅都要更新。
  const other = await context.newPage();
  await other.goto(page.url());
  await other.locator('[data-do=settings]').click();
  await other.locator('[name=motion][value=lake]').check();
  await page.bringToFront();
  await waitMotion(page, 'lake');
  assert.ok(await option('lake').isChecked());
  await option('still').check();
  await waitMotion(page, 'still');
  assert.equal((await saved()) ?? 'still', 'still');
});
