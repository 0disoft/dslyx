# 플러그인과 DSH 웹 호스트의 호환성 검사

## 먼저 실행 없이 확인하기

```sh
dslyx compat ../dsh-example --json
dslyx compat ../dsh-example --host "$(command -v dsh)" --json
```

첫 명령은 0.4.0-alpha.1과 0.4.0-rc.1의 웹 계약을 모두 대조한다. 두 버전에서 확인하는 범위는 slots, locale, configForms와 설정, 사이드바, 메인, 입력창 우측 슬롯이다. 두 번째 명령은 지정한 실행 파일의 실제 경로에서 npm 패키지 이름, bin과 버전을 읽는다. 래퍼 스크립트나 다른 버전은 미검증으로 남긴다. 기본 검사는 호스트와 플러그인을 실행하거나 의존성을 설치하지 않는다.

- `analysis`는 [inspect](inspect.ko.md)와 공유하는 진입점 분석에서 읽은 슬롯·위치·경유 경로, 선언 서비스와 필요한 서비스, 충돌을 담는다. 정적으로 확인할 수 있는 직접 호출과 알려진 템플릿을 사용한다.
- `cells[].inference`는 정적 근거다. `matched`는 검사 범위 안에서 계약이 맞는다는 뜻이다. `missing-service`와 `duplicate-registration`은 연결을 수정한 뒤 다시 검사한다. 동적 연결, 알 수 없는 서비스나 슬롯 등은 미검증이다.
- `cells[].status`는 실제 실행 결과다. 정적 검사만 한 경우 항상 `unverified`다. 빌드가 없으면 `analysis.buildIssue`를 확인한다. 소스와 빌드가 같은 리비전인지 별도로 확인한다.

## 신뢰한 빌드만 실행하기

**지정한 호스트와 플러그인의 서버·브라우저 코드가 사용자 권한으로 실행된다.** 임시 홈은 설정을 분리한다. 파일 시스템과 네트워크 접근을 차단하지 않는다. 출처와 내용을 검토한 빌드에만 아래 명령을 사용한다.

```sh
dslyx compat ../dsh-example --host "$ALPHA" --host "$RC" --run --trust-build --timeout 60000 --json
```

`ALPHA`와 `RC`에 해당 DSH 실행 파일 경로를 지정한다. 한 호스트만 지정해도 된다. 실행에는 POSIX 프로세스 그룹, Chrome, dslyx에서 해석 가능한 playwright-core가 필요하다. Windows는 정적 검사만 지원한다. 제한 시간은 호스트별 밀리초 단위로 100~600000이며 기본값은 60000이다. 브라우저 조작과 등록 확인은 단계별 대기 한도도 적용한다.

1. 실제 `--version`을 대조하고 빈 HOME, DSH_HOME, 웹 프로필과 로컬 작업 폴더를 만든다.
2. `package.json`, 문자열로 지정한 `exports["."]`, `exports["./client"]`, `dsh.bundle.patch` 파일과 lib, dist, locale, icon.svg를 복사한다. 숨김 파일, node_modules, 외부 링크에 의존하지 않는 자체 완결형 빌드를 사용한다. `analysis.artifact.sha256`은 상대 경로·크기·내용을 정렬해 계산한 복사 대상의 해시다. 계측 전에 다시 비교한다.
3. 복사본의 단일 `window.__ModuleLoader__.load(` 호출에 관찰 코드를 넣어 슬롯 등록 수와 표시된 컴포넌트를 확인한다. 설정은 메뉴 라벨, 메인은 연결된 사이드바, 입력창은 임시 작업 공간을 사용한다. 화면을 표시하는 DOM 요소와 라벨이 없는 특수 구현은 자동 판정에 한계가 있다.
4. 임시 프로필에서 플러그인을 비활성화해 해제 이벤트와 슬롯·화면 제거를 확인한다. 다시 활성화한 뒤 각 슬롯이 한 번만 등록되었는지 검사한다. 종료 시 호스트 프로세스 그룹과 브라우저를 종료하고 임시 파일을 정리한다.

`platform`, `host`, `version`, `browser`, `steps`와 `slots`를 함께 확인한다. 실패한 경우 `stage`와 `reason`을 확인한다. 예를 들어 `dispose`의 `dispose-failed`는 정리 콜백 오류다. `passed`는 보고된 슬롯의 수명 주기에만 해당한다. 대상의 값을 저장하거나 대화를 보내지 않으며 `storage`는 미검증으로 남긴다. 검사 중 플러그인이 스스로 일으키는 부작용은 통제할 수 없다.

종료 코드 0은 정적 오류가 없거나 요청한 실행이 통과한 경우다. 1은 확인된 정적 충돌 또는 실행 검증 실패, 2는 인자 오류나 요청한 실행을 완료할 수 없는 경우다. 실행을 중단하려면 두 실행 옵션을 빼고 정적 명령만 사용한다.

