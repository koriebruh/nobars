// The questions of "Main bareng" (rules in referee.mjs). Every deck has cards for everybody (`semua`)
// and cards for one mode. A mode needs at least 60 cards per game; tests/play.mjs counts them.
// Keep them safe for teenagers: nothing sexual, humiliating or dangerous, no pressure to tell a
// secret, and no assumption about anybody's gender or orientation.

// This or That: two options, chosen in secret
const two = (list) => list.map((line) => ({ options: line.split(' | ') }))
const pilih = {
  semua: two([
    '🍳 Ceplok setengah matang | 🥚 Dadar tebal ala Padang',
    '🍗 Paha paling gede | 🐔 Semua kulitnya',
    '🥟 Gorengan pakai rawit | 🥜 Gorengan pakai sambal kacang',
    '🧊 Es teh tawar | 🍵 Teh anget manis banget',
    '🍚 Nasi kena kuah semua | 🥣 Kuah dipisah',
    '🍜 Mi agak keras | 🍜 Mi sampai mekar',
    '🌽 Bakwan jagung | 🥬 Bakwan sayur',
    '🍫 Martabak cokelat kacang | 🧀 Martabak keju susu',
    '🍞 Pinggiran roti dulu | 🍞 Tengahnya dulu',
    '🥄 Es krim digigit | 👅 Es krim dijilat',
    '🍌 Pisang goreng | 🍠 Ubi goreng',
    '🥔 Kentang lembek berbumbu | 🍟 Kentang garing polos',
    '🥡 Nasi padang dibungkus | 🍽️ Makan di tempat',
    '🍲 Bakso urat segede kepalan | 🥚 Bakso isi telur',
    '🌶️ Sambal matah | 🧄 Sambal bawang',
    '📱 HP 2%, sinyal penuh | 📶 HP penuh, sinyal satu',
    '🎧 Earphone mati sebelah | 🔊 Speaker kresek-kresek',
    '⏰ Alarm tiap lima menit | 🐓 Sekali, kenceng banget',
    '🛌 Bantal tipis dua | ☁️ Bantal tebal satu',
    '🦟 Satu nyamuk di kamar | 🦎 Cicak pas di atas kepala',
    '🌧️ Jemuran kehujanan | 👟 Sepatu masuk got',
    '🧦 Kaus kaki melorot | 👕 Label baju bikin gatel',
    '🚿 Air dingin, deres | 🛁 Air hangat, kecil banget',
    '🪑 Kursi bunyi tiap gerak | 🪭 Kipas berdecit semalaman',
    '🪟 Kamar terang tapi panas | ❄️ Kamar adem tanpa jendela',
    '🛵 Ojol ngajak ngobrol | 🎶 Ojol nyetel dangdut',
    '🚌 Ketiduran sampai terminal | 🚏 Turun kecepetan 2 km',
    '🚆 Duduk mundur di jendela | 💺 Hadap depan di lorong',
    '🗺️ Jalan muter tapi lancar | 🚦 Jalan dekat banyak lampu',
    '🛍️ Antre lama di kasir | 🛒 Balik lagi ada yang lupa',
    '🎞️ Tahu ending, lupa judul | 🎬 Ingat judul, lupa isi',
    '👻 Hantu muncul siang bolong | 🌑 Layar gelap, ada napas',
    '🎤 Hafal lirik, nada lari | 🎵 Nada pas, lirik ngarang',
    '📺 Iklan pas lagi seru | ⏳ Macet pas mau tamat',
    '🎮 Menang hoki | 🥈 Kalah tipis main bagus',
    '💬 Dibaca doang | 👍 Dibales jempol',
    '🎙️ VN empat menit | 📲 Chat 40 baris',
    '🙃 Salah kirim stiker | ⌨️ Salah ketik nama',
    '📸 Kamera lupa dimatiin | 🎙️ Ngomong lama pas mute',
    '🖼️ Hapus semua meme | 📂 Hapus semua unduhan',
    '🧳 Bawa segalanya, berat | 🎒 Tas enteng, ada yang lupa',
    '🎡 Bianglala pas senja | 🎢 Naik kora-kora malam',
    '🎂 Ultah pas libur panjang | 📅 Ultah bareng sahabat',
    '🏠 Kos dekat, tembok tipis | 🚲 Kos jauh, kamar luas',
    '🛏️ Kasur tingkat atas | 🪜 Kasur tingkat bawah',
    '🐈 Kucing tidur di laptop | 🐕 Anjing nyolong sandal',
    '🕶️ Bisa lihat tembus kabut | 👂 Bisa dengar dari jauh',
    '🛗 Lift berhenti tiap lantai | 🪜 Tangga sampai lantai enam',
    '🥥 Es kelapa pakai gula merah | 🍋 Es kelapa pakai jeruk',
    '🎁 Kado kejutan | 🛍️ Pilih kadonya sendiri',
  ]),
  pasangan: two([
    '💌 Surat nyelip di buku | 🎧 Pesan suara sebelum tidur',
    '🍿 Nonton sambil bisik-bisik | 🤫 Bahas pas film habis',
    '🛵 Boncengan ke alun-alun | 🚶 Jalan kaki keliling pasar',
    '💞 Nama kontak pakai hati | 🥟 Nama kontak pakai nama jajan',
    '📹 Ditungguin sampai tidur | 🌅 Dibangunin pakai telepon',
    '🥣 Disisihin lauk favorit | 🍊 Dikupasin jeruk',
    '🎨 Digambarin jelek tapi niat | 📷 Difotoin candid terus',
    '🧥 Tukeran jaket | 👕 Bikin kaus kembaran',
    '📆 Ketemu sebentar tiap sore | 🗓️ Seharian tiap Minggu',
    '🫶 Gandengan tangan | 💪 Gandeng lengan',
    '🛤️ Jemput di stasiun | 🧳 Kasih kejutan di depan kos',
    '🤫 Pacaran diam-diam di kelas | 📣 Sekelas ikut nyomblangin',
    '🧩 Nyusun puzzle berdua | 🌱 Rawat tanaman bareng',
    '🎼 Dibikinin lagu receh | 📖 Jadi tokoh di ceritanya',
    '💬 Chat manis tiba-tiba | ☎️ Telepon cuma bilang kangen',
    '🍧 Satu es dua sendok | 🍨 Pesan beda, tukeran',
  ]),
  teman: two([
    '🃏 Main kartu di teras | 🏸 Badminton di gang',
    '🛋️ Kos jadi markas | 🛵 Selalu kebagian nyamperin',
    '📋 Jadi ketua kelompok | 🎤 Maju presentasi sendirian',
    '🤳 Satu foto rapi | 🎞️ Seratus foto kocak',
    '🎶 Teman kos hobi nyanyi | 🐦 Tetangga pelihara burung',
    '📱 Grup rame jam dua pagi | 🕸️ Grup sepi pas ditanya',
    '🎯 Satu tim sama jagoan | 🎪 Satu tim sama pelawak',
    '🏕️ Kemah di halaman | 🛌 Gelar kasur di ruang tamu',
    '🚙 Nyetir, bebas pilih lagu | 🗺️ Duduk depan, baca peta',
    '🎲 Main pakai aturan resmi | 📝 Aturan bikin sendiri',
    '📚 Sebangku sama si rajin | 😆 Sebangku sama si usil',
    '🍕 Patungan satu loyang | 🍢 Jajan sendiri terus barter',
    '🏆 Juara lomba antarkelas | 📢 Suporter paling berisik',
    '🎭 Pentas drama satu geng | 🥁 Bikin band modal nekat',
    '🕹️ Mabar tiap malam | ⚽ Futsal tiap minggu',
    '🚲 Konvoi sepeda pagi | 🌙 Nongkrong habis magrib',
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
    'Di warteg, {} nunjuk lauk apa dulu? | Orek tempe | Ayam balado | Telur dadar | Kikil',
    'Kalau {} bikin mi, bumbunya ditaruh di mana? | Di mangkuk | Di panci | Di atas mi matang | Beda tiap masak',
    'Ada kaleng biskuit. {} curiga isinya apa? | Alat jahit | Rengginang | Recehan | Biskuit beneran',
    'Pas makan soto, {} paling banyak nambahin apa? | Kecap | Jeruk nipis | Sambal | Kuah lagi',
    'Jam sebelas malam, {} kepikiran makan apa? | Nasi goreng | Seblak | Roti bakar | Sisa lauk siang',
    'Yang {} cari di tukang roti keliling apa? | Roti sisir | Roti sosis | Cokelat lumer | Isi kelapa',
    'Nasi gorengnya banyak timun. {} apain timunnya? | Makan duluan | Singkirin | Gigit tiap suap | Simpan buat terakhir',
    'Pas di kondangan, {} antre di mana dulu? | Sate | Es puter | Prasmanan | Siomay',
    'Biasanya apa yang {} sisain di piring? | Tangkai cabai | Remah gorengan | Bawang goreng | Bersih licin',
    'Minuman {} kalau lagi panas banget apa? | Es jeruk | Air putih dingin | Es kopi susu | Es cincau',
    'Begitu sampai rumah, tas {} mendarat di mana? | Lantai | Kasur | Kursi | Gantungan',
    'Kalau listrik mati, {} paling ribet soal apa? | Panas | Takut gelap | Wi-Fi mati | Baterai menipis',
    'Pakaian yang udah dipakai sekali {} taruh mana? | Sandaran kursi | Keranjang cucian | Belakang pintu | Lipat lagi',
    'Kalau {} kelamaan di kamar mandi, biasanya lagi apa? | Keramas | Bengong | Konser | Nikmatin air',
    'Kalau susah tidur, {} biasanya ngapain? | Balik bantal | Cek jam terus | Baca komik | Dengerin lagu',
    'Di kamar baru, {} ngecek apa dulu? | Colokan | Empuknya kasur | Kunci pintu | Pemandangan',
    'Bunyi apa yang bisa bikin {} langsung bangun? | Piring jatuh | Paket datang | Pintu diketuk | Susah bangun',
    'Di depan cermin lift, {} ngapain? | Rapihin rambut | Benerin kerah | Foto dulu | Pasang muka datar',
    'Kalau {} nyuci sepatu, biasanya gara-gara apa? | Mau pergi jauh | Udah bau | Kena lumpur | Lagi rajin aja',
    'Saat hujan deras, {} paling suka bau apa? | Tanah basah | Mi rebus | Minyak kayu putih | Kopi panas',
    'Di chat, {} ketawanya gimana? | wkwkwk | HAHAHA | Pakai emoji nangis | Kirim stiker',
    'Ada nomor asing nelepon, {} ngapain? | Angkat tanpa suara | Tunggu chat | Tolak | Langsung halo',
    'Habis nonton tutorial, {} biasanya sampai tahap mana? | Cari bahan | Langkah pertama | Tengah jalan | Sampai jadi',
    'Pas memori penuh, {} hapus apa dulu? | Video konser | Screenshot | Aplikasi | Unduhan',
    'Kalau {} bikin status, biasanya isinya apa? | Potongan lagu | Foto makanan | Keluhan | Jarang bikin',
    'Ada typo di chat kemarin, {} bakal gimana? | Ralat sekarang | Hapus | Biarin aja | Ketawain sendiri',
    'Kolom komentar dibuka. {} cari apa? | Yang terbaru | Yang paling rame | Yang ribut | Penjelasan',
    'Pas iklan nggak bisa dilewatin, {} ngapain? | Baca chat | Ikut nyanyi | Tatap tombol lewati | Ambil minum',
    'Bagian film yang suka {} ulang apa? | Adegan berantem | Dialog lucu | Pas lagunya masuk | Yang tadi kelewat',
    'Lagu yang {} hafal di luar kepala biasanya dari mana? | Kartun pagi | Iklan | Radio di jalan | Video pendek',
    'Di lampu merah, mata {} ke mana? | Hitung mundur | Tulisan di truk | Jajanan pinggir jalan | Langit',
    'Di bus kosong, {} duduknya di mana? | Belakang sopir | Paling belakang | Tengah | Dekat pintu keluar',
    'Lagi jalan, {} sadar salah arah. Terus gimana? | Putar balik santai | Pura-pura ditelepon | Mampir dulu | Cari jalan tembus',
    'Pas liburan, {} paling sering motret apa? | Kucing lokal | Bangunan | Diri sendiri | Makanan',
    'Di pasar malam, {} penasaran sama apa? | Rumah hantu | Lempar gelang | Tong setan | Arum manis',
    'Kalau {} buka warung, jam berapa bukanya? | Habis subuh | Menjelang siang | Sore | Pas bangun',
    'Pas ke pantai, {} sibuk apa? | Cari kerang | Main ombak | Jaga tas | Bikin istana pasir',
    'Di toko buku, {} bisa lama di rak mana? | Komik | Novel | Alat tulis | Buku diskon',
    'Yang paling {} ingat dari zaman SD apa? | Jajanan | Nama guru | Denah kelas | Lagu senam',
    'Kalau ada kuis dadakan, {} jago bagian apa? | Tebak lagu | Hitung cepat | Bendera negara | Tebak gambar',
    'Pas lagi gugup, tangan {} ngapain? | Mainin jari | Pegang HP | Masuk saku | Garuk kepala',
    'Kalau lihat kucing di jalan, {} manggilnya apa? | Pus | Meng | Ck ck ck | Cuma lirik',
    'Dapat kardus gede, {} mau bikin apa? | Rumah kucing | Tempat barang | Kostum robot | Langsung lipat',
    'Kalau {} jadi hantu, paling betah di mana? | Gudang sekolah | Bioskop | Pohon mangga | Kamar sendiri',
    'Seandainya punya toko, {} mau jual apa? | Bunga | Baju bekas | Kue | Mainan',
    'Di lomba tujuh belasan, {} daftar yang mana? | Balap karung | Makan kerupuk | Tarik tambang | Jadi panitia',
    'Kalau {} bisa jago satu alat musik, pilih apa? | Gitar | Drum | Piano | Suling',
    'Pas cerita seru, bagian mana yang suka {} lupa? | Nama orang | Urutan kejadian | Tadi sampai mana | Mau cerita apa',
  ]),
  pasangan: four([
    'Dulu {} cari alasan buat chat pakai apa? | Tanya tugas | Balas status | Kirim meme | Langsung kenalan',
    'Kalau lagi kangen, {} paling sering ngapain? | Baca chat lama | Minta telepon | Kirim foto | Bilang terus terang',
    'Pas ketemu setelah lama pisah, {} bakal gimana? | Salting | Langsung peluk | Banyak omong | Senyum doang',
    'Pas kencan pertama, {} paling lama milih apa? | Baju | Tempat | Topik obrolan | Parfum',
    'Waktu difoto pacar, {} paling sering protes apa? | Kurang tinggi | Belum siap | Terlalu dekat | Kok cuma satu',
    'Di telepon, {} paling berat bilang apa? | Aku salah | Udah dulu ya | Aku cemburu | Aku mau dimanja',
    'Sebutan buat pacar yang paling cocok buat {} apa? | Sayang | Nama pendek | Panggilan ngawur | Nama lengkap',
    'Kalau dibuatin bekal, {} paling senang nemu apa? | Catatan tangan | Nasi bentuk hati | Sambal favorit | Porsi dobel',
    'Pas pacar potong rambut, {} sadarnya kapan? | Sekali lihat | Pas lihat foto lama | Dikasih kode | Harus dikasih tahu',
    'Buat {} enaknya merayakan hari jadian gimana? | Kencan kayak dulu | Tukar surat | Makan besar | Ucapin aja',
    'Kalau {} bikin album berdua, foto depannya apa? | Foto pertama | Foto paling rapi | Foto ngakak | Foto dari belakang',
    'Kalau hujan pas jalan berdua, {} neduh di mana? | Minimarket | Halte | Warung kopi | Bawah payung',
    'Kalau pacar ngambek, {} biasanya mulai dari mana? | Tanya langsung | Tunggu dulu | Kirim lelucon | Minta maaf dulu',
    'Kalau punya kafe berdua, {} mau bagian apa? | Racik minuman | Pilih lagu | Desain tempat | Pegang kas',
  ]),
  teman: four([
    'Kalau grup mendadak rame, {} muncul buat apa? | Minta rangkuman | Ikut manas-manasin | Baca dari awal | Kirim stiker',
    'Pas kerja kelompok, {} biasanya pegang apa? | Desain slide | Cari sumber | Ngetik laporan | Nagih bagian teman',
    'Kalau diajak pergi besok, {} nanya apa dulu? | Siapa aja? | Jam berapa? | Naik apa? | Habis berapa?',
    'Buat acara bakar-bakaran, {} kebagian apa? | Kipas arang | Oles bumbu | Tes kematangan | Dokumentasi',
    'Kalau kalah main, alasan {} apa? | Baru pemanasan | Tombolnya macet | Lawannya jago | Sengaja ngalah',
    'Begitu masuk tempat karaoke, {} ngapain? | Borong antrean lagu | Cari tamborin | Atur AC | Pesan minum',
    'Kalau {} jadi admin grup, foto grupnya apa? | Foto sekelas | Meme basi | Logo buatan sendiri | Bawaan aplikasi',
    'Pas nginep rame-rame, {} tidur di mana? | Dekat kipas | Pojokan | Tengah kerumunan | Mana aja yang sisa',
    'Di foto satu geng, {} paling gampang dicari dari apa? | Pose jari | Nyempil di belakang | Senyum lebar | Merem',
    'Kalau main detektif, {} paling jago apa? | Cari petunjuk | Gertak lawan | Pura-pura polos | Ngarang teori',
    'Di kantin penuh, {} duluan ngapain? | Tandain kursi | Titip beli | Ajak pindah | Ikut antre',
    'Teman ulang tahun, {} biasanya ngucapin kapan? | Tengah malam | Pagi | Nunggu diingetin | Pas ketemu',
    'Pas nobar bola, {} teriak gara-gara apa? | Gol | Wasit | Peluang gagal | Ikutan yang lain',
    'Ada teman pindahan kos, {} bantu bagian apa? | Angkat kardus | Bungkus barang | Susun perabot | Beresin kos lama',
  ]),
}

