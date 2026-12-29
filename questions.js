// The questions of "Main bareng" (rules in referee.mjs). Every deck has cards for everybody (`semua`)
// and cards for one mode. A mode needs at least 60 cards per game; tests/play.mjs counts them.
// Keep them safe for teenagers: nothing sexual, humiliating or dangerous, no pressure to tell a
// secret, and no assumption about anybody's gender or orientation.

// This or That: two options, chosen in secret
const two = (list) => list.map((line) => ({ options: line.split(' | ') }))
const pilih = {
  semua: two([
    '🍿 Popcorn asin | 🍯 Popcorn manis',
    '🎬 Nonton di bioskop | 🛋️ Nonton di kasur',
    '😱 Film horor | 😂 Film komedi',
    '📺 Maraton serial | 🎞️ Satu film panjang',
    '🌅 Bangun pagi | 🌙 Begadang',
    '🏖️ Pantai | ⛰️ Gunung',
    '☕ Kopi | 🍵 Teh',
    '🌧️ Hujan seharian | ☀️ Cerah seharian',
    '🍜 Mi kuah | 🍝 Mi goreng',
    '🥣 Bubur diaduk | 🥄 Bubur nggak diaduk',
    '🐱 Kucing | 🐶 Anjing',
    '💬 Chat panjang | 📞 Telepon lama',
    '🎤 Karaoke | 🎳 Boling',
    '🧊 Es batunya banyak | 🥤 Tanpa es',
    '🗺️ Liburan terencana | 🎲 Liburan dadakan',
    '🚂 Naik kereta | ✈️ Naik pesawat',
    '🍫 Cokelat | 🍓 Stroberi',
    '🎧 Lagu galau | 💃 Lagu joget',
    '📖 Baca bukunya | 🎥 Tonton filmnya',
    '🍕 Pizza | 🍔 Burger',
    '👟 Sepatu | 🩴 Sandal',
    '🧦 Tidur pakai kaus kaki | 🦶 Kaki bebas',
    '🍳 Masak sendiri | 🛵 Pesan antar',
    '🌶️ Pedas level tinggi | 🙅 Nggak pedas sama sekali',
    '📷 Difoto | 🤳 Motoin',
    '🚿 Mandi pagi | 🛁 Mandi malam',
    '🎢 Roller coaster | 🎡 Bianglala',
    '🦸 Bisa terbang | 👻 Bisa menghilang',
    '⏪ Pergi ke masa lalu | ⏩ Pergi ke masa depan',
    '🏕️ Tidur di tenda | 🏨 Tidur di hotel',
    '🍦 Es krim cone | 🍨 Es krim cup',
    '🎁 Kasih kejutan | 🥳 Dapat kejutan',
    '🗣️ Subtitle | 🔊 Dubbing',
    '🧩 Main puzzle | 🃏 Main kartu',
    '🌮 Jajan kaki lima | 🍽️ Makan di restoran',
    '🥔 Keripik kentang | 🍌 Keripik pisang',
    '🎸 Jago main gitar | 🕺 Jago menari',
    '🔕 HP mode senyap | 🔔 HP mode dering',
    '🧹 Nyapu | 🍽️ Cuci piring',
    '🐢 Pelan tapi santai | 🐇 Cepat lalu rebahan',
    '🥟 Siomay | 🐟 Batagor',
    '🍚 Nasi goreng | 🍗 Ayam geprek',
    '📝 Catat di kertas | 📱 Catat di HP',
    '🌌 Lihat bintang | 🌇 Lihat matahari terbenam',
    '👀 Suka spoiler | 🙉 Anti spoiler',
    '🎮 Main game | 🎨 Bikin kerajinan',
    '🧃 Jus buah | 🧋 Teh susu boba',
    '🛒 Belanja ke pasar | 📦 Belanja online',
    '🚲 Sepedaan | 🚶 Jalan kaki',
    '🍞 Pinggiran roti dimakan | ✂️ Pinggiran roti disisihkan',
  ]),
  pasangan: two([
    '💌 Surat tulisan tangan | 🎙️ Pesan suara panjang',
    '🕯️ Makan malam cantik | 🍢 Jajan berdua di pinggir jalan',
    '🤝 Pegangan tangan | 🫂 Pelukan lama',
    '👕 Baju kembaran | 📿 Gelang kembaran',
    '🎞️ Kencan nonton film | 🍳 Kencan masak bareng',
    '🌹 Dikasih bunga | 🍩 Dikasih camilan',
    '📅 Rayakan tiap bulan | 🎂 Rayakan setahun sekali',
    '☀️ Ucapan selamat pagi | 🌙 Ucapan selamat tidur',
    '🎶 Punya lagu berdua | 🎬 Punya film berdua',
    '🚉 Dijemput di stasiun | 🚪 Tiba-tiba ada di depan pintu',
    '🧸 Boneka dari dia | 🧥 Jaket dari dia',
    '😴 Ketiduran waktu teleponan | 🍿 Ketiduran waktu nobar',
    '🏠 Kencan di rumah | 🌳 Kencan di taman',
    '😆 Pasangan yang lucu | 🥰 Pasangan yang romantis',
    '📸 Banyak foto berdua | 🧠 Cukup diingat berdua',
    '🐣 Panggilan sayang lucu | 🏷️ Panggil nama saja',
  ]),
  teman: two([
    '🏠 Kumpul di rumah teman | ☕ Kumpul di kafe',
    '👯 Teman sedikit tapi dekat | 🎉 Teman banyak dan ramai',
    '🚗 Jadi sopir perjalanan | 🎵 Jadi pemilih lagunya',
    '😂 Grup chat penuh stiker | 🧐 Grup chat penuh gosip film',
    '⏰ Datang kepagian | 🏃 Datang mepet',
    '🍟 Makanan ditaruh di tengah | 🍱 Pesan masing-masing',
    '🎲 Malam board game | 🎤 Malam karaoke',
    '🧳 Bawa barang lengkap | 🙏 Pinjam teman saja',
    '🤫 Pendengar | 📢 Tukang cerita',
    '🎬 Komentar sepanjang film | 🤐 Diam sampai kredit',
    '🏆 Main buat menang | 🤪 Main buat ketawa',
    '📷 Fotografer geng | 😜 Yang selalu merem di foto',
    '🧁 Patungan kue | 🎈 Patungan dekorasi',
    '🗳️ Yang memutuskan makan di mana | 🤷 Yang bilang terserah',
    '🏕️ Liburan ramai-ramai | 🍵 Ngobrol berempat saja',
    '💬 Langsung balas | 🕰️ Balas tiga hari kemudian',
  ]),
}

