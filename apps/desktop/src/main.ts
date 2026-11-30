import { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PetMode } from './pet-api.js';

const appDirectory = dirname(fileURLToPath(import.meta.url));
let pet: BrowserWindow | null = null;
let tray: Tray | null = null;
let mode: PetMode = 'park';
let quitting = false;

function menu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: pet?.isVisible() ? 'Hide Joy Ride' : 'Show Joy Ride',
        click: () => (pet?.isVisible() ? hidePet() : showPet()),
      },
      { type: 'separator' },
      { label: 'Park', type: 'radio', checked: mode === 'park', click: () => setMode('park') },
      { label: 'Drive', type: 'radio', checked: mode === 'drive', click: () => setMode('drive') },
      { label: 'Settings…', click: openSettings },
      { type: 'separator' },
      {
        label: 'Quit Joy Ride',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function setMode(next: PetMode) {
  mode = next;
  if (pet) {
    if (!pet.isVisible()) showPet();
    pet.setIgnoreMouseEvents(next === 'park', { forward: true });
    if (next === 'drive') pet.focus();
    else pet.blur();
  }
  menu();
}

function hidePet() {
  mode = 'park';
  pet?.setIgnoreMouseEvents(true, { forward: true });
  pet?.hide();
  menu();
}

function showPet() {
  pet?.showInactive();
  pet?.webContents.send('pet:show');
  menu();
}

function openSettings() {
  setMode('drive');
  pet?.webContents.send('pet:configure');
}

function createPet() {
  const bounds = screen.getPrimaryDisplay().bounds;
  pet = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: join(appDirectory, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  pet.setMenuBarVisibility(false);
  pet.setIgnoreMouseEvents(true, { forward: true });
  pet.on('blur', () => {
    if (mode === 'drive') setMode('park');
  });
  pet.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      hidePet();
    }
  });
  pet.once('ready-to-show', showPet);
  void pet.loadFile(join(appDirectory, '../renderer/index.html'));
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.hide();
  createPet();
  const icon = nativeImage.createFromPath(join(app.getAppPath(), 'assets/tray.png'));
  tray = new Tray(icon);
  tray.setToolTip('Joy Ride');
  menu();
  ipcMain.on('pet:hide', hidePet);
  screen.on('display-metrics-changed', () => pet?.setBounds(screen.getPrimaryDisplay().bounds));
  screen.on('display-removed', () => pet?.setBounds(screen.getPrimaryDisplay().bounds));
});

app.on('window-all-closed', () => {
  // The tray owns the application's lifetime.
});
