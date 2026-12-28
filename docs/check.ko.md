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
- 여러 네임스페이스가 있는 파일의 단순 t 호출은 소속이 모호하면 경고한다. import를 따라가는 모듈 간 분석, 번들 해석, 실행 시 만들어지는 사전과 변수 검증은 지원 범위 밖이다. 다른 용도로 쓰는 t 함수도 후보에 포함되므로 플러그인 단위로 실행한다.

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
