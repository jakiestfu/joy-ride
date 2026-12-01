/**
 * Electrical discharge shading. Geometry and pulse energy come from the stepped
 * leader simulation; the shader never morphs a bolt into a continuously waving
 * ribbon. One analytic capsule per segment keeps the channel sharp at any DPR.
 *
 * Attribute layout (all positions/lengths in render pixels):
 * aStart.xy, aEnd.xy, aStyle(width, energy, seed, kind), aDistance(start, end).
 * kind: 0 main channel, 1 fine branch, 2 compact contact,
 * 3 diffuse field filament, 4 ionization plume, 5 excited atmospheric volume.
 * Colors are linear-ish RGB 0..1. Output is premultiplied emitted light; blend
 * with ONE/ONE. uTime is seconds and only advects low-density corona texture.
 */
export const electricityVertex = `#version 300 es
precision highp float;
in vec2 aStart;
in vec2 aEnd;
in vec4 aStyle;
in vec2 aDistance;
uniform vec2 uViewport;
out vec2 vLocal;
out vec2 vScreen;
out float vLength;
out float vWidth;
out float vEnergy;
out float vSeed;
out float vKind;
out vec2 vDistance;

void main() {
  vec2 delta = aEnd-aStart;
  float lengthPx = length(delta);
  vec2 axis = lengthPx>0.001 ? delta/lengthPx : vec2(1.0,0.0);
  vec2 normal = vec2(-axis.y,axis.x);
  vec2 corners[6] = vec2[6](
    vec2(0.0,-1.0),vec2(0.0,1.0),vec2(1.0,-1.0),
    vec2(1.0,-1.0),vec2(0.0,1.0),vec2(1.0,1.0));
  vec2 corner = corners[gl_VertexID];
  float width = max(0.12,aStyle.x);
  bool contact = aStyle.w>1.5 && aStyle.w<2.5;
  bool field = aStyle.w>2.5;
  // The broad halo is deliberately cheap and local: no fullscreen bloom or
  // oversized transparent quad. Contacts earn a larger soft pool of light.
  float radius = aStyle.w>4.5 ? width*1.25 : contact ? max(48.0,width*70.0) :
    field ? (aStyle.w<3.5 ? max(18.0,width*12.0) : max(28.0,width*76.0)) :
    aStyle.w<0.5 ? max(18.0,width*38.0) : max(12.0,width*26.0);
  vec2 local = vec2(mix(-radius,lengthPx+radius,corner.x),corner.y*radius);
  vec2 position = aStart+axis*local.x+normal*local.y;
  vLocal=local;
  vScreen=position;
  vLength=lengthPx;
  vWidth=width;
  vEnergy=max(0.0,aStyle.y);
  vSeed=aStyle.z;
  vKind=aStyle.w;
  vDistance=aDistance;
  gl_Position=vec4(position/uViewport*vec2(2.0,-2.0)+vec2(-1.0,1.0),0.0,1.0);
}`;

export const electricityFragment = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec2 vScreen;
in float vLength;
in float vWidth;
in float vEnergy;
in float vSeed;
in float vKind;
in vec2 vDistance;
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uCorona;
uniform float uExposure;
uniform float uDark;
uniform vec2 uNoiseOrigin;
uniform float uNoiseScale;
out vec4 color;

float hash(float p) { return fract(sin(p*127.1+311.7)*43758.5453); }
float airHash(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*0.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float airNoise(vec2 p) {
  vec2 cell=floor(p), f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(airHash(cell),airHash(cell+vec2(1.0,0.0)),f.x),
    mix(airHash(cell+vec2(0.0,1.0)),airHash(cell+1.0),f.x),f.y);
}
// Neighboring collinear segments partition their halo at the joint instead of
// adding bright beads. Short segments get a proportionate share of soft light.
float finiteChannel(float reach) {
  return max(0.0,smoothstep(-reach,reach,vLocal.x)-
    smoothstep(vLength-reach,vLength+reach,vLocal.x));
}