## 저장소 회귀 검사

```sh
npm run test:compat -- "$ALPHA" "$RC"
npm run test:doctor -- "$ALPHA"
npm run test:doctor -- "$RC"
```

첫 명령은 네 슬롯과 의도적으로 해제 오류를 일으키는 합성 플러그인을 검사한다. 나머지는 별도 합성 ESM·dsh-kit 프로젝트에서만 값을 저장하고 재시작 후 복원을 확인한다.

## 1.28 웹 호스트의 의존성 재현

Linux, Node 26, npm 12와 Google Chrome을 사용한다. 아래 명령은 저장소 루트에서 실행한다. 두 호스트와 예제 플러그인 코드를 실행하므로 신뢰한 소스에서만 사용한다.

```sh
npm ci --ignore-scripts
npm run test:hosts -- pinned
npm run test:hosts -- fresh
```

- pinned는 `fixtures/hosts/alpha`와 `fixtures/hosts/rc`의 독립된 manifest와 잠금 파일을 각각 새 임시 폴더에 복사하고 npm ci로 설치한다. alpha의 overrides는 검증 전용이다. 사용자 플러그인이나 dslyx의 제품 의존성에 복사하지 않는다.
- fresh는 호스트 버전만 고정해 빈 폴더에서 npm install을 실행한다. 저장소의 overrides와 잠금 파일을 가져오지 않는다. 각 호스트에서 정상 경로를 한 번 확인한다. 현재 레지스트리의 전이 의존성이 달라지면 결과가 바뀔 수 있다.
- 고정 환경은 각 호스트에서 매회 새 프로필로 정상 경로 3회를 연속 검사한다. 설정, 사이드바, 메인, 입력창 우측에서 화면 표시와 슬롯 수 1 → 0 → 1을 확인한다. 이후 고의로 정리 콜백과 등록을 각각 실패시켜 판정을 확인한다. 첫 예상 밖 결과에서 해당 호스트를 중단하고 다음 호스트로 넘어간다. 실패한 회차를 재시도로 대체하지 않는다.
- 어느 호스트든 예상과 다르면 명령은 0이 아닌 상태로 끝난다. `artifacts/hosts/<모드>-<실행 ID>/`의 alpha.json, rc.json과 각각의 잠금 파일을 확인한다. versions는 DSH 설치 위치에서 해석한 패키지 버전이다. lockSha256은 실제 설치 잠금 파일의 SHA-256이다. trials에는 브라우저 버전, 단계, 슬롯 관찰과 실패 사유만 남긴다. 서비스 로그와 프로필 경로를 저장하지 않는다.
- DSH가 HMR의 timer 대기를 명시했고 해제 또는 재등록이 관찰되지 않으면 `unverified / host-missing-timer`로 기록한다. alpha.1의 HMR은 timer를 요구하지만 timer 플러그인 1.3.2-alpha.4는 std:timer를 제공한다. 등록 자체가 관찰되지 않은 `failed / register / not-observed` 및 정리 오류 `failed / dispose / dispose-failed`와 구분한다. 고정 환경의 통과는 새 설치 환경의 통과를 보증하지 않는다.

다른 회귀 검사에 같은 CLI를 사용하려면 아래와 같이 설치한다.

```sh
npm ci --prefix fixtures/hosts/alpha --ignore-scripts
npm ci --prefix fixtures/hosts/rc --ignore-scripts
ALPHA="$PWD/fixtures/hosts/alpha/node_modules/.bin/dsh"
RC="$PWD/fixtures/hosts/rc/node_modules/.bin/dsh"
npm run test:compat -- "$ALPHA" "$RC"
```

복구할 때는 영향을 받은 검증용 호스트의 package.json과 package-lock.json을 같은 검증 커밋에서 한 쌍으로 복원하고 pinned를 다시 실행한다. 기존 사용자 프로필은 변경하지 않는다.

### 1.28.0 실측 기록

Linux x64, Node 26.15.1, npm 12.2.3, Chrome 159.0.8154.112에서 검사했다. HMR 버전은 각 행의 DSH 버전과 같았다.

|설치 방식|DSH|Cordis|timer|정상 경로|등록·해제 오류 대조군|
|---|---|---|---|---|---|
|고정|0.4.0-alpha.1|4.2.2-alpha.3|1.3.2-alpha.3|3회 연속 통과|둘 다 검출|
|고정|0.4.0-rc.1|4.3.0|1.4.0|3회 연속 통과|둘 다 검출|
|새 설치|0.4.0-alpha.1|4.2.2-alpha.4|1.3.2-alpha.4|등록·표시 후 해제 미검증, host-missing-timer|대상 외|
|새 설치|0.4.0-rc.1|4.3.0|1.4.0|1회 통과|대상 외|
