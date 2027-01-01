import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

// ====================================================
// ISI TEKS MANUAL BOOK
// ====================================================
const MANUAL_BOOK_TEXT = `=========================================================
      BUKU PANDUAN PENGGUNA (USER MANUAL)
            AKARIUPOST v0.5.15 (THREADS + INSTAGRAM + FACEBOOK HALAMAN)
=========================================================

DAFTAR ISI:
1. Persiapan Kredensial (API & Token)
2. Persiapan Folder & Program
3. Aturan Penamaan File (Konten, Slide, Utas, Affiliate)
4. Balasan Komentar (Trigger & AI Gemini)
5. Mengatur Jadwal & Mengaktifkan Bot
6. Membaca Dashboard & Penanganan Error
7. Panduan Membuat Konten (untuk AI / Pembuat Konten)

---------------------------------------------------------
BAGIAN 1: PERSIAPAN KREDENSIAL (API & TOKEN)
---------------------------------------------------------
Di menu aplikasi, Anda wajib mengisi data penghubung:

A. THREADS API
   1. Threads User ID: Ini adalah ID ANGKA UNIK dari profil akun Threads Anda (contoh: 17841400...). 
      ⚠️ PENTING: Ini BEDA dengan "App ID" (ID Aplikasi yang anda buat di Meta). Jangan sampai tertukar! Dapatkan User ID ini dari Graph API Explorer Meta.
   2. Threads Access Token: Long-Lived Token dari Meta (Di-refresh otomatis tiap minggu).

B. INSTAGRAM API (Instagram Login, tanpa Facebook Page)
   1. Akun Instagram harus Professional (Business/Creator).
   2. Di developers.facebook.com, buat/pakai aplikasi dengan use case
      "Instagram API" jalur Instagram Login, tambahkan akun sebagai
      Instagram Tester dan terima undangannya di aplikasi Instagram
      (Settings -> Website permissions).
   3. Izin yang dibutuhkan: instagram_business_basic,
      instagram_business_content_publish, dan untuk responder
      instagram_business_manage_comments + instagram_business_manage_messages.
   4. Generate token dari menu "Generate access tokens" di use case
      tersebut. Token long-lived 60 hari, di-refresh otomatis tiap minggu.
   5. Instagram User ID: angka ID akun (bukan username, bukan App ID).
      Tombol "Cek Token" di aplikasi menampilkan ID yang benar.
   6. Bahan masuk subfolder queue/instagram. Penamaan:
      - nama_feed.txt + nama_feed.jpg      (feed 1 gambar, JPEG wajib)
      - nama_feed.txt + nama_feed_slide1.jpg + nama_feed_slide2.jpg (carousel)
      - nama_reels.txt + nama_reels.mp4    (reels, video vertikal)
      - nama_story.txt + nama_story.jpg/mp4 (story, tanpa caption)
      - nama_feed_link.txt                 (link affiliate untuk auto-DM)
      PNG DITOLAK API Instagram, konversi dulu ke .jpg.

C. FACEBOOK HALAMAN (Pages API)
   1. Di developers.facebook.com, buat/pakai aplikasi dengan use case
      Pages (Kelola Halaman). Izin yang dibutuhkan:
      pages_manage_posts, pages_read_engagement, pages_show_list,
      dan publish_video untuk video/reels.
   2. Ambil User Access Token long-lived dari Graph API Explorer
      (pilih aplikasi Anda, tambahkan izin di atas, Generate Access
      Token, lalu tukar jadi long-lived).
   3. Panggil /me/accounts dengan token itu: hasilnya daftar Halaman
      beserta Page ID dan Page Access Token tiap Halaman. Page token
      dari user token long-lived tidak kedaluwarsa sendiri.
   4. Isi Page ID + Page Access Token di aplikasi, klik tombol
      "Cek Token Facebook" untuk memastikan nama Halaman yang benar.
   5. Bahan masuk subfolder queue/facebook. Penamaan:
      - nama.txt                            (postingan teks, link boleh)
      - nama_feed.txt + nama_feed.jpg/png   (satu foto, PNG diterima)
      - nama_feed.txt + nama_feed_slide1.jpg + nama_feed_slide2.jpg
                                            (multi-foto)
      - nama_video.txt + nama_video.mp4     (video feed)
      - nama_reels.txt + nama_reels.mp4     (reels, vertikal 9:16)
      - nama_feed_link.txt                  (link affiliate; untuk
                                             feed/reels/video dikirim sebagai
                                             komentar pertama Halaman
                                             sekitar 3 menit sesudah
                                             tayang lalu dicoba sematkan)

D. CLOUDFLARE R2 (Untuk Hosting Gambar/Video Sementara)
   1. Account ID: Dari dashboard Cloudflare -> R2 -> Kanan atas.
   2. Access Key ID & Secret Access Key: Dari menu "Manage R2 API Tokens".
   3. Nama Bucket: Nama wadah yang Anda buat (misal: "threads-media").
   4. Public URL Base: URL subdomain R2.dev (misal: https://pub-xxx.r2.dev).

E. GEMINI API KEY (Untuk Balasan AI)
   1. Dapatkan gratis dari: https://aistudio.google.com/app/apikey
   2. Bisa isi lebih dari 1 key. Jika key pertama limit, otomatis pakai key kedua.

---------------------------------------------------------
BAGIAN 2: PERSIAPAN FOLDER & PROGRAM
---------------------------------------------------------
1. Folder Queue  : Akar wadah bahan. Bahan masuk subfolder per platform:
   "threads" untuk Threads, "instagram" untuk Instagram, "facebook"
   untuk Facebook Halaman (dibuat otomatis oleh Setup Otomatis).
   Bila subfolder platform tidak ada, akar queue yang dibaca.
2. Folder Posted : Akar arsip file yang SUKSES tayang (subfolder sama).
3. Path node.exe : Klik tombol "Deteksi Otomatis".
4. Folder Proyek : Buat folder khusus (Misal: C:\BotThreads). 
WAJIB: Klik tombol "⚡ Setup Otomatis" setelah Folder Proyek dipilih.

---------------------------------------------------------
BAGIAN 3: ATURAN PENAMAAN FILE (SANGAT PENTING)
---------------------------------------------------------
Bot membaca urutan antrean: urutan manual dari Kalender mengalahkan
manifest antrean, manifest mengalahkan nomor paket di nama file.
Paket tanpa nomor/manifest memakai urutan lama sebagai cadangan.

1. POSTINGAN BIASA (1 Teks, 1 Gambar/Video) -> Syarat: Nama file sama.
   - promosi.txt
   - promosi.jpg

2. CAROUSEL / SLIDE (Maks 10 Foto/Video) -> Gunakan akhiran "_slide(Angka)".
   - sepatu.txt 
   - sepatu_slide1.jpg
   - sepatu_slide2.mp4

3. UTAS BERANTAI / THREAD -> Gunakan akhiran "_part(Angka)". Jeda antar part 1 menit.
   - cerita_part1.txt
   - cerita_part1.jpg
   - cerita_part2.txt

4. KOMBINASI UTAS & SLIDE (CAROUSEL BERANTAI)
   Anda bisa menggabungkan keduanya! 
   ⚠️ ATURAN: Tulis "_part" dulu, baru "_slide" di belakangnya.
   - event_part1.txt (Teks untuk post utama)
   - event_part1_slide1.jpg (Gambar slide 1 di post utama)
   - event_part1_slide2.jpg (Gambar slide 2 di post utama)
   - event_part2.txt (Balasan teks di bawahnya)
   - event_part2.jpg (Foto tunggal nempel di part 2)

5. BALASAN LINK AFFILIATE (JUALAN) -> Gunakan akhiran "_reply.txt".
   Bot mengirim link affiliate ke kolom komentar Anda sendiri dengan jeda acak (15-50 menit).
   - tas_kerja.txt
   - tas_kerja_slide1.jpg
   - tas_kerja_reply.txt (Isinya misal: "Beli di sini kak: https://shopee.xx")

---------------------------------------------------------
BAGIAN 4: BALASAN KOMENTAR (TRIGGER & AI)
---------------------------------------------------------
A. POST JUALAN (Punya file "_reply.txt")
   Bot TIDAK memakai AI. Bot membalas berdasarkan KATA KUNCI.
   -> Buka "trigger-rules.json" di Folder Proyek untuk mengedit kata kunci & jawaban (misal: "berapa", "harga").

B. POST NON-JUALAN (Konten Umum)
   Bot AKAN memakai AI Gemini. AI menyesuaikan "Gaya Bahasa" yang Anda pilih di Aplikasi.

---------------------------------------------------------
BAGIAN 5: MENGATUR JADWAL & MENGAKTIFKAN BOT
---------------------------------------------------------
- Format Jam: Wajib 24 Jam (Contoh: 07:00, 14:30).
- Klik tombol Ungu "▶ Aktifkan Bot (Simpan & Terapkan)" agar jadwal jalan di latar belakang.
  Tombol ini memasang jadwal semua channel yang AKTIF (Threads +
  Instagram + Facebook)
  dan mencabut jadwal channel yang NONAKTIF.
- Tombol "Cek Token" memeriksa token masih hidup atau tidak tanpa posting.
- Klik tombol Merah "⏹ Matikan Bot (OFF)" jika ingin menyetop seluruh operasi bot sementara.

---------------------------------------------------------
BAGIAN 6: PENANGANAN ERROR (FOLDER "FAILED")
---------------------------------------------------------
Jika error karena salah file (teks > 500 huruf, format video rusak) dan gagal 3x berturut-turut, file akan otomatis diseret ke folder "failed" agar antrean tidak macet.
-> Solusi: Perbaiki file di folder "failed", lalu kembalikan ke folder "queue".
---------------------------------------------------------
BAGIAN 7: PANDUAN MEMBUAT KONTEN (UNTUK AI / PEMBUAT KONTEN)
---------------------------------------------------------
Bagian ini boleh disalin utuh ke AI lain yang bertugas membuatkan
bahan konten. Satu konten = satu paket file dengan nama dasar sama.

FOLDER TUJUAN (di dalam folder queue yang dipilih di aplikasi):
- Threads   -> queue/threads
- Instagram -> queue/instagram
- Facebook  -> queue/facebook
Jangan taruh bahan di folder queue utama, tidak akan dibaca.
Satu jam posting = satu konten tayang per platform.
Urutan tayang: (1) geser manual naik/turun di Kalender, (2) manifest
antrean, (3) nomor paket YYYYMMDD-NN di nama file. Paket tidak
terdaftar antre sesudah paket terdaftar.

MANIFEST ANTREAN (opsional, untuk menentukan komposisi harian):
- Pembuat konten menaruh satu file per batch di folder platform yang
  sama dengan paketnya, contoh queue/facebook/antrean-20270102-facebook.txt
  (juga boleh antrean.txt). Alias daftar-antrean*.txt diterima sebagai
  pengaman, tetapi nama baku tetap antrean-YYYYMMDD-platform.txt.
  Bila lewat Drive/rclone, taruh di
  06-SIAP-POST/facebook, 06-SIAP-POST/instagram, atau
  06-SIAP-POST/threads; rclone memindahkannya ke queue platform itu.
- Isi satu baris per paket: urutan|nama_paket|jenis|tanggal_target
  Contoh:
  01|20261231-03-sendok-cetakan-bakso_reels|reels|2027-01-02
  02|20261231-biasa-simpan-bawang|teks|2027-01-02
  03|20261231-15-botol-minyak-kaca-feedhalus_feed|feed|2027-01-02
- Nama paket adalah nama dasar kelompok file (caption + media +
  _link/_reply/_noreply tetap satu kesatuan).
- tanggal_target adalah tanggal PALING AWAL boleh tayang (WIB), bukan
  janji tanggal persis. Paket tidak tayang sebelum tanggal itu; bila
  slot penuh, paket geser ke slot/hari berikutnya. Bila paket teratas
  belum jatuh tempo, slot dipakai paket eligible berikutnya supaya
  tidak terbuang.
- Manifest diimpor sekali ke queue-order-state.json di Folder Proyek,
  lalu file manifest diarsipkan ke queue-manifest-archive/<platform>.
  File manifest tidak pernah jadi postingan. Batch berikutnya tidak
  menimpa urutan yang sudah terimpor.
- Anti-dobel: nama dasar yang sudah ada di riwayat tayang platform
  yang sama dilewati, dicatat di log poster, dan ditandai di Kalender.
  File-nya tidak dihapus otomatis; periksa/ganti nama bila memang
  konten baru.
- Di Kalender, tombol naik/turun pada baris antre mengubah urutan
  manual platform itu. Urutan manual tersimpan dan mengalahkan
  manifest maupun nomor paket.

THREADS (caption maks 500 karakter, termasuk spasi):
- Teks saja        : nama.txt
- Teks + 1 media   : nama.txt + nama.jpg (atau nama.mp4)
- Carousel maks 10 : nama.txt + nama_slide1.jpg + nama_slide2.jpg ...
- Utas berantai    : nama_part1.txt, nama_part2.txt, ... (jeda 1 menit)
  Media menempel di part yang namanya sama: nama_part1.jpg
  Carousel di dalam utas: nama_part1_slide1.jpg, nama_part1_slide2.jpg
- Link affiliate   : nama_reply.txt (isi link, dikirim ke komentar
  sendiri dengan jeda acak 15-50 menit sesudah tayang)
Gambar aman: JPG/PNG, lebar 1080. Video: MP4 vertikal 1080x1920.

INSTAGRAM (caption maks 2.200 karakter; gambar WAJIB JPEG, PNG ditolak):
- Feed 1 gambar : nama_feed.txt + nama_feed.jpg (aman 1080x1350)
- Carousel      : nama_feed.txt + nama_feed_slide1.jpg +
                  nama_feed_slide2.jpg ... (maks 10, ukuran semua sama)
- Reels         : nama_reels.txt + nama_reels.mp4
                  (vertikal 9:16, 1080x1920, durasi 3 detik - 15 menit)
- Story         : nama_story.jpg atau nama_story.mp4 (9:16, tanpa
                  caption, teks di dalam gambarnya saja)
- Link affiliate: nama_feed_link.txt (isi link; terkirim sebagai DM
  otomatis ke orang yang komentar LINK atau menunjukkan niat beli,
  misal "belinya dimana", "gimana belinya", "harga berapa")
Nama dasar bebas, yang wajib adalah akhirannya: _feed, _reels,
_story, _slide(angka), _link. Contoh paket carousel:
  skincare_feed.txt, skincare_feed_slide1.jpg, skincare_feed_slide2.jpg,
  skincare_feed_slide3.jpg, skincare_feed_link.txt

FACEBOOK HALAMAN (caption bisa panjang; gambar JPG/PNG diterima):
- Teks saja     : nama.txt (link di dalam teks boleh)
- Satu foto     : nama_feed.txt + nama_feed.jpg (atau .png)
- Multi-foto    : nama_feed.txt + nama_feed_slide1.jpg +
                  nama_feed_slide2.jpg ...
- Video feed    : nama_video.txt + nama_video.mp4
- Reels         : nama_reels.txt + nama_reels.mp4
                  (vertikal 9:16, 1080x1920, durasi 3-90 detik)
- Link affiliate: nama_feed_link.txt / nama_reels_link.txt /
                  nama_video_link.txt (isi link;
                  caption TANPA link dan JANGAN menyuruh komen LINK.
                  Cukup tulis linknya ada di balasan komentar. Sekitar
                  3 menit sesudah feed/reels/video tayang, Halaman otomatis
                  komentar pertama "Link produknya di sini ya: <link>"
                  lalu aplikasi mencoba menyematkan komentar itu.
                  Isi _link.txt cukup URL saja satu baris; bila agen
                  menulis kalimat + URL, aplikasi mengambil URL-nya saja)

ATURAN CAPTION:
- File .txt berisi caption persis seperti akan tampil, UTF-8.
- Hashtag ditulis di dalam caption, bukan file terpisah.
- Threads jangan melebihi 500 karakter; potong atau pecah jadi _part.
- Jangan menulis instruksi untuk bot di dalam caption.

YANG TIDAK BISA LEWAT API:
- Stiker link di Story Instagram (manual dari aplikasi HP).
- Musik/trending sound di Reels.
- Tag produk Shopee di Instagram (pakai auto-DM _link.txt).

=========================================================
BAGIAN TAMBAHAN: PUBLISH APLIKASI META, TOKEN, RESPONDER
=========================================================

1. HALAMAN KEBIJAKAN PRIVASI & PENGHAPUSAN DATA
- Buat dua halaman publik, contoh:
  https://akariu.my.id/p/kebijakan-privasi-akariupost.html
  https://akariu.my.id/p/penghapusan-data-akariupost.html
- Isi email kontak sendiri. Halaman harus bisa dibuka tanpa login.
- [SS-1] Halaman kebijakan privasi yang sudah tayang.
- [SS-2] Halaman penghapusan data yang sudah tayang.

2. PUBLISH APLIKASI META (WAJIB AGAR KOMENTAR TERBACA)
Penyebab terbukti: aplikasi masih mode Pengembangan membuat API
mengembalikan 0 komentar tanpa error, walau izin sudah benar.
Langkah untuk tiap aplikasi (igakariupost, threadspost,
akariupostpage), alamat halaman yang sama boleh dipakai bertiga:
a. developers.facebook.com/apps -> pilih aplikasi.
b. Pengaturan aplikasi -> Dasar.
c. Isi URL Kebijakan Privasi dan URL Penghapusan Data.
d. Pilih Kategori, klik Simpan.
e. Menu Terbitkan -> klik Terbitkan sampai label Diterbitkan.
f. Buat token BARU sesudah Publish, tempel ke AkariuPost,
   Simpan Profil, Setup Otomatis, Aktifkan Bot.
- [SS-3] Pengaturan Dasar terisi dua URL (tutup App Secret).
- [SS-4] Label Diterbitkan.

3. TOKEN THREADS
- Kasus penggunaan -> Access the Threads API -> Sesuaikan ->
  Pengaturan -> Generator Token Pengguna.
- Akun harus jadi Penguji dan menerima undangan dulu.
- Izin: threads_basic, threads_content_publish,
  threads_manage_replies, threads_read_replies,
  threads_keyword_search (pencarian publik tetap butuh App Review).
- Token 60 hari, refresh otomatis mingguan oleh aplikasi.
- [SS-5] Generator token Threads (tutup tokennya).

4. TOKEN INSTAGRAM
- Akun IG harus Professional (Creator/Business) dan publik.
- Kasus penggunaan -> Kelola pesan & konten di Instagram ->
  Sesuaikan -> buat token untuk akun yang sudah jadi Penguji.
- Izin: instagram_business_basic,
  instagram_business_content_publish,
  instagram_business_manage_comments,
  instagram_business_manage_messages.
- Token 60 hari, refresh otomatis mingguan.
- [SS-6] Daftar izin IG siap pengujian.

5. TOKEN FACEBOOK HALAMAN JANGKA PANJANG
Token dari Graph API Explorer itu pendek (1-2 jam). Token Halaman
yang diambil dari token pendek ikut pendek. Cara benar:
a. Graph API Explorer: aplikasi akariupostpage, tambahkan izin
   pages_show_list, pages_read_engagement, pages_read_user_content,
   pages_manage_posts, pages_manage_engagement.
   JANGAN centang business_management (tidak perlu).
b. Generate Access Token sebagai pengguna (bukan Halaman),
   setujui, pilih halaman ini dan mendatang.
c. Di AkariuPost Channel Facebook, isi App ID + App Secret
   (Pengaturan aplikasi -> Dasar, klik Tampilkan) + token pendek
   tadi, klik Tukar Jadi Token Halaman Jangka Panjang.
   Page ID dan token Halaman terisi otomatis, App Secret tidak
   disimpan. Simpan Profil, Setup Otomatis, Aktifkan Bot.
d. Token Halaman hasil tukaran tidak kedaluwarsa sendiri,
   tidak ada refresh berkala untuk Facebook.
- Cara manual tanpa aplikasi:
  https://graph.facebook.com/v23.0/oauth/access_token?grant_type=fb_exchange_token&client_id=APP_ID&client_secret=APP_SECRET&fb_exchange_token=TOKEN_PENDEK
  lalu https://graph.facebook.com/v23.0/me/accounts?fields=id,name,access_token&access_token=TOKEN_JANGKA_PANJANG
- [SS-7] Graph API Explorer izin Halaman (tutup token).
- [SS-8] Tombol tukar token di AkariuPost (tutup isian rahasia).

6. RESPONDER KOMENTAR
- Hanya mematroli postingan yang tayang lewat AkariuPost,
  umur maksimal 72 jam, jalan tiap 15 menit.
- Komentar yang sudah dibalas tercatat, Setup ulang tidak dobel.
- Trigger kata kunci + file _link.txt: IG komen LINK atau komentar
  niat beli seperti "belinya dimana", "gimana belinya", dan
  "harga berapa" memicu link dikirim ke DM, lalu komentar publik
  diberi tahu DM sudah terkirim. Komentar umum tetap dibalas AI. Threads tetap balasan otomatis. Facebook
  feed/reels/video ber-_link.txt otomatis mendapat komentar pertama
  Halaman berisi link sekitar 3 menit sesudah tayang, tanpa menunggu
  komentar masuk, lalu aplikasi mencoba menyematkannya. Balasan
  trigger/AI Facebook juga tetap menempel link; template lama yang
  menyuruh audiens komen kata kunci diganti otomatis.
- Komentar umum dibalas AI membaca caption: motivasi nyambung
  tema, produk nyambung produknya, tidak mengklaim DM/link
  terkirim, bahasa mengikuti komentar.
- Sakelar per platform per profil di Balasan Komentar Otomatis.
- Komentar emoji saja: bawaan dilewati; hidupkan sakelar
  Balas komentar emoji saja bila ingin dibalas AI.
- Per konten tidak mau dibalas: tambahkan file
  nama_feed_noreply.txt di antrean IG/FB.
- Komentar/balasan akun sendiri dilewati di IG, Threads, dan FB;
  tes pakai profil pribadi atau akun lain.
- [SS-9] Sakelar responder + emoji di AkariuPost.
- [SS-10] Contoh balasan AI di komentar.

7. ANTRIAN & JADWAL
- Tiap profil queue/posted sendiri-sendiri, bahan masuk subfolder
  threads/instagram/facebook, bukan folder queue utama.
- Urutan tayang: manual Kalender > manifest antrean > nomor paket;
  satu jam satu konten. Tanggal target manifest adalah tanggal
  paling awal tayang. Paket nama dasar yang sudah pernah tayang
  dilewati sebagai dobel dan dicatat di log.
- Jam yang sudah lewat membuat antrean pindah besok; atur jam
  beberapa menit ke depan lalu Aktifkan Bot lagi.
- File R2 hanya numpang, otomatis dihapus sesudah tayang.
- [SS-11] Monitoring tiga platform.
- [SS-12] Kalender klik tanggal.

8. TROUBLESHOOTING
- Balasan berulang membalas diri sendiri: sudah diperbaiki
  v0.5.10. Pasang update, Setup Otomatis sekali, Aktifkan Bot;
  balasan lama yang sudah terlanjur tayang hapus manual.
- Komentar 0 terus: aplikasi Meta belum Publish, atau token
  dibuat sebelum Publish. Publish lalu token baru.
- Error 190: akses aplikasi dihapus dari akun, buat token baru.
- Token Explorer kedaluwarsa: itu token pendek, generate ulang;
  token Halaman jangka panjang di aplikasi tidak ikut mati.
- Log tidak berubah: cek tugas Task Scheduler AkariuPost_*,
  atau jalankan manual node ig-responder.js / fb-responder.js /
  comment-responder.js di folder proyek.
- Komentar link FB tidak muncul/tidak tersemat: baca
  fb-link-commenter.log. Komentar link hanya untuk feed/reels/video
  ber-_link.txt tanpa _noreply, jatuh tempo sekitar 3 menit
  sesudah tayang dan tugasnya jalan tiap menit. Bila log menulis
  pin-failed atau pin-unverified, komentar link tetap terkirim
  tetapi penyematan perlu dicek/dilakukan manual di Halaman.
- AI gagal: baca baris [AI] di log responder, error Gemini
  tertulis persis (model 2.5-flash dicoba dulu, lalu 2.0-flash).
- Jangan pernah mengirim token, App Secret, kata sandi, atau OTP
  ke chat/screenshot. Tutup bagian itu sebelum membagikan gambar.
`;

