# 5단계 · 설정 검증과 저장

[편집기](../src/settings.mjs) · [React 컨트롤](../src/form-ui.mjs) · [문체 설정 예제](../fixtures/editor/client.js) · [격리 브라우저 검증](../scripts/settings.mjs)

## 화면 연결

플러그인의 settings 항목마다 createEditor를 한 번 만들고 해제 시 dispose를 호출한다. 컴포넌트마다 새로 만들면 화면 이동 시 초안을 잃는다. 호스트 방식은 클라이언트의 inject에 configForms를 추가하고 form에 ctx.configForms.get(설정 항목 ID)를 넘긴다. 설정 항목 ID와 페이지 ID는 다를 수 있다.

createFormUI(React)는 useEditor, Field, Review를 반환한다. 4단계 SettingsPage의 renderItem에서 Field에 editor, store, id, controlId를 전달한다. actions에서 Review에 editor와 store를 전달하면 변경 전후, 오류, 취소와 적용 버튼이 나타난다. 항목의 when과 flags를 연결할 때는 useEditor(editor).values를 사용한다. 조건으로 항목이 사라져도 초안은 유지되며 검증과 저장 대상에 남는다.

|type|입력과 검증|
|---|---|
|toggle|참과 거짓|
|select|중복 없는 문자열 value와 번역 키 label을 가진 options|
|number|유한한 수, min과 max 범위, 선택적인 integer|
|text|required이면 공백만 입력할 수 없고 maxLength로 길이를 제한|
|custom|render에 전달된 props, value, set, store로 제품 컨트롤 구성|

각 필드의 동기 validate 함수는 오류 코드를 반환하거나 통과 시 undefined를 반환한다. form.오류코드에 제품별 번역을 제공할 수 있다. 기본 폼 안내는 영어다. 호스트의 한 단계 경로에 있는 스칼라 값을 지원한다. 중첩 객체 편집과 비밀값 표시는 예제의 범위 밖이다. 변경 검토에는 실제 값이 표시되므로 자격 증명에 사용하지 않는다.

## 저장 계약

- staged는 첫 변경 시점의 revision을 고정한다. save()가 변경 목록 전체를 한 번의 mutate(ops, expectedRevision)에 전달한다. 중복 클릭은 진행 중인 요청을 공유한다.
- immediate는 검증된 값을 즉시 보낸다. 저장 중 추가 입력은 가장 최근 초안으로 합쳐 앞선 요청 성공 후 순서대로 보낸다. 실패하면 자동 반복을 멈추고 수동 재시도를 제공한다.
- unset(id)는 사용자 설정을 제거하는 작업이다. 현재 값이 기본값과 같아도 user에 키가 있으면 상속 복원을 지원한다. discard()는 저장 전 초안만 버린다.
- 동시 변경 시 최신 값과 초안이 함께 표시된다. rebase(검토한 리비전)는 현재 리비전이 검토한 것과 일치할 때만 초안의 기준을 바꾼다. 저장은 다시 적용해야 한다. 재검토 없이 충돌을 자동으로 덮어쓰지 않는다.
- 성공 응답과 최신 스냅샷이 일치해야 보낸 변경을 지운다. 전송 이후 새로 편집한 항목은 유지한다. 저장 실패 시 오류의 field가 알려져 있으면 해당 입력에 표시하고, 여러 필드 중 원인을 모르면 폼 전체 오류로 표시한다. 미저장 초안은 메모리에만 남는다.

## 콜백 연결

```js
const form = callbackForm(initialSnapshot, async (ops, expectedRevision) => {
  const result = await repository.compareAndWrite(ops, expectedRevision);
  return { ok: result.accepted, snapshot: result.current };
});
const editor = createEditor({ fields, form, mode: "immediate" });
```

