// Stable ids are shared by settings forms and plugin-specific overrides.
const keys = [
  "language", "auto", "settings", "general", "advanced", "save", "cancel",
  "reset", "refresh", "apply", "search", "enabled", "disabled", "loading",
  "saved", "error", "retry", "close",
];

const rows = {
  en: ["English", "Language", "Automatic", "Settings", "General", "Advanced", "Save", "Cancel", "Reset", "Refresh", "Apply", "Search", "Enabled", "Disabled", "Loading…", "Saved", "Error", "Retry", "Close"],
  zh: ["简体中文", "语言", "自动", "设置", "常规", "高级", "保存", "取消", "重置", "刷新", "应用", "搜索", "已启用", "已禁用", "加载中…", "已保存", "错误", "重试", "关闭"],
  ko: ["한국어", "언어", "자동", "설정", "일반", "고급", "저장", "취소", "초기화", "새로고침", "적용", "검색", "켜짐", "꺼짐", "불러오는 중…", "저장됨", "오류", "다시 시도", "닫기"],
  ja: ["日本語", "言語", "自動", "設定", "一般", "詳細", "保存", "キャンセル", "リセット", "更新", "適用", "検索", "有効", "無効", "読み込み中…", "保存済み", "エラー", "再試行", "閉じる"],
  es: ["Español", "Idioma", "Automático", "Configuración", "General", "Avanzado", "Guardar", "Cancelar", "Restablecer", "Actualizar", "Aplicar", "Buscar", "Activado", "Desactivado", "Cargando…", "Guardado", "Error", "Reintentar", "Cerrar"],
  fr: ["Français", "Langue", "Automatique", "Paramètres", "Général", "Avancé", "Enregistrer", "Annuler", "Réinitialiser", "Actualiser", "Appliquer", "Rechercher", "Activé", "Désactivé", "Chargement…", "Enregistré", "Erreur", "Réessayer", "Fermer"],
  de: ["Deutsch", "Sprache", "Automatisch", "Einstellungen", "Allgemein", "Erweitert", "Speichern", "Abbrechen", "Zurücksetzen", "Aktualisieren", "Anwenden", "Suchen", "Aktiviert", "Deaktiviert", "Wird geladen…", "Gespeichert", "Fehler", "Erneut versuchen", "Schließen"],
  ru: ["Русский", "Язык", "Автоматически", "Настройки", "Общие", "Дополнительно", "Сохранить", "Отмена", "Сбросить", "Обновить", "Применить", "Поиск", "Включено", "Выключено", "Загрузка…", "Сохранено", "Ошибка", "Повторить", "Закрыть"],
  pt: ["Português", "Idioma", "Automático", "Configurações", "Geral", "Avançado", "Salvar", "Cancelar", "Redefinir", "Atualizar", "Aplicar", "Pesquisar", "Ativado", "Desativado", "Carregando…", "Salvo", "Erro", "Tentar novamente", "Fechar"],
  hi: ["हिन्दी", "भाषा", "स्वचालित", "सेटिंग", "सामान्य", "उन्नत", "सहेजें", "रद्द करें", "रीसेट करें", "रीफ़्रेश करें", "लागू करें", "खोजें", "चालू", "बंद", "लोड हो रहा है…", "सहेजा गया", "त्रुटि", "फिर कोशिश करें", "बंद करें"],
};

export const languages = Object.freeze(Object.entries(rows).map(([id, [label]]) =>
  Object.freeze({ id, label })));

export const common = Object.freeze(Object.fromEntries(Object.entries(rows).map(([id, [, ...values]]) =>
  [id, Object.freeze(Object.fromEntries(keys.map((key, i) => ["common." + key, values[i]])))])));
