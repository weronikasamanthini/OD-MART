const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

const EXPECTED_APP_ID = 'com.odmart.pos.offline';
const MAX_PATCH_FILES = 500;
const MAX_PATCH_BYTES = 60 * 1024 * 1024; // 60 MB safety cap

// Single instance lock so only one POS window runs at a time on PC
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;

function getBuiltInDir() {
  return path.join(__dirname, '..', 'dist-offline');
}

function getPatchDir() {
  return path.join(app.getPath('userData'), 'offline-patch');
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function compareVersions(a, b) {
  const parse = (v) =>
    String(v || '0')
      .replace(/[^0-9.]/g, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function getBuiltInVersion() {
  const meta = readJsonSafe(path.join(getBuiltInDir(), 'patch-meta.json'));
  if (meta && meta.version) return String(meta.version);
  return app.getVersion() || '0.0.0';
}

function getPatchStatus() {
  const builtInVersion = getBuiltInVersion();
  const patchDir = getPatchDir();
  const patchIndex = path.join(patchDir, 'index.html');
  if (!fs.existsSync(patchIndex)) {
    return {
      active: false,
      version: builtInVersion,
      builtInVersion,
      installedAt: '',
    };
  }
  const patchMeta = readJsonSafe(path.join(patchDir, 'patch-meta.json'));
  const patchInfo = readJsonSafe(path.join(patchDir, 'patch-info.json'));
  const version = (patchInfo && patchInfo.version) || (patchMeta && patchMeta.version) || builtInVersion;
  return {
    active: true,
    version: String(version),
    builtInVersion,
    installedAt: (patchInfo && patchInfo.installedAt) || '',
  };
}

function resolveStartHtml() {
  const builtInIndex = path.join(getBuiltInDir(), 'index.html');
  const patchDir = getPatchDir();
  const patchIndex = path.join(patchDir, 'index.html');

  if (!fs.existsSync(patchIndex)) {
    return builtInIndex;
  }

  // If a newer full EXE was installed later, automatically drop the older patch
  const builtInVersion = getBuiltInVersion();
  const patchMeta = readJsonSafe(path.join(patchDir, 'patch-meta.json'));
  const patchInfo = readJsonSafe(path.join(patchDir, 'patch-info.json'));
  const patchVersion = (patchInfo && patchInfo.version) || (patchMeta && patchMeta.version) || '0.0.0';

  if (compareVersions(builtInVersion, patchVersion) > 0) {
    try {
      fs.rmSync(patchDir, { recursive: true, force: true });
    } catch {}
    return builtInIndex;
  }

  return patchIndex;
}

function runExecFile(cmd, args, envExtra) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        windowsHide: true,
        timeout: 60000,
        env: envExtra ? { ...process.env, ...envExtra } : process.env,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error((stderr || error.message || 'Extract failed').trim()));
          return;
        }
        resolve(stdout);
      }
    );
  });
}

async function extractZipToDir(zipPath, destDir) {
  if (process.platform === 'win32') {
    // Prefer built-in tar.exe (Windows 10/11), fallback to PowerShell Expand-Archive
    try {
      await runExecFile('tar.exe', ['-xf', zipPath, '-C', destDir]);
      return;
    } catch {
      await runExecFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Expand-Archive -LiteralPath $env:ODMART_PATCH_ZIP -DestinationPath $env:ODMART_PATCH_DEST -Force',
        ],
        { ODMART_PATCH_ZIP: zipPath, ODMART_PATCH_DEST: destDir }
      );
      return;
    }
  }
  await runExecFile('unzip', ['-o', zipPath, '-d', destDir]);
}

function validateExtractedTree(rootDir) {
  const realRoot = fs.realpathSync(rootDir);
  let fileCount = 0;
  let totalBytes = 0;

  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error('UNSAFE_LINK');
      }
      const realPath = fs.realpathSync(fullPath);
      if (!realPath.startsWith(realRoot + path.sep) && realPath !== realRoot) {
        throw new Error('PATH_TRAVERSAL');
      }
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        fileCount += 1;
        if (fileCount > MAX_PATCH_FILES) {
          throw new Error('TOO_MANY_FILES');
        }
        const stat = fs.statSync(fullPath);
        totalBytes += stat.size;
        if (totalBytes > MAX_PATCH_BYTES) {
          throw new Error('PATCH_TOO_LARGE');
        }
      }
    }
  };

  walk(rootDir);
}