// How well do you know me: {} becomes the name of the person it is about, or "kamu" for themselves
const four = (list) =>
  list.map((line) => {
    const [text, ...options] = line.split(' | ')
    return { text, options }
  })
const kenal = {
  semua: four([
    'Kalau lagi bete, apa yang paling cepat bikin {} senyum lagi? | Makan enak | Tidur sebentar | Diajak ngobrol | Video lucu',
    'Kerupuknya tinggal satu. Apa yang {} lakukan? | Ambil duluan | Tawarkan ke yang lain | Bagi dua | Pura-pura nggak lihat',
    'Hari libur tanpa rencana, {} paling mungkin ngapain? | Rebahan seharian | Jalan-jalan | Beres-beres | Nonton maraton',
    'Alarm {} bunyi jam enam pagi. Terus? | Langsung bangun | Tunda sekali | Tunda berkali-kali | Alarm apa?',
    'Camilan yang paling susah ditolak {}? | Gorengan | Cokelat | Keripik | Es krim',
    'Kalau {} jadi tokoh film, perannya apa? | Pahlawan | Si lucu | Si jenius | Penjahat yang ternyata baik',
    'Waktu nonton film sedih, {} biasanya…? | Nangis duluan | Nahan nangis | Sibuk ngemil | Malah ketawa',
    'Superpower yang bakal dipilih {}? | Terbang | Baca pikiran | Berhenti waktu | Teleportasi',
    'Kalau tersesat di jalan, {} bakal…? | Buka peta | Tanya orang | Jalan terus saja | Telepon seseorang',
    'Menu sarapan {} banget? | Nasi | Roti | Kopi atau teh saja | Nggak sarapan',
    'Kalau dapat uang kaget, {} paling dulu…? | Ditabung | Traktir orang | Belanja | Jajan enak',
    'Apa yang paling sering {} lupa taruh di mana? | HP | Kunci | Kacamata atau dompet | Nggak pernah lupa',
    'Musim hujan bikin {} pengin…? | Makan mi kuah | Tidur | Main hujan | Dengar lagu',
    'Peran {} waktu masak ramai-ramai? | Koki utama | Tukang potong | Tukang cicip | Tukang cuci piring',
    'Lagu apa yang paling mungkin {} nyanyikan di kamar mandi? | Lagu galau | Lagu semangat | Lagu iklan | Lagu karangan sendiri',
    'Kalau ada laba-laba di kamar, {} bakal…? | Teriak | Usir dengan berani | Pindah kamar | Diajak ngobrol',
    'Tempat liburan impian {}? | Pantai sepi | Kota besar | Pegunungan | Desa kecil',
    'Kebiasaan {} sebelum tidur? | Main HP | Baca buku | Dengar sesuatu | Langsung pulas',
    'Pelajaran sekolah yang paling disukai {}? | Olahraga | Seni | IPA atau Matematika | Jam istirahat',
    'Kalau jadi hewan sehari, {} pilih jadi apa? | Kucing | Burung | Lumba-lumba | Panda',
    'Kalau antre panjang, {} biasanya…? | Sabar menunggu | Main HP | Ngobrol sama orang | Pulang saja',
    'Rasa es krim pilihan {}? | Cokelat | Vanila | Stroberi | Rasa yang aneh-aneh',
    'Apa yang paling bikin {} semangat? | Musik | Pujian | Makanan | Tantangan',
    'Gaya {} waktu difoto? | Senyum manis | Muka konyol | Dua jari | Kabur dari kamera',
    'Waktu bosan, {} paling suka…? | Buka media sosial | Main game | Gambar atau menulis | Ngajak ngobrol',
    'Seberapa pedas makanan {}? | Tanpa cabai | Sedikit saja | Pedas mantap | Makin nangis makin enak',
    'Kalau {} buka warung, jualannya apa? | Kopi | Mi | Kue | Buku bekas',
    'Isi galeri HP {} paling banyak apa? | Foto orang | Foto makanan | Tangkapan layar | Foto hewan',
    'Kalau menang lomba, {} bakal…? | Teriak senang | Diam tapi bangga | Telepon keluarga | Traktir semua',
    'Cara {} belajar hal baru? | Tonton video | Baca dulu | Langsung coba | Minta diajari',
    'Suara apa yang paling menenangkan buat {}? | Hujan | Ombak | Lagu pelan | Kipas angin',
    'Kalau ada pesta, {} ada di mana? | Tengah lantai dansa | Dekat makanan | Ngobrol di pojok | Sudah pulang',
    'Warna yang paling {} banget? | Hitam atau putih | Biru atau hijau | Merah muda atau ungu | Kuning atau oranye',
    'Kalau harus pindah kota, {} paling kangen apa? | Makanannya | Orang-orangnya | Kamarnya | Suasananya',
    'Barang yang wajib ada di tas {}? | Camilan | Pengisi daya | Tisu | Botol minum',
    'Kalau HP tinggal dua persen, {} bakal…? | Panik cari colokan | Hemat baterai | Santai saja | Sempat balas chat dulu',
    'Acara TV yang bakal diikuti {}? | Lomba masak | Kuis | Petualangan | Lomba nyanyi',
    'Kalau dikasih mesin waktu, {} pergi ke mana? | Masa kecil | Zaman dinosaurus | Seratus tahun lagi | Kemarin saja',
    'Oleh-oleh yang paling {} suka? | Makanan | Gantungan kunci | Baju | Cerita perjalanannya',
    'Yang paling mungkin bikin {} telat? | Pilih baju | Ketiduran | Macet | Nggak pernah telat',
    'Kalau hujan turun waktu {} lagi jalan, reaksinya? | Lari berteduh | Buka payung | Jalan santai | Sekalian main air',
    'Minuman yang paling sering dipesan {}? | Kopi | Teh | Jus | Air putih',
    'Kalau {} bikin kanal video, isinya apa? | Masak-masak | Main game | Jalan-jalan | Curhat lucu',
    'Kemampuan rahasia yang {} pengin punya? | Main alat musik | Bicara banyak bahasa | Sulap | Menari',
    'Paling susah buat {} untuk…? | Bangun pagi | Memilih menu | Berhenti ngemil | Diam lama',
    'Kalau nonton horor, {} biasanya…? | Tutup mata | Berani banget | Ketawa terus | Nggak bakal mau',
    'Kue ulang tahun pilihan {}? | Cokelat | Keju | Buah | Diganti nasi tumpeng',
    'Kalau dapat hari libur tambahan, {} pilih hari apa? | Senin | Rabu | Jumat | Semua, dong',
  ]),
  pasangan: four([
    'Perhatian kecil yang paling {} suka? | Dikirimi pesan pagi | Didengarkan cerita | Dikirimi makanan | Dibuatkan sesuatu',
    'Kalau kita akhirnya ketemu, {} pengin ngapain dulu? | Peluk lama | Makan bareng | Jalan-jalan | Foto dulu',
    'Kencan jarak jauh favorit {}? | Nobar | Makan bareng lewat video | Main game | Telepon sampai ngantuk',
    'Kalau lagi kangen, {} biasanya…? | Langsung bilang | Kirim foto | Lihat chat lama | Diam tapi kelihatan',
    'Hadiah yang paling berkesan buat {}? | Surat | Barang yang berguna | Buatan tangan | Waktu berdua',
    'Kalau kita beda pendapat, {} biasanya…? | Ngobrol pelan-pelan | Butuh waktu dulu | Bercanda biar cair | Minta maaf duluan',
    'Panggilan sayang yang cocok buat {}? | Nama hewan lucu | Nama makanan | Nama biasa saja | Yang norak sekalian',
    'Momen berdua yang paling {} tunggu? | Ketemu langsung | Liburan bareng | Masak bareng | Malam tanpa buru-buru',
    'Lagu buat kita menurut {}, kira-kira yang…? | Manis dan pelan | Ceria | Dramatis | Lucu',
    'Kalau kita liburan, {} bagian apa? | Bikin rencana | Bawa camilan | Foto-foto | Ikut saja',
    'Apa yang bikin {} paling merasa disayang? | Kata-kata | Waktu | Bantuan kecil | Pelukan',
    'Kalau kita ikut lomba pasangan, {} jagonya di…? | Tebak lagu | Masak | Olahraga | Bikin orang ketawa',
    'Jam berapa {} paling senang ditelepon? | Pagi | Siang | Sore | Malam banget',
    'Kebiasaan kita yang paling {} suka? | Bercanda receh | Saling cerita hari ini | Nonton bareng | Diam bareng juga enak',
  ]),
  teman: four([
    'Peran {} di grup pertemanan? | Tukang ngajak | Tukang lucu | Penengah | Yang muncul tiba-tiba',
    'Kalau diajak kumpul mendadak, {} bakal…? | Langsung berangkat | Tanya siapa saja | Pikir-pikir dulu | Sudah pakai piama',
    'Waktu teman curhat, {} biasanya…? | Dengar dulu | Kasih saran | Bikin ketawa | Bawa makanan',
    'Stiker chat andalan {}? | Kucing | Muka kaget | Muka teman sendiri | Jempol',
    'Di perjalanan ramai-ramai, {} jadi apa? | Navigator | DJ | Yang tidur | Pembagi camilan',
    'Kalau main board game, {} itu…? | Ambisius banget | Main santai | Lupa aturan | Jago diam-diam',
    'Tempat kumpul pilihan {}? | Rumah | Kafe | Taman | Tempat makan murah',
    'Kalau kumpul, {} biasanya datang…? | Paling awal | Tepat waktu | Sedikit telat | Masih di jalan, katanya',
    'Kalau teman ulang tahun, {} yang…? | Bikin kejutan | Patungan | Kirim ucapan panjang | Ingat besoknya',
    'Bahan obrolan yang nggak ada habisnya buat {}? | Film dan serial | Makanan | Cerita lama | Teori aneh',
    'Kalau kita satu tim kuis, {} pegang soal apa? | Musik | Film | Sejarah | Soal asal tebak',
    'Kalau kita buka usaha bareng, {} jadi apa? | Bos | Bagian ide | Bagian keuangan | Bagian mencicipi',
    'Balasan chat {} biasanya…? | Cepat dan singkat | Panjang lengkap | Stiker saja | Besok, ya',
    'Kalau kita terdampar di pulau, {} bakal…? | Bikin tempat berteduh | Cari makanan | Bikin rakit | Berjemur dulu',
  ]),
}

