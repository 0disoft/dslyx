# dslyx 1.0.0 · 고정된 설정 대상과 RC5 이전

이번 범위는 하나의 설정 네임스페이스에서 고정된 화면과 저장 대상을 연결하는 것이다. 동적 행 생성·삭제·이동과 자동 병합은 포함하지 않는다. 공식 ConfigForm의 mutate 계약과 일반 정적 페이지의 flags는 유지한다.

## 설계 근거와 적용 범위

- Natural Korean의 src/v1/rule-order.ts에서 ruleSequence는 ID별 정책과 의존성에 따라 순서를 정한다. ChatGPT Connect의 src/plugin/restore.ts에서 favoritesReordered는 모델 식별자에 따른 위치 변화와 내용 변경을 따로 판정한다. 두 사례 모두 표시 위치가 대상의 식별자가 될 수 없다는 근거다. 두 제품을 직접 이전하거나 작업 시간 절감 효과를 측정하지 않았다.
- 한 항목은 화면 ID, 정의 키, 선택적인 고정 행 키, 실제 저장 경로를 가진다. 예를 들어 다음 두 항목은 서로 다른 화면 컨트롤이며 같은 종류의 값을 각각 저장한다.

```js
const items = ["A", "B"].map(row => ({
  id: "screen-" + row, label: "rules." + row, type: "number",
  binding: { key: "limit", row, path: ["rulesById", row, "limit"] },
  min: 1, max: 100, integer: true, default: 10
}));
```

위 코드는 구조 설명용이다. 생성된 정의의 리터럴 타입 추론을 유지하려면 각 항목을 배열 안에 직접 선언한다. 정적 순서는 categories의 items 순서로 표현하고 저장은 키별 객체로 분리한다. 인덱스, 재사용되는 이름이나 순번을 행 키로 쓰지 않는다. 제품이 불변 키를 보장하지 못하는 목록은 연결하지 않는다. 호스트 전용 설정은 index.js의 hostOnly에 둔다.

- 단일 값의 예는 `{id:"quota", binding:{key:"limit",path:["limit"]}, label:"settings.limit",type:"number",default:10}`이다. 점이 있는 원래 키는 `["a.b"]` 한 칸으로 유지한다. 중복 대상과 경로, 부모·자식 경로 충돌, 잘못된 행 경로, 잘못된 토글 참조는 빌드에서 중단한다.
- 조건은 `when: {key:"enabled"}` 또는 `when: {key:"enabled",row:"A"}`다. 제품의 mount 네 번째 인자는 저장 네임스페이스이며 생략 시 화면 ID를 사용한다. 원본 configForms.get 호출 및 cordis.patch.yml에서 실제 이름을 확인한다.
- 직접 작성한 컨트롤은 `editor.target(item.id)`로 대상 객체를 얻고 `editor.read(target)`, `editor.set(target, value)`, `editor.unset(target)`을 사용한다. 렌더러는 target을 Field에 전달한다. 검사 결과와 오류 이동은 화면 ID를 사용한다. [콜백과 저장](settings.ko.md) · [편집기 타입](types.ko.md)

## 원본 보호와 이전

1. 편집과 동기화를 멈춘다. 원본 CLI 아카이브, 프로젝트 소스·잠금 파일·vendor·.dslyx 기록, 호스트 버전·프로필·사용자 설정과 리비전을 **같은 시점**에 접근 제한된 위치로 복사한다. 실제 프로필과 비밀값은 저장소나 진단 로그에 넣지 않는다.
2. RC5 도구로 원본 사본을 확인한다. 아래 명령은 1.0 저장소 루트에서 별도 작업 사본을 대상으로 실행한다. 1.0을 설치한 소비자는 bin 경로 앞에 node_modules/dslyx/를 붙인다. 기존 디렉터리에 출력을 덮어쓰지 않는다.

```sh
set -e
old=/path/to/copy/dsh-demo
work=$(mktemp -d)
new="$work/$(basename "$old")"
node bin/migrate-rc5.mjs "$old" > "$work/proposed.mjs"
node bin/dslyx.mjs create "$new" --template settings
diff -u "$old/dslyx/definition.mjs" "$work/proposed.mjs" || test "$?" = 1
```

3. 변환기는 원본을 실행하지 않고 원래 파일을 쓰지 않는다. RC5 기본 영속 템플릿과 정적 정의만 지원한다. 항목 ID는 문자 그대로 저장 키로 유지하며 토글 참조를 변환한다. 정의 내부의 주석과 서식은 비교 후 필요하면 복구한다. 동적 정의, 변경된 연결부·vendor, 불일치한 이름, 누락된 기록은 수동 매핑 대상이다. 실패로 생긴 빈 출력은 적용하지 않는다.
4. 패치를 검토한 뒤 **새 프로젝트에서만** proposed.mjs를 dslyx/definition.mjs로 복사한다. 기존 번역·사용자 소스·호스트 전용 제약과 의존성을 개별 대조한 뒤 병합한다. 새 vendor와 설정 진입점, 생성 기록은 한 세트로 유지한다. 변환기는 제품별 소스나 저장 데이터를 이전하지 않는다. 구 CLI로 새 프로젝트에 update를 실행하지 않는다.
5. 새 폴더에서 npm install --ignore-scripts, npm run typecheck, npm run build를 실행한다. 저장소에서 node bin/dslyx.mjs doctor "$new"를 실행한다. 격리 프로필에서 기존 42 유지, 명시값 10과 상속 10, A와 B의 독립 쓰기, 두 탭 충돌 및 재시작을 확인한다. 비교 전까지 원본 배포를 교체하지 않는다.

## 승인과 복구

저장 결과를 문자열로 비교한다. unknown이면 자동 재전송하지 않는다. 권위 있는 상태를 재조회하고 콜백은 form.accept(next)로 전달한다. 불확실한 쓰기를 수동 확인하기 전에는 다시 적용하지 않는다. 1.2부터 기본 화면은 [항목별 검토](conflicts.ko.md)를 사용한다. 아래 예시는 기존 전체 검토를 유지하는 화면에서 각 대상의 결정을 전달하는 방법이다.

```js
const review = editor.getSnapshot();
// 사용자가 본 review와 그때 결정한 selections를 그대로 전달한다.
const decisions = review.changes.map(({id,target}) => ({target,action:selections.get(id)}));
if (!editor.rebase(review, decisions)) throw Error("설정과 초안을 다시 검토하세요.");
```

결정은 keep 또는 discard이다. 누락·중복되거나 기준이 바뀌면 저장하지 않는다. 저장은 별도 동작이다. 구 콜백은 flatCallbackForm(initial, oldWrite)과 adaptFlatForm(namespace, flat)으로 단일 세그먼트에 한해 연결한다.

복귀하려면 쓰기를 중지하고 미확정 요청과 이후 리비전을 확인한다. 이후 변경이 있으면 별도 사본에서 병합한다. 원본 프로필에 과거 백업을 곧바로 덮어쓰지 않는다. CLI·잠금 파일·소스·vendor·호스트·설정 백업을 함께 복원하고 다시 빌드해 기존 값과 상속 상태를 확인한다. update --restore는 도구 파일만 복원한다.
