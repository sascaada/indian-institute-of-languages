import {privacyPolicy} from './privacy.mjs';
import {jobGuide,jobsEditor,languageList,updateJobs} from './jobs.mjs';
import {slots,clean,saveMedia,parseCrop,cropAttr,imageTools,positionForm} from './media.mjs';
import {community,editor,parseCommunity} from './community.mjs';
import {photoPanel,slides,description,updatePhotos,readPhoto} from './photos.mjs';
import credits from './credits.json' with {type:'json'};
import crypto from 'node:crypto';
import {Buffer} from 'node:buffer';
import {icon,google,landmark} from './campus.mjs';
import initialSite from './data/site.json' with {type:'json'};
import initialCourses from './data/courses.json' with {type:'json'};
import initialSyllabuses from './data/syllabuses.json' with {type:'json'};

export function makeApp(storage,env) {
const username=typeof env.ADMIN_USERNAME==='string'?env.ADMIN_USERNAME.trim():'';
const passwordSecret=typeof env.ADMIN_PASSWORD==='string'?env.ADMIN_PASSWORD:'';
const configured=Boolean(username && passwordSecret.trim());

const transaction=fn=>storage.transactionSync(fn);
const db={prepare(q){
  const all=(...args)=>storage.sql.exec(q,...args).toArray();
  return {all,run:all,get:(...args)=>all(...args)[0]};
}};
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const load=name=>JSON.parse(db.prepare('SELECT value FROM documents WHERE name=?').get(name).value);
function save(name,value){db.prepare('UPDATE documents SET value=? WHERE name=?').run(JSON.stringify(value),name)}
function addLead(lead){db.prepare('INSERT INTO leads VALUES (?,?)').run(lead.id,JSON.stringify(lead))}
function audit(actor,action){db.prepare('INSERT INTO audit(actor,action) VALUES (?,?)').run(actor,action)}
// Keep password-derived keys in memory only. Re-key session lookup on either change.
const loginKey=crypto.randomBytes(32);
const check=value=>crypto.createHmac('sha256',loginKey).update(value).digest();
const expected=check(passwordSecret);
const sessionKey=crypto.createHmac('sha256',passwordSecret||'disabled').update(username).digest();
const sessionId=token=>crypto.createHmac('sha256',sessionKey).update(token).digest('hex');
function authenticate(name,password){
  if(!configured||!crypto.timingSafeEqual(check(password),expected)||name!==username) return;
  const token=crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(sessionId(token),name,crypto.randomBytes(24).toString('hex'),Date.now()+604800000);
  audit(name,'login');
  return token;
}
transaction(()=>{
  storage.sql.exec("CREATE TABLE IF NOT EXISTS photos(path TEXT PRIMARY KEY, data BLOB NOT NULL)").toArray();
  storage.sql.exec("CREATE TABLE IF NOT EXISTS documents(name TEXT PRIMARY KEY, value TEXT NOT NULL)").toArray();
  storage.sql.exec("CREATE TABLE IF NOT EXISTS brochures(course TEXT,part INTEGER,pdf BLOB NOT NULL,PRIMARY KEY(course,part))").toArray();
  storage.sql.exec("CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY, payload TEXT NOT NULL)").toArray();
  storage.sql.exec("CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, staff TEXT, csrf TEXT NOT NULL, expires INTEGER NOT NULL)").toArray();
  storage.sql.exec("CREATE TABLE IF NOT EXISTS attempts(ip TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL)").toArray();
  storage.sql.exec("CREATE TABLE IF NOT EXISTS audit(time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, actor TEXT NOT NULL, action TEXT NOT NULL)").toArray();
  storage.sql.exec("CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value TEXT NOT NULL)").toArray();
  for(const [key,value] of Object.entries({site:initialSite,courses:initialCourses,syllabuses:initialSyllabuses}))
    if(!db.prepare('SELECT 1 FROM documents WHERE name=?').get(key))
      db.prepare('INSERT INTO documents VALUES (?,?)').run(key,JSON.stringify(value));
  if(!db.prepare("SELECT 1 FROM settings WHERE name='receipt-key'").get())
    db.prepare("INSERT INTO settings VALUES ('receipt-key',?)").run(crypto.randomBytes(32).toString('hex'));
  const version=env.CF_VERSION_METADATA?.id || 'local';
  if(db.prepare("SELECT value FROM settings WHERE name='accounts'").get()?.value!==version){
    db.prepare('DELETE FROM sessions').run();
    db.prepare("INSERT OR REPLACE INTO settings VALUES ('accounts',?)").run(version);
  }
});
const brochures=(()=>{
const maxBytes = 5 * 1024 * 1024;

function invalid(message,status=422) {
  throw Object.assign(new Error(message),{status, uploadError:true});
}

// Only called for authenticated staff, before taking the database write lock.
async function readUpload(req) {
  const type=req.headers['content-type'] || '';
  if(!/^multipart\/form-data;/i.test(type)) invalid('Choose a PDF using the brochure form.',415);
  const cap=maxBytes+16384;
  const tooLarge=()=>invalid('Choose a PDF of 5 MB or less.',413);
  if(Number(req.headers['content-length'])>cap) tooLarge();
  let size=0;
  const chunks=[];
  for await (const chunk of req.stream) {
    size+=chunk.length;
    if(size>cap) tooLarge();
    chunks.push(chunk);
  }
  let fields;
  try {
    fields=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':type}}).formData();
  } catch { invalid('The upload was incomplete. Choose the file again.',400); }
  const file=fields.get('pdf');
  if (!(file instanceof File) || !file.size || fields.getAll('pdf').length!==1 ||
      !/\.pdf$/i.test(file.name)) invalid('Choose one PDF file.');
  if(file.size>maxBytes) tooLarge();
  const bytes=Buffer.from(await file.arrayBuffer());
  if(!/^%PDF-\d\.\d/.test(bytes.subarray(0,12).toString('latin1')) ||
     !/startxref\s+\d+\s+%%EOF\s*$/.test(bytes.subarray(-2048).toString('latin1'))) {
    invalid('This file does not look like a complete PDF. Export it as a PDF and try again.');
  }
  const params=new URLSearchParams();
  for(const field of ['csrf','version']) params.set(field,String(fields.get(field)||''));
  return {params,bytes};
}

// The metadata and the PDF change in the same transaction as the course.
function replace(course,bytes) {
  remove(course);
  const size=512*1024;
  for(let i=0;i<bytes.length;i+=size)
    db.prepare('INSERT INTO brochures VALUES (?,?,?)').run(course.id,i,Uint8Array.from(bytes.subarray(i,i+size)).buffer);
  course.brochure={size:bytes.length,revision:crypto.randomUUID()};
}
function remove(course) {
  db.prepare('DELETE FROM brochures WHERE course=?').run(course.id);
  delete course.brochure;
}
function read(id) {
  const parts=db.prepare('SELECT pdf FROM brochures WHERE course=? ORDER BY part').all(id);
  return parts.length?Buffer.concat(parts.map(row=>Buffer.from(row.pdf))):null;
}
return {readUpload,replace,remove,read};
})();
const YEAR = new Date().getFullYear();
const SLOTS = ['Weekday mornings', 'Weekday evenings', 'Weekends', 'Flexible'];
const COOKIE = 'iil_session';
const syllabuses = load('syllabuses');
const secret = db.prepare("SELECT value FROM settings WHERE name='receipt-key'").get().value;
let site, courses, enquiries;
function sign(value) { return crypto.createHmac('sha256',secret).update(value).digest('hex'); }
function cookie(req,name,value,age) {
  return name + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age
    + (req.socket.encrypted ? '; Secure' : '');
}
function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0) {
      const key = part.slice(0, at).trim();
      const raw = part.slice(at + 1).trim();
      try {
        out[key] = decodeURIComponent(raw);
      } catch {
        out[key] = raw;
      }
    }
  }
  return out;
}

function staffSession(req) {
  if(!configured) return null;
  const token = parseCookies(req)[COOKIE] || '';
  return db.prepare('SELECT * FROM sessions WHERE id=? AND expires>?').get(sessionId(token),Date.now());
}
function sessionValid(req) { return Boolean(staffSession(req)); }

/* ------------------------------------------------------------ helpers */

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function plain(value) {
  return String(value == null ? '' : value);
}

function slugify(text) {
  return plain(text).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'course';
}

function digits(value) {
  return plain(value).replace(/\D/g, '');
}

function telHref(value) {
  const number = digits(value);
  return number ? '+' + number : '';
}

function httpUrl(value) {
  const url = plain(value).trim().slice(0, 200);
  return /^https?:\/\//i.test(url) ? url : '';
}

function formatDate(iso) {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(new Date(iso));
  } catch {
    return plain(iso);
  }
}

function makeRef() {
  const now = new Date();
  const ymd = String(now.getFullYear()).slice(2)
    + String(now.getMonth() + 1).padStart(2, '0')
    + String(now.getDate()).padStart(2, '0');
  return 'IIL-' + ymd + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

function activeCourses() {
  return courses.filter((c) => c.active !== false);
}

function safeEqualOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients; SameSite cookie still guards
  try {
    return origin === new URL(req.url).origin;
  } catch {
    return false;
  }
}

