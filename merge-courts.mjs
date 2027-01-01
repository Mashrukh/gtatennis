import assert from 'node:assert/strict'
import fs from 'node:fs'

const names=['PRC','Aurora','Blackmore','Supreme','Ajax']
const key=t=>new Date(t).toLocaleDateString('sv-SE',{timeZone:'America/Toronto'})
const day=t=>Date.parse(key(t))/86400000
export function merge(old,report,now=Date.now()){
 const [stamp,...days]=report.trim().split(';')
 assert(/^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(stamp),'Expected UTC check minute')
 const time=Date.parse(stamp)
 assert(key(time)===key(now)&&time<=now+60000&&now-time<1800000,'Check expired or future')
 const checked=new Date(time).toISOString()
 const offset=day(time)-day(old.checked)
 assert(offset===0,'Wait for current day snapshot')
 assert(days.length===old.days&&days.length<=9,'Expected each date through Sunday')
 const slots=[],clubs=[],timestamps={}
 const used=new Set()
 for(const [d,row] of days.entries()){
  const dow=new Date((day(time)+d)*86400000).getUTCDay()
  const weekend=dow===0||dow===6
  const parts=row.trim().split('|')
  assert(parts.length===5,'Expected five clubs')
  for(const [i,part] of parts.entries()){
   const c=names[i],step=i===4?.5:1,limit=[6,6,6,4,4][i]
   if(part==='-'){assert(i===0&&d>2);continue}
   const match=part.trim().match(/^(\d{2}(?:\.5)?)=(.*)$/)
   assert(match,'Missing final time label')
   const last=Number(match[1])
   assert(last>=[22,20,22,22,22.5][i]&&last<=24-step&&last%step===0,'Incomplete evening grid')
   for(const block of match[2].trim().split(/ +/).filter(Boolean)){
    const m=block.match(/^(\d{1,2}(?:\.5)?)-(\d{1,2}(?:\.5)?):([1-6]{1,6})$/)
    assert(m,'Invalid interval')
    const a=+m[1],b=+m[2]
    assert(a>=6&&b<=last+step&&b-a>=1&&a%step===0&&b%step===0&&(weekend||a>=18||b<=10),'Invalid hours')
    for(const k of m[3]){
     assert(+k<=limit)
     for(let h=a;h<b;h+=step){
      const id=[c,d,k,h].join('/')
      assert(!used.has(id),'Duplicate court interval')
      used.add(id)
     }
    }
    let start=a
    if(!d){
     const [h,min]=new Date(now).toLocaleTimeString('en-GB',{timeZone:'America/Toronto',hourCycle:'h23'}).split(':').map(Number)
     start=Math.max(a,Math.ceil((h+min/60)/step)*step)
    }
    if(b-start>=1)slots.push([d,c,[...m[3]].join(', '),start,b,d>(i===0?2:1),null])
   }
  }
 }
 assert(used.size,'Refusing completely empty scrape')
 for(const [c,end,state] of old.clubs){
  const last=old.timestamps?old.timestamps[c]:old.checked
  if(names.includes(c)){
   assert(!last||last<checked,'A newer check already exists')
   timestamps[c]=checked
   clubs.push([c,Math.min(days.length-1,c==='PRC'?2:days.length-1),'checked'])
  }else{
   assert(['SWTC','Tam Heather','RacquetGuys'].includes(c))
   if(!last||state==='inaccessible'||now-Date.parse(last)>=86400000){clubs.push([c,0,'inaccessible']);continue}
   timestamps[c]=last
   clubs.push([c,end,state])
   slots.push(...old.slots.filter(s=>s[1]===c))
  }
 }
 assert.deepEqual(clubs.map(r=>r[0]),['Ajax','Aurora','Blackmore','PRC','RacquetGuys','Supreme','SWTC','Tam Heather'])
 slots.sort((a,b)=>a[0]-b[0]||a[5]-b[5]||Number(a[4]-a[3]<1.5)-Number(b[4]-b[3]<1.5)||Math.abs(a[3]-15)-Math.abs(b[3]-15))
 return {checked:checked>old.checked?checked:old.checked,days:days.length,clubs,slots,timestamps}
}
if(process.argv[2]==='publish'){
 const snapshot=merge(JSON.parse(fs.readFileSync('snapshot.json')),process.env.COURT_GRID)
 fs.writeFileSync('snapshot.json',JSON.stringify(snapshot))
 console.log('Verified five calendars',snapshot.checked,snapshot.slots.length)
}
