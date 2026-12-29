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

const S = o => ({ channels: {}, hidden: [], words: null, onlyAllowed: false, ...o });
test('아이용 판정: 위에서부터 차례로', () => {
  const ch = { id: 'A', name: '채널' };
  const j = (o, s, c) => ctx.judgeKids({ id: 'v', title: '블록 놀이', desc: '', sec: 300, w: 1280, h: 720, kids: true, adult: false, embed: true, ...o }, c || ch, S(s));
  const is = (r, want, why) => { assert.equal(r.result, want, why); };
  const allow = { channels: { A: 'allow' } }, block = { channels: { A: 'block' } };
  is(j({}, allow), 'pass', '허용한 채널');
  for (const [o, why] of [[{ sec: 30, w: 405 }, '쇼츠'], [{ adult: true }, '연령 제한'], [{ embed: false }, '재생 불가'], [{ kids: false }, '아동용 아님'], [{ kids: null }, '아동용 모름']])
    is(j(o, allow), 'no', '허용한 채널이어도 제외: ' + why);
  is(j({}, { ...allow, hidden: ['v'] }), 'no', '숨긴 영상');
  is(j({ title: '동요' }, block), 'no', '차단한 채널');
  const all = { channels: { A: 'all' } };
  is(j({ kids: false }, all), 'pass', '모두 허용: 아동용 표시 없음'); is(j({ kids: null, title: '좀비' }, { ...all, onlyAllowed: true }), 'pass', '모두 허용: 단어와 상관없음');
  for (const [o, s] of [[{ sec: 30, w: 405 }, all], [{ adult: true }, all], [{ embed: false }, all], [{}, { ...all, hidden: ['v'] }]]) is(j({ kids: false, ...o }, s), 'no', '모두 허용이어도 제외');
  is(j({ title: '좀비 동요' }, allow), 'pass', '허용한 채널에는 단어를 쓰지 않음');
  is(j({ title: '좀비 동요' }), 'no', '빼는 단어가 유아 단어보다 먼저');
  is(j({ title: '마인 크래프트 동요' }), 'no', '띄어 쓴 단어');
  is(j({ title: 'ZOMBIE 동요' }), 'no', '대문자');
  is(j({ title: '동요 모음' }), 'pass'); is(j({ desc: 'Nursery rhymes' }), 'pass', '설명');
  is(j({}, {}, { id: 'A', name: '핑크퐁 TV' }), 'pass', '채널 이름');
  is(j({ title: '동요'.normalize('NFD') }), 'pass', '자모가 풀린 제목');
  is(j({ desc: '좀비 동요' }), 'pass', '빼는 단어는 제목만 봄');
  is(j({}), 'ask', '단어 없음');
  is(j({ title: '동요' }, { onlyAllowed: true }), 'ask', '허용한 채널만');
  is(j({}, { ...allow, onlyAllowed: true }), 'pass');
  is(j({ title: '블록' }, { words: { bad: [], good: ['블록'] } }), 'pass', '바꾼 단어');
  is(j({ title: '동요' }, { words: { bad: [''], good: [''] } }), 'ask', '빈 단어는 무시');
});
test('설정 저장: 나눠 담고 합치기, 화면과 서버 규칙이 같음', () => {
  let props = {};
  ctx.PropertiesService = { getUserProperties: () => ({ getProperties: () => ({ ...props }),
    setProperties: (p, clear) => { assert.equal(clear, true); props = { ...p }; for (const v of Object.values(p)) assert.ok(Buffer.byteLength(v) <= 9000); } }) };
  ctx.LockService = { getUserLock: () => ({ waitLock() {}, releaseLock() {} }) };
  let local = plain(ctx.getSettings());
  assert.deepEqual(local, S());
  const changes = [
    { type: 'channel', id: 'A', value: 'allow' }, { type: 'channel', id: 'B', value: 'block' }, { type: 'channel', id: 'C', value: 'all' }, { type: 'channel', id: 'C', value: 'auto' }, { type: 'channel', id: 'D', value: 'all' }, { type: 'channel', id: 'A', value: 'auto' },
    { type: 'hide', id: 'v1', value: true }, { type: 'hide', id: 'v1', value: true }, { type: 'hide', id: 'v2', value: true }, { type: 'hide', id: 'v1', value: false },
    { type: 'words', value: { bad: Array.from({ length: 2000 }, (_, i) => '가나다' + i), good: [] } }, { type: 'onlyAllowed', value: true }
  ];
  for (const c of changes) {
    local = plain(ctx.applyChange(local, c));
    assert.deepEqual(plain(ctx.changeSettings(c)), local);
    assert.deepEqual(plain(ctx.getSettings()), local);
  }
  assert.ok(Number(props.count) > 1);
  ctx.changeSettings({ type: 'words', value: null });
  assert.equal(props.count, '1'); assert.equal(props.part1, undefined);
  assert.deepEqual(plain(ctx.getSettings()), S({ channels: { B: 'block', D: 'all' }, hidden: ['v2'], onlyAllowed: true }));
  assert.throws(() => ctx.changeSettings({ type: '?' }));
});
test('단어 나누기', () => assert.deepEqual(plain(ctx.splitWords(' 가, 나\n\n가,,다 ')), ['가', '나', '다']));
test('재생 화면 아래 목록: 지금 채널부터 번갈아, 지금 영상은 제외', () => {
  const x = (id, channelId) => ({ v: { id }, channelId });
  const list = [x('b1', 'B'), x('a1', 'A'), x('b2', 'B'), x('a2', 'A'), x('b3', 'B'), x('c1', 'C')];
  const ids = (cur, max) => plain(ctx.nextVideos(list, cur, max).map(o => o.v.id));
  assert.deepEqual(ids(x('a1', 'A'), 40), ['a2', 'b1', 'c1', 'b2', 'b3']);
  assert.deepEqual(ids(x('a1', 'A'), 2), ['a2', 'b1']);
  assert.deepEqual(ids(x('z', 'Z'), 3), ['b1', 'a1', 'c1'], '목록에 없는 채널');
  assert.deepEqual(plain(ctx.nextVideos([], x('a', 'A'), 5)), []);
});
test('섞기: 같은 씨앗이면 같은 순서, 새 영상이 끼어도 나머지 순서 유지', () => {
  const list = Array.from({ length: 50 }, (_, i) => ({ v: { id: 'vid' + i } }));
  const ids = (l, s) => plain(ctx.shuffle(l, s).map(x => x.v.id)), a = ids(list, '0.1');
  assert.deepEqual(ids(list.slice().reverse(), '0.1'), a);
  assert.deepEqual(a.slice().sort(), list.map(x => x.v.id).sort(), '빠지거나 겹치지 않음');
  assert.notDeepEqual(ids(list, '0.2'), a);
  assert.deepEqual(ids(list.concat({ v: { id: 'new' } }), '0.1').filter(x => x !== 'new'), a);
  // 치우침 없이 섞이는지: 어떤 영상이든 맨 앞 10칸에 약 20% 비율로 옴
  const hit = {}; for (let s = 0; s < 2000; s++) ids(list, 's' + s).slice(0, 10).forEach(x => { hit[x] = (hit[x] || 0) + 1; });
  for (const x of list) assert.ok(hit[x.v.id] > 300 && hit[x.v.id] < 500, x.v.id + ' ' + hit[x.v.id]);
});
test('제외 이유 세기', () => {
  const v = o => ({ id: 'v', title: '블록', desc: '', sec: 300, w: 1280, h: 720, kids: true, adult: false, embed: true, live: 'none', ...o });
  const n = plain(ctx.countKids([v(), v({ title: '동요' }), v({ kids: false }), v({ kids: null }), v({ title: '좀비' }), v({ title: '귀신' }), v({ kids: false }), v({ sec: 9, w: 405 }), v({ live: 'upcoming' })], { id: 'A', name: '가' }, S()));
  assert.deepEqual(n, { pass: 1, ask: 1, no: 6, why: [['아동용 표시 없음', 3], ['빼는 단어', 2], ['쇼츠', 1]] });
});
