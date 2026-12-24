import assert from 'node:assert/strict';
import {normalizeMath,canPrintMath,formulaCommands} from '../lib/math-expression.ts';
import {
  printedCommands, printedPath, drawPrintedText, canPrint, normalizePrinted, naturalCommands,
  itemCommands, letteringCommands, letteringTransform,
} from '../lib/printed-text.ts';
import {CALLIGRAPHY_NIB} from '../lib/calligraphy.ts';

// Older boards can contain vector lettering and formulas.
const style={id:'text',kind:'text',printed:true,x:10,y:20,w:330,h:55,size:3,color:'#2d50ff'};
assert.equal(normalizePrinted(' «Привет» — 2 '),'"Привет" - 2');assert.ok(!canPrint('<script>🙂'));
for(const text of ['Привет мир','Русский Ёжик 123','тест','0123456789','Hello world','АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ','+ - = × ÷ ± (5)']){
 const commands=printedCommands(text,330,55,3);assert.ok(commands.length);for(const c of commands)for(let i=0;i<c.v.length;i++)assert.ok(c.v[i]>=1.5-1e-8&&c.v[i]<=(i%2?53.5:328.5)+1e-8,'Glyph control hull stays inside original ink bounds');
 const item={...style,text};assert.ok(!/NaN|Infinity/.test(printedPath(item)));
 let width,color,strokes=0;const calls=[];const ctx={save(){},restore(){},translate(){},beginPath(){},moveTo(...v){calls.push({op:'M',v});},lineTo(...v){calls.push({op:'L',v});},quadraticCurveTo(...v){calls.push({op:'Q',v});},bezierCurveTo(...v){calls.push({op:'C',v});},stroke(){width=this.lineWidth;color=this.strokeStyle;strokes++;}};drawPrintedText(ctx,item);assert.equal(width,3);assert.equal(color,style.color);assert.equal(strokes,1);assert.deepEqual(calls,printedCommands(text,item.w,item.h,3));
}

for(const source of ['x^{2}+1=0','\\frac{a+b}{c-1}','\\sqrt{x_{1}^{2}+x_{2}^{2}}','\\int_{0}^{1}x^{2}dx','\\sum_{n=1}^{10}n','\\alpha+\\beta\\leq\\pi','\\sqrt[3]{8}','\\frac{1}{\\frac{2}{3}}','[x+1]']){assert.ok(canPrintMath(source),source);const normalized=normalizeMath(source);assert.equal(normalizeMath(normalized),normalized,'Canonical formula is stable');const commands=formulaCommands(normalized,400,120,3,naturalCommands);assert.ok(commands.length);assert.ok(commands.every(c=>c.v.every(Number.isFinite)));}
for(const source of ['','\\frac{}{}','\\sqrt{}','x^{}','\\href{https://evil}{x}','\\html{a}','\\includegraphics{a}','x^{2','x^^2', 'a'.repeat(601),'{'.repeat(30)+'x'+'}'.repeat(30)])assert.equal(canPrintMath(source),false,source);
const probe={...style,text:'\\frac{1}{2}',math:true},calls=[],ctx={save(){},restore(){},translate(){},beginPath(){},moveTo(...v){calls.push({op:'M',v});},lineTo(...v){calls.push({op:'L',v});},quadraticCurveTo(...v){calls.push({op:'Q',v});},bezierCurveTo(...v){calls.push({op:'C',v});},stroke(){assert.equal(this.lineWidth,probe.size);assert.equal(this.strokeStyle,probe.color);}};drawPrintedText(ctx,probe);assert.deepEqual(calls,itemCommands(probe),'SVG and exported PNG use identical formula geometry');

{
const item={id:'typed',kind:'text',printed:true,math:true,calligraphy:true,text:'\\frac{1}{2}',x:10,y:20,w:80,h:100,size:3,color:'#2d50ff'},base=itemCommands(item),nib=letteringCommands(item),m=CALLIGRAPHY_NIB;assert.ok(letteringTransform(item));for(let n=0;n<base.length;n++)for(let j=0;j<base[n].v.length;j+=2){const [x,y]=nib[n].v.slice(j,j+2);assert.ok(Math.abs(m.a*x+m.c*y-base[n].v[j])<1e-8);assert.ok(Math.abs(m.b*x+m.d*y-base[n].v[j+1])<1e-8);}
const exported=[];let transformed=false;const ctx={save(){},restore(){},translate(){},transform(){transformed=true;},beginPath(){},moveTo(...v){exported.push({op:'M',v});},lineTo(...v){exported.push({op:'L',v});},quadraticCurveTo(...v){exported.push({op:'Q',v});},bezierCurveTo(...v){exported.push({op:'C',v});},stroke(){}};drawPrintedText(ctx,item);assert.equal(transformed,true);assert.deepEqual(exported,nib,'Combined calligraphy/math has identical SVG and PNG geometry');
}
console.log('PASS: previously saved lettering, formulas, calligraphy and matching SVG/PNG paths.');
