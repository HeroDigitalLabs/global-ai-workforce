const VERSION='V5.0-live-audit';
const MODEL='@cf/meta/llama-4-scout-17b-16e-instruct';
const DAILY_LIMIT=20, IP_LIMIT=3;
const CHECKS=[
 ['document-title','Page title','Add a clear, descriptive page title.'],
 ['meta-description','Meta description','Write a concise, accurate page description.'],
 ['is-crawlable','Indexing directives','Review noindex directives and intended public access.'],
 ['robots-txt','robots.txt validity','Review robots.txt syntax and crawler rules.'],
 ['canonical','Canonical URL','Check the canonical URL points to the intended page.'],
 ['image-alt','Image alternative text','Add meaningful alternative text to informative images.'],
 ['link-text','Descriptive link text','Use descriptive link labels.'],
 ['crawlable-anchors','Crawlable links','Use accessible HTML links to important pages.']
];
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
function configured(env){return !!(env.DB?.prepare&&env.AI?.run&&env.TURNSTILE_SECRET_KEY&&env.TURNSTILE_SITE_KEY);}
// Only a public DNS hostname and its homepage are accepted. Never fetch user-provided URLs from this Worker.
function homepage(input){
 if(typeof input!=='string'||input.length>300)throw Error('Enter a public website address.');
 let s=input.trim();if(!/^[a-z][a-z0-9+.-]*:\/\//i.test(s))s='https://'+s;
 const u=new URL(s),h=u.hostname.toLowerCase();
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port||h.length>253||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(h)||/\.(local|localhost|internal|lan|home|test|invalid|onion|example|arpa|alt)$/.test(h)||h.endsWith('.localdomain'))throw Error('Enter a public domain name, not an IP address or private host.');
 return u.origin+'/';
}
function pct(v){return typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1?Math.round(v*100):null;}
function extract(data){
 const l=data?.lighthouseResult;if(!l||l.runtimeError||!l.categories)throw Error('scan_incomplete');
 const seo=pct(l.categories.seo?.score),performance=pct(l.categories.performance?.score);
 if(seo===null&&performance===null)throw Error('scan_incomplete');
 const checks=CHECKS.map(([id,label,advice])=>{const a=l.audits?.[id];const p=pct(a?.score);const status=p===null||['notApplicable','manual','informative','error'].includes(a?.scoreDisplayMode)?'unknown':p===100?'pass':'improve';return {id,label,status,advice:status==='improve'?advice:null};});
 return {seo,performance,checks,scannedAt:typeof l.fetchTime==='string'?l.fetchTime.slice(0,40):null,finalUrl:typeof(l.finalDisplayedUrl||l.finalUrl)==='string'?(l.finalDisplayedUrl||l.finalUrl).slice(0,300):null};
}
function fallback(result){const bad=result.checks.filter(c=>c.status==='improve');const out=bad.slice(0,4).map(c=>c.advice);if(result.performance!==null&&result.performance<90)out.push('Review the mobile performance report to identify slow resources and rendering bottlenecks.');if(!out.length)out.push('No issue was identified in the selected checks; verify the full report and indexing data before drawing conclusions.');out.push('Review original product content, company identity, buyer questions and evidence separately; these are not measured by this scan.');return out.join('\n');}
async function aiAdvice(env,result){
 const evidence={seo:result.seo,performance:result.performance,checks:result.checks.map(({label,status})=>({label,status}))};
 try{
 const r=await env.AI.run(MODEL,{messages:[{role:'system',content:'You are a website audit assistant. Based only on supplied Lighthouse observations, write 3 concise English improvement priorities in plain text, max 150 words. Distinguish unknown from failed checks. Do not invent facts, rankings, customers, or ROI. Do not claim GEO visibility was measured. No markdown links.'},{role:'user',content:JSON.stringify(evidence)}],max_tokens:260,temperature:0.2});
 const t=typeof r?.response==='string'?r.response.trim():'';if(t&&t.length<=1800)return {advice:t,adviceSource:'AI-assisted suggestions'};
 }catch{console.warn('audit_ai_unavailable');}
 return {advice:fallback(result),adviceSource:'Rule-based suggestions'};
}
async function readBody(req){const reader=req.body?.getReader();if(!reader)throw Error();let size=0,s='';const dec=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>6500){await reader.cancel();throw Error();}s+=dec.decode(value,{stream:true});}return JSON.parse(s+dec.decode());}
async function dailyHash(secret,day,ip){const enc=new TextEncoder();const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=await crypto.subtle.sign('HMAC',key,enc.encode(day+'|'+ip));return Array.from(new Uint8Array(sig),x=>x.toString(16).padStart(2,'0')).join('');}
async function mark(env,id,status,code=null,r=null){await env.DB.prepare('UPDATE website_audit_runs SET status=?, error_code=?, seo_score=?, performance_score=? WHERE id=?').bind(status,code,r?.seo??null,r?.performance??null,id).run();}
export async function onRequestGet({env}){if(!configured(env))return json({version:VERSION,ready:false},503);try{await env.DB.prepare('SELECT id FROM website_audit_runs LIMIT 0').run();return json({version:VERSION,ready:true,siteKey:env.TURNSTILE_SITE_KEY,psiKeyConfigured:!!env.PSI_API_KEY});}catch{return json({version:VERSION,ready:false},503);}}
export async function onRequestPost({env,request}){
 if(!configured(env))return json({error:'Scan service not configured.'},503);
 const origin=new URL(request.url);if(request.headers.get('Origin')!==origin.origin)return json({error:'Please use our website.'},403);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return json({error:'Invalid request.'},415);
 let body,site;try{body=await readBody(request);if(!body||body.consent!==true||typeof body.token!=='string'||!body.token||body.token.length>2048)throw Error();site=homepage(body.website);}catch{return json({error:'Enter a public website address and acknowledge the scan notice.'},400);}
 try{
 const v=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:body.token,remoteip:request.headers.get('CF-Connecting-IP')||undefined}),signal:AbortSignal.timeout(10000)});
 const check=await v.json();if(!v.ok||!check.success||check.hostname!==origin.hostname||check.action!=='website_audit')return json({error:'Verification failed. Please verify again.'},403);
 }catch{return json({error:'Verification service unavailable. Try again later.'},503);}
 const day=new Date().toISOString().slice(0,10),id=crypto.randomUUID();
 try{
 const hash=await dailyHash(env.TURNSTILE_SECRET_KEY,day,request.headers.get('CF-Connecting-IP')||'unknown');
 // One atomic insert enforces daily limits, including failed attempts. No submitted URL or raw IP is stored.
 const res=await env.DB.prepare(`INSERT INTO website_audit_runs(id,run_day,ip_hash,status) SELECT ?,?,?,'running'
 WHERE (SELECT COUNT(*) FROM website_audit_runs WHERE run_day=?) < ?
 AND (SELECT COUNT(*) FROM website_audit_runs WHERE run_day=? AND ip_hash=?) < ?
 AND (SELECT COUNT(*) FROM website_audit_runs WHERE status='running' AND created_at>=datetime('now','-3 minutes')) < 3`).bind(id,day,hash,day,DAILY_LIMIT,day,hash,IP_LIMIT).run();
 if(!res.success||res.meta.changes!==1)return json({error:'Scan capacity reached. Try again later or request a consultation below.'},429);
 }catch{console.error('audit_quota_db_error');return json({error:'Scan service temporarily unavailable.'},503);}
 let result;
 try{
 const url=new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');url.searchParams.set('url',site);url.searchParams.set('strategy','mobile');url.searchParams.append('category','seo');url.searchParams.append('category','performance');url.searchParams.set('locale','en');url.searchParams.set('fields','lighthouseResult(finalUrl,finalDisplayedUrl,fetchTime,runtimeError,categories,audits)');if(env.PSI_API_KEY)url.searchParams.set('key',env.PSI_API_KEY);
 const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(65000),headers:{Accept:'application/json'}});
 if(!response.ok){const code='psi_http_'+response.status;await mark(env,id,'error',code);console.warn('website_audit_failed',code);return json({error:response.status===429?'Google scan quota is temporarily limited. Try later or request a consultation.':'Google could not complete the scan. Check the public URL or try again later.'},response.status===429?429:502);}
 // Limit the size of external data before parsing.
 const reader=response.body.getReader();let n=0,raw='';const dec=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>6500000){await reader.cancel();throw Error('scan_response_too_large');}raw+=dec.decode(value,{stream:true});}
 result=extract(JSON.parse(raw+dec.decode()));
 }catch(e){const code=['scan_incomplete','scan_response_too_large'].includes(e?.message)?e.message:e?.name==='TimeoutError'?'psi_timeout':'psi_scan_error';try{await mark(env,id,'error',code);}catch{}console.warn('website_audit_failed',code);return json({error:'A live scan could not be completed. No score was estimated. Try later or use the consultation form.'},502);}
 const advice=await aiAdvice(env,result);
 try{await mark(env,id,'completed',null,result);}catch{console.error('audit_result_db_error');}
 return json({ok:true,source:'Google PageSpeed Insights / Lighthouse (mobile lab test)',website:site,...result,...advice});
}
