# 12단계 · 신규 settings 프로젝트의 공통 설정 정의

[1.1 반복 설정과 기존 프로젝트 호환성](rows.ko.md)

현재 체크아웃에서 `node bin/dslyx.mjs create ../dsh-demo --template settings`를 실행한다. 생성된 폴더에서 의존성을 설치하고 `npm run build`로 검사와 빌드를 수행한다. 11단계에서 보관한 RC3 압축 파일은 이 변경 이전의 후보이므로 예전 템플릿을 생성한다.

신규 프로젝트에서 `npm run typecheck`를 실행하면 [필드 ID, 값, 선택지와 번역 키](types.ko.md)를 검사한다. 생성된 `dslyx/vendor/contract.d.mts`가 실제 정의를 참조하므로 정의를 바꿔도 별도 생성 명령이 필요 없다.

## 상한을 한 번만 변경하기

생성된 [dslyx/definition.mjs의 원본](../templates/definition.mjs)에서 `limit`의 `max: 100`만 `max: 200`으로 바꾼다. 저장 키 `limit`와 기본값 10을 유지한다. 다시 빌드한 뒤 호스트와 웹 클라이언트를 함께 다시 로드한다. 기존 42는 유지되고 200은 저장할 수 있으며 201은 양쪽에서 거부된다. 상속 복귀는 사용자 설정을 제거하므로 이 예제에서는 다시 10을 읽는다.

| 생성 파일 | 역할 |
|---|---|
| `dslyx/definition.mjs` | 카테고리, 항목, 기본값, 제약, 라벨 키와 화면 사전. 호스트와 브라우저가 함께 읽으므로 비밀값이나 환경별 코드를 두지 않는다. |
| `index.js` | 공통 항목으로 DSH Config를 만든다. 호스트 전용 스키마는 `hostOnly`에 별도로 추가한다. 공통 ID와 겹치면 빌드가 실패한다. |
| `dslyx/settings.mjs` | 호스트의 React로 설정 페이지를 등록한다. 선택적인 사용자 렌더러를 `renderers`에 필드 ID별로 지정한다. |
| `dslyx/vendor/` | 생성된 검증·변환·화면 코드. 직접 편집하지 않는다. |

## 조건부 표시

1.0의 영속 설정 템플릿에서는 항목이나 카테고리에 `when: { key: "enabled" }`를 넣으면 같은 정의의 `enabled` 토글이 켜진 동안만 탭과 검색 결과에 나타난다. 저장 전 변경과 취소도 즉시 반영한다. 조건으로 쓰는 토글은 사용자가 계속 조작할 수 있는 위치에 둔다. 없는 ID나 토글이 아닌 ID를 참조하면 빌드가 실패한다.

숨겨진 필드의 초안과 유효성 검사는 유지된다. 오류를 수정하려면 해당 토글을 다시 켠다. 0.x는 [별도 복제본으로 이전](migration-1.ko.md)한다. 직접 만든 SettingsPage의 flags 전달 방식은 그대로다.

## 지원 규칙

모든 항목에 [저장 바인딩](migration-1.ko.md)과 고유한 `id`, 번역 키 `label`, `type`, 명시적 `default`가 필요하다. `description`은 선택 사항이다. 새 라벨은 같은 파일의 `messages`에 추가한다. 예제의 제품 문구는 영어·한국어로 제공하며 다른 언어는 기존 대체 규칙을 따른다.

| 타입 | 기본 예제 | 공통 규칙 |
|---|---|---|
| toggle | enabled · false | 불리언 |
| number | limit · 10 | min·max 포함. integer가 참이면 정수만 허용 |
| text | note · 빈 문자열 | maxLength는 UTF-16 길이. required가 참이면 공백만 있는 값도 거부 |
| select | mode · auto | options의 고유 문자열 value를 저장한다. label만 번역한다. |

기본값이 제약에 어긋나거나 ID가 중복되면 브라우저 번들을 만들기 전에 실패한다. 이전 빌드가 남아 있어도 실패한 결과물을 배포하지 않는다. 공통 규칙은 네 가지 스칼라 타입으로 제한한다. 임의의 validate 함수와 custom 타입은 자동 변환하지 않는다. 이런 경우 기존 [편집기 API](settings.ko.md)를 사용할 수 있다.

## 표시 방식만 바꾸기

예를 들어 `dslyx/settings.mjs`의 빈 `renderers`를 아래처럼 바꾸면 기존 숫자 컨트롤에 단위를 붙일 수 있다. 필드 ID와 입력 연결, 읽기 전용 처리와 오류 표시를 기존 Field에 맡긴다.

```js
const renderers = {
  limit({ React, Field, item, controlId, editor, store }) {
    return React.createElement("div", null,
      React.createElement(Field, { target: editor.target(item.id), controlId, editor, store }),
      React.createElement("small", null, store.t("settings.unit")),
    );
  },
};
```

`messages`에 `settings.unit`을 추가한다. UI에서 사용하지 않는 호스트 전용 값은 예를 들어 `index.js`에서 `const hostOnly = { tracing: z.boolean().default(false) };`로 선언한다. 호스트 전용 필드는 화면 목록에 자동으로 추가되지 않는다.

## 기존 프로젝트와 검증

- 기존 생성물, 기존 저장 키와 `add --feature settings`의 동작을 유지한다. CLI를 업데이트해도 기존 소스가 바뀌지 않는다. 예전 프로젝트에 적용할 때는 별도 폴더에 생성한 뒤 ID와 범위, 기본값을 비교한다. 기존 값을 자동 이전하지 않는다.
- 저장소의 `npm test`는 실제 Schemastery와 설정 편집기의 경계값을 대조한다. `npm run test:starters -- /path/to/dsh`는 언어 전환과 편집을 검사한다.
- `npm run test:package -- /path/to/dsh`는 임시 프로필에서 42를 저장한 뒤 상한을 변경하고 다시 빌드한다. 재시작마다 42, 200, 상속 복귀 후 10을 순서대로 읽고 마지막에 등록을 제거한다. 사용자의 활성 프로필은 건드리지 않는다.
