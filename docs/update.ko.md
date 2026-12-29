# 15단계 · 생성 파일 업데이트와 복원

> 1.0 영속 설정은 [이전 절차](migration-1.ko.md)를 따른다. 0.x 영속 프로젝트의 일반 update는 중단된다. 화면 ID와 저장 이름이 다르면 mount(ctx, React, screenId, namespace)를 사용한다.

실행 중인 dslyx의 생성 결과와 프로젝트 파일을 비교한다. 네트워크에서 새 버전을 찾거나 설치하지 않는다. 예전 CLI를 실행하면 예전 번들이 비교 대상이 될 수 있으므로 먼저 CLI 버전과 변경 목록을 확인한다.

```sh
node bin/dslyx.mjs update ../dsh-example
node bin/dslyx.mjs update ../dsh-example --json
node bin/dslyx.mjs update ../dsh-example --write
```

경로를 생략하면 현재 디렉터리를 사용한다. 기본 실행은 읽기 전용이다. 적용 직전에 파일을 다시 확인한다. 변경이 있으면 백업 ID를 출력한다. 같은 결과를 다시 적용하면 파일을 쓰거나 백업을 추가하지 않는다. 변경된 모듈을 사용하는 플러그인은 다시 빌드하고 [연결 상태](doctor.ko.md)를 확인한다.

1.3.1부터 영속 설정의 런타임, 스키마, 타입 선언을 함께 검사한다. 하나라도 modified, missing, unsafe 또는 untracked인 상태에서 나머지 관리 파일을 갱신해야 하면 전체 쓰기를 중단한다. 이때 JSON의 blocked는 true이고 종료 코드는 1이다. 원본과 같은 버전의 별도 생성본에서 차이를 확인한 뒤 변경을 수동으로 병합한다. 사용자 소유 파일은 자동으로 교체하지 않는다.

## 파일별 처리

| 표시 | 처리 |
|---|---|
| update | 마지막 설치 해시와 일치하는 vendor 파일을 교체한다. |
| record | 교체한 파일의 버전과 해시를 기능별 기록에 반영한다. |
| unchanged | 대상과 동일해 쓰지 않는다. |
| user | 사용자 소유다. 원본과 같아도 교체하지 않는다. |
| modified | 관리 파일이 마지막 기록과 달라 보존한다. |
| untracked | 생성 근거가 없어 비교만 한다. |
| missing, unsafe | 삭제된 파일을 복구하거나 링크로 연결된 파일에 쓰지 않는다. 경로 중간의 링크는 오류로 중단한다. |

새 `create`와 `add --write`는 `.dslyx/<기능>.json`에 생성 정보를 기록한다. 생성기의 `written`은 기존처럼 프로젝트 파일 수다. 기록 파일은 `changes`에 포함하고 `recordWritten`으로 구분한다. 이미 존재하던 파일은 같은 내용이어도 관리 대상으로 편입하지 않는다.

- `generatedBy`는 최초 생성 CLI 버전이다. `persistent`는 신규 설정 프로젝트와 기존 프로젝트용 데모를 구분한다.
- 파일별 `original`은 최초 생성 바이트의 SHA-256이다. `version`과 `sha256`은 마지막으로 설치한 버전과 해시다. 줄바꿈도 비교에 포함한다.
- `dslyx/vendor/`의 생성 모듈과 그 안의 타입 선언만 관리한다. 진입점, 번역, 정의, 패키지 설정과 빌드 파일은 사용자 소유다. 업데이트 목록은 기능별 생성 결과를 기준으로 하며 초기 프로젝트 전체를 재생성하지 않는다.

기능 기록은 프로젝트와 함께 버전 관리한다. 로컬 백업 폴더 `.dslyx/backups/`는 커밋과 패키지 배포에서 제외하는 편이 좋다. 기록은 로컬 변경을 구분하기 위한 자료이므로 출처를 신뢰할 수 없는 기록을 그대로 적용하지 않는다.

## 복원

`BACKUP_ID`를 적용 결과의 `backup` 값으로 바꾼다.

```sh
node bin/dslyx.mjs update ../dsh-example --restore BACKUP_ID
node bin/dslyx.mjs update ../dsh-example --restore BACKUP_ID --write
```

백업에는 교체 전 파일과 기록 원본, 변경 전후 해시가 담긴 `plan.json`이 있다. 백업 ID와 계획의 해시, 각 원본의 해시를 검사한다. 적용 후 수정한 대상이 있으면 `conflict`로 복원 전체를 중단한다. 이미 복원된 파일은 건너뛴다. 실제 복원도 직전 상태를 새 백업에 남긴다.

