/**
 * Shaders do objeto 3D da marca ("digitando → check").
 *
 * É um raymarching de esferas e cápsulas fundidas: as três bolas do "digitando"
 * e o check são a MESMA forma, então a passagem de uma para a outra é contínua.
 * Um triângulo só, sem biblioteca: `three` pesaria mais que o resto da página.
 *
 * Cores em espaço linear: CORAL = signal, IRIS = iris, os mesmos do @theme.
 */
export const VERTICE = `#version 300 es
in vec2 a;
void main(){gl_Position=vec4(a,0.,1.);}`;

export const FRAGMENTO = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uA,uB,uC;      // centros das três bolas
uniform vec3 uRaio,uAchata;  // raio e achatamento de cada bola
uniform vec2 uTraco;         // quanto cada traço do check já foi desenhado
uniform float uTubo,uLiga,uZoom;
uniform vec2 uGiro;
out vec4 cor;

const float CHAO=-1.02;
const vec3 CORAL=vec3(1.,.147,.069),IRIS=vec3(.07,.045,.87);

float une(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float bola(vec3 p,vec3 c,float r,float s){
  vec3 q=p-c;float w=1./sqrt(s);q/=vec3(w,s,w);
  return (length(q)-r)*min(w,s);
}
float capsula(vec3 p,vec3 a,vec3 b,float r){
  vec3 pa=p-a,ba=b-a;
  return length(pa-ba*clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.,1.))-r;
}
float cena(vec3 p){
  float d=bola(p,uA,uRaio.x,uAchata.x);
  d=une(d,bola(p,uB,uRaio.y,uAchata.y),uLiga);
  d=une(d,bola(p,uC,uRaio.z,uAchata.z),uLiga);
  if(uTraco.x>.001)d=une(d,capsula(p,uA,mix(uA,uB,uTraco.x),uTubo),uLiga);
  if(uTraco.y>.001)d=une(d,capsula(p,uB,mix(uB,uC,uTraco.y),uTubo),uLiga);
  return d;
}
vec3 normal(vec3 p){
  vec2 e=vec2(1.,-1.)*.0012;
  return normalize(e.xyy*cena(p+e.xyy)+e.yyx*cena(p+e.yyx)+e.yxy*cena(p+e.yxy)+e.xxx*cena(p+e.xxx));
}
float sombra(vec3 p,vec3 l){
  float r=1.,t=.03;
  for(int i=0;i<14;i++){float h=cena(p+l*t);r=min(r,9.*h/t);t+=clamp(h,.05,.3);if(r<.02||t>3.)break;}
  return clamp(r,0.,1.);
}
float oclusao(vec3 p,vec3 n){
  float a=0.,s=1.;
  for(int i=1;i<4;i++){float h=.11*float(i);a+=(h-cena(p+n*h))*s;s*=.6;}
  return clamp(1.-1.5*a,0.,1.);
}
float painel(vec3 r,vec3 d,vec2 s,float b){
  vec3 u=normalize(cross(d,vec3(0,1,0))),v=cross(u,d);float z=dot(r,d);
  if(z<.05)return 0.;
  vec2 q=abs(vec2(dot(r,u),dot(r,v))/z)-s;
  return 1.-smoothstep(-b,b,max(q.x,q.y));
}
// Estúdio: uma luz larga quente em cima e uma faixa iris do lado.
vec3 estudio(vec3 r){
  vec3 c=mix(vec3(.02,.022,.04),vec3(.05,.05,.12),smoothstep(-.4,.9,r.y));
  c+=vec3(1.,.95,.9)*2.6*painel(r,normalize(vec3(-.55,.75,.55)),vec2(.42,.26),.07);
  c+=vec3(.35,.3,1.)*1.7*painel(r,normalize(vec3(.95,.25,-.15)),vec2(.22,.8),.12);
  return c;
}
vec3 pinta(vec3 p,vec3 v){
  vec3 n=normal(p);
  vec3 l=normalize(vec3(-.55,.8,.6)),contra=normalize(vec3(.9,.15,-.45));
  float nv=clamp(dot(n,v),0.,1.),wrap=clamp(dot(n,l)*.62+.38,0.,1.);
  float s=mix(.35,1.,sombra(p+n*.02,l)),a=oclusao(p,n);
  vec3 c=CORAL*(wrap*wrap*1.35*s+.10*a);
  c+=vec3(1.,.05,.02)*.16*pow(1.-abs(dot(n,l)),2.)*a;
  c+=IRIS*1.1*pow(clamp(dot(n,contra)*.6+.4,0.,1.),2.5)*a;
  c+=CORAL*.22*clamp(-n.y,0.,1.)*smoothstep(1.2,0.,p.y-CHAO);
  c+=estudio(reflect(-v,n))*(.045+.95*pow(1.-nv,5.))*mix(.5,1.,a);
  return c;
}
vec3 tom(vec3 c){c=c/(1.+c*.18);return pow(clamp(c,0.,1.),vec3(1./2.2));}

