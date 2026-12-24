import {requireBoardAccess} from "@/lib/board-access";
import {env} from 'cloudflare:workers';
export async function GET(request:Request,context:{params:Promise<{id:string;asset:string}>}){
 const denied=await requireBoardAccess(request,env);if(denied)return denied;
 const {id,asset}=await context.params;if(!/^[a-f0-9]{32}$/.test(id)||!/^[a-f0-9]{32}$/.test(asset))return new Response('Not found',{status:404});
 const row=await env.DB!.prepare('SELECT mime FROM assets WHERE room=? AND id=? AND pending=0').bind(id,asset).first<{mime:string}>();if(!row||!env.BUCKET)return new Response('Not found',{status:404});
 const object=await env.BUCKET.get(`${id}/${asset}`);if(!object)return new Response('Not found',{status:404});
 const headers={'Content-Type':row.mime,'Cache-Control':'private, max-age=3600','ETag':object.httpEtag,'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
 if(request.headers.get('if-none-match')===object.httpEtag)return new Response(null,{status:304,headers});return new Response(object.body,{headers});
}
