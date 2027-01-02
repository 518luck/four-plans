import { Toaster } from "@/components/ui/toast";
import React from "react";
import ReactDOM from "react-dom/client";
import { MotionConfig } from "motion/react";
import App from "./App";
import RootErrorBoundary from "./RootErrorBoundary";
import { installClientLogReporter } from "./clientLogs";
import { installGlobalErrorHandlers } from "./globalErrors";
import "./frosted-dark.css";
import "./styles.css";
import "./frosted-workspace.css";
import "./theme-palettes.css";

if (import.meta.env.PROD) installClientLogReporter();
installGlobalErrorHandlers();

// Reuse the root when Vite replaces the entry module during local previews.
const appRoot =
  import.meta.hot?.data.appRoot ??
  ReactDOM.createRoot(document.getElementById("root")!);
if (import.meta.hot) import.meta.hot.data.appRoot = appRoot;

appRoot.render(
  <React.StrictMode>
    <RootErrorBoundary>
      <MotionConfig
        reducedMotion="user"
        transition={{ type: "spring", stiffness: 320, damping: 32, mass: 0.9 }}
      >
        <Toaster limit={1}>
          <App />
        </Toaster>
      </MotionConfig>
    </RootErrorBoundary>
  </React.StrictMode>,
);
