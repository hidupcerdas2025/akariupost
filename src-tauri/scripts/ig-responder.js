// ig-responder.js
// MESIN AUTO-KOMEN & AUTO-DM INSTAGRAM
// Fitur:
// 1. Post Jualan -> Deteksi trigger kata kunci -> Balas Komen Publik -> Kirim DM (Link Affiliate).
// 2. Fallback Jualan -> Jika DM gagal (akun di-private), otomatis kasih link di komen publik.
// 3. Post Non-Jualan -> Memakai AI Gemini untuk membalas natural.
// Jalur token: Instagram Login (graph.instagram.com). Butuh izin
// instagram_business_manage_comments dan instagram_business_manage_messages.

require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const IG_USER_ID = process.env.IG_USER_ID;
const IG_ACCESS_TOKEN = process.env.IG_ACCESS_TOKEN;
const API_BASE = 'https://graph.instagram.com/v23.0'; // Instagram Login

const GEMINI_API_KEYS = (process.env.GEMINI_API_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);

const POSTED_INDEX_FILE = path.join(__dirname, 'ig-posted-index.json');
const REPLIED_COMMENTS_FILE = path.join(__dirname, 'ig-replied-comments.json');
const TRIGGER_RULES_FILE = path.join(__dirname, 'trigger-rules.json');
const AI_STYLE_FILE = path.join(__dirname, 'ai-style.json');
const LOG_FILE = path.join(__dirname, 'ig-responder.log');
const LOCK_FILE = path.join(__dirname, 'ig-responder.lock');

const POST_MAX_AGE_HOURS = 72; // Hanya patroli di postingan 3 hari terakhir (hemat API)
const MIN_COMMENT_LENGTH = 3;

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  console.log(line.trim());
  try { fs.appendFileSync(LOG_FILE, line); } catch (e) {}
}

function loadJson(filePath, fallback) {
  try { return fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf-8')) : fallback; } 
  catch (e) { return fallback; }
}

function saveJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function normalizeAffiliateLink(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>"']*)?/i);
  if (!match) return '';
  return match[0].replace(/[.,;:!?)\]}]+$/, '');
}

// ====================================================
// 1. AMBIL POSTINGAN & KOMENTAR TERBARU
// ====================================================
function getRecentPosts() {
  const index = loadJson(POSTED_INDEX_FILE, []);
  const cutoff = Date.now() - POST_MAX_AGE_HOURS * 60 * 60 * 1000;
  return index
    .filter(entry => new Date(entry.postedAt).getTime() >= cutoff)
    .map(entry => ({ ...entry, affiliateLink: normalizeAffiliateLink(entry.affiliateLink) }));
}

async function fetchComments(mediaId) {
  const res = await axios.get(`${API_BASE}/${mediaId}/comments`, {
    params: { fields: 'id,text,username,timestamp,from', access_token: IG_ACCESS_TOKEN },
  });
  return res.data.data || [];
}

// ====================================================
// 2. META GRAPH API (BALAS KOMEN & DM)
// ====================================================
async function replyCommentPublicly(commentId, text) {
  const res = await axios.post(`${API_BASE}/${commentId}/replies`, null, {
    params: { message: text, access_token: IG_ACCESS_TOKEN }
  });
  return res.data.id;
}

async function sendPrivateReplyDM(commentId, text) {
  const payload = {
    recipient: { comment_id: commentId },
    message: { text: text }
  };
  const res = await axios.post(`${API_BASE}/${IG_USER_ID}/messages`, payload, {
    params: { access_token: IG_ACCESS_TOKEN }
  });
  return res.data;
}

// ====================================================
// 3. LOGIKA TRIGGER JUALAN
// ====================================================
const DEFAULT_DM_MESSAGE = 'Halo kak, ini link produknya ya. Harga dan detailnya bisa dicek di sini 🙏';
const DEFAULT_REPLY_COMMENT = 'Sudah saya kirim link produknya ke DM ya kak 🙏';

