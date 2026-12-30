import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DashboardApp } from "./DashboardApp";
import "./dashboard.css";
import "./unify-dashboard.css";
import "./edge-states-dashboard.css";
import "./dashboard-v3.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DashboardApp />
  </StrictMode>,
);
