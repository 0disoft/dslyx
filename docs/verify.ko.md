# 프로젝트 검증

저장소에서는 `dslyx` 대신 `node bin/dslyx.mjs`를 사용한다. 프로젝트 디렉터리와 일반 파일인 package.json이 필요하다.

```sh
dslyx verify ../dsh-example
dslyx verify ../dsh-example --json > report.json
```

기본 검사는 대상 코드, npm 스크립트, 브라우저, 호스트를 실행하지 않는다. 프로젝트 파일을 변경하지 않으며 Playground 편집기를 켤 필요도 없다. 보고서는 검사 대상 디렉터리 밖에 두는 편이 좋다. 경로, 코드 위치와 진단 정보가 포함되므로 공유 전에 내용을 확인한다.

## 기존 오류와 이번 변경 구분

```sh
dslyx verify ../dsh-example --json > before.json
# 프로젝트를 수정한 다음 실행
dslyx verify ../dsh-example --baseline before.json
dslyx verify ../dsh-example --baseline before.json --json > after.json
```

첫 실행이 오류로 종료돼도 보고서는 저장된다. 기준 파일은 프로젝트 밖에 두고 다음 실행 결과는 다른 파일에 저장한다. `--previous`는 설정 스키마 비교용이다. `--baseline`은 이전 verify JSON을 읽으며 그 안의 명령을 실행하지 않는다.

`comparison.evidence.counts`에서 error와 warning을 따로 본다. `groups`는 상대 경로, 네임스페이스, 번역 키, 언어, 규칙 코드, 심각도가 같은 진단을 묶는다. 행·열은 before와 after에서 위치를 확인할 때만 쓴다. 동일 진단이 2건에서 3건으로 늘면 existing 2, added 1이다. 3건에서 1건으로 줄면 existing 1, resolved 2다. 경로가 바뀌면 이전 경로에서 해결되고 새 경로에서 추가된 것으로 집계한다.

- 새 오류가 있으면 비교 단계가 fail이다. 새 경고는 집계만 한다. 기존 오류가 남아 있으면 비교 단계가 pass여도 check는 fail이고 전체 종료 코드는 1이다.
- 양쪽의 필수 검사 중 unknown이 남으면 신규 오류가 없는 비교도 unknown이다. 상세 목록은 `evidence.unknown.before`와 `after`에 남긴다. 선택 단계와 이전 비교 자체는 제외한다.
- 도구 버전이나 보고서 형식, 패키지 이름(없으면 절대 경로), 검사 설정, 생성 옵션, 호스트·재생·스키마 검사 범위가 다르면 비교를 보류한다. 1.17 이하의 보고서에는 도구 버전과 범위가 없으므로 동일 버전으로 이전 소스를 다시 검사한다. 잘못된 JSON이나 불일치하는 진단 개수는 입력 오류다.

## 단계별 회귀 요약

1.40.0부터 `--baseline`에 `--stage-changes`를 함께 지정한다. 두 번 모두 같은 도구와 검사 대상을 사용한다. 아래 예시는 프로젝트의 이전 정의와 재생 케이스를 별도로 보관한 경우다.

```sh
dslyx verify ./plugin --previous ./release/definition.mjs --replay ./cases/save.json --json > before.json
# 프로젝트를 수정한 다음 같은 조건으로 실행
dslyx verify ./plugin --previous ./release/definition.mjs --replay ./cases/save.json --baseline before.json --stage-changes --json > after.json
```

`stages`에서 `id`가 `comparison`인 항목의 `evidence.stageChanges.stages`를 읽는다. 터미널에서는 `--json`을 생략하면 단계별 건수와 추가·해결 항목을 볼 수 있다.

