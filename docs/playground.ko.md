# 7단계 · 로컬 Playground

![한국어 요금표 미리보기](playground.png)

## 실행

dslyx 저장소에서 의존성을 설치한 뒤 다음 명령으로 실행한다. 기본 주소는 [127.0.0.1:5173](http://127.0.0.1:5173/)이다.

```sh
npm ci --ignore-scripts
npm run dev
```

다른 포트는 `npm run dev -- --port 5174`로 지정한다. 종료할 때는 해당 터미널에서 Ctrl+C를 누른다. CLI의 동일 명령은 `dslyx dev`다. npm에 공개하기 전에는 위 저장소 명령을 사용한다.

## 재현할 화면 만들기

Peak Guard 형태의 12행 요금표 또는 Breeder 형태의 상태 요약을 선택한다. 예제의 제공자, 시각, 요금 배수, 검증 수치는 모두 고정된 예시다. 실제 과금이나 모델 평가에 사용할 수 없다.

요금표에서 공급자 이름을 누르면 두 피크 구간이 위에 표시된다. 눈금에 포커스를 두고 방향키로 5분씩 이동하거나 막대를 드래그한다. 모의 현재 시각은 UTC+9 기준 09:20이다. 다른 시각을 선택하면 배수 대신 피크 여부와 그 시각 이후의 다음 전환을 보여 준다. (+1)은 다음 날을 뜻한다. 현재로 버튼으로 초기 시각에 돌아온다. 탐색 시각과 공급자 선택은 재실행 시 초기화하며 링크와 저장 목록에 포함하지 않는다.

Breeder에서는 지침 원문을 선택한 뒤 복사 단축키를 사용할 수 있다. 모델과 검증 진행률은 지침 아래에 표시된다.

넓은 화면에서는 왼쪽에서 예제와 시나리오를 선택하고 미리보기 위에서 언어, 너비와 테마를 조절한다. 좁은 화면에서는 예제와 시나리오가 위로 이동하고 저장한 설정은 미리보기 아래에 표시된다. 요금표는 좁은 폭에서도 다음 전환과 오늘 피크를 구분하며 두 피크 구간을 시각으로 함께 표시한다. 오류나 충돌 시 변경 전후 값과 복구 동작이 함께 나타난다.

패널은 320~1200px 범위에서 조절할 수 있다. 사용 가능한 영역이 더 좁으면 실제 표시 폭을 상단에 표시한다. 화면 언어는 10종이며 테마는 밝게 또는 어둡게 설정한다. 일부 오류 문구는 영어로 대체된다. 개발 도구 UI는 한국어다.

|시나리오|확인할 동작|
|---|---|
|정상|스위치를 바꾸고 적용하면 메모리에 저장된다.|
|빈 목록|같은 헤더와 설정 아래에 빈 상태가 표시된다.|
|느린 응답|적용 후 1.5초 동안 대기하고 중복 저장을 막는다.|
|저장 오류|첫 적용이 실패한다. 초안을 유지한 채 다시 시도할 수 있다.|
|읽기 전용|스위치가 잠기고 읽기 전용 안내가 나타난다.|
|저장 충돌|첫 적용에서 리비전이 달라진다. 초안을 유지한 뒤 다시 적용하거나 취소한다.|

**현재 설정 저장**은 예제·언어·요청 폭·테마·시나리오만 해당 브라우저 출처에 저장한다. 저장 목록에서 다시 열거나 삭제할 수 있다. **링크 복사**는 같은 조건을 URL 조각으로 담는다. 같은 서버와 예제 파일이 있어야 열리며 외부에 게시되지 않는다. **재실행**은 설정값·초안·실패 횟수를 초기 상태로 되돌린다. 저장한 프리셋에는 사용자가 입력한 초안이 들어가지 않는다.

## 직접 만든 화면

신뢰하는 로컬 React 컴포넌트를 기본 내보내기로 작성하고 `npm run dev -- ./Preview.jsx`로 지정한다. 다음 예제는 내장 모의 편집기를 사용한다.

```jsx
import { createFormUI } from "dslyx/react";
import React from "react";

const { Review } = createFormUI(React);

export default function Preview({ locale, scenario, editor, state, store }) {
  if (scenario === "empty") return <p>0</p>;
  return <section lang={locale}>
    <label>
      <input type="checkbox" checked={state.values.enabled}
        disabled={!state.writable || state.pending}
        onChange={e => editor.set("enabled", e.target.checked)} />
      {store.t("common.enabled")}
    </label>
    <Review editor={editor} store={store} />
  </section>;
}
```

컴포넌트에는 theme과 source도 전달한다. 예제 데이터와 빈 상태의 렌더링은 제품이 결정한다. 계정, Cordis 서비스, 실제 원격 저장소를 모의 구현하지 않는다. 소스 변경은 esbuild가 감지한다. 성공하면 현재 URL로 전체 새로고침하고, 실행 중 빌드가 실패하면 오류를 표시하며 직전 성공본을 유지한다. 초기 빌드 자체가 실패하면 터미널에서 원인을 확인하고 수정 후 재실행한다.

## 실제 하네스와의 차이

|항목|로컬 Playground|실제 DSH 비교 예제|
|---|---|---|
|표시|로컬 모의 환경 및 MOCK|DSH · TEST DATA|
|렌더러|개발용 React와 별도 iframe|하네스가 제공하는 React와 settings.section|
|이번 검증에서 측정한 표 내부 폭|699px, 기본 760px 패널|519px, 하네스 설정 창|
|요금표|4열 표|530px 이하에서 한 공급자를 두 줄로 배치|
|저장|메모리 편집기|비교를 위해 동일한 메모리 편집기를 사용|

두 환경은 [공통 React 예제](../playground/sample.mjs)를 사용한다. 로컬 서버는 루프백에만 바인딩하며 생성한 리소스만 반환한다. 미리보기 프레임은 sandbox와 connect-src 'none' 정책을 사용한다. 임의의 외부 코드를 안전하게 분석하는 도구로 사용하지 않는다. 실제 하네스 비교는 임시 홈에서 수행하며 실제 제품, 계정, 요금 API를 사용하지 않는다.

## 검증 기록

[브라우저 검사](../scripts/playground.mjs)는 로컬 시나리오 6종, 10개 언어 전환, 저장·복원·재실행, 외부 요청 감시, 사용자 JSX 오류 복구 및 자동 재빌드를 확인한다. `npm run test:playground`는 모의 환경만 검사한다. [README](../README.md)의 두 CLI 경로를 함께 전달하면 호스트 비교를 추가한다.

Chrome 159에서 모의 페이지의 외부 요청은 0건이었다. 0.4.0-alpha.1과 0.4.0-rc.1의 설정 창에서 요금표의 48개 셀 내용이 모의 화면과 일치했다. 저장 후 스위치가 꺼진 상태와 Breeder 상태 요약도 두 버전에서 확인했다. 실제 제품의 저장 API 연동을 다시 검증한 결과는 아니다.

RC2에서는 감시 중인 파일이나 디렉터리가 바뀌어도 번들 내용이 같으면 현재 초안을 유지한다. 문법 오류를 고쳐 원래 결과로 돌아온 경우 오류 안내만 사라진다. 실제 번들 변경과 명시적 재실행은 기존처럼 페이지를 다시 초기화한다.

## 화면 구성 참고 자료

- [Storybook Viewport](https://storybook.js.org/docs/essentials/viewport)와 [Backgrounds](https://storybook.js.org/docs/essentials/backgrounds)의 미리보기 조작 방식을 참고해 화면 조건과 재실행을 한곳에 배치했다.
- [Linear 디자인 팀의 UI 개편 기록](https://linear.app/now/how-we-redesigned-the-linear-ui)을 참고해 탐색 영역과 본문의 위계를 분리했다.
- [Richard Rutter의 표 타이포그래피 사례](https://alistapart.com/article/web-typography-tables/)를 참고해 시각 열의 숫자 폭과 정렬을 통일했다.