// Niat beli tidak selalu memakai kata LINK. Deteksi bawaan ini tetap
// bekerja walau trigger-rules.json lama di Folder Proyek belum diganti.
const PURCHASE_INTENT_PATTERNS = [
  /\blink\b/i,
  /\b(harga|berapa|price)\b/i,
  /\b(order|cod|checkout|check\s*out|keranjang|shopee)\b/i,
  /\b(beli|belinya|pembelian)\b.{0,24}\b(dimana|di\s*mana|gimana|bagaimana|caranya|cara)\b/i,
  /\b(dimana|di\s*mana|gimana|bagaimana|caranya|cara)\b.{0,24}\b(beli|belinya|order|checkout)\b/i,
  /\b(mau|pengen|pingin|ingin|pengin)\b.{0,16}\b(beli|order|checkout)\b/i,
  /\b(dijual|jualan|toko|tokonya)\b.{0,16}\b(dimana|di\s*mana)\b/i,
];

function normalizeTriggerRule(rule) {
  const source = rule || {};
  return {
    ...source,
    // trigger-rules.json lama memakai "reply"; responder IG lama membaca
    // "dm_message" dan "reply_comment" saja sehingga nilainya undefined.
    dm_message: String(source.dm_message || source.reply || DEFAULT_DM_MESSAGE).trim() || DEFAULT_DM_MESSAGE,
    reply_comment: String(source.reply_comment || DEFAULT_REPLY_COMMENT).trim() || DEFAULT_REPLY_COMMENT,
  };
}

function matchTriggerRule(commentText) {
  const text = String(commentText || '');
  if (PURCHASE_INTENT_PATTERNS.some(pattern => pattern.test(text))) {
    return normalizeTriggerRule({});
  }

  const rulesConfig = loadJson(TRIGGER_RULES_FILE, { rules: [] });
  const lowerText = text.toLowerCase();

  for (const rule of rulesConfig.rules || []) {
    const matched = (rule.keywords || []).some(kw => lowerText.includes(String(kw).toLowerCase()));
    if (matched) return normalizeTriggerRule(rule);
  }
  return null;
}

// ====================================================
// 4. LOGIKA AI GEMINI (NON-JUALAN)
// ====================================================
const STYLE_TEMPLATES = {
  ramah_sopan: 'Gaya bahasa: ramah, sopan, formal ringan (seperti admin brand profesional tapi hangat).',
  santai_gaul: 'Gaya bahasa: santai dan akrab, seperti ngobrol dengan teman dekat. Boleh pakai kata sehari-hari.',
  lucu_receh: 'Gaya bahasa: lucu, receh, banyak candaan ringan, boleh pakai emoji.',
};

const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];
function emojiReplyEnabled(){ try{ return !!JSON.parse(fs.readFileSync(AI_STYLE_FILE,'utf8')).emoji_reply; }catch(e){ return false; } }
function geminiErrorText(err) {
  const status = err.response?.status;
  const msg = err.response?.data?.error?.message || err.message || String(err);
  return (status ? 'HTTP ' + status + ': ' : '') + msg;
}

async function generateAiReply(postCaption, commentText) {
  if (GEMINI_API_KEYS.length === 0) return null;

  const styleConfig = loadJson(AI_STYLE_FILE, { style_preset: 'ramah_sopan', max_sentences: 2, custom_instruction: '' });
  const maxSentences = styleConfig.max_sentences || 2;

  let styleText = styleConfig.style_preset === 'custom' 
    ? (styleConfig.custom_instruction || 'Gaya bahasa santai') 
    : (STYLE_TEMPLATES[styleConfig.style_preset] || STYLE_TEMPLATES.ramah_sopan);

  if (styleConfig.style_preset !== 'custom' && styleConfig.custom_instruction) {
    styleText += `\nAturan tambahan: ${styleConfig.custom_instruction}`;
  }

  const prompt = `Ini adalah caption postingan Instagram saya:
---
${postCaption}
---
Ini komentar dari netizen:
---
${commentText}
---
Balas komentar netizen ini dalam Bahasa Indonesia, maksimal ${maxSentences} kalimat.
${styleText}
Sesuaikan balasan dengan konteks postingan: konten motivasi dibalas nyambung temanya, konten produk dibalas soal produknya. DILARANG mengklaim sudah mengirim DM, link, atau pesan apa pun. DILARANG menyebut link/DM/cek bio/hubungi admin kecuali caption di atas memang menyebutnya. Kalau komentar bertanya harga/cara beli dan caption tidak menyebut caranya, jawab ramah dan arahkan bertanya lebih lanjut di komentar. Balas dalam bahasa yang sama dengan komentar. Jangan pakai tanda kutip di jawabanmu.`;

  for (let i = 0; i < GEMINI_API_KEYS.length; i++) {
    for (const model of GEMINI_MODELS) {
      try {
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEYS[i]}`,
          { contents: [{ parts: [{ text: prompt }] }] }
        );
        const reply = res.data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (reply) return reply;
        log(`[AI] Key #${i + 1} model ${model}: respons kosong, mencoba berikutnya...`);
      } catch (err) {
        log(`[AI] Key #${i + 1} model ${model} gagal: ${geminiErrorText(err)}`);
      }
    }
  }
  return null;
}

