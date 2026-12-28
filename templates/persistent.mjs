import { persistent, validateCategories } from "./vendor/settings.mjs";
import { categories, messages } from "./definition.mjs";

validateCategories(categories);

// Optional React components keyed by field ID. Unlisted fields use the default control.
const renderers = {};

export function mount(ctx, React, id, namespace = id) {
  persistent(
    ctx,
    React,
    id,
    categories,
    messages,
    (props) => {
      const key = props.item.sourceId ?? props.item.id;
      if (Object.hasOwn(renderers, key))
        return React.createElement(renderers[key], { ...props, React });
    },
    namespace,
  );
}
