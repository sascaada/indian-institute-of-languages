const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {makeApp}=require('../core.mjs');
const db=new (require('node:sqlite').DatabaseSync)(':memory:');
const storage={
 sql:{exec(q,...args){
   const rows=db.prepare(q).all(...args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x));
   return {toArray:()=>rows};
 }},
 transactionSync(fn){
   db.exec('BEGIN');
   try{const value=fn();db.exec('COMMIT');return value}
   catch(e){db.exec('ROLLBACK');throw e}
 }
};
const credentials={password:crypto.randomBytes(24).toString('hex')};
const staff={ADMIN_USERNAME:'teacher',ADMIN_PASSWORD:credentials.password,CF_VERSION_METADATA:{id:'v1'}};
let handle=makeApp(storage,staff),session;
const a='https://example.test',b=a;
async function fetch(url,options){
 const file='./public'+new URL(url).pathname;
 if(fs.existsSync(file)&&fs.statSync(file).isFile())return new Response(fs.readFileSync(file));
 return handle(new Request(url,options));
}
const post=(base,url,fields,cookie='') => fetch(base+url,{method:'POST',body:new URLSearchParams(fields),headers:{Cookie:cookie},redirect:'manual'});
const value=(html,name) => html.match(new RegExp('name="'+name+'" value="([^"]*)"'))?.[1];
async function form(action) {
  const page=await (await fetch(a+'/admin',{headers:{Cookie:session}})).text();
  const section=page.split('action="'+action+'"')[1]?.split('</form>')[0];
  assert.ok(section,'admin form '+action);
  return {csrf:value(section,'csrf'),version:value(section,'version')};
}
test('public routes, content policy, mobile hero and health',async()=>{
  const res=await fetch(a+'/');const html=await res.text();
  assert.match(res.headers.get('Content-Security-Policy'),/script-src 'self'/);
  assert.equal((html.match(/<img class="hero-slide[^>]*" src="/g)||[]).length,1);
  assert.match(html,/1-480.webp 480w/);
  assert.equal((await fetch(a+'/hero/1-480.webp')).status,200);
  assert.equal(await (await fetch(b+'/healthz')).text(),'ok');
});
test('valid enquiries persist across concurrent requests',async()=>{
  assert.equal((await post(a,'/enquiry',{})).status,422);
  const requests=Array.from({length:12},(_,i)=>post(i%2?a:b,'/enquiry',{name:'Sample '+i,phone:'9999999999',course:'japanese',slot:'Weekends'}));
  const responses=await Promise.all(requests);
  for(const r of responses) assert.equal(r.status,303);
  const receipt=await (await fetch(b+responses[0].headers.get('location'))).text();
  assert.match(receipt,/Continue in browser/);assert.match(receipt,/web.whatsapp.com\/send\?phone=/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM leads').get().n,12);
});
test('password sign-in rejects wrong credentials and missing CSRF; dashboard has tools',async()=>{
  const page=await fetch(a+'/admin/login');
  const cookie=page.headers.getSetCookie()[0].split(';')[0];
  const html=await page.text();
  assert.doesNotMatch(html,/authenticator|name="otp"/i);
  const fields={username:'teacher',password:credentials.password,csrf:value(html,'csrf')};
  assert.equal((await post(a,'/admin/login',{...fields,csrf:''},cookie)).status,403);
  assert.equal((await post(a,'/admin/login',{...fields,password:'wrong'},cookie)).status,401);
  const login=await post(a,'/admin/login',fields,cookie);
  assert.equal(login.status,303);session=login.headers.getSetCookie()[0].split(';')[0];
  const panel=await (await fetch(b+'/admin',{headers:{Cookie:session}})).text();
  for(const text of ['Latest enquiries','Search courses','Search enquiries','role="switch"','Edit syllabus','/office.css']) assert.ok(panel.includes(text),text);
});
test('public gallery and watermark are served separately from staff assets',async()=>{
  const html=await (await fetch(a+'/')).text();
  assert.doesNotMatch(html,/slide-play|Pause slideshow/);
  assert.doesNotMatch(html,/office.css/);
  for(const path of ['office.css','iil-watermark.webp']) assert.equal((await fetch(a+'/'+path)).status,200);
});
function samplePDF(label) {
  let pdf='%PDF-1.4\n% '+label+'\n';
  const offsets=[];
  for(const object of ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << >> >>']){
    offsets.push(pdf.length);
    pdf+=offsets.length+' 0 obj\n'+object+'\nendobj\n';
  }
  const xref=pdf.length;
  pdf+='xref\n0 4\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
  return Buffer.from(pdf+'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
async function upload(id,bytes,fields,cookie=session) {
  const endpoint='/admin/courses/'+id+'/brochure';
  const data=new FormData();
  for(const [k,v] of Object.entries(fields||await form(endpoint))) data.set(k,v);
  data.set('pdf',new Blob([bytes],{type:'application/pdf'}),'brochure.pdf');
  return fetch(a+endpoint,{method:'POST',body:data,headers:{Cookie:cookie},redirect:'manual'});
}
test('brochure upload requires staff, valid form and complete PDF under the size limit',async()=>{
  const bytes=samplePDF('example');
  assert.equal((await upload('japanese',bytes,{},'')).status,403);
  assert.equal((await upload('japanese',bytes,{})).status,403);
  assert.equal((await upload('japanese',Buffer.from('not a PDF'))).status,422);
  assert.equal((await upload('japanese',Buffer.alloc(5*1024*1024+1))).status,413);
  assert.equal((await fetch(a+'/brochure/japanese.pdf')).status,404);
});
test('brochure viewing, download, replace, visibility and removal work across requests',async()=>{
  const base='/admin/courses/japanese', link='/brochure/japanese.pdf';
  const old=await form(base+'/brochure');
  const one=samplePDF('x'.repeat(3*1024*1024)),two=samplePDF('second');
  assert.equal((await upload('japanese',one,old)).status,303);
  handle=makeApp(storage,staff); // Simulate restart before reading six-plus chunks
  const view=await fetch(b+link);
  assert.equal(view.headers.get('content-type'),'application/pdf');
  assert.match(view.headers.get('content-disposition'),/^inline/);
  assert.deepEqual(Buffer.from(await view.arrayBuffer()),one);
  for (const path of ['/','/syllabus/japanese']) {
    const html=await (await fetch(b+path)).text();
    assert.ok(html.includes(link+'?download=1') && html.includes('View brochure'));
  }
  assert.equal((await upload('japanese',two,old)).status,409);
  assert.equal((await upload('japanese',two)).status,303);
  const download=await fetch(b+link+'?download=1');
  assert.match(download.headers.get('content-disposition'),/^attachment/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()),two);
  const toggle=base+'/visibility';
  assert.equal((await post(a,toggle,{...await form(toggle),active:'0'},session)).status,303);
  assert.equal((await fetch(b+link)).status,404);
  assert.equal((await fetch(b+'/admin'+link,{headers:{Cookie:session}})).status,200);
  assert.equal((await post(a,toggle,{...await form(toggle),active:'1'},session)).status,303);
  const remove=base+'/remove-brochure';
  assert.equal((await post(b,remove,await form(remove),session)).status,303);
  assert.equal((await fetch(a+link)).status,404);
  assert.ok(!(await (await fetch(a+'/')).text()).includes(link));
});
test('syllabus preserves edited module order, line breaks and text escaping',async()=>{
  const add='/admin/courses';
  assert.equal((await post(a,add,{...await form(add),name:'Syllabus sample'},session)).status,303);
  const action=add+'/syllabus-sample/syllabus';
  const data=new URLSearchParams(await form(action));
  for (const [level,topic] of [['Foundations','Greetings & names\nAt the café'],['Conversation','A < B']]) {
    data.append('level',level);
    data.append('topic',topic);
  }
  const res=await post(a,action,data,session);
  assert.equal(res.status,303);
  assert.equal(res.headers.get('location'),'/admin?saved=syllabus#outline-syllabus-sample');
  const html=await (await fetch(b+'/syllabus/syllabus-sample')).text();
  assert.match(html,/Foundations.*Greetings &amp; names<br>At the café.*Conversation.*A &lt; B/);
  const remove=add+'/syllabus-sample/delete';
  assert.equal((await post(a,remove,await form(remove),session)).status,303);
});
test('course create, update, syllabus, hide and delete; stale forms return 409',async()=>{
  const create='/admin/courses';
  const add=await form(create);
  assert.equal((await post(a,create,{name:'Practice'},session)).status,403);
  assert.equal((await post(a,create,{...add,name:'Practice'},session)).status,303);
  const item=create+'/practice';
  const edit=await form(item);
  assert.equal((await post(b,item,{...edit,name:'Practice revised',native:'Practice'},session)).status,303);
  assert.equal((await post(a,item,{...edit,name:'Old version'},session)).status,409);
  const syllabus=item+'/syllabus';
  assert.equal((await post(a,syllabus,{...await form(syllabus),level:'One',topic:'Greetings'},session)).status,303);
  assert.match(await (await fetch(b+'/syllabus/practice')).text(),/Greetings/);
  assert.equal((await upload('practice',samplePDF('removed on delete'))).status,303);
  const visibility=item+'/visibility';
  assert.match(await (await fetch(a+'/')).text(), /href="#course-practice" class="language-choice"/);
  assert.equal((await post(b,visibility,{...await form(visibility),active:'0'},session)).status,303);
  assert.equal((await fetch(a+'/syllabus/practice')).status,404);
  assert.doesNotMatch(await (await fetch(b+'/')).text(), /href="#course-practice"/);
  const del=item+'/delete';
  assert.equal((await post(a,del,await form(del),session)).status,303);
  assert.equal(db.prepare("SELECT count(*) AS n FROM brochures WHERE course='practice'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit WHERE actor='teacher'").get().n>=6,true);
});
test('logout revokes the session on requests',async()=>{
  assert.equal((await post(a,'/admin/logout',await form('/admin/logout'),session)).status,303);
  const denied=await fetch(b+'/admin',{redirect:'manual',headers:{Cookie:session}});
  assert.equal(denied.headers.get('location'),'/admin/login');
});
test('Okhla classroom examples, profile links and directions',async()=>{
  const html=await (await fetch(a+'/')).text();
  const about=html.split('id="about"')[1].split('</section>')[0];
  assert.match(about,/visit Spain/);
  assert.match(about,/request more polite/);
  assert.match(about,/instagram\.com\/iil_delhi\//);
  assert.match(about,/facebook\.com\/61551825088726\//);
  assert.match(html,/maps\/dir\/\?api=1&amp;destination=[^"]*C-326/);
  assert.match(html,/Read student reviews on Google/);
});
test('student navigation and separate actions on course cards', async()=>{
 const html = await (await fetch(a+'/')).text();
 const nav = html.split('class="drawer-nav"')[1].split('</nav>')[0];
 assert.equal((nav.match(/<a /g)||[]).length, 7);
 for(const id of ['courses','enquire','about','why','contact']) assert.ok(nav.includes('href="#'+id+'"'));
 const course = html.split('id="course-japanese"')[1].split('</article>')[0];
 assert.match(course, /<\/dl><div class="course-actions">.*View syllabus.*Ask about Japanese/);
 assert.equal((html.match(/class="hero-slide is-active" aria-hidden="false"/g)||[]).length,1);
 assert.match(html,/class="gallery-caption".*class="photo-controls"/);
});
test('language strip targets active cards and motion respects user preferences',async()=>{
 const html = await (await fetch(a+'/')).text();
 const choices = [...html.matchAll(/href="#course-([^"]+)" class="language-choice"/g)];
 assert.equal(choices.length,16);
 for(const [,id] of choices) assert.ok(html.includes('id="course-'+id+'"'));
 const sheet=await fetch(a+'/campus.css');
 assert.equal(sheet.status,200);
 assert.match(await sheet.text(),/prefers-reduced-motion:no-preference/);
 assert.match(html,/aria-label="More languages"/);
 assert.doesNotMatch(html,/class="flight"|ink-word/);
 assert.match(html,/<h1>Welcome to Indian Institute of Languages<[/]h1>/);
 assert.match(html,/<header[^>]*>.*class="brand-slogan">Get Ready For The World<[/]span>/);
 assert.match(html.split('<footer')[1], /class="brand-slogan">Get Ready For The World<[/]span>/);
 assert.equal(html.split('class="brand-slogan"').length,3);
 assert.doesNotMatch(html,/benefit-wrap|Build confidence in real conversations/);
 assert.match(html,/Read student reviews on Google/);
 assert.match(html,/<img class="hero-slide is-active"[^>]* src="[/]hero[/]1.webp"/);
});

test('student questions and practice on default course pages',async()=>{
 const home=await (await fetch(a+'/')).text();
 assert.match(home,/Before you enrol/);
 const activities=new Set();
 for(const id of Object.keys(require('../data/syllabuses.json'))){
  const page=await (await fetch(a+'/syllabus/'+id)).text();
  const task=page.match(/Try it yourself<\/h2><p>([^<]+)/);
  assert.ok(task,id);
  activities.add(task[1]);
 }
 assert.equal(activities.size,20);
});

test('Why IIL gives six reasons with examples of lessons and exam practice', async()=>{
 const html=await (await fetch(a+'/')).text();
 const why=html.split('id="why"')[1].split('</section>')[0];
 assert.match(why,/Why Choose Indian Institute of Languages/);
 assert.equal((why.match(/<article class="feature">/g)||[]).length,6);
 for (const term of ['Native-Speaking','role-play','café','workplace emails','One-to-one','Goethe-Zertifikat']) assert.ok(why.includes(term));
});

test('login throttling persists across requests',async()=>{
 const page=await fetch(a+'/admin/login');
 const cookie=page.headers.getSetCookie()[0].split(';')[0];
 const fields={username:'teacher',password:'wrong',csrf:value(await page.text(),'csrf')};
 for(let i=0;i<6;i++) assert.equal((await post(a,'/admin/login',fields,cookie)).status,401);
 assert.equal((await post(b,'/admin/login',fields,cookie)).status,429);
});
test('Cloudflare credentials, deployment rotation, missing settings and persistence',async()=>{
 const {Office}=require('../worker.mjs');
 const deploy=env=>{
   const office=new Office({storage},env);
   handle=req=>office.fetch(req);
 };
 db.exec('DELETE FROM attempts');
 const signIn=async(env,status=303)=>{
   const page=await fetch(a+'/admin/login');
   const cookie=page.headers.getSetCookie()[0].split(';')[0];
   const login=await post(a,'/admin/login',{csrf:value(await page.text(),'csrf'),username:env.ADMIN_USERNAME,password:env.ADMIN_PASSWORD},cookie);
   assert.equal(login.status,status);
   return login.headers.getSetCookie()[0]?.split(';')[0];
 };
 const panel=async cookie=>(await fetch(a+'/admin',{headers:{Cookie:cookie}})).status;
 deploy(staff);
 const first=await signIn(staff);
 deploy(staff);
 assert.equal(await panel(first),200);
 const changed={...staff,ADMIN_PASSWORD:crypto.randomBytes(24).toString('hex')};
 deploy(changed);
 assert.equal(await panel(first),303);
 await signIn(staff,401);
 const second=await signIn(changed);
 const renamed={...changed,ADMIN_USERNAME:'office'};
 deploy(renamed);
 assert.equal(await panel(second),303);
 await signIn(changed,401);
 const third=await signIn(renamed);
 deploy({...renamed,CF_VERSION_METADATA:{id:'v2'}});
 assert.equal(await panel(third),303);
 assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n,0);
 for(const env of [{},{ADMIN_USERNAME:'office'},{ADMIN_PASSWORD:changed.ADMIN_PASSWORD}]){
   deploy(env);
   assert.equal((await fetch(a+'/')).status,200);
   assert.equal((await fetch(a+'/admin/login')).status,503);
   assert.equal((await post(a,'/admin/login',{})).status,503);
 }
 assert.equal(db.prepare('SELECT count(*) n FROM leads').get().n,12);
});

test('catalogue has one local photograph per existing programme and a credit page',async()=>{
 const html=await (await fetch(a+'/')).text();
 assert.match(html,/seal\.svg/);
 const pictures=[...html.matchAll(/class="course-art" src="([^"?]+)/g)].map(m=>m[1]);
 assert.equal(new Set(pictures).size,20);
 for(const path of pictures)assert.equal(fs.readFileSync('./public'+path).toString('ascii',8,12),'WEBP');
 assert.equal((await fetch(a+'/photo-credits')).status,200);
});

test('photo manager rejects invalid submissions, enforces limit, persists order and deletes both sizes',async()=>{
 handle=makeApp(storage,staff);
 db.exec('DELETE FROM attempts');
 const login=await fetch(a+'/admin/login');
 const signed=await post(a,'/admin/login',{username:'teacher',password:credentials.password,csrf:value(await login.text(),'csrf')},login.headers.getSetCookie()[0].split(';')[0]);
 session=signed.headers.getSetCookie()[0].split(';')[0];
 const path='/admin/photos';
 const admin=await fetch(a+'/admin',{headers:{Cookie:session}});
 assert.match(admin.headers.get('content-security-policy'),/connect-src 'self'/);
 assert.match(await admin.text(),/id="photo-editor"/);
 const update=async(index,fields,cookie=session,bad=false)=>{
  const data=new FormData();
  for(const [key,val] of Object.entries({...fields,index,op:'save',cover:'yes',description:'Study <group>'}))data.set(key,val);
  for(const [key,file] of [['large','1.webp'],['small','1-480.webp']]){
    data.set(key,new Blob([bad?'bad':fs.readFileSync('./public/hero/'+file)],{type:'image/webp'}),key+'.webp');
  }
  return fetch(a+path,{method:'POST',body:data,headers:{cookie}});
 };
 const site=()=>JSON.parse(db.prepare("SELECT value FROM documents WHERE name='site'").get().value);
 const old=await form(path);
 assert.equal((await update('new',old,'')).status,403);
 assert.equal((await update('new',{...old,csrf:'bad'})).status,403);
 assert.equal((await update('new',old,session,true)).status,422);
 assert.equal((await update('new',old)).status,303);
 const first=site().heroImages[0];
 assert.match(first,/^\/photos\//);
 const thumb=first.replace('.webp','-480.webp');
 handle=makeApp(storage,staff);
 const html=await (await fetch(a+'/')).text();
 assert.ok(html.includes(thumb+' 480w')&&html.includes('Study &lt;group&gt;'));
 const pic=await fetch(a+thumb);
 assert.match(pic.headers.get('cache-control'),/max-age/);
 assert.deepEqual(Buffer.from(await pic.arrayBuffer()),fs.readFileSync('./public/hero/1-480.webp'));
 assert.equal((await update('new',old)).status,409);
 assert.equal((await update('0',await form(path))).status,303);
 for(const asset of [first,thumb])assert.equal((await fetch(a+asset)).status,404);
 for(let i=0;i<3;i++)assert.equal((await update('new',await form(path))).status,303);
 assert.equal(site().heroImages.length,10);
 assert.equal((await update('new',await form(path))).status,422);
 for(let i=0;i<10;i++)assert.equal((await post(a,path,{...await form(path),op:'remove',index:'0'},session)).status,303);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM photos').get().n,0);
 assert.match(await (await fetch(a+'/')).text(),/empty-gallery/);
 assert.equal((await update('new',await form(path))).status,303);
});

test('Show first promotes an existing photo without new files, including from Edit',async()=>{
 const path='/admin/photos';
 const site=()=>JSON.parse(db.prepare("SELECT value FROM documents WHERE name='site'").get().value);
 const initial=site();
 initial.heroImages=['/hero/1.webp','/hero/2.webp','/hero/3.webp'];
 db.prepare("UPDATE documents SET value=? WHERE name='site'").run(JSON.stringify(initial));
 const fields=await form(path);
 assert.equal((await post(a,path,{...fields,op:'first',index:'2'},session)).status,303);
 assert.deepEqual(site().heroImages,['/hero/3.webp','/hero/1.webp','/hero/2.webp']);
 assert.equal((await post(a,path,{...fields,op:'first',index:'2'},session)).status,409);
 assert.equal((await post(a,path,{...await form(path),op:'save',cover:'yes',index:'2',description:'Second'},session)).status,303);
 handle=makeApp(storage,staff);
 assert.match(await (await fetch(a+'/')).text(),/hero-slide is-active[^>]+ src="\/hero\/2.webp"/);
});

test('community publishing, validation, persistence and removal',async()=>{
 const path='/admin/community';
 const data={reel0:'https://www.instagram.com/reel/Example123/?igsh=abc',author0:'Test <writer>',rating0:'4',quote0:'Teaching <script> sample'};
 const publish=async fields=>post(a,path,{...await form(path),...fields},session);
 assert.equal((await publish({...data,csrf:'no'})).status,403);
 assert.equal((await publish({...data,reel0:'https://fake.example/reel/Example123/'})).status,422);
 assert.equal((await publish({...data,rating0:'7'})).status,422);
 assert.equal((await publish(data)).status,303);
 handle=makeApp(storage,staff);
 const html=await (await fetch(a+'/')).text();
 assert.ok(html.includes('https://www.instagram.com/reel/Example123/embed/'));
 assert.ok(html.includes('Test &lt;writer&gt;')&&html.includes('Teaching &lt;script&gt; sample'));
 assert.equal((await publish({})).status,303);
 assert.ok(!(await (await fetch(a+'/')).text()).includes('Example123'));
});
test('IIL defaults include six Reels and six excerpts, with no assumed ratings',()=>{
 const {community,editor}=require('../community.mjs');
 const html=community(undefined,String);
 assert.equal((html.match(/<iframe /g)||[]).length,6);
 assert.equal((html.match(/<blockquote>/g)||[]).length,6);
 assert.equal((html.match(/maps\/reviews\/data/g)||[]).length,3);
 assert.ok(!html.includes('out of 5 stars'));
 assert.ok(editor(undefined,String).includes('DfFQxJwzTeB'));
 assert.ok(!community({reels:[],reviews:[]},String).includes('DfFQxJwzTeB'));
});

test('cards keep one primary heading, full-colour photos and course actions',async()=>{
 const html=await (await fetch(a+'/')).text();
 const english=html.split('id="course-english"')[1].split('</article>')[0];
 assert.match(english,/course-art.*<h3 class="course-native">English<\/h3>.*Duration.*Mode.*Fee.*View syllabus.*Ask about English/s);
 assert.match(fs.readFileSync('./public/campus.css','utf8'),/\.card-window>\.course-art\{[^}]*opacity:1;filter:none;mask-image:none/);
});
test('Reel embeds are inert until near the viewport, and review scores reflect saved values',()=>{
 const {community}=require('../community.mjs');
 const html=community(undefined,String);
 const covers=[...html.matchAll(/src="(\/reel-covers\/\d+.webp)"/g)];
 assert.equal(covers.length,6);
 for(const [,file] of covers)assert.ok(fs.statSync('./public'+file).size>0);
 assert.equal(html.replace(/<template>.*?<\/template>/gs,'').includes('<iframe'),false);
 const score=community({reviews:[{name:'First Last',stars:5,text:'Sample'}]},String);
 assert.ok(score.includes('>FL</span>')&&score.includes('★★★★★')&&score.includes('5 out of 5 stars'));
 assert.ok(!html.includes('out of 5 stars'));
});

const homeHtml=async()=> (await fetch(a+'/')).text();
const stateDoc=name=>JSON.parse(db.prepare('SELECT value FROM documents WHERE name=?').get(name).value);
const framing='[[10,90,123,90],[50,32,200,270]]';
async function mediaSave(slot,withPhoto,fields={}){
  const path='/admin/photos';
  const data=new FormData();
  for(const [k,v] of Object.entries({...await form(path),slot,op:'save',crop:framing,...fields}))data.set(k,v);
  if(withPhoto)for(const [size,file] of [['large','1.webp'],['small','1-480.webp']]){
    data.set(size,new Blob([fs.readFileSync('./public/hero/'+file)],{type:'image/webp'}),size+'.webp');
  }
  return fetch(a+path,{method:'POST',headers:{cookie:session},body:data});
}
test('v8 public page revalidates, map is shown automatically and responsive art exists',async()=>{
  const res=await fetch(a+'/'),tag=res.headers.get('etag');
  assert.ok(tag);
  assert.equal((await fetch(a+'/',{headers:{'if-none-match':tag}})).status,304);
  const html=await res.text();
  const live=html.replace(/<template[^>]*>.*?<\/template>/gs,'');
  assert.equal((live.match(/<iframe /g)||[]).length,1);
  assert.match(live,/<footer[^>]*>.*<iframe class="footer-map"[^>]+loading="lazy"[^>]+www\.google\.com\/maps[^>]+output=embed/s);
  assert.doesNotMatch(html,/map-open|map-frame|Show Google Map/);
  for(const [,path] of html.matchAll(/srcset="(\/course-art\/[^?]+-360.webp)/g))assert.ok(fs.existsSync('./public'+path));
  assert.ok(fs.statSync('./public/seal.svg').size<15000);
});
test('v7 course positioning is persistent, validated and stale edits are blocked',async()=>{
  const path='/admin/order',before=await form(path);
  async function move(place,target,fields){
    return (await post(a,path,{...fields||await form(path),id:'japanese',place,target},session)).status;
  }
  assert.equal(await move('after','japanese'),422);
  assert.equal(await move('first','',before),303);
  assert.equal(await move('last','',before),409);
  handle=makeApp(storage,staff);
  assert.equal(stateDoc('courses')[0].id,'japanese');
  const page=await homeHtml();
  assert.ok(page.indexOf('id="course-japanese"')<page.indexOf('id="course-english"'));
  assert.equal(await move('after','english'),303);
  assert.equal(stateDoc('courses')[1].id,'japanese');
  assert.equal(await move('before','english'),303);
  assert.equal(stateDoc('courses')[0].id,'japanese');
  assert.equal(await move('last',''),303);
  assert.equal(stateDoc('courses').at(-1).id,'japanese');
});
test('v7 new course fallback, image editing and removal clean both image variants',async()=>{
  const add='/admin/courses';
  assert.equal((await post(a,add,{...await form(add),name:'Weekend'},session)).status,303);
  assert.match(await homeHtml(),/course-art\/general.webp/);
  assert.equal((await mediaSave('course-weekend',true)).status,303);
  const path=stateDoc('site').media['course-weekend'].src;
  assert.ok((await homeHtml()).includes(path));
  assert.ok((await homeHtml()).includes('data-crop="'+framing+'"'));
  assert.equal((await mediaSave('course-weekend',true)).status,303);
  for(const src of [path,path.replace('.webp','-480.webp')])assert.equal((await fetch(a+src)).status,404);
  const replacement=stateDoc('site').media['course-weekend'].src;
  const del=add+'/weekend/delete';
  assert.equal((await post(a,del,await form(del),session)).status,303);
  assert.equal((await fetch(a+replacement)).status,404);
  assert.equal((await mediaSave('course-weekend',true)).status,422);
});
test('v7 wall tint and crops, logo, watermark and reset',async()=>{
  assert.equal((await mediaSave('wall',true,{crop:'{}'})).status,422);
  assert.equal((await mediaSave('wall',true,{tint:'3'})).status,422);
  assert.equal((await mediaSave('wall',true,{tint:'55',opacity:'87'})).status,303);
  const src=stateDoc('site').media.wall.src;
  assert.match(await homeHtml(),/data-tint="55" data-opacity="87"/);
  assert.equal((await mediaSave('wall',false,{op:'reset'})).status,303);
  assert.equal((await fetch(a+src)).status,404);
  for(const key of ['logo','watermark']){
    assert.equal((await mediaSave(key,false)).status,303);
    assert.deepEqual(stateDoc('site').media[key].crop,JSON.parse(framing));
  }
});
test('v7 hero crop follows cover, Reel image disappears when the link is removed',async()=>{
  assert.equal((await mediaSave('',false,{index:'1',cover:'yes'})).status,303);
  const s=stateDoc('site');
  assert.deepEqual(s.heroCrops[s.heroImages[0]],JSON.parse(framing));
  const path='/admin/community';
  assert.equal((await post(a,path,{...await form(path),reel0:'https://www.instagram.com/reel/Sample987/'},session)).status,303);
  assert.equal((await mediaSave('reel-Sample987',true)).status,303);
  const img=stateDoc('site').media['reel-Sample987'].src;
  assert.ok((await homeHtml()).includes(img));
  assert.equal((await post(a,path,await form(path),session)).status,303);
  assert.equal((await fetch(a+img)).status,404);
});

test('v7 remaining images are inert until course expansion, editor forms include tokens',async()=>{
  const html=await homeHtml();
  assert.equal((html.replace(/<template[^>]*>.*?<\/template>/gs,'').replace(/<noscript>.*?<\/noscript>/gs,'').match(/class="course-art"/g)||[]).length,4);
  const admin=await (await fetch(a+'/admin',{headers:{cookie:session}})).text();
  assert.match(admin,/id="photo-editor"/);
  for(const [,action,formBody] of admin.matchAll(/<form[^>]+action="(\/admin[^"]+)"[^>]*>([\s\S]*?)<\/form>/g)){
    assert.ok(value(formBody,'csrf'),action);
  }
});
test('crop placement matches for admin and public code across device sizes and angles',()=>{
  const vm=require('node:vm');
  const fit=src=>fs.readFileSync('./public/'+src,'utf8').match(/function fitPhoto\([\s\S]*?\n\}/)[0];
  assert.equal(fit('site.js'),fit('app.js'));
  const apply=vm.runInNewContext('('+fit('site.js')+')');
  for(const [w,h] of [[360,180],[560,400],[320,560]])for(const angle of [0,90,180,270]){
    const img={naturalWidth:1280,naturalHeight:960,parentElement:{clientWidth:w,clientHeight:h},style:{}};
    const [x,y]=apply(img,[0,100,115,angle]);
    assert.ok(x>=0&&y>=0);
    assert.ok(Math.abs(parseFloat(img.style.left)+parseFloat(img.style.width)/2-(w+x)/2)<0.01);
    assert.ok(Math.abs(parseFloat(img.style.top)+parseFloat(img.style.height)/2-(h-y)/2)<0.01);
  }
});

test('v8 header and smaller photos keep enquiry navigation and responsive controls',async()=>{
  const html=await homeHtml(),css=fs.readFileSync('public/campus.css','utf8');
  assert.match(html,/<header class="site-head">.*?<a class="btn btn-small" href="#enquire">Free demo<\/a>/s);
  assert.match(css,/\.site-head \.btn \{background:#fff;[^}]*color:#d22020/);
  assert.match(css,/\.card-window\{[^}]+13vw,194px/);
  assert.match(css,/\.card-window\{height:clamp\(132px,40vw,183px/);
  assert.match(css,/\.course-card \.course-actions a\{[^}]*min-height:44px/);
  assert.match(html,/campus\.css\?v=20/);
  assert.match(html,/site\.js\?v=36/);
});

test('v8 default Reels have no intermediate play button, optional MP4s use a native player',()=>{
  const {community}=require('../community.mjs');
  const html=community(undefined,String,undefined,{},[]);
  assert.doesNotMatch(html,/aria-label="Play |<video/);
  assert.equal((html.match(/Open on Instagram/g)||[]).length,6);
  const withClip=community(undefined,String,undefined,{},['DfFQxJwzTeB']);
  assert.equal((withClip.match(/<video /g)||[]).length,1);
  assert.match(withClip,/<video hidden playsinline controls preload="none"[^>]*src="\/reels\/DfFQxJwzTeB.mp4"/);
  assert.match(withClip,/aria-label="Play Greetings in class"/);
});

test('v8 simulated player lifecycle mounts near viewport, accepts one native tap and stops on exit',()=>{
  const vm=require('node:vm');
  const src=fs.readFileSync('./public/site.js','utf8');
  let observe,started=0,paused=0;
  class Observer{
    constructor(callback){observe=callback;}
    observe(){}
  }
  const setup=vm.runInNewContext('('+src.slice(src.indexOf('function setupReels'),src.indexOf('setupReels(document);'))+')',{
    window:{IntersectionObserver:Observer},IntersectionObserver:Observer,setTimeout:()=>0,clearTimeout:()=>{}
  });
  function tile(local){
    const frame={classList:new Set(),remove(){this.removed=true;},addEventListener(event,fn){this[event]=fn;}};
    frame.classList.remove=frame.classList.delete;
    const nodes={'.reel-screen':{append(el){this.child=el;}},'.reel-poster':{},'.reel-foot button':{},
      template:{content:{firstElementChild:{cloneNode:()=>frame}}},
      video:local?{hidden:true,addEventListener(){},play(){started++;return Promise.resolve()},pause(){paused++;},focus(){}}:null};
    return {nodes,frame,querySelector(q){return nodes[q];}};
  }
  const a=tile(false),b=tile(true);
  setup({querySelectorAll:()=>[a,b]});
  assert.equal(a.nodes['.reel-screen'].child,undefined);
  observe([a,b].map(target=>({target,isIntersecting:true})));
  assert.equal(a.nodes['.reel-screen'].child,a.frame);
  a.frame.load();
  assert.equal(a.nodes['.reel-poster'].hidden,true);
  assert.equal(a.frame.classList.has('preparing'),false);
  b.nodes['.reel-poster'].onclick();
  assert.equal(started,1);
  assert.equal(b.nodes.video.hidden,false);
  observe([a,b].map(target=>({target,isIntersecting:false})));
  assert.equal(paused,1);
  assert.equal(a.frame.removed,true);
});

test('v9 jobs page follows course order and visibility and is linked from public navigation',async()=>{
  const home=await homeHtml();
  const page=await fetch(a+'/job-opportunities');
  assert.equal(page.status,200);
  const html=await page.text();
  assert.equal((home.match(/href="\/job-opportunities"/g)||[]).length,3);
  assert.match(html,/href="\/#enquire">Free demo/);
  assert.match(html,/IIL does not guarantee jobs/);
  const rows=[...html.matchAll(/<li class="job-row"><strong>([^<]+)<\/strong>/g)].map(m=>m[1]);
  const visible=stateDoc('courses').filter(c=>c.native&&c.native!=='Exam prep'&&c.active!==false);
  assert.equal(rows.length,16);
  assert.deepEqual(rows,visible.map(c=>c.name));
  assert.equal((html.match(/class="job-company"><a href="https:/g)||[]).length,16);
  const path='/admin/courses/german/visibility';
  for(const active of ['0','1']){
    assert.equal((await post(a,path,{...await form(path),active},session)).status,303);
    const updated=await (await fetch(a+'/job-opportunities')).text();
    assert.equal(updated.includes('<strong>German</strong>'),active==='1');
  }
});
test('v9 job editing enforces authentication, link safety, persistence and stale forms',async()=>{
  const path='/admin/jobs';
  const admin=await (await fetch(a+'/admin',{headers:{cookie:session}})).text();
  const block=admin.split('action="/admin/jobs"')[1].split('</form>')[0];
  const fields=Object.fromEntries([...block.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map(m=>[m[1],m[2]]));
  assert.equal(fields['company-japanese'],'Amazon');
  const edit={...fields,'role-japanese':'Translator <test>','company-japanese':'Example & Co','url-japanese':'https://example.test/jobs'};
  assert.equal((await post(a,path,edit)).status,403);
  assert.equal((await post(a,path,{...edit,csrf:'bad'},session)).status,403);
  assert.equal((await post(a,path,{...edit,'url-japanese':'javascript:alert(1)'},session)).status,422);
  assert.equal((await post(a,path,{...edit,'company-japanese':''},session)).status,422);
  assert.equal((await post(a,path,edit,session)).status,303);
  assert.equal((await post(a,path,fields,session)).status,409);
  handle=makeApp(storage,staff);
  const saved=await (await fetch(a+'/job-opportunities')).text();
  assert.ok(saved.includes('Translator &lt;test&gt;')&&saved.includes('Example &amp; Co'));
  const remove={...fields,...await form(path),'role-japanese':'','company-japanese':'','url-japanese':''};
  assert.equal((await post(a,path,remove,session)).status,303);
  assert.ok(!(await (await fetch(a+'/job-opportunities')).text()).includes('<strong>Japanese</strong>'));
  assert.ok((await homeHtml()).includes('id="course-japanese"'));
});
test('v9 WhatsApp is public-only, uses the configured number and disappears if unset',async()=>{
  const phone=stateDoc('site').whatsapp;
  for(const path of ['/','/job-opportunities','/syllabus/french','/photo-credits']){
    const html=await (await fetch(a+path)).text();
    assert.equal((html.match(/class="floating-chat"/g)||[]).length,1);
    assert.ok(html.includes('class="floating-chat" href="https://wa.me/'+phone+'"'));
  }
  for(const path of ['/admin','/admin/login']){
    const html=await (await fetch(a+path,{headers:{cookie:session}})).text();
    assert.ok(!html.includes('floating-chat'));
  }
  const data=stateDoc('site');
  const write=db.prepare("UPDATE documents SET value=? WHERE name='site'");
  write.run(JSON.stringify({...data,whatsapp:''}));
  try{assert.ok(!(await homeHtml()).includes('floating-chat'));}finally{write.run(JSON.stringify(data));}
});
test('v9 brand colours, directional motion and reduced-motion opt-out',()=>{
  const read=file=>fs.readFileSync('./public/'+file,'utf8');
  const css=read('styles.css')+read('campus.css');
  assert.ok(!css.includes('#99042f')&&css.includes('--red: #d22020'));
  assert.match(read('office.css'),/--red:#d22020;--red-deep:#99042f/);
  const script=read('site.js');
  const reveal=script.slice(script.indexOf('// Reveal once'),script.indexOf('})();\n\n// Each rail'));
  const vm=require('node:vm');
  let fire;
  class Observer{constructor(fn){fire=fn;}observe(){}unobserve(){}disconnect(){}}
  const moves=[];
  const elements=Array.from({length:3},()=>({matches:()=>false,animate(frames){moves.push(frames[0].transform);return {};}}));
  const context={window:{IntersectionObserver:Observer},IntersectionObserver:Observer,still:{matches:false,addEventListener(){}},compact:{matches:true},document:{querySelectorAll(sel){
    if(sel.startsWith('.choose-head'))return [elements[0]];
    if(sel.startsWith('.study-guide'))return [elements[1]];
    if(sel.startsWith('.card-window'))return [elements[2]];
    return [];
  }}};
  vm.runInNewContext(reveal,context);
  const entries=elements.map(target=>({isIntersecting:true,target,boundingClientRect:{top:100}}));
  fire(entries);
  assert.deepEqual(moves,['translate3d(-18px,5px,0)','translate3d(18px,5px,0)','translate3d(0px,16px,0)']);
  context.still.matches=true;
  fire(entries);
  assert.equal(moves.length,3);
});
test('floating WhatsApp stays fixed on scroll and hides for the mobile drawer',()=>{
  const css=fs.readFileSync('./public/campus.css','utf8');
  const js=fs.readFileSync('./public/site.js','utf8');
  assert.match(css,/\.floating-chat\{\s*position:fixed/);
  assert.match(css,/\.drawer-open \.floating-chat\{visibility:hidden\}/);
  assert.doesNotMatch(js+css,/is-obstructing/);
  assert.ok(js.includes("classList.add('drawer-open')") && js.includes("classList.remove('drawer-open')"));
});

test('privacy policy is public and linked from the footer and demo form',async()=>{
  for(const path of ['/','/job-opportunities','/syllabus/english']){
    const html=await (await fetch(a+path)).text();
    assert.match(html,/<footer[\s\S]*href="\/privacy-policy">Privacy Policy<\/a>/);
    if(path==='/')assert.match(html,/class="form-note privacy-notice"[^>]*>[\s\S]*?href="\/privacy-policy"[\s\S]*?<button class="btn btn-issue"/);
  }
  for(const path of ['/privacy-policy','/privacy-policy/']){
    const response=await fetch(a+path);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('set-cookie'),null);
    const html=await response.text();
    for(const copy of ['Privacy Policy','Cloudflare','WhatsApp','Cookies and similar technologies','Privacy enquiries','no automatic deletion schedule','care@indianinstituteoflanguages.com']){
      assert.ok(html.includes(copy),copy);
    }
    assert.match(html,/<main id="main" class="syllabus-page privacy-page">/);
    assert.doesNotMatch(html,/eleusal|Akademi Spanyol/);
  }
});
