// 실행: node test/kid.js  (Playwright 필요. 아이 모드에서 나갈 길이 없는지 확인합니다)
const assert = require('assert'), open = require('./fake');
(async () => {
  const { b, c, p, errs, idle, noScroll, ended, frame, playing, shot } = await open({ viewport: { width: 1280, height: 800 } });
  await p.goto('https://app.test/');
  await p.evaluate(() => { localStorage.settings = '{"channels":{"UC0":"allow","UC1":"block"},"hidden":[],"words":null,"onlyAllowed":false}'; });
  await p.reload(); await idle();
  await p.fill('#search', '없는 말'); await p.click('[data-tab=kids]'); await p.click('#btnKid');
  const parentUi = ['header', '#status', '#notice', '#kidStart', '#search', '#manage', '#chips', 'nav', '#openYt', '#playMeta', '#list .acts'];
  const sealed = async why => { for (const s of parentUi) assert.equal(await p.locator(s + ':visible').count(), 0, why + ': ' + s); };
  assert.equal(await p.locator('.video').count(), 3, '부모가 쓰던 검색어와 상관없이 아이용 전부');
  await sealed('시작'); await noScroll(); await shot('kid-tablet');
  assert.equal(await p.locator('a:visible').count(), 0, '링크 없음');

  // 재생: 링크 막기, 오류 문구, 끝나면 닫힘
  await p.click('.video:has-text("nosignal")'); await playing(); await sealed('재생');
  const sandbox = await p.getAttribute('iframe', 'sandbox');
  assert.ok(sandbox.includes('allow-scripts') && !/popups|top-navigation/.test(sandbox));
  await frame().evaluate(() => window.open('https://www.youtube.com/')); assert.equal(c.pages().length, 1, '새 창 막힘');
  await frame().evaluate(() => window.err()); await p.waitForSelector('#playMsg:has-text("다른 영상")');
  assert.ok(!(await p.textContent('#playMsg')).includes('유튜브'));
  await ended(); await p.waitForSelector('#player', { state: 'hidden' });

  // 플레이어 안에서 다른 영상으로 바뀌면 닫힘 (같은 영상이면 그대로)
  await p.click('.video:has-text("nosignal")'); await playing();
  await frame().evaluate(() => window.swap('nosignal')); await p.waitForTimeout(100); assert.ok(await p.isVisible('#player'));
  await frame().evaluate(() => window.swap('other')); await p.waitForSelector('#player', { state: 'hidden' });

  // 다시 열어도 아이 모드. 처음 그려질 때부터 부모 화면이 보이지 않음
  await c.addInitScript(() => { window.leak = 0; const look = () => { const h = document.querySelector('header'); if (h && getComputedStyle(h).visibility === 'visible' && h.offsetHeight) window.leak++; requestAnimationFrame(look); }; look(); });
  await p.evaluate(() => { localStorage.fail = '{"subs":1,"settings":1}'; });
  await p.reload(); await p.waitForSelector('.video'); await p.waitForTimeout(300); await sealed('다시 열기');
  assert.equal(await p.evaluate(() => window.leak), 0, '부모 화면이 비치지 않음'); assert.equal(await p.locator('.video').count(), 3);

  // 나가기: 틀리면 문제가 바뀌고, 맞히면 끝
  await p.click('#btnLock'); const q1 = await p.textContent('#question'); await shot('gate');
  for (const bad of ['', '1', 'abc']) { await p.fill('#answer', bad); await p.press('#answer', 'Enter'); await sealed('틀린 답'); }
  assert.notEqual(await p.textContent('#question'), q1);
  await p.keyboard.press('Escape'); assert.ok(await p.isHidden('#gate')); await sealed('취소');
  await p.click('#btnLock'); const [x, y] = (await p.textContent('#question')).match(/\d+/g).map(Number);
  await p.fill('#answer', String(x * y)); await p.click('#gate button.red');
  assert.ok(await p.isVisible('header')); assert.equal(await p.locator('body.kid').count(), 0);
  await p.waitForTimeout(100); await p.reload(); await p.waitForSelector('.video'); assert.ok(await p.isVisible('header'), '끝낸 것도 저장됨');

  await p.click('[data-tab=kids]'); await p.click('#btnKid'); await p.setViewportSize({ width: 390, height: 844 }); await noScroll();
  await p.emulateMedia({ colorScheme: 'dark' }); await shot('kid-phone');
  assert.deepEqual(errs, []); await b.close(); console.log('아이 모드 확인 통과');
})().catch(e => { console.error(e); process.exit(1); });