initialSnapshot과 반환 스냅샷은 status가 ready이고 정수 revision, writable, value, base, user가 있어야 한다. 저장소는 리비전 비교와 변경을 원자적으로 처리하고, 성공 시 증가한 리비전과 확정된 값을 돌려줘야 한다. 충돌 시 최신 스냅샷을 함께 보낸다. 외부 알림은 form.accept(snapshot)로 전달한다. 이전 또는 동일 리비전은 무시한다. 서버가 리비전 검사를 생략하면 클라이언트만으로 동시 쓰기를 보장할 수 없다. 별도 편집기 사이에는 공통 트랜잭션이 없다.

## 검증 기록

Linux, Chrome 159.0.8154.112, DSH 0.4.0-alpha.1 및 0.4.0-rc.1에서 임시 프로필과 문체 설정 예제를 사용했다. 기존 Natural Korean 제품과 사용자 프로필은 변경하지 않았다.

- 화면에서 예산 20을 차단했다. 화면 상한은 1000, 테스트용 호스트 상한은 900으로 설정해 950을 호스트에서 거부하도록 했다. 저장값 280과 초안 950을 확인한 후 360으로 수정해 저장했다.
- 같은 화면의 미리보기는 별도 콜백으로 즉시 저장했다. 첫 요청 실패를 주입하고 오류 위치와 선택값을 확인한 뒤 두 번째 요청에서 성공했다.
- 별도 쓰기로 지침을 먼저 변경했다. 충돌 검토 후 적용하고 새로고침하여 지침, 말투, 예산 420이 일치함을 확인했다. 지침만 상속값으로 돌린 다음 예산 420이 남아 있는지 확인했다.
- 두 호스트에서 320px 패널 가로 넘침과 4단계 페이지 회귀 검사를 통과했다. 중복 호출, 지연 응답, 전송 중 추가 입력, 읽기 전용, 거부와 재시도는 [자동화 테스트](../tests/settings.test.mjs)로 검사한다.

### RC2 검증 및 오류 이동

숫자 범위가 뒤집혔거나 유한하지 않은 경우, 텍스트 길이 제약이 음수 또는 정수가 아닌 경우 초기화 단계에서 필드 ID와 함께 거부한다. 신규 settings 프로젝트는 빌드 시 카테고리와 필드를 먼저 검증한다. `actions: ({ locate }) => React.createElement(Review, { editor, store, locate })`를 연결하면 검토 영역에서 잘못된 필드 이름을 눌러 해당 탭과 입력으로 이동할 수 있다. 조건으로 숨겨진 항목은 먼저 표시 조건을 복원한다.

저장 요청 중 다른 필드를 편집했을 때 응답에 그 필드의 외부 변경이 들어 있으면 초안을 유지하고 충돌 검토를 요구한다. 즉시 저장 모드에서도 충돌을 확인하기 전까지 다음 쓰기를 보내지 않는다.

## RC3 저장과 복구

- 로딩이나 일시적 오류를 거쳐도 이미 확인한 리비전보다 오래된 응답은 적용하지 않는다. 최신 리비전과 초안이 다르면 충돌을 검토한 뒤 다시 적용한다.
- 다른 항목의 저장 중에 상속값을 바꿨다가 원래 값으로 되돌리면 해당 항목의 사용자 설정을 새로 만들지 않는다. 이미 전송한 항목에 대한 후속 변경은 보존한다.
- 성공 응답이 와도 일괄 요청 중 값 변경이나 상속 복원이 누락되면 초안을 유지한다. 즉시 저장이 실패하면 자동 전송을 멈추고 수동 재시도에 최신 초안을 사용한다.
- 저장된 선택값이 선택지에서 사라졌다면 이전 값을 비활성 옵션으로 표시한다. 사용자가 새 값을 선택하기 전까지 저장값은 바뀌지 않는다.

## 변경 내역에서 수정하기

변경한 항목마다 기존 값과 초안을 왼쪽에서 오른쪽 순으로 비교한다. 좁은 화면에서는 항목명 아래에 두 값이 나란히 표시된다. SettingsPage의 actions에서 받은 locate를 Review에 전달하면 항목명을 눌러 해당 탭과 입력란으로 돌아간다. 숨겨진 항목이나 locate가 없는 화면은 이름만 표시한다.
