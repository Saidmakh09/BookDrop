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
 const a=document.createElement('a'),span=document.createElement('span'),b=document.createElement('b');
 a.href=search(title,f);a.target='_blank';a.rel='noopener noreferrer';a.className='past';span.textContent=title;b.textContent=f+' ↗';a.append(span,b);h.append(a)
 }}
select(format);render();
$('clear').onclick=()=>{recent=[];save();render()};
$('help').onclick=()=>$('guide').showModal();
$('guide').querySelector('button').onclick=()=>$('guide').close();
const isLink=s=>/^(?:[\w+.-]+:\/\/|(?:www\.)?annas-archive\.gl(?:\/|$))/i.test(s);
q.oninput=()=>{controller?.abort();statusBox.textContent='';$('label').textContent=isLink(q.value.trim())?'Open link':'Search Anna’s Archive'};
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
 recent=[[text,format],...recent.filter(([t,f])=>t!==text||f!==format)].slice(0,8);save();render();external(search(text,format));return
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
