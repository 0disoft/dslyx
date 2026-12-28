# 0.1.0-rc.2 출시 전 점검표

최초 커밋 b8ca0e1의 로드맵과 다운로드 원본의 SHA-256은 `a579399a642b0eaab476323d3c353516388a5686fe87acb0246c8f89f809c738`로 일치했다. 검수 시작 시점인 f0fdf9f까지 본문의 변경은 진행 상태 한 줄이었다. 아래 명령은 개발 저장소에서 실행한다. 실제 호스트 검사는 두 DSH CLI 경로를 전달한다.

|단계|코드와 검증 근거|판정 범위|
|---|---|---|
|1 기준선|scripts/control.mjs, scripts/host.mjs, npm run baseline|정상·누락 키 대조군 및 두 호스트 로드·해제|
|2 정적 검사|src/check.mjs, src/extract.mjs, tests/check.test.mjs|위치, 언어, 메타데이터, 별칭, 동적 키, 원본 불변|
|3 언어|src/i18n.mjs, src/react.mjs, test:languages|10개 언어와 세 등록 순서, 선택 근거, 호스트·지침 분리|
|4 페이지|src/pages.mjs, src/react.mjs, test:pages|다중 페이지, 조건부 검색, 포커스, 중복 ID|
|5 저장|src/fields.mjs, src/settings.mjs, src/form-ui.mjs, test:settings|재시도, 상속, 충돌, 대기 중 변경, 필드 이동|
|6 연동|src/host.mjs, src/tsdown.mjs, test:integration|두 번들 형식 각 10회 재로딩과 관리자 노출|
|7 미리보기|playground, test:playground|모의 시나리오 6종, 재실행, 두 호스트 비교|
|8 화면 검사|scripts/visual, test:visual|72개 조합, 확대 2건, 대조군 6건 및 번역 시연. 원격 CI 미실행|
|9 생성과 도입|src/scaffold.mjs, templates, test:starters, bench:adoption|세 유형과 dsh-kit, 9개 합성 예제. 작업 시간은 자동화 소요 시간만 측정|
|10 후보|scripts/package.mjs, test:package, [지원 표](release.ko.md)|Linux 검증 대상. Windows·macOS와 공개 배포는 보류|

## 설계 경계와 유보 사항

코어 구현 언어는 JavaScript ESM이다. 최초 설계의 TypeScript 소스 전환은 수행하지 않았다. checkJs와 공개 선언 6종, 엄격한 TypeScript 소비자 검사로 경계를 검증한다. CLI 검사 경로는 React를 불러오지 않는다. 패키지를 설치하면 로컬 Playground에 필요한 React도 설치된다. 생성물은 하네스의 React를 사용한다.

생성물의 빈 호스트 apply는 웹 전용 플러그인의 진입점이다. 목록·자유 화면의 예시 데이터와 기존 프로젝트에 추가하는 임시 컨트롤은 제품 데이터에 접근하지 않는다. 신규 settings만 호스트 Config에 저장한다. 예전 버전의 검증 수치와 상류 비교 기록은 당시 기준으로 보존한다.
