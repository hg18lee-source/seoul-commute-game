# 2라운드 변경 및 검증

기준 커밋은 `eb665fe`다. [통합 검토](review_top3.md)의 버스 안내와 승강장 진입 시야를 수정했다.

## 변경 파일

- [online-game/dist/game.js](online-game/dist/game.js) — 열린 버스 뒷문에서 벨이 꺼져 있으면 “하차하려면 벨을 눌러야 합니다. 버스 앞쪽 오른편 STOP 표시 앞에서 E를 누르세요.”라고 안내한다. 닫힌 문에서는 대기, 벨 요청 후 열린 문에서는 E 하차를 안내한다. 벨 미사용 하차 차단과 목적지에서 문이 닫힐 때의 실패 규칙은 유지된다.
- [online-game/dist/world.js](online-game/dist/world.js) — 승강장 방향 표지를 안쪽과 보 아래로 옮겼다. 승강장 카메라를 낮추고 세로 화면에서 가로 시야각을 확보했다. 노란 탑승 표지의 높이를 낮춰 방향 표지와 겹치지 않게 했다. 탑승 원과 판정 좌표, 계단·통로 카메라 로직은 유지된다.
- [HANDOFF.md](HANDOFF.md)와 [NEXT_TASK.md](NEXT_TASK.md)에 구현과 남은 검증 상태를 기록했다.

## 검증 결과

| 검증 | 결과 |
| --- | --- |
| `npm --prefix online-game run build` | 여정·NPC 테스트 15개 및 빌드 통과. 벨 미사용 하차 차단, 벨 상태 유지, 두 굽이 카메라 테스트 포함. |
| `bash tutorial/run-local.sh --test` | 임시 PostgreSQL에서 31개 통과. 서버 검증 이벤트 기반 공식 완주 저장, 랭킹, 서울 날짜 집계와 원본 행 대조 포함. |
| `bash tutorial/run-local.sh --browser` | 모바일 결과 화면 1개와 임시 PostgreSQL 기반 튜토리얼·계정·코스 진입·관리자 브라우저 통합 테스트 1개 통과. |
| 변경 지점 격리 Chromium | 모의 API와 빌드 자산으로 390×844, 1440×900에서 통과. 닫힌 문·열린 문에서 벨 미사용·벨 요청 후 문구를 구분했다. 실제 상호작용 함수에서 벨 미사용 하차 차단, 문 닫힘 실패 문구, 재도전, 벨 사용 후 회사 장면 진입을 확인했다. 대합실과 승강장을 장면 진입 함수로 열었다. 승강장 캡처에서 양쪽 방향 표지, 탑승 표지, 노란 바닥 원을 확인하고 진입 카메라에 세 요소가 모두 들어오는지 좌표를 검사했다. |
| 독립 읽기 전용 검토 | 버스 문·벨 상태와 판정 보존, 승강장 시야, 계단·통로 영향 범위를 검토했다. 초기 표지 겹침 지적을 반영한 뒤 390×844, 1440×900, 600×1000에서 방향 표지와 탑승 표지의 표본 광선이 가려지지 않고 원이 화면에 들어오는 것을 재확인했다. |
| `git diff --check` | 통과. |

## 미검증 항목

- 브라우저에서 일반 입력만으로 버스 탑승부터 실패 또는 회사 완주까지 이어진 공식 플레이, 실패 화면의 메인 화면 버튼 클릭, 그 브라우저 플레이의 원본 기록·집계 대조가 남아 있다.
- 계단의 두 굽이부터 대합실·개찰구·승강장까지 실제 연속 플레이의 떨림과 가림, 실제 휴대전화 입력은 미검증이다.
- 커밋·푸시·배포 및 운영 설정 변경은 수행하지 않았다.

## 후속 실제 플레이 검증

[첫 방문 재검토](review_first_visit_round2.md)와 [QA 재검토](review_qa_round2.md)에서 남긴 연속 플레이를 검증했다. 현재 수정본의 로컬 번들은 `game-assets/41d934da0d222561/game.js`였다. 로컬 서버를 루프백에 바인딩하고 시험마다 임시 PostgreSQL과 시험 계정을 사용했다. 브라우저에서 방향키 키다운·키업, E, 화면 버튼으로 조작했고, 읽기 전용 위치·카메라 관측값은 입력을 멈출 시점과 결과를 확인하는 데만 사용했다. 장면·위치·차량 상태를 설정하지 않았고, 완주 요청은 회사에 도착했을 때 실제 게임이 보냈다. 격리 서버 외 브라우저 요청은 차단했다.

