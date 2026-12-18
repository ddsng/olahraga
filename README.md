# Live Sports Player

App desktop (Electron) untuk menonton siaran olahraga dari jadwal **sportsonline.st**, dengan adblock.

## Menjalankan
```bash
npm install
npm start
```

## Cara kerja
- **Jadwal**: diambil dari `https://sportsonline.st/prog.txt`, diparse per hari, dikelompokkan per pertandingan
  (satu pertandingan bisa punya beberapa link/bahasa), dan jam dikonversi dari waktu Portugal ke jam lokal.
  Refresh otomatis tiap 30 menit + tepat setelah tengah malam; tombol ⟳ untuk refresh manual.
  Jadwal terakhir disimpan sebagai cache untuk saat offline.
- **Channel 24/7**: daftar diambil dari file `247.txt` yang ditautkan di jadwal.
- **Adblock** (hanya di sesi player):
  - Filter list Ghostery (EasyList/EasyPrivacy, dll.) + filter khusus untuk host iklan situs ini.
  - Semua pop-up / tab baru ditolak, redirect halaman ke domain lain diblokir.
  - Banner overlay dihapus dan player dibuat memenuhi layar.
  - Jumlah yang diblokir terlihat di pojok kiri bawah (🛡).

## File
- `src/schedule.js`: fetch + parser jadwal
- `src/main.js`: proses utama, adblock, auto-refresh
- `src/renderer.js`, `src/index.html`, `src/styles.css`: antarmuka

## Versi web (GitHub Pages)
Workflow `.github/workflows/pages.yml` menjalankan `scripts/build-site.js` saat push ke `main`,
dua kali per jam (cron), atau manual. Skrip itu mengambil jadwal di server GitHub (situs sumber
tidak mengizinkan CORS), menyimpannya ke `data.json`, lalu men-deploy UI yang sama (`src/renderer.js`).

Aktifkan dengan **Settings → Pages → Source: GitHub Actions**.

Keterbatasan: player menolak iframe sandbox, jadi versi web tidak bisa memblokir iklan/pop-up
sendiri. Gunakan ekstensi adblock (mis. uBlock Origin). Adblock penuh hanya di app desktop.
