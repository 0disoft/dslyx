# RC5 출시 전 대조표

기준은 최초 기획안 dslyx-roadmap.ko.md와 후속 dslyx-roadmap-11-20.ko.md다. 각각의 SHA-256은 `a579399a642b0eaab476323d3c353516388a5686fe87acb0246c8f89f809c738`, `b0f2bad2b94db1b7ffc6fe0807871217062d0669d8209800e42d7a737035cd38`이다. RC4 기준 커밋은 09aee0a다. 아래는 구현 근거다. 실제 후보별 실행 결과는 [출시 절차](release.ko.md)에 따른 별도 기록으로 구분한다.

|단계|판정|저장소의 구현과 검증 지점|
|---|---|---|
|1 기준선|기록 확보|scripts/control.mjs와 baseline.mjs의 0.1.4 대조군, [두 호스트 기록](baseline.ko.md)|
|2 검사 CLI|구현|src/check.mjs와 extract.mjs의 사전·호출 위치·동적 키 분리, tests/check.test.mjs|
|3 언어|구현|src/i18n.mjs와 messages.mjs의 10개 언어, 등록 수명과 개별 선택, scripts/languages.mjs|
|4 페이지|구현|src/pages.mjs와 react.mjs의 중복 ID, 조건별 검색·탭·포커스, scripts/pages.mjs|
|5 편집|구현|src/settings.mjs, form-ui.mjs의 리비전 비교·상속·재시도, tests/settings.test.mjs|
|6 호스트|구현|src/host.mjs, tsdown.mjs의 슬롯과 외부 React, scripts/integration.mjs의 10회 재등록|
|7 미리보기|수정|playground/shell.jsx의 조건별 저장, scripts/playground.mjs의 두 탭과 이전 목록 검증|
|8 화면 검사|구현|scripts/visual/run.mjs의 72조합, 실제 확대 2건과 결함 대조군 6건. 원격 실행 별도|
|9 생성|구현·측정 제한|src/scaffold.mjs와 templates, scripts/adoption.mjs의 [9개 합성 사례](starters.ko.md). 수동 시간은 미측정|
|10 출시|보류|README, NOTICE, docs/api.md, scripts/package.mjs. 20단계와 같은 공개 조건 적용|
|11 기준선 복구|기록 확보|[RC3](release-rc3.ko.md)와 원본 보관. RC5의 업그레이드 대조군으로 사용|
|12 공통 정의|수정|src/schema.mjs와 starter.mjs의 기본값·상한·조건 연결. tests/schema.test.mjs의 실제 Schemastery 비교|
|13 첫 도입|부분 측정|scripts/pilot/run.mjs, [Natural Korean](pilot.ko.md). 중복 제약은 감소했으나 상한 수정 파일은 동일|
|14 진단|구현|src/doctor.mjs의 정적 연결 판정. scripts/doctor.mjs에서 두 형식의 저장과 재시작 확인 가능|
|15 업데이트|구현|src/ownership.mjs, update.mjs, scaffold.mjs의 원본 해시·백업·복원, tests/update.test.mjs|
|16 타입|구현|templates/contract.d.mts가 실제 정의 참조. tests/contract.test.mjs에서 편집기와 CLI 진단 대조|
|17 프로젝트 미리보기|수정|playground/project.jsx, scripts/project-preview.mjs의 실제 렌더러·오류 복구·조건 변경과 초안 보존|
|18 번역 관찰|구현|playground/lookups.mjs, scripts/lookups.mjs에서 missing.title 노출과 수정, 미실행 및 동적 키 분리|
|19 소비자 검사|수정·측정 제한|playground/visual.mjs와 scripts/visual/consumer.mjs의 고정 선택지 대조군. [CI Diet](pilot-ci-diet.ko.md)는 초기 파일 증가, 상한 수정 파일 감소|
|20 공개 판단|비공개 유지|scripts/candidate.mjs와 package.mjs에서 파일 무결성과 검사 영수증 분리. OS별 검증과 권한은 [출시 조건](release.ko.md) 참조|

기존 코어는 후속 16단계의 범위대로 JS ESM과 공개 타입 선언을 유지한다. 웹 전용 호스트의 빈 apply, 모의 시나리오와 add settings 임시 저장은 [설계된 범위](audit.ko.md)다. 실제 제품 저장 어댑터 변경, 생성기 범위 확대와 공개 배포는 포함하지 않는다.