void main() {
  float axisPosition=clamp(vLocal.x,0.0,vLength);
  vec2 fromChannel=vLocal-vec2(axisPosition,0.0);
  float distancePx=length(fromChannel);
  bool contact=vKind>1.5 && vKind<2.5;
  bool branch=vKind>0.5 && vKind<1.5;
  bool field=vKind>2.5;
  float energy=clamp(vEnergy,0.0,2.4);
  if (energy<0.002) discard;
  vec2 mediumPosition=vScreen*uNoiseScale+uNoiseOrigin;
  if (vKind>4.5) {
    // Excited air fills the influence disk. No ring edge or sprite-shaped mask.
    float r=length(vLocal)/max(1.0,vWidth);
    float envelope=exp(-r*r*2.4)*(1.0-smoothstep(0.75,1.22,r));
    vec2 flow=mediumPosition*0.018+vec2(uTime*0.045,-uTime*0.035);
    float coarse=airNoise(flow);
    if (vSeed>0.5) {
      // Two overlapping advection windows prevent an ever-increasing angular
      // frequency (radial streaks) or a visible reset as vapor travels inward.
      vec2 radial=normalize(vLocal+vec2(0.001));
      vec2 drift=radial*2.4+vec2(-radial.y,radial.x)*0.45;
      float phase=fract(uTime*0.16);
      float weight=1.0-abs(phase*2.0-1.0);
      vec2 base=mediumPosition*0.018;
      coarse=mix(airNoise(base+drift*fract(phase+0.5)),airNoise(base+drift*phase),weight);
      flow=base;
    }
    float detail=airNoise(flow*2.7+coarse*1.7+vec2(-uTime*0.065,uTime*0.025));
    float wisps=smoothstep(0.20,0.85,coarse*0.65+detail*0.35);
    vec3 tint=mix(uCorona,uColor,0.55+detail*0.3);
    float density=envelope*(0.055+wisps*0.24)*energy*uExposure;
    float alpha=density*mix(0.10,1.0,uDark);
    color=vec4(mix(vec3(0.36,0.38,0.42),tint,uDark)*alpha,alpha);
    return;
  }
  if (vKind>2.5 && vKind<3.5) {
    // Inward current reveals suspended vapor, with no hard electrical core.
    float along=mix(vDistance.x,vDistance.y,clamp(vLocal.x/max(vLength,0.001),0.0,1.0));
    float pulse=pow(0.5+0.5*cos(along*0.055-uTime*5.0+vSeed*6.283),7.0);
    float body=exp(-vLocal.y*vLocal.y/max(1.0,vWidth*vWidth*2.8));
    float mist=exp(-vLocal.y*vLocal.y/max(3.0,vWidth*vWidth*12.0));
    float grain=0.45+0.55*airNoise(mediumPosition*0.06+uTime*0.08);
    float alpha=energy*(body*0.8+mist*0.14)*(0.20+pulse)*grain*finiteChannel(7.0)*uExposure;
    alpha*=mix(0.35,1.0,uDark);
    vec3 tint=mix(vec3(0.25,0.28,0.33),vec3(0.65,0.79,0.9),uDark);
    color=vec4(tint*alpha,alpha);
    return;
  }
  if (vKind>3.5) {
    // Isotropic density from a simulated cloud cell, not an electrical line.
    // Shared advected texture connects overlapping cells into wisps; it only
    // reveals the density supplied by the simulation and never births clouds.
    float r2=dot(fromChannel,fromChannel);
    float inner=exp(-r2/max(48.0,vWidth*vWidth*150.0));
    float outer=exp(-r2/max(100.0,vWidth*vWidth*520.0));
    vec2 flow=mediumPosition*0.032+vec2(uTime*0.055,-uTime*0.035);
    float body=airNoise(flow);
    float detail=airNoise(mediumPosition*0.095+vec2(-uTime*0.08,uTime*0.06)+body*0.5);
    float wisp=smoothstep(0.20,0.84,body*0.68+detail*0.32);
    vec3 tint=mix(uCorona,uColor,0.35+detail*0.32);
    float density=energy*(inner*0.24+outer*0.20)*wisp;
    density*=mix(0.18,1.0,clamp(uDark,0.0,1.0))*max(0.0,uExposure);
    tint=mix(vec3(0.30,0.33,0.38),tint,uDark);
    vec3 emission=clamp(tint*density,0.0,1.0);
    float opacity=max(emission.r,max(emission.g,emission.b));
    if (opacity<0.0005) discard;
    color=vec4(emission,opacity);
    return;
  }
  float aa=max(0.55,fwidth(distancePx));
  float charge=sqrt(min(energy,1.0));
  // Fractional-pixel coverage retains fine capillaries as charge wanes, with
  // width controlled by simulated local current rather than per-segment waves.
  float radius=vWidth*(field?0.24:branch?0.42:0.53)*
    (branch?0.35+0.65*charge:0.60+0.40*charge);
  float core=clamp((radius+aa*0.5-distancePx)/aa,0.0,1.0);
  float sheath=exp(-distancePx*distancePx/max(0.35,radius*radius*6.0));
  float closeScale=max(2.0,vWidth*vWidth*(field?75.0:35.0));
  float closeHalo=contact ? exp(-distancePx*distancePx/closeScale) :
    exp(-vLocal.y*vLocal.y/closeScale)*finiteChannel(sqrt(closeScale)*1.4);
  // A little off-axis corona avoids a uniform Photoshop outer-glow silhouette.
  float drift=(hash(vSeed+4.7)-0.5)*vWidth*(field?12.0:branch?2.8:7.0);
  vec2 softOffset=fromChannel-vec2(0.0,drift);
  float broadScale=max(9.0,vWidth*vWidth*(field?600.0:branch?85.0:196.0));
  float broadHalo=contact ? exp(-dot(softOffset,softOffset)/broadScale) :
    exp(-pow(vLocal.y-drift,2.0)/broadScale)*finiteChannel(sqrt(broadScale)*1.4);
  // A shared drifting air field gives the low-density corona depth without
  // moving the actual channel. Brightness/motion stay rooted in the simulation.
  vec2 air=mediumPosition*0.034+vec2(uTime*0.085,-uTime*0.055);
  float along=mix(vDistance.x,vDistance.y,clamp(vLocal.x/max(vLength,0.001),0.0,1.0));
  float vapor=airNoise(air+vec2(0.0,along*0.0008));
  float atmosphere=0.30+0.70*vapor*vapor;
  float grain=0.82+0.18*airNoise(mediumPosition*0.18-vec2(uTime*0.13,uTime*0.08));
  float darkness=clamp(uDark,0.0,1.0);
  float glowScale=mix(0.22,1.0,darkness);
  vec3 dayColor=mix(uColor*vec3(0.18,0.40,0.72),vec3(0.035,0.22,0.72),0.35);
  vec3 whiteHot=mix(dayColor,
    mix(uColor,vec3(0.93,0.985,1.0),0.12+0.88*smoothstep(0.14,1.05,energy)),darkness);
  vec3 sheathColor=mix(dayColor,uColor,darkness);
  vec3 light=(field?sheathColor:whiteHot)*core*(field?0.18:0.92);
  light+=sheathColor*(sheath*(field?0.055:0.19)+closeHalo*(field?0.13:branch?0.075:0.10))*glowScale;
  light+=mix(uCorona,uColor,field?0.45:0.22)*broadHalo*(field?0.19:branch?0.025:0.115)*atmosphere*grain*glowScale;
  light*=energy/(0.72+0.28*min(energy,1.0));
  if (contact) {
    // Brief terminal attachment light, not a decorative six-point star.
    float pool=exp(-distancePx*distancePx/max(90.0,vWidth*vWidth*490.0));
    float attachment=exp(-distancePx*distancePx/max(12.0,vWidth*vWidth*55.0));
    float pin=exp(-distancePx*distancePx/max(0.2,vWidth*vWidth*0.55));
    light+=(mix(uCorona,sheathColor,0.7)*pool*0.21+
      sheathColor*attachment*0.19)*energy*glowScale+whiteHot*pin*energy*0.45;
  }
  if (uDark<0.5) {
    // Daylight plasma: a fine white-hot core, a neutral ionized sheath and very
    // little colored emission. Alpha compositing avoids blue marker-like lines.
    float edge=exp(-distancePx*distancePx/max(1.0,vWidth*vWidth*3.5));
    float neutralHalo=edge*0.08;
    float hot=core*(branch?0.42:0.95)*min(1.0,energy);
    float scatter=(closeHalo*0.08+broadHalo*atmosphere*0.035)*(branch?0.45:1.0);
    if (contact) scatter+=exp(-distancePx*distancePx/max(36.0,vWidth*vWidth*180.0))*0.22;
    float total=hot+neutralHalo+scatter;
    float alpha=clamp(total*min(1.0,energy)*uExposure,0.0,0.96);
    vec3 tint=(vec3(0.28,0.29,0.35)*neutralHalo+vec3(0.95,0.97,1.0)*hot+vec3(0.80,0.84,0.96)*scatter)/max(0.001,total);
    color=vec4(tint*alpha,alpha);
    return;
  }
  light=clamp(light*max(0.0,uExposure),0.0,1.0);
  float alpha=max(light.r,max(light.g,light.b));
  if (alpha<0.001) discard;
  color=vec4(light,alpha);
}`;
