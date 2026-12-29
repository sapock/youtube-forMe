// 실행: node test/screen.js  (Playwright 필요. 부모가 쓰는 화면의 흐름을 확인합니다)
const assert = require('assert'), open = require('./fake');
(async () => {
  const { b, p, errs, seen, idle, noScroll, ended, frame, playing, shot } = await open();
  const count0 = () => p.locator('#next .video').count();
  const chip = n => p.click(`#chips button:has-text("${n}") >> nth=0`);

  // 처음 열기: 한 번 실패해도 다시 시도해서 모두 받음
  await p.goto('https://app.test/'); await p.evaluate(() => { localStorage.fail = '{"once":1}'; indexedDB.deleteDatabase('our-youtube'); });
  await p.reload(); await p.waitForFunction(() => /영상 \d+개/.test(document.getElementById('status').textContent)); await idle();
  assert.equal(await p.textContent('#status'), '영상 114개 · 쇼츠 제외');
  assert.ok(await p.isHidden('#notice'));
  assert.equal(await p.evaluate(() => calls.filter(x => x === 'getUploads').length), 3, '10개씩 2번 + 재시도 1번');
  assert.equal(await p.locator('#list .video').count(), 60);
  assert.match(await p.textContent('#list .video >> nth=0'), /생방송.*<b>영상/, '최신순, 제목은 글자 그대로');
  await noScroll(); await shot('list');
  await p.click('#more'); assert.equal(await p.locator('#list .video').count(), 114); assert.ok(await p.isHidden('#more'));

  // 필터와 검색
  await chip('채널 0'); assert.equal(await p.locator('#list .video').count(), 4);
  await p.fill('#search', 'short'); assert.equal(await p.locator('#list .video').count(), 0); assert.ok(await p.isVisible('#empty'));
  await p.fill('#search', '');

  // 재생: 끝남 신호가 있어도 없어도 플레이어를 치우고, 아래 목록은 남음
  for (const n of ['nosignal', '아주 긴']) {
    await p.click(`#list .video:has-text("${n}")`);
    await playing(); await noScroll();
    assert.equal(seen.referer, 'https://app.test/');
    if (n !== 'nosignal') await shot('player');
    assert.equal(await count0(), 40);
    await ended(); await p.waitForSelector('#end'); assert.equal(await p.locator('iframe').count(), 0);
    if (n === 'nosignal') { await p.click('text=다시 보기'); await playing(); assert.equal(await p.locator('#end').count(), 0); }
    await p.click('#btnClose'); assert.ok(await p.isHidden('#player'));
  }
  await p.click('#list .video:has-text("nosignal")'); await playing();
  await frame().evaluate(() => window.err());
  await p.waitForSelector('#playMsg:has-text("153")'); await p.keyboard.press('Escape'); assert.ok(await p.isHidden('#player'));
  await p.click('#list .video:has-text("blocked")'); assert.equal(await p.locator('iframe').count(), 0);
  assert.match(await p.getAttribute('#openYt', 'href'), /watch\?v=blocked$/); await p.click('#btnClose');

  // 다시 열기: 저장된 목록을 쓰고 서버를 부르지 않음
  await p.evaluate(() => { localStorage.fail = '{"channel":"UC3"}'; });
  await p.reload(); await p.waitForSelector('.video'); await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => calls.filter(x => x !== 'getSettings').length), 0);
  // 채널 하나 실패: 이전 영상을 남기고 알림
  await p.click('#btnRefresh'); await p.waitForSelector('#notice:has-text("채널 3")'); await idle();
  assert.equal(await p.textContent('#status'), '영상 114개 · 쇼츠 제외');
  // 구독 목록 실패: 저장된 목록 유지
  await p.evaluate(() => { fail.subs = 1; });
  await p.click('#btnRefresh'); await p.waitForSelector('#notice:has-text("한도 초과")'); assert.equal(await p.locator('#list .video').count(), 60);

  // 3단계: 아이용. 채널 0은 단어가 없어 모두 '확인 필요'(생방송 포함, 재생 불가는 제외)
  await p.evaluate(() => { fail.subs = 0; });
  await p.click('#btnRefresh'); await idle();
  const tab = n => p.click(`[data-tab=${n}]`), count = () => p.locator('#list .video').count(), box = () => p.locator('#channels .row', { hasText: '채널 0' });
  await tab('kids'); assert.equal(await count(), 0); assert.match(await p.textContent('#empty'), /채널을 허용/);
  assert.equal(await p.textContent('#askCount'), '99+');
  await tab('ask'); await chip('채널 0'); assert.equal(await count(), 3); await noScroll(); await shot('ask');
  await p.click('text=채널 허용 >> nth=0'); assert.equal(await count(), 0, '누르면 바로 반영');
  await tab('kids'); assert.equal(await count(), 3);
  await p.click('[aria-label*="nosignal"]:has-text("영상 숨기기")'); assert.equal(await count(), 2);
  await tab('manage'); assert.ok(await p.isHidden('#chips') && await p.isHidden('#search')); await noScroll();
  assert.match(await box().textContent(), /아이용 2 · 확인 필요 0 · 제외 3 \(.*숨긴 영상 1/);
  assert.match(await p.textContent('#hiddenList'), /nosignal/);
  // 다시 열어도 설정이 남음
  await p.waitForFunction(() => JSON.parse(localStorage.settings).hidden.length === 1);
  await p.reload(); await p.waitForSelector('.video'); await tab('manage'); assert.ok(await box().getByLabel('아이 허용').isChecked());
  await p.click('text=다시 보이기'); assert.match(await box().textContent(), /아이용 3/);
  // 단어를 고치는 중에는 덮어쓰지 않고, 저장하면 적용
  await p.fill('#goodWords', '영상, '); await box().getByLabel('아이 차단').check();
  assert.equal(await p.inputValue('#goodWords'), '영상, '); assert.equal(await p.evaluate(() => document.activeElement.dataset.key), 'UC0 block');
  await p.click('text=단어 저장'); await tab('kids'); await chip('모든 채널'); assert.equal(await p.textContent('#status'), '영상 110개 · 자동 판정은 틀릴 수 있습니다');
  await tab('manage'); await p.check('#onlyAllowed'); await tab('kids'); assert.equal(await count(), 0);
  await tab('manage'); await p.uncheck('#onlyAllowed'); await p.click('text=처음 단어로'); assert.match(await p.inputValue('#goodWords'), /핑크퐁/);
  await p.evaluate(() => scrollTo(0, 0)); await shot('manage', true);
  // 아동용 표시가 없는 채널: 아이 허용으로는 안 나오고 안내가 나옴, 모두 허용이면 나옴(연령 제한은 계속 제외)
  await p.evaluate(() => { localStorage.grown = 1; }); await p.click('#btnRefresh'); await idle();
  const g = p.locator('#channels .row', { has: p.getByText('채널 2', { exact: true }) });
  await g.getByLabel('아이 허용').check(); assert.match(await g.textContent(), /아이용 0 .*아동용 표시 없음 1/); assert.ok(await g.locator('.hint').isVisible());
  await p.evaluate(() => scrollTo(0, 0)); await noScroll(); await shot('hint');
  await g.getByLabel('모두 허용').check(); assert.match(await g.textContent(), /아이용 1 · 확인 필요 0 · 제외 1 \(연령 제한 1\)/); assert.equal(await g.locator('.hint').count(), 0);
  await tab('kids'); await p.waitForSelector('#list .video:has-text("grown")'); assert.match(await p.textContent('#list'), /모두 허용한 채널/); await tab('manage');
  // 저장 실패: 되돌리고 알림
  await p.waitForTimeout(300); await p.evaluate(() => { fail.save = 1; });
  await box().getByLabel('아이 허용').check(); await p.waitForSelector('#notice:has-text("되돌렸습니다")');
  assert.ok(await box().getByLabel('아이 차단').isChecked());
  // 설정을 한 번도 못 받았으면 아이용을 보여주지 않음
  await p.evaluate(() => { localStorage.fail = '{"settings":1}'; indexedDB.deleteDatabase('our-youtube'); });
  await p.reload(); await p.waitForSelector('.video'); await p.waitForSelector('#notice:has-text("부모 설정")');
  await tab('kids'); assert.equal(await count(), 0); assert.match(await p.textContent('#empty'), /불러오지 못했습니다/);
  await tab('all');

  await p.setViewportSize({ width: 1280, height: 800 }); await p.emulateMedia({ colorScheme: 'dark' }); await noScroll(); await shot('wide');
  assert.deepEqual(errs, []); await b.close(); console.log('화면 확인 통과');
})().catch(e => { console.error(e); process.exit(1); });
