import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope/index.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./i18n";
import App from "./App";
import { queryClient } from "./lib/queryClient";
import { prefetchDisruptions } from "./hooks/useDisruptions";
import { saveDayDataOnFirstInstall } from "./lib/saveForOffline";

// Started with the app, alongside the map code and data.
void prefetchDisruptions(queryClient);
saveDayDataOnFirstInstall(queryClient);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
