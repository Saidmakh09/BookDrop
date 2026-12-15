const $=id=>document.getElementById(id), q=$('q'), statusBox=$('status');
let format='EPUB', recent=[], book, controller;
try {recent=JSON.parse(localStorage.bookDropRecent||'[]');format=localStorage.bookDropFormat==='PDF'?'PDF':'EPUB'}catch{}
function save(){try{localStorage.bookDropRecent=JSON.stringify(recent);localStorage.bookDropFormat=format}catch{}}
function select(f){format=f;document.querySelectorAll('.switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===f)));save()}
document.querySelectorAll('.switch button').forEach(b=>b.onclick=()=>select(b.textContent));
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
q.oninput=()=>{clearResults();controller?.abort();statusBox.textContent='';$('label').textContent=isLink(q.value.trim())?'Get file':'Search in BookDrop'};
function offer(file){
 if(!navigator.canShare?.({files:[file]}))return false;
 $('save').replaceChildren();$('share').hidden=false;$('shareHint').textContent='Choose Books in the share sheet.';book=file;$('name').textContent=file.name;$('send').showModal();return true
}
$('form').onsubmit=async e=>{
 e.preventDefault();controller?.abort();const text=q.value.trim();if(!text){q.focus();return}
 if(!isLink(text)){
 recent=[[text,format],...recent.filter(([t,f])=>t!==text||f!==format)].slice(0,8);save();render();q.blur();lookup(text);return
 }
 let u;try{u=new URL(text.includes('://')?text:'https://'+text);if(u.protocol!=='https:'||u.username||u.password)throw Error()}catch{statusBox.textContent='Paste an HTTPS link.';return}
 await receive([u.href],'Book',statusBox)
};
let objectURL;
async function receive(urls,title,output,edition){
 controller?.abort();
 const op=controller=new AbortController();
 output.textContent='Downloading…';
 const cancel=tag('button','Cancel','chip');cancel.onclick=()=>op.abort();output.append(' ',cancel);
 if(edition?.id&&/^\d+$/.test(edition.id)){
  const slug=title.replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const root='https://raw.githubusercontent.com/GITenberg/'+slug+'_'+edition.id+'/master/'+edition.id;
  urls.push(root+'-0.txt',root+'.txt')
 }
 for(const url of urls){
  if(op.signal.aborted)break;
  const c=new AbortController(),timeout=setTimeout(()=>c.abort(),20000);
  op.signal.addEventListener('abort',()=>c.abort(),{once:true});
  try{
   const res=await fetch(url,{signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer'});
   if(!res.ok||res.headers.get('content-type')?.includes('text/html'))continue;
   if(Number(res.headers.get('content-length'))>80000000){output.textContent='This file exceeds the 80 MB in-app limit.';return}
   let blob=await res.blob();
   if(blob.size>80000000)continue;
   if(edition&&url.endsWith('.txt')){
    if(blob.size>6000000)continue;
    const text=await blob.text();
    if(!/Project Gutenberg/i.test(text.slice(0,4500))||!text.slice(0,4500).includes(String(edition.id)))continue;
    blob=textEpub(text,edition)
   }
   const head=await blob.slice(0,512).text();
   const ext=head.startsWith('%PDF-')?'pdf':head.startsWith('PK')&&head.includes('mimetypeapplication/epub+zip')?'epub':'';
   if(!ext||op.signal.aborted)continue;
   const file=new File([blob],title.replace(/[^\p{L}\p{N} _-]/gu,' ').trim().slice(0,90)+'.'+ext,{type:ext==='pdf'?'application/pdf':'application/epub+zip'});
   if(objectURL)URL.revokeObjectURL(objectURL);
   objectURL=URL.createObjectURL(file);
   const a=tag('a','Save file','go');a.href=objectURL;a.download=file.name;
   $('save').replaceChildren(a);
   $('name').textContent=file.name+' · '+(file.size/1048576).toFixed(1)+' MB';
   book=file;
   $('share').hidden=!navigator.canShare?.({files:[file]});
   $('shareHint').textContent=$('share').hidden?'Save to Files, then use Share → Books.':'Tap Share and choose Books, or save a copy to Files.';
   $('send').showModal();output.textContent='File ready.';return
  }catch{}finally{clearTimeout(timeout)}
 }
 if(controller===op)output.textContent=op.signal.aborted?'Download canceled.':'This source didn’t provide a readable file to BookDrop. Try another edition or a direct file link.'
}
$('pick').onclick=()=>$('file').click();
$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
 if(!/\.(pdf|epub)$/i.test(f.name)||!offer(f))statusBox.textContent='Open the EPUB or PDF in Files and tap Share → Books.'};
$('cancel').onclick=()=>$('send').close();
$('send').onclose=()=>{book=null;if(objectURL)URL.revokeObjectURL(objectURL);objectURL=null};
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
function ol(data){
 return data.docs.map(d=>{
 const id=d.id_project_gutenberg?.find(v=>/^\d+$/.test(v));
 const files={};
 if(id) files.EPUB='https://www.gutenberg.org/ebooks/'+id+'.epub3.images';
 return {id,title:d.title,author:d.author_name?.slice(0,2).join(', '),year:d.first_publish_year,cover:d.cover_i?'https://covers.openlibrary.org/b/id/'+d.cover_i+'-M.jpg?default=false':'',source:'Open Library',files}
 })
}
function guten(data){
 return data.results.filter(b=>b.copyright===false).map(b=>{
 const files={};
 for(const [f,mime] of [['EPUB','application/epub+zip'],['PDF','application/pdf']]){
 const u=b.formats[mime];if(/^https:\/\/(www\.)?gutenberg\.org\//i.test(u))files[f]=u
 }
 return {id:b.id,title:b.title,author:b.authors.map(a=>a.name.split(', ').reverse().join(' ')).join(', '),source:'Project Gutenberg',files,cover:b.formats['image/jpeg']}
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
 const note=tag('small','');note.setAttribute('role','status');
 for(const f of formats){
  const btn=tag('button','Download '+f+' ↓','dl');
  btn.onclick=()=>{
   const urls=[b.files[f]];
   if(f==='EPUB'&&b.id&&/^\d+$/.test(b.id))urls.unshift('https://www.gutenberg.org/cache/epub/'+b.id+'/pg'+b.id+'-images-3.epub');
   receive([...new Set(urls)],b.title,note,f==='EPUB'?b:null)
  };
  actions.append(btn)
 }
 desc.append(tag('small',b.source+(formats.length?' · '+formats.join(' / '):' · No direct file')),actions,note);
 row.append(cover,desc);return row
}
let books=[];
function show(){
 results.replaceChildren();
 if(books.length){
 results.append(tag('h2',books.length+' '+(books.length===1?'match':'matches')),tag('p','Only editions with a direct file have a download button.','hint'));
 books.forEach((b,i)=>results.append(card(b,i)))
 }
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
 const signal=(running=new AbortController()).signal, term=encodeURIComponent(text.replace(/\bdemello\b/ig,'de mello'));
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
 if(books.length&&finished===2&&unique.size===books.length&&success===1){statusBox.textContent='';return}
 books=[...unique.values()].sort((a,b)=>rank(b)-rank(a)).slice(0,10);
 show();
 statusBox.textContent=books.length?'':finished<2?'Searching catalogs…':!success?'Catalogs unavailable. Try again shortly.':!books.length?'No matches found. Try a shorter title.':success===1?'Showing results from one catalog.':''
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

// Make a standards-based text edition on the device if the EPUB host blocks file reads.
function textEpub(text,b){
 const enc=new TextEncoder(),xml=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'');
 const title=xml(b.title),author=xml(b.author||'Unknown'),ns='xmlns="http://www.w3.org/1999/xhtml"';
 const parts=[
 ['mimetype','application/epub+zip'],
 ['META-INF/container.xml','<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
 ['book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:bookdrop:pg:${b.id}</dc:identifier><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">${new Date().toISOString().split('.')[0]}Z</meta></metadata><manifest><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/><item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="text"/></spine></package>`],
 ['nav.xhtml',`<html ${ns} xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="text.xhtml">${title}</a></li></ol></nav></body></html>`],
 ['text.xhtml',`<html ${ns}><head><title>${title}</title></head><body><h1>${title}</h1><p>${author}</p>${text.replace(/\r/g,'').split(/\n\s*\n/).map(x=>'<p>'+xml(x)+'</p>').join('')}</body></html>`]
 ];
 const local=[],central=[],le=n=>[n&255,(n>>>8)&255],wide=n=>[...le(n),...le(n>>>16)];
 let off=0,size=0;
 for(const [path,content] of parts){
  const name=enc.encode(path),data=enc.encode(content);let crc=-1;
  for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  const header=[20,0,0,0,0,0,0,0,33,0,...wide(~crc),...wide(data.length),...wide(data.length),...le(name.length),0,0];
  const l=Uint8Array.from([80,75,3,4,...header,...name]),c=Uint8Array.from([80,75,1,2,20,0,...header,...Array(10).fill(0),...wide(off),...name]);
  local.push(l,data);central.push(c);off+=l.length+data.length;size+=c.length
 }
 return new Blob([...local,...central,Uint8Array.from([80,75,5,6,0,0,0,0,...le(parts.length),...le(parts.length),...wide(size),...wide(off),0,0])],{type:'application/epub+zip'})
}
