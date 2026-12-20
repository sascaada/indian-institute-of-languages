(() => {
  const root = document.documentElement;
  root.classList.add('js');

  const chat = document.getElementById('open-demo-chat');
  if (chat && location.hash === '#open-whatsapp') {
    history.replaceState(null, '', location.pathname + location.search);
    if (window.matchMedia('(pointer: coarse)').matches) location.assign(chat.href);
  }

  const menuButton = document.querySelector('.menu-toggle');
  const drawer = document.getElementById('mobile-menu');
  if (menuButton && drawer && typeof drawer.showModal === 'function') {
    const mobile = window.matchMedia('(max-width: 760px)');
    document.documentElement.classList.add('has-mobile-menu');
    menuButton.addEventListener('click', () => {
      drawer.showModal();
      menuButton.setAttribute('aria-expanded', 'true');
      document.documentElement.classList.add('drawer-open');
    });
    drawer.addEventListener('close', () => {
      menuButton.setAttribute('aria-expanded', 'false');
      document.documentElement.classList.remove('drawer-open');
    });
    drawer.addEventListener('click', (event) => {
      if (event.target.closest('button, a')) {
        drawer.close();
      } else if (event.target === drawer) {
        const bounds = drawer.getBoundingClientRect();
        if (event.clientX > bounds.right || event.clientY > bounds.bottom) drawer.close();
      }
    });
    let startTouch;
    drawer.addEventListener('touchstart', event => { startTouch = event.touches[0]; }, {passive:true});
    drawer.addEventListener('touchend', event => {
      const end = event.changedTouches[0];
      if (startTouch && startTouch.clientX - end.clientX > 75 && Math.abs(end.clientY - startTouch.clientY) < 35) drawer.close();
      startTouch = null;
    }, {passive:true});
    mobile.addEventListener('change', () => {
      if (!mobile.matches && drawer.open) drawer.close();
    });
  }

  const compact = matchMedia('(max-width:760px), (pointer:coarse)');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const slides = Array.from(document.querySelectorAll('.hero-slide'));
  const controls = document.querySelector('.photo-controls');
  if (controls && slides.length > 1) {
    const gallery = controls.closest('.gallery');
    // Accessible when tabbing through the gallery, without covering any photo.
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'gallery-key';
    gallery.prepend(play);
    let current = 0, timer, visible = true, paused = still.matches;
    controls.hidden = false;

    function load(photo) {
      if (!photo.hasAttribute('src') && photo.dataset.src) {
        if (photo.dataset.srcset) photo.srcset = photo.dataset.srcset;
        photo.src = photo.dataset.src;
      }
    }
    function schedule() {
      clearTimeout(timer);
      const label = paused ? 'Play slideshow' : 'Pause slideshow';
      play.textContent = label;
      slides[0].parentElement.setAttribute('aria-live',paused ? 'polite' : 'off');
      if (paused || !visible || document.hidden) return;
      timer = setTimeout(() => change(1), 4000);
    }
    let requested = 0;
    function change(step) {
      const target = (requested + step + slides.length) % slides.length;
      requested = target;
      const photo = slides[target];
      load(photo);
      function show() {
        if (target !== requested) return;
        if (!photo.naturalWidth) { requested = current; return; }
        slides[current].classList.remove('is-active');
        slides[current].setAttribute('aria-hidden','true');
        current = target;
        photo.classList.add('is-active');
        photo.setAttribute('aria-hidden','false');
        if (!photo.dataset.crop && !compact.matches && !still.matches && photo.animate) {
          photo.animate([{transform:'scale(1.07) translateX(' + (step * 3) + '%)'},{transform:'none'}],
            {duration:780,easing:'cubic-bezier(.21,.76,.26,1)'});
        }
      }
      if (photo.complete) show();
      else photo.addEventListener('load',show,{once:true});
      schedule();
    }
    controls.addEventListener('click', event => {
      const step = event.target.closest('button')?.dataset.slide;
      if (step) change(Number(step));
    });
    play.addEventListener('click', () => { paused = !paused; schedule(); });
    still.addEventListener('change', () => { paused = still.matches; schedule(); });
    document.addEventListener('visibilitychange',schedule);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        schedule();
      }).observe(gallery);
    }
    schedule();
  }

  const frame = document.querySelector('.class-photo');
  if (frame && controls) {
    let origin;
    frame.addEventListener('touchstart', e => {origin = e.touches.length === 1 ? e.touches[0] : null;}, {passive:true});
    frame.addEventListener('touchend', e => {
      if (!origin) return;
      const dx = e.changedTouches[0].clientX - origin.clientX;
      const dy = e.changedTouches[0].clientY - origin.clientY;
      origin = null;
      if (Math.abs(dx) > 48 && Math.abs(dx) > 1.6 * Math.abs(dy)) {
        controls.querySelector(dx < 0 ? '[data-slide="1"]' : '[data-slide="-1"]').click();
      }
    }, {passive:true});
  }

  // Keep typed details and the current gallery slide when choosing a course.
  const enquiry = document.getElementById('enquire');
  const subject = document.getElementById('f-course');
  if (enquiry && subject) {
    document.addEventListener('click', event => {
      const link = event.target.closest('a[href*="?course="][href$="#enquire"]');
      if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
      const target = new URL(link.href);
      const choice = target.searchParams.get('course');
      if (target.origin !== location.origin || !Array.from(subject.options).some(o => o.value === choice)) return;
      event.preventDefault();
      subject.value = choice;
      if (location.href !== target.href) history.pushState(null, '', target.href);
      const heading = enquiry.querySelector('h2');
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
      enquiry.scrollIntoView({behavior: still.matches ? 'instant' : 'smooth'});
    });
    window.addEventListener('popstate', () => {
      const choice = new URL(location.href).searchParams.get('course');
      if (choice && Array.from(subject.options).some(o => o.value === choice)) subject.value = choice;
    });
  }

  // Course search: filters the cards already rendered by the server.
  const search = document.getElementById('course-search');
  const cards = Array.from(document.querySelectorAll('.course-card'));
  const count = document.getElementById('course-count');
  const empty = document.getElementById('course-empty');
  if (search && cards.length) {
    const grid = document.querySelector('.course-grid');
    const desktop = window.matchMedia('(min-width: 761px)');
    // A sticky row owns both cards, including when search changes their order in the grid.
    const groupCourses = () => {
      cards.forEach(el => {el.style.removeProperty('scale'); el.style.removeProperty('filter');});
      grid.classList.toggle('paired', desktop.matches);
      if (!desktop.matches) {
        if (grid.querySelector('.course-pair')) grid.replaceChildren(...cards);
        return;
      }
      const layout = document.createDocumentFragment();
      const visible = cards.filter((card) => !card.hidden);
      for (let i = 0; i < visible.length; i += 2) {
        const row = document.createElement('div');
        row.className = 'course-pair';
        row.append(...visible.slice(i, i + 2));
        layout.append(row);
      }
      layout.append(...cards.filter((card) => card.hidden));
      grid.replaceChildren(layout);
    };
    const previewSize = () => desktop.matches ? 6 : 4;
    const returnCard = cards.find((card) => '#' + card.id === location.hash);
    let expanded = Boolean(returnCard && cards.indexOf(returnCard) >= previewSize());
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn btn-outline course-toggle';
    toggle.setAttribute('aria-controls', grid.id);
    grid.after(toggle);
    const strip = document.querySelector('.language-strip');
    const choices = strip ? [...strip.querySelectorAll('.language-choice')] : [];
    let picked;
    if (strip) {
      const arrows = document.querySelector('.browse-controls');
      const [prev,next] = arrows.querySelectorAll('button');
      const edges = () => {
        const space = strip.scrollWidth - strip.clientWidth;
        const left = strip.scrollLeft;
        if (arrows.hidden !== (space < 2)) arrows.hidden = space < 2;
        if (prev.disabled !== (left < 2)) prev.disabled = left < 2;
        if (next.disabled !== (left >= space-2)) next.disabled = left >= space-2;
      };
      arrows.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const stride = choices[1] ? choices[1].offsetLeft - choices[0].offsetLeft : strip.clientWidth;
        strip.scrollBy({left:Number(button.dataset.shift)*stride*Math.max(1,Math.floor((strip.clientWidth+8)/stride)-1),behavior:still.matches?'instant':'smooth'});
      });
      strip.addEventListener('scroll',edges,{passive:true});
      window.addEventListener('resize',edges);
      if ('ResizeObserver' in window) new ResizeObserver(edges).observe(strip);
      window.addEventListener('load', edges, {once:true});
      edges();
      choices.forEach(link => link.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        const card=document.getElementById(link.hash.slice(1));
        if (!card) return;
        event.preventDefault();
        picked = link;
        search.value = link.querySelector('span').textContent;
        update();
        search.closest('section').scrollIntoView({behavior: still.matches?'instant':'smooth'});
        card.tabIndex=-1;
        card.focus({preventScroll:true});
      }));
    }
    const update = () => {
      const limit = previewSize();
      choices.forEach(link => {
        if (link === picked) link.setAttribute('aria-current','true');
        else link.removeAttribute('aria-current');
      });
      const query = search.value.trim().toLowerCase();
      let shown = 0;
      cards.forEach((card, index) => {
        const match = picked ? picked.hash === '#' + card.id : (!query || card.textContent.toLowerCase().includes(query));
        card.hidden = !match || (!query && !expanded && index >= limit);
        if (!card.hidden) {
          shown++;
          const pending=card.querySelector('template.pending-photo');
          if(pending){
            const img=pending.content.firstElementChild;
            pending.replaceWith(img);
            if(img.dataset.crop)watchCrop(img);
          }
        }
      });
      groupCourses();
      toggle.hidden = !query && cards.length <= limit;
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = query ? 'Clear search' : expanded ? 'Show fewer courses' : 'Show all ' + cards.length + ' courses';
      if (count) {
        count.textContent = !query && !expanded && shown < cards.length
          ? 'Showing ' + shown + ' of ' + cards.length + ' courses'
          : shown + (shown === 1 ? ' course' : ' courses');
      }
      if (empty) empty.hidden = shown !== 0;
    };
    toggle.addEventListener('click', () => {
      if (search.value.trim()) {
        picked = null;
        search.value = '';
        update();
        search.focus({preventScroll:true});
        search.closest('section').scrollIntoView();
        return;
      }
      expanded = !expanded;
      update();
      if (expanded) {
        cards[previewSize()].tabIndex = -1;
        cards[previewSize()].focus();
      } else {
        search.focus({ preventScroll: true });
        search.closest('section').scrollIntoView();
      }
    });
    const typeSearch = () => { picked = null; update(); };
    search.addEventListener('input', typeSearch);
    search.addEventListener('search', typeSearch);
    desktop.addEventListener('change', update);
    update();
    if (returnCard) {
      requestAnimationFrame(() => {
        returnCard.scrollIntoView({ behavior: 'instant', block: 'start' });
        returnCard.querySelector('.syllabus-link')?.focus({ preventScroll: true });
      });
    }
  }

  // Use one frame per scroll, and measure the next row before applying transforms.
  const deck = document.querySelector('.course-grid');
  const spacious = matchMedia('(min-height:460px)');
  let scheduled = false, wasOn=false;
  const motion = () => {
    scheduled = false;
    if (!deck || compact.matches) return;

    const bounds = deck.getBoundingClientRect();
    const on = !still.matches && spacious.matches && bounds.top < innerHeight && bounds.bottom > 0;
    if(!on&&!wasOn)return;
    wasOn=on;
    const rows = [...deck.children].filter(el => !el.hidden);
    const sizes = on ? rows.map(el => [el.getBoundingClientRect().top, el.offsetHeight]) : [];
    rows.forEach((row,i) => {
      const below = sizes[i+1];
      const ratio = below && sizes[i][1] + 24 < innerHeight ? Math.min(1,Math.max(0,1-(below[0]-12)/sizes[i][1])) : 0;
      if (ratio > 0 && !row.contains(document.activeElement)) {
        row.style.scale = (1 - .045 * ratio).toFixed(4);
        row.style.filter = 'brightness('+(1-.085*ratio).toFixed(3)+')';
      } else {
        row.style.removeProperty('scale');
        row.style.removeProperty('filter');
      }
    });
  };
  const queueMotion = () => {
    if (!scheduled) { scheduled = true; requestAnimationFrame(motion); }
  };
  if (deck) {
    // Phones use native sticky stacking without per-frame layout reads or brightness filters.
    const syncMotion = () => {
      window.removeEventListener('scroll',queueMotion);
      if (compact.matches || still.matches) {
        for(const row of deck.children) {
          row.style.removeProperty('scale');
          row.style.removeProperty('filter');
        }
      } else {
        window.addEventListener('scroll',queueMotion,{passive:true});
        queueMotion();
      }
    };
    compact.addEventListener('change',syncMotion);
    still.addEventListener('change',syncMotion);
    syncMotion();
    window.addEventListener('resize',queueMotion);

    deck.addEventListener('focusin',queueMotion);
    new MutationObserver(queueMotion).observe(deck,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    queueMotion();
  }

  // Reveal once. Never hide text while waiting for JS or override sticky card transforms.
  if ('IntersectionObserver' in window && !still.matches) {
    const active=new Set();
    const groups=[
      ['.choose-head,.section-head-row,.demo-intro,.about-visual,.contact-copy,.media-head,.job-intro',-1],
      ['.study-guide,.demo-body,.about-copy,.contact-list,.section-headline',1],
      ['.language-choice,.feature,.job-row,.student-questions details',2],
      ['.card-window,.course-band,.course-body,.student-questions h2,.reel-tile,.review-tile,.job-end,.syllabus-page h2',0]
    ];
    const directions=new WeakMap();
    const enter=new IntersectionObserver(entries=>{
      let delay=0;
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        const el=entry.target;
        enter.unobserve(el);
        if(still.matches||!el.animate||entry.boundingClientRect.top<0||el.matches(':focus-within'))continue;
        const side=directions.get(el);
        const x=side*(compact.matches?18:36);
        const y=side?5:(compact.matches?16:26);
        const animation=el.animate([
          {opacity:0,transform:'translate3d('+x+'px,'+y+'px,0)'},
          {opacity:1,transform:'translate3d(0,0,0)'}
        ],{duration:compact.matches?800:950,delay,easing:'cubic-bezier(.24,.55,.32,1)',fill:'backwards'});
        active.add(animation);
        animation.onfinish=animation.oncancel=()=>active.delete(animation);
        delay=Math.min(delay+75,225);
      }
    },{threshold:.04,rootMargin:'0px 0px -3% 0px'});
    for(const [selector,side] of groups){
      document.querySelectorAll(selector).forEach((el,i)=>{
        directions.set(el,side===2?(i%2?1:-1):side);
        enter.observe(el);
      });
    }
    still.addEventListener('change',()=>{
      if(still.matches){enter.disconnect();for(const animation of active)animation.cancel();}
    });
  }

})();