// Truth or dare: one line a card. A dare works in front of a camera, sitting in a bedroom.
const lines = (text) => text.trim().split('\n').map((line) => ({ text: line.trim() }))
const jujur = {
  semua: lines(`
    Apa hal konyol terakhir yang bikin kamu ketawa sendirian?
    Makanan apa yang dulu kamu benci, sekarang malah suka?
    Lagu apa yang diam-diam kamu hafal dari awal sampai akhir?
    Film apa yang katanya bagus, tapi kamu ketiduran?
    Apa kebiasaan kecilmu yang menurutmu agak aneh?
    Apa cita-citamu waktu masih kecil?
    Kapan terakhir kali kamu pura-pura paham padahal nggak?
    Apa barang paling nggak berguna yang pernah kamu beli?
    Siapa tokoh kartun favoritmu dulu, dan kenapa?
    Apa hal yang kamu bisa, tapi jarang orang tahu?
    Kalau boleh makan satu menu saja selama sebulan, kamu pilih apa?
    Apa kata yang paling sering kamu salah ketik?
    Hal kecil apa yang bikin harimu langsung enak?
    Apa mimpi paling aneh yang masih kamu ingat?
    Aplikasi apa yang paling lama kamu buka minggu ini?
    Apa pujian yang masih kamu ingat sampai sekarang?
    Kamu lebih takut kecoa terbang atau presentasi? Ceritakan.
    Apa hal yang selalu kamu tunda-tunda?
    Bau apa yang langsung mengingatkanmu ke masa kecil?
    Kalau hidupmu punya lagu pembuka, lagunya apa?
    Apa hal lucu yang pernah terjadi waktu kamu video call?
    Kapan terakhir kali kamu bangga sama diri sendiri?
    Tontonan apa yang kamu ulang terus dan nggak bosan?
    Apa keputusan mendadak yang ternyata seru?
    Benda apa di kamarmu yang paling punya cerita?
    Apa yang paling kamu suka dari dirimu?
    Kalau bisa jago satu hal besok pagi, kamu pilih apa?
    Apa jajanan masa sekolah yang paling kamu kangenin?
    Nama panggilan apa yang pernah kamu punya?
    Apa hal yang bikin kamu gampang terharu?
  `),
  pasangan: lines(`
    Apa kesan pertamamu waktu kita baru kenal?
    Kapan terakhir kali kamu senyum lihat chat dariku?
    Apa kebiasaanku yang menurutmu lucu?
    Lagu apa yang bikin kamu ingat aku?
    Obrolan kita yang mana yang paling kamu ingat?
    Apa hal kecil dariku yang bikin kamu merasa disayang?
    Kalau aku ada di sebelahmu sekarang, kita ngapain?
    Foto kita yang mana yang paling kamu suka?
  `),
  teman: lines(`
    Apa kesan pertamamu ke orang-orang di ruang ini?
    Siapa di sini yang paling mungkin jadi terkenal, dan karena apa?
    Kejadian bareng kita yang mana yang paling bikin kamu ketawa?
    Apa kebiasaan baik teman di sini yang pengin kamu tiru?
    Kalau kita bikin band, namanya apa dan siapa pegang apa?
    Siapa di sini yang paling cocok jadi teman perjalanan jauh?
    Apa hal seru yang pengin kamu lakukan bareng geng ini?
    Stiker chat siapa di sini yang paling juara?
  `),
}
const tantangan = {
  semua: lines(`
    Tirukan satu adegan film tanpa suara, yang lain menebak judulnya.
    Bicara seperti pembawa berita soal apa yang ada di mejamu.
    Tunjukkan benda paling lucu yang bisa kamu raih tanpa berdiri.
    Bikin tiga ekspresi: kaget, ngantuk, dan jatuh cinta sama gorengan.
    Nyanyikan nama makanan favoritmu pakai nada lagu apa saja.
    Menari pakai tangan saja selama sepuluh detik.
    Tirukan suara tiga hewan, yang lain menebak.
    Jelaskan film favoritmu dalam lima kata.
    Jadi patung sampai ada yang ketawa, paling lama dua puluh detik.
    Gambar kucing dalam sepuluh detik, lalu tunjukkan ke kamera.
    Ngobrol pakai suara robot sampai giliranmu berikutnya.
    Promosikan benda di dekatmu seperti lagi jualan langsung.
    Pakai benda terdekat sebagai topi sampai giliran berikutnya.
    Bikin pantun dadakan soal nonton bareng.
    Bilang "kelapa diparut, kepala digaruk" tiga kali, cepat.
    Tunjukkan gaya bangun tidurmu yang paling dramatis.
    Ceritakan harimu seperti cuplikan film laga.
    Tiru gaya duduk salah satu orang di ruang ini.
    Main bayangan tangan di dinding, yang lain menebak bentuknya.
    Kasih tepuk tangan paling meriah buat dirimu sendiri.
    Bikin suara efek waktu kamu menggerakkan tangan pelan-pelan.
    Tutup mata dan gambar rumah, lalu pamerkan hasilnya.
    Jadi komentator bola untuk orang yang lagi minum atau ngemil.
    Tunjukkan wajah paling serius selama lima belas detik.
    Ucapkan selamat ulang tahun ke benda di sebelahmu.
    Berpose seperti di poster film horor, lalu film komedi.
    Tebak-tebakan receh: kasih satu yang paling garing.
    Seimbangkan bantal kecil atau buku tipis di kepala lima detik sambil duduk.
    Kirim satu emoji di chat yang menggambarkan dirimu hari ini.
    Bikin salam rahasia lewat kamera dan ajari yang lain.
  `),
  pasangan: lines(`
    Bikin bentuk hati dengan cara yang belum pernah kamu coba.
    Kasih tiga pujian ke pasanganmu dalam sepuluh detik.
    Tirukan cara pasanganmu ketawa, dengan penuh sayang.
    Sentuhkan jarimu ke kamera, pasanganmu ikut dari sana.
    Karang panggilan sayang baru yang paling konyol.
    Nyanyikan satu baris lagu yang cocok buat kalian berdua.
    Tatap kamera berdua, yang ketawa duluan kalah.
    Ceritakan kencan impian kalian dalam tiga kalimat.
  `),
  teman: lines(`
    Bikin nama tim untuk semua orang di ruang ini.
    Kasih penghargaan lucu ke setiap orang di sini, yang bikin senang.
    Semua adu tatap, yang ketawa duluan kalah.
    Bikin gerakan andalan geng dan ajak semua ikut.
    Tirukan salam khas satu teman di sini, yang lain menebak siapa.
    Karang iklan sepuluh detik soal betapa serunya geng ini.
    Pimpin ombak stadion dari kamera ke kamera.
    Ajak semua pose sampul album, lalu hitung sampai tiga.
  `),
}

