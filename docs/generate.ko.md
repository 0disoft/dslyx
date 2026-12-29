# 한 플러그인에 여러 화면 연결하기

대상 프로젝트의 `package.json`에 `"dslyx": { "surfaces": true }`를 병합한다. 기존 `dsh` 설정은 유지한다. 기존 단일 화면을 그대로 쓰는 프로젝트에는 이 설정이 필요 없다.

## 화면 파일 만들기

| 파일 | 슬롯 | 규칙 |
|---|---|---|
| `surfaces/tools/settings.tsx` | settings.section | 저장에 쓸 `namespace` 필수 |
| `surfaces/tools/sidebar.tsx` | sidebar.panellist | 아이콘 컴포넌트와 메타데이터 |
| `surfaces/tools/main.tsx` | main | 같은 폴더의 sidebar와 같은 ID 사용. meta 생략 |
| `surfaces/tools/composer.tsx` | conversation.input.right | 입력창 우측 컴포넌트 |

필요한 파일만 추가한다. sidebar와 main은 함께 추가하거나 제거한다. 폴더 이름, ID와 namespace는 영문 소문자 또는 숫자로 시작하며 이후에는 점, 밑줄, 하이픈도 사용할 수 있다. ID 기본값은 폴더 이름이다. 같은 슬롯에서 ID가 중복되면 생성을 중단한다.

`settings.tsx` 예시다. 저장된 값을 계속 쓰려면 화면 이름을 바꾸더라도 namespace를 유지한다. 생성기는 컴포넌트에 namespace를 전달한다. 실제 저장과 복구는 해당 화면의 설정 어댑터에서 처리한다.

```tsx
export const meta = { id: "tools-view", namespace: "tools-data", label: "도구", order: 20 };
export default function Settings({ React, namespace }) {
  return <p>저장 위치 {namespace}</p>;
}
```

`composer.tsx` 또는 `sidebar.tsx`에서는 `export const meta = {};`로 기본값을 쓸 수 있다. label 기본값은 ID, order 기본값은 90이다. order에는 음이 아닌 안전한 정수 리터럴을 넣는다. meta는 문자열과 숫자를 직접 적은 객체여야 한다. 모든 컴포넌트는 인수가 최대 하나인 동기 default 함수 선언으로 작성한다.

## 생성 후 한 번 연결하기

```sh
dslyx generate ./dsh-example --json
dslyx generate ./dsh-example --write
dslyx inspect ./dsh-example --json
```

첫 명령은 미리보기다. JSON의 `surfaces`, `changes`, `blocked`, `written`, `next`에서 등록 목록, 파일별 작업, 충돌, 실제 변경 파일 수와 연결 방법을 확인한다. 충돌은 종료 코드 1, 잘못된 선언이나 경로 등 실행 오류는 2다. 대상 코드를 실행하거나 의존성을 설치하지 않는다.

루트 `client.mjs`에서는 다음 import를 추가한다. dsh-kit의 `src/client/index.tsx`에서는 경로를 `../../dslyx/surfaces.mjs`로 바꾼다. 실제 진입점 기준으로 출력한 안내를 우선한다.

```js
import { mountSurfaces } from "./dslyx/surfaces.mjs";
```

클라이언트의 inject에 slots를 포함하고 기존 `apply(ctx)` 안에서 `mountSurfaces(ctx, React);`를 한 번 호출한다. 기존 mount는 유지한다. 설정 화면에는 `package.json`의 `dsh.client.inject`에 `@deepseek-ai/dsh-client-ui-settings`가 필요하다. 연결한 뒤 inspect로 경로를 확인한다. 조건부 등록 등 정적으로 추적되지 않는 경로는 직접 중복을 확인한다.

- dslyx의 기본 esbuild 템플릿에서는 factory가 받은 `require("react")`를 넘긴다. JSX를 쓰는 함수에서 예시처럼 React를 구조 분해한다.
- dsh-kit에서는 클라이언트에 `import * as React from "react";`를 추가한다. React와 JSX 런타임은 호스트가 제공하도록 유지한다. 엄격한 타입 검사에는 `surfaces` 폴더도 tsconfig에 포함한다.
- 등록 컴포넌트는 슬롯이 전달하는 속성과 함께 ctx, React, id를 받고 설정 화면은 namespace도 받는다. `dslyx/surfaces.mjs`에서 목록 `surfaces`와 타입 `Surface`, `SurfaceId`, `SurfaceProps<Context, Runtime>`를 가져올 수 있다.

## 1.14.0 · React 반환 타입 확인

생성된 `mountSurfaces(ctx, React)`는 `React.createElement`의 반환 타입을 슬롯 등록 콜백까지 전달한다. 기존 호출은 유지한다. 생성 선언과 `dslyx/host`는 TypeScript 5.4 이상의 `NoInfer`를 사용한다. 호스트에 맞는 React 타입을 설치하고 클라이언트가 포함된 tsconfig로 검사한다. 호스트만 대상으로 하는 빌드에서는 클라이언트의 타입 오류를 놓칠 수 있다.

이전 생성물은 패키지 업데이트만으로 바뀌지 않는다. `dslyx generate ./dsh-example --json`으로 변경 계획을 확인하고 `--write`로 다시 생성한다. 화면이 동일한 1.13.0 프로젝트에서는 선언 파일과 소유권 기록만 갱신된다. 기존 어댑터가 반환 타입 문제만 처리했다면 복제본에서 직접 호출로 바꿔 전체 타입 검사와 등록·해제를 확인한다.

## 재생성과 복구

파일 추가·이름 변경·제거 또는 meta 수정 후 다시 생성하고 빌드한다. 마지막 화면을 제거하면 빈 목록과 호출 가능한 모듈을 남긴다. 소스 본문만 바뀌면 다시 빌드하면 된다.

생성 대상은 `dslyx/surfaces.mjs`, `dslyx/surfaces.d.mts`, `dslyx/surface-host.mjs`다. `.dslyx/surfaces.json`에 각 파일의 SHA-256을 기록한다. 기록과 파일을 함께 관리한다. 사용자 파일이나 수정된 생성물이 있으면 전체 쓰기를 중단한다. 변경분을 별도 보존한 뒤 원본과 대조한다.

직접 추가한 import와 호출을 먼저 제거한다. 아래 명령으로 삭제 대상을 검토한 뒤 적용한다. 활성화 설정을 이미 제거했어도 복구할 수 있다. 사용자 TSX와 기존 단일 화면 생성물은 남는다.

```sh
dslyx generate ./dsh-example --rollback
dslyx generate ./dsh-example --rollback --write
```
