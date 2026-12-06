import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

// The entry mounts into `#app`, the element the shared stylesheet's full-height
// shell rules target.
createRoot(document.getElementById("app")).render(<App />);
