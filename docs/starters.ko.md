# 9단계 · 신규 생성과 점진적 도입

> 1.0 영속 설정은 [이전 절차](migration-1.ko.md)를 따른다. 0.x 영속 프로젝트의 일반 update는 중단된다. 화면 ID와 저장 이름이 다르면 mount(ctx, React, screenId, namespace)를 사용한다.

## 새 프로젝트

저장소 루트에서 `npm ci --ignore-scripts`를 실행하고 비어 있는 경로나 새 경로를 고른다. 폴더 이름은 `dsh-demo`처럼 dsh- 뒤에 영문 소문자와 숫자로 시작하며 중간에 하이픈을 쓸 수 있다.

```sh
node bin/dslyx.mjs create ../dsh-demo --template settings --dry-run
node bin/dslyx.mjs create ../dsh-demo --template settings
cd ../dsh-demo
npm install --ignore-scripts
npm run build
```

- [settings](definition.ko.md)는 공통 정의에서 카테고리 두 개와 토글·숫자·텍스트·선택형 입력을 생성한다.
- [list](../templates/list.mjs)는 합성 데이터로 검색, 목록 선택과 상세 보기를 제공한다. 선택한 항목이 검색 결과에서 빠지면 첫 결과를 보여 주고 빈 결과에서는 상세를 숨긴다. 검색창에서 위·아래 방향키로 목록 끝이나 처음에 진입한다. 목록에서는 방향키와 Home·End로 이동한다.
- [custom](../templates/custom.mjs)은 언어 선택기를 유지하면서 본문을 직접 작성한다. 작성과 읽기를 전환해도 원문과 줄바꿈을 유지한다. 예제 초안은 패널을 닫으면 사라진다.

호스트 진입점은 `index.js`, 클라이언트 소스는 `client.mjs`, 빌드 결과는 `lib/client.js`다. 호스트에서 React를 받아 사용한다. 신규 설정형에서는 `dslyx/definition.mjs`에서 항목과 제약을 편집한다. 목록형과 자유 구성형은 `dslyx/<유형>.mjs`에서 편집한다. `dslyx/vendor`에는 선택한 기능의 실행 코드를 포함하므로 dslyx 배포나 원본 저장소 경로에 의존하지 않는다. 각 기능을 따로 생성하면 일부 실행 코드가 중복될 수 있다. 언어 선택은 기존 언어 저장소를 사용한다. 10단계부터 신규 settings 프로젝트는 [호스트 저장 템플릿](../templates/persistent.mjs)을 사용한다. 기존 프로젝트에 추가한 예제의 영속 저장은 [설정 편집기](settings.ko.md)를 연결해야 한다.

## 기존 프로젝트

```sh
node bin/dslyx.mjs add ../dsh-existing --feature settings --json
node bin/dslyx.mjs add ../dsh-existing --feature settings --write
```

한 번에 기능 하나를 선택한다. 기본 실행은 생성·동일·충돌 파일 목록만 보여 준다. 동일한 결과에는 쓰지 않는다. 수정 파일이 있으면 충돌로 처리하고 계획 전체를 중단한다. 충돌 시 다른 임시 프로젝트에 생성해 필요한 변경을 직접 병합한다. 파일 쓰기 중 예외가 발생하면 이번 실행에서 만든 파일과 빈 디렉터리를 역순으로 정리한다. 이전부터 있던 파일과 생성 후 수정된 파일은 보존한다. 정리할 수 없는 항목은 최초 오류와 함께 보고하므로 재시도 전에 해당 경로를 확인한다. 프로세스 강제 종료나 전원 차단까지 복구하지는 않는다. 종료 코드는 성공 0, 충돌 1, 잘못된 입력 및 실행 오류 2다.

- `check`는 `dslyx.json`에 영·중 검사 언어를 지정한다. 실제 지원 언어에 맞게 바꾼 뒤 `node bin/dslyx.mjs check ../dsh-existing`을 실행한다. 설정 파일 없이도 검사가 가능하다.
- `language`는 `dslyx/vendor/language.mjs`와 타입 선언을 생성한다. 클라이언트의 `apply`에서 `const { store, LanguagePicker, useLanguage } = language(ctx, React, NAME)`으로 초기화한다. 언어 서비스는 `locale`을 주입한다.
- 세 가지 화면 유형은 진입점, 타입 선언, 실행 코드를 추가한다. 연결할 기존 코드는 개발자가 선택한다. 한 플러그인에 화면을 여러 개 등록할 때는 각 화면에 고유한 ID를 사용한다.

