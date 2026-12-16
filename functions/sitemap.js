import {BASE,esc,validSlug} from './_lib/insights.js';
export async function onRequestGet({env}){
 try{
 const {results}=await env.DB.prepare("SELECT slug,published_at FROM geo_content WHERE status='published' AND published_at IS NOT NULL AND title IS NOT NULL AND content IS NOT NULL ORDER BY id LIMIT 49990").all();
 const rows=results.filter(r=>validSlug(r.slug));
 const paths=['/','/geo-audit.html',...(rows.length?['/insights']:[])];
 const staticUrls=paths.map(p=>`<url><loc>${esc(BASE+p)}</loc></url>`);
 const articles=rows.map(r=>`<url><loc>${esc(BASE+'/insights/'+r.slug)}</loc>${/^\d{4}-\d{2}-\d{2}/.test(r.published_at)?`<lastmod>${esc(r.published_at.slice(0,10))}</lastmod>`:''}</url>`);
 return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...staticUrls,...articles].join('')}</urlset>`,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch(e){console.error('sitemap_failed',String(e?.message||e));return new Response('Temporarily unavailable',{status:503});}
}
