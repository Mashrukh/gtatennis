/** Combine read-only calendar samples from the same selected day.
 * Each viewport: [day-of-month, first hour, last hour, open hours per court, step].
 * Missing rows or wrong dates fail closed instead of implying no vacancies.
 */
export function blocks(samples,day,step,closingRow,weekend,earliest=6){
 const courts=Array.from({length:samples[0][3].length},()=>new Set())
 const covered=new Set()
 for(const [date,first,last,cols,delta] of samples){
  if(day!==date||delta!==step||!courts.length||cols.length!==courts.length||!(first>=0&&last<=24&&first<=last)||![1,.5].includes(step))throw Error('Check date, columns and step')
  for(let h=first;h<=last;h+=step)covered.add(h)
  cols.forEach((values,i)=>values.forEach(h=>{
   if(!Number.isFinite(h)||h<first||h>last||!Number.isInteger(h/step))throw Error('Unmatched row')
   if(h>=earliest&&(weekend||h+step<=10||h>=18))courts[i].add(h)
  }))
 }
 for(let h=Math.max(earliest,weekend?8:18);h<=closingRow;h+=step)if(!covered.has(h))throw Error('Missing coverage at '+h)
 const result={}
 courts.forEach((set,i)=>{
  const ordered=[...set].sort((a,b)=>a-b)
  while(ordered.length){
   const a=ordered.shift()
   let b=a+step
   while(ordered[0]===b){ordered.shift();b+=step}
   if(b-a>=1)(result[a+'-'+b]??=[]).push(i+1)
  }
 })
 return result
}
