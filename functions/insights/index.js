import {esc,validSlug,page,unavailable,cta} from '../_lib/insights.js';
export async function onRequestGet({env}){
 try{
 const {results}=await env.DB.prepare("SELECT slug,title,description,category,published_at FROM geo_content WHERE status='published' AND published_at IS NOT NULL AND title IS NOT NULL AND content IS NOT NULL ORDER BY published_at DESC,id DESC LIMIT 100").all();
 const rows=results.filter(r=>validSlug(r.slug));
 const cards=rows.map(r=>`<article class="panel"><p class="eyebrow">${esc(r.category)}</p><h2><a href="/insights/${esc(r.slug)}">${esc(r.title)}</a></h2><p class="muted">${esc(r.description)}</p></article>`).join('');
 return page('Business AI insights','Practical guides to AI sales, automation and search readiness.','/insights',`<p class="eyebrow">Knowledge center</p><h1>Business AI insights</h1><p class="muted">Practical buyer guides and implementation considerations.</p>${cards||'<p>No published guides yet. Check back for new articles.</p>'}${cta}`,200,!rows.length);
 }catch(e){console.error('insights_list_failed',String(e?.message||e));return unavailable('/insights');}
}