// Truth or dare: one line a card. A dare works in front of a camera, sitting in a bedroom.
const lines = (text) => text.trim().split('\n').map((line) => ({ text: line.trim() }))
const jujur = {
  semua: lines(`
    Waktu bilang “otw”, kamu sebenernya baru sampai mana?
    Chat macam apa yang kamu baca dari notifikasi doang?
    Apa yang kamu ketik panjang-panjang terus hapus lagi?
    Terakhir pura-pura sibuk biar nggak disuruh apa?
    Lagu apa yang kamu putar terus tapi malu kalau kedengeran?
    Makanan apa yang suka kamu umpetin biar nggak diminta?
    Kebohongan apa yang kamu percaya kelamaan waktu kecil?
    Pas nyanyi, lirik mana yang selama ini kamu salah denger?
    Kamu pernah latihan ngomong apa di depan kaca?
    Barang apa yang kamu simpan karena “nanti kepakai”?
    Alasan paling ngaco kamu buat nggak olahraga apa?
    Pas mati lampu, benda apa yang pernah kamu kira hantu?
    Pernah sok ngerti pas orang lagi bahas apa?
    Pas sadar yang disapa bukan kamu, tanganmu pura-pura ngapain?
    Apa yang niatnya kamu tonton sebentar tahu-tahu udah pagi?
    Dulu kamu ngeledekin orang yang ngapain, eh sekarang ikutan?
    Kapan terakhir kamu ketawa di saat yang salah?
    Kamu pernah bela-belain antre buat apa terus nyesel?
    Kalau sendirian di rumah, kamu suka ngomong sama apa?
    Jajanan apa yang bungkusnya kamu buka sebelum sampai rumah?
    Apa yang pernah kamu cari padahal lagi kamu pegang?
    Kamu pernah salah panggil orang pakai sebutan apa?
    Kamu pernah pura-pura tidur pas siapa masuk kamar? Kenapa?
    Foto profil zaman dulu yang paling niat gayanya gimana?
    Apa yang kamu tunda berhari-hari padahal cuma lima menit?
    Udah serapi apa kamu waktu mutusin buat nggak jadi pergi?
    Bau aneh apa yang diam-diam kamu suka?
    Apa yang kamu hafal gara-gara keseringan denger tetangga?
    Terakhir kamu menang debat di kepala soal apa?
    Barang apa yang kamu sayang banget sampai nggak dipakai?
  `),
  pasangan: lines(`
    Pas awal deket, berapa lama kamu sengaja nahan balas chat?
    Dulu kamu mikir aku ngasih kode waktu ngapain?
    Pernah pura-pura belum ngantuk demi lanjut bahas apa?
    Foto aku yang mana yang paling sering kamu zoom?
    Dulu kamu sok jago apa biar aku terkesan?
    Kapan kamu pertama kali keceplosan cerita soal aku?
    Status mana yang dulu sengaja kamu bikin biar aku nyaut?
    Omongan aku yang mana yang bikin kamu senyum pas baca ulang?
  `),
  teman: lines(`
    Pas paling males kerja kelompok, kamu cuma bantu apa?
    Pernah ketiduran pas teman lagi cerita apa?
    Candaan basi apa yang masih kamu ketawain sampai sekarang?
    Barang pinjaman apa yang pernah kamu kira punya sendiri?
    Pas main petak umpet, kamu pernah ngumpet di mana paling lama?
    Apa yang kamu iyain di grup terus langsung nyesel?
    Pernah bela-belain belajar apa biar bisa ikutan main?
    Pernah gagal kasih kejutan ke teman gara-gara apa?
  `),
}
const tantangan = {
  semua: lines(`
    Jadi tukang roti keliling yang baru sadar rotinya ketinggalan.
    Pura-pura ada cincin berlian di jempolmu, pamerin ke kamera.
    Tiruin suara motor yang susah nyala sampai akhirnya hidup.
    Pura-pura mau turun angkot tapi sopirnya nggak denger kamu bilang “kiri”.
    Pilih benda di dekatmu, pura-pura jual di live seolah stoknya tinggal satu.
    Gambar kupu-kupu di udara pakai hidung, pelan-pelan aja.
    Bacain ramalan cuaca buat bagian bawah kasurmu.
    Tunjukin muka pas digigit nyamuk tapi lagi foto keluarga.
    Jadi komentator bola buat dua jari yang lagi balapan di lenganmu.
    Nyanyiin “sinyal aku jelek” kayak penyanyi di akhir konser.
    Ketik suara orang nyeruput kuah panas di chat.
    Bikin efek suara pintu film horor pakai mulut.
    Peragain narik benang layangan sampai putus, tanpa ngomong.
    Pakai tangan jadi kumis, terus marahin kucing yang nyolong ikan.
    Bikin iklan sampo khusus buat orang yang rambutnya cuma sehelai.
    Lapor ke ketua kelas kalau papan tulisnya kabur.
    Peragain lagi ngaca sampai sadar itu ternyata jendela warung.
    Sebut lima isi kulkas pakai nada tukang tahu bulat.
    Coba nangkep lalat khayalan pakai sumpit khayalan.
    Kirim gambar ikan di chat pakai tanda baca aja.
    Jawab telepon khayalan dari dirimu waktu umur lima tahun.
    Jadi kasir yang harus bilang kembaliannya permen satu toples.
    Tunjukin cara ketawa penjahat yang lagi di perpustakaan.
    Pura-pura ngupas salak, di dalamnya ada salak lagi.
    Bikin sulih suara buat cicak yang baru jatuh dari plafon.
    Peragain nyari ujung selotip sampai mulai putus asa.
    Kasih nama benda terdekat, panggil tiga kali pakai nada beda.
    Bikin alis kiri sama alis kanan berantem.
    Tiruin bunyi notifikasi dari pelan sampai nggak sabaran.
    Nyanyi lagu ulang tahun pakai suara bebek.
  `),
  pasangan: lines(`
    Rayu aku pakai kata “galon”.
    Pura-pura kita ketemu di stasiun tapi kamu dadah ke orang yang salah.
    Gambar muka aku di chat pakai huruf dan tanda baca.
    Bilang “aku sayang kamu” kayak lagi baca pengumuman kereta.
    Peragain mukamu pas lihat aku di layar pertama kali.
    Kasih pidato singkat di acara peresmian nama panggilan baru buat aku.
    Ajak aku kencan pakai gaya orang nawar harga di pasar.
    Bisikin pujian buat aku seolah di sebelahmu ada bayi tidur.
  `),
  teman: lines(`
    Jelasin ke wasit kenapa tim kita main bola pakai sandal.
    Ketik undangan rapat darurat soal hilangnya tutup pulpen di chat.
    Bikin yel-yel buat geng kita pakai nama sayur.
    Peragain ngajak teman cabut dari acara pakai kedipan dan lirikan.
    Pura-pura jadi guru piket yang mergokin kita manjat pagar.
    Kenalin kita sebagai tim bulu tangkis pas masuk lapangan.
    Bacain tata tertib nginep di kosmu pakai suara robot.
    Tiruin orang yang selalu telat satu gerakan pas senam pagi.
  `),
}

