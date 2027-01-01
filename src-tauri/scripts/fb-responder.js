// fb-responder.js
// MESIN AUTO-KOMEN FACEBOOK HALAMAN
// Membalas komentar di postingan Halaman sendiri (yang tercatat di
// fb-posted-index.json, 72 jam terakhir):
// 1. Komentar cocok trigger kata kunci (trigger-rules.json) -> balas
//    teks rule; bila postingan punya link affiliate (_link.txt),
//    linknya ditempel di balasan publik yang sama (FB tidak ada auto-DM).
//    Template lama yang menyuruh audiens komen kata kunci diganti otomatis.
// 2. Komentar lain -> balasan AI Gemini sesuai gaya bahasa profil.
// Komentar link pertama reels/video ditangani fb-link-commenter.js.
// Komentar dari Halaman sendiri dilewati agar tidak membalas diri sendiri.
// Butuh izin pages_manage_posts + pages_read_engagement.

require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const FB_PAGE_ID = process.env.FB_PAGE_ID;
const FB_PAGE_ACCESS_TOKEN = process.env.FB_PAGE_ACCESS_TOKEN;
const API_BASE = 'https://graph.facebook.com/v23.0';

const GEMINI_API_KEYS = (process.env.GEMINI_API_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);

const POSTED_INDEX_FILE = path.join(__dirname, 'fb-posted-index.json');
const REPLIED_COMMENTS_FILE = path.join(__dirname, 'fb-replied-comments.json');
const TRIGGER_RULES_FILE = path.join(__dirname, 'trigger-rules.json');
const AI_STYLE_FILE = path.join(__dirname, 'ai-style.json');
const LOG_FILE = path.join(__dirname, 'fb-responder.log');
const LOCK_FILE = path.join(__dirname, 'fb-responder.lock');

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

async function fetchComments(postId) {
  const res = await axios.get(`${API_BASE}/${postId}/comments`, {
    params: { fields: 'id,message,from', access_token: FB_PAGE_ACCESS_TOKEN },
  });
  return res.data.data || [];
}

// ====================================================
// 2. META PAGES API (BALAS KOMEN)
// ====================================================
async function replyComment(commentId, text) {
  const res = await axios.post(`${API_BASE}/${commentId}/comments`, null, {
    params: { message: text, access_token: FB_PAGE_ACCESS_TOKEN }
  });
  return res.data.id;
}

// ====================================================
// 3. LOGIKA TRIGGER
// trigger-rules.json memakai field "reply" (Threads); format IG memakai
// "reply_comment"/"dm_message". Keduanya diterima di sini.
// ====================================================
function matchTriggerRule(commentText) {
  const rulesConfig = loadJson(TRIGGER_RULES_FILE, { rules: [] });
  const lowerText = commentText.toLowerCase();

  for (const rule of rulesConfig.rules) {
    const matched = (rule.keywords || []).some(kw => lowerText.includes(kw.toLowerCase()));
    if (matched) return rule;
  }
  return null;
}

function sanitizeFacebookTriggerReply(replyText) {
  const text = String(replyText || '').trim();
  const tellsAudienceToCommentKeyword =
    /\b(komen|comment|ketik|tulis)\b[^\n]{0,40}\b(link|kata kunci|keyword)\b/i.test(text) ||
    /\bsilakan\s+(komen|comment|ketik|tulis)\b/i.test(text);
  return tellsAudienceToCommentKeyword
    ? 'Ini link produknya kak, silakan dicek ya 🙏'
    : text;
}

