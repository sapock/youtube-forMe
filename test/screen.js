// 실행: node test/screen.js  (Playwright 필요. 서버와 유튜브를 가짜로 바꿔 화면 흐름을 확인합니다)
const { chromium } = require('playwright'), assert = require('assert'), fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'Index.html'), 'utf8');
// 'nosignal' 영상은 끝남 신호 없이 재생 위치만 알려줍니다
const fakePlayer = `<script>addEventListener('message',e=>{const d=JSON.parse(e.data),s=m=>e.source.postMessage(JSON.stringify(m),'*');
if(d.event==='listening')s({event:'initialDelivery',info:{duration:300,currentTime:0}});
if(d.func==='addEventListener'&&d.args[0]==='onStateChange'){s({event:'onStateChange',info:1});
window.end=()=>location.href.includes('nosignal')?s({event:'infoDelivery',info:{currentTime:299.9}}):s({event:'onStateChange',info:0});
window.err=()=>s({event:'onError',info:153});}});</script>`;
const shot = (p, n) => p.screenshot({ path: path.join(__dirname, n + '.png') });
(async () => {
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let referer;
  await c.route('**/*', async r => {
    const u = r.request().url();
    if (u.startsWith('https://app.test')) return r.fulfill({ contentType: 'text/html', body: html });
    if (u.includes('/embed/')) { referer = await r.request().headerValue('referer'); return r.fulfill({ contentType: 'text/html', body: fakePlayer }); }
    if (u.includes('ytimg')) return r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#7aa5d8"/></svg>' });
    return r.abort();
  });
  await c.addInitScript(() => {
    window.calls = []; window.fail = JSON.parse(localStorage.fail || '{}');
    const v = (id, days, o) => Object.assign({ id, title: '<b>영상</b> ' + id, at: new Date(Date.now() - days * 864e5).toISOString(), sec: 300, w: 1280, h: 720, tag: false, live: 'none', kids: true, adult: false, embed: true }, o);
    const special = [v('nosignal', 0.1), v('signal', 0.2, { title: '아주 긴 제목 '.repeat(12) }), v('blocked', 0.3, { embed: false }), v('SHORT', 0, { w: 405, sec: 40 }), v('LIVE', 0.05, { sec: 0, live: 'live' })];
    // 서버 설정은 localStorage에 두어 새로고침해도 남게 합니다
    const getS = () => JSON.parse(localStorage.settings || '{"channels":{},"hidden":[],"words":null,"onlyAllowed":false}');
    const api = {
      getSettings: () => { if (fail.settings) throw new Error('설정 오류'); return getS(); },
      changeSettings: c => { if (fail.save) throw new Error('저장 오류'); const s = applyChange(getS(), c); localStorage.settings = JSON.stringify(s); return s; },
      getSubscriptions: () => { if (fail.subs) throw new Error('한도 초과'); return Array.from({ length: 12 }, (_, i) => ({ id: 'UC' + i, name: '채널 ' + i })); },
      getUploads: ids => { if (fail.once) { fail.once = 0; throw new Error('잠깐 오류'); }
        return ids.map(id => id === fail.channel ? { id, error: '오류', videos: [] } : { id, error: '', videos: id === 'UC0' ? special : Array.from({ length: 10 }, (_, i) => v(id + '-' + i, i + 1)) }); }
    };
    const runner = (ok, bad) => new Proxy({}, { get: (_, k) => k === 'withSuccessHandler' ? f => runner(f, bad) : k === 'withFailureHandler' ? f => runner(ok, f)
      : (...a) => setTimeout(() => { calls.push(k); let r; try { r = api[k](...a); } catch (e) { return bad(e); } ok(r); }, 10) });
    window.google = { script: { run: runner() } };
  });
  const idle = () => p.waitForSelector('#btnRefresh:enabled');
  const noScroll = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 스크롤 없음');
  const ended = () => p.frames().find(f => f.url().includes('/embed/')).evaluate(() => window.end());

  // 처음 열기: 한 번 실패해도 다시 시도해서 모두 받음
  await p.goto('https://app.test/'); await p.evaluate(() => { localStorage.fail = '{"once":1}'; indexedDB.deleteDatabase('our-youtube'); });
  await p.reload(); await p.waitForFunction(() => /영상 \d+개/.test(document.getElementById('status').textContent)); await idle();
  assert.equal(await p.textContent('#status'), '영상 114개 · 쇼츠 제외');
  assert.ok(await p.isHidden('#notice'));
  assert.equal(await p.evaluate(() => calls.filter(x => x === 'getUploads').length), 3, '10개씩 2번 + 재시도 1번');
  assert.equal(await p.locator('.video').count(), 60);
  assert.match(await p.textContent('.video >> nth=0'), /생방송.*<b>영상/, '최신순, 제목은 글자 그대로');
  await noScroll(); await shot(p, 'list');
  await p.click('#more'); assert.equal(await p.locator('.video').count(), 114); assert.ok(await p.isHidden('#more'));

  // 필터와 검색
  await p.selectOption('#channel', 'UC0'); assert.equal(await p.locator('.video').count(), 4);
  await p.fill('#search', 'short'); assert.equal(await p.locator('.video').count(), 0); assert.ok(await p.isVisible('#empty'));
  await p.fill('#search', '');

  // 재생: 끝남 신호가 있어도 없어도 닫힘
  for (const n of ['nosignal', '아주 긴']) {
    await p.click(`.video:has-text("${n}")`);
    await p.waitForFunction(() => document.querySelector('iframe'));
    await p.waitForTimeout(900); await noScroll();
    assert.equal(referer, 'https://app.test/');
    if (n !== 'nosignal') await shot(p, 'player');
    await ended(); await p.waitForSelector('#player', { state: 'hidden' });
    assert.equal(await p.locator('iframe').count(), 0);
  }
  await p.click('.video:has-text("nosignal")'); await p.waitForTimeout(900);
  await p.frames().find(f => f.url().includes('/embed/')).evaluate(() => window.err());
  await p.waitForSelector('#playMsg:has-text("153")'); await p.keyboard.press('Escape'); assert.ok(await p.isHidden('#player'));
  await p.click('.video:has-text("blocked")'); assert.equal(await p.locator('iframe').count(), 0);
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
  await p.click('#btnRefresh'); await p.waitForSelector('#notice:has-text("한도 초과")'); assert.equal(await p.locator('.video').count(), 60);

  // 3단계: 아이용. 채널 0은 단어가 없어 모두 '확인 필요'(생방송 포함, 재생 불가는 제외)
  await p.evaluate(() => { fail.subs = 0; });
  await p.click('#btnRefresh'); await idle();
  const tab = n => p.click(`[data-tab=${n}]`), count = () => p.locator('.video').count(), box = () => p.locator('#channels .row', { hasText: '채널 0' });
  await tab('kids'); assert.equal(await count(), 0); assert.match(await p.textContent('#empty'), /채널을 허용/);
  assert.equal(await p.textContent('[data-tab=ask]'), '확인 필요 113');
  await tab('ask'); await p.selectOption('#channel', 'UC0'); assert.equal(await count(), 3); await noScroll(); await shot(p, 'ask');
  await p.click('text=채널 허용 >> nth=0'); assert.equal(await count(), 0, '누르면 바로 반영');
  await tab('kids'); assert.equal(await count(), 3);
  await p.click('[aria-label*="nosignal"]:has-text("영상 숨기기")'); assert.equal(await count(), 2);
  await tab('manage'); assert.ok(await p.isHidden('#tools')); await noScroll();
  assert.match(await box().textContent(), /아이용 2 · 확인 필요 0 · 제외 2/);
  assert.match(await p.textContent('#hiddenList'), /nosignal/);
  // 다시 열어도 설정이 남음
  await p.waitForFunction(() => JSON.parse(localStorage.settings).hidden.length === 1);
  await p.reload(); await p.waitForSelector('.video'); await tab('manage'); assert.ok(await box().getByLabel('아이 허용').isChecked());
  await p.click('text=다시 보이기'); assert.match(await box().textContent(), /아이용 3/);
  // 단어를 고치는 중에는 덮어쓰지 않고, 저장하면 적용
  await p.fill('#goodWords', '영상, '); await box().getByLabel('아이 차단').check();
  assert.equal(await p.inputValue('#goodWords'), '영상, '); assert.equal(await p.evaluate(() => document.activeElement.dataset.key), 'UC0 block');
  await p.click('text=단어 저장'); await tab('kids'); await p.selectOption('#channel', ''); assert.equal(await p.textContent('#status'), '영상 110개 · 자동 판정은 틀릴 수 있습니다');
  await tab('manage'); await p.check('#onlyAllowed'); await tab('kids'); assert.equal(await count(), 0);
  await tab('manage'); await p.uncheck('#onlyAllowed'); await p.click('text=처음 단어로'); assert.match(await p.inputValue('#goodWords'), /핑크퐁/);
  await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: path.join(__dirname, 'manage.png'), fullPage: true });
  // 저장 실패: 되돌리고 알림
  await p.waitForTimeout(300); await p.evaluate(() => { fail.save = 1; });
  await box().getByLabel('아이 허용').check(); await p.waitForSelector('#notice:has-text("되돌렸습니다")');
  assert.ok(await box().getByLabel('아이 차단').isChecked());
  // 설정을 한 번도 못 받았으면 아이용을 보여주지 않음
  await p.evaluate(() => { localStorage.fail = '{"settings":1}'; indexedDB.deleteDatabase('our-youtube'); });
  await p.reload(); await p.waitForSelector('.video'); await p.waitForSelector('#notice:has-text("부모 설정")');
  await tab('kids'); assert.equal(await count(), 0); assert.match(await p.textContent('#empty'), /불러오지 못했습니다/);
  await tab('all');

  await p.setViewportSize({ width: 1280, height: 800 }); await p.emulateMedia({ colorScheme: 'dark' }); await noScroll(); await shot(p, 'wide');
  assert.deepEqual(errs, []); await b.close(); console.log('화면 확인 통과');
})().catch(e => { console.error(e); process.exit(1); });