// Deep talk: one card at a time, from light to deep. Everybody may pass, so ask openly and gently.
const ringan = {
  semua: lines(`
    Di rumahmu, barang rusak apa yang masih bisa dipakai asal tahu triknya?
    Kalau bel istirahat bunyi, kamu dulu lari ke mana?
    Kata apa di daerahmu yang sering bikin orang luar salah paham?
    Mi pakai nasi itu lauknya yang mana?
    Di daerahmu, lima ribu di kantin bisa dapat apa aja?
    Iklan apa yang masih bisa kamu peragain dari awal?
    Kalau hidupmu hari ini direkam CCTV, bagian mana yang bakal viral?
    Di keluargamu, siapa yang paling susah diajak foto? Kenapa?
    Kapan terakhir kamu ngakak gara-gara salah baca?
    Coba ceritain satu episode kartun yang masih nempel di kepala.
    Kalau jadi guru, aturan sekolah apa yang pertama kamu hapus?
    Ada bunyi apa di rumah yang langsung bikin kamu tahu jam berapa?
    Kalau semua hewan bisa ngomong, hewan mana yang paling rese?
    Bedanya isi tas kamu dulu sama sekarang apa?
    Kamu tim nunggu hujan reda atau terobos? Pernah kapok?
    Paduan makanan apa yang menurutmu enak tapi sering diprotes orang?
    Di tempatmu, kalau mati lampu satu gang biasanya pada ngapain?
    Coba jelasin cara main permainan waktu kecil yang udah jarang ada.
  `),
  pasangan: lines(`
    Kalau kita tetanggaan, aku bakal sering ke rumahmu buat minjem apa?
    Kira-kira adegan kita yang mana yang cocok jadi stiker chat?
    Kalau aku yang pilih bajumu buat kencan, kamu takut aku pilih apa?
    Menu apa yang bisa bikin kita rebutan suapan terakhir?
    Kalau aku tiba-tiba bisa baca pikiranmu, kamu bakal ngetes pakai apa?
    Kalau kita ikut kuis pasangan, soal apa yang pasti bikin kita kalah?
  `),
  teman: lines(`
    Kalau kita sekelas, gara-gara apa bangku kita bakal dipisah?
    Nama grup kita kalau diambil dari kejadian paling apes bakal jadi apa?
    Kalau kita bikin tim lomba masak, siapa yang nggak boleh pegang garam?
    Pas piket kelas dulu, tugas mana yang paling sering jadi rebutan?
    Kalau kita nyasar di mal, paling gampang ketemu lagi di mana?
    Aturan main apa yang dulu sering bikin satu gang ribut?
  `),
}
const hangat = {
  semua: lines(`
    Masakan siapa yang bisa kamu kenali dari suapan pertama?
    Waktu kecil, siapa yang suka nungguin kamu pulang di depan rumah?
    Pernah dibelain orang pas kamu sendiri udah pasrah? Gimana ceritanya?
    Barang lungsuran apa yang malah jadi kesayanganmu?
    Kapan terakhir kamu mikir, “Kok dia masih inget, sih?”
    Di rumah, siapa yang biasanya nyisain makanan buat yang pulang telat?
    Kalimat apa yang bikin kamu langsung kebayang suara orang rumah?
    Kamu belajar naik sepeda sama siapa? Masih inget jatuhnya?
    Di sekolah dulu, tempat mana yang bikin kamu betah sampai sore?
    Pernah dibantu orang yang cuma kamu temui sekali? Lagi kenapa waktu itu?
    Kalau lagi sakit, kamu paling pengin dibawain apa?
    Foto lama mana yang kalau dilihat bikin kamu pengin masuk ke situ lagi?
    Kapan terakhir kamu cerita panjang padahal awalnya cuma mau nanya sesuatu?
    Siapa yang pertama kali ngajak kamu nyobain hobi yang sekarang kamu suka?
    Kabar baik dari siapa yang belakangan ini bikin kamu ikut senang?
    Kamu paling mirip siapa di rumah kalau lagi ketawa?
    Waktu pertama kali pergi jauh sendiri, apa yang paling kamu ingat?
    Siapa yang udah hafal pesananmu sampai kamu tinggal duduk?
  `),
  pasangan: lines(`
    Kapan kamu mulai berani kelihatan berantakan di depanku?
    Ingat nggak telepon kita yang paling lama waktu itu bahas apa?
    Kalau bisa muter ulang sepuluh menit dari satu kencan kita, pilih kapan?
    Kebiasaan aku yang mana yang tahu-tahu udah nular ke kamu?
    Aku pernah muji kamu soal apa yang buatmu ternyata penting banget?
    Kalau kita bisa sarapan bareng besok, kamu mau ngajak aku ke mana?
  `),
  teman: lines(`
    Kalau kita udah tua, cerita yang mana yang masih bakal kita ulang?
    Siapa yang dulu ngajak kamu gabung pas kamu masih anak baru?
    Ceritain satu kali kita kompak banget tanpa janjian dulu.
    Kapan terakhir temanmu repot-repot nyamperin kamu? Ada apa?
    Kalau ketemu lagi, teman SD bakal panggil kamu pakai nama apa?
    Kita dulu akrab gara-gara sering ketemu atau gara-gara satu kejadian?
  `),
}
const dalam = {
  semua: lines(`
    Waktu kecil kamu kira umur segini udah bisa apa?
    Kapan kamu sadar orang rumah juga kadang bingung harus gimana?
    Keputusan apa yang paling susah kamu jelasin ke orang rumah?
    Kalau gagal, kamu paling nggak pengin dengar kalimat apa?
    Kapan terakhir kamu bilang “nggak apa-apa” padahal pengin dibantu?
    Menurutmu, kapan anak udah boleh mutusin sendiri mau tinggal di mana?
    Apa yang dulu kamu kira cuma terjadi di rumahmu?
    Kalau orang udah minta maaf, apa yang bikin kamu masih susah percaya?
    Kamu lebih susah minta tolong atau nagih janji? Pernah kejadian?
    Sejak kapan kamu mulai mikir dua kali sebelum minta sesuatu di rumah?
    Apa yang paling berat waktu harus mulai lagi di tempat baru?
    Pernah salah nilai orang? Apa yang bikin kamu berubah pikiran?
    Kalau bisa ngulang satu tahun sekolah, kamu mau ngubah apa?
    Bagian mana dari kerjaan orang tuamu yang baru sekarang kamu pahami?
    Buat kamu, kapan bercanda soal diri sendiri udah nggak lucu?
    Siapa yang dulu kamu kira bakal selalu ada di keseharianmu?
    Apa yang kamu pengin orang ngerti soal caramu marah?
    Rencana yang batal mana yang sekarang malah kamu syukuri?
  `),
  pasangan: lines(`
    Kalau kita berantem lewat chat, kapan baiknya pindah ke telepon?
    Gimana caranya bilang lagi pengin sendiri tanpa bikin kamu khawatir?
    Kalau kita sama-sama sibuk, waktu mana yang tetap pengin kamu sisihin?
    Urusan kita yang mana yang sebaiknya nggak dibahas sama teman?
    Kalau salah satu dari kita harus pindah jauh, apa yang perlu dibahas dulu?
    Sejak kita pacaran, waktu buat diri sendiri paling sering kepakai buat apa?
  `),
  teman: lines(`
    Kalau temanmu salah di depan banyak orang, kapan kamu bakal negur?
    Teman sering batalin janji. Setelah berapa kali kamu berhenti ngajak?
    Pernah ngerasa jadi orang luar di geng sendiri? Waktu itu gimana?
    Kalau teman lama muncul cuma pas butuh bantuan, kamu bakal gimana?
    Kapan kamu merasa perlu nolak ajakan teman meski yang lain ikut?
    Apa yang bikin kamu mau temenan lagi sama orang yang pernah bikin kecewa?
  `),
}