// ====================================================
// TIPE DATA & DEFAULT CONFIG
// ====================================================
interface ChannelAccount { enabled: boolean; user_id: string; access_token: string; }
interface FacebookChannel { enabled: boolean; page_id: string; page_access_token: string; }
interface Channels { threads: ChannelAccount; instagram: ChannelAccount; facebook: FacebookChannel; }

interface ThreadsSchedule {
  poster_times: string[];
  reply_checker_interval_minutes: number;
  comment_responder_interval_minutes: number;
  refresh_token_day: string;
  refresh_token_time: string;
}
interface ChannelSchedule { poster_times: string[]; refresh_token_day: string; refresh_token_time: string; }
interface Schedules { threads: ThreadsSchedule; instagram: ChannelSchedule; facebook: ChannelSchedule; }

interface Profile {
  id: string;
  name: string;
  channels: Channels;
  r2: { account_id: string; access_key_id: string; secret_access_key: string; bucket_name: string; public_url_base: string; };
  gemini_api_keys: string[];
  ai_reply_enabled: boolean;
  ai_reply_threads_enabled: boolean | null;
  ai_reply_instagram_enabled: boolean | null;
  ai_reply_facebook_enabled: boolean | null;
  ai_emoji_reply: boolean;
  queue_folder: string;
  posted_folder: string;
  node_exe_path: string;
  project_folder: string;
  schedule: Schedules;
  ai_style_preset: string;
  ai_max_sentences: number;
  ai_custom_instruction: string;
}

