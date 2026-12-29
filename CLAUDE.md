# 구독 채널 유튜브 앱 (가칭: 우리집 유튜브)

내가 구독한 채널의 영상만, 쇼츠 없이 보여주고, 7세 이하 아이가 볼 영상만 골라 보여주는 개인용 웹앱.
이 문서는 claude.ai 대화에서 넘어온 인수인계 문서이자 이 레포의 작업 지침이다.

**현재 상태: 4단계까지 코드 작성 완료(3, 4단계는 사용자의 실제 배포 확인 전).** 다음은 5단계.

## 1. 요구사항 (사용자가 직접 요청한 것)

1. 내가 구독한 채널의 영상만 보이게 한다
2. 7세 이하 어린이가 볼 영상만 선별한다
3. 쇼츠는 제외한다
4. 소스는 사진 앱(`sapock/G-DrivePhto`)과 별도 레포에서 관리한다

## 2. 제안한 설계 (사용자 확인 전, 바꿔도 됨)

- Google Apps Script 웹앱. 사진 앱과 같은 방식이라 설치법이 익숙하고 서버가 필요 없다
- 파일: `Code.gs`, `Index.html`, `appsscript.json`, `README.md`. 빌드 도구와 외부 라이브러리 없음
- 웹앱 설정: `executeAs: USER_DEPLOYING`, `access: MYSELF`, `timeZone: Asia/Seoul`, V8
- 권한은 `https://www.googleapis.com/auth/youtube.readonly` 하나로 시작한다. 구독이나 재생목록을 바꾸지 않는다
- 고급 서비스: `{ "userSymbol": "YouTube", "serviceId": "youtube", "version": "v3" }`
- 화면은 휴대폰 우선, 한국어, 다크 모드 지원
- 색과 배치는 유튜브처럼 한다 (사용자 요청): 흰/검정 바탕, 회색 알약 버튼, 빨강 강조, 휴대폰은 아래쪽 메뉴. 유튜브 로고는 쓰지 않는다

### 화면

| 화면 | 내용 |
|---|---|
| 전체 | 구독 채널의 새 영상을 최신순으로. 채널 필터, 제목 검색 |
| 아이용 | 아래 3번 기준을 통과한 영상만 |
| 채널 관리 | 구독 채널마다 `아이 허용 / 자동 판정 / 아이 차단` 선택 |
| 아이 모드 | 아이용 영상만 큰 썸네일로. 설정, 검색, 외부 링크를 숨김. 나갈 때 곱셈 문제로 부모 확인 |

아이 모드는 앱 안에서만 막는다. 브라우저를 닫거나 다른 앱으로 가는 것은 못 막으므로
README에 기기의 화면 고정(Android)이나 사용법 유도(iOS)를 함께 쓰라고 안내한다.

### 데이터 흐름

1. `subscriptions.list` (`mine: true`, 50개씩 전부) → 채널 ID
2. `channels.list` (`contentDetails`, ID 50개씩) → `relatedPlaylists.uploads`
3. `playlistItems.list` (업로드 목록, 채널당 최신 50개) → 영상 ID
4. `videos.list` (`snippet,contentDetails,status,player`, ID 50개씩) → 판정에 필요한 값
5. 판정에 필요한 값만 브라우저로 보내고, 필터는 브라우저에서 적용한다. 기준을 바꿔도 다시 받지 않기 위해서다

- `search.list`는 쓰지 않는다. 하루 100회로 제한되고, 위 방식이 더 싸고 빠짐없다
- 브라우저가 채널을 10개 정도씩 나눠 서버를 호출한다. Apps Script는 한 번 실행이 6분까지다
- 받은 목록은 IndexedDB에 저장해 바로 보여주고, 새로고침은 뒤에서 한다
- 채널 허용/차단과 숨긴 영상은 `UserProperties`에 저장해 기기끼리 공유한다. 값 하나가 9KB까지라 나눠 저장한다
- 채널 하나가 실패해도 나머지는 보여주고, 실패한 채널을 화면에 알린다

## 3. 판정 규칙

### 쇼츠 제외

API에 "쇼츠" 표시는 없다. 유튜브 기준은 정사각형이나 세로 화면이면서 3분 이하인 영상이다
(2024-10-15 이후 업로드. 음악 공식 채널 등은 2025-12-08 이후).

