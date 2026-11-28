const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage } = require('@whiskeysockets/baileys');
const pino = require('pino');
const { Image: WebPImage } = require('node-webpmux');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const runFile = promisify(execFile);

const PREFIXES = ['.', '!', '#'];
const STICKER_PACK_NAME = 'ngapain deck?';
const STICKER_PACK_PUBLISHER = 'https://github.com/apap09/simple-wabot';
const mediaCache = new Map();
const MAX_MEDIA_BYTES = 15 * 1024 * 1024;

const menuText = () => `╭─ SIMPLE WABOT ─╮\n│ Prefix: .  !  #\n├─────────────────┤\n│ menu             │ Show menu\n│ s/stiker/sticker │ Photo or GIF to sticker\n│ ss/stikersuara/  │ Send sticker + audio pair\n│ stickersuara     │\n╰─────────────────╯\n\nSticker pack name: ${STICKER_PACK_NAME}\nReply to media with a command, or use a command as its caption.\nSticker-audio workflow: send a sticker > reply to it with an audio/voice note > reply to that audio with .ss (or !ss / #ss). The bot sends the saved sticker and audio as a pair; WhatsApp does not embed audio inside a standard sticker.`;

function getMessageContent(msg) {
  let m = msg.message;
  if (!m) return null;
  if (m.ephemeralMessage) m = m.ephemeralMessage.message;
  if (m.viewOnceMessage) m = m.viewOnceMessage.message;
  if (m.viewOnceMessageV2) m = m.viewOnceMessageV2.message;
  return m;
}
function extractText(msg) {
  const m = getMessageContent(msg);
  return m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption || m?.videoMessage?.caption || m?.documentMessage?.caption || '';
}
function quotedMessage(msg) {
  const m = getMessageContent(msg);
  const ctx = m?.extendedTextMessage?.contextInfo || m?.imageMessage?.contextInfo || m?.videoMessage?.contextInfo || m?.audioMessage?.contextInfo;
  if (!ctx?.quotedMessage) return null;
  return { key: { remoteJid: msg.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant }, message: ctx.quotedMessage };
}
function normalizeMedia(m) {
  if (!m) return null;
  if (m.imageMessage) return { type: 'image', node: m.imageMessage };
  if (m.videoMessage) return { type: 'video', node: m.videoMessage };
  if (m.stickerMessage) return { type: 'sticker', node: m.stickerMessage };
  if (m.audioMessage) return { type: 'audio', node: m.audioMessage };
  return null;
}
function parseCommand(text) {
  const trimmed = text.trim();
  const prefix = PREFIXES.find(p => trimmed.startsWith(p));
  if (!prefix) return null;
  const body = trimmed.slice(prefix.length).trim();
  const [name, ...args] = body.split(/\s+/);
  return { prefix, name: (name || '').toLowerCase(), args };
}
async function downloadBuffer(sock, msg) {
  try {
    const b = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage });
    if (!b || b.length > MAX_MEDIA_BYTES) return null;
    return b;
  } catch { return null; }
}
async function addStickerMetadata(webpBuffer) {
  const img = new WebPImage();
  await img.load(webpBuffer);
  const metadata = {
    'sticker-pack-id': 'simple-wabot-ngapain-deck',
    'sticker-pack-name': STICKER_PACK_NAME,
    'sticker-pack-publisher': STICKER_PACK_PUBLISHER,
    emojis: ['']
  };
  const exifHeader = Buffer.from([
    0x49,0x49,0x2A,0x00,0x08,0x00,0x00,0x00,
    0x01,0x00,0x41,0x57,0x07,0x00,0x00,0x00,
    0x00,0x00,0x16,0x00,0x00,0x00
  ]);
  img.exif = Buffer.concat([exifHeader, Buffer.from(JSON.stringify(metadata), 'utf8')]);
  return img.save(null);
}
async function toSticker(buffer, isVideo = false) {
  let webp;
  if (isVideo) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'simple-wabot-'));
    const input = path.join(tmp, 'input.mp4');
    const output = path.join(tmp, 'sticker.webp');
    try {
      fs.writeFileSync(input, buffer);
      await runFile('ffmpeg', ['-y','-i',input,'-vf','fps=15,scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000','-loop','0','-an','-vcodec','libwebp','-lossless','0','-q:v','70','-preset','default',output], { timeout: 60000 });
      webp = fs.readFileSync(output);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  } else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'simple-wabot-'));
  const input = path.join(tmp, 'input.img');
  const output = path.join(tmp, 'sticker.webp');

  try {
    fs.writeFileSync(input, buffer);

    await runFile('ffmpeg', [
      '-y',
      '-i', input,
      '-frames:v', '1',
      '-vf',
      'scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=yuva420p',
      '-an',
      '-vcodec', 'libwebp',
      '-lossless', '0',
      '-q:v', '78',
      '-preset', 'picture',
      output
    ], { timeout: 60000 });

    webp = fs.readFileSync(output);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
  return addStickerMetadata(webp);
}
async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(__dirname,'..','auth_info'));
  const sock = makeWASocket({auth:state,logger:pino({level:'silent'}),printQRInTerminal:true,browser:['Simple Wabot','Chrome','1.0.0']});
  sock.ev.on('creds.update',saveCreds);
  sock.ev.on('connection.update',({connection,lastDisconnect})=>{
    if(connection==='close'){
      const code=lastDisconnect?.error?.output?.statusCode;
      if(code!==DisconnectReason.loggedOut) start().catch(console.error);
      else console.log('Session logged out. Remove auth_info and pair again if needed.');
    } else if(connection==='open') console.log('Simple Wabot connected.');
  });
  sock.ev.on('messages.upsert',async({messages,type})=>{
    if(type!=='notify') return;
    for(const msg of messages){
      try{
        if(!msg.message||msg.key.fromMe||msg.key.remoteJid==='status@broadcast') continue;
        const jid=msg.key.remoteJid, content=getMessageContent(msg), media=normalizeMedia(content);
        const q=quotedMessage(msg);
        if(media?.type==='sticker'){
          const buf=await downloadBuffer(sock,msg);
          if(buf) mediaCache.set(`${jid}:sticker:${msg.key.id}`,{buffer:buf,mime:'image/webp'});
        }
        if(media?.type==='audio'&&q?.key?.id){
          const sticker=mediaCache.get(`${jid}:sticker:${q.key.id}`);
          if(sticker){
            const audio=await downloadBuffer(sock,msg);
            if(audio) mediaCache.set(`${jid}:audio:${msg.key.id}`,{sticker,audio,mime:media.node.mimetype||'audio/mpeg',ptt:!!media.node.ptt});
          }
        }
        const cmd=parseCommand(extractText(msg));
        if(!cmd) continue;
        if(cmd.name==='menu'||cmd.name==='help'){
          await sock.sendMessage(jid,{text:menuText()},{quoted:msg}); continue;
        }
        if(['s','stiker','sticker'].includes(cmd.name)){
          let target=msg;
          if(!media||!['image','video'].includes(media.type)) target=q;
          if(!target){
            await sock.sendMessage(jid,{text:'Reply foto/GIF dengan command .s / !s / #s, atau pasang command pada caption media.'},{quoted:msg}); continue;
          }
          const tm=normalizeMedia(getMessageContent(target));
          if(!tm||!['image','video'].includes(tm.type)){
            await sock.sendMessage(jid,{text:'Media yang didukung: foto atau GIF/video pendek.'},{quoted:msg}); continue;
          }
          const buffer=await downloadBuffer(sock,target);
          if(!buffer){
            await sock.sendMessage(jid,{text:'Gagal mengunduh media atau ukurannya terlalu besar (batas 15 MB).'},{quoted:msg}); continue;
          }
          try{
            const webp=await toSticker(buffer,tm.type==='video');
            await sock.sendMessage(jid,{sticker:webp},{quoted:msg});
          }catch(err){
            console.error('Sticker creation error:',err?.message||err);
            await sock.sendMessage(jid,{text:'Media gagal diproses menjadi stiker. Coba foto/GIF lain.'},{quoted:msg});
          }
          continue;
        }
        if(['ss','stikersuara','stickersuara'].includes(cmd.name)){
          const key=q?.key?.id, pair=key?mediaCache.get(`${jid}:audio:${key}`):null;
          if(!pair){
            await sock.sendMessage(jid,{text:'Alur: kirim stiker > reply stiker dengan audio/VN > reply audio itu dengan .ss (atau !ss / #ss). Bot hanya mengirim stiker dan audio berpasangan, bukan menyisipkan audio ke file stiker.'},{quoted:msg}); continue;
          }
          await sock.sendMessage(jid,{sticker:pair.sticker.buffer},{quoted:msg});
          await sock.sendMessage(jid,{audio:pair.audio,mimetype:pair.mime,ptt:pair.ptt},{quoted:msg});
        }
      }catch(err){ console.error('Message handler error:',err?.message||err); }
    }
  });
}
start().catch(console.error);
