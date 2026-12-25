# Kontrol Tab Nobar

Ekstensi opsional untuk **pihak yang membagikan tab** di Chrome desktop 116 ke atas. Pemutar bawaan Nobar tetap bisa dipakai tanpa ekstensi. Pasang hanya pada profil Chrome khusus untuk menonton dan bagikan hanya tab tepercaya tanpa data pribadi.

1. Buka `chrome://extensions`, aktifkan Developer mode, pilih Load unpacked dan pilih folder `extension` ini. Sematkan ikon ekstensi.
2. Muat ulang Nobar di `http://localhost:3000`. Untuk server HTTPS lihat pengaturan di bawah.
3. Di Nobar pilih bagikan layar lalu **Tab Chrome**. Pilih satu tab HTTPS berisi video dan aktifkan berbagi audio tab. Berbagi jendela atau seluruh layar hanya untuk menonton.
4. Di tab video yang dibagikan, klik ikon ekstensi dan setujui izin. Tunggu lencana **ON**. Nobar mencocokkan tab dengan Capture Handle acak. Hanya satu sesi dapat aktif.
5. Serahkan kontrol di Nobar kepada orang yang kamu percayai. Untuk mencabut akses klik **Hentikan kontrol** di tab video, klik ikon lagi atau hentikan berbagi. Setelah tab berpindah halaman, aktifkan kembali secara manual jika diperlukan.

## Kemampuan dan batas

- Klik video untuk memutar atau menjeda. Tombol spasi atau k mengubah status pemutaran, m mengubah suara, panah kiri dan kanan menggeser lima detik, panah atas dan bawah mengatur volume. Beberapa pemutar memblokir putar otomatis.
- Gulir halaman, klik kolom pencarian standar dan ketik. Enter mengirim formulir pencarian GET pada situs yang sama. Link satu situs meminta konfirmasi lokal. Kontrol dibatasi ke dokumen utama. Situs dengan iframe, shadow DOM atau kontrol khusus bisa tidak kompatibel.
- Tidak mengendalikan bilah alamat, desktop, kotak sandi atau tombol formulir umum. Tab tetap bisa dikendalikan secara lokal oleh pemilik perangkat. Konten DRM bisa hitam. Izin tidak melindungi dari situs jahat, termasuk situs yang menyamarkan formulir. Semua skrip pada origin Nobar yang dikonfigurasi harus tepercaya.
- Untuk memasang di server milikmu sendiri, ubah `http://localhost:3000` dalam `bridge.js`, `worker.js` dan `target.js` ke origin HTTPS persis, misalnya `https://nobar.example.org` tanpa garis miring akhir. Ganti `http://localhost/*` pada `manifest.json` dengan `https://nobar.example.org/*`. Muat ulang ekstensi dan halaman. Jangan gunakan wildcard domain.
