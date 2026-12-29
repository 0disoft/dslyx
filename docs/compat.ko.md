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
