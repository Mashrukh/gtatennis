import {chromium} from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const now=new Date(), date=d=>new Date(now.getFullYear(),now.getMonth(),now.getDate()+d,12)
const days=(7-now.getDay())%7+1+(now.getDay()===0||now.getDay()===6?7:0)
const weekend=d=>[0,6].includes(date(d).getDay())
const label=(d,month='long')=>date(d).toLocaleDateString('en-US',{month,day:'numeric'})
const config={Ajax:'Index/10661',Aurora:'Index/10663',Blackmore:'Index/10434',PRC:'Index/9041',RacquetGuys:'racquetguys/Tennis',Supreme:'Bookings/2468?sId=12734',SWTC:'', 'Tam Heather':'tam-heather-curling-and-tennis-club'}
const clubs=[],slots=[],pause=ms=>new Promise(r=>setTimeout(r,ms))
function add(d,c,k,a,b,rate=null){
 if(!weekend(d)){if(a<10)b=Math.min(10,b);else a=Math.max(18,a)}
 if(d===0&&a<now.getHours()+now.getMinutes()/60){
  if(rate)return
  let n=c==='Ajax'?2:1
  a=Math.ceil((now.getHours()+now.getMinutes()/60)/1*n)/n
 }
 if(b-a<1||a<6||b>24||!Number.isFinite(a+b)||!Number.isInteger(k)||k<1||k>30)return
 let preview=!rate&&d>(c==='PRC'?2:1)
 let row=slots.find(r=>r[0]===d&&r[1]===c&&r[3]===a&&r[4]===b&&r[6]===rate)
 if(!row)slots.push([d,c,String(k),a,b,preview,rate])
 else if(!row[2].split(', ').includes(String(k)))row[2]+=', '+k
}
function merge(c,d,cells,step){
 for(let [k,set] of cells.entries()){
 let a=[...set].sort((x,y)=>x-y)
 while(a.length){let start=a.shift(),end=start+step;while(a[0]===end){a.shift();end+=step}
 if(!weekend(d)&&start<10&&end>=19)add(d,c,k+1,18,end)
 add(d,c,k+1,start,end)}
 }}
const hour=(h,m,p)=>+h%12+(p.toLowerCase()==='p'?12:0)+Number(m)/60
async function listings(p,c,path){
 await p.goto('https://www.catchcorner.com/facility-page/embedded/rental/'+path,{waitUntil:'domcontentloaded'})
 await p.getByText(/\/hr/i).first().waitFor({timeout:25000})
 let last=-1,count=0
 for(let j=0;j<8;j++){
 const txt=(await p.locator('body').innerText()).replace(/\s+/g,' ')
 const re=/([A-Z][a-z]{2}) (\d{1,2}) (RacquetGuys|Tam Heather[^$]{0,100})\s*\$([\d.]+)\s*\/hr (\d+):(\d+)([ap])m\s*-\s*(\d+):(\d+)([ap])m\s+Court (\d+)\b/gi
 for(let [,mon,day,name,price,h,m,ap,h2,m2,ap2,k] of txt.matchAll(re)){
 if(!name.startsWith(c)||!(+price>0&&+price<1000)||c==='RacquetGuys'&&k!=='1')continue
 count++
 let d=Array.from({length:days},(_,i)=>i).find(i=>label(i,'short')===mon+' '+Number(day))
 if(d===undefined)continue
 last=Math.max(last,d)
 add(d,c,+k,hour(h,m,ap),hour(h2,m2,ap2),+price)
 }
 await p.mouse.move(450,420);await p.mouse.wheel(0,2000);await pause(750)
 }
 assert(count>0)
 return [c,last<0?days-1:last,'partial']
}
async function swtc(p,c){
 const base='https://members.swtc.ca',url=base+'/booking'
 await p.goto(url,{waitUntil:'domcontentloaded'})
 const buttons=p.locator('button[aria-label^="Court "]')
 await p.locator('input[type=password],button[aria-label^="Court "]').first().waitFor()
 if(!await buttons.count()){
 if(!process.env.SWTC_EMAIL||!process.env.SWTC_PASSWORD)throw Error('needs secrets')
 assert.equal(new URL(p.url()).origin,base)
 const pass=p.locator('input[type=password]:visible').first()
 await pass.waitFor()
 await p.locator('input[type=email]:visible,input[type=text]:visible').first().fill(process.env.SWTC_EMAIL)
 await pass.fill(process.env.SWTC_PASSWORD)
 assert.equal(new URL(p.url()).origin,base)
 await p.getByRole('button',{name:/^sign ?in$/i}).first().click()
 await pass.waitFor({state:'hidden',timeout:18000})
 }
 for(let d=0;d<2;d++){
 if(d)await p.goto(url+'?date='+date(d).toLocaleDateString('sv-SE'),{waitUntil:'domcontentloaded'})
 await buttons.first().waitFor()
 await p.getByRole('button',{name:new RegExp(label(d,'short')+', '+date(d).getFullYear())}).first().waitFor()
 let cells=Array.from({length:20},()=>new Set())
 for(let s of await buttons.evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')))){
 let a=s.match(/^Court (\d+), (\d+):(\d+) ([AP])M - Available$/i)
 if(a)cells[a[1]-1].add(hour(...a.slice(2)))}
 console.log('SWTC verified date',label(d),'court cells',await buttons.count())
 merge(c,d,cells,1)
 }
 return [c,1,'checked']
}
const browser=await chromium.launch({channel:'chrome'})
const context=await browser.newContext({timezoneId:'America/Toronto',locale:'en-CA',viewport:{width:1500,height:1050}})
context.setDefaultTimeout(15000)
async function check(c){
 const p=await context.newPage(),path=config[c]
 let result
 try{
 result=await (c==='SWTC'?swtc(p,c):listings(p,c,path))
 }catch(err){
 let reason=err.message==='needs secrets'?'missing login secrets':err.name
 let loc=err.stack?.match(/courts.mjs:(\d+)/)?.[1]
 console.log(c,reason,loc,await p.locator('input[type=password]').count().catch(()=>0)?'login required':'calendar not confirmed')
 result=[c,0,'inaccessible']
 for(let i=slots.length-1;i>=0;i--)if(slots[i][1]===c)slots.splice(i,1)
 }finally{await p.close()}
 clubs.push(result)
 console.log(c,result[2],slots.filter(r=>r[1]===c).length)
}

