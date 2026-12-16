# 12단계 · 위성 지도와 자세 검증

2026-12-16 · 로컬 프로덕션 빌드. [6단계](phase6.md)의 달 1개, NASA 지도 8개, 추정 무늬 13개에서 출발했다. 이번에는 11개를 실제 탐사 자료 기반 지도로 전환했다. 지도가 있는 20개 중 7개는 북쪽 자료 공백에 별도 마스크를 적용한다. 나머지 두 위성은 전역 추정이다.

## 위치·자세·형상

위치와 자세는 [궤도 공급자](../src/orbits.ts)와 [PCK 계수·형상](../src/satelliteData.json)에 유지하고 표면은 [지도 목록](../src/atlases.json)으로 분리했다. 번호는 NAIF ID, 반축은 고정축 X/Y/Z 순서다. 위치 오차는 모행성 상대 벡터의 기존 16개 표본 재검사 최댓값이다. 달은 별도 4시점 비교이며 다른 위성 보간 오차와 직접 비교할 수 없다. 자전일은 기준 자전율 W₁에서 구한 부호 있는 360/W₁, 항은 극 또는 경도에 적용하는 주기항 수다. 마지막 열은 2025-01-01부터 한 공전을 32등분해 본 모행성 방향과 고정 +X축 사이의 최대 각도다.

| 위성 | 번호 | 위치 | km 오차 | 반축 km | 자전일 | 항 | 모행성 방향 ° |
|---|---:|---|---:|---|---:|---:|---:|
| 달 | 301 | Astronomy Engine | 11.32 | 1737.4 구 | 27.32166 | 칭동 | 8.66 |
| 포보스 | 401 | MAR099 | 0.000702 | 13/11.4/9.1 | 0.318910 | 5 | 2.89 |
| 데이모스 | 402 | MAR099 | 0.001002 | 7.8/6/5.1 | 1.262441 | 5 | 0.03 |
| 이오 | 501 | JUP365 | 0.015597 | 1829.4/1819.4/1815.7 | 1.769138 | 2 | 0.85 |
| 유로파 | 502 | JUP365 | 0.029729 | 1562.6/1560.3/1559.5 | 3.551181 | 4 | 2.66 |
| 가니메데 | 503 | JUP365 | 0.081276 | 2631.2/2631.2/2631.2 | 7.154553 | 3 | 2.59 |
| 칼리스토 | 504 | JUP365 | 0.204439 | 2410.3/2410.3/2410.3 | 16.689018 | 3 | 1.67 |
| 미마스 | 601 | SAT441 | 0.009035 | 207.8/196.7/190.6 | 0.942422 | 2 | 10.49 |
| 엔셀라두스 | 602 | SAT441 | 0.008716 | 256.6/251.4/248.3 | 1.370218 | 0 | 4.45 |
| 테티스 | 603 | SAT441 | 0.011278 | 538.4/528.3/526.3 | 1.887803 | 2 | 1.02 |
| 디오네 | 604 | SAT441 | 0.012951 | 563.4/561.3/559.6 | 2.736916 | 0 | 1.03 |
| 레아 | 605 | SAT441 | 0.017772 | 765/763.1/762.4 | 4.517503 | 1 | 2.90 |
| 타이탄 | 606 | SAT441 | 0.051883 | 2575.15/2574.78/2574.47 | 15.945448 | 0 | 5.39 |
| 이아페투스 | 608 | SAT441 | 0.496938 | 745.7/745.7/712.1 | 79.330850 | 0 | 6.06 |
| 미란다 | 705 | URA182 | 0.004616 | 240.4/234.2/232.9 | -1.413479 | 4 | 1.42 |
| 아리엘 | 701 | URA182 | 0.008476 | 581.1/577.9/577.7 | -2.520379 | 2 | 0.87 |
| 움브리엘 | 702 | URA182 | 0.011895 | 584.7/584.7/584.7 | -4.144176 | 2 | 1.36 |
| 티타니아 | 703 | URA182 | 0.017899 | 788.9/788.9/788.9 | -8.705865 | 1 | 1.05 |
| 오베론 | 704 | URA182 | 0.030679 | 761.4/761.4/761.4 | -13.463232 | 1 | 0.98 |
| 트리톤 | 801 | NEP098 | 0.017668 | 1352.6/1352.6/1352.6 | -5.876854 | 9 | 2.78 |
| 네레이드 | 802 | NEP105/098 | 0.238114 | 170/170/170 | 0.483083 | 0 | 176.45 |
| 프로테우스 | 808 | NEP098 | 0.004313 | 218/208/201 | 1.122315 | 2 | 2.78 |

