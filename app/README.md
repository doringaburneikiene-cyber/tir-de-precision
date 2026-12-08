# Tir de précision – telefono programėlė (Capacitor)

Programėlė telefonui yra ta pati `../web` programa, įdėta į Android (vėliau ir iOS) apvalkalą.
Android failai sugeneruojami automatiškai GitHub Actions („Android build“), todėl `android/` aplanko saugykloje nėra.

Ką daro surinkimas:
1. nukopijuoja `../web` į `www/` (be `admin.html` ir `sw.js`);
2. sukuria Android projektą (`npx cap add android`) ir piktogramas iš `../web/icons`;
3. surenka `app-release.aab` (Google Play) ir `app-debug.apk` (bandymui telefone);
4. jei GitHub nustatytos paslaptys, pasirašo `.aab` įkėlimo raktu.

GitHub paslaptys (Settings → Secrets and variables → Actions):
`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

Paskutinis surinkimo patikrinimas: 2026-12-08 (pasirašymas).
