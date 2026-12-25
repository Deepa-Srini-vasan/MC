/** WebGL2 shaders for the harvest game's 3D farm. */
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;`;

/** Light shared by the models and the ground: warm sun with soft shadows, blue sky light from above, drifting clouds and haze. */
const LIGHT = `
uniform vec3 uSun, uSunCol, uSky, uBounce, uHaze, uEye; uniform float uTime; uniform vec2 uHazeAt;
uniform highp sampler2DShadow uShadow; uniform float uShadowOn;
in vec4 vLight;
float hash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float shade(){
  if(uShadowOn<.5) return 1.;
  vec3 q=vLight.xyz*.5+.5; float edge=max(abs(q.x-.5),abs(q.y-.5));
  if(edge>.5||q.z>1.) return 1.;
  float s=0., o=1.1/float(textureSize(uShadow,0).x);
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) s+=texture(uShadow,vec3(q.xy+vec2(x,y)*o,q.z));
  return mix(s/9.,1.,smoothstep(.42,.5,edge));
}
vec3 lit(vec3 base, vec3 n, vec3 p, float gloss, float glow){
  vec3 v=normalize(uEye-p); if(dot(n,v)<0.) n=-n;
  float cloud=1.-.26*smoothstep(.5,.75,noise(p.xz*.0032+uTime*vec2(.025,.012)));
  float d=max(0.,dot(n,uSun)), wrap=max(0.,(dot(n,uSun)+.35)/1.35);
  float s=shade()*cloud;
  vec3 light=uSunCol*mix(d,wrap,.3)*s + mix(uBounce,uSky,n.y*.5+.5);
  vec3 c=base*light;
  vec3 h=normalize(uSun+v); float nh=max(0.,dot(n,h));
  c+=uSunCol*s*(pow(nh,48.)*.5*gloss+pow(nh,8.)*.03);
  float rim=pow(1.-max(0.,dot(n,v)),3.);
  c+=uSky*rim*(.1+.3*gloss)*(.4+.6*max(0.,n.y));
  c=mix(c,base*1.7,glow);
  return mix(c,uHaze,smoothstep(uHazeAt.x,uHazeAt.y,distance(uEye,p))*.85);
}
vec3 film(vec3 x){ x*=.8; x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); return pow(clamp(x,0.,1.),vec3(1./2.2)); }`;

/** Per copy of a model: place (xyz) and yaw, size (xyz) and how much it sways, tint colour and strength. */
const PLACE = `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aCol; layout(location=3) in float aMat;
layout(location=4) in vec4 iPos; layout(location=5) in vec4 iSize; layout(location=6) in vec4 iTint;
uniform mat4 uModel; uniform float uTime; uniform vec3 uPush;
vec3 turn(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(p.x*c-p.z*s,p.y,p.x*s+p.z*c); }
vec3 place(){
  vec3 p=turn(aPos*iSize.xyz,iPos.w)+iPos.xyz;
  if(iSize.w>0.){
    float h=max(0.,aPos.y*iSize.y)/30.; h=h*h*iSize.w;
    float gust=sin(uTime*1.3+iPos.x*.016+iPos.z*.011)*.6+sin(uTime*2.9+iPos.x*.05+iPos.z*.07)*.4;
    p.x+=(1.2+gust*2.8)*h; p.z+=gust*1.1*h;
    vec2 away=iPos.xz-uPush.xy; float d=length(away);
    p.xz+=away/max(d,.01)*smoothstep(uPush.z,uPush.z*.35,d)*9.*h;
  }
  return (uModel*vec4(p,1)).xyz;
}`;

export const MODEL_VS = `${HEAD}${PLACE}
uniform mat4 uView, uLight; out vec3 vPos, vNor, vCol; out float vMat; out vec4 vLight;
void main(){
  vec3 p=place(); vPos=p; vNor=mat3(uModel)*turn(aNor/iSize.xyz,iPos.w);
  vec3 tint=mix(aCol,iTint.rgb*(.35+.65*dot(aCol,vec3(.4,.45,.15))),iTint.a);
  vCol=pow(tint,vec3(2.2)); vMat=aMat;
  vLight=uLight*vec4(p+normalize(vNor)*1.1,1); gl_Position=uView*vec4(p,1);
}`;
export const MODEL_FS = `${HEAD}${LIGHT}
in vec3 vPos, vNor, vCol; in float vMat; uniform float uAlpha; out vec4 o;
void main(){
  vec3 n=normalize(vNor), base=vCol; float gloss=0., glow=0.;
  if(vMat>2.5){
    float a=noise(vPos.xz*.07+uTime*.35), b=noise(vPos.xz*.11-uTime*.28);
    n=normalize(vec3((a-.5)*.5,1.,(b-.5)*.5)); gloss=1.4; base=mix(base*.75,base*1.5,a*b*2.);
  } else if(vMat>1.5) glow=1.; else gloss=clamp(vMat,0.,1.);
  o=vec4(film(lit(base,n,vPos,gloss,glow)),uAlpha);
}`;
export const SHADOW_VS = `${HEAD}${PLACE}
uniform mat4 uLight; void main(){ gl_Position=uLight*vec4(place(),1); }`;
export const SHADOW_FS = `${HEAD}
void main(){}`;

export const GROUND_VS = `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
uniform mat4 uView, uLight; out vec3 vPos, vNor; out vec4 vLight;
void main(){ vPos=aPos; vNor=aNor; vLight=uLight*vec4(aPos+aNor*1.1,1); gl_Position=uView*vec4(aPos,1); }`;
/** Grass, dirt roads and the paved mill yard, mixed by a small painted map (red = road, green = paving). */
export const GROUND_FS = `${HEAD}${LIGHT}
in vec3 vPos, vNor; uniform sampler2D uMap; uniform vec4 uMapBox; uniform vec4 uYard; uniform float uGlow; out vec4 o;
vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
void main(){
  vec2 p=vPos.xz; float big=noise(p*.008), mid=noise(p*.045), fine=noise(p*.42);
  vec3 grass=mix(lin(vec3(.30,.53,.20)),lin(vec3(.50,.70,.27)),big*.65+mid*.35);
  grass*=.86+.28*fine; grass=mix(grass,lin(vec3(.70,.72,.34)),smoothstep(.62,.9,noise(p*.014+9.))*.3);
  vec2 w=p+(vec2(noise(p*.09),noise(p*.09+50.))-.5)*13.;
  vec4 m=texture(uMap,(w-uMapBox.xy)/uMapBox.zw);
  float road=smoothstep(.32,.62,m.r+(fine-.5)*.22);
  vec3 dirt=mix(lin(vec3(.80,.62,.40)),lin(vec3(.91,.76,.54)),mid)*(.9+.2*fine);
  vec3 c=mix(grass,dirt,road); c*=1.-.22*smoothstep(.12,.36,m.r)*(1.-road);
  // Paving: a loose grid of stones.
  float pave=smoothstep(.4,.6,texture(uMap,(p-uMapBox.xy)/uMapBox.zw).g);
  vec2 g=p/vec2(15.,12.); g.x+=.5*mod(floor(g.y),2.); vec2 id=floor(g), f=abs(fract(g)-.5);
  float stone=smoothstep(.5,.43,max(f.x,f.y)+(fine-.5)*.05);
  vec3 slab=mix(lin(vec3(.60,.53,.43)),lin(vec3(.90,.84,.72))*(.82+.28*hash(id)),stone);
  c=mix(c,slab,pave);
  float gloss=0.;
  vec3 q=lit(c,normalize(vNor),vPos,gloss,0.);
  // Golden glow on the yard while there is millet to unload.
  vec2 y=abs(p-uYard.xy)-uYard.zw+18.; float e=length(max(y,0.))+min(max(y.x,y.y),0.)-18.;
  q+=vec3(1.,.62,.12)*uGlow*(smoothstep(5.,0.,abs(e))*.9+step(e,0.)*.16);
  o=vec4(film(q),1);
}`;
