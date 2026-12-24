import {readBounded} from "@/lib/board-wire";
import {env} from "cloudflare:workers";
import {requireBoardAccess,allowedAccessOrigin} from "@/lib/board-access";
import {decodeStroke,MAX_STROKE_POINTS} from "@/lib/stroke-codec";
import {writeBoard} from "@/lib/board-batch";

export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const denied=await requireBoardAccess(request,env);
  if(denied)return denied;
  const {id}=await context.params;
  if(!/^[a-f0-9]{32}$/.test(id))return Response.json({error:"Доска не найдена"},{status:404});
  if(!allowedAccessOrigin(request))return Response.json({error:"Недопустимый источник"},{status:403});
  const limit = MAX_STROKE_POINTS*8+4096;
  if(Number(request.headers.get("content-length"))>limit)
    return Response.json({error:"Слишком большой штрих"},{status:413});
  try{
    const bytes = await readBounded(request, limit);
    if (!bytes) return Response.json({error:"Слишком большой штрих"},{status:413});
    const item=decodeStroke(bytes);
    const meta=request.headers.get("X-Board-Command");
    const {operationId,expected,generation}=meta?JSON.parse(meta):{};
    return writeBoard(env.DB!,id,{op:"put",item,operationId,expected,generation},env.ROOM_EVENTS);
  }catch{return Response.json({error:"Повреждённый штрих"},{status:400});}
}
