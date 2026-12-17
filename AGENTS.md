# SpaceLecture 단계별 작업

## 새 대화에서 시작할 때

1. 저장소 루트에서 `git status -sb`, `git log -3 --oneline`, `git diff --stat`, `git diff --cached --stat`을 확인한다. 새 파일도 살핀다. 다른 작업의 변경을 덮어쓰거나 기준 빌드에 섞지 않는다.
2. [구현 계획](IMPLEMENTATION_PLAN.md) 1~2절, 대상 단계와 해당 구간 공통 기준, 4~6절을 읽는다. 대상 단계의 기존 기록과 직전 단계, 선행 조건에 연결된 `docs/phaseN.md`에서 결정 근거·실패·보류 사항을 확인한다. 이전 대화에만 의존하지 않는다.
3. 사용자가 지정한 단계를 우선한다. “다음 단계”라면 진행 중인 변경과 미완료 항목을 먼저 대조한다. 요약과 체크표가 다르면 코드·검증 기록을 확인하고 근거 없는 완료 처리는 보류한다. 19단계 실기기 검사는 20~29단계와 병행하며 29단계에서도 추적한다.
4. 구현 전에 이번 단계의 각 요구사항에 대응하는 변경 위치, 성공·실패·경계 사례, 회귀 검사와 판정 기준을 정한다. 이미 구현된 부분은 재사용하고 누락된 검증을 보완한다.

## 변경 범위별 출발점

| 영역 | 먼저 확인할 파일 | 관련 기록과 추가 검사 예시 |
|---|---|---|
| 관측 방향·클릭·이동·입력 | src/app.ts, src/controls.ts, src/navigation.ts, src/observation.ts | [좌표](docs/phase20.md), [전환](docs/phase21.md) · projection, transitions |
| 출몰·시계·장소·저장 | src/timeline.ts, src/events.ts, src/passage.ts, src/placeStore.ts | [감상](docs/phase22.md), [장소](docs/phase23.md) · passage, passage-frames, places |
| 조명·표면·하늘 | src/scene.ts, src/lighting.ts, src/surface.frag, src/sky.frag | [재질](docs/phase24.md), [조명](docs/phase11.md) · materials, lighting, sky-directions |
| 탐색·도움말·터치 | index.html, src/app.ts, src/guide.ts, src/app.css, src/mobile.css | [모바일](docs/phase19.md), [입력](docs/phase21.md) · explore, mobile, lessons |
| 품질·배포 | src/quality.ts, vite.config.ts, .github/workflows/pages.yml | [자원 예산](docs/phase18.md) · performance, recovery, endurance, release |

검사 이름은 [package.json](package.json)의 `npm run verify:이름`에 대응한다. 표는 탐색용이다. 계획의 회귀 묶음과 이후 추가된 검사, 실제 변경의 영향 범위를 함께 적용한다. 예를 들어 26단계에서 시간 패널을 수정하면 출몰·장소·반사광 표시와 키보드 포커스 복귀도 확인한다.

## 기준 보존과 검증

- 변경 전에 기준 커밋과 미커밋 차이, 고정 장면의 UTC·관측지·대상·카메라·화면 크기·DPR·품질을 기록한다. 전후 빌드와 결과를 분리한다. 중간부터 재개할 때 기준이 없으면 확인된 직전 버전을 별도로 재현하고, 재현하지 못한 비교는 명시한다.
- 깨끗한 설치가 필요한 별도 환경에서는 `npm ci`를 사용한다. 관련 테스트를 먼저 실행하고 20~29단계에서는 `npm test`, `npm run build` 후 최신 dist로 브라우저 검사를 수행한다. 코드 수정 후 관련 검사를 다시 실행한다. 시간 초과는 원래 결과를 남기고 [24단계](docs/phase24.md)처럼 직렬 재검사로 원인을 구분한다.
- 각 scripts/*.mjs의 실행 조건과 출력 위치를 먼저 확인한다. 로컬 전체 검사에서는 PAGES_URL, BROWSER, BASELINE, VIEW_DIST 및 부분 실행 옵션이 의도대로 설정됐는지 확인한다. 모바일은 기본 Chrome과 BROWSER=webkit 결과를 구분하고 실물 기기 결과와 분리한다. 공개판은 실제 배포 리비전을 확인한다.
- 일부 스크립트는 이전 단계의 고정 경로에 결과를 쓴다. 재실행 전에 기존 증적을 보존하고 새 로그·화면·수치를 reports/phaseN/ 아래 실행별로 구분한다. reports/와 dist/는 Git에서 제외되므로 다른 환경에서도 재현할 수 있도록 핵심 수치·입력·명령·판정은 단계 문서에 남긴다.

## 종료하거나 중단할 때

해당 `docs/phaseN.md`에 아래 내용을 기존 절과 통합한다. 중단 시에도 확인된 상태와 바로 이어서 할 일을 남긴다. 별도 진행표를 복제하지 않는다.

- **기준과 결정** — 기준 버전, 변경 범위, 유지할 동작, 선택 근거와 한계
- **검증 근거** — 계획 항목별 재현 명령·환경·입력, 기대값과 실측, 증적 위치, 첫 실패와 수정 후 결과
- **인수인계** — 남은 항목과 원인, 다음 실행 조건과 첫 작업, 이후 단계에서 유지할 회귀 검사

계획의 구현·검증 체크와 상단 집계를 함께 대조하고 해당 단계에서 확인한 항목만 갱신한다. 커밋·푸시·공개 배포 여부는 각각 별도로 기록하고 사용자 요청 범위 안에서 수행한다.
