import {blocks} from './verify-grid.mjs'
import {merge} from './merge-courts.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const names=['PRC','Aurora','Blackmore','Supreme','Ajax']
const paths=['Index/9041','Index/10663','Index/10434','Bookings/2468?sId=12734','Index/10661']
const origin='https://app.courtreserve.com'
const urls=paths.map(p=>origin+'/Online/Reservations/'+p)
function encode(samples,i,date){
 const step=i===4?.5:1,last=Math.max(...samples.map(x=>x[2]))
 assert(last>=[22,20,22,22,22.5][i])
 assert(samples.every(x=>x[3].length===[6,6,6,4,4][i]))
 const groups=blocks(samples,date.getUTCDate(),step,last,[0,6].includes(date.getUTCDay()))
 return last+'='+Object.entries(groups).map(([k,v])=>k+':'+v.join('')).join(' ')
}
if(process.argv.includes('--test')){
 for(let i=0;i<5;i++){
  const step=i===4?.5:1,cols=Array.from({length:[6,6,6,4,4][i]},()=>[])
  cols[0]=step===1?[18]:[18,18.5]
  const s=[[1,6,17,cols.map(()=>[]),step],[1,18,23,cols,step]]
  assert.equal(encode(s,i,new Date('2027-01-01')),'23=18-19:1')
  assert.throws(()=>encode(s.slice(0,1),i,new Date('2027-01-01')))
 }
 console.log('Five synthetic evening checks and five incomplete grid rejections passed')
 process.exit(0)
}
const {chromium}=await import('playwright')
const {CF_ACCOUNT_ID:id,CF_BROWSER_TOKEN:token,COURTRESERVE_EMAIL:email,COURTRESERVE_PASSWORD:password}=process.env
assert(/^[a-f0-9]{32}$/.test(id)&&token&&email&&password,'Missing secrets')
const old=JSON.parse(fs.readFileSync('snapshot.json'))
const start=new Date(),today=new Date(start.toLocaleDateString('sv-SE',{timeZone:'America/Toronto'}))
process.on('uncaughtException',err=>{console.error('Failed',err.name,err.stack?.match(/cloud-five[.]mjs:[0-9]+/)?.[0],err.message.match(/Unexpected server response: [0-9]+/)?.[0]||'');process.exit(1)})
const browser=await chromium.connectOverCDP('wss://api.cloudflare.com/client/v4/accounts/'+id+'/browser-run/devtools/browser',{headers:{Authorization:'Bearer '+token}})
const timeout=setTimeout(()=>browser.close().catch(()=>{}),100000)
try{
 const ctx=browser.contexts()[0]
 console.log('Connected to Cloudflare');const page=ctx.pages()[0]||await ctx.newPage()
 page.on('response',r=>{if(r.request().isNavigationRequest())console.log('Navigation',r.status(),new URL(r.url()).hostname==='app.courtreserve.com')})
 await page.goto(urls[4],{waitUntil:'domcontentloaded'})
 const pwd=page.locator('input[type=password]:visible')
 await pwd.waitFor({timeout:25000}).catch(async err=>{
 console.log('Page state',await page.evaluate(()=>[document.readyState,document.body.innerText.length,Array.from(document.querySelectorAll('input')).map(e=>e.type),document.querySelectorAll('iframe').length,/verify you are human|just a moment|access denied|blocked/i.test(document.title+document.body.innerText),/log in|sign in/i.test(document.body.innerText)]))
 throw err
 })
 assert.equal(new URL(page.url()).origin,origin)
 await page.locator('input[type=email]:visible,input[autocomplete=username]:visible,input[placeholder*="email" i]:visible').first().fill(email)
 await pwd.fill(password)
 assert.equal(new URL(page.url()).origin,origin)
 await page.getByRole('button',{name:'Continue',exact:true}).click()
 const selector='[data-scheduler-scroll=body]'
 await page.locator(selector).first().waitFor({timeout:18000})
 console.log('Signed in');const reports=await Promise.all(urls.map(async(url,i)=>{
  const p=await ctx.newPage()
  await p.setViewportSize({width:1440,height:1300});await p.goto(url,{waitUntil:'domcontentloaded'})
  const grid=p.locator(selector).first()
  await grid.waitFor()
  await p.getByRole('button',{name:'Today',exact:true}).click()
  const rows=[]
  for(let d=0;d<old.days;d++){
   if(i===0&&d>2){rows.push('-');continue}
   if(d)await p.getByRole('button',{name:'Next day',exact:true}).click()
   const date=new Date(+today+d*86400000)
   const label=date.toLocaleDateString('en-US',{month:'long',day:'numeric',timeZone:'UTC'})
   await p.waitForFunction(label=>document.body.innerText.split('\n').some(line=>line.trim().endsWith(label)),label)
   await p.waitForTimeout(750)
   const samples=[]
   await grid.evaluate(el=>el.scrollTop=0)
   for(let k=0;k<15;k++){
    await p.waitForTimeout(300)
    const [sample,finished]=await grid.evaluate((el,day)=>{
     const [times,_,...courts]=el.querySelectorAll(':scope > div > div > div')
     const m=new Map([...times.children].filter(e=>e.innerText).map(e=>{
      const [h,min]=e.innerText.toLowerCase().split(':')
      return [e.offsetTop,+h%12+(min.includes('p')?12:0)+(min.startsWith('30')?.5:0)]
     }))
     const hours=[...m.values()]
     const slots=courts.filter(c=>c.clientWidth>30).map(c=>[...c.children].filter(e=>/^Reserve( |$)/.test(e.innerText.trim())).map(e=>m.get(e.offsetTop)))
     const end=el.scrollTop+el.clientHeight>=el.scrollHeight-1
     if(!end)el.scrollTop+=el.clientHeight*.65
     return [[day,hours[0],hours.at(-1),slots,hours[1]-hours[0]],end]
    },date.getUTCDate())
    samples.push(sample)
    if(finished)break
   }
   console.log(names[i],d,samples.map(x=>[x[1],x[2],x[3].length]).join(' '));rows.push(encode(samples,i,date))
  }
  console.log(names[i],rows.length)
  return rows
 }))
 const report=[start.toISOString().slice(0,16)+'Z',...reports[0].map((_,d)=>reports.map(r=>r[d]).join('|'))].join(';')
 const next=merge(old,report)
 if(process.argv.includes('--publish'))fs.writeFileSync('snapshot.json',JSON.stringify(next))
 console.log('Validated',next.checked,next.slots.length)
}finally{clearTimeout(timeout);await browser.close()}

