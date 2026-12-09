/* @refresh reload */
// Inter ships with the app (the CSP blocks font CDNs), so every platform gets the same type.
import "@fontsource-variable/inter/wght.css";
import { render } from "solid-js/web";
import App from "./App";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element #root not found");
}

render(() => <App />, root);
