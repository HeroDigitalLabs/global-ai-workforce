const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function onRequest({request,env,params}) {
  if(!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
  const id=String(params.id||'');
  if(!UUID.test(id)) return new Response('Not found',{status:404});
  let row;try {
    row=await env.DB.prepare('SELECT id,platform FROM social_posts WHERE id=? AND text IS NOT NULL').bind(id).first();
    if(row && request.method==='GET') await env.DB.prepare('UPDATE social_posts SET visits=visits+1 WHERE id=?').bind(id).run();
  } catch(e) { console.error('social_tracking_unavailable'); }
  const dest=new URL('/geo-audit.html',request.url);
  if(row){dest.searchParams.set('sp',id);dest.searchParams.set('utm_source',row.platform);dest.searchParams.set('utm_medium','organic_social');dest.searchParams.set('utm_campaign','ai_workforce');}
  return new Response(null,{status:302,headers:{Location:dest.toString(),'Cache-Control':'no-store','X-Robots-Tag':'noindex','Referrer-Policy':'no-referrer'}});
}
