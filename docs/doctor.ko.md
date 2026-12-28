# 14단계 · 기존 프로젝트 연결 진단

> 1.0 영속 설정은 [이전 절차](migration-1.ko.md)를 따른다. 0.x 영속 프로젝트의 일반 update는 중단된다. 화면 ID와 저장 이름이 다르면 mount(ctx, React, screenId, namespace)를 사용한다.

먼저 dslyx 저장소 루트에서 다음 명령으로 대상 플러그인을 확인한다. 경로를 생략하면 현재 디렉터리를 검사한다.

```sh
node bin/dslyx.mjs doctor ../dsh-existing
node bin/dslyx.mjs doctor ../dsh-existing --json
```

`doctor`는 대상 소스를 실행하거나 수정하지 않는다. 패키지 설치, 빌드, 프로필 접근도 하지 않는다. 프로젝트 내부의 심볼릭 링크는 따라가지 않는다.

| status | 의미와 다음 작업 |
|---|---|
| ready | 검사한 진입점에 설정 등록이 보이지 않는다. 다른 등록 경로가 없는지 확인하고 추가 계획을 살펴본다. |
| missing | 생성 모듈 호출, 주입, 호스트 연결 등에서 누락이 발견됐다. issues를 먼저 확인한다. |
| connected | 설정 화면 등록을 찾았다. 중복 호출을 추가하지 말고 storage도 확인한다. |
| conflict | 같은 슬롯에 같은 ID가 반복된다. 기존 호출을 대조한다. 설정과 사이드바가 같은 ID를 쓰는 것은 허용한다. |
| unknown | 진입점 후보가 여럿이거나 동적 코드 등으로 판정하기 어렵다. 자동으로 추가하지 않는다. |

종료 코드는 누락·충돌 1, 잘못된 인수나 파일 읽기·JSON 오류 2, 그 외 0이다. 미확인을 허용하지 않는 자동 검사라면 JSON의 `status`와 `storage`를 각각 비교한다.

## 기존 등록을 보존하며 추가하기

```sh
node bin/dslyx.mjs add ../dsh-existing --feature settings
# 미리본 파일이 필요한 경우에만 실행한다.
node bin/dslyx.mjs add ../dsh-existing --feature settings --write
node bin/dslyx.mjs doctor ../dsh-existing
```

이 시점에는 파일만 생기므로 아직 호출을 연결하지 않았다면 `missing`이 정상이다. 같은 명령을 다시 실행해도 동일한 파일은 쓰지 않는다. 아래 두 예 중 진단에 표시된 경로에 맞는 하나만 적용한다. 원래의 `apply`, 서비스 배열, 사이드바와 기존 설정은 유지한다.

- **dsh-kit**에서 `src/client/index.tsx`가 발견되면 파일 위에 `import { mount } from "../../dslyx/settings.mjs";`를 추가한다. React 바인딩이 없다면 `import * as React from "react";`도 추가한다. 기존 `apply(ctx)` 안에서 `mount(ctx, React, NAME);`을 한 번 호출한다.
- **독립 ESM**에서 루트의 `client.mjs`가 발견되면 `import { mount } from "./dslyx/settings.mjs";`를 추가한다. 로더의 `factory(require)`에서 받은 React와 기존 플러그인 이름으로 `apply(ctx)` 안에서 `mount(ctx, React, name);`을 호출한다. 다른 위치면 진단 결과의 상대 경로를 사용한다.

클라이언트의 `inject`에 `slots`, `locale`을 포함하고 `package.json`의 `dsh.client.inject`에는 `@deepseek-ai/dsh-client-ui-settings`를 추가한다. 기존 배열을 덮어쓰지 않는다. 다시 진단한 뒤 빌드하고 실제 DSH에서 확인한다.

## 화면과 저장을 따로 확인하기

- `demo`는 임시 컨트롤이다. `add --feature settings`가 만드는 예시는 저장하지 않는다. 기존 제품의 [저장 어댑터](settings.ko.md)를 연결한다.
- `wired`는 [공통 정의 템플릿](definition.ko.md)의 클라이언트 등록, `configForms` 주입, 단일 패치 행 ID, 호스트 `Config` 연결을 정적으로 확인했다는 뜻이다. 실제 저장 성공은 값을 바꾸고 적용한 뒤 호스트를 재시작해서 확인한다.
- `unknown`은 사용자 정의 저장 코드, 변경된 템플릿, 복합 패치 등으로 확인하지 못한 경우다. `settings`와 `sidebar`는 화면 등록, `forms`는 설정 저장 ID다. 예를 들어 Natural Korean의 설정 화면은 `dsh-natural-korean`, 저장 행은 `natural-korean`이다. 두 값을 임의로 통일하지 않는다.

TypeScript 구문 트리에서 표준 tsdown 클라이언트 경로, ESM 소스 후보, 직접 호출과 일부 상수·가져오기 별칭을 찾는다. 전체 의존성 그래프, 빌드 결과, 런타임 분기나 vendor 내부의 동작은 검증하지 않는다.

## 실제 호스트 검증

`npm run test:doctor -- "$(command -v dsh)"`는 Chrome과 DSH를 사용한다. [검증 스크립트](../scripts/doctor.mjs)는 임시 dsh-kit 프로젝트에서 데모를 확인한 다음 **테스트 복제본에만** 영속 템플릿과 호스트 Config를 연결한다. 두 프로젝트를 빌드해 격리 프로필에서 각각 41과 42를 저장하고 재시작 후 두 값을 다시 읽는다. [회귀 테스트](../tests/doctor.test.mjs)는 진단과 미리보기 전후의 파일 목록·바이트, 반복 적용, 중복 등록 및 미확인 처리를 검사한다.
