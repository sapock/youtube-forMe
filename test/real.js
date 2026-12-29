// 실행: node test/real.js  (인터넷 필요. 아이 모드에서 진짜 유튜브가 재생되고 링크가 막히는지 확인합니다)
const assert = require('assert'), open = require('./fake');
(async () => {
  const { b, c, p, idle, frame, shot } = await open({ real: true, viewport: { width: 1280, height: 800 } });
  await p.goto('https://app.test/'); await p.evaluate(() => { localStorage.settings = '{"channels":{"UC0":"allow","UC1":"block"},"hidden":[],"words":null,"onlyAllowed":false}'; });
  await p.reload(); await idle(); await p.click('[data-tab=kids]'); await p.click('#btnKid'); await p.click('.video');
  let t = 0;
  for (let i = 0; i < 80 && t < 2; i++) { await p.waitForTimeout(250); t = await frame()?.evaluate(() => { const v = document.querySelector('video'); if (v && v.paused) { v.muted = true; v.play(); } return v ? v.currentTime : 0; }).catch(() => 0) || 0; }
  assert.ok(t >= 2, '재생됨'); await shot('real');
  const n = await frame().evaluate(() => { const a = [...document.querySelectorAll('a[target=_blank]')]; a.forEach(x => x.click()); return a.length; });
  assert.ok(n > 0, '시험할 링크가 있음'); await p.waitForTimeout(1500);
  assert.equal(c.pages().length, 1, '새 창 막힘'); assert.equal(p.url(), 'https://app.test/');
  // 끝까지 가면 진짜 신호로 플레이어를 치움
  await frame().evaluate(() => { const v = document.querySelector('video'); v.currentTime = v.duration - 1; v.play(); });
  await p.waitForSelector('#end', { timeout: 15000 }); assert.equal(await p.locator('iframe').count(), 0);
  await b.close(); console.log('진짜 유튜브 확인 통과 (링크 ' + n + '개 막음)');
})().catch(e => { console.error(e); process.exit(1); });
