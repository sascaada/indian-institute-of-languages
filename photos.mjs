import {Buffer} from 'node:buffer';
import {randomUUID} from 'node:crypto';

const limit=10;
const descriptions=['Students and teachers together in the Okhla classroom','Class group standing in front of the whiteboard','Students gathered behind their classroom desks','Students listening to their teacher in class','A group at the institute reception','An evening gathering outdoors'];
export const slides=site=>(site.heroImages||[]).filter(src=>/^\/(?:hero\/[1-6]|photos\/[a-f0-9-]{36})\.webp$/.test(src)).slice(0,limit);
export const description=(site,src)=>site.photoDescriptions?.[src]||descriptions[Number(src.slice(6,7))-1]||'Indian Institute of Languages classroom';
export const small=src=>src.replace('.webp','-480.webp');

export function photoPanel(site,esc,tools){
  const list=slides(site);
  return `<section id="photos" class="admin-section">
    <div class="admin-sec-head"><h2>Classroom photos</h2><span>${list.length} of ${limit} photos</span></div>
    <p>The first photo appears when students open the homepage. Use landscape photos with permission to publish.</p>
    <div class="photo-grid">
    ${list.map((src,i)=>`<article class="slide-tile">
      <img src="${small(src)}" alt="${esc(description(site,src))}" loading="lazy">
      <div><strong>${i===0?'1 · Cover':'Photo '+(i+1)}</strong>
      <button type="button" data-edit-photo="${i}" data-image="${src}" data-crop='${JSON.stringify(site.heroCrops?.[src]||null)}'>Edit</button>
      ${i?`<form method="post" action="/admin/photos"><input type="hidden" name="index" value="${i}"><button type="submit" name="op" value="first">Show first</button></form>`:''}
      <form method="post" action="/admin/photos" data-confirm="Remove photo ${i+1} from the slideshow?">
        <input type="hidden" name="index" value="${i}"><button type="submit" name="op" value="remove">Remove</button>
      </form></div></article>`).join('')}
    ${list.length<limit?'<button class="new-slide" type="button" data-edit-photo="new">+ Add photo</button>':''}
    </div>
    <h3>Website images</h3>${tools}
  </section>
    <dialog id="photo-editor" aria-labelledby="photo-title">
      <form method="post" action="/admin/photos" enctype="multipart/form-data">
        <h2 id="photo-title">Add photo</h2>
        <input type="hidden" name="op" value="save"><input type="hidden" name="index">
        <input type="hidden" name="slot"><input type="hidden" name="crop">
        <div class="modes"><button type="button" data-view="0">Desktop</button><button type="button" data-view="1">Mobile</button></div>
        <section class="preview-area"><div class="crop-preview"><img alt="Crop preview" draggable="false"><span hidden>16 languages under one roof</span></div></section>
        <section class="adjust">
        <label>Zoom<input type="range" min="100" max="300" value="100" id="zoom"></label>
        <label>Horizontal<input type="range" min="0" max="100" value="50" id="pan-x"></label>
        <label>Vertical<input type="range" min="0" max="100" value="50" id="pan-y"></label>
        <div><button type="button" id="rotate">Rotate 90°</button> <button type="button" id="reset-view">Reset crop</button></div>
        </section>
        <section id="wall-options" hidden><label>Red overlay<input type="range" name="tint" min="35" max="95" value="65"></label>
        <label>Photo opacity<input type="range" name="opacity" min="0" max="100" value="100"></label></section>
        <label>Choose photo<input type="file" accept="image/jpeg,image/png,image/webp" id="photo-pick"></label>
        <label>Image description<input name="description" maxlength="160" placeholder="Students practising French in Okhla"></label>
        <label><input type="checkbox" name="cover" value="yes"> Show first</label>
        <p role="status">Photos are compressed before upload.</p>
        <div><button type="button" class="btn btn-quiet">Cancel</button><button class="btn" type="submit">Save photo</button></div>
      </form>
    </dialog>`;
}

// Accept only a single still canvas-encoded WebP frame, without metadata.
function dimensions(data){
  if(data.length<30||data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP'||
    data.readUInt32LE(4)+8!==data.length||20+data.readUInt32LE(16)+(data[16]&1)!==data.length)return null;
  const codec=data.toString('ascii',12,16);
  if(codec==='VP8 '&&data.readUIntLE(23,3)===0x2a019d)
    return [data.readUInt16LE(26)&16383,data.readUInt16LE(28)&16383];
  if(codec==='VP8L'&&data[20]===47){
    const dims=data.readUInt32LE(21);
    return [(dims&16383)+1,((dims>>>14)&16383)+1];
  }
}
export async function readPhoto(req){
  let total=0;
  const chunks=[];
  for await(const chunk of req.stream){
    total+=chunk.length;
    if(total>450*1024)throw Object.assign(new Error(),{status:413});
    chunks.push(chunk);
  }
  const fields=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':req.headers['content-type']}}).formData();
  const params=new URLSearchParams();
  for(const key of ['op','index','cover','description','csrf','version','slot','crop','tint','opacity'])params.set(key,String(fields.get(key)||''));
  let files=null;
  if(fields.has('large')||fields.has('small')){
    files=[];
    for(const [key,bytes,max] of [['large',320*1024,1280],['small',96*1024,480]]){
      const file=fields.get(key);
      if(file?.type!=='image/webp'||file.size>bytes)throw new Error();
      const data=await file.arrayBuffer();
      const size=dimensions(Buffer.from(data));
      if(!size||size.some(n=>!n||n>max))throw new Error();
      files.push(data);
    }
  }
  return {params,files};
}

export function updatePhotos(db,site,body,files){
  const list=slides(site), index=body.get('index'), adding=index==='new', i=adding?list.length:Number(index);
  const op=body.get('op');
  if(adding && list.length>=limit)return 'The slideshow already has 10 photos.';
  if(!adding&&(!/^[0-9]$/.test(index||'')||!list[i]))return 'Select an existing photo.';
  if(op==='first'&&!adding){
    list.unshift(...list.splice(i,1));
    site.heroImages=list;
    return;
  }
  if(!['save','remove'].includes(op)||adding&&(!files||op!=='save'))return 'Choose a photo to add.';
  const old=list[i];
  const labels=site.photoDescriptions||{};
  const label=(body.get('description')||'').trim().slice(0,160);
  if(old&&(op==='remove'||files)){
    db.prepare('DELETE FROM photos WHERE path IN (?,?)').run(old,small(old));
    delete labels[old];
  }
  if(op==='remove')list.splice(i,1);
  else{
    if(files){
      const path='/photos/'+randomUUID()+'.webp';
      db.prepare('INSERT INTO photos VALUES (?,?),(?,?)').run(path,files[0],small(path),files[1]);
      list[i]=path;
    }
    labels[list[i]]=label||'Indian Institute of Languages classroom';
    if(body.get('cover')==='yes')list.unshift(...list.splice(i,1));
  }
  site.heroImages=list;
  site.photoDescriptions=labels;
}