// ====================================================
// 4. LOGIKA AI GEMINI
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

  const prompt = `Ini adalah caption postingan Facebook Halaman saya:
---
${postCaption}
---
Ini komentar dari netizen:
---
${commentText}
---
Balas komentar netizen ini dalam Bahasa Indonesia, maksimal ${maxSentences} kalimat.
${styleText}
Sesuaikan balasan dengan konteks postingan: konten motivasi dibalas nyambung temanya, konten produk dibalas soal produknya. DILARANG mengklaim sudah mengirim DM, link, atau pesan apa pun. DILARANG menyebut link/DM/cek bio/hubungi admin dan DILARANG menyuruh komentar kata kunci apa pun, karena link produk sudah otomatis ditempel di bawah balasan ini. Abaikan ajakan komen kata kunci di caption. Kalau komentar bertanya harga/cara beli dan caption tidak menyebut caranya, jawab ramah dan arahkan bertanya lebih lanjut di komentar. Balas dalam bahasa yang sama dengan komentar. Jangan pakai tanda kutip di jawabanmu.`;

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
  log('=== Menjalankan FB Responder (Cek Komen Halaman) ===');
  if (!FB_PAGE_ID || !FB_PAGE_ACCESS_TOKEN) { log('ERROR: FB_PAGE_ID/FB_PAGE_ACCESS_TOKEN belum diisi di .env'); return; }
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

  const newlyReplied = [];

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
      if (repliedComments.has(comment.id)) {
        log(`[DIAGNOSIS] Komentar ${comment.id} dilewati: sudah dibalas.`);
        continue;
      }
      // Jangan balas komentar Halaman sendiri.
      if (comment.from && String(comment.from.id) === String(FB_PAGE_ID)) {
        log(`[DIAGNOSIS] Komentar ${comment.id} dilewati: komentar Halaman sendiri.`);
        continue;
      }

      const textClean = (comment.message || '').trim();
      if ((textClean.length < MIN_COMMENT_LENGTH || !/[a-zA-Z]/.test(textClean)) && !emojiReplyEnabled()) {
        log(`[DIAGNOSIS] Komentar ${comment.id} dilewati: emoji/terlalu pendek (pengaturan balas emoji mati).`);
        newlyReplied.push(comment.id);
        continue;
      }

      log(`[Komen Baru] di Post ${post.postId}: "${textClean}"`);

      try {
        const rule = matchTriggerRule(textClean);
        if (rule) {
          let replyText = sanitizeFacebookTriggerReply(rule.reply || rule.reply_comment || '');
          if (post.affiliateLink && !replyText.includes(post.affiliateLink)) {
            replyText = replyText ? `${replyText}\n${post.affiliateLink}` : post.affiliateLink;
          }
          if (!replyText) {
            log('[SKIP] Rule trigger tidak punya teks balasan.');
            continue;
          }
          const replyId = await replyComment(comment.id, replyText);
          if (replyId) { newlyReplied.push(replyId); repliedComments.add(replyId); }
          log('[SUKSES TRIGGER] Komentar dibalas sesuai rule.');
          newlyReplied.push(comment.id);
          repliedComments.add(comment.id);
        } else {
          let aiReply = await generateAiReply(post.captionText, textClean);
          if (aiReply) {
            // Postingan berlink: link produk selalu ditempel di baris
            // terakhir balasan, audiens tidak perlu tahu kata kunci.
            if (post.affiliateLink && !aiReply.includes(post.affiliateLink)) {
              aiReply = `${aiReply}\n${post.affiliateLink}`;
            }
            const replyId = await replyComment(comment.id, aiReply);
            if (replyId) { newlyReplied.push(replyId); repliedComments.add(replyId); }
            log(`[SUKSES AI] Balas komen: "${aiReply}"`);
            newlyReplied.push(comment.id);
            repliedComments.add(comment.id);
          } else {
            log('[SKIP] AI gagal membuat balasan (mungkin limit API).');
          }
        }
      } catch (err) {
        const msg = err.response?.data?.error?.message || err.message;
        log(`[ERROR] Gagal membalas komen ${comment.id}: ${msg}`);
      }
    }
  }

  if (newlyReplied.length > 0) {
    const allReplied = [...new Set([...Array.from(repliedComments), ...newlyReplied])];
    const trimmedReplied = allReplied.length > 5000 ? allReplied.slice(allReplied.length - 5000) : allReplied;
    saveJson(REPLIED_COMMENTS_FILE, trimmedReplied);
    log(`Selesai. ${newlyReplied.length} komentar baru berhasil dibalas.`);
  } else {
    log('Selesai. Tidak ada komentar baru yang perlu dibalas.');
  }
}

main().catch(err => log(`ERROR tak terduga: ${err.message || err}`));
