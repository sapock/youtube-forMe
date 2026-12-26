// 실행: node test/screen.js  (Playwright 필요. 서버와 유튜브를 가짜로 바꿔 화면 흐름을 확인합니다)
const { chromium } = require('playwright'), assert = require('assert'), fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'Index.html'), 'utf8');
const fakePlayer = `<script>addEventListener('message',e=>{const d=JSON.parse(e.data),s=m=>e.source.postMessage(JSON.stringify(m),'*');
if(d.event==='listening')s({event:'initialDelivery',info:{}});
if(d.func==='addEventListener'&&d.args[0]==='onStateChange')s({event:'onStateChange',info:1});
if(d.func==='seekTo')s({event:'onStateChange',info:0});});</script>`;
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let embedReq;
  await p.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith('https://app.test')) return r.fulfill({ contentType: 'text/html', body: html });
    if (u.includes('/embed/')) { embedReq = r.request(); return r.fulfill({ contentType: 'text/html', body: fakePlayer }); }
    return r.abort();
  });
  await p.addInitScript(() => {
    const v = (id, o) => Object.assign({ id, title: '<b>제목</b> ' + id + '긴제목'.repeat(20), channel: '채널', sec: 100, w: 1280, h: 720, tag: false, kids: false, embed: true }, o);
    const api = {
      getSubscriptions: () => ({ me: '나', total: 12, channels: Array.from({ length: 12 }, (_, i) => ({ id: 'UC' + i, name: i === 11 ? '핑크퐁' : '채널' + i })) }),
      checkChannels: ids => { (window.calls = window.calls || []).push(ids); return {
        channels: ids.map((id, i) => ({ id, error: i === 1 ? '실패 예시' : '', shorts: i ? [] : ['s1'], longs: i ? [] : ['k1'] })),
        videos: [v('s1', { w: 405 }), v('k1', { kids: true }), v('n1')] }; }
    };
    const runner = (ok, bad) => new Proxy({}, { get: (_, k) => k === 'withSuccessHandler' ? f => runner(f, bad) : k === 'withFailureHandler' ? f => runner(ok, f)
      : (...a) => setTimeout(() => { try { ok(api[k](...a)); } catch (e) { bad(e); } }, 10) });
    window.google = { script: { run: runner() } };
  });
  await p.goto('https://app.test/');
  const noScroll = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 스크롤 없음');
  await p.click('#btnSubs'); await p.waitForSelector('#btnCheck:enabled');
  await p.click('#btnCheck'); await p.waitForSelector('.video');
  assert.equal((await p.evaluate(() => calls[0]))[0], 'UC11', '어린이 채널 먼저');
  await p.waitForSelector('#btnCheck:enabled');
  await p.click('#btnCheck'); await p.waitForFunction(() => window.calls.length === 2 && document.getElementById('btnCheck').textContent === '채널 10개 확인');
  assert.ok(await p.isDisabled('#btnCheck'), '모두 확인하면 버튼 꺼짐');
  await noScroll(); await p.screenshot({ path: path.join(__dirname, 'main.png'), fullPage: true });
  await p.click('.video >> nth=0');
  await p.waitForFunction(() => document.getElementById('signal').textContent.includes('재생 신호'));
  assert.equal(await embedReq.headerValue('referer'), 'https://app.test/');
  await noScroll(); await p.screenshot({ path: path.join(__dirname, 'player.png') });
  await p.click('#btnEnd'); await p.waitForFunction(() => !document.querySelector('iframe'));
  await p.click('text=잘 나옴');
  const rep = await p.inputValue('#report'); console.log(rep);
  assert.match(rep, /쇼츠로 판정: 1\/1/); assert.match(rep, /잘 나옴 \(연결 O, 재생 신호 O, 끝남 신호 O\)/);
  assert.ok(!rep.includes('제목') && !rep.includes('핑크퐁'), '개인 정보 없음');
  assert.deepEqual(errs, []); await b.close(); console.log('화면 확인 통과');
})().catch(e => { console.error(e); process.exit(1); });
