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

## 19단계 · 설치한 패키지로 프로젝트 검사

dslyx를 설치한 작업 폴더에서 실행한다. dslyx 원본 저장소와 실제 DSH 프로필이 필요하지 않다. 신뢰하는 프로젝트의 브라우저 코드만 실행한다. 생성한 settings 프로젝트의 `dslyx/definition.mjs`와 `dslyx/settings.mjs`가 있어야 한다.

```sh
npm install -D playwright-core@1.66.1
node node_modules/playwright-core/cli.js install chromium --no-shell
npx --no-install dslyx visual ./dsh-demo
npx --no-install dslyx visual ./dsh-demo --full --json --out ./reports
npx --no-install dslyx visual ./dsh-demo --case fr-320-dark-conflict --out ./reports
```

브라우저 검사를 사용하지 않으면 Playwright와 Chromium도 설치할 필요가 없다. 전체 Chromium이 설치돼 있으면 우선 사용하고 없으면 로컬 Chrome으로 실행한다. 생성된 프로젝트가 현재 폴더면 디렉터리를 생략할 수 있다.

| 기본 검사 ID | 검사 조건 |
|---|---|
| ko-320-light-normal | 한국어, 좁은 폭, 긴 문구, 일반 저장 |
| fr-320-dark-conflict | 프랑스어, 좁은 폭, 긴 문구, 충돌 복구 |
| en-760-light-conflict | 영어, 넓은 폭, 충돌 복구 |

`--full`은 지원 언어 10개, 320·480·760px, 테마 2종, 일반 저장·충돌 2종의 총 120개 조합이다. 320px에서는 긴 번역을 모사하려고 항목 라벨과 적용 문구를 각각 세 번 반복한다. 원본 사전은 바뀌지 않는다. 언어별 번역 유무는 [번역 진단](check.ko.md)으로 확인한다.

각 조합은 새 브라우저 컨텍스트와 메모리 저장소를 사용한다. 방향키로 탭을 순회하며 넘침과 잘림을 확인한다. 선택지가 하나뿐인 목록이나 최솟값과 최댓값이 같은 숫자 입력은 건너뛴다. 처음으로 편집할 수 있는 표준 필드를 키보드로 바꾼 다음 Tab으로 취소와 적용 버튼에 도달해 포커스와 가림을 확인하고 Enter로 저장한다. 충돌 시에는 초안을 보존한 채 최신 리비전에 다시 적용하고 저장 결과까지 확인한다. 읽기 전용 화면, 임의로 구성한 사용자 컨트롤, 별도의 호스트 권한이나 디스크 저장까지 검증하지는 않는다. 편집 가능한 표준 필드가 하나도 없으면 성공으로 세지 않는다.

### 실패 다시 보기

- 기본 출력과 `--json`에는 케이스 ID와 재현용 hash가 나온다. 실패하면 issue에 코드, 단계와 프레임 안의 요소 선택자가 포함된다. 종료 코드는 통과 0, 화면 검사 실패 1, 실행 준비 또는 인수 오류 2다.
- `--case`에 실패한 ID를 넣으면 같은 키보드 동작까지 반복한다. `dslyx dev ./dsh-demo`가 출력한 주소에 hash를 붙이면 초기 조건으로 열린다. 편집값은 URL에 넣지 않는다.
- `--out`을 사용하면 매번 지정한 폴더 안에 새 하위 폴더를 만들고 report.json과 실패한 화면의 PNG를 남긴다. 스크린샷에는 로컬 화면 내용이 보이므로 공유하기 전에 확인한다. 기본 실행은 파일을 저장하지 않는다.

저장소 개발자는 `npm run test:visual:consumer -- --full`로 [설치 패키지 검증](../scripts/visual/consumer.mjs)을 재현할 수 있다. 임시 소비자 폴더에 npm 아카이브를 설치하고 선택 의존성이 없는 경우, 정상 프로젝트, 저장 버튼 가림·잘림, 페이지 넘침, 포커스 유실, 충돌 복구 버튼 가림, 원상복구를 검사한다. 기존 예제 80건은 별도 유지한다. [CI Diet 도입 비교](pilot-ci-diet.ko.md)는 실제 DSH에서 수행한 별도 실험이다.

## 1.25 네이티브 옵션 대비

언어 선택기와 기본 선택 필드, 스타터가 생성한 옵션에는 호스트의 색상 모드를 따르는 시스템 색상 CanvasText와 Canvas를 함께 지정한다. 비활성 대체 옵션은 GrayText를 쓴다. 선택 강조와 강제 색상 처리는 브라우저와 OS에 맡긴다. 사용자 정의 렌더러와 일반 select는 검사 대상에서 제외한다.

- 기존 프로젝트는 [업데이트 절차](update.ko.md)에 따라 변경 예상 파일을 확인하고 명시적으로 반영한 뒤 다시 빌드한다. 직접 번들하는 경우에는 의존 버전을 올리고 다시 빌드한다. 이전 번들은 자동으로 바뀌지 않는다.
- `npm run test:visual`은 기존 화면 검사와 별도로 `artifacts/visual/options.json`에 확대율, OS 선호 모드, 패널 모드, 색상 선언, 요소 종류, 계산 색상과 대비를 기록한다. 설정값과 옵션 문구는 기록하지 않는다. expected가 low-contrast인 행은 검출 확인용 흰색 대조군이다.
- `dslyx visual`의 option-contrast 오류는 대비가 4.5:1에 못 미치면 low-contrast, 불투명 RGB 색상 쌍을 확인할 수 없으면 unmeasurable-pair로 표시한다. `DSLYX_OPTION_DIAGNOSTICS=warn`으로 실행하면 이 검사만 표준 오류에 경고를 출력한다. 다른 실패 기준은 유지한다. 기존 --out 스크린샷에는 화면 내용이 포함될 수 있다.
- 강제 색상 모드에서는 수치 판정을 생략한다. 이 검사는 DOM 계산값을 대상으로 한다. Windows DSH에서 열린 목록의 실제 픽셀, 선택 강조와 비활성 표시를 별도로 확인해야 한다.

