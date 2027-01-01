package com.odmart.pos.offline;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class MainActivity extends BridgeActivity {
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int REQ_BT_PERMISSIONS = 4805;
    private static final int REQ_PICK_PATCH_ZIP = 4806;

    private static final String EXPECTED_APP_ID = "com.odmart.pos.offline";
    private static final String CAP_PREFS_NAME = "CapWebViewSettings";
    private static final String CAP_SERVER_BASE_PATH_KEY = "serverBasePath";
    private static final int MAX_PATCH_FILES = 500;
    private static final long MAX_PATCH_BYTES = 60L * 1024L * 1024L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        cleanupStalePatchBeforeBridgeStart();
        super.onCreate(savedInstanceState);
        attachNativeBridges();
        applyActivePatchIfNeeded();
    }

    @Override
    public void onStart() {
        super.onStart();
        attachNativeBridges();
    }

    private void attachNativeBridges() {
        try {
            if (getBridge() != null) {
                WebView webView = getBridge().getWebView();
                if (webView != null) {
                    webView.addJavascriptInterface(new NativeBluetoothBridge(this), "ODMartNativeBluetooth");
                    webView.addJavascriptInterface(new NativePatchBridge(this), "ODMartOfflinePatch");
                }
            }
        } catch (Exception ignored) {
        }
    }

    private File getPatchDir() {
        return new File(getFilesDir(), "offline-patch");
    }

    private void cleanupStalePatchBeforeBridgeStart() {
        try {
            File patchDir = getPatchDir();
            File patchIndex = new File(patchDir, "index.html");
            SharedPreferences prefs = getSharedPreferences(CAP_PREFS_NAME, MODE_PRIVATE);
            if (!patchIndex.exists()) {
                if (prefs.contains(CAP_SERVER_BASE_PATH_KEY)) {
                    prefs.edit().remove(CAP_SERVER_BASE_PATH_KEY).apply();
                }
                return;
            }
            String builtInVer = getBuiltInVersion();
            String patchVer = getInstalledPatchVersion();
            if (compareVersions(builtInVer, patchVer) > 0) {
                deleteRecursively(patchDir);
                prefs.edit().remove(CAP_SERVER_BASE_PATH_KEY).apply();
            }
        } catch (Exception ignored) {
        }
    }

    private void applyActivePatchIfNeeded() {
        try {
            File patchDir = getPatchDir();
            File patchIndex = new File(patchDir, "index.html");
            if (!patchIndex.exists() || getBridge() == null) return;
            SharedPreferences prefs = getSharedPreferences(CAP_PREFS_NAME, MODE_PRIVATE);
            String currentBase = prefs.getString(CAP_SERVER_BASE_PATH_KEY, "");
            if (!patchDir.getAbsolutePath().equals(currentBase)) {
                prefs.edit().putString(CAP_SERVER_BASE_PATH_KEY, patchDir.getAbsolutePath()).apply();
                getBridge().setServerBasePath(patchDir.getAbsolutePath());
            }
        } catch (Exception ignored) {
        }
    }

    private String readAssetText(String assetPath) {
        try (InputStream is = getAssets().open(assetPath)) {
            return readStreamUtf8(is);
        } catch (Exception e) {
            return "";
        }
    }

    private static String readFileUtf8(File file) {
        try (InputStream is = new FileInputStream(file)) {
            return readStreamUtf8(is);
        } catch (Exception e) {
            return "";
        }
    }

    private static String readStreamUtf8(InputStream is) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = is.read(buf)) != -1) {
            baos.write(buf, 0, n);
        }
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void writeFileUtf8(File file, String content) throws Exception {
        try (FileOutputStream fos = new FileOutputStream(file)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.flush();
        }
    }

    private String getBuiltInVersion() {
        try {
            String raw = readAssetText("public/patch-meta.json");
            if (raw != null && !raw.isEmpty()) {
                JSONObject obj = new JSONObject(raw);
                String v = obj.optString("version", "");
                if (!v.isEmpty()) return v;
            }
        } catch (Exception ignored) {
        }
        try {
            String pkgVer = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            if (pkgVer != null && !pkgVer.isEmpty()) return pkgVer;
        } catch (Exception ignored) {
        }
        return "0.0.0";
    }

    private String getInstalledPatchVersion() {
        File patchDir = getPatchDir();
        try {
            File info = new File(patchDir, "patch-info.json");
            if (info.exists()) {
                JSONObject obj = new JSONObject(readFileUtf8(info));
                String v = obj.optString("version", "");
                if (!v.isEmpty()) return v;
            }
        } catch (Exception ignored) {
        }
        try {
            File meta = new File(patchDir, "patch-meta.json");
            if (meta.exists()) {
                JSONObject obj = new JSONObject(readFileUtf8(meta));
                String v = obj.optString("version", "");
                if (!v.isEmpty()) return v;
            }
        } catch (Exception ignored) {
        }
        return "0.0.0";
    }

    private static int compareVersions(String a, String b) {
        int[] pa = parseVersionParts(a);
        int[] pb = parseVersionParts(b);
        int len = Math.max(pa.length, pb.length);
        for (int i = 0; i < len; i++) {
            int x = i < pa.length ? pa[i] : 0;
            int y = i < pb.length ? pb[i] : 0;
            if (x > y) return 1;
            if (x < y) return -1;
        }
        return 0;
    }

    private static int[] parseVersionParts(String v) {
        if (v == null) return new int[]{0};
        String cleaned = v.replaceAll("[^0-9.]", "");
        if (cleaned.isEmpty()) return new int[]{0};
        String[] split = cleaned.split("\\.");
        int[] out = new int[split.length];
        for (int i = 0; i < split.length; i++) {
            try {
                out[i] = Integer.parseInt(split[i]);
            } catch (Exception e) {
                out[i] = 0;
            }
        }
        return out;
    }

    private static void deleteRecursively(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
    }

    private static void copyDirectory(File src, File dst) throws Exception {
        if (!dst.exists() && !dst.mkdirs()) {
            throw new Exception("MKDIR_FAILED");
        }
        File[] children = src.listFiles();
        if (children == null) return;
        byte[] buf = new byte[8192];
        for (File child : children) {
            File out = new File(dst, child.getName());
            if (child.isDirectory()) {
                copyDirectory(child, out);
            } else {
                try (InputStream is = new FileInputStream(child);
                     OutputStream os = new FileOutputStream(out)) {
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        os.write(buf, 0, n);
                    }
                    os.flush();
                }
            }
        }
    }

    private static File resolvePayloadRoot(File extractDir) {
        if (new File(extractDir, "index.html").exists()) return extractDir;
        File[] list = extractDir.listFiles();
        if (list == null) return null;
        List<File> filtered = new ArrayList<>();
        for (File f : list) {
            if (!"__MACOSX".equals(f.getName())) {
                filtered.add(f);
            }
        }
        if (filtered.size() == 1 && filtered.get(0).isDirectory()) {
            File nested = filtered.get(0);
            if (new File(nested, "index.html").exists()) {
                return nested;
            }
        }
        return null;
    }

    private void emitPatchEventToWeb(JSONObject payload) {
        final String js = "window.dispatchEvent(new CustomEvent('odmart_patch_result',{detail:" + payload.toString() + "}));";
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(js, null);
                }
            } catch (Exception ignored) {
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_PICK_PATCH_ZIP) {
            if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("success", false);
                    obj.put("cancelled", true);
                    obj.put("message", "CANCELLED");
                    emitPatchEventToWeb(obj);
                } catch (Exception ignored) {
                }
                return;
            }
            final Uri zipUri = data.getData();
            new Thread(() -> installPatchFromUri(zipUri)).start();
        }
    }

    private void installPatchFromUri(Uri zipUri) {
        File tmpDir = new File(getCacheDir(), "odmart-patch-tmp-" + System.currentTimeMillis());
        File stagingDir = new File(getFilesDir(), "offline-patch-staging");
        File patchDir = getPatchDir();
        File backupDir = new File(getFilesDir(), "offline-patch-bak");
        JSONObject result = new JSONObject();

        try {
            if (!tmpDir.mkdirs()) {
                throw new Exception("TMP_DIR_FAILED");
            }
            String tmpCanonical = tmpDir.getCanonicalPath() + File.separator;

            int fileCount = 0;
            long totalBytes = 0;
            byte[] buffer = new byte[8192];

            try (InputStream raw = getContentResolver().openInputStream(zipUri)) {
                if (raw == null) throw new Exception("OPEN_ZIP_FAILED");
                try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(raw))) {
                    ZipEntry entry;
                    while ((entry = zis.getNextEntry()) != null) {
                        String entryName = entry.getName();
                        if (entryName == null || entryName.isEmpty() || entryName.startsWith("__MACOSX/")) {
                            zis.closeEntry();
                            continue;
                        }
                        File outFile = new File(tmpDir, entryName);
                        String outCanonical = outFile.getCanonicalPath();
                        if (!outCanonical.startsWith(tmpCanonical)) {
                            throw new Exception("PATH_TRAVERSAL");
                        }
                        if (entry.isDirectory()) {
                            //noinspection ResultOfMethodCallIgnored
                            outFile.mkdirs();
                        } else {
                            fileCount++;
                            if (fileCount > MAX_PATCH_FILES) {
                                throw new Exception("TOO_MANY_FILES");
                            }
                            File parent = outFile.getParentFile();
                            if (parent != null && !parent.exists()) {
                                //noinspection ResultOfMethodCallIgnored
                                parent.mkdirs();
                            }
                            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                                int len;
                                while ((len = zis.read(buffer)) != -1) {
                                    totalBytes += len;
                                    if (totalBytes > MAX_PATCH_BYTES) {
                                        throw new Exception("PATCH_TOO_LARGE");
                                    }
                                    fos.write(buffer, 0, len);
                                }
                                fos.flush();
                            }
                        }
                        zis.closeEntry();
                    }
                }
            }

            File payloadRoot = resolvePayloadRoot(tmpDir);
            if (payloadRoot == null) {
                throw new Exception("INVALID_PATCH_NO_INDEX");
            }

            String html = readFileUtf8(new File(payloadRoot, "index.html"));
            if (!html.contains("root") || !html.contains("<script")) {
                throw new Exception("INVALID_PATCH_HTML");
            }

            String version = "patched";
            File metaFile = new File(payloadRoot, "patch-meta.json");
            if (metaFile.exists()) {
                JSONObject meta = new JSONObject(readFileUtf8(metaFile));
                String appId = meta.optString("appId", "");
                if (!appId.isEmpty() && !EXPECTED_APP_ID.equals(appId)) {
                    throw new Exception("WRONG_APP_PATCH");
                }
                String v = meta.optString("version", "");
                if (!v.isEmpty()) version = v;
            }

            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            String installedAt = iso.format(new Date());

            deleteRecursively(stagingDir);
            copyDirectory(payloadRoot, stagingDir);

            JSONObject info = new JSONObject();
            info.put("version", version);
            info.put("installedAt", installedAt);
            writeFileUtf8(new File(stagingDir, "patch-info.json"), info.toString(2) + "\n");

            deleteRecursively(backupDir);
            boolean hadOld = patchDir.exists();
            if (hadOld && !patchDir.renameTo(backupDir)) {
                deleteRecursively(patchDir);
                hadOld = false;
            }
            if (!stagingDir.renameTo(patchDir)) {
                if (hadOld && backupDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    backupDir.renameTo(patchDir);
                }
                throw new Exception("SWAP_FAILED");
            }
            deleteRecursively(backupDir);

            SharedPreferences prefs = getSharedPreferences(CAP_PREFS_NAME, MODE_PRIVATE);
            prefs.edit().putString(CAP_SERVER_BASE_PATH_KEY, patchDir.getAbsolutePath()).apply();

            result.put("success", true);
            result.put("version", version);
            result.put("installedAt", installedAt);
            result.put("message", "PATCH_APPLIED:" + version);
            emitPatchEventToWeb(result);

            final String nextPath = patchDir.getAbsolutePath();
            runOnUiThread(() -> {
                try {
                    if (getBridge() != null) {
                        getBridge().setServerBasePath(nextPath);
                    }
                } catch (Exception ignored) {
                }
            });
        } catch (Exception e) {
            try {
                result.put("success", false);
                result.put("message", e.getMessage() != null ? e.getMessage() : "PATCH_FAILED");
                emitPatchEventToWeb(result);
            } catch (Exception ignored) {
            }
        } finally {
            deleteRecursively(tmpDir);
            deleteRecursively(stagingDir);
        }
    }

    public class NativePatchBridge {
        private final Context context;

        NativePatchBridge(Context context) {
            this.context = context;
        }

        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public String getPlatform() {
            return "android";
        }

        @JavascriptInterface
        public String getStatus() {
            try {
                File patchDir = getPatchDir();
                File patchIndex = new File(patchDir, "index.html");
                String builtInVersion = getBuiltInVersion();
                JSONObject obj = new JSONObject();
                obj.put("builtInVersion", builtInVersion);
                if (!patchIndex.exists()) {
                    obj.put("active", false);
                    obj.put("version", builtInVersion);
                    obj.put("installedAt", "");
                } else {
                    String ver = getInstalledPatchVersion();
                    String installedAt = "";
                    File infoFile = new File(patchDir, "patch-info.json");
                    if (infoFile.exists()) {
                        JSONObject info = new JSONObject(readFileUtf8(infoFile));
                        installedAt = info.optString("installedAt", "");
                    }
                    obj.put("active", true);
                    obj.put("version", "0.0.0".equals(ver) ? builtInVersion : ver);
                    obj.put("installedAt", installedAt);
                }
                return obj.toString();
            } catch (Exception e) {
                return "{\"active\":false,\"version\":\"0.0.0\",\"builtInVersion\":\"0.0.0\",\"installedAt\":\"\"}";
            }
        }

        @JavascriptInterface
        public String pickAndApplyPatch() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "application/zip",
                            "application/x-zip-compressed",
                            "application/octet-stream"
                    });
                    startActivityForResult(intent, REQ_PICK_PATCH_ZIP);
                } catch (Exception e) {
                    try {
                        JSONObject err = new JSONObject();
                        err.put("success", false);
                        err.put("message", e.getMessage() != null ? e.getMessage() : "PICKER_FAILED");
                        emitPatchEventToWeb(err);
                    } catch (Exception ignored) {
                    }
                }
            });
            return "{\"pending\":true}";
        }

        @JavascriptInterface
        public String resetPatch() {
            try {
                File patchDir = getPatchDir();
                deleteRecursively(patchDir);
                SharedPreferences prefs = getSharedPreferences(CAP_PREFS_NAME, MODE_PRIVATE);
                prefs.edit().remove(CAP_SERVER_BASE_PATH_KEY).apply();
                final String builtInVer = getBuiltInVersion();
                runOnUiThread(() -> {
                    try {
                        if (getBridge() != null && getBridge().getLocalServer() != null) {
                            getBridge().getLocalServer().hostAssets("public");
                            getBridge().getWebView().loadUrl(getBridge().getServerUrl());
                        } else {
                            recreate();
                        }
                    } catch (Exception ignored) {
                        recreate();
                    }
                });
                JSONObject res = new JSONObject();
                res.put("success", true);
                res.put("version", builtInVer);
                return res.toString();
            } catch (Exception e) {
                return safeJsonResult(false, e.getMessage() != null ? e.getMessage() : "RESET_FAILED");
            }
        }
    }

    private BluetoothAdapter resolveAdapter() {
        try {
            BluetoothManager manager = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
            if (manager != null && manager.getAdapter() != null) {
                return manager.getAdapter();
            }
        } catch (Exception ignored) {
        }
        try {
            return BluetoothAdapter.getDefaultAdapter();
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean hasBtPermissions() {
        if (Build.VERSION.SDK_INT >= 31) {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private void requestBtPermissionsInternal() {
        if (Build.VERSION.SDK_INT >= 31) {
            List<String> needed = new ArrayList<>();
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_CONNECT);
            }
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_SCAN);
            }
            if (!needed.isEmpty()) {
                runOnUiThread(() -> ActivityCompat.requestPermissions(
                        MainActivity.this,
                        needed.toArray(new String[0]),
                        REQ_BT_PERMISSIONS
                ));
            }
        }
    }

    private static int printerScore(String name) {
        if (name == null) return 0;
        String n = name.toLowerCase();
        if (n.contains("5805") || n.contains("dd5805")) return 100;
        if (n.contains("58mm") || n.contains("thermal") || n.contains("printer")) return 80;
        if (n.contains("rpp") || n.contains("mpt") || n.contains("mtp") || n.contains("pt-") || n.contains("pos") || n.contains("zj-") || n.contains("xp-") || n.contains("bt-")) return 60;
        return 0;
    }

    private static String safeJsonResult(boolean success, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("success", success);
            obj.put("message", message == null ? "" : message);
            return obj.toString();
        } catch (Exception e) {
            return "{\"success\":false,\"message\":\"JSON error\"}";
        }
    }

    public class NativeBluetoothBridge {
        private final Context context;

        NativeBluetoothBridge(Context context) {
            this.context = context;
        }

        @JavascriptInterface
        public boolean isAvailable() {
            return resolveAdapter() != null;
        }

        @JavascriptInterface
        public boolean isBluetoothEnabled() {
            try {
                BluetoothAdapter adapter = resolveAdapter();
                return adapter != null && adapter.isEnabled();
            } catch (SecurityException e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean hasPermission() {
            return hasBtPermissions();
        }

        @JavascriptInterface
        public void requestPermission() {
            requestBtPermissionsInternal();
        }

        @JavascriptInterface
        public String getPairedDevices() {
            JSONArray out = new JSONArray();
            try {
                BluetoothAdapter adapter = resolveAdapter();
                if (adapter == null || !hasBtPermissions()) {
                    return out.toString();
                }
                Set<BluetoothDevice> bonded = adapter.getBondedDevices();
                if (bonded == null || bonded.isEmpty()) {
                    return out.toString();
                }
                List<BluetoothDevice> sorted = new ArrayList<>(bonded);
                Collections.sort(sorted, new Comparator<BluetoothDevice>() {
                    @Override
                    public int compare(BluetoothDevice a, BluetoothDevice b) {
                        String na = "";
                        String nb = "";
                        try { na = a.getName() == null ? "" : a.getName(); } catch (Exception ignored) {}
                        try { nb = b.getName() == null ? "" : b.getName(); } catch (Exception ignored) {}
                        int sa = printerScore(na);
                        int sb = printerScore(nb);
                        if (sa != sb) return sb - sa;
                        return na.compareToIgnoreCase(nb);
                    }
                });
                for (BluetoothDevice device : sorted) {
                    JSONObject item = new JSONObject();
                    String name = "";
                    try { name = device.getName(); } catch (Exception ignored) {}
                    item.put("name", (name == null || name.trim().isEmpty()) ? device.getAddress() : name.trim());
                    item.put("address", device.getAddress());
                    item.put("isPrinterLikely", printerScore(name) > 0);
                    out.put(item);
                }
            } catch (Exception ignored) {
            }
            return out.toString();
        }

        @JavascriptInterface
        public String printBase64(String address, String base64Data) {
            if (address == null || address.trim().isEmpty()) {
                return safeJsonResult(false, "NO_ADDRESS");
            }
            if (!hasBtPermissions()) {
                requestBtPermissionsInternal();
                return safeJsonResult(false, "NO_PERMISSION");
            }
            BluetoothAdapter adapter = resolveAdapter();
            if (adapter == null) {
                return safeJsonResult(false, "NO_ADAPTER");
            }
            try {
                if (!adapter.isEnabled()) {
                    return safeJsonResult(false, "BT_DISABLED");
                }
            } catch (SecurityException e) {
                requestBtPermissionsInternal();
                return safeJsonResult(false, "NO_PERMISSION");
            }

            byte[] data;
            try {
                data = Base64.decode(base64Data, Base64.DEFAULT);
            } catch (Exception e) {
                return safeJsonResult(false, "BAD_DATA");
            }
            if (data == null || data.length == 0) {
                return safeJsonResult(false, "EMPTY_DATA");
            }

            BluetoothDevice device;
            try {
                device = adapter.getRemoteDevice(address.trim());
            } catch (Exception e) {
                return safeJsonResult(false, "INVALID_ADDRESS");
            }

            try {
                if (adapter.isDiscovering()) {
                    adapter.cancelDiscovery();
                }
            } catch (Exception ignored) {
            }

            BluetoothSocket socket = null;
            OutputStream stream = null;
            String lastError = "CONNECT_FAILED";

            // 1. Standard SPP RFCOMM socket
            try {
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            } catch (Exception e1) {
                lastError = e1.getMessage() != null ? e1.getMessage() : "SPP connect failed";
                try { if (socket != null) socket.close(); } catch (Exception ignored) {}
                socket = null;

                // 2. Insecure SPP RFCOMM fallback (helps many DD5805 / 5805DD firmwares)
                try {
                    socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                    socket.connect();
                } catch (Exception e2) {
                    lastError = e2.getMessage() != null ? e2.getMessage() : lastError;
                    try { if (socket != null) socket.close(); } catch (Exception ignored) {}
                    socket = null;

                    // 3. Reflection channel 1 RFCOMM fallback for stubborn Chinese 58mm printers
                    try {
                        Method m = device.getClass().getMethod("createRfcommSocket", int.class);
                        socket = (BluetoothSocket) m.invoke(device, 1);
                        if (socket != null) {
                            socket.connect();
                        }
                    } catch (Exception e3) {
                        lastError = e3.getMessage() != null ? e3.getMessage() : lastError;
                        try { if (socket != null) socket.close(); } catch (Exception ignored) {}
                        socket = null;
                    }
                }
            }

            if (socket == null) {
                return safeJsonResult(false, lastError);
            }

            try {
                stream = socket.getOutputStream();
                final int chunkSize = 512;
                for (int offset = 0; offset < data.length; offset += chunkSize) {
                    int len = Math.min(chunkSize, data.length - offset);
                    stream.write(data, offset, len);
                    stream.flush();
                    try {
                        Thread.sleep(20);
                    } catch (InterruptedException ignored) {
                    }
                }
                stream.flush();
                try {
                    Thread.sleep(300);
                } catch (InterruptedException ignored) {
                }
                String dName = address;
                try {
                    if (device.getName() != null && !device.getName().trim().isEmpty()) {
                        dName = device.getName().trim();
                    }
                } catch (Exception ignored) {
                }
                return safeJsonResult(true, dName);
            } catch (Exception e) {
                return safeJsonResult(false, e.getMessage() != null ? e.getMessage() : "WRITE_FAILED");
            } finally {
                try { if (stream != null) stream.close(); } catch (Exception ignored) {}
                try { if (socket != null) socket.close(); } catch (Exception ignored) {}
            }
        }
    }
}
