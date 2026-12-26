// 실행: node --test test/judge.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ctx = vm.createContext({});
vm.runInContext(read('Code.gs'), ctx);
vm.runInContext(read('Index.html').match(/<script id="judge">([\s\S]*?)<\/script>/)[1], ctx);

test('영상 길이 읽기', () => {
  for (const [s, n] of [['PT1H2M3S', 3723], ['PT45S', 45], ['PT3M', 180], ['P1DT1S', 86401], ['P0D', 0], [undefined, 0]])
    assert.equal(ctx.parseDuration_(s), n, s);
});
test('쇼츠 판정', () => {
  const s = (sec, w, h, tag) => ctx.isShort({ sec, w, h, tag });
  assert.equal(s(180, 405, 720), true, '세로 3분');
  assert.equal(s(181, 405, 720), false, '세로지만 3분 초과');
  assert.equal(s(30, 720, 720), true, '정사각형');
  assert.equal(s(50, 1280, 720), false, '짧은 가로 동요는 남김');
  assert.equal(s(50, 1280, 720, true), false, '비율을 알면 태그보다 비율 우선');
  assert.equal(s(60, null, null), true, '비율 모름, 60초');
  assert.equal(s(61, null, null), false, '비율 모름, 61초');
  assert.equal(s(120, null, null, true), true, '비율 모름, 태그 있음');
  assert.equal(s(0, null, null), false, '생방송');
});
test('유튜브가 주지 않은 값은 null', () => {
  const v = ctx.slimVideo_({ id: 'a', snippet: { title: 't #Shorts', channelTitle: 'c' }, status: {}, player: { embedWidth: '405', embedHeight: '720' } });
  assert.deepEqual([v.kids, v.w, v.h, v.tag, v.embed], [null, 405, 720, true, true]);
});
test('채널 하나가 실패해도 나머지는 받음', () => {
  ctx.YouTube = {
    Channels: { list: () => ({ items: [{ id: 'UCa', contentDetails: { relatedPlaylists: { uploads: 'UUa' } } }] }) },
    PlaylistItems: { list: (p, o) => { if (o.playlistId === 'UUa') return { items: [{ contentDetails: { videoId: 'v1' } }] }; throw new Error('없음'); } },
    Videos: { list: (p, o) => { assert.equal(o.maxHeight, 720); return { items: [{ id: 'v1', snippet: { title: 't', channelTitle: 'c' } }] }; } }
  };
  const r = ctx.checkChannels(['UCa', 'UCb']);
  assert.equal(r.videos.length, 1);
  assert.equal(r.channels[0].error, '');
  assert.ok(r.channels[1].error);
});
