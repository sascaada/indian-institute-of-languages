import localClips from './reel-files.json' with {type:'json'};
import defaults from './public/iil-selections.json' with {type:'json'};
function reviewLink(r){
  const source=defaults.reviews.find(item=>item.name===r.name && item.text===r.text);
  return source?.url || googleUrl;
}
const googleUrl='https://search.google.com/local/reviews?placeid=ChIJZ0dekP3lDDkRx2EAxT5En_k';
const slots=Array.from({length:6},(_,i)=>i);
function reelCode(url){
  return /^https:\/\/(?:www\.|m\.)?instagram\.com\/(?:[\w.]+\/)?reels?\/([\w-]{5,64})\/?(?:[?#].*)?$/i.exec(url)?.[1];
}
export function parseCommunity(body){
  const reels=[],reviews=[];
  for(const i of slots){
    const field=k=>String(body.get(k+i)||'').trim();
    const link=field('reel');
    if(link){
      const code=reelCode(link);
      if(!code)return 'Check Reel '+(i+1)+'. Use a direct https://www.instagram.com/reel/… link.';
      if(!reels.includes(code))reels.push(code);
    }
    const name=field('author'),text=field('quote'),stars=Number(field('rating'));
    if(name||text){
      if(!name||!text||name.length>90||text.length>1000||!Number.isInteger(stars)||stars<0||stars>5)
        return 'Enter a name and review, with an optional 1–5 rating for review '+(i+1)+'.';
      reviews.push({name,text,stars});
    }
  }
  return {reels,reviews};
}
export function editor({reels=[],reviews=[]}=defaults,esc){
  return `<section id="community" class="admin-section">
  <div class="admin-sec-head"><h2>Reels &amp; reviews</h2></div>
  <form method="post" action="/admin/community" class="admin-form">
    <h2>Instagram Reels</h2>
    <button type="button" class="btn btn-quiet" id="restore-iil" hidden>Load IIL selections</button>
    <p>Paste direct links to public Reels with embedding enabled. Clear a link to remove it.</p>
    <div class="media-fields">${slots.map(i=>`<label>Reel ${i+1}<input name="reel${i}" type="url" placeholder="https://www.instagram.com/reel/…" value="${reels[i]?'https://www.instagram.com/reel/'+esc(reels[i])+'/':''}"></label>`).join('')}</div>
    <h2>Google reviews</h2>
    <p>Copy the exact name, rating and wording from <a href="${googleUrl}" target="_blank" rel="noopener">IIL on Google</a>. Use reviews you have permission to publish. Clear both name and text to remove a review.</p>
    <div class="media-fields">${slots.map(i=>{
      const r=reviews[i]||{};
      return `<fieldset><legend>Review ${i+1}</legend><label>Reviewer<input name="author${i}" maxlength="90" value="${esc(r.name||'')}"></label>
        <label>Stars (optional)<select name="rating${i}"><option value="">No rating shown</option>${[5,4,3,2,1].map(n=>`<option ${r.stars===n?'selected':''}>${n}</option>`).join('')}</select></label>
        <label>Review<textarea name="quote${i}" rows="4" maxlength="1000">${esc(r.text||'')}</textarea></label></fieldset>`;
    }).join('')}</div>
    <button class="btn" type="submit">Save Reels and reviews</button>
  </form></section>`;
}
import {google,icon} from './campus.mjs';

export const covers=new Map([
 ['DfFQxJwzTeB',[1,'Spanish','Greetings in class']],
 ['DgpwHsqTgQI',[6,'English','First introductions']],
 ['DgC0647zP7J',[10,'German','Hallo zusammen']],
 ['DgxcG2aIC3W',[5,'Spanish','Tell me about yourself']],
 ['Dgb_G7AzpSK',[7,'English','Portmanteau words']],
 ['Df2NTTNT4cr',[11,'German','Talking about family']]
]);
const instagramIcon='<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17" cy="7" r=".6"/></svg>';

export function community({reels=[],reviews=[]}=defaults,esc,instagram,media={},clips=localClips){
  const row=(id,title,link,label,items)=>`<section class="wrap community-block" id="${id}" aria-labelledby="${id}-title">
    <div class="media-head"><h2 id="${id}-title">${title}</h2><a target="_blank" rel="noopener" href="${esc(link)}">${label}</a>
    <div class="track-arrows" hidden><button type="button" data-step="-1" aria-label="Previous ${id}">${icon('back')}</button><button type="button" data-step="1" aria-label="Next ${id}">${icon('arrow')}</button></div></div>
    ${items.length?`<div class="community-track" tabindex="0" aria-label="${title}">${items.join('')}</div>`:''}</section>`;
  return row('reels','Inside IIL',instagram||'https://www.instagram.com/iil_delhi/','Watch on Instagram',reels.map((code,i)=>{
    const entry=media["reel-"+code];
    const src='https://www.instagram.com/reel/'+encodeURIComponent(code)+'/';
    const [cover,subject,title]=covers.get(code)||[0,'IIL Delhi','Classroom Reel '+(i+1)];
    const local=clips.includes(code);
    const poster=entry?.src|| (cover?'/reel-covers/'+cover+'.webp':'');
    const image=poster?`<img width="360" height="640" loading="lazy" decoding="async" src="${poster}" ${entry?.crop?'data-crop="'+JSON.stringify(entry.crop)+'"':''} alt="">`:'';
    const label=`<span class="ig-mark">${instagramIcon}</span><span class="reel-caption"><small>${subject}</small><strong>${title}</strong></span>`;
    const playIcon='<span class="play-mark"><svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4 20 12 7 20Z"/></svg></span>';
    const embed=`<template><iframe src="${src}embed/" title="${title}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></template>`;
    const localPlayer=`<video hidden playsinline controls preload="none" aria-label="${title}" src="/reels/${encodeURIComponent(code)}.mp4"></video>
        <button type="button" class="reel-poster" aria-label="Play ${title}">${image}${label}${playIcon}</button>`;
    const placeholder=`<div class="reel-poster reel-wait">${image}<span class="reel-loading" role="status">Loading ${title}…</span></div>`;
    return `<article class="reel-tile"><div class="reel-screen">
      ${local?localPlayer:placeholder}${embed}
    </div><div class="reel-foot"><a href="${src}" target="_blank" rel="noopener">Open on Instagram ${icon('arrow')}</a><button type="button" hidden>${local?'Close':'Reload'}</button></div></article>`;
  }))+row('reviews','Google reviews',googleUrl,'View all Google reviews',reviews.map(r=>{
    const initials=r.name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase();
    return `<article class="review-tile"><div class="byline"><span class="initials" aria-hidden="true">${esc(initials)}</span><div><strong>${esc(r.name)}</strong>
    ${r.stars?`<span class="rating" role="img" aria-label="${r.stars} out of 5 stars">${'★'.repeat(r.stars)}</span>`:'<small>Google review</small>'}</div>${google}</div>
    <blockquote>“${esc(r.text)}”</blockquote><a href="${esc(reviewLink(r))}" target="_blank" rel="noopener">${reviewLink(r).includes('/reviews/data')?'Read on Google Maps':'View on Google'} ${icon('arrow')}</a></article>`;
  }));
}