interface ProfileSummary { id: string; name: string; }

interface DashboardState {
  last_post_id: string | null;
  last_post_type: string | null;
  last_post_time: string | null;
  queue_count: number;
  next_in_queue: string | null;
  ig_last_post_id: string | null;
  ig_last_post_type: string | null;
  ig_last_post_time: string | null;
  ig_queue_count: number;
  ig_next_in_queue: string | null;
  fb_last_post_id: string | null;
  fb_last_post_type: string | null;
  fb_last_post_time: string | null;
  fb_queue_count: number;
  fb_next_in_queue: string | null;
  queue_threads: QueueEntry[];
  queue_instagram: QueueEntry[];
  queue_facebook: QueueEntry[];
  posted_threads: PostedEntry[];
  posted_instagram: PostedEntry[];
  posted_facebook: PostedEntry[];
}

interface QueueEntry {
  name: string;
  content_type: string;
  target_date: string | null;
  status: "antre" | "dobel";
  order_source: "manual" | "manifest" | "nomor";
}

interface PostedEntry {
  name: string | null;
  post_id: string | null;
  post_type: string | null;
  posted_at: string | null;
}

interface ThreadsPostItem {
  id: string;
  username: string | null;
  text: string | null;
  permalink: string | null;
  timestamp: string | null;
}

interface TokenCheckResult {
  ok: boolean;
  username: string | null;
  user_id: string | null;
  message: string;
}

const EMPTY_CONFIG: Profile = {
  id: "", name: "",
  channels: {
    threads: { enabled: true, user_id: "", access_token: "" },
    instagram: { enabled: false, user_id: "", access_token: "" },
    facebook: { enabled: false, page_id: "", page_access_token: "" },
  },
  r2: { account_id: "", access_key_id: "", secret_access_key: "", bucket_name: "", public_url_base: "" },
  gemini_api_keys: [""], ai_reply_enabled: false, ai_reply_threads_enabled: null, ai_reply_instagram_enabled: null, ai_reply_facebook_enabled: null, ai_emoji_reply: false, queue_folder: "", posted_folder: "", node_exe_path: "", project_folder: "",
  schedule: {
    threads: { poster_times: ["07:00"], reply_checker_interval_minutes: 5, comment_responder_interval_minutes: 15, refresh_token_day: "MON", refresh_token_time: "03:00" },
    instagram: { poster_times: ["08:00"], refresh_token_day: "MON", refresh_token_time: "03:30" },
    facebook: { poster_times: ["09:00"], refresh_token_day: "", refresh_token_time: "" },
  },
  ai_style_preset: "ramah_sopan", ai_max_sentences: 2, ai_custom_instruction: "",
};

const STYLE_PRESET_OPTIONS = [
  { value: "ramah_sopan", label: "Ramah & Sopan (formal ringan)" },
  { value: "santai_gaul", label: "Santai & Akrab" },
  { value: "lucu_receh", label: "Lucu & Receh" },
  { value: "custom", label: "Custom (tulis sendiri)" },
];

const HARI_OPTIONS = [
  { value: "MON", label: "Senin" }, { value: "TUE", label: "Selasa" }, { value: "WED", label: "Rabu" },
  { value: "THU", label: "Kamis" }, { value: "FRI", label: "Jumat" }, { value: "SAT", label: "Sabtu" }, { value: "SUN", label: "Minggu" },
];