async function readBody(req,limit=65536){
  let size=0;const chunks=[];
  for await(const chunk of req.stream){
    size+=chunk.length;
    if(size>limit) throw Object.assign(new Error(),{status:413});
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString());
}
function reply(res,status,headers,body='') {
  const flush = () => { res.writeHead(status,headers); res.end(body); };
  if (res.inTransaction) res.afterCommit=flush;
  else flush();
}
function send(res,status,body,headers={}) {
  reply(res,status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',...headers},body);
}
function redirect(res, location) { reply(res,303,{Location:location,'Cache-Control':'no-store'}); }
function sendText(res,status,body) { reply(res,status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'},body); }

/* ------------------------------------------------------------ layout */

const DESCRIPTION = 'Language coaching in English, French, German, Spanish, Arabic, Japanese, Korean, Chinese and more, plus IELTS/TOEFL and communication programmes at Indian Institute of Languages. Book a free demo class.';

function page(opts) {
  const title = opts.title || site.name;
  const bodyClass = opts.admin ? ' class="admin"' : '';
  return '<!doctype html>\n'
    + '<html lang="en">\n<head>\n'
    + '<meta charset="utf-8">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
    + '<meta name="theme-color" content="#ffffff">\n'
    + '<title>' + esc(title) + '</title>\n'
    + '<meta name="description" content="' + esc(opts.description || DESCRIPTION) + '">\n'
    + '<link rel="icon" href="/favicon.png?v=2" type="image/png">\n'
    + '<link rel="apple-touch-icon" href="/logo.png">\n'
    + '<link rel="stylesheet" href="/styles.css?v=52">\n'
    + (opts.admin ? '<link rel="stylesheet" href="/office.css?v=9">\n' : '<link rel="stylesheet" href="/campus.css?v=20">\n')
    + (opts.admin ? '<script src="/app.js?v=16" defer></script>\n' : '<script src="/site.js?v=36" defer></script>\n')
    + '</head>\n<body' + bodyClass + '>\n'
    + '<a class="skip" href="#main">Skip to content</a>\n'
    + opts.body
    + (opts.admin?'':floatingChat())
    + '</body>\n</html>\n';
}

function brand() {
  return '<a class="brand" href="/" aria-label="' + esc(site.name) + ' — home">'
    + mark('logo','/seal.svg?v=7','brand-logo')
    + '<span class="brand-name">' + esc(site.name)
    + '<span class="brand-slogan">Get Ready For The World</span></span>'
    + '</a>';
}

const icons = {
    Instagram: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.25" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.4" cy="6.7" r="1.2"/>',
    Facebook: '<path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.413c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.971h-1.514c-1.49 0-1.955.931-1.955 1.887v2.263h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/>',
    WhatsApp: '<path d="M20.52 3.45A11.86 11.86 0 0 0 12.05 0C5.44 0 .07 5.37.07 11.97c0 2.11.55 4.17 1.59 5.99L0 24l6.35-1.66a11.98 11.98 0 0 0 5.7 1.45h.01c6.6 0 11.97-5.37 11.97-11.97 0-3.2-1.25-6.2-3.51-8.37zM12.06 21.77a9.94 9.94 0 0 1-5.07-1.39l-.36-.21-3.77.99 1.01-3.68-.24-.38a9.92 9.92 0 0 1-1.52-5.13c0-5.48 4.46-9.94 9.95-9.94 5.48 0 9.94 4.46 9.94 9.95s-4.46 9.79-9.94 9.79zm5.45-7.44c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.67-2.07-.17-.3-.02-.46.13-.61.14-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.38-.03-.53-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.53.07-.8.37-.28.3-1.05 1.03-1.05 2.5s1.07 2.89 1.22 3.09c.15.2 2.1 3.2 5.09 4.49.71.3 1.27.49 1.7.62.72.23 1.37.2 1.89.12.57-.08 1.77-.72 2.02-1.42.25-.7.25-1.3.18-1.42-.08-.13-.28-.2-.57-.35z"/>',
    Email: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="2" y="4.5" width="20" height="15" rx="2"/><path d="m3 6 9 7 9-7"/></g>'
  };
function floatingChat(){
  const phone=digits(site.whatsapp);
  return phone?`<a class="floating-chat" href="https://wa.me/${phone}" target="_blank" rel="noopener noreferrer" aria-label="Chat with IIL on WhatsApp">
    <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${icons.WhatsApp}</svg></a>`:'';
}
function socialLinks(includeEmail = false, labelled = false) {
  const phone = digits(site.whatsapp);
  const destinations = [
    ['Instagram', httpUrl(site.instagram)], ['Facebook', httpUrl(site.facebook)],
    ['WhatsApp', phone && 'https://wa.me/' + phone],
    ['Email', includeEmail && site.email && 'mailto:' + site.email]
  ];
  const links = destinations.filter(([name, href]) => href && (!labelled || ['Instagram','Facebook'].includes(name))).map(([name, href]) =>
    '<a href="' + esc(href) + '" aria-label="' + name + '" title="' + name + '"' +
    (name === 'Email' ? '' : ' target="_blank" rel="noopener"') + '>' +
    '<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true" focusable="false">' + icons[name] + '</svg>' + (labelled ? esc(name) : '') + '</a>'
  ).join('');
  return links ? '<div class="social-links' + (labelled ? ' classroom-profiles' : '') + '">' + links + '</div>' : '';
}

function publicHead(base = '',jobs=false) {
  const jobLink='<a href="/job-opportunities"'+(jobs?' aria-current="page"':'')+'>Job Opportunities</a>';
  return '<header class="site-head">'
    + brand()
    + '<nav class="site-nav" aria-label="Main">'
    + '<a href="' + base + '#courses">Courses</a>'
    + '<a href="' + base + '#about">About us</a>'
    + '<a href="' + base + '#why">Why IIL</a>'
    + jobLink
    + '<a href="' + base + '#contact">Contact</a>'
    + '</nav>'
    + '<div class="head-actions">'
    + '<a class="head-phone" href="tel:' + esc(telHref(site.phone)) + '">' + icon('phone') + esc(site.phone) + '</a>'
    + '<a class="btn btn-small" href="' + base + '#enquire">Free demo</a>'
    + '</div>'
    + '<button type="button" class="menu-toggle" aria-label="Open menu" aria-controls="mobile-menu" aria-expanded="false" aria-haspopup="dialog"><span aria-hidden="true"></span></button>'
    + '</header>'
    + '<dialog id="mobile-menu" aria-labelledby="menu-title"><div class="drawer-head">' + mark('logo','/seal.svg?v=7','brand-logo') + '<strong id="menu-title">Menu</strong><button type="button" aria-label="Close menu" autofocus>×</button></div>'
    + '<nav class="drawer-nav" aria-label="Mobile navigation">'
    + '<a href="/">Home</a>'
    + ['courses','about','why','enquire','contact'].map((id,i) => '<a href="' + base + '#' + id + '">' + ['Courses','About us','Why IIL','Free demo','Contact us'][i] + '</a>').join('')
    + jobLink
    + '</nav><a class="drawer-phone" href="tel:' + esc(telHref(site.phone)) + '">Call ' + esc(site.phone) + '</a>'
    + socialLinks() + '</dialog>';
}

function publicFoot(base = '') {
  const featured = activeCourses().slice(0, 6).map((c) => '<li><a href="' + base + '?course=' + encodeURIComponent(c.id) + '#enquire">' + esc(c.name) + '</a></li>').join('');
  const address = Array.isArray(site.address) ? site.address : [site.address].filter(Boolean);
  const mapQuery = encodeURIComponent([site.name, ...address].filter(Boolean).join(', '));
  const visitMap = address.some(Boolean)
    ? `<iframe class="footer-map" title="Map showing ${esc(site.name)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" src="https://www.google.com/maps?q=${mapQuery}&amp;output=embed"></iframe>
       <p><a href="https://www.google.com/maps/search/?api=1&amp;query=${mapQuery}" target="_blank" rel="noopener">Open in Google Maps</a></p>`
    : '<p>Address coming soon</p>';
  return '<footer class="foot">'
    + '<div class="wrap foot-grid">'
    + '<div class="foot-brand">'
    + brand()
    + '<p>' + esc(homeCopy().footerTagline) + '</p>'
    + socialLinks(true)
    + '</div>'
    + '<div><h2>Courses</h2><ul>' + featured + '<li><a href="' + base + '#courses">All courses</a></li></ul></div>'
    + '<div><h2>Explore</h2><ul>'
    + '<li><a href="' + base + '#about">About</a></li>'
    + '<li><a href="' + base + '#instructions">Free demo</a></li>'
    + '<li><a href="' + base + '#contact">Contact</a></li>'
    + '<li><a href="/job-opportunities">Job Opportunities</a></li>'
    + '<li><a href="/privacy-policy">Privacy Policy</a></li>'
    + '<li><a href="/photo-credits">Photo credits</a></li>'
    + '<li><a href="/admin/login">Staff login</a></li>'
    + '</ul></div>'
    + '<div><h2>Visit us</h2>'
    + visitMap
    + '<p><a href="tel:' + esc(telHref(site.phone)) + '">' + esc(site.phone) + '</a><br>'
    + '<a href="mailto:' + esc(site.email) + '">' + esc(site.email) + '</a></p>'
    + '<p>' + esc(site.hours) + '</p>'
    + '</div>'
    + '</div>'
    + '<div class="wrap foot-bottom"><p>© ' + YEAR + ' ' + esc(site.name) + '</p><p>Fees and timings confirmed at your demo class.</p></div>'
    + '</footer>';
}

/* ------------------------------------------------------------ public copy */

const reasons = [
  ['teacher', 'Learn from Indian and Native-Speaking Teachers',
    'Indian and native-speaking teachers help you hear how pronunciation, tone and word choice change the meaning of a sentence. You might practise asking a friend for help, then learn how to make the same request politely at work.'],
  ['conversation', 'Practical and Interactive Learning',
    'In one Spanish class in Okhla, students explained why they wanted to visit Spain and answered questions from classmates. Discussions and role-play give you a reason to listen closely and respond in your own words. Reading and writing help you build on those conversations.'],
  ['book', 'From Beginner to Advanced',
    'Start with the language you already know. In French, for example, you might begin by ordering at a café, progress to telling a story about your weekend and eventually defend an opinion in a discussion. Your teacher can help you choose a starting level at your demo.'],
  ['briefcase', 'Career and International Opportunities',
    'Language skills can help you work with international clients, pursue studies abroad or explore careers in tourism, translation and customer support. In our English Communication programme, you can practise writing workplace emails, giving presentations and answering interview questions.'],
  ['live', 'Flexible Learning Options',
    'Join us in Okhla, New Delhi, or learn online. Group classes let you practise with different speakers. One-to-one lessons give you time to focus on a particular goal, such as preparing for an interview. Ask the front desk which formats and timings are available for your course.'],
  ['calendar', 'International Exam Preparation',
    'Explore IELTS and TOEFL preparation for English, or look for exam practice in French (DELF), German (Goethe-Zertifikat), Spanish (DELE), Japanese (JLPT) and Korean (TOPIK). Bring your target score or level and exam date to your demo so you can discuss which skills to focus on first.']
];

const HOME_DEFAULTS = {
  heroEyebrow: "Language classes in Okhla, New Delhi",
  heroTitle: 'Welcome to Indian Institute of Languages',
  heroLede: "Learn a language in our Okhla classroom or join online. Explore the levels, fees and syllabus, then try a free class.",
  aboutTitle: "Learn with Indian and native-speaking teachers.",
  aboutBody: "In one of our Spanish classes in Okhla, students explained why they wanted to visit Spain. They also answered questions about their favourite things, all in Spanish.\n\nIn English, we explore how a small change in wording can make a request more polite. Try saying “Send me the details” and then “Could you send me the details, please?” Which would you use with a new colleague?\n\nYou can study in a group or one-to-one, online or in Jamia Nagar. Bring a goal to your free demo and we’ll help you choose a starting level.",
  aboutQuote: "",
  whyTitle: "Why Choose Indian Institute of Languages?",
  whyBody: "Learning a foreign language is about more than memorising vocabulary and understanding grammar. It’s about feeling confident enough to join a conversation, connect with people from different cultures and explore new opportunities in education, travel and work. At IIL, we build lessons around the situations where you want to use the language.",
  contactTitle: 'Come and see a class.',
  contactBody: "Find us on the first floor of C-326, near Union Bank of India in Jamia Nagar. Call ahead to arrange a classroom visit.",
  footerTagline: "Language classes in Okhla and online."
};

// Refresh only unchanged starter text on existing installations.
const previousCopy = {
  whyBody: "Choose how, when and at what level you study.",
  whyTitle: "Find a class that fits.",
  heroTitle: 'Get Ready for the World.',
  "aboutBody": "At the Indian Institute of Languages, you can practise speaking, listening, reading and writing with a teacher in a group or one-to-one.\n\nTell us what you want to use the language for. During your demo, we’ll help you find a starting level and a batch that fits your week.",
  "contactBody": "Visit our Okhla centre during office hours, or contact the front desk to arrange a demo."
};

function homeCopy() {
  const saved = site.home && typeof site.home === 'object' ? site.home : {};
  const copy = {};
  for (const [key, fallback] of Object.entries(HOME_DEFAULTS)) {
    const value = saved[key] === previousCopy[key] ? fallback : saved[key];
    copy[key] = typeof value === 'string' && value.trim() ? value : fallback;
  }
  return copy;
}

function textLines(value) {
  return esc(value).split('\n').map((line) => line.trim()).filter(Boolean).join('<br>');
}

function textParagraphs(value) {
  return esc(value).split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
    .map((part) => '<p>' + part.replace(/\n/g, '<br>') + '</p>').join('');
}

/* ------------------------------------------------------------ public page */

function fieldError(id, message) {
  return message ? '<p class="field-error" id="' + id + '-err">' + esc(message) + '</p>' : '';
}

function invalid(errors, key) {
  return errors[key] ? ' aria-invalid="true" aria-describedby="f-' + key + '-err"' : '';
}

function mark(key,base,cls){
  const item=site.media?.[key];
  return '<span class="'+cls+'"><img src="'+(item?.src?item.src.replace('.webp','-480.webp'):base)+'" alt=""'+cropAttr(item?.crop)+'></span>';
}
function wall(){
  const item=site.media?.wall;
  const src=item?.src||'/classroom-wide.webp';
  return `<picture class="wall-image" data-tint="${item?.tint??65}" data-opacity="${item?.opacity??100}"><source media="(max-width:760px)" srcset="${item?.src?src.replace('.webp','-480.webp'):'/classroom-tall.webp'}"><img src="${src}" loading="lazy" alt=""${cropAttr(item?.crop)}></picture>`;
}
function cardImage(c,base,index){
  const item=site.media?.['course-'+c.id],src=item?.src||base.src;
  const mobile=item?.src?src.replace('.webp','-480.webp'):src.replace('.webp','-360.webp');
  const photo=`<img class="course-art" src="${src}" srcset="${mobile} ${item?.src?480:360}w, ${src} ${item?.src?1280:base.width}w" sizes="(max-width:760px) calc(100vw - 32px), (max-width:1450px) 45vw, 705px" width="500" height="330" alt="" loading="lazy" decoding="async"${cropAttr(item?.crop)}>`;
  return '<div class="card-window">'+(index<4?photo:
    '<template class="pending-photo">'+photo+'</template><noscript><img src="'+src+'" loading="lazy" class="course-art" alt=""></noscript>')+'</div>';
}
function homePage(state = {}) {
  const values = state.values || {};
  const errors = state.errors || {};
  const chosen = values.course || state.course || '';
  const copy = homeCopy();
  const errorList = Object.entries(errors).filter(([, message]) => message);
  const errorSummary = errorList.length
    ? '<div class="form-alert" role="alert"><strong>Almost there.</strong><ul>'
      + errorList.map(([key, message]) => '<li><a href="#f-' + key + '">' + esc(message) + '</a></li>').join('')
      + '</ul></div>'
    : '';

  const courseOptions = activeCourses().length
    ? activeCourses().map((c) => '<option value="' + esc(c.id) + '"' + (c.id === chosen ? ' selected' : '') + '>'
      + esc(c.name) + (c.native && c.native !== c.name ? ' (' + esc(c.native) + ')' : '') + '</option>').join('')
    : '<option value="">No courses listed yet</option>';

  const slotOptions = SLOTS.map((slot) => '<option value="' + esc(slot) + '"'
    + (slot === values.slot ? ' selected' : '') + '>' + esc(slot) + '</option>').join('');

  const courseTones = ['rose', 'yellow', 'sky', 'sage'];
  const available=slots(site,courses);
  const courseCards = activeCourses().map((c,index) => '<article class="course-card" id="course-' + esc(c.id) + '" data-tone="'
    + courseTones[courses.indexOf(c) % courseTones.length] + '">'
    + cardImage(c,available.get('course-'+c.id),index)
    + '<div class="course-band">'
    + '<h3 class="course-native">' + esc(c.name) + (c.native && c.native!==c.name ? ' <small dir="auto">'+esc(c.native)+'</small>' : '') + '</h3>'
    + '<span class="course-level">' + esc(c.levels) + '</span>'
    + '</div>'
    + '<div class="course-body">'
    + (c.note ? '<p class="course-note">' + esc(c.note) + '</p>' : '')
    + '<dl class="course-meta">'
    + '<div><dt>' + icon('time') + 'Duration</dt><dd>' + esc(c.duration) + '</dd></div>'
    + '<div><dt>' + icon('people') + 'Mode</dt><dd>' + esc(c.mode) + '</dd></div>'
    + '<div><dt>' + icon('book') + 'Fee</dt><dd>' + esc(c.fee)
    + '</dd></div></dl><div class="course-actions">'
    + (syllabusRows(c).length ? ' <a class="syllabus-link" href="/syllabus/' + encodeURIComponent(c.id) + '" aria-label="View ' + esc(c.name) + ' syllabus">View syllabus</a>' : '')
    + '<a class="course-link" href="/?course=' + encodeURIComponent(c.id) + '#enquire">Ask about ' + esc(c.name) + ' <span aria-hidden="true">→</span></a>'
    + '</div>' + brochureLinks(c) + '</div></article>').join('');

  const languageCourses = languageList(activeCourses());
  const languageCount = languageCourses.length;
  const picker = languageCount ? '<section class="wrap choose" aria-labelledby="choose-title"><div class="choose-head"><h2 id="choose-title">Choose a language</h2>'
    + '<div class="browse-controls" hidden><button type="button" aria-label="Previous languages" data-shift="-1">' + icon('back') + '</button><button type="button" aria-label="More languages" data-shift="1">' + icon('arrow') + '</button></div></div>'
    + '<div class="language-strip">' + languageCourses.map(c => '<a href="#course-' + esc(c.id) + '" class="language-choice">' + landmark(c.id) + '<span>' + esc(c.name) + '</span></a>').join('') + '</div></section>' : '';
  const [aboutIntro, ...aboutMore] = copy.aboutBody.trim().split(/\n{2,}/);
  const languageWall = languageCourses.map((c) => '<span>' + esc(c.native) + '</span>').join('');

  const heroImages = slides(site);
  const headline = textLines(copy.heroTitle);
  const heroMedia = heroImages.length
    ? '<div class="hero-media" aria-live="off" aria-atomic="true">'
      + heroImages.map((src, index) => {
        const attrs = index ? 'data-' : '';
        const responsive = src.startsWith('/photos/') || /^\/hero\/[1-6]\.webp$/.test(src);
        const sizes = '(max-width: 760px) calc(100vw - 32px), (max-width: 1180px) 50vw, 600px';
        const sources = responsive ? ' sizes="' + sizes + '" ' + attrs + 'srcset="' + src.replace('.webp','-480.webp')
          + ' 480w, ' + src + (src === '/hero/4.webp' ? ' 961w"' : ' 1280w"') : '';
        return '<img class="hero-slide' + (index ? '' : ' is-active') + '" aria-hidden="' + Boolean(index) + '" alt="' + esc(description(site,src)) + '" decoding="async"' + cropAttr(site.heroCrops?.[src]) + sources
          + (index ? '' : ' fetchpriority="high"') + ' ' + attrs + 'src="' + esc(src) + '">';
      }).join('')
      + '</div>'
    : '';

  const address = Array.isArray(site.address) ? site.address : [site.address].filter(Boolean);
  const wa = digits(site.whatsapp);

  const body = publicHead()
    + '<main id="main" class="site-main">'

    + '<section class="hero"><div class="wrap hero-grid">'
    + '<div class="hero-copy">' + mark('watermark','/iil-watermark.webp?v=7','watermark') + '<p class="eyebrow">' + esc(copy.heroEyebrow) + '</p>'
    + '<h1>' + headline + '</h1><p class="hero-lede">' + esc(copy.heroLede) + '</p>'
    + '<div class="hero-actions"><a class="btn btn-explore" href="#courses">Explore courses</a>'
    + '<a class="hero-demo-link" href="#enquire">Request a free demo</a></div></div>'
    + '<div class="gallery'+(heroImages.length?'':' empty-gallery')+'">'
    + (heroMedia ? '<div class="class-photo">' + heroMedia + '</div>' : '')
    + '<div class="gallery-caption"><a class="classroom-reviews" href="https://search.google.com/local/reviews?placeid=ChIJZ0dekP3lDDkRx2EAxT5En_k" target="_blank" rel="noopener">' + google + '<span>Read student reviews on Google</span></a>'
    + (heroImages.length > 1 ? '<div class="photo-controls" hidden><button type="button" data-slide="-1" aria-label="Previous photo">‹</button><button type="button" data-slide="1" aria-label="Next photo">›</button></div>' : '')
    + '</div></div>'
    + '</div></section>'

    + picker
    + '<section class="section" id="courses">'
    + '<div class="wrap">'
    + '<div class="section-head-row">'
    + '<div><p class="eyebrow">Courses &amp; programmes</p><h2>Explore our courses</h2></div>'
    + '</div>'
    + '<p class="study-guide">What would you like to do in your new language? Open a syllabus to see how the lessons build up, from a first conversation to more demanding tasks. If you already know the basics, look for the first task you would find difficult and bring it to your demo.</p>'
    + (activeCourses().length
      ? '<div class="course-tools"><label class="course-search"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><span class="sr-only">Search courses</span><input id="course-search" type="search" placeholder="Search courses" autocomplete="off"></label><p class="course-count" id="course-count" aria-live="polite">' + activeCourses().length + ' courses</p></div>'
      : '')
    + (activeCourses().length
      ? '<div class="course-grid" id="course-list">' + courseCards + '</div>'
      : '<p class="empty">The course list is being updated. Please call the office for current batches.</p>')
    + '<p class="course-empty" id="course-empty" hidden>No courses match that search. Try another spelling, or call the office.</p>'
    + '<p class="fine">Confirm the fee, class times and next start date with the front desk at your demo.</p>'
    + '</div>'
    + '</section>'

    + '<section class="section demo-section" id="enquire"><div class="wrap demo-layout">'
    + '<div class="demo-intro" id="instructions"><h2>Request a free demo</h2>'
    + '<p>' + (wa ? 'Choose a course and time. We’ll save your request, then you can send it on WhatsApp. Our front desk will confirm your slot.' : 'Choose a course and a preferred time. Our front desk will call to confirm your slot.') + '</p>'
    + '<p>Meet a teacher online or in Okhla and find your starting level.</p></div>'
    + '<div class="demo-body">'
    + errorSummary
    + '<form class="demo-form" method="post" action="/enquiry#enquire" novalidate>'
    + '<div class="field"><label for="f-name">Full name</label>'
    + '<input id="f-name" name="name" type="text" autocomplete="name" maxlength="80" value="' + esc(values.name) + '"' + invalid(errors, 'name') + '>'
    + fieldError('f-name', errors.name) + '</div>'
    + '<div class="field"><label for="f-phone">Phone / WhatsApp</label>'
    + '<input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" value="' + esc(values.phone) + '"' + invalid(errors, 'phone') + '>'
    + fieldError('f-phone', errors.phone) + '</div>'
    + '<div class="field"><label for="f-course">Language / programme</label>'
    + '<select id="f-course" name="course"' + invalid(errors, 'course') + '>' + courseOptions + '</select>'
    + fieldError('f-course', errors.course) + '</div>'
    + '<div class="field"><label for="f-slot">Preferred time</label>'
    + '<select id="f-slot" name="slot"' + invalid(errors, 'slot') + '>' + slotOptions + '</select>'
    + fieldError('f-slot', errors.slot) + '</div>'
    + '<div class="hp" aria-hidden="true"><label for="f-web">Leave this field empty</label><input id="f-web" name="website" type="text" tabindex="-1" autocomplete="off"></div>'
    + '<p class="form-note privacy-notice">By submitting, you agree that IIL can use your details to arrange your demo and contact you about this request. Read our <a href="/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a>.</p>'
    + '<button class="btn btn-issue" type="submit">' + (wa ? 'Demo request on WhatsApp' : 'Request a free demo') + '</button>'
    + '<p class="form-note">' + esc(site.demoNote || 'One free trial class. No payment, no obligation.') + '</p>'
    + '</form>'
    + '</div></div></section>'

    + '<section class="section" id="about">'
    + '<div class="wrap about-grid">'
    + '<div class="about-visual">' + wall()
    + '<p class="about-stat"><strong>' + languageCount + '</strong><span>languages under one roof</span></p>'
    + '<div class="language-wall" aria-label="Languages offered">' + languageWall + '</div>'
    + '</div>'
    + '<div class="about-copy">'
    + '<p class="eyebrow">Who we are</p>'
    + '<h2>' + esc(copy.aboutTitle) + '</h2>'
    + '<p>At the Indian Institute of Languages in Jamia Nagar, students learn online and in our Okhla classroom. A conversation can start with a simple question and go in a different direction with every answer.</p>'
    + textParagraphs(aboutIntro)
    + '<details class="about-more"><summary>Read more about our classes</summary>'
    + textParagraphs(aboutMore.join('\n\n'))
    + (copy.aboutQuote ? '<blockquote class="about-quote">' + esc(copy.aboutQuote) + '</blockquote>' : '') + '</details>'
    + socialLinks(false, true)
    + '<a class="text-link" href="#courses">Explore languages and programmes <span aria-hidden="true">→</span></a>'
    + '</div>'
    + '</div>'
    + '</section>'

    + '<section class="section section-alt" id="why">'
    + '<div class="wrap">'
    + '<div class="section-headline">'
    + '<h2>' + esc(copy.whyTitle) + '</h2>'
    + '<p>' + esc(copy.whyBody) + '</p>'
    + '</div>'
    + '<div class="feature-grid">'
    + reasons.map(([symbol, title, description]) =>
      '<article class="feature">' + icon(symbol) + '<h3>' + esc(title) + '</h3><p>' + esc(description) + '</p></article>'
    ).join('')
    + '</div>'
    + '</div>'
    + '</section>'

    + community(site.community,esc,httpUrl(site.instagram),site.media)
    + `<section class="section" id="questions"><div class="wrap student-questions">
      <h2>Before you enrol</h2>
      <details><summary>What do A1, A2, B1 and B2 mean?</summary>
      <p>Think about making an appointment. At A1 you might give your name and a time. At A2 you could ask for a different day. At B1 you could explain why your plans changed. At B2 you could discuss several options and agree on a solution. Some courses use different level names, so check the <a href="#courses">course syllabus</a> for examples.</p></details>
      <details><summary>I understand the language but struggle to speak. Where should I start?</summary>
      <p>Choose one situation where you get stuck, such as answering a phone call. At your demo, try the conversation with your teacher. Tell them which parts you understood and where you needed help finding words. That gives you both a starting point for choosing a level.</p></details>
      <details><summary>Should I choose group or one-to-one classes?</summary>
      <p>A group gives you different people to listen and respond to. One-to-one lessons can suit a specific goal, such as rehearsing a job interview. Check the formats listed for your course and ask which batches are available online or in Okhla.</p></details>
      <details><summary>How do I work out the full cost?</summary>
      <p>Look for “per level” on the course card. If you plan to study several levels, ask the front desk for the fee and duration of each one. Check whether books, practice tests and any external exam fees are included before you enrol.</p></details>
      <details><summary>I need an exam score for an application. What should I bring?</summary>
      <p>Bring the exact exam name, the required score or level and your deadline. Include any minimum scores for individual skills. Ask the teacher which tasks you can practise in class and check registration dates directly with the exam provider.</p></details>
      <details><summary>Does requesting a demo reserve my place?</summary>
      <p>The time you select is a preference. The front desk will confirm a slot with you. When you <a href="#enquire">request a free demo</a>, tell the team whether you prefer an online class or a visit to the Okhla classroom.</p></details>
    </div></section>`
    + '<section class="contact-section" id="contact">'
    + '<div class="wrap contact-grid">'
    + '<div class="contact-copy">'
    + '<p class="eyebrow">Visit the institute</p>'
    + '<h2>' + esc(copy.contactTitle) + '</h2>'
    + '<p>' + esc(copy.contactBody) + '</p>'
    + '<div class="contact-actions">'
    + '<a class="btn" href="tel:' + esc(telHref(site.phone)) + '">Call ' + esc(site.phone) + '</a>'
    + (wa ? '<a class="btn btn-wa" href="https://wa.me/' + esc(wa) + '" rel="noopener">WhatsApp the front desk</a>' : '')
    + '</div>'
    + '</div>'
    + '<dl class="contact-list">'
    + '<div><dt>Visit</dt><dd>' + (address.length ? address.map(esc).join('<br>') + '<br><a class="directions" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&amp;destination=' + encodeURIComponent([site.name, ...address].join(', ')) + '">Get directions on Google Maps</a>' : 'Address coming soon') + '</dd></div>'
    + '<div><dt>Call</dt><dd><a href="tel:' + esc(telHref(site.phone)) + '">' + esc(site.phone) + '</a></dd></div>'
    + '<div><dt>Write</dt><dd><a href="mailto:' + esc(site.email) + '">' + esc(site.email) + '</a></dd></div>'
    + '<div><dt>Hours</dt><dd>' + esc(site.hours) + '</dd></div>'
    + '</dl>'
    + '</div>'
    + '</section>'

    + '</main>'
    + publicFoot();

  return page({ title: site.name + ' — Language classes in Okhla, New Delhi', body });
}

function syllabusRows(course) {
  if (Array.isArray(course.syllabus)) return course.syllabus;
  return Object.hasOwn(syllabuses, course.id) ? Object.entries(syllabuses[course.id]) : [];
}

const practice = {
  "french": "Order a drink and a sandwich in French. Now imagine the sandwich has sold out. Ask what else is available and change your order.",
  "german": "Leave a voice message in German to move a Tuesday appointment to Thursday. Give a reason and ask the listener to confirm the new time.",
  "spanish": "Describe your favourite city in Spanish. Use ser to say what the city is like and estar to say where it is. Then explain why a friend should visit.",
  "italian": "Read an Italian menu aloud and order two dishes. Ask what is in one of them and request the bill.",
  "portuguese": "Record a greeting in Portuguese using “bom dia”. Listen for the nasal sound in “bom”, then add your name and ask how the other person is.",
  "russian": "Find the letters of your name in Cyrillic. Write a name card and use it to introduce yourself and your home city in Russian.",
  "arabic": "Look at ب, then find it in باب and بيت. Notice how its shape changes when it joins the next letter. Try writing both words from right to left.",
  "turkish": "Introduce yourself in Turkish. Compare the endings in “evler” and “kitaplar”, then try making “okul” plural.",
  "english": "Ask a classmate what they did yesterday. Listen for one detail and use it to ask a follow-up question without reading from a script.",
  "persian": "Write سلام and read it aloud. Add your name, then practise greeting a friend and a teacher. How would you change your tone?",
  "urdu": "Read کتاب and find the same letters in کتابیں. Write both words and use each one in a sentence about your school bag.",
  "hindi": "Read “आप कहाँ रहते हैं?” aloud and answer with your neighbourhood. Ask a friend the same question using तुम and change the verb to match.",
  "uzbek": "Greet a visitor in Uzbek and ask where they are going. Give directions using a nearby landmark and check that they understood.",
  "spoken-english": "Record a 30-second message explaining why you are running late. Listen once, then try again with a clear arrival time and fewer pauses.",
  "japanese": "Read さくら and サクラ aloud. Write your own name in katakana, then use it in a short introduction to a new classmate.",
  "korean": "Read 안녕하세요 one syllable block at a time. Add your name and practise a polite introduction with a partner who asks where you are from.",
  "chinese": "Say mā, má, mǎ and mà in order. Ask a partner to say them in a different order and mark the tones you hear before checking the answers.",
  "ielts-toefl": "Read a short article and note the main claim and two supporting points. Close the article and record a one-minute summary. Check which details you missed.",
  "english-communication": "Write an email asking a colleague to move a meeting. Give a reason, suggest two times and ask for confirmation. Make the same request aloud in one sentence.",
  "personality-development": "Give a one-minute talk about a problem you solved. Ask a listener to summarise your main point, then revise your opening based on what they remembered."
};

function syllabusPage(course) {
  const title = course.name + ' Course Syllabus';
  const sections = syllabusRows(course).map(([level, topic]) =>
    '<section><h2>' + esc(level) + '</h2><p>' + esc(topic).replace(/\n/g, '<br>') + '</p></section>'
  ).join('');
  const body = publicHead('/') + '<main id="main" class="syllabus-page">'
    + '<a class="text-link" href="/#course-' + esc(course.id) + '">Back to courses</a>'
    + '<h1>' + esc(title) + '</h1><p>' + esc(course.levels) + ' · ' + esc(course.duration) + '</p>'
    + brochureLinks(course)
    + (course.note ? '<p>' + esc(course.note) + '</p>' : '')
    + (!course.syllabus && Object.hasOwn(practice, course.id)
      ? '<aside class="practice"><h2>Try it yourself</h2><p>' + esc(practice[course.id]) + '</p></aside>' : '')
    + (course.syllabus ? '' : '<p>Suggested learning outline. Your trainer can confirm the topics for your batch.</p>')
    + sections + '<a class="btn btn-explore" href="/?course=' + encodeURIComponent(course.id)
    + '#enquire">Ask about ' + esc(course.name) + '</a></main>' + publicFoot('/');
  return page({ title: title + ' | ' + site.short, description: course.note, body });
}

function thanksPage(ref, courseId, chatUrl = '') {
  const course = courses.find((c) => c.id === courseId);
  const body = publicHead('/')
    + '<main id="main"><section class="receipt-wrap">'
    + '<article class="receipt">'
    + '<div class="receipt-body">'
    + '<h1>Your demo request is in.</h1>'
    + '<p>' + (course ? 'You asked about <strong>' + esc(course.name) + '</strong>. ' : '')
    + (chatUrl ? 'Tap Send in WhatsApp to share your request.' : 'The front desk will call to confirm a slot.') + ' Keep your reference below.</p>'
    + '<dl class="receipt-meta"><div><dt>Reference</dt><dd>' + esc(ref) + '</dd></div>'
    + '<div><dt>Next step</dt><dd>' + (chatUrl ? 'Send your WhatsApp message' : 'We call you') + '</dd></div></dl>'
    + '<div class="receipt-actions">'
    + (chatUrl ? '<a class="btn" id="open-demo-chat" rel="noreferrer" href="' + esc(chatUrl) + '">Open WhatsApp</a> <a class="btn btn-outline" rel="noreferrer" href="' + esc(chatUrl.replace(/^https:\/\/wa\.me\/(\d+)\?text=/, 'https://web.whatsapp.com/send?phone=$1&text=')) + '">Continue in browser</a>' : '')
    + '<a class="btn btn-outline" href="/">Back to the institute</a>'
    + '<a class="btn btn-outline" href="tel:' + esc(telHref(site.phone)) + '">Call ' + esc(site.phone) + '</a>'
    + '</div>'
    + '</div>'
    + '</article>'
    + '</section></main>'
    + publicFoot('/');
  return page({ title: 'Demo pass received — ' + site.name, body });
}

function notFoundPage() {
  const body = publicHead('/')
    + '<main id="main"><section class="receipt-wrap">'
    + '<article class="receipt"><div class="receipt-body">'
    + '<p class="doc-label">Error 404</p>'
    + '<h1>That page is not here.</h1>'
    + '<p>Check the address, or return to the homepage.</p>'
    + '<div class="receipt-actions"><a class="btn" href="/">Back to the institute</a></div>'
    + '</div></article></section></main>'
    + publicFoot('/');
  return page({ title: 'Page not found — ' + site.name, body });
}

/* ------------------------------------------------------------ office */

function adminBar(unread) {
  const items = [['overview','Dashboard','overview'],['enquiries','Enquiries','people'],['courses','Courses','book'],['jobs','Job opportunities','briefcase'],['photos','Photos','photo'],['community','Reels &amp; reviews','conversation'],['home','Homepage','live'],['office','Office details','pin']];
  return `<header class="admin-bar">
    <a class="admin-brand" href="#overview"><img src="/seal.svg" alt="" width="42" height="42"><span>${esc(site.short || 'IIL')} <small>Staff office</small></span></a>
    <button id="office-menu" aria-expanded="false" aria-controls="office-nav" type="button" hidden>Menu</button>
    <div id="office-nav"><nav aria-label="Office">${items.map(([id,label,symbol]) =>
      '<a href="#'+id+'">'+icon(symbol)+label+(id==='enquiries' && unread ? '<span class="badge">'+unread+'</span>' : '')+'</a>').join('')}</nav>
    <div class="admin-tools"><a href="/" target="_blank" rel="noopener">View website ↗</a>
    <form method="post" action="/admin/logout"><button class="linklike" type="submit">Log out</button></form></div></div>
    </header>`;
}

function filters(kind, placeholder, options) {
  return `<div class="filters" hidden><input type="search" aria-label="Search ${kind}" placeholder="${placeholder}">
    <select aria-label="Filter ${kind}"><option value="">All ${kind}</option>${options.map(option=>'<option>'+option+'</option>').join('')}</select>
    <button type="button" class="reset-filter">Reset</button></div><p class="no-match" hidden>No matching ${kind}. Try a different search or reset the filters.</p>`;
}

function dashboard(unread) {
  const live = activeCourses().length;
  const stats = [['enquiries','New enquiries',unread],['enquiries','All enquiries',enquiries.length],['courses','Live courses',live],['courses','Hidden courses',courses.length-live]];
  return `<section class="admin-section" id="overview">
    <h1>Dashboard</h1><p class="office-caption">${esc(site.name)}</p>
    <div class="stats">${stats.map(([section,label,count])=>'<a href="#'+section+'" data-stat="'+label.split(' ')[0]+'"><span>'+label+'</span><strong>'+count+'</strong></a>').join('')}</div>
    <div class="recent"><div class="admin-sec-head"><h2>Latest enquiries</h2><a href="#enquiries" data-stat="All">View all</a></div>
    ${enquiries.slice(0,5).map(e=>`<a class="lead-preview" href="#enquiries" data-reference="${esc(e.id)}">
    <div><strong>${esc(e.name)}</strong><small>${esc(e.courseName || 'Course not specified')} · ${esc(e.slot || 'Time not specified')}</small></div>
    <span class="status ${e.status==='new'?'fresh':''}">${e.status==='new'?'New':'Read'}</span><time>${esc(formatDate(e.createdAt))}</time></a>`).join('') || '<p class="empty">New demo requests will appear here.</p>'}</div>
    <div class="shortcuts"><a href="#add-course">+ Add a course</a><a href="#home">Edit homepage</a><a href="#office">Update contact details</a></div>
    <p class="setup-note">Before publishing, check course fees, durations and office hours against your latest schedule.</p></section>`;
}

function loginPage(error, csrf) {
  const body = '<main id="main" class="login-wrap"><article class="login-card">'
    + '<div class="pass-strip"><span>' + esc(site.short || 'IIL') + ' / Office</span><span>Staff only</span></div>'
    + '<div class="login-body">'
    + '<img src="/seal.svg" width="52" height="52" alt=""><h1>Staff sign in</h1>'
    + '<p>Sign in to manage enquiries and courses.</p>'
    + (error ? '<p class="form-alert" role="alert">' + esc(error) + '</p>' : '')
    + '<form method="post" action="/admin/login" class="stack">'
    + '<input type="hidden" name="csrf" value="' + esc(csrf) + '">'
    + '<div class="field"><label for="staff-name">Username</label><input id="staff-name" name="username" autocomplete="username" required autofocus></div>'
    + '<div class="field"><label for="pass">Password</label><input id="pass" name="password" type="password" autocomplete="current-password" required></div>'
    + '<button class="btn" type="submit">Sign in</button>'
    + '</form>'
    + '<p class="fine">For account recovery, contact the Cloudflare account owner.</p>'
    + '</div></article></main>';
  return page({ title: 'Office login — ' + site.name, admin: true, body });
}

function adminField(id, label, name, value, opts = {}) {
  const type = opts.type || 'text';
  const required = opts.required ? ' required' : '';
  const max = opts.maxlength ? ' maxlength="' + opts.maxlength + '"' : '';
  return '<div class="field' + (opts.wide ? ' field-wide' : '') + '"><label for="' + id + '">' + esc(label) + '</label>'
    + '<input id="' + id + '" name="' + esc(name) + '" type="' + esc(type) + '" value="' + esc(value) + '"' + required + max + '>'
    + '</div>';
}

function adminTextarea(id, label, name, value, opts = {}) {
  const rows = opts.rows || 3;
  const max = opts.maxlength ? ' maxlength="' + opts.maxlength + '"' : '';
  return '<div class="field field-wide"><label for="' + id + '">' + esc(label) + '</label>'
    + '<textarea id="' + id + '" name="' + esc(name) + '" rows="' + rows + '"' + max + '>' + esc(value) + '</textarea>'
    + '</div>';
}

function syllabusRow(level, topic) {
  return '<fieldset class="syllabus-row"><legend>Module</legend>'
    + '<label>Level or module<input name="level" maxlength="100" required value="' + esc(level) + '"></label>'
    + '<label>What students will learn<textarea name="topic" rows="3" maxlength="4000" required>' + esc(topic) + '</textarea></label>'
    + '<div class="row-tools"><button type="button" data-move="-1">Move up</button><button type="button" data-move="1">Move down</button>'
    + '<button type="button" data-remove-level>Remove</button></div></fieldset>';
}

function brochureLinks(course,staff=false) {
  if(!course.brochure) return '';
  const path=(staff?'/admin':'')+'/brochure/'+encodeURIComponent(course.id)+'.pdf';
  const name=esc(course.name);
  return '<div class="pdf-links"><a href="'+path+'" target="_blank" rel="noopener" aria-label="View '+name+' brochure (PDF)">View brochure</a>'
    + '<a href="'+path+'?download=1" download aria-label="Download '+name+' brochure (PDF)">Download PDF</a></div>';
}

function brochureEditor(c) {
  const path='/admin/courses/'+encodeURIComponent(c.id);
  const meta=c.brochure;
  return '<details class="pdf-editor" id="pdf-'+esc(c.id)+'"><summary>Course brochure <small>'+(meta ? Math.ceil(meta.size/1024)+' KB' : 'No PDF')+'</small></summary>'
    + '<div class="pdf-panel">' + brochureLinks(c,true)
    + '<p>'+(c.active===false?'Students can access the PDF once this course is live.':'Students can view the PDF on the course card and syllabus page.')+'</p>'
    + '<form method="post" action="'+path+'/brochure" enctype="multipart/form-data">'
    + '<label>Choose a PDF (up to 5 MB)<input type="file" name="pdf" required accept=".pdf,application/pdf"></label>'
    + '<button type="submit" class="btn btn-small">'+(meta?'Replace PDF':'Upload PDF')+'</button></form>'
    + (meta?'<form method="post" action="'+path+'/remove-brochure" data-confirm="Remove this PDF from the course?"><button class="btn btn-quiet" type="submit">Remove brochure</button></form>':'')
    + '</div></details>';
}

function adminPage(notice) {
  const unread = enquiries.filter((e) => e.status === 'new').length;
  const home = homeCopy();
  const enquiryRows = enquiries.map((e) => {
    const isNew = e.status === 'new';
    return '<tr class="' + (isNew ? 'is-new' : '') + '">'
      + '<td data-label="Received">' + esc(formatDate(e.createdAt)) + '</td>'
      + '<td data-label="Person"><strong>' + esc(e.name) + '</strong><br><a href="tel:' + esc(telHref(e.phone)) + '">' + esc(e.phone) + '</a></td>'
      + '<td data-label="Course">' + esc(e.courseName || '—') + '</td>'
      + '<td data-label="Time">' + esc(e.slot || '—') + '</td>'
      + '<td data-label="Status"><span class="status">' + (isNew ? 'New' : 'Read') + '</span><br><span class="ref-small">' + esc(e.id) + '</span></td>'
      + '<td class="table-actions" data-label="Actions">'
      + '<form method="post" action="/admin/enquiries/' + encodeURIComponent(e.id) + '/read">'
      + '<button class="btn btn-tiny btn-outline" type="submit">' + (isNew ? 'Mark read' : 'Mark unread') + '</button></form>'
      + '<form method="post" action="/admin/enquiries/' + encodeURIComponent(e.id) + '/delete" data-confirm="Delete the enquiry from ' + esc(e.name) + '?">'
      + '<button class="btn btn-tiny btn-quiet" type="submit">Delete</button></form>'
      + '</td></tr>';
  }).join('');

  const images=slots(site,courses);
  const courseBlocks = courses.map((c, index) => {
    const id = 'c-' + esc(c.id);
    return '<details class="course-edit" id="edit-' + esc(c.id) + '">'
      + '<summary><span class="num">' + String(index + 1).padStart(2, '0') + '</span>'
      + '<strong>' + esc(c.name || 'Untitled') + '</strong><span class="fee">' + esc(c.fee) + '</span>'
      + '<span class="status ' + (c.active === false ? 'is-off' : '') + '">' + (c.active === false ? 'Hidden' : 'Live') + '</span></summary>'
      + '<form method="post" action="/admin/courses/' + encodeURIComponent(c.id) + '" class="admin-form">'
      + '<div class="admin-grid">'
      + adminField(id + '-name', 'Name', 'name', c.name, { required: true, maxlength: 60 })
      + adminField(id + '-native', 'Native name', 'native', c.native, { maxlength: 40 })
      + adminField(id + '-levels', 'Levels', 'levels', c.levels, { maxlength: 60 })
      + adminField(id + '-duration', 'Duration', 'duration', c.duration, { maxlength: 60 })
      + adminField(id + '-fee', 'Fee', 'fee', c.fee, { maxlength: 40 })
      + adminField(id + '-mode', 'Mode', 'mode', c.mode, { maxlength: 40 })
      + '<div class="field field-wide"><label for="' + id + '-note">One-line note</label><input id="' + id + '-note" name="note" maxlength="120" value="' + esc(c.note) + '"></div>'
      + '</div>'
      + '<div class="form-actions"><button class="btn btn-small" type="submit">Save changes</button></div></form>'
      + '<form method="post" action="/admin/courses/' + encodeURIComponent(c.id) + '/visibility">'
      + '<button class="visibility" role="switch" aria-label="Show course on website" aria-checked="' + (c.active !== false) + '" name="active" value="' + (c.active === false ? '1' : '0') + '">'
      + (c.active === false ? 'Hidden from website' : 'Visible on website') + '</button></form>'
      + imageTools(site,'course-'+c.id,images.get('course-'+c.id),esc)
      + positionForm(c,courses,esc)
      + brochureEditor(c)
      + '<details class="syllabus-editor" id="outline-'+esc(c.id)+'"><summary>Edit syllabus <small data-module-count></small></summary>'
      + '<form method="post" action="/admin/courses/' + encodeURIComponent(c.id) + '/syllabus">'
      + '<div data-levels>' + syllabusRows(c).map(([level, topic]) => syllabusRow(level, topic)).join('') + '</div>'
      + '<template>' + syllabusRow('', '') + '</template><div class="form-actions">'
      + '<button type="button" class="btn btn-small btn-outline" data-add-level>Add level</button>'
      + '<button type="button" class="btn btn-small btn-outline" data-preview hidden>Preview</button>'
      + '<button type="submit" class="btn btn-small">Save syllabus</button></div>'
      + '<dialog class="outline-preview" aria-label="Syllabus preview"><button type="button" data-close>Close</button><h3>'+esc(c.name)+' syllabus</h3><div></div></dialog></form></details>'
      + '<form method="post" action="/admin/courses/' + encodeURIComponent(c.id) + '/delete" data-confirm="Remove ' + esc(c.name) + ' from the course list? Existing enquiries are kept.">'
      + '<button class="btn btn-tiny btn-quiet" type="submit">Delete this course</button>'
      + '</form>'
      + '</details>';
  }).join('');

  const address = Array.isArray(site.address) ? site.address.join('\n') : plain(site.address);

  const body = adminBar(unread)
    + '<main id="main" class="admin-main">'
    + (notice ? '<div role="status" class="flash">' + esc(notice) + '</div>' : '')
    + dashboard(unread)
    + '<section id="enquiries" class="admin-section">'
    + '<div class="admin-sec-head"><h2>Enquiries</h2><span>' + enquiries.length + ' in the inbox</span></div>'
    + (enquiries.length
      ? filters('enquiries','Search name, phone or course',['New','Read']) + '<div class="table-wrap"><table class="enq"><thead><tr><th scope="col">Received</th><th scope="col">Person</th><th scope="col">Course</th><th scope="col">Preferred time</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' + enquiryRows + '</tbody></table></div>'
      : '<p class="empty">No enquiries yet. They appear here the moment a student requests a demo.</p>')
    + '</section>'

    + '<section id="courses" class="admin-section">'
    + '<div class="admin-sec-head"><h2>Courses</h2><span>' + courses.length + ' listed</span></div>'
    + '<details id="add-course" class="course-edit add-course"><summary><span class="num">+</span><strong>Add a course</strong></summary>'
    + '<form method="post" action="/admin/courses" class="admin-form">'
    + '<div class="admin-grid">'
    + adminField('new-name', 'Name', 'name', '', { required: true, maxlength: 60 })
    + adminField('new-native', 'Native name', 'native', '', { maxlength: 40 })
    + adminField('new-levels', 'Levels', 'levels', '', { maxlength: 60 })
    + adminField('new-duration', 'Duration', 'duration', '', { maxlength: 60 })
    + adminField('new-fee', 'Fee', 'fee', '', { maxlength: 40 })
    + adminField('new-mode', 'Mode', 'mode', '', { maxlength: 40 })
    + '<div class="field field-wide"><label for="new-note">One-line note</label><input id="new-note" name="note" maxlength="120" value=""></div>'
    + '</div>'
    + '<div class="form-actions"><button class="btn btn-small" type="submit">Add course</button></div>'
    + '</form></details>'
    + (courses.length ? filters('courses','Search course or language',['Live','Hidden']) + '<div class="course-list">' + courseBlocks + '</div>' : '<p class="empty">Add your first course above.</p>')
    + '</section>'

    + photoPanel(site,esc,[...images].filter(([key])=>!key.startsWith('course-')).map(([key,base])=>imageTools(site,key,base,esc)).join(''))
    + editor(site.community,esc)
    + jobsEditor(courses,esc)
    + '<section id="home" class="admin-section">'
    + '<div class="admin-sec-head"><h2>Homepage</h2><span>Edit the public website</span></div>'
    + '<form method="post" action="/admin/home" class="admin-form">'
    + '<div class="admin-grid">'
    + adminField('h-eyebrow', 'Eyebrow', 'heroEyebrow', home.heroEyebrow, { maxlength: 100 })
    + adminField('h-about-title', 'About heading', 'aboutTitle', home.aboutTitle, { maxlength: 140 })
    + adminTextarea('h-title', 'Hero headline (line breaks allowed)', 'heroTitle', home.heroTitle, { rows: 2, maxlength: 160 })
    + adminTextarea('h-lede', 'Hero paragraph', 'heroLede', home.heroLede, { rows: 3, maxlength: 400 })
    + adminTextarea('h-about-body', 'About paragraph(s)', 'aboutBody', home.aboutBody, { rows: 7, maxlength: 2000 })
    + adminField('h-quote', 'About quote', 'aboutQuote', home.aboutQuote, { maxlength: 240 })
    + adminField('h-why-title', 'Why IIL heading', 'whyTitle', home.whyTitle, { maxlength: 140 })
    + adminTextarea('h-why-body', 'Why IIL paragraph', 'whyBody', home.whyBody, { rows: 3, maxlength: 400 })
    + adminField('h-contact-title', 'Contact heading', 'contactTitle', home.contactTitle, { maxlength: 140 })
    + adminTextarea('h-contact-body', 'Contact paragraph', 'contactBody', home.contactBody, { rows: 3, maxlength: 400 })
    + adminField('h-footer', 'Footer tagline', 'footerTagline', home.footerTagline, { maxlength: 180 })
    + '</div>'
    + '<div class="form-actions"><button class="btn btn-small" type="submit">Save homepage copy</button></div>'
    + '</form>'
    + '</section>'

    + '<section id="office" class="admin-section">'
    + '<div class="admin-sec-head"><h2>Office details</h2><span>Shown on the public page</span></div>'
    + '<form method="post" action="/admin/settings" class="admin-form office-form">'
    + '<div class="admin-grid">'
    + adminField('s-name', 'Institute name', 'name', site.name, { required: true, maxlength: 80 })
    + adminField('s-short', 'Short name', 'short', site.short, { maxlength: 10 })
    + adminField('s-phone', 'Phone', 'phone', site.phone, { maxlength: 24 })
    + adminField('s-whatsapp', 'WhatsApp number (with country code)', 'whatsapp', site.whatsapp, { maxlength: 16 })
    + adminField('s-email', 'Email', 'email', site.email, { type: 'email', maxlength: 80 })
    + adminField('s-facebook', 'Facebook URL', 'facebook', site.facebook, { type: 'url', maxlength: 200 })
    + adminField('s-instagram', 'Instagram URL', 'instagram', site.instagram, { type: 'url', maxlength: 200 })
    + adminField('s-hours', 'Office hours', 'hours', site.hours, { maxlength: 80 })
    + '<div class="field field-wide"><label for="s-address">Address (one line per row)</label><textarea id="s-address" name="address" rows="3" maxlength="300">' + esc(address) + '</textarea></div>'
    + '<div class="field field-wide"><label for="s-demo">Line under the demo button</label><input id="s-demo" name="demoNote" maxlength="160" value="' + esc(site.demoNote) + '"></div>'
    + '</div>'
    + '<div class="form-actions"><button class="btn btn-small" type="submit">Save office details</button></div>'
    + '</form>'
    + '</section>'
    + '</main>';

  return page({ title: 'Front desk — ' + site.name, admin: true, body });
}

/* ------------------------------------------------------------ routes */

function requireAdmin(req, res) {
  if (sessionValid(req)) return true;
  redirect(res, '/admin/login');
  return false;
}

function formVersion(action) {
  if(action==='/admin/jobs')return digest(JSON.stringify(languageList(courses).map(c=>[c.id,c.name,c.career])));
  if (action === '/admin/community') return digest(JSON.stringify(site.community||{}));
  if (action === '/admin/order') return digest(JSON.stringify(courses.map(c=>c.id)));
  if (action === '/admin/photos') return digest(JSON.stringify([site.heroImages,site.photoDescriptions,site.heroCrops,site.media,site.community?.reels,courses.map(c=>c.id)]));
  if (action === '/admin/home') return digest(JSON.stringify(site.home || {}));
  if (action === '/admin/settings') {
    const {home,heroImages,photoDescriptions, ...office} = site;
    return digest(JSON.stringify(office));
  }
  const match = action.match(/^\/admin\/(courses|enquiries)\/([^/]+)/);
  if (!match) return '';
  const id = decodeURIComponent(match[2]);
  const item = match[1] === 'courses' ? courses.find(c => c.id === id) : getLead(id);
  return digest(JSON.stringify(item || null));
}
function getLead(id) {
  const row = db.prepare('SELECT payload FROM leads WHERE id=?').get(id);
  return row && JSON.parse(row.payload);
}
const confirmations = new Map([
  ['jobs','Job opportunities saved.'],
  ['community','Reels and reviews saved.'], ['ordered','Course order saved.'], ['photos','Image settings saved.'], ['brochure','Brochure saved.'], ['remove-brochure','Brochure removed.'],
  ['read','Enquiry status updated.'], ['removed','Enquiry deleted.'], ['deleted','Course deleted.'],
  ['visibility','Course visibility updated.'], ['syllabus','Syllabus saved.'], ['edited','Course saved.'],
  ['created','Course added. Use Edit image below to replace the default photo.'], ['home','Homepage saved.'], ['office','Office details saved.']
]);
function adminForms(session, result) {
  return adminPage(confirmations.get(result)).replace(/<form method="post" action="(\/admin[^"]*)"[^>]*>/g, (tag, action) =>
    tag + '<input type="hidden" name="csrf" value="' + session.csrf + '"><input type="hidden" name="version" value="' + formVersion(action) + '">');
}
async function route(req,res) {
  const url = new URL(req.url,'http://localhost');
  const pathname = url.pathname;
  const method = req.method === 'HEAD' ? 'GET' : req.method;

  if(method==='GET' && pathname.startsWith('/photos/')){
    const row=db.prepare('SELECT data FROM photos WHERE path=?').get(pathname);
    if(!row){sendText(res,404,'Photo unavailable');return;}
    reply(res,200,{'Content-Type':'image/webp','Cache-Control':'private, max-age=86400, immutable'},row.data);
    return;
  }
  if (pathname === '/healthz' && method === 'GET') {
    db.prepare('SELECT 1 FROM settings LIMIT 1').get();
    sendText(res,200,'ok'); return;
  }
  if (method !== 'POST') { dispatch(req,res,url,method,null); return; }
  if (pathname !== '/enquiry' && !pathname.startsWith('/admin/')) { sendText(res,405,'Method not allowed'); return; }
  if (!safeEqualOrigin(req)) { sendText(res,403,'Forbidden'); return; }
  const upload = /^\/admin\/courses\/[^/]+\/brochure$/.test(pathname);
  if(upload && !sessionValid(req)) {sendText(res,403,'Sign in again before uploading.'); return;}
  let body, pdf;
  if(pathname==='/admin/photos' && req.headers['content-type']?.startsWith('multipart/form-data;')){
    if(!sessionValid(req)){sendText(res,403,'Sign in again to upload photos.');return;}
    try{
      const result=await readPhoto(req);
      body=result.params;
      pdf=result.files;
    }catch(error){sendText(res,error.status||422,'Invalid photo. Choose another image and try again.');return;}
  } else if(upload) {
    try {
      const result = await brochures.readUpload(req);
      body=result.params;
      pdf=result.bytes;
    } catch(err) {
      if(!err.uploadError) throw err;
      
      sendText(res,err.status,err.message);
      return;
    }
  } else {
    body = await readBody(req, pathname.endsWith('/syllabus') ? 1024*1024 : undefined);
  }
  res.inTransaction=true;
  // Dispatch runs synchronously under the write lock. Flush its response only after COMMIT.
  try {
    transaction(() => dispatch(req,res,url,method,body,pdf));
  } finally { res.inTransaction=false; }
  res.afterCommit();
}
function dispatch(req,res,url,method,body,pdf) {
  const pathname=url.pathname;
  site=load('site');
  courses=load('courses');
  enquiries=[];
  if (method === 'POST' && pathname.startsWith('/admin/') && pathname !== '/admin/login') {
    const session=staffSession(req);
    if (!session || body.get('csrf') !== session.csrf) { sendText(res,403,'Sign in again and reload the form.'); return; }
    if (formVersion(pathname) !== body.get('version')) { sendText(res,409,'This record changed. Reload the office page before saving.'); return; }
    if (pathname !== '/admin/logout') audit(session.staff,'submitted ' + pathname);
  }
  if(method==='GET'&&(pathname==='/privacy-policy'||pathname==='/privacy-policy/')){
    send(res,200,page({title:'Privacy Policy | '+site.name,
      description:'How IIL handles website enquiries and personal information, and how to contact us about privacy.',
      body:publicHead('/')+privacyPolicy(site,esc)+publicFoot('/')}));
    return;
  }
  if(method==='GET'&&pathname==='/job-opportunities'){
    send(res,200,page({title:'Job Opportunities | '+site.name,
      description:'Explore language careers and company career pages by language.',
      body:publicHead('/',true)+jobGuide(courses,esc)+publicFoot('/')}));
    return;
  }
  if(method==='POST'&&pathname==='/admin/jobs'){
    const error=updateJobs(courses,body);
    if(error){sendText(res,422,error);return;}
    save('courses',courses);
    redirect(res,'/admin?saved=jobs#jobs');return;
  }
  if(method==='POST' && pathname==='/admin/community'){
    const content=parseCommunity(body);
    if(typeof content==='string'){sendText(res,422,content);return;}
    for(const key of Object.keys(site.media||{}))if(key.startsWith('reel-')&&!content.reels.includes(key.slice(5)))clean(db,site,key);
    site.community=content;
    save('site',site);
    redirect(res,'/admin?saved=community#community');
    return;
  }
  if(method==='POST' && pathname==='/admin/photos'){
    const key=body.get('slot');
    if(key){
      const issue=saveMedia(db,site,courses,body,pdf);
      if(issue){sendText(res,422,issue);return;}
      save('site',site);
      redirect(res,'/admin?saved=photos#'+(key.startsWith('course-')?'edit-'+key.slice(7):'photos'));
      return;
    }
    let crop;
    if(body.get('crop'))try{crop=parseCrop(body)}catch{sendText(res,422,'Invalid crop.');return;}
    const before=slides(site);
    const i=body.get('index')==='new'?before.length:Number(body.get('index'));
    const issue=updatePhotos(db,site,body,pdf);
    if(issue){sendText(res,422,issue);return;}
    const after=slides(site);
    const crops=site.heroCrops??={};
    for(const src of before)if(!after.includes(src))delete crops[src];
    if(crop&&body.get('op')==='save')crops[after[body.get('cover')==='yes'?0:i]]=crop;
    save('site',site);
    redirect(res,'/admin?saved=photos#photos');
    return;
  }
  if(method==='GET' && pathname==='/photo-credits'){
    const rows=credits.map(([id,by,src,license])=>'<li><a href="'+esc(src)+'">'+esc(decodeURIComponent(src.split('File:')[1]).replaceAll('_',' '))+'</a> — '+esc(by)+' · <a href="'+license+'/">CC '+license.split('/').slice(-2).join(' ').toUpperCase()+'</a></li>').join('');
    send(res,200,page({title:'Photo credits | Indian Institute of Languages',body:publicHead('/')+
      '<main class="wrap credit-page" id="main"><h1>Course photographs</h1><p>The English photo was supplied for this website. The following photographs are from Wikimedia Commons. Each is resized, converted to WebP and displayed with a responsive crop under the linked licence.</p><ul>'+rows+'</ul><a href="/#courses">Back to courses</a></main>'}));
    return;
  }
  if (pathname === '/robots.txt' && method === 'GET') {
    sendText(res, 200, 'User-agent: *\nAllow: /\nDisallow: /admin\n');
    return;
  }

  const fileRoute=pathname.match(/^\/(admin\/)?brochure\/([^/]+)\.pdf$/);
  if(fileRoute && method==='GET') {
    const staff=Boolean(fileRoute[1]);
    if(staff && !requireAdmin(req,res)) return;
    const c=courses.find(course=>encodeURIComponent(course.id)===fileRoute[2] && (staff || course.active!==false));
    const bytes=c?.brochure && brochures.read(c.id);
    if(!bytes) { sendText(res,404,'Brochure unavailable.'); return; }
    const mode=url.searchParams.get('download')==='1'?'attachment':'inline';
    reply(res,200,{
      'Content-Type':'application/pdf',
      'Content-Disposition':mode+'; filename="IIL-'+slugify(c.name)+'-brochure.pdf"',
      'Content-Length':bytes.length,
      'Cache-Control':'private, no-store',
      'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    },bytes);
    return;
  }
  if (pathname.startsWith('/syllabus/') && method === 'GET') {
    const course = activeCourses().find((item) => pathname === '/syllabus/' + encodeURIComponent(item.id));
    if (course && syllabusRows(course).length) send(res, 200, syllabusPage(course));
    else sendText(res, 404, 'Course syllabus unavailable.');
    return;
  }

  if (pathname === '/' && method === 'GET') {
    const wanted = url.searchParams.get('course');
    const course = activeCourses().find((c) => c.id === wanted);
    const html=homePage({ course: course ? course.id : '' });
    const tag='W/"'+digest(html)+'"';
    const cache={'Cache-Control':'private, no-cache','ETag':tag};
    if(req.headers['if-none-match']===tag)reply(res,304,cache,null);
    else send(res,200,html,cache);
    return;
  }

  if (pathname === '/enquiry' && method === 'POST') {

    if (plain(body.get('website')).trim()) { redirect(res, '/thanks'); return; } // honeypot: pretend success

    const values = {
      name: plain(body.get('name')).trim(),
      phone: plain(body.get('phone')).trim(),
      course: plain(body.get('course')).trim(),
      slot: plain(body.get('slot')).trim()
    };
    const errors = {};
    if (values.name.length < 2) errors.name = 'Please enter your full name.';
    else if (values.name.length > 80) errors.name = 'That name is a little too long.';
    const phoneDigits = digits(values.phone);
    if (!/^[0-9+()\-\s]{7,20}$/.test(values.phone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
      errors.phone = 'Enter a phone number we can reach you on.';
    }
    const course = courses.find((c) => c.id === values.course && c.active !== false);
    if (!course) errors.course = 'Please choose a language.';
    if (!SLOTS.includes(values.slot)) errors.slot = 'Please choose a preferred time.';

    if (Object.keys(errors).length) {
      send(res, 422, homePage({ values, errors, course: course ? course.id : '' }));
      return;
    }

    const enquiry = {
      id: makeRef(),
      createdAt: new Date().toISOString(),
      name: values.name,
      phone: values.phone,
      courseId: course.id,
      courseName: course.name,
      slot: values.slot,
      status: 'new'
    };
    addLead(enquiry);
    const receipt = '/thanks?ref=' + encodeURIComponent(enquiry.id) + '&course=' + encodeURIComponent(course.id);
    const handoff = digits(site.whatsapp) ? '&key=' + sign('demo:' + enquiry.id) + '#open-whatsapp' : '';
    redirect(res, receipt + handoff);
    return;
  }

  if (pathname === '/thanks' && method === 'GET') {
    const ref = url.searchParams.get('ref') || '';
    const courseId = url.searchParams.get('course') || '';
    if (!/^IIL-[0-9]{6}-[0-9A-F]{6}$/.test(ref)) { redirect(res, '/'); return; }
    let chatUrl = '';
    if (url.searchParams.get('key') === sign('demo:' + ref)) {
      const enquiry = getLead(ref);
      const recipient = digits(site.whatsapp);
      if (enquiry && recipient) {
        const message = ['Hello, I would like to book a free demo.', 'Name: ' + enquiry.name,
          'Course: ' + enquiry.courseName, 'Preferred time: ' + enquiry.slot, 'Reference: ' + enquiry.id].join('\n');
        chatUrl = 'https://wa.me/' + recipient + '?text=' + encodeURIComponent(message);
      }
    }
    send(res, 200, thanksPage(ref, courseId, chatUrl));
    return;
  }

  if (pathname === '/admin/login' && !configured) {
    sendText(res,503,'Staff sign-in is unavailable. Contact the Cloudflare account owner.'); return;
  }
  if (pathname === '/admin/login' && method === 'GET') {
    if (sessionValid(req)) { redirect(res, '/admin'); return; }
    const csrf=crypto.randomBytes(24).toString('hex');
    send(res,200,loginPage('',csrf),{'Set-Cookie':cookie(req,'iil_login',csrf,600)});
    return;
  }

  if (pathname === '/admin/login' && method === 'POST') {
    const ip = req.socket.remoteAddress || 'unknown';
    const csrf = parseCookies(req).iil_login;
    if (!csrf || csrf !== body.get('csrf')) { sendText(res,403,'Reload the sign-in page.'); return; }
    db.prepare('DELETE FROM attempts WHERE expires<=?').run(Date.now());
    const failures=db.prepare('SELECT count FROM attempts WHERE ip=?').get(ip);
    if (failures && failures.count>=6) { send(res,429,loginPage('Too many attempts. Try again in ten minutes.',csrf)); return; }
    const token=authenticate(plain(body.get('username')),plain(body.get('password')));
    if (!token) {
      db.prepare('INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET count=count+1').run(ip,Date.now()+600000);
      send(res,401,loginPage('Check your username and password.',csrf)); return;
    }
    db.prepare('DELETE FROM attempts WHERE ip=?').run(ip);
    reply(res,303,{Location:'/admin','Cache-Control':'no-store','Set-Cookie':[cookie(req,COOKIE,token,604800),cookie(req,'iil_login','',0)]}); return;
  }
  if (pathname === '/admin/logout' && method === 'POST') {
    const session=staffSession(req);
    db.prepare('DELETE FROM sessions WHERE id=?').run(session.id);
    audit(session.staff,'logout');
    reply(res,303,{Location:'/admin/login','Cache-Control':'no-store','Set-Cookie':cookie(req,COOKIE,'',0)}); return;
  }

  if (pathname === '/admin' && method === 'GET') {
    if (!requireAdmin(req, res)) return;
    enquiries=db.prepare('SELECT payload FROM leads ORDER BY rowid DESC').all().map(row=>JSON.parse(row.payload));
    send(res,200,adminForms(staffSession(req),url.searchParams.get('saved')));
    return;
  }

  if(method==='POST'&&pathname==='/admin/order'){
    const id=body.get('id'),where=body.get('place'),target=body.get('target');
    const moving=courses.find(c=>c.id===id),rest=courses.filter(c=>c.id!==id);
    const pos=rest.findIndex(c=>c.id===target);
    if(!moving||!['first','last','before','after'].includes(where)||(['before','after'].includes(where)&&pos<0)){
      sendText(res,422,'Choose a different course.');return;
    }
    rest.splice(where==='first'?0:where==='last'?rest.length:pos+Number(where==='after'),0,moving);
    save('courses',rest);
    redirect(res,'/admin?saved=ordered#edit-'+encodeURIComponent(id));return;
  }
  const adminPost = pathname.match(/^\/admin\/(enquiries|courses)\/([^/]+)(?:\/(read|delete|visibility|syllabus|brochure|remove-brochure))?$/);
  if (adminPost && method === 'POST') {
    const [, kind, rawId, action] = adminPost;
    const id = decodeURIComponent(rawId);

    if (kind === 'enquiries') {
      const enquiry = getLead(id);
      if (enquiry && action === 'read') {
        enquiry.status = enquiry.status === 'new' ? 'read' : 'new';
        db.prepare('UPDATE leads SET payload=? WHERE id=?').run(JSON.stringify(enquiry),id);
        redirect(res, '/admin?saved=read#enquiries');
        return;
      }
      if (enquiry && action === 'delete') {
        db.prepare('DELETE FROM leads WHERE id=?').run(id);
        redirect(res, '/admin?saved=removed#enquiries');
        return;
      }
      sendText(res, 404, 'Enquiry not found');
      return;
    }

    if (kind === 'courses') {
      const course = courses.find((c) => c.id === id);
      if (!course || action === 'read') {
        sendText(res, 404, 'Course not found');
        return;
      }
      if (action === 'delete') {
        brochures.remove(course);
        clean(db,site,'course-'+id);save('site',site);
        courses = courses.filter((c) => c.id !== id);
        save('courses', courses);
        redirect(res, '/admin?saved=deleted#courses');
        return;
      }
  
      if (action === 'brochure' || action === 'remove-brochure') {
        if(action === 'brochure') brochures.replace(course,pdf);
        else brochures.remove(course);
        save('courses',courses);
        redirect(res,'/admin?saved='+action+'#pdf-'+encodeURIComponent(id));
        return;
      }
      if (action === 'visibility' || action === 'syllabus') {
        if (action === 'visibility') {
          course.active = body.get('active') === '1';
        } else {
          const levels = body.getAll('level');
          const topics = body.getAll('topic');
          const rows = levels.map((level, i) => [level.trim(), (topics[i] || '').trim()]);
          if (levels.length !== topics.length || rows.some(([level, topic]) => !level || level.length > 100 || !topic || topic.length > 4000)) {
            sendText(res, 422, 'Each level needs a name and topics. Go back to edit the syllabus.');
            return;
          }
          course.syllabus = rows;
        }
        save('courses', courses);
        redirect(res, '/admin?saved=' + action + (action==='syllabus'?'#outline-':'#edit-') + encodeURIComponent(id));
        return;
      }
      const name = plain(body.get('name')).trim().slice(0, 60);
      if (!name) { sendText(res,422,'Enter a course name.'); return; }
      course.name = name;
      course.native = plain(body.get('native')).trim().slice(0, 40);
      course.levels = plain(body.get('levels')).trim().slice(0, 60);
      course.duration = plain(body.get('duration')).trim().slice(0, 60);
      course.fee = plain(body.get('fee')).trim().slice(0, 40);
      course.mode = plain(body.get('mode')).trim().slice(0, 40);
      course.note = plain(body.get('note')).trim().slice(0, 120);
      save('courses', courses);
      redirect(res, '/admin?saved=edited#courses');
      return;
    }
  }

  if (pathname === '/admin/courses' && method === 'POST') {

    const name = plain(body.get('name')).trim().slice(0, 60);
    if (!name) { sendText(res,422,'Enter a course name.'); return; }
    let id = slugify(name);
    let n = 2;
    while (courses.some((c) => c.id === id)) id = slugify(name) + '-' + n++;
    courses.push({
      id,
      name,
      native: plain(body.get('native')).trim().slice(0, 40),
      levels: plain(body.get('levels')).trim().slice(0, 60),
      duration: plain(body.get('duration')).trim().slice(0, 60),
      fee: plain(body.get('fee')).trim().slice(0, 40),
      mode: plain(body.get('mode')).trim().slice(0, 40),
      note: plain(body.get('note')).trim().slice(0, 120),
      syllabus: [],
      active: true
    });
    save('courses', courses);
    redirect(res, '/admin?saved=created#edit-'+encodeURIComponent(id));
    return;
  }

  if (pathname === '/admin/home' && method === 'POST') {

    const limits = {
      heroEyebrow: 100,
      heroTitle: 160,
      heroLede: 400,
      aboutTitle: 140,
      aboutBody: 2000,
      aboutQuote: 240,
      whyTitle: 140,
      whyBody: 400,
      contactTitle: 140,
      contactBody: 400,
      footerTagline: 180
    };
    const home = { ...(site.home && typeof site.home === 'object' ? site.home : {}) };
    for (const [key, max] of Object.entries(limits)) {
      home[key] = plain(body.get(key)).trim().slice(0, max);
    }
    site = { ...site, home };
    save('site', site);
    redirect(res, '/admin?saved=home#home');
    return;
  }

  if (pathname === '/admin/settings' && method === 'POST') {

    site = {
      ...site,
      name: plain(body.get('name')).trim().slice(0, 80) || site.name,
      short: plain(body.get('short')).trim().slice(0, 10) || site.short,
      phone: plain(body.get('phone')).trim().slice(0, 24),
      whatsapp: digits(body.get('whatsapp')).slice(0, 16),
      email: plain(body.get('email')).trim().slice(0, 80),
      facebook: httpUrl(body.get('facebook')),
      instagram: httpUrl(body.get('instagram')),
      address: plain(body.get('address')).split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 5),
      hours: plain(body.get('hours')).trim().slice(0, 80),
      demoNote: plain(body.get('demoNote')).trim().slice(0, 160)
    };
    save('site', site);
    redirect(res, '/admin?saved=office#office');
    return;
  }

  if (method === 'GET' || method === 'HEAD') {
    send(res, 404, notFoundPage());
    return;
  }
  sendText(res, 405, 'Method not allowed');
}




return async function handle(request){
  const url=new URL(request.url);
  const req={url:request.url,method:request.method,headers:Object.fromEntries(request.headers),
    stream:request.body||[],socket:{encrypted:url.protocol==='https:',remoteAddress:request.headers.get('cf-connecting-ip')}};
  const h=new Headers();
  let response;
  const res={setHeader:(k,v)=>h.set(k,v),writeHead(status,headers){
    this.status=status;
    for(const [k,val] of Object.entries(headers))for(const value of [val].flat())h.append(k,value);
  },end(body){response=new Response(req.method==='HEAD'?null:body,{status:this.status,headers:h})}};
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; media-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; script-src 'self'; form-action 'self'; base-uri 'none'; frame-src https://www.google.com https://www.instagram.com; frame-ancestors 'none'");

  try{await route(req,res);return response}
  catch(error){
    console.error(JSON.stringify({event:'request_error',type:error.name}));
    return new Response('Unable to process request.',{status:error.status||500});
  }
};
}
