import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

// The React entry mounts into the same `#app` element the Preact build uses, so
// the shared stylesheet's full-height shell rules apply unchanged.
createRoot(document.getElementById("app")).render(<App />);