// Deep talk: one card at a time, from light to deep. Everybody may pass, so ask openly and gently.
const ringan = {
  semua: lines(`
    Apa hal baik yang terjadi hari ini, sekecil apa pun?
    Kalau besok bebas dari semua kewajiban, harimu bakal seperti apa?
    Tempat mana yang selalu bikin kamu tenang?
    Apa yang lagi kamu suka banget akhir-akhir ini?
    Musim atau cuaca apa yang paling cocok sama kepribadianmu?
    Cerita film mana yang paling mirip hidupmu?
    Apa makanan yang rasanya seperti pulang?
    Apa hal sederhana yang menurutmu mewah?
    Kalau bisa ngobrol dengan siapa saja selama satu jam, kamu pilih siapa?
    Kebiasaan pagi apa yang pengin kamu punya?
    Apa hal terakhir yang kamu pelajari dan bikin kagum?
    Lagu apa yang menemani minggumu?
    Hobi apa yang pengin kamu coba tahun ini?
    Apa yang bikin rumah terasa seperti rumah buatmu?
    Kalau hari ini jadi warna, warnanya apa?
    Siapa orang yang baru-baru ini baik padamu?
    Apa rencana kecil yang kamu tunggu-tunggu?
    Benda apa yang bakal kamu simpan sampai tua?
  `),
  pasangan: lines(`
    Apa bagian favoritmu dari hari-hari kita?
    Hal apa yang pengin kita coba bareng bulan ini?
    Kapan kamu merasa kita kompak banget?
    Film apa yang wajib kita tonton berikutnya, dan kenapa?
    Apa kebiasaan kecil kita yang jangan sampai hilang?
    Kota mana yang pengin kamu datangi berdua?
  `),
  teman: lines(`
    Apa hal yang paling kamu suka dari kumpul begini?
    Kenangan bareng mana yang paling sering kamu ceritakan ke orang?
    Kalau kita liburan bareng, kamu pengin ke mana?
    Apa yang bikin seseorang enak diajak berteman?
    Hal apa yang pengin kamu ajarkan ke teman-teman di sini?
    Tradisi apa yang seru kalau kita bikin bareng?
  `),
}
const hangat = {
  semua: lines(`
    Apa hal yang dulu terasa berat, sekarang bisa kamu ceritakan sambil senyum?
    Siapa yang paling berpengaruh pada caramu melihat hidup?
    Kapan kamu merasa paling jadi diri sendiri?
    Apa nasihat yang masih kamu pegang sampai sekarang?
    Apa yang kamu syukuri dari dirimu setahun terakhir?
    Bagaimana cara orang tahu kalau kamu lagi capek?
    Apa bentuk dukungan yang paling membantu buatmu?
    Hal apa yang pengin kamu lakukan lebih sering?
    Apa arti hari yang baik menurutmu?
    Kebaikan orang asing apa yang masih kamu ingat?
    Apa hal yang kamu percaya sekarang, tapi dulu nggak?
    Kapan terakhir kali kamu berani mencoba sesuatu yang baru?
    Apa yang biasanya kamu lakukan untuk menghibur diri?
    Hal apa dari masa kecilmu yang pengin kamu jaga?
    Apa yang bikin kamu merasa didengar?
    Kalau bisa berterima kasih ke satu orang malam ini, siapa dan untuk apa?
    Apa yang lagi kamu usahakan pelan-pelan?
    Suasana seperti apa yang bikin kamu gampang cerita?
  `),
  pasangan: lines(`
    Kapan jarak terasa paling dekat buat kita?
    Apa yang kamu pelajari tentang dirimu sejak bareng aku?
    Hal apa yang bikin kamu tenang waktu kita lagi jauh?
    Apa cara terbaik menemani kamu waktu harimu berat?
    Momen kecil mana yang bikin kamu yakin sama kita?
    Apa yang pengin kamu dengar lebih sering dariku?
  `),
  teman: lines(`
    Kapan kamu merasa benar-benar ditolong teman?
    Apa yang berubah dari caramu berteman dibanding dulu?
    Kebaikan teman di sini mana yang belum sempat kamu bilang terima kasih?
    Apa yang bikin kamu nyaman jadi diri sendiri di sebuah kelompok?
    Bagaimana kamu suka ditemani waktu lagi nggak semangat?
    Pertemanan seperti apa yang pengin kamu punya sampai tua?
  `),
}
const dalam = {
  semua: lines(`
    Kalau bertemu dirimu lima tahun lalu, apa yang mau kamu bilang?
    Hidup seperti apa yang kamu sebut cukup?
    Apa hal yang pengin orang ingat tentang kamu?
    Kapan kamu sadar bahwa kamu sudah tumbuh?
    Apa harapan yang belum banyak kamu ceritakan?
    Apa yang membuatmu terus jalan waktu keadaan lagi susah?
    Apa arti memaafkan menurutmu?
    Hal apa yang lagi kamu belajar terima dari dirimu?
    Apa yang paling berharga buatmu dan nggak bisa dibeli?
    Kalau rasa takut gagal hilang sehari, apa yang bakal kamu coba?
    Nilai apa yang pengin kamu pegang seumur hidup?
    Apa pertanyaan yang jawabannya masih kamu cari?
    Seperti apa rasa pulang menurutmu?
    Apa yang kamu pengin lebih sabar soal dirimu sendiri?
    Perubahan apa di hidupmu yang ternyata membawa hal baik?
    Kapan kamu merasa hidup lagi pas-pasnya?
    Apa mimpi yang masih kamu simpan baik-baik?
    Kalau menulis surat untuk dirimu sepuluh tahun lagi, kalimat pertamanya apa?
  `),
  pasangan: lines(`
    Apa arti rumah kalau dibayangkan berdua?
    Hal apa yang pengin kita jaga walau semuanya berubah?
    Apa yang bikin kamu merasa aman bersama seseorang?
    Seperti apa hari biasa kita lima tahun lagi dalam bayanganmu?
    Bagaimana kita bisa saling dukung mimpi masing-masing?
    Apa yang pengin kamu ucapkan ke aku, tapi sering kelewat?
  `),
  teman: lines(`
    Apa arti sahabat buatmu sekarang?
    Bagaimana kamu tahu seseorang bisa dipercaya?
    Pelajaran apa yang kamu dapat dari pertemanan yang berubah?
    Apa yang pengin kamu ucapkan ke teman-teman di sini malam ini?
    Kalau kita masih berkumpul dua puluh tahun lagi, kamu berharap apa?
    Kapan kehadiran teman paling berarti buatmu?
  `),
}

