// "Ide kencan": things to do together from two places, with what this app has. Free, and for all ages.
export const ideas = [
  'Putar video akuarium. Pilih satu ikan masing-masing, lihat siapa duluan belok.',
  'Cari video jalan kaki di kotanya. Minta dia tunjukin tempat jajan enak.',
  'Nonton tur kos, pencet jeda begitu nemu alasan buat batal ngekos.',
  'Cari video orang bikin kolam, tebak butuh berapa hari sampai jadi.',
  'Cari rekaman pasar malam. Kalian punya lima tiket, mau naik apa aja?',
  'Tonton lomba masak dari bagian penjurian, tebak tadi mereka disuruh bikin apa.',
  'Putar video kereta dari kursi masinis. Ngobrol sampai stasiun berikutnya.',
  'Cari satu video di balik layar film yang dulu bikin kalian takut.',
  'Nonton cuplikan sinetron. Tiap kamera nge-zoom, gantian tebak isi hatinya.',
  'Buka video restorasi barang bekas, tebak warna aslinya sebelum dibersihin.',
  'Cari iklan jajanan zaman SD yang lagunya masih kalian hafal, nyanyi bareng.',
  'Putar video kucing tanpa suara, gantian bikin efek suaranya.',
  'Cari video makanan kaki lima, gantian bilang “stop” pas mau pesan.',
  'Pilih film dari lima detik pertamanya aja. Masing-masing boleh nolak sekali.',
  'Nobar kartun pagi sambil sarapan, masih pakai baju tidur juga boleh.',
  'Tukeran lagu yang dulu dipasang di status pas lagi deket.',
  'Putar lagu yang sama dari dua penyanyi, pilih siapa yang lebih bikin galau.',
  'Bikin siaran radio berdua. Satu minta lagu, satu bacain salamnya.',
  'Nyanyi duet gantian tiap ada kata “aku”.',
  'Cari lagu dari tahun lahir masing-masing buat diputar pas kencan nanti.',
  'Nyanyiin lagu galau, minta dia jelasin maksudnya kayak lagi ngajarin anak TK.',
  'Bikin daftar lagu buat perjalanan berdua dari rumah sampai pantai.',
  'Adu cepat cari lagu yang judulnya nyambung sama judul lagu dia.',
  'Pilih lagu buat alarm satu sama lain besok pagi.',
  'Foto di booth seolah kalian baru ketahuan nyolong mangga.',
  'Bikin foto paspor berdua buat pergi ke bulan. Dilarang senyum.',
  'Di booth, satu pura-pura narik tali, satu lagi ketarik ke pinggir layar.',
  'Bikin poster film horor di booth, terus hias dan kasih judul di chat.',
  'Foto dari bawah, gambar gedung-gedung kecil biar kalian kelihatan raksasa.',
  'Satu jadi patung, satunya ngarahin pose sampai pas buat difoto.',
  'Pose di booth kayak lagi rebutan satu bantal dari dua kamar.',
  'Bikin foto “sebelum dan sesudah” lihat harga tiket pulang.',
  'Foto di booth sambil pura-pura kehujanan, hias hasilnya pakai gambar awan.',
  'Pilih latar kamera diam-diam, buka bareng dan cari alasan kok bisa nyasar ke situ.',
  'Bikin undangan kencan di chat pakai emoji doang, tunggu dia nebak jamnya.',
  'Tulis pesanan warteg buat satu sama lain, kirim pas hitungan ketiga.',
  'Gantian gambar denah sekolah dulu sambil cerita tempat biasa jajan.',
  'Bikin peta pulau berdua. Nama tiap tempat harus dari lelucon kalian.',
  'Bikin gambar sambung di kertas, temuin ujung garisnya di tengah layar.',
  'Rancang stiker muka dia pas kamu bilang “bentar lagi” buat ketiga kalinya.',
  'Cari tutorial gambar bebek. Ikutin bareng, terus tukeran nama bebeknya.',
  'Gambar baju yang kalian pakai pas pertama ketemu, cocokkan ingatan.',
  'Saling tebak isi kulkas, kasih satu poin tiap tebakan benar.',
  'Pilih benda paling tua di dekatmu, gantian tebak udah ada sejak tahun berapa.',
  'Bikin toko khayalan dari barang di meja. Dia boleh nawar pakai gombalan.',
  'Coba adu suit tanpa janjian hitungannya. Kejar tiga kali seri beruntun.',
  'Main sambung kata di chat, tapi semua jawabannya harus bisa dimakan.',
  'Sisipin nama buah waktu ngobrol. Kalau ketahuan, giliran dia yang nyoba.',
  'Satu jadi alien, satu jelasin kenapa manusia suka foto makanan.',
  'Ngobrol lima menit kayak baru kenalan di antrean fotokopi.',
  'Lompat ke umur 70 tahun. Ceritain gimana dulu kalian bisa jadian.',
  'Bikin acara cari bakat, pesertanya jari-jari kalian.',
  'Kirim lima emoji di chat, minta dia bacain kayak berita malam.',
  'Pilih satu warna. Cari benda warna itu yang paling beda ukurannya di dua kamar.',
  'Gantian bacain menu warung pakai nada lagu yang dipilih dia.',
  'Bikin jadwal kencan kalau kalian cuma punya sejam sebelum kereta berangkat.',
  'Pilih dua tempat di peta, cari titik tengahnya buat kencan khayalan.',
  'Rencanain jalan-jalan gratis di kotamu dari sore sampai lampu jalan nyala.',
  'Kalian buka warung berdua. Bikin satu menu spesial pakai nama gabungan.',
  'Pilih satu tanggal acak bulan lalu, lomba ingat kalian lagi ngapain hari itu.',
  'Ceritain hari pertama kalian kenal, gantian tiap kali ingatannya beda.',
  'Cari foto langit di galeri masing-masing yang paling mirip warnanya.',
  'Gantian ajarin cara bilang “aku kangen” pakai bahasa daerah yang kalian tahu.',
  'Temenin dia lipat baju sambil bacain berita karangan soal kaus kaki hilang.',
  'Putar suara hujan di atap seng sambil gantian cerita sebelum tidur.',
  'Sebelum pamit, bikin janji kencan lagi pakai pantun.',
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
