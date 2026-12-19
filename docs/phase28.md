# 28단계 자원 사전 로딩과 안정성

2026-12-17 · 기준 main `6ee2a7c`, 시작 시 작업 트리와 인덱스 모두 깨끗했다. 검증 후 사용자 요청으로 main 커밋과 origin/main 푸시까지 범위를 확장했다. Pages 배포 결과는 별도 확인하지 않았다. 19단계 실물 검증은 29단계로 이어진다.

## 기준과 결정

- `reports/phase28/base`는 git archive로 분리한 기준본이다. npm ci --prefer-offline, npm run build, npm run verify:performance 단기 통과. 최초 실행에서 Windows 샌드박스의 Node 파이프 접근이 거부되어 로컬에서 실행했다. 비교 장면은 2024-04-08T18:40:01Z 지구 저궤도, 거리 1.06 반지름, 각도 0, 1920×1080 DPR 1 보통이다. 다른 고정 장면은 scripts/performance.mjs의 수업 장면과 동일한 입력을 쓴다. 새 난수는 없다.
- 첫 검증의 증적 경로는 별도 설치한 `reports/phase28/clean/` 기준이다. Node 24.19, Windows Chrome 159.0.8154.59, Core Ultra 7 255H, Intel Arc 140T ANGLE D3D11. dist revision `999021f7-0531-46cf-a3a9-c70aa20ae0d8`. 18단계 8K 교체와 19단계 모바일 병행 저궤도 최대 433.7ms(단독 3회 최대 50ms)는 원인이 같다고 가정하지 않는다.
- OrbitStore는 TT 1024일 경계까지 남은 초를 부호 있는 재생 속도로 환산한다. 4초 이내에 인접 파일 하나를 요청하고 실제 도달 시 준비된 블록 또는 그 요청을 승격한다. 방향 반전·정지·다른 날짜·장면 복원·오프라인·데이터 절약·2G에서 불필요한 요청을 폐기한다. 사전 요청 실패 후 5초 제한은 현재 요청을 막지 않는다. 화면의 마지막 완성 프레임은 유지한다. 시계가 별도로 움직이는 감상과 Worker에서는 미리 읽지 않는다.
- 빌드 당시 maps, orbits, stars.json의 SHA-256을 주 스크립트와 Worker에 넣어 fetch integrity로 검증한다. 안정 URL에 이전 자료가 남아 있어도 길이만 같은 자료를 설치하지 않는다. 기존 8K 512행 분할 업로드는 비트맵 분할 도중 취소도 검사한다. metrics의 upload는 수신과 무결성 검사, 디코딩, 업로드 호출 및 프레임 대기 경과 시간이다. GPU 내부 실행 시간은 측정하지 않는다. swap은 공개와 이전 지도 해제, events의 timing.wait는 전체에서 Worker 자료 준비와 계산을 뺀 시작·메시지 처리 지연이다.
- 수동 모드는 그대로 두고 임시 배율 상한만 60%로 제한한다. 연결 상태에서 50ms 이내 프레임이 10초 이어질 때마다 75→100→125→150%로 올리며 사용자 배율, DPR과 기존 저메모리 지도 한도를 넘지 않는다. 기기 메모리는 힌트이며 실제 VRAM 고갈 판정이 아니다.

## 검증 근거

