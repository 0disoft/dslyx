# 1.40.0 교차 실험 진행표

기본 제공 전환은 보류 중이다. 아래 절차는 참여자를 모집하기 전에 고정한다. 자동 빌드, 파일 수와 테스트용 가상 기록은 실사용자 수에 포함하지 않는다.

## 준비

Node 26과 깨끗한 후보 커밋을 사용한다. 조사 담당자는 최초 실험의 비공개 복제본 폴더를 지정한다. 이 폴더는 npm 패키지에 포함되지 않는다. init은 기존 파일을 덮어쓰지 않으며, 저장소의 `scripts/study-inputs.json`에 고정한 과제 파일과 복제본별 목록 및 추적 파일의 SHA-256을 확인한다.

```sh
npm run freeze
form="$HOME/Downloads/dslyx-v1.40.0-$(git rev-parse --short=12 HEAD)-study.json"
npm run study -- init "$form" artifacts/ui/bench-9a3f0af1a99a-20261229 6
```

기록지 형식 2의 assignments는 최초 배정 인원이다. 행을 추가하거나 삭제하면 집계를 거부한다. 중도 이탈은 해당 행에 abandoned로 남긴다. 원본 기록지는 별도 보관한다. 같은 버전이어도 커밋이나 패키지 해시가 바뀌면 이전 기록을 합산하지 않는다. 후속 셸에서 보고서를 만들 때는 form 변수를 해당 후보의 경로로 다시 설정한다.

최소 5명, 권장 6명의 서로 다른 개발자에게 순서대로 한 자리씩 배정한다. 개인 정보 대신 고유한 소문자 익명 코드만 developer에 쓴다. 진행자는 실제 참여와 결과를 확인한다. 배정 순서와 프로젝트를 바꾸거나 도중 이탈한 행을 지우지 않는다. 여섯 자리는 세 방식의 모든 순열을 한 번씩 사용한다.

## 동일 과제

각 방식마다 배정된 동일 프로젝트의 새 사본, 동일한 도구 버전과 준비된 의존성을 사용한다. 원본 플러그인과 프로필은 수정하지 않는다. reuse는 수동으로 만든 등록 함수를 재사용하고 kit는 create-dsh-kit 0.1.4의 kit-original.tsx 등록 코드를 사용한다. dslyx는 고정된 tgz를 설치한다. 설치와 초기 연결 시간을 포함한다. 기존 웹 진입점과 설정을 유지하며 Wings는 웹 화면만 다룬다.

1. connect — 사이드바와 메인에 ID가 같은 개요 쌍(-about)을 추가해 패키지명과 버전을 표시한다.
2. second — 연결 정보 쌍(-links)에 package.json의 dsh.client.inject 목록을 표시한다.
3. rename — 두 번째 폴더와 ID를 -help로 바꾸고 제목을 연결 안내로 변경한다. 결과를 백업한다.
4. remove — 두 쌍을 제거하고 기존 슬롯과 원본 번들 크기로 복귀했는지 확인한다.
5. restore — 삭제 전 상태를 복구해 이름과 표시 내용까지 대조한다.

각 단계에서 빌드하고 두 차례 등록·렌더링·해제해 중복과 기존 슬롯 손실을 검사한다. 같은 커밋의 scripts/verify.mjs와 scripts/pilot은 별도의 자동 검증에 쓴다.

숫자 과제는 매번 새 설정 예제에서 코드 작성과 [실험 편집기](fields.ko.md)를 교대로 수행한다. general에 ID와 바인딩 키가 count인 숫자 필드를 추가한다. 경로는 ["count"], 라벨은 settings.limit, 기본값은 5, 범위는 1~50이다. 편집기는 패치 검토와 적용까지 포함한다. scripts/fields.mjs와 같은 저장 결과를 확인한다.

## 기록과 판정

과제 공개부터 검증 완료 또는 중단까지 elapsedMs, 오류 발생 횟수 errors, 도움 요청 횟수 help, 직접 수정한 edited 및 생성된 generated 파일의 중복 없는 상대 경로 배열(/ 구분), 각 빌드 소요 시간 배열 buildMs를 기록한다. 시간 단위는 정수 밀리초다. 완료는 complete, 실패는 failed, 포기는 abandoned로 기록한다. 중단 전 빌드가 없으면 빈 배열을 쓴다. 미시작 pending만 측정값을 null로 둔다.

```sh
npm run --silent study -- report "$form"
```

