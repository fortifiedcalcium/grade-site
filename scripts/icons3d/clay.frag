#version 300 es
// The 3D icons, drawn by formula: map() is the shape of icon I (the numbers are the order in src/Icon3D.jsx) and says which of the five colours C each part has.
precision highp float;out vec4 o;uniform vec2 R;uniform int I;uniform vec3 C[5];
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float bx(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float ca(vec3 p,vec3 a,vec3 b,float r){vec3 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.))-r;}
float ex(float d,float z,float h,float r){vec2 w=vec2(d+r,abs(z)-h+r);return min(max(w.x,w.y),0.)+length(max(w,0.))-r;}
float star(vec2 p,float r,float rf){const vec2 k1=vec2(.809017,-.587785),k2=vec2(-.809017,-.587785);p.x=abs(p.x);p-=2.*max(dot(k1,p),0.)*k1;p-=2.*max(dot(k2,p),0.)*k2;p.x=abs(p.x);p.y-=r;vec2 ba=rf*vec2(-k1.y,k1.x)-vec2(0,1);float h=clamp(dot(p,ba)/dot(ba,ba),0.,r);return length(p-ba*h)*sign(p.y*ba.x-p.x*ba.y);}
vec2 u(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 p){vec2 d=vec2(9,0);
 if(I==0){d=u(d,vec2(bx(p-vec3(-.62,-.42,0),vec3(.25,.42,.25),.13),4));d=u(d,vec2(bx(p-vec3(0,-.17,0),vec3(.25,.67,.25),.13),1));d=u(d,vec2(bx(p-vec3(.62,.08,0),vec3(.25,.92,.25),.13),0));}
 if(I==1){d=vec2(bx(p,vec3(.7,.88,.14),.12),3);d=u(d,vec2(bx(p-vec3(0,.84,.08),vec3(.32,.15,.17),.1),1));for(int i=0;i<3;i++){float y=.38-float(i)*.42;d=u(d,vec2(length(p-vec3(-.4,y,.16))-.12,0));d=u(d,vec2(ca(p,vec3(-.1,y,.16),vec3(i==2?.22:.42,y,.16),.075),4));}}
 if(I==2){vec3 a=p-vec3(0,.55,-.06);a.x=abs(a.x);a.x-=.27;a.xy*=rot(-.42);d=vec2(bx(a,vec3(.2,.52,.07),.05),0);vec3 q=p-vec3(0,-.3,.06);d=u(d,vec2(ex(length(q.xy)-.66,q.z,.17,.1),1));d=u(d,vec2(ex(star(q.xy,.36,.5)-.05,q.z-.17,.1,.05),3));}
 if(I==3){d=vec2(bx(p-vec3(0,0,-.16),vec3(.86,.86,.16),.15),4);vec3 q=p-vec3(0,.24,.2);float an=atan(q.y,q.x);float arc=(an>-1.0||an<-3.1)?length(vec2(length(q.xy)-.32,q.z)):9.;arc=min(arc,length(q-vec3(-.32,0,0)));vec3 e=vec3(.32*cos(-1.),.32*sin(-1.),0);arc=min(arc,ca(q,e,vec3(0,-.42,0),.0));arc=min(arc,ca(q,vec3(0,-.42,0),vec3(0,-.5,0),0.));d=u(d,vec2(arc-.125,0));d=u(d,vec2(length(q-vec3(0,-.82,0))-.15,1));}
 if(I==4){d=vec2(bx(p,vec3(.88,.8,.13),.13),3);d=u(d,vec2(bx(p-vec3(0,.53,.12),vec3(.74,.15,.1),.07),0));for(int i=0;i<3;i++)for(int j=0;j<2;j++){d=u(d,vec2(bx(p-vec3(-.5+float(i)*.5,.1-float(j)*.44,.12),vec3(.2,.16,.09),.06),(i+j)%2==0?2.:(i==1?4.:1.)));}}
 if(I==5){vec3 b=p-vec3(.42,.1,-.32);d=vec2(length(b-vec3(0,.42,0))-.3,4);d=u(d,vec2(max(length((b-vec3(0,-.62,0))*vec3(1,.82,1.25))-.52,-(b.y+.72))*.8,4));vec3 a=p-vec3(-.25,-.02,.12);d=u(d,vec2(length(a-vec3(0,.46,0))-.35,1));d=u(d,vec2(max(length((a-vec3(0,-.68,0))*vec3(1,.8,1.25))-.62,-(a.y+.8))*.8,0));}
 if(I==6){vec3 t=p-vec3(0,-.52,0);float w=max(bx(t,vec3(.86,.36,.42),.14),-bx(t-vec3(0,.3,0),vec3(.62,.4,.27),.08));d=vec2(w,4);vec3 a=p-vec3(0,.36,.05);float s=bx(a-vec3(0,.3,0),vec3(.17,.34,.17),.09);vec2 q=a.xy-vec2(0,-.12);q.x=abs(q.x);float tr=max(dot(q-vec2(0,-.42),normalize(vec2(1,-1))),q.y-.02);d=u(d,vec2(min(s,ex(tr,a.z,.17,.09)-.02),1));}
 if(I==7){float r=length(p.xy),an=atan(p.y,p.x);float g=r-(.74+.13*smoothstep(-.35,.35,cos(an*8.)));d=vec2(max(ex(g,p.z,.22,.09),-(r-.33))*.75,0);d=u(d,vec2(ex(abs(r-.35)-.075,p.z,.28,.06),1));}
 if(I==8||I==9||I==12){d=vec2(ex(length(p.xy)-.86,p.z,.19,.11),0);vec3 q=p-vec3(0,0,.2);
  if(I==8){d=u(d,vec2(min(ca(q,vec3(-.38,-.02,0),vec3(-.1,-.3,0),.11),ca(q,vec3(-.1,-.3,0),vec3(.4,.3,0),.11)),3));}
  if(I==9){vec2 a=vec2(q.x+.06,abs(q.y));d=u(d,vec2(ex(max(dot(a,vec2(.5,.866)),-a.x)-.24,q.z,.1,.07),3));}
  if(I==12){d=u(d,vec2(min(length(q-vec3(0,.42,0))-.14,ca(q,vec3(0,.08,0),vec3(0,-.42,0),.115)),3));}}
 if(I==10){d=vec2(ca(p,vec3(-.55,-.9,0),vec3(-.55,.86,0),.08),4);d=u(d,vec2(length(p-vec3(-.55,.9,0))-.14,1));vec3 q=p-vec3(.13,.4,0);q.z+=.13*sin(q.x*4.2);d=u(d,vec2(bx(q,vec3(.64,.42,.1),.08)*.8,0));}
 if(I==11){vec2 a=vec2(abs(p.x),p.y+.12);d=vec2(ex(max(dot(a,vec2(.866,.5)),-a.y)-.52,p.z,.2,.17),0);vec3 q=p-vec3(0,0,.2);d=u(d,vec2(min(ca(q,vec3(0,.3,0),vec3(0,-.06,0),.105),length(q-vec3(0,-.38,0))-.12),3));}
 if(I==13){float r=length(p.xz);d=vec2(max(r-(.52+.1*p.y),abs(p.y+.2)-.62)*.9-.04,0);d=u(d,vec2(ex(r-.74,p.y-.56,.1,.07),0));d=u(d,vec2(bx(p-vec3(0,.76,0),vec3(.24,.1,.12),.07),0));for(int i=-1;i<2;i++){float a=float(i)*.62;vec3 v=vec3(sin(a),0,cos(a));d=u(d,vec2(ca(p,v*.6+vec3(0,.2,0),v*.5+vec3(0,-.58,0),.06),3));}}
 if(I==14){vec3 q=p;q.xy*=rot(-.6);float k=ex(abs(length(q.xy-vec2(0,.48))-.32)-.13,q.z,.15,.09);k=min(k,bx(q-vec3(0,-.42,0),vec3(.13,.56,.13),.07));k=min(k,min(bx(q-vec3(.25,-.52,0),vec3(.2,.09,.12),.06),bx(q-vec3(.25,-.84,0),vec3(.2,.09,.12),.06)));d=vec2(k,1);}
 if(I==15){d=vec2(bx(p,vec3(.96,.66,.15),.12),3);vec2 a=vec2(abs(p.x),p.y+.1);d=u(d,vec2(ex(max(p.y-.6,dot(a,normalize(vec2(.72,-.92)))),p.z-.13,.08,.05),2));d=u(d,vec2(length((p-vec3(0,-.02,.2))*vec3(1,1,1.3))-.18,0));}
 if(I==16){float a=atan(p.y,p.x),t0=.2,t1=1.2,R0=.62;vec3 e0=vec3(R0*cos(t0),R0*sin(t0),0),e1=vec3(R0*cos(t1),R0*sin(t1),0);float k=(a>t0&&a<t1)?min(length(p-e0),length(p-e1)):length(vec2(length(p.xy)-R0,p.z));d=vec2(k-.16,0);vec3 q=p-e1-vec3(.932,-.362,0)*.12;q.xy*=rot(-.371);vec2 v=vec2(q.x,abs(q.y));d=u(d,vec2(ex(max(dot(v,vec2(.5,.866)),-v.x)-.2,q.z,.18,.1),1));}
 return d;}