- 첫 빌드의 장면 인자 이름 충돌을 수정했다. PC 예비 검사에서 터치용 닫기 버튼이 숨겨져 시간 초과가 발생해 PC는 Escape를 사용한다. 최초 로그는 상위 check, probe에 보존했다. 기존 단위 111건은 루트에서 통과했지만 별도 설치 시 calendar·observation 각 한 건이 5초를 초과했다. test.log와 test30.log에 원본과 `npm test -- --maxWorkers=1 --testTimeout=30000` 111건 통과를 구분했다. 신규 prefetch.test.ts 3건 통과(focused.log). 기존 기대값은 변경하지 않았다.
- `npm run verify:boundaries`에서 Io, 960×640, 초당 2629746초, TT 경계 ±120일에서 출발해 두 번째 응답부터 250ms 지연했다. 0↔1, 35↔36, 70↔71 양방향 모두 일반 모드 6건 대기 증가 0ms, saveData 6건은 각각 302.5/292.9, 314/301.1, 351.6/304.8ms였다. 수치는 fetch 대기 증가분이다. 건별 두 파일 각 1회, 폐기 0, 교체 후 3,740,508바이트, 두 원본 합계 상한 7,481,016바이트(별도 Worker·응답 버퍼 제외). 매 프레임 표시 UTC와 활성 블록 불일치 0. 방향 반전과 날짜 변경의 누적 폐기 2건, 중복 없는 진행 중 요청 승격은 단위 검사에서 확인했다. `reports/phase28/boundaries/runs.json` 참조.
- Pages는 npm run verify:fast로 release → projection → passage → mobile 순서로 검사한 뒤 배포물을 올린다. 실패해도 reports를 보존한다. 별도 수동 stability 워크플로는 `node scripts/stability.mjs`에 desktop, touch, browsers, performance, parallel을 각각 전달한다. GitHub 호스팅 실행과 실기기 성능은 로컬 검증과 별개다.
- 격리한 gate에서 0.bin 이름 변경은 허용 경로 검출로 먼저 실패했다. dist 밖으로 임시 이동해 필수 파일 자체의 누락도 검출했다(absent.log). GITHUB_SHA 불일치도 종료 코드 1과 실패 화면을 남겼다(regression.log). 최초 복구 검사에서는 SSR 참조용 src를 복사하지 않아 projection 실행이 중단됐다(restored.log). 원본 소스를 포함해 다시 검사했다.

## Pages 검사 모드 전환

2026-12-19 · 기준 main `98369f9`, 시작 시 미커밋 변경 없음. [Pages 워크플로](../.github/workflows/pages.yml)의 기본값은 기존 정식 검사 `full`이다. 두 모드 모두 npm ci, 단위 검사, 빌드가 성공해야 배포물을 올린다. **간편 검사도 main에서는 같은 공개 사이트를 갱신한다.**

- 자동 배포는 Settings → Secrets and variables → Actions → Variables에서 저장소 변수 `PAGES_CHECK_MODE`를 `quick`으로 설정한다. 이후 대상 push부터 적용된다. 최종 배포 전 변수를 삭제하거나 `full`로 바꾼다.
- 수동 실행은 Actions → Verify and publish SpaceLecture → Run workflow에서 `check_mode`를 선택한다. 저장소 변수와 독립적이며 수동으로 `full`을 실행해도 다음 push 설정은 유지된다. 실행 요약에서 적용 모드를 확인한다.
- `quick`은 Playwright 브라우저 설치, `verify:fast` 전체(배포 파일·리비전 검사 포함), fast-evidence 업로드를 생략한다. 별도 stability 워크플로는 변경하지 않는다.
- 로컬에서 `go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.9 .github/workflows/pages.yml` 통과. Node로 워크플로 조건식을 읽어 push·수동 × 변수·입력 각각 미설정/full/quick/invalid 32개 조합과 공통 단계, 정식 전용 단계, main 배포 조건을 확인했다. 첫 로그 리디렉션은 Windows 파이프 접근 거부로 실행되지 않아 직접 파일 기록으로 재검사했다. 증적은 `reports/phase28/pages-mode/`의 actionlint.log, matrix.log, matrix.json에 있다. 사용자의 간편 배포 요청으로 푸시 전 저장소 변수 `PAGES_CHECK_MODE=quick`을 생성하고 API로 확인했다. 배포 후 Actions 실행 단계와 공개 version.json을 대조한다.

## 최종 검증과 최초 실패

경로 기준은 여기부터 `reports/phase28/`이다. 별도 설치마다 git ls-files로 추적 대상과 새 소스를 복사하고 npm ci --prefer-offline, npm test -- --maxWorkers=1, npm run build를 실행했다. 여러 설치본에서 동시에 검사한 결과와 직렬 검사를 분리했다. Playwright 다운로드 경로는 저장소 루트의 `$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path reports/browsers).Path`다. PAGES_URL, BASELINE, VIEW_DIST와 부분 실행 옵션은 사용하지 않는다. WebKit만 BROWSER=webkit으로 지정했다.

