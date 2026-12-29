# 2단계 · 번역 검사 CLI

dslyx 저장소에서 의존성을 설치한 뒤 대상 플러그인 폴더를 지정한다. 대상 코드를 실행하거나 파일을 수정하지 않는다. 별도 호스트나 모델 호출은 필요 없다.

```sh
npm ci --ignore-scripts
npm run check -- /path/to/plugin
node bin/dslyx.mjs check /path/to/plugin --json
```

설치 시 실행 파일 이름은 `dslyx`다. 현재는 로컬 개발 단계다. 경로를 생략하면 현재 폴더를 검사한다. JSON을 파이프로 전달할 때는 npm 실행 로그가 섞이지 않도록 Node 명령을 사용한다.

## 입력과 판단 기준

- JS·JSX·TS·TSX와 CJS·MJS·CTS·MTS에서 TypeScript 구문 트리로 호출을 찾는다. 숨김 경로, 심볼릭 링크 항목, node_modules, dist, build, lib, coverage, vendor, test, tests, 선언 파일과 test·spec 파일은 건너뛴다.
- t("key"), ctx.locale.bind(ns)("key"), 같은 파일의 const 별칭과 문자열 상수를 읽는다. 호출 위치는 문자열 안쪽이 아니라 함수 호출 시작점이며 행·열 모두 1부터 센다.
- locale.register(ns, { en, ko })와 locale.register(ns, "ko", dict)를 처리한다. 중첩 객체를 점으로 연결하고 같은 경로가 두 번 나오면 오류를 보고한다. 이 규칙은 정적 비교용이며 런타임용 사전을 변환하지 않는다.
- locale/*.json에서 meta 블록이 있으면 title과 description을 각 언어에서 확인한다. ui 블록은 접두사를 제거해 화면 사전으로 읽는다. 일반 번역 JSON만 있는 폴더도 허용한다. 파일이 전혀 없는 경우 패키지에 필요한 메타데이터 파일을 자동으로 추론하지 않는다.
- 언어별 키 합집합과 실제 호출 키를 함께 확인한다. 영어 원문이 있으면 이를 기준으로, 없으면 처음 발견한 비어 있지 않은 번역을 기준으로 {name} 변수 이름을 비교한다. 순서는 무관하다. 정적인 인자 객체와 연속된 replace·replaceAll 호출도 확인한다.
- 여러 네임스페이스가 있는 파일의 단순 t 호출은 소속이 모호하면 경고한다. [inspect](inspect.ko.md)와 같은 분석기로 상대 ESM import와 명시적 재수출을 따라 키·번역 함수·정적 사전을 연결한다. 별개의 지역 함수로 선언된 t는 제외한다. 번들 별칭과 실행 시 생성하는 값은 확인할 수 없다.

## 선택 설정

대상 루트의 dslyx.json 예시다.

```json
{
  "locales": ["en", "ko", "ko-KR"],
  "fallback": { "ko-KR": "ko" },
  "allowDynamic": ["model.key"]
}
```

발견한 언어에 locales와 fallback 양끝의 언어를 추가한다. 선언한 방향으로만 누락 키를 찾는다. 빈 문자열은 오류이며 fallback 순환은 잘못된 설정이다. allowDynamic은 동적 호출의 첫 인자 소스와 정확히 일치할 때만 경고를 제외한다. 정적 키 오류는 숨기지 않는다.

## 결과 읽기

- **0** · 확인된 오류 없음. 미확인 경고가 있을 수 있다.
- **1** · 번역 누락, 중복 정의, 변수 불일치 또는 호출 인자 누락.
- **2** · 명령 사용법, 입력 파일, 구문 또는 설정 오류.

JSON에는 errors, warnings, calls, allowed와 diagnostics가 포함된다. 각 진단은 file, line, column, severity, code, namespace, locale, key, fix를 제공한다. 특정 언어에 한정할 수 없으면 locale은 null이다. fix는 참고용 예시이고 자동 변경하지 않는다. 실행 실패는 error 문자열로 구분한다.

## 검증 결과

create-dsh-kit 0.1.4의 임시 생성물에서 1단계 실험을 반복했다. 기존 npm run verify는 두 경우 모두 종료 코드 0이었다.

|입력|dslyx 결과|
|---|---|
|기본 생성물|정적 호출 3개, 오류 0, 경고 0, 종료 코드 0|
|제목만 missing.title로 변경|src/client/index.tsx 25행 48열에서 en·zh 각각 1건, 종료 코드 1|

통합 테스트는 두 입력 모두 검사 전후의 파일 목록과 바이트를 비교한다. 실제 Natural Korean 작업 트리에서는 호출 302개, 오류 0건, 미확인 경고 46건이었다. 경고를 포함한 전체 번역의 정확성까지 확인한 결과는 아니다.

### RC2 입력 구분

정적 별칭 `const translate = t`의 호출도 검사한다. 메타데이터만 있는 파일은 UI 사전의 존재를 입증하지 않는다. UI 사전이 확인되지 않으면 미확인 경고를 남기고, 명시적으로 비어 있는 UI 사전에서 키가 빠지면 오류를 낸다. 파싱 실패 시 소스 파일과 행·열을, 잘못된 설정 JSON에는 dslyx.json 파일명을 표시한다.

## 18단계 · 실제 조회와 정적 진단 대조

기본 검사는 대상 코드를 실행하지 않는다. 신뢰하는 프로젝트에만 `--playground`를 붙인다. 이 옵션은 임시 루프백 서버와 Chrome을 열고 격리된 프레임에서 프로젝트의 클라이언트 코드를 실행한다. 저장소의 개발 의존성에는 playwright-core가 포함된다. 설치된 CLI를 사용한다면 dslyx와 같은 프로젝트에 playwright-core를 설치하고 로컬 Chrome을 준비한다. 기본 검사에는 둘 다 필요 없다.

```sh
node bin/dslyx.mjs check ../dsh-fixture --playground --locale en --json
node bin/dslyx.mjs dev ../dsh-fixture
```

두 번째 명령이 표시한 주소 뒤에 첫 결과의 `playground.hash`를 붙이면 같은 초기 조건으로 열린다. 기본 언어는 en이고 `--locale ko` 등 Playground의 10개 언어를 선택할 수 있다. 화면 종류는 `screen`, 언어·너비·테마·시나리오는 `state`에 기록한다.

| lookups[].status | 의미 |
|---|---|
| missing | 실행한 조회에서 번역을 구하지 못했거나 문구가 비었다. |
| fallback | 선택한 언어에 없어 영어를 사용했다. fallback에 대체 언어가 들어간다. |
| dynamic | 실행 중에 정해진 키가 선택한 언어에서 해결됐다. 동적 호출의 누락과 대체는 해당 상태와 dynamic 플래그를 함께 본다. |
| translated | 정적 키를 선택한 언어에서 찾았다. |
| unverified | 이번 실행에서 해당 위치의 호출을 확인하지 못했다. 번역 성공으로 계산하지 않는다. |

각 행은 파일과 1부터 시작하는 행·열로 구분한다. `diagnostics`에는 같은 위치에서 현재 언어에 해당하는 정적 진단 코드가 들어간다. 같은 키를 두 곳에서 호출해도 실행 여부는 따로 판단한다. 조회가 곧 화면 노출을 뜻하지는 않는다. JSX 기본 요소의 직접 자식으로 호출했고 해당 요소가 표시된 경우에만 `element`를 제공한다. `showsKey`는 요소의 텍스트가 정적 키와 같은지 나타낸다. 확인할 수 없으면 null 또는 미제공이다.

- create-dsh-kit의 `src/client/index.tsx`에서는 main 슬롯과 등록한 사전을 사용한다. 사이드바와 클릭 후 경로는 자동으로 실행하지 않는다.
- settings 프로젝트는 `settings.section`의 실제 렌더러를 사용한다. `dslyx/definition.mjs`의 고유한 라벨·설명 키는 선언 위치로 연결한다. 중복 선언은 조회 위치를 단정하지 않는다. 직접 호출한 `store.t(...)`도 검사한다.
- 초기 렌더링만 관찰한다. 모의 언어 선택은 현재 언어와 영어 순서다. 정적 검사의 dslyx.json 대체 규칙이나 실제 DSH 서비스와 결과가 다를 수 있다.
- 실행 중 인자, 번역 결과 문자열, 사용자 입력과 DOM 본문은 보고서에 담지 않는다. 동적 키는 정적 사전에서 확인한 이름만 표시한다. 나머지는 null이다. 확장 출력의 dynamic-key 경고에서도 원래 표현식을 가린다.

`check --json`은 기존 출력 그대로다. 확장 검사에서도 errors, warnings와 종료 코드 0·1은 정적 검사 기준을 유지한다. 실행 중에만 발견한 누락은 `playground.lookups`에서 확인한다. 브라우저 실행 실패 등 검사 자체의 오류는 2다.

[검증 스크립트](../scripts/lookups.mjs)를 `npm run test:lookups`로 실행한다. create-dsh-kit 0.1.4의 제목만 missing.title로 바꾸면 en에서 src/client/index.tsx 25행 48열의 missing-key가 main 화면의 h1과 연결되고 showsKey가 true다. 같은 조건에서 panel.title로 복원하면 누락이 사라진다.