// ====================================================
// 5. PROSES UTAMA
// ====================================================
let lockOwned = false;
function acquireLock() {
  try { const fd = fs.openSync(LOCK_FILE, 'wx'); fs.closeSync(fd); lockOwned = true; return true; }
  catch (err) {
    if (err.code !== 'EEXIST') return true;
    try {
      if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs > 2 * 60 * 60 * 1000) {
        fs.writeFileSync(LOCK_FILE, String(Date.now())); lockOwned = true; return true;
      }
    } catch (e) {}
    return false;
  }
}
function releaseLock() {
  if (!lockOwned) return;
  try { fs.unlinkSync(LOCK_FILE); } catch (e) {}
  lockOwned = false;
}

async function main() {
  log('=== Menjalankan IG Responder (Cek Komen & DM) ===');
  if (!IG_USER_ID || !IG_ACCESS_TOKEN) { log('ERROR: IG_USER_ID/IG_ACCESS_TOKEN belum diisi di .env'); return; }
  if (!acquireLock()) { log('Proses responder sebelumnya masih berjalan.'); return; }
  try {
    await runResponder();
  } finally {
    releaseLock();
  }
}

async function runResponder() {

  const repliedComments = new Set(loadJson(REPLIED_COMMENTS_FILE, []));
  const recentPosts = getRecentPosts();

  log(`Patroli ${recentPosts.length} post dalam 72 jam terakhir.`);
  if (recentPosts.length === 0) {
    log('Tidak ada post dalam 72 jam terakhir. Selesai.');
    return;
  }

  let newlyReplied = [];

  for (const post of recentPosts) {
    if (post.noReply) { log(`[DIAGNOSIS] Post ${post.postId} dilewati: ditandai _noreply.`); continue; }
    let comments = [];
    try {
      comments = await fetchComments(post.postId);
    } catch (err) {
      const status = err.response?.status || '-';
      const metaError = err.response?.data?.error;
      const msg = metaError
        ? `${metaError.message || 'Error Meta tanpa pesan'} (code ${metaError.code ?? '-'}, subcode ${metaError.error_subcode ?? '-'}, type ${metaError.type || '-'})`
        : err.message;
      log(`[DIAGNOSIS] Post ${post.postId} (${post.postFormat || post.type || 'format tidak tercatat'}): gagal ambil komentar, HTTP ${status}: ${msg}`);
      continue;
    }

    log(`[DIAGNOSIS] Post ${post.postId} (${post.postFormat || post.type || 'format tidak tercatat'}): API mengembalikan ${comments.length} komentar.`);

    for (const comment of comments) {
      const commenter = comment.username || comment.from?.username || comment.from?.id || 'tidak diketahui';
      // Jangan balas komentar/balasan akun sendiri (penyebab balasan berulang).
      if (comment.from?.id && String(comment.from.id) === String(IG_USER_ID)) {
        log(`[DIAGNOSIS] Komentar ${comment.id} dilewati: komentar akun sendiri.`);
        newlyReplied.push(comment.id);
        repliedComments.add(comment.id);
        continue;
      }
      if (repliedComments.has(comment.id)) {
        log(`[DIAGNOSIS] Komentar ${comment.id} dari ${commenter} dilewati: sudah dibalas.`);
        continue;
      }

      const textClean = (comment.text || '').trim();
      if ((textClean.length < MIN_COMMENT_LENGTH || !/[a-zA-Z]/.test(textClean)) && !emojiReplyEnabled()) {
        log(`[DIAGNOSIS] Komentar ${comment.id} dari ${commenter} dilewati: emoji/terlalu pendek (pengaturan balas emoji mati).`);
        newlyReplied.push(comment.id);
        continue;
      }

      log(`[Komen Baru] di Post ${post.postId}: "${textClean}"`);

      try {
        // SKENARIO 1: POST JUALAN (Kirim DM atau Lempar ke AI)
        if (post.type === 'jualan' && post.affiliateLink) {
          const rule = matchTriggerRule(textClean);
          
          if (rule) {
            log(`Trigger jualan cocok! Mengirim DM ke netizen...`);
            const fullDmText = `${rule.dm_message}\n${post.affiliateLink}`;
            
            let dmSent = false;
            try {
              // 1. Coba kirim DM dulu (Private Reply)
              await sendPrivateReplyDM(comment.id, fullDmText);
              dmSent = true;
              log(`[SUKSES DM] Pesan affiliate terkirim!`);
            } catch (dmErr) {
              // FALLBACK: Kalau DM gagal (misal netizen private akun)
              log(`[GAGAL DM] Akun mungkin diprivate. Fallback ke komen publik.`);
              const fallbackText = `Halo kak! Sayang sekali DM kakak tidak bisa kami kirimi pesan 😢. Ini link produknya ya kak: ${post.affiliateLink}`;
              const replyId = await replyCommentPublicly(comment.id, fallbackText);
              if (replyId) { newlyReplied.push(replyId); repliedComments.add(replyId); }
            }

            if (dmSent) {
              try {
                // 2. Balas komen publik (Cek DM ya kak). Kegagalan di sini
                // tidak boleh memicu fallback link publik karena DM sudah
                // terkirim dan komentar asal tetap ditandai selesai di bawah.
                const replyId = await replyCommentPublicly(comment.id, rule.reply_comment);
                if (replyId) { newlyReplied.push(replyId); repliedComments.add(replyId); }
              } catch (replyErr) {
                const msg = replyErr.response?.data?.error?.message || replyErr.message;
                log(`[GAGAL BALAS PUBLIK] DM sudah terkirim, fallback link publik tidak dikirim: ${msg}`);
              }
            }
            newlyReplied.push(comment.id);

          } else {
            // JIKA BUKAN KATA KUNCI JUALAN -> LEMPAR KE AI GEMINI!
            log(`[HYBRID] Komen tidak ada trigger jualan, melempar ke AI Gemini...`);
            const aiReply = await generateAiReply(post.captionText, textClean);
            if (aiReply) {
              const replyId = await replyCommentPublicly(comment.id, aiReply);
              if (replyId) { newlyReplied.push(replyId); repliedComments.add(replyId); }
              log(`[SUKSES AI] Balas komen umum di post jualan: "${aiReply}"`);
              newlyReplied.push(comment.id);
            } else {
              log(`[SKIP] AI gagal membuat balasan.`);
            }
          }
        }
        
        // SKENARIO 2: POST UMUM (Balas via AI Gemini)
        else {
          const aiReply = await generateAiReply(post.captionText, textClean);
          if (aiReply) {
            const replyId = await replyCommentPublicly(comment.id, aiReply);
            if (replyId) { newlyReplied.push(replyId); repliedComments.add(replyId); }
            log(`[SUKSES AI] Balas komen: "${aiReply}"`);
            newlyReplied.push(comment.id);
          } else {
            log(`[SKIP] AI gagal membuat balasan (mungkin limit API).`);
          }
        }
      } catch (err) {
        const msg = err.response?.data?.error?.message || err.message;
        log(`[ERROR] Gagal membalas komen ${comment.id}: ${msg}`);
      }
    }
  }

  // Simpan ID komentar yang sudah dibalas agar tidak di-spam bot berulang kali
  if (newlyReplied.length > 0) {
    const allReplied = [...new Set([...Array.from(repliedComments), ...newlyReplied])];
    // Batasi memori agar file JSON tidak bengkak (simpan 5000 komen terakhir saja)
    const trimmedReplied = allReplied.length > 5000 ? allReplied.slice(allReplied.length - 5000) : allReplied;
    saveJson(REPLIED_COMMENTS_FILE, trimmedReplied);
    log(`Selesai. ${newlyReplied.length} komentar baru berhasil dibalas.`);
  } else {
    log('Selesai. Tidak ada komentar baru yang perlu dibalas.');
  }
}

main();
