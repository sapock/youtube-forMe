// 화면 테스트에서 함께 쓰는 준비 코드
const { chromium } = require('playwright'), assert = require('assert'), fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'Index.html'), 'utf8');
// 'nosignal' 영상은 끝남 신호 없이 재생 위치만 알려줍니다
const fakePlayer = `<script>addEventListener('message',e=>{const d=JSON.parse(e.data),s=m=>e.source.postMessage(JSON.stringify(m),'*');
if(d.event==='listening')s({event:'initialDelivery',info:{duration:300,currentTime:0}});
if(d.func==='addEventListener'&&d.args[0]==='onStateChange'){s({event:'onStateChange',info:1});
window.end=()=>location.href.includes('nosignal')?s({event:'infoDelivery',info:{currentTime:299.9}}):s({event:'onStateChange',info:0});
window.swap=id=>s({event:'infoDelivery',info:{videoData:{video_id:id}}});
window.err=()=>s({event:'onError',info:153});}});</script>`;
// 가짜 서버와 가짜 유튜브를 붙인 화면을 엽니다. real: true면 재생만 진짜 유튜브로 합니다
module.exports = async (opts = {}) => {
  const b = await chromium.launch(), c = await b.newContext({ viewport: opts.viewport || { width: 390, height: 844 } }), p = await c.newPage();
  p.setDefaultTimeout(8000);
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const seen = {};
  await c.route('**/*', async r => {
    const u = r.request().url();
    if (u.startsWith('https://app.test')) return r.fulfill({ contentType: 'text/html', body: html });
    if (u.includes('yt3.test')) return r.abort();
    if (opts.real) return r.continue();
    if (u.includes('/embed/')) { seen.referer = await r.request().headerValue('referer'); return r.fulfill({ contentType: 'text/html', body: fakePlayer }); }
    if (u.includes('ytimg')) return r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#7aa5d8"/></svg>' });
    return r.abort();
  });
  await c.addInitScript(real => {
    window.calls = []; window.fail = JSON.parse(localStorage.fail || '{}');
    const v = (id, days, o) => Object.assign({ id, title: '<b>영상</b> ' + id, at: new Date(Date.now() - days * 864e5).toISOString(), sec: 300, w: 1280, h: 720, tag: false, live: 'none', kids: true, adult: false, embed: true }, o);
    const special = real ? [v('aqz-KE-bpKQ', 0.1, { sec: 635 })] : [v('nosignal', 0.1), v('signal', 0.2, { title: '아주 긴 제목 '.repeat(12) }), v('blocked', 0.3, { embed: false }), v('SHORT', 0, { w: 405, sec: 40 }), v('LIVE', 0.05, { sec: 0, live: 'live' })];
    // 서버 설정은 localStorage에 두어 새로고침해도 남게 합니다
    const getS = () => JSON.parse(localStorage.settings || '{"channels":{},"hidden":[],"words":null,"onlyAllowed":false}');
    const api = {
      getSettings: () => { if (fail.settings) throw new Error('설정 오류'); return getS(); },
      changeSettings: c => { if (fail.save) throw new Error('저장 오류'); const s = applyChange(getS(), c); localStorage.settings = JSON.stringify(s); return s; },
      getSubscriptions: () => { if (fail.subs) throw new Error('한도 초과'); return Array.from({ length: 12 }, (_, i) => ({ id: 'UC' + i, name: '채널 ' + i, pic: i % 2 ? 'https://yt3.test/' + i : '' })); },
      getUploads: ids => { if (fail.once) { fail.once = 0; throw new Error('잠깐 오류'); }
        return ids.map(id => id === fail.channel ? { id, error: '오류', videos: [] } : { id, error: '', videos: id === 'UC0' ? special : id === 'UC2' && localStorage.grown ? [v('grown', 0.4, { kids: false }), v('grown2', 0.5, { kids: false, adult: true })] : Array.from({ length: 10 }, (_, i) => v(id + '-' + i, i + 1)) }); }
    };
    const runner = (ok, bad) => new Proxy({}, { get: (_, k) => k === 'withSuccessHandler' ? f => runner(f, bad) : k === 'withFailureHandler' ? f => runner(ok, f)
      : (...a) => setTimeout(() => { calls.push(k); let r; try { r = api[k](...a); } catch (e) { return bad(e); } ok(r); }, 10) });
    window.google = { script: { run: runner() } };
  }, opts.real);
  const idle = () => p.waitForSelector('#btnRefresh:enabled');
  const noScroll = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 스크롤 없음');
  const ended = () => p.frames().find(f => f.url().includes('/embed/')).evaluate(() => window.end());

  const frame = () => p.frames().find(f => f.url().includes('/embed/'));
  const playing = () => p.waitForFunction(() => document.querySelector('iframe')).then(async () => { while (!await frame()?.evaluate(() => !!window.end).catch(() => 0)) await p.waitForTimeout(30); });
  return { b, c, p, errs, seen, idle, noScroll, ended, frame, playing, shot: (n, full) => p.screenshot({ path: path.join(__dirname, n + '.png'), fullPage: !!full }) };
};
