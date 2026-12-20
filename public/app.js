'use strict';

document.addEventListener('submit', (event) => {
  const message = event.target.getAttribute('data-confirm');
  if (message && !window.confirm(message)) event.preventDefault();
});

// Module order is the submitted order. Only Save syllabus publishes it.
document.querySelectorAll('.syllabus-editor').forEach(editor=>{
  const form=editor.querySelector('form');
  const list=form.querySelector('[data-levels]');
  const add=form.querySelector('[data-add-level]');
  const preview=form.querySelector('[data-preview]');
  const dialog=form.querySelector('dialog');
  const count=editor.querySelector('[data-module-count]');
  const refresh=()=>{
    const total=list.children.length;
    count.textContent=total+' module'+(total===1?'':'s');
    [...list.children].forEach((row,i)=>{
      row.querySelector('legend').textContent='Module '+(i+1);
      row.querySelector('[data-move="-1"]').disabled=i===0;
      row.querySelector('[data-move="1"]').disabled=i===total-1;
    });
  };
  function changed(){
    refresh();
    list.dispatchEvent(new CustomEvent('draft',{bubbles:true}));
  }
  refresh();
  add.onclick=()=>{
    list.append(form.querySelector('template').content.cloneNode(true));
    changed();
    list.lastElementChild.querySelector('input').focus();
  };
  list.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button) return;
    const row=button.closest('fieldset');
    if(button.hasAttribute('data-remove-level')){
      if((row.querySelector('input').value || row.querySelector('textarea').value) &&
          !confirm('Remove this module from your draft? Save the syllabus to publish the change.')) return;
      const next=row.nextElementSibling || row.previousElementSibling;
      row.remove();
      changed();
      (next?.querySelector('input') || add).focus();
    } else if(button.dataset.move){
      const up=button.dataset.move==='-1';
      const other=up?row.previousElementSibling:row.nextElementSibling;
      if(!other) return;
      if(up) other.before(row); else other.after(row);
      changed();
      (button.disabled ? row.querySelector('input') : button).focus({preventScroll:true});
      row.scrollIntoView({block:'nearest'});
    }
  });
  form.addEventListener('submit',event=>{
    if(!list.children.length && !confirm('Saving an empty syllabus will remove the syllabus link for students. Continue?')) event.preventDefault();
  });
  preview.hidden=!dialog.showModal;
  preview.onclick=()=>{
    const body=dialog.querySelector('div');
    body.replaceChildren();
    for(const row of list.children){
      const title=document.createElement('h4');
      const topic=document.createElement('p');
      title.textContent=row.querySelector('input').value.trim() || 'Untitled module';
      topic.textContent=row.querySelector('textarea').value.trim() || 'No topics yet';
      body.append(title,topic);
    }
    if(!body.childElementCount) body.textContent='No modules yet. Add a level to get started.';
    dialog.showModal();
  };
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
});

document.querySelectorAll('.pdf-editor input[type=file]').forEach(input=>{
  input.onchange=()=>{
    const file=input.files[0];
    input.setCustomValidity(!file?'':file.size>5*1024*1024?'Choose a PDF of 5 MB or less.':
      !file.size || !/\.pdf$/i.test(file.name)?'Choose a PDF file.':'');
    if(!input.validity.valid) input.reportValidity();
  };
});