- clean/pressure.log에서 150% 복구와 선택 상자 복구 사이 한 프레임 차이를 발견했다. 렌더 직후 같은 프레임에 동기화하고 선택 품질을 한국어로 안내했다. clean/recovery.log는 컨텍스트 복원 후 명시적 품질 변경에도 자동 제한이 남아 폭 검사에서 30초를 넘겼다. 사용자가 직접 선택하면 배율 상한을 해제했다. rc/pressure.log와 rc/recovery.log에서 통과했다.
- rc/calendar.log에서 2050년 직전 문구가 다음 장면의 접힌 패널에 남았다. 장면 교체 시 이전 관측 조건을 지워 재표시 전 노출을 막았다. verified/calendar.log와 webkit-calendar.log에서 UTC·KST 경계를 확인했다.
- verified는 빌드 리비전 `84b42236-cf02-4243-9e8c-7f218fa56ca1`이다. 병행 시 navigation의 15초 한도와 rc의 events, tools, lessons에서 수업 로딩 8초 한도를 넘겼다. clean의 다중 브라우저 검사는 브라우저 경로 미지정 실패도 있었다. 최초 로그를 유지했고 다른 빌드와 다중 브라우저 작업을 분리한 뒤 기존 제한 그대로 단위 28파일 114건 통과(verified/serial-test.log, 41.13초). 실제 부하 중 지연은 해결된 것으로 보지 않는다.
- verified/checks.txt와 serial.txt에 종료 코드를 보존했다. verify:fast, pressure, boundaries, recovery, graphics, events, tools, lessons, systems, transitions, passage-frames, places, explore, accessibility, calendar 및 WebKit calendar·mobile을 검사했다. Chrome 159, Edge 159, Firefox 162, WebKit은 각 스크립트에서 지원하는 흐름에 한한다. 최신 경계 재측정 12건은 적중 시 모두 0ms, 절약 모드 302.5~321.3ms였다.
- clean/gate/result.txt의 absent와 revision은 1이고 정상 복원 complete는 0이다. Pages 워크플로의 같은 npm run verify:fast를 실행하고 실패 이후 검사 미실행, 화면과 로그 보존 및 복구를 확인했다. 실제 GitHub에서의 차단과 아티팩트 업로드는 실행하지 않았다.
- verified/isolated-recovery.log에서 8K 교체 시 인위적 500ms 지연을 포함한 수신 613.7ms, 디코딩 1112.6ms, 분할 업로드 446.1ms, 공개 0ms, 해제 0.8ms였다. 117프레임 중 50ms 초과 2회, 최대 250.3ms. 밝기 합계 기준 12590, 최소와 최종 12587. 병행 시에는 verified/recovery.log에서 최대 266.9ms, rc/recovery.log에서 567.1ms였다. 동일 크기의 다른 궤도 파일을 반환한 pressure 검사에서는 화면을 게시하지 않고 복구 안내가 나왔다. DPR 1.5 개기일식에서 망 단절 후 60/75/100/125/150%로 복귀하는 동안 시각 1712601601000ms, 관측지 31.72°N 97.37°W, 저장 품질 high가 유지됐다.

## 장시간 재생

`node scripts/stability.mjs desktop` 및 `touch`와 같은 endurance.mjs를 각각 RUN_DIR=reports/pc, reports/mobile(후자는 MOBILE=1)로 실행했다. clean/reports 아래 endurance.json과 clean/pc.log, mobile.log에 원본이 있다. 1990-01-01 UTC부터 ×432000, PC 960×640 DPR 1, 터치 390×844 DPR 3. 양쪽 모두 화성·목성·토성·해왕성·금성 순환과 지구 복귀, 착륙·귀환, 30일 검색 시작·취소, 낮음·높음·자동·보통 순환을 각각 20회 수행했다. 검색 취소는 Worker 응답 전 같은 작업에서 실행하고, 진행률 표시 후 취소는 별도 달력 검사로 확인했다.

