# 1.1.0 · 반복 설정 편집

규칙 수가 달라지는 프로젝트에서만 사용한다. 1.0의 단일 필드와 고정 행은 그대로 동작한다. 반복 편집은 한 네임스페이스에서 일괄 적용하는 설정에 한정한다.

## 생성 프로젝트에서 켜기

`dslyx/definition.mjs`의 categories 배열에 다음 카테고리를 추가한다. 예제는 기존 번역 키를 재사용한다. 다른 카테고리가 같은 화면 ID나 정의 키를 쓰면 이름을 먼저 구분한다.

```js
{
  id: "rules",
  label: "common.settings",
  repeat: { rows: "rulesById", order: "ruleOrder" },
  items: [{
    id: "ruleLimit",
    label: "settings.limit",
    binding: { key: "ruleLimit", path: ["limit"] },
    type: "number", integer: true, min: 1, max: 100, default: 10
  }]
}
```

프로젝트에서 npm run typecheck와 npm run build를 실행한다. dslyx dev로 열고 규칙 두 개를 추가해 서로 다른 한도를 입력한다. 행을 이동한 다음 검색과 변경 검토에서 처음 편집한 항목을 다시 찾는다. 적용 후 DSH에서 다시 열어 값과 순서를 확인한다. **행 삭제는 적용 전까지 초안으로 남는다.** 취소하면 마지막 저장 상태로 돌아간다.

- rows와 order는 서로 다른 최상위 저장 키다. 한 그룹의 모든 필드는 같은 행 키를 사용하고 각 필드의 상대 경로는 한 칸이다. 최종 경로는 예를 들어 ["rulesById","A","limit"]이다. 다른 그룹·고정 필드·호스트 전용 설정과 저장 위치가 겹치지 않아야 한다.
- 토글, 숫자, 텍스트, 선택 필드와 같은 행의 토글 조건을 지원한다. 예를 들어 같은 items에 key가 ruleEnabled인 토글을 정의하면 when: {key:"ruleEnabled"}로 조건을 건다. 그룹 전체의 when은 고정 토글을 참조한다.
- 새 행은 crypto.randomUUID가 제공되는 환경에서 키를 발급한다. 화면의 짧은 키는 표시용이다. 저장·호출에는 전체 키를 쓴다. 정렬 인덱스나 변경 가능한 문구를 키로 쓰지 않는다.
- 행별 버튼과 오류 문구는 제품 사전의 rows.add, rows.up, rows.down, rows.remove, rows.inherited, rows.invalid, rows.conflict로 바꿀 수 있다. 기본값은 한국어·영어다.

## 편집기 API

생성된 템플릿은 자동으로 연결한다. 직접 연결하는 경우 createEditor에 고정 fields와 별도의 groups 배열을 전달한다. groups에는 위와 같은 카테고리를 넣는다. hostForm 또는 callbackForm을 사용한다. 단일 키 전용 어댑터 및 즉시 저장은 지원하지 않는다.

```js
const a = editor.addRow("rules");
const b = editor.addRow("rules", a); // A 앞에 삽입
editor.set(editor.target("ruleLimit", a), 42);
editor.moveRow("rules", b); // 끝으로 이동
const result = await editor.save();
```

rows(group)는 현재 순서의 {key, removable} 목록이다. moveRow(group, key, before)는 지정한 키 앞에 놓는다. removeRow(group, key)는 새로 만든 행과 사용자 계층이 소유한 행만 허용한다. unset(target)은 대상 필드만 상속으로 되돌린다. 저장 요청은 한 리비전에서 행별 set/unset, 순서 배열, 필드 경로 변경을 함께 보낸다. 구조 변경이 없으면 순서 배열을 보내지 않는다. 사용자 콜백은 이 연산들을 순서대로 원자적으로 반영해야 한다.

행 객체의 키와 순서 배열이 일치하지 않거나 순서가 중복되면 편집기를 읽기 전용으로 전환한다. 스키마는 필드 형식을 검증하고 dslyx 편집기는 키 집합을 검증한다. 외부에서 직접 쓰는 저장소도 같은 제약을 적용해야 한다. 다른 탭에서 삭제한 행을 초안으로 재생성하지 않는다. 구조 변경 중 충돌이 나면 저장을 멈춘다. 1.2부터 [항목별 검토](conflicts.ko.md)에서 변경을 선택하고 별도로 저장한다. 1.1에서는 취소 후 최신 상태에서 다시 편집한다.

## 이전과 복귀

1. 1.0 사용자 프로젝트는 수정할 필요가 없다. 도입할 때는 원본 소스·잠금 파일·vendor·.dslyx와 호스트 및 계층별 설정을 같은 리비전에서 백업한다. 복사본에서 update 미리보기 후 명시적으로 적용한다. 기존 맞춤 렌더러를 반복 행에 사용할 때는 props.item.sourceId로 원래 정의를 찾고 props.target으로 편집한다.
2. 배열은 자동 이전하지 않는다. 원본 사본에 불변 ID가 있을 때만 각 ID를 객체 키로 보존하고 순서 목록을 따로 만든다. ID는 영숫자로 시작하고 영숫자·점·밑줄·하이픈만 쓴다. 중복·누락·재사용 가능성이 있거나 하위 계층에서 제공한 행을 구별할 수 없으면 중단한다. 원래 기본값·사용자 override 유무와 정렬을 대조한다.
3. 1.0으로 돌아갈 때는 먼저 쓰기를 멈춘다. 1.0의 고정 행 정의에 각 행의 전체 키와 같은 세그먼트 경로를 명시하고 기존 순서는 별도로 보존한다. 동적 정의를 그대로 1.0 편집기에 넣지 않는다. 신규 행과 변경된 값을 확인한 뒤 호스트·UI·vendor를 한 세트로 전환한다. 이전 배열 복원 전에는 백업 이후 변경분을 별도 사본에서 병합한다. update --restore는 설정 데이터를 복원하지 않는다.
