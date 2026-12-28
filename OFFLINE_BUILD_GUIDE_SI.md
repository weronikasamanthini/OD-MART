# OD MART POS — 100% Offline PC (.exe) සහ Android (.apk) සෑදීමේ මාර්ගෝපදේශය

මෙම සැකසුම මගින් **දැනට පවතින Online App එකට කිසිදු හානියක් නොවී**, internet නැතුවම වැඩ කරන **Windows PC `.exe`** සහ **Android `.apk`** ගොනු වෙනම සකස් කරගත හැකිය.

---

## 1. පවතින භාණ්ඩ තොග Offline App එකට ගන්නා ආකාරය
1. දැනට තියෙන **Online App** එකේ මෙනුව → **Backup / Restore** වෙත ගොස් **Full Backup (JSON)** හෝ **Stock Excel** file එක download කරගන්න.
2. Offline `.exe` හෝ `.apk` app එක install කර විවෘත කරන්න.
3. එහි **Backup / Restore** වෙත ගොස් එම backup file එක **Restore / Import** කරන්න.
4. ඉන්පසු බිල්පත්, තොග, ණය/සැපයුම්, වියදම්, බැංකු ගනුදෙනු සහ Bluetooth/USB thermal print **100% internet නැතුව** ඒ device එක ඇතුළේම සුරැකී වැඩ කරයි. (Online sync සහ Online Orders සම්පූර්ණයෙන්ම අක්‍රිය කර ඇත.)

---

## 2. ලේසිම ක්‍රමය: GitHub හරහා `.exe` සහ `.apk` Download කරගැනීම
(ඔබේ පරිගණකයේ Android Studio හෝ Electron install කිරීමට අවශ්‍ය නැත!)
1. මෙම project එක **GitHub** repo එකකට sync / push කරන්න.
2. GitHub repo එකේ **Actions** tab එක විවෘත කරන්න.
3. වම් පැත්තෙන් **Build Offline Installers (Windows EXE & Android APK)** තෝරන්න.
4. **Run workflow** button එක click කරන්න.
5. විනාඩි කිහිපයකින් build එක අවසන් වූ පසු, **Artifacts** යටතේ:
   - **`OD-MART-POS-Offline-Windows-EXE`** (Windows Setup `.exe` + Portable `.exe`)
   - **`OD-MART-POS-Offline-Android-APK`** (Android phone `.apk`)
   download කර install කරගන්න.

---

## 3. පරිගණකයේම (Local) Build කරගැනීමට කැමති නම්

### A. Offline Static Build (පළමු පියවර — දෙකටම අවශ්‍යයි)
```bash
npm install
npm run build:offline
```
මෙමගින් `dist-offline/` folder එක සෑදේ.

### B. Windows PC `.exe` (Electron)
```bash
npm install --no-save electron electron-builder
npx electron-builder --win --x64 --config electron-builder.yml --publish never
```
`release-offline/` folder එකේ `.exe` installer සහ portable file එක ලැබේ.

### C. Android `.apk` (Capacitor + Android Studio)
```bash
npm install --no-save @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
npx cap open android
```
Android Studio විවෘත වූ පසු **Build → Build Bundle(s) / APK(s) → Build APK(s)** click කර `.apk` file එක ගන්න.
