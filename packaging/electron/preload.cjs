// Electron preload — exposes safe native APIs to the renderer (contextBridge)
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("supaAI", {
  // Native folder picker — returns selected directory path or null
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
  // App info
  platform: process.platform,
  version: "2.0.0",
});