const office = document.querySelector('.admin-main');
if (office) {
  const menu = document.getElementById('office-menu');
  const nav = document.getElementById('office-nav');
  const small = matchMedia('(max-width: 900px)');
  const panels = [...office.querySelectorAll('.admin-section')];
  const notice = office.querySelector('.flash');
  const pageURL = new URL(location.href);
  pageURL.searchParams.delete('saved');
  history.replaceState(null,'',pageURL);
  if (notice) {
    window.addEventListener('hashchange',()=>notice.remove(),{once:true});
  }
  // A course, its visibility, and its syllabus save independently.
  const drafts = new Set();
  office.addEventListener('draft',event=>drafts.add(event.target.closest('form')));
  office.addEventListener('input',event=>{
    if(event.target.form && !event.target.closest('#photo-editor')) drafts.add(event.target.form);
  });
  document.addEventListener('submit',event=>{
    if (event.defaultPrevented) return;
    if ([...drafts].some(form=>form !== event.target) &&
        !confirm('You have unsaved changes in another form. Discard them and continue?')) {
      event.preventDefault();
    }
  });

  function setMenu(open) {
    menu.hidden = !small.matches;
    nav.hidden = small.matches && !open;
    menu.setAttribute('aria-expanded', String(open));
    menu.textContent = open ? 'Close' : 'Menu';
  }
  menu.onclick = () => setMenu(nav.hidden);
  small.addEventListener('change',()=>setMenu(false));
  document.addEventListener('keydown', event=>{
    if (event.key==='Escape' && small.matches && !nav.hidden) {
      setMenu(false);
      menu.focus();
    }
  });
  nav.addEventListener('click', event=>{
    if(event.target.closest('a')) setMenu(false);
  });

  const filters = new Map();
  office.querySelectorAll('.filters').forEach(bar=>{
    const section = bar.closest('section');
    const course = section.id==='courses';
    const search = bar.querySelector('input'), select = bar.querySelector('select');
    const total = section.querySelector('.admin-sec-head span');
    const initial = total.textContent;
    const rows = [...section.querySelectorAll(course ? '.course-list > details' : 'tbody tr')];
    const apply = () => {
      const q = search.value.trim().toLowerCase();
      let shown=0;
      rows.forEach(row=>{
        const text = course ? row.querySelector('summary').textContent+' '+row.querySelector('[name=native]').value :
          [...row.cells].slice(0,-1).map(cell=>cell.textContent).join(' ');
        const status = row.querySelector('.status').textContent;
        row.hidden = !!((select.value && select.value!==status) || !text.toLowerCase().includes(q));
        if (!row.hidden) shown++;
      });
      total.textContent = q || select.value ? shown+' of '+rows.length : initial;
      section.querySelector('.no-match').hidden = shown!==0;
      section.querySelector(course?'.course-list':'.table-wrap').hidden = shown===0;
    };
    filters.set(section.id,(q='',state='')=>{ search.value=q;select.value=state;apply(); });
    bar.hidden=false;
    bar.querySelector('button').onclick=()=>{ filters.get(section.id)(); search.focus(); };
    search.oninput=select.onchange=apply;
  });
  office.addEventListener('click',e=>{
    const link=e.target.closest('a[data-stat],a[data-reference]');
    if(link) filters.get(link.hash.slice(1))?.(link.dataset.reference,link.dataset.stat==='All'?'':link.dataset.stat);
  });
  function switchPanel(){
    const target = document.getElementById(location.hash.slice(1));
    const panel = target?.closest('.admin-section') || panels[0];
    panels.forEach(el=>el.hidden=el!==panel);
    nav.querySelectorAll('a').forEach(link=>{
      if(link.hash==='#'+panel.id) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    });
    setMenu(false);
    const course = target?.closest('.course-edit');
    if (course) {
      filters.get('courses')?.();
      course.open=true;
      target.open=true;
      if (notice?.isConnected) target.querySelector('summary').after(notice);
    }
    requestAnimationFrame(()=>{
      const section = target;
      const focus = section?.matches('details') ? section.querySelector('summary') : panel.querySelector('h1,h2');
      focus.tabIndex = focus.matches('summary') ? 0 : -1;
      focus.focus({preventScroll:true});
      if (section?.matches('details')) section.scrollIntoView({block:'start',behavior:'instant'});
      else window.scrollTo({top:0,behavior:'instant'});
    });
  }
  window.addEventListener('hashchange',switchPanel);
  switchPanel();
}

