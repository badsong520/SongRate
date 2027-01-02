import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@radix-ui/themes/styles.css";
import { DashboardApp } from "./DashboardApp";
import "./dashboard.css";
import "./unify-dashboard.css";
import "./edge-states-dashboard.css";
import "./dashboard-v8.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DashboardApp />
  </StrictMode>,
);