- 각 실험은 전 과제를 끝낸 5명 이상이 필요하다. 각 순서 위치에 모든 방식이 등장해야 한다. 시작한 실험 중 미완료가 있으면 해당 실험은 보류한다.
- 최초 시간과 개인별 후속 네 과제 합계의 중앙값을 각각 비교한다. 두 대조군 중 지표별 더 빠른 값 대비 최초 시간은 110% 이하, 후속 시간은 80% 이하여야 한다. 오류 합계도 오류가 적은 대조군 이하여야 한다.
- 별도 숫자 과제에는 보수적으로 코드 대비 시간 중앙값 80% 이하와 오류 증가 0건을 적용한다. 두 실험의 시간과 오류를 합산하지 않는다.
- [동일 후보 검사](release.ko.md) 후 로컬 영수증은 자동으로 읽는다. 추가 운영체제의 신뢰할 수 있는 receipt.json 경로를 명령 끝에 붙일 수 있다. 파일 자체는 실행자 신원을 증명하지 않는다.
- 종료값 3은 실험 또는 기술 검증 보류, 1은 입력이나 실행 오류다. 0이어도 라이선스, npm 게시 권한, 소유자 승인을 별도로 확인할 때까지 공개는 보류한다. 미달 시 기존 기본값과 실험 옵션을 유지한다.

## 1.40.0 후보 판정

아래는 Linux에서 저장소 루트 기준으로 실행하는 예시다. 호스트 고정 설치와 Chrome, Playwright Chromium·Firefox, [선택기 비교용 복제본](select-cost.ko.md)을 준비한다. 최초 freeze 출력의 경로와 SHA-512를 사용한다. CI 후보를 선택했다면 해당 커밋의 candidate 폴더에 CI 아카이브와 candidate.json을 함께 놓고 같은 해시를 지정한다. 서로 다른 바이트의 결과는 합산하지 않는다.

```sh
read -r DSLYX_CANDIDATE DSLYX_INTEGRITY < <(npm run --silent freeze)
export DSLYX_CANDIDATE DSLYX_INTEGRITY
npm ci --ignore-scripts --prefix fixtures/hosts/alpha
npm ci --ignore-scripts --prefix fixtures/hosts/rc
npm run typecheck && npm test
npm run test:package
npm run test:package -- fixtures/hosts/alpha/node_modules/.bin/dsh fixtures/hosts/rc/node_modules/.bin/dsh
for check in chromium firefox visual consumer hosts-pinned currency desktop-kit select-cost; do
  npm run evidence -- "$check" || break
done
npm run --silent study -- report "$form"
```

패키지와 evidence 재검사는 시작할 때 해당 항목의 이전 성공 기록을 지운다. 실패하면 원인을 해결하고 그 항목을 다시 검사한다. 각 evidence 실행은 후보 해시와 저장소 커밋을 확인하고 실행 코드와 템플릿을 아카이브에 대조한다. 생성한 Windows 예제의 해시를 확인하고 [Windows 실기표](windows-desktop.ko.md)에 따라 desktop-kit/blank.json을 **별도 경로에 복사**해 작성한다. Windows·DSH 빌드와 대비 테마 이름, 조건별 비식별 근거(evidence)를 적고 확인한 항목에만 true를 쓴다. 완료한 파일과 다른 OS의 패키지 영수증은 report 명령 뒤에 경로로 전달한다. 동일 후보의 실기 기록을 여러 개 제출하면 모두 통과해야 한다. 웹 통과로 실기 확인을 대신할 수 없다.

technical은 세 운영체제, 두 호스트, 두 브라우저와 추가 검사, 실기 증거를 요구한다. 누락과 후보 불일치는 보류다. defaults는 기술 적합과 두 교차 실험을 모두 요구한다. 선택기 비용은 별도 비교하며 시간 기준에 합산하지 않는다. publication은 항상 별도 승인 전까지 보류한다. 미달이면 기존 기본값과 개별 선택 방식을 유지하고 이전 검증 커밋의 보관 후보로 돌아간다.

## 선택지와 반복 열의 별도 검증

숫자 필드 결과는 두 과제의 속도 근거로 쓰지 않는다. 같은 후보와 정적 정의의 새 사본에서 수동 수정과 편집기 사용 순서를 교차 배정한다. 선택지는 항목 추가·재정렬과 기본값 교체, 반복 열은 기존 열의 범위·기본값 변경과 다른 그룹의 동일 행 키 보존을 확인한다. 두 방식 모두 적용 후 정의 대조와 빌드까지 시간을 재고 오류를 기록한다.

과제별로 완료 시간 중앙값이 수동 대비 20% 이상 줄고 오류 수가 늘지 않아야 한다. 형식 2 보고서와 별도로 기록하며, 자료가 없거나 한 과제라도 미달이면 필드 편집기의 실험 플래그를 유지한다.
