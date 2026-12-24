import {readBounded} from '@/lib/board-wire';
import {env} from 'cloudflare:workers';
import {accessConfigured,allowedAccessOrigin,hasBoardAccess,verifyBoardPassword,createBoardSession,boardSessionCookie,accessAttemptKey} from '@/lib/board-access';
const json=(value:unknown,status=200,headers:Record<string,string>={})=>Response.json(value,{status,headers:{'Cache-Control':'no-store',...headers}});
export async function GET(request:Request){if(!accessConfigured(env))return json({authorized:false,error:'Доступ к доске временно недоступен'},503);return json({authorized:await hasBoardAccess(request,env)});}
export async function POST(request:Request){
 if(!allowedAccessOrigin(request))return json({error:'Недопустимый источник'},403);
 if(!accessConfigured(env)||!env.DB)return json({error:'Доступ к доске временно недоступен'},503);
 if(Number(request.headers.get('content-length'))>512)return json({error:'Слишком длинный пароль'},413);
 try{
  const raw = await readBounded(request,512);
  if (!raw) return json({error:'Слишком длинный пароль'},413);
  const data = JSON.parse(new TextDecoder().decode(raw));
  if(typeof data.password!=='string'||!data.password.trim()||data.password.length>128)return json({error:'Введите пароль'},400);
  const period=900000,window=Math.floor(Date.now()/period),key=await accessAttemptKey(request,env),attempt=await env.DB.prepare('INSERT INTO access_attempts(key,window_start,used) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET window_start=excluded.window_start,used=CASE WHEN access_attempts.window_start=excluded.window_start THEN access_attempts.used+1 ELSE 1 END RETURNING used').bind(key,window).first<{used:number}>();
  if(attempt&&attempt.used>20)return json({error:'Слишком много попыток. Попробуйте позже.'},429,{'Retry-After':String(Math.ceil((period-Date.now()%period)/1000))});
  if(!await verifyBoardPassword(data.password.trim(),env))return json({error:'Неверный пароль. Попробуйте ещё раз.'},401);
  const token=await createBoardSession(env);await env.DB.prepare('DELETE FROM access_attempts WHERE window_start<?').bind(window-96).run();return json({authorized:true},200,{'Set-Cookie':boardSessionCookie(request,token)});
 }catch{return json({error:'Не удалось открыть доску. Попробуйте ещё раз.'},400);}
}
export async function DELETE(request:Request){if(!allowedAccessOrigin(request))return json({error:'Недопустимый источник'},403);return json({authorized:false},200,{'Set-Cookie':boardSessionCookie(request,'',true)});}