| 환경 | 실시간 초 | 마지막 UTC | 적중 / 추가 요청 | 순항 첫 10회 → 마지막 10회 평균 JS 힙 MB |
|---|---:|---|---|---|
| PC | 7207.364 | 2088-08-18 10:22:05 | 35 / 35 | 29.75 → 37.50 |
| 터치 모의 | 1808.979 | 2014-11-06 08:24:44 | 8 / 9 (폐기 1) | 34.34 → 28.71 |

양쪽 순항 첫·마지막 10회 모두 텍스처 6, 지오메트리 7, 지도 추정 159,383,554바이트였다. 강제 종료나 페이지 오류는 없었다. PC JS 힙 평균은 증가했고 마지막 10회 범위는 25.46~47.61MB였다. GC 시점을 고정하지 않아 누수 여부는 이 수치만으로 판정하지 않는다. 터치 모의 전후 58.15→59.55 FPS. 장시간 실행은 clean 빌드이고 이후 품질 복원 UI·수동 선택과 조건 문구 변경은 별도 회귀에서 확인했다. 2시간 전체를 다시 반복하지 않았다.

## 단독·병행 프레임 측정

verified에서 `node scripts/stability.mjs performance`로 PC와 터치를 순차 실행했다. `parallel`은 두 브라우저와 PC 장시간 재생이 동시에 실행됐다. PC 1920×1080 DPR 1 보통, 터치 390×844 DPR 3 자동, 낮음 장면은 양쪽 60%다. 장면마다 회차별 10초 준비 후 60초 3회, 총 174회다. 아래 각 칸은 **평균 FPS / P50 / P95 / 최대 ms / 50ms 초과 횟수** 순서다. 백분위는 회차별 값의 평균이고 최대는 전체 최댓값, 건수는 합계다. 원자료·스크린샷은 verified/reports/{performance,parallel}-{pc,phone}/benchmark.json 및 같은 폴더에 있다.

### PC

저궤도 준비 2101ms(단독), 2617ms(병행).

| 장면 | 단독 | 병행 |
|---|---|---|
| lowOrbit | 58.41 / 16.7 / 16.8 / 183.7 / 25 | 59.95 / 16.7 / 16.8 / 33.9 / 0 |
| mars | 59.95 / 16.7 / 16.9 / 17.9 / 0 | 59.95 / 16.7 / 16.8 / 17.6 / 0 |
| solar | 59.95 / 16.7 / 16.9 / 18.0 / 0 | 59.95 / 16.7 / 16.8 / 17.7 / 0 |
| saturn | 59.95 / 16.7 / 16.9 / 18.6 / 0 | 59.70 / 16.7 / 16.8 / 100.2 / 7 |
| jupiter | 59.95 / 16.7 / 16.9 / 18.3 / 0 | 58.45 / 16.7 / 16.8 / 150.1 / 45 |
| orbit | 59.95 / 16.7 / 16.9 / 18.1 / 0 | 59.95 / 16.7 / 16.8 / 17.6 / 0 |
| drag | 59.95 / 16.7 / 16.9 / 17.8 / 0 | 59.92 / 16.7 / 16.8 / 33.4 / 0 |
| off | 59.95 / 16.7 / 16.9 / 18.4 / 0 | 59.47 / 16.7 / 16.8 / 150.1 / 11 |
| galaxy | 59.95 / 16.7 / 16.9 / 20.5 / 0 | 59.78 / 16.7 / 16.8 / 133.4 / 2 |
| low | 59.95 / 16.7 / 16.9 / 21.9 / 0 | 59.91 / 16.7 / 16.8 / 33.4 / 0 |
| planets | 59.92 / 16.7 / 16.8 / 66.7 / 2 | 59.93 / 16.7 / 16.8 / 33.5 / 0 |
| events | 59.95 / 16.7 / 16.8 / 18.2 / 0 | 59.26 / 16.7 / 16.8 / 183.5 / 22 |
| passage | 59.95 / 16.7 / 16.8 / 18.1 / 0 | 59.12 / 16.7 / 16.8 / 133.5 / 17 |
| map | 59.94 / 16.7 / 16.8 / 33.2 / 0 | 48.37 / 16.7 / 44.4 / 316.8 / 291 |
| calendar | 59.95 / 16.7 / 16.8 / 18.6 / 0 | 55.25 / 16.7 / 22.3 / 266.8 / 110 |