### 지하철 · 390×844 완주

공덕역 계단과 두 굽이를 통과하고, 두 번째 굽이에서 잠시 역방향으로 이동한 뒤 대합실에 진입했다. E로 개찰구를 열고 승강장에 들어가 오른쪽 노란 원에서 방향키로 탑승했다. 충정로에서 열린 열차 문으로 걸어 내린 뒤 우측 출구 포탈과 개찰구를 거쳐 회사 표시에 도달했다. 회사 도착 후 완주 응답은 HTTP 201, 화면은 **1분 52.2초**였다. `play_id=3b4dd04e-d19a-4114-99ce-ad003baf4c8e`를 격리 DB에서 조회한 결과 **1행, 1122 tenths**였다. 첫 검증 스크립트는 정상 HTTP 201을 200으로 기대해 종료 코드를 실패로 남겼다. 실제 결과 화면과 별도 읽기 전용 SQL로 저장을 대조했다. 이후 검증의 기대 상태는 201로 바로잡았다. [원본 행 대조](evidence/reviews/round2-live/390-rail-record.txt) · [완주 화면](evidence/reviews/round2-live/390-rail-finish.png)

이동 경로의 캡처에서 굽이 바닥 화살표와 대합실 포탈, 개찰구를 식별했다. 승강장 진입 후 양쪽 방향 표지와 오른쪽 노란 탑승 위치가 보였고, 탑승 위치까지 걸은 뒤에도 애오개 방면과 탑승 위치를 식별했다. 계단 하부에서 연속 관측 사이 카메라 위치가 최대 약 **1.08m / 83ms** 이동했고 첫 굽이 접근에서는 **0.88m / 167ms** 이동했다. 이 코스의 안내 가시성과 완주는 확인했으며, 계단·통로 카메라의 무떨림은 승인하지 않았다. [첫 굽이](evidence/reviews/round2-live/390-rail-first-turn.png) · [두 번째 굽이](evidence/reviews/round2-live/390-rail-second-turn.png) · [대합실 포탈](evidence/reviews/round2-live/390-rail-lower-corridor.png) · [승강장 진입](evidence/reviews/round2-live/390-rail-platform-entry.png) · [탑승 직전](evidence/reviews/round2-live/390-rail-platform-marker.png) · [카메라 표본](evidence/reviews/round2-live/390-rail-camera-samples.json)

### 지하철 · 1440×900 진입 및 탑승 확인

데스크톱에서도 방향키와 E로 두 굽이, 대합실, 개찰구, 승강장을 지나 열차에 탑승했다. 승강장 진입 때 양쪽 방향 표지와 오른쪽 탑승 위치를 식별했다. 첫 굽이에서 왼쪽 상단의 대합실 표지 일부가 프레임 밖으로 나갔으나 바닥 화살표와 HUD 안내는 보였다. 계단 하부의 카메라 이동 표본 최대치는 약 **1.52m / 217ms**였다. 이 시도는 열차가 열린 상태에서 예정보다 일찍 탑승하자 이동 자동화가 승강장 좌표를 계속 기다려 중단했다. 데스크톱에서의 하차 이후는 미검증이며, 완주 증거는 390×844 시도다. [첫 굽이](evidence/reviews/round2-live/1440-rail-first-turn.png) · [대합실 포탈](evidence/reviews/round2-live/1440-rail-lower-corridor.png) · [승강장 진입](evidence/reviews/round2-live/1440-rail-platform-entry.png) · [카메라 표본](evidence/reviews/round2-live/1440-rail-camera-samples.json)

### 버스 벨 사용 · 390×844 완주

