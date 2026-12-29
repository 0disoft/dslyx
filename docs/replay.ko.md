# 설정 편집 순서를 회귀 테스트로 재생하기

`dslyx replay`는 매 실행마다 정적 정의와 기본값으로 새 설정 편집기와 모의 폼을 만든다. Playground와 같은 저장·충돌·복원 코드를 사용한다. 브라우저, DSH 프로필, 모델 호출은 필요 없다. 화면의 실제 DOM, 맞춤 렌더러, 호스트 디스크 저장은 이 검사 범위에서 제외된다.

## 예제 실행

저장소에서 다음 명령을 실행한다. 설치한 패키지에서는 `dslyx replay node_modules/dslyx/docs/replay/08-move-edit.json --json`으로 같은 사례를 실행할 수 있다.

```sh
node bin/dslyx.mjs replay docs/replay/08-move-edit.json --json
node bin/dslyx.mjs replay docs/replay/05-peer.json --json
node bin/dslyx.mjs replay docs/replay/07-restore.json --json
```

[행 이동 후 편집](replay/08-move-edit.json)은 두 행을 추가하고 순서를 바꾼 뒤 처음 생성한 행의 점수를 바꾼다. 두 번 저장하면 총 다섯 연산이 전송된다. 최종 순서는 `["r2", "r1"]`이다. [양측 변경](replay/05-peer.json)은 같은 설정을 두 편집기에서 바꾸고 상대 값을 선택한다. [부분 복원](replay/07-restore.json)은 함께 저장한 두 필드 중 하나만 이전 상태로 되돌린다.

## 내 프로젝트에서 시작하기

설정 프로젝트 루트에 `case.json`과 `inputs.json`을 둔다. 먼저 정의 지문을 확인한다.

```sh
dslyx replay --fingerprint dslyx/definition.mjs
```

기본 settings 템플릿의 `inputs.json` 예시는 다음과 같다. 실제 사용자 값이나 시크릿을 넣지 않는다.

```json
{"myLimit":42}
```

아래 `fingerprint`를 출력된 SHA-256으로 바꾼다. 이 지문은 정적으로 읽은 namespace와 categories를 기준으로 계산한다. 번역 사전이나 빌드 전체의 해시는 아니다. 템플릿의 limit 필드는 고급 탭에 있으므로 먼저 `advanced`를 선택한다.

```json
{
  "format": 1,
  "definition": "dslyx/definition.mjs",
  "fingerprint": "여기에 지문을 붙여 넣으세요",
  "surface": "settings",
  "scenario": "normal",
  "fixture": "inputs.json",
  "steps": [
    {"action":"select","category":"advanced"},
    {"action":"input","field":"limit","input":"myLimit"},
    {"action":"apply"},
    {"action":"expect","state":"ready","field":"limit","value":"myLimit","explicit":true,"operations":1}
  ]
}
```

```sh
dslyx replay case.json --json
```

## 형식 1의 규칙

- 화면은 `settings`다. 시나리오는 `normal`, `empty`, `slow`, `error`, `conflict`, `readonly` 중 하나다. 단계 수는 1~500개, 선택적인 `timeoutMs`는 전체 재생에 1~60000ms이며 기본값은 10000ms다.
- 정의와 입력 파일은 케이스 폴더 아래의 상대 경로로 지정한다. 경로에는 영문·숫자·밑줄·점·하이픈과 폴더 구분자 /를 사용한다. 상위 경로, 숨김 폴더, 심볼릭 링크, 외부 URL은 사용할 수 없다. 케이스와 입력은 각각 최대 1 MiB다.
- 입력 파일은 [합성 값 사전](replay/inputs.json)이다. 이름은 영문으로 시작하며 영문·숫자·밑줄·하이픈을 사용한다. 값은 대상 필드 제약에 맞는 불리언, 숫자, URL이 없는 문자열이다. 입력과 기대값은 이름으로만 참조한다. [저장 진단](playground.ko.md#save-trace)은 사건 순서를 파악할 때만 참고한다. 기록으로부터 누락된 값을 추정하지 않는다.
- 모든 단계를 먼저 검사한다. 정의 지문 불일치, 불완전한 입력, 임의 명령이나 알 수 없는 속성은 실행 전에 거부한다. 대상 모듈을 실행하지 않으며 정적으로 읽지 못하는 정의는 사용할 수 없다.

| action | 동작 |
|---|---|
| select | 표시된 탭을 `category` ID로 선택한다. 시작 시 첫 표시 탭이 활성화된다. |
| input / unset | 활성 탭의 `field`에 `input`을 입력하거나 상속으로 되돌린다. 선택 필드도 input을 쓴다. 반복 필드는 `row`를 함께 지정한다. |
| add / move / remove | `group`에 행을 추가하거나 `row`를 이동·삭제한다. add와 move의 `before`를 생략하면 맨 뒤로 간다. 행 별칭은 전체 생성 순서에 따라 r1, r2, …로 부여한다. 이동하거나 삭제해도 재번호를 매기지 않는다. |
| cancel | 아직 적용하지 않은 편집을 취소한다. |
| apply / retry | 저장 완료와 편집기 결과를 기다린다. 기대하는 `result`는 기본 applied, 거부가 예상되면 refused다. retry는 직전 저장 실패를 명시적으로 재시도한다. |
| peer | 별도 편집기가 같은 모의 폼의 `field`에 `input`을 적용한다. |
| resolve | 현재 충돌 검토 목록 순서대로 `choices`에 keep 또는 discard를 한 개씩 지정한다. 이후 저장하려면 apply를 명시한다. |
| restore | 마지막 저장의 복원 가능한 `field` 하나를 초안으로 되돌린다. 적용은 별도 단계다. |
| expect | 상태와 연산 수, 선택한 탭, 값 또는 행 순서를 비교한다. 마지막 단계에는 state와 operations가 필수다. |

`expect`에서 `state`는 ready, readonly, draft, failed, conflict, invalid, uncertain 중 하나다. `changes`는 초안 항목 수, `revision`은 현재 폼 버전이다. `requests`는 저장 요청 횟수, `operations`는 폼에 전달된 set·unset의 총 개수다. 거부된 요청과 상대 편집기의 저장도 포함한다. `field`와 함께 `value`로 화면 값을, `explicit`으로 저장된 재정의 유무를 확인한다. `group`과 `order`로 행 순서를, `review`로 충돌 항목 종류의 순서를 비교한다.

## 결과 해석

성공은 종료 코드 0이다. 최종 상태와 별칭 순서, 값·재정의 여부 등을 반영한 `stateHash`를 비교할 수 있다. 실제 행 키나 합성 값 원문은 보고서에 출력하지 않는다. 실행 중 첫 실패는 종료 코드 1과 함께 1부터 시작하는 `step`, `action`, `reason`을 반환한다. 예를 들어 `inactive-target`이면 해당 탭과 필드의 표시 조건을 확인한다. 시간 초과나 실패 시 자동으로 재저장하지 않는다. 사전 검사 오류는 종료 코드 2다. 지문 불일치가 발생하면 [스키마 차이](schema-diff.ko.md)와 사례의 유효성을 확인한 뒤 지문을 갱신한다.