### 터치 모의

저궤도 준비 3050ms(단독), 3296ms(병행).

| 장면 | 단독 | 병행 |
|---|---|---|
| lowOrbit | 59.91 / 16.7 / 16.8 / 83.3 / 2 | 59.93 / 16.7 / 16.8 / 50.0 / 0 |
| mars | 59.95 / 16.7 / 16.8 / 18.2 / 0 | 59.95 / 16.7 / 16.8 / 17.6 / 0 |
| solar | 59.95 / 16.7 / 16.8 / 17.6 / 0 | 59.95 / 16.7 / 16.8 / 17.5 / 0 |
| saturn | 59.95 / 16.7 / 16.8 / 17.7 / 0 | 59.93 / 16.7 / 16.8 / 50.0 / 0 |
| jupiter | 59.95 / 16.7 / 16.9 / 17.9 / 0 | 59.77 / 16.7 / 16.8 / 83.4 / 4 |
| orbit | 59.95 / 16.7 / 16.8 / 17.9 / 0 | 59.95 / 16.7 / 16.8 / 17.3 / 0 |
| planets | 59.95 / 16.7 / 16.8 / 17.9 / 0 | 59.92 / 16.7 / 16.8 / 33.4 / 0 |
| drag | 59.94 / 16.7 / 16.8 / 50.1 / 1 | 59.87 / 16.7 / 16.8 / 50.1 / 1 |
| off | 59.61 / 16.7 / 16.9 / 1034.2 / 1 | 59.93 / 16.7 / 16.8 / 33.5 / 0 |
| galaxy | 59.95 / 16.7 / 17.0 / 18.9 / 0 | 59.91 / 16.7 / 16.8 / 33.4 / 0 |
| low | 59.95 / 16.7 / 16.9 / 20.4 / 0 | 59.92 / 16.7 / 16.8 / 33.4 / 0 |
| passage | 59.94 / 16.7 / 17.3 / 33.3 / 0 | 59.79 / 16.7 / 16.8 / 133.5 / 4 |
| map | 59.95 / 16.7 / 17.3 / 19.3 / 0 | 59.72 / 16.7 / 16.8 / 83.5 / 6 |
| calendar | 59.95 / 16.7 / 17.2 / 18.4 / 0 | 58.86 / 16.7 / 16.8 / 133.6 / 25 |

검은 화면은 총 10,614개 표본에서 0건이다. 초당 한 번 128×72로 축소한 그리기 버퍼의 RGB를 검사했으므로 표본 사이 단발성 소실은 놓칠 수 있다. 8K 교체는 매 프레임 별도 검사했다. HTML 자체를 제외한 첫 화면 전송 9,905,519바이트, 저궤도 시작 13,828,491바이트, 배포물 158파일 304,046,578바이트로 각각 25MB·500MB 이내다.

### 추가 측정과 최종 변경

