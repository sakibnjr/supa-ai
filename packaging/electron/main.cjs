// Supa AI — Electron main process
// Native desktop app window (like ChatGPT / Claude / Antigravity apps).
// Starts the zero-dep HTTP server IN-PROCESS, then opens a native BrowserWindow.
// No browser chrome, no terminal — double-click the exe and the app opens.

const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog } = require("electron");
const path = require("path");
const fs = require("fs");

const PORT = 3210;
process.env.PORT = String(PORT);
// Default to LOCAL Ollama for the desktop app (override via ~/.config/supa-ai/config.json or env)
if (!process.env.ENDPOINT_URL) process.env.ENDPOINT_URL = "http://localhost:11434";
if (!process.env.IMAGE_ENDPOINT_URL) process.env.IMAGE_ENDPOINT_URL = "";

app.setName("Supa AI");
app.setAboutPanelOptions({
  applicationName: "Supa AI",
  applicationVersion: "2.0.0",
  copyright: "Copyright © 2026 Md Najmus Sakib Nahid",
  credits: "Built by Md Najmus Sakib Nahid",
});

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
    icon: path.join(APP_ROOT, "packaging", "electron", "icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: path.join(APP_ROOT, "packaging", "electron", "preload.cjs"),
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
  try {
    const iconPath = path.join(APP_ROOT, "packaging", "electron", "icon.png");
    const icon = fs.existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath)
      : nativeImage.createEmpty();
    if (icon.isEmpty()) return; // no tray icon available — skip tray, app still works
    tray = new Tray(icon);
    tray.setToolTip("Supa AI");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open Supa AI", click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow(); } },
      { type: "separator" },
      { label: "Quit", click: () => { app.isQuitting = true; app.quit(); } },
    ]));
    tray.on("click", () => {
      if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow();
    });
  } catch (e) {
    console.warn("Tray unavailable:", e.message);
  }
}

app.whenReady().then(() => {
  // Native folder picker for the renderer (Add project)
  ipcMain.handle("pick-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Choose a project folder",
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : result.filePaths[0];
  });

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
