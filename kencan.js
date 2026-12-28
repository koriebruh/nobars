// "Ide kencan": things to do together from two places, with what this app has. Free, and for all ages.
export const ideas = [
  'Pilih film pakai suit. Yang kalah wajib nonton sampai habis tanpa protes.',
  'Nonton film masa kecil kalian, lalu cerita waktu itu nontonnya sama siapa.',
  'Bisukan videonya dan isi suara semua tokohnya sendiri. Makin ngawur makin bagus.',
  'Tebak akhir ceritanya di menit ke-10, tulis di chat, cek bareng waktu tamat.',
  'Nonton film pendek tiga kali beda genre, lalu kasih piala buat yang terbaik.',
  'Putar video tempat yang pengin kalian datangi, sambil bikin daftar jajannya.',
  'Nonton konser lama di YouTube dengan lampu kamar mati dan senter HP nyala.',
  'Cari trailer film yang belum pernah kalian dengar. Tebak ceritanya cuma dari situ.',
  'Nonton dokumenter hewan dan kasih nama ke setiap hewan yang lewat.',
  'Gantian putar satu lagu yang mengingatkan kamu ke dia, lalu jelaskan kenapa.',
  'Bikin daftar lagu berdua: satu lagu untuk tiap bulan sejak kalian kenal.',
  'Karaoke di depan kamera. Yang nonton wajib jadi penonton paling heboh.',
  'Nonton video resep, lalu tebak bumbu berikutnya sebelum disebut.',
  'Masak mi instan dengan topping paling kreatif, lalu adu tampilan di kamera.',
  'Masak telur dengan gaya masing-masing. Nilai: bentuk, warna, dan percaya diri.',
  'Satu orang jadi pemandu, satu lagi memasak tanpa lihat resepnya.',
  'Bikin minuman dari bahan yang ada di dapur, kasih nama ala kafe.',
  'Sarapan bareng lewat kamera sebelum hari mulai sibuk.',
  'Makan malam dengan dandan rapi, lilin atau lampu kecil, dan lagu pelan.',
  'Beli camilan yang sama, buka barengan, lalu bikin ulasan serius ala juri.',
  'Tukar resep rumah masing-masing dan masak versi keluarganya dia.',
  'Hias roti atau biskuit jadi wajah satu sama lain.',
  'Photo booth dengan tema satu warna. Cari baju dan barang sewarna dalam 5 menit.',
  'Photo booth dengan pose yang sama persis, lalu lihat siapa yang paling mirip.',
  'Photo booth empat ekspresi: senang, kaget, ngantuk, dan sok cool.',
  'Bikin ulang pose dari foto lama kalian di photo booth.',
  'Photo booth pakai topi dari benda yang bukan topi.',
  'Photo booth tangan membentuk hati, setengah di kotakmu, setengah di kotaknya.',
  'Ganti latar kamera ke tempat impian dan pura-pura lagi liburan di sana.',
  'Tur kamar: tunjukkan tiga benda yang punya cerita.',
  'Tunjukkan isi tas atau meja, lalu dia menebak cerita di balik satu benda.',
  'Lihat langit bareng dari jendela masing-masing dan bandingkan warnanya.',
  'Jalan sore di dekat rumah, lalu ceritakan tiga hal lucu yang kamu lihat.',
  'Gambar wajah satu sama lain dalam 3 menit, tunjukkan barengan.',
  'Gambar dengan mata tertutup, dia yang memberi arahan.',
  'Bikin komik empat kotak tentang pertama kali kalian ngobrol.',
  'Lipat origami yang sama dari satu video, adu hasil akhirnya.',
  'Tulis surat pendek selama 10 menit, lalu bacakan bergantian.',
  'Tulis tiga hal kecil yang kamu suka dari dia, bacakan pelan-pelan.',
  'Bikin cerita bersambung di chat, satu kalimat bergantian sampai 20 kalimat.',
  'Bikin pantun buat satu sama lain. Yang ketawa duluan bikin satu lagi.',
  'Bikin kuis 10 soal tentang dirimu, lihat berapa yang dia tahu.',
  'Main tebak gambar pakai kertas dan spidol di depan kamera.',
  'Main tebak kata pakai gerakan, mikrofon dimatikan.',
  'Main dua fakta satu bohong. Yang ketipu cerita satu rahasia lucu.',
  'Main ABC lima dasar dengan tema makanan, film, dan nama kota.',
  'Berburu barang: sebut satu benda, siapa paling cepat menunjukkannya di kamera.',
  'Adu tatap tanpa ketawa. Terbaik dari lima ronde.',
  'Tebak suara: bunyikan benda di kamarmu tanpa memperlihatkannya.',
  'Tebak lagu dari senandung. Tiga salah berarti ganti yang nyanyi.',
  'Belajar 10 kata bahasa baru, lalu pakai semuanya dalam satu obrolan.',
  'Ajari dia satu hal yang kamu bisa dalam 15 menit.',
  'Belajar satu gerakan dansa dari video dan rekam ingatannya di photo booth.',
  'Olahraga ringan bareng 10 menit, lalu saling kasih medali khayalan.',
  'Peregangan sebelum tidur sambil dengar suara hujan.',
  'Beres-beres kamar masing-masing 20 menit sambil ngobrol, pamer hasilnya.',
  'Belajar atau kerja ditemani: 25 menit fokus, 5 menit cerita, ulangi.',
  'Baca buku atau artikel yang sama, lalu bahas bagian favorit masing-masing.',
  'Bacakan satu cerita pendek untuk dia dengan suara tiap tokoh berbeda.',
  'Susun rencana satu hari penuh untuk pertemuan kalian berikutnya, jam demi jam.',
  'Bikin daftar 10 hal yang mau kalian coba bareng tahun ini.',
  'Rancang rumah impian: masing-masing gambar satu ruangan, lalu gabungkan.',
  'Tulis pesan untuk kalian setahun lagi dan simpan sampai harinya tiba.',
  'Buka foto lama di galeri, pilih tiga, dan ceritakan yang tidak terlihat di fotonya.',
  'Pakai baju bertema dekade pilihan, lalu nonton klip musik dari masa itu.',
  'Tukar peran: selama 10 menit, ngobrol dengan gaya khas satu sama lain.',
]

// `post` puts a text in the chat; on the home page there is none.
export function dateIdeas({ modal, close, post }) {
  modal(
    'Ide kencan',
    `<p class="idea" role="status"></p><div class="row"><button class="primary">Putar</button>${post ? '<button class="secondary">Kirim ke chat</button>' : ''}</div>`,
  )
  const box = document.querySelector('#content .idea'),
    [spin, share] = document.querySelectorAll('#content .row button')
  let picked
  const pick = () => {
    let next
    do next = ideas[Math.floor(Math.random() * ideas.length)]
    while (next === picked)
    return next
  }
  spin.onclick = () => {
    const chosen = pick()
    const done = () => {
      picked = box.textContent = chosen
      box.classList.remove('spinning')
      box.ariaBusy = 'false'
      spin.disabled = false
      spin.textContent = 'Putar lagi'
      if (share) share.disabled = false
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done()
    spin.disabled = true
    if (share) share.disabled = true
    box.classList.add('spinning')
    box.ariaBusy = 'true' // only the last one is read out
    let turns = 14
    const turn = () => {
      if (!box.isConnected) return
      if (!turns--) return done()
      box.textContent = pick()
      setTimeout(turn, 50 + (14 - turns) * 9)
    }
    turn()
  }
  if (share) share.onclick = () => post('💡 Ide kencan: ' + picked) && close()
  spin.click()
}
