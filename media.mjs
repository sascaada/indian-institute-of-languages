import {randomUUID} from 'node:crypto';
import {small,slides} from './photos.mjs';
import defaults from './public/iil-selections.json' with {type:'json'};
import {covers} from './community.mjs';

export function slots(site,courses) {
  const list=new Map([
    ['wall',{title:'Languages under one roof',src:'/classroom-wide.webp',mobile:'/classroom-tall.webp'}],
    ['logo',{title:'Website logo',src:'/seal.svg?v=7'}],
    ['watermark',{title:'Hero watermark',src:'/iil-watermark.webp?v=7'}]
  ]);
  for(const c of courses){
    list.set('course-'+c.id,{title:c.name,width:!art.has(c.id)?1180:c.id==='english'?612:500,src:'/course-art/'+(art.has(c.id)?c.id:'general')+'.webp?v=7'});
  }
  for(const code of (site.community||defaults).reels){
    const [cover,,title]=covers.get(code)||[];
    list.set('reel-'+code,{title:title||'Reel '+code,src:cover?'/reel-covers/'+cover+'.webp':''});
  }
  return list;
}
import initial from './data/courses.json' with {type:'json'};
const art=new Set(initial.map(c=>c.id));
export function clean(db,site,key){
  const old=site.media?.[key]?.src;
  if(old)db.prepare('DELETE FROM photos WHERE path IN (?,?)').run(old,small(old));
  if(site.media)delete site.media[key];
}
export function parseCrop(body){
  const crop=JSON.parse(body.get('crop')||'[[50,50,100,0],[50,50,100,0]]');
  if(!Array.isArray(crop)||crop.length!==2||!crop.every(a=>Array.isArray(a)&&a.length===4&&a.every(Number.isInteger)&&a[0]>=0&&a[0]<=100&&a[1]>=0&&a[1]<=100&&a[2]>=100&&a[2]<=300&&[0,90,180,270].includes(a[3])))throw Error();
  return crop;
}
export function saveMedia(db,site,courses,body,files){
  const key=body.get('slot'),base=slots(site,courses).get(key);
  if(!base)return 'Unknown image.';
  const old=site.media?.[key]||{};
  if(body.get('op')==='reset'){clean(db,site,key);return;}
  if(body.get('op')!=='save'||(!files&&!old.src&&!base.src))return 'Choose a photo.';
  const entry={};
  try{entry.crop=parseCrop(body)}catch{return 'Invalid crop.'}
  if(key==='wall'){
    entry.tint=Number(body.get('tint')||65);
    entry.opacity=Number(body.get('opacity')||100);
    if(!Number.isInteger(entry.tint)||entry.tint<35||entry.tint>95||!Number.isInteger(entry.opacity)||entry.opacity<0||entry.opacity>100)return 'Invalid opacity.';
  }
  if(files){
    clean(db,site,key);
    entry.src='/photos/'+randomUUID()+'.webp';
    db.prepare('INSERT INTO photos VALUES (?,?),(?,?)').run(entry.src,files[0],small(entry.src),files[1]);
  }else if(old.src)entry.src=old.src;
  (site.media??={})[key]=entry;
}
export function cropAttr(crop){
  return crop?' data-crop="'+JSON.stringify(crop)+'"':'';
}
export function imageTools(site,key,base,esc){
  const entry=site.media?.[key],src=entry?.src||base.src;
  return `<div class="image-tool">
    ${src?`<img src="${esc(entry?.src?small(src):src)}" loading="lazy" alt="">`:''}
    <button type="button" class="btn btn-small btn-outline" data-slot="${esc(key)}" data-label="${esc(base.title)}" data-image="${esc(src)}" data-mobile="${esc(entry?.src?'':base.mobile||'')}" data-tint="${entry?.tint??65}" data-opacity="${entry?.opacity??100}"${cropAttr(entry?.crop)}>Edit ${esc(base.title)} image</button>
    ${entry?`<form method="post" action="/admin/photos" data-confirm="Restore the default image and remove your edits?"><input type="hidden" name="slot" value="${esc(key)}"><button class="btn btn-small btn-quiet" name="op" value="reset">Restore default</button></form>`:''}
  </div>`;
}
export function positionForm(c,courses,esc){
  if(courses.length<2)return '';
  return `<form method="post" action="/admin/order" class="position-form">
    <input type="hidden" name="id" value="${esc(c.id)}">
    <label>Move course<select name="place"><option value="before">Before</option><option value="after">After</option><option value="first">To first position</option><option value="last">To last position</option></select></label>
    <label>Other course<select name="target">${courses.filter(a=>a!==c).map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
    <button class="btn btn-small">Move</button></form>`;
}
