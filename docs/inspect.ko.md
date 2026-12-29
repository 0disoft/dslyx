# 플러그인의 등록 경로와 번역 출처 확인

저장소 루트에서 실행한다. 대상 폴더를 생략하면 현재 폴더를 읽는다. 대상 코드 실행, 패키지 설치, 파일 변경은 없다.

```sh
node bin/dslyx.mjs inspect ../dsh-existing
node bin/dslyx.mjs inspect ../dsh-existing --json
```

## 결과 읽기

경로는 프로젝트 기준이며 행과 열은 1부터 센다. 검사 완료는 종료 코드 0이다. 미확인 항목이 있어도 0이므로 자동화에서는 `unresolved`를 확인한다. 잘못된 인자나 읽기 실패로 검사를 마치지 못하면 2다.

- `entry`와 `candidates`에서 진입점을 확인한다. `files`는 검사한 소스 목록이고 `imports`는 각 참조 위치와 연결된 상대 경로 `target`을 담는다.
- `registrations`에서 `slot`과 `id`를 찾고 `path`를 따라 진입점부터 등록 함수까지 확인한다. 설정 연결과 템플릿 판정은 [doctor](doctor.ko.md)에서 확인한다.
- `translations`의 호출 위치에서 `key`, `namespace`, 번역 함수의 `binding`과 경유 위치 `via`를 확인한다. `definitions`에는 언어별 정의 위치와 추적 가능한 경우 사전 등록 위치 및 경유 경로가 나온다. 번역 검사는 전체 소스를 대상으로 하므로 진입점에서 호출되지 않는 파일도 포함한다. 누락 키와 인자 오류는 [check](check.ko.md)로 판정한다.

## 1.16.0 · 같은 등록 코드를 여러 번 사용하는 경우

`ctx.slots`와 `ctx.get("slots")`를 가리키는 const 별칭, 구조 분해한 슬롯 서비스, 정적으로 확인한 등록 함수 인수와 고정 배열의 `for…of`를 추적한다. 다음 예시에서는 등록문이 하나여도 두 건이 나온다.

```js
export const inject = ["slots"];
export function apply(ctx) {
  const slots = ctx.get("slots");
  const rows = [
    ["sidebar.panellist", { id: "tools" }, Icon],
    ["main", { key: "tools" }, Page],
  ];
  for (const [name, options, view] of rows)
    ctx.effect(() => slots.inject(name, () => slots.register({ name, ...options }, view)));
}
```

각 결과의 file·line·column은 실제 register 호출을 가리킨다. path에는 해당 배열 행이나 래퍼 호출 위치가 들어간다. 여러 결과가 같은 등록문을 가리킬 수 있으므로 등록문 줄 번호만으로 중복을 제거하지 않는다.

분기에 따라 등록 여부가 달라지거나 ID가 동적이면 확정하지 않는다. `ctx.effect` 유무에 따라 같은 함수를 effect에 넘기거나 직접 부르는 단순 대체 경로는 한 건으로 센다. slots 주입이 선언된 경우의 `if (!slots) return`은 서비스 가용성 검사로 본다. 고정 배열은 256행까지 분석한다. 임의의 실행 코드나 콜백 동작을 예측하지 않는다.

- `dynamic-registration`은 최종 슬롯 이름이나 ID를 확정하지 못한 경우다. 실제 호출의 옵션과 펼침 속성을 확인한다.
- `indirect-registration`은 등록을 보장할 수 없는 호출 경로다. 조건문이나 지연 콜백을 확인한다.
- 정적 등록 탐지와 서비스 선언 검사는 구분한다. 예를 들어 설정 화면을 발견해도 package.json의 dsh.client.inject에 설정 서비스가 빠져 있으면 doctor가 missing을 보고할 수 있다.

## 미확인 결과 해석

정확한 상대 경로 또는 확장자 생략 시 후보가 하나인 모듈에서 정적 ESM import, 이름 변경, 명시적 재수출과 정적 사전을 추적한다. 번들러 경로 매핑과 런타임 분기 결과는 추론하지 않는다.

- `external`은 외부 패키지 등 상대 경로가 아닌 참조다. `outside-scope`는 상위 경계 이탈이나 vendor 등 검사 제외 경로다. 심볼릭 링크를 따라가지 않으므로 `unresolved-module`이면 실제 파일 경로도 확인한다.
- `dynamic-import`, `ambiguous-binding`, `ambiguous-module`, `cycle`은 각각 동적 로딩, 이름 충돌, 파일 후보 중복, 순환 참조다. `indirect-registration`은 조건문이나 콜백 등에서 등록 실행을 확정할 수 없는 경우다.
- `dynamic-key`, `ambiguous-namespace`, `unresolved-dictionary`, `unresolved-key`는 호출과 정의를 확정하지 못한 이유다. 사전이 동적으로 구성되면 실제 번역이 있어도 정의가 비어 있을 수 있다.

정적 경로가 확인돼도 호스트가 실제로 슬롯을 표시하거나 번역을 선택했다는 보장은 없다. 고정 사례는 `node --test tests/inspect.test.mjs`로 재검증한다.
