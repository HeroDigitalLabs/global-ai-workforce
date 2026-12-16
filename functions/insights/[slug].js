import {esc,validSlug,page,unavailable,cta} from '../_lib/insights.js';
export async function onRequestGet({env,params}){
 const slug=params.slug;
 const notFound=()=>page('Guide not found','This guide is not available.','/insights','<h1>Guide not found</h1><p><a href="/insights">Browse published guides</a></p>',404,true);
 if(!validSlug(slug))return notFound();
 try{
 const row=await env.DB.prepare("SELECT title,description,content,category,published_at FROM geo_content WHERE slug=? AND status='published' AND published_at IS NOT NULL AND title IS NOT NULL AND content IS NOT NULL").bind(slug).first();
 if(!row)return notFound();
 const body=`<p><a href="/insights">All guides</a></p><article><p class="eyebrow">${esc(row.category)}</p><h1>${esc(row.title)}</h1><p class="muted">Published ${esc(row.published_at.slice(0,10))} · AI-assisted educational guide</p><div class="article-text">${esc(row.content)}</div></article>${cta}`;
 return page(row.title,row.description,'/insights/'+slug,body);
 }catch(e){console.error('insights_article_failed',String(e?.message||e));return unavailable('/insights/'+slug);}
}
