# 6단계 · 기존 웹 플러그인 연동

[호스트 어댑터](../src/host.mjs) · [수동 모듈 로더](../fixtures/integration/manual.js) · [tsdown 클라이언트](../fixtures/integration/client.tsx) · [통합 검사](../scripts/integration.mjs)

## 필요한 화면만 등록하기

브라우저 모듈에서 slots 서비스를 주입하고 apply(ctx) 안에서 registerSurfaces를 호출한다. id는 재로딩과 언어 변경에도 유지할 고정 식별자다. label은 문자열이나 인자 없는 함수이며 order 기본값은 90이다. 각 컴포넌트는 함수로 전달한다. 선택하지 않은 슬롯은 등록하지 않는다.

|옵션|등록 위치|사용법|
|---|---|---|
|settings|settings.section|설정 화면 컴포넌트를 지정한다.|
|sidebar|sidebar.panellist 및 main|아이콘과 본문을 각각 icon과 view로 전달한다. 두 등록에 같은 ID를 사용한다.|
|composer|conversation.input.right|세션과 입력기가 있을 때 대화 입력창 오른쪽에 표시된다.|

4단계 registerPages로 설정 페이지를 이미 등록했다면 registerSurfaces에는 추가로 필요한 sidebar나 composer만 전달한다. 같은 컴포넌트를 여러 위치에 표시해도 각 화면의 React 상태는 독립적이다. 편집 중인 값이나 연결 상태는 apply 안에서 만든 저장소를 공유한다. 새 코드로 교체한 뒤에도 남겨야 하는 값은 별도로 저장한다.

listen(ctx, target, type, callback)은 Cordis effect에 이벤트 등록과 해제를 함께 맡긴다. 호스트가 모듈을 내릴 때 해당 콜백을 제거한다. 슬롯의 실제 등록은 ctx.slots.inject가 소유한다. 서비스나 슬롯이 없는 환경에 대한 대체 화면은 제품이 결정한다.

## 빌드 연결

- **수동 ModuleLoader** — 예제는 기존 factory(require)와 require("react")를 유지한다. esbuild가 dslyx 코드를 브라우저 파일에 넣는다. 로더를 중복 생성하지 않는다. 별도 번들 단계가 없는 프로젝트는 예제의 import를 그대로 브라우저에 전달할 수 없으므로 먼저 번들링한다.
- **tsdown** — create-dsh-kit 0.1.4 생성물의 브라우저 빌드에만 [clientDeps](../src/tsdown.mjs)를 적용한다. dslyx 하위 모듈을 포함하고 react, react-dom 및 각 하위 경로를 외부에 둔다. 기존 프로젝트의 다른 의존성 규칙은 병합한다. 원래 호스트 ESM 출력과 클라이언트 배너·푸터는 유지한다.
- **설치** — 예제 패키지의 dsh.client.inject에는 설정 UI 패키지를, 입력창을 사용하는 예제에는 대화 UI 패키지를 추가한다. dslyx는 빌드 시 사용한다. 최종 하네스 프로필에 별도 dslyx 플러그인을 등록하지 않는다.

## 플러그인 관리 화면

두 예제 모두 번들의 패치 행에 등록 패키지 이름이 일치한다. 별도 행 설정이 없으면 관리 화면의 Configure에서 settings.section을 열 수 있다. 수동 번들의 첫 교체에서는 해당 행 전용 plugins.row.config를 등록해 전용 화면이 우선하는지 확인한다. 다음 교체에서 전용 등록을 제거하고 일반 편집기가 다시 나타나는지 확인한다. 두 번들을 비활성화하면 일반 설정 창과 관리 화면에서 해당 진입점이 사라지고 재활성화하면 복구된다. 행이 없는 번들이나 타 패키지의 설정 위임은 이 예제의 검증 대상이 아니다.

## 재현 및 검증 경계

[README의 명령](../README.md#reproduce-the-baseline)으로 두 CLI 경로를 전달한다. Linux 임시 홈과 임시 Documents를 사용한다. npm 의존성을 설치할 수 있어야 하며 Chrome과 xdg-user-dir가 필요하다. 테스트는 다음 동작을 검사한다.

1. 고정된 생성기와 잠금 파일로 프로젝트를 만들고 TSX 예제를 넣어 src 타입 검사, tsdown 빌드, 패키지 ID 일치 검사를 실행한다. 수동 예제는 별도 JS 파일로 빌드한다.
2. 빌드한 소비자 두 개를 같은 웹 프로필에서 실행한다. VibeSign의 복수 진입점과 Prompt Queue의 자유 편집 영역을 합친 예제로 초안 공유를 확인한다. ChatGPT Connect 형태의 모의 연결 상태를 입력창에서 바꾸고 설정 화면에서 확인한다. 제품 원본·실계정·실제 API는 사용하지 않는다.
3. 빌드 규칙과 모듈 목록을 검사하고, 테스트용 두 팩토리가 React를 하네스에 요청하는지 확인한다. 최종 예제 디렉터리에는 빌드용 node_modules를 복사하지 않는다.
4. 열린 브라우저에서 두 출력 파일의 세대 식별자를 각각 10회 교체한다. 매번 하네스가 새 코드를 실행한 뒤 이벤트를 하나 보내 각 번들이 한 번만 응답하는지 확인한다. 전체 빌드 10회의 성능이나 초안의 영구 저장은 측정하지 않는다.
5. 번들별 최초 로드 포함 11회와 해제 10회를 확인한다. 이후 두 항목 모두 비활성화했을 때 응답 0회, 재활성화한 뒤 항목별 1회를 확인한다.

Linux와 Chrome 159.0.8154.112에서 DSH 0.4.0-alpha.1과 0.4.0-rc.1 모두 위 검사를 통과했다. 두 버전과 두 형식을 합쳐 번들 교체 40회를 확인했다. 1단계 대조군과 4단계 페이지 검사도 두 버전에서 통과했다.
