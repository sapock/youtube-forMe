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
    const api = {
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
  assert.equal(await p.evaluate(() => calls.length), 0);
  // 채널 하나 실패: 이전 영상을 남기고 알림
  await p.click('#btnRefresh'); await p.waitForSelector('#notice:has-text("채널 3")'); await idle();
  assert.equal(await p.textContent('#status'), '영상 114개 · 쇼츠 제외');
  // 구독 목록 실패: 저장된 목록 유지
  await p.evaluate(() => { fail.subs = 1; });
  await p.click('#btnRefresh'); await p.waitForSelector('#notice:has-text("한도 초과")'); assert.equal(await p.locator('.video').count(), 60);

  await p.setViewportSize({ width: 1280, height: 800 }); await p.emulateMedia({ colorScheme: 'dark' }); await noScroll(); await shot(p, 'wide');
  assert.deepEqual(errs, []); await b.close(); console.log('화면 확인 통과');
})().catch(e => { console.error(e); process.exit(1); });
