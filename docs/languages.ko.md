# 3단계 · 플러그인별 화면 언어

[연동 예제](../README.md#add-a-language-picker) · [공통 용어](../src/messages.mjs) · [언어 상태](../src/i18n.mjs) · [React 선택기](../src/react.mjs)

## 사용법

계정이나 워크스페이스가 바뀌어도 동일한 플러그인으로 인식할 수 있도록 패키지 이름처럼 고정된 pluginId를 지정한다. 플러그인 하나에 createI18n을 한 번 호출하고 여러 화면에서 반환된 store를 공유한다. 컴포넌트 렌더링 도중 생성하면 구독이 누적될 수 있다. 플러그인 해제 시 store.dispose를 호출한다.

- store.setLanguage("ko")는 이 플러그인에서만 한국어를 선택한다. store.setLanguage("auto")는 저장된 선택을 지우고 자동 모드로 돌아간다.
- store.getSnapshot()의 preference는 선택값, locale은 실제 표시 언어, source는 결정 근거다. 자동 모드는 호스트 활성 언어 → 브라우저 선호 목록 → 영어 순으로 찾는다. 호스트 변경은 실시간 구독하며 브라우저 목록은 생성 시 읽는다.
- 기본 저장 위치는 같은 브라우저 출처의 localStorage 중 dslyx.ui-language:<pluginId> 항목이다. 다른 탭이나 기기와는 실시간 동기화하지 않는다. storage에 null을 넘기거나 저장이 차단되면 현재 인스턴스 메모리에서 동작한다.
- React에서는 createLanguageUI에 호스트 React를 주입한다. LanguagePicker는 자체 구독하며, 주변 문구도 갱신하려면 해당 컴포넌트에서 useLanguage(store)를 호출한다. 선택기는 기본 select를 사용한다. label과 className을 지정할 수 있다.

## 언어와 용어

en · English, zh · 简体中文, ko · 한국어, ja · 日本語, es · Español, fr · Français, de · Deutsch, ru · Русский, pt · Português, hi · हिन्दी를 제공한다. 선택기의 자동 옵션은 자동 모드에서 언어 이름과 선택 근거(호스트·브라우저·기본값)를 함께 표시한다. auto는 별칭으로 사용할 수 없다.

common. 뒤에 language, auto, settings, general, advanced, save, cancel, reset, refresh, apply, search, enabled, disabled, loading, saved, error, retry, close를 붙인다. 10개 언어에 18개씩 총 180개다. 제품 사전에는 언어별로 평평한 키와 문자열을 넣는다.

```js
const store = createI18n({
  pluginId: "review",
  host: ctx.locale,
  aliases: { "zh-Hans": "zh", "pt-BR": "pt", "ko-KR": "ko" },
  messages: {
    en: { "review.count": "{count} checks" },
    ko: { "common.save": "검토 저장", "review.count": "검사 {count}건" },
  },
});
store.t("review.count", { count: 3 });
```

언어 태그의 대소문자는 구분하지 않는다. 지역·문자 변형은 위처럼 직접 연결한 경우에만 처리한다. 예를 들어 zh-Hant를 자동으로 간체 중국어에 연결하지 않는다. 문구는 선택 언어의 제품 사전 → 같은 언어의 공통 사전 → 영어 제품 사전 → 영어 공통 사전 → 키 순으로 찾는다. 값이 없는 보간 변수는 원래 표기를 유지한다.

## 등록과 해제

호스트 언어 목록 참여는 기본적으로 꺼져 있다. registerLanguages를 켜면 호스트에 없는 언어 이름을 영어 fallback으로 등록한다. 기존에 등록된 언어는 삭제하지 않는다. 호스트 전체 UI에 대한 번역을 추가하는 기능은 아니다. 등록 시 호스트가 기존 사용자의 언어 선호를 재평가할 수 있다. 선택기 자체는 호스트의 setLocale을 호출하지 않는다.

같은 웹 실행 환경의 독립 번들은 공통 심벌과 WeakMap으로 dslyx가 등록한 언어 정의별 사용 횟수를 관리한다. 등록을 시작한 플러그인을 꺼도 마지막 사용자가 남아 있으면 유지한다. 마지막 해제 시 자신이 등록한 항목만 반환한다. 두 검증 버전에서 카탈로그가 같은 언어 정의 객체를 유지하는 동작에 의존한다. 별도 iframe 간 공유나 제삼자가 등록한 언어의 해제 이후 재등록은 보장하지 않는다.

## 검증 방법

[실행 명령](../README.md#reproduce-the-baseline)에서 test:languages를 실행한다. 원본 제품을 설치하거나 변경하지 않고 [세 독립 번들](../fixtures/languages/client.js)을 임시 웹 프로필에 구성한다.

|예제|검사 항목|
|---|---|
|CI Diet 형태|설정에서 선택한 한국어가 별도 검토 페이지에도 적용되는지 확인|
|Breeder 형태|상태 문구가 한국어로 즉시 바뀌는지 확인|
|Blindspot 형태|지침 언어를 일본어로 지정하고 화면을 한국어로 바꿔도 지침 언어가 유지되는지 확인|

각 호스트에서 세 예제가 한 번씩 최초 등록자가 되도록 순서를 순환한다. 한국어와 힌디어가 한 번만 존재하는지, 첫 등록자 해제 후 유지되는지, 전체 해제 후 기본 목록으로 돌아오는지, 재등록 후 개별 선택이 복원되는지 확인한다. 마지막에만 테스트용 호스트 버튼으로 영어에서 프랑스어로 전환하고 다시 영어로 되돌린다. 자동 화면은 이를 따라가고 고정 화면은 한국어를 유지해야 한다.

Linux와 Chrome 159.0.8154.112에서 0.4.0-alpha.1과 0.4.0-rc.1 각각 3회씩 총 6개 시나리오를 통과했다. 기본 예제의 로드·해제·재등록도 두 버전 모두 재검증했다. 180개 용어의 존재와 키 일치 여부를 검사했으며 언어별 원어민 감수는 진행하지 않았다.
