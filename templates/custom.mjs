import { custom } from "./vendor/custom.mjs";

const labels = {
  en: ["Draft", "Edit", "Read", "characters", "Only kept while this panel is open"],
  ko: ["초안", "작성", "읽기", "자", "이 화면을 닫으면 초안이 사라집니다"],
  zh: ["草稿", "编辑", "阅读", "字", "关闭此面板后草稿将丢失"],
  ja: ["下書き", "編集", "読む", "文字", "この画面を閉じると下書きは消えます"],
  fr: ["Brouillon", "Écrire", "Lire", "caractères", "Le brouillon est perdu à la fermeture"],
  es: ["Borrador", "Editar", "Leer", "caracteres", "El borrador se pierde al cerrar el panel"],
  de: ["Entwurf", "Bearbeiten", "Lesen", "Zeichen", "Beim Schließen geht der Entwurf verloren"],
  pt: ["Rascunho", "Editar", "Ler", "caracteres", "O rascunho é perdido ao fechar o painel"],
  ru: ["Черновик", "Правка", "Чтение", "симв.", "Черновик удалится при закрытии панели"],
  hi: ["मसौदा", "लिखें", "पढ़ें", "अक्षर", "पैनल बंद होने पर मसौदा मिट जाएगा"],
};

// Each valid UTF-16 surrogate pair contributes one code point instead of two.
function countCharacters(text) {
  const pairs = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
  let count = text.length;
  while (pairs.test(text)) count--;
  return count;
}

export function mount(ctx, React, id) {
  const h = React.createElement;
  function Body({ store }) {
    const [text, update] = React.useState("");
    const count = React.useMemo(() => countCharacters(text), [text]);
    const [read, setRead] = React.useState(false);
    const [label, edit, preview, unit, hint] = labels[store.getSnapshot().locale] ?? labels.en;
    const ref = React.useRef(null);
    const hintId = React.useId();
    return h(
      "div",
      { className: "dslyx-draft" },
      h(
        "div",
        { className: "dslyx-tools" },
        h("strong", null, label),
        h(
          "button",
          {
            type: "button",
            "aria-pressed": !read,
            onClick: () => {
              setRead(false);
              requestAnimationFrame(() => ref.current?.focus());
            },
          },
          edit,
        ),
        h(
          "button",
          { type: "button", "aria-pressed": read, onClick: () => setRead(true) },
          preview,
        ),
      ),
      h(
        "div",
        { className: "dslyx-caption" },
        h("span", { id: hintId }, hint),
        h("span", null, count + " " + unit),
      ),
      h("textarea", {
        ref,
        hidden: read,
        rows: 9,
        "aria-label": label,
        "aria-describedby": hintId,
        value: text,
        onChange: (e) => update(e.target.value),
      }),
      read &&
        h("div", { className: "dslyx-reading", tabIndex: 0, "aria-label": preview }, text || "—"),
    );
  }
  custom(ctx, React, id, Body);
}
