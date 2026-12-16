const VERSION='V4.9-leads';
const SERVICES=['AI Sales Agent','GEO / SEO','AI Business Website','AI Automation','Not sure','Privacy request'];
const BUDGETS=['Not sure','Under $500','$500–$1,999','$2,000–$4,999','$5,000+'];
const SQL=`INSERT INTO leads (company_name,website,email,country,service,budget,message,source,lead_score,status,marketing_consent)
SELECT ?,?,?,?,?,?,?,?,?,?,0
WHERE (SELECT COUNT(*) FROM leads WHERE email=? AND created_at >= datetime('now','-1 day')) < 3
AND (SELECT COUNT(*) FROM leads WHERE created_at >= datetime('now','-1 hour')) < 100`;
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
function configured(env){return !!(typeof env.DB?.prepare==='function'&&env.TURNSTILE_SECRET_KEY&&env.TURNSTILE_SITE_KEY);}
function text(x,n){return typeof x==='string'&&x.length<=n?x.trim():null;}
export async function onRequestGet({env}){
 if(!configured(env))return json({version:VERSION,ready:false},503);
 try{await env.DB.prepare('SELECT id FROM leads LIMIT 0').run();return json({version:VERSION,ready:true,siteKey:env.TURNSTILE_SITE_KEY});}
 catch{console.error('lead_setup_failed');return json({version:VERSION,ready:false},503);}
}
export async function onRequestPost({env,request}){
 if(!configured(env))return json({error:'Inquiry service unavailable.'},503);
 const origin=new URL(request.url);
 if(request.headers.get('Origin')!==origin.origin)return json({error:'Please submit from our website.'},403);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return json({error:'Invalid request.'},415);
 let body;try{const reader=request.body.getReader(),dec=new TextDecoder();let raw='',size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>12000){await reader.cancel();return json({error:'Request too large.'},413);}raw+=dec.decode(value,{stream:true});}body=JSON.parse(raw+dec.decode());}catch{return json({error:'Invalid request.'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body)||body.consent!==true)return json({error:'Please acknowledge the data notice.'},400);
 const company=text(body.company,120),site=text(body.website,300),email=text(body.email,254)?.toLowerCase(),country=text(body.country,80),service=text(body.service,80),budget=text(body.budget,40),note=text(body.message,1000),token=text(body.token,2048);
 if([company,site,email,country,service,budget,note,token].some(x=>x==null)||!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!SERVICES.includes(service)||!BUDGETS.includes(budget)||!token)return json({error:'Please check your form fields.'},400);
 if(service!=='Privacy request'&&(!company||!site))return json({error:'Company and website are required.'},400);
 let website='';if(site){try{const u=new URL(site);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||!u.hostname.includes('.'))throw 0;website=u.origin+u.pathname;if(website.length>300)throw 0;}catch{return json({error:'Enter a valid public website URL beginning with https:// or http://.'},400);}}
 if(!Array.isArray(body.answers)||!(body.answers.length===0||body.answers.length===6)||body.answers.some(x=>!['yes','no','unknown'].includes(x)))return json({error:'Invalid assessment answers.'},400);
 const assessment=body.answers.length===6?'\nSelf-assessment answers (not verified): '+body.answers.join(', '):'';
 const score=service==='Privacy request'?0:Math.min(100,20+(['Not sure','Under $500','$500–$1,999','$2,000–$4,999','$5,000+'].indexOf(budget)*15)+(service==='Not sure'?0:10)+(note.length>=30?10:0));
 try{
  const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:request.headers.get('CF-Connecting-IP')||undefined}),signal:AbortSignal.timeout(10000)});
  const verified=await check.json();if(!check.ok||!verified.success||verified.hostname!==origin.hostname||verified.action!=='lead_submit')return json({error:'Verification failed. Please verify again.'},403);
  let source=service==='Privacy request'?'privacy_request':'geo_audit';
  if(service!=='Privacy request'&&typeof body.socialPost==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.socialPost)){
    try{const p=await env.DB.prepare('SELECT id,platform FROM social_posts WHERE id=? AND text IS NOT NULL').bind(body.socialPost).first();if(p&&['linkedin','facebook','x'].includes(p.platform))source='social:'+p.platform+':'+p.id;}catch{console.error('social_attribution_unavailable');}
  }
  const result=await env.DB.prepare(SQL).bind(company,website,email,country,service,budget,note+assessment,source,score,service==='Privacy request'?'privacy_request':'new',email).run();
  if(!result.success)throw new Error('write failed');
  if(result.meta.changes!==1)return json({error:'Submission limit reached. Please try again later.'},429);
  return json({ok:true,message:'Your request has been saved. Thank you.'},201);
 }catch{console.error('lead_submission_failed');return json({error:'Unable to save your request. Please try again later.'},503);}
}