- `compared`는 비교를 수행했다는 뜻이다. `before`와 `after`는 단계의 실제 상태다. `counts.added`는 새 실패, `existing`은 기존 실패, `resolved`는 사라진 실패 건수다. `groups`에는 같은 진단의 전후 발생 수를 담는다. 경고는 기존 check 비교에 남는다.
- `skipped`는 요청하지 않은 단계다. 예를 들어 호스트를 지정하지 않으면 compat는 실행되지 않는다. `unknown`은 양쪽 중 하나라도 판단할 증거가 부족한 경우다. 두 상태 모두 해결이나 통과로 집계하지 않는다.
- 여러 호스트나 연결 슬롯 중 하나가 실패하고 다른 하나의 검증이 끝나지 않았다면 단계 판정은 `fail`로 유지한다. 전후 어느 쪽이든 이런 경우에는 상세 비교만 `unknown`으로 표시하고 건수를 생략한다. 예를 들어 전에 실패한 호스트가 이번에 시간 초과되면 해결 건수로 세지 않는다.
- 보고서·도구 버전 또는 범위가 다르면 전체 요약은 `incomparable`이다. 상세 비교에서는 같은 재생 파일 목록의 전달 순서를 무시한다. 파일 경로와 중복 횟수는 유지해야 한다. 재생 결과는 현재 실행의 단계 번호로 표시한다.
- `schema`는 이전 정의의 지문을 기준으로 현재 프로젝트의 고위험 변경을 비교한다. 같은 파일명이라도 이전 정의가 바뀌면 `previous-changed`다. 재생 정의·시나리오·단계·합성 입력·시간 제한이 달라지면 `case-changed`, 호스트 버전이 바뀌면 `host-version-changed`다. 해당 단계만 비교 불가로 표시하며 일부 단계가 불명확하거나 비교 불가이면 전체 요약은 `partial`이다.
- 프로젝트 상대 경로, 진단 코드와 대상, 재생 사례 지문과 실패 단계로 구분한다. 번역 대상은 네임스페이스·언어·키의 지문으로 표시한다. 새 요약에는 절대 경로와 합성 입력값을 복사하지 않는다. 기존 보고서의 명령과 원본 증거에는 경로나 설정값이 포함될 수 있다.

예를 들어 기존 번역 오류 하나가 남아 있고 숫자 최댓값이 100에서 20으로 줄었다면 check의 existing은 1, schema의 added는 1이다. 번역 오류만 보는 기존 comparison은 pass일 수 있지만 전체 종료 코드는 1이다. 상세 요약은 필수 단계의 판정이나 공개 승인 절차를 대체하지 않는다. 손상된 JSON이나 모순된 건수는 종료 코드 2로 처리한다. 요약을 끄려면 `--stage-changes`만 빼고 실행한다.

## 생성한 화면의 연결 확인

```sh
dslyx verify ../dsh-example --strict-surfaces --json
dslyx verify ../dsh-example --strict-surfaces --host "$RC" --run --trust-build --json
```

`dslyx.surfaces: true`이면 기본 보고서에 선택 단계 `connections`가 추가된다. 생성 계획 통과와 실제 등록을 구분하며 기본 종료 코드는 유지한다. `--strict-surfaces`는 이 단계를 필수로 바꾼다. 호스트 없이 실행하면 소스만 검사한다. 호스트를 지정하면 모든 호스트에서 등록 1회, 표시, 해제 후 0개, 재등록 후 1개를 확인해야 한다. 플래그만으로 빌드나 프로젝트 코드가 실행되지는 않는다.

`connections.evidence.slots`에서 계획 파일과 슬롯 이름·ID를 확인한다. `source`는 진입점에서 추적한 등록 위치, `hosts`는 각 호스트의 관찰 결과다. 빈 호스트 목록은 실행을 확인했다는 뜻이 아니다. 등록 대기 중 일부만 확인되면 `observation.count`와 `attempts`를 비교한다. 표시와 해제까지 검사하지 못한 슬롯은 최종 통과로 세지 않는다.

| 결과 | 확인할 내용 |
|---|---|
| surfaces-disabled / no-surfaces | 생성 옵션과 surfaces/ 아래의 화면 선언을 확인한다. |
| regenerate-required | generate 계획을 검토한 뒤 등록 모듈과 호스트 도우미를 다시 생성한다. |
| mount-unverified | 진입점에서 mountSurfaces(ctx, React)를 한 번 호출하는지 확인한다. 조건부 호출과 switch·반복문·try 블록 등에서 먼저 반환하거나 예외를 던질 수 있는 경로는 확정하지 않는다. React 인수가 누락되거나 null이면 inspect의 missing-react-runtime 진단을 확인한다. |
| runtime-unverified | 소스와 빌드가 일치하는지, 서버 진입점의 의존성이 임시 호스트에도 포함되는지 확인한다. |

엄격 검사에서 위 증거 부족은 3이다. 등록을 관찰하지 못한 경우 원래 compat 결과는 evidence에 유지한다. 중복 등록과 생성 파일 소유권 충돌은 1이며 잘못된 입력이나 실행 오류는 2가 우선한다. 기본 검사로 돌아가려면 `--strict-surfaces`를 뺀다.

## 단계별 판정

