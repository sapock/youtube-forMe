/**
 * 우리집 유튜브 — 내가 구독한 채널의 영상만 모아 보는 웹앱 (서버 쪽).
 * 유튜브 정보를 읽기만 합니다. 구독이나 재생목록을 바꾸지 않습니다.
 * 이름이 _로 끝나는 함수는 화면에서 부를 수 없는 내부 함수입니다.
 */

var UPLOADS_PER_CHANNEL = 50;   // 채널마다 가져올 최신 영상 수 (최대 50)

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('우리집 유튜브')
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
      channels.push({ id: s.snippet.resourceId.channelId, name: s.snippet.title });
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
    }).items || []).forEach(function (v) { byId[v.id] = slimVideo_(v); });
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
