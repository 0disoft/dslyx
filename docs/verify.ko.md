# 1.13.0 · 프로젝트 검증

저장소에서는 `dslyx` 대신 `node bin/dslyx.mjs`를 사용한다. 프로젝트 디렉터리와 일반 파일인 package.json이 필요하다.

```sh
dslyx verify ../dsh-example
dslyx verify ../dsh-example --json > report.json
```

기본 검사는 대상 코드, npm 스크립트, 브라우저, 호스트를 실행하지 않는다. 프로젝트 파일을 변경하지 않으며 Playground 편집기를 켤 필요도 없다. 보고서는 검사 대상 디렉터리 밖에 두는 편이 좋다. 경로, 코드 위치와 진단 정보가 포함되므로 공유 전에 내용을 확인한다.

## 단계별 판정

| ID | 실행 조건 | 근거 |
|---|---|---|
| doctor | 항상 | 등록 충돌과 누락은 fail, 동적 연결 등으로 판정 불가하면 unknown |
| check | 항상 | 번역 오류가 있으면 fail. 경고는 결과에 남긴다. |
| inspect | 항상 | 등록과 참조를 추적한다. 진입점을 정하지 못하면 unknown. 미해결 참조는 별도로 표시한다. |
| generate | package.json의 dslyx.surfaces가 true | 등록 파일 생성 계획만 확인한다. 출력 충돌은 fail. |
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

`--json`은 stdout에 JSON 문서 하나만 출력한다. 실행 오류 로그는 stderr로 보낸다. 최상위 필드는 schemaVersion(1), exitCode, stages다. stages의 각 항목은 id, required, status, evidence, locations, command를 포함한다. summary는 사람이 읽는 요약이다. 자동화는 고정 ID와 상태를 사용한다.

- evidence는 개별 명령의 JSON 결과다. locations는 관련 경로와 확인 가능한 line, column을 담는다. 프로젝트 내부 상대 경로는 대상 루트를 기준으로 읽는다. 스키마 비교에서는 evidence.review의 side도 확인한다.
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
