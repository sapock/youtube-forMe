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
  assert.equal(await p.locator('#list .video').count(), 3, '부모가 쓰던 검색어와 상관없이 아이용 전부');
  await sealed('시작'); await noScroll(); await shot('kid-tablet');
  assert.equal(await p.locator('a:visible').count(), 0, '링크 없음');

  // 재생: 링크 막기, 오류 문구, 끝나면 닫힘
  await p.click('#list .video:has-text("nosignal")'); await playing(); await sealed('재생');
  const sandbox = await p.getAttribute('iframe', 'sandbox');
  assert.ok(sandbox.includes('allow-scripts') && !/popups|top-navigation/.test(sandbox));
  await frame().evaluate(() => window.open('https://www.youtube.com/')); assert.equal(c.pages().length, 1, '새 창 막힘');
  await frame().evaluate(() => window.err()); await p.waitForSelector('#playMsg:has-text("다른 영상")');
  assert.ok(!(await p.textContent('#playMsg')).includes('유튜브'));
  await shot('kid-play'); await noScroll();
  assert.ok(await p.evaluate(() => { const r = document.querySelector('#next .video').getBoundingClientRect(); return r.bottom <= innerHeight; }), '태블릿에서 내리지 않아도 아래 목록이 보임');

  // 아래 목록: 허용한 채널의 다른 영상만. 골라도 아이 모드 그대로이고 링크가 막힘
  const next = p.locator('#next .video'), titles = async () => (await next.allTextContents()).join('|');
  assert.equal(await next.count(), 2); assert.ok(!(await titles()).includes('nosignal'));
  await ended(); await p.waitForSelector('#end'); await sealed('끝남'); assert.equal(await p.locator('iframe').count(), 0); await shot('kid-end');
  await p.click('#next .video:has-text("아주 긴")'); await playing(); await sealed('이어 보기');
  assert.ok((await p.getAttribute('iframe', 'src')).includes('/embed/signal?')); assert.equal(await p.getAttribute('iframe', 'sandbox'), sandbox);
  assert.match(await titles(), /nosignal/); assert.equal(await p.locator('iframe').count(), 1); assert.ok(await p.isHidden('#playMsg'), '앞 영상의 오류 글이 남지 않음');
  await p.click('#btnClose'); assert.ok(await p.isHidden('#player')); assert.match(await p.evaluate(() => document.activeElement.textContent), /nosignal/, '처음 누른 자리로');

  // 플레이어 안에서 다른 영상으로 바뀌면 닫힘 (같은 영상이면 그대로)
  await p.click('#list .video:has-text("nosignal")'); await playing();
  await frame().evaluate(() => window.swap('nosignal')); await p.waitForTimeout(100); assert.ok(await p.isVisible('#player'));
  await frame().evaluate(() => window.swap('other')); await p.waitForSelector('#player', { state: 'hidden' });

  // 다시 열어도 아이 모드. 처음 그려질 때부터 부모 화면이 보이지 않음
  await c.addInitScript(() => { window.leak = 0; const look = () => { const h = document.querySelector('header'); if (h && getComputedStyle(h).visibility === 'visible' && h.offsetHeight) window.leak++; requestAnimationFrame(look); }; look(); });
  await p.evaluate(() => { localStorage.fail = '{"subs":1,"settings":1}'; });
  await p.reload(); await p.waitForSelector('.video'); await p.waitForTimeout(300); await sealed('다시 열기');
  assert.equal(await p.evaluate(() => window.leak), 0, '부모 화면이 비치지 않음'); assert.equal(await p.locator('#list .video').count(), 3);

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
  // 허용한 채널이 없으면 자동 판정을 통과한 영상으로 채움. 휴대폰에서는 목록을 내려도 영상이 위에 남음
  await p.evaluate(() => { localStorage.fail = '{}'; localStorage.settings = '{"channels":{},"hidden":[],"words":{"bad":[],"good":["영상"]},"onlyAllowed":false}'; });
  await p.reload(); await p.waitForFunction(() => document.querySelectorAll('#list .video').length > 3);
  // 순서: 섞여 있고, 새로고침을 누르면 바뀌고, 뒤에서 새로 받거나 재생해도 그대로. 다시 열면 바뀜
  const order = async () => (await p.locator('#list .title').allTextContents()).join('|'), o1 = await order();
  await p.waitForFunction(() => !document.getElementById('btnRefresh').disabled); assert.equal(await order(), o1, '새로 받아도 순서 유지');
  await p.click('#btnShuffle'); const o2 = await order(); assert.notEqual(o2, o1); await sealed('새로고침');
  await p.click('#list .video >> nth=0'); await playing(); await p.click('#btnClose'); assert.equal(await order(), o2, '재생하고 와도 유지');
  await p.reload(); await p.waitForFunction(() => document.querySelectorAll('#list .video').length > 3); assert.notEqual(await order(), o2, '다시 열면 바뀜');
  await p.click('#list .video >> nth=0'); await playing(); assert.equal(await next.count(), 40); await noScroll();
  await p.evaluate(() => { document.getElementById('player').scrollTop = 500; }); await shot('kid-phone-play');
  assert.ok(await p.evaluate(() => { const r = document.getElementById('frame').getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight / 2; }));
  for (const [w, h] of [[844, 390], [600, 960]]) { await p.setViewportSize({ width: w, height: h }); await noScroll(); await shot('kid-play-' + w); }
  assert.ok(await p.evaluate(() => { const v = document.querySelectorAll('#next .video'); return v[39].getBoundingClientRect().top > v[0].getBoundingClientRect().top; }), '세로 태블릿은 여러 줄');
  assert.deepEqual(errs, []); await b.close(); console.log('아이 모드 확인 통과');
})().catch(e => { console.error(e); process.exit(1); });