vec3 nor(vec3 p){vec2 e=vec2(.0015,0);return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x));}
float sh(vec3 p,vec3 l){float r=1.,t=.04;for(int i=0;i<28;i++){float h=map(p+l*t).x;r=min(r,7.*h/t);t+=clamp(h,.03,.2);if(r<.01||t>3.)break;}return clamp(r,0.,1.);}
vec4 px(vec2 f){vec2 v=(2.*f-R)/R.y*1.28;vec3 ro=vec3(v*.86,5.),rd=normalize(vec3(v*.035,-1.));
 float ay=-.48,ax=-.34;ro.yz*=rot(ax);rd.yz*=rot(ax);ro.xz*=rot(ay);rd.xz*=rot(ay);
 vec3 L=normalize(vec3(-.55,.85,.9));L.yz*=rot(ax);L.xz*=rot(ay);
 float t=2.;vec2 h;bool hit=false;for(int i=0;i<130;i++){h=map(ro+rd*t);if(h.x<.0012){hit=true;break;}t+=h.x*.85;if(t>9.)break;}if(!hit)return vec4(0);
 vec3 p=ro+rd*t,n=nor(p);int m=int(h.y+.5);vec3 c=pow(C[m],vec3(2.2));
 float df=dot(n,L),s=mix(.35,1.,sh(p+n*.01,L)),ao=0.;for(int i=1;i<5;i++){float g=.06*float(i);ao+=(g-map(p+n*g).x)/pow(1.7,float(i));}ao=clamp(1.-1.7*ao,.3,1.);
 float fr=pow(1.-max(dot(n,-rd),0.),3.);vec3 H=normalize(L-rd),rf=reflect(rd,n);vec3 col;
 float d=(df*.5+.5);d=mix(d*d,d,.4)*mix(.72,1.,s);col=c*(.3*ao+1.02*d*ao)+c*fr*.28+vec3(1)*pow(max(dot(n,H),0.),14.)*.07*s;
 return vec4(pow(clamp(col,0.,1.),vec3(1./2.2)),1);}
void main(){vec4 a=vec4(0);for(int i=0;i<2;i++)for(int j=0;j<2;j++)a+=px(gl_FragCoord.xy+vec2(i,j)*.5-.25);a/=4.;o=vec4(a.rgb,a.a);}
