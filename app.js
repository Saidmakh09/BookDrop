'use strict';
const $=id=>document.getElementById(id);
const q=$('q'), results=$('results'), statusBox=$('status');
const LIMIT=80000000;
const fmtSize=n=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
const norm=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function tag(name,text='',cls=''){
 const el=document.createElement(name);
 el.className=cls;
 el.textContent=text;
 return el;
}
function button(text,click,cls='chip'){
 const btn=tag('button',text,cls);btn.type='button';btn.onclick=click;return btn;
}
function safeURL(raw,base){
 try {
  const u=new URL(raw,base);
  if(u.protocol==='https:'&&!u.username&&!u.password)return u;
 } catch {}
}
function pref(key,fallback){
 try{return localStorage.getItem('bookDrop'+key)||fallback}catch{return fallback}
}
function remember(key,value){try{localStorage.setItem('bookDrop'+key,value)}catch{}}
let format=pref('Format','EPUB')==='PDF'?'PDF':'EPUB',recent=[];
try{recent=JSON.parse(pref('Recent','[]')).filter(row=>Array.isArray(row)&&typeof row[0]==='string'&&['EPUB','PDF'].includes(row[1])).slice(0,8)}catch{}
let book,objectURL,active,session;
let archiveMode=pref('Mode','anna')==='anna',installed=pref('Installed5','no')==='yes';
function select(f){
 format=f;remember('Format',f);
 document.querySelectorAll('.switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===f)));
 paintPicks();
 if(session)paint(session);
}
function historyList(){
 const h=$('history');
 h.textContent=recent.length?'':'Your searches will appear here.';
 $('clear').hidden=!recent.length;
 for(const [title,f,source] of recent){
  const a=button('',()=>{q.value=title;useSource(source?source==='anna':archiveMode);select(f);$('form').requestSubmit();window.scrollTo(0,0)},'past');
  a.append(tag('span',title),tag('b',(source==='anna'?'Archive · ':'')+f));h.append(a);
 }
 remember('Recent',JSON.stringify(recent));
}
$('clear').onclick=()=>{recent=[];historyList()};
$('help').onclick=()=>$('guide').showModal();
$('done').onclick=()=>$('guide').close();
const isLink=s=>/^(?:[\w+.-]+:\/\/|(?:www\.)?annas-archive\.gl(?:\/|$))/i.test(s);
function reset(){
 session?.op.abort();session=null;
 results.replaceChildren();statusBox.textContent='';
 $('discover').hidden=false;document.body.classList.remove('searching');
 const value=q.value.trim();
 const link=isLink(value);
 const useArchive=link?isRecord(value):archiveMode;
 $('label').textContent=useArchive?(link?'Open archive edition':'Search Anna’s Archive'):link?'Get file':'Search other catalogs';
 $('setup').hidden=!useArchive;
 $('setup').textContent=installed?'iPhone helper settings':'Set up iPhone search';
 $('discover').hidden=useArchive;
}
q.oninput=reset;
$('form').onsubmit=e=>{
 e.preventDefault();const text=q.value.trim();
 if(!text){q.focus();return}
 reset();q.blur();
 if(!isLink(text)){
  const source=archiveMode?'anna':'other';
  recent=[[text,format,source],...recent.filter(([t,f,m])=>t!==text||f!==format||m!==source)].slice(0,8);
  historyList();if(archiveMode)startArchive(text);else lookup(text);return;
 }
 const u=safeURL(text.includes('://')?text:'https://'+text);
 if(!u){statusBox.textContent='Paste an HTTPS file link.';return}
 if(isRecord(u.href)){startArchive(u.href.replace('://www.', '://'));return}
 let title='Book';
 try{title=decodeURIComponent(u.pathname.split('/').pop()).replace(/\.(epub|pdf)$/i,'')||title}catch{}
 receive({title,author:''},[u.href],'',statusBox);
};

// IndexedDB contains file bytes and a small index. Refreshing the list never
// loads every book into mobile memory.
let dbPromise;
function db(){
 return dbPromise??=new Promise((resolve,reject)=>{
  const r=indexedDB.open('BookDropLibrary',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('index');r.result.createObjectStore('data')};
  r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);
 });
}
async function storeBook(meta,blob){
 const database=await db();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction(['index','data'],'readwrite');
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
  for(const [store,value] of [['index',meta],['data',blob]]){
   if(blob)tx.objectStore(store).put(value,meta.key);
   else tx.objectStore(store).delete(meta.key);
  }
 });
}
async function readStore(store,key){
 const database=await db();
 return new Promise((resolve,reject)=>{
  const table=database.transaction(store).objectStore(store);
  const r=key?table.get(key):table.getAll();
  r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);
 });
}
function present(meta,blob,saved){
 const file=new File([blob],meta.filename,{type:meta.type});
 book=file;
 if(objectURL)URL.revokeObjectURL(objectURL);
 objectURL=URL.createObjectURL(file);
 const a=tag('a','Save to Files','go');a.href=objectURL;a.download=file.name;
 $('save').replaceChildren(a);
 $('ready').textContent=saved?'In Downloads':'File ready';
 $('name').textContent=meta.title+' · '+meta.ext+' · '+fmtSize(meta.size)+(meta.rebuilt?' · Text edition':'');
 let shareable=false;
 try{shareable=!!navigator.canShare?.({files:[file]})}catch{}
 $('share').hidden=!shareable;
 $('shareHint').textContent=(saved?'':'Device storage unavailable. Save a copy now. ')+(shareable?'Tap Share and choose Books.':'Save the file, then use Share → Books in Files.');
 if(!$('send').open)$('send').showModal();
}
async function shelf(){
 try{
  const entries=await readStore('index');
  $('saved').replaceChildren();$('shelf').hidden=!entries.length;
  for(const meta of entries.sort((a,b)=>b.at-a.at)){
   const {row,desc,actions,note}=layout(meta,meta.ext);
   desc.append(tag('small',meta.ext+' · '+fmtSize(meta.size)),actions,note);
   actions.append(button('Open / Share',async()=>{
    try{const bytes=await readStore('data',meta.key);if(!bytes)throw Error();present(meta,bytes,true)}
    catch{note.textContent='The saved copy is unavailable.'}
   },'dl'),button('Remove',()=>{
    $('removeInfo').textContent=meta.filename+' will be removed from this app on this device. Copies in Books and Files will stay there.';
    $('confirmRemove').onclick=async()=>{
     try{await storeBook(meta,null);await shelf()}catch{note.textContent='Unable to remove the saved copy.'}
     $('remove').close()
    };
    $('remove').showModal()
   },'remove'));
   $('saved').append(row)
  }
 }catch{$('shelf').hidden=true}
}
$('keep').onclick=()=>$('remove').close();
$('cancel').onclick=()=>$('send').close();
$('send').onclose=()=>{
 book=null;
 if(objectURL)URL.revokeObjectURL(objectURL);
 objectURL=null
};
$('share').onclick=async()=>{
 try{await navigator.share({files:[book]});$('send').close()}
 catch(e){if(e.name!=='AbortError')$('shareHint').textContent='Save to Files, then use Share → Books.'}
};
async function fileType(blob){
 const h=await blob.slice(0,1024).text();
 if(h.startsWith('%PDF-'))return 'PDF';
 if(h.startsWith('PK')&&h.includes('mimetypeapplication/epub+zip'))return 'EPUB';
 return '';
}
async function saveBook(b,blob,ext,rebuilt){
 const type=ext==='PDF'?'application/pdf':'application/epub+zip';
 const name=(b.title.replace(/[^\p{L}\p{M}\p{N} _-]/gu,' ').trim().slice(0,90)||'Book')+'.'+ext.toLowerCase();
 const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
 const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
 const meta={key,title:b.title,author:b.author,filename:name,ext,type,size:blob.size,at:Date.now(),rebuilt};
 const copy=blob.slice(0,blob.size,type);
 let saved=false;
 try{await storeBook(meta,copy);saved=true;await shelf()}catch{}
 present(meta,copy,saved);
 return saved;
}
$('pick').onclick=()=>$('file').click();
$('file').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 const ext=await fileType(f);
 if(!ext||f.size>LIMIT){statusBox.textContent='Choose an EPUB or PDF up to 80 MB.';return}
 try{await saveBook({title:f.name.replace(/\.(pdf|epub)$/i,''),author:''},f,ext,false)}
 catch{statusBox.textContent='Could not open that file.'}
};

