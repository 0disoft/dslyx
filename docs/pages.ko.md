# 4단계 · 설정 페이지와 검색

[페이지 정의 예제](../fixtures/pages/dslyx.pages.json) · [하네스 연동 예제](../fixtures/pages/client.js) · [브라우저 테스트](../scripts/pages.mjs)

## 페이지 정의

플러그인 루트의 dslyx.pages.json에 페이지 배열을 작성한다. 각 페이지는 settings.section 하나로 등록된다. 아래 예제는 탭 한 개를 생략하고 항목을 바로 보여 준다.

```json
[
  {
    "id": "rules-page",
    "label": "common.settings",
    "categories": [
      {
        "id": "checks",
        "label": "common.general",
        "items": [
          { "id": "missing", "label": "missingTitle", "description": "missingHint" },
          { "id": "trace", "label": "traceTitle", "when": "debug" }
        ]
      }
    ]
  }
]
```

- 페이지 ID는 전체 배열에서 고유해야 한다. 카테고리 ID와 항목 ID는 각각 페이지 단위로 고유해야 한다. 다른 탭의 항목과도 ID가 겹치면 안 된다.
- ID는 영문자나 숫자로 시작하고 이후 마침표, 밑줄, 하이픈을 사용할 수 있다. 번역을 바꾸더라도 ID는 유지한다.
- label과 항목 description은 store.t로 읽는다. 번역이 없으면 키가 표시된다. 카테고리나 항목에 when을 지정하면 flags에서 해당 조건이 참일 때만 노출된다. 비어 있는 카테고리는 검색과 탭 양쪽에서 제외된다.
- 빌드 전에 dslyx check를 실행하면 JSON의 구조와 ID 오류를 종료 코드 2로 보고한다. JSON 필드의 번역 키와 제품 사전의 대응까지 자동으로 검증하지는 않는다. JS에서 만든 배열은 빌드 스크립트에서 definePages를 직접 실행한다. registerPages는 모든 정의를 검사한 뒤에만 등록을 시작한다.

## 페이지 연동

createSettingsUI(React)는 registerPages와 SettingsPage를 반환한다. 등록에는 호스트의 slots와 3단계 언어 저장소가 필요하다. [README](../README.md)의 예제처럼 페이지마다 options를 전달한다. 별도 상태를 가진 화면에서는 SettingsPage를 직접 렌더링하고 flags와 입력값을 갱신할 수 있다.

- renderItem은 item, category, store, controlId를 받는다. controlId를 입력 요소의 id로 지정하면 항목 이름과 연결된다.
- actions는 page와 store를 받으며 하단 버튼을 구성한다. 예제의 초기화는 화면 안의 체크박스만 변경한다.
- 탭을 바꾸면 비활성 패널은 숨긴 채 유지한다. when으로 제거된 항목과 다른 페이지로 이동할 때의 초안은 제품이 별도로 관리해야 한다. 호스트에 대한 저장은 5단계 범위다.

## 키보드와 검증

탭에서 좌우 방향키는 순환하고 Home과 End는 첫 탭과 마지막 탭으로 이동한다. 검색은 현재 페이지의 전체 표시 항목에 대해 카테고리와 항목 이름, 설명, 고정 ID를 대조한다. 공백으로 나눈 모든 단어가 일치해야 한다. 검색 결과에서 위아래 방향키로 선택하고 Enter를 누르면 해당 탭이 열리고 입력 요소로 포커스가 이동한다. Escape는 검색어를 지운다.

DSH 0.4.0-alpha.1과 0.4.0-rc.1의 격리된 웹 프로필에서 Chrome으로 확인했다. Blindspot 형태의 규칙 목록에서 언어 변경 후 탭·체크박스·검색창 포커스, 탭 간 체크 상태, 검색 이동과 초기화를 확인했다. 320px 패널에서 영어와 한국어의 가로 넘침도 검사했다. CI Diet 형태의 설정·검토 페이지에서는 단일 탭 생략과 개별 페이지 표시를 검증했다. 실제 제품을 수정하거나 제품 저장 API를 호출하지 않았다.
