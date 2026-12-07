const http=require('http'),fs=require('fs'),path=require('path'),{WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000;
const WORDS=[...new Set(fs.readFileSync(path.join(__dirname,'words.txt'),'utf8').split(/\s+/).filter(Boolean))];
const PAGE=fs.readFileSync(path.join(__dirname,'public','index.html'));
const rooms=new Map(),CH='abcdefghjkmnpqrstuvwxyz23456789',TIMERS=[0,30,60,90,120,180];
const shuf=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
const low=x=>x.toLocaleLowerCase('az');
const tn=t=>t==='b'?'Mavi':'Qırmızı';
function newRoom(){let id;do{id=Array.from({length:8},()=>CH[Math.random()*CH.length|0]).join('')}while(rooms.has(id));
 rooms.set(id,{id,players:{},timer:0,g:null,chat:[],conns:new Set(),ts:Date.now()});return id}
const lg=(r,e)=>{if(r.g){r.g.log.push(e);r.g.log=r.g.log.slice(-60)}};
function view(r,pid){
 const p=r.players[pid],g=r.g,cap=p&&p.r==='c';
 return{now:Date.now(),me:pid,timer:r.timer,
  players:Object.entries(r.players).map(([id,q])=>({id,n:q.n,t:q.t,r:q.r})),
  chat:r.chat.slice(-40),
  g:g&&{gid:g.gid,words:g.words,rev:g.rev,rt:g.rt,turn:g.turn,left:g.left,clue:g.clue,turnEnd:g.turnEnd,over:g.over,winner:g.winner,log:g.log,sel:Object.fromEntries(Object.entries(g.sel).map(([i,a])=>[i,a.map(id=>r.players[id]&&r.players[id].n).filter(Boolean)])),types:(g.over||cap)?g.types:null}};
}
function broadcast(r){for(const ws of r.conns)if(ws.readyState===1)ws.send(JSON.stringify({v:view(r,ws.pid)}))}
function next(r){const g=r.g;g.turn=g.turn==='b'?'r':'b';g.clue=null;g.guesses=0;g.sel={};g.turnEnd=r.timer?Date.now()+r.timer*1000:0}
function handle(r,ws,m){
 const pid=ws.pid,p=r.players[pid],g=r.g,err=t=>ws.send(JSON.stringify({err:t}));
 const cnt=(t,x)=>Object.values(r.players).filter(q=>q.t===t&&q.r===x).length;
 const myTurn=p&&g&&!g.over&&p.t===g.turn;
 switch(m.a){
 case'join':{
  const n=String(m.n||'').trim().slice(0,14),t=m.t==='r'?'r':'b',x=m.r==='c'?'c':'o';
  if(!n)return err('Adını yaz');
  if(x==='c'&&g)return err('Oyun gedir, kapitan ola bilməzsən');
  if(x==='c'&&Object.entries(r.players).some(([id,q])=>id!==pid&&q.t===t&&q.r==='c'))return err('Bu komandada kapitan artıq var');
  if(p&&p.r==='c'&&g)return err('Oyun zamanı rolu dəyişmək olmaz');
  r.players[pid]={n,t,r:x};break}
 case'leave':if(!g||(p&&p.r!=='c'))delete r.players[pid];break;
 case'timer':if(!g&&TIMERS.includes(m.v))r.timer=m.v;break;
 case'start':{
  if(g||!p)return;
  if(!(cnt('b','c')&&cnt('r','c')&&cnt('b','o')&&cnt('r','o')))return err('Hər komandada 1 kapitan və 1 operativ lazımdır');
  const f=Math.random()<.5?'b':'r',o=f==='b'?'r':'b';
  r.g={gid:Date.now(),words:shuf(WORDS).slice(0,25),types:shuf([...Array(9).fill(f),...Array(8).fill(o),...Array(7).fill('n'),'a']),
   rev:Array(25).fill(false),rt:Array(25).fill(''),turn:f,left:{[f]:9,[o]:8},clue:null,guesses:0,over:false,winner:null,log:[],sel:{},turnEnd:r.timer?Date.now()+r.timer*1000:0};
  lg(r,{k:'start',t:f});break}
 case'back':if(p&&g)r.g=null;break;
 case'clue':{
  if(!myTurn||p.r!=='c'||g.clue)return;
  const w=String(m.w||'').trim().slice(0,24),n=m.n==='-'?'-':Math.max(0,Math.min(9,m.n|0));
  if(!w||/\s/.test(w))return err('İpucu tək söz olmalıdır');
  if(g.words.some((x,i)=>!g.rev[i]&&low(x)===low(w)))return err('İpucu lövhədəki söz ola bilməz');
  g.clue={w,n};g.guesses=0;lg(r,{k:'clue',t:g.turn,w,n,by:p.n});break}
 case'end':if(myTurn&&p.r==='o'&&g.clue){lg(r,{k:'end',t:g.turn,by:p.n});next(r)}break;
 case'sel':{const i=m.i|0;if(!myTurn||p.r!=='o'||!g.clue||i<0||i>24||g.rev[i])return;const a=g.sel[i]||(g.sel[i]=[]),k=a.indexOf(pid);k<0?a.push(pid):a.splice(k,1);if(!a.length)delete g.sel[i];break}
 case'pick':{
  const i=m.i|0;
  if(!myTurn||p.r!=='o'||!g.clue||i<0||i>24||g.rev[i])return;
  const t=g.types[i],T=g.turn,O=T==='b'?'r':'b';
  g.rev[i]=true;g.rt[i]=t;g.guesses++;
  delete g.sel[i];lg(r,{k:'card',t,w:g.words[i],by:p.n});
  if(t==='a'){g.over=true;g.winner=O;g.clue=null;break}
  if(t!=='n')g.left[t]--;
  if(g.left.b===0||g.left.r===0){g.over=true;g.winner=g.left.b===0?'b':'r';g.clue=null}
  else if(t!==T||(g.clue.n!=='-'&&g.guesses>=g.clue.n+1))next(r);
  break}
 case'chat':{const x=String(m.m||'').trim().slice(0,200);if(p&&x){r.chat.push({n:p.n,m:x});r.chat=r.chat.slice(-60)}break}
 }
 broadcast(r);
}
const server=http.createServer((req,res)=>{
 const u=req.url.split('?')[0];
 if(req.method==='POST'&&u==='/api/create'){
  if(rooms.size>3000){res.writeHead(503);return res.end()}
  res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({id:newRoom()}))}
 if(u==='/'||/^\/room\/[a-z0-9]{4,16}$/i.test(u)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(PAGE)}
 res.writeHead(404);res.end('404');
});
const wss=new WebSocketServer({server,path:'/ws',maxPayload:4096});
wss.on('connection',(ws,req)=>{
 const id=(new URL(req.url,'http://x').searchParams.get('room')||'').toLowerCase(),r=rooms.get(id);
 if(!r){ws.send(JSON.stringify({e:'noroom'}));return ws.close()}
 ws.on('error',()=>{});
 ws.on('message',raw=>{
  let m;try{m=JSON.parse(raw)}catch(e){return}
  if(!m||typeof m!=='object')return;
  if(m.a==='hello'){if(typeof m.pid==='string'&&/^[a-z0-9]{8,32}$/i.test(m.pid)){ws.pid=m.pid;r.conns.add(ws);ws.send(JSON.stringify({v:view(r,ws.pid)}))}return}
  if(!ws.pid)return;
  r.ts=Date.now();handle(r,ws,m);
 });
 ws.on('close',()=>r.conns.delete(ws));
});
setInterval(()=>{
 const now=Date.now();
 for(const [id,r] of rooms){
  if(r.g&&!r.g.over&&r.g.turnEnd&&now>r.g.turnEnd){next(r);broadcast(r)}
  if(!r.conns.size&&now-r.ts>2*3600e3)rooms.delete(id);
 }
},1000);
server.listen(PORT,()=>console.log('Codenames AZ: port '+PORT));
