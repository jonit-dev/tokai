/* @refresh reload */
// Inter ships with the app (the CSP blocks font CDNs), so every platform gets the same type.
import "@fontsource-variable/inter/wght.css";
import { render } from "solid-js/web";
import App from "./App";
import TrayTip from "./components/TrayTip";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element #root not found");
}

// The tray hover card is its own small window (Windows, macOS).
const tip = new URLSearchParams(window.location.search).get("view") === "tip";
render(() => (tip ? <TrayTip /> : <App />), root);