쓰기 예외가 발생하면 이번 실행에서 바꾼 파일을 역순으로 되돌린다. 도중에 다른 프로세스가 수정한 파일은 보존하고 복구가 끝나지 않은 경로를 보고한다. 강제 종료나 전원 차단에 대한 자동 복구는 지원하지 않는다. 종료 코드는 정상 0, 복원 충돌 1, 손상된 기록이나 실행 오류 2다. 일부 파일을 보존한 정상 실행도 0이므로 자동화에서는 개별 상태를 확인한다.

## 기록 없는 프로젝트 비교

`update --json`의 `current`와 `target`을 확인한다. 신규 설정형에서 유래한 프로젝트는 별도 빈 경로에 같은 유형을 생성해 비교한다.

```sh
scratch=$(mktemp -d)
node bin/dslyx.mjs create "$scratch/dsh-reference" --template settings
git diff --no-index -- ../dsh-example/dslyx "$scratch/dsh-reference/dslyx"
```

기존 프로젝트에 `add`로 붙였던 데모라면 다음과 같이 별도 비교본을 만든다.

```sh
scratch=$(mktemp -d)
printf '{}\n' > "$scratch/package.json"
node bin/dslyx.mjs add "$scratch" --feature settings --write
git diff --no-index -- ../dsh-example/dslyx "$scratch/dslyx"
```

`git diff --no-index`는 차이가 있으면 종료 코드 1을 반환한다. 필요한 변경만 직접 병합한다. 비교본의 생성 기록을 원본에 복사하지 않는다.

## 1.30 · 업데이트 영향 미리보기

```sh
dslyx update ../dsh-example --explain
dslyx update ../dsh-example --explain --json
```

현재 CLI가 만들 파일과 프로젝트를 대조한다. 프로젝트 코드는 실행하지 않는다. 기존 미리보기 결과에만 설명을 추가한다. 적용하려면 --explain을 빼고 --write로 다시 실행한다. --explain과 --write 또는 --restore를 함께 쓰면 쓰기 전에 종료 코드 2로 거부한다. 일반 미리보기와 마찬가지로 차단된 계획은 1, 정상 계획은 0이다.

JSON의 `explanation.target`은 설치된 CLI 버전이다. `modules`의 generatedBy는 기능을 처음 생성한 버전, from은 파일별 마지막 설치 기록이다. 로컬 수정본의 실제 버전은 기록만으로 확정할 수 없다. status는 기존 파일 판정과 같고 action은 아래처럼 읽는다.

|action|의미|
|---|---|
|replace|적용 시 관리 파일을 교체한다. 새 번들 사용에는 플러그인 재빌드가 필요하다.|
|keep|설치된 파일이 대상과 같다. 버전 문자열만 다르면 다시 쓰지 않는다.|
|manual|로컬 수정, 기록 누락, 파일 유실 등으로 자동 교체하지 않는다.|
|blocked|파일 자체는 교체 가능하지만 묶음 전체가 차단됐다.|

`controls`는 대상 런타임에 포함된 공통 컨트롤이다. 언어 선택기 LanguagePicker와 영속 설정의 Field(select)를 구분한다. 특정 화면에서 실제로 렌더링되는지까지 증명하지 않는다. 타입 선언과 호스트 스키마는 이 목록이 비어 있다. `nativeOptionColors`가 after-rebuild이면 적용하고 다시 빌드해야 옵션 색상 보호를 사용할 수 있다. in-vendor는 현재 관리 파일에 이미 포함됐다는 뜻이며 unconfirmed는 적용 여부를 수동으로 확인해야 한다.

`sites`에는 JSX select와 문자열 select를 받는 createElement·h 호출 후보, renderSelect 직접 호출의 파일·행·열이 표시된다. 직접 만든 선택기는 vendor 갱신으로 교체되지 않는다. [독립 선택기 도입](pilot-select.ko.md)을 참고한다. 소스와 빌드 산출물이 함께 있으면 양쪽에 위치가 표시될 수 있다. 위치 수는 화면의 선택기 개수가 아니다.

소스 검사는 기존 추출기의 JS·TS 범위를 따른다. 숨김 경로, 링크, 의존성, vendor, 테스트, dist·lib·build 등은 제외한다. 2 MiB를 넘거나 읽기·구문 분석이 실패한 파일은 incomplete에 남긴다. 디렉터리 순회가 중단되면 점(.)으로 표시한다. 별칭, 동적 태그, 사용자 정의 렌더러와 화면 연결은 직접 확인한다. 사이트가 없다는 결과만으로 보호 적용을 판단하지 않는다.