void main(){
  float menor=min(uRes.x,uRes.y);
  vec2 uv=(gl_FragCoord.xy*2.-uRes)/menor;
  float px=2./menor;
  vec3 alvo=vec3(0.,-.06,0.),olho=vec3(0.,.35,uZoom);
  float cy=cos(uGiro.x),sy=sin(uGiro.x),cx=cos(uGiro.y),sx=sin(uGiro.y);
  mat3 giro=mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy)*mat3(1.,0.,0.,0.,cx,sx,0.,-sx,cx);
  olho=giro*(olho-alvo)+alvo;
  vec3 w=normalize(alvo-olho),u=normalize(cross(w,vec3(0,1,0))),vv=cross(u,w);
  float foco=3.6;
  vec3 rd=normalize(uv.x*u+uv.y*vv+foco*w);

  // Fora da esfera que envolve a forma não há o que marchar.
  float b=dot(olho,rd),disc=b*b-(dot(olho,olho)-4.6);
  vec4 soma=vec4(0.);
  float t=0.,melhor=1e3;vec3 pertinho=vec3(0.);bool bateu=false;
  if(disc>0.){
    t=max(-b-sqrt(disc),0.);float fim=-b+sqrt(disc);
    for(int i=0;i<64;i++){
      vec3 p=olho+rd*t;float d=cena(p),k=d/(px*t/foco);
      if(k<melhor){melhor=k;pertinho=p;}
      // Bem abaixo de um pixel: um limite maior engoliria a faixa que suaviza a borda.
      if(k<.06){bateu=true;break;}
      t+=d*.92;if(t>fim)break;
    }
  }
  // Cobertura pela menor distância ao raio: serrilhado some sem multisampling.
  float cobre=bateu?1.:clamp(1.-melhor,0.,1.);
  if(cobre>0.)soma=vec4(tom(pinta(bateu?olho+rd*t:pertinho,-rd)),1.)*cobre;

  if(cobre<1.&&rd.y<0.){
    vec3 p=olho+rd*((CHAO-olho.y)/rd.y);
    // O brilho do chão morre antes da borda do canvas, para não aparecer um corte.
    float borda=smoothstep(1.,.45,abs(gl_FragCoord.x*2./uRes.x-1.))*smoothstep(-1.,-.66,uv.y);
    float queda=exp(-dot(p.xz,p.xz)*.34);
    if(queda*borda>.004){
      float d0=cena(p);
      vec3 luz=CORAL*.55*exp(-max(d0,0.)*2.6)*smoothstep(0.,.35,d0);
      vec3 rr=reflect(rd,vec3(0,1,0));float tr=.02;bool achou=false;
      for(int i=0;i<26;i++){float d=cena(p+rr*tr);if(d<.006){achou=true;break;}tr+=d;if(tr>3.6)break;}
      if(achou)luz+=pinta(p+rr*tr,-rr)*exp(-tr*1.15)*.42;
      vec3 c=tom(luz*queda)*borda;
      soma+=vec4(c,clamp(max(c.r,max(c.g,c.b))*1.25,0.,1.))*(1.-cobre);
    }
  }
  cor=soma;
}`;