// Each rail uses native scrolling on touchscreens and keyboard-accessible controls.
for(const rail of document.querySelectorAll('.community-track')){
  const controls=rail.parentElement.querySelector('.track-arrows');
  const [prev,next]=controls.querySelectorAll('button');
  function sync(){
    const end=rail.scrollWidth-rail.clientWidth;
    controls.hidden=end<=2;
    prev.disabled=rail.scrollLeft<=2;
    next.disabled=rail.scrollLeft>=end-2;
  }
  controls.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const step=rail.firstElementChild.getBoundingClientRect().width+parseFloat(getComputedStyle(rail).columnGap);
    rail.scrollBy({left:step*Number(button.dataset.step),behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
  });
  rail.addEventListener('scroll',sync,{passive:true});
  window.addEventListener('resize',sync);
  sync();
}

// Instagram owns playback inside its cross-origin player. Mount it as the
// visitor approaches, so the tap reaches Instagram's real controls.
function setupReels(root){
  const tiles=[...root.querySelectorAll('.reel-tile')];
  const players=new Map();
  for(const tile of tiles){
    const screen=tile.querySelector('.reel-screen');
    const poster=tile.querySelector('.reel-poster');
    const video=tile.querySelector('video');
    const action=tile.querySelector('.reel-foot button');
    let frame,timeout,usingEmbed=!video,near=false;

    function unload(){
      clearTimeout(timeout);
      if(frame){frame.remove();frame=null;}
      if(video){video.pause();video.hidden=true;}
      poster.hidden=false;
      action.hidden=true;
    }
    function embed(){
      if(frame)return;
      const next=tile.querySelector('template').content.firstElementChild.cloneNode(true);
      frame=next;
      action.textContent='Reload';
      action.hidden=false;
      next.addEventListener('load',()=>{
        if(next!==frame)return;
        clearTimeout(timeout);
        next.classList.remove('preparing');
        poster.hidden=true;
      },{once:true});
      // A stalled or unavailable embed always leaves the original link usable.
      next.classList.add('preparing');
      timeout=setTimeout(()=>{
        if(next!==frame)return;
        const text=poster.querySelector('.reel-loading');
        if(text)text.textContent='Taking too long? Open on Instagram below.';
      },9000);
      screen.append(next);
    }
    function fallback(){
      if(usingEmbed||video.hidden)return;
      unload();
      usingEmbed=true;
      poster.disabled=true;
      poster.classList.add('reel-wait');
      poster.querySelector('.play-mark')?.remove();
      if(near)embed();
    }
    if(video){
      const pauseOthers=()=>{for(const other of players.values())if(other.video&&other.video!==video)other.video.pause();};
      poster.onclick=()=>{
        pauseOthers();
        video.hidden=false;
        poster.hidden=true;
        action.hidden=false;
        // Call play synchronously during the user's gesture.
        video.play().catch(error=>{
          if(error.name!=='AbortError'&&error.name!=='NotAllowedError')fallback();
        });
        video.focus({preventScroll:true});
      };
      video.addEventListener('error',fallback);
      video.addEventListener('play',pauseOthers);
    }
    action.onclick=()=>{
      unload();
      if(usingEmbed){embed();action.focus({preventScroll:true});}
      else poster.focus({preventScroll:true});
    };
    players.set(tile,{video,update(visible){
      near=visible;
      if(!visible)unload();
      else if(usingEmbed)embed();
    }});
  }
  if(!players.size)return;
  if('IntersectionObserver' in window){
    const watch=new IntersectionObserver(entries=>{
      for(const entry of entries)players.get(entry.target).update(entry.isIntersecting);
    },{rootMargin:'480px 0px'});
    for(const tile of tiles)watch.observe(tile);
  }else{
    for(const player of players.values())player.update(true);
  }
}
setupReels(document);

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

for(const image of document.querySelectorAll('img[data-crop]'))watchCrop(image);
function watchCrop(image){
  if(image.hasAttribute('data-fitted'))return;
  image.setAttribute('data-fitted','');
  const crops=JSON.parse(image.dataset.crop);
  const phone=matchMedia('(max-width:760px)');
  const fit=()=>fitPhoto(image,crops[Number(phone.matches)]);
  image.addEventListener('load',fit);
  phone.addEventListener('change',fit);
  if('ResizeObserver' in window)new ResizeObserver(fit).observe(image.parentElement);
  else window.addEventListener('resize',fit);
  fit();
}
for(const wall of document.querySelectorAll('.wall-image')){
  wall.style.setProperty('--tint',Number(wall.dataset.tint)/100);
  wall.querySelector('img').style.opacity=Number(wall.dataset.opacity)/100;
}