const live=['SWTC','RacquetGuys','Tam Heather']
await Promise.all(live.map(check))
await browser.close()
const old=JSON.parse(fs.readFileSync('snapshot.json'))
const checked=now.toISOString()
assert(checked>old.checked)
const refreshed=clubs.filter(r=>r[2]!=='inaccessible').map(r=>r[0])
assert(refreshed.length,'No sources accessible')
const timestamps={}
const dayNumber=t=>Date.parse(new Date(t).toLocaleDateString('sv-SE',{timeZone:'America/Toronto'}))/86400000
const shift=dayNumber(checked)-dayNumber(old.checked)
for(const c of Object.keys(config)){
 if(refreshed.includes(c)){timestamps[c]=checked;continue}
 const prev=old.clubs.find(r=>r[0]===c)
 const last=old.timestamps?old.timestamps[c]:old.checked
 const index=clubs.findIndex(r=>r[0]===c)
 if(index>=0)clubs.splice(index,1)
 if(!prev||prev[2]==='inaccessible'||!last||now-Date.parse(last)>=86400000||prev[1]<shift){
 clubs.push([c,0,'inaccessible']);continue
 }
 timestamps[c]=last
 clubs.push([c,Math.min(days-1,prev[1]-shift),prev[2]])
 for(const [d,name,k,a,b,,rate] of old.slots){
 const day=d-shift
 if(name!==c||day<0||day>=days||day===0&&a<now.getHours()+now.getMinutes()/60)continue
 assert(/^[0-9 ,–-]+$/.test(k)&&Number.isFinite(a+b)&&a>=6&&b<=24&&b-a>=1&&(rate===null||Number.isFinite(rate)))
 slots.push([day,c,k,a,b,true,rate])
 }
}
clubs.sort((a,b)=>a[0].localeCompare(b[0]))
assert.deepEqual(clubs.map(x=>x[0]),Object.keys(config))
slots.sort((a,b)=>a[0]-b[0]||a[5]-b[5]||(weekend(a[0])?Number(a[4]-a[3]<1.5)-Number(b[4]-b[3]<1.5):0)||Math.abs(a[3]-16)-Math.abs(b[3]-16))
assert(slots.length<3000)

fs.writeFileSync('snapshot.json',JSON.stringify({checked,days,clubs,slots,timestamps}))