### create-dsh-kit 0.1.4와 함께 사용

`settings` 추가 후 `src/client/index.tsx`에 다음 두 import를 넣는다.

```tsx
import * as React from "react";
import { mount } from "../../dslyx/settings.mjs";
```

기존 `apply(ctx)` 안에서 `mount(ctx, React, NAME);`을 한 번 호출한다. 기존 사이드바와 메인 등록, `slots`와 `locale` 주입을 유지한다. `package.json`의 `dsh.client.inject` 배열에 `@deepseek-ai/dsh-client-ui-settings`를 추가한다. 기존 테스트의 모의 locale에 `getLocale`과 `subscribe`를 구현하고 `settings.section` 등록을 확인한다. [실행 예제](../scripts/starters.mjs)는 임시 프로젝트에서만 이 수정을 수행한다.

## 생성 이후

기능별 생성 기록은 `.dslyx/`에 남긴다. [업데이트와 복원](update.ko.md) 절차에서 관리 파일 변경과 백업 방법을 확인한다. 아래의 과거 비교 수치는 생성 기록을 도입하기 전 결과다.

## 검증과 비교

```sh
npm test
npm run test:starters -- "$(command -v dsh)"
npm run bench:adoption
```

Linux에서 신규 3종의 설치와 빌드, 재실행 시 변경 0건, dsh-kit의 verify를 확인했다. DSH 0.4.0-alpha.1과 Chrome 159에서 네 프로젝트를 임시 프로필 하나에 연결하고 설정 탭과 언어 전환, 목록 상세, 편집기 입력을 확인했다. CLI 경로를 생략하면 실제 호스트 검증은 건너뛴다.

아래 표는 커밋 `44106a1`에 기록된 당시 측정치다. RC3의 번들 크기나 실행 시간으로 해석하지 않는다.

[비교 스크립트](../scripts/adoption.mjs)는 제품별 화면 일부를 작은 합성 예제로 재현한다. 제품 저장소나 실제 요청을 읽거나 수정하지 않는다. 왼쪽은 dslyx 하위 API를 직접 연결한 경우, 오른쪽은 생성한 모듈을 편집한 경우다. 같은 React 정적 렌더링 결과를 확인한다. 전체 제품의 동작 일치나 사람이 들인 개발 시간은 측정하지 않았다.

|화면 유형|템플릿|변경 파일|공통 연결 줄|연결 호출 지점|번들 바이트|자동 작업 ms|
|---|---|---:|---:|---:|---:|---:|
|Blindspot|settings|1 → 3|9 → 4|4 → 1|17138 → 17307|7.8 → 17.7|
|CI Diet|settings|1 → 3|9 → 4|4 → 1|17101 → 17270|6.8 → 14.7|
|Natural Korean|settings|1 → 3|9 → 4|4 → 1|17133 → 17302|6.6 → 15.3|
|Peak Guard|list|1 → 3|18 → 4|4 → 1|13505 → 13632|7.4 → 13.7|
|Wings of Freedom|list|1 → 3|18 → 4|4 → 1|13517 → 13644|7.0 → 13.3|
|Breeder|custom|1 → 3|16 → 4|4 → 1|12211 → 12315|6.9 → 12.4|
|VibeSign|custom|1 → 3|16 → 4|4 → 1|12189 → 12293|6.3 → 13.5|
|ChatGPT Connect|custom|1 → 3|16 → 4|4 → 1|12201 → 12305|7.0 → 12.5|
|Prompt Queue|custom|1 → 3|16 → 4|4 → 1|12197 → 12301|6.8 → 13.2|

변경 파일은 공통 패키지와 기존 진입점을 제외하고 새로 작성한 화면 파일과 생성 파일을 센다. 공통 연결 줄은 화면별 본문과 빈 줄을 제외한다. 호출 지점은 언어 저장소 생성·해제와 UI 구성·등록에 직접 쓰는 API 호출 수다. 번들은 React를 제외한 esbuild 축소 ESM 크기다. 자동 작업 시간은 파일 작성과 빌드를 합쳐 첫 실행 제외 5회 중앙값을 썼다. 생성 쪽은 실행 코드 생성 시간도 포함한다.

대표 설정형과 목록형 모두 연결 호출이 4곳에서 1곳으로 줄었다. 반면 생성 파일은 2개 늘고 번들은 104~169바이트 커졌다. 별도 설정 화면이 필요 없는 프로젝트는 검사나 언어 선택기만 도입할 수 있다.