공덕역 정류장까지 걸어가 정차 중 E로 탑승했다. 버스 오른쪽 STOP 앞에서 E로 벨을 누르고, 충정로역 열린 뒷문에서 E로 내려 회사까지 걸었다. `play_id=bf7ff072-3e00-4c90-8e13-942f6438b80b`의 `commute_records`는 **1행, 1172 tenths**였다. 메인 화면에서 내 기록과 버스 랭킹을 다시 열었다. 내 기록의 같은 플레이 ID는 1건이었고, 버스 랭킹은 격리 환경에서 본인 **1위, 1분 57.2초**로 원본 행과 일치했다. [벨 조작](evidence/reviews/round2-live/390-bus-bell.png) · [완주 화면](evidence/reviews/round2-live/390-bus-finish.png) · [내 기록](evidence/reviews/round2-live/390-bus-records.png) · [버스 랭킹](evidence/reviews/round2-live/390-bus-ranking.png)

### 버스 벨 미사용 · 390×844 실패 및 두 버튼 확인

공덕역에서 E로 탑승한 뒤 벨 없이 충정로역 열린 뒷문으로 갔다. “하차하려면 벨을 눌러야 합니다. 버스 앞쪽 오른편 STOP 표시 앞에서 E를 누르세요.”가 표시됐고, 그 자리에서 E를 눌러도 하차할 수 없었다. 문 닫힘 시간이 되자 “하차벨을 누르지 않아 충정로역에서 내리지 못했습니다.”가 표시됐다. `play_id=e508279f-1716-4ec5-aacf-006c4f7b3381`의 플레이 상태는 `cancelled`, 공식 기록은 **0행**이었다.

실패 화면의 **재도전**을 눌러 새 플레이 `4738856a-2b52-4608-9d69-f963225e0e98`가 발급되고 출발 화면이 열린 것을 확인했다. 다시 정류장까지 걸어가 탑승하고 벨 없이 문 닫힘까지 진행했다. 두 번째 실패도 공식 기록 **0행**이었다. 두 번째 실패 화면에서 **메인 화면**을 눌러 게임 시작 메뉴로 돌아왔다. [열린 문 안내](evidence/reviews/round2-live/390-bus-without-bell-open.png) · [실패 화면](evidence/reviews/round2-live/390-bus-without-bell-failure.png) · [재도전 출발](evidence/reviews/round2-live/390-bus-retry-street.png) · [메인 복귀](evidence/reviews/round2-live/390-bus-main-return.png) · [실패 플레이 원본 행 수와 버튼 검증](evidence/reviews/round2-live/390-bus-failure-result.json)

### 검증 종료 상태

실제 플레이 검사로 위의 연속 지하철 완주, 버스 벨 사용 완주·기록 재조회, 버스 벨 미사용 실패·버튼 동작을 확인했다. 실제 휴대전화 터치, 데스크톱에서 열차 탑승 이후 경로, 계단·통로의 무떨림 및 공개 배포는 미검증이다. 이번 검증에서 소스는 변경하지 않았으며 기존 2라운드 코드 diff 해시 `e506ca7d84f2c0cd40f10d2dc76210147a010c1e`를 재확인했다. 빌드와 여정·NPC 테스트 15개, `git diff --check`가 통과했다. 시험 서버와 DB를 종료하고 임시 DB를 정리했다.

## 출시 전 데스크톱 계단·통로 재검증

1440×900 Chromium에서 격리 DB와 로컬 서버로 출발해 방향키로 계단 일부를 내려갔다가 올라온 뒤 다시 내려갔다. 첫 굽이는 좌우로, 두 번째 굽이는 앞뒤로 왕복한 뒤 대합실 포탈을 통과하고 E로 개찰구를 열어 승강장에 도착했다. 상태 관측은 읽기 전용이었다.

수정 전 계단 중간에서 카메라가 117ms 동안 약 1.34m 움직였다. `world.js`의 계단 카메라 높이·거리·조준점·시야각을 계단 진행 위치에 따라 연속 보간하도록 변경했다. 회귀 테스트를 추가했다. 독립 검토에서 동일 이동 경로의 60fps 수치 비교 결과 프레임당 최대 조준 거리 변화가 2.55m에서 0.055m, 카메라 이동이 0.356m에서 0.118m로 감소했다.

