# 5단계 · 설정 검증과 저장

[1.3 마지막 저장에서 한 항목 복원](restore.ko.md)

1.2에서는 [항목별 검토와 저장](conflicts.ko.md)을 기본으로 사용한다. 아래 rebase는 기존 전체 검토용이다.
[1.1 반복 설정과 기존 프로젝트 호환성](rows.ko.md)

[편집기](../src/settings.mjs) · [React 컨트롤](../src/form-ui.mjs) · [문체 설정 예제](../fixtures/editor/client.js) · [격리 브라우저 검증](../scripts/settings.mjs)

## 화면 연결

플러그인의 settings 항목마다 createEditor를 한 번 만들고 해제 시 dispose를 호출한다. 컴포넌트마다 새로 만들면 화면 이동 시 초안을 잃는다. 호스트 방식은 클라이언트의 inject에 configForms를 추가하고 form에 hostForm(namespace, ctx.configForms.get(namespace))를 넘긴다. 설정 항목 ID와 페이지 ID는 다를 수 있다.

createFormUI(React)는 useEditor, Field, Review를 반환한다. 4단계 SettingsPage의 renderItem에서 Field에 editor, store, target: editor.target(item.id), controlId를 전달한다. actions에서 Review에 editor와 store를 전달하면 변경 전후, 오류, 취소와 적용 버튼이 나타난다. 항목의 when과 flags를 연결할 때는 useEditor(editor).values를 사용한다. 조건으로 항목이 사라져도 초안은 유지되며 검증과 저장 대상에 남는다.

|type|입력과 검증|
|---|---|
|toggle|참과 거짓|
|select|중복 없는 문자열 value와 번역 키 label을 가진 options|
|number|유한한 수, min과 max 범위, 선택적인 integer|
|text|required이면 공백만 입력할 수 없고 maxLength로 길이를 제한|
|custom|render에 전달된 props, value, set, store로 제품 컨트롤 구성|

각 필드의 동기 validate 함수는 오류 코드를 반환하거나 통과 시 undefined를 반환한다. form.오류코드에 제품별 번역을 제공할 수 있다. 기본 폼 안내는 영어다. 실제 경로는 binding.path에 선언한다. [1.0 이전 절차](migration-1.ko.md)를 먼저 확인한다.

## 저장 계약

- staged는 첫 편집 리비전을 유지하고 같은 네임스페이스의 연산만 함께 전송한다. immediate는 확인된 저장 뒤에만 대기 중인 변경을 처리한다. 중복 제출은 진행 중인 약속을 공유한다.
- 화면 ID에서 editor.target(id)로 대상을 얻는다. set(target, value)는 명시값을 쓰고 unset(target)은 사용자 계층에서 해당 값만 지운다. discard()는 미저장 초안을 버린다.
- save()의 문자열 결과는 applied, refused, unknown이다. 성공은 응답, 새 리비전, 실제 값과 사용자 계층을 대조한다. unknown이면 재조회 후 확인한다. 저장 중 다시 입력한 초안은 유지한다.
- 기본 화면에서는 resolveReview에 검토 시점의 스냅샷과 항목별 결정을 전달한다. 기존 전체 검토용 rebase도 확인 시점의 실제 리비전을 다시 검사한다. 불완전하거나 오래된 검토는 거부한다. 검토 후 별도로 저장한다.

저장이 진행되는 동안 다른 필드의 상속 해제를 예약했는데 기본값이 바뀌면, 직접 지정한 값이 그대로여도 자동으로 전송하지 않는다. 새 기본값을 확인하고 적용한다.

## 콜백 연결

```js
const form = callbackForm("my-entry", initialSnapshot, async ({operations, revision}) => {
  const result = await repository.compareAndWrite(operations, revision);
  return { outcome: result.accepted ? "applied" : "refused", snapshot: result.current };
});
const editor = createEditor({ fields, form, mode: "immediate" });
```

콜백은 리비전 비교와 변경을 원자적으로 처리한다. 초기 상태와 성공 결과는 ready, 정수 revision, writable, value, base, user를 제공한다. 외부 변경은 form.accept(next)로 전달한다. 통신 실패를 거부로 단정하지 않는다.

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