<a id="preview-engines"></a>

## 1.27 Firefox와 Chromium의 샌드박스 미리보기

저장소 루트에서 잠금 파일에 맞는 Playwright와 브라우저를 설치한다. 전체 Chromium을 사용하며 시스템 Chrome으로 대체하지 않는다.

```sh
npm ci --ignore-scripts
node node_modules/playwright-core/cli.js install chromium firefox --no-shell
npm run test:preview
```

- 한 엔진만 재검사하려면 `npm run test:preview -- firefox` 또는 `npm run test:preview -- chromium`을 사용한다. CI는 엔진별로 별도 실행한다.
- 엔진마다 Peak Guard와 Breeder, 밝음과 어두움, 정상과 느린 응답의 8개 조합을 독립된 브라우저 컨텍스트에서 연다. 661px에서 제목, 요금표 12행 또는 요약 3항목, 스위치와 CSS 로드를 확인한다. 360px로 바꿔 저장하고 반대 시나리오로 전환해 초기 상태가 돌아오는지 확인한다.
- `npm run dev`가 출력한 주소 뒤에 `#example=peak&locale=ko&width=661&theme=dark&scenario=slow`를 붙이면 보고된 조건을 재현할 수 있다. Breeder의 경우 example을 breeder로 바꾼다.
- 실패하면 `artifacts/visual/preview-firefox.json` 또는 `artifacts/visual/preview-chromium.json`의 stage, requests, errors를 확인한다. CI 보존 기간은 14일이다. 고정된 예제 조건과 세 자산의 경로·응답 상태, 오류 종류만 남긴다. 요청 본문, 원문 오류 메시지, 화면 내용과 설정값은 수집하지 않는다.
- 기존 `npm test`의 출처·CSP 검사와 `npm run test:playground`의 프로젝트 흐름 검사는 별도로 유지한다. 이 결과로 Windows 데스크톱 네이티브 팝업 검사를 대체할 수 없다.

## 다국어 선택기와 복합 입력란

생성한 설정 화면에서 프리셋·모드·이름을 한 줄에 두고 아래에 본문을 넣으려면 `.dslyx-page` 또는 `.dslyx-starter` 안에 다음 구조를 쓴다. 사용 중인 프로젝트는 `dslyx update --explain`으로 관리 파일을 확인한 뒤 업데이트하고 다시 빌드한다. 자체 스타일과 자체 드롭다운을 사용하는 플러그인은 자동으로 바뀌지 않는다.

```html
<div class="dslyx-controls">
  <label lang="hi">प्रीसेट<select><option>हिन्दी</option></select></label>
  <label>모드<select><option>자동</option></select></label>
  <label>이름<input type="text" value="route"></label>
  <label>본문<textarea rows="4"></textarea></label>
</div>
```

- 입력란 사이에는 가로·세로 12px, 라벨과 입력란 사이에는 6px를 둔다. 폭이 부족하면 다음 줄로 이동하며 본문은 항상 한 줄 전체를 쓴다. 언어가 섞이면 해당 라벨에 lang을 지정한다.
- `dslyx visual`에서 control-gap은 화면에 보이는 선택기와 다른 선택기·텍스트 입력·본문 사이가 8 CSS px 미만이거나 겹친 경우다. 소수점 반올림 오차 0.5px를 허용한다. language-alignment는 언어 선택기나 옵션의 상하 여백 때문에 중심이 1px 넘게 이동한 경우다. 두 검사에서 설정값이나 옵션 텍스트를 보고하지 않는다.
- `npm run test:preview`는 Chromium과 Firefox에서 320·480·720px 복합 입력란과 영어·한국어·힌디어를 검사한다. 합성 데이터의 닫힌 선택기를 메모리에서만 캡처해 글자 중심이 2px 이내인지 확인한다. CSS base-select를 지원하면 테스트 전용으로 브라우저 내부 목록도 펼쳐 확인한다. 실제 제품은 기본 키보드 동작을 유지한다. OS가 직접 그리는 목록은 CSS 적용 범위가 달라 [데스크톱 실기 검사](windows-desktop.ko.md)가 필요하다.

### 라벨이 있는 드롭다운과 실행 버튼

`.dslyx-page` 또는 `.dslyx-starter` 안에서 아래처럼 라벨과 버튼을 `.dslyx-controls`의 두 자식으로 둔다.

```html
<div class="dslyx-controls">
  <label>
    <span>검토 실패·한도 도달 시</span>
    <select><option>작업 중단</option></select>
  </label>
  <button type="button">저장</button>
</div>
```

라벨이 여러 줄이어도 버튼은 선택 상자 본체와 수직 중심을 맞춘다. 그룹 너비가 16rem 이하면 버튼이 아래로 이동하고 12px 간격을 둔다. `dslyx visual`은 나란히 놓인 두 컨트롤의 중심이 1 CSS px 넘게 어긋나면 `control-alignment`를 보고한다. 간격에는 기존 `control-gap` 기준을 적용한다.
