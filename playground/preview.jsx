import React from "react";
import { createRoot } from "react-dom/client";
import { createSample } from "./sample.mjs";

import "./preview.css";
import "./sample.css";
class PreviewError extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error: String(error) };
  }
  render() {
    if (this.state.error)
      return (
        <pre style={{ whiteSpace: "pre-wrap", margin: 16 }} role="alert">
          {this.state.error}
        </pre>
      );
    return this.props.children;
  }
}
// Import inside the error boundary so module initialization errors are visible.
const Custom = React.lazy(() => import("local-example"));
const Sample = createSample(React);
const app = createRoot(document.getElementById("app"));
window.addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "dslyx-preview") return;
  const props = event.data.state;
  document.documentElement.lang = props.locale;
  document.documentElement.style.colorScheme = props.theme;
  app.render(
    <PreviewError key={JSON.stringify([props.example, props.surface, props.scenario])}>
      <React.Suspense fallback={null}>
        {DSLYX_PROJECT && props.example === "custom" ? (
          <Custom {...props} />
        ) : (
          <Sample {...props} source="mock" Custom={props.example === "custom" ? Custom : null} />
        )}
      </React.Suspense>
    </PreviewError>,
  );
});
