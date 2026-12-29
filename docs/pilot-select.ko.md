# 1.29.0 · 기존 설정에서 선택 필드 하나만 교체하기

`dslyx/react`의 `renderSelect`는 호스트의 React로 제어형 네이티브 select를 반환한다. 기존 Field도 이 함수를 쓴다. 설정 편집기나 언어 저장소를 별도로 만들 필요가 없다.

```ts
import { renderSelect } from "dslyx/react";

// CI Diet의 기존 통화 분기에서 사용한다.
renderSelect(React, {
  id: "ci-diet-" + field.key,
  className: "ci-diet-input",
  "aria-label": label,
  value: String(currencyChoice),
  disabled: disabled || readOnly,
  options: CURRENCY_CHOICES.map(code => ({
    value: code,
    label: code === "auto" ? t("currency.auto") + " · " + displayCurrency(locale) : code,
  })),
  onChange: value => edit(field.key, value),
});
```

- 화면에 표시할 문구는 번역을 마친 문자열로 넘긴다. 값은 서로 다른 문자열이어야 하며 빈 문자열도 사용할 수 있다. 값이 없으면 null이나 undefined를 전달한다. 위 예제의 currencyChoice는 CI Diet가 이미 기본값을 계산한 상태다.
- 옵션에 없는 값은 비활성 항목으로 남긴다. 렌더링만으로 값을 변경하거나 저장하지 않는다. 기본 설정 상속과 명시적으로 저장한 auto의 구분은 기존 저장 코드가 담당한다.
- aria-label 또는 외부 label의 htmlFor와 연결되는 id를 전달한다. className과 id는 유지하고 포커스 이동은 기존 화면이 관리한다. 옵션에만 CanvasText와 Canvas를 함께 지정하며 비활성 대체 항목에는 GrayText를 쓴다.
- 직접 번들한다면 호스트 React를 그대로 전달한다. CI Diet 0.55.1처럼 로더가 정해진 CommonJS 모듈만 해석하면 브라우저 번들에 어댑터를 포함해야 한다. [비교 스크립트](../scripts/pilot/select.mjs)는 공개 진입점을 esbuild로 묶어 임시 모듈 테이블에 등록하고 같은 타입 선언을 사용한다. 이 방식으로 배포하려면 빌드할 때마다 해당 모듈을 포함해야 한다.
- 원복할 때는 호출부를 이전 select로 되돌리고 사용하지 않는 어댑터와 선언을 제거한 뒤 다시 빌드한다. 저장 데이터 변환은 없다.

## 실제 플러그인 비교

[고정 호스트 설치 방법](compat.ko.md)에 따라 두 웹 CLI를 준비한다. 개발 의존성이 설치된 로컬 CI Diet 저장소에 커밋 `7a3b57780f75f17e909c0667c81f72fb4d557f30`이 있어야 한다.

```sh
npm run test:pilot:select -- fixtures/hosts/alpha/node_modules/.bin/dsh ../dsh-ci-diet
npm run test:pilot:select -- fixtures/hosts/rc/node_modules/.bin/dsh ../dsh-ci-diet
```

각 실행은 고정 커밋의 원본 방식과 교체 방식에 서로 다른 임시 복제본 및 웹 프로필을 사용한다. 실제 SettingsConnection에서 호스트 폼으로 전달하는 mutate 인수를 복사해 두고 원래 함수를 그대로 실행한다. 저장 성공 문구만으로 쓰기 성공을 판정하지 않는다.

1. 영어 UI에서 자동 표시 문구와 USD, KRW, EUR, CNY, INR, JPY 순서를 확인한다.
2. 각 값으로 바꿔 취소한 뒤 기존 값과 쓰기 0회를 확인한다. 다시 선택해 저장하면 displayCurrency 경로 한 건만 썼는지 검사한다.
3. 매번 웹 호스트를 재시작해 값을 읽는다. 마지막에 auto를 명시적으로 저장한 뒤 상속 복원을 취소하고 다시 적용한다. 재시작 후 auto는 유지되고 개별 설정을 해제하는 버튼은 사라져야 한다.
4. 두 방식의 표시 문구, 재시작 값과 쓰기 내역을 비교하고 임시 복제본과 프로필을 제거한다.

이 검사는 웹 호스트의 설정 동작을 다룬다. [Windows 데스크톱 팝업 실측](windows-desktop.ko.md)은 아직 남아 있다.

## 1.29.0 검증 결과

고정된 DSH Web 0.4.0-alpha.1과 0.4.0-rc.1에서 Chrome 159.0.8154.112로 실행했다. 두 호스트에서 원본과 교체본의 결과가 일치했다. 호스트별로 각 방식에서 8번 취소한 동안 쓰기는 0회였다. 7개 값 저장은 각각 set 1회, 상속 복원은 unset 1회였고, 각 재시작 뒤의 값과 마지막 상속 상태도 일치했다. 원본 체크아웃은 변경하지 않았다.
