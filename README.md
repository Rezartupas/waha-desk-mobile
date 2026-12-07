# WahaDesk Mobile

Klien Android ringan untuk server [WAHA (WhatsApp HTTP API)](https://waha.devlike.pro/) yang dibangun dengan Tauri v2 (Rust + SQLite FTS5) dan antarmuka mobile SolidJS.

## Fitur Utama

- **Multi-server dan multi-sesi WAHA:** Hubungkan satu atau beberapa server WAHA lewat URL + API Key, kelola alias, penanda warna sesi, ping server, restart sesi, QR pairing, dan log sesi.
- **Alur chat khusus ponsel:** Daftar chat dengan switcher sesi horizontal, filter (`Semua`, `Belum dibaca`, `Grup`), pencarian pesan lokal SQLite FTS5, serta ruang obrolan layar penuh dengan composer yang menyesuaikan tinggi keyboard Android.
- **Operasi pesan lengkap:** Kirim teks, lampiran gambar/dokumen/suara, rekam voice note, balas pesan (reply), reaksi emoji, teruskan (forward), tarik/hapus pesan, dan balasan cepat (quick replies).
- **Kendali privasi dan penyimpanan:** Mode terang dan gelap, read receipt manual, rate-guard antrean kirim (`jitterMs`), batas cache media LRU, serta penghapusan data lokal.

## Build Otomatis APK di GitHub Actions

Proyek ini tidak membutuhkan Android Studio di komputer lokal. Setiap kali Anda push ke branch `main`, membuat tag `v*`, atau menjalankan workflow secara manual:

1. Push kode repositori ini ke GitHub pada branch `main`.
2. Buka tab **Actions** lalu pilih workflow **Android Build** (atau klik **Run workflow** untuk memilih target ABI `aarch64` / `all` dan tipe `release` / `debug`).
3. Setelah selesai, unduh APK langsung dari bagian **Artifacts** (`wahadesk-mobile-apk-...`) atau halaman **Releases** jika Anda push tag seperti `v0.1.0`.

Secara default workflow menandatangani APK memakai keystore sementara agar file `.apk` bisa langsung dipasang di ponsel Android.

### Keystore Release Permanen (Opsional)

Untuk pembaruan APK ke depannya tanpa perlu uninstall versi lama, tambahkan empat GitHub Repository Secrets berikut:

- `ANDROID_KEYSTORE_BASE64`: isi file `.jks` / `.keystore` yang sudah di-encode base64.
- `ANDROID_KEYSTORE_PASSWORD`: password keystore.
- `ANDROID_KEY_ALIAS`: alias kunci di dalam keystore.
- `ANDROID_KEY_PASSWORD`: password alias kunci.

## Pengembangan Lokal

- Pratinjau UI di browser:
  ```bash
  npm install
  npm run dev
  ```
- Build produksi frontend & cek tipe TypeScript:
  ```bash
  npm run build
  ```
- Jalankan unit test backend Rust:
  ```bash
  cargo test --manifest-path src-tauri/Cargo.toml
  ```
