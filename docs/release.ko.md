# dslyx 1.3.1 공개 판단과 복구

[1.3 마지막 저장에서 한 항목 복원](restore.ko.md)

[1.2 항목별 충돌 검토와 복구](conflicts.ko.md)

[1.1 반복 설정과 기존 프로젝트 호환성](rows.ko.md)

**비공개 검증 후보.** [1.0 변경과 복구](migration-1.ko.md) · [변경 기록](../CHANGELOG.md) · [이용 조건](../NOTICE.md). RC5 이전 수치와 [기존 대조표](review.ko.md)는 당시 버전의 기록이다. 아래 도입 실험과 npm 조회도 당시 측정값이다. 현재 결과는 1.3 아카이브별 영수증에서 확인한다.

## 후보 범위

- 검사 대상은 Node 26, Linux x64의 DSH 웹 0.4.0-alpha.1과 0.4.0-rc.1이다. 실제로 검증한 플랫폼과 버전은 해당 SHA-512의 receipt.json으로 확인한다. Windows·macOS는 같은 바이트의 검사 영수증이 있을 때만 패키지 검사 통과로 인정한다. 데스크톱 앱과 다른 DSH 버전에는 이 결과를 적용하지 않는다.
- 공개 전에는 세 운영체제의 패키지 검사, 두 호스트의 상태 전이, npm 게시 계정 및 이름, 프레임워크와 생성물의 배포 조건, 소유자의 명시적 배포 승인을 확인한다. 조건이 남으면 private 및 UNLICENSED를 유지한다. 공개용 메타데이터가 달라지면 새 후보를 고정해 다시 검증한다.
- 후보 준비 시 npm 공개 레지스트리의 dslyx 조회는 404였고 현재 계정 조회는 401이었다. 이름 점유 가능성과 게시 권한이 확인되지 않았다. 잠금 파일 기준 npm audit 결과는 알려진 취약점 0건이다. 생성된 제품이나 DSH 전체에 대한 검사 결과는 아니다.

## 1.3.1 판정 기준

1.3.0의 1,000행 단일 입력 p95가 두 실행 모두 100ms 이하였으므로 이번 후보는 1.3 계열의 수정판이다. 5,000행의 전체 화면 갱신 지연은 남아 있다. 저장소의 `scripts/rows-bench.ko.md`에서 실측 조건을 확인한다. 아래 두 제품 실험은 숫자 필드의 결과다. 반복 행의 실수요와 공식 도구 조합 대비 구현 비용 절감은 별도로 확인해야 한다.

## 도입 결과

| 실제 설정 화면 | 최초 수정·추가 파일 | 상한 변경 파일 | 기존 방식 대비 클라이언트 증가 |
|---|---:|---:|---:|
| [Natural Korean 기본 문체](pilot.ko.md) | 9 → 7 | 1 → 1 | 205 B |
| [CI Diet 저장소](pilot-ci-diet.ko.md) | 3 → 6 | 2 → 1 | 443 B |

두 실험 모두 정수 조건 정의가 두 곳에서 한 곳으로 줄었다. 자동 파일 추가 시간은 각각 5.69 → 37.20 ms, 0.81 → 27.08 ms였다. 자동 상한 변경은 0.81 → 0.26 ms, 0.44 → 0.17 ms였다. 자동 빌드 시간은 각 보고서에서 별도로 제시한다. 사람의 편집 시간은 측정하지 않았다. 단일 필드 실험으로 생산성 개선을 일반화하지 않는다. 기존 제품의 저장 어댑터 및 배포본은 유지한다.

## 한 아카이브로 검증하기

깨끗한 후보 커밋에서 진행한다. 아래는 Bash 예시다.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run freeze
export DSLYX_CANDIDATE="$PWD/artifacts/release/1.3.1/$(git rev-parse --short=12 HEAD)/candidate"
npm run test:package
export DSLYX_PREVIOUS=/path/to/stage11/dslyx-0.1.0-rc.3.tgz
npm run test:package -- /path/to/alpha/dsh /path/to/rc/dsh
```

- freeze는 같은 커밋의 후보가 있으면 새로 패킹하지 않고 검증한다. candidate.json과 tgz를 한 쌍으로 옮긴다. 별도로 보관한 무결성 값을 DSLYX_INTEGRITY로 전달하면 설치 전에 대조한다. [패키지 CI](../.github/workflows/package.yml)는 한 번 만든 파일을 세 러너에 전달한다. 환경변수 없이 test:package를 실행하면 별도의 개발용 압축 파일을 검사한다.
- 기록 경로는 `artifacts/release/<version>/<commit-prefix>/<platform>-<arch>-<mode>/receipt.json`이다. clean과 frozen이 모두 true이고 커밋과 무결성 값이 일치하는 기록만 비교한다. package 모드는 설치, CLI와 여섯 모듈, 타입 소비자, Playground 번들, 세 템플릿 검사·빌드, 제거를 확인한다.
- hosts 모드는 별도 임시 프로필에서 탭 간 저장 충돌, 초안 유지, 재적용, 선택 복원과 새로고침, 재시작, 상한 변경, 상속 복귀, 등록 제거를 확인한다. DSLYX_PREVIOUS를 지정하면 원본 RC3의 해시를 대조하고 별도 프로필에서 기존 Limit 37의 이전도 검사한다. 버전 문자열이 같은 다른 스냅샷은 사용하지 않는다. 등록 제거 검사는 사용자 데이터 삭제를 포함하지 않는다.

## 설치와 복구

1. [빠른 시작](../README.md)대로 별도 프로젝트에 검증한 파일을 설치한다. 설정형은 enabled, mode, limit, note의 [공통 정의](definition.ko.md)를 사용한다. 기존 add 설정 예제는 임시 화면이다.
2. 업데이트 전에 사용 중인 아카이브, 잠금 파일, 클라이언트 소스, 호스트 스키마와 프로필을 백업한다. 신규 vendor 모듈은 [변경 미리보기와 복원](update.ko.md) 절차를 사용한다. RC3처럼 생성 기록이 없으면 별도 생성본과 비교해 병합한다.
3. 문제가 생기면 호스트를 중지하고 이전 CLI와 잠금 파일, 스키마 및 클라이언트를 함께 복원한다. 설정 형식이 달라진 경우 별도 프로필에서 백업을 먼저 확인한다. 설치·빌드 후 저장값과 상속 상태를 재확인한다.
4. 제거할 때는 생성된 플러그인의 등록, import와 전용 주입 항목을 해제한다. CLI는 설치 프로젝트에서 npm uninstall dslyx로 제거한다. 생성된 플러그인은 CLI를 제거해도 별도로 남는다.
