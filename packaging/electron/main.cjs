// Supa AI — Electron main process
// Native desktop app window (like ChatGPT / Claude / Antigravity apps).
// Starts the zero-dep HTTP server IN-PROCESS, then opens a native BrowserWindow.
// No browser chrome, no terminal — double-click the exe and the app opens.

const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");

const PORT = 3210;
process.env.PORT = String(PORT);
// Default to LOCAL Ollama for the desktop app (override via ~/.config/supa-ai/config.json or env)
if (!process.env.ENDPOINT_URL) process.env.ENDPOINT_URL = "http://localhost:11434";
if (!process.env.IMAGE_ENDPOINT_URL) process.env.IMAGE_ENDPOINT_URL = "";

// Resolve the bundled server + public assets relative to the app
// (works both in dev: electron packaging/electron/main.cjs  and packaged)
const APP_ROOT = path.resolve(__dirname, "..", "..");
process.chdir(APP_ROOT);

// Load the CJS server bundle (starts nothing by itself — we listen manually)
const { createServer } = require(path.join(APP_ROOT, "dist", "server.cjs"));

let mainWindow = null;
let tray = null;
let server = null;

// Single instance — focus existing window instead of opening a second app
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: "#0d0d0f",
    title: "Supa AI",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL(`http://127.0.0.1:${PORT}/`);

  mainWindow.on("close", (e) => {
    // Minimize to tray instead of quitting
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on("closed", () => { mainWindow = null; });
}

function createTray() {
  // Simple orange dot icon generated at runtime
  const icon = nativeImage.createFromBuffer(
    Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000200000002008060000007447e784" +
      "0000004549444ae426082", "hex"
    )
  );
  const trayIcon = icon.isEmpty()
    ? nativeImage.createEmpty()
    : icon;
  tray = new Tray(trayIcon.isEmpty() ? undefined : trayIcon);
  if (!tray) return;
  tray.setToolTip("Supa AI");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Supa AI", click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow(); } },
    { type: "separator" },
    { label: "Quit", click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  tray.on("click", () => {
    if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow();
  });
}

app.whenReady().then(() => {
  // Start the in-process server
  server = createServer();
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`Supa AI server on http://127.0.0.1:${PORT}`);
    createWindow();
    createTray();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else if (mainWindow) mainWindow.show();
  });
});

app.on("window-all-closed", () => {
  // Keep running in tray on Windows; quit on macOS convention
  if (process.platform !== "darwin") {
    // stay alive (tray)
  } else {
    app.quit();
  }
});

app.on("before-quit", () => {
  app.isQuitting = true;
  if (server) server.close();
});
