import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

const Admin = lazy(() => import("./reise/Admin.jsx"));
const GuestTrip = lazy(() => import("./reise/GuestTrip.jsx"));
const MbotAdmin = lazy(() => import("./mbot/MbotAdmin.jsx"));

const match = window.location.pathname.replace(/\/+$/, "").match(/^\/reise(?:\/([^/]+))?$/);
const path = window.location.pathname.replace(/\/+$/, "");
let page = <App />;
if (path === "/admin") {
  page = <MbotAdmin />;
} else if (match) {
  page = match[1] ? <GuestTrip code={decodeURIComponent(match[1]).toLowerCase()} /> : <Admin />;
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Suspense fallback={null}>{page}</Suspense>
  </StrictMode>
);
