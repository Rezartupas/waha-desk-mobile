import "@fontsource-variable/plus-jakarta-sans";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";

import { render } from "solid-js/web";
import { App } from "./App";

const root = document.getElementById("root");
if (root) {
  render(() => <App />, root);
}