// Draw and guess: things most people can draw in a minute, without writing
const words = (text) => text.split(/[|\n]/).map((word) => ({ text: word.trim() })).filter((word) => word.text)
const gambar = {
  semua: words(`
    ikan lele | capung | cacing | ubur-ubur | burung merak | cicak | keong | kalajengking | belalang | rusa
    kuda laut | badak | monyet | kambing | bunglon | koala | angsa | belut | burung unta | bintang laut
    ikan buntal | udang | kerbau | kuda nil | kunang-kunang | macan tutul | anjing laut | kecebong | pelikan | burung hantu
    sarang lebah | kandang ayam | akuarium | jejak kaki | tulang ikan | tanduk | bulu burung | sangkar | jaring laba-laba | telur pecah
    rambutan | pepaya | manggis | belimbing | salak | kacang tanah | bawang putih | terong | kangkung | pare
    onde-onde | kue pukis | kue lapis | lumpia | cilok | pisang goreng | bakwan | pecel lele | es pisang ijo | lemper
    nasi kotak | ayam goreng | ikan bakar | es lilin | bolu gulung | roti sobek | telur gulung | es serut | keripik | permen kapas
    ulekan | wajan | spatula | teko | tutup panci | mangkuk | garpu | sendok sayur | sumpit | talenan
    parutan | termos | galon | tabung gas | kompor | toples | sedotan | celemek | saringan | botol kecap
    gayung | kain pel | jemuran | setrika | keset | gantungan baju | mesin cuci | keran | sikat lantai | handuk
    guling | selimut | lampu tidur | remote | colokan | kabel kusut | pintu geser | loteng | pagar | genteng
    helm | jas hujan | sabuk | peci | sarung | kebaya | caping | seragam sd | sepatu bot | anting
    sisir | kumis | behel | pita | kuncir dua | jenggot | plester | penggaris | penghapus | rautan
    papan tulis | piala | kaleng cat | obeng | palu | paku | gerobak bakso | delman | angkot | bajaj
    mobil derek | ambulans | traktor | ekskavator | kereta gantung | rel | ban bocor | lampu merah | zebra cross | halte
    sawah | sumur | kincir air | tugu | pom bensin | pos ronda | warung tenda | perosotan | ayunan | komidi putar
    bianglala | kolam ikan | goa | danau | sungai | gerhana | komet | puting beliung | banjir | bambu
    bunga bangkai | teratai | rumput | pohon pisang | biji kopi | batu bata | keris | wayang | beduk | kentongan
    congklak | yoyo | kelereng | gawang | kok | gendang | harmonika | biola | sulap | manusia gua
    bersin | menguap | keramas
  `),
  pasangan: words(`
    mawar | kotak cincin | kalung hati | kado | boneka kelinci
    es teh dua sedotan | suap-suapan | gandengan | jari kelingking | pipi merah
    sepeda tandem | piknik berdua | tukar cincin | pelaminan | pengantin
    lilin angka | balon hati | surat berperangko | bangku taman | foto dalam dompet
    gembok cinta | sepatu kaca | janur kuning | kue pengantin | bunga di telinga
  `),
  teman: words(`
    balap karung | panjat pinang | balap bakiak | engklek | sepak takraw
    main layangan | adu panco | tos | estafet | voli
    gitaran | kerja bakti | upacara bendera | pramuka | baris berbaris
    band sekolah | kerja kelompok | foto kelas | piket kelas | kantin
    balapan sepeda | tarik gerobak | ular naga | suit | main karet
  `),
}

export const decks = { pilih, kenal, jujur, tantangan, ringan, hangat, dalam, gambar }
