# dslyx 0.1.0-rc.2 검증 및 유지보수

비공개 후보 패키지다. 아래 지원 표는 직접 확인한 웹 환경에 한정한다.

|운영체제|Node · npm|DSH 웹|검증 결과|
|---|---|---|---|
|Linux x64|26.15.1 · 12.2.3|0.4.0-alpha.1|설치, 생성, 검사, 빌드, 설정 저장, 재시작, 제거 통과|
|Linux x64|26.15.1 · 12.2.3|0.4.0-rc.1|동일 절차 통과|

Chrome 159에서 확인했다. Windows와 macOS는 미검증이다. [CI](../.github/workflows/package.yml)는 세 OS에서 패키지 설치, 실행 파일, 모듈 여섯 개, Playground 번들, 템플릿 세 종류의 검사와 빌드, CLI 제거를 검사한다. 실제 DSH 실행은 CLI 경로를 넘긴 로컬 검사에서 수행한다. 데스크톱 앱과 다른 호스트 버전은 검증하지 않았다.

## 빠른 시작

신뢰하는 후보 파일과 Node 26을 준비한다. 명령은 새 작업 폴더에서 실행한다. npm 의존성 설치에는 레지스트리 또는 캐시가 필요하다.

```sh
npm init -y
npm install --save-dev --ignore-scripts ./dslyx-0.1.0-rc.2.tgz
npm exec --offline -- dslyx create dsh-demo --template settings
npm exec --offline -- dslyx check dsh-demo --json
cd dsh-demo
npm install --ignore-scripts
npm run build
```

설정형 생성물의 빌드는 중복 ID와 잘못된 필드 제약을 검사한다. 설정형 신규 생성물은 호스트 Config에 enabled와 limit를 저장한다. `index.js`의 스키마와 `dslyx/settings.mjs`의 필드 제약을 함께 바꾼다. 생성물의 브라우저 진입점은 `lib/client.js`다. 기존 프로젝트에 `add`로 추가하는 예제는 저장소를 자동 연결하지 않는다. [API](api.md) · [에이전트 예시](agent-examples.md) · [기존 프로젝트 연결](starters.ko.md)

## 재현과 검사 범위

저장소에서 `npm ci --ignore-scripts`, `npm run typecheck`, `npm test`, `npm run test:package -- /path/to/alpha/dsh /path/to/rc/dsh` 순서로 실행한다. CLI 경로는 신뢰하는 설치본을 사용한다. [검사기](../scripts/package.mjs)는 공백이 있는 임시 경로에서 압축 파일을 설치한다. 설치한 CLI로 생성한 플러그인을 임시 웹 프로필에 연결하고 Limit 값을 10에서 42로 바꾼다. 호스트 프로세스와 브라우저를 새로 시작해 값을 확인하고, 프로필의 번들 등록과 링크를 제거한 뒤 세 번째로 시작해 설정 항목이 사라졌는지 확인한다. 마지막으로 CLI를 제거한다. 제품 프로필의 저장 데이터를 삭제하는 동작은 검사하지 않는다.

성공하면 검사한 파일과 npm 무결성 값이 담긴 receipt.json이 artifacts/release 폴더에 남는다. 검사용 스크립트와 테스트는 압축 파일에 넣지 않는다. 개발용 예제 링크는 원본 저장소에서 연다.

## 업그레이드와 복구

1. 현재 아카이브, 잠금 파일, 필드 ID와 호스트 프로필 설정의 백업을 보관한다. 사용자 토큰과 대화 원문은 테스트나 보고서에 넣지 않는다.
2. 별도 체크아웃에 새 아카이브를 설치한다. 신규 템플릿은 빈 폴더에 생성해 비교한다. 기존 프로젝트는 `add`로 미리 보고 선택한 변경만 병합한다. 생성된 vendor 복사본은 CLI 업데이트만으로 바뀌지 않는다.
3. 빌드와 정적 검사 후 임시 프로필에서 저장, 상속 복귀, 재시작을 확인한다. 스키마 변경이 필요한 경우 이전 값의 이전 방법부터 검증한다.
4. 실패 시 이전 아카이브와 정확히 일치하는 잠금 파일, 클라이언트와 스키마를 함께 복원한다. `npm ci --ignore-scripts`와 빌드를 다시 실행한다. 새 형식의 설정을 읽지 못하면 호스트를 중지하고 백업을 별도 프로필에서 먼저 검증한다.
5. 제거하려면 해당 설정 등록과 import, 사용하지 않는 주입 항목을 제거한 뒤 전용 파일만 정리한다. CLI를 설치한 프로젝트에서 `npm uninstall dslyx`를 실행한다. 생성된 플러그인은 자체 실행 코드를 가지므로 별도 해제가 필요하다.

## 배포 보류 조건

- 현재 후보는 private와 UNLICENSED를 유지한다. [의존성 및 라이선스 검토](../NOTICE.md)를 참고한다. 전체 잠금 파일의 npm audit 결과는 알려진 취약점 0건이었다. 생성물, DSH 전체 및 향후 의존성 버전까지 보장하지 않는다.
- npm 공개 레지스트리에서 이름 조회는 404, 현재 계정 조회는 401이었다. 이름 확보와 최초 게시 권한은 확인되지 않았다.
- Windows와 macOS의 CI 통과, 배포 계정 권한 및 이름 재확인, 생성 소스를 포함한 라이선스 결정, 사용자 배포 승인이 남아 있다. 메타데이터 변경 후에는 아카이브를 다시 만들고 동일한 검사를 반복한다.