function ChoiceButtons({ options, value, onChange }: { options: { value: string; label: string }[]; value: string; onChange: (value: string) => void; }) {
  return (
    <div className="choice-row">
      {options.map((o) => (
        <button type="button" key={o.value} className={`choice-btn ${o.value === value ? "active" : ""}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const APP_BUILD = "akariupost-v0.5.15";

// Fungsi Matematika Waktu (Menghitung jadwal selanjutnya)
function getNextScheduleInfo(times: string[]) {
  if (!times || times.length === 0) return "Tidak ada jadwal";
  const now = new Date();
  const currentTotal = now.getHours() * 60 + now.getMinutes();
  const sorted = [...times].sort();

  for (const t of sorted) {
    const [h, m] = t.split(":").map(Number);
    if ((h * 60 + m) > currentTotal) return `Hari ini, ${t} WIB`;
  }
  return `Besok, ${sorted[0]} WIB`;
}

// Fungsi Format Tanggal
function formatReadableDate(isoString: string) {
  try {
    const d = new Date(isoString);
    return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + " WIB";
  } catch { return isoString; }
}

// Warna khas tiap platform, dipakai di tab Kalender dan judul section.
const PLATFORM_META = {
  threads: { label: "Threads", className: "platform-threads" },
  instagram: { label: "Instagram", className: "platform-instagram" },
  facebook: { label: "Facebook", className: "platform-facebook" },
} as const;
type PlatformKey = keyof typeof PLATFORM_META;

interface CalendarItem {
  platform: PlatformKey;
  name: string;
  when: Date;
  status: "antre" | "tayang" | "dobel";
  contentType: string;
  targetDate: string | null;
  orderSource: string;
  queueIndex: number;
  queueTotal: number;
}

function localDateString(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Proyeksikan antrean ke slot jam posting berikutnya (satu konten per
// slot). Paket belum mencapai tanggal target dilewati untuk slot itu;
// slot dipakai paket eligible berikutnya, sama seperti poster.
function projectQueue(entries: QueueEntry[], times: string[], platform: PlatformKey): CalendarItem[] {
  const slots = [...times].filter((t) => /^\d{1,2}:\d{2}$/.test(t)).sort();
  const queueEntries = entries.filter((e) => e.status === "antre");
  if (slots.length === 0) return [];
  const items: CalendarItem[] = [];
  const remaining = queueEntries.map((entry, queueIndex) => ({ entry, queueIndex }));
  const now = new Date();
  let dayOffset = 0;
  let slotIdx = 0;
  const slotDate = (offset: number, t: string) => {
    const [h, m] = t.split(":").map(Number);
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m);
  };
  const advanceSlot = () => {
    slotIdx++;
    if (slotIdx >= slots.length) { slotIdx = 0; dayOffset++; }
  };
  while (slotDate(dayOffset, slots[slotIdx]) <= now) advanceSlot();
  let guard = 0;
  while (remaining.length > 0 && guard < 10000) {
    guard++;
    const when = slotDate(dayOffset, slots[slotIdx]);
    const slotDay = localDateString(when);
    const idx = remaining.findIndex(({ entry }) => !entry.target_date || entry.target_date <= slotDay);
    if (idx < 0) {
      advanceSlot();
      continue;
    }
    const [{ entry, queueIndex }] = remaining.splice(idx, 1);
    items.push({
      platform,
      name: entry.name,
      when,
      status: "antre",
      contentType: entry.content_type || "text",
      targetDate: entry.target_date,
      orderSource: entry.order_source,
      queueIndex,
      queueTotal: queueEntries.length,
    });
    advanceSlot();
  }
  return items;
}

export default function App() {
  const [config, setConfig] = useState<Profile>(EMPTY_CONFIG);
  const [profileList, setProfileList] = useState<ProfileSummary[]>([]);
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  
  // STATE BARU UNTUK MANUAL BOOK MODAL
  const [showManual, setShowManual] = useState(false);
  const [activeTab, setActiveTab] = useState<"pengaturan" | "kalender" | "interaksi">("pengaturan");
  const [theme, setTheme] = useState<"dark" | "light">(() => (localStorage.getItem("akariupost-theme") === "light" ? "light" : "dark"));
  const [calMonth, setCalMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [calSelected, setCalSelected] = useState<string>(() => new Date().toDateString());
  const [interaksiKeyword, setInteraksiKeyword] = useState("");
  const [interaksiManualId, setInteraksiManualId] = useState("");
  const [interaksiPosts, setInteraksiPosts] = useState<ThreadsPostItem[]>([]);
  const [interaksiDrafts, setInteraksiDrafts] = useState<Record<string, string>>({});
  const [interaksiBusy, setInteraksiBusy] = useState(false);
  const [interaksiStatus, setInteraksiStatus] = useState("");
  const [interaksiTerjemahan, setInteraksiTerjemahan] = useState<Record<string, string>>({});
  const [interaksiManualText, setInteraksiManualText] = useState<Record<string, string>>({});
  const [interaksiDone, setInteraksiDone] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("akariupost-interaksi-done") || "[]"); } catch { return []; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("akariupost-theme", theme);
  }, [theme]);
  
  const [status, setStatus] = useState("");
  const [scheduleLog, setScheduleLog] = useState<string[]>([]);
  const [setupLog, setSetupLog] = useState<string[]>([]);
  
  const [settingUp, setSettingUp] = useState(false);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [showNewProfileForm, setShowNewProfileForm] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tokenCheck, setTokenCheck] = useState<{ threads: string; instagram: string; facebook: string }>({ threads: "", instagram: "", facebook: "" });
  const [checkingToken, setCheckingToken] = useState<string>("");
  const [fbAppId, setFbAppId] = useState("");
  const [fbAppSecret, setFbAppSecret] = useState("");
  const [fbUserToken, setFbUserToken] = useState("");
  const [fbExchangeMsg, setFbExchangeMsg] = useState("");

  function normalizeProfile(loaded: Profile): Profile {
    if (!loaded.gemini_api_keys || loaded.gemini_api_keys.length === 0) loaded.gemini_api_keys = [""];
    if (!loaded.channels) loaded.channels = EMPTY_CONFIG.channels;
    if (!loaded.channels.threads) loaded.channels.threads = EMPTY_CONFIG.channels.threads;
    if (!loaded.channels.instagram) loaded.channels.instagram = EMPTY_CONFIG.channels.instagram;
    if (!loaded.channels.facebook) loaded.channels.facebook = EMPTY_CONFIG.channels.facebook;
    if (!loaded.schedule) loaded.schedule = EMPTY_CONFIG.schedule;
    if (!loaded.schedule.threads) loaded.schedule.threads = EMPTY_CONFIG.schedule.threads;
    if (!loaded.schedule.instagram) loaded.schedule.instagram = EMPTY_CONFIG.schedule.instagram;
    if (!loaded.schedule.facebook) loaded.schedule.facebook = EMPTY_CONFIG.schedule.facebook;
    if (!loaded.schedule.threads.poster_times || loaded.schedule.threads.poster_times.length === 0) loaded.schedule.threads.poster_times = ["07:00"];
    if (!loaded.schedule.instagram.poster_times || loaded.schedule.instagram.poster_times.length === 0) loaded.schedule.instagram.poster_times = ["08:00"];
    if (!loaded.schedule.instagram.refresh_token_day) loaded.schedule.instagram.refresh_token_day = "MON";
    if (!loaded.schedule.instagram.refresh_token_time) loaded.schedule.instagram.refresh_token_time = "03:30";
    if (!loaded.schedule.facebook.poster_times || loaded.schedule.facebook.poster_times.length === 0) loaded.schedule.facebook.poster_times = ["09:00"];
    // Profil lama: sakelar per platform mengikuti sakelar bersama.
    if (loaded.ai_reply_threads_enabled === null || loaded.ai_reply_threads_enabled === undefined) loaded.ai_reply_threads_enabled = !!loaded.ai_reply_enabled;
    if (loaded.ai_reply_instagram_enabled === null || loaded.ai_reply_instagram_enabled === undefined) loaded.ai_reply_instagram_enabled = !!loaded.ai_reply_enabled;
    if (loaded.ai_reply_facebook_enabled === null || loaded.ai_reply_facebook_enabled === undefined) loaded.ai_reply_facebook_enabled = !!loaded.ai_reply_enabled;
    return loaded;
  }

  async function fetchDashboardData(profileId: string) {
    if (!profileId) return;
    try {
      const data = await invoke<DashboardState>("get_dashboard_data", { profileId });
      setDashboard(data);
    } catch (e) { console.error("Gagal ambil dashboard:", e); }
  }

  async function handleMoveQueueItem(platform: PlatformKey, name: string, direction: "up" | "down") {
    if (!config.id) return;
    try {
      await invoke("move_queue_item", { profileId: config.id, channel: platform, name, direction });
      await fetchDashboardData(config.id);
    } catch (e) {
      setStatus(`Gagal menggeser antrean: ${e}`);
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const list = await invoke<ProfileSummary[]>("list_profiles");
        setProfileList(list);
        const active = await invoke<Profile>("get_active_profile");
        setConfig(normalizeProfile(active));
        await fetchDashboardData(active.id);
      } catch (err) { setStatus(`Gagal memuat: ${err}`); } 
      finally { setLoading(false); }
    })();
  }, []);

  // Timer: Refresh Dashboard tiap 10 detik
  useEffect(() => {
    if (config.id) {
      const interval = setInterval(() => fetchDashboardData(config.id), 10000);
      return () => clearInterval(interval);
    }
  }, [config.id]);

  async function handleSwitchProfile(id: string) {
    setLoading(true);
    try {
      const loaded = await invoke<Profile>("load_profile", { id });
      setConfig(normalizeProfile(loaded));
      await fetchDashboardData(id);
      setScheduleLog([]); setSetupLog([]);
      setStatus(`Pindah ke profil "${loaded.name}".`);
    } catch (err) { setStatus(`Gagal: ${err}`); } 
    finally { setLoading(false); }
  }

  async function handleCreateProfile() {
    const name = newProfileName.trim() || "Profil Baru";
    try {
      const created = await invoke<Profile>("create_profile", { name });
      const list = await invoke<ProfileSummary[]>("list_profiles");
      setProfileList(list);
      setConfig(normalizeProfile(created));
      await fetchDashboardData(created.id);
      setShowNewProfileForm(false); setNewProfileName(""); setStatus(`Profil "${created.name}" dibuat.`);
    } catch (err) { setStatus(`Gagal: ${err}`); }
  }

  async function handleDeleteProfile() {
    if (!config.id) return;
    try {
      const remaining = await invoke<ProfileSummary[]>("delete_profile", { id: config.id });
      setProfileList(remaining);
      if (remaining.length > 0) {
        const loaded = await invoke<Profile>("load_profile", { id: remaining[0].id });
        setConfig(normalizeProfile(loaded));
        await fetchDashboardData(loaded.id);
      } else {
        const created = await invoke<Profile>("create_profile", { name: "Profil 1" });
        const list = await invoke<ProfileSummary[]>("list_profiles");
        setProfileList(list);
        setConfig(normalizeProfile(created));
        await fetchDashboardData(created.id);
      }
      setConfirmDelete(false); setStatus("Profil dihapus.");
    } catch (err) { setStatus(`Gagal: ${err}`); }
  }

  function cleanedConfig(): Profile {
    return {
      ...config,
      gemini_api_keys: config.gemini_api_keys.filter((k) => k.trim() !== ""),
      schedule: {
        ...config.schedule,
        threads: { ...config.schedule.threads, poster_times: config.schedule.threads.poster_times.filter((t) => t.trim() !== "") },
        instagram: { ...config.schedule.instagram, poster_times: config.schedule.instagram.poster_times.filter((t) => t.trim() !== "") },
        facebook: { ...config.schedule.facebook, poster_times: config.schedule.facebook.poster_times.filter((t) => t.trim() !== "") },
      },
    };
  }

  async function handleSave() {
    setStatus("Menyimpan...");
    try {
      await invoke("save_profile", { profile: cleanedConfig() });
      const list = await invoke<ProfileSummary[]>("list_profiles");
      setProfileList(list);
      setStatus("Pengaturan tersimpan.");
    } catch (err) { setStatus(`Gagal: ${err}`); }
  }

  async function handleApplySchedule() {
    setApplying(true); setScheduleLog([]); setStatus("Menerapkan jadwal...");
    try {
      const log = await invoke<string[]>("apply_schedule", { profile: cleanedConfig() });
      setScheduleLog(log); setStatus("Jadwal diterapkan.");
    } catch (err) { setStatus(`Gagal: ${err}`); } 
    finally { setApplying(false); }
  }
  
  async function handleDisableSchedule() {
    if (!confirm(`Matikan bot untuk profil "${config.name}"? Jadwal tidak akan berjalan sampai Anda mengaktifkannya lagi.`)) return;
    
    setApplying(true); setScheduleLog([]); setStatus("Mematikan bot...");
    try {
      const msg = await invoke<string>("disable_schedule", { profileName: config.name });
      setScheduleLog([`[OFF] ${msg}`]);
      setStatus("Bot dinonaktifkan.");
    } catch (err) {
      setStatus(`Gagal mematikan bot: ${err}`);
    } finally {
      setApplying(false);
    }
  }

  async function handleSetupProject() {
    setSettingUp(true); setSetupLog([]); setStatus("Menyiapkan otomatis...");
    try {
      const log = await invoke<string[]>("setup_project", { profile: cleanedConfig() });
      setSetupLog(log); setStatus("Setup selesai.");
      const reloaded = await invoke<Profile>("load_profile", { id: config.id });
      setConfig(normalizeProfile(reloaded));
    } catch (err) { setStatus(`Gagal: ${err}`); } 
    finally { setSettingUp(false); }
  }

  async function handleDetectNode() {
    try {
      const path = await invoke<string>("detect_node_path");
      setConfig((prev) => ({ ...prev, node_exe_path: path })); setStatus(`Node.js ditemukan.`);
    } catch (err) { setStatus(`${err}`); }
  }

  async function handleCheckToken(channel: "threads" | "instagram" | "facebook") {
    const token = channel === "threads" ? config.channels.threads.access_token
      : channel === "instagram" ? config.channels.instagram.access_token
      : config.channels.facebook.page_access_token;
    setCheckingToken(channel);
    setTokenCheck((prev) => ({ ...prev, [channel]: "Mengecek..." }));
    try {
      const result = await invoke<TokenCheckResult>("check_token", { channel, accessToken: token, nodeExePath: config.node_exe_path });
      const idInfo = result.ok && result.user_id ? (channel === "facebook" ? ` Page ID: ${result.user_id}` : ` User ID: ${result.user_id}`) : "";
      setTokenCheck((prev) => ({ ...prev, [channel]: `${result.ok ? "✅" : "❌"} ${result.message}${idInfo}` }));
    } catch (err) {
      setTokenCheck((prev) => ({ ...prev, [channel]: `❌ ${err}` }));
    } finally {
      setCheckingToken("");
    }
  }

  async function handleFbExchange() {
    setFbExchangeMsg("Menukar token...");
    try {
      const r = await invoke<any>("fb_exchange_page_token", { appId: fbAppId, appSecret: fbAppSecret, userToken: fbUserToken, pageId: config.channels.facebook.page_id, nodeExePath: config.node_exe_path });
      if (r.ok && r.page_access_token) {
        setConfig((prev) => ({ ...prev, channels: { ...prev.channels, facebook: { ...prev.channels.facebook, page_id: r.page_id || prev.channels.facebook.page_id, page_access_token: r.page_access_token } } }));
        setFbAppSecret(""); setFbUserToken("");
        setFbExchangeMsg("✅ " + r.message + " Jangan lupa Simpan Profil, Setup Otomatis, Aktifkan Bot.");
      } else setFbExchangeMsg("❌ " + r.message);
    } catch (err) { setFbExchangeMsg("❌ " + err); }
  }

  async function pickFolder(target: "queue_folder" | "posted_folder" | "project_folder") {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") setConfig((prev) => ({ ...prev, [target]: selected }));
  }

  if (loading) return <div className="container">Memuat pengaturan...</div>;


  const handleInteraksiSearch = async () => {
    setInteraksiBusy(true); setInteraksiStatus("Mencari postingan...");
    try {
      const posts = await invoke<ThreadsPostItem[]>("threads_keyword_search", {
        accessToken: config.channels.threads.access_token,
        nodeExePath: config.node_exe_path,
        keyword: interaksiKeyword,
      });
      const fresh = posts.filter((p) => !interaksiDone.includes(p.id));
      setInteraksiPosts(fresh);
      setInteraksiStatus(fresh.length === 0
        ? "Tidak ada hasil. Kalau kata kuncinya umum tapi tetap kosong, kemungkinan izin threads_keyword_search belum aktif di aplikasi Meta (hasil cari hanya postingan sendiri)."
        : `Ketemu ${fresh.length} postingan. Buat drafnya satu-satu ya.`);
    } catch (err) { setInteraksiStatus(`Pencarian gagal: ${err}`); }
    setInteraksiBusy(false);
  };

  const handleInteraksiManual = async () => {
    const raw = interaksiManualId.trim();
    if (!raw) return;
    let postId = "";
    if (/^\d+$/.test(raw)) {
      postId = raw;
    } else {
      const m = raw.match(/threads\.(?:net|com)\/@[^/]+\/post\/([A-Za-z0-9_-]+)/);
      if (!m) { setInteraksiStatus("Link tidak dikenali. Tempel link postingan Threads, contoh: https://www.threads.net/@nama/post/XXXX"); return; }
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
      let n = 0n;
      for (const ch of m[1]) {
        const idx = alphabet.indexOf(ch);
        if (idx < 0) { setInteraksiStatus("Kode di link tidak terbaca."); return; }
        n = n * 64n + BigInt(idx);
      }
      postId = n.toString();
    }
    if (interaksiPosts.some((p) => p.id === postId)) { setInteraksiStatus("Postingan itu sudah ada di daftar."); return; }
    setInteraksiBusy(true); setInteraksiStatus("Mengambil postingan dari link...");
    try {
      const post = await invoke<ThreadsPostItem>("threads_get_post", {
        accessToken: config.channels.threads.access_token,
        nodeExePath: config.node_exe_path,
        postId,
      });
      setInteraksiPosts([post, ...interaksiPosts]);
      setInteraksiManualId("");
      setInteraksiStatus("Postingan ditambahkan. Klik Buat Draf AI untuk menyiapkan balasannya.");
    } catch (err) {
      const um = raw.match(/threads\.(?:net|com)\/@([^/]+)\/post\//);
      setInteraksiPosts([{ id: postId, username: um ? um[1] : null, text: null, permalink: raw.startsWith("http") ? raw : null, timestamp: null }, ...interaksiPosts]);
      setInteraksiManualId("");
      setInteraksiStatus(`Isi postingan tidak terbaca dari API (${err}). Tempel isi postingannya di kolom di kartu itu, lalu Buat Draf AI seperti biasa.`);
    }
    setInteraksiBusy(false);
  };

  const handleInteraksiDraft = async (post: ThreadsPostItem) => {
    setInteraksiBusy(true); setInteraksiStatus("Gemini sedang membuat draf...");
    const style = STYLE_PRESET_OPTIONS.find((o) => o.value === config.ai_style_preset)?.label || "ramah";
    const prompt = `Kamu membantu membalas postingan Threads orang lain sebagai akun brand. Gaya bahasa: ${style}. Maksimal ${config.ai_max_sentences} kalimat, total di bawah 450 karakter. Balasan harus nyambung dengan isi postingan, terasa manusia, tidak jualan, tidak pakai hashtag, jangan mengaku AI. PENTING: tulis balasan dalam bahasa yang SAMA dengan bahasa postingan (postingan Inggris dibalas Inggris, Indonesia dibalas Indonesia). ${config.ai_custom_instruction || ""}\n\nPostingan dari @${post.username || "seseorang"}:\n"${post.text || interaksiManualText[post.id] || ""}"\n\nTulis balasannya saja, tanpa tanda kutip.`;
    try {
      const draft = await invoke<string>("gemini_draft", { geminiApiKeys: config.gemini_api_keys, nodeExePath: config.node_exe_path, prompt });
      setInteraksiDrafts({ ...interaksiDrafts, [post.id]: draft });
      setInteraksiStatus("Draf jadi. Baca dulu, edit kalau perlu, baru Kirim.");
    } catch (err) { setInteraksiStatus(`Buat draf gagal: ${err}`); }
    setInteraksiBusy(false);
  };

  const handleInteraksiTranslate = async (post: ThreadsPostItem) => {
    const teksPost = post.text || interaksiManualText[post.id] || "";
    if (!teksPost) { setInteraksiStatus("Tempel isi postingannya dulu di kolom yang tersedia, baru diterjemahkan."); return; }
    setInteraksiBusy(true); setInteraksiStatus("Menerjemahkan...");
    try {
      const hasil = await invoke<string>("gemini_draft", {
        geminiApiKeys: config.gemini_api_keys,
        nodeExePath: config.node_exe_path,
        prompt: `Terjemahkan teks postingan Threads berikut ke Bahasa Indonesia yang natural. Tulis terjemahannya saja, tanpa penjelasan. Kalau teksnya sudah Bahasa Indonesia, tulis ulang apa adanya.\n\n"${teksPost}"`,
      });
      setInteraksiTerjemahan({ ...interaksiTerjemahan, [post.id]: hasil });
      setInteraksiStatus("Terjemahan tampil di bawah postingan.");
    } catch (err) { setInteraksiStatus(`Terjemahan gagal: ${err}`); }
    setInteraksiBusy(false);
  };

  const handleInteraksiSend = async (post: ThreadsPostItem) => {
    const text = (interaksiDrafts[post.id] || "").trim();
    if (!text) return;
    setInteraksiBusy(true); setInteraksiStatus("Mengirim balasan...");
    try {
      const id = await invoke<string>("threads_reply", {
        accessToken: config.channels.threads.access_token,
        nodeExePath: config.node_exe_path,
        userId: config.channels.threads.user_id,
        postId: post.id,
        text,
      });
      const done = [...interaksiDone, post.id];
      setInteraksiDone(done);
      localStorage.setItem("akariupost-interaksi-done", JSON.stringify(done));
      setInteraksiPosts(interaksiPosts.filter((p) => p.id !== post.id));
      setInteraksiStatus(`Balasan terkirim. ID balasan: ${id}`);
    } catch (err) { setInteraksiStatus(`Kirim balasan gagal: ${err}`); }
    setInteraksiBusy(false);
  };

  return (
    <div className="container">
      {/* HEADER DENGAN TOMBOL MANUAL BOOK */}
      <div className="header-row">
        <h1>AkariuPost</h1>
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <button
            type="button"
            className="choice-btn"
            style={{ padding: "5px 12px", fontSize: "11px", fontWeight: "bold" }}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? "☀️ Terang" : "🌙 Gelap"}
          </button>
          <button
            type="button"
            className="choice-btn"
            style={{ padding: "5px 12px", fontSize: "11px", fontWeight: "bold" }}
            onClick={() => setShowManual(true)}
          >
            📖 Manual Book
          </button>
          
          <div className="status-indicator">
            <span className={`status-dot ${((config.channels.threads.enabled && config.channels.threads.access_token) || (config.channels.instagram.enabled && config.channels.instagram.access_token) || (config.channels.facebook.enabled && config.channels.facebook.page_access_token)) && config.node_exe_path && config.project_folder ? "active" : ""}`} />
            {((config.channels.threads.enabled && config.channels.threads.access_token) || (config.channels.instagram.enabled && config.channels.instagram.access_token) || (config.channels.facebook.enabled && config.channels.facebook.page_access_token)) && config.node_exe_path && config.project_folder ? "Siap Jalan" : "Belum Lengkap"}
          </div>
        </div>
      </div>
      <p className="subtitle">Pengaturan kredensial & jadwal · build {APP_BUILD}</p>

      <div className="tab-bar">
        <button type="button" className={`tab-btn ${activeTab === "pengaturan" ? "active" : ""}`} onClick={() => setActiveTab("pengaturan")}>⚙️ Pengaturan</button>
        <button type="button" className={`tab-btn ${activeTab === "kalender" ? "active" : ""}`} onClick={() => setActiveTab("kalender")}>📅 Kalender</button>
        <button type="button" className={`tab-btn ${activeTab === "interaksi" ? "active" : ""}`} onClick={() => setActiveTab("interaksi")}>💬 Interaksi</button>
      </div>

      {activeTab === "kalender" && (() => {
        const items: CalendarItem[] = [
          ...(config.channels.threads.enabled ? projectQueue(dashboard?.queue_threads || [], config.schedule.threads.poster_times, "threads") : []),
          ...(config.channels.instagram.enabled ? projectQueue(dashboard?.queue_instagram || [], config.schedule.instagram.poster_times, "instagram") : []),
          ...(config.channels.facebook.enabled ? projectQueue(dashboard?.queue_facebook || [], config.schedule.facebook.poster_times, "facebook") : []),
          ...(dashboard?.posted_threads || []).filter((e) => e.posted_at).map((e) => ({ platform: "threads" as PlatformKey, name: e.name || e.post_id || "postingan", when: new Date(e.posted_at as string), status: "tayang" as const, contentType: e.post_type || "-", targetDate: null, orderSource: "riwayat", queueIndex: -1, queueTotal: 0 })),
          ...(dashboard?.posted_instagram || []).filter((e) => e.posted_at).map((e) => ({ platform: "instagram" as PlatformKey, name: e.name || e.post_id || "postingan", when: new Date(e.posted_at as string), status: "tayang" as const, contentType: e.post_type || "-", targetDate: null, orderSource: "riwayat", queueIndex: -1, queueTotal: 0 })),
          ...(dashboard?.posted_facebook || []).filter((e) => e.posted_at).map((e) => ({ platform: "facebook" as PlatformKey, name: e.name || e.post_id || "postingan", when: new Date(e.posted_at as string), status: "tayang" as const, contentType: e.post_type || "-", targetDate: null, orderSource: "riwayat", queueIndex: -1, queueTotal: 0 })),
        ].sort((a, b) => a.when.getTime() - b.when.getTime());
        const byDay = new Map<string, CalendarItem[]>();
        for (const it of items) {
          const key = it.when.toDateString();
          if (!byDay.has(key)) byDay.set(key, []);
          byDay.get(key)!.push(it);
        }
        const year = calMonth.getFullYear();
        const month = calMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const startOffset = (firstDay.getDay() + 6) % 7; // Senin = kolom pertama
        const cells: Date[] = [];
        for (let i = 0; i < 42; i++) cells.push(new Date(year, month, 1 - startOffset + i));
        const todayKey = new Date().toDateString();
        const selectedItems = (byDay.get(calSelected) || []).sort((a, b) => a.when.getTime() - b.when.getTime());
        const selectedLabel = new Date(calSelected).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        const duplicateEntries: { platform: PlatformKey; entry: QueueEntry }[] = [
          ...(config.channels.threads.enabled ? (dashboard?.queue_threads || []).filter((e) => e.status === "dobel").map((entry) => ({ platform: "threads" as PlatformKey, entry })) : []),
          ...(config.channels.instagram.enabled ? (dashboard?.queue_instagram || []).filter((e) => e.status === "dobel").map((entry) => ({ platform: "instagram" as PlatformKey, entry })) : []),
          ...(config.channels.facebook.enabled ? (dashboard?.queue_facebook || []).filter((e) => e.status === "dobel").map((entry) => ({ platform: "facebook" as PlatformKey, entry })) : []),
        ];
        return (
          <section>
            <h2>Kalender Posting</h2>
            <div className="calendar-legend">
              {(Object.keys(PLATFORM_META) as PlatformKey[]).map((k) => (
                <span key={k} className={`calendar-chip ${PLATFORM_META[k].className}`}>{PLATFORM_META[k].label}</span>
              ))}
              <span className="hint">Klik tanggal untuk rincian hari itu. Urutan manual &gt; manifest antrean &gt; nomor paket; tombol naik/turun mengubah urutan manual platform.</span>
            </div>
            <div className="calendar-nav">
              <button type="button" onClick={() => setCalMonth(new Date(year, month - 1, 1))}>‹ Bulan lalu</button>
              <div className="calendar-nav-title">{calMonth.toLocaleDateString("id-ID", { month: "long", year: "numeric" })}</div>
              <button type="button" onClick={() => { const d = new Date(); setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setCalSelected(d.toDateString()); }}>Hari ini</button>
              <button type="button" onClick={() => setCalMonth(new Date(year, month + 1, 1))}>Bulan depan ›</button>
            </div>
            <div className="calendar-grid">
              {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((d) => (
                <div key={d} className="calendar-weekday">{d}</div>
              ))}
              {cells.map((d) => {
                const key = d.toDateString();
                const dayItems = byDay.get(key) || [];
                const platforms = [...new Set(dayItems.map((i) => i.platform))];
                return (
                  <button
                    type="button"
                    key={key}
                    className={`calendar-cell ${d.getMonth() !== month ? "other-month" : ""} ${key === todayKey ? "today" : ""} ${key === calSelected ? "selected" : ""}`}
                    onClick={() => setCalSelected(key)}
                  >
                    <span className="calendar-cell-day">{d.getDate()}</span>
                    {dayItems.length > 0 && (
                      <>
                        <span className="calendar-dots">
                          {platforms.map((pl) => (
                            <span key={pl} className={`calendar-dot ${PLATFORM_META[pl].className}`} />
                          ))}
                        </span>
                        <span className="calendar-count">{dayItems.length} konten</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="calendar-day">
              <div className="calendar-day-title">{selectedLabel}</div>
              {selectedItems.length === 0 && <p className="hint">Tidak ada antrean atau riwayat tayang di tanggal ini.</p>}
              {selectedItems.map((it, i) => (
                <div key={`${it.platform}-${it.name}-${i}`} className={`calendar-row ${PLATFORM_META[it.platform].className} ${it.status === "tayang" ? "is-posted" : ""}`}>
                  <span className="calendar-time">{it.when.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className={`calendar-chip ${PLATFORM_META[it.platform].className}`}>{PLATFORM_META[it.platform].label}</span>
                  <span className="calendar-type">{it.contentType}</span>
                  <span className="calendar-name" title={it.name}>{it.name}{it.targetDate ? ` · target ${it.targetDate}` : ""}</span>
                  <span className="calendar-status">{it.status === "tayang" ? "✅ Tayang" : `🕐 Antre (${it.orderSource})`}</span>
                  {it.status === "antre" && (
                    <span className="calendar-actions">
                      <button type="button" title="Geser naik" disabled={it.queueIndex <= 0} onClick={() => handleMoveQueueItem(it.platform, it.name, "up")}>↑</button>
                      <button type="button" title="Geser turun" disabled={it.queueIndex >= it.queueTotal - 1} onClick={() => handleMoveQueueItem(it.platform, it.name, "down")}>↓</button>
                    </span>
                  )}
                </div>
              ))}
              {duplicateEntries.length > 0 && (
                <div className="calendar-duplicates">
                  <div className="calendar-day-title">⚠️ Dilewati anti-dobel</div>
                  {duplicateEntries.map(({ platform, entry }) => (
                    <div key={`${platform}-${entry.name}`} className={`calendar-row ${PLATFORM_META[platform].className} is-duplicate`}>
                      <span className="calendar-time">—</span>
                      <span className={`calendar-chip ${PLATFORM_META[platform].className}`}>{PLATFORM_META[platform].label}</span>
                      <span className="calendar-type">{entry.content_type}</span>
                      <span className="calendar-name" title={entry.name}>{entry.name}</span>
                      <span className="calendar-status">⛔ Sudah pernah tayang</span>
                    </div>
                  ))}
                  <p className="hint">Paket dobel tidak dijadwalkan dan file-nya tidak dihapus otomatis. Ganti nama dasar bila ini konten baru.</p>
                </div>
              )}
            </div>
          </section>
        );
      })()}


      {activeTab === "interaksi" && (
        <section>
          <h2>Interaksi Threads</h2>
          <p className="hint">Cari postingan orang lain, buat draf balasan AI, baca/edit dulu, baru kirim. Tidak ada balasan yang terkirim tanpa masku klik Kirim. Target kecil saja: 3-5 balasan sehari.</p>
          <div className="field">
            <label>Kata kunci pencarian</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={interaksiKeyword} onChange={(e) => setInteraksiKeyword(e.target.value)} placeholder="misal: motivasi, bisnis, masakan" />
              <button type="button" onClick={handleInteraksiSearch} disabled={interaksiBusy}>🔎 Cari Postingan</button>
            </div>
          </div>
          <div className="field">
            <label>Atau tempel link postingan Threads</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={interaksiManualId} onChange={(e) => setInteraksiManualId(e.target.value)} placeholder="https://www.threads.net/@nama/post/XXXX" />
              <button type="button" onClick={handleInteraksiManual} disabled={interaksiBusy}>Tambah</button>
            </div>
          </div>
          {interaksiStatus && <p className="hint">{interaksiStatus}</p>}
          {interaksiPosts.map((post) => (
            <div key={post.id} className="dashboard-panel platform-threads" style={{ marginTop: 12 }}>
              <div className="dash-title">@{post.username || "postingan manual"}{post.timestamp ? ` · ${formatReadableDate(post.timestamp)}` : ""}</div>
              {post.text ? <div className="dash-text">{post.text}</div> : (
                <div className="field">
                  <label>Isi postingan (salin dari Threads, tempel di sini)</label>
                  <textarea rows={3} value={interaksiManualText[post.id] || ""} onChange={(e) => setInteraksiManualText({ ...interaksiManualText, [post.id]: e.target.value })} placeholder="Tempel teks postingan orang itu di sini supaya draf AI-nya nyambung" />
                </div>
              )}
              {post.permalink && <div className="hint">{post.permalink}</div>}
              {interaksiTerjemahan[post.id] && <div className="dash-text" style={{ marginTop: 8, fontStyle: "italic" }}>🌐 {interaksiTerjemahan[post.id]}</div>}
              <div className="field" style={{ marginTop: 8 }}>
                <label>Draf balasan ({(interaksiDrafts[post.id] || "").length}/500)</label>
                <textarea rows={3} value={interaksiDrafts[post.id] || ""} onChange={(e) => setInteraksiDrafts({ ...interaksiDrafts, [post.id]: e.target.value })} placeholder="Klik Buat Draf AI, atau tulis sendiri" />
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" onClick={() => handleInteraksiTranslate(post)} disabled={interaksiBusy}>🌐 Terjemahkan</button>
                <button type="button" onClick={() => handleInteraksiDraft(post)} disabled={interaksiBusy}>✨ Buat Draf AI</button>
                <button type="button" onClick={() => handleInteraksiSend(post)} disabled={interaksiBusy || !(interaksiDrafts[post.id] || "").trim()}>📨 Kirim Balasan</button>
                <button type="button" onClick={() => setInteraksiPosts(interaksiPosts.filter((x) => x.id !== post.id))} disabled={interaksiBusy}>Lewati</button>
              </div>
            </div>
          ))}
          {interaksiDone.length > 0 && <p className="hint">Sudah dibalas dari tab ini: {interaksiDone.length} postingan.</p>}
        </section>
      )}

      {activeTab === "pengaturan" && (<>

      {/* DASHBOARD LIVE PANEL */}
      <div className="dashboard-panel platform-threads">
        <div className="dash-header">
          Monitoring Threads <div className="live-badge"><span className="live-dot"></span> REAL-TIME</div>
        </div>
        <div className="dash-grid">
          <div className="dash-box">
            <div className="dash-title">Terakhir Tayang</div>
            <div className="dash-text">
              {dashboard?.last_post_id ? (
                <>
                  <span className="dash-highlight">ID: {dashboard.last_post_id}</span>
                  Tipe: {dashboard.last_post_type === "jualan" ? "🛒 Jualan" : "💬 Umum"}<br/>
                  Pada: {formatReadableDate(dashboard.last_post_time || "")}
                </>
              ) : "Belum ada post tayang"}
            </div>
          </div>
          <div className="dash-box">
            <div className="dash-title">Antrean Selanjutnya</div>
            <div className="dash-text">
              {dashboard?.queue_count && dashboard.queue_count > 0 ? (
                <>
                  <span className="dash-highlight">Ada {dashboard.queue_count} konten antre</span>
                  Target: "{dashboard.next_in_queue}"<br/>
                  Jam: <span style={{color: theme === "light" ? "#15803d" : "#86efac", fontWeight: 700}}>{getNextScheduleInfo(config.schedule.threads.poster_times)}</span>
                </>
              ) : "Antrean kosong, mohon isi Queue"}
            </div>
          </div>
        </div>
      </div>

      {/* DASHBOARD INSTAGRAM */}
      <div className="dashboard-panel platform-instagram">
        <div className="dash-header">
          Monitoring Instagram <div className="live-badge"><span className="live-dot"></span> REAL-TIME</div>
        </div>
        <div className="dash-grid">
          <div className="dash-box">
            <div className="dash-title">Terakhir Tayang</div>
            <div className="dash-text">
              {dashboard?.ig_last_post_id ? (
                <>
                  <span className="dash-highlight">ID: {dashboard.ig_last_post_id}</span>
                  Tipe: {dashboard.ig_last_post_type === "jualan" ? "🛒 Jualan" : "💬 Umum"}<br/>
                  Pada: {formatReadableDate(dashboard.ig_last_post_time || "")}
                </>
              ) : "Belum ada post tayang"}
            </div>
          </div>
          <div className="dash-box">
            <div className="dash-title">Antrean Selanjutnya</div>
            <div className="dash-text">
              {dashboard?.ig_queue_count && dashboard.ig_queue_count > 0 ? (
                <>
                  <span className="dash-highlight">Ada {dashboard.ig_queue_count} konten antre</span>
                  Target: "{dashboard.ig_next_in_queue}"<br/>
                  Jam: <span style={{color: theme === "light" ? "#15803d" : "#86efac", fontWeight: 700}}>{config.channels.instagram.enabled ? getNextScheduleInfo(config.schedule.instagram.poster_times) : "Channel nonaktif"}</span>
                </>
              ) : "Antrean kosong, mohon isi Queue/instagram"}
            </div>
          </div>
        </div>
      </div>

      {/* DASHBOARD FACEBOOK */}
      <div className="dashboard-panel platform-facebook">
        <div className="dash-header">
          Monitoring Facebook <div className="live-badge"><span className="live-dot"></span> REAL-TIME</div>
        </div>
        <div className="dash-grid">
          <div className="dash-box">
            <div className="dash-title">Terakhir Tayang</div>
            <div className="dash-text">
              {dashboard?.fb_last_post_id ? (
                <>
                  <span className="dash-highlight">ID: {dashboard.fb_last_post_id}</span>
                  Tipe: {dashboard.fb_last_post_type === "jualan" ? "🛒 Jualan" : "💬 Umum"}<br/>
                  Pada: {formatReadableDate(dashboard.fb_last_post_time || "")}
                </>
              ) : "Belum ada post tayang"}
            </div>
          </div>
          <div className="dash-box">
            <div className="dash-title">Antrean Selanjutnya</div>
            <div className="dash-text">
              {dashboard?.fb_queue_count && dashboard.fb_queue_count > 0 ? (
                <>
                  <span className="dash-highlight">Ada {dashboard.fb_queue_count} konten antre</span>
                  Target: "{dashboard.fb_next_in_queue}"<br/>
                  Jam: <span style={{color: theme === "light" ? "#15803d" : "#86efac", fontWeight: 700}}>{config.channels.facebook.enabled ? getNextScheduleInfo(config.schedule.facebook.poster_times) : "Channel nonaktif"}</span>
                </>
              ) : "Antrean kosong, mohon isi Queue/facebook"}
            </div>
          </div>
        </div>
      </div>

      <section>
        <h2>Profil Akun</h2>
        <ChoiceButtons options={profileList.map((p) => ({ value: p.id, label: p.name || "(tanpa nama)" }))} value={config.id} onChange={handleSwitchProfile} />
        
        <div className="key-input-group" style={{ marginTop: 10 }}>
          <button type="button" onClick={() => { setShowNewProfileForm(!showNewProfileForm); setConfirmDelete(false); }}>+ Profil Baru</button>
          <button type="button" className="btn-remove" onClick={() => { setConfirmDelete(!confirmDelete); setShowNewProfileForm(false); }}>Hapus Profil Ini</button>
        </div>

        {showNewProfileForm && (
          <div style={{ marginTop: 10 }}>
            <label className="field-label">Nama profil baru</label>
            <div className="key-input-group">
              <input type="text" placeholder="Nama profil" value={newProfileName} onChange={(e) => setNewProfileName(e.target.value)} />
              <button type="button" onClick={handleCreateProfile}>Buat Profil</button>
            </div>
          </div>
        )}

        {confirmDelete && (
          <div style={{ marginTop: 10 }}>
            <p className="hint" style={{ color: "#fca5a5" }}>Hapus profil "{config.name}"? Jadwalnya akan ikut terhapus.</p>
            <div className="key-input-group">
              <button type="button" className="btn-remove" onClick={handleDeleteProfile}>Ya, hapus</button>
              <button type="button" onClick={() => setConfirmDelete(false)}>Batal</button>
            </div>
          </div>
        )}

        <label className="field-label" style={{ marginTop: 12 }}>Nama Profil</label>
        <input type="text" value={config.name} onChange={(e) => setConfig({ ...config, name: e.target.value })} />
      </section>

      <section className="platform-threads">
        <h2>Channel Threads</h2>
        <label className="toggle-row">
          <input type="checkbox" checked={config.channels.threads.enabled} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, threads: { ...config.channels.threads, enabled: e.target.checked } } })} />
          <span>{config.channels.threads.enabled ? "AKTIF" : "NONAKTIF"}</span>
        </label>
        <label className="field-label" style={{ marginTop: 12 }}>Threads User ID</label>
        <input type="text" value={config.channels.threads.user_id} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, threads: { ...config.channels.threads, user_id: e.target.value } } })} />
        <label className="field-label">Threads Access Token</label>
        <input type="password" value={config.channels.threads.access_token} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, threads: { ...config.channels.threads, access_token: e.target.value } } })} />
        <div className="key-input-group" style={{ marginTop: 8 }}>
          <button type="button" onClick={() => handleCheckToken("threads")} disabled={checkingToken !== ""}>
            {checkingToken === "threads" ? "Mengecek..." : "🔍 Cek Token Threads"}
          </button>
        </div>
        {tokenCheck.threads && <p className="hint" style={{ marginTop: 6 }}>{tokenCheck.threads}</p>}
      </section>

      <section className="platform-instagram">
        <h2>Channel Instagram</h2>
        <label className="toggle-row">
          <input type="checkbox" checked={config.channels.instagram.enabled} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, instagram: { ...config.channels.instagram, enabled: e.target.checked } } })} />
          <span>{config.channels.instagram.enabled ? "AKTIF" : "NONAKTIF"}</span>
        </label>
        <label className="field-label" style={{ marginTop: 12 }}>Instagram User ID</label>
        <input type="text" value={config.channels.instagram.user_id} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, instagram: { ...config.channels.instagram, user_id: e.target.value } } })} />
        <label className="field-label">Instagram Access Token (Instagram Login)</label>
        <input type="password" value={config.channels.instagram.access_token} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, instagram: { ...config.channels.instagram, access_token: e.target.value } } })} />
        <div className="key-input-group" style={{ marginTop: 8 }}>
          <button type="button" onClick={() => handleCheckToken("instagram")} disabled={checkingToken !== ""}>
            {checkingToken === "instagram" ? "Mengecek..." : "🔍 Cek Token Instagram"}
          </button>
        </div>
        {tokenCheck.instagram && <p className="hint" style={{ marginTop: 6 }}>{tokenCheck.instagram}</p>}
        <span className="hint" style={{ marginTop: 6 }}>
          Bahan masuk subfolder queue/instagram: nama_feed.jpg (JPEG, PNG ditolak), nama_feed_slide1.jpg (carousel), nama_reels.mp4, nama_story.jpg/mp4, nama_feed_link.txt untuk auto-DM.
        </span>
      </section>

      <section className="platform-facebook">
        <h2>Channel Facebook Halaman</h2>
        <label className="toggle-row">
          <input type="checkbox" checked={config.channels.facebook.enabled} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, facebook: { ...config.channels.facebook, enabled: e.target.checked } } })} />
          <span>{config.channels.facebook.enabled ? "AKTIF" : "NONAKTIF"}</span>
        </label>
        <label className="field-label" style={{ marginTop: 12 }}>Facebook Page ID</label>
        <input type="text" value={config.channels.facebook.page_id} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, facebook: { ...config.channels.facebook, page_id: e.target.value } } })} />
        <label className="field-label">Facebook Page Access Token</label>
        <input type="password" value={config.channels.facebook.page_access_token} onChange={(e) => setConfig({ ...config, channels: { ...config.channels, facebook: { ...config.channels.facebook, page_access_token: e.target.value } } })} />
        <div className="key-input-group" style={{ marginTop: 8 }}>
          <button type="button" onClick={() => handleCheckToken("facebook")} disabled={checkingToken !== ""}>
            {checkingToken === "facebook" ? "Mengecek..." : "🔍 Cek Token Facebook"}
          </button>
        </div>
        {tokenCheck.facebook && <p className="hint" style={{ marginTop: 6 }}>{tokenCheck.facebook}</p>}
        <label className="field-label" style={{ marginTop: 14 }}>Buat Token Halaman Jangka Panjang (tidak kedaluwarsa)</label>
        <span className="hint">Tempel App ID + App Secret aplikasi akariupostpage dan token pengguna pendek dari Graph API Explorer. Aplikasi menukarnya jadi jangka panjang lalu mengisi Page ID + token Halaman otomatis. App Secret tidak disimpan.</span>
        <input type="text" placeholder="App ID" value={fbAppId} onChange={(e) => setFbAppId(e.target.value)} />
        <input type="password" placeholder="App Secret" value={fbAppSecret} onChange={(e) => setFbAppSecret(e.target.value)} style={{ marginTop: 6 }} />
        <input type="password" placeholder="Token pengguna pendek dari Graph API Explorer" value={fbUserToken} onChange={(e) => setFbUserToken(e.target.value)} style={{ marginTop: 6 }} />
        <div className="key-input-group" style={{ marginTop: 8 }}>
          <button type="button" onClick={handleFbExchange}>🔄 Tukar Jadi Token Halaman Jangka Panjang</button>
        </div>
        {fbExchangeMsg && <p className="hint" style={{ marginTop: 6 }}>{fbExchangeMsg}</p>}

        <span className="hint" style={{ marginTop: 6 }}>
          Bahan masuk subfolder queue/facebook: nama.txt (teks), nama_feed.jpg/png (satu foto), nama_feed_slide1.jpg (multi-foto), nama_video.mp4 (video feed), nama_reels.mp4 (reels), nama_reels_link.txt/nama_video_link.txt untuk komentar link pertama otomatis.
        </span>
      </section>

      <section>
        <h2>Cloudflare R2 (hosting video/gambar)</h2>
        <label className="field-label">Cloudflare Account ID</label>
        <input type="text" value={config.r2.account_id} onChange={(e) => setConfig({ ...config, r2: { ...config.r2, account_id: e.target.value } })} />
        <label className="field-label">R2 Access Key ID</label>
        <input type="text" value={config.r2.access_key_id} onChange={(e) => setConfig({ ...config, r2: { ...config.r2, access_key_id: e.target.value } })} />
        <label className="field-label">R2 Secret Access Key</label>
        <input type="password" value={config.r2.secret_access_key} onChange={(e) => setConfig({ ...config, r2: { ...config.r2, secret_access_key: e.target.value } })} />
        <label className="field-label">Nama Bucket</label>
        <input type="text" value={config.r2.bucket_name} onChange={(e) => setConfig({ ...config, r2: { ...config.r2, bucket_name: e.target.value } })} />
        <label className="field-label">Public URL Base</label>
        <input type="text" value={config.r2.public_url_base} onChange={(e) => setConfig({ ...config, r2: { ...config.r2, public_url_base: e.target.value } })} />
      </section>

      <section>
        <h2>Gemini API Key</h2>
        {config.gemini_api_keys.map((key, index) => (
          <div className="gemini-key-row" key={index}>
            <label className="field-label">Key #{index + 1}</label>
            <div className="key-input-group">
              <input type="password" value={key} onChange={(e) => {
                const arr = [...config.gemini_api_keys]; arr[index] = e.target.value; setConfig({ ...config, gemini_api_keys: arr });
              }} />
              {config.gemini_api_keys.length > 1 && (
                <button type="button" className="btn-remove" onClick={() => {
                  const arr = config.gemini_api_keys.filter((_, i) => i !== index); setConfig({ ...config, gemini_api_keys: arr.length > 0 ? arr : [""] });
                }}>✕</button>
              )}
            </div>
          </div>
        ))}
        <button type="button" className="btn-add" onClick={() => setConfig({ ...config, gemini_api_keys: [...config.gemini_api_keys, ""] })}>+ Tambah Key</button>
      </section>

      <section>
        <h2>Balasan Komentar Otomatis (AI)</h2>
        <span className="hint">Sakelar terpisah per platform. Gaya bahasa di bawah dipakai bersama.</span>
        <label className="toggle-row platform-threads" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={!!config.ai_reply_threads_enabled} onChange={(e) => setConfig({ ...config, ai_reply_threads_enabled: e.target.checked, ai_reply_enabled: e.target.checked || !!config.ai_reply_instagram_enabled || !!config.ai_reply_facebook_enabled })} />
          <span>Threads: {config.ai_reply_threads_enabled ? "AKTIF" : "NONAKTIF"}</span>
        </label>
        <label className="toggle-row platform-instagram" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={!!config.ai_reply_instagram_enabled} onChange={(e) => setConfig({ ...config, ai_reply_instagram_enabled: e.target.checked, ai_reply_enabled: e.target.checked || !!config.ai_reply_threads_enabled || !!config.ai_reply_facebook_enabled })} />
          <span>Instagram: {config.ai_reply_instagram_enabled ? "AKTIF" : "NONAKTIF"}</span>
        </label>
        <label className="toggle-row platform-facebook" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={!!config.ai_reply_facebook_enabled} onChange={(e) => setConfig({ ...config, ai_reply_facebook_enabled: e.target.checked, ai_reply_enabled: e.target.checked || !!config.ai_reply_threads_enabled || !!config.ai_reply_instagram_enabled })} />
          <span>Facebook: {config.ai_reply_facebook_enabled ? "AKTIF" : "NONAKTIF"}</span>
        </label>
        {(config.ai_reply_threads_enabled || config.ai_reply_instagram_enabled || config.ai_reply_facebook_enabled) && (
          <>
            <label className="field-label" style={{ marginTop: 16 }}>Gaya Bahasa</label>
            <ChoiceButtons options={STYLE_PRESET_OPTIONS} value={config.ai_style_preset} onChange={(v) => setConfig({ ...config, ai_style_preset: v })} />
            <label className="field-label">Panjang Balasan (kalimat)</label>
            <input type="number" min={1} max={5} value={config.ai_max_sentences} onChange={(e) => setConfig({ ...config, ai_max_sentences: Number(e.target.value) })} />
            <label className="toggle-row" style={{ marginTop: 12 }}>
              <input type="checkbox" checked={!!config.ai_emoji_reply} onChange={(e) => setConfig({ ...config, ai_emoji_reply: e.target.checked })} />
              <span>Balas komentar emoji saja: {config.ai_emoji_reply ? "AKTIF" : "NONAKTIF (dilewati)"}</span>
            </label>
            <span className="hint">Per konten: tambahkan file nama_feed_noreply.txt (IG) / nama_feed_noreply.txt (FB) di antrean agar postingan itu tidak dibalas otomatis. Sakelar platform di atas mematikan balasan untuk seluruh profil.</span>
            <label className="field-label">Instruksi Tambahan</label>
            <textarea rows={3} value={config.ai_custom_instruction} onChange={(e) => setConfig({ ...config, ai_custom_instruction: e.target.value })} />
          </>
        )}
      </section>

      <section>
        <h2>Folder Konten</h2>
        <label className="field-label">Folder Queue</label>
        <div className="folder-picker-row"><input type="text" readOnly value={config.queue_folder} /><button type="button" onClick={() => pickFolder("queue_folder")}>Pilih</button></div>
        <label className="field-label">Folder Posted</label>
        <div className="folder-picker-row"><input type="text" readOnly value={config.posted_folder} /><button type="button" onClick={() => pickFolder("posted_folder")}>Pilih</button></div>
      </section>

      <section>
        <h2>Lokasi Program</h2>
        <label className="field-label">Path node.exe</label>
        <div className="folder-picker-row">
          <input type="text" value={config.node_exe_path} onChange={(e) => setConfig({ ...config, node_exe_path: e.target.value })} />
          <button type="button" onClick={handleDetectNode}>Deteksi</button>
        </div>
                    {/* === TAMBAHKAN KODE INI DI SINI === */}
        <span className="hint" style={{ marginTop: "6px", marginBottom: "14px", color: "#fca5a5" }}>
          *Wajib install Node.js (versi LTS) dari nodejs.org terlebih dahulu sebelum klik Deteksi atau Memakai Aplikasi ini.
        </span>
        {/* ================================= */}
        <label className="field-label">Folder Proyek</label>
        <div className="folder-picker-row"><input type="text" readOnly value={config.project_folder} /><button type="button" onClick={() => pickFolder("project_folder")}>Pilih</button></div>
        
        <button type="button" className="btn-save" style={{ marginTop: 14 }} onClick={handleSetupProject} disabled={settingUp}>
          {settingUp ? "Menyiapkan..." : "⚡ Setup Otomatis (folder + file + npm install)"}
        </button>
        {setupLog.length > 0 && <div className="log-box">{setupLog.map((l, i) => <div key={i} className={l.includes("GAGAL") ? "log-fail" : "log-ok"}>{l}</div>)}</div>}
      </section>

      <section className="platform-threads">
        <h2>Jadwal Threads (Windows Task Scheduler)</h2>
        <label className="field-label">Jam Posting (Format 24 Jam)</label>
        {config.schedule.threads.poster_times.map((time, index) => (
          <div className="key-input-group" key={index} style={{ marginBottom: 6 }}>
            <input type="text" maxLength={5} placeholder="07:30" value={time} onChange={(e) => {
              const arr = [...config.schedule.threads.poster_times]; arr[index] = e.target.value; setConfig({ ...config, schedule: { ...config.schedule, threads: { ...config.schedule.threads, poster_times: arr } } });
            }} />
            {config.schedule.threads.poster_times.length > 1 && (
              <button type="button" className="btn-remove" onClick={() => {
                const arr = config.schedule.threads.poster_times.filter((_, i) => i !== index); setConfig({ ...config, schedule: { ...config.schedule, threads: { ...config.schedule.threads, poster_times: arr.length > 0 ? arr : ["07:00"] } } });
              }}>✕</button>
            )}
          </div>
        ))}
        <button type="button" className="btn-add" onClick={() => setConfig({ ...config, schedule: { ...config.schedule, threads: { ...config.schedule.threads, poster_times: [...config.schedule.threads.poster_times, "12:00"] } } })}>+ Tambah Jam</button>

        <label className="field-label" style={{ marginTop: 16 }}>Interval Reply Checker (menit)</label>
        <input type="number" min={1} value={config.schedule.threads.reply_checker_interval_minutes} onChange={(e) => setConfig({ ...config, schedule: { ...config.schedule, threads: { ...config.schedule.threads, reply_checker_interval_minutes: Number(e.target.value) } } })} />

        <label className="field-label">Interval Comment Responder (menit)</label>
        <input type="number" min={1} disabled={!config.ai_reply_threads_enabled && !config.ai_reply_instagram_enabled && !config.ai_reply_facebook_enabled} value={config.schedule.threads.comment_responder_interval_minutes} onChange={(e) => setConfig({ ...config, schedule: { ...config.schedule, threads: { ...config.schedule.threads, comment_responder_interval_minutes: Number(e.target.value) } } })} />

        <label className="field-label">Refresh Token (Hari & Jam)</label>
        <ChoiceButtons options={HARI_OPTIONS} value={config.schedule.threads.refresh_token_day} onChange={(v) => setConfig({ ...config, schedule: { ...config.schedule, threads: { ...config.schedule.threads, refresh_token_day: v } } })} />
        <div className="key-input-group" style={{ marginTop: 8 }}>
          <input type="text" maxLength={5} placeholder="03:00" value={config.schedule.threads.refresh_token_time} onChange={(e) => setConfig({ ...config, schedule: { ...config.schedule, threads: { ...config.schedule.threads, refresh_token_time: e.target.value } } })} />
        </div>

      </section>

      <section className="platform-instagram">
        <h2>Jadwal Instagram (Windows Task Scheduler)</h2>
        <label className="field-label">Jam Posting (Format 24 Jam)</label>
        {config.schedule.instagram.poster_times.map((time, index) => (
          <div className="key-input-group" key={index} style={{ marginBottom: 6 }}>
            <input type="text" maxLength={5} placeholder="08:30" value={time} onChange={(e) => {
              const arr = [...config.schedule.instagram.poster_times]; arr[index] = e.target.value; setConfig({ ...config, schedule: { ...config.schedule, instagram: { ...config.schedule.instagram, poster_times: arr } } });
            }} />
            {config.schedule.instagram.poster_times.length > 1 && (
              <button type="button" className="btn-remove" onClick={() => {
                const arr = config.schedule.instagram.poster_times.filter((_, i) => i !== index); setConfig({ ...config, schedule: { ...config.schedule, instagram: { ...config.schedule.instagram, poster_times: arr.length > 0 ? arr : ["08:00"] } } });
              }}>✕</button>
            )}
          </div>
        ))}
        <button type="button" className="btn-add" onClick={() => setConfig({ ...config, schedule: { ...config.schedule, instagram: { ...config.schedule.instagram, poster_times: [...config.schedule.instagram.poster_times, "19:00"] } } })}>+ Tambah Jam</button>

        <label className="field-label" style={{ marginTop: 16 }}>Refresh Token Instagram (Hari & Jam)</label>
        <ChoiceButtons options={HARI_OPTIONS} value={config.schedule.instagram.refresh_token_day} onChange={(v) => setConfig({ ...config, schedule: { ...config.schedule, instagram: { ...config.schedule.instagram, refresh_token_day: v } } })} />
        <div className="key-input-group" style={{ marginTop: 8 }}>
          <input type="text" maxLength={5} placeholder="03:30" value={config.schedule.instagram.refresh_token_time} onChange={(e) => setConfig({ ...config, schedule: { ...config.schedule, instagram: { ...config.schedule.instagram, refresh_token_time: e.target.value } } })} />
        </div>
        <span className="hint" style={{ marginTop: 6 }}>
          Bedakan jam refresh dari Threads agar .env tidak ditulis bersamaan. Responder Instagram (trigger, auto-DM, AI) mengikuti sakelar Balasan Komentar Instagram dan interval Comment Responder.
        </span>
      </section>

      <section className="platform-facebook">
        <h2>Jadwal Facebook (Windows Task Scheduler)</h2>
        <label className="field-label">Jam Posting (Format 24 Jam)</label>
        {config.schedule.facebook.poster_times.map((time, index) => (
          <div className="key-input-group" key={index} style={{ marginBottom: 6 }}>
            <input type="text" maxLength={5} placeholder="09:00" value={time} onChange={(e) => {
              const arr = [...config.schedule.facebook.poster_times]; arr[index] = e.target.value; setConfig({ ...config, schedule: { ...config.schedule, facebook: { ...config.schedule.facebook, poster_times: arr } } });
            }} />
            {config.schedule.facebook.poster_times.length > 1 && (
              <button type="button" className="btn-remove" onClick={() => {
                const arr = config.schedule.facebook.poster_times.filter((_, i) => i !== index); setConfig({ ...config, schedule: { ...config.schedule, facebook: { ...config.schedule.facebook, poster_times: arr.length > 0 ? arr : ["09:00"] } } });
              }}>✕</button>
            )}
          </div>
        ))}
        <button type="button" className="btn-add" onClick={() => setConfig({ ...config, schedule: { ...config.schedule, facebook: { ...config.schedule.facebook, poster_times: [...config.schedule.facebook.poster_times, "19:00"] } } })}>+ Tambah Jam</button>
        <span className="hint" style={{ marginTop: 6 }}>
          Page token long-lived tidak kedaluwarsa sendiri, jadi tidak ada refresh token Facebook. Responder Facebook (trigger + AI) mengikuti sakelar Balasan Komentar Facebook dan interval Comment Responder.
        </span>
      </section>

      <section>
        <h2>Aktifkan / Matikan Bot</h2>
        <span className="hint">Memasang jadwal semua channel yang AKTIF dan mencabut jadwal channel yang NONAKTIF.</span>
        {/* TOMBOL ON & OFF */}
        <div style={{ display: "flex", gap: "10px", marginTop: "16px" }}>
          <button type="button" className="btn-save" style={{ flex: 2 }} onClick={handleApplySchedule} disabled={applying}>
            {applying ? "Proses..." : "▶ Aktifkan Bot (Simpan & Terapkan)"}
          </button>
          
          <button type="button" className="btn-save" style={{ flex: 1, background: "#ef4444", boxShadow: "none" }} onClick={handleDisableSchedule} disabled={applying}>
            ⏹ Matikan (OFF)
          </button>
        </div>
        
        {scheduleLog.length > 0 && <div className="log-box">{scheduleLog.map((l, i) => <div key={i} className={l.includes("GAGAL") ? "log-fail" : "log-ok"}>{l}</div>)}</div>}
      </section>

      <button type="button" className="btn-save" onClick={handleSave}>Simpan Pengaturan Saja</button>
      {status && <p className="status">{status}</p>}

      </>)}

      {/* ==================================================== */}
      {/* MODAL MANUAL BOOK */}
      {/* ==================================================== */}
      {showManual && (
        <div className="modal-overlay" onClick={() => setShowManual(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            
            <div className="modal-header">
              <h2 className="dash-highlight" style={{ margin: 0 }}>📖 Buku Panduan</h2>
              <button className="modal-close" onClick={() => setShowManual(false)}>✕</button>
            </div>
            
            <div className="modal-body">
              <pre className="manual-text">{MANUAL_BOOK_TEXT}</pre>
            </div>

          </div>
        </div>
      )}
      
    </div>
  );
}
