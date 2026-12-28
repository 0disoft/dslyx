# 8단계 · 화면 회귀 검사와 CI

## 실행

Linux와 Node 26 환경에서 저장소 루트를 연다.

```sh
npm ci --ignore-scripts
node node_modules/playwright-core/cli.js install chromium --no-shell
npm test
npm run test:visual
```

[워크플로](../.github/workflows/visual.yml)는 푸시, PR, 수동 실행 시 단위 테스트와 브라우저 검사를 실행한다. GitHub Actions에서 `settings-regression` 산출물을 14일간 보관하도록 설정했다.

## 검사 범위

|대상|조건|건수|
|---|---|---:|
|Peak Guard, Breeder|360·480·760px × 밝게·어둡게 × 한국어·영어·중국어 간체·힌디어·스페인어·프랑스어|72|
|두 예제의 실제 탭 확대|125%, 480px, 어둡게, 한국어|2|
|Peak Guard 결함 주입|누락 키, 적용 버튼 가림, 취소 버튼 포커스 유실, 버튼 글자 잘림, 페이지 넘침|5|
|Peak Guard 내부 스크롤|360px 패널 안에서 1200px 표만 가로로 이동|1|

폭은 미리보기 프레임의 CSS 픽셀 기준이다. 확대 검사에서는 임시 프로필에 [검사용 확장](../scripts/visual/zoom)을 로드한다. 탭 확대율을 변경하고 브라우저가 반환한 값, 화면 폭 변화와 기기 픽셀 비율을 확인한다. 기본 조합을 실행하기 전에 100%로 복원한다.

[브라우저 검사](../scripts/visual/check.mjs)는 처음 열었을 때, 편집 중, 저장 후에 페이지 넘침과 노출된 번역 키를 검사한다. 스위치에 포커스를 맞추고 Space, Tab 두 번, Enter 순으로 조작한다. 버튼의 위치, 내용 잘림, 가림과 키보드 포커스를 확인한다. 저장 후에는 해당 언어의 저장 완료 문구, 꺼진 스위치, 편집 버튼 제거, 스위치 포커스 복귀를 확인한다.

검사 대상은 Playground의 메모리 저장 예제다. 실제 DSH 프로필의 영속 저장과 픽셀 단위 이미지 비교는 검사 범위에서 제외했다. 화면의 키 검사는 점으로 구분된 키나 미치환 변수 형태를 찾으므로 영어 대체 문구로 가려진 누락은 [정적 검사](check.ko.md)로 함께 확인한다.

## 실패 재현

1. `artifacts/visual/report.json`에서 `ok`가 거짓인 항목을 찾는다. `issue` 배열에서 문제 유형, 해당 요소, 세부 정보를 확인한다. 실행 오류에는 Playwright 오류 메시지가 들어간다.
2. 같은 폴더에서 항목의 `id`와 이름이 같은 PNG를 연다. `npm run dev`로 서버를 실행하고 기본 주소 뒤에 `hash`를 붙인다. 브라우저 확대율은 `zoom` 값에 맞춘다.
3. `expected`가 있으면 [테스트 전용 결함](../scripts/visual/controls.mjs)을 주입한 사례다. 이 변경은 URL에 포함되지 않으므로 전체 검사를 다시 실행해 재현한다. 예를 들어 `overlay`는 `covered`와 `common.apply`가 함께 검출돼야 통과한다. 검출 결과가 예상과 다르거나 결함을 놓치면 프로세스가 실패한다.

로컬 Chrome for Testing 161에서 80건 중 정상 75건이 통과했고 결함 5건을 모두 검출했다.

### 최초 시연 재현

기본 80건에 이어 [번역 시연 검사](../scripts/visual/translation.mjs)가 create-dsh-kit 0.1.4의 임시 TSX 예제에 한국어를 추가한다. 제목에 missing.title을 넣고 정적 진단의 파일·행·열·언어와 브라우저 h1의 실제 노출을 확인한다. 키를 복구한 후 한국어와 중국어 간체로 360px 및 760px 화면을 비교한다. 결과 파일은 artifacts/visual 아래 missing.png, fixed.png, translation.json이다. 이 비교에는 모의 슬롯과 번역 함수를 사용한다. 사용자 프로젝트 코드는 실행하지 않는다.
