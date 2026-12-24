import React from "react";
import ReactDOM from "react-dom/client";
import { ThemeProvider } from "next-themes";
import App from "./App";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { installViewportZoomLock } from "@/lib/viewportZoomLock";
import { applyEinkMode } from "@/lib/appTheme";
import { readCachedReadingSettings } from "@/lib/settingsCache";
import "./index.css";

installViewportZoomLock(document);
applyEinkMode(Boolean(readCachedReadingSettings().einkMode));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <TooltipProvider delayDuration={300}>
        <App />
        <Toaster />
      </TooltipProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
