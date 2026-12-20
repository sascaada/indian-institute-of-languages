// Examples of career paths. Links lead to job boards, not time-limited adverts.
const boards={
  Concentrix:'https://jobs.concentrix.com/',
  Foundever:'https://jobs.foundever.com/',
  Amazon:'https://www.amazon.jobs/',
  'Welo Global':'https://jobs.lever.co/weloglobal/',
  Propio:'https://propio.com/careers/'
};
const examples=new Map([
  ['english',['Customer service representative','Concentrix']],
  ['french',['Bilingual support adviser','Concentrix']],
  ['german',['Account verification specialist','Amazon']],
  ['spanish',['Customer adviser','Foundever']],
  ['italian',['Video game support adviser','Foundever']],
  ['portuguese',['Airline customer service adviser','Concentrix']],
  ['russian',['Software language tester','Welo Global']],
  ['arabic',['Arabic–English customer adviser','Concentrix']],
  ['persian',['Search ad quality reviewer','Welo Global']],
  ['turkish',['Social media content moderator','Concentrix']],
  ['urdu',['Remote interpreter','Propio']],
  ['hindi',['App language tester','Welo Global']],
  ['uzbek',['AI language trainer','Welo Global']],
  ['japanese',['Video localisation specialist','Amazon']],
  ['korean',['Korean copy editor','Welo Global']],
  ['chinese',['Mandarin language evaluator','Welo Global']]
]);
export function languageList(courses){
  return courses.filter(c=>c.native&&c.native!=='Exam prep');
}
function record(c){
  if(c.career)return c.career;
  const [role='',company='']=examples.get(c.id)||[];
  return {role,company,url:boards[company]||''};
}
export function jobGuide(courses,esc){
  const rows=languageList(courses).filter(c=>c.active!==false&&record(c).role).map(c=>{
    const {role,company,url}=record(c);
    const employer=url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(company)}<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg></a>`:esc(company);
    return `<li class="job-row"><strong>${esc(c.name)}</strong><span>${esc(role)}</span><span class="job-company">${employer}</span></li>`;
  });
  return `<main id="main" class="wrap job-guide">
    <div class="job-intro"><h1>Job opportunities</h1>
    <p>Explore roles where you could use your language skills. Select a company to check its careers page.</p></div>
    ${rows.length?`<div class="job-labels" aria-hidden="true"><span>Language</span><span>Example role</span><span>Company</span></div>
    <ul class="job-list">${rows.join('')}</ul>`:'<p>Ask the institute about careers in your chosen language.</p>'}
    <div class="job-end"><p>These are examples only. IIL does not guarantee jobs or claim a hiring partnership. Employers set their own language, experience and location requirements.</p>
    <a class="btn" href="/#enquire">Free demo</a></div>
  </main>`;
}
export function jobsEditor(courses,esc){
  const rows=languageList(courses).map(c=>{
    const data=record(c);
    return `<fieldset><legend>${esc(c.name)}${c.active===false?' (hidden)':''}</legend>
      ${[['role','Example role',100],['company','Company',70],['url','Careers link (optional)',350]].map(([key,title,max])=>
        `<label>${title}<input type="${key==='url'?'url':'text'}" name="${key}-${esc(c.id)}" value="${esc(data[key])}" maxlength="${max}"${key==='url'?' placeholder="https://"':''}></label>`).join('')}
    </fieldset>`;
  });
  return `<section id="jobs" class="admin-section">
    <div class="admin-sec-head"><h2>Job opportunities</h2><a href="/job-opportunities" target="_blank" rel="noopener">View page</a></div>
    <form method="post" action="/admin/jobs" class="admin-form job-form">
      <p>Use examples from employer careers pages. Clear all three fields to remove an example. Hidden courses stay hidden here too.</p>
      ${rows.join('')}
      <button class="btn" type="submit">Save job opportunities</button>
    </form></section>`;
}
export function updateJobs(courses,body){
  const changes=[];
  for(const c of languageList(courses)){
    const row={};
    for(const [field,max] of [['role',100],['company',70],['url',350]]){
      const value=body.get(field+'-'+c.id)?.trim();
      if(value===undefined||value.length>max)return 'Check the fields for '+c.name+'.';
      row[field]=value;
    }
    if((row.company||row.role||row.url)&&(!row.company||!row.role))return 'Enter both role and company for '+c.name+'.';
    if(row.url){
      let url;
      try{url=new URL(row.url);}catch{return 'Use an HTTPS careers link for '+c.name+'.';}
      if(!url||url.protocol!=='https:'||url.username||url.password)return 'Use an HTTPS careers link for '+c.name+'.';
      row.url=url.href;
    }
    changes.push([c,row]);
  }
  for(const [course,row] of changes)course.career=row;
}
