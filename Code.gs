/**
 * 우리집 유튜브 — 1단계(검증)용 서버 코드.
 * 유튜브 정보를 읽기만 합니다. 구독이나 재생목록을 바꾸지 않습니다.
 * 이름이 _로 끝나는 함수는 화면에서 부를 수 없는 내부 함수입니다.
 */

var UPLOADS_PER_CHANNEL = 10;   // 채널마다 확인할 최신 영상 수
var KNOWN_PER_CHANNEL = 5;      // 쇼츠/긴 영상 전용 목록에서 가져올 수(정답 비교용)

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('우리집 유튜브 (검증)')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** 연결된 채널 이름과 구독 채널 전체 목록 */
function getSubscriptions() {
  var me = YouTube.Channels.list('snippet', { mine: true });
  var mine = me.items && me.items[0];
  var channels = [], token, total = 0;
  do {
    var res = YouTube.Subscriptions.list('snippet', {
      mine: true, maxResults: 50, order: 'alphabetical', pageToken: token || undefined
    });
    total = res.pageInfo ? res.pageInfo.totalResults : 0;
    (res.items || []).forEach(function (s) {
      channels.push({ id: s.snippet.resourceId.channelId, name: s.snippet.title });
    });
    token = res.nextPageToken;
  } while (token);
  return { me: mine ? mine.snippet.title : '', total: total, channels: channels };
}

/** 채널 최대 10개의 최신 영상과, 정답 비교용 쇼츠/긴 영상 목록을 가져옵니다. */
function checkChannels(channelIds) {
  channelIds = (channelIds || []).slice(0, 10);
  var found = YouTube.Channels.list('contentDetails', { id: channelIds.join(','), maxResults: 50 }).items || [];
  var uploads = {};
  found.forEach(function (c) { uploads[c.id] = c.contentDetails.relatedPlaylists.uploads; });

  var channels = [], want = {};
  channelIds.forEach(function (id) {
    var up = uploads[id]
      ? readPlaylist_(uploads[id], UPLOADS_PER_CHANNEL)
      : { ids: [], error: '채널 정보를 받지 못함' };
    // UUSH = 쇼츠만, UULF = 긴 영상만 모은 비공식 목록. 해당 영상이 없는 채널은 오류가 납니다.
    var shorts = readPlaylist_('UUSH' + id.slice(2), KNOWN_PER_CHANNEL);
    var longs = readPlaylist_('UULF' + id.slice(2), KNOWN_PER_CHANNEL);
    up.ids.concat(shorts.ids, longs.ids).forEach(function (v) { want[v] = true; });
    channels.push({ id: id, error: up.error, shorts: shorts.ids, longs: longs.ids });
  });

  var ids = Object.keys(want), videos = [];
  for (var i = 0; i < ids.length; i += 50) {
    var res = YouTube.Videos.list('snippet,contentDetails,status,player', {
      id: ids.slice(i, i + 50).join(','), maxHeight: 720   // 크기를 지정해야 화면 비율이 옵니다
    });
    (res.items || []).forEach(function (v) { videos.push(slimVideo_(v)); });
  }
  return { channels: channels, videos: videos };
}

function readPlaylist_(playlistId, count) {
  try {
    var res = YouTube.PlaylistItems.list('contentDetails', { playlistId: playlistId, maxResults: count });
    return { ids: (res.items || []).map(function (x) { return x.contentDetails.videoId; }), error: '' };
  } catch (e) {
    return { ids: [], error: String(e.message || e) };
  }
}

/** 판정에 필요한 값만 남깁니다. 유튜브가 주지 않은 값은 null입니다. */
function slimVideo_(v) {
  var p = v.player || {}, st = v.status || {}, cd = v.contentDetails || {};
  return {
    id: v.id,
    title: v.snippet.title,
    channel: v.snippet.channelTitle,
    sec: parseDuration_(cd.duration),
    w: Number(p.embedWidth) || null,
    h: Number(p.embedHeight) || null,
    tag: /#(shorts|쇼츠)/i.test(v.snippet.title + ' ' + (v.snippet.description || '')),
    kids: typeof st.madeForKids === 'boolean' ? st.madeForKids : null,
    embed: st.embeddable !== false
  };
}

/** 'PT1H2M3S' → 3723. 생방송처럼 길이가 없으면 0 */
function parseDuration_(s) {
  var m = String(s || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}
