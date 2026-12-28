/**
 * Shaders dos blocos. Material, luzes e cores são os do objeto 3D da home
 * (`_home/sinal/shader.ts`): coral = signal, iris = iris, em espaço linear.
 */

const COMUM = `
precision highp float;
precision highp sampler2DShadow;
uniform mat4 uLuz;
uniform sampler2DShadow uSombra;
uniform sampler2D uAltura;
uniform vec4 uPlanta;   // canto e tamanho do chão visto de cima
uniform float uTeto,uDia;
uniform float uCheio;   // 1 = o que se vê de cima vai até o chão, 0 = há blocos no ar
uniform vec2 uTela;
const vec3 CORAL=vec3(1.,.147,.069),IRIS=vec3(.07,.045,.87);
const vec3 LUZ=normalize(vec3(-.55,.8,.6));

float sombra(vec3 p){
  vec4 q=uLuz*vec4(p,1.);
  vec3 s=q.xyz*.5+.5;
  if(s.x<0.||s.x>1.||s.y<0.||s.y>1.||s.z>1.)return 1.;
  vec2 px=1./vec2(textureSize(uSombra,0));
  float soma=0.;
  for(int i=0;i<12;i++){
    float a=float(i)*2.4,r=sqrt((float(i)+.5)/12.)*RAIO_SOMBRA;
    soma+=texture(uSombra,vec3(s.xy+vec2(cos(a),sin(a))*r*px,s.z-.0015));
  }
  return soma/12.;
}
// Quanto do céu chega a este ponto: compara com a altura média da vizinhança, vista de cima.
float ceu(vec3 p,vec3 n){
  float tapado=0.;
  for(int i=0;i<3;i++){
    float lod=2.+float(i)*1.2;
    float raio=.22*pow(2.3,float(i));
    vec2 uv=(p.xz+n.xz*raio-uPlanta.xy)/uPlanta.zw;
    float h=textureLod(uAltura,uv,lod).r*uTeto;
    tapado+=clamp((h-p.y-n.y*.05)/(raio*2.),0.,1.);
  }
  return 1.-tapado/3.;
}
vec3 tom(vec3 c){c=c/(1.+c*.18);return pow(clamp(c,0.,1.),vec3(1./2.2));}
// Tudo some antes da borda do canvas, para não aparecer um corte.
float borda(float lados,float base,float alto){
  vec2 t=gl_FragCoord.xy/uTela;
  return smoothstep(0.,lados,min(t.x,1.-t.x))*smoothstep(0.,base,t.y)*smoothstep(0.,alto,1.-t.y);
}
`;

export const VERTICE_BLOCO = `#version 300 es
layout(location=0) in vec3 aCanto;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aCentro;
layout(location=3) in vec3 aMeio;
layout(location=4) in vec4 aTinta;
uniform mat4 uMatriz;
uniform float uEspelho;
out vec3 vP,vN,vL;
out vec4 vTinta;
out float vLargo;         // largura da frente, em alturas
const float RAIO=.075;
void main(){
  // Bloco grande pede canto mais redondo. Nos de tamanho comum nada muda.
  float menor=min(aMeio.x,min(aMeio.y,aMeio.z)),r=min(RAIO+max(0.,menor-.6)*.45,menor);
  vP=aCentro+aCanto*(aMeio-r)+aNormal*r;
  vN=aNormal;
  vL=(vP-aCentro)/aMeio;
  vTinta=aTinta;
  vLargo=aMeio.x/aMeio.y;
  vec3 p=vP;
  if(uEspelho>.5)p.y=-p.y;
  gl_Position=uMatriz*vec4(p,1.);
}`;

