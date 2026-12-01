import { THREE } from '../engine/three-setup.js';
import { G, canvasTex, setMaxAnisotropy, freezeStaticWorld, buildInstancedDiningTables } from '../engine/resource-pool.js';
import { LightManager } from '../engine/light-manager.js';
import { gfxEngine } from '../engine/graphics.js';
import { createHudController } from '../engine/hud-perf.js';
import { getServerModeBadge, getWsUrl, getOwnerPinQuery, isLocalNetworkHost } from '../engine/network.js';

let lightManager = null;
const hudCtrl = createHudController();
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function safeId(s) {
  return String(s == null ? '' : s).replace(/[^a-zA-Z0-9_-]/g, '');
}

// ═══════════════════════════════════════
//  FIVE NIGHTS AT KEEVY'S — 3D
// ═══════════════════════════════════════

const CAM_NAMES={'1A':'Show Stage','1B':'Dining Hall','1C':'Supply Room','2A':'West Hall','2B':'West Corner','3':'East Hall','4A':'East Corner','5':'Pirate Cove','6':'Kitchen','7':'Arcade','8':'Party Room','9':'Ball Pit','10':'Prize Corner','11':'Laser Tag','12':'Basement','13':'Front Lobby','14':'Parking Lot','15':'Bowling Alley','16':'Theater','17':'Bumper Cars','18':'Mini Golf','19':'Costume Room','20':"Boss's Office"};
const ROUTES={robot:['1A','1B','3','4A','R'],keevy:['1A','1B','2A','2B','L'],cado:['1A','1B','1C','2A','2B','L'],poopy:['1A','1B','6','3','4A','R'],lily:['5','3','4A','R']};
const AI_LEVELS={robot:[1,3,5,8,12],keevy:[0,3,6,9,13],cado:[3,5,8,11,15],poopy:[0,2,5,8,12],lily:[1,3,6,9,14]};
const CHARS={keevy:{name:'Keevy',emoji:'🦉',color:'#ff3333',msg:"IT'S ME"},cado:{name:'Balloon Boy',emoji:'🎈',color:'#44aaff',msg:"HA HA HA! I'M SO HAPPY!"},poopy:{name:'Poopy',emoji:'💩',color:'#8B4513',msg:'YOU STEPPED IN IT'},lily:{name:'Lily',emoji:'🤖',color:'#2288ff',msg:'ARRR'},golden:{name:'Golden Keevy',emoji:'👾',color:'#FFD700',msg:"I'M STILL HERE"},
  littlekeevy:{name:'Little Keevy',emoji:'🦉',color:'#ff6699',msg:'YAY, I WON!'},
  eater:{name:'Eater',emoji:'🕷️',color:'#b36bff',msg:'NOM NOM... JUST KIDDING!'},
  smiler:{name:'Smiler',emoji:'😁',color:'#ffdd55',msg:'YOU FORGOT TO LOOK! SMILE!'},
  jumpbox:{name:'Jumpbox',emoji:'🎁',color:'#ff5577',msg:'POP! SURPRISE!'},
  robot:{name:'Robot',emoji:'🔩',color:'#66ddff',msg:'SYSTEM ERROR... GUARD FOUND'},
  leetrap:{name:'Leetrap',emoji:'🐰',color:'#a8b04a',msg:'YOU WOKE ME UP'},
  milmil:{name:'Mil-Mil',emoji:'🎭',color:'#dddddd',msg:'POP GOES THE GUARD'}};
// Eater, Smiler and Jumpbox never have scary jumpscares (always the friendly pop-up and a silly sound)
const FRIENDLY_JS=['eater','smiler','jumpbox'];
const SPECIAL_ANIMS=['eater','smiler','jumpbox','leetrap','milmil']; // playable, but not part of the normal stage-to-office AI
const HOUR_LEN=45; // seconds per in-game hour

// ── MAP (grid of 2m cells) ── 0 floor · 1 wall · 2 window · 3 door · 4 table · 5 solid prop (drawn separately)
// ── MAP: 7 = property fence (blocks walking, but you can see through it)
// The building fills columns 0-34 and rows 0-30 (BW×BH); the rest is the fenced-in yard and parking lot
const C=2,WALL_H=4.6,BW=45,BH=38,GW=57,GH=48; // grown to the east and south; every original room keeps its coordinates
// The building grew by OX metres to the east and OZ metres to the south (new east and south wings);
// everything outside (parking lot, back lot, fence) moved out by the same amount
const OX=20,OZ=14;
const isOutside=(x,z)=>x>=BW*C||z>=BH*C;
const grid=[];for(let r=0;r<GH;r++)grid.push(new Array(GW).fill(1));
function carve(c0,r0,c1,r1){for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)grid[r][c]=0;}
carve(9,1,15,2);   // show stage
carve(6,3,18,8);   // dining hall
carve(1,3,4,6);grid[5][5]=0;    // supply room
carve(20,3,23,5);grid[4][19]=0; // pirate cove
carve(20,7,23,9);grid[8][19]=0; // kitchen
carve(8,9,8,17);   // west hall
carve(16,9,16,17); // east hall
carve(10,15,14,18);// office
grid[16][9]=3;grid[16][15]=3;   // office doors
grid[17][9]=2;grid[17][15]=2;   // office windows
[[7,4],[10,4],[14,4],[17,4],[10,6],[14,6],[7,7],[17,7]].forEach(([c,r])=>grid[r][c]=4); // tables
// Expansion wing: new rooms carved out of solid wall, so every original room keeps its place
carve(1,9,6,13);grid[11][7]=0;            // arcade room (off the west hall)
carve(18,11,23,16);grid[12][17]=0;        // party room (off the east hall)
carve(1,15,6,19);grid[14][3]=0;grid[14][4]=0; // ball pit (through the back of the arcade)
for(let c=19;c<=22;c++)grid[14][c]=5;     // the long party table
[[2,9],[3,9],[5,9],[2,13],[3,13],[5,13],[4,11]].forEach(([c,r])=>grid[r][c]=5); // arcade cabinets are solid
// Second expansion: more rooms east and south
carve(25,11,30,14);grid[13][24]=0;        // prize corner (off the party room)
carve(25,16,33,24);grid[15][27]=0;grid[15][28]=0; // laser tag arena (through the prize corner)
[[27,18],[31,18],[29,21],[27,23],[31,23]].forEach(([c,r])=>grid[r][c]=1); // laser tag pillars
carve(1,21,7,26);grid[20][3]=0;           // maintenance hall (past the ball pit)
carve(10,23,18,29);                       // basement: only reachable by the stairs in the office
// Secret rooms hide behind walls that slide open (6 = secret wall)
carve(17,1,19,1);grid[1][16]=6;           // backstage corridor, behind the show stage (row 2 stays wall so the dining hall can't see in)
carve(25,7,28,9);grid[8][24]=6;           // the freezer, behind the kitchen
carve(20,23,22,27);grid[25][19]=6;        // Keevy's secret lab, inside the basement
carve(27,26,31,28);grid[25][29]=6;        // the treasure vault, behind laser tag
carve(24,26,25,29);grid[25][25]=6;grid[29][24]=grid[29][25]=5; // Leetrap's throne room, behind laser tag (the throne fills the back)
// The front lobby leads into the new Grand Entrance Hall, whose doors open onto the parking lot
carve(25,2,33,5);grid[4][24]=0;           // front lobby (through the back of Pirate Cove)
grid[3][34]=0;grid[4][34]=0;              // the old front doors, now into the Grand Entrance Hall
carve(4,27,4,30);                         // the old staff exit corridor, now into the Food Court
// ── East wing ──
carve(35,1,43,6);                         // Grand Entrance Hall
grid[3][BW-1]=0;grid[4][BW-1]=0;          // the new front doors
carve(36,8,43,15);grid[7][39]=0;grid[7][40]=0; // Bowling Alley (off the entrance hall)
carve(35,17,43,26);grid[16][39]=0;grid[20][34]=0; // Theater (from the bowling alley, and a side door from laser tag)
for(let c=36;c<=42;c++)grid[26][c]=5;     // the theater's little stage
carve(35,28,43,32);grid[27][43]=0;        // Bumper Cars (behind the theater, past the side of its stage)
carve(35,34,43,36);grid[33][40]=0;        // the Boss's Office (behind the bumper cars)
// ── South wing ──
carve(1,31,9,36);                         // Food Court (the old staff exit hallway comes out here)
carve(11,31,15,36);grid[33][10]=0;        // Costume Room (off the food court)
carve(17,31,33,36);grid[33][16]=0;grid[34][16]=0; // Mini Golf (next to the food court)
grid[31][34]=0;                           // mini golf through to the bumper cars
carve(4,BH-1,4,BH-1);                     // the new staff exit, out to the back lot
[[3,32],[7,32],[3,35],[7,35]].forEach(([c,r])=>grid[r][c]=4); // food court tables
carve(BW,1,GW-2,GH-2);carve(1,BH,BW-1,GH-2); // parking lot (east) and back lot (south)
for(let c=BW;c<GW;c++)grid[0][c]=7;
for(let r=0;r<GH;r++)grid[r][GW-1]=7;
for(let c=0;c<GW;c++)grid[GH-1][c]=7;
for(let r=BH;r<GH;r++)grid[r][0]=7;
// parked cars, the Keevy's van, the dumpster, the lobby counter and statue are solid
[[53,6],[54,6],[55,6],[53,11],[54,11],[55,11],[53,17],[54,17],[55,17],[53,26],[54,26],[55,26],[53,32],[54,32],[55,32],
 [47,13],[48,13],[47,14],[48,14],[47,15],[48,15],[47,16],[48,16],[7,39],[28,5],[29,5],[33,2]].forEach(([c,r])=>grid[r][c]=5);

const DOORS={l:{c:9,r:16,closed:false,mesh:null},r:{c:15,r:16,closed:false,mesh:null}};
const DIRS=[[1,0],[-1,0],[0,1],[0,-1]];
const cellOf=v=>Math.floor(v/C);
const cc=c=>c*C+C/2;
function doorAt(c,r){if(c===9&&r===16)return DOORS.l;if(c===15&&r===16)return DOORS.r;return null;}
function cell(c,r){if(c<0||r<0||c>=GW||r>=GH)return 1;return grid[r][c];}
function passable(c,r){const g=cell(c,r);if(g===0)return true;if(g===3)return!doorAt(c,r).closed;return false;}
function seeThrough(c,r){const g=cell(c,r);if(g===0||g===2||g===4||g===5||g===7)return true;if(g===3)return!doorAt(c,r).closed;return false;}
const isStage=(c,r)=>r>=1&&r<=2&&c>=9&&c<=15;
const isOfficeCell=(c,r)=>c>=10&&c<=14&&r>=15&&r<=18;
const inOffice=(x,z)=>isOfficeCell(cellOf(x),cellOf(z));
// The office stairwell (cell 10,18) slopes down toward the basement
const isStairDown=(c,r)=>c===10&&r===18;
const floorH=(x,z)=>{const c=cellOf(x),r=cellOf(z);if(isStage(c,r))return .4;if(isStairDown(c,r))return -Math.min(1,Math.max(0,(z-36.2)/1.5))*2.4;return 0;};
function roomAt(x,z){
  const c=cellOf(x),r=cellOf(z);
  if(c>=BW||r>=BH)return'14';
  if(c>=35&&c<=43&&r<=6)return'13';
  if(c>=35&&c<=43&&r>=8&&r<=15)return'15';
  if(c>=35&&c<=43&&r>=17&&r<=26)return'16';
  if(c>=35&&c<=43&&r>=28&&r<=32)return'17';
  if(c>=17&&c<=33&&r>=31)return'18';
  if(c>=11&&c<=15&&r>=31)return'19';
  if(c>=35&&c<=43&&r>=34)return'20';
  if(c>=25&&c<=33&&r>=2&&r<=5)return'13';
  if(isStage(c,r))return'1A';
  if(isOfficeCell(c,r))return'OFFICE';
  if(r>=3&&r<=8&&c>=6&&c<=18)return'1B';
  if(c<=5&&r>=3&&r<=6)return'1C';
  if(c>=19&&r<=5)return'5';
  if(c>=19&&r>=7&&r<=9)return'6';
  if(c===8&&r>=9)return r<=14?'2A':'2B';
  if(c===16&&r>=9)return r<=14?'3':'4A';
  if(c===9&&r===16)return'2B';
  if(c===15&&r===16)return'4A';
  if((c<=6&&r>=9&&r<=13)||(c===7&&r===11))return'7';
  if((c>=25&&c<=30&&r>=11&&r<=14)||(c===24&&r===13))return'10';
  if(c>=25&&r>=15&&r<=24)return'11';
  if(c>=10&&c<=18&&r>=23)return'12';
  if(c>=17&&c<=23&&r>=11&&r<=16)return'8';
  if(c<=6&&r>=14&&r<=19)return'9';
  return'?';
}

const STAGE_SPOT={keevy:[25,3.6],cado:[21.5,3.8],poopy:[28.5,3.8],robot:[31.3,4]};
const ROOMS={'1B':[25,11],'1C':[6,10],'6':[43,16],'2A':[17,22],'2B':[17,30.6],'3':[33,22],'4A':[33,30.6],'L':[17,33],'R':[33,33],'5':[45,9]};
const OFF={keevy:[-1.3,0],cado:[1.3,0],poopy:[0,1.3],lily:[0,-1.3],robot:[1.3,-1.3]};
function spotOf(id,room){
  if(room==='1A')return(STAGE_SPOT[id]||[25,4]).slice();
  const b=ROOMS[room];
  if(room==='1B'||room==='1C')return[b[0]+OFF[id][0],b[1]+OFF[id][1]];
  if(room==='2A'||room==='3')return[b[0],b[1]+OFF[id][0]];
  return b.slice();
}
const CAMS={
  '1A':{p:[25,2.7,12],t:[25,1.3,3.5]},
  '1B':{p:[13,2.8,17.5],t:[28,.6,8]},
  '1C':{p:[9.4,2.7,13.4],t:[3,.6,7]},
  '2A':{p:[17,2.8,18.4],t:[17,.8,30]},
  '2B':{p:[17,2.8,35.6],t:[17,.6,26]},
  '3': {p:[33,2.8,18.4],t:[33,.8,30]},
  '4A':{p:[33,2.8,35.6],t:[33,.6,26]},
  '5': {p:[40.6,2.7,6.4],t:[46,.9,10.5]},
  '6': {p:[44,2.7,15],t:[44,1,18]},
  '7': {p:[13.2,2.7,18.8],t:[4,.6,26]},
  '8': {p:[47.2,2.7,22.8],t:[39,.6,31]},
  '9': {p:[13.2,2.7,30.8],t:[5,.3,38]},
  '10':{p:[61.2,2.7,22.8],t:[52,.6,28]},
  '11':{p:[67.2,2.7,32.8],t:[55,.6,45]},
  '12':{p:[37.2,2.7,46.8],t:[25,.6,57]},
  '13':{p:[51,3.6,4.6],t:[67,.6,10]},
  '14':{p:[71+OX,4.2,3],t:[80+OX,.2,24]},
  '15':{p:[71.5,3.4,17],t:[80,.4,31]},
  '16':{p:[87,3.4,35],t:[79,.6,51]},
  '17':{p:[71,3.4,57],t:[82,.4,65]},
  '19':{p:[23,3.4,63],t:[27,.6,73]},
  '20':{p:[71,3.4,69],t:[84,1,72]},
  '18':{p:[35,3.4,63],t:[55,.2,72]}
};
const BAT_SPOTS=[[4,8,'Supply Room'],[46,18,'Kitchen'],[13,7,'Dining Hall'],[37,17,'Dining Hall'],[17,19,'West Hall'],[33,19,'East Hall'],[31,4.5,'Show Stage'],[3,13,'Supply Room'],[3.5,22,'Arcade'],[46,25,'Party Room'],[3,38.5,'Ball Pit'],[55,25,'Prize Corner'],[61,41,'Laser Tag'],[9,48,'Maintenance Hall'],[60,7,'Front Lobby'],[84+OX,44,'Parking Lot'],[30,74+OZ,'Back Lot'],[80,20,'Bowling Alley'],[78,40,'Theater'],[86,60,'Bumper Cars'],[10,68,'Food Court'],[60,70,'Mini Golf']];
// Places the animatronics sometimes wander off to outside
const YARD_SPOTS=[[78+OX,18],[82+OX,37],[80+OX,58],[60,72+OZ],[30,70+OZ],[12,74+OZ],[60,7]];

// ── STATE ──
const kidMode=true; // always on — keeps the game friendly for kids
const KID_MSG={keevy:'BOOP! TAG, YOU\'RE IT!',cado:'HA HA HA! GOT YA!',poopy:'SPLOOSH! TICKLE TICKLE!',lily:'AHOY! CAUGHT YA, MATEY!',golden:'PEEKABOO!',littlekeevy:'YAY, I WON!',eater:'NOM NOM! ...JUST KIDDING! 🕷️',smiler:'SMILE! YOU FOUND ME! 😁',jumpbox:'POP! SURPRISE! 🎁',robot:'BEEP BOOP! TAG, YOU ARE IT! 🔩',leetrap:'YAWN... YOU WOKE ME UP! TAG! 🐰',milmil:'POP GOES THE GUARD! 🎭'};
let S={running:false},selectedNight=1,audioCtx=null,started=false;
let renderer,scene,camera,secCam,raycaster,clock;
const Lt={};let buttons=[],btnMats={},lampMats={},chars={},golden=null,battery=null,jsModel=null,fan=null;
const P={x:25,z:35,yaw:0,pitch:0,ey:1.6,stam:1,tired:false,flash:false,bobT:0};
const keys={};let locked=false,dragging=false,toastTimer=null,mbTimer=null,drone=null,camUiT=0;

// ═══════════ AUDIO ═══════════
function getAC(){if(!audioCtx)audioCtx=new(window.AudioContext||window.webkitAudioContext)();return audioCtx;}
function beep(freq,dur,type='sine',vol=.3,slideTo){try{const ac=getAC(),o=ac.createOscillator(),g=ac.createGain();o.connect(g);g.connect(ac.destination);o.type=type;o.frequency.setValueAtTime(freq,ac.currentTime);if(slideTo)o.frequency.exponentialRampToValueAtTime(slideTo,ac.currentTime+dur);g.gain.setValueAtTime(vol,ac.currentTime);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+dur);o.start();o.stop(ac.currentTime+dur);}catch(e){}}
function doorSound(c){if(c){beep(140,.15,'square',.45);setTimeout(()=>beep(110,.2,'square',.45),110);}else{beep(220,.15,'square',.3);setTimeout(()=>beep(280,.2,'square',.3),110);}}
function scream(){try{const ac=getAC(),buf=ac.createBuffer(1,ac.sampleRate*2.5,ac.sampleRate),d=buf.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,.4);const src=ac.createBufferSource(),g=ac.createGain();src.buffer=buf;src.connect(g);g.connect(ac.destination);g.gain.value=2;src.start();const o=ac.createOscillator(),g2=ac.createGain();o.type='sawtooth';o.connect(g2);g2.connect(ac.destination);o.frequency.setValueAtTime(600,ac.currentTime);o.frequency.exponentialRampToValueAtTime(4000,ac.currentTime+1.5);g2.gain.setValueAtTime(.9,ac.currentTime);g2.gain.exponentialRampToValueAtTime(.001,ac.currentTime+2.5);o.start();o.stop(ac.currentTime+2.5);}catch(e){}}
function jingle6AM(){[523,659,784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.35,'sine',.5),i*220));}
function powerDownSound(){beep(440,.3,'sine',.4);setTimeout(()=>beep(330,.3,'sine',.4),220);setTimeout(()=>beep(220,.5,'sine',.4),440);}
function thud(v){if(kidMode)beep(500,.08,'sine',v*.5,700);else beep(70,.12,'square',v,45);}
function squish(v){beep(420,.16,'sine',kidMode?v*.5:v,110);}
function bang(){if(kidMode){[0,200,400].forEach(t=>setTimeout(()=>beep(600,.1,'sine',.3),t));return;}[0,180,360].forEach(t=>setTimeout(()=>{beep(60,.2,'square',.6,35);beep(150,.08,'sawtooth',.3);},t));}
function sting(){if(kidMode){[523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.3),i*90));return;}beep(120,.6,'sawtooth',.35,90);beep(185,.6,'sawtooth',.25,140);}
function sillySound(){[800,600,400,300].forEach((f,i)=>setTimeout(()=>beep(f,.18,'triangle',.4,f*1.3),i*130));setTimeout(()=>beep(200,.4,'sine',.35,900),560);}
function pickupSound(){[660,880,1320].forEach((f,i)=>setTimeout(()=>beep(f,.15,'square',.2),i*80));}
function startMusicBox(){stopMusicBox();const n=[523,659,784,659,587,698,880,698,523,659,784,1047,988,784,659,587];let i=0;mbTimer=setInterval(()=>beep(n[i++%n.length],.4,'triangle',.22),330);}
function stopMusicBox(){if(mbTimer){clearInterval(mbTimer);mbTimer=null;}}
function startDrone(){stopDrone();try{const ac=getAC(),g=ac.createGain();g.gain.value=.035;g.connect(ac.destination);const a=ac.createOscillator(),b=ac.createOscillator();a.frequency.value=48;b.frequency.value=51;a.connect(g);b.connect(g);a.start();b.start();drone={a,b,g};}catch(e){}}
function stopDrone(){if(drone){try{drone.a.stop();drone.b.stop();}catch(e){}drone=null;}}

// ═══════════ 3D HELPERS ═══════════
// G (geometry pool) and canvasTex (sRGB + capped anisotropy) are imported from ../engine/resource-pool.js
function M(color,o){return new THREE.MeshStandardMaterial(Object.assign({color,roughness:.75,metalness:.2},o||{}));}
function E(color,i=2){return new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:i});}
function mesh(geo,mat,x=0,y=0,z=0,parent){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);if(parent)parent.add(m);return m;}
function textPlane(w,h,text,opt={}){
  const tex=canvasTex(512,Math.round(512*h/w),(g,W,H)=>{g.fillStyle=opt.bg||'#000';g.fillRect(0,0,W,H);if(opt.border){g.strokeStyle=opt.border;g.lineWidth=10;g.strokeRect(6,6,W-12,H-12);}g.fillStyle=opt.color||'#fff';g.font=`bold ${opt.size||Math.round(H*.45)}px Courier New`;g.textAlign='center';g.textBaseline='middle';const lines=text.split('\n');lines.forEach((l,i)=>g.fillText(l,W/2,H/2+(i-(lines.length-1)/2)*(opt.size||H*.45)*1.1));});
  const mat=opt.glow?new THREE.MeshBasicMaterial({map:tex}):M(0xffffff,{map:tex,roughness:.9,metalness:0});
  return new THREE.Mesh(new THREE.PlaneGeometry(w,h),mat);
}
function limb(parent,x,y,z,len,r,mat,endMat,endR){
  const pv=new THREE.Group();pv.position.set(x,y,z);parent.add(pv);
  mesh(G.cyl(r,r*.85,len,10),mat,0,-len/2,0,pv);
  mesh(G.sph(r*1.15,10),endMat,0,0,0,pv);
  pv.userData.end=mesh(G.sph(endR||r*1.3,10),endMat,0,-len,0,pv);
  return pv;
}

// ═══════════ ANIMATRONIC MODELS ═══════════
function bearBot(o){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=2.05;u.eyeI=o.eyeI||2.2;u.bob=0;
  const body=M(o.body,{metalness:.05,roughness:.6}),belly=M(o.belly),dark=M(o.dark),acc=M(o.accent),teeth=M(0xd8d2c0,{roughness:.4});
  u.eyeMat=E(o.eye,u.eyeI);
  // legs
  u.legL=limb(g,-.2,.85,0,.8,.13,body,dark);u.legR=limb(g,.2,.85,0,.8,.13,body,dark);
  [u.legL,u.legR].forEach(l=>{l.userData.end.scale.set(1.25,.55,1.7);l.userData.end.position.z=.07;});
  // torso
  mesh(G.sph(.45,20),body,0,1.25,0,g).scale.set(1,1.2,.85);
  mesh(G.sph(.34,16),belly,0,1.2,.16,g).scale.set(.85,1.05,.6);
  if(o.bow){const b1=mesh(G.cone(.09,.18,4),acc,-.09,1.72,.3,g);b1.rotation.z=Math.PI/2;const b2=mesh(G.cone(.09,.18,4),acc,.09,1.72,.3,g);b2.rotation.z=-Math.PI/2;mesh(G.sph(.045),acc,0,1.72,.32,g);}
  // arms
  u.armL=limb(g,-.55,1.6,0,.75,.11,body,dark,.13);u.armR=limb(g,.55,1.6,0,.75,.11,body,dark,.13);
  if(o.hook){u.armR.userData.end.visible=false;const hk=mesh(new THREE.TorusGeometry(.1,.025,8,16,Math.PI*1.3),M(0xcccccc,{metalness:.9,roughness:.25}),0,-.85,.05,u.armR);hk.rotation.y=Math.PI/2;}
  // head
  const head=new THREE.Group();head.position.set(0,u.headY,0);g.add(head);u.head=head;
  mesh(G.sph(.36,20),body,0,0,0,head);
  mesh(G.sph(.2,14),belly,0,-.08,.27,head).scale.set(1.1,.75,.8);
  mesh(G.sph(.055),dark,0,-.01,.45,head);
  for(let i=-2;i<=2;i++)mesh(G.box(.035,.05,.03),teeth,i*.055,-.15,.37,head);
  const jaw=new THREE.Group();jaw.position.set(0,-.17,.04);head.add(jaw);u.jaw=jaw;
  mesh(G.box(.34,.07,.34),body,0,-.03,.15,jaw);
  for(let i=-2;i<=2;i++)mesh(G.box(.035,.05,.03),teeth,i*.055,.02,.3,jaw);
  [-1,1].forEach(s=>{
    mesh(G.sph(.08),dark,s*.13,.08,.29,head);
    if(o.patch&&s===1){const p=mesh(G.cyl(.085,.085,.02,16),M(0x050505),s*.13,.08,.35,head);p.rotation.x=Math.PI/2;return;}
    const em=(o.oneEye&&s===-1)?M(0x111100):u.eyeMat;
    if(o.eyeShape==='rect')mesh(G.box(.11,.065,.04),em,s*.13,.08,.355,head);
    else mesh(G.sph(.055,12),em,s*.13,.08,.345,head);
  });
  // ears
  if(o.ears==='round')[-1,1].forEach(s=>{mesh(G.sph(.13,14),body,s*.28,.3,0,head).scale.set(1,1,.6);mesh(G.sph(.07),dark,s*.28,.3,.06,head).scale.set(1,1,.4);});
  if(o.ears==='bunny')[-1,1].forEach(s=>{const e=new THREE.Group();e.position.set(s*.14,.28,0);e.rotation.z=-s*.15;head.add(e);mesh(G.box(.13,.7,.07),body,0,.35,0,e);mesh(G.box(.05,.6,.02),E(0x7722cc,1.2),0,.35,.04,e);});
  if(o.ears==='fox')[-1,1].forEach(s=>{const e=mesh(G.cone(.12,.32,6),body,s*.22,.36,0,head);e.rotation.z=-s*.35;});
  bearHats(o,head,u,acc);
  if(o.slump){head.rotation.z=.3;}
  return g;
}
// Top hat (with Keevy's living hat face) and pirate hat, shared by the classic and the realistic animatronics
function bearHats(o,head,u,acc){
  if(o.hat==='top'){const blk=M(0x080808);mesh(G.cyl(.27,.27,.03,20),blk,0,.33,0,head);mesh(G.cyl(.17,.18,.32,20),blk,0,.5,0,head);mesh(G.cyl(.185,.185,.06,20),acc,0,.38,0,head);
    if(o.hatFace){ // Keevy's hat has its own little face... and something living inside it
      const wht=M(0xffffff,{roughness:.3}),pup=M(0x111111,{roughness:.2}),lip=M(0xff4455,{emissive:0x440011});
      // normal face: round eyes and a little smile
      const calm=new THREE.Group();head.add(calm);u.hatCalm=calm;
      [-1,1].forEach(s=>{mesh(G.sph(.04,12),wht,s*.06,.56,.15,calm).scale.set(1,1.2,.6);mesh(G.sph(.02,10),pup,s*.06,.565,.175,calm);});
      const smile=mesh(new THREE.TorusGeometry(.045,.009,6,14,Math.PI),lip,0,.49,.172,calm);smile.rotation.z=Math.PI;
      // really happy face (when calling Little Keevy): squeezed-shut ^^ eyes, a huge open grin and rosy cheeks
      const happy=new THREE.Group();happy.visible=false;head.add(happy);u.hatHappy=happy;
      [-1,1].forEach(s=>{mesh(new THREE.TorusGeometry(.032,.009,6,12,Math.PI),pup,s*.06,.55,.176,happy);mesh(G.sph(.026,10),M(0xff88aa,{emissive:0x551122}),s*.115,.5,.155,happy).scale.set(1,.7,.4);});
      const grin=mesh(new THREE.CircleGeometry(.06,16,Math.PI,Math.PI),M(0x660011,{side:THREE.DoubleSide}),0,.5,.181,happy);
      mesh(new THREE.TorusGeometry(.06,.009,6,16,Math.PI),lip,0,.5,.182,happy).rotation.z=Math.PI;
      mesh(G.box(.12,.012,.01),lip,0,.5,.182,happy);
      mesh(new THREE.CircleGeometry(.025,12,Math.PI,Math.PI),M(0xff6688),0,.475,.183,happy); // tongue
      // a lid that flips open
      const lid=new THREE.Group();lid.position.set(0,.665,-.17);head.add(lid);mesh(G.cyl(.17,.17,.02,20),blk,0,0,.17,lid);u.hatLid=lid;
    }
  }
  if(o.hat==='pirate'){const blk=M(0x0a0a0a);mesh(G.cyl(.44,.44,.04,20),blk,0,.31,0,head).scale.set(1,1,.6);mesh(G.sph(.27,16),blk,0,.33,0,head).scale.set(1,.65,1);mesh(G.sph(.065),M(0xeeeeee),0,.43,.21,head);}
}
function balloonBoyModel(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=1.52;u.eyeI=2.8;u.bob=0;
  const skin=M(0xffc98a,{roughness:.65});
  const shirBlue=M(0x1a55dd,{roughness:.55});
  const hatRed=M(0xdd1111,{roughness:.5});
  const hatBlue=M(0x1133bb,{roughness:.5});
  const gold=M(0xffcc00,{roughness:.4,metalness:.3});
  const dark=M(0x090909);
  const white=M(0xfafafa,{roughness:.35});
  const rosy=M(0xff9977,{roughness:.8});
  u.eyeMat=E(0xaaee00,u.eyeI); // snake-green glow

  // legs — stubby kid legs
  u.legL=limb(g,-.17,.22,0,.72,.115,shirBlue,dark);u.legR=limb(g,.17,.22,0,.72,.115,shirBlue,dark);
  [u.legL,u.legR].forEach(l=>{l.userData.end.scale.set(1.2,.5,1.5);l.userData.end.position.z=.05;});

  // chubby torso
  mesh(G.sph(.41,18),shirBlue,0,1.1,0,g).scale.set(1,1.1,.85);
  // shirt stripes
  [-1,0,1].forEach(i=>mesh(G.cyl(.415,.415,.045,14),hatRed,0,1.0+i*.13,0,g));

  // arms
  u.armL=limb(g,-.48,1.52,0,.7,.1,shirBlue,dark,.12);u.armR=limb(g,.48,1.52,0,.7,.1,shirBlue,dark,.12);

  // head — round kid face
  const head=new THREE.Group();head.position.set(0,u.headY,0);g.add(head);u.head=head;
  mesh(G.sph(.37,20),skin,0,0,0,head).scale.set(1.05,1,.98);

  // rosy cheeks
  [-1,1].forEach(s=>{const c=mesh(G.sph(.1,8),rosy,s*.27,-.06,.3,head);c.scale.set(1,.45,.55);});

  // snake eyes — wide irises, narrow vertical slit pupils
  [-1,1].forEach(s=>{
    mesh(G.sph(.13,14),white,s*.17,.1,.33,head);              // sclera
    const iris=mesh(G.sph(.085,10),u.eyeMat,s*.17,.1,.42,head); // green iris
    iris.scale.set(1.5,.6,.45);                                 // squash wide & flat
    const slit=mesh(G.box(.018,.1,.035),dark,s*.17,.1,.455,head); // narrow vertical slit
  });

  // big cheery grin
  const jaw=new THREE.Group();jaw.position.set(0,-.17,.26);head.add(jaw);u.jaw=jaw;
  mesh(G.box(.38,.05,.04),hatRed,0,.04,0,jaw);    // upper lip
  mesh(G.box(.34,.05,.04),dark,0,-.04,0,jaw);     // lower lip
  [-2,-1,0,1,2].forEach(i=>mesh(G.box(.058,.08,.04),white,i*.066,-.01,0,jaw)); // teeth row

  // nose — little round button
  mesh(G.sph(.045,8),rosy,0,.08,.38,head);

  // HAT — propeller beanie
  mesh(G.cyl(.36,.43,.06,14),hatRed,0,.4,0,head);        // brim
  mesh(G.cyl(.27,.3,.26,14),hatBlue,0,.57,0,head);        // cap body
  mesh(G.cyl(.265,.265,.055,14),gold,0,.56,0,head);       // gold band
  mesh(G.cyl(.055,.055,.05,8),dark,0,.72,0,head);         // prop hub

  // spinning propeller
  const prop=new THREE.Group();prop.position.set(0,.76,0);head.add(prop);u.prop=prop;
  [-1,1].forEach(s=>{
    const blade=mesh(G.box(.32,.03,.09),hatRed,s*.16,0,0,prop);
    blade.rotation.z=s*.08;
  });

  return g;
}
function poopMonster(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=2.1;u.eyeI=4.0;u.bob=0;u.flies=[];
  // dark, sickly color palette
  const brown=M(0x3b1800,{roughness:.9,metalness:.0});
  const midBrown=M(0x5a2a08,{roughness:.85});
  const ooze=M(0x1a3300,{roughness:.6,metalness:.1});   // sickly dark-green drip
  const bone=M(0xd4c090,{roughness:.35});
  const void_=M(0x000000);
  u.eyeMat=E(0xff0000,u.eyeI); // blood-red glow

  // === MASSIVE BODY — four tiers, much taller ===
  g.scale.set(1.25,1.35,1.25); // overall bigger
  const base=mesh(G.sph(.68,18),brown,0,.52,0,g);base.scale.set(1,.7,1);
  const mid=mesh(G.sph(.56,16),midBrown,0,1.08,0,g);mid.scale.set(1,.82,1);
  const upper=mesh(G.sph(.44,14),brown,0,1.62,0,g);upper.scale.set(.95,.84,.95);
  // cracked / lumpy surface bumps
  [[.35,.45,.42],[-.32,.55,.38],[.22,.95,.48],[-.28,1.1,.44],[.12,1.5,.38],[-.18,.28,.55],[.0,.7,-.4],[-.1,1.25,-.38]].forEach(([x,y,z])=>{
    const b=mesh(G.sph(.11,8),midBrown,x,y,z,g);b.scale.set(1+(Math.random()*.3),Math.random()*.4+.3,1+(Math.random()*.3));
  });
  // dark crack lines (flat boxes)
  [[0,.9,-.42,0],[.25,.55,.45,.4],[-.2,1.05,.4,-.3]].forEach(([x,y,z,rz])=>{
    const crack=mesh(G.box(.04,.35,.02),void_,x,y,z,g);crack.rotation.z=rz;
  });

  // === SWIRLY TOP — taller, more twisted ===
  const swirl=new THREE.Group();swirl.position.set(0,2.0,0);g.add(swirl);
  mesh(G.cyl(.24,.38,.38,10),brown,0,.19,0,swirl);
  const sw2=mesh(G.cyl(.11,.24,.32,8),midBrown,.05,.48,0,swirl);sw2.rotation.z=.2;
  const sw3=mesh(G.cyl(.03,.11,.26,6),brown,.11,.70,0,swirl);sw3.rotation.z=.38;
  mesh(G.sph(.055,6),void_,.17,.86,0,swirl);
  // horns flanking the swirl
  [-1,1].forEach(s=>{
    const horn=mesh(G.cone(.07,.28,6),void_,s*.3,.12,-.06,swirl);horn.rotation.z=s*.5;
  });
  u.swirl=swirl;

  // === HEAD — menacing face, deep-set eyes ===
  const head=new THREE.Group();head.position.y=1.62;g.add(head);u.head=head;
  // deep dark eye sockets
  [-1,1].forEach(s=>{
    mesh(G.sph(.2,12),void_,s*.24,.08,.38,head);               // dark socket
    mesh(G.sph(.14,12),M(0x220000,{roughness:1}),s*.24,.08,.44,head); // inner socket
    mesh(G.sph(.1,10),u.eyeMat,s*.24,.08,.5,head);             // blood-red glowing pupil
    // heavy angry brow
    const br=mesh(G.box(.28,.07,.08),void_,s*.24,.3,.38,head);br.rotation.z=s*-.65;br.rotation.x=.2;
  });

  // === WIDE HORROR MOUTH with fangs ===
  const jaw=new THREE.Group();jaw.position.set(0,-.18,.34);head.add(jaw);u.jaw=jaw;
  mesh(G.box(.52,.18,.06),void_,0,0,0,jaw); // gaping maw
  mesh(G.box(.52,.04,.05),M(0x550000),0,.1,0,jaw); // upper gum
  mesh(G.box(.52,.04,.05),M(0x550000),0,-.1,0,jaw); // lower gum
  // upper fangs (cones pointing down)
  [-2,-1,0,1,2].forEach(i=>{
    const fang=mesh(G.cone(.045,.18,4),bone,i*.09,.04,0,jaw);fang.rotation.x=Math.PI;
  });
  // lower fangs (smaller, pointing up)
  [-1.5,-.5,.5,1.5].forEach(i=>{
    const fang=mesh(G.cone(.033,.13,4),bone,i*.09,-.06,0,jaw);
  });

  // === LONG REACHING ARMS with claws ===
  const armL=new THREE.Group();armL.position.set(-.65,.95,0);g.add(armL);u.armL=armL;
  const armR=new THREE.Group();armR.position.set(.65,.95,0);g.add(armR);u.armR=armR;
  [armL,armR].forEach((arm,i)=>{
    mesh(G.cyl(.11,.14,.5,8),brown,0,-.25,0,arm);
    mesh(G.sph(.14,8),midBrown,0,-.55,0,arm);
    // three sharp claws
    [-1,0,1].forEach(c=>{
      const claw=mesh(G.cone(.04,.18,4),bone,c*.08,-.72,0.05,arm);claw.rotation.x=-.3;
    });
    arm.rotation.z=(i===0?1:-1)*.6;
  });

  // === OOZE DRIPS hanging from body ===
  [[.3,.4,.5],[-.25,.35,.52],[.0,.5,-.48],[-.3,.8,.46],[.22,.85,-.44]].forEach(([x,y,z])=>{
    const drip=mesh(G.cyl(.025,.05,.3,5),ooze,x,y,z,g);drip.rotation.x=(z>0?.15:-.15);
  });

  // === MORE FLIES — bigger swarm ===
  for(let i=0;i<7;i++){
    const fly=mesh(G.sph(.045,6),void_,0,0,0,g);
    u.flies.push({mesh:fly,phase:i*(Math.PI*2/7),radius:.9+Math.random()*.4,height:.5+Math.random()*1.2});
  }

  return g;
}
function buildModel(id){
  if(id==='poopy')return poopMonster();
  if(id==='cado')return balloonBoyModel();
  const P={
    keevy:{body:0x5a5a5a,belly:0x7a7a7a,dark:0x1a1a1a,accent:0xaa0000,eye:0xff1a1a,eyeShape:'rect',ears:'round',hat:'top',bow:true,hatFace:true},
    littlekeevy:{body:0x6e6e6e,belly:0xa0a0a0,dark:0x1a1a1a,accent:0xff3366,eye:0x66ddff,eyeI:2.6,ears:'round',bow:true},
    cado:{body:0x4a4a80,belly:0x6060a0,dark:0x15152a,accent:0x7711cc,eye:0xbb44ff,ears:'bunny',bow:true},
    lily:{body:0x2e5a8c,belly:0x4878aa,dark:0x0a1018,accent:0x0055ee,eye:0x2a8cff,ears:'fox',hat:'pirate',patch:true,hook:true},
    golden:{body:0x7a6418,belly:0x8a7424,dark:0x1c1600,accent:0x3e3600,eye:0xffcc00,eyeShape:'rect',ears:'round',hat:'top',bow:true,oneEye:true}
  }[id];
  const m=bearBot(P);
  if(id==='littlekeevy'){m.scale.setScalar(LK_SCALE);m.userData.headY*=LK_SCALE;}
  return m;
}
// Keevy the owl is adorable while he stands still and turns creepy the moment he moves:
// shiny sparkly eyes, rosy cheeks, a smile and a sweet head tilt  →  tiny burning pinprick eyes,
// angry brows, a gaping beak, brighter glow and sharp twitchy head jerks.
let OWL_EYE_CUTE=null,OWL_EYE_CREEPY=null,OWL_EYE_C=null;
function owlMood(m,dt,moving){
  if(!OWL_EYE_C){OWL_EYE_CUTE=new THREE.Color(0xf3d25a);OWL_EYE_CREEPY=new THREE.Color(0x1a0303);OWL_EYE_C=new THREE.Color();}
  const u=m.userData,now=performance.now()/1000;
  u.mood+=((moving?1:0)-u.mood)*Math.min(1,dt*(moving?7:2.2)); // snaps creepy fast, melts back to cute slowly
  const k=u.mood,creepy=k>.5;
  u.cute.visible=!creepy;u.creepy.visible=creepy;
  // brows: soft and raised when cute, clamped down hard over the eyes when creepy
  if(u.brows)u.brows.forEach(b=>{b.m.rotation.z=b.s*(.5*k-.22*(1-k));b.m.position.y=.2+(1-k)*.03-k*.07;});
  // the golden eyes go dark and hollow
  if(u.eyeballs){OWL_EYE_C.lerpColors(OWL_EYE_CUTE,OWL_EYE_CREEPY,k);u.eyeballs.forEach(mt=>mt.color.copy(OWL_EYE_C));}
  if(u.beakLower)u.beakLower.rotation.x=.12+k*.75+(creepy?Math.sin(now*23)*.05:0);
  const h=u.head;if(!h||u.slump)return;
  h.rotation.x=k*.18; // hunched, staring down at you
  if(creepy){
    // sudden twitchy head jerks
    u.twT=(u.twT||0)-dt;
    if(u.twT<=0){u.twY=(Math.random()-.5)*1.1;u.twZ=(Math.random()-.5)*.5;u.twT=.2+Math.random()*1.2;}
    h.rotation.y+=(u.twY-h.rotation.y)*Math.min(1,dt*28);
    h.rotation.z+=u.twZ*k;
  } else {
    // a sweet little head tilt and slow look around
    h.rotation.y+=(Math.sin(now*.6+u.t*.1)*.25-h.rotation.y)*Math.min(1,dt*3);
    h.rotation.z+=(1-k)*(.14+Math.sin(now*.9)*.05);
  }
}
// Is this animatronic walking? AI ones say so; player-controlled or network-driven ones are judged by how far they moved
function charMoved(ch,dt){
  const px=ch._px===undefined?ch.x:ch._px,pz=ch._pz===undefined?ch.z:ch._pz;ch._px=ch.x;ch._pz=ch.z;
  const fast=Math.hypot(ch.x-px,ch.z-pz)>.4*Math.max(dt,.001);
  if(fast)ch._mvT=.25;else ch._mvT=Math.max(0,(ch._mvT||0)-dt);
  return !!ch.moving||ch._mvT>0;
}
function animModel(m,dt,moving,rate,reach){
  const u=m.userData;
  if(u.legs&&u.body){animEater(m,dt,moving);return;} // Eater walks on eight legs
  u.t+=dt*(moving?rate:1.5);
  const s=moving?Math.sin(u.t):0;
  if(u.legL){u.legL.rotation.x=s*.55;u.legR.rotation.x=-s*.55;}
  if(u.armL){
    if(reach){u.armL.rotation.x=-1.5+Math.sin(u.t*3)*.08;u.armR.rotation.x=-1.5+Math.cos(u.t*3)*.08;u.armL.rotation.z=-.25;u.armR.rotation.z=.25;}
    else{u.armL.rotation.x=-s*.45;u.armR.rotation.x=s*.45;}
  }
  if(u.jaw)u.jaw.rotation.x=reach?.6+Math.sin(u.t*4)*.15:(Math.random()<.004?.3:u.jaw.rotation.x*.9);
  if(u.head&&!u.slump)u.head.rotation.z=Math.sin(u.t*.5)*(moving?.05:.02);
  if(u.owl)owlMood(m,dt,moving);
  if(u.tent){
    u.tent.forEach((tn,i)=>{const n=tn.segs.length;tn.segs.forEach((sg,j)=>{const k=j/(n-1);let x,y,z;
      if(reach&&tn.arm){x=Math.sin(tn.a)*.25+Math.sin(u.t*2+j)*.06;y=1.05+k*.4+Math.cos(u.t*2.4+j)*.05;z=.25+k*1.15;}
      else if(reach){const sp=.3+k*.7;x=Math.sin(tn.a)*sp;z=Math.cos(tn.a)*sp*.6+k*.4;y=1.0+k*.5*Math.sin(u.t*2+i)+(Math.sin(u.t*3+j+i))*.1;}
      else{const sp=.26+k*.55,w=Math.sin(u.t*3+i*1.7+j*.9)*.09*k*(moving?2.2:1);x=Math.sin(tn.a)*sp+Math.cos(tn.a)*w;z=Math.cos(tn.a)*sp-Math.sin(tn.a)*w;y=Math.max(.05,1.0-k*1.05);}
      sg.position.set(x,y,z);});});
  }
  if(u.flies){u.flies.forEach(f=>{const a=u.t*2.2+f.phase;f.mesh.position.set(Math.cos(a)*f.radius,f.height+Math.sin(u.t*3+f.phase)*.12,Math.sin(a)*f.radius);});}
  if(u.swirl)u.swirl.rotation.y=u.t*.6;
  if(u.prop)u.prop.rotation.y=u.t*(moving?9:2.5);
  u.bob=moving?Math.abs(Math.sin(u.t))*(u.tent?.09:.05):(u.tent?Math.sin(u.t*.8)*.03+.03:0);
  // (Keevy the owl's eyes glow softly while he's cute and blaze while he's creepy)
  if(u.eyeMat)u.eyeMat.emissiveIntensity=Math.random()<.012?.1:u.eyeI*(u.owl?.35+u.mood*1.5:1);
}

// ═══════════ REALISTIC ANIMATRONICS (Five Nights at Freddy's style) ═══════════
// Used everywhere, including the jumpscares; buildModel() keeps the older classic look.
// Same colours, hats, bow ties, hooks and patches as before: just built like real worn-out animatronic suits.
let _furTex=null;
function furTex(){
  if(_furTex)return _furTex;
  _furTex=canvasTex(256,256,(g,W,H)=>{
    g.fillStyle='#e4e4e4';g.fillRect(0,0,W,H);
    for(let i=0;i<5200;i++){const v=165+Math.random()*90|0,x=Math.random()*W,y=Math.random()*H,a=Math.PI/2+(Math.random()-.5)*.9,l=3+Math.random()*7;
      g.strokeStyle=`rgba(${v},${v},${v},.6)`;g.lineWidth=1;g.beginPath();g.moveTo(x,y);g.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l);g.stroke();}
    // grime, stains and old patches
    for(let i=0;i<12;i++){const x=Math.random()*W,y=Math.random()*H,r=10+Math.random()*34,gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,'rgba(55,40,25,.38)');gr.addColorStop(1,'rgba(55,40,25,0)');g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}
    // stitched seams
    g.strokeStyle='rgba(35,25,15,.55)';g.lineWidth=2;g.setLineDash([5,3]);
    [W*.24,W*.74].forEach(x=>{g.beginPath();g.moveTo(x,0);g.bezierCurveTo(x+8,H*.3,x-6,H*.7,x+4,H);g.stroke();});g.setLineDash([]);
  },2,2);
  return _furTex;
}
const furM=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,map:furTex(),bumpMap:furTex(),bumpScale:.012,roughness:.95,metalness:0},o||{}));
const endoM=()=>new THREE.MeshStandardMaterial({color:0x3c3f44,metalness:.85,roughness:.38});
function fnafEyes(head,u,o,ez,fur){
  // white eyeballs in dark sockets, a small glowing pupil and heavy half-closed lids, like a FNaF animatronic
  const white=M(0xeeeae0,{roughness:.25}),sock=M(0x080606,{roughness:1});
  [-1,1].forEach(s=>{
    const x=s*.15;
    mesh(G.sph(.1,14),sock,x,.1,ez-.03,head).scale.set(1,1,.55);
    if(o.patch&&s===1){const p=mesh(G.cyl(.1,.1,.03,18),M(0x050505,{roughness:.6}),x,.1,ez+.05,head);p.rotation.x=Math.PI/2;return;}
    const dead=o.oneEye&&s===-1;
    mesh(G.sph(.086,16),dead?M(0x050505):white,x,.1,ez,head);
    if(dead)mesh(G.sph(.012,8),M(0xffffff,{emissive:0xffffff,emissiveIntensity:.8}),x,.1,ez+.09,head); // Golden's tiny pinprick pupil
    else{
      mesh(new THREE.CircleGeometry(.042,18),u.eyeMat,x,.1,ez+.089,head);                 // glowing iris
      mesh(new THREE.CircleGeometry(.018,14),M(0x020202,{roughness:.1}),x,.1,ez+.091,head); // pupil
      mesh(G.sph(.008,6),M(0xffffff,{emissive:0xffffff,emissiveIntensity:1}),x-.012,.115,ez+.093,head); // glint
    }
    const lid=mesh(new THREE.SphereGeometry(.094,16,8,0,Math.PI*2,0,Math.PI/2),fur,x,.1,ez,head);lid.rotation.x=-.42; // heavy upper lid
    const brow=mesh(guardRoundedBox(.15,.035,.05,.012),M(0x0a0a0a,{roughness:.7}),x,.215,ez+.04,head);brow.rotation.z=s*.22;
  });
}
function fnafHand(parent,y,mat,metal){
  const h=new THREE.Group();h.position.y=y;parent.add(h);
  mesh(G.sph(.1,12),mat,0,0,0,h).scale.set(1,1.05,.62);
  for(let i=0;i<4;i++){const f=mesh(G.cyl(.024,.02,.14,6),mat,-.06+i*.04,-.12,.01,h);f.rotation.x=.25;}
  const th=mesh(G.cyl(.024,.02,.11,6),mat,.09,-.03,.04,h);th.rotation.z=.9;
  mesh(G.cyl(.035,.035,.06,8),metal,0,.09,0,h); // wrist joint
  return h;
}
function fnafBear(o){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=2.22;u.eyeI=o.eyeI||2.2;u.bob=0;u.slump=!!o.slump;
  const fur=furM(o.body),belly=furM(o.belly),dark=M(o.dark,{roughness:.8}),acc=M(o.accent,{roughness:.5}),metal=endoM(),teeth=M(0xe0d4b0,{roughness:.35});
  u.eyeMat=E(o.eye,u.eyeI);
  // A piece of endoskeleton showing through a gap in the suit: two rods and a joint
  const gapJoint=(par,y0,y1,r)=>{
    [-1,1].forEach(k=>mesh(G.cyl(.016,.016,y0-y1,6),metal,k*r*.35,(y0+y1)/2,0,par));
    mesh(G.sph(r*.55,10),metal,0,(y0+y1)/2,0,par);
    mesh(G.cyl(.012,.012,r*1.6,6),metal,0,(y0+y1)/2,0,par).rotation.z=Math.PI/2;
  };
  // legs: thigh, metal knee, shin, metal ankle, big flat foot
  const leg=s=>{
    const pv=new THREE.Group();pv.position.set(s*.24,1.02,0);g.add(pv);
    mesh(G.sph(.15,14),fur,0,-.03,0,pv);
    mesh(G.cyl(.155,.135,.34,14),fur,0,-.24,0,pv);
    gapJoint(pv,-.41,-.53,.13);
    if(o.torn){ // Lily's shredded legs: the suit is gone and the endoskeleton shows
      [-1,1].forEach(k=>mesh(G.cyl(.02,.02,.34,6),metal,k*.045,-.7,0,pv));
      mesh(G.cyl(.055,.045,.06,8),metal,0,-.56,0,pv);mesh(G.cyl(.05,.05,.05,8),metal,0,-.84,0,pv);
      for(let i=0;i<3;i++){const w=mesh(G.cyl(.007,.007,.3,4),M([0xaa2222,0x2244aa,0xcc9922][i]),-.02+i*.02,-.7,.035,pv);w.rotation.z=(i-1)*.15;}
      const rag=mesh(G.cyl(.14,.12,.07,12,1,true),fur,0,-.53,0,pv);rag.rotation.z=s*.12;
    }else mesh(G.cyl(.13,.12,.32,14),fur,0,-.7,0,pv);
    gapJoint(pv,-.86,-.9,.09);
    const foot=mesh(guardRoundedBox(.3,.15,.44,.07),fur,0,-.95,.07,pv);pv.userData.end=foot;
    [-1,0,1].forEach(k=>mesh(G.sph(.065,10),fur,k*.09,-.97,.27,pv).scale.set(1,.75,1.1)); // three toes
    mesh(guardRoundedBox(.26,.03,.38,.012),dark,0,-1.01,.07,pv); // sole
    return pv;
  };
  u.legL=leg(-1);u.legR=leg(1);
  // big barrel body with an oval belly patch
  mesh(G.sph(.36,18),fur,0,1.02,0,g).scale.set(1.12,.62,.86);
  mesh(G.sph(.5,24),fur,0,1.44,0,g).scale.set(1.05,1.1,.82);
  mesh(G.sph(.38,20),belly,0,1.36,.18,g).scale.set(.84,1.08,.55);
  if(o.torn){
    // a torn-open chest with ribs and wires inside
    mesh(G.sph(.17,14),M(0x050505),.12,1.5,.33,g).scale.set(1.1,1,.35);
    for(let i=0;i<3;i++)mesh(G.box(.24,.018,.03),metal,.12,1.43+i*.06,.36,g);
    mesh(G.cyl(.02,.02,.26,6),metal,.12,1.5,.37,g);
    [[-.22,1.22,.36],[.25,1.15,.33]].forEach(([x,y,z])=>{const r=mesh(G.sph(.09,10),M(0x0a0a0a),x,y,z,g);r.scale.set(1.3,.7,.3);});
  }
  // neck gap showing the endoskeleton
  mesh(G.cyl(.075,.09,.2,10),metal,0,2.02,0,g);
  [-1,1].forEach(s=>mesh(G.cyl(.012,.012,.22,4),M(s>0?0xaa2222:0x222222),s*.05,2.0,-.04,g));
  if(o.bow){const b1=mesh(G.cone(.11,.22,4),acc,-.11,1.86,.4,g);b1.rotation.z=Math.PI/2;const b2=mesh(G.cone(.11,.22,4),acc,.11,1.86,.4,g);b2.rotation.z=-Math.PI/2;mesh(G.sph(.055),acc,0,1.86,.42,g);
    const strap=mesh(new THREE.TorusGeometry(.17,.02,6,24),acc,0,1.9,.2,g);strap.rotation.x=Math.PI/2+.25;strap.scale.set(1,1.3,1);} // bow tie on its neck strap
  // arms: shoulder, upper arm, metal elbow, forearm, metal wrist, big hand
  const arm=s=>{
    const pv=new THREE.Group();pv.position.set(s*.6,1.78,0);g.add(pv);
    mesh(G.sph(.15,14),fur,0,0,0,pv);
    mesh(G.cyl(.12,.105,.3,12),fur,0,-.2,0,pv);
    gapJoint(pv,-.35,-.46,.11);
    mesh(G.cyl(.105,.092,.3,12),fur,0,-.61,0,pv);
    if(o.hook&&s>0){mesh(G.cyl(.05,.05,.08,8),metal,0,-.8,0,pv);const hk=mesh(new THREE.TorusGeometry(.1,.025,8,16,Math.PI*1.3),M(0xcccccc,{metalness:.9,roughness:.25}),0,-.93,.05,pv);hk.rotation.y=Math.PI/2;}
    else{
      gapJoint(pv,-.76,-.81,.08);
      // Lily's other hand is torn down to its metal fingers
      const hand=fnafHand(pv,-.9,o.torn?metal:fur,metal);
      if(o.mic&&s>0){const mic=new THREE.Group();mic.position.set(0,-.08,.1);mic.rotation.x=-.5;hand.add(mic);
        mesh(G.cyl(.025,.03,.26,10),M(0x777b80,{metalness:.8,roughness:.3}),0,.05,0,mic);
        mesh(G.sph(.055,12),M(0x151515,{metalness:.5,roughness:.6}),0,.2,0,mic);}
    }
    return pv;
  };
  u.armL=arm(-1);u.armR=arm(1);
  // head: wide face, big muzzle, a jaw that hangs slightly open over two rows of teeth
  const head=new THREE.Group();head.position.set(0,u.headY,0);g.add(head);u.head=head;
  const sz=o.snout||.9,fox=!!o.snout;
  mesh(G.sph(.4,24),fur,0,0,0,head).scale.set(1.1,.92,.96);
  mesh(G.sph(.26,18),belly,0,-.1,.26,head).scale.set(fox?.8:1.22,.7,sz); // upper muzzle
  mesh(G.sph(.08,14),M(0x0d0d0d,{roughness:.2,metalness:.3}),0,-.02,.26+.26*sz,head).scale.set(1.3,.78,.8); // nose
  if(!fox)[-1,1].forEach(s=>[[.11,-.12],[.15,-.17],[.18,-.11]].forEach(([fx,fy])=>mesh(G.sph(.012,6),M(0x2a2018),s*fx,fy,.26+.2*sz,head))); // freckles
  mesh(G.box(fox?.24:.36,.1,.28),M(0x120404,{roughness:1}),0,-.27,.27,head); // dark inside of the mouth
  const toothRow=(par,y,zf,up,n)=>{for(let i=-(n-1)/2;i<=(n-1)/2;i++){
    const zz=zf-Math.abs(i)*(fox?.045:.022);
    const t=o.fangs?mesh(G.cone(.022,.085,4),teeth,i*.05,y,zz,par):mesh(guardRoundedBox(.042,.06,.03,.008),teeth,i*.052,y,zz,par);
    if(o.fangs&&!up)t.rotation.x=Math.PI;}};
  toothRow(head,-.28,.2+.22*sz,false,fox?5:6);
  const jaw=new THREE.Group();jaw.position.set(0,-.25,.05);head.add(jaw);u.jaw=jaw;
  const lower=new THREE.Group();lower.rotation.x=fox?.38:.16;jaw.add(lower); // resting slightly open, like the real thing
  mesh(G.sph(.22,16),belly,0,-.06,.2,lower).scale.set(fox?.75:1.1,.42,sz);
  mesh(G.cyl(.03,.03,.5,8),metal,0,0,0,lower).rotation.z=Math.PI/2; // jaw hinge
  [-1,1].forEach(s=>mesh(G.cyl(.045,.045,.04,10),metal,s*.25,0,0,lower).rotation.z=Math.PI/2);
  toothRow(lower,.0,.15+.22*sz,true,fox?5:6);
  fnafEyes(head,u,o,.3,fur);
  // ears
  if(o.ears==='round')[-1,1].forEach(s=>{mesh(G.sph(.13,14),fur,s*.3,.34,-.04,head).scale.set(1,1,.45);mesh(G.sph(.075),dark,s*.3,.34,.02,head).scale.set(1,1,.3);});
  if(o.ears==='fox')[-1,1].forEach(s=>{const e=mesh(G.cone(.12,s>0?.26:.38,6),fur,s*.24,s>0?.36:.4,-.02,head);e.rotation.z=-s*.35;const i=mesh(G.cone(.07,s>0?.16:.26,6),dark,s*.235,s>0?.35:.38,.04,head);i.rotation.z=-s*.35;
    if(s>0)mesh(G.cyl(.012,.012,.12,6),metal,s*.29,.5,-.02,head).rotation.z=-s*.35;}); // one ear torn short, its metal frame poking out
  // long rabbit ears; on a torn suit the right one is ripped off halfway, showing its metal frame
  if(o.ears==='bunny')[-1,1].forEach(s=>{
    const torn=o.torn&&s>0,e=new THREE.Group();e.position.set(s*.17,.3,-.04);e.rotation.z=-s*(torn?.5:.14);e.rotation.x=-.12;head.add(e);
    const len=torn?.34:.78;
    mesh(G.box(.15,len,.07),fur,0,len/2,0,e).scale.set(1,1,1);mesh(G.box(.07,len*.85,.02),dark,0,len*.45,.04,e);
    if(torn){mesh(G.cyl(.012,.012,.36,6),metal,.02,len+.16,0,e);mesh(G.cyl(.012,.012,.3,6),metal,-.03,len+.13,0,e).rotation.z=.2;}
  });
  // hats sit on the slightly bigger head
  const hatG=new THREE.Group();hatG.scale.setScalar(1.1);hatG.position.y=-.02;head.add(hatG);
  bearHats(o,hatG,u,acc);
  if(o.slump)head.rotation.z=.3;
  return g;
}
// Keevy (and Golden Keevy and Little Keevy) are owl animatronics: feathered suit, ear tufts, a big round face
// with huge eyes and a hooked beak, wings for arms and taloned bird feet. Same rig as the bears, so they walk,
// flap, open the beak and wear the living top hat exactly the same way.
let _owlFeatherTex=null;
function owlFeatherTex(){
  if(_owlFeatherTex)return _owlFeatherTex;
  _owlFeatherTex=canvasTex(256,256,(g,W,H)=>{
    g.fillStyle='#e6e6e6';g.fillRect(0,0,W,H);
    // overlapping rows of scalloped feathers
    for(let row=0;row<18;row++)for(let col=0;col<14;col++){
      const x=col*20+(row%2)*10,y=row*15;
      const v=170+Math.random()*70|0;g.fillStyle=`rgb(${v},${v},${v})`;
      g.beginPath();g.ellipse(x,y,11,13,0,0,Math.PI);g.fill();
      g.strokeStyle='rgba(60,60,60,.45)';g.lineWidth=1.2;g.beginPath();g.ellipse(x,y,11,13,0,0,Math.PI);g.stroke();
      g.strokeStyle='rgba(90,90,90,.35)';g.beginPath();g.moveTo(x,y);g.lineTo(x,y+12);g.stroke(); // quill
    }
    for(let i=0;i<10;i++){const x=Math.random()*W,y=Math.random()*H,r=12+Math.random()*30,gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,'rgba(55,40,25,.32)');gr.addColorStop(1,'rgba(55,40,25,0)');g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}
  },2,2);
  return _owlFeatherTex;
}
const owlFeatherM=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,map:owlFeatherTex(),bumpMap:owlFeatherTex(),bumpScale:.015,roughness:.92,metalness:0},o||{}));
function fnafOwl(o){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=2.22;u.eyeI=o.eyeI||2.2;u.bob=0;u.slump=!!o.slump;
  const fur=owlFeatherM(o.body),belly=owlFeatherM(o.belly),dark=M(o.dark,{roughness:.8}),acc=M(o.accent,{roughness:.5}),metal=endoM();
  const beakM=M(0xd9a22a,{roughness:.35,metalness:.1}),claw=M(0x161412,{roughness:.3});
  u.eyeMat=E(o.eye,u.eyeI);
  const gapJoint=(par,y0,y1,r)=>{
    [-1,1].forEach(k=>mesh(G.cyl(.016,.016,y0-y1,6),metal,k*r*.35,(y0+y1)/2,0,par));
    mesh(G.sph(r*.55,10),metal,0,(y0+y1)/2,0,par);
  };
  // legs: fluffy feathered thighs, scaly bird shins and big taloned feet
  const leg=s=>{
    const pv=new THREE.Group();pv.position.set(s*.22,1.02,0);g.add(pv);
    mesh(G.sph(.17,14),fur,0,-.12,0,pv).scale.set(1,1.5,1);
    gapJoint(pv,-.36,-.46,.1);
    const shin=mesh(G.cyl(.055,.045,.42,10),beakM,0,-.68,0,pv);
    for(let i=0;i<5;i++)mesh(G.cyl(.06,.06,.012,10),M(0xb8841c,{roughness:.5}),0,-.52-i*.08,0,pv); // scales
    const foot=new THREE.Group();foot.position.y=-.92;pv.add(foot);pv.userData.end=foot;
    mesh(G.sph(.075,10),beakM,0,0,0,foot);
    [-1,0,1].forEach(k=>{
      const toe=new THREE.Group();toe.rotation.y=k*.45;foot.add(toe);
      mesh(G.cyl(.032,.026,.2,8),beakM,0,-.02,.1,toe).rotation.x=Math.PI/2;
      mesh(G.cone(.026,.1,6),claw,0,-.06,.22,toe).rotation.x=2.3; // hooked talon
    });
    const back=mesh(G.cyl(.03,.024,.13,8),beakM,0,-.02,-.07,foot);back.rotation.x=-Math.PI/2;
    mesh(G.cone(.024,.08,6),claw,0,-.05,-.15,foot).rotation.x=-2.3;
    return pv;
  };
  u.legL=leg(-1);u.legR=leg(1);
  // round, plump body with a speckled belly
  mesh(G.sph(.38,18),fur,0,1.02,0,g).scale.set(1.12,.66,.9);
  mesh(G.sph(.52,24),fur,0,1.46,0,g).scale.set(1.05,1.12,.86);
  mesh(G.sph(.4,20),belly,0,1.38,.2,g).scale.set(.84,1.08,.55);
  for(let i=0;i<12;i++){const x=(Math.random()-.5)*.42,y=1.12+Math.random()*.55;mesh(new THREE.ConeGeometry(.028,.05,3),dark,x,y,.4-Math.abs(x)*.25,g).rotation.x=Math.PI;} // chevron flecks
  // tail feathers fanning out behind
  [-1,0,1].forEach(k=>{const t=mesh(G.box(.14,.42,.04),fur,k*.12,.92,-.42,g);t.rotation.set(-.55,0,k*.25);});
  // neck gap with the endoskeleton showing
  mesh(G.cyl(.075,.09,.2,10),metal,0,2.02,0,g);
  if(o.bow){const b1=mesh(G.cone(.11,.22,4),acc,-.11,1.86,.42,g);b1.rotation.z=Math.PI/2;const b2=mesh(G.cone(.11,.22,4),acc,.11,1.86,.42,g);b2.rotation.z=-Math.PI/2;mesh(G.sph(.055),acc,0,1.86,.44,g);}
  // wings for arms, with long flight feathers at the tips
  const wing=s=>{
    const pv=new THREE.Group();pv.position.set(s*.6,1.78,0);g.add(pv);
    mesh(G.sph(.16,14),fur,0,0,0,pv);
    mesh(G.sph(.2,16),fur,0,-.4,-.02,pv).scale.set(.55,2.2,1.35);
    gapJoint(pv,-.32,-.4,.09);
    for(let i=0;i<5;i++){const f=mesh(G.box(.05,.34,.12),i%2?dark:fur,0,-.86,-.16+i*.075,pv);f.rotation.x=(i-2)*.12;}
    if(o.mic&&s>0){const mic=new THREE.Group();mic.position.set(0,-.82,.18);mic.rotation.x=-.5;pv.add(mic);
      mesh(G.cyl(.025,.03,.26,10),M(0x777b80,{metalness:.8,roughness:.3}),0,.05,0,mic);
      mesh(G.sph(.055,12),M(0x151515,{metalness:.5,roughness:.6}),0,.2,0,mic);}
    return pv;
  };
  u.armL=wing(-1);u.armR=wing(1);
  // head: big round owl face with a heart-shaped facial disc, huge eyes, ear tufts and a hooked beak
  const head=new THREE.Group();head.position.set(0,u.headY,0);g.add(head);u.head=head;
  // two moods: adorable while he stands still, creepy as soon as he moves (see owlMood)
  u.cute=new THREE.Group();head.add(u.cute);u.creepy=new THREE.Group();u.creepy.visible=false;head.add(u.creepy);
  u.mood=0;u.owl=true;
  mesh(G.sph(.42,24),fur,0,0,0,head).scale.set(1.1,.96,1);
  [-1,1].forEach(s=>{
    mesh(G.sph(.2,18),belly,s*.15,.05,.27,head).scale.set(1,1.15,.4);              // facial disc
    mesh(new THREE.TorusGeometry(.19,.018,6,24),dark,s*.15,.05,.33,head);            // dark rim around each eye
    mesh(G.sph(.11,16),M(0x0a0806,{roughness:1}),s*.15,.06,.33,head).scale.set(1,1,.5); // socket
    const dead=o.oneEye&&s===-1;
    const ball=mesh(G.sph(.095,16),dead?M(0x050505):M(0xf3d25a,{roughness:.25}),s*.15,.06,.35,head);ball.scale.set(1,1,.6); // golden eye
    if(!dead)(u.eyeballs=u.eyeballs||[]).push(ball.material); // these go dark and hollow when he turns creepy
    if(dead)mesh(G.sph(.012,8),M(0xffffff,{emissive:0xffffff,emissiveIntensity:.8}),s*.15,.06,.41,head);
    else{
      mesh(new THREE.CircleGeometry(.055,18),u.eyeMat,s*.15,.06,.409,head);
      mesh(new THREE.CircleGeometry(.026,14),M(0x020202,{roughness:.1}),s*.15,.06,.411,head);
      mesh(G.sph(.01,6),M(0xffffff,{emissive:0xffffff,emissiveIntensity:1}),s*.15-.018,.08,.414,head);
    }
    const brow=mesh(guardRoundedBox(.17,.04,.05,.012),dark,s*.15,.19,.36,head);brow.rotation.z=s*.28; // angry brow feathers
    (u.brows=u.brows||[]).push({m:brow,s});
    if(!dead){
      // cute face (standing still): huge shiny black pupils with sparkles, and rosy cheeks
      mesh(new THREE.CircleGeometry(.07,20),M(0x050505,{roughness:.05}),s*.15,.055,.412,u.cute);
      mesh(new THREE.CircleGeometry(.024,12),M(0xffffff,{emissive:0xffffff,emissiveIntensity:.9}),s*.15-.03,.085,.414,u.cute);
      mesh(new THREE.CircleGeometry(.011,10),M(0xffffff,{emissive:0xffffff,emissiveIntensity:.9}),s*.15+.025,.03,.414,u.cute);
      // creepy face (moving): the eye turns into a dark ring with a tiny burning pinprick
      mesh(new THREE.CircleGeometry(.07,20),M(0x050000,{roughness:.3}),s*.15,.06,.412,u.creepy);
      mesh(new THREE.CircleGeometry(.019,12),u.eyeMat,s*.15,.06,.414,u.creepy);
    }
    mesh(G.sph(.06,12),M(0xff7a9a,{emissive:0x551020,transparent:true,opacity:.85}),s*.29,-.08,.29,u.cute).scale.set(1,.6,.3); // blush
    const tuft=mesh(G.cone(.08,.3,6),fur,s*.27,.36,-.02,head);tuft.rotation.z=-s*.55;      // ear tufts
    mesh(G.cone(.04,.2,6),dark,s*.275,.37,.03,head).rotation.z=-s*.55;
  });
  // hooked upper beak, and a lower beak on the jaw so it still opens and snaps
  mesh(G.cone(.075,.22,10),beakM,0,-.08,.42,head).rotation.x=2.5;
  const jaw=new THREE.Group();jaw.position.set(0,-.16,.36);head.add(jaw);u.jaw=jaw;
  const lower=new THREE.Group();lower.rotation.x=.12;jaw.add(lower);u.beakLower=lower;
  mesh(G.cone(.05,.12,8),beakM,0,-.02,.05,lower).rotation.x=1.99;
  // a tiny happy smile under the beak for the cute face
  const sm=mesh(new THREE.TorusGeometry(.05,.01,6,14,Math.PI),M(0x2a1208),0,-.24,.38,u.cute);sm.rotation.z=Math.PI;
  // creepy face: a gaping dark mouth under the beak, lined with jagged animatronic teeth
  mesh(G.sph(.1,14),M(0x0c0202,{roughness:1}),0,-.25,.33,u.creepy).scale.set(1.25,.75,.45);
  for(let i=-3;i<=3;i++){const tth=mesh(G.cone(.016,.07,4),M(0xe8dcc0,{roughness:.35}),i*.03,-.2-Math.abs(i)*.006,.375,u.creepy);tth.rotation.x=Math.PI;}
  for(let i=-2;i<=2;i++)mesh(G.cone(.015,.06,4),M(0xe8dcc0,{roughness:.35}),i*.032,-.31+Math.abs(i)*.006,.37,u.creepy);
  mesh(G.box(.1,.05,.08),M(0x2a0606,{roughness:1}),0,.0,.02,lower); // dark inside of the beak
  // the hat (and Keevy's living hat face) sits on top between the tufts
  const hatG=new THREE.Group();hatG.scale.setScalar(1.1);hatG.position.y=.02;head.add(hatG);
  bearHats(o,hatG,u,acc);
  if(o.slump)head.rotation.z=.3;
  return g;
}
function fnafBalloonBoy(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=1.58;u.eyeI=2.8;u.bob=0;
  // glossy painted plastic, like the real Balloon Boy animatronic
  const gloss=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.28,metalness:.05},o||{}));
  const skin=gloss(0xffc98a),blue=gloss(0x1a55dd),red=gloss(0xdd1111),hatBlue=gloss(0x1133bb),gold=gloss(0xffcc00,{metalness:.4}),dark=M(0x090909),white=gloss(0xfafafa,{roughness:.2}),rosy=gloss(0xff8f70),shoe=gloss(0x5a3216),joint=M(0x2a2a2e,{metalness:.6,roughness:.4}),hair=M(0x5a3214,{roughness:.8});
  u.eyeMat=E(0xaaee00,u.eyeI);
  const leg=s=>{const pv=new THREE.Group();pv.position.set(s*.17,.82,0);g.add(pv);
    mesh(G.cyl(.11,.1,.34,12),blue,0,-.18,0,pv);mesh(G.sph(.065,10),joint,0,-.38,0,pv);
    mesh(G.cyl(.1,.09,.32,12),blue,0,-.56,0,pv);
    pv.userData.end=mesh(guardRoundedBox(.2,.12,.32,.05),shoe,0,-.76,.05,pv);return pv;};
  u.legL=leg(-1);u.legR=leg(1);
  mesh(G.sph(.41,20),blue,0,1.1,0,g).scale.set(1,1.05,.85);
  [-1,0,1].forEach(i=>mesh(G.cyl(.405,.405,.05,18),red,0,1.0+i*.14,0,g).scale.set(1,1,.86));
  [1.2,1.05].forEach(y=>mesh(G.sph(.03,8),white,0,y,.35,g));
  const arm=s=>{const pv=new THREE.Group();pv.position.set(s*.46,1.4,0);g.add(pv);
    mesh(G.sph(.11,12),blue,0,0,0,pv);mesh(G.cyl(.09,.08,.26,10),blue,0,-.16,0,pv);
    mesh(G.sph(.055,10),joint,0,-.31,0,pv);mesh(G.cyl(.075,.07,.24,10),skin,0,-.45,0,pv);
    fnafHand(pv,-.64,skin,joint).scale.setScalar(.8);return pv;};
  u.armL=arm(-1);u.armR=arm(1);
  // his balloon and his sign
  const bal=new THREE.Group();bal.position.set(0,-.7,.08);u.armR.add(bal);
  mesh(G.cyl(.012,.012,.7,6),M(0x111111),0,.3,0,bal);
  mesh(G.sph(.17,16),gloss(0xdd1111,{roughness:.15}),0,.75,0,bal).scale.set(1,1.2,1);
  [0,1].forEach(k=>mesh(G.cyl(.172,.172,.05,16),gold,0,.7+k*.1,0,bal));
  const sign=textPlane(.42,.24,'BALLOONS!',{bg:'#ffee88',color:'#cc2222',border:'#cc2222',size:60});sign.position.set(0,-.66,.1);u.armL.add(sign);
  mesh(G.cyl(.012,.012,.3,6),M(0x6b4a2a),0,-.6,.06,u.armL);
  // head: glossy face with painted hair under the beanie
  const head=new THREE.Group();head.position.set(0,u.headY,0);g.add(head);u.head=head;
  mesh(G.sph(.37,24),skin,0,0,0,head).scale.set(1.05,1,.98);
  mesh(new THREE.SphereGeometry(.38,20,10,Math.PI*.15,Math.PI*1.7,0,Math.PI*.55),hair,0,0,0,head);
  [-1,1].forEach(s=>{mesh(G.sph(.09,10),skin,s*.37,0,0,head).scale.set(.45,1,.8);});
  [-1,1].forEach(s=>{const c=mesh(G.sph(.1,10),rosy,s*.25,-.07,.29,head);c.scale.set(1,.5,.5);});
  [-1,1].forEach(s=>{
    mesh(G.sph(.12,16),white,s*.16,.08,.3,head).scale.set(1,1,.6);
    const iris=mesh(G.sph(.085,12),u.eyeMat,s*.16,.08,.37,head);iris.scale.set(1.4,.62,.4);
    mesh(G.box(.018,.1,.03),dark,s*.16,.08,.405,head);
    const lid=mesh(new THREE.SphereGeometry(.125,14,8,0,Math.PI*2,0,Math.PI/2),skin,s*.16,.08,.3,head);lid.scale.set(1,1,.6);lid.rotation.x=.25;
    const brow=mesh(G.box(.11,.022,.03),hair,s*.16,.22,.33,head);brow.rotation.z=-s*.15;
  });
  mesh(G.sph(.05,10),rosy,0,-.02,.37,head);
  const jaw=new THREE.Group();jaw.position.set(0,-.17,.27);head.add(jaw);u.jaw=jaw;
  mesh(G.box(.36,.12,.05),M(0x330808),0,-.01,-.01,jaw);
  mesh(G.box(.38,.04,.05),red,0,.06,0,jaw);mesh(G.box(.34,.04,.05),red,0,-.08,0,jaw);
  [-2,-1,0,1,2].forEach(i=>mesh(G.box(.058,.06,.03),white,i*.066,.02,.015,jaw));
  // propeller beanie
  mesh(G.cyl(.36,.43,.06,18),red,0,.4,0,head);mesh(G.cyl(.27,.3,.26,18),hatBlue,0,.57,0,head);
  mesh(G.cyl(.265,.265,.055,18),gold,0,.56,0,head);mesh(G.cyl(.055,.055,.05,8),dark,0,.72,0,head);
  const prop=new THREE.Group();prop.position.set(0,.76,0);head.add(prop);u.prop=prop;
  [-1,1].forEach(s=>{mesh(G.box(.32,.03,.09),red,s*.16,0,0,prop).rotation.z=s*.08;});
  return g;
}
function fnafPoopyExtras(m){
  // Poopy keeps his shape: metal eyelids, a jaw hinge, loose wires and rust show he's a machine underneath
  const u=m.userData,metal=endoM(),head=u.head;
  [-1,1].forEach(s=>{
    const lid=mesh(new THREE.SphereGeometry(.112,14,8,0,Math.PI*2,0,Math.PI/2),metal,s*.24,.08,.5,head);lid.rotation.x=-.45;lid.rotation.z=s*.35; // angry metal lids
    mesh(G.cyl(.04,.04,.1,8),metal,s*.3,-.18,.3,head).rotation.z=Math.PI/2;
  });
  const wire=(pts,c)=>{const t=tailTube(pts,.012,M(c,{roughness:.5}));m.add(t);mesh(G.sph(.02,6),M(0xd08a3a,{metalness:.9,roughness:.3}),...pts[pts.length-1],m);};
  wire([[.25,.55,.42],[.32,.48,.55],[.38,.38,.58]],0xaa2222);
  wire([[-.2,1.05,.42],[-.28,1.0,.55],[-.36,.9,.56]],0x2244aa);
  wire([[.1,1.5,.35],[.16,1.45,.48],[.2,1.36,.5]],0xccaa22);
  [u.armL,u.armR].forEach(a=>mesh(G.sph(.1,10),metal,0,0,0,a));
  return m;
}
// The animatronics you meet in the pizzeria (and the statues, the cave and the escape picture)
// ── EATER: a big animatronic spider that crawls along the floor (faces +z) ──
function eaterModel(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=.62;u.eyeI=2.2;u.bob=0;
  const fur=furM(0x3a2152),stripe=furM(0xd06a1a),metal=endoM(),teeth=M(0xe8dfc4,{roughness:.35}),dark=M(0x0a0610);
  u.eyeI=1.3;u.eyeMat=E(0x22dd33,u.eyeI);
  const body=new THREE.Group();body.position.y=.55;g.add(body);u.body=body;
  mesh(G.sph(.45,22),fur,0,.08,-.5,body).scale.set(1,.82,1.2);            // abdomen
  [-.62,-.42].forEach(z=>mesh(G.cyl(.43,.43,.05,22),stripe,0,.08,z,body).scale.set(1,1,.8)); // orange bands
  mesh(G.sph(.3,18),fur,0,0,.05,body).scale.set(1,.75,1);                 // thorax
  const head=new THREE.Group();head.position.set(0,.05,.38);body.add(head);u.head=head;
  mesh(G.sph(.22,18),fur,0,0,0,head).scale.set(1.1,.85,1);
  // eight shiny eyes: two big ones and six little ones
  [[-.08,.08,.19,.05],[.08,.08,.19,.05],[-.15,.04,.15,.028],[.15,.04,.15,.028],[-.05,.15,.16,.025],[.05,.15,.16,.025],[-.12,.13,.13,.02],[.12,.13,.13,.02]].forEach(([x,y,z,r])=>mesh(G.sph(r,10),u.eyeMat,x,y,z,head));
  // a grinning animatronic mouth with fangs
  const jaw=new THREE.Group();jaw.position.set(0,-.07,.14);head.add(jaw);u.jaw=jaw;
  mesh(G.box(.24,.05,.06),dark,0,0,.03,jaw);
  for(let i=-2;i<=2;i++)mesh(guardRoundedBox(.035,.045,.02,.006),teeth,i*.045,.02,.065,jaw);
  [-1,1].forEach(s=>{const f=mesh(G.cone(.03,.14,6),M(0x1a0f22),s*.08,-.1,.17,head);f.rotation.x=Math.PI+.3;});
  // eight jointed legs with metal knees
  u.legs=[];
  for(let i=0;i<8;i++){
    const s=i<4?-1:1,k=i%4,pv=new THREE.Group();pv.position.set(s*.22,0,.2-k*.16);body.add(pv);
    pv.rotation.y=(k-1.5)*.35*s; // front legs reach forward, back legs reach back
    const upper=new THREE.Group();upper.rotation.z=-s*.9;pv.add(upper);   // up and out
    mesh(G.cyl(.04,.035,.55,8),fur,0,.27,0,upper);
    const knee=new THREE.Group();knee.position.y=.55;upper.add(knee);
    mesh(G.sph(.045,8),metal,0,0,0,knee);
    const lower=new THREE.Group();lower.rotation.z=-s*1.75;knee.add(lower);   // then down to the floor
    mesh(G.cyl(.032,.015,.95,8),fur,0,.47,0,lower);
    mesh(G.cone(.02,.08,5),metal,0,.97,0,lower);
    u.legs.push({upper,s,ph:k*Math.PI/2+(s>0?Math.PI:0)});
  }
  return g;
}
function animEater(m,dt,moving){
  const u=m.userData;u.t+=dt*(moving?9:1.5);
  u.legs.forEach(l=>{const w=Math.sin(u.t+l.ph);l.upper.rotation.x=moving?w*.35:w*.04;l.upper.rotation.z=l.s*(-.9+(moving?Math.max(0,Math.cos(u.t+l.ph))*.25:0));});
  u.body.position.y=.55+(moving?Math.abs(Math.sin(u.t*2))*.04:Math.sin(u.t)*.01);
  if(u.jaw)u.jaw.rotation.x=moving?Math.abs(Math.sin(u.t*.7))*.25:0;
  u.bob=0;
}
// ── SMILER: a doll with a huge painted smile who sits on the pizzeria's chairs (faces +z, sitting) ──
let _smileTex=null;
function smilerFaceTex(){
  if(_smileTex)return _smileTex;
  _smileTex=canvasTex(512,256,(g,W,H)=>{
    g.fillStyle='#f3e6d8';g.fillRect(0,0,W,H);
    const cx=W*.25; // +z side of the head sphere
    [-1,1].forEach(s=>{
      g.fillStyle='#fff';g.beginPath();g.ellipse(cx+s*24,H*.44,14,17,0,0,7);g.fill();
      g.fillStyle='#111';g.beginPath();g.arc(cx+s*24,H*.45,4,0,7);g.fill(); // tiny pupils
      g.strokeStyle='#222';g.lineWidth=2;g.beginPath();g.arc(cx+s*24,H*.44,16,Math.PI*1.15,Math.PI*1.85);g.stroke();
      g.fillStyle='rgba(255,90,110,.55)';g.beginPath();g.arc(cx+s*44,H*.6,10,0,7);g.fill();
    });
    // the enormous smile, ear to ear, full of teeth
    g.fillStyle='#7a0f1c';g.beginPath();g.moveTo(cx-56,H*.58);g.quadraticCurveTo(cx,H*.92,cx+56,H*.58);g.quadraticCurveTo(cx,H*.72,cx-56,H*.58);g.fill();
    g.fillStyle='#fffaf0';for(let i=-5;i<=5;i++){const x=cx+i*9,y=H*.64+Math.abs(i)*-1.2;g.fillRect(x-3.5,y,7,9);}
    g.strokeStyle='#5a0a14';g.lineWidth=3;g.beginPath();g.moveTo(cx-56,H*.58);g.quadraticCurveTo(cx,H*.92,cx+56,H*.58);g.stroke();
    g.fillStyle='#ff4466';g.beginPath();g.arc(cx,H*.53,6,0,7);g.fill(); // button nose
  });
  _smileTex.wrapS=THREE.RepeatWrapping;_smileTex.wrapT=THREE.ClampToEdgeWrapping;
  return _smileTex;
}
function smilerModel(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=1.12;u.eyeI=1;u.bob=0;
  const shirt=M(0xffdd55,{roughness:.6}),stripe=M(0xff5577,{roughness:.6}),pants=M(0x3355aa,{roughness:.7}),skin=M(0xf3e6d8,{roughness:.4}),metal=endoM();
  u.eyeMat=E(0xffffff,.2);
  // everything above the hips sits on a rig that rises when he stands up off his chair
  const rig=new THREE.Group();g.add(rig);u.rig=rig;
  mesh(G.sph(.17,14),pants,0,.55,0,rig).scale.set(1.15,.6,1);
  // legs: hip > thigh > knee > shin > shoe (bent to sit, straight to stand and walk)
  u.sLegs=[-1,1].map(s=>{
    const hip=new THREE.Group();hip.position.set(s*.1,.53,0);rig.add(hip);
    mesh(G.cyl(.065,.06,.34,10),pants,0,-.17,0,hip);
    const knee=new THREE.Group();knee.position.y=-.34;hip.add(knee);
    mesh(G.sph(.05,8),metal,0,0,0,knee);
    mesh(G.cyl(.055,.05,.42,10),pants,0,-.21,0,knee);
    mesh(guardRoundedBox(.1,.06,.17,.02),M(0x222222),0,-.45,.04,knee);
    return {hip,knee,s};
  });
  mesh(G.cyl(.16,.18,.4,14),shirt,0,.8,0,rig).scale.z=.75;
  [.68,.82,.94].forEach(y=>mesh(G.cyl(.165,.175,.04,14),stripe,0,y,0,rig).scale.z=.76);
  u.armL=new THREE.Group();u.armL.position.set(-.21,.95,0);rig.add(u.armL);
  u.armR=new THREE.Group();u.armR.position.set(.21,.95,0);rig.add(u.armR);
  [u.armL,u.armR].forEach(a=>{mesh(G.cyl(.045,.04,.34,8),shirt,0,-.17,0,a);mesh(G.sph(.055,10),skin,0,-.37,0,a);a.rotation.x=-.9;});
  mesh(G.cyl(.04,.05,.08,8),metal,0,1.03,0,rig); // neck joint
  const head=new THREE.Group();head.position.y=1.24;rig.add(head);u.head=head;
  smilerPose(g,false,0);
  mesh(G.sph(.2,26),new THREE.MeshStandardMaterial({map:smilerFaceTex(),roughness:.3}),0,0,0,head).scale.set(1,1.05,1);
  // a little party hat
  mesh(G.cone(.09,.24,14),stripe,.03,.27,0,head).rotation.z=-.15;
  mesh(G.sph(.03,8),M(0xffffff),.06,.39,0,head);
  return g;
}
// Sitting on a chair, or standing (and walking) to chase someone
function smilerPose(m,stand,walkT){
  const u=m.userData;
  u.rig.position.y=stand?.29:0;
  u.sLegs.forEach(l=>{
    if(stand){const w=walkT?Math.sin(walkT+(l.s>0?Math.PI:0))*.5:0;l.hip.rotation.x=w;l.knee.rotation.x=Math.max(0,-w)*.6;}
    else{l.hip.rotation.x=-Math.PI/2;l.knee.rotation.x=Math.PI/2;}
  });
  const arm=stand?(walkT?-.3:-.15):-.9;
  u.armL.rotation.x=arm+(walkT?Math.sin(walkT)*.4:0);u.armR.rotation.x=arm-(walkT?Math.sin(walkT)*.4:0);
}
// ── JUMPBOX: a jack-in-the-box clown hiding in the vents (faces +z) ──
function jumpboxModel(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=1.45;u.eyeI=1.5;u.bob=0;
  const cols=[0xdd2233,0xffcc22,0x2255dd,0x22aa55];
  const box=new THREE.Group();g.add(box);u.box=box;
  for(let i=0;i<4;i++){const p=mesh(G.box(.58,.58,.04),M(cols[i],{roughness:.45}),Math.sin(i*Math.PI/2)*.29,.3,Math.cos(i*Math.PI/2)*.29,box);p.rotation.y=i*Math.PI/2;}
  mesh(G.box(.6,.04,.6),M(0x222222),0,.02,0,box);
  const lid=mesh(G.box(.6,.04,.6),M(0xffcc22),0,.6,-.3,box);lid.geometry.translate(0,0,.3);lid.rotation.x=-1.9;
  const crank=new THREE.Group();crank.position.set(.32,.32,0);box.add(crank);u.crank=crank;
  mesh(G.cyl(.02,.02,.14,6),M(0xcccccc,{metalness:.8}),.07,0,0,crank).rotation.z=Math.PI/2;
  mesh(G.box(.03,.14,.03),M(0xcccccc,{metalness:.8}),.14,.06,0,crank);
  mesh(G.sph(.035,8),M(0xdd2233),.14,.14,0,crank);
  // the spring (stretches when he pops out)
  const spring=new THREE.Group();spring.position.y=.55;g.add(spring);u.spring=spring;
  const pts=[];for(let i=0;i<=60;i++){const a=i/60*Math.PI*12;pts.push(new THREE.Vector3(Math.cos(a)*.1,i/60,Math.sin(a)*.1));}
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),180,.015,5,false),M(0xbbbbbb,{metalness:.9,roughness:.25}),0,0,0,spring);
  spring.scale.y=.75;
  // clown head
  const head=new THREE.Group();head.position.y=1.45;g.add(head);u.head=head;
  mesh(G.sph(.24,22),M(0xfaf6f0,{roughness:.35}),0,0,0,head);
  mesh(G.sph(.055,10),M(0xff2233,{roughness:.2}),0,-.01,.24,head);
  u.eyeMat=E(0x55ccff,u.eyeI);
  [-1,1].forEach(s=>{mesh(G.sph(.05,10),M(0xffffff),s*.09,.07,.2,head);mesh(G.sph(.025,8),u.eyeMat,s*.09,.07,.245,head);
    mesh(G.box(.05,.012,.01),M(0x2255dd),s*.09,.15,.22,head).rotation.z=s*.3;
    mesh(G.sph(.13,12),M(cols[s>0?2:3]),s*.22,.05,-.02,head).scale.set(.6,1,1); }); // puffy hair
  const jaw=new THREE.Group();jaw.position.set(0,-.1,.2);head.add(jaw);u.jaw=jaw;
  mesh(new THREE.TorusGeometry(.08,.018,6,16,Math.PI),M(0xdd2233),0,.0,0,jaw).rotation.z=Math.PI;
  // jester hat with bells
  [-1,0,1].forEach(s=>{const c=mesh(G.cone(.08,.28,10),M(cols[s+1]),s*.12,.27,0,head);c.rotation.z=-s*.6;mesh(G.sph(.035,8),M(0xffcc22,{metalness:.7,roughness:.3}),s*.25,.38-Math.abs(s)*.06,0,head);});
  // ruffled collar
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2;mesh(G.sph(.07,8),M(i%2?0xffffff:0xffcc22),Math.cos(a)*.17,-.24,Math.sin(a)*.17,head);}
  return g;
}
// ── ROBOT: a tall plated animatronic with a hole right through his chest and a giant bolt for a head (faces +z) ──
function robotModel(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=2.66;u.eyeI=2.4;u.bob=0;
  const plate=M(0xa8b4c4,{metalness:.35,roughness:.4}),dark=M(0x3a3f47,{metalness:.4,roughness:.45}),metal=endoM();
  const rust=M(0x6a4a30,{metalness:.4,roughness:.8}),glow=E(0x33ddff,1.6),brass=M(0xc9a24a,{metalness:.5,roughness:.3});
  u.eyeMat=E(0xff2a2a,u.eyeI);
  const box=(w,h,d,r,m,x,y,z,p)=>mesh(guardRoundedBox(w,h,d,r),m,x,y,z,p||g);
  // legs: plated thigh and shin with bare metal knees and ankles
  const leg=s=>{const pv=new THREE.Group();pv.position.set(s*.2,1.08,0);g.add(pv);
    mesh(G.sph(.1,12),metal,0,0,0,pv);box(.2,.4,.22,.05,plate,0,-.25,0,pv);
    mesh(G.cyl(.05,.05,.1,8),metal,0,-.5,0,pv);mesh(G.sph(.07,10),metal,0,-.5,0,pv);
    box(.18,.38,.2,.05,plate,0,-.74,0,pv);box(.16,.04,.21,.01,glow,0,-.62,.01,pv);
    pv.userData.end=box(.24,.13,.36,.04,dark,0,-1.0,.06,pv);return pv;};
  u.legL=leg(-1);u.legR=leg(1);
  box(.44,.22,.28,.07,dark,0,1.12,0);
  // the torso is a thick plate with a round hole straight through the middle, rimmed with glowing light
  const sh=new THREE.Shape();sh.moveTo(-.36,-.42);sh.lineTo(.36,-.42);sh.lineTo(.42,.4);sh.lineTo(-.42,.4);sh.closePath();
  const hole=new THREE.Path();hole.absarc(0,-.02,.17,0,Math.PI*2,true);sh.holes.push(hole);
  const tg=new THREE.ExtrudeGeometry(sh,{depth:.3,bevelEnabled:true,bevelSize:.04,bevelThickness:.04,bevelSegments:2,curveSegments:28});tg.translate(0,0,-.15);
  mesh(tg,plate,0,1.62,0,g);
  [-.2,.2].forEach(z=>mesh(new THREE.TorusGeometry(.175,.022,8,32),glow,0,1.6,z,g));
  // gears, rivets, wires and a little rust, so he looks like an old machine
  for(let i=0;i<8;i++){const a=i/8*Math.PI*2;mesh(G.sph(.018,6),dark,Math.cos(a)*.3,1.62+Math.sin(a)*.33,.2,g);}
  [[-.27,1.92],[.27,1.32]].forEach(([x,y])=>{const r=mesh(G.sph(.07,8),rust,x,y,.19,g);r.scale.set(1,.6,.2);});
  [-1,1].forEach(s=>{const w=tailTube([[s*.1,1.75,.18],[s*.14,1.6,.24],[s*.08,1.45,.2]],.01,M(s>0?0xaa2222:0x2244aa));g.add(w);});
  box(.62,.06,.34,.02,glow,0,1.98,0);
  // arms
  const arm=s=>{const pv=new THREE.Group();pv.position.set(s*.52,1.92,0);g.add(pv);
    mesh(G.sph(.12,14),plate,0,0,0,pv);mesh(G.sph(.06,10),metal,0,0,0,pv);
    box(.15,.36,.16,.05,plate,0,-.22,0,pv);mesh(G.sph(.06,10),metal,0,-.44,0,pv);
    box(.13,.34,.14,.04,plate,0,-.64,0,pv);box(.14,.03,.15,.01,glow,0,-.55,.005,pv);
    fnafHand(pv,-.88,dark,metal).scale.setScalar(.9);return pv;};
  u.armL=arm(-1);u.armR=arm(1);
  // the bolt: a threaded neck, a washer and a big six-sided bolt head with the face on its front
  const shank=new THREE.Group();shank.position.y=2.2;g.add(shank);
  mesh(G.cyl(.11,.11,.46,16),brass,0,0,0,shank);
  for(let i=0;i<6;i++){const th=mesh(new THREE.TorusGeometry(.115,.018,6,20),brass,0,-.18+i*.07,0,shank);th.rotation.x=Math.PI/2+.12;}
  mesh(G.cyl(.4,.4,.05,24),brass,0,2.43,0,g);
  const head=new THREE.Group();head.position.y=u.headY;g.add(head);u.head=head;
  const hex=mesh(G.cyl(.37,.37,.42,6),brass,0,0,0,head);hex.rotation.y=Math.PI/6; // a flat face points forward
  const fz=.37*Math.cos(Math.PI/6);
  mesh(G.box(.3,.05,.05),M(0x111111),0,.22,0,head);mesh(G.box(.05,.05,.3),M(0x111111),0,.22,0,head); // the slot on top
  [-1,1].forEach(s=>{
    mesh(G.cyl(.075,.075,.04,16),M(0x050505),s*.11,.06,fz,head).rotation.x=Math.PI/2;
    mesh(new THREE.CircleGeometry(.04,16),u.eyeMat,s*.11,.06,fz+.022,head);
    mesh(G.box(.11,.022,.02),M(0x111111),s*.11,.14,fz+.01,head).rotation.z=s*.25; // stern brows
  });
  const jaw=new THREE.Group();jaw.position.set(0,-.09,fz);head.add(jaw);u.jaw=jaw;
  mesh(G.box(.26,.07,.03),M(0x050505),0,0,0,jaw);
  for(let i=-2;i<=2;i++)mesh(G.box(.038,.03,.02),M(0xdddddd,{metalness:.6}),i*.05,.02,.012,jaw);
  return g;
}
// ── MIL-MIL: a striped puppet hiding in a big wind-up jack-in-the-box (faces +z) ──
function milmilModel(){
  const g=new THREE.Group(),u=g.userData;
  u.t=Math.random()*10;u.headY=1.95;u.eyeI=2;u.bob=0;
  const black=M(0x0d0d10,{roughness:.6}),white=M(0xf2f2f2,{roughness:.4}),mask=M(0xf5f0ea,{roughness:.25});
  u.eyeMat=E(0xffffff,u.eyeI);
  const striped=(len,r,par,y)=>{const grp=new THREE.Group();grp.position.y=y;par.add(grp);
    for(let i=0;i<6;i++)mesh(G.cyl(r,r,len/6,10),i%2?white:black,0,-len/12-i*len/6,0,grp);return grp;};
  // long thin striped legs and arms, a skinny black body with three white buttons
  [-1,1].forEach(s=>{const l=striped(.9,.04,g,.95);l.position.x=s*.1;});
  mesh(G.cyl(.13,.17,.7,14),black,0,1.3,0,g);
  [1.45,1.3,1.15].forEach(y=>mesh(G.sph(.03,8),white,0,y,.15,g));
  u.armL=new THREE.Group();u.armL.position.set(-.19,1.6,0);g.add(u.armL);
  u.armR=new THREE.Group();u.armR.position.set(.19,1.6,0);g.add(u.armR);
  [u.armL,u.armR].forEach(a=>{striped(.95,.032,a,0);mesh(G.cone(.03,.16,6),black,0,-1.02,0,a).rotation.x=Math.PI;});
  // white mask face: hollow black eyes with glowing pupils, purple tear lines, rosy cheeks and a red smile
  const head=new THREE.Group();head.position.y=u.headY;g.add(head);u.head=head;
  mesh(G.sph(.2,22),mask,0,0,0,head).scale.set(.9,1.05,.95);
  [-1,1].forEach(s=>{
    mesh(G.sph(.05,12),M(0x000000),s*.07,.04,.16,head).scale.set(1,1.2,.5);
    mesh(G.sph(.014,8),u.eyeMat,s*.07,.04,.185,head);
    mesh(G.box(.012,.12,.01),M(0x7a2aa8),s*.07,-.05,.175,head);                // tear line
    mesh(G.sph(.035,10),M(0xe0405a),s*.11,-.06,.15,head).scale.set(1,1,.4);   // rosy cheek
  });
  const jaw=new THREE.Group();jaw.position.set(0,-.1,.17);head.add(jaw);u.jaw=jaw;
  mesh(new THREE.TorusGeometry(.04,.012,6,14,Math.PI),M(0xcc1122),0,0,0,jaw).rotation.z=Math.PI;
  return g;
}
function milmilBox(){
  const g=new THREE.Group();
  const black=M(0x111114,{roughness:.5}),white=M(0xeeeeee,{roughness:.5}),gold=M(0xd4a017,{metalness:.85,roughness:.25});
  // a big black-and-white striped box with gold trim and a gold star
  for(let i=0;i<4;i++){const side=new THREE.Group();side.rotation.y=i*Math.PI/2;g.add(side);
    for(let k=0;k<5;k++)mesh(G.box(.18,.9,.05),k%2?white:black,-.36+k*.18,.45,.45,side);
    mesh(G.box(.94,.05,.06),gold,0,.9,.46,side);mesh(G.box(.94,.05,.06),gold,0,.02,.46,side);}
  const star=new THREE.Shape();for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2,r=i%2?.06:.14;i?star.lineTo(Math.cos(a)*r,Math.sin(a)*r):star.moveTo(Math.cos(a)*r,Math.sin(a)*r);}
  mesh(new THREE.ShapeGeometry(star),gold,0,.5,.48,g);
  const lid=new THREE.Group();lid.position.set(0,.92,-.45);g.add(lid);g.userData.lid=lid;
  mesh(G.box(.94,.05,.94),black,0,0,.45,lid);
  // the crank on the side
  const crank=new THREE.Group();crank.position.set(.5,.55,0);g.add(crank);g.userData.crank=crank;
  mesh(G.cyl(.03,.03,.16,8),gold,.08,0,0,crank).rotation.z=Math.PI/2;
  mesh(G.box(.04,.26,.04),gold,.16,.1,0,crank);
  mesh(G.cyl(.04,.04,.12,8),M(0xaa1122),.22,.22,0,crank).rotation.z=Math.PI/2;
  return g;
}
// The giant chair Leetrap sleeps in: red velvet, carved dark wood and gold (the sitter faces +z)
function giantThrone(){
  const g=new THREE.Group();
  const wood=M(0x2a160c,{roughness:.6}),velvet=M(0x5a0d16,{roughness:.95}),gold=M(0xd4a017,{metalness:.85,roughness:.28});
  [[-1,-1],[-1,1],[1,-1],[1,1]].forEach(([a,b])=>mesh(G.cyl(.08,.1,.85,10),wood,a*.85,.42,b*.6,g));
  mesh(G.box(1.9,.18,1.45),wood,0,.9,0,g);mesh(G.box(1.7,.16,1.3),velvet,0,1.06,.02,g);
  mesh(G.box(1.9,3.2,.22),wood,0,2.5,-.72,g);mesh(G.box(1.55,2.6,.08),velvet,0,2.5,-.6,g);
  [-1,1].forEach(s=>{mesh(G.box(.2,.55,1.3),wood,s*.95,1.25,0,g);mesh(G.box(.24,.06,1.36),gold,s*.95,1.54,0,g);mesh(G.sph(.1,10),gold,s*.95,1.6,.66,g);});
  mesh(G.box(2,.08,.26),gold,0,4.1,-.72,g);
  for(let i=0;i<5;i++){const c=mesh(G.cone(.09,.34,6),gold,-.7+i*.35,4.3,-.72,g);}
  mesh(G.sph(.12,12),M(0x22aa44,{metalness:.3,roughness:.1,emissive:0x0a3a14}),0,3.75,-.6,g); // a green jewel
  return g;
}
// ═══ ✨ EXTRA-REALISTIC ANIMATRONIC MATERIALS ═══
// Every animatronic gets: scratched, grimy metal that reflects the room's lights; wet, glossy eyes;
// fur suits with a soft velvety sheen; and a little shine on plastic parts.
// The reflections come from a small dim "pizzeria at night" picture (a cube of canvases), so it works in every view.
let _anEnv=null,_anGrunge=null;
function anEnv(){
  if(_anEnv)return _anEnv;
  const face=(top,bottom)=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');
    const gr=g.createLinearGradient(0,0,0,64);gr.addColorStop(0,top?'#3a2e22':'#1c1612');gr.addColorStop(1,bottom?'#060504':'#0d0a08');g.fillStyle=gr;g.fillRect(0,0,64,64);
    if(top){[[16,16],[48,20],[30,46]].forEach(([x,y])=>{const r=g.createRadialGradient(x,y,0,x,y,10);r.addColorStop(0,'rgba(255,236,200,1)');r.addColorStop(1,'rgba(255,236,200,0)');g.fillStyle=r;g.fillRect(x-10,y-10,20,20);});} // ceiling lights
    else if(!bottom){g.fillStyle='rgba(255,210,150,.35)';g.fillRect(6,10,52,5);g.fillStyle='rgba(180,40,40,.25)';g.fillRect(0,40,64,3);} // a lit strip and the red-checker trim
    return c;};
  _anEnv=new THREE.CubeTexture([face(),face(),face(true),face(false,true),face(),face()]);_anEnv.needsUpdate=true;
  return _anEnv;
}
function anGrunge(){
  if(_anGrunge)return _anGrunge;
  _anGrunge=canvasTex(256,256,(g,W,H)=>{
    g.fillStyle='#7a7a7a';g.fillRect(0,0,W,H);
    for(let i=0;i<3000;i++){const v=90+Math.random()*90|0;g.fillStyle=`rgba(${v},${v},${v},.5)`;g.fillRect(Math.random()*W,Math.random()*H,1+Math.random()*3,1+Math.random()*3);} // grain
    for(let i=0;i<70;i++){g.strokeStyle=`rgba(${Math.random()<.5?40:210},${Math.random()<.5?40:210},${Math.random()<.5?40:210},.55)`;g.lineWidth=.6+Math.random();g.beginPath();const x=Math.random()*W,y=Math.random()*H;g.moveTo(x,y);g.lineTo(x+(Math.random()-.5)*60,y+(Math.random()-.5)*20);g.stroke();} // scratches
    for(let i=0;i<14;i++){const x=Math.random()*W,y=Math.random()*H,r=6+Math.random()*22,gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,'rgba(235,235,235,.7)');gr.addColorStop(1,'rgba(235,235,235,0)');g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);} // dull grimy patches
  },1,1);
  return _anGrunge;
}
function realify(model){
  const env=anEnv(),grunge=anGrunge(),swap=new Map();
  model.traverse(o=>{
    if(!o.isMesh||!o.material||Array.isArray(o.material))return;
    const m=o.material;if(!m.isMeshStandardMaterial||m.userData.real)return;
    if(swap.has(m)){o.material=swap.get(m);return;}
    let out=m;
    const lum=m.color?(m.color.r+m.color.g+m.color.b)/3:0,glow=m.emissive&&m.emissiveIntensity>.6&&(m.emissive.r+m.emissive.g+m.emissive.b)>.3;
    if(glow){out.envMap=env;out.envMapIntensity=.4;}                                                     // glowing eyes and lights: leave them glowing
    else if(m.metalness>=.5){out.envMap=env;out.envMapIntensity=1.1;out.roughnessMap=grunge;out.bumpMap=out.bumpMap||grunge;out.bumpScale=out.bumpScale>0.012?out.bumpScale:.004;} // worn metal
    else if(lum>.8&&m.roughness<=.4&&!m.map){ // eyeballs: wet and glossy
      out=new THREE.MeshPhysicalMaterial();THREE.MeshStandardMaterial.prototype.copy.call(out,m);
      out.roughness=.06;out.clearcoat=1;out.clearcoatRoughness=.04;out.envMap=env;out.envMapIntensity=1.4;
    }
    else if(m.map&&m.roughness>=.85){ // fur suits: a soft velvety sheen
      out=new THREE.MeshPhysicalMaterial();THREE.MeshStandardMaterial.prototype.copy.call(out,m);
      out.sheen=new THREE.Color(0x5a5048);out.envMap=env;out.envMapIntensity=.25;
    }
    else{out.envMap=env;out.envMapIntensity=m.roughness<.5?.7:.35;}                                      // plastic, teeth, hats...
    out.userData.real=true;out.needsUpdate=true;
    if(out!==m){swap.set(m,out);o.material=out;
      // keep the animation code pointing at the new material (eye colours, glow...)
      for(const k in model.userData){if(model.userData[k]===m)model.userData[k]=out;else if(Array.isArray(model.userData[k]))model.userData[k]=model.userData[k].map(x=>x===m?out:x);}
    }
  });
  return model;
}
function buildAnimatronic(id){return realify(buildAnimatronicBase(id));}
function buildAnimatronicBase(id){
  if(id==='robot')return robotModel();
  if(id==='milmil')return milmilModel();
  if(id==='eater')return eaterModel();
  if(id==='smiler')return smilerModel();
  if(id==='jumpbox'){const m=jumpboxModel();m.userData.spring.scale.y=1;return m;}
  if(id==='poopy')return fnafPoopyExtras(poopMonster());
  if(id==='cado')return fnafBalloonBoy();
  const P={
    keevy:{body:0x5a5a5a,belly:0x7a7a7a,dark:0x1a1a1a,accent:0xaa0000,eye:0xff1a1a,ears:'round',hat:'top',bow:true,hatFace:true,mic:true},
    lily:{body:0x2e5a8c,belly:0x4878aa,dark:0x0a1018,accent:0x0055ee,eye:0x2a8cff,ears:'fox',hat:'pirate',patch:true,hook:true,snout:1.45,fangs:true,torn:true},
    golden:{body:0x7a6418,belly:0x8a7424,dark:0x1c1600,accent:0x3e3600,eye:0xffcc00,ears:'round',hat:'top',bow:true,oneEye:true},
    littlekeevy:{body:0x6e6e6e,belly:0xa0a0a0,dark:0x1a1a1a,accent:0xff3366,eye:0x66ddff,eyeI:2.6,ears:'round',bow:true},
    // a withered, rotting olive-green rabbit suit, torn open everywhere
    leetrap:{body:0x6e6a34,belly:0x8c8650,dark:0x1a1a0e,accent:0x3a3a1a,eye:0xffffff,eyeI:2.4,ears:'bunny',torn:true,fangs:false}
  }[id];
  if(!P)return buildModel(id);
  const owl=id==='keevy'||id==='golden'||id==='littlekeevy'; // Keevy and his family are owls
  const m=owl?fnafOwl(P):fnafBear(P);
  if(id==='littlekeevy'){m.scale.setScalar(LK_SCALE);m.userData.headY*=LK_SCALE;} // a mini Keevy, small enough to hide in the hat
  return m;
}

// ═══════════ GRAPHICS QUALITY (Engine Overhaul Bridge) ═══════════
let gfxMode = gfxEngine.mode;
const GFX_GPU = gfxEngine.gpu;
let gfxLevel = gfxEngine.autoLevel;
const GFX_MINOR_LIGHTS=['supply','cove','kitchen','doorLfill','doorRfill','js','arcade','party','ballpit','prize','basement','lobby','lotE','lotS','leetrap','grandhall','bowling','theater','bumper','foodcourt','golf'];
function gfxPixelRatio(){ return gfxEngine.getPixelRatio(); }
function gfxAntialias(){ return gfxEngine.wantAntialias(); }
function gfxFewLights(){ return gfxEngine.fewLights(); }
function applyGraphics(){
  gfxMode = gfxEngine.mode;
  gfxLevel = gfxEngine.autoLevel;
  gfxEngine.apply({ lightManager, muzzleLight, lobbyScene, caveScene, Lt, SKYW });
}
function gfxLabel(){
  const b = document.getElementById('ts-gfx-btn');
  if (b) b.textContent = gfxEngine.label();
}
setTimeout(()=>{
  gfxLabel();
  const el=document.getElementById('ts-gpu');if(!el)return;
  if(GFX_GPU.software){
    el.style.color='#ff5555';
    el.textContent='⚠️ This browser is NOT using your graphics card, so the game will be slow. Turn on "Use graphics acceleration when available" in the browser settings (Chrome/Edge: Settings → System), then restart the browser.';
  } else {
    el.textContent='🖥️ Graphics: '+GFX_GPU.name.replace(/^ANGLE \(|\)$/g,'').slice(0,70)+' (Press F3 for live FPS/stats)';
    if(/intel|uhd|iris|radeon\(tm\) (vega )?graphics|vega \d+ graphics/i.test(GFX_GPU.name)&&!/nvidia|geforce|rtx|gtx|radeon rx/i.test(GFX_GPU.name)){
      const tip=document.createElement('div');tip.style.color='#ccaa44';
      tip.textContent='💡 That\'s the built-in graphics. If this computer has a real graphics card, set your browser to "High performance" in Windows Settings → System → Display → Graphics.';
      el.appendChild(tip);
    }
  }
},0);
function gfxCycle(){
  gfxMode = gfxEngine.cycleMode();
  gfxLevel = gfxEngine.autoLevel;
  applyGraphics(); gfxLabel();
  const aaNow = renderer ? !!renderer.getContextAttributes().antialias : gfxAntialias();
  toast('⚙️ Graphics: '+gfxMode.toUpperCase()+(aaNow!==gfxAntialias()?'. Press F5 for the full effect':''),2500);
}
function gfxFancy(){ return gfxEngine.isFancy(); }
function gfxResize(){ gfxEngine.resize(); }
function gfxSunShadow(){ gfxEngine.syncShadows({ Lt, SKYW }); }
function gfxRender(s,c){
  const isSky = s===scene && !!(BT||SOUL||CR||(typeof BQ!=='undefined'&&BQ.sky));
  // Feed subtle chase danger level into horror post-FX vignette/chromatic aberration
  let danger = 0;
  if (S.running && !S.dead && !isSky && s === scene) {
    for (const ch of Object.values(chars)) {
      if (ch.mode === 'chase') {
        const d = Math.hypot(ch.x - P.x, ch.z - P.z);
        danger = Math.max(danger, Math.max(0, 1 - d / 12));
      }
    }
  }
  gfxEngine.dangerLevel = gfxEngine.dangerLevel * 0.9 + danger * 0.1;
  gfxEngine.render(s, c, {
    mainScene: scene,
    playScene: typeof playScene !== 'undefined' ? playScene : null,
    lightManager,
    Lt,
    SKYW,
    isSky,
  });
}
function gfxMonitor(){
  gfxEngine.monitor(!!(S.running||lobbyActive||caveActive), (dir) => {
    gfxLevel = gfxEngine.autoLevel;
    applyGraphics();
    toast(dir === 'down' ? '⚙️ Lowered graphics for smoother play' : '✨ Raised graphics quality', 2000);
  });
}

// ═══════════ EXPANSION WING: ARCADE, PARTY ROOM, BALL PIT ═══════════
let arcadeScreens=[],arcadeCabs=[];
const ARCADE_BROKEN=["🕹️ OUT OF ORDER. Someone spilled soda in it.","🕹️ Just static... wait, was that a face?","🕹️ INSERT COIN... it ate your coin.","🕹️ The joystick is stuck. Sticky pizza fingers.","🕹️ GAME OVER. You didn't even get to play.","🕹️ It's unplugged. The plug is chewed. By what?"];
function buildExtraRooms(){
  // ── Arcade room (x 2-14, z 18-28): broken cabinets with flickering static ──
  const staticTex=()=>canvasTex(64,48,(g,W,H)=>{for(let y=0;y<H;y+=2)for(let x=0;x<W;x+=2){const v=Math.random()*200|0;g.fillStyle=`rgb(${v},${v},${v})`;g.fillRect(x,y,2,2);}});
  const games=['KEEVY KART','POOPY PINBALL','BALLOON POP','LILY\'S SEAS','GOLDEN GRAB','PIZZA PANIC'];
  const cabCols=[0x5522aa,0x1f7a8c,0xaa2255,0x2a8a3a,0xaa7a10,0x335599];
  const spots=[[4,18.8,0],[7,18.8,0],[10,18.8,0],[4,27.2,Math.PI],[7,27.2,Math.PI],[10,27.2,Math.PI]];
  spots.forEach(([x,z,ry],i)=>{
    const cab=new THREE.Group();cab.position.set(x,0,z);cab.rotation.y=ry;scene.add(cab);
    mesh(G.box(1.1,1.9,.8),M(cabCols[i],{roughness:.5,metalness:.3}),0,.95,0,cab);
    [-1,1].forEach(s=>mesh(G.box(.04,1.9,.82),E(i%2?0xff44cc:0x22ffee,1),s*.56,.95,0,cab));
    const marquee=textPlane(1,.24,games[i],{bg:'#110022',color:'#ffd700',size:34,glow:true});marquee.position.set(0,1.93,.41);cab.add(marquee);
    const scrMat=new THREE.MeshBasicMaterial({map:staticTex(),color:0x99aa99});
    const scr=mesh(new THREE.PlaneGeometry(.8,.56),scrMat,0,1.36,.405,cab);scr.rotation.x=-.12;
    arcadeScreens.push(scrMat);
    const sign=textPlane(.62,.2,'OUT OF ORDER',{bg:'#ffd400',color:'#111',size:30});sign.position.set(.05,1.3,.42);sign.rotation.z=(i%2?-.12:.1);cab.add(sign);
    mesh(G.box(.95,.1,.4),M(0x151515),0,1.0,.52,cab).rotation.x=-.25;
    mesh(G.sph(.045,10),E(0xff2244,.6),-.22,1.16,.55,cab);
    arcadeCabs.push({x:x,z:z+(ry?-.9:.9)});
  });
  // one cabinet knocked over on its side
  const fallen=new THREE.Group();fallen.position.set(8.5,.42,23.5);fallen.rotation.set(0,.6,Math.PI/2);scene.add(fallen);
  mesh(G.box(1.1,1.9,.8),M(0x772222,{roughness:.6}),0,0,0,fallen);
  const fScr=new THREE.MeshBasicMaterial({map:staticTex(),color:0x557755});arcadeScreens.push(fScr);
  mesh(new THREE.PlaneGeometry(.8,.56),fScr,0,.4,.41,fallen);
  arcadeCabs.push({x:8.5,z:23.5});
  const sign=textPlane(4,.7,'★ ARCADE ★',{bg:'#12002a',color:'#ff44cc',border:'#22ffee',glow:true});sign.position.set(2.15,2.25,23);sign.rotation.y=Math.PI/2;scene.add(sign);
  Lt.arcade=new THREE.PointLight(0xaa55ff,.9,13,1.4);Lt.arcade.position.set(8,2.6,23);scene.add(Lt.arcade);

  // ── Party room (x 36-48, z 22-34): long table, cake, hats, balloons ──
  mesh(G.box(8,.1,1.6),M(0xffffff,{roughness:.8}),42,.8,29,scene);
  [[38.4,28.4],[45.6,28.4],[38.4,29.6],[45.6,29.6]].forEach(([x,z])=>mesh(G.box(.1,.8,.1),M(0x5a3a20),x,.4,z,scene));
  const hatCols=[0xff3355,0x33cc66,0x3388ff,0xffcc00,0xaa44ff,0xff8833];
  for(let i=0;i<10;i++){const x=38.8+i*.75,z=i%2?28.5:29.5;mesh(G.cone(.12,.3,10),M(hatCols[i%6]),x,1.0,z,scene);mesh(G.sph(.04,6),M(0xffffff),x,1.16,z,scene);}
  mesh(G.cyl(.4,.42,.3,20),M(0xffe0f0),42,1.0,29,scene);mesh(G.cyl(.42,.42,.04,20),M(0xff66aa),42,1.16,29,scene);
  for(let i=0;i<5;i++){const a=i/5*Math.PI*2;mesh(G.cyl(.015,.015,.14,6),M(0xffffff),42+Math.cos(a)*.22,1.25,29+Math.sin(a)*.22,scene);mesh(G.sph(.025,6),E(0xffaa22,2.5),42+Math.cos(a)*.22,1.34,29+Math.sin(a)*.22,scene);}
  [[37.4,23.4],[46.6,23.4],[46.6,33]].forEach(([bx,bz],k)=>{
    for(let i=0;i<5;i++){const x=bx+(Math.random()-.5)*.8,z=bz+(Math.random()-.5)*.8,y=1.9+Math.random()*.5;
      mesh(G.sph(.26,12),M(hatCols[(i+k)%6],{roughness:.3,metalness:.1}),x,y,z,scene).scale.set(1,1.15,1);
      const pts=new Float32Array([x,y-.3,z,bx,.1,bz]);const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(pts,3));
      scene.add(new THREE.Line(sg,new THREE.LineBasicMaterial({color:0xcccccc})));}
  });
  const banner=textPlane(6,.8,'🎉 HAPPY BIRTHDAY! 🎉',{bg:'#ff3388',color:'#fff',border:'#ffd700'});banner.position.set(42,2.3,22.15);scene.add(banner);
  Lt.party=new THREE.PointLight(0xffaacc,.9,13,1.4);Lt.party.position.set(42,2.6,28);scene.add(Lt.party);

  // ── Ball pit (x 2-14, z 30-40) ──
  const rim=M(0x2255cc,{roughness:.5});
  [[8,31.6,8.4,.3],[8,38.4,8.4,.3],[3.95,35,.3,7.1],[12.05,35,.3,7.1]].forEach(([x,z,w,d])=>mesh(G.box(w,.55,d),rim,x,.28,z,scene));
  const ballCols=[0xff3355,0xffcc00,0x33cc66,0x3388ff,0xaa44ff,0xff8833];
  const balls=new THREE.InstancedMesh(new THREE.SphereGeometry(.14,10,8),new THREE.MeshStandardMaterial({roughness:.35}),420);
  const mtx=new THREE.Matrix4(),col=new THREE.Color();
  for(let i=0;i<420;i++){
    mtx.makeTranslation(4.3+Math.random()*7.4,.12+Math.random()*.32,32+Math.random()*6);balls.setMatrixAt(i,mtx);
    balls.setColorAt(i,col.setHex(ballCols[i%6]));
  }
  scene.add(balls);
  const bsign=textPlane(3.4,.7,'🔴 BALL PIT 🟡',{bg:'#0a2a66',color:'#ffd700',border:'#ff3355'});bsign.position.set(8,2.3,39.85);bsign.rotation.y=Math.PI;scene.add(bsign);
  Lt.ballpit=new THREE.PointLight(0xffeecc,.8,12,1.4);Lt.ballpit.position.set(8,2.6,35);scene.add(Lt.ballpit);
}
function extraRoomLights(po){
  moreRoomLights(po);
  if(!Lt.arcade)return;
  Lt.arcade.intensity=po?0:.75+Math.random()*.25;
  Lt.party.intensity=po?0:.9;Lt.ballpit.intensity=po?0:.8;
}
function extraRoomsTick(){
  if(buildNewWings.spin)buildNewWings.spin.forEach(f=>f());
  for(const m of arcadeScreens){m.map.offset.set(Math.random(),Math.random());m.color.setScalar(.35+Math.random()*.45);}
}
// Pressing E near a cabinet: it's broken, of course
function arcadeTry(){
  for(const c of arcadeCabs)if(Math.hypot(P.x-c.x,P.z-c.z)<1.8){
    toast(ARCADE_BROKEN[Math.random()*ARCADE_BROKEN.length|0],2500);
    beep(90,.35,'sawtooth',.25,60);setTimeout(()=>beep(140,.1,'square',.12),150);
    return true;
  }
  return false;
}

// ═══════════ SECOND EXPANSION: PRIZES, LASER TAG, MAINTENANCE, BASEMENT, SECRETS ═══════════
let wallMesh=null;const wallIndex={};
// Secret walls: the face the player can see (x/z of the face, which way it faces) and the room behind it
const SECRETS=[
  {id:'backstage',name:'Backstage',      c:16,r:1, fx:32,  fz:3,   ry:-Math.PI/2},
  {id:'freezer',  name:'The Freezer',    c:24,r:8, fx:48,  fz:17,  ry:-Math.PI/2},
  {id:'lab',      name:'Keevy\'s Secret Lab',c:19,r:25,fx:38,fz:51, ry:-Math.PI/2},
  {id:'vault',    name:'The Treasure Vault',c:29,r:25,fx:59,fz:50, ry:Math.PI},
  {id:'throne',   name:'Leetrap\'s Throne Room',c:25,r:25,fx:51,fz:50, ry:Math.PI},
];
const SECRET_REWARD=25;
let secretsFound=new Set();try{secretsFound=new Set(JSON.parse(localStorage.getItem('keevys_secrets')||'[]'));}catch(e){}
let stairCooldown=0,basementVisited=false;
function buildMoreRooms(){
  const hatCols=[0xff3355,0x33cc66,0x3388ff,0xffcc00,0xaa44ff,0xff8833];
  // ── Prize Corner (x 50-62, z 22-30) ──
  mesh(G.box(1,1,4),M(0x7a1a3a,{roughness:.5}),60.8,.5,24.8,scene);
  mesh(G.box(1.1,.06,4.1),M(0xffcc33,{metalness:.6,roughness:.3}),60.8,1.02,24.8,scene);
  for(let row=0;row<3;row++){
    mesh(G.box(9,.06,.5),M(0x5a3a20),56,.9+row*.65,22.4,scene);
    for(let i=0;i<9;i++){const x=52+i,y=1.05+row*.65;
      if((i+row)%3===0){mesh(G.sph(.18,10),M(0x8b5a2b),x,y+.08,22.45,scene);[-1,1].forEach(s=>mesh(G.sph(.07,8),M(0x8b5a2b),x+s*.12,y+.24,22.45,scene));}
      else if((i+row)%3===1)mesh(G.box(.28,.28,.28),M(hatCols[(i+row)%6]),x,y+.14,22.45,scene);
      else mesh(G.sph(.15,10),M(hatCols[(i*2+row)%6],{roughness:.3}),x,y+.15,22.45,scene);}
  }
  const ticket=new THREE.Group();ticket.position.set(61.2,0,28.6);scene.add(ticket);
  mesh(G.box(.8,1.6,.6),M(0xdd2244),0,.8,0,ticket);mesh(G.box(.5,.3,.02),E(0xffdd33,1.2),-.41,1.2,0,ticket).rotation.y=-Math.PI/2;
  const ps=textPlane(4,.7,'🎟️ PRIZE CORNER 🎟️',{bg:'#3a0a22',color:'#ffd700',border:'#ff66aa',glow:true});ps.position.set(56,2.5,22.1);scene.add(ps);
  Lt.prize=new THREE.PointLight(0xffd9a0,.8,12,1.4);Lt.prize.position.set(56,2.6,26);scene.add(Lt.prize);

  // ── Laser tag arena (x 50-68, z 32-50): neon pillars and targets ──
  [[27,18],[31,18],[29,21],[27,23],[31,23]].forEach(([c,r],i)=>{
    const x=cc(c),z=cc(r),col=[0x22ffee,0xff44cc,0x44ff66][i%3];
    [[0,-1.01,0],[0,1.01,0],[-1.01,0,Math.PI/2],[1.01,0,Math.PI/2]].forEach(([dx,dz,ry])=>{const s=mesh(G.box(1.6,.08,.04),E(col,1.6),x+dx,1.4,z+dz,scene);s.rotation.y=ry;});
  });
  for(let i=0;i<6;i++){const tgt=mesh(G.cyl(.35,.35,.04,20),E(i%2?0xff3355:0x22ffee,1.4),66+1.95,1.6,34+i*2.6,scene);tgt.rotation.z=Math.PI/2;}
  const lt=textPlane(5,.8,'⚡ LASER TAG ⚡',{bg:'#05001a',color:'#44ff66',border:'#22ffee',glow:true});lt.position.set(59,2.5,32.1);scene.add(lt);
  const ltFloor=mesh(new THREE.PlaneGeometry(18,18),M(0x15102a,{roughness:.9}),59,.01,41,scene);ltFloor.rotation.x=-Math.PI/2;

  // ── Maintenance hall (x 2-16, z 42-54): pipes, a mop and a fuse box ──
  [44.6,45.2].forEach((z,i)=>mesh(G.cyl(.09,.09,14,8),M(i?0x8a6a3a:0x666e76,{metalness:.6,roughness:.4}),9,2.6-i*.25,z,scene).rotation.z=Math.PI/2);
  mesh(G.cyl(.25,.22,.4,14),M(0xffcc00),3,.2,52.8,scene);mesh(G.cyl(.02,.02,1.4,6),M(0x8a6a3a),3.1,.9,52.7,scene).rotation.z=.15;
  const fuse=mesh(G.box(.8,1,.15),M(0x556066,{metalness:.5}),15.9,1.5,48,scene);fuse.rotation.y=Math.PI/2;
  const staff=textPlane(2.6,.5,'STAFF ONLY',{bg:'#222',color:'#ffcc00',border:'#ffcc00'});staff.position.set(9,2.3,42.1);scene.add(staff);

  // ── Basement (x 20-38, z 46-60): boiler, crates, spare parts, flickering bulb ──
  const bFloor=mesh(new THREE.PlaneGeometry(18,14),M(0x3a3a3e,{roughness:1}),29,.01,53,scene);bFloor.rotation.x=-Math.PI/2;
  const boiler=new THREE.Group();boiler.position.set(35,0,57);scene.add(boiler);
  mesh(G.cyl(1,1,2.4,20),M(0x5a4a3a,{metalness:.6,roughness:.5}),0,1.2,0,boiler);
  mesh(G.cyl(.25,.25,.1,12),E(0xff5500,2),0,.6,1.01,boiler).rotation.x=Math.PI/2;
  mesh(G.cyl(.12,.12,1.2,8),M(0x666e76,{metalness:.6}),0,2.8,0,boiler);
  [[24,58,1.1],[25.4,58.5,.8],[24.4,56.8,.9],[33,48.5,1],[34.3,48.4,.7]].forEach(([x,z,s])=>mesh(G.box(s,s,s),M(0x7a5a32,{roughness:.9}),x,s/2,z,scene));
  // a shelf of spare animatronic heads with glowing eyes
  mesh(G.box(4,.08,.6),M(0x3a2a1a),29,1.4,59.6,scene);
  [[27.6,0x8b5a2b],[29,0xb8c0c8],[30.4,0x2288ff]].forEach(([x,col])=>{
    mesh(G.sph(.32,14),M(col,{roughness:.6}),x,1.76,59.5,scene);
    [-1,1].forEach(s=>mesh(G.sph(.05,8),E(0xff2200,2.5),x+s*.11,1.82,59.2,scene));
  });
  const bsign=textPlane(3,.5,'B A S E M E N T',{bg:'#111',color:'#aa2222'});bsign.position.set(29,2.5,46.1);scene.add(bsign);
  const scrawl=textPlane(2.4,.6,"DON'T LET\nTHEM SEE YOU",{bg:'#3a3a3e',color:'#661111',size:26});scrawl.position.set(37.9,1.6,53);scrawl.rotation.y=-Math.PI/2;scene.add(scrawl);
  Lt.basement=new THREE.PointLight(0xffaa66,.7,12,1.5);Lt.basement.position.set(29,2.6,52);scene.add(Lt.basement);
  mesh(G.sph(.1,10),E(0xffcc88,2),29,2.85,52,scene);hangCord(29,2.85,52);

  // ── Stairs: office stairwell going down, and the basement stairs going back up ──
  const concrete=M(0x6a6a72,{roughness:1});
  for(let i=0;i<6;i++){const top=-(i+.5)*.4;mesh(G.box(1.95,.4,.34),concrete,21,top-.2,36.17+i*.333,scene);}
  mesh(G.box(.1,2.7,2),concrete,20.05,-1.35,37,scene);mesh(G.box(.1,2.7,2),concrete,21.95,-1.35,37,scene);mesh(G.box(2,2.7,.1),concrete,21,-1.35,37.95,scene);
  mesh(G.box(2,.1,2),concrete,21,-2.7,37,scene);
  mesh(G.box(.06,.9,1.7),M(0xffcc33,{metalness:.7,roughness:.3}),22,.45,37.1,scene);
  const down=textPlane(1.6,.4,'⬇ BASEMENT',{bg:'#111',color:'#ffcc33',size:44});down.position.set(20.06,2.2,37);down.rotation.y=Math.PI/2;scene.add(down);
  for(let i=0;i<6;i++){const top=(i+1)*.4;mesh(G.box(1.95,top,.34),concrete,23,top/2,47.83-i*.333,scene);}
  const up=textPlane(1.4,.4,'⬆ OFFICE',{bg:'#111',color:'#ffcc33',size:44});up.position.set(23,2.75,46.06);scene.add(up);

  // ── The office EXIT door (locked until 6 AM) ──
  mesh(G.box(1.5,2.4,.12),M(0x4a1010,{roughness:.6,metalness:.2}),25,1.2,37.94,scene);
  mesh(G.box(1.2,.08,.08),M(0xc0c8d0,{metalness:.9,roughness:.2}),25,1.1,37.83,scene);
  const exit=textPlane(1,.32,'EXIT',{bg:'#063',color:'#9f9',size:110,glow:true});exit.position.set(25,2.62,37.86);exit.rotation.y=Math.PI;scene.add(exit);

  // ── Secret rooms ──
  // backstage: costume rack, an empty Keevy suit and a creepy mirror
  mesh(G.box(2,.06,.06),M(0x888888,{metalness:.8}),37,1.8,2.3,scene);
  [35.4,36.6,37.8].forEach((x,i)=>mesh(G.box(.5,1,.15),M(hatCols[i]),x,1.25,2.3,scene));
  const suit=buildAnimatronic('keevy');suit.scale.setScalar(.75);suit.position.set(38.9,0,3.2);suit.rotation.y=-Math.PI/2-.4;scene.add(suit);suit.userData.eyeMat.emissiveIntensity=0;
  mesh(G.box(.06,1.8,.9),M(0xccd6e0,{metalness:1,roughness:.05}),39.9,1.1,3,scene);
  const dne=textPlane(2,.45,'DO NOT ENTER',{bg:'#300',color:'#f44',size:40});dne.position.set(37,2.4,2.06);scene.add(dne);
  // the freezer: ice blocks and Golden Keevy frozen solid
  const ice=new THREE.MeshStandardMaterial({color:0xaee8ff,transparent:true,opacity:.45,roughness:.1,metalness:.1,emissive:0x113344});
  [[51,15],[51.2,18.6],[56.5,15]].forEach(([x,z])=>mesh(G.box(1,1,1),ice,x,.5,z,scene));
  const frozen=buildAnimatronic('golden');frozen.scale.setScalar(.75);frozen.position.set(55,0,17.5);frozen.rotation.y=-1.2;scene.add(frozen);
  mesh(G.box(1.8,2.6,1.6),ice,55,1.3,17.5,scene);
  // the lab: glowing tubes and a blueprint
  [[41,47.5],[43,47.5],[41,54.5],[43,54.5]].forEach(([x,z])=>{
    mesh(G.cyl(.35,.35,2.2,16),new THREE.MeshStandardMaterial({color:0x66ff99,transparent:true,opacity:.35,emissive:0x22aa55,emissiveIntensity:1.2}),x,1.1,z,scene);
    mesh(G.cyl(.4,.4,.15,16),M(0x333333,{metalness:.8}),x,.08,z,scene);
  });
  const bp=new THREE.Mesh(new THREE.PlaneGeometry(2.4,1.6),new THREE.MeshBasicMaterial({map:canvasTex(256,170,(g,W,H)=>{
    g.fillStyle='#0b3a8a';g.fillRect(0,0,W,H);g.strokeStyle='#cfe3ff';g.lineWidth=2;
    g.strokeRect(8,8,W-16,H-16);g.beginPath();g.arc(W/2,H*.38,28,0,Math.PI*2);g.stroke();g.strokeRect(W/2-22,H*.55,44,52);
    [[-12,-4],[12,-4]].forEach(([dx,dy])=>{g.beginPath();g.arc(W/2+dx,H*.38+dy,5,0,Math.PI*2);g.stroke();});
    g.fillStyle='#cfe3ff';g.font='bold 18px Courier New';g.textAlign='center';g.fillText('KEEVY 2.0',W/2,24);
  })}));
  bp.position.set(44.9,1.6,51);bp.rotation.y=-Math.PI/2;scene.add(bp);
  // the vault: piles of gold and a treasure chest
  const gold=M(0xffcc33,{metalness:.9,roughness:.25,emissive:0x332200});
  [[56,54.5],[60,55.5],[62,53]].forEach(([x,z])=>{for(let k=0;k<5;k++)mesh(G.cyl(.5-k*.09,.5-k*.09,.12,18),gold,x,.06+k*.12,z,scene);});
  const chest=new THREE.Group();chest.position.set(59,0,53);scene.add(chest);
  mesh(G.box(1.2,.7,.8),M(0x6b3a1a),0,.35,0,chest);mesh(G.box(1.25,.12,.85),gold,0,.72,0,chest);mesh(G.box(.15,.2,.05),gold,0,.5,-.42,chest);
  const vs=textPlane(3,.5,"👑 KEEVE'S VAULT 👑",{bg:'#2a1a00',color:'#ffd700',size:40});vs.position.set(56,2.4,52.06);scene.add(vs);
  // a button on the wall of every secret room: red for Leetrap's throne room, blue for all the others
  for(const s of SECRETS){
    const red=s.id==='throne',col=red?0xff2233:0x2a7bff;
    const btn=new THREE.Group();btn.position.set(s.fx+(s.ry===Math.PI?0:-.01),1.3,s.fz+(s.ry===Math.PI?-.01:0));btn.rotation.y=s.ry;scene.add(btn);
    mesh(G.box(.34,.34,.04),M(0x2a2c30,{metalness:.7,roughness:.4}),0,0,.02,btn);
    const cap=mesh(G.cyl(.1,.11,.07,20),new THREE.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:.9,roughness:.3}),0,0,.07,btn);cap.rotation.x=Math.PI/2;
    btn.userData.cap=cap;s.clue=btn;s.color=red?'red':'blue';
  }
}
function moreRoomLights(po){
  if(!Lt.prize)return;
  Lt.prize.intensity=po?0:.8;
  Lt.basement.intensity=po?0:(Math.random()<.06?.1:.7);
}
// Is the player near this point and looking roughly at it?
function nearAndFacing(x,z,dist){
  const dx=x-P.x,dz=z-P.z,d=Math.hypot(dx,dz);
  if(d>dist)return false;
  return d<.6||(-Math.sin(P.yaw)*dx-Math.cos(P.yaw)*dz)/d>.5;
}
function secretAt(){for(const s of SECRETS)if(grid[s.r][s.c]===6&&nearAndFacing(s.fx,s.fz,2))return s;return null;}
// Slide a secret wall away (and hide its button). In co-op this happens for everyone.
function openSecretWall(s){
  if(!s||grid[s.r][s.c]!==6)return false;
  grid[s.r][s.c]=0;
  const i=wallIndex[s.r*GW+s.c];
  if(wallMesh&&i!==undefined){wallMesh.setMatrixAt(i,new THREE.Matrix4().makeScale(0,0,0));wallMesh.instanceMatrix.needsUpdate=true;}
  if(s.clue)s.clue.visible=false;
  return true;
}
function secretTry(){
  const s=secretAt();if(!s)return false;
  openSecretWall(s);
  if(coopClient())coopToHost({type:'WORLD_ACT',a:'secret',id:s.id}); // open it for the whole team
  beep(70,.6,'sawtooth',.25,40);setTimeout(()=>[523,659,784,1047].forEach((f,k)=>setTimeout(()=>beep(f,.12,'triangle',.25),k*90)),400);
  if(!secretsFound.has(s.id)){
    secretsFound.add(s.id);try{localStorage.setItem('keevys_secrets',JSON.stringify([...secretsFound]));}catch(e){}
    shopGiveTokens(SECRET_REWARD);
    toast(`🔍 SECRET ROOM FOUND: ${s.name}! +${SECRET_REWARD} Faz-Tokens (${secretsFound.size}/${SECRETS.length} found)`,4500);
  } else toast(`🔍 The wall slides open: ${s.name}`,2500);
  return true;
}
function exitTry(){
  if(!nearAndFacing(25,37.9,2.2))return false;
  toast('🚪 The EXIT is locked tight. Nobody leaves before 6 AM...',2800);
  [0,120,240].forEach(t=>setTimeout(()=>beep(110,.08,'square',.3,80),t));
  return true;
}
// Walking down the office stairs or up the basement stairs moves you between floors
function stairsTick(dt){
  if(stairCooldown>0){stairCooldown-=dt;return;}
  const c=cellOf(P.x),r=cellOf(P.z);
  if(isStairDown(c,r)&&P.z>37.45)stairsGo(23,49.2,Math.PI,"⬇ You crept down into the BASEMENT... it's cold down here.");
  else if(c===11&&r===23&&P.z<46.7)stairsGo(21,35.2,0,'⬆ Back up in the security office.');
}
function stairsGo(x,z,yaw,msg){
  const f=document.getElementById('stairs-fade');f.style.transition='none';f.style.opacity=1;
  P.x=x;P.z=z;P.yaw=yaw;P.ey=(S.mounted?2.35+flyH:1.6)+floorH(x,z);stairCooldown=1;
  [0,180,360,540].forEach(t=>setTimeout(()=>beep(140,.06,'triangle',.15),t));
  setTimeout(()=>{f.style.transition='opacity .6s';f.style.opacity=0;},120);
  if(msg&&(!basementVisited||msg.startsWith('⬆')))toast(msg,2800);
  basementVisited=true;
}
function moreRoomsHint(){
  if(S.camUp||S.downed)return;
  const h=document.getElementById('hint');
  const sa=secretAt();
  if(sa){h.className='';h.textContent=`[E] Press the ${sa.color||'blue'} button`;}
  else if(nearAndFacing(25,37.9,2.2)){h.className='';h.textContent='[E] EXIT';}
  else if(nearAndFacing((GW-1)*C,40,2.6)){h.className='';h.textContent='[E] Front gate';}
  else if(S.boss&&S.boss.stage==='done'&&!S.cutscene&&nearAndFacing(BOSS_BTN.x,BOSS_BTN.z,2.4)){h.className='';h.textContent='[E] The Boss is gone... press the strange red button?';}
  else if(S.boss&&BQ.boss&&BQ.boss.visible&&!S.cutscene&&nearAndFacing(BOSS.x,BOSS.z,3.6)){h.className='';h.textContent=S.boss.stage==='new'?'[E] Talk to the Boss':S.boss.found>=3&&S.boss.stage==='quest'?'[E] Give the Boss his tapes':'[E] Talk to the Boss';}
  else if(S.milmil&&!S.milmil.done&&S.milmil.popT<0&&!playedBySomeone('milmil')&&nearAndFacing(S.milmil.x,S.milmil.z,2.1)){h.className='';h.textContent=`[E] Crank the box... (${S.milmil.cranks}/${MILMIL_CRANKS})`;}
}

// ═══════════ OUTSIDE: parking lot, back lot and the property fence ═══════════
let skyMesh=null,lotSign=null,wasOutside=false,cricketT=0;
function outsideGround(x0,z0,x1,z1,tex,emis){
  const w=x1-x0,d=z1-z0,g=new THREE.PlaneGeometry(w,d);
  const m=mesh(g,M(0xffffff,{map:tex,emissiveMap:tex,emissive:emis||0x222a3a,roughness:.95,metalness:0}),(x0+x1)/2,0,(z0+z1)/2,scene);
  m.rotation.x=-Math.PI/2;return m;
}
function grassTex(rx,ry){return canvasTex(128,128,(g,W,H)=>{g.fillStyle='#0f1d10';g.fillRect(0,0,W,H);for(let i=0;i<900;i++){g.fillStyle=`rgba(${20+Math.random()*30|0},${45+Math.random()*50|0},${20+Math.random()*25|0},.8)`;g.fillRect(Math.random()*W,Math.random()*H,1,2+Math.random()*3);}},rx,ry);}
function buildCar(x,z,ry,color){
  const car=new THREE.Group();car.position.set(x,0,z);car.rotation.y=ry;scene.add(car);
  const paint=M(color,{metalness:.5,roughness:.4}),glass=M(0x0a0f18,{metalness:.8,roughness:.15}),tire=M(0x111111,{roughness:.9});
  mesh(G.box(1.9,.7,4.2),paint,0,.6,0,car);mesh(G.box(1.7,.62,2.2),glass,0,1.25,.2,car);mesh(G.box(1.72,.06,2.1),paint,0,1.58,.2,car);
  [[-1,-1],[-1,1],[1,-1],[1,1]].forEach(([sx,sz])=>mesh(G.cyl(.36,.36,.3,12),tire,sx*.92,.36,sz*1.35,car).rotation.z=Math.PI/2);
  [-1,1].forEach(s=>mesh(G.box(.3,.14,.04),M(0x332200,{emissive:0x110800}),s*.6,.68,-2.11,car));
  return car;
}
function buildOutside(){
  // ── Ground: the asphalt lot east of the building, grass out back, dark fields past the fence ──
  const asphalt=canvasTex(256,1024,(g,W,H)=>{
    g.fillStyle='#17181b';g.fillRect(0,0,W,H);
    for(let i=0;i<4000;i++){const v=20+Math.random()*28|0;g.fillStyle=`rgb(${v},${v},${v+3})`;g.fillRect(Math.random()*W,Math.random()*H,2,2);}
    for(let i=0;i<14;i++){g.strokeStyle='rgba(5,5,6,.9)';g.lineWidth=1.5;g.beginPath();let x=Math.random()*W,y=Math.random()*H;g.moveTo(x,y);for(let k=0;k<6;k++){x+=(Math.random()-.5)*40;y+=Math.random()*30;g.lineTo(x,y);}g.stroke();}
    const px=W/24,pz=H/(GH*C); // pixels per meter (the lot is 24 m wide and runs the whole length of the property)
    g.fillStyle='#c9c4a8';
    for(let z=4;z<=GH*C-3;z+=3)g.fillRect(16*px,z*pz,6*px,3);            // parking stalls along the fence
    for(let z=14;z<=GH*C-3;z+=3)g.fillRect(1.5*px,z*pz,5*px,3);          // stalls along the building
    g.fillStyle='#d8b23a';for(let z=2;z<GH*C-2;z+=4)g.fillRect(11.5*px,z*pz,4,2*pz); // dashed center line
    g.fillStyle='#b8322a';g.fillRect(.4*px,2*pz,3,10*pz);              // red fire lane by the front doors
  });
  outsideGround(BW*C,0,GW*C,GH*C,asphalt,0x1c2333);
  outsideGround(0,BH*C,BW*C,GH*C,grassTex(14,4),0x18241a);
  const fieldEmis=0x0c120e;
  outsideGround(GW*C,-100,200,200,grassTex(40,60),fieldEmis);
  outsideGround(-100,GH*C,GW*C,200,grassTex(60,24),fieldEmis);
  outsideGround(BW*C,-100,GW*C,0,grassTex(5,20),fieldEmis);
  outsideGround(-100,BH*C,0,GH*C,grassTex(20,4),fieldEmis);
  // a cracked path from the staff exit
  const path=mesh(new THREE.PlaneGeometry(2,8),M(0x2a2a2c,{roughness:1}),9,.01,66+OZ,scene);path.rotation.x=-Math.PI/2;

  // ── Night sky with stars and a moon (always drawn around whichever camera is looking) ──
  const skyTex=canvasTex(2048,1024,(g,W,H)=>{
    const gr=g.createLinearGradient(0,0,0,H/2);gr.addColorStop(0,'#02030a');gr.addColorStop(1,'#101a33');
    g.fillStyle=gr;g.fillRect(0,0,W,H/2);g.fillStyle='#101a33';g.fillRect(0,H/2,W,H/2);
    for(let i=0;i<1400;i++){const y=Math.random()*H*.48,a=.35+Math.random()*.65;g.fillStyle=`rgba(255,${235+Math.random()*20|0},${200+Math.random()*55|0},${a})`;const s=Math.random()<.06?2:1;g.fillRect(Math.random()*W,y,s,s);}
    const mx=W*.62,my=H*.2,mg=g.createRadialGradient(mx,my,10,mx,my,90);mg.addColorStop(0,'rgba(255,245,210,.5)');mg.addColorStop(1,'rgba(255,245,210,0)');
    g.fillStyle=mg;g.fillRect(mx-90,my-90,180,180);
    g.fillStyle='#fff6d8';g.beginPath();g.arc(mx,my,22,0,Math.PI*2);g.fill();
    g.fillStyle='rgba(180,170,140,.5)';[[-7,-5,5],[6,4,4],[2,-9,3]].forEach(([dx,dy,r])=>{g.beginPath();g.arc(mx+dx,my+dy,r,0,Math.PI*2);g.fill();});
  });
  skyTex.wrapS=skyTex.wrapT=THREE.ClampToEdgeWrapping;
  skyMesh=new THREE.Mesh(new THREE.SphereGeometry(60,32,16),new THREE.MeshBasicMaterial({map:skyTex,side:THREE.BackSide,fog:false,depthWrite:false}));
  skyMesh.renderOrder=-1;skyMesh.frustumCulled=false;
  skyMesh.onBeforeRender=(r,s,cam)=>{skyMesh.position.copy(cam.getWorldPosition(skyMesh.userData.v||(skyMesh.userData.v=new THREE.Vector3())));skyMesh.updateMatrixWorld();};
  scene.add(skyMesh);

  // ── Property fence: chain-link with barbed wire on top ──
  const chain=canvasTex(64,64,(g,W,H)=>{g.clearRect(0,0,W,H);g.strokeStyle='#9aa0a6';g.lineWidth=3;g.beginPath();g.moveTo(0,0);g.lineTo(W,H);g.moveTo(W,0);g.lineTo(0,H);g.stroke();});
  const chainMat=new THREE.MeshStandardMaterial({map:chain,alphaTest:.4,transparent:false,side:THREE.DoubleSide,metalness:.6,roughness:.5});
  const steel=M(0x8a9096,{metalness:.8,roughness:.35});
  const FH=3.2,posts=[];
  const fence=(x0,z0,x1,z1)=>{
    const L=Math.hypot(x1-x0,z1-z0),g=new THREE.PlaneGeometry(L,FH),uv=g.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*L/1.2,uv.getY(i)*FH/1.2);
    const m=mesh(g,chainMat,(x0+x1)/2,FH/2,(z0+z1)/2,scene);m.rotation.y=-Math.atan2(z1-z0,x1-x0);
    const rail=mesh(G.cyl(.04,.04,L,6),steel,(x0+x1)/2,FH,(z0+z1)/2,scene);rail.rotation.set(0,m.rotation.y,Math.PI/2);
    [FH+.18,FH+.34].forEach(y=>{const w=mesh(G.cyl(.012,.012,L,4),M(0x55595e,{metalness:.8}),(x0+x1)/2,y,(z0+z1)/2,scene);w.rotation.set(0,m.rotation.y,Math.PI/2);});
    const n=Math.ceil(L/3);for(let i=0;i<=n;i++)posts.push([x0+(x1-x0)*i/n,z0+(z1-z0)*i/n]);
  };
  const FX=(GW-1)*C,FZ=(GH-1)*C; // inner faces of the fence cells
  fence(BW*C,C,FX,C);fence(FX,C,FX,38);fence(FX,42,FX,FZ);fence(C,FZ,FX,FZ);fence(C,BH*C,C,FZ);
  const pm=new THREE.InstancedMesh(G.cyl(.06,.06,FH+.5,8),steel,posts.length),pmx=new THREE.Matrix4();
  posts.forEach(([x,z],i)=>{pmx.makeTranslation(x,(FH+.5)/2,z);pm.setMatrixAt(i,pmx);});scene.add(pm);
  // the locked front gate
  [38.1,41.9].forEach(z=>mesh(G.box(.14,FH+.6,.14),steel,FX,(FH+.6)/2,z,scene));
  // two gate halves hinged on the posts, so they can swing open when you escape
  gateHalves=[[38.1,1],[41.9,-1]].map(([hz,s])=>{
    const h=new THREE.Group();h.position.set(FX,0,hz);scene.add(h);h.userData.s=s;
    const gp=mesh(new THREE.PlaneGeometry(1.9,FH-.2),chainMat,0,FH/2,s*.95,h);gp.rotation.y=Math.PI/2;
    mesh(G.box(.06,.06,1.9),steel,0,FH-.1,s*.95,h);mesh(G.box(.06,.06,1.9),steel,0,.15,s*.95,h);
    return h;
  });
  // six padlocks, one for each key
  const chainLink=M(0xb0b4b8,{metalness:.9,roughness:.3});
  gateChain=new THREE.Group();scene.add(gateChain);
  for(let i=0;i<10;i++)mesh(G.box(.05,.12,.05),chainLink,FX-.08,.7+i*.1,40+(i%2?.05:-.05),gateChain).rotation.x=i%2?.6:-.6;
  gateLocks=[];
  for(let i=0;i<6;i++){
    const lk=new THREE.Group();lk.position.set(FX-.14,.75+i*.2,40+(i%2?.12:-.12));gateChain.add(lk);
    lk.userData.body=mesh(G.box(.1,.13,.14),M(0xd4a017,{metalness:.8,roughness:.25,emissive:0x000000}),0,0,0,lk);
    mesh(G.box(.02,.08,.1),chainLink,0,.09,0,lk);
    gateLocks.push(lk);
  }
  const gs=textPlane(3,.9,"🔒 6 LOCKS · 6 KEYS\nNOBODY LEAVES KEEVY'S",{bg:'#2a0000',color:'#ff5544',border:'#ff5544',size:54});
  gs.position.set(FX-.1,2.3,40);gs.rotation.y=-Math.PI/2;scene.add(gs);gateSign=gs;
  [[30,FZ-.06,Math.PI],[70,FZ-.06,Math.PI],[FX-.06,20,-Math.PI/2],[FX-.06,64,-Math.PI/2],[82+OX,C+.06,0]].forEach(([x,z,ry])=>{
    const s=textPlane(2.2,.8,'PRIVATE PROPERTY\nNO TRESPASSING',{bg:'#eee8d8',color:'#aa1111',border:'#aa1111',size:44});s.position.set(x,1.7,z);s.rotation.y=ry;scene.add(s);
  });
  // dark pine trees past the fence
  const trees=[];
  for(let i=0;i<70;i++){
    let x,z;const side=Math.random();
    if(side<.45){x=FX+5+Math.random()*30;z=-10+Math.random()*110;}
    else if(side<.9){x=-10+Math.random()*110;z=FZ+5+Math.random()*25;}
    else{x=BW*C+Math.random()*20;z=-6-Math.random()*20;}
    trees.push([x,z,3+Math.random()*3]);
  }
  const tm=new THREE.InstancedMesh(G.cone(1.6,1,7),M(0x0b1a0f,{roughness:1}),trees.length);
  trees.forEach(([x,z,h],i)=>{pmx.compose(new THREE.Vector3(x,h/2+.3,z),new THREE.Quaternion(),new THREE.Vector3(1+h*.12,h,1+h*.12));tm.setMatrixAt(i,pmx);});scene.add(tm);

  // ── Front of the building ──
  const brick=M(0x2e2924,{roughness:.9});
  mesh(G.box(C,WALL_H-2.6,4),brick,(BW-1)*C+1,(2.6+WALL_H)/2,8,scene);     // over the front doors
  const glass=new THREE.MeshStandardMaterial({color:0x88aacc,transparent:true,opacity:.25,metalness:.6,roughness:.1,depthWrite:false});
  [6.12,9.88].forEach(z=>{mesh(G.box(1.7,2.4,.06),glass,70.9+OX,1.2,z,scene);mesh(G.box(1.7,.08,.08),steel,70.9+OX,2.4,z,scene);mesh(G.box(.08,2.4,.08),steel,71.75+OX,1.2,z,scene);});
  mesh(G.box(2.2,.12,5.4),M(0x9a1414,{roughness:.6}),71.1+OX,2.75,8,scene); // awning
  lotSign=textPlane(10,1.4,"🍕 KEEVY'S FAMILY PIZZERIA 🍕",{bg:'#140000',color:'#ff3333',border:'#ffaa00',glow:true,size:78});
  lotSign.position.set(70.07+OX,3.75,8);lotSign.rotation.y=Math.PI/2;scene.add(lotSign);
  const closed=textPlane(1.8,.55,'CLOSED',{bg:'#100',color:'#ff2244',glow:true,size:90});closed.position.set(70.06+OX,1.7,11.3);closed.rotation.y=Math.PI/2;scene.add(closed);
  // the staff exit out back
  mesh(G.box(C,WALL_H-2.6,C),brick,9,(2.6+WALL_H)/2,61+OZ,scene);
  const se=textPlane(1.8,.4,'STAFF EXIT',{bg:'#063',color:'#9f9',glow:true,size:70});se.position.set(9,2.85,62.07+OZ);scene.add(se);
  mesh(G.box(.5,.08,.3),E(0xffe0a0,1.4),9,3.25,62.2+OZ,scene);
  const dump=new THREE.Group();dump.position.set(15,0,64.4+OZ);scene.add(dump);
  mesh(G.box(3,1.5,1.7),M(0x1d4a2a,{metalness:.4,roughness:.6}),0,.85,0,dump);mesh(G.box(3.1,.1,1.8),M(0x153a20),0,1.62,-.1,dump).rotation.x=-.15;
  [[-2,.3,.6],[-2.4,.25,-.2],[2,.3,.4]].forEach(([x,r,z])=>mesh(G.sph(.35,10),M(0x0a0a0a,{roughness:.4}),x,r,z,dump));

  // ── Parking lot: cars, the Keevy's van and tall lamps ──
  [[89,13.5,0xa02020],[89,22.5,0x2050a0],[89,34.5,0x707880],[89,52.5,0xd0d0c8],[89,64.5,0x2a7a3a]].forEach(([x,z,col])=>buildCar(x+OX,z,Math.PI/2+(Math.random()-.5)*.08,col));
  const van=new THREE.Group();van.position.set(76+OX,0,30);scene.add(van);
  mesh(G.box(2.2,2,5.6),M(0xeeeeee,{metalness:.3,roughness:.5}),0,1.3,0,van);
  mesh(G.box(2.1,.7,.1),M(0x0a0f18,{metalness:.8,roughness:.15}),0,1.75,-2.82,van);
  [[-1,-1],[-1,1],[1,-1],[1,1]].forEach(([sx,sz])=>mesh(G.cyl(.4,.4,.3,12),M(0x111111),sx*1.05,.4,sz*1.9,van).rotation.z=Math.PI/2);
  [-1,1].forEach(s=>{const t=textPlane(4,.9,"KEEVY'S PIZZA\nWE DELIVER... YOU",{bg:'#eeeeee',color:'#cc1111',size:50});t.position.set(s*1.11,1.4,0);t.rotation.y=s*Math.PI/2;van.add(t);});
  const pole=M(0x2a2c30,{metalness:.7,roughness:.4});
  const lamp=(x,z,key)=>{
    mesh(G.cyl(.1,.14,5.2,8),pole,x,2.6,z,scene);mesh(G.box(1.2,.12,.35),pole,x,5.15,z,scene);
    const bulb=mesh(G.box(.8,.06,.25),E(0xffcf80,key?2:.25),x,5.07,z,scene);
    if(key){Lt[key]=new THREE.PointLight(0xffc070,1.3,15,1.5);Lt[key].position.set(x,4.8,z);scene.add(Lt[key]);Lt[key].userData.bulb=bulb;}
    return bulb;
  };
  lamp(84+OX,30,'lotE');lamp(84+OX,60);lamp(80+OX,8);lamp(36,75+OZ,'lotS');lamp(12,76+OZ);

  // ── Back lot: picnic tables and a rusty swing set ──
  const wood=M(0x5a3f26,{roughness:.9});
  [[30,68+OZ],[44,70+OZ]].forEach(([x,z])=>{mesh(G.box(2.4,.08,1),wood,x,.75,z,scene);[-1,1].forEach(s=>{mesh(G.box(2.4,.06,.35),wood,x,.45,z+s*.75,scene);mesh(G.box(.08,.75,.08),wood,x+s*1,.37,z,scene);});});
  const rust=M(0x6a3a22,{metalness:.6,roughness:.7});
  [-1,1].forEach(s=>{[-1,1].forEach(t=>{const leg=mesh(G.cyl(.05,.05,2.8,6),rust,58+s*2,1.35,72+OZ+t*.6,scene);leg.rotation.x=t*.22;});});
  mesh(G.cyl(.05,.05,4.2,6),rust,58,2.7,72+OZ,scene).rotation.z=Math.PI/2;
  const swings=[];[-.9,.9].forEach(dx=>{const sw=new THREE.Group();sw.position.set(58+dx,2.7,72+OZ);scene.add(sw);[-.22,.22].forEach(o=>mesh(G.cyl(.01,.01,2,4),M(0x888888),o,-1,0,sw));mesh(G.box(.55,.05,.25),M(0x222222),0,-2,0,sw);swings.push(sw);});
  buildOutside.swings=swings;
  // an old Keevy's sign that fell over
  const old=textPlane(3.6,1,"KEEVY'S",{bg:'#3a0a0a',color:'#aa7766',border:'#553322',size:110});old.position.set(22,.5,77+OZ);old.rotation.set(-1.25,.3,0);scene.add(old);

  // ── Front lobby (x 50-68, z 4-12) ──
  const wel=textPlane(6,1,"WELCOME TO KEEVY'S!",{bg:'#1a0630',color:'#ffdd33',border:'#ff66aa',glow:true,size:70});wel.position.set(59,3.2,4.06);scene.add(wel);
  mesh(G.box(4,1.1,1),M(0x7a1a3a,{roughness:.5}),58,.55,11.3,scene);mesh(G.box(4.1,.06,1.1),M(0xffcc33,{metalness:.6,roughness:.3}),58,1.13,11.3,scene);
  const reg=mesh(G.box(.5,.3,.4),M(0x222222),57,1.3,11.4,scene);
  [[53,6],[53,10],[64,6],[64,10]].forEach(([x,z])=>{mesh(G.cyl(.05,.05,1,8),M(0xd4a017,{metalness:.8}),x,.5,z,scene);mesh(G.sph(.08,8),M(0xd4a017,{metalness:.8}),x,1.02,z,scene);});
  [[53,6,53,10],[64,6,64,10]].forEach(([x,z0,x1,z1])=>{const rope=mesh(G.cyl(.03,.03,4,6),M(0x8a1020),x,.85,(z0+z1)/2,scene);rope.rotation.x=Math.PI/2;});
  const statue=buildAnimatronic('keevy');statue.scale.setScalar(.85);statue.position.set(66.5,0,5);statue.rotation.y=-Math.PI/2-.5;scene.add(statue);statue.userData.eyeMat.emissiveIntensity=0;
  Lt.lobby=new THREE.PointLight(0xffe0b0,.6,12,1.5);Lt.lobby.position.set(59,3.4,8);scene.add(Lt.lobby);
  mesh(G.box(1,.05,1),E(0xffe0a0,1),59,WALL_H-.02,8,scene);
}
function outsideTick(dt){
  if(!skyMesh)return;
  const t=clock.elapsedTime;
  if(buildOutside.swings)buildOutside.swings.forEach((s,i)=>s.rotation.x=Math.sin(t*.9+i*1.7)*.22);
  // the big front sign buzzes and flickers
  lotSign.material.color.setScalar(Math.random()<.04?.25:1);
  const po=S.running&&S.powerOut;
  for(const k of['lotE','lotS'])if(Lt[k]){Lt[k].intensity=po?0:(k==='lotS'&&Math.random()<.05?.2:1.3);Lt[k].userData.bulb.material.emissiveIntensity=po?0:2;}
  if(Lt.lobby)Lt.lobby.intensity=po?0:.6;
  if(!S.running||S.camUp||isAnimatronicPlayer)return;
  const out=isOutside(P.x,P.z);
  if(out&&!wasOutside&&!S.outsideSeen){S.outsideSeen=true;toast("🌙 You stepped outside... The fence keeps everyone on Keevy's property. The animatronics can come out here too!",4500);}
  wasOutside=out;
  if(out){cricketT-=dt;if(cricketT<=0){cricketT=.8+Math.random()*2.2;const f=4200+Math.random()*600;[0,70,140].forEach(d=>setTimeout(()=>beep(f,.03,'sine',.04),d));}}
}
// ═══════════ SIX KEYS: find them all, unlock the gate's six padlocks and escape ═══════════
let gateHalves=[],gateLocks=[],gateChain=null,gateSign=null,keyItems=[],keysFound=0,gateOpenT=-1;
// Hiding spots tucked into dark corners all over the property; six are picked at random for each new run.
// Keys lie flat on the floor and only glint when your flashlight catches them (or with a rare faint twinkle).
const KEY_SPOTS=[[2.5,13.5,'Supply Room'],[12.5,17.5,'Dining Hall'],[18.6,2.5,'Show Stage'],[47.5,6.5,'Pirate Cove'],[40.5,19.5,'Kitchen'],
  [13.5,18.5,'Arcade'],[47.5,33.5,'Party Room'],[2.5,39.5,'Ball Pit'],[50.5,29.5,'Prize Corner'],[67.5,49.5,'Laser Tag'],
  [15.5,42.5,'Maintenance Hall'],[20.5,59.5,'Basement'],[50.5,4.5,'Front Lobby'],[91.3+OX,79.3,'Parking Lot'],[12.7,62.7+OZ,'Back Lot'],
  [16.4,26,'West Hall'],[33.6,20,'East Hall'],[57.5,73.6+OZ,'Back Lot'],[86.5,17.5,'Bowling Alley'],[71.5,45.5,'Theater'],[87.5,63.5,'Bumper Cars'],[3.5,73.5,'Food Court'],[67.5,63.5,'Mini Golf'],
  [63.5,57.5,"Keeve's Vault",1],[57.5,19.5,'Freezer',1],[45.5,55.5,'Secret Lab',1],[39.5,3.5,'Backstage',1]];
const KEY_REACH=.9; // you have to walk right up to a key to grab it
function buildKeyModel(){
  const k=new THREE.Group(),spin=new THREE.Group();
  const gold=new THREE.MeshStandardMaterial({color:0xb8952e,metalness:.85,roughness:.4,emissive:0xaa7700,emissiveIntensity:.05});
  k.add(spin);k.userData.spin=spin;k.userData.gold=gold;
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.13,.04,8,18),gold);ring.position.y=.2;spin.add(ring);
  mesh(G.box(.05,.42,.05),gold,0,-.08,0,spin);
  mesh(G.box(.12,.05,.05),gold,.07,-.22,0,spin);mesh(G.box(.09,.05,.05),gold,.055,-.12,0,spin);
  // lying flat on the floor, small
  spin.rotation.x=-Math.PI/2;spin.scale.setScalar(.6);
  // a glint that only shows when light catches it
  const glow=new THREE.Mesh(new THREE.PlaneGeometry(.55,.55),new THREE.MeshBasicMaterial({map:keyGlowTex(),transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
  glow.position.y=.08;k.add(glow);k.userData.glow=glow;
  return k;
}
let _keyGlow=null;
function keyGlowTex(){if(_keyGlow)return _keyGlow;_keyGlow=canvasTex(64,64,(g,W,H)=>{const gr=g.createRadialGradient(W/2,H/2,2,W/2,H/2,W/2);gr.addColorStop(0,'rgba(255,220,90,.75)');gr.addColorStop(1,'rgba(255,200,60,0)');g.fillStyle=gr;g.fillRect(0,0,W,H);});return _keyGlow;}
function keysReset(){
  for(const it of keyItems)scene.remove(it.mesh);
  keyItems=[];keysFound=0;gateOpenT=-1;
  // up to two keys hide in secret rooms
  let pool=KEY_SPOTS.slice(),secrets=0;
  for(let i=0;i<6&&pool.length;i++){
    const [x,z,room,secret]=pool.splice((Math.random()*pool.length)|0,1)[0];
    if(secret&&++secrets>=2)pool=pool.filter(s=>!s[3]);
    const m=buildKeyModel();m.position.set(x,.03+floorH(x,z),z);m.userData.spin.rotation.z=Math.random()*Math.PI*2;scene.add(m);
    keyItems.push({x,z,room,secret:!!secret,mesh:m,got:false,ph:Math.random()*6,twT:4+Math.random()*8});
  }
  if(!S.keyTipShown){S.keyTipShown=true;setTimeout(()=>{if(S.running&&!isAnimatronicPlayer)toast('🔑 6 keys are hidden in dark corners. Shine your FLASHLIGHT (F) around: keys glint when the light hits them!',5000);},6000);}
  gateHalves.forEach(h=>h.rotation.y=0);
  if(gateChain)gateChain.visible=true;if(gateSign)gateSign.visible=true;
  gateLocks.forEach(l=>{l.visible=true;l.userData.body.material.emissive.setHex(0);});
  keyHud();
}
// Next night: keys you already found stay found, and the rest stay in the same hiding spots
function keysCarryOver(){
  gateOpenT=-1;gateHalves.forEach(h=>h.rotation.y=0);
  if(gateChain)gateChain.visible=true;if(gateSign)gateSign.visible=true;
  gateLocks.forEach(l=>l.visible=true);
  keyHud();
  if(keysFound>0)setTimeout(()=>toast(`🔑 You still have your ${keysFound}/6 keys from last night!${keysFound<6?` ${6-keysFound} still hidden.`:' Go open the gate!'}`,3500),1500);
}
function keyHud(){
  const el=document.getElementById('key-hud');if(!el)return;
  el.style.display=S.running&&!isAnimatronicPlayer?'block':'none';
  document.getElementById('key-n').textContent=keysFound;
  el.classList.toggle('all',keysFound>=6);
}
function keysTick(dt){
  const t=clock.elapsedTime;
  if(isAnimatronicPlayer){const el=document.getElementById('key-hud');if(el.style.display!=='none')el.style.display='none';}
  // keys stay dark until your flashlight sweeps over them; now and then one gives a faint twinkle
  const fx=-Math.sin(P.yaw)*Math.cos(P.pitch),fz=-Math.cos(P.yaw)*Math.cos(P.pitch),fy=Math.sin(P.pitch);
  for(const it of keyItems){
    if(it.got)continue;
    const u=it.mesh.userData,dx=it.x-P.x,dz=it.z-P.z,dy=it.mesh.position.y-P.ey,d=Math.hypot(dx,dy,dz);
    let lit=0;
    if(P.flash&&d<10&&d>.01){
      const cos=(dx*fx+dy*fy+dz*fz)/d;
      if(cos>.93&&los(P.x,P.z,it.x,it.z))lit=Math.min(1,(cos-.93)/.05)*(1-d/10*.5);
    }
    it.twT-=dt;if(it.twT<=0){it.twT=5+Math.random()*9;it.tw=.35;}
    const tw=it.tw>0?(it.tw-=dt,.35*Math.sin(Math.max(0,it.tw)/.35*Math.PI)):0;
    const glint=Math.max(lit*(.75+Math.sin(t*9+it.ph)*.25),d<12?tw:0);
    u.glow.material.opacity+=(glint-u.glow.material.opacity)*Math.min(1,dt*12);
    u.gold.emissiveIntensity=.05+glint*1.2;
    u.glow.quaternion.copy(camera.quaternion);
  }
  // padlocks light up green as you collect keys
  gateLocks.forEach((l,i)=>l.userData.body.material.emissive.setHex(i<keysFound?0x116611:0));
  if(gateOpenT>=0){gateOpenT=Math.min(1,gateOpenT+dt*.8);gateHalves.forEach(h=>h.rotation.y=h.userData.s*gateOpenT*1.4);}
  if(!S.running||S.dead||S.downed||isAnimatronicPlayer||S.camUp)return;
  for(const it of keyItems){
    if(it.got||Math.hypot(P.x-it.x,P.z-it.z)>KEY_REACH)continue;
    it.got=true;scene.remove(it.mesh);keysFound++;keyHud();
    // keys count for the whole team: tell the host (or, as the host, tell everyone)
    if(coopClient())coopToHost({type:'WORLD_ACT',a:'key',i:keyItems.indexOf(it)});
    else if(MODE==='host')mpBroadcast({type:'COOP_TOAST',pid:'host',msg:keysFound>=6?`🔑 ${MY_NAME||'The host'} found the last key! ALL 6 KEYS! Get to the gate and ESCAPE!`:`🔑 ${MY_NAME||'The host'} found a key! (${keysFound}/6)`});
    [988,1319,1760].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.22),i*90));
    const left=keyItems.filter(k=>!k.got);
    toast(keysFound>=6?"🔑 ALL 6 KEYS! Get to the locked gate in the PARKING LOT and ESCAPE!"
      :left.length&&left.every(k=>k.secret)?`🔑 Key ${keysFound}/6! The rest are hidden behind SECRET WALLS... look for a faint ✋ handprint and press E.`
      :`🔑 You found a key in the ${it.room}! (${keysFound}/6)`,keysFound>=6||left.length===1?4500:2600);
  }
}
function gateTry(){
  if(!nearAndFacing((GW-1)*C,40,2.6))return false;
  if(keysFound<6||isAnimatronicPlayer){
    toast(`🔒 The gate has 6 padlocks. Find all 6 keys hidden around Keevy's to escape! (You have ${keysFound}/6)`,3200);
    [0,140,280].forEach(t=>setTimeout(()=>beep(220,.06,'square',.25,180),t));
    return true;
  }
  if(MODE==='client'&&mpHostConn){try{mpHostConn.send({type:'COOP_ESCAPE'});}catch(e){}}
  escapeWin(MY_NAME||'You');
  return true;
}
// Everyone escapes: the gate swings open, then the YOU DID IT screen
function escapeWin(who,how){ // how: 'escape' (the gate) or 'boss' (beat Giant Keevy in the clouds)
  const boss=how==='boss';
  if(!S.running)return;S.running=false;
  if(S.camUp)closeCams(false);
  stopMusicBox();stopDrone();
  if(!boss){gateLocks.forEach(l=>l.visible=false);if(gateChain)gateChain.visible=false;if(gateSign)gateSign.visible=false;gateOpenT=0;}
  [0,120,240,360].forEach((t,i)=>setTimeout(()=>beep(300+i*80,.1,'square',.2,500),t));
  if(MODE==='host')mpBroadcast({type:'HOST_ESCAPE',name:who,how:how||'escape'});
  const reward=S.night*10+60;shopGiveTokens(reward);
  setTimeout(()=>{
    unlockMouse();jingle6AM();
    document.getElementById('chase-vig').style.opacity=0;
    S.downed=false;document.getElementById('downed-overlay').style.display='none';
    document.getElementById('key-hud').style.display='none';
    const me=!who||who===MY_NAME||who==='You';
    document.getElementById('esc-who').textContent=boss?(me?`You and Giant ${SKY_NAMES[myMount()]||'Golden Keevy'} defeated GIANT KEEVY up in the clouds!`:`${who} landed the last hit on GIANT KEEVY up in the clouds! Your whole team wins!`)
      :me?"You found all 6 keys, unlocked the gate and escaped Keevy's Pizzeria!":`${who} unlocked the gate with all 6 keys. Your whole team escaped Keevy's Pizzeria!`;
    document.getElementById('esc-amt').textContent=reward;
    try{document.getElementById('esc-pic').src=deadAnimatronicsPic();}catch(e){console.warn(e);}
    document.getElementById('escape-screen').style.display='flex';
    mpUpdateHUD();
  },1300);
}
// A snapshot of the gang lying broken on the floor, rendered with the game's own models
function deadAnimatronicsPic(){
  const sc=new THREE.Scene();sc.background=new THREE.Color(0x0a0505);
  sc.add(new THREE.AmbientLight(0x664444,.6));
  const spot=new THREE.SpotLight(0xffe0c0,2.2,30,Math.PI/4,.5,1);spot.position.set(0,9,3);spot.target.position.set(0,0,0);sc.add(spot,spot.target);
  const red=new THREE.PointLight(0xff2200,1.2,14);red.position.set(-4,2,2);sc.add(red);
  const fl=new THREE.Mesh(new THREE.PlaneGeometry(30,20),new THREE.MeshStandardMaterial({map:canvasTex(64,64,(g)=>{g.fillStyle='#16161a';g.fillRect(0,0,64,64);g.fillStyle='#5c5a54';g.fillRect(0,0,32,32);g.fillRect(32,32,32,32);},10,7),roughness:.7}));
  fl.rotation.x=-Math.PI/2;sc.add(fl);
  const ids=['cado','keevy','golden','poopy','lily'];
  ids.forEach((id,i)=>{
    const m=buildAnimatronic(id);
    if(m.userData.eyeMat)m.userData.eyeMat.emissiveIntensity=0;
    m.traverse(o=>{if(o.material&&o.material.emissive&&o.material!==m.userData.eyeMat)o.material=o.material.clone(),o.material.emissiveIntensity*=.15;});
    const x=(i-2)*2.05;m.scale.multiplyScalar(1.15);
    if(id==='poopy'){m.position.set(x,0,.2);m.scale.set(1.25,.55,1.25);m.rotation.set(0,.4,.15);} // squished flat
    else{m.rotation.set(-Math.PI/2+.08,0,(i%2?.5:-.5));m.position.set(x,.35,-.6+(i%2)*.9);} // knocked flat on their backs
    sc.add(m);
    // oil puddle and sparks
    const pud=new THREE.Mesh(new THREE.CircleGeometry(.45+Math.random()*.2,20),new THREE.MeshStandardMaterial({color:0x140806,roughness:.1,metalness:.5}));
    pud.rotation.x=-Math.PI/2;pud.position.set(x+.5,.01,.75);sc.add(pud);
    for(let k=0;k<4;k++){const s=new THREE.Mesh(new THREE.SphereGeometry(.05,6,6),new THREE.MeshBasicMaterial({color:k%2?0xffee55:0xffffff}));s.position.set(x+(Math.random()-.5)*1.4,.6+Math.random()*1.2,(Math.random()-.5)*1.2);sc.add(s);}
  });
  // the gang's broken parts scattered around
  [[-5.5,1.6],[4.8,1.9],[1.2,2.3]].forEach(([x,z],i)=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(.12,.12,.9,10),new THREE.MeshStandardMaterial({color:[0x8b5a2b,0x2288ff,0xffd700][i],roughness:.6}));p.rotation.set(Math.PI/2,0,i);p.position.set(x,.12,z);sc.add(p);});
  const cam=new THREE.PerspectiveCamera(40,16/9,.1,60);cam.position.set(0,3.4,6.6);cam.lookAt(0,.25,0);
  const W=960,H=540,prevSize=new THREE.Vector2();renderer.getSize(prevSize);const prevPR=renderer.getPixelRatio();
  renderer.setPixelRatio(1);renderer.setSize(W,H,false);
  renderer.render(sc,cam);
  const url=renderer.domElement.toDataURL('image/jpeg',.88);
  renderer.setPixelRatio(prevPR);renderer.setSize(prevSize.x,prevSize.y,false);
  return url;
}

// ═══════════ REALISM DETAILS: ceiling lights, posters, party decorations ═══════════
const POSTER_DRAW=[
  (g,W,H)=>{g.fillStyle='#3a0a0a';g.fillRect(0,0,W,H);posterBear(g,W/2,H*.45,W*.3,'#6a6a6a','#ff3333');posterText(g,'CELEBRATE!',W/2,H*.12,40,'#ffdd33');posterText(g,"KEEVY'S PIZZA",W/2,H*.88,24,'#fff');},
  (g,W,H)=>{g.fillStyle='#0a1a3a';g.fillRect(0,0,W,H);posterBear(g,W/2,H*.47,W*.28,'#2e5a8c','#ffcc33');posterText(g,"LET'S PARTY!",W/2,H*.12,36,'#33ccff');posterText(g,'PIRATE COVE',W/2,H*.88,26,'#ffcc33');},
  (g,W,H)=>{g.fillStyle='#e8e0c8';g.fillRect(0,0,W,H);posterText(g,'RULES FOR',W/2,H*.1,28,'#aa1111');posterText(g,'SAFETY',W/2,H*.19,34,'#aa1111');
    ['1. No running.','2. No yelling.','3. Don\'t touch','   the animatronics.','4. Stay in the','   lights.','5. Have fun!'].forEach((l,i)=>{g.fillStyle='#222';g.font='bold 17px Courier New';g.textAlign='left';g.fillText(l,22,H*.32+i*26);});},
  (g,W,H)=>{g.fillStyle='#1a1a1a';g.fillRect(0,0,W,H);posterText(g,'EMPLOYEE',W/2,H*.1,30,'#ffdd33');posterText(g,'OF THE MONTH',W/2,H*.19,26,'#ffdd33');
    g.fillStyle='#777';g.fillRect(W*.2,H*.28,W*.6,H*.5);g.fillStyle='#333';g.beginPath();g.arc(W/2,H*.45,W*.13,0,7);g.fill();g.fillRect(W*.3,H*.58,W*.4,H*.2);posterText(g,'?????',W/2,H*.88,26,'#fff');},
  (g,W,H)=>{g.fillStyle='#f2efe6';g.fillRect(0,0,W,H);const c=['#e33','#33e','#3a3','#fc0','#a3e'];
    for(let i=0;i<4;i++){const x=W*(.2+i*.2),y=H*.55;g.strokeStyle=c[i];g.lineWidth=4;g.beginPath();g.arc(x,y-40,18,0,7);g.stroke();g.beginPath();g.moveTo(x,y-22);g.lineTo(x,y+30);g.moveTo(x-20,y);g.lineTo(x+20,y);g.moveTo(x,y+30);g.lineTo(x-14,y+60);g.moveTo(x,y+30);g.lineTo(x+14,y+60);g.stroke();}
    posterText(g,'MY FRENDS',W/2,H*.15,30,'#e33');}
];
function posterText(g,t,x,y,s,c){g.fillStyle=c;g.font=`bold ${s}px Courier New`;g.textAlign='center';g.textBaseline='middle';g.fillText(t,x,y);}
function posterBear(g,x,y,r,body,eye){
  g.fillStyle=body;[-1,1].forEach(s=>{g.beginPath();g.arc(x+s*r*.75,y-r*.75,r*.32,0,7);g.fill();});
  g.beginPath();g.arc(x,y,r,0,7);g.fill();
  g.fillStyle='rgba(255,255,255,.25)';g.beginPath();g.ellipse(x,y+r*.35,r*.55,r*.4,0,0,7);g.fill();
  g.fillStyle='#111';g.beginPath();g.ellipse(x,y+r*.15,r*.16,r*.11,0,0,7);g.fill();
  [-1,1].forEach(s=>{g.fillStyle='#fff';g.beginPath();g.arc(x+s*r*.38,y-r*.2,r*.16,0,7);g.fill();g.fillStyle=eye;g.beginPath();g.arc(x+s*r*.38,y-r*.2,r*.08,0,7);g.fill();});
  g.strokeStyle='#111';g.lineWidth=4;g.beginPath();g.arc(x,y+r*.35,r*.35,.2,Math.PI-.2);g.stroke();
  g.fillStyle='#111';g.fillRect(x-r*.5,y-r*1.25,r,r*.35);g.fillRect(x-r*.7,y-r*.92,r*1.4,r*.08);
}
const posterTexCache=[];
function posterTex(i){
  if(posterTexCache[i])return posterTexCache[i];
  return posterTexCache[i]=canvasTex(256,340,(g,W,H)=>{
    POSTER_DRAW[i](g,W,H);
    // aged paper: yellowing, creases, torn corner and tape
    g.fillStyle='rgba(120,90,30,.18)';g.fillRect(0,0,W,H);
    g.strokeStyle='rgba(0,0,0,.18)';g.lineWidth=2;g.beginPath();g.moveTo(0,H*.5);g.lineTo(W,H*.48);g.moveTo(W*.5,0);g.lineTo(W*.52,H);g.stroke();
    g.fillStyle='rgba(230,225,190,.75)';[[0,0],[W-36,0],[0,H-14],[W-36,H-14]].forEach(([x,y])=>g.fillRect(x,y,36,14));
  });
}
function buildRealismDetails(){
  const inBuilding=(c,r)=>c<BW&&r<BH&&!(c>=10&&c<=18&&r>=23&&r<=29)/*not the basement*/;
  // fluorescent light panels set into the ceiling
  const spots=[];
  for(let r=1;r<BH;r++)for(let c=1;c<BW;c++)if(grid[r][c]===0&&inBuilding(c,r)&&(c+r*2)%5===0)spots.push([c,r]);
  if(spots.length){
    const lm=new THREE.InstancedMesh(G.box(1.2,.04,.6),new THREE.MeshBasicMaterial({color:0x8a9284}),spots.length),mx=new THREE.Matrix4();
    spots.forEach(([c,r],i)=>{mx.makeTranslation(cc(c),WALL_H-.02,cc(r));lm.setMatrixAt(i,mx);});scene.add(lm);
    const fr=new THREE.InstancedMesh(G.box(1.3,.03,.7),M(0x9a9a96,{metalness:.6,roughness:.4}),spots.length);
    spots.forEach(([c,r],i)=>{mx.makeTranslation(cc(c),WALL_H-.005,cc(r));fr.setMatrixAt(i,mx);});scene.add(fr);
  }
  // posters taped to the walls
  let seed=12345;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647; // same posters on every computer
  const pmats=POSTER_DRAW.map((_,i)=>M(0xffffff,{map:posterTex(i),roughness:.9,metalness:0}));
  const pgeo=new THREE.PlaneGeometry(.75,1);
  for(let r=1;r<BH;r++)for(let c=1;c<BW;c++){
    if(grid[r][c]!==0||!inBuilding(c,r)||isOfficeCell(c,r))continue;
    for(const [dc,dr] of DIRS){
      if(cell(c+dc,r+dr)!==1||rnd()>.07)continue;
      const p=new THREE.Mesh(pgeo,pmats[(rnd()*pmats.length)|0]);
      p.position.set(cc(c)+dc*(C/2-.012),1.85+rnd()*.4,cc(r)+dr*(C/2-.012));
      p.rotation.y=Math.atan2(-dc,-dr);p.rotation.z=(rnd()-.5)*.12;scene.add(p);
    }
  }
  // paper stars and streamers hanging over the dining hall
  const cols=[0xff3355,0xffcc00,0x33ccff,0x66ff66,0xaa44ff];
  const star=new THREE.Shape();for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2,rr=i%2?.09:.2;i?star.lineTo(Math.cos(a)*rr,Math.sin(a)*rr):star.moveTo(Math.cos(a)*rr,Math.sin(a)*rr);}
  const sg=new THREE.ShapeGeometry(star),string=M(0x888888);
  for(let i=0;i<26;i++){
    const x=13+rnd()*24,z=7+rnd()*10,drop=.5+rnd()*1.1;
    const s=new THREE.Mesh(sg,M(cols[i%cols.length],{side:THREE.DoubleSide,roughness:.6,emissive:cols[i%cols.length],emissiveIntensity:.08}));
    s.position.set(x,WALL_H-drop,z);s.rotation.y=rnd()*Math.PI;scene.add(s);
    mesh(G.cyl(.004,.004,drop,3),string,x,WALL_H-drop/2,z,scene);
  }
  for(let k=0;k<4;k++){ // sagging streamers across the room
    const z=7+k*3.2,pts=[];for(let i=0;i<=12;i++){const x=12.5+i*2.1;pts.push(new THREE.Vector3(x,WALL_H-.15-Math.sin(i/12*Math.PI)*.7,z+Math.sin(i)*.15));}
    const tube=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),40,.025,5,false),M(cols[k%cols.length],{roughness:.7}));scene.add(tube);
  }
}

// ═══════════ EATER, SMILER & JUMPBOX ═══════════
// Each guard gets their own (like Golden Keevy), so they work the same in solo and co-op.
//  🕷️ Eater crawls the floor and chases you when he spots you. Shine your flashlight on him (or hit him) and he runs.
//  😁 Smiler sits on the chairs. Every so often, when nobody is looking, he moves to a chair closer to you.
//     Look at him (or find him on the cameras) for a moment and he runs off to a far chair.
//  🎁 Jumpbox hides in the vents. A rattling vent means he's in there: stand next to it too long and he pops out.
const CHAIRS=[],VENTS=[],FR={eater:null,smiler:null,jumpbox:null};
let friendCells=[],friendsTipShown=false;
function buildFriendsWorld(){
  // chairs: around the dining tables and the party table, plus a few around the building and the office chair
  const add=(x,z,ry,col)=>CHAIRS.push({x,z,ry,col});
  [[7,4],[10,4],[14,4],[17,4],[10,6],[14,6],[7,7],[17,7]].forEach(([c,r])=>{add(cc(c)-1.05,cc(r),Math.PI/2,0xb02222);add(cc(c)+1.05,cc(r),-Math.PI/2,0xb02222);});
  [39,41,43,45].forEach(x=>{add(x,27.9,0,0x2266cc);add(x,30.1,Math.PI,0x2266cc);});
  [[56,5,0],[62,5,0],[8,24,Math.PI],[52,29,Math.PI],[27,52,Math.PI/2],[4,10,Math.PI/2],[42,18.6,Math.PI]].forEach(([x,z,ry])=>add(x,z,ry,0x7a5a3a));
  add(25,32.9,Math.PI,0x222222); // the office chair
  for(let row=0;row<3;row++)for(let i=0;i<8;i++)add(73+i*1.9,39+row*2.6,0,0x7a1a2a); // theater seats, facing the stage
  const n=CHAIRS.length,base=M(0xffffff,{roughness:.55}),mx=new THREE.Matrix4(),q=new THREE.Quaternion(),one=new THREE.Vector3(1,1,1),col=new THREE.Color();
  const seats=new THREE.InstancedMesh(G.box(.46,.05,.46),base,n),backs=new THREE.InstancedMesh(G.box(.46,.5,.05),base,n),legs=new THREE.InstancedMesh(G.cyl(.018,.018,.45,6),M(0x777777,{metalness:.7,roughness:.35}),n*4);
  CHAIRS.forEach((ch,i)=>{
    q.setFromAxisAngle(new THREE.Vector3(0,1,0),ch.ry);
    const at=(lx,ly,lz)=>new THREE.Vector3(lx,ly,lz).applyQuaternion(q).add(new THREE.Vector3(ch.x,0,ch.z));
    seats.setMatrixAt(i,mx.compose(at(0,.45,0),q,one));seats.setColorAt(i,col.setHex(ch.col));
    backs.setMatrixAt(i,mx.compose(at(0,.72,-.21),q,one));backs.setColorAt(i,col.setHex(ch.col));
    [[-1,-1],[-1,1],[1,-1],[1,1]].forEach(([a,b],k)=>legs.setMatrixAt(i*4+k,mx.compose(at(a*.19,.225,b*.19),q,one)));
  });
  scene.add(seats,backs,legs);
  // vents low on the walls, spread around the building (never in the office)
  let seed=777;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const grate=canvasTex(128,80,(g,W,H)=>{g.clearRect(0,0,W,H);g.fillStyle='#8a8f96';g.fillRect(0,0,W,6);g.fillRect(0,H-6,W,6);g.fillRect(0,0,6,H);g.fillRect(W-6,0,6,H);for(let y=12;y<H-6;y+=10)g.fillRect(4,y,W-8,5);});
  grate.wrapS=grate.wrapT=THREE.ClampToEdgeWrapping;
  const grateM=new THREE.MeshStandardMaterial({map:grate,transparent:true,alphaTest:.3,metalness:.7,roughness:.4,side:THREE.DoubleSide}),backM=M(0x050505,{roughness:1});
  for(let r=1;r<BH&&VENTS.length<20;r++)for(let c=1;c<BW;c++){
    if(grid[r][c]!==0||isOfficeCell(c,r)||(c>=10&&c<=18&&r>=23))continue;
    for(const [dc,dr] of DIRS){
      if(cell(c+dc,r+dr)!==1||rnd()>.09)continue;
      const x=cc(c)+dc*(C/2-.015),z=cc(r)+dr*(C/2-.015);
      if(VENTS.some(v=>Math.hypot(v.x-x,v.z-z)<7))continue;
      const g=new THREE.Group();g.position.set(x,.35,z);g.rotation.y=Math.atan2(-dc,-dr);scene.add(g);
      mesh(new THREE.PlaneGeometry(.66,.42),backM,0,0,.003,g);
      const gr=mesh(new THREE.PlaneGeometry(.66,.42),grateM,0,0,.03,g);
      const eyes=new THREE.Group();eyes.position.z=.015;g.add(eyes);eyes.visible=false;
      [-1,1].forEach(s=>mesh(G.sph(.025,8),E(0x55ccff,2.2),s*.07,.03,0,eyes));
      VENTS.push({x,z,fx:-dc,fz:-dr,ry:g.rotation.y,g,gr,eyes});
      break;
    }
  }
  // places Eater can crawl to: every floor cell reachable from the stage, except the office
  const seen=new Set([1*GW+12]),q2=[[12,1]];
  while(q2.length){const [c,r]=q2.shift();for(const [dc,dr] of DIRS){const nc=c+dc,nr=r+dr,g=cell(nc,nr);if((g===0||g===3)&&!seen.has(nr*GW+nc)){seen.add(nr*GW+nc);q2.push([nc,nr]);}}}
  friendCells=[...seen].map(i=>[i%GW,(i/GW)|0]).filter(([c,r])=>!isOfficeCell(c,r)&&grid[r][c]===0);
  FR.eater=buildAnimatronic('eater');FR.smiler=buildAnimatronic('smiler');FR.jumpbox=jumpboxModel();
  Object.values(FR).forEach(m=>{m.visible=false;scene.add(m);});
  buildLeetrapMilmil();
}
// ── The shared Eater (host / solo only; everyone else sees him through the normal animatronic sync) ──
function eaterFleeCh(ch,msg,g){
  if(ch.eMode==='flee')return;
  const c=farCell(22);ch.eMode='flee';ch.eFlee=10;ch.path=findPath(ch.x,ch.z,cc(c[0]),cc(c[1]),true)||[];
  [2400,2000,1600].forEach((f,i)=>setTimeout(()=>beep(f,.04,'square',.08),i*50));
  if(msg){if(g&&!g.local)coopSend(g.pid,{type:'COOP_TOAST',msg});else toast(msg,2200);}
}
function eaterAI(ch,dt){
  const n=S.night||1;
  if(ch.eMode==='wait'){ch.eWait-=dt;ch.model.visible=false;ch.moving=false;if(ch.eWait<=0)ch.eMode='wander';return;}
  ch.model.visible=true;
  const gs=guards().filter(g=>!g.downed&&!g.inv);
  if(ch.eMode!=='flee'){
    // anyone shining a flashlight at him scares him off
    for(const g of gs){
      if(!g.flash)continue;const d=Math.hypot(g.x-ch.x,g.z-ch.z);if(d>9)continue;
      const lit=g.local?(!S.camUp&&playerCanSee(ch.x,.5,ch.z,9)):guardFaces(g,ch.x,ch.z,9);
      if(lit){const told=ch.lightTold[g.pid];ch.lightTold[g.pid]=1;eaterFleeCh(ch,told?null:'🕷️ Eater hates the light! He ran away.',g);break;}
    }
  }
  if(ch.eMode!=='flee'){
    // chase the closest guard he can see (not inside the office)
    let tg=null,bd=11;
    for(const g of gs){const d=Math.hypot(g.x-ch.x,g.z-ch.z);if(d<bd&&!inOffice(g.x,g.z)&&los(ch.x,ch.z,g.x,g.z)){bd=d;tg=g;}}
    if(tg){if(ch.eMode!=='chase'){ch.eMode='chase';beep(220,.12,'square',.12,330);}ch.target=tg.pid;}
    if(ch.eMode==='chase'){
      const t=gs.find(g=>g.pid===ch.target);
      if(!t){ch.eMode='wander';ch.path=[];}
      else{
        ch.eRepath-=dt;if(ch.eRepath<=0){ch.eRepath=.35;ch.path=findPath(ch.x,ch.z,t.x,t.z,false)||[];if(!ch.path.length)ch.eMode='wander';}
        if(Math.hypot(t.x-ch.x,t.z-ch.z)<.95){catchGuard('eater',t);eaterFleeCh(ch);}
      }
    }
  }
  if(ch.eMode==='wander'&&!ch.path.length){const c=friendCells[(Math.random()*friendCells.length)|0];if(c)ch.path=findPath(ch.x,ch.z,cc(c[0]),cc(c[1]),true)||[];}
  if(ch.eMode==='flee'){ch.eFlee-=dt;if(ch.eFlee<=0||!ch.path.length){ch.eMode='wander';ch.path=[];}}
  const spd=ch.eMode==='chase'?1.9+n*.2:ch.eMode==='flee'?3.2:1.15;
  ch.moving=false;
  if(ch.path.length){
    const [tx,tz]=ch.path[0],dx=tx-ch.x,dz=tz-ch.z,dd=Math.hypot(dx,dz),mv=spd*dt;
    if(!passable(cellOf(tx),cellOf(tz)))ch.path=[];
    else{if(dd<=mv){ch.x=tx;ch.z=tz;ch.path.shift();}else{ch.x+=dx/dd*mv;ch.z+=dz/dd*mv;}if(dd>.01)ch.goalHead=Math.atan2(dx,dz);ch.moving=true;}
  }
}
// ── The shared Smiler and Jumpbox (host / solo only, like Eater): every guard meets the same ones ──
const guardDist=(g,x,z)=>Math.hypot(g.x-x,g.z-z);
function tellGuard(g,msg,ms){if(!g||g.local)toast(msg,ms||2500);else coopSend(g.pid,{type:'COOP_TOAST',msg});}
// Is any guard looking at this spot? (your own view, or which way a teammate is facing)
function watchedBy(x,y,z,maxD){return guards().find(g=>!g.downed&&!g.inv&&(g.local?playerCanSee(x,y,z,maxD):guardFaces(g,x,z,maxD)))||null;}
function smilerAI(ch,dt){
  const n=S.night||1;
  if(ch.sStart>0){ch.sStart-=dt;ch.model.visible=false;ch.moving=false;return;}
  ch.model.visible=true;
  const gs=guards().filter(g=>!g.downed&&!g.inv);if(!gs.length){ch.moving=false;return;}
  const nearest=(x,z)=>gs.reduce((b,g)=>!b||guardDist(g,x,z)<guardDist(b,x,z)?g:b,null);
  const farChair=()=>{const far=CHAIRS.map((c,i)=>i).filter(i=>i!==ch.sChair&&gs.every(g=>guardDist(g,CHAIRS[i].x,CHAIRS[i].z)>18));
    const pick=far.length?far:CHAIRS.map((c,i)=>i).filter(i=>i!==ch.sChair);return pick[(Math.random()*pick.length)|0];};
  const sit=i=>{ch.sChair=i;ch.x=CHAIRS[i].x;ch.z=CHAIRS[i].z;ch.goalHead=CHAIRS[i].ry;ch.sChase=false;ch.watchT=0;ch.moving=false;};
  const watcher=watchedBy(ch.x,ch.sChase?1.3:1.1,ch.z,18);
  if(watcher){ // being looked at: he freezes, and if they keep looking he runs off to a far chair
    ch.watchT=(ch.watchT||0)+dt;ch.moving=false;
    if(ch.watchT>1.1){const was=ch.sChase;sit(farChair());ch.sMoveT=Math.max(9,27-n*3);giggle(.12);
      tellGuard(watcher,was?'😁 You stared Smiler down! He ran back to hide on a chair...':'😁 You found Smiler! He ran off to hide on another chair...');}
    return;
  }
  ch.watchT=Math.max(0,(ch.watchT||0)-dt*.5);
  if(ch.sChase){
    const tg=gs.find(g=>g.pid===ch.target)||nearest(ch.x,ch.z);
    ch.sChaseT-=dt;ch.sRepath-=dt;
    if(ch.sRepath<=0){ch.sRepath=.4;ch.sPath=findPath(ch.x,ch.z,tg.x,tg.z,false)||[];}
    ch.moving=false;
    if(ch.sPath.length){const [tx,tz]=ch.sPath[0],dx=tx-ch.x,dz=tz-ch.z,dd=Math.hypot(dx,dz),mv=(2.1+n*.2)*dt;
      if(dd<=mv){ch.x=tx;ch.z=tz;ch.sPath.shift();}else{ch.x+=dx/dd*mv;ch.z+=dz/dd*mv;}if(dd>.01)ch.goalHead=Math.atan2(dx,dz);ch.moving=true;}
    if(guardDist(tg,ch.x,ch.z)<1){catchGuard('smiler',tg);sit(farChair());ch.sMoveT=Math.max(9,27-n*3);}
    else if(ch.sChaseT<=0||!ch.sPath.length&&!ch.moving)sit(farChair()); // gave up
    return;
  }
  // sitting: close by and someone has turned their back? sometimes he hops off and chases them
  const c=CHAIRS[ch.sChair]||CHAIRS[0],tg=nearest(c.x,c.z),dc=guardDist(tg,c.x,c.z);
  if(dc>3.2&&dc<13&&!inOffice(tg.x,tg.z)&&los(c.x,c.z,tg.x,tg.z)&&Math.random()<dt*(.08+n*.04)){
    Object.assign(ch,{sChase:true,target:tg.pid,sPath:[],sRepath:0,sChaseT:14});giggle(.14);
    tellGuard(tg,'😁 Smiler got off his chair and is chasing you! Look at him to freeze him!',3500);return;
  }
  ch.sMoveT-=dt;
  if(ch.sMoveT<=0){ // when nobody's looking, he moves to a chair closer to someone
    ch.sMoveT=Math.max(8,26-n*3)*(.8+Math.random()*.4);
    if(dc<3.2){catchGuard('smiler',tg);sit(farChair());return;}
    const closer=CHAIRS.map((cc2,i)=>({i,d:guardDist(tg,cc2.x,cc2.z)})).filter(o=>o.i!==ch.sChair&&o.d<dc-2);
    if(closer.length){
      const step=closer.filter(o=>o.d>dc*.45),pick=(step.length?step:closer)[(Math.random()*(step.length||closer.length))|0];
      if(pick.d<3.2){catchGuard('smiler',tg);sit(farChair());}else{sit(pick.i);if(pick.d<16)giggle(.06);}
    }
  }
}
function jumpboxAI(ch,dt){
  const n=S.night||1,v=VENTS[ch.vent];if(!v){ch.model.visible=false;return;}
  ch.model.visible=true;
  const gs=guards().filter(g=>!g.downed&&!g.inv);
  const front=[v.x+v.fx*.3,v.z+v.fz*.3];
  if(ch.jPopT>=0){ // popping out of the vent: everyone in front of it gets got
    ch.jPopT+=dt;ch.pop=ch.jPopT<1.3;ch.moving=ch.pop;
    if(!ch.jHit&&ch.jPopT>=.22){ch.jHit=true;
      const hit=gs.filter(g=>guardDist(g,v.x+v.fx*.45,v.z+v.fz*.45)<2.6);
      hit.forEach(g=>{ch.hitCD=0;catchGuard('jumpbox',g);});
      if(!hit.length){const near=gs.filter(g=>guardDist(g,v.x,v.z)<8);near.forEach(g=>tellGuard(g,'🎁 Jumpbox popped out... and missed you!',2000));}}
    if(ch.jPopT>1.6){ch.jPopT=-1;ch.pop=false;ch.moving=false;ch.jCool=6;ch.jNear=0;
      let nv=(Math.random()*VENTS.length)|0;if(nv===ch.vent)nv=(nv+1)%VENTS.length;ch.vent=nv;const w=VENTS[nv];ch.x=w.x+w.fx*.3;ch.z=w.z+w.fz*.3;}
    return;
  }
  ch.x=front[0];ch.z=front[1];ch.pop=false;ch.moving=false;
  if(ch.jCool>0){ch.jCool-=dt;return;}
  // someone standing right next to his rattling vent for too long? POP!
  const close=gs.some(g=>guardDist(g,v.x,v.z)<2.3);
  ch.jNear=close?ch.jNear+dt:Math.max(0,ch.jNear-dt);
  if(ch.jNear>Math.max(.7,1.9-n*.22)){ch.jPopT=0;ch.jHit=false;return;}
  ch.jMoveT-=dt;
  if(ch.jMoveT<=0){ // crawl to another vent (from Night 3 he often picks the one nearest someone)
    ch.jMoveT=Math.max(10,22-n*2.5)*(.8+Math.random()*.4);
    let nv;
    if(n>=3&&Math.random()<.5&&gs.length){const g=gs[(Math.random()*gs.length)|0];let bd=Infinity;VENTS.forEach((o,i)=>{const d=guardDist(g,o.x,o.z);if(i!==ch.vent&&d<bd&&d>3){bd=d;nv=i;}});}
    if(nv===undefined){nv=(Math.random()*VENTS.length)|0;if(nv===ch.vent)nv=(nv+1)%VENTS.length;}
    ch.vent=nv;ch.jNear=0;const w=VENTS[nv];ch.x=w.x+w.fx*.3;ch.z=w.z+w.fz*.3;
  }
}
// ── Playing as Eater, Smiler or Jumpbox ──
const playedBySomeone=id=>!!(chars[id]&&chars[id].model.visible); // shared, player-run copy is out
function nearestIdx(list,x,z){let bi=0,bd=Infinity;list.forEach((o,i)=>{const d=Math.hypot(o.x-x,o.z-z);if(d<bd){bd=d;bi=i;}});return bi;}
// Is a (remote) guard facing this spot? (we only know which way they're turned, not up/down)
function guardFaces(g,x,z,maxD){
  const dx=x-g.x,dz=z-g.z,d=Math.hypot(dx,dz);if(d>maxD||d<.01)return false;
  return (dx*-Math.sin(g.yaw)+dz*-Math.cos(g.yaw))/d>.8&&los(g.x,g.z,x,z);
}
// the chair or vent the player is aiming at (closest to the middle of the screen, within 30 m)
function aimedAt(list,cur){
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw);let best=-1,bs=-Infinity;
  list.forEach((o,i)=>{if(i===cur)return;const dx=o.x-P.x,dz=o.z-P.z,d=Math.hypot(dx,dz);if(d>30||d<.5)return;
    const dot=(dx*fx+dz*fz)/d;if(dot<.75)return;const sc=dot*3-d/30;if(sc>bs){bs=sc;best=i;}});
  return best;
}
function placeOnChair(i){S.myChair=i;const c=CHAIRS[i];P.x=c.x;P.z=c.z;}
function placeInVent(i){S.myVent=i;const v=VENTS[i];P.x=v.x+v.fx*.3;P.z=v.z+v.fz*.3;P.yaw=Math.atan2(-v.fx,-v.fz);}
// Q (or X on a controller) as Smiler / Jumpbox: hop to the chair / vent you're looking at
function animSpecialHop(){
  if(!S.running||S.animDead)return false;
  if(myAnimatronic==='smiler'){
    if((S.hopCD||0)>0){toast('😁 Catch your breath first...',1200);return true;}
    const i=aimedAt(CHAIRS,S.myChair);if(i<0){toast('😁 Look at a chair to hop onto it!',1800);return true;}
    placeOnChair(i);S.hopCD=2;P.yaw=CHAIRS[i].ry+Math.PI;giggle(.1);return true;
  }
  if(myAnimatronic==='jumpbox'){
    if(S.jbPop>0)return true;
    if((S.hopCD||0)>0){toast('🎁 Still crawling through the vents...',1200);return true;}
    const i=aimedAt(VENTS,S.myVent);if(i<0){toast('🎁 Look toward a vent to crawl over to it!',1800);return true;}
    placeInVent(i);S.hopCD=2;beep(140,.08,'square',.12);beep(110,.1,'square',.1);return true;
  }
  return false;
}
// click / E / A as Jumpbox: POP out of the vent
function animJumpboxPop(){
  if(myAnimatronic!=='jumpbox'||!S.running||S.animDead||S.jbPop>0||(S.popCD||0)>0)return;
  S.jbPop=1.3;S.popCD=3;
  [300,500,800,1200].forEach((f,i)=>setTimeout(()=>beep(f,.07,'triangle',.25),i*40));
}
function animSmilerFound(){
  if(myAnimatronic!=='smiler')return;
  const far=CHAIRS.map((c,i)=>i).filter(i=>i!==S.myChair);
  placeOnChair(far[(Math.random()*far.length)|0]);giggle(.1);
  toast('😁 A guard stared at you too long! You ran off to another chair.',2600);
}
// Draw the shared, player-run Eater / Smiler / Jumpbox on everyone's screen (after the normal animatronic placement)
function specialRender(dt){
  const t=performance.now()/1000;
  // everyone hears Eater's legs skittering when he's close
  const ea=chars.eater;
  if(ea&&ea.model.visible&&ea.moving&&!(isAnimatronicPlayer&&myAnimatronic==='eater')){
    const d=distP(ea.x,ea.z);if(d<12){ea.skT=(ea.skT||0)-dt;if(ea.skT<=0){ea.skT=.11;beep(2600+Math.random()*900,.012,'square',.05*(1-d/12));}}
  }
  const sm=chars.smiler;
  if(sm&&sm.model.visible){
    const m=sm.model,ci=nearestIdx(CHAIRS,sm.x,sm.z),c=CHAIRS[ci],sitting=Math.hypot(c.x-sm.x,c.z-sm.z)<.35;
    if(sitting){m.position.set(c.x,0,c.z);m.rotation.y=c.ry;smilerPose(m,false,0);}
    else{sm.walkT=(sm.walkT||0)+(sm.moving?dt*9:0);smilerPose(m,true,sm.moving?sm.walkT:0);}
    m.userData.head.rotation.z=Math.sin(t*1.1)*.12;
  }
  const jb=chars.jumpbox;
  if(jb&&jb.model.visible){
    const m=jb.model,u=m.userData,vi=nearestIdx(VENTS,jb.x,jb.z),v=VENTS[vi],out=!!jb.moving;
    jb.popS=Math.max(0,Math.min(1,(jb.popS||0)+(out?dt*6:-dt*3)));
    const s=Math.max(.08,jb.popS);
    m.position.set(v.x+v.fx*.45,0,v.z+v.fz*.45);m.rotation.y=v.ry;
    [u.box,u.spring,u.head].forEach(o=>o.visible=jb.popS>.02);
    u.spring.scale.y=s;u.head.position.y=.55+s*.9;
    // while hiding, his vent rattles and his eyes blink behind the grate
    const mine=isAnimatronicPlayer&&myAnimatronic==='jumpbox';
    v.eyes.visible=jb.popS<.02&&!mine&&Math.sin(t*3.3)>-.7;
    const d=distP(v.x,v.z);
    if(!mine&&jb.popS<.02&&d<9&&!isAnimatronicPlayer){v.gr.position.x=(Math.random()-.5)*.03*(1-d/9);jb.rattleT=(jb.rattleT||0)-dt;if(jb.rattleT<=0){jb.rattleT=.32;beep(120+Math.random()*60,.05,'square',.09*(1-d/9));}}
    else v.gr.position.x=0;
  }
}
// ═══════════ LEETRAP & MIL-MIL ═══════════
//  🐰 Leetrap sleeps on a giant throne in a secret room behind Laser Tag. Stay near him too long and he wakes up and chases you.
//  🎭 Mil-Mil hides in one big jack-in-the-box somewhere in the pizzeria. Stand next to it and press E to crank it; he pops out with a prize.
// Like Golden Keevy, each guard has their own (unless a player is playing as them).
const THRONE={x:50,z:58.7},LT={model:null,throne:null},MM={box:null,model:null};
const MILMIL_SPOTS=[[57,27,'Prize Corner'],[11,25.5,'Arcade'],[38,24,'Party Room'],[65,9,'Front Lobby'],[8,36,'Ball Pit'],[56,40,'Laser Tag'],[52,70+OZ,'Back Lot'],[84,10,'Grand Entrance Hall'],[46,72,'Mini Golf'],[27,51,'Basement']];
const MILMIL_CRANKS=10;
function buildLeetrapMilmil(){
  LT.throne=giantThrone();LT.throne.position.set(THRONE.x,0,THRONE.z);LT.throne.rotation.y=Math.PI;scene.add(LT.throne); // faces the door (north)
  LT.model=buildAnimatronic('leetrap');LT.model.visible=false;scene.add(LT.model);
  Lt.leetrap=new THREE.PointLight(0x99aa55,.7,9,1.5);Lt.leetrap.position.set(50,3.6,55);scene.add(Lt.leetrap);
  const sign=textPlane(2.6,.5,'DO NOT WAKE HIM',{bg:'#1a1a0a',color:'#a8b04a',size:42});sign.position.set(50,3.2,52.06);scene.add(sign);
  MM.box=milmilBox();MM.box.visible=false;scene.add(MM.box);
  MM.model=buildAnimatronic('milmil');MM.model.visible=false;scene.add(MM.model);
}
// Sitting on the throne (legs dangling off the giant seat) or standing to chase
function leetrapPose(m,sit,asleep){
  const u=m.userData;
  if(sit){u.legL.rotation.x=u.legR.rotation.x=-1.45;u.armL.rotation.set(-.55,0,-.12);u.armR.rotation.set(-.55,0,.12);u.head.rotation.x=asleep?.45:0;}
  else u.head.rotation.x=0;
}
function leetrapReset(){
  S.leetrap={mode:'sleep',wake:0,x:THRONE.x,z:THRONE.z-.2,head:Math.PI,path:[],repath:0,lost:0,snoreT:3,stun:0};
  const m=LT.model;if(m){m.visible=true;m.position.set(THRONE.x,-.08,THRONE.z-.2);m.rotation.y=Math.PI;leetrapPose(m,true,true);}
}
function milmilReset(){
  const sp=MILMIL_SPOTS[(Math.random()*MILMIL_SPOTS.length)|0];
  S.milmil={x:sp[0],z:sp[1],room:sp[2],cranks:0,crankCD:0,popT:-1,done:false};
  MM.box.visible=true;MM.box.position.set(sp[0],floorH(sp[0],sp[1]),sp[1]);MM.box.rotation.y=Math.random()*Math.PI*2;
  MM.box.userData.lid.rotation.x=0;MM.model.visible=false;
}
// E next to the box: give the crank a turn (it plays a little tune); enough turns and Mil-Mil pops out
const MM_TUNE=[523,587,659,698,659,587,523,440,494,523];
// In co-op there's one box for everyone: the host counts the cranks, and whoever gives the last turn gets the prize
const worldBrain=()=>MODE==='host'||MODE==='solo';
function milmilTry(){
  const m=S.milmil;if(!m||m.done||m.popT>=0||playedBySomeone('milmil'))return false;
  if(!nearAndFacing(m.x,m.z,2.1))return false;
  if(m.crankCD>performance.now())return true;
  m.crankCD=performance.now()+170;
  beep(MM_TUNE[m.cranks%MM_TUNE.length],.18,'triangle',.22);
  MM.box.userData.crank.rotation.x-=Math.PI/2.5;
  if(coopClient()){coopToHost({type:'WORLD_ACT',a:'crank'});m.cranks=Math.min(MILMIL_CRANKS-1,m.cranks+1);}
  else milmilCrank(null);
  return true;
}
function milmilCrank(g){ // host / solo: one more turn of the crank (g = the teammate who turned it, null = you)
  const m=S.milmil;if(!m||m.done||m.popT>=0)return;
  m.cranks++;
  if(m.cranks>=MILMIL_CRANKS){m.popT=0;m.winner=g?g.pid:null;[400,700,1100,1600].forEach((f,i)=>setTimeout(()=>beep(f,.08,'square',.25),i*45));}
}
function milmilPrize(){
  shopGiveTokens(25);
  const gifts=['ammo','heal'];if(!coopClient())gifts.push('power');
  const gift=gifts[(Math.random()*gifts.length)|0];let msg='';
  if(gift==='ammo'){gunHeld=true;gunAmmo+=6;updateGunHUD();msg='a gun with 6 bullets 🔫';}
  else if(gift==='heal'){playerHP=Math.min(maxHP(),playerHP+50);updatePlayerHPUI();msg='+50 health ❤️';}
  else{S.power=Math.min(100,S.power+15);msg='+15% power ⚡';}
  toast(`🎭 POP! Mil-Mil jumped out of his box! He gave you ${msg} and 25 Faz-Tokens!`,4500);
}
// A quick, friendly pop-up jumpscare (like the kid-mode ones) for a hit that doesn't end your night
function miniJumpscare(id){
  if(S.dead||S.downed)return;
  const fatal=playerHP-CATCH_DAMAGE<=0&&!(S.shield>0)&&!(S.armor>0);
  if(fatal){jumpscare(id);return;} // the normal friendly game-over jumpscare takes it from here
  const m=buildAnimatronic(id);m.userData.jsT=0;m.userData.friendly=true;camera.add(m);
  m.position.set(0,-m.userData.headY-.35,-2.4);
  sillySound();
  const ov=document.getElementById('js-overlay'),msg=document.getElementById('js-msg');
  msg.textContent=KID_MSG[id]||'BOO!';msg.style.color=(CHARS[id]||{}).color||'#fff';ov.className='';ov.style.display='block';
  const t0=performance.now();
  const step=()=>{
    const t=(performance.now()-t0)/1000;
    if(t>1.3||!m.parent){camera.remove(m);ov.style.display='none';return;}
    const k=Math.min(1,t/.35);m.position.z=-3.2+k*1.1;m.position.y=-m.userData.headY-.35+Math.abs(Math.sin(t*9))*.12;m.rotation.z=Math.sin(t*7)*.12;
    if(m.userData.armL){m.userData.armL.rotation.x=-2.6+Math.sin(t*10)*.4;m.userData.armR.rotation.x=-2.6-Math.sin(t*10)*.4;}
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  setTimeout(()=>jumpscare(id),350); // then the hit: lose some health
}
// The lights go out while you're looking at sleeping Leetrap... and when they come back on, his throne is empty
function leetrapBlackout(){
  let bo=document.getElementById('blackout');
  if(!bo){bo=document.createElement('div');bo.id='blackout';bo.style.cssText='position:fixed;inset:0;background:#000;z-index:900;pointer-events:none;opacity:0';document.body.appendChild(bo);}
  bo.style.transition='opacity .08s';bo.style.opacity=1;
  beep(110,.5,'sawtooth',.3,40);setTimeout(()=>beep(60,.3,'square',.2),200);
  setTimeout(()=>{LT.model.visible=false;},300);                                        // he slips away in the dark
  setTimeout(()=>{bo.style.transition='opacity .4s';bo.style.opacity=0;beep(700,.06,'square',.12);
    if(S.running&&!S.dead)toast('🐰 ...the throne is empty. Where did Leetrap go?',2600);},1700);
}
// Hitting Leetrap knocks him back for a few seconds
function leetrapShot(fx,fz,range,cone){
  const l=S.leetrap;if(!l||!LT.model||!LT.model.visible||l.mode==='sleep'||playedBySomeone('leetrap'))return false;
  const dx=l.x-P.x,dz=l.z-P.z,d=Math.hypot(dx,dz);
  if(d>range||(dx*fx+dz*fz)/d<Math.cos(cone))return false;
  if(coopClient())coopToHost({type:'WORLD_ACT',a:'lthit'});else l.stun=3;
  beep(140,.2,'sawtooth',.25);toast('🐰 Leetrap staggered back!',1500);return true;
}
// ── Leetrap & Mil-Mil each frame. The host (or a solo game) runs them; teammates just draw what the host says. ──
function extrasTick(dt){
  if(!S.leetrap||!S.milmil||!LT.model)return;
  if(worldBrain()&&S.running&&!S.dead)leetrapBrain(dt);
  leetrapDraw(dt);
  milmilTick(dt);
}
function leetrapBrain(dt){
  const l=S.leetrap,n=S.night||1;
  if(playedBySomeone('leetrap'))return;
  const gs=guards().filter(g=>!g.downed&&!g.inv);
  const nearest=(x,z)=>gs.reduce((b,g)=>!b||guardDist(g,x,z)<guardDist(b,x,z)?g:b,null);
  if(l.mode==='sleep'){
    l.x=THRONE.x;l.z=THRONE.z-.2;l.moving=false;
    const near=gs.filter(g=>guardDist(g,l.x,l.z)<6&&los(l.x,l.z-.8,g.x,g.z));
    const before=l.wake;l.wake=near.length?l.wake+dt:Math.max(0,l.wake-dt*.6);
    if(before<=.6&&l.wake>.6)near.forEach(g=>tellGuard(g,'🐰 Shh... Leetrap is sleeping. Don\'t stay too close!',2500));
    // someone looking at him from his room: sometimes the lights go out on them...
    const w=gs.find(g=>guardDist(g,l.x,l.z)<14&&(g.local?(!S.camUp&&playerCanSee(l.x,1.8,l.z,14)):guardFaces(g,l.x,l.z,14)));
    l.seenT=w?(l.seenT||0)+dt:0;
    if(w&&l.seenT>1.5&&Math.random()<dt*.35){
      l.seenT=0;l.mode='gone';l.goneT=2.4+Math.random()*2;l.victim=w.pid;
      if(w.local)leetrapBlackout();else coopSend(w.pid,{type:'WORLD_EVT',e:'blackout'});
    }else if(l.wake>2.6){
      const tg=nearest(l.x,l.z);
      Object.assign(l,{mode:'chase',x:THRONE.x,z:THRONE.z-1.1,path:[],repath:0,lost:0,target:tg?tg.pid:null});
      near.forEach(g=>tellGuard(g,'🐰 LEETRAP WOKE UP! RUN!',3000));
    }
  }else if(l.mode==='gone'){
    // the throne is empty... then he jumps out at whoever was watching, and goes back to his throne
    l.goneT-=dt;
    if(l.goneT<=0){
      const v=gs.find(g=>g.pid===l.victim);
      if(v){if(v.local)miniJumpscare('leetrap');else if(v.bot)cpuHurt(v,CATCH_DAMAGE,'leetrap');else coopSend(v.pid,{type:'WORLD_EVT',e:'mini',id:'leetrap'});}
      l.mode='sleep';l.wake=0;l.seenT=0;
    }
  }else{
    if(l.stun>0)l.stun-=dt;
    else if(l.mode==='chase'){
      const tg=gs.find(g=>g.pid===l.target)||nearest(l.x,l.z);
      if(!tg){l.mode='return';l.path=[];}
      else{
        const d=guardDist(tg,l.x,l.z),sees=d<16&&los(l.x,l.z,tg.x,tg.z);
        l.lost=sees?0:l.lost+dt;
        l.repath-=dt;if(l.repath<=0){l.repath=.4;l.path=findPath(l.x,l.z,tg.x,tg.z,false)||[];}
        if(d<1.05){if(chars.leetrap)chars.leetrap.hitCD=0;catchGuard('leetrap',tg);l.mode='return';l.path=[];}
        else if(l.lost>7||d>24){l.mode='return';l.path=[];}
      }
    }
    if(l.mode==='return'){
      if(!l.path.length)l.path=findPath(l.x,l.z,THRONE.x,THRONE.z-1.1,false)||[];
      if(Math.hypot(l.x-THRONE.x,l.z-(THRONE.z-1.1))<.4||!l.path.length){l.mode='sleep';l.wake=0;}
    }
    l.moving=false;
    if(l.stun<=0&&l.path.length){
      const [tx,tz]=l.path[0],dx=tx-l.x,dz=tz-l.z,dd=Math.hypot(dx,dz),mv=(l.mode==='chase'?2.25+n*.15:1.4)*dt;
      if(dd<=mv){l.x=tx;l.z=tz;l.path.shift();}else{l.x+=dx/dd*mv;l.z+=dz/dd*mv;}
      if(dd>.01)l.head=Math.atan2(dx,dz);l.moving=true;
    }
  }
}
function leetrapDraw(dt){
  const l=S.leetrap,lm=LT.model,t=performance.now()/1000;
  if(playedBySomeone('leetrap')||!S.running||l.mode==='gone'){lm.visible=false;return;}
  if(!worldBrain()&&l.nx!==undefined){const k=Math.min(1,dt*10);l.x+=(l.nx-l.x)*k;l.z+=(l.nz-l.z)*k;} // teammates: glide toward the host's position
  lm.visible=true;
  if(l.mode==='sleep'){
    lm.position.set(THRONE.x,-.08,THRONE.z-.2);lm.rotation.y=Math.PI;leetrapPose(lm,true,l.wake<1.2);
    lm.userData.eyeMat.emissiveIntensity=l.wake>1.2?2.4:.15; // eyes flicker open as he wakes
    l.snoreT=(l.snoreT||0)-dt;if(l.snoreT<=0&&distP(THRONE.x,THRONE.z)<14&&!isAnimatronicPlayer){l.snoreT=2.4;beep(70,.6,'sine',.12,55);}
  }else{
    if(l.stun>0)lm.userData.head.rotation.z=Math.sin(t*20)*.1;
    animModel(lm,dt,!!l.moving,9,l.mode==='chase'&&distP(l.x,l.z)<4);
    lm.position.set(l.x,floorH(l.x,l.z)+lm.userData.bob,l.z);lm.rotation.y=l.head;lm.userData.eyeMat.emissiveIntensity=2.4;
  }
}
function milmilTick(dt){
  const m=S.milmil,box=MM.box,mm=MM.model,t=performance.now()/1000;
  if(playedBySomeone('milmil')){mm.visible=false;return;} // a player is Mil-Mil tonight
  box.position.set(m.x,floorH(m.x,m.z),m.z);
  if(m.done&&m.popT<0){box.userData.lid.rotation.x=-1.9;mm.visible=false;}
  if(m.popT>=0){
    m.popT+=dt;
    box.userData.lid.rotation.x=-Math.min(1.9,m.popT*9);
    const up=Math.min(1,m.popT/.3),back=m.popT>6?Math.max(0,1-(m.popT-6)/1.2):1;
    mm.visible=up*back>.02;
    mm.position.set(m.x,floorH(m.x,m.z)-1.3+(up*back)*1.45,m.z);mm.rotation.y=Math.atan2(P.x-m.x,P.z-m.z);
    mm.userData.armL.rotation.set(-2.6+Math.sin(t*6)*.3,0,-.3);mm.userData.armR.rotation.set(-2.6-Math.sin(t*6)*.3,0,.3); // waving
    mm.userData.head.rotation.z=Math.sin(t*3)*.25;
    // the prize goes to whoever gave the last turn of the crank
    if(worldBrain()&&m.popT>=.35&&m.popT-dt<.35){if(!m.winner)milmilPrize();else coopSend(m.winner,{type:'WORLD_EVT',e:'prize'});}
    if(m.popT>7.4){m.popT=-1;m.done=true;mm.visible=false;box.userData.lid.rotation.x=-1.9;}
  }
}
function friendsHideAll(){Object.values(FR).forEach(m=>{if(m)m.visible=false;});VENTS.forEach(v=>{v.eyes.visible=false;v.gr.position.x=0;});}
const distP=(x,z)=>Math.hypot(x-P.x,z-P.z);
function farCell(minD){let best=null;for(let i=0;i<40;i++){const c=friendCells[(Math.random()*friendCells.length)|0];if(!c)break;best=c;if(distP(cc(c[0]),cc(c[1]))>=minD)break;}return best||[12,4];}
function friendsReset(keep){
  friendsHideAll();
  if(!FR.eater)return;
  leetrapReset();milmilReset();bossReset(keep);
  const n=S.night||1;
  let far=CHAIRS.map((c,i)=>i).filter(i=>Math.hypot(CHAIRS[i].x-25,CHAIRS[i].z-35)>20);
  S.smiler={chair:far[(Math.random()*far.length)|0]||0,moveT:Math.max(9,27-n*3),watchT:0,started:15};
  S.jumpbox={vent:(Math.random()*VENTS.length)|0,moveT:12,nearT:0,popT:-1,hit:false,rattleT:0,cool:0};
  if(!friendsTipShown){friendsTipShown=true;
    setTimeout(()=>{if(S.running)toast("😁 Smiler hides on the chairs. Look at him (or spot him on the cameras) to send him away!",4500);},9000);
    setTimeout(()=>{if(S.running)toast("🎁 Hear a vent rattling? Jumpbox is inside. Don't stand next to it!",4500);},15000);
    setTimeout(()=>{if(S.running)toast("🕷️ Eater crawls the halls. Shine your flashlight at him to scare him off!",4500);},21000);
  }
}
// Can the player see this spot right now, with their own eyes or on the camera they're watching?
const _fr=new THREE.Frustum(),_frM=new THREE.Matrix4(),_frV=new THREE.Vector3();
function playerCanSee(x,y,z,maxD){
  if(S.camUp){
    const cm=CAMS[S.activeCam];if(!cm)return false;
    secCam.updateMatrixWorld();_frM.multiplyMatrices(secCam.projectionMatrix,secCam.matrixWorldInverse);_fr.setFromProjectionMatrix(_frM);
    return _fr.containsPoint(_frV.set(x,y,z))&&Math.hypot(x-cm.p[0],z-cm.p[2])<maxD+8&&los(cm.p[0],cm.p[2],x,z);
  }
  const dx=x-P.x,dz=z-P.z,d=Math.hypot(dx,dz);if(d>maxD)return false;
  if(d<1.5)return true;
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw);if((dx*fx+dz*fz)/d<.8)return false;
  return los(P.x,P.z,x,z);
}
function giggle(v=.15){[880,1100,990,1320].forEach((f,i)=>setTimeout(()=>beep(f,.07,'triangle',v),i*80));}
function friendsTick(dt){
  if(!FR.smiler||!S.smiler)return;
  FR.eater.visible=false; // Eater is now one shared character run through the normal animatronic system (eaterAI)
  if(!S.running||S.dead||isAnimatronicPlayer){if(!S.running||isAnimatronicPlayer)friendsHideAll();return;}
  const n=S.night||1,down=!!S.downed;
  // ── Smiler ──
  const sm=S.smiler,smm=FR.smiler;
  if(!CHAIRS[sm.chair])sm.chair=0;
  const farChair=()=>{const far=CHAIRS.map((c,i)=>i).filter(i=>distP(CHAIRS[i].x,CHAIRS[i].z)>18&&i!==sm.chair);return far.length?far[(Math.random()*far.length)|0]:sm.chair;};
  if(playedBySomeone('smiler'))smm.visible=false;
  else if(sm.started>0){sm.started-=dt;smm.visible=false;}
  else if(sm.chase){
    // Smiler got off his chair and is coming for you. He freezes whenever you look at him.
    smm.visible=true;smm.userData.head.rotation.z=Math.sin(performance.now()/900)*.12;
    const seen=!down&&playerCanSee(sm.x,1.3,sm.z,18);
    sm.chaseT-=dt;
    if(seen){sm.watchT+=dt;smilerPose(smm,true,0);
      if(sm.watchT>1.1){sm.watchT=0;sm.chase=false;sm.chair=farChair();sm.moveT=Math.max(9,27-n*3);giggle(.12);toast('😁 You stared Smiler down! He ran back to hide on a chair...',2500);}}
    else{
      sm.watchT=Math.max(0,sm.watchT-dt*.5);
      sm.repath-=dt;if(sm.repath<=0){sm.repath=.4;sm.path=findPath(sm.x,sm.z,P.x,P.z,false)||[];}
      let moving=false;
      if(sm.path.length){const [tx,tz]=sm.path[0],dx=tx-sm.x,dz=tz-sm.z,dd=Math.hypot(dx,dz),mv=(2.1+n*.2)*dt;
        if(dd<=mv){sm.x=tx;sm.z=tz;sm.path.shift();}else{sm.x+=dx/dd*mv;sm.z+=dz/dd*mv;}
        if(dd>.01)sm.head=Math.atan2(dx,dz);moving=true;}
      sm.walkT+=dt*9;smilerPose(smm,true,moving?sm.walkT:0);
      if(distP(sm.x,sm.z)<1&&!down){jumpscare('smiler');sm.chase=false;sm.chair=farChair();sm.moveT=Math.max(9,27-n*3);}
      else if(sm.chaseT<=0||!sm.path.length&&!moving){sm.chase=false;sm.chair=farChair();} // gave up
    }
    smm.position.set(sm.x,floorH(sm.x,sm.z),sm.z);smm.rotation.y=sm.head;
  }
  else{
    const ch=CHAIRS[sm.chair];smm.visible=true;smm.position.set(ch.x,0,ch.z);smm.rotation.y=ch.ry;smilerPose(smm,false,0);
    smm.userData.head.rotation.z=Math.sin(performance.now()/900)*.12; // slow creepy head tilt
    const seen=!down&&playerCanSee(ch.x,1.1,ch.z,18);
    if(seen){sm.watchT+=dt;if(sm.watchT>1.1){ // found him: off he goes to a far-away chair
      sm.watchT=0;giggle(.12);toast('😁 You found Smiler! He ran off to hide on another chair...',2500);
      sm.chair=farChair();sm.moveT=Math.max(9,27-n*3);}}
    else sm.watchT=Math.max(0,sm.watchT-dt*.5);
    // close by, you've turned your back, and he can see you: sometimes he hops off the chair and chases you
    const dc=distP(ch.x,ch.z);
    if(!seen&&!down&&dc>3.2&&dc<13&&!inOffice(P.x,P.z)&&los(ch.x,ch.z,P.x,P.z)&&Math.random()<dt*(.08+n*.04)){
      Object.assign(sm,{chase:true,x:ch.x,z:ch.z,head:ch.ry,path:[],repath:0,chaseT:14,walkT:0,watchT:0});
      giggle(.14);if(!sm.chaseTold){sm.chaseTold=true;toast('😁 Smiler got off his chair and is chasing you! Look at him to freeze him!',3500);}
    }
    sm.moveT-=dt;
    if(sm.moveT<=0&&!seen&&!down){
      sm.moveT=Math.max(8,26-n*3)*(.8+Math.random()*.4);
      const cur=distP(ch.x,ch.z);
      const closer=CHAIRS.map((c,i)=>({i,d:distP(c.x,c.z)})).filter(o=>o.i!==sm.chair&&o.d<cur-2);
      if(cur<3.2){ // already right next to you and you didn't look: SMILE!
        jumpscare('smiler');const far=CHAIRS.map((c,i)=>i).filter(i=>distP(CHAIRS[i].x,CHAIRS[i].z)>18);sm.chair=far.length?far[(Math.random()*far.length)|0]:sm.chair;
      }else if(closer.length){
        const step=closer.filter(o=>o.d>cur*.45);const pick=(step.length?step:closer)[(Math.random()*(step.length||closer.length))|0];
        if(pick.d<3.2){jumpscare('smiler');const far=CHAIRS.map((c,i)=>i).filter(i=>distP(CHAIRS[i].x,CHAIRS[i].z)>18);sm.chair=far.length?far[(Math.random()*far.length)|0]:sm.chair;}
        else{sm.chair=pick.i;if(pick.d<16)giggle(.06);}
      }
    }
  }
  // ── Jumpbox ──
  const jb=S.jumpbox,jm=FR.jumpbox,v=VENTS[jb.vent];
  if(!v)return;
  if(playedBySomeone('jumpbox')){jm.visible=false;return;} // a player is in the vents (specialRender shows them)
  VENTS.forEach(o=>{if(o!==v){o.eyes.visible=false;o.gr.position.x=0;}});
  if(jb.cool>0){jb.cool-=dt;v.eyes.visible=false;}
  if(jb.popT>=0){
    jb.popT+=dt;
    const ext=Math.min(1,jb.popT/.2),back=jb.popT>1.2?Math.max(0,1-(jb.popT-1.2)/.3):1,s=Math.max(.08,ext*back);
    jm.userData.spring.scale.y=s;jm.userData.head.position.y=.55+s*.9;jm.userData.crank.rotation.x+=dt*20;
    if(!jb.hit&&jb.popT>=.22){jb.hit=true;if(distP(jm.position.x,jm.position.z)<2.6&&!down)jumpscare('jumpbox');else toast('🎁 Jumpbox popped out... and missed you!',2000);}
    if(jb.popT>1.55){jb.popT=-1;jm.visible=false;jb.cool=6;jb.nearT=0;
      let nv=(Math.random()*VENTS.length)|0;if(nv===jb.vent)nv=(nv+1)%VENTS.length;jb.vent=nv;}
    return;
  }
  if(jb.cool>0)return;
  v.eyes.visible=Math.sin(performance.now()/300)>-.7; // blinking eyes behind the grate
  const d=distP(v.x,v.z);
  if(d<9){ // rattle!
    v.gr.position.x=(Math.random()-.5)*.03*(1-d/9);
    jb.rattleT-=dt;if(jb.rattleT<=0){jb.rattleT=.32;beep(120+Math.random()*60,.05,'square',.09*(1-d/9));}
  }else v.gr.position.x=0;
  if(d<2.3&&!down&&!S.camUp){
    jb.nearT+=dt;
    if(jb.nearT>Math.max(.7,1.9-n*.22)){ // POP!
      jb.popT=0;jb.hit=false;jm.visible=true;v.eyes.visible=false;
      jm.position.set(v.x+v.fx*.45,0,v.z+v.fz*.45);jm.rotation.y=v.ry;
      [300,500,800,1200].forEach((f,i)=>setTimeout(()=>beep(f,.07,'triangle',.25),i*40));
    }
  }else jb.nearT=Math.max(0,jb.nearT-dt);
  jb.moveT-=dt;
  if(jb.moveT<=0){
    jb.moveT=Math.max(10,22-n*2.5)*(.8+Math.random()*.4);
    let nv;
    if(n>=3&&Math.random()<.5){let bd=Infinity;VENTS.forEach((o,i)=>{const dd=distP(o.x,o.z);if(i!==jb.vent&&dd<bd&&dd>3){bd=dd;nv=i;}});}
    if(nv===undefined){nv=(Math.random()*VENTS.length)|0;if(nv===jb.vent)nv=(nv+1)%VENTS.length;}
    jb.vent=nv;jb.nearT=0;
  }
}

// ═══════════ THE NEW WINGS: entrance hall, bowling, theater, bumper cars, food court, mini golf,
//            costume room, the Boss's office, and a statue of Keevy in the security office ═══════════
const OFFICE_STATUE={x:28.9,z:36.7};
const BOSS={x:84,z:72.6},BOSS_BTN={x:83,z:70.7};
function wingLight(key,col,x,z,i){Lt[key]=new THREE.PointLight(col,i||.8,14,1.5);Lt[key].position.set(x,3.6,z);scene.add(Lt[key]);}
function floorPatch(x0,z0,x1,z1,mat,y){const p=mesh(new THREE.PlaneGeometry(x1-x0,z1-z0),mat,(x0+x1)/2,y||.012,(z0+z1)/2,scene);p.rotation.x=-Math.PI/2;return p;}
function wallSign(text,x,y,z,ry,w,opt){const s=textPlane(w||5,(w||5)*.16,text,Object.assign({bg:'#140022',color:'#ffdd33',border:'#ff66aa',glow:true},opt||{}));s.position.set(x,y,z);s.rotation.y=ry||0;scene.add(s);return s;}
function buildNewWings(){
  buildNewWings.spin=[];
  // ── a bronze statue of Keevy on a marble pedestal, in the corner of the security office ──
  const bronze=new THREE.MeshStandardMaterial({color:0x8a6236,metalness:.75,roughness:.38});
  const st=buildAnimatronic('keevy');st.traverse(o=>{if(o.isMesh)o.material=bronze;});
  st.scale.setScalar(.62);st.position.set(OFFICE_STATUE.x,.55,OFFICE_STATUE.z);st.rotation.y=Math.atan2(25-OFFICE_STATUE.x,34-OFFICE_STATUE.z);scene.add(st);
  mesh(G.cyl(.5,.56,.55,20),M(0xe8e4dc,{roughness:.25,metalness:.1}),OFFICE_STATUE.x,.275,OFFICE_STATUE.z,scene);
  const pl=textPlane(.6,.16,'KEEVY',{bg:'#2a1a00',color:'#ffd34d',size:60});pl.position.set(OFFICE_STATUE.x-.35,.32,OFFICE_STATUE.z-.38);pl.rotation.y=Math.atan2(25-OFFICE_STATUE.x,34-OFFICE_STATUE.z);scene.add(pl);
  // ── Grand Entrance Hall (x 70-88, z 2-14): red carpet from the new front doors ──
  floorPatch(70,6.6,88,9.4,M(0x8a1020,{roughness:.95}));
  wallSign("★ GRAND ENTRANCE ★",79,3.4,2.06,0,7);
  [[72,3],[86,3],[72,13],[86,13]].forEach(([x,z])=>{mesh(G.cyl(.3,.24,.5,12),M(0x6b3a1e),x,.25,z,scene);mesh(G.sph(.45,10),M(0x1f6a2a,{roughness:.8}),x,.85,z,scene).scale.y=1.3;});
  wingLight('grandhall',0xffe0b0,79,8);
  // ── Bowling Alley (x 72-88, z 16-32): four glossy lanes, gutters and pins ──
  const woodTex=canvasTex(64,256,(g,W,H)=>{for(let i=0;i<8;i++){g.fillStyle=`rgb(${190+Math.random()*30|0},${140+Math.random()*25|0},${80+Math.random()*20|0})`;g.fillRect(i*8,0,8,H);g.fillStyle='rgba(0,0,0,.25)';g.fillRect(i*8,0,1,H);}
    g.fillStyle='#5a2a14';for(let k=0;k<5;k++){g.beginPath();g.moveTo(16+k*8,H*.3);g.lineTo(20+k*8,H*.36);g.lineTo(12+k*8,H*.36);g.fill();}});
  const laneM=M(0xffffff,{map:woodTex,roughness:.15,metalness:.1});
  [74,78,82,86].forEach(x=>{
    floorPatch(x-1.1,17,x+1.1,31.4,laneM,.015);
    [-1,1].forEach(s=>floorPatch(x+s*1.25-.15,17,x+s*1.25+.15,31.4,M(0x1a1a1e),.014));
    for(let row=0;row<4;row++)for(let k=0;k<=row;k++){const px=x+(k-row/2)*.3,pz=29.6+row*.26;
      mesh(G.cyl(.05,.07,.38,10),M(0xf4f4f4,{roughness:.3}),px,.2,pz,scene);mesh(G.cyl(.052,.052,.05,10),M(0xcc1122),px,.27,pz,scene);}
  });
  for(let i=0;i<6;i++)mesh(G.sph(.12,14),M([0x2244cc,0xcc2244,0x22aa55,0x9933cc,0xffaa00,0x111111][i],{roughness:.15,metalness:.3}),73+i*.4,1,17.4,scene);
  mesh(G.box(3,.9,.6),M(0x333340),74.5,.45,17.3,scene); // ball rack
  wallSign('🎳 KEEVY LANES 🎳',80,3.3,31.94,Math.PI,7,{bg:'#001a33',color:'#33ccff',border:'#ff44cc'});
  wingLight('bowling',0xcfe0ff,80,24);
  // ── Theater (x 70-88, z 34-54): a little stage with red curtains (the seats are chairs Smiler can sit in) ──
  mesh(G.box(14,.9,4),M(0x2a1430,{roughness:.8}),79,.45,53,scene);
  mesh(G.box(14.2,.12,.2),M(0xd4a017,{metalness:.8,roughness:.3}),79,.92,51.05,scene);
  const curTex=canvasTex(256,64,(g,w,h)=>{for(let x=0;x<w;x++){const v=Math.floor(60+50*Math.sin(x*.25));g.fillStyle=`rgb(${v+60},${(v*.1)|0},${(v*.15)|0})`;g.fillRect(x,0,1,h);}},3,1);
  const cur=mesh(new THREE.PlaneGeometry(14,3.4),M(0xffffff,{map:curTex,roughness:1,metalness:0}),79,2.6,53.92,scene);cur.rotation.y=Math.PI;
  wallSign("KEEVY'S THEATER",79,4.25,53.9,Math.PI,6);
  wingLight('theater',0xff99cc,79,46,.9);
  // ── Bumper Cars (x 70-88, z 56-66) ──
  floorPatch(71,57,87,65,M(0x16161c,{roughness:.6,metalness:.4}));
  [[71,57,87,57],[71,65,87,65],[71,57,71,65],[87,57,87,65]].forEach(([x0,z0,x1,z1])=>{const L=Math.hypot(x1-x0,z1-z0)||1;const b=mesh(G.box(x1===x0?.3:L,.5,z1===z0?.3:L),M(0xffcc22,{roughness:.4}),(x0+x1)/2,.25,(z0+z1)/2,scene);});
  const bcols=[0xff3355,0x33aaff,0x44dd66,0xffaa22,0xaa55ff];
  bcols.forEach((col,i)=>{const car=new THREE.Group();car.position.set(74+i*3.1,0,59+(i%2)*3.5);car.rotation.y=i*1.3;scene.add(car);
    mesh(guardRoundedBox(1.2,.45,1.6,.18),M(col,{roughness:.3,metalness:.2}),0,.42,0,car);
    mesh(new THREE.TorusGeometry(.75,.08,8,24),M(0x111111),0,.25,0,car).rotation.x=Math.PI/2;
    mesh(G.box(.8,.4,.1),M(0x222222),0,.75,.5,car);mesh(G.cyl(.02,.02,3.8,6),M(0x999999,{metalness:.8}),0,2.5,.6,car);});
  wallSign('⚡ BUMPER CARS ⚡',79,3.3,56.06,0,6,{bg:'#1a1a00',color:'#ffee33',border:'#33aaff'});
  wingLight('bumper',0xffeeaa,79,61);
  // ── Food Court (x 2-20, z 62-74) ──
  mesh(G.box(9,1.1,1),M(0xb02a2a,{roughness:.5}),10,.55,73.2,scene);mesh(G.box(9.1,.06,1.1),M(0xeeeeee,{roughness:.3}),10,1.13,73.2,scene);
  wallSign('🍕 PIZZA · 🥤 DRINKS · 🎂 CAKE',10,3.2,73.94,Math.PI,8,{bg:'#2a0a00',color:'#ffcc33',border:'#ff5533'});
  wingLight('foodcourt',0xffd9a0,10,67);
  // ── Mini Golf (x 34-68, z 62-74): green fairways, flags and a spinning windmill ──
  const grass=M(0x2f8a3a,{roughness:.9});
  [[35,63,47,67],[49,69,61,73],[58,63,67,67]].forEach(([x0,z0,x1,z1],i)=>{floorPatch(x0,z0,x1,z1,grass,.015);
    const hx=x1-1.2,hz=(z0+z1)/2;mesh(G.cyl(.12,.12,.02,16),M(0x050505),hx,.03,hz,scene);
    mesh(G.cyl(.015,.015,1.2,6),M(0xdddddd),hx,.6,hz,scene);const fl=mesh(G.box(.35,.22,.01),M([0xff2233,0xffcc22,0x2266ff][i]),hx+.18,1.08,hz,scene);});
  const mill=new THREE.Group();mill.position.set(54,0,65);scene.add(mill);
  mesh(G.cyl(.6,.9,2.6,8),M(0xd8c8a8,{roughness:.8}),0,1.3,0,mill);mesh(G.cone(.9,.8,8),M(0x8a2a1a),0,3,0,mill);
  const blades=new THREE.Group();blades.position.set(0,2.2,.95);mill.add(blades);
  for(let i=0;i<4;i++){const b=mesh(G.box(.25,1.5,.04),M(0xffffff),0,.75,0);const h=new THREE.Group();h.rotation.z=i*Math.PI/2;h.add(b);blades.add(h);}
  buildNewWings.spin.push(()=>{blades.rotation.z+=.02;});
  wallSign('⛳ MINI GOLF ⛳',51,3.3,62.06,0,6,{bg:'#002a10',color:'#66ff88',border:'#ffcc33'});
  wingLight('golf',0xe0ffd0,51,68);
  // ── Costume Room (x 22-32, z 62-74): mannequins in the shop's costumes, racks and a mirror ──
  wallSign('🎭 COSTUME ROOM 🎭',27,3.3,62.06,0,5.5,{bg:'#2a0030',color:'#ff99ff',border:'#ffcc33'});
  const outfits=['vampire','pirate','space','knight','wizard','clown','chef','dino','superhero','crewmate'].filter(id=>SHOP_ITEMS[id]);
  outfits.forEach((id,i)=>{
    const row=i<5?0:1,k=i%5,x=23.2+k*2,z=row?72.2:65.4;
    const mq=buildGuardAvatar('mannequin'+i,SHOP_ITEMS[id].name,id,0x334466,true);mq.position.set(x,.18,z);mq.rotation.y=row?0:Math.PI;scene.add(mq);
    mesh(G.cyl(.4,.45,.18,16),M(0x2a2a30,{metalness:.5}),x,.09,z,scene);
    const tag=textPlane(1.4,.25,SHOP_ITEMS[id].name,{bg:'#1a0020',color:'#ffccff',size:40});tag.position.set(x,2.15,z);tag.rotation.y=row?Math.PI:0;scene.add(tag);
  });
  mesh(G.box(.06,2.2,1.4),M(0xccd6e0,{metalness:1,roughness:.05}),31.9,1.2,68.5,scene); // mirror
  wingLight('costume',0xffd0ff,27,68,.7);
  // ── The Boss's Office (x 70-88, z 68-74) ──
  mesh(G.box(4,.08,1.4),M(0x3a2010,{roughness:.5}),84,.82,70.8,scene);mesh(G.box(3.8,.78,1.2),M(0x2a1608),84,.4,70.8,scene);
  mesh(G.box(.9,.6,.1),M(0x111111),84.8,1.15,71.2,scene);
  const np=textPlane(1,.22,'THE BOSS',{bg:'#2a1a00',color:'#ffd34d',size:46});np.position.set(84,.95,70.08);np.rotation.y=Math.PI;scene.add(np);
  wallSign("BOSS'S OFFICE · KNOCK FIRST",79,3.2,68.06,0,6,{bg:'#1a1208',color:'#ffd34d',border:'#8a6a2a'});
  [[72,73],[76,73]].forEach(([x,z])=>{mesh(G.box(1.4,2.2,.6),M(0x4a4a50,{metalness:.6}),x,1.1,z,scene);}); // filing cabinets
  const boss=buildGuardAvatar('boss','The Boss',null,0x2a2a3a,true);boss.position.set(BOSS.x,0,BOSS.z);boss.rotation.y=0;scene.add(boss);
  const tie=mesh(G.box(.06,.32,.02),M(0xaa1122),0,1.3,-.13,boss);
  const mark=textPlane(.5,.5,'!',{bg:'#ffcc00',color:'#111',size:300,glow:true});mark.position.set(0,2.25,0);boss.add(mark);
  BQ.boss=boss;BQ.mark=mark;
  // after the dream, the Boss is gone... and a strange red button sits on his desk
  const btn=new THREE.Group();btn.position.set(BOSS_BTN.x,.86,BOSS_BTN.z);btn.visible=false;scene.add(btn);
  mesh(G.cyl(.16,.18,.08,20),M(0xd4a017,{metalness:.85,roughness:.25}),0,.04,0,btn);
  btn.userData.cap=mesh(G.cyl(.11,.12,.08,20),new THREE.MeshStandardMaterial({color:0xff1122,emissive:0xff1122,emissiveIntensity:1.2,roughness:.3}),0,.11,0,btn);
  BQ.button=btn;
  buildNewWings.spin.push(()=>{if(BQ.mark&&BQ.mark.visible){BQ.mark.position.y=2.25+Math.sin(performance.now()/300)*.06;BQ.mark.quaternion.copy(camera.quaternion);}});
  wingLight('bossoffice',0xffe8c0,82,71,.7);
}

// ═══════════ THE BOSS'S QUEST: find his 3 lost tapes ... and the dream ═══════════
const BQ={boss:null,mark:null,tapes:[],cut:null,deco:[]};
const TAPE_SPOTS=[[12.5,17.5],[2.5,13.5],[47.5,33.5],[40.5,19.5],[50.5,29.5],[67.5,49.5],[15.5,42.5],[50.5,4.5],[13.5,18.5],
  [86.5,17.5],[71.5,45.5],[87.5,63.5],[3.5,73.5],[67.5,63.5],[16.4,26],[33.6,20],[27,70]];
// keep=true when going on to the next night: the Boss's quest carries over (tapes you found stay found,
// the rest stay where they're hidden, and he remembers how far you got). A new game or a retry starts it fresh.
function bossReset(keep){
  skyEnd();
  // tidy up anything a cutscene left behind if the night ended in the middle of one
  if(BQ.cut){if(BQ.cut.gang)BQ.cut.gang.forEach(g=>scene.remove(g.m));if(BQ.cut.golden)scene.remove(BQ.cut.golden);BQ.cut=null;}
  BQ.deco.forEach(m=>scene.remove(m));BQ.deco=[];
  const o=document.getElementById('cut-overlay');if(o)o.style.opacity=0;
  cutBars(false);['hud','controls'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.visibility='';});
  if(BQ.boss)BQ.boss.scale.setScalar(1);
  if(keep&&BQ.state){
    S.boss=BQ.state;S.boss.talkCD=0;
    BQ.tapes.forEach(t=>{if(!t.got&&!t.mesh.parent)scene.add(t.mesh);});
    if(BQ.boss)BQ.boss.visible=S.boss.stage==='new'||S.boss.stage==='quest';
    if(BQ.mark)BQ.mark.visible=BQ.boss&&BQ.boss.visible;
    if(S.boss.stage==='quest'&&S.boss.found>0)setTimeout(()=>{if(S.running&&!isAnimatronicPlayer)toast(`📼 You still have ${S.boss.found}/3 of the Boss's tapes from last night!`,3500);},2500);
  }else{
    BQ.tapes.forEach(t=>scene.remove(t.mesh));BQ.tapes=[];
    S.boss=BQ.state={stage:'new',found:0,talkCD:0};
    if(BQ.boss)BQ.boss.visible=true;
    if(BQ.mark)BQ.mark.visible=true;
  }
  if(BQ.button)BQ.button.visible=false;
  bossDialog(null);
}
function tapeModel(){
  const g=new THREE.Group();
  mesh(G.box(.42,.08,.24),M(0x111114,{roughness:.4}),0,0,0,g);
  mesh(G.box(.3,.085,.12),M(0xffcc33,{emissive:0x553300,emissiveIntensity:.6}),0,0,0,g);
  [-1,1].forEach(s=>mesh(G.cyl(.04,.04,.09,12),M(0xeeeeee),s*.09,0,0,g));
  const glow=new THREE.Mesh(new THREE.PlaneGeometry(.9,.9),new THREE.MeshBasicMaterial({map:keyGlowTex(),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));g.add(glow);g.userData.glow=glow;
  return g;
}
// a speech box along the bottom of the screen
function bossDialog(text,who='THE BOSS',ms=4500){
  let d=document.getElementById('npc-dialog');
  if(!d){d=document.createElement('div');d.id='npc-dialog';d.style.cssText='position:fixed;left:50%;bottom:90px;transform:translateX(-50%);max-width:min(680px,90vw);z-index:960;background:rgba(10,8,4,.92);border:2px solid #ffd34d;border-radius:12px;padding:12px 18px;color:#fff;font:bold 15px/1.4 "Courier New",monospace;display:none;box-shadow:0 0 24px #000';document.body.appendChild(d);}
  clearTimeout(bossDialog.t);
  if(!text){d.style.display='none';return;}
  d.innerHTML=`<div style="color:#ffd34d;font-size:12px;letter-spacing:2px;margin-bottom:4px">${who}</div>`+text;d.style.display='block';
  if(ms)bossDialog.t=setTimeout(()=>d.style.display='none',ms);
  try{if(window.speechSynthesis&&who==='THE BOSS'){const u=new SpeechSynthesisUtterance(text.replace(/<[^>]+>/g,''));u.pitch=.7;u.rate=.95;speechSynthesis.cancel();speechSynthesis.speak(u);}}catch(e){}
}
// E next to the Boss
function bossTry(){
  const b=S.boss;if(!b||isAnimatronicPlayer)return false;
  // the red button on the empty desk (only after the first cutscene)
  if(b.stage==='done'&&!BQ.cut&&BQ.button&&nearAndFacing(BOSS_BTN.x,BOSS_BTN.z,2.4)){
    if(b.talkCD>performance.now())return true;b.talkCD=performance.now()+1500;
    if(coopClient())coopToHost({type:'WORLD_ACT',a:'button'});else bossButton(null);
    return true;
  }
  if(!BQ.boss||!BQ.boss.visible)return false;
  if(!nearAndFacing(BOSS.x,BOSS.z,3.6))return false;
  if(b.talkCD>performance.now())return true;b.talkCD=performance.now()+900;
  if(coopClient())coopToHost({type:'WORLD_ACT',a:'boss'}); // the host keeps track of the quest for the whole team
  else bossTalk(null);
  return true;
}
// host / solo: someone talked to the Boss (g = that teammate, null = you)
function bossTalk(g){
  const b=S.boss,say=(t,ms)=>{if(!g)bossDialog(t,undefined,ms);else coopSend(g.pid,{type:'WORLD_EVT',e:'dialog',t,ms});};
  if(b.stage==='new'){
    b.stage='quest';
    const pool=TAPE_SPOTS.slice();
    for(let i=0;i<3;i++){const [x,z]=pool.splice((Math.random()*pool.length)|0,1)[0];const m=tapeModel();m.position.set(x,.8,z);scene.add(m);BQ.tapes.push({x,z,mesh:m,got:false});}
    say("Oh, thank goodness, a night guard! Those animatronics ran off with my <b>3 VHS tapes</b>. They're hidden somewhere in the pizzeria. Can you bring them back to me?",7000);
    if(g)coopToastAll(`📼 ${g.name} is helping the Boss find his 3 lost tapes!`);
    questHud();
  }else if(b.stage==='quest'){
    if(b.found<3)say(`You've found ${b.found} of my 3 tapes. Keep looking, they're glowing gold!`);
    else{ // everyone gets the cutscene
      b.stage='done';mpBroadcast({type:'WORLD_EVT',e:'cut'});
      if(!isAnimatronicPlayer&&S.running&&!S.dead)startDreamCutscene();
    }
  }else if(b.stage==='done')say('Thanks again, guard.');
}
function questHud(){
  let el=document.getElementById('quest-hud');
  if(!el){el=document.createElement('div');el.id='quest-hud';el.style.cssText='position:fixed;top:112px;right:16px;z-index:40;padding:5px 11px;border:2px solid #ffcc33;border-radius:8px;background:rgba(30,20,0,.75);color:#ffcc33;font:bold 15px "Courier New",monospace';document.body.appendChild(el);}
  const b=S.boss,show=S.running&&b&&b.stage==='quest'&&!isAnimatronicPlayer;
  el.style.display=show?'block':'none';
  if(show)el.textContent=b.found>=3?"📼 All 3 tapes! Take them to the Boss":`📼 Boss's tapes ${b.found}/3`;
}
function bossTick(dt){
  const b=S.boss;if(!b)return;
  if(BQ.sky){skyTick(dt);return;}
  if(BQ.cut){if(BQ.cut.kind===2)cut2Tick(dt);else cutsceneTick(dt);return;}
  // after the dream: the Boss is gone, and his red button glows on the desk
  if(BQ.boss&&(b.stage==='done'||b.stage==='done2'))BQ.boss.visible=false;
  if(BQ.button){BQ.button.visible=b.stage==='done';BQ.button.userData.cap.material.emissiveIntensity=.8+Math.sin(performance.now()/200)*.5;}
  questHud();
  if(!S.running||S.dead||isAnimatronicPlayer)return;
  const t=performance.now()/1000;
  for(const tp of BQ.tapes){
    if(tp.got)continue;
    tp.mesh.rotation.y=t*1.8;tp.mesh.position.y=.8+Math.sin(t*2.4+tp.x)*.08;tp.mesh.userData.glow.quaternion.copy(camera.quaternion);
    if(!S.downed&&Math.hypot(P.x-tp.x,P.z-tp.z)<1.3){
      tp.got=true;scene.remove(tp.mesh);[660,880,1100].forEach((f,i)=>setTimeout(()=>beep(f,.1,'triangle',.2),i*80));
      if(coopClient()){coopToHost({type:'WORLD_ACT',a:'tape',i:BQ.tapes.indexOf(tp)});toast("📼 You found one of the Boss's tapes!",2500);}
      else bossTapeFound(tp,null);}
  }
}
// host / solo: a tape was picked up (g = the teammate who found it, null = you); the count is shared by the team
function bossTapeFound(tp,g){
  const b=S.boss;if(!tp||(g&&tp.got))return;
  tp.got=true;scene.remove(tp.mesh);b.found++;
  const msg=b.found>=3?"📼 All 3 of the Boss's tapes found! Take them back to his office.":`📼 ${g?g.name+' found':'You found'} one of the Boss's tapes! (${b.found}/3)`;
  if(Object.keys(coopGuardsMap).length)coopToastAll(msg);else toast(msg,3000);
}
// ── The cutscene: "Well, thanks for helping me." He vanishes... you turn around... and it was all a dream ──
function cutOverlay(){
  let o=document.getElementById('cut-overlay');
  if(!o){o=document.createElement('div');o.id='cut-overlay';o.style.cssText='position:fixed;inset:0;z-index:955;pointer-events:none;display:flex;align-items:center;justify-content:center;opacity:0;color:#fff;font:bold clamp(22px,4vw,40px) "Courier New",monospace;text-align:center;letter-spacing:2px';document.body.appendChild(o);}
  return o;
}
function cutBars(on){
  ['cut-bar-t','cut-bar-b'].forEach((id,i)=>{let b=document.getElementById(id);
    if(!b){b=document.createElement('div');b.id=id;b.style.cssText=`position:fixed;left:0;right:0;${i?'bottom':'top'}:0;height:0;background:#000;z-index:950;transition:height .5s`;document.body.appendChild(b);}
    b.style.height=on?'11vh':'0';});
}
function startDreamCutscene(){
  S.cutscene=true;S.boss.stage='done';if(BQ.mark)BQ.mark.visible=false;
  if(S.camUp)closeCams(false);
  unlockMouse();cutBars(true);questHud();
  ['hud','controls'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.visibility='hidden';});
  const toBoss=Math.atan2(-(BOSS.x-P.x),-(BOSS.z-P.z));
  BQ.cut={t:0,x:P.x,z:P.z,yaw0:P.yaw,face:toBoss,step:0};
  bossDialog('Well, thanks for helping me.',undefined,3200);
}
function cutsceneTick(dt){
  const c=BQ.cut;c.t+=dt;const t=c.t,o=cutOverlay();
  const lerpA=(a,b,k)=>{let d=b-a;while(d>Math.PI)d-=Math.PI*2;while(d<-Math.PI)d+=Math.PI*2;return a+d*k;};
  // 0-3 s: look at the Boss while he talks
  if(t<3){P.yaw=lerpA(c.yaw0,c.face,Math.min(1,t*2));P.pitch=-.05;}
  // 3-4.3 s: he shrinks into sparkles and vanishes
  else if(t<4.3){if(BQ.boss){const k=Math.max(0,1-(t-3)/1.1);BQ.boss.scale.set(k,1+(1-k)*.4,k);if(k<=0)BQ.boss.visible=false;}
    if(c.step<1){c.step=1;[1200,1500,1800,2200].forEach((f,i)=>setTimeout(()=>beep(f,.12,'sine',.18),i*90));}}
  // 4.3-5 s: silence... then you look behind you
  else if(t<5){if(c.step<2){c.step=2;bossDialog('...?','YOU',900);spawnDreamGang(c);}}
  else if(t<6.3){P.yaw=lerpA(c.face,c.face+Math.PI,Math.min(1,(t-5)/1.2));}
  // 6.3-8.3 s: every animatronic is right there
  else if(t<8.3){if(c.step<3){c.step=3;beep(120,.8,'sawtooth',.35,60);beep(185,.8,'sawtooth',.25,90);gpRumble(600,1,.8);}
    P.yaw=c.face+Math.PI+(Math.random()-.5)*.02;BQ.deco.forEach((m,i)=>{if(m.userData.jaw)m.userData.jaw.rotation.x=.35+Math.sin(t*12+i)*.1;});}
  // 8.3-8.8 s: everything flashes white
  else if(t<8.8){o.style.background='#fff';o.style.opacity=Math.min(1,(t-8.3)/.4);o.textContent='';}
  // 8.8-11.3 s: black, "it was all just a dream"
  else if(t<11.3){if(c.step<4){c.step=4;o.style.background='#000';o.style.opacity=1;o.textContent='...It was all just a dream.';
      BQ.deco.forEach(m=>scene.remove(m));BQ.deco=[];
      P.x=25;P.z=34.2;P.yaw=Math.PI;P.pitch=1.2;P.ey=.5;}} // wake up on the floor in the middle of the office
  // 11.3-13 s: you wake up in the security office
  else if(t<13){if(c.step<5){c.step=5;o.textContent='';beep(440,.2,'sine',.15);toast('😮 You wake up in the middle of the security office...',3500);}
    o.style.opacity=Math.max(0,1-(t-11.3)/.9);const k=Math.min(1,(t-11.3)/1.6);P.pitch=1.2*(1-k);P.ey=.5+1.1*k;}
  else{ // back to the night
    o.style.opacity=0;cutBars(false);['hud','controls'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.visibility='';});
    BQ.cut=null;S.cutscene=false;P.pitch=0;
    shopGiveTokens(50);toast('🎁 You helped the Boss! +50 Faz-Tokens. (Was it really just a dream...?)',4500);
    return;
  }
  camera.position.set(P.x,(t<8.8?1.6:P.ey)+floorH(P.x,P.z),P.z);camera.rotation.order='YXZ';camera.rotation.set(P.pitch,P.yaw,0);
}
// ── Cutscene 2: the button in the empty office. The animatronics charge... and Golden Keevy saves you ──
function bossButton(g){ // host / solo: someone pressed it: everyone gets the cutscene
  const b=S.boss;if(!b||b.stage!=='done')return;
  b.stage='done2';mpBroadcast({type:'WORLD_EVT',e:'cut2'});
  if(!isAnimatronicPlayer&&S.running&&!S.dead)startCut2();
}
function startCut2(){
  if(BQ.cut)return;
  S.cutscene=true;if(S.boss)S.boss.stage='done2';if(BQ.button)BQ.button.visible=false;
  if(S.camUp)closeCams(false);
  unlockMouse();cutBars(true);questHud();
  ['hud','controls'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.visibility='hidden';});
  // everyone watches from by the desk, looking down the office toward the west wall
  P.x=82.6;P.z=71;P.yaw=Math.PI/2;P.pitch=0;
  BQ.cut={kind:2,t:0,step:0,gang:[],golden:null};
  beep(900,.15,'square',.25);
}
function cut2Tick(dt){
  const c=BQ.cut;c.t+=dt;const t=c.t,o=cutOverlay();
  let shake=0,yaw=Math.PI/2;
  // 0-1.5 s: alarms! red lights flash, and the whole gang appears at the far end of the office
  if(t<1.5){
    o.style.background='#ff0000';o.style.opacity=(Math.sin(t*14)>0?.22:0);o.textContent='';
    if(c.step<1){c.step=1;[0,400,800].forEach(d=>setTimeout(()=>beep(620,.3,'square',.22,420),d));
      const ids=['keevy','cado','poopy','lily','robot','leetrap','eater','smiler','milmil'];
      ids.forEach((id,i)=>{const m=buildAnimatronic(id),row=i%2,z=68.9+(i/(ids.length-1))*4.2;
        m.position.set(72.5+row*1.2,0,z);m.rotation.y=Math.PI/2;if(m.userData.eyeMat)m.userData.eyeMat.emissiveIntensity=3;
        scene.add(m);c.gang.push({m,z0:z,x0:m.position.x,vx:0,vy:0,vz:0,spin:0,hit:false});});}
  }
  // 1.5-4.5 s: they charge at you, arms out, jaws snapping
  else if(t<4.5){
    o.style.opacity=(Math.sin(t*14)>0?.18:0);
    const k=Math.min(1,(t-1.5)/2.6);
    c.gang.forEach((g,i)=>{const tx=79.1-(i%2)*.8,tz=71+(g.z0-71)*.7;g.m.position.x=g.x0+(tx-g.x0)*k;g.m.position.z=g.z0+(tz-g.z0)*k;animModel(g.m,dt,true,11,true);});
    if(Math.floor(t*3)!==Math.floor((t-dt)*3))thud(.3);
    shake=k*.015;
  }
  // 4.5-5 s: they're about to hit you... and Golden Keevy flashes in between
  else if(t<5){
    if(c.step<2){c.step=2;o.style.background='#ffd84a';o.style.opacity=.85;beep(60,.8,'sine',.5);beep(1200,.4,'triangle',.25,300);
      const gk=buildAnimatronic('golden');gk.position.set(80.3,0,70.2);gk.rotation.y=-Math.PI/2;gk.scale.setScalar(.9);if(gk.userData.eyeMat)gk.userData.eyeMat.emissiveIntensity=3.5;scene.add(gk);c.golden=gk;}
    o.style.opacity=Math.max(0,.85-(t-4.5)*2);
    c.gang.forEach(g=>animModel(g.m,dt,false,6,true));
  }
  // 5-6.8 s: POW! He punches them, one after another, really hard
  else if(t<6.8){
    o.style.opacity=0;
    const gk=c.golden,u=gk.userData;
    const n=Math.min(c.gang.length,Math.floor((t-5)/.18)+1);
    for(let i=0;i<n;i++){const g=c.gang[i];if(!g.hit){g.hit=true;g.vx=-(9+Math.random()*4);g.vy=4+Math.random()*3;g.vz=(Math.random()-.5)*4;g.spin=(Math.random()-.5)*14;
      beep(90,.18,'square',.45,40);beep(300,.06,'sawtooth',.3);gpRumble(140,1,.6);
      if(u.armR)u.armR.rotation.x=-1.6;if(u.armL)u.armL.rotation.x=i%2?-1.6:0;}}
    if(u.armR)u.armR.rotation.x*=.85;if(u.armL)u.armL.rotation.x*=.85;
    c.gang.forEach(g=>{if(!g.hit)return;g.vy-=14*dt;g.m.position.x+=g.vx*dt;g.m.position.z+=g.vz*dt;g.m.position.y=Math.max(0,g.m.position.y+g.vy*dt);g.m.rotation.z+=g.spin*dt;g.m.rotation.x+=g.spin*.5*dt;});
    shake=.025;
  }
  // 6.8-9.6 s: Golden Keevy turns to you: "I'm always gonna be your friend."
  else if(t<9.6){
    if(c.step<3){c.step=3;c.gang.forEach(g=>scene.remove(g.m));c.gang=[];
      bossDialog("I'm always gonna be your friend.",'GOLDEN KEEVY',3000);
      try{if(window.speechSynthesis){const u=new SpeechSynthesisUtterance("I'm always gonna be your friend.");u.pitch=.4;u.rate=.85;speechSynthesis.cancel();speechSynthesis.speak(u);}}catch(e){}
      [523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.4,'sine',.18),i*220));}
    const gk=c.golden;gk.rotation.y+=(Math.PI/2-gk.rotation.y)*Math.min(1,dt*4); // turns around to face you
  }
  // 9.6-11.1 s: RUN! You turn and run, and everything fades out
  else if(t<11.1){
    if(c.step<4){c.step=4;toast('🏃 RUN!',1400);}
    const k=Math.min(1,(t-9.6)/.5);yaw=Math.PI/2+Math.PI*k;
    if(k>=1){P.x=Math.min(87.5,P.x+4*dt);}
    o.style.background='#000';o.style.opacity=Math.max(0,(t-10.3)/.8);o.textContent='';
  }
  // 11.1-12.4 s: black...
  else if(t<12.4){
    if(c.step<5){c.step=5;if(c.golden){scene.remove(c.golden);c.golden=null;}o.style.opacity=1;o.textContent='You got away...';
      P.x=25;P.z=34.2;P.yaw=Math.PI;P.pitch=0;P.ey=1.6;}
    yaw=Math.PI;
  }
  // 12.4-13.6 s: you respawn in the security office
  else if(t<13.6){
    if(c.step<6){c.step=6;o.textContent='';toast('🛡️ You respawned in the security office. Golden Keevy has your back!',4000);}
    o.style.opacity=Math.max(0,1-(t-12.4)/1);yaw=Math.PI;
  }
  else{
    o.style.opacity=0;cutBars(false);['hud','controls'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.visibility='';});
    BQ.cut=null;S.cutscene=false;P.yaw=Math.PI;P.pitch=0;
    shopGiveTokens(75);toast('🎁 +75 Faz-Tokens for surviving the button!',3500);
    if(S.running&&!S.dead&&!isAnimatronicPlayer)startSky(); // ...and straight up into the clouds for the boss fight
    return;
  }
  if(t<12.4)P.yaw=yaw;
  camera.position.set(P.x+(Math.random()-.5)*shake,1.6+(Math.random()-.5)*shake,P.z+(Math.random()-.5)*shake);
  camera.rotation.order='YXZ';camera.rotation.set(P.pitch,P.yaw,0);
}
// ═══════════ THE BOSS FIGHT IN THE CLOUDS: ride a giant animatronic and defeat Giant Keevy (the second way to win) ═══════════
// In co-op the whole team fights one Giant Keevy (the host runs him). Everyone rides their own giant:
// the server maker gets Golden Keevy, then the others in the order they joined.
const SKY={x:600,y:250,z:600,r:52};
const SKY_MOUNTS=['golden','cado','lily','poopy','eater','smiler','jumpbox','littlekeevy','littlekeevy','robot','leetrap','milmil'];
const SKY_NAMES={golden:'GOLDEN KEEVY',cado:'BALLOON BOY',lily:'LILY',poopy:'POOPY',eater:'EATER',smiler:'SMILER',jumpbox:'JUMPBOX',littlekeevy:'LITTLE KEEVY',robot:'ROBOT',leetrap:'LEETRAP',milmil:'MIL-MIL'};
const SKYW={built:false,mine:null,mounts:{},boss:null,beam:null};
let mySkySlot=0; // teammates: the host tells you your player number (0 = the server maker)
function skyMountOf(slot){return SKY_MOUNTS[(slot||0)%SKY_MOUNTS.length];}
function skySlotOf(pid){if(pid==='host')return 0;const i=Object.keys(coopGuardsMap).indexOf(pid);return i<0?0:i+1;}
function myMount(){return skyMountOf(MODE==='client'?mySkySlot:0);}
function skyGiant(id){
  const m=buildAnimatronic(id);m.scale.setScalar(4.2*({eater:1.5,smiler:1.7,jumpbox:1.4}[id]||1));m.userData.skyId=id; // the small ones get extra-giant
  m.updateMatrixWorld(true);m.userData.topY=new THREE.Box3().setFromObject(m).max.y; // where a teammate rides
  if(m.userData.eyeMat)m.userData.eyeMat.emissiveIntensity=3;
  scene.add(m);return m;
}
// your own giant (rebuilt if your player number changed)
function skyMine(){
  const id=myMount();
  if(!SKYW.mine||SKYW.mine.userData.skyId!==id){if(SKYW.mine)scene.remove(SKYW.mine);SKYW.mine=skyGiant(id);SKYW.mine.visible=false;}
  return SKYW.mine;
}
// your health in the sky, sent to the team: -1 = not up there, 0 = knocked out
function skyMe(){const s=BQ.sky;return s&&(s.phase==='intro'||s.phase==='fight'||s.phase==='win')?(s.ko?0:Math.max(1,Math.round(s.php))):-1;}
function skyTeam(){
  if(MODE==='host')return Object.values(coopGuardsMap).map(g=>({pid:g.pid,x:g.x,z:g.z,yaw:g.yaw,sk:g.sk??-1,slot:skySlotOf(g.pid)}));
  if(MODE==='client')return Object.values(coopRemote).map(g=>({pid:g.pid,x:g.x,z:g.z,yaw:g.yaw,sk:g.sk??-1,slot:g.sl||0}));
  return [];
}
// the host shares Giant Keevy with the team
function skyNetState(){const s=BQ.sky;return s&&(s.phase==='fight'||s.phase==='win')?[+s.bx.toFixed(2),+s.bz.toFixed(2),+s.bhead.toFixed(2),Math.round(s.bhp),s.swingT>0?1:0,s.angry?1:0]:null;}
function skyNetFresh(){const s=BQ.sky;return !!(s&&coopClient()&&s.net&&s.netT<1.5);}
function buildSky(){
  if(SKYW.built)return;SKYW.built=true;
  const cloud=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xb8c8e8,emissiveIntensity:.35,roughness:1});SKYW.cloud=cloud;
  const floor=mesh(new THREE.CircleGeometry(SKY.r+22,64),cloud,SKY.x,SKY.y,SKY.z,scene);floor.rotation.x=-Math.PI/2;
  // big puffy clouds around the edge and drifting below
  const N=140,puffs=new THREE.InstancedMesh(G.sph(1,14),cloud,N),mx=new THREE.Matrix4(),q=new THREE.Quaternion();
  for(let i=0;i<N;i++){const a=Math.random()*Math.PI*2,edge=i<90,r=edge?SKY.r+8+Math.random()*30:Math.random()*(SKY.r+40),s=edge?5+Math.random()*9:4+Math.random()*7;
    mx.compose(new THREE.Vector3(SKY.x+Math.cos(a)*r,SKY.y+(edge?-3+Math.random()*8:-14-Math.random()*20),SKY.z+Math.sin(a)*r),q,new THREE.Vector3(s*1.4,s*.7,s));puffs.setMatrixAt(i,mx);}
  scene.add(puffs);
  Lt.sky1=new THREE.PointLight(0xfff0d8,1.5,220,1);Lt.sky1.position.set(SKY.x+20,SKY.y+70,SKY.z+20);scene.add(Lt.sky1);
  Lt.sky2=new THREE.PointLight(0xaac4ff,.8,200,1);Lt.sky2.position.set(SKY.x-40,SKY.y+30,SKY.z-40);scene.add(Lt.sky2);
  SKYW.boss=buildAnimatronic('keevy');SKYW.boss.scale.setScalar(5.4);SKYW.boss.visible=false;scene.add(SKYW.boss);
  SKYW.amb=new THREE.AmbientLight(0xffffff,0);scene.add(SKYW.amb);SKYW.sun=new THREE.DirectionalLight(0xfff4e0,0);SKYW.sun.position.set(SKY.x+60,SKY.y+120,SKY.z+40);SKYW.sun.target.position.set(SKY.x,SKY.y,SKY.z);scene.add(SKYW.sun,SKYW.sun.target);
  SKYW.beam=mesh(G.cyl(.5,.5,1,10),new THREE.MeshBasicMaterial({color:0xffe066,transparent:true,opacity:.85}),0,0,0,scene);SKYW.beam.visible=false;
  // ✨ a real sky: deep blue up top fading to bright haze at the horizon, with a glowing sun
  const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,
    uniforms:{top:{value:new THREE.Color(0x1f62c9)},mid:{value:new THREE.Color(0x8fc6ff)},bot:{value:new THREE.Color(0xeef6ff)},sun:{value:new THREE.Vector3(.45,.75,.35).normalize()}},
    vertexShader:'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform vec3 top,mid,bot,sun;varying vec3 vP;void main(){float h=vP.y;vec3 c=h>0.?mix(mid,top,pow(h,.55)):mix(mid,bot,pow(-h,.45));float s=max(0.,dot(normalize(vP),sun));c+=vec3(1.,.93,.75)*(pow(s,600.)*3.+pow(s,12.)*.35);gl_FragColor=vec4(c,1.);}'});
  SKYW.dome=new THREE.Mesh(G.sph(480,32),skyMat);SKYW.dome.position.set(SKY.x,SKY.y,SKY.z);SKYW.dome.visible=false;SKYW.dome.userData.noShadow=true;scene.add(SKYW.dome);
  SKYW.sun.position.set(SKY.x+.45*150,SKY.y+.75*150,SKY.z+.35*150);
  // shiny metal reflects that sky
  try{
    const env=new THREE.Scene(),d2=new THREE.Mesh(G.sph(50,24),skyMat);env.add(d2);
    const pm=new THREE.PMREMGenerator(renderer);SKYW.env=pm.fromScene(env,0,.1,200).texture;pm.dispose();
  }catch(e){SKYW.env=null;}
  gfxSunShadow();
}
function skyLook(on){
  if(on){SKYW.saved={bg:scene.background,fog:scene.fog.density,col:scene.fog.color.getHex(),far:camera.far};scene.background=new THREE.Color(0x8ec5ff);scene.fog.color.setHex(0xc4e0ff);scene.fog.density=.004;camera.far=600;SKYW.amb.intensity=.75;SKYW.sun.intensity=1.6;if(skyMesh)skyMesh.visible=false;if(fpArm)fpArm.visible=false;
    if(SKYW.dome)SKYW.dome.visible=true;if(SKYW.env)scene.environment=SKYW.env;}
  else if(SKYW.saved){const v=SKYW.saved;scene.background=v.bg;scene.fog.density=v.fog;scene.fog.color.setHex(v.col);camera.far=v.far;SKYW.amb.intensity=0;SKYW.sun.intensity=0;SKYW.saved=null;if(skyMesh)skyMesh.visible=true;if(fpArm)fpArm.visible=true;
    if(SKYW.dome)SKYW.dome.visible=false;scene.environment=null;}
  camera.updateProjectionMatrix();
}
function skyHud(){
  let h=document.getElementById('sky-hud');
  if(!h){h=document.createElement('div');h.id='sky-hud';h.style.cssText='position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:945;width:min(560px,90vw);font:bold 13px "Courier New",monospace;color:#fff;text-shadow:0 0 4px #000;display:none';
    h.innerHTML='<div>👑 GIANT KEEVY</div><div style="height:16px;background:#300;border:2px solid #fff;border-radius:6px;overflow:hidden;margin:2px 0 8px"><div id="sky-bhp" style="height:100%;width:100%;background:linear-gradient(#ff4433,#aa1100)"></div></div>'+
      '<div id="sky-me">✨ GOLDEN KEEVY (you)</div><div style="height:12px;background:#330;border:2px solid #fff;border-radius:6px;overflow:hidden;margin-top:2px"><div id="sky-php" style="height:100%;width:100%;background:linear-gradient(#ffe066,#c99400)"></div></div>'+
      '<div style="margin-top:6px;font-size:11px;opacity:.85;text-align:center">CLICK / E / RT = PUNCH · Q / RIGHT-CLICK / X = BEAM · WASD = STOMP AROUND</div>';
    document.body.appendChild(h);}
  return h;
}
function startSky(){
  buildSky();
  BQ.sky={phase:'rise',t:0,php:100,bhp:100,bx:SKY.x,bz:SKY.z-28,bhead:0,swingT:0,atkT:2.5,throwT:4,punchCD:0,beamCD:0,beamT:0,pizzas:[],angry:false,hitFlash:0,fallT:0,ko:false,net:null,netT:9};
  S.cutscene=true;cutBars(false);
  ['hud','controls','key-hud','quest-hud'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.visibility='hidden';});
  [300,400,500,700,900].forEach((f,i)=>setTimeout(()=>beep(f,.25,'sine',.15),i*160));
  toast('☁️ You start floating up... up... into the clouds!',2600);
}
// leave the clouds (win, lose, or the night ended)
function skyEnd(){
  if(!BQ.sky)return;
  BQ.sky.pizzas.forEach(p=>scene.remove(p.m));
  BQ.sky=null;S.cutscene=false;skyLook(false);
  if(SKYW.mine)SKYW.mine.visible=false;if(SKYW.boss)SKYW.boss.visible=false;if(SKYW.beam)SKYW.beam.visible=false;
  for(const pid in SKYW.mounts){scene.remove(SKYW.mounts[pid]);delete SKYW.mounts[pid];}
  skyHud().style.display='none';cutBars(false);
  const o=cutOverlay();o.style.opacity=0;o.textContent='';
  ['hud','controls','key-hud','quest-hud'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.visibility='';});
}
function skyAttack(kind){
  const s=BQ.sky;if(!s||s.phase!=='fight'||s.ko)return;
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),dx=s.bx-P.x,dz=s.bz-P.z,d=Math.hypot(dx,dz)||1,facing=(dx*fx+dz*fz)/d;
  const u=skyMine().userData;
  if(kind==='punch'){
    if(s.punchCD>0)return;s.punchCD=.5;s.punchSide=!s.punchSide;
    const arm=s.punchSide?u.armR:u.armL;if(arm)arm.rotation.x=-1.8;
    beep(160,.08,'square',.2);
    if(d<13&&facing>.55){skyHitBoss(5);s.bx+=dx/d*1.6;s.bz+=dz/d*1.6;}
  }else{
    if(s.beamCD>0){toast(`✨ Your beam is charging... (${Math.ceil(s.beamCD)}s)`,900);return;}
    s.beamCD=3;s.beamT=.3;beep(1400,.35,'sawtooth',.2,300);
    if(d<50&&facing>.85)skyHitBoss(10);
  }
}
// by = a teammate's name when the host gets their hit
function skyHitBoss(dmg,by){
  const s=BQ.sky;s.hitFlash=.25;
  if(!by){beep(80,.25,'square',.35,40);gpRumble(150,.9,.5);}
  if(!by&&skyNetFresh()){coopToHost({type:'WORLD_ACT',a:'skyhit',d:dmg});return;} // the host keeps Giant Keevy's health
  s.bhp=Math.max(0,s.bhp-dmg);s.lastBy=by||MY_NAME||'You';
  if(!s.angry&&s.bhp<=50){s.angry=true;toast('😡 GIANT KEEVY IS ANGRY! He throws faster now!',2600);beep(70,.8,'sawtooth',.4,50);}
}
function skyHitPlayer(dmg,what){
  const s=BQ.sky;s.php=Math.max(0,s.php-dmg);hitFlashT=.5;gpRumble(300,1,.8);beep(120,.3,'sawtooth',.35,60);
  toast(`${what} -${dmg}`,1200);
}
function skyPizza(x0,z0,tx,tz){
  const pz=new THREE.Group();mesh(G.cyl(1.8,1.8,.35,20),M(0xe8a040),0,0,0,pz);mesh(G.cyl(1.55,1.55,.38,20),M(0xcc2a1a),0,.02,0,pz);
  for(let j=0;j<6;j++)mesh(G.cyl(.25,.25,.4,10),M(0x8a1a10),Math.cos(j)*1,.05,Math.sin(j)*1,pz);
  scene.add(pz);BQ.sky.pizzas.push({m:pz,x0,z0,tx,tz,t:0,T:1.5});
}
// the host (or a solo player) runs Giant Keevy: he goes after the closest giant who's still fighting
function skyBossBrain(dt){
  const s=BQ.sky,tg=[];
  if(!s.ko)tg.push({me:true,x:P.x,z:P.z});
  if(worldBrain())for(const g of skyTeam())if(g.sk>0)tg.push({pid:g.pid,x:g.x,z:g.z});
  let best=null,bd=1e9;for(const c of tg){const d=Math.hypot(c.x-s.bx,c.z-s.bz);if(d<bd){bd=d;best=c;}}
  s.bmoving=false;if(!best)return;
  const dx=best.x-s.bx,dz=best.z-s.bz,d=bd||1;s.bhead=Math.atan2(dx,dz);
  if(s.swingT>0){ // winding up a huge swipe: arm up, eyes flashing... MOVE!
    s.swingT-=dt;
    if(s.swingT<=0){beep(70,.3,'sawtooth',.4,40);const dmg=s.angry?16:12,what='🤜 GIANT KEEVY SWIPED YOU!';
      for(const c of tg)if(Math.hypot(c.x-s.bx,c.z-s.bz)<12){if(c.me)skyHitPlayer(dmg,what);else coopSend(c.pid,{type:'WORLD_EVT',e:'skyhurt',d:dmg,t:what});}
      s.atkT=s.angry?1.6:2.3;}
    return;
  }
  s.atkT-=dt;
  if(d>9){const sp=(s.angry?6.5:4.8)*dt;s.bx+=dx/d*sp;s.bz+=dz/d*sp;s.bmoving=true;}
  else if(s.atkT<=0){s.swingT=s.angry?.7:.95;beep(110,.5,'sawtooth',.25,220);}
  // throw giant pizzas from far away
  s.throwT-=dt;
  if(s.throwT<=0&&d>12){s.throwT=s.angry?2.2:3.6;
    for(let k=0;k<(s.angry?2:1);k++){
      const p=[+s.bx.toFixed(2),+s.bz.toFixed(2),+(best.x+(k?(Math.random()-.5)*8:0)).toFixed(2),+(best.z+(k?(Math.random()-.5)*8:0)).toFixed(2)];
      skyPizza(...p);if(MODE==='host')mpBroadcast({type:'WORLD_EVT',e:'pizza',p});}
    beep(300,.2,'triangle',.2,500);}
}
// teammates: Giant Keevy slides to where the host says he is
function skyBossFollow(dt){
  const s=BQ.sky,n=s.net,k=Math.min(1,dt*8),ox=s.bx,oz=s.bz;
  s.bx+=(n.bx-s.bx)*k;s.bz+=(n.bz-s.bz)*k;s.bmoving=Math.hypot(s.bx-ox,s.bz-oz)>dt;s.bhead=n.bhead;s.bhp=n.bhp;
  if(n.swing&&!s.netSwing)beep(110,.5,'sawtooth',.25,220);if(!n.swing&&s.netSwing)beep(70,.3,'sawtooth',.4,40);s.netSwing=n.swing;
  if(n.angry&&!s.angry){s.angry=true;toast('😡 GIANT KEEVY IS ANGRY! He throws faster now!',2600);beep(70,.8,'sawtooth',.4,50);}
}
// teammates' giants, with them riding on top
function skyTeamDraw(dt){
  const live={};
  for(const g of skyTeam()){
    if(g.sk<0)continue;live[g.pid]=1;
    const id=skyMountOf(g.slot);let m=SKYW.mounts[g.pid];
    if(!m||m.userData.skyId!==id){if(m)scene.remove(m);m=SKYW.mounts[g.pid]=skyGiant(id);m.position.set(g.x,SKY.y,g.z);}
    const k=Math.min(1,dt*10),ox=m.position.x,oz=m.position.z,ko=g.sk===0;
    m.position.x+=(g.x-ox)*k;m.position.z+=(g.z-oz)*k;m.position.y=SKY.y-(ko?2:0);
    m.rotation.set(0,g.yaw+Math.PI,ko?1.3:0); // knocked out: lying on its side
    animModel(m,dt,Math.hypot(m.position.x-ox,m.position.z-oz)>dt*.5,7,false);
  }
  for(const pid in SKYW.mounts)if(!live[pid]){scene.remove(SKYW.mounts[pid]);delete SKYW.mounts[pid];}
}
function skyTick(dt){
  const s=BQ.sky;s.t+=dt;s.netT+=dt;const o=cutOverlay(),t=s.t;
  const mine=skyMine(),bk=SKYW.boss,net=skyNetFresh();
  // rising up out of the security office into a white sky
  if(s.phase==='rise'){
    const k=Math.min(1,t/1.8);
    camera.position.set(P.x,1.6+k*k*30,P.z);camera.rotation.order='YXZ';camera.rotation.set(.2+k*1.1,P.yaw,0);
    o.style.background='#ffffff';o.style.opacity=Math.max(0,(t-.8)/1);o.textContent='';
    if(t>=1.8){s.phase='intro';s.t=0;skyLook(true);
      const n=MODE==='client'?mySkySlot:0;P.x=SKY.x+(n?Math.sin(n*2.4)*12:0);P.z=SKY.z+22+(n?Math.cos(n*2.4)*6:0);P.yaw=0;P.pitch=-.12;mine.visible=true;bk.visible=true;
      const me=document.getElementById('sky-me')||skyHud().querySelector('#sky-me');if(me)me.textContent=`✨ ${SKY_NAMES[myMount()]} (you)`;
      toast(`☁️ You landed on GIANT ${SKY_NAMES[myMount()]}! Defeat GIANT KEEVY!`,3500);beep(60,1,'sine',.5);}
    return;
  }
  skyTeamDraw(dt);
  // stomping around on your giant (WASD / left stick); the mouse / right stick turns
  let f=0,sd=0,moving=false;
  if(s.phase==='fight'&&!s.ko){if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)sd++;if(keys.KeyA)sd--;}
  if(f||sd){
    const spd=(keys.ShiftLeft||keys.ShiftRight)?14:9,len=Math.hypot(f,sd),fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
    P.x+=(fx*f+rx*sd)/len*spd*dt;P.z+=(fz*f+rz*sd)/len*spd*dt;moving=true;
    const dx=P.x-SKY.x,dz=P.z-SKY.z,dd=Math.hypot(dx,dz);if(dd>SKY.r){P.x=SKY.x+dx/dd*SKY.r;P.z=SKY.z+dz/dd*SKY.r;}
  }
  mine.position.set(P.x,SKY.y-(s.ko?2:0),P.z);mine.rotation.set(0,P.yaw+Math.PI,s.ko?1.3:0);
  const gu=mine.userData,ar=gu.armR&&gu.armR.rotation.x,al=gu.armL&&gu.armL.rotation.x;
  animModel(mine,dt,moving,7,false);
  if(gu.armR&&ar<-.3)gu.armR.rotation.x=ar*.88;if(gu.armL&&al<-.3)gu.armL.rotation.x=al*.88; // punches swing back
  s.punchCD-=dt;s.beamCD=Math.max(0,s.beamCD-dt);
  // the camera rides on your giant's shoulders
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),shake=s.hitFlash>0?.15:0;
  camera.position.set(P.x-fx*9+(Math.random()-.5)*shake,SKY.y+17,P.z-fz*9+(Math.random()-.5)*shake);
  camera.rotation.order='YXZ';camera.rotation.set(P.pitch-.22,P.yaw,0);
  // the beam
  if(s.beamT>0){s.beamT-=dt;const b=SKYW.beam,sx=P.x+fx*2,sz=P.z+fz*2,ex=P.x+fx*50,ez=P.z+fz*50;
    b.visible=true;b.position.set((sx+ex)/2,SKY.y+9,(sz+ez)/2);b.scale.set(1,50,1);b.lookAt(ex,SKY.y+9,ez);b.rotateX(Math.PI/2);}
  else SKYW.beam.visible=false;
  // Giant Keevy
  const bu=bk.userData;
  s.hitFlash=Math.max(0,s.hitFlash-dt);
  if(s.phase==='intro'){o.style.opacity=Math.max(0,1-t/1.2);if(t>1.6){s.phase='fight';skyHud().style.display='block';beep(220,.3,'square',.25);}}
  if(s.phase==='fight'){
    if(net)skyBossFollow(dt);else skyBossBrain(dt);
    const swinging=net?s.netSwing:s.swingT>0;
    animModel(bk,dt,s.bmoving,6,false);
    if(swinging){if(bu.armR)bu.armR.rotation.x=-2.9;if(bu.eyeMat)bu.eyeMat.emissiveIntensity=Math.sin(t*30)>0?5:.5;}
    else if(bu.eyeMat)bu.eyeMat.emissiveIntensity=s.hitFlash>0?6:2.4;
  }
  bk.position.set(s.bx,SKY.y+(s.phase==='win'?-s.fallT*3:0),s.bz);bk.rotation.y=s.bhead;
  // flying pizzas: a big arc, and a splat where they land
  for(let i=s.pizzas.length-1;i>=0;i--){const p=s.pizzas[i];p.t+=dt;const k=p.t/p.T;
    p.m.position.set(p.x0+(p.tx-p.x0)*k,SKY.y+9+Math.sin(k*Math.PI)*12-k*8,p.z0+(p.tz-p.z0)*k);p.m.rotation.x+=dt*8;
    if(k>=1){scene.remove(p.m);s.pizzas.splice(i,1);if(s.phase==='fight'&&!s.ko&&Math.hypot(P.x-p.tx,P.z-p.tz)<4)skyHitPlayer(8,'🍕 SPLAT! A giant pizza hit you!');else beep(200,.15,'sine',.15,90);}}
  // health bars
  const hb=document.getElementById('sky-bhp'),hp=document.getElementById('sky-php');if(hb)hb.style.width=s.bhp+'%';if(hp)hp.style.width=s.php+'%';
  // won: Giant Keevy topples over and sinks into the clouds
  if(s.phase==='fight'&&s.bhp<=0){s.phase='win';s.t=0;toast('🏆 GIANT KEEVY IS DEFEATED!',3000);[523,659,784,1047,1319].forEach((fq,i)=>setTimeout(()=>beep(fq,.25,'triangle',.3),i*140));}
  if(s.phase==='win'){s.fallT+=dt;bk.rotation.x=-Math.min(Math.PI/2,s.fallT*1.2);if(bu.eyeMat)bu.eyeMat.emissiveIntensity=0;
    // teammates wait for the host to call the win (but not forever)
    if(s.fallT>2.6&&(!net||s.fallT>6)){const by=s.lastBy;skyEnd();if(coopClient())coopToHost({type:'COOP_ESCAPE',how:'boss'});escapeWin(by||MY_NAME||'You','boss');}}
  // knocked out: in co-op you lie there and cheer while the rest of the team keeps fighting
  if(s.phase==='fight'&&s.php<=0&&!s.ko){s.ko=true;if(coopActive())toast('💫 Giant Keevy knocked you out! Cheer on your team!',3500);}
  if(s.phase==='fight'&&s.ko&&(worldBrain()?!skyTeam().some(g=>g.sk>0):!net)){
    s.phase='lose';s.t=0;toast(coopActive()?'💫 Giant Keevy knocked out the whole team!':'💫 Giant Keevy knocked you off your giant!',2500);
    if(MODE==='host')mpBroadcast({type:'WORLD_EVT',e:'skylose'});}
  if(s.phase==='lose'){o.style.background='#000';o.style.opacity=Math.min(1,s.t/1.2);
    if(s.t>1.6){skyEnd();P.x=25;P.z=34.2;P.yaw=Math.PI;P.pitch=0;P.ey=1.6;if(S.boss)S.boss.stage='done';
      toast("☁️ You fell out of the clouds and woke up in the security office... Press the red button in the Boss's office to try again!",5000);}}
}
// The whole gang, standing in a half-circle right behind you
function spawnDreamGang(c){
  const ids=['keevy','cado','poopy','lily','robot','golden','leetrap','eater','smiler','milmil'];
  const back=c.face+Math.PI,fx=-Math.sin(back),fz=-Math.cos(back);
  ids.forEach((id,i)=>{
    const m=buildAnimatronic(id),a=(i-(ids.length-1)/2)*.28,d=2.4+Math.abs(i-(ids.length-1)/2)*.25;
    const dx=fx*Math.cos(a)-fz*Math.sin(a),dz=fz*Math.cos(a)+fx*Math.sin(a);
    m.position.set(c.x+dx*d,0,c.z+dz*d);m.rotation.y=Math.atan2(c.x-m.position.x,c.z-m.position.z);
    if(m.userData.eyeMat)m.userData.eyeMat.emissiveIntensity=3;
    scene.add(m);BQ.deco.push(m);
  });
}

// ═══════════ WORLD ═══════════
function initWorld(){
  if(renderer)return; // the hub and the night share one world; building it twice left a frozen hub image on screen
  started=true;
  // powerPreference asks laptops with two GPUs to use the real graphics card instead of the built-in one
  renderer=new THREE.WebGLRenderer({antialias:gfxAntialias(),powerPreference:'high-performance'});
  setMaxAnisotropy(renderer);
  renderer.setPixelRatio(gfxPixelRatio());
  renderer.setSize(innerWidth,innerHeight);
  document.getElementById('view').appendChild(renderer.domElement);
  scene=new THREE.Scene();scene.background=new THREE.Color(0x000000);scene.fog=new THREE.FogExp2(0x000000,.04);
  gfxEngine.attachRenderer(renderer, scene);
  camera=new THREE.PerspectiveCamera(72,innerWidth/innerHeight,.05,120);camera.rotation.order='YXZ';scene.add(camera);
  secCam=new THREE.PerspectiveCamera(70,innerWidth/innerHeight,.05,80);
  raycaster=new THREE.Raycaster();clock=new THREE.Clock();

  // textures
  // Worn black-and-white checker tiles with grout, scuffs, cracks and grime (4×4 tiles per texture)
  const floorTex=canvasTex(512,512,(g,W,H)=>{
    const T=W/4;
    for(let ty=0;ty<4;ty++)for(let tx=0;tx<4;tx++){
      const light=(tx+ty)%2===0,v=light?128+Math.random()*18:18+Math.random()*8;
      g.fillStyle=light?`rgb(${v|0},${v-3|0},${v-10|0})`:`rgb(${v|0},${v|0},${v+3|0})`;g.fillRect(tx*T,ty*T,T,T);
      // mottling inside each tile
      for(let i=0;i<120;i++){g.fillStyle=light?`rgba(70,60,45,${Math.random()*.12})`:`rgba(90,90,95,${Math.random()*.08})`;g.fillRect(tx*T+Math.random()*T,ty*T+Math.random()*T,2+Math.random()*6,2+Math.random()*6);}
    }
    // grout lines
    g.fillStyle='#2a2622';for(let i=0;i<=4;i++){g.fillRect(i*T-2,0,4,H);g.fillRect(0,i*T-2,W,4);}
    // shoe scuffs and drag marks
    for(let i=0;i<40;i++){g.strokeStyle=`rgba(20,15,10,${.1+Math.random()*.2})`;g.lineWidth=1+Math.random()*2;g.beginPath();const x=Math.random()*W,y=Math.random()*H;g.moveTo(x,y);g.quadraticCurveTo(x+Math.random()*40-20,y+Math.random()*20,x+Math.random()*60-30,y+Math.random()*30-15);g.stroke();}
    // a couple of cracked tiles
    for(let i=0;i<3;i++){g.strokeStyle='rgba(10,8,6,.7)';g.lineWidth=1.2;g.beginPath();let x=Math.random()*W,y=Math.random()*H;g.moveTo(x,y);for(let k=0;k<5;k++){x+=Math.random()*30-15;y+=Math.random()*26-8;g.lineTo(x,y);}g.stroke();}
    // grime pooling at random spots
    for(let i=0;i<6;i++){const x=Math.random()*W,y=Math.random()*H,r=30+Math.random()*60,gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,'rgba(35,25,12,.28)');gr.addColorStop(1,'rgba(35,25,12,0)');g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}
  });
  // Walls (each 2 m wide × 4.6 m tall face): grimy painted plaster up top, the red-and-black checker band,
  // dark tiled wainscot below it and a black baseboard
  const wallTex=canvasTex(512,1024,(g,w,h)=>{
    g.fillStyle='#4a4136';g.fillRect(0,0,w,h*.66);
    for(let i=0;i<2500;i++){g.fillStyle=`rgba(${Math.random()<.5?0:90},${Math.random()<.5?0:80},${Math.random()<.5?0:60},${Math.random()*.08})`;g.fillRect(Math.random()*w,Math.random()*h*.66,3+Math.random()*14,3+Math.random()*14);}
    // grime gathered under the ceiling, and drips running down from it
    const top=g.createLinearGradient(0,0,0,h*.18);top.addColorStop(0,'rgba(10,6,2,.7)');top.addColorStop(1,'rgba(10,6,2,0)');g.fillStyle=top;g.fillRect(0,0,w,h*.18);
    for(let i=0;i<22;i++){const x=Math.random()*w,l=h*(.08+Math.random()*.4),dg=g.createLinearGradient(0,0,0,l);dg.addColorStop(0,'rgba(25,15,5,.45)');dg.addColorStop(1,'rgba(25,15,5,0)');g.fillStyle=dg;g.fillRect(x,0,1.5+Math.random()*3,l);}
    // peeling paint patches
    for(let i=0;i<5;i++){g.fillStyle='rgba(120,110,95,.35)';g.beginPath();const x=Math.random()*w,y=h*(.15+Math.random()*.45);g.ellipse(x,y,8+Math.random()*20,5+Math.random()*12,Math.random(),0,7);g.fill();}
    // checker band
    const s=w/16,band=h*.6;
    for(let x=0;x<16;x++)for(let k=0;k<2;k++){g.fillStyle=((x+k)%2)?'#7a1010':'#0b0b0b';g.fillRect(x*s,band+k*s,s,s);}
    g.fillStyle='rgba(0,0,0,.6)';for(let x=0;x<=16;x++)g.fillRect(x*s-1,band,2,s*2);g.fillRect(0,band+s-1,w,2);
    g.fillStyle='#d8d0c0';g.fillRect(0,band-6,w,6);g.fillRect(0,band+s*2,w,6);
    // wainscot tiles
    const wy=band+s*2+6;g.fillStyle='#1f1a16';g.fillRect(0,wy,w,h-wy);
    for(let x=0;x<w;x+=s*2)for(let y=wy;y<h*.95;y+=s*2){const v=26+Math.random()*10|0;g.fillStyle=`rgb(${v},${v-4},${v-8})`;g.fillRect(x+1,y+1,s*2-2,s*2-2);}
    for(let i=0;i<400;i++){g.fillStyle=`rgba(0,0,0,${Math.random()*.3})`;g.fillRect(Math.random()*w,wy+Math.random()*(h-wy),2+Math.random()*5,2+Math.random()*5);}
    g.fillStyle='#0a0908';g.fillRect(0,h*.95,w,h*.05);
  });
  // Old drop-ceiling tiles in a metal grid (3×3 tiles per 2 m cell), with water stains
  const ceilTex=canvasTex(256,256,(g,W,H)=>{
    const T=W/3;
    for(let ty=0;ty<3;ty++)for(let tx=0;tx<3;tx++){
      const v=44+Math.random()*10|0;g.fillStyle=`rgb(${v},${v-2},${v-6})`;g.fillRect(tx*T,ty*T,T,T);
      for(let i=0;i<260;i++){g.fillStyle=`rgba(0,0,0,${Math.random()*.35})`;g.fillRect(tx*T+Math.random()*T,ty*T+Math.random()*T,1,1);}
    }
    for(let i=0;i<2;i++){const x=Math.random()*W,y=Math.random()*H,r=12+Math.random()*24;g.strokeStyle='rgba(90,60,25,.45)';g.lineWidth=3;g.beginPath();g.arc(x,y,r,0,7);g.stroke();g.fillStyle='rgba(90,60,25,.18)';g.fill();}
    g.fillStyle='#6a6a66';for(let i=0;i<=3;i++){g.fillRect(i*T-2,0,4,H);g.fillRect(0,i*T-2,W,4);}
  },BW,BH);

  // floor + ceiling
  // The floor is one big shape with a hole cut out for the office stairwell.
  // Shape y = -world z, so after rotating it flat the hole lines up with the stair cell.
  floorTex.repeat.set(1/1.6,1/1.6); // floor UVs are in metres: tiles are 40 cm
  const floorShape=new THREE.Shape([new THREE.Vector2(0,0),new THREE.Vector2(BW*C,0),new THREE.Vector2(BW*C,-BH*C),new THREE.Vector2(0,-BH*C)]);
  floorShape.holes.push(new THREE.Path([new THREE.Vector2(20,-36),new THREE.Vector2(20,-38),new THREE.Vector2(22,-38),new THREE.Vector2(22,-36)]));
  const fl=mesh(new THREE.ShapeGeometry(floorShape),M(0xffffff,{map:floorTex,bumpMap:floorTex,bumpScale:.012,roughness:.38,metalness:.05}),0,0,0,scene);fl.rotation.x=-Math.PI/2;
  const ce=mesh(new THREE.PlaneGeometry(BW*C,BH*C),M(0xffffff,{map:ceilTex,roughness:1,metalness:0}),BW*C/2,WALL_H,BH*C/2,scene);ce.rotation.x=Math.PI/2;

  // walls (instanced)
  const wallCells=[],isWall=g=>g===1||g===6;
  for(let r=0;r<GH;r++)for(let c=0;c<GW;c++){if(!isWall(grid[r][c]))continue;let near=false;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){const g=cell(c+dc,r+dr);if(!isWall(g))near=true;}if(near)wallCells.push([c,r]);}
  const wm=new THREE.InstancedMesh(G.box(C,WALL_H,C),M(0xffffff,{map:wallTex,bumpMap:wallTex,bumpScale:.015,roughness:.85,metalness:0}),wallCells.length);
  const mtx=new THREE.Matrix4(),wcol=new THREE.Color();
  wallCells.forEach(([c,r],i)=>{
    mtx.makeTranslation(cc(c),WALL_H/2,cc(r));wm.setMatrixAt(i,mtx);
    wallIndex[r*GW+c]=i;
    // darker, colder walls down in the basement; purple-tinted walls around laser tag
    wm.setColorAt(i,wcol.setHex(c>=9&&c<=23&&r>=22&&r<=30?0x7f8a99:c>=24&&c<=34&&r>=15&&r<=25?0x9a88c8:0xffffff));
  });
  scene.add(wm);wallMesh=wm;

  const wallMat=M(0xffffff,{map:wallTex,roughness:.9,metalness:0});
  // windows
  [[9,17],[15,17]].forEach(([c,r])=>{
    mesh(G.box(C,1,C),wallMat,cc(c),.5,cc(r),scene);
    mesh(G.box(C,WALL_H-2.2,C),wallMat,cc(c),(2.2+WALL_H)/2,cc(r),scene);
    const gl=mesh(new THREE.PlaneGeometry(C,1.2),new THREE.MeshStandardMaterial({color:0x88aacc,transparent:true,opacity:.12,roughness:.1,metalness:.6,depthWrite:false,side:THREE.DoubleSide}),cc(c),1.6,cc(r),scene);gl.rotation.y=Math.PI/2;
    const fr=M(0x333333,{metalness:.7});mesh(G.box(.1,1.2,.08),fr,cc(c),1.6,cc(r),scene);mesh(G.box(.12,.08,C),fr,cc(c),1.6,cc(r),scene);
  });
  // doors
  const doorTex=canvasTex(128,256,(g,w,h)=>{g.fillStyle='#4a4d52';g.fillRect(0,0,w,h);for(let y=0;y<h;y+=16){g.fillStyle='#3a3c40';g.fillRect(0,y,w,3);g.fillStyle='#5a5e64';g.fillRect(0,y+3,w,1);}for(let x=0;x<w;x+=16){g.fillStyle='#e8c000';g.beginPath();g.moveTo(x,h-30);g.lineTo(x+8,h-30);g.lineTo(x+16,h);g.lineTo(x+8,h);g.fill();g.fillStyle='#111';g.beginPath();g.moveTo(x+8,h-30);g.lineTo(x+16,h-30);g.lineTo(x+24,h);g.lineTo(x+16,h);g.fill();}});
  for(const side of['l','r']){const d=DOORS[side];
    mesh(G.box(C,WALL_H-2.6,C),wallMat,cc(d.c),(2.6+WALL_H)/2,cc(d.r),scene); // lintel
    d.mesh=mesh(G.box(.28,2.6,C),M(0xffffff,{map:doorTex,metalness:.6,roughness:.5}),side==='l'?19.86:30.14,3.95,cc(d.r),scene);
    const ex=textPlane(.7,.25,'EXIT',{color:'#00ff55',bg:'#021a06',glow:true,size:80});ex.position.set(side==='l'?20.02:29.98,2.78,33);ex.rotation.y=side==='l'?Math.PI/2:-Math.PI/2;scene.add(ex);
    // door frame indicator strip on office side (glows red when door closed)
    lampMats[side+'frame']=M(0x110000,{emissive:0xff2200,emissiveIntensity:0});
    mesh(G.box(.06,2.7,.12),lampMats[side+'frame'],side==='l'?20.06:29.94,1.35,32.06,scene);
    mesh(G.box(.06,2.7,.12),lampMats[side+'frame'],side==='l'?20.06:29.94,1.35,33.94,scene);
  }
  // door buttons
  for(const side of['l','r']){
    const x=side==='l'?20:30,sgn=side==='l'?1:-1,z=31.1;
    const pnl=mesh(G.box(.06,1,.5),M(0x1a1a1a,{metalness:.5}),x+sgn*.03,1.4,z,scene);
    btnMats[side+'door']=M(0x660000,{emissive:0xff0000,emissiveIntensity:.15});
    btnMats[side+'light']=M(0x777777,{emissive:0xffffcc,emissiveIntensity:.08});
    const bd=mesh(G.cyl(.09,.09,.08,16),btnMats[side+'door'],x+sgn*.08,1.62,z,scene);bd.rotation.z=Math.PI/2;bd.userData={act:'door',side};
    const bl=mesh(G.cyl(.09,.09,.08,16),btnMats[side+'light'],x+sgn*.08,1.18,z,scene);bl.rotation.z=Math.PI/2;bl.userData={act:'light',side};
    buttons.push(bd,bl);
    const lb1=textPlane(.36,.1,'DOOR',{color:'#ff5555',bg:'#111',glow:true,size:40});lb1.position.set(x+sgn*.065,1.77,z);lb1.rotation.y=sgn*Math.PI/2;scene.add(lb1);
    const lb2=textPlane(.36,.1,'LIGHT',{color:'#ffffaa',bg:'#111',glow:true,size:40});lb2.position.set(x+sgn*.065,1.33,z);lb2.rotation.y=sgn*Math.PI/2;scene.add(lb2);
    // corridor lamp — in the door cell so it glows through the opening from inside the office
    lampMats[side]=M(0x333322,{emissive:0xfff0bb,emissiveIntensity:0});
    mesh(G.box(.5,.08,.5),lampMats[side],side==='l'?19:31,2.95,33,scene);hangCord(side==='l'?19:31,2.95,33);
    // secondary atmosphere lamp deeper in the hall (always dim)
    mesh(G.box(.4,.06,.4),M(0x221a00,{emissive:0xff8833,emissiveIntensity:.18}),side==='l'?17:33,2.92,29,scene);hangCord(side==='l'?17:33,2.92,29);
  }

  // stage
  mesh(G.box(14,.4,4),M(0x2a1430,{roughness:.8}),25,.2,4,scene);
  const curTex=canvasTex(256,64,(g,w,h)=>{for(let x=0;x<w;x++){const v=Math.floor(60+50*Math.sin(x*.25));g.fillStyle=`rgb(${v+40},${(v*.1)|0},${(v*.15)|0})`;g.fillRect(x,0,1,h);}},3,1);
  mesh(new THREE.PlaneGeometry(14,3),M(0xffffff,{map:curTex,roughness:1,metalness:0}),25,1.5,2.03,scene);
  const sign=textPlane(5,.8,"★ KEEVY'S ★",{color:'#ff3333',bg:'#140000',border:'#ffaa00',glow:true,size:110});sign.position.set(25,2.55,2.08);scene.add(sign);
  // dining tables
  const clothTex=canvasTex(64,64,(g)=>{for(let y=0;y<8;y++)for(let x=0;x<8;x++){g.fillStyle=(x+y)%2?'#ddd':'#b22';g.fillRect(x*8,y*8,8,8);}});
  buildInstancedDiningTables(grid, GW, GH, cc, clothTex, scene, M);
  // supply room
  const shelfM=M(0x3a2a18);
  [8,11].forEach(z=>{mesh(G.box(.6,2.2,2.6),shelfM,2.4,1.1,z,scene);for(let k=0;k<4;k++)mesh(G.box(.4,.3,.4),M(0x6b5030),2.45,.35+k*.55,z+(Math.random()-.5)*1.6,scene);});
  mesh(G.sph(.36,16),M(0x2b2b2b,{metalness:.35}),2.5,2.4,9.6,scene); // spare head...
  mesh(G.box(.11,.065,.04),E(0x330000,1),2.75,2.48,9.75,scene);
  // pirate cove curtains + sign
  const purp=M(0x3a1060,{roughness:1,side:THREE.DoubleSide});
  [[8.42,.84],[9.58,.84]].forEach(([z,w])=>{const cp=mesh(new THREE.PlaneGeometry(w,2.8),purp,38.4,1.4,z,scene);cp.rotation.y=Math.PI/2;});
  const pc=textPlane(1.8,.7,'PIRATE COVE\nSORRY! OUT OF ORDER',{color:'#ffcc33',bg:'#14062a',border:'#aa66ff',size:44});pc.position.set(37.98,1.8,7);pc.rotation.y=-Math.PI/2;scene.add(pc);
  // kitchen
  mesh(G.box(.9,1,5),M(0x888888,{metalness:.8,roughness:.3}),47.4,.5,16,scene);
  mesh(G.box(1.4,1,.9),M(0x555555,{metalness:.7}),44,.5,19.4,scene);
  // hallway kid drawings
  const drawTex=()=>canvasTex(64,64,(g)=>{g.fillStyle='#eee';g.fillRect(0,0,64,64);const cols=['#e33','#33e','#3a3','#fc0','#a3e'];for(let i=0;i<6;i++){g.strokeStyle=cols[i%5];g.lineWidth=3;g.beginPath();g.arc(10+Math.random()*44,10+Math.random()*44,4+Math.random()*12,0,Math.PI*2);g.stroke();}g.fillStyle='#e33';g.fillRect(20,40,24,3);});
  [[16.01,21,1],[17.99,25,-1],[16.01,28,1],[32.01,23,1],[33.99,20,-1],[33.99,27,-1]].forEach(([x,z,s])=>{const d=mesh(new THREE.PlaneGeometry(.5,.5),M(0xffffff,{map:drawTex(),roughness:1,metalness:0}),x,1.5+Math.random()*.3,z,scene);d.rotation.y=s*Math.PI/2;d.rotation.z=(Math.random()-.5)*.3;});
  // office
  mesh(G.box(4.2,.08,1.4),M(0x4a3020),25,.8,31.2,scene);
  mesh(G.box(4,.76,1.2),M(0x2a1a0e),25,.38,31.2,scene);
  mesh(G.box(.9,.6,.1),M(0x111111),24.2,1.15,30.8,scene);
  mesh(new THREE.PlaneGeometry(.8,.5),new THREE.MeshBasicMaterial({color:0x0a3a14}),24.2,1.15,30.86,scene);
  fan=new THREE.Group();fan.position.set(26.3,1.2,31);scene.add(fan);
  mesh(G.cyl(.05,.12,.35,10),M(0x222222),0,-.2,0,fan);
  const blades=new THREE.Group();blades.position.z=.08;fan.add(blades);fan.userData.blades=blades;
  for(let i=0;i<3;i++){const b=mesh(G.box(.06,.26,.01),M(0x555555,{metalness:.7}),0,.13,0);const holder=new THREE.Group();holder.rotation.z=i*Math.PI*2/3;holder.add(b);blades.add(holder);}
  mesh(G.cyl(.06,.06,.12,10),M(0xf0c8d8),25.4,.9,31.2,scene);mesh(G.sph(.065,10),M(0xff88aa),25.4,.98,31.2,scene);mesh(G.cyl(.008,.008,.08,6),M(0xffffff),25.4,1.06,31.2,scene);
  const post=textPlane(1.6,1,'CELEBRATE!',{color:'#ffdd33',bg:'#3a0a0a',border:'#ff3333',size:90});post.position.set(25,2,30.02);scene.add(post);
  const post2=textPlane(1.4,.8,"LET'S EAT!!!",{color:'#fff',bg:'#0a2a3a',border:'#33ccff',size:80});post2.position.set(25,1.8,37.98);post2.rotation.y=Math.PI;scene.add(post2);
  lampMats.office=M(0x333333,{emissive:0xffe0a0,emissiveIntensity:1});
  mesh(G.box(1.2,.05,.4),lampMats.office,25,2.97,34,scene);hangCord(24.6,2.97,34);hangCord(25.4,2.97,34);

  // lights
  Lt.amb=new THREE.AmbientLight(0x404858,.14);scene.add(Lt.amb);
  Lt.office=new THREE.PointLight(0xffc880,1.1,13,1.5);Lt.office.position.set(25,2.8,34);scene.add(Lt.office);
  Lt.dining=new THREE.PointLight(0x9fb4ff,.55,18,1.5);Lt.dining.position.set(25,2.8,12);scene.add(Lt.dining);
  Lt.stage=new THREE.SpotLight(0xff99cc,1.1,18,Math.PI/5,.5,1);Lt.stage.position.set(25,2.9,10);Lt.stage.target.position.set(25,0,4);scene.add(Lt.stage,Lt.stage.target);
  Lt.supply=new THREE.PointLight(0x99aa88,.35,9,1.5);Lt.supply.position.set(6,2.6,10);scene.add(Lt.supply);
  Lt.cove=new THREE.PointLight(0x8844ff,.6,9,1.5);Lt.cove.position.set(44,2.6,9);scene.add(Lt.cove);
  Lt.kitchen=new THREE.PointLight(0xccffcc,.2,9,1.5);Lt.kitchen.position.set(44,2.6,16);scene.add(Lt.kitchen);
  Lt.hallL=new THREE.PointLight(0x99b4ff,.7,14,1.2);Lt.hallL.position.set(17,2.8,23);scene.add(Lt.hallL);
  Lt.hallR=new THREE.PointLight(0x99b4ff,.7,14,1.2);Lt.hallR.position.set(33,2.8,23);scene.add(Lt.hallR);
  Lt.doorL=new THREE.SpotLight(0xfff5cc,0,11,Math.PI/3.5,.35,1.1);Lt.doorL.position.set(19.5,2.85,33);Lt.doorL.target.position.set(13,0.4,33);scene.add(Lt.doorL,Lt.doorL.target);
  Lt.doorR=new THREE.SpotLight(0xfff5cc,0,11,Math.PI/3.5,.35,1.1);Lt.doorR.position.set(30.5,2.85,33);Lt.doorR.target.position.set(37,0.4,33);scene.add(Lt.doorR,Lt.doorR.target);
  // fill light inside door cell for better corridor visibility
  Lt.doorLfill=new THREE.PointLight(0xffe8aa,0,7,2);Lt.doorLfill.position.set(18.5,2.2,33);scene.add(Lt.doorLfill);
  Lt.doorRfill=new THREE.PointLight(0xffe8aa,0,7,2);Lt.doorRfill.position.set(31.5,2.2,33);scene.add(Lt.doorRfill);
  Lt.flash=new THREE.SpotLight(0xfff5dd,0,24,Math.PI/7,.45,1.2);Lt.flash.position.set(.2,-.2,0);camera.add(Lt.flash);
  const ft=new THREE.Object3D();ft.position.set(0,0,-5);camera.add(ft);Lt.flash.target=ft;
  Lt.js=new THREE.PointLight(0xffaa88,0,6,1.2);Lt.js.position.set(0,.6,-.1);camera.add(Lt.js);
  buildExtraRooms();
  buildMoreRooms();
  buildOutside();
  buildRealismDetails();
  buildNewWings();
  buildFriendsWorld();
  if(UPD)updDecorateWorld(UPD); // the owner's current update decorates the pizzeria
  // Convert 25+ static PointLights into a fixed-pool Spatial Light Manager (zero shader recompiles!)
  lightManager = new LightManager(scene, 8);
  lightManager.captureScenePointLights(Lt, GFX_MINOR_LIGHTS);
  applyGraphics();

  // animatronics
  for(const id of['keevy','cado','poopy','lily','robot']){const m=buildAnimatronic(id);scene.add(m);chars[id]={id,model:m};}
  // Eater, Smiler and Jumpbox only join the shared night when a player picks them (otherwise each guard
  // meets their own computer-run ones, see friendsTick); hidden and skipped by the AI until then
  for(const id of SPECIAL_ANIMS){const m=buildAnimatronic(id);m.visible=false;scene.add(m);chars[id]={id,model:m,special:true};}
  golden=buildAnimatronic('golden');golden.visible=false;scene.add(golden);
  golden.userData.slump=true;golden.userData.legL.rotation.x=golden.userData.legR.rotation.x=-1.5;golden.userData.head.rotation.z=.35;golden.userData.armL.rotation.z=-.2;golden.userData.armR.rotation.z=.2;

  // battery pickup
  battery=new THREE.Group();battery.visible=false;scene.add(battery);
  mesh(G.cyl(.12,.12,.36,16),M(0xffcc00,{emissive:0xffaa00,emissiveIntensity:.8}),0,0,0,battery);
  mesh(G.cyl(.06,.06,.06,12),M(0xcccccc,{metalness:.8}),0,.21,0,battery);
  mesh(G.cyl(.125,.125,.1,16),M(0x111111),0,-.12,0,battery);

  // Mark selective shadow casters (animatronics, walls, doors) and freeze static world matrices
  gfxEngine.markSelectiveShadows(scene, camera, wallMesh, DOORS, chars);
  const dynamicRoots = [
    camera, fan, battery, golden,
    DOORS.l.mesh, DOORS.r.mesh,
    ...Object.values(chars).map(c => c.model),
  ];
  freezeStaticWorld(scene, dynamicRoots);
  addEventListener('resize',()=>{gfxResize();camera.aspect=secCam.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();secCam.updateProjectionMatrix();});
  requestAnimationFrame(loop);
}

// ═══════════ 3D LOBBY ═══════════
let lobbyScene=null,lobbyActive=false,lobbyAvatarMap={},lobbyPeerPositions={},lobbyPosTimer=null;
let lobbyPlayerNames=[]; // list of {name,role} — kept in sync for all modes
const LOBBY_AVATAR_COLS=[0xff4455,0x4488ff,0xffaa00,0x44ff88,0xff44ff,0x44ffff,0xff8844,0x88ff44];

function initLobbyScene(){
  lobbyScene=new THREE.Scene();
  lobbyScene.background=new THREE.Color(0x0d0018);
  lobbyScene.fog=new THREE.FogExp2(0x0d0018,.018);
  const SZ=28,H=4.2;
  // Colorful checkerboard floor
  const fTex=canvasTex(256,256,(g,w,h)=>{const c=['#3a0055','#220033','#0a0022','#150030'];for(let y=0;y<8;y++)for(let x=0;x<8;x++){g.fillStyle=c[(x+y)%c.length];g.fillRect(x*32,y*32,32,32);}},1,1);
  const fl=new THREE.Mesh(new THREE.PlaneGeometry(SZ,SZ),new THREE.MeshStandardMaterial({color:0xffffff,map:fTex,roughness:.7}));fl.rotation.x=-Math.PI/2;lobbyScene.add(fl);
  // Ceiling
  const ce=new THREE.Mesh(new THREE.PlaneGeometry(SZ,SZ),new THREE.MeshStandardMaterial({color:0x221133,roughness:.9}));ce.rotation.x=Math.PI/2;ce.position.y=H;lobbyScene.add(ce);
  // Walls
  const wallM=new THREE.MeshStandardMaterial({color:0x331144,roughness:.85});
  [[0,H/2,-SZ/2,SZ,H,.3],[0,H/2,SZ/2,SZ,H,.3]].forEach(([x,y,z,w,h,d])=>mesh(G.box(w,h,d),wallM,x,y,z,lobbyScene));
  [[-SZ/2,H/2,0,.3,H,SZ],[SZ/2,H/2,0,.3,H,SZ]].forEach(([x,y,z,w,h,d])=>mesh(G.box(w,h,d),wallM,x,y,z,lobbyScene));
  // Lights
  lobbyScene.add(new THREE.AmbientLight(0xffeeff,.55));
  [[0,3.8,0,0xffccee,1.4,18],[-8,3.6,-8,0xaaccff,.9,13],[8,3.6,8,0xffcc88,.9,13],[-8,3.6,8,0xccffcc,.7,11],[8,3.6,-8,0xffaaff,.7,11]].forEach(([x,y,z,c,i,r])=>{const l=new THREE.PointLight(c,i,r,1.5);l.position.set(x,y,z);lobbyScene.add(l);});
  // String lights along ceiling perimeter
  const strCols=[0xff2222,0xffaa00,0x22ff44,0x2244ff,0xff22ff];
  for(let i=0;i<28;i++){const a=i/28*Math.PI*2,r=SZ/2-.8,lx=Math.cos(a)*r,lz=Math.sin(a)*r;const lb=new THREE.Mesh(new THREE.SphereGeometry(.1,6,5),new THREE.MeshStandardMaterial({color:strCols[i%5],emissive:strCols[i%5],emissiveIntensity:2}));lb.position.set(lx,H-.12,lz);lobbyScene.add(lb);}
  // Balloons
  const bCols=[0xdd2222,0x2244dd,0xdd8800,0x22aa44,0xaa22dd,0xddcc00,0xff4488,0x44ffcc];
  const bSpots=[[-10,3,-10],[6,3.4,-12],[10,3.1,-10],[-6,3.3,-11],[-11,3.2,8],[-7,3.5,10],[11,3.0,8],[7,3.4,10],[-3,3.3,-5],[3,3.5,-5],[-12,3.1,0],[12,3.3,0],[0,3.4,7],[-5,3.2,11],[5,3.5,-8]];
  bSpots.forEach(([x,y,z],i)=>{
    const col=bCols[i%bCols.length];
    const bm=new THREE.Mesh(new THREE.SphereGeometry(.42,10,8),new THREE.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:.3,roughness:.4}));
    bm.position.set(x,y,z);bm.userData.floatBase=y;bm.userData.floatPh=Math.random()*Math.PI*2;lobbyScene.add(bm);
    // string
    const pts=new Float32Array([x,y-.42,z,x+(Math.random()-.5)*.3,y-1.6,z+(Math.random()-.5)*.3]);
    const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(pts,3));
    lobbyScene.add(new THREE.Line(sg,new THREE.LineBasicMaterial({color:0xaaaaaa,opacity:.5,transparent:true})));
    // small light on balloon
    if(i%3===0){const bl=new THREE.PointLight(col,.15,2.5,2);bl.position.set(x,y,z);bl.userData.minor=true;bl.visible=!gfxFewLights();lobbyScene.add(bl);}
  });
  // "Five Nights at Keevy's" sign
  const signTex=canvasTex(512,128,(g,w,h)=>{g.fillStyle='#0a0010';g.fillRect(0,0,w,h);g.strokeStyle='#ffaa00';g.lineWidth=5;g.strokeRect(4,4,w-8,h-8);g.fillStyle='#cc0000';g.font='bold 34px Courier New';g.textAlign='center';g.textBaseline='middle';g.fillText('★ FIVE NIGHTS AT KEEVY\'S ★',w/2,h/2-16);g.fillStyle='#ff8800';g.font='bold 22px Courier New';g.fillText('H O R R O R   3 D',w/2,h/2+22);});
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(11,2.8),new THREE.MeshBasicMaterial({map:signTex,side:THREE.DoubleSide}));sign.position.set(0,2.4,-SZ/2+.15);lobbyScene.add(sign);
  // Colored streamers on walls
  const streamCols=[0xff2244,0x4422ff,0xffaa00,0x22ff44];
  streamCols.forEach((c,i)=>{
    const s=new THREE.Mesh(G.box(.08,.06,SZ-.5),new THREE.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:.4}));
    s.position.set(i%2===0?-SZ/2+.2:SZ/2-.2,H-0.05,(i<2?-1:1)*3);lobbyScene.add(s);
  });
  // Tables with party hats
  [[-6,0,-6],[6,0,-6],[0,0,5]].forEach(([x,,z])=>{
    mesh(G.box(1.8,.06,1.2),new THREE.MeshStandardMaterial({color:0xffeedd,roughness:.8}),x,.76,z,lobbyScene);
    mesh(G.cyl(.08,.12,.74,8),new THREE.MeshStandardMaterial({color:0x333333}),x,.37,z,lobbyScene);
    for(let k=0;k<3;k++){const hx=x+(Math.random()-.5)*.8,hz=z+(Math.random()-.5)*.6;mesh(G.cone(.09,.25,10),new THREE.MeshStandardMaterial({color:[0xff3366,0x33ccff,0xffcc00,0x66ff66][k%4]}),hx,.92,hz,lobbyScene);}
  });
}

// ═══════════ COSTUME LOOKS ═══════════
// Every guard is a little figure (legs, belt, torso, arms, hands, head). Each costume prints its own
// design on the chest, adds extra pieces (capes, wings, tails, robes, props) and the rarest ones glow.
const hexCss=n=>'#'+((n>>>0)&0xffffff).toString(16).padStart(6,'0');
const shadeHex=(hex,f)=>new THREE.Color(hex).multiplyScalar(f).getHex();
function printStar(g,x,y,r,col){g.fillStyle=col;g.beginPath();for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2,rr=i%2?r*.45:r;g.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr);}g.closePath();g.fill();}
function printText(g,t,x,y,size,col){g.fillStyle=col;g.font=`bold ${size}px Arial`;g.textAlign='center';g.textBaseline='middle';g.fillText(t,x,y);}
function printDots(g,W,H,cols,n,r){for(let i=0;i<n;i++){g.fillStyle=cols[i%cols.length];g.beginPath();g.arc(Math.random()*W,Math.random()*H,r*(.6+Math.random()*.6),0,Math.PI*2);g.fill();}}
function printLapels(g,W,H,lapel,shirt){g.fillStyle=shirt;g.beginPath();g.moveTo(W*.32,0);g.lineTo(W*.68,0);g.lineTo(W*.5,H*.7);g.fill();g.fillStyle=lapel;[[.32,.18],[.68,.82]].forEach(([a,b])=>{g.beginPath();g.moveTo(W*a,0);g.lineTo(W*.5,H*.7);g.lineTo(W*b,H*.35);g.fill();});}
function printBowtie(g,W,y,col){g.fillStyle=col;g.beginPath();g.moveTo(W*.5,y);g.lineTo(W*.36,y-9);g.lineTo(W*.36,y+9);g.fill();g.beginPath();g.moveTo(W*.5,y);g.lineTo(W*.64,y-9);g.lineTo(W*.64,y+9);g.fill();g.fillRect(W*.47,y-4,W*.06,8);}
function printEmblem(g,W,H,bg,fg,letter){g.fillStyle=bg;g.beginPath();g.moveTo(W*.5,H*.12);g.lineTo(W*.78,H*.42);g.lineTo(W*.5,H*.82);g.lineTo(W*.22,H*.42);g.closePath();g.fill();g.strokeStyle=fg;g.lineWidth=4;g.stroke();printText(g,letter,W*.5,H*.45,44,fg);}
const OUTFIT_PRINTS={
  _guard:(g,W,H)=>{g.fillStyle='rgba(0,0,0,.25)';g.fillRect(W*.12,H*.3,W*.26,H*.2);g.fillRect(W*.62,H*.3,W*.26,H*.2);printStar(g,W*.26,H*.2,13,'#ffd34d');printText(g,'SECURITY',W*.5,H*.82,17,'#ffffffcc');g.fillStyle='rgba(255,255,255,.15)';g.fillRect(W*.49,0,3,H);},
  party:(g,W,H)=>{printDots(g,W,H,['#ffee33','#33ddff','#66ff66','#ffffff','#ff3355'],60,4);printText(g,'PARTY!',W*.5,H*.5,26,'#fff');},
  ninja:(g,W,H)=>{g.strokeStyle='#aa1122';g.lineWidth=16;g.beginPath();g.moveTo(0,H*.15);g.lineTo(W,H*.85);g.stroke();g.fillStyle='rgba(255,255,255,.06)';for(let i=0;i<6;i++)g.fillRect(0,i*24,W,2);},
  pirate:(g,W,H)=>{for(let i=0;i<8;i++){g.fillStyle=i%2?'#eeeeee':'#cc2222';g.fillRect(W*.28,i*H/8,W*.44,H/8);}g.fillStyle='#3a220e';g.fillRect(0,0,W*.3,H);g.fillRect(W*.7,0,W*.3,H);g.fillStyle='#ffd34d';[.3,.55,.8].forEach(y=>{g.beginPath();g.arc(W*.25,H*y,4,0,7);g.fill();});},
  space:(g,W,H)=>{g.fillStyle='#d8dde6';g.fillRect(0,0,W,H);g.fillStyle='#223355';g.fillRect(W*.25,H*.2,W*.5,H*.42);['#ff3344','#33ff66','#ffcc22','#33ccff'].forEach((c,i)=>{g.fillStyle=c;g.fillRect(W*.3+i*15,H*.28,10,10);});g.fillStyle='#33ccff';g.fillRect(W*.3,H*.46,W*.4,6);g.fillStyle='#ff6622';g.fillRect(0,H*.78,W,8);},
  vampire:(g,W,H)=>{printLapels(g,W,H,'#120008','#f2f2f2');printBowtie(g,W,H*.12,'#bb0022');g.fillStyle='#bb0022';g.beginPath();g.arc(W*.5,H*.42,6,0,7);g.fill();},
  robot:(g,W,H)=>{g.strokeStyle='#8fb3ff';g.lineWidth=2;g.strokeRect(W*.15,H*.15,W*.7,H*.62);for(let i=0;i<3;i++){g.fillStyle=['#33ffcc','#ffcc33','#ff3366'][i];g.beginPath();g.arc(W*(.33+i*.17),H*.33,8,0,7);g.fill();}g.fillStyle='#33ffcc';for(let i=0;i<5;i++)g.fillRect(W*.25,H*(.5+i*.05),W*(.2+Math.random()*.3),4);},
  wizard:(g,W,H)=>{for(let i=0;i<9;i++)printStar(g,Math.random()*W,Math.random()*H,4+Math.random()*5,'#ffd34d');g.fillStyle='#ffd34d';g.beginPath();g.arc(W*.5,H*.42,15,0,7);g.fill();g.fillStyle=hexCss(0x220044);g.beginPath();g.arc(W*.56,H*.38,14,0,7);g.fill();},
  golden:(g,W,H)=>{for(let y=0;y<H;y+=16)for(let x=(y/16%2)*8;x<W;x+=16){g.fillStyle='rgba(255,255,220,.35)';g.fillRect(x,y,8,8);}printStar(g,W*.5,H*.45,20,'#fff6c0');},
  cosmic:(g,W,H)=>{const gr=g.createRadialGradient(W*.5,H*.5,4,W*.5,H*.5,W*.6);gr.addColorStop(0,'#cc66ff');gr.addColorStop(1,'#160030');g.fillStyle=gr;g.fillRect(0,0,W,H);printDots(g,W,H,['#ffffff','#ccddff','#ffccff'],70,1.4);printStar(g,W*.5,H*.45,14,'#ffffff');},
  chef:(g,W,H)=>{g.fillStyle='#333';[.25,.45,.65].forEach(y=>[.38,.62].forEach(x=>{g.beginPath();g.arc(W*x,H*y,5,0,7);g.fill();}));g.fillStyle='#cc2222';g.fillRect(0,H*.82,W,H*.18);printText(g,'🍕',W*.5,H*.9,18,'#fff');},
  cat:(g,W,H)=>{g.fillStyle='#e8e8e8';g.beginPath();g.ellipse(W*.5,H*.55,W*.2,H*.32,0,0,7);g.fill();},
  cowboy:(g,W,H)=>{g.fillStyle='#eadcc0';g.fillRect(W*.3,0,W*.4,H);g.fillStyle='#5a3311';g.fillRect(0,0,W*.32,H);g.fillRect(W*.68,0,W*.32,H);printStar(g,W*.2,H*.32,12,'#ffd34d');},
  bunny:(g,W,H)=>{g.fillStyle='#ffffff';g.beginPath();g.ellipse(W*.5,H*.58,W*.24,H*.34,0,0,7);g.fill();g.fillStyle='#ff88bb';g.beginPath();g.arc(W*.5,H*.2,6,0,7);g.fill();},
  magician:(g,W,H)=>{printLapels(g,W,H,'#05050c','#ffffff');printBowtie(g,W,H*.12,'#cc1133');g.fillStyle='#111';[.35,.5].forEach(y=>{g.beginPath();g.arc(W*.5,H*y,3,0,7);g.fill();});},
  santa:(g,W,H)=>{g.fillStyle='#ffffff';g.fillRect(W*.44,0,W*.12,H);g.fillStyle='#111';[.25,.5,.75].forEach(y=>{g.beginPath();g.arc(W*.5,H*y,4,0,7);g.fill();});},
  angel:(g,W,H)=>{g.fillStyle='#ffd34d';g.fillRect(W*.46,0,W*.08,H);g.fillRect(0,H*.88,W,H*.12);g.strokeStyle='#ffe9a0';g.lineWidth=3;g.beginPath();g.moveTo(W*.2,0);g.lineTo(W*.5,H*.5);g.lineTo(W*.8,0);g.stroke();},
  devil:(g,W,H)=>{for(let i=0;i<6;i++){g.fillStyle=i%2?'#ff7711':'#ffcc22';g.beginPath();const x=i*W/5;g.moveTo(x-12,H);g.quadraticCurveTo(x-4,H*.55,x+2,H*.35);g.quadraticCurveTo(x+6,H*.65,x+14,H);g.fill();}},
  balloonbuddy:(g,W,H)=>{for(let i=0;i<8;i++){g.fillStyle=i%2?'#ffffff':'#dd2222';g.fillRect(0,i*H/8,W,H/8);}printText(g,'BB',W*.5,H*.5,40,'#1a55dd');},
  keevysuit:(g,W,H)=>{g.fillStyle='#c8955a';g.beginPath();g.ellipse(W*.5,H*.6,W*.28,H*.36,0,0,7);g.fill();printBowtie(g,W,H*.1,'#111111');},
  ownersuit:(g,W,H)=>{printLapels(g,W,H,'#c99400','#fff7e0');g.fillStyle='rgba(255,255,255,.3)';for(let i=0;i<20;i++)g.fillRect(Math.random()*W,Math.random()*H,2,2);g.fillStyle='#6622aa';g.fillRect(W*.12,H*.2,W*.12,H*.08);},
  firefighter:(g,W,H)=>{g.fillStyle='#e6e600';g.fillRect(0,H*.55,W,12);g.fillRect(0,H*.82,W,12);g.fillStyle='#cfd8dc';g.fillRect(0,H*.55+4,W,4);g.fillRect(0,H*.82+4,W,4);g.fillStyle='#e6e600';g.fillRect(W*.2,0,10,H*.55);g.fillRect(W*.72,0,10,H*.55);},
  police:(g,W,H)=>{printStar(g,W*.26,H*.25,13,'#ffd34d');g.fillStyle='rgba(255,255,255,.15)';g.fillRect(W*.6,H*.18,W*.26,H*.18);g.fillStyle='#222';g.fillRect(W*.66,H*.05,W*.1,H*.2);g.fillStyle='#ccc';[.3,.5,.7].forEach(y=>{g.beginPath();g.arc(W*.5,H*y,3,0,7);g.fill();});},
  knight:(g,W,H)=>{g.fillStyle='#ffffff';g.fillRect(W*.25,0,W*.5,H);g.fillStyle='#cc1122';g.fillRect(W*.45,H*.1,W*.1,H*.75);g.fillRect(W*.3,H*.3,W*.4,H*.1);g.strokeStyle='rgba(0,0,0,.3)';g.lineWidth=2;for(let y=8;y<H;y+=14){g.beginPath();g.moveTo(0,y);g.lineTo(W*.25,y);g.moveTo(W*.75,y);g.lineTo(W,y);g.stroke();}},
  viking:(g,W,H)=>{for(let i=0;i<300;i++){g.fillStyle=`rgba(${60+Math.random()*60|0},${40+Math.random()*40|0},20,.6)`;g.fillRect(Math.random()*W,Math.random()*H*.35,2,6);}g.fillStyle='#8a8f96';g.beginPath();g.arc(W*.5,H*.6,14,0,7);g.fill();g.strokeStyle='#5a3a1a';g.lineWidth=4;g.stroke();},
  clown:(g,W,H)=>{printDots(g,W,H,['#ff3355','#3388ff','#33cc66','#aa44ff'],22,9);g.fillStyle='#ffffff';[.3,.55,.8].forEach(y=>{g.beginPath();g.arc(W*.5,H*y,8,0,7);g.fill();});},
  detective:(g,W,H)=>{printLapels(g,W,H,'#6a4a22','#e8e2d0');g.fillStyle='#3a2a14';[.45,.65].forEach(y=>[.35,.65].forEach(x=>{g.beginPath();g.arc(W*x,H*y,4,0,7);g.fill();}));g.fillStyle='#4a2a14';g.fillRect(W*.47,H*.05,W*.06,H*.4);},
  witch:(g,W,H)=>{g.strokeStyle='#8833cc';g.lineWidth=3;for(let i=0;i<5;i++){g.beginPath();g.moveTo(W*.38,H*(.2+i*.14));g.lineTo(W*.62,H*(.27+i*.14));g.moveTo(W*.62,H*(.2+i*.14));g.lineTo(W*.38,H*(.27+i*.14));g.stroke();}},
  graduate:(g,W,H)=>{g.fillStyle='#ffcc00';g.beginPath();g.moveTo(W*.25,0);g.lineTo(W*.4,0);g.lineTo(W*.45,H);g.lineTo(W*.3,H);g.fill();g.beginPath();g.moveTo(W*.75,0);g.lineTo(W*.6,0);g.lineTo(W*.55,H);g.lineTo(W*.7,H);g.fill();},
  builder:(g,W,H)=>{g.fillStyle='#ffee33';g.fillRect(0,H*.45,W,12);g.fillRect(0,H*.75,W,12);g.fillRect(W*.18,0,12,H);g.fillRect(W*.72,0,12,H);printText(g,'CREW',W*.5,H*.25,22,'#222');},
  baseball:(g,W,H)=>{g.fillStyle='#1a2a6a';for(let x=6;x<W;x+=14)g.fillRect(x,0,2,H);printText(g,'07',W*.5,H*.55,46,'#cc1122');printText(g,'KEEVS',W*.5,H*.2,20,'#1a2a6a');},
  superhero:(g,W,H)=>printEmblem(g,W,H,'#ffcc00','#cc1122','K'),
  dino:(g,W,H)=>{g.fillStyle='#bfe8a0';g.beginPath();g.ellipse(W*.5,H*.6,W*.26,H*.4,0,0,7);g.fill();g.strokeStyle='#8fc070';g.lineWidth=3;for(let i=0;i<5;i++){g.beginPath();g.moveTo(W*.3,H*(.3+i*.12));g.lineTo(W*.7,H*(.3+i*.12));g.stroke();}},
  pumpkinhead:(g,W,H)=>{g.strokeStyle='#44aa33';g.lineWidth=4;g.beginPath();g.moveTo(0,H*.2);for(let x=0;x<=W;x+=16)g.quadraticCurveTo(x+8,H*(.05+Math.random()*.4),x+16,H*.25);g.stroke();for(let i=0;i<5;i++){g.fillStyle='#ff8800';g.beginPath();g.arc(Math.random()*W,H*(.5+Math.random()*.4),7,0,7);g.fill();}},
  banana:(g,W,H)=>{g.strokeStyle='#b89a20';g.lineWidth=3;[.3,.5,.7].forEach(x=>{g.beginPath();g.moveTo(W*x,0);g.quadraticCurveTo(W*(x+.08),H*.5,W*x,H);g.stroke();});g.fillStyle='#5a3a10';g.fillRect(W*.45,0,W*.1,8);},
  captainkeevy:(g,W,H)=>{g.fillStyle='#c8955a';g.beginPath();g.ellipse(W*.5,H*.6,W*.3,H*.38,0,0,7);g.fill();printEmblem(g,W,H,'#cc1122','#ffcc00','K');},
  dragonking:(g,W,H)=>{g.fillStyle='#ffcc00';g.fillRect(W*.25,0,W*.5,H);g.fillStyle='#8a1a1a';g.beginPath();g.moveTo(W*.5,H*.15);g.lineTo(W*.68,H*.4);g.lineTo(W*.6,H*.42);g.lineTo(W*.7,H*.75);g.lineTo(W*.5,H*.6);g.lineTo(W*.3,H*.75);g.lineTo(W*.4,H*.42);g.lineTo(W*.32,H*.4);g.closePath();g.fill();},
  creatorhoodie:(g,W,H)=>{g.fillStyle='rgba(0,0,0,.2)';g.fillRect(W*.2,H*.62,W*.6,H*.28);g.fillStyle='#ff2244';g.fillRect(W*.3,H*.15,W*.4,H*.22);printText(g,'● LIVE',W*.5,H*.26,17,'#ffffff');g.strokeStyle='#ffffff';g.lineWidth=3;[.42,.58].forEach(x=>{g.beginPath();g.moveTo(W*x,0);g.lineTo(W*x,H*.12);g.stroke();});},
};
// glowing prints and the colour of each costume's eyes
const OUTFIT_GLOW={robot:.6,space:.35,cosmic:.8,creatorhoodie:.5,firefighter:.4,golden:.3};
const OUTFIT_EYES={robot:0x33ffee,space:0x66ccff,angel:0xffdd55,cosmic:0xdd88ff,golden:0xffee88,ownersuit:0xffd34d,creatorhoodie:0x22ffee,dragonking:0xffaa00,pumpkinhead:0xffaa00};
// the rarest costumes shimmer with an aura
const OUTFIT_AURA={golden:0xffd84a,ownersuit:0xffcc33,cosmic:0xbb66ff,angel:0xfff0b0,devil:0xff4411,dragonking:0xff8822,pumpkinhead:0xff8800,creatorhoodie:0x22ffee,captainkeevy:0xffcc00,keevysuit:0xcc8844,balloonbuddy:0x66aaff,banana:0xffee55};
const outfitTexCache={};
function outfitTex(id,base){
  const key=(id||'guard')+':'+base;if(outfitTexCache[key])return outfitTexCache[key];
  const draw=OUTFIT_PRINTS[id]||OUTFIT_PRINTS._guard;
  const t=canvasTex(128,128,(g,W,H)=>{g.fillStyle=hexCss(base);g.fillRect(0,0,W,H);draw(g,W,H);});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
  return outfitTexCache[key]=t;
}
let _sparkTex=null;
function sparkTex(){if(_sparkTex)return _sparkTex;_sparkTex=canvasTex(32,32,(g,W,H)=>{const gr=g.createRadialGradient(W/2,H/2,0,W/2,H/2,W/2);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.3,'rgba(255,255,255,.6)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,W,H);});return _sparkTex;}
// ── Realistic people ──
// A life-size guard (about 1.75 m) with real proportions, a painted face, hair, hands and fingers.
// Costumes were designed on the old toy-shaped body, so humanizeAvatar() moves every costume piece onto this one.
const HAIR_COLS=[0x2a1a10,0x3b2414,0x5a3a1e,0x16110d,0x8a5a2b,0xb8893e,0x6a2a14,0x222222];
const EYE_COLS=['#3a2414','#4a6a8a','#2f5a3a','#5a3a1e','#2a3a5a'];
function nameHash(s){let h=7;for(const ch of String(s||'guard'))h=(h*31+ch.charCodeAt(0))>>>0;return h;}
const faceTexCache={};
// The face is painted onto the head sphere: u=.75 is the front of the face, v=.5 is eye level
function humanFaceTex(skinCol,eyeCss,hairCol){
  const key=skinCol+':'+eyeCss+':'+hairCol;if(faceTexCache[key])return faceTexCache[key];
  const t=canvasTex(512,256,(g,W,H)=>{
    const skin=new THREE.Color(skinCol),css=c=>'#'+c.getHexString();
    g.fillStyle=css(skin);g.fillRect(0,0,W,H);
    // soft shading: darker toward the sides and under the brow, warm cheeks
    const cx=W*.75;
    const sh=g.createRadialGradient(cx,H*.55,10,cx,H*.55,W*.3);sh.addColorStop(0,'rgba(0,0,0,0)');sh.addColorStop(1,'rgba(40,20,10,.28)');g.fillStyle=sh;g.fillRect(0,0,W,H);
    [-1,1].forEach(s=>{const x=cx+s*36,gr=g.createRadialGradient(x,H*.6,2,x,H*.6,26);gr.addColorStop(0,'rgba(210,90,80,.22)');gr.addColorStop(1,'rgba(210,90,80,0)');g.fillStyle=gr;g.fillRect(x-26,H*.6-26,52,52);});
    const hair=css(new THREE.Color(hairCol));
    [-1,1].forEach(s=>{
      const ex=cx+s*30,ey=H*.5;
      // eye socket shadow
      const so=g.createRadialGradient(ex,ey-2,2,ex,ey-2,18);so.addColorStop(0,'rgba(60,30,20,.25)');so.addColorStop(1,'rgba(60,30,20,0)');g.fillStyle=so;g.fillRect(ex-18,ey-20,36,36);
      // almond-shaped eye
      g.fillStyle='#f4efe8';g.beginPath();g.moveTo(ex-12,ey);g.quadraticCurveTo(ex,ey-8,ex+12,ey);g.quadraticCurveTo(ex,ey+6,ex-12,ey);g.fill();
      g.fillStyle=eyeCss;g.beginPath();g.arc(ex+s*-1,ey-.5,4.6,0,7);g.fill();
      g.fillStyle='#050505';g.beginPath();g.arc(ex+s*-1,ey-.5,2.1,0,7);g.fill();
      g.fillStyle='rgba(255,255,255,.9)';g.fillRect(ex+s*-1-2,ey-3,1.6,1.6);
      // lashes and lid crease
      g.strokeStyle='#1a120c';g.lineWidth=1.8;g.beginPath();g.moveTo(ex-12,ey);g.quadraticCurveTo(ex,ey-8,ex+12,ey);g.stroke();
      g.strokeStyle='rgba(80,45,30,.45)';g.lineWidth=1;g.beginPath();g.moveTo(ex-10,ey-6);g.quadraticCurveTo(ex,ey-12,ex+11,ey-5);g.stroke();
      g.strokeStyle='rgba(80,45,30,.35)';g.beginPath();g.moveTo(ex-10,ey+2);g.quadraticCurveTo(ex,ey+6,ex+10,ey+2);g.stroke();
      // eyebrows
      g.strokeStyle=hair;g.lineWidth=3.2;g.lineCap='round';g.beginPath();g.moveTo(ex-s*13,ey-13);g.quadraticCurveTo(ex+s*2,ey-17,ex+s*14,ey-13);g.stroke();
    });
    // nose shading and nostrils
    g.strokeStyle='rgba(90,50,35,.35)';g.lineWidth=1.4;g.beginPath();g.moveTo(cx-4,H*.5);g.quadraticCurveTo(cx-6,H*.6,cx-7,H*.63);g.stroke();
    g.fillStyle='rgba(60,25,20,.55)';[-1,1].forEach(s=>{g.beginPath();g.ellipse(cx+s*4.5,H*.635,2.4,1.4,0,0,7);g.fill();});
    // lips
    const ly=H*.665;
    g.fillStyle='rgba(165,75,70,.85)';g.beginPath();g.moveTo(cx-17,ly);g.quadraticCurveTo(cx-6,ly-5,cx,ly-3);g.quadraticCurveTo(cx+6,ly-5,cx+17,ly);g.quadraticCurveTo(cx,ly+7,cx-17,ly);g.fill();
    g.strokeStyle='rgba(70,25,25,.8)';g.lineWidth=1.3;g.beginPath();g.moveTo(cx-17,ly);g.quadraticCurveTo(cx,ly+1.5,cx+17,ly);g.stroke();
    g.strokeStyle='rgba(90,50,35,.25)';g.beginPath();g.moveTo(cx-8,ly+11);g.quadraticCurveTo(cx,ly+13,cx+8,ly+11);g.stroke();
  });
  t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.ClampToEdgeWrapping;
  return faceTexCache[key]=t;
}
function buildAvatarFigure(g,cid,cdata,bodyCol,headCol,name){
  const metal=cid==='robot'||cid==='knight'||cid==='golden'||cid==='ownersuit'||cid==='dragonking';
  // only robots and armour have metal faces and hands; a shiny suit still has a normal face (metal looks black without reflections)
  const metalSkin=cid==='robot'||cid==='knight'||cid==='dragonking';
  const mat=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:metal?.3:.7,metalness:metal?.75:.05},o||{}));
  const cloth=mat(bodyCol),pants=mat(cdata&&cdata.pantsCol!=null?cdata.pantsCol:shadeHex(bodyCol,cid?.6:.45)),skin=mat(headCol,{metalness:metalSkin?.6:0,roughness:metalSkin?.3:.55});
  const add=(geo,m,x,y,z,par)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.userData.human=true;(par||g).add(o);return o;};
  const grp=(x,y,z,par)=>{const o=new THREE.Group();o.position.set(x,y,z);o.userData.human=true;(par||g).add(o);return o;};
  const P={};
  // legs: thigh, knee, shin
  P.legs=[-1,1].map(s=>{
    const pv=grp(s*.1,.95,0);
    add(new THREE.CylinderGeometry(.078,.062,.47,12),pants,0,-.24,0,pv);
    add(new THREE.SphereGeometry(.06,10,8),pants,0,-.48,0,pv);
    add(new THREE.CylinderGeometry(.058,.046,.44,12),pants,0,-.7,0,pv);
    return pv;
  });
  const shoeM=mat(cdata&&cdata.shoes!=null?cdata.shoes:cid==='clown'?0xdd1122:0x18181c,{roughness:.35,metalness:.2});
  P.shoes=[-1,1].map(s=>add(guardRoundedBox(cid==='clown'?.16:.105,.085,cid==='clown'?.38:.27,.035),shoeM,s*.1,.043,-.035));
  // hips and a belt with a shiny buckle
  add(new THREE.SphereGeometry(.17,16,10),pants,0,.98,0).scale.set(1.05,.55,.72);
  add(new THREE.CylinderGeometry(.166,.166,.055,18),mat(cid==='santa'||cid==='police'?0x111111:shadeHex(bodyCol,.35),{roughness:.4}),0,1.01,0).scale.z=.74;
  add(G.box(.05,.04,.012),mat(0xffcc33,{metalness:1,roughness:.2}),0,1.01,-.125);
  // torso, with the costume's design printed across the chest
  const glow=OUTFIT_GLOW[cid]||0;
  const print=outfitTex(cid,bodyCol);
  const front=mat(0xffffff,glow?{map:print,emissiveMap:print,emissive:0xffffff,emissiveIntensity:glow}:{map:print});
  P.torso=add(new THREE.CylinderGeometry(.19,.155,.48,20),cloth,0,1.26,0);P.torso.scale.z=.62;
  add(new THREE.CylinderGeometry(.193,.158,.44,16,1,true,Math.PI-.95,1.9),front,0,1.26,0).scale.z=.62;
  add(new THREE.CylinderGeometry(.065,.185,.07,16),cloth,0,1.5,0).scale.z=.58; // shoulders sloping into the neck
  // arms: shoulder, sleeve, elbow, forearm and a hand with fingers
  P.arms=[-1,1].map(s=>{
    const pv=grp(s*.2,1.44,0);
    add(new THREE.SphereGeometry(.058,12,10),cloth,0,0,0,pv);
    add(new THREE.CylinderGeometry(.053,.046,.3,12),cloth,0,-.16,0,pv);
    add(new THREE.SphereGeometry(.047,10,8),cloth,0,-.31,0,pv);
    add(new THREE.CylinderGeometry(.045,.037,.27,12),cloth,0,-.45,0,pv);
    const handM=cid==='robot'||cid==='knight'?mat(0x8a96a8,{metalness:.8,roughness:.3}):skin;
    const hand=grp(0,-.61,-.005,pv);
    add(guardRoundedBox(.03,.085,.075,.012),handM,0,0,0,hand);
    for(let i=0;i<4;i++)add(new THREE.CylinderGeometry(.0085,.0075,.065-Math.abs(i-1.5)*.008,6),handM,0,-.072,-.027+i*.018,hand);
    const th=add(new THREE.CylinderGeometry(.009,.008,.05,6),handM,-s*.012,-.02,-.042,hand);th.rotation.x=.6;
    pv.rotation.z=s*.06;pv.userData.s=s;return pv;
  });
  // neck and head
  add(new THREE.CylinderGeometry(.045,.052,.16,12),skin,0,1.57,.005);
  const h=nameHash(name),hairCol=HAIR_COLS[h%HAIR_COLS.length];
  const head=grp(0,1.685,-.005);P.headGroup=head;
  const eyeCss=OUTFIT_EYES[cid]!=null?'#'+new THREE.Color(OUTFIT_EYES[cid]).getHexString():EYE_COLS[(h>>3)%EYE_COLS.length];
  P.head=add(new THREE.SphereGeometry(.115,28,20),new THREE.MeshStandardMaterial({color:0xffffff,map:humanFaceTex(headCol,eyeCss,hairCol),roughness:metalSkin?.3:.55,metalness:metalSkin?.6:0}),0,0,0,head);
  P.head.scale.set(.78,1.05,.92);
  add(new THREE.SphereGeometry(.02,10,8),skin,0,-.012,-.1,head).scale.set(.55,1.35,.8); // bridge of the nose
  add(new THREE.SphereGeometry(.014,10,8),skin,0,-.03,-.106,head).scale.set(1.1,.85,1);
  if(!['robot','ninja','keevysuit','captainkeevy','cat','bunny'].includes(cid))[-1,1].forEach(s=>add(new THREE.SphereGeometry(.026,10,8),skin,s*.088,-.005,.008,head).scale.set(.4,1,.72));
  // hair (left off where a mask, helmet or suit head covers it)
  if(!['robot','knight','space','pumpkinhead','dino','ninja','keevysuit','captainkeevy'].includes(cid)){
    const hm=mat(hairCol,{roughness:.85,metalness:0}),style=(h>>6)%3;
    const cap=add(new THREE.SphereGeometry(.122,22,12,0,Math.PI*2,0,Math.PI*.44),hm,0,.004,.012,head);cap.scale.set(.84,1.05,.98);cap.rotation.x=.32; // hairline higher at the front
    add(new THREE.SphereGeometry(.12,18,12,0,Math.PI,Math.PI*.25,style===2?Math.PI*.55:Math.PI*.36),hm,0,0,.004,head).scale.set(.84,1.05,.98);
    if(style===1)add(new THREE.SphereGeometry(.124,18,8,Math.PI*1.15,Math.PI*.7,Math.PI*.18,Math.PI*.14),hm,0,.004,0,head).scale.set(.84,1.05,.98); // fringe
  }
  P.eyes=[];
  g.userData.parts=P;
  return P;
}
// Glow ability: rainbow sparkles swirling up around the guard and a shimmering ring on the floor
function addRainbowGlow(g){
  const N=40,pos=new Float32Array(N*3),col=new Float32Array(N*3),seed=[],c=new THREE.Color();
  for(let i=0;i<N;i++){seed.push([Math.random()*Math.PI*2,.4+Math.random()*.25,Math.random()*2,.3+Math.random()*.4]);c.setHSL(i/N,1,.6);col.set([c.r,c.g,c.b],i*3);}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setAttribute('color',new THREE.BufferAttribute(col,3));
  const pts=new THREE.Points(geo,new THREE.PointsMaterial({size:.1,map:sparkTex(),vertexColors:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  pts.frustumCulled=false;pts.userData.human=true;g.add(pts);
  const ring=new THREE.Mesh(new THREE.RingGeometry(.45,.65,40),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.4,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.02;ring.userData.human=true;g.add(ring);
  if(!g.userData.fx)g.userData.fx=[];
  g.userData.fx.push(t=>{
    for(let i=0;i<N;i++){const [a,r,y0,sp]=seed[i],y=(y0+t*sp)%2.1,aa=a+t*.8;pos[i*3]=Math.cos(aa)*r;pos[i*3+1]=y;pos[i*3+2]=Math.sin(aa)*r;}
    geo.attributes.position.needsUpdate=true;ring.material.color.setHSL((t*.2)%1,1,.6);
  });
  avatarFX.add(g);
}
// Crewmate costume (Among Us style): the person disappears into a puffy, armless bean-shaped space suit
// with a big shiny visor, a backpack and two stubby legs. Faces -z like every guard.
function buildCrewmate(g,col){
  g.children.forEach(o=>o.visible=false);
  const suit=new THREE.MeshStandardMaterial({color:col,roughness:.45,metalness:.05});
  const shade=new THREE.MeshStandardMaterial({color:new THREE.Color(col).multiplyScalar(.7),roughness:.5});
  const visor=new THREE.MeshStandardMaterial({color:0x8fd3ee,roughness:.08,metalness:.4,emissive:0x16303c,emissiveIntensity:.5});
  const add=(geo,m,x,y,z)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.userData.human=true;g.add(o);return o;};
  add(new THREE.CylinderGeometry(.42,.42,.78,32),suit,0,.97,0);                                         // body
  add(new THREE.SphereGeometry(.42,32,16,0,Math.PI*2,0,Math.PI/2),suit,0,1.36,0).scale.y=.95;             // rounded top
  add(new THREE.SphereGeometry(.42,32,12,0,Math.PI*2,Math.PI/2,Math.PI/2),suit,0,.58,0).scale.y=.35;      // rounded bottom
  [-1,1].forEach(s=>{                                                                                       // stubby legs
    add(new THREE.CylinderGeometry(.17,.17,.42,20),suit,s*.2,.34,-.02);
    add(new THREE.SphereGeometry(.17,20,10,0,Math.PI*2,Math.PI/2,Math.PI/2),shade,s*.2,.13,-.02).scale.y=.6;
  });
  add(guardRoundedBox(.56,.62,.24,.08),shade,0,1.02,.46);                                                  // backpack
  add(new THREE.SphereGeometry(.3,28,16),visor,0,1.38,-.32).scale.set(1.3,.72,.55);                         // the visor
  add(new THREE.SphereGeometry(.07,12,8),new THREE.MeshBasicMaterial({color:0xffffff}),-.14,1.47,-.47).scale.set(1.6,.55,.4); // shine
}
// Move costume pieces that were made for the old toy-sized body onto the life-size one
function humanizeAvatar(g,P){
  const HC=new THREE.Vector3(0,1.15,0),NH=new THREE.Vector3(0,1.685,-.005),sH=.465;
  for(const o of [...g.children]){
    if(o.userData.human||o===P.headGroup)continue;
    if(o.isPoints){o.scale.y*=1.8;continue;}            // aura sparkles rise higher
    if(o.geometry&&o.geometry.type==='RingGeometry')continue; // glowing floor ring
    const p=o.position;
    if(p.y>=1.0){p.sub(HC).multiplyScalar(sH).add(NH);o.scale.multiplyScalar(sH);}         // hats, masks, ears, hair pieces
    else if(p.y>=.53){p.set(p.x*1.08,.95+(p.y-.565)*1.31,p.z);o.scale.x*=1.08;o.scale.y*=1.31;} // capes, ties, wings, tanks
    else{p.set(p.x*1.15,p.y*1.8,p.z*1.1);o.scale.x*=1.15;o.scale.y*=1.8;o.scale.z*=1.1;}       // robes, coats, tails
  }
  // things held in the hands
  P.arms.forEach(a=>a.children.forEach(c=>{if(!c.userData.human)c.position.y*=1.42;}));
}
// tubes for tails
function tailTube(points,r,m){return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),16,r,8,false),m);}
function wingShape(feather){
  const s=new THREE.Shape();s.moveTo(0,0);
  if(feather){s.bezierCurveTo(.25,.35,.6,.45,.78,.3);s.bezierCurveTo(.66,.18,.7,.08,.56,0);s.bezierCurveTo(.5,-.12,.34,-.25,.18,-.32);s.bezierCurveTo(.1,-.2,.05,-.1,0,0);}
  else{s.lineTo(.2,.28);s.lineTo(.78,.38);s.lineTo(.62,.12);s.lineTo(.7,-.1);s.lineTo(.46,-.02);s.lineTo(.36,-.26);s.lineTo(.22,-.06);s.lineTo(0,0);}
  return new THREE.ShapeGeometry(s);
}
function costumeExtras(g,cid,cdata,P,bodyCol,headCol){
  const fx=[];g.userData.fx=fx;
  const std=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.55},o||{}));
  const add=(geo,m,x,y,z,par)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);(par||g).add(o);return o;};
  const handR=P.arms[1],handL=P.arms[0];
  const inHand=(arm,obj)=>{obj.position.y-=.43;arm.add(obj);return obj;};
  // ── capes that sway ──
  const capeCol=cdata&&cdata.capeCol!=null?cdata.capeCol:{vampire:0x150008,magician:0x111122,dragonking:0x6a0a0a,wizard:0x2a0a55}[cid];
  if(capeCol!=null){
    const cp=new THREE.Group();cp.position.set(0,.98,.13);g.add(cp);
    // vampires and magicians get a red silk lining on the inside of the cape
    const lined=cid==='vampire'||cid==='magician';
    const geo=new THREE.PlaneGeometry(.46,.92,1,6);geo.translate(0,-.46,0);
    const pos=geo.attributes.position;for(let i=0;i<pos.count;i++){const y=pos.getY(i);pos.setX(i,pos.getX(i)*(1+(-y)*.5));pos.setZ(i,(-y)*(-y)*.08);}
    geo.computeVertexNormals();
    add(geo,std(capeCol,{side:lined?THREE.FrontSide:THREE.DoubleSide,roughness:.7}),0,0,0,cp);
    if(lined)add(geo,std(0xaa0022,{side:THREE.BackSide,roughness:.3}),0,0,0,cp);
    if(cid==='vampire')[-1,1].forEach(s=>{const col=add(new THREE.PlaneGeometry(.22,.3),std(0xaa0022,{side:THREE.DoubleSide}),s*.16,1.13,.06);col.rotation.set(-.35,s*.5,0);});
    fx.push(t=>{cp.rotation.x=.12+Math.sin(t*2.2+g.id)*.07;});
  }
  // ── wings ──
  if(cid==='angel'||cid==='devil'||cid==='dragonking'){
    const feather=cid==='angel';
    const wm=feather?std(0xf4f0ff,{side:THREE.DoubleSide,emissive:0xfff2c0,emissiveIntensity:.15,roughness:.8}):std(cid==='devil'?0x660000:0x3a0a0a,{side:THREE.DoubleSide,roughness:.4});
    const wings=[-1,1].map(s=>{const pv=new THREE.Group();pv.position.set(s*.06,.92,.13);g.add(pv);const w=add(wingShape(feather),wm,0,0,0,pv);w.scale.set(s*(feather?.72:.8),feather?.72:.8,1);return pv;});
    fx.push(t=>{const f=Math.sin(t*(feather?2.2:3.4)+g.id)*.25;wings.forEach((w,i)=>{const s=i?1:-1;w.rotation.y=-s*(.55+f);});});
  }
  // ── tails ──
  if(cid==='cat'){const m=std(0x222222);const t=tailTube([[0,.55,.12],[0,.45,.4],[.05,.6,.55],[.1,.85,.55]],.035,m);g.add(t);fx.push(tt=>{t.rotation.y=Math.sin(tt*2+g.id)*.35;});}
  if(cid==='devil'){const m=std(0xaa0000);const t=tailTube([[0,.55,.12],[0,.3,.4],[.1,.25,.6],[.2,.4,.7]],.025,m);g.add(t);const tip=add(new THREE.ConeGeometry(.07,.14,4),m,.2,.45,.72,t);tip.rotation.x=-.6;fx.push(tt=>{t.rotation.y=Math.sin(tt*3+g.id)*.4;});}
  if(cid==='dino'){const m=std(0x33aa44);const t=tailTube([[0,.6,.12],[0,.42,.42],[0,.22,.7],[0,.1,.95]],.09,m);g.add(t);for(let i=0;i<4;i++)add(new THREE.ConeGeometry(.04,.12,5),std(0x228833),0,.6-i*.15,.32+i*.17,t).rotation.x=-.5;fx.push(tt=>{t.rotation.y=Math.sin(tt*1.6+g.id)*.25;});}
  if(cid==='bunny')add(new THREE.SphereGeometry(.09,10,8),std(0xffffff,{roughness:.9}),0,.58,.16);
  // ── robes for wizards, witches and graduates ──
  if(cid==='wizard'||cid==='witch'||cid==='graduate'){
    const robe=add(new THREE.CylinderGeometry(.21,.33,.5,16,1,true),std(bodyCol,{side:THREE.DoubleSide}),0,.3,0);
    if(cid==='wizard')add(new THREE.TorusGeometry(.33,.018,6,24),std(0xffcc33,{metalness:.8,roughness:.3}),0,.06,0).rotation.x=Math.PI/2;
    if(P.legs)P.legs.forEach(l=>l.visible=false);
  }
  if(cid==='detective'){add(new THREE.CylinderGeometry(.21,.27,.38,14,1,true),std(bodyCol,{side:THREE.DoubleSide}),0,.36,0);const mg=new THREE.Group();inHand(handR,mg);add(new THREE.TorusGeometry(.07,.012,6,16),std(0xccaa55,{metalness:.9}),0,-.12,-.05,mg);add(new THREE.CylinderGeometry(.012,.012,.12,6),std(0x3a2a14),0,-.02,-.05,mg);mg.rotation.x=-.4;}
  // ── head pieces ──
  if(cid==='keevysuit'||cid==='captainkeevy'){ // an owl hood, like Keevy: ear tufts, a pale facial disc and a little beak
    const fur=std(0x8b5a2b),tan=std(0xd8b07a);
    [-1,1].forEach(s=>{const t=add(new THREE.ConeGeometry(.06,.2,6),fur,s*.17,1.42,.02);t.rotation.z=-s*.45;
      add(new THREE.SphereGeometry(.09,12,10),tan,s*.095,1.18,-.2).scale.set(1,1.1,.35);});
    const bk=add(new THREE.ConeGeometry(.035,.1,8),std(0xd9a22a,{roughness:.35}),0,1.1,-.27);bk.rotation.x=-2.3;
  }
  if(cid==='ninja'){add(new THREE.TorusGeometry(.262,.03,6,24),std(0xaa1122),0,1.24,0).rotation.x=Math.PI/2;[-1,1].forEach(s=>{const r=add(G.box(.04,.22,.015),std(0xaa1122),s*.05,1.14,.28);r.rotation.set(.5,0,s*.4);fx.push(t=>{r.rotation.x=.5+Math.sin(t*3+s+g.id)*.2;});});add(new THREE.SphereGeometry(.262,16,8,0,Math.PI*2,Math.PI/2,Math.PI/2),std(0x111111),0,1.15,0);}
  if(cid==='pirate'){add(new THREE.CylinderGeometry(.06,.06,.02,12),std(0x111111),.1,1.19,-.262).rotation.x=Math.PI/2;add(new THREE.TorusGeometry(.26,.008,4,24),std(0x111111),0,1.2,0).rotation.set(Math.PI/2,0,.3);
    const hook=new THREE.Group();inHand(handL,hook);add(new THREE.TorusGeometry(.06,.014,6,12,Math.PI*1.3),std(0xcfd6dd,{metalness:1,roughness:.2}),0,-.08,0,hook);}
  if(cid==='santa'){add(new THREE.SphereGeometry(.2,12,10),std(0xffffff,{roughness:1}),0,1.02,-.12).scale.set(1.15,1.1,.8);}
  if(cid==='creatorhoodie')add(new THREE.SphereGeometry(.29,14,10,0,Math.PI*2,0,Math.PI*.62),std(bodyCol),0,1.16,.06).rotation.x=-.7;
  if(cid==='cowboy'){const b=add(new THREE.ConeGeometry(.15,.16,4),std(0xcc2222),0,.9,-.14);b.rotation.set(Math.PI+.4,Math.PI/4,0);}
  if(cid==='clown'){const r=add(new THREE.TorusGeometry(.2,.06,8,20),std(0xffffff,{roughness:.9}),0,.96,0);r.rotation.x=Math.PI/2;r.scale.set(1,1,.6);}
  if(cid==='viking'){const f=add(new THREE.TorusGeometry(.24,.08,8,20),std(0x6b4a2a,{roughness:1}),0,.95,0);f.rotation.x=Math.PI/2;}
  // ── shoulder armour, tanks and backpacks ──
  if(cid==='knight'||cid==='dragonking'||cid==='robot'){
    const m=cid==='robot'?std(0x8fb3ff,{metalness:.9,roughness:.25}):std(0xc8d0d8,{metalness:.9,roughness:.2});
    P.arms.forEach(pv=>{const pd=add(new THREE.SphereGeometry(.1,12,8,0,Math.PI*2,0,Math.PI/2),m,0,.02,0,pv);});
  }
  if(cid==='firefighter'){add(new THREE.CylinderGeometry(.07,.07,.38,12),std(0xcccccc,{metalness:.9,roughness:.25}),.07,.8,.19);add(new THREE.CylinderGeometry(.07,.07,.38,12),std(0xcccccc,{metalness:.9,roughness:.25}),-.07,.8,.19);}
  if(cid==='space'){add(G.box(.3,.4,.14),std(0xd8dde6,{metalness:.4}),0,.8,.19);[0xff3344,0x33ff66].forEach((c,i)=>{const l=add(new THREE.SphereGeometry(.03,8,6),std(c,{emissive:c,emissiveIntensity:2}),-.07+i*.14,.95,.27);fx.push(t=>{l.material.emissiveIntensity=(Math.sin(t*4+i*2)>0)?2.4:.3;});});}
  if(cid==='witch'){const br=new THREE.Group();br.position.set(0,.75,.19);br.rotation.z=.8;g.add(br);add(new THREE.CylinderGeometry(.02,.02,1.1,6),std(0x6b4a2a),0,0,0,br);add(new THREE.ConeGeometry(.1,.3,10),std(0xc8a050,{roughness:1}),0,-.65,0,br).rotation.x=Math.PI;}
  // ── props in hand ──
  if(cid==='magician'){const w=new THREE.Group();inHand(handR,w);add(new THREE.CylinderGeometry(.015,.015,.36,6),std(0x111111),0,-.1,-.12,w).rotation.x=1.2;add(new THREE.CylinderGeometry(.017,.017,.06,6),std(0xffffff,{emissive:0xffffff,emissiveIntensity:.6}),0,-.03,-.28,w).rotation.x=1.2;}
  if(cid==='baseball'){const b=new THREE.Group();inHand(handR,b);add(new THREE.CylinderGeometry(.035,.018,.6,10),std(0xc8955a),0,.2,0,b);b.rotation.x=-.3;}
  if(cid==='builder'){const h=new THREE.Group();h.position.set(.17,.5,-.08);g.add(h);add(G.box(.03,.2,.03),std(0x6b4a2a),0,0,0,h);add(G.box(.1,.04,.04),std(0x666666,{metalness:.8}),0,.1,0,h);}
  if(cid==='chef'){const p=new THREE.Group();inHand(handR,p);add(new THREE.CylinderGeometry(.13,.13,.015,16),std(0x9a9aa0,{metalness:.8}),0,-.05,-.08,p);add(new THREE.CylinderGeometry(.11,.11,.02,16),std(0xffaa33),0,-.035,-.08,p);}
  if(cid==='balloonbuddy'){
    const b=new THREE.Group();g.add(b);const bm=add(new THREE.SphereGeometry(.17,14,12),std(0xdd2222,{roughness:.25,emissive:0x330000}),0,0,0,b);bm.scale.y=1.15;
    const str=add(new THREE.CylinderGeometry(.004,.004,.7,4),std(0xdddddd),0,-.52,0,b);
    fx.push(t=>{b.position.set(-.45+Math.sin(t*1.3+g.id)*.04,1.55+Math.sin(t*1.7+g.id)*.05,0);});b.position.set(-.45,1.55,0);
  }
  if(cid==="police")add(G.box(.07,.13,.05),std(0x111111),-.17,.52,-.08);
  if(cid==='superhero'||cid==='captainkeevy')P.arms.forEach(pv=>add(new THREE.CylinderGeometry(.058,.058,.1,10),std(cdata.capeCol||0xdd1122),0,-.36,0,pv));
  if(cid==='party'){P.arms[1].rotation.z=2.6;const nm=new THREE.Group();inHand(P.arms[1],nm);add(new THREE.ConeGeometry(.04,.22,8),std(0xff44aa),0,-.12,0,nm).rotation.x=Math.PI;}
  // ── auras for the rarest costumes: sparkles drifting upward plus a glowing ring on the floor ──
  const ac=OUTFIT_AURA[cid];
  if(ac!=null){
    const N=26,pos=new Float32Array(N*3),seed=[];
    for(let i=0;i<N;i++){const a=Math.random()*Math.PI*2,r=.42+Math.random()*.22;seed.push([a,r,Math.random()*1.9,.25+Math.random()*.35]);}
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
    const pts=new THREE.Points(geo,new THREE.PointsMaterial({color:ac,size:.09,map:sparkTex(),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
    pts.frustumCulled=false;g.add(pts);
    const ring=add(new THREE.RingGeometry(.4,.62,32),new THREE.MeshBasicMaterial({color:ac,transparent:true,opacity:.35,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}),0,.02,0);ring.rotation.x=-Math.PI/2;
    const step=t=>{
      for(let i=0;i<N;i++){const [a,r,y0,sp]=seed[i],y=(y0+t*sp)%1.9,aa=a+t*.6;pos[i*3]=Math.cos(aa)*r;pos[i*3+1]=y;pos[i*3+2]=Math.sin(aa)*r;}
      geo.attributes.position.needsUpdate=true;
      ring.material.opacity=.25+Math.sin(t*2.5)*.12;
    };
    step(0);fx.push(step);
  }
  // gentle idle sway of the arms, so guards look alive
  fx.push(t=>{P.arms.forEach((pv,i)=>{if(cid==='party'&&i===1)return;pv.rotation.x=Math.sin(t*1.6+g.id+i*Math.PI)*.06;});});
  if(fx.length)avatarFX.add(g);
}
// Animate every costume that is on screen (capes, wings, tails, sparkles)
const avatarFX=new Set();
function tickAvatarFX(t){
  for(const g of avatarFX){
    let o=g;while(o.parent)o=o.parent;
    if(!o.isScene){g.userData.lost=(g.userData.lost||0)+1;if(g.userData.lost>600)avatarFX.delete(g);continue;}
    g.userData.lost=0;
    for(const f of g.userData.fx)f(t);
  }
}

function getLobbyAvatar(pid,name,costumeId){
  if(lobbyAvatarMap[pid])return lobbyAvatarMap[pid];
  const g=buildGuardAvatar(pid,name,costumeId,LOBBY_AVATAR_COLS[Object.keys(lobbyAvatarMap).length%LOBBY_AVATAR_COLS.length]);
  lobbyScene.add(g);lobbyAvatarMap[pid]=g;return g;
}
// Rounded toy-like silhouettes and embroidered outfit panels shared by shop and game.
function guardRoundedBox(w,h,d,r=.035){
  r=Math.min(r,w/3,h/3,d/3);
  const shape=new THREE.Shape(),x=w/2-r,y=h/2-r;
  shape.moveTo(-x,-y);shape.lineTo(x,-y);shape.lineTo(x,y);shape.lineTo(-x,y);shape.closePath();
  const geo=new THREE.ExtrudeGeometry(shape,{depth:d-2*r,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:r,bevelThickness:r});
  geo.translate(0,0,-d/2+r);return geo;
}
function buildGuardAvatar(pid,name,costumeId,fallbackCol=0x334466,preview=false){
  if(costumeId==='ownersuit'&&String(name||'').trim().toUpperCase()!=='KEEVE')costumeId=null;
  if(SHOP_ITEMS[costumeId]&&SHOP_ITEMS[costumeId].creatorOnly&&!creatorPerks(name||''))costumeId=null;
  const cid=costumeId&&SHOP_ITEMS[costumeId]?costumeId:null;
  const cdata=cid?SHOP_ITEMS[cid]:null;
  const bodyCol=cdata?cdata.bodyCol:fallbackCol;
  const headCol=cdata?cdata.headCol:0xd9b38c;
  const g=new THREE.Group();
  const parts=buildAvatarFigure(g,cid,cdata,bodyCol,headCol,name||pid);
  // The face is painted on the head (see humanFaceTex); masks and visors still go on top.
  // These pieces use the old toy-body coordinates and get moved onto the real head by humanizeAvatar().
  const put=(geo,mat,x,y,z)=>mesh(geo,mat,x,y,z,g);
  const trim=new THREE.MeshStandardMaterial({color:new THREE.Color(bodyCol).multiplyScalar(.55),roughness:.8});
  const dark=new THREE.MeshStandardMaterial({color:0x20202a,roughness:.52});
  const white=new THREE.MeshStandardMaterial({color:0xfff5e6,roughness:.3});
  if(cid==='robot'){
    parts.head.material=trim;
    put(guardRoundedBox(.38,.14,.07,.025),dark,0,1.18,-.225);
    [-1,1].forEach(s=>put(guardRoundedBox(.085,.05,.015,.006),E(0x65e2ff,.7),s*.095,1.18,-.267));
    [-1,0,1].forEach(s=>put(G.box(.025,.04,.012),dark,s*.047,1.075,-.25));
  }else if(cid==='ninja')put(guardRoundedBox(.32,.105,.04,.025),new THREE.MeshStandardMaterial({color:0xd9b798,roughness:.8}),0,1.185,-.228);
  if(cdata&&cdata.suit){
    const gold=new THREE.MeshStandardMaterial({color:0xffcc33,metalness:1,roughness:.2,emissive:0x664400,emissiveIntensity:.5});
    const tie=new THREE.Mesh(G.box(.07,.3,.02),new THREE.MeshStandardMaterial({color:0x6622aa,roughness:.4}));tie.position.set(0,.8,-.131);g.add(tie);
    const watch=new THREE.Mesh(new THREE.TorusGeometry(.062,.02,8,16),gold);watch.rotation.x=Math.PI/2;watch.position.set(-.26,.56,0);g.add(watch);
    put(new THREE.CylinderGeometry(.036,.036,.016,12),gold,-.26,.56,-.068).rotation.x=Math.PI/2;
    put(new THREE.CircleGeometry(.025,12),white,-.26,.56,-.077).rotation.y=Math.PI;
  }
  costumeExtras(g,cid,cdata,parts,bodyCol,headCol);
  // Costume accessories
  if(cdata&&cdata.hatType){
    const hType=cdata.hatType;
    if(hType==='party'){// cone party hat
      const hat=new THREE.Mesh(new THREE.ConeGeometry(.18,.45,20),new THREE.MeshStandardMaterial({color:0xff44aa,roughness:.7}));hat.position.y=1.55;g.add(hat);
      put(new THREE.SphereGeometry(.055,12,10),white,0,1.79,0);
      [.02,-.06,.06].forEach((x,i)=>put(new THREE.SphereGeometry(.021,8,6),white,x,1.47+i*.08,-.105+i*.015));
    } else if(hType==='pirate'){// flat pirate hat
      const shape=new THREE.Shape();shape.moveTo(-.34,-.04);shape.quadraticCurveTo(-.4,.19,-.17,.13);shape.quadraticCurveTo(0,.36,.17,.13);shape.quadraticCurveTo(.4,.19,.34,-.04);shape.closePath();
      const geo=new THREE.ExtrudeGeometry(shape,{depth:.09,bevelEnabled:true,bevelSize:.018,bevelThickness:.018,bevelSegments:2,steps:1});
      put(geo,dark,0,1.43,-.09);
      put(new THREE.SphereGeometry(.052,12,10),white,0,1.56,-.115).scale.set(1,1.1,.25);
      [-1,1].forEach(s=>put(new THREE.SphereGeometry(.012,8,6),dark,s*.019,1.563,-.13));
      put(G.box(.044,.025,.014),white,0,1.506,-.115);
    } else if(hType==='helmet'){// space helmet sphere
      const helm=new THREE.Mesh(new THREE.SphereGeometry(.32,12,10),new THREE.MeshStandardMaterial({color:0x99ccff,metalness:.9,roughness:.1,transparent:true,opacity:.6}));helm.position.y=1.15;g.add(helm);
    } else if(hType==='antenna'){// thin rod + ball
      const rod=new THREE.Mesh(new THREE.CylinderGeometry(.03,.03,.4,6),new THREE.MeshStandardMaterial({color:0x4466cc}));rod.position.y=1.68;g.add(rod);
      const ball=new THREE.Mesh(new THREE.SphereGeometry(.07,8,8),new THREE.MeshStandardMaterial({color:0x00ffff,emissive:0x00aaff,emissiveIntensity:1}));ball.position.y=1.92;g.add(ball);
    } else if(hType==='wizhat'){// tall wizard cone
      const hat=new THREE.Mesh(new THREE.ConeGeometry(.22,.7,8),new THREE.MeshStandardMaterial({color:0x330066,emissive:0x220044,emissiveIntensity:.4}));hat.position.y=1.7;g.add(hat);
      const brim=new THREE.Mesh(new THREE.CylinderGeometry(.36,.36,.04,10),new THREE.MeshStandardMaterial({color:0x220044}));brim.position.y=1.35;g.add(brim);
    } else if(hType==='crown'){// golden crown ring
      const gold=new THREE.MeshStandardMaterial({color:0xeabf47,metalness:.7,roughness:.26});
      put(new THREE.CylinderGeometry(.24,.23,.13,24,1,true),gold,0,1.45,0);
      for(let i=0;i<6;i++){
        const a=i*Math.PI/3,x=Math.cos(a)*.22,z=Math.sin(a)*.22;
        put(new THREE.ConeGeometry(.067,.18,4),gold,x,1.57,z);
        put(new THREE.OctahedronGeometry(.034),new THREE.MeshStandardMaterial({color:i%2?0x467be0:0xc52e69,metalness:.2,roughness:.15}),x*1.12,1.46,z*1.12);
      }
    } else if(hType==='star'){// cosmic glowing orb
      const orb=new THREE.Mesh(new THREE.SphereGeometry(.14,10,10),new THREE.MeshStandardMaterial({color:0x9900ff,emissive:0x6600cc,emissiveIntensity:2,transparent:true,opacity:.9}));orb.position.y=1.56;g.add(orb);
    } else {
      const add=(geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);g.add(m);return m;};
      const std=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.6},o||{}));
      if(hType==='cowboy'){
        add(new THREE.CylinderGeometry(.38,.38,.035,14),std(0x7a4a1e),0,1.4,0);
        add(new THREE.CylinderGeometry(.17,.2,.22,12),std(0x7a4a1e),0,1.52,0);
        add(new THREE.CylinderGeometry(.205,.205,.04,12),std(0x2a1505),0,1.45,0);
      } else if(hType==='chef'){
        add(new THREE.CylinderGeometry(.2,.2,.28,12),std(0xffffff),0,1.5,0);
        add(new THREE.SphereGeometry(.25,12,10),std(0xffffff),0,1.7,0).scale.set(1,.7,1);
      } else if(hType==='firehat'){
        add(new THREE.SphereGeometry(.29,16,8,0,Math.PI*2,0,Math.PI/2),std(0xcc1111,{roughness:.3}),0,1.2,0);
        add(new THREE.CylinderGeometry(.36,.4,.03,18),std(0xcc1111,{roughness:.3}),0,1.2,.05);
        add(new THREE.BoxGeometry(.11,.13,.03),std(0xffcc33,{metalness:.9,roughness:.2}),0,1.36,-.27);
      } else if(hType==='policecap'){
        add(new THREE.CylinderGeometry(.29,.25,.13,16),std(0x1a2a5a),0,1.42,0);
        add(new THREE.BoxGeometry(.3,.025,.16),std(0x111111,{roughness:.3}),0,1.36,-.24);
        add(new THREE.BoxGeometry(.07,.07,.02),std(0xffcc33,{metalness:.9,roughness:.2}),0,1.44,-.29);
      } else if(hType==='knighthelm'){
        const steel=std(0xb8c0c8,{metalness:.85,roughness:.25});
        add(new THREE.CylinderGeometry(.3,.3,.44,18),steel,0,1.2,0);
        add(new THREE.SphereGeometry(.3,18,8,0,Math.PI*2,0,Math.PI/2),steel,0,1.42,0);
        add(new THREE.BoxGeometry(.34,.035,.02),std(0x111111),0,1.2,-.3);
        add(new THREE.ConeGeometry(.07,.32,8),std(cdata.plumeCol||0xcc1122),0,1.86,.04);
      } else if(hType==='viking'){
        add(new THREE.SphereGeometry(.29,16,8,0,Math.PI*2,0,Math.PI/2),std(0x8a8f96,{metalness:.7,roughness:.35}),0,1.2,0);
        add(new THREE.TorusGeometry(.29,.03,8,20),std(0x6b4a2a),0,1.21,0).rotation.x=Math.PI/2;
        [-1,1].forEach(s=>{const h=add(new THREE.ConeGeometry(.06,.3,8),std(0xf2ead8),s*.3,1.42,0);h.rotation.z=-s*.7;});
      } else if(hType==='clownwig'){
        [[-.27,1.22,0x33cc66],[.27,1.22,0x3388ff],[0,1.42,0xff3355],[-.17,1.37,0xffcc00],[.17,1.37,0xaa44ff]].forEach(([x,y,c])=>add(new THREE.SphereGeometry(.13,10,8),std(c),x,y,.04));
        add(new THREE.SphereGeometry(.06,10,8),std(0xff1111,{emissive:0x550000}),0,1.11,-.27);
      } else if(hType==='detective'){
        add(new THREE.SphereGeometry(.285,16,8,0,Math.PI*2,0,Math.PI/2),std(0x8a6a3a),0,1.21,0);
        [-1,1].forEach(s=>add(new THREE.BoxGeometry(.22,.025,.14),std(0x7a5a2a),0,1.22,s*.3));
        add(new THREE.BoxGeometry(.06,.06,.06),std(0x7a5a2a),0,1.5,0);
      } else if(hType==='witchhat'){
        add(new THREE.CylinderGeometry(.4,.4,.025,20),std(0x1a0a22),0,1.39,0);
        add(new THREE.ConeGeometry(.22,.62,16),std(0x1a0a22),.03,1.7,0).rotation.z=-.15;
        add(new THREE.CylinderGeometry(.215,.22,.06,16),std(0x8833cc,{emissive:0x220033}),0,1.44,0);
      } else if(hType==='gradcap'){
        add(new THREE.CylinderGeometry(.22,.24,.14,16),std(0x111111),0,1.4,0);
        add(new THREE.BoxGeometry(.5,.035,.5),std(0x111111),0,1.48,0).rotation.y=Math.PI/4;
        add(new THREE.BoxGeometry(.025,.2,.025),std(0xffcc00,{emissive:0x332200}),.2,1.4,0);
      } else if(hType==='hardhat'){
        add(new THREE.SphereGeometry(.29,16,8,0,Math.PI*2,0,Math.PI/2),std(0xffcc00,{roughness:.3}),0,1.2,0);
        add(new THREE.CylinderGeometry(.34,.34,.025,18),std(0xffcc00,{roughness:.3}),0,1.21,-.03);
        add(new THREE.BoxGeometry(.04,.05,.5),std(0xffdd44),0,1.47,0);
      } else if(hType==='cap'){
        const col=cdata.hatCol||0xcc1122;
        add(new THREE.SphereGeometry(.275,16,8,0,Math.PI*2,0,Math.PI/2),std(col),0,1.22,0);
        add(new THREE.BoxGeometry(.28,.02,.2),std(col),0,1.23,-.31);
        add(new THREE.SphereGeometry(.03,8,8),std(0xffffff),0,1.5,0);
      } else if(hType==='supermask'){
        add(new THREE.BoxGeometry(.42,.09,.04),std(0x111111),0,1.19,-.235);
      } else if(hType==='dinohood'){
        add(new THREE.SphereGeometry(.3,16,8,0,Math.PI*2,0,Math.PI/2),std(0x33aa44),0,1.19,.02);
        for(let i=0;i<4;i++)add(new THREE.ConeGeometry(.05,.13,6),std(0x228833),0,1.47-i*.07,.06+i*.08).rotation.x=.5+i*.25;
        for(let i=-2;i<=2;i++)add(new THREE.ConeGeometry(.025,.06,5),std(0xffffff),i*.07,1.17,-.29).rotation.x=Math.PI;
      } else if(hType==='pumpkin'){
        add(new THREE.SphereGeometry(.34,18,12),std(0xff8800,{roughness:.6}),0,1.17,0).scale.set(1.15,.9,1.15);
        add(new THREE.CylinderGeometry(.03,.04,.12,8),std(0x336622),0,1.5,0);
        const glow=std(0xffdd33,{emissive:0xffaa00,emissiveIntensity:2});
        [-1,1].forEach(s=>add(new THREE.ConeGeometry(.05,.08,3),glow,s*.12,1.24,-.37).rotation.x=-Math.PI/2);
        add(new THREE.BoxGeometry(.24,.05,.02),glow,0,1.07,-.375);
      } else if(hType==='banana'){
        const yel=std(0xffe135);
        [0,1,2,3].forEach(i=>{const a=i*Math.PI/2+Math.PI/4,pl=add(new THREE.BoxGeometry(.14,.32,.035),yel,Math.cos(a)*.22,1.36,Math.sin(a)*.22);pl.rotation.order='YXZ';pl.rotation.y=-a+Math.PI/2;pl.rotation.x=-.5;});
        add(new THREE.CylinderGeometry(.05,.07,.14,8),std(0x6b4a1a),0,1.5,0);
      } else if(hType==='headset'){
        const dark=std(0x1a1a22,{roughness:.4,metalness:.3}),glow=std(0x22ffee,{emissive:0x22ffee,emissiveIntensity:1.6});
        add(new THREE.TorusGeometry(.28,.03,8,20,Math.PI),dark,0,1.15,0);
        [-1,1].forEach(s=>{
          const cup=add(new THREE.CylinderGeometry(.1,.1,.08,16),dark,s*.28,1.15,0);cup.rotation.z=Math.PI/2;
          const ring=add(new THREE.TorusGeometry(.085,.015,6,16),glow,s*.325,1.15,0);ring.rotation.y=Math.PI/2;
        });
        const boom=add(new THREE.BoxGeometry(.025,.025,.22),dark,-.22,1.04,-.12);boom.rotation.y=-.6;
        add(new THREE.SphereGeometry(.035,8,8),std(0xff3399,{emissive:0xff3399,emissiveIntensity:1.5}),-.15,1.03,-.21);
      } else if(hType==='ownerhat'){
        add(new THREE.CylinderGeometry(.33,.33,.03,14),std(0x5a1a99),0,1.4,0);
        add(new THREE.CylinderGeometry(.19,.19,.44,14),std(0x6622aa),0,1.63,0);
        add(new THREE.CylinderGeometry(.195,.195,.07,14),std(0xffcc33,{metalness:1,roughness:.2,emissive:0x664400,emissiveIntensity:.6}),0,1.45,0);
      } else if(hType==='tophat'){
        add(new THREE.CylinderGeometry(.32,.32,.03,14),std(0x111111),0,1.4,0);
        add(new THREE.CylinderGeometry(.19,.19,.4,12),std(0x111111),0,1.61,0);
        add(new THREE.CylinderGeometry(.195,.195,.06,12),std(0xaa1122),0,1.45,0);
      } else if(hType==='horns'){
        [-1,1].forEach(s=>{const h=add(new THREE.ConeGeometry(.06,.24,8),std(0xcc0000,{emissive:0x440000}),s*.15,1.43,0);h.rotation.z=-s*.45;});
      } else if(hType==='halo'){
        const h=add(new THREE.TorusGeometry(.2,.035,8,20),std(0xffee88,{emissive:0xffcc33,emissiveIntensity:1.5}),0,1.62,0);h.rotation.x=Math.PI/2;
      } else if(hType==='bunny'){
        [-1,1].forEach(s=>{const e=add(new THREE.SphereGeometry(.07,8,8),std(0xffffff),s*.11,1.66,0);e.scale.set(1,3.4,.7);e.rotation.z=-s*.15;});
      } else if(hType==='cat'){
        [-1,1].forEach(s=>{const e=add(new THREE.ConeGeometry(.08,.18,4),std(0x222222),s*.15,1.43,0);e.rotation.z=-s*.3;});
      } else if(hType==='santa'){
        const c=add(new THREE.ConeGeometry(.22,.45,12),std(0xcc0000),.03,1.6,0);c.rotation.z=-.25;
        const b=add(new THREE.TorusGeometry(.22,.05,8,16),std(0xffffff),0,1.39,0);b.rotation.x=Math.PI/2;
        add(new THREE.SphereGeometry(.06,8,8),std(0xffffff),.12,1.8,0);
      } else if(hType==='propeller'){
        add(new THREE.SphereGeometry(.27,14,8,0,Math.PI*2,0,Math.PI/2),std(0x1133bb),0,1.24,0);
        add(new THREE.CylinderGeometry(.02,.02,.1,6),std(0xffcc00),0,1.56,0);
        [-1,1].forEach(s=>add(new THREE.BoxGeometry(.3,.02,.07),std(0xdd1111),s*.15,1.61,0));
      }
    }
  }
  humanizeAvatar(g,parts);
  if(cdata&&cdata.crewmate)buildCrewmate(g,cdata.bodyCol);
  // abilities everyone can see: Giant, Tiny and a rainbow Glow
  if(!preview||pid==='mirror'){
    if(hasAbility(name,'glow'))addRainbowGlow(g);
    const sz=hasAbility(name,'giant')?1.3:hasAbility(name,'tiny')?.6:1;
    if(sz!==1)g.scale.setScalar(sz);
  }
  if(preview)return g;
  // Name tag
  const nTex=canvasTex(256,52,(gx,w,h)=>{gx.fillStyle='rgba(0,0,0,.75)';gx.fillRect(0,0,w,h);gx.strokeStyle='rgba(255,255,255,.2)';gx.lineWidth=2;gx.strokeRect(2,2,w-4,h-4);gx.fillStyle='#ffffff';gx.font='bold 26px Courier New';gx.textAlign='center';gx.textBaseline='middle';gx.fillText(roleIcon(name)+String(name||pid).slice(0,14),w/2,h/2);});
  const nTag=new THREE.Mesh(new THREE.PlaneGeometry(1.4,.36),new THREE.MeshBasicMaterial({map:nTex,transparent:true,depthWrite:false,side:THREE.DoubleSide}));nTag.position.y=2.12;g.add(nTag);g.userData.nTag=nTag;
  return g;
}

function updateLobbyAvatars(){
  for(const [pid,pos] of Object.entries(lobbyPeerPositions)){
    const av=getLobbyAvatar(pid,pos.name,pos.costume);
    av.position.set(pos.x,0,pos.z);av.rotation.y=pos.yaw+(pid==='host'?Math.PI:0);
    if(av.userData.nTag)av.userData.nTag.rotation.y=-(pos.yaw-(pid==='host'?Math.PI:0))+P.yaw;
  }
}

function lobbyStartSync(){
  stopLobbySync();
  lobbyPosTimer=setInterval(()=>{
    if(!lobbyActive)return;
    const msg={type:'LOBBY_POS',x:P.x,z:P.z,yaw:P.yaw,name:MY_NAME,costume:wornCostume()};
    if(MODE==='host')mpBroadcast({...msg,pid:'host'});
    else if((MODE==='client'||MODE==='animatronic')&&mpHostConn)try{mpHostConn.send(msg);}catch(e){}
  },150);
}
function stopLobbySync(){if(lobbyPosTimer){clearInterval(lobbyPosTimer);lobbyPosTimer=null;}}

function updateLobby(dt){
  if(!lobbyActive||!lobbyScene)return;
  const t=clock.elapsedTime;
  // Animate balloons
  lobbyScene.children.forEach(c=>{if(c.userData.floatBase!==undefined)c.position.y=c.userData.floatBase+Math.sin(t*1.1+c.userData.floatPh)*.14;});
  // Player movement (simple, no collision except room bounds)
  let f=0,s=0;
  if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
  if(f||s){const len=Math.hypot(f,s),fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);const vx=(fx*f+rx*s)/len*2.8*dt,vz=(fz*f+rz*s)/len*2.8*dt;P.x=Math.max(-12,Math.min(12,P.x+vx));P.z=Math.max(-12,Math.min(12,P.z+vz));}
  camera.position.set(P.x,P.ey,P.z);camera.rotation.order='YXZ';camera.rotation.y=P.yaw;camera.rotation.x=P.pitch;
  updateLobbyAvatars();
}

function lobbySetStatus(msg,isError){
  const el=document.getElementById('lhud-wait');
  if(!el)return;
  el.textContent=msg;
  el.style.color=isError?'#cc3333':'#777';
  el.style.animation=isError?'none':'blink 1.4s infinite';
  el.style.display='';
}

function lobbyUpdateHUD(){
  // Build the current name list from authoritative source
  if(MODE==='host'||lobbyIsHost){
    lobbyPlayerNames=[{name:MY_NAME||'Host',role:'host'}];
    for(const [pid,cl] of Object.entries(mpClients)){
      if(cl.spectator)continue;
      const role=cl.role||'guard';
      lobbyPlayerNames.push({name:cl.name||'?',role});
    }
    if(cpuServer)CPU_NAMES.slice(0,CPU_COUNT).forEach(name=>lobbyPlayerNames.push({name,role:'cpu'}));
  }
  const n=lobbyPlayerNames.length;
  const el=document.getElementById('lhud-players');
  if(el)el.textContent='👥 '+n+' player'+(n!==1?'s':'');
  const nl=document.getElementById('lhud-names');
  if(nl)nl.innerHTML=lobbyPlayerNames.map(p=>{
    const cls=p.name===(MY_NAME||'You')?'me':p.role==='anim'?'anim':'';
    const icon=p.role==='anim'?'🐾 ':p.role==='host'?'🌐 ':p.role==='cpu'?'🤖 ':'👤 ';
    return`<span class="lhud-chip${cls?' '+cls:''}">${icon}${roleIcon(p.name)}${coopEsc(p.name)}</span>`;
  }).join('');
  // Host: start button stays in its current state (enabled after PeerJS opens)
}

// ═══════════ ANIMATRONIC PLAYER MODE ═══════════
function tsAnimatronic(){
  if(GAME_MODE!=='normal'){toast(`${MODE_ICON(GAME_MODE)} You can only be the animatronic in Normal mode. Change the mode on the title screen.`,3500);return;}
  pendingMode='animatronic';lanListMode='lobby';
  document.getElementById('tsMain').style.display='none';
  // Reuse the join panel, just change its title temporarily
  document.getElementById('tsJoinPanel').querySelector('h3').textContent='🐾 BE THE ANIMATRONIC';
  document.getElementById('tsJoinPanel').classList.add('show');
  document.getElementById('tsJoinErr').textContent='';
  if(LAN_MODE){frFetch();lanStartListing();}
  else setTimeout(()=>document.getElementById('tsJoinCode').focus(),80);
}

function showAnimPicker(){
  if(!renderer)initWorld();
  document.getElementById('game').style.display='block';
  document.getElementById('title-screen').style.display='none';
  const cards=document.getElementById('ap-cards');
  cards.innerHTML=PLAYABLE_ANIMS.map(id=>{
    const ch=CHARS[id];
    const taken=Object.values(animatronicClaims).includes(id);
    return `<div class="ap-card${taken?' taken':''}" style="--ac:${ch.color}" onclick="animPickerSelect('${id}',this)" data-anim="${id}">
      <span class="ap-card-emoji">${ch.emoji}</span>
      <div class="ap-card-name">${ch.name.toUpperCase()}</div>
      <div class="ap-card-status">${taken?'TAKEN':'AVAILABLE'}</div>
    </div>`;
  }).join('');
  document.getElementById('anim-picker').classList.add('show');
}

function animPickerSelect(animId,el){
  if(el.classList.contains('taken'))return;
  if(MODE==='host'){hostPick(animId);return;} // the host of a CPU server picks right here
  // Optimistically mark as pending
  el.style.opacity='.5';el.style.pointerEvents='none';
  if(mpHostConn)try{mpHostConn.send({type:'ANIM_CLAIM',anim:animId,name:MY_NAME});}catch(e){}
}

function animPickerMarkTaken(animId){
  document.querySelectorAll(`.ap-card[data-anim="${animId}"]`).forEach(c=>{
    c.classList.add('taken');c.style.opacity='';c.style.pointerEvents='';
    const s=c.querySelector('.ap-card-status');if(s)s.textContent='TAKEN';
  });
}

function animPickerConfirm(animId){
  myAnimatronic=animId;
  document.getElementById('anim-picker').classList.remove('show');
  startAnimatronicGame(animId);
}

function animPickerDeny(animId){
  toast('❌ '+CHARS[animId].name+' is already taken! Pick another.',3000);
  document.querySelectorAll(`.ap-card[data-anim="${animId}"]`).forEach(c=>{
    c.classList.add('taken');c.style.opacity='';c.style.pointerEvents='';
    const s=c.querySelector('.ap-card-status');if(s)s.textContent='TAKEN';
  });
}

function startAnimatronicGame(animId){
  isAnimatronicPlayer=true;myAnimatronic=animId;
  startGame(selectedNight);
  animSetup(animId);
}
// Turn this player into an animatronic for the running night (players joining, or the host of a CPU server)
function animSetup(animId){
  isAnimatronicPlayer=true;myAnimatronic=animId;S.animDead=false;
  ['player-hp-wrap','gun-hud','key-hud','invis-fx'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.display='none';});
  // Override player start position to animatronic spawn
  const sp=spotOf(animId,'1A');
  P.x=sp[0];P.z=sp[1];P.ey=animId==='littlekeevy'?.55:1.6;
  P.yaw=animId==='lily'?-Math.PI/2:Math.PI;P.pitch=0;
  S.lkFromKeevy=false;
  S.lkInHat=animId==='littlekeevy'; // Little Keevy starts hiding inside Keevy's hat
  // Eater starts down the west hall, Smiler on a dining-hall chair, Jumpbox in a vent far from the office
  S.jbPop=0;S.hopCD=0;S.popCD=0;S.myChair=-1;S.myVent=0;
  if(animId==='eater'){P.x=17;P.z=20;P.yaw=Math.PI;P.ey=.62;}
  if(animId==='leetrap'){P.x=THRONE.x+1;P.z=THRONE.z-1.3;P.yaw=0;P.ey=2.1; // lined up with the doorway
    // open his secret wall so he can get out of the throne room
    const sw=SECRETS.find(s=>s.id==='throne');
    if(sw){openSecretWall(sw);if(coopClient())coopToHost({type:"WORLD_ACT",a:"secret",id:sw.id});}}
  if(animId==='milmil'&&S.milmil){P.x=S.milmil.x;P.z=S.milmil.z+1;P.yaw=0;P.ey=1.9;} // Mil-Mil climbs out of his box
  if(animId==='smiler'){placeOnChair(Math.max(0,CHAIRS.findIndex(c=>c.z<12)));P.yaw=CHAIRS[S.myChair].ry+Math.PI;P.ey=1.25;}
  if(animId==='jumpbox'&&VENTS.length){let bi=0,bd=-1;VENTS.forEach((v,i)=>{const d=Math.hypot(v.x-25,v.z-35);if(d>bd){bd=d;bi=i;}});placeInVent(bi);P.ey=.4;}
  if(chars[animId]){chars[animId].x=P.x;chars[animId].z=P.z;}
  // Show animatronic HUD, hide normal HUD
  document.getElementById('hud').style.display='none';
  document.getElementById('anim-hud').style.display='block';
  document.getElementById('anim-status').style.display='block';
  setAnimHud(animId);
  // Start position sync
  if(animPosTimer)clearInterval(animPosTimer);
  animPosTimer=setInterval(()=>{
    if(!isAnimatronicPlayer)return;
    if(mpHostConn)try{mpHostConn.send({type:'ANIM_POS',anim:myAnimatronic,x:P.x,z:P.z,heading:P.yaw,pop:S.jbPop>0?1:0,mv:(keys.KeyW||keys.KeyA||keys.KeyS||keys.KeyD)?1:0});}catch(e){}
  },80);
}

function setAnimHud(animId){
  const c=CHARS[animId];
  document.getElementById('anim-hud-name').textContent='YOU ARE '+c.name.toUpperCase();
  document.getElementById('anim-hud-name').style.color=c.color;
  document.getElementById('anim-status-icon').textContent=c.emoji;
  document.getElementById('anim-status-lbl').textContent=c.name.toUpperCase();
  document.getElementById('anim-status-lbl').style.color=c.color;
  document.getElementById('anim-hud-hint').textContent=
    animId==='keevy'?'WASD = move · MOUSE = look · press Q to call out LITTLE KEEVY'
    :animId==='littlekeevy'?(S.lkInHat?'🎩 Hiding in Keevy\'s hat · MOUSE = look · press Q to POP OUT'
      :`WASD = move · MOUSE = look · tag the guards (${LK_DAMAGE} damage each) · press Q to hop back in the hat`)
    :animId==='eater'?'🕷️ WASD = crawl · SHIFT = scuttle faster · touch a guard to get them'
    :animId==='robot'?'🔩 WASD = stomp around · SHIFT = run · touch a guard to get them'
    :animId==='leetrap'?'🐰 WASD = shamble out of your throne room · SHIFT = run · touch a guard to get them'
    :animId==='milmil'?'🎭 WASD = float around · SHIFT = faster · touch a guard to get them'
    :animId==='smiler'?'😁 WASD = walk and chase · Q = hop to the chair you look at · guards who come near you get got · don\'t let them stare at you!'
    :animId==='jumpbox'?'🎁 Q = crawl to the vent you look at · CLICK / E = POP OUT and get any guard right in front of your vent'
    :'WASD = move · MOUSE = look · hunt the security guard';
}
// Host: an animatronic player (pid) asks to call Little Keevy out ('summon' as Keevy, 'pop' as Little Keevy)
// or to send him back into the hat ('return'). tell(msg) explains to that player why nothing happened.
function hostAnimLk(pid,act,tell){
  if(!S.running)return;
  const mine=animatronicClaims[pid];
  if((act==='summon'&&mine==='keevy')||(act==='pop'&&mine==='littlekeevy')){
    const k=chars.keevy;
    if(LK){tell('🦉 Little Keevy is already out playing!');return;}
    if(mine==='keevy'&&Object.values(animatronicClaims).includes('littlekeevy')){tell('🦉 Someone else is playing Little Keevy! They pop out when they press Q.');return;}
    if(!k||k.dead){tell('🤖 Keevy is broken, so nobody can come out of his hat right now.');return;}
    let tg=null,bd=Infinity;
    for(const g of guards())if(!g.downed&&!g.inv){const dd=Math.hypot(g.x-k.x,g.z-k.z);if(dd<bd){bd=dd;tg=g;}}
    lkSummon(k,tg);LK.player=pid;
  } else if(act==='return'&&LK&&LK.player===pid&&LK.phase==='chase'){
    LK.phase='leave';LK.t=0;lkSay('lk','Bye bye! Back in the hat!');
  }
}
// Playing Keevy: Q (or 0) calls Little Keevy out and you take him over; as Little Keevy, Q pops you out of the hat or back in
function animLkKey(){
  if(!S.running)return;
  if(MODE==='host'){ // the host is an animatronic in a CPU server
    const act=myAnimatronic==='keevy'?'summon':S.lkInHat?'pop':'return';
    if(myAnimatronic==='keevy'&&LK){toast('🦉 Little Keevy is already out playing!',2000);return;}
    hostAnimLk('host',act,m=>toast(m,2500));return;
  }
  if(!mpHostConn)return;
  if(myAnimatronic==='keevy'){
    if(LK){toast('🦉 Little Keevy is already out playing!',2000);return;}
    try{mpHostConn.send({type:'ANIM_LK',act:'summon'});}catch(e){}
  } else if(myAnimatronic==='littlekeevy'){
    // in the hat: pop out · out playing: hop back in
    try{mpHostConn.send({type:'ANIM_LK',act:S.lkInHat?'pop':'return'});}catch(e){}
  }
}
// Animatronic player: follow the host's Little Keevy, switching between Keevy and Little Keevy
// who controls Little Keevy (clients get it as ctl, the host keeps it as player)
function lkCtl(){return LK?(LK.ctl||LK.player||''):'';}
function lkClientControl(){
  if(!isAnimatronicPlayer||!S.running)return;
  const me=myPid();
  // picked Little Keevy: pop out of the hat once the host says he's out, and back in when he's gone
  if(myAnimatronic==='littlekeevy'&&!S.lkFromKeevy){
    if(S.lkInHat&&LK&&lkCtl()===me&&LK.phase==='chase'){
      S.lkInHat=false;P.x=LK.x;P.z=LK.z;P.ey=.55+floorH(P.x,P.z);setAnimHud('littlekeevy');
      toast(`🦉 You popped out! Tag the guards (${LK_DAMAGE} damage each). Press Q to hop back into the hat.`,3500);
    } else if(!S.lkInHat&&(!LK||lkCtl()!==me||LK.phase==='leave')){
      S.lkInHat=true;setAnimHud('littlekeevy');
      toast('🎩 Back in Keevy\'s hat. Press Q to pop out again!',2500);
    }
    return;
  }
  if(myAnimatronic==='keevy'&&LK&&lkCtl()===me&&LK.phase==='chase'){
    S.lkFromKeevy=true;myAnimatronic='littlekeevy';
    P.x=LK.x;P.z=LK.z;P.ey=.55+floorH(P.x,P.z);
    setAnimHud('littlekeevy');
    toast(`🦉 You're LITTLE KEEVY! Tag the guards (${LK_DAMAGE} damage each). Press Q to hop back into Keevy's hat.`,4000);
  } else if(myAnimatronic==='littlekeevy'&&S.lkFromKeevy&&(!LK||lkCtl()!==me||LK.phase==='leave')){
    S.lkFromKeevy=false;myAnimatronic='keevy';
    const k=chars.keevy;P.x=k.x;P.z=k.z;
    setAnimHud('keevy');
    toast('🤖 You hopped back into the hat. You\'re Keevy again!',2500);
  }
}

function updateAnimatronicPlayer(dt){
  const host=MODE==='host'; // the host can be an animatronic in a CPU server; its update() already runs the night
  if(host)lkClientControl();
  // taken down by a guard: wait in the Parts Room until it's time to go back
  if(S.animDead){animWaitTick(dt);if(!host)animateNetChars(dt);return;}
  // Movement (same as guard but no office restrictions, animatronic speed)
  const little=myAnimatronic==='littlekeevy';
  const inHat=little&&S.lkInHat;
  const id=myAnimatronic,jbox=id==='jumpbox';
  if(S.hopCD>0)S.hopCD-=dt;if(S.popCD>0)S.popCD-=dt;
  let f=0,s=0;
  // Jumpbox lives in the vents (Q crawls to another one); everyone else walks
  if(!inHat&&!jbox){if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;}
  if(f||s){
    const run=keys.ShiftLeft||keys.ShiftRight;
    const spd=little?(run?4.6:3.6):id==='eater'?(run?4.4:3.2):id==='smiler'?(run?3.8:2.8):(run?5.0:3.4);
    const len=Math.hypot(f,s),fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
    const vx=(fx*f+rx*s)/len*spd*dt,vz=(fz*f+rz*s)/len*spd*dt;
    if(free(P.x+vx,P.z))P.x+=vx;
    if(free(P.x,P.z+vz))P.z+=vz;
  }
  // how high your eyes are: Little Keevy and Eater see from near the floor, Smiler from his chair, Jumpbox from the vent
  if(jbox){
    if(S.jbPop>0)S.jbPop-=dt;
    const v=VENTS[S.myVent|0],out=S.jbPop>0?Math.min(1,(1.3-S.jbPop)/.15):0; // springing out of the vent
    if(v){P.x=v.x+v.fx*(.3+out*.5);P.z=v.z+v.fz*(.3+out*.5);}
  }
  const onChair=id==='smiler'&&CHAIRS[S.myChair]&&Math.hypot(CHAIRS[S.myChair].x-P.x,CHAIRS[S.myChair].z-P.z)<.35;
  if(id==='smiler'&&!onChair)S.myChair=-1; // got up and walked off
  const eyeH=little?.55:id==='eater'?.62:id==='smiler'?(onChair?1.25:1.55):jbox?(S.jbPop>0?1.45:.4):id==='robot'?2.5:id==='leetrap'?2.1:id==='milmil'?1.9:1.6;
  P.ey+=(eyeH+floorH(P.x,P.z)-P.ey)*Math.min(1,dt*10);
  camera.position.set(P.x,P.ey,P.z);
  // hiding in the hat: ride along on Keevy's head, peeking out over the brim
  if(inHat&&chars.keevy){
    const km=chars.keevy.model,hv=new THREE.Vector3();km.updateMatrixWorld(true);km.userData.head.getWorldPosition(hv);
    P.x=chars.keevy.x;P.z=chars.keevy.z;camera.position.set(hv.x,hv.y+.8,hv.z);
  }
  camera.rotation.order='YXZ';camera.rotation.y=P.yaw;camera.rotation.x=P.pitch;
  updateFPArm(dt,!!(f||s));
  // Keep own animatronic model at player position (appears on cameras)
  const myCh=chars[myAnimatronic];
  if(myCh){
    myCh.x=P.x;myCh.z=P.z;myCh.goalHead=P.yaw+Math.PI;
    myCh.model.visible=true;myCh.moving=!!(f||s);
    if(jbox){myCh.pop=S.jbPop>0;myCh.moving=myCh.pop;}
  }
  // the host moves its own Little Keevy directly (other players send ANIM_POS)
  if(host&&little&&!inHat&&LK&&LK.player==='host'&&LK.phase==='chase'){
    LK.moving=!!(f||s);LK.x=P.x;LK.z=P.z;LK.head=P.yaw+Math.PI;LK.lastPos=performance.now();
  }
  if(!host)animateNetChars(dt);
}
// Animatronic players: animate everyone else's models from the host's updates
function animateNetChars(dt){
  for(const ch of Object.values(chars)){
    const m=ch.model;if(!m.visible)continue;
    animModel(m,dt,charMoved(ch,dt),6,false);
    m.position.set(ch.x,floorH(ch.x,ch.z)+m.userData.bob,ch.z);
    let dh=ch.goalHead-ch.heading;while(dh>Math.PI)dh-=Math.PI*2;while(dh<-Math.PI)dh+=Math.PI*2;
    ch.heading+=dh*Math.min(1,dt*7);m.rotation.y=ch.heading;
  }
  specialRender(dt);
  // Door meshes
  for(const s of['l','r']){const d=DOORS[s];d.mesh.position.y+=((d.closed?1.3:3.95)-d.mesh.position.y)*Math.min(1,dt*12);}
  updateLights();
}

function animCatchAlert(){
  const el=document.getElementById('anim-hud-catch');
  if(el){el.style.display='block';setTimeout(()=>el.style.display='none',1500);}
  toast('🎉 GOT THEM!',2500);
  beep(160,.12,'sawtooth',.35);beep(90,.2,'square',.3);gpRumble(200,.7,.5); // feel the hit land
}

// ═══════════ PATHFINDING / SIGHT ═══════════
function findPath(x0,z0,x1,z1,avoidOffice){
  const sc=cellOf(x0),sr=cellOf(z0),ec=cellOf(x1),er=cellOf(z1);
  if(sc===ec&&sr===er)return[[x1,z1]];
  const avoid=avoidOffice&&!isOfficeCell(sc,sr);
  const prev=new Int32Array(GW*GH).fill(-2),si=sr*GW+sc,ei=er*GW+ec,q=[si];prev[si]=-1;let qi=0;
  while(qi<q.length){const cur=q[qi++];if(cur===ei)break;const c=cur%GW,r=(cur/GW)|0;
    for(const[dc,dr]of DIRS){const nc=c+dc,nr=r+dr;if(nc<0||nr<0||nc>=GW||nr>=GH)continue;const ni=nr*GW+nc;if(prev[ni]!==-2)continue;if(!passable(nc,nr))continue;if(avoid&&isOfficeCell(nc,nr))continue;prev[ni]=cur;q.push(ni);}}
  if(prev[ei]===-2)return null;
  const out=[];let k=ei;while(k!==-1&&k!==si){out.push([cc(k%GW),cc((k/GW)|0)]);k=prev[k];}
  out.reverse();out[out.length-1]=[x1,z1];return out;
}
function los(x0,z0,x1,z1){const d=Math.hypot(x1-x0,z1-z0),n=Math.ceil(d/.25);for(let i=1;i<n;i++){const t=i/n;if(!seeThrough(cellOf(x0+(x1-x0)*t),cellOf(z0+(z1-z0)*t)))return false;}return true;}
function sees(ch,g=P){if(g.inv||(g===P&&S.invis))return false;if(inOffice(g.x,g.z))return false;const d=Math.hypot(g.x-ch.x,g.z-ch.z);if(d>(g.flash?22:16)*(hasAbility(g===P?(MY_NAME||tsGetName()):g.name,'tiny')?.5:1))return false;/* Tiny guards are only spotted up close */if(d<2.2)return true;return los(ch.x,ch.z,g.x,g.z);}

// ═══════════ GAME FLOW ═══════════
function initState(night){
  S={night,hour:12,power:100,running:true,dead:false,camUp:false,activeCam:'1A',powerOut:false,poT:0,poPhase:0,poLimit:0,
    lLight:false,rLight:false,goldenT:0,goldenOn:false,goldenGrace:0,batT:25,hourT:0,beatT:0};
  DOORS.l.closed=DOORS.r.closed=false;
  Object.assign(P,{x:25,z:35,yaw:0,pitch:0,ey:1.6,stam:1,tired:false,flash:false,bobT:0});
  for(const id in chars){const ch=chars[id];
    if(ch.special){ // only shows up when a player is playing it (Eater also roams on his own, see eaterAI)
      Object.assign(ch,{room:'1A',idx:0,ai:0,mode:'idle',path:[],moving:false,hp:3,dead:false,stunT:0,hitCD:0,pop:false,watchT:0,goalHead:0,heading:0,x:25,z:12});
      if(id==='smiler'&&CHAIRS.length){const far=CHAIRS.map((c,i)=>i).filter(i=>Math.hypot(CHAIRS[i].x-25,CHAIRS[i].z-35)>20);const ci=far[(Math.random()*far.length)|0]||0;Object.assign(ch,{sChair:ci,x:CHAIRS[ci].x,z:CHAIRS[ci].z,sStart:15,sMoveT:24,sChase:false,sPath:[],sRepath:0,sChaseT:0});}
      if(id==='jumpbox'&&VENTS.length){const vi=(Math.random()*VENTS.length)|0,v=VENTS[vi];Object.assign(ch,{vent:vi,x:v.x+v.fx*.3,z:v.z+v.fz*.3,jMoveT:12,jNear:0,jPopT:-1,jCool:0,pop:false});}
      if(id==='eater'){const c=farCell(25);Object.assign(ch,{x:cc(c[0]),z:cc(c[1]),eMode:'wait',eWait:25+Math.random()*20,eFlee:0,eRepath:0,lightTold:{}});}
      ch.model.visible=!!ch.playerControlled;continue;
    }
    Object.assign(ch,{room:id==='lily'?'5':'1A',idx:0,ai:AI_LEVELS[id][night-1],timer:Math.random()*5,mode:'idle',path:[],side:null,waitT:0,lostT:0,repathT:0,stepT:0,peeks:0,peekT:0,goalHead:id==='lily'?-Math.PI/2:0,targetRoom:null,goal:null,banged:false,blocked:false,moving:false,lastClosed:false,hp:3,dead:false,stunT:0,hitCD:0});
    ch.heading=ch.goalHead;const sp=spotOf(id,ch.room);ch.x=sp[0];ch.z=sp[1];ch.model.visible=true;
  }
}
function startGame(night,keepKeys=false){
  if(typeof THREE==='undefined'){document.getElementById('load-err').style.display='block';return;}
  if(!started){initWorld();started=true;}
  initState(night);
  if(jsModel){camera.remove(jsModel);jsModel=null;}
  Lt.js.intensity=0;camera.rotation.z=0;
  golden.visible=false;battery.visible=false;
  DOORS.l.mesh.position.y=DOORS.r.mesh.position.y=3.95;
  stopMusicBox();if(!kidMode)startDrone();
  scene.fog.density=kidMode?.012:.04;
  document.querySelector('.go-title').textContent=kidMode?'TAG! YOU\'RE IT!':'GAME OVER';
  document.querySelector('.go-title').style.color=kidMode?'#ffaa33':'#cc0000';
  ['go-screen','win-screen','escape-screen','js-overlay','tablet'].forEach(id=>document.getElementById(id).style.display='none');
  // going on to the next night keeps the keys you found (and the ones still hidden stay put)
  if(keepKeys&&keyItems.length)keysCarryOver();else keysReset();
  setTimeout(statueHud,0); // show the mini Keevy counter during an update
  friendsReset(!!(keepKeys&&keyItems.length));
  S.shield=myAbility('shield')?1:0; // Shield ability: the first hit each night is blocked
  invisFX();lkReset();
  document.getElementById('golden-fx').style.display='none';
  document.getElementById('win-token-reward').classList.remove('show');
  document.getElementById('game').classList.remove('dead');
  renderer.domElement.style.filter='';
  document.getElementById('night-lbl').textContent='NIGHT '+night;
  document.getElementById('title-screen').style.display='none';
  document.getElementById('game').style.display='block';
  updateHUD();updateButtons();
  initCombat();
  applyGear();
  petSpawn();
  teamBonus=null;
  if(MODE==='solo')coopStop();
  else{
    coopStart();
    // Guards all spawn together in the office, spread out a little
    if(MODE==='client')for(let i=0;i<30;i++){const x=25+(Math.random()-.5)*3,z=35+(Math.random()-.5)*1.6;if(inOffice(x,z)&&free(x,z)){P.x=x;P.z=z;break;}}
  }
  lockMouse();
  if(cpuServer&&MODE==='host')cpuNightStart();
  modeNightStart(); // Normal, Infection or Crazy
  toast(MODE==='solo'||!Object.keys(mpClients).length?`NIGHT ${night} — Survive until 6 AM. Find 🔫 guns to fight back!`:`NIGHT ${night} — Work together! Share the doors, watch each other's backs, revive fallen guards. (1-4 = callouts)`,6000);
}
function lockMouse(){try{const p=renderer.domElement.requestPointerLock();if(p&&p.catch)p.catch(()=>{});}catch(e){}}
function unlockMouse(){try{if(document.pointerLockElement)document.exitPointerLock();}catch(e){}}

function loop(){
  requestAnimationFrame(loop);
  lastFrameAt=performance.now();
  perfTick();
  gfxMonitor();
  tickAvatarFX(performance.now()/1000);
  const dt=Math.min(.05,clock.getDelta());
  if(caveActive&&caveScene){updateCave(dt);return;}
  if(playActive&&playScene){updatePlay(dt);return;}
  if(frWatching){frWatchTick(dt);return;} // 👀 watching a friend's game
  if(lobbyActive&&lobbyScene){updateLobby(dt);gfxRender(lobbyScene,camera);return;}
  if(document.getElementById('game').style.display==='none')return;
  if(isAnimatronicPlayer&&S.running){
    // a host playing an animatronic still runs the whole night (AI, clock, CPU guards); other players just follow
    if(MODE==='host'){update(dt);updateAnimatronicPlayer(dt);coopUpdate(dt);}
    else{updateAnimatronicPlayer(dt);coopUpdate(dt);lkTick(dt);updWorldTick(dt);}
    gfxRender(scene,camera);return;
  }
  update(dt);
  coopUpdate(dt);
  petUpdate(dt);
  flashColorTick();
  if(S.camUp){const cm=CAMS[S.activeCam];secCam.position.set(...cm.p);secCam.lookAt(...cm.t);secCam.rotation.z+=Math.sin(clock.elapsedTime*.5)*.003;if(lightManager)lightManager.update(secCam,!gfxFewLights());renderer.render(scene,secCam);} // (cameras stay grainy CCTV)
  else gfxRender(scene,camera);
}

function update(dt){
  const t=clock.elapsedTime;
  for(const s of['l','r']){const d=DOORS[s];d.mesh.position.y+=((d.closed?1.3:3.95)-d.mesh.position.y)*Math.min(1,dt*12);}
  if(!S.powerOut)fan.userData.blades.rotation.z+=dt*25;
  if(battery.visible){battery.rotation.y+=dt*2;battery.position.y=.45+Math.sin(t*3)*.08;}
  extraRoomsTick();outsideTick(dt);keysTick(dt);lkTick(dt);updWorldTick(dt);plushFPTick();bossTick(dt);if(!S.cutscene){friendsTick(dt);extrasTick(dt);}
  if(S.running){
    const net=coopClient();
    if(!net){
      if(!BQ.sky&&S.gm!=='hat'&&S.gm!=='crash'&&S.gm!=='gameshow')S.hourT+=dt; // the clock stops while you're fighting up in the clouds (and in Back in the Hat, which has its own timer)
      if(S.hourT>=HOUR_LEN){S.hourT=0;S.hour=S.hour===12?1:S.hour+1;if(S.hour===6){win();return;}updateHUD();for(const ch of Object.values(chars))ch.ai=Math.min(20,ch.ai+(Math.random()<.5?1:0));}
      if(!S.powerOut&&!BQ.sky&&(!modeQuietWorld()||S.gm==='infection')){
        let drain=.12;if(guards().some(g=>g.camUp))drain+=.14;if(DOORS.l.closed)drain+=.28;if(DOORS.r.closed)drain+=.28;if(S.lLight)drain+=.14;if(S.rLight)drain+=.14;if(P.flash)drain+=.08;
        S.power=Math.max(0,S.power-drain*(1+(S.night-1)*.1)*(S.drainMult||1)*dt);
        if(S.power<=0)powerOut();
      }
    }
    if(!isAnimatronicPlayer)updatePlayer(dt);
    if(MODE==='host')cpuTick(dt);
    if(net){if(S.gm!=='battle'&&S.gm!=='soul'&&S.gm!=='crash'&&S.gm!=='gameshow')updateCombat(dt);if(!S.powerOut&&!modeQuietWorld())updGolden(dt);}
    else if(modeQuietWorld()){ // the special modes: the normal animatronics sit these out
      if(S.gm!=='question')for(const ch of Object.values(chars))ch.model.visible=false;
      if(S.gm==='infection'&&!S.powerOut)updBattery(dt);
      if(S.gm!=='battle'&&S.gm!=='soul'&&S.gm!=='crash'&&S.gm!=='gameshow')updateCombat(dt);
    }
    else if(S.powerOut){updatePowerOut(dt);updateCombat(dt);} // guns can still be picked up in the dark
    else{for(const ch of Object.values(chars)){updateChar(ch,dt);if(!S.running)break;}if(S.running){updGolden(dt);updBattery(dt);updateCombat(dt);}}
    chaseFX(dt);
    if(S.camUp){camUiT-=dt;if(camUiT<=0){camUiT=.4;renderCamUI();}}
    updatePowerUI();updateStatus();updateHint();moreRoomsHint();
  }
  // place & animate animatronics
  for(const ch of Object.values(chars)){
    const m=ch.model;if(!m.visible)continue;
    animModel(m,dt,charMoved(ch,dt)&&S.running,ch.mode==='run'?14:ch.mode==='chase'?11:6,false);
    m.position.set(ch.x,floorH(ch.x,ch.z)+m.userData.bob,ch.z);
    let dh=ch.goalHead-ch.heading;while(dh>Math.PI)dh-=Math.PI*2;while(dh<-Math.PI)dh+=Math.PI*2;
    ch.heading+=dh*Math.min(1,dt*7);m.rotation.y=ch.heading;
  }
  specialRender(dt);
  if(golden.visible)golden.userData.eyeMat.emissiveIntensity=Math.random()<.2?.2:2.5;
  updateLights();
  updateMount(dt);
  if(jsModel)animJumpscare(dt);
  if(INF)infTick(dt);
  if(QM)qmTick(dt);
  if(HAT)hatTick(dt);
  if(SOUL)soulTick(dt);
  if(BT)btTick(dt);
  if(CR)crTick(dt);
  if(GS)gsTick(dt);
}

function updatePlayer(dt){
  if(S.cutscene)return; // the Boss's cutscene is moving the camera
  if(S.camUp||S.dead)return;
  if(GS&&gsMove(dt))return;           // 🎤 Game Show: on stage, in a mini game, in the cage, or watching
  if(BT){btMove(dt);return;}          // 🚁 Battle mode: flying your helicopter
  if(CR){crMove(dt);return;}          // 🐙 Crash mode: stomping around inside your giant animatronic
  if(INF&&INF.mine&&INF.burst){infCtrlMove(dt);return;} // 🕷️ Infection: you ARE the spider
  if(S.ghost){ghostMove(dt);return;}  // 👻 Infection / Soul mode: floating around as a ghost
  if(SOUL){soulMove(dt);return;}      // ☁️ Soul mode: walking on the clouds
  if(S.infFreeze){camera.position.set(P.x,P.ey,P.z);camera.rotation.set(P.pitch,P.yaw,0);return;} // the black screen at the start
  if(S.downed){camera.position.set(P.x,.45,P.z);camera.rotation.set(P.pitch,P.yaw,.35);updateFPArm(dt,false);return;}
  let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
  const moving=f!==0||s!==0,run=(keys.ShiftLeft||keys.ShiftRight)&&moving&&!P.tired&&P.stam>0;
  const sm=(P.speedMult||1)*(S.mounted?1.7:1)*(myAbility('speed')?1.35:1)*rocketTick(dt); // Big Blue is fast; so is a creator with Super Speed (and anyone on rocket boosts)
  let spd=3.0*sm;
  if(run){spd=5.6*sm;if(!myAbility('stamina'))P.stam-=dt/4.5;if(P.stam<=0){P.stam=0;P.tired=true;}}
  else{P.stam=Math.min(1,P.stam+dt/(moving?8:5));if(P.tired&&P.stam>.35)P.tired=false;}
  if(moving){
    const len=Math.hypot(f,s),fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
    const vx=(fx*f+rx*s)/len*spd*dt,vz=(fz*f+rz*s)/len*spd*dt;
    if(free(P.x+vx,P.z))P.x+=vx;if(free(P.x,P.z+vz))P.z+=vz;
    P.bobT+=dt*spd*2.3;
  }
  // Big Blue flies: R / D-pad up to climb, Q / D-pad down to sink
  const flyIn=S.mounted?(keys.KeyR?1:0)-(keys.KeyQ?1:0)+gpFly:0;
  flyH=S.mounted?Math.max(0,Math.min(FLY_MAX,flyH+Math.sign(flyIn)*2.4*dt)):0;
  const stand=(S.ownSize==='giant'||myAbility('giant'))?2.05:(S.ownSize==='tiny'||myAbility('tiny'))?.95:1.6; // (the owner can also change size with the Keevy Boy) // Giant and Tiny abilities change your eye height
  P.ey+=((S.mounted?2.35+flyH:stand+rocketH)+floorH(P.x,P.z)-P.ey)*Math.min(1,dt*10); // sitting up high on Big Blue (or rocketing up)
  camera.position.set(P.x,P.ey+(moving?Math.sin(P.bobT)*.05:0),P.z);
  camera.rotation.set(P.pitch,P.yaw,0);
  updateFPArm(dt,moving);
  stairsTick(dt);
}
function free(x,z){
  const r=.28;
  for(const dx of[-r,r])for(const dz of[-r,r])if(!passable(cellOf(x+dx),cellOf(z+dz)))return false;
  if(x>22.6&&x<27.4&&z>30.2&&z<32.2)return false; // desk
  if(x>21.55&&x<22.45&&z>36.5&&z<38.1)return false; // stairwell railing: only go down the stairs from the front
  if(Math.hypot(x-OFFICE_STATUE.x,z-OFFICE_STATUE.z)<.75)return false; // the Keevy statue in the office
  return true;
}

// ═══════════ ANIMATRONIC AI ═══════════
function updateChar(ch,dt){
  if(S.cutscene)return; // everyone freezes during the cutscene
  if(ch.dead)return;
  if(S.frozenUntil>performance.now()){ch.moving=false;return;} // 🧊 the owner froze them with the Keevy Boy
  if(ch.hitCD>0)ch.hitCD-=dt; // a short pause between hits so one touch is one hit
  if(ch.special&&!ch.playerControlled){
    if(ch.id==='eater'){eaterAI(ch,dt);return;} // one shared Eater for everyone, run by the host (or the solo game)
    if(ch.id==='smiler'){smilerAI(ch,dt);return;}   // the same goes for Smiler...
    if(ch.id==='jumpbox'){jumpboxAI(ch,dt);return;} // ...and Jumpbox
    ch.model.visible=false;return; // nobody is playing it
  }
  // If an animatronic player controls this character, skip all AI: walking into a guard hits them
  if(ch.playerControlled){
    if(ch.special)ch.model.visible=true;
    // how close a guard has to be: Smiler gets anyone who comes near his chair, Jumpbox only while popped out of his vent
    const onChair=ch.id==='smiler'&&(c=>Math.hypot(c.x-ch.x,c.z-ch.z)<.35)(CHAIRS[nearestIdx(CHAIRS,ch.x,ch.z)]);
    const reach=ch.id==='smiler'?(onChair?2.2:1.3):ch.id==='jumpbox'?(ch.pop?2.6:0):1.3;
    if(ch.id==='jumpbox')ch.moving=!!ch.pop; // tells everyone's game to show him popped out
    if(S.running&&reach&&!(ch.hitCD>0))for(const g of guards())if(!g.downed&&!g.inv&&Math.hypot(ch.x-g.x,ch.z-g.z)<reach){catchGuard(ch.id,g);break;}
    // a guard staring at the player's Smiler for a moment sends him to a far chair, just like the computer one
    if(ch.id==='smiler'&&S.running){
      const watched=guards().some(g=>!g.downed&&(g.local?playerCanSee(ch.x,1.1,ch.z,18):guardFaces(g,ch.x,ch.z,18)));
      ch.watchT=watched?ch.watchT+dt:Math.max(0,ch.watchT-dt*.5);
      if(ch.watchT>1.5){ch.watchT=0;
        const ctrl=Object.entries(animatronicClaims).find(([,a])=>a==='smiler')?.[0];
        if(ctrl==='host')animSmilerFound();else if(ctrl)coopSend(ctrl,{type:'ANIM_SMILER_FOUND'});
        if(guards().some(g=>g.local))toast('😁 You found Smiler! He ran off to hide on another chair...',2500);}
    }
    return;
  }
  // just landed a hit: stand there for a moment before going after anyone again
  if(ch.stunT>0){ch.stunT-=dt;ch.moving=false;return;}
  let moving=false;
  switch(ch.mode){
    case'idle':
      if(ch.id==='lily')lilyIdle(ch,dt);
      else{ch.timer+=dt;const per=Math.max(1.8,19-ch.ai*.9);if(ch.timer>=per){ch.timer=0;if(ch.ai>0&&Math.random()<ch.ai/20)advance(ch);}}
      break;
    case'walk':moving=step(ch,1.6,dt);if(!ch.path.length)arrive(ch);break;
    case'run':moving=step(ch,6.2,dt);if(!ch.path.length)arrive(ch);break;
    case'door':atDoor(ch,dt);break;
    case'chase':moving=chaseStep(ch,dt,kidMode?2.4+S.night*.12:3.5+S.night*.25+(ch.id==='lily'?.6:0));break;
  }
  ch.moving=moving;
  // (Keevy can always call Little Keevy out when he spots someone, even on nights he isn't hunting yet)
  if(S.running&&ch.mode!=='chase'&&ch.mode!=='summon'&&(ch.ai>0||(ch.id==='keevy'&&lkCanSummon()))){
    const g=guards().find(g=>!g.downed&&sees(ch,g));
    if(g)startChase(ch,false,g);
  }
}
function step(ch,spd,dt){
  if(!ch.path.length)return false;
  const[tx,tz]=ch.path[0],dx=tx-ch.x,dz=tz-ch.z,d=Math.hypot(dx,dz);
  const nc=cellOf(tx),nr=cellOf(tz);
  if(!passable(nc,nr)&&!(nc===cellOf(ch.x)&&nr===cellOf(ch.z))){ch.path=[];ch.blocked=true;return false;}
  const mv=spd*dt;
  if(d<=mv){ch.x=tx;ch.z=tz;ch.path.shift();}else{ch.x+=dx/d*mv;ch.z+=dz/d*mv;}
  if(d>.01)ch.goalHead=Math.atan2(dx,dz);
  ch.stepT-=dt;
  if(ch.stepT<=0){ch.stepT=spd>4?.28:.55;const pd=Math.hypot(P.x-ch.x,P.z-ch.z);if(pd<18){const v=.35*(1-pd/18);ch.id==='poopy'?squish(v):thud(v);}}
  return true;
}
function walkTo(ch,goal,room,mode){const p=findPath(ch.x,ch.z,goal[0],goal[1],true);if(!p)return false;ch.path=p;ch.goal=goal;ch.targetRoom=room;ch.mode=mode||'walk';return true;}
function advance(ch){
  const r=ROUTES[ch.id];if(ch.idx>=r.length-1)return;
  // sometimes they wander outside for a while instead (then carry on from where they were)
  if(ch.id!=='lily'&&ch.room!=='Y'&&Math.random()<.15){
    const sp=YARD_SPOTS[(Math.random()*YARD_SPOTS.length)|0];
    if(walkTo(ch,[sp[0]+(Math.random()-.5)*2,sp[1]+(Math.random()-.5)*2],'Y'))return;
  }
  ch.idx++;const room=r[ch.idx];
  if(!walkTo(ch,spotOf(ch.id,room),room))ch.idx--;
  if(Math.random()<.3)beep(80,.08,'square',.12);
}
function arrive(ch){
  if(ch.blocked){ch.blocked=false;if(!walkTo(ch,ch.goal,ch.targetRoom,ch.mode))ch.mode='idle';return;}
  ch.room=ch.targetRoom;
  if(ch.room==='L'||ch.room==='R'){
    ch.mode='door';ch.side=ch.room==='L'?'l':'r';ch.waitT=0;ch.banged=false;ch.lastClosed=DOORS[ch.side].closed;
    ch.giveUp=ch.id==='lily'?2.5:8+Math.random()*10;ch.enterDelay=ch.id==='lily'?.4:Math.max(1,3.4-ch.ai*.12);
  }else{ch.mode='idle';ch.timer=0;if(ch.room==='5')ch.goalHead=-Math.PI/2;else if(ch.room!=='1C')ch.goalHead=0;}
}
function atDoor(ch,dt){
  const d=DOORS[ch.side];ch.goalHead=ch.side==='l'?Math.PI/2:-Math.PI/2;
  if(d.closed!==ch.lastClosed){ch.lastClosed=d.closed;ch.waitT=0;ch.banged=false;}
  if(d.closed){ch.waitT+=dt;if(!ch.banged&&ch.waitT>.5){ch.banged=true;bang();}if(ch.waitT>ch.giveUp)retreat(ch);}
  else if(guards().some(g=>!g.downed&&!g.inv&&inOffice(g.x,g.z))){ch.waitT+=dt;if(ch.waitT>ch.enterDelay)startChase(ch,true);}
  else ch.waitT=0;
}
function retreat(ch){
  beep(90,.25,'square',.2);
  if(ch.id==='lily'){ch.peeks=0;ch.idx=0;if(!walkTo(ch,spotOf('lily','5'),'5'))ch.mode='idle';return;}
  ch.idx=1;const room=ROUTES[ch.id][1];if(!walkTo(ch,spotOf(ch.id,room),room))ch.mode='idle';
}
function lilyIdle(ch,dt){
  if(ch.ai===0)return;
  ch.peekT+=dt;const per=Math.max(2.5,13-ch.ai*.5);
  if(ch.peekT>=per){ch.peekT=0;
    if(guards().some(g=>g.camUp&&g.cam==='5'))ch.peeks=Math.max(0,ch.peeks-1);else ch.peeks++;
    if(ch.peeks>=4){ch.peeks=0;ch.idx=3;if(walkTo(ch,ROOMS.R,'R','run'))beep(180,.35,'sawtooth',.45);return;}
  }
  ch.x+=(45-ch.peeks*1.4-ch.x)*Math.min(1,dt*2);ch.goalHead=-Math.PI/2;
}
function seenMsg(id){return kidMode?`${CHARS[id].name} wants to play tag! Hurry back to the office!`:`${CHARS[id].name.toUpperCase()} SEES YOU! RUN BACK TO THE OFFICE!`;}
function startChase(ch,forced,g){
  // the first time Keevy spots someone each night, he calls Little Keevy out of his hat instead
  if(!forced&&ch.id==='keevy'&&lkCanSummon()){lkSummon(ch,g);return;}
  ch.mode='chase';ch.lostT=0;ch.repathT=0;ch.path=[];ch.target=g?g.pid:null;
  if(forced)return;
  if(!g||g.local){sting();toast(seenMsg(ch.id),2500);}
  else{coopSend(g.pid,{type:'COOP_SEEN',by:ch.id});toast(`👀 ${CHARS[ch.id].name} spotted ${g.name}!`,2500);}
}
function chaseTarget(ch){
  const alive=guards().filter(g=>!g.downed&&!g.inv);
  const t=alive.find(g=>g.pid===ch.target);if(t)return t;
  let best=null,bd=Infinity;for(const g of alive){const d=Math.hypot(g.x-ch.x,g.z-ch.z);if(d<bd){bd=d;best=g;}}
  if(best)ch.target=best.pid;
  return best;
}
function chaseStep(ch,dt,spd){
  const tg=chaseTarget(ch);
  if(!tg){ch.mode='idle';ch.path=[];return false;}
  ch.repathT-=dt;
  if(ch.repathT<=0){
    ch.repathT=.3;const p=findPath(ch.x,ch.z,tg.x,tg.z,false);
    if(p)ch.path=p;
    else{ // door shut in its face — wait outside the nearest door
      const opts=[['L',ROOMS.L],['R',ROOMS.R]].map(([rm,g])=>({rm,g,p:findPath(ch.x,ch.z,g[0],g[1],true)})).filter(o=>o.p).sort((a,b)=>a.p.length-b.p.length);
      if(opts.length){const o=opts[0];ch.path=o.p;ch.goal=o.g;ch.targetRoom=o.rm;ch.mode='walk';ch.idx=ROUTES[ch.id].length-1;return true;}
      ch.mode='idle';return false;
    }
  }
  const mv=step(ch,spd,dt);
  if(ch.blocked){ch.blocked=false;ch.repathT=0;}
  if(sees(ch,tg)||inOffice(tg.x,tg.z))ch.lostT=0;else ch.lostT+=dt;
  if(ch.lostT>6&&!S.powerOut){const r=ROUTES[ch.id];ch.idx=r.length-2;if(!walkTo(ch,spotOf(ch.id,r[ch.idx]),r[ch.idx]))ch.mode='idle';}
  for(const g of guards())if(!g.downed&&!g.inv&&Math.hypot(ch.x-g.x,ch.z-g.z)<.95){catchGuard(ch.id,g);break;}
  return mv;
}
function chaseFX(dt){
  const n=Object.values(chars).filter(c=>c.mode==='chase'||c.mode==='run').length;
  document.getElementById('chase-vig').style.opacity=n&&!kidMode?(.55+Math.sin(clock.elapsedTime*8)*.2):0;
  if(n&&!kidMode){S.beatT-=dt;if(S.beatT<=0){S.beatT=.45;beep(55,.12,'sine',.5);setTimeout(()=>beep(50,.1,'sine',.35),140);}}
}

// ═══════════ GAME MODES: NORMAL · INFECTION · CRAZY ═══════════
// Picked on a screen when you first open the game (and changed any time from the title screen).
// On a server the host's mode is the one everybody plays.
let GAME_MODE='normal';try{GAME_MODE=localStorage.getItem('keevys_mode')||'normal';}catch(e){}
const MODE_INFO={
  normal:{icon:'🔦',name:'NORMAL MODE',col:'#ffcc33',desc:'The regular Five Nights at Keevy\'s. Survive until 6 AM.'},
  infection:{icon:'🦠',name:'INFECTION MODE',col:'#66ff44',desc:'Somebody is sick... A giant mutated spider bursts out and hunts everyone. Die and you become a ghost.'},
  question:{icon:'❓',name:'? MODE',col:'#55ddff',desc:'Just wander around. Everything is in inverted colors and the animatronics keep changing color. Solo only.'},
  battle:{icon:'🚁',name:'BATTLE MODE',col:'#ff7733',desc:'Helicopter battle up in the sky! Hold W to fly where you look, press E (the red button) to shoot the other pilots. Up to 20 players.'},
  hat:{icon:'🎩',name:'BACK IN THE HAT',col:'#cc88ff',desc:'Keevy can\'t live without Little Keevy! Find him in 10 minutes, or you lose.'},
  soul:{icon:'👻',name:'SOUL MODE',col:'#bfe4ff',desc:'Up in the clouds, someone quietly turns into a ghost with an axe... and comes for you.'},
  crash:{icon:'🐙',name:'CRASH MODE',col:'#44ccff',desc:'Pick an animatronic, climb inside it and fight a GIANT robot octopus with 1,600 eyes! (Creepy, but no jumpscare.)'},
  gameshow:{icon:'🎤',name:'GAME SHOW MODE',col:'#ffcc33',desc:'4 contestants! Catch Golden Kivos to start mini games, hosted by a hologram of the owner. Play with CPUs, friends, or just watch!'}
};
if(!MODE_INFO[GAME_MODE])GAME_MODE='normal';
const MODE_ICON=m=>(MODE_INFO[m]||MODE_INFO.normal).icon;
function modeScreenShow(){const el=document.getElementById('mode-screen');if(el)el.style.display='flex';}
function modePick(m){
  GAME_MODE=m;try{localStorage.setItem('keevys_mode',m);sessionStorage.setItem('keevys_mode_picked','1');}catch(e){}
  document.getElementById('mode-screen').style.display='none';
  modeTitleUI();
  [392,523,659].forEach((f,i)=>setTimeout(()=>beep(m==='infection'||m==='soul'?f/2:f,.12,m==='battle'?'square':'triangle',.2),i*80));
  toast(`${MODE_INFO[m].icon} ${MODE_INFO[m].name}! ${{infection:'Be careful out there...',question:'Have a nice walk...',battle:'Get to the chopper!',hat:'Keevy is counting on you.',soul:'Don\'t trust anyone.'}[m]||'Good luck, guard.'}`,2600);
}
// "? mode" is solo only
function modeSoloOnly(){if(GAME_MODE!=='question')return false;toast('❓ ? MODE is solo only. Press PLAY SOLO (or change the mode).',3200);return true;}
function modeTitleUI(){
  const b=document.getElementById('tsModeBtn');if(!b)return;
  const i=MODE_INFO[GAME_MODE];b.innerHTML=`${i.icon} ${i.name} <span style="opacity:.7;font-size:.7em">· CHANGE MODE</span>`;
  b.style.borderColor=i.col;b.style.color=i.col;b.style.boxShadow=`0 0 14px ${i.col}55`;
  document.querySelectorAll('#tsMain .ts-btn-anim').forEach(x=>x.style.display=GAME_MODE==='normal'?'':'none'); // only Normal mode has animatronic players
  const solo=GAME_MODE==='question';
  document.querySelectorAll('#tsMain .ts-btn-host,#tsMain .ts-btn-join,#tsMain .ts-btn-cpu').forEach(x=>x.style.display=solo?'none':'');
  // 🎤 Game Show: "play with a friend" instead of "make a server", and a JUST WATCH switch
  const gs=GAME_MODE==='gameshow',hb=document.querySelector('#tsMain .ts-btn-host');
  if(hb)hb.textContent=gs?'🤝 PLAY WITH A FRIEND':'🌐 MAKE A SERVER';
  document.querySelectorAll('#tsMain .ts-btn-cpu').forEach(x=>x.style.display=gs||solo?'none':''); // (Game Show always fills empty spots with CPUs)
  let wb=document.getElementById('tsGsWatchBtn');
  if(!wb){wb=document.createElement('button');wb.id='tsGsWatchBtn';wb.className='ts-btn';wb.onclick=()=>gsSetWatch(!GS_WATCH);const main=document.getElementById('tsMain');main.insertBefore(wb,main.children[1]);}
  wb.style.display=gs?'':'none';
  wb.textContent=GS_WATCH?'🎬 JUST WATCH: ON (you watch, CPUs play)':'🎬 JUST WATCH: OFF (you\'re a contestant)';
  wb.style.borderColor=GS_WATCH?'#44ccff':'';
}
function gsSetWatch(on){GS_WATCH=!!on;try{localStorage.setItem('keevys_gs_watch',on?'1':'0');}catch(e){}modeTitleUI();}
setTimeout(function modeSetup(){
  const css=document.createElement('style');
  css.textContent=`#mode-screen{position:fixed;inset:0;z-index:5000;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:16px;box-sizing:border-box;overflow:auto;
  background:radial-gradient(ellipse at center,#1a0606 0%,#050002 70%);font-family:'Courier New',monospace}
#mode-screen h1{margin:0;color:#ff2a2a;font-size:clamp(1.6rem,5vw,3rem);letter-spacing:6px;text-shadow:0 0 18px #ff0000;text-align:center}
#mode-screen .ms-sub{color:#aaa;letter-spacing:3px;font-size:.8rem;text-align:center}
#mode-screen .ms-row{display:flex;gap:16px;flex-wrap:wrap;justify-content:center;max-width:980px}
.ms-card{width:min(280px,100%);padding:22px 16px;border-radius:16px;border:3px solid var(--mc);background:rgba(0,0,0,.55);color:#fff;cursor:pointer;font-family:inherit;text-align:center;
  box-shadow:0 0 18px color-mix(in srgb,var(--mc) 35%,transparent);transition:transform .15s,box-shadow .15s}
.ms-card:hover,.ms-card:focus{transform:translateY(-4px) scale(1.03);box-shadow:0 0 30px var(--mc);outline:none}
.ms-card .ms-ic{font-size:3.2rem;display:block;margin-bottom:6px}
.ms-card b{display:block;color:var(--mc);font-size:1.15rem;letter-spacing:3px;margin-bottom:8px}
.ms-card span.ms-d{font-size:.78rem;color:#ccc;line-height:1.45}
.ms-card.cur{outline:2px dashed var(--mc);outline-offset:4px}
.ms-card[data-m=crazy] .ms-ic{animation:msShake .25s infinite}
.ms-card[data-m=infection] .ms-ic{animation:msTwitch 1.4s infinite}
@keyframes msShake{0%{transform:translate(0,0) rotate(0)}25%{transform:translate(3px,-2px) rotate(8deg)}50%{transform:translate(-3px,2px) rotate(-6deg)}75%{transform:translate(2px,3px) rotate(4deg)}}
@keyframes msTwitch{0%,80%,100%{transform:none}84%{transform:translateX(4px) rotate(10deg)}88%{transform:translateX(-4px) rotate(-12deg)}92%{transform:translateX(2px)}}
#inf-dark{position:fixed;inset:0;z-index:900;background:#000;display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;opacity:1;transition:opacity 1.2s;font-family:'Courier New',monospace;pointer-events:none}
#inf-dark b{color:#55ff33;font-size:clamp(1.8rem,6vw,3.4rem);letter-spacing:8px;text-shadow:0 0 20px #33ff00;animation:msTwitch 1s infinite}
#inf-dark span{color:#999;letter-spacing:3px;font-size:.9rem}
#ghost-msg{position:fixed;inset:0;z-index:901;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;pointer-events:none;font-family:'Courier New',monospace;transition:opacity 1.5s;
  background:radial-gradient(ellipse at center,rgba(150,200,255,.25),rgba(0,0,0,.6))}
#ghost-msg .gm-ic{font-size:5rem;animation:ghostFloat 2s ease-in-out infinite}
#ghost-msg b{color:#cfe8ff;font-size:clamp(1.4rem,4.5vw,2.6rem);letter-spacing:5px;text-shadow:0 0 16px #88bbff}
#ghost-msg span{color:#ff66ff;font-size:clamp(1.2rem,4vw,2.2rem);letter-spacing:6px;text-shadow:0 0 14px #ff00ff;font-weight:bold}
@keyframes ghostFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-14px)}}
#ghost-hud{position:fixed;top:54px;left:50%;transform:translateX(-50%);z-index:902;display:none;gap:10px;align-items:center;padding:6px 12px;border-radius:10px;border:2px solid #9cc8ff;background:rgba(10,20,40,.7);
  color:#dceeff;font:bold 12px 'Courier New',monospace;letter-spacing:2px}
#ghost-hud button{font:inherit;padding:4px 10px;border-radius:7px;border:1px solid #9cc8ff;background:#1a2a44;color:#fff;cursor:pointer}`;
  document.head.appendChild(css);
  const ms=document.createElement('div');ms.id='mode-screen';
  ms.innerHTML=`<h1>FIVE NIGHTS AT KEEVY'S</h1><div class="ms-sub">CHOOSE A MODE</div><div class="ms-row">${
    Object.entries(MODE_INFO).map(([k,i])=>`<button class="ms-card${k===GAME_MODE?' cur':''}" data-m="${k}" style="--mc:${i.col}" onclick="modePick('${k}')"><span class="ms-ic">${i.icon}</span><b>${i.name}</b><span class="ms-d">${i.desc}</span></button>`).join('')
  }</div><div class="ms-sub" style="font-size:.65rem">You can change modes any time from the title screen.</div>`;
  document.body.appendChild(ms);
  const dk=document.createElement('div');dk.id='inf-dark';dk.innerHTML='<b>🦠 INFECTION</b><span>Somebody here is sick...</span>';document.body.appendChild(dk);
  const gm=document.createElement('div');gm.id='ghost-msg';gm.innerHTML='<div class="gm-ic">👻</div><b>YOU BECAME A GHOST</b><span>ENJOY THE CHAOS</span>';document.body.appendChild(gm);
  const gh=document.createElement('div');gh.id='ghost-hud';gh.innerHTML='👻 GHOST · ENJOY THE CHAOS <button onclick="toTitle()">🏠 LEAVE</button>';document.body.appendChild(gh);
  // the mode button on the title screen
  const b=document.createElement('button');b.className='ts-btn';b.id='tsModeBtn';b.style.background='rgba(0,0,0,.6)';
  b.onclick=()=>{document.querySelectorAll('.ms-card').forEach(c=>c.classList.toggle('cur',c.dataset.m===GAME_MODE));modeScreenShow();};
  const main=document.getElementById('tsMain');main.insertBefore(b,main.firstChild);
  modeTitleUI();
  let picked=false;try{picked=sessionStorage.getItem('keevys_mode_picked')==='1';}catch(e){}
  if(!picked)modeScreenShow(); // the first thing you see when you open the game
},0);

// what this night is being played as (the host's choice on a server)
function modeNightStart(){
  modeCleanup();
  S.gm=MODE==='client'?(S.gm||'normal'):GAME_MODE;
  if(S.gm==='question'&&MODE!=='solo')S.gm='normal'; // ? mode is solo only
  modeNightUI();
  modeBegin(0);
}
function modeBegin(t0){ // (also runs on a guard's game when the host's mode arrives)
  if(S.gm==='infection')infStart(t0);
  else if(S.gm==='question')qmStart();
  else if(S.gm==='hat')hatStart();
  else if(S.gm==='soul')soulStart();
  else if(S.gm==='battle')btStart();
  else if(S.gm==='crash')crStart();
  else if(S.gm==='gameshow')gsStart();
}
function modeCleanup(){infReset();qmEnd();hatEnd();soulEnd();btEnd();crEnd();gsCleanup();}
function modeNightUI(){
  const l=document.getElementById('night-lbl');if(!l||!S.night)return;
  const i=MODE_INFO[S.gm];
  l.textContent='NIGHT '+S.night+(i&&S.gm!=='normal'?' · '+i.icon+' '+i.name.replace(' MODE',''):'');
}
// the special modes have their own monsters (or none at all); the normal animatronics sit them out
const modeQuietWorld=()=>!!S.gm&&S.gm!=='normal';
function modeSay(who,text,pitch,rate){
  try{if(window.speechSynthesis){const u=new SpeechSynthesisUtterance(text);u.pitch=pitch!=null?pitch:(who==='lk'?2:.3);u.rate=rate||(who==='lk'?1.25:.85);speechSynthesis.cancel();speechSynthesis.speak(u);}}catch(e){}
  toast((who==='lk'?'🦉 Little Keevy: ':'🦉 Keevy: ')+'"'+text+'"',3500);
}

// ═══ 🦠 INFECTION MODE ═══
// Black screen → Riley, a night guard, twitches and collapses → a giant mutated spider bursts out of him and hunts
// everyone. The host (or the solo game) runs the spider. Anyone it catches becomes a ghost and floats around for the rest of the night.
let INF=null;
const INF_VX=25,INF_VZ=33.2; // where Riley stands, right in front of the office desk
function buildMutantSpider(){
  const g=new THREE.Group(),body=new THREE.Group();g.add(body);
  const flesh=new THREE.MeshStandardMaterial({color:0x4a1424,roughness:.55,metalness:.05,emissive:0x220008,emissiveIntensity:.7});
  const dark=new THREE.MeshStandardMaterial({color:0x160a0f,roughness:.35,metalness:.25});
  const vein=new THREE.MeshStandardMaterial({color:0x8a2a40,roughness:.5,emissive:0x330010,emissiveIntensity:.5});
  const pus=new THREE.MeshStandardMaterial({color:0x9cff3a,emissive:0x55ff11,emissiveIntensity:1.5,roughness:.3});
  const eyeM=new THREE.MeshStandardMaterial({color:0xff2200,emissive:0xff1100,emissiveIntensity:3.2});
  const bone=new THREE.MeshStandardMaterial({color:0xe8dcc0,roughness:.45});
  // fat abdomen at the back (-z), covered in glowing pustules and spikes
  const ab=mesh(G.sph(1,20),flesh,0,1.55,-1.25,body);ab.scale.set(1.05,.85,1.35);
  for(let i=0;i<16;i++){
    const th=Math.random()*Math.PI*2,ph=Math.random()*1.2,dx=Math.cos(th)*Math.sin(ph),dy=Math.cos(ph),dz=Math.sin(th)*Math.sin(ph);
    mesh(G.sph(.07+Math.random()*.09,10),i%4?pus:vein,dx*1.02,1.55+dy*.86,-1.25+dz*1.36,body);
  }
  for(let i=0;i<6;i++){const s=mesh(G.cone(.07,.45,6),dark,(Math.random()-.5)*.9,2.3,-1.7+i*.22,body);s.rotation.x=-.3;}
  // body and the mutated head at the front (+z)
  mesh(G.sph(.72,18),dark,0,1.3,.3,body).scale.set(1,.75,1.1);
  const head=new THREE.Group();head.position.set(0,1.3,1.02);body.add(head);
  mesh(G.sph(.44,16),flesh,0,0,0,head).scale.set(1.15,.85,1);
  [[-.15,.15,.34,.1],[.15,.15,.34,.1],[-.3,.22,.22,.065],[.3,.22,.22,.065],[-.07,.31,.3,.055],[.07,.31,.3,.055],[-.38,.06,.14,.05],[.38,.06,.14,.05],[.22,-.02,.36,.04]]
    .forEach(([x,y,z,r])=>mesh(G.sph(r,10),eyeM,x,y,z,head));
  mesh(G.sph(.2,12),new THREE.MeshStandardMaterial({color:0x050000,roughness:1}),0,-.13,.33,head).scale.set(1.3,.6,.5); // gaping mouth
  [-1,1].forEach(s=>{const f=mesh(G.cone(.075,.55,8),bone,s*.16,-.3,.36,head);f.rotation.x=Math.PI*.82;f.rotation.z=s*.25;}); // fangs
  for(let i=0;i<7;i++){const a=(i/6-.5)*1.6,t=mesh(G.cone(.025,.1,5),bone,Math.sin(a)*.2,-.05,.38+Math.cos(a)*.02,head);t.rotation.x=Math.PI;}
  // eight jointed legs
  const legs=[],L1=1.5,L2=2.55,legM=[dark,vein];
  [-1,1].forEach(s=>[.8,.42,.05,-.32].forEach((z,i)=>{
    const out=[.55,.15,-.2,-.6][i],dir=Math.atan2(s,out*1.0);  // front legs reach forward, back legs reach back
    const hip=new THREE.Group();hip.position.set(s*.5,1.28,z);hip.rotation.y=dir;body.add(hip);
    const thigh=new THREE.Group();thigh.rotation.x=-.9;hip.add(thigh);
    const a=mesh(G.cyl(.09,.12,L1,8),legM[0],0,0,L1/2,thigh);a.rotation.x=Math.PI/2;
    mesh(G.sph(.15,10),legM[1],0,0,L1,thigh);
    const knee=new THREE.Group();knee.position.z=L1;knee.rotation.x=2.0;thigh.add(knee);
    const b=mesh(G.cyl(.04,.1,L2,8),legM[0],0,0,L2/2,knee);b.rotation.x=Math.PI/2;
    mesh(G.cone(.05,.3,6),bone,0,0,L2+.1,knee).rotation.x=Math.PI/2;
    legs.push({hip,thigh,base:dir,ph:(i%2?Math.PI:0)+(s>0?Math.PI:0)});
  }));
  g.userData={legs,body,head};
  g.scale.setScalar(.82);
  return g;
}
function infDark(on){
  const el=document.getElementById('inf-dark');if(!el)return;
  if(on){el.style.transition='none';el.style.opacity='1';el.style.display='flex';void el.offsetWidth;el.style.transition='';}
  else{el.style.opacity='0';setTimeout(()=>{if(el.style.opacity==='0')el.style.display='none';},1300);}
}
function ghostHud(on){
  const h=document.getElementById('ghost-hud');if(h)h.style.display=on?'flex':'none';
  if(!on){const m=document.getElementById('ghost-msg');if(m)m.style.display='none';}
}
function infReset(){
  if(INF&&scene){if(INF.victim)scene.remove(INF.victim);if(INF.spider)scene.remove(INF.spider);}
  INF=null;if(S){S.ghost=false;S.infFreeze=false;}
  const d=document.getElementById('inf-dark');if(d)d.style.display='none';
  ghostHud(false);
}
// Who gets sick? Sometimes Riley, sometimes a player (you!). If it's a player, they BECOME the spider and hunt everyone else (and Riley).
const infName=pid=>pid==='riley'?'Riley':pid===myPid()?'You':((MODE==='host'?coopGuardsMap[pid]:coopRemote[pid])||{}).name||'Someone';
function infPick(){
  const I=INF;if(I.it)return;
  const people=guards().filter(g=>!g.bot).map(g=>g.pid);
  const all=['riley',...people];I.it=all[(Math.random()*all.length)|0];
}
function infStart(t0){
  if(INF&&scene){if(INF.victim)scene.remove(INF.victim);if(INF.spider)scene.remove(INF.spider);}
  INF={t:t0||0,x:INF_VX,z:INF_VZ,yaw:0,goal:0,moving:false,path:[],repath:0,feedT:0,legT:0,twT:0,burst:false,hunting:false,net:null,skT:0,
    it:null,mine:false,rileyDead:false,rx:INF_VX,rz:INF_VZ,ryaw:Math.PI,stam:1};
  const v=buildGuardAvatar('inf-victim','Riley',null,0x2f4a3a,true);
  v.position.set(INF_VX,floorH(INF_VX,INF_VZ),INF_VZ);v.rotation.y=Math.PI;scene.add(v);INF.victim=v; // facing you across the office
  const sp=buildMutantSpider();sp.visible=false;sp.position.set(INF_VX,floorH(INF_VX,INF_VZ),INF_VZ);scene.add(sp);INF.spider=sp;
  if(worldBrain())for(const ch of Object.values(chars))ch.model.visible=false; // the spider is the only monster tonight
  if(INF.t<3){infDark(true);S.infFreeze=true;}
}
function infTick(dt){
  const I=INF,t=(I.t+=dt),v=I.victim,sp=I.spider,brain=worldBrain();
  // 0. the host picks who gets sick (everyone has joined by now)
  if(brain&&!I.it&&t>=2.4)infPick();
  const me=I.it&&I.it===myPid(),riley=I.it==='riley';
  // 1. the black screen
  if(t>=3&&!I.shownWho&&I.it){
    I.shownWho=true;infDark(false);
    if(!me)S.infFreeze=false;
    toast(me?'🤢 You don\'t feel so good...':riley?'😨 Riley doesn\'t look so good...':`😨 ${infName(I.it)} doesn't look so good...`,3000);
  }
  if(t>=4.5&&!I.it&&S.infFreeze){S.infFreeze=false;infDark(false);} // (never heard who: just carry on)
  if(t<3){if(Math.floor(t*1.6)!==Math.floor((t-dt)*1.6))beep(50,.15,'sine',.45);}
  // 1b. YOU got sick: your view twitches and jerks, then you fall to the floor... and the spider bursts out of you
  if(me&&!I.burst&&t>=3){
    S.infFreeze=true;
    if(t<7.2){
      I.twT-=dt;if(I.twT<=0){I.twT=.05+Math.random()*.12;I.jx=(Math.random()-.5)*.25;I.jz=(Math.random()-.5)*.35;hitFlashT=.12;if(Math.random()<.4)beep(90+Math.random()*500,.05,'sawtooth',.13);}
      camera.rotation.x+=I.jx||0;camera.rotation.z+=I.jz||0;
    } else {
      const k=Math.min(1,(t-7.2)/.6);camera.position.y-=k*1.2;camera.rotation.z+=k*1.25;
      if(k>=1&&!I.fell){I.fell=true;thud(.6);beep(70,.3,'sine',.5);}
    }
  }
  // 2. Riley: either he's the sick one (twitches, collapses), or a normal guard who runs from the spider
  if(v&&!riley){
    if(I.rileyDead){v.rotation.set(0,I.ryaw,Math.PI/2);v.position.set(I.rx,floorH(I.rx,I.rz)+.2,I.rz);}
    else{v.rotation.set(0,I.ryaw,0);v.position.set(I.rx,floorH(I.rx,I.rz)+(I.burst?Math.abs(Math.sin(t*12))*.08:0),I.rz);}
  }
  if(v&&riley){
    const fy=floorH(INF_VX,INF_VZ);
    if(t<3)v.rotation.set(0,Math.PI,0);
    else if(t<7.2){
      I.twT-=dt;
      if(I.twT<=0){I.twT=.04+Math.random()*.13*(1-(t-3)/5);
        v.rotation.set((Math.random()-.5)*.3,Math.PI+(Math.random()-.5)*1.1,(Math.random()-.5)*.4);
        v.position.set(INF_VX+(Math.random()-.5)*.14,fy,INF_VZ+(Math.random()-.5)*.1);
        if(Math.random()<.35)beep(90+Math.random()*500,.05,'sawtooth',.13);}
    } else {
      const k=Math.min(1,(t-7.2)/.55),e=k*k;
      v.rotation.set(t<9?(Math.random()-.5)*.25*(k>=1?1:0):0,Math.PI,e*Math.PI/2); // falls over onto his side
      v.position.set(INF_VX,fy+e*.2,INF_VZ);
      if(k>=1&&!I.fell){I.fell=true;thud(.6);beep(70,.3,'sine',.5);}
    }
  }
  // 3. the spider bursts out of whoever got sick
  if(t>=9&&!I.burst&&I.it){
    I.burst=true;sp.visible=true;scream();hitFlashT=.5;gpRumble(500,1,1);
    if(me){I.mine=true;I.x=P.x;I.z=P.z;I.goal=I.yaw=P.yaw+Math.PI;S.infFreeze=false;
      toast('🕷️ YOU TURNED INTO THE GIANT MUTATED SPIDER! Catch everyone'+(I.rileyDead?'':' (and Riley)')+'! WASD crawl, SHIFT rush',6000);}
    else if(riley)toast('🕷️ A GIANT MUTATED SPIDER BURST OUT OF RILEY! RUN!!',4500);
    else{const g=(MODE==='host'?coopGuardsMap[I.it]:coopRemote[I.it]);if(g&&brain){I.x=g.x;I.z=g.z;}toast(`🕷️ A GIANT MUTATED SPIDER BURST OUT OF ${infName(I.it).toUpperCase()}! RUN!!`,4500);}
  }
  if(!I.burst)return;
  sp.scale.setScalar(.82*(.15+.85*Math.min(1,(t-9)/1.1)));
  if(brain&&S.running&&t>10.2){
    if(riley)infSpiderAI(dt);                         // the computer runs the spider
    else if(!I.mine){                                 // another player is the spider: follow them
      const g=coopGuardsMap[I.it];
      if(g&&Array.isArray(g.sp)){const nx=g.sp[0],nz=g.sp[1];I.moving=Math.hypot(nx-I.x,nz-I.z)>.02;I.x=nx;I.z=nz;I.goal=g.sp[2];infKills();}
      else infSpiderAI(dt);                           // (they left: the computer takes over)
    } else infKills();
  }
  if(brain&&S.running&&!riley&&I.burst)infRileyFlee(dt); // Riley starts running the moment it bursts out
  else if(I.mine){} // (you're steering it: see infCtrlMove)
  else if(I.net){ // a guard on someone else's server: follow the host's spider
    const k=Math.min(1,dt*10);I.x+=(I.net[1]-I.x)*k;I.z+=(I.net[2]-I.z)*k;I.goal=I.net[3];I.moving=!!I.net[4];
    if(Math.hypot(I.net[1]-I.x,I.net[2]-I.z)>5){I.x=I.net[1];I.z=I.net[2];}
  }
  let dh=I.goal-I.yaw;while(dh>Math.PI)dh-=Math.PI*2;while(dh<-Math.PI)dh+=Math.PI*2;I.yaw+=dh*Math.min(1,dt*6);
  sp.position.set(I.x,floorH(I.x,I.z),I.z);sp.rotation.y=I.yaw;
  // creepy crawling
  const u=sp.userData;I.legT+=dt*(I.moving?10:1.5);
  for(const l of u.legs){const s=Math.sin(I.legT+l.ph);l.hip.rotation.y=l.base+s*(I.moving?.3:.05);l.thigh.rotation.x=-.9-Math.max(0,Math.cos(I.legT+l.ph))*(I.moving?.45:.06);}
  u.body.position.y=Math.abs(Math.sin(I.legT))*.07;
  u.head.rotation.y=Math.sin(t*2.7)*.2;
  if(Math.random()<.04)u.head.rotation.z=(Math.random()-.5)*.6;else u.head.rotation.z*=.9; // mutant twitch
  // sounds and the red danger vignette when it's close to you
  const pd=Math.hypot(P.x-I.x,P.z-I.z);
  if(pd<20){
    I.skT-=dt;
    if(I.skT<=0){I.skT=I.moving?.11:.9;const vol=.12*(1-pd/20);
      if(I.moving)beep(1400+Math.random()*1600,.025,'square',vol*.6);else if(Math.random()<.4)beep(55+Math.random()*30,.4,'sawtooth',vol*1.5,40);}
  }
  if(!S.ghost&&S.running&&pd<14&&!I.mine){
    document.getElementById('chase-vig').style.opacity=.5+Math.sin(clock.elapsedTime*9)*.25;
    S.beatT-=dt;if(S.beatT<=0){S.beatT=.35+pd*.03;beep(55,.12,'sine',.5);setTimeout(()=>beep(50,.1,'sine',.35),130);}
  }
}
// everyone the spider can catch: the guards (not the spider player), and Riley if he's not the sick one
function infPrey(){
  const I=INF,list=guards().filter(g=>!g.downed&&!g.inv&&!g.gh&&g.pid!==I.it);
  if(I.it&&I.it!=='riley'&&!I.rileyDead)list.push({pid:'riley',name:'Riley',x:I.rx,z:I.rz,riley:true});
  return list;
}
// the host checks if a player-steered spider caught anyone
function infKills(){
  const I=INF;if(I.feedT>0){I.feedT-=1/60;return;}
  for(const g of infPrey())if(Math.hypot(g.x-I.x,g.z-I.z)<1.6){infCatch(g);I.feedT=1.2;break;}
  // the spider player caught everybody: the spider wins
  if(I.it!=='riley'&&!I.won&&!infPrey().length){I.won=true;if(MODE==='host')mpBroadcast({type:'INF_SPIDERWIN'});setTimeout(infSpiderWin,1500);}
}
// Riley runs away from the spider (when he isn't the sick one)
function infRileyFlee(dt){
  const I=INF;if(I.rileyDead)return;
  if(!I.rileyRan){I.rileyRan=true;setTimeout(()=>{if(INF===I&&!I.rileyDead)toast('😱 Riley: "AAAAH! RUN!!"',2500);},300);}
  const d=Math.hypot(I.rx-I.x,I.rz-I.z);
  if(d>24&&!(I.rPath&&I.rPath.length))return; // far away: he hides and catches his breath
  // every couple of seconds, run for the room that's farthest from the spider (through the halls, like a real person)
  I.rRepath=(I.rRepath||0)-dt;
  if(I.rRepath<=0||!I.rPath||!I.rPath.length){
    I.rRepath=2;
    const spots=Object.values(ROOMS).filter(a=>Array.isArray(a)).concat(typeof YARD_SPOTS!=='undefined'?YARD_SPOTS:[]);
    let best=null,bs=-1;
    for(const s of spots){const ds=Math.hypot(s[0]-I.x,s[1]-I.z)-Math.hypot(s[0]-I.rx,s[1]-I.rz)*.5;if(ds>bs){const p=findPath(I.rx,I.rz,s[0],s[1],false);if(p){bs=ds;best=p;}}}
    if(best)I.rPath=best;
  }
  const spd=(d<11?5.4:3.8)*dt; // sprints when it's close (faster than the spider walks, a bit slower than it rushes)
  if(I.rPath&&I.rPath.length){
    const [tx,tz]=I.rPath[0],vx=tx-I.rx,vz=tz-I.rz,l=Math.hypot(vx,vz);
    if(l<=spd){I.rx=tx;I.rz=tz;I.rPath.shift();}else{I.rx+=vx/l*spd;I.rz+=vz/l*spd;}
    if(l>.01)I.ryaw=Math.atan2(-vx,-vz);
  }
}
// 🕷️ you're the spider: crawl around (WASD, SHIFT to rush) with the camera behind you
function infCtrlMove(dt){
  const I=INF;
  let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
  const rush=(keys.ShiftLeft||keys.ShiftRight)&&I.stam>0&&(f||s);
  if(rush)I.stam=Math.max(0,I.stam-dt/3);else I.stam=Math.min(1,I.stam+dt/6);
  const frozen=S.frozenUntil>performance.now()||I.feedT>0||I.t<11.2; // (still bursting out and growing: everyone gets a head start)
  I.moving=false;
  if((f||s)&&!frozen){
    const spd=(rush?6:4.3)*dt,len=Math.hypot(f,s),fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
    const vx=(fx*f+rx*s)/len*spd,vz=(fz*f+rz*s)/len*spd;
    if(free(I.x+vx,I.z))I.x+=vx;if(free(I.x,I.z+vz))I.z+=vz;
    I.moving=true;I.goal=Math.atan2(vx,vz);
  }
  P.x=I.x;P.z=I.z;
  const cp=Math.cos(P.pitch),dx=-Math.sin(P.yaw)*cp,dy=Math.sin(P.pitch),dz=-Math.cos(P.yaw)*cp;
  camera.position.set(I.x-dx*7,floorH(I.x,I.z)+4.6-dy*7,I.z-dz*7);camera.rotation.set(P.pitch-.3,P.yaw,0);
  if(MODE==='client')coopSendPos();
}
// the spider player caught everybody
function infSpiderWin(){
  if(!S.running&&!S.ghost)return;
  S.running=false;unlockMouse();ghostHud(false);
  const mine=INF&&INF.mine;
  document.getElementById('go-emoji').textContent='🕷️';
  document.getElementById('go-sub').textContent=mine?'YOU GOT EVERYONE! The spider wins! 🏆':`The spider (${infName(INF.it)}) got everyone...`;
  document.getElementById('go-screen').style.display='flex';
  if(mine)[392,523,659,784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.15,'sawtooth',.18),i*110));
}
// the host (or the solo game) moves the spider: hunt the nearest living guard, wander around when nobody can be reached
function infSpiderAI(dt){
  const I=INF;
  if(I.feedT>0){I.feedT-=dt;I.moving=false;return;}
  if(S.frozenUntil>performance.now()){I.moving=false;return;} // 🧊 frozen by the owner
  const prey=infPrey();
  let tg=null,bd=1e9;for(const g of prey){const d=Math.hypot(g.x-I.x,g.z-I.z);if(d<bd){bd=d;tg=g;}}
  I.repath-=dt;
  if(I.repath<=0){
    I.repath=.4;
    const p=tg?findPath(I.x,I.z,tg.x,tg.z,false):null;
    if(p){I.path=p;I.hunting=true;}
    else{
      I.hunting=false;
      if(!I.path.length){const spots=Object.values(ROOMS).filter(a=>Array.isArray(a)),s=spots[(Math.random()*spots.length)|0];if(s)I.path=findPath(I.x,I.z,s[0],s[1],false)||[];}
    }
  }
  const spd=I.hunting?(kidMode?2.6:3.7+S.night*.18):2.2;
  I.moving=false;
  if(I.path.length){
    const [tx,tz]=I.path[0],dx=tx-I.x,dz=tz-I.z,d=Math.hypot(dx,dz),mv=spd*dt;
    if(!passable(cellOf(tx),cellOf(tz))&&!(cellOf(tx)===cellOf(I.x)&&cellOf(tz)===cellOf(I.z))){I.path=[];I.repath=0;} // a door shut in its face
    else{if(d<=mv){I.x=tx;I.z=tz;I.path.shift();}else{I.x+=dx/d*mv;I.z+=dz/d*mv;}I.moving=true;if(d>.01)I.goal=Math.atan2(dx,dz);}
  }
  for(const g of prey)if(Math.hypot(g.x-I.x,g.z-I.z)<1.6){infCatch(g);I.feedT=2.2;I.path=[];break;}
}
function infCatch(g){
  if(g.riley){INF.rileyDead=true;scream();if(MODE==='host')coopToastAll('🕷️ The spider got Riley!');else toast('🕷️ The spider got Riley!',3000);return;}
  if(g.local){infDie();if(MODE==='host')coopToastAll(`👻 ${MY_NAME||'The host'} got eaten by the spider and became a ghost!`,'host');return;}
  if(g.bot){delete coopGuardsMap[g.pid];coopToastAll(`🕷️ The spider ate ${g.name}!`);return;}
  g.gh=1;coopSend(g.pid,{type:'INF_KILL'});
  coopToastAll(`👻 ${g.name} got eaten by the spider and became a ghost!`,g.pid);
}
// you got caught: you're a ghost now. Float through the walls and enjoy the chaos until 6 AM.
function infDie(){
  if(S.ghost||!S.running)return;
  if(S.gm==='soul'){soulDie();return;} // Soul mode: no loud noises
  S.ghost=true;S.downed=false;P.flash=false;S.mounted=false;
  if(S.camUp)closeCams(false);
  scream();hitFlashT=.8;gpRumble(600,1,1);
  renderer.domElement.style.filter='grayscale(.7) brightness(1.3) contrast(.85) sepia(.2) hue-rotate(170deg)';
  const m=document.getElementById('ghost-msg');m.style.opacity='1';m.style.display='flex';
  setTimeout(()=>{m.style.opacity='0';setTimeout(()=>{m.style.display='none';},1500);},4500);
  setTimeout(()=>ghostHud(true),1200);
  [659,622,587,554,523].forEach((f,i)=>setTimeout(()=>beep(f,.35,'sine',.15),600+i*260)); // spooky "woooo"
  if(MODE==='client')coopSendPos();
}
function ghostMove(dt){
  let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
  if(f||s){
    const len=Math.hypot(f,s),spd=(keys.ShiftLeft||keys.ShiftRight?7:4.2)*dt,fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
    P.x+=(fx*f+rx*s)/len*spd;P.z+=(fz*f+rz*s)/len*spd;
    if(S.gm==='soul'){const dx=P.x-SKY.x,dz=P.z-SKY.z,d=Math.hypot(dx,dz),R=SKY.r+12;if(d>R){P.x=SKY.x+dx/d*R;P.z=SKY.z+dz/d*R;}}
    else{P.x=Math.max(1,Math.min(GW*C-1,P.x));P.z=Math.max(1,Math.min(GH*C-1,P.z));} // ghosts float right through the walls
  }
  P.ey+=((S.gm==='soul'?SKY.y+2.6:2.1)+Math.sin(performance.now()/600)*.15-P.ey)*Math.min(1,dt*4);
  camera.position.set(P.x,P.ey,P.z);camera.rotation.set(P.pitch,P.yaw,0);
}

// ═══ ❓ ? MODE (solo only) ═══
// Nothing hunts you. You just wander around while the whole screen is in inverted colors
// and the animatronics stand still, watch you, and keep changing color.
let QM=null;
function qmStart(){
  QM={mats:[],t:0};
  for(const ch of Object.values(chars)){
    if(ch.special){ch.model.visible=false;continue;}
    ch.model.visible=true;ch.mode='idle';ch.path=[];
    ch.model.traverse(o=>{
      if(!o.isMesh||!o.material||Array.isArray(o.material))return;
      const orig=o.material,c=orig.clone();o.material=c;
      QM.mats.push({o,orig,c,h:Math.random()});
    });
  }
  renderer.domElement.style.filter='invert(1)';
  setTimeout(()=>toast('❓ ? MODE. Just wander around... something feels a little wrong.',4500),800);
}
function qmTick(dt){
  QM.t+=dt;
  if(Math.floor(QM.t*12)!==Math.floor((QM.t-dt)*12))
    for(const m of QM.mats)if(m.c.color)m.c.color.setHSL((m.h+QM.t*.12)%1,.8,.5);
  for(const ch of Object.values(chars))if(ch.model.visible)ch.goalHead=Math.atan2(P.x-ch.x,P.z-ch.z); // they all turn to watch you
}
function qmEnd(){
  if(!QM)return;
  for(const m of QM.mats){m.o.material=m.orig;m.c.dispose();}
  QM=null;if(renderer)renderer.domElement.style.filter='';
}

// ═══ 🎩 BACK IN THE HAT ═══
// Keevy can't live without Little Keevy. Find him somewhere in the pizzeria within 10 minutes.
// Run out of time and Keevy just asks "Why?"... and you lose. No jumpscare.
let HAT=null;const HAT_TIME=600;
function hatHud(on){
  let h=document.getElementById('hat-hud');
  if(!h){h=document.createElement('div');h.id='hat-hud';h.style.cssText='position:fixed;top:54px;left:50%;transform:translateX(-50%);z-index:902;padding:6px 14px;border-radius:10px;border:2px solid #cc88ff;background:rgba(30,10,40,.75);color:#f0dcff;font:bold 15px "Courier New",monospace;letter-spacing:2px;display:none';document.body.appendChild(h);}
  h.style.display=on?'block':'none';return h;
}
function hatStart(){
  HAT={x:0,z:0,left:HAT_TIME,state:0,placed:false,gigT:4,heard:false,lk:null,keevy:null};
  if(worldBrain()){ // pick a hiding spot far from the office that you can actually walk to
    for(let i=0;i<300&&!HAT.placed;i++){
      const c=(Math.random()*GW)|0,r=(Math.random()*GH)|0;if(grid[r][c]!==0)continue;
      const x=cc(c),z=cc(r);if(inOffice(x,z)||Math.hypot(x-25,z-35)<28)continue;
      if(!findPath(25,35,x,z,false))continue;
      HAT.x=x+(Math.random()-.5)*.6;HAT.z=z+(Math.random()-.5)*.6;HAT.placed=true;
    }
    if(!HAT.placed){HAT.x=25;HAT.z=6;HAT.placed=true;}
  }
  const lk=buildAnimatronic('littlekeevy');lk.visible=HAT.placed;lk.position.set(HAT.x,floorH(HAT.x,HAT.z),HAT.z);scene.add(lk);HAT.lk=lk;
  const k=buildAnimatronic('keevy');k.position.set(INF_VX,floorH(INF_VX,INF_VZ),INF_VZ);scene.add(k);HAT.keevy=k; // sad Keevy in the office
  hatHud(true);
  setTimeout(()=>{if(HAT&&HAT.state===0)modeSay('keevy','Little Keevy is gone! I can\'t live without Little Keevy! Please find him!');},1200);
}
function hatTick(dt){
  const H=HAT,brain=worldBrain(),t=clock.elapsedTime;
  if(H.state===0&&S.running&&brain){
    H.left=Math.max(0,H.left-dt);
    if(H.left<=0){hatLose(true);return;}
    for(const g of guards())if(!g.downed&&Math.hypot(g.x-H.x,g.z-H.z)<1.7){hatFound(g.name,true);break;}
  }
  if(H.lk){
    H.lk.visible=H.placed&&H.state!==1;
    H.lk.position.set(H.x,floorH(H.x,H.z)+Math.abs(Math.sin(t*3))*.12,H.z); // bouncing around, giggling
    H.lk.rotation.y=Math.atan2(P.x-H.x,P.z-H.z)+Math.sin(t*2)*.4;
  }
  if(H.keevy){H.keevy.rotation.y=Math.atan2(P.x-INF_VX,P.z-INF_VZ);if(H.keevy.userData.head)H.keevy.userData.head.rotation.x=.35;} // head hung low
  // you can hear him giggling when you get close
  const pd=Math.hypot(P.x-H.x,P.z-H.z);
  if(H.state===0&&H.placed&&pd<12&&S.running){
    H.gigT-=dt;
    if(H.gigT<=0){H.gigT=2.5+Math.random()*2;const v=.18*(1-pd/12)+.04;[1568,1760,1976,1760].forEach((f,i)=>setTimeout(()=>beep(f,.07,'triangle',v),i*90));
      if(!H.heard){H.heard=true;toast('🦉 You hear giggling nearby... "Hee hee!"',2600);}}
  }
  const m=Math.floor(H.left/60),s=Math.floor(H.left%60);
  const hud=hatHud(H.state===0&&S.running);
  hud.textContent=`🎩 FIND LITTLE KEEVY · ${m}:${String(s).padStart(2,'0')}`;
  hud.style.color=H.left<60?'#ff6666':'#f0dcff';
}
function hatFound(name,share){
  if(!HAT||HAT.state!==0)return;
  HAT.state=1;hatHud(false);
  if(share&&MODE==='host')mpBroadcast({type:'HAT_FOUND',name});
  toast(`🎉 ${String(name).slice(0,16)} found Little Keevy!`,4000);
  setTimeout(()=>modeSay('lk','Yay! Back in the hat!'),300);
  [523,659,784,1047,1319].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.25),i*90));
  if(worldBrain())setTimeout(()=>{if(S.running)win();},2600);
}
function hatLose(share){
  if(!HAT||HAT.state!==0)return;
  HAT.state=2;hatHud(false);
  if(share&&MODE==='host')mpBroadcast({type:'HAT_LOSE'});
  S.running=false;if(S.camUp)closeCams(false);stopDrone();unlockMouse();
  // Keevy comes right up to you, very sad
  const k=HAT.keevy;
  if(k){const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw);k.position.set(P.x+fx*2.4,floorH(P.x,P.z),P.z+fz*2.4);k.rotation.y=Math.atan2(P.x-k.position.x,P.z-k.position.z);}
  P.pitch=0;camera.rotation.set(0,P.yaw,0);
  setTimeout(()=>modeSay('keevy','Why...?',.1,.6),500);
  setTimeout(()=>{
    document.getElementById('go-emoji').textContent='🎩';
    document.getElementById('go-sub').textContent='Time\'s up. Keevy couldn\'t live without Little Keevy... You didn\'t find him in time.';
    document.getElementById('go-screen').style.display='flex';
  },3500);
}
function hatEnd(){
  if(!HAT)return;
  if(scene){if(HAT.lk)scene.remove(HAT.lk);if(HAT.keevy)scene.remove(HAT.keevy);}
  HAT=null;hatHud(false);
}

// ═══ 👻 SOUL MODE ═══
// Everyone is up in the clouds. A little while in, one person quietly turns into a ghost with an axe and tries to get everyone.
// On a server that's a random player (if there are at least 2 people); otherwise it's Riley, a guard who came along.
// No loud noises and no jumpscares: get caught and you quietly float away as a soul.
let SOUL=null;const SOULW={pillars:null};
const SOUL_TURN=10; // seconds before someone turns
function soulPillars(){
  if(SOULW.pillars)return SOULW.pillars;
  const cloud=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xc0d0f0,emissiveIntensity:.4,roughness:1});
  const list=[[14,6,3.2],[-12,10,3.6],[4,-15,3],[-18,-8,3.4],[22,-14,3],[-4,22,3.5],[28,12,3],[-26,16,3.2],[10,28,3],[-14,-26,3.3],[30,-2,2.8],[0,0,2.4]];
  SOULW.pillars=list.map(([dx,dz,r])=>{
    const g=new THREE.Group();g.position.set(SKY.x+dx,SKY.y,SKY.z+dz);
    for(let i=0;i<4;i++){const s=mesh(G.sph(r*(1-i*.17),14),cloud,(i%2-.5)*r*.3,r*.55+i*r*.62,(i%3-1)*r*.2,g);s.scale.y=.8;}
    scene.add(g);return {x:SKY.x+dx,z:SKY.z+dz,r:r*.95,g};
  });
  return SOULW.pillars;
}
function buildAxe(){
  const g=new THREE.Group();
  mesh(G.cyl(.035,.04,1.1,8),new THREE.MeshStandardMaterial({color:0x6b4423,roughness:.8}),0,.55,0,g);
  const blade=new THREE.MeshStandardMaterial({color:0xcfd6dd,metalness:.85,roughness:.25});
  const b=mesh(G.box(.05,.3,.36),blade,0,.98,.17,g);b.rotation.x=.1;
  return g;
}
function ghostify(av){ // make an avatar pale, see-through and glowing (its own copies of the materials)
  av.traverse(o=>{if(o.isMesh&&o.material&&!Array.isArray(o.material)){const m=o.material.clone();m.transparent=true;m.opacity=.42;m.depthWrite=false;
    if(m.color)m.color.lerp(new THREE.Color(0xcfe6ff),.7);if(m.emissive){m.emissive.setHex(0x6688cc);m.emissiveIntensity=.6;}o.material=m;}});
  av.userData.soulGhost=true;
}
function soulAxe(av){if(av.userData.axe)return;const a=buildAxe();a.position.set(.33,.95,-.05);a.rotation.x=-.4;av.add(a);av.userData.axe=a;}
function soulStart(){
  buildSky();skyLook(true);soulPillars().forEach(p=>p.g.visible=true);
  SOUL={killer:null,t:0,turned:false,x:SKY.x,z:SKY.z+4,yaw:0,npc:null,fpAxe:null,cd:0,swing:0,meKiller:false,done:false,net:null};
  // spread everyone out on the clouds
  const a=Math.random()*Math.PI*2,r=6+Math.random()*10;
  P.x=SKY.x+Math.cos(a)*r;P.z=SKY.z+Math.sin(a)*r;P.yaw=Math.atan2(P.x-SKY.x,P.z-SKY.z);P.pitch=0;P.ey=SKY.y+1.6;
  if(worldBrain()){
    const people=guards().filter(g=>!g.bot);
    SOUL.killer=people.length>=2?people[(Math.random()*people.length)|0].pid:'npc';
  }
  // Riley comes along (he's the one who turns if nobody else does)
  const npc=buildGuardAvatar('soul-npc','Riley',null,0x334455,true);npc.position.set(SKY.x,SKY.y,SKY.z+4);scene.add(npc);SOUL.npc=npc;
  setTimeout(()=>toast('☁️ SOUL MODE. You\'re up in the clouds... Stay away from anyone who seems... different.',4500),800);
}
function soulMove(dt){
  let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
  const moving=f||s,run=(keys.ShiftLeft||keys.ShiftRight)&&moving&&!P.tired&&P.stam>0;
  let spd=(SOUL&&SOUL.meKiller?3.6:3.0);
  if(run){spd=5.6;P.stam-=dt/4.5;if(P.stam<=0){P.stam=0;P.tired=true;}}else{P.stam=Math.min(1,P.stam+dt/(moving?8:5));if(P.tired&&P.stam>.35)P.tired=false;}
  if(moving){
    const len=Math.hypot(f,s),fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
    P.x+=(fx*f+rx*s)/len*spd*dt;P.z+=(fz*f+rz*s)/len*spd*dt;P.bobT+=dt*spd*2.3;
  }
  // stay on the cloud, and walk around the big cloud puffs
  const dx=P.x-SKY.x,dz=P.z-SKY.z,d=Math.hypot(dx,dz),R=SKY.r-1;if(d>R){P.x=SKY.x+dx/d*R;P.z=SKY.z+dz/d*R;}
  for(const p of soulPillars()){const ex=P.x-p.x,ez=P.z-p.z,e=Math.hypot(ex,ez);if(e<p.r+.4&&e>.01){P.x=p.x+ex/e*(p.r+.4);P.z=p.z+ez/e*(p.r+.4);}}
  P.ey=SKY.y+(SOUL&&SOUL.meKiller?1.75:1.6);
  camera.position.set(P.x,P.ey+(moving?Math.sin(P.bobT)*.05:0),P.z);camera.rotation.set(P.pitch,P.yaw,0);
}
function soulTick(dt){
  const Sx=SOUL,brain=worldBrain(),t=(Sx.t+=dt);
  if(Sx.cd>0)Sx.cd-=dt;if(Sx.swing>0)Sx.swing-=dt;
  // someone quietly turns into a ghost
  if(!Sx.turned&&t>=SOUL_TURN&&Sx.killer){
    Sx.turned=true;
    beep(330,.8,'sine',.06);setTimeout(()=>beep(247,1,'sine',.05),400); // just a soft, cold little sound
    if(Sx.killer==='npc'){ghostify(Sx.npc);soulAxe(Sx.npc);toast('🥶 It suddenly feels cold up here... Where\'s Riley?',3500);}
    else if(Sx.killer===myPid()){
      Sx.meKiller=true;
      const ax=buildAxe();ax.position.set(.45,-.55,-.7);ax.rotation.set(-.3,0,-.25);camera.add(ax);Sx.fpAxe=ax;
      renderer.domElement.style.filter='saturate(.35) brightness(1.15) hue-rotate(160deg)';
      toast('👻 You quietly turned into a ghost... You have an axe. Get everyone before 6 AM!',5000);
    } else toast('🥶 It suddenly feels cold up here...',3000);
  }
  // Riley: a normal guard who wanders around, until he turns and hunts
  const npcKiller=Sx.killer==='npc';
  if(brain&&Sx.npc){
    let tx=SKY.x+Math.cos(t*.3)*8,tz=SKY.z+Math.sin(t*.3)*8,spd=1.4;
    if(npcKiller&&Sx.turned&&S.running){
      const prey=guards().filter(g=>!g.gh&&!g.downed&&!g.inv&&Math.hypot(g.x-SKY.x,g.z-SKY.z)<SKY.r+15);
      let best=null,bd=1e9;for(const g of prey){const d=Math.hypot(g.x-Sx.x,g.z-Sx.z);if(d<bd){bd=d;best=g;}}
      if(best){tx=best.x;tz=best.z;spd=3.4+S.night*.12;}
    }
    const dx=tx-Sx.x,dz=tz-Sx.z,d=Math.hypot(dx,dz);
    if(d>.3){Sx.x+=dx/d*Math.min(d,spd*dt);Sx.z+=dz/d*Math.min(d,spd*dt);Sx.yaw=Math.atan2(dx,dz);}
    for(const p of soulPillars()){const ex=Sx.x-p.x,ez=Sx.z-p.z,e=Math.hypot(ex,ez);if(e<p.r+.4&&e>.01){Sx.x=p.x+ex/e*(p.r+.4);Sx.z=p.z+ez/e*(p.r+.4);}}
  } else if(Sx.net){const k=Math.min(1,dt*10);Sx.x+=(Sx.net[1]-Sx.x)*k;Sx.z+=(Sx.net[2]-Sx.z)*k;Sx.yaw=Sx.net[3];}
  if(Sx.npc){
    const gh=npcKiller&&Sx.turned;
    Sx.npc.position.set(Sx.x,SKY.y+(gh?.15+Math.sin(t*2)*.12:0),Sx.z);Sx.npc.rotation.y=Sx.yaw+Math.PI; // (avatars face -z)
    if(Sx.npc.userData.axe)Sx.npc.userData.axe.rotation.x=-.4-Math.max(0,Math.sin(t*6))*(gh?.9:0);
  }
  // the host checks if the ghost caught anyone
  if(brain&&Sx.turned&&S.running&&Sx.cd<=0){
    let kx,kz;
    if(npcKiller){kx=Sx.x;kz=Sx.z;}else{const kg=guards().find(g=>g.pid===Sx.killer);if(kg&&!kg.gh){kx=kg.x;kz=kg.z;}}
    if(kx!=null)for(const g of guards()){
      if(g.pid===Sx.killer||g.gh||g.downed||g.inv)continue;
      if(Math.hypot(g.x-kx,g.z-kz)<1.4){Sx.cd=1.2;soulCatch(g);break;}
    }
    // everybody got caught: the ghost wins
    const left=guards().filter(g=>g.pid!==Sx.killer&&!g.gh&&!g.bot);
    if(!left.length&&!Sx.done&&t>SOUL_TURN+1){Sx.done=true;if(MODE==='host')mpBroadcast({type:'SOUL_DONE'});setTimeout(soulDone,1500);}
  }
  if(Sx.fpAxe)Sx.fpAxe.rotation.x=-.3-(Sx.swing>0?Math.sin(Sx.swing/.35*Math.PI)*1.2:0);
}
function soulSwing(){if(!SOUL||!SOUL.meKiller||SOUL.swing>0)return;SOUL.swing=.35;beep(200,.08,'triangle',.06);}
function soulCatch(g){
  if(g.local){soulDie();return;}
  if(g.bot){delete coopGuardsMap[g.pid];return;}
  g.gh=1;coopSend(g.pid,{type:'INF_KILL'});
  if(SOUL.killer==='host')toast(`🪓 You got ${g.name}!`,2000);
  else if(SOUL.killer!=='npc')coopSend(SOUL.killer,{type:'COOP_TOAST',msg:`🪓 You got ${g.name}!`});
}
// caught: no scream, no jumpscare. The screen fades white and you float away as a soul.
function soulDie(){
  if(S.ghost||!S.running)return;
  S.ghost=true;P.flash=false;if(S.camUp)closeCams(false);
  [392,330,262].forEach((f,i)=>setTimeout(()=>beep(f,.5,'sine',.05),i*350));
  const m=document.getElementById('ghost-msg');
  m.querySelector('b').textContent='THE GHOST GOT YOU';m.querySelector('span').textContent='YOU\'RE A SOUL NOW';
  m.style.opacity='1';m.style.display='flex';setTimeout(()=>{m.style.opacity='0';setTimeout(()=>{m.style.display='none';m.querySelector('b').textContent='YOU BECAME A GHOST';m.querySelector('span').textContent='ENJOY THE CHAOS';},1500);},4000);
  renderer.domElement.style.filter='grayscale(.6) brightness(1.35) contrast(.8)';
  setTimeout(()=>ghostHud(true),1500);
  if(MODE==='client')coopSendPos();
  if(MODE==='solo')setTimeout(()=>{if(SOUL&&!SOUL.done){SOUL.done=true;soulDone();}},4500);
}
function soulDone(){
  if(!S.running&&!S.ghost)return;
  S.running=false;unlockMouse();ghostHud(false);
  const killer=SOUL&&SOUL.meKiller;
  document.getElementById('go-emoji').textContent=killer?'🪓':'👻';
  document.getElementById('go-sub').textContent=killer?'You got everyone! The ghost wins.':'The ghost with the axe got everyone...';
  document.getElementById('go-screen').style.display='flex';
}
function soulEnd(){
  if(!SOUL)return;
  if(SOUL.npc&&scene)scene.remove(SOUL.npc);
  if(SOUL.fpAxe)camera.remove(SOUL.fpAxe);
  if(SOULW.pillars)SOULW.pillars.forEach(p=>p.g.visible=false);
  SOUL=null;skyLook(false);if(renderer)renderer.domElement.style.filter='';
}

// ═══ 🚁 BATTLE MODE ═══
// Everyone flies a helicopter up in the sky: hold W to fly where you look. Shoot the other pilots (and the CPU pilot)
// with E, the big red button. Get shot down and you respawn after a few seconds. No animatronics. Up to 20 players.
// The host runs the CPU pilot; each player aims their own shots.
let BT=null;
const BT_KINDS=['keevy','cado','lily','poopy','golden','robot','leetrap'],BT_HP=100,BT_DMG=10;
function buildHeli(col){
  const g=new THREE.Group();
  const body=new THREE.MeshStandardMaterial({color:col,metalness:.4,roughness:.4});
  const dark=new THREE.MeshStandardMaterial({color:0x222226,metalness:.6,roughness:.4});
  const glass=new THREE.MeshStandardMaterial({color:0x66bbff,metalness:.2,roughness:.1,transparent:true,opacity:.6,emissive:0x113355,emissiveIntensity:.6});
  mesh(G.sph(1,16),body,0,0,0,g).scale.set(1,.9,1.6);                      // cabin
  mesh(G.sph(.8,14),glass,0,.15,-.95,g).scale.set(.95,.8,.9);               // windshield (the nose points to -z)
  const tail=mesh(G.cyl(.16,.32,3.2,10),body,0,.2,2.5,g);tail.rotation.x=Math.PI/2;
  mesh(G.box(.08,.9,.6),body,0,.6,4,g);
  const trotor=new THREE.Group();trotor.position.set(.13,.6,4);g.add(trotor);mesh(G.box(.03,1.2,.12),dark,0,0,0,trotor);
  mesh(G.cyl(.08,.08,.5,8),dark,0,1.05,0,g);
  const rotor=new THREE.Group();rotor.position.y=1.32;g.add(rotor);
  [0,Math.PI/2].forEach(a=>{const b=mesh(G.box(7,.04,.28),dark,0,0,0,rotor);b.rotation.y=a;});
  [-1,1].forEach(s=>{mesh(G.box(.08,.08,2.6),dark,s*.75,-1.05,0,g);mesh(G.box(.06,.4,.06),dark,s*.68,-.85,.6,g);mesh(G.box(.06,.4,.06),dark,s*.68,-.85,-.6,g);});
  mesh(G.cyl(.07,.07,1,8),dark,0,-.55,-1.35,g).rotation.x=Math.PI/2;        // the gun
  g.userData={rotor,trotor};
  return g;
}
function btColor(name){let h=0;for(const ch of String(name||'?'))h=(h*31+ch.charCodeAt(0))>>>0;return new THREE.Color().setHSL((h%360)/360,.75,.5).getHex();}
function btHud(on){
  let h=document.getElementById('bt-hud');
  if(!h){
    h=document.createElement('div');h.id='bt-hud';
    h.style.cssText='position:fixed;left:0;right:0;bottom:16px;z-index:903;display:none;flex-direction:column;align-items:center;gap:8px;pointer-events:none;font:bold 13px "Courier New",monospace;color:#fff;text-shadow:0 0 4px #000';
    h.innerHTML='<div id="bt-stats">❤️ 100 · 💥 0 KILLS</div><div style="width:min(260px,60vw);height:12px;border:2px solid #fff;border-radius:6px;overflow:hidden;background:#300"><div id="bt-hp" style="height:100%;width:100%;background:linear-gradient(#5f5,#1a1)"></div></div>'+
      '<button id="bt-fire" style="pointer-events:auto;width:96px;height:96px;border-radius:50%;border:5px solid #600;background:radial-gradient(circle at 35% 30%,#ff7a7a,#e00 45%,#900);color:#fff;font:bold 15px \'Courier New\',monospace;letter-spacing:1px;box-shadow:0 6px 0 #500,0 0 20px rgba(255,0,0,.6);cursor:pointer">FIRE</button>'+
      '<div style="font-size:11px;opacity:.85">HOLD W = fly where you look · MOUSE = look up/down/around · E = SHOOT (the red button)</div>';
    document.body.appendChild(h);
    const fire=h.querySelector('#bt-fire');
    const dn=e=>{e.preventDefault();e.stopPropagation();if(BT)BT.firing=true;fire.style.transform='translateY(4px)';fire.style.boxShadow='0 2px 0 #500,0 0 26px rgba(255,0,0,.9)';};
    const up=e=>{if(BT)BT.firing=false;fire.style.transform='';fire.style.boxShadow='0 6px 0 #500,0 0 20px rgba(255,0,0,.6)';};
    fire.addEventListener('mousedown',dn);fire.addEventListener('touchstart',dn,{passive:false});
    ['mouseup','mouseleave','touchend','touchcancel'].forEach(ev=>fire.addEventListener(ev,up));
    // E presses the red button
    addEventListener('keydown',e=>{if(BT&&e.code==='KeyE'){BT.firing=true;fire.style.transform='translateY(4px)';fire.style.boxShadow='0 2px 0 #500,0 0 26px rgba(255,0,0,.9)';}});
    addEventListener('keyup',e=>{if(BT&&e.code==='KeyE')up();});
  }
  h.style.display=on?'flex':'none';return h;
}
// in Battle mode the clouds are a softer grey-blue instead of glowing white (easier on the eyes while you aim)
function btCloudDim(on){const c=SKYW.cloud;if(!c)return;c.color.setHex(on?0x9aa6b8:0xffffff);c.emissive.setHex(on?0x4a5568:0xb8c8e8);c.emissiveIntensity=on?.12:.35;}
function btStart(){
  buildSky();skyLook(true);btCloudDim(true);
  BT={hp:BT_HP,hy:SKY.y+14,dead:false,respawnT:0,kills:0,fireCD:0,firing:false,tilt:0,roll:0,spin:0,
    enemies:{},nextId:1,spawnT:1.5,orbs:[],tracers:[],helis:{},tpl:{},cl:{},corbs:[],lastBy:null};
  BT.me=buildHeli(btColor(MY_NAME||tsGetName()));scene.add(BT.me);
  btRespawnPos();
  btHud(true);btUI();
  const cr=document.getElementById('crosshair');if(cr)cr.style.display='';
  setTimeout(()=>toast('🚁 BATTLE MODE! Hold W to fly where you look. Press E (the big red button) to shoot the other pilots!',5000),700);
}
function btRespawnPos(){const a=Math.random()*Math.PI*2,r=10+Math.random()*25;P.x=SKY.x+Math.cos(a)*r;P.z=SKY.z+Math.sin(a)*r;P.yaw=Math.atan2(P.x-SKY.x,P.z-SKY.z);P.pitch=-.1;BT.hy=SKY.y+12+Math.random()*8;}
function btUI(){
  const s=document.getElementById('bt-stats'),h=document.getElementById('bt-hp');if(!s||!BT)return;
  s.textContent=BT.dead?`💥 SHOT DOWN! Back in ${Math.ceil(BT.respawnT)}...`:`❤️ ${Math.ceil(BT.hp)} · 💥 ${BT.kills} KILLS`;
  h.style.width=Math.max(0,BT.hp)+'%';
}
function btMove(dt){
  const B=BT;
  let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
  if(B.dead){
    B.respawnT-=dt;B.spin+=dt*7;B.hy=Math.max(SKY.y+.6,B.hy-dt*7);
    if(B.respawnT<=0){B.dead=false;B.hp=BT_HP;B.spin=0;btRespawnPos();toast('🚁 Back in the air!',1500);}
  } else {
    // hold W to fly wherever you're looking: look up to climb, look down to dive (S = back up, A/D = slide sideways)
    if(f||s){
      const len=Math.hypot(f,s),cp=Math.cos(P.pitch),fx=-Math.sin(P.yaw)*cp,fz=-Math.cos(P.yaw)*cp,fy=Math.sin(P.pitch),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw),sp=16*dt;
      P.x+=(fx*f+rx*s)/len*sp;P.z+=(fz*f+rz*s)/len*sp;B.hy+=fy*f/len*sp;
    }
    B.hy=Math.max(SKY.y+3,Math.min(SKY.y+45,B.hy));
    const dx=P.x-SKY.x,dz=P.z-SKY.z,d=Math.hypot(dx,dz),R=SKY.r+35;if(d>R){P.x=SKY.x+dx/d*R;P.z=SKY.z+dz/d*R;}
  }
  B.tilt+=(f*.22-B.tilt)*Math.min(1,dt*4);B.roll+=(-s*.25-B.roll)*Math.min(1,dt*4);
  // your helicopter, and the camera just behind it
  const m=B.me;m.position.set(P.x,B.hy,P.z);m.rotation.set(-B.tilt,P.yaw+B.spin,B.roll,'YXZ');
  m.userData.rotor.rotation.y+=dt*30;m.userData.trotor.rotation.x+=dt*40;
  const fx=-Math.sin(P.yaw)*Math.cos(P.pitch),fy=Math.sin(P.pitch),fz=-Math.cos(P.yaw)*Math.cos(P.pitch);
  camera.position.set(P.x-fx*8,B.hy+2.6-fy*8,P.z-fz*8);camera.rotation.set(P.pitch-.08,P.yaw,0);
  P.ey=B.hy;
  // shooting
  B.fireCD-=dt;
  if(B.firing&&!B.dead&&B.fireCD<=0){B.fireCD=.13;btShoot();}
  btUI();
}
// every helicopter you could hit: [x,y,z,radius,what]
function btTargets(){
  const t=[];
  const c=BT.cpu;if(c&&!c.dead)t.push([c.x,c.y,c.z,1.9,{cpu:1}]); // the CPU pilot
  const team=MODE==='host'?Object.values(coopGuardsMap):MODE==='client'?Object.values(coopRemote):[];
  for(const g of team)if(g.hy>0)t.push([g.x,g.hy,g.z,1.7,{p:g.pid,name:g.name}]);
  return t;
}
function btShoot(){
  const o=camera.position,d=new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion);
  let best=null,bt=140;
  for(const tg of btTargets()){
    const vx=tg[0]-o.x,vy=tg[1]-o.y,vz=tg[2]-o.z,t=vx*d.x+vy*d.y+vz*d.z;if(t<9||t>bt)continue; // (skip your own helicopter right in front)
    const cx=o.x+d.x*t-tg[0],cy=o.y+d.y*t-tg[1],cz=o.z+d.z*t-tg[2];if(cx*cx+cy*cy+cz*cz<tg[3]*tg[3]){bt=t;best=tg;}
  }
  // tracer from the gun to whatever you hit
  const from=new THREE.Vector3(0,-.55,-1.9).applyMatrix4(BT.me.matrixWorld),to=o.clone().addScaledVector(d,bt);
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([from,to]),new THREE.LineBasicMaterial({color:0xffee66,transparent:true}));
  scene.add(line);BT.tracers.push({l:line,t:.08});
  beep(140+Math.random()*40,.05,'square',.1);
  if(!best)return;
  hitMarker();
  const w=best[4];
  if(w.cpu){if(worldBrain())btHitCpu(myPid());else coopToHost({type:'BT_HIT',id:-1});}
  else if(w.p){if(MODE==='host')coopSend(w.p,{type:'BT_DMG',d:BT_DMG,by:'host',name:MY_NAME||'Host'});else coopToHost({type:'BT_PHIT',target:w.p});}
}
function hitMarker(){beep(1200,.03,'square',.08);const c=document.getElementById('crosshair');if(c){c.style.color='#ff3333';clearTimeout(hitMarker.t);hitMarker.t=setTimeout(()=>c.style.color='',120);}}
// you got hit (by a player or an animatronic's fireball)
function btHurt(d,by,byName){
  if(!BT||BT.dead||!S.running)return;
  BT.hp-=d;hitFlashT=.25;BT.lastBy=by;beep(220,.08,'sawtooth',.15);
  if(BT.hp<=0){
    BT.hp=0;BT.dead=true;BT.respawnT=5;
    toast(byName?`💥 ${String(byName).slice(0,16)} shot you down! Respawning...`:'💥 You got shot down! Respawning...',3000);
    [400,300,200,120].forEach((f,i)=>setTimeout(()=>beep(f,.15,'sawtooth',.2),i*120));
    if(by&&by!=='enemy'){if(MODE==='host'){if(by!=='host')coopSend(by,{type:'BT_KILL',name:MY_NAME||'Host'});}else coopToHost({type:'BT_DOWN',by});}
  }
}
function btGotKill(name){if(!BT)return;BT.kills++;toast(`💥 You shot down ${String(name).slice(0,16)}! (${BT.kills} kills)`,2200);[784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.1,'triangle',.2),i*80));}
// 🤖 the CPU pilot: another helicopter that hunts the players (run by the host / the solo game)
const BT_CPU_NAME='CPU Ace';
function btCpuSpawn(){const a=Math.random()*Math.PI*2;return {x:SKY.x+Math.cos(a)*35,y:SKY.y+18,z:SKY.z+Math.sin(a)*35,yaw:0,hp:BT_HP,dead:false,respawnT:0,fireCD:1.5,orbit:Math.random()<.5?1:-1,m:BT.cpu?BT.cpu.m:null};}
function btHitCpu(by){
  const c=BT.cpu;if(!c||c.dead)return;
  c.hp-=BT_DMG;
  if(c.hp<=0){c.dead=true;c.respawnT=6;if(by==='host'||by===myPid())btGotKill(BT_CPU_NAME);else coopSend(by,{type:'BT_KILL',name:BT_CPU_NAME});}
}
function btTracer(from,to){
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([from,to]),new THREE.LineBasicMaterial({color:0xff5533,transparent:true}));
  scene.add(line);BT.tracers.push({l:line,t:.08});
}
function btTick(dt){
  const B=BT,brain=worldBrain(),t=clock.elapsedTime;
  for(let i=B.tracers.length-1;i>=0;i--){const tr=B.tracers[i];tr.t-=dt;tr.l.material.opacity=Math.max(0,tr.t/.08);if(tr.t<=0){scene.remove(tr.l);tr.l.geometry.dispose();B.tracers.splice(i,1);}}
  if(!B.cpu){B.cpu=btCpuSpawn();B.cpu.m=buildHeli(0x222222);scene.add(B.cpu.m);}
  const c=B.cpu;
  if(brain&&S.running){
    const helis=[];
    if(!B.dead)helis.push({pid:myPid(),local:true,x:P.x,y:B.hy,z:P.z,name:MY_NAME||'You'});
    if(MODE==='host')for(const g of Object.values(coopGuardsMap))if(g.hy>0)helis.push({pid:g.pid,x:g.x,y:g.hy,z:g.z});
    if(c.dead){
      c.respawnT-=dt;c.y=Math.max(SKY.y+.6,c.y-dt*7);c.yaw+=dt*7;
      if(c.respawnT<=0){Object.assign(c,btCpuSpawn(),{m:c.m});}
    } else {
      let tg=null,bd=1e9;for(const h of helis){const d=Math.hypot(h.x-c.x,h.y-c.y,h.z-c.z);if(d<bd){bd=d;tg=h;}}
      if(tg){
        // circle around its target at about 16 m, matching its height, and shoot when it's lined up
        const dx=tg.x-c.x,dz=tg.z-c.z,d=Math.hypot(dx,dz)||1,want=16;
        const toward=(d-want)/d,side=c.orbit*.8;
        let mx=dx*toward*.12+(-dz/d)*side*7,mz=dz*toward*.12+(dx/d)*side*7;const ml=Math.hypot(mx,mz),sp=11;
        if(ml>sp){mx=mx/ml*sp;mz=mz/ml*sp;}
        c.x+=mx*dt;c.z+=mz*dt;c.y+=Math.max(-6,Math.min(6,(tg.y+1-c.y)*1.5))*dt;
        const cx=c.x-SKY.x,cz=c.z-SKY.z,cd=Math.hypot(cx,cz),R=SKY.r+35;if(cd>R){c.x=SKY.x+cx/cd*R;c.z=SKY.z+cz/cd*R;c.orbit*=-1;}
        c.yaw=Math.atan2(-dx,-dz); // nose (-z) points at the target
        c.fireCD-=dt;
        if(c.fireCD<=0&&bd<55){
          c.fireCD=.45;
          const hit=Math.random()<Math.max(.15,.55-bd/120); // the farther away, the more it misses
          const from=new THREE.Vector3(c.x,c.y-.4,c.z),to=new THREE.Vector3(tg.x+(hit?0:(Math.random()-.5)*6),tg.y+(hit?0:(Math.random()-.5)*4),tg.z+(hit?0:(Math.random()-.5)*6));
          btTracer(from,to);if(Math.hypot(P.x-c.x,P.z-c.z)<60)beep(110+Math.random()*30,.05,'square',.06);
          if(hit){if(tg.local)btHurt(8,'cpu',BT_CPU_NAME);else coopSend(tg.pid,{type:'BT_DMG',d:8,by:'cpu',name:BT_CPU_NAME});}
        }
      } else {c.yaw+=dt*.4;c.x+=-Math.sin(c.yaw)*6*dt;c.z+=-Math.cos(c.yaw)*6*dt;}
    }
  } else if(B.net&&Array.isArray(B.net.c)){ // a player on someone else's server: show the host's CPU pilot
    const a=B.net.c,k=Math.min(1,dt*10);c.x+=(a[0]-c.x)*k;c.y+=(a[1]-c.y)*k;c.z+=(a[2]-c.z)*k;c.yaw=a[3];c.dead=!!a[4];
    if(Array.isArray(B.net.s)&&B.net.s!==B.lastShot){B.lastShot=B.net.s;btTracer(new THREE.Vector3(c.x,c.y-.4,c.z),new THREE.Vector3(...B.net.s));}
  }
  c.m.position.set(c.x,c.y,c.z);c.m.rotation.set(0,c.yaw,0);
  c.m.userData.rotor.rotation.y+=dt*(c.dead?6:30);c.m.userData.trotor.rotation.x+=dt*40;
  // other players' helicopters
  const team=MODE==='host'?Object.values(coopGuardsMap):MODE==='client'?Object.values(coopRemote):[];
  const live={};
  for(const g of team){
    if(!(g.hy>0))continue;live[g.pid]=1;
    let h=B.helis[g.pid];if(!h){h=B.helis[g.pid]=buildHeli(btColor(g.name));scene.add(h);h.position.set(g.x,g.hy,g.z);}
    const k=Math.min(1,dt*10);h.position.x+=(g.x-h.position.x)*k;h.position.y+=(g.hy-h.position.y)*k;h.position.z+=(g.z-h.position.z)*k;
    h.rotation.y=g.yaw;h.userData.rotor.rotation.y+=dt*30;h.userData.trotor.rotation.x+=dt*40;
  }
  for(const pid in B.helis)if(!live[pid]){scene.remove(B.helis[pid]);delete B.helis[pid];}
}
// shared with everyone on the server
function btNetState(){
  if(!BT||!BT.cpu)return null;
  const c=BT.cpu;return {c:[+c.x.toFixed(2),+c.y.toFixed(2),+c.z.toFixed(2),+c.yaw.toFixed(2),c.dead?1:0]};
}
function btEnd(){
  if(!BT)return;
  if(scene){
    scene.remove(BT.me);if(BT.cpu&&BT.cpu.m)scene.remove(BT.cpu.m);
    Object.values(BT.helis).forEach(h=>scene.remove(h));BT.tracers.forEach(tr=>scene.remove(tr.l));
  }
  BT=null;btHud(false);btCloudDim(false);skyLook(false);
}

// ═══ 🐙 CRASH MODE ═══
// Pick an animatronic, climb inside it (it becomes a giant you control) and fight a giant robot octopus with 1,600 eyes
// up in the clouds. Creepy to look at, but no jumpscare: lose and the screen just fades out.
// The host runs the octopus; every player fights in their own giant.
let CR=null;const CRW={pick:null};
const CR_IDS=['eater','milmil','jumpbox','keevy','poopy','golden','littlekeevy','cado','smiler','robot','leetrap'];
const CR_OCTO_HP=400,CR_EYES=1600;
const crName=id=>((CHARS[id]||{}).name||SKY_NAMES[id]||id).toUpperCase();
function crGiant(id){
  const m=buildAnimatronic(id);m.scale.setScalar(3.4*({eater:1.4,smiler:1.6,jumpbox:1.3,littlekeevy:2.2}[id]||1));
  m.userData.crId=id;scene.add(m);return m;
}
function crPicker(on){
  let el=document.getElementById('cr-pick');
  if(!el){
    el=document.createElement('div');el.id='cr-pick';
    el.style.cssText='position:fixed;inset:0;z-index:950;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;box-sizing:border-box;background:radial-gradient(ellipse at center,rgba(20,30,50,.92),rgba(0,0,0,.96));font-family:"Courier New",monospace;overflow:auto';
    el.innerHTML='<div style="color:#7fe0ff;font-size:clamp(1.3rem,4vw,2.2rem);letter-spacing:5px;text-shadow:0 0 14px #2af;text-align:center">🐙 CRASH MODE</div>'+
      '<div style="color:#ccc;letter-spacing:2px;text-align:center;font-size:.85rem">Pick an animatronic to climb inside. Then fight the GIANT ROBOT OCTOPUS!</div>'+
      '<div id="cr-pick-row" style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;max-width:820px"></div>';
    document.body.appendChild(el);
    el.querySelector('#cr-pick-row').innerHTML=CR_IDS.map(id=>{const c=CHARS[id]||{};
      return `<button onclick="crChoose('${id}')" style="width:130px;padding:12px 6px;border-radius:12px;border:3px solid ${c.color||'#888'};background:rgba(0,0,0,.6);color:#fff;font:bold 12px 'Courier New',monospace;letter-spacing:1px;cursor:pointer"><span style="font-size:2.2rem;display:block">${c.emoji||'🤖'}</span>${crName(id)}</button>`;}).join('');
  }
  el.style.display=on?'flex':'none';
}
function crHud(on){
  let h=document.getElementById('cr-hud');
  if(!h){
    h=document.createElement('div');h.id='cr-hud';
    h.style.cssText='position:fixed;top:54px;left:50%;transform:translateX(-50%);z-index:903;width:min(560px,92vw);display:none;font:bold 13px "Courier New",monospace;color:#fff;text-shadow:0 0 4px #000';
    h.innerHTML='<div>🐙 GIANT ROBOT OCTOPUS · 1,600 EYES</div><div style="height:16px;background:#200;border:2px solid #fff;border-radius:6px;overflow:hidden;margin:2px 0 8px"><div id="cr-ohp" style="height:100%;width:100%;background:linear-gradient(#ff5544,#991100)"></div></div>'+
      '<div id="cr-me">YOU</div><div style="height:12px;background:#032;border:2px solid #fff;border-radius:6px;overflow:hidden;margin-top:2px"><div id="cr-php" style="height:100%;width:100%;background:linear-gradient(#5f5,#1a1)"></div></div>'+
      '<div style="margin-top:6px;font-size:11px;opacity:.85;text-align:center">WASD walk · mouse look · CLICK / E = PUNCH · Q = BEAM · stay out of the RED CIRCLES</div>';
    document.body.appendChild(h);
  }
  h.style.display=on?'block':'none';return h;
}
// ── the octopus ──
function buildOctopus(){
  const g=new THREE.Group();
  const metal=new THREE.MeshStandardMaterial({color:0x2c3138,metalness:.85,roughness:.35});
  const plate=new THREE.MeshStandardMaterial({color:0x3d434c,metalness:.9,roughness:.3});
  const rust=new THREE.MeshStandardMaterial({color:0x5a3a2a,metalness:.5,roughness:.7});
  const R=8;
  const head=new THREE.Group();head.position.y=12;g.add(head);
  mesh(G.sph(R,40),metal,0,0,0,head).scale.set(1,1.15,1);
  for(let i=-2;i<=2;i++){const t=mesh(new THREE.TorusGeometry(R*Math.cos(i*.28)*1.01,.14,6,48),plate,0,i*2.6,0,head);t.rotation.x=Math.PI/2;}
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2;const p=mesh(G.box(.3,R*1.6,.3),i%3?plate:rust,Math.cos(a)*R*.99,0,Math.sin(a)*R*.99,head);p.rotation.y=-a;}
  // 1,600 eyes all over its body (instanced, so it stays fast)
  const sclera=new THREE.MeshStandardMaterial({color:0xf2ede0,roughness:.35,emissive:0x221a14,emissiveIntensity:.4});
  const iris=new THREE.MeshStandardMaterial({color:0x220000,emissive:0xff1a00,emissiveIntensity:2.2,roughness:.2});
  const eyes=new THREE.InstancedMesh(G.sph(.36,10),sclera,CR_EYES),pupils=new THREE.InstancedMesh(G.sph(.17,8),iris,CR_EYES);
  const mx=new THREE.Matrix4(),q=new THREE.Quaternion(),up=new THREE.Vector3(0,0,1),eyeData=[];
  const golden=Math.PI*(3-Math.sqrt(5));
  for(let i=0;i<CR_EYES;i++){
    const y=1-(i/(CR_EYES-1))*1.7,rr=Math.sqrt(Math.max(0,1-y*y)),th=golden*i; // fibonacci sphere (skipping the very bottom)
    const n=new THREE.Vector3(Math.cos(th)*rr,y,Math.sin(th)*rr),s=.55+Math.random()*1.1;
    const pos=n.clone().multiply(new THREE.Vector3(R,R*1.15,R));
    q.setFromUnitVectors(up,n);
    mx.compose(pos,q,new THREE.Vector3(s,s,s));eyes.setMatrixAt(i,mx);
    mx.compose(pos.clone().addScaledVector(n,.25*s),q,new THREE.Vector3(s,s,s));pupils.setMatrixAt(i,mx);
    eyeData.push({pos,n,s,blink:0});
  }
  eyes.userData.noShadow=pupils.userData.noShadow=true; // (too small to see their shadows)
  head.add(eyes,pupils);
  // eight segmented metal tentacles
  const tents=[];
  for(let k=0;k<8;k++){
    const a=k/8*Math.PI*2,base=new THREE.Group();base.position.set(Math.cos(a)*R*.7,-R*.85,Math.sin(a)*R*.7);base.rotation.y=-a+Math.PI/2;head.add(base);
    const segs=[];let parent=base;
    for(let i=0;i<14;i++){
      const r0=1.15*(1-i/16),L=1.7,seg=new THREE.Group();seg.position.y=i?-L:0;parent.add(seg);
      mesh(G.cyl(r0*.85,r0,L,10),i%2?metal:plate,0,-L/2,0,seg);
      mesh(G.sph(r0*.95,10),rust,0,-L,0,seg);
      if(i%2===0)mesh(G.sph(r0*.3,6),sclera,0,-L/2,r0*.85,seg); // a few eyes on the tentacles too
      segs.push(seg);parent=seg;
    }
    tents.push({segs,ph:k*.8});
  }
  // the slamming tentacle tip and the eye beam
  const slam=new THREE.Group();mesh(G.cyl(1.2,1.6,18,12),metal,0,9,0,slam);mesh(G.cone(1.6,2.4,12),plate,0,-1.2,0,slam).rotation.x=Math.PI;slam.visible=false;g.add(slam);
  const beam=mesh(G.cyl(.35,.35,1,10),new THREE.MeshBasicMaterial({color:0xff2200,transparent:true,opacity:.85}),0,0,0,g);beam.visible=false;
  g.userData={head,eyes,pupils,eyeData,tents,slam,beam};
  return g;
}
function crStart(){
  buildSky();skyLook(true);
  CR={id:null,hp:100,ko:false,x:SKY.x,z:SKY.z+32,punchCD:0,beamCD:0,punchT:0,beamT:0,me:null,
    o:{hp:CR_OCTO_HP,x:SKY.x,z:SKY.z-6,yaw:0,atkT:4,slams:[],laser:null,dead:false,deadT:0},oct:null,giants:{},rings:[],won:false,lost:false,net:null};
  CR.oct=buildOctopus();CR.oct.position.set(CR.o.x,SKY.y,CR.o.z);scene.add(CR.oct);
  P.x=CR.x+(Math.random()-.5)*16;P.z=CR.z;P.yaw=0;P.pitch=-.15;
  unlockMouse();crPicker(true);
  if(!CRW.keys){CRW.keys=true;addEventListener('keydown',e=>{if(CR&&e.code==='KeyQ'&&!e.repeat)crBeam();});}
}
function crChoose(id){
  if(!CR)return;
  CR.id=id;crPicker(false);
  if(CR.me)scene.remove(CR.me);CR.me=crGiant(id);
  crHud(false); // (makes sure the health bars exist; they show up after the cutscene)
  document.getElementById('cr-me').textContent='🤖 '+crName(id)+' (you)';
  // the cutscene: you run up, jump into its body, then it claps its hands and punches
  P.yaw=Math.atan2(-(CR.o.x-P.x),-(CR.o.z-P.z)); // face the octopus
  CR.me.position.set(P.x,SKY.y,P.z);CR.me.rotation.set(0,P.yaw+Math.PI,0);CR.me.updateMatrixWorld(true);
  const h=new THREE.Box3().setFromObject(CR.me).max.y-SKY.y;
  const cos=wornCostume();
  const guard=buildGuardAvatar('cr-guard',MY_NAME||tsGetName(),cos==='default'?null:cos,0x334466,true);scene.add(guard);
  CR.intro={t:0,h,guard,inside:false,claps:0,boom:false};
  beep(392,.15,'square',.2);setTimeout(()=>beep(523,.2,'square',.2),120);
}
function crFlash(color,ms){
  let f=document.getElementById('cr-flash');
  if(!f){f=document.createElement('div');f.id='cr-flash';f.style.cssText='position:fixed;inset:0;z-index:940;pointer-events:none;opacity:0;transition:opacity .35s';document.body.appendChild(f);}
  f.style.background=color;f.style.transition='none';f.style.opacity='.85';void f.offsetWidth;f.style.transition=`opacity ${ms||400}ms`;f.style.opacity='0';
}
function crFightBanner(){
  const b=document.createElement('div');
  b.style.cssText='position:fixed;left:50%;top:42%;transform:translate(-50%,-50%) scale(.4);z-index:941;pointer-events:none;font:900 clamp(3rem,12vw,7rem) "Courier New",monospace;color:#ffdd33;letter-spacing:10px;text-shadow:0 0 30px #ff6600,0 0 6px #000,4px 4px 0 #a30;transition:transform .35s cubic-bezier(.2,2,.4,1),opacity .6s';
  b.textContent='FIGHT!';document.body.appendChild(b);
  requestAnimationFrame(()=>{b.style.transform='translate(-50%,-50%) scale(1)';});
  setTimeout(()=>{b.style.opacity='0';},1100);setTimeout(()=>b.remove(),1800);
}
function crIntroTick(dt){
  const I=CR.intro,t=(I.t+=dt),m=CR.me,u=m.userData,yaw=P.yaw+Math.PI;
  const gx=P.x,gz=P.z,fx=Math.sin(yaw),fz=Math.cos(yaw),sx=Math.cos(yaw),sz=-Math.sin(yaw),chest=I.h*.55;
  m.position.set(gx,SKY.y,gz);m.rotation.set(0,yaw,0);
  animModel(m,dt,false,6,false);
  const av=I.guard;
  if(t<1.3){ // you run up to it
    const k=t/1.3,d=10-k*5.5;av.position.set(gx+fx*d,SKY.y+Math.abs(Math.sin(t*11))*.12,gz+fz*d);av.rotation.y=yaw;
  } else if(t<2.3){ // ...and jump right into its body
    const k=Math.min(1,(t-1.3)/1),d=4.5*(1-k)+.4*k;
    av.position.set(gx+fx*d,SKY.y+chest*k+Math.sin(k*Math.PI)*3,gz+fz*d);av.rotation.set(-k*.8,yaw,0);
    av.scale.setScalar(k<.75?1:Math.max(.01,1-(k-.75)/.25));
    if(k>=1&&!I.inside){
      I.inside=true;av.visible=false;crFlash('#ffffff',500);
      [180,120,90].forEach((f,i)=>setTimeout(()=>beep(f,.12,'square',.25),i*70));
      if(u.eyeMat){u.eyeMat.emissiveIntensity=5;setTimeout(()=>{if(u.eyeMat)u.eyeMat.emissiveIntensity=2.5;},700);} // its eyes light up: you're in!
      toast(`🤖 You're inside ${crName(CR.id)}!`,1800);
    }
  } else if(t<3.7){ // it claps its hands twice
    const c=(Math.sin((t-2.3)*Math.PI*2*1.4-Math.PI/2)+1)/2;
    if(u.armL)u.armL.rotation.set(-1.45,0,.12+(1-c)*.6);
    if(u.armR)u.armR.rotation.set(-1.45,0,-(.12+(1-c)*.6));
    const n=Math.floor((t-2.3)*1.4+.5);if(n>I.claps&&I.claps<2){I.claps=n;beep(2200,.04,'square',.3);beep(900,.06,'square',.25);beep(300,.05,'sawtooth',.2);}
  } else if(t<4.6){ // ...and throws a big punch
    const k=Math.min(1,(t-3.7)/.25);
    if(u.armL)u.armL.rotation.set(-.4,0,.15);
    if(u.armR)u.armR.rotation.set(-1.75*k,0,-.05);
    m.position.set(gx+fx*k*1.2,SKY.y,gz+fz*k*1.2);
    if(k>=1&&!I.boom){I.boom=true;beep(70,.35,'sawtooth',.35);beep(140,.2,'square',.25);gpRumble(400,1,1);crFlash('#ffcc66',300);}
  } else { // FIGHT!
    scene.remove(av);CR.intro=null;crHud(true);crFightBanner();lockMouse();
    [523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.12,'square',.2),i*80));
    toast('Go fight the octopus! (Click / E = punch, Q = beam)',3500);
    return;
  }
  // the movie camera: a slow swing around the front of your giant
  const swing=t<2.3?.9-t*.25:t<3.7?.25:0,dist=t<2.3?18:14;
  const cx=gx+fx*dist*Math.cos(swing)+sx*dist*Math.sin(swing),cz=gz+fz*dist*Math.cos(swing)+sz*dist*Math.sin(swing);
  const shake=I.boom&&t<4.2?(Math.random()-.5)*.6:0;
  camera.position.set(cx+shake,SKY.y+(t<2.3?5:chest*.9)+shake,cz);camera.lookAt(gx,SKY.y+chest*(t<2.3?.6:1),gz);
}
function crMove(dt){
  if(!CR.id){camera.position.set(SKY.x,SKY.y+14,SKY.z+48);camera.lookAt(CR.o.x,SKY.y+10,CR.o.z);return;} // picking: look at the octopus
  if(CR.intro){crIntroTick(dt);return;} // the jump-in cutscene
  let f=0,s=0;
  if(!CR.ko){if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;}
  const moving=f||s;
  if(moving){const len=Math.hypot(f,s),fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw),sp=9*dt;P.x+=(fx*f+rx*s)/len*sp;P.z+=(fz*f+rz*s)/len*sp;}
  const dx=P.x-SKY.x,dz=P.z-SKY.z,d=Math.hypot(dx,dz),R=SKY.r+10;if(d>R){P.x=SKY.x+dx/d*R;P.z=SKY.z+dz/d*R;}
  const ox=P.x-CR.o.x,oz=P.z-CR.o.z,od=Math.hypot(ox,oz);if(od<10&&od>.01){P.x=CR.o.x+ox/od*10;P.z=CR.o.z+oz/od*10;} // can't walk into its body
  const m=CR.me;
  m.position.set(P.x,SKY.y,P.z);m.rotation.set(CR.ko?-Math.PI/2*.9:0,P.yaw+Math.PI,0);
  if(!CR.ko)animModel(m,dt,!!moving,10,false);
  const u=m.userData;
  if(CR.punchT>0&&u.armR){CR.punchT-=dt;u.armR.rotation.x=-1.7;u.armR.rotation.z=0;}
  // camera behind and above your giant
  const cp=Math.cos(P.pitch),fx=-Math.sin(P.yaw)*cp,fy=Math.sin(P.pitch),fz=-Math.cos(P.yaw)*cp;
  camera.position.set(P.x-fx*16,SKY.y+10-fy*16,P.z-fz*16);camera.rotation.set(P.pitch-.12,P.yaw,0);
  P.ey=SKY.y+8;
  if(CR.punchCD>0)CR.punchCD-=dt;if(CR.beamCD>0)CR.beamCD-=dt;
}
function crDealDamage(d){if(worldBrain())crHitOcto(d);else coopToHost({type:'CR_HIT',d});}
function crPunch(){
  if(!CR||!CR.id||CR.intro||CR.ko||CR.punchCD>0||CR.won||CR.lost)return;
  CR.punchCD=.45;CR.punchT=.2;beep(160,.08,'square',.18);
  if(Math.hypot(P.x-CR.o.x,P.z-CR.o.z)<17){crDealDamage(4);beep(90,.12,'sawtooth',.25);hitMarker();}
}
function crBeam(){
  if(!CR||!CR.id||CR.intro||CR.ko||CR.beamCD>0||CR.won||CR.lost)return;
  CR.beamCD=3;CR.beamT=.35;
  [880,660,440].forEach((f,i)=>setTimeout(()=>beep(f,.08,'sawtooth',.15),i*50));
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),dx=CR.o.x-P.x,dz=CR.o.z-P.z,d=Math.hypot(dx,dz);
  if(d<80&&(fx*dx+fz*dz)/d>.85){crDealDamage(12);hitMarker();} // facing it
}
// host: hurt the octopus
function crHitOcto(d){
  const o=CR.o;if(o.dead)return;
  o.hp=Math.max(0,o.hp-Math.min(15,d));
  if(o.hp<=0){o.dead=true;o.deadT=0;if(MODE==='host')mpBroadcast({type:'CR_WIN'});crWin();}
}
function crWin(){
  if(!CR||CR.won)return;CR.won=true;CR.o.dead=true;
  toast('🎉 YOU BEAT THE GIANT ROBOT OCTOPUS! All 1,600 eyes are closing...',5000);
  [523,659,784,1047,1319,1568].forEach((f,i)=>setTimeout(()=>beep(f,.15,'triangle',.25),i*110));
  if(worldBrain())setTimeout(()=>{if(S.running)win();},4500);
}
// lost: no jumpscare, everything just fades out
function crLose(){
  if(!CR||CR.lost)return;CR.lost=true;
  S.running=false;unlockMouse();crHud(false);
  renderer.domElement.style.transition='filter 2.5s';renderer.domElement.style.filter='brightness(.15) grayscale(1)';
  [330,262,196].forEach((f,i)=>setTimeout(()=>beep(f,.6,'sine',.08),i*500));
  setTimeout(()=>{
    renderer.domElement.style.transition='';
    document.getElementById('go-emoji').textContent='🐙';
    document.getElementById('go-sub').textContent='The giant robot octopus won this time. Want to try again?';
    document.getElementById('go-screen').style.display='flex';
  },2800);
}
function crHurt(d){
  if(!CR||CR.ko||!CR.id||!S.running)return;
  CR.hp=Math.max(0,CR.hp-d);hitFlashT=.3;beep(200,.15,'sawtooth',.18);gpRumble(250,.7,.5);
  if(CR.hp<=0){
    CR.ko=true;toast('💫 Your giant got knocked out!'+(MODE==='solo'?'':' Your team is still fighting...'),3000);
    if(MODE==='client')coopSendPos();
  }
}
function crTick(dt){
  const C=CR,o=C.o,brain=worldBrain(),t=clock.elapsedTime,u=C.oct.userData;
  // everyone who's fighting (with their giant)
  const fighters=[];
  if(C.id&&!C.ko&&!C.intro)fighters.push({pid:myPid(),local:true,x:P.x,z:P.z});
  if(MODE==='host')for(const g of Object.values(coopGuardsMap))if(g.cr&&!g.ko)fighters.push({pid:g.pid,x:g.x,z:g.z});
  if(brain&&S.running&&!o.dead&&!C.intro){ // (the octopus waits while you watch your cutscene)
    // drift slowly toward the closest fighter
    let tg=null,bd=1e9;for(const f of fighters){const d=Math.hypot(f.x-o.x,f.z-o.z);if(d<bd){bd=d;tg=f;}}
    if(tg){const dx=tg.x-o.x,dz=tg.z-o.z,d=Math.hypot(dx,dz);o.yaw=Math.atan2(dx,dz);if(d>22){o.x+=dx/d*1.6*dt;o.z+=dz/d*1.6*dt;}}
    const cx=o.x-SKY.x,cz=o.z-SKY.z,cd=Math.hypot(cx,cz);if(cd>SKY.r-12){o.x=SKY.x+cx/cd*(SKY.r-12);o.z=SKY.z+cz/cd*(SKY.r-12);}
    // attacks: a tentacle SLAM (red circle first) or an EYE BEAM (thin red line first)
    o.atkT-=dt;
    if(o.atkT<=0&&tg){
      o.atkT=Math.max(1.6,3.6-(1-o.hp/CR_OCTO_HP)*1.8); // gets faster as it gets hurt
      if(Math.random()<.65)o.slams.push({x:tg.x+(Math.random()-.5)*3,z:tg.z+(Math.random()-.5)*3,t:1.4});
      else if(!o.laser)o.laser={pid:tg.pid,x:tg.x,z:tg.z,t:1.1,fire:0};
    }
    for(let i=o.slams.length-1;i>=0;i--){
      const s=o.slams[i];s.t-=dt;
      if(s.t<=0&&!s.hit){s.hit=true;
        for(const f of fighters)if(Math.hypot(f.x-s.x,f.z-s.z)<6.5){if(f.local)crHurt(16);else coopSend(f.pid,{type:'CR_DMG',d:16});}}
      if(s.t<-.6)o.slams.splice(i,1);
    }
    if(o.laser){const L=o.laser;L.t-=dt;
      if(L.t<=0&&!L.fire){L.fire=1;for(const f of fighters)if(Math.hypot(f.x-L.x,f.z-L.z)<4.5){if(f.local)crHurt(12);else coopSend(f.pid,{type:'CR_DMG',d:12});}}
      if(L.t<-.5)o.laser=null;}
    // everyone knocked out: the octopus wins
    const everyone=[...(C.id?[{ko:C.ko}]:[]),...(MODE==='host'?Object.values(coopGuardsMap).filter(g=>g.cr).map(g=>({ko:g.ko})):[])];
    if(everyone.length&&everyone.every(e=>e.ko)&&!C.loseQueued){C.loseQueued=true;if(MODE==='host')mpBroadcast({type:'CR_LOSE'});setTimeout(crLose,1500);}
  } else if(C.net){ // a player on someone else's server: copy the host's octopus
    const a=C.net;o.hp=a.hp;o.yaw=a.yaw;const k=Math.min(1,dt*6);o.x+=(a.x-o.x)*k;o.z+=(a.z-o.z)*k;o.slams=a.sl.map(s=>({x:s[0],z:s[1],t:s[2]}));o.laser=a.lz?{x:a.lz[0],z:a.lz[1],t:a.lz[2]}:null;
  }
  // draw the octopus
  const oc=C.oct;
  if(o.dead){o.deadT+=dt;const k=Math.min(1,o.deadT/3);oc.position.set(o.x,SKY.y-k*9,o.z);u.head.rotation.z=k*.6;}
  else{oc.position.set(o.x,SKY.y+Math.sin(t*.8)*.6,o.z);u.head.rotation.y+=((o.yaw)-u.head.rotation.y)*Math.min(1,dt*.8);}
  u.tents.forEach((tn,k)=>tn.segs.forEach((sg,i)=>{sg.rotation.x=.17+Math.sin(t*1.3+tn.ph+i*.45)*.13*(o.dead?.2:1);sg.rotation.z=Math.sin(t*.9+tn.ph*1.7+i*.3)*.06;}));
  // creepy blinking: a few eyes at a time (and they all close when it's beaten)
  C.blinkT=(C.blinkT||0)-dt;
  if(C.blinkT<=0){
    C.blinkT=.08;const mx=new THREE.Matrix4(),q=new THREE.Quaternion(),up=new THREE.Vector3(0,0,1);
    for(let j=0;j<60;j++){
      const i=(Math.random()*CR_EYES)|0,e=u.eyeData[i],closed=o.dead||Math.random()<.5;
      q.setFromUnitVectors(up,e.n);const sc=new THREE.Vector3(e.s,e.s*(closed?.08:1),e.s);
      mx.compose(e.pos,q,sc);u.eyes.setMatrixAt(i,mx);mx.compose(e.pos.clone().addScaledVector(e.n,.25*e.s),q,closed?new THREE.Vector3(0,0,0):new THREE.Vector3(e.s,e.s,e.s));u.pupils.setMatrixAt(i,mx);
    }
    u.eyes.instanceMatrix.needsUpdate=true;u.pupils.instanceMatrix.needsUpdate=true;
  }
  // red warning circles and the slamming tentacle
  while(C.rings.length<o.slams.length){const r=mesh(new THREE.RingGeometry(5.5,6.5,40),new THREE.MeshBasicMaterial({color:0xff2200,transparent:true,opacity:.7,side:THREE.DoubleSide}),0,0,0,scene);r.rotation.x=-Math.PI/2;C.rings.push(r);}
  C.rings.forEach((r,i)=>{const s=o.slams[i];r.visible=!!s&&s.t>0;if(s){r.position.set(s.x,SKY.y+.15,s.z);r.material.opacity=.4+Math.sin(t*20)*.3;}});
  const sl=o.slams.find(s=>s.t<.35);u.slam.visible=!!sl;
  if(sl){const k=Math.max(0,Math.min(1,(sl.t+.6)/.95));u.slam.position.set(sl.x-oc.position.x,(k>.6?(k-.6)/.4*20:0),sl.z-oc.position.z);if(sl.t<=0&&!sl.boom){sl.boom=1;thud(.7);beep(60,.3,'sawtooth',.3);}}
  // the eye beam: thin aiming line, then a big red beam
  if(o.laser){
    const L=o.laser,from=new THREE.Vector3(o.x,SKY.y+12,o.z),to=new THREE.Vector3(L.x,SKY.y+1,L.z),len=from.distanceTo(to);
    u.beam.visible=true;u.beam.position.copy(from).add(to).multiplyScalar(.5).sub(oc.position);u.beam.scale.set(L.t>0?.15:2.2,len,L.t>0?.15:2.2);
    u.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),to.clone().sub(from).normalize());
  } else u.beam.visible=false;
  // other players' giants
  const team=MODE==='host'?Object.values(coopGuardsMap):MODE==='client'?Object.values(coopRemote):[];
  const live={};
  for(const g of team){
    if(!g.cr||!CR_IDS.includes(g.cr))continue;live[g.pid]=1;
    let m=C.giants[g.pid];if(!m||m.userData.crId!==g.cr){if(m)scene.remove(m);m=C.giants[g.pid]=crGiant(g.cr);}
    const k=Math.min(1,dt*10);m.position.x+=(g.x-m.position.x)*k;m.position.z+=(g.z-m.position.z)*k;m.position.y=SKY.y;
    m.rotation.set(g.ko?-Math.PI/2*.9:0,g.yaw+Math.PI,0);
    if(!g.ko)animModel(m,dt,true,10,false);
  }
  for(const pid in C.giants)if(!live[pid]){scene.remove(C.giants[pid]);delete C.giants[pid];}
  // your own beam
  if(C.beamT>0&&C.me){C.beamT-=dt;}
  // HUD
  const oh=document.getElementById('cr-ohp'),ph=document.getElementById('cr-php');
  if(oh)oh.style.width=(o.hp/CR_OCTO_HP*100)+'%';if(ph)ph.style.width=C.hp+'%';
}
function crNetState(){
  if(!CR)return null;const o=CR.o;
  return {hp:Math.round(o.hp),x:+o.x.toFixed(2),z:+o.z.toFixed(2),yaw:+o.yaw.toFixed(2),sl:o.slams.map(s=>[+s.x.toFixed(1),+s.z.toFixed(1),+s.t.toFixed(2)]),lz:o.laser?[+o.laser.x.toFixed(1),+o.laser.z.toFixed(1),+o.laser.t.toFixed(2)]:null};
}
function crEnd(){
  if(!CR)return;
  if(scene){scene.remove(CR.oct);if(CR.me)scene.remove(CR.me);if(CR.intro&&CR.intro.guard)scene.remove(CR.intro.guard);Object.values(CR.giants).forEach(m=>scene.remove(m));CR.rings.forEach(r=>scene.remove(r));}
  CR=null;crHud(false);crPicker(false);skyLook(false);
  if(renderer){renderer.domElement.style.transition='';}
}

// ═══ 🎤 GAME SHOW MODE ═══
// 4 contestants (players first, CPUs fill the rest) start on the stage while a hologram of the owner explains the show.
// Then everyone goes into the pizzeria (no animatronics, just "Welcome to Keevy's Game Show" decorations) to catch
// GOLDEN KIVOS that hop around. Catch one and you pick who plays a mini game with you; everyone else watches from a cage.
// Mini games: Choose the Kivo's Blast, Dodge the Lasers, Eater's Revenge, plus games the show makes up itself.
// Anyone can choose to just WATCH: sit in a chair on the stage, or fly a camera drone around.
// The host (or the solo game) runs the show; everyone else's game shows what the host says.
let GS=null,GS_WATCH=false;try{GS_WATCH=localStorage.getItem('keevys_gs_watch')==='1';}catch(e){}
const GS_AX=300,GS_AZ=300,GS_R=12,GS_MAX_MINIS=6,GS_HUNT_MAX=600;
const GS_SLOTS=[[20.5,5.6],[23.5,5.6],[26.5,5.6],[29.5,5.6]],GS_CHAIR=[25,10.2],GS_ARENA_START=[[-6,-6],[6,-6],[-6,6],[6,6]];
const GS_CAGE={x:GS_AX-GS_R-3.5,z:GS_AZ},GS_CAGE_Y=2.6,GS_BLEACH={x:GS_AX,z:GS_AZ+17}; // (the cage is up on a platform right next to the arena, so you can watch the whole game)
const gsInCage=(x,z)=>Math.abs(x-GS_CAGE.x)<3&&Math.abs(z-GS_CAGE.z)<3;
const gsPk=a=>a[(Math.random()*a.length)|0];
// the mini games: three classics, and templates the show uses to make up new ones
function gsMakeGame(){
  const fixed=[
    {type:'lever',name:"Choose the Kivo's Blast",counts:[1,2,3,4],rules:'Click a lever! Pick the wrong one and GIANT GOLDEN KEEVY smashes you!'},
    {type:'lasers',name:'Dodge the Lasers',counts:[2,3,4],rules:'Laser walls sweep across the floor. Stand in the gap! Last one standing wins!'},
    {type:'eater',name:"Eater's Revenge",counts:[1,2,3,4],rules:'Eater is HUNGRY! Run away from him for 30 seconds!'}];
  if(Math.random()<.5)return gsPk(fixed);
  const t=gsPk(['collect','spotlight','falling','race']);
  if(t==='collect'){const th=gsPk(['Pizza','Gold Coin','Gem','Star','Donut']);return {type:t,theme:th,name:`${th} ${gsPk(['Grab','Frenzy','Rush','Scramble','Mania'])}`,counts:[2,3,4],rules:`Grab as many ${th}s as you can in 25 seconds!`};}
  if(t==='spotlight')return {type:t,name:`${gsPk(['Spotlight','Stage Light','Glow Zone','Golden Ring'])} ${gsPk(['Hog','Showdown','Battle','Stand-off'])}`,counts:[2,3,4],rules:'Stay inside the moving light! Most time in the light wins!'};
  if(t==='falling'){const th=gsPk(['Pizza','Piano','Anvil','Bowling Ball','Cake']);return {type:t,theme:th,name:`${th} ${gsPk(['Storm','Rain','Drop','Downpour'])}`,counts:[1,2,3,4],rules:`${th}s are falling from the sky! Watch for the red shadows and dodge them!`};}
  return {type:'race',name:`${gsPk(['Turbo','Golden','Kivo','Pizza','Mega'])} ${gsPk(['Dash','Sprint','Race','Run'])}`,counts:[2,3,4],rules:'First one to the golden finish pad wins!'};
}
function gsRandSpot(){
  for(let i=0;i<400;i++){const c=(Math.random()*GW)|0,r=(Math.random()*GH)|0;if(grid[r][c]!==0)continue;const x=cc(c),z=cc(r);if(inOffice(x,z)||isStage(c,r))continue;if(findPath(25,11,x,z,false))return [x+(Math.random()-.5)*.6,z+(Math.random()-.5)*.6];}
  return [25,11];
}
// ── the look: hologram host, Golden Kivos, decorations, the mini game arena ──
function gsHolo(){
  const cos=SHOP_ITEMS.ownersuit?'ownersuit':null;
  const av=buildGuardAvatar('gs-holo','KEEVE',cos,0x335577,true);
  av.traverse(o=>{if(o.isMesh&&o.material&&!Array.isArray(o.material)){const m=o.material.clone();m.transparent=true;m.opacity=.55;m.depthWrite=false;
    if(m.color)m.color.lerp(new THREE.Color(0x66e0ff),.6);if(m.emissive){m.emissive.setHex(0x22aaff);m.emissiveIntensity=.9;}o.material=m;}});
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0x44ccff,transparent:true,opacity:.35,depthWrite:false,blending:THREE.AdditiveBlending}));glow.scale.set(2.4,3.4,1);glow.position.y=1;av.add(glow);
  const base=mesh(G.cyl(.55,.6,.06,24),new THREE.MeshBasicMaterial({color:0x44ccff,transparent:true,opacity:.6}),0,.03,0,av);
  av.userData.holo=true;return av;
}
function gsKivo(){
  const g=new THREE.Group(),gold=new THREE.MeshStandardMaterial({color:0xffcc33,metalness:.85,roughness:.22,emissive:0x8a5a00,emissiveIntensity:.7});
  mesh(G.sph(.28,16),gold,0,.3,0,g).scale.set(1,1.1,.95);
  mesh(G.sph(.2,14),gold,0,.62,.04,g);
  [-1,1].forEach(s=>{mesh(G.sph(.055,10),new THREE.MeshStandardMaterial({color:0xffffff,roughness:.1}),s*.08,.66,.2,g);mesh(G.sph(.028,8),new THREE.MeshBasicMaterial({color:0x111111}),s*.08,.66,.245,g);
    const w=mesh(G.sph(.12,10),gold,s*.27,.34,0,g);w.scale.set(.35,1,.8);const e=mesh(G.cone(.05,.14,6),gold,s*.11,.82,0,g);e.rotation.z=-s*.4;});
  mesh(G.cone(.04,.09,6),new THREE.MeshStandardMaterial({color:0xff8a1e}),0,.6,.22,g).rotation.x=Math.PI/2;
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xffe066,transparent:true,opacity:.6,depthWrite:false,blending:THREE.AdditiveBlending}));glow.scale.set(1.6,1.6,1);glow.position.y=.45;g.add(glow);
  return g;
}
function gsSign(text,w,h){
  const tex=canvasTex(1024,256,(g,W,H)=>{const gr=g.createLinearGradient(0,0,W,0);gr.addColorStop(0,'#3a0a55');gr.addColorStop(.5,'#6a1a8a');gr.addColorStop(1,'#3a0a55');g.fillStyle=gr;g.fillRect(0,0,W,H);
    g.strokeStyle='#ffcc33';g.lineWidth=14;g.strokeRect(10,10,W-20,H-20);for(let i=0;i<26;i++){g.fillStyle=i%2?'#fff4b0':'#ffcc33';g.beginPath();g.arc(20+i*(W-40)/25,24,7,0,7);g.fill();g.beginPath();g.arc(20+i*(W-40)/25,H-24,7,0,7);g.fill();}
    g.font='900 92px Arial';g.textAlign='center';g.textBaseline='middle';g.shadowColor='#ffcc33';g.shadowBlur=24;g.fillStyle='#fff';g.fillText(text,W/2,H/2+4);});
  tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
  return new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide}));
}
function gsDecorate(on){
  if(!on){if(GS&&GS.decor){GS.decor.forEach(o=>scene.remove(o));GS.decor=null;}return;}
  const d=GS.decor=[];
  const add=(o,x,y,z,ry)=>{o.position.set(x,y,z);o.rotation.y=ry||0;scene.add(o);d.push(o);};
  add(gsSign("🎤 WELCOME TO KEEVY'S GAME SHOW! 🎤",11,2.75),25,3.4,1.25);
  [[25,10.9,0],[17,21.9,0],[33,21.9,0],[43,15.9,0],[6,9.9,0],[25,29.9,Math.PI]].forEach(([x,z,ry])=>add(gsSign("KEEVY'S GAME SHOW",4.5,1.1),x,3.2,z,ry));
  // the watching chair on the stage
  const chair=new THREE.Group();mesh(G.box(.7,.08,.7),new THREE.MeshStandardMaterial({color:0x8a1a2a,roughness:.7}),0,.5,0,chair);mesh(G.box(.7,.8,.08),new THREE.MeshStandardMaterial({color:0x8a1a2a,roughness:.7}),0,.9,.31,chair);
  [[-.3,-.3],[.3,-.3],[-.3,.3],[.3,.3]].forEach(([x,z])=>mesh(G.cyl(.03,.03,.5,6),new THREE.MeshStandardMaterial({color:0xd4a017,metalness:.8,roughness:.3}),x,.25,z,chair));
  add(chair,GS_CHAIR[0],floorH(GS_CHAIR[0],GS_CHAIR[1]),GS_CHAIR[1],0); // in the audience, facing the stage
  // gold and purple balloon bunches
  for(let i=0;i<10;i++){const b=new THREE.Group(),[x,z]=gsRandSpot();for(let k=0;k<3;k++){mesh(G.sph(.32,12),new THREE.MeshStandardMaterial({color:k%2?0xffcc33:0x8a2be2,roughness:.25,metalness:.2}),(k-1)*.35,2.5+k*.2,0,b);}add(b,x,0,z);}
}
function gsBuildArena(){
  if(GS.arena)return;
  const g=GS.arena=new THREE.Group();scene.add(g);
  const ft=canvasTex(256,256,(c,W,H)=>{c.fillStyle='#1a0a2a';c.fillRect(0,0,W,H);c.strokeStyle='rgba(255,204,51,.35)';c.lineWidth=3;for(let i=0;i<=8;i++){c.beginPath();c.moveTo(i*32,0);c.lineTo(i*32,H);c.stroke();c.beginPath();c.moveTo(0,i*32);c.lineTo(W,i*32);c.stroke();}},4,4);
  const fl=mesh(new THREE.PlaneGeometry(GS_R*2+30,GS_R*2+30),new THREE.MeshStandardMaterial({map:ft,roughness:.3,metalness:.3}),GS_AX,0,GS_AZ,g);fl.rotation.x=-Math.PI/2;
  const neon=new THREE.MeshBasicMaterial({color:0xff3dbb});
  [[0,-GS_R,GS_R*2,.15],[0,GS_R,GS_R*2,.15],[-GS_R,0,.15,GS_R*2],[GS_R,0,.15,GS_R*2]].forEach(([x,z,w,d])=>mesh(G.box(w,.08,d),neon,GS_AX+x,.05,GS_AZ+z,g));
  const sign=gsSign("🎤 KEEVY'S GAME SHOW 🎤",16,4);sign.position.set(GS_AX,6,GS_AZ-GS_R-3);g.add(sign);
  // the cage, for everyone who wasn't picked (or got knocked out)
  const bar=new THREE.MeshStandardMaterial({color:0xbfc4cc,metalness:.9,roughness:.3});
  mesh(G.box(5.6,GS_CAGE_Y,5.6),new THREE.MeshStandardMaterial({color:0x3a2a55,roughness:.6,metalness:.3}),GS_CAGE.x,GS_CAGE_Y/2,GS_CAGE.z,g); // the platform
  for(let i=0;i<=12;i++){const t=i/12*4-2;[[t,-2.5],[t,2.5]].forEach(([dx,dz])=>mesh(G.cyl(.04,.04,3,6),bar,GS_CAGE.x+dx*1.25,GS_CAGE_Y+1.5,GS_CAGE.z+dz,g));
    if(i%3)[[-2.5,t]].forEach(([dx,dz])=>mesh(G.cyl(.04,.04,3,6),bar,GS_CAGE.x+dx,GS_CAGE_Y+1.5,GS_CAGE.z+dz*1.25,g)); // (fewer bars on the arena side, so you can see)
    [[2.5,t]].forEach(([dx,dz])=>{if(i%2===0)mesh(G.cyl(.03,.03,3,6),bar,GS_CAGE.x+dx,GS_CAGE_Y+1.5,GS_CAGE.z+dz*1.25,g);});}
  mesh(G.box(5.2,.1,5.2),bar,GS_CAGE.x,GS_CAGE_Y+3,GS_CAGE.z,g);
  // bleachers for people watching
  for(let i=0;i<3;i++)mesh(G.box(14,.5,1.4),new THREE.MeshStandardMaterial({color:0x3a2a55,roughness:.7}),GS_BLEACH.x,.25+i*.5,GS_BLEACH.z+i*1.4,g);
  // its own lights (only switched on while you're looking at the arena)
  GS.aHemi=new THREE.HemisphereLight(0xffeeff,0x2a1a3a,0);GS.aSun=new THREE.DirectionalLight(0xffffff,0);GS.aSun.position.set(GS_AX+8,20,GS_AZ+6);GS.aSun.target.position.set(GS_AX,0,GS_AZ);
  scene.add(GS.aHemi,GS.aSun,GS.aSun.target);
}
function gsArenaLook(on){
  if(!GS||!GS.arena||GS.arenaOn===on)return;GS.arenaOn=on;
  GS.aHemi.intensity=on?.85:0;GS.aSun.intensity=on?.9:0;
  if(on){GS.saveFog=scene.fog.density;GS.saveBg=scene.background;scene.fog.density=.012;scene.background=new THREE.Color(0x12061e);}
  else if(GS.saveFog!=null){scene.fog.density=GS.saveFog;scene.background=GS.saveBg;}
}
// ── the host's voice ──
function gsSay(text){GS.say={id:(GS.say?GS.say.id:0)+1,text};}
function gsHearSay(say){
  if(!say||say.id===GS.heard)return;GS.heard=say.id;
  let s=document.getElementById('gs-sub');
  if(!s){s=document.createElement('div');s.id='gs-sub';s.style.cssText='position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:905;max-width:min(760px,92vw);padding:8px 16px;border-radius:12px;border:2px solid #44ccff;background:rgba(5,20,40,.82);color:#dff6ff;font:bold 15px "Courier New",monospace;text-align:center;text-shadow:0 0 6px #08f;pointer-events:none';document.body.appendChild(s);}
  s.textContent='🎤 KEEVE (hologram): '+say.text;s.style.display='block';clearTimeout(gsHearSay.t);gsHearSay.t=setTimeout(()=>{s.style.display='none';},Math.max(3500,say.text.length*70));
  try{if(window.speechSynthesis){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(say.text.replace(/\p{Extended_Pictographic}/gu,''));u.rate=1.05;u.pitch=1.05;speechSynthesis.speak(u);}}catch(e){}
}
function gsBanner(text,col,ms){
  let b=document.getElementById('gs-banner');
  if(!b){b=document.createElement('div');b.id='gs-banner';b.style.cssText='position:fixed;left:50%;top:30%;transform:translate(-50%,-50%);z-index:906;pointer-events:none;text-align:center;font:900 clamp(1.6rem,5vw,3.2rem) "Courier New",monospace;letter-spacing:3px;text-shadow:0 0 18px currentColor,0 0 4px #000;transition:opacity .4s';document.body.appendChild(b);}
  b.innerHTML=text;b.style.color=col||'#ffcc33';b.style.opacity='1';b.style.display='block';clearTimeout(gsBanner.t);gsBanner.t=setTimeout(()=>{b.style.opacity='0';},ms||2500);
}
// ── starting and stopping ──
function gsStart(){
  GS={ph:'wait',t:0,cont:[],cpus:{},kivos:[],minis:0,huntT:0,say:null,heard:0,mini:null,pick:null,spawns:[],holo:[25,3],holoWhere:'stage',
    view:null,net:null,placed:'',drone:false,droneY:4,decor:null,arena:null,arenaOn:false,models:{cpu:{},kivo:[],mini:{}},overT:0};
  gsDecorate(true);gsBuildArena();
  GS.holoM=gsHolo();scene.add(GS.holoM);
  gsHud(true);
}
function gsCleanup(){
  if(!GS)return;
  gsDecorate(false);gsArenaLook(false);
  if(scene){[GS.holoM,GS.arena,GS.aHemi,GS.aSun,GS.aSun&&GS.aSun.target].forEach(o=>o&&scene.remove(o));
    Object.values(GS.models.cpu).forEach(m=>scene.remove(m));GS.models.kivo.forEach(m=>scene.remove(m));gsClearMiniModels();}
  GS=null;gsHud(false);['gs-pick','gs-lever','gs-banner','gs-sub'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.display='none';});
}
// ── the host runs the show ──
function gsWho(pid){if(GS.cpus[pid])return GS.cpus[pid];const g=guards().find(g=>g.pid===pid);return g?{x:g.x,z:g.z}:null;}
function gsHost(dt){
  const H=GS;H.t+=dt;
  if(H.ph==='wait'&&H.t>1.5){ // everyone has joined: pick the contestants
    const people=guards().filter(g=>!g.bot&&!g.gw).slice(0,4);
    H.cont=people.map((g,i)=>({pid:g.pid,name:String(g.name||'Guard').slice(0,16),cpu:0,score:0,slot:i}));
    // each CPU gets its own skill for the show (none of them are perfect, so real players can beat them)
    let ci=0;while(H.cont.length<4){const pid='gscpu'+ci,name=CPU_NAMES[ci%CPU_NAMES.length];H.cont.push({pid,name,cpu:1,score:0,slot:H.cont.length});H.cpus[pid]={x:0,z:0,yaw:0,path:[],repath:0,stam:1,skill:.35+Math.random()*.35,errX:0,errZ:0,hes:0};ci++;}
    H.cont.forEach(c=>{if(c.cpu){const s=GS_SLOTS[c.slot];H.cpus[c.pid].x=s[0];H.cpus[c.pid].z=s[1];}});
    H.ph='intro';H.t=0;
    gsSay(`Welcome, welcome, WELCOME to Keevy's Game Show! I'm your host, Keevy... well, a hologram of me! Tonight's contestants: ${H.cont.map(c=>c.name).join(', ')}!`);
  }
  else if(H.ph==='intro'){
    H.holo=[25+Math.sin(H.t*.45)*5,2.9];
    if(H.t>8&&!H.said2){H.said2=1;gsSay('Golden Kivos are hopping all over my pizzeria! Catch one, and you start a MINI GAME! Pick who plays against you. Everyone else watches from the cage!');}
    if(H.t>17){gsStartHunt('Ready... set... GO! Catch those Golden Kivos!');}
  }
  else if(H.ph==='hunt'){
    H.huntT+=dt;H.holo=[25+Math.sin(H.t*.35)*5,2.9];
    gsKivosTick(dt);gsCpuHunt(dt);
    for(const k of H.kivos)for(const c of H.cont){const p=gsWho(c.pid);if(p&&Math.hypot(p.x-k.x,p.z-k.z)<1.2){gsCaught(c,k);return;}}
    if(H.minis>=GS_MAX_MINIS||H.huntT>GS_HUNT_MAX)gsFinal();
  }
  else if(H.ph==='pick'){
    const P2=H.pick;P2.t+=dt;
    const by=H.cont.find(c=>c.pid===P2.by);
    if(by&&by.cpu&&P2.t>2.2)P2.chosen=gsRandomPick(P2);
    if(P2.game.n===1&&P2.t>4&&!P2.chosen)P2.chosen=[];  // a one-player game: off they go
    if(P2.t>14&&!P2.chosen)P2.chosen=gsRandomPick(P2); // took too long: random
    if(P2.chosen)gsStartMini(P2.game,[P2.by,...P2.chosen]);
  }
  else if(H.ph==='mini')gsMiniHost(dt);
  else if(H.ph==='result'){if(H.t>4.5)gsStartHunt('Back to the hunt! More Golden Kivos are out there!');}
  else if(H.ph==='final'){
    H.holo=[25+Math.sin(H.t*.5)*4,2.9];
    if(H.t>3&&!H.saidW){H.saidW=1;const ranked=H.cont.slice().sort((a,b)=>b.score-a.score);gsSay(`And the CHAMPION of Keevy's Game Show is... ${ranked[0].name}, with ${ranked[0].score} ${ranked[0].score===1?'win':'wins'}! Give it up for all our contestants!`);}
    if(H.t>12){H.ph='over';H.t=0;}
  }
  GS.snap=gsNetState();
}
function gsStartHunt(line){
  const H=GS;H.ph='hunt';H.t=0;H.mini=null;H.pick=null;H.holoWhere='stage';
  H.spawns=H.cont.map(()=>gsRandSpot());
  H.cont.forEach((c,i)=>{if(c.cpu){const s=H.spawns[i];Object.assign(H.cpus[c.pid],{x:s[0],z:s[1],path:[],repath:0});}});
  while(H.kivos.length<2)gsAddKivo();
  gsSay(line);
}
function gsAddKivo(){const s=gsRandSpot();GS.kivos.push({x:s[0],z:s[1],y:0,path:[],ph:Math.random()*6,wait:0});}
function gsKivosTick(dt){
  for(const k of GS.kivos){
    k.ph+=dt*7;k.y=Math.abs(Math.sin(k.ph))*.45;
    if(k.wait>0){k.wait-=dt;continue;}
    if(!k.path.length){const s=gsRandSpot();k.path=findPath(k.x,k.z,s[0],s[1],false)||[];k.wait=Math.random()*1.5;continue;}
    const [tx,tz]=k.path[0],dx=tx-k.x,dz=tz-k.z,d=Math.hypot(dx,dz),mv=2.4*dt;
    if(d<=mv){k.x=tx;k.z=tz;k.path.shift();}else{k.x+=dx/d*mv;k.z+=dz/d*mv;k.yaw=Math.atan2(dx,dz);}
  }
}
function gsCpuHunt(dt){
  for(const c of GS.cont){if(!c.cpu)continue;const b=GS.cpus[c.pid];
    let best=null,bd=1e9;for(const k of GS.kivos){const d=Math.hypot(k.x-b.x,k.z-b.z);if(d<bd){bd=d;best=k;}}
    b.repath-=dt;if(best&&b.repath<=0){b.repath=.8;b.path=findPath(b.x,b.z,best.x,best.z,false)||[];}
    if(b.path.length){const [tx,tz]=b.path[0],dx=tx-b.x,dz=tz-b.z,d=Math.hypot(dx,dz),mv=(2.3+(b.skill||.5)*.8)*dt/* (slower than a running player) */;if(d<=mv){b.x=tx;b.z=tz;b.path.shift();}else{b.x+=dx/d*mv;b.z+=dz/d*mv;}b.yaw=Math.atan2(-dx,-dz);b.moving=true;}else b.moving=false;}
}
function gsCaught(c,k){
  const H=GS;H.kivos.splice(H.kivos.indexOf(k),1);
  const game=gsMakeGame(),avail=H.cont.length,ok=game.counts.filter(n=>n<=avail);
  game.n=ok[(Math.random()*ok.length)|0]||1;
  H.ph='pick';H.t=0;H.pick={by:c.pid,game,t:0,chosen:null}; // (always the black picking screen first, even for one-player games)
  gsSay(`${c.name} caught a Golden Kivo! The mini game is... ${game.name}! ${game.n===1?'And '+c.name+' plays it alone!':c.name+', pick '+(game.n-1)+' '+(game.n===2?'person':'people')+' to play against you!'}`);
}
// a CPU (or someone who ran out of time) picks: real players usually get picked first, so CPUs choose YOU too
function gsRandomPick(P2){
  const others=GS.cont.filter(c=>c.pid!==P2.by),out=[];
  const people=others.filter(c=>!c.cpu).map(c=>c.pid),cpus=others.filter(c=>c.cpu).map(c=>c.pid);
  while(out.length<P2.game.n-1&&(people.length||cpus.length)){
    const fromPeople=people.length&&(!cpus.length||Math.random()<.8);
    const list=fromPeople?people:cpus;out.push(list.splice((Math.random()*list.length)|0,1)[0]);
  }
  return out;
}
function gsStartMini(game,players){
  const H=GS;H.minis++;H.ph='mini';H.t=0;H.holoWhere='arena';H.holo=[GS_AX,GS_AZ-GS_R-1.5];
  const m=H.mini={id:H.minis,type:game.type,name:game.name,rules:game.rules,theme:game.theme||'',players,out:[],ph:'intro',t:0,winners:null,sc:{}};
  players.forEach((pid,i)=>{const s=gsStartSpot(game.type,i,players.length),c=H.cpus[pid];if(c)Object.assign(c,{x:GS_AX+s[0],z:GS_AZ+s[1],path:[]});m.sc[pid]=0;});
  H.cont.forEach((c,i)=>{if(!players.includes(c.pid)&&H.cpus[c.pid])Object.assign(H.cpus[c.pid],{x:GS_CAGE.x+(i%2-.5)*2,z:GS_CAGE.z+((i>>1)-.5)*2});});
  if(m.type==='lever')Object.assign(m,{round:0,levers:3,smash:null,pull:null,used:[],order:[],turn:0,turnT:25});
  if(m.type==='lasers')Object.assign(m,{beams:[],spawnT:1});
  if(m.type==='eater')Object.assign(m,{ex:GS_AX,ez:GS_AZ,eyaw:0});
  if(m.type==='collect')Object.assign(m,{items:[],nextItem:0});
  if(m.type==='spotlight')Object.assign(m,{sx:GS_AX,sz:GS_AZ,vx:2.5,vz:1.6});
  if(m.type==='falling')Object.assign(m,{drops:[],spawnT:.5});
  if(m.type==='race')Object.assign(m,{fx:GS_AX+(Math.random()-.5)*14,fz:GS_AZ-GS_R+1.5}); // (the finish is all the way across the arena)
  gsSay(`${game.name}! ${game.rules}`);
}
const gsAlive=m=>m.players.filter(p=>!m.out.includes(p));
// where each player starts a mini game (racers line up on the far side, so it's a real race)
function gsStartSpot(type,i,n){return type==='race'?[(i-1.5)*3,GS_R-1.5]:type==='lever'?[(i-((n||4)-1)/2)*2.4,6.5]:GS_ARENA_START[i];}
function gsKnockOut(m,pid){if(m.out.includes(pid))return;m.out.push(pid);const c=GS.cpus[pid];if(c){const i=GS.cont.findIndex(x=>x.pid===pid);Object.assign(c,{x:GS_CAGE.x+(i%2-.5)*2,z:GS_CAGE.z+((i>>1)-.5)*2});}}
function gsMiniHost(dt){
  const H=GS,m=H.mini;m.t+=dt;
  if(m.ph==='intro'){if(m.t>5){m.ph='go';m.t=0;if(m.type==='lever')gsLeverRound(m);}return;}
  if(m.ph==='done'){ // 🟡 everyone who lost: Golden Keevy comes out and chases them down
    for(const c of m.chase||[]){
      if(c.caught)continue;const p=gsWho(c.pid);if(!p)continue;
      const dx=p.x-c.gx,dz=p.z-c.gz,d=Math.hypot(dx,dz)||1,sp=(4.2+m.t*.35)*dt;c.gx+=dx/d*sp;c.gz+=dz/d*sp;c.yaw=Math.atan2(dx,dz);
      if(d<1.1){c.caught=true;c.ct=m.t;}
      const cpu=H.cpus[c.pid];if(cpu&&!c.caught){const fx=cpu.x-c.gx,fz=cpu.z-c.gz,fd=Math.hypot(fx,fz)||1;cpu.x+=fx/fd*3.6*dt;cpu.z+=fz/fd*3.6*dt;cpu.yaw=Math.atan2(-fx,-fz);cpu.moving=true;
        cpu.x=Math.max(GS_AX-GS_R+.5,Math.min(GS_AX+GS_R-.5,cpu.x));cpu.z=Math.max(GS_AZ-GS_R+.5,Math.min(GS_AZ+GS_R-.5,cpu.z));}
    }
    const allCaught=(m.chase||[]).every(c=>c.caught);
    if(m.t>(m.chase&&m.chase.length?9:3.5)||(allCaught&&m.t>3&&m.chase.every(c=>m.t-c.ct>1.5))){H.ph='result';H.t=0;}
    return;}
  const alive=gsAlive(m),solo=m.players.length===1;
  const pos=pid=>gsWho(pid)||{x:GS_AX,z:GS_AZ};
  // CPU contestants play too
  for(const pid of alive){const c=H.cpus[pid];if(c)gsCpuMini(c,m,dt,pid);}
  const finish=w=>{m.ph='done';m.t=0;m.winners=w;w.forEach(pid=>{const c=H.cont.find(x=>x.pid===pid);if(c)c.score++;});
    // the losers go back into the arena... and a Golden Keevy for each of them comes out of the far corner
    m.chase=m.players.filter(p=>!w.includes(p)).map((pid,i)=>{const s=GS_ARENA_START[i%4],cpu=H.cpus[pid];if(cpu)Object.assign(cpu,{x:GS_AX+s[0]*.5,z:GS_AZ+s[1]*.5});
      return {pid,gx:GS_AX-s[0]*1.9,gz:GS_AZ-s[1]*1.9,yaw:0,caught:false,ct:0};});
    const names=w.map(pid=>(H.cont.find(x=>x.pid===pid)||{}).name).filter(Boolean);
    gsSay(names.length?`${names.join(' and ')} ${names.length>1?'win':'wins'} ${m.name}!`:`Nobody won ${m.name}! Ouch!`);};
  if(m.type==='lever'){ // 🕹️ everyone waits in a line; on your turn you walk up and pull one lever
    const nm=pid=>(H.cont.find(c=>c.pid===pid)||{}).name||'Someone';
    if(m.smash){m.smash.t+=dt;if(m.smash.t>2.4){m.smash=null;
      const a=gsAlive(m);if(a.length<=1||solo||m.round>=6){finish(a);return;}gsLeverRound(m);gsSay(`New round! ${a.length+1} new levers... and one of them is the BLAST lever! ${nm(m.order[0])}, you're up!`);}return;}
    if(m.pull){m.pull.t+=dt;
      if(m.pull.t>1.1){const {pid,lever}=m.pull;m.pull=null;m.used.push(lever);
        if(lever===m.blast){gsKnockOut(m,pid);m.smash={lever,victims:[pid],t:0};gsSay(`Lever ${lever+1} was the BLAST lever! Giant Golden Keevy smashes ${nm(pid)}!`);}
        else{
          m.turn++;
          if(solo){ // on your own you have to survive 2 levers in a row... so the blast lever gets you about half the time
            if(m.round>=2){finish([pid]);gsSay(`Lever ${lever+1} is SAFE! ${nm(pid)} survives the Kivo's Blast!`);return;}
            gsLeverRound(m);gsSay(`Lever ${lever+1} is safe... for now! New levers! Pull another one!`);return;}
          if(m.turn>=m.order.length){gsLeverRound(m);gsSay(`Lever ${lever+1} is safe! Everybody survived that round... new levers! ${nm(m.order[0])}, you're up!`);}
          else gsSay(`Lever ${lever+1} is safe! ${nm(m.order[m.turn])}, your turn! Walk up and pull a lever!`);
        }}
      return;}
    const cur=m.order[m.turn];if(!cur||m.out.includes(cur)){m.turn++;if(m.turn>=m.order.length)gsLeverRound(m);return;}
    m.turnT-=dt;
    if(m.turnT<=0){const free=[...Array(m.levers).keys()].filter(i=>!m.used.includes(i));m.pull={pid:cur,lever:gsPk(free),t:0};} // took too long: a random lever
    return;
  }
  const limit={lasers:60,eater:30,collect:25,spotlight:22,falling:25,race:45}[m.type];
  if(m.type==='lasers'){
    m.spawnT-=dt;const speed=5+m.t*.12;
    if(m.spawnT<=0){m.spawnT=Math.max(1.1,2.6-m.t*.04);const ax=Math.random()<.5?'x':'z',dir=Math.random()<.5?1:-1;m.beams.push({ax,dir,pos:-dir*(GS_R+1),gap:(Math.random()-.5)*(GS_R*2-4),gw:3.2,sp:speed});}
    for(let i=m.beams.length-1;i>=0;i--){const b=m.beams[i],old=b.pos;b.pos+=b.dir*b.sp*dt;
      for(const pid of gsAlive(m)){const p=pos(pid),along=b.ax==='x'?p.x-GS_AX:p.z-GS_AZ,across=b.ax==='x'?p.z-GS_AZ:p.x-GS_AX;
        if((along-old)*(along-b.pos)<=0&&Math.abs(across-b.gap)>b.gw/2)gsKnockOut(m,pid);}
      if(Math.abs(b.pos)>GS_R+2)m.beams.splice(i,1);}
  }
  else if(m.type==='eater'){
    let tg=null,bd=1e9;for(const pid of alive){const p=pos(pid),d=Math.hypot(p.x-m.ex,p.z-m.ez);if(d<bd){bd=d;tg=p;}}
    if(tg){const dx=tg.x-m.ex,dz=tg.z-m.ez,d=Math.hypot(dx,dz)||1,sp=(3.1+m.t*.05)*dt;m.ex+=dx/d*sp;m.ez+=dz/d*sp;m.eyaw=Math.atan2(dx,dz);m.emv=true;}
    for(const pid of alive){const p=pos(pid);if(Math.hypot(p.x-m.ex,p.z-m.ez)<1.2)gsKnockOut(m,pid);}
  }
  else if(m.type==='collect'){
    m.nextItem-=dt;if(m.nextItem<=0&&m.items.length<10){m.nextItem=.6;m.items.push({id:(m.itemN=(m.itemN||0)+1),x:GS_AX+(Math.random()-.5)*(GS_R*2-2),z:GS_AZ+(Math.random()-.5)*(GS_R*2-2)});}
    for(const pid of alive){const p=pos(pid);for(let i=m.items.length-1;i>=0;i--){const it=m.items[i];if(Math.hypot(p.x-it.x,p.z-it.z)<1){m.items.splice(i,1);m.sc[pid]=(m.sc[pid]||0)+1;}}}
  }
  else if(m.type==='spotlight'){
    m.sx+=m.vx*dt;m.sz+=m.vz*dt;if(Math.abs(m.sx-GS_AX)>GS_R-3){m.vx*=-1;m.sx=GS_AX+Math.sign(m.sx-GS_AX)*(GS_R-3);}if(Math.abs(m.sz-GS_AZ)>GS_R-3){m.vz*=-1;m.sz=GS_AZ+Math.sign(m.sz-GS_AZ)*(GS_R-3);}
    if(Math.random()<dt*.4){const a=Math.random()*6.28,s=2+m.t*.08;m.vx=Math.cos(a)*s;m.vz=Math.sin(a)*s;}
    for(const pid of alive){const p=pos(pid);if(Math.hypot(p.x-m.sx,p.z-m.sz)<2.5)m.sc[pid]=(m.sc[pid]||0)+dt;}
  }
  else if(m.type==='falling'){
    m.spawnT-=dt;if(m.spawnT<=0){m.spawnT=Math.max(.18,.55-m.t*.02);
      const near=alive.length&&Math.random()<.7?pos(gsPk(alive)):null; // most fall right on top of you
      m.drops.push({x:near?near.x+(Math.random()-.5)*1.5:GS_AX+(Math.random()-.5)*(GS_R*2-2),z:near?near.z+(Math.random()-.5)*1.5:GS_AZ+(Math.random()-.5)*(GS_R*2-2),t:0});}
    for(let i=m.drops.length-1;i>=0;i--){const d=m.drops[i];d.t+=dt*(1+m.t*.02); // they fall faster as it goes on
      if(d.t>=1.4&&!d.hit){d.hit=1;for(const pid of gsAlive(m)){const p=pos(pid);if(Math.hypot(p.x-d.x,p.z-d.z)<1.35)gsKnockOut(m,pid);}}
      if(d.t>2.2)m.drops.splice(i,1);}
  }
  else if(m.type==='race'){for(const pid of alive){const p=pos(pid);if(Math.hypot(p.x-m.fx,p.z-m.fz)<1.4){finish([pid]);return;}}}
  // who won?
  const a=gsAlive(m);
  if(['lasers','eater','falling'].includes(m.type)){
    if(!solo&&a.length<=1){finish(a.length?a:m.out.slice(-1));return;}  // last one standing (or the last one knocked out)
    if(solo&&!a.length){finish([]);return;}
  }
  if(m.t>limit){
    if(['collect','spotlight'].includes(m.type)){const best=Math.max(...m.players.map(p=>m.sc[p]||0));finish(best>0?m.players.filter(p=>(m.sc[p]||0)===best):[]);}
    else finish(a);
  }
}
function gsLeverRound(m){
  m.round++;const a=gsAlive(m);m.levers=Math.max(3,a.length+1);m.blast=(Math.random()*m.levers)|0;m.used=[];m.order=a.slice();m.turn=0;m.turnT=25;m.pull=null;
}
// where you wait in line for the levers, and where each lever is
const gsLineSpot=(m,pid)=>{const i=Math.max(0,m.players.indexOf(pid)),n=m.players.length;return [GS_AX+(i-(n-1)/2)*2.4,GS_AZ+6.5];};
const gsLeverX=(m,i)=>GS_AX+(i-(m.levers-1)/2)*3;
const GS_LEVER_Z=GS_AZ-3;
// CPU contestants in mini games
function gsCpuMini(c,m,dt,pid){
  let tx=c.x,tz=c.z,sp=3.3;
  if(m.ph!=='go')return;
  // CPUs aren't perfect: they wobble off target, sometimes freeze up for a moment, and they're slower than a sprinting player
  const sk=c.skill!=null?c.skill:.5;
  if(Math.random()<dt*.8){c.errX=(Math.random()-.5)*(1-sk)*5;c.errZ=(Math.random()-.5)*(1-sk)*5;}
  if(c.hes>0){c.hes-=dt;c.moving=false;return;}
  if(m.type!=='lever'&&Math.random()<dt*(1-sk)*.6){c.hes=.4+Math.random()*.7;return;}
  if(m.type==='lever'){ // wait in line, and on my turn walk up to a lever and pull it
    const myTurn=m.order[m.turn]===pid&&!m.pull&&!m.smash;
    if(myTurn){
      if(c.leverPick==null||m.used.includes(c.leverPick)||c.leverRound!==m.round+'.'+m.turn){const free=[...Array(m.levers).keys()].filter(i=>!m.used.includes(i));c.leverPick=gsPk(free);c.leverRound=m.round+'.'+m.turn;}
      tx=gsLeverX(m,c.leverPick);tz=GS_LEVER_Z+1.1;sp=2.6;
      if(Math.hypot(tx-c.x,tz-c.z)<.5){m.pull={pid,lever:c.leverPick,t:0};c.leverPick=null;return;}
    } else {const s=gsLineSpot(m,pid);tx=s[0];tz=s[1];sp=2.6;}
  }
  if(m.type==='lasers'){const b=m.beams.reduce((best,b)=>{const p=b.ax==='x'?c.x-GS_AX:c.z-GS_AZ,dd=(p-b.pos)*b.dir;return dd>0&&(!best||dd<best.dd)?{b,dd}:best;},null);
    // only notices a laser wall when it's fairly close, and aims for the gap a bit sloppily
    if(b&&b.dd<6+sk*8){const g=b.b.gap+c.errX*.7;if(b.b.ax==='x'){tz=GS_AZ+g;tx=c.x;}else{tx=GS_AX+g;tz=c.z;}sp=2.6+sk*1.4;}}
  else if(m.type==='eater'){const dx=c.x-m.ex,dz=c.z-m.ez,d=Math.hypot(dx,dz)||1;tx=c.x+dx/d*5+(GS_AX-c.x)*.15+c.errX;tz=c.z+dz/d*5+(GS_AZ-c.z)*.15+c.errZ;sp=2.6+sk*1.1;}
  else if(m.type==='collect'){ // goes for a nearby item, not always the very best one
    if(!c.goal||!m.items.includes(c.goal)){const near=m.items.slice().sort((a,b)=>Math.hypot(a.x-c.x,a.z-c.z)-Math.hypot(b.x-c.x,b.z-c.z));c.goal=near[Math.random()<sk?0:Math.min(near.length-1,1+((Math.random()*2)|0))];}
    if(c.goal){tx=c.goal.x;tz=c.goal.z;}sp=2.5+sk*1.2;}
  else if(m.type==='spotlight'){tx=m.sx+c.errX*1.2+Math.sin(m.t+pid.length)*1.4;tz=m.sz+c.errZ*1.2+Math.cos(m.t*1.3+pid.length)*1.4;sp=2.4+sk*1.2;}
  else if(m.type==='falling'){let fx=0,fz=0;for(const d of m.drops){if(d.t<1.4*(1-sk*.6))continue; // reacts late to the red shadows
      const dx=c.x-d.x,dz=c.z-d.z,dd=Math.hypot(dx,dz);if(dd<2.6){fx+=dx/(dd+.1);fz+=dz/(dd+.1);}}tx=c.x+fx*3+c.errX*.3;tz=c.z+fz*3+c.errZ*.3;sp=2.6+sk*1.2;}
  else if(m.type==='race'){tx=m.fx+c.errX*.5;tz=m.fz;sp=2.6+sk*1.1;} // a sprinting player (5.6) is faster
  const dx=tx-c.x,dz=tz-c.z,d=Math.hypot(dx,dz);
  if(d>.05){const mv=Math.min(d,sp*dt);c.x+=dx/d*mv;c.z+=dz/d*mv;c.yaw=Math.atan2(-dx,-dz);c.moving=true;}else c.moving=false;
  c.x=Math.max(GS_AX-GS_R+.5,Math.min(GS_AX+GS_R-.5,c.x));c.z=Math.max(GS_AZ-GS_R+.5,Math.min(GS_AZ+GS_R-.5,c.z));
}
function gsFinal(){const H=GS;H.ph='final';H.t=0;H.mini=null;H.pick=null;H.holoWhere='stage';H.kivos=[];
  H.cont.forEach(c=>{if(c.cpu){const s=GS_SLOTS[c.slot];Object.assign(GS.cpus[c.pid],{x:s[0],z:s[1]});}});
  gsSay("That's the end of the show! Everybody back to the stage for the results!");}
// what everyone's game needs to show the show
function gsNetState(){
  const H=GS,m=H.mini;
  return {ph:H.ph,t:+H.t.toFixed(1),cont:H.cont.map(c=>[c.pid,c.name,c.cpu,c.score,c.slot]),
    cpu:Object.entries(H.cpus).map(([pid,c])=>[pid,+c.x.toFixed(2),+c.z.toFixed(2),+(c.yaw||0).toFixed(2),c.moving?1:0]),
    kv:H.kivos.map(k=>[+k.x.toFixed(2),+k.z.toFixed(2),+k.y.toFixed(2),+(k.yaw||0).toFixed(2)]),
    holo:[+H.holo[0].toFixed(2),+H.holo[1].toFixed(2)],say:H.say,spawns:H.spawns,minis:H.minis,
    pick:H.pick?{by:H.pick.by,n:H.pick.game.n,name:H.pick.game.name,rules:H.pick.game.rules,t:+H.pick.t.toFixed(1)}:null,
    mini:m?{id:m.id,type:m.type,name:m.name,theme:m.theme,ph:m.ph,t:+m.t.toFixed(1),players:m.players,out:m.out,winners:m.winners,sc:m.sc,
      levers:m.levers,round:m.round,cur:m.order?m.order[m.turn]||null:null,used:m.used||null,turnT:m.turnT!=null?Math.ceil(m.turnT):null,
      pull:m.pull?{pid:m.pull.pid,lever:m.pull.lever,t:+m.pull.t.toFixed(2)}:null,
      chase:m.chase?m.chase.map(c=>[c.pid,+c.gx.toFixed(2),+c.gz.toFixed(2),+c.yaw.toFixed(2),c.caught?1:0]):null,smash:m.smash?{lever:m.smash.lever,victims:m.smash.victims,t:+m.smash.t.toFixed(2)}:null,
      beams:m.beams?m.beams.map(b=>[b.ax,b.dir,+b.pos.toFixed(2),+b.gap.toFixed(2),b.gw]):null,ex:m.ex,ez:m.ez,eyaw:m.eyaw,
      items:m.items?m.items.map(i=>[i.id,+i.x.toFixed(2),+i.z.toFixed(2)]):null,sx:m.sx,sz:m.sz,drops:m.drops?m.drops.map(d=>[+d.x.toFixed(2),+d.z.toFixed(2),+d.t.toFixed(2)]):null,fx:m.fx,fz:m.fz}:null};
}
// a player picked who to play with / which lever
function gsGotPick(pid,list){
  const P2=GS.pick;if(!P2||P2.by!==pid||P2.chosen)return;
  const valid=(Array.isArray(list)?list:[]).filter(p=>p!==pid&&GS.cont.some(c=>c.pid===p));
  if(valid.length===P2.game.n-1)P2.chosen=valid;
}
function gsGotLever(pid,i){
  const m=GS.mini;if(!m||m.type!=='lever'||m.smash||m.pull||m.ph!=='go'||m.order[m.turn]!==pid)return; // only on your turn
  i=Math.max(0,Math.min(m.levers-1,i|0));if(m.used.includes(i))return;
  const p=gsWho(pid);if(p&&(Math.abs(p.z-GS_LEVER_Z)>3.5||Math.abs(p.x-gsLeverX(m,i))>2.2))return; // you have to walk up to that lever first
  m.pull={pid,lever:i,t:0};
}
// ── everyone's game: show the show ──
function gsView(){return worldBrain()?GS.snap:GS.net;}
function gsMyRole(v){if(GS_WATCH)return null;return v&&v.cont?v.cont.find(c=>c[0]===myPid()):null;}
function gsTick(dt){
  if(worldBrain()&&S.running)gsHost(dt);
  const v=gsView();if(!v)return;
  const me=gsMyRole(v),t=clock.elapsedTime;
  gsHearSay(v.say);
  // send me to the right place when the show moves on
  const m=v.mini,inMini=m&&me&&m.players.includes(me[0]),out=inMini&&m.out.includes(me[0]);
  const chased=!!(m&&me&&m.ph==='done'&&m.chase&&m.chase.some(c=>c[0]===me[0]));
  const key=v.ph+'|'+(m?m.id:0)+'|'+(out?1:0)+'|'+(GS_WATCH?1:0)+'|'+(chased?'c':'');
  if(key!==GS.placed){GS.placed=key;
    GS.cageCam=0;const ccl=document.getElementById('gs-cagecam');if(ccl)ccl.style.display='none';
    if(chased){const i=m.chase.findIndex(c=>c[0]===me[0]),s=GS_ARENA_START[i%4];P.x=GS_AX+s[0]*.5;P.z=GS_AZ+s[1]*.5;P.yaw=Math.atan2(s[0],s[1]);P.pitch=0;} // back into the arena: RUN!
    else gsPlaceMe(v,me,m,inMini,out);}
  // the hologram host
  const atArena=v.ph==='mini'||v.ph==='result';
  if(GS.holoM){const hx=atArena?GS_AX+Math.sin(t*.4)*4:v.holo[0],hz=atArena?GS_AZ-GS_R-1.5:v.holo[1];
    GS.holoM.position.set(hx,floorH(hx,hz)+Math.sin(t*2)*.04,hz);GS.holoM.rotation.y=Math.PI+Math.sin(t*.5)*.4;
    GS.holoM.traverse(o=>{if(o.material&&o.material.transparent&&!o.isSprite)o.material.opacity=.45+Math.random()*.15;});}
  // CPU contestants
  for(const [pid,x,z,yaw,mv] of v.cpu){
    let av=GS.models.cpu[pid];const c=v.cont.find(c=>c[0]===pid);
    if(!av){av=buildGuardAvatar(pid,c?c[1]:'CPU',null,[0xcc3344,0x33aa55,0x3366cc,0xccaa22][(c?c[4]:0)%4]);scene.add(av);GS.models.cpu[pid]=av;av.userData.ph=Math.random()*6;}
    const k=Math.min(1,dt*10);av.position.x+=(x-av.position.x)*k;av.position.z+=(z-av.position.z)*k;if(Math.hypot(x-av.position.x,z-av.position.z)>5){av.position.x=x;av.position.z=z;}
    av.position.y=(gsInCage(av.position.x,av.position.z)?GS_CAGE_Y:floorH(av.position.x,av.position.z))+(mv?Math.abs(Math.sin(t*10+av.userData.ph))*.06:0);av.rotation.y=yaw;
    const smashed=m&&m.smash&&m.smash.victims.includes(pid)&&m.smash.t>1;av.scale.y=smashed?.15:1;
  }
  // Golden Kivos
  while(GS.models.kivo.length<v.kv.length){const k=gsKivo();scene.add(k);GS.models.kivo.push(k);}
  GS.models.kivo.forEach((k,i)=>{const d=v.kv[i];k.visible=!!d;if(d){const kk=Math.min(1,dt*10);k.position.x+=(d[0]-k.position.x)*kk;k.position.z+=(d[1]-k.position.z)*kk;if(Math.hypot(d[0]-k.position.x,d[1]-k.position.z)>4){k.position.x=d[0];k.position.z=d[1];}k.position.y=floorH(k.position.x,k.position.z)+d[2];k.rotation.y=d[3];}});
  gsMiniView(v,dt,t,me);
  gsUi(v,me);
  gsArenaLook(Math.hypot(camera.position.x-GS_AX,camera.position.z-GS_AZ)<70);
  if(v.ph==='over'&&!GS.ended){GS.ended=true;setTimeout(()=>gsEndScreen(v,me),400);}
}
function gsPlaceMe(v,me,m,inMini,out){
  const set=(x,z,yaw)=>{P.x=x;P.z=z;P.yaw=yaw;P.pitch=0;};
  if(GS_WATCH||!me){ // watching: the chair on the stage, or the bleachers at the arena
    GS.drone=false;
    if(v.ph==='mini'||v.ph==='result')set(GS_BLEACH.x,GS_BLEACH.z+1,0);else set(GS_CHAIR[0],GS_CHAIR[1],0); // (yaw 0 = looking straight at the stage)
    return;
  }
  const slot=me[4];
  if(v.ph==='intro'||v.ph==='final'||v.ph==='wait'){const s=GS_SLOTS[slot];set(s[0],s[1],0);}
  else if(v.ph==='hunt'&&v.spawns&&v.spawns[slot]){const s=v.spawns[slot];set(s[0],s[1],Math.random()*6.28);}
  else if(v.ph==='mini'){
    if(inMini&&!out){const i=m.players.indexOf(me[0]),s=gsStartSpot(m.type,i,m.players.length);set(GS_AX+s[0],GS_AZ+s[1],m.type==='race'||m.type==='lever'?0:Math.atan2(s[0],s[1]));}
    else set(GS_CAGE.x+(slot%2-.5)*2,GS_CAGE.z+((slot>>1)-.5)*2,-Math.PI/2); // the cage, facing the arena
  }
}
// how you move during the show (returns true if the show is steering you)
function gsMove(dt){
  if(!GS)return false;const v=gsView();if(!v)return false;
  const me=gsMyRole(v),m=v.mini;
  let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw),len=Math.hypot(f,s)||1;
  if(GS_WATCH||!me){ // 🎬 watching
    if(GS.drone){const up=(keys.Space?1:0)-((keys.ShiftLeft||keys.ShiftRight)?1:0),sp=9*dt;
      P.x+=(fx*f+rx*s)/len*sp;P.z+=(fz*f+rz*s)/len*sp;GS.droneY=Math.max(.6,Math.min(30,GS.droneY+up*6*dt));
      camera.position.set(P.x,GS.droneY,P.z);}
    else{const arena=v.ph==='mini'||v.ph==='result';camera.position.set(P.x,(arena?2.2:floorH(P.x,P.z)+1.25),P.z);}
    camera.rotation.set(P.pitch,P.yaw,0);return true;
  }
  if(v.ph==='hunt')return false; // free to run around the pizzeria
  // 🟡 you lost: run from Golden Keevy!
  const myChase=v.ph==='mini'&&m&&m.ph==='done'&&m.chase&&m.chase.find(c=>c[0]===me[0]);
  if(myChase){
    if(!myChase[4]){const run=(keys.ShiftLeft||keys.ShiftRight)&&P.stam>0&&(f||s),spd=(run?5.6:3.2)*dt;
      if(run){P.stam-=dt/4.5;if(P.stam<0)P.stam=0;}else P.stam=Math.min(1,P.stam+dt/6);
      if(f||s){P.x+=(fx*f+rx*s)/len*spd;P.z+=(fz*f+rz*s)/len*spd;}
      P.x=Math.max(GS_AX-GS_R+.4,Math.min(GS_AX+GS_R-.4,P.x));P.z=Math.max(GS_AZ-GS_R+.4,Math.min(GS_AZ+GS_R-.4,P.z));}
    camera.position.set(P.x,myChase[4]?.6:1.6,P.z);camera.rotation.set(P.pitch,P.yaw,myChase[4]?.5:0);return true;
  }
  const caged=v.ph==='mini'&&m&&(!m.players.includes(me[0])||m.out.includes(me[0]));
  const lever=v.ph==='mini'&&m&&m.type==='lever'&&m.ph==='go'&&!caged,myTurn=lever&&m.cur===me[0]&&!m.pull&&!m.smash;
  const frozen=v.ph!=='mini'||!m||m.ph!=='go'||(lever&&!myTurn);
  if(lever&&!myTurn){const s=gsLineSpot(m,me[0]),k=Math.min(1,dt*3);P.x+=(s[0]-P.x)*k;P.z+=(s[1]-P.z)*k;} // wait your turn in the line
  if(!frozen||caged){
    const run=(keys.ShiftLeft||keys.ShiftRight)&&P.stam>0&&(f||s),spd=(run?5.6:3.2)*dt;
    if(run){P.stam-=dt/4.5;if(P.stam<0)P.stam=0;}else P.stam=Math.min(1,P.stam+dt/6);
    if(f||s){P.x+=(fx*f+rx*s)/len*spd;P.z+=(fz*f+rz*s)/len*spd;}
    if(caged){P.x=Math.max(GS_CAGE.x-2.1,Math.min(GS_CAGE.x+2.1,P.x));P.z=Math.max(GS_CAGE.z-2.1,Math.min(GS_CAGE.z+2.1,P.z));}
    else{P.x=Math.max(GS_AX-GS_R+.4,Math.min(GS_AX+GS_R-.4,P.x));P.z=Math.max(GS_AZ-GS_R+.4,Math.min(GS_AZ+GS_R-.4,P.z));}
  }
  const smashed=m&&m.smash&&m.smash.victims.includes(me[0])&&m.smash.t>1;
  // 📺 in the cage: F follows the players in the game (racing the CPUs and everything)
  if(caged&&GS.cageCam>0){
    const list=gsPlayersInGame(v,m);
    if(!list.length){GS.cageCam=0;}
    else{const tg=list[(GS.cageCam-1)%list.length],dx=tg.x-GS_CAGE.x,dz=tg.z-GS_CAGE.z,d=Math.hypot(dx,dz)||1;
      const cx=tg.x-dx/d*5,cz=tg.z-dz/d*5;GS.ccx=GS.ccx==null?cx:GS.ccx+(cx-GS.ccx)*Math.min(1,dt*4);GS.ccz=GS.ccz==null?cz:GS.ccz+(cz-GS.ccz)*Math.min(1,dt*4);
      camera.position.set(GS.ccx,4.2,GS.ccz);camera.lookAt(tg.x,.8,tg.z);
      const lbl=document.getElementById('gs-cagecam');if(lbl)lbl.textContent=`📺 Following ${tg.name} · F = next`;return true;}
  }
  camera.position.set(P.x,(caged&&gsInCage(P.x,P.z)?GS_CAGE_Y:floorH(P.x,P.z))+(smashed?.35:1.6),P.z);camera.rotation.set(P.pitch,P.yaw,smashed?.4:0);
  return true;
}
// everyone still playing in the mini game (people and CPUs), for the cage's follow camera
function gsPlayersInGame(v,m){
  if(!m)return [];const out=[];
  for(const pid of m.players){if(m.out.includes(pid))continue;const c=v.cont.find(c=>c[0]===pid);
    const cp=v.cpu.find(x=>x[0]===pid);if(cp){out.push({name:c?c[1]:'CPU',x:cp[1],z:cp[2]});continue;}
    const g=(MODE==='host'?coopGuardsMap[pid]:coopRemote[pid]);if(g)out.push({name:g.name,x:g.x,z:g.z});}
  return out;
}
// the mini game things everyone can see
function gsClearMiniModels(){const mm=GS&&GS.models.mini;if(!mm)return;for(const k in mm){const o=mm[k];if(Array.isArray(o))o.forEach(x=>scene.remove(x));else if(o)scene.remove(o);}GS.models.mini={};}
function gsMiniView(v,dt,t,me){
  const m=v.mini,mm=GS.models.mini;
  if(!m){if(Object.keys(mm).length)gsClearMiniModels();return;}
  if(mm.id!==m.id){gsClearMiniModels();GS.models.mini={id:m.id};gsBanner(`🎲 ${m.name}`,'#ffcc33',3500);}
  const M2=GS.models.mini;
  if(m.type==='lever'){
    if(!M2.levers||M2.levers.length!==m.levers){(M2.levers||[]).forEach(o=>scene.remove(o));M2.levers=[];
      for(let i=0;i<m.levers;i++){const g=new THREE.Group(),x=gsLeverX(m,i);g.position.set(x,0,GS_LEVER_Z);
        mesh(G.box(1.2,1.2,.8),new THREE.MeshStandardMaterial({color:0x3a3a44,metalness:.7,roughness:.3}),0,.6,0,g);
        const arm=new THREE.Group();arm.position.set(0,1.2,0);g.add(arm);mesh(G.cyl(.06,.06,1.1,8),new THREE.MeshStandardMaterial({color:0xcccccc,metalness:.8}),0,.55,0,arm);
        mesh(G.sph(.17,12),new THREE.MeshStandardMaterial({color:[0xff3355,0x33aaff,0x33dd66,0xffcc33,0xcc66ff][i%5],roughness:.3}),0,1.12,0,arm);arm.rotation.x=-.5;g.userData.arm=arm;
        const num=gsSign(String(i+1),1.2,.6);num.position.set(0,1.5,.45);num.scale.set(.5,.8,1);g.add(num);
        scene.add(g);M2.levers.push(g);}}
    M2.levers.forEach((g,i)=>{const used=(m.used||[]).includes(i),pulling=m.pull&&m.pull.lever===i;
      g.userData.arm.rotation.x=used||(m.smash&&m.smash.lever===i)?.6:pulling?-.5+Math.min(1,m.pull.t/.5)*1.1:-.5;
      const ball=g.userData.arm.children[1];if(ball&&ball.material){if(!ball.userData.c)ball.userData.c=ball.material.color.getHex();ball.material.color.setHex(used?0x555555:ball.userData.c);}});
    if(m.pull&&GS.lastPull!==m.id+'.'+m.round+'.'+m.pull.lever){GS.lastPull=m.id+'.'+m.round+'.'+m.pull.lever;beep(220,.15,'square',.18);setTimeout(()=>beep(160,.25,'sawtooth',.15),350);}
    if(!M2.giant){M2.giant=buildAnimatronic('golden');M2.giant.scale.setScalar(4.2);M2.giant.visible=false;scene.add(M2.giant);}
    if(m.smash&&m.smash.victims.length){const k=Math.min(1,m.smash.t/.6);M2.giant.visible=true;M2.giant.position.set(gsLeverX(m,m.smash.lever),22-k*22,GS_LEVER_Z+1.2);M2.giant.rotation.y=0;
      if(m.smash.t>.6&&!M2.boomed){M2.boomed=m.smash.t;beep(60,.4,'sawtooth',.35);gpRumble(400,1,1);}}
    else{M2.giant.visible=false;M2.boomed=0;}
  }
  // 🟡 Golden Keevys chasing everyone who lost
  if(m.chase&&m.chase.length){
    M2.goldens=M2.goldens||[];
    while(M2.goldens.length<m.chase.length){const g=buildAnimatronic('golden');g.scale.setScalar(1.15);scene.add(g);M2.goldens.push(g);}
    M2.goldens.forEach((g,i)=>{const c=m.chase[i];g.visible=!!c;if(!c)return;
      const k=Math.min(1,dt*10);if(!g.userData.placed){g.position.set(c[1],0,c[2]);g.userData.placed=1;}
      g.position.x+=(c[1]-g.position.x)*k;g.position.z+=(c[2]-g.position.z)*k;g.rotation.y=c[3];
      animModel(g,dt,!c[4],12,!!c[4]);if(g.userData.eyeMat)g.userData.eyeMat.emissiveIntensity=3;});
  }
  if(m.type==='lasers'){
    M2.beams=M2.beams||[];
    while(M2.beams.length<(m.beams||[]).length){const g=new THREE.Group(),mat=new THREE.MeshBasicMaterial({color:0xff2244,transparent:true,opacity:.85});
      g.userData.a=mesh(G.box(1,.7,.18),mat,0,.5,0,g);g.userData.b=mesh(G.box(1,.7,.18),mat,0,.5,0,g);scene.add(g);M2.beams.push(g);}
    M2.beams.forEach((g,i)=>{const b=(m.beams||[])[i];g.visible=!!b;if(!b)return;const [ax,dir,pos,gap0,gw]=b,gap=ax==='x'?-gap0:gap0; // (turned sideways, the gap flips)
      const l1=gap-gw/2+GS_R,l2=GS_R-(gap+gw/2);
      g.userData.a.scale.x=Math.max(.01,l1);g.userData.b.scale.x=Math.max(.01,l2);
      g.userData.a.position.x=-GS_R+l1/2;g.userData.b.position.x=GS_R-l2/2;
      if(ax==='x'){g.rotation.y=Math.PI/2;g.position.set(GS_AX+pos,0,GS_AZ);}else{g.rotation.y=0;g.position.set(GS_AX,0,GS_AZ+pos);}});
  }
  if(m.type==='eater'){if(!M2.eater){M2.eater=buildAnimatronic('eater');M2.eater.scale.setScalar(1.4);scene.add(M2.eater);}
    M2.eater.position.set(m.ex,0,m.ez);M2.eater.rotation.y=m.eyaw||0;animModel(M2.eater,dt,m.ph==='go',10,true);}
  if(m.type==='collect'){
    M2.items=M2.items||{};const seen={};
    for(const [id,x,z] of m.items||[]){seen[id]=1;let o=M2.items[id];
      if(!o){o=gsItemModel(m.theme);scene.add(o);M2.items[id]=o;}o.position.set(x,.5+Math.sin(t*3+id)*.15,z);o.rotation.y=t*2+id;}
    for(const id in M2.items)if(!seen[id]){scene.remove(M2.items[id]);delete M2.items[id];if(m.ph==='go')beep(1200,.04,'square',.08);}
  }
  if(m.type==='spotlight'){if(!M2.spot){M2.spot=new THREE.Group();mesh(new THREE.RingGeometry(2.3,2.6,40),new THREE.MeshBasicMaterial({color:0xffee88,side:THREE.DoubleSide}),0,.05,0,M2.spot).rotation.x=-Math.PI/2;
      mesh(new THREE.CylinderGeometry(.6,2.5,9,24,1,true),new THREE.MeshBasicMaterial({color:0xfff2b0,transparent:true,opacity:.18,side:THREE.DoubleSide,depthWrite:false}),0,4.5,0,M2.spot);scene.add(M2.spot);}
    M2.spot.position.set(m.sx,0,m.sz);}
  if(m.type==='falling'){
    M2.drops=M2.drops||[];
    while(M2.drops.length<(m.drops||[]).length){const g=new THREE.Group();g.userData.sh=mesh(new THREE.CircleGeometry(1.2,24),new THREE.MeshBasicMaterial({color:0xff2222,transparent:true,opacity:.5}),0,.04,0,g);g.userData.sh.rotation.x=-Math.PI/2;
      g.userData.obj=gsItemModel(m.theme,true);g.add(g.userData.obj);scene.add(g);M2.drops.push(g);}
    M2.drops.forEach((g,i)=>{const d=(m.drops||[])[i];g.visible=!!d;if(!d)return;const [x,z,dt2]=d;g.position.set(x,0,z);
      g.userData.sh.scale.setScalar(.3+Math.min(1,dt2/1.4)*.7);g.userData.obj.position.y=Math.max(.4,14-(dt2/1.4)*14);g.userData.obj.visible=dt2>.6;});
  }
  if(m.type==='race'){if(!M2.finish){M2.finish=new THREE.Group();mesh(G.cyl(1.3,1.3,.12,24),new THREE.MeshStandardMaterial({color:0xffcc33,emissive:0xaa7700,emissiveIntensity:.8,metalness:.6}),0,.06,0,M2.finish);
      mesh(G.cyl(.05,.05,3,6),new THREE.MeshStandardMaterial({color:0xdddddd}),0,1.5,0,M2.finish);mesh(G.box(1,.6,.04),new THREE.MeshStandardMaterial({color:0xff3355}),.5,2.7,0,M2.finish);scene.add(M2.finish);}
    M2.finish.position.set(m.fx,0,m.fz);}
}
function gsItemModel(theme,big){
  const g=new THREE.Group(),s=big?1.8:1;
  if(theme==='Gold Coin'){const c=mesh(G.cyl(.3*s,.3*s,.06*s,20),new THREE.MeshStandardMaterial({color:0xffcc33,metalness:.9,roughness:.2,emissive:0x664400}),0,0,0,g);c.rotation.x=Math.PI/2;}
  else if(theme==='Gem')mesh(new THREE.OctahedronGeometry(.3*s,0),new THREE.MeshStandardMaterial({color:0x44ddff,emissive:0x1188aa,roughness:.05}),0,0,0,g);
  else if(theme==='Star'){const st=mesh(new THREE.OctahedronGeometry(.32*s,0),new THREE.MeshStandardMaterial({color:0xffee55,emissive:0xaa8800}),0,0,0,g);st.scale.z=.35;}
  else if(theme==='Donut')mesh(new THREE.TorusGeometry(.22*s,.1*s,10,20),new THREE.MeshStandardMaterial({color:0xff88bb,roughness:.5}),0,0,0,g);
  else if(theme==='Piano'){mesh(G.box(1.6,1,.8),new THREE.MeshStandardMaterial({color:0x111111,roughness:.3}),0,0,0,g);mesh(G.box(1.4,.06,.3),new THREE.MeshStandardMaterial({color:0xffffff}),0,.53,.25,g);}
  else if(theme==='Anvil')mesh(G.box(1.2,.7,.6),new THREE.MeshStandardMaterial({color:0x55585e,metalness:.9,roughness:.4}),0,0,0,g);
  else if(theme==='Bowling Ball')mesh(G.sph(.55,16),new THREE.MeshStandardMaterial({color:0x2233aa,roughness:.15,metalness:.3}),0,0,0,g);
  else if(theme==='Cake'){mesh(G.cyl(.6,.6,.5,20),new THREE.MeshStandardMaterial({color:0xffe0f0}),0,0,0,g);mesh(G.cyl(.62,.62,.08,20),new THREE.MeshStandardMaterial({color:0xff5599}),0,.27,0,g);}
  else{const p=mesh(G.cyl(.35*s,.35*s,.05*s,3),new THREE.MeshStandardMaterial({color:0xffc94a,roughness:.6}),0,0,0,g);p.rotation.x=Math.PI/2;} // pizza slice
  return g;
}
// ── screens: picking players, picking a lever, the scoreboard ──
function gsHud(on){
  let h=document.getElementById('gs-score');
  if(!h){h=document.createElement('div');h.id='gs-score';h.style.cssText='position:fixed;top:110px;right:12px;z-index:904;min-width:170px;padding:8px 10px;border-radius:10px;border:2px solid #ffcc33;background:rgba(30,8,45,.78);color:#fff;font:bold 12px "Courier New",monospace;display:none';document.body.appendChild(h);}
  h.style.display=on?'block':'none';return h;
}
function gsUi(v,me){
  const h=gsHud(true),sorted=v.cont.slice().sort((a,b)=>b[3]-a[3]);
  h.innerHTML=`<div style="color:#ffcc33;margin-bottom:4px">🎤 GAME SHOW · ${v.minis||0}/${GS_MAX_MINIS}</div>`+sorted.map(c=>`<div>${c[0]===myPid()?'👉 ':''}${c[2]?'🤖':'🙂'} ${escHtml(c[1])} <span style="float:right;color:#ffcc33">⭐${c[3]}</span></div>`).join('')+
    (GS_WATCH||!me?`<div style="margin-top:6px;color:#9cf;font-size:11px">🎬 WATCHING · F = ${GS.drone?'back to your chair':'fly the drone'}</div>`:'');
  // 🟡 picking who plays
  const pk=document.getElementById('gs-pick')||(()=>{const d=document.createElement('div');d.id='gs-pick';d.style.cssText='position:fixed;inset:0;z-index:960;background:#000;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;font-family:"Courier New",monospace;color:#fff;padding:16px;box-sizing:border-box';document.body.appendChild(d);return d;})();
  const picking=v.ph==='pick'&&v.pick&&me&&v.pick.by===me[0];
  let html='';
  if(picking&&v.pick.n===1){ // a one-player game: just you!
    if(pk.style.display!=='flex')unlockMouse();pk.style.display='flex';
    html=`<div style="font-size:clamp(1.3rem,4vw,2.2rem);color:#ffcc33;text-shadow:0 0 14px #fa0">🟡 YOU CAUGHT A GOLDEN KIVO!</div><div style="font-size:1.1rem">Mini game: <b>${escHtml(v.pick.name)}</b></div><div style="opacity:.8;max-width:600px;text-align:center">${escHtml(v.pick.rules)}</div>
      <div style="font-size:1.05rem;color:#9cf">This one is just for YOU! Everyone else watches from the cages.</div>
      <button onmousedown="event.stopPropagation();gsPickClick(null)" ontouchstart="event.preventDefault();event.stopPropagation();gsPickClick(null)" style="padding:14px 30px;border-radius:14px;border:3px solid #ffcc33;background:#3a2a00;color:#fff;font:bold 18px 'Courier New',monospace;cursor:pointer">▶ LET'S GO! (<span class="gs-pt"></span>)</button>`;
  } else if(picking){
    if(pk.style.display!=='flex'){GS.myPicks=[];unlockMouse();}
    pk.style.display='flex';
    const need=v.pick.n-1,others=v.cont.filter(c=>c[0]!==me[0]);
    // (the buttons are only rebuilt when your picks change, not every frame, so every click counts)
    html=`<div style="font-size:clamp(1.3rem,4vw,2.2rem);color:#ffcc33;text-shadow:0 0 14px #fa0">🟡 YOU CAUGHT A GOLDEN KIVO!</div><div style="font-size:1.1rem">Mini game: <b>${escHtml(v.pick.name)}</b></div><div style="opacity:.8;max-width:600px;text-align:center">${escHtml(v.pick.rules)}</div>
      <div style="font-size:1.05rem;color:#9cf">Click ${need} ${need===1?'person':'people'} to play against you (<span class="gs-pt"></span>s) · ${GS.myPicks.length}/${need} picked</div>
      <div style="display:flex;gap:14px;flex-wrap:wrap;justify-content:center">${others.map(c=>{const on=GS.myPicks.includes(c[0]);const cid=safeId(c[0]);return `<button onmousedown="event.stopPropagation();gsPickClick('${cid}')" ontouchstart="event.preventDefault();event.stopPropagation();gsPickClick('${cid}')" style="width:150px;padding:16px 8px;border-radius:14px;border:3px solid ${on?'#ffcc33':'#555'};background:${on?'#3a2a00':'#111'};color:#fff;font:bold 14px 'Courier New',monospace;cursor:pointer"><div style="font-size:2.4rem">${c[2]?'🤖':'🙂'}</div>${escHtml(c[1])}${on?'<br>✔ PICKED':''}</button>`;}).join('')}</div>
      <div style="opacity:.6;font-size:.8rem">Everyone you don't pick watches from the cage!</div>`;
  } else if(pk.style.display==='flex'){pk.style.display='none';pk._h='';if(S.running)lockMouse();}
  if(picking){if(pk._h!==html){pk._h=html;pk.innerHTML=html;}
    const left=Math.max(0,Math.ceil((v.pick.n===1?4:14)-v.pick.t));pk.querySelectorAll('.gs-pt').forEach(s=>{if(s.textContent!==''+left)s.textContent=left;});}
  if(v.ph==='pick'&&v.pick&&!picking&&GS.lastPickMsg!==v.pick.by+v.minis){GS.lastPickMsg=v.pick.by+v.minis;const c=v.cont.find(c=>c[0]===v.pick.by);gsBanner(`🟡 ${escHtml(c?c[1]:'Someone')} caught a Golden Kivo!`,'#ffcc33',3000);}
  // 🕹️ picking a lever
  const lv=document.getElementById('gs-lever')||(()=>{const d=document.createElement('div');d.id='gs-lever';d.style.cssText='position:fixed;left:50%;bottom:70px;transform:translateX(-50%);z-index:955;display:none;gap:10px;padding:10px 14px;border-radius:14px;background:rgba(0,0,0,.75);border:2px solid #ffcc33;font-family:"Courier New",monospace;color:#fff;align-items:center';document.body.appendChild(d);return d;})();
  const m=v.mini,myTurn=m&&m.type==='lever'&&m.ph==='go'&&!m.smash&&!m.pull&&me&&m.cur===me[0];
  const near=myTurn&&Math.abs(P.z-GS_LEVER_Z)<4.5,turnKey=m&&m.id+'.'+m.round+'.'+(m.used||[]).length;
  // whose turn is it? (a shout-out when it changes)
  if(m&&m.type==='lever'&&m.ph==='go'&&m.cur&&GS.lastTurn!==turnKey){GS.lastTurn=turnKey;
    if(myTurn){gsBanner('🕹️ YOUR TURN!<br><span style="font-size:.5em">Walk up to the levers and click one!</span>','#7dff6a',3500);[660,880].forEach((f,i)=>setTimeout(()=>beep(f,.1,'square',.15),i*120));}
    else{const c=v.cont.find(c=>c[0]===m.cur);if(c)gsBanner(`🕹️ ${escHtml(c[1])}'s turn...`,'#ffcc33',2000);}}
  if(myTurn&&GS.myLever!==turnKey){ // walk right up to a lever, then CLICK (or E / tap PULL) to pull it
    lv.style.display='flex';const at=gsLeverReach(m);
    const html=at!=null?`<b style="color:#ffcc33">🕹️ LEVER ${at+1} — CLICK to pull it! (${m.turnT}s)</b><button onmousedown="event.stopPropagation();gsLeverTry()" ontouchstart="event.preventDefault();event.stopPropagation();gsLeverTry()" style="padding:10px 18px;border-radius:12px;border:3px solid #fff;background:${GS_LEVER_COLS[at%5]};color:#fff;font:900 20px Arial;cursor:pointer;text-shadow:0 0 4px #000">PULL</button>`
      :`<b style="color:#7dff6a">🕹️ YOUR TURN! Walk up to a lever (W)... (${m.turnT}s)</b>`;
    if(lv._h!==html){lv._h=html;lv.innerHTML=html;} // (only rebuilt when it changes, so clicks always land)
  }
  else if(lv.style.display==='flex'){lv.style.display='none';lv._h='';}
  // 🎯 picked to play (or off to the cage)
  if(m&&me&&GS.lastPicked!==m.id){GS.lastPicked=m.id;
    const by=v.cont.find(c=>c[0]===m.players[0]);
    if(m.players.includes(me[0])&&m.players[0]!==me[0]){gsBanner(`🎯 ${by?by[1]:'Someone'} picked YOU!`,'#7dff6a',3000);[523,784].forEach((f,i)=>setTimeout(()=>beep(f,.1,'triangle',.18),i*110));}
    else if(!m.players.includes(me[0]))gsBanner(`🔒 You weren't picked... watch from the cage!`,'#9cf',3000);}
  // results
  if(m&&m.ph==='done'&&GS.lastWin!==m.id){GS.lastWin=m.id;const names=(m.winners||[]).map(p=>(v.cont.find(c=>c[0]===p)||[])[1]).filter(Boolean);
    const iWon=me&&(m.winners||[]).includes(me[0]);gsBanner(names.length?`🏆 ${names.join(' & ')} ${names.length>1?'WIN':'WINS'}!`:'NOBODY WINS!',iWon?'#7dff6a':'#ffcc33',3500);
    if(iWon)[523,659,784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.2),i*100));}
  // 🟡 Golden Keevy is coming for you... and got you
  const myChase=m&&me&&m.ph==='done'&&m.chase&&m.chase.find(c=>c[0]===me[0]);
  if(myChase&&GS.lastChase!==m.id){GS.lastChase=m.id;setTimeout(()=>gsBanner('🟡 YOU LOST...<br><span style="font-size:.55em">GOLDEN KEEVY IS COMING! RUN!</span>','#ffcc33',3000),1200);beep(110,.5,'sawtooth',.2,70);}
  if(myChase&&myChase[4]&&GS.lastGot!==m.id){GS.lastGot=m.id;gsBanner('🟡 GOLDEN KEEVY GOT YOU!','#ffcc33',2500);
    crFlash('rgba(255,204,51,.9)',700);beep(80,.4,'sawtooth',.3);gpRumble(400,1,1);}
  if(m&&me&&m.out.includes(me[0])&&GS.lastOut!==m.id){GS.lastOut=m.id;gsBanner('💥 YOU\'RE OUT! Off to the cage...','#ff5566',2500);beep(150,.3,'sawtooth',.2);}
}
function gsPickClick(pid){
  const v=gsView();if(!v||!v.pick)return;const need=v.pick.n-1;
  if(pid===null){if(worldBrain())gsGotPick(myPid(),[]);else coopToHost({type:'GS_PICK',list:[]});return;} // the one-player LET'S GO button
  const i=GS.myPicks.indexOf(pid);if(i>=0)GS.myPicks.splice(i,1);else{GS.myPicks.push(pid);if(GS.myPicks.length>need)GS.myPicks.shift();}
  beep(700,.05,'square',.1);
  if(GS.myPicks.length===need){if(worldBrain())gsGotPick(myPid(),GS.myPicks.slice());else coopToHost({type:'GS_PICK',list:GS.myPicks.slice()});}
  gsUi(v,gsMyRole(v));
}
// which lever you're standing right in front of (on your turn), or null
const GS_LEVER_COLS=['#ff3355','#33aaff','#33dd66','#ffcc33','#cc66ff'];
function gsLeverReach(m){
  if(!m||m.type!=='lever'||m.ph!=='go'||m.pull||m.smash||m.cur!==myPid())return null;
  if(Math.abs(P.z-(GS_LEVER_Z+1.1))>1.7)return null;
  let best=null,bd=1.4;for(let i=0;i<m.levers;i++){if((m.used||[]).includes(i))continue;const d=Math.abs(P.x-gsLeverX(m,i));if(d<bd){bd=d;best=i;}}
  return best;}
// clicking while standing at a lever pulls it
function gsLeverTry(){const v=gsView();if(!v||v.ph!=='mini'||!v.mini||v.mini.type!=='lever'||v.mini.cur!==myPid())return false;
  const i=gsLeverReach(v.mini);if(i==null){toast('🕹️ Walk right up to a lever first!',1500);return true;}
  gsLeverClick(i);return true;}
function gsLeverClick(i){const v=gsView();if(!v||!v.mini)return;
  if(v.mini.cur!==myPid())return;
  if(gsLeverReach(v.mini)!==i){toast('🕹️ Walk up to that lever first!',1800);return;} // (you have to go up to it)
  GS.myLever=v.mini.id+'.'+v.mini.round+'.'+(v.mini.used||[]).length;beep(500,.08,'square',.15);
  if(worldBrain())gsGotLever(myPid(),i);else coopToHost({type:'GS_LEVER',i});toast(`🕹️ You pulled lever ${i+1}...`,1800);}
function gsKey(e){if(!GS||e.repeat)return false;const v=gsView();
  if(e.code==='KeyE'&&gsLeverTry())return true; // E pulls the lever you're standing at, too
  // 📺 in the cage, F cycles a camera following each player in the game (then back to the cage)
  const me=gsMyRole(v),m=v&&v.mini;
  if(e.code==='KeyF'&&me&&v.ph==='mini'&&m&&(!m.players.includes(me[0])||m.out.includes(me[0]))){
    const n=gsPlayersInGame(v,m).length;GS.cageCam=n?((GS.cageCam||0)+1)%(n+1):0;GS.ccx=null;
    let l=document.getElementById('gs-cagecam');if(!l){l=document.createElement('div');l.id='gs-cagecam';l.style.cssText='position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:905;padding:5px 12px;border-radius:10px;background:rgba(0,0,0,.7);border:2px solid #44ccff;color:#dff6ff;font:bold 12px "Courier New",monospace';document.body.appendChild(l);}
    l.style.display=GS.cageCam?'block':'none';if(!GS.cageCam)toast('🔒 Back in the cage',1500);return true;}
  if(e.code==='KeyF'&&(GS_WATCH||!gsMyRole(v))){GS.drone=!GS.drone;GS.droneY=4;toast(GS.drone?'🚁 Drone ON: WASD fly, SPACE up, SHIFT down':'🪑 Back in your chair',2200);return true;}return false;}
function gsEndScreen(v,me){
  S.running=false;unlockMouse();
  const ranked=v.cont.slice().sort((a,b)=>b[3]-a[3]),place=me?ranked.findIndex(c=>c[0]===me[0])+1:0;
  const champ=ranked[0];
  if(place===1){shopGiveTokens(50);document.getElementById('win-n').textContent=S.night;document.getElementById('win-screen').style.display='flex';toast(`🏆 YOU'RE THE GAME SHOW CHAMPION! +50 Faz-Tokens (${champ[3]} wins)`,6000);}
  else{document.getElementById('go-emoji').textContent=place?'🎤':'🎬';
    document.getElementById('go-sub').textContent=place?`You came in ${['','1st','2nd','3rd','4th'][place]} place with ${me[3]} ${me[3]===1?'win':'wins'}. The champion is ${champ[1]}!`:`The show is over! The champion is ${champ[1]} with ${champ[3]} wins!`;
    document.getElementById('go-screen').style.display='flex';}
}

// ═══════════ SERVERS WITH CPUS ═══════════
// "Join a server with CPUs" makes a normal LAN server (friends can still join as guards or animatronics)
// that also has computer-controlled guards. When the night starts, the host picks an animatronic to hunt
// them with, or plays as a guard alongside them. The host runs the CPU guards, and everyone sees them.
let cpuServer=false;
const CPU_COUNT=3,CPU_NAMES=['CPU Max','CPU Ruby','CPU Leo','CPU Zoe','CPU Sam'];
const CPU_OFFICE=[[22,33.4],[28,33.4],[23,36],[27,36],[25,34.6]];
let cpuRole=null; // what the host chose before the lobby: 'guard' or an animatronic id
function tsCpuServer(){
  if(modeSoloOnly())return;
  MY_NAME=tsGetName();cpuServer=true;cpuRole=null;
  tsShowNightPanel('host','🤖 SERVER WITH CPUS · PICK A NIGHT');
  hostOpenPeer(tsGenCode());
}
// After picking the night: be an animatronic (choose which one), or go to the lobby as a guard
function tsShowCpuRole(){
  document.getElementById('tsNightPanel').classList.remove('show');
  document.getElementById('tsMain').style.display='none';
  document.getElementById('tsCpuAnims').classList.remove('show');
  document.getElementById('tsCpuAnimBtn').style.display=GAME_MODE==='normal'?'':'none'; // only Normal mode has animatronic players
  document.getElementById('tsCpuPanel').classList.add('show');
}
function tsCpuShowAnims(){
  const box=document.getElementById('tsCpuAnims');
  box.innerHTML=PLAYABLE_ANIMS.map(id=>{const c=CHARS[id];
    return `<button class="cpu-anim" style="--ac:${c.color}" onclick="tsCpuPick('${id}')"><span>${c.emoji}</span>${c.name.toUpperCase()}</button>`;}).join('');
  box.classList.add('show');
  document.getElementById('tsCpuAnimBtn').style.display='none';
  const first=box.querySelector('button');if(first)first.focus();
}
function tsCpuPick(role){
  cpuRole=role;
  document.getElementById('tsCpuPanel').classList.remove('show');
  tsStartHost();
  toast(role==='guard'?'🔦 You\'ll be a guard on the CPU team. Press START NIGHT when everyone is ready!'
    :`${CHARS[role].emoji} You'll be ${CHARS[role].name}! Press START NIGHT when everyone is ready.`,4000);
}
// Called at the start of every night on a CPU server
function cpuNightStart(){
  // back to a guard first; the host picks again each night
  if(animatronicClaims.host){const a=animatronicClaims.host;delete animatronicClaims.host;if(chars[a])chars[a].playerControlled=false;}
  isAnimatronicPlayer=false;myAnimatronic=null;S.animDead=false;
  document.getElementById('hud').style.display='';
  ['anim-hud','anim-status','anim-wait'].forEach(id=>document.getElementById(id).style.display='none');
  cpuSpawn();
  // use the role picked before the lobby; if that animatronic got taken by a friend, choose again
  setTimeout(()=>{
    if(!S.running)return;
    if(cpuRole==='guard')toast('🔦 You\'re a guard on the CPU team! Survive until 6 AM.',3000);
    else if(cpuRole&&!Object.values(animatronicClaims).includes(cpuRole))hostPick(cpuRole);
    else hostShowPicker();
  },300);
}
function cpuSpawn(){
  for(const pid in coopGuardsMap)if(coopGuardsMap[pid].bot)delete coopGuardsMap[pid];
  const looks=Object.keys(SHOP_ITEMS).filter(id=>!SHOP_ITEMS[id].ownerOnly&&!SHOP_ITEMS[id].creatorOnly);
  for(let i=0;i<CPU_COUNT;i++){
    const [x,z]=CPU_OFFICE[i%CPU_OFFICE.length],pid='cpu'+(i+1);
    coopGuardsMap[pid]={pid,bot:true,local:false,name:CPU_NAMES[i],x,z,yaw:Math.random()*6,flash:false,camUp:false,cam:null,downed:false,hp:100,
      costume:looks[(Math.random()*looks.length)|0],pet:null,mount:0,bgun:0,fly:0,inv:0,revivedAt:0,
      b:{mode:'office',path:[],t:4+Math.random()*10,reviveT:0,target:null}};
  }
  S.cpuClosed={l:false,r:false};S.cpuDoorT={l:0,r:0};
}
// The host picks what to play: an animatronic, or a guard with the CPU team
function hostShowPicker(){
  if(!S.running||MODE!=='host')return;
  unlockMouse(); // so the cards can be clicked
  showAnimPicker();
  document.querySelector('#anim-picker .ap-sub').textContent='🤖 SOMEONE TOOK YOUR PICK! CHOOSE AGAIN · CPU GUARDS ARE ON THE NIGHT SHIFT';
  document.getElementById('ap-cards').insertAdjacentHTML('afterbegin',
    `<div class="ap-card" style="--ac:#33ccff" onclick="hostPick('guard')" data-anim="guard"><span class="ap-card-emoji">🔦</span><div class="ap-card-name">GUARD</div><div class="ap-card-status">PLAY WITH THE CPUS</div></div>`);
}
function hostPick(id){
  document.getElementById('anim-picker').classList.remove('show');
  document.querySelector('#anim-picker .ap-sub').textContent='FIRST COME, FIRST SERVED';
  cpuRole=id;
  if(id==='guard'){toast('🔦 You\'re a guard on the CPU team! Survive until 6 AM.',3000);lockMouse();return;}
  if(Object.values(animatronicClaims).includes(id)){toast('❌ Someone already took '+CHARS[id].name+'!',2500);hostShowPicker();return;}
  lockMouse();
  animatronicClaims.host=id;mpBroadcast({type:'ANIM_TAKEN',anim:id});
  if(chars[id])chars[id].playerControlled=true;
  P.flash=false;S.mounted=false;if(S.camUp)closeCams(false);
  animSetup(id);
  toast(`${CHARS[id].emoji} You're ${CHARS[id].name}! Catch the CPU guards before 6 AM.`,3500);
}
// End screen for animatronic players
function animEnd(won){
  if(!S.running)return;S.running=false;
  stopMusicBox();stopDrone();unlockMouse();
  document.getElementById('anim-wait').style.display='none';
  document.querySelector('.go-title').textContent=won?'YOU GOT THEM ALL!':'6 AM!';
  document.querySelector('.go-title').style.color=won?'#66ff66':'#ffaa33';
  document.getElementById('go-emoji').textContent=won?'🏆':(CHARS[myAnimatronic]||{emoji:'🤖'}).emoji;
  document.getElementById('go-sub').textContent=won?`Every guard got caught on Night ${S.night}. The animatronics win!`:`The guards made it to 6 AM on Night ${S.night}. Get them next time!`;
  document.getElementById('go-screen').style.display='flex';
  if(won){jingle6AM();shopGiveTokens(S.night*10);}
}
// ── the CPU guards' brains (host only) ──
function cpuPathTo(g,[x,z]){return findPath(g.x,g.z,x,z,false);}
function cpuOfficeSpot(){return CPU_OFFICE[(Math.random()*CPU_OFFICE.length)|0];}
function cpuDest(){
  const spots=Object.entries(ROOMS).filter(([k])=>k!=='L'&&k!=='R').map(([,v])=>v).concat(BAT_SPOTS.map(b=>[b[0],b[1]]));
  return spots[(Math.random()*spots.length)|0];
}
function cpuStep(g,spd,dt){
  const b=g.b;if(!b.path.length)return;
  const [tx,tz]=b.path[0],dx=tx-g.x,dz=tz-g.z,d=Math.hypot(dx,dz);
  if(!passable(cellOf(tx),cellOf(tz))){b.path=[];return;} // a door shut in front of them
  const mv=spd*dt;
  if(d<=mv){g.x=tx;g.z=tz;b.path.shift();}else{g.x+=dx/d*mv;g.z+=dz/d*mv;}
  if(d>.01)g.yaw=Math.atan2(-dx,-dz);
}
function cpuHurt(g,dmg,by){
  if(g.downed)return;
  g.hp=Math.max(0,g.hp-dmg);
  if(g.hp>0){g.b.mode='flee';g.b.path=cpuPathTo(g,cpuOfficeSpot())||[];return;}
  g.downed=true;g.flash=false;g.b.path=[];
  coopToastAll(`🆘 ${g.name} is down! Hold E next to them to revive!`,g.pid);
  coopCheckWipe(by);
}
function cpuTick(dt){
  if(!S.running||!cpuServer)return;
  const bots=Object.values(coopGuardsMap).filter(g=>g.bot);if(!bots.length)return;
  const threats=Object.values(chars).filter(c=>!c.dead&&c.model.visible);
  if(LK&&LK.phase==='chase')threats.push({x:LK.x,z:LK.z});
  if(INF&&INF.burst)threats.push({x:INF.x,z:INF.z}); // CPU guards run from the spider too
  for(const g of bots){
    const b=g.b;if(g.downed){g.flash=false;continue;}
    b.t-=dt;
    let th=null,td=99;
    for(const c of threats){const d=Math.hypot(c.x-g.x,c.z-g.z);if(d<td&&d<13&&(d<3||los(g.x,g.z,c.x,c.z))){td=d;th=c;}}
    const io=inOffice(g.x,g.z);
    // spotted something: run for the office
    if(th&&!io&&b.mode!=='flee'){b.mode='flee';b.path=cpuPathTo(g,cpuOfficeSpot())||[];}
    // nobody around: go help a teammate who is down
    if(!th&&(b.mode==='office'||b.mode==='look')){
      const dn=guards().find(o=>o.downed&&o.pid!==g.pid&&Math.hypot(o.x-g.x,o.z-g.z)<18);
      if(dn){const p=cpuPathTo(g,[dn.x,dn.z]);if(p){b.mode='help';b.target=dn.pid;b.path=p;b.reviveT=0;}}
    }
    if(b.mode==='office'){
      if(!io&&!b.path.length)b.path=cpuPathTo(g,cpuOfficeSpot())||[];
      if(io&&!b.path.length&&Math.random()<dt*.3)g.yaw+=(Math.random()-.5)*2;
      if(b.t<=0&&!th&&!S.powerOut&&S.power>15){const p=cpuPathTo(g,cpuDest());if(p){b.mode='patrol';b.path=p;}else b.t=3;}
    } else if(b.mode==='patrol'){
      if(!b.path.length){b.mode='look';b.t=2+Math.random()*3;}
    } else if(b.mode==='look'){
      g.yaw+=dt*1.3;
      if(b.t<=0){b.mode='office';b.path=cpuPathTo(g,cpuOfficeSpot())||[];b.t=8+Math.random()*14;}
    } else if(b.mode==='flee'){
      if(!b.path.length){
        if(io){b.mode='office';b.t=6+Math.random()*10;}
        else b.path=cpuPathTo(g,cpuOfficeSpot())||cpuPathTo(g,cpuDest())||[];
      }
    } else if(b.mode==='help'){
      const o=guards().find(x=>x.pid===b.target);
      if(!o||!o.downed||th){b.mode='office';b.path=cpuPathTo(g,cpuOfficeSpot())||[];}
      else if(Math.hypot(o.x-g.x,o.z-g.z)<1.4){b.path=[];b.reviveT+=dt;if(b.reviveT>=2.5){coopDoRevive(o.pid,g.name);b.mode='office';b.t=4;}}
      else if(!b.path.length)b.path=cpuPathTo(g,[o.x,o.z])||[];
    }
    cpuStep(g,b.mode==='flee'?4.4:b.mode==='help'?3.2:2.6,dt);
    g.flash=!io&&(b.mode==='patrol'||b.mode==='look'||b.mode==='help');
  }
  // the CPU guards in the office shut a door when something comes close, and open it again once it's gone
  // They never fight a real player over a door (a door a person touched in the last 12 seconds is theirs),
  // only shut a door when an animatronic is really at it, and go easy on the power so it doesn't run out.
  if(S.powerOut||!bots.some(g=>!g.downed&&inOffice(g.x,g.z)))return;
  const now=performance.now();
  for(const side of['l','r']){
    const d=DOORS[side],dx=side==='l'?19:31;
    if(S.humanDoorT&&now-(S.humanDoorT[side]||0)<12000){S.cpuClosed[side]=false;continue;}
    // an animatronic waiting at this door to get in always counts; below 40% power that's the only thing they shut it for
    const trying=Object.values(chars).some(c=>c.mode==='door'&&c.side===side&&!c.dead);
    const near=trying||(S.power>=40&&threats.some(c=>Math.hypot(c.x-dx,c.z-33)<2.8));
    if(near){
      S.cpuDoorT[side]=0;
      if(!d.closed&&!doorBlocked(side)){d.closed=true;S.cpuClosed[side]=true;doorSound(true);updateButtons();}
    } else if(d.closed&&S.cpuClosed[side]){
      S.cpuDoorT[side]+=dt;
      if(S.cpuDoorT[side]>1.5){d.closed=false;S.cpuClosed[side]=false;doorSound(false);updateButtons();}
    }
  }
}

// ═══════════ LITTLE KEEVY ═══════════
// Keevy's hat has a little face, and a tiny Keevy lives inside it. The first time Keevy spots a guard each
// night he calls "Come out, little Keevy!", the hat flips open and the little bear pops out asking
// "Want to play tag?". He chases the nearest guard; every tag does 13 damage, and if his tag finishes
// you off he cheers "Yay, I won!". After a while he gets tired and hops back into the hat.
// The host (or a solo game) runs him and sends his position to everyone else.
const LK_SCALE=.32,LK_DAMAGE=13,LK_SPEED=3.3,LK_TIME=45;
let LK=null,lkModel=null,lkBubbles=[];
// Little Keevy can come out again once his rest is over (S.lkReady, on the S.lkClock night timer)
// only the host (or a solo game) runs Little Keevy; everyone else just draws him
// (a host who is playing an animatronic, e.g. Little Keevy himself, still runs him: otherwise pressing Q got stuck on "Come out!")
function lkBrain(){return MODE==='host'||(MODE==='solo'&&!isAnimatronicPlayer);}
function lkCanSummon(){const k=chars.keevy;return S.running&&!LK&&!Object.values(animatronicClaims).includes('littlekeevy')&&(S.lkClock||0)>=(S.lkReady||0)&&lkBrain()&&!!k&&!k.playerControlled&&!k.dead&&k.model.visible;}
function lkSummon(k,g){
  S.lkCount=(S.lkCount||0)+1;
  k.mode='summon';k.path=[];k.moving=false;
  if(g)k.goalHead=Math.atan2(g.x-k.x,g.z-k.z);
  LK={phase:'call',t:0,x:k.x,z:k.z,y:0,head:k.goalHead||0,s:0,lid:0,target:g?g.pid:null,hitCD:0,repath:0,path:[],again:S.lkCount>1};
  lkSay('keevy',LK.again?'Come out again, little Keevy!':'Come out, little Keevy!');
}
// Speech: a bubble over the speaker, a toast and (if the browser can) a voice
function lkSay(who,text,share=true){
  if(share&&MODE==='host')mpBroadcast({type:'LK_SAY',who,text});
  const kid=who==='lk';
  try{if(window.speechSynthesis){const u=new SpeechSynthesisUtterance(text);u.pitch=kid?2:.3;u.rate=kid?1.25:.85;u.volume=.9;speechSynthesis.speak(u);}}catch(e){}
  if(S.running)toast((kid?'🦉 Little Keevy: ':'🦉 Keevy: ')+'"'+text+'"',2600);
  const tex=canvasTex(512,128,(g,W,H)=>{
    g.fillStyle='rgba(255,255,255,.95)';g.strokeStyle=kid?'#ff3366':'#aa0000';g.lineWidth=8;
    g.beginPath();g.roundRect(6,6,W-12,H-30,24);g.fill();g.stroke();
    g.beginPath();g.moveTo(W/2-16,H-26);g.lineTo(W/2,H-4);g.lineTo(W/2+16,H-26);g.fill();
    g.fillStyle='#111';g.font=`bold ${text.length>20?34:42}px Arial`;g.textAlign='center';g.textBaseline='middle';g.fillText(text,W/2,(H-24)/2+3);
  });
  tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
  const spr=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,depthTest:false,transparent:true}));
  spr.scale.set(2.2,.55,1);spr.renderOrder=999;scene.add(spr);
  lkBubbles.push({spr,who,t:2.6});
}
function lkReset(){
  LK=null;if(lkModel)lkModel.visible=false;
  for(const b of lkBubbles)scene.remove(b.spr);lkBubbles=[];
  const k=chars.keevy;if(k&&k.model.userData.hatLid)k.model.userData.hatLid.rotation.x=0;
}
function lkTarget(){
  const alive=guards().filter(g=>!g.downed&&!g.inv);
  let t=alive.find(g=>g.pid===LK.target);
  if(!t){let bd=Infinity;for(const g of alive){const d=Math.hypot(g.x-LK.x,g.z-LK.z);if(d<bd){bd=d;t=g;}}if(t)LK.target=t.pid;}
  return t;
}
function lkHitLocal(){
  if(S.cutscene)return;
  if(!S.running||S.dead||S.downed||isAnimatronicPlayer)return;
  if(shieldBlock())return;
  if(S.armor>0){S.armor--;hitFlashT=.3;beep(500,.1,'square',.3);toast('🛡️ Your Armor Vest blocked Little Keevy\'s tag! (it\'s used up now)',2600);return;}
  playerHP=Math.max(0,playerHP-LK_DAMAGE);updatePlayerHPUI();
  hitFlashT=.45;gpRumble(220,.6,.4);beep(900,.07,'square',.22,500);
  if(playerHP>0){toast(`🦉 Little Keevy tagged you! -${LK_DAMAGE} HP`,1400);return;}
  lkSay('lk','Yay, I won!',false);
  if(coopActive()){coopGoDown('littlekeevy');return;}
  gameOver('littlekeevy',true);
}
function lkTick(dt){
  // speech bubbles follow whoever is talking
  const k=chars.keevy,v=new THREE.Vector3();
  for(let i=lkBubbles.length-1;i>=0;i--){
    const b=lkBubbles[i];b.t-=dt;
    if(b.who==='lk'&&lkModel&&lkModel.visible)b.spr.position.set(lkModel.position.x,lkModel.position.y+1.15,lkModel.position.z);
    else if(k){k.model.userData.head.getWorldPosition(v);b.spr.position.set(v.x,v.y+1.2,v.z);}
    b.spr.material.opacity=Math.min(1,b.t*3);
    if(b.t<=0){scene.remove(b.spr);lkBubbles.splice(i,1);}
  }
  // If Keevy hasn't spotted anyone 1-2 minutes into the night (or Little Keevy's rest is over),
  // he calls Little Keevy out anyway
  if(lkBrain()&&!LK&&S.running&&!S.dead){
    if(S.lkAt===undefined){S.lkAt=70+Math.random()*60;S.lkClock=0;S.lkReady=0;}
    S.lkClock+=dt;
    if(S.lkClock>=S.lkAt&&lkCanSummon()){
      const k=chars.keevy,alive=guards().filter(g=>!g.downed&&!g.inv);
      let tg=null,bd=Infinity;for(const g of alive){const d=Math.hypot(g.x-k.x,g.z-k.z);if(d<bd){bd=d;tg=g;}}
      if(tg&&!k.dead)lkSummon(k,tg);else S.lkAt+=10;
    }
  }
  if(lkBrain()&&LK&&S.running)lkRun(dt);
  lkShow(dt);
}
// Host / solo: Little Keevy's brain
function lkRun(dt){
  const k=chars.keevy;LK.t+=dt;
  if(LK.phase==='call'){
    if(k.model.userData.jaw)k.model.userData.jaw.rotation.x=Math.abs(Math.sin(LK.t*12))*.3; // talking
    LK.lid=Math.min(1,Math.max(0,(LK.t-1.3)/.5));
    if(LK.t>=2.2){LK.phase='pop';LK.t=0;lkSay('lk',LK.again?"I'm back! Wanna play tag?":'Wanna play tag?');}
    return;
  }
  const hv=new THREE.Vector3();k.model.userData.head.getWorldPosition(hv);
  if(LK.phase==='pop'){
    // rise out of the hat, then hop down in front of Keevy
    const a=Math.min(1,LK.t/1.3),f=k.goalHead||0;
    LK.s=Math.min(1,LK.t/.5);
    let fx=k.x+Math.sin(f)*1.1,fz=k.z+Math.cos(f)*1.1;
    if(!free(fx,fz)){fx=k.x;fz=k.z;} // never land inside a wall
    if(LK.t<.6){LK.x=k.x;LK.z=k.z;LK.y=hv.y+.5+LK.t*.6;}
    else{const b=(LK.t-.6)/.7;LK.x=k.x+(fx-k.x)*b;LK.z=k.z+(fz-k.z)*b;LK.y=(hv.y+.86)*(1-b)+floorH(LK.x,LK.z)+Math.sin(b*Math.PI)*.8;}
    LK.head=f;
    if(a>=1){
      LK.phase='chase';LK.t=0;LK.y=floorH(LK.x,LK.z);
      if(LK.player){ // a player takes him over from here; a computer Keevy goes back to what he was doing
        LK.lastPos=performance.now();
        if(!k.playerControlled){k.mode='idle';k.timer=0;}
        return;
      }
      // Keevy joins the chase only on nights he's hunting; otherwise he stays put and watches
      const g=guards().find(x=>x.pid===LK.target)||guards().find(x=>!x.downed);
      if(k.ai>0&&g)startChase(k,true,g);else{k.mode='idle';k.timer=0;}
    }
    return;
  }
  if(LK.phase==='chase'){
    LK.lid=Math.max(0,LK.lid-dt*.5);
    if(LK.player){
      // a player moves him; if they stop sending (left the game) he hops away
      if(performance.now()-(LK.lastPos||0)>5000){LK.phase='leave';LK.t=0;return;}
    } else {
      const tg=lkTarget();
      if(!tg||LK.t>LK_TIME){LK.phase='leave';LK.t=0;lkSay('lk','Bye bye! Tag again later!');return;}
      LK.repath-=dt;
      if(LK.repath<=0){LK.repath=.3;LK.path=findPath(LK.x,LK.z,tg.x,tg.z,false)||[];}
      let moving=false;
      if(LK.path.length){
        const [tx,tz]=LK.path[0],dx=tx-LK.x,dz=tz-LK.z,d=Math.hypot(dx,dz),mv=LK_SPEED*dt;
        if(d<=mv){LK.x=tx;LK.z=tz;LK.path.shift();}else{LK.x+=dx/d*mv;LK.z+=dz/d*mv;}
        if(d>.01)LK.head=Math.atan2(dx,dz);moving=true;
      }
      LK.moving=moving;
    }
    LK.y=floorH(LK.x,LK.z);
    LK.hitCD-=dt;
    if(LK.hitCD<=0)for(const g of guards()){
      if(g.downed||g.inv||Math.hypot(g.x-LK.x,g.z-LK.z)>.75)continue;
      LK.hitCD=1.4;
      // bounce back a little after a tag
      if(!LK.player){const dx=LK.x-g.x,dz=LK.z-g.z,d=Math.hypot(dx,dz)||1;if(free(LK.x+dx/d*.6,LK.z+dz/d*.6)){LK.x+=dx/d*.6;LK.z+=dz/d*.6;}}
      if(g.local)lkHitLocal();else if(g.bot)cpuHurt(g,LK_DAMAGE,'littlekeevy');else coopSend(g.pid,{type:'LK_HIT'});
      if(LK.player)coopSend(LK.player,{type:'LK_TAGGED',name:g.name});
      break;
    }
    return;
  }
  if(LK.phase==='leave'){
    LK.s=Math.max(0,1-LK.t/.8);LK.y=floorH(LK.x,LK.z)+LK.t*1.2;
    if(LK.t>.8){
      const wasPlayer=!!LK.player;
      LK=null;
      // he'll be back: sometimes very soon, sometimes a while later (a player can call him again after a short rest)
      const wait=wasPlayer?5:Math.random()<.5?10+Math.random()*15:50+Math.random()*60;
      S.lkReady=S.lkAt=(S.lkClock||0)+wait;
    }
  }
}
// Everyone: draw Little Keevy and Keevy's hat lid from the current state
function lkShow(dt){
  const k=chars.keevy;if(!k)return;
  // the hat beams with joy while calling Little Keevy out
  const ku=k.model.userData,joy=!!LK&&(LK.phase==='call'||LK.phase==='pop');
  if(ku.hatHappy){ku.hatHappy.visible=joy;ku.hatCalm.visible=!joy;}
  if(!LK){if(lkModel)lkModel.visible=false;if(k.model.userData.hatLid)k.model.userData.hatLid.rotation.x*=.9;return;}
  if(!lkModel){lkModel=buildAnimatronic('littlekeevy');scene.add(lkModel);}
  // (when you're playing as Little Keevy, the camera is inside him, so hide your own body)
  lkModel.visible=LK.s>.02&&!(isAnimatronicPlayer&&myAnimatronic==='littlekeevy');
  lkModel.scale.setScalar(LK_SCALE*Math.max(.05,LK.s));
  lkModel.position.set(LK.x,LK.y+(LK.moving?Math.abs(Math.sin(performance.now()/90))*.05:0),LK.z);
  lkModel.rotation.y=LK.head;
  animModel(lkModel,dt,!!LK.moving||LK.phase==='pop',LK.moving?16:8,false);
  if(k.model.userData.hatLid)k.model.userData.hatLid.rotation.x=-LK.lid*1.9;
}

// ═══════════ GOLDEN KEEVY / BATTERIES / POWER ═══════════
// Golden Keevy haunts the office on nights 3-5. Each guard sees their own Golden Keevy (it's a hallucination),
// so this runs on every guard's own game, including co-op teammates.
function updGolden(dt){
  if(S.cutscene)return;
  if(S.night<3||isAnimatronicPlayer||S.downed)return;
  const io=inOffice(P.x,P.z);
  if(S.goldenOn){
    if(S.camUp||!io){hideGolden();toast('👾 Phew... Golden Keevy vanished.',2200);return;}
    S.goldenGrace-=dt;if(S.goldenGrace<=0){hideGolden();jumpscare('golden');}
    return;
  }
  if(!io||S.camUp)return;
  S.goldenT+=dt;
  if(S.goldenT>50&&Math.random()<dt*.012*S.night){
    S.goldenT=0;S.goldenOn=true;S.goldenGrace=4;
    golden.position.set(25,-.8,33);golden.rotation.y=0;golden.visible=true;
    document.getElementById('golden-fx').style.display='flex';
    beep(60,.8,'sine',.6);setTimeout(()=>beep(55,1,'sine',.4),400);
    toast('👾 GOLDEN KEEVY! Open the cameras (SPACE / Y) or leave the office, quick!',3800);
  }
}
function hideGolden(){S.goldenOn=false;if(golden)golden.visible=false;document.getElementById('golden-fx').style.display='none';}
function updBattery(dt){
  if(!battery.visible){
    S.batT-=dt;
    if(S.batT<=0){const s=BAT_SPOTS[(Math.random()*BAT_SPOTS.length)|0];battery.position.set(s[0],.45,s[1]);battery.userData.room=s[2];battery.visible=true;beep(880,.1,'square',.15);toast(`⚡ A battery appeared in the ${s[2]}! Check the cameras...`,4000);}
    return;
  }
  const g=guards().find(g=>!g.downed&&Math.hypot(battery.position.x-g.x,battery.position.z-g.z)<1.1);
  if(g){
    battery.visible=false;S.power=Math.min(100,S.power+20);S.batT=40+Math.random()*25;pickupSound();
    if(g.local)toast('+20% POWER! Now get back to the office!',3000);
    else coopToastAll(`⚡ ${g.name} grabbed a battery! +20% POWER`);
  }
}
function powerOut(){
  S.powerOut=true;S.power=0;DOORS.l.closed=DOORS.r.closed=false;S.lLight=S.rLight=false;P.flash=false;
  if(S.camUp)closeCams(false);
  hideGolden();battery.visible=false;powerDownSound();updateButtons();
  S.poPhase=0;S.poT=0;S.poLimit=7+Math.random()*6;
  const k=chars.keevy;k.mode='powerout';k.x=17;k.z=33;k.path=[];k.goalHead=k.heading=Math.PI/2;k.moving=false;
  for(const c of Object.values(chars))if(c!==k){c.mode='idle';c.path=[];c.moving=false;c.ai=0;}
  setTimeout(()=>{if(S.running&&S.powerOut&&S.poPhase===0)startMusicBox();},2000);
  toast(kidMode?'Uh oh, the power ran out! Keevy is coming to play...':'POWER OUT',2500);
}
function updatePowerOut(dt){
  const k=chars.keevy;S.poT+=dt;
  if(S.poPhase===0){
    k.model.userData.eyeI=kidMode?2:(S.poT>2?(Math.sin(S.poT*7)>0?4:.15):0);
    if(S.poT>S.poLimit){S.poPhase=1;stopMusicBox();k.model.userData.eyeI=3;k.mode='chase';k.repathT=0;beep(100,.5,'sawtooth',.4);}
  }else k.moving=chaseStep(k,dt,kidMode?2.2:3.4);
}

// ═══════════ LIGHTS / UI ═══════════
function updateLights(){
  const po=S.powerOut,fl=Math.random();
  if(kidMode){ // bright and cozy — no flicker
    Lt.office.intensity=po?.3:1.4;lampMats.office.emissiveIntensity=po?.2:1;
    Lt.doorL.intensity=S.lLight?2.8:0;Lt.doorR.intensity=S.rLight?2.8:0;
    Lt.doorLfill.intensity=S.lLight?1.2:0;Lt.doorRfill.intensity=S.rLight?1.2:0;
    lampMats.l.emissiveIntensity=S.lLight?2.5:0;lampMats.r.emissiveIntensity=S.rLight?2.5:0;
    lampMats.lframe.emissiveIntensity=DOORS.l.closed?1.8:0;lampMats.rframe.emissiveIntensity=DOORS.r.closed?1.8:0;
    Lt.flash.intensity=P.flash&&!S.camUp&&!S.dead?2.2*(S.flashBoost||1):0;
    Lt.amb.intensity=po?.35:.75;
    Lt.dining.intensity=Lt.supply.intensity=Lt.cove.intensity=Lt.kitchen.intensity=Lt.hallL.intensity=Lt.hallR.intensity=po?.2:1.2;
    Lt.stage.intensity=po?.3:2;
    extraRoomLights(po);nightVision();updMood();
    return;
  }
  Lt.office.intensity=po?0:(fl<.015?.35:1.1);
  lampMats.office.emissiveIntensity=po?0:1;
  Lt.doorL.intensity=!po&&S.lLight?2.8:0;Lt.doorR.intensity=!po&&S.rLight?2.8:0;
  Lt.doorLfill.intensity=!po&&S.lLight?1.2:0;Lt.doorRfill.intensity=!po&&S.rLight?1.2:0;
  lampMats.l.emissiveIntensity=!po&&S.lLight?2.5:0;lampMats.r.emissiveIntensity=!po&&S.rLight?2.5:0;
  lampMats.lframe.emissiveIntensity=DOORS.l.closed?1.8:0;lampMats.rframe.emissiveIntensity=DOORS.r.closed?1.8:0;
  Lt.flash.intensity=P.flash&&!S.camUp&&!po&&!S.dead?2.2*(S.flashBoost||1):0;
  Lt.amb.intensity=S.camUp?.7:(po?.02:.3);
  Lt.dining.intensity=po?0:.9;Lt.stage.intensity=po?0:1.8;Lt.supply.intensity=po?0:.8;Lt.cove.intensity=po?0:1;Lt.kitchen.intensity=po?0:.8;
  Lt.hallL.intensity=po?0:(Math.random()<.03?.1:.7);Lt.hallR.intensity=po?0:(Math.random()<.03?.1:.7);
  extraRoomLights(po);nightVision();updMood();
}
// Night Vision ability: the dark looks much brighter and the haze thins out (only for the player who has it)
function nightVision(){
  const on=!!(S.running&&!isAnimatronicPlayer&&!S.camUp&&myAbility('nightvision'));
  if(on)Lt.amb.intensity=Math.max(Lt.amb.intensity,1.5);
  if(scene&&scene.fog&&!BQ.sky){const want=on?.005:(kidMode?.012:.04);if(scene.fog.density!==want)scene.fog.density=want;}
}
// Scare Power ability: G (LB+RB+Y on a controller) makes nearby animatronics stumble back and run, every 30 seconds
function useScarePower(){
  if(!S.running||S.dead||S.downed||isAnimatronicPlayer||!myAbility('scare'))return false;
  if((S.scareCD||0)>performance.now()){toast(`💥 Scare Power is recharging... (${Math.ceil((S.scareCD-performance.now())/1000)}s)`,1500);return true;}
  S.scareCD=performance.now()+30000;
  [90,70,50].forEach((f,i)=>setTimeout(()=>beep(f,.25,'sawtooth',.35,f*.6),i*90));beep(1200,.3,'square',.15,300);gpRumble(400,1,.8);
  hitFlashT=.25;toast('💥 SCARE POWER! The animatronics run away!',2200);
  // the computer Smiler chasing you runs back to his chair
  if(S.smiler&&S.smiler.chase){S.smiler.chase=false;S.smiler.moveT=20;}
  if(coopClient())coopToHost({type:'COOP_SCARE'});else applyScare(P.x,P.z);
  return true;
}
function applyScare(x,z){
  const g={x,z};
  for(const [id,ch] of Object.entries(chars)){
    if(ch.dead||!ch.model.visible||ch.playerControlled||Math.hypot(ch.x-x,ch.z-z)>10)continue;
    if(id==='eater')eaterFleeCh(ch);
    else{staggerChar(id,g);ch.stunT=4;if(ch.mode==='chase'){ch.lostT=99;}}
  }
}
function updateButtons(){
  btnMats.ldoor.emissiveIntensity=DOORS.l.closed?1.6:.15;btnMats.rdoor.emissiveIntensity=DOORS.r.closed?1.6:.15;
  btnMats.llight.emissiveIntensity=S.lLight?1.6:.08;btnMats.rlight.emissiveIntensity=S.rLight?1.6:.08;
}
function updateHUD(){document.getElementById('time-txt').textContent=(S.hour===12?12:S.hour)+' AM';}
function updatePowerUI(){ hudCtrl.updatePowerUI(S, P, DOORS); }
function updateStatus(){ hudCtrl.updateStatus(S, P, DOORS, locked, gpIndex); }
function updateHint(){ hudCtrl.updateHint(S, P, chars, inOffice, () => getAim(false)); }
function toast(msg,ms=3000){const t=document.getElementById('toast');t.textContent=msg;t.style.opacity=1;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.style.opacity=0,ms);}
function getAim(force=true){ return hudCtrl.getAimThrottled(S, P, raycaster, camera, buttons, force); }
function interact(){if(S.ghost||S.infFreeze||BT||GS)return;if(SOUL){soulSwing();return;}if(CR){crPunch();return;}const a=getAim();if(!a){if(S.running&&!S.camUp&&!S.downed&&!S.cutscene)arcadeTry()||exitTry()||gateTry()||milmilTry()||bossTry()||secretTry();return;}if(a.act==='door')toggleDoor(a.side);else toggleLight(a.side);}

function doorBlocked(side,byG){
  const d=DOORS[side];if(d.closed)return null;
  for(const g of guards())if(cellOf(g.x)===d.c&&cellOf(g.z)===d.r)return g===byG||(!byG&&g.local)?'Step out of the doorway first!':`${g.name} is standing in the doorway!`;
  for(const ch of Object.values(chars))if(cellOf(ch.x)===d.c&&cellOf(ch.z)===d.r)return 'SOMETHING IS IN THE WAY!';
  return null;
}
function toggleDoor(side){
  if(!S.running||S.powerOut||S.downed)return;
  const d=DOORS[side];
  if(coopClient()){
    if(!d.closed&&cellOf(P.x)===d.c&&cellOf(P.z)===d.r){toast('Step out of the doorway first!',1500);return;}
    coopToHost({type:'COOP_ACT',act:'door',side,v:!d.closed});return;
  }
  const why=doorBlocked(side);
  if(why){beep(90,.3,'sawtooth',.4);toast(why,1500);return;}
  d.closed=!d.closed;doorSound(d.closed);updateButtons();
  (S.humanDoorT=S.humanDoorT||{})[side]=performance.now(); // CPU guards leave this door alone for a while
}
function toggleLight(side){
  if(!S.running||S.powerOut||S.downed)return;
  beep(900,.04,'sine',.15);
  if(coopClient()){coopToHost({type:'COOP_ACT',act:'light',side,v:!(side==='l'?S.lLight:S.rLight)});return;}
  if(side==='l')S.lLight=!S.lLight;else S.rLight=!S.rLight;
  updateButtons();
}
function toggleFlash(){if(!S.running||S.powerOut||S.downed)return;P.flash=!P.flash;beep(1200,.03,'square',.1);}

// ═══════════ CAMERAS ═══════════
function openCams(){
  if(!S.running||S.powerOut||S.dead||S.downed||BT||SOUL||CR||GS||S.ghost)return; // no cameras in the sky (and Space flies the helicopter up)
  S.camUp=true;unlockMouse();
  document.getElementById('tablet').style.display='flex';
  document.getElementById('hud').style.display='none';
  renderer.domElement.style.filter='sepia(.7) hue-rotate(65deg) saturate(1.8) contrast(1.15) brightness(1.15)';
  beep(650,.09,'sine',.18);
  if(S.goldenOn)hideGolden();
  selCam(S.activeCam);
}
function closeCams(relock){
  if(!S.camUp)return;
  S.camUp=false;
  document.getElementById('tablet').style.display='none';
  document.getElementById('hud').style.display='';
  renderer.domElement.style.filter='';
  beep(420,.09,'sine',.18);
  if(relock)lockMouse();
}
function selCam(cam){
  S.activeCam=cam;
  if(cam==='5')chars.lily.peeks=Math.max(0,chars.lily.peeks-1);
  const st=document.getElementById('cam-static');st.style.display='block';setTimeout(()=>st.style.display='none',140);
  beep(300,.05,'square',.08);
  renderCamUI();
}
function renderCamUI(){
  const cam=S.activeCam;
  document.getElementById('cid-lbl').textContent='CAM '+cam;
  document.getElementById('croom-lbl').textContent=(CAM_NAMES[cam]||cam).toUpperCase();
  document.getElementById('cam-audio').style.display=cam==='6'?'flex':'none';
  const occ={};for(const ch of Object.values(chars))occ[roomAt(ch.x,ch.z)]=true;
  const bat=battery.visible?roomAt(battery.position.x,battery.position.z):null;
  document.querySelectorAll('.cbtn').forEach(b=>{
    b.classList.toggle('sel',b.dataset.c===cam);
    b.querySelectorAll('.cdot,.bdot').forEach(x=>x.remove());
    if(occ[b.dataset.c]){const d=document.createElement('span');d.className='cdot';b.appendChild(d);}
    if(bat===b.dataset.c){const d=document.createElement('span');d.className='bdot';d.textContent='⚡';b.appendChild(d);}
  });
}

// ═══════════ JUMPSCARE / END ═══════════
const CATCH_DAMAGE=35;
// After landing a hit, an animatronic stumbles back a few steps and waits a moment, right where it is
// (it used to teleport back to the stage), so the guard gets a few seconds to run
function staggerChar(id,g){
  const ch=chars[id];if(!ch||ch.dead)return;
  ch.stunT=2.8;ch.path=[];ch.moving=false;
  if(g){const dx=ch.x-g.x,dz=ch.z-g.z,d=Math.hypot(dx,dz)||1;
    for(let k=1.4;k>0;k-=.35){const nx=ch.x+dx/d*k,nz=ch.z+dz/d*k;if(free(nx,nz)){ch.x=nx;ch.z=nz;break;}}
    ch.goalHead=Math.atan2(g.x-ch.x,g.z-ch.z);}
}
function catchGuard(id,g){
  const ch=chars[id];
  // one hit per lunge: wait before this animatronic can hit again
  if(ch){if((ch.hitCD||0)>0)return;ch.hitCD=1.3;}
  const catcherPid=Object.entries(animatronicClaims).find(([,a])=>a===id)?.[0];
  const hpLeft=Math.max(0,(g.local?playerHP:g.hp!=null?+g.hp:100)-CATCH_DAMAGE);
  // tell the animatronic player that their hit landed, and how hurt the guard is
  const hitMsg=`💥 You hit ${String(g.name||'a guard').slice(0,16)}! -${CATCH_DAMAGE} HP${hpLeft>0?` (${hpLeft} left)`:' · THEY\'RE DOWN!'}`;
  if(catcherPid==='host'){animCatchAlert();toast(hitMsg,2200);}
  else if(catcherPid)coopSend(catcherPid,{type:'ANIM_CAUGHT',msg:hitMsg});
  if(ch&&!ch.playerControlled)staggerChar(id,g);
  if(g.local){jumpscare(id);return;}
  if(g.bot){cpuHurt(g,CATCH_DAMAGE,id);return;}
  coopSend(g.pid,{type:'COOP_CAUGHT',by:id});
}
function shieldBlock(){
  if(!(S.shield>0))return false;
  S.shield--;hitFlashT=.3;gpRumble(200,.5,.4);beep(1400,.08,'square',.2);beep(900,.15,'triangle',.2);
  toast('🛡️ Your Shield ability blocked the hit!',2600);return true;
}
function jumpscare(id){
  if(S.cutscene)return;
  if(S.dead||S.downed)return;
  if(shieldBlock())return;
  if(S.armor>0){
    S.armor--;hitFlashT=.3;gpRumble(250,.6,.4);
    beep(500,.1,'square',.3);beep(250,.2,'square',.2);
    toast('🛡️ Your Armor Vest blocked the hit! (it\'s used up now)',3000);
    return;
  }
  // Apply HP damage (the animatronic staggers back where it is instead of teleporting to the stage)
  playerHP=Math.max(0,playerHP-CATCH_DAMAGE);
  updatePlayerHPUI();
  hitFlashT=0.7;
  gpRumble(450,1,.8);
  if(playerHP>0){
    beep(300,.15,'sawtooth',.35);
    toast(`💥 ${(CHARS[id]||{name:'An animatronic'}).name} hit you! -${CATCH_DAMAGE} HP. RUN!`,2200);
    return;
  }
  if(coopActive()){coopGoDown(id);return;}
  gameOver(id,true);
}
function gameOver(id,notify){
  if(S.dead)return;
  S.dead=true;S.running=false;S.downed=false;
  document.getElementById('downed-overlay').style.display='none';
  if(notify&&MODE==='host'){
    mpBroadcast({type:'HOST_DEAD',night:S.night,name:MY_NAME,by:id});
    // Notify the animatronic player who made the catch
    const catcherPid=Object.entries(animatronicClaims).find(([,a])=>a===id)?.[0];
    if(catcherPid&&mpClients[catcherPid])try{mpClients[catcherPid].conn.send({type:'ANIM_CAUGHT'});}catch(e){}
  } else if(notify&&MODE==='client'&&mpHostConn)try{mpHostConn.send({type:'NIGHT_DEAD',night:S.night,name:MY_NAME,by:id});}catch(e){}
  mpUpdateHUD();
  if(S.camUp)closeCams(false);
  stopMusicBox();stopDrone();hideGolden();unlockMouse();
  const friendly=kidMode||FRIENDLY_JS.includes(id);
  friendly?sillySound():scream();
  if(chars[id])chars[id].model.visible=false;
  friendsHideAll();
  jsModel=buildAnimatronic(id); // the jumpscare shows the same realistic animatronic you see walking around
  jsModel.position.set(0,-jsModel.userData.headY,-2.6);jsModel.userData.jsT=0;jsModel.userData.friendly=friendly;camera.add(jsModel);
  P.pitch=0;camera.rotation.set(0,P.yaw,0);
  Lt.js.intensity=4;
  const def=CHARS[id]||CHARS.keevy;
  document.getElementById('game').classList.add('dead');
  document.getElementById('chase-vig').style.opacity=0;
  const ov=document.getElementById('js-overlay'),msg=document.getElementById('js-msg');
  msg.textContent=friendly?KID_MSG[id]:def.msg;msg.style.color=def.color;ov.style.display='block';ov.className='';void ov.offsetWidth;if(!friendly)ov.className='flash';
  setTimeout(()=>{
    ov.style.display='none';
    document.getElementById('go-emoji').textContent=def.emoji;
    document.getElementById('go-sub').textContent=friendly?`${def.name} caught you on Night ${S.night}! Want to play again?`:`${def.name} got you on Night ${S.night}...`;
    document.getElementById('go-screen').style.display='flex';
  },2400);
}
function animJumpscare(dt){
  const u=jsModel.userData;u.jsT+=dt;
  if(u.friendly||kidMode){ // friendly pop-up and a happy little dance
    const k=Math.min(1,u.jsT/.6),e=1-Math.pow(1-k,3);
    jsModel.position.z=-3.4+e*1.1;jsModel.position.x=0;
    jsModel.position.y=-u.headY-.35+Math.abs(Math.sin(u.jsT*6))*.12;
    jsModel.rotation.z=Math.sin(u.jsT*6)*.12;
    animModel(jsModel,dt,true,8,false);
    if(u.armL){u.armL.rotation.x=-2.6+Math.sin(u.jsT*10)*.4;u.armR.rotation.x=-2.6-Math.sin(u.jsT*10)*.4;}
    if(u.jaw)u.jaw.rotation.x=.25;
    camera.rotation.z=0;Lt.js.intensity=2.5;
    return;
  }
  const k=Math.min(1,u.jsT/.28),e=1-Math.pow(1-k,3);
  jsModel.position.z=-2.8+e*1.7;
  jsModel.position.x=(Math.random()-.5)*.06*k;
  jsModel.position.y=-u.headY+(Math.random()-.5)*.06*k;
  jsModel.rotation.z=(Math.random()-.5)*.1*k;
  animModel(jsModel,dt,true,12,true);
  camera.rotation.z=(Math.random()-.5)*.05;
  Lt.js.intensity=3+Math.random()*2;
}
function win(){
  if(!S.running)return;
  // a host playing an animatronic loses when the guards make it to 6 AM
  if(isAnimatronicPlayer){mpBroadcast({type:'HOST_WIN',night:S.night,name:MY_NAME,bonus:0});animEnd(false);return;}
  S.running=false;
  if(S.camUp)closeCams(false);
  stopMusicBox();stopDrone();unlockMouse();jingle6AM();
  document.getElementById('chase-vig').style.opacity=0;
  document.getElementById('win-n').textContent=S.night;
  S.downed=false;document.getElementById('downed-overlay').style.display='none';
  // Team bonus: +5 tokens for every guard still standing at 6 AM
  const team=MODE==='host'?guards():MODE==='client'?coopTeamList():[];
  const standing=team.filter(g=>!g.downed).length;
  const bonus=team.length>1?(teamBonus!=null?teamBonus:standing*5):0;
  teamBonus=null;
  const creatorBonus=creatorPerks()?Math.round(S.night*10*(myAbility('tokens')?1:.5)):0; // content creators earn +50% (+100% with Double Tokens)
  const luckyBonus=S.lucky?Math.round(S.night*10*.5):0;          // Lucky Charm gear
  const reward=S.night*10+bonus+creatorBonus+luckyBonus;
  shopGiveTokens(reward);
  const rEl=document.getElementById('win-token-reward');
  const aEl=document.getElementById('win-token-amt');
  const extras=[bonus?`+${bonus} TEAM BONUS`:'',creatorBonus?`+${creatorBonus} 🎬 CREATOR BONUS`:'',luckyBonus?`+${luckyBonus} 🍀 LUCKY`:''].filter(Boolean).join(', ');
  if(rEl&&aEl){aEl.textContent=reward+(extras?` (incl. ${extras})`:'');rEl.classList.add('show');}
  if(INF&&INF.mine){ // 🕷️ you were the spider and someone made it to 6 AM
    rEl&&rEl.classList.remove('show');
    document.getElementById('go-emoji').textContent='🕷️';
    document.getElementById('go-sub').textContent='6 AM! Somebody survived the spider... Better luck next time!';
    document.getElementById('go-screen').style.display='flex';
  } else if(S.ghost||(SOUL&&SOUL.meKiller)){ // 🦠 Infection / 👻 Soul: you got caught earlier tonight (or you were the ghost and didn't get everyone)
    rEl&&rEl.classList.remove('show');
    document.getElementById('go-emoji').textContent=SOUL&&SOUL.meKiller?'🪓':'👻';
    document.getElementById('go-sub').textContent=SOUL&&SOUL.meKiller?'6 AM! Some of them got away from the ghost...'
      :SOUL?'6 AM. The ghost got you, but you floated around as a soul.':`6 AM! The spider got you on Night ${S.night}, but you got to enjoy the chaos as a ghost.`;
    document.getElementById('go-screen').style.display='flex';ghostHud(false);
  } else {
    if(S.gm==='infection')toast('🕷️ You survived the mutated spider!',4000);
    if(S.gm==='soul')toast('☁️ You made it to 6 AM without the ghost getting you!',4000);
    if(S.gm==='battle'&&BT)toast(`🚁 Battle over! You shot down ${BT.kills} ${BT.kills===1?'enemy':'enemies'}.`,5000);
    if(S.gm==='hat')toast('🎩 Little Keevy is back in the hat! Keevy is so happy!',4000);
    if(S.gm==='crash')toast('🐙 The giant robot octopus is down! You saved the sky!',4000);
    const nb=document.querySelector('#win-screen button[onclick="nextNight()"]');
    if(nb)nb.textContent=S.night<5?'NEXT NIGHT ▶':'🏆 ALL 5 NIGHTS DONE! TITLE SCREEN'; // (there's no Night 6)
    document.getElementById('win-screen').style.display='flex';
  }
  if(MODE==='host')mpBroadcast({type:'HOST_WIN',night:S.night,name:MY_NAME,bonus});
  else if(MODE==='client'&&mpHostConn)try{mpHostConn.send({type:'NIGHT_WIN',night:S.night,name:MY_NAME});}catch(e){}
  mpUpdateHUD();
}
function toTitle(){
  infReset();if(renderer)renderer.domElement.style.filter='';
  S.running=false;stopMusicBox();stopDrone();unlockMouse();mpCleanup();MODE='solo';cpuServer=false;
  for(const k in animatronicClaims)delete animatronicClaims[k];
  ['anim-wait'].forEach(id=>document.getElementById(id).style.display='none');S.animDead=false;
  coopStop();
  setTimeout(maybeReloadForUpdate,600);
  removePet(myPet);myPet=null;
  // Clean up animatronic player state
  isAnimatronicPlayer=false;myAnimatronic=null;
  if(animPosTimer){clearInterval(animPosTimer);animPosTimer=null;}
  for(const k in animatronicClaims)delete animatronicClaims[k];
  for(const ch of Object.values(chars||{}))ch.playerControlled=false;
  document.getElementById('anim-hud').style.display='none';
  document.getElementById('anim-status').style.display='none';
  document.getElementById('anim-picker').classList.remove('show');
  document.getElementById('gun-hud').style.display='none';
  document.getElementById('player-hp-wrap').style.display='none';
  document.getElementById('hit-vignette').style.opacity=0;
  document.getElementById('kill-flash').style.display='none';
  document.querySelectorAll('.anim-hpbar').forEach(e=>e.style.display='none');
  if(gunPickups){gunPickups.forEach(g=>{try{scene&&scene.remove(g.mesh);}catch(e){}});gunPickups=[];}
  playerHP=100;gunHeld=false;gunAmmo=0;
  const jh=document.getElementById('tsJoinPanel').querySelector('h3');if(jh)jh.textContent='🔗 JOIN SERVER';
  document.getElementById('mp-hud').textContent='';document.getElementById('game').style.display='none';document.getElementById('go-screen').style.display='none';document.getElementById('win-screen').style.display='none';document.getElementById('escape-screen').style.display='none';document.getElementById('key-hud').style.display='none';lobbyHide();document.getElementById('tsMain').style.display='';document.getElementById('tsNightPanel').classList.remove('show');document.getElementById('tsHostPanel').classList.remove('show');document.getElementById('tsJoinPanel').classList.remove('show');pendingJoinCode='';document.getElementById('title-screen').style.display='flex';
}
// On a server only the host starts nights: the friends' games follow along (they used to get stuck, or start a night of their own)
function mpWaitForHost(){
  if((MODE==='client'||MODE==='animatronic')&&mpHostConn&&mpHostConn.open){toast('⏳ Waiting for the host to start the night...',3000);return true;}
  return false;
}
function mpStartNightForAll(n){if(MODE==='host'&&Object.keys(mpClients).length)mpBroadcast({type:'NIGHT_START',night:n,hostName:MY_NAME});}
function restartNight(){
  if(mpWaitForHost())return;
  if(isAnimatronicPlayer){
    isAnimatronicPlayer=false;myAnimatronic=null;
    if(animPosTimer){clearInterval(animPosTimer);animPosTimer=null;}
  }
  mpStartNightForAll(S.night);
  startGame(S.night);
}
function nextNight(){
  if(S.night>=5){toTitle();return;}
  if(mpWaitForHost())return;
  mpStartNightForAll(S.night+1);
  startGame(S.night+1,true);
}

// ═══════════ INPUT ═══════════
document.querySelectorAll('.night-btn').forEach(btn=>{
  btn.addEventListener('click',e=>{e.stopPropagation();selectedNight=parseInt(btn.dataset.n);document.querySelectorAll('.night-btn').forEach(b=>b.classList.remove('sel'));btn.classList.add('sel');});
});

// ── MULTIPLAYER (PeerJS — real cross-device) ──
let MY_NAME='Guard',ROOM='',MODE='solo',IS_OWNER=false;
let mpPeer=null,mpHostConn=null,mpClients={};

function tsGenCode(){const ch='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let c='';for(let i=0;i<4;i++)c+=ch[Math.floor(Math.random()*ch.length)];return c;}
function tsGetName(){return document.getElementById('tsNameInput').value.trim()||'Guard';}

document.getElementById('tsNameInput').addEventListener('input',function(){
  IS_OWNER=this.value.trim().toUpperCase()==='KEEVE';
  document.getElementById('tsCrown').style.display=IS_OWNER?'inline':'none';
  try{localStorage.setItem('keevys_name',this.value);}catch(e){}
  updateRoleUI();
  drawMirror();
});
try{
  const saved=localStorage.getItem('keevys_name');
  if(saved){
    document.getElementById('tsNameInput').value=saved;
    IS_OWNER=saved.trim().toUpperCase()==='KEEVE';
    document.getElementById('tsCrown').style.display=IS_OWNER?'inline':'none';
  }
}catch(e){}

function drawMirrorHat(ctx,hType,cx,H,s,cd){
  cd=cd||{};
  const hx=n=>'#'+((n||0)>>>0).toString(16).padStart(6,'0');
  ctx.save();
  if(hType==='party'){
    ctx.fillStyle='#ff44aa';ctx.shadowColor='#ff00aa';ctx.shadowBlur=6*s;
    ctx.beginPath();ctx.moveTo(cx,H*.01);ctx.lineTo(cx-11*s,H*.10);ctx.lineTo(cx+11*s,H*.10);ctx.closePath();ctx.fill();
    // pompom
    ctx.fillStyle='#ffff00';ctx.beginPath();ctx.arc(cx,H*.01,3*s,0,Math.PI*2);ctx.fill();
  } else if(hType==='pirate'){
    ctx.fillStyle='#111111';
    ctx.fillRect(cx-16*s,H*.12,32*s,5*s);
    ctx.fillRect(cx-10*s,H*.06,20*s,7*s);
    // skull
    ctx.fillStyle='#eeeeee';ctx.font=`bold ${Math.round(7*s)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('☠',cx,H*.095);
  } else if(hType==='helmet'){
    ctx.strokeStyle='rgba(140,200,255,.55)';ctx.lineWidth=4*s;
    ctx.beginPath();ctx.arc(cx,H*.22,16*s,Math.PI*1.1,Math.PI*1.9);ctx.stroke();
    ctx.strokeStyle='rgba(140,200,255,.2)';ctx.lineWidth=2*s;
    ctx.beginPath();ctx.arc(cx,H*.22,14*s,Math.PI*1.2,Math.PI*1.8);ctx.stroke();
  } else if(hType==='antenna'){
    ctx.fillStyle='#4466cc';ctx.fillRect(cx-s,H*.06,2*s,9*s);
    ctx.shadowColor='#00ffff';ctx.shadowBlur=8*s;
    ctx.fillStyle='#00ffff';ctx.beginPath();ctx.arc(cx,H*.055,4.5*s,0,Math.PI*2);ctx.fill();
  } else if(hType==='wizhat'){
    ctx.shadowColor='#8800ff';ctx.shadowBlur=6*s;
    ctx.fillStyle='#220044';
    ctx.beginPath();ctx.moveTo(cx,H*.00);ctx.lineTo(cx-13*s,H*.12);ctx.lineTo(cx+13*s,H*.12);ctx.closePath();ctx.fill();
    ctx.fillRect(cx-17*s,H*.12,34*s,4*s);
    // stars on hat
    ctx.shadowColor='#aa44ff';ctx.shadowBlur=4*s;
    ctx.fillStyle='#cc88ff';ctx.font=`${Math.round(5*s)}px sans-serif`;ctx.textAlign='center';
    ctx.fillText('★',cx-5*s,H*.08);ctx.fillText('★',cx+6*s,H*.10);
  } else if(hType==='crown'){
    ctx.shadowColor='#ffaa00';ctx.shadowBlur=7*s;
    ctx.fillStyle='#ffdd00';
    ctx.fillRect(cx-13*s,H*.12,26*s,6*s);
    [-8,0,8].forEach(ox=>{ctx.beginPath();ctx.moveTo(cx+ox*s,H*.12);ctx.lineTo(cx+(ox-4)*s,H*.06);ctx.lineTo(cx+(ox+4)*s,H*.06);ctx.closePath();ctx.fill();});
    // gems
    ctx.fillStyle='#ff4488';[-6,0,6].forEach(ox=>{ctx.beginPath();ctx.arc(cx+ox*s,H*.135,1.8*s,0,Math.PI*2);ctx.fill();});
  } else if(hType==='star'){
    ctx.shadowColor='#9900ff';ctx.shadowBlur=14*s;
    ctx.fillStyle='#cc44ff';ctx.beginPath();ctx.arc(cx,H*.07,8*s,0,Math.PI*2);ctx.fill();
    ctx.shadowColor='#ffffff';ctx.shadowBlur=4*s;
    ctx.fillStyle='#ffffff';ctx.font=`bold ${Math.round(8*s)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('✦',cx,H*.075);
  } else {
    const top=H*.22-14*s; // top of the head
    const tri=(x1,y1,x2,y2,x3,y3)=>{ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.lineTo(x3,y3);ctx.closePath();ctx.fill();};
    const dome=(col,r)=>{ctx.fillStyle=col;ctx.beginPath();ctx.arc(cx,top+9*s,(r||15)*s,Math.PI,0);ctx.fill();};
    if(hType==='firehat'){
      dome('#cc1111');ctx.fillRect(cx-19*s,top+6*s,38*s,4*s);
      ctx.fillStyle='#ffcc33';ctx.fillRect(cx-3*s,top-3*s,6*s,7*s);
    } else if(hType==='policecap'){
      ctx.fillStyle='#1a2a5a';ctx.fillRect(cx-15*s,top-6*s,30*s,11*s);
      ctx.fillStyle='#111';ctx.fillRect(cx-14*s,top+4*s,28*s,4*s);
      ctx.fillStyle='#ffcc33';ctx.beginPath();ctx.arc(cx,top-1*s,3*s,0,Math.PI*2);ctx.fill();
    } else if(hType==='knighthelm'){
      ctx.fillStyle='#b8c0c8';ctx.beginPath();ctx.arc(cx,H*.22,16*s,Math.PI,0);ctx.fill();ctx.fillRect(cx-16*s,H*.22,32*s,11*s);
      ctx.fillStyle='rgba(255,255,255,.3)';ctx.fillRect(cx-13*s,H*.22-12*s,3*s,22*s);
      ctx.fillStyle='#111';ctx.fillRect(cx-12*s,H*.205-2*s,24*s,4*s);
      ctx.fillStyle=hx(cd.plumeCol||0xcc1122);tri(cx-4*s,top-1*s,cx+4*s,top-1*s,cx+1*s,top-15*s);
    } else if(hType==='viking'){
      dome('#8a8f96');ctx.fillStyle='#6b4a2a';ctx.fillRect(cx-15*s,top+6*s,30*s,3*s);
      ctx.fillStyle='#f2ead8';tri(cx-13*s,top+4*s,cx-8*s,top+1*s,cx-22*s,top-11*s);tri(cx+13*s,top+4*s,cx+8*s,top+1*s,cx+22*s,top-11*s);
    } else if(hType==='clownwig'){
      [['#33cc66',-14,9],['#3388ff',14,9],['#ff3355',0,-3],['#ffcc00',-9,0],['#aa44ff',9,0]].forEach(([c,ox,oy])=>{ctx.fillStyle=c;ctx.beginPath();ctx.arc(cx+ox*s,top+oy*s,7*s,0,Math.PI*2);ctx.fill();});
      ctx.fillStyle='#ff1111';ctx.beginPath();ctx.arc(cx,H*.237,3*s,0,Math.PI*2);ctx.fill();
    } else if(hType==='detective'){
      dome('#8a6a3a');ctx.fillStyle='#7a5a2a';ctx.fillRect(cx-21*s,top+6*s,42*s,3*s);
      ctx.strokeStyle='#5a4020';ctx.lineWidth=1*s;for(let i=-2;i<=2;i++){ctx.beginPath();ctx.moveTo(cx+i*5*s,top-5*s);ctx.lineTo(cx+i*5*s,top+8*s);ctx.stroke();}
    } else if(hType==='witchhat'){
      ctx.fillStyle='#24102e';ctx.strokeStyle='#7a4aa8';ctx.lineWidth=1.2*s;
      ctx.fillRect(cx-20*s,top+2*s,40*s,3*s);ctx.strokeRect(cx-20*s,top+2*s,40*s,3*s);
      ctx.beginPath();ctx.moveTo(cx-12*s,top+3*s);ctx.lineTo(cx+12*s,top+3*s);ctx.lineTo(cx+7*s,top-25*s);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.fillStyle='#8833cc';ctx.fillRect(cx-11*s,top-1*s,22*s,3*s);
    } else if(hType==='gradcap'){
      ctx.fillStyle='#111';ctx.fillRect(cx-10*s,top-2*s,20*s,8*s);
      ctx.beginPath();ctx.moveTo(cx-20*s,top-3*s);ctx.lineTo(cx,top-9*s);ctx.lineTo(cx+20*s,top-3*s);ctx.lineTo(cx,top+2*s);ctx.closePath();ctx.fill();
      ctx.strokeStyle='#ffcc00';ctx.lineWidth=1.5*s;ctx.beginPath();ctx.moveTo(cx,top-3*s);ctx.lineTo(cx+14*s,top);ctx.lineTo(cx+14*s,top+11*s);ctx.stroke();
    } else if(hType==='hardhat'){
      dome('#ffcc00');ctx.fillRect(cx-19*s,top+6*s,38*s,3*s);
      ctx.fillStyle='#ffe066';ctx.fillRect(cx-2*s,top-6*s,4*s,13*s);
    } else if(hType==='cap'){
      dome(hx(cd.hatCol||0xcc1122),14.5);ctx.fillRect(cx-23*s,top+6*s,24*s,3*s);
      ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(cx,top-5*s,2*s,0,Math.PI*2);ctx.fill();
    } else if(hType==='supermask'){
      ctx.fillStyle='#111';ctx.fillRect(cx-12*s,H*.205-3.5*s,24*s,7*s);
    } else if(hType==='dinohood'){
      ctx.fillStyle='#33aa44';ctx.beginPath();ctx.arc(cx,H*.22,17*s,Math.PI*1.05,-Math.PI*.05);ctx.fill();
      ctx.fillStyle='#228833';[-10,-3,4,11].forEach(ox=>tri(cx+(ox-3)*s,top+3*s,cx+(ox+3)*s,top+3*s,cx+ox*s,top-6*s));
      ctx.fillStyle='#fff';for(let i=-3;i<=3;i++)tri(cx+(i*4-1.5)*s,H*.22-6*s,cx+(i*4+1.5)*s,H*.22-6*s,cx+i*4*s,H*.22-3*s);
    } else if(hType==='pumpkin'){
      ctx.fillStyle='#ff8800';ctx.beginPath();ctx.ellipse(cx,H*.22,18*s,15*s,0,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle='#d96f00';ctx.lineWidth=1.5*s;[-8,0,8].forEach(ox=>{ctx.beginPath();ctx.ellipse(cx+ox*s,H*.22,5*s,15*s,0,0,Math.PI*2);ctx.stroke();});
      ctx.fillStyle='#336622';ctx.fillRect(cx-1.5*s,H*.22-20*s,3*s,6*s);
      ctx.shadowColor='#ffaa00';ctx.shadowBlur=6*s;ctx.fillStyle='#ffdd33';
      tri(cx-10*s,H*.24,cx-2*s,H*.24,cx-6*s,H*.24-7*s);tri(cx+2*s,H*.24,cx+10*s,H*.24,cx+6*s,H*.24-7*s);
      ctx.fillRect(cx-7*s,H*.27,14*s,3*s);
    } else if(hType==='banana'){
      ctx.fillStyle='#ffe135';
      [-1,0,1].forEach(i=>{ctx.save();ctx.translate(cx+i*9*s,top+3*s);ctx.rotate(i*.6);ctx.beginPath();ctx.ellipse(0,-6*s,4.5*s,10*s,0,0,Math.PI*2);ctx.fill();ctx.restore();});
      ctx.fillStyle='#6b4a1a';ctx.fillRect(cx-2*s,top-13*s,4*s,5*s);
    } else if(hType==='cowboy'){
      ctx.fillStyle='#7a4a1e';
      ctx.beginPath();ctx.ellipse(cx,top+3*s,22*s,3.5*s,0,0,Math.PI*2);ctx.fill();
      ctx.fillRect(cx-10*s,top-9*s,20*s,12*s);
      ctx.fillStyle='#2a1505';ctx.fillRect(cx-10*s,top-1*s,20*s,3*s);
    } else if(hType==='chef'){
      ctx.fillStyle='#ffffff';
      ctx.fillRect(cx-10*s,top-8*s,20*s,11*s);
      [-7,0,7].forEach(ox=>{ctx.beginPath();ctx.arc(cx+ox*s,top-10*s,7*s,0,Math.PI*2);ctx.fill();});
    } else if(hType==='headset'){
      const hy=H*.22;
      ctx.strokeStyle='#1a1a22';ctx.lineWidth=3.5*s;
      ctx.beginPath();ctx.arc(cx,hy,16*s,Math.PI*1.05,Math.PI*1.95);ctx.stroke();
      ctx.shadowColor='#22ffee';ctx.shadowBlur=6*s;
      [-1,1].forEach(sd=>{ctx.fillStyle='#1a1a22';ctx.fillRect(cx+sd*16*s-3.5*s,hy-6*s,7*s,12*s);ctx.fillStyle='#22ffee';ctx.fillRect(cx+sd*16*s-3.5*s,hy-6*s,7*s,2*s);});
      ctx.shadowBlur=0;ctx.strokeStyle='#1a1a22';ctx.lineWidth=1.6*s;
      ctx.beginPath();ctx.moveTo(cx-15*s,hy+4*s);ctx.quadraticCurveTo(cx-12*s,hy+10*s,cx-5*s,hy+7*s);ctx.stroke();
      ctx.shadowColor='#ff3399';ctx.shadowBlur=5*s;ctx.fillStyle='#ff3399';
      ctx.beginPath();ctx.arc(cx-5*s,hy+7*s,2*s,0,Math.PI*2);ctx.fill();
    } else if(hType==='ownerhat'){
      ctx.fillStyle='#5a1a99';ctx.fillRect(cx-18*s,top+1*s,36*s,3*s);
      ctx.fillStyle='#6622aa';ctx.fillRect(cx-10*s,top-19*s,20*s,21*s);
      ctx.fillStyle='rgba(255,255,255,.18)';ctx.fillRect(cx-8*s,top-18*s,3*s,18*s);
      ctx.shadowColor='#ffcc00';ctx.shadowBlur=6*s;
      ctx.fillStyle='#ffcc33';ctx.fillRect(cx-10*s,top-4*s,20*s,4*s);
      ctx.font=`bold ${Math.round(7*s)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('★',cx,top-11*s);
    } else if(hType==='tophat'){
      ctx.fillStyle='#1c1c1c';ctx.strokeStyle='#6a6a7a';ctx.lineWidth=1.2*s;
      ctx.fillRect(cx-17*s,top+1*s,34*s,3*s);ctx.strokeRect(cx-17*s,top+1*s,34*s,3*s);
      ctx.fillRect(cx-10*s,top-17*s,20*s,19*s);ctx.strokeRect(cx-10*s,top-17*s,20*s,19*s);
      ctx.fillStyle='rgba(255,255,255,.15)';ctx.fillRect(cx-8*s,top-16*s,3*s,16*s);
      ctx.fillStyle='#aa1122';ctx.fillRect(cx-10*s,top-3*s,20*s,3*s);
    } else if(hType==='horns'){
      ctx.shadowColor='#ff0000';ctx.shadowBlur=5*s;ctx.fillStyle='#cc0000';
      tri(cx-11*s,top+5*s,cx-5*s,top+3*s,cx-14*s,top-8*s);
      tri(cx+11*s,top+5*s,cx+5*s,top+3*s,cx+14*s,top-8*s);
    } else if(hType==='halo'){
      ctx.shadowColor='#ffcc33';ctx.shadowBlur=10*s;ctx.strokeStyle='#ffee88';ctx.lineWidth=3*s;
      ctx.beginPath();ctx.ellipse(cx,top-7*s,12*s,3.5*s,0,0,Math.PI*2);ctx.stroke();
    } else if(hType==='bunny'){
      [-1,1].forEach(sd=>{
        ctx.fillStyle='#ffffff';ctx.beginPath();ctx.ellipse(cx+sd*6*s,top-10*s,4*s,13*s,sd*.15,0,Math.PI*2);ctx.fill();
        ctx.fillStyle='#ffaacc';ctx.beginPath();ctx.ellipse(cx+sd*6*s,top-10*s,2*s,9*s,sd*.15,0,Math.PI*2);ctx.fill();
      });
    } else if(hType==='cat'){
      ctx.fillStyle='#222222';
      tri(cx-13*s,top+6*s,cx-3*s,top+2*s,cx-12*s,top-8*s);
      tri(cx+13*s,top+6*s,cx+3*s,top+2*s,cx+12*s,top-8*s);
      ctx.fillStyle='#ff88aa';
      tri(cx-11*s,top+4*s,cx-6*s,top+2*s,cx-11*s,top-3*s);
      tri(cx+11*s,top+4*s,cx+6*s,top+2*s,cx+11*s,top-3*s);
    } else if(hType==='santa'){
      ctx.fillStyle='#cc0000';tri(cx-13*s,top+4*s,cx+13*s,top+4*s,cx+15*s,top-14*s);
      ctx.fillStyle='#ffffff';ctx.fillRect(cx-15*s,top+1*s,30*s,5*s);
      ctx.beginPath();ctx.arc(cx+15*s,top-14*s,3.5*s,0,Math.PI*2);ctx.fill();
    } else if(hType==='propeller'){
      ctx.fillStyle='#1133bb';ctx.beginPath();ctx.arc(cx,top+6*s,14*s,Math.PI,0);ctx.fill();
      ctx.fillStyle='#ffcc00';ctx.fillRect(cx-1*s,top-12*s,2*s,6*s);
      ctx.fillStyle='#dd1111';ctx.fillRect(cx-14*s,top-13*s,28*s,3*s);
    }
  }
  ctx.restore();
}

// The title-screen mirror shows your real 3D guard in the outfit (and pet) you have on, slowly turning
let mirror3={r:null,scene:null,cam:null,model:null,pet:null,key:'',failed:false,running:false};
function drawMirror(){
  if(!mirror3.failed&&typeof THREE!=='undefined'){
    try{mirrorBuild();if(!mirror3.running){mirror3.running=true;requestAnimationFrame(mirrorFrame);}return;}
    catch(e){console.warn('3D mirror unavailable',e);mirror3.failed=true;}
  }
  drawMirror2D();
  // three.js may still be loading: switch to the 3D mirror as soon as it's ready
  if(!mirror3.failed&&typeof THREE==='undefined'&&!mirror3.retry)mirror3.retry=setTimeout(()=>{mirror3.retry=null;drawMirror();},400);
}
function mirrorBuild(){
  const m=mirror3;
  if(!m.r){
    m.r=new THREE.WebGLRenderer({antialias:true,alpha:true});m.r.setSize(200,296,false);m.r.setClearColor(0,0);m.r.outputColorSpace=THREE.SRGBColorSpace;
    m.scene=new THREE.Scene();
    m.scene.add(new THREE.HemisphereLight(0xffffff,0x554477,1.3));
    const key=new THREE.DirectionalLight(0xffffff,1.8);key.position.set(-2,3,-4);m.scene.add(key);
    const rim=new THREE.DirectionalLight(0x88aaff,1.4);rim.position.set(3,2,3);m.scene.add(rim);
    const fl=new THREE.Mesh(new THREE.CircleGeometry(.9,32),new THREE.MeshStandardMaterial({color:0x1a1a2e,metalness:.6,roughness:.35}));fl.rotation.x=-Math.PI/2;m.scene.add(fl);
    m.cam=new THREE.PerspectiveCamera(30,200/296,.05,30);m.cam.position.set(0,1.15,-4.4);m.cam.lookAt(0,.97,0);
  }
  const name=IS_OWNER?'KEEVE':myName(),cos=wornCostume(),pet=wornPet(),key=name+'|'+cos+'|'+pet+'|'+myAcc();
  if(key===m.key)return;
  m.key=key;
  if(m.model)m.scene.remove(m.model);if(m.pet)m.scene.remove(m.pet);m.pet=null;
  m.model=buildGuardAvatar('mirror',name,cos==='default'?null:cos,0x334466,true);m.scene.add(m.model);
  addAcc(m.model,myAcc()); // the Little Keevy plush on your shoulder, the owner's VIP necklace
  if(pet&&typeof buildPetModel==='function'){
    const p=buildPetModel(pet),b=new THREE.Box3().setFromObject(p),h=b.getSize(new THREE.Vector3()).y||1;
    p.scale.multiplyScalar(.42/h);p.position.set(-.62,SHOP_PETS[pet].fly?1.15:0,-.15);p.rotation.y=Math.PI+.5;m.scene.add(p);m.pet=p;
  }
}
function mirrorFrame(){
  const m=mirror3,canvas=document.getElementById('ts-mirror'),ts=document.getElementById('title-screen');
  if(!canvas||!m.model){m.running=false;return;}
  requestAnimationFrame(mirrorFrame);
  if(!ts||ts.style.display==='none'||document.hidden)return;
  const t=performance.now()/1000;
  m.model.rotation.y=Math.sin(t*.7)*.55;
  for(const f of m.model.userData.fx||[])f(t);
  if(m.pet)m.pet.position.y=(SHOP_PETS[wornPet()]||{}).fly?1.15+Math.sin(t*2)*.06:Math.abs(Math.sin(t*3))*.04;
  m.r.render(m.scene,m.cam);
  if(canvas.width!==200){canvas.width=200;canvas.height=296;}
  const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
  const bg=ctx.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#141428');bg.addColorStop(1,'#06060f');
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  ctx.drawImage(m.r.domElement,0,0,W,H);
  // a soft mirror shine
  const sh=ctx.createLinearGradient(0,0,W,H);sh.addColorStop(0,'rgba(255,255,255,.07)');sh.addColorStop(.35,'rgba(255,255,255,0)');ctx.fillStyle=sh;ctx.fillRect(0,0,W,H);
  const cdata=SHOP_ITEMS[wornCostume()];
  const nm=(myName()||'YOU').slice(0,12).toUpperCase();
  ctx.fillStyle='rgba(0,0,0,.7)';ctx.fillRect(0,H*.88,W,H*.12);
  ctx.fillStyle=cdata?hexCss(OUTFIT_AURA[wornCostume()]||cdata.headCol):'#8888aa';
  ctx.font='bold 16px Courier New';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(nm,W/2,H*.94);
}
function drawMirror2D(){
  const canvas=document.getElementById('ts-mirror');
  if(!canvas)return;
  const ctx=canvas.getContext('2d');
  const W=canvas.width,H=canvas.height;
  ctx.clearRect(0,0,W,H);
  // Background
  const bg=ctx.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#111120');bg.addColorStop(1,'#060610');
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  // subtle floor reflection line
  ctx.fillStyle='rgba(50,50,80,.3)';ctx.fillRect(0,H*.82,W,1);

  const cdata=SHOP_ITEMS[wornCostume()]||null;
  const toHex=n=>'#'+((n||0)>>>0).toString(16).padStart(6,'0');
  const bodyCol=toHex(cdata?cdata.bodyCol:0x334466);
  const headCol=toHex(cdata?cdata.headCol:0xd4b896);
  const cx=W/2,s=W/100;

  // floor shadow
  ctx.fillStyle='rgba(0,0,0,.45)';ctx.beginPath();ctx.ellipse(cx,H*.86,20*s,5*s,0,0,Math.PI*2);ctx.fill();

  if(cdata&&cdata.capeCol){
    ctx.fillStyle=toHex(cdata.capeCol);
    ctx.beginPath();ctx.moveTo(cx-14*s,H*.31);ctx.lineTo(cx+14*s,H*.31);ctx.lineTo(cx+20*s,H*.74);ctx.lineTo(cx-20*s,H*.74);ctx.closePath();ctx.fill();
  }
  // legs
  ctx.fillStyle=bodyCol;
  ctx.fillRect(cx-10*s,H*.57,8*s,25*s);
  ctx.fillRect(cx+2*s,H*.57,8*s,25*s);
  // shoes
  ctx.fillStyle=cdata&&cdata.shoes?toHex(cdata.shoes):'#0d0d0d';
  ctx.fillRect(cx-12*s,H*.80,11*s,5*s);
  ctx.fillRect(cx+1*s,H*.80,11*s,5*s);

  // body
  ctx.fillStyle=bodyCol;
  ctx.beginPath();ctx.roundRect(cx-13*s,H*.30,26*s,28*s,3*s);ctx.fill();

  // collar/badge detail
  if(cdata){ctx.fillStyle='rgba(255,255,255,.12)';ctx.beginPath();ctx.arc(cx,H*.35,4*s,0,Math.PI*2);ctx.fill();}

  // arms
  ctx.fillStyle=bodyCol;
  ctx.fillRect(cx-20*s,H*.31,8*s,20*s);
  ctx.fillRect(cx+12*s,H*.31,8*s,20*s);
  // hands
  ctx.fillStyle=headCol;
  ctx.beginPath();ctx.arc(cx-16*s,H*.535,4.5*s,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(cx+16*s,H*.535,4.5*s,0,Math.PI*2);ctx.fill();

  if(cdata&&cdata.suit){
    // shiny gold sheen, lapels and a purple tie
    ctx.fillStyle='rgba(255,255,255,.25)';ctx.fillRect(cx-11*s,H*.31,3*s,26*s);
    ctx.fillStyle='#d9a400';
    ctx.beginPath();ctx.moveTo(cx-6*s,H*.30);ctx.lineTo(cx,H*.30+12*s);ctx.lineTo(cx-9*s,H*.30+8*s);ctx.closePath();ctx.fill();
    ctx.beginPath();ctx.moveTo(cx+6*s,H*.30);ctx.lineTo(cx,H*.30+12*s);ctx.lineTo(cx+9*s,H*.30+8*s);ctx.closePath();ctx.fill();
    ctx.fillStyle='#6622aa';
    ctx.beginPath();ctx.moveTo(cx-2.5*s,H*.30);ctx.lineTo(cx+2.5*s,H*.30);ctx.lineTo(cx+3*s,H*.30+17*s);ctx.lineTo(cx,H*.30+21*s);ctx.lineTo(cx-3*s,H*.30+17*s);ctx.closePath();ctx.fill();
  }
  if(cdata&&cdata.watch){
    ctx.save();ctx.shadowColor='#ffcc00';ctx.shadowBlur=5*s;
    ctx.fillStyle='#ffcc33';ctx.fillRect(cx-20.5*s,H*.31+14*s,9*s,3.5*s);
    ctx.beginPath();ctx.arc(cx-16*s,H*.31+15.7*s,3*s,0,Math.PI*2);ctx.fill();
    ctx.shadowBlur=0;ctx.fillStyle='#ffffff';ctx.beginPath();ctx.arc(cx-16*s,H*.31+15.7*s,1.6*s,0,Math.PI*2);ctx.fill();
    ctx.restore();
  }

  // neck
  ctx.fillStyle=headCol;ctx.fillRect(cx-4*s,H*.255,8*s,7*s);

  // head
  ctx.fillStyle=headCol;
  ctx.beginPath();ctx.arc(cx,H*.22,14*s,0,Math.PI*2);ctx.fill();

  // hat
  if(cdata&&cdata.hatType)drawMirrorHat(ctx,cdata.hatType,cx,H,s,cdata);

  // eyes (red glow)
  ctx.shadowColor='#ff0000';ctx.shadowBlur=6*s;
  ctx.fillStyle='#ff2200';
  ctx.beginPath();ctx.arc(cx-5*s,H*.205,3*s,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(cx+5*s,H*.205,3*s,0,Math.PI*2);ctx.fill();
  ctx.shadowBlur=0;

  // mouth (small grim line)
  ctx.strokeStyle='rgba(0,0,0,.5)';ctx.lineWidth=1.5*s;
  ctx.beginPath();ctx.moveTo(cx-4*s,H*.265);ctx.lineTo(cx+4*s,H*.265);ctx.stroke();

  // pet sitting beside you
  const mpet=wornPet();
  if(mpet){
    ctx.save();
    ctx.font=`${Math.round(20*s)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='bottom';
    const fly=SHOP_PETS[mpet].fly;
    ctx.fillText(SHOP_PETS[mpet].emoji,cx+30*s,fly?H*.4:H*.87);
    ctx.restore();
  }

  // costume name tag at bottom
  const nm=(document.getElementById('tsNameInput')?.value||'YOU').slice(0,12).toUpperCase()||'YOU';
  ctx.fillStyle='rgba(0,0,0,.7)';ctx.fillRect(0,H*.88,W,H*.12);
  ctx.fillStyle=cdata?toHex(cdata.headCol):'#8888aa';
  ctx.font=`bold ${Math.round(8*s)}px Courier New`;ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText(nm,cx,H*.94);
}
document.getElementById('tsJoinCode').addEventListener('input',function(){this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'');});
document.getElementById('tsJoinCode').addEventListener('keydown',function(e){if(e.key==='Enter')tsDoJoin();});

// ── LAN multiplayer ──
// When the game is opened from the LAN server, players connect through that server instead of the
// online PeerJS service. LanPeer mimics the parts of the PeerJS API the game uses.
let LAN_MODE=false,lanListTimer=null;
const LAN_WS_URL=(location.protocol==='https:'?'wss://':'ws://')+location.host+'/lan-ws';
class LanEvents{
  constructor(){this._h={};}
  on(e,f){(this._h[e]=this._h[e]||[]).push(f);return this;}
  _emit(e,...a){(this._h[e]||[]).slice().forEach(f=>{try{f(...a);}catch(err){console.error(err);}});}
}
class LanConn extends LanEvents{
  constructor(peer,remote,outgoing){super();this._p=peer;this.peer=remote;this.open=false;this._out=outgoing;this._retryUntil=0;this._everOpen=false;}
  send(d){if(this.open)this._p._raw('msg|'+this.peer+'|'+JSON.stringify(d));}
  close(){if(!this._p._conns[this.peer])return;this.open=false;this._p._raw('leave|'+this.peer);delete this._p._conns[this.peer];this._emit('close');}
  _opened(){this.open=true;this._retryUntil=0;if(this._everOpen)this._emit('reconnect');this._everOpen=true;this._emit('open');}
  _lost(){ // other side dropped: outgoing links keep retrying for a while before giving up
    this.open=false;
    if(!this._out||!this._everOpen){delete this._p._conns[this.peer];this._emit('close');return;}
    if(!this._retryUntil)this._retryUntil=performance.now()+12000;
    if(performance.now()>this._retryUntil){delete this._p._conns[this.peer];this._emit('close');return;}
    setTimeout(()=>{if(this._p._conns[this.peer]===this&&!this.open)this._p._raw('connect|'+this.peer);},1000);
  }
}
class LanPeer extends LanEvents{
  constructor(id){
    super();this.id=null;this._want=typeof id==='string'?id:'';this._conns={};this._queue=[];this.destroyed=false;
    this._token=Math.random().toString(36).slice(2)+Date.now().toString(36);this._fails=0;
    this._connectWs();
  }
  _connectWs(){
    const ws=this._ws=new WebSocket(LAN_WS_URL);
    ws.onopen=()=>{ws.send('hello|'+(this.id||this._want)+'|'+this._token+'|'+tsGetName().replace(/\|/g,''));};
    ws.onmessage=e=>this._onMsg(String(e.data));
    ws.onerror=()=>{if(!this.id)this._emit('error',{type:'network'});};
    ws.onclose=()=>{
      if(this.destroyed)return;
      for(const c of Object.values(this._conns))c.open=false;
      if(!this.id)return;
      // Lost the server (Wi-Fi blip): keep trying to get back in, then give up after ~20s
      if(++this._fails>20){for(const c of Object.values(this._conns))c._emit('close');this._conns={};this._emit('error',{type:'network'});return;}
      if(this._fails===1)toast('📡 Connection lost, reconnecting...',3000);
      setTimeout(()=>{if(!this.destroyed)this._connectWs();},1000);
    };
  }
  _raw(m){if(this._ws.readyState===1)this._ws.send(m);else if(this._ws.readyState===0)this._queue.push(m);}
  _onMsg(raw){
    const i=raw.indexOf('|'),t=i<0?raw:raw.slice(0,i),rest=i<0?'':raw.slice(i+1);
    if(t==='msg'){
      const j=rest.indexOf('|'),c=this._conns[rest.slice(0,j)];
      if(c&&c.open){let d;try{d=JSON.parse(rest.slice(j+1));}catch(e){return;}c._emit('data',d);}
    }
    else if(t==='welcome'){
      const again=!!this.id;this.id=rest;
      this._queue.forEach(m=>this._ws.send(m));this._queue=[];
      if(!again){this._emit('open',rest);return;}
      if(this._fails)toast('📡 Reconnected!',2000);
      this._fails=0;
      if(this._meta)this._raw('meta|'+this._meta);
      if(this._rooms)this._rooms.forEach(r=>this._raw('room|join|'+r));
      for(const c of Object.values(this._conns))if(c._out)this._raw('connect|'+c.peer);
    }
    else if(t==='rmsg'){
      const a=rest.indexOf('|'),b=rest.indexOf('|',a+1);if(a<0||b<0)return;
      let d;try{d=JSON.parse(rest.slice(b+1));}catch(e){return;}
      this._emit('roommsg',rest.slice(0,a),rest.slice(a+1,b),d);
    }
    else if(t==='rleave'){const a=rest.indexOf('|');this._emit('roomleave',rest.slice(0,a),rest.slice(a+1));}
    else if(t==='taken')this._emit('error',{type:'unavailable-id'});
    else if(t==='conn'){const c=new LanConn(this,rest,false);this._conns[rest]=c;this._emit('connection',c);c._opened();}
    else if(t==='accepted'){const c=this._conns[rest];if(c)c._opened();}
    else if(t==='nopeer'){
      const c=this._conns[rest];
      if(c&&c._everOpen)c._lost();
      else{delete this._conns[rest];this._emit('error',{type:'peer-unavailable'});}
    }
    else if(t==='leave'){const c=this._conns[rest];if(c)c._lost();}
  }
  connect(id){const c=new LanConn(this,id,true);this._conns[id]=c;this._raw('connect|'+id);return c;}
  meta(status){this._meta=status;this._raw('meta|'+status);}
  joinRoom(r){(this._rooms=this._rooms||new Set()).add(r);this._raw('room|join|'+r);}
  leaveRoom(r){if(this._rooms)this._rooms.delete(r);this._raw('room|leave|'+r);}
  roomSend(r,d){if(this.id)this._raw('rmsg|'+r+'|'+JSON.stringify(d));}
  destroy(){this.destroyed=true;for(const c of Object.values(this._conns))c.open=false;this._conns={};try{this._ws.close();}catch(e){}}
}
if(location.protocol.startsWith('http'))fetch('/lan-hosts',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
  if(!Array.isArray(j))return;
  LAN_MODE=true;window.Peer=LanPeer;
  document.getElementById('tsLanArea').style.display='';
  document.getElementById('tsCodeArea').style.display='none';
  document.getElementById('tsJoinNextBtn').style.display='none';
  const b=document.getElementById('ts-net-badge');
  const badgeInfo = getServerModeBadge();
  b.textContent=badgeInfo.text;b.style.color=badgeInfo.color;
  if(document.getElementById('tsJoinPanel').classList.contains('show'))lanStartListing();
  // Arrived from the owner's golden join on another copy of the game: open the in-progress list right away
  const qs=new URLSearchParams(location.search);
  if(qs.get('join')==='progress'){
    history.replaceState(null,'',location.pathname);
    const nm=qs.get('name');
    if(nm){const ni=document.getElementById('tsNameInput');ni.value=nm.slice(0,16);ni.dispatchEvent(new Event('input'));}
    if(isOwnerName(tsGetName()))tsOwnerJoin();else tsShowJoin();
  }
}).catch(()=>{});

function lanStartListing(){
  if(!LAN_MODE)return;
  lanStopListing();
  const refresh=()=>fetch('/lan-hosts',{cache:'no-store'}).then(r=>r.json()).then(renderLanList).catch(()=>renderLanList(null));
  refresh();lanListTimer=setInterval(refresh,1000);
}
function lanStopListing(){if(lanListTimer){clearInterval(lanListTimer);lanListTimer=null;}}
// 'lobby' = normal join (games still in the hub); 'playing' = the owner's golden join (nights in progress)
let lanListMode='lobby';
function renderLanList(hosts){
  const box=document.getElementById('tsLanList');
  if(!hosts){box._k='';box.innerHTML='<div class="ts-hint" style="color:#cc3333">Lost contact with the LAN server</div>';return;}
  hosts=hosts.filter(h=>h.id!=='keevys-'+OWNER_PRIVATE_CODE); // the owner's private server is never listed
  // 🔒 only your friends' servers (the owner can join any server)
  const ownerMe=isOwnerName(tsGetName()),allN=hosts.length;
  if(!ownerMe)hosts=hosts.filter(h=>frIsFriend(h.name));
  const hiddenN=allN-hosts.length;
  const lockedHint=hiddenN?`<div class="ts-hint" style="margin-top:6px;opacity:.8">🔒 ${hiddenN} more game${hiddenN>1?'s':''}, just for their friends</div>`:'';
  const noFriendsMsg=!ownerMe&&!FRND.list.length?'You can only join friends! Press 👥 FRIENDS to add friends.':null;
  const gsMode=GAME_MODE==='gameshow'&&lanListMode==='lobby';
  const open=gsMode?hosts:hosts.filter(h=>(h.status||'lobby')===lanListMode);
  const started=lanListMode==='lobby'&&!gsMode?hosts.filter(h=>h.status==='playing'):[];
  const key=lanListMode+gsMode+ownerMe+hiddenN+JSON.stringify(hosts)+frNames().join();if(box._k===key)return;box._k=key;
  if(noFriendsMsg&&box._said!==noFriendsMsg){box._said=noFriendsMsg;frSay(noFriendsMsg);}else if(!noFriendsMsg)box._said='';
  box.innerHTML='';
  if(gsMode){ // 🎤 Game Show: play in someone's show, or just watch it (your friends' games have a ⭐)
    if(!open.length){box.innerHTML='<div class="ts-hint" style="animation:blink 1.4s infinite">'+(noFriendsMsg||'No game shows yet... ask a friend to click PLAY WITH A FRIEND')+'</div>'+lockedHint;return;}
    const sorted=open.slice().sort((a,b)=>frIsFriend(b.name)-frIsFriend(a.name));
    for(const h of sorted){
      const code=String(h.id).replace(/^keevys-/,''),nm=(h.name||'Guard').toUpperCase(),playing=h.status==='playing',fr=frIsFriend(h.name);
      const row=document.createElement('div');row.style.cssText='display:flex;gap:6px;margin:4px 0;align-items:center';
      row.innerHTML=`<div style="flex:1;font-size:.75rem;letter-spacing:1px;color:${fr?'#ffcc33':'#ddd'}">${fr?'⭐ ':''}${escHtml(nm)}'S SHOW ${playing?'(ON AIR)':''} · 👥 ${Number(h.players)||1}</div>`;
      const play=document.createElement('button');play.className='ts-btn ts-btn-join';play.style.cssText='width:auto;padding:6px 10px;margin:0';play.textContent='▶ PLAY';
      play.disabled=playing;play.onclick=()=>{gsSetWatch(false);tsLanJoin(code,h.name);};
      const watch=document.createElement('button');watch.className='ts-btn';watch.style.cssText='width:auto;padding:6px 10px;margin:0';watch.textContent='👀 WATCH';
      watch.onclick=()=>{gsSetWatch(true);tsLanJoin(code,h.name);};
      row.append(play,watch);box.appendChild(row);
    }
    return;
  }
  if(!open.length&&!started.length){
    box.innerHTML=lanListMode==='playing'
      ?'<div class="ts-hint" style="animation:blink 1.4s infinite">No nights in progress right now...</div>'
      :'<div class="ts-hint" style="animation:blink 1.4s infinite">'+(noFriendsMsg||'Searching... ask a friend to click MAKE A SERVER')+'</div>';
    box.innerHTML+=lockedHint;
    return;
  }
  for(const h of open){
    const b=document.createElement('button');
    const nm=(h.name||'Guard').toUpperCase();
    b.className=lanListMode==='playing'?'ts-btn ts-owner-gold':'ts-btn ts-btn-join';b.style.margin='4px 0';
    b.textContent=lanListMode==='playing'?`👑 JUMP INTO ${nm}'S NIGHT  (👥 ${h.players})`:`▶ JOIN ${nm}'S GAME  (👥 ${h.players})`;
    b.onclick=()=>tsLanJoin(String(h.id).replace(/^keevys-/,''),h.name);
    box.appendChild(b);
  }
  for(const h of started){
    const b=document.createElement('button');
    b.className='ts-btn';b.disabled=true;b.style.margin='4px 0';
    b.textContent=`🔒 ${(h.name||'Guard').toUpperCase()}'S NIGHT ALREADY STARTED`;
    box.appendChild(b);
  }
  box.insertAdjacentHTML('beforeend',lockedHint);
}

// ── Owner tools & content creators ──
let CREATORS=[];
try{CREATORS=(JSON.parse(localStorage.getItem('keevys_creators')||'[]')||[]).map(String);}catch(e){}
function isOwnerName(n){return String(n||'').trim().toUpperCase()==='KEEVE';}
function isCreatorName(n){const u=String(n||'').trim().toUpperCase();return !!u&&!isOwnerName(u)&&CREATORS.some(c=>c.toUpperCase()===u);}
function roleIcon(n){return isOwnerName(n)?'👑 ':isCreatorName(n)?'🎬 ':'';}
// ── Creator abilities: extra powers the owner can give each content creator ──
const ABILITIES={
  bigblue:  {label:'Ride Big Blue',   icon:'🐦',desc:'press 8 (Back on a controller) to ride Big Blue',words:['big blue','bigblue','blue','bird','ride','mount','fly','flying']},
  invisible:{label:'Invisibility',    icon:'👻',desc:'press 1 (X+LB+RB on a controller) to turn invisible',words:['invis','invisible','invisibility','ghost','hide','hidden','vanish']},
  speed:    {label:'Super Speed',     icon:'⚡',desc:'you run 35% faster',words:['speed','fast','faster','quick','run','sprint','zoom']},
  health:   {label:'Extra Health',    icon:'❤️',desc:'you start every night with 150 HP',words:['health','hp','heart','tough','tank','strong','life','lives']},
  stamina:  {label:'Endless Stamina', icon:'🔋',desc:'you never get tired from running',words:['stamina','energy','endless','tired','breath','sprint forever']},
  tokens:   {label:'Double Tokens',   icon:'💰',desc:'you earn double Faz-Tokens every night',words:['token','tokens','coin','coins','money','rich','double','cash']},
  giant:    {label:'Giant',           icon:'🦖',desc:'you are 30% bigger (everyone sees it)',words:['giant','huge','tall','grow','enormous','massive']},
  tiny:     {label:'Tiny',            icon:'🐜',desc:'you are small and hard to spot',words:['tiny','small','mini','shrink','little','ant-size']},
  glow:     {label:'Glow',            icon:'🌈',desc:'rainbow sparkles swirl around you (everyone sees it)',words:['glow','shine','shiny','sparkle','rainbow','aura','light up','bright','star']},
  scare:    {label:'Scare Power',     icon:'💥',desc:'press G (LB+RB+Y on a controller) to make nearby animatronics run away, every 30 seconds',words:['scare','laser','fire','power','blast','zap','roar','boom','attack','beam','thunder','punch']},
  shield:   {label:'Shield',          icon:'🛡️',desc:'blocks the first hit you take each night',words:['shield','armor','armour','protect','block','invincible','safe','force field']},
  nightvision:{label:'Night Vision',  icon:'🌙',desc:'you can see much better in the dark',words:['night vision','vision','see','eyes','eye','dark','owl','x-ray','xray']}
};
let CREATOR_AB={};
try{CREATOR_AB=JSON.parse(localStorage.getItem('keevys_creator_abilities')||'{}')||{};}catch(e){}
// Turn whatever the owner typed ("make him super fast", "big blue + invisible", "everything") into powers
function parseAbilities(text){
  const t=' '+String(text||'').toLowerCase()+' ';
  if(/\b(all|every|everything|max)\b/.test(t))return Object.keys(ABILITIES);
  return Object.keys(ABILITIES).filter(k=>ABILITIES[k].words.some(w=>t.includes(w)));
}
function creatorAbilities(n){const u=String(n||'').trim().toUpperCase();for(const k in CREATOR_AB)if(k.toUpperCase()===u&&isCreatorName(n))return CREATOR_AB[k]||[];return [];}
// Abilities are either a built-in power ("speed") or one the owner made up: "c:<power>:<their name for it>"
function abilityPower(entry){return String(entry).startsWith('c:')?String(entry).split(':')[1]:String(entry);}
function abilityInfo(entry){
  const p=abilityPower(entry),b=ABILITIES[p]||{label:p,icon:'✨',desc:''};
  return String(entry).startsWith('c:')?{icon:b.icon,label:String(entry).split(':').slice(2).join(':'),power:b.label,desc:b.desc}:{icon:b.icon,label:b.label,power:b.label,desc:b.desc};
}
function hasAbility(n,ab){return creatorAbilities(n).some(e=>abilityPower(e)===ab);}
// Owner powers that can be handed out
function canRideBird(n){return isOwnerName(n)||hasAbility(n,'bigblue');}
function canGoInvisible(n){return isOwnerName(n)||hasAbility(n,'invisible');}
function myAbility(ab){return hasAbility(MY_NAME||tsGetName(),ab);}
function setCreators(data){
  // the LAN server sends {list:[names], abilities:{name:[...]}}; older servers sent just the list
  const list=Array.isArray(data)?data:data&&Array.isArray(data.list)?data.list:null;
  if(!list)return;
  const ab=data&&!Array.isArray(data)&&data.abilities&&typeof data.abilities==='object'?data.abilities:CREATOR_AB;
  const me=document.getElementById('tsNameInput').value,wasCreator=isCreatorName(me),hadAb=creatorAbilities(me).slice();
  const changed=JSON.stringify(CREATORS)!==JSON.stringify(list.map(String))||JSON.stringify(CREATOR_AB)!==JSON.stringify(ab);
  CREATORS=list.map(String);CREATOR_AB=ab;
  if(!wasCreator&&isCreatorName(me)&&setCreators.loaded){
    tsShowOwnerBanner(me.trim(),'creator');
    toast('🎬 You\'re now a CONTENT CREATOR! Check the shop for your free 🎧 Creator Hoodie and 📹 Camera Drone. Plus +50% tokens every night!',6000);
    [523,659,784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.15,'triangle',.3),i*110));
  }
  // tell a creator about any new ability the owner just gave them
  const fresh=creatorAbilities(me).filter(a=>!hadAb.includes(a));
  if(fresh.length&&setCreators.loaded)setTimeout(()=>toast('🎁 The owner gave you a new ability! '+fresh.map(a=>{const i=abilityInfo(a);return i.icon+' '+i.label+': '+i.desc;}).join(' · '),7000),wasCreator?0:6500);
  setCreators.loaded=true;
  try{localStorage.setItem('keevys_creators',JSON.stringify(CREATORS));localStorage.setItem('keevys_creator_abilities',JSON.stringify(CREATOR_AB));}catch(e){}
  updateRoleUI();
  if(changed||!document.getElementById('tsCreatorList').childElementCount)renderCreatorList();
}
function loadCreators(query){
  if(!location.protocol.startsWith('http'))return Promise.resolve();
  return fetch('/lan-creators'+(query||'')+(query?getOwnerPinQuery():''),{cache:'no-store'}).then(r=>r.ok?r.json():null).then(setCreators).catch(()=>{});
}
// ═══════════ OWNER UPDATES ═══════════
// The owner types any update name ("Winter Update", "Fall Update", "Dragon Taco Update"...). The game reads it,
// picks matching themes from a big library (several can mix), adds emojis for words it recognises (and any emojis
// typed in), and when nothing matches it still builds a one-of-a-kind look from the name itself. Then it decorates
// the title screen and the whole pizzeria. The LAN server keeps the update so every player gets it.
const UPD_THEMES=[
  {id:'winter',kw:['winter','snow','ice','icy','frozen','frost','cold','blizzard','arctic','polar','snowman','ski','sled','chill','freez','north pole','december','january'],
    emojis:['❄️','⛄','☃️','🧣','🧤','🐧','🏔️','🎿'],c:['#06142c','#1d4a7a','#bfe9ff','#ffffff'],p:'snow',snow:true,fog:0x9fb6d6,lights:[0x9fdcff,0xffffff,0x66aaff]},
  {id:'christmas',kw:['christmas','xmas','santa','holiday','jingle','elf','elves','reindeer','gift','present','noel','festive','candy cane','merry'],
    emojis:['🎄','🎅','🎁','🦌','🔔','🍪','⭐','🕯️'],c:['#0d2a12','#7a0f14','#ffd84a','#fff4e0'],p:'snow',snow:true,lights:[0xff2233,0x22ff55,0xffdd33,0x3399ff]},
  {id:'fall',kw:['fall','autumn','leaf','leaves','harvest','thanksgiving','cozy','acorn','maple','september','october','november','pumpkin spice'],
    emojis:['🍂','🍁','🎃','🌰','🍎','🥧','🦃','🌽'],c:['#2a1206','#7a3a0c','#ffb347','#ffe6c2'],p:'leaves',leaves:true,pumpkins:true,lights:[0xff8822,0xffcc33,0xcc3311]},
  {id:'halloween',kw:['halloween','spooky','haunt','ghost','witch','zombie','skeleton','skull','vampire','monster','bat','trick','treat','scary','creepy','grave','web','spider','boo'],
    emojis:['🎃','👻','🦇','🕸️','🕷️','💀','🍬','🧙'],c:['#12051e','#3d0f4a','#ff8a00','#e9d5ff'],p:'bats',pumpkins:true,glowPumpkins:true,fog:0x2a1a3a,lights:[0xff7700,0x9933ff,0x55ff33]},
  {id:'spring',kw:['spring','flower','bloom','blossom','garden','tulip','daisy','rose','petal','butterfly','bunny','easter','egg','april','may','march'],
    emojis:['🌸','🌷','🌼','🦋','🐣','🐰','🥚','🌱'],c:['#123018','#3f7a3a','#ffb7d5','#fff8e8'],p:'petals',lights:[0xff9ecb,0xfff07a,0xa8ff9e,0xb9a6ff]},
  {id:'summer',kw:['summer','beach','sun','sunny','vacation','tropical','island','pool','surf','sand','hot','heat','june','july','august','popsicle','ice cream'],
    emojis:['☀️','🏖️','🌴','🍉','🍦','🕶️','🐚','🏄'],c:['#0a3c6e','#1f9bd6','#ffd23f','#fffbe6'],p:'sparkle',lights:[0xffd23f,0xff7a59,0x38d6c4]},
  {id:'valentine',kw:['valentine','love','heart','crush','romance','cupid','kiss','sweetheart','february'],
    emojis:['💖','💘','💝','🌹','💌','🍫','💕','🧸'],c:['#3a0618','#a3164a','#ff7eb6','#ffe3ef'],p:'hearts',lights:[0xff3377,0xff99cc,0xffffff]},
  {id:'space',kw:['space','galaxy','star','planet','rocket','alien','moon','mars','astronaut','cosmic','universe','nasa','ufo','orbit','comet','meteor','nebula'],
    emojis:['🚀','🪐','👽','🌌','⭐','🛸','🌙','☄️'],c:['#05031a','#2a1060','#9b8cff','#e8e4ff'],p:'stars',fog:0x0a0620,lights:[0x7a5cff,0x33e0ff,0xff66ff]},
  {id:'ocean',kw:['ocean','sea','underwater','fish','shark','whale','mermaid','coral','reef','wave','aqua','water','submarine','octopus','dolphin','bubble'],
    emojis:['🐠','🐙','🐚','🦈','🐳','🌊','🫧','🪸'],c:['#022a3a','#0b6f86','#5ef2e8','#e6fffd'],p:'bubbles',fog:0x0d4a5a,lights:[0x33e0ff,0x2288ff,0x66ffcc]},
  {id:'party',kw:['party','birthday','celebrat','anniversary','festival','fiesta','confetti','cake','balloon','fun','carnival'],
    emojis:['🎉','🎂','🎈','🥳','🎊','🎁','🍰','🪅'],c:['#1a0838','#5a1a8a','#ffde3b','#ffffff'],p:'confetti',lights:[0xff3355,0x33ccff,0xffdd33,0x66ff66,0xcc66ff]},
  {id:'candy',kw:['candy','sweet','sugar','dessert','lollipop','chocolate','cookie','donut','cupcake','gumdrop','marshmallow'],
    emojis:['🍭','🍬','🧁','🍩','🍫','🍪','🍰','🍦'],c:['#3a0a2a','#c2407e','#ffb3e6','#fff0fa'],p:'confetti',lights:[0xff8ad8,0x8af3ff,0xfff38a]},
  {id:'rainbow',kw:['rainbow','pride','colorful','colourful','color','colour','unicorn','magic','sparkle','glitter'],
    emojis:['🌈','🦄','✨','💫','🌟','🎨'],c:['#160a2e','#3a1a6a','#ff7af5','#ffffff'],p:'confetti',lights:[0xff3333,0xff9933,0xffff33,0x33ff66,0x3399ff,0x9933ff]},
  {id:'dino',kw:['dino','dinosaur','jurassic','rex','raptor','fossil','prehistoric','volcano'],
    emojis:['🦖','🦕','🌋','🥚','🌿','🦴'],c:['#0e2010','#2f5a1e','#9be35a','#f1ffe0'],p:'leaves',lights:[0x88ff44,0xffaa22,0xff4422]},
  {id:'jungle',kw:['jungle','rainforest','safari','wild','animal','zoo','lion','tiger','monkey','elephant','parrot'],
    emojis:['🌴','🦁','🐒','🐘','🦜','🐯','🌿','🐍'],c:['#0a2412','#1d5a2a','#ffd166','#f2ffe8'],p:'leaves',lights:[0x66ff66,0xffcc33,0xff6633]},
  {id:'pirate',kw:['pirate','treasure','ship','captain','sail','parrot','anchor','gold','plunder','arr'],
    emojis:['🏴‍☠️','⚓','💰','🦜','🗺️','⚔️','🦑','💎'],c:['#0c1622','#3a2a14','#ffcc4a','#f5e6c8'],p:'sparkle',lights:[0xffcc33,0xcc4422,0x66ccff]},
  {id:'music',kw:['music','concert','song','band','rock','dance','disco','dj','rap','guitar','sing','karaoke','beat'],
    emojis:['🎵','🎸','🎤','🎶','🪩','🥁','🎧','🎹'],c:['#10051f','#4a0a6a','#00f0ff','#ffffff'],p:'notes',lights:[0xff00cc,0x00f0ff,0xffee00,0x7a00ff]},
  {id:'sports',kw:['sport','soccer','football','basketball','baseball','olympic','champion','trophy','game day','hockey','tennis','golf','race'],
    emojis:['⚽','🏀','🏈','⚾','🏆','🥇','🏒','🎾'],c:['#06220e','#0f5a2a','#ffd23f','#ffffff'],p:'confetti',lights:[0xffffff,0xffd23f,0x33aaff]},
  {id:'food',kw:['food','pizza','burger','taco','snack','feast','cheese','fries','hotdog','pasta','bbq'],
    emojis:['🍕','🍔','🌮','🍟','🌭','🧀','🥤','🍝'],c:['#2a0c04','#8a2a0a','#ffcf40','#fff2d6'],p:'confetti',lights:[0xffcc33,0xff4422,0x66dd44]},
  {id:'farm',kw:['farm','country','barn','cow','chicken','pig','tractor','ranch','horse','hay'],
    emojis:['🐄','🐔','🐷','🌾','🚜','🐴','🌻','🥕'],c:['#1e1406','#6a4a14','#ffd166','#fff6e0'],p:'leaves',lights:[0xffcc33,0xff6633,0x88dd44]},
  {id:'tech',kw:['robot','tech','cyber','neon','future','computer','digital','ai','laser','glitch','hack','code','pixel','retro','arcade','game'],
    emojis:['🤖','⚡','💾','🕹️','👾','🔋','🛰️','💻'],c:['#020a14','#06283a','#00ffd0','#d8fff8'],p:'pixels',fog:0x041820,lights:[0x00ffd0,0xff00aa,0x33aaff]},
  {id:'fire',kw:['fire','lava','flame','inferno','blaze','burn','dragon','phoenix','magma'],
    emojis:['🔥','🌋','🐉','☄️','🧨','💥'],c:['#1e0400','#6e1400','#ff8a1e','#ffe6c8'],p:'embers',fog:0x2a0800,lights:[0xff4400,0xffaa00,0xff2200]},
  {id:'night',kw:['night','midnight','moon','dark','shadow','owl','star light','dream','sleep'],
    emojis:['🌙','🦉','✨','🌌','🕯️','💤'],c:['#03031a','#14143a','#cfd8ff','#ffffff'],p:'stars',lights:[0xcfd8ff,0x7a8cff]},
  {id:'lucky',kw:['lucky','luck','clover','irish','patrick','leprechaun','shamrock'],
    emojis:['🍀','☘️','🌈','🪙','🎩','💚'],c:['#032010','#0f5a2a','#5dff8a','#eaffef'],p:'confetti',lights:[0x33ff66,0xffd23f]},
  {id:'newyear',kw:['new year','firework','countdown','midnight','celebration','sparkler','2025','2026','2027'],
    emojis:['🎆','🎇','🥂','🕛','🎉','✨'],c:['#05051a','#1a1a4a','#ffd84a','#ffffff'],p:'sparkle',lights:[0xffd84a,0xffffff,0xff66cc]},
  {id:'egypt',kw:['egypt','pyramid','mummy','pharaoh','desert','sphinx','camel'],
    emojis:['🏺','🐫','🌴','🏜️','👁️','🪲'],c:['#2a1a04','#8a6a24','#ffd27a','#fff4dc'],p:'sand',lights:[0xffd27a,0x33ccbb]},
  {id:'medieval',kw:['medieval','castle','knight','king','queen','princess','prince','kingdom','royal','crown','sword','shield','wizard','magic'],
    emojis:['🏰','🐉','⚔️','🛡️','👑','🧙','🦄','📜'],c:['#140a22','#3a2266','#ffcc4a','#f4e8ff'],p:'sparkle',lights:[0xffcc4a,0x9966ff,0xcc3333]},
  {id:'western',kw:['western','cowboy','wild west','desert','cactus','sheriff','rodeo','saloon'],
    emojis:['🤠','🌵','🐎','⭐','🏜️','🪢'],c:['#2a1206','#7a4a1a','#ffc266','#fff0d8'],p:'sand',lights:[0xffaa44,0xff6633]},
  {id:'circus',kw:['circus','clown','carnival','fair','ferris','juggle','acrobat','big top'],
    emojis:['🎪','🤡','🎠','🎡','🎈','🍿','🎢'],c:['#2a0410','#8a1424','#ffd23f','#ffffff'],p:'confetti',lights:[0xff3333,0xffffff,0xffd23f,0x3366ff]},
  {id:'hero',kw:['hero','superhero','power','super','villain','comic','cape'],
    emojis:['🦸','⚡','💥','🦹','🛡️','🌟'],c:['#0a0a2a','#1a3a8a','#ff3333','#ffffff'],p:'sparkle',lights:[0xff3333,0x3366ff,0xffd23f]},
  {id:'pets',kw:['pet','cat','kitten','dog','puppy','paw','hamster','bunny'],
    emojis:['🐱','🐶','🐾','🐹','🐰','🦴'],c:['#1e1210','#5a3a2a','#ffb38a','#fff3ec'],p:'paws',lights:[0xffb38a,0xffe08a]},
  {id:'japan',kw:['japan','ninja','samurai','sakura','anime','sushi','dojo','kawaii'],
    emojis:['🌸','🏯','🍣','🎋','🥷','🎎','🍡'],c:['#1a0610','#6a1a2a','#ffb7d0','#fff2f6'],p:'petals',lights:[0xff4466,0xffb7d0,0xffffff]},
  {id:'rain',kw:['rain','storm','thunder','cloud','umbrella','puddle','lightning'],
    emojis:['🌧️','☔','⛈️','🌈','🐸','💧'],c:['#0a1420','#24384e','#9fd0ff','#e8f4ff'],p:'rain',fog:0x223344,lights:[0x9fd0ff,0xffd23f]},
  {id:'horror',kw:['horror','horrible','horrify','nightmare','blood','bloody','fear','terror','terrify','evil','demon','cursed','dead','death','scary','scariest','frighten','dread','eerie','sinister','gore','creepy','killer','slasher'],
    emojis:['💀','🩸','👁️','🕯️','⚰️','🔪'],c:['#0a0000','#3a0000','#ff2222','#ffd0d0'],p:'embers',fog:0x1a0000,lights:[0xff1111,0x660000]},
  {id:'golden',kw:['gold','golden','rich','money','cash','coin','diamond','luxury','vip','royal','premium'],
    emojis:['💰','💎','👑','🪙','✨','🏆'],c:['#1a1200','#5a4200','#ffd84a','#fff8dc'],p:'sparkle',lights:[0xffd84a,0xffffff,0xffaa00]},
  {id:'gross',kw:['poop','poopy','poo','toilet','stink','stinky','smelly','gross','slime','slimy','mud','muddy','fart','sewer','garbage','trash','yucky','icky','booger'],
    emojis:['💩','🧻','🚽','🪰','🤢','🦨'],c:['#1a1206','#5a3a10','#9bd13a','#f2ffd6'],p:'flies',fog:0x3a3010,lights:[0x8a5a1a,0x9bd13a,0x6a4a10]},
  {id:'keevy',kw:['keevy','keeve','owl','animatronic','fnaf','five nights','anniversary'],
    emojis:['🦉','🎩','🍕','🎤','👾','⭐'],c:['#14080a','#5a1414','#ff3333','#ffd0d0'],p:'confetti',lights:[0xff3333,0xffaa00,0xffffff]}
];
// words the game knows an emoji for, used to make any made-up update look right
const UPD_WORDS={apple:'🍎',banana:'🍌',grape:'🍇',cherry:'🍒',lemon:'🍋',orange:'🍊',peach:'🍑',poop:'💩',poopy:'💩',toilet:'🚽',strawberry:'🍓',watermelon:'🍉',pineapple:'🍍',coconut:'🥥',avocado:'🥑',
  bread:'🍞',egg:'🥚',bacon:'🥓',pancake:'🥞',waffle:'🧇',popcorn:'🍿',noodle:'🍜',ramen:'🍜',soup:'🍲',salad:'🥗',sandwich:'🥪',burrito:'🌯',taco:'🌮',pizza:'🍕',burger:'🍔',fries:'🍟',
  milk:'🥛',juice:'🧃',soda:'🥤',coffee:'☕',tea:'🍵',honey:'🍯',cheese:'🧀',
  car:'🚗',truck:'🚚',bus:'🚌',train:'🚂',plane:'✈️',boat:'⛵',bike:'🚲',motorcycle:'🏍️',helicopter:'🚁',rocket:'🚀',
  dragon:'🐉',unicorn:'🦄',cat:'🐱',dog:'🐶',fox:'🦊',wolf:'🐺',bear:'🐻',panda:'🐼',koala:'🐨',tiger:'🐯',lion:'🦁',frog:'🐸',monkey:'🐵',chicken:'🐔',penguin:'🐧',
  bird:'🐦',duck:'🦆',eagle:'🦅',owl:'🦉',bee:'🐝',bug:'🐛',ant:'🐜',snail:'🐌',turtle:'🐢',snake:'🐍',lizard:'🦎',crab:'🦀',lobster:'🦞',shrimp:'🦐',squid:'🦑',
  horse:'🐴',cow:'🐮',pig:'🐷',sheep:'🐑',goat:'🐐',rabbit:'🐰',mouse:'🐭',hamster:'🐹',hedgehog:'🦔',bat:'🦇',shark:'🦈',whale:'🐳',dolphin:'🐬',octopus:'🐙',
  tree:'🌳',cactus:'🌵',mushroom:'🍄',rose:'🌹',sunflower:'🌻',leaf:'🍃',rock:'🪨',mountain:'⛰️',volcano:'🌋',
  sun:'☀️',moon:'🌙',star:'⭐',cloud:'☁️',rainbow:'🌈',lightning:'⚡',tornado:'🌪️',snowflake:'❄️',fire:'🔥',water:'💧',ice:'🧊',
  crown:'👑',ring:'💍',gem:'💎',diamond:'💎',key:'🔑',lock:'🔒',bomb:'💣',magnet:'🧲',robot:'🤖',alien:'👽',ghost:'👻',clown:'🤡',ninja:'🥷',zombie:'🧟',vampire:'🧛',
  wizard:'🧙',fairy:'🧚',mermaid:'🧜',genie:'🧞',king:'🤴',queen:'👸',princess:'👸',
  ball:'⚽',soccer:'⚽',basketball:'🏀',football:'🏈',baseball:'⚾',tennis:'🎾',bowling:'🎳',trophy:'🏆',medal:'🥇',
  music:'🎵',guitar:'🎸',drum:'🥁',piano:'🎹',trumpet:'🎺',violin:'🎻',microphone:'🎤',
  book:'📚',school:'🏫',pencil:'✏️',art:'🎨',paint:'🎨',camera:'📷',movie:'🎬',tv:'📺',phone:'📱',computer:'💻',game:'🎮',toy:'🧸',puzzle:'🧩',dice:'🎲',
  house:'🏠',castle:'🏰',city:'🏙️',island:'🏝️',tent:'⛺',bridge:'🌉',map:'🗺️',globe:'🌍',world:'🌍',earth:'🌍',
  heart:'❤️',smile:'😊',laugh:'😂',cool:'😎',angry:'😠',sad:'😢',sleep:'😴',crazy:'🤪',
  gift:'🎁',balloon:'🎈',candle:'🕯️',lamp:'💡',clock:'⏰',bell:'🔔',flag:'🚩',sword:'⚔️',shield:'🛡️',bow:'🏹',hammer:'🔨',tool:'🔧',
  science:'🔬',potion:'🧪',dna:'🧬',atom:'⚛️',magic:'🪄',slime:'🟢',cookie:'🍪',candy:'🍬',donut:'🍩',cake:'🎂',chocolate:'🍫',icecream:'🍦'};
let UPD=null; // the current update: {name, theme}
// how many letters you'd have to change to turn one word into the other
function updEdit(a,b){const d=[];for(let i=0;i<=a.length;i++){d[i]=[i];for(let j=1;j<=b.length;j++)d[i][j]=i?Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1)):j;}return d[a.length][b.length];}
function updThemeFor(name){
  const txt=' '+String(name||'').toLowerCase()+' ';
  // themes that match (several can mix); longer keyword matches count more
  // (spelling mistakes are fine: "horrer", "wintr" or "halloweeen" still match, as long as the word is close)
  const tw=txt.replace(/[^a-z ]/g,' ').split(/\s+/).filter(w=>w.length>=4);
  const close=(w,k)=>{if(k.length<4||k.includes(' '))return false;
    if(w.length>=5&&(w.startsWith(k)||k.startsWith(w)))return true; // "partying", "spook"
    if(k.length<5||w.length<5)return false; // short words have to be spelled right ("gold" isn't "cold")
    const max=k.length>=7?2:1;if(Math.abs(w.length-k.length)>max)return false;return updEdit(w,k)<=max;};
  const hits=[];
  for(const th of UPD_THEMES){let sc=0;for(const k of th.kw){if(txt.includes(k))sc+=k.length;else if(tw.some(w=>close(w,k)))sc+=k.length*.8;}if(sc)hits.push({th,sc});}
  hits.sort((a,b)=>b.sc-a.sc);
  // emojis typed in the name, then emojis for words we know
  const typed=[...String(name||'').matchAll(/\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic})*/gu)].map(m=>m[0]);
  const words=txt.replace(/[^a-z ]/g,' ').split(/\s+/).filter(w=>w&&w!=='update');
  const wordEm=[];for(const w of words){const e=UPD_WORDS[w]||UPD_WORDS[w.replace(/(es|s)$/,'')];if(e&&!wordEm.includes(e))wordEm.push(e);}
  let emojis=[...typed,...wordEm];
  hits.forEach(h=>h.th.emojis.forEach(e=>{if(!emojis.includes(e))emojis.push(e);}));
  const main=hits.length?hits[0].th:null;
  // colours: from the main theme, or made from the name itself so every update looks different
  let c;
  if(main)c=main.c.slice();
  else{let hsh=0;for(const ch of txt)hsh=(hsh*31+ch.charCodeAt(0))>>>0;const hue=hsh%360,h2=(hue+40+(hsh>>9)%80)%360;
    c=[`hsl(${hue},60%,8%)`,`hsl(${hue},55%,26%)`,`hsl(${h2},95%,65%)`,`hsl(${h2},100%,94%)`];}
  if(!emojis.length)emojis=['✨','🎉','⭐','🎈','🎊'];
  const lights=main?main.lights:[0,1,2,3].map(i=>hslHex(((parseInt(c[2].match(/\d+/))||0)+i*70)%360,.9,.6));
  const any=k=>hits.some(h=>h.th[k]);
  const STOP=['the','a','an','of','and','new','big','super','mega','with','for','to','in','on','my','our','is','it','this','that','update','updates','edition','version','part'];
  return {name:String(name).trim(),c,emojis:emojis.slice(0,14),words:words.filter(w=>w.length>2&&!STOP.includes(w)).slice(0,6),wordEm,p:main?main.p:(wordEm.length?'emoji':'confetti'),
    snow:any('snow'),leaves:any('leaves'),pumpkins:any('pumpkins'),glowPumpkins:any('glowPumpkins'),fog:main&&main.fog!=null?main.fog:null,
    lights,themes:hits.map(h=>h.th.id)};
}
function hslHex(h,s,l){const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1));return (Math.round(f(0)*255)<<16)|(Math.round(f(8)*255)<<8)|Math.round(f(4)*255);}
function updTitleText(name){let n=String(name||'').trim();if(!/update/i.test(n))n+=' Update';return n.toUpperCase();}

// ── Title screen ──
let updTitleRaf=0;
function updDecorateTitle(th){
  const ts=document.getElementById('title-screen');
  let deco=document.getElementById('upd-title'),banner=document.getElementById('upd-banner');
  cancelAnimationFrame(updTitleRaf);
  if(!th){if(deco)deco.remove();if(banner)banner.remove();document.body.classList.remove('has-update');return;}
  document.body.classList.add('has-update');
  document.body.style.setProperty('--upd-accent',th.c[2]);document.body.style.setProperty('--upd-light',th.c[3]);
  if(!deco){deco=document.createElement('div');deco.id='upd-title';ts.prepend(deco);}
  deco.style.background=`radial-gradient(ellipse at 50% 0%,${th.c[1]}cc,${th.c[0]}ee 60%,#000 100%)`;
  deco.innerHTML=`<canvas id="upd-fx"></canvas>
    <div class="upd-garland">${Array.from({length:24},(_,i)=>`<span style="animation-delay:${(i%6)*.25}s">${th.emojis[i%th.emojis.length]}</span>`).join('')}</div>
    <div class="upd-corner l">${th.emojis[0]}</div><div class="upd-corner r">${th.emojis[1%th.emojis.length]}</div>
    ${th.snow?'<div class="upd-snowbank"></div>':''}`;
  if(!banner){banner=document.createElement('div');banner.id='upd-banner';ts.insertBefore(banner,ts.querySelector('.title-logo'));}
  banner.textContent=`${th.emojis[0]} ${updTitleText(th.name)} ${th.emojis[0]}`;
  // falling particles
  const cv=document.getElementById('upd-fx'),ctx=cv.getContext('2d');
  const parts=[];const N=th.p==='rain'?120:70;
  const resize=()=>{cv.width=innerWidth;cv.height=innerHeight;};resize();
  for(let i=0;i<N;i++)parts.push(updParticle(th,true));
  let last=performance.now();
  const step=()=>{
    updTitleRaf=requestAnimationFrame(step);
    if(ts.style.display==='none'||document.hidden)return;
    if(cv.width!==innerWidth||cv.height!==innerHeight)resize();
    const now=performance.now(),dt=Math.min(.05,(now-last)/1000);last=now;
    ctx.clearRect(0,0,cv.width,cv.height);
    for(const q of parts){
      q.y+=q.vy*dt;q.x+=q.vx*dt+Math.sin(now/1000*q.w+q.ph)*q.sway*dt;q.r+=q.vr*dt;
      if(q.y>cv.height+40||q.y<-60||q.x<-60||q.x>cv.width+60)Object.assign(q,updParticle(th,false));
      updDrawParticle(ctx,th,q);
    }
  };
  step();
}
function updParticle(th,anyY){
  const W=innerWidth,H=innerHeight,up=th.p==='bubbles'||th.p==='embers';
  const em=th.emojis[(Math.random()*th.emojis.length)|0];
  return {x:Math.random()*W,y:anyY?Math.random()*H:(up?H+30:-30),vy:(up?-1:1)*(th.p==='rain'?520+Math.random()*200:30+Math.random()*60),
    vx:th.p==='rain'?-60:0,sway:th.p==='rain'?0:20+Math.random()*30,w:.5+Math.random()*1.5,ph:Math.random()*6,r:Math.random()*6,vr:(Math.random()-.5)*2,
    s:6+Math.random()*12,em,col:'#'+(th.lights[(Math.random()*th.lights.length)|0]>>>0).toString(16).padStart(6,'0')};
}
function updDrawParticle(ctx,th,q){
  const col=q.col;
  ctx.save();ctx.translate(q.x,q.y);ctx.rotate(q.r);ctx.globalAlpha=.85;
  switch(th.p){
    case 'snow':ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(0,0,q.s*.25,0,7);ctx.fill();break;
    case 'rain':ctx.strokeStyle='rgba(170,210,255,.7)';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-3,14);ctx.stroke();break;
    case 'confetti':case 'pixels':ctx.fillStyle=col;ctx.fillRect(-q.s*.35,-q.s*.2,q.s*.7,q.s*.4);break;
    case 'stars':case 'sparkle':ctx.fillStyle=th.p==='stars'?'#fff':col;ctx.beginPath();for(let i=0;i<8;i++){const a=i*Math.PI/4,rr=i%2?q.s*.12:q.s*.4;ctx.lineTo(Math.cos(a)*rr,Math.sin(a)*rr);}ctx.fill();break;
    case 'bubbles':ctx.strokeStyle='rgba(200,255,255,.8)';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(0,0,q.s*.35,0,7);ctx.stroke();break;
    case 'embers':ctx.fillStyle=col;ctx.shadowColor=col;ctx.shadowBlur=8;ctx.beginPath();ctx.arc(0,0,q.s*.15,0,7);ctx.fill();break;
    case 'sand':ctx.fillStyle='rgba(255,220,150,.7)';ctx.fillRect(0,0,2,2);break;
    default: // leaves, petals, hearts, bats, notes, paws, emoji: draw the theme's emojis
      ctx.font=`${q.s*1.6}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText({leaves:'🍂',petals:'🌸',hearts:'💖',bats:'🦇',notes:'🎵',paws:'🐾',flies:'🪰'}[th.p]||q.em,0,0);
  }
  ctx.restore();
}

// ── The pizzeria ──
// How each kind of update changes the mood of the whole pizzeria: light colour, brightness, fog and flicker.
// (Unknown updates get a gentle tint in the update's own colour.)
const UPD_MOOD={
  winter:{tint:0x9fd8ff,amt:.6,light:.95,amb:1.05,fog:0xcfe2f4,fogMul:3.2},
  christmas:{tint:0xffd9a0,amt:.3,light:1.05,amb:1,fog:0x1a2a1a,fogMul:1},
  fall:{tint:0xffa050,amt:.5,light:.85,amb:.9,fog:0x5a3a1a,fogMul:1.6},
  halloween:{tint:0x9b5cff,amt:.6,light:.5,amb:.55,fog:0x2a103a,fogMul:2.6,flicker:.25},
  horror:{tint:0xff1a1a,amt:.85,light:.26,amb:.22,fog:0x2a0000,fogMul:4.2,flicker:.7},
  spring:{tint:0xfff0f5,amt:.25,light:1.2,amb:1.2,fog:0xeaffea,fogMul:.6},
  summer:{tint:0xffe8a0,amt:.4,light:1.35,amb:1.35,fog:0xfff2c0,fogMul:.4},
  valentine:{tint:0xff6fa8,amt:.5,light:1,amb:1,fog:0x3a0a20,fogMul:1.2},
  space:{tint:0x8a6cff,amt:.65,light:.65,amb:.7,fog:0x0a0628,fogMul:1.6},
  ocean:{tint:0x33c8ff,amt:.75,light:.8,amb:.9,fog:0x0a5a6a,fogMul:3.6},
  party:{tint:0xffffff,amt:0,light:1.2,amb:1.15,fog:0x1a0838,fogMul:.8},
  candy:{tint:0xffb3e6,amt:.45,light:1.2,amb:1.2,fog:0x3a0a2a,fogMul:.8},
  tech:{tint:0x00ffd0,amt:.55,light:.65,amb:.7,fog:0x02141c,fogMul:1.9,flicker:.08},
  fire:{tint:0xff5a1a,amt:.7,light:.9,amb:.8,fog:0x3a0a00,fogMul:2.3,flicker:.15},
  night:{tint:0x6a7aff,amt:.55,light:.55,amb:.6,fog:0x05051a,fogMul:1.8},
  rain:{tint:0x9fb8d6,amt:.45,light:.75,amb:.8,fog:0x334455,fogMul:2.6,flicker:.08,lightning:true},
  golden:{tint:0xffd84a,amt:.5,light:1.2,amb:1.15,fog:0x2a1e00,fogMul:.9},
  dino:{tint:0xa8ff7a,amt:.35,light:.9,amb:.95,fog:0x1a3a12,fogMul:1.7},
  jungle:{tint:0xa8ff7a,amt:.4,light:.9,amb:.95,fog:0x143a10,fogMul:1.9},
  egypt:{tint:0xffc070,amt:.5,light:1.1,amb:1.1,fog:0x6a4a20,fogMul:1.5},
  western:{tint:0xffb060,amt:.5,light:1.05,amb:1.05,fog:0x5a3a1a,fogMul:1.4},
  pirate:{tint:0x7ac8ff,amt:.3,light:.85,amb:.9,fog:0x0c1622,fogMul:1.6},
  music:{tint:0xff00cc,amt:.4,light:.8,amb:.85,fog:0x10051f,fogMul:1.3,flicker:.05},
  japan:{tint:0xffb7d0,amt:.35,light:1.05,amb:1.05,fog:0x1a0610,fogMul:1},
  medieval:{tint:0xffaa55,amt:.45,light:.75,amb:.8,fog:0x140a22,fogMul:1.6},
  gross:{tint:0x9bd13a,amt:.45,light:.85,amb:.9,fog:0x4a4010,fogMul:2.6},
  night_:{tint:0,amt:0,light:1,amb:1,fog:null,fogMul:1}
};
// A tiny seeded random number generator, so every player's game puts the decorations in the same places
function updRng(seedText){let h=1779033703;for(const ch of seedText)h=Math.imul(h^ch.charCodeAt(0),3432918353),h=h<<13|h>>>19;
  return ()=>{h=Math.imul(h^h>>>16,2246822507);h=Math.imul(h^h>>>13,3266489909);return((h^=h>>>16)>>>0)/4294967296;};}
let updWorld=null;
const updEmojiTexCache={};
function updEmojiTex(e){
  if(updEmojiTexCache[e])return updEmojiTexCache[e];
  const t=canvasTex(128,128,(g,W,H)=>{g.clearRect(0,0,W,H);g.font='104px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(e,W/2,H/2+6);});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;return updEmojiTexCache[e]=t;
}
const _splatTex={};
function updSplatTex(col){
  if(_splatTex[col])return _splatTex[col];
  const t=canvasTex(128,128,(g,W,H)=>{g.clearRect(0,0,W,H);g.fillStyle=col;
    g.beginPath();g.arc(W/2,H/2,26,0,7);g.fill();
    for(let i=0;i<14;i++){const a=Math.random()*6.28,r=24+Math.random()*30,s=3+Math.random()*9;g.beginPath();g.arc(W/2+Math.cos(a)*r,H/2+Math.sin(a)*r,s,0,7);g.fill();
      g.lineWidth=s*.7;g.strokeStyle=col;g.beginPath();g.moveTo(W/2,H/2);g.lineTo(W/2+Math.cos(a)*r,H/2+Math.sin(a)*r);g.stroke();}
  });t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;return _splatTex[col]=t;
}
let _webTex=null;
function updWebTex(){
  if(_webTex)return _webTex;
  _webTex=canvasTex(128,128,(g,W,H)=>{g.clearRect(0,0,W,H);g.strokeStyle='rgba(230,230,230,.85)';g.lineWidth=1.2;
    for(let i=0;i<8;i++){const a=i/8*Math.PI/2;g.beginPath();g.moveTo(0,0);g.lineTo(Math.cos(a)*W*1.4,Math.sin(a)*H*1.4);g.stroke();}
    for(let r=14;r<W*1.3;r+=16){g.beginPath();for(let i=0;i<=8;i++){const a=i/8*Math.PI/2,rr=r+(i%2?4:0);i?g.lineTo(Math.cos(a)*rr,Math.sin(a)*rr):g.moveTo(Math.cos(a)*rr,Math.sin(a)*rr);}g.stroke();}
  });_webTex.wrapS=_webTex.wrapT=THREE.ClampToEdgeWrapping;return _webTex;
}
function updDecorateWorld(th){
  if(!scene)return;
  if(updWorld){scene.remove(updWorld.group);updRestoreMood();updWorld=null;}
  if(!th){updScreen(null);updStatues=[];statueHud();return;}
  const grp=new THREE.Group();grp.name='update-decor';scene.add(grp);
  const rng=updRng(th.name.toLowerCase());
  const R=(a,b)=>a+(b-a)*rng(),RI=n=>(rng()*n)|0,pickR=a=>a[RI(a.length)];
  const anims=[];
  updWorld={group:grp,th,particles:null,anims,mood:null};
  const okCell=(x,z)=>cell(cellOf(x),cellOf(z))===0;
  const keepClear=(x,z)=>inOffice(x,z)||!!doorAt(cellOf(x),cellOf(z)); // leave the office and doorways free to play in
  // every walkable floor square, split into inside and outside
  const inCells=[],outCells=[];
  for(let r=0;r<GH;r++)for(let c=0;c<GW;c++){if(grid[r][c]!==0)continue;const x=cc(c),z=cc(r);if(keepClear(x,z))continue;(isOutside(x,z)?outCells:inCells).push([c,r]);}
  // two thirds of the indoor decorations go in the original pizzeria (dining hall, halls, stage, lobby), where you spend the most time
  const mainCells=inCells.filter(([c,r])=>c<35&&r<31);
  const floorSpot=where=>{let L=where==='out'?outCells:where==='in'?inCells:(rng()<.55?inCells:outCells);
    if(L===inCells&&mainCells.length&&rng()<.66)L=mainCells;if(!L.length)return null;const [c,r]=pickR(L);return [cc(c)+R(-.6,.6),cc(r)+R(-.6,.6)];};
  // floor squares next to a wall (inside), with the direction into the room
  const wallSpot=()=>{for(let k=0;k<30;k++){const [c,r]=pickR(mainCells.length&&rng()<.66?mainCells:inCells);for(const [dc,dr] of [[1,0],[-1,0],[0,1],[0,-1]])if(cell(c+dc,r+dr)===1&&rng()<.6)return {x:cc(c)+dc*.93,z:cc(r)+dr*.93,nx:-dc,nz:-dr,ry:Math.atan2(-dc,-dr)};}return null;};
  const add=(o,x,y,z)=>{o.position.set(x,y,z);grp.add(o);return o;};
  // (the pizzeria is big now, so every recipe places 40% more than it says)
  const n=(count,where,fn)=>{for(let i=0;i<Math.round(count*1.4);i++){const s=floorSpot(where);if(s)fn(s[0],s[1],i);}};
  const nWall=(count,fn)=>{for(let i=0;i<Math.round(count*1.4);i++){const w=wallSpot();if(w)fn(w,i);}};
  // ── a little kit of props the recipes below build the pizzeria out of ──
  const B={
    sprite(e,size,x,y,z,o){const sp=new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({map:updEmojiTex(e),transparent:true,depthWrite:false},o||{})));sp.scale.set(size,size,1);return add(sp,x,y,z);},
    standee(e,size,x,z){return B.sprite(e,size,x,size/2+floorH(x,z),z);},
    hang(e,size,x,z,col){ // an emoji hanging from the ceiling on a string, swaying
      const top=isOutside(x,z)?3.4:WALL_H,y=top-R(.9,1.6);
      const g=new THREE.Group();add(g,x,top,z);
      mesh(G.cyl(.006,.006,top-y,4),M(col||0x999999),0,-(top-y)/2,0,g);
      const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:updEmojiTex(e),transparent:true,depthWrite:false}));sp.scale.set(size,size,1);sp.position.y=-(top-y)-size*.4;g.add(sp);
      const ph=rng()*6;anims.push(t=>{g.rotation.z=Math.sin(t*.9+ph)*.12;g.rotation.x=Math.cos(t*.7+ph)*.08;});return g;},
    decal(tex,size,x,z,o){const p=new THREE.Mesh(new THREE.PlaneGeometry(size,size),new THREE.MeshStandardMaterial(Object.assign({map:tex,transparent:true,depthWrite:false,roughness:.4},o||{})));p.rotation.set(-Math.PI/2,0,rng()*6.28);return add(p,x,floorH(x,z)+.015+rng()*.005,z);},
    wallDecal(tex,w,h,wl,y,o){const p=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshStandardMaterial(Object.assign({map:tex,transparent:true,depthWrite:false,roughness:.5},o||{})));p.rotation.y=wl.ry;return add(p,wl.x+wl.nx*.02,y,wl.z+wl.nz*.02);},
    pine(x,z,snow,lights){const g=new THREE.Group();add(g,x,floorH(x,z),z);const s=R(.8,1.25);g.scale.setScalar(s);
      mesh(G.cyl(.12,.15,.5,8),M(0x5a3a1a),0,.25,0,g);
      [[.95,1,.75],[.75,.9,1.4],[.52,.8,1.98]].forEach(([r,h,y])=>{mesh(G.cone(r,h,12),M(0x1e5a2a,{roughness:.9}),0,y,0,g);if(snow)mesh(G.cone(r*.62,h*.42,12),M(0xf4f8ff,{roughness:.9}),0,y+h*.3,0,g);});
      if(lights)for(let i=0;i<14;i++){const a=i*2.4,y=.5+i*.11,r=.85-i*.05;mesh(G.sph(.05,6),E(pickR(th.lights),2),Math.cos(a)*r,y,Math.sin(a)*r,g);}
      mesh(G.cone(.1,.2,5),E(0xffd84a,2),0,2.5,0,g);return g;},
    snowman(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);const w=M(0xf6f9ff,{roughness:.8});
      mesh(G.sph(.45,14),w,0,.42,0,g);mesh(G.sph(.33,14),w,0,1.05,0,g);mesh(G.sph(.24,14),w,0,1.52,0,g);
      [-1,1].forEach(k=>mesh(G.sph(.035,6),M(0x111111),k*.08,1.58,.21,g));mesh(G.cone(.04,.22,8),M(0xff7a12),0,1.52,.3,g).rotation.x=Math.PI/2;
      mesh(G.cyl(.2,.2,.08,12),M(0xcc2233),0,1.32,0,g);mesh(G.cyl(.16,.16,.26,12),M(0x111111),0,1.82,0,g);mesh(G.cyl(.25,.25,.03,14),M(0x111111),0,1.7,0,g);return g;},
    icicles(wl){const g=new THREE.Group();add(g,wl.x+wl.nx*.12,WALL_H,wl.z+wl.nz*.12);g.rotation.y=wl.ry;
      for(let i=0;i<7;i++){const l=R(.25,.7);mesh(G.cone(.05,l,6),M(0xd8f2ff,{transparent:true,opacity:.75,roughness:.05,metalness:.3}),-.6+i*.2,-l/2,0,g).rotation.x=Math.PI;}return g;},
    pumpkin(x,z,glow){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);const s=R(.25,.45);
      mesh(G.sph(s,14),M(0xff7a12,{roughness:.6}),0,s*.85,0,g).scale.set(1.15,.85,1.15);mesh(G.cyl(.03,.04,.12,6),M(0x3a6a1a),0,s*1.6,0,g);
      if(glow){const f=E(0xffbb33,2.4);[-1,1].forEach(k=>mesh(G.cone(.05,.08,3),f,k*s*.35,s*.95,s*1.1,g).rotation.x=-Math.PI/2);mesh(G.box(s*.8,.05,.02),f,0,s*.65,s*1.12,g);}return g;},
    web(wl){const p=new THREE.Mesh(new THREE.PlaneGeometry(1.3,1.3),new THREE.MeshBasicMaterial({map:updWebTex(),transparent:true,depthWrite:false,side:THREE.DoubleSide}));p.rotation.y=wl.ry;p.rotation.z=pickR([0,Math.PI/2]);return add(p,wl.x+wl.nx*.03,WALL_H-.66,wl.z+wl.nz*.03);},
    tomb(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(-.4,.4)+(isOutside(x,z)?0:R(0,6.28));g.rotation.z=R(-.12,.12);
      mesh(guardRoundedBox(.7,.9,.18,.18),M(0x6a6a72,{roughness:1}),0,.45,0,g);const t=textPlane(.5,.2,'R.I.P.',{bg:'#5a5a62',color:'#222',size:70});t.position.set(0,.6,.095);g.add(t);return g;},
    ghost(x,z){const sp=B.sprite('👻',R(.8,1.2),x,R(1.3,2.4),z,{opacity:.75});const ph=rng()*6,y0=sp.position.y;anims.push(t=>{sp.position.y=y0+Math.sin(t*1.3+ph)*.25;sp.material.opacity=.45+Math.sin(t*2+ph)*.3;});return sp;},
    writing(wl,text,col){const t=canvasTex(512,128,(g,W,H)=>{g.clearRect(0,0,W,H);g.font='bold 72px "Courier New"';g.fillStyle=col;g.textAlign='center';g.textBaseline='middle';g.fillText(text,W/2,H/2);
        for(let i=0;i<12;i++){g.fillRect(40+Math.random()*(W-80),H/2+20,4,10+Math.random()*40);}}); // dripping
      t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;return B.wallDecal(t,2.4,.6,wl,R(1.3,2.2),{emissive:new THREE.Color(col),emissiveIntensity:.25});},
    eyes(wl){const g=new THREE.Group();add(g,wl.x+wl.nx*.05,R(.6,2),wl.z+wl.nz*.05);g.rotation.y=wl.ry;const m=E(0xff1111,3);
      [-1,1].forEach(k=>mesh(G.sph(.04,8),m,k*.09,0,0,g));const ph=rng()*9;anims.push(t=>{g.visible=Math.sin(t*.8+ph)>-.6;});return g;},
    flowers(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);mesh(G.cyl(.55,.6,.12,16),M(0x5a3a1a),0,.06,0,g);mesh(G.cyl(.5,.5,.04,16),M(0x3a8a2a),0,.13,0,g);
      for(let i=0;i<12;i++){const a=i*2.39,r=R(.05,.45);mesh(G.cyl(.012,.012,.25,4),M(0x2a7a2a),Math.cos(a)*r,.26,Math.sin(a)*r,g);mesh(G.sph(.06,8),M(pickR([0xff6fa8,0xfff07a,0xb9a6ff,0xff9e5a,0xffffff])),Math.cos(a)*r,.4,Math.sin(a)*r,g);}return g;},
    plant(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);mesh(G.cyl(.22,.17,.4,12),M(0xb8643a),0,.2,0,g);
      for(let i=0;i<7;i++){const l=mesh(G.box(.08,.7,.02),M(0x2f8a3a),0,.6,0,g);l.rotation.set(R(-.5,.5),i*.9,R(-.6,.6));}return g;},
    butterfly(x,z){const sp=B.sprite('🦋',.35,x,R(1,2.5),z);const ph=rng()*6,x0=x,z0=z,y0=sp.position.y;anims.push(t=>{sp.position.set(x0+Math.sin(t*.6+ph)*1.2,y0+Math.sin(t*2.2+ph)*.3,z0+Math.cos(t*.5+ph)*1.2);sp.scale.x=.35*Math.abs(Math.sin(t*12+ph))+.05;});return sp;},
    umbrella(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);mesh(G.cyl(.03,.03,2.2,6),M(0xdddddd),0,1.1,0,g);
      const cols=[0xff4466,0xffffff,0x33aaff,0xffffff];for(let i=0;i<8;i++){const s=new THREE.Mesh(new THREE.ConeGeometry(1.1,.45,8,1,true,i/8*Math.PI*2,Math.PI*2/8),new THREE.MeshStandardMaterial({color:cols[i%4],side:THREE.DoubleSide}));s.position.y=2.2;g.add(s);}return g;},
    palm(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);const h=R(2.4,3.2),bend=R(-.2,.2);
      for(let i=0;i<8;i++)mesh(G.cyl(.12-i*.008,.14-i*.008,h/8,8),M(0x8a6a3a),Math.sin(bend)*i*.12,h/16+i*h/8,0,g);
      for(let i=0;i<7;i++){const l=mesh(G.box(1.5,.03,.32),M(0x2f9a3a),Math.sin(bend)*1,h,0,g);l.rotation.set(0,i*.9,-.45);l.geometry.translate(.75,0,0);}
      [-1,1].forEach(k=>mesh(G.sph(.1,8),M(0x5a3a1a),Math.sin(bend)+k*.1,h-.1,.08,g));return g;},
    beachball(x,z){const s=R(.2,.35);const b=mesh(G.sph(s,16),new THREE.MeshStandardMaterial({map:canvasTex(64,32,(g,W,H)=>{['#ff3344','#ffffff','#33aaff','#ffdd33','#ffffff','#33cc66'].forEach((c,i)=>{g.fillStyle=c;g.fillRect(i*W/6,0,W/6,H);});}),roughness:.3}),0,0,0);b.rotation.set(R(0,3),R(0,3),0);return add(b,x,floorH(x,z)+s,z);},
    sand(x,z){return B.decal(updSplatTex('rgba(232,204,140,.9)'),R(1.5,2.6),x,z);},
    planet(x,z){const top=WALL_H,y=top-R(1.1,1.8),g=new THREE.Group();add(g,x,y,z);const s=R(.25,.55);
      mesh(G.cyl(.006,.006,top-y,4),M(0x888888),0,(top-y)/2,0,g);mesh(G.sph(s,18),M(pickR([0xff9a5a,0x7ab8ff,0xd8a0ff,0x9aff9a,0xffe07a]),{roughness:.6}),0,0,0,g);
      if(rng()<.5){const r=mesh(new THREE.TorusGeometry(s*1.6,s*.12,4,32),M(0xe8d8b0),0,0,0,g);r.rotation.x=1.2;}const ph=rng()*6;anims.push(t=>{g.rotation.y=t*.3+ph;});return g;},
    rocket(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);mesh(G.cyl(.35,.4,2,16),M(0xeeeeee,{metalness:.4,roughness:.3}),0,1.3,0,g);mesh(G.cone(.35,.8,16),M(0xdd2222),0,2.7,0,g);
      [0,1,2,3].forEach(i=>{const f=mesh(G.box(.06,.6,.5),M(0xdd2222),Math.cos(i*Math.PI/2)*.4,.5,Math.sin(i*Math.PI/2)*.4,g);f.rotation.y=-i*Math.PI/2;});
      mesh(G.cyl(.14,.14,.05,16),M(0x66ccff,{emissive:0x113355}),0,1.7,.36,g).rotation.x=Math.PI/2;return g;},
    seaweed(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);const blades=[];for(let i=0;i<3;i++){const h=R(1.2,2.6),b=mesh(G.box(.12,h,.02),M(0x2f8a4a,{roughness:.6}),R(-.2,.2),h/2,R(-.2,.2),g);blades.push(b);}
      const ph=rng()*6;anims.push(t=>{blades.forEach((b,i)=>b.rotation.z=Math.sin(t*1.2+ph+i)*.18);});return g;},
    coral(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);const c=pickR([0xff6f91,0xff9a3c,0xb47aff,0xffd23f]);for(let i=0;i<6;i++){const b=mesh(G.cyl(.04,.07,R(.3,.8),6),M(c),R(-.2,.2),.25,R(-.2,.2),g);b.rotation.set(R(-.5,.5),0,R(-.5,.5));mesh(G.sph(.08,8),M(c),b.position.x,b.position.y+.25,b.position.z,g);}return g;},
    fish(x,z){const e=pickR(['🐠','🐟','🐡']);const sp=B.sprite(e,R(.4,.7),x,R(1,3),z);const ph=rng()*6,r=R(1.5,3),sp0=R(.3,.6),y0=sp.position.y;
      anims.push(t=>{const a=t*sp0+ph;sp.position.set(x+Math.cos(a)*r,y0+Math.sin(t*1.5+ph)*.2,z+Math.sin(a)*r);});return sp;},
    balloons(x,z,cols){const g=new THREE.Group();add(g,x,floorH(x,z),z);const bs=[];
      for(let i=0;i<5;i++){const h=R(1.6,2.4),b=mesh(G.sph(.22,12),M(pickR(cols),{roughness:.25}),R(-.3,.3),h,R(-.3,.3),g);b.scale.y=1.15;bs.push(b);
        mesh(G.cyl(.004,.004,h,4),M(0xdddddd),b.position.x/2,h/2,b.position.z/2,g);}
      mesh(G.box(.2,.2,.2),M(0x666666),0,.1,0,g);const ph=rng()*6;anims.push(t=>bs.forEach((b,i)=>b.position.y+=Math.sin(t*1.4+ph+i)*.002));return g;},
    present(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);const s=R(.3,.6),c=pickR(th.lights);
      mesh(G.box(s,s*.8,s),M(c),0,s*.4,0,g);mesh(G.box(s*1.02,s*.82,.06),M(0xffffff),0,s*.4,0,g);mesh(G.box(.06,s*.82,s*1.02),M(0xffffff),0,s*.4,0,g);
      [-1,1].forEach(k=>{const b=mesh(new THREE.TorusGeometry(.08,.025,6,12),M(0xffffff),k*.07,s*.85,0,g);b.rotation.y=Math.PI/2;});return g;},
    lollipop(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);const h=R(1.2,2.2);mesh(G.cyl(.04,.04,h,8),M(0xffffff),0,h/2,0,g);
      const d=mesh(G.cyl(.45,.45,.1,24),new THREE.MeshStandardMaterial({map:canvasTex(128,128,(c,W,H)=>{const col=['#ff4f9a','#ffffff','#ffd23f','#4fd2ff'];for(let i=0;i<40;i++){c.strokeStyle=col[i%4];c.lineWidth=8;c.beginPath();c.arc(W/2,H/2,i*1.6,i*.5,i*.5+1.6);c.stroke();}}),roughness:.25}),0,h,0,g);d.rotation.x=Math.PI/2;return g;},
    cane(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);const tex=canvasTex(32,128,(c,W,H)=>{for(let y=0;y<H;y+=16){c.fillStyle=(y/16)%2?'#ffffff':'#e01b2e';c.fillRect(0,y,W,16);}},1,3);
      const m=new THREE.MeshStandardMaterial({map:tex,roughness:.3});mesh(G.cyl(.08,.08,1.6,10),m,0,.8,0,g);const hk=mesh(new THREE.TorusGeometry(.22,.08,8,16,Math.PI),m,.22,1.6,0,g);return g;},
    gumdrop(x,z){const s=R(.15,.3);return add(new THREE.Mesh(new THREE.SphereGeometry(s,12,8,0,Math.PI*2,0,Math.PI/2),M(pickR([0xff4f9a,0x4fd2ff,0xffd23f,0x7aff5a,0xb47aff]),{roughness:.2})),x,floorH(x,z),z);},
    neon(wl,col){const p=mesh(G.box(R(1.4,2.4),.05,.04),E(col,2.5),0,0,0);p.rotation.y=wl.ry;return add(p,wl.x+wl.nx*.04,R(.4,2.6),wl.z+wl.nz*.04);},
    holo(x,z){const sp=B.sprite(pickR(th.emojis),R(.6,1),x,R(1.2,2),z,{blending:THREE.AdditiveBlending,opacity:.8});const ph=rng()*6,y0=sp.position.y;anims.push(t=>{sp.position.y=y0+Math.sin(t*1.8+ph)*.1;sp.material.opacity=Math.random()<.04?.1:.8;});return sp;},
    lava(x,z){return B.decal(updSplatTex('rgba(255,110,20,.95)'),R(.8,2),x,z,{emissive:new THREE.Color(0xff4400),emissiveIntensity:1.6});},
    burn(x,z){return B.decal(updSplatTex('rgba(20,10,5,.85)'),R(1,2.4),x,z);},
    hay(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);mesh(G.box(1.1,.55,.6),M(0xe0c060,{roughness:1}),0,.28,0,g);[-.3,.3].forEach(k=>mesh(G.box(.03,.57,.62),M(0x8a6a2a),k,.28,0,g));return g;},
    scarecrow(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);mesh(G.cyl(.05,.05,2,6),M(0x6a4a2a),0,1,0,g);const arm=mesh(G.cyl(.04,.04,1.6,6),M(0x6a4a2a),0,1.4,0,g);arm.rotation.z=Math.PI/2;
      mesh(G.box(.55,.7,.25),M(0x3a5a9a),0,1.3,0,g);mesh(G.sph(.22,12),M(0xff7a12),0,1.95,0,g);mesh(G.cone(.3,.35,12),M(0x8a6a2a),0,2.2,0,g);return g;},
    leafPile(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);const cols=[0xd2541c,0xe8962a,0xb83218,0xf2c230,0x8a4a1a];
      for(let i=0;i<26;i++){const a=rng()*6.28,r=rng()*.7;const l=mesh(G.box(.18,.02,.12),M(pickR(cols),{roughness:.9}),Math.cos(a)*r,.02+rng()*.18*(1-r),Math.sin(a)*r,g);l.rotation.set(rng(),rng()*6,rng());}return g;},
    chest(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);g.rotation.y=R(0,6.28);mesh(G.box(.9,.5,.55),M(0x6b3a1a),0,.25,0,g);mesh(G.box(.92,.12,.57),M(0xffcc33,{metalness:.9,roughness:.3}),0,.52,0,g);
      for(let i=0;i<6;i++)mesh(G.cyl(.06,.06,.02,10),M(0xffd84a,{metalness:.9,roughness:.25,emissive:0x332200}),R(-.3,.3),.6+i*.02,R(-.15,.15),g);return g;},
    barrel(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);mesh(G.cyl(.32,.32,.8,12),M(0x7a4a22),0,.4,0,g);[.15,.65].forEach(y=>mesh(G.cyl(.335,.335,.05,12),M(0x333333,{metalness:.6}),0,y,0,g));return g;},
    puddle(x,z){return B.decal(updSplatTex('rgba(120,170,220,.55)'),R(1,2.2),x,z,{metalness:.9,roughness:.05});},
    lantern(x,z){const top=WALL_H,y=top-R(.8,1.3),g=new THREE.Group();add(g,x,y,z);mesh(G.cyl(.006,.006,top-y,4),M(0x333333),0,(top-y)/2,0,g);
      mesh(G.cyl(.18,.18,.36,12),E(0xff3344,1.4),0,0,0,g);[-1,1].forEach(k=>mesh(G.cyl(.12,.12,.04,12),M(0x222222),0,k*.2,0,g));const ph=rng()*6;anims.push(t=>g.rotation.z=Math.sin(t+ph)*.08);return g;},
    cactus(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);const m=M(0x3a8a3a,{roughness:.8});mesh(G.cyl(.16,.18,1.6,10),m,0,.8,0,g);mesh(G.sph(.16,10),m,0,1.6,0,g);
      [-1,1].forEach(k=>{const h=R(.4,.7);mesh(G.cyl(.1,.1,.4,8),m,k*.28,.9,0,g).rotation.z=Math.PI/2;mesh(G.cyl(.1,.1,h,8),m,k*.45,.9+h/2,0,g);});return g;},
    torch(wl){const g=new THREE.Group();add(g,wl.x+wl.nx*.1,1.9,wl.z+wl.nz*.1);mesh(G.cyl(.04,.05,.5,6),M(0x5a3a1a),0,0,0,g).rotation.x=.3;const f=mesh(G.cone(.09,.22,8),E(0xff8a1e,2.5),0,.33,.08,g);
      const ph=rng()*6;anims.push(t=>{f.scale.y=.85+Math.sin(t*14+ph)*.15;});return g;},
    trophy(x,z){const g=new THREE.Group();add(g,x,floorH(x,z),z);const gm=M(0xffd84a,{metalness:.9,roughness:.25});mesh(G.box(.4,.3,.4),M(0x222222),0,.15,0,g);mesh(G.cyl(.05,.08,.4,8),gm,0,.5,0,g);mesh(G.cyl(.28,.12,.4,16,1,true),gm,0,.9,0,g);return g;}
  };
  const label=updTitleText(th.name);
  // the update's banners always go up: over the show stage, in the office, the lobby and on the front of the building
  const ban=(x,y,z,ry,w)=>{const b=textPlane(w,w*.16,label,{bg:th.c[1],color:th.c[3],border:th.c[2],glow:true,size:56});b.position.set(x,y,z);b.rotation.y=ry;grp.add(b);};
  ban(25,3.75,2.1,0,8);ban(25,3.15,37.9,Math.PI,4.2);if(okCell(59,5))ban(59,4.1,4.08,0,6);
  if(lotSign)ban(lotSign.position.x+.03,4.42,lotSign.position.z,Math.PI/2,7);
  // ── recipes: every kind of update builds the place differently ──
  const RECIPES={
    winter(){n(10,'in',(x,z)=>B.pine(x,z,true,false));n(10,'out',(x,z)=>B.pine(x,z,true,false));n(3,'in',(x,z)=>B.snowman(x,z));n(7,'out',(x,z)=>B.snowman(x,z));
      nWall(45,w=>B.icicles(w));n(24,'in',(x,z)=>B.decal(updSplatTex('rgba(245,250,255,.85)'),R(1,2.2),x,z,{roughness:.9}));snowOutside(true);lights(0.55);},
    christmas(){n(8,'in',(x,z)=>{B.pine(x,z,false,true);for(let k=0;k<3;k++)B.present(x+R(-1,1),z+R(-1,1));});n(6,'out',(x,z)=>B.pine(x,z,true,true));n(4,'out',(x,z)=>B.snowman(x,z));
      n(14,'in',(x,z)=>B.present(x,z));nWall(16,w=>B.hang(pickR(['🔔','⭐','🧦','🍬']),.45,w.x+w.nx*.4,w.z+w.nz*.4));snowOutside(false);lights(1);},
    fall(){n(18,'in',(x,z)=>B.leafPile(x,z));n(30,'out',(x,z)=>B.leafPile(x,z));n(8,'any',(x,z)=>B.hay(x,z));n(3,'out',(x,z)=>B.scarecrow(x,z));n(14,'any',(x,z)=>B.pumpkin(x,z,false));n(10,'in',(x,z)=>B.standee(pickR(['🍂','🍁','🌽','🍎']),R(.6,1),x,z));},
    halloween(){n(22,'any',(x,z)=>B.pumpkin(x,z,true));nWall(28,w=>B.web(w));n(12,'out',(x,z)=>B.tomb(x,z));n(4,'in',(x,z)=>B.tomb(x,z));n(16,'in',(x,z)=>B.hang('🦇',R(.4,.7),x,z,0x222222));n(10,'any',(x,z)=>B.ghost(x,z));n(8,'out',(x,z)=>B.hang('🕸️',.8,x,z));},
    horror(){
      const blood='rgba(110,0,0,.92)';
      n(40,'in',(x,z)=>B.decal(updSplatTex(blood),R(.6,1.8),x,z,{roughness:.15,metalness:.2}));
      nWall(26,w=>B.wallDecal(updSplatTex(blood),R(.8,1.6),R(.8,1.6),w,R(.5,2.4),{roughness:.15}));
      const msgs=['RUN','HE\'S BEHIND YOU','IT\'S ME','DON\'T LOOK BACK','HELP ME','NO ESCAPE','I SEE YOU','KEEVY IS WATCHING','YOU CAN\'T HIDE','GET OUT','5 NIGHTS','WAKE UP'];
      nWall(14,(w,i)=>B.writing(w,msgs[i%msgs.length],'#b00000'));
      nWall(18,w=>B.eyes(w));nWall(24,w=>B.web(w));
      n(12,'in',(x,z)=>B.hang(pickR(['🧸','🪆','🎎']),R(.5,.8),x,z,0x333333));
      n(10,'any',(x,z)=>B.tomb(x,z));
      n(8,'in',(x,z)=>B.standee(pickR(['💀','🩸','🔪','🕯️']),R(.5,.8),x,z));},
    spring(){n(18,'in',(x,z)=>B.flowers(x,z));n(14,'out',(x,z)=>B.flowers(x,z));n(10,'in',(x,z)=>B.plant(x,z));n(18,'any',(x,z)=>B.butterfly(x,z));n(8,'any',(x,z)=>B.standee(pickR(['🐰','🐣','🌷','🥚']),R(.6,1),x,z));},
    summer(){n(8,'any',(x,z)=>B.umbrella(x,z));n(8,'out',(x,z)=>B.palm(x,z));n(3,'in',(x,z)=>B.palm(x,z));n(16,'any',(x,z)=>B.beachball(x,z));n(14,'in',(x,z)=>B.sand(x,z));n(8,'any',(x,z)=>B.standee(pickR(['🍉','🍦','🐚','🦀','🕶️']),R(.5,.8),x,z));},
    valentine(){n(24,'in',(x,z)=>B.hang(pickR(['💖','💘','💕','💝']),R(.4,.7),x,z,0xff99bb));n(10,'any',(x,z)=>B.balloons(x,z,[0xff3377,0xff99cc,0xffffff]));n(10,'in',(x,z)=>B.standee(pickR(['🌹','🧸','🍫','💌']),R(.5,.8),x,z));lights(.6);},
    space(){n(18,'in',(x,z)=>B.planet(x,z));n(5,'any',(x,z)=>B.rocket(x,z));n(16,'in',(x,z)=>B.hang('⭐',R(.25,.45),x,z,0x666699));n(8,'any',(x,z)=>B.standee(pickR(['👽','🛸','🧑‍🚀','☄️']),R(.7,1.2),x,z));},
    ocean(){n(26,'any',(x,z)=>B.seaweed(x,z));n(16,'any',(x,z)=>B.coral(x,z));n(22,'any',(x,z)=>B.fish(x,z));n(4,'any',(x,z)=>B.chest(x,z));n(6,'any',(x,z)=>B.standee(pickR(['🐙','🦀','🐚','🦈']),R(.6,1.1),x,z));},
    party(){n(16,'any',(x,z)=>B.balloons(x,z,th.lights));n(14,'in',(x,z)=>B.present(x,z));n(30,'in',(x,z)=>B.decal(updSplatTex(['rgba(255,60,90,.8)','rgba(60,200,255,.8)','rgba(255,220,60,.8)'][RI(3)]),R(.3,.6),x,z));n(8,'in',(x,z)=>B.standee(pickR(['🎂','🥳','🎊','🪅']),R(.5,.9),x,z));lights(1);},
    candy(){n(12,'any',(x,z)=>B.lollipop(x,z));n(12,'any',(x,z)=>B.cane(x,z));n(24,'any',(x,z)=>B.gumdrop(x,z));n(8,'in',(x,z)=>B.standee(pickR(['🧁','🍩','🍬','🍫']),R(.5,.9),x,z));lights(.6);},
    tech(){nWall(40,w=>B.neon(w,pickR(th.lights)));n(12,'in',(x,z)=>B.holo(x,z));n(6,'in',(x,z)=>B.standee(pickR(['🤖','👾','💾']),R(.6,1),x,z));},
    fire(){n(30,'any',(x,z)=>B.lava(x,z));n(18,'in',(x,z)=>B.burn(x,z));nWall(12,w=>B.torch(w));n(10,'any',(x,z)=>{const sp=B.sprite('🔥',R(.5,1),x,.5+floorH(x,z),z);const ph=rng()*6;anims.push(t=>sp.scale.y=sp.scale.x*(.85+Math.sin(t*9+ph)*.15));});},
    night(){n(26,'in',(x,z)=>B.hang(pickR(['⭐','🌙','✨']),R(.25,.5),x,z,0x444466));n(6,'any',(x,z)=>B.standee(pickR(['🦉','🌙']),R(.6,1),x,z));},
    dino(){n(8,'any',(x,z)=>B.standee(pickR(['🦖','🦕']),R(1.6,2.6),x,z));n(10,'any',(x,z)=>{const e=mesh(G.sph(.25,12),M(0xf2ead8,{roughness:.6}),0,0,0);e.scale.y=1.3;add(e,x,.32+floorH(x,z),z);});n(14,'any',(x,z)=>B.plant(x,z));n(6,'out',(x,z)=>B.palm(x,z));},
    jungle(){n(8,'any',(x,z)=>B.palm(x,z));n(18,'any',(x,z)=>B.plant(x,z));n(16,'in',(x,z)=>B.hang('🌿',R(.5,.9),x,z,0x2f8a3a));n(8,'any',(x,z)=>B.standee(pickR(['🦁','🐒','🐘','🦜','🐯']),R(.8,1.4),x,z));},
    pirate(){n(6,'any',(x,z)=>B.chest(x,z));n(14,'any',(x,z)=>B.barrel(x,z));n(8,'in',(x,z)=>B.hang(pickR(['🏴‍☠️','⚓','🦜']),R(.5,.8),x,z));nWall(8,w=>B.torch(w));},
    music(){nWall(30,w=>B.neon(w,pickR(th.lights)));n(22,'in',(x,z)=>B.hang(pickR(['🎵','🎶']),R(.3,.5),x,z));n(8,'in',(x,z)=>{const s=mesh(G.box(.6,1,.5),M(0x151515),0,0,0);add(s,x,.5+floorH(x,z),z);mesh(G.cyl(.18,.18,.02,16),M(0x444444),0,.15,.26,s).rotation.x=Math.PI/2;});lights(.8);},
    sports(){n(14,'any',(x,z)=>B.standee(pickR(['⚽','🏀','🏈','⚾','🎾']),R(.4,.7),x,z));n(5,'in',(x,z)=>B.trophy(x,z));lights(.4);},
    food(){n(16,'any',(x,z)=>B.standee(pickR(th.emojis),R(.8,1.4),x,z));n(10,'in',(x,z)=>B.hang(pickR(['🍕','🌮','🍔']),R(.4,.6),x,z));},
    farm(){n(12,'any',(x,z)=>B.hay(x,z));n(3,'out',(x,z)=>B.scarecrow(x,z));n(10,'any',(x,z)=>B.standee(pickR(['🐄','🐔','🐷','🐴']),R(.8,1.4),x,z));n(12,'out',(x,z)=>B.flowers(x,z));},
    egypt(){n(14,'in',(x,z)=>B.sand(x,z));n(12,'any',(x,z)=>{const v=mesh(G.cyl(.18,.28,.8,12),M(0xc8843a),0,0,0);add(v,x,.4+floorH(x,z),z);});nWall(10,w=>B.torch(w));n(6,'any',(x,z)=>B.standee(pickR(['🐫','🏺','🪲']),R(.8,1.3),x,z));},
    medieval(){nWall(16,w=>B.torch(w));n(8,'in',(x,z)=>B.chest(x,z));n(8,'in',(x,z)=>B.hang(pickR(['🛡️','⚔️','👑']),R(.5,.8),x,z));n(4,'any',(x,z)=>B.standee('🐉',R(1.8,2.6),x,z));},
    western(){n(12,'any',(x,z)=>B.cactus(x,z));n(8,'any',(x,z)=>B.hay(x,z));n(8,'any',(x,z)=>B.barrel(x,z));n(10,'in',(x,z)=>B.sand(x,z));},
    circus(){n(12,'any',(x,z)=>B.balloons(x,z,[0xff3333,0xffffff,0x3366ff,0xffd23f]));n(8,'in',(x,z)=>B.standee(pickR(['🎪','🤡','🎠','🍿']),R(.7,1.2),x,z));lights(1);},
    japan(){n(18,'in',(x,z)=>B.lantern(x,z));n(10,'any',(x,z)=>B.plant(x,z));n(16,'in',(x,z)=>B.decal(updSplatTex('rgba(255,183,208,.7)'),R(.4,.9),x,z));},
    rain(){n(36,'any',(x,z)=>B.puddle(x,z));n(8,'in',(x,z)=>B.standee(pickR(['☔','🐸','🌂']),R(.5,.8),x,z));},
    golden(){n(10,'any',(x,z)=>B.chest(x,z));n(6,'in',(x,z)=>B.trophy(x,z));n(14,'in',(x,z)=>B.hang(pickR(['💎','👑','🪙']),R(.35,.6),x,z,0xffd84a));lights(.6);},
    lucky(){n(14,'any',(x,z)=>B.standee('🍀',R(.5,.9),x,z));n(6,'in',(x,z)=>B.chest(x,z));lights(.5);},
    newyear(){n(14,'any',(x,z)=>B.balloons(x,z,[0xffd84a,0xffffff,0x111111]));n(18,'in',(x,z)=>B.hang(pickR(['⭐','✨','🎉']),R(.3,.5),x,z));lights(1);},
    keevy(){n(10,'in',(x,z)=>B.standee(pickR(['🦉','🎩','🍕']),R(.7,1.2),x,z));n(16,'in',(x,z)=>B.hang('🦉',R(.35,.55),x,z));lights(.6);},
    gross(){ // Poopy's update: brown sludge everywhere, toilet paper streamers, flies and stinky green fumes
      n(40,'any',(x,z)=>B.decal(updSplatTex('rgba(92,58,18,.92)'),R(.7,1.9),x,z,{roughness:.15,metalness:.1}));
      nWall(18,w=>B.wallDecal(updSplatTex('rgba(92,58,18,.88)'),R(.6,1.3),R(.6,1.3),w,R(.4,1.8)));
      n(22,'in',(x,z)=>{const top=WALL_H,len=R(1.2,2.6),tp=mesh(G.box(.14,len,.01),M(0xf4f2ea,{roughness:1}),0,0,0);tp.rotation.y=R(0,6.28);add(tp,x,top-len/2,z);
        const ph=rng()*6;anims.push(t=>{tp.rotation.z=Math.sin(t*1.1+ph)*.08;});});
      n(14,'any',(x,z)=>B.standee(pickR(['💩','💩','🚽','🧻']),R(.6,1.2),x,z));
      n(12,'any',(x,z)=>{const f=B.sprite('🪰',.22,x,R(.8,1.8),z);const ph=rng()*6,y0=f.position.y;
        anims.push(t=>{f.position.set(x+Math.sin(t*3.1+ph)*.6,y0+Math.sin(t*5+ph)*.15,z+Math.cos(t*2.7+ph)*.6);});});
      n(10,'in',(x,z)=>{const g=B.sprite('💨',R(.6,1),x,R(.3,.8),z,{opacity:.5,color:0x9bd13a});const ph=rng()*6,y0=g.position.y;anims.push(t=>{g.position.y=y0+((t*.3+ph)%1)*.8;g.material.opacity=.5*(1-((t*.3+ph)%1));});});}
  };
  // themes without their own recipe borrow the closest one
  const ALIAS={hero:'party',pets:'spring',rainbow:'party',egypt:'egypt'};
  // string lights along the halls, the dining hall, the lobby and the fence (only for updates where they fit)
  let lightsDone=false;
  function lights(amount){
    if(lightsDone)return;lightsDone=true;
    const FXr=(GW-1)*C-.4,FZr=(GH-1)*C-.4;
    const runs=[[16.4,18,16.4,36],[33.6,18,33.6,36],[12.4,6.4,37.6,6.4],[12.4,17.6,37.6,17.6],[50.6,4.4,67.6,4.4],[50.6,11.6,67.6,11.6],[BW*C+1,2.4,FXr,2.4],[FXr,2.4,FXr,FZr],[2.4,FZr,FXr,FZr],[40.4,22.4,47.6,22.4],[2.4,18.4,13.6,18.4]];
    const pts=[];for(const [x0,z0,x1,z1] of runs){if(rng()>amount&&runs.length>3)continue;const L=Math.hypot(x1-x0,z1-z0),k=Math.max(2,Math.round(L/1.1));
      for(let i=0;i<=k;i++){const t=i/k,x=x0+(x1-x0)*t,z=z0+(z1-z0)*t;if(!okCell(x,z))continue;pts.push([x,(isOutside(x,z)?3.25:WALL_H-.3)-Math.sin(t*k*Math.PI)*.18,z]);}}
    if(!pts.length)return;
    const bulbs=new THREE.InstancedMesh(new THREE.SphereGeometry(.07,8,6),new THREE.MeshBasicMaterial({color:0xffffff}),pts.length);
    const mx=new THREE.Matrix4(),col=new THREE.Color();
    pts.forEach(([x,y,z],i)=>{mx.makeTranslation(x,y,z);bulbs.setMatrixAt(i,mx);bulbs.setColorAt(i,col.setHex(th.lights[i%th.lights.length]));});
    grp.add(bulbs);updWorld.bulbs=bulbs;
  }
  // a white blanket of snow outside, with drifts along the walls and fence
  let snowDone=false;
  function snowOutside(heavy){
    if(snowDone)return;snowDone=true;
    const snowM=new THREE.MeshStandardMaterial({color:0xf4f8ff,roughness:.9,emissive:0x2a3442});
    [[BW*C,0,GW*C,GH*C],[0,BH*C,BW*C,GH*C]].forEach(([x0,z0,x1,z1])=>{const p=mesh(new THREE.PlaneGeometry(x1-x0,z1-z0),snowM,(x0+x1)/2,.03,(z0+z1)/2,grp);p.rotation.x=-Math.PI/2;});
    const cnt=heavy?140:80,drift=new THREE.InstancedMesh(new THREE.SphereGeometry(1,10,6),snowM,cnt),mx=new THREE.Matrix4();
    for(let i=0;i<cnt;i++){let x,z;const s3=i%3;if(s3===0){x=BW*C+.6;z=1+rng()*(BH*C-2);}else if(s3===1){x=2+rng()*(BW*C-4);z=BH*C+.6;}else{x=(GW-1)*C-1+rng();z=3+rng()*((GH-1)*C-6);}
      const s=.5+rng()*.9;mx.compose(new THREE.Vector3(x,0,z),new THREE.Quaternion(),new THREE.Vector3(s,s*.35,s*.8));drift.setMatrixAt(i,mx);}
    grp.add(drift);
  }
  const done=new Set();
  th.themes.forEach(id=>{const rid=RECIPES[id]?id:ALIAS[id];if(rid&&RECIPES[rid]&&!done.has(rid)){done.add(rid);RECIPES[rid]();}});
  if(th.snow)snowOutside(false);
  // made-up updates (or ones with no recipe): the update's own emojis hang from the ceilings and stand all over
  if(!done.size){
    n(26,'in',(x,z)=>B.hang(pickR(th.emojis),R(.35,.65),x,z));
    n(16,'any',(x,z)=>B.standee(pickR(th.emojis),R(.8,1.6),x,z));
    n(24,'in',(x,z)=>B.decal(updEmojiTex(pickR(th.emojis)),R(.6,1),x,z,{roughness:.6}));
    n(10,'any',(x,z)=>B.balloons(x,z,th.lights));
    lights(.8);
  } else {
    // a few of the update's own emojis (including words from its name) join in too
    const own=th.wordEm&&th.wordEm.length?th.wordEm:th.emojis.slice(0,2);
    n(6,'any',(x,z)=>B.standee(pickR(own),R(.8,1.4),x,z));
  }
  // ── mood: light colour, darkness, fog ──
  const mid=th.themes.find(id=>UPD_MOOD[id]);
  updWorld.mood=mid?Object.assign({},UPD_MOOD[mid]):{tint:new THREE.Color(th.c[2]).getHex(),amt:.3,light:1,amb:1,fog:null,fogMul:1};
  updApplyTint();
  updScreen(th,th.themes.find(id=>UPD_VIG[id]));
  // ── particles drifting around you (snow and rain only fall outside) ──
  const N=th.p==='rain'?500:260,pos=new Float32Array(N*3),seeds=[];
  for(let i=0;i<N;i++)seeds.push([rng()*30-15,rng()*6,rng()*30-15,.6+rng()*.8]);
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pos,3));
  const ptex=['snow','rain','stars','sparkle','embers','bubbles','sand'].includes(th.p)?sparkTex():updEmojiTex({leaves:'🍂',petals:'🌸',hearts:'💖',bats:'🦇',notes:'🎵',paws:'🐾',flies:'🪰'}[th.p]||th.emojis[0]);
  const pcol=th.p==='snow'?0xffffff:th.p==='rain'?0x9fd0ff:th.p==='embers'?0xff8822:th.p==='bubbles'?0xbffcff:['stars','sparkle'].includes(th.p)?th.lights[0]:0xffffff;
  const pts2=new THREE.Points(pg,new THREE.PointsMaterial({color:pcol,size:th.p==='rain'?.06:['snow','stars','sparkle','embers','bubbles','sand'].includes(th.p)?.12:.32,map:ptex,transparent:true,depthWrite:false,
    blending:['leaves','petals','hearts','bats','notes','paws','flies','confetti','pixels','emoji'].includes(th.p)?THREE.NormalBlending:THREE.AdditiveBlending}));
  pts2.frustumCulled=false;grp.add(pts2);
  updWorld.particles={pts:pts2,pos,seeds,outdoorOnly:th.snow||th.p==='rain'||th.p==='sand',up:th.p==='bubbles'||th.p==='embers',fall:th.p==='rain'?9:th.p==='snow'?.8:.5};
  updBuildStatues(th,grp); // the 25 mini Keevy statues to collect
}
// A tint around the edges of your screen while you play: frost for winter, a dark bloody red for horror,
// deep blue for the ocean... [colour, strength, 'full' tints the whole screen a little too]
const UPD_VIG={winter:['220,240,255',.55],christmas:['200,40,40',.22],fall:['170,80,20',.32],halloween:['90,20,130',.55],horror:['80,0,0',.9],
  spring:['255,220,240',.22],summer:['255,230,150',.28],valentine:['255,100,160',.32],space:['40,20,100',.45],ocean:['0,90,140',.5,'full'],
  party:['255,80,200',.18],candy:['255,150,220',.26],tech:['0,255,200',.25],fire:['255,80,0',.42],night:['10,10,60',.5],rain:['60,80,110',.38,'full'],
  dino:['40,90,20',.32],jungle:['30,90,20',.38],egypt:['200,140,60',.3],western:['200,120,50',.3],golden:['255,200,60',.28],gross:['120,110,20',.45,'full'],medieval:['120,60,20',.35],japan:['255,183,208',.25]};
function updScreen(th,vid){
  let el=document.getElementById('upd-screen');
  if(!th){if(el)el.remove();return;}
  if(!el){el=document.createElement('div');el.id='upd-screen';document.getElementById('game').appendChild(el);}
  const [rgb,a,full]=vid?UPD_VIG[vid]:[th.c[2].startsWith('#')?parseInt(th.c[2].slice(1,3),16)+','+parseInt(th.c[2].slice(3,5),16)+','+parseInt(th.c[2].slice(5,7),16):'255,255,255',.18];
  el.style.background=`radial-gradient(ellipse at center,rgba(${rgb},0) 42%,rgba(${rgb},${a}) 100%)`+(full?`,rgba(${rgb},${a*.35})`:'');
  el.className=vid==='horror'?'horror':vid==='winter'?'frost':'';
}
// Lights the update recolours (the flashlight, door lights and jumpscare light keep their own colour)
const UPD_NO_TINT=['flash','doorL','doorR','doorLfill','doorRfill','js','waitRoom'];
function updApplyTint(){
  const m=updWorld&&updWorld.mood;if(!m)return;
  const tc=new THREE.Color(m.tint);
  for(const [k,l] of Object.entries(Lt)){
    if(!l||!l.color||UPD_NO_TINT.includes(k))continue;
    if(l.userData.updC0===undefined)l.userData.updC0=l.color.getHex();
    l.color.setHex(l.userData.updC0).lerp(tc,m.amt||0);
  }
  if(scene&&scene.fog&&scene.fog.userData===undefined)scene.fog.userData={};
  if(scene&&scene.fog&&scene.fog.userData.c0===undefined)scene.fog.userData.c0=scene.fog.color.getHex();
}
function updRestoreMood(){
  for(const l of Object.values(Lt))if(l&&l.color&&l.userData&&l.userData.updC0!==undefined)l.color.setHex(l.userData.updC0);
  if(scene&&scene.fog&&scene.fog.userData&&scene.fog.userData.c0!==undefined)scene.fog.color.setHex(scene.fog.userData.c0);
}
// Runs right after updateLights() every frame, on top of the night's normal lighting: brighter or darker,
// thicker fog in the update's colour, and flicker (or lightning) for the moody updates
const UPD_MAIN_LIGHTS=['office','dining','stage','supply','cove','kitchen','hallL','hallR'];
function updMood(){
  const m=updWorld&&updWorld.mood;if(!m||!scene)return;
  if((typeof BQ!=='undefined'&&BQ.sky)||(typeof SKYW!=='undefined'&&SKYW.saved))return; // not up in the cloud boss fight
  let f=m.light;
  if(m.flicker&&Math.random()<m.flicker*.08)f*=.12; // lights stutter
  for(const k of UPD_MAIN_LIGHTS)if(Lt[k])Lt[k].intensity*=f;
  if(Lt.amb)Lt.amb.intensity*=m.amb*(m.lightning&&Math.random()<.004?6:1);
  if(scene.fog){
    if(m.fog!=null)scene.fog.color.setHex(m.fog);
    scene.fog.density*=m.fogMul;
  }
}
function updWorldTick(dt){
  if(!updWorld||!updWorld.particles||!camera)return;
  const w=updWorld.particles,t=performance.now()/1000,cx=camera.position.x,cz=camera.position.z;
  for(let i=0;i<w.seeds.length;i++){
    const s=w.seeds[i];
    s[1]=(s[1]+(w.up?1:-1)*w.fall*s[3]*dt+6)%6;
    let x=cx+((s[0]-cx%30+45)%30-15),z=cz+((s[2]-cz%30+45)%30-15),y=s[1]+Math.sin(t+i)*.1;
    x+=Math.sin(t*.7+i)*.3;
    if(w.outdoorOnly&&!isOutside(x,z))y=-50; // no snow or rain falling indoors
    w.pos[i*3]=x;w.pos[i*3+1]=y;w.pos[i*3+2]=z;
  }
  w.pts.geometry.attributes.position.needsUpdate=true;
  for(const f of updWorld.anims)f(t); // swaying, floating, swimming and flickering props
  statueTick(dt,t);
  // twinkle the string lights
  if(updWorld.bulbs&&Math.random()<dt*2){updWorld.bulbs.material.color.setScalar(.75+Math.random()*.25);}
}

// ── Owner panel and syncing ──
function tsShowUpdatePanel(){
  if(!isOwnerName(tsGetName()))return;
  document.getElementById('tsMain').style.display='none';
  document.getElementById('tsUpdatePanel').classList.add('show');
  const inp=document.getElementById('tsUpdateInput');inp.value=UPD?UPD.name:'';updPreview();
  setTimeout(()=>inp.focus(),60);
}
function updPreview(){
  const v=document.getElementById('tsUpdateInput').value.trim(),el=document.getElementById('tsUpdatePreview');
  if(!v){el.textContent=UPD?'Current update: '+updTitleText(UPD.name):'No update right now.';return;}
  const th=updThemeFor(v);
  el.textContent=`${th.emojis.slice(0,6).join(' ')}  ·  ${th.themes.length?'Theme: '+th.themes.join(' + '):'A brand-new look made just for this update'}`;
}
document.getElementById('tsUpdateInput').addEventListener('input',updPreview);
document.getElementById('tsUpdateInput').addEventListener('keydown',e=>{if(e.key==='Enter')tsMakeUpdate();});
function tsMakeUpdate(v){
  if(!isOwnerName(tsGetName()))return;
  const name=(v===undefined?document.getElementById('tsUpdateInput').value:v).trim().slice(0,60);
  const err=document.getElementById('tsUpdateErr');err.textContent='';
  const was=UPD;
  applyUpdate(name);
  try{localStorage.setItem('keevys_update',name);}catch(e){}
  if(LAN_MODE)fetch('/lan-update?owner=KEEVE&set='+encodeURIComponent(name)+'&costume='+encodeURIComponent(wornCostume()||'')+getOwnerPinQuery(),{cache:'no-store'}).then(r=>r.json()).then(j=>{
    updSeen=j.v||'';updV=j.v||'';try{localStorage.setItem('keevys_update_seen',updSeen);}catch(e){}
    // taking an update down: the goodbye video with the top 3 statue collectors
    if(!name&&j.ended&&was)updShowVideo(updThemeFor(j.ended),wornCostume(),{farewell:true,top:j.top||[]});
  }).catch(()=>{err.textContent='Couldn\'t reach the LAN server. Only this computer got the update.';});
  else if(!name&&was)setTimeout(()=>updShowVideo(was,wornCostume(),{farewell:true,top:[]}),300);
  if(name)setTimeout(()=>updShowVideo(UPD,wornCostume()),400); // the owner sees the announcement too
  toast(name?`📢 ${updTitleText(name)} is out! Everyone's game is getting decorated.`:'🧹 The update is coming down. Time to announce the top statue collectors!',3500);
  if(name)[523,659,784,1047,1319].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.25),i*90));
  tsBack();
}
function applyUpdate(name){
  name=String(name||'').trim();
  if((UPD?UPD.name:'')===name)return;
  const th=name?updThemeFor(name):null;
  UPD=th;
  updDecorateTitle(th);
  updDecorateWorld(th);
}
// a new release (different stamp than this browser has seen) logs everyone off and plays the announcement video;
// taking an update down plays the goodbye video that announces the top 3 mini Keevy statue collectors
let updSeen=null,updV='';try{updSeen=localStorage.getItem('keevys_update_seen');}catch(e){}
function loadUpdate(){
  if(!LAN_MODE)return;
  fetch('/lan-update',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
    if(!j)return;
    const v=j.v||'';
    if(j.name)updV=v;
    applyUpdate(j.name||'');
    if((j.name||j.ended)&&v&&v!==updSeen&&v!=='0'){
      const first=updSeen===null; // a brand-new browser just shows the decorations, no surprise video
      updSeen=v;try{localStorage.setItem('keevys_update_seen',v);}catch(e){}
      if(!first&&!updVideo){
        if(j.name)updShowVideo(UPD,j.costume||'ownersuit');
        else updShowVideo(updThemeFor(j.ended),j.costume||'ownersuit',{farewell:true,top:j.top||[]});
      }
    } else if(updSeen===null){updSeen=v;try{localStorage.setItem('keevys_update_seen',v);}catch(e){}}
  }).catch(()=>{});
}

// ═══ STATUE HUNT PRIZES ═══
// When the owner takes an update down, the LAN server gives the top 3 mini Keevy statue collectors a prize:
// 🥇 rocket boosts (hold Backspace to fly), 🥈 the Little Keevy plush that sits on your shoulder (equip it in the
// Costume Shop), 🥉 a one-day pass to the Owner's Cave.
let MY_PRIZES={rocket:false,plush:false,caveUntil:0},prizesFor='';
function loadPrizes(){
  const n=tsGetName();if(!LAN_MODE||!n)return;
  fetch('/lan-prizes?name='+encodeURIComponent(n),{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
    if(!j||tsGetName()!==n)return;
    const had=Object.assign({},MY_PRIZES);
    MY_PRIZES={rocket:!!j.rocket,plush:!!j.plush,caveUntil:+j.caveUntil||0};prizesFor=n;
    // a brand-new prize: tell them about it
    if(had.rocket===false&&MY_PRIZES.rocket&&prizesFor===n&&had._known)toast('🚀 You won ROCKET BOOSTS! Hold BACKSPACE during a night to fly!',6000);
    if(had.plush===false&&MY_PRIZES.plush&&had._known)toast('🦉 You won the LITTLE KEEVY PLUSH! Equip it in the Costume Shop.',6000);
    if(!(had.caveUntil>Date.now())&&MY_PRIZES.caveUntil>Date.now()&&had._known)toast('🌈 You won a ONE-DAY PASS to the Owner\'s Cave! Look for the rainbow button.',6000);
    MY_PRIZES._known=true;
    prizeUI();
  }).catch(()=>{});
}
setInterval(()=>{if(!document.hidden)loadPrizes();},20000);setTimeout(loadPrizes,1500);
function hasCavePass(){return MY_PRIZES.caveUntil>Date.now();}
function prizeUI(){
  const n=tsGetName(),rb=document.getElementById('tsOwnerServerBtn');
  if(rb&&!isOwnerName(n)&&!isCreatorName(n)){
    if(hasCavePass()){const h=Math.max(1,Math.ceil((MY_PRIZES.caveUntil-Date.now())/3600000));rb.style.display='';rb.textContent=`🌈 GO TO THE OWNER'S CAVE (🎟️ ${h}h left)`;}
    else{rb.style.display='none';rb.textContent="🌈 GO TO THE OWNER'S CAVE";}
  }
  // (later, so this is safe even while the game is still loading at startup)
  setTimeout(()=>{try{
    if(document.getElementById('shop-overlay').classList.contains('show'))shopRefresh();
    drawMirror();
  }catch(e){}},0);
}
// 🥈 the Little Keevy plush: a soft little owl in a top hat, sitting on your left shoulder
function plushOn(){let on=false;try{on=localStorage.getItem('keevys_plush')==='1';}catch(e){}return MY_PRIZES.plush&&on;}
function buildPlush(){
  const g=new THREE.Group(),fuzz=new THREE.MeshStandardMaterial({color:0x8a8a92,roughness:1}),belly=new THREE.MeshStandardMaterial({color:0xd8d2c4,roughness:1});
  mesh(G.sph(.1,14),fuzz,0,.1,0,g).scale.set(1,1.1,.9);mesh(G.sph(.07,12),belly,0,.09,.05,g).scale.set(1,1.1,.6);
  mesh(G.sph(.085,14),fuzz,0,.24,0,g);
  [-1,1].forEach(s=>{const t=mesh(G.cone(.03,.07,6),fuzz,s*.05,.32,0,g);t.rotation.z=-s*.5;
    mesh(G.sph(.028,10),M(0xffffff),s*.033,.25,.07,g);mesh(G.sph(.015,8),M(0x111111),s*.035,.25,.093,g);
    const w=mesh(G.sph(.05,10),fuzz,s*.1,.11,0,g);w.scale.set(.4,1,.8);});
  mesh(G.cone(.015,.035,6),M(0xff9a3a),0,.22,.09,g).rotation.x=Math.PI/2;
  mesh(G.cyl(.035,.035,.06,10),M(0x111111),0,.35,0,g);mesh(G.cyl(.055,.055,.01,12),M(0x111111),0,.32,0,g);
  mesh(G.box(.06,.025,.02),M(0xff3366),0,.17,.085,g); // pink bow
  return g;
}
function addPlush(av){if(av.userData.plush)return;const p=buildPlush();p.position.set(-.23,1.0,.02);av.add(p);av.userData.plush=p;}
// 👑 the VIP necklace: only the owner gets it. A gold chain with a shiny pendant that says VIP.
function vipOn(){if(!isOwnerName(tsGetName()||MY_NAME))return false;let on=true;try{on=localStorage.getItem('keevys_vip')!=='0';}catch(e){}return on;}
let _vipTex=null;
function buildVipNecklace(){
  const g=new THREE.Group(),gold=new THREE.MeshStandardMaterial({color:0xffcc33,metalness:.9,roughness:.2,emissive:0x664400,emissiveIntensity:.35});
  const chain=mesh(new THREE.TorusGeometry(.095,.011,6,28),gold,0,0,-.01,g);chain.rotation.x=Math.PI/2-.45; // around the neck, dipping in front
  [-1,1].forEach(s=>{const c=mesh(G.cyl(.009,.009,.08,6),gold,s*.03,-.07,-.1,g);c.rotation.z=-s*.3;});     // chain hanging down to the pendant
  if(!_vipTex)_vipTex=canvasTex(128,64,(x,w,h)=>{
    const gr=x.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#fff2a8');gr.addColorStop(.5,'#ffc21a');gr.addColorStop(1,'#b37400');
    x.fillStyle=gr;x.fillRect(0,0,w,h);x.strokeStyle='#7a4a00';x.lineWidth=5;x.strokeRect(3,3,w-6,h-6);
    x.fillStyle='#1a0d00';x.font='bold 40px Arial Black, Arial';x.textAlign='center';x.textBaseline='middle';x.fillText('VIP',w/2,h/2+2);});
  const face=new THREE.MeshStandardMaterial({map:_vipTex,metalness:.6,roughness:.25,emissive:0xffffff,emissiveMap:_vipTex,emissiveIntensity:.35});
  const tag=mesh(G.box(.13,.065,.012),[gold,gold,gold,gold,gold,face],0,-.13,-.12,g); // the VIP side faces forward (-z)
  tag.rotation.x=-.12;
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xffe27a,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:.35}));
  sp.scale.set(.28,.28,1);sp.position.set(0,-.13,-.14);g.add(sp);
  return g;
}
function addVip(av){if(av.userData.vip)return;const n=buildVipNecklace();n.position.set(0,1.52,0);av.add(n);av.userData.vip=n;}
function myAcc(){return [plushOn()?'plush':'',vipOn()?'vip':''].filter(Boolean).join(',');}
function cleanAcc(a,name){return String(a||'').split(',').filter(x=>x==='plush'||(x==='vip'&&isOwnerName(name))).join(',');}
function addAcc(av,acc){const l=String(acc||'').split(',');if(l.includes('plush'))addPlush(av);if(l.includes('vip'))addVip(av);}
// first-person: you can see your plush sitting at the bottom-left of the screen
let plushFP=null;
function plushFPTick(){
  if(!camera)return;
  const on=plushOn()&&S.running&&!isAnimatronicPlayer&&!S.camUp&&!S.dead;
  if(on&&!plushFP){plushFP=buildPlush();plushFP.scale.setScalar(.22);plushFP.position.set(-.5,-.4,-.8);plushFP.rotation.y=.4;camera.add(plushFP);}
  if(plushFP)plushFP.visible=on;
  if(on)plushFP.rotation.z=Math.sin(performance.now()/500)*.06;
}
// 🥇 rocket boosts: hold Backspace to blast upward and fly around; let go to drift back down
let rocketH=0,rocketFX=null,rocketSndT=0;
function rocketTick(dt,moving){
  const can=MY_PRIZES.rocket&&!S.mounted&&!S.downed&&!S.dead&&!isAnimatronicPlayer&&!S.camUp;
  const boosting=can&&!!(keys.Backspace);
  const max=isOutside(P.x,P.z)?8:Math.max(0,WALL_H-2.05); // indoors you stay under the ceiling
  if(boosting)rocketH=Math.min(max,rocketH+3.4*dt);else rocketH=Math.max(0,rocketH-2.4*dt);
  if(rocketH>max)rocketH=max;
  // flames under you (you can see them at the bottom of the screen)
  if(!rocketFX&&camera){rocketFX=new THREE.Group();[-1,1].forEach(s=>{const f=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xff8a1e,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));f.position.set(s*.3,-.5,-.8);f.scale.set(.4,.7,1);rocketFX.add(f);});camera.add(rocketFX);}
  if(rocketFX){rocketFX.visible=boosting;if(boosting)rocketFX.children.forEach(f=>f.scale.y=.45+Math.random()*.35);}
  if(boosting){rocketSndT-=dt;if(rocketSndT<=0){rocketSndT=.12;beep(70+Math.random()*30,.12,'sawtooth',.06);}}
  return rocketH>.2?1.35:1; // faster while flying
}
// a teammate's rocket flames, under their feet
function avatarRocket(av,h){
  if(!(h>.05)){if(av.userData.rk)av.userData.rk.visible=false;return;}
  if(!av.userData.rk){const g=new THREE.Group();[-1,1].forEach(s=>{const f=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xff8a1e,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));f.position.set(s*.09,-.1,0);f.scale.set(.25,.5,1);g.add(f);});av.add(g);av.userData.rk=g;}
  av.userData.rk.visible=true;av.userData.rk.children.forEach(f=>f.scale.y=.35+Math.random()*.3);
}

// ═══ MINI KEEVY STATUES ═══
// Every update hides 25 little golden Keevy statues around the property (the same spots for everyone).
// Walk into one to collect it. The LAN server keeps score, and when the owner takes the update down,
// the goodbye video announces the top 3 collectors.
const STATUE_COUNT=25;
let updStatues=[];
function statueKey(){return 'keevys_statues_'+(updV||(UPD?UPD.name:''));}
function statueGot(){try{return new Set(JSON.parse(localStorage.getItem(statueKey())||'[]'));}catch(e){return new Set();}}
function buildMiniStatue(){
  const g=new THREE.Group(),gold=new THREE.MeshStandardMaterial({color:0xffd24a,metalness:.45,roughness:.3,emissive:0x7a4a00,emissiveIntensity:.8});
  mesh(G.cyl(.22,.26,.22,14),M(0x3a2a3a,{roughness:.4,metalness:.3}),0,.11,0,g);          // little marble pedestal
  mesh(G.sph(.17,14),gold,0,.38,0,g).scale.set(1,1.15,.9);                                // body
  mesh(G.sph(.14,14),gold,0,.62,0,g);                                                     // head
  [-1,1].forEach(s=>{const t=mesh(G.cone(.04,.12,6),gold,s*.09,.75,0,g);t.rotation.z=-s*.5; // ear tufts
    mesh(G.sph(.035,8),M(0x111111,{roughness:.2}),s*.05,.64,.11,g);});                    // eyes
  mesh(G.cone(.025,.06,6),M(0xff8a1e),0,.59,.14,g).rotation.x=Math.PI/2;                  // beak
  mesh(G.cyl(.06,.06,.1,10),M(0x111111),0,.79,0,g);mesh(G.cyl(.09,.09,.015,12),M(0x111111),0,.74,0,g); // tiny top hat
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xffd84a,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:.6}));
  glow.scale.set(1.2,1.2,1);glow.position.y=.5;g.add(glow);g.userData.glow=glow;
  return g;
}
function updBuildStatues(th,grp){
  updStatues=[];
  const rng=updRng(th.name.toLowerCase()+'|statues'),got=statueGot();
  const cells=[];
  for(let r=0;r<GH;r++)for(let c=0;c<GW;c++){if(grid[r][c]!==0)continue;const x=cc(c),z=cc(r);if(inOffice(x,z)||doorAt(c,r))continue;cells.push([x,z]);}
  for(let i=0;i<STATUE_COUNT&&cells.length;i++){
    const k=(rng()*cells.length)|0,[x,z]=cells.splice(k,1)[0],id='s'+i;
    const m=buildMiniStatue();m.position.set(x+(rng()-.5)*.8,floorH(x,z),z+(rng()-.5)*.8);m.rotation.y=rng()*6.28;grp.add(m);
    const st={id,m,x:m.position.x,z:m.position.z,got:got.has(id),ph:rng()*6};m.visible=!st.got;updStatues.push(st);
  }
  statueHud();
}
function statueHud(){
  let el=document.getElementById('statue-hud');
  if(!el){el=document.createElement('div');el.id='statue-hud';document.getElementById('game').appendChild(el);}
  const on=!!UPD&&updStatues.length&&S.running&&!isAnimatronicPlayer;
  el.style.display=on?'block':'none';
  if(on)el.textContent=`🦉 ${updStatues.filter(s=>s.got).length}/${updStatues.length} MINI KEEVYS`;
}
function statueTick(dt,t){
  if(!updStatues.length)return;
  for(const s of updStatues){if(s.got)continue;s.m.rotation.y+=dt*.8;s.m.position.y=floorH(s.x,s.z)+Math.sin(t*2+s.ph)*.05;s.m.userData.glow.material.opacity=.4+Math.sin(t*3+s.ph)*.2;}
  if(!S.running||S.dead||S.downed||isAnimatronicPlayer||S.camUp)return;
  for(const s of updStatues){
    if(s.got||Math.hypot(P.x-s.x,P.z-s.z)>1.1)continue;
    s.got=true;s.m.visible=false;
    const got=statueGot();got.add(s.id);try{localStorage.setItem(statueKey(),JSON.stringify([...got]));}catch(e){}
    [784,988,1319,1568].forEach((f,i)=>setTimeout(()=>beep(f,.1,'triangle',.25),i*70));
    const mine=updStatues.filter(x=>x.got).length;
    statueHud();
    toast(`🦉 You found a mini Keevy statue! (${mine}/${updStatues.length})`,2400);
    if(LAN_MODE)fetch(`/lan-statues?name=${encodeURIComponent(MY_NAME||tsGetName()||'Guard')}&got=${s.id}&costume=${encodeURIComponent(wornCostume()||'')}`,{cache:'no-store'}).then(r=>r.json()).then(j=>{
      const me=(MY_NAME||tsGetName()||'').toUpperCase(),rank=(j.top||[]).findIndex(p=>String(p.name).toUpperCase()===me)+1;
      if(rank>0&&rank<=3)setTimeout(()=>toast(`🏆 You're #${rank} on the statue leaderboard! Keep collecting!`,2600),1200);
    }).catch(()=>{});
  }
}
// ── The update announcement video ──
// Everyone gets logged off and watches a little show the game makes up on the spot: the owner, in their outfit,
// walks onto a stage decorated for the update and talks about it. The script is written from the update itself
// (its themes, its emojis and the words in its name), picked at random, so every release sounds different.
const UPD_TALK={
  winter:["It's snowing at Keevy's! The whole parking lot is buried in fresh snow.","We hung icy string lights through the halls, so you can see Keevy coming. Maybe.","Bundle up, guards. This night shift is going to be cold. Really cold.","Somebody built a snowman out back. Nobody knows who. Don't look at it too long."],
  christmas:["The pizzeria is all lit up for the holidays, with red and green lights everywhere!","Santa left presents all over the building. Keevy says he didn't peek. Keevy peeked.","Jingle bells, Keevy smells... don't tell him I said that."],
  fall:["The leaves are falling, and they piled up all over the back lot!","Pumpkins showed up around the pizzeria overnight. We didn't order them.","Grab a cozy sweater, because it's fall at Keevy's."],
  halloween:["The pizzeria is SPOOKIER than ever, and the pumpkins glow in the dark!","Bats moved into the vents. They're paying rent in candy.","Trick or treat, guards! And Keevy really, really likes tricks."],
  spring:["Flowers are blooming all over Keevy's, and the halls smell like a garden!","Butterflies got into the dining hall. Lily keeps trying to catch them.","Spring cleaning? Nope. Spring DECORATING!"],
  summer:["Summer is HERE! Grab your sunglasses, the pizzeria is a beach party now.","We swapped the night shift snacks for ice cream. You're welcome.","It's so hot even Poopy is melting. Wait, he always looks like that."],
  valentine:["Love is in the air at Keevy's! There are hearts everywhere!","Keevy wrote everyone a valentine. Most of them just say 'I SEE YOU'.","Bring someone you love on the night shift. Then hide together."],
  space:["Blast off! Keevy's Pizzeria just went to OUTER SPACE!","There are planets in the dining hall and stars in every hallway.","Balloon Boy says he saw a UFO in the parking lot. We believe him. Mostly."],
  ocean:["Dive in! The whole pizzeria is under the sea now!","Bubbles are floating through the halls, and something big is swimming nearby.","Lily is SO happy. She's a pirate fox, and there's finally an ocean."],
  party:["It's a PARTY at Keevy's! Confetti, balloons and cake for everybody!","The party room got a little out of hand. In a good way.","Even the animatronics are dancing. Please don't dance with them."],
  candy:["Everything is made of candy now! Okay, not everything. Don't lick the walls.","Lollipops, cupcakes and donuts are hiding all over the pizzeria."],
  rainbow:["The pizzeria went full RAINBOW! Every color you can think of!","Sparkles everywhere. We're still finding glitter in Keevy's feathers."],
  dino:["The dinosaurs are BACK, and they're stomping around the pizzeria!","Somebody found a giant egg in the basement. It's... wiggling."],
  jungle:["Welcome to the jungle! Watch out for monkeys in the vents.","The pizzeria is wild now. Like, actually wild."],
  pirate:["Ahoy, guards! There's treasure hidden all over Keevy's!","Lily is in charge now. She made everyone call her Captain."],
  music:["Turn it up! The pizzeria is a giant concert now!","Keevy has his microphone, and he WILL sing. You've been warned."],
  sports:["It's game day at Keevy's! Who's ready to win?","Trophies for everybody who survives till six. Run fast!"],
  food:["Pizza, burgers, tacos and more! This update is DELICIOUS.","The kitchen is open all night. Just don't ask what's in the sauce."],
  farm:["Yee-haw! Keevy's is a farm now, with hay and animals everywhere.","There's a cow in the dining hall. It won't leave. We named it."],
  tech:["Beep boop! Keevy's just got a futuristic upgrade!","Neon lights, glitchy screens and robots. It's the future, guards."],
  fire:["Things are heating up! The pizzeria is on FIRE. Not literally. Probably.","Watch out for the embers floating through the halls."],
  night:["The stars came out over the pizzeria, and the moon is watching too.","Keevy loves this one. He IS an owl, after all."],
  lucky:["Feeling lucky? Four-leaf clovers are hiding all over Keevy's!"],
  newyear:["Happy New Year from Keevy's! Fireworks all night long!"],
  egypt:["We found a pyramid in the basement. Please do not open the mummy."],
  medieval:["Hear ye, hear ye! Keevy's is a royal castle now!","Knights, dragons and a whole lot of crowns. Long live King Keevy!"],
  western:["Howdy, partner! This pizzeria ain't big enough for the both of us."],
  circus:["Step right up! The greatest show at Keevy's starts now!","The clowns are friendly. Probably. Don't let them hug you."],
  hero:["Every guard is a superhero in this update! Capes not included."],
  pets:["Puppies and kittens everywhere! Pet them all. Except Keevy."],
  japan:["Cherry blossoms are falling all through the pizzeria. It's beautiful!"],
  rain:["A big storm rolled in over the pizzeria. Hear that thunder?","Bring an umbrella to the parking lot. And maybe a flashlight."],
  horror:["This is our SCARIEST update ever. Are you brave enough?","The lights flicker. The halls creak. Good luck, guards."],
  golden:["Everything is GOLDEN! This is the fanciest update ever made.","Golden Keevy approves. And Golden Keevy never approves."],
  keevy:["This one is ALL about Keevy, the best owl in the whole world!","Keevy's hat says hi. It always says hi."],
  gross:["Poopy took over the whole pizzeria! It's SO gross in here!","Watch where you step, guards. Seriously. Watch where you step.","There are flies everywhere and the whole place smells. Poopy has never been happier.","We hung toilet paper from the ceiling. You're welcome?"]
};
function pick(a){return a[(Math.random()*a.length)|0];}
function updWriteScript(th){
  const title=updTitleText(th.name),e=th.emojis,lines=[];
  lines.push(pick([`Hey, everybody! It's KEEVE, the owner of Five Nights at Keevy's!`,`What's up, guards? KEEVE here, the owner of Keevy's!`,`Attention, all night guards! This is KEEVE, your owner, speaking!`]));
  lines.push(pick([`Today I'm SO excited to show you the brand-new ${title}!`,`Say hello to the ${title}! It's finally here!`,`Drumroll please... it's the ${title}!`]));
  // the matching themes, shuffled
  const talk=[];th.themes.forEach(id=>(UPD_TALK[id]||[]).forEach(l=>talk.push(l)));
  talk.sort(()=>Math.random()-.5);
  talk.slice(0,3).forEach(l=>lines.push(l));
  // lines made from the words of the update's name
  th.words.slice(0,2).forEach((w,i)=>{
    const em=th.wordEm[i]||e[i%e.length];
    lines.push(pick([`You asked for ${w}, so we put ${w} EVERYWHERE! ${em}`,`I love ${w}. Keevy loves ${w}. Everybody loves ${w}! ${em}`,`There's ${w} hiding in places you would never expect. ${em}`,`Fun fact: the animatronics were never told about the ${w}. They're very confused. ${em}`]));
  });
  // and about what the game actually decorated
  const deco=[`Look for giant ${e[0]} cut-outs standing all around the pizzeria.`,`We strung brand-new lights through the halls and all along the fence outside.`,`There's a huge new banner hanging right over the show stage.`,`Even the parking lot got decorated. Go take a look!`];
  if(th.snow)deco.push('And yes, there is real snow outside. Try not to slip!');
  if(th.leaves)deco.push('Watch your step in the back lot. Those leaf piles are deep.');
  if(th.pumpkins)deco.push('Count the pumpkins. Then count them again. Did one move?');
  deco.sort(()=>Math.random()-.5);
  lines.push(deco[0]);if(talk.length<2)lines.push(deco[1]);
  lines.push(pick([`And look out! There are ${STATUE_COUNT} golden mini Keevy statues hidden all over the pizzeria. Whoever collects the most wins when the update ends!`,`Oh, and I hid ${STATUE_COUNT} mini Keevy statues around the building. Find the most and you'll be on stage when this update ends!`]));
  lines.push(pick([`Little Keevy already popped out of the hat to check it out. He gives it five stars!`,`Keevy saw it and he's SO happy. When he stands still, anyway.`,`The animatronics are excited too. Maybe a little TOO excited.`]));
  lines.push(pick([`So get back in there, survive the night, and enjoy the ${title}!`,`That's all for now. Go play the ${title}, and remember: Keevy is watching!`,`Thanks for playing Five Nights at Keevy's. See you on the night shift!`]));
  return lines;
}
// The goodbye script when the owner takes an update down: a look back, then the top 3 statue collectors
function updWriteFarewell(th,top){
  const title=updTitleText(th.name),lines=[];
  lines.push(pick([`Hey, everybody! It's KEEVE again, the owner of Five Nights at Keevy's!`,`Attention, night guards! KEEVE here with some big news!`]));
  lines.push(pick([`The ${title} is coming to an end tonight.`,`It's time to say goodbye to the ${title}.`,`Sadly, the ${title} is packing up and leaving the pizzeria.`]));
  const talk=[];th.themes.forEach(id=>(UPD_TALK[id]||[]).forEach(l=>talk.push(l)));talk.sort(()=>Math.random()-.5);
  if(talk[0])lines.push(pick(['Remember this? ','We had so much fun. ','What a time. '])+talk[0]);
  lines.push(pick([`Thank you all SO much for playing it!`,`You guys made this update amazing. Thank you!`,`Every single one of you made this the best update ever.`]));
  if(!top.length){
    lines.push(`Nobody found a single mini Keevy statue this time... Next update, go find them all!`);
  } else {
    lines.push(pick([`And now, the moment you've all been waiting for...`,`But first, it's time for the BIG announcement!`]));
    lines.push(`Here are our top ${top.length>=3?'three':top.length} Keevy's Pizzeria champions, who collected the most mini Keevy statues!`);
    lines.push(`And they all win prizes! Rocket boosts for first, a Little Keevy plush for second, and a one-day pass to my secret cave for third!`);
    const place=['FIRST','SECOND','THIRD'],prize=['You win ROCKET BOOSTS! Hold Backspace to fly!','You win the Little Keevy plush! It sits right on your shoulder!','You win a one-day pass to the Owner\'s Cave!'];
    for(let i=Math.min(3,top.length)-1;i>=0;i--){
      const p=top[i],n=p.n===1?'1 statue':p.n+' statues';
      lines.push({award:i,text:(i===0?`And in ${place[i]} place... with ${n}... it's ${p.name}!!! `:`In ${place[i]} place, with ${n}: ${p.name}! `)+prize[i]});
    }
    lines.push(pick([`Give it up for our champions! Come on up here, you three!`,`Congratulations! Everybody, cheer for our winners!`]));
  }
  lines.push(pick([`See you all in the next update. And remember: Keevy is watching!`,`Thanks for playing Five Nights at Keevy's. Stay tuned for what's next!`]));
  return lines;
}
let updVideo=null;
// The update video. Players who aren't the owner sit in the crowd and can look around (move the mouse);
// the owner walks around on stage (WASD + mouse) while the game says the lines for them.
// opts.farewell: the goodbye show, which ends by bringing the top 3 statue collectors up onto podiums.
function updShowVideo(th,costume,opts){
  opts=opts||{};
  if(!th||updVideo||typeof THREE==='undefined')return;
  // (the name typed on the title screen is the player's current name)
  const isOwner=isOwnerName(tsGetName()||MY_NAME);
  const myName=(tsGetName()||MY_NAME||'').toUpperCase();
  // log everyone off whatever they were doing
  const wasPlaying=S.running||lobbyActive||(typeof caveActive!=='undefined'&&caveActive);
  try{if(typeof caveActive!=='undefined'&&caveActive&&typeof caveLeave==='function')caveLeave();}catch(e){}
  try{if(lobbyActive)tsLeaveLobby();}catch(e){}
  try{if(S.running||document.getElementById('game').style.display!=='none')toTitle();}catch(e){}
  unlockMouse();
  const farewell=!!opts.farewell,top=(opts.top||[]).slice(0,3);
  const ov=document.createElement('div');ov.id='upd-video';
  ov.innerHTML=`<canvas></canvas><div class="uv-bar top"></div><div class="uv-bar bot"></div>
    <div class="uv-tag">📺 ${farewell?'UPDATE GOODBYE SHOW':'UPDATE ANNOUNCEMENT'}${wasPlaying?' · you were logged off for the update':''}</div>
    <div class="uv-help">${isOwner?'👑 You\'re on stage! WASD to walk around · move the mouse to look · the game says your lines':'🎟️ You\'re in the crowd · move the mouse to look around'}</div>
    <div class="uv-title"><div>${th.emojis.slice(0,3).join(' ')}</div><b>${coopEsc(updTitleText(th.name))}</b><span>${farewell?'the goodbye show · ':''}presented by KEEVE 👑</span></div>
    <div class="uv-sub"></div><button class="uv-skip">SKIP ▶</button>`;
  document.body.appendChild(ov);
  const cv=ov.querySelector('canvas'),r=new THREE.WebGLRenderer({canvas:cv,antialias:true});
  r.setPixelRatio(Math.min(2,devicePixelRatio||1));
  const sc=new THREE.Scene();sc.background=new THREE.Color(th.c[0]);sc.fog=new THREE.Fog(new THREE.Color(th.c[0]),16,34);
  sc.add(new THREE.HemisphereLight(0xffffff,0x332244,.75));
  const spot=new THREE.SpotLight(0xffffff,2.2,22,Math.PI/5,.5,1);spot.position.set(0,7,5);spot.target.position.set(0,1,0);sc.add(spot,spot.target);
  const acc=new THREE.Color(th.c[2]);
  [-1,1].forEach(s=>{const sl=new THREE.SpotLight(acc,1.6,20,Math.PI/6,.6,1);sl.position.set(s*6,6,4);sl.target.position.set(s*.5,0,0);sc.add(sl,sl.target);});
  // the stage: floor, curtains, banner, the update's emojis and lights
  const floor=new THREE.Mesh(new THREE.CylinderGeometry(4.6,4.8,.8,40),new THREE.MeshStandardMaterial({color:0x2a1430,roughness:.7}));floor.position.y=-.4;sc.add(floor);
  const curtTex=canvasTex(256,64,(g,w,h)=>{for(let x=0;x<w;x++){const v=Math.floor(60+50*Math.sin(x*.25));g.fillStyle=`rgb(${v+40},${(v*.1)|0},${(v*.15)|0})`;g.fillRect(x,0,1,h);}},4,1);
  const curt=new THREE.Mesh(new THREE.PlaneGeometry(16,8),new THREE.MeshStandardMaterial({map:curtTex,color:new THREE.Color(th.c[1]).lerp(new THREE.Color(0xffffff),.35),roughness:1}));curt.position.set(0,3.5,-3.4);sc.add(curt);
  const ban=textPlane(5.4,.85,updTitleText(th.name),{bg:th.c[1],color:th.c[3],border:th.c[2],glow:true,size:60});ban.position.set(0,4.7,-3.3);sc.add(ban);
  th.emojis.slice(0,6).forEach((em,i)=>{const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:updEmojiTex(em),transparent:true}));const s=i%2?1:-1,k=(i>>1);
    sp.scale.set(1.3,1.3,1);sp.position.set(s*(3.2+k*1.1),.65+k*.15,-1.6-k*.5);sc.add(sp);});
  const bulbs=[];for(let i=0;i<26;i++){const b=new THREE.Mesh(new THREE.SphereGeometry(.08,8,6),new THREE.MeshBasicMaterial({color:th.lights[i%th.lights.length]}));b.position.set(-7.5+i*.6,6.1-Math.sin(i/25*Math.PI)*.6,-3);sc.add(b);bulbs.push(b);}
  // the crowd: rows of theatre seats facing the stage, full of guards in all kinds of outfits
  const seatM=new THREE.MeshStandardMaterial({color:0x7a1020,roughness:.8}),rows=[[6,0],[7.6,.75],[9.2,1.5],[10.8,2.25]]; // stadium seating, so everyone can see the stage
  const looks=Object.keys(SHOP_ITEMS).filter(id=>!SHOP_ITEMS[id].ownerOnly&&!SHOP_ITEMS[id].creatorOnly);
  const crowd=[],mySeat={x:0,y:0,z:0};
  rows.forEach(([z,y],ri)=>{
    mesh(G.box(15,y+.01,1.6),M(0x1a1020),0,(y-.01)/2-.4,z,sc);
    for(let i=0;i<9;i++){const x=-6+i*1.5;
      const seat=new THREE.Group();seat.position.set(x,y-.4,z);sc.add(seat);
      mesh(G.box(.9,.12,.8),seatM,0,.55,0,seat);mesh(G.box(.9,.9,.12),seatM,0,.95,.38,seat);
      if(ri===1&&i===4){mySeat.x=x;mySeat.y=y-.4;mySeat.z=z;continue;} // your seat
      if((i*7+ri*3)%5===4||(ri===0&&i===4))continue; // a few empty seats (and nobody blocks your view)
      const a=buildGuardAvatar('crowd','Guard',pick(looks),0x334466,true);a.scale.setScalar(1.05);a.position.set(x,y-.4,z-.05); // facing the stage
      const pp=a.userData.parts||{};
      sc.add(a);crowd.push({a,pp,ph:Math.random()*6});
    }
  });
  const N=160,pp=new Float32Array(N*3),seeds=[];for(let i=0;i<N;i++){seeds.push([Math.random()*16-8,Math.random()*9,Math.random()*14-5,.5+Math.random()]);}
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pp,3));
  const em=['snow','rain','stars','sparkle','embers','bubbles','sand'].includes(th.p);
  sc.add(new THREE.Points(pg,new THREE.PointsMaterial({size:em?.14:.4,map:em?sparkTex():updEmojiTex({leaves:'🍂',petals:'🌸',hearts:'💖',bats:'🦇',notes:'🎵',paws:'🐾',flies:'🪰'}[th.p]||th.emojis[1%th.emojis.length]),transparent:true,depthWrite:false,color:th.p==='snow'?0xffffff:em?th.lights[0]:0xffffff,blending:em?THREE.AdditiveBlending:THREE.NormalBlending})));
  // the owner (everyone else sees the owner walk out and talk; the owner plays in first person)
  const owner=buildGuardAvatar('owner','KEEVE',costume||'ownersuit',0x334466,true);owner.scale.setScalar(1.5);sc.add(owner);owner.visible=!isOwner;
  const P0=owner.userData.parts||{};
  // podiums and the top 3 collectors (they appear when they're announced)
  const podiums=[];
  if(farewell&&top.length){
    const spots=[[0,1.1],[-1.9,.75],[1.9,.5]],medal=[0xffd84a,0xc8d0d8,0xcd7f32];
    top.forEach((p,i)=>{
      const [x,h]=spots[i];
      mesh(G.box(1.4,h,1.2),M(medal[i],{metalness:.6,roughness:.3}),x,h/2,-1.4,sc);
      const num=textPlane(.7,.5,String(i+1),{bg:'#111111',color:'#ffd84a',size:200});num.position.set(x,h/2,-.79);sc.add(num);
      const a=buildGuardAvatar('win'+i,p.name,p.costume||'',0x334466,false);a.scale.setScalar(1.4);a.position.set(x,h,-1.4);a.rotation.y=Math.PI;a.visible=false;sc.add(a);
      if(a.userData.nTag)a.userData.nTag.rotation.y=Math.PI; // so the crowd can read the name
      podiums.push({a,pp:a.userData.parts||{},x,h,shown:false,me:String(p.name).toUpperCase()===myName,t:0});
    });
  }
  // camera and controls
  const cam=new THREE.PerspectiveCamera(55,1,.05,80);
  const view={yaw:isOwner?Math.PI:0,pitch:isOwner?-.05:-.12,x:0,z:2.6,keys:{}}; // the owner starts facing the crowd
  const onMove=e=>{if(document.pointerLockElement===cv||e.buttons){view.yaw-=e.movementX*.003;view.pitch=Math.max(-.9,Math.min(.6,view.pitch-e.movementY*.003));}};
  const onKey=(e,dn)=>{view.keys[e.code]=dn;};
  const kd=e=>onKey(e,true),ku=e=>onKey(e,false);
  cv.addEventListener('click',()=>{try{cv.requestPointerLock();}catch(e){}});
  addEventListener('mousemove',onMove);addEventListener('keydown',kd);addEventListener('keyup',ku);
  const lines=farewell?updWriteFarewell(th,top):updWriteScript(th);
  let li=-1,lineT=0,lineDur=0,t0=performance.now(),last=t0,raf=0,done=false,cheerT=0,onPodium=null;
  const sub=ov.querySelector('.uv-sub'),titleEl=ov.querySelector('.uv-title');
  const cheer=()=>{cheerT=2.4;[523,659,784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.1,'triangle',.18),i*80));};
  const say=i=>{
    li=i;lineT=0;const L=lines[i],txt=typeof L==='string'?L:L.text;
    lineDur=Math.max(3.2,1.2+txt.split(/\s+/).length*.42)+(typeof L==='string'?0:1.2);
    sub.textContent=txt;sub.classList.remove('show');void sub.offsetWidth;sub.classList.add('show');
    try{if(window.speechSynthesis){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(txt.replace(/\p{Extended_Pictographic}/gu,''));u.rate=1.05;u.pitch=1.05;speechSynthesis.speak(u);}}catch(e){}
    if(typeof L!=='string'){const pd=podiums[L.award];if(pd){pd.shown=true;pd.a.visible=true;cheer();
      if(pd.me){onPodium=pd;toast(`🏆 That's YOU! You're up on stage in ${['1st','2nd','3rd'][L.award]} place!`,4000);}}}
    if(/cheer|give it up/i.test(txt))cheer();
  };
  const cleanup=()=>{removeEventListener('mousemove',onMove);removeEventListener('keydown',kd);removeEventListener('keyup',ku);try{if(document.pointerLockElement)document.exitPointerLock();}catch(e){}};
  const finish=()=>{
    if(done)return;done=true;try{speechSynthesis.cancel();}catch(e){}
    podiums.forEach(p=>{p.shown=true;p.a.visible=true;});
    sub.textContent=farewell?`${th.emojis[0]} Goodbye, ${updTitleText(th.name)}! ${th.emojis[0]}`:`${th.emojis[0]} The ${updTitleText(th.name)} is out NOW! ${th.emojis[0]}`;sub.classList.add('show');
    const sk=ov.querySelector('.uv-skip');sk.textContent='▶ BACK TO THE GAME';sk.classList.add('done');sk.onclick=close;
  };
  const close=()=>{
    try{speechSynthesis.cancel();}catch(e){}cancelAnimationFrame(raf);cleanup();
    try{r.dispose();r.forceContextLoss();}catch(e){}
    ov.remove();updVideo=null;
    if(wasPlaying)toast(`📢 You were logged off for the ${updTitleText(th.name)}${farewell?' goodbye show':''}. Jump back in!`,5000);
    if(farewell)setTimeout(loadPrizes,800); // pick up a prize you just won
  };
  ov.querySelector('.uv-skip').onclick=()=>{if(done)close();else finish();};
  const resize=()=>{const w=innerWidth,h=innerHeight;if(cv.width!==Math.floor(w*r.getPixelRatio())){r.setSize(w,h,false);}cam.aspect=w/h;cam.updateProjectionMatrix();};
  const wave=(pp,t,ph,big)=>{if(!pp.arms)return;pp.arms[1].rotation.z=2.5+Math.sin(t*8+ph)*.4;pp.arms[1].rotation.x=0;if(big){pp.arms[0].rotation.z=-2.5-Math.sin(t*8+ph+1)*.4;}};
  const frame=()=>{
    raf=requestAnimationFrame(frame);
    const now=performance.now(),t=(now-t0)/1000,dt=Math.min(.1,(now-last)/1000);last=now;
    titleEl.classList.toggle('show',t<2.6);
    // the owner walks out from the side, then faces the crowd and talks with their hands
    const walkIn=Math.min(1,Math.max(0,(t-1.4)/2));
    const walking=walkIn>0&&walkIn<1;
    owner.position.set(-5+walkIn*5,walking?Math.abs(Math.sin(t*9))*.05:Math.sin(t*2)*.01,.8);
    owner.rotation.y=walkIn<1?-Math.PI/2:Math.PI+Math.sin(t*.6)*.25;
    if(P0.legs)P0.legs.forEach((l,i)=>l.rotation.x=walking?Math.sin(t*9+i*Math.PI)*.5:0);
    if(P0.arms){P0.arms[0].rotation.x=walking?Math.sin(t*9)*.4:Math.sin(t*1.7)*.12;
      P0.arms[1].rotation.x=walking?-Math.sin(t*9)*.4:-.9-Math.sin(t*3.1)*.35;P0.arms[1].rotation.z=walking?.1:.5+Math.sin(t*2.3)*.15;}
    (owner.userData.fx||[]).forEach(f=>f(t));
    // the crowd bounces and waves when there's something to cheer about
    cheerT=Math.max(0,cheerT-dt);
    crowd.forEach(c=>{c.a.position.y=(c.a.userData.y0=c.a.userData.y0??c.a.position.y)+(cheerT>0?Math.abs(Math.sin(t*10+c.ph))*.12:0);
      if(c.pp.arms){if(cheerT>0)wave(c.pp,t,c.ph,true);else{c.pp.arms[0].rotation.z=-.1;c.pp.arms[1].rotation.z=.1;}}});
    // the winners wave from their podiums
    podiums.forEach((p,i)=>{if(!p.shown)return;p.t+=dt;const s=Math.min(1,p.t*3);p.a.scale.setScalar(1.4*s);wave(p.pp,t,i,true);p.a.position.y=p.h+Math.abs(Math.sin(t*6+i))*.06;});
    // camera: the owner walks the stage; a winner stands on their podium; everyone else sits in the crowd
    if(isOwner&&!onPodium){
      const k=view.keys,f=(k.KeyW?1:0)-(k.KeyS?1:0),s=(k.KeyD?1:0)-(k.KeyA?1:0);
      if(f||s){const fx=-Math.sin(view.yaw),fz=-Math.cos(view.yaw),rx=Math.cos(view.yaw),rz=-Math.sin(view.yaw);view.x+=(fx*f+rx*s)*3*dt;view.z+=(fz*f+rz*s)*3*dt;}
      const d=Math.hypot(view.x,view.z);if(d>4.2){view.x*=4.2/d;view.z*=4.2/d;}
      cam.position.set(view.x,2.5,view.z);
    } else if(onPodium){cam.position.set(onPodium.x,onPodium.h+2.3,-1.4+.3);if(!view.turned){view.yaw=Math.PI;view.pitch=-.15;view.turned=true;}}
    else cam.position.set(mySeat.x,mySeat.y+2.05,mySeat.z);
    cam.rotation.order='YXZ';cam.rotation.set(view.pitch,view.yaw,0);
    bulbs.forEach((b,i)=>b.material.color.setHex(th.lights[(i+Math.floor(t*2))%th.lights.length]));
    for(let i=0;i<N;i++){const s=seeds[i];s[1]=(s[1]-(th.p==='bubbles'||th.p==='embers'?-1:1)*s[3]*.02+9)%9;pp[i*3]=s[0]+Math.sin(t+i)*.2;pp[i*3+1]=s[1];pp[i*3+2]=s[2];}
    pg.attributes.position.needsUpdate=true;
    if(!done&&walkIn>=1){if(li<0)say(0);lineT+=dt;if(lineT>=lineDur){if(li+1<lines.length)say(li+1);else finish();}}
    resize();r.render(sc,cam);
  };
  updVideo={close};
  frame();
}

// the update shows up right away from this computer's last copy, then the LAN server keeps everyone in sync
try{const saved=localStorage.getItem('keevys_update');if(saved)setTimeout(()=>applyUpdate(saved),50);}catch(e){}
setInterval(()=>{if(!document.hidden)loadUpdate();},6000);
setTimeout(loadUpdate,1200);

function updateRoleUI(){
  const n=document.getElementById('tsNameInput').value,owner=isOwnerName(n),creator=isCreatorName(n);
  document.getElementById('tsCreatorBadge').style.display=creator?'inline':'none';
  ['tsOwnerJoinBtn','tsOwnerCreatorBtn','tsOwnerUpdateBtn'].forEach(id=>document.getElementById(id).style.display=owner?'':'none');
  const rb=document.getElementById('tsOwnerServerBtn');
  rb.style.display=owner||creator?'':'none';
  if(prizesFor!==n){MY_PRIZES={rocket:false,plush:false,caveUntil:0};prizesFor='';clearTimeout(updateRoleUI.pt);updateRoleUI.pt=setTimeout(loadPrizes,400);} // prizes belong to this name
  prizeUI();
}
// The owner's private server always uses this code. The owner hosts it; content creators join it.
const OWNER_PRIVATE_CODE='2245';
function tsOwnerServer(){
  const n=tsGetName();
  if(isOwnerName(n)){tsShowHost(OWNER_PRIVATE_CODE);return;}
  if(!creatorPerks(n))return;
  document.getElementById('tsMain').style.display='none';
  document.getElementById('tsPrivatePanel').classList.add('show');
  document.getElementById('tsPrivateErr').textContent='';
  const i=document.getElementById('tsPrivateCode');i.value='';setTimeout(()=>i.focus(),80);
}
function tsPrivateBack(){
  document.getElementById('tsPrivatePanel').classList.remove('show');
  document.getElementById('tsMain').style.display='';
}
function tsPrivateJoin(){
  const err=document.getElementById('tsPrivateErr');
  if(!creatorPerks())return;
  if(document.getElementById('tsPrivateCode').value.trim()!==OWNER_PRIVATE_CODE){
    err.textContent='❌ Wrong code! Ask the owner for it.';err.className='ts-err';beep(150,.2,'square',.2);return;
  }
  document.getElementById('tsPrivatePanel').classList.remove('show');
  pendingMode='join';pendingJoinCode=OWNER_PRIVATE_CODE;
  tsDoJoin();
}
document.getElementById('tsPrivateCode').addEventListener('keydown',e=>{if(e.key==='Enter')tsPrivateJoin();});
['tsCreatorName','tsCreatorAbility'].forEach(id=>document.getElementById(id).addEventListener('keydown',e=>{if(e.key==='Enter')tsAddCreator();}));
function tsShowCreatorPanel(){
  if(!isOwnerName(tsGetName()))return;
  document.getElementById('tsMain').style.display='none';
  document.getElementById('tsCreatorPanel').classList.add('show');
  document.getElementById('tsCreatorErr').textContent='';
  renderCreatorList();loadCreators();
  setTimeout(()=>document.getElementById('tsCreatorName').focus(),80);
}
function tsCreatorBack(){
  document.getElementById('tsCreatorPanel').classList.remove('show');
  document.getElementById('tsMain').style.display='';
}
function tsAddCreator(){
  const inp=document.getElementById('tsCreatorName'),abInp=document.getElementById('tsCreatorAbility'),err=document.getElementById('tsCreatorErr');
  const name=inp.value.trim().replace(/[|"\\<>,]/g,'').slice(0,16);
  if(!isOwnerName(tsGetName()))return;
  if(!name){err.textContent='Type their name first!';err.className='ts-err';return;}
  if(isOwnerName(name)){err.textContent='That\'s you, the owner! 👑';err.className='ts-err';return;}
  const typed=abInp.value.trim().replace(/[|,:"\\<>]/g,' ').replace(/\s+/g,' ').trim(),pick=document.getElementById('tsCreatorPower').value;
  // Work out what to give. A short made-up name ("Laser Eyes") becomes the owner's own ability with that name;
  // a sentence ("make him fast and let him ride big blue") or a built-in name gives the built-in powers.
  const powers=pick!=='auto'?[pick]:parseAbilities(typed);
  if(typed&&!powers.length){err.textContent=`What does "${typed}" do? Pick its power in the "What does it do?" list.`;err.className='ts-err';document.getElementById('tsCreatorPower').focus();return;}
  const lc=typed.toLowerCase(),builtinName=Object.keys(ABILITIES).some(k=>k===lc||ABILITIES[k].label.toLowerCase()===lc);
  const sentence=typed.length>24||/\b(and|everything|every|all)\b|\+/.test(lc);
  const abs=!typed?(pick!=='auto'?[pick]:[]):(builtinName||sentence)?powers:powers.map(p=>'c:'+p+':'+typed);
  const already=isCreatorName(name),have=creatorAbilities(name);
  if(already&&!abs.filter(a=>!have.includes(a)).length){err.textContent=name+' is already a content creator'+(typed?' with that ability.':'. Type an ability to give them!');err.className='ts-err';return;}
  err.textContent='';inp.value='';abInp.value='';document.getElementById('tsCreatorPower').value='auto';
  const what=[...new Set(abs.map(a=>{const i=abilityInfo(a);return i.icon+' '+i.label+(a.startsWith('c:')?' ('+i.power+')':'');}))].join(', ');
  const done=()=>{toast(already?`🎁 ${name} got ${what}!`:`🎬 ${name} is now a CONTENT CREATOR!${what?' With '+what+'!':''}`,3500);[523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.25),i*90));};
  if(LAN_MODE)loadCreators('?owner='+encodeURIComponent(tsGetName())+'&add='+encodeURIComponent(name)+(abs.length?'&abilities='+encodeURIComponent(abs.join(',')):'')).then(done);
  else{
    const real=CREATORS.find(c=>c.toUpperCase()===name.toUpperCase())||name;
    const ab={...CREATOR_AB};ab[real]=[...new Set([...(ab[real]||[]),...abs])];
    setCreators({list:already?CREATORS:[...CREATORS,name],abilities:ab});done();
  }
}
function tsRemoveCreator(name){
  if(!isOwnerName(tsGetName()))return;
  if(LAN_MODE)loadCreators('?owner='+encodeURIComponent(tsGetName())+'&remove='+encodeURIComponent(name));
  else{const ab={...CREATOR_AB};delete ab[name];setCreators({list:CREATORS.filter(c=>c.toUpperCase()!==name.toUpperCase()),abilities:ab});}
  toast(`${name} is no longer a content creator.`,2200);
}
function renderCreatorList(){
  const box=document.getElementById('tsCreatorList');if(!box)return;
  box.innerHTML='';
  if(!CREATORS.length){box.innerHTML='<div class="ts-hint">No content creators yet.</div>';return;}
  for(const c of CREATORS){
    const row=document.createElement('div');row.className='creator-row';
    const abs=creatorAbilities(c);
    // built-in powers show as icons; made-up abilities also show their name
    const custom=[...new Set(abs.filter(a=>String(a).startsWith('c:')).map(a=>abilityInfo(a).label))];
    const nm=document.createElement('span');nm.textContent='🎬 '+c+(abs.length?'  '+[...new Set(abs.map(a=>abilityInfo(a).icon))].join('')+(custom.length?'  “'+custom.join('”, “')+'”':''):'');
    if(abs.length)nm.title=abs.map(a=>{const i=abilityInfo(a);return i.label+(String(a).startsWith('c:')?' ('+i.power+')':'');}).join(', ');
    const x=document.createElement('button');x.textContent='✕ REMOVE';
    x.onclick=()=>{ // ask first so nobody gets removed by accident
      if(x.dataset.sure){tsRemoveCreator(c);return;}
      x.dataset.sure='1';x.textContent='⚠️ SURE? CLICK AGAIN';
      setTimeout(()=>{if(x.isConnected){delete x.dataset.sure;x.textContent='✕ REMOVE';}},3000);
    };
    row.append(nm,x);box.appendChild(row);
  }
}
// Owner's golden button: join a night that's already in progress
function tsOwnerJoin(){
  if(!isOwnerName(tsGetName()))return;
  pendingMode='join';lanListMode='playing';
  document.getElementById('tsMain').style.display='none';
  document.getElementById('tsJoinPanel').querySelector('h3').textContent='👑 JOIN GAME IN PROGRESS';
  document.getElementById('tsJoinPanel').classList.add('show');
  document.getElementById('tsJoinErr').textContent='';
  const box=document.getElementById('tsLanList');box._k='';
  if(LAN_MODE){lanStartListing();return;}
  // Not opened from the LAN server (double-clicked index.html, GitHub...): find the server and hop over to it,
  // where the nights in progress are listed. No room code needed.
  joinPanelCodeMode(false);
  box.innerHTML='<div class="ts-hint" style="animation:blink 1.4s infinite">📡 Looking for games in progress...</div>';
  const go=host=>{location.href='http://'+host+'/?join=progress&name='+encodeURIComponent(tsGetName());};
  if(location.protocol==='https:'){go(LAN_HOME);return;} // a secure page can't check first, so just go
  lanFindHome().then(host=>{
    if(host){go(host);return;}
    // the browser may block the quick check, so offer the jump anyway
    box.innerHTML='<div class="ts-hint" style="color:#ffcc66">Couldn\'t check the LAN server from here. Make sure <b>Start LAN Server.bat</b> is running, then:</div>';
    const b=document.createElement('button');b.className='ts-btn ts-owner-gold';b.style.margin='6px 0';
    b.textContent='👑 SHOW GAMES IN PROGRESS';b.onclick=()=>go(LAN_HOME);box.appendChild(b);
  });
}
// Where the LAN server normally runs (the computer with Start LAN Server.bat)
const LAN_HOME='192.168.1.182:8080';
function lanFindHome(){
  if (!isLocalNetworkHost()) return Promise.resolve(null);
  const c=new AbortController();setTimeout(()=>c.abort(),3000);
  return fetch('http://'+LAN_HOME+'/lan-version',{mode:'no-cors',cache:'no-store',signal:c.signal}).then(()=>LAN_HOME).catch(()=>null);
}
updateRoleUI();
loadCreators();
// Pick up changes the owner makes on another computer
setInterval(()=>{if(LAN_MODE&&!document.hidden)loadCreators();},5000);

// ── Auto-update: notice when a newer version of the game is on the server ──
let bootVersion=null,updatePending=false;
function checkForUpdate(){
  if(!location.protocol.startsWith('http'))return;
  fetch('/lan-version',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
    if(!j||!j.v)return;
    if(bootVersion===null){bootVersion=j.v;return;}
    if(j.v!==bootVersion&&!updatePending){updatePending=true;document.getElementById('update-banner').classList.add('show');}
    maybeReloadForUpdate();
  }).catch(()=>{});
}
// Only reload when nobody would lose anything: on the title screen, not in a game, hub, cave, menu or the shop
function updateSafeNow(){
  return !S.running&&!lobbyActive&&!caveActive&&!playActive&&!mpPeer&&
    document.getElementById('title-screen').style.display!=='none'&&
    !document.querySelector('.ts-panel.show')&&!document.getElementById('shop-overlay').classList.contains('show');
}
function maybeReloadForUpdate(){
  if(!updatePending)return;
  // a friend on someone's server: load the new version and hop right back into the same game
  // (otherwise they'd be stuck on the old version for as long as they stay on the server)
  if((MODE==='client'||MODE==='animatronic')&&ROOM&&mpHostConn&&!(updWarnT>performance.now())){
    if(!updWarnT){updWarnT=performance.now()+3000;toast('🆕 Updating to the new version... you\'ll jump right back into the game!',2800);return;}
    try{sessionStorage.setItem('keevys_rejoin',JSON.stringify({code:ROOM,name:tsGetName(),anim:MODE==='animatronic',t:Date.now()}));}catch(e){}
    updatePending=false;location.reload();return;
  }
  if(!updateSafeNow())return;
  updatePending=false;toast('🆕 Loading the new version...',1500);
  setTimeout(()=>location.reload(),900);
}
let updWarnT=0;
setTimeout(checkForUpdate,1000);setInterval(checkForUpdate,15000);
setInterval(()=>{if(updWarnT&&updatePending)maybeReloadForUpdate();},1000);
// just updated in the middle of a game: rejoin the same server automatically
(function rejoinAfterUpdate(){
  let j=null;try{j=JSON.parse(sessionStorage.getItem('keevys_rejoin')||'null');sessionStorage.removeItem('keevys_rejoin');}catch(e){}
  if(!j||!j.code||Date.now()-j.t>60000)return;
  let tries=0;
  const go=()=>{
    if(!LAN_MODE){if(++tries<40)setTimeout(go,250);return;} // wait until the LAN connection is ready
    const n=document.getElementById('tsNameInput');if(n&&j.name){n.value=j.name;n.dispatchEvent(new Event('input'));}
    const ms=document.getElementById('mode-screen');if(ms)ms.style.display='none';
    try{sessionStorage.setItem('keevys_mode_picked','1');}catch(e){}
    pendingMode=j.anim?'animatronic':'join';pendingJoinCode=j.code;tsDoJoin();
    toast('🆕 Updated! Jumping back into the game...',3000);
  };
  setTimeout(go,600);
})();

// ── Performance: frame-rate counter (F2) and a report to the LAN server every 10 seconds ──
let perfFrames=0,perfStart=0,perfLast=0,perfFps=0,fpsShow=false;
function perfTick(){
  const now=performance.now();
  if(!perfStart||now-perfLast>1500){perfStart=now;perfFrames=0;} // tab was hidden: start counting again
  perfLast=now;perfFrames++;
  if(now-perfStart>=1000){
    perfFps=Math.round(perfFrames*1000/(now-perfStart));perfStart=now;perfFrames=0;
    if(fpsShow){const el=document.getElementById('fps-hud');el.textContent=perfFps+' FPS';el.style.color=perfFps>=50?'#33ff66':perfFps>=30?'#ffcc33':'#ff4444';}
  }
}
function toggleFps(){fpsShow=!fpsShow;document.getElementById('fps-hud').style.display=fpsShow?'block':'none';}
function browserName(){
  const ua=navigator.userAgent,m=ua.match(/(Edg|OPR|Firefox|Chrome|Safari)\/(\d+)/);
  return m?({Edg:'Edge',OPR:'Opera'}[m[1]]||m[1])+' '+m[2]:'unknown';
}
setInterval(()=>{
  if(!LAN_MODE||document.hidden||!perfFps)return;
  const where=caveActive?'cave':lobbyActive?'hub':S.running?'night':null;
  if(!where)return;
  const q=new URLSearchParams({name:tsGetName(),fps:perfFps,where,gpu:GFX_GPU.name.replace(/^ANGLE \(|\)$/g,'').slice(0,60),browser:browserName(),
    w:innerWidth,h:innerHeight,dpr:(window.devicePixelRatio||1).toFixed(2),pr:renderer?renderer.getPixelRatio().toFixed(2):'?',mode:gfxMode,level:gfxLevel,cpu:navigator.hardwareConcurrency||'?'});
  fetch('/lan-stats?'+q,{cache:'no-store'}).catch(()=>{});
},10000);

function tsLanJoin(code,hostName){
  if(hostName!=null&&!frCanJoin(hostName)){const e=document.getElementById('tsJoinErr');if(e){e.textContent='🔒 You can only join your friends!';e.className='ts-err';}toast('🔒 You can only join your friends!',2500);frSay('You can only join your friends!');return;}
  lanStopListing();
  if(pendingMode!=='animatronic')pendingMode='join';
  pendingJoinCode=code;
  document.getElementById('tsJoinPanel').classList.remove('show');
  tsDoJoin();
}

function mpCleanup(){
  if(mpPeer){try{mpPeer.destroy();}catch(e){}}
  mpPeer=null;mpHostConn=null;mpClients={};
}

function mpBroadcast(msg){
  for(const c of Object.values(mpClients)){try{c.conn.send(msg);}catch(e){}}
}

function mpUpdateHUD(){
  const hud=document.getElementById('mp-hud');if(!hud||MODE==='solo')return;
  const n=1+Object.values(mpClients).filter(c=>!c.spectator).length;
  hud.textContent='👥 '+n+' guard'+(n!==1?'s':'')+' online';
}

function mpUpdatePlayerList(){
  const el=document.getElementById('tsPlayerList');if(!el)return;
  const names=[MY_NAME,...Object.values(mpClients).map(c=>c.name)];
  el.textContent='👥 '+names.join(' · ');
  mpUpdateHUD();
}

function tsShowOwnerBanner(name,kind){
  const creator=kind==='creator';
  document.querySelector('#ts-owner-banner h2').textContent=creator?'🎬 A CONTENT CREATOR HAS ARRIVED! 🎬':'👑 THE OWNER HAS ARRIVED! 👑';
  document.getElementById('ts-ob-name').textContent=creator?name+' is here! Say hi! 👋':name+' is here! Everyone bow down! 🙏';
  const el=document.getElementById('ts-owner-banner');
  el.classList.remove('show');void el.offsetWidth;el.classList.add('show');
  setTimeout(()=>el.classList.remove('show'),4500);
}

let pendingMode='solo',pendingJoinCode='';
let myAnimatronic=null,isAnimatronicPlayer=false,animPosTimer=null;
const animatronicClaims={}; // pid -> animName (host-side)
const PLAYABLE_ANIMS=['keevy','cado','poopy','lily','robot','littlekeevy','eater','smiler','jumpbox','leetrap','milmil'];

function tsShowNightPanel(mode,title){
  pendingMode=mode;
  document.getElementById('tsMain').style.display='none';
  document.getElementById('tsHostPanel').classList.remove('show');
  document.getElementById('tsJoinPanel').classList.remove('show');
  document.getElementById('tsNightTitle').textContent=title||'🌙 SELECT NIGHT';
  document.getElementById('tsNightPanel').classList.add('show');
}

function tsNightBack(){
  document.getElementById('tsNightPanel').classList.remove('show');
  if(pendingMode==='join'||pendingMode==='animatronic'){
    document.getElementById('tsJoinPanel').classList.add('show');
  } else {
    document.getElementById('tsMain').style.display='';
    if(pendingMode==='host')mpCleanup();
  }
}

function tsNightConfirm(){
  if(pendingMode==='solo'){
    MY_NAME=tsGetName();IS_OWNER=MY_NAME.toUpperCase()==='KEEVE';MODE='solo';mpCleanup();
    if(IS_OWNER)tsShowOwnerBanner(MY_NAME);
    // On the LAN, solo nights quietly host too, so the owner's golden "Join Game in Progress"
    // button can jump in and the cave arcade can watch. It stays a normal solo night until someone joins.
    if(LAN_MODE&&GAME_MODE!=='question'){hostOpenPeer(tsGenCode());MODE='host';mpPeer.meta('playing');} // (? mode is truly solo: nobody can join)
    startGame(selectedNight);
  } else if(pendingMode==='host'){
    if(cpuServer){tsShowCpuRole();return;} // pick guard or animatronic before the lobby
    tsStartHost();
  } else if(pendingMode==='join'||pendingMode==='animatronic'){
    tsDoJoin();
  }
}

function tsSolo(){
  cpuServer=false;
  tsShowNightPanel('solo','🌙 SELECT NIGHT');
}

// ── LOBBY helpers ──
function lobbyGenBalloons(){
  const cont=document.getElementById('lobby-balloons');cont.innerHTML='';
  const palettes=[
    ['#dd2222','#ff6666'],['#2244dd','#6688ff'],['#dd8800','#ffcc44'],
    ['#22aa44','#66ffaa'],['#aa22dd','#ee88ff'],['#ddcc00','#ffff66']
  ];
  const spots=[
    [3,10],[7,55],[12,28],[85,15],[90,50],[95,32],[18,85],[79,80],
    [50,3],[28,92],[72,90],[40,75],[62,8],[5,75],[93,70]
  ];
  spots.forEach(([l,b],i)=>{
    const [c1,c2]=palettes[i%palettes.length];
    const sc=(0.75+Math.random()*0.5).toFixed(2);
    const dur=(3.2+Math.random()*2.4).toFixed(1);
    const dl=(Math.random()*2.5).toFixed(1);
    const t0=((Math.random()*14)-7).toFixed(1);
    const t1=((Math.random()*14)-7).toFixed(1);
    const d=document.createElement('div');
    d.className='lb';
    d.style.cssText=`left:${l}%;bottom:${b}%;transform:scale(${sc});--dur:${dur}s;--dl:${dl}s;--t0:${t0}deg;--t1:${t1}deg;--glow:${c1}`;
    d.innerHTML=`<svg width="48" height="82" viewBox="0 0 48 82" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="24" cy="26" rx="21" ry="24" fill="${c1}"/>
      <ellipse cx="16" cy="16" rx="6" ry="8" fill="${c2}" opacity=".4" transform="rotate(-18,16,16)"/>
      <ellipse cx="24" cy="50" rx="4" ry="3" fill="${c1}"/>
      <path d="M24 53 Q21 62 24 72 Q27 62 24 53" stroke="rgba(200,200,200,0.45)" stroke-width="1.2" fill="none"/>
      <line x1="24" y1="72" x2="24" y2="80" stroke="rgba(200,200,200,0.4)" stroke-width="1"/>
    </svg>`;
    cont.appendChild(d);
  });
}

function lobbyUpdatePlayers(){
  const row=document.getElementById('lobby-pl-row');
  if(!row)return;
  const all=[MY_NAME||'You'].concat(Object.values(mpClients).map(c=>c.name||'?'));
  row.innerHTML=all.map(n=>`<span class="lobby-chip">👤 ${escHtml(n)}</span>`).join('');
}

let lobbyIsHost=false;
function lobbyShow(isHost){
  lobbyIsHost=!!isHost;
  document.getElementById('title-screen').style.display='none';
  if(!renderer)initWorld();
  if(!lobbyScene)initLobbyScene();
  P.x=0;P.z=0;P.yaw=0;P.pitch=0;
  const gameEl=document.getElementById('game');
  gameEl.style.display='block';
  gameEl.classList.add('in-lobby');
  // Seed the player names list with self
  const myRole=isHost?'host':(pendingMode==='animatronic'?'anim':'guard');
  lobbyPlayerNames=[{name:MY_NAME||'You',role:myRole}];
  const hud=document.getElementById('lobby-hud');
  if(hud){
    hud.classList.add('show');
    document.getElementById('lhud-night').textContent='NIGHT '+selectedNight;
    const codeWrap=document.getElementById('lhud-code-wrap');
    const startWrap=document.getElementById('lhud-start-wrap');
    const waitEl=document.getElementById('lhud-wait');
    if(isHost){
      if(codeWrap)codeWrap.style.display='';
      if(startWrap)startWrap.style.display='';
      if(waitEl)waitEl.style.display='none';
    } else {
      if(codeWrap)codeWrap.style.display='none';
      if(startWrap)startWrap.style.display='none';
      if(waitEl)waitEl.style.display='';
    }
  }
  lobbyActive=true;
  lobbyStartSync();
  lobbyUpdateHUD();
  renderer.domElement.addEventListener('click',_lobbyClickLock);
}
function _lobbyClickLock(){if(lobbyActive)lockMouse();}

function lobbyHide(){
  lobbyActive=false;
  stopLobbySync();
  lobbyPeerPositions={};
  lobbyPlayerNames=[];
  for(const av of Object.values(lobbyAvatarMap))lobbyScene&&lobbyScene.remove(av);
  lobbyAvatarMap={};
  if(renderer)renderer.domElement.removeEventListener('click',_lobbyClickLock);
  const gameEl=document.getElementById('game');
  gameEl.classList.remove('in-lobby');
  document.getElementById('lobby-hud')&&document.getElementById('lobby-hud').classList.remove('show');
}

function lobbyLaunch(){
  MY_NAME=tsGetName();IS_OWNER=MY_NAME.toUpperCase()==='KEEVE';MODE='host';
  if(IS_OWNER){tsShowOwnerBanner(MY_NAME);mpBroadcast({type:'OWNER_ARRIVED',name:MY_NAME});}
  else if(isCreatorName(MY_NAME)){tsShowOwnerBanner(MY_NAME,'creator');mpBroadcast({type:'CREATOR_ARRIVED',name:MY_NAME});}
  mpBroadcast({type:'NIGHT_START',night:selectedNight,hostName:MY_NAME});
  if(mpPeer&&mpPeer.meta)mpPeer.meta('playing'); // hide this game from the normal Join list
  lobbyHide();
  startGame(selectedNight);
  mpUpdateHUD();
}

function tsLeaveLobby(){
  mpCleanup();lobbyHide();cpuServer=false;
  setTimeout(maybeReloadForUpdate,600);
  document.getElementById('title-screen').style.display='flex';
  document.getElementById('tsMain').style.display='';
  document.getElementById('tsNightPanel').classList.remove('show');
  document.getElementById('tsHostPanel').classList.remove('show');
  document.getElementById('tsJoinPanel').classList.remove('show');
  pendingJoinCode='';
}

function tsShowHost(privateCode){
  if(modeSoloOnly())return;
  MY_NAME=tsGetName();cpuServer=false;
  if(typeof privateCode!=='string')privateCode=null;
  tsShowNightPanel('host',privateCode?'🌈 OWNER PRIVATE SERVER · PICK A NIGHT':'🌙 SELECT NIGHT');
  // Pre-connect relay while player picks a night
  hostOpenPeer(privateCode||tsGenCode());
}
// Opens this player's game to the network as a host: other guards connect through mpPeer
function hostOpenPeer(code){
  mpCleanup();
  mpPeer=new window.Peer('keevys-'+code,{debug:0});
  mpPeer.on('open',()=>{
    ROOM=code;
    const codeEl=document.getElementById('lhud-code');if(codeEl)codeEl.textContent=code;
    const startBtn=document.getElementById('lhud-start-btn');if(startBtn)startBtn.disabled=false;
    lobbyUpdateHUD();
  });
  mpPeer.on('connection',conn=>{
    conn.on('open',()=>{
      if(Object.keys(mpClients).length>=19){conn.send({type:'FULL'});setTimeout(()=>conn.close(),500);return;}
      mpClients[conn.peer]={conn,name:'?'};lobbyUpdateHUD();
    });
    conn.on('data',d=>{
      if(d.type==='HELLO'){
        if(ROOM===OWNER_PRIVATE_CODE&&!creatorPerks(String(d.name||''))){ // owner's private server: creators only
          try{conn.send({type:'PRIVATE_DENIED'});}catch(e){}
          conn._denied=true;delete mpClients[conn.peer];lobbyUpdateHUD();
          setTimeout(()=>{try{conn.close();}catch(e){}},300);
          return;
        }
        if(d.role==='spectator'){ // watching from the Owner's Cave arcade: gets the live game, but isn't a player
          const cl=mpClients[conn.peer];if(cl){cl.name=String(d.name||'?');cl.role='spectator';cl.spectator=true;}
          toast('👀 '+roleIcon(d.name)+String(d.name||'Someone')+' is watching from the Owner\'s Cave!',3000);
          return;
        }
        mpClients[conn.peer].name=d.name;
        const joinerRole=d.role||'guard';
        mpClients[conn.peer].role=joinerRole; // store role for later
        toast((joinerRole==='anim'?'🐾 ':'👤 ')+d.name+' joined the lobby!',3000);
        mpBroadcast({type:'PLAYER_JOIN',name:d.name,role:joinerRole});
        if(d.name.toUpperCase()==='KEEVE'){mpBroadcast({type:'OWNER_ARRIVED',name:d.name});tsShowOwnerBanner(d.name);}
        else if(isCreatorName(d.name)){mpBroadcast({type:'CREATOR_ARRIVED',name:d.name});tsShowOwnerBanner(d.name,'creator');}
        // Send new joiner the full current player list
        const allPlayers=[{name:MY_NAME||'Host',role:'host'},...Object.values(mpClients).filter(c=>!c.spectator).map(c=>({name:c.name||'?',role:c.role||'guard'}))];
        conn.send({type:'LOBBY_STATE',players:allPlayers});
        lobbyUpdateHUD();
      } else if(d.type==='LOBBY_POS'){
        lobbyPeerPositions[conn.peer]={x:d.x,z:d.z,yaw:d.yaw,name:d.name,costume:d.costume};
        for(const [pid,cl] of Object.entries(mpClients)){if(pid!==conn.peer)try{cl.conn.send({type:'LOBBY_POS_RELAY',pid:conn.peer,...d});}catch(e){}}
      } else if(d.type==='ANIM_CLAIM'){
        const alreadyTaken=Object.values(animatronicClaims).includes(d.anim);
        if(!alreadyTaken){
          animatronicClaims[conn.peer]=d.anim;
          conn.send({type:'ANIM_CONFIRM',anim:d.anim});
          mpBroadcast({type:'ANIM_TAKEN',anim:d.anim});
          // Mark char as player-controlled so AI skips it
          if(chars[d.anim])chars[d.anim].playerControlled=true;
        } else {
          conn.send({type:'ANIM_DENY',anim:d.anim});
        }
      } else if(d.type==='ANIM_LK'){
        hostAnimLk(conn.peer,d.act,msg=>conn.send({type:'COOP_TOAST',msg}));
      } else if(d.type==='ANIM_POS'&&d.anim==='littlekeevy'){
        // a player is running around as Little Keevy (while hiding in the hat there is nothing to move)
        if(!S.running)return;
        if(LK&&LK.player===conn.peer&&LK.phase==='chase'){
          LK.moving=Math.hypot(d.x-LK.x,d.z-LK.z)>.01;
          LK.x=+d.x||0;LK.z=+d.z||0;LK.head=(+d.heading||0)+Math.PI;LK.lastPos=performance.now();
        }
      } else if(d.type==='ANIM_POS'){
        const ch=chars[d.anim];
        if(ch&&S.running&&!ch.dead){
          ch.x=d.x;ch.z=d.z;ch.goalHead=d.heading;
          ch.playerControlled=true;
          ch.mode='chase';
          if(ch.special){ch.pop=!!d.pop;ch.moving=ch.id==='jumpbox'?ch.pop:!!d.mv;}
        }
      } else if(d.type==='COOP_ESCAPE'){
        // a teammate unlocked the gate with all six keys: the whole team escapes
        if(S.running){const g=coopGuardsMap[conn.peer];skyEnd();escapeWin(g?g.name:'A guard',d.how==='boss'?'boss':'escape');}
      } else if(d.type==='OWNER_CMD'){ // 🎮 the owner used the Keevy Boy on someone else's server
        const g=coopGuardsMap[conn.peer];
        if(g&&gbAllowed(g.name)&&S.running){
          const ok=['win','power','freeze','stage','keys'];
          if(d.cmd==='bring'){const id=String(d.arg||''),ch=chars[id];if(ch){ch.x=g.x+1.5;ch.z=g.z;ch.path=[];ch.mode='idle';ch.model.visible=true;}}
          else if(d.cmd==='say')coopToastAll(`📢 ${g.name}: ${String(d.arg||'').slice(0,80)}`,conn.peer);
          else if(ok.includes(d.cmd))gbDo(d.cmd,d.arg,true);
        }
      } else if(d.type==='GS_PICK'){ // 🎤 who they picked to play the mini game
        if(GS&&S.running)gsGotPick(conn.peer,d.list);
      } else if(d.type==='GS_LEVER'){ // 🎤 the lever they pulled
        if(GS&&S.running)gsGotLever(conn.peer,+d.i);
      } else if(d.type==='CR_HIT'){ // 🐙 a player hit the octopus
        if(CR&&S.running)crHitOcto(+d.d||0);
      } else if(d.type==='BT_HIT'){ // 🚁 a player shot the CPU pilot
        if(BT&&S.running)btHitCpu(conn.peer);
      } else if(d.type==='BT_PHIT'){ // 🚁 a player shot another player's helicopter
        if(BT&&S.running){const nm=(coopGuardsMap[conn.peer]||{}).name||'Someone';
          if(d.target==='host')btHurt(BT_DMG,conn.peer,nm);else if(coopGuardsMap[d.target])coopSend(d.target,{type:'BT_DMG',d:BT_DMG,by:conn.peer,name:nm});}
      } else if(d.type==='BT_DOWN'){ // 🚁 a player got shot down: tell whoever did it
        if(BT){const nm=(coopGuardsMap[conn.peer]||{}).name||'someone';if(d.by==='host')btGotKill(nm);else if(coopGuardsMap[d.by])coopSend(d.by,{type:'BT_KILL',name:nm});}
      } else if(d.type==='COOP_POS'){
        if(S.running)coopOnPos(conn.peer,d);
      } else if(d.type==='COOP_ACT'){
        coopOnAct(conn.peer,d);
      } else if(d.type==='WORLD_ACT'){
        worldAct(conn.peer,d);
      } else if(d.type==='COOP_SCARE'){
        // a creator with Scare Power used it: scare the animatronics around them
        const g=coopGuardsMap[conn.peer];
        if(S.running&&g&&!g.downed&&hasAbility(g.name,'scare'))applyScare(g.x,g.z);
      } else if(d.type==='COOP_HIT'){
        const ch=chars[d.id],g=coopGuardsMap[conn.peer];
        if(S.running&&ch&&!ch.dead&&g&&!g.downed)hitAnimatronicGun(d.id,ch,g);
      } else if(d.type==='COOP_REVIVE'){
        const g=coopGuardsMap[conn.peer];
        const t=d.target==='host'?localGuard():coopGuardsMap[d.target];
        if(S.running&&g&&!g.downed&&t&&t.downed&&Math.hypot(t.x-g.x,t.z-g.z)<2.5)coopDoRevive(d.target,g.name);
      } else if(d.type==='COOP_CHAT'&&COOP_CHAT[d.n]){
        const nm=mpClients[conn.peer]?.name||'Guard';
        coopShowChat(conn.peer,nm,COOP_CHAT[d.n]);
        mpBroadcast({type:'COOP_CHAT',pid:conn.peer,name:nm,n:d.n});
      }
    });
    conn.on('close',()=>{
      if(conn._denied)return;
      const name=mpClients[conn.peer]?.name||'?';
      delete mpClients[conn.peer];
      toast('👤 '+name+' left the lobby',2500);
      mpBroadcast({type:'PLAYER_LEAVE',name});
      delete lobbyPeerPositions[conn.peer];
      if(lobbyAvatarMap[conn.peer]){lobbyScene&&lobbyScene.remove(lobbyAvatarMap[conn.peer]);delete lobbyAvatarMap[conn.peer];}
      if(coopGuardsMap[conn.peer]){delete coopGuardsMap[conn.peer];coopCheckWipe();}
      lobbyUpdateHUD();
    });
    conn.on('error',()=>{delete mpClients[conn.peer];lobbyUpdateHUD();});
  });
  mpPeer.on('error',e=>{
    const startBtn=document.getElementById('lhud-start-btn');if(startBtn)startBtn.disabled=true;
    toast('❌ '+(e.type==='unavailable-id'?'Code taken — try again':'Error: '+e.type),4000);
  });
}

function tsShowJoin(){
  if(modeSoloOnly())return;
  lanListMode='lobby';
  document.getElementById('tsJoinPanel').querySelector('h3').textContent='🔗 JOIN SERVER';
  document.getElementById('tsMain').style.display='none';
  document.getElementById('tsJoinPanel').classList.add('show');
  document.getElementById('tsJoinErr').textContent='';
  if(LAN_MODE){frFetch();lanStartListing();}
  else{joinPanelCodeMode(true);setTimeout(()=>document.getElementById('tsJoinCode').focus(),80);}
}
// Off the LAN server the join panel asks for a room code; the owner's golden join never does
function joinPanelCodeMode(on){
  document.getElementById('tsCodeArea').style.display=on?'contents':'none';
  document.getElementById('tsJoinNextBtn').style.display=on?'':'none';
  document.getElementById('tsLanArea').style.display=on?'none':'';
}

function tsJoinNext(){
  const code=document.getElementById('tsJoinCode').value.trim().toUpperCase();
  const err=document.getElementById('tsJoinErr');
  if(code.length!==4){err.textContent='Code must be 4 characters!';err.className='ts-err';return;}
  if(code===OWNER_PRIVATE_CODE&&!creatorPerks()){err.textContent='🔒 That\'s the owner\'s private server!';err.className='ts-err';return;}
  pendingJoinCode=code;
  document.getElementById('tsJoinPanel').classList.remove('show');
  // Preserve 'animatronic' mode if set
  const mode=pendingMode==='animatronic'?'animatronic':'join';
  tsShowNightPanel(mode,'🌙 SELECT NIGHT');
}

function tsBack(){
  mpCleanup();pendingMode='solo';lanStopListing();lanListMode='lobby';
  document.getElementById('tsMain').style.display='';
  document.getElementById('tsNightPanel').classList.remove('show');
  document.getElementById('tsHostPanel').classList.remove('show');
  document.getElementById('tsJoinPanel').classList.remove('show');
  document.getElementById('tsCpuPanel').classList.remove('show');
  document.getElementById('tsUpdatePanel').classList.remove('show');
  // Reset join panel title in case animatronic mode changed it
  const jh=document.getElementById('tsJoinPanel').querySelector('h3');if(jh)jh.textContent='🔗 JOIN SERVER';
}

function tsStartHost(){
  document.getElementById('tsNightPanel').classList.remove('show');
  if(ROOM){
    const codeEl=document.getElementById('lhud-code');if(codeEl)codeEl.textContent=ROOM;
    const startBtn=document.getElementById('lhud-start-btn');if(startBtn)startBtn.disabled=false;
  }
  lobbyShow(true);
}

function tsDoJoin(){
  const code=pendingJoinCode||document.getElementById('tsJoinCode').value.trim().toUpperCase();
  if(code.length!==4)return;
  document.getElementById('tsNightPanel').classList.remove('show');
  lobbyShow(false);
  lobbySetStatus('⏳ Connecting to '+code+'...',false);
  mpCleanup();
  mpPeer=new window.Peer({debug:0});
  const timeout_holder={t:null};
  mpPeer.on('open',()=>{
    mpHostConn=mpPeer.connect('keevys-'+code,{reliable:true,serialization:'json'});
    timeout_holder.t=setTimeout(()=>{
      lobbySetStatus('❌ Timed out — check the code, then leave and try again',true);
      mpCleanup();
    },8000);
    mpHostConn.on('open',()=>{
      clearTimeout(timeout_holder.t);
      MY_NAME=tsGetName();IS_OWNER=MY_NAME.toUpperCase()==='KEEVE';ROOM=code;MODE=pendingMode==='animatronic'?'animatronic':'client';
      mpHostConn.send({type:'HELLO',name:MY_NAME,role:MODE==='animatronic'?'anim':'guard'});
      if(IS_OWNER)tsShowOwnerBanner(MY_NAME);
      lobbySetStatus('✅ Connected · Waiting for host to start...',false);
      lobbyUpdateHUD();
      const hud=document.getElementById('mp-hud');if(hud)hud.textContent='👥 Online';
    });
    mpHostConn.on('data',d=>{
      if(d.type==='FULL'){lobbySetStatus('❌ Server full (20 players max) · Press Leave to go back',true);mpCleanup();return;}
      if(d.type==='PRIVATE_DENIED'){lobbySetStatus('🔒 That\'s the owner\'s private server: content creators only · Press Leave to go back',true);mpCleanup();return;}
      if(d.type==='LOBBY_STATE'){
        // Full snapshot from host — replace our list, keeping ourselves first
        lobbyPlayerNames=[{name:MY_NAME||'You',role:MODE==='animatronic'?'anim':'guard'},
          ...d.players.filter(p=>p.name!==(MY_NAME||'You'))];
        lobbyUpdateHUD();
      }
      if(d.type==='PLAYER_JOIN'){
        const icon=d.role==='anim'?'🐾 ':'👤 ';
        toast(icon+d.name+' entered the lobby!',2500);
        if(!lobbyPlayerNames.find(p=>p.name===d.name))lobbyPlayerNames.push({name:d.name,role:d.role||'guard'});
        lobbyUpdateHUD();
      }
      if(d.type==='PLAYER_LEAVE'){
        toast('👤 '+d.name+' left...',2500);
        lobbyPlayerNames=lobbyPlayerNames.filter(p=>p.name!==d.name);
        lobbyUpdateHUD();
      }
      if(d.type==='OWNER_ARRIVED')tsShowOwnerBanner(String(d.name));
      if(d.type==='CREATOR_ARRIVED')tsShowOwnerBanner(String(d.name),'creator');
      if(d.type==='LOBBY_POS_RELAY'){lobbyPeerPositions[d.pid]={x:d.x,z:d.z,yaw:d.yaw,name:d.name,costume:d.costume};}
      if(d.type==='LOBBY_POS'){lobbyPeerPositions['host']={x:d.x,z:d.z,yaw:d.yaw,name:d.name,costume:d.costume};}
      if(d.type==='NIGHT_START'){
        if(MODE==='animatronic'){
          lobbyHide();
          selectedNight=d.night||selectedNight;
          showAnimPicker();
        } else {
          lobbyHide();
          startGame(d.night||selectedNight);
          document.getElementById('title-screen').style.display='none';
          const hud=document.getElementById('mp-hud');if(hud)hud.textContent='👥 Online';
        }
      }
      if(d.type==='ANIM_CONFIRM'){animPickerConfirm(d.anim);}
      if(d.type==='ANIM_DENY'){animPickerDeny(d.anim);}
      if(d.type==='ANIM_TAKEN'){animPickerMarkTaken(d.anim);}
      if(d.type==='ANIM_CAUGHT'){if(isAnimatronicPlayer){animCatchAlert();if(d.msg)toast(String(d.msg).slice(0,80),2200);}}
      if(d.type==='ANIM_SMILER_FOUND'&&isAnimatronicPlayer)animSmilerFound();
      if(d.type==='WORLD_EVT')worldEvt(d);
      if(d.type==='NIGHT_DEAD'&&S.running&&!isAnimatronicPlayer)toast('💀 '+d.name+' was caught on Night '+d.night+'!',4000);
      if(d.type==='NIGHT_WIN'&&S.running&&!isAnimatronicPlayer)toast('🎉 '+d.name+' survived Night '+d.night+'!',4000);
      if(d.type==='HOST_DEAD'&&S.running&&!isAnimatronicPlayer)toast('💀 The host was caught! You\'re on your own...',5000);
      if(d.type==='HOST_WIN'&&S.running&&!isAnimatronicPlayer){teamBonus=+d.bonus||0;win();}
      if(d.type==='HOST_ESCAPE'&&S.running&&!isAnimatronicPlayer){skyEnd();escapeWin(String(d.name||'Your team').slice(0,16),d.how==='boss'?'boss':'escape');}
      if(d.type==='COOP_STATE'){
        // Missed the start (joined late or reconnected from the lobby): drop straight into the running night
        if(MODE==='client'&&!S.running&&lobbyActive&&d.night){
          lobbyHide();startGame(d.night);
          document.getElementById('title-screen').style.display='none';
          toast('🌙 Joined the night in progress!',3000);
        }
        coopApplyState(d);
      }
      if(d.type==='COOP_CAUGHT'&&S.running&&!isAnimatronicPlayer&&CHARS[d.by])jumpscare(d.by);
      if(d.type==='LK_HIT')lkHitLocal();
      if(d.type==='INF_KILL'&&S.running&&!isAnimatronicPlayer)infDie();
      if(d.type==='INF_SPIDERWIN'&&INF)setTimeout(infSpiderWin,1500);
      if(d.type==='HAT_FOUND'&&HAT)hatFound(String(d.name||'Someone'),false);
      if(d.type==='HAT_LOSE'&&HAT&&S.running)hatLose(false);
      if(d.type==='SOUL_DONE'&&SOUL){SOUL.done=true;setTimeout(soulDone,1500);}
      if(d.type==='BT_DMG'&&BT)btHurt(Math.min(50,+d.d||0),d.by,d.name);
      if(d.type==='BT_KILL'&&BT)btGotKill(String(d.name||'someone'));
      if(d.type==='CR_DMG'&&CR)crHurt(Math.min(40,+d.d||0));
      if(d.type==='CR_WIN'&&CR)crWin();
      if(d.type==='CR_LOSE'&&CR)setTimeout(crLose,1500);
      if(d.type==='ANIM_DEAD')animDeathLocal(+d.secs||ANIM_WAIT);
      if(d.type==='ANIM_RESPAWN')animRespawnLocal(+d.x||25,+d.z||4);
      // animatronic players get their own ending
      if(d.type==='HOST_WIN'&&S.running&&isAnimatronicPlayer)animEnd(false);
      if(d.type==='TEAM_LOST'&&S.running&&isAnimatronicPlayer)animEnd(true);
      if(d.type==='LK_TAGGED'&&isAnimatronicPlayer){animCatchAlert();toast(`🦉 You tagged ${String(d.name||'a guard').slice(0,16)}! -${LK_DAMAGE} HP`,2000);}
      if(d.type==='LK_SAY'&&S.running)lkSay(d.who==='lk'?'lk':'keevy',String(d.text).slice(0,40),false);
      if(d.type==='COOP_SEEN'&&S.running&&!isAnimatronicPlayer&&CHARS[d.by]){sting();toast(seenMsg(d.by),2500);}
      if(d.type==='COOP_REVIVED')coopRevived();
      if(d.type==='KILL_CREDIT'&&CHARS[d.id])showKillFlash(d.id);
      if(d.type==='COOP_TOAST'&&S.running&&d.pid!==myPid())toast(String(d.msg),3000);
      if(d.type==='COOP_CHAT'&&S.running&&d.pid!==myPid())coopShowChat(d.pid,String(d.name||'Guard'),COOP_CHAT[d.n]);
      if(d.type==='TEAM_LOST'&&S.running&&!isAnimatronicPlayer)gameOver(CHARS[d.by]?d.by:'keevy',false);
    });
    mpHostConn.on('close',()=>{
      if(S.running){toast('📡 Host disconnected!',3500);if(S.downed)gameOver(S.downBy||'keevy',false);}
      else{lobbySetStatus('❌ Host disconnected · Press Leave to go back',true);mpCleanup();}
    });
    mpHostConn.on('error',()=>{if(S.running)toast('📡 Connection error',3000);});
  });
  mpPeer.on('error',e=>{
    clearTimeout(timeout_holder.t);
    const msg=e.type==='peer-unavailable'
      ?(code===OWNER_PRIVATE_CODE?'❌ The owner isn\'t hosting the private server right now':'❌ Room not found — check the code')
      :'❌ Error: '+e.type;
    lobbySetStatus(msg+' · Press Leave to go back',true);
    mpCleanup();
  });
}
document.getElementById('view').addEventListener('mousedown',()=>{
  if(!S.running||S.camUp)return;
  if(BQ.sky){if(!locked){lockMouse();dragging=true;}return;}
  if(!locked){lockMouse();dragging=true;}
  interact();
});
addEventListener('mouseup',()=>dragging=false);
addEventListener('contextmenu',e=>{if(BQ.sky)e.preventDefault();}); // right-click fires the golden beam in the boss fight
addEventListener('mousemove',e=>{
  if(caveActive){if(caveMenuOpen||(spec&&spec.full))return;}
  else if(playActive){if(GB.open)return;}
  else if(!lobbyActive&&(!S.running||S.camUp||S.dead))return;
  if(locked||dragging){P.yaw-=e.movementX*.0022;P.pitch=Math.max(-1.35,Math.min(1.35,P.pitch-e.movementY*.0022));}
});
document.addEventListener('pointerlockchange',()=>{locked=!!renderer&&document.pointerLockElement===renderer.domElement;});
addEventListener('keydown',e=>{
  keys[e.code]=true;kbKeys[e.code]=true;
  if(e.code==='Backspace'&&S.running&&document.activeElement===document.body)e.preventDefault(); // Backspace is the rocket boost, not 'go back'
  if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();
  if(e.code==='F2'){e.preventDefault();if(!e.repeat)toggleFps();return;}
  if(caveActive){caveKey(e);return;}
  if(playActive){playKey(e);return;}
  if(frWatching){frWatchKey(e);return;}
  if(GS&&S.running&&gsKey(e))return; // 🎤 F = the watching drone
  if(!S.running||e.repeat)return;
  if(BQ.sky){if(e.code==='KeyE')skyAttack('punch');else if(e.code==='KeyQ')skyAttack('beam');return;} // the boss fight in the clouds
  // Q (or 0): Keevy calls Little Keevy out, Little Keevy pops out of the hat or hops back in
  if(isAnimatronicPlayer&&(e.code==='KeyQ'||e.code==='Digit0'||e.code==='Numpad0')){if(!animSpecialHop())animLkKey();return;}
  if(isAnimatronicPlayer&&myAnimatronic==='jumpbox'&&(e.code==='KeyE'||e.code==='Space')){animJumpboxPop();return;}
  const io=inOffice(P.x,P.z);
  switch(e.code){
    case'KeyE':interact();break;
    case'KeyF':toggleFlash();break;
    case'KeyO':punchArm();break;
    case'KeyH':useMedkit();break;
    case'Digit1':case'Numpad1':if(canGoInvisible(MY_NAME||tsGetName())){toggleInvisible();break;}if(e.code==='Numpad1')break;
    case'Digit2':case'Digit3':case'Digit4':coopChat(+e.code.slice(5));break;
    case'Digit8':case'Numpad8':toggleMount();break;
    case'KeyG':useScarePower();break;
    case'Space':case'KeyC':S.camUp?closeCams(true):openCams();break;
    case'KeyZ':if(io)toggleDoor('l');break;
    case'KeyX':if(io)toggleDoor('r');break;
    case'ArrowLeft':if(io)toggleLight('l');break;
    case'ArrowRight':if(io)toggleLight('r');break;
  }
});
addEventListener('keyup',e=>{keys[e.code]=false;kbKeys[e.code]=false;});
addEventListener('blur',()=>{for(const k in keys)keys[k]=false;for(const k in kbKeys)kbKeys[k]=false;});

// ═══ PHONE / TABLET TOUCH CONTROLS ═══
// A little joystick on the left to walk, drag anywhere on the right to look around (tap it to use things),
// and a few buttons for the important keys. Only shows up on touch screens.
const IS_TOUCH=matchMedia('(pointer: coarse)').matches||(('ontouchstart' in window)&&!matchMedia('(hover: hover)').matches); // phones/tablets, not touchscreen laptops with a mouse
setTimeout(function touchControls(){ // waits until the whole script has loaded (kbKeys, caveActive... are declared further down)
  if(!IS_TOUCH)return;
  const css=document.createElement('style');
  css.textContent=`#tc{position:fixed;inset:0;z-index:40;pointer-events:none;display:none;touch-action:none;user-select:none;-webkit-user-select:none}
#tc-look{position:absolute;right:0;top:0;width:55%;height:100%;pointer-events:auto}
#tc-stick{position:absolute;left:28px;bottom:110px;width:130px;height:130px;border-radius:50%;background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.3);pointer-events:auto}
#tc-knob{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:rgba(255,200,80,.55);border:2px solid rgba(255,230,160,.85);box-shadow:0 0 12px rgba(255,180,60,.5)}
#tc-btns{position:absolute;right:14px;bottom:100px;display:grid;grid-template-columns:repeat(3,58px);gap:8px;pointer-events:none}
.tc-b{pointer-events:auto;width:58px;height:58px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(0,0,0,.45);color:#fff;font:bold 11px monospace;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1}
.tc-b b{font-size:20px}.tc-b.on{background:rgba(255,190,60,.55)}`;
  document.head.appendChild(css);
  const hint=document.getElementById('lock-hint');if(hint)hint.textContent='DRAG THE RIGHT SIDE TO LOOK AROUND';
  const tc=document.createElement('div');tc.id='tc';
  tc.innerHTML='<div id="tc-look"></div><div id="tc-stick"><div id="tc-knob"></div></div><div id="tc-btns"></div>';
  document.body.appendChild(tc);
  const setK=(k,v)=>{keys[k]=v;kbKeys[k]=v;};
  const press=code=>{dispatchEvent(new KeyboardEvent('keydown',{code}));dispatchEvent(new KeyboardEvent('keyup',{code}));};
  // joystick → W/A/S/D (so it works everywhere the keyboard does: the night, the lobby, the cave, as an animatronic)
  const stick=document.getElementById('tc-stick'),knob=document.getElementById('tc-knob');let stickId=null;
  const stickMove=t=>{
    const r=stick.getBoundingClientRect(),R=r.width/2;
    let dx=t.clientX-(r.left+R),dy=t.clientY-(r.top+R);const d=Math.hypot(dx,dy);if(d>R){dx*=R/d;dy*=R/d;}
    knob.style.transform=`translate(${dx}px,${dy}px)`;
    const x=dx/R,y=dy/R;setK('KeyW',y<-.3);setK('KeyS',y>.3);setK('KeyA',x<-.3);setK('KeyD',x>.3);
    setK('ShiftLeft',d>R*.95&&y<-.6); // push all the way forward to run
  };
  const stickEnd=()=>{stickId=null;knob.style.transform='';['KeyW','KeyS','KeyA','KeyD','ShiftLeft'].forEach(k=>setK(k,false));};
  stick.addEventListener('touchstart',e=>{e.preventDefault();const t=e.changedTouches[0];stickId=t.identifier;stickMove(t);},{passive:false});
  stick.addEventListener('touchmove',e=>{e.preventDefault();for(const t of e.changedTouches)if(t.identifier===stickId)stickMove(t);},{passive:false});
  stick.addEventListener('touchend',e=>{for(const t of e.changedTouches)if(t.identifier===stickId)stickEnd();});
  stick.addEventListener('touchcancel',stickEnd);
  // drag to look, quick tap to use / pick up / talk (same as clicking)
  const look=document.getElementById('tc-look');let lookId=null,lx=0,ly=0,lt=0,lmoved=0;
  look.addEventListener('touchstart',e=>{e.preventDefault();const t=e.changedTouches[0];lookId=t.identifier;lx=t.clientX;ly=t.clientY;lt=performance.now();lmoved=0;},{passive:false});
  look.addEventListener('touchmove',e=>{e.preventDefault();for(const t of e.changedTouches){if(t.identifier!==lookId)continue;
    const dx=t.clientX-lx,dy=t.clientY-ly;lx=t.clientX;ly=t.clientY;lmoved+=Math.abs(dx)+Math.abs(dy);
    P.yaw-=dx*.006;P.pitch=Math.max(-1.35,Math.min(1.35,P.pitch-dy*.006));}},{passive:false});
  look.addEventListener('touchend',e=>{for(const t of e.changedTouches){if(t.identifier!==lookId)continue;lookId=null;
    if(lmoved<12&&performance.now()-lt<300)press('KeyE');}});
  // action buttons: [label, emoji, key, hold?, show?]
  const BTNS=[
    ['USE','✋','KeyE'],['LIGHT','🔦','KeyF'],['CAMS','📷','Space',0,()=>S.running&&!isAnimatronicPlayer],
    ['L DOOR','🚪','KeyZ',0,()=>S.running&&!isAnimatronicPlayer&&inOffice(P.x,P.z)],['PUNCH','👊','KeyO',0,()=>S.running&&!isAnimatronicPlayer],['R DOOR','🚪','KeyX',0,()=>S.running&&!isAnimatronicPlayer&&inOffice(P.x,P.z)],
    ['FLY','🚀','Backspace',1,()=>S.running&&MY_PRIZES.rocket],['HAT','🎩','KeyQ',0,()=>S.running&&isAnimatronicPlayer],['HEAL','💊','KeyH',0,()=>S.running&&!isAnimatronicPlayer],
  ];
  const wrap=document.getElementById('tc-btns'),btnEls=[];
  BTNS.forEach(([lab,em,code,hold,show])=>{
    const b=document.createElement('div');b.className='tc-b';b.innerHTML=`<b>${em}</b>${lab}`;wrap.appendChild(b);btnEls.push([b,show]);
    b.addEventListener('touchstart',e=>{e.preventDefault();b.classList.add('on');if(hold)setK(code,true);else press(code);},{passive:false});
    const up=()=>{b.classList.remove('on');if(hold)setK(code,false);};
    b.addEventListener('touchend',up);b.addEventListener('touchcancel',up);
  });
  // only show while you can actually walk around; while looking at cameras just keep the CAMS button to close them
  let wasOn=null;
  (function tcTick(){
    requestAnimationFrame(tcTick);
    let inGame=false,overlay=null,full=false,menu=false;
    try{inGame=S.running&&!S.dead&&getComputedStyle(document.getElementById('game')).display!=='none';overlay=gpOverlay();full=caveActive&&!!(spec&&spec.full);menu=caveActive&&caveMenuOpen;}catch(e){}
    const camsOnly=inGame&&S.camUp&&!overlay;
    const on=!overlay&&!full&&!menu&&(lobbyActive||inGame||caveActive||playActive);
    if(on!==wasOn){tc.style.display=on?'block':'none';if(!on){stickEnd();lookId=null;}wasOn=on;}
    if(!on)return;
    stick.style.display=look.style.display=camsOnly?'none':'';
    if(camsOnly)stickEnd();
    btnEls.forEach(([b,show])=>{const vis=camsOnly?b.textContent.includes('CAMS'):(!show||show());b.style.display=vis?'':'none';});
  })();
  toast&&setTimeout(()=>{try{toast('📱 Touch controls: joystick to walk (push all the way up to run), drag the right side to look, tap to use',5000);}catch(e){}},2500);
},0);

// ═══ 🎪 THE PLAY SPACE (only the owner and Jay) ═══
// A giant, decorated party pizzeria with no animatronics: just free space to hang out and mess around.
// Walk (WASD), run (Shift), jump (Space), fly (F, then Space/Shift for up/down), and use the Keevy Boy (4)
// to spawn balloons, pizza, confetti and fireworks, change the lights and more. Everyone in there sees everyone else.
let playScene=null,playActive=false,playNet=null,playOthers={},playNetAcc=0,playFly=false,playVy=0,playY=0,playSpin=[],playBalloons=[],playFx=[],playLights=[],playLightHue=0,playClickHooked=false;
const PLAY_W=110,PLAY_D=90,PLAY_H=14;
function playFreeXZ(x,z){return Math.abs(x)<PLAY_W/2-1&&Math.abs(z)<PLAY_D/2-1&&!(z<-PLAY_D/2+13&&Math.abs(x)<22&&playY<1.25);} // walls, and the stage edge (jump or fly onto it)
function buildPlayScene(){
  const sc=playScene=new THREE.Scene();sc.background=new THREE.Color(0x0c0510);sc.fog=new THREE.Fog(0x0c0510,36,120);
  sc.add(new THREE.HemisphereLight(0xffe7c4,0x2a1630,.38)); // (dimmer: a cozy party, not a bright gym)
  const add=(geo,mat,x,y,z)=>mesh(geo,mat,x,y,z,sc);
  // checkered floor
  const fl=canvasTex(256,256,(g,W,H)=>{for(let y=0;y<8;y++)for(let x=0;x<8;x++){g.fillStyle=(x+y)%2?'#121212':'#a8a196';g.fillRect(x*32,y*32,32,32);}},PLAY_W/8,PLAY_D/8);
  const floor=add(new THREE.PlaneGeometry(PLAY_W,PLAY_D),new THREE.MeshStandardMaterial({map:fl,roughness:.6,metalness:.05}),0,0,0);floor.rotation.x=-Math.PI/2;
  // walls: purple with a red-and-white checker band and a gold rail
  const wt=canvasTex(256,256,(g,W,H)=>{g.fillStyle='#3a1650';g.fillRect(0,0,W,H);for(let i=0;i<300;i++){g.fillStyle=`rgba(255,${120+Math.random()*120|0},255,.12)`;g.beginPath();g.arc(Math.random()*W,Math.random()*H,2+Math.random()*4,0,7);g.fill();}
    for(let x=0;x<16;x++)for(let y=0;y<2;y++){g.fillStyle=(x+y)%2?'#c8102e':'#fff';g.fillRect(x*16,170+y*16,16,16);}g.fillStyle='#d4a017';g.fillRect(0,166,W,4);g.fillRect(0,202,W,4);},PLAY_W/12,1);
  const wm=new THREE.MeshStandardMaterial({map:wt,roughness:.8});
  [[0,-PLAY_D/2,0],[0,PLAY_D/2,Math.PI],[-PLAY_W/2,0,Math.PI/2],[PLAY_W/2,0,-Math.PI/2]].forEach(([x,z,r])=>{const w=add(new THREE.PlaneGeometry(Math.abs(r)===Math.PI/2?PLAY_D:PLAY_W,PLAY_H),wm,x,PLAY_H/2,z);w.rotation.y=r;});
  const ceil=add(new THREE.PlaneGeometry(PLAY_W,PLAY_D),new THREE.MeshStandardMaterial({color:0x1a0d22,roughness:1}),0,PLAY_H,0);ceil.rotation.x=Math.PI/2;
  // big glowing sign
  const sign=canvasTex(1024,192,(g,W,H)=>{g.fillStyle='#000';g.fillRect(0,0,W,H);g.font='900 118px Arial';g.textAlign='center';g.textBaseline='middle';g.shadowColor='#ff3dbb';g.shadowBlur=30;g.fillStyle='#ffe14d';g.fillText('🎪 THE PLAY SPACE 🎪',W/2,H/2+6);});
  const sg=add(new THREE.PlaneGeometry(26,4.9),new THREE.MeshBasicMaterial({map:sign,transparent:true}),0,10.5,-PLAY_D/2+.15);
  // the stage (empty: no animatronics here!) with red curtains and spotlights
  add(G.box(44,1.3,12),new THREE.MeshStandardMaterial({color:0x5a2d14,roughness:.55}),0,.65,-PLAY_D/2+7);
  const cur=new THREE.MeshStandardMaterial({color:0x8a0d1c,roughness:.9});
  for(let i=0;i<22;i++){const c=add(G.cyl(.55,.55,9.5,10),cur,-21+i*2,5.5,-PLAY_D/2+1.4);c.scale.x=1.1;}
  for(let i=0;i<9;i++){const b=add(G.sph(.22,10),new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xffeeaa,emissiveIntensity:2}),-20+i*5,1.35,-PLAY_D/2+12.8);}
  [-14,0,14].forEach((x,i)=>{const s=new THREE.SpotLight([0xff4fa8,0xffffff,0x4fd2ff][i],1.3,40,Math.PI/7,.5,1);s.position.set(x,PLAY_H-1,-PLAY_D/2+22);s.target.position.set(x*.6,1,-PLAY_D/2+7);sc.add(s,s.target);});
  // party tables with tablecloths, party hats and pizza
  const cloths=[0xff4f8b,0x4fc3ff,0xffd84f,0x7dff6a,0xc77dff],cheese=new THREE.MeshStandardMaterial({color:0xffc94a,roughness:.6}),crust=new THREE.MeshStandardMaterial({color:0xc9853e,roughness:.8});
  for(let r=0;r<3;r++)for(let c=0;c<5;c++){
    const x=-36+c*18,z=-8+r*16,col=cloths[(r+c)%cloths.length];
    add(G.cyl(2.6,2.6,.12,24),new THREE.MeshStandardMaterial({color:col,roughness:.85}),x,1.1,z);
    add(G.cyl(2.65,2.4,1.05,24,1,true),new THREE.MeshStandardMaterial({color:col,roughness:.85,side:THREE.DoubleSide}),x,.55,z);
    add(G.cyl(.85,.85,.05,20),crust,x,1.2,z);add(G.cyl(.78,.78,.03,20),cheese,x,1.24,z);
    for(let k=0;k<6;k++){const a=k/6*Math.PI*2;const h=add(G.cone(.2,.5,10),new THREE.MeshStandardMaterial({color:cloths[(k+c)%5],roughness:.5}),x+Math.cos(a)*1.9,1.42,z+Math.sin(a)*1.9);
      add(G.sph(.07,8),new THREE.MeshStandardMaterial({color:0xffffff}),x+Math.cos(a)*1.9,1.69,z+Math.sin(a)*1.9);
      add(G.cyl(.32,.32,.6,12),new THREE.MeshStandardMaterial({color:0xd7d7d7,metalness:.6,roughness:.3}),x+Math.cos(a)*3.2,.3,z+Math.sin(a)*3.2);} // stools
  }
  // balloon bunches everywhere
  for(let i=0;i<16;i++){const x=(Math.random()-.5)*(PLAY_W-10),z=(Math.random()-.5)*(PLAY_D-14)+4;playSpawnBalloons(x,z,true);}
  // a big ball pit
  const pitX=38,pitZ=26;
  add(G.cyl(8,8,1.3,32,1,true),new THREE.MeshStandardMaterial({color:0x2266ff,roughness:.5,side:THREE.DoubleSide}),pitX,.65,pitZ);
  const balls=new THREE.InstancedMesh(G.sph(.28,8),new THREE.MeshStandardMaterial({roughness:.4}),900),mx=new THREE.Matrix4(),q=new THREE.Quaternion(),sv=new THREE.Vector3(1,1,1),cl=new THREE.Color();
  for(let i=0;i<900;i++){const a=Math.random()*Math.PI*2,r=Math.sqrt(Math.random())*7.6;mx.compose(new THREE.Vector3(pitX+Math.cos(a)*r,.25+Math.random()*.8,pitZ+Math.sin(a)*r),q,sv);balls.setMatrixAt(i,mx);balls.setColorAt(i,cl.setHex([0xff3b3b,0x3bff6a,0x3b8bff,0xffe13b,0xff3bd8][i%5]));}
  sc.add(balls);
  // arcade machines with glowing screens along the right wall
  for(let i=0;i<8;i++){const x=PLAY_W/2-2.5,z=-24+i*5.5;
    add(G.box(2,3.6,2),new THREE.MeshStandardMaterial({color:[0x2b2b80,0x802b2b,0x2b802b,0x80602b][i%4],roughness:.5}),x,1.8,z);
    const scr=add(new THREE.PlaneGeometry(1.4,1.1),new THREE.MeshBasicMaterial({color:new THREE.Color().setHSL(i/8,.9,.6)}),x-1.01,2.4,z);scr.rotation.y=-Math.PI/2;playSpin.push({o:scr,k:'screen',h:i/8});}
  // a disco ball and coloured lights that slowly change
  const disco=add(G.sph(1.6,18),new THREE.MeshStandardMaterial({color:0xdddddd,metalness:1,roughness:.12,flatShading:true}),0,PLAY_H-3,6);playSpin.push({o:disco,k:'spin'});
  add(G.cyl(.03,.03,2.5,4),new THREE.MeshBasicMaterial({color:0x888888}),0,PLAY_H-1.2,6);
  for(let i=0;i<6;i++){const l=new THREE.PointLight(0xffffff,.7,46,1.4);l.position.set(-40+i*16,PLAY_H-2.5,(i%2?-10:20));sc.add(l);playLights.push(l);}
  // strings of little lights across the ceiling
  const bulbs=new THREE.InstancedMesh(G.sph(.12,6),new THREE.MeshBasicMaterial({color:0xffffff}),480);let n=0;
  for(let s=0;s<8;s++)for(let i=0;i<60;i++){const t=i/59,x=-PLAY_W/2+2+t*(PLAY_W-4),z=-30+s*9;mx.compose(new THREE.Vector3(x,PLAY_H-1.2-Math.sin(t*Math.PI)*1.6,z),q,sv);bulbs.setMatrixAt(n,mx);bulbs.setColorAt(n,cl.setHSL(((i+s)%6)/6,1,.65));n++;}
  sc.add(bulbs);
  // banners
  for(let i=0;i<14;i++){const f=add(G.cone(.7,1.4,3),new THREE.MeshStandardMaterial({color:cloths[i%5],side:THREE.DoubleSide}),-PLAY_W/2+6+i*7.6,PLAY_H-2.4,-PLAY_D/2+16);f.rotation.x=Math.PI;}
}
// 🎈 balloons (a bunch tied to the floor, or one that floats away)
function playSpawnBalloons(x,z,tied){
  const g=new THREE.Group(),cols=[0xff3b6b,0x3bb8ff,0xffe13b,0x7dff6a,0xc77dff,0xff8a3b];
  for(let i=0;i<5;i++){const b=mesh(G.sph(.45,14),new THREE.MeshStandardMaterial({color:cols[(Math.random()*6)|0],roughness:.25,metalness:.05}),(Math.random()-.5)*1.2,3.2+Math.random()*1.2,(Math.random()-.5)*1.2,g);b.scale.y=1.18;
    const str=mesh(G.cyl(.01,.01,3.4,3),new THREE.MeshBasicMaterial({color:0xeeeeee}),b.position.x/2,1.7,b.position.z/2,g);str.rotation.z=-b.position.x*.15;str.rotation.x=b.position.z*.15;}
  g.position.set(x,0,z);playScene.add(g);playBalloons.push({g,tied,ph:Math.random()*6,vy:tied?0:.9});
}
function playSpawn(kind,x,z,share){
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw);
  if(x==null){x=P.x+fx*4;z=P.z+fz*4;}
  if(kind==='balloons')playSpawnBalloons(x,z,false);
  else if(kind==='pizza'){
    const g=new THREE.Group();mesh(G.box(1.6,.12,1.6),new THREE.MeshStandardMaterial({color:0xf2e2c4,roughness:.9}),0,.06,0,g);
    mesh(G.cyl(.7,.7,.06,20),new THREE.MeshStandardMaterial({color:0xc9853e}),0,.15,0,g);mesh(G.cyl(.64,.64,.03,20),new THREE.MeshStandardMaterial({color:0xffc94a}),0,.19,0,g);
    for(let i=0;i<7;i++)mesh(G.cyl(.09,.09,.03,10),new THREE.MeshStandardMaterial({color:0xb3261e}),(Math.random()-.5)*.9,.21,(Math.random()-.5)*.9,g);
    g.position.set(x,playY,z);playScene.add(g);playFx.push({o:g,t:9999});
  }
  else if(kind==='confetti'||kind==='fireworks'){
    const N=kind==='confetti'?220:160,geo=new THREE.BufferGeometry(),pos=new Float32Array(N*3),col=new Float32Array(N*3),vel=[],c=new THREE.Color();
    const y0=kind==='confetti'?2.5+playY:9;
    for(let i=0;i<N;i++){pos[i*3]=x;pos[i*3+1]=y0;pos[i*3+2]=z;c.setHSL(Math.random(),1,.6);col[i*3]=c.r;col[i*3+1]=c.g;col[i*3+2]=c.b;
      const a=Math.random()*Math.PI*2,u=Math.random()*2-1,s=kind==='confetti'?3+Math.random()*4:6+Math.random()*5,r=Math.sqrt(1-u*u);vel.push([Math.cos(a)*r*s,Math.abs(u)*s+(kind==='confetti'?4:0),Math.sin(a)*r*s]);}
    geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setAttribute('color',new THREE.BufferAttribute(col,3));
    const pts=new THREE.Points(geo,new THREE.PointsMaterial({size:kind==='confetti'?.18:.3,vertexColors:true,transparent:true}));playScene.add(pts);
    playFx.push({o:pts,t:kind==='confetti'?4:2.6,vel,kind,g:kind==='confetti'?6:3});
    if(kind==='fireworks'){[180,0].forEach((f,i)=>setTimeout(()=>beep(60+Math.random()*40,.4,'sawtooth',.25),i*150));}else[1200,1500,1800].forEach((f,i)=>setTimeout(()=>beep(f,.05,'square',.08),i*60));
  }
  if(share&&playNet)playNet.roomSend('play',{ev:kind,x:+x.toFixed(2),z:+z.toFixed(2)});
}
function playClean(share){
  playFx.forEach(f=>playScene.remove(f.o));playFx=[];
  playBalloons.filter(b=>!b.tied).forEach(b=>playScene.remove(b.g));playBalloons=playBalloons.filter(b=>b.tied);
  if(share&&playNet)playNet.roomSend('play',{ev:'clean',x:0,z:0});
}
function playLightsNext(share){playLightHue=(playLightHue+.17)%1;playLights.forEach((l,i)=>l.color.setHSL((playLightHue+i*.08)%1,.85,.6));if(share&&playNet)playNet.roomSend('play',{ev:'lights',x:playLightHue,z:0});}
// seeing each other in there
function playNetStart(){
  playNetStop();if(!LAN_MODE)return;
  const peer=playNet=new LanPeer();peer.joinRoom('play');
  peer.on('roommsg',(room,from,d)=>{if(room!=='play'||playNet!==peer||!d)return;
    if(d.ev){if(d.ev==='say')toast(`📢 ${String(d.n||'Someone').slice(0,16)}: ${String(d.m||'').slice(0,80)}`,4000);else if(d.ev==='clean')playClean(false);else if(d.ev==='lights'){playLightHue=(+d.x||0)-.17;playLightsNext(false);}else if(['balloons','pizza','confetti','fireworks'].includes(d.ev))playSpawn(d.ev,+d.x,+d.z,false);return;}
    playOnPeer(from,d);});
  peer.on('roomleave',(room,from)=>{if(room==='play'&&playNet===peer)playRemovePeer(from,true);});
}
function playNetStop(){if(playNet){try{playNet.destroy();}catch(e){}playNet=null;}for(const id in playOthers)playRemovePeer(id,false);}
function playOnPeer(from,d){
  if(typeof d.x!=='number')return;
  const name=String(d.n||'Guard').slice(0,16),costume=SHOP_ITEMS[d.c]?d.c:null;
  let o=playOthers[from];
  if(!o){o=playOthers[from]={name,x:d.x,z:d.z,h:+d.h||0,yaw:+d.y||0,av:null,bob:0};toast(`👋 ${roleIcon(name)}${name} came into the Play Space!`,2500);}
  if(!o.av||o.costume!==costume){if(o.av)playScene.remove(o.av);o.av=buildGuardAvatar(from,name,costume,0x6633aa);playScene.add(o.av);}
  o.name=name;o.costume=costume;o.tx=d.x;o.tz=d.z;o.th=+d.h||0;o.yaw=+d.y||0;o.big=!!d.b;o.gb=!!d.gb&&gbAllowed(name);o.seen=performance.now();
}
function playRemovePeer(id,announce){const o=playOthers[id];if(!o)return;if(o.av&&playScene)playScene.remove(o.av);delete playOthers[id];if(announce)toast(`${o.name} left the Play Space`,2000);}
function playEnter(){
  const n=tsGetName();
  if(!playAllowed(n)){toast('🔒 Only the owner, Jay and Caden can go to the Play Space!',2500);return;}
  MY_NAME=n;
  if(!renderer)initWorld();
  if(!playScene)buildPlayScene();
  applyGraphics();
  playActive=true;playFly=false;playY=0;playVy=0;S.ownSize=null;
  P.x=0;P.z=PLAY_D/2-8;P.yaw=0;P.pitch=0;P.bobT=0;P.flash=false;P.speedMult=1;
  if(fpArm)fpArm.visible=false;
  document.getElementById('title-screen').style.display='none';
  const g=document.getElementById('game');g.style.display='block';g.classList.add('in-lobby');
  playHud(true);playNetStart();
  if(!playClickHooked){playClickHooked=true;renderer.domElement.addEventListener('click',()=>{if(playActive&&!GB.open)lockMouse();});}
  [523,659,784,1047,1319].forEach((f,i)=>setTimeout(()=>beep(f,.15,'triangle',.22),i*100));
  toast(`🎪 Welcome to the Play Space, ${n}! No animatronics, just fun. Press 4 for your Keevy Boy!`,4500);
  lockMouse();
}
function playLeave(){
  playNetStop();playActive=false;playHud(false);if(GB.open)gbToggle(false);
  if(GB.party){GB.party=false;document.body.classList.remove('gb-party');}
  const g=document.getElementById('game');g.classList.remove('in-lobby');g.style.display='none';
  document.getElementById('title-screen').style.display='flex';document.getElementById('tsMain').style.display='';
  unlockMouse();setTimeout(maybeReloadForUpdate,600);
}
function playHud(on){
  let h=document.getElementById('play-hud');
  if(!h){h=document.createElement('div');h.id='play-hud';h.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:902;display:none;gap:10px;align-items:center;padding:6px 14px;border-radius:12px;border:2px solid #ffb13d;background:rgba(40,10,40,.75);color:#ffe9c4;font:bold 12px "Courier New",monospace;letter-spacing:1px';
    h.innerHTML='🎪 PLAY SPACE · WASD walk · SHIFT run · SPACE jump · F fly · 4 = Keevy Boy <button onclick="playLeave()" style="font:inherit;padding:3px 10px;border-radius:7px;border:1px solid #ffb13d;background:#3a1650;color:#fff;cursor:pointer">🚪 LEAVE</button>';
    document.body.appendChild(h);}
  h.style.display=on?'flex':'none';
}
function playKey(e){
  if(e.repeat||GB.open)return;
  if(e.code==='KeyF'){playFly=!playFly;playVy=0;toast(playFly?'🕊️ Flying! SPACE = up, SHIFT = down':'Landed',1800);}
  else if(e.code==='Space'&&!playFly&&playVy===0){playVy=7.5;beep(500,.06,'triangle',.1);}
  else if(e.code==='Escape'){}
}
function updatePlay(dt){
  const t=performance.now()/1000;
  if(!GB.open){
    let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
    if(f||s){
      const run=keys.ShiftLeft||keys.ShiftRight,spd=((playFly?9:run?7:4)*(P.speedMult||1))*(S.ownSize==='giant'?1.4:1),len=Math.hypot(f,s);
      const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
      const nx=P.x+(fx*f+rx*s)/len*spd*dt,nz=P.z+(fz*f+rz*s)/len*spd*dt;
      if(playFreeXZ(nx,P.z))P.x=nx;if(playFreeXZ(P.x,nz))P.z=nz;P.bobT+=dt*spd*2.3;
    }
    if(playFly){const up=(keys.Space?1:0)-((keys.ShiftLeft||keys.ShiftRight)?1:0);playY=Math.max(0,Math.min(PLAY_H-2.4,playY+up*6*dt));}
    else{
      const ground=(P.z<-PLAY_D/2+13&&Math.abs(P.x)<22)?1.3:0; // you can stand on the stage
      playVy-=18*dt;playY+=playVy*dt;if(playY<=ground){playY=ground;playVy=0;}
    }
  }
  const eye=S.ownSize==='giant'?3.4:S.ownSize==='tiny'?.8:1.6;
  camera.position.set(P.x,playY+eye+(playY<=1.31&&!playFly?Math.sin(P.bobT)*.04:0),P.z);camera.rotation.set(P.pitch,P.yaw,0);camera.updateMatrixWorld();
  // spinning disco ball, flickering arcade screens, swaying balloons, confetti and fireworks
  for(const o of playSpin){if(o.k==='spin')o.o.rotation.y+=dt*.6;else if(o.k==='screen')o.o.material.color.setHSL((o.h+t*.08)%1,.9,.45+Math.sin(t*6+o.h*20)*.1);}
  for(let i=playBalloons.length-1;i>=0;i--){const b=playBalloons[i];b.g.rotation.y=Math.sin(t*.7+b.ph)*.2;
    if(!b.tied){b.g.position.y+=b.vy*dt;if(b.g.position.y>PLAY_H-4.6)b.vy=0;}else b.g.position.y=Math.sin(t*1.3+b.ph)*.08;}
  for(let i=playFx.length-1;i>=0;i--){const fx=playFx[i];fx.t-=dt;
    if(fx.vel){const p=fx.o.geometry.attributes.position;for(let k=0;k<fx.vel.length;k++){const v=fx.vel[k];v[1]-=fx.g*dt;if(fx.kind==='confetti'){v[0]*=.985;v[2]*=.985;v[1]=Math.max(v[1],-1.5);}
        p.array[k*3]+=v[0]*dt;p.array[k*3+1]=Math.max(.02,p.array[k*3+1]+v[1]*dt);p.array[k*3+2]+=v[2]*dt;}p.needsUpdate=true;fx.o.material.opacity=Math.min(1,fx.t);}
    if(fx.t<=0){playScene.remove(fx.o);playFx.splice(i,1);}}
  // the others
  playNetAcc+=dt;
  if(playNet&&playNetAcc>=.1){playNetAcc=0;playNet.roomSend('play',{n:MY_NAME||tsGetName(),c:wornCostume(),x:+P.x.toFixed(2),z:+P.z.toFixed(2),h:+playY.toFixed(2),y:+P.yaw.toFixed(2),b:S.ownSize==='giant'?1:0,gb:GB.open?1:0});}
  const now=performance.now();
  for(const [id,o] of Object.entries(playOthers)){
    if(now-o.seen>6000){playRemovePeer(id,true);continue;}
    const k=Math.min(1,dt*10),moving=Math.hypot(o.tx-o.x,o.tz-o.z)>.02;o.x+=(o.tx-o.x)*k;o.z+=(o.tz-o.z)*k;o.h+=(o.th-o.h)*k;if(moving)o.bob+=dt*10;
    o.av.position.set(o.x,o.h+(moving?Math.abs(Math.sin(o.bob))*.06:0),o.z);o.av.rotation.y=o.yaw;o.av.scale.setScalar(o.big?2.1:1);avatarGb(o.av,o.gb);
    if(o.av.userData.nTag)o.av.userData.nTag.rotation.y=P.yaw-o.yaw;
  }
  gfxRender(playScene,camera);
}

// ═══ 👥 FRIENDS ═══
// Send friend invites by name; they accept or decline. See which friends are online and what they're playing,
// jump into their game, or WATCH it (a spectator camera that follows the players).
const FRND={list:[],incoming:[],outgoing:[],seenInvites:null,open:false,adding:false,addMsg:'',req:null,answered:[],said:''};
let frWatching=false;
const frNames=()=>FRND.list.map(f=>f.name.toLowerCase());
const frIsFriend=n=>frNames().includes(String(n||'').toLowerCase());
function frFetch(extra){
  if(!LAN_MODE)return Promise.resolve(null);
  const me=tsGetName();if(!me||me==='Guard')return Promise.resolve(null);
  return fetch('/lan-friends?name='+encodeURIComponent(me)+(extra||''),{cache:'no-store'}).then(r=>r.json()).then(j=>{
    FRND.list=j.friends||[];FRND.incoming=j.incoming||[];FRND.outgoing=j.outgoing||[];
    // a friend request is waiting: pop it up, whatever they're doing
    FRND.seenInvites=FRND.incoming.slice();
    FRND.answered=FRND.answered.filter(x=>FRND.incoming.includes(x)); // so they can ask again later
    frReqShow();
    frBadge();if(FRND.open)frDraw();
    return j;
  }).catch(()=>null);
}
setInterval(()=>{if(!document.hidden)frFetch();},8000);setTimeout(()=>frFetch(),2500);
function frBadge(){const b=document.getElementById('tsFriendsBtn');if(b)b.textContent='👥 FRIENDS'+(FRND.incoming.length?` (📨 ${FRND.incoming.length})`:'')+(FRND.list.length?` · ${FRND.list.filter(f=>f.status!=='offline').length}/${FRND.list.length} online`:'');}
function frPanel(){
  let p=document.getElementById('fr-panel');
  if(!p){p=document.createElement('div');p.id='fr-panel';
    p.style.cssText='position:fixed;inset:0;z-index:3500;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.75);font-family:"Courier New",monospace';
    p.innerHTML='<div style="width:min(520px,94vw);max-height:88vh;overflow:auto;background:#140a1e;border:3px solid #7a4dff;border-radius:16px;padding:16px;color:#eee"><div id="fr-body"></div></div>';
    p.addEventListener('mousedown',e=>{if(e.target===p)frClose();});document.body.appendChild(p);}
  return p;
}
// 🔊 the talking voice for friends (Y on a controller says it again)
function frSay(t){FRND.said=t;try{if(window.speechSynthesis){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(String(t).replace(/\p{Extended_Pictographic}/gu,''));u.rate=1;u.pitch=1.1;speechSynthesis.speak(u);}}catch(e){}}
// The menu always opens (a little message behind the title screen looked like "nothing happened"):
// no name yet → it asks for your name right here; no server → it says so.
function frOpen(){
  FRND.open=true;FRND.adding=false;FRND.spoke=false;frPanel().style.display='flex';frDraw();
  if(!LAN_MODE){frSay('Friends need the server. Play on the main computer server.');return;}
  if(tsGetName()==='Guard'){frSay('What is your name? Type it, then press OK.');return;}
  frFetch().then(()=>frSayList());}
function frSetName(){
  const i=document.getElementById('fr-name'),n=(i&&i.value||'').trim().slice(0,16);if(!n){frSay('Type your name first!');return;}
  const ni=document.getElementById('tsNameInput');ni.value=n;ni.dispatchEvent(new Event('input'));
  frOpen();}
function frClose(){FRND.open=false;FRND.adding=false;frPanel().style.display='none';}
function frSayList(){if(!FRND.open||FRND.adding||FRND.spoke)return;FRND.spoke=true;
  frSay(FRND.list.length?(FRND.list.length===1?'You have 1 friend: ':`You have ${FRND.list.length} friends: `)+FRND.list.map(f=>f.name).join(', '):'Make friends, or you are alone forever! Press the plus to add friends.');}
function frAddOpen(){FRND.adding=true;frDraw();const i=document.getElementById('fr-in');if(i)i.focus();frSay('Make new friends to play together! Type their name.');}
function frAddBack(){FRND.adding=false;frDraw();}
const frEsc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function frDraw(){
  const b=document.getElementById('fr-body');if(!b)return;
  const old=document.getElementById('fr-in')||document.getElementById('fr-name'),typed=old?old.value:'',hadFocus=old&&document.activeElement===old; // keep what they typed when the list refreshes
  const btn=(t,on,col,cls)=>`<button ${cls?`class="${cls}" `:''}onclick="${on}" style="padding:5px 10px;border-radius:8px;border:2px solid ${col||'#7a4dff'};background:#1e1030;color:#fff;font:bold 12px 'Courier New',monospace;cursor:pointer">${t}</button>`;
  const st={offline:'⚪ offline',online:'🟢 online',hosting:'🟢 made a server',playing:'🔴 playing','in a lobby':'🟢 in a lobby'};
  if(!LAN_MODE||tsGetName()==='Guard'){ // can't show friends yet: say why, right in the menu
    const noLan=!LAN_MODE;
    b.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center">${btn('✖','frClose()','#555','fr-back')}<b style="font-size:1.2rem;color:#c9a6ff">👥 FRIENDS</b><span style="width:30px"></span></div>`+
      (noLan?`<div style="text-align:center;padding:24px 8px;font-size:1.05rem;line-height:1.6">📡 Friends need the server.<div style="font-size:.8rem;opacity:.75;margin-top:8px">Open the game from the main computer's server.</div></div>`
      :`<div style="margin:18px 0 6px;font-size:1.1rem;text-align:center">What's your name?</div>
        <div style="display:flex;gap:6px"><input id="fr-name" maxlength="16" placeholder="Your name..." autocomplete="off" style="flex:1;padding:9px;border-radius:8px;border:2px solid #7a4dff;background:#0a0512;color:#fff;font:bold 1rem 'Courier New',monospace">${btn('✔ OK','frSetName()','#33cc66')}</div>`);
    const ni=document.getElementById('fr-name');
    if(ni){ni.value=typed&&old&&old.id==='fr-name'?typed:'';ni.focus();ni.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter')frSetName();if(e.key==='Escape')frClose();});}
    return;
  }
  if(FRND.adding){ // ➕ ADD FRIEND: type their name
    b.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center">${btn('◀ BACK','frAddBack()','#555','fr-back')}<b style="font-size:1.2rem;color:#c9a6ff">➕ ADD FRIENDS</b><span style="width:60px"></span></div>
      <div style="margin:12px 0 2px;font-size:.9rem;color:#9f9">🎮 Make new friends to play together!</div>
      <div style="margin:10px 0 6px;font-size:1.05rem">Type their name:</div>
      <div style="display:flex;gap:6px"><input id="fr-in" maxlength="16" placeholder="Name..." autocomplete="off" style="flex:1;padding:9px;border-radius:8px;border:2px solid #7a4dff;background:#0a0512;color:#fff;font:bold 1rem 'Courier New',monospace">${btn('📨 SEND','frInvite()','#33cc66')}</div>
      <div id="fr-msg" style="min-height:1.4em;font-size:.95rem;color:#ffcc66;margin-top:8px">${FRND.addMsg||''}</div>
      ${FRND.outgoing.length?`<div style="margin-top:10px;font-size:.8rem;opacity:.75">⏳ Waiting for: ${FRND.outgoing.map(frEsc).join(', ')}</div>`:''}`;
    const inp=document.getElementById('fr-in');inp.value=old&&old.id==='fr-in'?typed:'';if(hadFocus||!old)inp.focus();
    inp.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter')frInvite();if(e.key==='Escape')frAddBack();});
    return;
  }
  // 👥 the list of your friends, with the ➕ in the top right corner
  b.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">${btn('✖','frClose()','#555','fr-back')}<b style="font-size:1.2rem;color:#c9a6ff;flex:1;text-align:center">👥 FRIENDS</b>${btn('➕ ADD FRIENDS','frAddOpen()','#33cc66')}</div>
    ${FRND.incoming.length?`<div style="margin-top:12px;color:#ffcc33">📨 Friend requests:</div>`+FRND.incoming.map(n=>`<div style="display:flex;gap:6px;align-items:center;margin:4px 0"><span style="flex:1">${frEsc(n)}</span>${btn('✔ ACCEPT',`frAnswer('accept','${frEsc(n)}')`,'#33cc66')}${btn('✖ DENY',`frAnswer('decline','${frEsc(n)}')`,'#cc3355')}</div>`).join(''):''}
    <div style="margin-top:14px">
    ${FRND.list.length?FRND.list.map(f=>`<div style="display:flex;gap:6px;align-items:center;margin:5px 0;padding:8px;border-radius:8px;background:#1e1030">
      <span style="flex:1;font-size:1.05rem">${frEsc(f.name)}<br><span style="font-size:.72rem;opacity:.85">${st[f.status]||f.status}${f.hostName&&f.hostName.toLowerCase()!==f.name.toLowerCase()?' in '+frEsc(f.hostName)+"'s game":''}</span></span>
      ${f.host?btn('▶ JOIN',`frJoin('${frEsc(f.host)}',false)`,'#33cc66')+btn('👀 WATCH',`frJoin('${frEsc(f.host)}',true,'${frEsc(f.hostName||f.name)}')`,'#44ccff'):''}${btn('✖',`frAnswer('remove','${frEsc(f.name)}')`,'#555')}</div>`).join('')
      :'<div style="text-align:center;padding:26px 8px;font-size:1.15rem;line-height:1.6">😢 Make friends,<br>or you\'re alone forever!<div style="font-size:.85rem;opacity:.75;margin-top:8px">Press ➕ ADD FRIENDS</div></div>'}
    </div>
    ${FRND.outgoing.length?`<div style="margin-top:10px;font-size:.78rem;opacity:.75">⏳ Waiting for: ${FRND.outgoing.map(frEsc).join(', ')}</div>`:''}`;
}
function frInvite(){
  const inp=document.getElementById('fr-in'),n=(inp&&inp.value||'').trim();if(!n)return;
  if(n.toLowerCase()===tsGetName().toLowerCase()){FRND.addMsg="That's you! Type a friend's name.";frDraw();frSay(FRND.addMsg);return;}
  inp.value='';
  frFetch('&invite='+encodeURIComponent(n)).then(j=>{if(!j)return;
    FRND.addMsg=j.msg==='friends'?`🎉 You and ${n} are friends now!`:j.msg==='already'?`You are already friends with ${n}!`:`📨 Sent to ${n}! They can say yes or no.`;
    frDraw();frSay(FRND.addMsg);});
}
function frAnswer(what,n){frFetch('&'+what+'='+encodeURIComponent(n)).then(()=>{if(what==='accept'){toast(`🎉 You and ${n} are friends now!`,3000);frSay(`You and ${n} are friends now!`);}else if(what==='decline')frSay('Okay. You are not friends.');});}

// 🔒 Joining: you can only join your friends' servers. The owner (KEEVE) can join any server.
const frCanJoin=name=>isOwnerName(tsGetName())||frIsFriend(name);

// 📨 A friend request pops up wherever you are (menus or the middle of a night): ACCEPT or DENY.
// Controller: A = accept, B = deny, Y = say it again.
function frReqEl(){
  let p=document.getElementById('fr-req');
  if(!p){p=document.createElement('div');p.id='fr-req';
    p.style.cssText='position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:4000;display:none;width:min(440px,92vw);background:#140a1e;border:3px solid #ffcc33;border-radius:16px;padding:16px;color:#fff;text-align:center;font-family:"Courier New",monospace;box-shadow:0 0 30px #ffcc3388';
    document.body.appendChild(p);}
  return p;
}
const frReqShowing=()=>!!FRND.req&&gpVisible(document.getElementById('fr-req'));
function frReqShow(){
  if(FRND.req&&FRND.incoming.includes(FRND.req))return; // already showing one
  const n=FRND.incoming.find(x=>!(FRND.answered||[]).includes(x));
  const p=frReqEl();
  if(!n){FRND.req=null;p.style.display='none';return;}
  FRND.req=n;const me=tsGetName();
  p.innerHTML=`<div style="font-size:2rem">📨</div><div style="font-size:1.15rem;margin:6px 0 14px"><b style="color:#ffcc33">${frEsc(n)}</b> sent <b style="color:#c9a6ff">${frEsc(me)}</b> a friend request!</div>
    <div style="display:flex;gap:10px;justify-content:center">
    <button onclick="frReqAnswer('accept')" style="padding:10px 18px;border-radius:10px;border:3px solid #33cc66;background:#103018;color:#fff;font:bold 1rem 'Courier New',monospace;cursor:pointer">✔ ACCEPT</button>
    <button onclick="frReqAnswer('decline')" style="padding:10px 18px;border-radius:10px;border:3px solid #cc3355;background:#301018;color:#fff;font:bold 1rem 'Courier New',monospace;cursor:pointer">✖ DENY</button></div>
    ${gpIndex!==null?'<div style="font-size:.75rem;opacity:.7;margin-top:8px">🎮 A = accept · B = deny · Y = say it again</div>':''}`;
  p.style.display='block';
  FRND.reqLocked=!!document.pointerLockElement;unlockMouse(); // free the mouse so they can click
  beep(880,.08,'triangle',.15);setTimeout(()=>beep(1175,.1,'triangle',.15),100);
  frSay(`${n} sent ${me} a friend request! Accept or deny?`);
}
function frReqAnswer(what){
  const n=FRND.req;if(!n)return;
  (FRND.answered=FRND.answered||[]).push(n);
  FRND.req=null;frReqEl().style.display='none';
  if(FRND.reqLocked&&S.running&&!S.dead){FRND.reqLocked=false;lockMouse();} // back to the night
  frAnswer(what,n);
  setTimeout(frReqShow,400); // another one waiting?
}
// join a friend's game, or watch it
function frJoin(code,watch,hostName){
  frClose();
  if(!watch){if(GAME_MODE==='gameshow')gsSetWatch(false);MY_NAME=tsGetName();tsLanJoin(code);return;}
  if(GAME_MODE==='gameshow'){gsSetWatch(true);MY_NAME=tsGetName();tsLanJoin(code);return;} // in a game show, watchers sit in the audience
  frWatchStart(code,hostName||'your friend');
}
// 👀 watching a friend's game from a spectator camera
function frWatchStart(code,name){
  if(typeof THREE==='undefined')return;
  if(!renderer)initWorld();
  specStart(code,name);if(!spec)return;
  frWatching=true;spec.full=true;spec.cam.aspect=innerWidth/innerHeight;spec.cam.updateProjectionMatrix();
  document.getElementById('title-screen').style.display='none';
  const g=document.getElementById('game');g.style.display='block';g.classList.add('in-lobby');
  if(fpArm)fpArm.visible=false;unlockMouse();
  let h=document.getElementById('fr-watch-hud');
  if(!h){h=document.createElement('div');h.id='fr-watch-hud';h.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:902;padding:6px 14px;border-radius:12px;border:2px solid #44ccff;background:rgba(5,20,40,.8);color:#dff6ff;font:bold 12px "Courier New",monospace;display:flex;gap:10px;align-items:center';document.body.appendChild(h);}
  h.innerHTML=`<span id="fr-watch-txt">👀 WATCHING ${frEsc(String(name).toUpperCase())}'S GAME</span> · ◀ ▶ switch player <button onclick="frWatchStop()" style="font:inherit;padding:3px 10px;border-radius:7px;border:1px solid #44ccff;background:#0a2a44;color:#fff;cursor:pointer">🚪 LEAVE</button>`;
  h.style.display='flex';
}
function frWatchStop(){
  frWatching=false;specStop();
  const h=document.getElementById('fr-watch-hud');if(h)h.style.display='none';
  const g=document.getElementById('game');g.classList.remove('in-lobby');g.style.display='none';
  document.getElementById('title-screen').style.display='flex';document.getElementById('tsMain').style.display='';
}
function frWatchKey(e){
  if(e.repeat)return;
  if(e.code==='Escape'||e.code==='Backspace')frWatchStop();
  else if(e.code==='ArrowLeft'||e.code==='KeyQ'||e.code==='KeyA')specSwitch(-1);
  else if(e.code==='ArrowRight'||e.code==='KeyE'||e.code==='KeyD')specSwitch(1);
}
function frWatchTick(dt){
  if(!spec){frWatchStop();return;}
  specUpdate(dt);
  const t=document.getElementById('fr-watch-txt');
  if(t){const g=spec.guards[spec.follow];t.textContent=spec.live?`👀 ${spec.hostName.toUpperCase()}'S NIGHT ${spec.night} · ${spec.hour===12?12:spec.hour} AM${g?' · following '+String(g.name).toUpperCase():''}`:spec.status;}
  renderer.render(scene,spec.live?spec.cam:camera);
}
setTimeout(function frSetup(){
  const main=document.getElementById('tsMain');if(!main)return;
  const b=document.createElement('button');b.id='tsFriendsBtn';b.className='ts-btn';b.style.cssText='background:linear-gradient(135deg,#2a1050,#120828);border-color:#7a4dff;color:#c9a6ff';
  b.onclick=frOpen;b.textContent='👥 FRIENDS';
  const shop=[...main.children].find(x=>/COSTUME SHOP/.test(x.textContent));main.insertBefore(b,shop||null);
  frBadge();
},0);

// ═══ 🎮 THE KEEVY BOY (owner only) ═══
// A little handheld game console only the owner gets (press 4, or the 🎮 button). On it the owner can do anything:
// a menu of owner powers, a TYPE ANYTHING box that understands plain words ("freeze them", "make me giant",
// "bring keevy here", "skip to 6 am"...), and a game of Snake.
const GB={open:false,screen:'menu',sel:0,snake:null,typing:false,party:false};
// who gets a Keevy Boy: the owner, and the content creators Jay and Caden
const gbAllowed=n=>isOwnerName(n)||['JAY','CADEN','KADEN'].includes(String(n||'').trim().toUpperCase());
// who can go to the Play Space: the owner, Jay and Caden
const playAllowed=n=>isOwnerName(n)||['JAY','CADEN','KADEN'].includes(String(n||'').trim().toUpperCase());
// 🎮 everyone else can see you holding your Keevy Boy while you use it
let _gbPropGeo=null;
function gbProp(){
  const g=new THREE.Group();
  mesh(G.box(.15,.22,.035),new THREE.MeshStandardMaterial({color:0xcfcac2,roughness:.45}),0,0,0,g);
  const scr=mesh(new THREE.PlaneGeometry(.1,.08),new THREE.MeshStandardMaterial({color:0x9bbc0f,emissive:0x9bbc0f,emissiveIntensity:1.4}),0,.04,-.019,g);scr.rotation.y=Math.PI;
  mesh(G.box(.035,.012,.01),new THREE.MeshStandardMaterial({color:0x222222}),-.035,-.055,-.019,g);mesh(G.box(.012,.035,.01),new THREE.MeshStandardMaterial({color:0x222222}),-.035,-.055,-.019,g);
  [[.03,-.05],[.05,-.035]].forEach(([x,y])=>mesh(G.sph(.012,8),new THREE.MeshStandardMaterial({color:0x9a2257}),x,y,-.02,g));
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xb8ff4a,transparent:true,opacity:.35,depthWrite:false,blending:THREE.AdditiveBlending}));glow.scale.set(.35,.35,1);glow.position.z=-.03;g.add(glow);
  g.position.set(0,1.12,-.3);g.rotation.x=-.55; // held in both hands, screen tipped up toward their face
  g.userData.noShadow=true;
  return g;
}
function avatarGb(av,on){
  if(!av)return;
  if(on&&!av.userData.gbProp){av.userData.gbProp=gbProp();av.add(av.userData.gbProp);}
  if(av.userData.gbProp)av.userData.gbProp.visible=!!on;
}
const isMeOwner=()=>gbAllowed(tsGetName())||(S.running&&gbAllowed(MY_NAME));
const GB_MENU=[
  ['🔍 CREATURE HUNT','hunt'],['📖 CREATURE BOOK','book'],['✏️ TYPE ANYTHING','type'],['🐍 PLAY SNAKE','snake'],['⏩ SKIP TO 6 AM','win'],['⚡ FULL POWER','power'],
  ['🧊 FREEZE THEM (30s)','freeze'],['🎭 SEND THEM TO STAGE','stage'],['🔑 GET ALL 6 KEYS','keys'],['❤️ FULL HEALTH','heal'],
  ['🚀 SUPER SPEED','speed'],['👻 GO INVISIBLE','invis'],['🦖 GIANT / NORMAL','giant'],['🌈 PARTY MODE','party'],
  ['💰 +1000 FAZ-TOKENS','tokens'],['📢 MESSAGE EVERYONE','say'],['🏠 GO TO THE OFFICE','office']
];
// in the Play Space the Keevy Boy shows party powers instead
const GB_PLAY_MENU=[
  ['🔍 CREATURE HUNT','hunt'],['📖 CREATURE BOOK','book'],['🎈 SPAWN BALLOONS','balloons'],['🍕 SPAWN A PIZZA','pizza'],['🎉 CONFETTI!','confetti'],['🎆 FIREWORKS!','fireworks'],
  ['💡 CHANGE THE LIGHTS','lights'],['🕊️ FLY ON / OFF','pfly'],['🦖 GIANT / NORMAL','giant'],['🚀 SUPER SPEED','speed'],
  ['🌈 PARTY MODE','party'],['✏️ TYPE ANYTHING','type'],['🐍 PLAY SNAKE','snake'],['📢 MESSAGE EVERYONE','say'],['🧹 CLEAN UP','clean'],['💰 +1000 FAZ-TOKENS','tokens']
];
const gbMenu=()=>playActive?GB_PLAY_MENU:GB_MENU;
// actions that change the shared night are done by the host (the owner might be a guard on someone else's server)
const GB_WORLD=['win','power','freeze','stage','keys','bring','lights'];
function gbDo(cmd,arg,fromRemote){
  const inGame=S.running&&!S.dead;
  if(GB_WORLD.includes(cmd)&&!fromRemote){
    if(!inGame){gbMsg('Start a night first!');return;}
    if(coopClient()){coopToHost({type:'OWNER_CMD',cmd,arg});gbMsg('Sent to the host! ✔');return;}
  }
  const say=t=>{if(!fromRemote)gbMsg(t);};
  if(playActive){ // 🎪 Play Space powers
    if(['balloons','pizza','confetti','fireworks'].includes(cmd)){playSpawn(cmd,null,null,true);say({balloons:'Balloons! 🎈',pizza:'Pizza time! 🍕',confetti:'CONFETTI! 🎉',fireworks:'BOOM! 🎆'}[cmd]);beep(988,.05,'square',.1);return;}
    if(cmd==='lights'){playLightsNext(true);say('New lights 💡');return;}
    if(cmd==='pfly'||cmd==='fly'){playFly=!playFly;playVy=0;say(playFly?'Flying! SPACE up, SHIFT down 🕊️':'Landed');return;}
    if(cmd==='clean'){playClean(true);say('All clean 🧹');return;}
    if(cmd==='say'&&arg){const m=`📢 ${MY_NAME||tsGetName()}: ${String(arg).slice(0,80)}`;toast(m,4000);if(playNet)playNet.roomSend('play',{ev:'say',x:0,z:0,m:String(arg).slice(0,80),n:MY_NAME||tsGetName()});say('Message sent 📢');return;}
    if(GB_WORLD.includes(cmd)||cmd==='invis'||cmd==='office'||cmd==='heal'){say('That\'s for the pizzeria at night!');return;}
  }
  switch(cmd){
    case'win':win();say('6 AM! You win! 🎉');break;
    case'power':if(S.powerOut){say('The power is already out...');break;}S.power=100;updatePowerUI();say('Power: 100% ⚡');break;
    case'freeze':S.frozenUntil=performance.now()+30000;if(MODE==='host')coopToastAll('🧊 The owner froze every animatronic for 30 seconds!');else toast('🧊 Every animatronic is frozen for 30 seconds!',3000);say('Frozen for 30s 🧊');break;
    case'stage':for(const [id,ch] of Object.entries(chars)){if(ch.special||ch.playerControlled)continue;const sp=spotOf(id,'1A');ch.x=sp[0];ch.z=sp[1];ch.path=[];ch.mode='idle';ch.idx=0;ch.timer=0;}
      if(INF&&INF.burst){INF.x=25;INF.z=6;INF.path=[];}say('Everyone is back on stage 🎭');if(MODE==='host')coopToastAll('🎭 The owner sent all the animatronics back to the stage!');break;
    case'keys':{let n=0;for(const it of keyItems)if(!it.got){it.got=true;scene.remove(it.mesh);keysFound++;n++;}keyHud();
      if(MODE==='host')coopToastAll('🔑 The owner found ALL 6 KEYS! Get to the gate and ESCAPE!');say(n?'All 6 keys! 🔑':'You already have them!');break;}
    case'bring':{const id=arg,ch=chars[id];if(!ch){say('Who?');break;}
      const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw);let x=P.x+fx*3,z=P.z+fz*3;if(!free(x,z)){x=P.x;z=P.z+1.5;}
      ch.x=x;ch.z=z;ch.path=[];ch.mode='idle';ch.model.visible=true;ch.goalHead=ch.heading=Math.atan2(P.x-x,P.z-z);say(`${CHARS[id].name} is here! 👋`);break;}
    case'heal':playerHP=Math.max(playerHP,PLAYER_MAX_HP);updatePlayerHPUI();if(BT)BT.hp=BT_HP;if(CR)CR.hp=100;say('Full health ❤️');break;
    case'speed':P.speedMult=(P.speedMult||1)>1?1:2.2;say(P.speedMult>1?'SUPER SPEED ON 🚀':'Normal speed');break;
    case'slow':P.speedMult=.5;say('Slooow mode 🐢');break;
    case'invis':if(inGame){toggleInvisible();say(S.invis?'You\'re invisible 👻':'You\'re visible again');}else say('Start a night first!');break;
    case'giant':S.ownSize=S.ownSize==='giant'?null:'giant';say(S.ownSize?'You\'re a GIANT 🦖':'Normal size');break;
    case'tiny':S.ownSize=S.ownSize==='tiny'?null:'tiny';say(S.ownSize?'You\'re tiny 🐜':'Normal size');break;
    case'party':GB.party=!GB.party;document.body.classList.toggle('gb-party',GB.party);
      if(GB.party)[523,659,784,1047,784,659].forEach((f,i)=>setTimeout(()=>beep(f,.1,'square',.12),i*110));say(GB.party?'PARTY MODE! 🌈':'Party\'s over');break;
    case'tokens':shopGiveTokens(1000);say('+1000 Faz-Tokens 💰');break;
    case'fly':if(inGame){toggleMount();say(S.mounted?'Riding Big Blue! 🐦':'Got off Big Blue');}else say('Start a night first!');break;
    case'office':if(inGame&&!BT&&!SOUL&&!CR){P.x=25;P.z=35;say('Teleported to the office 🏠');}else say('Can\'t teleport here!');break;
    case'stagego':if(inGame&&!BT&&!SOUL&&!CR){P.x=25;P.z=7;say('Teleported to the stage 🎭');}else say('Can\'t teleport here!');break;
    case'night':if(MODE==='solo'||!mpPeer){startGame(Math.max(1,Math.min(5,arg||1)));say('Night '+arg+'! 🌙');}else say('Only works when playing solo');break;
    case'mode':GAME_MODE=arg;try{localStorage.setItem('keevys_mode',arg);}catch(e){}modeTitleUI();say(`${MODE_INFO[arg].icon} ${MODE_INFO[arg].name} next time!`);break;
    case'say':if(!arg){say('Type the message, then press ENTER');break;}
      const msg=`📢 ${MY_NAME||tsGetName()}: ${String(arg).slice(0,80)}`;
      if(MODE==='host')coopToastAll(msg);else if(coopClient())coopToHost({type:'OWNER_CMD',cmd:'say',arg});else toast(msg,4000);
      say('Message sent 📢');break;
  }
  beep(988,.05,'square',.1);
}
// "do anything": turn plain words into one of the owner powers
function gbUnderstand(txt){
  const t=String(txt||'').toLowerCase().trim();if(!t)return null;
  const has=(...w)=>w.some(x=>t.includes(x));
  for(const id of Object.keys(chars)){const nm=(CHARS[id]||{}).name||id;if((has(nm.toLowerCase(),id))&&has('bring','come','here','spawn','summon','call'))return ['bring',id];}
  if(has('say ','tell ','message','announce'))return ['say',txt.replace(/^\s*(say|tell everyone|tell|message|announce)\s*/i,'')];
  if(has('6 am','6am','six','win','skip','end the night'))return ['win'];
  if(has('power','battery','electric'))return ['power'];
  if(has('freeze','stop them','frozen','ice','pause'))return ['freeze'];
  if(has('stage','go back','send them','go away','reset'))return has('me','teleport')&&!has('them')?['stagego']:['stage'];
  if(has('key'))return ['keys'];
  if(has('heal','health','hp','life','hurt'))return ['heal'];
  if(has('slow','turtle'))return ['slow'];
  if(has('fast','speed','zoom','run'))return ['speed'];
  if(has('invis','hide','disappear','ghost'))return ['invis'];
  if(has('giant','big','huge','tall'))return ['giant'];
  if(has('tiny','small','little','shrink'))return ['tiny'];
  if(playActive){ // Play Space words
    if(has('balloon'))return ['balloons'];if(has('pizza','food'))return ['pizza'];if(has('confetti'))return ['confetti'];
    if(has('firework','boom','explo'))return ['fireworks'];if(has('light','color','colour'))return ['lights'];if(has('clean','clear'))return ['clean'];
  }
  if(has('party','disco','rainbow','dance'))return ['party'];
  if(has('money','token','coin','rich','cash'))return ['tokens'];
  if(has('fly','big blue','bird'))return ['fly'];
  if(has('office','home','teleport'))return ['office'];
  if(has('snake','game','play'))return ['snake'];
  const n=t.match(/night\s*(\d)/);if(n)return ['night',+n[1]];
  for(const [k,i] of Object.entries(MODE_INFO))if(t.includes(k)||t.includes(i.name.toLowerCase().replace(' mode','')))return ['mode',k];
  return null;
}
// the console itself
function gbBuild(){
  if(document.getElementById('gb'))return;
  const css=document.createElement('style');
  css.textContent=`#gb{position:fixed;right:24px;top:50%;transform:translateY(-50%) scale(.9);z-index:4000;width:270px;padding:18px 18px 22px;border-radius:14px 14px 46px 14px;display:none;
  background:linear-gradient(160deg,#d8d4cc,#b9b4aa);box-shadow:inset -4px -6px 0 rgba(0,0,0,.18),inset 3px 3px 0 rgba(255,255,255,.5),0 18px 40px rgba(0,0,0,.6);font-family:'Courier New',monospace;user-select:none}
#gb .bez{background:#55576a;border-radius:8px 8px 26px 8px;padding:12px 14px 10px}
#gb .led{display:inline-block;width:7px;height:7px;border-radius:50%;background:#f33;box-shadow:0 0 6px #f33;margin-right:6px;vertical-align:middle}
#gb .tiny{color:#c8c8d8;font-size:9px;letter-spacing:1px}
#gb .lcd{margin-top:6px;height:200px;background:#9bbc0f;border-radius:3px;box-shadow:inset 0 0 0 2px #8bac0f;color:#0f380f;font-size:12px;font-weight:bold;overflow:hidden;position:relative;padding:6px 6px}
#gb .lcd .it{padding:1px 4px;white-space:nowrap;overflow:hidden}
#gb .lcd .it.on{background:#0f380f;color:#9bbc0f}
#gb .lcd input{width:100%;background:#8bac0f;border:2px solid #0f380f;color:#0f380f;font:bold 12px 'Courier New',monospace;padding:4px;outline:none}
#gb .logo{margin:10px 0 0 6px;color:#3b3d8f;font:italic 900 15px Arial;letter-spacing:1px}
#gb .ctl{display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding:0 4px}
#gb .pad{position:relative;width:78px;height:78px}
#gb .pad b{position:absolute;background:#2b2b2e;cursor:pointer}
#gb .pad .h{left:0;top:26px;width:78px;height:26px;border-radius:4px}#gb .pad .v{left:26px;top:0;width:26px;height:78px;border-radius:4px}
#gb .ab{display:flex;gap:10px;transform:rotate(-25deg)}
#gb .ab button{width:38px;height:38px;border-radius:50%;border:none;background:#9a2257;color:#e9c;font:bold 13px Arial;box-shadow:0 3px 0 #5a1233;cursor:pointer}
#gb .ss{display:flex;gap:16px;justify-content:center;margin-top:14px}
#gb .ss button{width:46px;height:10px;border-radius:6px;border:none;background:#6d6d75;transform:rotate(-25deg);cursor:pointer}
#gb .msg{position:absolute;left:4px;right:4px;bottom:4px;background:#0f380f;color:#9bbc0f;padding:2px 4px;font-size:11px;display:none}
#gb{transition:transform .25s}
#gb.gb-big{transform:translateY(-50%) scale(1.45);right:110px}
#gb-btn{position:fixed;right:12px;top:calc(50% + 120px);z-index:3999;width:52px;height:52px;border-radius:12px;border:2px solid #ffcc33;background:rgba(40,30,0,.75);font-size:26px;cursor:pointer;display:none;box-shadow:0 0 12px rgba(255,200,50,.4)}
body.gb-party #view canvas{animation:gbParty 1.6s linear infinite}
@keyframes gbParty{from{filter:hue-rotate(0deg) saturate(1.6)}to{filter:hue-rotate(360deg) saturate(1.6)}}`;
  document.head.appendChild(css);
  const g=document.createElement('div');g.id='gb';
  g.innerHTML=`<div class="bez"><div class="tiny"><span class="led"></span>BATTERY · OWNER, JAY & CADEN</div><div class="lcd" id="gb-lcd"></div></div>
    <div class="logo">Keevy BOY</div>
    <div class="ctl"><div class="pad"><b class="h"></b><b class="v"></b>
      <b data-k="up" style="left:26px;top:0;width:26px;height:26px;background:transparent"></b><b data-k="down" style="left:26px;top:52px;width:26px;height:26px;background:transparent"></b>
      <b data-k="left" style="left:0;top:26px;width:26px;height:26px;background:transparent"></b><b data-k="right" style="left:52px;top:26px;width:26px;height:26px;background:transparent"></b></div>
      <div class="ab"><button data-k="b">B</button><button data-k="a">A</button></div></div>
    <div class="ss"><button data-k="select" title="SELECT"></button><button data-k="start" title="START"></button></div>`;
  document.body.appendChild(g);
  g.querySelectorAll('[data-k]').forEach(el=>{
    el.addEventListener('mousedown',e=>{e.preventDefault();e.stopPropagation();
      if(GB.screen==='hunt'&&['up','down','left','right'].includes(el.dataset.k)){GB.hk[el.dataset.k]=true;return;} // hold the D-pad to walk/turn
      gbKey(el.dataset.k);});
    ['mouseup','mouseleave'].forEach(ev=>el.addEventListener(ev,()=>{if(GB.hk)GB.hk[el.dataset.k]=false;}));
  });
  ['mousedown','pointerdown','click','touchstart'].forEach(ev=>g.addEventListener(ev,e=>e.stopPropagation()));
  const b=document.createElement('button');b.id='gb-btn';b.textContent='🎮';b.title='Keevy Boy (press 4)';b.onclick=e=>{e.stopPropagation();gbToggle();};
  ['mousedown','pointerdown'].forEach(ev=>b.addEventListener(ev,e=>e.stopPropagation()));
  document.body.appendChild(b);
}
function gbToggle(force){
  if(!isMeOwner()){GB.open=false;return;}
  gbBuild();GB.open=force!=null?force:!GB.open;
  document.getElementById('gb').style.display=GB.open?'block':'none';
  if(GB.open){unlockMouse();for(const k in keys)keys[k]=false;GB.screen='menu';GB.sel=0;gbDraw();[784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.07,'square',.1),i*80));}
  else{GB.snake=null;huntStop();if(CB.bossFight){CB.bossFight=false;if(HUNT.boss)huntBossRemove();}if(CB.b&&!CB.b.over&&CB.net)CB.net.roomSend('cb'+CB.code,{quit:1});cbNetStop();CB.b=null;const l=document.getElementById('gb-lcd');if(l)l.style.padding='';if((S.running&&!S.camUp)||playActive)lockMouse();}
}
function gbMsg(t){const lcd=document.getElementById('gb-lcd');if(!lcd)return;let m=lcd.querySelector('.msg');if(!m){m=document.createElement('div');m.className='msg';lcd.appendChild(m);}
  m.textContent=t;m.style.display='block';clearTimeout(gbMsg.t);gbMsg.t=setTimeout(()=>{m.style.display='none';},2200);}
function gbDraw(){
  const lcd=document.getElementById('gb-lcd');if(!lcd)return;
  if(GB.screen==='menu'){
    const MENU=gbMenu();if(GB.sel>=MENU.length)GB.sel=0;
    const top=Math.max(0,Math.min(GB.sel-5,MENU.length-11));
    lcd.innerHTML=`<div style="text-align:center;margin-bottom:3px">${playActive?'— PLAY SPACE —':'— OWNER POWERS —'}</div>`+MENU.slice(top,top+11).map(([t],i)=>`<div class="it${top+i===GB.sel?' on':''}">${top+i===GB.sel?'▶':' '} ${t}</div>`).join('');
  } else if(GB.screen==='type'||GB.screen==='say'){
    lcd.innerHTML=`<div style="margin-bottom:6px">${GB.screen==='say'?'📢 MESSAGE EVERYONE:':'✏️ TYPE ANYTHING!'}</div><input id="gb-in" maxlength="80" autocomplete="off" placeholder="${GB.screen==='say'?'Hi everyone!':'freeze them / make me giant'}">
      <div style="margin-top:8px;font-size:10px;line-height:1.4">${GB.screen==='say'?'ENTER = send · ESC = back':'Try: "freeze them", "skip to 6 am", "bring keevy here", "make me giant", "super speed", "party", "give me money", "night 5", "battle mode"...<br>ENTER = do it · ESC = back'}</div>`;
    const inp=document.getElementById('gb-in');inp.focus();
    inp.addEventListener('keydown',e=>{e.stopPropagation();
      if(e.key==='Enter'){const v=inp.value;inp.value='';
        if(GB.screen==='say'){gbDo('say',v);return;}
        const c=gbUnderstand(v);if(!c){gbMsg('🤔 Hmm... try other words!');beep(200,.15,'square',.1);return;}
        if(c[0]==='snake'){gbSnake();return;}
        gbDo(c[0],c[1]);}
      else if(e.key==='Escape'){GB.screen='menu';gbDraw();}});
  }
}
function gbKey(k){
  if(!GB.open)return;
  beep(660,.025,'square',.06);
  if(GB.screen==='snake'){gbSnakeKey(k);return;}
  if(GB.screen==='hunt'){if(k==='b'){huntStop();GB.screen='menu';const l=document.getElementById('gb-lcd');l.innerHTML='';gbDraw();}else if(k==='a')huntThrow(0,0);return;} // (A throws straight ahead)
  if(GB.screen==='cb'){if(k==='b'){if(CB.b&&!CB.b.over)cbRun();else{cbNetStop();CB.b=null;huntStart();}}return;} // ⚔️ battles are played by clicking
  if(GB.screen==='book'){
    if(k==='b'){huntBookBack();return;}
    else if(k==='down'){GB.bookTop=Math.min(GB.bookTop+1,Math.max(0,new Set(huntBook().map(c=>c.name)).size-10));huntBookDraw();}
    else if(k==='up'){GB.bookTop=Math.max(0,GB.bookTop-1);huntBookDraw();}
    return;
  }
  if(GB.screen!=='menu'){if(k==='b'){GB.screen='menu';gbDraw();}return;}
  const MENU=gbMenu();
  if(k==='up')GB.sel=(GB.sel+MENU.length-1)%MENU.length;
  else if(k==='down')GB.sel=(GB.sel+1)%MENU.length;
  else if(k==='a'||k==='start'){
    const c=(MENU[GB.sel]||MENU[0])[1];
    if(c==='type'||c==='say'){GB.screen=c;gbDraw();return;}
    if(c==='snake'){gbSnake();return;}
    if(c==='hunt'){huntStart();return;}
    if(c==='book'){huntBookShow();return;}
    if(c==='office'){gbDo('office');return;}
    gbDo(c);
  }
  else if(k==='b'){gbToggle(false);return;}
  gbDraw();
}
// ═══ 🔍 CREATURE HUNT (a game on the Keevy Boy) ═══
// A little 3D meadow on the console screen, full of creatures the game makes up on the spot (name, looks and rarity).
// Look around and walk (arrows / WASD / D-pad), then click on the screen to throw a Creature Ball (you have infinite).
// Hit a creature to catch it; rarer ones can break out. Everything you catch goes in your Creature Book.
const RARITY=[
  {n:'COMMON',c:'#b8b8b8',w:50,catchP:.95,s:[.5,.8]},{n:'RARE',c:'#3d8bff',w:28,catchP:.8,s:[.65,1]},
  {n:'EPIC',c:'#b84dff',w:14,catchP:.6,s:[.8,1.2]},{n:'LEGENDARY',c:'#ffb300',w:6,catchP:.42,s:[1,1.5]},
  {n:'MYTHIC',c:'#ff3355',w:2,catchP:.25,s:[1.2,1.8]}
];
const HUNT={r:null,scene:null,cam:null,creatures:[],balls:[],raf:0,yaw:0,pitch:0,x:0,z:0,last:0,msg:'',msgT:0,flash:0};
function huntRng(seed){let s=seed>>>0||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
function huntName(r,rar){
  const A=['Zor','Glim','Puff','Bram','Quil','Nib','Flor','Mox','Wib','Snor','Kel','Vex','Lum','Dro','Fizz','Gor','Pip','Yar','Tik','Blu','Spro','Mim','Choo','Raz','Ooze','Fen','Jub','Kro','Wum','Zee'];
  const B=['a','o','i','u','ee','oo','ar','el','ix','','','um','ay'];
  const C=['bo','vax','wig','lop','zle','nar','kin','dor','mox','tron','beam','fang','puff','ling','gle','zor','rip','sy','loo','snout','berry','muff'];
  const pk=a=>a[(r()*a.length)|0];
  let n=pk(A)+pk(B)+pk(C);
  if(rar===3&&r()<.6)n=pk(['Great ','Royal ','Golden ','Thunder '])+n;
  if(rar===4)n=pk(['Ancient ','Celestial ','Cosmic ','Eternal ','Shadow '])+n;
  return n;
}
function huntPickRarity(r){let x=r()*100;for(let i=0;i<RARITY.length;i++){x-=RARITY[i].w;if(x<0)return i;}return 0;}
// make up a brand-new creature from a seed (same seed = same creature, so the Creature Book can show it again)
// ✨ realistic creature skins: fur, scales or smooth skin (one set of textures, tinted to each creature's colours)
const _ctex={};
function creatureTex(type){
  if(_ctex[type])return _ctex[type];
  const draw={
    fur:(g,W,H)=>{g.fillStyle='#d6d6d6';g.fillRect(0,0,W,H);
      for(let i=0;i<9000;i++){const v=150+Math.random()*105|0,x=Math.random()*W,y=Math.random()*H,a=Math.PI/2+(Math.random()-.5)*.7,l=3+Math.random()*6;
        g.strokeStyle=`rgba(${v},${v},${v},.55)`;g.lineWidth=1;g.beginPath();g.moveTo(x,y);g.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l);g.stroke();}},
    scales:(g,W,H)=>{g.fillStyle='#bdbdbd';g.fillRect(0,0,W,H);const s=16;
      for(let row=0;row<H/s*2+2;row++)for(let col=0;col<W/s+2;col++){const x=col*s+(row%2?s/2:0),y=row*s*.55;
        const gr=g.createRadialGradient(x,y-s*.2,1,x,y,s*.62);const v=200+Math.random()*40|0;gr.addColorStop(0,`rgb(${v},${v},${v})`);gr.addColorStop(.8,`rgb(${v-60},${v-60},${v-60})`);gr.addColorStop(1,'rgb(90,90,90)');
        g.fillStyle=gr;g.beginPath();g.arc(x,y,s*.6,0,Math.PI);g.fill();}},
    smooth:(g,W,H)=>{g.fillStyle='#e2e2e2';g.fillRect(0,0,W,H);
      for(let i=0;i<60;i++){const x=Math.random()*W,y=Math.random()*H,r=8+Math.random()*30,gr=g.createRadialGradient(x,y,0,x,y,r),v=170+Math.random()*60|0;gr.addColorStop(0,`rgba(${v},${v},${v},.5)`);gr.addColorStop(1,`rgba(${v},${v},${v},0)`);g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}
      for(let i=0;i<2500;i++){const v=150+Math.random()*80|0;g.fillStyle=`rgba(${v},${v},${v},.5)`;g.fillRect(Math.random()*W,Math.random()*H,1,1);}} // pores
  };
  const t=canvasTex(256,256,draw[type],2,2);
  return _ctex[type]=t;
}
function creatureSkin(color,type,extra){
  const t=creatureTex(type);
  const m=new THREE.MeshPhysicalMaterial(Object.assign({color,map:t,bumpMap:t,bumpScale:type==='scales'?.025:type==='fur'?.018:.008,
    roughness:type==='fur'?.92:type==='scales'?.42:.55,metalness:0},extra||{}));
  if(type==='fur')m.sheen=new THREE.Color(color).lerp(new THREE.Color(0xffffff),.35);   // soft fuzzy edges
  if(type==='scales'){m.clearcoat=.6;m.clearcoatRoughness=.35;}                        // shiny scales
  if(type==='smooth'){m.clearcoat=.25;m.clearcoatRoughness=.5;}                        // a little bit slimy
  return m;
}
function huntMakeCreature(seed){
  const r=huntRng(seed),rar=huntPickRarity(r),R=RARITY[rar],name=huntName(r,rar);
  const r3=huntRng((seed^0x2468ace0)>>>0); // (extra dice for the realistic details, so the creature itself stays the same)
  const g=new THREE.Group(),body=new THREE.Group();g.add(body);
  const size=R.s[0]+r()*(R.s[1]-R.s[0]);
  const hue=r(),col=new THREE.Color().setHSL(hue,.55+r()*.4,.45+r()*.2),col2=new THREE.Color().setHSL((hue+.3+r()*.4)%1,.7,.55);
  const glow=rar>=2;
  const skinType=['fur','fur','scales','smooth'][(r3()*4)|0];
  const skin=creatureSkin(col,skinType,{metalness:rar===3?.4:0,emissive:glow?col:0x000000,emissiveIntensity:glow?.1+rar*.06:0});
  const skin2=creatureSkin(col2,skinType==='scales'?'scales':'smooth');
  const shape=['blob','tall','long','round','pear'][(r()*5)|0];
  const sc={blob:[1.2,.8,1.1],tall:[.8,1.4,.8],long:[.8,.8,1.5],round:[1,1,1],pear:[1,1.15,.95]}[shape];
  const bm=mesh(G.sph(.5,18),skin,0,.55,0,body);bm.scale.set(...sc);
  const top=.55+.5*sc[1],front=.5*sc[2];
  // spots or stripes
  if(r()<.6)for(let i=0;i<4+((r()*6)|0);i++){const a=r()*Math.PI*2,b=r()*1.2;mesh(G.sph(.07+r()*.06,8),skin2,Math.cos(a)*Math.sin(b)*.5*sc[0],.55+Math.cos(b)*.5*sc[1],Math.sin(a)*Math.sin(b)*.5*sc[2],body);}
  // eyes (more eyes on rarer creatures, sometimes)
  const ne=1+((r()*(2+rar))|0),eyeW=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.1}),pupil=new THREE.MeshStandardMaterial({color:rar===4?0xff0044:0x111111,emissive:rar===4?0xff0044:0x000000,emissiveIntensity:rar===4?2:0});
  // realistic eyes: a wet glossy eyeball, a coloured iris, a dark pupil, a little shine, and eyelids
  const irisC=new THREE.Color().setHSL(r3(),.6+r3()*.3,.35+r3()*.2);
  const sclera=new THREE.MeshPhysicalMaterial({color:0xf3efe6,roughness:.08,clearcoat:1,clearcoatRoughness:.02});
  const irisM=new THREE.MeshStandardMaterial({color:irisC,roughness:.3,emissive:rar>=2?irisC:0x000000,emissiveIntensity:rar>=2?.25:0});
  const shine=new THREE.MeshBasicMaterial({color:0xffffff});
  for(let i=0;i<ne;i++){const x=(ne===1?0:(i/(ne-1)-.5)*.5*sc[0]),y=.62+.18*sc[1]+(i%2)*.06,es=.09+r()*.06,z=front*.9;
    const eye=new THREE.Group();eye.position.set(x,y,z);body.add(eye);
    mesh(G.sph(es,16),sclera,0,0,0,eye);
    const ir=mesh(new THREE.CircleGeometry(es*.62,20),irisM,0,0,es*.97,eye);
    mesh(new THREE.CircleGeometry(es*.3,16),pupil,0,0,es*.99,eye);
    mesh(G.sph(es*.13,8),shine,es*.3,es*.32,es*.92,eye);                                                 // the little glint of light
    const lid=mesh(new THREE.SphereGeometry(es*1.06,16,8,0,Math.PI*2,0,Math.PI*.42),skin,0,0,0,eye);lid.rotation.x=-.35; // eyelid
  }
  // a mouth (some have little teeth), and nostrils
  if(r()<.7){
    const my=.42+.1*sc[1],mz=front*.95;
    const m=mesh(G.sph(.08,12),new THREE.MeshStandardMaterial({color:0x2a0a0a,roughness:.6}),0,my,mz,body);m.scale.set(1.6,.5,.5);
    if(r3()<.55)[-1,1].forEach(s=>{const tth=mesh(G.cone(.018,.05,6),new THREE.MeshStandardMaterial({color:0xf2ead8,roughness:.3}),s*.05,my-.005,mz+.03,body);tth.rotation.x=Math.PI;});
  }
  [-1,1].forEach(s=>mesh(G.sph(.016,8),new THREE.MeshStandardMaterial({color:0x1a0a0a,roughness:.8}),s*.045,.5+.16*sc[1],front*.99,body));
  // ears, horns or antennae
  const head=r();
  [-1,1].forEach(s=>{
    if(head<.33){const e=mesh(G.cone(.1,.32,8),skin,s*.22*sc[0],top-.02,0,body);e.rotation.z=-s*.35;}
    else if(head<.6){const h=mesh(G.cone(.06,.4+rar*.08,8),new THREE.MeshStandardMaterial({color:0xf5ecd0,roughness:.4}),s*.18*sc[0],top,.05,body);h.rotation.z=-s*.5;h.rotation.x=-.3;}
    else if(head<.85){mesh(G.cyl(.015,.015,.35,5),skin2,s*.12,top+.15,0,body);mesh(G.sph(.06,8),new THREE.MeshStandardMaterial({color:col2,emissive:col2,emissiveIntensity:1.2}),s*.12,top+.34,0,body);}
  });
  // wings (rarer creatures are more likely to fly)
  const wr=r(),wings=rar>=3||wr<.12+rar*.18,wl=[]; // (Legendaries and Mythics always have wings)
  if(wings)[-1,1].forEach(s=>{
    let w;
    if(rar>=3){ // big feathered wings: gold for Legendary, rainbow for Mythic
      w=new THREE.Group();w.position.set(s*.42*sc[0],.78,-.12);body.add(w);
      for(let i=0;i<6;i++){
        const fc=rar===4?new THREE.Color().setHSL(i/6,.9,.6):new THREE.Color(0xffd34d).lerp(new THREE.Color(0xffffff),i*.08);
        const fm=new THREE.MeshStandardMaterial({color:fc,emissive:fc,emissiveIntensity:rar===4?.7:.35,metalness:rar===3?.6:.2,roughness:.3,side:THREE.DoubleSide});
        const f=mesh(G.cone(.09,.7+i*.12,4),fm,s*(.18+i*.1),.12-i*.07,0,w);f.rotation.z=-s*(1.1+i*.12);f.scale.z=.3;
      }
    } else {
      w=mesh(new THREE.CircleGeometry(.45+rar*.08,12),new THREE.MeshStandardMaterial({color:col2,transparent:true,opacity:.7,side:THREE.DoubleSide,emissive:col2,emissiveIntensity:.1}),s*.45*sc[0],.7,-.1,body);
    }
    w.rotation.y=s*1.2;w.userData.s=s;wl.push(w);
  });
  // a tail
  if(r()<.55){const t=mesh(G.cone(.08,.6,8),skin,0,.5,-front-.15,body);t.rotation.x=-1.2;if(r()<.5)mesh(G.sph(.1,8),skin2,0,.75,-front-.4,body);}
  // legs (or it floats)
  const legs=wings?0:[0,2,4,6][(r()*4)|0],ll=[];
  const clawM=new THREE.MeshStandardMaterial({color:0x2a2420,roughness:.35});
  for(let i=0;i<legs;i++){const s=i%2?1:-1,z=legs<=2?0:((i>>1)/(legs/2-1||1)-.5)*.5*sc[2];
    // a real leg: swings from the hip, with a padded foot and little claws
    const l=new THREE.Group();l.position.set(s*.28*sc[0],.27,z);body.add(l);
    mesh(G.cyl(.06,.045,.26,10),skin,0,-.13,0,l);
    const foot=mesh(G.sph(.065,12),skin,0,-.26,.02,l);foot.scale.set(1,.6,1.3);
    for(let c=-1;c<=1;c++){const cl=mesh(G.cone(.012,.05,6),clawM,c*.03,-.27,.09,l);cl.rotation.x=Math.PI/2;}
    ll.push(l);}
  // epic and up glow; mythic sparkles
  if(rar>=2){const a=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:new THREE.Color(R.c),transparent:true,opacity:.45,depthWrite:false,blending:THREE.AdditiveBlending}));a.scale.set(2.4,2.4,1);a.position.y=.6;g.add(a);g.userData.aura=a;}
  // ✨ Legendaries and Mythics get the really cool stuff
  const fx=[];
  if(rar>=3){
    const r2=huntRng((seed^0x7f4a7c15)>>>0); // (its own dice, so the rest of the creature stays the same)
    const gold=new THREE.MeshStandardMaterial({color:0xffcc33,metalness:.95,roughness:.18,emissive:0x5a3a00,emissiveIntensity:.5});
    // shiny gold armour bands
    [-.12,.12].forEach(y=>{const b=mesh(new THREE.TorusGeometry(.5*Math.max(sc[0],sc[2])*.98,.035,8,32),gold,0,.55+y*sc[1],0,body);b.rotation.x=Math.PI/2;b.scale.set(sc[0]/Math.max(sc[0],sc[2]),sc[2]/Math.max(sc[0],sc[2]),1);});
    // glowing eyes
    body.traverse(o=>{if(o.isMesh&&o.material===pupil){o.material=new THREE.MeshStandardMaterial({color:rar===4?0xff0066:0xffc800,emissive:rar===4?0xff0066:0xffaa00,emissiveIntensity:2.5});}});
    if(rar===3){ // 👑 a golden crown with jewels
      const crown=new THREE.Group();crown.position.y=top+.02;body.add(crown);
      mesh(G.cyl(.2,.22,.1,16,1,true),gold,0,0,0,crown);
      for(let i=0;i<6;i++){const a=i/6*Math.PI*2;mesh(G.cone(.045,.16,6),gold,Math.cos(a)*.2,.12,Math.sin(a)*.2,crown);
        const gc=[0xff2244,0x22aaff,0x33ff88][i%3];mesh(G.sph(.035,8),new THREE.MeshStandardMaterial({color:gc,emissive:gc,emissiveIntensity:1.2,roughness:.1}),Math.cos(a)*.21,.02,Math.sin(a)*.21,crown);}
    } else { // 😇 a floating halo, spinning energy rings and glowing crystal spikes
      const halo=mesh(new THREE.TorusGeometry(.3,.035,10,40),new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xfff2a8,emissiveIntensity:3}),0,top+.35,0,body);halo.rotation.x=Math.PI/2;fx.push({o:halo,k:'halo',y:top+.35});
      for(let i=0;i<2;i++){const ringC=new THREE.Color().setHSL(r2(),.9,.6);const ring=mesh(new THREE.TorusGeometry(.95+i*.25,.025,8,64),new THREE.MeshStandardMaterial({color:ringC,emissive:ringC,emissiveIntensity:2.4,transparent:true,opacity:.85}),0,.6,0,g);ring.rotation.set(r2()*3,r2()*3,0);fx.push({o:ring,k:'ring',sx:.4+r2()*.6,sy:.5+r2()*.8});}
      for(let i=0;i<5;i++){const cc=new THREE.Color().setHSL((i/5+r2()*.1)%1,.85,.6);const sp=mesh(new THREE.OctahedronGeometry(.11+i%2*.04,0),new THREE.MeshStandardMaterial({color:cc,emissive:cc,emissiveIntensity:1.6,roughness:.05,metalness:.3}),0,.55+.45*sc[1]+.06,(i/4-.5)*.7*sc[2],body);sp.scale.y=2.2;}
      // gems orbiting around it
      const orb=new THREE.Group();orb.position.y=.6;g.add(orb);
      for(let i=0;i<4;i++){const a=i/4*Math.PI*2,cc=new THREE.Color().setHSL(i/4,.9,.6);mesh(new THREE.OctahedronGeometry(.09,0),new THREE.MeshStandardMaterial({color:cc,emissive:cc,emissiveIntensity:2}),Math.cos(a)*1.15,Math.sin(a*2)*.2,Math.sin(a)*1.15,orb);}
      fx.push({o:orb,k:'orbit',sp:1.6});
    }
    // a swirl of sparkles around it (gold for Legendary, rainbow for Mythic)
    const N=rar===4?90:50,geo=new THREE.BufferGeometry(),pos=new Float32Array(N*3),colr=new Float32Array(N*3),cc=new THREE.Color();
    for(let i=0;i<N;i++){const a=r2()*Math.PI*2,rr=.7+r2()*.7;pos[i*3]=Math.cos(a)*rr;pos[i*3+1]=r2()*1.6;pos[i*3+2]=Math.sin(a)*rr;
      if(rar===4)cc.setHSL(r2(),1,.65);else cc.setHSL(.12+r2()*.05,1,.6+r2()*.2);colr[i*3]=cc.r;colr[i*3+1]=cc.g;colr[i*3+2]=cc.b;}
    geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setAttribute('color',new THREE.BufferAttribute(colr,3));
    const pts=new THREE.Points(geo,new THREE.PointsMaterial({size:rar===4?.09:.07,vertexColors:true,transparent:true,opacity:.95,depthWrite:false,blending:THREE.AdditiveBlending}));g.add(pts);fx.push({o:pts,k:'orbit',sp:rar===4?.9:.6});
    if(rar===4){const a2=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0x9a66ff,transparent:true,opacity:.35,depthWrite:false,blending:THREE.AdditiveBlending}));a2.scale.set(4,4,1);a2.position.y=.6;g.add(a2);fx.push({o:a2,k:'pulse'});}
  }
  // its name and rarity floating above it
  const tex=canvasTex(512,160,(c,W,H)=>{c.fillStyle='rgba(0,0,0,.65)';c.beginPath();c.roundRect(8,8,W-16,H-16,26);c.fill();
    if(rar>=3){const gr=c.createLinearGradient(0,0,W,0);if(rar===4)['#ff3355','#ffb300','#7dff6a','#3dd6ff','#b84dff','#ff3355'].forEach((s,i)=>gr.addColorStop(i/5,s));else{gr.addColorStop(0,'#fff2a8');gr.addColorStop(.5,'#ffb300');gr.addColorStop(1,'#fff2a8');}
      c.strokeStyle=gr;c.lineWidth=8;c.beginPath();c.roundRect(10,10,W-20,H-20,24);c.stroke();}
    c.textAlign='center';c.textBaseline='middle';c.font='bold 52px Arial';c.fillStyle='#fff';c.fillText(name,W/2,58);
    c.font='900 40px Arial';c.fillStyle=R.c;c.fillText('★'.repeat(rar+1)+' '+R.n,W/2,116);});
  tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
  const lab=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true,depthTest:false}));lab.scale.set(1.9,.6,1);lab.position.y=top+.9;lab.renderOrder=10;g.add(lab);
  g.scale.setScalar(size);
  g.userData={body,wings:wl,legs:ll,floaty:wings,hop:!wings&&r()<.5,label:lab,fx};
  body.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}}); // real shadows on the grass
  return {seed,name,rar,g,size};
}
// animate the cool Legendary / Mythic extras
function huntFx(c,t){
  for(const f of c.g.userData.fx||[]){
    if(f.k==='orbit')f.o.rotation.y=t*f.sp;
    else if(f.k==='ring'){f.o.rotation.x+=.016*f.sx;f.o.rotation.y+=.02*f.sy;}
    else if(f.k==='halo'){f.o.position.y=f.y+Math.sin(t*2.2)*.05;f.o.rotation.z=t*.8;}
    else if(f.k==='pulse')f.o.material.opacity=.25+Math.sin(t*2.5)*.12;
  }
}
function huntBook(){try{return JSON.parse(localStorage.getItem('keevys_creatures_'+tsGetName().toLowerCase())||'[]');}catch(e){return [];}}
function huntSave(list){try{localStorage.setItem('keevys_creatures_'+tsGetName().toLowerCase(),JSON.stringify(list.slice(-500)));}catch(e){}}
function huntBuildWorld(){
  const sc=HUNT.scene=new THREE.Scene();sc.background=new THREE.Color(0x8fd3ff);sc.fog=new THREE.Fog(0x8fd3ff,18,55);
  sc.add(new THREE.HemisphereLight(0xffffff,0x4a7a3a,.75));const sun=new THREE.DirectionalLight(0xfff2d6,1.25);sun.position.set(10,20,8);sc.add(sun,sun.target);
  // soft sunlight shadows (the sun follows you around, so they stay sharp wherever you walk)
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);const scam=sun.shadow.camera;scam.left=scam.bottom=-16;scam.right=scam.top=16;scam.near=1;scam.far=60;scam.updateProjectionMatrix();sun.shadow.bias=-.0008;sun.shadow.normalBias=.03;
  HUNT.sun=sun;
  const grass=canvasTex(128,128,(g,W,H)=>{g.fillStyle='#4f9a3a';g.fillRect(0,0,W,H);for(let i=0;i<900;i++){g.fillStyle=`rgba(${40+Math.random()*60|0},${120+Math.random()*80|0},${30+Math.random()*40|0},.6)`;g.fillRect(Math.random()*W,Math.random()*H,1,2+Math.random()*3);}},30,30);
  const gr=mesh(new THREE.PlaneGeometry(120,120),new THREE.MeshStandardMaterial({map:grass,roughness:1}),0,0,0,sc);gr.rotation.x=-Math.PI/2;gr.receiveShadow=true;
  const trunk=new THREE.MeshStandardMaterial({color:0x6b4423,roughness:.9}),leaf=new THREE.MeshStandardMaterial({color:0x2f7d32,roughness:.8}),leaf2=new THREE.MeshStandardMaterial({color:0x3f9a3a,roughness:.8}),rock=new THREE.MeshStandardMaterial({color:0x8a8a8a,roughness:.9});
  HUNT.trees=[];
  for(let i=0;i<55;i++){const a=Math.random()*Math.PI*2,d=5+Math.random()*40,x=Math.cos(a)*d,z=Math.sin(a)*d,h=2+Math.random()*2;
    mesh(G.cyl(.15,.22,h,7),trunk,x,h/2,z,sc).castShadow=true;
    if(Math.random()<.5)mesh(G.cone(1.2,2.6,8),leaf,x,h+1,z,sc);else{mesh(G.sph(1.2,10),leaf2,x,h+.6,z,sc);mesh(G.sph(.9,10),leaf,x+.5,h+1.2,z-.3,sc);}
    HUNT.trees.push([x,z]);}
  for(let i=0;i<25;i++){const r=mesh(G.sph(.4+Math.random()*.6,7),rock,(Math.random()-.5)*80,.15,(Math.random()-.5)*80,sc);r.scale.y=.6;}
  for(let i=0;i<160;i++){const c=new THREE.Color().setHSL(Math.random(),.8,.65);mesh(G.sph(.08,6),new THREE.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:.2}),(Math.random()-.5)*80,.12,(Math.random()-.5)*80,sc);}
  HUNT.cam=new THREE.PerspectiveCamera(65,1,.05,80);
}
function huntSpawn(){
  const seed=(Math.random()*4294967295)>>>0,c=huntMakeCreature(seed);
  const a=Math.random()*Math.PI*2,d=6+Math.random()*28;c.x=HUNT.x+Math.cos(a)*d;c.z=HUNT.z+Math.sin(a)*d;c.t=Math.random()*10;c.dir=Math.random()*6.28;c.turnT=2;
  c.g.position.set(c.x,0,c.z);HUNT.scene.add(c.g);HUNT.creatures.push(c);
}
function huntStart(){
  GB.screen='hunt';GB.hk={};
  document.getElementById('gb').classList.add('gb-big');
  const lcd=document.getElementById('gb-lcd');
  lcd.innerHTML='<div id="hunt-wrap" style="position:absolute;inset:0;cursor:crosshair"><button onclick="cbMenu()" onmousedown="event.stopPropagation()" style="position:absolute;right:3px;top:3px;z-index:2;padding:2px 6px;border:2px solid #fff;border-radius:6px;background:#c8102e;color:#fff;font:bold 10px \'Courier New\',monospace;cursor:pointer;box-shadow:0 2px 0 #600">⚔️ BATTLE</button><button onclick="huntBookShow(true)" onmousedown="event.stopPropagation()" style="position:absolute;left:3px;top:3px;z-index:2;padding:2px 6px;border:2px solid #fff;border-radius:6px;background:#1f5fbf;color:#fff;font:bold 10px \'Courier New\',monospace;cursor:pointer;box-shadow:0 2px 0 #0a2a60">📖 MY CREATURES</button><button id="hunt-fight" onclick="huntBossFight()" onmousedown="event.stopPropagation()" style="display:none;position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:2;padding:4px 12px;border:2px solid #fff;border-radius:8px;background:linear-gradient(#d14dff,#7a1fbf);color:#fff;font:bold 12px \'Courier New\',monospace;cursor:pointer;box-shadow:0 0 12px #b84dff;animation:blink 1s infinite">⚔️ FIGHT IT!</button><div id="hunt-hud" style="position:absolute;left:4px;top:24px;right:4px;font-size:10px;color:#fff;text-shadow:0 0 3px #000;pointer-events:none"></div><div id="hunt-msg" style="position:absolute;left:4px;right:4px;bottom:4px;text-align:center;font-size:11px;color:#fff;text-shadow:0 0 3px #000;pointer-events:none"></div><div style="position:absolute;left:50%;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border:2px solid rgba(255,255,255,.8);border-radius:50%;pointer-events:none"></div></div>';
  lcd.style.padding='0';
  if(!HUNT.r){HUNT.r=new THREE.WebGLRenderer({antialias:true});HUNT.r.setPixelRatio(Math.min(2,devicePixelRatio||1));HUNT.r.shadowMap.enabled=true;HUNT.r.shadowMap.type=THREE.PCFSoftShadowMap;}
  if(!HUNT.scene)huntBuildWorld();
  const w=lcd.clientWidth,h=lcd.clientHeight;HUNT.r.setSize(w,h);HUNT.cam.aspect=w/h;HUNT.cam.updateProjectionMatrix();
  const cv=HUNT.r.domElement;cv.style.cssText='position:absolute;inset:0;width:100%;height:100%';document.getElementById('hunt-wrap').prepend(cv);
  // click on the screen to throw a Creature Ball at that spot
  cv.onmousedown=e=>{e.preventDefault();e.stopPropagation();const r=cv.getBoundingClientRect();huntThrow((e.clientX-r.left)/r.width*2-1,-((e.clientY-r.top)/r.height*2-1));};
  cv.ontouchstart=e=>{e.preventDefault();const t=e.changedTouches[0],r=cv.getBoundingClientRect();huntThrow((t.clientX-r.left)/r.width*2-1,-((t.clientY-r.top)/r.height*2-1));};
  while(HUNT.creatures.length<12)huntSpawn();
  huntSay('Find creatures! Click the screen to throw a Creature Ball (∞)',3);
  HUNT.last=performance.now();cancelAnimationFrame(HUNT.raf);HUNT.raf=requestAnimationFrame(huntLoop);
}
function huntStop(){
  cancelAnimationFrame(HUNT.raf);HUNT.raf=0;GB.hk={};
  const g=document.getElementById('gb');if(g)g.classList.remove('gb-big');
  const lcd=document.getElementById('gb-lcd');if(lcd)lcd.style.padding='';
}
function huntSay(t,secs){HUNT.msg=t;HUNT.msgT=secs||2.5;}
// throw a Creature Ball toward where you clicked
function huntThrow(nx,ny){
  if(GB.screen!=='hunt')return;
  const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(nx,ny),HUNT.cam);
  const d=ray.ray.direction.clone(),o=HUNT.cam.position.clone().addScaledVector(d,.4).add(new THREE.Vector3(0,-.15,0));
  const ball=new THREE.Group();
  mesh(new THREE.SphereGeometry(.12,14,8,0,Math.PI*2,0,Math.PI/2),new THREE.MeshStandardMaterial({color:0xff2a3a,roughness:.3}),0,0,0,ball);        // red top
  mesh(new THREE.SphereGeometry(.12,14,8,0,Math.PI*2,Math.PI/2,Math.PI/2),new THREE.MeshStandardMaterial({color:0xffffff,roughness:.3}),0,0,0,ball); // white bottom
  const band=mesh(G.cyl(.124,.124,.02,16),new THREE.MeshStandardMaterial({color:0x111111}),0,0,0,ball);
  mesh(G.sph(.035,8),new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xffffff,emissiveIntensity:.6}),0,0,.115,ball);
  ball.position.copy(o);HUNT.scene.add(ball);
  HUNT.balls.push({m:ball,v:d.multiplyScalar(17).add(new THREE.Vector3(0,2.2,0)),t:0,state:'fly'});
  beep(700,.05,'triangle',.12);beep(500,.08,'triangle',.08);
}
function huntLoop(now){
  if(GB.screen!=='hunt'||!GB.open){huntStop();return;}
  HUNT.raf=requestAnimationFrame(huntLoop);
  const dt=Math.min(.05,(now-HUNT.last)/1000);HUNT.last=now;const t=now/1000,k=GB.hk||{};
  // look around and walk
  if(k.left)HUNT.yaw+=dt*2;if(k.right)HUNT.yaw-=dt*2;
  if(k.lookup)HUNT.pitch=Math.min(.8,HUNT.pitch+dt*1.2);if(k.lookdown)HUNT.pitch=Math.max(-.8,HUNT.pitch-dt*1.2);
  const f=(k.up?1:0)-(k.down?1:0);
  if(f){HUNT.x+=-Math.sin(HUNT.yaw)*f*5*dt;HUNT.z+=-Math.cos(HUNT.yaw)*f*5*dt;const d=Math.hypot(HUNT.x,HUNT.z);if(d>44){HUNT.x*=44/d;HUNT.z*=44/d;}}
  const cam=HUNT.cam;cam.position.set(HUNT.x,1.6+(f?Math.sin(t*10)*.04:0),HUNT.z);cam.rotation.order='YXZ';cam.rotation.set(HUNT.pitch,HUNT.yaw,0);
  if(HUNT.sun){const fx=-Math.sin(HUNT.yaw)*8,fz=-Math.cos(HUNT.yaw)*8;HUNT.sun.target.position.set(HUNT.x+fx,0,HUNT.z+fz);HUNT.sun.position.set(HUNT.x+fx+10,20,HUNT.z+fz+8);}
  // the creatures wander, hop, flap and float
  for(const c of HUNT.creatures){
    const u=c.g.userData;c.t+=dt;c.turnT-=dt;
    if(c.turnT<=0){c.turnT=1.5+Math.random()*3;c.dir+= (Math.random()-.5)*2.5;}
    if(c.caught)continue;
    const sp=u.floaty?1.4:.9;c.x+=Math.sin(c.dir)*sp*dt;c.z+=Math.cos(c.dir)*sp*dt;
    const dd=Math.hypot(c.x,c.z);if(dd>44){c.dir+=Math.PI;c.x*=44/dd;c.z*=44/dd;}
    const y=u.floaty?1.1+Math.sin(c.t*2)*.3:u.hop?Math.abs(Math.sin(c.t*4))*.35:0;
    c.g.position.set(c.x,y,c.z);c.g.rotation.y=c.dir;
    u.body.scale.y=1+Math.sin(c.t*6)*.04;
    u.wings.forEach(w=>{w.rotation.y=w.userData.s*(1.2+Math.sin(c.t*14)*.5);});
    u.legs.forEach((l,i)=>{l.rotation.x=Math.sin(c.t*8+i*Math.PI)*.5;});
    if(u.aura)u.aura.material.opacity=.35+Math.sin(c.t*3)*.15;
    huntFx(c,t);
    if(c.rar===4)u.body.children[0].material.emissive.setHSL((t*.2)%1,.8,.5); // mythic: shimmering rainbow
  }
  // Creature Balls
  for(let i=HUNT.balls.length-1;i>=0;i--){
    const b=HUNT.balls[i];b.t+=dt;
    if(b.state==='fly'){
      b.v.y-=9.8*dt;b.m.position.addScaledVector(b.v,dt);b.m.rotation.x+=dt*12;
      // 🌀 the portal Mythic
      const B=HUNT.boss;
      if(B&&B.state!=='leave'){
        const bs=B.c.size*1.6,cp=B.c.g.position,bp=b.m.position;
        if(Math.hypot(bp.x-cp.x,bp.y-(cp.y+(B.state==='down'?0:.55*bs)),bp.z-cp.z)<.6*bs+.3){
          if(B.state==='down'){b.state='shake';b.boss=true;b.t=0;B.state='caught';B.c.g.visible=false;if(B.stars){HUNT.scene.remove(B.stars);B.stars=null;}b.m.position.set(cp.x,.12,cp.z);b.m.rotation.set(0,0,0);beep(1000,.06,'square',.12);continue;}
          if(B.state==='angry'&&B.ballFight){B.hp--;beep(160,.1,'sawtooth',.15);huntSay(B.hp>0?`💥 Hit! ${B.hp} more!`:'💥 KNOCKED IT DOWN!',1.5);if(B.hp<=0)huntBossDown();}
          else huntSay(`🛡️ ${B.c.name} is too strong! Click ⚔️ FIGHT IT! first!`,2.2);
          HUNT.scene.remove(b.m);HUNT.balls.splice(i,1);continue;
        }
      }
      let hit=null;for(const c of HUNT.creatures){if(c.caught)continue;const cp=c.g.position,r=.55*c.size+.15;if(Math.hypot(b.m.position.x-cp.x,b.m.position.y-(cp.y+.55*c.size),b.m.position.z-cp.z)<r){hit=c;break;}}
      if(hit){b.state='shake';b.c=hit;b.t=0;hit.caught=true;hit.g.visible=false;b.m.position.set(hit.g.position.x,.12,hit.g.position.z);b.m.rotation.set(0,0,0);beep(1000,.06,'square',.12);}
      else if(b.m.position.y<.1||b.t>4){HUNT.scene.remove(b.m);HUNT.balls.splice(i,1);}
    } else if(b.state==='shake'){
      b.m.rotation.z=Math.sin(b.t*14)*.4*(b.t<2.4?1:0);
      if(Math.floor(b.t/.8)!==Math.floor((b.t-dt)/.8)&&b.t<2.4)beep(300,.06,'square',.08);
      if(b.t>=2.4&&b.boss){ // caught the portal Mythic: a sure thing!
        const c=HUNT.boss.c,book=huntBook(),seen=book.some(x=>x.name===c.name);book.push({name:c.name,rar:4,seed:c.seed,at:Date.now()});huntSave(book);
        huntSay(`🌟 YOU CAUGHT THE MYTHIC ${c.name}!${seen?'':' · NEW!'}`,4.5);
        [523,659,784,1047,1319,1568].forEach((f,j)=>setTimeout(()=>beep(f,.14,'triangle',.2),j*100));
        toast(`🌟 ${tsGetName()} caught the portal Mythic: ${c.name}!`,4000);
        HUNT.scene.remove(b.m);HUNT.balls.splice(i,1);HUNT.boss.state='leave';HUNT.boss.t=1;continue;
      }
      if(b.t>=2.4){
        const c=b.c,R=RARITY[c.rar];
        if(Math.random()<R.catchP){ // caught!
          HUNT.scene.remove(c.g);HUNT.creatures.splice(HUNT.creatures.indexOf(c),1);
          const book=huntBook(),seen=book.some(x=>x.name===c.name);book.push({name:c.name,rar:c.rar,seed:c.seed,at:Date.now()});huntSave(book);
          huntSay(`✨ CAUGHT ${c.name}! (${R.n})${seen?'':' · NEW!'}`,3.5);
          [523,659,784,1047].slice(0,2+Math.min(2,c.rar)).forEach((f,j)=>setTimeout(()=>beep(f,.12,'triangle',.18),j*90));
          if(c.rar>=3)toast(`🔍 ${tsGetName()} caught a ${R.n} creature: ${c.name}!`,3500);
          setTimeout(()=>{if(GB.screen==='hunt')huntSpawn();},1500);
        } else { // it broke out!
          c.caught=false;c.g.visible=true;c.dir+=Math.PI;c.turnT=2;
          huntSay(`💥 ${c.name} broke free! Throw again!`,2.5);beep(200,.15,'sawtooth',.12);
        }
        HUNT.scene.remove(b.m);HUNT.balls.splice(i,1);
      }
    }
  }
  // 🌀 a Mythic comes out of a portal every 2 minutes
  if(!HUNT.boss){portalT-=dt;if(portalT<=0)huntPortalOpen();}
  huntBossTick(dt,t);
  const fb=document.getElementById('hunt-fight');
  if(fb){const B=HUNT.boss,show=B&&B.state==='angry'&&!B.ballFight;fb.style.display=show?'block':'none';}
  // HUD
  const book=huntBook(),B=HUNT.boss;
  const pinfo=B?(B.state==='down'?`💫 THROW A BALL! ${Math.ceil(B.downT)}s`:B.state==='angry'?`🌀 MYTHIC: ${B.c.name}${B.ballFight?' · '+B.hp+' hits left':''}`:'🌀 ...'):`🌀 next portal ${Math.floor(portalT/60)}:${String(Math.floor(portalT%60)).padStart(2,'0')}`;
  document.getElementById('hunt-hud').innerHTML=`⚾ BALLS: ∞ · 📖 CAUGHT: ${book.length}<br><span style="color:#e6b3ff">${pinfo}</span><br><span style="opacity:.8">ARROWS/WASD move · CLICK = throw</span>`;
  HUNT.msgT-=dt;document.getElementById('hunt-msg').textContent=HUNT.msgT>0?HUNT.msg:'';
  HUNT.r.render(HUNT.scene,cam);
}
// ═══ 🌀 MYTHIC PORTALS ═══
// Every 2 minutes of hunting, a portal opens and a Mythic creature comes out. It's too strong to catch,
// so you have to FIGHT it first (a battle with your team, or if you have no creatures yet, hit it with balls).
// Beat it and it falls down for 10 seconds: throw a Creature Ball at it then to catch it for sure!
const PORTAL_EVERY=120,PORTAL_WAIT=60,BOSS_DOWN=10;
let portalT=PORTAL_EVERY;
function huntPortalOpen(){
  let seed,c;do{seed=(Math.random()*4294967295)>>>0;c=huntMakeCreature(seed);}while(c.rar!==4);
  const fx=-Math.sin(HUNT.yaw),fz=-Math.cos(HUNT.yaw),px=HUNT.x+fx*11,pz=HUNT.z+fz*11;
  // the swirling portal
  const portal=new THREE.Group();
  const ring=mesh(new THREE.TorusGeometry(2.2,.18,12,48),new THREE.MeshStandardMaterial({color:0xb84dff,emissive:0x8a2be2,emissiveIntensity:2.2}),0,0,0,portal);
  const disc=mesh(new THREE.CircleGeometry(2.05,40),new THREE.MeshBasicMaterial({color:0x2a0050,transparent:true,opacity:.85,side:THREE.DoubleSide}),0,0,0,portal);
  const swirl=mesh(new THREE.RingGeometry(.3,2,40,1,0,Math.PI*1.4),new THREE.MeshBasicMaterial({color:0xd27bff,transparent:true,opacity:.6,side:THREE.DoubleSide}),0,0,.02,portal);
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xc070ff,transparent:true,opacity:.7,depthWrite:false,blending:THREE.AdditiveBlending}));glow.scale.set(7,7,1);portal.add(glow);
  portal.position.set(px,2.6,pz);portal.rotation.y=HUNT.yaw;portal.scale.setScalar(.01);HUNT.scene.add(portal);
  c.g.scale.setScalar(.01);c.g.position.set(px,1,pz);HUNT.scene.add(c.g);
  HUNT.boss={c,portal,swirl,x:px,z:pz,state:'coming',t:0,hp:10,stars:null};
  huntSay(`🌀 A PORTAL OPENED! ${c.name} (MYTHIC) came out! Click ⚔️ FIGHT IT!`,5);
  [220,330,440,660,880].forEach((f,i)=>setTimeout(()=>beep(f,.25,'sawtooth',.14),i*120));
  toast(`🌀 A Mythic creature came out of a portal in ${tsGetName()}'s Creature Hunt!`,3000);
}
function huntBossTick(dt,t){
  const B=HUNT.boss;if(!B)return;
  B.t+=dt;const c=B.c,size=c.size*1.6;
  B.portal.rotation.z+=dt*.5;B.swirl.rotation.z-=dt*3;
  huntFx(c,t);c.g.userData.wings.forEach(w=>{w.rotation.y=w.userData.s*(1.2+Math.sin(t*9)*.45);});
  if(B.state==='coming'){ // the portal grows, then the creature floats out of it
    const k=Math.min(1,B.t/2.2);B.portal.scale.setScalar(Math.min(1,B.t*1.5));c.g.scale.setScalar(size*Math.max(.01,k));
    c.g.position.set(B.x,1+Math.sin(t*2)*.2,B.z);if(k>=1){B.state='angry';B.t=0;}
  } else if(B.state==='angry'){ // floating in front of its portal, waiting for a fight
    c.g.position.set(B.x+Math.sin(t*.8)*2.2,1.2+Math.sin(t*2)*.3,B.z+Math.cos(t*.6)*1.2);c.g.rotation.y=Math.atan2(HUNT.x-c.g.position.x,HUNT.z-c.g.position.z);
    c.g.userData.body.children[0].material.emissive.setHSL((t*.2)%1,.8,.5);
    if(B.t>PORTAL_WAIT){huntBossLeave(`${c.name} got bored and went back into the portal...`);}
  } else if(B.state==='down'){ // knocked down! throw a ball NOW
    B.downT-=dt;
    c.g.position.set(B.x,.5*size*.4,B.z);c.g.rotation.set(0,c.g.rotation.y,Math.PI/2);
    if(B.stars){B.stars.rotation.y+=dt*4;B.stars.position.copy(c.g.position).add(new THREE.Vector3(0,size*.9,0));}
    if(B.downT<=0){c.g.rotation.set(0,0,0);huntBossLeave(`${c.name} got back up and escaped into the portal!`);}
  } else if(B.state==='leave'){
    const k=Math.min(1,B.t/1.6);c.g.scale.setScalar(size*(1-k)+.01);c.g.position.lerp(B.portal.position,dt*3);B.portal.scale.setScalar(Math.max(.01,1-Math.max(0,B.t-1)*1.2));
    if(B.t>1.9)huntBossRemove();
  }
}
function huntBossLeave(msg){const B=HUNT.boss;if(!B)return;B.state='leave';B.t=0;if(B.stars){HUNT.scene.remove(B.stars);B.stars=null;}huntSay('🌀 '+msg,4);beep(300,.4,'sine',.12,120);}
function huntBossRemove(){const B=HUNT.boss;if(!B)return;HUNT.scene.remove(B.c.g);HUNT.scene.remove(B.portal);if(B.stars)HUNT.scene.remove(B.stars);HUNT.boss=null;portalT=PORTAL_EVERY;}
// you won the fight: it falls down for 10 seconds
function huntBossDown(){
  const B=HUNT.boss;if(!B)return;
  B.state='down';B.downT=BOSS_DOWN;B.t=0;
  const stars=new THREE.Group();for(let i=0;i<5;i++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:sparkTex(),color:0xffee55,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));const a=i/5*Math.PI*2;s.position.set(Math.cos(a)*.8,0,Math.sin(a)*.8);s.scale.set(.5,.5,1);stars.add(s);}
  HUNT.scene.add(stars);B.stars=stars;
  huntSay(`💫 ${B.c.name} FELL DOWN! THROW A CREATURE BALL NOW! (10s)`,4);
  [523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.12,'square',.15),i*90));
}
// ⚔️ FIGHT IT!
function huntBossFight(){
  const B=HUNT.boss;if(!B||B.state!=='angry')return;
  const mine=cbMyCreatures();
  if(!mine.length){huntSay(`You have no creatures yet! Hit ${B.c.name} with Creature Balls to knock it down! (${B.hp} hits)`,4);B.ballFight=true;return;}
  if(!CB.pick.length||CB.pick.some(s=>!mine.find(c=>c.seed===s)))CB.pick=mine.slice(0,3).map(c=>c.seed);
  huntStop();document.getElementById('gb').classList.add('gb-big');GB.screen='cb';CB.screen='battle';CB.mode='cpu';
  const lcd=cbLcd();lcd.style.padding='6px';
  CB.bossFight=true;
  cbStartBattle(cbMyTeam(),[{seed:B.c.seed,name:B.c.name,rar:4}],'the Mythic','cpu');
  const f=CB.b.B[0];f.max=Math.round(f.max*1.8);f.hp=f.max;f.atk=Math.round(f.atk*1.15); // portal Mythics are extra tough
  CB.b.log=[`🌀 ${B.c.name} wants to fight! Pick a move!`];cbDraw();
}
// back from the boss battle
function huntBossBattleOver(won){
  CB.bossFight=false;CB.b=null;
  setTimeout(()=>{
    huntStart();
    if(!HUNT.boss)return;
    if(won)huntBossDown();else huntBossLeave(`${HUNT.boss.c.name} won the fight and flew back into the portal!`);
  },1800);
}

// 📖 every creature you've caught, rarest first
function huntBookShow(fromHunt){
  if(GB.screen==='hunt')huntStop();
  GB.bookFromHunt=!!fromHunt;if(fromHunt)document.getElementById('gb').classList.add('gb-big');
  const l=document.getElementById('gb-lcd');l.style.padding='6px';
  GB.screen='book';GB.bookTop=0;huntBookDraw();
}
function huntBookBack(){if(GB.bookFromHunt)huntStart();else{GB.screen='menu';gbDraw();}}
function huntBookDraw(){
  const lcd=document.getElementById('gb-lcd');const book=huntBook();
  const by={};book.forEach(c=>{const k=c.name;by[k]=by[k]||{name:c.name,rar:c.rar,n:0};by[k].n++;});
  const list=Object.values(by).sort((a,b)=>b.rar-a.rar||a.name.localeCompare(b.name));
  const counts=RARITY.map((R,i)=>list.filter(x=>x.rar===i).length);
  lcd.innerHTML=`<div style="text-align:center;margin-bottom:3px">📖 CREATURE BOOK (${list.length})</div>`+
    `<div style="font-size:9px;margin-bottom:3px">${RARITY.map((R,i)=>`<span style="color:${R.c};text-shadow:0 0 2px #000">${R.n[0]}${counts[i]}</span>`).join(' · ')}</div>`+
    (list.length?'<div style="height:140px;overflow:auto">'+list.map(c=>{const seed=(book.find(x=>x.name===c.name)||{}).seed;
      return `<div style="display:flex;align-items:center;gap:4px;font-size:11px;padding:1px 0">${seed?`<img src="${cbThumb(seed)}" style="width:24px;height:24px">`:''}<span style="color:${RARITY[c.rar].c};text-shadow:0 0 2px #000">${'★'.repeat(c.rar+1)}</span> ${c.name}${c.n>1?' x'+c.n:''}</div>`;}).join('')+'</div>'
      :'<div style="margin-top:20px;text-align:center">No creatures yet!<br>Go play CREATURE HUNT 🔍</div>')+
    `<button onclick="huntBookBack()" style="position:absolute;bottom:3px;right:4px;padding:1px 6px;border:2px solid #0f380f;background:#8bac0f;color:#0f380f;font:bold 10px 'Courier New',monospace;cursor:pointer">◀ ${GB.bookFromHunt?'BACK TO THE HUNT':'BACK'}</button>`;
}

// ═══ ⚔️ CREATURE BATTLES ═══
// Battle with the creatures you caught: against a CPU, or a friend (make a room, they join it).
// Every creature gets stats and 4 made-up moves from its seed, so it's always the same creature with the same moves.
// Click a move to use it. 🏃 RUN gets you out. With a friend, the one who made the room works out each turn.
const CB={screen:null,pick:[],net:null,code:null,host:false,rooms:{},b:null,thumbs:{},tr:null,openT:null};
function cbStats(seed,rar){
  const r=huntRng((seed^0x9e3779b9)>>>0);
  return {max:Math.round(55+rar*18+r()*20),atk:Math.round(10+rar*4+r()*6),def:Math.round(6+rar*3+r()*5),spd:Math.round(5+rar*3+r()*10)};
}
function cbMoves(seed,rar){
  const r=huntRng((seed^0x51ed27a7)>>>0),pk=a=>a[(r()*a.length)|0];
  const EL=['Fizz','Spore','Glitter','Thunder','Bubble','Shadow','Fire','Frost','Sticky','Cosmic','Pizza','Goo','Sparkle','Mud','Laser','Crystal'];
  const ATK=['Blast','Slam','Bite','Zap','Beam','Kick','Splash','Storm','Chomp','Whirl','Punch','Tackle','Sneeze','Bonk'];
  const kinds=['atk','atk',pk(['atk','heal','buff','shield']),pk(['heal','buff','shield','atk'])];
  return kinds.map((k,i)=>{
    if(k==='atk'){const strong=r()<.35;return {n:pk(EL)+' '+pk(ATK),k,pow:Math.round((strong?32:20)+rar*3+r()*8),acc:strong?.75:.95};}
    if(k==='heal')return {n:pk(['Snack Time','Power Nap','Glow Heal','Big Hug','Juice Box']),k,pow:0,acc:1};
    if(k==='buff')return {n:pk(['Mighty Roar','Battle Dance','Power Up','Charge Up','Pump Up']),k,pow:0,acc:1};
    return {n:pk(['Shell Hide','Bubble Shield','Rock Guard','Leaf Wall','Curl Up']),k,pow:0,acc:1};
  });
}
function cbFighter(c){const s=cbStats(c.seed,c.rar);return {seed:c.seed,name:c.name,rar:c.rar,hp:s.max,...s,moves:cbMoves(c.seed,c.rar),buff:0,shield:0};}
// a little picture of a creature for the battle screen
function cbThumb(seed){
  if(CB.thumbs[seed])return CB.thumbs[seed];
  try{
    if(!CB.tr){CB.tr=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});CB.tr.setSize(96,96);CB.ts=new THREE.Scene();CB.ts.add(new THREE.HemisphereLight(0xffffff,0x445566,1.1));const d=new THREE.DirectionalLight(0xffffff,.8);d.position.set(2,3,4);CB.ts.add(d);CB.tc=new THREE.PerspectiveCamera(35,1,.1,20);}
    const c=huntMakeCreature(seed);c.g.userData.label.visible=false;if(c.g.userData.aura)c.g.userData.aura.visible=false;
    c.g.scale.setScalar(1);c.g.rotation.y=.5;CB.ts.add(c.g);CB.tc.position.set(0,1.1,3.4);CB.tc.lookAt(0,.6,0);
    CB.tr.setClearColor(0,0);CB.tr.render(CB.ts,CB.tc);CB.thumbs[seed]=CB.tr.domElement.toDataURL();CB.ts.remove(c.g);
  }catch(e){CB.thumbs[seed]='';}
  return CB.thumbs[seed];
}
// my caught creatures, one of each (rarest first)
function cbMyCreatures(){const seen={};return huntBook().filter(c=>c.seed&&!seen[c.seed]&&(seen[c.seed]=1)).sort((a,b)=>b.rar-a.rar);}
const cbLcd=()=>document.getElementById('gb-lcd');
const cbBtn=(t,on,st)=>`<button onclick="${on}" style="display:block;width:100%;margin:3px 0;padding:5px 4px;border:2px solid #0f380f;background:#8bac0f;color:#0f380f;font:bold 11px 'Courier New',monospace;cursor:pointer;${st||''}">${t}</button>`;
// ⚔️ menu: CPU or a friend
function cbMenu(){
  if(GB.screen==='hunt')huntStop();
  document.getElementById('gb').classList.add('gb-big'); // (stays big for the battle screen)
  GB.screen='cb';CB.screen='menu';const lcd=cbLcd();lcd.style.padding='6px';
  if(!cbMyCreatures().length){lcd.innerHTML='<div style="text-align:center;margin-top:40px">⚔️ BATTLE<br><br>Catch some creatures first!<br>Go play CREATURE HUNT 🔍</div>'+cbBtn('◀ BACK','cbBack()');return;}
  lcd.innerHTML='<div style="text-align:center;margin-bottom:6px">⚔️ CREATURE BATTLE</div>'+cbBtn('🤖 BATTLE A CPU',"cbPickTeam('cpu')")+cbBtn('👥 BATTLE A FRIEND',"cbPickTeam('friend')")+cbBtn('◀ BACK TO THE HUNT','cbBack()');
}
function cbBack(){cbNetStop();CB.b=null;huntStart();}
// pick up to 3 creatures
function cbPickTeam(mode){
  CB.mode=mode;CB.screen='pick';
  const mine=cbMyCreatures();if(!CB.pick.length||CB.pick.some(s=>!mine.find(c=>c.seed===s)))CB.pick=mine.slice(0,3).map(c=>c.seed);
  const lcd=cbLcd();
  lcd.innerHTML=`<div style="text-align:center;margin-bottom:3px">PICK YOUR TEAM (${CB.pick.length}/3)</div><div style="height:128px;overflow:auto">`+
    mine.map(c=>{const on=CB.pick.includes(c.seed);return `<div onclick="cbToggle(${c.seed})" style="display:flex;align-items:center;gap:4px;padding:1px 2px;cursor:pointer;${on?'background:#0f380f;color:#9bbc0f':''}"><img src="${cbThumb(c.seed)}" style="width:22px;height:22px">${on?'✔':'·'} <span style="color:${RARITY[c.rar].c};text-shadow:0 0 2px #000">${'★'.repeat(c.rar+1)}</span> ${c.name}</div>`;}).join('')+
    '</div>'+cbBtn('✔ READY!','cbReady()','margin-top:4px')+cbBtn('◀ BACK','cbMenu()','padding:2px');
}
function cbToggle(seed){const i=CB.pick.indexOf(seed);if(i>=0)CB.pick.splice(i,1);else if(CB.pick.length<3)CB.pick.push(seed);else{CB.pick.shift();CB.pick.push(seed);}cbPickTeam(CB.mode);}
function cbMyTeam(){const mine=cbMyCreatures();return CB.pick.map(s=>mine.find(c=>c.seed===s)).filter(Boolean).map(c=>({seed:c.seed,name:c.name,rar:c.rar}));}
function cbReady(){
  if(!CB.pick.length){gbMsg('Pick at least 1!');return;}
  if(CB.mode==='cpu'){
    // the CPU makes up its own team, about as strong as yours
    const mine=cbMyTeam(),avg=Math.round(mine.reduce((a,c)=>a+c.rar,0)/mine.length),cpu=[];
    while(cpu.length<mine.length){const s=(Math.random()*4294967295)>>>0,c=huntMakeCreature(s);if(Math.abs(c.rar-avg)<=1)cpu.push({seed:s,name:c.name,rar:c.rar});}
    cbStartBattle(mine,cpu,'CPU','cpu');return;
  }
  cbFriendMenu();
}
// 👥 battling a friend: make a room, or join one
function cbNetStart(){
  if(CB.net)return CB.net;if(!LAN_MODE)return null;
  const p=CB.net=new LanPeer();p.joinRoom('cbl');
  p.on('roommsg',(room,from,d)=>{if(CB.net!==p||!d)return;
    if(room==='cbl'){if(d.open)CB.rooms[from]={code:String(d.code),name:String(d.name||'?').slice(0,16),t:performance.now()};else if(d.closed)delete CB.rooms[from];if(CB.screen==='friend')cbFriendMenu(true);return;}
    if(room==='cb'+CB.code)cbOnMsg(from,d);});
  return p;
}
function cbNetStop(){
  clearInterval(CB.openT);CB.openT=null;
  if(CB.net){try{if(CB.host&&CB.code)CB.net.roomSend('cbl',{closed:1});if(CB.code)CB.net.roomSend('cb'+CB.code,{quit:1});CB.net.destroy();}catch(e){}CB.net=null;}
  CB.code=null;CB.host=false;CB.rooms={};
}
function cbFriendMenu(refresh){
  CB.screen='friend';
  if(!LAN_MODE){cbLcd().innerHTML='<div style="text-align:center;margin-top:30px">Battling a friend needs the LAN server.</div>'+cbBtn('◀ BACK','cbMenu()');return;}
  cbNetStart();
  const now=performance.now(),rooms=Object.entries(CB.rooms).filter(([,r])=>now-r.t<3500);
  cbLcd().innerHTML='<div style="text-align:center;margin-bottom:4px">👥 BATTLE A FRIEND</div>'+cbBtn('➕ MAKE A ROOM','cbMakeRoom()')+
    '<div style="margin:4px 0 2px;font-size:10px">Rooms waiting for you:</div>'+
    (rooms.length?rooms.map(([id,r])=>cbBtn(`⚔️ JOIN ${r.name.toUpperCase()}'S ROOM (${r.code})`,`cbJoin('${r.code}')`)).join(''):'<div style="font-size:10px;opacity:.8">None yet... ask your friend to make one!</div>')+
    cbBtn('◀ BACK','cbNetStop();cbMenu()','padding:2px');
  if(!refresh){clearTimeout(CB.refT);const tick=()=>{if(CB.screen==='friend'){cbFriendMenu(true);CB.refT=setTimeout(tick,1200);}};CB.refT=setTimeout(tick,1200);}
}
function cbMakeRoom(){
  const p=cbNetStart();if(!p)return;
  CB.host=true;CB.code=String(1000+((Math.random()*9000)|0));p.joinRoom('cb'+CB.code);CB.screen='wait';
  const me=tsGetName();
  clearInterval(CB.openT);CB.openT=setInterval(()=>{if(CB.net&&CB.screen==='wait')CB.net.roomSend('cbl',{open:1,code:CB.code,name:me});},1000);
  cbLcd().innerHTML=`<div style="text-align:center;margin-top:24px">⚔️ ROOM <b style="font-size:20px">${CB.code}</b><br><br>Waiting for a friend to join...<br><span style="font-size:10px">(they pick BATTLE A FRIEND and click your room)</span></div>`+cbBtn('✖ CANCEL','cbNetStop();cbMenu()','margin-top:14px');
}
function cbJoin(code){
  const p=cbNetStart();if(!p)return;
  CB.host=false;CB.code=String(code);p.joinRoom('cb'+CB.code);CB.screen='joining';
  cbLcd().innerHTML='<div style="text-align:center;margin-top:50px">Joining room '+code+'...</div>';
  setTimeout(()=>{if(CB.net)CB.net.roomSend('cb'+CB.code,{join:1,name:tsGetName(),team:cbMyTeam()});},400);
}
const cbCleanTeam=t=>(Array.isArray(t)?t:[]).slice(0,3).filter(c=>c&&c.seed).map(c=>({seed:c.seed>>>0,name:String(c.name||'?').slice(0,30),rar:Math.max(0,Math.min(4,c.rar|0))}));
function cbOnMsg(from,d){
  if(d.quit&&CB.b&&!CB.b.over){cbEnd(true,'Your friend ran away! You win! 🏆');return;}
  if(CB.host&&d.join&&CB.screen==='wait'){ // a friend joined my room: start!
    CB.net.roomSend('cbl',{closed:1});clearInterval(CB.openT);
    const opp=cbCleanTeam(d.team);if(!opp.length)return;
    CB.net.roomSend('cb'+CB.code,{start:1,name:tsGetName(),team:cbMyTeam(),you:cbCleanTeam(d.team)});
    cbStartBattle(cbMyTeam(),opp,String(d.name||'Friend').slice(0,16),'host');return;
  }
  if(!CB.host&&d.start&&CB.screen==='joining'){cbStartBattle(cbMyTeam(),cbCleanTeam(d.team),String(d.name||'Friend').slice(0,16),'guest');return;}
  const b=CB.b;if(!b)return;
  if(CB.host&&typeof d.move==='number'&&b.oppMove==null){b.oppMove=d.move|0;cbMaybeResolve();}
  if(!CB.host&&d.res){ // the host worked out the turn (from their side: A = host, B = me)
    const r=d.res;r.B.forEach((h,i)=>{if(b.A[i])b.A[i].hp=h;});r.A.forEach((h,i)=>{if(b.B[i])b.B[i].hp=h;});b.ai=r.bi;b.bi=r.ai;
    b.log=r.log.map(l=>l.replace(/\{A\}/g,b.oppName+"'s").replace(/\{B\}/g,'Your'));b.myMove=null;
    if(r.over)cbEnd(r.winner==='B',r.winner==='B'?'YOU WIN! 🏆':`${b.oppName} won this time!`);else cbDraw();
  }
}
// the battle itself
function cbStartBattle(mine,opp,oppName,mode){
  CB.screen='battle';
  CB.b={A:mine.map(cbFighter),B:opp.map(cbFighter),ai:0,bi:0,oppName,mode,log:[`⚔️ Battle vs ${oppName}! Pick a move!`],myMove:null,oppMove:null,over:false};
  [392,523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.1,'square',.15),i*90));
  cbDraw();
}
function cbDraw(){
  const b=CB.b;if(!b||CB.screen!=='battle')return;
  const me=b.A[b.ai],op=b.B[b.bi];
  const bar=(f)=>`<div style="height:6px;background:#306230;border:1px solid #0f380f"><div style="height:100%;width:${Math.max(0,f.hp/f.max*100)}%;background:${f.hp/f.max>.5?'#2fd12f':f.hp/f.max>.2?'#f0c020':'#e02020'}"></div></div>`;
  const card=(f,team,i,mine)=>`<div style="display:flex;gap:4px;align-items:center;${mine?'flex-direction:row-reverse;text-align:right':''}"><img src="${cbThumb(f.seed)}" style="width:${mine?40:44}px;height:${mine?40:44}px;${mine?'transform:scaleX(-1)':''}"><div style="flex:1;font-size:10px;line-height:1.2"><b>${f.name}</b><br><span style="color:${RARITY[f.rar].c};text-shadow:0 0 2px #000">${'★'.repeat(f.rar+1)} ${RARITY[f.rar].n}</span> ${team.map((x,j)=>x.hp>0?(j===i?'●':'○'):'✖').join('')}<br>${bar(f)}<span style="font-size:9px">${Math.max(0,f.hp)}/${f.max} HP${f.buff?' 💪'+f.buff:''}${f.shield?' 🛡️':''}</span></div></div>`;
  const kindIc={atk:'⚔️',heal:'💚',buff:'💪',shield:'🛡️'};
  cbLcd().innerHTML=card(op,b.B,b.bi,false)+card(me,b.A,b.ai,true)+
    `<div style="font-size:9px;min-height:22px;margin:2px 0;line-height:1.15">${b.log.slice(-2).join('<br>')}</div>`+
    (b.myMove!=null?'<div style="text-align:center;font-size:11px;margin-top:6px">Waiting for '+b.oppName+'...</div>':
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:3px">${me.moves.map((m,i)=>`<button onclick="cbChoose(${i})" style="padding:3px 2px;border:2px solid #0f380f;background:#8bac0f;color:#0f380f;font:bold 9px 'Courier New',monospace;cursor:pointer;line-height:1.1">${kindIc[m.k]} ${m.n}${m.k==='atk'?'<br><span style="font-size:8px">PWR '+m.pow+'</span>':''}</button>`).join('')}</div>`)+
    `<button onclick="cbRun()" style="position:absolute;top:4px;right:4px;padding:1px 5px;border:1px solid #0f380f;background:#9bbc0f;color:#0f380f;font:bold 9px 'Courier New',monospace;cursor:pointer">🏃 RUN</button>`;
}
function cbChoose(i){
  const b=CB.b;if(!b||b.over||b.myMove!=null)return;
  b.myMove=i;beep(880,.05,'square',.1);
  if(b.mode==='cpu'){b.oppMove=cbCpuPick(b.B[b.bi],b.A[b.ai]);cbResolve();return;}
  if(b.mode==='guest'){CB.net.roomSend('cb'+CB.code,{move:i});cbDraw();return;}
  cbMaybeResolve();
}
function cbCpuPick(me,foe){
  const ms=me.moves;
  if(me.hp<me.max*.35){const h=ms.findIndex(m=>m.k==='heal');if(h>=0&&Math.random()<.7)return h;}
  const atks=ms.map((m,i)=>[m,i]).filter(([m])=>m.k==='atk');
  if(Math.random()<.75&&atks.length)return atks.sort((a,b)=>b[0].pow*b[0].acc-a[0].pow*a[0].acc)[Math.random()<.7?0:atks.length-1][1];
  return (Math.random()*ms.length)|0;
}
function cbMaybeResolve(){const b=CB.b;if(b.myMove!=null&&b.oppMove!=null)cbResolve();else cbDraw();}
// work out a turn: the faster creature goes first
function cbResolve(){
  const b=CB.b,log=[],host=b.mode==='host';
  const nameOf=(side,f)=>host?`{${side}} ${f.name}`:(side==='A'?'Your ':b.oppName+"'s ")+f.name;
  const acts=[['A',b.A[b.ai],b.A[b.ai].moves[b.myMove],'B'],['B',b.B[b.bi],b.B[b.bi].moves[b.oppMove],'A']]
    .sort((x,y)=>y[1].spd-x[1].spd||Math.random()-.5);
  for(const [side,f,m,other] of acts){
    if(f.hp<=0||!m)continue;
    const foe=other==='A'?b.A[b.ai]:b.B[b.bi];if(foe.hp<=0)continue;
    if(m.k==='atk'){
      if(Math.random()>m.acc){log.push(`${nameOf(side,f)} used ${m.n}... and missed!`);continue;}
      let dmg=m.pow*(f.atk/(f.atk+foe.def))*2*(.85+Math.random()*.3)*(1+f.buff*.3);
      if(foe.shield){dmg*=.4;foe.shield=0;}
      dmg=Math.max(1,Math.round(dmg));foe.hp=Math.max(0,foe.hp-dmg);
      log.push(`${nameOf(side,f)} used ${m.n}! -${dmg}${foe.hp<=0?' · '+foe.name+' fainted!':''}`);
    } else if(m.k==='heal'){const h=Math.round(f.max*(.25+Math.random()*.1));f.hp=Math.min(f.max,f.hp+h);log.push(`${nameOf(side,f)} used ${m.n}! +${h} HP`);}
    else if(m.k==='buff'){f.buff=Math.min(2,f.buff+1);log.push(`${nameOf(side,f)} used ${m.n}! Attack up!`);}
    else{f.shield=1;log.push(`${nameOf(side,f)} used ${m.n}! Shield up!`);}
  }
  // fainted? send out the next one
  const next=(team,i)=>{if(team[i].hp>0)return i;const n=team.findIndex(x=>x.hp>0);return n;};
  const ai=next(b.A,b.ai),bi=next(b.B,b.bi);
  if(ai>=0&&ai!==b.ai)log.push(`${nameOf('A',b.A[ai])} jumps in!`);
  if(bi>=0&&bi!==b.bi)log.push(`${nameOf('B',b.B[bi])} jumps in!`);
  b.ai=Math.max(0,ai);b.bi=Math.max(0,bi);b.myMove=null;b.oppMove=null;
  const over=ai<0||bi<0,winner=bi<0?'A':ai<0?'B':null;
  if(host){
    CB.net.roomSend('cb'+CB.code,{res:{A:b.A.map(f=>f.hp),B:b.B.map(f=>f.hp),ai:b.ai,bi:b.bi,log,over,winner}});
    b.log=log.map(l=>l.replace(/\{A\}/g,'Your').replace(/\{B\}/g,b.oppName+"'s"));
  } else b.log=log;
  beep(over?(winner==='A'?1047:200):440,.08,'square',.12);
  if(over)cbEnd(winner==='A',winner==='A'?'YOU WIN! 🏆':`${b.oppName} won this time!`);else cbDraw();
}
function cbEnd(won,msg){
  const b=CB.b;if(!b)return;b.over=true;
  if(won)[523,659,784,1047,1319].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.2),i*100));else[330,262,196].forEach((f,i)=>setTimeout(()=>beep(f,.2,'sine',.15),i*160));
  if(CB.bossFight){ // 🌀 the portal Mythic: back to the meadow
    cbLcd().innerHTML=`<div style="text-align:center;margin-top:44px;font-size:14px">${won?`💫 YOU BEAT IT!<br><br>It's falling down...<br>GET READY TO THROW!`:'💨 The Mythic won...<br><br>It\'s flying back<br>into the portal!'}</div>`;
    huntBossBattleOver(won);return;
  }
  cbLcd().innerHTML=`<div style="text-align:center;margin-top:30px;font-size:16px">${won?'🏆':'💫'}<br>${msg}</div><div style="font-size:9px;text-align:center;margin:8px 0">${b.log.slice(-2).join('<br>')}</div>`+cbBtn('⚔️ BATTLE AGAIN','cbNetStop();cbMenu()')+cbBtn('🔍 BACK TO THE HUNT','cbBack()');
  if(b.mode!=='cpu')setTimeout(()=>{if(CB.b===b)cbNetStop();},500);
}
function cbRun(){
  const b=CB.b;if(!b||b.over)return;
  if(b.mode!=='cpu'&&CB.net)CB.net.roomSend('cb'+CB.code,{quit:1});
  b.over=true;beep(300,.1,'square',.1);gbMsg('🏃 You got away safely!');
  if(CB.bossFight){huntBossBattleOver(false);return;} // (the Mythic goes back into its portal)
  CB.b=null;cbNetStop();setTimeout(cbMenu,300);
}

// 🐍 Snake on the little green screen
function gbSnake(){
  GB.screen='snake';
  const lcd=document.getElementById('gb-lcd');lcd.innerHTML='<canvas id="gb-cv" width="160" height="160" style="width:100%;height:100%;image-rendering:pixelated"></canvas>';
  GB.snake={body:[[8,8],[7,8],[6,8]],dir:[1,0],next:[1,0],food:[12,8],score:0,over:false,t:0};
  clearInterval(GB.snakeTimer);GB.snakeTimer=setInterval(gbSnakeStep,130);gbSnakeDraw();
}
function gbSnakeKey(k){
  const s=GB.snake;if(!s)return;
  const d={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[k];
  if(d&&!(d[0]===-s.dir[0]&&d[1]===-s.dir[1]))s.next=d;
  if(k==='a'&&s.over)gbSnake();
  if(k==='b'){clearInterval(GB.snakeTimer);GB.snake=null;GB.screen='menu';gbDraw();}
}
function gbSnakeStep(){
  const s=GB.snake;if(!s||!GB.open){clearInterval(GB.snakeTimer);return;}if(s.over)return;
  s.dir=s.next;const h=[(s.body[0][0]+s.dir[0]+16)%16,(s.body[0][1]+s.dir[1]+16)%16];
  if(s.body.some(p=>p[0]===h[0]&&p[1]===h[1])){s.over=true;beep(150,.3,'square',.15);gbSnakeDraw();return;}
  s.body.unshift(h);
  if(h[0]===s.food[0]&&h[1]===s.food[1]){s.score++;beep(1200,.05,'square',.1);do{s.food=[(Math.random()*16)|0,(Math.random()*16)|0];}while(s.body.some(p=>p[0]===s.food[0]&&p[1]===s.food[1]));}
  else s.body.pop();
  gbSnakeDraw();
}
function gbSnakeDraw(){
  const cv=document.getElementById('gb-cv');if(!cv||!GB.snake)return;const g=cv.getContext('2d'),s=GB.snake;
  g.fillStyle='#9bbc0f';g.fillRect(0,0,160,160);
  g.fillStyle='#306230';g.fillRect(s.food[0]*10+2,s.food[1]*10+2,6,6);
  g.fillStyle='#0f380f';s.body.forEach(([x,y],i)=>g.fillRect(x*10+(i?1:0),y*10+(i?1:0),i?8:10,i?8:10));
  g.font='bold 10px monospace';g.fillText('SCORE '+s.score,4,10);
  if(s.over){g.fillStyle='rgba(15,56,15,.85)';g.fillRect(20,60,120,40);g.fillStyle='#9bbc0f';g.fillText('GAME OVER',52,78);g.fillText('A = again  B = back',26,92);}
}
setTimeout(function gbSetup(){
  gbBuild();
  // only the owner sees the 🎮 button
  setInterval(()=>{
    const b=document.getElementById('gb-btn');if(b)b.style.display=isMeOwner()?'block':'none';if(GB.open&&!isMeOwner())gbToggle(false);
    const ps=document.getElementById('tsPlaySpaceBtn');if(ps)ps.style.display=playAllowed(tsGetName())?'':'none'; // 🎪 only the owner and Jay see the Play Space button
  },500);
  addEventListener('keydown',e=>{
    if(/INPUT|TEXTAREA/.test((document.activeElement||{}).tagName||''))return;
    if((e.code==='Digit4'||e.code==='Numpad4')&&!e.repeat&&isMeOwner()){e.preventDefault();e.stopImmediatePropagation();gbToggle();return;} // 4 pulls out the Keevy Boy
    if(!GB.open)return;
    if(GB.screen==='hunt'){ // 🔍 Creature Hunt: hold keys to walk and look around
      const h={ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',KeyQ:'lookup',KeyE:'lookdown'}[e.code];
      if(h){e.preventDefault();e.stopImmediatePropagation();GB.hk[h]=true;return;}
    }
    const k={ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',Enter:'a',KeyX:'a',Space:'a',Backspace:'b',KeyZ:'b',Escape:'b'}[e.code];
    if(k){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat||GB.screen==='menu')gbKey(k);}
  },true);
  addEventListener('keyup',e=>{
    if(!GB.open||GB.screen!=='hunt')return;
    const h={ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',KeyQ:'lookup',KeyE:'lookdown'}[e.code];
    if(h){GB.hk[h]=false;e.stopImmediatePropagation();}
  },true);
},0);

// ═══ VOICE CHAT ═══
// 🎤 VOICE CHAT and 🎧 HEAR OTHERS buttons stay on screen everywhere. A red X means it's off.
// You only talk with the people you're actually playing with: the same server / lobby (host, guards, animatronics),
// or everyone in the Owner's Cave. Nobody can talk on the title screen.
// Sound goes through the LAN server: 16 kHz, 8-bit mu-law, and only while you're actually making noise.
const VC={mic:false,hear:true,peer:null,room:null,ctx:null,out:null,stream:null,src:null,proc:null,heads:{},talk:{},lastLoud:0};
try{VC.hear=localStorage.getItem('keevys_hear')!=='0';}catch(e){}
const VC_RATE=16000,MU_DEC=new Float32Array(256);
for(let b=0;b<256;b++){const m=(b&127)/127;MU_DEC[b]=(b&128?-1:1)*(Math.pow(256,m)-1)/255;}
function muEnc(x){x=x<-1?-1:x>1?1:x;return (x<0?128:0)|Math.round(Math.log(1+255*Math.abs(x))/Math.log(256)*127);}
function vcHash(s){let h=5381;for(let i=0;i<s.length;i++)h=((h*33)^s.charCodeAt(i))>>>0;return h.toString(36);}
// who you're playing with right now (null = nobody: title screen, solo, not on the LAN)
function vcGroup(){
  if(!LAN_MODE)return null;
  if(caveActive)return 'cave';
  const ts=document.getElementById('title-screen');
  if(ts&&getComputedStyle(ts).display!=='none'&&!lobbyActive)return null;
  if(MODE==='host'||lobbyIsHost)return mpPeer&&mpPeer.id&&Object.keys(mpClients||{}).length?mpPeer.id:null;
  if(mpHostConn&&mpHostConn.open!==false)return mpHostConn.peer||null;
  return null;
}
function vcCtx(){
  // share the game's own sound system: it's already unlocked by the clicks and key presses you make while playing
  if(!VC.ctx){try{VC.ctx=getAC();}catch(e){return null;}VC.out=VC.ctx.createGain();VC.out.gain.value=1.6;VC.out.connect(VC.ctx.destination);}
  if(VC.ctx.state==='suspended')VC.ctx.resume().catch(()=>{});
  return VC.ctx;
}
function vcPeer(){
  const p=VC.peer=new LanPeer();
  p.on('roommsg',(room,from,d)=>{if(VC.peer===p&&room===VC.room)vcIn(from,d);});
  p.on('roomleave',(room,from)=>{delete VC.heads[from];delete VC.talk[from];});
  p.on('error',()=>{});
}
function vcTick(){
  const g=vcGroup(),want=g&&(VC.mic||VC.hear)?'v'+vcHash(g):null;
  if(want!==VC.room){
    if(VC.peer&&VC.room)VC.peer.leaveRoom(VC.room);
    VC.room=want;VC.heads={};VC.talk={};
    if(want){if(!VC.peer)vcPeer();VC.peer.joinRoom(want);}
    else if(VC.peer){try{VC.peer.destroy();}catch(e){}VC.peer=null;}
  }
}
function vcCapture(buf,rate){
  if(!VC.mic||!VC.room||!VC.peer)return;
  let sum=0;for(let i=0;i<buf.length;i++)sum+=buf[i]*buf[i];
  const now=performance.now();
  if(Math.sqrt(sum/buf.length)>.012)VC.lastLoud=now;
  if(now-VC.lastLoud>400)return; // quiet: send nothing
  const step=rate/VC_RATE,n=Math.floor(buf.length/step);let s='';
  for(let i=0;i<n;i++){const a=Math.floor(i*step),b=Math.max(a+1,Math.floor((i+1)*step));let v=0;for(let k=a;k<b;k++)v+=buf[k];s+=String.fromCharCode(muEnc(v/(b-a)));}
  VC.peer.roomSend(VC.room,{vc:1,n:String(MY_NAME||tsGetName()).slice(0,16),a:btoa(s)});
}
function vcIn(from,d){
  if(!d||d.vc!==1||typeof d.a!=='string')return;
  VC.talk[from]={n:String(d.n||'Someone').slice(0,16),t:performance.now()};
  if(!VC.hear)return;
  const ctx=vcCtx();if(!ctx)return;
  if(ctx.state!=='running'){vcSoundBlocked();return;}
  let raw;try{raw=atob(d.a);}catch(e){return;}
  const n=raw.length;if(!n||n>8000)return;
  const ab=ctx.createBuffer(1,n,VC_RATE),ch=ab.getChannelData(0);
  for(let i=0;i<n;i++)ch[i]=MU_DEC[raw.charCodeAt(i)];
  const src=ctx.createBufferSource();src.buffer=ab;src.connect(VC.out);
  let at=VC.heads[from]||0;const now=ctx.currentTime;
  if(at<now+.02||at>now+.6)at=now+.12; // a tiny cushion so it doesn't crackle; skip ahead if it falls behind
  src.start(at);VC.heads[from]=at+ab.duration;
}
// someone is talking but the browser hasn't unlocked sound yet (you haven't clicked or pressed a key on this page)
let vcBlockedT=0;
function vcSoundBlocked(){const n=performance.now();if(n-vcBlockedT<8000)return;vcBlockedT=n;toast('🔊 Someone is talking! Click anywhere (or press any key) to hear them.',4000);}
async function vcMicOn(){
  if(!window.isSecureContext||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
    if(LAN_MODE&&location.protocol==='http:'){
      if(confirm('🎤 Voice chat needs the secure version of the game (browsers only allow the microphone there).\n\nGo there now? If you see a warning, click "Advanced" and then "Continue".'))
        location.href='https://'+location.hostname+':8443'+location.pathname+'#voice';
    } else toast('🎤 Voice chat works when you play on the LAN server.',3500);
    return false;
  }
  try{VC.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});}
  catch(e){
    const n=e&&e.name;
    toast(n==='NotFoundError'||n==='OverconstrainedError'?'🎤 No microphone found. Plug in a mic or headset, then press VOICE CHAT again.'
      :n==='NotReadableError'?'🎤 Another app is using your microphone (Discord, Zoom...). Close it, then press VOICE CHAT again.'
      :'🎤 The microphone is blocked. Click the 🔒 or 🎤 icon at the left of the address bar, set Microphone to Allow, then press VOICE CHAT again.',7000);
    return false;
  }
  const ctx=vcCtx();if(!ctx)return false;
  VC.src=ctx.createMediaStreamSource(VC.stream);
  VC.proc=ctx.createScriptProcessor(2048,1,1);
  VC.proc.onaudioprocess=e=>vcCapture(e.inputBuffer.getChannelData(0),ctx.sampleRate);
  const silent=ctx.createGain();silent.gain.value=0; // the processor must be connected to run, but you don't hear yourself
  VC.src.connect(VC.proc);VC.proc.connect(silent);silent.connect(ctx.destination);
  return true;
}
function vcMicOff(){
  try{if(VC.proc)VC.proc.disconnect();if(VC.src)VC.src.disconnect();}catch(e){}
  VC.proc=VC.src=null;
  if(VC.stream){VC.stream.getTracks().forEach(t=>t.stop());VC.stream=null;}
}
let vcBusy=false;
async function vcToggleMic(){
  if(vcBusy)return;vcBusy=true;
  try{
    if(VC.mic){VC.mic=false;vcMicOff();toast('🎤 Muted. Nobody can hear you.',1800);}
    else if(await vcMicOn()){VC.mic=true;toast(vcGroup()?'🎤 Mic on! The people you\'re playing with can hear you. (V = mute)':'🎤 Mic on! You can talk once you\'re playing with other people.',3000);}
  }finally{vcBusy=false;}
  vcTick();vcUI();
}
function vcToggleHear(){
  VC.hear=!VC.hear;try{localStorage.setItem('keevys_hear',VC.hear?'1':'0');}catch(e){}
  if(VC.hear)vcCtx();else VC.heads={};
  toast(VC.hear?'🎧 You can hear the people you\'re playing with.':'🎧 Sound off. You can\'t hear anyone.',2000);
  vcTick();vcUI();
}
function vcUI(){
  const m=document.getElementById('vc-mic'),h=document.getElementById('vc-hear');if(!m)return;
  const now=performance.now();
  m.classList.toggle('off',!VC.mic);h.classList.toggle('off',!VC.hear);
  m.classList.toggle('live',VC.mic&&!!VC.room&&now-VC.lastLoud<300);
  const g=!!vcGroup();
  m.title=VC.mic?'Mic on: click to mute (V)':'Muted: click to talk (V)';
  h.title=VC.hear?'Hearing others: click to stop':'Not hearing others: click to listen';
  document.getElementById('vc-bar').classList.toggle('alone',!g);
  const who=document.getElementById('vc-who');who.textContent='';
  if(VC.mic&&!g){const d=document.createElement('div');d.className='vc-note';d.textContent=LAN_MODE?'Nobody to talk to here. Join a game with other players!':'Voice chat works on the LAN server.';who.appendChild(d);}
  else if(VC.mic&&g&&VC.room&&!Object.keys(VC.talk).length&&now-VC.lastLoud>3000){const d=document.createElement('div');d.className='vc-note';d.textContent='🎤 Mic on: talk!';who.appendChild(d);}
  if(VC.hear)for(const k in VC.talk){const x=VC.talk[k];if(now-x.t>500)continue;const d=document.createElement('div');d.textContent='🔊 '+x.n;who.appendChild(d);}
}
setTimeout(function vcSetup(){ // after the whole script has loaded
  const css=document.createElement('style');
  css.textContent=`#vc-bar{position:fixed;left:10px;top:50%;transform:translateY(-50%);z-index:2147483000;display:flex;flex-direction:column;gap:8px;align-items:flex-start;user-select:none;-webkit-user-select:none}
.vc-b{position:relative;width:70px;height:62px;border-radius:14px;border:2px solid rgba(120,255,160,.75);background:rgba(10,30,18,.78);color:#dfffe8;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font:bold 9px monospace;letter-spacing:.5px;padding:0;box-shadow:0 0 10px rgba(80,255,140,.25)}
.vc-b .vc-ic{position:relative;font-size:24px;line-height:1}
.vc-b.off{border-color:rgba(255,80,80,.7);background:rgba(35,8,8,.78);color:#ffd0d0;box-shadow:none}
.vc-b.off .vc-ic::before,.vc-b.off .vc-ic::after{content:'';position:absolute;left:-4px;right:-4px;top:50%;height:4px;margin-top:-2px;border-radius:2px;background:#ff2a2a;box-shadow:0 0 3px #000}
.vc-b.off .vc-ic::before{transform:rotate(45deg)}.vc-b.off .vc-ic::after{transform:rotate(-45deg)}
.vc-b.live{box-shadow:0 0 16px 4px rgba(80,255,140,.8)}
.vc-b:hover{filter:brightness(1.2)}
#vc-bar.alone .vc-b{opacity:.6}
#vc-who{font:bold 12px monospace;color:#9effc0;text-shadow:0 0 4px #000,0 0 2px #000;max-width:160px}
#vc-who .vc-note{font-size:10px;color:#ccc;opacity:.85}
.vc-b .vc-key{position:absolute;top:2px;right:4px;font-size:9px;opacity:.75}`;
  document.head.appendChild(css);
  const bar=document.createElement('div');bar.id='vc-bar';
  bar.innerHTML='<button class="vc-b off" id="vc-mic"><span class="vc-key">V</span><span class="vc-ic">🎤</span>VOICE CHAT</button><button class="vc-b" id="vc-hear"><span class="vc-key">N</span><span class="vc-ic">🎧</span>HEAR OTHERS</button><div id="vc-who"></div>';
  document.body.appendChild(bar);
  ['mousedown','pointerdown','touchstart','click'].forEach(ev=>bar.addEventListener(ev,e=>e.stopPropagation()));
  document.getElementById('vc-mic').addEventListener('click',e=>{e.preventDefault();vcToggleMic();e.currentTarget.blur();});
  document.getElementById('vc-hear').addEventListener('click',e=>{e.preventDefault();vcToggleHear();e.currentTarget.blur();});
  // V = mic, N = hear others (handy in-game, where the mouse is locked and you can't click the buttons)
  addEventListener('keydown',e=>{if(e.repeat||/INPUT|TEXTAREA/.test((document.activeElement||{}).tagName||''))return;if(e.code==='KeyV')vcToggleMic();else if(e.code==='KeyN')vcToggleHear();});
  if(location.hash==='#voice'){history.replaceState(null,'',location.pathname);setTimeout(()=>toast('🎤 You\'re on the voice chat version! Press VOICE CHAT (or V) to turn your mic on.',6000),1500);}
  // browsers only start sound after you click or press a key on the page: wake it up on any of those
  const wake=()=>{try{const c=vcCtx();if(c&&c.state==='suspended')c.resume().catch(()=>{});}catch(e){}};
  ['pointerdown','keydown','touchstart','mousedown'].forEach(ev=>addEventListener(ev,wake,true));
  setInterval(vcTick,600);setInterval(vcUI,150);vcUI();
},0);

// ═══════════ CO-OP ═══════════
// The host runs the one real night; guards send their position/actions and receive the shared state.
let coopGuardsMap={};   // host: remote guards by peer id
let coopRemote={};      // clients: teammates from the host's state (host appears as pid 'host')
let coopAvatars={},coopTagEls={},coopBubbles={};
let coopTimer=null,coopReviveT=0,coopHudT=0,coopChatT=0,teamBonus=null;
const COOP_CHAT=[null,'👋 HI TEAM!','🏃 RUN!','🚪 CLOSE THE DOOR!','⚡ BATTERY OVER HERE!'];
const coopEsc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function coopClient(){return MODE==='client'&&!!mpHostConn&&mpHostConn.open&&S.running;}
function coopActive(){return MODE==='host'?Object.keys(coopGuardsMap).length>0:coopClient();}
function myPid(){return MODE==='host'?'host':(mpPeer&&mpPeer.id)||'me';}
function localGuard(){
  return {pid:myPid(),local:true,name:MY_NAME||'You',x:P.x,z:P.z,yaw:P.yaw,flash:P.flash,camUp:!!S.camUp,cam:S.activeCam,downed:!!S.downed,hp:playerHP,costume:wornCostume(),pet:wornPet(),mount:S.mounted?1:0,bgun:gunOnBird()?1:0,fly:+flyH.toFixed(2),inv:S.invis?1:0,sk:skyMe(),acc:myAcc(),rk:+rocketH.toFixed(2),gh:S.ghost?1:0,hy:BT&&!BT.dead?+BT.hy.toFixed(2):0,cr:CR&&CR.id||'',ko:CR&&CR.ko?1:0,gb:GB.open?1:0,gw:GS_WATCH?1:0,sp:INF&&INF.mine&&INF.burst?[+INF.x.toFixed(2),+INF.z.toFixed(2),+INF.goal.toFixed(2)]:0};
}
function guards(){
  const list=isAnimatronicPlayer?[]:[localGuard()];
  if(MODE==='host')list.push(...Object.values(coopGuardsMap));
  return list;
}
function coopTeamList(){return [localGuard(),...Object.values(coopRemote)];}
function coopSend(pid,msg){const c=mpClients[pid];if(c)try{c.conn.send(msg);}catch(e){}}
function coopToHost(msg){if(mpHostConn&&mpHostConn.open)try{mpHostConn.send(msg);}catch(e){}}
function coopToastAll(msg,pid){toast(msg,3000);mpBroadcast({type:'COOP_TOAST',msg,pid});}

function coopStart(){
  coopStop();
  coopTimer=true;
}
function coopNetTick(){
  if(!coopTimer||!S.running)return;
  if(MODE==='host')coopBroadcastState();
  else if(MODE==='client')coopSendPos();
}
// Browsers pause requestAnimationFrame (and slow normal timers) when a tab is hidden or covered.
// A worker's timer keeps ticking, so the host's night keeps running and network updates keep flowing.
let bgTicker=null,bgLast=performance.now(),bgNetAcc=0,lastFrameAt=0;
function bgTick(){
  const now=performance.now(),dt=Math.min(.1,(now-bgLast)/1000);bgLast=now;
  bgNetAcc+=dt;if(bgNetAcc>=.1){bgNetAcc=0;coopNetTick();}
  if(now-lastFrameAt>1000&&MODE==='host'&&S.running&&!lobbyActive&&clock){
    const d=Math.min(.1,clock.getDelta());
    update(d);coopUpdate(d);
  }
}
try{
  bgTicker=new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'],{type:'text/javascript'})));
  bgTicker.onmessage=bgTick;
}catch(e){bgTicker=setInterval(bgTick,50);}
function coopStop(){
  coopTimer=null;
  for(const av of Object.values(coopAvatars))scene&&scene.remove(av);
  for(const el of Object.values(coopTagEls))el.remove();
  for(const pid in teamPets)removePet(teamPets[pid]);
  teamPets={};
  for(const pid in coopBirds){if(scene)scene.remove(coopBirds[pid]);delete coopBirds[pid];}
  coopAvatars={};coopTagEls={};coopBubbles={};coopGuardsMap={};coopRemote={};coopReviveT=0;
  document.getElementById('coop-hud').style.display='none';
  document.getElementById('downed-overlay').style.display='none';
}
function coopSendPos(){if(MODE==='client'&&!isAnimatronicPlayer)coopToHost({type:'COOP_POS',...localGuard(),by:S.downBy});}

// ── The shared world: open secret walls, the escape keys, the Boss's quest, Mil-Mil's box and Leetrap ──
// The host sends this with every co-op update; everyone else's game copies it, so the whole team plays in one world.
function worldState(){
  const l=S.leetrap,m=S.milmil,b=S.boss;
  return {
    sec:SECRETS.filter(s=>grid[s.r][s.c]===0).map(s=>s.id),
    k:keyItems.map(k=>[+k.x.toFixed(2),+k.z.toFixed(2),k.got?1:0,k.room,k.secret?1:0]),kf:keysFound,
    b:b?{s:b.stage,f:b.found,t:BQ.tapes.map(t=>[t.x,t.z,t.got?1:0])}:null,
    m:m?[m.x,m.z,m.cranks,m.popT>=0?1:0,m.done?1:0]:null,
    sky:skyNetState(),
    gm:S.gm||'normal',inf:INF?[+INF.t.toFixed(1),+INF.x.toFixed(2),+INF.z.toFixed(2),+INF.goal.toFixed(2),INF.moving?1:0,INF.it||'',INF.rileyDead?1:0,+INF.rx.toFixed(2),+INF.rz.toFixed(2),+INF.ryaw.toFixed(2)]:null,
    hat:HAT?[+HAT.x.toFixed(2),+HAT.z.toFixed(2),Math.round(HAT.left),HAT.state]:null,
    soul:SOUL?[SOUL.killer||'',+SOUL.x.toFixed(2),+SOUL.z.toFixed(2),+SOUL.yaw.toFixed(2),+SOUL.t.toFixed(1)]:null,
    bt:btNetState(),cr:crNetState(),gs:GS&&GS.snap||null,
    l:l?[l.mode,+l.x.toFixed(2),+l.z.toFixed(2),+(l.head||0).toFixed(2),l.moving?1:0,+(l.wake||0).toFixed(1),l.stun>0?1:0]:null
  };
}
function applyWorld(w){
  if(!w||!S.running)return;
  // play the host's mode, and follow the host's spider
  if(w.gm&&w.gm!==S.gm&&MODE!=='host'){modeCleanup();S.gm=w.gm;modeNightUI();modeBegin(Array.isArray(w.inf)?w.inf[0]:0);}
  if(INF&&Array.isArray(w.inf)){
    if(Math.abs(w.inf[0]-INF.t)>1.5)INF.t=w.inf[0];INF.net=w.inf;
    if(w.inf[5]&&!INF.it)INF.it=String(w.inf[5]); // who got sick
    INF.rileyDead=!!w.inf[6];if(w.inf[7]!=null){INF.rx=w.inf[7];INF.rz=w.inf[8];INF.ryaw=w.inf[9];}
  }
  if(HAT&&Array.isArray(w.hat)){HAT.x=w.hat[0];HAT.z=w.hat[1];HAT.left=w.hat[2];HAT.placed=true;}
  if(SOUL&&Array.isArray(w.soul)){SOUL.killer=w.soul[0]||null;SOUL.net=w.soul;if(Math.abs(w.soul[4]-SOUL.t)>1.5)SOUL.t=w.soul[4];}
  if(BT&&w.bt){BT.net=w.bt;BT.netAt=performance.now();}
  if(CR&&w.cr)CR.net=w.cr;
  if(GS&&w.gs)GS.net=w.gs;
  (w.sec||[]).forEach(id=>openSecretWall(SECRETS.find(s=>s.id===id)));
  // keys: use the host's hiding spots, and the team's shared count
  if(Array.isArray(w.k)){
    const same=w.k.length===keyItems.length&&w.k.every((a,i)=>Math.abs(a[0]-keyItems[i].x)<.01&&Math.abs(a[1]-keyItems[i].z)<.01);
    if(!same){
      keyItems.forEach(it=>scene.remove(it.mesh));
      keyItems=w.k.map(a=>{const m=buildKeyModel();m.position.set(a[0],.03+floorH(a[0],a[1]),a[1]);m.userData.spin.rotation.z=Math.random()*6;if(!a[2])scene.add(m);
        return {x:a[0],z:a[1],room:a[3],secret:!!a[4],mesh:m,got:!!a[2],ph:Math.random()*6,twT:4+Math.random()*8};});
    }else w.k.forEach((a,i)=>{const it=keyItems[i];if(a[2]&&!it.got){it.got=true;scene.remove(it.mesh);}});
    if(keysFound!==w.kf){keysFound=w.kf;keyHud();}
  }
  // the Boss's quest and his tapes
  if(w.b&&S.boss){
    const b=S.boss;if(!BQ.cut)b.stage=w.b.s;b.found=w.b.f;
    const t=w.b.t||[],same=t.length===BQ.tapes.length&&t.every((a,i)=>a[0]===BQ.tapes[i].x&&a[1]===BQ.tapes[i].z);
    if(!same){BQ.tapes.forEach(tp=>scene.remove(tp.mesh));BQ.tapes=t.map(a=>{const m=tapeModel();m.position.set(a[0],.8,a[1]);if(!a[2])scene.add(m);return {x:a[0],z:a[1],mesh:m,got:!!a[2]};});}
    else t.forEach((a,i)=>{if(a[2]&&!BQ.tapes[i].got){BQ.tapes[i].got=true;scene.remove(BQ.tapes[i].mesh);}});
    if(BQ.mark)BQ.mark.visible=b.stage!=='done';
  }
  // Giant Keevy up in the clouds
  if(w.sky&&BQ.sky){const a=w.sky;BQ.sky.net={bx:a[0],bz:a[1],bhead:a[2],bhp:a[3],swing:!!a[4],angry:!!a[5]};BQ.sky.netT=0;}
  // Mil-Mil's box
  if(w.m&&S.milmil){const m=S.milmil;m.x=w.m[0];m.z=w.m[1];m.cranks=w.m[2];if(w.m[3]&&m.popT<0&&!m.done)m.popT=0;if(w.m[4]&&m.popT<0)m.done=true;}
  // Leetrap (slides smoothly to where the host says he is)
  if(w.l&&S.leetrap){const l=S.leetrap;l.mode=w.l[0];l.nx=w.l[1];l.nz=w.l[2];l.head=w.l[3];l.moving=!!w.l[4];l.wake=w.l[5];l.stun=w.l[6]?1:0;
    if(Math.hypot(l.x-l.nx,l.z-l.nz)>4){l.x=l.nx;l.z=l.nz;}}
}
// host: a teammate did something in the shared world
function worldAct(pid,d){
  const g=coopGuardsMap[pid];if(!g||!S.running)return;
  if(d.a==='secret'){const s=SECRETS.find(x=>x.id===d.id);if(openSecretWall(s))coopToastAll(`🔍 ${g.name} opened a secret room: ${s.name}!`,pid);}
  else if(d.a==='key'){
    const it=keyItems[+d.i];if(!it||it.got)return;
    it.got=true;scene.remove(it.mesh);keysFound++;keyHud();
    coopToastAll(keysFound>=6?`🔑 ${g.name} found the last key! ALL 6 KEYS! Get to the gate in the PARKING LOT and ESCAPE!`:`🔑 ${g.name} found a key in the ${it.room}! (${keysFound}/6)`,pid);
  }
  else if(d.a==='tape')bossTapeFound(BQ.tapes[+d.i],g);
  else if(d.a==='boss'){if(!g.downed&&S.boss)bossTalk(g);}
  else if(d.a==='crank')milmilCrank(g);
  else if(d.a==='button'){if(!g.downed)bossButton(g);}
  else if(d.a==='skyhit'){const s=BQ.sky;if(s&&s.phase==='fight')skyHitBoss(Math.max(0,Math.min(10,+d.d||0)),g.name);}
  else if(d.a==='lthit'){const l=S.leetrap;if(l&&l.mode!=='sleep'&&l.mode!=='gone')l.stun=3;}
}
// teammate: the host is telling just you something
function worldEvt(d){
  if(d.e==='blackout')leetrapBlackout();
  else if(d.e==='mini')miniJumpscare(CHARS[d.id]?d.id:'leetrap');
  else if(d.e==='prize')milmilPrize();
  else if(d.e==='dialog'){const safe=String(d.t||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/&lt;(\/?b)>/g,'<$1>');bossDialog(safe,undefined,+d.ms||4500);}
  else if(d.e==='cut'){if(S.running&&!S.dead&&!isAnimatronicPlayer&&!BQ.cut)startDreamCutscene();}
  else if(d.e==='cut2'){if(S.running&&!S.dead&&!isAnimatronicPlayer&&!BQ.cut)startCut2();}
  else if(d.e==='pizza'){if(BQ.sky&&Array.isArray(d.p)&&d.p.length===4)skyPizza(...d.p.map(Number));}
  else if(d.e==='skyhurt'){const s=BQ.sky;if(s&&s.phase==='fight'&&!s.ko)skyHitPlayer(Math.max(0,Math.min(30,+d.d||0)),String(d.t||'💥').slice(0,60));}
  else if(d.e==='skylose'){const s=BQ.sky;if(s&&s.phase!=='lose'&&s.phase!=='win'){s.phase='lose';s.t=0;toast('💫 Giant Keevy knocked out the whole team!',2500);}}
}
function coopBroadcastState(){
  if(!Object.keys(mpClients).length)return;
  const ch={};
  for(const [id,c] of Object.entries(chars))ch[id]=[+c.x.toFixed(2),+c.z.toFixed(2),+(c.goalHead||0).toFixed(2),c.moving?1:0,c.model.visible?1:0,c.dead?1:0,c.hp,(c.mode==='chase'||c.mode==='run')?1:0];
  mpBroadcast({type:'COOP_STATE',night:S.night,hour:S.hour,power:+S.power.toFixed(1),po:S.powerOut?1:0,
    dl:DOORS.l.closed?1:0,dr:DOORS.r.closed?1:0,ll:S.lLight?1:0,rl:S.rLight?1:0,
    bat:battery.visible?[+battery.position.x.toFixed(2),+battery.position.z.toFixed(2)]:null,ch,
    lk:LK?[LK.phase,+LK.x.toFixed(2),+LK.y.toFixed(2),+LK.z.toFixed(2),+LK.head.toFixed(2),+LK.s.toFixed(2),+LK.lid.toFixed(2),LK.moving?1:0,LK.player||'']:null,
    w:worldState(),
    g:guards().map(g=>({pid:g.pid,name:g.name,x:+g.x.toFixed(2),z:+g.z.toFixed(2),yaw:+g.yaw.toFixed(2),downed:g.downed?1:0,hp:g.hp,costume:g.costume,pet:g.pet,mount:g.mount?1:0,bgun:g.bgun?1:0,fly:g.fly||0,inv:g.inv?1:0,acc:g.acc||'',rk:g.rk||0,gh:g.gh?1:0,hy:g.hy||0,cr:g.cr||'',ko:g.ko?1:0,gb:g.gb?1:0,gw:g.gw?1:0,cam:g.camUp?g.cam:null,sk:g.sk??-1,sl:skySlotOf(g.pid)}))});
}
function coopApplyState(d){
  if(!S.running)return;
  const me=myPid(),seen={};
  for(const g of d.g){if(g.pid===me){mySkySlot=g.sl||0;continue;}seen[g.pid]=1;coopRemote[g.pid]={...g,downed:!!g.downed,local:false};}
  for(const pid in coopRemote)if(!seen[pid])delete coopRemote[pid];
  for(const [id,a] of Object.entries(d.ch)){
    const ch=chars[id];if(!ch||(isAnimatronicPlayer&&id===myAnimatronic))continue;
    ch.netX=a[0];ch.netZ=a[1];ch.goalHead=a[2];ch.moving=!!a[3];ch.model.visible=!!a[4];ch.dead=!!a[5];ch.hp=a[6];ch.mode=a[7]?'chase':'idle';
    if(!ch.netInit||Math.hypot(ch.x-a[0],ch.z-a[1])>4){ch.x=a[0];ch.z=a[1];ch.netInit=true;}
  }
  // Little Keevy, as the host sees him
  if(Array.isArray(d.lk)){const [phase,x,y,z,head,s,lid,mv,ctl]=d.lk;if(!LK)LK={};Object.assign(LK,{phase,x,y,z,head,s,lid,moving:!!mv,ctl:ctl||''});}
  else LK=null;
  lkClientControl();
  applyWorld(d.w);
  if(isAnimatronicPlayer)return;
  if(d.hour!==S.hour){S.hour=d.hour;updateHUD();}
  S.power=d.power;
  if(d.po&&!S.powerOut){
    S.powerOut=true;S.power=0;P.flash=false;if(S.camUp)closeCams(false);
    hideGolden();powerDownSound();toast(kidMode?'Uh oh, the power ran out! Keevy is coming to play...':'POWER OUT',2500);
  }
  if(!!d.dl!==DOORS.l.closed){DOORS.l.closed=!!d.dl;doorSound(DOORS.l.closed);}
  if(!!d.dr!==DOORS.r.closed){DOORS.r.closed=!!d.dr;doorSound(DOORS.r.closed);}
  S.lLight=!!d.ll;S.rLight=!!d.rl;updateButtons();
  if(d.bat){
    if(!battery.visible){beep(880,.1,'square',.15);toast('⚡ A battery appeared! Check the cameras...',3000);}
    battery.position.x=d.bat[0];battery.position.z=d.bat[1];battery.visible=true;
  } else battery.visible=false;
}

// Host: a guard reported in
function coopOnPos(pid,d){
  const prev=coopGuardsMap[pid];
  const grace=prev&&prev.revivedAt&&performance.now()-prev.revivedAt<1500;
  const g={pid,local:false,name:String(d.name||'Guard').slice(0,16),x:+d.x||0,z:+d.z||0,yaw:+d.yaw||0,flash:!!d.flash,
    camUp:!!d.camUp,cam:d.cam,downed:!!d.downed&&!grace,hp:d.hp,costume:d.costume,pet:SHOP_PETS[d.pet]?d.pet:null,mount:d.mount?1:0,bgun:d.bgun?1:0,fly:Math.max(0,Math.min(FLY_MAX,+d.fly||0)),inv:d.inv&&isOwnerName(d.name)?1:0,acc:cleanAcc(d.acc,d.name),rk:Math.max(0,Math.min(9,+d.rk||0)),sk:d.sk==null?-1:+d.sk,revivedAt:prev?prev.revivedAt:0,
    gh:(d.gh||(prev&&prev.gh))&&(INF||SOUL)?1:0, // once a ghost, always a ghost (until the night ends)
    hy:BT?Math.max(0,Math.min(SKY.y+60,+d.hy||0)):0, // 🚁 how high their helicopter is (0 = shot down)
    cr:CR&&CR_IDS.includes(d.cr)?d.cr:'',ko:d.ko?1:0, // 🐙 which giant they're inside, and if it's knocked out
    gb:d.gb&&gbAllowed(d.name)?1:0, // 🎮 holding their Keevy Boy
    gw:d.gw?1:0, // 🎬 just watching the game show
    sp:INF&&INF.it===pid&&Array.isArray(d.sp)?[+d.sp[0]||0,+d.sp[1]||0,+d.sp[2]||0]:null}; // 🕷️ where they're steering the spider
  coopGuardsMap[pid]=g;
  if(g.downed&&!(prev&&prev.downed)){coopToastAll(`🆘 ${g.name} is down! Hold E next to them to revive!`,pid);coopCheckWipe(d.by);}
}
function coopOnAct(pid,d){
  if(!S.running||S.powerOut)return;
  const g=coopGuardsMap[pid];if(!g||g.downed)return;
  if(d.act==='door'){
    const dr=DOORS[d.side];if(!dr||dr.closed===!!d.v)return;
    if(d.v){const why=doorBlocked(d.side,g);if(why){coopSend(pid,{type:'COOP_TOAST',msg:why});return;}}
    dr.closed=!!d.v;doorSound(dr.closed);updateButtons();
    (S.humanDoorT=S.humanDoorT||{})[d.side]=performance.now();
  } else if(d.act==='light'){
    if(d.side==='l')S.lLight=!!d.v;else if(d.side==='r')S.rLight=!!d.v;
    updateButtons();
  }
}
function coopCheckWipe(by){
  if(MODE!=='host'||!S.running)return;
  const all=guards();
  if(all.length&&all.every(g=>g.downed)){
    const id=CHARS[by]?by:'keevy';
    mpBroadcast({type:'TEAM_LOST',by:id});
    if(isAnimatronicPlayer)animEnd(true);else gameOver(id,false);
  }
}

// Downed / revive
function coopGoDown(by){
  S.downed=true;S.downBy=by;P.flash=false;coopReviveT=0;S.mounted=false;
  if(S.camUp)closeCams(false);
  document.getElementById('downed-overlay').style.display='flex';
  beep(220,.6,'sawtooth',.3,70);
  if(MODE==='host'){coopToastAll(`🆘 ${MY_NAME||'Host'} is down! Hold E next to them to revive!`,'host');coopCheckWipe(by);}
  else coopSendPos();
}
function coopRevived(){
  if(!S.downed)return;
  S.downed=false;playerHP=50;updatePlayerHPUI();
  document.getElementById('downed-overlay').style.display='none';
  [523,659,784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.3),i*90));
  toast('💚 A teammate revived you!',3000);
  coopSendPos();
}
function coopDoRevive(pid,byName){
  let tn;
  if(pid==='host'){if(!S.downed)return;tn=MY_NAME||'Host';coopRevived();}
  else{
    const g=coopGuardsMap[pid];if(!g||!g.downed)return;
    g.downed=false;g.revivedAt=performance.now();tn=g.name;
    if(g.bot){g.hp=50;g.b.mode='flee';g.b.path=[];}
    coopSend(pid,{type:'COOP_REVIVED'});
  }
  coopToastAll(`💚 ${byName} revived ${tn}!`);
}

// Quick-chat callouts
function coopChat(n){
  if(MODE==='solo'||!S.running||coopChatT>0||!COOP_CHAT[n])return;
  coopChatT=1.2;
  coopShowChat(myPid(),MY_NAME||'You',COOP_CHAT[n]);
  if(MODE==='host')mpBroadcast({type:'COOP_CHAT',pid:'host',name:MY_NAME||'Host',n});
  else coopToHost({type:'COOP_CHAT',n});
}
function coopShowChat(pid,name,msg){
  if(!msg)return;
  coopBubbles[pid]={text:msg,until:performance.now()+3500};
  if(pid===myPid()){toast('You: '+msg,1500);return;}
  toast(`${name}: ${msg}`,2500);
  beep(1000,.06,'sine',.15);setTimeout(()=>beep(1300,.06,'sine',.15),70);
}

function coopUpdate(dt){
  if(!S.running||MODE==='solo')return;
  const isHost=MODE==='host';
  if(coopChatT>0)coopChatT-=dt;
  if(!isHost){
    // Smooth the host's animatronics + play their footsteps
    for(const [id,ch] of Object.entries(chars)){
      if(ch.netX===undefined||(isAnimatronicPlayer&&id===myAnimatronic))continue;
      const k=Math.min(1,dt*10);ch.x+=(ch.netX-ch.x)*k;ch.z+=(ch.netZ-ch.z)*k;
      if(ch.moving&&ch.model.visible){ch.stepT=(ch.stepT||0)-dt;if(ch.stepT<=0){ch.stepT=ch.mode==='chase'?.3:.55;const pd=Math.hypot(P.x-ch.x,P.z-ch.z);if(pd<18){const v=.35*(1-pd/18);id==='poopy'?squish(v):thud(v);}}}
    }
  }
  const team=isHost?Object.values(coopGuardsMap):Object.values(coopRemote);
  // Teammate avatars in the pizzeria
  const live={};
  team.forEach((g,i)=>{
    live[g.pid]=1;
    let av=coopAvatars[g.pid];
    if(!av||av.userData.costume!==g.costume||av.userData.acc!==(g.acc||'')){
      if(av)scene.remove(av);
      av=buildGuardAvatar(g.pid,g.name,g.costume,LOBBY_AVATAR_COLS[i%LOBBY_AVATAR_COLS.length]);
      av.userData.costume=g.costume;av.userData.acc=g.acc||'';addAcc(av,g.acc);if(av.userData.nTag)av.userData.nTag.visible=false;
      av.position.set(g.x,0,g.z);scene.add(av);coopAvatars[g.pid]=av;
    }
    const k=Math.min(1,dt*12);
    av.position.x+=(g.x-av.position.x)*k;av.position.z+=(g.z-av.position.z)*k;
    const fy=floorH(av.position.x,av.position.z);
    if(g.downed){av.rotation.set(0,g.yaw,Math.PI/2);av.position.y=fy+.3;}
    else{av.rotation.set(0,g.yaw,0);av.position.y=fy+(g.rk||0);} // (rocket boosts lift them up)
    avatarRocket(av,g.downed?0:g.rk);
    if(BQ.sky&&(g.sk??-1)>=0){const mt=SKYW.mounts[g.pid];av.position.y=SKY.y+(g.sk===0||!mt?.5:mt.userData.topY*.95);}
    av.visible=!g.inv&&!g.gh&&!BT&&!CR; // the owner can turn invisible (ghosts can't be seen; in Battle everyone is a helicopter, in Crash a giant)
    avatarGb(av,g.gb&&!g.downed); // 🎮 playing on their Keevy Boy
    if(GS){ // 🎤 watchers are behind the camera; contestants who got smashed by Giant Golden Keevy are flat for a moment
      if(g.gw)av.visible=false;
      if(gsInCage(av.position.x,av.position.z))av.position.y=GS_CAGE_Y; // up in the cage
      const gv=gsView(),sm=gv&&gv.mini&&gv.mini.smash;av.scale.y=sm&&sm.victims.includes(g.pid)&&sm.t>1?.15:1;
    }
    if(INF&&INF.it===g.pid){ // 🕷️ they're the sick one: twitching, falling... then they ARE the spider
      const t=INF.t;
      if(INF.burst)av.visible=false;
      else if(t>=3&&t<7.2){av.rotation.set((Math.random()-.5)*.3,g.yaw+(Math.random()-.5)*1,(Math.random()-.5)*.4);}
      else if(t>=7.2){const k=Math.min(1,(t-7.2)/.55);av.rotation.set(0,g.yaw,k*k*Math.PI/2);}
    }
    if(SOUL){ // ☁️ up on the clouds; the one with the axe is a see-through ghost
      av.position.y=SKY.y;
      if(SOUL.turned&&g.pid===SOUL.killer){if(!av.userData.soulGhost){ghostify(av);soulAxe(av);}av.position.y=SKY.y+.15+Math.sin(performance.now()/500)*.12;}
    }
    riderBird(coopBirds,g.pid,!!g.mount&&!g.downed&&!g.inv&&canRideBird(g.name),av,g.yaw,dt,scene,g.bgun,g.fly);
  });
  for(const pid in coopAvatars)if(!live[pid]){scene.remove(coopAvatars[pid]);delete coopAvatars[pid];}
  for(const pid in coopBirds)if(!live[pid]){scene.remove(coopBirds[pid]);delete coopBirds[pid];}
  teamPetsUpdate(BT||SOUL||CR?[]:team.filter(g=>!g.inv&&!g.gh),dt);
  coopTags(BT||CR?[]:team.filter(g=>!g.inv&&!g.gh));
  // Revive a downed teammate by holding E (or A on a controller)
  if(!S.downed&&!S.camUp&&!isAnimatronicPlayer){
    let tgt=null,bd=1.8;
    for(const g of team)if(g.downed){const d=Math.hypot(g.x-P.x,g.z-P.z);if(d<bd){bd=d;tgt=g;}}
    if(tgt){
      if(keys.KeyE){
        coopReviveT+=dt;
        if(coopReviveT>=2.5){
          coopReviveT=0;beep(880,.15,'triangle',.3);
          if(isHost)coopDoRevive(tgt.pid,MY_NAME||'Host');else coopToHost({type:'COOP_REVIVE',target:tgt.pid});
        }
      } else coopReviveT=Math.max(0,coopReviveT-dt*2);
      const f=Math.round(coopReviveT/2.5*10);
      const h=document.getElementById('hint');h.className='';
      h.textContent=`[HOLD E / A] REVIVE ${tgt.name.toUpperCase()}  ${'▮'.repeat(f)}${'▯'.repeat(10-f)}`;
    } else coopReviveT=0;
  }
  coopHudT-=dt;if(coopHudT<=0){coopHudT=.4;renderCoopHud(team);}
}
function coopTags(team){
  const box=document.getElementById('coop-tags'),now=performance.now(),seen={};
  for(const g of team){
    seen[g.pid]=1;
    let el=coopTagEls[g.pid];
    if(!el){el=document.createElement('div');el.className='coop-tag';box.appendChild(el);coopTagEls[g.pid]=el;}
    const av=coopAvatars[g.pid];
    if(!av||S.camUp){el.style.display='none';continue;}
    const wp=new THREE.Vector3(av.position.x,av.position.y+(g.downed?.6:2.1),av.position.z).project(camera);
    if(wp.z>1||Math.hypot(av.position.x-P.x,av.position.z-P.z)>(BQ.sky?90:28)){el.style.display='none';continue;}
    el.style.display='block';
    el.style.left=(wp.x*.5+.5)*innerWidth+'px';el.style.top=(-.5*wp.y+.5)*innerHeight+'px';
    const b=coopBubbles[g.pid],bub=b&&b.until>now?b.text:'';
    const html=(bub?`<div class="cb">${coopEsc(bub)}</div><br>`:'')+roleIcon(g.name)+coopEsc(g.name)+(g.downed?' 🆘 DOWN':'');
    if(el._h!==html){el._h=html;el.innerHTML=html;}
    el.classList.toggle('down',!!g.downed);
  }
  for(const pid in coopTagEls)if(!seen[pid]){coopTagEls[pid].remove();delete coopTagEls[pid];}
}
function renderCoopHud(team){
  const el=document.getElementById('coop-hud');
  if(!team.length||isAnimatronicPlayer){el.style.display='none';return;}
  el.style.display='flex';
  el.innerHTML='<div class="ch-row" style="color:#00ff41">👥 TEAM</div>'+team.map(g=>{
    const onCam='camUp' in g?g.camUp:!!g.cam;
    const hp=Math.max(0,Math.min(100,+g.hp||0));
    const st=g.downed?'<span style="color:#ff4444">🆘 DOWN</span>':`<div class="ch-bar"><div class="ch-fill" style="width:${hp}%;background:${hp>50?'#33cc33':hp>25?'#ffaa00':'#ff3333'}"></div></div>`;
    return `<div class="ch-row">${onCam?'📹 ':''}${roleIcon(g.name)}${coopEsc(String(g.name).slice(0,12))} ${st}</div>`;
  }).join('');
}

// ═══════════ OWNER'S CAVE ═══════════
// A hangout for the owner and content creators: walk around, look at the art, and watch LAN games live at the arcade.
let caveScene=null,caveActive=false,caveMenuOpen=false,caveMenuTimer=null,caveScreens=[],caveAttractTex=null,caveSpin=[],caveT=0,caveClickHooked=false;
let spec=null; // the game being watched from the arcade
const CAVE_R=10.6,CAVE_OBSTACLES=[{x:0,z:0,r:1.75}];

function caveEmojiArt(c1,c2,big,small){
  return (g,W,H)=>{
    const gr=g.createRadialGradient(W/2,H/2,10,W/2,H/2,W*.8);gr.addColorStop(0,c1);gr.addColorStop(1,c2);
    g.fillStyle=gr;g.fillRect(0,0,W,H);g.textAlign='center';g.textBaseline='middle';
    g.font='150px serif';g.fillText(big,W/2,H*.57);
    if(small){g.font='64px serif';g.fillText(small,W/2,H*.2);}
  };
}
const CAVE_ART=[
  ['Starry Pizzeria',(g,W,H)=>{
    const gr=g.createLinearGradient(0,0,0,H);gr.addColorStop(0,'#0b1a4a');gr.addColorStop(1,'#2a4fa0');g.fillStyle=gr;g.fillRect(0,0,W,H);
    g.lineWidth=7;for(let i=0;i<10;i++){g.strokeStyle=i%2?'#5f8fe8':'#f7d84a';g.beginPath();g.arc(W*Math.random(),H*.55*Math.random(),18+Math.random()*40,0,Math.PI*1.3);g.stroke();}
    g.fillStyle='#ffe98a';for(let i=0;i<30;i++){g.beginPath();g.arc(Math.random()*W,Math.random()*H*.6,1.5+Math.random()*3,0,Math.PI*2);g.fill();}
    g.textAlign='center';g.textBaseline='middle';g.font='72px serif';g.fillText('🍕',W*.78,H*.18);
    g.fillStyle='#08081a';g.fillRect(0,H*.74,W,H*.26);g.font='80px serif';g.fillText('🏠',W*.32,H*.78);
  }],
  ['Portrait of Keevy',caveEmojiArt('#a02020','#2a0505','🐻','🎩')],
  ["IT'S ME",(g,W,H)=>{g.fillStyle='#000';g.fillRect(0,0,W,H);g.textAlign='center';g.textBaseline='middle';g.font='140px serif';g.fillText('👾',W/2,H*.5);g.fillStyle='#ffd700';g.font='bold 34px Courier New';g.fillText("IT'S ME",W/2,H*.88);}],
  ['Balloon Party',(g,W,H)=>{
    g.fillStyle='#bfe6ff';g.fillRect(0,0,W,H);
    ['#ff3355','#ffcc00','#33cc66','#3388ff','#cc44ff','#ff8833'].forEach((c,i)=>{const x=40+i*36,y=80+(i%3)*40;g.strokeStyle='#666';g.lineWidth=2;g.beginPath();g.moveTo(x,y+30);g.lineTo(W/2,H-40);g.stroke();g.fillStyle=c;g.beginPath();g.ellipse(x,y,26,32,0,0,Math.PI*2);g.fill();});
    g.textAlign='center';g.font='60px serif';g.fillText('🎈',W/2,H-40);
  }],
  ['Poopy in Bloom',caveEmojiArt('#7a5a20','#2a1a05','💩','🌸')],
  ['Pirate Cove',(g,W,H)=>{
    const gr=g.createLinearGradient(0,0,0,H);gr.addColorStop(0,'#ff9a5a');gr.addColorStop(.55,'#ffd27a');gr.addColorStop(.56,'#1a4a8a');gr.addColorStop(1,'#08214a');g.fillStyle=gr;g.fillRect(0,0,W,H);
    g.strokeStyle='#8fc4ff';g.lineWidth=4;for(let y=H*.62;y<H;y+=22){g.beginPath();for(let x=0;x<=W;x+=16)g.lineTo(x,y+Math.sin(x/16)*5);g.stroke();}
    g.textAlign='center';g.textBaseline='middle';g.font='90px serif';g.fillText('🏴‍☠️',W/2,H*.38);
  }],
  ['Rainbow Road',(g,W,H)=>{
    g.fillStyle='#0d0420';g.fillRect(0,0,W,H);
    ['#ff2d55','#ff9500','#ffd60a','#34c759','#0a84ff','#bf5af2'].forEach((c,i)=>{g.strokeStyle=c;g.lineWidth=16;g.beginPath();g.arc(W/2,H*.85,150-i*18,Math.PI,0);g.stroke();});
    g.textAlign='center';g.font='48px serif';g.fillText('⭐',W*.2,H*.18);g.fillText('⭐',W*.8,H*.28);
  }],
  ['Mona Keevy',(g,W,H)=>{
    const gr=g.createLinearGradient(0,0,0,H);gr.addColorStop(0,'#6b5a2e');gr.addColorStop(1,'#2e2410');g.fillStyle=gr;g.fillRect(0,0,W,H);
    g.fillStyle='#3a2a12';g.beginPath();g.ellipse(W/2,H*.95,110,120,0,Math.PI,0);g.fill();
    g.textAlign='center';g.textBaseline='middle';g.font='130px serif';g.fillText('🐻',W/2,H*.42);
    g.fillStyle='#d8c08a';g.font='italic 20px serif';g.fillText('(she smiles)',W/2,H*.9);
  }],
  ['Pixel Lily',(g,W,H)=>{
    g.fillStyle='#0a1630';g.fillRect(0,0,W,H);
    const px=['..bbbb..','.bbbbbb.','bbwbbwbb','bbkbbkbb','bbbbbbbb','.bbrrbb.','..bbbb..','.b....b.'],s=26,ox=(W-8*s)/2,oy=(H-8*s)/2;
    const col={b:'#2288ff',w:'#ffffff',k:'#000000',r:'#ff4466'};
    px.forEach((row,y)=>[...row].forEach((c,x)=>{if(col[c]){g.fillStyle=col[c];g.fillRect(ox+x*s,oy+y*s,s-1,s-1);}}));
  }],
  ['Night 5',(g,W,H)=>{
    g.fillStyle='#030303';g.fillRect(0,0,W,H);
    g.fillStyle='#ff1a1a';g.shadowColor='#ff0000';g.shadowBlur=30;
    [[.36,.42],[.64,.42]].forEach(([x,y])=>{g.beginPath();g.arc(W*x,H*y,14,0,Math.PI*2);g.fill();});
    g.shadowBlur=0;g.fillStyle='#661111';g.font='bold 30px Courier New';g.textAlign='center';g.fillText('5 AM...',W/2,H*.85);
  }],
  ['The Owner',(g,W,H)=>{
    const gr=g.createLinearGradient(0,0,W,H);gr.addColorStop(0,'#3a1166');gr.addColorStop(1,'#120326');g.fillStyle=gr;g.fillRect(0,0,W,H);
    g.textAlign='center';g.textBaseline='middle';g.font='120px serif';g.fillText('👑',W/2,H*.42);
    g.fillStyle='#ffd700';g.font='bold 40px Courier New';g.fillText('KEEVE',W/2,H*.78);
  }],
  ['Pizza Pop',(g,W,H)=>{
    ['#ff3366','#33ccff','#ffdd33','#66ff66'].forEach((c,i)=>{g.fillStyle=c;g.fillRect((i%2)*W/2,(i>>1)*H/2,W/2,H/2);});
    g.textAlign='center';g.textBaseline='middle';g.font='70px serif';
    [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].forEach(([x,y])=>g.fillText('🍕',W*x,H*y));
  }],
];

function buildCaveScene(){
  caveScene=new THREE.Scene();
  caveScene.background=new THREE.Color(0x07040d);
  caveScene.fog=new THREE.FogExp2(0x07040d,.03);
  caveScene.add(new THREE.AmbientLight(0x9988cc,.6));
  caveScene.add(new THREE.HemisphereLight(0x8866ff,0x221133,.35));
  [[0,4.2,0,0xffffff,1.1,14,false],[7,3,7,0x22ffee,.9,11,true],[-7,3,-7,0xff44cc,.9,11,true],[-7,3,7,0xffcc33,.8,11,true],[7,3,-7,0x6688ff,.8,11,true]].forEach(([x,y,z,c,i,d,minor])=>{
    const l=new THREE.PointLight(c,i,d,1.5);l.position.set(x,y,z);l.userData.minor=minor;caveScene.add(l);
  });
  // rocky walls, floor and a domed ceiling with glittering crystals
  const rockTex=canvasTex(256,256,(g,W,H)=>{g.fillStyle='#2a2233';g.fillRect(0,0,W,H);for(let i=0;i<900;i++){const v=30+Math.random()*50|0;g.fillStyle=`rgba(${v},${v-8},${v+14},.55)`;g.beginPath();g.arc(Math.random()*W,Math.random()*H,2+Math.random()*9,0,Math.PI*2);g.fill();}},6,2);
  const wg=new THREE.CylinderGeometry(12.5,12.8,7,64,8,true),pa=wg.attributes.position;
  for(let i=0;i<pa.count;i++){
    const x=pa.getX(i),y=pa.getY(i),z=pa.getZ(i),a=Math.atan2(z,x);
    const k=1-.045*(Math.sin(a*7+y*1.7)*.5+.5)-.03*(Math.sin(a*19+y*4.3)*.5+.5);
    pa.setX(i,x*k);pa.setZ(i,z*k);
  }
  wg.computeVertexNormals();
  const walls=new THREE.Mesh(wg,new THREE.MeshStandardMaterial({map:rockTex,side:THREE.BackSide,roughness:.95,flatShading:true,color:0x9988bb}));walls.position.y=3.5;caveScene.add(walls);
  const floorTex=canvasTex(256,256,(g,W,H)=>{g.fillStyle='#1e1828';g.fillRect(0,0,W,H);for(let i=0;i<500;i++){const v=25+Math.random()*30|0;g.fillStyle=`rgba(${v},${v-5},${v+10},.6)`;g.fillRect(Math.random()*W,Math.random()*H,3+Math.random()*10,3+Math.random()*10);}},8,8);
  const floor=new THREE.Mesh(new THREE.CircleGeometry(13,64),new THREE.MeshStandardMaterial({map:floorTex,roughness:.9}));floor.rotation.x=-Math.PI/2;caveScene.add(floor);
  const dome=new THREE.Mesh(new THREE.SphereGeometry(12.9,48,16,0,Math.PI*2,0,Math.PI/2),new THREE.MeshStandardMaterial({map:rockTex,side:THREE.BackSide,roughness:1,color:0x554466,flatShading:true}));
  dome.position.y=7;dome.scale.y=.45;caveScene.add(dome);
  const sp=[];for(let i=0;i<220;i++){const a=Math.random()*Math.PI*2,r=Math.random()*12,h=7+Math.sqrt(Math.max(0,1-(r/12.9)**2))*5.6*.95;sp.push(Math.cos(a)*r,h,Math.sin(a)*r);}
  const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.Float32BufferAttribute(sp,3));
  caveScene.add(new THREE.Points(sg,new THREE.PointsMaterial({color:0x99ffff,size:.09})));
  // glowing crystal clusters between the paintings
  const crystalCols=[0x22ffee,0xff44cc,0xaa66ff,0xffcc33];
  for(let i=0;i<12;i++){
    const a=(i+.5)/12*Math.PI*2,cx=Math.cos(a)*10.2,cz=Math.sin(a)*10.2,col=crystalCols[i%4];
    for(let j=0;j<3;j++){
      const h=.6+Math.random()*1.1,c=new THREE.Mesh(new THREE.ConeGeometry(.16+Math.random()*.1,h,5),E(col,1.4));
      c.position.set(cx+(Math.random()-.5)*.6,h/2,cz+(Math.random()-.5)*.6);c.rotation.set((Math.random()-.5)*.5,0,(Math.random()-.5)*.5);caveScene.add(c);
    }
  }
  // paintings around the walls (the far wall has the cave's sign instead)
  CAVE_ART.forEach(([title,draw],i)=>{
    const a=Math.PI/2+(i+1)/(CAVE_ART.length+1)*Math.PI*2;
    const nx=-Math.cos(a),nz=-Math.sin(a),px=Math.cos(a)*11.05,pz=Math.sin(a)*11.05,ry=Math.atan2(nx,nz);
    const grp=new THREE.Group();grp.position.set(px,2.3,pz);grp.rotation.y=ry;caveScene.add(grp);
    mesh(G.box(2.05,2.5,.1),M(0xd4a017,{metalness:.8,roughness:.3}),0,0,0,grp);
    mesh(new THREE.PlaneGeometry(1.75,2.2),new THREE.MeshStandardMaterial({map:canvasTex(256,320,draw),roughness:.8}),0,0,.06,grp);
    const plaque=textPlane(1.6,.28,title,{bg:'#1a1208',color:'#ffd700',size:30});plaque.position.set(0,-1.5,.06);grp.add(plaque);
  });
  const sign=textPlane(6.5,1.1,"👑 KEEVE'S CAVE 👑",{bg:'#1a0830',color:'#ffd700',border:'#ffcc33',glow:true});
  sign.position.set(0,4.4,-11.0);caveScene.add(sign);
  // statues of the gang on glowing pedestals
  [['golden',45],['keevy',135],['cado',225],['poopy',315]].forEach(([id,deg])=>{
    const a=deg*Math.PI/180,x=Math.cos(a)*6.3,z=Math.sin(a)*6.3;
    mesh(G.cyl(.75,.9,.9,24),M(0xeeeeee,{roughness:.4}),x,.45,z,caveScene);
    const ring=mesh(new THREE.TorusGeometry(.78,.04,8,40),E(id==='golden'?0xffcc33:0x22ffee,1.6),x,.91,z,caveScene);ring.rotation.x=Math.PI/2;
    const st=buildAnimatronic(id);st.scale.setScalar(.55);st.position.set(x,.9,z);caveScene.add(st);caveSpin.push(st);
    const lbl=textPlane(1.5,.3,(CHARS[id]||{name:id}).name.toUpperCase(),{bg:'#120a1e',color:'#e6ccff',size:30});
    lbl.position.set(x-Math.cos(a)*.95,.55,z-Math.sin(a)*.95);lbl.rotation.y=Math.atan2(-Math.cos(a),-Math.sin(a));caveScene.add(lbl);
    CAVE_OBSTACLES.push({x,z,r:1.25});
  });
  // the arcade island: four cabinets back to back, all showing the live feed
  caveAttractTex=canvasTex(512,320,(g,W,H)=>{
    g.fillStyle='#05020c';g.fillRect(0,0,W,H);
    const gr=g.createLinearGradient(0,0,W,0);['#ff2d55','#ff9500','#ffd60a','#34c759','#0a84ff','#bf5af2'].forEach((c,i)=>gr.addColorStop(i/5,c));
    g.fillStyle=gr;g.font='bold 54px Courier New';g.textAlign='center';g.textBaseline='middle';g.fillText('KEEVY ARCADE',W/2,H*.3);
    g.fillStyle='#fff';g.font='bold 28px Courier New';g.fillText('👀 WATCH LIVE GAMES',W/2,H*.58);
    g.fillStyle='#22ffee';g.font='22px Courier New';g.fillText('PRESS E / A',W/2,H*.8);
  });
  const arcade=new THREE.Group();caveScene.add(arcade);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2,cab=new THREE.Group();cab.position.set(Math.sin(a)*.62,0,Math.cos(a)*.62);cab.rotation.y=a;arcade.add(cab);
    mesh(G.box(1.05,1.9,.8),M(0x2a0d4a,{metalness:.4,roughness:.4}),0,.95,0,cab);
    [-1,1].forEach(s=>mesh(G.box(.04,1.9,.82),E(s<0?0xff44cc:0x22ffee,1.8),s*.53,.95,0,cab));
    const marquee=textPlane(1,.26,'KEEVY ARCADE',{bg:'#ff2d8a',color:'#fff',size:46,glow:true});marquee.position.set(0,1.95,.38);cab.add(marquee);
    const scr=new THREE.Mesh(new THREE.PlaneGeometry(.82,.56),new THREE.MeshBasicMaterial({map:caveAttractTex}));
    scr.position.set(0,1.38,.405);scr.rotation.x=-.12;cab.add(scr);caveScreens.push(scr);
    const panel=mesh(G.box(.95,.1,.42),M(0x151515),0,1.0,.55,cab);panel.rotation.x=-.25;
    mesh(G.cyl(.02,.02,.14,8),M(0x111111),-.22,1.1,.55,cab);mesh(G.sph(.045,10),E(0xff2244,1),-.22,1.18,.55,cab);
    [0x22ffee,0xffcc33,0xff44cc].forEach((c,j)=>mesh(G.cyl(.04,.04,.03,12),E(c,1.5),.05+j*.12,1.07,.56,cab));
  }
  ['#ff2d55','#ffd60a','#0a84ff'].forEach((c,i)=>{const r=mesh(new THREE.TorusGeometry(2.1+i*.18,.035,8,64),E(new THREE.Color(c).getHex(),1.6),0,.03,0,caveScene);r.rotation.x=Math.PI/2;});
}
// ── Seeing everyone else who's in the cave (through the LAN server's shared "cave" room) ──
let caveNet=null,caveOthers={},caveNetAcc=0;
function caveNetStart(){
  caveNetStop();
  if(!LAN_MODE)return;
  const peer=caveNet=new LanPeer();
  peer.joinRoom('cave');
  peer.on('roommsg',(room,from,d)=>{if(room==='cave'&&caveNet===peer)caveOnPeer(from,d);});
  peer.on('roomleave',(room,from)=>{if(room==='cave'&&caveNet===peer)caveRemovePeer(from,true);});
}
function caveNetStop(){
  if(caveNet){try{caveNet.destroy();}catch(e){}caveNet=null;}
  for(const id in caveOthers)caveRemovePeer(id,false);
}
function caveOnPeer(from,d){
  if(!d||typeof d.x!=='number'||typeof d.z!=='number')return;
  const name=String(d.n||'Guard').slice(0,16),costume=SHOP_ITEMS[d.c]?d.c:null;
  let o=caveOthers[from];
  if(!o){
    o=caveOthers[from]={name,x:d.x,z:d.z,yaw:+d.y||0,av:null,bob:0};
    toast(`👋 ${roleIcon(name)}${name} is in the cave!`,2500);
    [660,880].forEach((f,i)=>setTimeout(()=>beep(f,.1,'triangle',.18),i*90));
  }
  if(!o.av||o.costume!==costume||o.name!==name){
    if(o.av)caveScene.remove(o.av);
    o.av=buildGuardAvatar(from,name,costume,LOBBY_AVATAR_COLS[Object.keys(caveOthers).length%LOBBY_AVATAR_COLS.length]);
    o.av.position.set(d.x,0,d.z);caveScene.add(o.av);
  }
  o.name=name;o.costume=costume;o.tx=d.x;o.tz=d.z;o.yaw=+d.y||0;o.watching=!!d.w;o.gb=!!d.gb&&gbAllowed(name);o.seen=performance.now();
}
function caveRemovePeer(id,announce){
  const o=caveOthers[id];if(!o)return;
  if(o.av&&caveScene)caveScene.remove(o.av);
  delete caveOthers[id];
  if(announce)toast(`${o.name} left the cave`,2000);
}
function caveNetUpdate(dt){
  caveNetAcc+=dt;
  if(caveNet&&caveNetAcc>=.1){
    caveNetAcc=0;
    caveNet.roomSend('cave',{n:MY_NAME||tsGetName(),c:wornCostume(),x:+P.x.toFixed(2),z:+P.z.toFixed(2),y:+P.yaw.toFixed(2),w:spec&&spec.full?1:0,gb:GB.open?1:0});
  }
  const now=performance.now();
  for(const [id,o] of Object.entries(caveOthers)){
    if(now-o.seen>6000){caveRemovePeer(id,true);continue;} // stopped hearing from them
    const k=Math.min(1,dt*10),dx=o.tx-o.x,dz=o.tz-o.z,moving=Math.hypot(dx,dz)>.02;
    o.x+=dx*k;o.z+=dz*k;if(moving)o.bob+=dt*10;
    o.av.position.set(o.x,moving?Math.abs(Math.sin(o.bob))*.06:0,o.z);
    o.av.rotation.y=o.yaw;avatarGb(o.av,o.gb);
    if(o.av.userData.nTag)o.av.userData.nTag.rotation.y=P.yaw-o.yaw;
  }
}
function caveFree(x,z){
  if(Math.hypot(x,z)>CAVE_R)return false;
  for(const o of CAVE_OBSTACLES)if(Math.hypot(x-o.x,z-o.z)<o.r)return false;
  return true;
}
function caveEnter(){
  const n=tsGetName();
  if(!creatorPerks(n)&&!hasCavePass())return; // owner, creators, or a statue hunt 3rd place winner with a day pass
  MY_NAME=n;
  if(!renderer)initWorld();
  if(!caveScene)buildCaveScene();
  applyGraphics();
  caveActive=true;caveMenuOpen=false;
  P.x=0;P.z=8.3;P.yaw=0;P.pitch=-.05;P.bobT=0;P.flash=false;
  if(fpArm)fpArm.visible=false;
  document.getElementById('title-screen').style.display='none';
  const g=document.getElementById('game');g.style.display='block';g.classList.add('in-lobby');
  document.getElementById('cave-hud').classList.add('show');
  caveNetStart();
  if(!caveClickHooked){caveClickHooked=true;renderer.domElement.addEventListener('click',()=>{if(caveActive&&!caveMenuOpen&&!(spec&&spec.full))lockMouse();});}
  [392,523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.18,'triangle',.22),i*120));
  toast(`👑 Welcome to the Owner's Cave, ${n}!`,2500);
  lockMouse();
}
function caveLeave(){
  specStop();caveCloseMenu(true);caveNetStop();
  caveActive=false;
  document.getElementById('cave-hud').classList.remove('show');
  const g=document.getElementById('game');g.classList.remove('in-lobby');g.style.display='none';
  document.getElementById('title-screen').style.display='flex';
  document.getElementById('tsMain').style.display='';
  unlockMouse();
  setTimeout(maybeReloadForUpdate,600);
}
function caveInteract(){
  if(caveActive&&!caveMenuOpen&&Math.hypot(P.x,P.z)<3.3)caveOpenMenu();
}
function caveOpenMenu(){
  caveMenuOpen=true;unlockMouse();
  document.getElementById('cave-menu').classList.add('show');
  document.getElementById('cave-games')._k='';
  caveRefreshMenu();caveMenuTimer=setInterval(caveRefreshMenu,1500);
  beep(880,.06,'square',.08);
}
function caveCloseMenu(silent){
  if(caveMenuTimer){clearInterval(caveMenuTimer);caveMenuTimer=null;}
  if(!caveMenuOpen)return;
  caveMenuOpen=false;document.getElementById('cave-menu').classList.remove('show');
  if(!silent&&caveActive&&!(spec&&spec.full))lockMouse();
}
function caveRefreshMenu(){
  document.getElementById('cave-stop').style.display=spec?'':'none';
  document.getElementById('cave-full').style.display=spec?'':'none';
  const box=document.getElementById('cave-games');
  if(!LAN_MODE){box.innerHTML='<div class="ts-hint">Watching games needs the LAN server. Open the game from the server address.</div>';return;}
  fetch('/lan-hosts',{cache:'no-store'}).then(r=>r.json()).then(hosts=>{
    const key=JSON.stringify(hosts)+(spec?spec.code:'');if(box._k===key)return;box._k=key;
    box.innerHTML='';
    if(!hosts.length){box.innerHTML='<div class="ts-hint" style="animation:blink 1.4s infinite">Nobody is playing right now...</div>';return;}
    for(const h of hosts){
      const code=String(h.id).replace(/^keevys-/,''),playing=h.status==='playing',watching=spec&&spec.code===code;
      const b=document.createElement('button');
      b.className='ts-btn '+(watching?'ts-rainbow':playing?'ts-btn-join':'ts-btn-back');b.style.width='100%';
      b.textContent=(watching?'👀 WATCHING ':playing?'📺 WATCH ':'⏳ ')+(h.name||'Guard').toUpperCase()+"'S "+(playing?'NIGHT':'HUB (not started)')+(code===OWNER_PRIVATE_CODE?' 🌈':'')+`  (👥 ${h.players})`;
      b.onclick=()=>{specStart(code,h.name||'Guard');caveCloseMenu();};
      box.appendChild(b);
    }
  }).catch(()=>{box._k='';box.innerHTML='<div class="ts-hint" style="color:#cc3333">Lost contact with the LAN server</div>';});
}
function caveUpdateHud(){
  const near=Math.hypot(P.x,P.z)<3.3&&!caveMenuOpen;
  document.getElementById('cave-hint').textContent=near?(spec?'[E / A] ARCADE MENU     [F / Y] FULL SCREEN':'[E / A] WATCH LIVE GAMES'):'';
  const st=document.getElementById('cave-status');
  st.textContent=spec?(spec.live?`🔴 LIVE on the arcade: ${spec.hostName.toUpperCase()}'S NIGHT ${spec.night}  ·  ${spec.hour===12?12:spec.hour} AM`:spec.status):'';
}
function updateCave(dt){
  caveT+=dt;
  if(!caveMenuOpen&&!(spec&&spec.full)){
    let f=0,s=0;if(keys.KeyW||keys.ArrowUp)f++;if(keys.KeyS||keys.ArrowDown)f--;if(keys.KeyD)s++;if(keys.KeyA)s--;
    if(f||s){
      const spd=(keys.ShiftLeft||keys.ShiftRight)?5.2:3.2,len=Math.hypot(f,s);
      const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
      const nx=P.x+(fx*f+rx*s)/len*spd*dt,nz=P.z+(fz*f+rz*s)/len*spd*dt;
      if(caveFree(nx,P.z))P.x=nx;if(caveFree(P.x,nz))P.z=nz;
      P.bobT+=dt*spd*2.3;
    }
  }
  camera.position.set(P.x,1.6+Math.sin(P.bobT)*.04,P.z);camera.rotation.set(P.pitch,P.yaw,0);camera.updateMatrixWorld();
  caveSpin.forEach(o=>o.rotation.y+=dt*.35);
  caveNetUpdate(dt);
  caveUpdateHud();
  if(spec)specUpdate(dt);
  if(spec&&spec.full&&spec.live){renderer.render(scene,spec.cam);return;}
  if(spec&&spec.live){renderer.setRenderTarget(spec.rt);renderer.render(scene,spec.cam);renderer.setRenderTarget(null);}
  gfxRender(caveScene,camera);
}
function caveKey(e){
  if(e.repeat)return;
  if(spec&&spec.full){
    if(e.code==='Escape'||e.code==='Backspace'||e.code==='KeyB')specFullscreen(false);
    else if(e.code==='KeyQ'||e.code==='ArrowLeft')specSwitch(-1);
    else if(e.code==='KeyE'||e.code==='ArrowRight')specSwitch(1);
    return;
  }
  if(caveMenuOpen){if(e.code==='Escape')caveCloseMenu();return;}
  if(e.code==='KeyE')caveInteract();
  else if(e.code==='KeyF'&&spec)specFullscreen(true);
}

// ── Spectating from the arcade ──
function specStart(code,hostName){
  specStop();
  if(!LAN_MODE||!renderer)return;
  const peer=new LanPeer();
  const s=spec={peer,conn:null,code,hostName:String(hostName),guards:[],follow:0,full:false,live:false,avatars:{},birds:{},night:1,hour:12,power:100,
    status:'📡 Tuning in...',rt:new THREE.WebGLRenderTarget(512,320),cam:new THREE.PerspectiveCamera(68,512/320,.05,80),camYaw:0};
  peer.on('open',()=>{
    if(spec!==s)return;
    const c=s.conn=peer.connect('keevys-'+code);
    c.on('open',()=>c.send({type:'HELLO',name:MY_NAME||tsGetName(),role:'spectator'}));
    c.on('data',d=>{if(spec===s)specOnData(d);});
    c.on('close',()=>{if(spec===s){s.status='📺 That game has ended';s.live=false;caveScreensAttract();}});
  });
  peer.on('error',e=>{if(spec===s)s.status=e.type==='peer-unavailable'?'📺 That game has ended':'📺 Connection problem';});
  toast(`📺 Tuning in to ${s.hostName}'s game...`,2200);
}
function specStop(){
  if(!spec)return;
  try{spec.peer.destroy();}catch(e){}
  for(const av of Object.values(spec.avatars))scene.remove(av);
  for(const b of Object.values(spec.birds))scene.remove(b);
  spec.rt.dispose();
  if(spec.full)document.getElementById('spec-hud').classList.remove('show');
  spec=null;
  caveScreensAttract();
}
function caveScreensAttract(){caveScreens.forEach(m=>{m.material.map=caveAttractTex;m.material.needsUpdate=true;});}
function specOnData(d){
  if(d.type==='PRIVATE_DENIED'){spec.status='🔒 That server is private';return;}
  if(d.type==='COOP_STATE'){specApply(d);return;}
  if(d.type==='HOST_WIN')toast(`🎉 ${spec.hostName}'s team survived the night!`,3500);
  if(d.type==='TEAM_LOST'||d.type==='HOST_DEAD')toast(`💀 The animatronics got ${spec.hostName}'s team!`,3500);
  if(d.type==='COOP_CHAT'&&COOP_CHAT[d.n])toast(`${String(d.name||'Guard')}: ${COOP_CHAT[d.n]}`,2500);
}
function specApply(d){
  if(!spec.live){
    // first picture from this game: set the pizzeria up for its night (keep our own spot in the cave)
    const keep={...P};initState(d.night||1);Object.assign(P,keep);S.running=false;
    for(const ch of Object.values(chars))ch.netInit=false;
    if(golden)golden.visible=false;
    spec.live=true;spec.cx=undefined;
    caveScreens.forEach(m=>{m.material.map=spec.rt.texture;m.material.needsUpdate=true;});
  }
  spec.night=d.night||spec.night;spec.hour=d.hour;spec.power=d.power;spec.guards=Array.isArray(d.g)?d.g:[];
  if(spec.follow>=spec.guards.length)spec.follow=0;
  for(const [id,a] of Object.entries(d.ch||{})){
    const ch=chars[id];if(!ch)continue;
    ch.netX=a[0];ch.netZ=a[1];ch.goalHead=a[2];ch.moving=!!a[3];ch.model.visible=!!a[4];ch.dead=!!a[5];ch.hp=a[6];ch.mode=a[7]?'chase':'idle';
    if(!ch.netInit||Math.hypot(ch.x-a[0],ch.z-a[1])>4){ch.x=a[0];ch.z=a[1];ch.netInit=true;}
  }
  DOORS.l.closed=!!d.dl;DOORS.r.closed=!!d.dr;S.lLight=!!d.ll;S.rLight=!!d.rl;S.powerOut=!!d.po;
  updateButtons();
  if(d.bat){battery.position.x=d.bat[0];battery.position.z=d.bat[1];battery.visible=true;}else battery.visible=false;
}
function specSwitch(step){
  if(!spec||!spec.guards.length)return;
  spec.follow=(spec.follow+step+spec.guards.length)%spec.guards.length;spec.cx=undefined;
  beep(600,.05,'square',.08);
}
function specFullscreen(on){
  if(!spec)return;
  spec.full=on;
  spec.cam.aspect=on?innerWidth/innerHeight:512/320;spec.cam.updateProjectionMatrix();
  document.getElementById('spec-hud').classList.toggle('show',on);
  document.getElementById('cave-hud').classList.toggle('show',!on);
  if(on)unlockMouse();else if(caveActive)lockMouse();
}
function specUpdate(dt){
  if(!spec.live)return;
  for(const s of['l','r']){const dd=DOORS[s];dd.mesh.position.y+=((dd.closed?1.3:3.95)-dd.mesh.position.y)*Math.min(1,dt*12);}
  if(!S.powerOut&&fan)fan.userData.blades.rotation.z+=dt*25;
  if(battery.visible){battery.rotation.y+=dt*2;battery.position.y=.45+Math.sin(caveT*3)*.08;}
  for(const ch of Object.values(chars)){
    if(ch.netX!==undefined){const k=Math.min(1,dt*10);ch.x+=(ch.netX-ch.x)*k;ch.z+=(ch.netZ-ch.z)*k;}
    const m=ch.model;if(!m.visible)continue;
    animModel(m,dt,charMoved(ch,dt),ch.mode==='chase'?11:6,false);
    m.position.set(ch.x,floorH(ch.x,ch.z)+m.userData.bob,ch.z);
    let dh=ch.goalHead-ch.heading;while(dh>Math.PI)dh-=Math.PI*2;while(dh<-Math.PI)dh+=Math.PI*2;
    ch.heading+=dh*Math.min(1,dt*7);m.rotation.y=ch.heading;
  }
  updateLights();
  const live={};
  spec.guards.forEach((g,i)=>{
    live[g.pid]=1;
    let av=spec.avatars[g.pid];
    if(!av||av.userData.costume!==g.costume||av.userData.acc!==(g.acc||'')){
      if(av)scene.remove(av);
      av=buildGuardAvatar(g.pid,g.name,g.costume,LOBBY_AVATAR_COLS[i%LOBBY_AVATAR_COLS.length]);
      av.userData.costume=g.costume;av.userData.acc=g.acc||'';addAcc(av,g.acc);av.position.set(g.x,0,g.z);scene.add(av);spec.avatars[g.pid]=av;
    }
    const k=Math.min(1,dt*12);av.position.x+=(g.x-av.position.x)*k;av.position.z+=(g.z-av.position.z)*k;
    const fy=floorH(av.position.x,av.position.z);
    if(g.downed){av.rotation.set(0,g.yaw,Math.PI/2);av.position.y=fy+.3;}else{av.rotation.set(0,g.yaw,0);av.position.y=fy;}
    av.visible=!g.inv;
    riderBird(spec.birds,g.pid,!!g.mount&&!g.downed&&!g.inv&&canRideBird(g.name),av,g.yaw,dt,scene,g.bgun,g.fly);
    if(av.userData.nTag){av.userData.nTag.visible=!g.downed;av.userData.nTag.rotation.y=spec.camYaw-g.yaw;}
  });
  for(const pid in spec.avatars)if(!live[pid]){scene.remove(spec.avatars[pid]);delete spec.avatars[pid];}
  for(const pid in spec.birds)if(!live[pid]){scene.remove(spec.birds[pid]);delete spec.birds[pid];}
  // over-the-shoulder camera on the player being followed (pulled in if a wall is behind them)
  const g=spec.guards[spec.follow];
  if(g){
    const av=spec.avatars[g.pid],gx=av?av.position.x:g.x,gz=av?av.position.z:g.z,fx=-Math.sin(g.yaw),fz=-Math.cos(g.yaw);
    let back=2.6;while(back>.5&&!free(gx-fx*back,gz-fz*back))back-=.2;
    const tx=gx-fx*back,tz=gz-fz*back;
    if(spec.cx===undefined){spec.cx=tx;spec.cz=tz;}
    spec.cx+=(tx-spec.cx)*Math.min(1,dt*6);spec.cz+=(tz-spec.cz)*Math.min(1,dt*6);
    spec.cam.position.set(spec.cx,2.25,spec.cz);spec.cam.lookAt(gx+fx*2.5,1.25,gz+fz*2.5);
    spec.camYaw=Math.atan2(-(gx+fx*2.5-spec.cx),-(gz+fz*2.5-spec.cz));
  }
  if(spec.full)specHud();
}
function specHud(){
  const g=spec.guards[spec.follow];
  document.getElementById('spec-top').textContent=`🔴 LIVE · ${spec.hostName.toUpperCase()}'S NIGHT ${spec.night} · ${spec.hour===12?12:spec.hour} AM · ⚡ ${Math.ceil(spec.power)}%`+(g?`  ·  👀 ${roleIcon(g.name)}${g.name}`:'');
  const team=document.getElementById('spec-team');
  const html=spec.guards.map((p,i)=>`<div style="color:${i===spec.follow?'#ffd700':'#ddd'}">${i===spec.follow?'▶ ':''}${roleIcon(p.name)}${coopEsc(String(p.name).slice(0,12))} ${p.downed?'🆘 DOWN':'❤️ '+Math.max(0,+p.hp||0)}</div>`).join('');
  if(team._h!==html){team._h=html;team.innerHTML=html;}
}

// ═══════════ GAMEPAD ═══════════
// Xbox layout: 0=A 1=B 2=X 3=Y 4=LB 5=RB 6=LT 7=RT 8=Back 9=Start 10=L3 11=R3 12-15=D-pad U/D/L/R
const kbKeys={};
const GP_DEAD=.18,GP_MOVE_KEYS=['KeyW','KeyS','KeyA','KeyD','ShiftLeft','KeyE'];
let gpIndex=null,gpPrev=[],gpNavDir=null,gpNavT=0,gpFocusEl=null,gpLast=0,gpChordUsed=false,gpLeaveT=0;

const KB_CONTROLS='WASD walk · SHIFT run · MOUSE look · E/CLICK buttons · F flashlight · SPACE cameras · Z/X doors · ←/→ lights';
const GP_CONTROLS='🎮 L-stick walk · LT run · R-stick look · A use · RT shoot · B punch · X flashlight · Y cameras · LB/RB doors · D-pad ←/→ lights · R3 heal';
function gpControlsBar(){
  const el=document.getElementById('controls');if(el)el.textContent=gpIndex!==null?GP_CONTROLS:KB_CONTROLS;
  const lh=document.querySelector('#lobby-hud .lhud-hint');
  if(lh)lh.textContent=gpIndex!==null?'🎮 L-stick walk · R-stick look · START = start night (host) · hold BACK = leave':'WASD = walk · MOUSE = look';
}
addEventListener('gamepadconnected',e=>{
  gpIndex=e.gamepad.index;gpControlsBar();
  toast('🎮 Controller connected! L-stick walk · R-stick look · A use · RT shoot · B punch · X flashlight · Y cameras · LB/RB doors · Back = ride Big Blue · D-pad ↑/↓ fly · X+LB+RB = owner invisibility',6000);
});
addEventListener('gamepaddisconnected',e=>{
  if(gpIndex!==e.gamepad.index)return;
  gpIndex=null;gpReleaseKeys();gpSetFocus(null);gpControlsBar();toast('🎮 Controller disconnected',2500);
});

function gpReleaseKeys(){GP_MOVE_KEYS.forEach(k=>keys[k]=!!kbKeys[k]);}
function gpRumble(ms,strong,weak){
  const gp=gpIndex!==null&&navigator.getGamepads?navigator.getGamepads()[gpIndex]:null;
  try{gp&&gp.vibrationActuator&&gp.vibrationActuator.playEffect('dual-rumble',{duration:ms,strongMagnitude:strong,weakMagnitude:weak});}catch(e){}
}
function gpVisible(el){
  if(!el||!el.getClientRects().length)return false;
  const cs=getComputedStyle(el);return cs.display!=='none'&&cs.visibility!=='hidden';
}
function gpOverlay(){
  for(const id of ['fr-panel','shop-overlay','anim-picker','go-screen','win-screen','escape-screen','cave-menu']){const el=document.getElementById(id);if(gpVisible(el))return el;}
  return null;
}
function gpScope(){
  const o=gpOverlay();if(o)return o;
  for(const id of ['lobby-hud','title-screen']){const el=document.getElementById(id);if(gpVisible(el))return el;}
  return null;
}
function gpFocusables(scope){
  return [...scope.querySelectorAll('button,input,[onclick]')].filter(el=>!el.disabled&&gpVisible(el)&&el.getBoundingClientRect().width>1);
}
function gpSetFocus(el){
  if(gpFocusEl)gpFocusEl.classList.remove('gp-focus');
  gpFocusEl=el;
  if(el){el.classList.add('gp-focus');el.scrollIntoView({block:'nearest',inline:'nearest'});}
}
function gpMove(dir){
  const scope=gpScope();if(!scope)return;
  const list=gpFocusables(scope);if(!list.length)return;
  if(!gpFocusEl||!list.includes(gpFocusEl)){gpSetFocus(list[0]);return;}
  const a=gpFocusEl.getBoundingClientRect(),ax=a.left+a.width/2,ay=a.top+a.height/2;
  const [dx,dy]={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[dir];
  let best=null,bestScore=Infinity;
  for(const el of list){
    if(el===gpFocusEl)continue;
    const r=el.getBoundingClientRect(),vx=r.left+r.width/2-ax,vy=r.top+r.height/2-ay;
    const along=vx*dx+vy*dy;if(along<=4)continue;
    const score=along+Math.abs(vx*dy+vy*dx)*2.5;
    if(score<bestScore){bestScore=score;best=el;}
  }
  if(best){gpSetFocus(best);beep(500,.03,'square',.05);}
}
function gpActivate(){
  if(!gpFocusEl||!gpVisible(gpFocusEl))return;
  if(gpFocusEl.tagName==='INPUT'){gpFocusEl.focus();return;}
  gpFocusEl.click();
}
function gpBack(){
  const scope=gpScope();if(!scope)return;
  const back=[...scope.querySelectorAll('.fr-back,.ts-btn-back,#shop-close-btn,.close-tab')].find(gpVisible);
  if(back)back.click();
}
function gpCycleCam(step){
  const ids=[...document.querySelectorAll('.cbtn')].map(b=>b.dataset.c);
  const i=ids.indexOf(S.activeCam);
  selCam(ids[(i+step+ids.length)%ids.length]);
}

function gpPoll(){
  requestAnimationFrame(gpPoll);
  const pads=[...(navigator.getGamepads?navigator.getGamepads():[])].filter(Boolean);
  // Use whichever controller is actually being pressed, so a headset, wheel or virtual
  // device that also shows up as a "gamepad" can't steal the slot from the real controller
  const active=p=>p.buttons.some(b=>b&&(b.pressed||b.value>.5))||p.axes.some(a=>Math.abs(a)>.5);
  let gp=pads.find(p=>p.index===gpIndex)||null;
  if(!gp||!active(gp)){const busy=pads.find(active);if(busy&&busy!==gp){gp=busy;gpPrev=busy.buttons.map(()=>true);}} // don't fire the press that woke it up
  if(!gp)gp=pads.find(p=>p.mapping==='standard')||pads[0]||null;
  if(!gp)return;
  if(gp.index!==gpIndex){gpIndex=gp.index;gpControlsBar();}
  const now=performance.now(),dt=Math.min(.05,(now-(gpLast||now))/1000);gpLast=now;
  const held=i=>!!(gp.buttons[i]&&(gp.buttons[i].pressed||gp.buttons[i].value>.5));
  const tap=i=>held(i)&&!gpPrev[i];
  const ax=i=>{const v=gp.axes[i]||0;return Math.abs(v)<GP_DEAD?0:v;};
  const lx=ax(0),ly=ax(1),rx=ax(2),ry=ax(3);

  // 📨 a friend request is up: A = accept, B = deny, Y = say it again (those presses don't do anything else)
  if(frReqShowing()){if(tap(0))frReqAnswer('accept');else if(tap(1))frReqAnswer('decline');else if(tap(3))frSay(FRND.said);gpPrev[0]=gpPrev[1]=gpPrev[3]=true;}
  // 👥 friends menu: Y says it again
  if(FRND.open&&tap(3)&&FRND.said){frSay(FRND.said);gpPrev[3]=true;}

  const inGame=S.running&&!S.dead&&document.getElementById('game').style.display!=='none';
  const overlay=gpOverlay();
  const walking=!overlay&&(lobbyActive||(inGame&&!S.camUp)||(caveActive&&!(spec&&spec.full)));

  if(walking){
    keys.KeyW=!!kbKeys.KeyW||ly<-.3;keys.KeyS=!!kbKeys.KeyS||ly>.3;
    keys.KeyA=!!kbKeys.KeyA||lx<-.3;keys.KeyD=!!kbKeys.KeyD||lx>.3;
    keys.ShiftLeft=!!kbKeys.ShiftLeft||held(10)||held(6);
    keys.KeyE=!!kbKeys.KeyE||held(0);
    if(rx||ry){
      P.yaw-=rx*Math.abs(rx)*3.2*dt;
      P.pitch=Math.max(-1.35,Math.min(1.35,P.pitch-ry*Math.abs(ry)*2.4*dt));
    }
    if(gpFocusEl)gpSetFocus(null);
  } else gpReleaseKeys();

  if(caveActive&&!overlay){
    if(spec&&spec.full){
      if(tap(4)||tap(14))specSwitch(-1);
      if(tap(5)||tap(15))specSwitch(1);
      if(tap(1)||tap(8))specFullscreen(false);
    } else {
      if(tap(0))caveInteract();
      if(tap(3)&&spec)specFullscreen(true);
      if(tap(8))caveLeave();
    }
  } else if(overlay||(!inGame&&!lobbyActive)){
    // Menu navigation with D-pad / left stick
    const dir=held(12)||ly<-.5?'up':held(13)||ly>.5?'down':held(14)||lx<-.5?'left':held(15)||lx>.5?'right':null;
    if(dir!==gpNavDir){gpNavDir=dir;gpNavT=.35;if(dir)gpMove(dir);}
    else if(dir){gpNavT-=dt;if(gpNavT<=0){gpNavT=.14;gpMove(dir);}}
    if(tap(0)||tap(9))gpActivate();
    if(tap(1))gpBack();
  } else if(lobbyActive){
    if(tap(9)||tap(0)){const b=document.getElementById('lhud-start-btn');if(b&&!b.disabled&&gpVisible(b))b.click();} // host: Start or A starts the night
    // hold Back for a second to leave the lobby (a quick tap does nothing, so you can't leave by accident)
    if(held(8)){gpLeaveT+=dt;if(gpLeaveT>=1){gpLeaveT=0;tsLeaveLobby();}else if(tap(8))toast('🎮 Keep holding BACK to leave the lobby...',1200);}else gpLeaveT=0;
  } else if(BQ.sky){
    if(tap(0)||tap(7)||tap(1))skyAttack('punch'); // A / RT / B: punch Giant Keevy
    if(tap(2))skyAttack('beam'); // X: golden beam
  } else if(S.camUp){
    if(tap(12)||tap(14)||tap(4))gpCycleCam(-1);
    if(tap(13)||tap(15)||tap(5))gpCycleCam(1);
    if(tap(3)||tap(1))closeCams(false);
  } else {
    const io=inOffice(P.x,P.z);
    // Owner only: X + LB + RB together turns you invisible (and back). It replaces those buttons' normal jobs for that press.
    const owner=canGoInvisible(MY_NAME||tsGetName())||myAbility('scare'); // the owner, or a creator with a bumper-combo ability
    // Scare Power: LB + RB + Y together
    if(myAbility('scare')&&held(4)&&held(5)&&tap(3)){gpChordUsed=true;useScarePower();gpPrev=gp.buttons.map((_,i)=>held(i));return;}
    if(canGoInvisible(MY_NAME||tsGetName())&&held(2)&&held(4)&&held(5)&&(tap(2)||tap(4)||tap(5))){gpChordUsed=true;toggleInvisible();gpPrev=gp.buttons.map((_,i)=>held(i));return;}
    if(!held(2)&&!held(4)&&!held(5)&&!gpPrev[4]&&!gpPrev[5])gpChordUsed=false;
    const chording=owner&&(held(4)&&held(5)); // holding both bumpers: don't flick the flashlight while going for X
    // the owner's bumpers work the doors when let go (unless they were part of the invisibility combo)
    const released=i=>gpPrev[i]&&!held(i);
    if(owner&&io&&!gpChordUsed){if(released(4)&&!held(5))toggleDoor('l');if(released(5)&&!held(4))toggleDoor('r');}
    if(isAnimatronicPlayer&&tap(2)&&!animSpecialHop())animLkKey(); // X = the Q key: Little Keevy's hat, Smiler's chairs, Jumpbox's vents
    if(isAnimatronicPlayer&&(tap(0)||tap(7))&&myAnimatronic==='jumpbox')animJumpboxPop(); // A or RT: Jumpbox pops out
    if(tap(0))interact();
    if(tap(2)&&!isAnimatronicPlayer&&!chording)toggleFlash();
    if(tap(3))openCams();
    if(tap(7))gunHeld?shootGun():punchArm();
    if(tap(1))punchArm();
    if(tap(4)&&io&&!owner)toggleDoor('l');
    if(tap(5)&&io&&!owner)toggleDoor('r');
    if(tap(14)&&io)toggleLight('l');
    if(tap(15)&&io)toggleLight('r');
    gpFly=S.mounted?(held(12)?1:0)-(held(13)?1:0):0;
    if(!S.mounted&&tap(12))coopChat(2);
    if(!S.mounted&&tap(13))coopChat(3);
    if(tap(11))useMedkit();
    if(tap(8))toggleMount();
    if(tap(9)&&canGoInvisible(MY_NAME||tsGetName()))toggleInvisible(); // Start also works for invisibility (key 1)
  }
  gpPrev=gp.buttons.map((_,i)=>held(i));
}
requestAnimationFrame(gpPoll);
if(typeof THREE==='undefined')document.getElementById('load-err').style.display='block';

// ═══════════ COMBAT ═══════════
const GUN_SPOTS=[[78,22,'Bowling Alley'],[24,70,'Costume Room'],[7,11,'Supply Room'],[17,15,'West Hall'],[35,11,'Kitchen'],[41,21,'Dining Hall'],[12.5,26.5,'Arcade'],[47,33,'Party Room'],[66,47,'Laser Tag'],[33,57,'Basement']];
const PLAYER_MAX_HP=100;
const maxHP=()=>myAbility('health')?150:PLAYER_MAX_HP; // creators with Extra Health get 150
let playerHP=PLAYER_MAX_HP,gunHeld=false,gunAmmo=0;
let hitFlashT=0,killFlashT=0,muzzleLight=null;
let gunPickups=[];
let fpArm=null,fpArmGun=null,fpArmHand=null;
const FP_ARM_BASE_Y=-0.27,FP_ARM_BASE_X=0.24;
let punchT=0,punchCooldown=0;

function buildFPArm(){
  if(fpArm){camera.remove(fpArm);fpArm=null;}
  const cdata=SHOP_ITEMS[wornCostume()]||null;
  const sleeveCol=cdata?cdata.bodyCol:0x334466;
  const sleeveMat=new THREE.MeshStandardMaterial({color:sleeveCol,roughness:cdata&&cdata.suit?.3:.65,metalness:cdata&&cdata.suit?.6:.05});
  const skinMat=new THREE.MeshStandardMaterial({color:0xc8a07a,roughness:.6});
  const gloveMat=new THREE.MeshStandardMaterial({color:0x111122,roughness:.7});
  fpArm=new THREE.Group();
  fpArm.position.set(FP_ARM_BASE_X,FP_ARM_BASE_Y,-0.46);
  fpArm.rotation.set(0.28,-0.28,0.09);
  // upper arm (sleeve)
  const upper=new THREE.Mesh(new THREE.CylinderGeometry(.043,.05,.22,8),sleeveMat);
  upper.rotation.x=Math.PI/2;upper.position.set(0,0,.09);fpArm.add(upper);
  // forearm (skin)
  const fa=new THREE.Mesh(new THREE.CylinderGeometry(.037,.044,.20,8),skinMat);
  fa.rotation.x=Math.PI/2;fa.position.set(0,0,-.12);fpArm.add(fa);
  if(cdata&&cdata.watch){
    const gold=new THREE.MeshStandardMaterial({color:0xffcc33,metalness:1,roughness:.2,emissive:0x664400,emissiveIntensity:.6});
    const band=new THREE.Mesh(new THREE.TorusGeometry(.047,.012,8,18),gold);band.position.set(0,0,-.19);fpArm.add(band);
    const face=new THREE.Mesh(new THREE.CylinderGeometry(.024,.024,.012,16),gold);face.position.set(0,.05,-.19);fpArm.add(face);
    const dial=new THREE.Mesh(new THREE.CylinderGeometry(.018,.018,.004,16),new THREE.MeshStandardMaterial({color:0xffffff,emissive:0x333333}));dial.position.set(0,.057,-.19);fpArm.add(dial);
  }
  // fist/hand (glove)
  fpArmHand=new THREE.Mesh(new THREE.BoxGeometry(.088,.076,.105),gloveMat);
  fpArmHand.position.set(0,-.008,-.245);fpArm.add(fpArmHand);
  // knuckle ridges
  [-1,0,1].forEach(i=>{const k=new THREE.Mesh(new THREE.BoxGeometry(.024,.018,.03),new THREE.MeshStandardMaterial({color:0x0d0d1a,roughness:.8}));k.position.set(i*.026,-.01,-.29);fpArm.add(k);});
  // FP gun (hidden until picked up)
  fpArmGun=makeFPGunModel();
  fpArmGun.position.set(0,.018,-.245);
  fpArmGun.visible=false;
  fpArm.add(fpArmGun);
  camera.add(fpArm);
}

function makeFPGunModel(){
  const g=new THREE.Group();
  const mat=new THREE.MeshStandardMaterial({color:0x00ff88,emissive:0x003311,emissiveIntensity:1.8,metalness:.85,roughness:.15});
  const darkMat=new THREE.MeshStandardMaterial({color:0x004422,roughness:.5,metalness:.5});
  // body
  new THREE.Mesh(new THREE.BoxGeometry(.054,.038,.18),mat);
  const body=new THREE.Mesh(new THREE.BoxGeometry(.054,.038,.18),mat);g.add(body);
  // barrel
  const barrel=new THREE.Mesh(new THREE.BoxGeometry(.02,.02,.12),mat);barrel.position.set(0,.018,-.15);g.add(barrel);
  // grip
  const grip=new THREE.Mesh(new THREE.BoxGeometry(.03,.08,.042),darkMat);grip.position.set(0,-.052,.026);g.add(grip);
  // sight
  const sight=new THREE.Mesh(new THREE.BoxGeometry(.012,.018,.02),darkMat);sight.position.set(0,.03,-.04);g.add(sight);
  return g;
}

function updateFPArmGun(){
  if(!fpArmHand||!fpArmGun)return;
  fpArmGun.visible=gunHeld&&!gunOnBird(); // while riding Big Blue the gun sits on his head instead
  fpArmHand.visible=!fpArmGun.visible;
}

function updateFPArm(dt,moving){
  if(!fpArm)return;
  const show=S.running&&!S.dead&&!S.downed&&!S.camUp&&!lobbyActive;
  fpArm.visible=show;
  if(!show)return;
  if(punchCooldown>0)punchCooldown-=dt;
  if(punchT>0){
    punchT-=dt;
    // punch curve: swing forward (z toward camera = negative z) then retract
    const p=punchT/0.18; // 0→1 progress (1=start,0=end)
    const fwd=p>0.5?(1-p)*2:(p)*2; // triangle wave peak at midpoint
    fpArm.position.z=-0.46-fwd*0.22;
    fpArm.position.x=FP_ARM_BASE_X-fwd*0.08;
    fpArm.position.y=FP_ARM_BASE_Y+fwd*0.06;
    fpArm.rotation.x=0.28-fwd*0.55;
    fpArm.rotation.y=-0.28+fwd*0.18;
    return;
  }
  const bobY=moving?Math.sin(P.bobT)*.013:0;
  const bobX=moving?Math.sin(P.bobT*.5)*.007:0;
  fpArm.position.y+=(FP_ARM_BASE_Y+bobY-fpArm.position.y)*Math.min(1,dt*14);
  fpArm.position.x+=(FP_ARM_BASE_X+bobX-fpArm.position.x)*Math.min(1,dt*14);
  fpArm.position.z+=(-0.46-fpArm.position.z)*Math.min(1,dt*14);
  fpArm.rotation.x+=(0.28-fpArm.rotation.x)*Math.min(1,dt*14);
  fpArm.rotation.y+=(-0.28-fpArm.rotation.y)*Math.min(1,dt*14);
  updateFPArmGun();
}

function punchArm(){
  if(!S.running||S.dead||S.downed||S.camUp||isAnimatronicPlayer||gunHeld)return;
  if(punchCooldown>0)return;
  punchT=0.18;punchCooldown=0.55;
  gpRumble(70,.3,.3);
  beep(180,.06,'sawtooth',.25);beep(120,.08,'triangle',.15);
  // check if an animatronic is close enough to hit (melee range ~2.5 units)
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw);
  for(const [id,ch] of Object.entries(chars)){
    if(ch.dead||!ch.model.visible)continue;
    const dx=ch.x-P.x,dz=ch.z-P.z;
    const dist=Math.hypot(dx,dz);
    if(dist>2.5)continue;
    const dot=(fx*dx+fz*dz)/dist;
    if(dot>Math.cos(0.55)){
      hitAnimatronicGun(id,ch);
      if(!ch.dead)toast('👊 Hit!',1200);
      return;
    }
  }
  leetrapShot(fx,fz,2.5,.55);
}

function initCombat(){
  playerHP=maxHP();gunHeld=false;gunAmmo=0;hitFlashT=0;killFlashT=0;
  for(const ch of Object.values(chars)){ch.hp=3;ch.dead=false;}
  buildFPArm();
  if(!muzzleLight){muzzleLight=new THREE.PointLight(0xffaa00,0,4);camera.add(muzzleLight);applyGraphics();}
  muzzleLight.intensity=0;
  // rebuild gun pickups
  gunPickups.forEach(g=>{try{scene.remove(g.mesh);}catch(e){}});
  gunPickups=[];
  GUN_SPOTS.forEach(([x,z,room])=>{
    const mesh=makeGunMesh();mesh.position.set(x,.5,z);scene.add(mesh);
    gunPickups.push({mesh,x,z,room,active:true,respawnT:0});
  });
  document.getElementById('gun-hud').style.display='flex';
  document.getElementById('player-hp-wrap').style.display='flex';
  updateGunHUD();updatePlayerHPUI();
}

function makeGunMesh(){
  const g=new THREE.Group();
  const mat=new THREE.MeshStandardMaterial({color:0x00ff88,emissive:0x004422,emissiveIntensity:1.5,metalness:.8,roughness:.2});
  const body=new THREE.Mesh(new THREE.BoxGeometry(.38,.12,.52),mat);g.add(body);
  const barrel=new THREE.Mesh(new THREE.BoxGeometry(.06,.06,.32),mat);barrel.position.set(0,.04,-.42);g.add(barrel);
  const grip=new THREE.Mesh(new THREE.BoxGeometry(.1,.24,.12),mat);grip.position.set(0,-.14,.09);g.add(grip);
  return g;
}

function updateCombat(dt){
  if(!S.running)return;
  const t=clock.elapsedTime;
  gunPickups.forEach(gp=>{
    if(!gp.active){gp.respawnT-=dt;if(gp.respawnT<=0){gp.active=true;gp.mesh.visible=true;beep(880,.07,'square',.08);}return;}
    gp.mesh.rotation.y=t*2.2;
    gp.mesh.position.y=.45+Math.sin(t*2.8+gp.x)*.1;
    if(Math.hypot(gp.x-P.x,gp.z-P.z)<1.2){
      gp.active=false;gp.mesh.visible=false;gp.respawnT=55;
      gunHeld=true;gunAmmo+=6+(S.ammoBonus||0);updateGunHUD();pickupSound();
      toast('🔫 Picked up a gun! '+gunAmmo+' ammo remaining',3000);
    }
  });
  if(hitFlashT>0){
    hitFlashT-=dt;
    const v=Math.max(0,hitFlashT/.7);
    document.getElementById('hit-vignette').style.opacity=v;
    document.getElementById('hit-vignette').style.transition='none';
    if(hitFlashT<=0)document.getElementById('hit-vignette').style.opacity=0;
  }
  if(killFlashT>0){killFlashT-=dt;if(killFlashT<=0)document.getElementById('kill-flash').style.display='none';}
  if(muzzleLight)muzzleLight.intensity*=Math.max(0,1-dt*30);
  updateAnimHealthBars();
}

function shootGun(){
  if(!S.running||S.dead||S.downed||S.camUp||isAnimatronicPlayer)return;
  if(!gunHeld){toast('❌ No gun — find one in the pizzeria!',2500);return;}
  if(gunAmmo<=0){beep(80,.15,'sawtooth',.2);toast('🔫 Out of ammo! Find another gun.',2500);return;}
  gunAmmo--;updateGunHUD();
  if(muzzleLight)muzzleLight.intensity=4;
  if(gunOnBird()&&birdMount){birdMount.userData.headGun.position.z=.15;} // recoil on Big Blue's head
  else if(fpArm){fpArm.position.z=-0.38;fpArm.rotation.x=0.48;}
  gpRumble(90,.4,.7);
  beep(900,.05,'sawtooth',.35);beep(600,.08,'sawtooth',.15);
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw);
  let hit=false;
  for(const [id,ch] of Object.entries(chars)){
    if(!ch.model.visible||ch.dead||ch.hp<=0)continue;
    const dx=ch.x-P.x,dz=ch.z-P.z;
    const dist=Math.hypot(dx,dz);
    if(dist>14)continue;
    const dot=(fx*dx+fz*dz)/dist;
    if(dot>Math.cos(0.38)){hitAnimatronicGun(id,ch);hit=true;}
  }
  if(leetrapShot(fx,fz,14,.38))hit=true;
  if(!hit)beep(200,.04,'triangle',.06);
}

// Animatronics standing on the show stage can't be hurt
const onStage=ch=>isStage(cellOf(ch.x),cellOf(ch.z));
function stageBlocked(by){
  beep(1400,.05,'square',.12);beep(1800,.08,'square',.1);
  const msg="🛡️ You can't hurt the animatronics while they're on the stage!";
  if(by&&!by.local)coopSend(by.pid,{type:'COOP_TOAST',msg});else toast(msg,2200);
}
function hitAnimatronicGun(id,ch,byG){
  if(onStage(ch)){stageBlocked(byG);return;}
  beep(280,.1,'sawtooth',.2);
  if(coopClient()){coopToHost({type:'COOP_HIT',id});return;}
  // the computer-run Eater doesn't go down: getting hit just sends him scurrying away
  if(id==='eater'&&!ch.playerControlled){eaterFleeCh(ch,'🕷️ Eater got hit and scurried away!',byG);return;}
  ch.hp=Math.max(0,ch.hp-1);
  updateAnimHealthBars();
  if(ch.hp<=0)killAnimatronic(id,ch,byG);
}
const KILL_REWARD=30; // Faz-Tokens for taking down an animatronic
function showKillFlash(id){
  const name=(CHARS[id]||{name:id}).name;
  shopGiveTokens(KILL_REWARD);
  beep(120,.4,'sawtooth',.4);beep(80,.5,'sawtooth',.3);
  const kf=document.getElementById('kill-flash');
  kf.innerHTML='💀 '+escHtml(name.toUpperCase())+' DOWN!<br><span style="font-size:.75rem;color:#ffcc00">+'+KILL_REWARD+' 💰 FAZ-TOKENS</span>';
  kf.style.display='block';killFlashT=2.5;
  const el=document.getElementById('ahp-'+id);if(el)el.style.display='none';
}

function killAnimatronic(id,ch,byG){
  // a taken-down animatronic disappears completely and stays gone for a while
  ch.dead=true;ch.model.visible=false;ch.mode='idle';ch.stunT=0;ch.hitCD=0;ch.moving=false;
  const home=id==='lily'?'5':'1A';ch.room=home;
  const sp=spotOf(id,home);ch.x=sp[0];ch.z=sp[1];ch.path=[];
  const name=(CHARS[id]||{name:id}).name;
  const ctrl0=Object.entries(animatronicClaims).find(([,a])=>a===id)?.[0];
  const goneSecs=ctrl0?ANIM_WAIT:55+S.night*8;
  if(byG){coopSend(byG.pid,{type:'KILL_CREDIT',id});beep(120,.4,'sawtooth',.3);}
  else showKillFlash(id);
  if(MODE==='host'&&Object.keys(coopGuardsMap).length)coopToastAll(`💥 ${byG?byG.name:(MY_NAME||'Host')} took down ${name}! Gone for about ${goneSecs} seconds.`);
  else toast(`🔫 ${name} eliminated! +${KILL_REWARD} FAZ-TOKENS · gone for about ${goneSecs} seconds`,3500);
  // A player-controlled animatronic waits in the Parts Room and then comes back on the stage
  const ctrl=Object.entries(animatronicClaims).find(([,a])=>a===id)?.[0];
  if(ctrl){
    if(ctrl==='host')animDeathLocal(ANIM_WAIT);else coopSend(ctrl,{type:'ANIM_DEAD',secs:ANIM_WAIT});
    setTimeout(()=>{
      if(!S.running)return;
      ch.dead=false;ch.hp=3;ch.model.visible=true;ch.x=sp[0];ch.z=sp[1];
      if(ctrl==='host')animRespawnLocal(sp[0],sp[1]);else coopSend(ctrl,{type:'ANIM_RESPAWN',x:sp[0],z:sp[1]});
    },ANIM_WAIT*1000);
    return;
  }
  // Respawn after delay
  const respawnDelay=goneSecs*1000,night=S.night;
  setTimeout(()=>{if(!S.running||S.night!==night||!ch.dead)return;ch.dead=false;ch.hp=3;ch.model.visible=true;ch.mode='idle';ch.timer=3+Math.random()*5;ch.x=sp[0];ch.z=sp[1];ch.idx=0;},respawnDelay);
}
// ── Animatronic players who get taken down wait in the Parts Room (behind the show stage) ──
const ANIM_WAIT=15;
function animDeathLocal(secs){
  if(!isAnimatronicPlayer)return;
  S.animDead=true;S.animDeadT=secs;
  const my=chars[myAnimatronic];if(my)my.model.visible=false;
  if(!Lt.waitRoom){Lt.waitRoom=new THREE.PointLight(0xff3322,0,7,1.5);Lt.waitRoom.position.set(37,2.6,3);scene.add(Lt.waitRoom);}
  Lt.waitRoom.intensity=.9;
  const w=document.getElementById('anim-wait');w.classList.remove('going');w.style.display='flex';
  document.getElementById('aw-big').textContent='💀 YOU WERE TAKEN DOWN!';
  document.getElementById('aw-sub').textContent='Waiting in the Parts Room...';
  beep(140,.5,'sawtooth',.3,60);
}
function animWaitTick(dt){
  S.animDeadT=Math.max(0,S.animDeadT-dt);
  // sit in the Parts Room, looking at the spare suit
  P.yaw=-Math.PI/2+Math.sin(performance.now()/1400)*.25;P.pitch=-.05;
  camera.position.set(34.9,1.5,3);camera.rotation.order='YXZ';camera.rotation.set(P.pitch,P.yaw,0);
  const w=document.getElementById('anim-wait'),secs=Math.ceil(S.animDeadT);
  document.getElementById('aw-count').textContent=secs>0?secs:'';
  if(S.animDeadT<=3&&!w.classList.contains('going')){
    w.classList.add('going');
    document.getElementById('aw-big').textContent='GOING BACK...';
    document.getElementById('aw-sub').textContent='Get ready to get the players!';
    beep(440,.15,'square',.2);
  }
}
function animRespawnLocal(x,z){
  if(!isAnimatronicPlayer)return;
  S.animDead=false;
  document.getElementById('anim-wait').style.display='none';
  if(Lt.waitRoom)Lt.waitRoom.intensity=0;
  P.x=x;P.z=z;P.yaw=Math.PI;P.pitch=0;
  const my=chars[myAnimatronic];if(my){my.model.visible=true;my.dead=false;my.x=x;my.z=z;}
  [523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,.12,'square',.25),i*90));
  toast('🎭 You\'re back on the stage! GO GET THE PLAYERS!',3000);
}

function updateAnimHealthBars(){
  const cam=S.camUp?secCam:camera;
  for(const [id,ch] of Object.entries(chars)){
    const el=document.getElementById('ahp-'+id);if(!el)continue;
    if(!ch.model.visible||ch.dead||ch.hp>=3||!S.running){el.style.display='none';continue;}
    const wp=new THREE.Vector3(ch.x,2.6,ch.z);wp.project(cam);
    if(wp.z>1||wp.z<-1){el.style.display='none';continue;}
    const dist=Math.hypot(ch.x-P.x,ch.z-P.z);
    if(dist>16){el.style.display='none';continue;}
    el.style.display='block';
    el.style.left=(wp.x*.5+.5)*window.innerWidth+'px';
    el.style.top=(-.5*wp.y+.5)*window.innerHeight+'px';
    el.querySelector('.ahp-fill').style.width=(ch.hp/3*100)+'%';
  }
}

function updateGunHUD(){
  const txt=document.getElementById('gun-ammo-txt');
  if(txt){txt.textContent=gunHeld?gunAmmo:'--';txt.className='gun-ammo-txt'+(gunAmmo===0&&gunHeld?' empty':'');}
  const icon=document.getElementById('gun-ammo-icon');
  if(icon)icon.textContent=gunHeld?'🔫':'';
  updateFPArmGun();
}

function updatePlayerHPUI(){
  const fill=document.getElementById('player-hp-fill');
  if(fill)fill.style.width=(playerHP/maxHP()*100)+'%';
  const lbl=document.getElementById('player-hp-lbl');
  if(lbl)lbl.style.color=playerHP<=35?'#ff4444':'#aa3333';
}

// Shoot on left click while in-game
document.addEventListener('mousedown',e=>{
  if(GS&&S.running&&e.button===0&&locked&&gsLeverTry())return; // 🕹️ Kivo's Blast: click the lever you walked up to
  if(BQ.sky&&S.running){if(e.button===0&&locked)skyAttack('punch');else if(e.button===2)skyAttack('beam');return;} // the boss fight: click = punch, right-click = golden beam
  if(e.button===0&&locked&&S.running&&isAnimatronicPlayer&&myAnimatronic==='jumpbox'){animJumpboxPop();return;} // Jumpbox: click to pop out
  if(e.button!==0||!locked||!S.running||S.dead||S.camUp||isAnimatronicPlayer||lobbyActive)return;
  shootGun();
});

// ═══════════ SHOP ═══════════
const SHOP_ITEMS={
  party:  {name:'Party Animal', emoji:'🎉',desc:'Life of the party!',          price:50, bodyCol:0xff44aa,headCol:0xffcc00,hatType:'party'},
  ninja:  {name:'Night Ninja',  emoji:'🥷',desc:'Silent and deadly.',           price:60, bodyCol:0x111111,headCol:0x222222,hatType:null},
  pirate: {name:'Pirate Guard', emoji:'🏴‍☠️',desc:"Arr, check them cams.",      price:65, bodyCol:0x553311,headCol:0xcc9944,hatType:'pirate'},
  space:  {name:'Space Cadet',  emoji:'🚀',desc:'One giant scare step.',        price:80, bodyCol:0x334466,headCol:0xaabbcc,hatType:'helmet'},
  vampire:{name:'Vampire Guard',emoji:'🧛',desc:'Children of the night.',       price:85, bodyCol:0x330022,headCol:0xcc2244,hatType:null},
  robot:  {name:'Robot Unit',   emoji:'🤖',desc:'Error 404: fear not found.',   price:90, bodyCol:0x2244aa,headCol:0x4466cc,hatType:'antenna'},
  wizard: {name:'Dark Wizard',  emoji:'🧙',desc:'Ancient arcane arts.',         price:100,bodyCol:0x220044,headCol:0x884488,hatType:'wizhat'},
  golden: {name:'Golden VIP',   emoji:'⭐',desc:'One-of-a-kind prestige.',      price:150,bodyCol:0xddaa00,headCol:0xffdd44,hatType:'crown'},
  cosmic: {name:'Cosmic',       emoji:'🌌',desc:'Bundle-exclusive cosmic.',     price:0,  bodyCol:0x330066,headCol:0x9900ff,hatType:'star', exclusive:true},
  chef:   {name:'Pizza Chef',   emoji:'👨‍🍳',desc:'Extra cheese, extra scared.',  price:55, bodyCol:0xeeeeee,headCol:0xffccaa,hatType:'chef'},
  cat:    {name:'Black Cat',    emoji:'🐱',desc:'Nine lives. Use them wisely.', price:60, bodyCol:0x222222,headCol:0x333333,hatType:'cat'},
  cowboy: {name:'Cowboy Guard', emoji:'🤠',desc:'This pizzeria ain\'t big enough.',price:70,bodyCol:0x8b5a2b,headCol:0xd2a679,hatType:'cowboy'},
  bunny:  {name:'Easter Bunny', emoji:'🐰',desc:'Hop to the office, fast!',     price:75, bodyCol:0xffccee,headCol:0xffffff,hatType:'bunny'},
  magician:{name:'Magician',    emoji:'🎩',desc:'Now you see me... now you don\'t.',price:95,bodyCol:0x111122,headCol:0xffddcc,hatType:'tophat'},
  santa:  {name:'Santa Guard',  emoji:'🎅',desc:'Making a list of animatronics.',price:110,bodyCol:0xcc0000,headCol:0xffccaa,hatType:'santa'},
  angel:  {name:'Angel',        emoji:'😇',desc:'Bundle-exclusive. Glowing halo!',price:0, bodyCol:0xffffff,headCol:0xffeedd,hatType:'halo', exclusive:true},
  devil:  {name:'Little Devil', emoji:'😈',desc:'Bundle-exclusive. Spicy horns!', price:0, bodyCol:0xaa0000,headCol:0xff3333,hatType:'horns',exclusive:true},
  balloonbuddy:{name:'Balloon Buddy',emoji:'🎈',desc:'Bundle-exclusive. Spinny hat!',price:0,bodyCol:0x1a55dd,headCol:0xffc98a,hatType:'propeller',exclusive:true},
  keevysuit:{name:'Keevy Suit', emoji:'🦉',desc:'Bundle-exclusive. Become Keevy!',price:0, bodyCol:0x6b3a1a,headCol:0x8b5a2b,hatType:'tophat',exclusive:true},
  ownersuit:{name:"Owner's Suit",emoji:'👑',desc:'Only for the owner of Five Nights at Keevy\'s! Golden suit, purple top hat, golden watch.',
    price:0,bodyCol:0xffc61a,headCol:0xffddaa,hatType:'ownerhat',ownerOnly:true,shoes:0x5a3311,watch:true,suit:true},
};
Object.assign(SHOP_ITEMS,{
  firefighter:{name:'Firefighter',  emoji:'🚒',desc:'Puts out fires AND animatronics.',price:85, bodyCol:0x2a2a2a,headCol:0xffccaa,hatType:'firehat'},
  police:     {name:'Police Guard', emoji:'👮',desc:'Freeze! Pizzeria police!',      price:85, bodyCol:0x1a2a5a,headCol:0xffccaa,hatType:'policecap'},
  knight:     {name:'Knight',       emoji:'🛡️',desc:'Clanky armor, brave heart.',   price:120,bodyCol:0x9aa3ad,headCol:0xb8c0c8,hatType:'knighthelm'},
  viking:     {name:'Viking',       emoji:'🪓',desc:'Raids the pizza buffet.',       price:95, bodyCol:0x6b4a2a,headCol:0xffccaa,hatType:'viking'},
  clown:      {name:'Silly Clown',  emoji:'🤡',desc:'Honk honk! Scary or funny?',    price:70, bodyCol:0xffdd22,headCol:0xffffff,hatType:'clownwig'},
  detective:  {name:'Detective',    emoji:'🕵️',desc:'Solving the case of the missing pizza.',price:90,bodyCol:0x8a6a3a,headCol:0xffccaa,hatType:'detective'},
  witch:      {name:'Witch',        emoji:'🧹',desc:'Double, double, pizza trouble.',price:100,bodyCol:0x2a103a,headCol:0xaaddaa,hatType:'witchhat'},
  graduate:   {name:'Graduate',     emoji:'🎓',desc:'Top of Night Guard School.',    price:75, bodyCol:0x111111,headCol:0xffccaa,hatType:'gradcap'},
  builder:    {name:'Builder',      emoji:'👷',desc:'Fixing the doors, one bolt at a time.',price:65,bodyCol:0xff8800,headCol:0xffccaa,hatType:'hardhat'},
  baseball:   {name:'Baseball Star',emoji:'⚾',desc:'Home run right past Keevy!',    price:60, bodyCol:0xeeeeee,headCol:0xffccaa,hatType:'cap',hatCol:0xcc1122},
  superhero:  {name:'Superhero',    emoji:'🦸',desc:'Cape included. Flying not included.',price:130,bodyCol:0x2244cc,headCol:0xffccaa,hatType:'supermask',capeCol:0xdd1122},
  dino:       {name:'Dino Hoodie',  emoji:'🦖',desc:'Rawr means "I love pizza".',    price:110,bodyCol:0x33aa44,headCol:0xffccaa,hatType:'dinohood'},
  crewmate:   {name:'Crewmate',     emoji:'🧑‍🚀',desc:'Among Us style! A puffy red space crewmate with a shiny visor and a backpack. Kinda sus...',price:120,bodyCol:0xc51111,headCol:0xc51111,crewmate:true},
  pumpkinhead:{name:'Pumpkin Head', emoji:'🎃',desc:'Bundle-exclusive. A glowing jack-o\'-lantern!',price:0,bodyCol:0x2a1a3a,headCol:0xff8800,hatType:'pumpkin',exclusive:true},
  banana:     {name:'Banana Suit',  emoji:'🍌',desc:'Bundle-exclusive. Simply a-peeling.',price:0,bodyCol:0xffe135,headCol:0xffe135,hatType:'banana',exclusive:true},
  captainkeevy:{name:'Captain Keevy',emoji:'🦉',desc:'Bundle-exclusive. The hero this pizzeria needs.',price:0,bodyCol:0x8b5a2b,headCol:0x8b5a2b,hatType:'supermask',capeCol:0xffcc00,exclusive:true},
  dragonking: {name:'Dragon King',  emoji:'🐲',desc:'Bundle-exclusive. Ruler of all knights.',price:0,bodyCol:0x8a1a1a,headCol:0xb8c0c8,hatType:'knighthelm',plumeCol:0xffcc00,exclusive:true},
});
SHOP_ITEMS.creatorhoodie={name:'Creator Hoodie',emoji:'🎧',desc:'Content creators only! Streamer hoodie with a glowing headset and mic.',
  price:0,bodyCol:0x11b5a8,headCol:0xffd2a8,hatType:'headset',creatorOnly:true};
// Content creators (and the owner) get the creator perks
function myName(){const el=document.getElementById('tsNameInput');return el?el.value:'';}
function creatorPerks(name){const n=name===undefined?myName():name;return isCreatorName(n)||isOwnerName(n);}
// The Owner's Suit only shows while the player's name is KEEVE; creator items only for creators
function wornCostume(){
  if(equippedCostume==='ownersuit'&&!IS_OWNER)return 'default';
  if(SHOP_ITEMS[equippedCostume]&&SHOP_ITEMS[equippedCostume].creatorOnly&&!creatorPerks())return 'default';
  return equippedCostume;
}
function wornPet(){return equippedPet&&SHOP_PETS[equippedPet]&&(!SHOP_PETS[equippedPet].creatorOnly||creatorPerks())?equippedPet:null;}
const SHOP_BUNDLES=[
  {id:'bundle_starter',name:'Starter Pack',  emoji:'🎁',desc:'Perfect for new players.',      items:['party','ninja','pirate'],           price:140,save:35, col:'#33aa55'},
  {id:'bundle_dark',   name:'Dark Arts',     emoji:'🌑',desc:'Three spooky night outfits.',   items:['vampire','robot','ninja'],          price:190,save:45, col:'#8822cc'},
  {id:'bundle_legend', name:'LEGENDARY',     emoji:'🌟',desc:'Includes EXCLUSIVE 🌌 Cosmic!',  items:['golden','space','wizard','cosmic'], price:380,save:120,col:'#cc8800'},
  {id:'bundle_holiday',name:'Holiday Party', emoji:'🎄',desc:'Three festive favorites.',       items:['bunny','santa','cat'],              price:200,save:45, col:'#22aa88'},
  {id:'bundle_heaven', name:'Heaven & Heck', emoji:'😇',desc:'2 EXCLUSIVES: 😇 Angel + 😈 Devil!',items:['angel','devil'],                  price:160,save:40, col:'#ff6644'},
  {id:'bundle_fan',    name:'Animatronic Fan Club',emoji:'🐻',desc:'EXCLUSIVE 🦉 Keevy Suit + 🎈 Balloon Buddy!',items:['chef','keevysuit','balloonbuddy'],price:240,save:60,col:'#4488ff'},
  {id:'bundle_heroes', name:'Heroes Squad',  emoji:'🦸',desc:'EXCLUSIVE 🦉 Captain Keevy + 3 heroes!',items:['firefighter','police','superhero','captainkeevy'],price:260,save:40,col:'#3366ff'},
  {id:'bundle_spooky', name:'Spooky Season', emoji:'🎃',desc:'EXCLUSIVE 🎃 Pumpkin Head!',            items:['witch','detective','pumpkinhead'],  price:170,save:20, col:'#ff8800'},
  {id:'bundle_medieval',name:'Medieval Legends',emoji:'🏰',desc:'EXCLUSIVE 🐲 Dragon King!',          items:['knight','viking','dragonking'],     price:190,save:25, col:'#c08a4a'},
  {id:'bundle_silly',  name:'Silly Pack',    emoji:'🤪',desc:'EXCLUSIVE 🍌 Banana Suit!',             items:['clown','dino','baseball','banana'], price:210,save:30, col:'#e6c200'},
];
// One-night power-ups: each one you own is used up automatically at the start of your next night
const SHOP_GEAR={
  pistol:{name:'Starter Pistol',emoji:'🔫',desc:'Start your next night holding a loaded gun (6 shots).',price:35},
  armor: {name:'Armor Vest',    emoji:'🛡️',desc:'Blocks the first time an animatronic catches you.',price:45},
  shoes: {name:'Speed Sneakers',emoji:'👟',desc:'Walk and run 20% faster for a whole night.',price:30},
  medkit:{name:'Med Kit',       emoji:'💊',desc:'Press H (or R3) during the night to heal 50 HP.',price:40},
  battery:{name:'Battery Pack', emoji:'🔋',desc:'Power drains 15% slower all night (when you host or play solo).',price:35},
  goggles:{name:'Night-Vision Goggles',emoji:'🥽',desc:'Your flashlight shines brighter, wider and farther.',price:45},
  lucky:  {name:'Lucky Charm',  emoji:'🍀',desc:'+50% Faz-Tokens if you survive the night.',price:50},
  ammo:   {name:'Ammo Box',     emoji:'📦',desc:'+10 extra bullets every time you pick up a gun.',price:30},
};
let gearOwned={};
// Pets follow you around during nights and warn you when an animatronic gets close
const SHOP_PETS={
  puppy: {name:'Puppy',      emoji:'🐶',desc:'Loyal and loud. Barks at danger!',      price:80, type:'dog',   col:0xc8873d,col2:0xffffff},
  kitty: {name:'Kitty',      emoji:'🐱',desc:'Sneaky, fluffy, always watching.',      price:80, type:'cat',   col:0x999999,col2:0xffbbcc},
  bunbun:{name:'Bun Bun',    emoji:'🐰',desc:'Hops everywhere you go.',               price:90, type:'bunny', col:0xffffff,col2:0xffaacc},
  batty: {name:'Batty',      emoji:'🦇',desc:'Flaps around your head. Squeaks!',      price:110,type:'bat',   col:0x2a1a33,col2:0xff3355,fly:true},
  boo:   {name:'Boo',        emoji:'👻',desc:'A friendly little ghost.',              price:130,type:'ghost', col:0xeeffff,col2:0x111111,fly:true},
  minikeevy:{name:'Mini Keevy',emoji:'🦉',desc:'A tiny animatronic owl... on YOUR side.', price:160,type:'owl',  col:0x5a5a5a,col2:0xff2200,fly:true},
  dragon:{name:'Baby Dragon',emoji:'🐉',desc:'Rare! Flies beside you, flapping wings.',price:250,type:'dragon',col:0x22aa44,col2:0xffcc00,fly:true},
  drone: {name:'Camera Drone',emoji:'📹',desc:'Content creators only! Films your every move. 🔴 REC',price:0,type:'drone',col:0x22262e,col2:0xff2244,fly:true,creatorOnly:true},
};
Object.assign(SHOP_PETS,{
  penguin:  {name:'Pebbles',          emoji:'🐧',desc:'A waddling penguin. Loves pizza fish.',   price:120,type:'penguin',col:0x1a1a22,col2:0xff9900},
  fox:      {name:'Foxy Jr.',         emoji:'🦊',desc:'Quick, clever and super fluffy.',          price:140,type:'fox',    col:0xe0702a,col2:0xffffff},
  owl:      {name:'Hoot',             emoji:'🦉',desc:'A night owl, perfect for night shifts!',  price:150,type:'owl',    col:0x8a6a44,col2:0xffcc33,fly:true},
  slime:    {name:'Gloop',            emoji:'🟢',desc:'Bouncy, squishy and always smiling.',     price:100,type:'slime',  col:0x44ee66,col2:0x111111},
  unicorn:  {name:'Sparkle',          emoji:'🦄',desc:'Rare! A tiny unicorn with a golden horn.',price:300,type:'unicorn',col:0xffffff,col2:0xff66cc},
  goldkeevy:{name:'Mini Golden Keevy',emoji:'👾',desc:'Super rare! A glowing golden owl... but friendly.',price:350,type:'owl',  col:0xd4a017,col2:0xffffff,metal:true,fly:true},
});
let ownedPets=new Set(),equippedPet=null;
// Flashlight beam colors
const SHOP_FLASH={
  classic:{name:'Classic',      desc:'The trusty warm white beam.',     price:0,  col:0xfff5dd,css:'#fff5dd'},
  red:    {name:'Red Alert',    desc:'Spooky red light.',               price:40, col:0xff3333,css:'#ff3333'},
  green:  {name:'Toxic Green',  desc:'Glowing, slimy green.',           price:40, col:0x44ff66,css:'#44ff66'},
  blue:   {name:'Ice Blue',     desc:'Cool and calm... until Keevy shows up.',price:40,col:0x55aaff,css:'#55aaff'},
  purple: {name:'Purple Haze',  desc:'A mysterious purple glow.',       price:50, col:0xaa55ff,css:'#aa55ff'},
  gold:   {name:'Golden Beam',  desc:'Shine like Golden Keevy.',        price:80, col:0xffcc33,css:'#ffcc33'},
  rainbow:{name:'Rainbow Beam', desc:'Cycles through every color!',     price:150,rainbow:true,css:'conic-gradient(#ff2d55,#ff9500,#ffd60a,#34c759,#0a84ff,#bf5af2,#ff2d55)'},
};
let flashOwned=new Set(['classic']),equippedFlash='classic';

let fazTokens=0,ownedCostumes=new Set(['default']),equippedCostume='default',costumePaid={};
let shopTab='store';
const SHOP_DEFAULT_ITEM={name:'Security Guard',emoji:'🛡️',desc:'Your original guard uniform. Always yours to keep.',price:0};

// Allocate the amount actually paid across newly acquired bundle items. The
// allocations sum to the bundle price, so selling a bundle never refunds more
// than half its price, even when it contains exclusive or already-owned items.
function shopBundleCosts(bundle,ids=bundle.items){
  const weights=ids.map(id=>SHOP_ITEMS[id].price||bundle.price/bundle.items.length);
  const total=weights.reduce((a,b)=>a+b,0);let remaining=bundle.price;
  return Object.fromEntries(ids.map((id,i)=>{
    const paid=i===ids.length-1?remaining:Math.floor(bundle.price*weights[i]/total);
    remaining-=paid;return [id,paid];
  }));
}
function shopCostumePaid(id){
  const item=SHOP_ITEMS[id];
  if(!item||item.ownerOnly||item.creatorOnly)return 0;
  if(Number.isSafeInteger(costumePaid[id])&&costumePaid[id]>=0)return costumePaid[id];
  // Older saves have no receipts. Use the lowest catalog/bundle allocation
  // instead of assuming that a discounted costume was bought at full price.
  const values=SHOP_BUNDLES.filter(b=>b.items.includes(id)).map(b=>shopBundleCosts(b)[id]);
  if(item.price>0)values.push(item.price);
  return values.length?Math.min(...values):0;
}

function shopLoad(){
  try{
    fazTokens=parseInt(localStorage.getItem('keevys_tokens')||'0')||0;
    const owned=JSON.parse(localStorage.getItem('keevys_owned')||'["default"]');
    ownedCostumes=new Set(owned);
    ownedCostumes.add('default');
    equippedCostume=localStorage.getItem('keevys_equipped')||'default';
    if(equippedCostume!=='default'&&!SHOP_ITEMS[equippedCostume])equippedCostume='default'; // retired outfits (like the Phantom)
    if(!ownedCostumes.has(equippedCostume))equippedCostume='default';
    gearOwned=JSON.parse(localStorage.getItem('keevys_gear')||'{}')||{};
    ownedPets=new Set((JSON.parse(localStorage.getItem('keevys_pets')||'[]')||[]).filter(id=>SHOP_PETS[id]));
    equippedPet=localStorage.getItem('keevys_pet')||null;
    if(!ownedPets.has(equippedPet))equippedPet=null;
    flashOwned=new Set(['classic',...(JSON.parse(localStorage.getItem('keevys_flashowned')||'[]')||[]).filter(id=>SHOP_FLASH[id])]);
    equippedFlash=localStorage.getItem('keevys_flash')||'classic';
    if(!flashOwned.has(equippedFlash))equippedFlash='classic';
  }catch(e){}
  try{
    const paid=JSON.parse(localStorage.getItem('keevys_costume_paid')||'{}');
    costumePaid=paid&&typeof paid==='object'&&!Array.isArray(paid)?paid:{};
  }catch(e){costumePaid={};}
  for(const id of ownedCostumes)costumePaid[id]=shopCostumePaid(id);
}
function shopSave(){
  try{
    localStorage.setItem('keevys_tokens',fazTokens);
    localStorage.setItem('keevys_owned',JSON.stringify([...ownedCostumes]));
    localStorage.setItem('keevys_equipped',equippedCostume);
    localStorage.setItem('keevys_costume_paid',JSON.stringify(costumePaid));
    localStorage.setItem('keevys_gear',JSON.stringify(gearOwned));
    localStorage.setItem('keevys_pets',JSON.stringify([...ownedPets]));
    if(equippedPet)localStorage.setItem('keevys_pet',equippedPet);else localStorage.removeItem('keevys_pet');
    localStorage.setItem('keevys_flashowned',JSON.stringify([...flashOwned]));
    localStorage.setItem('keevys_flash',equippedFlash);
  }catch(e){}
}
shopLoad();
// Draw after DOM is ready (costume loaded from localStorage)
requestAnimationFrame(()=>drawMirror());
addEventListener('load',()=>drawMirror());

// One shared renderer for every shop thumbnail, using the actual in-game models.
// Thumbnails render only when visible or explicitly rotated; no extra animation loop.
let shopPreviewRenderer=null,shopPreviewScene=null,shopPreviewCamera=null,shopPreviewObserver=null;
const shopPreviewModels=new Map();
function shopPreviewMarkup(kind,id,item){
  return `<button type="button" class="shop-preview" data-kind="${kind}" data-item="${id}" aria-label="Rotate 3D preview of ${coopEsc(item.name)}" onclick="shopRotatePreview(this)">
    <canvas width="400" height="300" aria-hidden="true"></canvas><span class="shop-preview-fallback">${item.emoji}</span><span class="shop-preview-hint">↻ ROTATE</span></button>`;
}
function shopInitPreviewRenderer(){
  if(shopPreviewRenderer)return;
  const r=new THREE.WebGLRenderer({antialias:true,alpha:true});
  r.setSize(400,300,false);r.setClearColor(0x000000,0);r.outputColorSpace=THREE.SRGBColorSpace;
  r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=1.05;
  shopPreviewRenderer=r;
  shopPreviewScene=new THREE.Scene();
  shopPreviewScene.add(new THREE.HemisphereLight(0xffffff,0x776699,.85));
  const key=new THREE.DirectionalLight(0xfff2df,1.4);key.position.set(-3,4,-5);shopPreviewScene.add(key);
  const rim=new THREE.DirectionalLight(0x99bbff,.8);rim.position.set(4,2,3);shopPreviewScene.add(rim);
  shopPreviewCamera=new THREE.PerspectiveCamera(32,4/3,.01,100);
}
function shopRenderPreview(button){
  try{
    shopInitPreviewRenderer();
    const kind=button.dataset.kind,id=button.dataset.item,key=kind+':'+id;
    let entry=shopPreviewModels.get(key);
    if(!entry){
      // The display-only mannequin can show restricted outfits without granting them.
      const model=kind==='pet'?buildPetModel(id):buildGuardAvatar('shop','KEEVE',id,0x334466,true);
      const bounds=new THREE.Box3().setFromObject(model),center=bounds.getCenter(new THREE.Vector3());
      const pivot=new THREE.Group();pivot.add(model);model.position.sub(center);
      entry={pivot,radius:Math.max(.1,bounds.getSize(new THREE.Vector3()).length()/2)};
      shopPreviewModels.set(key,entry);
    }
    entry.pivot.rotation.y=Number(button.dataset.angle)||0;
    const d=entry.radius/Math.sin(THREE.MathUtils.degToRad(16))*1.08;
    shopPreviewCamera.position.set(d*.42,d*.18,-d*.89);shopPreviewCamera.lookAt(0,0,0);
    shopPreviewScene.add(entry.pivot);
    shopPreviewRenderer.render(shopPreviewScene,shopPreviewCamera);
    shopPreviewScene.remove(entry.pivot);
    const canvas=button.querySelector('canvas'),ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(shopPreviewRenderer.domElement,0,0);
    button.classList.add('rendered');
  }catch(e){
    button.querySelector('.shop-preview-hint').textContent='3D unavailable';
    button.setAttribute('aria-label','3D preview unavailable');button.disabled=true;
  }
}
function shopRotatePreview(button){
  button.dataset.angle=(Number(button.dataset.angle)||0)+Math.PI/4;
  shopRenderPreview(button);
}
function shopObservePreviews(){
  if(shopPreviewObserver)shopPreviewObserver.disconnect();
  const buttons=document.querySelectorAll('#shop-body .shop-preview');
  if(!('IntersectionObserver' in window)){buttons.forEach(shopRenderPreview);return;}
  shopPreviewObserver=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{if(entry.isIntersecting){shopRenderPreview(entry.target);shopPreviewObserver.unobserve(entry.target);}});
  },{root:document.getElementById('shop-body'),rootMargin:'100px'});
  buttons.forEach(button=>shopPreviewObserver.observe(button));
}
function shopDisposePreviews(){
  if(shopPreviewObserver){shopPreviewObserver.disconnect();shopPreviewObserver=null;}
  const geometries=new Set(),materials=new Set();
  shopPreviewModels.forEach(({pivot})=>pivot.traverse(o=>{
    if(o.geometry)geometries.add(o.geometry);
    if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m));
  }));
  geometries.forEach(g=>g.dispose());materials.forEach(m=>{if(m.map)m.map.dispose();m.dispose();});
  shopPreviewModels.clear();
  if(shopPreviewRenderer){shopPreviewRenderer.dispose();shopPreviewRenderer.forceContextLoss();}
  shopPreviewRenderer=null;shopPreviewScene=null;shopPreviewCamera=null;
}
function shopOpen(){
  document.getElementById('shop-overlay').classList.add('show');
  document.getElementById('shop-feedback').textContent='';
  shopRefresh();
}
function shopClose(){
  document.getElementById('shop-overlay').classList.remove('show');
  shopDisposePreviews();
  drawMirror();
}
// SHOP / MY INVENTORY views (shopTab), and category tabs inside the shop view (shopCat)
let shopCat='costumes';
const SHOP_TABS=[['costumes','🎭 COSTUMES'],['bundles','📦 BUNDLES'],['pets','🐾 PETS'],['gear','🧰 GEAR'],['flash','🔦 FLASHLIGHTS']];
function shopSetTab(t){shopCat=t;shopRefresh();document.getElementById('shop-body').scrollTop=0;beep(700,.04,'square',.06);}
function shopSelectTab(tab){
  shopTab=tab==='inventory'?'inventory':'store';
  document.getElementById('shop-feedback').textContent='';
  shopRefresh();document.getElementById('shop-body').scrollTop=0;
}
function shopRefresh(){shopRenderTab();shopObservePreviews();}
function shopRenderTab(){
  document.getElementById('shop-token-count').textContent=fazTokens;
  document.getElementById('shop-store-tab').setAttribute('aria-pressed',String(shopTab==='store'));
  document.getElementById('shop-inventory-tab').setAttribute('aria-pressed',String(shopTab==='inventory'));
  const body=document.getElementById('shop-body');
  body.innerHTML='';
  if(shopTab==='inventory'){shopRenderInventory(body);return;}
  const tabs=document.createElement('div');tabs.className='shop-tabs';
  for(const [id,label] of SHOP_TABS){
    const b=document.createElement('button');b.className='shop-tab'+(shopCat===id?' active':'');b.textContent=label;b.onclick=()=>shopSetTab(id);tabs.appendChild(b);
  }
  body.appendChild(tabs);
  const section=(title,cls)=>{
    const t=document.createElement('div');t.className='shop-section-title';t.textContent=title;body.appendChild(t);
    const g=document.createElement('div');g.className=cls||'shop-grid';body.appendChild(g);return g;
  };
  if(shopCat==='bundles'){const bg=section('📦 BUNDLES: BEST VALUE + EXCLUSIVE COSTUMES','bundle-grid');SHOP_BUNDLES.forEach(b=>bg.appendChild(shopMakeBundle(b)));return;}
  if(shopCat==='pets'){shopPetsSection(section('🐾 PETS (follow you and warn you when animatronics are near)'));return;}
  if(shopCat==='gear'){shopGearSection(section('🧰 GEAR (used up at the start of your next night)'));return;}
  if(shopCat==='flash'){shopFlashSection(section('🔦 FLASHLIGHT COLORS (press F in the game to turn it on)'));return;}

  // ── Costumes ──
  const grid=section('🎭 COSTUMES');
  grid.appendChild(shopMakePlushCard());
  grid.appendChild(shopMakeVipCard());
  for(const [id,item] of Object.entries(SHOP_ITEMS))if(item.ownerOnly||item.creatorOnly)grid.appendChild(shopMakeCard(id,item));
  for(const [id,item] of Object.entries(SHOP_ITEMS)){
    if(item.exclusive||item.ownerOnly||item.creatorOnly)continue; // only show exclusives if owned
    grid.appendChild(shopMakeCard(id,item));
  }
  // show owned exclusives
  for(const [id,item] of Object.entries(SHOP_ITEMS)){
    if(item.exclusive&&ownedCostumes.has(id))grid.appendChild(shopMakeCard(id,item));
  }
}
function shopPetsSection(pgrid){for(const id of Object.keys(SHOP_PETS))pgrid.appendChild(shopMakePetCard(id));}
function shopGearSection(ggrid){for(const id of Object.keys(SHOP_GEAR))ggrid.appendChild(shopMakeGearCard(id));}

function shopMakePetCard(id){
    const p=SHOP_PETS[id];
    const owned=ownedPets.has(id),eq=equippedPet===id,can=fazTokens>=p.price,locked=p.creatorOnly&&!creatorPerks();
    const card=document.createElement('div');card.className='shop-card'+(owned?' owned':'')+(eq?' equipped':'')+(p.creatorOnly?' creator-card':'');
    const btn=locked?`<button class="shop-card-btn cant-buy">🔒 CONTENT CREATORS ONLY</button>`
      :eq?`<button class="shop-card-btn equip-btn" onclick="shopEquipPet(null)">✓ FOLLOWING · PUT AWAY</button>`
      :owned?`<button class="shop-card-btn equip-btn" onclick="shopEquipPet('${id}')">TAKE ALONG</button>`
      :p.creatorOnly?`<button class="shop-card-btn" onclick="shopBuyPet('${id}')">🎬 ADOPT (CREATOR)</button>`
      :`<button class="shop-card-btn${can?'':' cant-buy'}" onclick="shopBuyPet('${id}')">${can?'ADOPT':'CAN\'T AFFORD'}</button>`;
    card.innerHTML=`
      ${p.creatorOnly?'<span class="shop-exclusive-badge" style="background:#0d6e66;color:#bffff7">🎬 CREATOR ONLY</span>':''}
      ${shopPreviewMarkup('pet',id,p)}
      <div class="shop-card-name">${p.name}</div>
      <div class="shop-card-desc">${p.desc}</div>
      <div class="shop-card-price">${owned?'ADOPTED ❤️':p.creatorOnly?'FREE FOR CREATORS 🎬':'💰 '+p.price}</div>
      ${btn}`;
    return card;
}
function shopMakeGearCard(id,inventory=false){
    const g=SHOP_GEAR[id];
    const have=gearOwned[id]||0,canAfford=fazTokens>=g.price;
    const card=document.createElement('div');card.className='shop-card'+(have?' owned':'');
    card.innerHTML=`
      <div class="shop-card-emoji">${g.emoji}</div>
      <div class="shop-card-name">${g.name}</div>
      <div class="shop-card-desc">${g.desc}</div>
      <div class="shop-card-price">💰 ${g.price}${have?` · YOU HAVE ${have}`:''}</div>
      ${inventory?'':`<button class="shop-card-btn${canAfford?'':' cant-buy'}" onclick="shopBuyGear('${id}')">${canAfford?'BUY':'CAN\'T AFFORD'}</button>`}`;
    return card;
}
function shopFlashSection(fgrid){
  for(const [id,f] of Object.entries(SHOP_FLASH)){
    const owned=flashOwned.has(id),eq=equippedFlash===id,can=fazTokens>=f.price;
    const card=document.createElement('div');card.className='shop-card'+(owned?' owned':'')+(eq?' equipped':'');
    const btn=eq?`<button class="shop-card-btn equipped-lbl">✓ EQUIPPED</button>`
      :owned?`<button class="shop-card-btn equip-btn" onclick="shopEquipFlash('${id}')">EQUIP</button>`
      :`<button class="shop-card-btn${can?'':' cant-buy'}" onclick="shopBuyFlash('${id}')">${can?'BUY':'CAN\'T AFFORD'}</button>`;
    card.innerHTML=`
      <div class="flash-swatch" style="background:${f.css};box-shadow:0 0 18px ${f.rainbow?'#ffffffaa':f.css}"></div>
      <div class="shop-card-name">${f.name}</div>
      <div class="shop-card-desc">${f.desc}</div>
      <div class="shop-card-price${f.price===0?' free':''}">${f.price===0?'FREE':owned?'OWNED':'💰 '+f.price}</div>
      ${btn}`;
    fgrid.appendChild(card);
  }
}

function shopSellValue(kind,id){
  if(kind==='costume')return ownedCostumes.has(id)?Math.floor(shopCostumePaid(id)/2):0;
  if(kind==='pet'){
    const p=SHOP_PETS[id];return p&&ownedPets.has(id)&&!p.creatorOnly?Math.floor(p.price/2):0;
  }
  if(kind==='gear')return SHOP_GEAR[id]&&gearOwned[id]>0?Math.floor(SHOP_GEAR[id].price/2):0;
  return 0;
}
function shopRenderInventory(body){
  const note=document.createElement('p');note.className='shop-inventory-note';
  note.textContent='Equip your favorites or sell items for Faz-Tokens. Each card shows its refund. Free rewards and your original uniform stay yours. Gear sales return one unused item at a time.';
  body.appendChild(note);
  const sections=[
    ['YOUR COSTUMES','costume',[...ownedCostumes].filter(id=>id==='default'||SHOP_ITEMS[id]),id=>shopMakeCard(id,SHOP_ITEMS[id]||SHOP_DEFAULT_ITEM)],
    ['YOUR PETS','pet',[...ownedPets].filter(id=>SHOP_PETS[id]),id=>shopMakePetCard(id)],
    ['UNUSED GEAR','gear',Object.keys(SHOP_GEAR).filter(id=>gearOwned[id]>0),id=>shopMakeGearCard(id,true)]
  ];
  for(const [title,kind,ids,makeCard] of sections){
    const heading=document.createElement('h3');heading.className='shop-section-title';heading.textContent=title;body.appendChild(heading);
    if(!ids.length){const empty=document.createElement('p');empty.className='shop-inventory-note';empty.textContent='Nothing here yet. Visit the shop to pick something out.';body.appendChild(empty);continue;}
    const grid=document.createElement('div');grid.className='shop-grid';
    for(const id of ids){
      const card=makeCard(id),refund=shopSellValue(kind,id);
      card.dataset.inventoryKind=kind;card.dataset.inventoryItem=id;
      if(kind==='costume')card.querySelector('.shop-card-price').textContent=id==='default'?'STANDARD ISSUE':'OWNED';
      if(refund>0){
        const sell=document.createElement('button');sell.className='shop-card-btn sell-btn';sell.type='button';
        sell.textContent=`SELL ${kind==='gear'?'ONE ':''}FOR ${refund} TOKENS`;
        sell.onclick=()=>shopSell(kind,id);card.appendChild(sell);
      }else{
        const label=document.createElement('div');label.className='shop-inventory-note';label.textContent='Not for sale';card.appendChild(label);
      }
      grid.appendChild(card);
    }
    body.appendChild(grid);
  }
}
function shopSell(kind,id){
  const refund=shopSellValue(kind,id);
  if(refund<=0)return;
  const item=(kind==='costume'?SHOP_ITEMS:kind==='pet'?SHOP_PETS:SHOP_GEAR)[id];
  if(!confirm(`Sell ${kind==='gear'?'one ':''}${item.name} for ${refund} Faz-Tokens?${kind==='costume'&&equippedCostume===id?' You will switch back to your original uniform.':kind==='pet'&&equippedPet===id?' This pet will stop following you.':''}`))return;
  if(kind==='costume'){
    ownedCostumes.delete(id);delete costumePaid[id];
    if(equippedCostume===id)equippedCostume='default';
  }else if(kind==='pet'){
    ownedPets.delete(id);if(equippedPet===id)equippedPet=null;
  }else gearOwned[id]--;
  fazTokens+=refund;shopSave();shopRefresh();drawMirror();
  document.getElementById('shop-feedback').textContent=`Sold ${item.name} for ${refund} Faz-Tokens.`;
  document.getElementById('shop-inventory-tab').focus();
}

// The Little Keevy plush: a prize for 2nd place in a mini Keevy statue hunt. Worn on your shoulder with any costume.
function shopMakePlushCard(){
  const won=MY_PRIZES.plush,on=plushOn();
  const card=document.createElement('div');card.className='shop-card has-rarity rar-shine'+(won?' owned':'')+(on?' equipped':'');card.style.setProperty('--rar','#c8d0d8');
  card.innerHTML=`<span class="shop-exclusive-badge" style="background:#c8d0d8;color:#222">🥈 PRIZE</span>
    <div class="shop-card-emoji">🦉</div>
    <div class="rarity-tag">PRIZE</div>
    <div class="shop-card-name">Little Keevy Plush</div>
    <div class="shop-card-desc">A soft little Keevy in a top hat that sits on your shoulder. Wear it with any costume!</div>
    <div class="shop-card-price">${won?'WON 🥈':'🥈 2nd place in a mini Keevy statue hunt'}</div>
    <button class="shop-card-btn${won?(on?' equipped-lbl':' equip-btn'):' cant-buy'}">${won?(on?'✓ ON YOUR SHOULDER · TAKE OFF':'PUT IT ON'):'🔒 WIN IT IN A STATUE HUNT'}</button>`;
  if(won)card.querySelector('button').onclick=()=>{try{localStorage.setItem('keevys_plush',on?'0':'1');}catch(e){}beep(900,.06,'triangle',.15);shopRefresh();drawMirror();};
  return card;
}
// The VIP necklace: owner only. Everyone else sees it locked in the shop.
function shopMakeVipCard(){
  const own=isOwnerName(tsGetName()||MY_NAME),on=vipOn();
  const card=document.createElement('div');card.className='shop-card has-rarity rar-shine'+(own?' owned':'')+(on?' equipped':'');card.style.setProperty('--rar','#ff55ff');
  card.innerHTML=`<span class="shop-exclusive-badge" style="background:#ffcc33;color:#222">👑 OWNER ONLY</span>
    <div class="shop-card-emoji">📿</div>
    <div class="rarity-tag">MYTHIC</div>
    <div class="shop-card-name">VIP Necklace</div>
    <div class="shop-card-desc">A shiny gold chain with a pendant that says VIP. Only the owner of Keevy's gets one. Wear it with any costume!</div>
    <div class="shop-card-price">${own?'YOURS 👑':'👑 Only the owner can wear this'}</div>
    <button class="shop-card-btn${own?(on?' equipped-lbl':' equip-btn'):' cant-buy'}">${own?(on?'✓ WEARING IT · TAKE OFF':'PUT IT ON'):'🔒 OWNER ONLY'}</button>`;
  if(own)card.querySelector('button').onclick=()=>{try{localStorage.setItem('keevys_vip',on?'0':'1');}catch(e){}beep(900,.06,'triangle',.15);shopRefresh();drawMirror();};
  return card;
}
// Costume rarity: shown as a coloured tag and card glow; ✨ means it comes with a sparkly aura
function costumeRarity(id,item){
  if(id==='default')return['STANDARD','#8a93a0'];
  if(item.ownerOnly)return['MYTHIC','#ff55ff'];
  if(item.exclusive||item.creatorOnly||item.price>=150)return['LEGENDARY','#ffb300'];
  if(item.price>=100)return['EPIC','#b866ff'];
  if(item.price>=75)return['RARE','#3d9bff'];
  return['COMMON','#9aa3ad'];
}
function shopMakeCard(id,item){
  const owned=ownedCostumes.has(id);
  const equipped=equippedCostume===id;
  const canAfford=fazTokens>=item.price;
  const card=document.createElement('div');
  card.className='shop-card'+(owned?' owned':'')+(equipped?' equipped':'');
  let btnClass,btnText,btnAction;
  const locked=(item.ownerOnly&&!IS_OWNER)||(item.creatorOnly&&!creatorPerks());
  if(locked){btnClass='shop-card-btn cant-buy';btnText=item.ownerOnly?'🔒 OWNER ONLY':'🔒 CONTENT CREATORS ONLY';}
  else if(equipped){btnClass='shop-card-btn equipped-lbl';btnText='✓ WEARING';}
  else if(owned){btnClass='shop-card-btn equip-btn';btnText='EQUIP';btnAction=`shopEquip('${id}')`;}
  else if(item.ownerOnly){btnClass='shop-card-btn';btnText='👑 CLAIM (OWNER)';btnAction=`shopBuy('${id}')`;}
  else if(item.creatorOnly){btnClass='shop-card-btn';btnText='🎬 CLAIM (CREATOR)';btnAction=`shopBuy('${id}')`;}
  else{btnClass='shop-card-btn'+(canAfford?'':' cant-buy');btnText=canAfford?'BUY':'CAN\'T AFFORD';btnAction=`shopBuy('${id}')`;}
  if(item.ownerOnly)card.classList.add('owner-card');
  if(item.creatorOnly)card.classList.add('creator-card');
  const [rar,rarCol]=costumeRarity(id,item);
  card.classList.add('has-rarity');card.style.setProperty('--rar',rarCol);
  if(rar==='LEGENDARY'||rar==='MYTHIC')card.classList.add('rar-shine');
  card.innerHTML=`
    ${item.exclusive?'<span class="shop-exclusive-badge">EXCLUSIVE</span>':''}
    ${item.ownerOnly?'<span class="shop-exclusive-badge" style="background:#6622aa;color:#ffcc33">OWNER ONLY</span>':''}
    ${item.creatorOnly?'<span class="shop-exclusive-badge" style="background:#0d6e66;color:#bffff7">🎬 CREATOR ONLY</span>':''}
    ${shopPreviewMarkup('costume',id,item)}
    <div class="rarity-tag">${rar}${OUTFIT_AURA[id]!=null?' ✨':''}</div>
    <div class="shop-card-name">${item.name}</div>
    <div class="shop-card-desc">${item.desc}</div>
    <div class="shop-card-price${item.price===0?' free':''}">${item.ownerOnly?'FREE FOR THE OWNER 👑':item.creatorOnly?'FREE FOR CREATORS 🎬':item.price===0?'FREE WITH BUNDLE':'💰 '+item.price}</div>
    <button class="${btnClass}" ${btnAction?'onclick="'+btnAction+'"':''}>${btnText}</button>
  `;
  return card;
}

function shopMakeBundle(b){
  const allOwned=b.items.every(id=>ownedCostumes.has(id));
  const canAfford=fazTokens>=b.price;
  const card=document.createElement('div');
  card.className='bundle-card'+(allOwned?' owned':'');
  card.style.borderColor=b.col;
  const chipsHtml=b.items.map(id=>{
    const it=SHOP_ITEMS[id];
    return`<span class="bundle-item-chip${it.exclusive?' excl':''}">${it.emoji} ${it.name}${it.exclusive?' ★':''}</span>`;
  }).join('');
  const btnHtml=allOwned
    ?`<button class="bundle-btn owned-btn" style="border-color:${b.col}">✓ OWNED</button>`
    :`<button class="bundle-btn${canAfford?'':' cant-buy'}" style="border-color:${b.col}" onclick="shopBuyBundle('${b.id}')">${canAfford?'BUY BUNDLE':'NEED '+b.price+' TOKENS'}</button>`;
  card.innerHTML=`
    <div class="bundle-title">${b.emoji} ${b.name}</div>
    <div class="bundle-desc">${b.desc}</div>
    <div class="bundle-previews">${b.items.map(id=>`<figure>${shopPreviewMarkup('costume',id,SHOP_ITEMS[id])}<figcaption>${SHOP_ITEMS[id].name}</figcaption></figure>`).join('')}</div>
    <div class="bundle-items">${chipsHtml}</div>
    <div class="bundle-row">
      <div>
        <div class="bundle-price">💰 ${b.price}</div>
        <div class="bundle-save">SAVE ${b.save} TOKENS</div>
      </div>
      ${btnHtml}
    </div>
  `;
  return card;
}

function shopBuy(id){
  const item=SHOP_ITEMS[id];
  if(!item||item.exclusive||ownedCostumes.has(id)||fazTokens<item.price)return;
  if(item.ownerOnly&&!IS_OWNER)return;
  if(item.creatorOnly&&!creatorPerks())return;
  fazTokens-=item.price;
  ownedCostumes.add(id);
  costumePaid[id]=item.price;
  equippedCostume=id;
  shopSave();shopRefresh();drawMirror();
  if(item.ownerOnly){jingle6AM();toast('👑 Welcome, Owner KEEVE! Your Owner\'s Suit is ready.',3500);}
  else if(item.creatorOnly){jingle6AM();toast('🎬 Creator Hoodie unlocked! Looking good on stream.',3500);}
  else toast('🎉 Got '+item.emoji+' '+item.name+'!',3000);
}
function shopBuyPet(id){
  const p=SHOP_PETS[id];
  if(!p||ownedPets.has(id)||fazTokens<p.price)return;
  if(p.creatorOnly&&!creatorPerks())return;
  fazTokens-=p.price;ownedPets.add(id);equippedPet=id;
  shopSave();shopRefresh();drawMirror();
  petSound(p.type);
  toast(`${p.emoji} You adopted ${p.name}! They'll follow you every night.`,3000);
}
function shopEquipPet(id){
  if(id&&!ownedPets.has(id))return;
  if(id&&SHOP_PETS[id].creatorOnly&&!creatorPerks())return;
  equippedPet=id;shopSave();shopRefresh();drawMirror();
  if(id)petSound(SHOP_PETS[id].type);
}
function shopBuyFlash(id){
  const f=SHOP_FLASH[id];
  if(!f||flashOwned.has(id)||fazTokens<f.price)return;
  fazTokens-=f.price;flashOwned.add(id);equippedFlash=id;
  shopSave();shopRefresh();applyFlashColor();
  beep(1200,.05,'square',.1);toast(`🔦 Got the ${f.name} flashlight! Press F in the game to try it.`,3000);
}
function shopEquipFlash(id){
  if(!flashOwned.has(id))return;
  equippedFlash=id;shopSave();shopRefresh();applyFlashColor();
}
function applyFlashColor(){
  if(!Lt.flash)return;
  const f=SHOP_FLASH[equippedFlash]||SHOP_FLASH.classic;
  Lt.flash.color.setHex(f.rainbow?0xffffff:f.col);
}
function flashColorTick(){
  if(Lt.flash&&P.flash&&(SHOP_FLASH[equippedFlash]||{}).rainbow)Lt.flash.color.setHSL((performance.now()/3000)%1,1,.6);
}
function shopBuyGear(id){
  const g=SHOP_GEAR[id];
  if(!g||fazTokens<g.price)return;
  fazTokens-=g.price;
  gearOwned[id]=(gearOwned[id]||0)+1;
  shopSave();shopRefresh();
  toast(`${g.emoji} Got a ${g.name}! It'll be used at the start of your next night.`,3000);
}
// Uses up one of each owned gear item for this night
function applyGear(){
  P.speedMult=1;S.armor=0;S.medkits=0;S.drainMult=1;S.flashBoost=1;S.lucky=false;S.ammoBonus=0;
  if(Lt.flash){Lt.flash.angle=Math.PI/7;Lt.flash.distance=24;}
  applyFlashColor();
  if(isAnimatronicPlayer)return;
  const used=[];
  for(const id of Object.keys(SHOP_GEAR)){
    if(!(gearOwned[id]>0))continue;
    gearOwned[id]--;used.push(SHOP_GEAR[id].emoji+' '+SHOP_GEAR[id].name);
    if(id==='pistol'){gunHeld=true;gunAmmo+=6;updateGunHUD();}
    else if(id==='armor')S.armor=1;
    else if(id==='shoes')P.speedMult=1.2;
    else if(id==='medkit')S.medkits=1;
    else if(id==='battery')S.drainMult=.85;
    else if(id==='goggles'){S.flashBoost=1.5;if(Lt.flash){Lt.flash.angle=Math.PI/4.6;Lt.flash.distance=34;}}
    else if(id==='lucky')S.lucky=true;
    else if(id==='ammo')S.ammoBonus=10;
  }
  if(!used.length)return;
  shopSave();
  setTimeout(()=>{if(S.running)toast('🧰 Gear on: '+used.join(', ')+(S.medkits?' (H to heal)':''),4500);},6200);
}
// ═══════════ BIG BLUE: THE OWNER'S THREE-HEADED BLUEBIRD MOUNT ═══════════
let birdMount=null;          // the owner's own ride
const coopBirds={};          // teammates' rides, by player id
// Overlapping feathers, used (tinted) for Big Blue's body, wings and heads
let _featherTex=null;
function featherTex(){
  if(_featherTex)return _featherTex;
  _featherTex=canvasTex(256,256,(g,W,H)=>{
    g.fillStyle='#d8d8d8';g.fillRect(0,0,W,H);
    const fw=16,fh=12;
    for(let row=0;row<H/fh+2;row++)for(let col=-1;col<W/fw+1;col++){
      const x=col*fw+(row%2?fw/2:0)+(Math.random()-.5)*3,y=row*fh-fh+(Math.random()-.5)*3;
      const v=215+Math.random()*40|0;
      g.fillStyle=`rgb(${v},${v},${v})`;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+fw/2,y+fh*1.7,x+fw,y);g.closePath();g.fill();
      g.strokeStyle='rgba(60,60,60,.22)';g.lineWidth=1;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+fw/2,y+fh*1.7,x+fw,y);g.stroke();
      // fine barbs along each feather
      g.strokeStyle='rgba(255,255,255,.18)';g.lineWidth=.6;for(let k=1;k<4;k++){g.beginPath();g.moveTo(x+fw/2,y+k*3);g.lineTo(x+fw/2-4,y+k*3+3);g.moveTo(x+fw/2,y+k*3);g.lineTo(x+fw/2+4,y+k*3+3);g.stroke();}
    }
  },5,5);
  return _featherTex;
}
const featherM=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,map:featherTex(),bumpMap:featherTex(),bumpScale:.02,roughness:.7,metalness:0},o||{}));
// One long flight feather: a tapered vane with a dark tip
function flightFeather(len,wid,col,tipCol){
  const sh=new THREE.Shape();sh.moveTo(0,0);sh.quadraticCurveTo(wid*.7,len*.35,wid*.35,len);sh.lineTo(-wid*.1,len*.98);sh.quadraticCurveTo(-wid*.45,len*.4,0,0);
  const geo=new THREE.ShapeGeometry(sh);
  const grp=new THREE.Group();
  grp.add(new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:col,side:THREE.DoubleSide,roughness:.55})));
  const tip=new THREE.Mesh(new THREE.PlaneGeometry(wid*.55,len*.22),new THREE.MeshStandardMaterial({color:tipCol,side:THREE.DoubleSide,roughness:.6}));tip.position.set(wid*.18,len*.86,.002);grp.add(tip);
  return grp;
}
// Big Blue: a giant, realistic eastern bluebird (with three heads): bright blue back and wings, rusty-orange breast, white belly
function buildBluebird(){
  const g=new THREE.Group(),u=g.userData;u.t=Math.random()*10;
  const blue=featherM(0x2f6fd8),deep=featherM(0x1d4fa8),rust=featherM(0xc8662c),white=featherM(0xf2eee6),
    beak=M(0x121214,{roughness:.3,metalness:.2}),leg=M(0x26262a,{roughness:.5}),eye=M(0x050505,{roughness:.05,metalness:.3});
  // body (faces -z, the same way the rider looks): blue back, orange breast, white belly
  mesh(G.sph(.55,28),blue,0,1.0,0,g).scale.set(1,.85,1.55);
  mesh(G.sph(.46,24),rust,0,.9,-.42,g).scale.set(.95,.85,1.05);
  mesh(G.sph(.42,20),white,0,.74,.15,g).scale.set(.85,.5,1.15);
  // saddle
  mesh(G.cyl(.32,.36,.1,20),M(0x5a2a14,{roughness:.55}),0,1.45,.1,g);
  mesh(G.cyl(.37,.37,.03,20),M(0xffcc33,{metalness:.8,roughness:.3}),0,1.41,.1,g);
  mesh(G.cyl(.012,.012,.9,6),M(0x3a1a0a),0,1.0,.1,g).rotation.z=Math.PI/2; // girth strap under the belly
  // tail: a fan of long feathers
  for(let i=-3;i<=3;i++){const f=flightFeather(1.0,.2,0x2558b8,0x0f1a33);f.position.set(i*.04,1.05,.75);f.rotation.set(Math.PI/2-.3,0,i*.13);g.add(f);}
  // legs: thin, dark and scaly, with three toes forward, one back, and claws
  [-1,1].forEach(s=>{
    const lg=new THREE.Group();lg.position.set(s*.24,.55,-.02);g.add(lg);
    mesh(G.cyl(.075,.05,.18,10),white,0,.05,0,lg); // feathered thigh
    mesh(G.cyl(.035,.03,.5,8),leg,0,-.25,0,lg);
    for(let k=0;k<5;k++)mesh(G.cyl(.04,.04,.015,8),leg,0,-.08-k*.08,0,lg); // scales
    [-.45,0,.45].forEach(a=>{const t=mesh(G.cyl(.022,.016,.26,6),leg,0,-.52,-.12,lg);t.rotation.set(Math.PI/2,0,a);
      const cl=mesh(G.cone(.016,.07,5),M(0x0a0a0a),Math.sin(a)*.13,-.53,-.25*Math.cos(a)-.02,lg);cl.rotation.x=-Math.PI/2-.4;});
    mesh(G.cyl(.02,.016,.16,6),leg,0,-.52,.07,lg).rotation.x=-Math.PI/2;
  });
  // wings: blue coverts with a row of long flight feathers that fan out
  u.wings=[-1,1].map(s=>{
    const w=new THREE.Group();w.position.set(s*.5,1.15,.05);g.add(w);
    mesh(G.sph(.5,18),blue,s*.5,0,0,w).scale.set(1.3,.12,.75);
    mesh(G.sph(.36,14),deep,s*.85,-.02,.08,w).scale.set(1.2,.1,.65);
    for(let i=0;i<8;i++){const f=flightFeather(.85,.17,i<4?0x1d4fa8:0x2558b8,0x0f1a33);f.position.set(s*(.35+i*.13),-.03,.15);f.rotation.set(Math.PI/2,0,-s*(.9+i*.12));w.add(f);}
    w.userData.side=s;return w;
  });
  // three heads on long feathered necks: the middle one up front, the others leaning out
  // (necks lean forward and low so the rider can see over the heads)
  u.heads=[-1,0,1].map(s=>{
    const neck=new THREE.Group();neck.position.set(s*.32,1.2,-.75);neck.rotation.set(-.8,0,-s*.5);g.add(neck);
    mesh(G.cyl(.12,.17,.62,16),blue,0,.29,0,neck);
    mesh(G.cyl(.1,.15,.6,16,1,true,Math.PI*.6,Math.PI*.8),rust,0,.29,0,neck).scale.set(1.08,1,1.08); // orange throat
    const head=new THREE.Group();head.position.set(0,.6,0);head.rotation.z=s*.5;neck.add(head);
    mesh(G.sph(.22,22),blue,0,0,0,head).scale.set(.95,1,1.08);
    mesh(G.sph(.16,16),rust,0,-.1,-.08,head).scale.set(.95,.7,1); // orange chin
    // short thin black beak, upper and lower halves
    mesh(G.cone(.055,.2,10),beak,0,-.01,-.3,head).rotation.x=-Math.PI/2;
    mesh(G.cone(.04,.15,10),beak,0,-.045,-.27,head).rotation.x=-Math.PI/2-.12;
    // big glossy black eyes with a thin pale eye-ring
    [-1,1].forEach(e=>{
      const ring=mesh(new THREE.TorusGeometry(.05,.012,6,16),M(0xd8d4c8,{roughness:.6}),e*.15,.05,-.12,head);ring.rotation.y=e*1.1;
      mesh(G.sph(.048,12),eye,e*.152,.05,-.12,head);
      mesh(G.sph(.012,6),M(0xffffff,{emissive:0xffffff,emissiveIntensity:.6}),e*.18,.07,-.135,head);
    });
    return {head,phase:Math.random()*6};
  });
  // the rider's gun can clip onto the middle head
  const headGun=makeFPGunModel();headGun.scale.setScalar(2.6);headGun.position.set(0,.3,-.05);headGun.visible=false;
  u.heads[1].head.add(headGun);u.headGun=headGun;
  g.scale.setScalar(1.15);
  return g;
}
// The rider's gun rides on Big Blue's head while it still has ammo
// how high Big Blue is flying (0 = on the floor); the rider's eye stays under the ceiling
let flyH=0,gpFly=0;const FLY_MAX=WALL_H-2.85;
function hangCord(x,y,z){mesh(G.cyl(.012,.012,WALL_H-y,4),M(0x111111),x,(WALL_H+y)/2,z,scene);}
function gunOnBird(){return !!(S.mounted&&gunHeld&&gunAmmo>0);}
function animBird(b,dt,moving){
  const u=b.userData;u.t+=dt;
  const flap=moving?Math.sin(u.t*11)*.75:Math.sin(u.t*2)*.08+.15;
  u.wings.forEach(w=>w.rotation.z=w.userData.side*flap);
  const armed=u.headGun&&u.headGun.visible;
  u.heads.forEach((h,i)=>{
    // the head carrying the gun holds still and aims straight ahead
    if(armed&&i===1){h.head.rotation.y*=.8;h.head.rotation.x=.75;return;}
    h.head.rotation.y=Math.sin(u.t*1.2+h.phase)*.55;h.head.rotation.x=.75+Math.sin(u.t*2+h.phase)*.12;
  });
  if(u.headGun)u.headGun.position.z+=(-.05-u.headGun.position.z)*Math.min(1,dt*12); // recover from recoil
  b.position.y+=moving?Math.abs(Math.sin(u.t*5.5))*.12:Math.sin(u.t*1.5)*.03;
}
function birdChirp(){[1800,2200,2600].forEach((f,i)=>setTimeout(()=>beep(f,.09,'sine',.18,f*1.3),i*110));}
// The owner can turn invisible with 1: teammates can't see them and the animatronics ignore them
function toggleInvisible(){
  if(!S.running||S.dead||S.downed||isAnimatronicPlayer)return;
  if(!canGoInvisible(MY_NAME||tsGetName())){toast('🔒 Only the owner can turn invisible!',2000);return;}
  S.invis=!S.invis;
  for(const ch of Object.values(chars||{}))if(S.invis&&ch.mode==='chase'&&ch.target===myPid()){ch.lostT=99;}
  [S.invis?900:500,S.invis?600:800].forEach((f,i)=>setTimeout(()=>beep(f,.18,'sine',.2,S.invis?f*.5:f*1.5),i*120));
  toast(S.invis?'👻 You are INVISIBLE. Nobody can see you, and the animatronics can\'t find you. Press 1 to reappear.':'👀 You are visible again.',3000);
  invisFX();
}
function invisFX(){
  const el=document.getElementById('invis-fx');if(el)el.style.display=S.running&&S.invis?'block':'none';
  // your own arm turns see-through too
  if(typeof fpArm!=='undefined'&&fpArm)fpArm.traverse(o=>{
    const m=o.material;if(!m||Array.isArray(m))return;
    if(m.userData.invT===undefined){m.userData.invT=m.transparent;m.userData.invO=m.opacity;}
    m.transparent=S.invis?true:m.userData.invT;m.opacity=S.invis?m.userData.invO*.3:m.userData.invO;m.needsUpdate=true;
  });
}
function toggleMount(){
  if(!S.running||S.dead||S.downed||isAnimatronicPlayer||S.camUp)return;
  if(!canRideBird(MY_NAME||tsGetName())){toast('🔒 Only the owner can ride Big Blue!',2000);return;}
  S.mounted=!S.mounted;flyH=0;
  birdChirp();
  if(S.mounted)toast(gunOnBird()?'🐦🐦🐦 Riding BIG BLUE! 🔫 Your gun clipped onto his head. Click to shoot, R/Q to fly up/down, 8 to hop off.':'🐦🐦🐦 You\'re riding BIG BLUE, the three-headed bluebird! Press R to fly up, Q to fly down, 8 to hop off.',3500);
  else toast(gunHeld?'🐦 You hopped off Big Blue and grabbed your gun back.':'🐦 You hopped off Big Blue.',2000);
  updateFPArmGun();
}
function updateMount(dt){
  const on=S.running&&S.mounted&&!S.dead&&!S.downed;
  if(!on){if(birdMount&&birdMount.parent)scene.remove(birdMount);return;}
  if(!birdMount)birdMount=buildBluebird();
  if(!birdMount.parent)scene.add(birdMount);
  const moving=!!(keys.KeyW||keys.KeyA||keys.KeyS||keys.KeyD||keys.ArrowUp||keys.ArrowDown);
  birdMount.position.set(P.x,floorH(P.x,P.z)+flyH,P.z);birdMount.rotation.y=P.yaw;
  const wasOn=birdMount.userData.headGun.visible,on2=gunOnBird();
  birdMount.userData.headGun.visible=on2;
  if(wasOn&&!on2&&gunHeld&&gunAmmo<=0)toast('🔫 Out of ammo! The empty gun drops back into your hand.',2500);
  animBird(birdMount,dt,moving||flyH>.05);
}
// A teammate's (or a watched player's) ride under their character
function riderBird(map,key,show,av,yaw,dt,parent,headGun,fly){
  let b=map[key];
  if(!show){if(b){parent.remove(b);delete map[key];}return;}
  if(!b){b=map[key]=buildBluebird();parent.add(b);b.userData.px=av.position.x;b.userData.pz=av.position.z;}
  b.userData.headGun.visible=!!headGun;
  const moving=Math.hypot(av.position.x-b.userData.px,av.position.z-b.userData.pz)>.01;
  b.userData.px=av.position.x;b.userData.pz=av.position.z;
  // ease toward the rider's reported height so it glides between network updates
  b.userData.fly=(b.userData.fly||0)+((+fly||0)-(b.userData.fly||0))*Math.min(1,dt*8);
  b.position.set(av.position.x,floorH(av.position.x,av.position.z)+b.userData.fly,av.position.z);b.rotation.y=yaw;
  animBird(b,dt,moving||b.userData.fly>.05);
  av.position.y+=1.28+b.userData.fly; // sit in the saddle
}

// ═══════════ PETS ═══════════
let myPet=null,teamPets={},petAlertT=0;
function petSound(type){
  const s={
    dog:()=>{beep(420,.08,'square',.16,260);setTimeout(()=>beep(400,.1,'square',.16,240),150);},
    cat:()=>beep(700,.35,'triangle',.18,480),
    bunny:()=>{beep(1200,.06,'sine',.15,1600);setTimeout(()=>beep(1300,.06,'sine',.15,1700),90);},
    bat:()=>{beep(2200,.04,'square',.08);setTimeout(()=>beep(2500,.04,'square',.08),60);},
    ghost:()=>beep(300,.6,'sine',.18,520),
    bear:()=>beep(180,.18,'sawtooth',.16,120),
    dragon:()=>beep(160,.45,'sawtooth',.18,420),
    drone:()=>{beep(880,.08,'square',.1);setTimeout(()=>beep(1320,.12,'square',.1),100);},
    penguin:()=>{beep(1500,.05,'square',.08);setTimeout(()=>beep(1700,.05,'square',.08),80);},
    fox:()=>beep(900,.1,'triangle',.16,1400),
    owl:()=>{beep(420,.22,'sine',.2,380);setTimeout(()=>beep(380,.3,'sine',.2,340),300);},
    slime:()=>beep(220,.18,'sine',.22,110),
    unicorn:()=>beep(800,.35,'triangle',.16,1300)
  };
  (s[type]||s.dog)();
}
function buildPetModel(id){
  const p=SHOP_PETS[id],g=new THREE.Group(),u=g.userData;
  u.type=p.type;u.fly=!!p.fly;u.legs=[];u.wings=[];u.t=Math.random()*10;
  const mat=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.7},o||{}));
  const body=mat(p.col,p.metal?{metalness:.85,roughness:.25,emissive:0x2a1a00}:{}),acc=mat(p.col2),dark=mat(0x111111,{roughness:.2}),glow=mat(p.col2,{emissive:p.col2,emissiveIntensity:.8}),shine=mat(0xfff8e9,{roughness:.15});
  const add=(geo,m,x,y,z,parent)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);(parent||g).add(o);return o;};
  const eyes=(parent,y,z,sp,r,m)=>[-1,1].forEach(s=>{
    add(new THREE.SphereGeometry(r,12,10),m,s*sp,y,z,parent);
    add(new THREE.SphereGeometry(r*.28,8,6),shine,s*sp-r*.24,y+r*.3,z-r*.88,parent);
  });
  const wing=(x,y,w,d,m)=>[-1,1].forEach(s=>{const wg=new THREE.Group();wg.position.set(s*x,y,0);g.add(wg);add(new THREE.BoxGeometry(w,.012,d),m,s*w/2,0,0,wg);wg.userData.side=s;u.wings.push(wg);});
  if(['dog','cat','bunny','bear','fox','unicorn'].includes(p.type)){
    add(new THREE.SphereGeometry(.15,12,10),body,0,.2,0).scale.set(.85,.8,1.25);
    const head=new THREE.Group();head.position.set(0,.33,-.19);g.add(head);
    add(new THREE.SphereGeometry(.11,20,14),body,0,0,0,head);
    eyes(head,.03,-.095,.045,.022,p.type==='bear'?glow:dark);
    add(new THREE.SphereGeometry(.025,6,6),p.type==='cat'||p.type==='bunny'?acc:dark,0,-.02,-.11,head);
    if(p.type==='dog')[-1,1].forEach(s=>{const e=add(new THREE.BoxGeometry(.04,.11,.06),acc,s*.1,-.01,0,head);e.rotation.z=s*.3;});
    if(p.type==='cat'||p.type==='fox')[-1,1].forEach(s=>{const e=add(new THREE.ConeGeometry(.04,p.type==='fox'?.1:.08,4),body,s*.06,.1,0,head);e.rotation.z=-s*.25;});
    if(p.type==='fox'){add(new THREE.SphereGeometry(.05,8,8),acc,0,-.03,-.08,head).scale.set(1,.7,1);}
    if(p.type==='unicorn'){
      add(new THREE.ConeGeometry(.022,.16,8),mat(0xffcc33,{metalness:.8,roughness:.2,emissive:0x664400}),0,.13,-.06,head).rotation.x=-.35;
      [[0,.08,.06],[0,.0,.1],[0,-.08,.11]].forEach(([x,y,z])=>add(new THREE.SphereGeometry(.035,8,8),acc,x,y,z,head));
    }
    if(p.type==='bunny')[-1,1].forEach(s=>{add(new THREE.SphereGeometry(.03,8,8),body,s*.04,.15,0,head).scale.set(1,3.5,.8);add(new THREE.SphereGeometry(.018,6,6),acc,s*.04,.15,-.02,head).scale.set(1,3,.6);});
    if(p.type==='bear'){
      [-1,1].forEach(s=>add(new THREE.SphereGeometry(.035,8,8),body,s*.08,.09,0,head));
      add(new THREE.CylinderGeometry(.045,.045,.08,10),dark,0,.15,0,head);
      add(new THREE.CylinderGeometry(.075,.075,.01,10),dark,0,.11,0,head);
    }
    const collar=add(new THREE.TorusGeometry(.077,.013,8,20),acc,0,.285,-.13);collar.rotation.x=Math.PI/2;
    add(new THREE.SphereGeometry(.018,10,8),mat(0xeacb65,{metalness:.6,roughness:.3}),0,.252,-.207).scale.set(1,1,.35);
    [[-.07,-.12],[.07,-.12],[-.07,.12],[.07,.12]].forEach(([x,z])=>{
      const leg=new THREE.Group();leg.position.set(x,.07,z);g.add(leg);u.legs.push(leg);
      add(new THREE.CylinderGeometry(.028,.028,.12,10),body,0,0,0,leg);
      add(new THREE.SphereGeometry(.034,12,8),acc,0,-.045,-.018,leg).scale.set(1,.6,1.4);
    });
    if(p.type==='bunny')add(new THREE.SphereGeometry(.05,8,8),acc,0,.25,.2);
    else if(p.type==='fox'||p.type==='unicorn'){
      // a big fluffy tail (white tip for the fox, pink for the unicorn)
      u.tail=new THREE.Group();u.tail.position.set(0,.27,.2);g.add(u.tail);
      add(new THREE.SphereGeometry(.06,10,8),body,0,.04,.05,u.tail).scale.set(1,1,1.8);
      add(new THREE.SphereGeometry(.045,10,8),acc,0,.07,.15,u.tail);
    }
    else{u.tail=add(new THREE.CylinderGeometry(.02,.012,.16,6),body,0,.28,.2);u.tail.rotation.x=-.8;}
  } else if(p.type==='bat'){
    add(new THREE.SphereGeometry(.08,10,8),body,0,0,0);
    eyes(g,.02,-.07,.03,.015,glow);
    [-1,1].forEach(s=>add(new THREE.ConeGeometry(.025,.06,4),body,s*.04,.08,0));
    wing(.06,0,.2,.1,body);
  } else if(p.type==='ghost'){
    const gm=mat(p.col,{transparent:true,opacity:.75,emissive:0x99bbcc,emissiveIntensity:.4});
    add(new THREE.SphereGeometry(.13,12,10),gm,0,0,0);
    add(new THREE.CylinderGeometry(.13,.16,.14,12,1,true),gm,0,-.08,0);
    eyes(g,.03,-.115,.045,.025,dark);
    add(new THREE.SphereGeometry(.025,8,8),dark,0,-.03,-.12).scale.set(1,1.4,.5);
  } else if(p.type==='dragon'){
    add(new THREE.SphereGeometry(.12,12,10),body,0,0,0).scale.set(.9,.9,1.3);
    add(new THREE.SphereGeometry(.08,10,8),body,0,.09,-.15);
    eyes(g,.12,-.21,.035,.018,glow);
    [-1,1].forEach(s=>add(new THREE.ConeGeometry(.015,.06,5),acc,s*.035,.17,-.13));
    const tail=add(new THREE.ConeGeometry(.04,.22,6),body,0,-.02,.2);tail.rotation.x=Math.PI/2+.3;
    wing(.08,.05,.24,.14,acc);
  } else if(p.type==='penguin'){
    add(new THREE.SphereGeometry(.14,14,10),body,0,.2,0).scale.set(1,1.35,.95);
    add(new THREE.SphereGeometry(.11,12,10),mat(0xffffff),0,.19,-.06).scale.set(1,1.3,.7);
    add(new THREE.SphereGeometry(.1,12,10),body,0,.42,0);
    [-1,1].forEach(s=>{add(new THREE.SphereGeometry(.025,8,8),mat(0xffffff),s*.04,.45,-.085);add(new THREE.SphereGeometry(.013,6,6),dark,s*.04,.45,-.105);});
    add(new THREE.ConeGeometry(.025,.07,8),acc,0,.41,-.11).rotation.x=-Math.PI/2;
    [-1,1].forEach(s=>add(new THREE.BoxGeometry(.06,.02,.09),acc,s*.05,.01,-.03));
    [-1,1].forEach(s=>{const w=new THREE.Group();w.position.set(s*.13,.28,0);g.add(w);add(new THREE.BoxGeometry(.03,.16,.07),body,0,-.07,0,w);w.userData.side=s;u.wings.push(w);});
    u.waddle=true;
  } else if(p.type==='owl'){
    add(new THREE.SphereGeometry(.12,12,10),body,0,0,0).scale.set(1,1.2,.95);
    add(new THREE.SphereGeometry(.08,10,8),mat(0xd8c49a),0,-.02,-.07).scale.set(1,1.2,.6);
    [-1,1].forEach(s=>{add(new THREE.SphereGeometry(.04,10,8),mat(0xffffff),s*.045,.07,-.09);add(new THREE.SphereGeometry(.025,8,8),glow,s*.045,.07,-.12);});
    add(new THREE.ConeGeometry(.018,.05,6),mat(0xffaa22),0,.02,-.12).rotation.x=Math.PI;
    [-1,1].forEach(s=>add(new THREE.ConeGeometry(.025,.06,4),body,s*.07,.15,0));
    wing(.1,0,.18,.1,body);
  } else if(p.type==='slime'){
    u.blob=add(new THREE.SphereGeometry(.16,16,12),mat(p.col,{transparent:true,opacity:.82,roughness:.2,emissive:p.col,emissiveIntensity:.25}),0,.14,0);
    u.blob.scale.set(1.1,.85,1.1);
    eyes(g,.2,-.14,.05,.025,dark);
    add(new THREE.BoxGeometry(.06,.012,.01),dark,0,.14,-.17);
    u.slime=true;
  } else if(p.type==='drone'){
    add(new THREE.BoxGeometry(.18,.06,.2),body,0,0,0);
    add(new THREE.BoxGeometry(.12,.025,.12),mat(0x11b5a8,{emissive:0x0a5a55}),0,.04,0);
    u.rotors=[];
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([sx,sz])=>{
      const arm=add(new THREE.BoxGeometry(.16,.02,.025),body,sx*.1,.01,sz*.1);arm.rotation.y=sx*sz>0?-Math.PI/4:Math.PI/4;
      add(new THREE.CylinderGeometry(.012,.012,.04,6),dark,sx*.16,.04,sz*.16);
      const r=new THREE.Group();r.position.set(sx*.16,.065,sz*.16);g.add(r);
      add(new THREE.BoxGeometry(.15,.006,.025),mat(0xcccccc,{transparent:true,opacity:.75}),0,0,0,r);
      u.rotors.push(r);
    });
    add(new THREE.SphereGeometry(.045,10,8),dark,0,-.05,-.08);
    add(new THREE.CylinderGeometry(.025,.025,.03,12),mat(0x3355ff,{emissive:0x1122aa,emissiveIntensity:1}),0,-.05,-.125).rotation.x=Math.PI/2;
    u.recMat=mat(p.col2,{emissive:p.col2,emissiveIntensity:3});
    add(new THREE.SphereGeometry(.018,8,8),u.recMat,.06,.04,-.09);
  }
  g.scale.setScalar(p.fly?1.35:1.6);
  return g;
}
function makePetFollower(id,x,z){const model=buildPetModel(id);model.position.set(x,0,z);scene.add(model);return {id,model,x,z,yaw:0,moving:false};}
function removePet(pet){if(pet&&scene)scene.remove(pet.model);}
function petSpawn(){
  removePet(myPet);myPet=null;petAlertT=8;
  const pid=wornPet();
  if(!pid||isAnimatronicPlayer||!scene)return;
  myPet=makePetFollower(pid,P.x+.8,P.z+.4);
}
// Trots (or flies) a little ahead of its owner on the left, so it stays in view in first person
function petFollow(pet,lx,lz,lyaw,dt){
  const fly=pet.model.userData.fly,fwd=fly?1.5:2.6,side=fly?.6:.85;
  const tx=lx-Math.sin(lyaw)*fwd-Math.cos(lyaw)*side,tz=lz-Math.cos(lyaw)*fwd+Math.sin(lyaw)*side;
  const dx=tx-pet.x,dz=tz-pet.z,d=Math.hypot(dx,dz);
  if(d>8){pet.x=tx;pet.z=tz;}
  else if(d>.12){const mv=Math.min(d,Math.min(d*4,7)*dt);pet.x+=dx/d*mv;pet.z+=dz/d*mv;pet.yaw=Math.atan2(-dx,-dz);}
  pet.moving=d>.25;
  const u=pet.model.userData;u.t+=dt;
  let y=floorH(pet.x,pet.z);
  if(u.fly)y+=1.25+Math.sin(u.t*2.5)*.08;
  else if(pet.moving)y+=Math.abs(Math.sin(u.t*(u.type==='bunny'?7:12)))*(u.type==='bunny'?.18:.04);
  pet.model.position.set(pet.x,y,pet.z);
  // walking: face where it's going; standing still: turn to look at its owner
  let dh=(pet.moving?pet.yaw:Math.atan2(-(lx-pet.x),-(lz-pet.z)))-pet.model.rotation.y;
  while(dh>Math.PI)dh-=Math.PI*2;while(dh<-Math.PI)dh+=Math.PI*2;
  pet.model.rotation.y+=dh*Math.min(1,dt*8);
  u.legs.forEach((l,i)=>l.rotation.x=pet.moving?Math.sin(u.t*14+(i%2?Math.PI:0))*.6:0);
  u.wings.forEach(w=>w.rotation.z=w.userData.side*Math.sin(u.t*(u.type==='bat'?22:9))*.7);
  if(u.tail)u.tail.rotation.z=Math.sin(u.t*(pet.moving?14:5))*.5;
  if(u.rotors)u.rotors.forEach((r,i)=>r.rotation.y+=dt*(i%2?-45:45));
  if(u.waddle)pet.model.rotation.z=pet.moving?Math.sin(u.t*10)*.18:0;
  if(u.slime){ // always bouncing, squishing as it lands
    const b=Math.abs(Math.sin(u.t*(pet.moving?7:3.5)));
    pet.model.position.y+=b*(pet.moving?.18:.06);
    u.blob.scale.set(1.1+(1-b)*.12,.85*(.85+b*.25),1.1+(1-b)*.12);
  }
  if(u.recMat)u.recMat.emissiveIntensity=Math.sin(u.t*5)>0?3:.15;
}
function petUpdate(dt){
  if(!S.running)return;
  if(myPet&&!S.dead){
    petFollow(myPet,P.x,P.z,P.yaw,dt);
    petAlertT-=dt;
    if(petAlertT<=0&&!S.downed){
      for(const [id,ch] of Object.entries(chars)){
        if(ch.dead||!ch.model.visible||Math.hypot(ch.x-P.x,ch.z-P.z)>7)continue;
        const p=SHOP_PETS[myPet.id];
        petSound(p.type);
        toast(`${p.emoji} ${p.name} senses ${(CHARS[id]||{name:'something'}).name} nearby!`,2200);
        petAlertT=15;break;
      }
    }
  }
}
function teamPetsUpdate(team,dt){
  const live={};
  for(const g of team){
    if(!g.pet||!SHOP_PETS[g.pet]||(SHOP_PETS[g.pet].creatorOnly&&!creatorPerks(g.name)))continue;
    const av=coopAvatars[g.pid];if(!av)continue;
    live[g.pid]=1;
    let pet=teamPets[g.pid];
    if(!pet||pet.id!==g.pet){removePet(pet);pet=teamPets[g.pid]=makePetFollower(g.pet,av.position.x+.8,av.position.z+.4);}
    petFollow(pet,av.position.x,av.position.z,g.yaw||0,dt);
  }
  for(const pid in teamPets)if(!live[pid]){removePet(teamPets[pid]);delete teamPets[pid];}
}

function useMedkit(){
  if(!S.running||S.dead||S.downed||isAnimatronicPlayer)return;
  if(!(S.medkits>0)){toast('💊 No Med Kit. Buy one in the shop!',1800);return;}
  if(playerHP>=maxHP()){toast('💊 You\'re already at full health!',1500);return;}
  S.medkits--;playerHP=Math.min(maxHP(),playerHP+50);updatePlayerHPUI();
  [660,880].forEach((f,i)=>setTimeout(()=>beep(f,.12,'triangle',.25),i*90));
  toast('💊 +50 HP!',1800);
}
function shopEquip(id){
  if(!ownedCostumes.has(id))return;
  if(SHOP_ITEMS[id]&&SHOP_ITEMS[id].ownerOnly&&!IS_OWNER)return;
  if(SHOP_ITEMS[id]&&SHOP_ITEMS[id].creatorOnly&&!creatorPerks())return;
  equippedCostume=id;
  shopSave();shopRefresh();drawMirror();
}
function shopBuyBundle(bundleId){
  const b=SHOP_BUNDLES.find(x=>x.id===bundleId);
  if(!b||fazTokens<b.price)return;
  const newItems=b.items.filter(id=>!ownedCostumes.has(id));
  if(newItems.length===0)return;
  fazTokens-=b.price;
  Object.assign(costumePaid,shopBundleCosts(b,newItems));
  b.items.forEach(id=>ownedCostumes.add(id));
  if(!ownedCostumes.has(equippedCostume)||equippedCostume==='default')equippedCostume=newItems[0];
  shopSave();shopRefresh();
  toast('📦 Bundle unlocked! '+b.emoji+' '+b.name,3500);
}

function shopGiveTokens(amount){
  fazTokens+=amount;
  shopSave();
}

// Expose UI & dynamic onclick handlers on window for ES module compatibility
Object.assign(window, {
  animPickerSelect,
  caveCloseMenu,
  caveEnter,
  caveLeave,
  cbChoose,
  cbMenu,
  cbRun,
  cbToggle,
  closeCams,
  crChoose,
  frReqAnswer,
  frWatchStop,
  gfxCycle,
  hostPick,
  huntBookBack,
  huntBookShow,
  huntBossFight,
  lobbyLaunch,
  modePick,
  nextNight,
  playEnter,
  playLeave,
  restartNight,
  selCam,
  shopBuyBundle,
  shopBuyFlash,
  shopBuyGear,
  shopBuyPet,
  shopClose,
  shopEquipFlash,
  shopEquipPet,
  shopOpen,
  shopRotatePreview,
  shopSelectTab,
  specFullscreen,
  specStop,
  toTitle,
  tsAddCreator,
  tsAnimatronic,
  tsBack,
  tsCpuPick,
  tsCpuServer,
  tsCpuShowAnims,
  tsCreatorBack,
  tsJoinNext,
  tsLeaveLobby,
  tsMakeUpdate,
  tsNightBack,
  tsNightConfirm,
  tsOwnerJoin,
  tsPrivateBack,
  tsPrivateJoin,
  tsShowCreatorPanel,
  tsShowHost,
  tsShowJoin,
  tsShowUpdatePanel,
  tsSolo,
  tsStartHost,
  gsPickClick,
  gsLeverTry,
  frClose,
  frAddBack
});
