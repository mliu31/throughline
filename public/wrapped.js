import {sampleStories, split, poster} from './art.js'
import {esc} from './icons.js'

function ranked(items){
 const counts=new Map()
 for(const x of items) counts.set(x,(counts.get(x)||0)+1)
 return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))
}
const matches=(date,year)=>date?.slice(0,4)===String(year)
const label=(date,part)=>new Date(date+'T12:00:00Z').toLocaleDateString('en-US',{[part]:'long',timeZone:'UTC'})
export function recap(db,year){
 const all=[...new Map(db.nodes.filter(n=>n.kind==='visit'&&n.completed===true&&n.date).map(n=>[n.id,n])).values()]
 const visits=all.filter(n=>matches(n.date,year))
 const count=visits.length, days=[...new Set(visits.map(n=>n.date).filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)))].sort()
 const cards=[]
 function add(art,title,num,unit,copy,extra={}){
  const colors=sampleStories.find(row=>row[0]===art).slice(5)
  cards.push([art,title,String(num),unit,copy,...colors,extra])
 }
 if(count){
  add(0,'You showed up',count,count===1?'encounter.':'encounters.',days.length?'Across '+days.length+' recorded '+(days.length===1?'day.':'days.')+' Every completed visit counts, even on the same day.':'Completed encounters in your records.',{visits})
  const clinicians=ranked(visits.flatMap(n=>[...new Set(n.clinicians||[])]))
  if(clinicians.length){
   add(1,'In your corner',clinicians.length,clinicians.length===1?'clinician.':'clinicians.','Based on distinct clinician names in your completed visits.')
   const [name,n]=clinicians[0]
   if(n>1&&n!==clinicians[1]?.[1])add(5,'Most familiar face',n,'visits.',name+' appears most often in your visit records.')
  }
  const groups=ranked(visits.map(n=>n.specialty||'Unspecified'))
  const known=groups.filter(([name])=>name!=='Unspecified')
  for(let j=0;j<groups.length;j+=13)add(2,'Care by specialty',known.length,known.length===1?'named service.':'named services.','Based on recorded service labels. Missing labels stay unspecified.'+(groups.length>13?' Groups '+(j+1)+'–'+Math.min(j+13,groups.length)+'.':''),{groups:groups.slice(j,j+13)})
  const past=all.filter(n=>n.date.slice(0,4)<year)
  const fresh=known.filter(([name])=>!past.some(n=>n.specialty===name))
  if(past.some(n=>n.specialty)&&fresh.length)add(9,'First seen in your records',fresh.length,'new to this timeline.',fresh.map(x=>x[0]).join(', ')+'. Earlier visits may be missing.')
  for(const [field,art] of [['month',3],['weekday',10]]){
   const top=ranked(visits.filter(n=>days.includes(n.date)).map(n=>label(n.date,field)))
   if(top.length&&top[0][1]>1&&top[0][1]!==top[1]?.[1])add(art,'Busiest '+field,top[0][0],top[0][1]+' visits.','Your most frequent '+field+' for recorded encounters.')
  }
  const modes=ranked(visits.map(n=>n.mode||'Unspecified'))
  if(modes.some(([x])=>x!=='Unspecified'))add(4,'How you showed up',count,'visits.',modes.map(([x,n])=>x+' · '+n).join('   /   '))
  const gap=days.slice(1).reduce((max,d,i)=>Math.max(max,(Date.parse(d)-Date.parse(days[i]))/86400000-1),0)
  if(gap>0)add(7,'Between recorded visits',gap,gap===1?'day.':'days.','Your longest gap between two recorded visit dates this year.')
  const prior=all.filter(n=>matches(n.date,year-1)).length
  if(prior)add(13,'Compared with '+(year-1),count,'this year.',prior+' completed encounters last year. These counts reflect only the records you’ve added.',{compare:[prior,count]})
 }
 const closed=db.nodes.filter(n=>['condition','problem'].includes(n.kind)&&matches(n.resolvedOn,year))
 for(const n of closed){
  const linked=new Set(db.edges.filter(e=>e.from===n.id||e.to===n.id).flatMap(e=>[e.from,e.to]))
  const note=db.nodes.find(x=>linked.has(x.id)&&x.kind==='note'&&x.date===n.resolvedOn&&x.source==='journal')
  add(12,'A chapter you closed',label(n.resolvedOn,'month'),'Marked resolved.',n.title+' · '+n.resolvedOn+(note?' — “'+note.text.slice(0,160)+'”':''),{record:note?.id||n.id})
 }
 const improved=db.nodes.filter(n=>n.kind==='note'&&n.outcome==='Improved'&&matches(n.date,year))
 if(improved.length)add(11,'In your words',improved.length,'improvement '+(improved.length===1?'entry.':'entries.'),'You marked “Improved” in your journal. '+improved[0].title,{record:improved[0].id})
 if(!cards.length)add(0,'Your year in care',year,'Start here.','No confirmed visits or dated milestones yet. Add care from any practice, including visits outside a portal.')
 else add(8,'Throughline Wrapped',year,'Your year in care.','The timeline holds the details behind these numbers. Missing a visit? You can add it yourself.')
 return cards
}
export function openWrapped(db,actions){
 const priorFocus=document.activeElement,root=document.querySelector('#root')
 const host=document.createElement('div'),shadow=host.attachShadow({mode:'open'})
 const now=new Date().getFullYear()
 const years=[...new Set([String(now),...db.nodes.flatMap(n=>[n.date,n.resolvedOn]).filter(d=>/^\d{4}/.test(d)).map(d=>d.slice(0,4))])].sort().reverse()
 const css=document.createElement('link');css.rel='stylesheet';css.href='/wrapped.css'
 const deck=document.createElement('div');deck.id='deck';deck.tabIndex=0;deck.setAttribute('role','dialog');deck.setAttribute('aria-label','Throughline Wrapped')
 shadow.append(css,deck);document.body.append(host);root.inert=true
 const before=document.body.style.overflow;document.body.style.overflow='hidden'
 let observer
 function close(){observer?.disconnect();host.remove();root.inert=false;document.body.style.overflow=before;priorFocus?.focus()}
 function draw(year){
  const example=db.demo&&year==='example'
  const cards=example?sampleStories:recap(db,year)
  const options=years.map(y=>'<option>'+y+'</option>').join('')+(db.demo?'<option value="example">Full example · 14 cards</option>':'')
  deck.innerHTML=cards.map(([art,k,num,unit,copy,bg,fg,c,d,extra={}],i)=>{
   const groups=example&&art===2?split:extra.groups
   const bars=groups?.map(([name,n])=>'<div class="bar"><span>'+esc(name)+'</span><b>'+n+'</b><div><i style="width:'+100*n/groups[0][1]+'%"></i></div></div>').join('')
   const chart=extra.compare?'<div class="bars">'+extra.compare.map((n,j)=>'<div class="bar"><span>'+(Number(year)-1+j)+'</span><b>'+n+'</b><div><i style="width:'+100*n/Math.max(...extra.compare)+'%"></i></div></div>').join('')+'</div>':''
   const end=i===cards.length-1
   return `<section data-art="${art}" style="--bg:${bg};--fg:${fg}">
    <div class="story"><div class="kicker">${esc(k)}</div><h2 class="${num.length>3?'word':''}">${esc(num)}</h2><strong>${esc(unit)}</strong><p>${esc(copy)}</p>
    ${extra.record?'<button class="cta" data-record="'+esc(extra.record)+'">Read source</button>':''}
    ${extra.visits?'<button class="cta" data-list>Review visits</button>':''}
    ${end?'<div class="links"><button data-action="timeline">Timeline</button><button data-action="visit">Add visit</button><button data-action="integration">Request an integration</button></div>':''}</div>
    ${bars?'<div class="bars">'+bars+'</div>':chart||poster(art,c,d)}
    <div class="strip"><button class="brand" data-close aria-label="Back to Throughline">× throughline</button><span>${example?'Fictional example':db.demo?'Sample':'Personal'}</span><select aria-label="Recap year">${options}</select></div>
    <div class="strip lower"><button class="advance">${end?'Replay':'Scroll to continue'}</button><div class="track">${cards.map((_,j)=>'<i class="'+(j<=i?'lit':'')+'"></i>').join('')}</div><span>${i+1} / ${cards.length}</span></div>
   </section>`
  }).join('')
  deck.scrollTop=0
  const slides=[...deck.children]
  function go(i){slides[i]?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}
  observer?.disconnect()
  observer=new IntersectionObserver(items=>items.forEach(x=>x.target.classList.toggle('active',x.isIntersecting)),{root:deck,threshold:.35})
  slides.forEach((s,i)=>{
   observer.observe(s)
   const select=s.querySelector('select');select.value=year;select.onchange=()=>draw(select.value)
   s.querySelector('.advance').onclick=()=>go((i+1)%slides.length)
   s.querySelector('[data-close]').onclick=close
   s.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{close();actions[b.dataset.action]()})
   const btn=s.querySelector('[data-record]');if(btn)btn.onclick=()=>{close();actions.record(btn.dataset.record)}
   const list=s.querySelector('[data-list]');if(list)list.onclick=()=>{close();actions.list(cards[i][9].visits)}
  })
  deck.onkeydown=e=>{
   if(e.target.tagName==='SELECT')return
   if(e.key==='Escape'){e.stopPropagation();close();return}
   if(['ArrowDown','ArrowUp','ArrowRight','ArrowLeft','PageDown','PageUp'].includes(e.key)){
    e.preventDefault()
    const i=slides.findLastIndex(s=>s.offsetTop<=deck.scrollTop+10)
    go(i+(['ArrowDown','ArrowRight','PageDown'].includes(e.key)?1:-1))
   }
  }
  deck.focus({preventScroll:true})
 }
 draw(years[0])
}