export const FRAGMENTO_BLOCO = `#version 300 es
${COMUM.replace("RAIO_SOMBRA", "2.6")}
in vec3 vP,vN,vL;
in vec4 vTinta;
in float vLargo;
uniform vec3 uOlho;
uniform vec4 uCena;        // centro e raio do que está em cena
uniform float uEspelho;
uniform sampler2D uRotulos;
out vec4 cor;

// O que está impresso na frente do bloco. A folha tem quatro rótulos por linha, de 512 por 128.
float impresso(){
  vec2 grade=vec2(textureSize(uRotulos,0))/vec2(512.,128.);
  float i=max(floor(vTinta.w)-1.,0.);
  vec2 uv=vec2(mod(i,4.)+.5+vL.x*vLargo*.125,floor(i*.25)+.5-vL.y*.5)/grade;
  return texture(uRotulos,uv,-.5).r*fract(vTinta.w)*step(1.,vTinta.w)*step(.7,vN.z);
}

float janela(vec2 q,vec2 c,vec2 s,float b){
  vec2 d=abs(q-c)-s;
  return (1.-smoothstep(-b,b,d.x))*(1.-smoothstep(-b,b,d.y));
}
// Estúdio com as luzes perto da cena: o reflexo escorrega de um bloco para o outro,
// como em uma parede de vidro, em vez de pintar cada face de uma cor só.
vec3 estudio(vec3 p,vec3 r){
  vec3 o=(p-uCena.xyz)/uCena.w;
  vec3 c=mix(vec3(.02,.022,.04),vec3(.05,.05,.12),smoothstep(-.4,.9,r.y));
  if(r.z>.05){
    vec2 q=o.xy+r.xy*((3.-o.z)/r.z);
    q=vec2(q.x*.94+q.y*.34,q.y*.94-q.x*.34);
    c+=vec3(1.,.95,.92)*(1.5*janela(q,vec2(-1.55,.7),vec2(.5,2.4),.34)+.55*janela(q,vec2(-.35,.7),vec2(.12,2.4),.16));
  }
  if(r.y>.05){
    vec2 q=o.xz+r.xz*((2.4-o.y)/r.y);
    c+=vec3(1.,.96,.92)*2.2*janela(q,vec2(-.9,.9),vec2(1.3,.8),.4);
  }
  if(r.x>.05){
    vec2 q=o.zy+r.zy*((2.2-o.x)/r.x);
    c+=vec3(.36,.3,1.)*1.6*janela(q,vec2(-.2,.5),vec2(.8,1.5),.7);
  }
  return mix(c,c+vec3(.5,.51,.56)*smoothstep(-.3,.8,r.y),uDia);
}
void main(){
  vec3 n=normalize(vN),v=normalize(uOlho-vP);
  // De dia os blocos chegam mais perto do alto do canvas.
  float some=borda(.04,uEspelho>.5?.2:.04,mix(.14,.05,uDia));
  if(vTinta.z>.5){
    // Lugar vazio: uma marca clara no chão, que só recebe sombra.
    float claro=mix(.55,1.,sombra(vP+n*.02))*mix(.6,1.,ceu(vP,vec3(0.,1.,0.)));
    cor=uEspelho>.5?vec4(0.):vec4(tom(vec3(.82,.83,.92)*mix(.85,1.,claro)),1.)*some;
    return;
  }
  vec3 o=(vP-uCena.xyz)/uCena.w;
  vec3 l=normalize(vec3(-1.5,2.3,2.4)-o),contra=normalize(vec3(.9,0.,-.45));
  float coral=vTinta.x,clarao=vTinta.y;
  float nv=clamp(dot(n,v),0.,1.),wrap=clamp(dot(n,l)*.62+.38,0.,1.);
  float luz=sombra(vP+n*.03),s=mix(.3,1.,luz),a=mix(1.,ceu(vP,n),mix(.6,1.,uCheio));
  float queda=1.15/(1.+.16*dot(vec3(-1.5,2.3,2.4)-o,vec3(-1.5,2.3,2.4)-o)*.35);
  vec3 base=mix(vec3(.085,.06,.86),CORAL,coral);
  vec3 c=base*(wrap*wrap*1.9*queda*s+mix(.1,.42,uDia)*a);
  c+=mix(vec3(.1,.03,.5),vec3(1.,.05,.02),coral)*.16*pow(1.-abs(dot(n,l)),2.)*a;
  c+=IRIS*1.25*pow(clamp(dot(n,contra)*.6+.4,0.,1.),2.5)*a;
  c+=CORAL*.3*clamp(.35-n.y,0.,1.)*exp(-vP.y*1.6)*a;
  float f=.05+.95*pow(1.-nv,5.);
  c+=estudio(vP,reflect(-v,n))*f*mix(.35,1.,a)*mix(.55,1.,luz)*1.25;
  c+=vec3(1.,.95,.9)*pow(clamp(dot(n,normalize(l+v)),0.,1.),70.)*.55*luz;
  c=c*(1.+min(clarao,0.))+base*max(clarao,0.)*.9;
  c=mix(c,vec3(1.08,1.06,1.1)*(.5+.5*luz),impresso());
  if(uEspelho>.5){
    vec3 t=tom(c)*exp(-vP.y*.8)*.42*some;
    cor=vec4(t,clamp(max(t.r,max(t.g,t.b))*1.25,0.,1.));
    return;
  }
  cor=vec4(tom(c),1.)*some;
}`;

