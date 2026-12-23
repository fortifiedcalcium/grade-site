// Siklab, the portal's mascot: a small flame. This replaces map() of clay.frag; I is the pose, in the order of POSES in src/siklab/poses.js.
// The numbers beside each distance are the colour: 0 flame, 1 face, 2 shoes, 3 white, 4 dark, 5 cheeks, 6 water, 7 tongue.
// I==5 is running, seen from the side; T is how far through the stride he is (0 to 2 pi).
uniform float T;
const float TURN=.95,SMALL=1.14;   // smaller than in the other poses, so the longer legs fit
float sm(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float el(vec3 p,vec3 r){float k0=length(p/r),k1=length(p/(r*r));return k0*(k0-1.)/k1;}
float arc(vec3 m,float r,float w,float s){m.y*=s;float a=atan(m.y,m.x);return (a<-.35&&a>-2.79)?length(vec2(length(m.xy)-r,m.z))-w:length(vec3(abs(m.x)-r*.94,m.y+r*.343,m.z))-w;}
vec3 pose(vec3 p){if(I==1)p.xy*=rot(-.09);if(I==2){p.y-=.07;}if(I==3)p.xy*=rot(.05);if(I==5){p*=SMALL;p.y-=.1*abs(sin(T))+.06;p.xy*=rot(.12);p.xz*=rot(TURN);}return p;}
float arm(vec3 p,vec3 a,vec3 b){return ca(p,a,b,.1);}
vec2 map(vec3 p){p=pose(p);vec2 d;vec3 a=vec3(abs(p.x),p.yz);
 vec3 k=p;if(I==5){float g=max(p.y+.1,0.);k.z+=.3*g*g+.07*g*sin(2.*T+p.y*3.);}   // the flames trail behind
 float b=el(k-vec3(0,-.38,0),vec3(.68,.62,.56));
 b=sm(b,length(k-vec3(-.02,.12,0))-.45,.3);b=sm(b,length(k-vec3(-.02,.52,0))-.27,.28);b=sm(b,length(k-vec3(.08,.84,0))-.15,.22);b=sm(b,length(k-vec3(.24,1.06,0))-.06,.2);
 b=sm(b,ca(k,vec3(-.42,0,0),vec3(-.6,.42,0),.12),.22);b=sm(b,ca(k,vec3(.44,-.02,0),vec3(.62,.24,0),.1),.2);d=vec2(b*.8,0);
 vec3 f=p-vec3(0,-.26,.545);bool shut=I==2;
 // arms
 float l,r;l=arm(p,vec3(-.58,-.44,.12),vec3(-.84,-.7,.24));r=arm(p,vec3(.58,-.42,.12),vec3(.86,-.68,.24));
 if(I==0)r=arm(p,vec3(.6,-.34,.12),vec3(1.0,.12,.24));
 if(I==1)r=min(arm(p,vec3(.6,-.5,.16),vec3(.64,-.72,.5)),arm(p,vec3(.64,-.72,.5),vec3(.2,-.54,.74)));
 if(I==2){l=arm(p,vec3(-.6,-.32,.1),vec3(-.98,.16,.2));r=arm(p,vec3(.6,-.32,.1),vec3(1.0,.16,.2));}
 if(I==3){l=min(arm(p,vec3(-.6,-.5,.14),vec3(-.7,-.78,.5)),arm(p,vec3(-.7,-.78,.5),vec3(-.16,-.76,.66)));r=min(arm(p,vec3(.6,-.5,.14),vec3(.7,-.78,.5)),arm(p,vec3(.7,-.78,.5),vec3(.16,-.76,.66)));}
 if(I==4){r=arm(p,vec3(.58,-.46,.14),vec3(.92,-.5,.42));r=min(r,length(p-vec3(.95,-.46,.45))-.145);r=sm(r,ca(p,vec3(.91,-.4,.45),vec3(.89,-.2,.45),.062),.05);}
 if(I==5){float w=.42*sin(T);vec3 e=vec3(-.82,-.62,-.12-w*.6),h=vec3(-.7,-.42-w*.3,.3-w);l=min(arm(p,vec3(-.58,-.42,0),e),arm(p,e,h));e=vec3(.82,-.62,-.12+w*.6);h=vec3(.7,-.42+w*.3,.3+w);r=min(arm(p,vec3(.58,-.42,0),e),arm(p,e,h));}
 d=u(d,vec2(min(l,r),0));
 // shoes
 if(I==5){for(int i=0;i<2;i++){float t=T+float(i)*3.14159,x=i==0?-.25:.25,z=.62*sin(t);vec3 t0=vec3(x,-1.32+.24*max(cos(t),0.)+.12*abs(sin(t)),z);d=u(d,vec2(ca(p,vec3(x,-.8,0),t0+vec3(0,.08,-.04),.115),0));vec3 q=p-t0-vec3(0,0,.08);q.yz*=rot(.5*sin(t)-.25*max(cos(t),0.));d=u(d,vec2(el(q,vec3(.19,.135,.27))*.8,2));}}
 else d=u(d,vec2(el(a-vec3(I==2?.32:.27,-1.0,.12),vec3(.21,.14,.28))*.8,2));
 // eyes
 float ex0=.27;vec2 look=I==1?vec2(.045,.075):I==3?vec2(0,.03):vec2(0,.06);
 if(shut)d=u(d,vec2(arc(vec3(abs(f.x)-ex0,f.y+.03,f.z),.1,.036,-1.),4));
 else{d=u(d,vec2(el(vec3(abs(f.x)-ex0,f.yz),vec3(.1,.15,.067)),4));d=u(d,vec2(length(vec3(abs(f.x)-ex0+(I==1?(f.x>0.?-.03:.03):(f.x>0.?.033:-.033)),f.y-look.y,f.z-.055))-.041,3));}
 // brows
 if(I==1||I==3){vec3 q=vec3(abs(f.x),f.y,f.z);float up=(I==1&&f.x>0.)?.07:0.;d=u(d,vec2(I==3?ca(q,vec3(.17,.28,-.03),vec3(.33,.215,-.05),.027):ca(q,vec3(.18,.225+up,-.04),vec3(.35,.225+up,-.06),.027),4));}
 // mouth
 if(I==2||I==5){vec3 m=f-vec3(0,-.1,.0);float o=max(el(m,vec3(.17,.2,.07)),m.y);d=u(d,vec2(o*.8,4));d=u(d,vec2(max(el(m-vec3(0,-.14,.02),vec3(.1,.075,.06)),el(m,vec3(.165,.195,.085)))*.8,7));}
 else if(I==1)d=u(d,vec2(ca(f,vec3(-.02,-.17,.02),vec3(.1,-.15,.02),.032),4));
 else if(I==3)d=u(d,vec2(arc(f-vec3(0,-.25,.01),.095,.032,-1.),4));
 else d=u(d,vec2(arc(f-vec3(0,-.145,0),.125,.032,1.),4));
 // a drop of sweat
 if(I==3){vec3 q=p-vec3(.5,.12,.4);float s=length(q)-.085;s=sm(s,length(q-vec3(-.01,.11,0))-.03,.1);d=u(d,vec2(s,6));}
 if(I==5)d.x/=SMALL;
 return d;}
bool onBody(vec3 p){return p.z<.6&&(I!=5||p.y>-.97);}   // hands held in front of the body, and the legs, keep the flame colour
int paint(vec3 p,int m){p=pose(p);
 if(m==0&&p.z>0.&&onBody(p)){float g=length((p.xy-vec2(0,-.4))/vec2(1.06,1.))-.46;g=sm(g,length(p.xy-vec2(-.01,0))-.27,.3);g=sm(g,length(p.xy-vec2(.02,.28))-.12,.26);g=sm(g,length(p.xy-vec2(.07,.46))-.03,.18);if(g<0.)m=1;vec2 c=vec2(abs(p.x)-.43,p.y+.43);if(length(c/vec2(.1,.065))<1.)m=5;}
 return m;}
