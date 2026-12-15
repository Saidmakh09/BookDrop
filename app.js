const $=id=>document.getElementById(id), q=$('q'), statusBox=$('status');
let format='EPUB', recent=[], book, controller;
try {recent=JSON.parse(localStorage.bookDropRecent||'[]');format=localStorage.bookDropFormat==='PDF'?'PDF':'EPUB'}catch{}
function save(){try{localStorage.bookDropRecent=JSON.stringify(recent);localStorage.bookDropFormat=format}catch{}}
function select(f){format=f;document.querySelectorAll('.switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===f)));save()}
document.querySelectorAll('.switch button').forEach(b=>b.onclick=()=>select(b.textContent));
function search(text,f){const url=new URL('https://annas-archive.gl/search');url.searchParams.set('ext',f.toLowerCase());url.searchParams.set('q',text);return url.href}
function render(){
 const h=$('history'); h.textContent=recent.length?'':'Books you search for will appear here.';
 $('clear').hidden=!recent.length;
 for(const [title,f] of recent){
 const a=document.createElement('button'),span=document.createElement('span'),b=document.createElement('b');
 a.onclick=()=>{q.value=title;select(f);q.oninput();$('form').requestSubmit();window.scrollTo(0,0)};a.className='past';span.textContent=title;b.textContent=f+' ↻';a.append(span,b);h.append(a)
 }}
select(format);render();
$('clear').onclick=()=>{recent=[];save();render()};
$('help').onclick=()=>$('guide').showModal();
$('guide').querySelector('button').onclick=()=>$('guide').close();
const isLink=s=>/^(?:[\w+.-]+:\/\/|(?:www\.)?annas-archive\.gl(?:\/|$))/i.test(s);
q.oninput=()=>{clearResults();controller?.abort();statusBox.textContent='';$('label').textContent=isLink(q.value.trim())?'Open link':'Find books'};
function external(url){
 const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Open in browser ↗';statusBox.replaceChildren(a);a.click()
}
function offer(file){
 if(!navigator.canShare?.({files:[file]}))return false;
 book=file;$('name').textContent=file.name;$('send').showModal();return true
}
$('form').onsubmit=async e=>{
 e.preventDefault();controller?.abort();const text=q.value.trim();if(!text){q.focus();return}
 if(!isLink(text)){
 recent=[[text,format],...recent.filter(([t,f])=>t!==text||f!==format)].slice(0,8);save();render();q.blur();lookup(text);return
 }
 let u;try{u=new URL(text.includes('://')?text:'https://'+text);if(u.protocol!=='https:'||u.username||u.password)throw Error()}catch{statusBox.textContent='Paste an HTTPS link.';return}
 if(!/\.(pdf|epub)$/i.test(u.pathname)||!navigator.canShare){external(u.href);return}
 const c=controller=new AbortController();statusBox.textContent='Checking the file…';
 const link=document.createElement('a');link.href=u.href;link.rel='noopener noreferrer';link.target='_blank';link.textContent='Open directly ↗';link.onclick=()=>c.abort();statusBox.append(link);
 try {
 const res=await fetch(u.href,{credentials:'omit',referrerPolicy:'no-referrer',signal:c.signal});
 if(!res.ok||Number(res.headers.get('content-length'))>50000000)throw Error();
 const blob=await res.blob(),head=await blob.slice(0,256).text();
 const type=head.startsWith('%PDF-')?'application/pdf':head.startsWith('PK')&&head.includes('mimetypeapplication/epub+zip')?'application/epub+zip':'';
 if(c.signal.aborted)return;
 if(!type||!offer(new File([blob],decodeURIComponent(u.pathname.split('/').pop()),{type})))throw Error();
 statusBox.textContent=''
 }catch{if(!c.signal.aborted)statusBox.replaceChildren('Use the original link to download this file.',link)}
};
$('pick').onclick=()=>$('file').click();
$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
 if(!/\.(pdf|epub)$/i.test(f.name)||!offer(f))statusBox.textContent='Open the EPUB or PDF in Files and tap Share → Books.'};
$('cancel').onclick=()=>$('send').close();
$('send').onclose=()=>book=null;
$('share').onclick=async()=>{try{await navigator.share({files:[book]});statusBox.textContent=''}catch(e){if(e.name!=='AbortError')statusBox.textContent='Open the file in Files and tap Share → Books.'}$('send').close()};

const results=$('results');
let running, lastQuery='';
function clearResults(){
 running?.abort(); results.replaceChildren(); lastQuery='';
 document.body.classList.remove('searching')
}
function tag(name,text,cls=''){
 const el=document.createElement(name); el.className=cls;el.textContent=text;return el
}
function anchor(title,url,cls=''){
 const a=tag('a',title,cls);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a
}
function ol(data){
 return data.docs.map(d=>{
 const id=d.id_project_gutenberg?.find(v=>/^\d+$/.test(v));
 const files={};
 if(id) files.EPUB='https://www.gutenberg.org/ebooks/'+id+'.epub3.images';
 return {title:d.title,author:d.author_name?.slice(0,2).join(', '),year:d.first_publish_year,cover:d.cover_i?'https://covers.openlibrary.org/b/id/'+d.cover_i+'-M.jpg?default=false':'',source:'Open Library',files}
 })
}
function guten(data){
 return data.results.filter(b=>b.copyright===false).map(b=>{
 const files={};
 for(const [f,mime] of [['EPUB','application/epub+zip'],['PDF','application/pdf']]){
 const u=b.formats[mime];if(/^https:\/\/(www\.)?gutenberg\.org\//i.test(u))files[f]=u
 }
 return {title:b.title,author:b.authors.map(a=>a.name.split(', ').reverse().join(' ')).join(', '),source:'Project Gutenberg',files,cover:b.formats['image/jpeg']}
 })
}
function google(data){
 if(!Array.isArray(data.items)&&data.totalItems!==0)throw Error();
 return (data.items||[]).map(b=>{
 const v=b.volumeInfo,a=b.accessInfo,files={};
 for(const f of ['EPUB','PDF']){
 const link=a?.[f.toLowerCase()]?.downloadLink;
 if(a?.publicDomain&&/^https?:\/\/books\.google\.com\//i.test(link))files[f]=link.replace(/^http:/,'https:')
 }
 return {title:v.title,author:v.authors?.join(', '),year:v.publishedDate?.slice(0,4),cover:v.imageLinks?.thumbnail?.replace(/^http:/,'https:'),source:'Google Books',files}
 })
}
function card(b,i){
 const row=tag('article','','item'),cover=tag('div',String(i+1).padStart(2,'0'),'cover'),desc=tag('div','','details');
 if(b.cover?.startsWith('https://')){
 const img=new Image();img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();img.src=b.cover;cover.append(img)
 }
 desc.append(tag('h3',b.title),tag('small',[b.author||'Author unknown',b.year].filter(Boolean).join(' · ')));
 const actions=tag('div','','actions');
 const formats=Object.keys(b.files).sort((x,y)=>Number(y===format)-Number(x===format));
 for(const f of formats)actions.append(anchor('Download '+f+' ↓',b.files[f],'dl'));
 const needle=[b.title.split(':')[0],b.author].filter(Boolean).join(' ');
 actions.append(anchor('Find '+format+' ↗',search(needle,format)));
 desc.append(tag('small',b.source+(formats.length?' · '+formats.join(' / '):' · Format unverified')),actions);
 row.append(cover,desc);return row
}
let books=[];
function show(){
 results.replaceChildren();
 if(books.length){
 results.append(tag('h2',books.length+' '+(books.length===1?'match':'matches')),tag('p','“Find” opens Anna’s Archive. “Download” opens a catalog file.','hint'));
 books.forEach((b,i)=>results.append(card(b,i)))
 }
 const footer=tag('div','','actions');footer.append(anchor('Search Anna’s Archive for '+format+' ↗',search(lastQuery,format)));results.append(footer)
}
document.querySelectorAll('.switch button').forEach(b=>b.addEventListener('click',()=>{if(lastQuery)show()}));
async function get(url,signal){
 const c=new AbortController(),abort=()=>c.abort();
 if(signal.aborted)throw Error();
 signal.addEventListener('abort',abort);const t=setTimeout(abort,8500);
 try{const r=await fetch(url,{signal:c.signal,referrerPolicy:'no-referrer',credentials:'omit'});if(!r.ok)throw Error();return await r.json()}
 finally{clearTimeout(t);signal.removeEventListener('abort',abort)}
}
async function lookup(text){
 clearResults();lastQuery=text;books=[];show();document.body.classList.add('searching');
 statusBox.textContent='Searching catalogs…';
 const signal=(running=new AbortController()).signal, term=encodeURIComponent(text);
 let general=[],free=[],success=0,finished=0;
 const normalize=s=>(s||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 function paint(){
 if(signal.aborted)return;
 const unique=new Map();
 for(const b of [...general,...free]){
 if(!b.title)continue;
 const k=normalize(b.title)+'|'+normalize(b.author);
 const prev=unique.get(k);if(!prev||Object.keys(b.files).length>Object.keys(prev.files).length)unique.set(k,b)
 }
 const rank=b=>Number(normalize(b.title)===normalize(text))*4+Number(normalize(b.title).startsWith(normalize(text)))*2+Number(!!b.files[format]);
 books=[...unique.values()].sort((a,b)=>rank(b)-rank(a)).slice(0,10);
 show();
 statusBox.textContent=finished<2?'Searching catalogs…':!success?'Catalogs unavailable. Try again or use the archive link.':!books.length?'No matches found. Try a shorter title or the archive link.':success===1?'Showing results from one catalog.':''
 }
 const list=get('https://openlibrary.org/search.json?limit=10&fields=title,author_name,first_publish_year,cover_i,id_project_gutenberg&q='+term,signal).then(ol)
 .catch(()=>get('https://www.googleapis.com/books/v1/volumes?maxResults=10&q='+term,signal).then(google));
 const direct=get('https://gutendex.com/books/?copyright=false&search='+term,signal).then(guten);
 await Promise.allSettled([list,direct].map(async (task,i)=>{
 try{const items=await task;if(i)free=items;else general=items;success++}finally{finished++;paint()}
 }))
}
let deadline=0,tick;
try{deadline=Number(localStorage.bookDropAlarm)||0}catch{}
function updateTimer(){
 clearTimeout(tick);$('alarm').hidden=!deadline;
 if(!deadline)return;
 const left=Math.max(0,Math.ceil((deadline-Date.now())/1000));
 $('alarm').classList.toggle('done',!left);$('stop').textContent=left?'Cancel':'Dismiss';
 $('time').textContent=left?'Check again in '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'Time’s up. Check the partner page.';
 if(left)tick=setTimeout(updateTimer,500)
}
function setAlarm(d){deadline=d;try{localStorage.bookDropAlarm=d}catch{}updateTimer()}
$('start').onclick=()=>{const n=$('seconds');n.required=true;if(!n.reportValidity())return;setAlarm(Date.now()+Number(n.value)*1000);$('timer').open=false};
$('stop').onclick=()=>setAlarm(0);
document.addEventListener('visibilitychange',updateTimer);updateTimer()