function resolvePayloadRoot(extractDir) {
  const directIndex = path.join(extractDir, 'index.html');
  if (fs.existsSync(directIndex)) return extractDir;

  const entries = fs
    .readdirSync(extractDir, { withFileTypes: true })
    .filter((e) => e.name !== '__MACOSX');
  if (entries.length === 1 && entries[0].isDirectory()) {
    const nested = path.join(extractDir, entries[0].name);
    if (fs.existsSync(path.join(nested, 'index.html'))) {
      return nested;
    }
  }
  return null;
}

async function applyPatchFromZip(zipPath) {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'odmart-patch-'));
  const patchDir = getPatchDir();
  const backupDir = patchDir + '.bak';

  try {
    await extractZipToDir(zipPath, tmpBase);
    validateExtractedTree(tmpBase);

    const payloadRoot = resolvePayloadRoot(tmpBase);
    if (!payloadRoot) {
      return { success: false, message: 'INVALID_PATCH_NO_INDEX' };
    }

    const htmlContent = fs.readFileSync(path.join(payloadRoot, 'index.html'), 'utf8');
    if (!htmlContent.includes('root') || !htmlContent.includes('<script')) {
      return { success: false, message: 'INVALID_PATCH_HTML' };
    }

    const meta = readJsonSafe(path.join(payloadRoot, 'patch-meta.json'));
    if (meta && meta.appId && meta.appId !== EXPECTED_APP_ID) {
      return { success: false, message: 'WRONG_APP_PATCH' };
    }

    const version = (meta && meta.version) ? String(meta.version) : 'patched';
    const installedAt = new Date().toISOString();

    const stagingDir = patchDir + '.staging';
    fs.rmSync(stagingDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(patchDir), { recursive: true });
    fs.cpSync(payloadRoot, stagingDir, { recursive: true });
    fs.writeFileSync(
      path.join(stagingDir, 'patch-info.json'),
      JSON.stringify({ version, installedAt }, null, 2) + '\n',
      'utf8'
    );

    // Atomic-style directory swap with rollback safety
    fs.rmSync(backupDir, { recursive: true, force: true });
    const hadOld = fs.existsSync(patchDir);
    if (hadOld) {
      fs.renameSync(patchDir, backupDir);
    }
    try {
      fs.renameSync(stagingDir, patchDir);
      fs.rmSync(backupDir, { recursive: true, force: true });
    } catch (swapErr) {
      if (hadOld && fs.existsSync(backupDir) && !fs.existsSync(patchDir)) {
        fs.renameSync(backupDir, patchDir);
      }
      throw swapErr;
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(path.join(patchDir, 'index.html'));
        }
      }, 450);
    }

    return {
      success: true,
      version,
      installedAt,
      message: `PATCH_APPLIED:${version}`,
    };
  } catch (err) {
    return {
      success: false,
      message: (err && err.message) || 'PATCH_FAILED',
    };
  } finally {
    try {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    } catch {}
  }
}

function registerPatchIpc() {
  ipcMain.handle('odmart-patch:get-status', async () => {
    return getPatchStatus();
  });

  ipcMain.handle('odmart-patch:pick-and-apply', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { success: false, message: 'NO_WINDOW' };
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'OD MART POS Offline Patch (.zip) තෝරන්න',
      properties: ['openFile'],
      filters: [{ name: 'Patch ZIP (*.zip)', extensions: ['zip'] }],
    });
    if (result.canceled || !result.filePaths || !result.filePaths[0]) {
      return { success: false, cancelled: true, message: 'CANCELLED' };
    }
    return await applyPatchFromZip(result.filePaths[0]);
  });

  ipcMain.handle('odmart-patch:reset', async () => {
    try {
      const patchDir = getPatchDir();
      if (fs.existsSync(patchDir)) {
        fs.rmSync(patchDir, { recursive: true, force: true });
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadFile(path.join(getBuiltInDir(), 'index.html'));
          }
        }, 350);
      }
      return { success: true, version: getBuiltInVersion() };
    } catch (err) {
      return { success: false, message: (err && err.message) || 'RESET_FAILED' };
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    title: 'OD MART POS (Offline)',
    icon: path.join(__dirname, '..', 'public', 'pwa-512x512.png'),
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      // Keep localStorage / IndexedDB permanently across app restarts and patch updates
      partition: 'persist:odmart-pos-offline',
    },
  });

  // Load patched bundle if installed and newer/equal, otherwise built-in offline bundle
  const startHtml = resolveStartHtml();
  mainWindow.loadFile(startHtml);

  // Prevent accidental navigation away from the local POS app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  registerPatchIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