// Only fetch data that the source permits this browser to read. Never
// navigate to remote HTML, send login cookies, or use a third-party proxy.
async function request(url,signal,read,ms=7500,headers={}){
 if(signal.aborted||!safeURL(url))throw Error('Stopped');
 const c=new AbortController(),stop=()=>c.abort(),timer=setTimeout(stop,ms);
 signal.addEventListener('abort',stop,{once:true});
 try{
  const r=await fetch(url,{headers,signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!r.ok||!safeURL(r.url))throw Error('Unavailable');
  return await read(r)
 }finally{clearTimeout(timer);signal.removeEventListener('abort',stop)}
}
const get=(url,signal,ms)=>request(url,signal,r=>r.json(),ms);
async function readBlob(res,max,onprogress){
 const size=Number(res.headers.get('content-length'))||0;
 if(size>max)throw Error('Too large');
 if(!res.body){const blob=await res.blob();if(blob.size>max)throw Error('Too large');return blob}
 const reader=res.body.getReader(),parts=[];let n=0;
 while(true){
  const {value,done}=await reader.read();if(done)break;
  n+=value.byteLength;
  if(n>max){await reader.cancel();throw Error('Too large')}
  parts.push(value);onprogress?.(n,size);
 }
 return new Blob(parts)
}
function transferText(s){$('progressText').textContent=s;$('progress').removeAttribute('value')}
$('abort').onclick=()=>active?.abort();
async function receive(b,links,wanted,note){
 if(active){$('transfer').scrollIntoView({block:'nearest'});return}
 const op=active=new AbortController();
 $('task').textContent=b.title;$('transfer').hidden=false;note.textContent='Downloading…';
 let large=false;
 try{
  for(const [i,url] of [...new Set(links)].entries()){
   if(op.signal.aborted)break;
   transferText(i?'Trying another copy…':'Downloading…');
   let blob,ext,rebuilt=false;
   try{
    const isText=b.id&&wanted==='EPUB'&&url.startsWith('https://raw.githubusercontent.com/GITenberg/')&&url.endsWith('.txt');
    blob=await request(url,op.signal,r=>{
     if(/html/i.test(r.headers.get('content-type')||''))throw Error('Page');
     return readBlob(r,isText?6000000:LIMIT,(n,total)=>{
      $('progressText').textContent=fmtSize(n)+(total?' of '+fmtSize(total):'');
      if(total){$('progress').max=total;$('progress').value=n}
     })
    },35000);
    if(isText){
     const text=await blob.text();
     if(!validText(text,b.id))continue;
     transferText('Preparing text edition…');blob=textEpub(text,b);rebuilt=true
    }
    ext=await fileType(blob);
    if(!ext||(wanted&&wanted!==ext))continue;
   }catch(e){if(e.message==='Too large')large=true;continue}
   if(op.signal.aborted)break;
   transferText('Saving on this device…');$('abort').hidden=true;
   note.textContent=await saveBook(b,blob,ext,rebuilt)?'Saved in Downloads.':'File ready.';
   return;
  }
  note.textContent=op.signal.aborted?'Canceled.':large?'File larger than the 80 MB in-app limit.':'The source did not return a readable file. No download was saved.'
 }catch{note.textContent='Unable to save this file. Please try again.'}
 finally{active=null;$('transfer').hidden=true;$('abort').hidden=false}
}

// Match catalog IDs against the GITenberg directory. Only use the numeric
// suffix and validated repository name, never execute a catalog response.
let directoryPromise;
function pgDirectory(){
 if(!directoryPromise){
  const url='https://gist.githubusercontent.com/rdhyee/f49205821347e487a920/raw/95186f2c9f07d135a5c4f30e4feb35e763be9fc9/GITenberg_repo_list_2016.02.12.tsv';
  directoryPromise=request(url,new AbortController().signal,async r=>{
   const map=new Map();
   const text=await (await readBlob(r,6000000)).text();
   for(const line of text.split(/\r?\n/)){
    const m=line.trim().match(/^(\d+)\s+([A-Za-z0-9_.-]+)_(\d+)$/);
    if(m&&m[1]===m[3])map.set(m[1],m[2])
   }
   return map
  },6000).catch(()=>new Map());
 }
 return directoryPromise
}
const sourceCache=new Map();
async function headCheck(url,kind,id,signal){
 const cacheKey=url+'!'+kind;
 if(sourceCache.has(cacheKey))return sourceCache.get(cacheKey);
 try{
  const good=await request(url,signal,async r=>{
   if(/html/i.test(r.headers.get('content-type')||''))return false;
   const size=Number((r.headers.get('content-range')||'').split('/').pop())||Number(r.headers.get('content-length'));
   if(size>LIMIT)return false;
   const reader=r.body?.getReader();
   if(!reader)return false;
   const chunks=[];let n=0;
   while(n<6000){
    const part=await reader.read();if(part.done)break;
    chunks.push(part.value);n+=part.value.byteLength;
   }
   reader.cancel().catch(()=>{});
   const bytes=new Blob(chunks);
   if(kind==='text')return validText(await bytes.text(),id);
   return (await fileType(bytes))===kind;
  },4700,{'Range':'bytes=0-6143'});
  sourceCache.set(cacheKey,good);
  return good
 }catch{return false}
}
function validText(text,id){
 const start=text.slice(0,6000);
 return /Project Gutenberg/i.test(start)&&new RegExp('(?:#|eBook\\s*|No\\.\\s*)'+id+'\\b','i').test(start)
}
function repositoryRoot(slug,id){
 return 'https://raw.githubusercontent.com/GITenberg/'+slug+'_'+id+'/master/'+id
}
async function findText(b,signal){
 const index=await pgDirectory();
 if(signal.aborted)return;
 const guesses=[...new Set([index.get(b.id),b.slug].filter(Boolean))];
 const test=async slug=>{
  const root=repositoryRoot(slug,b.id);
  const matches=await Promise.all(['-0.txt','.txt','-pdf.pdf'].map(async suffix=>{
   const url=root+suffix;
   const kind=suffix.endsWith('.pdf')?'PDF':'text';
   return await headCheck(url,kind,b.id,signal)?url:null
  }));
  const text=matches[0]||matches[1];
  if(text)b.files.EPUB=[...(b.files.EPUB||[]),text];
  if(matches[2])b.files.PDF=[...(b.files.PDF||[]),matches[2]];
  return text||matches[2]
 };
 for(const slug of guesses){if(signal.aborted||await test(slug))return}
 if(!index.has(b.id)&&!signal.aborted){
  try{
   const data=await get('https://api.github.com/search/repositories?q=org%3AGITenberg+in%3Aname+'+b.id+'&per_page=25',signal,3800);
   const name=data.items.map(r=>r.name).find(n=>/^[\w.-]+$/.test(n)&&n.endsWith('_'+b.id));
   const slug=name?.slice(0,-b.id.length-1);
   if(slug&&!guesses.includes(slug))await test(slug)
  }catch{}
 }
}
async function verifyBook(b,signal){
 const jobs=[];
 for(const f of Object.keys(b.candidates)){
  jobs.push((async()=>{
   for(const url of b.candidates[f].slice(0,2)){
    if(signal.aborted||b.files[f]?.length)break;
    if(await headCheck(url,f,b.id,signal)){b.files[f]=[url,...(b.files[f]||[])];break}
   }
  })())
 }
 if(b.id)jobs.push(findText(b,signal));
 await Promise.allSettled(jobs)
}

const classics=[
 {id:'1342',title:'Pride and Prejudice',author:'Jane Austen',year:1813,slug:'Pride-and-Prejudice',pdf:true},
 {id:'11',title:'Alice’s Adventures in Wonderland',author:'Lewis Carroll',year:1865,slug:'Alice-s-Adventures-in-Wonderland',pdf:true},
 {id:'1661',title:'The Adventures of Sherlock Holmes',author:'Arthur Conan Doyle',year:1892,slug:'The-Adventures-of-Sherlock-Holmes'}
];
function pgFiles(b){
 const id=String(b.id),known=classics.find(x=>x.id===id);
 if(!/^\d+$/.test(id))return b;
 b.id=id;
 const slug=known?.slug||b.title.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'');
 b.slug=slug;const root=repositoryRoot(slug,id);
 const pg='https://www.gutenberg.org/cache/epub/'+id+'/pg'+id+'-images-3.epub';
 b.files.EPUB=known?[root+'-0.txt',root+'.txt',pg]:[pg,...(b.files.EPUB||[])];
 if(known?.pdf)b.files.PDF=[root+'-pdf.pdf'];
 return b
}
const featured=classics.map(c=>pgFiles({...c,files:{},source:'Project Gutenberg',cover:'https://www.gutenberg.org/cache/epub/'+c.id+'/pg'+c.id+'.cover.small.jpg'}));
function openLibrary(data){
 return data.docs.filter(d=>d.title).map(d=>{
  const id=d.id_project_gutenberg?.find(v=>/^\d+$/.test(v));
  const ia=(d.public_scan_b===true||d.ebook_access==='public')?d.ia?.find(x=>/^[a-zA-Z0-9_-]+$/.test(x)):null;
  return pgFiles({id,ia,title:d.title,author:d.author_name?.slice(0,2).join(', '),year:d.first_publish_year,cover:d.cover_i?'https://covers.openlibrary.org/b/id/'+d.cover_i+'-M.jpg?default=false':'',source:'Open Library',files:{}})
 })
}
function gutendex(data){
 return data.results.filter(b=>b.copyright===false&&b.title).map(b=>{
  const files={};
  for(const [ext,type] of [['EPUB','application/epub+zip'],['PDF','application/pdf']]){
   const url=b.formats[type];if(/^https:\/\/(www\.)?gutenberg\.org\//i.test(url))files[ext]=[url]
  }
  return pgFiles({id:b.id,title:b.title,author:b.authors.map(a=>a.name.split(', ').reverse().join(' ')).join(', '),source:'Project Gutenberg',files,cover:b.formats['image/jpeg']})
 })
}
function google(data){
 if(!Array.isArray(data.items)&&data.totalItems!==0)throw Error();
 return (data.items||[]).flatMap(b=>{
  const v=b.volumeInfo,a=b.accessInfo,files={};
  if(!v?.title||!a?.publicDomain)return [];
  for(const f of ['EPUB','PDF']){
   const link=a[f.toLowerCase()]?.downloadLink;
   if(/^https?:\/\/books\.google\.com\//i.test(link))files[f]=[link.replace(/^http:/,'https:')]
  }
  return Object.keys(files).length?[{title:v.title,author:v.authors?.join(', '),year:v.publishedDate?.slice(0,4),cover:v.imageLinks?.thumbnail?.replace(/^http:/,'https:'),source:'Google Books',files}]:[]
 })
}
async function scans(b,signal){
 const item=await get('https://archive.org/metadata/'+b.ia,signal,5500);
 if(item.metadata?.identifier!==b.ia||String(item.metadata['access-restricted-item'])==='true'||item.is_dark)return;
 for(const f of item.files||[]){
  if(f.private||!f.name||Number(f.size)>LIMIT||/[\/\\]/.test(f.name))continue;
  const ext=f.name.split('.').pop().toUpperCase();
  if(!['EPUB','PDF'].includes(ext)||/sample|preview|excerpt|_bw\.pdf/i.test(f.name))continue;
  const url='https://archive.org/download/'+b.ia+'/'+encodeURIComponent(f.name);
  (b.candidates[ext]??=[]).push(url)
 }
}
function layout(b,num){
 const row=tag('article','','item'),cover=tag('div',String(num).padStart(2,'0'),typeof num==='string'?'cover filecover':'cover'),desc=tag('div','','details');
 cover.setAttribute('aria-hidden','true');
 if(b.cover?.startsWith('https://')){
  const img=new Image();img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();img.src=b.cover;cover.append(img)
 }
 desc.append(tag('h3',b.title),tag('small',[b.author,b.year].filter(Boolean).join(' · ')));
 const actions=tag('div','','actions'),note=tag('small','','notice');note.setAttribute('role','status');
 row.append(cover,desc);return {row,desc,actions,note}
}
function card(b,i,pick=false){
 const {row,desc,actions,note}=layout(b,i+1);
 const formats=Object.keys(b.files).sort((a,c)=>Number(c===format)-Number(a===format));
 if(!pick)desc.append(tag('small',formats.length?(b.id?'Project Gutenberg':b.ia?'Internet Archive':b.source):'Catalog entry only'));
 for(const f of formats){
  const dl=button('Download '+f+' ↓',()=>receive(b,b.files[f],f,note),'dl');
  actions.append(dl)
 }
 if(!pick&&!formats.length)actions.append(archiveButton(b,note));
 desc.append(actions,note);return row
}
function paintPicks(){
 $('picks').replaceChildren(...featured.map((b,i)=>card(b,i,true)))
}
function score(b,text){
 const title=norm(b.title),query=norm(text),pair=norm(b.title+' '+(b.author||''));
 return (title===query||pair===query?12:pair.startsWith(query)||query.startsWith(title)?7:0)
 + (b.files[format]?3:0)+(b.id?1:0)
}
function combine(s){
 const map=new Map();
 for(const b of [...s.featured,...s.general,...s.free,...s.google]){
  const k=norm(b.title)+'|'+norm(b.author);
  const key=b.id?'pg:'+b.id:k;
  if(!map.has(key))map.set(key,{...b,files:{...b.files}});
  else{
   const old=map.get(key);
   for(const [ext,urls] of Object.entries(b.files))old.files[ext]=[...new Set([...(old.files[ext]||[]),...urls])];
   old.cover=old.cover||b.cover
  }
 }
 return Array.from(map.values())
}
function paint(s){
 if(s!==session)return;
 const books=combine(s).sort((a,b)=>score(b,s.text)-score(a,s.text));
 const files=books.filter(b=>Object.keys(b.files).length).slice(0,10);
 const other=books.filter(b=>!Object.keys(b.files).length).slice(0,10-files.length);
 const fingerprint=JSON.stringify([format,files,other,s.waiting>0]);
 if(s.paint===fingerprint)return;
 s.paint=fingerprint;
 const wasOpen=$('more')?.open&&!!results.querySelector('h2');
 results.replaceChildren();
 statusBox.textContent=s.waiting?'Checking sources…':'';
 if(files.length){
  results.append(tag('h2','Download options'),tag('p','Tap a format to save a copy in BookDrop.','hint'));
  files.forEach((b,i)=>results.append(card(b,i)));
 }else if(!s.waiting){
  const band=tag('div','','band');
  band.append(tag('strong',s.sources?'No direct download found':'Catalogs didn’t respond'),
   tag('p',s.sources?'The catalogs returned no downloadable EPUB or PDF for this search.':'Try searching again in a moment.','hint'));
  if(!other.length){
   const note=tag('div','','notice');
   band.append(archiveButton({title:s.text},note),note);
  }
  results.append(band)
 }
 if(other.length){
  const more=tag('details');more.id='more';more.open=wasOpen||files.length===0;
  more.append(tag('summary','Catalog matches ('+other.length+')'));
  other.forEach((b,i)=>more.append(card(b,i+files.length)));results.append(more)
 }
}
async function lookup(text){
 const term=encodeURIComponent(text.replace(/\bdemello\b/ig,'de mello'));
 const words=text.toLowerCase().split(/\s+/).map(norm).filter(Boolean);
 const matches=featured.filter(b=>words.length&&words.every(w=>norm(b.title+' '+b.author).includes(w)));
 const s=session={text,op:new AbortController(),featured:matches,general:[],free:[],google:[],waiting:3,sources:0};
 const signal=s.op.signal;
 $('discover').hidden=true;document.body.classList.add('searching');paint(s);
 async function load(key,url,convert){
  try{
   const data=await get(url,signal,6500);
   const rows=convert(data);
   const checking=rows.filter(b=>!classics.some(x=>x.id===b.id)&&(b.id||b.ia||Object.keys(b.files).length));
   for(const b of checking){b.candidates=b.files;b.files={}}
   s[key]=rows;s.sources++;paint(s);
   const queue=checking.slice(0,6);
   const worker=async()=>{
    while(queue.length&&!signal.aborted){
     const b=queue.shift();
     if(b.ia&&!b.id){try{await scans(b,signal)}catch{}}
     await verifyBook(b,signal);paint(s)
    }
   };
   await Promise.all([worker(),worker(),worker()]);
  }catch{}finally{s.waiting--;paint(s)}
 }
 await Promise.all([
  load('general','https://openlibrary.org/search.json?limit=20&fields=title,author_name,first_publish_year,cover_i,id_project_gutenberg,public_scan_b,ebook_access,ia&q='+term,openLibrary),
  load('free','https://gutendex.com/books/?copyright=false&search='+term,gutendex),
  load('google','https://www.googleapis.com/books/v1/volumes?filter=free-ebooks&maxResults=10&q='+term,google)
 ]);
}

// GitHub Pages cannot run the archive's interactive browser checks.
// Explicit user taps launch the installed, on-device BookDropArchive helper.
function isRecord(s){
 return /^(?:https:\/\/)?(?:www\.)?annas-archive\.gl\/(?:search(?:[/?#]|$)|(?:slow_download|md5)\/[a-f0-9]{32}(?:[/?#]|$))/i.test(s)
}
function useSource(anna){
 archiveMode=anna;remember('Mode',anna?'anna':'other');
 $('annaMode').setAttribute('aria-pressed',String(anna));
 $('otherMode').setAttribute('aria-pressed',String(!anna));
 reset()
}
$('annaMode').onclick=()=>useSource(true);
$('otherMode').onclick=()=>useSource(false);
function launchAddress(text){
 let term=text.trim();
 let kind=format;
 if(isRecord(term)){
  const u=new URL(term.includes('://')?term:'https://'+term);
  const id=u.pathname.match(/^\/(?:md5|slow_download)\/([a-f0-9]{32})/i)?.[1];
  term=id?'https://annas-archive.gl/md5/'+id:u.searchParams.get('q')||'';
  const f=u.searchParams.get('ext')?.toUpperCase();
  if(['EPUB','PDF'].includes(f))kind=f
 }else if(isLink(term)){term=''}
 return 'scriptable:///run/BookDropArchive?term='+encodeURIComponent(term.slice(0,280))+'&format='+kind
}
function openSetup(text){
 $('openArchive').href=launchAddress(text);
 $('openArchive').textContent=text?'Continue with this search':'Open BookDrop Archive';
 $('introTitle').textContent=installed?'BookDrop Archive':'Set up Anna’s Archive';
 if(!$('archive').open)$('archive').showModal()
}
function startArchive(text){
 if(!installed){openSetup(text);return}
 const a=tag('a','');a.href=launchAddress(text);
 document.body.append(a);a.click();a.remove();
 statusBox.replaceChildren(tag('span','Search opens in the BookDrop helper. '),button('Set up again',()=>openSetup(text)))
}
$('openArchive').onclick=()=>{
 installed=true;remember('Installed5','yes');$('archive').close();reset()
};
$('archiveDone').onclick=()=>$('archive').close();
$('setup').onclick=()=>openSetup(q.value.trim());
$('copyGuide').ontoggle=async()=>{
 if(!$('copyGuide').open||$('source').value)return;
 $('copy').disabled=true;
 try{
  const r=await fetch('./BookDropArchive.scriptable',{cache:'no-cache'});
  if(!r.ok)throw Error();
  const app=await r.json();
  if(app.name!=='BookDropArchive'||typeof app.script!=='string')throw Error();
  $('source').value=app.script;$('copy').disabled=false
 }catch{$('copied').textContent='Could not load the script. Reopen this section to retry.'}
};
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText($('source').value);$('copied').textContent='Copied. Paste into a new script named BookDropArchive.'}
 catch{$('source').focus();$('source').select();$('copied').textContent='Press and hold the selected text, then choose Copy.'}
};
function archiveButton(b){
 return button('Search Anna’s Archive',()=>startArchive([b.title,b.author].filter(Boolean).join(' ')),'arch')
}

document.querySelectorAll('.switch button').forEach(b=>b.onclick=()=>select(b.textContent));
select(format);historyList();shelf();useSource(archiveMode);
if(new URLSearchParams(location.search).get('setup')==='archive')openSetup('');
let deadline=0,tick;
try{deadline=Number(localStorage.bookDropAlarm)||0}catch{}
function updateTimer(){
 clearTimeout(tick);$('alarm').hidden=!deadline;
 if(!deadline)return;
 const left=Math.max(0,Math.ceil((deadline-Date.now())/1000));
 $('alarm').classList.toggle('done',!left);$('stop').textContent=left?'Cancel':'Dismiss';
 $('time').textContent=left?'Check again in '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'Time’s up. Your reminder is complete.';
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
