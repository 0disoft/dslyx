# 기존 저장 방식에 정수 설정 하나 연결하기

기존 플러그인에서 입력란과 호스트가 같은 정수 범위를 사용하도록 TypeScript 선언과 호스트 식을 만든다. 이미 사용하는 저장 API, 문서 구조, 리비전 처리와 오류 표시는 유지한다. 파일을 읽거나 수정하지 않으며 다른 스키마 전체를 변환하지 않는다.

## 먼저 저장 규칙 선택하기

| 기존 규칙 | 두 번째 인수 | 필드가 없을 때 |
|---|---|---|
| Schemastery의 volatile 설정 | `schemastery-volatile` | 호스트가 기본값을 제공한다. null도 기본값으로 해석할 수 있다. |
| Zod 4 엄격한 문서의 선택 필드 | `zod-optional` | 문서에 키가 없는 상태를 보존한다. 입력란만 기본값을 표시한다. null은 거부한다. |

라이브러리 이름만으로 저장 의미를 유추하지 않는다. 두 방식 사이에 저장 데이터를 자동 이전하지 않는다. 소수 한도, 제외 경계, 별도 간격, 변환, 사용자 검증, nullable 등 다른 조건이 있으면 직접 검토한다. Schemastery의 step은 하한을 기준으로 계산하므로 음수 하한은 이 경로에서 제외한다.

## 제안 확인하기

```js
import { planInteger } from "dslyx/integer";

const plan = planInteger({
  id: "previewDays", type: "number", integer: true,
  min: 1, max: 30, default: 7,
}, "schemastery-volatile");

if (plan.status === "review") {
  console.error(plan.reason);
} else {
  console.log(plan.source);
  console.log(plan.schema);
}
```

입력은 예시에 있는 여섯 속성만 가진 일반 객체다. 키에는 영문자와 밑줄, 첫 글자 이후에는 숫자도 쓸 수 있다. 범위와 기본값은 안전한 정수이며 두 끝값을 포함한다. 검토가 필요한 경우에는 코드가 나오지 않는다.

### CI Diet 방식

1. `source`를 새 공유 파일에 둔다. `Setting.key`는 문자열 키이고 `Limits.min`, `Limits.max`, `Limits.initial`은 숫자다.
2. 기존 호스트에서 두 상수를 import하고 `Schema.object` 안의 `[Setting.key]`에 `schema`로 출력된 식을 넣는다. 식은 기존 Schemastery의 `Schema` 바인딩을 사용한다.
3. 클라이언트 필드에서 같은 키와 상하한을 참조하고 기존 정수 입력 검사를 사용한다. 번역은 기존 사전에 추가한다. 호스트·클라이언트를 모두 다시 빌드한다.

[실행 예제](../scripts/pilot/ci-diet.mjs)는 클라이언트 컴파일러가 const enum을 인라인하므로 별도 로더 항목이 필요 없다. 다른 빌드에서 런타임 import가 남는다면 모듈 목록과 번들 결과를 확인한 뒤 수동으로 연결한다.

### Natural Korean 방식

같은 예제에서 두 번째 인수를 `zod-optional`로 바꾸면 `source`가 `field`를 내보낸다. [실행 예제](../scripts/pilot/variants.mjs)처럼 Zod 4의 `z`와 `field`를 사용해 기존 문서 스키마의 `[field.id]`에 출력된 식을 넣는다. 입력란은 `doc[field.id] ?? field.default`로 표시하고 `min`, `max`, `step=1`을 적용한다. 기존 문서 저장 함수를 통해서만 값을 갱신한다.

## 변경과 복구

상한 변경은 공유 선언 한 곳에 반영하고 양쪽을 다시 빌드한다. 기존 값이 새 범위 밖에 있다면 적용 전 처리 방식을 결정한다. 정상값 저장, 범위 밖 거부, 재시작 후 유지와 기존 문서 동등성을 별도 프로필에서 검사한다. 출력된 문자열은 검토용 소스이므로 동적으로 평가하지 않는다.

복구할 때는 새 키가 들어간 문서를 먼저 백업한다. 이전 버전의 엄격한 스키마는 새 키를 거부할 수 있다. 기존 저장 경로에서 해당 키를 제거하거나 변경 전 문서를 복구한 다음 공유 선언과 호스트·입력란 연결을 되돌린다.
