# dslyx 1단계 검증 기록

**최소 검증 버전은 DSH 0.4.0-alpha.1이다.** 이 버전과 0.4.0-rc.1의 기본 웹 프로필에서 아래 세 예제를 확인했다. 둘 사이의 모든 릴리스와 이전 버전, 데스크톱 앱은 검증하지 않았다. 이 단계의 지원 범위는 웹 페이지 등록·해제와 모듈 로딩이다.

## 재현 환경

Linux x64, Node 26.15.1, npm 12.2.3, Google Chrome 159.0.8154.112, playwright-core 1.66.1을 사용했다. [실행 명령](../README.md)은 새 홈 디렉터리에서 각 버전의 기본 웹 프로필을 생성한다. CLI는 설치된 alpha.1과 별도 설치한 rc.1을 사용했다. 두 예제 패키지는 작업용 복사본을 연결한다. 생성기 출력은 검증을 마친 정상 버전을 연결한다. 모델 호출이나 사용자 계정 로그인이 필요 없다.

## 고정 예제와 대조 실험

1. [생성기 대조군](../scripts/control.mjs)은 루트 잠금 파일의 create-dsh-kit 0.1.4와 [생성물 의존성](../fixtures/generated/package-lock.json)을 사용한다. 생성물 전체를 별도로 복사해 관리하지 않는다.
2. [기존 JS 방식 예제](../fixtures/settings/client.js)는 수동 ModuleLoader, React.createElement, 설정 슬롯 등록을 사용한다. 기존 제품의 사용 패턴을 최소화한 독립 예제다. 영·한 사전 작성 → 언어 선택 및 탭 상태 구성 → 체크박스와 상세 미리보기 연결 → 설정 슬롯 등록 → 웹 호스트에서 확인 순으로 구현했다.
3. [호스트 전용 예제](../fixtures/host/index.js)는 클라이언트 선언 없이 effect 등록과 정리를 임시 파일에 기록한다.

제목 호출 한 곳을 panel.title에서 missing.title로 바꿨다. 두 번역 사전과 사이드바 제목은 유지했다. 누락 예제부터 검사한 뒤 정상 원본을 복원하고 같은 npm run verify를 다시 실행했다. 두 실행 모두 포맷·린트·타입 검사, 기본 테스트 3개, 빌드, ID 일치 검사와 패키징 모의 실행을 통과했다.

|측정 대상|결과|
|---|---|
|누락 키 호출|종료 코드 0, 1.509초|
|정상 호출|종료 코드 0, 1.441초|
|수동 설정 client.js|물리적 42줄, UTF-8 1,636바이트, gzip 레벨 9 기준 797바이트|
|alpha.1 전체 호스트 검증|8.328초|
|rc.1 전체 호스트 검증|8.140초|

시간은 한 번의 성공 실행에서 측정한 관찰값이다. 생성물 의존성 설치 시간은 제외했다. 호스트 검증에는 프로필 생성부터 브라우저 실행, 화면 조작, 재활성화와 종료가 포함된다. 크기는 계측 스크립트 삽입 전의 수동 UI 파일만 잰 값이다. 추후 크기 비교 시 번들에 들어간 라이브러리 코드와 직접 작성한 코드를 각각 보고한다.

## 실제 웹 호스트 확인

|검사|0.4.0-alpha.1|0.4.0-rc.1|
|---|---|---|
|생성 프로젝트의 sidebar.panellist → main 이동 및 제목 표시|통과|통과|
|생성 프로젝트 항목 제거 후 다시 표시|통과|통과|
|settings.section 설정 화면 열기|통과|통과|
|체크 후 한국어 전환 → 상세 탭에서 체크 상태 유지|통과|통과|
|설정 페이지 해제와 등록 복구|load → dispose → load|load → dispose → load|
|UI 없는 호스트의 effect 정리와 복구|load → dispose → load|load → dispose → load|
|브라우저 모듈 5개 불러오기|5/5|5/5|
|설정·언어·슬롯 메서드 확인|9/9|9/9|
|구형 settings.plugin.item 슬롯과 settingsScope 서비스|둘 다 미활성|둘 다 미활성|

[브라우저 검사](../scripts/host.mjs)는 세 예제를 같은 프로필에서 비활성화한 뒤 원래 패치를 복원한다. [계측 코드](../fixtures/settings/probe.js)는 임시 사본에만 삽입한다. 현재 슬롯과 구형 슬롯은 각각 slots.inject로 구독하고 구형 서비스는 ctx.inject로 관찰했다. 화면이 열린 시점까지 구형 두 콜백이 실행되지 않았다. 다른 플러그인이 이를 제공하는 경우는 조사 범위 밖이다.

- **모듈** — react, react/jsx-runtime, react-dom/client, @deepseek-ai/dsh-client-ui-slots, @deepseek-ai/dsh-client-ui-primitives를 호스트에서 가져왔다. 개별 컴포넌트 전부의 동작을 보장하지 않는다.
- **API** — configForms.get("ui-settings")에서 getSnapshot, set, unset, mutate를 확인했다. locale에서 register, addLanguage, bind를 확인하고 slots에서 register, inject를 확인했다. 메서드가 함수인지 검사했으며 실제 설정 쓰기와 충돌은 5단계에서 다룬다.
- **다음 단계** — 기존 검사를 그대로 유지하면서 누락 키를 호출 위치와 함께 실패로 보고하는 검사를 추가한다. 정상 예제는 성공해야 한다. 이 단계에서는 누락 예제를 의도적으로 통과시키는 기존 검사 결과를 기준으로 고정했다.
