# 🍿 Nobar’s

![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-diperlukan-2496ED?logo=docker&logoColor=white)
![Firefox](https://img.shields.io/badge/browser_bersama-Firefox-FF7139?logo=firefoxbrowser&logoColor=white)
![WebRTC](https://img.shields.io/badge/kamera_%26_mik-WebRTC-333333?logo=webrtc&logoColor=white)
![Vercel](https://img.shields.io/badge/tampilan-Vercel-000000?logo=vercel&logoColor=white)
![Maksimal 4 orang](https://img.shields.io/badge/ruang-maks._4_orang-8A63D2)

Ruang nonton bareng lewat link. Satu browser dipakai bersama, lengkap dengan video call, chat, dan photo booth. Teman **tidak perlu memasang apa pun**, cukup membuka link undangan.

**Daftar isi:** [Fitur](#-fitur) · [Arsitektur](#-arsitektur) · [Cara nobar](#-cara-nobar) · [Menggunakan ruang](#-menggunakan-ruang) · [Performa dan batasan](#-performa-dan-batasan) · [Hosting](#-hosting) · [Pengembangan](#-pengembangan)

## ✨ Fitur

| | Fitur | Singkatnya |
|---|---|---|
| 🌐 | Browser bersama | Firefox di container, gambar dan suaranya terkirim ke semua orang |
| ▶️ | Pemutar langsung | YouTube dan file MP4/WebM, waktu putar tersinkron |
| 🖥️ | Berbagi layar | Layar atau tab milik sendiri |
| 📹 | Video call dan chat | Kamera, mikrofon, pesan |
| 🪄 | Latar kamera | Buram, warna, green screen, pemandangan, gambar sendiri |
| 📸 | Photo booth | Bingkai lucu, foto satu per satu, unduh PNG atau GIF |

## 🧱 Arsitektur

```text
                    ┌──────────────────────────┐
                    │  Vercel (berkas statis)  │
                    └────────────┬─────────────┘
                                 │ memuat halaman
                  ┌──────────────┴──────────────┐
                  ▼                             ▼
          ┌──────────────┐   WebRTC     ┌───────────────┐
          │ Browser host │◄────────────►│ Browser teman │
          └──────┬───────┘ kamera, mik, └───────┬───────┘
                 │         layar                │
                 └──────────────┬───────────────┘
                                │ WebSocket: ruang, chat, kontrol,
                                │ gambar dan suara browser bersama
                                ▼
                    ┌──────────────────────────┐
                    │    Tunnel Cloudflare     │
                    └────────────┬─────────────┘
                                 ▼
  ┌─────────────────── Komputer server (Linux) ────────────────────┐
  │                                                                │
  │   server.mjs        ruang, peran, validasi pesan               │
  │        │                                                       │
  │        ▼                                                       │
  │   ┌──────────── Container Docker (tanpa jaringan) ─────────┐   │
  │   │  Firefox ─► Xvfb + PulseAudio ─► FFmpeg (H.264 / VP8)  │   │
  │   └────┬───────────────────────────────────────────────────┘   │
  │        ▼                                                       │
  │   relay.mjs         satu-satunya jalan keluar (HTTPS publik)   │
  └────────┬───────────────────────────────────────────────────────┘
           ▼
        Internet
```

- **Kamera, mikrofon, dan layar** mengalir langsung antarperangkat (WebRTC, dibantu STUN).
- **Browser bersama** selalu lewat komputer server. Gambar hanya dikirim saat layar berubah. Formatnya H.264 (dibantu chip video di HP); penonton yang memakai Firefox mendapat VP8, karena Firefox menahan beberapa frame H.264. Kamera dan share screen juga memakai H.264, kecuali ke arah Firefox (VP8, karena gambar H.264-nya membeku saat latar kamera diganti).
- **Pemutar langsung** membuat tiap perangkat mengambil videonya sendiri. Server hanya menyamakan waktu, kecepatan, dan play/pause.
- **Photo booth dan latar kamera** diproses di perangkat masing-masing. Foto tidak diunggah ke mana pun.

## 🚀 Cara nobar

Satu komputer Linux menjadi server. Hanya komputer itu yang menjalankan perintah di bawah.

### Persiapan, sekali saja

Butuh Node.js 22, Docker (bisa dipakai tanpa `sudo`), dan akun [Vercel](https://vercel.com) gratis.

```sh
npm ci
npm run browser            # buat image Firefox
npm i -g vercel
vercel login
vercel link                # pilih atau buat project
mkdir -p .tools/cloudflared
curl -fL -o .tools/cloudflared/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x .tools/cloudflared/cloudflared
```

### Setiap mau nobar

**1. Jalankan server**

```sh
cd ~/dev/nobars            # folder project
sh scripts/live.sh
```

Tunggu sampai muncul `Situs : https://...`.

**2. Buka link host**

```sh
xdg-open "$(cat ~/.config/nobars/link.txt)"
```

Mau dari HP? Jalankan `cat ~/.config/nobars/link.txt`, lalu kirim ke HP sendiri.

> 🔒 Link host itu rahasia. Siapa pun yang memegangnya bisa membuat ruang di komputermu.

**3. Buat ruang** bila tombolnya muncul.

**4. Undang teman.** Klik **Undang**, link tersalin, kirim ke teman. Mereka tinggal membukanya.

**5. Pakai**

| Tombol | Fungsi |
|---|---|
| Ikon globe di bawah | Browser bersama |
| Ikon kamera dan mik | Video call |
| Ikon kamera berwajah | Photo booth |
| Lencana **Kontrol** | Memberi kendali browser ke orang lain |

**6. Selesai nobar**

```sh
sh scripts/live.sh stop
```

> Setiap menjalankan `live.sh` lagi, link host dan link undangan lama hangus. Komputer server harus tetap menyala dan tidak sleep.

### Coba sendiri, tanpa internet untuk orang lain

```sh
npm run dev                # bangun lalu jalankan di http://localhost:3000
```

Matikan dengan `Ctrl+C`, atau `fuser -k 3000/tcp` bila berjalan di latar belakang. Server lokal (port 3000) dan server tunnel (port 3100) terpisah. Cek yang masih menyala dengan `pgrep -af "server.mjs|cloudflared"`.

## 🎮 Menggunakan ruang

### Menonton

- **Pilih tontonan:** link file MP4/WebM, link YouTube, atau judul YouTube. Jalur ini paling ringan. Seek pada file memerlukan server asal yang mendukung Range.
- **Browser bersama:** ketik kata pencarian (Bing) atau alamat HTTPS. Firefox baru menyala saat dibutuhkan. Halaman video YouTube otomatis pindah ke pemutar langsung, kecuali videonya menolak embed. Tombol **Jelajahi YouTube** dan **Putar ringan** untuk berpindah di antara keduanya.
- **Tab:** sampai enam, disimpan sebagai riwayat alamat. Pindah tab memuat ulang halaman, jadi isian formulir bisa hilang.
- **Layar sentuh:** geser untuk menggulir, ikon keyboard untuk mengetik. Tombol **minimize** menyembunyikan panel hanya di perangkatmu.
- **Berbagi layar** terpisah dari browser bersama. [Ekstensi lama](extension/README.md) bersifat opsional, hanya untuk mengontrol tab Chrome yang dibagikan.

> ⚠️ Semua orang di ruang melihat halaman, alamat, dan isian di browser bersama. Jangan login ke akun pribadi atau mengisi data pembayaran.

### Orang dan kontrol

- Klik kanan atau tombol tiga titik pada seseorang: volume, bisukan, beri atau ambil kontrol, pin, layar penuh. Tamu tanpa kontrol bisa **Minta kontrol**.
- Bila tamu terputus, kontrol kembali ke host. Bila host terputus, browser bersama ditahan 30 detik.
- Ruang kosong dihapus setelah 60 detik. Chat tidak disimpan.
- **Pengaturan:** kamera, mikrofon, speaker, cermin, peredam gema dan bising, volume teman, mode hemat.
- Tema terang/gelap dipilih per perangkat.

### 📸 Photo booth

1. Pilih **Bingkai** (3, 4, atau 6 foto), **Isi kotak** (1 sampai 3 orang per kotak), dan **Kamera** (cermin dan latar).
2. Pilih hitung mundur 3, 5, atau 10 detik, lalu mulai.
3. Setelah tiap foto pilih **Ulang foto ini** atau **Oke, lanjut**. Tidak ada yang lanjut sendiri.
4. Setelah selesai, satu foto bisa diulang. Hasil diunduh sebagai PNG atau GIF.

### 🪄 Latar kamera

Ada di menu panah kamera dan di photo booth. Diproses di perangkat pengirim dengan MediaPipe (Apache 2.0), sehingga teman melihat hasil yang sama. Pemakaian pertama mengunduh sekitar 13 MB.

## 📊 Performa dan batasan

### Biar tidak panas

- **Halaman diam hampir gratis.** Gambar dikirim hanya saat layar berubah (minimal 2 per detik).
- **Pakai Chrome atau Safari bila bisa.** Semua penonton mendapat H.264 dan server hanya menjalankan satu encoder.
- **Ada penonton Firefox bersama Chrome atau Safari:** server menjalankan dua encoder, sehingga komputer server bekerja sekitar dua kali lebih berat saat memutar video.
- **Latar kamera** (buram, green screen) diproses di perangkat sendiri. Matikan bila perangkat terasa panas.

Diukur di satu laptop dengan trailer film 24 fps di browser bersama: container memakai sekitar 115% satu core bila semua penonton memakai Chrome, dan 260% bila campur dengan Firefox. RAM container sekitar 0,6 GB. Animasi 60 fps jauh lebih berat daripada film. Tutup aplikasi berat sebelum nobar.

### Kualitas yang dikirim

| Sumber | Normal | Mode hemat |
|---|---|---|
| Kamera | 360p, 24 fps, 600 kbps | 240p, 12 fps, 180 kbps |
| Berbagi layar | 720p, 24 fps, 2 Mbps | 480p, 18 fps, 850 kbps |
| Browser bersama | 720p, 60 fps, sekitar 5 Mbps per penonton | tidak ada |

Komputer server butuh upload sekitar 5 Mbps untuk **setiap** penonton browser bersama, termasuk host yang menonton lewat tunnel.

### Batasan

- **Satu sesi browser aktif per server.** Container dibatasi 3 GiB RAM, dan ditutup setelah dua jam tanpa interaksi.
- **Belum ada TURN.** Video call antarjaringan tertentu, misalnya data seluler, bisa gagal tersambung.
- **Situs tertentu tidak jalan:** DRM (misalnya Netflix), CAPTCHA, unduhan, dan jaringan lokal.
- **Perangkat:** Chrome atau Firefox desktop terbaru dan Chrome Android. Firefox Android belum didukung, iPhone belum diuji.

## ☁️ Hosting

Saat ini tampilan ada di Vercel dan server berjalan di komputer sendiri lewat tunnel Cloudflare gratis (`scripts/live.sh`).

<details>
<summary><b>Memasang di server sendiri (VPS) dengan alamat tetap</b></summary>

1. Tentukan dua alamat, misalnya tampilan `https://nobar-kamu.vercel.app` dan server `wss://relay.example.org`.
2. Di Vercel, set `NOBAR_WS_ORIGIN=wss://relay.example.org`, lalu deploy.
3. Di server, set variabel berikut lalu jalankan `npm start`:

   | Variabel | Isi |
   |---|---|
   | `NOBAR_PUBLIC_ORIGIN` | alamat tampilan, tanpa `/` di akhir |
   | `NOBAR_HOST_KEY` | hasil `openssl rand -hex 32`, simpan rahasia |
   | `NOBAR_BROWSER` | `enabled` untuk menyalakan browser bersama |
   | `TURN_URL`, `TURN_USER`, `TURN_PASSWORD` | opsional, pakai kredensial terbatas karena dikirim ke peserta |
   | `NOBAR_MAX_USERS` | opsional, bawaan 4 |

4. Pasang reverse proxy TLS di mesin yang sama. Teruskan hanya koneksi upgrade path `/room` ke `127.0.0.1:3000`, pertahankan header `Origin`, dan batasi laju per IP. Jangan buka port 3000 atau Docker ke publik.
5. Buka `https://nobar-kamu.vercel.app/#host=KUNCI` untuk membuat ruang. Ganti kuncinya bila bocor.

</details>

Sudah dipertimbangkan dan belum dipakai: GitHub Codespaces (ketentuannya melarang dipakai sebagai server aplikasi) dan Oracle Always Free (meminta kartu kredit).

## 🛠️ Pengembangan

### Peta kode

| Berkas | Isi |
|---|---|
| `server.mjs` | ruang, peran, validasi pesan |
| `browser/` | browser bersama: `session.mjs`, `relay.mjs`, `worker.mjs`, `client.js` |
| `app.js`, `rtc.js`, `devices.js` | antarmuka ruang, panggilan, menu perangkat |
| `booth.js`, `public/booth/` | photo booth dan bingkainya |
| `effects.js`, `effects-worker.js` | latar kamera |
| `sync/` | Rust ke `public/sync.wasm` |

- Sesudah mengubah JavaScript tampilan, jalankan `npm run build`.
- Sesudah mengubah worker, Dockerfile, atau versi Playwright, jalankan `npm run browser`.
- Bingkai baru cukup ditambahkan di `public/booth/`, lalu restart server.
- `npm run wasm` membangun ulang modul Rust (butuh Rust stable dan target `wasm32-unknown-unknown`).

### Tes

```sh
npx playwright install firefox chromium
npm test                   # tanpa server
```

Tes berikut memerlukan server aktif di port 3000 dan browser bersama yang sedang tidak dipakai:

```sh
npm run test:e2e
npm run test:booth
npm run test:layout        # juga: test:share, test:group, test:devices
npm run test:youtube       # juga: test:browser, test:crossbrowser
npm run test:playback      # memakai server sementara sendiri
```