- 터치 단독 off(은하수를 끈 summer 장면)의 회차별 최대는 18.1/1034.2/18.8ms였다. 두 번째 회차의 50ms 초과는 한 번이었다. 같은 verified 빌드에서 다른 장면 순회를 생략하고 바로 summer를 연 뒤 10초 준비와 60초 측정을 세 번 반복했다. 최대 83.2/18.7/20.1ms, 50ms 초과 2/0/0회였다. `verified/scripts/isolated-off.mjs`, `verified/off.log`, `verified/reports/isolated-off/benchmark.json`에 보존했다. 1초 이상 멈춤은 이 추가 검사에서 재현되지 않았고 원인은 미확정이다.
- 저장 설정이 없는 저메모리 터치 기기의 초기값을 데이터 절약 기본값과 분리했다. 4GB·4G·saveData=false에서 60%로 시작해 자동 100%로 복귀하고 지도 2048px와 저장값 null을 유지했다. 절약 통신에서는 기존 낮음 기본값을 유지한다. `low-memory/`의 별도 설치(리비전 `88c55a02-3225-416c-8111-9d4d1175a27a`)에서 실행 옵션으로 30초 한도를 지정해 단위 114건, 빌드, pressure, graphics, mobile(Chrome 및 WebKit), recovery를 통과했다. 이 변경 뒤에는 해당 경로를 집중 검사했다. 장기 측정과 174회 벤치마크의 장치는 이 저메모리 분기를 타지 않는다.
- 루트에서 기본 5초 제한으로 실행한 계절별 출몰·일식 계산은 시간 초과했다. root/test.log에서 한 건, root/serial-test.log에서 다른 검사를 멈춰도 두 건이 시간 초과했다. verified의 기본 제한 통과와 별개로 이 장치에서 5초 이내 완료를 보장할 수 없다. 기존 테스트와 판정값은 수정하지 않았다. 루트 최종 `npm test -- --maxWorkers=1 --testTimeout=30000`은 28파일 114건 통과(71.12초, root/test30.log). 이후 npm run build와 RUN_DIR=reports/phase28/root/quick으로 최신 dist의 verify:performance 단기 실행도 통과했다. 루트 리비전은 `637a8e38-e2b2-477d-bfc6-1aec43a45ea5`다. GitHub의 기본 npm test 제한은 변경하지 않았다.
- 화면 확인 시 960×640에서 설정 패널을 열어 둔 경우 기존 연결 중단 알림의 뒷부분이 가려졌다. 설정 안의 임시 절약 표시와 저장 품질은 보인다. `low-memory/reports/phase28/pressure/limited.png`를 참조한다.

## 다음 단계

- 기준 저궤도 단기(약 1.2초)는 59.95 FPS, 최대 16.9ms였다. 장기 측정과 길이가 달라 개선율로 해석하지 않는다. 60Hz에서 PC 단독은 대부분 59.95 FPS에 근접했으나 저궤도 58.41 FPS, 최대 183.7ms였다. 낮음·터치 평균 30 FPS 목표는 충족했다. 병행 PC 지도는 48.37 FPS, 최대 316.8ms다. clean/parallel.log의 빌드·다중 브라우저까지 겹친 최초 부하에서는 토성 최대 1901.5ms, 통제한 병행에서는 100.2ms, 단독은 18.6ms였다. 원인을 특정하지 못했다.
- 29단계에서 기본 npm test 실행 시간과 터치 off 장면의 단발성 멈춤도 추적한다. 실제 스마트폰·태블릿과 공개 리비전을 확인하고, 저궤도와 지도·8K를 분리해 GPU와 메인 스레드 지연을 추적한다. PC 힙의 장기 추세는 동일 장면에서 GC 후 잔존량으로 추가 확인한다. 앞선 시간 초과와 저속 구간은 별도 위험으로 유지한다. 성능 검증 체크는 측정과 목표 평가 완료를 의미하며 모든 환경에서 60 FPS 보장을 의미하지 않는다.

## 서울의 여름과 겨울 설명 시안

2026-12-19 · 깨끗한 main `ab67b4f`에서 `feature/season-lesson`을 분기했다. 관측 장면 → 여름과 겨울의 낮과 밤 알아보기에서 시작한다. 단계 목록에서 5·9번은 자전, 6·10번은 지상, 7번은 공전, 11·12번은 비교로 바로 이동한다. 진행 막대는 현재 단계만 탐색하고 일시정지한다. 마지막 화면은 종료할 때까지 유지한다.