// Draw and guess: things most people can draw in a minute, without writing
const words = (text) => text.split(/[|\n]/).map((word) => ({ text: word.trim() })).filter((word) => word.text)
const gambar = {
  semua: words(`
    kucing | kelinci | gajah | jerapah | kura-kura | siput | kupu-kupu | lebah | ikan | gurita | kepiting
    bebek | ayam | burung hantu | pinguin | ular | katak | buaya | sapi | domba | panda | landak | paus | hiu
    semut | laba-laba | unta | zebra | kelelawar | dinosaurus | pisang | semangka | nanas | stroberi | anggur
    ceri | durian | kelapa | wortel | jagung | cabai | jamur | labu | tomat | alpukat | donat | es krim | pizza
    burger | mi kuah | telur ceplok | sate | tumpeng | kerupuk | kue ulang tahun | roti tawar | permen | popcorn
    kentang goreng | teh celup | kopi panas | es kelapa muda | martabak | ketupat | nasi bungkus | matahari
    bulan sabit | bintang jatuh | awan | hujan | petir | pelangi | gunung berapi | pantai | ombak | air terjun
    pulau | pohon kelapa | bunga matahari | kaktus | daun | sarang burung | salju | api unggun | planet | rumah
    tenda | istana | jembatan | mercusuar | menara | candi | sekolah | rumah sakit | bioskop | warung
    kolam renang | taman bermain | kincir angin | pasar malam | mobil | sepeda | motor | kereta api
    kapal layar | pesawat terbang | helikopter | roket | balon udara | becak | bus | truk | perahu karet
    skuter | kapal selam | payung | kacamata | topi | sepatu | sandal jepit | kaus kaki | sarung tangan
    tas ransel | dasi | jam dinding | jam tangan | lampu meja | kipas angin | kulkas | televisi | kamera
    telepon | gitar | piano | drum | terompet | angklung | gunting | pensil | buku | kunci | gembok | ember
    sapu | sikat gigi | sabun | cermin | bantal | kasur | kursi goyang | meja makan | tangga | jendela | lilin
    balon | layang-layang | gasing | bola basket | raket | catur | dadu | robot | boneka | mahkota | harta karun
    putri duyung | naga | hantu | alien | penyihir | bajak laut | astronaut | badut | koki | dokter
    pemadam kebakaran | petani | manusia salju | superhero | tidur | menangis | tertawa | berenang | memancing
    bersepeda | menyanyi | menari | mandi | mendaki gunung | antre tiket | piknik | main hujan
    ketiduran di sofa
  `),
  pasangan: words(`
    video call | surat cinta | buket bunga | cincin | pelukan | pegangan tangan | makan malam berdua
    payung berdua | jalan-jalan sore | foto berdua | baju kembaran | nonton di sofa | kencan pertama
    stasiun kereta | dansa | cokelat hati | kangen | naik motor berdua | lihat bintang | sarapan di kasur
    kejutan ulang tahun | gelang kembaran | es krim berdua | boneka beruang | jemput di bandara
  `),
  teman: words(`
    karaoke | main kartu | nobar bola | grup chat | kemah bareng | swafoto ramai-ramai | patungan pizza
    lomba makan kerupuk | tarik tambang | petak umpet | lompat tali | main monopoli | arisan | konser musik
    naik roller coaster | main futsal | bakar jagung | geng sepeda | rebutan remote | tos bareng | bertukar kado
    perang bantal | cerita hantu | tertawa sampai nangis | foto wisuda
  `),
}

export const decks = { pilih, kenal, jujur, tantangan, ringan, hangat, dalam, gambar }
