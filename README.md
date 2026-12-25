# Nobar’s

Ruang nonton bareng lewat link, sampai 4 orang. Panel tengah menjalankan Firefox (Gecko) di container Linux sementara. Satu sesi mengirim gambar dan audio ke semua peserta. Tampilan awal, pemutar langsung, chat dan panggilan tetap bisa digunakan tanpa menyalakan Firefox di server.

## Cara nobar, langkah demi langkah

Satu komputer Linux jadi server (yang menjalankan perintah di bawah). Orang lain cukup membuka link undangan di browser, tanpa memasang apa pun.

### Persiapan, sekali saja di komputer server

Butuh Node.js 22, Docker, dan akun [Vercel](https://vercel.com) gratis.

```sh
npm ci
npm run browser                       # image Firefox untuk browser bersama
npm i -g vercel
vercel login
vercel link                           # pilih atau buat project milikmu
mkdir -p .tools/cloudflared
curl -fL -o .tools/cloudflared/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x .tools/cloudflared/cloudflared
```

### Setiap mau nobar

1. Nyalakan server dan tunggu sampai muncul baris `Situs : https://...`:

   ```sh
   sh scripts/live.sh
   ```

2. Buka **link host**, bukan alamat situs biasa (tanpa link host, ruang tidak bisa dibuat):

   ```sh
   xdg-open "$(cat ~/.config/nobars/link.txt)"
   ```

   Mau dari HP? Tampilkan dengan `cat ~/.config/nobars/link.txt` lalu kirim ke HP sendiri. Link host rahasia, jangan diberikan ke orang lain.

3. Klik **Buat ruang** bila muncul.
4. Klik **Undang**, lalu kirim link yang tersalin ke teman. Teman tinggal membukanya.
5. Di dock bawah: ikon globe untuk browser bersama, kamera dan mikrofon untuk video call, kamera berwajah untuk photo booth. Lencana **Kontrol** di kartu kamera untuk menyerahkan kendali browser.
6. Selesai nobar, matikan:

   ```sh
   sh scripts/live.sh stop
   ```

Setiap menjalankan `live.sh` lagi, link host dan link undangan lama hangus. Ambil yang baru. Komputer server harus tetap menyala dan tidak sleep.

## Menjalankan secara lokal

Gunakan Node.js 22, Docker Engine Linux lokal dan akun pengguna biasa dengan akses ke Docker. Image Firefox menggunakan user non-root. Proyek ini diuji di Linux x86-64 dengan Docker lokal dan UID 1000. Gunakan Docker dari sumber tepercaya. Server tidak memasang socket Docker di dalam container.

```sh
npm ci
npm run browser
npm run dev
```

Buka [localhost:3000](http://localhost:3000) di Firefox terbaru. Klik **Buat ruang** atau tempel link undangan. Link lama yang sudah kedaluwarsa tidak membuat ruang baru. Jalankan ulang `npm run browser` setiap mengubah worker, Dockerfile, atau versi Playwright. Perubahan kode frontend membutuhkan `npm run build`. Perubahan HTML dan CSS langsung tersedia setelah reload. File WASM siap pakai disertakan.

## Menggunakan ruang

- **YouTube** menerima link video atau judul. Link video menggunakan pemutar langsung. Judul dicari langsung di Nobar tanpa menyalakan Firefox, lalu hasil yang dipilih diputar di pemutar langsung. Tombol **Jelajahi YouTube** membuka Firefox. Membuka halaman video di Firefox otomatis pindah ke pemutar langsung, kecuali video itu menolak embed. Di halaman video, tombol **Putar ringan** menutup sesi browser beserta tabnya dan beralih ke pemutar langsung.
- Firefox menyimpan sampai enam tab berupa riwayat alamat. Klik **+** untuk membuka tab, pilih judul untuk kembali dan klik **×** untuk menutup tab. Setiap perpindahan memuat ulang alamat dan mencoba memulihkan posisi gulir dan video HTML5. Formulir dan posisi pemutar khusus dapat hilang. Tautan target baru dibuka sebagai tab. Pop-up skrip dibatasi. Perisai memfilter sejumlah domain iklan dan pelacak saat membuka koneksi. Iklan yang berasal dari domain video yang sama tetap bisa muncul.
- Tombol **Undang** menyalin link lengkap, termasuk bagian setelah pagar. Siapa pun dengan link dapat masuk jika kursi tamu kosong. Jangan membagikan URL secara publik.
- Ketik istilah pencarian (Bing) atau alamat situs HTTPS di tengah. Firefox baru dijalankan saat membuka situs. Gunakan bilah atas untuk kembali, maju, memuat ulang, atau menutup sesi. Semua peserta dapat melihat halaman, URL dan isian. Hindari akun pribadi, sandi, pembayaran, dan data sensitif.
- Klik lencana **Kontrol** di kamera untuk menyerahkan atau mengambil kembali kontrol sebagai host. Server memeriksa peran sebelum meneruskan perintah. Saat koneksi peserta terputus, kontrol kembali ke host. Tab host menyimpan identitas lewat sessionStorage. Saat host kehilangan koneksi, sesi browser dipertahankan maksimal 30 detik untuk penyambungan ulang. Tombol keluar host menutup sesi. Ruang di memori dihapus 60 detik setelah kosong. Chat tidak disimpan.
- Klik dan ketik langsung di halaman. Di layar sentuh, geser untuk menggulir dan gunakan ikon keyboard untuk memasukkan teks. Tombol **minimize** menyembunyikan panel browser di perangkat sendiri. Sesi dan suara tetap jalan. Gunakan pengaturan asli pemutar situs untuk kualitas sumber. Kecepatan pada toolbar menyasar elemen media HTML yang sudah ada. Situs dapat menimpa kecepatan. Siaran Firefox tetap 720p 60 fps.
- **Pilih tontonan** menyediakan jalur lebih ringan untuk link file MP4/WebM dan YouTube yang mengizinkan embed. Setiap perangkat mengambil video sendiri. Seek memerlukan dukungan Range. Server menyinkronkan waktu, kecepatan dan play/pause.
- **Pengaturan** berisi kamera, mikrofon, speaker/headset, nada uji, cermin, peredam gema dan bising, volume mikrofon otomatis, volume teman dan mode hemat. Izin browser menentukan daftar perangkat. Jika pemilihan speaker tidak tersedia, gunakan pengaturan sistem. YouTube embed mengikuti output sistem.
- Berbagi layar perangkat tetap terpisah dari Firefox bersama. [Ekstensi lama](extension/README.md) opsional hanya untuk kontrol tab Chrome lokal yang dibagikan secara manual. Jalur Firefox bersama tidak menggunakan ekstensi itu.

## Batas dan penggunaan sumber daya

Satu sesi browser aktif per server. Container dibatasi 3 GiB RAM tanpa swap, 1024 proses/thread, tanpa batas CPU, dan penyimpanan sementara. Setelah dua jam tanpa interaksi sesi ditutup. Firefox berjalan di Xvfb, audio melalui PulseAudio dan siaran melalui FFmpeg sebagai frame VP8 dan paket Opus terpisah. Firefox tidak memiliki jaringan langsung. Relay mengizinkan koneksi ke alamat IPv4 publik di port 443. Pop-up, unduhan, akses LAN, DRM, CAPTCHA, dan pembatasan pihak situs bisa membuat fitur tertentu tidak tersedia. Pemutar live memakai WebCodecs: Chrome atau Firefox desktop terbaru dan Chrome Android. Firefox Android belum mendukung.

| Sumber | Normal | Hemat |
|---|---|---|
| Kamera WebRTC | 360p, 24 fps, 600 kbps | 240p, 12 fps, 180 kbps |
| Berbagi layar WebRTC | 720p, 24 fps, 2 Mbps | 480p, 18 fps, 850 kbps |
| Browser bersama | 720p, 60 fps | tidak ada |

Angka adalah target sebelum suara dan overhead. Mode hemat di pengaturan hanya mengatur kamera dan layar lokal. Browser bersama selalu 720p 60 fps. Angka ms pada footer mengukur koneksi WebSocket ke server. Latensi tampilan video juga dipengaruhi encoding, buffering, dan kapasitas perangkat.

## Pengembangan

- **Antarmuka** ada di `public/index.html`, `public/style.css` dan `public/browser.css`. Logika panel tengah ada di `browser/client.js` dan kontrol perangkat di `devices.js`. Ubah berkas sumber lalu bangun ulang bundle `public/app.js`.
- **Firefox** menggunakan `browser/worker.mjs` dan `browser/start.sh` di dalam container. `browser/session.mjs` mengatur masa hidup, framing stream dan validasi input. `browser/relay.mjs` membatasi tujuan jaringan. `server.mjs` menangani ruang. `rtc.js` menangani panggilan.
- **Rust/WASM** berada di `sync/src/lib.rs`. Modul tanpa alokasi menghitung posisi pemutar langsung, koreksi drift, posisi buffer live, dan koordinat pointer. Untuk membangun ulang gunakan Rust stable, komponen rustfmt dan clippy, serta target wasm32-unknown-unknown. `npm run wasm` menjalankan pemeriksaan format, Clippy, tes Rust, dan kompilasi release.

```sh
npx playwright install firefox chromium
npm test
npm run test:youtube
npm run test:devices
npm run test:browser
npm run test:playback
```

Jalankan pengujian dengan server aktif di port 3000 dan slot Firefox kosong. Chromium hanya digunakan sebagai klien simulasi di test.mjs untuk perangkat dan izin screen capture. Pengujian browser bersama dan perangkat memakai Firefox. Tes playback membuat video serta suara sintetis dengan FFmpeg, menjalankan image tes terpisah dan server sementara di port 3014.

## Vercel Hobby dan akses dari dua lokasi

Frontend di Vercel hanya menyajikan berkas statis dari public/. Backend Node, WebSocket, Docker dan Firefox tetap perlu komputer Linux aktif yang dapat dijangkau melalui WSS. Ini bisa menggunakan komputer sendiri jika punya koneksi dan endpoint TLS yang memadai. Batas durasi [Vercel Functions](https://vercel.com/docs/functions/limitations) juga berlaku untuk [WebSocket](https://vercel.com/docs/functions/websockets). Seluruh video Firefox dikirim langsung lewat backend. Perhatikan kuota data dan upload di kedua sisi. Tidak ada provisioning atau deployment otomatis.

1. Tentukan dua origin, misalnya frontend `https://nobar-kamu.vercel.app` dan backend `wss://relay.example.org`. Gunakan origin production yang tetap, tanpa slash di akhir.
2. Di Vercel, set satu variabel publik `NOBAR_WS_ORIGIN=wss://relay.example.org`. Jalankan build sesuai vercel.json. Jangan masukkan kunci host atau kredensial TURN ke frontend.
3. Buat kunci host acak dengan `openssl rand -hex 32`. Simpan di pengelola sandi dan atur sebagai `NOBAR_HOST_KEY` **hanya di backend**. Atur `NOBAR_PUBLIC_ORIGIN=https://nobar-kamu.vercel.app` pada backend. Set `NOBAR_BROWSER=enabled` hanya bila ingin menjalankan Firefox. Tanpa variabel itu, mode publik hanya melayani pemutar langsung, chat dan WebRTC.
4. Jalankan backend dengan `npm start`. Di mode publik backend hanya melayani WebSocket. Pasang reverse proxy TLS di mesin yang sama. Teruskan hanya koneksi upgrade untuk path `/room` ke `127.0.0.1:3000`. Pertahankan header Origin asli, batasi koneksi dan laju permintaan per IP, dan jangan rekam isi WebSocket. Jangan membuka Docker atau port 3000 ke publik. Jangan aktifkan proxy publik pada konfigurasi localhost.
5. Buka URL privat pembuat ruang `https://nobar-kamu.vercel.app/#host=KUNCI_HOST` dengan nilai asli dari langkah 3. Halaman akan menghapus fragmen dari bilah alamat. Simpan link pembuat sendiri. Untuk ruang berikutnya, buka kembali link privat. Hanya bagikan link dari **Undang**. Tamu tidak perlu akun. Siapa saja dengan link pembuat dapat memakai resource server. Rotasi kunci dan restart bila bocor.
6. Uji dari dua jaringan sebelum digunakan. Build Vercel, validasi origin, izin host, penolakan link kedaluwarsa dan batas peserta dapat diuji lokal. Deploy ke Vercel, konfigurasi reverse proxy dan pengujian dua jaringan merupakan tahap terpisah.

WebRTC memakai STUN. Atur TURN_URL, TURN_USER dan TURN_PASSWORD jika jaringan memerlukan relay. Kredensial TURN diberikan ke klien yang bergabung. Gunakan kredensial terbatas yang bisa dirotasi. Browser bersama mengirim VP8/Opus melalui WebSocket (sekitar 5 Mbps per penonton) sehingga perlu bandwidth upload server untuk setiap penonton (empat penonton kira-kira 20 Mbps).

## Jumlah orang dan tampilan

Satu ruang muat 4 orang. Tampilan baru disiapkan dan diuji untuk 4 orang. Untuk menaikkan batasnya, jalankan server dengan `NOBAR_MAX_USERS`, misalnya `NOBAR_MAX_USERS=6 npm start`. Kamera dan mikrofon tersambung langsung antarperserta (mesh), jadi setiap tambahan orang menambah beban upload semua orang.

Tema terang/gelap dipilih per perangkat. Pin memindahkan satu orang ke panggung utama hanya di layar sendiri. Saat chat ditutup dan ada tontonan, dock kontrol bersembunyi; muncul lagi lewat pegangan di bawah layar atau dengan mendekatkan kursor ke tepi bawah.

Tes tampilan dan ruang penuh: `npm run test:layout`, `npm run test:share`, `npm run test:group` (server aktif di port 3000).

## Catatan: mau dihosting di mana

Keputusan sementara: **server jalan di laptop sendiri**. Tampilan di https://nobars.vercel.app, tersambung lewat tunnel Cloudflare gratis. Teman tidak perlu memasang apa pun, cukup buka link undangan.

Cuma di laptop ini (tanpa internet untuk orang lain):

```sh
node server.mjs            # nyalakan di http://localhost:3000
```

Matikan: tekan `Ctrl+C` di terminal itu. Kalau berjalan di latar belakang: `fuser -k 3000/tcp`.

Nobar beda rumah:

```sh
sh scripts/live.sh         # nyalakan tunnel, server, dan deploy ulang
sh scripts/live.sh stop    # matikan sesudah nobar; situs dilepas dari tunnel, link host hangus
```

`live.sh` berjalan di latar belakang, jadi terminal boleh ditutup. Server lokal (port 3000) dan server tunnel (port 3100) terpisah; mematikan salah satu tidak mematikan yang lain. Cek yang masih nyala dengan `pgrep -af "server.mjs|cloudflared"`.

Link host (rahasia) ada di `~/.config/nobars/link.txt`. Laptop harus tetap menyala dan tidak sleep. Belum ada TURN, jadi video call antarjaringan tertentu (misalnya data seluler) bisa gagal tersambung.

### Kebutuhan browser bersama

Diukur dengan halaman animasi (testufo.com); video asli bisa lebih berat. RAM sekitar 0,6 sampai 0,8 GB.

| Core | FPS |
|---|---|
| 4 | 59 |
| 2 | 58 |
| 1 | 39 |

Di laptop ini, saat sibuk dan panas, angkanya turun ke 30 sampai 47 FPS, sama untuk akses lokal maupun lewat tunnel. Tutup aplikasi berat sebelum nobar.

Sebagian besar CPU dipakai FFmpeg untuk mengirim layar 720p 60 fps, lalu Firefox menggambar halaman. Fitur Firefox yang tidak dibuka (misalnya DevTools) tidak berjalan.

### Ditunda

GitHub Codespaces (120 core-jam gratis per bulan) cukup secara teknis, tetapi ketentuannya melarang dipakai sebagai server aplikasi. Oracle Always Free meminta kartu kredit.

## Photo booth, latar kamera, menu orang, dan lounge

- Tombol kamera-wajah di dock membuka photo booth. Tab **Bingkai** (3, 4, atau 6 foto), **Isi kotak** (orang di tiap kotak, 1 sampai 3; kotak juga bisa diklik di gambar), dan **Kamera** (cermin dan latar). Hitung mundur 3, 5, atau 10 detik.
- Foto diambil satu per satu: sesudah tiap hitung mundur ada pilihan **Ulang foto ini** atau **Oke, lanjut**. Siapa pun di sesi itu bisa melanjutkan, dan layar yang lain ikut. Tidak ada yang lanjut sendiri.
- Setelah selesai: klik satu foto lalu **Ulang foto** untuk mengulang kotak itu saja. Hasil bisa diunduh sebagai PNG atau GIF bergerak. Tiap perangkat menyusun dan mengunduh hasilnya sendiri; foto tidak diunggah ke mana pun.
- Bingkai ada di `public/booth/` (`layout.json` plus dua lapis SVG per variasi). Tema baru cukup ditambahkan di sana, lalu server di-restart.
- Latar kamera (buram, warna, green screen, pemandangan, tanpa latar/putih, atau gambar sendiri yang disimpan hanya di perangkat itu) ada di menu panah kamera dan di photo booth. Diproses di perangkat pengirim dengan MediaPipe (Apache 2.0, `public/vision/`), sehingga teman melihat hasil yang sama. Pertama kali dinyalakan mengunduh sekitar 13 MB.
- Klik kanan (atau tombol tiga titik) pada seseorang: volume, bisukan, kasih atau ambil kontrol, pin, layar penuh. Anggota tanpa kontrol bisa "Minta kontrol".
- Tanpa tontonan, ruang hanya menampilkan kartu wajah. Tombol browser di dock membuka panggung di tengah, dan menutupnya lagi.

Tes photo booth: `npm run test:booth` (server aktif di port 3000).
