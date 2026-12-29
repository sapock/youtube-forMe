// 실행: node --test test/judge.test.js
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ctx = vm.createContext({});
vm.runInContext(read('Code.gs'), ctx);
vm.runInContext(read('Index.html').match(/<script id="judge">([\s\S]*?)<\/script>/)[1], ctx);
const plain = x => JSON.parse(JSON.stringify(x));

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
test('보일 영상 고르기', () => {
  const v = (id, at, o) => ({ id, title: id, at, sec: 300, w: 1280, h: 720, live: 'none', ...o });
  const data = {
    channels: [{ id: 'A', name: '가' }, { id: 'B', name: '나' }],
    videos: {
      A: [v('Song', '2026-01-02T00:00:00Z'), v('short', '2026-01-09T00:00:00Z', { sec: 30, w: 405 })],
      B: [v('new', '2026-01-03T00:00:00Z'), v('soon', '2026-01-09T00:00:00Z', { sec: 0, live: 'upcoming' })],
      X: [v('구독 취소한 채널', '2026-01-08T00:00:00Z')]
    }
  };
  const ids = (c, q) => plain(ctx.pickVideos(data, c, q).map(x => x.v.id));
  assert.deepEqual(ids('', ''), ['new', 'Song'], '최신순, 쇼츠·예정·구독 안 한 채널 제외');
  assert.deepEqual(ids('A', ''), ['Song']);
  assert.deepEqual(ids('', ' sOnG '), ['Song']);
});
test('길이와 날짜 글자', () => {
  assert.equal(ctx.lengthText(65), '1:05');
  assert.equal(ctx.lengthText(3723), '1:02:03');
  const t = Date.parse('2026-12-29T00:00:00Z'), ago = s => ctx.agoText(new Date(t - s * 1000).toISOString(), t);
  assert.deepEqual([5, 300, 7200, 86400 * 3, 86400 * 65, 86400 * 800, -100].map(ago), ['방금', '5분 전', '2시간 전', '3일 전', '2개월 전', '2년 전', '방금']);
});
test('유튜브가 주지 않은 값은 null', () => {
  const v = ctx.slimVideo_({ id: 'a', snippet: { title: 't #Shorts' }, player: { embedWidth: '405', embedHeight: '720' } });
  assert.deepEqual([v.kids, v.w, v.h, v.tag, v.embed, v.live, v.adult], [null, 405, 720, true, true, 'none', false]);
});
test('구독이 50개를 넘어도 끝까지 받음', () => {
  const item = id => ({ snippet: { title: id, resourceId: { channelId: id } } });
  ctx.YouTube = { Subscriptions: { list: (p, o) => o.pageToken ? { items: [item('b')] } : { items: [item('a')], nextPageToken: 'n' } } };
  assert.deepEqual(plain(ctx.getSubscriptions()).map(c => c.id), ['a', 'b']);
});
test('채널 하나가 실패해도 나머지는 받고, 영상 정보는 50개씩 요청', () => {
  const sizes = [], up = id => ({ id, contentDetails: { relatedPlaylists: { uploads: 'UU' + id } } });
  ctx.YouTube = {
    Channels: { list: () => ({ items: ['a', 'b', 'empty', 'bad'].map(up) }) },
    PlaylistItems: { list: (p, o) => {
      if (o.playlistId === 'UUempty') throw new Error("The playlist cannot be found.");
      if (o.playlistId === 'UUbad') throw new Error('Internal error');
      return { items: Array.from({ length: 50 }, (_, i) => ({ contentDetails: { videoId: o.playlistId + i } })) };
    } },
    Videos: { list: (p, o) => { const ids = o.id.split(','); sizes.push(ids.length); assert.equal(o.maxHeight, 720);
      return { items: ids.filter(x => x !== 'UUa0').map(id => ({ id, snippet: { title: id } })) }; } }
  };
  const r = plain(ctx.getUploads(['a', 'b', 'empty', 'bad', 'gone']));
  assert.deepEqual(r.map(c => [c.videos.length, !!c.error]), [[49, false], [50, false], [0, false], [0, true], [0, true]]);
  assert.deepEqual(sizes, [50, 50]);
});