- [CSPICE와 PCK00011](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc)에서 얻은 본초자오선과 극 벡터를 별도로 대조했다. 달은 [40시점](../tests/fixtures/lunar-axes.json), 나머지 20개는 [각 16시점](../tests/fixtures/satellites.json)이다. 최대 오차는 본초자오선 0.00000121°, 극 0.00000086° 이내로 0.1° 기준을 통과했다. 이는 같은 표준 자세 모델의 구현 차이다. 특히 미마스의 모행성 방향 편차와 장기 자전율 오차를 실제 물리 칭동으로 해석하면 안 된다.
- 달의 지구 직하 경도는 −5.55°~+5.17°였다. 트리톤은 32시점 모두 해왕성 극과 실제 자전 각속도 벡터의 내적이 음수였다. [네레이드 K2 연구](https://academic.oup.com/mnras/article/457/3/2908/2588900)의 11.594±0.017시간은 사용하되 해왕성 극과 J2000 경도 0°는 가정이다. 절대 자세 오차 집계에서 제외하고 정보창 고지를 검사했다.
- 명왕성은 [Horizons PLU060 비교](https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=999&CENTER=500%409&MAKE_EPHEM=YES&EPHEM_TYPE=VECTORS&REF_PLANE=FRAME&VEC_TABLE=1&CSV_FORMAT=YES&START_TIME=2025-01-01&STOP_TIME=2025-01-08&STEP_SIZE=12h)에서 2025-01-01~08 TDB 12시간 간격의 [15개 표본](../tests/fixtures/pluto-offset.json)을 얻었다. 999 본체와 9 질량중심 사이의 J2000 벡터를 −2126 km 고정 X축 근사와 비교한 차이는 55.18~56.76 km였다. 7일 표본에 맞춘 상수 수정은 하지 않았다. 명왕성계 정밀 관측에는 별도 상대 궤도가 필요하다.
- [목성계](https://fdp.astrogeology.usgs.gov/fdp/jupiter/), [화성계](https://fdp.astrogeology.usgs.gov/fdp/mars/), [포보스 형상 연구](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/dsk/satellites/willner_etal_phobos.pdf), [천왕성계](https://fdp.astrogeology.usgs.gov/fdp/uranus/) 자료를 검토했다. 불규칙 형상의 정밀 메시를 표시에만 적용하면 지표 선택과 지평선이 어긋난다. 기존 3축 타원체를 렌더링·광선 교차·착륙·법선·지평선에 계속 사용한다. 향후 같은 좌표계의 지형과 충돌·가림 연산을 함께 확보하면 교체한다.

## 표면 자료와 재검토 조건

표의 연도는 PIA의 지도 판본 또는 JPL 원자료의 탐사 시기다. 제작일 미공개 자료는 탐사 시기와 구분한다. 비율은 WebP 알파로 제외한 **원통 지도 픽셀 비율**이며 면적이나 관측 완전성이 아니다. 대시에는 명시적 공백 마스크가 없다. 명암이 보간된 영역과 미세 지형은 확인되지 않았다.

| 위성 | 원본 ID | 시기 | 배포 해상도 | 마스크 | 미검증·추정 영역 |
|---|---|---|---|---:|---|
| 달 | [8k_moon](https://www.solarsystemscope.com/textures/) | SSS · 미상 | 4096×2048 | — | 지형 고도·원색 미검증 |
| 포보스 | [mar1kuu2](https://space.jpl.nasa.gov/tmaps/pix/mar1kuu2.jpg) | Viking · 1970년대 | 1440×720 | — | 충돌구 주변과 양극 왜곡 |
| 데이모스 | [mar2kuu2](https://space.jpl.nasa.gov/tmaps/pix/mar2kuu2.jpg) | Viking · 1970년대 | 1440×720 | — | 동쪽 저해상도·극지 공백 |
| 이오 | [jup1vss2](https://space.jpl.nasa.gov/tmaps/pix/jup1vss2.jpg) | Voyager/Galileo · 1979~2003 | 1440×720 | — | 화산의 시기별 변화·극지 |
| 유로파 | [jup2vuu2](https://space.jpl.nasa.gov/tmaps/pix/jup2vuu2.jpg) | Voyager · 1979 | 1440×720 | — | 빙각 균열과 저해상도 경계 |
| 가니메데 | [jup3vuu2](https://space.jpl.nasa.gov/tmaps/pix/jup3vuu2.jpg) | Voyager · 1979 | 1440×720 | — | 저해상도 남극·명암 경계 |
| 칼리스토 | [jup4vuu2](https://space.jpl.nasa.gov/tmaps/pix/jup4vuu2.jpg) | Voyager · 1979 | 1440×720 | — | 극지와 동쪽 띠 보간 |
| 미마스 | [PIA17214](https://images.nasa.gov/details/PIA17214) | 2017-06 | 1920×960 | — | Herschel 부근 경계 |
| 엔셀라두스 | [PIA12564](https://images.nasa.gov/details/PIA12564) | 2010-02 | 1920×960 | — | 남극 균열 변화 |
| 테티스 | [PIA14931](https://images.nasa.gov/details/PIA14931) | 2012-06 | 1920×960 | — | Odysseus 명암 |
| 디오네 | [PIA12814](https://images.nasa.gov/details/PIA12814) | 2010-10 | 1920×960 | — | 절벽과 저대비 지역 |
| 레아 | [PIA14928](https://images.nasa.gov/details/PIA14928) | 2012-03 | 1920×960 | — | 모자이크 경계 |
| 타이탄 | [PIA19658](https://images.nasa.gov/details/PIA19658) | 2015-06 | 1774×887 | 1.12% | 북반구 회색 공백·대기 |
| 이아페투스 | [PIA11116](https://images.nasa.gov/details/PIA11116) | 2008-05 | 1782×891 | — | 선행 반구 명암 강조 |
| 미란다 | [ura5vuu2](https://space.jpl.nasa.gov/tmaps/pix/ura5vuu2.jpg) | Voyager · 1986 | 1440×720 | 56.72% | 북부 공백·고위도 왜곡 |
| 아리엘 | [ura1vuu2](https://space.jpl.nasa.gov/tmaps/pix/ura1vuu2.jpg) | Voyager · 1986 | 1440×720 | 61.13% | 북부 공백·남극 명암 |
| 움브리엘 | [ura2vuu2](https://space.jpl.nasa.gov/tmaps/pix/ura2vuu2.jpg) | Voyager · 1986 | 1440×720 | 58.70% | 북부 공백·Skynd 경계 |
| 티타니아 | [ura3vuu2](https://space.jpl.nasa.gov/tmaps/pix/ura3vuu2.jpg) | Voyager · 1986 | 1440×720 | 62.11% | 북부 공백·Ursula 경계 |
| 오베론 | [ura4vuu2](https://space.jpl.nasa.gov/tmaps/pix/ura4vuu2.jpg) | Voyager · 1986 | 1440×720 | 61.17% | 북부 공백·암부 |
| 트리톤 | [PIA18668](https://images.nasa.gov/details/PIA18668) | Voyager · 2014판 | 1920×960 | 38.58% | 북부 공백·색 재구성 |
| 네레이드 | 전역 추정 | K2 · 2016 논문 | 절차 생성 | 전역 | 영상·극·기준 경도 부족 |
| 프로테우스 | 전역 추정 | Voyager · 1989 | 절차 생성 | 전역 | 일부 근접 영상만 확보 |

- 달은 Solar System Scope [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)의 기존 축소본이다. 별도 보관한 8k_moon.jpg의 SHA-256은 `D1875BCEC83588CA25E4802E576F6BB9F88B39E1E403CB41FF55867419C54796`이다. 12단계 입력은 기존 4k WebP다.
- [화성](https://space.jpl.nasa.gov/tmaps/mars.html)·[목성](https://space.jpl.nasa.gov/tmaps/jupiter.html)·[천왕성](https://space.jpl.nasa.gov/tmaps/uranus.html) 위성은 NASA/JPL-Caltech·USGS 원통 지도다. 이오는 David Seal의 Galileo 색 결합판, 그 외에는 흑백 모자이크다. 화성계는 갈색, 유로파는 크림색, 가니메데·칼리스토는 갈색 계열로 채색하고 움브리엘·오베론은 밝기를 낮췄다. [JPL 사용 조건](https://www.jpl.nasa.gov/jpl-image-use-policy/)과 [지도 한계](https://space.jpl.nasa.gov/tmaps/)를 적용했다. 출처를 명시하고 기관 로고와 보증 표시는 사용하지 않는다.
- 기존 토성 지도는 NASA/JPL·Space Science Institute의 Cassini 자료다. 타이탄은 USGS 참여 근적외선 지도에 주황색을 적용했고, 이아페투스는 명암을 강조했다. 트리톤은 NASA/JPL-Caltech·LPI/Paul Schenk의 Voyager 2 자료다. 개별 링크와 저작자 표기는 [출처 화면](../credits.html)과 PNG iTXt에 포함한다.
- [네레이드](https://science.nasa.gov/resource/nereid/)와 [프로테우스](https://science.nasa.gov/neptune/moons/proteus/)는 가용 영상의 범위와 해상도가 제한된다. 좌표계와 재배포 조건이 확인된 전역 지도를 확보한 뒤 교체한다. 다른 각 위성도 표에 적은 미검증 영역을 포함한 관측 범위 마스크나 최신 제어점 지도가 공개되면 같은 절차로 재검사한다.

## 정렬·변환

1. 북쪽이 위인 원통 지도를 기준으로 왼쪽 −180°, 중앙 0°, 오른쪽 +180°로 통일한다. 서경은 부호를 바꾸고 동경은 ±180°로 감싼다. 브라우저 디코딩 때 Y를 한 번 뒤집는다. U는 반복하고 V는 극에서 제한한다. 경도 경계에서 미분값을 짧은 방향으로 감싸 거친 밉맵이 나타나는 현상을 줄인다.
2. [원본 영역](../src/atlases.json)의 좌상단과 크기는 픽셀 단위다. 이아페투스는 (75,63)에서 1782×891, 타이탄은 (87,96)에서 1774×887로 주석을 잘라내고 타이탄만 887픽셀 순환 이동했다. 기존 지도에서 셰이더가 근사한 테두리 보정은 제거했다.
3. [변환 스크립트](../scripts/atlas-build.mjs)는 Chrome 159.0.8154.59 Canvas WebP 품질 0.96으로 변환한다. 천왕성계와 트리톤은 위에서 이어지는 검은 공백을, 타이탄은 북부의 균일한 회색 구역을 별도 알파 채널로 기록한다. 타이탄 마스크는 회색 부분만 검출하며 [NASA의 관측 공백](https://images.nasa.gov/details/PIA19658) 전체나 보간 구역을 확정하지 않는다. 지도별 변환 전후 [SHA-256 및 마스크 크기](atlas-checksums.json)를 남겼다. 기존 JPG와 달 WebP를 그대로 쓰는 행은 배포 입력과 출력 해시가 같다.
4. [우주](../src/surface.frag)와 [지면](../src/ground.frag) 모두 타원체 축척을 적용한 실제 표면점에서 [지도](../src/moon.glsl)를 조회한다. 지형지물은 위성 중심 방향, 착륙·보행은 표면 법선 기준이다. 비구형 천체에서는 위도뿐 아니라 경도도 다를 수 있다. 지점을 선택한 후 정보창에서 지도 기준 좌표를 따로 확인할 수 있다.

## 지형지물과 클릭 대조

[IAU/USGS KML](https://planetarynames.wr.usgs.gov/GIS_Downloads)의 동경과 행성 중심 위도에서 [40개 기준점](../tests/fixtures/landmarks.json)을 추출했다. 1280×800, 시야각 38°, 반지름 4배 거리, 고정 노출, 대기 끔으로 8개 위상 중 태양 입사에 유리한 시각을 골랐다. ① 화면 중심 ② 카메라를 0.075 rad 돌린 후 가장 가까운 정수 화면 픽셀에서 클릭했다. 중앙에서는 표시 정밀도 0.00001° 안에서 동일했다. 표의 수치는 ②의 결과이며 픽셀 차이는 각 지도의 원통 투영에서 경계 순환을 적용한 유클리드 거리다.

| 위성 | 기준 지형 | 참조 동경 / 위도 ° | 클릭 동경 / 위도 ° | 각거리 ° | 지도 px |
|---|---|---|---|---:|---:|
| 달 | [Tycho](https://planetarynames.wr.usgs.gov/Feature/6163) | -11.2153 / -43.2958 | -11.27214 / -43.28531 | 0.04268 | 0.658 |
| 달 | [Copernicus](https://planetarynames.wr.usgs.gov/Feature/1296) | -20.0786 / 9.6209 | -20.12182 / 9.6232 | 0.04267 | 0.492 |
| 포보스 | [Stickney](https://planetarynames.wr.usgs.gov/Feature/5707) | -49 / 1 | -49.04486 / 0.98478 | 0.04737 | 0.189 |
| 포보스 | [Drunlo](https://planetarynames.wr.usgs.gov/Feature/14258) | -92 / 36.5 | -92.06836 / 36.4853 | 0.05689 | 0.280 |
| 데이모스 | [Voltaire](https://planetarynames.wr.usgs.gov/Feature/6431) | -3.5 / 22 | -3.54985 / 21.98762 | 0.04785 | 0.205 |
| 데이모스 | [Swift](https://planetarynames.wr.usgs.gov/Feature/5789) | 1.8 / 12.5 | 1.75558 / 12.49027 | 0.04445 | 0.182 |
| 이오 | [Loki Patera](https://planetarynames.wr.usgs.gov/Feature/3459) | 51.2136 / 13.0083 | 51.16959 / 13.00866 | 0.04288 | 0.176 |
| 이오 | [Pele](https://planetarynames.wr.usgs.gov/Feature/4638) | 104.72 / -18.71 | 104.67484 / -18.70573 | 0.04299 | 0.181 |
| 유로파 | [Pwyll](https://planetarynames.wr.usgs.gov/Feature/4878) | 88.6 / -25.2 | 88.55274 / -25.20054 | 0.04277 | 0.189 |
| 유로파 | [Manannan](https://planetarynames.wr.usgs.gov/Feature/3622) | 120.3 / 3.1 | 120.25748 / 3.09512 | 0.04274 | 0.171 |
| 가니메데 | [Galileo Regio](https://planetarynames.wr.usgs.gov/Feature/2076) | -127 / 45 | -127.06005 / 44.99572 | 0.04268 | 0.241 |
| 가니메데 | [Marius Regio](https://planetarynames.wr.usgs.gov/Feature/3716) | 172.3 / 2.5 | 172.25831 / 2.4907 | 0.04268 | 0.171 |
| 칼리스토 | [Valhalla](https://planetarynames.wr.usgs.gov/Feature/6284) | -56 / 14.7 | -56.044 / 14.69686 | 0.04268 | 0.176 |
| 칼리스토 | [Asgard](https://planetarynames.wr.usgs.gov/Feature/420) | -139.9 / 32.2 | -139.95042 / 32.19882 | 0.04268 | 0.202 |
| 미마스 | [Herschel](https://planetarynames.wr.usgs.gov/Feature/2478) | -111.76 / -1.38 | -111.80525 / -1.3755 | 0.04546 | 0.243 |
| 미마스 | [Arthur](https://planetarynames.wr.usgs.gov/Feature/403) | 163.96 / -35.4 | 163.90557 / -35.39536 | 0.04461 | 0.291 |
| 엔셀라두스 | [Ali Baba](https://planetarynames.wr.usgs.gov/Feature/184) | -17.5148 / 56.8353 | -17.59409 / 56.84301 | 0.04405 | 0.425 |
| 엔셀라두스 | [Dunyazad](https://planetarynames.wr.usgs.gov/Feature/1669) | 157.9627 / 41.5132 | 157.90494 / 41.51884 | 0.04362 | 0.310 |
| 테티스 | [Odysseus](https://planetarynames.wr.usgs.gov/Feature/4406) | -128.89 / 32.82 | -128.94168 / 32.82292 | 0.04353 | 0.276 |
| 테티스 | [Telemus](https://planetarynames.wr.usgs.gov/Feature/14434) | 3.11 / -34.53 | 3.05779 / -34.52715 | 0.04311 | 0.279 |
| 디오네 | [Aeneas](https://planetarynames.wr.usgs.gov/Feature/64) | -46.27 / 25.89 | -46.3175 / 25.89302 | 0.04284 | 0.254 |
| 디오네 | [Dido](https://planetarynames.wr.usgs.gov/Feature/1531) | -18.82 / -23.97 | -18.8666 / -23.96607 | 0.04276 | 0.249 |
| 레아 | [Powehiwehi](https://planetarynames.wr.usgs.gov/Feature/14686) | 79.6 / -8.2 | 79.55692 / -8.19612 | 0.04282 | 0.231 |
| 레아 | [Wakonda](https://planetarynames.wr.usgs.gov/Feature/14695) | 90.3 / 48.6 | 90.23573 / 48.60543 | 0.04285 | 0.344 |
| 타이탄 | [Menrva](https://planetarynames.wr.usgs.gov/Feature/7025) | -87.2 / 20.1 | -87.24517 / 20.10476 | 0.04268 | 0.224 |
| 타이탄 | [Xanadu](https://planetarynames.wr.usgs.gov/Feature/6958) | -100 / -15 | -100.04411 / -14.99739 | 0.04269 | 0.218 |
| 이아페투스 | [Turgis](https://planetarynames.wr.usgs.gov/Feature/14488) | -28.4 / 16.9 | -28.44369 / 16.89033 | 0.04291 | 0.221 |
| 이아페투스 | [Engelier](https://planetarynames.wr.usgs.gov/Feature/14463) | 95.3 / -40.5 | 95.24338 / -40.50819 | 0.04382 | 0.283 |
| 미란다 | [Arden Corona](https://planetarynames.wr.usgs.gov/Feature/353) | 73.7 / -29.1 | 73.72825 / -29.13663 | 0.04417 | 0.185 |
| 미란다 | [Inverness Corona](https://planetarynames.wr.usgs.gov/Feature/2704) | -34.3 / -66.9 | -34.25058 / -66.93984 | 0.04430 | 0.254 |
| 아리엘 | [Yangoor](https://planetarynames.wr.usgs.gov/Feature/6638) | -80.3 / -68.7 | -80.27569 / -68.74209 | 0.04300 | 0.194 |
| 아리엘 | [Melusine](https://planetarynames.wr.usgs.gov/Feature/3823) | 8.9 / -52.9 | 8.91705 / -52.94164 | 0.04289 | 0.180 |
| 움브리엘 | [Wunda](https://planetarynames.wr.usgs.gov/Feature/6587) | -86.4 / -7.9 | -86.38947 / -7.94138 | 0.04267 | 0.171 |
| 움브리엘 | [Skynd](https://planetarynames.wr.usgs.gov/Feature/5595) | -28.3 / -1.8 | -28.28872 / -1.84116 | 0.04268 | 0.171 |
| 티타니아 | [Gertrude](https://planetarynames.wr.usgs.gov/Feature/2150) | -72.9 / -15.8 | -72.88917 / -15.84139 | 0.04268 | 0.171 |
| 티타니아 | [Ursula](https://planetarynames.wr.usgs.gov/Feature/6245) | 45.2 / -12.4 | 45.21632 / -12.43959 | 0.04268 | 0.171 |
| 오베론 | [Hamlet](https://planetarynames.wr.usgs.gov/Feature/2340) | 44.4 / -46.1 | 44.4147 / -46.14144 | 0.04267 | 0.176 |
| 오베론 | [Macbeth](https://planetarynames.wr.usgs.gov/Feature/3552) | 112.5 / -58.4 | 112.54225 / -58.43649 | 0.04267 | 0.223 |
| 트리톤 | [Kasyapa Cavus](https://planetarynames.wr.usgs.gov/Feature/2952) | -2 / 7.5 | -2.01514 / 7.46005 | 0.04268 | 0.228 |
| 트리톤 | [Mazomba](https://planetarynames.wr.usgs.gov/Feature/3771) | 63.5 / -18.5 | 63.4791 / -18.5378 | 0.04268 | 0.230 |

- 중심 외 최대 0.05689°, 0.658 지도 픽셀 이내였다. 포보스·미란다에서 ±179.95°와 위도 ±89.9°도 중앙 클릭으로 확인했다. 동일한 48개 방향을 주소가 기록된 2048×1024 시험 텍스처에서 실제 GLSL로 조회한 결과 픽셀 중심까지 최대 0.568px였다. 경계에서 동서 반전·중복·누락은 발견하지 못했다.
- 지명 중심이 있는 곳을 겨냥해 클릭하는 검사다. 원본 사진 자체의 절대 측량 오차는 별개다. 고정 노출 화면과 원본 대조에서 Stickney, Pele, Herschel, Menrva 등 큰 구조를 확인했다. 큰 지형의 지명 중심과 시각적 중심은 다를 수 있고, 특히 유로파의 흐린 충돌구, 움브리엘 Skynd 주변과 천왕성계 촬영 경계는 독립적으로 중심을 확정하기 어렵다. 원본의 오차를 0으로 간주하지 않는다.

## 재현 및 판정

- `node scripts/atlas-build.mjs`는 배포 경로 밖 `reports/phase12/raw`에 JPL 원본을 캐시하고 SHA-256을 검사한다. 기존의 주석 지도와 트리톤 입력은 `assets/originals`에 보관한다. 브라우저 버전이 달라 재인코딩 해시가 바뀌면 비교 후에만 `--update`를 사용한다. 달 자세 표본은 SpiceyPy 8.4.0과 `reports/pck00011.tpc`에서 `python scripts/lunar-axes.py`로 재생성한다.
- `npm test` 65건 통과. 71개 구간 경계의 중첩 바이트와 보간 표본, 양극과 10단계 타원체 지평선 접촉을 재검사했다. `npm run build`와 타입 검사를 통과했다.
- `npm run verify:atlas`에서 22개 모두 이름 검색 → 비행 → 추적 → H로 UI 숨김과 복원 → 실제 화면 지점 선택 → 착륙 → 2035-07-02로 변경 → 우주 복귀를 통과했다. 이오 PNG에서 원본 ID와 권리 고지를 확인했다. `npm run verify:landmarks`에서 88회 클릭 및 GPU 검사를 수행했다.
- `verify:geometry`, `verify:lighting`, `verify:release`, `verify:lessons`도 통과했다. /SpaceLecture/ 하위 정적 경로 121개, 301,565,019바이트. Chrome 159에서 전체 이동 경로를, Chrome·Edge·Firefox에서 일식·토성 공유 복원을 확인했다. 로컬 PNG와 로그는 `reports/phase12`에 보관한다. 실제 GitHub Pages와 모바일 실기기는 이번 검증 범위에 포함하지 않았다.