/** Só a altura, vista de cima: é dela que sai a sombra suave entre os blocos. */
export const FRAGMENTO_ALTURA = `#version 300 es
precision highp float;
in vec3 vP,vN,vL;
in vec4 vTinta;
uniform float uTeto;
out vec4 cor;
void main(){cor=vec4(clamp(vP.y/uTeto,0.,1.),0.,0.,1.);}`;

export const FRAGMENTO_NADA = `#version 300 es
precision highp float;
in vec3 vP,vN,vL;
in vec4 vTinta;
void main(){}`;

export const VERTICE_CHAO = `#version 300 es
layout(location=0) in vec2 aPonto;
uniform mat4 uMatriz;
uniform vec4 uChao;
out vec3 vP;
void main(){
  vP=vec3(uChao.x+aPonto.x*uChao.z,0.,uChao.y+aPonto.y*uChao.w);
  gl_Position=uMatriz*vec4(vP,1.);
}`;

export const FRAGMENTO_CHAO = `#version 300 es
${COMUM.replace("RAIO_SOMBRA", "5.")}
in vec3 vP;
uniform vec4 uCena;
uniform vec4 uBrasa;       // retângulo do chão ocupado pelos blocos corais
uniform float uMeses;      // quantos números de mês já aparecem
uniform sampler2D uNumeros;
out vec4 cor;
void main(){
  float some=borda(.12,.2,.05);
  float s=sombra(vP+vec3(0.,.01,0.)),a=ceu(vP,vec3(0.,1.,0.));
  if(uDia>.5){
    float escuro=(1.-s)*.2+(1.-a)*.34;
    cor=vec4(vec3(.05,.05,.16)*escuro,escuro)*some;
    return;
  }
  vec2 d=max(abs(vP.xz-uBrasa.xy)-uBrasa.zw,0.);
  // De perto o mesmo brilho tomaria a tela: a brasa encolhe junto com a cena.
  vec3 luz=CORAL*.42*exp(-length(d)*(1.3+6./uCena.w))*mix(.4,1.,s);
  luz+=IRIS*.5*(1.-a)*uCheio;
  vec3 c=tom(luz)*some;
  float forca=clamp(max(c.r,max(c.g,c.b))*1.25,0.,1.);
  cor=vec4(c,forca);
  if(uMeses>0.){
    float mes=floor(vP.x+.5);
    vec2 uv=vec2(vP.x+.5-mes,(vP.z-.62)/.46);
    if(mes>=1.&&mes<=12.&&uv.y>0.&&uv.y<1.){
      float tinta=texture(uNumeros,vec2((mes-1.+uv.x)/12.,uv.y)).a*clamp(uMeses-mes+1.,0.,1.)*.62*some;
      cor=cor*(1.-tinta)+vec4(tinta);
    }
  }
}`;