- [계산과 자막](../src/season.ts)은 기존 2025년 절기 시각과 서울(37.566° N, 126.978° E, 1.7m)을 사용한다. 상단 출몰 기준 KST 6월 21일과 12월 22일의 낮은 각각 14시간 46분과 9시간 35분이다. 밤은 해당 날짜의 나머지 시간이다. 차이는 초 단위로 먼저 빼고 분으로 반올림하여 5시간 12분으로 표시한다. 태양 최고 고도는 일출~일몰 97점 표본에서 76°와 29°이다.
- [화면](../src/seasonOverlay.ts)은 태양 기준 공전 위치와 공전면 법선을 이용하고 천체 기호만 확대한다. 위도선은 240구간으로 나누고 뒤쪽은 점선으로 표시한다. 지상 시야는 태양을 따라가며 파노라마는 방위각과 고도로 그린다. [재생기](../src/seasonPlayer.ts)는 기존 화면의 시계를 멈추고 별도 Navigation을 사용한다. 2025년은 궤도 자료 44번 하나로 처리하며 종료 시 이전 블록을 복구한다. 날짜 범위를 늘릴 경우 자료 경계 처리가 필요하다.
- 증적은 `reports/phase28/season-preview/`에 보존했다. 기준 `npm run build -- --outDir reports/phase28/season-preview/base`와 수정 후 dist를 분리했다. 최초 실행은 KST 자정 입력의 밀리초 누락으로 시간 초과(first.log). 형식 수정 후 두 번째 실행에서 가로 화면 그래프가 천체를 가려 배치를 변경했다. 기존 단위 기대값 변경 없이 `npm test -- --maxWorkers=1` 120/120 및 `npm run build` 통과.
- 중간 빌드 b61f26fc에서 `SEASON_PLAY=1`로 `npm run verify:season`에 해당하는 스크립트를 실행했다. Chrome 800×600에서 12단계 144초 설정, 실측 146.672초, 종료 복귀 통과(continuous.log). 기존 lessons, transitions, mobile(Chrome)은 regression 하위에서 Vite preview의 base를 /SpaceLecture/, outDir을 루트 dist로 지정해 기존 증적과 분리하고 통과했다.
- 공전 기호의 명암과 마지막 시각 표시, 예외 처리를 보완한 최종 빌드 2e132d8a에서 `npm run verify:season`을 기본 Chrome 159와 `BROWSER=webkit` 27.2로 실행했다. `PLAYWRIGHT_BROWSERS_PATH`는 reports/browsers 절대 경로다. 지구 2025-01-01T00:00:00Z에서 동지 프리셋 진입, 기본 품질 38°, 1024×720, 360×760, 740×360 DPR 1에서 정지·단계 이동·재시작·복원 통과(final, final-webkit). 1901년에서 44.bin 응답을 503으로 차단해 무결성 오류와 안내를 확인하고 재시도·원래 시각 및 카메라 복원을 확인했다. 최종 빌드에서는 전체 연속 재생과 기존 회귀 묶음을 반복하지 않았다.
- 동작 시안 검증 후 사용자 요청으로 main 간편 배포를 진행한다. 푸시 전에 PAGES_CHECK_MODE=quick을 확인했다. 실제 배포 결과는 해당 커밋의 Actions 기록과 공개 version.json으로 확인한다. 장면 사이는 바로 전환한다. 시안 확인 후 공전에서 지구·지상으로 이어지는 카메라 이동과 자막을 다듬고 저사양 성능, 실물 기기, 외부 천문력 대조를 진행한다. 음성은 포함하지 않았다.

## PC 조작 체계와 설정

2026-12-19 · 후속 개선 기준 main `cc65d23`, 시작 시 인덱스와 작업 트리 깨끗함. 후속 요청으로 main 커밋과 origin/main 푸시까지 범위를 확장했다. Pages 공개 결과는 미확인이다. 이전 단계 완료 집계와 19·29단계 실기기 보류는 유지한다.

