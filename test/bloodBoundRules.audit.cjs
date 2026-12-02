const fs=require('node:fs');
const {cases}=require('./bloodBoundCases.cjs');
const results=cases.map(({name,fn})=>{try{fn();return {name,pass:true};}catch(error){return {name,pass:false,error:error.stack};}});
const report={date:new Date().toISOString(),method:'Production authoritative engine and transport, deterministic scenarios; no duplicate game rules.',passed:results.filter(r=>r.pass).length,failed:results.filter(r=>!r.pass).length,results};
fs.writeFileSync(require('node:path').join(__dirname,'../docs/blood-bound-audit-results.json'),JSON.stringify(report,null,2)+'\n');
for(const r of results)console.log(`${r.pass?'PASS':'FAIL'} ${r.name}${r.error?'\n'+r.error:''}`);
console.log(`${report.passed} passed; ${report.failed} failed`);process.exitCode=report.failed?1:0;
