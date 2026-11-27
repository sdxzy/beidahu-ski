import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';

const COLORS={easy:0x267452,intermediate:0x246393,advanced:0x293747,unknown:0x677e76,park:0x9e5d26};
const referenceWidth=r=>r.width?.referenceBandAllowed===true?r.width.officialAverageM:null;
export const difficultyKey=r=>r.routeType==='park'?'park':/advanced|expert/.test(r.difficulty)?'advanced':r.difficulty==='intermediate'?'intermediate':/easy|novice/.test(r.difficulty)?'easy':'unknown';
function inside(x,z,ring){let c=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if(((a[1]>z)!==(b[1]>z))&&(x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0]))c=!c;}return c;}

export class MountainScene {
  constructor(stage,data,events={}){
    this.stage=stage;this.data=data;this.events=events;this.mode='orbit';this.progress=0;this.playing=false;this.speed=2;this.selected=null;this.labels=[];this.routeMap=new Map();this.lastTime=0;this.needsRender=true;this.disposed=false;this.riderEnabled=true;this.widthManual=false;
    this.T=data.terrain;const b=this.T.bounds;this.center=[(b.west+b.east)/2,(b.south+b.north)/2];this.scale=6371008.8*Math.cos(this.center[1]*Math.PI/180);this.mercY=Math.log(Math.tan(Math.PI/4+this.center[1]*Math.PI/360));this.base=Math.floor(Math.min(...this.T.elevations)/100)*100;
    this.scene=new THREE.Scene();this.scene.fog=new THREE.Fog(0xd3e0dd,18000,58000);
    this.camera=new THREE.PerspectiveCamera(42,1,.5,25000);
    this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));this.renderer.setClearColor(0,0);this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.92;
    this.renderer.domElement.setAttribute('aria-label','可旋转的北大湖三维场景');stage.prepend(this.renderer.domElement);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);this.controls.enableDamping=true;this.controls.dampingFactor=.08;this.controls.minDistance=12;this.controls.maxDistance=16000;this.controls.maxPolarAngle=Math.PI*.485;this.controls.screenSpacePanning=false;
    // Side light reveals the original slopes; terrain heights stay at their measured 1:1 scale.
    this.scene.add(new THREE.HemisphereLight(0xe3eff6,0x647f70,.65));const sun=new THREE.DirectionalLight(0xfff3df,1.9);sun.position.set(-6000,4500,-3500);this.scene.add(sun);
    this.buildTerrain();this.buildRoutes();this.buildContext();this.addLabels();
    this.controls.addEventListener('start',()=>{this.pause();this.fitPoints=null;if(this.mode==='width')this.widthManual=true;});
    this.controls.addEventListener('change',()=>{this.needsRender=true;});
    this.pickStart=null;this.renderer.domElement.addEventListener('pointerdown',e=>{this.pickStart=[e.clientX,e.clientY];});
    this.renderer.domElement.addEventListener('pointerup',e=>{
      if(this.mode!=='orbit'||!this.pickStart||Math.hypot(e.clientX-this.pickStart[0],e.clientY-this.pickStart[1])>5)return;
      const b=this.renderer.domElement.getBoundingClientRect(),ray=new THREE.Raycaster();ray.params.Line.threshold=18;ray.setFromCamera(new THREE.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),this.camera);
      const hit=ray.intersectObjects(this.pickObjects)[0],land=ray.intersectObject(this.terrainMesh)[0];if(hit&&(!land||hit.distance<land.distance+15))this.events.onSelect?.(hit.object.userData.routeId);
    });
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(stage);this.resize();this.overview();
    this.animate=this.animate.bind(this);this.frameId=requestAnimationFrame(this.animate);
  }
  project(lon,lat){return [(lon-this.center[0])*Math.PI/180*this.scale,(this.mercY-Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)))*this.scale];}
  unproject(x,z){return [this.center[0]+x/this.scale*180/Math.PI,(2*Math.atan(Math.exp(this.mercY-z/this.scale))-Math.PI/2)*180/Math.PI];}
  height(x,z){
    const [lon,lat]=this.unproject(x,z),T=this.T,b=T.bounds;
    const fx=Math.max(0,Math.min(T.width-1,(lon-b.west)/(b.east-b.west)*(T.width-1))),fy=Math.max(0,Math.min(T.height-1,(b.north-lat)/(b.north-b.south)*(T.height-1)));
    const ix=Math.min(T.width-2,Math.floor(fx)),iy=Math.min(T.height-2,Math.floor(fy)),a=fx-ix;
    const z0=this.rowZ[iy],z1=this.rowZ[iy+1],v=Math.max(0,Math.min(1,(z-z0)/(z1-z0))),h=T.elevations,i=iy*T.width+ix;
    return (a+v<=1?h[i]*(1-a-v)+h[i+1]*a+h[i+T.width]*v:h[i+T.width+1]*(a+v-1)+h[i+1]*(1-v)+h[i+T.width]*(1-a))-this.base;
  }
  vector(ll,offset=0){const [x,z]=this.project(ll[0],ll[1]);return new THREE.Vector3(x,this.height(x,z)+offset,z);}
  buildTerrain(){
    const T=this.T,b=T.bounds;this.rowZ=[];for(let y=0;y<T.height;y++)this.rowZ.push(this.project(this.center[0],b.north-y/(T.height-1)*(b.north-b.south))[1]);
    this.forestRings=(this.data.context?.forests||[]).filter(f=>f.geometryType==='Polygon').map(f=>f.coordinates[0].map(c=>this.project(...c)));
    const positions=[],colors=[],indices=[],colorSnow=new THREE.Color(0xd4e1df),colorForest=new THREE.Color(0x9fbbaa);
    for(let y=0;y<T.height;y++)for(let x=0;x<T.width;x++){
      const px=this.project(b.west+x/(T.width-1)*(b.east-b.west),this.center[1])[0],pz=this.rowZ[y],h=T.elevations[y*T.width+x]-this.base;
      positions.push(px,h,pz);const forest=this.forestRings.some(r=>inside(px,pz,r));const c=(forest?colorForest:colorSnow).clone();c.multiplyScalar(.97+Math.min(.05,h/18000));colors.push(c.r,c.g,c.b);
      if(x<T.width-1&&y<T.height-1){const i=y*T.width+x;indices.push(i,i+T.width,i+1,i+1,i+T.width,i+T.width+1);}
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeVertexNormals();
    this.terrainMesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0}));this.scene.add(this.terrainMesh);this.landPoints=[];for(let i=0;i<positions.length;i+=18)this.landPoints.push(new THREE.Vector3(...positions.slice(i,i+3)));
    const edge=[];for(let x=0;x<T.width;x++)edge.push(x);for(let y=1;y<T.height;y++)edge.push(y*T.width+T.width-1);for(let x=T.width-2;x>=0;x--)edge.push((T.height-1)*T.width+x);for(let y=T.height-2;y>0;y--)edge.push(y*T.width);
    const sides=[],sideIndices=[];for(const n of edge){const x=positions[n*3],z=positions[n*3+2];sides.push(x,positions[n*3+1],z,x,-30,z);}for(let i=0;i<edge.length;i++){const a=i*2,b=((i+1)%edge.length)*2;sideIndices.push(a,b,a+1,b,b+1,a+1);}
    const sideGeo=new THREE.BufferGeometry();sideGeo.setAttribute('position',new THREE.Float32BufferAttribute(sides,3));sideGeo.setIndex(sideIndices);sideGeo.computeVertexNormals();this.scene.add(new THREE.Mesh(sideGeo,new THREE.MeshStandardMaterial({color:0xa8bca8,roughness:1,side:THREE.DoubleSide})));
  }
  makeRibbon(points,width,color,opacity=1){
    const edges=[];for(let i=0;i<points.length;i++){
      const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz)||1;
      edges.push([-1,1].map(sign=>new THREE.Vector3(points[i].x-dz/length*width/2*sign,0,points[i].z+dx/length*width/2*sign)));
    }
    // Cut each strip against the actual terrain triangles, rather than bridging hills.
    const vertices=[];for(let i=1;i<edges.length;i++)for(const triangle of [[edges[i-1][0],edges[i][0],edges[i-1][1]],[edges[i-1][1],edges[i][0],edges[i][1]]]){
      for(const p of this.terrainPolygonTriangles(triangle))vertices.push(p.x,p.y+.12,p.z);
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,transparent:true,opacity,toneMapped:false,depthWrite:false,fog:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
    mesh.userData={illustrative:true,widthM:width,source:'historical average; not surveyed piste edges',crossSections:edges};return mesh;
  }
  terrainPolygonTriangles(outline){
    const T=this.T,b=T.bounds,west=this.project(b.west,this.center[1])[0],step=this.scale*(b.east-b.west)*Math.PI/180/(T.width-1);
    const xs=outline.map(p=>p.x),zs=outline.map(p=>p.z),area=outline.reduce((sum,p,i)=>{const q=outline[(i+1)%outline.length];return sum+p.x*q.z-q.x*p.z;},0);
    if(Math.abs(area)<1e-8)return [];const winding=Math.sign(area),result=[];
    const col=x=>Math.max(0,Math.min(T.width-2,Math.floor((x-west)/step))),row=z=>Math.max(0,Math.min(T.height-2,Math.floor((b.north-this.unproject(0,z)[1])/(b.north-b.south)*(T.height-1))));
    for(let y=row(Math.min(...zs));y<=row(Math.max(...zs));y++)for(let x=col(Math.min(...xs));x<=col(Math.max(...xs));x++){
      const point=(xx,yy)=>new THREE.Vector3(west+xx*step,T.elevations[yy*T.width+xx]-this.base,this.rowZ[yy]),a=point(x,y),bb=point(x,y+1),c=point(x+1,y),d=point(x+1,y+1);
      for(let polygon of [[a,bb,c],[c,bb,d]]){
        for(let j=0;j<outline.length&&polygon.length>=3;j++){
          const start=outline[j],end=outline[(j+1)%outline.length],side=p=>winding*((end.x-start.x)*(p.z-start.z)-(end.z-start.z)*(p.x-start.x)),clipped=[];
          for(let k=0;k<polygon.length;k++){const p=polygon[k],q=polygon[(k+1)%polygon.length],sp=side(p),sq=side(q),ip=sp>=-1e-8,iq=sq>=-1e-8;if(ip)clipped.push(p);if(ip!==iq)clipped.push(p.clone().lerp(q,sp/(sp-sq)));}polygon=clipped;
        }
        for(let j=1;j<polygon.length-1;j++)result.push(polygon[0],polygon[j],polygon[j+1]);
      }
    }
    return result;
  }
  tube(points,radius,color,opacity=1){
    const curve=new THREE.CurvePath();for(let i=1;i<points.length;i++)if(points[i].distanceTo(points[i-1])>.001)curve.add(new THREE.LineCurve3(points[i-1],points[i]));
    const g=curve.curves.length?new THREE.TubeGeometry(curve,Math.max(2,points.length),radius,5,false):new THREE.BufferGeometry();return new THREE.Mesh(g,new THREE.MeshBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:opacity===1,toneMapped:false}));
  }
  buildRoutes(){
    this.pickObjects=[];this.routePoints=[];
    for(const r of this.data.runs){
      const points=r.samples.map(s=>this.vector(s,2.4)),color=COLORS[difficultyKey(r)],width=referenceWidth(r);
      // A constant-width, translucent reference band uses the published average only.
      const band=Number.isFinite(width)&&width>0?this.makeRibbon(points,width,color,.2):null;
      if(band){band.userData.routeId=r.id;this.scene.add(band);this.pickObjects.push(band);}
      const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color,transparent:true,opacity:.96,depthWrite:false,toneMapped:false,fog:false}));line.userData.routeId=r.id;this.scene.add(line);this.pickObjects.push(line);
      const route={...r,id:String(r.id),points,line,band};this.routeMap.set(String(r.id),route);for(const p of points)this.routePoints.push({x:p.x,z:p.z,r:13});
    }
    for(const l of this.data.lifts){const coords=l.coordinates||[];if(coords.length<2)continue;const restricted=l.accessStatus==='restricted_source_note',points=coords.map(c=>this.vector(c,25));const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineDashedMaterial({color:restricted?0xa26b52:0x6c8478,dashSize:28,gapSize:18,transparent:true,opacity:.6}));line.userData={sourceId:l.id,accessStatus:l.accessStatus,heightIsSchematic:true};line.computeLineDistances();this.scene.add(line);if(restricted)this.addLabel('训练用索道 · 源备注',coords[Math.floor(coords.length/2)],'restricted');}
    this.buildRider();
  }
  buildRider(){
    // All dimensions are metres. A nominal 1.75m adult is drawn in a bent-knee stance;
    // the posed silhouette is about 1.5m, and is never enlarged to a screen-space size.
    const rider=new THREE.Group();rider.name='真实米制单板滑手 · 弯膝姿态';rider.userData={standingHeightM:1.75,pose:'bent knees',boardLengthM:1.55,screenSpaceScaling:false};
    const jacket=new THREE.MeshStandardMaterial({color:0xd66c36,roughness:.85}),pants=new THREE.MeshStandardMaterial({color:0x233e4c,roughness:1}),dark=new THREE.MeshStandardMaterial({color:0x192c35,roughness:.8}),helmet=new THREE.MeshStandardMaterial({color:0xf1bd58,roughness:.55}),boardMat=new THREE.MeshStandardMaterial({color:0x1c5265,roughness:.6}),goggle=new THREE.MeshStandardMaterial({color:0x224b60,roughness:.25,metalness:.25});
    const boardGeo=new THREE.CapsuleGeometry(.145,1.26,4,12).rotateX(Math.PI/2),board=new THREE.Mesh(boardGeo,boardMat);board.scale.y=.1;board.position.y=.025;board.name='1.55m snowboard';board.userData={lengthM:1.55,widthM:.29};rider.add(board);this.snowboard=board;
    const limb=(a,b,radius,material,parent=rider)=>{const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b),delta=bv.clone().sub(av),m=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius*.92,delta.length(),8),material);m.position.copy(av).add(bv).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());parent.add(m);return m;};
    for(const sign of [-1,1]){
      const boot=new THREE.Mesh(new THREE.BoxGeometry(.28,.13,.12),dark);boot.position.set(.025,.115,sign*.30);boot.rotation.y=sign*.14;rider.add(boot);
      const ankle=[0,.15,sign*.30],knee=[.285,.435,sign*.25],hip=[-.025,.72,sign*.14];limb(ankle,knee,.064,pants);limb(knee,hip,.085,pants);
    }
    const upper=new THREE.Group();upper.position.y=.72;rider.add(upper);this.riderUpper=upper;
    const torso=new THREE.Mesh(new THREE.SphereGeometry(1,12,10),jacket);torso.scale.set(.145,.25,.245);torso.position.set(.025,.24,0);upper.add(torso);
    for(const sign of [-1,1]){const shoulder=[.05,.41,sign*.21],elbow=[.18,.24,sign*.34],hand=[.29,.33,sign*.45];limb(shoulder,elbow,.053,jacket,upper);limb(elbow,hand,.047,jacket,upper);const glove=new THREE.Mesh(new THREE.SphereGeometry(.055,8,6),dark);glove.position.set(...hand);upper.add(glove);}
    const head=new THREE.Mesh(new THREE.SphereGeometry(.13,12,10),helmet);head.position.set(.09,.63,0);upper.add(head);
    const goggles=new THREE.Mesh(new THREE.BoxGeometry(.035,.065,.19),goggle);goggles.position.set(.215,.65,0);upper.add(goggles);
    rider.visible=false;this.rider=rider;this.marker=rider;this.scene.add(rider);
  }
  routeFrame(t=this.progress){
    if(!this.selected)return null;const length=Math.max(.1,this.selected.profile.lengthM),s=this.sampleAt(t),a=this.sampleAt(Math.max(0,t-6/length)),b=this.sampleAt(Math.min(1,t+6/length));
    const forward=b.point.clone().sub(a.point);forward.y=0;if(forward.lengthSq()<1e-8)forward.set(0,0,1);forward.normalize();
    return {sample:s,forward,right:new THREE.Vector3(forward.z,0,-forward.x)};
  }
  updateRider(frame=this.routeFrame()){
    if(!frame||!this.rider)return;const p=frame.sample.point,f=frame.forward,x=p.x,z=p.z,gx=(this.height(x+2,z)-this.height(x-2,z))/4,gz=(this.height(x,z+2)-this.height(x,z-2))/4;
    const up=new THREE.Vector3(-gx,1,-gz).normalize(),forward=new THREE.Vector3(f.x,gx*f.x+gz*f.z,f.z).normalize(),right=up.clone().cross(forward).normalize();
    this.rider.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right,up,forward));
    let y=this.height(x,z)+.035;for(const sx of [-.145,.145])for(const sz of [-.775,.775]){const q=new THREE.Vector3(sx,0,sz).applyQuaternion(this.rider.quaternion);y=Math.max(y,this.height(x+q.x,z+q.z)-q.y+.035);}
    this.rider.position.set(x,y,z);this.rider.scale.set(1,1,1);const phase=frame.sample.distance*.085;this.riderUpper.rotation.z=Math.sin(phase)*.035;this.riderUpper.rotation.y=Math.sin(phase*.7)*.025;
    this.rider.visible=!!this.selected&&this.riderEnabled!==false&&this.mode!=='ride';
  }
  setRiderVisible(visible){this.riderEnabled=!!visible;this.syncRouteVisibility();return this.riderEnabled;}
  buildContext(){
    const context=this.data.context||{};
    for(const road of context.roads||[]){const coords=road.geometryType==='Polygon'?road.coordinates[0]:road.coordinates;if(coords.length<2)continue;const pts=[];for(let i=1;i<coords.length;i++){const a=coords[i-1],b=coords[i],pa=this.project(...a),pb=this.project(...b),n=Math.ceil(Math.hypot(pb[0]-pa[0],pb[1]-pa[1])/35);for(let j=0;j<n;j++)pts.push(this.vector([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n],1));}pts.push(this.vector(coords.at(-1),1));this.scene.add(this.tube(pts,2,0xa0ad99,.6));}
    for(const water of context.water||[]){if(water.geometryType!=='Polygon')continue;const ring=water.coordinates[0].map(c=>this.project(...c));this.addFootprint(ring,0,0xabcbd0,0xabcbd0);}
    for(const building of context.buildings||[]){if(building.geometryType!=='Polygon')continue;const ring=building.coordinates[0].map(c=>this.project(...c));this.addFootprint(ring,Number.isFinite(building.heightM)?building.heightM:0,0xe5e8da,0x76988e);}
    // Keep mapped forest extent; do not invent individual trees or obstacles.
  }
  addFootprint(ring,height,color,roofColor){
    if(ring.length<4)return;if(ring[0][0]===ring.at(-1)[0]&&ring[0][1]===ring.at(-1)[1])ring=ring.slice(0,-1);
    const points=ring.map(p=>new THREE.Vector2(p[0],p[1]));const triangles=THREE.ShapeUtils.triangulateShape(points,[]);
    if(!height){
      // Unknown building heights stay footprints, clipped to the same ground triangles.
      const vertices=[];for(const t of triangles){const outline=t.map(i=>new THREE.Vector3(ring[i][0],0,ring[i][1]));for(const p of this.terrainPolygonTriangles(outline))vertices.push(p.x,p.y+.18,p.z);}
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));this.scene.add(new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:roofColor,side:THREE.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})));return;
    }
    const y=ring.reduce((s,p)=>s+this.height(...p),0)/ring.length+1;
    const vertices=[],indices=[];for(const p of ring)vertices.push(p[0],y+height,p[1]);for(const t of triangles)indices.push(t[0],t[2],t[1]);
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setIndex(indices);g.computeVertexNormals();this.scene.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:roofColor,side:THREE.DoubleSide,roughness:.9})));
    if(!height)return;const vs=[],ix=[];for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length],k=i*4;vs.push(a[0],y,a[1],b[0],y,b[1],a[0],y+height,a[1],b[0],y+height,b[1]);ix.push(k,k+2,k+1,k+1,k+2,k+3);}
    const side=new THREE.BufferGeometry();side.setAttribute('position',new THREE.Float32BufferAttribute(vs,3));side.setIndex(ix);side.computeVertexNormals();this.scene.add(new THREE.Mesh(side,new THREE.MeshStandardMaterial({color,side:THREE.DoubleSide,roughness:1})));
  }
  addLabels(){for(const p of this.data.landmarks||[])this.addLabel(p.name,p.coordinates,'peak');this.addLabel('北侧',[this.center[0],this.T.bounds.north-.001],'peak');}
  addLabel(name,ll,kind='place'){const el=document.createElement('span');el.className=`map-label ${kind}`;el.textContent=name;let layer=this.stage.querySelector('#map-labels');if(!layer){layer=document.createElement('div');layer.id='map-labels';this.stage.append(layer);}layer.append(el);const item={el,position:this.vector(ll,26),kind};this.labels.push(item);return item;}
  fit(points,top=false){
    if(!points.length)return;this.fitPoints=points;this.fitTop=top;const damping=this.controls.enableDamping;this.controls.enableDamping=false;this.controls.update();this.controls.enableDamping=damping;
    const box=new THREE.Box3().setFromPoints(points),center=box.getCenter(new THREE.Vector3());const direction=top?new THREE.Vector3(0,1,.0001):new THREE.Vector3(.35,.8,-1).normalize();
    this.controls.target.copy(center);this.camera.position.copy(center).addScaledVector(direction,8000);this.camera.lookAt(center);this.camera.updateMatrixWorld();const right=new THREE.Vector3(1,0,0).applyQuaternion(this.camera.quaternion),up=new THREE.Vector3(0,1,0).applyQuaternion(this.camera.quaternion),tan=Math.tan(this.camera.fov*Math.PI/360);let d=400;
    for(const v of points){const p=v.clone().sub(center),depth=p.dot(direction);d=Math.max(d,Math.abs(p.dot(right))/(tan*this.camera.aspect*.8)+depth,Math.abs(p.dot(up))/(tan*.78)+depth);}
    this.controls.maxDistance=Math.max(16000,d*1.05);this.camera.near=.5;this.camera.far=Math.max(25000,d*1.4);this.camera.updateProjectionMatrix();this.camera.position.copy(center).addScaledVector(direction,d);if(this.scene.fog){this.scene.fog.near=Math.max(18000,d+4000);this.scene.fog.far=this.scene.fog.near+40000;}this.controls.update();this.needsRender=true;
  }
  overview(top=false){this.pause();this.mode='orbit';this.controls.enabled=true;this.syncRouteVisibility();this.fit(this.landPoints,top);this.events.onMode?.('orbit');}
  setRoute(id){
    this.pause();const r=this.routeMap.get(String(id));if(!r)return false;this.selected=r;this.progress=0;this.marker.visible=true;
    if(this.highlight){this.scene.remove(this.highlight);this.highlight.geometry.dispose();this.highlight.material.dispose();}
    this.highlight=r.band?this.tube(r.points.map(p=>p.clone().add(new THREE.Vector3(0,1,0))),1.5,0xc66535):new THREE.Line(new THREE.BufferGeometry().setFromPoints(r.points),new THREE.LineBasicMaterial({color:0xc66535,toneMapped:false}));this.highlight.material.fog=false;this.scene.add(this.highlight);
    if(this.rideGuide){this.scene.remove(this.rideGuide);this.rideGuide.geometry.dispose();this.rideGuide.material.dispose();}
    this.rideGuide=this.tube(r.points.map(p=>new THREE.Vector3(p.x,this.height(p.x,p.z)+.12,p.z)),.045,0xd67546,.9);this.rideGuide.material.fog=false;this.scene.add(this.rideGuide);
    for(const route of this.routeMap.values()){const active=route.id===r.id;route.line.material.transparent=true;route.line.material.depthWrite=false;route.line.material.opacity=active?1:.4;route.line.material.color.setHex(active?0xc66535:COLORS[difficultyKey(route)]);if(route.band){route.band.material.color.setHex(active?0xd17835:COLORS[difficultyKey(route)]);route.band.material.opacity=active?.52:.16;route.band.renderOrder=active?2:1;}}
    this.updateWidthGuide();this.createRouteWidthLabels();this.updateNearbyStations();this.setView('orbit');this.seek(0);return true;
  }
  updateNearbyStations(){
    for(const l of this.stationLabels||[]){l.el.remove();this.labels=this.labels.filter(item=>item!==l);}this.stationLabels=[];
    const ends=[this.selected.points[0],this.selected.points.at(-1)];
    const nearest=(this.data.stations||[]).filter(s=>s.tags?.name).map(s=>{const p=this.vector(s.coordinates,2);return {s,p,d:Math.min(...ends.map(e=>Math.hypot(e.x-p.x,e.z-p.z)))}}).filter(s=>s.d<180).sort((a,b)=>a.d-b.d).slice(0,4);
    for(const {s,p} of nearest){const l=this.addLabel(s.tags.name+' · 附近，接续待核实',s.coordinates,'station');l.position.copy(p);this.stationLabels.push(l);}
  }
  createRouteWidthLabels(){
    for(const l of this.routeWidthLabels||[]){l.el.remove();this.labels=this.labels.filter(item=>item!==l);}this.routeWidthLabels=[];
    const width=referenceWidth(this.selected),known=Number.isFinite(width)&&width>0;
    for(const t of known?[.5,.23,.77]:[.5]){
      const frame=this.routeFrame(t),p=frame.sample.point,main=t===.5;
      const label=this.addLabel(known?(main?`${this.selected.name} · 旧表均宽 ${width} 米`:`旧表均宽 ${width} 米`):`${this.selected.name} · ${this.selected.width?'范围待核实':'宽度未公开'}`,this.unproject(p.x,p.z),known?'route-width':'route-width unknown');
      label.position.set(p.x,this.height(p.x,p.z)+.8,p.z);label.routeWidth=true;label.main=main;label.known=known;
      if(known)label.endpoints=[-1,1].map(sign=>{const x=p.x+frame.right.x*width/2*sign,z=p.z+frame.right.z*width/2*sign;return new THREE.Vector3(x,this.height(x,z)+.8,z);});
      this.routeWidthLabels.push(label);
    }
    if(!this.widthOverlay&&typeof document!=='undefined'){
      this.widthOverlay=document.createElementNS('http://www.w3.org/2000/svg','svg');this.widthOverlay.classList.add('route-width-overlay');this.widthOverlay.setAttribute('aria-hidden','true');this.stage.append(this.widthOverlay);
    }
  }
  updateWidthGuide(){
    if(this.widthDemo){this.scene.remove(this.widthDemo);this.widthDemo.traverse(o=>{o.geometry?.dispose();if(o.material)o.material.dispose();});this.widthDemo=null;this.widthGuide=null;this.widthPatch=null;this.widthBoundary=null;}
    if(this.widthLabel){this.widthLabel.el.remove();this.labels=this.labels.filter(l=>l!==this.widthLabel);this.widthLabel=null;}
    this.widthDemo=null;
    const width=this.selected?referenceWidth(this.selected):null;if(!Number.isFinite(width)||width<=0)return;
    const length=Math.min(20,this.selected.profile.lengthM),cols=Math.max(2,Math.ceil(width/4)),rows=Math.max(2,Math.ceil(length/4));
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(1024*3),3).setUsage(THREE.DynamicDrawUsage));geometry.setDrawRange(0,0);
    const demo=new THREE.Group();demo.name='官网旧表均宽的20米局部参考片 · 非真实雪道边界';demo.userData={illustrative:true,widthM:width,lengthM:length,spanMeasure:'horizontal metres; not surveyed local surface width',source:'historical same-name piste average, not measured local edges',cols,rows};
    const patch=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:0xd59652,side:THREE.DoubleSide,transparent:true,opacity:.14,depthWrite:false,toneMapped:false,fog:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));demo.add(patch);
    const boundaryGeo=new THREE.BufferGeometry();boundaryGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array((cols+rows)*4*3),3).setUsage(THREE.DynamicDrawUsage));
    const boundary=new THREE.LineSegments(boundaryGeo,new THREE.LineDashedMaterial({color:0x9c602a,dashSize:1.8,gapSize:1.4,transparent:true,opacity:.95,depthWrite:false,toneMapped:false,fog:false}));demo.add(boundary);
    const rulerGeo=new THREE.BufferGeometry();rulerGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array((cols+1)*3),3).setUsage(THREE.DynamicDrawUsage));
    const ruler=new THREE.Line(rulerGeo,new THREE.LineDashedMaterial({color:0x805022,dashSize:1.8,gapSize:1.4,depthWrite:false,transparent:true,opacity:1,toneMapped:false,fog:false}));demo.add(ruler);
    this.widthDemo=demo;this.widthPatch=patch;this.widthBoundary=boundary;this.widthGuide=ruler;this.scene.add(demo);
    const s=this.sampleAt(this.progress);this.widthLabel=this.addLabel(`平均宽 ${width} 米 · 示意`,this.unproject(s.point.x,s.point.z),'width-guide');this.updateWidthGeometry();
  }
  updateWidthGeometry(frame=this.routeFrame()){
    if(!this.widthDemo||!frame)return;const {widthM:width,lengthM:length,cols,rows}=this.widthDemo.userData,p=frame.sample.point,f=frame.forward,r=frame.right,attr=this.widthPatch.geometry.attributes.position;
    // The coloured area is only a short measuring aid. It neither changes terrain nor clears trees.
    const at=(cross,along,raise=.12)=>{const x=p.x+r.x*cross+f.x*along,z=p.z+r.z*cross+f.z*along;return new THREE.Vector3(x,this.height(x,z)+raise,z);};
    this.widthFramePoints=[];for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++)if(y===0||y===rows||x===0||x===cols)this.widthFramePoints.push(at((x/cols-.5)*width,(y/rows-.5)*length));
    // Clip the actual DEM triangles, so the reference patch cannot sink into a differently triangulated slope.
    const clipped=this.referencePatchTriangles(frame,width,length);let patchAttr=attr;if(clipped.length>attr.count){patchAttr=new THREE.BufferAttribute(new Float32Array(clipped.length*3),3).setUsage(THREE.DynamicDrawUsage);this.widthPatch.geometry.dispose();this.widthPatch.geometry=new THREE.BufferGeometry();this.widthPatch.geometry.setAttribute('position',patchAttr);}
    clipped.forEach((q,i)=>patchAttr.setXYZ(i,q.x,q.y+.04,q.z));patchAttr.needsUpdate=true;this.widthPatch.geometry.setDrawRange(0,clipped.length);this.widthPatch.geometry.boundingSphere=new THREE.Sphere().setFromPoints(clipped);this.widthPatch.geometry.boundingSphere.center.y+=.04;
    const edges=[];for(const sign of [-1,1]){for(let j=0;j<cols;j++)edges.push(at((j/cols-.5)*width,sign*length/2,.18),at(((j+1)/cols-.5)*width,sign*length/2,.18));for(let j=0;j<rows;j++)edges.push(at(sign*width/2,(j/rows-.5)*length,.18),at(sign*width/2,((j+1)/rows-.5)*length,.18));}
    const edgeAttr=this.widthBoundary.geometry.attributes.position;edges.forEach((q,i)=>edgeAttr.setXYZ(i,q.x,q.y,q.z));edgeAttr.needsUpdate=true;this.widthBoundary.geometry.computeBoundingSphere();this.updateDashDistances(this.widthBoundary,true);
    const rulerAttr=this.widthGuide.geometry.attributes.position;for(let j=0;j<=cols;j++){const q=at((j/cols-.5)*width,0,.20);rulerAttr.setXYZ(j,q.x,q.y,q.z);}rulerAttr.needsUpdate=true;this.widthGuide.geometry.computeBoundingSphere();this.updateDashDistances(this.widthGuide,false);
    this.widthLabel.position.copy(at(0,Math.min(6,length/2),2));
    this.widthLabel.endpoints=[at(-width/2,0,.8),at(width/2,0,.8)];
  }
  updateDashDistances(line,segments){
    const p=line.geometry.attributes.position;let d=line.geometry.attributes.lineDistance;if(!d){d=new THREE.BufferAttribute(new Float32Array(p.count),1).setUsage(THREE.DynamicDrawUsage);line.geometry.setAttribute('lineDistance',d);}let distance=0;d.setX(0,0);
    for(let i=1;i<p.count;i++){if(!segments||i%2)distance+=Math.hypot(p.getX(i)-p.getX(i-1),p.getY(i)-p.getY(i-1),p.getZ(i)-p.getZ(i-1));d.setX(i,distance);}d.needsUpdate=true;
  }
  referencePatchTriangles(frame,width,length){
    const T=this.T,b=T.bounds,p=frame.sample.point,r=frame.right,f=frame.forward,corners=[];for(const cross of [-width/2,width/2])for(const along of [-length/2,length/2])corners.push([p.x+r.x*cross+f.x*along,p.z+r.z*cross+f.z*along]);
    const west=this.project(b.west,this.center[1])[0],step=this.scale*(b.east-b.west)*Math.PI/180/(T.width-1),xmin=Math.min(...corners.map(q=>q[0])),xmax=Math.max(...corners.map(q=>q[0])),zmin=Math.min(...corners.map(q=>q[1])),zmax=Math.max(...corners.map(q=>q[1]));
    const col=x=>Math.max(0,Math.min(T.width-2,Math.floor((x-west)/step))),row=z=>Math.max(0,Math.min(T.height-2,Math.floor((b.north-this.unproject(0,z)[1])/(b.north-b.south)*(T.height-1))));
    const clip=(polygon,axis,limit,sign)=>{const out=[];for(let i=0;i<polygon.length;i++){const a=polygon[i],bb=polygon[(i+1)%polygon.length],va=axis(a),vb=axis(bb),ia=(va-limit)*sign>=-1e-8,ib=(vb-limit)*sign>=-1e-8;if(ia)out.push(a);if(ia!==ib)out.push(a.clone().lerp(bb,(limit-va)/(vb-va)));}return out;};
    const cross=q=>(q.x-p.x)*r.x+(q.z-p.z)*r.z,along=q=>(q.x-p.x)*f.x+(q.z-p.z)*f.z,result=[];
    for(let y=row(zmin);y<=row(zmax);y++)for(let x=col(xmin);x<=col(xmax);x++){
      const q=(xx,yy)=>new THREE.Vector3(west+xx*step,T.elevations[yy*T.width+xx]-this.base,this.rowZ[yy]),a=q(x,y),bb=q(x,y+1),c=q(x+1,y),d=q(x+1,y+1);
      for(let polygon of [[a,bb,c],[c,bb,d]]){for(const [axis,limit,sign] of [[cross,-width/2,1],[cross,width/2,-1],[along,-length/2,1],[along,length/2,-1]]){polygon=clip(polygon,axis,limit,sign);if(polygon.length<3)break;}for(let i=1;i<polygon.length-1;i++)result.push(polygon[0],polygon[i],polygon[i+1]);}
    }
    return result;
  }
  syncRouteVisibility(){
    const close=this.mode!=='orbit';for(const r of this.routeMap.values()){r.line.visible=!close;if(r.band)r.band.visible=!close||(r===this.selected&&this.mode!=='ride');}
    if(this.highlight)this.highlight.visible=!close;if(this.rideGuide)this.rideGuide.visible=close;
    if(this.rider)this.rider.visible=!!this.selected&&this.riderEnabled!==false&&this.mode!=='ride';if(this.widthDemo)this.widthDemo.visible=this.mode!=='ride';
    if(this.widthPatch)this.widthPatch.visible=!this.selected?.band;if(this.widthBoundary)this.widthBoundary.visible=!this.selected?.band;
    this.needsRender=true;
  }
  setView(mode){
    if(mode==='firstperson'||mode==='first-person')mode='ride';if(!['orbit','follow','ride','width'].includes(mode)||(!this.selected&&mode!=='orbit'))return false;
    const damping=this.controls.enableDamping;this.controls.enableDamping=false;this.controls.update();this.controls.enableDamping=damping;
    this.mode=mode;this.widthManual=false;this.controls.enabled=mode==='orbit'||mode==='width';this.controls.minDistance=mode==='width'?3:12;this.camera.near=mode==='orbit'?.5:.1;this.camera.far=mode==='orbit'?25000:15000;this.camera.updateProjectionMatrix();this.syncRouteVisibility();if(mode==='orbit'&&this.selected)this.fit(this.selected.points);else this.updateRideCamera(true);this.events.onMode?.(mode);return true;
  }
  sampleAt(t){
    const r=this.selected;if(!r||!Number.isFinite(t))return null;const s=r.samples,d=Math.min(1,Math.max(0,t))*r.profile.lengthM;let lo=1,hi=s.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(s[mid][2]<d)lo=mid+1;else hi=mid;}const a=s[lo-1],b=s[lo],f=Math.max(0,Math.min(1,(d-a[2])/Math.max(.001,b[2]-a[2])));const lon=a[0]+(b[0]-a[0])*f,lat=a[1]+(b[1]-a[1])*f,p=this.vector([lon,lat],2.4);return {point:p,distance:d,altitude:this.height(p.x,p.z)+this.base,slope:a[4]===null||b[4]===null?null:a[4]+(b[4]-a[4])*f};
  }
  seek(t,immediate=true){t=Number(t);if(!Number.isFinite(t))return false;this.progress=Math.max(0,Math.min(1,t));const frame=this.routeFrame(),s=frame?.sample;if(!s)return false;this.updateRider(frame);this.updateWidthGeometry(frame);if(this.mode==='width')this.widthManual=false;if(this.mode!=='orbit'&&immediate)this.updateRideCamera(true);this.needsRender=true;this.events.onProgress?.({...s,progress:this.progress,playing:this.playing});return true;}
  widthCamera(frame){
    const p=frame.sample.point,look=new THREE.Vector3(p.x,this.height(p.x,p.z)+.8,p.z),direction=frame.forward.clone().multiplyScalar(-.7).addScaledVector(frame.right,.16);direction.y=.85;direction.normalize();
    const basisCamera=new THREE.PerspectiveCamera(this.camera.fov,this.camera.aspect,.1,15000);basisCamera.position.copy(look).add(direction);basisCamera.lookAt(look);const right=new THREE.Vector3(1,0,0).applyQuaternion(basisCamera.quaternion),up=new THREE.Vector3(0,1,0).applyQuaternion(basisCamera.quaternion),tan=Math.tan(this.camera.fov*Math.PI/360);
    let distance=14;const points=this.widthDemo?this.widthFramePoints:[this.rider.position.clone(),this.rider.position.clone().add(new THREE.Vector3(0,1.75,0))];
    for(const v of points){const q=v.clone().sub(look),depth=q.dot(direction);distance=Math.max(distance,Math.abs(q.dot(right))/(tan*this.camera.aspect*.72)+depth,Math.abs(q.dot(up))/(tan*.66)+depth);}
    return {look,desired:look.clone().addScaledVector(direction,distance)};
  }
  keepCameraAboveTerrain(desired,look,clearance){
    desired.y=Math.max(desired.y,this.height(desired.x,desired.z)+clearance);
    // Protect both the camera point and the sightline to the human against intervening ridges.
    for(let i=1;i<12;i++){const t=i/12,x=look.x+(desired.x-look.x)*t,z=look.z+(desired.z-look.z)*t,minimum=this.height(x,z)+.3;desired.y=Math.max(desired.y,look.y+(minimum-look.y)/t);}
    return desired;
  }
  updateRideCamera(immediate=false){
    if(!this.selected||this.mode==='orbit'||(this.mode==='width'&&this.widthManual&&!this.playing))return false;const frame=this.routeFrame(),length=Math.max(.1,this.selected.profile.lengthM),s=frame.sample,forward=frame.forward,ahead=this.sampleAt(Math.min(1,this.progress+60/length));
    let desired,look;if(this.mode==='ride'){
      desired=s.point.clone();desired.y=this.height(desired.x,desired.z)+1.6;look=ahead.point.clone();look.y=this.height(look.x,look.z)+1.6;
      // Extend the terminal tangent continuously: no last-percent camera flip or zero look vector.
      const extra=Math.max(0,s.distance+60-length);if(extra){const end=this.sampleAt(1).point,prior=this.sampleAt(Math.max(0,1-Math.min(35,length)/length)).point,tangent=end.clone().sub(prior),n=Math.hypot(tangent.x,tangent.z)||1;look.copy(end).addScaledVector(tangent,extra/n);look.y-=.8;}
      look.y=Math.max(look.y,this.height(look.x,look.z)+1.6);
    }else if(this.mode==='width'){
      ({desired,look}=this.widthCamera(frame));this.keepCameraAboveTerrain(desired,look,2);
    }else{
      look=this.rider.position.clone().add(new THREE.Vector3(0,.85,0));desired=this.rider.position.clone().addScaledVector(forward,-7.5).addScaledVector(frame.right,2.2);desired.y+=3.3;this.keepCameraAboveTerrain(desired,look,1.8);
    }
    const oldPosition=this.camera.position.clone(),oldQuaternion=this.camera.quaternion.clone(),alpha=immediate?1:1-Math.exp(-Math.max(.001,this.frameDelta||1/60)/.12);
    this.camera.position.lerp(desired,alpha);this.camera.position.y=Math.max(this.camera.position.y,this.height(this.camera.position.x,this.camera.position.z)+(this.mode==='ride'?1.6:1.8));this.camera.lookAt(look);const targetQuaternion=this.camera.quaternion.clone();this.camera.quaternion.copy(oldQuaternion).slerp(targetQuaternion,alpha);this.controls.target.copy(look);
    return this.camera.position.distanceToSquared(oldPosition)>1e-7||1-Math.abs(this.camera.quaternion.dot(oldQuaternion))>1e-9;
  }
  play(speed=2){if(!this.selected||this.selected.previewDirection?.automaticPlaybackAllowed===false)return false;speed=Number(speed);this.speed=Number.isFinite(speed)?Math.max(.1,Math.min(10,speed)):2;if(this.progress>=.999)this.seek(0);if(this.mode==='orbit')this.setView('follow');this.widthManual=false;this.playing=true;this.needsRender=true;this.events.onPlay?.(true);return true;}
  pause(){this.playing=false;this.events.onPlay?.(false);}
  focusLocation(coords,name){if(!Array.isArray(coords)||coords.length<2||!coords.slice(0,2).every(Number.isFinite))return false;this.pause();this.mode='orbit';this.fitPoints=null;this.controls.enabled=true;this.syncRouteVisibility();const p=this.vector(coords,0);this.camera.position.copy(p).add(new THREE.Vector3(240,420,-550));this.controls.target.copy(p);this.controls.update();if(this.hotelLabel){this.hotelLabel.el.remove();this.labels=this.labels.filter(l=>l!==this.hotelLabel);}this.hotelLabel=this.addLabel(name,coords);this.events.onMode?.('orbit');this.needsRender=true;return true;}
  resize(){const w=this.stage.clientWidth,h=this.stage.clientHeight;if(!w||!h)return;this.renderer.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();for(const l of this.labels){l.labelWidth=null;l.labelHeight=null;}if(this.mode==='orbit'&&this.fitPoints)this.fit(this.fitPoints,this.fitTop);this.needsRender=true;}
  updateLabels(){
    const width=this.stage.clientWidth,height=this.stage.clientHeight,occupied=[{left:0,right:width,top:0,bottom:52},{left:0,right:width,top:height-30,bottom:height}];
    const stageBox=this.stage.getBoundingClientRect?.();
    if(stageBox)for(const selector of ['.width-readout','.camera-notice','.live-hud']){const el=this.stage.querySelector(selector);if(!el||el.hidden)continue;const b=el.getBoundingClientRect();occupied.push({left:b.left-stageBox.left-5,right:b.right-stageBox.left+5,top:b.top-stageBox.top-5,bottom:b.bottom-stageBox.top+5});}
    const rulerNear=this.widthLabel&&['width','follow'].includes(this.mode);
    if(this.widthDemo)this.widthDemo.visible=!!rulerNear;
    const priority=l=>l===this.hotelLabel?5:l.routeWidth?(l.main?4:2):l.kind==='width-guide'?3:1;
    const drawing=[],project=p=>{const n=p.clone().project(this.camera);return {x:(n.x+1)*width/2,y:(1-n.y)*height/2,z:n.z};};
    for(const l of [...this.labels].sort((a,b)=>priority(b)-priority(a))){
      const p=l.position.clone().project(this.camera),offscreen=p.z>1||p.z< -1||p.x< -1||p.x>1||p.y< -1||p.y>1;
      if(this.mode==='ride'||offscreen||(l.kind==='width-guide'&&!rulerNear)||(l.routeWidth&&(this.mode!=='orbit'||(!l.main&&width<600)))){l.el.hidden=true;continue;}
      if(l.routeWidth||l.kind==='station'){const direction=l.position.clone().sub(this.camera.position),distance=direction.length(),ray=new THREE.Raycaster(this.camera.position,direction.normalize(),0,Math.max(0,distance-1.5));if(ray.intersectObject(this.terrainMesh).length){l.el.hidden=true;continue;}}
      l.el.hidden=false;const w=l.labelWidth||(l.labelWidth=l.el.offsetWidth||Math.min(width-16,(l.el.textContent?.length||8)*10+16)),h=l.labelHeight||(l.labelHeight=l.el.offsetHeight||24);
      if(w>width-16){l.el.hidden=true;continue;}
      const px=(p.x+1)*width/2,py=(1-p.y)*height/2;
      // Hotel anchors take precedence. Smaller shifts or hiding prevent label pile-ups.
      const rulerOffset=l.endpoints?Math.min(-18,...l.endpoints.map(q=>project(q).y-py-12)):-18;
      const offsets=l.routeWidth||l.endpoints?[[0,rulerOffset],[0,rulerOffset-h-10],[w*.55,rulerOffset],[-w*.55,rulerOffset],[0,h+30]]:[[0,0],[0,-h-9],[0,h+9],[-w*.3,-h-9],[w*.3,-h-9]];let placed=false;
      for(const [dx,dy] of offsets){
        const x=Math.max(w/2+8,Math.min(width-w/2-8,px+dx)),y=Math.max(h+8,Math.min(height-8,py+dy));
        const box={left:x-w/2-4,right:x+w/2+4,top:y-h-4,bottom:y+4};
        if(occupied.some(b=>box.left<b.right&&box.right>b.left&&box.top<b.bottom&&box.bottom>b.top))continue;
        occupied.push(box);l.el.style.left=`${x}px`;l.el.style.top=`${y}px`;placed=true;
        if(l.endpoints){
          const [a,b]=l.endpoints.map(project),dx=b.x-a.x,dy=b.y-a.y,span=Math.hypot(dx,dy);
          if(a.z>=-1&&a.z<=1&&b.z>=-1&&b.z<=1&&span>1){
            const nx=-dy/span*5,ny=dx/span*5,head=Math.min(6,span*.25),ux=dx/span*head,uy=dy/span*head;
            drawing.push(`<path d="M${a.x-nx},${a.y-ny}L${a.x+nx},${a.y+ny}M${b.x-nx},${b.y-ny}L${b.x+nx},${b.y+ny}M${a.x},${a.y}L${b.x},${b.y}M${a.x+ux+nx*.6},${a.y+uy+ny*.6}L${a.x},${a.y}L${a.x+ux-nx*.6},${a.y+uy-ny*.6}M${b.x-ux+nx*.6},${b.y-uy+ny*.6}L${b.x},${b.y}L${b.x-ux-nx*.6},${b.y-uy-ny*.6}"/>`);
          }
        }
        if(l.routeWidth)drawing.push(`<path class="width-leader" d="M${px},${py}L${x},${y<py?y:y-h}"/><circle cx="${px}" cy="${py}" r="2.5"/>`);
        break;
      }
      l.el.hidden=!placed;
    }
    if(this.widthOverlay){this.widthOverlay.setAttribute('viewBox',`0 0 ${width} ${height}`);this.widthOverlay.innerHTML=`<g fill="none" stroke="#fffdf8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${drawing.join('')}</g><g fill="none" stroke="#91431e" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${drawing.join('')}</g>`;}
  }
  animate(time){if(this.disposed)return;if(!this.stage.isConnected){this.dispose();return;}this.frameId=requestAnimationFrame(this.animate);const dt=Math.min(.1,Math.max(0,(time-(this.lastTime||time))/1000));this.lastTime=time;this.frameDelta=dt;if(document.hidden||!this.stage.getClientRects().length)return;
    if(this.playing&&this.selected){this.progress=Math.min(1,this.progress+dt*18*this.speed/Math.max(.1,this.selected.profile.lengthM));this.seek(this.progress,false);if(this.progress===1)this.pause();}
    const changed=this.mode==='orbit'||(this.mode==='width'&&this.widthManual&&!this.playing)?this.controls.update():this.updateRideCamera();if(!this.needsRender&&!changed&&!this.playing)return;this.needsRender=false;this.camera.updateMatrixWorld(true);this.updateLabels();this.renderer.render(this.scene,this.camera);
  }
  dispose(){
    if(this.disposed)return;this.disposed=true;this.playing=false;cancelAnimationFrame(this.frameId);this.observer?.disconnect();this.controls?.dispose();const geometries=new Set(),materials=new Set();this.scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();this.renderer.dispose();
  }
}
