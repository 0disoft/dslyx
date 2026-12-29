// The same data contract runs in the prebuild check and before any slot registration.
export function definePages(pages) {
  function validate(list, path, ids = new Set()) {
    if (!Array.isArray(list) || !list.length) throw Error(path + " must be a nonempty array");
    for (const [index, entry] of list.entries()) {
      const at = path + "[" + index + "]";
      if (typeof entry?.id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/i.test(entry.id))
        throw Error(at + " needs a stable id");
      if (ids.has(entry.id)) throw Error(at + " duplicate id: " + entry.id);
      ids.add(entry.id);
      for (const key of ["label", "when", "description"]) {
        if (key !== "label" && entry[key] === undefined) continue;
        if (typeof entry[key] !== "string" || !entry[key].trim())
          throw Error(at + " needs a valid " + key);
      }
    }
  }
  validate(pages, "pages");
  for (const page of pages) {
    validate(page.categories, page.id + ".categories");
    const items = new Set();
    for (const category of page.categories)
      validate(category.items, page.id + "." + category.id + ".items", items);
  }
  return pages;
}

export function visibleCategories(page, flags = {}) {
  const visible = (entry) =>
    !entry.when || (Object.hasOwn(flags, entry.when) && Boolean(flags[entry.when]));
  return page.categories
    .filter(visible)
    .map((category) => ({
      ...category,
      items: category.items.filter(visible),
    }))
    .filter((category) => category.items.length);
}

export function searchItems(categories, query, translate) {
  const normalize = (text) => text.normalize("NFKC").toLowerCase();
  const terms = normalize(query.trim()).split(/\s+/);
  if (!terms[0]) return [];
  const matches = [];
  const labels = new Map();
  function label(key) {
    if (!labels.has(key)) labels.set(key, translate(key));
    return labels.get(key);
  }
  for (const category of categories) {
    if (!category.items.length) continue;
    const prefix = category.id + " " + label(category.label) + " ";
    for (const item of category.items) {
      let text = prefix + item.id + " " + label(item.label);
      if (item.display) text += " " + item.display;
      if (item.description) text += " " + label(item.description);
      const normalized = normalize(text);
      if (terms.every((term) => normalized.includes(term))) matches.push({ category, item });
    }
  }
  return matches;
}

export function moveIndex(key, index, count) {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return (index + (key === "ArrowRight" || key === "ArrowDown" ? 1 : -1) + count) % count;
}
