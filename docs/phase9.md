# 9단계 · 통합 검증과 GitHub Pages 운영

## 빌드 및 게시 기준

- 대상은 [graycat82/SpaceLecture](https://github.com/graycat82/SpaceLecture)의 main과 [프로젝트 Pages](https://graycat82.github.io/SpaceLecture/)다. 최초 설정 시 기존 Pages 사이트가 없었고 공개 주소가 404였다. HTTPS와 GitHub Actions 방식을 사용한다.
- [게시 워크플로](../.github/workflows/pages.yml)는 main 변경 또는 수동 실행 시 Linux에서 Node.js 24로 npm ci → Vitest → 타입 검사와 Vite 빌드 → 파일 검사와 Chromium 실행을 수행한다. 검증된 dist만 보존하고 별도 배포 작업이 해당 산출물을 사용한다. 문서와 변환 전 원본만 바꾸면 배포하지 않는다. [Pages 워크플로 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)를 참고했다.
- 사이트 루트 경로는 configure-pages가 제공한 base_path에 /를 붙인다. 로컬 기본값은 대소문자를 구분하는 /SpaceLecture/다. [검증 스크립트](../scripts/release.mjs)는 엔트리의 JS·CSS, 지도, 72개 궤도 블록, 별 목록, 공개 고지 파일의 경로와 크기를 확인한다. GLSL은 JS 문자열에 포함되며 별도 Worker·WASM 요청은 없다. 진단 페이지, 테스트, 8K 원본 JPG, EXR, SPK는 게시하지 않는다.
- [GitHub Pages 게시 한도](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)는 1GB다. 프로젝트 기준은 전체 500MB, 초기 전송 25MB다. 1단계 진단은 개발 서버의 precision.html 또는 npm run verify:browser로 분리했다.

## 최적화와 장애 복구

- [변환 전 지도](../assets/originals)는 별도로 보관한다. 기존 GPU 표시 상한인 4096×2048에 맞춰 Sharp 0.35.6으로 지구 낮, 구름, 달을 WebP 품질 94로 변환했다. 3장 합계는 약 31.21 MB에서 8.34 MB로 줄었다. 재변환 시 아래 명령을 저장소 루트에서 실행한다. 일반 빌드는 인코더가 필요 없다.

```powershell
npm.cmd install --prefix reports/phase7 --no-save sharp@0.35.6
node -e "const sharp=require('./reports/phase7/node_modules/sharp');(async()=>{for(const n of ['earth_clouds','earth_daymap','moon'])await sharp('assets/originals/8k_'+n+'.jpg').resize(4096,2048).webp({quality:94}).toFile('public/maps/4k_'+n+'.webp')})()"
```

- Three.js 코어·WebGL·Astronomy Engine과 앱을 분리해 앱만 바뀔 때 라이브러리를 재사용한다. 천체별 지도는 필요할 때 받고 12초 이상 사용하지 않은 지도와 금성 구름 레이어의 GPU 텍스처와 이미지 비트맵을 해제한다. 기준 지구 지도와 공용 자원은 유지한다.
- 원반의 예상 화면 지름이 36픽셀 미만이면 32×20, 230픽셀 미만이면 80×48, 나머지는 192×128 구면 격자를 쓴다. 자동 해상도는 약 2초 구간에서 42 FPS 미만이면 한 단계 내리고 56 FPS를 넘는 구간이 5번 연속되면 올린다. 수동 선택은 낮음 60%, 보통 100%, 높음 장치 배율 최대 150%다. 로컬 장치에만 저장한다. 시계·천체력·관측 방향 계산은 이 배율을 사용하지 않는다.
- 해상도 전환 중 기존 은하수를 유지하고 새 비트맵을 받은 직후 교체한다. 두 원천 지도의 선형 밝기 차이를 고려해 8K 표시 광량에 4배를 적용했다. 측광 보정은 아니다. 지도·별·위성 자료는 HTTP 캐시를 재검증한다.
- 첫 실행과 탭 복귀 시 version.json의 리비전과 앱의 빌드 ID를 대조한다. 오래된 HTML에서 모듈을 받지 못한 경우에도 갱신 버튼을 제공한다. 새로고침은 공유 링크를 유지하지만 마지막으로 저장하지 않은 조작은 잃을 수 있다.
- WebGL 2 미지원, 초기 다운로드 실패와 컨텍스트 손실을 구분해 안내한다. 탭 비활성화와 컨텍스트 손실이 겹치면 두 조건이 모두 해소될 때 시계를 복구한다. 위성 자료 전환 중에는 기존 장면의 갱신을 멈춘다. 실패한 궤도 블록은 5초 후 다시 받고 늦게 도착한 이전 요청은 무시한다.

## 자료별 검토

[공개 출처 페이지](../credits.html)는 표시 설정에서 열 수 있다. UI 숨김 상태에서 상시 워터마크가 필요한 상업 자료는 사용하지 않았다. 내보낸 PNG에는 짧은 출처와 상세 iTXt 고지를 넣는다.

| 자료 | 확인한 용도와 처리 |
|---|---|
| [Solar System Scope](https://www.solarsystemscope.com/textures/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)에 따라 출처·링크·변경 사항을 표시했다. 지도 해상도·색·조명·구름 위치와 WebP 변환을 명시했다. |
| [NASA](https://www.nasa.gov/nasa-brand-center/images-and-media/)와 [JPL 이미지](https://www.jpl.nasa.gov/jpl-image-use-policy/) | 교육용 시뮬레이션으로 사용한다. 명왕성, 토성 위성 7개와 트리톤의 개별 이미지 번호 및 제작 기관을 표시한다. 타이탄의 USGS 표기를 추가했다. 로고·기관의 보증·인물 사진은 사용하지 않는다. |
| [NASA SVS](https://svs.gsfc.nasa.gov/help/) | [은하수](https://svs.gsfc.nasa.gov/4851/) 및 [별자리](https://svs.gsfc.nasa.gov/3895/)의 NASA/GSFC, Gaia DR2, 제작자와 별자리 도안 출처를 표시한다. 영상과 음악은 포함하지 않는다. |
| [D3-Celestial](https://github.com/ofrohn/d3-celestial) | 항성·별자리 이름을 추출하고 [BSD 3-Clause 전문](../public/d3-celestial-LICENSE.txt)을 제공한다. |
| [JPL SSD](https://ssd.jpl.nasa.gov/ftp/eph/satellites/bsp/)와 [NAIF](https://naif.jpl.nasa.gov/naif/rules.html) | 공개 위치 자료에서 계산한 SpaceLecture 자체 모행성 상대 위치 표본과 자전 계수를 사용한다. 수정 커널이나 SPICE 실행 코드의 재배포는 없다. [원천과 검증 범위](phase6.md)를 참조한다. |
| 라이브러리 | Vite가 배포용 licenses.txt에 Three.js·tiff·fflate·iobuffer의 MIT 고지를 수록한다. Astronomy Engine은 패키지 소스의 [MIT 고지 원문](../public/astronomy-engine-LICENSE.txt)을 별도로 배포한다. |

## 검증 재현

Windows 로컬 환경은 Node.js 24.19.0, npm 11.17.0이다. 별도 디렉터리에 소스와 잠금 파일을 복사하고 기존 node_modules를 공유하지 않았다. Chrome, Edge와 Playwright Firefox가 필요하다. Firefox를 저장소의 기존 캐시에 설치했다면 PLAYWRIGHT_BROWSERS_PATH를 해당 디렉터리로 지정한다.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd run verify:release
npm.cmd run verify:recovery
$env:BENCH_SECONDS='3'
foreach ($name in 'browser','scene','navigation','observation','planets','satellites','sky-directions','sky','phenomena','lessons') {
  npm.cmd run "verify:$name"
  if ($LASTEXITCODE -ne 0) {throw $name}
}
npm.cmd run verify:endurance
$env:BENCH='1'
npm.cmd run verify:performance
$env:ORBIT_BENCH='1'
npm.cmd run verify:performance
Remove-Item Env:BENCH,Env:ORBIT_BENCH
$env:PAGES_URL='https://graycat82.github.io/SpaceLecture/'
# 해당 게시본을 지정해 검사하려면 GITHUB_SHA에 배포된 코드의 SHA를 설정한다.
foreach ($channel in 'chrome','msedge','firefox') {
  $env:BROWSER=$channel
  npm.cmd run verify:release
  if ($LASTEXITCODE -ne 0) {throw $env:BROWSER}
}
Remove-Item Env:PAGES_URL,Env:BROWSER,Env:BENCH_SECONDS
```

## 복구 절차

1. 검증 단계가 실패하면 게시 작업은 시작하지 않는다. 공개 사이트의 version.json과 마지막 성공 실행의 SHA를 먼저 대조한다.
2. 게시 후 회귀가 확인되면 새 배포를 중단하고 정상 동작을 확인한 이전 실행의 github-pages 산출물과 SHA를 확인한다. 워크플로에서 30일간 보존한다. 남아 있는 정상 실행의 deploy 작업만 재실행하면 같은 정적 파일을 사용한다. 보존 기간이 지났거나 재실행할 수 없다면 정상 버전으로 되돌리는 새 커밋을 검토해 main에서 다시 검증한다. 강제 푸시는 하지 않는다.
3. 재배포 후 version.json, 첫 화면, 공유 링크, 은하수 교체와 구간 전환을 실제 주소에서 다시 확인한다. 최초 배포에는 직전 정상 버전이 없으므로 검증한 첫 빌드를 보관한다.

## 2026-12-16 검증 결과

### 계산과 사용자 흐름

- 로컬 별도 설치와 프로덕션 빌드, 타입 검사, Vitest 10개 파일 52건을 통과했다. 최종 로컬 dist는 110개 파일 299,554,315바이트다. 로컬 초기 전송은 약 20.80 MB에서 9.04 MB로 감소했고 개선본의 Chrome 첫 실행은 2.28초였다.
- 단계별 브라우저 검증 10종에서 시계와 좌표, 천체 접근·취소, 착륙·걷기·복귀, 표시 토글과 UI 숨김·복원, 위성·하늘·식·학습 장면을 확인했다. 중간 빌드에서 전체 실행 후 변경 영역의 회귀 검증을 반복했다. 마지막 궤도 최적화 후 배포 검사와 복구, 학습 장면 검사를 다시 통과했다.
- WebGL 2 미지원, 자료·모듈 실패, 버전 불일치, 탭 숨김과 컨텍스트 손실을 겹친 뒤 복구, 위성 구간 재시도 및 마지막 날짜 반영을 확인했다. 장애 시험의 강제 요청 차단은 정상 접속 오류 집계에서 제외한다.
- 공개 첫 빌드에서 느린 달 지도 로딩 중 공유 일식의 첫 화면에 태양이 노출됐다. 로컬에서 달 요청을 1.1초 지연해 재현했고 가림 천체를 먼저 준비하도록 수정했다. 첫 표면 프레임에서 원반 중심과 외곽의 적색 표본이 각각 253·132에서 32·132로 바뀌었다.
- [지표와 출몰](phase4.md), [행성](phase5.md), [위성](phase6.md), [천구](phase7.md), [식과 학습](phase8.md)의 기존 검증을 근거로 사용했다. 지구 중심 방향 45개 최대 15.592″, 동일 시간 척도의 해·달 최대 6.1″, 일식 6건의 최대 식 시각은 절대 차이 평균 2초, 최대 5초였다. 독립 ΔT를 쓴 2100-12-31 달은 68.284″로 60″를 초과한다. 위성 자료의 71개 경계에서 중첩 바이트를 대조했고, 별도의 보간 표본에서 위치 차이 0.412 km 미만, 방향 차이 0.027″ 미만이었다. 네레이드의 자전축은 가정값이다. 이번 단계에서는 외부 관측값을 새로 수집하지 않았다.
- 시간 드래그 중 궤도선의 181개 표본마다 선택 천체와 기준 천체만 계산하도록 변경했다. 1900·2025·2100년 10개 대상씩 30개 위치 벡터가 기존 전체 계산과 일치했다.

### 프레임 시간과 자원

Windows, Intel Core Ultra 7 255H, Arc 140T 내장 GPU, ANGLE D3D11, Chrome 159.0.8154.59에서 측정했다. 화면은 별도 표시가 없으면 1920×1080, DPR 1, 기본 자동 품질이다. 각 장면을 10초 예열한 후 requestAnimationFrame 간격을 60초씩 세 번 수집했다. 장시간 시험과 브라우저·빌드 일부가 동시에 실행되어 단독 사용과 차이가 있을 수 있다.

| 장면 | 평균 FPS | 중앙값 평균(ms) | P95 3회(ms) | 최대(ms) | 50ms 초과(총 횟수) |
|---|---:|---:|---:|---:|---:|
| 지구 저궤도 | 58.25 | 16.7 | 16.8 / 33.3 / 16.8 | 83.3 | 26 |
| 화성 일몰 | 59.93 | 16.7 | 16.8 / 16.8 / 16.8 | 33.3 | 0 |
| 개기일식 | 59.75 | 16.7 | 16.8 / 16.8 / 16.8 | 83.3 | 8 |
| 토성 고리 | 59.95 | 16.7 | 16.8 / 16.8 / 16.8 | 17.9 | 0 |
| 목성 위성 그림자 | 59.95 | 16.7 | 16.8 / 16.8 / 16.8 | 17.8 | 0 |
| 지구 근접 궤도선 | 59.95 | 16.7 | 16.8 / 16.8 / 16.8 | 17.6 | 0 |
| 궤도 표시 중 시간 드래그 · 개선 전 | 53.69 | 16.7 | 33.3 / 33.4 / 33.5 | 83.5 | 293 |
| 은하수 끔 | 59.95 | 16.7 | 16.8 / 16.8 / 16.8 | 17.2 | 0 |
| 은하수 4K | 59.95 | 16.7 | 16.8 / 16.8 / 16.8 | 17.5 | 0 |
| 은하수 4K · 낮음 | 59.95 | 16.7 | 16.8 / 16.8 / 16.9 | 18.6 | 0 |
| 지구 궤도 · 4억 km | 59.94 | 16.7 | 16.8 / 16.8 / 16.8 | 33.4 | 0 |
| 지구 일몰 | 59.95 | 16.7 | 16.8 / 16.8 / 16.8 | 33.4 | 0 |
| 3840×2160 지구 | 59.94 | 16.7 | 16.8 / 16.8 / 16.8 | 33.3 | 0 |
| 궤도 표시 중 시간 드래그 · 개선 후 | 59.94 | 16.7 | 16.8 / 16.8 / 16.8 | 33.3 | 0 |
| 전체 지구 궤도 · 5억 km | 59.95 | 16.7 | 16.8 / 16.8 / 16.8 | 17.8 | 0 |

기본 10개 장면과 연속 재생은 9단계 중간 빌드에서 측정했다. 이후 번들 분리, 복구 처리, 8K 밝기와 첫 일식 로딩이 변경됐다. 마지막 두 행은 최종 코드에서 ORBIT_BENCH로 다시 측정했다. 춘분 장면에서 궤도선을 켜고 시간 슬라이더를 매 프레임 ±10시간 범위로 움직였다. 추가 측정은 4억 km에서 일부 잘린 궤도, 일식 장면에서 다음 일몰로 이동한 지구, 하지 장면의 UHD 뷰포트다. 최종 전체 궤도는 태양 기준 +Z 방향 5억 km에서 화면 안에 들어옴을 확인했다.

- 1280×720에서 1초당 1시간으로 1,825.65초간 연속 재생했다. 지구에서 화성·목성·토성·해왕성·금성을 4순환하며 20회 왕복했다. 지구 복귀 시 텍스처 7~14개, 이후 순항 시 4~5개, 지오메트리 7개를 유지했다. 예외와 지속 증가가 없었다.
- RGBA8과 밉맵을 가정한 텍스처 한 장의 메모리는 2K 약 10.7 MiB, 4K 42.7 MiB, 8K 170.7 MiB다. 교체 중 두 은하수 지도가 공존할 수 있다. 드라이버의 실제 할당량이나 GPU 전체 사용량은 측정하지 않았다.
- 8K 요청을 500ms 지연하고 매 프레임 픽셀을 읽었다. 보정 전 녹색 표본 합이 12,835에서 6,256으로 낮아졌다. 보정 후 시작 12,835, 최소 및 종료 12,790이었다. 검은 화면은 관찰되지 않았으나 교체 시 프레임 간격은 최대 483.9ms였다. 끊김에 민감하면 4K 유지를 권한다.
- 1080p에서 대체로 60 FPS에 근접했으나 지구 저궤도 등의 모든 프레임에서 목표를 유지하지는 못했다. 낮음은 렌더링 배율만 낮춘다. 품질별 행성 지도를 별도로 제작하지 않았다. 다른 GPU·모바일, 실제 4K 모니터와 장시간 전체 VRAM 변화는 미검증이다.

### 공개 배포

- [첫 게시](https://github.com/graycat82/SpaceLecture/actions/runs/49739981495) d341f76을 세 브라우저로 열었다. 초기 요청은 8,744,840바이트였다. [첫 산출물](https://github.com/graycat82/SpaceLecture/actions/runs/49739981495/artifacts/16972192057)을 로컬 reports/phase9/github-pages-d341f76.zip에도 보존했다. 276,919,095바이트, SHA-256 `66e682761e6f4e15d6fba21708daab845cb6c6b863f87d7acaf45e31b1dd497c`가 GitHub 값과 일치한다. 위 일식 첫 프레임 문제를 포함하므로 복구 시 주의한다.
- [일식 수정](https://github.com/graycat82/SpaceLecture/actions/runs/49740913135) 214939e은 검증 통과 후 게시가 진행 상태에 머물러 작업 제한 10분에 취소됐다. 당시 공개 사이트는 첫 버전을 유지했다. 이 변경은 다음 빌드에도 포함된다. 실제 서비스 롤백은 실행하지 않았다.
- [최종 검증 및 게시](https://github.com/graycat82/SpaceLecture/actions/runs/49742215505)가 성공했다. [산출물](https://github.com/graycat82/SpaceLecture/actions/runs/49742215505/artifacts/16973148426)은 276,918,899바이트로 GitHub SHA-256은 `e85465d64a632c80ae21a8cc340deacb3a3e30f4faffb5d6ae054eef09f31c53`이다. [공개 버전](https://graycat82.github.io/SpaceLecture/version.json)이 코드 커밋 `cb57cec4ce1e5f6f4ab968720af1259ab3b4b9f3`과 일치했다. 문서만 바꾸면 이 버전은 유지된다.

| Windows 브라우저 | 첫 실행 | 초기 전송(바이트) | 요청·콘솔·미처리 오류 |
|---|---:|---:|---:|
| Chrome 159.0.8154.59 | 2.680초 | 8,745,012 | 0 |
| Edge 159.0.4402.55 | 1.758초 | 8,745,012 | 0 |
| Playwright Firefox 162.0 | 3.170초 | 8,745,012 | 0 |

각각 새 브라우저 컨텍스트 1120×720에서 한 번씩 측정했다. 초기 전송은 첫 준비 시점까지 Resource Timing의 transferSize 합이다. 새로고침, 공유 링크로 2024-04-08 18:40:01 UTC 정지·망원 복원, 은하수 4K → 8K → 끔, 1900년과 2100년 이동, 토성 장면과 출처 페이지를 확인했다. 세 브라우저에서 궤도 블록 45·44·0·71·41을 받았고 404·CORS 오류가 없었다. 일식 첫 프레임 수치가 모두 32·132였으며 일식 및 토성 캡처 6장을 대조했다. 로컬 결과는 reports/phase9/pages-{chrome,msedge,firefox}에 남겼다.
