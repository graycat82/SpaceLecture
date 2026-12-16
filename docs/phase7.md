# 7단계 · 항성, 은하수, 별자리와 현상 연출

## 관측 방법

표시 설정의 **밤하늘**에서 항성, 은하수, 별자리 선과 이름을 개별 선택한다. 은하수 기본 해상도는 4K이며 처음에는 꺼져 있다. **은하수 8K**를 선택하면 은하수를 켜고 고해상도 지도를 요청한다. 장치의 최대 텍스처 크기가 작거나 8K 로딩이 실패하면 4K로 전환하며 현재 상태를 설정에 표시한다.

- [지구와 은하 중심 방향 예시](../index.html?utc=2025-06-18T00:00:00.000&angle=0.18&range=15)에서 은하수를 켜고 H로 화면 정보를 숨길 수 있다. 이 링크는 앱을 호스팅한 환경에서 사용한다.
- 천구 좌표를 켜면 적경 1시간·적위 15° 간격의 격자와 시선 중앙의 J2000 적경·적위를 표시한다. 최소 표시와 전체 숨김은 안내선·이름·좌표를 함께 감춘다.
- 기본 관측 모드는 관측 등급의 순서와 색을 화면에 맞게 압축한다. 감상용 색 강조는 밝기와 채도만 바꾼다. 어느 모드도 측광 기기처럼 보정되지 않았다. 낮에는 대기의 산란과 태양 고도에 따라 별빛을 줄이고, 지구에서는 달의 위상·고도와 일식을 반영한다. 역광은 시선과 태양 사이 각도에 따라 감쇠한다.
- **현상 연출**은 기본으로 끈다. 실제 비율로 선택한 천체에 접근하면 [태양의 홍염](https://science.nasa.gov/earth/earth-observatory/prominence-from-the-solar-dynamics-observatory-43717/), [지구 야간 극광](https://science.nasa.gov/science-research/planetary-science/bullet2/), [이오의 화산 분출](https://science.nasa.gov/photojournal/eruption-of-pele/), [엔셀라두스의 남극 분출](https://science.nasa.gov/asset/webb/enceladus-torus-and-plume/)을 모사한다. 입자 궤적, 밝기와 발생 장소는 설명용이다. 시뮬레이션을 일시정지해도 연출은 움직이며 출몰 계산이나 조도에 영향을 주지 않는다.

## 데이터와 좌표계

1. [D3-Celestial 데이터 형식](https://github.com/ofrohn/d3-celestial/blob/master/data/readme.md)에 따라 [항성 자료](https://github.com/ofrohn/d3-celestial/blob/master/data/stars.6.json)에서 Hipparcos 번호, 적경·적위, 겉보기 등급, B−V를 추출했다. 6등급까지 5,044개를 하나의 점 집합으로 그린다. 색지수가 비어 있는 2개는 중립색이다. [별자리 이름](https://github.com/ofrohn/d3-celestial/blob/master/data/constellations.json)은 88종이며 뱀자리의 분리된 두 영역을 포함해 표시 위치 89개다. [BSD 3-Clause 고지](../public/d3-celestial-LICENSE.txt)를 배포한다.
2. [NASA SVS Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/)의 밝은 Hipparcos·Tycho 항성이 제외된 적도 좌표판을 사용한다. 기존 통합 별 지도를 교체했다. 기본 점광원과 은하수 사이의 중복이 줄지만 6등급보다 어두운 모든 별을 개별 재현하지 않는다. 별자리 선은 [기존 NASA 자료](https://svs.gsfc.nasa.gov/3895/)를 유지한다. [SVS 이용 안내](https://svs.gsfc.nasa.gov/help/)와 [크레딧](../credits.html)을 참조한다.
3. J2000에서 +X는 적경 0h, +Y는 6h, +Z는 천구 북극이다. 좌우 중심이 0h이고 왼쪽으로 적경이 증가한다. 화면 위가 북쪽인 지도에서 이미지의 위쪽 원점을 GPU의 아래쪽 원점으로 한 번만 바꾼다. [셰이더](../src/sky.frag)는 적경 12h의 경계에서 텍스처 미분을 한 주기 안으로 보정한다.
4. 카메라는 원점에 있고 태양계 천체만 카메라 상대 위치로 이동한다. 지면에서는 천체 자세와 현지 지평 기준을 카메라에 한 번 적용한다. 천구의 별도 일주 운동, 장기 고유운동, 시차, 항성의 광행차와 개별 대기 굴절은 적용하지 않는다. 화면 중앙 좌표는 천구 방향이며 천체의 표면 좌표가 아니다.

## 기준 방향과 오차

[검증 코드](../tests/sky.test.ts)는 [북극성](https://en.wikipedia.org/wiki/Polaris), 시리우스와 [은하 좌표 원점](https://docs.astropy.org/en/stable/coordinates/galactocentric.html) 방향을 사용한다. 2025-01-01 00·06·12·18시 UTC를 UT1로 근사한다. 지구 서울(37.5665°, 126.978°)·시드니(−33.8688°, 151.2093°), 달(0°, 0°), 화성(−17.15344°, 158.05771°)에서 1.7m 높이의 기하학적 방향을 대조했다. 독립 시계의 Skyfield ITRS와 CSPICE PCK00011을 사용했다.

| 관측지 | 표본 | 최대 고도차 | 최대 방위각차 | 카메라 최대 각거리 |
|---|---:|---:|---:|---:|
| 지구 남북반구 | 24 | 0.000044° | 0.000068° | 0.000044° |
| 달 | 12 | 0.000796° | 0.000862° | 0.000804° |
| 화성 | 12 | 0.020595° | 0.076103° | 0.021528° |

추가로 1900~2100년 10년 간격과 2100년 말, 2026년 매월 첫날을 검사했다. UT1과 TT를 공급자 간 일치시켜 자세 계산을 분리한 306개 방향의 평균 오차는 0.00000277°, 95백분위 0.00001198°, 최대 0.00001781°였다. 최댓값은 2060-01-01 00시 UTC 지구에서의 북극성이다. 장기 실제 천체의 고유운동과 시계 예측 오차를 포함한 값은 아니다.

WebGL 화면에서 북극성·시리우스 중심부의 녹색 채널은 항성을 껐을 때보다 각각 최대 135·249단계 밝았다. 카메라 위치 벡터를 2배로 늘려도 두 중심부의 차이는 0이었다. 4K 지도를 독립적으로 투영해 화면과 비교한 녹색 채널 평균 절대차(0~255)는 다음과 같다. 네 시야 모두 올바른 방향에서 차이가 가장 작았다.

| 시야 | 정상 | 좌우 반전 | 상하 반전 |
|---|---:|---:|---:|
| 은하 중심 | 1.35 | 19.82 | 17.96 |
| 적경 12h 이음새 | 1.29 | 6.72 | 17.43 |
| 북쪽 하늘 | 1.29 | 6.52 | 9.47 |
| 적경 0h | 0.98 | 2.39 | 9.26 |

## 성능

Intel Core Ultra 7 255H, Intel Arc 140T 내장 그래픽, ANGLE D3D11, Chrome 159.0.8154.59, 1920×1080, 화면 배율 100%에서 Vite 미리보기로 측정했다. 고정된 지구 장면에서 각 조건마다 10초 준비 후 60초 3회, requestAnimationFrame 시각 차이를 집계했다. 현상 연출, 감상용 색 강조와 별자리 안내는 껐다. 전송량은 브라우저의 리소스 기록이며 로컬 로드 시간은 실제 GitHub Pages 접속 속도를 나타내지 않는다.

| 은하수 | 평균 FPS | 중앙값(ms) | 95백분위 3회(ms) | 최대(ms) | GPU 추가 추정 | 추가 전송 | 설정 전환 시간 |
|---|---:|---:|---|---:|---:|---:|---:|
| 끔 | 59.95 | 16.7 | 17.2 / 17.1 / 17.0 | 18.8 | 0 | 0 | — |
| 4K | 59.95 | 16.7 | 16.9 / 16.9 / 16.9 | 18.1 | 42.7 MiB | 2.63 MB | 488 ms |
| 8K | 59.95 | 16.7 | 16.9 / 17.0 / 17.0 | 18.0 | 170.7 MiB | 8.89 MB | 1,116 ms |

- 9회 모두 50ms 초과 프레임은 없었다. 설정 전환 시간은 패널 열기부터 이미지 준비 후 패널 닫기까지이며 안정 상태의 프레임 집계에서는 제외했다. 4K·8K는 배경 이미지의 해상도다.
- 은하수 한 장의 RGBA8 크기에 밉맵을 포함해 약 4/3을 곱했다. 공통 항성 정점 버퍼는 약 0.135 MiB다. 전체 GPU 메모리와 교체 순간의 최대 사용량은 측정하지 않았다. 8K의 메모리 부담을 고려해 사용자가 선택할 때만 불러온다.
- 최종 빌드의 짧은 재검사에서 초기 준비 1.40초, 전송 20.80 MB, 초기 은하수 요청 0건이었다. 배포물은 322.40 MB로 각각 25 MB와 500 MB 목표를 충족했다. 다른 장치·브라우저와 실제 Pages 환경은 검증하지 않았다.

## 검증 결과

단위 테스트 41건과 프로덕션 빌드가 통과했다. Vite의 500 kB 초과 청크 경고는 남아 있다. 장시간 측정 9회 저장 후 숨김 상태 검사에서 잘못된 선택자를 발견해 수정했다. 최종 빌드에서 짧은 측정과 함께 안내 표시·숨김, 설정 복원, 로딩 취소를 재검사했다. 네 천체의 연출 켜기·움직임·끄기와 기존 장면 회귀 검사도 통과했다. 8K 요청을 의도적으로 차단했을 때 네트워크 오류가 기록되고 4K로 복구됐다.

## 재현

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run verify:sky-directions
npm.cmd run verify:phenomena
npm.cmd run verify:sky
npm.cmd run verify:scene
$env:BENCH='1'
npm.cmd run verify:sky
Remove-Item Env:BENCH
```

일반 실행은 배포 파일만 사용한다. 다음 절차는 원본 자료를 다시 가공할 때만 필요하다.

- `reports/phase7/`에 [4K EXR](https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/milkyway_2020_4k.exr), [8K EXR](https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/milkyway_2020_8k.exr)을 각각 `4k.exr`, `8k.exr`로 두고 D3-Celestial의 `stars.6.json`, `constellations.json`, `LICENSE`를 둔다.
- `npm.cmd install --prefix reports/phase7 --no-save sharp@0.35.6` 후 `node scripts/sky-data.mjs 4k 8k`로 WebP와 항성 자료를 만든다. Three.js EXRLoader의 선형 RGB를 sRGB 8비트로 변환하고 WebP 품질 90으로 인코딩한다.
- 기존 검증 환경의 Skyfield·SpiceyPy·NumPy, `reports/pck00011.tpc`와 Node.js를 사용해 `python scripts/sky-samples.py`로 기준 표본을 재생성한다.