- 마우스는 잡은 대상이 따라오는 방향으로 이동한다. 자유 비행은 카메라의 로컬 축을 쓰며 천체 중심 보기에서는 눈과 시선이 함께 회전하므로 기존 부호를 유지한다. 터치와 모바일 고도 버튼은 PC 키 설정에 의존하지 않는다.
- WASD 이동, Q/E 기울이기(45°/초, Shift 두 배, Z 5°/초), X 0.5초 수평 복원, Space/C 상하 이동, K 재생·정지. 수평은 황도 북극의 화면 투영을 위로 맞춘다. 극을 정면으로 보면 수평을 정할 수 없어 유지한다. 수동 기울이기는 추적을 해제하며 지표면에서는 지평선 및 기존 천정 통과 보정을 유지한다.
- F1 또는 상단 조작 버튼, ? 간편 안내. 좁은 화면과 터치에서는 표시 설정 → 조작 안내. 영문·숫자·Shift·Space 물리 키를 지정하며 F1, ?, Esc 등은 고정한다. 설정은 적용할 때만 `spacelecture.controls.v1`에 기록한다. 저장 거부 시 세션만 유지한다. 미리보기는 방향과 감도 확인용이며 실제 천체의 각지름을 재현하지 않는다.
- 증적은 `reports/phase28/controls/` 아래에 보관한다. npm.ps1의 파이프 접근 거부 후 npm.cmd로 기준 빌드(before)와 변경 빌드(dist)를 분리했다. Chrome 159, 1280×720 DPR 1, 기본 품질, 지구 초기 자세, 2025-01-01T00:00:00Z, FOV 38°, 지표 위도 10° 경도 20°. `npm run verify:controls`로 재현한다. 최초 검사에서 중심 모드 전환 후 Esc를 보내 취소한 오류를 수정했다(ui.log → ui2.log). 재접속 후 Esc 직후 B 입력이 비동기 close 초기화로 무시됐다(ui3.log). 열 때만 초기화하여 재검사 통과(ui4.log). 안내·키 교환·미리보기·간편 안내·터치 화면을 직접 확인했다.
- 기존 스크립트는 출력 경로만 별도 복사본에서 바꾸어 기존 증적을 보존했다. 로컬 전체 옵션으로 transitions, accessibility, mobile(Chrome) 통과. WebKit 최초 실행은 기본 캐시에 실행 파일이 없어 실패했다. 재실행에는 `$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path reports/browsers).Path`, `$env:BROWSER='webkit'`을 사용했다.
- `npm run build` 통과. `npm test`와 `npm test -- --maxWorkers=1` 모두 117건 중 114건 통과, 3건 실패(test2.log, test3.log). 기존 지구·달 지표 상승은 E를 보내 고도가 0.0017km에 머물렀다. 신규 검사에서 0.05초씩 상승·하강 후 1m 이내 복귀를 가정했으나 고도에 따라 속도가 달라 0.254569km 차이가 났다. 최초 검증 시 단위 테스트 수정은 승인 대기였다.
- WebKit 27.2 재실행 통과(webkit2.log). Chrome과 WebKit의 7개 모의 크기 및 공유 장면 검사이며 실물 기기와 공개판은 미검증이다. 접근성·모바일 전체 검사는 마지막 PC 포커스 변경 전 결과다. 이전 단계의 재질·조명 등 전체 묶음은 재실행하지 않았다.
- 시간 패널을 닫고 W 이동 후 Space가 시간 버튼을 작동시켜 상승하지 않았다(navigation-latest.log, nav2.log에서 포커스 read-time 확인). 이동 시작 시 캔버스로 포커스를 옮긴 뒤 navigation 통과(nav3.log). 마지막 빌드(build4.log)에서 controls(ui6.log, 1797652047226/), transitions(transitions-final.log) 통과. K 시간 전환 및 좁은 화면의 상승·하강 버튼도 확인했다. 수정 전 단위 결과는 test4.log의 114/117이다.
- 실패한 3건 수정 요청 후 지구·달 상승 입력을 Space로 변경하고 상승·하강 변위를 각각 정규화해 화면 상하축과의 오차가 1e-9 미만인지 확인했다. 제품 코드와 다른 테스트는 유지했다. 대상 11/11, npm test 및 npm test -- --maxWorkers=1 각각 117/117, npm run build 통과(fix-target.log, fix-default.log, fix-serial.log, fix-build.log). 이전에 통과한 지표 Q/E 입력 사례는 고도 변화를 검증하지 않으므로 후속 검토 대상이다.