// Only send resized still WebPs to the server. The original stays on the device.
const photoDialog=document.querySelector('#photo-editor');
if(photoDialog){
  const form=photoDialog.querySelector('form'),pick=form.querySelector('#photo-pick');
  const preview=form.querySelector('.crop-preview'),img=preview.querySelector('img');
  const wall=form.querySelector('#wall-options'),legend=preview.querySelector('span');
  const status=form.querySelector('[role=status]'),save=form.querySelector('[type=submit]'),cancel=form.querySelector('.btn-quiet');
  const f=form.elements,views=[...form.querySelectorAll('[data-view]')];
  const axes=['pan-x','pan-y','zoom'].map(id=>document.getElementById(id));
  const fresh=()=>[[50,50,100,0],[50,50,100,0]];
  let crops,view,kind,source,mobileSource,upload,revision=0,blobUrl,drag,locked=false;
  const report=t=>status.textContent=t;
  const ratios={course:[3.45,2.28],hero:[1.37,1.61],wall:[1.2,.95],logo:[1,1],watermark:[1,1],reel:[9/16,9/16]};
  function paint(){
    if(!photoDialog.open)return;
    const r=ratios[kind][view];
    preview.style.aspectRatio=String(r);
    preview.style.width='min(100%, '+Math.round(Math.min(view?325:620,r*300))+'px)';
    preview.style.borderRadius=kind==='logo'?'50%':kind==='hero'?'6% 13% 6% 13%':'10px';
    legend.hidden=wall.hidden=kind!=='wall';
    preview.style.background=kind==='wall'?'#d22020':'#f5f1ed';
    img.style.opacity=kind==='wall'?Number(f.opacity.value)/100:1;
    preview.style.setProperty('--veil',kind==='wall'?Number(f.tint.value)/100:0);
    views.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===view)));
    axes.forEach((el,i)=>el.value=crops[view][i]);
    f.crop.value=JSON.stringify(crops);
    const url=blobUrl||(view&&mobileSource)||source;
    if(!url){img.hidden=true;save.disabled=true;return;}
    if(img.getAttribute('src')!==url){img.hidden=false;save.disabled=true;img.src=url;}
    if(img.complete&&img.naturalWidth){fitPhoto(img,crops[view]);save.disabled=locked;}
  }
  img.onload=paint;
  img.onerror=()=>{save.disabled=true;report('Cannot display this photo. Choose a replacement.');};
  if('ResizeObserver' in window)new ResizeObserver(paint).observe(preview);
  window.addEventListener('resize',paint);
  views.forEach((b,i)=>b.onclick=()=>{view=i;paint();});
  axes.forEach((el,i)=>el.oninput=()=>{crops[view][i]=Number(el.value);paint();});
  form.querySelector('#rotate').onclick=()=>{crops[view][3]=(crops[view][3]+90)%360;paint();};
  form.querySelector('#reset-view').onclick=()=>{crops[view]=fresh()[0];paint();};
  f.tint.oninput=f.opacity.oninput=paint;
  preview.onpointerdown=e=>{
    const extra=fitPhoto(img,crops[view]);
    if(!extra)return;
    preview.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,extra,start:[...crops[view]]};
  };
  preview.onpointermove=e=>{
    if(!drag||!preview.hasPointerCapture(e.pointerId))return;
    [e.clientX-drag.x,e.clientY-drag.y].forEach((delta,i)=>{
      if(drag.extra[i]>1)crops[view][i]=Math.max(0,Math.min(100,Math.round(drag.start[i]-100*delta/drag.extra[i])));
    });
    paint();
  };
  preview.onlostpointercapture=()=>drag=null;
  function release(){
    if(blobUrl)URL.revokeObjectURL(blobUrl);
    blobUrl=null;upload=null;img.removeAttribute('src');img.hidden=true;
  }
  document.querySelectorAll('[data-edit-photo],[data-slot]').forEach(button=>button.onclick=()=>{
    form.reset();release();
    const d=button.dataset;
    kind=d.slot?.split('-')[0]||'hero';
    f.slot.value=d.slot||'';f.index.value=d.editPhoto||'';
    f.cover.checked=f.cover.disabled=d.editPhoto==='0';
    f.description.value=button.closest('.slide-tile')?.querySelector('img')?.alt||'';
    f.cover.closest('label').hidden=f.description.closest('label').hidden=kind!=='hero';
    f.tint.value=d.tint||65;f.opacity.value=d.opacity||100;
    source=d.image;mobileSource=d.mobile;
    crops=JSON.parse(d.crop||'null')||fresh();
    view=Number(matchMedia('(max-width:760px)').matches);
    photoDialog.querySelector('h2').textContent=d.label||(source?'Edit classroom photo':'Add classroom photo');
    report('Drag to position the photo. Desktop and mobile crops save together. Preview proportions vary by screen.');
    photoDialog.showModal();photoDialog.scrollTop=0;paint();
  });
  cancel.onclick=()=>photoDialog.close();
  photoDialog.onclose=()=>{revision++;release();form.reset();};
  photoDialog.oncancel=e=>{if(locked)e.preventDefault();};
  async function compress(image,width,budget){
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,width/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for(const q of [.85,.76,.64,.5,.35]){
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',q));
      if(blob?.type!=='image/webp') throw Error('Open the admin page in Chrome or Edge to convert photos to WebP.');
      if(blob.size<=budget)return blob;
    }
    throw Error('Please try a smaller photo.');
  }
  pick.onchange=async()=>{
    const file=pick.files[0];
    if(!file)return;
    const id=++revision;
    locked=save.disabled=true;
    report('Preparing WebP photos…');
    let bitmap;
    try{
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>25*1024*1024)throw Error('Choose a JPEG, PNG or WebP up to 25 MB.');
      bitmap=await createImageBitmap(file);
      const large=await compress(bitmap,1280,200*1024),small=await compress(bitmap,480,75*1024);
      if(id!==revision)return;
      release();upload={large,small};blobUrl=URL.createObjectURL(large);crops=fresh();
      report('Desktop '+Math.ceil(large.size/1024)+' KB · Mobile '+Math.ceil(small.size/1024)+' KB. Adjust both views before saving.');
    }catch(e){if(id===revision)report('Photo unavailable. '+e.message);}
    finally{bitmap?.close();if(id===revision){locked=false;paint();}}
  };
  document.addEventListener('submit',async e=>{
    if(e.target!==form||e.defaultPrevented)return;
    e.preventDefault();
    if(locked||save.disabled)return;
    const data=new FormData(form);
    if(upload)for(const [size,file] of Object.entries(upload))data.set(size,file,size+'.webp');
    locked=save.disabled=pick.disabled=cancel.disabled=true;
    report('Saving…');
    try{
      const response=await fetch(form.action,{method:'POST',body:data});
      if(response.redirected&&response.ok&&new URL(response.url).searchParams.get('saved')==='photos'){
        const key=data.get('slot');
        location.assign('/admin?saved=photos#'+(key.startsWith('course-')?'edit-'+key.slice(7):'photos'));return;
      }
      report(response.status===409?'Photos or courses changed. Refresh before editing.':response.status===403?'Sign in again to save.':'Could not save. Check the image and try again.');
    }catch{report('Check your connection and try again.');}
    locked=save.disabled=pick.disabled=cancel.disabled=false;
  });
}
for(const form of document.querySelectorAll('.position-form')){
  const fields=form.elements;
  fields.place.onchange=()=>fields.target.closest('label').hidden=['first','last'].includes(fields.place.value);
  const row=form.closest('.course-edit'),handle=row.querySelector('summary');
  handle.draggable=true;
  handle.title='Drag to move or open to choose another position';
  handle.ondragstart=e=>{e.dataTransfer.setData('text/x-iil',fields.id.value);e.dataTransfer.effectAllowed='move';};
  handle.ondragover=e=>{
    if(!e.dataTransfer.types.includes('text/x-iil'))return;
    e.preventDefault();
    handle.dataset.drop=e.clientY<handle.getBoundingClientRect().top+handle.offsetHeight/2?'before':'after';
  };
  handle.ondragleave=()=>delete handle.dataset.drop;
  handle.ondrop=e=>{
    e.preventDefault();
    const moving=[...document.querySelectorAll('.position-form')].find(a=>a.elements.id.value===e.dataTransfer.getData('text/x-iil'));
    const where=handle.dataset.drop;
    delete handle.dataset.drop;
    if(!moving||moving===form||!where)return;
    moving.elements.place.value=where;
    moving.elements.target.value=fields.id.value;
    moving.elements.place.onchange();
    moving.requestSubmit();
  };
}
const restoreIil=document.getElementById('restore-iil');
if(restoreIil){
  restoreIil.hidden=false;
  restoreIil.onclick=async()=>{
    if(!confirm('Replace the Reels and reviews in this form with the six IIL selections? You can review them before saving.'))return;
    try{
      const response=await fetch('/iil-selections.json');
      if(!response.ok)throw Error();
      const {reels,reviews}=await response.json();
      const fields=restoreIil.form.elements;
      for(let i=0;i<6;i++){
        fields['reel'+i].value='https://www.instagram.com/reel/'+reels[i]+'/';
        fields['author'+i].value=reviews[i].name;
        fields['quote'+i].value=reviews[i].text;
        fields['rating'+i].value='';
      }
      restoreIil.form.dispatchEvent(new Event('draft',{bubbles:true}));
      restoreIil.textContent='Loaded · Review and save below';
    }catch{restoreIil.textContent='Could not load selections. Try again';}
  };
}

// Match preview and published crops. Percentages position the excess after rotation.
function fitPhoto(img,settings) {
  const frame=img.parentElement;
  const w=frame.clientWidth,h=frame.clientHeight;
  if(!w||!h||!img.naturalWidth)return;
  const [x,y,z,angle]=settings;
  const swap=angle%180!==0;
  const a=img.naturalWidth,b=img.naturalHeight;
  const scale=Math.max(w/(swap?b:a),h/(swap?a:b))*z/100;
  const width=a*scale,height=b*scale;
  const rw=swap?height:width,rh=swap?width:height;
  Object.assign(img.style,{position:'absolute',inset:'auto',maxHeight:'none',maxWidth:'none',
    width:width+'px',height:height+'px',left:((w-rw)*x/100+(rw-width)/2)+'px',
    top:((h-rh)*y/100+(rh-height)/2)+'px',transformOrigin:'center',transform:'rotate('+angle+'deg)'});
  return [rw-w,rh-h];
}
