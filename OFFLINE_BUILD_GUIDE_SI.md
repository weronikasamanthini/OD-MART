# OD MART POS — 100% Offline PC (.exe) සහ Android (.apk) සෑදීමේ මාර්ගෝපදේශය

මෙම සැකසුම මගින් **දැනට පවතින Online App එකට කිසිදු හානියක් නොවී**, internet නැතුවම වැඩ කරන **Windows PC Setup Wizard (`.exe`)**, **Windows Portable (`.exe`)** සහ **Android (`.apk`)** ගොනු වෙනම සකස් කරගත හැකිය.

---

## 1. ලේසිම ක්‍රමය: GitHub හරහා Installers Download කරගැනීම
(ඔබේ පරිගණකයේ Android Studio හෝ Electron install කිරීමට අවශ්‍ය නැත!)
1. මෙම project එක **GitHub** repo එකකට sync / push කරන්න.
2. GitHub repo එකේ **Actions** tab එක විවෘත කරන්න.
3. වම් පැත්තෙන් **Build Offline Installers (Windows EXE & Android APK)** තෝරන්න.
4. **Run workflow** button එක click කරන්න.
5. විනාඩි 5–10කින් build එක අවසන් වූ පසු, **Artifacts** යටතේ වෙන වෙනම files 3ක් ලැබෙයි:
   - **`OD-MART-POS-Offline-Windows-SETUP-EXE`** → zip එක extract කළාම **`OD-MART-POS-Offline-SETUP-2.9.22.exe`** ලැබෙයි. Double-click කර **Next → Install → Finish** click කළාම Desktop icon එකත් එක්ක ලේසියෙන් install වෙයි!
   - **`OD-MART-POS-Offline-Windows-PORTABLE-EXE`** → zip එක extract කළාම **`OD-MART-POS-Offline-PORTABLE-2.9.22.exe`** ලැබෙයි (install නොකර කෙලින්ම open කරන්න).
   - **`OD-MART-POS-Offline-Android-APK`** → outer zip එක **විතරක්** extract කළාම **`OD-MART-POS-Offline-2.9.22.apk`** ලැබෙයි (`.apk` file එක extract කරන්න එපා!).

---

## 2. Windows PC එකට Install කරගැනීම
1. **`OD-MART-POS-Offline-Windows-SETUP-EXE.zip`** download කර extract කරන්න.
2. **`OD-MART-POS-Offline-SETUP-2.9.22.exe`** double-click කරන්න.
3. **“Windows protected your PC”** ආවොත් → **More info → Run anyway** click කරන්න.
4. Setup wizard එකේ **Next → Install → Finish** click කරන්න. Desktop එකේ **OD MART POS Offline** icon එක හැදිලා app එක auto open වෙයි!

---

## 3. Android Phone එකට Install කරගැනීම
1. **`OD-MART-POS-Offline-Android-APK.zip`** extract කර **`OD-MART-POS-Offline-2.9.22.apk`** file එක phone එකට දාගන්න.
2. **My Files / Files → Downloads** වෙත ගිහින් **`.apk`** file එක tap කරන්න.
3. අවශ්‍ය නම් **Settings → Allow from this source** ON කර **Install** tap කරන්න.
4. Barcode scanner & Bluetooth printer (5805DD) සඳහා Camera / Bluetooth / Location permissions **Allow** කරන්න.

---

## 4. පවතින භාණ්ඩ තොග Offline App එකට ගන්නා ආකාරය
1. **Online App** එකේ මෙනුව → **Backup / Restore** → **Full Backup (JSON)** (හෝ Stock Excel) download කරගන්න.
2. Install කරපු **Offline App** එකේ **Backup / Restore** → **Restore / Import** කරන්න.
3. ඉන්පසු බිල්පත්, තොග, ණය/සැපයුම්, වියදම්, බැංකු ගනුදෙනු සහ Bluetooth/USB thermal print **100% internet නැතුව** ඒ device එක ඇතුළේම වැඩ කරයි.