수정 후 브라우저의 같은 왕복 경로에서 벽이나 천장이 진행 경로 전체를 가리는 장면, 캐릭터가 과도하게 가까워져 숨겨진 표본, 계단 중간의 갑작스러운 구도 전환을 확인하지 못했다. 카메라와 캐릭터 사이 최소 수평 거리는 약 1.79m였다. 첫 굽이 역방향에서 왼쪽 상단 표지 일부는 여전히 화면 밖이었으나 바닥 화살표와 HUD가 보였다. 두 번째 굽이에서 포탈을 식별했고 승강장에서는 양쪽 방향 표지와 탑승 지점이 보였다. 소프트웨어 렌더링에서 불규칙하게 수집된 카메라 표본은 브라우저 프레임률 보증으로 쓰지 않았다. [계단 정방향](evidence/reviews/round2-desktop-camera/stairs-forward.png) · [계단 역방향](evidence/reviews/round2-desktop-camera/stairs-reverse.png) · [첫 굽이 정방향](evidence/reviews/round2-desktop-camera/first-bend-forward.png) · [첫 굽이 역방향](evidence/reviews/round2-desktop-camera/first-bend-reverse.png) · [두 번째 굽이 정방향](evidence/reviews/round2-desktop-camera/second-bend-forward.png) · [두 번째 굽이 역방향](evidence/reviews/round2-desktop-camera/second-bend-reverse.png) · [대합실](evidence/reviews/round2-desktop-camera/hall.png) · [승강장](evidence/reviews/round2-desktop-camera/rail-platform-entry.png) · [수정 전 표본](evidence/reviews/round2-desktop-camera/before-camera-samples.json) · [수정 후 표본](evidence/reviews/round2-desktop-camera/after-camera-samples.json)

여정·NPC 테스트 16개와 빌드, 격리 PostgreSQL 테스트 32개, 독립 코드 재검토가 통과했다. 이전 절의 완주와 기록 대조는 그대로 보존했다.

## 공개 Preview와 Production 최종 확인

게임 배포 커밋은 `05f674e17a17a68e20ea454633886331e1a43e74`이며, 커밋 제목은 `Refine commute guidance and verify live routes`다. 커밋은 `handoff/resume`에 푸시했고 확인 시 원격 SHA가 일치했다.

- Preview `dpl_13WLMmo4y57Rojx1Hv3cCHHuAHRn`은 READY였다. Vercel 배포 API의 `sourceCommit`은 `05f674e17a17a68e20ea454633886331e1a43e74`, ref는 `handoff/resume`였다. 보호 Preview의 `vercel curl`로 자산을 읽어 로컬 해시와 대조했다.
- 같은 커밋을 Production에 배포했다. 배포 `dpl_GZ2j1vcSpdDWoZUQMjxsMHhiDdqP`가 READY이고 target은 production이다. Production URL은 https://seoul-commute-online-m8mfcpaa7-htsq.vercel.app, 공개 별칭은 https://seoul-commute-online.vercel.app/ 이다. 배포 API의 `sourceCommit`과 ref가 게임 배포 커밋 및 `handoff/resume`과 일치한다.
- 공개 홈은 HTTP 200이며 `game-assets/a19710627f39e105/game.js`를 참조한다. 공개 `game.js` SHA-256은 `421d059c0737eae11759fbde120ca922ed9491e6efc114bdf52decc222f0eea9`, `world.js`는 `afd9eb60353be6ad2d688009434adc4d6dac7da1be25a8f4ccd6f170f55353bd`다. 둘 다 커밋 빌드와 일치한다.
- `commute-deploy-screen.mjs` 브라우저 검증이 공개 주소에서 390px과 1440px 모두 PASS로 종료됐다. 자산 로드, 비로그인 화면, 가입 화면의 입력 오류 표시를 확인했다. 공개 캡처는 [390px](evidence/reviews/round2-live/production/390.png), [1440px](evidence/reviews/round2-live/production/1440.png)에 보존했다. 공개 홈 HTML 응답은 [home.html](evidence/reviews/round2-live/production/home.html)에 보존했다.

운영 DB, 계정, 기록, 환경 변수는 변경하지 않았다. 문서·검증 근거 갱신은 다음 문서 전용 커밋에서 게임 배포 커밋과 구분해 기록한다.
