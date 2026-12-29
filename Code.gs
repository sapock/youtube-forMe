/**
 * 우리집 유튜브 — 내가 구독한 채널의 영상만 모아 보는 웹앱 (서버 쪽).
 * 유튜브 정보를 읽기만 합니다. 구독이나 재생목록을 바꾸지 않습니다.
 * 이름이 _로 끝나는 함수는 화면에서 부를 수 없는 내부 함수입니다.
 */

var UPLOADS_PER_CHANNEL = 50;   // 채널마다 가져올 최신 영상 수 (최대 50)
var DESC_LEN = 500;             // 유아 단어를 찾을 설명 글자 수. 길면 받는 시간이 늘어납니다
var PIECE_LEN = 2500;           // 설정을 나눠 저장하는 글자 수 (값 하나가 9KB까지, 한글은 글자당 3바이트)

var ICON_URL = 'https://raw.githubusercontent.com/sapock/youtube-forMe/main/icon.png';

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('우리집 유튜브')
    .setFaviconUrl(ICON_URL)   // 탭·바로가기 아이콘
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** 구독 채널 전체 목록 */
function getSubscriptions() {
  var channels = [], token;
  do {
    var res = YouTube.Subscriptions.list('snippet', {
      mine: true, maxResults: 50, order: 'alphabetical', pageToken: token || undefined
    });
    (res.items || []).forEach(function (s) {
      var pic = (s.snippet.thumbnails || {})['default'];
      channels.push({ id: s.snippet.resourceId.channelId, name: s.snippet.title, pic: pic ? pic.url : '' });
    });
    token = res.nextPageToken;
  } while (token);
  return channels;
}

/**
 * 채널 최대 10개의 최신 영상을 가져옵니다.
 * 채널마다 { id, error, videos } 하나씩 돌려줍니다. 한 채널이 실패해도 나머지는 그대로 옵니다.
 */
function getUploads(channelIds) {
  channelIds = (channelIds || []).slice(0, 10);
  if (!channelIds.length) return [];
  var uploads = {};
  (YouTube.Channels.list('contentDetails', { id: channelIds.join(','), maxResults: 50 }).items || [])
    .forEach(function (c) { uploads[c.id] = c.contentDetails.relatedPlaylists.uploads; });

  var lists = channelIds.map(function (id) {
    if (!uploads[id]) return { id: id, ids: [], error: '채널 정보를 받지 못했습니다' };
    var r = readPlaylist_(uploads[id]);
    return { id: id, ids: r.ids, error: r.error };
  });

  var all = [], byId = {};
  lists.forEach(function (l) { all = all.concat(l.ids); });
  for (var i = 0; i < all.length; i += 50) {
    (YouTube.Videos.list('snippet,contentDetails,status,player', {
      id: all.slice(i, i + 50).join(','), maxHeight: 720   // 크기를 지정해야 화면 비율이 옵니다
    }).items || []).forEach(function (v) {
      if (!v.status || v.status.privacyStatus !== 'private') byId[v.id] = slimVideo_(v);
    });
  }
  return lists.map(function (l) {
    return {
      id: l.id, error: l.error,
      videos: l.ids.map(function (id) { return byId[id]; }).filter(Boolean)
    };
  });
}

function readPlaylist_(playlistId) {
  try {
    var res = YouTube.PlaylistItems.list('contentDetails', { playlistId: playlistId, maxResults: UPLOADS_PER_CHANNEL });
    return { ids: (res.items || []).map(function (x) { return x.contentDetails.videoId; }), error: '' };
  } catch (e) {
    var msg = String(e.message || e);
    // 영상이 하나도 없는 채널은 업로드 목록 자체가 없다고 나옵니다. 실패가 아닙니다.
    return { ids: [], error: /cannot be found|playlistNotFound/i.test(msg) ? '' : msg };
  }
}

/** 화면과 판정에 필요한 값만 남깁니다. 유튜브가 주지 않은 값은 null입니다. */
function slimVideo_(v) {
  var p = v.player || {}, st = v.status || {}, cd = v.contentDetails || {}, sn = v.snippet;
  return {
    id: v.id,
    title: sn.title,
    desc: (sn.description || '').slice(0, DESC_LEN),
    at: sn.publishedAt,
    sec: parseDuration_(cd.duration),
    w: Number(p.embedWidth) || null,
    h: Number(p.embedHeight) || null,
    tag: /#(shorts|쇼츠)/i.test(sn.title + ' ' + (sn.description || '')),
    live: sn.liveBroadcastContent || 'none',   // none, live(생방송 중), upcoming(예정)
    kids: typeof st.madeForKids === 'boolean' ? st.madeForKids : null,
    adult: !!cd.contentRating && cd.contentRating.ytRating === 'ytAgeRestricted',
    embed: st.embeddable !== false
  };
}

/** 'PT1H2M3S' → 3723. 생방송처럼 길이가 없으면 0 */
function parseDuration_(s) {
  var m = String(s || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

// ---------- 부모 설정 (내 계정에 저장해 기기끼리 함께 씁니다) ----------

/**
 * { channels: {채널ID: 'allow'(아이 허용)|'all'(모두 허용)|'block'(아이 차단)}, hidden: [영상ID], words: {bad:[], good:[]} 또는 null(기본 단어), onlyAllowed: 허용한 채널만 }
 */
function getSettings() {
  var all = PropertiesService.getUserProperties().getProperties(), text = '';
  for (var i = 0; i < Number(all.count || 0); i++) text += all['part' + i];
  return text ? JSON.parse(text) : { channels: {}, hidden: [], words: null, onlyAllowed: false };
}

/** 바뀐 것 하나만 받아 저장합니다. 두 기기에서 동시에 바꿔도 서로 지우지 않습니다. */
function changeSettings(change) {
  var lock = LockService.getUserLock();
  lock.waitLock(20000);
  try {
    var next = applyChange_(getSettings(), change);
    var text = JSON.stringify(next), parts = {}, n = 0;
    for (var i = 0; i < text.length; i += PIECE_LEN) parts['part' + n++] = text.slice(i, i + PIECE_LEN);
    parts.count = String(n);
    PropertiesService.getUserProperties().setProperties(parts, true);   // true: 예전 조각은 지웁니다
    return next;
  } finally {
    lock.releaseLock();
  }
}

/** Index.html의 applyChange와 같은 규칙입니다. 한쪽을 고치면 다른 쪽도 고쳐야 합니다(테스트가 비교합니다). */
function applyChange_(s, c) {
  var next = JSON.parse(JSON.stringify(s));
  if (c.type === 'channel') {
    if (c.value === 'allow' || c.value === 'all' || c.value === 'block') next.channels[c.id] = c.value;
    else delete next.channels[c.id];
  } else if (c.type === 'hide') {
    next.hidden = next.hidden.filter(function (id) { return id !== c.id; });
    if (c.value) next.hidden.push(c.id);
  } else if (c.type === 'words') {
    next.words = c.value;
  } else if (c.type === 'onlyAllowed') {
    next.onlyAllowed = !!c.value;
  } else {
    throw new Error('알 수 없는 설정입니다: ' + c.type);
  }
  return next;
}