| ID | 실행 조건 | 근거 |
|---|---|---|
| comparison | --baseline | 이전 보고서와 현재 check 진단의 발생 수를 대조한다. |
| doctor | 항상 | 등록 충돌과 누락은 fail, 동적 연결 등으로 판정 불가하면 unknown |
| check | 항상 | 번역 오류가 있으면 fail. 경고는 결과에 남긴다. |
| inspect | 항상 | 등록과 참조를 추적한다. 진입점을 정하지 못하면 unknown. 미해결 참조는 별도로 표시한다. |
| generate | package.json의 dslyx.surfaces가 true | 등록 파일 생성 계획만 확인한다. 출력 충돌은 fail. |
| connections | 생성 옵션 활성화 또는 --strict-surfaces | 생성 계획과 소스 등록, 요청된 호스트의 관찰을 대조한다. 엄격 검사에서만 필수다. |
| schema | --previous | 높은 위험은 fail, 추가 검토가 필요하면 unknown |
| replay, replay-2, … | --replay마다 한 번 | 지정한 사례 자체의 정의와 입력으로 모의 저장을 재생한다. 기대 불일치는 fail. |
| compat | --host와 --run, --trust-build를 함께 지정 | 지정한 호스트에서 슬롯 수명 주기를 확인한다. 미지원 버전이나 빌드 부재는 unknown. 실제 저장이나 권한은 검증하지 않는다. |

```sh
dslyx verify ../dsh-example --previous ../old/dslyx/definition.mjs \
  --replay ./cases/save.json --replay ./cases/conflict.json --json
```

현재 프로젝트의 dslyx 폴더가 심볼릭 링크이면 외부 정의를 따라가지 않고 스키마 단계에 오류를 기록한다. 나머지 검사는 계속한다. 이전 정의 파일은 현재 프로젝트의 dslyx/definition.mjs와 비교한다. 호스트 연결과 네임스페이스까지 비교하려면 이전 프로젝트 디렉터리를 지정한다. [재생 사례](replay.ko.md)의 정의는 사례 파일 기준 상대 경로로 결정된다. 대상 프로젝트를 검사하려면 해당 정의와 지문을 가리키는 사례를 준비한다.

```sh
dslyx verify ../dsh-example --host "$ALPHA" --host "$RC" \
  --run --trust-build --timeout 60000 --json
```

[호스트 실행](compat.ko.md)은 신뢰하는 실행 파일과 미리 빌드한 프로젝트에만 사용한다. 호스트마다 100~600000ms 범위에서 제한 시간을 지정한다. 기본값은 60000ms다. 실행 요청이 없으면 compat는 skipped다.

## 자동화 계약

`--json`은 stdout에 JSON 문서 하나만 출력한다. 실행 오류 로그는 stderr로 보낸다. 최상위 필드는 schemaVersion(1), exitCode, stages다. 프로젝트 보고서에는 toolVersion과 scope도 있다. stages의 각 항목은 id, required, status, evidence, locations, command를 포함한다. summary는 사람이 읽는 요약이다. 자동화는 고정 ID와 상태를 사용한다.

- evidence는 개별 명령의 JSON 결과 또는 통합 단계의 대조 근거다. locations는 관련 경로와 확인 가능한 line, column을 담는다. 프로젝트 내부 상대 경로는 대상 루트를 기준으로 읽는다. 스키마 비교에서는 evidence.review의 side도 확인한다.
- command는 실행 파일 이름을 포함하는 인자 배열이다. 셸 문자열로 합치지 않는다. 호스트 명령 재실행 전에도 신뢰 여부를 확인한다.
- 실행하지 않은 단계는 required가 false이고 status는 skipped다. reason에 사유를 넣으며 command와 evidence는 null이다. 입력이나 실행 오류는 error에 기록한다. 전체 명령 인자 오류는 input 단계에서 보고한다.

| 우선순위 | 종료 코드 | 의미 |
|---|---|---|
| 1 | 2 | 입력 또는 실행 오류. 다른 단계에 확정 실패가 있어도 우선한다. |
| 2 | 1 | 필수 단계의 확정 실패 |
| 3 | 3 | 확정 실패 없이 필수 단계의 증거 부족 |
| 4 | 0 | 모든 필수 단계 통과 |

개별 명령의 종료 규칙은 유지한다. 예를 들어 doctor의 unknown은 단독 실행에서 종료 코드 0일 수 있다. verify에서는 필수 판단이 남아 3이 된다. 통합 보고서에 문제가 있으면 기존 개별 명령으로 복귀한다.

`npm run test:verify -- ../plugin-copy-a ../plugin-copy-b`로 템플릿 3종, 등록 생성 옵션, 추가 프로젝트의 정적 근거를 개별 CLI 결과와 대조할 수 있다.
