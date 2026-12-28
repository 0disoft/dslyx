# 16단계 · 설정과 번역 키를 편집기에서 검사하기

[1.1 반복 설정과 기존 프로젝트 호환성](rows.ko.md)

새 `settings` 프로젝트는 [공통 정의](definition.ko.md)에서 타입을 읽는다. dslyx 저장소에서 다음 명령을 실행한다.

```sh
node bin/dslyx.mjs create ../dsh-example --template settings
cd ../dsh-example
npm install
npm run typecheck
npm run build
```

편집기에서 생성한 프로젝트 폴더를 열고 프로젝트에 설치된 TypeScript 버전을 사용한다. CI에서는 같은 폴더에서 `npm run typecheck`를 실행한다. JavaScript 빌드는 계속 `node build.mjs`로 동작하며 타입 검사나 선언 재생성에 의존하지 않는다.

## TypeScript에서 사용하기

다음 파일을 생성 프로젝트의 `edit.mts`에 둔다. 호출자가 기존 설정 편집기와 언어 저장소를 전달한다. 타입만 가져오므로 실행할 때 별도의 contract 모듈이 필요하지 않다.

```ts
import type {
  Choice, SettingsEditor, Translator, Values
} from "./dslyx/vendor/contract.mjs";

export function edit(editor: SettingsEditor, store: Translator,
                     mode: Choice<"mode">, limit: Values["limit"]) {
  editor.set(editor.target("mode"), mode);
  editor.set(editor.target("limit"), limit);
  return store.t("settings.limit");
}
```

기본 정의에서 `mode`는 `"auto" | "manual"`, `limit`는 숫자다. `editor.set(editor.target("limti"), 5)`, `editor.set(editor.target("limit"), "5")`, `editor.set(editor.target("mode"), "other")`와 `store.t("settings.limti")`는 호출 위치에서 오류가 난다.

## JavaScript에서 사용하기

일반 JS 파일은 그대로 빌드할 수 있다. 검사할 파일에만 아래처럼 주석을 추가한다. 예시 파일명은 `checked.mjs`다. 같은 경로에 같은 이름의 `.mts`가 있으면 TypeScript가 그 파일을 우선할 수 있다.

```js
// @ts-check
/** @param {import("./dslyx/vendor/contract.mjs").SettingsEditor} editor */
export function enable(editor) {
  editor.set(editor.target("enabled"), true);
}
```

생성한 tsconfig는 루트와 src 아래의 mjs, mts, ts 파일 및 `dslyx/definition.mjs`를 포함한다. src 안에서 가져올 때는 상대 경로를 조정한다. 다른 위치에서 검사할 파일은 include에 추가한다.

## 무엇을 검사하나

| 타입 | 기준 |
|---|---|
| FieldId | categories에 있는 항목 ID |
| Values | ID별 boolean, number, string 또는 각 선택지의 값 |
| Choice&lt;ID&gt; | 해당 select의 options에 선언한 값 |
| Setting | ID와 값의 올바른 쌍 |
| MessageKey | 공통 사전과 제품 사전 중 하나 이상에 있는 키 |
| SettingsEditor, Translator | 위 타입을 적용한 set, unset, t 메서드 |

`definition.mjs`의 JSDoc은 리터럴 ID와 선택지를 보존한다. 설정 라벨, 설명, 옵션 라벨, 필드 타입과 기본값, 빈 선택지 목록을 검사한다. 선택지에 없는 기본값은 정의 아래의 `ValidDefaults` 검사에서 보고한다. ID나 번역 키를 지우거나 선택지를 바꿔도 선언 파일을 다시 만들 필요가 없다.

타입 검사는 동적 문자열이나 모든 언어의 번역 완성도를 보장하지 않는다. 범위, 정수 여부, 중복 ID와 사용자 정의 검증 등은 기존 실행 경로에서 확인한다. 공유 호스트 스키마는 임의 검증 함수를 허용하지 않는다. 사용자 정의 검증에는 [편집기 API](settings.ko.md)를 사용한다.

## 기존 프로젝트

`dslyx/vendor/contract.d.mts`는 [업데이트 기록](update.ko.md)에 포함된다. 사용자 정의와 tsconfig는 사용자 소유다. 기존 프로젝트에 없는 파일은 update가 자동으로 만들지 않는다. 이전 설정형은 새 프로젝트를 별도로 생성해 선언 파일과 정의의 JSDoc, TypeScript 개발 의존성, typecheck 스크립트 및 tsconfig를 비교한 뒤 필요한 부분을 병합한다. 기존 tsconfig에서는 `allowJs`를 켜고 실제 정의 파일을 포함한다. 생성 기록을 다른 프로젝트에서 복사하지 않는다. `add --feature settings`의 임시 화면에는 이 타입이 생성되지 않는다.