- `duration <= 180초` 이고 `가로 <= 세로` → 쇼츠
- 화면 비율을 모르면: 60초 이하이거나 제목·설명에 `#shorts`, `#쇼츠` → 쇼츠
- 3분 이하의 가로 영상(동요 등)은 남긴다
- 화면 비율은 `videos.list`에 `part=player`와 `maxHeight`를 함께 주면 `player.embedWidth/embedHeight`로 온다
  (공식 문서 확인: 크기를 지정했고 유튜브가 비율을 알 때만 온다. https://developers.google.com/youtube/v3/docs/videos).
  쇼츠에서 세로로 나오는 것도 1단계 실제 호출로 확인했다
- 이 방식이 막히면 대안은 업로드 목록 ID의 `UU`를 `UULF`로 바꾼 "긴 영상 전용" 목록이다. 비공식이라 언제든 막힐 수 있다

### 7세 이하 선별

**유튜브는 "7세 이하" 값을 주지 않는다.** `status.madeForKids`는 "아동용" 여부일 뿐이고,
초등 고학년용 영상도 포함된다. 그래서 여러 조건을 겹치고, 최종 판단은 부모의 채널 허용에 둔다.

위에서부터 적용한다.

1. 쇼츠, 연령 제한(`contentRating.ytRating == ytAgeRestricted`), 비공개, 부모가 숨긴 영상 → 제외
2. 부모가 **차단**한 채널 → 제외
3. `madeForKids`가 `true`가 아니면 → 제외 (허용한 채널도 동일)
4. 부모가 **허용**한 채널 → 통과
5. 자동 판정 채널: 제목에 큰 아이용·무서운 내용 단어가 있으면 제외
   (예: 공포, 괴담, 좀비, 귀신, 호러, 마인크래프트, 로블록스, 초등, horror, scary, zombie)
6. 자동 판정 채널: 제목·채널명·설명에 유아 단어가 있으면 통과
   (예: 유아, 아기, 동요, 자장가, 율동, 어린이집, 유치원, 누리과정, 뽀로로, 핑크퐁, 타요, nursery, toddler, preschool)
7. 나머지 → "확인 필요"로 부모 화면에만 표시하고 아이 화면에는 내보내지 않는다

구현에서 더한 것: 앱 안 재생이 막힌 영상도 1번에서 제외한다. "허용한 채널만"을 켜면 6번에서 통과할 영상도 "확인 필요"로 간다.
빼는 단어는 띄어 쓴 제목(`마인 크래프트`)도 찾는다. 설명은 앞 500자만 본다. 부모 설정을 한 번도 못 받았으면 아이용을 보여주지 않는다.

단어 목록은 코드 위쪽에 상수로 모으고 화면에서도 고칠 수 있게 한다.
아이 모드의 기본값은 **허용한 채널 + 자동 판정 통과**다 (사용자 결정). "허용한 채널만"으로 바꾸는 설정도 둔다. README와 화면에 "자동 판정은 틀릴 수 있다"고 적는다.

## 4. 재생

- 앱 안에서 `https://www.youtube-nocookie.com/embed/{id}`로 재생한다. `playsinline=1&rel=0&enablejsapi=1`
- iframe에 `referrerpolicy="strict-origin-when-cross-origin"`이 필요하다. Referer가 없으면 오류 153이 난다
- Apps Script 화면은 iframe 안에서 돌아가므로 오류 153을 걱정했으나, 1단계에서 PC와 안드로이드 크롬 모두 정상 재생을 확인했다
- 끝나면 추천 영상이 보이지 않도록 재생 종료 이벤트를 받아 플레이어를 닫는다. 이벤트가 안 와도 재생 위치가 끝이면 닫는다
- `status.embeddable == false`인 영상: 일반 화면은 "유튜브에서 열기", 아이 모드는 숨김
- 앱 안 재생이 안 되면 일반 화면은 유튜브 링크로 바꾼다. 아이 모드는 다른 영상을 고르라고 안내한다
- 아이 모드의 iframe에는 `sandbox="allow-scripts allow-same-origin allow-presentation"`을 붙인다. `allow-popups`가 없어서 플레이어 안의 유튜브 링크가 열리지 않는다. 진짜 유튜브로 재생과 차단을 확인했다(`test/real.js`)
- 아이 모드에서 플레이어의 영상 ID가 고른 영상과 달라지면 닫는다

## 5. API 한도와 제약 (2026-12 확인)

- 하루 10,000단위. `list` 호출은 1단위. 구독 200개면 새로고침 한 번에 약 410단위
- `search.list`와 `videos.insert`는 별도로 하루 100회씩. 한도는 미국 태평양 시간 자정에 초기화
- 시청 기록과 "나중에 볼 동영상"은 API로 읽을 수 없다
- 브랜드 계정으로 구독했다면 개인 계정 권한으로는 그 구독이 안 보일 수 있다 (미확인). 구독이 0개면 이 가능성을 안내한다

근거:
- 한도: https://developers.google.com/youtube/v3/determine_quota_cost
- 아동용 표시: https://developers.google.com/youtube/data/guides/made_for_kids_status
- 쇼츠 기준: https://support.google.com/youtube/answer/15424877
- 오류 153: https://simonwillison.net/2025/Dec/1/youtube-embed-153-error/

## 6. 작업 순서

- [x] **1단계, 검증 (2026-12-29 통과):** 최소 `Code.gs`와 재생 화면 하나로 아래를 확인한다. 배포와 실행은 사용자가 해야 하므로 순서를 알려주고 결과를 받는다
  - 구독 목록이 나오는가
  - `embedWidth/embedHeight`가 오고 쇼츠에서 세로로 나오는가
  - 남의 영상에도 `status.madeForKids`가 오는가
  - 휴대폰과 PC에서 앱 안 재생이 되는가 (오류 153)
  - 결과: 구독 7개 전부, 영상 91개 모두 비율과 `madeForKids`가 옴. 쇼츠 35/35 판정, 긴 영상 오판 0/35. PC·안드로이드 크롬에서 nocookie 주소로 재생됨
- [x] **2단계:** 구독 영상 모아보기 + 쇼츠 제외 + 저장
- [x] **3단계:** 아이용 판정 + 채널 허용/차단 + 확인 필요 목록
- [x] **4단계:** 아이 모드
- [ ] **5단계:** README (설치, 권한, 한계), 아이콘

완료 기준: 쇼츠가 목록에 없음, 구독하지 않은 채널이 없음, 아이 화면에 `madeForKids`가 아닌 영상이 없음,
휴대폰 폭 390px에서 가로 스크롤 없음.

## 7. 코드 규칙

- 사진 앱의 방식을 따른다. 참고: https://github.com/sapock/G-DrivePhto
  - `call(fn, ...args)`: `google.script.run`을 Promise로 감싼 함수
  - `cacheGet/cacheSet`: IndexedDB 저장
  - 동시 호출 4개 제한 + 실패 시 2번 재시도하는 대기열
- 부모 설정을 바꾸는 규칙은 `Code.gs`의 `applyChange_`와 `Index.html`의 `applyChange` 두 곳에 있다. 함께 고친다
- 브라우저에서 부르지 않는 서버 함수는 이름 끝에 `_`를 붙인다
- 제목 등 외부에서 온 글자는 `textContent`로만 넣는다. `innerHTML` 금지
- 판정 함수는 입력만으로 결과가 정해지는 순수 함수로 만들고 Node로 테스트한다
- 화면은 `google.script.run`을 가짜로 바꿔 Playwright로 확인한다
- 주석과 화면 글은 한국어. 사용자는 개발 용어보다 쉬운 말을 선호하는 README를 써 왔다
- API 키, 토큰, 개인 구독 목록을 커밋하지 않는다
- `clasp`는 선택 사항이다. 쓰면 `.clasp.json`은 `.gitignore`에 넣는다

## 8. 사용자가 정한 것

- 코드를 고치면 테스트를 모두 통과시킨 뒤 PR을 만들고 **merge까지 직접 한다** (2026-12-29)
- 구독은 개인 계정으로 했다
- 아이 모드 기본값은 자동 판정도 포함한다
- 아이 기기는 안드로이드 휴대폰/태블릿이다. README의 아이 모드 안내는 Android 화면 고정을 중심으로 쓴다
- 레포는 `sapock/youtube-forMe`

## 9. 테스트

- `node --test test/judge.test.js`: 판정 함수와 서버 함수
- `node test/screen.js`: 부모 화면 흐름 (Playwright 필요. 가짜 서버와 가짜 플레이어는 `test/fake.js`)
- `node test/kid.js`: 아이 모드에서 나갈 길이 없는지 확인
- `node test/real.js`: 아이 모드에서 진짜 유튜브 재생과 링크 차단 확인 (인터넷 필요)
- 네 개는 서로 상관없으니 동시에 돌려도 된다
